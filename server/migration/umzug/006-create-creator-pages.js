/**
 * 個人頁（類 Linktree）：實況主自己編輯，連結貼在頻道資訊供觀眾瀏覽。
 *
 * 一間店一個頁面（ecpay_config_id 唯一）。整頁內容存成 JSONB：
 *   draft_content      編輯中
 *   published_content  觀眾看到的版本，按「發佈」才整份複製過去
 * 內容中的圖片只存 merchant_assets 的 id，公開讀取時才轉成網址。
 *
 * slug 由實況主自行設定，比對不分大小寫（一律存小寫，另建 lower() 唯一索引防呆）。
 * 未設定 slug 前為 NULL，不能發佈。
 *
 * status 是實況主自己的發佈開關；disabled_at 是管理員下架，兩者分開，
 * 實況主無法自行解除下架。
 * 依專案慣例不建外鍵，只建索引。
 */
const {
    ENUM_CREATOR_PAGE_STATUS: { DRAFT },
} = require('../../lib/enum');

const TABLE = 'creator_pages';

/** @param {{ context: import('sequelize').Sequelize }} params */
async function up({ context: sequelize }) {
    await sequelize.query(`
        CREATE TABLE IF NOT EXISTS ${TABLE} (
            id                BIGSERIAL    PRIMARY KEY,
            ecpay_config_id   BIGINT       NOT NULL,
            merchant_id       VARCHAR(50)  NOT NULL,
            slug              VARCHAR(30),
            status            VARCHAR(20)  NOT NULL DEFAULT '${DRAFT}',
            draft_content     JSONB        NOT NULL DEFAULT '{}'::jsonb,
            published_content JSONB,
            version           INTEGER      NOT NULL DEFAULT 1,
            disabled_at       TIMESTAMPTZ,
            disabled_reason   VARCHAR(200),
            published_at      TIMESTAMPTZ,
            created_at        TIMESTAMPTZ  NOT NULL DEFAULT now(),
            updated_at        TIMESTAMPTZ  NOT NULL DEFAULT now(),
            CONSTRAINT uq_creator_pages_config UNIQUE (ecpay_config_id)
        )
    `);

    await sequelize.query(`
        CREATE UNIQUE INDEX IF NOT EXISTS uq_creator_pages_slug_lower
        ON ${TABLE} (lower(slug))
        WHERE slug IS NOT NULL
    `);

    await sequelize.query(`
        COMMENT ON COLUMN ${TABLE}.status IS
        'draft / published：實況主自己的發佈開關'
    `);
    await sequelize.query(`
        COMMENT ON COLUMN ${TABLE}.disabled_at IS
        '管理員下架時間；非 NULL 時公開頁一律 404，實況主無法自行解除'
    `);
    await sequelize.query(`
        COMMENT ON COLUMN ${TABLE}.version IS
        '樂觀鎖：存草稿與發佈時比對，避免兩個分頁互相覆蓋'
    `);
}

/** @param {{ context: import('sequelize').Sequelize }} params */
async function down({ context: sequelize }) {
    await sequelize.query(`DROP TABLE IF EXISTS ${TABLE}`);
}

module.exports = { up, down };
