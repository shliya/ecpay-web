/**
 * 商店圖庫：記錄商店主上傳到外部圖床的圖片。
 *
 * 資料庫只存 URL 與定位資訊（provider + storage_key），圖片本體在圖床。
 * provider 欄位讓未來換圖床（例如 ImgBB）後，舊圖仍能用原本的圖床刪除。
 *
 * 擁有者以 ecpay_config_id 為準：merchantId 可能是綠界／PAYUNi／歐付寶
 * 任一個代號，用 config id 才不會在代號異動時對不上。
 * 依專案慣例不建外鍵，只建索引。
 */
const { ENUM_MERCHANT_ASSET_STATUS } = require('../../lib/enum');

const TABLE = 'merchant_assets';
const { ACTIVE } = ENUM_MERCHANT_ASSET_STATUS;

/** @param {{ context: import('sequelize').Sequelize }} params */
async function up({ context: sequelize }) {
    await sequelize.query(`
        CREATE TABLE IF NOT EXISTS ${TABLE} (
            id              BIGSERIAL    PRIMARY KEY,
            ecpay_config_id BIGINT       NOT NULL,
            merchant_id     VARCHAR(50)  NOT NULL,
            provider        VARCHAR(20)  NOT NULL,
            storage_key     TEXT         NOT NULL,
            url             TEXT         NOT NULL,
            mime            VARCHAR(50)  NOT NULL,
            size_bytes      INTEGER      NOT NULL DEFAULT 0,
            sha256          CHAR(64)     NOT NULL,
            original_name   VARCHAR(255) NOT NULL DEFAULT '',
            status          VARCHAR(20)  NOT NULL DEFAULT '${ACTIVE}',
            created_at      TIMESTAMPTZ  NOT NULL DEFAULT now(),
            deleted_at      TIMESTAMPTZ
        )
    `);

    await sequelize.query(`
        CREATE INDEX IF NOT EXISTS idx_merchant_assets_config_status
        ON ${TABLE} (ecpay_config_id, status, created_at DESC)
    `);

    // 同一店重複上傳同一張圖只留一筆
    await sequelize.query(`
        CREATE UNIQUE INDEX IF NOT EXISTS uq_merchant_assets_config_sha_active
        ON ${TABLE} (ecpay_config_id, sha256)
        WHERE status = '${ACTIVE}'
    `);

    await sequelize.query(`
        COMMENT ON COLUMN ${TABLE}.provider IS
        '圖床：supabase（未來可能有 imgbb 等），刪除時依此選擇實作'
    `);
    await sequelize.query(`
        COMMENT ON COLUMN ${TABLE}.sha256 IS '原始上傳檔的雜湊，用於同店去重'
    `);
    await sequelize.query(`
        COMMENT ON COLUMN ${TABLE}.status IS 'active / deleted（軟刪除）'
    `);
}

/** @param {{ context: import('sequelize').Sequelize }} params */
async function down({ context: sequelize }) {
    await sequelize.query(`DROP TABLE IF EXISTS ${TABLE}`);
}

module.exports = { up, down };
