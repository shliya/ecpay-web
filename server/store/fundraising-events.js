const sequelize = require('../config/database');
const { Op } = require('sequelize');
const FundraisingEvents = require('../model/fundraising-events');
const {
    ENUM_FUNDRAISING_EVENT_STATUS,
    ENUM_FUNDRAISING_EVENT_TYPE,
} = require('../lib/enum');
const { getEcpayConfigByMerchantId } = require('./ecpay-config');

async function resolveEcpayConfigId(merchantId) {
    if (!merchantId) return null;
    const config = await getEcpayConfigByMerchantId(merchantId.trim());
    return config ? config.id : null;
}

/**
 * @param {number|string} ecpayConfigId
 * @param {object} [options]
 * @param {boolean} [options.includeInactive] 一併列出已結束（含過期與手動關閉）的活動
 */
async function getFundraisingEventsByEcpayConfigId(
    ecpayConfigId,
    { includeInactive = false } = {}
) {
    const where = { ecpayConfigId };
    if (!includeInactive) {
        where.status = {
            [Op.or]: [
                ENUM_FUNDRAISING_EVENT_STATUS.ACTIVE,
                ENUM_FUNDRAISING_EVENT_STATUS.PAUSE,
            ],
        };
    }
    return FundraisingEvents.findAll({
        where,
        order: [['created_at', 'DESC']],
    });
}

async function createFundraisingEvent(row, { transaction } = {}) {
    const resolved = { ...row };
    if (resolved.ecpayConfigId == null && resolved.merchantId) {
        const id = await resolveEcpayConfigId(resolved.merchantId);
        if (id != null) resolved.ecpayConfigId = id;
    }
    return FundraisingEvents.create(resolved, { transaction });
}

function getTransaction() {
    return sequelize.transaction();
}

async function getFundraisingEventByIdAndMerchantId(id, merchantId) {
    const ecpayConfigId = await resolveEcpayConfigId(merchantId);
    if (ecpayConfigId == null) return null;
    return getFundraisingEventByIdAndEcpayConfigId(id, ecpayConfigId);
}

async function getFundraisingEventByIdAndEcpayConfigId(id, ecpayConfigId) {
    return FundraisingEvents.findOne({
        where: {
            id,
            ecpayConfigId,
        },
    });
}

async function batchUpdateFundraisingEventByEcpayConfigId(
    ecpayConfigId,
    { cost, type }
) {
    const where = {
        ecpayConfigId,
        status: ENUM_FUNDRAISING_EVENT_STATUS.ACTIVE,
    };
    if (type) {
        where.type = type;
    } else {
        // 所有斗內（含無留言）一併累加：倒扣/累積/血壓（type 1–3）
        where.type = {
            [Op.in]: [
                ENUM_FUNDRAISING_EVENT_TYPE.DOWN,
                ENUM_FUNDRAISING_EVENT_TYPE.UP,
                ENUM_FUNDRAISING_EVENT_TYPE.BLOOD_PRESSURE,
            ],
        };
    }
    const numericCost = Number(cost);
    if (!Number.isFinite(numericCost) || numericCost < 0) {
        throw new Error('cost must be a non-negative number');
    }
    return FundraisingEvents.update(
        {
            cost: sequelize.literal(`"cost" + ${numericCost}`),
            updated_at: new Date(),
        },
        { where }
    );
}

async function disableFundraisingEventByIdAndMerchantId(id, merchantId) {
    const ecpayConfigId = await resolveEcpayConfigId(merchantId);
    if (ecpayConfigId == null) return [0];
    return disableFundraisingEventByIdAndEcpayConfigId(id, ecpayConfigId);
}

async function disableFundraisingEventByIdAndEcpayConfigId(id, ecpayConfigId) {
    const where = {
        id,
        ecpayConfigId,
    };
    return FundraisingEvents.update(
        {
            status: ENUM_FUNDRAISING_EVENT_STATUS.INACTIVE,
            updated_at: new Date(),
        },
        {
            where,
        }
    );
}

/**
 * 更新活動欄位（標題、起迄、狀態），只寫入有帶的欄位。
 * 驗證由 service 負責；這裡以商店範圍限定，避免跨店更新。
 * @param {number|string} id
 * @param {number|string} ecpayConfigId
 * @param {object} fields
 * @param {string} [fields.eventName]
 * @param {Date} [fields.startMonth]
 * @param {Date} [fields.endMonth]
 * @param {number} [fields.status]
 */
async function updateFundraisingEventFieldsByIdAndEcpayConfigId(
    id,
    ecpayConfigId,
    { eventName, startMonth, endMonth, status } = {}
) {
    const update = { updated_at: new Date() };
    if (eventName !== undefined) update.eventName = eventName;
    if (startMonth !== undefined) update.startMonth = startMonth;
    if (endMonth !== undefined) update.endMonth = endMonth;
    if (status !== undefined) update.status = status;
    return FundraisingEvents.update(update, {
        where: { id, ecpayConfigId },
    });
}

async function pauseFundraisingEventByIdAndMerchantId(id, merchantId) {
    const ecpayConfigId = await resolveEcpayConfigId(merchantId);
    if (ecpayConfigId == null) return [0];
    return pauseFundraisingEventByIdAndEcpayConfigId(id, ecpayConfigId);
}

async function pauseFundraisingEventByIdAndEcpayConfigId(id, ecpayConfigId) {
    const where = {
        id,
        ecpayConfigId,
    };
    return FundraisingEvents.update(
        {
            status: ENUM_FUNDRAISING_EVENT_STATUS.PAUSE,
            updated_at: new Date(),
        },
        {
            where,
        }
    );
}

async function expireOutdatedEvents() {
    const currentDate = new Date();

    const [updatedRowsCount] = await FundraisingEvents.update(
        {
            status: ENUM_FUNDRAISING_EVENT_STATUS.INACTIVE,
            updated_at: new Date(),
        },
        {
            where: {
                status: ENUM_FUNDRAISING_EVENT_STATUS.ACTIVE,
                endMonth: {
                    [Op.lt]: currentDate,
                },
            },
        }
    );

    return updatedRowsCount;
}

module.exports = {
    getFundraisingEventsByEcpayConfigId,
    createFundraisingEvent,
    getTransaction,
    getFundraisingEventByIdAndMerchantId,
    getFundraisingEventByIdAndEcpayConfigId,
    updateFundraisingEventFieldsByIdAndEcpayConfigId,
    batchUpdateFundraisingEventByEcpayConfigId,
    disableFundraisingEventByIdAndMerchantId,
    disableFundraisingEventByIdAndEcpayConfigId,
    pauseFundraisingEventByIdAndMerchantId,
    pauseFundraisingEventByIdAndEcpayConfigId,
    expireOutdatedEvents,
    resolveEcpayConfigId,
};
