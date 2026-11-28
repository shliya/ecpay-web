const express = require('express');
const publicPageRateLimiter = require('../../middleware/rate-limit-public-page');
const {
    handleGetPublicPage,
} = require('../../route-handlers/creator-page/public-handlers');

/** 不需登入的公開資料（觀眾瀏覽用） */
const router = new express.Router();

router.get('/creator-page/:slug', publicPageRateLimiter, handleGetPublicPage);

module.exports = router;
