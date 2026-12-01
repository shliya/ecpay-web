const { deleteMerchantAsset } = require('../../service/merchant-asset');
const respondAssetError = require('./respond-asset-error');

/** DELETE /hamster-tools/assets/id=:merchantId/:assetId */
module.exports = async (req, res) => {
    try {
        const result = await deleteMerchantAsset({
            merchantId: req.params.merchantId,
            assetId: req.params.assetId,
        });
        res.status(200).json(result);
    } catch (error) {
        respondAssetError(res, error, '[delete-asset]', '刪除圖片失敗');
    }
};
