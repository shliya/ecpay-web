const sequelize = require('../config/database');
const CreatorPage = require('../model/schema/creator-page');
const { ENUM_CREATOR_PAGE_STATUS } = require('../lib/enum');

const { DRAFT, PUBLISHED } = ENUM_CREATOR_PAGE_STATUS;

/**
 * 寫入一律帶 ecpayConfigId 當擁有者條件；唯一以 slug 查詢的是公開讀取，
 * 且只回傳已發佈、未下架的頁面。
 */

function plain(row) {
    return row && typeof row.get === 'function'
        ? row.get({ plain: true })
        : row;
}

/** UPDATE ... RETURNING：回傳更新後的列，沒有命中條件回 null */
async function updateReturning(values, where) {
    const [count, rows] = await CreatorPage.update(
        { ...values, updated_at: new Date() },
        { where, returning: true }
    );
    return count > 0 ? plain(rows[0]) : null;
}

async function findByConfigId(ecpayConfigId) {
    return CreatorPage.findOne({ where: { ecpayConfigId }, raw: true });
}

/** 公開頁：只回傳已發佈且未被下架的頁面 */
async function findPublishedBySlug(slug) {
    return CreatorPage.findOne({
        where: { slug, status: PUBLISHED, disabledAt: null },
        raw: true,
    });
}

/**
 * 建立頁面。ecpay_config_id 與 lower(slug) 都有唯一索引，
 * 撞到時丟出 SequelizeUniqueConstraintError，由 service 轉成對應錯誤。
 */
async function createPage({ ecpayConfigId, merchantId, slug = null, content }) {
    const row = await CreatorPage.create({
        ecpayConfigId,
        merchantId,
        slug,
        status: DRAFT,
        draftContent: content,
        version: 1,
    });
    return plain(row);
}

/** 存草稿：version 相符才寫入，並遞增 version */
async function updateDraft(ecpayConfigId, version, content) {
    return updateReturning(
        { draftContent: content, version: sequelize.literal('version + 1') },
        { ecpayConfigId, version }
    );
}

/**
 * 發佈：在同一條 UPDATE 內把草稿整份複製到公開版本，並比對 version。
 * 不會出現「讀到草稿後、寫入前被改掉」的情況。
 */
async function publishDraft(ecpayConfigId, version) {
    return updateReturning(
        {
            publishedContent: sequelize.col('draft_content'),
            status: PUBLISHED,
            publishedAt: new Date(),
            version: sequelize.literal('version + 1'),
        },
        { ecpayConfigId, version }
    );
}

async function setStatus(ecpayConfigId, status) {
    return updateReturning({ status }, { ecpayConfigId });
}

async function setSlug(ecpayConfigId, slug) {
    return updateReturning({ slug }, { ecpayConfigId });
}

/** 管理員下架／解除下架（reason 為 null 表示解除） */
async function setDisabled(ecpayConfigId, disabled, reason = null) {
    return updateReturning(
        disabled
            ? { disabledAt: new Date(), disabledReason: reason }
            : { disabledAt: null, disabledReason: null },
        { ecpayConfigId }
    );
}

module.exports = {
    findByConfigId,
    findPublishedBySlug,
    createPage,
    updateDraft,
    publishDraft,
    setStatus,
    setSlug,
    setDisabled,
};
