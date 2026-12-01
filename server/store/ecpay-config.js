const EcpayConfigModel = require('../model/ecpayConfig');
const sequelize = require('../config/database');
const { Op } = require('sequelize');

async function getEcpayConfigByMerchantId(merchantId) {
    if (!merchantId || typeof merchantId !== 'string') return null;
    const trimmed = merchantId.trim();
    let config = await EcpayConfigModel.findOne({
        where: { merchantId: trimmed },
        raw: true,
    });
    if (!config) {
        config = await EcpayConfigModel.findOne({
            where: { payuniMerchantId: trimmed },
            raw: true,
        });
    }
    if (!config) {
        config = await EcpayConfigModel.findOne({
            where: { opayMerchantId: trimmed },
            raw: true,
        });
    }
    return config;
}

/**
 * 依 config id 取得公開頁需要的欄位。刻意只查這幾欄，
 * 公開讀取路徑不把金流金鑰、TOTP 等敏感欄位載入記憶體。
 * @param {number|string} id
 */
async function getEcpayConfigPublicFieldsById(id) {
    if (id == null || !/^\d{1,18}$/.test(String(id))) return null;
    return EcpayConfigModel.findOne({
        where: { id: String(id) },
        attributes: [
            'id',
            'merchantId',
            'displayName',
            'youtubeChannelHandle',
            'youtubeChannelId',
        ],
        raw: true,
    });
}

async function getPayuniMerchantIdByMerchantId(merchantId) {
    const config = await getEcpayConfigByMerchantId(merchantId);
    return config ? { payuniMerchantId: config.payuniMerchantId } : null;
}

async function getEcpayConfigByDisplayName(displayName) {
    if (!displayName || typeof displayName !== 'string') return null;
    const name = displayName.trim();
    if (!name) return null;
    return EcpayConfigModel.findOne({
        where: { displayName: name },
        attributes: ['merchantId', 'displayName'],
    });
}

async function getAllEcpayConfigs() {
    return EcpayConfigModel.findAll({
        where: {
            [Op.or]: [
                sequelize.literal('"youtubeChannelHandle" IS NOT NULL'),
                sequelize.literal('"youtubeChannelId" IS NOT NULL'),
            ],
        },
    });
}

async function createEcpayConfig(row, { transaction }) {
    return EcpayConfigModel.create(row, { transaction });
}

async function updateThemeColors(merchantId, themeColors) {
    const row = await EcpayConfigModel.findOne({
        where: { merchantId: merchantId.trim() },
    });
    if (!row) return null;
    await row.update({ themeColors: themeColors || null });
    return row;
}

async function updateEcpayConfig(merchantId, updateData) {
    const trimmed = merchantId.trim();
    let row = await EcpayConfigModel.findOne({
        where: { merchantId: trimmed },
    });
    if (!row) {
        row = await EcpayConfigModel.findOne({
            where: { payuniMerchantId: trimmed },
        });
    }
    if (!row) return null;

    if (Object.keys(updateData).length === 0) {
        return row;
    }

    await row.update(updateData);
    await row.reload();
    return row;
}

function getTransaction() {
    return sequelize.transaction();
}

async function getPayuniConfigByPayuniMerchantId(
    payuniMerchantId,
    { properties }
) {
    return EcpayConfigModel.findOne({
        where: { payuniMerchantId },
        attributes: properties,
        raw: true,
    });
}

/**
 * 找出三種代號欄位（綠界 merchantId／payuniMerchantId／opayMerchantId）中
 * 任何一欄等於 identifier 的商店。供寫入前檢查跨欄位撞名使用。
 * @param {string} identifier
 * @returns {Promise<Array<{ id: number }>>}
 */
async function findConfigsUsingIdentifier(identifier) {
    return EcpayConfigModel.findAll({
        where: {
            [Op.or]: [
                { merchantId: identifier },
                { payuniMerchantId: identifier },
                { opayMerchantId: identifier },
            ],
        },
        attributes: ['id'],
        raw: true,
    });
}

async function getOpayConfigByOpayMerchantId(opayMerchantId, { properties }) {
    return EcpayConfigModel.findOne({
        where: { opayMerchantId },
        attributes: properties,
        raw: true,
    });
}

module.exports = {
    getEcpayConfigByMerchantId,
    getEcpayConfigPublicFieldsById,
    getEcpayConfigByDisplayName,
    getAllEcpayConfigs,
    createEcpayConfig,
    updateThemeColors,
    updateEcpayConfig,
    getTransaction,
    getPayuniConfigByPayuniMerchantId,
    getPayuniMerchantIdByMerchantId,
    getOpayConfigByOpayMerchantId,
    findConfigsUsingIdentifier,
};
