/**
 * 個人頁內容驗證與正規化。
 *
 * 原則：白名單。每種區塊只留下定義過的欄位，其餘一律丟掉；未知的區塊類型直接拒絕。
 * 回傳的 content 可以直接存進資料庫；assetIds / pageKeys 交給 service
 * 確認都屬於同一間店（本模組不碰資料庫）。
 *
 * 這裡不產生任何 HTML。公開頁一律以 textContent 顯示，網址也只收 http(s)。
 */
const crypto = require('crypto');
const {
    ENUM_CREATOR_PAGE_ERROR: CREATOR_PAGE_ERROR,
    ENUM_CREATOR_BLOCK_TYPE: BLOCK_TYPE,
    ENUM_SOCIAL_PLATFORM: SOCIAL_PLATFORM,
    ENUM_CREATOR_THEME_PRESET: THEME_PRESET,
    CREATOR_PAGE_LIMIT: LIMIT,
} = require('../enum');
const { CreatorPageError } = require('./errors');

const SUPPORTED_BLOCK_TYPES = new Set(Object.values(BLOCK_TYPE));
const SUPPORTED_SOCIAL_PLATFORMS = new Set(Object.values(SOCIAL_PLATFORM));
const SUPPORTED_THEME_PRESETS = new Set(Object.values(THEME_PRESET));
const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

/** 錯誤訊息中顯示的區塊名稱 */
const BLOCK_TYPE_LABELS = {
    [BLOCK_TYPE.DONATE]: '斗內按鈕',
    [BLOCK_TYPE.LINK]: '連結',
    [BLOCK_TYPE.SOCIAL]: '社群圖示',
    [BLOCK_TYPE.YOUTUBE]: 'YouTube 影片',
    [BLOCK_TYPE.TWITCH]: 'Twitch 頻道',
    [BLOCK_TYPE.IMAGE]: '圖片',
    [BLOCK_TYPE.GALLERY]: '圖片輪播',
    [BLOCK_TYPE.SCHEDULE]: '週表',
    [BLOCK_TYPE.EVENTS]: '近期活動',
    [BLOCK_TYPE.TEXT]: '文字',
    [BLOCK_TYPE.DIVIDER]: '分隔線',
    [BLOCK_TYPE.CROWDFUNDING]: '大型募資',
};

const DEFAULT_THEME = {
    preset: THEME_PRESET.SOFT,
    accentColor: '#e879a8',
    // null = 沿用主題風格的預設底色；卡片與文字顏色由前端依背景亮度自動選深／淺
    backgroundColor: null,
    backgroundAssetId: null,
    cardOpacity: 0.85,
};
const DEFAULT_DONATE_LABEL = '斗內支持';
const MIN_CARD_OPACITY = 0.5;
const MAX_CARD_OPACITY = 1;

/** 單行文字不允許任何控制字元；多行文字保留換行（\n） */
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/g;
const CONTROL_CHARS_EXCEPT_NEWLINE = /[\u0000-\u0009\u000b-\u001f\u007f]/g;
const ASSET_ID_PATTERN = /^\d{1,18}$/;
const BLOCK_ID_PATTERN = /^[A-Za-z0-9_-]{1,24}$/;
const PAGE_KEY_PATTERN = /^[a-z0-9_-]{1,80}$/;
const YOUTUBE_VIDEO_ID_PATTERN = /^[A-Za-z0-9_-]{11}$/;
const TWITCH_CHANNEL_PATTERN = /^[a-z0-9_]{4,25}$/;
const HEX_COLOR_PATTERN = /^#[0-9a-f]{6}$/;
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const YOUTUBE_VIDEO_PATH_PATTERN = /^\/(embed|shorts|live|v)\/([^/]+)/;
const YOUTUBE_HOSTS = new Set([
    'youtube.com',
    'www.youtube.com',
    'm.youtube.com',
    'music.youtube.com',
    'youtu.be',
    'www.youtube-nocookie.com',
    'youtube-nocookie.com',
]);
const TWITCH_HOSTS = new Set(['twitch.tv', 'www.twitch.tv', 'm.twitch.tv']);

// ---------- 共用讀取函式 ----------

function throwInvalid(message) {
    throw new CreatorPageError(CREATOR_PAGE_ERROR.INVALID_CONTENT, message);
}

function isPlainObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** 不是物件就當成空物件，讓後續欄位讀取一律走預設值或驗證失敗 */
function asObject(value) {
    return isPlainObject(value) ? value : {};
}

/**
 * 讀取文字欄位：去頭尾空白、移除控制字元、檢查長度。
 * @param {unknown} value
 * @param {string} fieldLabel 錯誤訊息用的欄位名稱
 * @param {{ maxLength: number, required?: boolean, multiline?: boolean }} options
 */
function readText(
    value,
    fieldLabel,
    { maxLength, required = false, multiline = false }
) {
    let text = (value == null ? '' : String(value))
        .replace(/\r\n?/g, '\n')
        .replace(multiline ? CONTROL_CHARS_EXCEPT_NEWLINE : CONTROL_CHARS, '')
        .trim();
    if (multiline) {
        text = text.replace(/\n{3,}/g, '\n\n'); // 避免灌大量空行
    }
    if (required && !text) {
        throwInvalid(`${fieldLabel}不可空白`);
    }
    if ([...text].length > maxLength) {
        throwInvalid(`${fieldLabel}不可超過 ${maxLength} 字`);
    }
    return text;
}

/** 讀取網址欄位：只收 http(s)、不可帶帳號密碼；回傳正規化後的網址 */
function readUrl(value, fieldLabel, { required = false } = {}) {
    const input = String(value ?? '').trim();
    if (!input) {
        if (required) {
            throwInvalid(`${fieldLabel}不可空白`);
        }
        return '';
    }
    if (input.length > LIMIT.URL_MAX) {
        throwInvalid(`${fieldLabel}過長`);
    }
    let parsedUrl;
    try {
        parsedUrl = new URL(input);
    } catch (_) {
        throwInvalid(`${fieldLabel}格式錯誤，請輸入 https:// 開頭的網址`);
    }
    if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') {
        throwInvalid(`${fieldLabel}只接受 http 或 https 網址`);
    }
    if (parsedUrl.username || parsedUrl.password) {
        throwInvalid(`${fieldLabel}不可包含帳號密碼`);
    }
    return parsedUrl.href;
}

/** 讀取圖庫圖片 id（數字字串）；未填回 null */
function readAssetId(value, fieldLabel, { required = false } = {}) {
    if (value == null || value === '') {
        if (required) {
            throwInvalid(`請選擇${fieldLabel}`);
        }
        return null;
    }
    const assetId = String(value).trim();
    if (!ASSET_ID_PATTERN.test(assetId)) {
        throwInvalid(`${fieldLabel}格式錯誤`);
    }
    return assetId;
}

/** 讀取陣列欄位並檢查數量上限；未填回空陣列 */
function readList(value, fieldLabel, maxItems) {
    if (value == null) {
        return [];
    }
    if (!Array.isArray(value)) {
        throwInvalid(`${fieldLabel}格式錯誤`);
    }
    if (value.length > maxItems) {
        throwInvalid(`${fieldLabel}最多 ${maxItems} 個`);
    }
    return value;
}

/** 讀取 HH:MM 時間；未填回空字串 */
function readOptionalTime(value, fieldLabel) {
    const time = String(value ?? '').trim();
    if (time && !TIME_PATTERN.test(time)) {
        throwInvalid(`${fieldLabel}時間格式需為 HH:MM`);
    }
    return time;
}

/** 讀取 #RRGGBB 顏色（轉小寫）；格式不符回 null，由呼叫端決定預設值 */
function readHexColor(value) {
    const colorInput = String(value ?? '')
        .trim()
        .toLowerCase();
    return HEX_COLOR_PATTERN.test(colorInput) ? colorInput : null;
}

/** YYYY-MM-DD 且是真實存在的日期（排除 2 月 30 日之類） */
function isValidDate(dateText) {
    if (!DATE_PATTERN.test(dateText)) {
        return false;
    }
    const date = new Date(`${dateText}T00:00:00Z`);
    return (
        !Number.isNaN(date.getTime()) &&
        date.toISOString().slice(0, 10) === dateText
    );
}

/** 接受 11 碼影片 ID，或常見的 YouTube 網址格式；無法辨識回 null */
function parseYoutubeVideoId(value) {
    const input = String(value ?? '').trim();
    if (YOUTUBE_VIDEO_ID_PATTERN.test(input)) {
        return input;
    }
    let parsedUrl;
    try {
        parsedUrl = new URL(input);
    } catch (_) {
        return null;
    }
    const hostname = parsedUrl.hostname.toLowerCase();
    if (!YOUTUBE_HOSTS.has(hostname)) {
        return null;
    }
    let videoId = null;
    if (hostname === 'youtu.be') {
        videoId = parsedUrl.pathname.split('/')[1];
    } else if (parsedUrl.searchParams.get('v')) {
        videoId = parsedUrl.searchParams.get('v');
    } else {
        const pathMatch = parsedUrl.pathname.match(YOUTUBE_VIDEO_PATH_PATTERN);
        videoId = pathMatch ? pathMatch[2] : null;
    }
    return videoId && YOUTUBE_VIDEO_ID_PATTERN.test(videoId) ? videoId : null;
}

/** 接受 Twitch 帳號，或 twitch.tv/帳號 網址；無法辨識回 null */
function parseTwitchChannel(value) {
    let channelInput = String(value ?? '').trim();
    try {
        const parsedUrl = new URL(channelInput);
        if (!TWITCH_HOSTS.has(parsedUrl.hostname.toLowerCase())) {
            return null;
        }
        channelInput = parsedUrl.pathname.split('/')[1] || '';
    } catch (_) {
        // 不是網址，當作帳號
    }
    const channel = channelInput.replace(/^@/, '').toLowerCase();
    return TWITCH_CHANNEL_PATTERN.test(channel) ? channel : null;
}

// ---------- 各區塊 ----------

/**
 * 依區塊類型驗證 data，只回傳該類型定義過的欄位。
 * 引用到的圖片與募資頁記到 references，交給 service 確認擁有者。
 *
 * @param {string} blockType
 * @param {unknown} blockDataInput 前端送來的 data
 * @param {{ assetIds: Set<string>, pageKeys: Set<string> }} references
 * @param {string} blockLabel 錯誤訊息前綴，例如「第 3 個區塊（連結）的」
 */
function normalizeBlockData(blockType, blockDataInput, references, blockLabel) {
    const blockData = asObject(blockDataInput);

    switch (blockType) {
        case BLOCK_TYPE.DONATE:
            // 只存按鈕文字；斗內網址由 server 依商店產生，不接受前端傳入
            return {
                label:
                    readText(blockData.label, `${blockLabel}按鈕文字`, {
                        maxLength: LIMIT.DONATE_LABEL_MAX,
                    }) || DEFAULT_DONATE_LABEL,
            };

        case BLOCK_TYPE.LINK: {
            const iconAssetId = readAssetId(
                blockData.iconAssetId,
                `${blockLabel}圖示`
            );
            if (iconAssetId) {
                references.assetIds.add(iconAssetId);
            }
            return {
                title: readText(blockData.title, `${blockLabel}標題`, {
                    maxLength: LIMIT.LINK_TITLE_MAX,
                    required: true,
                }),
                url: readUrl(blockData.url, `${blockLabel}網址`, {
                    required: true,
                }),
                iconAssetId,
            };
        }

        case BLOCK_TYPE.SOCIAL: {
            const socialItems = readList(
                blockData.items,
                `${blockLabel}項目`,
                LIMIT.SOCIAL_ITEMS_MAX
            ).map((itemInput, index) => {
                const item = asObject(itemInput);
                const itemLabel = `${blockLabel}第 ${index + 1} 個`;
                const platform = String(item.platform ?? '').trim();
                if (!SUPPORTED_SOCIAL_PLATFORMS.has(platform)) {
                    throwInvalid(`${itemLabel}平台不支援`);
                }
                return {
                    platform,
                    url: readUrl(item.url, `${itemLabel}網址`, {
                        required: true,
                    }),
                };
            });
            if (socialItems.length === 0) {
                throwInvalid(`${blockLabel}至少需要一個項目`);
            }
            return { items: socialItems };
        }

        case BLOCK_TYPE.YOUTUBE: {
            // 編輯器可貼完整網址（url）或影片 ID（videoId），只存解析後的 ID
            const videoId = parseYoutubeVideoId(
                blockData.videoId ?? blockData.url
            );
            if (!videoId) {
                throwInvalid(`${blockLabel}請輸入有效的 YouTube 影片網址`);
            }
            return {
                videoId,
                title: readText(blockData.title, `${blockLabel}標題`, {
                    maxLength: LIMIT.LINK_TITLE_MAX,
                }),
            };
        }

        case BLOCK_TYPE.TWITCH: {
            const channel = parseTwitchChannel(
                blockData.channel ?? blockData.url
            );
            if (!channel) {
                throwInvalid(`${blockLabel}請輸入有效的 Twitch 帳號或網址`);
            }
            return { channel };
        }

        case BLOCK_TYPE.IMAGE: {
            const imageAssetId = readAssetId(
                blockData.assetId,
                `${blockLabel}圖片`,
                { required: true }
            );
            references.assetIds.add(imageAssetId);
            return {
                assetId: imageAssetId,
                alt: readText(blockData.alt, `${blockLabel}說明文字`, {
                    maxLength: LIMIT.IMAGE_ALT_MAX,
                }),
                linkUrl: readUrl(blockData.linkUrl, `${blockLabel}連結`),
            };
        }

        case BLOCK_TYPE.GALLERY: {
            const galleryAssetIds = readList(
                blockData.assetIds,
                `${blockLabel}圖片`,
                LIMIT.GALLERY_ITEMS_MAX
            ).map((assetIdInput, index) =>
                readAssetId(
                    assetIdInput,
                    `${blockLabel}第 ${index + 1} 張圖片`,
                    { required: true }
                )
            );
            if (galleryAssetIds.length === 0) {
                throwInvalid(`${blockLabel}至少需要一張圖片`);
            }
            galleryAssetIds.forEach(assetId =>
                references.assetIds.add(assetId)
            );
            return { assetIds: galleryAssetIds };
        }

        case BLOCK_TYPE.SCHEDULE: {
            // list：逐筆列出；image：直接放一張週表圖
            const mode = blockData.mode === 'image' ? 'image' : 'list';
            const imageAssetId = readAssetId(
                blockData.imageAssetId,
                `${blockLabel}週表圖片`,
                { required: mode === 'image' }
            );
            if (imageAssetId) {
                references.assetIds.add(imageAssetId);
            }
            const scheduleItems = readList(
                blockData.items,
                `${blockLabel}項目`,
                LIMIT.SCHEDULE_ITEMS_MAX
            ).map((itemInput, index) => {
                const item = asObject(itemInput);
                const itemLabel = `${blockLabel}第 ${index + 1} 筆`;
                const day = String(item.day ?? '').trim();
                if (!WEEKDAYS.includes(day)) {
                    throwInvalid(`${itemLabel}星期格式錯誤`);
                }
                return {
                    day,
                    time: readOptionalTime(item.time, itemLabel),
                    title: readText(item.title, `${itemLabel}內容`, {
                        maxLength: LIMIT.SCHEDULE_TITLE_MAX,
                        required: true,
                    }),
                };
            });
            return {
                title: readText(blockData.title, `${blockLabel}標題`, {
                    maxLength: LIMIT.BLOCK_TITLE_MAX,
                }),
                mode,
                items: scheduleItems,
                imageAssetId,
            };
        }

        case BLOCK_TYPE.EVENTS: {
            const eventItems = readList(
                blockData.items,
                `${blockLabel}項目`,
                LIMIT.EVENTS_ITEMS_MAX
            ).map((itemInput, index) => {
                const item = asObject(itemInput);
                const itemLabel = `${blockLabel}第 ${index + 1} 筆`;
                const date = String(item.date ?? '').trim();
                if (!isValidDate(date)) {
                    throwInvalid(`${itemLabel}日期格式需為 YYYY-MM-DD`);
                }
                return {
                    date,
                    time: readOptionalTime(item.time, itemLabel),
                    title: readText(item.title, `${itemLabel}內容`, {
                        maxLength: LIMIT.EVENT_TITLE_MAX,
                        required: true,
                    }),
                };
            });
            return {
                title: readText(blockData.title, `${blockLabel}標題`, {
                    maxLength: LIMIT.BLOCK_TITLE_MAX,
                }),
                items: eventItems,
            };
        }

        case BLOCK_TYPE.TEXT:
            return {
                content: readText(blockData.content, `${blockLabel}內容`, {
                    maxLength: LIMIT.TEXT_MAX,
                    required: true,
                    multiline: true,
                }),
            };

        case BLOCK_TYPE.DIVIDER:
            return {};

        case BLOCK_TYPE.CROWDFUNDING: {
            const pageKey = String(blockData.pageKey ?? '')
                .trim()
                .toLowerCase();
            if (!PAGE_KEY_PATTERN.test(pageKey)) {
                throwInvalid(`${blockLabel}請選擇募資頁`);
            }
            references.pageKeys.add(pageKey);
            return { pageKey };
        }

        default:
            // 呼叫前已用 SUPPORTED_BLOCK_TYPES 擋下，不會走到這裡
            throwInvalid(`${blockLabel}類型不支援`);
    }
    return {};
}

function normalizeProfile(profileInput, references) {
    const profile = asObject(profileInput);
    const avatarAssetId = readAssetId(profile.avatarAssetId, '頭像');
    if (avatarAssetId) {
        references.assetIds.add(avatarAssetId);
    }
    return {
        displayName: readText(profile.displayName, '名稱', {
            maxLength: LIMIT.PROFILE_NAME_MAX,
        }),
        handle: readText(profile.handle, '帳號', {
            maxLength: LIMIT.PROFILE_HANDLE_MAX,
        }),
        bio: readText(profile.bio, '自我介紹', {
            maxLength: LIMIT.PROFILE_BIO_MAX,
            multiline: true,
        }),
        avatarAssetId,
    };
}

/** 主題欄位格式不對時改用預設值，不擋存檔（純外觀，不影響安全） */
function normalizeTheme(themeInput, references) {
    const theme = asObject(themeInput);

    const preset = SUPPORTED_THEME_PRESETS.has(theme.preset)
        ? theme.preset
        : DEFAULT_THEME.preset;

    // 顏色只收 #RRGGBB，避免把任意字串塞進 CSS
    const accentColor =
        readHexColor(theme.accentColor) || DEFAULT_THEME.accentColor;
    const backgroundColor =
        readHexColor(theme.backgroundColor) || DEFAULT_THEME.backgroundColor;

    const backgroundAssetId = readAssetId(theme.backgroundAssetId, '背景圖');
    if (backgroundAssetId) {
        references.assetIds.add(backgroundAssetId);
    }

    const opacityInput = Number(theme.cardOpacity);
    const cardOpacity = Number.isFinite(opacityInput)
        ? Math.round(
              Math.min(
                  Math.max(opacityInput, MIN_CARD_OPACITY),
                  MAX_CARD_OPACITY
              ) * 100
          ) / 100
        : DEFAULT_THEME.cardOpacity;

    return {
        preset,
        accentColor,
        backgroundColor,
        backgroundAssetId,
        cardOpacity,
    };
}

function normalizeBlocks(blocksInput, references) {
    const blockInputs = readList(blocksInput, '區塊', LIMIT.MAX_BLOCKS);
    const usedBlockIds = new Set();

    return blockInputs.map((blockInput, index) => {
        const block = asObject(blockInput);
        const blockType = String(block.type ?? '');
        if (!SUPPORTED_BLOCK_TYPES.has(blockType)) {
            throwInvalid(`第 ${index + 1} 個區塊類型不支援`);
        }
        const blockLabel = `第 ${index + 1} 個區塊（${BLOCK_TYPE_LABELS[blockType]}）的`;

        // id 給前端拖曳排序用；缺少、格式錯誤或重複時由 server 重新產生
        let blockId = String(block.id ?? '');
        if (!BLOCK_ID_PATTERN.test(blockId) || usedBlockIds.has(blockId)) {
            blockId = `b_${crypto.randomBytes(6).toString('base64url')}`;
        }
        usedBlockIds.add(blockId);

        return {
            id: blockId,
            type: blockType,
            visible: block.visible !== false,
            data: normalizeBlockData(
                blockType,
                block.data,
                references,
                blockLabel
            ),
        };
    });
}

/**
 * @param {unknown} contentInput 前端送來的頁面內容
 * @returns {{ content: object, assetIds: string[], pageKeys: string[] }}
 */
function normalizeContent(contentInput) {
    if (!isPlainObject(contentInput)) {
        throwInvalid('頁面內容格式錯誤');
    }
    let contentBytes;
    try {
        contentBytes = Buffer.byteLength(JSON.stringify(contentInput), 'utf8');
    } catch (_) {
        throwInvalid('頁面內容格式錯誤');
    }
    if (contentBytes > LIMIT.MAX_CONTENT_BYTES) {
        throwInvalid('頁面內容過大，請減少區塊或文字');
    }

    const references = { assetIds: new Set(), pageKeys: new Set() };
    const content = {
        profile: normalizeProfile(contentInput.profile, references),
        theme: normalizeTheme(contentInput.theme, references),
        blocks: normalizeBlocks(contentInput.blocks, references),
    };
    return {
        content,
        assetIds: [...references.assetIds],
        pageKeys: [...references.pageKeys],
    };
}

/**
 * 新頁面的預設內容：帶入商店顯示名稱，並預放一個斗內按鈕。
 * @param {{ displayName?: string|null }} merchantConfig
 */
function buildDefaultContent(merchantConfig) {
    return {
        profile: {
            displayName: String(merchantConfig?.displayName || '').slice(
                0,
                LIMIT.PROFILE_NAME_MAX
            ),
            handle: '',
            bio: '',
            avatarAssetId: null,
        },
        theme: { ...DEFAULT_THEME },
        blocks: [
            {
                id: 'b_donate',
                type: BLOCK_TYPE.DONATE,
                visible: true,
                data: { label: DEFAULT_DONATE_LABEL },
            },
        ],
    };
}

/** 從已存的內容收集引用到的資源（公開讀取時用，不做驗證） */
function collectReferences(content) {
    const assetIds = new Set();
    const pageKeys = new Set();
    const addAssetId = assetId => assetId && assetIds.add(String(assetId));

    addAssetId(content?.profile?.avatarAssetId);
    addAssetId(content?.theme?.backgroundAssetId);
    for (const block of content?.blocks || []) {
        const blockData = block?.data || {};
        addAssetId(blockData.assetId);
        addAssetId(blockData.iconAssetId);
        addAssetId(blockData.imageAssetId);
        (blockData.assetIds || []).forEach(addAssetId);
        if (block?.type === BLOCK_TYPE.CROWDFUNDING && blockData.pageKey) {
            pageKeys.add(blockData.pageKey);
        }
    }
    return { assetIds: [...assetIds], pageKeys: [...pageKeys] };
}

module.exports = {
    normalizeContent,
    buildDefaultContent,
    collectReferences,
    parseYoutubeVideoId,
    parseTwitchChannel,
};
