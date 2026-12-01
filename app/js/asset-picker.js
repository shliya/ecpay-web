/**
 * 圖庫選擇器（彈窗）：上傳、拖放、從圖庫挑圖，回傳圖片 URL。
 *
 * 用法：
 *   import { openAssetPicker, attachAssetPicker } from './js/asset-picker.js';
 *
 *   const url = await openAssetPicker({ merchantId }); // 取消時回 null
 *
 *   // 在既有的網址輸入框旁加一顆「圖庫」按鈕，選到的 URL 會填進去
 *   attachAssetPicker(document.getElementById('heroImageUrl'), {
 *       getMerchantId: () => merchantId,
 *   });
 */

import '../css/asset-picker.css';
import {
    ACCEPT_IMAGE_TYPES,
    uploadAsset,
    listAssets,
    deleteAsset,
    validateImageFile,
} from './asset-api.js';

const ASSETS_PER_PAGE = 30;

/** 建立元素並設定 class 與文字（一律用 textContent，不用 innerHTML） */
function createElement(tagName, className, textContent) {
    const element = document.createElement(tagName);
    if (className) {
        element.className = className;
    }
    if (textContent != null) {
        element.textContent = textContent;
    }
    return element;
}

function createButton(className, textContent) {
    const button = createElement('button', className, textContent);
    button.type = 'button';
    return button;
}

function formatBytes(bytes) {
    if (bytes >= 1024 * 1024) {
        return (bytes / 1024 / 1024).toFixed(1) + ' MB';
    }
    return Math.max(1, Math.round(bytes / 1024)) + ' KB';
}

/**
 * @param {{ merchantId: string, title?: string, returnAsset?: boolean }} options
 *   returnAsset：true 時回傳 { id, url }（個人頁要存 assetId），否則只回傳網址
 * @returns {Promise<string|{ id: string, url: string }|null>} 取消時為 null
 */
export function openAssetPicker({
    merchantId,
    title = '選擇圖片',
    returnAsset = false,
}) {
    return new Promise(resolve => {
        const trimmedMerchantId = String(merchantId || '').trim();
        const previouslyFocusedElement = document.activeElement;

        let loadedAssets = [];
        let totalAssetCount = 0;
        let selectedAssetId = null;
        let isBusy = false;

        // ---------- 結構 ----------
        const backdrop = createElement('div', 'ap-backdrop');
        const dialog = createElement('div', 'ap-dialog');
        dialog.setAttribute('role', 'dialog');
        dialog.setAttribute('aria-modal', 'true');
        dialog.setAttribute('aria-labelledby', 'apTitle');

        const header = createElement('div', 'ap-header');
        const heading = createElement('h2', 'ap-title', title);
        heading.id = 'apTitle';
        const closeButton = createButton('ap-icon-btn', '×');
        closeButton.setAttribute('aria-label', '關閉');
        header.append(heading, closeButton);

        const fileInput = createElement('input');
        fileInput.type = 'file';
        fileInput.accept = ACCEPT_IMAGE_TYPES;
        fileInput.multiple = true;
        fileInput.hidden = true;

        const dropzone = createButton('ap-dropzone');
        dropzone.append(
            createElement(
                'span',
                'ap-dropzone-main',
                '點擊或拖曳圖片到這裡上傳'
            ),
            createElement(
                'span',
                'ap-dropzone-sub',
                'PNG／JPG／GIF／WebP，單張 10MB 以內'
            )
        );

        const statusMessage = createElement('p', 'ap-status');
        statusMessage.setAttribute('role', 'status');
        statusMessage.setAttribute('aria-live', 'polite');

        const usageText = createElement('p', 'ap-usage');
        const assetGrid = createElement('ul', 'ap-grid');
        assetGrid.setAttribute('aria-label', '我的圖庫');
        const loadMoreButton = createButton(
            'ap-btn ap-btn--ghost ap-more',
            '載入更多'
        );
        loadMoreButton.hidden = true;

        const footer = createElement('div', 'ap-footer');
        const deleteButton = createButton('ap-btn ap-btn--danger', '刪除');
        deleteButton.disabled = true;
        const footerSpacer = createElement('span', 'ap-spacer');
        const cancelButton = createButton('ap-btn ap-btn--ghost', '取消');
        const confirmButton = createButton(
            'ap-btn ap-btn--primary',
            '使用這張'
        );
        confirmButton.disabled = true;
        footer.append(deleteButton, footerSpacer, cancelButton, confirmButton);

        const dialogBody = createElement('div', 'ap-body');
        dialogBody.append(
            dropzone,
            statusMessage,
            usageText,
            assetGrid,
            loadMoreButton
        );
        dialog.append(header, dialogBody, footer, fileInput);
        backdrop.append(dialog);
        document.body.append(backdrop);
        document.body.classList.add('ap-lock');

        // ---------- 狀態 ----------
        /** @param {'' | 'ok' | 'error'} statusKind */
        function showStatus(message, statusKind = '') {
            statusMessage.textContent = message || '';
            statusMessage.dataset.kind = statusKind;
        }

        function getSelectedAsset() {
            return (
                loadedAssets.find(asset => asset.id === selectedAssetId) || null
            );
        }

        function updateFooterButtons() {
            const hasSelection = Boolean(getSelectedAsset());
            confirmButton.disabled = !hasSelection || isBusy;
            deleteButton.disabled = !hasSelection || isBusy;
        }

        function renderUsage(usageInfo) {
            if (!usageInfo) {
                usageText.textContent = '';
                return;
            }
            usageText.textContent =
                `已使用 ${usageInfo.count}／${usageInfo.maxCount} 張，` +
                `${formatBytes(usageInfo.bytes)}／${formatBytes(usageInfo.maxBytes)}`;
        }

        function renderAssetGrid() {
            assetGrid.replaceChildren();
            if (loadedAssets.length === 0) {
                assetGrid.append(
                    createElement(
                        'li',
                        'ap-empty',
                        '圖庫還是空的，先上傳一張吧'
                    )
                );
            }
            for (const asset of loadedAssets) {
                const listItem = createElement('li', 'ap-cell');
                const thumbButton = createButton('ap-thumb');
                thumbButton.setAttribute(
                    'aria-pressed',
                    String(asset.id === selectedAssetId)
                );
                thumbButton.title = asset.originalName || '';
                const thumbImage = createElement('img');
                thumbImage.src = asset.url;
                thumbImage.alt = asset.originalName || '圖片';
                thumbImage.loading = 'lazy';
                thumbImage.decoding = 'async';
                thumbButton.append(thumbImage);
                thumbButton.addEventListener('click', () => {
                    selectedAssetId = asset.id;
                    renderAssetGrid();
                    updateFooterButtons();
                });
                thumbButton.addEventListener('dblclick', () =>
                    closePicker(asset)
                );
                listItem.append(thumbButton);
                assetGrid.append(listItem);
            }
            loadMoreButton.hidden = loadedAssets.length >= totalAssetCount;
        }

        async function loadAssets(offset) {
            try {
                const result = await listAssets(trimmedMerchantId, {
                    limit: ASSETS_PER_PAGE,
                    offset,
                });
                loadedAssets =
                    offset === 0
                        ? result.items
                        : loadedAssets.concat(result.items);
                totalAssetCount = result.total;
                renderUsage(result.usage);
                renderAssetGrid();
            } catch (error) {
                showStatus(error.message, 'error');
            }
        }

        async function uploadFiles(fileList) {
            const files = Array.from(fileList || []);
            if (files.length === 0 || isBusy) {
                return;
            }
            isBusy = true;
            updateFooterButtons();
            let lastUploadedAssetId = null;
            let failedCount = 0;
            for (let fileIndex = 0; fileIndex < files.length; fileIndex++) {
                const file = files[fileIndex];
                const validationError = validateImageFile(file);
                if (validationError) {
                    failedCount++;
                    showStatus(`${file.name}：${validationError}`, 'error');
                    continue;
                }
                showStatus(
                    `上傳中 ${fileIndex + 1}／${files.length}：${file.name}`
                );
                try {
                    const { asset } = await uploadAsset(
                        trimmedMerchantId,
                        file
                    );
                    lastUploadedAssetId = asset.id;
                } catch (error) {
                    failedCount++;
                    showStatus(`${file.name}：${error.message}`, 'error');
                }
            }
            isBusy = false;
            await loadAssets(0);
            if (lastUploadedAssetId) {
                selectedAssetId = lastUploadedAssetId;
                renderAssetGrid();
            }
            if (failedCount === 0) {
                showStatus('上傳完成', 'ok');
            }
            updateFooterButtons();
        }

        async function deleteSelectedAsset() {
            const selectedAsset = getSelectedAsset();
            if (!selectedAsset || isBusy) {
                return;
            }
            if (
                !window.confirm(
                    '確定刪除這張圖片？已使用這張圖的頁面會無法顯示。'
                )
            ) {
                return;
            }
            isBusy = true;
            updateFooterButtons();
            try {
                await deleteAsset(trimmedMerchantId, selectedAsset.id);
                selectedAssetId = null;
                showStatus('已刪除', 'ok');
                await loadAssets(0);
            } catch (error) {
                showStatus(error.message, 'error');
            }
            isBusy = false;
            updateFooterButtons();
        }

        /** 關閉彈窗並回傳選到的圖片（取消時為 null） */
        function closePicker(selectedAsset) {
            document.removeEventListener('keydown', handleKeydown);
            document.body.classList.remove('ap-lock');
            backdrop.remove();
            if (
                previouslyFocusedElement &&
                typeof previouslyFocusedElement.focus === 'function'
            ) {
                previouslyFocusedElement.focus();
            }
            if (!selectedAsset) {
                resolve(null);
                return;
            }
            resolve(
                returnAsset
                    ? { id: selectedAsset.id, url: selectedAsset.url }
                    : selectedAsset.url
            );
        }

        function handleKeydown(event) {
            if (event.key === 'Escape') {
                closePicker(null);
            }
        }

        // ---------- 事件 ----------
        closeButton.addEventListener('click', () => closePicker(null));
        cancelButton.addEventListener('click', () => closePicker(null));
        backdrop.addEventListener('mousedown', event => {
            if (event.target === backdrop) {
                closePicker(null);
            }
        });
        confirmButton.addEventListener('click', () => {
            const selectedAsset = getSelectedAsset();
            if (selectedAsset) {
                closePicker(selectedAsset);
            }
        });
        deleteButton.addEventListener('click', deleteSelectedAsset);
        loadMoreButton.addEventListener('click', () =>
            loadAssets(loadedAssets.length)
        );
        dropzone.addEventListener('click', () => fileInput.click());
        fileInput.addEventListener('change', () => {
            uploadFiles(fileInput.files);
            fileInput.value = '';
        });
        dropzone.addEventListener('dragover', event => {
            event.preventDefault();
            dropzone.classList.add('is-dragover');
        });
        dropzone.addEventListener('dragleave', () => {
            dropzone.classList.remove('is-dragover');
        });
        dropzone.addEventListener('drop', event => {
            event.preventDefault();
            dropzone.classList.remove('is-dragover');
            uploadFiles(event.dataTransfer && event.dataTransfer.files);
        });
        document.addEventListener('keydown', handleKeydown);

        if (!trimmedMerchantId) {
            showStatus('缺少商店代號，無法使用圖庫', 'error');
            dropzone.disabled = true;
            return;
        }
        dropzone.focus();
        loadAssets(0);
    });
}

/**
 * 在網址輸入框旁加「圖庫」按鈕；選圖後填入並觸發 input/change 事件，
 * 讓既有的草稿／預覽邏輯照常運作。
 * @param {HTMLInputElement} urlInput
 * @param {{ getMerchantId: () => string, title?: string }} options
 */
export function attachAssetPicker(urlInput, { getMerchantId, title }) {
    if (!urlInput || urlInput.dataset.assetPicker === '1') {
        return;
    }
    urlInput.dataset.assetPicker = '1';

    const inputRow = createElement('span', 'ap-input-row');
    urlInput.parentNode.insertBefore(inputRow, urlInput);
    inputRow.append(urlInput);

    const openPickerButton = createButton(
        'ap-btn ap-btn--ghost ap-attach-btn',
        '圖庫'
    );
    openPickerButton.setAttribute('aria-label', '從圖庫選擇或上傳圖片');
    openPickerButton.addEventListener('click', async () => {
        const selectedUrl = await openAssetPicker({
            merchantId: getMerchantId(),
            title,
        });
        if (selectedUrl) {
            urlInput.value = selectedUrl;
            urlInput.dispatchEvent(new Event('input', { bubbles: true }));
            urlInput.dispatchEvent(new Event('change', { bubbles: true }));
        }
    });
    inputRow.append(openPickerButton);
}
