/**
 * 圖庫路由：驗證必須在讀 body 之前，未驗證的請求不會進到上傳流程。
 */
jest.mock('../../server/middleware/require-merchant-auth', () =>
    jest.fn((req, res, next) => {
        if (req.get('x-test-auth') === 'ok') {
            next();
            return;
        }
        res.status(401).json({ error: '需要 TOTP 驗證碼' });
    })
);
jest.mock('../../server/service/merchant-asset', () => {
    const actual = jest.requireActual('../../server/service/merchant-asset');
    return { ...actual, uploadMerchantAsset: jest.fn() };
});

const express = require('express');
const service = require('../../server/service/merchant-asset');
const assetRouter = require('../../server/routes/hamster-tools/asset');
const {
    MERCHANT_ASSET_LIMIT: { MAX_IMAGE_BYTES },
} = require('../../server/lib/enum');

let server;
let baseUrl;

beforeAll(done => {
    const app = express();
    app.use(express.json());
    app.use('/assets', assetRouter);
    server = app.listen(0, () => {
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        done();
    });
});

afterAll(done => {
    server.close(done);
});

function post(path, { headers = {}, body }) {
    return fetch(baseUrl + path, { method: 'POST', headers, body });
}

test('未驗證：401，且不會呼叫上傳', async () => {
    const res = await post('/assets/id=SHOP_A', {
        headers: { 'Content-Type': 'image/png' },
        body: Buffer.from('abc'),
    });
    expect(res.status).toBe(401);
    expect(service.uploadMerchantAsset).not.toHaveBeenCalled();
});

test('已驗證：body 以 Buffer 交給 service，檔名從 header 解碼', async () => {
    service.uploadMerchantAsset.mockResolvedValue({
        asset: { id: '1', url: 'https://cdn/a.png' },
        deduped: false,
    });
    const res = await post('/assets/id=SHOP_A', {
        headers: {
            'Content-Type': 'image/png',
            'X-Test-Auth': 'ok',
            'X-File-Name': encodeURIComponent('週表.png'),
        },
        body: Buffer.from([1, 2, 3]),
    });
    expect(res.status).toBe(201);
    const call = service.uploadMerchantAsset.mock.calls[0][0];
    expect(call.merchantId).toBe('SHOP_A');
    expect(Buffer.isBuffer(call.buffer)).toBe(true);
    expect([...call.buffer]).toEqual([1, 2, 3]);
    expect(call.originalName).toBe('週表.png');
});

test('超過大小：413', async () => {
    const res = await post('/assets/id=SHOP_A', {
        headers: { 'Content-Type': 'image/png', 'X-Test-Auth': 'ok' },
        body: Buffer.alloc(MAX_IMAGE_BYTES + 1),
    });
    expect(res.status).toBe(413);
    expect(service.uploadMerchantAsset).not.toHaveBeenCalled();
});

test('送 JSON 而非圖片：415', async () => {
    const res = await post('/assets/id=SHOP_A', {
        headers: { 'Content-Type': 'application/json', 'X-Test-Auth': 'ok' },
        body: JSON.stringify({ a: 1 }),
    });
    expect(res.status).toBe(415);
    expect(service.uploadMerchantAsset).not.toHaveBeenCalled();
});

test('跨站表單可送出的 text/plain（內容偽裝成 GIF）：415', async () => {
    const res = await post('/assets/id=SHOP_A', {
        headers: { 'Content-Type': 'text/plain', 'X-Test-Auth': 'ok' },
        body: 'GIF89a=xxxxxxxxxxxx',
    });
    expect(res.status).toBe(415);
    expect(service.uploadMerchantAsset).not.toHaveBeenCalled();
});

test('沒有 Content-Type：415', async () => {
    const res = await post('/assets/id=SHOP_A', {
        headers: { 'X-Test-Auth': 'ok' },
        body: new Uint8Array([1, 2, 3]),
    });
    expect(res.status).toBe(415);
    expect(service.uploadMerchantAsset).not.toHaveBeenCalled();
});
