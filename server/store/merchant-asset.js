const sequelize = require('../config/database');
const MerchantAsset = require('../model/schema/merchant-asset');
const {
    ENUM_MERCHANT_ASSET_STATUS,
    ENUM_ADVISORY_LOCK_KEY,
} = require('../lib/enum');

const { ACTIVE, DELETED } = ENUM_MERCHANT_ASSET_STATUS;

/**
 * 在交易中取得圖庫寫入鎖後執行 fn(transaction)。
 *
 * 「檢查配額 → 新增紀錄」必須序列化，否則同時送出多個上傳請求
 * 都會讀到相同的舊用量而一起通過檢查，突破每店與全站上限。
 * 用 transaction 等級的 advisory lock：交易結束（commit/rollback）自動釋放，
 * 不會因為程式例外而卡住。鎖只包住兩三個小查詢，不包住上傳圖床的網路呼叫。
 *
 * @template T
 * @param {(transaction: import('sequelize').Transaction) => Promise<T>} fn
 * @returns {Promise<T>}
 */
async function withAssetWriteLock(fn) {
    return sequelize.transaction(async transaction => {
        await sequelize.query('SELECT pg_advisory_xact_lock(:key)', {
            replacements: { key: ENUM_ADVISORY_LOCK_KEY.MERCHANT_ASSET_WRITE },
            transaction,
        });
        return fn(transaction);
    });
}

async function createAsset(row, { transaction } = {}) {
    const created = await MerchantAsset.create(
        { ...row, status: ACTIVE },
        { transaction }
    );
    return created && typeof created.get === 'function'
        ? created.get({ plain: true })
        : created;
}

async function findActiveAssetBySha(
    ecpayConfigId,
    sha256,
    { transaction } = {}
) {
    return MerchantAsset.findOne({
        where: { ecpayConfigId, sha256, status: ACTIVE },
        raw: true,
        transaction,
    });
}

async function findActiveAssetById(ecpayConfigId, id) {
    return MerchantAsset.findOne({
        where: { ecpayConfigId, id, status: ACTIVE },
        raw: true,
    });
}

/**
 * 一次查多張圖（個人頁驗證引用、公開頁轉網址用）。只回傳該店使用中的圖。
 * @param {number|string} ecpayConfigId
 * @param {string[]} ids
 * @returns {Promise<Array<{ id: string, url: string }>>}
 */
async function findActiveAssetsByIds(ecpayConfigId, ids) {
    if (!Array.isArray(ids) || ids.length === 0) {
        return [];
    }
    const rows = await MerchantAsset.findAll({
        where: { ecpayConfigId, id: ids, status: ACTIVE },
        attributes: ['id', 'url'],
        raw: true,
    });
    return rows.map(asset => ({ id: String(asset.id), url: asset.url }));
}

/**
 * @param {number|string} ecpayConfigId
 * @param {{ limit: number, offset: number }} page
 */
async function listActiveAssets(ecpayConfigId, { limit, offset }) {
    return MerchantAsset.findAll({
        where: { ecpayConfigId, status: ACTIVE },
        order: [
            ['created_at', 'DESC'],
            ['id', 'DESC'],
        ],
        limit,
        offset,
        raw: true,
    });
}

/** @returns {Promise<{ count: number, bytes: number }>} */
async function getActiveAssetUsage(ecpayConfigId, { transaction } = {}) {
    const where = { ecpayConfigId, status: ACTIVE };
    // 依序查詢：同一個 transaction 共用一條連線，平行送出沒有好處
    const count = await MerchantAsset.count({ where, transaction });
    const bytes = await MerchantAsset.sum('sizeBytes', { where, transaction });
    return { count: Number(count) || 0, bytes: Number(bytes) || 0 };
}

/** 全站使用中圖片的總容量（位元組） */
async function getTotalActiveBytes({ transaction } = {}) {
    const bytes = await MerchantAsset.sum('sizeBytes', {
        where: { status: ACTIVE },
        transaction,
    });
    return Number(bytes) || 0;
}

/** @returns {Promise<boolean>} 是否真的有標記到 */
async function markAssetDeleted(ecpayConfigId, id) {
    const [affected] = await MerchantAsset.update(
        { status: DELETED, deleted_at: new Date() },
        { where: { ecpayConfigId, id, status: ACTIVE } }
    );
    return affected > 0;
}

module.exports = {
    withAssetWriteLock,
    createAsset,
    findActiveAssetBySha,
    findActiveAssetById,
    findActiveAssetsByIds,
    listActiveAssets,
    getActiveAssetUsage,
    getTotalActiveBytes,
    markAssetDeleted,
};
