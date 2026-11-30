/**
 * 個人頁前端的配色計算：自動選文字顏色、深淺判斷、安全的 CSS url()。
 */
const {
    parseHexColor,
    getContrastRatio,
    getReadableTextColor,
    isDarkColor,
    toCssUrl,
    LIGHT_TEXT_COLOR,
    DARK_TEXT_COLOR,
} = require('../../app/js/creator-page/theme-colors');

describe('parseHexColor', () => {
    test('解析 #RRGGBB，大小寫皆可', () => {
        expect(parseHexColor('#FF6FAE')).toEqual({
            red: 255,
            green: 111,
            blue: 174,
        });
        expect(parseHexColor('#000000')).toEqual({ red: 0, green: 0, blue: 0 });
    });

    test.each(['', 'red', '#fff', '#12345g', null, undefined])(
        '無效格式回 null：%s',
        input => {
            expect(parseHexColor(input)).toBeNull();
        }
    );
});

describe('getReadableTextColor：主題色、背景色上的文字顏色', () => {
    test.each([
        ['#ffffff', DARK_TEXT_COLOR],
        ['#000000', LIGHT_TEXT_COLOR],
        ['#ffe45c', DARK_TEXT_COLOR], // 預設4 的亮黃底
        ['#13111a', LIGHT_TEXT_COLOR], // 預設2 的深色底
        ['#e879a8', DARK_TEXT_COLOR], // 預設1 的粉色按鈕：白字對比不足
        ['#b4492f', LIGHT_TEXT_COLOR], // 預設3 的磚紅按鈕
    ])('%s → %s', (background, expected) => {
        expect(getReadableTextColor(background)).toBe(expected);
    });

    test('選出來的文字顏色對比至少 4.5:1（WCAG AA）', () => {
        const samples = [
            '#e879a8',
            '#9d8cff',
            '#b4492f',
            '#ff6fae',
            '#5fb8a8',
            '#777777',
            '#3d5a80',
        ];
        for (const background of samples) {
            const textColor = getReadableTextColor(background);
            expect(
                getContrastRatio(background, textColor)
            ).toBeGreaterThanOrEqual(4.5);
        }
    });

    test('任何顏色（256 階灰色＋色相網格）選出的文字對比都至少 4.5:1', () => {
        const toHex = channel => channel.toString(16).padStart(2, '0');
        const colors = [];
        for (let gray = 0; gray <= 255; gray++) {
            colors.push(`#${toHex(gray)}${toHex(gray)}${toHex(gray)}`);
        }
        for (let red = 0; red <= 255; red += 17) {
            for (let green = 0; green <= 255; green += 17) {
                for (let blue = 0; blue <= 255; blue += 17) {
                    colors.push(`#${toHex(red)}${toHex(green)}${toHex(blue)}`);
                }
            }
        }
        const failing = colors.filter(
            background =>
                getContrastRatio(background, getReadableTextColor(background)) <
                4.5
        );
        expect(failing).toEqual([]);
    });

    test('無效顏色時退回深色文字，不會出錯', () => {
        expect(getReadableTextColor('not-a-color')).toBe(DARK_TEXT_COLOR);
    });
});

describe('isDarkColor', () => {
    test('判斷背景深淺', () => {
        expect(isDarkColor('#13111a')).toBe(true);
        expect(isDarkColor('#f7eef2')).toBe(false);
        expect(isDarkColor('#ece6fa')).toBe(false);
    });
});

describe('toCssUrl：背景圖網址放進 CSS', () => {
    test('https 網址包成 url("...")', () => {
        expect(
            toCssUrl(
                'https://proj.supabase.co/storage/v1/object/public/a/m1/x.png'
            )
        ).toBe(
            'url("https://proj.supabase.co/storage/v1/object/public/a/m1/x.png")'
        );
    });

    test('會跳出字串的字元被編碼，無法注入 CSS', () => {
        const css = toCssUrl(
            'https://a.tw/x.png?a=1"),url(javascript:alert(1)'
        );
        expect(css.startsWith('url("https://a.tw/x.png')).toBe(true);
        expect(css.slice(5, -2)).not.toMatch(/["'()\\\s]/);
    });

    test.each([
        'javascript:alert(1)',
        'data:image/png;base64,AAAA',
        'http://a.tw/x.png',
        '',
        null,
    ])('非 https 一律拒絕：%s', input => {
        expect(toCssUrl(input)).toBeNull();
    });
});
