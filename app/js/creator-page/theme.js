/**
 * 個人頁主題：4 種預設（後台下拉選單顯示為「預設1」～「預設4」）。
 *
 * 預設 = 起始值：決定字型、圓角、邊框等造型（寫在 creator-page.css 的
 * [data-preset] 規則），以及預設的主題色與背景色。實況主可再自訂主題色、
 * 背景色、背景圖與卡片不透明度。
 *
 * 卡片、文字、線條顏色不開放自訂：依背景亮度自動選用該預設的配色，
 * 背景亮暗與預設不同時改用通用的淺色／深色配色，確保看得清楚。
 */
import { getReadableTextColor, isDarkColor, toCssUrl } from './theme-colors.js';

const GOOGLE_FONTS_BASE = 'https://fonts.googleapis.com/css2?display=swap';

/** 背景亮暗和預設不同時使用的通用配色 */
const FALLBACK_PALETTES = {
    light: {
        text: '#222222',
        mutedText: '#555555',
        surfaceRgb: '255, 255, 255',
        tint: 'rgba(0, 0, 0, 0.045)',
        line: 'rgba(0, 0, 0, 0.14)',
        pattern: 'rgba(0, 0, 0, 0.07)',
    },
    dark: {
        text: '#f2f2f5',
        mutedText: '#b5b5c0',
        surfaceRgb: '28, 28, 34',
        tint: 'rgba(255, 255, 255, 0.06)',
        line: 'rgba(255, 255, 255, 0.16)',
        pattern: 'rgba(255, 255, 255, 0.07)',
    },
};

export const THEME_PRESETS = [
    {
        id: 'soft',
        label: '預設1',
        description: '柔和：圓體字、圓角卡片、點點底紋',
        defaultAccentColor: '#e879a8',
        defaultBackgroundColor: '#f7eef2',
        fontFamilies: [
            'Huninn',
            'Noto+Sans+TC:wght@400;500;700',
            'Nunito:wght@600;800',
        ],
        palette: {
            text: '#3a2a33',
            mutedText: '#6e5462',
            surfaceRgb: '255, 255, 255',
            tint: '#fbf3f7',
            line: 'rgba(58, 42, 51, 0.12)',
            pattern: 'rgba(150, 80, 115, 0.16)',
        },
    },
    {
        id: 'night',
        label: '預設2',
        description: '深色：細框卡片、等寬數字',
        defaultAccentColor: '#9d8cff',
        defaultBackgroundColor: '#13111a',
        fontFamilies: [
            'Noto+Sans+TC:wght@400;500;700;900',
            'Space+Grotesk:wght@500;700',
            'JetBrains+Mono:wght@500',
        ],
        palette: {
            text: '#eeeaf6',
            mutedText: '#a7a0b8',
            surfaceRgb: '30, 27, 39',
            tint: '#2b2638',
            line: '#2e2a3a',
            pattern: 'transparent',
        },
    },
    {
        id: 'paper',
        label: '預設3',
        description: '紙質：明體標題、虛線分隔',
        defaultAccentColor: '#b4492f',
        defaultBackgroundColor: '#f3ede2',
        fontFamilies: [
            'Noto+Serif+TC:wght@500;700;900',
            'Noto+Sans+TC:wght@400;500',
        ],
        palette: {
            text: '#2a2420',
            mutedText: '#6b6157',
            surfaceRgb: '251, 248, 242',
            tint: '#e6dac6',
            line: '#cfc3b0',
            pattern: 'transparent',
        },
    },
    {
        id: 'pop',
        label: '預設4',
        description: '高彩度：黑色粗框、錯位陰影',
        defaultAccentColor: '#ff6fae',
        defaultBackgroundColor: '#ffe45c',
        fontFamilies: [
            'Noto+Sans+TC:wght@500;700;900',
            'Bricolage+Grotesque:wght@700;800',
        ],
        palette: {
            text: '#111111',
            mutedText: '#333333',
            surfaceRgb: '255, 255, 255',
            tint: '#fff3b0',
            line: '#111111',
            pattern: 'transparent',
        },
    },
];

const PRESET_BY_ID = new Map(THEME_PRESETS.map(preset => [preset.id, preset]));

export function getThemePreset(presetId) {
    return PRESET_BY_ID.get(presetId) || THEME_PRESETS[0];
}

/**
 * 算出主題要套用的 CSS 變數。
 * @param {{ preset?: string, accentColor?: string, backgroundColor?: string|null,
 *           backgroundUrl?: string|null, cardOpacity?: number }} theme
 */
export function buildThemeVariables(theme = {}) {
    const preset = getThemePreset(theme.preset);
    const accentColor = theme.accentColor || preset.defaultAccentColor;
    const backgroundColor =
        theme.backgroundColor || preset.defaultBackgroundColor;

    const presetIsDark = isDarkColor(preset.defaultBackgroundColor);
    const backgroundIsDark = isDarkColor(backgroundColor);
    const palette =
        presetIsDark === backgroundIsDark
            ? preset.palette
            : FALLBACK_PALETTES[backgroundIsDark ? 'dark' : 'light'];

    const cardOpacity = Number.isFinite(Number(theme.cardOpacity))
        ? Math.min(Math.max(Number(theme.cardOpacity), 0.5), 1)
        : 0.85;

    return {
        presetId: preset.id,
        isDark: backgroundIsDark,
        variables: {
            '--cp-accent': accentColor,
            '--cp-on-accent': getReadableTextColor(accentColor),
            '--cp-background': backgroundColor,
            '--cp-background-image': toCssUrl(theme.backgroundUrl) || 'none',
            '--cp-text': palette.text,
            '--cp-muted-text': palette.mutedText,
            '--cp-surface': `rgba(${palette.surfaceRgb}, ${cardOpacity})`,
            '--cp-surface-solid': `rgb(${palette.surfaceRgb})`,
            '--cp-tint': palette.tint,
            '--cp-line': palette.line,
            '--cp-pattern': palette.pattern,
        },
    };
}

/**
 * 把主題套到根元素：用 CSSOM（style.setProperty）設定，
 * 公開頁的 CSP 不允許 HTML 內嵌 style 屬性，但允許 CSSOM。
 * @param {HTMLElement} rootElement
 */
export function applyTheme(rootElement, theme) {
    const { presetId, isDark, variables } = buildThemeVariables(theme);
    rootElement.dataset.preset = presetId;
    rootElement.dataset.scheme = isDark ? 'dark' : 'light';
    for (const [name, value] of Object.entries(variables)) {
        rootElement.style.setProperty(name, value);
    }
    return presetId;
}

/** 載入該預設需要的 Google Fonts（每個預設只載一次） */
export function loadPresetFonts(presetId) {
    const preset = getThemePreset(presetId);
    const linkId = `cp-fonts-${preset.id}`;
    if (document.getElementById(linkId)) {
        return;
    }
    const familyParams = preset.fontFamilies
        .map(family => `&family=${family}`)
        .join('');
    const fontLink = document.createElement('link');
    fontLink.id = linkId;
    fontLink.rel = 'stylesheet';
    fontLink.href = GOOGLE_FONTS_BASE + familyParams;
    document.head.append(fontLink);
}
