/**
 * 募資活動：重新開啟與編輯（標題／結束日）的規則、改日期後立即重算 cost，以及日期工具。
 */
jest.mock('../../server/store/fundraising-events', () => ({
    resolveEcpayConfigId: jest.fn(),
    getFundraisingEventByIdAndEcpayConfigId: jest.fn(),
    updateFundraisingEventFieldsByIdAndEcpayConfigId: jest.fn(),
    getFundraisingEventsByEcpayConfigId: jest.fn(),
}));
jest.mock('../../server/store/donation', () => ({
    sumDonationCostByEcpayConfigIdAndDateRange: jest.fn(),
}));

const FundraisingEventsStore = require('../../server/store/fundraising-events');
const DonationStore = require('../../server/store/donation');
const FundraisingEvents = require('../../server/model/fundraising-events');
const {
    reopenFundraisingEvent,
    editFundraisingEvent,
    getFundraisingEventsByMerchantId,
} = require('../../server/service/fundraising-events');
const {
    reconcileFundraisingEventCost,
    RECONCILE_RESULT,
} = require('../../server/service/reconcile-fundraising-event-cost');
const {
    isValidDateOnly,
    getTaipeiTodayDateOnly,
    isEndDateInFuture,
} = require('../../server/lib/fundraising-event-dates');
const {
    ENUM_FUNDRAISING_EVENT_ERROR,
    ENUM_FUNDRAISING_EVENT_STATUS,
} = require('../../server/lib/enum');

// 台灣時間 2026-12-14 10:00
const NOW = new Date('2026-12-14T02:00:00.000Z');

const expiredEvent = {
    id: 7,
    merchantId: 'M1',
    ecpayConfigId: 3,
    eventName: '過期活動',
    status: ENUM_FUNDRAISING_EVENT_STATUS.INACTIVE,
    startMonth: new Date('2026-12-01T00:00:00.000Z'),
    endMonth: new Date('2026-12-10T00:00:00.000Z'),
    cost: 100,
};

const activeEvent = {
    ...expiredEvent,
    id: 8,
    eventName: '進行中活動',
    status: ENUM_FUNDRAISING_EVENT_STATUS.ACTIVE,
    endMonth: new Date('2026-12-31T00:00:00.000Z'),
};

beforeEach(() => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    jest.spyOn(console, 'log').mockImplementation(() => {});
    FundraisingEventsStore.resolveEcpayConfigId.mockResolvedValue(3);
    FundraisingEventsStore.getFundraisingEventByIdAndEcpayConfigId.mockResolvedValue(
        expiredEvent
    );
    FundraisingEventsStore.updateFundraisingEventFieldsByIdAndEcpayConfigId.mockResolvedValue(
        [1]
    );
    DonationStore.sumDonationCostByEcpayConfigIdAndDateRange.mockResolvedValue(
        100
    );
});

afterEach(() => {
    jest.restoreAllMocks();
});

describe('fundraising-event-dates', () => {
    test('isValidDateOnly 只接受存在的 YYYY-MM-DD', () => {
        expect(isValidDateOnly('2026-12-31')).toBe(true);
        expect(isValidDateOnly('2026-02-30')).toBe(false);
        expect(isValidDateOnly('2026/12/31')).toBe(false);
        expect(isValidDateOnly('2026-12-31T00:00:00Z')).toBe(false);
        expect(isValidDateOnly(undefined)).toBe(false);
    });

    test('今天以台灣時間計算', () => {
        // UTC 12/13 16:30 = 台灣 12/14 00:30
        expect(
            getTaipeiTodayDateOnly(new Date('2026-12-13T16:30:00.000Z'))
        ).toBe('2026-12-14');
        // UTC 12/13 15:59 = 台灣 12/13 23:59
        expect(
            getTaipeiTodayDateOnly(new Date('2026-12-13T15:59:00.000Z'))
        ).toBe('2026-12-13');
    });

    test('結束日最早要是明天', () => {
        expect(isEndDateInFuture('2026-12-15', NOW)).toBe(true);
        expect(isEndDateInFuture('2026-12-14', NOW)).toBe(false);
        expect(isEndDateInFuture('2026-12-13', NOW)).toBe(false);
    });
});

describe('reopenFundraisingEvent', () => {
    const reopen = params =>
        reopenFundraisingEvent({ id: 7, merchantId: 'M1', now: NOW, ...params });

    test('商店不存在 → NOT_FOUND', async () => {
        FundraisingEventsStore.resolveEcpayConfigId.mockResolvedValue(null);
        await expect(reopen({})).resolves.toEqual({
            ok: false,
            code: ENUM_FUNDRAISING_EVENT_ERROR.NOT_FOUND,
        });
    });

    test('活動不屬於這間店 → NOT_FOUND，不會更新', async () => {
        FundraisingEventsStore.getFundraisingEventByIdAndEcpayConfigId.mockResolvedValue(
            null
        );
        await expect(reopen({ endMonth: '2026-12-31' })).resolves.toEqual({
            ok: false,
            code: ENUM_FUNDRAISING_EVENT_ERROR.NOT_FOUND,
        });
        expect(
            FundraisingEventsStore.updateFundraisingEventFieldsByIdAndEcpayConfigId
        ).not.toHaveBeenCalled();
    });

    test('日期格式錯誤 → INVALID_DATE', async () => {
        await expect(reopen({ endMonth: '2026-13-01' })).resolves.toEqual({
            ok: false,
            code: ENUM_FUNDRAISING_EVENT_ERROR.INVALID_DATE,
        });
    });

    test('結束日不晚於開始日 → END_NOT_AFTER_START', async () => {
        await expect(
            reopen({ startMonth: '2026-12-20', endMonth: '2026-12-20' })
        ).resolves.toEqual({
            ok: false,
            code: ENUM_FUNDRAISING_EVENT_ERROR.END_NOT_AFTER_START,
        });
    });

    test('已過期又沒延後結束日 → END_NOT_IN_FUTURE', async () => {
        await expect(reopen({})).resolves.toEqual({
            ok: false,
            code: ENUM_FUNDRAISING_EVENT_ERROR.END_NOT_IN_FUTURE,
        });
        expect(
            FundraisingEventsStore.updateFundraisingEventFieldsByIdAndEcpayConfigId
        ).not.toHaveBeenCalled();
    });

    test('結束日設成今天也不行（會被排程立刻關掉）', async () => {
        await expect(reopen({ endMonth: '2026-12-14' })).resolves.toEqual({
            ok: false,
            code: ENUM_FUNDRAISING_EVENT_ERROR.END_NOT_IN_FUTURE,
        });
    });

    test('延後結束日 → 以 UTC 午夜寫入並立即重算 cost', async () => {
        const updatedEvent = {
            ...expiredEvent,
            endMonth: new Date('2026-12-31T00:00:00.000Z'),
        };
        FundraisingEventsStore.getFundraisingEventByIdAndEcpayConfigId
            .mockResolvedValueOnce(expiredEvent)
            .mockResolvedValueOnce(updatedEvent);
        DonationStore.sumDonationCostByEcpayConfigIdAndDateRange.mockResolvedValue(
            250
        );
        const updateSpy = jest.spyOn(FundraisingEvents, 'update');

        await expect(reopen({ endMonth: '2026-12-31' })).resolves.toEqual({
            ok: true,
            costRecalculated: true,
        });

        expect(
            FundraisingEventsStore.updateFundraisingEventFieldsByIdAndEcpayConfigId
        ).toHaveBeenCalledWith(7, 3, {
            endMonth: new Date('2026-12-31T00:00:00.000Z'),
            status: ENUM_FUNDRAISING_EVENT_STATUS.ACTIVE,
        });
        // 依新的起迄加總，關閉期間的斗內也在範圍內
        expect(
            DonationStore.sumDonationCostByEcpayConfigIdAndDateRange
        ).toHaveBeenCalledWith(3, '2026-12-01', '2026-12-31');
        expect(updateSpy).toHaveBeenCalledWith(
            expect.objectContaining({ cost: 250 }),
            { where: { id: 7 } }
        );
    });

    test('重算失敗不影響開啟結果', async () => {
        DonationStore.sumDonationCostByEcpayConfigIdAndDateRange.mockRejectedValue(
            new Error('db down')
        );
        await expect(reopen({ endMonth: '2026-12-31' })).resolves.toEqual({
            ok: true,
            costRecalculated: false,
        });
    });
});

describe('editFundraisingEvent', () => {
    const edit = params =>
        editFundraisingEvent({ id: 7, merchantId: 'M1', now: NOW, ...params });
    const storeUpdate = () =>
        FundraisingEventsStore.updateFundraisingEventFieldsByIdAndEcpayConfigId;

    test('只改標題：去掉前後空白、不動狀態、不重算', async () => {
        await expect(edit({ eventName: '  新標題  ' })).resolves.toEqual({
            ok: true,
            costRecalculated: false,
        });
        expect(storeUpdate()).toHaveBeenCalledWith(7, 3, {
            eventName: '新標題',
        });
        expect(
            DonationStore.sumDonationCostByEcpayConfigIdAndDateRange
        ).not.toHaveBeenCalled();
    });

    test.each([[''], ['   '], ['x'.repeat(101)]])(
        '標題不合法（%j）→ INVALID_NAME',
        async eventName => {
            await expect(edit({ eventName })).resolves.toEqual({
                ok: false,
                code: ENUM_FUNDRAISING_EVENT_ERROR.INVALID_NAME,
            });
            expect(storeUpdate()).not.toHaveBeenCalled();
        }
    );

    test('已關閉、不開啟：可以修正成過去的結束日，狀態維持關閉', async () => {
        await expect(edit({ endMonth: '2026-12-08' })).resolves.toEqual({
            ok: true,
            costRecalculated: true,
        });
        expect(storeUpdate()).toHaveBeenCalledWith(7, 3, {
            endMonth: new Date('2026-12-08T00:00:00.000Z'),
        });
    });

    test('已關閉、勾選開啟：結束日延到未來 → 改為進行中並重算', async () => {
        await expect(
            edit({ eventName: '續攤', endMonth: '2026-12-31', reopen: true })
        ).resolves.toEqual({ ok: true, costRecalculated: true });
        expect(storeUpdate()).toHaveBeenCalledWith(7, 3, {
            eventName: '續攤',
            endMonth: new Date('2026-12-31T00:00:00.000Z'),
            status: ENUM_FUNDRAISING_EVENT_STATUS.ACTIVE,
        });
    });

    test('已關閉、勾選開啟但結束日還是過去 → END_NOT_IN_FUTURE', async () => {
        await expect(edit({ reopen: true })).resolves.toEqual({
            ok: false,
            code: ENUM_FUNDRAISING_EVENT_ERROR.END_NOT_IN_FUTURE,
        });
        expect(storeUpdate()).not.toHaveBeenCalled();
    });

    test('進行中的活動把結束日改成今天 → END_NOT_IN_FUTURE', async () => {
        FundraisingEventsStore.getFundraisingEventByIdAndEcpayConfigId.mockResolvedValue(
            activeEvent
        );
        await expect(
            edit({ id: 8, endMonth: '2026-12-14' })
        ).resolves.toEqual({
            ok: false,
            code: ENUM_FUNDRAISING_EVENT_ERROR.END_NOT_IN_FUTURE,
        });
    });

    test('進行中的活動只改標題，即使結束日已過也允許', async () => {
        FundraisingEventsStore.getFundraisingEventByIdAndEcpayConfigId.mockResolvedValue(
            { ...activeEvent, endMonth: new Date('2026-12-14T00:00:00.000Z') }
        );
        await expect(edit({ id: 8, eventName: '改名' })).resolves.toEqual({
            ok: true,
            costRecalculated: false,
        });
    });

    test('結束日不晚於開始日 → END_NOT_AFTER_START', async () => {
        await expect(edit({ endMonth: '2026-12-01' })).resolves.toEqual({
            ok: false,
            code: ENUM_FUNDRAISING_EVENT_ERROR.END_NOT_AFTER_START,
        });
    });

    test('沒有任何變更 → 不寫入', async () => {
        await expect(edit({})).resolves.toEqual({
            ok: true,
            costRecalculated: false,
        });
        expect(storeUpdate()).not.toHaveBeenCalled();
    });
});

describe('reconcileFundraisingEventCost', () => {
    test('金額一致時不寫入', async () => {
        const updateSpy = jest.spyOn(FundraisingEvents, 'update');
        await expect(
            reconcileFundraisingEventCost(expiredEvent)
        ).resolves.toEqual({ result: RECONCILE_RESULT.UNCHANGED, cost: 100 });
        expect(updateSpy).not.toHaveBeenCalled();
    });

    test('dryRun 只回報不寫入', async () => {
        DonationStore.sumDonationCostByEcpayConfigIdAndDateRange.mockResolvedValue(
            300
        );
        const updateSpy = jest.spyOn(FundraisingEvents, 'update');
        await expect(
            reconcileFundraisingEventCost(expiredEvent, { dryRun: true })
        ).resolves.toEqual({ result: RECONCILE_RESULT.CORRECTED, cost: 300 });
        expect(updateSpy).not.toHaveBeenCalled();
    });
});

describe('getFundraisingEventsByMerchantId', () => {
    test('把 includeInactive 傳給 store', async () => {
        await getFundraisingEventsByMerchantId('M1', { includeInactive: true });
        expect(
            FundraisingEventsStore.getFundraisingEventsByEcpayConfigId
        ).toHaveBeenCalledWith(3, { includeInactive: true });
    });

    test('預設只列進行中與暫停中', async () => {
        await getFundraisingEventsByMerchantId('M1');
        expect(
            FundraisingEventsStore.getFundraisingEventsByEcpayConfigId
        ).toHaveBeenCalledWith(3, { includeInactive: false });
    });
});
