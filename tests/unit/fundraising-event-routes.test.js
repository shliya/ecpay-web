/**
 * 募資活動路由：列表公開但「含已結束」需驗證；編輯與開啟 API 的參數與錯誤對應。
 */
jest.mock('../../server/middleware/require-merchant-auth', () =>
    jest.fn((req, res, next) => {
        if (req.get('x-test-auth') === 'ok') {
            next();
            return;
        }
        res.status(401).json({ error: '需要驗證' });
    })
);
jest.mock('../../server/service/fundraising-events', () => ({
    getFundraisingEventsByMerchantId: jest.fn(),
    reopenFundraisingEvent: jest.fn(),
    createFundraisingEvent: jest.fn(),
    getFundraisingEventByIdAndMerchantId: jest.fn(),
    editFundraisingEvent: jest.fn(),
    disableFundraisingEventByIdAndMerchantId: jest.fn(),
    pauseFundraisingEventByIdAndMerchantId: jest.fn(),
}));

const express = require('express');
const service = require('../../server/service/fundraising-events');
const { ENUM_FUNDRAISING_EVENT_ERROR } = require('../../server/lib/enum');

let server;
let baseUrl;

beforeAll(done => {
    const app = express();
    app.use(express.json());
    app.use(
        '/api/fundraising-events',
        require('../../server/routes/hamster-tools/fundraising-event')
    );
    server = app.listen(0, () => {
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        done();
    });
});

afterAll(done => {
    server.close(done);
});

beforeEach(() => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    service.getFundraisingEventsByMerchantId.mockResolvedValue([{ id: 1 }]);
});

afterEach(() => {
    jest.restoreAllMocks();
});

const call = (method, path, { headers = {}, body } = {}) =>
    fetch(baseUrl + path, {
        method,
        headers: { 'Content-Type': 'application/json', ...headers },
        body: body === undefined ? undefined : JSON.stringify(body),
    });

describe('GET /merchantId=:merchantId', () => {
    test('不帶參數維持公開，只查進行中', async () => {
        const res = await call('GET', '/api/fundraising-events/merchantId=M1');
        expect(res.status).toBe(200);
        expect(service.getFundraisingEventsByMerchantId).toHaveBeenCalledWith(
            'M1',
            { includeInactive: false }
        );
    });

    test.each(['1', 'true'])(
        '帶 includeInactive=%s 但未驗證 → 401，不查資料',
        async value => {
            const res = await call(
                'GET',
                `/api/fundraising-events/merchantId=M1?includeInactive=${value}`
            );
            expect(res.status).toBe(401);
            expect(
                service.getFundraisingEventsByMerchantId
            ).not.toHaveBeenCalled();
        }
    );

    test('帶 includeInactive=1 且已驗證 → 包含已結束', async () => {
        const res = await call(
            'GET',
            '/api/fundraising-events/merchantId=M1?includeInactive=1',
            { headers: { 'x-test-auth': 'ok' } }
        );
        expect(res.status).toBe(200);
        expect(service.getFundraisingEventsByMerchantId).toHaveBeenCalledWith(
            'M1',
            { includeInactive: true }
        );
    });
});

describe('PATCH /id=:id/merchantId=:merchantId/status/enable', () => {
    const path = '/api/fundraising-events/id=7/merchantId=M1/status/enable';

    test('未驗證 → 401', async () => {
        const res = await call('PATCH', path, { body: {} });
        expect(res.status).toBe(401);
        expect(service.reopenFundraisingEvent).not.toHaveBeenCalled();
    });

    test('把日期傳給 service，成功回 200', async () => {
        service.reopenFundraisingEvent.mockResolvedValue({
            ok: true,
            costRecalculated: true,
        });
        const res = await call('PATCH', path, {
            headers: { 'x-test-auth': 'ok' },
            body: { startMonth: '2026-12-01', endMonth: '2026-12-31' },
        });
        expect(res.status).toBe(200);
        expect(service.reopenFundraisingEvent).toHaveBeenCalledWith({
            id: '7',
            merchantId: 'M1',
            startMonth: '2026-12-01',
            endMonth: '2026-12-31',
        });
    });

    test.each([
        [ENUM_FUNDRAISING_EVENT_ERROR.NOT_FOUND, 404],
        [ENUM_FUNDRAISING_EVENT_ERROR.INVALID_DATE, 400],
        [ENUM_FUNDRAISING_EVENT_ERROR.END_NOT_AFTER_START, 400],
        [ENUM_FUNDRAISING_EVENT_ERROR.END_NOT_IN_FUTURE, 400],
    ])('失敗原因 %s → %i 並帶 code', async (code, status) => {
        service.reopenFundraisingEvent.mockResolvedValue({ ok: false, code });
        const res = await call('PATCH', path, {
            headers: { 'x-test-auth': 'ok' },
            body: {},
        });
        expect(res.status).toBe(status);
        const body = await res.json();
        expect(body.code).toBe(code);
        expect(typeof body.error).toBe('string');
    });
});

describe('PATCH /id=:id/merchantId=:merchantId（編輯）', () => {
    const path = '/api/fundraising-events/id=7/merchantId=M1';

    test('未驗證 → 401', async () => {
        const res = await call('PATCH', path, { body: { eventName: 'x' } });
        expect(res.status).toBe(401);
        expect(service.editFundraisingEvent).not.toHaveBeenCalled();
    });

    test('把標題、結束日、reopen 傳給 service', async () => {
        service.editFundraisingEvent.mockResolvedValue({
            ok: true,
            costRecalculated: true,
        });
        const res = await call('PATCH', path, {
            headers: { 'x-test-auth': 'ok' },
            body: { eventName: '續攤', endMonth: '2026-12-31', reopen: true },
        });
        expect(res.status).toBe(200);
        expect(service.editFundraisingEvent).toHaveBeenCalledWith({
            id: '7',
            merchantId: 'M1',
            eventName: '續攤',
            endMonth: '2026-12-31',
            reopen: true,
        });
    });

    test('reopen 只接受布林 true', async () => {
        service.editFundraisingEvent.mockResolvedValue({
            ok: true,
            costRecalculated: false,
        });
        await call('PATCH', path, {
            headers: { 'x-test-auth': 'ok' },
            body: { eventName: 'x', reopen: 'yes' },
        });
        expect(service.editFundraisingEvent).toHaveBeenCalledWith(
            expect.objectContaining({ reopen: false })
        );
    });

    test('標題不合法 → 400 並帶 code', async () => {
        service.editFundraisingEvent.mockResolvedValue({
            ok: false,
            code: ENUM_FUNDRAISING_EVENT_ERROR.INVALID_NAME,
        });
        const res = await call('PATCH', path, {
            headers: { 'x-test-auth': 'ok' },
            body: { eventName: '' },
        });
        expect(res.status).toBe(400);
        expect((await res.json()).code).toBe(
            ENUM_FUNDRAISING_EVENT_ERROR.INVALID_NAME
        );
    });
});
