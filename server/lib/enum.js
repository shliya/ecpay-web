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
};
