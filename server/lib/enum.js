const ENUM_FUNDRAISING_EVENT_STATUS = {
    INACTIVE: 0, //關閉
    ACTIVE: 1, //啟動
    PAUSE: 2, //暫停
};
const ENUM_FUNDRAISING_EVENT_TYPE = {
    DOWN: 1, // 下降
    UP: 2, // 上升
    BLOOD_PRESSURE: 3, // 血壓
};

const ENUM_ICHIBAN_EVENT_STATUS = {
    ACTIVE: 1, // 進行中
    ENDED: 2, // 已結束
    PAUSED: 3, // 暫停
};

const ENUM_ICHIBAN_CARD_STATUS = {
    CLOSED: 0, // 卡片未開
    LOCKED: 1, // 卡片鎖定
    OPENED: 2, // 卡片開啟
};

const ENUM_DONATION_TYPE = {
    ECPAY: 1, // 綠界支付
    YOUTUBE_SUPER_CHAT: 2, // YouTube Super Chat
    PAYUNI: 3, // PAYUNi 支付
    OPAY: 4, // 歐付寶 OPay AIO
    LARGE_CROWDFUNDING: 5, // 大型募資
};

const ENUM_MERCHANT_MEMBER_STATUS = {
    ACTIVE: 'active', // 有效
};

const ENUM_MERCHANT_MEMBER_ROLE = {
    OWNER: 'owner', // 店主（目前一律 owner）
    MEMBER: 'member', // 協作成員（未來多店協作才會出現）
};

/** 綁定方式：merchant_member.bound_via 與 merchant_bind_audit.method */
const ENUM_MERCHANT_BIND_METHOD = {
    TEST: 'test', // 測試商店
    TOTP: 'totp', // TOTP 驗證碼
    SESSION: 'session', // TOTP session token
    ADMIN: 'admin', // 管理員手動綁定
    CREATED: 'created', // 建立商店時自動綁定
};

/** merchant_bind_audit.action */
const ENUM_MERCHANT_BIND_ACTION = {
    BIND: 'bind', // 綁定
    UNBIND: 'unbind', // 解綁
};

/** merchant_bind_audit.result */
const ENUM_MERCHANT_BIND_RESULT = {
    SUCCESS: 'success', // 成功
    FAILED: 'failed', // 失敗
};

/** 綁定失敗的原因碼，前端據此顯示對應訊息 */
const ENUM_MERCHANT_BIND_ERROR = {
    MERCHANT_NOT_FOUND: 'merchant_not_found', // 商店不存在
    ALREADY_BOUND_BY_OTHER: 'already_bound_by_other', // 商店已被其他帳號綁定
    USER_HAS_OTHER_MERCHANT: 'user_has_other_merchant', // 此帳號已綁定其他商店
};

/** 圖床 provider；merchant_assets.provider 存的就是這個值 */
const ENUM_IMAGE_HOST_PROVIDER = {
    SUPABASE: 'supabase', // Supabase Storage
};

/** lib/image-host 丟出的錯誤碼 */
const ENUM_IMAGE_HOST_ERROR = {
    INVALID_IMAGE: 'invalid_image', // 不是支援的圖片格式或檔案毀損
    TOO_LARGE: 'too_large', // 超過單張大小上限
    NOT_CONFIGURED: 'not_configured', // 圖床未設定金鑰或 provider 不存在
    UPLOAD_FAILED: 'upload_failed', // 圖床回錯誤
};

const ENUM_MERCHANT_ASSET_STATUS = {
    ACTIVE: 'active', // 使用中
    DELETED: 'deleted', // 已刪除（軟刪除）
};

/** service/merchant-asset 丟出的錯誤碼 */
const ENUM_MERCHANT_ASSET_ERROR = {
    MERCHANT_NOT_FOUND: 'merchant_not_found', // 商店不存在
    ASSET_NOT_FOUND: 'asset_not_found', // 圖片不存在或不屬於該商店
    QUOTA_EXCEEDED: 'quota_exceeded', // 超過每店配額
    STORAGE_FULL: 'storage_full', // 全站圖片空間已達上限
};

/** 商店圖庫的上限（前端 app/js/asset-api.js 的 MAX_UPLOAD_BYTES 需同步） */
const MERCHANT_ASSET_LIMIT = {
    MAX_IMAGE_BYTES: 5 * 1024 * 1024, // 單張上限
    MAX_ASSETS_PER_MERCHANT: 200, // 每店張數上限
    MAX_BYTES_PER_MERCHANT: 200 * 1024 * 1024, // 每店總容量上限
    /**
     * 全站總容量上限（所有商店合計）。任何 Google 帳號都能建店，
     * 沒有總上限的話，開幾個帳號就能塞滿 Supabase 專案，讓所有商店無法上傳。
     * 預設值為 Supabase 免費方案 1GB 留餘裕；升級方案後以環境變數
     * ASSET_TOTAL_MAX_MB 調整，不必改程式。
     */
    DEFAULT_MAX_TOTAL_BYTES: 800 * 1024 * 1024,
    LIST_DEFAULT_LIMIT: 30, // 圖庫列表預設每頁筆數
    LIST_MAX_LIMIT: 100, // 圖庫列表每頁筆數上限
};

/**
 * PostgreSQL advisory lock 的 key，全專案不可重複。
 * 新增時在這裡登記，避免不同功能誤用同一把鎖互相卡住。
 */
const ENUM_ADVISORY_LOCK_KEY = {
    MERCHANT_ASSET_WRITE: 7346201, // 圖庫寫入：配額檢查與新增必須序列化
};

module.exports = {
    ENUM_FUNDRAISING_EVENT_STATUS,
    ENUM_FUNDRAISING_EVENT_TYPE,
    ENUM_ICHIBAN_EVENT_STATUS,
    ENUM_ICHIBAN_CARD_STATUS,
    ENUM_DONATION_TYPE,
    ENUM_MERCHANT_MEMBER_STATUS,
    ENUM_MERCHANT_MEMBER_ROLE,
    ENUM_MERCHANT_BIND_METHOD,
    ENUM_MERCHANT_BIND_ACTION,
    ENUM_MERCHANT_BIND_RESULT,
    ENUM_MERCHANT_BIND_ERROR,
    ENUM_IMAGE_HOST_PROVIDER,
    ENUM_IMAGE_HOST_ERROR,
    ENUM_MERCHANT_ASSET_STATUS,
    ENUM_MERCHANT_ASSET_ERROR,
    MERCHANT_ASSET_LIMIT,
    ENUM_ADVISORY_LOCK_KEY,
};
