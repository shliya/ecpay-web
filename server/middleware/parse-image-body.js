const express = require('express');
const {
    MERCHANT_ASSET_LIMIT: { MAX_IMAGE_BYTES },
} = require('../lib/enum');

/**
 * 把請求 body 讀成 Buffer（前端直接 fetch(url, { body: file })）。
 * 不用 multipart，免裝 multer；格式驗證交給 lib/image-host 看檔頭。
 *
 * 必須掛在驗證之後：未驗證的請求不該讓伺服器讀進 10MB。
 *
 * 只接受 Content-Type: image/*。HTML 表單只能送出 urlencoded／multipart／text/plain，
 * 限定 image/* 後，跨站表單（CSRF）送來的內容在這裡就被拒絕，
 * 不必依賴 cookie 的 SameSite 設定。這只是第一道過濾，真正的格式判斷仍看檔頭。
 */
const rawParser = express.raw({ type: 'image/*', limit: MAX_IMAGE_BYTES });

function parseImageBody(req, res, next) {
    if (!req.is('image/*')) {
        res.status(415).json({ error: '只接受圖片上傳' });
        return;
    }
    rawParser(req, res, error => {
        if (!error) {
            next();
            return;
        }
        if (error.type === 'entity.too.large') {
            res.status(413).json({
                error: `圖片不可超過 ${MAX_IMAGE_BYTES / 1024 / 1024}MB`,
            });
            return;
        }
        res.status(400).json({ error: '無法讀取上傳內容' });
    });
}

module.exports = parseImageBody;
