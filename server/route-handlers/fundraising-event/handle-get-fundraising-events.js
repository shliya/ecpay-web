const {
    getFundraisingEventsByMerchantId,
} = require('../../service/fundraising-events');
const {
    isIncludeInactiveQuery,
} = require('../../lib/fundraising-event-list-query');
const { getSafeApiErrorMessage } = require('../../lib/safe-error-message');

/**
 * 列出商店的募資活動。帶 `?includeInactive=1` 時一併列出已結束的活動；
 * 這個情況的身分驗證由路由負責（見 routes/hamster-tools/fundraising-event.js）。
 */
module.exports = async (req, res) => {
    try {
        const { merchantId } = req.params;
        const events = await getFundraisingEventsByMerchantId(merchantId, {
            includeInactive: isIncludeInactiveQuery(req.query),
        });
        res.json(events);
    } catch (error) {
        console.error('取得募資活動列表時發生錯誤:', error);
        res.status(500).json({ error: getSafeApiErrorMessage(error) });
    }
};
