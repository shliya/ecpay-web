/**
 * 募資活動列表是否要一併列出已結束的活動（`?includeInactive=1` 或 `true`）。
 * 路由與 handler 共用同一個判斷，避免「驗證時沒擋到、查詢時卻放行」的落差。
 * @param {object} [query] req.query
 * @returns {boolean}
 */
function isIncludeInactiveQuery(query) {
    const value = String(query?.includeInactive ?? '')
        .trim()
        .toLowerCase();
    return value === '1' || value === 'true';
}

module.exports = { isIncludeInactiveQuery };
