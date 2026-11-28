/**
 * 實況主編輯個人頁的 API（路由皆已掛 requireMerchantAuth）。
 */
const service = require('../../service/creator-page');
const respond = require('./respond-creator-page-error');

/** GET /creator-page/id=:merchantId */
async function handleGetOwnerPage(req, res) {
    try {
        res.json(
            await service.getOwnerPage({ merchantId: req.params.merchantId })
        );
    } catch (error) {
        respond(res, error, '[creator-page:get]', '讀取個人頁失敗');
    }
}

/** PUT /creator-page/id=:merchantId  body: { version, content } */
async function handleSaveDraft(req, res) {
    try {
        res.json(
            await service.saveDraft({
                merchantId: req.params.merchantId,
                version: req.body?.version,
                content: req.body?.content,
            })
        );
    } catch (error) {
        respond(res, error, '[creator-page:save]', '儲存個人頁失敗');
    }
}

/** POST /creator-page/id=:merchantId/publish  body: { version } */
async function handlePublish(req, res) {
    try {
        res.json(
            await service.publish({
                merchantId: req.params.merchantId,
                version: req.body?.version,
            })
        );
    } catch (error) {
        respond(res, error, '[creator-page:publish]', '發佈個人頁失敗');
    }
}

/** POST /creator-page/id=:merchantId/unpublish */
async function handleUnpublish(req, res) {
    try {
        res.json(
            await service.unpublish({ merchantId: req.params.merchantId })
        );
    } catch (error) {
        respond(res, error, '[creator-page:unpublish]', '取消發佈失敗');
    }
}

/** PATCH /creator-page/id=:merchantId/slug  body: { slug } */
async function handleSetSlug(req, res) {
    try {
        res.json(
            await service.setSlug({
                merchantId: req.params.merchantId,
                slug: req.body?.slug,
            })
        );
    } catch (error) {
        respond(res, error, '[creator-page:slug]', '設定網址代稱失敗');
    }
}

module.exports = {
    handleGetOwnerPage,
    handleSaveDraft,
    handlePublish,
    handleUnpublish,
    handleSetSlug,
};
