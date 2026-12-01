const { listMerchantAssets } = require('../../service/merchant-asset');
const respondAssetError = require('./respond-asset-error');

/** GET /hamster-tools/assets/id=:merchantId?limit=&offset= */
module.exports = async (req, res) => {
    try {
        const result = await listMerchantAssets({
            merchantId: req.params.merchantId,
            limit: req.query.limit,
            offset: req.query.offset,
        });
        res.status(200).json(result);
    } catch (error) {
        respondAssetError(res, error, '[list-assets]', '讀取圖庫失敗');
    }
};
