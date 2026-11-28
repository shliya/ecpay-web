/**
 * 建立商店只能走 POST /me/merchants（必須 Google 登入，建立者即擁有者）。
 *
 * 舊的未登入建店 API（/comme/ecpay/setting、/comme/payuni/setting）已移除：
 * 匿名建店沒有身分可追查、只能靠 IP 限流，且建出的商店沒有擁有者。
 * 這組測試防止它們被加回來。
 */
// 只檢查路由是否存在，驗證邏輯與此無關（也避免載入時要求 TOTP_SESSION_SECRET）
jest.mock('../../server/middleware/require-merchant-auth', () =>
    jest.fn((req, res) => res.status(401).json({ error: 'unauthorized' }))
);

const express = require('express');
const commeRouter = require('../../server/routes/hamster-tools/comme');

const REMOVED_PATHS = ['/ecpay/setting', '/payuni/setting'];

function listRoutes(router) {
    return router.stack
        .filter(layer => layer.route)
        .flatMap(layer =>
            Object.keys(layer.route.methods).map(
                method => `${method.toUpperCase()} ${layer.route.path}`
            )
        );
}

test('comme 路由表中沒有未登入建店的路由', () => {
    const routes = listRoutes(commeRouter);
    for (const path of REMOVED_PATHS) {
        expect(routes).not.toContain(`POST ${path}`);
    }
});

describe('HTTP：舊建店 API 回 404', () => {
    let server;
    let baseUrl;

    beforeAll(done => {
        const app = express();
        app.use(express.json());
        app.use('/comme', commeRouter);
        server = app.listen(0, () => {
            baseUrl = `http://127.0.0.1:${server.address().port}`;
            done();
        });
    });

    afterAll(done => {
        server.close(done);
    });

    test.each(REMOVED_PATHS)('POST /comme%s → 404', async path => {
        const res = await fetch(`${baseUrl}/comme${path}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                merchantId: 'ANON_SHOP',
                hashKey: 'k',
                hashIV: 'v',
                payuniMerchantId: 'ANON_PU',
                payuniHashKey: 'k',
                payuniHashIV: 'v',
            }),
        });
        expect(res.status).toBe(404);
    });
});
