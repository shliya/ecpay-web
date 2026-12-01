/**
 * 商店圖庫 API（前端）。畫面在 asset-picker.js，這裡只負責呼叫後端。
 *
 * 前端不直接連圖床：一律經後端驗證身分後轉傳，圖床金鑰只存在伺服器。
 */

import { getTotpToken } from './totp-guard.js';

/** 與後端 lib/image-host 的 MAX_IMAGE_BYTES 一致，先在前端擋掉省流量 */
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
export const ACCEPT_IMAGE_TYPES = 'image/png,image/jpeg,image/gif,image/webp';

const ALLOWED_TYPES = new Set(ACCEPT_IMAGE_TYPES.split(','));

function baseUrl(merchantId) {
    return '/api/v1/assets/id=' + encodeURIComponent(String(merchantId).trim());
}

function authHeaders(merchantId, extra = {}) {
    const headers = { ...extra };
    const token = getTotpToken(merchantId);
    if (token) {
        headers['X-TOTP-Token'] = token;
    }
    return headers;
}

async function parseResponse(response, fallbackMessage) {
    let body = null;
    try {
        body = await response.json();
    } catch (_) {
        // 非 JSON 回應（例如 proxy 錯誤頁）
    }
    if (!response.ok) {
        const error = new Error((body && body.error) || fallbackMessage);
        error.status = response.status;
        error.code = body && body.code;
        throw error;
    }
    return body;
}

/**
 * 上傳前的前端檢查，回傳錯誤訊息或 null。
 * @param {File} file
 */
export function validateImageFile(file) {
    if (!file) {
        return '請選擇圖片';
    }
    if (!ALLOWED_TYPES.has(file.type)) {
        return '只支援 PNG、JPG、GIF、WebP 圖片';
    }
    if (file.size > MAX_UPLOAD_BYTES) {
        return `圖片不可超過 ${MAX_UPLOAD_BYTES / 1024 / 1024}MB`;
    }
    return null;
}

/**
 * @param {string} merchantId
 * @param {File} file
 * @returns {Promise<{ asset: object, deduped: boolean }>}
 */
export async function uploadAsset(merchantId, file) {
    const validationError = validateImageFile(file);
    if (validationError) {
        throw new Error(validationError);
    }
    const response = await fetch(baseUrl(merchantId), {
        method: 'POST',
        credentials: 'same-origin',
        headers: authHeaders(merchantId, {
            'Content-Type': file.type,
            'X-File-Name': encodeURIComponent(file.name || ''),
        }),
        body: file,
    });
    return parseResponse(response, '圖片上傳失敗');
}

/**
 * @param {string} merchantId
 * @param {{ limit?: number, offset?: number }} [page]
 */
export async function listAssets(merchantId, { limit = 30, offset = 0 } = {}) {
    const url = `${baseUrl(merchantId)}?limit=${limit}&offset=${offset}`;
    const response = await fetch(url, {
        credentials: 'same-origin',
        headers: authHeaders(merchantId),
    });
    return parseResponse(response, '讀取圖庫失敗');
}

/**
 * @param {string} merchantId
 * @param {string} assetId
 */
export async function deleteAsset(merchantId, assetId) {
    const response = await fetch(
        `${baseUrl(merchantId)}/${encodeURIComponent(assetId)}`,
        {
            method: 'DELETE',
            credentials: 'same-origin',
            headers: authHeaders(merchantId),
        }
    );
    return parseResponse(response, '刪除圖片失敗');
}
