const service = require('../../service/creator-page');
const respond = require('../creator-page/respond-creator-page-error');

/**
 * POST /admin/creator-pages/:merchantId/disable  body: { reason }
 * POST /admin/creator-pages/:merchantId/enable
 *
 * 管理員下架個人頁（例如冒充他人）。下架後公開頁回 404，實況主無法自行重新發佈。
 * @param {boolean} disabled
 */
function createHandler(disabled) {
    return async (req, res) => {
        try {
            const result = await service.setDisabledByAdmin({
                merchantId: req.params.merchantId,
                disabled,
                reason: req.body?.reason,
            });
            console.log(
                `[admin] ${req.adminUser?.email || 'unknown'} ${disabled ? '下架' : '恢復'}個人頁 ` +
                    `${result.merchantId}（${result.slug || '未設定代稱'}）`
            );
            res.json(result);
        } catch (error) {
            respond(res, error, '[admin:creator-page]', '更新個人頁狀態失敗');
        }
    };
}

module.exports = {
    handleDisableCreatorPage: createHandler(true),
    handleEnableCreatorPage: createHandler(false),
};
