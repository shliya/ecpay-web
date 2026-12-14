const path = require('path');
const HtmlWebpackPlugin = require('html-webpack-plugin');
const { CleanWebpackPlugin } = require('clean-webpack-plugin');
const MiniCssExtractPlugin = require('mini-css-extract-plugin');

module.exports = {
    mode: 'production', // 1. 改為 production
    cache: false, // 禁用緩存
    entry: {
        index: path.resolve(__dirname, 'app/index.js'),
        login: path.resolve(__dirname, 'app/login.js'),
        totpSetup: path.resolve(__dirname, 'app/totp-setup.js'),
        settings: path.resolve(__dirname, 'app/settings.js'),
        event: path.resolve(__dirname, 'app/event.js'),
        eventList: path.resolve(__dirname, 'app/event-list.js'),
        donateList: path.resolve(__dirname, 'app/donate-list.js'),
        ichibanClient: path.resolve(__dirname, 'app/ichiban-client.js'),
        ichiban: path.resolve(__dirname, 'app/ichiban.js'),
        viewerDonate: path.resolve(__dirname, 'app/viewer-donate.js'),
        viewerDonateYoutube: path.resolve(
            __dirname,
            'app/viewer-donate-youtube.js'
        ),
        donateTheme: path.resolve(__dirname, 'app/donate-theme.js'),
        donationOverlay: path.resolve(__dirname, 'app/donation-overlay.js'),
        donationOverlaySettings: path.resolve(
            __dirname,
            'app/donation-overlay-settings.js'
        ),
        youtubeDonationSettings: path.resolve(
            __dirname,
            'app/youtube-donation-settings.js'
        ),
        crowdfundingPage: path.resolve(__dirname, 'app/crowdfunding-page.js'),
        crowdfundingDonors: path.resolve(
            __dirname,
            'app/crowdfunding-donors.js'
        ),
        crowdfundingList: path.resolve(__dirname, 'app/crowdfunding-list.js'),
        crowdfundingSettings: path.resolve(
            __dirname,
            'app/crowdfunding-settings.js'
        ),
        creatorPage: path.resolve(__dirname, 'app/creator-page.js'),
        creatorPageSettings: path.resolve(
            __dirname,
            'app/creator-page-settings.js'
        ),
    },
    output: {
        path: path.resolve(__dirname, 'public'),
        filename: '[name].[contenthash].bundle.js',
        publicPath: '/',
        clean: true,
    },
    module: {
        rules: [
            {
                test: /\.js$/,
                exclude: /node_modules/,
            },
            {
                test: /\.css$/,
                use: [MiniCssExtractPlugin.loader, 'css-loader'],
            },
            {
                test: /\.(png|jpe?g|gif|svg|wav|mp3|m4a|ogg)$/i,
                type: 'asset/resource',
                generator: {
                    filename: 'assets/[name].[contenthash][ext]',
                },
            },
            {
                test: /\.(woff2?|otf|ttf|eot)$/i,
                type: 'asset/resource',
                generator: {
                    filename: 'assets/fonts/[name].[contenthash][ext]',
                },
            },
        ],
    },
    plugins: [
        new CleanWebpackPlugin(),
        new MiniCssExtractPlugin({
            filename: 'css/[name].[contenthash].css',
        }),
        new HtmlWebpackPlugin({
            template: path.resolve(__dirname, 'app/templates/index.html'),
            filename: 'index.html',
            chunks: ['index'],
            inject: true,
            scriptLoading: 'defer',
            minify: {
                removeComments: true,
                collapseWhitespace: true,
            },
            cache: false,
        }),
        new HtmlWebpackPlugin({
            template: path.resolve(__dirname, 'app/templates/login.html'),
            filename: 'login.html',
            chunks: ['login'],
            inject: true,
            scriptLoading: 'defer',
            minify: {
                removeComments: true,
                collapseWhitespace: true,
            },
            cache: false,
        }),
        // 隱私權政策：純靜態頁，不掛任何 chunk。
        // Google OAuth 要把應用程式切換成外部正式環境模式時，
        // 會要求一個與首頁同網域、可直接瀏覽的隱私權政策網址。
        new HtmlWebpackPlugin({
            template: path.resolve(__dirname, 'app/templates/privacy.html'),
            filename: 'privacy.html',
            chunks: [],
            inject: false,
            minify: {
                removeComments: true,
                collapseWhitespace: true,
            },
            cache: false,
        }),
        new HtmlWebpackPlugin({
            template: path.resolve(__dirname, 'app/templates/totp-setup.html'),
            filename: 'totp-setup.html',
            chunks: ['totpSetup'],
            inject: true,
            scriptLoading: 'defer',
            minify: {
                removeComments: true,
                collapseWhitespace: true,
            },
            cache: false,
        }),
        new HtmlWebpackPlugin({
            template: path.resolve(__dirname, 'app/templates/settings.html'),
            filename: 'settings.html',
            chunks: ['settings'],
            inject: true,
            scriptLoading: 'defer',
            minify: {
                removeComments: true,
                collapseWhitespace: true,
            },
            cache: false,
        }),
        new HtmlWebpackPlugin({
            template: path.resolve(__dirname, 'app/templates/event.html'),
            filename: 'event.html',
            chunks: ['event'],
            inject: true,
            scriptLoading: 'defer',
            minify: {
                removeComments: true,
                collapseWhitespace: true,
            },
            cache: false,
        }),
        new HtmlWebpackPlugin({
            template: path.resolve(__dirname, 'app/templates/event-list.html'),
            filename: 'event-list.html',
            chunks: ['eventList'],
            inject: true,
            scriptLoading: 'defer',
            minify: {
                removeComments: true,
                collapseWhitespace: true,
            },
            cache: false,
        }),
        new HtmlWebpackPlugin({
            template: path.resolve(__dirname, 'app/templates/donate-list.html'),
            filename: 'donate-list.html',
            chunks: ['donateList'],
            inject: true,
            scriptLoading: 'defer',
            minify: {
                removeComments: true,
                collapseWhitespace: true,
            },
            cache: false,
        }),
        new HtmlWebpackPlugin({
            template: path.resolve(
                __dirname,
                'app/templates/ichiban-client.html'
            ),
            filename: 'ichiban-client.html',
            chunks: ['ichibanClient'],
            inject: true,
            scriptLoading: 'defer',
            minify: {
                removeComments: true,
                collapseWhitespace: true,
            },
            cache: false,
        }),
        new HtmlWebpackPlugin({
            template: path.resolve(__dirname, 'app/templates/ichiban.html'),
            filename: 'ichiban.html',
            chunks: ['ichiban'],
            inject: true,
            scriptLoading: 'defer',
            minify: {
                removeComments: true,
                collapseWhitespace: true,
            },
            cache: false,
        }),
        new HtmlWebpackPlugin({
            template: path.resolve(
                __dirname,
                'app/templates/viewer-donate.html'
            ),
            filename: 'viewer-donate.html',
            chunks: ['viewerDonate'],
            inject: true,
            scriptLoading: 'defer',
            minify: {
                removeComments: true,
                collapseWhitespace: true,
            },
            cache: false,
        }),
        new HtmlWebpackPlugin({
            template: path.resolve(
                __dirname,
                'app/templates/viewer-donate-youtube.html'
            ),
            filename: 'viewer-donate-youtube.html',
            chunks: ['viewerDonateYoutube'],
            inject: true,
            scriptLoading: 'defer',
            minify: {
                removeComments: true,
                collapseWhitespace: true,
            },
            cache: false,
        }),
        new HtmlWebpackPlugin({
            template: path.resolve(
                __dirname,
                'app/templates/donate-theme.html'
            ),
            filename: 'donate-theme.html',
            chunks: ['donateTheme'],
            inject: true,
            scriptLoading: 'defer',
            minify: {
                removeComments: true,
                collapseWhitespace: true,
            },
            cache: false,
        }),
        new HtmlWebpackPlugin({
            template: path.resolve(
                __dirname,
                'app/templates/donation-overlay.html'
            ),
            filename: 'donation-overlay.html',
            chunks: ['donationOverlay'],
            inject: true,
            scriptLoading: 'defer',
            minify: {
                removeComments: true,
                collapseWhitespace: true,
            },
            cache: false,
        }),
        new HtmlWebpackPlugin({
            template: path.resolve(
                __dirname,
                'app/templates/donation-overlay-settings.html'
            ),
            filename: 'donation-overlay-settings.html',
            chunks: ['donationOverlaySettings'],
            inject: true,
            scriptLoading: 'defer',
            minify: {
                removeComments: true,
                collapseWhitespace: true,
            },
            cache: false,
        }),
        new HtmlWebpackPlugin({
            template: path.resolve(
                __dirname,
                'app/templates/youtube-donation-settings.html'
            ),
            filename: 'youtube-donation-settings.html',
            chunks: ['youtubeDonationSettings'],
            inject: true,
            scriptLoading: 'defer',
            minify: {
                removeComments: true,
                collapseWhitespace: true,
            },
            cache: false,
        }),
        new HtmlWebpackPlugin({
            template: path.resolve(
                __dirname,
                'app/templates/crowdfunding-page.html'
            ),
            filename: 'crowdfunding-page.html',
            chunks: ['crowdfundingPage'],
            inject: true,
            scriptLoading: 'defer',
            minify: {
                removeComments: true,
                collapseWhitespace: true,
            },
            cache: false,
        }),
        // 實況主個人頁：正式站由 server 的 GET /p/:slug 回傳（帶 noindex 與 CSP）
        new HtmlWebpackPlugin({
            template: path.resolve(
                __dirname,
                'app/templates/creator-page.html'
            ),
            filename: 'creator-page.html',
            chunks: ['creatorPage'],
            inject: true,
            scriptLoading: 'defer',
            minify: {
                removeComments: true,
                collapseWhitespace: true,
            },
            cache: false,
        }),
        new HtmlWebpackPlugin({
            template: path.resolve(
                __dirname,
                'app/templates/creator-page-settings.html'
            ),
            filename: 'creator-page-settings.html',
            chunks: ['creatorPageSettings'],
            inject: true,
            scriptLoading: 'defer',
            minify: {
                removeComments: true,
                collapseWhitespace: true,
            },
            cache: false,
        }),
        new HtmlWebpackPlugin({
            template: path.resolve(
                __dirname,
                'app/templates/crowdfunding-donors.html'
            ),
            filename: 'crowdfunding-donors.html',
            chunks: ['crowdfundingDonors'],
            inject: true,
            scriptLoading: 'defer',
            minify: {
                removeComments: true,
                collapseWhitespace: true,
            },
            cache: false,
        }),
        new HtmlWebpackPlugin({
            template: path.resolve(
                __dirname,
                'app/templates/crowdfunding-list.html'
            ),
            filename: 'crowdfunding-list.html',
            chunks: ['crowdfundingList'],
            inject: true,
            scriptLoading: 'defer',
            minify: {
                removeComments: true,
                collapseWhitespace: true,
            },
            cache: false,
        }),
        new HtmlWebpackPlugin({
            template: path.resolve(
                __dirname,
                'app/templates/crowdfunding-settings.html'
            ),
            filename: 'crowdfunding-settings.html',
            chunks: ['crowdfundingSettings'],
            inject: true,
            scriptLoading: 'defer',
            minify: {
                removeComments: true,
                collapseWhitespace: true,
            },
            cache: false,
        }),
    ],
    devtool: 'source-map',
    devServer: {
        static: [
            {
                directory: path.join(__dirname, 'public'),
            },
            {
                directory: path.join(__dirname, 'static', 'crowdfunding-data'),
                publicPath: '/crowdfunding-data',
            },
            {
                directory: path.join(__dirname, 'static', 'image'),
                publicPath: '/image',
            },
        ],
        compress: true,
        port: 9000,
        // 開發時 /p/{slug} 直接給個人頁（正式站由 server 路由處理）
        historyApiFallback: {
            rewrites: [{ from: /^\/p\/[^/]+\/?$/, to: '/creator-page.html' }],
        },
        // webpack-dev-server v5 起 proxy 必須是陣列
        proxy: [
            {
                context: ['/api'],
                target: 'http://localhost:3001',
                secure: false,
                changeOrigin: true,
            },
        ],
        hot: true,
        liveReload: false,
    },
    resolve: {
        extensions: ['.js', '.json', '.css'],
        alias: {
            '@': path.resolve(__dirname, 'app'),
        },
    },
    optimization: {
        runtimeChunk: 'single',
        splitChunks: {
            chunks: 'all',
            name: false,
            cacheGroups: {
                vendor: {
                    test: /[\\/]node_modules[\\/]/,
                    name: 'vendors',
                    chunks: 'all',
                },
            },
        },
    },
    performance: {
        // dev server 會注入 HMR 且不壓縮，檔案大小沒有參考價值，
        // 還會變成瀏覽器上的警告浮層；只在一般打包（npm run build）時檢查
        hints: process.env.WEBPACK_SERVE ? false : 'warning',
        maxEntrypointSize: 512000,
        maxAssetSize: 512000,
        // 字型檔不列入大小檢查：中文字型（LINE Seed TW）本來就有數 MB，
        // 只在大型募資頁按需載入；JS／CSS 超過上限仍會警告
        assetFilter: assetFilename =>
            !/\.(woff2?|ttf|otf|eot)$/i.test(assetFilename),
    },
};
