const crypto = require('crypto');
const { getEcpayConfigByMerchantId } = require('../store/ecpay-config');
const store = require('../store/merchant-asset');
const {
    uploadImage,
    deleteImage,
    ImageHostError,
} = require('../lib/image-host');
const {
    ENUM_IMAGE_HOST_ERROR,
    ENUM_MERCHANT_ASSET_ERROR: ASSET_ERROR,
    MERCHANT_ASSET_LIMIT: {
        MAX_ASSETS_PER_MERCHANT,
        MAX_BYTES_PER_MERCHANT,
        DEFAULT_MAX_TOTAL_BYTES,
        LIST_DEFAULT_LIMIT,
        LIST_MAX_LIMIT,
    },
} = require('../lib/enum');

/** 全站總容量上限：環境變數 ASSET_TOTAL_MAX_MB 優先，否則用 enum 預設值 */
function getMaxTotalBytes() {
    const mb = Number.parseInt(process.env.ASSET_TOTAL_MAX_MB, 10);
    return Number.isFinite(mb) && mb > 0
        ? mb * 1024 * 1024
        : DEFAULT_MAX_TOTAL_BYTES;
}

class AssetError extends Error {
    constructor(code, message) {
        super(message);
        this.name = 'AssetError';
        this.code = code;
    }
}

/** 對外輸出的欄位：不含 storage_key、sha256 等內部資訊 */
function toPublicAsset(row) {
    return {
        id: String(row.id),
        url: row.url,
        mime: row.mime,
        sizeBytes: Number(row.sizeBytes) || 0,
        originalName: row.originalName || '',
        createdAt: row.created_at,
    };
}

/** 顯示用檔名：去掉路徑與控制字元，限制長度 */
function sanitizeOriginalName(name) {
    return String(name || '')
        .replace(/^.*[\\/]/, '')
        .replace(/[\u0000-\u001f\u007f]/g, '')
        .trim()
        .slice(0, 255);
}

async function resolveConfig(merchantId) {
    const config = await getEcpayConfigByMerchantId(
        String(merchantId || '').trim()
    );
    if (!config) {
        throw new AssetError(ASSET_ERROR.MERCHANT_NOT_FOUND, '找不到該商店');
    }
    return config;
}

function isUniqueViolation(error) {
    return (
        error &&
        (error.name === 'SequelizeUniqueConstraintError' ||
            error.parent?.code === '23505')
    );
}

/**
 * 配額檢查：每店張數、每店容量、全站容量。超過就丟 AssetError。
 * @param {{ count: number, bytes: number }} usage 該店目前用量
 * @param {number} totalBytes 全站目前用量
 * @param {number} incomingBytes 這次要新增的大小
 */
function assertWithinQuota(usage, totalBytes, incomingBytes) {
    if (
        usage.count >= MAX_ASSETS_PER_MERCHANT ||
        usage.bytes + incomingBytes > MAX_BYTES_PER_MERCHANT
    ) {
        throw new AssetError(
            ASSET_ERROR.QUOTA_EXCEEDED,
            '圖庫空間已滿，請先刪除不用的圖片'
        );
    }
    if (totalBytes + incomingBytes > getMaxTotalBytes()) {
        console.error(
            `[merchant-asset] 全站圖片空間已達上限：${totalBytes} bytes`
        );
        throw new AssetError(
            ASSET_ERROR.STORAGE_FULL,
            '圖片空間暫時已滿，請聯絡管理員'
        );
    }
}

/** 回收圖床檔案（不影響主流程，失敗只記 log） */
function discardUploaded(uploaded) {
    deleteImage(uploaded).catch(error =>
        console.error('[merchant-asset] 回收圖床檔案失敗:', error.message)
    );
}

/**
 * 流程：
 *   1. 先不上鎖粗略檢查去重與配額，明顯超過的請求不必浪費一次上傳
 *   2. 上傳圖床（網路呼叫，不能包在鎖裡，否則所有上傳都要排隊等它）
 *   3. 取得寫入鎖後「重新」檢查去重與配額，通過才寫入資料庫
 *      → 同時送出多個請求也無法突破上限；沒通過就把剛上傳的檔案收掉
 *
 * @param {{ merchantId: string, buffer: Buffer, originalName?: string }} params
 * @returns {Promise<{ asset: object, deduped: boolean }>}
 */
async function uploadMerchantAsset({ merchantId, buffer, originalName }) {
    const config = await resolveConfig(merchantId);

    if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
        throw new ImageHostError(
            ENUM_IMAGE_HOST_ERROR.INVALID_IMAGE,
            '沒有收到圖片'
        );
    }

    const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
    const existing = await store.findActiveAssetBySha(config.id, sha256);
    if (existing) {
        return { asset: toPublicAsset(existing), deduped: true };
    }

    assertWithinQuota(
        await store.getActiveAssetUsage(config.id),
        await store.getTotalActiveBytes(),
        buffer.length
    );

    // 圖床路徑用 config id，不把商店代號放進公開網址
    const uploaded = await uploadImage({ buffer, folder: `m${config.id}` });

    let result;
    try {
        result = await store.withAssetWriteLock(async transaction => {
            const dup = await store.findActiveAssetBySha(config.id, sha256, {
                transaction,
            });
            if (dup) {
                return { row: dup, deduped: true };
            }

            assertWithinQuota(
                await store.getActiveAssetUsage(config.id, { transaction }),
                await store.getTotalActiveBytes({ transaction }),
                uploaded.sizeBytes
            );

            const row = await store.createAsset(
                {
                    ecpayConfigId: config.id,
                    merchantId: config.merchantId,
                    provider: uploaded.provider,
                    storageKey: uploaded.storageKey,
                    url: uploaded.url,
                    mime: uploaded.mime,
                    sizeBytes: uploaded.sizeBytes,
                    sha256,
                    originalName: sanitizeOriginalName(originalName),
                },
                { transaction }
            );
            return { row, deduped: false };
        });
    } catch (error) {
        // 超過配額或寫 DB 失敗：把剛上傳的檔案收掉，不留孤兒
        discardUploaded(uploaded);
        // 保險：鎖之外的寫入路徑撞到唯一索引時，回傳先寫入的那筆
        if (isUniqueViolation(error)) {
            const winner = await store.findActiveAssetBySha(config.id, sha256);
            if (winner) {
                return { asset: toPublicAsset(winner), deduped: true };
            }
        }
        throw error;
    }

    if (result.deduped) {
        // 等鎖期間另一個請求已寫入同一張圖，這次上傳的檔案用不到
        discardUploaded(uploaded);
    }
    return { asset: toPublicAsset(result.row), deduped: result.deduped };
}

/**
 * @param {{ merchantId: string, limit?: any, offset?: any }} params
 */
async function listMerchantAssets({ merchantId, limit, offset }) {
    const config = await resolveConfig(merchantId);

    const safeLimit = Math.min(
        Math.max(parseInt(limit, 10) || LIST_DEFAULT_LIMIT, 1),
        LIST_MAX_LIMIT
    );
    const safeOffset = Math.max(parseInt(offset, 10) || 0, 0);

    const [rows, usage] = await Promise.all([
        store.listActiveAssets(config.id, {
            limit: safeLimit,
            offset: safeOffset,
        }),
        store.getActiveAssetUsage(config.id),
    ]);

    return {
        items: rows.map(toPublicAsset),
        total: usage.count,
        limit: safeLimit,
        offset: safeOffset,
        usage: {
            count: usage.count,
            bytes: usage.bytes,
            maxCount: MAX_ASSETS_PER_MERCHANT,
            maxBytes: MAX_BYTES_PER_MERCHANT,
        },
    };
}

/**
 * 軟刪除紀錄並移除圖床檔案。
 * 只能刪自己商店的圖：查詢一律帶 config id，別家的 asset id 會得到 404。
 * @param {{ merchantId: string, assetId: string }} params
 */
async function deleteMerchantAsset({ merchantId, assetId }) {
    const config = await resolveConfig(merchantId);

    const id = String(assetId || '').trim();
    if (!/^\d{1,18}$/.test(id)) {
        throw new AssetError(ASSET_ERROR.ASSET_NOT_FOUND, '找不到該圖片');
    }

    const row = await store.findActiveAssetById(config.id, id);
    if (!row) {
        throw new AssetError(ASSET_ERROR.ASSET_NOT_FOUND, '找不到該圖片');
    }

    const marked = await store.markAssetDeleted(config.id, id);
    if (!marked) {
        throw new AssetError(ASSET_ERROR.ASSET_NOT_FOUND, '找不到該圖片');
    }

    // 紀錄已刪；圖床刪除失敗只留下孤兒檔，不影響使用者
    try {
        await deleteImage({
            provider: row.provider,
            storageKey: row.storageKey,
        });
    } catch (error) {
        console.error('[merchant-asset] 刪除圖床檔案失敗:', error.message);
    }

    return { id };
}

module.exports = {
    AssetError,
    uploadMerchantAsset,
    listMerchantAssets,
    deleteMerchantAsset,
};
