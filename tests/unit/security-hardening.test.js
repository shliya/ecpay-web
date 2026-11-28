const { safeEqualString } = require('../../server/lib/safe-equal');
const {
    verifyMerchantKeyOwnership,
} = require('../../server/lib/merchant-ownership');
const { isTestMerchantId } = require('../../server/lib/test-merchants');

describe('safeEqualString', () => {
    test('相同字串為 true', () => {
        expect(safeEqualString('abc', 'abc')).toBe(true);
    });
    test('不同字串為 false', () => {
        expect(safeEqualString('abc', 'abd')).toBe(false);
        expect(safeEqualString('abc', 'ab')).toBe(false);
        expect(safeEqualString('', '')).toBe(false);
    });
});

describe('verifyMerchantKeyOwnership', () => {
    test('綠界 hashKey 相符', () => {
        expect(
            verifyMerchantKeyOwnership(
                { hashKey: 'ecpay-key', payuniHashKey: null },
                { hashKey: 'ecpay-key' }
            )
        ).toBe(true);
    });

    test('錯誤 hashKey', () => {
        expect(
            verifyMerchantKeyOwnership(
                { hashKey: 'ecpay-key' },
                { hashKey: 'wrong' }
            )
        ).toBe(false);
    });

    test('PayUni hashKey 相符', () => {
        expect(
            verifyMerchantKeyOwnership(
                { hashKey: null, payuniHashKey: 'payuni-key' },
                { payuniHashKey: 'payuni-key' }
            )
        ).toBe(true);
    });
});

describe('test-merchants bypass', () => {
    const originalEnv = { ...process.env };

    afterEach(() => {
        process.env.NODE_ENV = originalEnv.NODE_ENV;
        if (originalEnv.ALLOW_TEST_MERCHANT_TOTP_BYPASS === undefined) {
            delete process.env.ALLOW_TEST_MERCHANT_TOTP_BYPASS;
        } else {
            process.env.ALLOW_TEST_MERCHANT_TOTP_BYPASS =
                originalEnv.ALLOW_TEST_MERCHANT_TOTP_BYPASS;
        }
        jest.resetModules();
    });

    test('production 預設關閉 bypass', () => {
        jest.resetModules();
        process.env.NODE_ENV = 'production';
        delete process.env.ALLOW_TEST_MERCHANT_TOTP_BYPASS;
        const mod = require('../../server/lib/test-merchants');
        expect(mod.isTestMerchantBypassEnabled()).toBe(false);
        expect(mod.isTestMerchantId('3002599')).toBe(false);
    });

    test('非 production 可 bypass', () => {
        jest.resetModules();
        process.env.NODE_ENV = 'local';
        delete process.env.ALLOW_TEST_MERCHANT_TOTP_BYPASS;
        const mod = require('../../server/lib/test-merchants');
        expect(mod.isTestMerchantId('3002599')).toBe(true);
    });
});
