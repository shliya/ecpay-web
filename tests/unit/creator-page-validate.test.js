/**
 * 個人頁內容驗證：白名單、XSS／危險網址、引用收集、數量上限。
 */
const {
    normalizeContent,
    buildDefaultContent,
    collectReferences,
    parseYoutubeVideoId,
    parseTwitchChannel,
} = require('../../server/lib/creator-page/validate-content');
const {
    parseSlug,
    normalizeSlugOrThrow,
} = require('../../server/lib/creator-page/slug');
const {
    ENUM_CREATOR_PAGE_ERROR: CREATOR_PAGE_ERROR,
    CREATOR_PAGE_LIMIT: LIMIT,
} = require('../../server/lib/enum');

const page = (blocks, extra = {}) => ({
    profile: {},
    theme: {},
    blocks,
    ...extra,
});
const block = (type, data, extra = {}) => ({ id: 'b1', type, data, ...extra });
const expectInvalid = fn =>
    expect(fn).toThrow(
        expect.objectContaining({ code: CREATOR_PAGE_ERROR.INVALID_CONTENT })
    );

describe('normalizeContent：白名單', () => {
    test('未定義的欄位一律丟掉', () => {
        const { content } = normalizeContent({
            profile: { displayName: '糰糰', onclick: 'alert(1)', html: '<b>' },
            theme: { preset: 'soft', css: 'body{display:none}' },
            blocks: [
                block(
                    'link',
                    { title: '官網', url: 'https://a.tw', script: 'x' },
                    {
                        evil: true,
                    }
                ),
            ],
            extraTopLevel: 'x',
        });
        expect(Object.keys(content)).toEqual(['profile', 'theme', 'blocks']);
        expect(content.profile).not.toHaveProperty('onclick');
        expect(content.theme).not.toHaveProperty('css');
        expect(content.blocks[0]).not.toHaveProperty('evil');
        expect(content.blocks[0].data).toEqual({
            title: '官網',
            url: 'https://a.tw/',
            iconAssetId: null,
        });
    });

    test('未知的區塊類型拒絕', () => {
        expectInvalid(() =>
            normalizeContent(page([block('html', { code: '<script>' })]))
        );
    });

    test('非物件內容拒絕', () => {
        expectInvalid(() => normalizeContent(null));
        expectInvalid(() => normalizeContent([]));
        expectInvalid(() => normalizeContent('x'));
    });

    test('文字原樣保存（顯示時用 textContent），控制字元被移除', () => {
        const { content } = normalizeContent(
            page([
                block('text', {
                    content: '<img src=x onerror=alert(1)>\u0000\n第二行',
                }),
            ])
        );
        expect(content.blocks[0].data.content).toBe(
            '<img src=x onerror=alert(1)>\n第二行'
        );
    });

    test('多行文字壓縮過多空行，單行文字移除換行', () => {
        const { content } = normalizeContent({
            profile: { displayName: '糰\n糰', bio: 'a\n\n\n\n\nb' },
            blocks: [],
        });
        expect(content.profile.displayName).toBe('糰糰');
        expect(content.profile.bio).toBe('a\n\nb');
    });
});

describe('normalizeContent：網址', () => {
    test.each([
        'javascript:alert(1)',
        'JAVASCRIPT:alert(1)',
        'data:text/html,<script>alert(1)</script>',
        'vbscript:msgbox(1)',
        'file:///etc/passwd',
        '//evil.com',
        'not a url',
        'https://user:pass@evil.com',
    ])('拒絕危險或無效網址：%s', bad => {
        expectInvalid(() =>
            normalizeContent(page([block('link', { title: 'x', url: bad })]))
        );
    });

    test('社群、圖片連結同樣檢查網址', () => {
        expectInvalid(() =>
            normalizeContent(
                page([
                    block('social', {
                        items: [{ platform: 'x', url: 'javascript:1' }],
                    }),
                ])
            )
        );
        expectInvalid(() =>
            normalizeContent(
                page([
                    block('image', { assetId: '1', linkUrl: 'javascript:1' }),
                ])
            )
        );
    });

    test('社群平台限定清單', () => {
        expectInvalid(() =>
            normalizeContent(
                page([
                    block('social', {
                        items: [{ platform: 'myspace', url: 'https://a.tw' }],
                    }),
                ])
            )
        );
    });
});

describe('normalizeContent：主題', () => {
    test('顏色只收 #RRGGBB，否則用預設（防 CSS 注入）', () => {
        const bad = normalizeContent({
            theme: { accentColor: 'red;background:url(x)' },
            blocks: [],
        });
        expect(bad.content.theme.accentColor).toBe('#e879a8');
        const ok = normalizeContent({
            theme: { accentColor: '#AABBCC' },
            blocks: [],
        });
        expect(ok.content.theme.accentColor).toBe('#aabbcc');
    });

    test('不透明度限制在 0.5～1，未知主題用預設', () => {
        const { content } = normalizeContent({
            theme: { cardOpacity: 0.1, preset: 'hacker' },
            blocks: [],
        });
        expect(content.theme.cardOpacity).toBe(0.5);
        expect(content.theme.preset).toBe('soft');
    });

    test('背景色：#RRGGBB 轉小寫；未填或格式錯誤為 null（沿用主題預設底色）', () => {
        const custom = normalizeContent({
            theme: { backgroundColor: '#1A2B3C' },
            blocks: [],
        });
        expect(custom.content.theme.backgroundColor).toBe('#1a2b3c');

        for (const invalid of [
            undefined,
            '',
            'red',
            'url(x)',
            '#fff',
            '#12345g',
        ]) {
            const { content } = normalizeContent({
                theme: { backgroundColor: invalid },
                blocks: [],
            });
            expect(content.theme.backgroundColor).toBeNull();
        }
    });
});

describe('normalizeContent：區塊內容', () => {
    test('YouTube 接受各種網址格式，只存 11 碼 ID', () => {
        for (const input of [
            'dQw4w9WgXcQ',
            'https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10',
            'https://youtu.be/dQw4w9WgXcQ',
            'https://www.youtube.com/shorts/dQw4w9WgXcQ',
            'https://www.youtube.com/live/dQw4w9WgXcQ',
            'https://www.youtube.com/embed/dQw4w9WgXcQ',
        ]) {
            expect(parseYoutubeVideoId(input)).toBe('dQw4w9WgXcQ');
        }
        expect(
            parseYoutubeVideoId('https://evil.com/watch?v=dQw4w9WgXcQ')
        ).toBeNull();
        expect(parseYoutubeVideoId('<script>')).toBeNull();
        const { content } = normalizeContent(
            page([block('youtube', { url: 'https://youtu.be/dQw4w9WgXcQ' })])
        );
        expect(content.blocks[0].data).toEqual({
            videoId: 'dQw4w9WgXcQ',
            title: '',
        });
    });

    test('Twitch 接受帳號或網址', () => {
        expect(parseTwitchChannel('MaoTuan_0404')).toBe('maotuan_0404');
        expect(parseTwitchChannel('https://www.twitch.tv/maotuan_0404')).toBe(
            'maotuan_0404'
        );
        expect(parseTwitchChannel('https://evil.com/maotuan')).toBeNull();
        expect(parseTwitchChannel('a b')).toBeNull();
    });

    test('週表：星期與時間格式、圖片模式需要圖片', () => {
        expectInvalid(() =>
            normalizeContent(
                page([
                    block('schedule', {
                        items: [{ day: 'funday', title: 'x' }],
                    }),
                ])
            )
        );
        expectInvalid(() =>
            normalizeContent(
                page([
                    block('schedule', {
                        items: [{ day: 'mon', time: '25:00', title: 'x' }],
                    }),
                ])
            )
        );
        expectInvalid(() =>
            normalizeContent(page([block('schedule', { mode: 'image' })]))
        );
        const { content, assetIds } = normalizeContent(
            page([block('schedule', { mode: 'image', imageAssetId: '7' })])
        );
        expect(content.blocks[0].data.mode).toBe('image');
        expect(assetIds).toEqual(['7']);
    });

    test('近期活動：日期必須是真實日期', () => {
        expectInvalid(() =>
            normalizeContent(
                page([
                    block('events', {
                        items: [{ date: '2026-02-30', title: 'x' }],
                    }),
                ])
            )
        );
        const { content } = normalizeContent(
            page([
                block('events', {
                    items: [
                        { date: '2026-11-29', time: '12:00', title: '出勤' },
                    ],
                }),
            ])
        );
        expect(content.blocks[0].data.items[0]).toEqual({
            date: '2026-11-29',
            time: '12:00',
            title: '出勤',
        });
    });

    test('斗內按鈕只存文字，網址由 server 產生', () => {
        const { content } = normalizeContent(
            page([block('donate', { label: '', url: 'https://evil.com' })])
        );
        expect(content.blocks[0].data).toEqual({ label: '斗內支持' });
    });

    test('募資頁 pageKey 格式檢查並轉小寫', () => {
        const { content, pageKeys } = normalizeContent(
            page([block('crowdfunding', { pageKey: 'Summer-2026' })])
        );
        expect(content.blocks[0].data.pageKey).toBe('summer-2026');
        expect(pageKeys).toEqual(['summer-2026']);
        expectInvalid(() =>
            normalizeContent(page([block('crowdfunding', { pageKey: '../x' })]))
        );
    });

    test('收集所有引用的圖片 id（頭像、背景、圖示、圖片、輪播、週表）', () => {
        const { assetIds } = normalizeContent({
            profile: { avatarAssetId: '1' },
            theme: { backgroundAssetId: '2' },
            blocks: [
                block(
                    'link',
                    { title: 'a', url: 'https://a.tw', iconAssetId: '3' },
                    { id: 'a' }
                ),
                block('image', { assetId: '4' }, { id: 'b' }),
                block('gallery', { assetIds: ['5', '6', '4'] }, { id: 'c' }),
                block(
                    'schedule',
                    { mode: 'image', imageAssetId: '7' },
                    { id: 'd' }
                ),
            ],
        });
        expect(assetIds.sort()).toEqual(['1', '2', '3', '4', '5', '6', '7']);
    });

    test('圖片 id 格式錯誤拒絕', () => {
        expectInvalid(() =>
            normalizeContent(page([block('image', { assetId: '1 OR 1=1' })]))
        );
    });
});

describe('normalizeContent：上限與區塊 id', () => {
    test('區塊數超過上限拒絕', () => {
        const blocks = Array.from({ length: LIMIT.MAX_BLOCKS + 1 }, (_, i) =>
            block('divider', {}, { id: `d${i}` })
        );
        expectInvalid(() => normalizeContent(page(blocks)));
    });

    test('內容超過大小上限拒絕', () => {
        expectInvalid(() =>
            normalizeContent({
                blocks: [],
                padding: 'x'.repeat(LIMIT.MAX_CONTENT_BYTES),
            })
        );
    });

    test('文字超過長度拒絕', () => {
        expectInvalid(() =>
            normalizeContent(
                page([
                    block('text', { content: '字'.repeat(LIMIT.TEXT_MAX + 1) }),
                ])
            )
        );
    });

    test('缺少、格式錯誤或重複的區塊 id 由 server 重新產生', () => {
        const { content } = normalizeContent(
            page([
                block('divider', {}, { id: 'same' }),
                block('divider', {}, { id: 'same' }),
                block('divider', {}, { id: '<bad id>' }),
                { type: 'divider' },
            ])
        );
        const ids = content.blocks.map(b => b.id);
        expect(ids[0]).toBe('same');
        expect(new Set(ids).size).toBe(4);
        ids.forEach(id => expect(id).toMatch(/^[A-Za-z0-9_-]{1,24}$/));
    });

    test('visible 只有明確 false 才隱藏', () => {
        const { content } = normalizeContent(
            page([
                block('divider', {}, { id: 'a', visible: false }),
                block('divider', {}, { id: 'b', visible: 'no' }),
            ])
        );
        expect(content.blocks.map(b => b.visible)).toEqual([false, true]);
    });
});

describe('預設內容與引用收集', () => {
    test('預設內容帶入顯示名稱與斗內按鈕，且能通過驗證', () => {
        const content = buildDefaultContent({ displayName: '測試商店' });
        expect(content.profile.displayName).toBe('測試商店');
        expect(content.blocks[0].type).toBe('donate');
        expect(() => normalizeContent(content)).not.toThrow();
    });

    test('collectReferences 收集已存內容中的圖片與募資頁', () => {
        const refs = collectReferences({
            profile: { avatarAssetId: '1' },
            theme: {},
            blocks: [
                { type: 'gallery', data: { assetIds: ['2', '3'] } },
                { type: 'crowdfunding', data: { pageKey: 'k' } },
            ],
        });
        expect(refs.assetIds.sort()).toEqual(['1', '2', '3']);
        expect(refs.pageKeys).toEqual(['k']);
    });
});

describe('slug', () => {
    test.each(['abc', 'mao-tuan', 'a1b2', 'x'.repeat(30)])('合法：%s', s => {
        expect(normalizeSlugOrThrow(s)).toBe(s);
    });

    test('大寫轉小寫、去頭尾空白', () => {
        expect(normalizeSlugOrThrow('  MaoTuan ')).toBe('maotuan');
    });

    test.each([
        'ab',
        'x'.repeat(31),
        '-abc',
        'abc-',
        'a--b',
        'a_b',
        '中文名',
        'a b',
        '../x',
    ])('格式錯誤：%s', s => {
        expect(() => normalizeSlugOrThrow(s)).toThrow(
            expect.objectContaining({ code: CREATOR_PAGE_ERROR.INVALID_SLUG })
        );
        expect(parseSlug(s)).toBeNull();
    });

    test('系統保留字', () => {
        expect(() => normalizeSlugOrThrow('admin')).toThrow(
            expect.objectContaining({ code: CREATOR_PAGE_ERROR.SLUG_RESERVED })
        );
        expect(() => normalizeSlugOrThrow('Login')).toThrow(
            expect.objectContaining({ code: CREATOR_PAGE_ERROR.SLUG_RESERVED })
        );
    });
});
