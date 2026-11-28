const { CreatorPageError } = require('../../lib/creator-page/errors');
const {
    ENUM_CREATOR_PAGE_ERROR: CREATOR_PAGE_ERROR,
} = require('../../lib/enum');

const HTTP_STATUS_BY_ERROR_CODE = {
    [CREATOR_PAGE_ERROR.MERCHANT_NOT_FOUND]: 404,
    [CREATOR_PAGE_ERROR.PAGE_NOT_FOUND]: 404,
    [CREATOR_PAGE_ERROR.INVALID_CONTENT]: 400,
    [CREATOR_PAGE_ERROR.INVALID_SLUG]: 400,
    [CREATOR_PAGE_ERROR.SLUG_RESERVED]: 400,
    [CREATOR_PAGE_ERROR.SLUG_TAKEN]: 409,
    [CREATOR_PAGE_ERROR.SLUG_REQUIRED]: 400,
    [CREATOR_PAGE_ERROR.VERSION_CONFLICT]: 409,
    [CREATOR_PAGE_ERROR.DISABLED]: 403,
};

/**
 * 個人頁 API 共用的錯誤回應：已知錯誤回對應狀態與訊息，其他一律 500。
 * @param {import('express').Response} res
 * @param {unknown} error
 * @param {string} tag
 * @param {string} fallbackMessage
 */
function respondCreatorPageError(res, error, tag, fallbackMessage) {
    if (
        error instanceof CreatorPageError &&
        HTTP_STATUS_BY_ERROR_CODE[error.code]
    ) {
        res.status(HTTP_STATUS_BY_ERROR_CODE[error.code]).json({
            error: error.message,
            code: error.code,
        });
        return;
    }
    console.error(tag, error);
    res.status(500).json({ error: fallbackMessage });
}

module.exports = respondCreatorPageError;
