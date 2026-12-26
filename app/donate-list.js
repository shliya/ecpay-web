// app/donate-list.js
// 使用一個標記來防止重複初始化
let isInitialized = false;

// 在檔案最上方引入 CSS
import './css/common.css';
import './css/list.css';
import './css/list-ticket.css';
import ActiveStatusKeeper from './js/active-keeper.js';
import { signOutAll } from './js/auth-logout.js';

// 儲存動畫狀態
let donationScrollState = {
    inner: null,
    cardCount: 0,
    animationStarted: false,
    lastData: [],
};
let donationSourceData = [];
const DONATION_TYPES_QUERY_PARAM = 'donationTypes';
/** 網址帶 hideMessage=1 時只顯示名字與金額，不顯示留言（由後台工具列的開關產生） */
const HIDE_MESSAGE_QUERY_PARAM = 'hideMessage';
const AMOUNT_ONLY_CLASS = 'donation-list--amount-only';

/**
 * 卡片樣式（網址參數 style，由後台工具列的「樣式」下拉選單產生）：
 *   chest  像素寶箱，直式排列（預設，未帶參數的舊網址都是這個）
 *   ticket 票券，橫式排列
 */
const STYLE_QUERY_PARAM = 'style';
const DONATION_LIST_STYLE = {
    CHEST: 'chest',
    TICKET: 'ticket',
};
let currentListStyle = DONATION_LIST_STYLE.CHEST;

const DONATION_TYPE = {
    ECPAY: 1,
    YOUTUBE_SUPER_CHAT: 2,
    PAYUNI: 3,
    OPAY: 4,
    LARGE_CROWDFUNDING: 5,
};

const donationTypeFilterState = {
    [DONATION_TYPE.ECPAY]: true,
    [DONATION_TYPE.YOUTUBE_SUPER_CHAT]: true,
    [DONATION_TYPE.PAYUNI]: true,
    [DONATION_TYPE.OPAY]: true,
    [DONATION_TYPE.LARGE_CROWDFUNDING]: true,
};

async function initializeApp() {
    if (isInitialized) {
        return;
    }

    function getQueryParam(name) {
        const url = new URL(window.location.href);
        return url.searchParams.get(name);
    }

    const logoutBtn = document.getElementById('logoutBtn');
    if (logoutBtn) {
        logoutBtn.addEventListener('click', () => {
            signOutAll();
        });
    }

    isInitialized = true;
    const urlId = getQueryParam('id');
    const urlMerchantId = getQueryParam('merchantId');
    const merchantId = urlMerchantId || localStorage.getItem('merchantId');

    if (!merchantId || merchantId === 'null') {
        window.location.href = '/login.html';
        return;
    }

    syncDonationTypeFilterStateFromUrl();
    applyMessageVisibilityFromUrl();
    applyListStyleFromUrl();

    try {
        const checkResponse = await fetch(
            `/api/v1/comme/ecpay/check-merchant/id=${merchantId}`
        );
        const checkResult = await checkResponse.json();
        await loadDonations(merchantId);

        const activeKeeper = new ActiveStatusKeeper(merchantId, 3001, {
            onMessage(msg) {
                if (msg.type === 'new-donation') {
                    loadDonations(merchantId);
                }
            },
        });
        activeKeeper.connect();

        window.addEventListener('beforeunload', () => {
            activeKeeper.disconnect();
        });

        let updateInterval = setInterval(
            () => loadDonations(merchantId),
            10000
        );

        window.addEventListener('beforeunload', () => {
            if (updateInterval) clearInterval(updateInterval);
        });
    } catch (error) {
        console.error('初始化失敗:', error);
    }
}

async function loadDonations(merchantId) {
    try {
        const response = await fetch(
            `/api/v1/comme/ecpay/donations/public/id=${merchantId}`
        );
        const donations = await response.json();
        donationSourceData = Array.isArray(donations) ? donations : [];
        renderFilteredDonations();
    } catch (error) {
        console.error('載入斗內資料失敗:', error);
    }
}

function syncDonationTypeFilterStateFromUrl() {
    const url = new URL(window.location.href);
    const donationTypeParams = url.searchParams.get(DONATION_TYPES_QUERY_PARAM);
    if (!donationTypeParams) {
        return;
    }

    const selectedTypeSet = new Set(
        donationTypeParams
            .split(',')
            .map(value => Number(value.trim()))
            .filter(value => Number.isInteger(value))
    );
    const hasAnyValidType = selectedTypeSet.size > 0;
    if (!hasAnyValidType) {
        return;
    }

    Object.keys(donationTypeFilterState).forEach(typeKey => {
        const type = Number(typeKey);
        donationTypeFilterState[type] = selectedTypeSet.has(type);
    });
}

function applyMessageVisibilityFromUrl() {
    const url = new URL(window.location.href);
    const hideMessage = url.searchParams.get(HIDE_MESSAGE_QUERY_PARAM) === '1';
    document.body.classList.toggle(AMOUNT_ONLY_CLASS, hideMessage);
}

function applyListStyleFromUrl() {
    const url = new URL(window.location.href);
    const style = url.searchParams.get(STYLE_QUERY_PARAM);
    currentListStyle = Object.values(DONATION_LIST_STYLE).includes(style)
        ? style
        : DONATION_LIST_STYLE.CHEST;
    document.body.classList.add(`donation-style--${currentListStyle}`);
}

function getCardRenderer() {
    return currentListStyle === DONATION_LIST_STYLE.TICKET
        ? { create: createTicketCard, update: updateTicketCard }
        : { create: createDonationCard, update: updateDonationCard };
}

function renderFilteredDonations() {
    const filteredDonations = donationSourceData.filter(donation =>
        isDonationTypeEnabled(donation)
    );
    updateDonationList(filteredDonations);
}

function isDonationTypeEnabled(donation) {
    const donationType = Number(donation.type) || DONATION_TYPE.ECPAY;
    return Boolean(donationTypeFilterState[donationType]);
}

function ensureDonationListInnerContainer() {
    const donationList = document.getElementById('donationList');
    if (!donationList) {
        return null;
    }

    let inner = donationScrollState.inner;
    if (!inner || !donationList.contains(inner)) {
        inner = document.createElement('div');
        inner.className = 'donation-list-inner';
        donationList.appendChild(inner);
        donationScrollState.inner = inner;
    }

    return inner;
}

function updateDonationList(donations) {
    try {
        const inner = ensureDonationListInnerContainer();
        if (!inner) {
            return;
        }

        const renderer = getCardRenderer();
        const needRebuild =
            !inner || inner.children.length !== donations.length;

        if (needRebuild) {
            inner.innerHTML = '';

            donations.forEach((donation, index) => {
                inner.appendChild(renderer.create(donation, index));
            });

            donationScrollState.inner = inner;
            donationScrollState.cardCount = donations.length;
            donationScrollState.lastData = donations;
        } else {
            for (let i = 0; i < donations.length; i++) {
                renderer.update(inner.children[i], donations[i]);
            }
            donationScrollState.lastData = donations;
        }
    } catch (error) {
        console.error('更新畫面失敗:', error);
    }
}

function formatDate(dateString) {
    if (!dateString) return '';
    const date = new Date(dateString);
    const taiwanDate = new Date(date.getTime() + 8 * 60 * 60 * 1000);

    const year = taiwanDate.getUTCFullYear();
    const month = String(taiwanDate.getUTCMonth() + 1).padStart(2, '0');
    const day = String(taiwanDate.getUTCDate()).padStart(2, '0');
    const hours = String(taiwanDate.getUTCHours()).padStart(2, '0');
    const minutes = String(taiwanDate.getUTCMinutes()).padStart(2, '0');

    return `${year}-${month}-${day} ${hours}:${minutes}`;
}

// 建立卡片元素
function createDonationCard(donation, cardIndex = 0) {
    const amount = parseInt(donation.cost) || 0;
    const message = donation.message || '';
    const tier = getCustomTierClass(amount);
    const createdAt = formatDate(donation.created_at || '');

    const card = document.createElement('div');
    card.className = `custom-donation-card tier-${tier}`;
    const showTier7Drop = tier === 7 || (isTestTier7Mode() && cardIndex === 0);
    if (showTier7Drop) card.classList.add('tier-7-drop');

    // 建立上半部 Header (窄寶箱)
    const header = document.createElement('div');
    header.className = 'custom-donation-header';

    const idSpan = document.createElement('span');
    idSpan.className = 'custom-donation-id';
    idSpan.textContent = donation.name ? donation.name : 'ID匿名';

    const amountSpan = document.createElement('span');
    amountSpan.className = 'custom-donation-amount';
    amountSpan.textContent = formatAmount(amount);

    header.appendChild(idSpan);
    header.appendChild(amountSpan);

    // 建立下半部 Message (寬寶箱)
    const messageDiv = document.createElement('div');
    messageDiv.className = 'custom-donation-message';

    const messageContent = document.createElement('div');
    messageContent.className = 'message-content';
    messageContent.textContent = message;

    const timeSpan = document.createElement('div');
    timeSpan.className = 'custom-donation-time';
    timeSpan.textContent = createdAt;

    messageDiv.appendChild(messageContent);
    messageDiv.appendChild(timeSpan);

    card.appendChild(header);
    card.appendChild(messageDiv);

    return card;
}

// 更新現有卡片元素
function updateDonationCard(card, donation) {
    const amount = parseInt(donation.cost) || 0;
    const message = donation.message || '';
    const tier = getCustomTierClass(amount);
    const createdAt = formatDate(donation.created_at || '');

    // 更新外層 class 控制顏色
    card.className = `custom-donation-card tier-${tier}`;
    if (tier === 7) card.classList.add('tier-7-drop');

    const idEl = card.querySelector('.custom-donation-id');
    if (idEl) idEl.textContent = donation.name ? donation.name : 'ID匿名';

    const amountEl = card.querySelector('.custom-donation-amount');
    if (amountEl) amountEl.textContent = formatAmount(amount);

    const messageEl = card.querySelector('.message-content');
    if (messageEl) {
        messageEl.textContent = message;
    }

    const timeEl = card.querySelector('.custom-donation-time');
    if (timeEl) {
        timeEl.textContent = createdAt;
    }
}

// ---------- 票券樣式 ----------
// 左側票根顯示金額（依金額分級上色），右側顯示名字與留言；不顯示時間與頭像

function formatTicketAmount(amount) {
    // en-US 才會顯示 NT$ 前綴（zh-TW 只顯示 $）
    return new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency: 'TWD',
        minimumFractionDigits: 0,
        maximumFractionDigits: 0,
    }).format(amount);
}

function createTicketCard(donation) {
    const card = document.createElement('div');

    const stub = document.createElement('div');
    stub.className = 'ticket-stub';
    const amountEl = document.createElement('span');
    amountEl.className = 'ticket-amount';
    stub.appendChild(amountEl);

    const body = document.createElement('div');
    body.className = 'ticket-body';
    const nameEl = document.createElement('div');
    nameEl.className = 'ticket-name';
    const messageEl = document.createElement('div');
    messageEl.className = 'ticket-message';
    body.appendChild(nameEl);
    body.appendChild(messageEl);

    // 外層負責陰影，內層負責打孔遮罩（遮罩會連陰影一起裁掉，所以分兩層）
    const shape = document.createElement('div');
    shape.className = 'ticket-shape';
    shape.appendChild(stub);
    shape.appendChild(body);
    card.appendChild(shape);

    updateTicketCard(card, donation);
    return card;
}

function updateTicketCard(card, donation) {
    const amount = parseInt(donation.cost) || 0;
    const message = donation.message || '';

    card.className = `ticket-card ticket-tier-${getCustomTierClass(amount)}`;
    card.classList.toggle('ticket-card--no-message', !message);

    card.querySelector('.ticket-amount').textContent =
        formatTicketAmount(amount);
    const nameEl = card.querySelector('.ticket-name');
    nameEl.textContent = donation.name ? donation.name : 'ID匿名';
    nameEl.title = nameEl.textContent;
    card.querySelector('.ticket-message').textContent = message;
}

function formatAmount(amount) {
    return new Intl.NumberFormat('zh-TW', {
        style: 'currency',
        currency: 'TWD',
        minimumFractionDigits: 0,
    }).format(amount);
}

function isTestTier7Mode() {
    return new URLSearchParams(window.location.search).get('testTier7') === '1';
}

function getCustomTierClass(amount) {
    if (amount >= 1500) return 7;
    if (amount >= 750) return 6;
    if (amount >= 300) return 5;
    if (amount >= 150) return 4;
    if (amount >= 75) return 3;
    if (amount >= 30) return 2;
    return 1;
}

document.addEventListener('DOMContentLoaded', initializeApp, { once: true });
