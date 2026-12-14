const { editFundraisingEvent } = require('../../service/fundraising-events');
const { getSafeApiErrorMessage } = require('../../lib/safe-error-message');
const {
    respondFundraisingEventError,
} = require('./respond-fundraising-event-error');

/**
 * 編輯活動。body 皆為選填：
 *   - eventName：新標題
 *   - endMonth：新結束日（YYYY-MM-DD）
 *   - reopen：true 時儲存後改為進行中（用來重新開啟已關閉的活動）
 */
module.exports = async (req, res) => {
    try {
        const { merchantId, id } = req.params;
        const { eventName, endMonth, reopen } = req.body || {};

        const result = await editFundraisingEvent({
            id,
            merchantId,
            eventName,
            endMonth,
            reopen: reopen === true,
        });

        if (!result.ok) {
            respondFundraisingEventError(res, result.code);
            return;
        }

        res.json({ success: true, costRecalculated: result.costRecalculated });
    } catch (error) {
        console.error('更新募資活動時發生錯誤:', error);
        res.status(500).json({ error: getSafeApiErrorMessage(error) });
    }
};
