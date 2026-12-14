/**
 * 依活動起迄日期（與前台「查看斗內」相同之 YYYY-MM-DD UTC）重算並寫回 cost。
 */

const FundraisingEvents = require('../model/fundraising-events');
const DonationStore = require('../store/donation');
const { resolveEcpayConfigId } = require('../store/fundraising-events');
const { toUtcDateOnly } = require('../lib/fundraising-event-dates');

/** 與 app/event-list.js `toDateOnlyParam`：活動時間轉 UTC 日期字串 */
const fundraisingDateToUtcDateOnly = toUtcDateOnly;

const RECONCILE_RESULT = {
    SKIPPED: 'skipped',
    UNCHANGED: 'unchanged',
    CORRECTED: 'corrected',
};

/**
 * 重算單一活動的 cost：活動起迄期間內的斗內加總。
 * @param {object} row FundraisingEvents 資料列
 * @param {object} [options]
 * @param {boolean} [options.dryRun] 只統計不落庫
 * @param {boolean} [options.verbose] 詳細紀錄
 * @returns {Promise<{ result: string, cost?: number }>}
 */
async function reconcileFundraisingEventCost(row, options = {}) {
    const dryRun = Boolean(options.dryRun);
    const verbose = Boolean(options.verbose);

    const ecpayConfigId =
        row.ecpayConfigId != null
            ? row.ecpayConfigId
            : await resolveEcpayConfigId(row.merchantId);

    if (ecpayConfigId == null) {
        if (verbose) {
            console.warn(
                `[reconcile-fundraising-event-cost] 略過事件 id=${row.id}（無法解析 ecpayConfigId）`
            );
        }
        return { result: RECONCILE_RESULT.SKIPPED };
    }

    const startStr = fundraisingDateToUtcDateOnly(row.startMonth);
    const endStr = fundraisingDateToUtcDateOnly(row.endMonth);
    if (!startStr || !endStr) {
        if (verbose) {
            console.warn(
                `[reconcile-fundraising-event-cost] 略過事件 id=${row.id}（日期無效）`
            );
        }
        return { result: RECONCILE_RESULT.SKIPPED };
    }

    const expected =
        await DonationStore.sumDonationCostByEcpayConfigIdAndDateRange(
            ecpayConfigId,
            startStr,
            endStr
        );

    const stored = Number(row.cost) || 0;
    if (expected === stored) {
        return { result: RECONCILE_RESULT.UNCHANGED, cost: stored };
    }

    console.log(
        `[reconcile-fundraising-event-cost] 校正 id=${row.id} name="${row.eventName}" cost ${stored} → ${expected}` +
            `（期間 ${startStr} ~ ${endStr}）`
    );

    if (!dryRun) {
        await FundraisingEvents.update(
            {
                cost: expected,
                updated_at: new Date(),
            },
            { where: { id: row.id } }
        );
    }

    return { result: RECONCILE_RESULT.CORRECTED, cost: expected };
}

/**
 * @param {object} [options]
 * @param {boolean} [options.dryRun] 只統計不落庫
 * @param {boolean} [options.verbose] 詳細紀錄
 * @returns {Promise<{ scanned: number, corrected: number, skipped: number }>}
 */
async function reconcileFundraisingEventCosts(options = {}) {
    const dryRun = Boolean(options.dryRun);
    const verbose = Boolean(options.verbose);

    const events = await FundraisingEvents.findAll({
        order: [['id', 'ASC']],
    });

    let scanned = 0;
    let corrected = 0;
    let skipped = 0;

    for (const row of events) {
        scanned += 1;
        const { result } = await reconcileFundraisingEventCost(row, {
            dryRun,
            verbose,
        });
        if (result === RECONCILE_RESULT.SKIPPED) {
            skipped += 1;
        } else if (result === RECONCILE_RESULT.CORRECTED) {
            corrected += 1;
        }
    }

    if (corrected === 0 && verbose) {
        console.log('[reconcile-fundraising-event-cost] 無需校正');
    }

    return { scanned, corrected, skipped };
}

module.exports = {
    reconcileFundraisingEventCosts,
    reconcileFundraisingEventCost,
    RECONCILE_RESULT,
    fundraisingDateToUtcDateOnly,
};
