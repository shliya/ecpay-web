/**
 * 個人頁編輯器（後台）：區塊編輯與拖曳排序、外觀設定、即時預覽、存草稿與發佈。
 */
import './css/creator-page.css';
import './css/creator-page-settings.css';
import Sortable from 'sortablejs';
import { ensureTotpSession } from './js/totp-guard.js';
import { openAssetPicker } from './js/asset-picker.js';
import {
    fetchOwnerPage,
    saveDraft,
    publishPage,
    unpublishPage,
    updateSlug,
    fetchCrowdfundingPages,
    fetchAssetUrlMap,
    CreatorPageApiError,
} from './js/creator-page/editor-api.js';
import {
    renderPreview,
    preventPreviewNavigation,
} from './js/creator-page/editor-preview.js';
import {
    BLOCK_DEFINITIONS,
    ADDABLE_BLOCK_TYPES,
    createBlockId,
    createAssetField,
    createTextField,
    createElement,
    createButton,
} from './js/creator-page/editor-block-forms.js';
import { THEME_PRESETS, getThemePreset } from './js/creator-page/theme.js';

const PREVIEW_DEBOUNCE_MS = 150;
const SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/;
const MIN_CARD_OPACITY_PERCENT = 50;
const MAX_CARD_OPACITY_PERCENT = 100;
const ACCENT_COLOR_SWATCHES = [
    '#e879a8',
    '#9c8cf0',
    '#5fb8a8',
    '#f2a65a',
    '#5ca8f0',
    '#b4492f',
    '#ff6fae',
];

const editorState = {
    merchantId: '',
    content: null,
    version: 0,
    slug: null,
    status: 'draft',
    disabled: false,
    disabledReason: null,
    donateAvailable: false,
    hasUnsavedChanges: false,
    expandedBlockId: null,
    isBusy: false,
    assetUrlById: new Map(),
    crowdfundingPages: [],
};

const elements = {};
let previewTimer = null;

// ---------- 共用 ----------

function getMerchantId() {
    const queryMerchantId = new URL(window.location.href).searchParams.get(
        'merchantId'
    );
    return String(
        queryMerchantId || localStorage.getItem('merchantId') || ''
    ).trim();
}

function showStatus(message, kind = '') {
    elements.statusMessage.textContent = message || '';
    elements.statusMessage.dataset.kind = kind;
}

function getPublicPageUrl() {
    return editorState.slug
        ? `${window.location.origin}/p/${editorState.slug}`
        : '';
}

/** 給表單元件用的共用資料與動作 */
function buildFormContext() {
    return {
        assetUrlById: editorState.assetUrlById,
        crowdfundingPages: editorState.crowdfundingPages,
        donateAvailable: editorState.donateAvailable,
        onChange: markChanged,
        pickAsset: async title => {
            const selectedAsset = await openAssetPicker({
                merchantId: editorState.merchantId,
                title: `選擇${title}`,
                returnAsset: true,
            });
            if (selectedAsset) {
                editorState.assetUrlById.set(
                    String(selectedAsset.id),
                    selectedAsset.url
                );
            }
            return selectedAsset;
        },
    };
}

function markChanged() {
    editorState.hasUnsavedChanges = true;
    updateTopbar();
    schedulePreview();
}

function schedulePreview() {
    clearTimeout(previewTimer);
    previewTimer = setTimeout(() => {
        renderPreview(elements.previewRoot, editorState.content, {
            assetUrlById: editorState.assetUrlById,
            donateAvailable: editorState.donateAvailable,
            crowdfundingPages: editorState.crowdfundingPages,
        });
    }, PREVIEW_DEBOUNCE_MS);
}

/** 套用後端回傳的頁面狀態（存檔、發佈後以後端正規化的內容為準） */
function applyOwnerView(ownerView) {
    editorState.content = ownerView.content;
    editorState.version = ownerView.version;
    editorState.slug = ownerView.slug;
    editorState.status = ownerView.status;
    editorState.disabled = ownerView.disabled;
    editorState.disabledReason = ownerView.disabledReason;
    editorState.donateAvailable = ownerView.donateAvailable;
    editorState.hasUnpublishedChanges = ownerView.hasUnpublishedChanges;
}

function describeApiError(error) {
    if (error instanceof CreatorPageApiError) {
        if (error.code === 'version_conflict') {
            return '頁面已在其他分頁或裝置被修改，請重新整理後再編輯（目前的修改尚未儲存）';
        }
        return error.message;
    }
    return '網路連線失敗，請稍後再試';
}

async function runBusyAction(action) {
    if (editorState.isBusy) {
        return;
    }
    editorState.isBusy = true;
    updateTopbar();
    try {
        await action();
    } catch (error) {
        showStatus(describeApiError(error), 'error');
    } finally {
        editorState.isBusy = false;
        updateTopbar();
    }
}

// ---------- 頂部操作列 ----------

function updateTopbar() {
    const isPublished = editorState.status === 'published';
    elements.publishState.textContent = editorState.disabled
        ? '已被管理員停用'
        : isPublished
          ? '已發佈'
          : '尚未發佈';
    elements.publishState.dataset.state = editorState.disabled
        ? 'disabled'
        : isPublished
          ? 'published'
          : 'draft';

    elements.dirtyState.hidden = !editorState.hasUnsavedChanges;
    elements.dirtyState.textContent = editorState.hasUnsavedChanges
        ? '有未儲存的變更'
        : '';

    elements.openPublicPageLink.hidden = !(isPublished && editorState.slug);
    elements.openPublicPageLink.href = getPublicPageUrl() || '#';
    elements.unpublishButton.hidden = !isPublished;

    elements.saveDraftButton.disabled = editorState.isBusy;
    elements.publishButton.disabled =
        editorState.isBusy || editorState.disabled;
    elements.unpublishButton.disabled = editorState.isBusy;
    elements.saveSlugButton.disabled = editorState.isBusy;
    elements.copyLinkButton.disabled = !editorState.slug;

    elements.disabledNotice.hidden = !editorState.disabled;
    elements.disabledNotice.textContent = editorState.disabled
        ? `此頁面已被管理員停用，觀眾目前看不到。${
              editorState.disabledReason
                  ? `原因：${editorState.disabledReason}`
                  : ''
          }如有疑問請聯絡管理員。`
        : '';
}

async function handleSaveDraft() {
    await runBusyAction(async () => {
        const ownerView = await saveDraft(editorState.merchantId, {
            version: editorState.version,
            content: editorState.content,
        });
        applyOwnerView(ownerView);
        editorState.hasUnsavedChanges = false;
        renderEditor();
        showStatus(
            '草稿已儲存（觀眾還看不到，按「發佈」才會更新公開頁）',
            'ok'
        );
    });
}

async function handlePublish() {
    if (!editorState.slug) {
        showStatus('請先設定公開網址再發佈', 'error');
        elements.slugInput.focus();
        return;
    }
    await runBusyAction(async () => {
        if (editorState.hasUnsavedChanges || editorState.version === 0) {
            const savedView = await saveDraft(editorState.merchantId, {
                version: editorState.version,
                content: editorState.content,
            });
            applyOwnerView(savedView);
            editorState.hasUnsavedChanges = false;
        }
        const publishedView = await publishPage(editorState.merchantId, {
            version: editorState.version,
        });
        applyOwnerView(publishedView);
        renderEditor();
        showStatus('已發佈，觀眾現在看到的是最新內容', 'ok');
    });
}

async function handleUnpublish() {
    if (
        !window.confirm(
            '確定取消發佈？取消後觀眾開啟網址會看到「找不到頁面」。'
        )
    ) {
        return;
    }
    await runBusyAction(async () => {
        const ownerView = await unpublishPage(editorState.merchantId);
        editorState.status = ownerView.status;
        updateTopbar();
        showStatus('已取消發佈，內容仍保留為草稿', 'ok');
    });
}

async function handleSaveSlug() {
    const slug = elements.slugInput.value.trim().toLowerCase();
    elements.slugInput.value = slug;
    if (
        slug.length < 3 ||
        slug.length > 30 ||
        !SLUG_PATTERN.test(slug) ||
        slug.includes('--')
    ) {
        showStatus(
            '網址需為 3～30 字的小寫英文、數字或連字號，頭尾不可為連字號',
            'error'
        );
        return;
    }
    if (slug === editorState.slug) {
        showStatus('網址沒有變更', '');
        return;
    }
    if (
        editorState.status === 'published' &&
        editorState.slug &&
        !window.confirm(
            '更改網址後，舊網址會失效，已貼出去的連結需要更新。確定要更改嗎？'
        )
    ) {
        return;
    }
    await runBusyAction(async () => {
        const ownerView = await updateSlug(editorState.merchantId, slug);
        editorState.slug = ownerView.slug;
        editorState.version = ownerView.version;
        updateTopbar();
        showStatus(`網址已設定為 ${getPublicPageUrl()}`, 'ok');
    });
}

async function handleCopyLink() {
    const publicPageUrl = getPublicPageUrl();
    if (!publicPageUrl) {
        return;
    }
    try {
        await navigator.clipboard.writeText(publicPageUrl);
        showStatus('已複製公開網址', 'ok');
    } catch (_) {
        elements.slugInput.select();
        showStatus(`請手動複製：${publicPageUrl}`, '');
    }
}

// ---------- 個人資料 ----------

function renderProfileEditor() {
    const profile = editorState.content.profile;
    const formContext = buildFormContext();
    const container = elements.profileEditor;
    container.replaceChildren();

    container.append(createElement('h2', 'cpe-section-title', '個人資料'));
    container.append(
        createAssetField({
            label: '頭像',
            assetId: profile.avatarAssetId,
            context: formContext,
            onSelect: assetId => {
                profile.avatarAssetId = assetId;
                markChanged();
                renderProfileEditor();
            },
        })
    );
    const nameRow = createElement('div', 'cpe-inline-fields');
    nameRow.append(
        createTextField({
            label: '名稱',
            value: profile.displayName,
            maxLength: 40,
            onInput: value => {
                profile.displayName = value;
                markChanged();
            },
        }),
        createTextField({
            label: '帳號（選填）',
            value: profile.handle,
            maxLength: 40,
            placeholder: '@your_handle',
            onInput: value => {
                profile.handle = value;
                markChanged();
            },
        })
    );
    container.append(
        nameRow,
        createTextField({
            label: '自我介紹（選填）',
            value: profile.bio,
            multiline: true,
            maxLength: 300,
            onInput: value => {
                profile.bio = value;
                markChanged();
            },
        })
    );
}

// ---------- 區塊列表 ----------

function renderBlockList() {
    const formContext = buildFormContext();
    elements.blockList.replaceChildren();

    if (editorState.content.blocks.length === 0) {
        elements.blockList.append(
            createElement(
                'li',
                'cpe-empty',
                '還沒有任何區塊，按下方「新增區塊」開始吧'
            )
        );
    }

    editorState.content.blocks.forEach((block, index) => {
        const definition = BLOCK_DEFINITIONS[block.type];
        if (!definition) {
            return;
        }
        const isExpanded = editorState.expandedBlockId === block.id;
        const listItem = createElement('li', 'cpe-block');
        listItem.dataset.blockId = block.id;
        listItem.classList.toggle('is-hidden', block.visible === false);
        listItem.classList.toggle('is-expanded', isExpanded);

        const header = createElement('div', 'cpe-block-header');
        const dragHandle = createButton('cpe-drag-handle', '⋮⋮');
        dragHandle.setAttribute('aria-label', `拖曳排序：${definition.label}`);
        const titleButton = createButton('cpe-block-title-button');
        titleButton.setAttribute('aria-expanded', String(isExpanded));
        titleButton.append(
            createElement('span', 'cpe-block-type', definition.label),
            createElement(
                'span',
                'cpe-block-summary',
                definition.summarize(block.data || {}, formContext)
            )
        );
        titleButton.addEventListener('click', () => {
            editorState.expandedBlockId = isExpanded ? null : block.id;
            renderBlockList();
        });

        const visibilityButton = createButton(
            'cpe-icon-button',
            block.visible === false ? '顯示' : '隱藏'
        );
        visibilityButton.setAttribute(
            'aria-label',
            `${block.visible === false ? '顯示' : '隱藏'}區塊：${definition.label}`
        );
        visibilityButton.addEventListener('click', () => {
            block.visible = block.visible === false;
            markChanged();
            renderBlockList();
        });

        const moveUpButton = createButton('cpe-icon-button', '↑');
        moveUpButton.setAttribute('aria-label', `上移：${definition.label}`);
        moveUpButton.disabled = index === 0;
        moveUpButton.addEventListener('click', () =>
            moveBlock(index, index - 1)
        );

        const moveDownButton = createButton('cpe-icon-button', '↓');
        moveDownButton.setAttribute('aria-label', `下移：${definition.label}`);
        moveDownButton.disabled =
            index === editorState.content.blocks.length - 1;
        moveDownButton.addEventListener('click', () =>
            moveBlock(index, index + 1)
        );

        const deleteButton = createButton(
            'cpe-icon-button cpe-icon-button--danger',
            '刪除'
        );
        deleteButton.setAttribute(
            'aria-label',
            `刪除區塊：${definition.label}`
        );
        deleteButton.addEventListener('click', () => {
            if (!window.confirm(`確定刪除「${definition.label}」區塊？`)) {
                return;
            }
            editorState.content.blocks.splice(index, 1);
            markChanged();
            renderBlockList();
        });

        header.append(
            dragHandle,
            titleButton,
            visibilityButton,
            moveUpButton,
            moveDownButton,
            deleteButton
        );
        listItem.append(header);

        if (isExpanded) {
            const formContainer = createElement('div', 'cpe-block-form');
            block.data = block.data || {};
            definition.renderForm(
                formContainer,
                block.data,
                formContext,
                () => {
                    renderBlockList();
                }
            );
            listItem.append(formContainer);
        }
        elements.blockList.append(listItem);
    });
}

function moveBlock(fromIndex, toIndex) {
    const blocks = editorState.content.blocks;
    if (toIndex < 0 || toIndex >= blocks.length) {
        return;
    }
    const [movedBlock] = blocks.splice(fromIndex, 1);
    blocks.splice(toIndex, 0, movedBlock);
    markChanged();
    renderBlockList();
}

/** 拖曳結束後依畫面上的順序重排資料 */
function syncBlockOrderFromList() {
    const blockById = new Map(
        editorState.content.blocks.map(block => [block.id, block])
    );
    const orderedBlocks = [...elements.blockList.querySelectorAll('.cpe-block')]
        .map(listItem => blockById.get(listItem.dataset.blockId))
        .filter(Boolean);
    if (orderedBlocks.length === editorState.content.blocks.length) {
        editorState.content.blocks = orderedBlocks;
        markChanged();
    }
}

function renderAddBlockMenu() {
    elements.addBlockMenu.replaceChildren();
    for (const blockType of ADDABLE_BLOCK_TYPES) {
        const definition = BLOCK_DEFINITIONS[blockType];
        const optionButton = createButton(
            'cpe-add-block-option',
            definition.label
        );
        optionButton.addEventListener('click', () => {
            const newBlock = {
                id: createBlockId(),
                type: blockType,
                visible: true,
                data: definition.createDefaultData(),
            };
            editorState.content.blocks.push(newBlock);
            editorState.expandedBlockId = newBlock.id;
            toggleAddBlockMenu(false);
            markChanged();
            renderBlockList();
            const newListItem = elements.blockList.querySelector(
                `[data-block-id="${newBlock.id}"]`
            );
            if (newListItem) {
                newListItem.scrollIntoView({
                    block: 'nearest',
                    behavior: 'smooth',
                });
            }
        });
        elements.addBlockMenu.append(optionButton);
    }
}

function toggleAddBlockMenu(shouldOpen) {
    elements.addBlockMenu.hidden = !shouldOpen;
    elements.addBlockButton.setAttribute('aria-expanded', String(shouldOpen));
}

// ---------- 外觀 ----------

function createColorInputRow({ label, color, onChange }) {
    const fieldId = `color-${label}`;
    const row = createElement('div', 'cpe-color-row');
    const labelElement = createElement('label', 'cpe-field-label', label);
    labelElement.htmlFor = fieldId;
    const colorPicker = createElement('input', 'cpe-color-picker');
    colorPicker.type = 'color';
    colorPicker.id = fieldId;
    colorPicker.value = color;
    const hexInput = createElement('input', 'cpe-input cpe-hex-input');
    hexInput.value = color;
    hexInput.maxLength = 7;
    hexInput.setAttribute('aria-label', `${label}色碼`);
    colorPicker.addEventListener('input', () => {
        hexInput.value = colorPicker.value;
        onChange(colorPicker.value);
    });
    hexInput.addEventListener('input', () => {
        const hexValue = hexInput.value.trim().toLowerCase();
        if (/^#[0-9a-f]{6}$/.test(hexValue)) {
            colorPicker.value = hexValue;
            onChange(hexValue);
        }
    });
    row.append(labelElement, colorPicker, hexInput);
    return row;
}

function renderThemePanel() {
    const theme = editorState.content.theme;
    const preset = getThemePreset(theme.preset);
    const formContext = buildFormContext();
    const panel = elements.themePanel;
    panel.replaceChildren();

    // 主題風格：下拉選單「預設1～預設4」
    const presetSection = createElement('section', 'cpe-section');
    presetSection.append(createElement('h2', 'cpe-section-title', '主題風格'));
    presetSection.append(
        createElement(
            'p',
            'cpe-field-hint',
            '選一個預設當起點，主題色與背景色會自動帶入該預設的顏色，可再自行修改後存檔'
        )
    );
    const presetRow = createElement('div', 'cpe-preset-row');
    const presetLabel = createElement('label', 'cpe-field-label', '預設');
    presetLabel.htmlFor = 'presetSelect';
    const presetSelect = createElement('select', 'cpe-input cpe-preset-select');
    presetSelect.id = 'presetSelect';
    for (const themePreset of THEME_PRESETS) {
        const option = createElement('option', '', themePreset.label);
        option.value = themePreset.id;
        option.selected = themePreset.id === preset.id;
        presetSelect.append(option);
    }
    presetSelect.addEventListener('change', () => {
        const selectedPreset = getThemePreset(presetSelect.value);
        theme.preset = selectedPreset.id;
        theme.accentColor = selectedPreset.defaultAccentColor;
        theme.backgroundColor = null;
        markChanged();
        renderThemePanel();
    });
    const resetButton = createButton(
        'cpe-button cpe-button--ghost',
        '還原這個預設的配色'
    );
    resetButton.addEventListener('click', () => {
        theme.accentColor = preset.defaultAccentColor;
        theme.backgroundColor = null;
        theme.cardOpacity = 0.85;
        markChanged();
        renderThemePanel();
    });
    presetRow.append(presetLabel, presetSelect, resetButton);
    presetSection.append(
        presetRow,
        createElement('p', 'cpe-field-hint', `風格：${preset.description}`)
    );

    // 主題色
    const accentSection = createElement('section', 'cpe-section');
    accentSection.append(createElement('h2', 'cpe-section-title', '主題色'));
    accentSection.append(
        createElement(
            'p',
            'cpe-field-hint',
            '用在斗內按鈕、星期標籤、日期等重點；按鈕文字顏色會自動調整'
        )
    );
    const swatchRow = createElement('div', 'cpe-swatch-row');
    const currentAccent = theme.accentColor || preset.defaultAccentColor;
    for (const swatchColor of [
        ...new Set([preset.defaultAccentColor, ...ACCENT_COLOR_SWATCHES]),
    ]) {
        const swatchButton = createButton('cpe-swatch');
        swatchButton.style.setProperty('--swatch-color', swatchColor);
        swatchButton.setAttribute('aria-label', `主題色 ${swatchColor}`);
        swatchButton.setAttribute(
            'aria-pressed',
            String(swatchColor === currentAccent)
        );
        swatchButton.addEventListener('click', () => {
            theme.accentColor = swatchColor;
            markChanged();
            renderThemePanel();
        });
        swatchRow.append(swatchButton);
    }
    accentSection.append(
        swatchRow,
        createColorInputRow({
            label: '自訂主題色',
            color: currentAccent,
            onChange: color => {
                theme.accentColor = color;
                markChanged();
            },
        })
    );

    // 背景
    const backgroundSection = createElement('section', 'cpe-section');
    backgroundSection.append(createElement('h2', 'cpe-section-title', '背景'));
    const backgroundModeRow = createElement('div', 'cpe-segmented');
    backgroundModeRow.setAttribute('role', 'radiogroup');
    backgroundModeRow.setAttribute('aria-label', '背景色');
    const usesCustomBackground = Boolean(theme.backgroundColor);
    const backgroundModes = [
        { value: 'preset', label: '主題預設', selected: !usesCustomBackground },
        { value: 'custom', label: '自訂顏色', selected: usesCustomBackground },
    ];
    for (const backgroundMode of backgroundModes) {
        const modeButton = createButton(
            'cpe-segmented-option',
            backgroundMode.label
        );
        modeButton.setAttribute('role', 'radio');
        modeButton.setAttribute(
            'aria-checked',
            String(backgroundMode.selected)
        );
        modeButton.addEventListener('click', () => {
            theme.backgroundColor =
                backgroundMode.value === 'custom'
                    ? theme.backgroundColor || preset.defaultBackgroundColor
                    : null;
            markChanged();
            renderThemePanel();
        });
        backgroundModeRow.append(modeButton);
    }
    backgroundSection.append(backgroundModeRow);
    if (usesCustomBackground) {
        backgroundSection.append(
            createColorInputRow({
                label: '背景色',
                color: theme.backgroundColor,
                onChange: color => {
                    theme.backgroundColor = color;
                    markChanged();
                },
            })
        );
    }
    backgroundSection.append(
        createAssetField({
            label: '背景圖（選填，會蓋在背景色上）',
            assetId: theme.backgroundAssetId,
            context: formContext,
            onSelect: assetId => {
                theme.backgroundAssetId = assetId;
                markChanged();
                renderThemePanel();
            },
        })
    );

    const opacityPercent = Math.round((theme.cardOpacity ?? 0.85) * 100);
    const opacityField = createElement('div', 'cpe-field');
    const opacityLabel = createElement(
        'label',
        'cpe-field-label cpe-range-label'
    );
    opacityLabel.htmlFor = 'cardOpacityRange';
    const opacityValue = createElement(
        'span',
        'cpe-range-value',
        `${opacityPercent}%`
    );
    opacityLabel.append(document.createTextNode('卡片不透明度'), opacityValue);
    const opacityRange = createElement('input', 'cpe-range');
    opacityRange.type = 'range';
    opacityRange.id = 'cardOpacityRange';
    opacityRange.min = String(MIN_CARD_OPACITY_PERCENT);
    opacityRange.max = String(MAX_CARD_OPACITY_PERCENT);
    opacityRange.value = String(opacityPercent);
    opacityRange.addEventListener('input', () => {
        theme.cardOpacity = Number(opacityRange.value) / 100;
        opacityValue.textContent = `${opacityRange.value}%`;
        markChanged();
    });
    opacityField.append(opacityLabel, opacityRange);
    backgroundSection.append(
        opacityField,
        createElement(
            'p',
            'cpe-note',
            '卡片與文字顏色會依背景亮度自動切換深色或淺色，不會出現看不清楚的組合。'
        )
    );

    panel.append(presetSection, accentSection, backgroundSection);
}

// ---------- 分頁 ----------

function selectTab(tabName) {
    const showBlocks = tabName === 'blocks';
    elements.blocksTab.setAttribute('aria-selected', String(showBlocks));
    elements.themeTab.setAttribute('aria-selected', String(!showBlocks));
    elements.blocksPanel.hidden = !showBlocks;
    elements.themePanel.hidden = showBlocks;
}

function renderEditor() {
    elements.slugInput.value = editorState.slug || '';
    renderProfileEditor();
    renderBlockList();
    renderThemePanel();
    updateTopbar();
    schedulePreview();
}

// ---------- 初始化 ----------

function collectElements() {
    for (const elementId of [
        'creatorEditorApp',
        'editorLoading',
        'publishState',
        'dirtyState',
        'openPublicPageLink',
        'unpublishButton',
        'saveDraftButton',
        'publishButton',
        'slugPrefix',
        'slugInput',
        'saveSlugButton',
        'copyLinkButton',
        'statusMessage',
        'disabledNotice',
        'blocksTab',
        'themeTab',
        'blocksPanel',
        'themePanel',
        'profileEditor',
        'blockList',
        'addBlockButton',
        'addBlockMenu',
        'previewRoot',
    ]) {
        elements[elementId] = document.getElementById(elementId);
    }
}

function bindEvents() {
    elements.saveDraftButton.addEventListener('click', handleSaveDraft);
    elements.publishButton.addEventListener('click', handlePublish);
    elements.unpublishButton.addEventListener('click', handleUnpublish);
    elements.saveSlugButton.addEventListener('click', handleSaveSlug);
    elements.copyLinkButton.addEventListener('click', handleCopyLink);
    elements.slugInput.addEventListener('keydown', event => {
        if (event.key === 'Enter') {
            handleSaveSlug();
        }
    });
    elements.blocksTab.addEventListener('click', () => selectTab('blocks'));
    elements.themeTab.addEventListener('click', () => selectTab('theme'));
    elements.addBlockButton.addEventListener('click', () =>
        toggleAddBlockMenu(elements.addBlockMenu.hidden)
    );
    window.addEventListener('beforeunload', event => {
        if (editorState.hasUnsavedChanges) {
            event.preventDefault();
            event.returnValue = '';
        }
    });

    Sortable.create(elements.blockList, {
        handle: '.cpe-drag-handle',
        draggable: '.cpe-block',
        animation: 150,
        onEnd: syncBlockOrderFromList,
    });
    preventPreviewNavigation(elements.previewRoot);
}

async function initializeEditor() {
    collectElements();
    editorState.merchantId = getMerchantId();
    if (!editorState.merchantId) {
        window.location.href = 'login.html';
        return;
    }
    const sessionReady = await ensureTotpSession(editorState.merchantId);
    if (!sessionReady) {
        return;
    }

    try {
        const [ownerView, assetUrlById, crowdfundingPages] = await Promise.all([
            fetchOwnerPage(editorState.merchantId),
            fetchAssetUrlMap(editorState.merchantId).catch(() => new Map()),
            fetchCrowdfundingPages(editorState.merchantId),
        ]);
        applyOwnerView(ownerView);
        editorState.assetUrlById = assetUrlById;
        editorState.crowdfundingPages = crowdfundingPages;
    } catch (error) {
        elements.editorLoading.textContent = describeApiError(error);
        return;
    }

    elements.slugPrefix.textContent = `${window.location.host}/p/`;
    renderAddBlockMenu();
    bindEvents();
    renderEditor();
    elements.editorLoading.hidden = true;
    elements.creatorEditorApp.hidden = false;
}

initializeEditor();
