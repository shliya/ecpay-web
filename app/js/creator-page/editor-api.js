/**
 * 個人頁編輯器的 API 呼叫。
 */
import { getTotpToken } from '../totp-guard.js';
import { listAssets } from '../asset-api.js';

export class CreatorPageApiError extends Error {
    constructor(message, { status, code } = {}) {
        super(message);
        this.name = 'CreatorPageApiError';
        this.status = status;
        this.code = code;
    }
}

function buildCreatorPageUrl(merchantId, subPath = '') {
    return (
        '/api/v1/creator-page/id=' +
        encodeURIComponent(String(merchantId).trim()) +
        subPath
    );
}

function buildAuthHeaders(merchantId, extraHeaders = {}) {
    const headers = { ...extraHeaders };
    const totpToken = getTotpToken(merchantId);
    if (totpToken) {
        headers['X-TOTP-Token'] = totpToken;
    }
    return headers;
}

async function requestJson(merchantId, url, { method = 'GET', body } = {}) {
    const response = await fetch(url, {
        method,
        credentials: 'same-origin',
        headers: buildAuthHeaders(
            merchantId,
            body === undefined ? {} : { 'Content-Type': 'application/json' }
        ),
        body: body === undefined ? undefined : JSON.stringify(body),
    });
    let responseBody = null;
    try {
        responseBody = await response.json();
    } catch (_) {
        // 非 JSON 回應（例如 proxy 錯誤頁）
    }
    if (!response.ok) {
        throw new CreatorPageApiError(
            (responseBody && responseBody.error) || '操作失敗，請稍後再試',
            { status: response.status, code: responseBody && responseBody.code }
        );
    }
    return responseBody;
}

export function fetchOwnerPage(merchantId) {
    return requestJson(merchantId, buildCreatorPageUrl(merchantId));
}

export function saveDraft(merchantId, { version, content }) {
    return requestJson(merchantId, buildCreatorPageUrl(merchantId), {
        method: 'PUT',
        body: { version, content },
    });
}

export function publishPage(merchantId, { version }) {
    return requestJson(
        merchantId,
        buildCreatorPageUrl(merchantId, '/publish'),
        {
            method: 'POST',
            body: { version },
        }
    );
}

export function unpublishPage(merchantId) {
    return requestJson(
        merchantId,
        buildCreatorPageUrl(merchantId, '/unpublish'),
        { method: 'POST', body: {} }
    );
}

export function updateSlug(merchantId, slug) {
    return requestJson(merchantId, buildCreatorPageUrl(merchantId, '/slug'), {
        method: 'PATCH',
        body: { slug },
    });
}

/** 商店的大型募資頁（給「大型募資」區塊選擇）；沒開放此功能時回空陣列 */
export async function fetchCrowdfundingPages(merchantId) {
    try {
        const result = await requestJson(
            merchantId,
            '/api/v1/comme/crowdfunding/id=' +
                encodeURIComponent(String(merchantId).trim())
        );
        return Array.isArray(result && result.pages) ? result.pages : [];
    } catch (_) {
        return [];
    }
}

/** 讀取整個圖庫，建立 assetId → 網址 的對照（預覽用） */
export async function fetchAssetUrlMap(merchantId) {
    const assetUrlById = new Map();
    const pageSize = 100;
    let offset = 0;
    // 每店最多 200 張，最多讀兩頁
    for (let pageIndex = 0; pageIndex < 5; pageIndex++) {
        const result = await listAssets(merchantId, {
            limit: pageSize,
            offset,
        });
        for (const asset of result.items) {
            assetUrlById.set(String(asset.id), asset.url);
        }
        offset += result.items.length;
        if (result.items.length < pageSize || offset >= result.total) {
            break;
        }
    }
    return assetUrlById;
}
