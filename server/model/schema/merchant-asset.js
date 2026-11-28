const { DataTypes } = require('sequelize');
const sequelize = require('../../config/database');
const { ENUM_MERCHANT_ASSET_STATUS } = require('../../lib/enum');

/**
 * 商店圖庫：上傳到外部圖床的圖片紀錄（只存 URL，不存圖片本體）。
 * 見 migration/umzug/005-create-merchant-assets.js
 */
const MerchantAsset = sequelize.define(
    'MerchantAsset',
    {
        id: {
            type: DataTypes.BIGINT,
            primaryKey: true,
            autoIncrement: true,
            allowNull: false,
        },
        ecpayConfigId: {
            type: DataTypes.BIGINT,
            allowNull: false,
            field: 'ecpay_config_id',
        },
        merchantId: {
            type: DataTypes.STRING(50),
            allowNull: false,
            field: 'merchant_id',
        },
        provider: {
            type: DataTypes.STRING(20),
            allowNull: false,
            field: 'provider',
        },
        storageKey: {
            type: DataTypes.TEXT,
            allowNull: false,
            field: 'storage_key',
        },
        url: {
            type: DataTypes.TEXT,
            allowNull: false,
            field: 'url',
        },
        mime: {
            type: DataTypes.STRING(50),
            allowNull: false,
            field: 'mime',
        },
        sizeBytes: {
            type: DataTypes.INTEGER,
            allowNull: false,
            defaultValue: 0,
            field: 'size_bytes',
        },
        sha256: {
            type: DataTypes.CHAR(64),
            allowNull: false,
            field: 'sha256',
        },
        originalName: {
            type: DataTypes.STRING(255),
            allowNull: false,
            defaultValue: '',
            field: 'original_name',
        },
        status: {
            type: DataTypes.STRING(20),
            allowNull: false,
            defaultValue: ENUM_MERCHANT_ASSET_STATUS.ACTIVE,
            field: 'status',
        },
        created_at: {
            type: DataTypes.DATE,
            allowNull: false,
            defaultValue: DataTypes.NOW,
            field: 'created_at',
        },
        deleted_at: {
            type: DataTypes.DATE,
            allowNull: true,
            field: 'deleted_at',
        },
    },
    {
        tableName: 'merchant_assets',
        timestamps: false,
    }
);

module.exports = MerchantAsset;
