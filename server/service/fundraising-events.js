const FundraisingEventsStore = require('../store/fundraising-events');
const { getEcpayConfigByMerchantId } = require('../store/ecpay-config');
const {
    reconcileFundraisingEventCost,
} = require('./reconcile-fundraising-event-cost');
const {
    toUtcDateOnly,
    isValidDateOnly,
    isEndDateInFuture,
    dateOnlyToUtcMidnight,
} = require('../lib/fundraising-event-dates');
const {
    ENUM_FUNDRAISING_EVENT_ERROR,
    ENUM_FUNDRAISING_EVENT_STATUS,
} = require('../lib/enum');

/**
 * @param {string} merchantId
 * @param {object} [options]
 * @param {boolean} [options.includeInactive] 一併列出已結束的活動（呼叫端須已驗證身分）
 */
async function getFundraisingEventsByMerchantId(
    merchantId,
    { includeInactive = false } = {}
) {
    const ecpayConfigId =
        await FundraisingEventsStore.resolveEcpayConfigId(merchantId);
    if (ecpayConfigId == null) return [];
    return FundraisingEventsStore.getFundraisingEventsByEcpayConfigId(
        ecpayConfigId,
        { includeInactive }
    );
}

const MAX_EVENT_NAME_LENGTH = 100;

function hasValue(value) {
    return value != null && value !== '';
}

/**
 * 更新活動的共用流程：驗證 → 一次寫入 → 日期有變就立即重算 cost。
 *
 * 規則：
 *   - 只更新有帶的欄位；日期必須是有效的 YYYY-MM-DD，標題 1–100 字
 *   - 結束日必須晚於開始日
 *   - 更新後仍在進行中／暫停中，且這次有動到結束日或要重新開啟時，
 *     結束日至少是明天（台灣時間），否則排程一小時內就會把它關掉
 *   - 已關閉又不重新開啟的活動只是修正紀錄，不受「明天以後」限制
 *
 * 日期有變時依新的起迄重算 cost，關閉期間落在起迄內的斗內也會算進去，
 * 與每日對帳的結果一致，不會等到半夜才突然跳一次。
 *
 * @returns {Promise<
 *   | { ok: true, costRecalculated: boolean }
 *   | { ok: false, code: string }
 * >}
 */
async function applyFundraisingEventChanges({
    id,
    merchantId,
    eventName,
    startMonth,
    endMonth,
    reopen = false,
    now = new Date(),
}) {
    const ecpayConfigId =
        await FundraisingEventsStore.resolveEcpayConfigId(merchantId);
    if (ecpayConfigId == null) {
        return { ok: false, code: ENUM_FUNDRAISING_EVENT_ERROR.NOT_FOUND };
    }

    const event =
        await FundraisingEventsStore.getFundraisingEventByIdAndEcpayConfigId(
            id,
            ecpayConfigId
        );
    if (!event) {
        return { ok: false, code: ENUM_FUNDRAISING_EVENT_ERROR.NOT_FOUND };
    }

    const changes = {};

    if (eventName !== undefined) {
        const trimmedName = String(eventName ?? '').trim();
        if (!trimmedName || trimmedName.length > MAX_EVENT_NAME_LENGTH) {
            return {
                ok: false,
                code: ENUM_FUNDRAISING_EVENT_ERROR.INVALID_NAME,
            };
        }
        changes.eventName = trimmedName;
    }

    const hasNewStart = hasValue(startMonth);
    const hasNewEnd = hasValue(endMonth);
    if (
        (hasNewStart && !isValidDateOnly(startMonth)) ||
        (hasNewEnd && !isValidDateOnly(endMonth))
    ) {
        return { ok: false, code: ENUM_FUNDRAISING_EVENT_ERROR.INVALID_DATE };
    }

    const effectiveStart = hasNewStart
        ? startMonth
        : toUtcDateOnly(event.startMonth);
    const effectiveEnd = hasNewEnd ? endMonth : toUtcDateOnly(event.endMonth);
    const datesChanged = hasNewStart || hasNewEnd;

    if (datesChanged || reopen) {
        if (!effectiveStart || !effectiveEnd) {
            return {
                ok: false,
                code: ENUM_FUNDRAISING_EVENT_ERROR.INVALID_DATE,
            };
        }
        if (effectiveEnd <= effectiveStart) {
            return {
                ok: false,
                code: ENUM_FUNDRAISING_EVENT_ERROR.END_NOT_AFTER_START,
            };
        }
    }

    const nextStatus = reopen
        ? ENUM_FUNDRAISING_EVENT_STATUS.ACTIVE
        : event.status;
    const staysOpen = nextStatus !== ENUM_FUNDRAISING_EVENT_STATUS.INACTIVE;
    if (
        staysOpen &&
        (hasNewEnd || reopen) &&
        !isEndDateInFuture(effectiveEnd, now)
    ) {
        return {
            ok: false,
            code: ENUM_FUNDRAISING_EVENT_ERROR.END_NOT_IN_FUTURE,
        };
    }

    if (hasNewStart) {
        changes.startMonth = dateOnlyToUtcMidnight(startMonth);
    }
    if (hasNewEnd) {
        changes.endMonth = dateOnlyToUtcMidnight(endMonth);
    }
    if (nextStatus !== event.status) {
        changes.status = nextStatus;
    }

    if (Object.keys(changes).length === 0) {
        return { ok: true, costRecalculated: false };
    }

    await FundraisingEventsStore.updateFundraisingEventFieldsByIdAndEcpayConfigId(
        id,
        ecpayConfigId,
        changes
    );

    if (!datesChanged) {
        return { ok: true, costRecalculated: false };
    }

    // 活動已經更新；重算失敗不回滾，每日對帳會再補正
    let costRecalculated = false;
    try {
        const updated =
            await FundraisingEventsStore.getFundraisingEventByIdAndEcpayConfigId(
                id,
                ecpayConfigId
            );
        if (updated) {
            await reconcileFundraisingEventCost(updated);
            costRecalculated = true;
        }
    } catch (error) {
        console.error(
            `[fundraising-events] 更新日期後重算 cost 失敗 id=${id}:`,
            error
        );
    }

    return { ok: true, costRecalculated };
}

/**
 * 重新開啟活動（已結束或暫停中），可同時調整起迄日期。
 * 「恢復活動」按鈕走這裡；規則見 applyFundraisingEventChanges。
 *
 * @param {object} params
 * @param {string|number} params.id
 * @param {string} params.merchantId
 * @param {string} [params.startMonth] `YYYY-MM-DD`
 * @param {string} [params.endMonth] `YYYY-MM-DD`
 * @param {Date} [params.now] 測試用
 */
async function reopenFundraisingEvent({
    id,
    merchantId,
    startMonth,
    endMonth,
    now,
}) {
    return applyFundraisingEventChanges({
        id,
        merchantId,
        startMonth,
        endMonth,
        reopen: true,
        now,
    });
}

/**
 * 編輯活動：標題、結束日期，並可選擇重新開啟已關閉／暫停的活動。
 *
 * @param {object} params
 * @param {string|number} params.id
 * @param {string} params.merchantId
 * @param {string} [params.eventName]
 * @param {string} [params.endMonth] `YYYY-MM-DD`
 * @param {boolean} [params.reopen] 儲存後改為進行中
 * @param {Date} [params.now] 測試用
 */
async function editFundraisingEvent({
    id,
    merchantId,
    eventName,
    endMonth,
    reopen = false,
    now,
}) {
    return applyFundraisingEventChanges({
        id,
        merchantId,
        eventName,
        endMonth,
        reopen,
        now,
    });
}

async function createFundraisingEvent(row, { transaction } = {}) {
    const txn = transaction || (await FundraisingEventsStore.getTransaction());
    const shouldCommit = !transaction;

    try {
        await FundraisingEventsStore.createFundraisingEvent(row, {
            transaction: txn,
        });
        if (shouldCommit) {
            await txn.commit();
        }
    } catch (error) {
        if (shouldCommit) {
            await txn.rollback();
        }
        throw error;
    }
}

async function getFundraisingEventByIdAndMerchantId(id, merchantId) {
    const event =
        await FundraisingEventsStore.getFundraisingEventByIdAndMerchantId(
            id,
            merchantId
        );
    return event;
}

async function batchUpdateFundraisingEventByMerchantId(
    merchantId,
    { cost, type }
) {
    const ecpayConfigId =
        await FundraisingEventsStore.resolveEcpayConfigId(merchantId);
    if (ecpayConfigId == null) return [0];
    return FundraisingEventsStore.batchUpdateFundraisingEventByEcpayConfigId(
        ecpayConfigId,
        {
            cost,
            type,
        }
    );
}

module.exports = {
    createFundraisingEvent,
    getFundraisingEventByIdAndMerchantId,
    editFundraisingEvent,
    disableFundraisingEventByIdAndMerchantId:
        FundraisingEventsStore.disableFundraisingEventByIdAndMerchantId,
    reopenFundraisingEvent,
    pauseFundraisingEventByIdAndMerchantId:
        FundraisingEventsStore.pauseFundraisingEventByIdAndMerchantId,
    batchUpdateFundraisingEventByMerchantId,
    getFundraisingEventsByMerchantId,
};
