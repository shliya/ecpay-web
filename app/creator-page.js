/**
 * 實況主個人頁（觀眾瀏覽，網址 /p/{slug}）。
 */
import './css/creator-page.css';
import { renderCreatorPage } from './js/creator-page/render.js';

const SLUG_PATTERN = /^[a-z0-9-]{3,30}$/;

/** 從 /p/{slug} 取出 slug；格式不對回 null */
function getSlugFromPath() {
    const [, prefix, rawSlug] = window.location.pathname.split('/');
    if (prefix !== 'p' || !rawSlug) {
        return null;
    }
    let slug;
    try {
        slug = decodeURIComponent(rawSlug).toLowerCase();
    } catch (_) {
        return null;
    }
    return SLUG_PATTERN.test(slug) ? slug : null;
}

function showStatus(rootElement, message) {
    const statusText = document.createElement('p');
    statusText.className = 'cp-status';
    statusText.textContent = message;
    rootElement.replaceChildren(statusText);
}

async function loadCreatorPage() {
    const rootElement = document.getElementById('creatorPageRoot');
    const slug = getSlugFromPath();
    if (!slug) {
        showStatus(rootElement, '找不到這個頁面');
        return;
    }

    try {
        const response = await fetch(
            `/api/v1/public/creator-page/${encodeURIComponent(slug)}`
        );
        if (response.status === 404) {
            showStatus(rootElement, '找不到這個頁面，網址可能有誤或頁面已關閉');
            return;
        }
        if (!response.ok) {
            showStatus(rootElement, '頁面暫時無法載入，請稍後再試');
            return;
        }
        const page = await response.json();
        renderCreatorPage(rootElement, page);
        if (page.profile && page.profile.displayName) {
            document.title = page.profile.displayName;
        }
    } catch (error) {
        showStatus(rootElement, '頁面暫時無法載入，請檢查網路後再試');
    } finally {
        rootElement.removeAttribute('aria-busy');
    }
}

loadCreatorPage();
