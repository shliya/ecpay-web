/**
 * 個人頁畫面：把公開 API 的資料畫成頁面。
 * 公開頁與後台編輯器的即時預覽共用這一支，確保預覽就是觀眾看到的樣子。
 *
 * 安全：所有實況主填的文字一律用 textContent；網址只放進 href／src 屬性，
 * 且後端已驗證只收 http(s)。外部連結加 rel="noopener noreferrer nofollow ugc"。
 */
import { applyTheme, loadPresetFonts } from './theme.js';
import { createIcon } from './icons.js';

const WEEKDAY_LABELS = {
    mon: { short: '一', long: '週一' },
    tue: { short: '二', long: '週二' },
    wed: { short: '三', long: '週三' },
    thu: { short: '四', long: '週四' },
    fri: { short: '五', long: '週五' },
    sat: { short: '六', long: '週六' },
    sun: { short: '日', long: '週日' },
};

const SOCIAL_PLATFORM_LABELS = {
    youtube: 'YouTube',
    twitch: 'Twitch',
    x: 'X',
    discord: 'Discord',
    instagram: 'Instagram',
    tiktok: 'TikTok',
    facebook: 'Facebook',
    threads: 'Threads',
    website: '網站',
};

const EXTERNAL_LINK_REL = 'noopener noreferrer nofollow ugc';

// ---------- DOM 小工具 ----------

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

function isSameSiteUrl(url) {
    return url.startsWith('/') && !url.startsWith('//');
}

/** 建立連結；站外網址開新分頁 */
function createLink(url, className) {
    const link = createElement('a', className);
    link.href = url;
    if (!isSameSiteUrl(url)) {
        link.target = '_blank';
        link.rel = EXTERNAL_LINK_REL;
    }
    return link;
}

function createImage(url, altText, className) {
    const image = createElement('img', className);
    image.src = url;
    image.alt = altText || '';
    image.loading = 'lazy';
    image.decoding = 'async';
    return image;
}

function createCard(extraClassName) {
    return createElement(
        'section',
        extraClassName ? `cp-card ${extraClassName}` : 'cp-card'
    );
}

function createBlockTitle(title) {
    return title ? createElement('h2', 'cp-block-title', title) : null;
}

/** YYYY-MM-DD → MM/DD */
function formatMonthDay(dateText) {
    const [, month, day] = String(dateText).split('-');
    return month && day ? `${month}/${day}` : dateText;
}

// ---------- 各區塊 ----------

function renderDonateBlock(block) {
    const link = createLink(block.url, 'cp-donate');
    link.append(
        createIcon('heart', { size: 20 }),
        document.createTextNode(block.label)
    );
    return link;
}

function renderLinkBlock(block) {
    const link = createLink(block.url, 'cp-link cp-card');
    if (block.iconUrl) {
        link.append(createImage(block.iconUrl, '', 'cp-link-icon'));
    }
    link.append(
        createElement('span', 'cp-link-title', block.title),
        createIcon('arrowRight', { size: 18 })
    );
    return link;
}

function renderSocialBlock(block) {
    const nav = createElement('nav', 'cp-social');
    nav.setAttribute('aria-label', '社群連結');
    for (const item of block.items) {
        const label = SOCIAL_PLATFORM_LABELS[item.platform] || item.platform;
        const link = createLink(item.url, 'cp-social-link');
        link.setAttribute('aria-label', label);
        link.append(createIcon(item.platform, { size: 22 }));
        nav.append(link);
    }
    return nav;
}

/** 先顯示縮圖，點擊才載入播放器（較快，也不會一進頁面就連到 YouTube） */
function renderYoutubeBlock(block) {
    const card = createCard('cp-video');
    const player = createElement('button', 'cp-video-player');
    player.type = 'button';
    player.setAttribute(
        'aria-label',
        block.title ? `播放影片：${block.title}` : '播放影片'
    );
    player.append(
        createImage(
            `https://i.ytimg.com/vi/${encodeURIComponent(block.videoId)}/hqdefault.jpg`,
            '',
            'cp-video-thumbnail'
        ),
        createElement('span', 'cp-video-play')
    );
    player.lastChild.append(createIcon('play', { size: 26 }));
    player.addEventListener('click', () => {
        const iframe = document.createElement('iframe');
        iframe.className = 'cp-video-frame';
        iframe.src =
            `https://www.youtube-nocookie.com/embed/${encodeURIComponent(block.videoId)}` +
            '?autoplay=1&rel=0';
        iframe.title = block.title || 'YouTube 影片';
        iframe.allow =
            'accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture';
        iframe.allowFullscreen = true;
        iframe.referrerPolicy = 'strict-origin-when-cross-origin';
        player.replaceWith(iframe);
    });
    card.append(player);
    if (block.title) {
        card.append(createElement('p', 'cp-video-title', block.title));
    }
    return card;
}

function renderTwitchBlock(block) {
    const card = createCard('cp-twitch');
    const channelUrl = `https://www.twitch.tv/${encodeURIComponent(block.channel)}`;
    const header = createElement('div', 'cp-twitch-header');
    header.append(
        createIcon('twitch', { size: 22 }),
        createElement('span', 'cp-twitch-channel', block.channel)
    );
    const watchButton = createElement(
        'button',
        'cp-twitch-watch',
        '在這裡觀看直播'
    );
    watchButton.type = 'button';
    watchButton.addEventListener('click', () => {
        const iframe = document.createElement('iframe');
        iframe.className = 'cp-video-frame';
        // Twitch 規定 parent 必須是嵌入頁面的網域
        iframe.src =
            `https://player.twitch.tv/?channel=${encodeURIComponent(block.channel)}` +
            `&parent=${encodeURIComponent(window.location.hostname)}&muted=true`;
        iframe.title = `${block.channel} 的 Twitch 直播`;
        iframe.allowFullscreen = true;
        watchButton.replaceWith(iframe);
    });
    const openLink = createLink(channelUrl, 'cp-twitch-open');
    openLink.textContent = '到 Twitch 開啟';
    card.append(header, watchButton, openLink);
    return card;
}

function renderImageBlock(block) {
    const image = createImage(block.url, block.alt, 'cp-image');
    if (!block.linkUrl) {
        const figure = createElement('figure', 'cp-image-block');
        figure.append(image);
        return figure;
    }
    const link = createLink(block.linkUrl, 'cp-image-block');
    link.append(image);
    return link;
}

function renderGalleryBlock(block) {
    const card = createCard('cp-gallery');
    const track = createElement('div', 'cp-gallery-track');
    track.tabIndex = 0;
    track.setAttribute('aria-label', '圖片輪播，可左右滑動');
    block.urls.forEach((url, index) => {
        track.append(
            createImage(url, `第 ${index + 1} 張圖片`, 'cp-gallery-image')
        );
    });
    card.append(track);

    if (block.urls.length > 1) {
        const controls = createElement('div', 'cp-gallery-controls');
        const scrollByOneSlide = direction => {
            track.scrollBy({
                left: direction * track.clientWidth,
                behavior: 'smooth',
            });
        };
        const previousButton = createElement('button', 'cp-gallery-button');
        previousButton.type = 'button';
        previousButton.setAttribute('aria-label', '上一張');
        previousButton.append(createIcon('chevronLeft', { size: 20 }));
        previousButton.addEventListener('click', () => scrollByOneSlide(-1));
        const nextButton = createElement('button', 'cp-gallery-button');
        nextButton.type = 'button';
        nextButton.setAttribute('aria-label', '下一張');
        nextButton.append(createIcon('chevronRight', { size: 20 }));
        nextButton.addEventListener('click', () => scrollByOneSlide(1));
        controls.append(previousButton, nextButton);
        card.append(controls);
    }
    return card;
}

function renderScheduleBlock(block) {
    const card = createCard('cp-schedule');
    const title = createBlockTitle(block.title || '本週直播');
    card.append(title);
    if (block.mode === 'image') {
        card.append(
            createImage(
                block.imageUrl,
                block.title || '週表',
                'cp-schedule-image'
            )
        );
        return card;
    }
    const list = createElement('ul', 'cp-schedule-list');
    for (const item of block.items) {
        const weekday = WEEKDAY_LABELS[item.day] || { short: '', long: '' };
        const row = createElement('li', 'cp-schedule-item');
        const dayBadge = createElement('span', 'cp-schedule-day');
        dayBadge.append(
            createElement('span', 'cp-day-short', weekday.short),
            createElement('span', 'cp-day-long', weekday.long)
        );
        row.append(
            dayBadge,
            createElement('span', 'cp-schedule-time', item.time || '未定'),
            createElement('span', 'cp-schedule-title', item.title)
        );
        list.append(row);
    }
    card.append(list);
    return card;
}

function renderEventsBlock(block) {
    const card = createCard('cp-events');
    card.append(createBlockTitle(block.title || '近期活動'));
    const list = createElement('ul', 'cp-event-list');
    for (const item of block.items) {
        const row = createElement('li', 'cp-event-item');
        const dateBadge = createElement('span', 'cp-event-date');
        dateBadge.append(
            createElement('span', 'cp-event-day', formatMonthDay(item.date))
        );
        if (item.time) {
            dateBadge.append(createElement('span', 'cp-event-time', item.time));
        }
        row.append(
            dateBadge,
            createElement('span', 'cp-event-title', item.title)
        );
        list.append(row);
    }
    card.append(list);
    return card;
}

function renderTextBlock(block) {
    const card = createCard('cp-text');
    card.append(createElement('p', 'cp-text-content', block.content));
    return card;
}

function renderDividerBlock() {
    return createElement('hr', 'cp-divider');
}

function renderCrowdfundingBlock(block) {
    const link = createLink(block.url, 'cp-link cp-card cp-crowdfunding');
    link.append(
        createElement('span', 'cp-crowdfunding-label', '募資進行中'),
        createElement('span', 'cp-link-title', block.title),
        createIcon('arrowRight', { size: 18 })
    );
    return link;
}

const BLOCK_RENDERERS = {
    donate: renderDonateBlock,
    link: renderLinkBlock,
    social: renderSocialBlock,
    youtube: renderYoutubeBlock,
    twitch: renderTwitchBlock,
    image: renderImageBlock,
    gallery: renderGalleryBlock,
    schedule: renderScheduleBlock,
    events: renderEventsBlock,
    text: renderTextBlock,
    divider: renderDividerBlock,
    crowdfunding: renderCrowdfundingBlock,
};

// ---------- 個人資料與頁尾 ----------

function renderProfile(profile) {
    const header = createElement('header', 'cp-profile cp-card');
    if (profile.avatarUrl) {
        header.append(
            createImage(
                profile.avatarUrl,
                `${profile.displayName} 的頭像`,
                'cp-avatar'
            )
        );
    } else {
        const initial = createElement(
            'div',
            'cp-avatar cp-avatar--initial',
            [...(profile.displayName || '？')][0]
        );
        initial.setAttribute('aria-hidden', 'true');
        header.append(initial);
    }
    const identity = createElement('div', 'cp-identity');
    identity.append(
        createElement('h1', 'cp-name', profile.displayName || '未命名')
    );
    if (profile.handle) {
        identity.append(createElement('p', 'cp-handle', profile.handle));
    }
    header.append(identity);
    if (profile.bio) {
        header.append(createElement('p', 'cp-bio', profile.bio));
    }
    return header;
}

function renderFooter(page) {
    const footer = createElement('footer', 'cp-footer');
    if (page.youtubeChannelUrl) {
        const verifyLink = createLink(page.youtubeChannelUrl, 'cp-verify-link');
        verifyLink.textContent = page.profile.handle
            ? `前往 ${page.profile.handle} 的 YouTube 頻道確認`
            : '前往 YouTube 頻道確認';
        footer.append(verifyLink);
    }
    footer.append(
        createElement('span', 'cp-powered-by', '頁面由 鼠做小工具 提供')
    );
    return footer;
}

/**
 * @param {HTMLElement} rootElement 會被清空後重畫
 * @param {object} page 公開 API 回傳的頁面資料
 */
export function renderCreatorPage(rootElement, page) {
    const presetId = applyTheme(rootElement, page.theme);
    loadPresetFonts(presetId);

    const pageContainer = createElement('div', 'cp-page');
    pageContainer.append(renderProfile(page.profile));
    for (const block of page.blocks || []) {
        const renderBlock = BLOCK_RENDERERS[block.type];
        if (renderBlock) {
            pageContainer.append(renderBlock(block));
        }
    }
    pageContainer.append(renderFooter(page));
    rootElement.replaceChildren(pageContainer);
}
