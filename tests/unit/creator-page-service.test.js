/**
 * 個人頁 service：擁有者隔離、樂觀鎖、發佈規則、公開讀取不外流草稿、下架。
 */
jest.mock('../../server/store/ecpay-config', () => ({
    getEcpayConfigByMerchantId: jest.fn(),
    getEcpayConfigPublicFieldsById: jest.fn(),
}));
jest.mock('../../server/store/creator-page', () => ({
    findByConfigId: jest.fn(),
    findPublishedBySlug: jest.fn(),
    createPage: jest.fn(),
    updateDraft: jest.fn(),
    publishDraft: jest.fn(),
    setStatus: jest.fn(),
    setSlug: jest.fn(),
    setDisabled: jest.fn(),
}));
jest.mock('../../server/store/merchant-asset', () => ({
    findActiveAssetsByIds: jest.fn(),
}));
jest.mock('../../server/store/large-crowdfunding-page', () => ({
    listSummariesByEcpayConfigId: jest.fn(),
}));

const configStore = require('../../server/store/ecpay-config');
const store = require('../../server/store/creator-page');
const assetStore = require('../../server/store/merchant-asset');
const lcfStore = require('../../server/store/large-crowdfunding-page');
const service = require('../../server/service/creator-page');
const {
    ENUM_CREATOR_PAGE_ERROR: CREATOR_PAGE_ERROR,
} = require('../../server/lib/enum');

const SHOPS = {
    SHOP_A: {
        id: 1,
        merchantId: 'SHOP_A',
        displayName: '糰糰',
        youtubeChannelHandle: '@maotuan',
        youtubeChannelId: null,
    },
    SHOP_B: { id: 2, merchantId: 'SHOP_B', displayName: null },
};
// 圖庫：1、2 屬於 A；9 屬於 B
const ASSETS = {
    1: [
        { id: '1', url: 'https://cdn/a1.png' },
        { id: '2', url: 'https://cdn/a2.png' },
    ],
    2: [{ id: '9', url: 'https://cdn/b9.png' }],
};

const rowOf = (over = {}) => ({
    id: 10,
    ecpayConfigId: 1,
    merchantId: 'SHOP_A',
    slug: 'maotuan',
    status: 'draft',
    draftContent: { profile: {}, theme: {}, blocks: [] },
    publishedContent: null,
    version: 3,
    disabledAt: null,
    disabledReason: null,
    publishedAt: null,
    ...over,
});

const contentWith = blocks => ({ profile: {}, theme: {}, blocks });
const expectCode = code => expect.objectContaining({ code });

beforeEach(() => {
    configStore.getEcpayConfigByMerchantId.mockImplementation(
        async id => SHOPS[id] || null
    );
    configStore.getEcpayConfigPublicFieldsById.mockImplementation(
        async id => Object.values(SHOPS).find(s => s.id === Number(id)) || null
    );
    assetStore.findActiveAssetsByIds.mockImplementation(async (cfgId, ids) =>
        (ASSETS[cfgId] || []).filter(a => ids.includes(a.id))
    );
    lcfStore.listSummariesByEcpayConfigId.mockResolvedValue([]);
    store.findByConfigId.mockResolvedValue(null);
    store.createPage.mockImplementation(async row =>
        rowOf({ ...row, draftContent: row.content, version: 1 })
    );
    store.updateDraft.mockImplementation(async (cfgId, version, content) =>
        rowOf({ draftContent: content, version: version + 1 })
    );
    jest.spyOn(console, 'error').mockImplementation(() => {});
});

describe('getOwnerPage', () => {
    test('尚未建立時回傳預設內容，version 為 0', async () => {
        const view = await service.getOwnerPage({ merchantId: 'SHOP_A' });
        expect(view.exists).toBe(false);
        expect(view.version).toBe(0);
        expect(view.content.profile.displayName).toBe('糰糰');
        expect(view.donateAvailable).toBe(true);
    });

    test('商店沒設顯示名稱時提示斗內不可用', async () => {
        const view = await service.getOwnerPage({ merchantId: 'SHOP_B' });
        expect(view.donateAvailable).toBe(false);
    });

    test('商店不存在', async () => {
        await expect(
            service.getOwnerPage({ merchantId: 'NOPE' })
        ).rejects.toEqual(expectCode(CREATOR_PAGE_ERROR.MERCHANT_NOT_FOUND));
    });
});

describe('saveDraft', () => {
    test('第一次存檔（version 0）建立頁面', async () => {
        const view = await service.saveDraft({
            merchantId: 'SHOP_A',
            version: 0,
            content: contentWith([{ type: 'divider' }]),
        });
        expect(store.createPage).toHaveBeenCalledWith(
            expect.objectContaining({ ecpayConfigId: 1, merchantId: 'SHOP_A' })
        );
        expect(view.exists).toBe(true);
    });

    test('只能引用自己商店的圖片', async () => {
        await expect(
            service.saveDraft({
                merchantId: 'SHOP_A',
                version: 0,
                content: contentWith([
                    { type: 'image', data: { assetId: '9' } },
                ]),
            })
        ).rejects.toEqual(expectCode(CREATOR_PAGE_ERROR.INVALID_CONTENT));
        expect(assetStore.findActiveAssetsByIds).toHaveBeenCalledWith(1, ['9']);
        expect(store.createPage).not.toHaveBeenCalled();
    });

    test('只能引用自己商店的募資頁', async () => {
        lcfStore.listSummariesByEcpayConfigId.mockResolvedValue([
            { pageKey: 'mine' },
        ]);
        await expect(
            service.saveDraft({
                merchantId: 'SHOP_A',
                version: 0,
                content: contentWith([
                    { type: 'crowdfunding', data: { pageKey: 'others' } },
                ]),
            })
        ).rejects.toEqual(expectCode(CREATOR_PAGE_ERROR.INVALID_CONTENT));
        expect(lcfStore.listSummariesByEcpayConfigId).toHaveBeenCalledWith(1);
    });

    test('version 不符回衝突（樂觀鎖）', async () => {
        store.findByConfigId.mockResolvedValue(rowOf());
        store.updateDraft.mockResolvedValue(null);
        await expect(
            service.saveDraft({
                merchantId: 'SHOP_A',
                version: 2,
                content: contentWith([]),
            })
        ).rejects.toEqual(expectCode(CREATOR_PAGE_ERROR.VERSION_CONFLICT));
    });

    test('頁面已存在卻送 version 0 視為衝突', async () => {
        store.findByConfigId.mockResolvedValue(null);
        await expect(
            service.saveDraft({
                merchantId: 'SHOP_A',
                version: 5,
                content: contentWith([]),
            })
        ).rejects.toEqual(expectCode(CREATOR_PAGE_ERROR.VERSION_CONFLICT));
    });

    test('兩個分頁同時第一次存檔：撞唯一索引轉成衝突', async () => {
        store.createPage.mockRejectedValue(
            Object.assign(new Error('dup'), {
                name: 'SequelizeUniqueConstraintError',
            })
        );
        await expect(
            service.saveDraft({
                merchantId: 'SHOP_A',
                version: 0,
                content: contentWith([]),
            })
        ).rejects.toEqual(expectCode(CREATOR_PAGE_ERROR.VERSION_CONFLICT));
    });

    test('內容驗證失敗時不寫入', async () => {
        await expect(
            service.saveDraft({
                merchantId: 'SHOP_A',
                version: 0,
                content: contentWith([
                    { type: 'link', data: { title: 'x', url: 'javascript:1' } },
                ]),
            })
        ).rejects.toEqual(expectCode(CREATOR_PAGE_ERROR.INVALID_CONTENT));
        expect(store.createPage).not.toHaveBeenCalled();
    });
});

describe('publish / unpublish', () => {
    test('沒設網址代稱不能發佈', async () => {
        store.findByConfigId.mockResolvedValue(rowOf({ slug: null }));
        await expect(
            service.publish({ merchantId: 'SHOP_A', version: 3 })
        ).rejects.toEqual(expectCode(CREATOR_PAGE_ERROR.SLUG_REQUIRED));
        expect(store.publishDraft).not.toHaveBeenCalled();
    });

    test('被管理員停用後不能發佈', async () => {
        store.findByConfigId.mockResolvedValue(
            rowOf({ disabledAt: new Date() })
        );
        await expect(
            service.publish({ merchantId: 'SHOP_A', version: 3 })
        ).rejects.toEqual(expectCode(CREATOR_PAGE_ERROR.DISABLED));
    });

    test('version 不符回衝突', async () => {
        store.findByConfigId.mockResolvedValue(rowOf());
        store.publishDraft.mockResolvedValue(null);
        await expect(
            service.publish({ merchantId: 'SHOP_A', version: 1 })
        ).rejects.toEqual(expectCode(CREATOR_PAGE_ERROR.VERSION_CONFLICT));
        expect(store.publishDraft).toHaveBeenCalledWith(1, 1);
    });

    test('尚未建立頁面不能發佈或取消發佈', async () => {
        await expect(
            service.publish({ merchantId: 'SHOP_A', version: 0 })
        ).rejects.toEqual(expectCode(CREATOR_PAGE_ERROR.PAGE_NOT_FOUND));
        await expect(
            service.unpublish({ merchantId: 'SHOP_A' })
        ).rejects.toEqual(expectCode(CREATOR_PAGE_ERROR.PAGE_NOT_FOUND));
    });
});

describe('setSlug', () => {
    test('格式錯誤或保留字在查資料庫前就擋下', async () => {
        await expect(
            service.setSlug({ merchantId: 'SHOP_A', slug: 'a' })
        ).rejects.toEqual(expectCode(CREATOR_PAGE_ERROR.INVALID_SLUG));
        await expect(
            service.setSlug({ merchantId: 'SHOP_A', slug: 'admin' })
        ).rejects.toEqual(expectCode(CREATOR_PAGE_ERROR.SLUG_RESERVED));
        expect(store.findByConfigId).not.toHaveBeenCalled();
    });

    test('尚未建立頁面時，以預設內容建立並設定代稱', async () => {
        await service.setSlug({ merchantId: 'SHOP_A', slug: 'MaoTuan' });
        expect(store.createPage).toHaveBeenCalledWith(
            expect.objectContaining({ slug: 'maotuan', ecpayConfigId: 1 })
        );
    });

    test('代稱已被使用', async () => {
        store.findByConfigId.mockResolvedValue(rowOf({ slug: 'old' }));
        store.setSlug.mockRejectedValue(
            Object.assign(new Error('dup'), {
                name: 'SequelizeUniqueConstraintError',
                parent: {
                    code: '23505',
                    constraint: 'uq_creator_pages_slug_lower',
                },
            })
        );
        await expect(
            service.setSlug({ merchantId: 'SHOP_A', slug: 'taken' })
        ).rejects.toEqual(expectCode(CREATOR_PAGE_ERROR.SLUG_TAKEN));
    });
});

describe('getPublicPage', () => {
    const published = (content, over = {}) =>
        rowOf({
            status: 'published',
            publishedContent: content,
            publishedAt: new Date(),
            ...over,
        });

    test('只回傳已發佈的版本，不外流草稿', async () => {
        store.findPublishedBySlug.mockResolvedValue(
            published(
                contentWith([
                    { id: 'p', type: 'text', data: { content: '公開內容' } },
                ]),
                {
                    draftContent: contentWith([
                        {
                            id: 'd',
                            type: 'text',
                            data: { content: '草稿秘密' },
                        },
                    ]),
                }
            )
        );
        const page = await service.getPublicPage({ slug: 'maotuan' });
        const json = JSON.stringify(page);
        expect(json).toContain('公開內容');
        expect(json).not.toContain('草稿秘密');
        expect(page).not.toHaveProperty('draftContent');
    });

    test('不存在、格式錯誤一律回 null；無效格式不查資料庫', async () => {
        store.findPublishedBySlug.mockResolvedValue(null);
        expect(await service.getPublicPage({ slug: 'nobody' })).toBeNull();
        store.findPublishedBySlug.mockClear();
        expect(await service.getPublicPage({ slug: '../etc' })).toBeNull();
        expect(store.findPublishedBySlug).not.toHaveBeenCalled();
    });

    test('圖片轉成網址；只用該店的圖庫查詢，已刪除的圖片所在區塊略過', async () => {
        store.findPublishedBySlug.mockResolvedValue(
            published({
                profile: { displayName: '糰糰', avatarAssetId: '1' },
                theme: { backgroundAssetId: '2' },
                blocks: [
                    {
                        id: 'a',
                        type: 'image',
                        data: { assetId: '1', alt: '立繪' },
                    },
                    { id: 'b', type: 'image', data: { assetId: '404' } },
                    {
                        id: 'c',
                        type: 'gallery',
                        data: { assetIds: ['2', '404'] },
                    },
                ],
            })
        );
        const page = await service.getPublicPage({ slug: 'maotuan' });
        expect(assetStore.findActiveAssetsByIds).toHaveBeenCalledWith(
            1,
            expect.any(Array)
        );
        expect(page.profile.avatarUrl).toBe('https://cdn/a1.png');
        expect(page.theme.backgroundUrl).toBe('https://cdn/a2.png');
        expect(page.blocks.map(b => b.id)).toEqual(['a', 'c']);
        expect(page.blocks[1].urls).toEqual(['https://cdn/a2.png']);
        expect(JSON.stringify(page)).not.toMatch(/assetId/i);
    });

    test('斗內按鈕網址由 server 產生；隱藏區塊不輸出', async () => {
        store.findPublishedBySlug.mockResolvedValue(
            published(
                contentWith([
                    { id: 'd', type: 'donate', data: { label: '投餵' } },
                    {
                        id: 'h',
                        type: 'text',
                        visible: false,
                        data: { content: '隱藏' },
                    },
                ])
            )
        );
        const page = await service.getPublicPage({ slug: 'maotuan' });
        expect(page.blocks).toEqual([
            {
                id: 'd',
                type: 'donate',
                label: '投餵',
                url: `/viewer-donate.html?name=${encodeURIComponent('糰糰')}`,
            },
        ]);
    });

    test('商店沒有顯示名稱時，斗內區塊不出現', async () => {
        store.findPublishedBySlug.mockResolvedValue(
            published(
                contentWith([
                    { id: 'd', type: 'donate', data: { label: 'x' } },
                ]),
                {
                    ecpayConfigId: 2,
                }
            )
        );
        const page = await service.getPublicPage({ slug: 'shop-b' });
        expect(page.blocks).toEqual([]);
    });

    test('附上實況主 YouTube 頻道連結供觀眾反向確認', async () => {
        store.findPublishedBySlug.mockResolvedValue(published(contentWith([])));
        const page = await service.getPublicPage({ slug: 'maotuan' });
        expect(page.youtubeChannelUrl).toBe('https://www.youtube.com/@maotuan');
    });

    test('主題輸出背景色；未設定時為 null', async () => {
        store.findPublishedBySlug.mockResolvedValue(
            published({
                profile: {},
                theme: { backgroundColor: '#1a2b3c' },
                blocks: [],
            })
        );
        expect(
            (await service.getPublicPage({ slug: 'maotuan' })).theme
                .backgroundColor
        ).toBe('#1a2b3c');
        store.findPublishedBySlug.mockResolvedValue(published(contentWith([])));
        expect(
            (await service.getPublicPage({ slug: 'maotuan' })).theme
                .backgroundColor
        ).toBeNull();
    });

    test('募資頁：只顯示該店已發佈的募資頁', async () => {
        lcfStore.listSummariesByEcpayConfigId.mockResolvedValue([
            { pageKey: 'live', title: '夏季募資', publishedAt: new Date() },
            { pageKey: 'draft', title: '未發佈', publishedAt: null },
        ]);
        store.findPublishedBySlug.mockResolvedValue(
            published(
                contentWith([
                    {
                        id: 'a',
                        type: 'crowdfunding',
                        data: { pageKey: 'live' },
                    },
                    {
                        id: 'b',
                        type: 'crowdfunding',
                        data: { pageKey: 'draft' },
                    },
                ])
            )
        );
        const page = await service.getPublicPage({ slug: 'maotuan' });
        expect(lcfStore.listSummariesByEcpayConfigId).toHaveBeenCalledWith(1);
        expect(page.blocks).toEqual([
            {
                id: 'a',
                type: 'crowdfunding',
                title: '夏季募資',
                url: '/crowdfunding-page.html?name=live&merchantId=SHOP_A',
            },
        ]);
    });
});

describe('管理員下架', () => {
    test('下架並記錄原因（移除控制字元、限制長度）', async () => {
        store.findByConfigId.mockResolvedValue(rowOf());
        store.setDisabled.mockImplementation(async (cfgId, disabled, reason) =>
            rowOf({
                disabledAt: disabled ? new Date() : null,
                disabledReason: reason,
            })
        );
        const result = await service.setDisabledByAdmin({
            merchantId: 'SHOP_A',
            disabled: true,
            reason: '冒充\u0000他人' + 'x'.repeat(300),
        });
        expect(store.setDisabled).toHaveBeenCalledWith(
            1,
            true,
            expect.any(String)
        );
        expect(result.disabled).toBe(true);
        expect(result.disabledReason.startsWith('冒充他人')).toBe(true);
        expect(result.disabledReason.length).toBeLessThanOrEqual(200);
    });

    test('解除下架時清掉原因', async () => {
        store.findByConfigId.mockResolvedValue(
            rowOf({ disabledAt: new Date() })
        );
        store.setDisabled.mockResolvedValue(rowOf());
        await service.setDisabledByAdmin({
            merchantId: 'SHOP_A',
            disabled: false,
            reason: 'x',
        });
        expect(store.setDisabled).toHaveBeenCalledWith(1, false, null);
    });
});
