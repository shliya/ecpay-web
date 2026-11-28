/**
 * 個人頁：實況主編輯（草稿／發佈）、觀眾讀取公開版本、管理員下架。
 *
 * 安全重點：
 *   - 內容先經 normalizeContent 白名單驗證，再確認引用的圖片與募資頁屬於同一間店
 *   - 公開讀取只回傳 published_content，草稿永遠不會外流
 *   - 圖片只存 assetId，公開讀取時才轉成網址；斗內連結由 server 產生，不讓實況主自填
 */
const {
    getEcpayConfigByMerchantId,
    getEcpayConfigPublicFieldsById,
} = require('../store/ecpay-config');
const creatorPageStore = require('../store/creator-page');
const merchantAssetStore = require('../store/merchant-asset');
const crowdfundingPageStore = require('../store/large-crowdfunding-page');
const {
    ENUM_CREATOR_PAGE_STATUS: CREATOR_PAGE_STATUS,
    ENUM_CREATOR_PAGE_ERROR: CREATOR_PAGE_ERROR,
    ENUM_CREATOR_BLOCK_TYPE: BLOCK_TYPE,
    CREATOR_PAGE_LIMIT: LIMIT,
} = require('../lib/enum');
const { CreatorPageError } = require('../lib/creator-page/errors');
const { parseSlug, normalizeSlugOrThrow } = require('../lib/creator-page/slug');
const {
    normalizeContent,
    buildDefaultContent,
    collectReferences,
} = require('../lib/creator-page/validate-content');

const YOUTUBE_HANDLE_PATTERN = /^[A-Za-z0-9._-]{3,30}$/;
const YOUTUBE_CHANNEL_ID_PATTERN = /^UC[A-Za-z0-9_-]{22}$/;
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/g;

// ---------- 共用 ----------

async function findMerchantConfigOrThrow(merchantId) {
    const merchantConfig = await getEcpayConfigByMerchantId(
        String(merchantId || '').trim()
    );
    if (!merchantConfig) {
        throw new CreatorPageError(
            CREATOR_PAGE_ERROR.MERCHANT_NOT_FOUND,
            '找不到該商店'
        );
    }
    return merchantConfig;
}

/** 唯一索引衝突時回傳衝突的索引名稱，其他錯誤回 null */
function getUniqueConstraintName(error) {
    const isUniqueViolation =
        error &&
        (error.name === 'SequelizeUniqueConstraintError' ||
            error.parent?.code === '23505');
    if (!isUniqueViolation) {
        return null;
    }
    return error.parent?.constraint || error.original?.constraint || 'unknown';
}

function createVersionConflictError() {
    return new CreatorPageError(
        CREATOR_PAGE_ERROR.VERSION_CONFLICT,
        '頁面已在其他地方被修改，請重新整理後再編輯'
    );
}

function createSlugTakenError() {
    return new CreatorPageError(
        CREATOR_PAGE_ERROR.SLUG_TAKEN,
        '這個網址代稱已經被使用了'
    );
}

/** 給實況主編輯器的格式 */
function toOwnerView(pageRow, merchantConfig) {
    return {
        exists: Boolean(pageRow),
        slug: pageRow?.slug || null,
        status: pageRow?.status || CREATOR_PAGE_STATUS.DRAFT,
        version: pageRow?.version || 0,
        publishedAt: pageRow?.publishedAt || null,
        updatedAt: pageRow?.updated_at || null,
        disabled: Boolean(pageRow?.disabledAt),
        disabledReason: pageRow?.disabledAt
            ? pageRow.disabledReason || ''
            : null,
        hasUnpublishedChanges: Boolean(
            pageRow &&
                JSON.stringify(pageRow.draftContent) !==
                    JSON.stringify(pageRow.publishedContent)
        ),
        publicPath: pageRow?.slug ? `/p/${pageRow.slug}` : null,
        // 斗內連結需要顯示名稱，沒設定時編輯器要提醒
        donateAvailable: Boolean(merchantConfig.displayName),
        content: pageRow?.draftContent || buildDefaultContent(merchantConfig),
    };
}

/** 確認內容引用的圖片與募資頁都屬於這間店 */
async function assertReferencesOwned(merchantConfig, { assetIds, pageKeys }) {
    if (assetIds.length > 0) {
        const ownedAssets = await merchantAssetStore.findActiveAssetsByIds(
            merchantConfig.id,
            assetIds
        );
        if (ownedAssets.length !== assetIds.length) {
            throw new CreatorPageError(
                CREATOR_PAGE_ERROR.INVALID_CONTENT,
                '有圖片不存在或已被刪除，請重新選擇'
            );
        }
    }
    if (pageKeys.length > 0) {
        const ownedCrowdfundingPages =
            await crowdfundingPageStore.listSummariesByEcpayConfigId(
                merchantConfig.id
            );
        const ownedPageKeys = new Set(
            ownedCrowdfundingPages.map(page =>
                String(page.pageKey).toLowerCase()
            )
        );
        if (!pageKeys.every(pageKey => ownedPageKeys.has(pageKey))) {
            throw new CreatorPageError(
                CREATOR_PAGE_ERROR.INVALID_CONTENT,
                '選擇的募資頁不存在或已被刪除'
            );
        }
    }
}

async function findPageOrThrow(merchantConfig) {
    const pageRow = await creatorPageStore.findByConfigId(merchantConfig.id);
    if (!pageRow) {
        throw new CreatorPageError(
            CREATOR_PAGE_ERROR.PAGE_NOT_FOUND,
            '請先儲存個人頁內容'
        );
    }
    return pageRow;
}

// ---------- 實況主 ----------

async function getOwnerPage({ merchantId }) {
    const merchantConfig = await findMerchantConfigOrThrow(merchantId);
    const pageRow = await creatorPageStore.findByConfigId(merchantConfig.id);
    return toOwnerView(pageRow, merchantConfig);
}

/**
 * 存草稿。version 必須等於目前版本（尚未建立時為 0）。
 * @param {{ merchantId: string, version: unknown, content: unknown }} params
 */
async function saveDraft({ merchantId, version, content }) {
    const merchantConfig = await findMerchantConfigOrThrow(merchantId);
    const validated = normalizeContent(content);
    await assertReferencesOwned(merchantConfig, validated);

    const expectedVersion = Number(version);
    if (!Number.isInteger(expectedVersion) || expectedVersion < 0) {
        throw createVersionConflictError();
    }

    const pageRow = await creatorPageStore.findByConfigId(merchantConfig.id);
    if (!pageRow) {
        if (expectedVersion !== 0) {
            throw createVersionConflictError();
        }
        try {
            const createdRow = await creatorPageStore.createPage({
                ecpayConfigId: merchantConfig.id,
                merchantId: merchantConfig.merchantId,
                content: validated.content,
            });
            return toOwnerView(createdRow, merchantConfig);
        } catch (error) {
            // 兩個分頁同時第一次存檔
            if (getUniqueConstraintName(error)) {
                throw createVersionConflictError();
            }
            throw error;
        }
    }

    const updatedRow = await creatorPageStore.updateDraft(
        merchantConfig.id,
        expectedVersion,
        validated.content
    );
    if (!updatedRow) {
        throw createVersionConflictError();
    }
    return toOwnerView(updatedRow, merchantConfig);
}

async function publish({ merchantId, version }) {
    const merchantConfig = await findMerchantConfigOrThrow(merchantId);
    const pageRow = await findPageOrThrow(merchantConfig);
    if (pageRow.disabledAt) {
        throw new CreatorPageError(
            CREATOR_PAGE_ERROR.DISABLED,
            '此頁面已被管理員停用，無法發佈，如有疑問請聯絡管理員'
        );
    }
    if (!pageRow.slug) {
        throw new CreatorPageError(
            CREATOR_PAGE_ERROR.SLUG_REQUIRED,
            '請先設定網址代稱再發佈'
        );
    }
    const publishedRow = await creatorPageStore.publishDraft(
        merchantConfig.id,
        Number(version)
    );
    if (!publishedRow) {
        throw createVersionConflictError();
    }
    return toOwnerView(publishedRow, merchantConfig);
}

async function unpublish({ merchantId }) {
    const merchantConfig = await findMerchantConfigOrThrow(merchantId);
    await findPageOrThrow(merchantConfig);
    const updatedRow = await creatorPageStore.setStatus(
        merchantConfig.id,
        CREATOR_PAGE_STATUS.DRAFT
    );
    return toOwnerView(updatedRow, merchantConfig);
}

/** 設定網址代稱；尚未建立頁面時一併以預設內容建立 */
async function setSlug({ merchantId, slug: slugInput }) {
    const merchantConfig = await findMerchantConfigOrThrow(merchantId);
    const slug = normalizeSlugOrThrow(slugInput);
    const pageRow = await creatorPageStore.findByConfigId(merchantConfig.id);
    try {
        if (!pageRow) {
            const createdRow = await creatorPageStore.createPage({
                ecpayConfigId: merchantConfig.id,
                merchantId: merchantConfig.merchantId,
                slug,
                content: buildDefaultContent(merchantConfig),
            });
            return toOwnerView(createdRow, merchantConfig);
        }
        if (pageRow.slug === slug) {
            return toOwnerView(pageRow, merchantConfig);
        }
        const updatedRow = await creatorPageStore.setSlug(
            merchantConfig.id,
            slug
        );
        return toOwnerView(updatedRow, merchantConfig);
    } catch (error) {
        const constraintName = getUniqueConstraintName(error);
        if (constraintName && constraintName.includes('slug')) {
            throw createSlugTakenError();
        }
        if (constraintName) {
            // 同時建立頁面：請使用者重新整理
            throw createVersionConflictError();
        }
        throw error;
    }
}

// ---------- 觀眾 ----------

function buildYoutubeChannelUrl(merchantConfig) {
    const handle = String(merchantConfig.youtubeChannelHandle || '')
        .trim()
        .replace(/^@/, '');
    if (YOUTUBE_HANDLE_PATTERN.test(handle)) {
        return `https://www.youtube.com/@${handle}`;
    }
    const channelId = String(merchantConfig.youtubeChannelId || '').trim();
    if (YOUTUBE_CHANNEL_ID_PATTERN.test(channelId)) {
        return `https://www.youtube.com/channel/${channelId}`;
    }
    return null;
}

function buildDonateUrl(merchantConfig) {
    return merchantConfig.displayName
        ? `/viewer-donate.html?name=${encodeURIComponent(merchantConfig.displayName)}`
        : null;
}

function buildCrowdfundingPageUrl(pageKey, merchantId) {
    return (
        `/crowdfunding-page.html?name=${encodeURIComponent(pageKey)}` +
        `&merchantId=${encodeURIComponent(merchantId)}`
    );
}

/**
 * 把已發佈的內容轉成觀眾看的格式：隱藏的區塊不輸出、assetId 轉網址、
 * 找不到資源的區塊直接略過（例如圖片已被刪除），不輸出內部 id。
 *
 * @param {object} content published_content
 * @param {{
 *   resolveAssetUrl: (assetId: string|null) => string|null,
 *   donateUrl: string|null,
 *   crowdfundingPageByKey: Map<string, { title: string, url: string }>,
 * }} resolvers
 */
function toPublicBlocks(
    content,
    { resolveAssetUrl, donateUrl, crowdfundingPageByKey }
) {
    const publicBlocks = [];
    for (const block of content?.blocks || []) {
        if (!block || block.visible === false) {
            continue;
        }
        const blockData = block.data || {};
        const blockBase = { id: block.id, type: block.type };

        switch (block.type) {
            case BLOCK_TYPE.DONATE:
                if (donateUrl) {
                    publicBlocks.push({
                        ...blockBase,
                        label: blockData.label,
                        url: donateUrl,
                    });
                }
                break;

            case BLOCK_TYPE.LINK:
                publicBlocks.push({
                    ...blockBase,
                    title: blockData.title,
                    url: blockData.url,
                    iconUrl: resolveAssetUrl(blockData.iconAssetId),
                });
                break;

            case BLOCK_TYPE.SOCIAL:
                publicBlocks.push({
                    ...blockBase,
                    items: blockData.items || [],
                });
                break;

            case BLOCK_TYPE.YOUTUBE:
                publicBlocks.push({
                    ...blockBase,
                    videoId: blockData.videoId,
                    title: blockData.title,
                });
                break;

            case BLOCK_TYPE.TWITCH:
                publicBlocks.push({ ...blockBase, channel: blockData.channel });
                break;

            case BLOCK_TYPE.IMAGE: {
                const imageUrl = resolveAssetUrl(blockData.assetId);
                if (imageUrl) {
                    publicBlocks.push({
                        ...blockBase,
                        url: imageUrl,
                        alt: blockData.alt,
                        linkUrl: blockData.linkUrl,
                    });
                }
                break;
            }

            case BLOCK_TYPE.GALLERY: {
                const imageUrls = (blockData.assetIds || [])
                    .map(resolveAssetUrl)
                    .filter(Boolean);
                if (imageUrls.length > 0) {
                    publicBlocks.push({ ...blockBase, urls: imageUrls });
                }
                break;
            }

            case BLOCK_TYPE.SCHEDULE: {
                const scheduleImageUrl = resolveAssetUrl(
                    blockData.imageAssetId
                );
                const scheduleItems = blockData.items || [];
                if (blockData.mode === 'image' && scheduleImageUrl) {
                    publicBlocks.push({
                        ...blockBase,
                        title: blockData.title,
                        mode: 'image',
                        imageUrl: scheduleImageUrl,
                    });
                } else if (scheduleItems.length > 0) {
                    // 週表圖被刪除時，有逐筆資料就退回列表顯示
                    publicBlocks.push({
                        ...blockBase,
                        title: blockData.title,
                        mode: 'list',
                        items: scheduleItems,
                    });
                }
                break;
            }

            case BLOCK_TYPE.EVENTS:
                if ((blockData.items || []).length > 0) {
                    publicBlocks.push({
                        ...blockBase,
                        title: blockData.title,
                        items: blockData.items,
                    });
                }
                break;

            case BLOCK_TYPE.TEXT:
                publicBlocks.push({ ...blockBase, content: blockData.content });
                break;

            case BLOCK_TYPE.DIVIDER:
                publicBlocks.push(blockBase);
                break;

            case BLOCK_TYPE.CROWDFUNDING: {
                const crowdfundingPage = crowdfundingPageByKey.get(
                    blockData.pageKey
                );
                if (crowdfundingPage) {
                    publicBlocks.push({
                        ...blockBase,
                        title: crowdfundingPage.title,
                        url: crowdfundingPage.url,
                    });
                }
                break;
            }

            default:
                break;
        }
    }
    return publicBlocks;
}

/**
 * 公開讀取。不存在、未發佈、被下架一律回 null（呼叫端回 404，不區分原因）。
 * @param {{ slug: unknown }} params
 */
async function getPublicPage({ slug: slugInput }) {
    const slug = parseSlug(slugInput);
    if (!slug) {
        return null;
    }
    const pageRow = await creatorPageStore.findPublishedBySlug(slug);
    if (!pageRow || !pageRow.publishedContent) {
        return null;
    }
    const merchantConfig = await getEcpayConfigPublicFieldsById(
        pageRow.ecpayConfigId
    );
    if (!merchantConfig) {
        return null;
    }

    const content = pageRow.publishedContent;
    const references = collectReferences(content);
    const [ownedAssets, crowdfundingPages] = await Promise.all([
        merchantAssetStore.findActiveAssetsByIds(
            merchantConfig.id,
            references.assetIds
        ),
        references.pageKeys.length > 0
            ? crowdfundingPageStore.listSummariesByEcpayConfigId(
                  merchantConfig.id
              )
            : [],
    ]);

    const assetUrlById = new Map(
        ownedAssets.map(asset => [asset.id, asset.url])
    );
    const resolveAssetUrl = assetId =>
        assetId ? assetUrlById.get(String(assetId)) || null : null;

    const crowdfundingPageByKey = new Map();
    for (const crowdfundingPage of crowdfundingPages) {
        if (!crowdfundingPage.publishedAt) {
            continue; // 未發佈的募資頁不顯示
        }
        const pageKey = String(crowdfundingPage.pageKey).toLowerCase();
        crowdfundingPageByKey.set(pageKey, {
            title:
                crowdfundingPage.title ||
                crowdfundingPage.largeFundraisingName ||
                '大型募資',
            url: buildCrowdfundingPageUrl(pageKey, merchantConfig.merchantId),
        });
    }

    const profile = content.profile || {};
    const theme = content.theme || {};
    return {
        slug: pageRow.slug,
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
        blocks: toPublicBlocks(content, {
            resolveAssetUrl,
            donateUrl: buildDonateUrl(merchantConfig),
            crowdfundingPageByKey,
        }),
        // 觀眾可點回實況主的頻道，確認這是本人的頁面
        youtubeChannelUrl: buildYoutubeChannelUrl(merchantConfig),
        publishedAt: pageRow.publishedAt,
    };
}

/** /p/:slug 頁面路由用：只判斷是否存在，不組內容 */
async function isPublicPageAvailable(slugInput) {
    const slug = parseSlug(slugInput);
    if (!slug) {
        return false;
    }
    return Boolean(await creatorPageStore.findPublishedBySlug(slug));
}

// ---------- 管理員 ----------

async function setDisabledByAdmin({ merchantId, disabled, reason }) {
    const merchantConfig = await findMerchantConfigOrThrow(merchantId);
    await findPageOrThrow(merchantConfig);
    const sanitizedReason = String(reason || '')
        .replace(CONTROL_CHARS, '')
        .trim()
        .slice(0, LIMIT.DISABLED_REASON_MAX);
    const updatedRow = await creatorPageStore.setDisabled(
        merchantConfig.id,
        disabled,
        disabled ? sanitizedReason || null : null
    );
    return {
        merchantId: merchantConfig.merchantId,
        slug: updatedRow.slug,
        disabled: Boolean(updatedRow.disabledAt),
        disabledReason: updatedRow.disabledReason || null,
    };
}

module.exports = {
    getOwnerPage,
    saveDraft,
    publish,
    unpublish,
    setSlug,
    getPublicPage,
    isPublicPageAvailable,
    setDisabledByAdmin,
};
