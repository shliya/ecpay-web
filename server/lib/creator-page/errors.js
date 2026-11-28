class CreatorPageError extends Error {
    /**
     * @param {string} code ENUM_CREATOR_PAGE_ERROR 之一（見 lib/enum.js）
     * @param {string} message 可直接顯示給實況主的訊息
     */
    constructor(code, message) {
        super(message);
        this.name = 'CreatorPageError';
        this.code = code;
    }
}

module.exports = { CreatorPageError };
