const { rateLimit } = require('express-rate-limit');

const UPLOAD_WINDOW_MS = 10 * 60 * 1000;
const UPLOAD_MAX_REQUESTS = 30;

/** 圖片上傳限流：每個 IP 10 分鐘 30 張，防止灌爆圖床空間與流量 */
const assetUploadRateLimiter = rateLimit({
    windowMs: UPLOAD_WINDOW_MS,
    max: UPLOAD_MAX_REQUESTS,
    message: { error: '上傳太頻繁，請稍後再試' },
    standardHeaders: true,
    legacyHeaders: false,
    handler: (req, res, next, options) => {
        const ip = req.ip || req.connection?.remoteAddress || 'unknown';
        console.log(
            `[RateLimit] 圖片上傳觸發限制 - IP: ${ip}, path: ${req.originalUrl}`
        );
        res.status(options.statusCode || 429).json(options.message);
    },
});

module.exports = assetUploadRateLimiter;
