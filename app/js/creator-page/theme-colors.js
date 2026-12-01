/**
 * 個人頁配色計算（純函式，不碰 DOM）。
 *
 * 用 CommonJS 寫：webpack 可直接 import，Jest 也能直接 require 測試
 * （專案沒有 Babel，Jest 無法載入 ES module）。
 */

const HEX_COLOR_PATTERN = /^#([0-9a-f]{6})$/i;
const LIGHT_TEXT_COLOR = '#ffffff';
/**
 * 用純黑而非深灰：黑與白之中「較高的那個」對比，對任何背景色都至少 4.58:1，
 * 保證過 WCAG AA（4.5:1）。改用 #111111 時，#777777 這類中間調兩邊都只有 4.48:1。
 */
const DARK_TEXT_COLOR = '#000000';

/**
 * @param {string} hexColor #RRGGBB
 * @returns {{ red: number, green: number, blue: number } | null}
 */
function parseHexColor(hexColor) {
    const match = HEX_COLOR_PATTERN.exec(String(hexColor || '').trim());
    if (!match) {
        return null;
    }
    const value = parseInt(match[1], 16);
    return {
        red: (value >> 16) & 0xff,
        green: (value >> 8) & 0xff,
        blue: value & 0xff,
    };
}

/** WCAG 相對亮度（0 = 黑、1 = 白） */
function getRelativeLuminance(hexColor) {
    const rgb = parseHexColor(hexColor);
    if (!rgb) {
        return null;
    }
    const toLinear = channel => {
        const normalized = channel / 255;
        return normalized <= 0.03928
            ? normalized / 12.92
            : ((normalized + 0.055) / 1.055) ** 2.4;
    };
    return (
        0.2126 * toLinear(rgb.red) +
        0.7152 * toLinear(rgb.green) +
        0.0722 * toLinear(rgb.blue)
    );
}

/** WCAG 對比值（1～21） */
function getContrastRatio(firstHexColor, secondHexColor) {
    const firstLuminance = getRelativeLuminance(firstHexColor);
    const secondLuminance = getRelativeLuminance(secondHexColor);
    if (firstLuminance == null || secondLuminance == null) {
        return null;
    }
    const lighter = Math.max(firstLuminance, secondLuminance);
    const darker = Math.min(firstLuminance, secondLuminance);
    return (lighter + 0.05) / (darker + 0.05);
}

/**
 * 背景色上要放深字還是淺字：選對比較高的那一個。
 * 主題色、背景色都是實況主自選的，不能寫死文字顏色。
 * @returns {string} '#000000' 或 '#ffffff'
 */
function getReadableTextColor(backgroundHexColor) {
    const contrastWithDark = getContrastRatio(
        backgroundHexColor,
        DARK_TEXT_COLOR
    );
    const contrastWithLight = getContrastRatio(
        backgroundHexColor,
        LIGHT_TEXT_COLOR
    );
    if (contrastWithDark == null || contrastWithLight == null) {
        return DARK_TEXT_COLOR;
    }
    return contrastWithDark >= contrastWithLight
        ? DARK_TEXT_COLOR
        : LIGHT_TEXT_COLOR;
}

/** 背景適合淺字（= 深色背景）時回 true */
function isDarkColor(hexColor) {
    return getReadableTextColor(hexColor) === LIGHT_TEXT_COLOR;
}

/**
 * 轉成可安全放進 CSS 的 url(...)。只接受 https 網址，
 * 並把會跳出字串的字元編碼，避免網址內容被當成 CSS 解讀。
 * @returns {string|null}
 */
function toCssUrl(imageUrl) {
    let parsedUrl;
    try {
        parsedUrl = new URL(String(imageUrl || ''));
    } catch (_) {
        return null;
    }
    if (parsedUrl.protocol !== 'https:') {
        return null;
    }
    const escapedUrl = parsedUrl.href.replace(
        /["'\\()\s]/g,
        character => '%' + character.charCodeAt(0).toString(16).padStart(2, '0')
    );
    return `url("${escapedUrl}")`;
}

module.exports = {
    parseHexColor,
    getRelativeLuminance,
    getContrastRatio,
    getReadableTextColor,
    isDarkColor,
    toCssUrl,
    LIGHT_TEXT_COLOR,
    DARK_TEXT_COLOR,
};
