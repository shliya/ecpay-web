/**
 * 募資活動起迄日期的共用工具。
 *
 * 活動日期以 `YYYY-MM-DD` 存成 UTC 午夜（Sequelize 預設時區 +00:00），
 * 「查看斗內」與每日 cost 對帳也都用 UTC 日期字串比對，這裡沿用同一套表示法。
 */

const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TAIPEI_OFFSET_MS = 8 * 60 * 60 * 1000;

/**
 * 活動時間轉成 UTC 日期字串 `YYYY-MM-DD`；無效時回空字串。
 * 與 app/event-list.js 的 `toDateOnlyParam` 一致。
 * @param {Date|string|null|undefined} value
 * @returns {string}
 */
function toUtcDateOnly(value) {
    if (value == null || value === '') {
        return '';
    }
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
        return '';
    }
    return date.toISOString().slice(0, 10);
}

/**
 * 是否為存在的日期（擋掉 2025-02-30 這類會被 Date 自動進位的值）。
 * @param {unknown} value
 * @returns {boolean}
 */
function isValidDateOnly(value) {
    if (typeof value !== 'string' || !DATE_ONLY_PATTERN.test(value)) {
        return false;
    }
    return toUtcDateOnly(`${value}T00:00:00.000Z`) === value;
}

/**
 * 台灣時間的「今天」，格式 `YYYY-MM-DD`。
 * @param {Date} [now]
 * @returns {string}
 */
function getTaipeiTodayDateOnly(now = new Date()) {
    return new Date(now.getTime() + TAIPEI_OFFSET_MS)
        .toISOString()
        .slice(0, 10);
}

/**
 * 結束日是否「最早明天（台灣時間）」。
 *
 * 自動過期是用 `endMonth < now` 判斷，而 endMonth 存的是結束日的 UTC 午夜
 * （台灣早上 8 點），所以結束日設成今天的話，最多一小時內就會再被關掉。
 * 過期邏輯另案處理前，重新開啟一律要求結束日至少是明天。
 * @param {string} endDateOnly `YYYY-MM-DD`
 * @param {Date} [now]
 * @returns {boolean}
 */
function isEndDateInFuture(endDateOnly, now = new Date()) {
    return endDateOnly > getTaipeiTodayDateOnly(now);
}

/**
 * `YYYY-MM-DD` 轉成要寫進資料庫的 UTC 午夜。
 * @param {string} dateOnly
 * @returns {Date}
 */
function dateOnlyToUtcMidnight(dateOnly) {
    return new Date(`${dateOnly}T00:00:00.000Z`);
}

module.exports = {
    toUtcDateOnly,
    isValidDateOnly,
    getTaipeiTodayDateOnly,
    isEndDateInFuture,
    dateOnlyToUtcMidnight,
};
