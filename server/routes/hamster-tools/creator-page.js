const express = require('express');
const requireMerchantAuth = require('../../middleware/require-merchant-auth');
const {
    handleGetOwnerPage,
    handleSaveDraft,
    handlePublish,
    handleUnpublish,
    handleSetSlug,
} = require('../../route-handlers/creator-page/owner-handlers');

/** 實況主編輯個人頁：每一支都需要商店驗證 */
const router = new express.Router();

router.get('/id=:merchantId', requireMerchantAuth, handleGetOwnerPage);
router.put('/id=:merchantId', requireMerchantAuth, handleSaveDraft);
router.post('/id=:merchantId/publish', requireMerchantAuth, handlePublish);
router.post('/id=:merchantId/unpublish', requireMerchantAuth, handleUnpublish);
router.patch('/id=:merchantId/slug', requireMerchantAuth, handleSetSlug);

module.exports = router;
