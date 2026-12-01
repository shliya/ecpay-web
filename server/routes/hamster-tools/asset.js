const express = require('express');
const requireMerchantAuth = require('../../middleware/require-merchant-auth');
const assetUploadRateLimiter = require('../../middleware/rate-limit-asset-upload');
const parseImageBody = require('../../middleware/parse-image-body');
const {
    handleUploadAssetRequest,
    handleListAssetsRequest,
    handleDeleteAssetRequest,
} = require('../../route-handlers/asset');

const router = new express.Router();

// 順序：限流 → 驗證 → 才讀 body。驗證不過的請求不讀圖片內容
router.post(
    '/id=:merchantId',
    assetUploadRateLimiter,
    requireMerchantAuth,
    parseImageBody,
    handleUploadAssetRequest
);

router.get('/id=:merchantId', requireMerchantAuth, handleListAssetsRequest);

router.delete(
    '/id=:merchantId/:assetId',
    requireMerchantAuth,
    handleDeleteAssetRequest
);

module.exports = router;
