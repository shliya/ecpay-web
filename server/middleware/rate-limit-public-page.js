const { rateLimit } = require('express-rate-limit');

const WINDOW_MS = 5 * 60 * 1000;
const MAX_REQUESTS = 300;

/**
 * 公開個人頁限流：每個 IP 5 分鐘 300 次。
 * 正常瀏覽遠低於此；主要擋掃描 slug 與大量抓取。
 */
const publicPageRateLimiter = rateLimit({
    windowMs: WINDOW_MS,
    max: MAX_REQUESTS,
    message: { error: '請求過於頻繁，請稍後再試' },
    standardHeaders: true,
    legacyHeaders: false,
    handler: (req, res, next, options) => {
        const ip = req.ip || req.connection?.remoteAddress || 'unknown';
        console.log(
            `[RateLimit] 公開個人頁觸發限制 - IP: ${ip}, path: ${req.originalUrl}`
        );
        res.status(options.statusCode || 429).json(options.message);
    },
});

module.exports = publicPageRateLimiter;
