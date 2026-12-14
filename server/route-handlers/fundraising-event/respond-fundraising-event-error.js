const { ENUM_FUNDRAISING_EVENT_ERROR } = require('../../lib/enum');

/** 編輯／重新開啟失敗原因 → HTTP 回應 */
const FUNDRAISING_EVENT_ERROR_RESPONSE = {
    [ENUM_FUNDRAISING_EVENT_ERROR.NOT_FOUND]: {
        status: 404,
        error: '活動不存在',
    },
    [ENUM_FUNDRAISING_EVENT_ERROR.INVALID_NAME]: {
        status: 400,
        error: '活動名稱必填，且不能超過 100 個字元',
    },
    [ENUM_FUNDRAISING_EVENT_ERROR.INVALID_DATE]: {
        status: 400,
        error: '日期格式錯誤',
    },
    [ENUM_FUNDRAISING_EVENT_ERROR.END_NOT_AFTER_START]: {
        status: 400,
        error: '結束日期必須晚於開始日期',
    },
    [ENUM_FUNDRAISING_EVENT_ERROR.END_NOT_IN_FUTURE]: {
        status: 400,
        error: '活動已過期，請把結束日期延到明天以後',
    },
};

/**
 * @param {import('express').Response} res
 * @param {string} code ENUM_FUNDRAISING_EVENT_ERROR
 */
function respondFundraisingEventError(res, code) {
    const response = FUNDRAISING_EVENT_ERROR_RESPONSE[code] || {
        status: 400,
        error: '無法更新活動',
    };
    res.status(response.status).json({ error: response.error, code });
}

module.exports = { respondFundraisingEventError };
