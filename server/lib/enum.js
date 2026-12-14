const ENUM_FUNDRAISING_EVENT_STATUS = {
    INACTIVE: 0, //關閉
    ACTIVE: 1, //啟動
    PAUSE: 2, //暫停
};
/** 編輯／重新開啟募資活動失敗的原因 */
const ENUM_FUNDRAISING_EVENT_ERROR = {
    NOT_FOUND: 'not_found',
    INVALID_NAME: 'invalid_name',
    INVALID_DATE: 'invalid_date',
    END_NOT_AFTER_START: 'end_not_after_start',
    END_NOT_IN_FUTURE: 'end_not_in_future',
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
    MAX_IMAGE_BYTES: 10 * 1024 * 1024, // 單張上限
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

/** 個人頁發佈狀態（由實況主切換；管理員下架另以 disabled_at 記錄） */
const ENUM_CREATOR_PAGE_STATUS = {
    DRAFT: 'draft', // 未發佈：公開頁回 404
    PUBLISHED: 'published', // 已發佈
};

/** service/creator-page 丟出的錯誤碼 */
const ENUM_CREATOR_PAGE_ERROR = {
    MERCHANT_NOT_FOUND: 'merchant_not_found', // 商店不存在
    PAGE_NOT_FOUND: 'page_not_found', // 尚未建立個人頁
    INVALID_CONTENT: 'invalid_content', // 頁面內容驗證失敗
    INVALID_SLUG: 'invalid_slug', // 網址代稱格式錯誤
    SLUG_RESERVED: 'slug_reserved', // 網址代稱為系統保留字
    SLUG_TAKEN: 'slug_taken', // 網址代稱已被使用
    SLUG_REQUIRED: 'slug_required', // 尚未設定網址代稱，不能發佈
    VERSION_CONFLICT: 'version_conflict', // 內容已在其他地方被修改
    DISABLED: 'disabled', // 已被管理員停用
};

/** 個人頁區塊類型 */
const ENUM_CREATOR_BLOCK_TYPE = {
    DONATE: 'donate', // 斗內按鈕（網址由 server 產生）
    LINK: 'link', // 一般連結
    SOCIAL: 'social', // 社群圖示列
    YOUTUBE: 'youtube', // YouTube 影片
    TWITCH: 'twitch', // Twitch 頻道
    IMAGE: 'image', // 單張圖片
    GALLERY: 'gallery', // 圖片輪播
    SCHEDULE: 'schedule', // 週表
    EVENTS: 'events', // 近期活動
    TEXT: 'text', // 純文字
    DIVIDER: 'divider', // 分隔線
    CROWDFUNDING: 'crowdfunding', // 大型募資頁
};

/** 社群圖示列可選的平台 */
const ENUM_SOCIAL_PLATFORM = {
    YOUTUBE: 'youtube',
    TWITCH: 'twitch',
    X: 'x',
    DISCORD: 'discord',
    INSTAGRAM: 'instagram',
    TIKTOK: 'tiktok',
    FACEBOOK: 'facebook',
    THREADS: 'threads',
    WEBSITE: 'website',
};

/** 個人頁主題風格（視覺在前端實作） */
const ENUM_CREATOR_THEME_PRESET = {
    SOFT: 'soft', // 柔和淺色
    NIGHT: 'night', // 深色
    PAPER: 'paper', // 紙質手寫感
    POP: 'pop', // 高彩度
};

/** 個人頁內容上限 */
const CREATOR_PAGE_LIMIT = {
    MAX_CONTENT_BYTES: 64 * 1024, // 整頁內容 JSON 大小
    MAX_BLOCKS: 50, // 區塊數
    SLUG_MIN: 3,
    SLUG_MAX: 30,
    URL_MAX: 500,
    PROFILE_NAME_MAX: 40,
    PROFILE_HANDLE_MAX: 40,
    PROFILE_BIO_MAX: 300,
    DONATE_LABEL_MAX: 30,
    LINK_TITLE_MAX: 60,
    IMAGE_ALT_MAX: 100,
    SOCIAL_ITEMS_MAX: 10,
    GALLERY_ITEMS_MAX: 10,
    SCHEDULE_ITEMS_MAX: 21,
    SCHEDULE_TITLE_MAX: 40,
    EVENTS_ITEMS_MAX: 20,
    EVENT_TITLE_MAX: 60,
    BLOCK_TITLE_MAX: 40, // 週表、近期活動等區塊標題
    TEXT_MAX: 1000,
    DISABLED_REASON_MAX: 200,
};

/**
 * 不能當作個人頁網址代稱的字：系統路徑與容易誤導的字。
 * 個人頁網址為 /p/{slug}，雖然不會撞到其他路由，仍避免像官方頁面的代稱。
 */
const CREATOR_PAGE_RESERVED_SLUGS = [
    'admin',
    'administrator',
    'api',
    'app',
    'assets',
    'auth',
    'help',
    'index',
    'login',
    'logout',
    'me',
    'new',
    'official',
    'p',
    'page',
    'pages',
    'privacy',
    'public',
    'root',
    'settings',
    'setup',
    'signin',
    'signup',
    'static',
    'support',
    'system',
    'terms',
    'test',
];

module.exports = {
    ENUM_FUNDRAISING_EVENT_STATUS,
    ENUM_FUNDRAISING_EVENT_TYPE,
    ENUM_FUNDRAISING_EVENT_ERROR,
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
    ENUM_CREATOR_PAGE_STATUS,
    ENUM_CREATOR_PAGE_ERROR,
    ENUM_CREATOR_BLOCK_TYPE,
    ENUM_SOCIAL_PLATFORM,
    ENUM_CREATOR_THEME_PRESET,
    CREATOR_PAGE_LIMIT,
    CREATOR_PAGE_RESERVED_SLUGS,
};
