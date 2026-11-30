/**
 * 個人頁編輯器：各區塊的預設資料、摘要文字與編輯表單。
 *
 * 表單直接修改傳入的 blockData，改完呼叫 context.onChange() 讓主程式
 * 標記未存檔並更新預覽。欄位上限與後端 CREATOR_PAGE_LIMIT 一致，
 * 最終仍以後端驗證為準。
 */

const WEEKDAY_OPTIONS = [
    { value: 'mon', label: '週一' },
    { value: 'tue', label: '週二' },
    { value: 'wed', label: '週三' },
    { value: 'thu', label: '週四' },
    { value: 'fri', label: '週五' },
    { value: 'sat', label: '週六' },
    { value: 'sun', label: '週日' },
];

const SOCIAL_PLATFORM_OPTIONS = [
    { value: 'youtube', label: 'YouTube' },
    { value: 'twitch', label: 'Twitch' },
    { value: 'x', label: 'X' },
    { value: 'discord', label: 'Discord' },
    { value: 'instagram', label: 'Instagram' },
    { value: 'tiktok', label: 'TikTok' },
    { value: 'facebook', label: 'Facebook' },
    { value: 'threads', label: 'Threads' },
    { value: 'website', label: '網站' },
];

const FIELD_LIMIT = {
    DONATE_LABEL: 30,
    LINK_TITLE: 60,
    IMAGE_ALT: 100,
    BLOCK_TITLE: 40,
    SCHEDULE_TITLE: 40,
    EVENT_TITLE: 60,
    TEXT: 1000,
    URL: 500,
    SOCIAL_ITEMS: 10,
    GALLERY_ITEMS: 10,
    SCHEDULE_ITEMS: 21,
    EVENT_ITEMS: 20,
};

// ---------- 表單元件 ----------

let fieldIdSequence = 0;
function nextFieldId() {
    fieldIdSequence += 1;
    return `cpe-field-${fieldIdSequence}`;
}

function createElement(tagName, className, textContent) {
    const element = document.createElement(tagName);
    if (className) {
        element.className = className;
    }
    if (textContent != null && textContent !== '') {
        element.textContent = textContent;
    }
    return element;
}

function createButton(className, textContent) {
    const button = createElement('button', className, textContent);
    button.type = 'button';
    return button;
}

/**
 * 文字欄位（含標籤）。
 * @param {{ label: string, value: string, onInput: (value: string) => void,
 *           maxLength?: number, multiline?: boolean, placeholder?: string,
 *           inputType?: string, hint?: string }} options
 */
function createTextField({
    label,
    value,
    onInput,
    maxLength,
    multiline = false,
    placeholder = '',
    inputType = 'text',
    hint = '',
}) {
    const fieldId = nextFieldId();
    const wrapper = createElement('div', 'cpe-field');
    const labelElement = createElement('label', 'cpe-field-label', label);
    labelElement.htmlFor = fieldId;
    const input = multiline
        ? createElement('textarea', 'cpe-input cpe-textarea')
        : createElement('input', 'cpe-input');
    if (!multiline) {
        input.type = inputType;
    } else {
        input.rows = 4;
    }
    input.id = fieldId;
    input.value = value || '';
    input.placeholder = placeholder;
    if (maxLength) {
        input.maxLength = maxLength;
    }
    input.addEventListener('input', () => onInput(input.value));
    wrapper.append(labelElement, input);
    if (hint) {
        wrapper.append(createElement('p', 'cpe-field-hint', hint));
    }
    return wrapper;
}

/**
 * 下拉選單欄位。
 * @param {{ label: string, value: string, options: Array<{ value: string, label: string }>,
 *           onChange: (value: string) => void, hideLabel?: boolean }} options
 */
function createSelectField({
    label,
    value,
    options,
    onChange,
    hideLabel = false,
}) {
    const fieldId = nextFieldId();
    const wrapper = createElement('div', 'cpe-field');
    const labelElement = createElement('label', 'cpe-field-label', label);
    labelElement.htmlFor = fieldId;
    if (hideLabel) {
        labelElement.classList.add('cpe-visually-hidden');
    }
    const select = createElement('select', 'cpe-input');
    select.id = fieldId;
    for (const option of options) {
        const optionElement = createElement('option', '', option.label);
        optionElement.value = option.value;
        optionElement.selected = option.value === value;
        select.append(optionElement);
    }
    select.addEventListener('change', () => onChange(select.value));
    wrapper.append(labelElement, select);
    return wrapper;
}

/**
 * 圖庫圖片欄位：縮圖＋「從圖庫選擇或上傳」＋「移除」。
 * @param {{ label: string, assetId: string|null, context: object,
 *           onSelect: (assetId: string|null) => void, removable?: boolean }} options
 */
export function createAssetField({
    label,
    assetId,
    context,
    onSelect,
    removable = true,
}) {
    const wrapper = createElement('div', 'cpe-field');
    wrapper.append(createElement('span', 'cpe-field-label', label));
    const row = createElement('div', 'cpe-asset-row');

    const thumbnail = createElement('div', 'cpe-asset-thumbnail');
    const thumbnailUrl = assetId
        ? context.assetUrlById.get(String(assetId))
        : null;
    if (thumbnailUrl) {
        const image = createElement('img');
        image.src = thumbnailUrl;
        image.alt = '';
        thumbnail.append(image);
    } else {
        thumbnail.textContent = assetId ? '圖片已刪除' : '未選擇';
    }

    const pickButton = createButton(
        'cpe-button cpe-button--asset',
        '從圖庫選擇或上傳'
    );
    pickButton.addEventListener('click', async () => {
        const selectedAsset = await context.pickAsset(label);
        if (selectedAsset) {
            onSelect(selectedAsset.id);
        }
    });
    row.append(thumbnail, pickButton);

    if (removable && assetId) {
        const removeButton = createButton(
            'cpe-button cpe-button--ghost',
            '移除'
        );
        removeButton.addEventListener('click', () => onSelect(null));
        row.append(removeButton);
    }
    wrapper.append(row);
    return wrapper;
}

/**
 * 可新增／刪除的項目列表（社群、週表、活動）。
 * @param {{ items: object[], maxItems: number, addLabel: string,
 *           createItem: () => object, renderItem: (item: object, index: number) => HTMLElement,
 *           context: object, rerender: () => void }} options
 */
function createItemListEditor({
    items,
    maxItems,
    addLabel,
    createItem,
    renderItem,
    context,
    rerender,
}) {
    const wrapper = createElement('div', 'cpe-item-list');
    items.forEach((item, index) => {
        const row = createElement('div', 'cpe-item-row');
        const fields = renderItem(item, index);
        fields.classList.add('cpe-item-fields');
        const removeButton = createButton('cpe-icon-button', '×');
        removeButton.setAttribute('aria-label', `刪除第 ${index + 1} 筆`);
        removeButton.addEventListener('click', () => {
            items.splice(index, 1);
            context.onChange();
            rerender();
        });
        row.append(fields, removeButton);
        wrapper.append(row);
    });
    const addButton = createButton(
        'cpe-button cpe-button--ghost cpe-add-item',
        `＋ ${addLabel}`
    );
    addButton.disabled = items.length >= maxItems;
    addButton.addEventListener('click', () => {
        items.push(createItem());
        context.onChange();
        rerender();
    });
    wrapper.append(addButton);
    if (items.length >= maxItems) {
        wrapper.append(
            createElement('p', 'cpe-field-hint', `最多 ${maxItems} 筆`)
        );
    }
    return wrapper;
}

// ---------- 各區塊 ----------

function buildYoutubeInputValue(blockData) {
    if (blockData.url) {
        return blockData.url;
    }
    return blockData.videoId ? `https://youtu.be/${blockData.videoId}` : '';
}

/**
 * 每種區塊：
 *   label：顯示名稱
 *   createDefaultData()：新增時的預設資料
 *   summarize(blockData, context)：列表上的一行摘要
 *   renderForm(container, blockData, context, rerender)：畫出表單
 */
export const BLOCK_DEFINITIONS = {
    donate: {
        label: '斗內按鈕',
        createDefaultData: () => ({ label: '斗內支持' }),
        summarize: blockData => blockData.label || '斗內支持',
        renderForm(container, blockData, context) {
            if (!context.donateAvailable) {
                container.append(
                    createElement(
                        'p',
                        'cpe-warning',
                        '商店尚未設定「顯示名稱」，觀眾看不到斗內按鈕。請先到「設定」頁面填寫顯示名稱。'
                    )
                );
            }
            container.append(
                createTextField({
                    label: '按鈕文字',
                    value: blockData.label,
                    maxLength: FIELD_LIMIT.DONATE_LABEL,
                    placeholder: '斗內支持',
                    hint: '按下會開啟你的觀眾斗內頁，網址由系統自動產生',
                    onInput: value => {
                        blockData.label = value;
                        context.onChange();
                    },
                })
            );
        },
    },

    link: {
        label: '連結',
        createDefaultData: () => ({ title: '', url: '', iconAssetId: null }),
        summarize: blockData => blockData.title || '（未填標題）',
        renderForm(container, blockData, context, rerender) {
            container.append(
                createTextField({
                    label: '標題',
                    value: blockData.title,
                    maxLength: FIELD_LIMIT.LINK_TITLE,
                    placeholder: '例如：官方周邊商店',
                    onInput: value => {
                        blockData.title = value;
                        context.onChange();
                    },
                }),
                createTextField({
                    label: '網址',
                    value: blockData.url,
                    inputType: 'url',
                    maxLength: FIELD_LIMIT.URL,
                    placeholder: 'https://',
                    onInput: value => {
                        blockData.url = value;
                        context.onChange();
                    },
                }),
                createAssetField({
                    label: '圖示（選填）',
                    assetId: blockData.iconAssetId,
                    context,
                    onSelect: assetId => {
                        blockData.iconAssetId = assetId;
                        context.onChange();
                        rerender();
                    },
                })
            );
        },
    },

    social: {
        label: '社群圖示',
        createDefaultData: () => ({
            items: [{ platform: 'youtube', url: '' }],
        }),
        summarize: blockData =>
            (blockData.items || [])
                .map(
                    item =>
                        (
                            SOCIAL_PLATFORM_OPTIONS.find(
                                option => option.value === item.platform
                            ) || {}
                        ).label || item.platform
                )
                .join('、') || '（沒有項目）',
        renderForm(container, blockData, context, rerender) {
            blockData.items = blockData.items || [];
            container.append(
                createItemListEditor({
                    items: blockData.items,
                    maxItems: FIELD_LIMIT.SOCIAL_ITEMS,
                    addLabel: '新增平台',
                    createItem: () => ({ platform: 'youtube', url: '' }),
                    context,
                    rerender,
                    renderItem: item => {
                        const fields = createElement(
                            'div',
                            'cpe-inline-fields'
                        );
                        fields.append(
                            createSelectField({
                                label: '平台',
                                value: item.platform,
                                options: SOCIAL_PLATFORM_OPTIONS,
                                onChange: value => {
                                    item.platform = value;
                                    context.onChange();
                                },
                            }),
                            createTextField({
                                label: '網址',
                                value: item.url,
                                inputType: 'url',
                                maxLength: FIELD_LIMIT.URL,
                                placeholder: 'https://',
                                onInput: value => {
                                    item.url = value;
                                    context.onChange();
                                },
                            })
                        );
                        return fields;
                    },
                })
            );
        },
    },

    youtube: {
        label: 'YouTube 影片',
        createDefaultData: () => ({ url: '', title: '' }),
        summarize: blockData =>
            blockData.title ||
            buildYoutubeInputValue(blockData) ||
            '（未填影片）',
        renderForm(container, blockData, context) {
            container.append(
                createTextField({
                    label: '影片網址',
                    value: buildYoutubeInputValue(blockData),
                    inputType: 'url',
                    maxLength: FIELD_LIMIT.URL,
                    placeholder: 'https://www.youtube.com/watch?v=…',
                    hint: '支援一般影片、Shorts、直播網址',
                    onInput: value => {
                        // 後端會從 url 解析出影片 ID；預覽用簡易解析即時顯示
                        blockData.url = value;
                        const idMatch = value.match(
                            /(?:v=|youtu\.be\/|shorts\/|live\/|embed\/)([A-Za-z0-9_-]{11})/
                        );
                        const trimmedValue = value.trim();
                        if (idMatch) {
                            blockData.videoId = idMatch[1];
                        } else if (/^[A-Za-z0-9_-]{11}$/.test(trimmedValue)) {
                            blockData.videoId = trimmedValue;
                        } else {
                            // 解析不出來時不要留空字串：後端會優先讀 videoId，
                            // 刪掉才會改從 url 解析並回傳明確的錯誤訊息
                            delete blockData.videoId;
                        }
                        context.onChange();
                    },
                }),
                createTextField({
                    label: '標題（選填）',
                    value: blockData.title,
                    maxLength: FIELD_LIMIT.LINK_TITLE,
                    onInput: value => {
                        blockData.title = value;
                        context.onChange();
                    },
                })
            );
        },
    },

    twitch: {
        label: 'Twitch 頻道',
        createDefaultData: () => ({ channel: '' }),
        summarize: blockData => blockData.channel || '（未填頻道）',
        renderForm(container, blockData, context) {
            container.append(
                createTextField({
                    label: 'Twitch 帳號或網址',
                    value: blockData.channel,
                    placeholder: '例如：your_channel',
                    onInput: value => {
                        const channelMatch = value.match(
                            /twitch\.tv\/([A-Za-z0-9_]+)/
                        );
                        blockData.channel = (
                            channelMatch ? channelMatch[1] : value.trim()
                        )
                            .replace(/^@/, '')
                            .toLowerCase();
                        context.onChange();
                    },
                })
            );
        },
    },

    image: {
        label: '圖片',
        createDefaultData: () => ({ assetId: null, alt: '', linkUrl: '' }),
        summarize: blockData =>
            blockData.alt ||
            (blockData.assetId ? '已選擇圖片' : '（未選擇圖片）'),
        renderForm(container, blockData, context, rerender) {
            container.append(
                createAssetField({
                    label: '圖片',
                    assetId: blockData.assetId,
                    context,
                    removable: false,
                    onSelect: assetId => {
                        blockData.assetId = assetId;
                        context.onChange();
                        rerender();
                    },
                }),
                createTextField({
                    label: '說明文字（選填，給看不到圖的觀眾）',
                    value: blockData.alt,
                    maxLength: FIELD_LIMIT.IMAGE_ALT,
                    onInput: value => {
                        blockData.alt = value;
                        context.onChange();
                    },
                }),
                createTextField({
                    label: '點擊連結（選填）',
                    value: blockData.linkUrl,
                    inputType: 'url',
                    maxLength: FIELD_LIMIT.URL,
                    placeholder: 'https://',
                    onInput: value => {
                        blockData.linkUrl = value;
                        context.onChange();
                    },
                })
            );
        },
    },

    gallery: {
        label: '圖片輪播',
        createDefaultData: () => ({ assetIds: [] }),
        summarize: blockData => `${(blockData.assetIds || []).length} 張圖片`,
        renderForm(container, blockData, context, rerender) {
            blockData.assetIds = blockData.assetIds || [];
            const grid = createElement('div', 'cpe-gallery-grid');
            blockData.assetIds.forEach((assetId, index) => {
                const cell = createElement('div', 'cpe-gallery-cell');
                const imageUrl = context.assetUrlById.get(String(assetId));
                if (imageUrl) {
                    const image = createElement('img');
                    image.src = imageUrl;
                    image.alt = `第 ${index + 1} 張`;
                    cell.append(image);
                } else {
                    cell.append(
                        createElement('span', 'cpe-field-hint', '圖片已刪除')
                    );
                }
                const removeButton = createButton(
                    'cpe-icon-button cpe-gallery-remove',
                    '×'
                );
                removeButton.setAttribute(
                    'aria-label',
                    `移除第 ${index + 1} 張`
                );
                removeButton.addEventListener('click', () => {
                    blockData.assetIds.splice(index, 1);
                    context.onChange();
                    rerender();
                });
                cell.append(removeButton);
                grid.append(cell);
            });
            const addButton = createButton(
                'cpe-button cpe-button--asset',
                '＋ 加入圖片'
            );
            addButton.disabled =
                blockData.assetIds.length >= FIELD_LIMIT.GALLERY_ITEMS;
            addButton.addEventListener('click', async () => {
                const selectedAsset = await context.pickAsset('加入輪播圖片');
                if (selectedAsset) {
                    blockData.assetIds.push(selectedAsset.id);
                    context.onChange();
                    rerender();
                }
            });
            container.append(grid, addButton);
            container.append(
                createElement(
                    'p',
                    'cpe-field-hint',
                    `最多 ${FIELD_LIMIT.GALLERY_ITEMS} 張，依加入順序顯示`
                )
            );
        },
    },

    schedule: {
        label: '週表',
        createDefaultData: () => ({
            title: '本週直播',
            mode: 'list',
            items: [{ day: 'mon', time: '21:00', title: '' }],
            imageAssetId: null,
        }),
        summarize: blockData =>
            blockData.mode === 'image'
                ? '週表圖片'
                : `列表・${(blockData.items || []).length} 筆`,
        renderForm(container, blockData, context, rerender) {
            blockData.items = blockData.items || [];
            container.append(
                createTextField({
                    label: '標題',
                    value: blockData.title,
                    maxLength: FIELD_LIMIT.BLOCK_TITLE,
                    onInput: value => {
                        blockData.title = value;
                        context.onChange();
                    },
                }),
                createSelectField({
                    label: '顯示方式',
                    value: blockData.mode || 'list',
                    options: [
                        { value: 'list', label: '逐筆列出' },
                        { value: 'image', label: '直接放一張週表圖' },
                    ],
                    onChange: value => {
                        blockData.mode = value;
                        context.onChange();
                        rerender();
                    },
                })
            );
            if (blockData.mode === 'image') {
                container.append(
                    createAssetField({
                        label: '週表圖片',
                        assetId: blockData.imageAssetId,
                        context,
                        onSelect: assetId => {
                            blockData.imageAssetId = assetId;
                            context.onChange();
                            rerender();
                        },
                    })
                );
                return;
            }
            container.append(
                createItemListEditor({
                    items: blockData.items,
                    maxItems: FIELD_LIMIT.SCHEDULE_ITEMS,
                    addLabel: '新增一天',
                    createItem: () => ({
                        day: 'mon',
                        time: '21:00',
                        title: '',
                    }),
                    context,
                    rerender,
                    renderItem: item => {
                        const fields = createElement(
                            'div',
                            'cpe-inline-fields cpe-inline-fields--schedule'
                        );
                        fields.append(
                            createSelectField({
                                label: '星期',
                                value: item.day,
                                options: WEEKDAY_OPTIONS,
                                onChange: value => {
                                    item.day = value;
                                    context.onChange();
                                },
                            }),
                            createTextField({
                                label: '時間',
                                value: item.time,
                                inputType: 'time',
                                onInput: value => {
                                    item.time = value;
                                    context.onChange();
                                },
                            }),
                            createTextField({
                                label: '內容',
                                value: item.title,
                                maxLength: FIELD_LIMIT.SCHEDULE_TITLE,
                                placeholder: '例如：雜談',
                                onInput: value => {
                                    item.title = value;
                                    context.onChange();
                                },
                            })
                        );
                        return fields;
                    },
                })
            );
        },
    },

    events: {
        label: '近期活動',
        createDefaultData: () => ({ title: '近期活動', items: [] }),
        summarize: blockData => `${(blockData.items || []).length} 筆`,
        renderForm(container, blockData, context, rerender) {
            blockData.items = blockData.items || [];
            container.append(
                createTextField({
                    label: '標題',
                    value: blockData.title,
                    maxLength: FIELD_LIMIT.BLOCK_TITLE,
                    onInput: value => {
                        blockData.title = value;
                        context.onChange();
                    },
                }),
                createItemListEditor({
                    items: blockData.items,
                    maxItems: FIELD_LIMIT.EVENT_ITEMS,
                    addLabel: '新增活動',
                    createItem: () => ({ date: '', time: '', title: '' }),
                    context,
                    rerender,
                    renderItem: item => {
                        const fields = createElement(
                            'div',
                            'cpe-inline-fields cpe-inline-fields--event'
                        );
                        fields.append(
                            createTextField({
                                label: '日期',
                                value: item.date,
                                inputType: 'date',
                                onInput: value => {
                                    item.date = value;
                                    context.onChange();
                                },
                            }),
                            createTextField({
                                label: '時間（選填）',
                                value: item.time,
                                inputType: 'time',
                                onInput: value => {
                                    item.time = value;
                                    context.onChange();
                                },
                            }),
                            createTextField({
                                label: '內容',
                                value: item.title,
                                maxLength: FIELD_LIMIT.EVENT_TITLE,
                                onInput: value => {
                                    item.title = value;
                                    context.onChange();
                                },
                            })
                        );
                        return fields;
                    },
                })
            );
        },
    },

    text: {
        label: '文字',
        createDefaultData: () => ({ content: '' }),
        summarize: blockData =>
            (blockData.content || '').replace(/\s+/g, ' ').slice(0, 40) ||
            '（空白）',
        renderForm(container, blockData, context) {
            container.append(
                createTextField({
                    label: '內容',
                    value: blockData.content,
                    multiline: true,
                    maxLength: FIELD_LIMIT.TEXT,
                    hint: `純文字，可以換行，最多 ${FIELD_LIMIT.TEXT} 字`,
                    onInput: value => {
                        blockData.content = value;
                        context.onChange();
                    },
                })
            );
        },
    },

    divider: {
        label: '分隔線',
        createDefaultData: () => ({}),
        summarize: () => '—',
        renderForm(container) {
            container.append(
                createElement('p', 'cpe-field-hint', '分隔線沒有可設定的項目')
            );
        },
    },

    crowdfunding: {
        label: '大型募資',
        createDefaultData: () => ({ pageKey: '' }),
        summarize: (blockData, context) => {
            const page = context.crowdfundingPages.find(
                candidate =>
                    String(candidate.pageKey).toLowerCase() ===
                    blockData.pageKey
            );
            return page
                ? page.title || page.largeFundraisingName || page.pageKey
                : '（未選擇募資頁）';
        },
        renderForm(container, blockData, context) {
            const publishedPages = context.crowdfundingPages.filter(
                page => page.publishedAt
            );
            if (publishedPages.length === 0) {
                container.append(
                    createElement(
                        'p',
                        'cpe-warning',
                        '目前沒有已發佈的大型募資頁，觀眾不會看到這個區塊。'
                    )
                );
                return;
            }
            container.append(
                createSelectField({
                    label: '選擇募資頁',
                    value: blockData.pageKey,
                    options: [
                        { value: '', label: '請選擇' },
                        ...publishedPages.map(page => ({
                            value: String(page.pageKey).toLowerCase(),
                            label:
                                page.title ||
                                page.largeFundraisingName ||
                                page.pageKey,
                        })),
                    ],
                    onChange: value => {
                        blockData.pageKey = value;
                        context.onChange();
                    },
                })
            );
        },
    },
};

/** 新增區塊選單的顯示順序 */
export const ADDABLE_BLOCK_TYPES = [
    'link',
    'social',
    'youtube',
    'twitch',
    'image',
    'gallery',
    'schedule',
    'events',
    'text',
    'divider',
    'donate',
    'crowdfunding',
];

/** 區塊 id：與後端格式一致（英數、底線、連字號） */
export function createBlockId() {
    const randomPart = Math.random().toString(36).slice(2, 10);
    return `b_${randomPart}`;
}

export { createTextField, createSelectField, createElement, createButton };
