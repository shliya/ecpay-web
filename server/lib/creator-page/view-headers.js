/**
 * 個人頁（/p/:slug）的回應 header。
 *
 * - noindex：個人頁只透過實況主貼的連結進入，不讓搜尋引擎收錄
 * - CSP：頁面會顯示實況主填的內容，限制只能載入自己的 script、
 *   只能嵌入 YouTube／Twitch、圖片只能來自自己與圖床，多一層防 XSS
 * - frame-ancestors 'none'：不讓其他網站把個人頁包在 iframe 裡（防點擊劫持）
 *
 * 字型用 Google Fonts（中文字型會切片，只下載用到的字），因此只為它開放
 * style-src 的 fonts.googleapis.com 與 font-src 的 fonts.gstatic.com。
 * 主題顏色以 CSSOM（element.style.setProperty）設定，不需要 'unsafe-inline'。
 */

const GOOGLE_FONTS_STYLESHEET_ORIGIN = 'https://fonts.googleapis.com';
const GOOGLE_FONTS_FILE_ORIGIN = 'https://fonts.gstatic.com';

/** 圖床網域（只取 origin；設定錯誤時略過，不影響頁面運作） */
function getImageHostOrigin() {
    try {
        return new URL(String(process.env.SUPABASE_URL || '').trim()).origin;
    } catch (_) {
        return null;
    }
}

function buildCreatorPageCsp() {
    const imageHost = getImageHostOrigin();
    const imageSources = ["'self'", 'data:', 'https://i.ytimg.com'];
    if (imageHost) {
        imageSources.push(imageHost);
    }
    return [
        "default-src 'self'",
        "script-src 'self'",
        `style-src 'self' ${GOOGLE_FONTS_STYLESHEET_ORIGIN}`,
        `img-src ${imageSources.join(' ')}`,
        `font-src 'self' ${GOOGLE_FONTS_FILE_ORIGIN}`,
        "connect-src 'self'",
        'frame-src https://www.youtube-nocookie.com https://player.twitch.tv',
        "media-src 'none'",
        "object-src 'none'",
        "base-uri 'none'",
        "form-action 'self'",
        "frame-ancestors 'none'",
    ].join('; ');
}

/** @param {import('express').Response} res */
function applyCreatorPageViewHeaders(res) {
    res.set({
        'Content-Security-Policy': buildCreatorPageCsp(),
        'X-Robots-Tag': 'noindex, nofollow',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'strict-origin-when-cross-origin',
    });
}

module.exports = { buildCreatorPageCsp, applyCreatorPageViewHeaders };
