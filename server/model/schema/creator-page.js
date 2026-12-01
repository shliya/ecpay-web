const { DataTypes } = require('sequelize');
const sequelize = require('../../config/database');
const { ENUM_CREATOR_PAGE_STATUS } = require('../../lib/enum');

/**
 * 個人頁。見 migration/umzug/006-create-creator-pages.js
 */
const CreatorPage = sequelize.define(
    'CreatorPage',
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
        slug: {
            type: DataTypes.STRING(30),
            allowNull: true,
            field: 'slug',
        },
        status: {
            type: DataTypes.STRING(20),
            allowNull: false,
            defaultValue: ENUM_CREATOR_PAGE_STATUS.DRAFT,
            field: 'status',
        },
        draftContent: {
            type: DataTypes.JSONB,
            allowNull: false,
            defaultValue: {},
            field: 'draft_content',
        },
        publishedContent: {
            type: DataTypes.JSONB,
            allowNull: true,
            field: 'published_content',
        },
        version: {
            type: DataTypes.INTEGER,
            allowNull: false,
            defaultValue: 1,
            field: 'version',
        },
        disabledAt: {
            type: DataTypes.DATE,
            allowNull: true,
            field: 'disabled_at',
        },
        disabledReason: {
            type: DataTypes.STRING(200),
            allowNull: true,
            field: 'disabled_reason',
        },
        publishedAt: {
            type: DataTypes.DATE,
            allowNull: true,
            field: 'published_at',
        },
        created_at: {
            type: DataTypes.DATE,
            allowNull: false,
            defaultValue: DataTypes.NOW,
            field: 'created_at',
        },
        updated_at: {
            type: DataTypes.DATE,
            allowNull: false,
            defaultValue: DataTypes.NOW,
            field: 'updated_at',
        },
    },
    {
        tableName: 'creator_pages',
        timestamps: false,
    }
);

module.exports = CreatorPage;
