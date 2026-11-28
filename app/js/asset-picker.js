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

const PAGE_SIZE = 30;

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) {
        node.className = className;
    }
    if (text != null) {
        node.textContent = text;
    }
    return node;
}

function formatBytes(bytes) {
    if (bytes >= 1024 * 1024) {
        return (bytes / 1024 / 1024).toFixed(1) + ' MB';
    }
    return Math.max(1, Math.round(bytes / 1024)) + ' KB';
}

/**
 * @param {{ merchantId: string, title?: string }} options
 * @returns {Promise<string|null>}
 */
export function openAssetPicker({ merchantId, title = '選擇圖片' }) {
    return new Promise(resolve => {
        const mid = String(merchantId || '').trim();
        const previousFocus = document.activeElement;

        let items = [];
        let total = 0;
        let selectedId = null;
        let busy = false;

        // ---------- 結構 ----------
        const backdrop = el('div', 'ap-backdrop');
        const dialog = el('div', 'ap-dialog');
        dialog.setAttribute('role', 'dialog');
        dialog.setAttribute('aria-modal', 'true');
        dialog.setAttribute('aria-labelledby', 'apTitle');

        const header = el('div', 'ap-header');
        const heading = el('h2', 'ap-title', title);
        heading.id = 'apTitle';
        const closeBtn = el('button', 'ap-icon-btn', '×');
        closeBtn.type = 'button';
        closeBtn.setAttribute('aria-label', '關閉');
        header.append(heading, closeBtn);

        const fileInput = el('input');
        fileInput.type = 'file';
        fileInput.accept = ACCEPT_IMAGE_TYPES;
        fileInput.multiple = true;
        fileInput.hidden = true;

        const dropzone = el('button', 'ap-dropzone');
        dropzone.type = 'button';
        dropzone.append(
            el('span', 'ap-dropzone-main', '點擊或拖曳圖片到這裡上傳'),
            el('span', 'ap-dropzone-sub', 'PNG／JPG／GIF／WebP，單張 5MB 以內')
        );

        const status = el('p', 'ap-status');
        status.setAttribute('role', 'status');
        status.setAttribute('aria-live', 'polite');

        const usage = el('p', 'ap-usage');
        const grid = el('ul', 'ap-grid');
        grid.setAttribute('aria-label', '我的圖庫');
        const moreBtn = el(
            'button',
            'ap-btn ap-btn--ghost ap-more',
            '載入更多'
        );
        moreBtn.type = 'button';
        moreBtn.hidden = true;

        const footer = el('div', 'ap-footer');
        const deleteBtn = el('button', 'ap-btn ap-btn--danger', '刪除');
        deleteBtn.type = 'button';
        deleteBtn.disabled = true;
        const spacer = el('span', 'ap-spacer');
        const cancelBtn = el('button', 'ap-btn ap-btn--ghost', '取消');
        cancelBtn.type = 'button';
        const confirmBtn = el('button', 'ap-btn ap-btn--primary', '使用這張');
        confirmBtn.type = 'button';
        confirmBtn.disabled = true;
        footer.append(deleteBtn, spacer, cancelBtn, confirmBtn);

        const body = el('div', 'ap-body');
        body.append(dropzone, status, usage, grid, moreBtn);
        dialog.append(header, body, footer, fileInput);
        backdrop.append(dialog);
        document.body.append(backdrop);
        document.body.classList.add('ap-lock');

        // ---------- 狀態 ----------
        function setStatus(message, kind = '') {
            status.textContent = message || '';
            status.dataset.kind = kind;
        }

        function selectedAsset() {
            return items.find(a => a.id === selectedId) || null;
        }

        function updateFooter() {
            const has = Boolean(selectedAsset());
            confirmBtn.disabled = !has || busy;
            deleteBtn.disabled = !has || busy;
        }

        function renderUsage(u) {
            if (!u) {
                usage.textContent = '';
                return;
            }
            usage.textContent = `已使用 ${u.count}／${u.maxCount} 張，${formatBytes(u.bytes)}／${formatBytes(u.maxBytes)}`;
        }

        function renderGrid() {
            grid.replaceChildren();
            if (items.length === 0) {
                grid.append(el('li', 'ap-empty', '圖庫還是空的，先上傳一張吧'));
            }
            for (const asset of items) {
                const li = el('li', 'ap-cell');
                const btn = el('button', 'ap-thumb');
                btn.type = 'button';
                btn.setAttribute(
                    'aria-pressed',
                    String(asset.id === selectedId)
                );
                btn.title = asset.originalName || '';
                const img = el('img');
                img.src = asset.url;
                img.alt = asset.originalName || '圖片';
                img.loading = 'lazy';
                img.decoding = 'async';
                btn.append(img);
                btn.addEventListener('click', () => {
                    selectedId = asset.id;
                    renderGrid();
                    updateFooter();
                });
                btn.addEventListener('dblclick', () => finish(asset.url));
                li.append(btn);
                grid.append(li);
            }
            moreBtn.hidden = items.length >= total;
        }

        async function loadPage(offset) {
            try {
                const result = await listAssets(mid, {
                    limit: PAGE_SIZE,
                    offset,
                });
                items =
                    offset === 0 ? result.items : items.concat(result.items);
                total = result.total;
                renderUsage(result.usage);
                renderGrid();
            } catch (error) {
                setStatus(error.message, 'error');
            }
        }

        async function handleFiles(fileList) {
            const files = Array.from(fileList || []);
            if (files.length === 0 || busy) {
                return;
            }
            busy = true;
            updateFooter();
            let lastId = null;
            let failed = 0;
            for (let i = 0; i < files.length; i++) {
                const file = files[i];
                const invalid = validateImageFile(file);
                if (invalid) {
                    failed++;
                    setStatus(`${file.name}：${invalid}`, 'error');
                    continue;
                }
                setStatus(`上傳中 ${i + 1}／${files.length}：${file.name}`);
                try {
                    const { asset } = await uploadAsset(mid, file);
                    lastId = asset.id;
                } catch (error) {
                    failed++;
                    setStatus(`${file.name}：${error.message}`, 'error');
                }
            }
            busy = false;
            await loadPage(0);
            if (lastId) {
                selectedId = lastId;
                renderGrid();
            }
            if (!failed) {
                setStatus('上傳完成', 'ok');
            }
            updateFooter();
        }

        async function handleDelete() {
            const asset = selectedAsset();
            if (!asset || busy) {
                return;
            }
            if (
                !window.confirm(
                    '確定刪除這張圖片？已使用這張圖的頁面會無法顯示。'
                )
            ) {
                return;
            }
            busy = true;
            updateFooter();
            try {
                await deleteAsset(mid, asset.id);
                selectedId = null;
                setStatus('已刪除', 'ok');
                await loadPage(0);
            } catch (error) {
                setStatus(error.message, 'error');
            }
            busy = false;
            updateFooter();
        }

        function finish(url) {
            document.removeEventListener('keydown', onKeydown);
            document.body.classList.remove('ap-lock');
            backdrop.remove();
            if (previousFocus && typeof previousFocus.focus === 'function') {
                previousFocus.focus();
            }
            resolve(url || null);
        }

        function onKeydown(event) {
            if (event.key === 'Escape') {
                finish(null);
            }
        }

        // ---------- 事件 ----------
        closeBtn.addEventListener('click', () => finish(null));
        cancelBtn.addEventListener('click', () => finish(null));
        backdrop.addEventListener('mousedown', event => {
            if (event.target === backdrop) {
                finish(null);
            }
        });
        confirmBtn.addEventListener('click', () => {
            const asset = selectedAsset();
            if (asset) {
                finish(asset.url);
            }
        });
        deleteBtn.addEventListener('click', handleDelete);
        moreBtn.addEventListener('click', () => loadPage(items.length));
        dropzone.addEventListener('click', () => fileInput.click());
        fileInput.addEventListener('change', () => {
            handleFiles(fileInput.files);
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
            handleFiles(event.dataTransfer && event.dataTransfer.files);
        });
        document.addEventListener('keydown', onKeydown);

        if (!mid) {
            setStatus('缺少商店代號，無法使用圖庫', 'error');
            dropzone.disabled = true;
            return;
        }
        dropzone.focus();
        loadPage(0);
    });
}

/**
 * 在網址輸入框旁加「圖庫」按鈕；選圖後填入並觸發 input/change 事件，
 * 讓既有的草稿／預覽邏輯照常運作。
 * @param {HTMLInputElement} input
 * @param {{ getMerchantId: () => string, title?: string }} options
 */
export function attachAssetPicker(input, { getMerchantId, title }) {
    if (!input || input.dataset.assetPicker === '1') {
        return;
    }
    input.dataset.assetPicker = '1';

    const wrap = el('span', 'ap-input-row');
    input.parentNode.insertBefore(wrap, input);
    wrap.append(input);

    const btn = el('button', 'ap-btn ap-btn--ghost ap-attach-btn', '圖庫');
    btn.type = 'button';
    btn.setAttribute('aria-label', '從圖庫選擇或上傳圖片');
    btn.addEventListener('click', async () => {
        const url = await openAssetPicker({
            merchantId: getMerchantId(),
            title,
        });
        if (url) {
            input.value = url;
            input.dispatchEvent(new Event('input', { bubbles: true }));
            input.dispatchEvent(new Event('change', { bubbles: true }));
        }
    });
    wrap.append(btn);
}
