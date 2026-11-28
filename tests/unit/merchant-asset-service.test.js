/**
 * 商店圖庫 service：擁有者隔離、去重、配額、失敗回收。
 */
jest.mock('../../server/store/ecpay-config', () => ({
    getEcpayConfigByMerchantId: jest.fn(),
}));
jest.mock('../../server/store/merchant-asset', () => ({
    withAssetWriteLock: jest.fn(),
    createAsset: jest.fn(),
    findActiveAssetBySha: jest.fn(),
    findActiveAssetById: jest.fn(),
    listActiveAssets: jest.fn(),
    getActiveAssetUsage: jest.fn(),
    getTotalActiveBytes: jest.fn(),
    markAssetDeleted: jest.fn(),
}));
jest.mock('../../server/lib/image-host', () => {
    const actual = jest.requireActual('../../server/lib/image-host');
    return {
        ...actual,
        uploadImage: jest.fn(),
        deleteImage: jest.fn(),
    };
});

const configStore = require('../../server/store/ecpay-config');
const store = require('../../server/store/merchant-asset');
const imageHost = require('../../server/lib/image-host');
const service = require('../../server/service/merchant-asset');
const {
    ENUM_MERCHANT_ASSET_ERROR,
    MERCHANT_ASSET_LIMIT,
} = require('../../server/lib/enum');

const STORES = {
    SHOP_A: { id: 1, merchantId: 'SHOP_A' },
    SHOP_B: { id: 2, merchantId: 'SHOP_B' },
};
const IMAGE = Buffer.from('fake-image-bytes');

beforeEach(() => {
    configStore.getEcpayConfigByMerchantId.mockImplementation(
        async id => STORES[id] || null
    );
    store.withAssetWriteLock.mockImplementation(async fn => fn('TX'));
    store.findActiveAssetBySha.mockResolvedValue(null);
    store.getActiveAssetUsage.mockResolvedValue({ count: 0, bytes: 0 });
    store.getTotalActiveBytes.mockResolvedValue(0);
    delete process.env.ASSET_TOTAL_MAX_MB;
    store.createAsset.mockImplementation(async row => ({
        id: 10,
        created_at: new Date('2026-11-29T00:00:00Z'),
        ...row,
    }));
    imageHost.uploadImage.mockResolvedValue({
        provider: 'supabase',
        storageKey: 'm1/uuid.png',
        url: 'https://cdn/m1/uuid.png',
        mime: 'image/png',
        sizeBytes: 16,
    });
    imageHost.deleteImage.mockResolvedValue();
    jest.spyOn(console, 'error').mockImplementation(() => {});
});

describe('uploadMerchantAsset', () => {
    test('上傳到以 config id 命名的資料夾，並記錄擁有者', async () => {
        const { asset, deduped } = await service.uploadMerchantAsset({
            merchantId: 'SHOP_A',
            buffer: IMAGE,
            originalName: 'C:\\fakepath\\立繪\u0000.png',
        });

        expect(deduped).toBe(false);
        expect(imageHost.uploadImage).toHaveBeenCalledWith({
            buffer: IMAGE,
            folder: 'm1',
        });
        expect(store.createAsset).toHaveBeenCalledWith(
            expect.objectContaining({
                ecpayConfigId: 1,
                merchantId: 'SHOP_A',
                provider: 'supabase',
                storageKey: 'm1/uuid.png',
                originalName: '立繪.png',
            }),
            { transaction: 'TX' }
        );
        // 不對外回傳內部欄位
        expect(asset).toEqual({
            id: '10',
            url: 'https://cdn/m1/uuid.png',
            mime: 'image/png',
            sizeBytes: 16,
            originalName: '立繪.png',
            createdAt: new Date('2026-11-29T00:00:00Z'),
        });
    });

    test('同店重複上傳同一張圖：回傳既有紀錄，不再打圖床', async () => {
        store.findActiveAssetBySha.mockResolvedValue({
            id: 5,
            url: 'https://cdn/old.png',
            mime: 'image/png',
            sizeBytes: 16,
        });
        const { asset, deduped } = await service.uploadMerchantAsset({
            merchantId: 'SHOP_A',
            buffer: IMAGE,
        });
        expect(deduped).toBe(true);
        expect(asset.id).toBe('5');
        expect(imageHost.uploadImage).not.toHaveBeenCalled();
        expect(store.findActiveAssetBySha).toHaveBeenCalledWith(
            1,
            expect.any(String)
        );
    });

    test('張數或容量超過配額時拒絕', async () => {
        store.getActiveAssetUsage.mockResolvedValue({
            count: MERCHANT_ASSET_LIMIT.MAX_ASSETS_PER_MERCHANT,
            bytes: 0,
        });
        await expect(
            service.uploadMerchantAsset({ merchantId: 'SHOP_A', buffer: IMAGE })
        ).rejects.toMatchObject({
            code: ENUM_MERCHANT_ASSET_ERROR.QUOTA_EXCEEDED,
        });

        store.getActiveAssetUsage.mockResolvedValue({
            count: 0,
            bytes: MERCHANT_ASSET_LIMIT.MAX_BYTES_PER_MERCHANT - 1,
        });
        await expect(
            service.uploadMerchantAsset({ merchantId: 'SHOP_A', buffer: IMAGE })
        ).rejects.toMatchObject({
            code: ENUM_MERCHANT_ASSET_ERROR.QUOTA_EXCEEDED,
        });
        expect(imageHost.uploadImage).not.toHaveBeenCalled();
    });

    test('寫入資料庫失敗時，回收已上傳到圖床的檔案', async () => {
        store.createAsset.mockRejectedValue(new Error('db down'));
        await expect(
            service.uploadMerchantAsset({ merchantId: 'SHOP_A', buffer: IMAGE })
        ).rejects.toThrow('db down');
        expect(imageHost.deleteImage).toHaveBeenCalledWith(
            expect.objectContaining({
                provider: 'supabase',
                storageKey: 'm1/uuid.png',
            })
        );
    });

    test('同時上傳撞到唯一索引：回收檔案並回傳先寫入的那筆', async () => {
        const err = Object.assign(new Error('dup'), {
            name: 'SequelizeUniqueConstraintError',
        });
        store.createAsset.mockRejectedValue(err);
        store.findActiveAssetBySha
            .mockResolvedValueOnce(null) // 鎖外粗檢
            .mockResolvedValueOnce(null) // 鎖內重檢
            .mockResolvedValueOnce({
                id: 7,
                url: 'https://cdn/w.png',
                mime: 'image/png',
                sizeBytes: 1,
            });
        const { asset, deduped } = await service.uploadMerchantAsset({
            merchantId: 'SHOP_A',
            buffer: IMAGE,
        });
        expect(deduped).toBe(true);
        expect(asset.id).toBe('7');
        expect(imageHost.deleteImage).toHaveBeenCalled();
    });

    test('商店不存在', async () => {
        await expect(
            service.uploadMerchantAsset({ merchantId: 'NOPE', buffer: IMAGE })
        ).rejects.toMatchObject({
            code: ENUM_MERCHANT_ASSET_ERROR.MERCHANT_NOT_FOUND,
        });
    });

    test('寫入在鎖內進行，鎖內查詢都帶同一個 transaction', async () => {
        await service.uploadMerchantAsset({
            merchantId: 'SHOP_A',
            buffer: IMAGE,
        });
        expect(store.withAssetWriteLock).toHaveBeenCalledTimes(1);
        expect(store.createAsset).toHaveBeenCalledWith(expect.any(Object), {
            transaction: 'TX',
        });
        expect(store.getActiveAssetUsage).toHaveBeenCalledWith(1, {
            transaction: 'TX',
        });
        expect(store.getTotalActiveBytes).toHaveBeenCalledWith({
            transaction: 'TX',
        });
    });

    test('全站空間已滿：直接拒絕，不上傳圖床', async () => {
        store.getTotalActiveBytes.mockResolvedValue(
            MERCHANT_ASSET_LIMIT.DEFAULT_MAX_TOTAL_BYTES
        );
        await expect(
            service.uploadMerchantAsset({ merchantId: 'SHOP_A', buffer: IMAGE })
        ).rejects.toMatchObject({
            code: ENUM_MERCHANT_ASSET_ERROR.STORAGE_FULL,
        });
        expect(imageHost.uploadImage).not.toHaveBeenCalled();
    });

    test('全站上限可用 ASSET_TOTAL_MAX_MB 調整', async () => {
        process.env.ASSET_TOTAL_MAX_MB = '1';
        store.getTotalActiveBytes.mockResolvedValue(1024 * 1024 - 1);
        await expect(
            service.uploadMerchantAsset({ merchantId: 'SHOP_A', buffer: IMAGE })
        ).rejects.toMatchObject({
            code: ENUM_MERCHANT_ASSET_ERROR.STORAGE_FULL,
        });

        process.env.ASSET_TOTAL_MAX_MB = 'abc'; // 無效值退回預設
        await expect(
            service.uploadMerchantAsset({ merchantId: 'SHOP_A', buffer: IMAGE })
        ).resolves.toMatchObject({ deduped: false });
    });

    test('粗檢通過但鎖內重檢超過配額：拒絕並回收已上傳的檔案', async () => {
        store.getActiveAssetUsage
            .mockResolvedValueOnce({ count: 0, bytes: 0 }) // 鎖外
            .mockResolvedValueOnce({
                count: MERCHANT_ASSET_LIMIT.MAX_ASSETS_PER_MERCHANT,
                bytes: 0,
            }); // 鎖內：其他請求已先寫滿
        await expect(
            service.uploadMerchantAsset({ merchantId: 'SHOP_A', buffer: IMAGE })
        ).rejects.toMatchObject({
            code: ENUM_MERCHANT_ASSET_ERROR.QUOTA_EXCEEDED,
        });
        expect(store.createAsset).not.toHaveBeenCalled();
        expect(imageHost.deleteImage).toHaveBeenCalledWith(
            expect.objectContaining({ storageKey: 'm1/uuid.png' })
        );
    });

    test('等鎖期間同一張圖已被寫入：回傳該筆並回收這次上傳的檔案', async () => {
        store.findActiveAssetBySha
            .mockResolvedValueOnce(null)
            .mockResolvedValueOnce({
                id: 8,
                url: 'https://cdn/first.png',
                mime: 'image/png',
                sizeBytes: 16,
            });
        const { asset, deduped } = await service.uploadMerchantAsset({
            merchantId: 'SHOP_A',
            buffer: IMAGE,
        });
        expect(deduped).toBe(true);
        expect(asset.id).toBe('8');
        expect(store.createAsset).not.toHaveBeenCalled();
        expect(imageHost.deleteImage).toHaveBeenCalled();
    });

    test('併發：只剩 1 個名額時同時送 5 個請求，只有 1 個成功', async () => {
        // 模擬資料庫：用量來自實際寫入的列；寫入鎖用 promise 串成互斥
        const rows = [];
        const max = MERCHANT_ASSET_LIMIT.MAX_ASSETS_PER_MERCHANT;
        const usage = async () => ({ count: max - 1 + rows.length, bytes: 0 });
        store.getActiveAssetUsage.mockImplementation(usage);
        store.getTotalActiveBytes.mockResolvedValue(0);
        let chain = Promise.resolve();
        store.withAssetWriteLock.mockImplementation(fn => {
            const run = chain.then(() => fn('TX'));
            chain = run.catch(() => {});
            return run;
        });
        store.createAsset.mockImplementation(async row => {
            const created = {
                id: rows.length + 100,
                created_at: new Date(),
                ...row,
            };
            rows.push(created);
            return created;
        });
        let n = 0;
        imageHost.uploadImage.mockImplementation(async () => {
            n += 1;
            await new Promise(r => setTimeout(r, 5)); // 讓 5 個請求都先通過鎖外粗檢
            return {
                provider: 'supabase',
                storageKey: `m1/${n}.png`,
                url: `https://cdn/m1/${n}.png`,
                mime: 'image/png',
                sizeBytes: 16,
            };
        });

        const results = await Promise.allSettled(
            [1, 2, 3, 4, 5].map(i =>
                service.uploadMerchantAsset({
                    merchantId: 'SHOP_A',
                    buffer: Buffer.from(`image-${i}`),
                })
            )
        );

        const ok = results.filter(r => r.status === 'fulfilled');
        const rejected = results.filter(r => r.status === 'rejected');
        expect(ok).toHaveLength(1);
        expect(rows).toHaveLength(1);
        expect(rejected).toHaveLength(4);
        for (const r of rejected) {
            expect(r.reason.code).toBe(
                ENUM_MERCHANT_ASSET_ERROR.QUOTA_EXCEEDED
            );
        }
        // 被拒的 4 個請求，已上傳的檔案都被回收
        expect(imageHost.deleteImage).toHaveBeenCalledTimes(4);
    });
});

describe('deleteMerchantAsset', () => {
    test('只能刪自己商店的圖：查詢一律帶自己的 config id', async () => {
        // asset 99 屬於 SHOP_A；SHOP_B 來刪
        store.findActiveAssetById.mockImplementation(async (configId, id) =>
            configId === 1 && id === '99'
                ? { id: 99, provider: 'supabase', storageKey: 'm1/x.png' }
                : null
        );

        await expect(
            service.deleteMerchantAsset({ merchantId: 'SHOP_B', assetId: '99' })
        ).rejects.toMatchObject({
            code: ENUM_MERCHANT_ASSET_ERROR.ASSET_NOT_FOUND,
        });
        expect(store.markAssetDeleted).not.toHaveBeenCalled();
        expect(imageHost.deleteImage).not.toHaveBeenCalled();
    });

    test('刪除自己的圖：軟刪除並移除圖床檔案', async () => {
        store.findActiveAssetById.mockResolvedValue({
            id: 99,
            provider: 'supabase',
            storageKey: 'm1/x.png',
        });
        store.markAssetDeleted.mockResolvedValue(true);

        await expect(
            service.deleteMerchantAsset({ merchantId: 'SHOP_A', assetId: '99' })
        ).resolves.toEqual({ id: '99' });
        expect(store.markAssetDeleted).toHaveBeenCalledWith(1, '99');
        expect(imageHost.deleteImage).toHaveBeenCalledWith({
            provider: 'supabase',
            storageKey: 'm1/x.png',
        });
    });

    test('圖床刪除失敗不影響結果', async () => {
        store.findActiveAssetById.mockResolvedValue({
            id: 99,
            provider: 'supabase',
            storageKey: 'k',
        });
        store.markAssetDeleted.mockResolvedValue(true);
        imageHost.deleteImage.mockRejectedValue(new Error('network'));
        await expect(
            service.deleteMerchantAsset({ merchantId: 'SHOP_A', assetId: '99' })
        ).resolves.toEqual({ id: '99' });
    });

    test('非數字 id 直接 404，不查資料庫', async () => {
        await expect(
            service.deleteMerchantAsset({
                merchantId: 'SHOP_A',
                assetId: '1 OR 1=1',
            })
        ).rejects.toMatchObject({
            code: ENUM_MERCHANT_ASSET_ERROR.ASSET_NOT_FOUND,
        });
        expect(store.findActiveAssetById).not.toHaveBeenCalled();
    });
});

describe('listMerchantAssets', () => {
    test('分頁參數有上下限，且只查自己的商店', async () => {
        store.listActiveAssets.mockResolvedValue([]);
        store.getActiveAssetUsage.mockResolvedValue({ count: 3, bytes: 100 });

        const result = await service.listMerchantAssets({
            merchantId: 'SHOP_B',
            limit: '9999',
            offset: '-5',
        });
        expect(store.listActiveAssets).toHaveBeenCalledWith(2, {
            limit: 100,
            offset: 0,
        });
        expect(result.usage).toEqual({
            count: 3,
            bytes: 100,
            maxCount: MERCHANT_ASSET_LIMIT.MAX_ASSETS_PER_MERCHANT,
            maxBytes: MERCHANT_ASSET_LIMIT.MAX_BYTES_PER_MERCHANT,
        });
    });
});
