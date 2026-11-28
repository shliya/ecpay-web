const { uploadMerchantAsset } = require('../../service/merchant-asset');
const respondAssetError = require('./respond-asset-error');

/** 前端以 encodeURIComponent 帶在 X-File-Name，只拿來顯示 */
function readOriginalName(req) {
    const raw = req.get('x-file-name');
    if (!raw) {
        return '';
    }
    try {
        return decodeURIComponent(raw);
    } catch (_) {
        return '';
    }
}

/**
 * POST /hamster-tools/assets/id=:merchantId
 * Body：圖片原始位元組（由 parse-image-body 解析成 Buffer）
 */
module.exports = async (req, res) => {
    try {
        if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
            res.status(400).json({ error: '沒有收到圖片' });
            return;
        }

        const { asset, deduped } = await uploadMerchantAsset({
            merchantId: req.params.merchantId,
            buffer: req.body,
            originalName: readOriginalName(req),
        });

        res.status(deduped ? 200 : 201).json({ asset, deduped });
    } catch (error) {
        respondAssetError(res, error, '[upload-asset]', '圖片上傳失敗');
    }
};
