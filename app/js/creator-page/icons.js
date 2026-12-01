/**
 * 個人頁用的線條圖示。用 createElementNS 建立，不經過 innerHTML。
 * 社群圖示是通用的線條造型，不使用各平台的官方商標。
 */

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';

/** 每個圖示由幾個 SVG 元素組成：[標籤, 屬性] */
const ICON_SHAPES = {
    heart: [
        [
            'path',
            {
                d: 'M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1.1L12 21l7.8-7.5 1-1.1a5.5 5.5 0 0 0 0-7.8z',
            },
        ],
    ],
    youtube: [
        ['rect', { x: 2, y: 5, width: 20, height: 14, rx: 4 }],
        ['path', { d: 'M10 9l5 3-5 3z' }],
    ],
    twitch: [
        ['path', { d: 'M4 3h16v11l-4 4h-4l-3 3v-3H4z' }],
        ['path', { d: 'M11 8v4M15 8v4' }],
    ],
    x: [['path', { d: 'M4 4l16 16M20 4L4 20' }]],
    discord: [
        [
            'path',
            { d: 'M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z' },
        ],
    ],
    instagram: [
        ['rect', { x: 3, y: 3, width: 18, height: 18, rx: 5 }],
        ['circle', { cx: 12, cy: 12, r: 4 }],
        ['circle', { cx: 17.5, cy: 6.5, r: 0.6 }],
    ],
    tiktok: [
        [
            'path',
            { d: 'M14 3v11.5a3.5 3.5 0 1 1-3.5-3.5M14 3c.5 2.5 2.5 4.5 5 4.5' },
        ],
    ],
    facebook: [
        [
            'path',
            {
                d: 'M15 3h-2a4 4 0 0 0-4 4v3H7v4h2v7h4v-7h2.5l.5-4h-3V7a1 1 0 0 1 1-1h2z',
            },
        ],
    ],
    threads: [
        ['circle', { cx: 12, cy: 12, r: 3.5 }],
        [
            'path',
            { d: 'M15.5 12v1.5a2.5 2.5 0 0 0 5 0V12a8.5 8.5 0 1 0-3.3 6.7' },
        ],
    ],
    website: [
        ['circle', { cx: 12, cy: 12, r: 9 }],
        ['path', { d: 'M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18' }],
    ],
    play: [
        ['path', { d: 'M8 5v14l11-7z', fill: 'currentColor', stroke: 'none' }],
    ],
    arrowRight: [['path', { d: 'M9 6l6 6-6 6' }]],
    chevronLeft: [['path', { d: 'M15 6l-6 6 6 6' }]],
    chevronRight: [['path', { d: 'M9 6l6 6-6 6' }]],
};

/**
 * @param {keyof typeof ICON_SHAPES} iconName
 * @param {{ size?: number, label?: string }} [options]
 *   label 有值時圖示會被讀屏念出；沒有則視為裝飾（aria-hidden）
 * @returns {SVGSVGElement}
 */
export function createIcon(iconName, { size = 22, label } = {}) {
    const svg = document.createElementNS(SVG_NAMESPACE, 'svg');
    svg.setAttribute('width', String(size));
    svg.setAttribute('height', String(size));
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    if (label) {
        svg.setAttribute('role', 'img');
        svg.setAttribute('aria-label', label);
    } else {
        svg.setAttribute('aria-hidden', 'true');
    }
    for (const [tagName, attributes] of ICON_SHAPES[iconName] || []) {
        const shape = document.createElementNS(SVG_NAMESPACE, tagName);
        for (const [name, value] of Object.entries(attributes)) {
            shape.setAttribute(name, String(value));
        }
        svg.append(shape);
    }
    return svg;
}
