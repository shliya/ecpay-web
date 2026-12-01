const crypto = require('crypto');
const {
    ENUM_IMAGE_HOST_PROVIDER,
    ENUM_IMAGE_HOST_ERROR: IMAGE_HOST_ERROR,
    MERCHANT_ASSET_LIMIT: { MAX_IMAGE_BYTES },
} = require('../enum');
const { detectImageFormat } = require('./image-format');
const { InvalidImageError, stripImageMetadata } = require('./strip-metadata');

const PROVIDERS = {
    [ENUM_IMAGE_HOST_PROVIDER.SUPABASE]: () => require('./providers/supabase'),
};

const DEFAULT_PROVIDER = ENUM_IMAGE_HOST_PROVIDER.SUPABASE;

class ImageHostError extends Error {
    /**
     * @param {string} code ENUM_IMAGE_HOST_ERROR 之一（見 lib/enum.js）
     * @param {string} message 可直接顯示給使用者的訊息
     */
    constructor(code, message) {
        super(message);
        this.name = 'ImageHostError';
        this.code = code;
    }
}

function getActiveProviderName() {
    return (
        String(process.env.IMAGE_HOST || '')
            .trim()
            .toLowerCase() || DEFAULT_PROVIDER
    );
}

/**
 * @param {string} [name] 省略時用目前設定的圖床
 */
function getProvider(name = getActiveProviderName()) {
    const load = PROVIDERS[name];
    if (!load) {
        throw new ImageHostError(
            IMAGE_HOST_ERROR.NOT_CONFIGURED,
            '圖片空間設定錯誤'
        );
    }
    return load();
}

/** 目前設定的圖床是否可用（缺金鑰時上傳 API 回 503） */
function isImageHostConfigured() {
    try {
        return getProvider().isConfigured();
    } catch (_) {
        return false;
    }
}

/** folder 只允許英數、底線、連字號，避免路徑穿越 */
function sanitizeFolder(folder) {
    const safe = String(folder || '').replace(/[^A-Za-z0-9_-]/g, '');
    return safe || 'misc';
}

/**
 * 驗證並清理圖片（不上傳）。
 * @param {Buffer} buffer
 * @returns {{ buffer: Buffer, mime: string, ext: string }}
 */
function prepareImage(buffer) {
    if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
        throw new ImageHostError(
            IMAGE_HOST_ERROR.INVALID_IMAGE,
            '沒有收到圖片'
        );
    }
    if (buffer.length > MAX_IMAGE_BYTES) {
        throw new ImageHostError(
            IMAGE_HOST_ERROR.TOO_LARGE,
            `圖片不可超過 ${MAX_IMAGE_BYTES / 1024 / 1024}MB`
        );
    }

    const detected = detectImageFormat(buffer);
    if (!detected) {
        throw new ImageHostError(
            IMAGE_HOST_ERROR.INVALID_IMAGE,
            '只支援 PNG、JPG、GIF、WebP 圖片'
        );
    }

    let cleaned;
    try {
        cleaned = stripImageMetadata(buffer, detected.format);
    } catch (error) {
        if (error instanceof InvalidImageError) {
            throw new ImageHostError(
                IMAGE_HOST_ERROR.INVALID_IMAGE,
                '圖片檔案已損毀或格式錯誤'
            );
        }
        throw error;
    }

    return { buffer: cleaned, mime: detected.mime, ext: detected.ext };
}

/**
 * 驗證、清理並上傳圖片。
 * @param {{ buffer: Buffer, folder?: string }} params
 *   folder：存放的子資料夾（例如商店 id），不支援資料夾的圖床會忽略
 * @returns {Promise<{ provider: string, storageKey: string, url: string, mime: string, sizeBytes: number }>}
 */
async function uploadImage({ buffer, folder }) {
    const image = prepareImage(buffer);
    const provider = getProvider();

    if (!provider.isConfigured()) {
        throw new ImageHostError(
            IMAGE_HOST_ERROR.NOT_CONFIGURED,
            '圖片空間尚未設定，暫時無法上傳'
        );
    }

    const key = `${sanitizeFolder(folder)}/${crypto.randomUUID()}.${image.ext}`;

    let stored;
    try {
        stored = await provider.upload({
            key,
            buffer: image.buffer,
            mime: image.mime,
        });
    } catch (error) {
        console.error('[image-host] 上傳失敗:', error.message);
        throw new ImageHostError(
            IMAGE_HOST_ERROR.UPLOAD_FAILED,
            '圖片上傳失敗，請稍後再試'
        );
    }

    return {
        provider: provider.name,
        storageKey: stored.storageKey,
        url: stored.url,
        mime: image.mime,
        sizeBytes: image.buffer.length,
    };
}

/**
 * 刪除圖床上的檔案。用上傳當時記錄的 provider，換圖床後舊圖仍刪得掉。
 * @param {{ provider: string, storageKey: string }} params
 */
async function deleteImage({ provider, storageKey }) {
    if (!storageKey) {
        return;
    }
    await getProvider(provider || DEFAULT_PROVIDER).remove({ storageKey });
}

module.exports = {
    ImageHostError,
    isImageHostConfigured,
    prepareImage,
    uploadImage,
    deleteImage,
};
