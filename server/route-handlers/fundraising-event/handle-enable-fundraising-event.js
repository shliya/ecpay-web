const { reopenFundraisingEvent } = require('../../service/fundraising-events');
const { getSafeApiErrorMessage } = require('../../lib/safe-error-message');
const {
    respondFundraisingEventError,
} = require('./respond-fundraising-event-error');

/**
 * 開啟／恢復活動。body 可選擇性帶 startMonth、endMonth（YYYY-MM-DD）
 * 以延長已過期的活動。
 */
module.exports = async (req, res) => {
    try {
        const { merchantId, id } = req.params;
        const { startMonth, endMonth } = req.body || {};

        const result = await reopenFundraisingEvent({
            id,
            merchantId,
            startMonth,
            endMonth,
        });

        if (!result.ok) {
            respondFundraisingEventError(res, result.code);
            return;
        }

        res.json({ success: true, costRecalculated: result.costRecalculated });
    } catch (error) {
        console.error('啟用募資活動時發生錯誤:', error);
        res.status(500).json({ error: getSafeApiErrorMessage(error) });
    }
};
