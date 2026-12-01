/**
 * 觀眾讀取個人頁（不需登入）。
 */
const path = require('path');
const fs = require('fs');
const service = require('../../service/creator-page');
const {
    applyCreatorPageViewHeaders,
} = require('../../lib/creator-page/view-headers');

const PAGE_FILE = path.join(
    __dirname,
    '..',
    '..',
    '..',
    'public',
    'creator-page.html'
);

const NOT_FOUND_HTML =
    '<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<meta name="robots" content="noindex"><title>找不到頁面</title></head>' +
    // 不用 style 屬性：這個回應同樣套用 CSP（style-src 'self'），內嵌樣式會被擋
    '<body><h1>找不到這個頁面</h1><p>網址可能有誤，或頁面已關閉。</p></body></html>';

/**
 * GET /api/v1/public/creator-page/:slug
 * 不存在、未發佈、被下架一律 404，不透露是哪一種。
 */
async function handleGetPublicPage(req, res) {
    try {
        const page = await service.getPublicPage({ slug: req.params.slug });
        res.set('X-Robots-Tag', 'noindex');
        if (!page) {
            res.status(404).json({ error: '找不到這個頁面' });
            return;
        }
        // 短暫快取：減輕熱門頁面的資料庫負擔；下架最多延遲這麼久生效
        res.set('Cache-Control', 'public, max-age=30');
        res.json(page);
    } catch (error) {
        console.error('[creator-page:public]', error);
        res.status(500).json({ error: '讀取頁面失敗' });
    }
}

/**
 * GET /p/:slug
 * 先確認頁面存在才回傳 HTML，讓失效的連結拿到真正的 404。
 */
async function handleViewPage(req, res) {
    applyCreatorPageViewHeaders(res);
    try {
        const available = await service.isPublicPageAvailable(req.params.slug);
        if (!available) {
            res.status(404).type('html').send(NOT_FOUND_HTML);
            return;
        }
        if (!fs.existsSync(PAGE_FILE)) {
            res.status(503).type('text').send('頁面尚未建置');
            return;
        }
        res.set('Cache-Control', 'no-cache');
        res.sendFile(PAGE_FILE);
    } catch (error) {
        console.error('[creator-page:view]', error);
        res.status(500).type('text').send('伺服器錯誤');
    }
}

module.exports = { handleGetPublicPage, handleViewPage };
