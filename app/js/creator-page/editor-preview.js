/**
 * 編輯器即時預覽：把草稿內容轉成公開 API 的格式，交給公開頁的 renderCreatorPage。
 * 轉換規則與後端 service/creator-page.js 的 toPublicBlocks 一致，
 * 讓預覽看到的就是發佈後觀眾看到的樣子。
 */
import { renderCreatorPage } from './render.js';

const PREVIEW_LINK_URL = '#preview';

/**
 * @param {object} content 草稿內容（profile／theme／blocks，圖片為 assetId）
 * @param {{
 *   assetUrlById: Map<string, string>,
 *   donateAvailable: boolean,
 *   crowdfundingPages: Array<{ pageKey: string, title?: string, largeFundraisingName?: string, publishedAt?: string }>,
 * }} context
 */
export function buildPreviewPage(content, context) {
    const resolveAssetUrl = assetId =>
        assetId ? context.assetUrlById.get(String(assetId)) || null : null;
    const crowdfundingTitleByKey = new Map(
        context.crowdfundingPages
            .filter(page => page.publishedAt)
            .map(page => [
                String(page.pageKey).toLowerCase(),
                page.title || page.largeFundraisingName || '大型募資',
            ])
    );

    const previewBlocks = [];
    for (const block of content.blocks || []) {
        if (block.visible === false) {
            continue;
        }
        const blockData = block.data || {};
        const blockBase = { id: block.id, type: block.type };
        switch (block.type) {
            case 'donate':
                if (context.donateAvailable) {
                    previewBlocks.push({
                        ...blockBase,
                        label: blockData.label || '斗內支持',
                        url: PREVIEW_LINK_URL,
                    });
                }
                break;
            case 'link':
                if (blockData.title) {
                    previewBlocks.push({
                        ...blockBase,
                        title: blockData.title,
                        url: PREVIEW_LINK_URL,
                        iconUrl: resolveAssetUrl(blockData.iconAssetId),
                    });
                }
                break;
            case 'social': {
                const socialItems = (blockData.items || []).filter(
                    item => item.platform
                );
                if (socialItems.length > 0) {
                    previewBlocks.push({
                        ...blockBase,
                        items: socialItems.map(item => ({
                            platform: item.platform,
                            url: PREVIEW_LINK_URL,
                        })),
                    });
                }
                break;
            }
            case 'youtube':
                if (blockData.videoId) {
                    previewBlocks.push({
                        ...blockBase,
                        videoId: blockData.videoId,
                        title: blockData.title,
                    });
                }
                break;
            case 'twitch':
                if (blockData.channel) {
                    previewBlocks.push({
                        ...blockBase,
                        channel: blockData.channel,
                    });
                }
                break;
            case 'image': {
                const imageUrl = resolveAssetUrl(blockData.assetId);
                if (imageUrl) {
                    previewBlocks.push({
                        ...blockBase,
                        url: imageUrl,
                        alt: blockData.alt,
                        linkUrl: '',
                    });
                }
                break;
            }
            case 'gallery': {
                const imageUrls = (blockData.assetIds || [])
                    .map(resolveAssetUrl)
                    .filter(Boolean);
                if (imageUrls.length > 0) {
                    previewBlocks.push({ ...blockBase, urls: imageUrls });
                }
                break;
            }
            case 'schedule': {
                const scheduleImageUrl = resolveAssetUrl(
                    blockData.imageAssetId
                );
                const scheduleItems = (blockData.items || []).filter(
                    item => item.title
                );
                if (blockData.mode === 'image' && scheduleImageUrl) {
                    previewBlocks.push({
                        ...blockBase,
                        title: blockData.title,
                        mode: 'image',
                        imageUrl: scheduleImageUrl,
                    });
                } else if (scheduleItems.length > 0) {
                    previewBlocks.push({
                        ...blockBase,
                        title: blockData.title,
                        mode: 'list',
                        items: scheduleItems,
                    });
                }
                break;
            }
            case 'events': {
                const eventItems = (blockData.items || []).filter(
                    item => item.title && item.date
                );
                if (eventItems.length > 0) {
                    previewBlocks.push({
                        ...blockBase,
                        title: blockData.title,
                        items: eventItems,
                    });
                }
                break;
            }
            case 'text':
                if (blockData.content) {
                    previewBlocks.push({
                        ...blockBase,
                        content: blockData.content,
                    });
                }
                break;
            case 'divider':
                previewBlocks.push(blockBase);
                break;
            case 'crowdfunding': {
                const crowdfundingTitle = crowdfundingTitleByKey.get(
                    String(blockData.pageKey || '').toLowerCase()
                );
                if (crowdfundingTitle) {
                    previewBlocks.push({
                        ...blockBase,
                        title: crowdfundingTitle,
                        url: PREVIEW_LINK_URL,
                    });
                }
                break;
            }
            default:
                break;
        }
    }

    const profile = content.profile || {};
    const theme = content.theme || {};
    return {
        profile: {
            displayName: profile.displayName || '',
            handle: profile.handle || '',
            bio: profile.bio || '',
            avatarUrl: resolveAssetUrl(profile.avatarAssetId),
        },
        theme: {
            preset: theme.preset,
            accentColor: theme.accentColor,
            backgroundColor: theme.backgroundColor || null,
            backgroundUrl: resolveAssetUrl(theme.backgroundAssetId),
            cardOpacity: theme.cardOpacity,
        },
        blocks: previewBlocks,
        youtubeChannelUrl: null,
    };
}

/**
 * 畫出預覽。預覽中的連結不導頁（避免編輯器被帶走），只保留影片播放等互動。
 * @param {HTMLElement} previewRoot
 */
export function renderPreview(previewRoot, content, context) {
    renderCreatorPage(previewRoot, buildPreviewPage(content, context));
}

/** 預覽區只需要呼叫一次：攔下所有連結點擊 */
export function preventPreviewNavigation(previewRoot) {
    previewRoot.addEventListener('click', event => {
        const clickedLink = event.target.closest('a');
        if (clickedLink && previewRoot.contains(clickedLink)) {
            event.preventDefault();
        }
    });
}
