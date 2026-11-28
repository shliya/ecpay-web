/**
 * 個人頁網址代稱（/p/{slug}）：小寫英數與連字號，頭尾不可為連字號、不可連續連字號。
 */
const {
    ENUM_CREATOR_PAGE_ERROR,
    CREATOR_PAGE_LIMIT: { SLUG_MIN, SLUG_MAX },
    CREATOR_PAGE_RESERVED_SLUGS,
} = require('../enum');
const { CreatorPageError } = require('./errors');

const RESERVED = new Set(CREATOR_PAGE_RESERVED_SLUGS);
const SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/;

/**
 * 只做格式判斷，不丟錯（給公開路由快速擋掉明顯無效的網址）。
 * @param {unknown} raw
 * @returns {string|null} 正規化後的 slug，或 null
 */
function parseSlug(raw) {
    const slug = String(raw ?? '')
        .trim()
        .toLowerCase();
    if (
        slug.length < SLUG_MIN ||
        slug.length > SLUG_MAX ||
        !SLUG_PATTERN.test(slug) ||
        slug.includes('--')
    ) {
        return null;
    }
    return slug;
}

/**
 * 實況主設定 slug 時使用：格式錯誤或保留字丟 CreatorPageError。
 * @param {unknown} raw
 * @returns {string}
 */
function normalizeSlugOrThrow(raw) {
    const slug = parseSlug(raw);
    if (!slug) {
        throw new CreatorPageError(
            ENUM_CREATOR_PAGE_ERROR.INVALID_SLUG,
            `網址代稱需為 ${SLUG_MIN}～${SLUG_MAX} 個字元的小寫英文、數字或連字號，且頭尾不可為連字號`
        );
    }
    if (RESERVED.has(slug)) {
        throw new CreatorPageError(
            ENUM_CREATOR_PAGE_ERROR.SLUG_RESERVED,
            '這個網址代稱是系統保留字，請換一個'
        );
    }
    return slug;
}

module.exports = { parseSlug, normalizeSlugOrThrow };
