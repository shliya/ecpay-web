const { ENUM_IMAGE_HOST_PROVIDER } = require('../../enum');

const REQUEST_TIMEOUT_MS = 15000;
const CACHE_MAX_AGE_SEC = 31536000; // 檔名是 uuid，內容永不變，可長快取

/**
 * 只取網域（origin）：後台 Data API 頁顯示的是 https://xxx.supabase.co/rest/v1/，
 * 直接貼上會變成 .../rest/v1/storage/v1/...，閘道回空白 404。
 * 網址格式錯誤時回空字串，isConfigured() 即為 false。
 */
function parseBaseUrl(raw) {
    try {
        return new URL(String(raw || '').trim()).origin;
    } catch (_) {
        return '';
    }
}

function getConfig() {
    return {
        baseUrl: parseBaseUrl(process.env.SUPABASE_URL),
        serviceKey: String(process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim(),
        bucket:
            String(process.env.SUPABASE_STORAGE_BUCKET || '').trim() ||
            'merchant-assets',
    };
}

function encodeObjectPath(key) {
    return String(key).split('/').map(encodeURIComponent).join('/');
}

function authHeaders(serviceKey) {
    return {
        Authorization: `Bearer ${serviceKey}`,
        apikey: serviceKey,
    };
}

async function readErrorText(response) {
    try {
        return (await response.text()).trim().slice(0, 300);
    } catch (_) {
        return '';
    }
}

/** 空白 body 代表請求沒進到 Storage 服務（閘道就擋掉了），不是檔案或 bucket 的問題 */
function isEmptyBody(text) {
    return !text || text === '{}';
}

/**
 * 組出看得懂的錯誤訊息（不含金鑰）。
 * @param {string} action 上傳／刪除
 * @param {Response} response
 * @param {string} path 請求路徑（不含網域）
 */
async function buildError(action, response, path) {
    const text = await readErrorText(response);
    let hint = '';
    if (isEmptyBody(text) && response.status === 404) {
        hint =
            '（閘道找不到路徑：請確認 SUPABASE_URL 是 https://<project>.supabase.co）';
    } else if (response.status === 401 || response.status === 403) {
        hint =
            '（金鑰無效或權限不足：SUPABASE_SERVICE_ROLE_KEY 需為 sb_secret_ 或 service_role）';
    } else if (/bucket not found/i.test(text)) {
        hint =
            '（bucket 不存在：請確認 SUPABASE_STORAGE_BUCKET 與 Supabase 後台名稱一致）';
    }
    return new Error(
        `[image-host:supabase] ${action}失敗 HTTP ${response.status} ${path} ` +
            `回應：${isEmptyBody(text) ? '(空白)' : text}${hint}`
    );
}

function isConfigured() {
    const { baseUrl, serviceKey } = getConfig();
    return Boolean(baseUrl && serviceKey);
}

async function upload({ key, buffer, mime }) {
    const { baseUrl, serviceKey, bucket } = getConfig();
    const objectPath = encodeObjectPath(key);
    const path = `/storage/v1/object/${encodeURIComponent(bucket)}/${objectPath}`;

    const response = await fetch(`${baseUrl}${path}`, {
        method: 'POST',
        headers: {
            ...authHeaders(serviceKey),
            'Content-Type': mime,
            'Cache-Control': `max-age=${CACHE_MAX_AGE_SEC}`,
            'x-upsert': 'false',
        },
        body: buffer,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });

    if (!response.ok) {
        throw await buildError('上傳', response, path);
    }

    return {
        storageKey: key,
        url: `${baseUrl}/storage/v1/object/public/${encodeURIComponent(bucket)}/${objectPath}`,
    };
}

async function remove({ storageKey }) {
    const { baseUrl, serviceKey, bucket } = getConfig();
    const path = `/storage/v1/object/${encodeURIComponent(bucket)}/${encodeObjectPath(storageKey)}`;
    const response = await fetch(`${baseUrl}${path}`, {
        method: 'DELETE',
        headers: authHeaders(serviceKey),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (response.ok) {
        return;
    }
    // Storage 回的 404（有內容）= 檔案早就不在，視同成功；
    // 空白 404 是閘道找不到路徑（設定錯誤），要當成失敗，否則會靜默留下檔案
    if (response.status === 404) {
        const text = await readErrorText(response.clone());
        if (!isEmptyBody(text)) {
            return;
        }
    }
    throw await buildError('刪除', response, path);
}

module.exports = {
    name: ENUM_IMAGE_HOST_PROVIDER.SUPABASE,
    isConfigured,
    upload,
    remove,
};
