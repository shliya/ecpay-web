const { ImageHostError } = require('../../lib/image-host');
const { AssetError } = require('../../service/merchant-asset');
const {
    ENUM_IMAGE_HOST_ERROR,
    ENUM_MERCHANT_ASSET_ERROR,
} = require('../../lib/enum');

const STATUS_BY_CODE = {
    [ENUM_IMAGE_HOST_ERROR.INVALID_IMAGE]: 400,
    [ENUM_IMAGE_HOST_ERROR.TOO_LARGE]: 413,
    [ENUM_IMAGE_HOST_ERROR.NOT_CONFIGURED]: 503,
    [ENUM_IMAGE_HOST_ERROR.UPLOAD_FAILED]: 502,
    [ENUM_MERCHANT_ASSET_ERROR.MERCHANT_NOT_FOUND]: 404,
    [ENUM_MERCHANT_ASSET_ERROR.ASSET_NOT_FOUND]: 404,
    [ENUM_MERCHANT_ASSET_ERROR.QUOTA_EXCEEDED]: 409,
    [ENUM_MERCHANT_ASSET_ERROR.STORAGE_FULL]: 503,
};

/**
 * 圖庫 API 共用的錯誤回應：已知錯誤回對應狀態與訊息，其他一律 500。
 * @param {import('express').Response} res
 * @param {unknown} error
 * @param {string} tag log 前綴
 * @param {string} fallbackMessage
 */
function respondAssetError(res, error, tag, fallbackMessage) {
    if (
        (error instanceof ImageHostError || error instanceof AssetError) &&
        STATUS_BY_CODE[error.code]
    ) {
        res.status(STATUS_BY_CODE[error.code]).json({
            error: error.message,
            code: error.code,
        });
        return;
    }
    console.error(tag, error);
    res.status(500).json({ error: fallbackMessage });
}

module.exports = respondAssetError;
