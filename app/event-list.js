// app/event-list.js
// 使用一個標記來防止重複初始化
let isInitialized = false;

// 在檔案最上方引入 CSS
import './css/common.css';
import './css/event-list.css';
import './css/admin-page.css';
import ActiveStatusKeeper from './js/active-keeper.js';
import { ensureTotpSession, getTotpToken } from './js/totp-guard.js';

// 儲存事件列表狀態
const SHOW_INACTIVE_STORAGE_KEY = 'eventList.showInactive';

const EVENT_STATUS = {
    INACTIVE: 0,
    ACTIVE: 1,
    PAUSE: 2,
};

let eventListState = {
    events: [],
    isLoading: false,
    merchantId: null,
    editingEvent: null,
    showInactive: localStorage.getItem(SHOW_INACTIVE_STORAGE_KEY) === '1',
};

const DONATION_TYPE = {
    ECPAY: 1,
    YOUTUBE_SUPER_CHAT: 2,
    PAYUNI: 3,
    OPAY: 4,
    LARGE_CROWDFUNDING: 5,
};

/** 寫入 API 需帶 TOTP session token */
function buildAuthHeaders(extra = {}) {
    const headers = { ...extra };
    const token = getTotpToken(eventListState.merchantId);
    if (token) {
        headers['X-TOTP-Token'] = token;
    }
    return headers;
}

function formatDonationTypeLabel(type) {
    const n = Number(type);
    if (n === DONATION_TYPE.YOUTUBE_SUPER_CHAT) return 'YouTube';
    if (n === DONATION_TYPE.PAYUNI) return 'PAYUNi';
    if (n === DONATION_TYPE.OPAY) return '歐付寶';
    if (n === DONATION_TYPE.ECPAY) return '綠界';
    if (n === DONATION_TYPE.LARGE_CROWDFUNDING) return '大型募資';
    return '—';
}

/** 台灣時間 YYYY-MM-DD HH:mm（與 donate-list 時區邏輯一致） */
function formatDonationDateTime(isoString) {
    if (!isoString) return '—';
    const date = new Date(isoString);
    if (Number.isNaN(date.getTime())) return '—';
    const taiwan = new Date(date.getTime() + 8 * 60 * 60 * 1000);
    const y = taiwan.getUTCFullYear();
    const m = String(taiwan.getUTCMonth() + 1).padStart(2, '0');
    const day = String(taiwan.getUTCDate()).padStart(2, '0');
    const h = String(taiwan.getUTCHours()).padStart(2, '0');
    const min = String(taiwan.getUTCMinutes()).padStart(2, '0');
    return `${y}-${m}-${day} ${h}:${min}`;
}

function handleDonationsDrawerEscape(e) {
    if (e.key === 'Escape') {
        closeDonationsDrawer();
    }
}

async function initializeEventList() {
    if (isInitialized) {
        console.log('Event list already initialized');
        return;
    }

    function getQueryParam(name) {
        const url = new URL(window.location.href);
        return url.searchParams.get(name);
    }

    isInitialized = true;
    console.log('Initializing event list...');

    const urlMerchantId = getQueryParam('merchantId');
    const merchantId = urlMerchantId || localStorage.getItem('merchantId');

    if (merchantId === 'null' || merchantId === null) {
        console.error('No merchant ID found');
        showError('找不到商戶 ID，請重新登入');
        return;
    }

    const totpOk = await ensureTotpSession(merchantId);
    if (!totpOk) return;

    eventListState.merchantId = merchantId;

    // 綁定事件監聽器
    bindEventListeners();

    try {
        await loadEventList(merchantId);
    } catch (error) {
        console.error('初始化失敗:', error);
        showError('初始化失敗，請重新整理頁面');
    }
}

function bindEventListeners() {
    const homeBtn = document.getElementById('homeBtn');
    const refreshBtn = document.getElementById('refreshBtn');
    const createBtn = document.getElementById('createBtn');
    const closeModal = document.getElementById('closeModal');
    const cancelBtn = document.getElementById('cancelBtn');
    const createForm = document.getElementById('createEventForm');
    const showInactiveToggle = document.getElementById('showInactiveToggle');

    if (showInactiveToggle) {
        showInactiveToggle.checked = eventListState.showInactive;
        showInactiveToggle.addEventListener('change', handleToggleShowInactive);
    }

    bindEditEventModal();

    if (homeBtn) {
        homeBtn.addEventListener('click', handleGoHome);
    }

    if (refreshBtn) {
        refreshBtn.addEventListener('click', handleRefresh);
    }

    if (createBtn) {
        createBtn.addEventListener('click', handleShowCreateModal);
    }

    if (closeModal) {
        closeModal.addEventListener('click', handleHideCreateModal);
    }

    if (cancelBtn) {
        cancelBtn.addEventListener('click', handleHideCreateModal);
    }

    if (createForm) {
        createForm.addEventListener('submit', handleCreateEvent);
    }

    const modal = document.getElementById('createModal');
    if (modal) {
        modal.addEventListener('click', e => {
            if (e.target === modal) {
                handleHideCreateModal();
            }
        });
    }

    bindDonationsDrawer();
}

function bindDonationsDrawer() {
    const overlay = document.getElementById('donationsDrawer');
    const closeBtn = document.getElementById('donationsDrawerClose');
    if (overlay && closeBtn) {
        closeBtn.addEventListener('click', () => {
            closeDonationsDrawer();
        });
        overlay.addEventListener('click', e => {
            if (e.target === overlay) {
                closeDonationsDrawer();
            }
        });
    }
}

function openDonationsDrawer() {
    const overlay = document.getElementById('donationsDrawer');
    if (!overlay) return;
    overlay.classList.add('donations-drawer-overlay--open');
    overlay.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', handleDonationsDrawerEscape);
    closeBtnFocus();
}

function closeBtnFocus() {
    const closeBtn = document.getElementById('donationsDrawerClose');
    if (closeBtn) {
        closeBtn.focus();
    }
}

function closeDonationsDrawer() {
    const overlay = document.getElementById('donationsDrawer');
    if (!overlay) return;
    overlay.classList.remove('donations-drawer-overlay--open');
    overlay.setAttribute('aria-hidden', 'true');
    document.body.style.overflow = '';
    document.removeEventListener('keydown', handleDonationsDrawerEscape);
}

async function loadDonationsIntoDrawer(merchantId, startDate, endDate) {
    const loading = document.getElementById('donationsDrawerLoading');
    const errorEl = document.getElementById('donationsDrawerError');
    const emptyEl = document.getElementById('donationsDrawerEmpty');
    const tableWrap = document.getElementById('donationsDrawerTableWrap');
    const tbody = document.getElementById('donationsDrawerRows');
    const rangeEl = document.getElementById('donationsDrawerRange');

    if (rangeEl) {
        rangeEl.textContent = `期間：${startDate} ～ ${endDate}（商店 ${merchantId}）`;
    }
    if (loading) loading.style.display = 'block';
    if (errorEl) {
        errorEl.style.display = 'none';
        errorEl.textContent = '';
    }
    if (emptyEl) emptyEl.style.display = 'none';
    if (tableWrap) tableWrap.style.display = 'none';
    if (tbody) tbody.innerHTML = '';

    const path =
        `/api/v1/comme/ecpay/donations` +
        `/startDate=${encodeURIComponent(startDate)}` +
        `/endDate=${encodeURIComponent(endDate)}` +
        `/id=${encodeURIComponent(merchantId)}`;

    try {
        const response = await fetch(path, {
            headers: buildAuthHeaders(),
        });
        if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
        }
        const donations = await response.json();
        const list = Array.isArray(donations) ? donations : [];

        if (loading) loading.style.display = 'none';

        if (list.length === 0) {
            if (emptyEl) emptyEl.style.display = 'flex';
            return;
        }

        if (tbody) {
            tbody.innerHTML = list
                .map(d => {
                    const name = escapeHtml(d.name || '');
                    const cost = Number(d.cost) || 0;
                    const msg = escapeHtml(d.message || '');
                    const typeLabel = escapeHtml(
                        formatDonationTypeLabel(d.type)
                    );
                    const dt = escapeHtml(
                        formatDonationDateTime(d.created_at || d.createdAt)
                    );
                    return `<tr>
                        <td>${name || '—'}</td>
                        <td class="col-amount">${cost.toLocaleString()}</td>
                        <td class="col-message">${msg || '—'}</td>
                        <td>${typeLabel}</td>
                        <td class="col-datetime">${dt}</td>
                    </tr>`;
                })
                .join('');
        }
        if (tableWrap) tableWrap.style.display = 'block';
    } catch (err) {
        console.error(err);
        if (loading) loading.style.display = 'none';
        if (errorEl) {
            errorEl.textContent = '載入斗內紀錄失敗，請稍後再試';
            errorEl.style.display = 'block';
        }
    }
}

async function loadEventList(merchantId) {
    if (eventListState.isLoading) return;

    eventListState.isLoading = true;
    showLoading(true);
    hideError();

    try {
        console.log(`Loading events for merchant ${merchantId}...`);
        // 已結束的活動只回給後台身分，所以要帶驗證資訊
        const query = eventListState.showInactive ? '?includeInactive=1' : '';
        const response = await fetch(
            `/api/v1/fundraising-events/merchantId=${encodeURIComponent(merchantId)}${query}`,
            { headers: buildAuthHeaders() }
        );

        if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`);
        }

        const events = await response.json();
        eventListState.events = Array.isArray(events) ? events : [];

        renderEventList(eventListState.events);
    } catch (error) {
        console.error('載入斗內活動列表失敗:', error);
        showError('載入斗內活動列表失敗，請稍後再試');
    } finally {
        eventListState.isLoading = false;
        showLoading(false);
    }
}

function renderEventList(events) {
    const eventListContainer = document.getElementById('eventList');

    if (!eventListContainer) {
        console.error('Event list container not found');
        return;
    }

    if (!events || events.length === 0) {
        eventListContainer.innerHTML = `
            <div class="empty-state">
                <p>${eventListState.showInactive ? '目前沒有斗內活動' : '目前沒有進行中的斗內活動'}</p>
            </div>
        `;
        return;
    }

    const eventListHTML = events.map(event => createEventCard(event)).join('');
    eventListContainer.innerHTML = eventListHTML;

    // 綁定按鈕事件
    bindEventCardListeners();
}

// 建立事件卡片
function createEventCard(event) {
    const totalAmount = parseInt(event.totalAmount) || 0;
    const currentCost = parseInt(event.cost) || 0;
    const eventType = parseInt(event.type) || 1;

    let currentHealth, healthPercentage;

    if (eventType === 1) {
        currentHealth = Math.max(0, totalAmount - currentCost);
        healthPercentage =
            totalAmount > 0 ? (currentHealth / totalAmount) * 100 : 0;
    } else {
        currentHealth = Math.min(currentCost, totalAmount);
        healthPercentage =
            totalAmount > 0 ? (currentHealth / totalAmount) * 100 : 0;
    }

    const statusText =
        event.status === 1
            ? '進行中'
            : event.status === 2
              ? '已暫停'
              : '已結束';
    const statusClass =
        event.status === 1
            ? 'active'
            : event.status === 2
              ? 'pause'
              : 'inactive';
    const typeText = eventType === 1 ? '倒扣模式' : '累積模式';
    // 編輯／開啟／恢復都會打開同一個編輯視窗，需要活動的完整資訊
    const editDataAttrs = `
            data-merchant-id="${escapeHtml(String(event.merchantId || ''))}"
            data-event-id="${escapeHtml(String(event.id))}"
            data-event-name="${escapeHtml(event.eventName)}"
            data-start-date="${escapeHtml(toDateOnlyParam(event.startMonth))}"
            data-end-date="${escapeHtml(toDateOnlyParam(event.endMonth))}"
            data-status="${escapeHtml(String(event.status))}"`;

    return `
        <div class="event-card" data-event-id="${event.id}">
            <div class="event-header">
                <h3 class="event-name">${escapeHtml(event.eventName)}</h3>
                <div class="event-status ${statusClass}">${statusText}</div>
            </div>
            
            <div class="event-info">
                <div class="event-type">${typeText}</div>
                <div class="event-dates">
                    <span>開始：${formatDate(event.startMonth)}</span>
                    <span>結束：${formatDate(event.endMonth)}</span>
                </div>
            </div>
            
            <div class="event-progress">
                <div class="progress-bar">
                    <div class="progress-fill" style="width: ${healthPercentage}%"></div>
                </div>
                <div class="progress-text">
                    ${currentHealth.toLocaleString()} / ${totalAmount.toLocaleString()}
                    (${healthPercentage.toFixed(1)}%)
                </div>
            </div>
            
            ${event.description ? `<div class="event-description">${escapeHtml(event.description)}</div>` : ''}
            
            <div class="event-actions">
                <button class="btn btn-primary view-event-btn" 
                        data-merchant-id="${event.merchantId}" 
                        data-event-id="${event.id}">
                    查看
                </button>
                <button class="btn btn-secondary view-donations-btn" 
                        type="button"
                        data-merchant-id="${escapeHtml(String(event.merchantId || ''))}" 
                        data-start-date="${escapeHtml(toDateOnlyParam(event.startMonth))}"
                        data-end-date="${escapeHtml(toDateOnlyParam(event.endMonth))}">
                    查看斗內
                </button>
                <button class="btn btn-secondary edit-event-btn" ${editDataAttrs}>
                    編輯
                </button>
                ${
                    event.status === 1
                        ? `
    <button class="btn btn-warning pause-event-btn" 
            data-merchant-id="${event.merchantId}" 
            data-event-id="${event.id}">
        暫停活動
    </button>
    <button class="btn btn-danger disable-event-btn" 
            data-merchant-id="${event.merchantId}" 
            data-event-id="${event.id}">
        關閉活動
    </button>
    `
                        : event.status === 2
                          ? `
    <button class="btn btn-success resume-event-btn" ${editDataAttrs}>
        恢復活動
    </button>
    <button class="btn btn-danger disable-event-btn" 
            data-merchant-id="${event.merchantId}" 
            data-event-id="${event.id}">
        關閉活動
    </button>
    `
                          : `
    <button class="btn btn-secondary enable-event-btn" ${editDataAttrs}>
        開啟活動
    </button>
    <button class="btn btn-secondary" disabled>
        已關閉
    </button>
    `
                }
            </div>
        </div>
    `;
}

// 綁定事件卡片按鈕監聽器
function bindEventCardListeners() {
    const viewEventBtns = document.querySelectorAll('.view-event-btn');
    const disableEventBtns = document.querySelectorAll('.disable-event-btn');
    const enableEventBtns = document.querySelectorAll('.enable-event-btn');
    const pauseEventBtns = document.querySelectorAll('.pause-event-btn');
    const resumeEventBtns = document.querySelectorAll('.resume-event-btn');
    const editEventBtns = document.querySelectorAll('.edit-event-btn');
    const viewDonationsBtns = document.querySelectorAll('.view-donations-btn');

    viewEventBtns.forEach(btn => {
        btn.addEventListener('click', handleViewEvent);
    });
    viewDonationsBtns.forEach(btn => {
        btn.addEventListener('click', handleViewDonations);
    });
    disableEventBtns.forEach(btn => {
        btn.addEventListener('click', handleDisableEvent);
    });
    // 開啟已關閉的活動 = 打開編輯視窗並預設勾選「儲存後開啟」
    enableEventBtns.forEach(btn => {
        btn.addEventListener('click', e =>
            handleShowEditEventModal(e, { reopen: true })
        );
    });
    pauseEventBtns.forEach(btn => {
        btn.addEventListener('click', handlePauseEvent);
    });
    resumeEventBtns.forEach(btn => {
        btn.addEventListener('click', handleResumeEvent);
    });
    editEventBtns.forEach(btn => {
        btn.addEventListener('click', e => handleShowEditEventModal(e));
    });
}

// 處理查看事件
function handleViewEvent(event) {
    const merchantId = event.target.getAttribute('data-merchant-id');
    const eventId = event.target.getAttribute('data-event-id');

    if (merchantId && eventId) {
        const eventUrl = `event.html?merchantId=${encodeURIComponent(merchantId)}&id=${encodeURIComponent(eventId)}`;
        window.open(eventUrl, '_blank');
    }
}

async function handleViewDonations(clickEvent) {
    const btn = clickEvent.currentTarget;
    const merchantId = btn.getAttribute('data-merchant-id');
    const startDate = btn.getAttribute('data-start-date');
    const endDate = btn.getAttribute('data-end-date');
    if (!merchantId || !startDate || !endDate) {
        return;
    }
    openDonationsDrawer();
    await loadDonationsIntoDrawer(merchantId, startDate, endDate);
}

// 處理重新整理
async function handleRefresh() {
    if (eventListState.merchantId) {
        await loadEventList(eventListState.merchantId);
    }
}

// 顯示新增活動彈出視窗
function handleShowCreateModal() {
    const modal = document.getElementById('createModal');
    const form = document.getElementById('createEventForm');

    if (modal && form) {
        form.reset();

        const today = new Date();
        const nextMonth = new Date(
            today.getFullYear(),
            today.getMonth() + 1,
            today.getDate()
        );

        document.getElementById('startMonth').value = formatDateForInput(today);
        document.getElementById('endMonth').value =
            formatDateForInput(nextMonth);
        document.getElementById('totalAmount').value = '1500';

        modal.style.display = 'flex';

        setTimeout(() => {
            document.getElementById('eventName').focus();
        }, 100);
    }
}

// 隱藏新增活動彈出視窗
function handleHideCreateModal() {
    const modal = document.getElementById('createModal');
    if (modal) {
        modal.style.display = 'none';
    }
}

// 處理新增活動
async function handleCreateEvent(event) {
    event.preventDefault();

    if (eventListState.isLoading) return;

    const form = event.target;
    const formData = new FormData(form);

    const eventData = {
        merchantId: eventListState.merchantId,
        eventName: formData.get('eventName').trim(),
        type: parseInt(formData.get('type')),
        startMonth: formData.get('startMonth'),
        endMonth: formData.get('endMonth'),
        totalAmount: parseInt(formData.get('totalAmount')),
    };

    // 如果有描述就加入
    const description = formData.get('description').trim();
    if (description) {
        eventData.description = description;
    }

    // 驗證資料
    if (!validateEventData(eventData)) {
        return;
    }

    try {
        eventListState.isLoading = true;
        const submitBtn = document.getElementById('submitBtn');
        if (submitBtn) {
            submitBtn.disabled = true;
            submitBtn.textContent = '建立中...';
        }

        console.log('Creating event:', eventData);
        const response = await fetch('/api/v1/fundraising-events', {
            method: 'POST',
            headers: buildAuthHeaders({
                'Content-Type': 'application/json',
            }),
            body: JSON.stringify(eventData),
        });

        if (!response.ok) {
            const errorData = await response.json().catch(() => ({}));
            throw new Error(
                errorData.message || `HTTP error! status: ${response.status}`
            );
        }

        const result = await response.json();
        console.log('Event created successfully:', result);

        // 關閉彈出視窗
        handleHideCreateModal();

        // 重新載入列表
        await loadEventList(eventListState.merchantId);

        showSuccess('活動建立成功！');
    } catch (error) {
        console.error('建立活動失敗:', error);
        showError(`建立活動失敗：${error.message}`);
    } finally {
        eventListState.isLoading = false;
        const submitBtn = document.getElementById('submitBtn');
        if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.textContent = '建立活動';
        }
    }
}

// 驗證活動資料
function validateEventData(eventData) {
    if (!eventData.eventName) {
        showError('請輸入活動名稱');
        return false;
    }

    if (eventData.eventName.length > 100) {
        showError('活動名稱不能超過 100 個字元');
        return false;
    }

    if (!eventData.totalAmount || eventData.totalAmount < 1) {
        showError('目標金額必須大於 0');
        return false;
    }

    if (!eventData.startMonth || !eventData.endMonth) {
        showError('請選擇開始和結束日期');
        return false;
    }

    const startDate = new Date(eventData.startMonth);
    const endDate = new Date(eventData.endMonth);

    if (endDate <= startDate) {
        showError('結束日期必須晚於開始日期');
        return false;
    }

    return true;
}

// 顯示載入狀態
function showLoading(show) {
    const loading = document.getElementById('loading');
    if (loading) {
        loading.style.display = show ? 'block' : 'none';
    }
}

// 顯示錯誤訊息
function showError(message) {
    const errorElement = document.getElementById('errorMessage');
    if (errorElement) {
        errorElement.textContent = message;
        errorElement.style.display = 'block';
    }
}

// 隱藏錯誤訊息
function hideError() {
    const errorElement = document.getElementById('errorMessage');
    if (errorElement) {
        errorElement.style.display = 'none';
    }
}

// 顯示成功訊息
function showSuccess(message) {
    const errorElement = document.getElementById('errorMessage');
    if (errorElement) {
        errorElement.textContent = message;
        errorElement.style.display = 'block';
        errorElement.style.backgroundColor = '#e8f5e8';
        errorElement.style.color = '#2e7d32';
        errorElement.style.borderLeftColor = '#4caf50';

        setTimeout(() => {
            hideError();
            errorElement.style.backgroundColor = '#ffebee';
            errorElement.style.color = '#c62828';
            errorElement.style.borderLeftColor = '#c62828';
        }, 3000);
    }
}

function formatDate(dateString) {
    if (!dateString) return '未設定';

    try {
        const date = new Date(dateString);
        return date.toLocaleDateString('zh-TW', {
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
        });
    } catch (error) {
        return '日期格式錯誤';
    }
}

/** 活動起迄轉成 YYYY-MM-DD，供「查看斗內」查詢 API */
function toDateOnlyParam(value) {
    if (value == null || value === '') return '';
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return '';
    return d.toISOString().slice(0, 10);
}

function formatDateForInput(date) {
    if (!date) return '';

    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');

    return `${year}-${month}-${day}`;
}

// HTML 轉義
function escapeHtml(text) {
    if (!text) return '';

    const map = {
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#039;',
    };

    return text.replace(/[&<>"']/g, m => map[m]);
}

async function handleDisableEvent(event) {
    const merchantId = event.target.getAttribute('data-merchant-id');
    const eventId = event.target.getAttribute('data-event-id');

    if (!merchantId || !eventId) return;

    const button = event.target;
    const originalText = button.textContent;

    try {
        button.disabled = true;
        button.textContent = '關閉中...';

        console.log(`Disabling event: ${eventId} for merchant: ${merchantId}`);

        const response = await fetch(
            `/api/v1/fundraising-events/id=${encodeURIComponent(eventId)}/merchantId=${encodeURIComponent(merchantId)}/status`,
            {
                method: 'PATCH',
                headers: buildAuthHeaders({
                    'Content-Type': 'application/json',
                }),
                body: JSON.stringify({
                    status: 0, // 設定為關閉狀態
                }),
            }
        );

        if (!response.ok) {
            const errorData = await response.json().catch(() => ({}));
            throw new Error(
                errorData.message || `HTTP error! status: ${response.status}`
            );
        }

        // 重新載入列表
        await loadEventList(eventListState.merchantId);

        showSuccess('活動已成功關閉！');
    } catch (error) {
        console.error('關閉活動失敗:', error);
        showError(`關閉活動失敗：${error.message}`);

        // 恢復按鈕狀態
        button.disabled = false;
        button.textContent = originalText;
    }
}

async function handlePauseEvent(event) {
    const merchantId = event.target.getAttribute('data-merchant-id');
    const eventId = event.target.getAttribute('data-event-id');

    if (!merchantId || !eventId) return;

    const button = event.target;
    const originalText = button.textContent;

    try {
        button.disabled = true;
        button.textContent = '暫停中...';

        console.log(`Pausing event: ${eventId} for merchant: ${merchantId}`);

        const response = await fetch(
            `/api/v1/fundraising-events/id=${encodeURIComponent(eventId)}/merchantId=${encodeURIComponent(merchantId)}/status/pause`,
            {
                method: 'PATCH',
                headers: buildAuthHeaders({
                    'Content-Type': 'application/json',
                }),
            }
        );

        if (!response.ok) {
            const errorData = await response.json().catch(() => ({}));
            throw new Error(
                errorData.message || `HTTP error! status: ${response.status}`
            );
        }

        // 重新載入列表
        await loadEventList(eventListState.merchantId);

        showSuccess('活動已成功暫停！');
    } catch (error) {
        console.error('暫停活動失敗:', error);
        showError(`暫停活動失敗：${error.message}`);

        // 恢復按鈕狀態
        button.disabled = false;
        button.textContent = originalText;
    }
}

async function handleResumeEvent(event) {
    const merchantId = event.target.getAttribute('data-merchant-id');
    const eventId = event.target.getAttribute('data-event-id');

    if (!merchantId || !eventId) return;

    // 暫停期間已經過了結束日：直接恢復會在一小時內被排程關掉，先讓使用者改日期
    if (!isEndDateInFuture(event.target.getAttribute('data-end-date'))) {
        handleShowEditEventModal(event, { reopen: true });
        return;
    }

    const button = event.target;
    const originalText = button.textContent;

    try {
        button.disabled = true;
        button.textContent = '恢復中...';

        console.log(`Resuming event: ${eventId} for merchant: ${merchantId}`);

        const response = await fetch(
            `/api/v1/fundraising-events/id=${encodeURIComponent(eventId)}/merchantId=${encodeURIComponent(merchantId)}/status/enable`,
            {
                method: 'PATCH',
                headers: buildAuthHeaders({
                    'Content-Type': 'application/json',
                }),
            }
        );

        if (!response.ok) {
            const errorData = await response.json().catch(() => ({}));
            throw new Error(
                errorData.error ||
                    errorData.message ||
                    `HTTP error! status: ${response.status}`
            );
        }

        // 重新載入列表
        await loadEventList(eventListState.merchantId);

        showSuccess('活動已成功恢復！');
    } catch (error) {
        console.error('恢復活動失敗:', error);
        showError(`恢復活動失敗：${error.message}`);

        // 恢復按鈕狀態
        button.disabled = false;
        button.textContent = originalText;
    }
}

// 切換「顯示已結束活動」
async function handleToggleShowInactive(event) {
    eventListState.showInactive = event.target.checked;
    localStorage.setItem(
        SHOW_INACTIVE_STORAGE_KEY,
        eventListState.showInactive ? '1' : '0'
    );
    if (eventListState.merchantId) {
        await loadEventList(eventListState.merchantId);
    }
}

/** 台灣時間的今天 YYYY-MM-DD，與後端 isEndDateInFuture 的判斷一致 */
function getTaipeiTodayDateOnly() {
    return new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/** YYYY-MM-DD 加減天數 */
function addDaysToDateOnly(dateOnly, days) {
    const date = new Date(`${dateOnly}T00:00:00.000Z`);
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
}

/** 結束日是否最早明天；早於此的活動一小時內就會被排程關掉 */
function isEndDateInFuture(endDateOnly) {
    return Boolean(endDateOnly) && endDateOnly > getTaipeiTodayDateOnly();
}

function bindEditEventModal() {
    const modal = document.getElementById('editEventModal');
    const closeBtn = document.getElementById('closeEditEventModal');
    const cancelBtn = document.getElementById('cancelEditEventBtn');
    const form = document.getElementById('editEventForm');
    const reopenInput = document.getElementById('editReopen');

    if (closeBtn) {
        closeBtn.addEventListener('click', handleHideEditEventModal);
    }
    if (cancelBtn) {
        cancelBtn.addEventListener('click', handleHideEditEventModal);
    }
    if (form) {
        form.addEventListener('submit', handleEditEvent);
    }
    if (reopenInput) {
        reopenInput.addEventListener('change', updateEditEndMonthHint);
    }
    if (modal) {
        modal.addEventListener('click', e => {
            if (e.target === modal) {
                handleHideEditEventModal();
            }
        });
    }
}

/**
 * 結束日期的提示與可選範圍：
 * 儲存後仍是進行中／暫停中的活動，結束日最早要是明天，否則一小時內就會被排程關掉；
 * 已關閉又不開啟的活動只是修正紀錄，不限制。
 */
function updateEditEndMonthHint() {
    const editing = eventListState.editingEvent;
    const endInput = document.getElementById('editEndMonth');
    const hint = document.getElementById('editEndMonthHint');
    const reopenInput = document.getElementById('editReopen');
    if (!editing || !endInput || !hint) return;

    const reopen = Boolean(reopenInput && reopenInput.checked);
    const staysOpen = reopen || editing.status !== EVENT_STATUS.INACTIVE;

    endInput.min = staysOpen
        ? addDaysToDateOnly(getTaipeiTodayDateOnly(), 1)
        : addDaysToDateOnly(editing.startDate, 1);

    if (staysOpen && !isEndDateInFuture(editing.originalEndDate)) {
        hint.textContent = '這個活動已經過了結束日期，要繼續使用請把結束日期延到明天以後。';
    } else if (staysOpen) {
        hint.textContent = '結束日期最早要是明天。';
    } else {
        hint.textContent = '';
    }
}

/**
 * 顯示編輯視窗。
 * @param {Event} event 按鈕的 click 事件，按鈕上帶有活動資訊
 * @param {{ reopen?: boolean }} [options] reopen：預設勾選「儲存後開啟活動」
 */
function handleShowEditEventModal(event, { reopen = false } = {}) {
    const button = event.target;
    const merchantId = button.getAttribute('data-merchant-id');
    const eventId = button.getAttribute('data-event-id');
    if (!merchantId || !eventId) return;

    const status = Number(button.getAttribute('data-status'));
    const editing = {
        merchantId,
        eventId,
        status,
        originalName: button.getAttribute('data-event-name') || '',
        startDate: button.getAttribute('data-start-date') || '',
        originalEndDate: button.getAttribute('data-end-date') || '',
    };
    eventListState.editingEvent = editing;

    const modal = document.getElementById('editEventModal');
    const nameInput = document.getElementById('editEventName');
    const endInput = document.getElementById('editEndMonth');
    const reopenRow = document.getElementById('editReopenRow');
    const reopenInput = document.getElementById('editReopen');
    if (!modal || !nameInput || !endInput) return;

    nameInput.value = editing.originalName;
    endInput.value = editing.originalEndDate;

    // 進行中的活動不需要「開啟」；其他狀態才顯示勾選
    const canReopen = status !== EVENT_STATUS.ACTIVE;
    if (reopenRow) {
        reopenRow.style.display = canReopen ? 'inline-flex' : 'none';
    }
    if (reopenInput) {
        reopenInput.checked = canReopen && reopen;
    }
    updateEditEndMonthHint();

    hideError();
    modal.style.display = 'flex';
    setTimeout(() => {
        // 要開啟但結束日已過期：直接讓使用者改日期
        if (reopen && !isEndDateInFuture(editing.originalEndDate)) {
            endInput.focus();
            return;
        }
        nameInput.focus();
        nameInput.select();
    }, 100);
}

function handleHideEditEventModal() {
    const modal = document.getElementById('editEventModal');
    if (modal) {
        modal.style.display = 'none';
    }
    eventListState.editingEvent = null;
}

// 送出編輯：只送有變動的欄位
async function handleEditEvent(event) {
    event.preventDefault();

    const editing = eventListState.editingEvent;
    if (!editing || eventListState.isLoading) return;

    const eventName = document.getElementById('editEventName').value.trim();
    const endMonth = document.getElementById('editEndMonth').value;
    const reopenInput = document.getElementById('editReopen');
    const reopen = Boolean(
        reopenInput &&
            reopenInput.checked &&
            editing.status !== EVENT_STATUS.ACTIVE
    );

    if (!eventName) {
        showError('請輸入活動名稱');
        return;
    }
    if (eventName.length > 100) {
        showError('活動名稱不能超過 100 個字元');
        return;
    }
    if (!endMonth) {
        showError('請選擇結束日期');
        return;
    }
    if (endMonth <= editing.startDate) {
        showError('結束日期必須晚於開始日期');
        return;
    }

    const nameChanged = eventName !== editing.originalName;
    const endChanged = endMonth !== editing.originalEndDate;
    const staysOpen = reopen || editing.status !== EVENT_STATUS.INACTIVE;
    if (staysOpen && (endChanged || reopen) && !isEndDateInFuture(endMonth)) {
        showError('結束日期最早要是明天');
        return;
    }

    if (!nameChanged && !endChanged && !reopen) {
        handleHideEditEventModal();
        return;
    }

    const body = {};
    if (nameChanged) body.eventName = eventName;
    if (endChanged) body.endMonth = endMonth;
    if (reopen) body.reopen = true;

    const { merchantId, eventId } = editing;
    const submitBtn = document.getElementById('submitEditEventBtn');

    try {
        eventListState.isLoading = true;
        if (submitBtn) {
            submitBtn.disabled = true;
            submitBtn.textContent = '儲存中...';
        }

        const response = await fetch(
            `/api/v1/fundraising-events/id=${encodeURIComponent(eventId)}/merchantId=${encodeURIComponent(merchantId)}`,
            {
                method: 'PATCH',
                headers: buildAuthHeaders({
                    'Content-Type': 'application/json',
                }),
                body: JSON.stringify(body),
            }
        );

        if (!response.ok) {
            const errorData = await response.json().catch(() => ({}));
            throw new Error(
                errorData.error ||
                    errorData.message ||
                    `HTTP error! status: ${response.status}`
            );
        }

        handleHideEditEventModal();
        // loadEventList 在 isLoading 時會直接略過，先解除再重新載入
        eventListState.isLoading = false;
        await loadEventList(eventListState.merchantId);

        showSuccess(reopen ? '活動已更新並重新開啟！' : '活動已更新！');
    } catch (error) {
        console.error('更新活動失敗:', error);
        showError(`更新活動失敗：${error.message}`);
    } finally {
        eventListState.isLoading = false;
        if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.textContent = '儲存';
        }
    }
}

// 只有在 DOMContentLoaded 時初始化一次
document.addEventListener('DOMContentLoaded', initializeEventList, {
    once: true,
});
