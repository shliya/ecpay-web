/**
 * 個人頁路由：編輯需驗證、公開讀取與 /p/:slug 帶 noindex 與 CSP、管理員路由受保護。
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
jest.mock('../../server/lib/admin-guard', () => ({
    requireAdmin: jest.fn((req, res, next) => {
        if (req.get('x-test-admin') === 'ok') {
            req.adminUser = { email: 'admin@example.com' };
            next();
            return;
        }
        res.status(404).json({ error: 'Not Found' });
    }),
}));
jest.mock('../../server/service/creator-page', () => ({
    getOwnerPage: jest.fn(),
    saveDraft: jest.fn(),
    publish: jest.fn(),
    unpublish: jest.fn(),
    setSlug: jest.fn(),
    getPublicPage: jest.fn(),
    isPublicPageAvailable: jest.fn(),
    setDisabledByAdmin: jest.fn(),
}));

const express = require('express');
const service = require('../../server/service/creator-page');
const { CreatorPageError } = require('../../server/lib/creator-page/errors');
const {
    ENUM_CREATOR_PAGE_ERROR: CREATOR_PAGE_ERROR,
} = require('../../server/lib/enum');
const {
    handleViewPage,
} = require('../../server/route-handlers/creator-page/public-handlers');

let server;
let baseUrl;

beforeAll(done => {
    process.env.SUPABASE_URL = 'https://proj.supabase.co/rest/v1/';
    const app = express();
    app.use(express.json());
    app.use(
        '/api/creator-page',
        require('../../server/routes/hamster-tools/creator-page')
    );
    app.use('/api/public', require('../../server/routes/hamster-tools/public'));
    app.use('/api/admin', require('../../server/routes/hamster-tools/admin'));
    app.get('/p/:slug', handleViewPage);
    server = app.listen(0, () => {
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        done();
    });
});

afterAll(done => {
    delete process.env.SUPABASE_URL;
    server.close(done);
});

beforeEach(() => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    jest.spyOn(console, 'log').mockImplementation(() => {});
});

const call = (method, path, { headers = {}, body } = {}) =>
    fetch(baseUrl + path, {
        method,
        headers: { 'Content-Type': 'application/json', ...headers },
        body: body === undefined ? undefined : JSON.stringify(body),
    });

describe('實況主編輯 API', () => {
    test.each([
        ['GET', '/api/creator-page/id=SHOP_A'],
        ['PUT', '/api/creator-page/id=SHOP_A'],
        ['POST', '/api/creator-page/id=SHOP_A/publish'],
        ['POST', '/api/creator-page/id=SHOP_A/unpublish'],
        ['PATCH', '/api/creator-page/id=SHOP_A/slug'],
    ])('%s %s 未驗證回 401，不呼叫 service', async (method, path) => {
        const res = await call(method, path, {
            body: method === 'GET' ? undefined : {},
        });
        expect(res.status).toBe(401);
        for (const fn of Object.values(service)) {
            expect(fn).not.toHaveBeenCalled();
        }
    });

    test('存草稿：參數交給 service', async () => {
        service.saveDraft.mockResolvedValue({ version: 2 });
        const res = await call('PUT', '/api/creator-page/id=SHOP_A', {
            headers: { 'X-Test-Auth': 'ok' },
            body: { version: 1, content: { blocks: [] } },
        });
        expect(res.status).toBe(200);
        expect(service.saveDraft).toHaveBeenCalledWith({
            merchantId: 'SHOP_A',
            version: 1,
            content: { blocks: [] },
        });
    });

    test.each([
        [CREATOR_PAGE_ERROR.VERSION_CONFLICT, 409],
        [CREATOR_PAGE_ERROR.SLUG_TAKEN, 409],
        [CREATOR_PAGE_ERROR.INVALID_CONTENT, 400],
        [CREATOR_PAGE_ERROR.SLUG_REQUIRED, 400],
        [CREATOR_PAGE_ERROR.DISABLED, 403],
        [CREATOR_PAGE_ERROR.MERCHANT_NOT_FOUND, 404],
    ])('錯誤碼 %s 對應 HTTP %i', async (code, status) => {
        service.publish.mockRejectedValue(new CreatorPageError(code, '訊息'));
        const res = await call('POST', '/api/creator-page/id=SHOP_A/publish', {
            headers: { 'X-Test-Auth': 'ok' },
            body: { version: 1 },
        });
        expect(res.status).toBe(status);
        expect(await res.json()).toEqual({ error: '訊息', code });
    });

    test('未預期的錯誤回 500，不外洩細節', async () => {
        service.getOwnerPage.mockRejectedValue(new Error('db password wrong'));
        const res = await call('GET', '/api/creator-page/id=SHOP_A', {
            headers: { 'X-Test-Auth': 'ok' },
        });
        expect(res.status).toBe(500);
        expect(JSON.stringify(await res.json())).not.toContain('password');
    });
});

describe('公開 API', () => {
    test('不需登入；帶 noindex 與短暫快取', async () => {
        service.getPublicPage.mockResolvedValue({
            slug: 'maotuan',
            blocks: [],
        });
        const res = await call('GET', '/api/public/creator-page/maotuan');
        expect(res.status).toBe(200);
        expect(res.headers.get('x-robots-tag')).toContain('noindex');
        expect(res.headers.get('cache-control')).toContain('max-age=30');
        expect(service.getPublicPage).toHaveBeenCalledWith({ slug: 'maotuan' });
    });

    test('找不到回 404（不區分不存在、未發佈或下架）', async () => {
        service.getPublicPage.mockResolvedValue(null);
        const res = await call('GET', '/api/public/creator-page/nobody');
        expect(res.status).toBe(404);
        expect(res.headers.get('cache-control')).toBeNull();
    });
});

describe('頁面路由 /p/:slug', () => {
    test('不存在時回 404 頁面，且同樣帶 noindex 與 CSP', async () => {
        service.isPublicPageAvailable.mockResolvedValue(false);
        const res = await fetch(`${baseUrl}/p/nobody`);
        expect(res.status).toBe(404);
        expect(res.headers.get('content-type')).toContain('text/html');
        expect(res.headers.get('x-robots-tag')).toContain('noindex');
        const html = await res.text();
        expect(html).toContain('noindex');
        expect(html).not.toMatch(/style=/);
    });

    test('CSP 限制 script、iframe 來源與禁止被嵌入；圖床只取網域', async () => {
        service.isPublicPageAvailable.mockResolvedValue(false);
        const res = await fetch(`${baseUrl}/p/nobody`);
        const csp = res.headers.get('content-security-policy');
        expect(csp).toContain("script-src 'self'");
        expect(csp).toContain("frame-ancestors 'none'");
        expect(csp).toContain("object-src 'none'");
        expect(csp).toContain(
            'frame-src https://www.youtube-nocookie.com https://player.twitch.tv'
        );
        expect(csp).toContain('https://proj.supabase.co');
        expect(csp).not.toContain('/rest/v1');
        expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    });

    test('CSP 只為 Google Fonts 開放樣式與字型，且不允許內嵌 script／style', async () => {
        service.isPublicPageAvailable.mockResolvedValue(false);
        const res = await fetch(`${baseUrl}/p/nobody`);
        const csp = res.headers.get('content-security-policy');
        expect(csp).toContain("style-src 'self' https://fonts.googleapis.com");
        expect(csp).toContain("font-src 'self' https://fonts.gstatic.com");
        expect(csp).not.toContain('unsafe-inline');
        expect(csp).not.toContain('unsafe-eval');
    });
});

describe('管理員下架 API', () => {
    test('非管理員回 404', async () => {
        const res = await call(
            'POST',
            '/api/admin/creator-pages/SHOP_A/disable',
            {
                body: { reason: 'x' },
            }
        );
        expect(res.status).toBe(404);
        expect(service.setDisabledByAdmin).not.toHaveBeenCalled();
    });

    test('管理員可下架與恢復', async () => {
        service.setDisabledByAdmin.mockResolvedValue({
            merchantId: 'SHOP_A',
            slug: 'maotuan',
        });
        const headers = { 'X-Test-Admin': 'ok' };
        const off = await call(
            'POST',
            '/api/admin/creator-pages/SHOP_A/disable',
            {
                headers,
                body: { reason: '冒充' },
            }
        );
        expect(off.status).toBe(200);
        expect(service.setDisabledByAdmin).toHaveBeenLastCalledWith({
            merchantId: 'SHOP_A',
            disabled: true,
            reason: '冒充',
        });
        const on = await call(
            'POST',
            '/api/admin/creator-pages/SHOP_A/enable',
            { headers, body: {} }
        );
        expect(on.status).toBe(200);
        expect(service.setDisabledByAdmin).toHaveBeenLastCalledWith(
            expect.objectContaining({ disabled: false })
        );
    });
});
