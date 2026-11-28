/**
 * lib/image-host：格式驗證、EXIF 剝除、Supabase provider 呼叫方式。
 */
const {
    detectImageFormat,
} = require('../../server/lib/image-host/image-format');
const {
    stripImageMetadata,
    readExifOrientation,
} = require('../../server/lib/image-host/strip-metadata');
const imageHost = require('../../server/lib/image-host');
const {
    ENUM_IMAGE_HOST_ERROR,
    MERCHANT_ASSET_LIMIT,
} = require('../../server/lib/enum');

// ---------- 測試用圖片建構 ----------

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function pngChunk(type, data = Buffer.alloc(0)) {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    return Buffer.concat([
        len,
        Buffer.from(type, 'ascii'),
        data,
        Buffer.alloc(4),
    ]);
}

function makePng(extraChunks = []) {
    return Buffer.concat([
        PNG_SIG,
        pngChunk('IHDR', Buffer.alloc(13)),
        ...extraChunks,
        pngChunk('IDAT', Buffer.from([1, 2, 3])),
        pngChunk('IEND'),
    ]);
}

function jpegSegment(marker, payload) {
    const head = Buffer.from([0xff, marker, 0, 0]);
    head.writeUInt16BE(payload.length + 2, 2);
    return Buffer.concat([head, payload]);
}

/** EXIF APP1：IFD0 有 Orientation 與一個假的 GPS 欄位 */
function exifPayload(orientation) {
    const tiff = Buffer.alloc(38);
    tiff.write('II', 0, 'ascii');
    tiff.writeUInt16LE(42, 2);
    tiff.writeUInt32LE(8, 4);
    tiff.writeUInt16LE(2, 8);
    tiff.writeUInt16LE(0x8825, 10); // GPSInfo
    tiff.writeUInt16LE(4, 12);
    tiff.writeUInt32LE(1, 14);
    tiff.writeUInt32LE(999, 18);
    tiff.writeUInt16LE(0x0112, 22); // Orientation
    tiff.writeUInt16LE(3, 24);
    tiff.writeUInt32LE(1, 26);
    tiff.writeUInt16LE(orientation, 30);
    tiff.writeUInt32LE(0, 34);
    return Buffer.concat([
        Buffer.from('Exif\0\0', 'binary'),
        tiff,
        Buffer.from('GPS-SECRET'),
    ]);
}

function makeJpeg({ orientation } = {}) {
    const parts = [Buffer.from([0xff, 0xd8])];
    if (orientation) {
        parts.push(jpegSegment(0xe1, exifPayload(orientation)));
    }
    parts.push(jpegSegment(0xe0, Buffer.from('JFIF\0')));
    parts.push(jpegSegment(0xdb, Buffer.alloc(10)));
    parts.push(Buffer.from([0xff, 0xda, 0x00, 0x02, 0xaa, 0xbb, 0xff, 0xd9]));
    return Buffer.concat(parts);
}

function webpChunk(fourcc, data) {
    const head = Buffer.alloc(8);
    head.write(fourcc, 0, 'ascii');
    head.writeUInt32LE(data.length, 4);
    const pad = data.length % 2 ? Buffer.alloc(1) : Buffer.alloc(0);
    return Buffer.concat([head, data, pad]);
}

function makeWebp() {
    const vp8x = Buffer.alloc(10);
    vp8x[0] = 0x08 | 0x04; // EXIF + XMP flags
    const body = Buffer.concat([
        webpChunk('VP8X', vp8x),
        webpChunk('VP8 ', Buffer.alloc(6)),
        webpChunk('EXIF', Buffer.from('GPS-SECRET')),
        webpChunk('XMP ', Buffer.from('<x/>')),
    ]);
    const header = Buffer.alloc(12);
    header.write('RIFF', 0, 'ascii');
    header.writeUInt32LE(body.length + 4, 4);
    header.write('WEBP', 8, 'ascii');
    return Buffer.concat([header, body]);
}

// ---------- 格式判斷 ----------

describe('detectImageFormat', () => {
    test('依檔頭辨識四種格式', () => {
        expect(detectImageFormat(makePng()).mime).toBe('image/png');
        expect(detectImageFormat(makeJpeg()).mime).toBe('image/jpeg');
        expect(detectImageFormat(makeWebp()).mime).toBe('image/webp');
        expect(
            detectImageFormat(Buffer.from('GIF89a' + '\0'.repeat(10), 'binary'))
                .mime
        ).toBe('image/gif');
    });

    test('SVG、HTML 偽裝成圖片一律拒絕', () => {
        expect(
            detectImageFormat(Buffer.from('<svg onload="alert(1)"></svg>'))
        ).toBeNull();
        expect(
            detectImageFormat(Buffer.from('<html><script>x</script></html>'))
        ).toBeNull();
        expect(detectImageFormat(Buffer.alloc(3))).toBeNull();
    });
});

// ---------- 中繼資料剝除 ----------

describe('stripImageMetadata', () => {
    test('JPEG：移除 EXIF（含 GPS），但保留方向', () => {
        const out = stripImageMetadata(makeJpeg({ orientation: 6 }), 'jpeg');
        expect(out.includes(Buffer.from('GPS-SECRET'))).toBe(false);
        // 新的最小 EXIF 緊接在 SOI 後，方向仍是 6
        expect(out[2]).toBe(0xff);
        expect(out[3]).toBe(0xe1);
        const len = out.readUInt16BE(4);
        expect(readExifOrientation(out.subarray(6, 4 + len))).toBe(6);
        // 影像資料原封不動
        expect(
            out.subarray(-4).equals(Buffer.from([0xaa, 0xbb, 0xff, 0xd9]))
        ).toBe(true);
    });

    test('JPEG：方向為 1 或沒有 EXIF 時不額外寫入', () => {
        const out = stripImageMetadata(makeJpeg({ orientation: 1 }), 'jpeg');
        expect(out.includes(Buffer.from('Exif'))).toBe(false);
        const plain = makeJpeg();
        expect(stripImageMetadata(plain, 'jpeg').equals(plain)).toBe(true);
    });

    test('PNG：移除 eXIf／tEXt 區塊', () => {
        const png = makePng([
            pngChunk('tEXt', Buffer.from('Author\0secret')),
            pngChunk('eXIf', Buffer.from('GPS-SECRET')),
        ]);
        const out = stripImageMetadata(png, 'png');
        expect(out.includes(Buffer.from('secret'))).toBe(false);
        expect(out.includes(Buffer.from('GPS-SECRET'))).toBe(false);
        expect(out.equals(makePng())).toBe(true);
    });

    test('WebP：移除 EXIF/XMP 並修正 RIFF 長度與旗標', () => {
        const out = stripImageMetadata(makeWebp(), 'webp');
        expect(out.includes(Buffer.from('GPS-SECRET'))).toBe(false);
        expect(out.includes(Buffer.from('XMP '))).toBe(false);
        expect(out.readUInt32LE(4)).toBe(out.length - 8);
        expect(out[20] & 0x0c).toBe(0);
    });

    test('毀損的檔案丟出錯誤', () => {
        const broken = Buffer.concat([
            makeJpeg().subarray(0, 4),
            Buffer.from([0x00, 0x00]),
        ]);
        expect(() => stripImageMetadata(broken, 'jpeg')).toThrow();
        const brokenPng = Buffer.concat([
            PNG_SIG,
            Buffer.from([0, 0, 0, 99, 0x49]),
        ]);
        expect(() => stripImageMetadata(brokenPng, 'png')).toThrow();
    });
});

// ---------- JPEG：SOS 之後與 EOI 之後 ----------

const SOI = Buffer.from([0xff, 0xd8]);
const EOI = Buffer.from([0xff, 0xd9]);
const SOS_HEADER = Buffer.from([0xff, 0xda, 0x00, 0x02]);

describe('stripImageMetadata：JPEG 掃描資料與結尾', () => {
    test('EOI 之後附加的資料（Motion Photo、MPF 副圖、trailer）全部截掉', () => {
        const trailer = Buffer.concat([
            SOI,
            jpegSegment(0xe1, exifPayload(6)), // 副圖自己的 EXIF（含 GPS-SECRET）
            Buffer.from('ftypmp4 GPS-SECRET video'),
        ]);
        const jpeg = Buffer.concat([makeJpeg(), trailer]);
        const out = stripImageMetadata(jpeg, 'jpeg');
        expect(out.includes(Buffer.from('GPS-SECRET'))).toBe(false);
        expect(out.subarray(-2).equals(EOI)).toBe(true);
        expect(out.equals(makeJpeg())).toBe(true);
    });

    test('APP2 的 MPF 索引被移除，ICC 等其他 APP2 保留', () => {
        const mpf = jpegSegment(0xe2, Buffer.from('MPF\0index-data'));
        const icc = jpegSegment(0xe2, Buffer.from('ICC_PROFILE\0data'));
        const jpeg = Buffer.concat([
            SOI,
            mpf,
            icc,
            SOS_HEADER,
            Buffer.from([0x11]),
            EOI,
        ]);
        const out = stripImageMetadata(jpeg, 'jpeg');
        expect(out.includes(Buffer.from('MPF\0'))).toBe(false);
        expect(out.includes(Buffer.from('ICC_PROFILE'))).toBe(true);
    });

    test('progressive JPEG：第二個 SOS 之前的 APP1 也會被移除', () => {
        const jpeg = Buffer.concat([
            SOI,
            SOS_HEADER,
            Buffer.from([0x01, 0x02]),
            jpegSegment(0xe1, exifPayload(3)), // 夾在兩段掃描資料之間
            jpegSegment(0xc4, Buffer.alloc(4)), // DHT
            SOS_HEADER,
            Buffer.from([0x03, 0x04]),
            EOI,
        ]);
        const out = stripImageMetadata(jpeg, 'jpeg');
        expect(out.includes(Buffer.from('GPS-SECRET'))).toBe(false);
        // 兩段掃描資料與 DHT 都保留
        expect(out.includes(Buffer.from([0x01, 0x02]))).toBe(true);
        expect(out.includes(Buffer.from([0x03, 0x04]))).toBe(true);
        expect(out.includes(Buffer.from([0xff, 0xc4]))).toBe(true);
    });

    test('掃描資料中的 FF00 跳脫與 RST 標記原樣保留，不被當成區段', () => {
        const scan = Buffer.from([0x12, 0xff, 0x00, 0x34, 0xff, 0xd3, 0x56]);
        const jpeg = Buffer.concat([SOI, SOS_HEADER, scan, EOI]);
        const out = stripImageMetadata(jpeg, 'jpeg');
        expect(out.equals(jpeg)).toBe(true);
    });

    test('缺 EOI 的截斷檔仍可處理（瀏覽器也能顯示）', () => {
        const jpeg = Buffer.concat([
            SOI,
            SOS_HEADER,
            Buffer.from([0x12, 0x34]),
        ]);
        expect(stripImageMetadata(jpeg, 'jpeg').equals(jpeg)).toBe(true);
    });
});

// ---------- GIF ----------

function gifSubBlocks(data) {
    return Buffer.concat([Buffer.from([data.length]), data, Buffer.from([0])]);
}

function gifAppExtension(id, data) {
    return Buffer.concat([
        Buffer.from([0x21, 0xff, 11]),
        Buffer.from(id, 'ascii'),
        Buffer.from([data.length]),
        data,
        Buffer.from([0]),
    ]);
}

function makeGif(blocks = []) {
    const header = Buffer.from('GIF89a', 'ascii');
    // 寬高 1x1，packed=0x80（有全域色表，2 色 → 6 bytes）
    const lsd = Buffer.from([1, 0, 1, 0, 0x80, 0, 0]);
    const colorTable = Buffer.alloc(6);
    const image = Buffer.concat([
        Buffer.from([0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0]), // image descriptor，無區域色表
        Buffer.from([2]), // LZW 最小碼長
        gifSubBlocks(Buffer.from([0x4c, 0x01])),
    ]);
    return Buffer.concat([
        header,
        lsd,
        colorTable,
        ...blocks,
        image,
        Buffer.from([0x3b]),
    ]);
}

describe('stripImageMetadata：GIF', () => {
    const NETSCAPE = gifAppExtension('NETSCAPE2.0', Buffer.from([1, 0, 0]));
    const GCE = Buffer.from([0x21, 0xf9, 4, 0, 10, 0, 0, 0]);

    test('移除註解與 XMP，保留動畫循環與畫面控制區塊', () => {
        const gif = makeGif([
            NETSCAPE,
            gifAppExtension('XMP DataXMP', Buffer.from('GPS-SECRET')),
            Buffer.concat([
                Buffer.from([0x21, 0xfe]),
                gifSubBlocks(Buffer.from('secret comment')),
            ]),
            GCE,
        ]);
        const out = stripImageMetadata(gif, 'gif');
        expect(out.includes(Buffer.from('GPS-SECRET'))).toBe(false);
        expect(out.includes(Buffer.from('secret comment'))).toBe(false);
        expect(out.equals(makeGif([NETSCAPE, GCE]))).toBe(true);
    });

    test('trailer 之後附加的資料被截掉', () => {
        const gif = Buffer.concat([makeGif(), Buffer.from('<html>GPS-SECRET')]);
        const out = stripImageMetadata(gif, 'gif');
        expect(out.includes(Buffer.from('GPS-SECRET'))).toBe(false);
        expect(out.equals(makeGif())).toBe(true);
    });

    test('缺 trailer 時補上', () => {
        const gif = makeGif().subarray(0, -1);
        const out = stripImageMetadata(gif, 'gif');
        expect(out.equals(makeGif())).toBe(true);
    });

    test('毀損的 GIF（未知區塊、sub-block 長度超出檔案）丟出錯誤', () => {
        const unknownBlock = makeGif([Buffer.from([0x99])]);
        expect(() => stripImageMetadata(unknownBlock, 'gif')).toThrow();
        const truncated = Buffer.concat([
            makeGif().subarray(0, 19),
            Buffer.from([0x21, 0xfe, 200, 1, 2]),
        ]);
        expect(() => stripImageMetadata(truncated, 'gif')).toThrow();
    });
});

// ---------- uploadImage / deleteImage ----------

describe('image-host uploadImage（Supabase provider）', () => {
    const ENV = { ...process.env };
    let fetchMock;

    beforeEach(() => {
        process.env.SUPABASE_URL = 'https://proj.supabase.co/';
        process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-key';
        process.env.SUPABASE_STORAGE_BUCKET = 'merchant-assets';
        delete process.env.IMAGE_HOST;
        // 用 Node 內建 Response，clone()/text() 行為與真實環境一致
        fetchMock = jest.fn(async () => new Response('{}', { status: 200 }));
        global.fetch = fetchMock;
    });

    afterEach(() => {
        process.env = { ...ENV };
        delete global.fetch;
    });

    test('上傳成功回傳公開 URL，路徑為 folder/uuid.ext', async () => {
        const result = await imageHost.uploadImage({
            buffer: makePng(),
            folder: 'm12',
        });

        expect(result.provider).toBe('supabase');
        expect(result.mime).toBe('image/png');
        expect(result.storageKey).toMatch(/^m12\/[0-9a-f-]{36}\.png$/);
        expect(result.url).toBe(
            `https://proj.supabase.co/storage/v1/object/public/merchant-assets/${result.storageKey}`
        );

        const [url, init] = fetchMock.mock.calls[0];
        expect(url).toBe(
            `https://proj.supabase.co/storage/v1/object/merchant-assets/${result.storageKey}`
        );
        expect(init.method).toBe('POST');
        expect(init.headers.Authorization).toBe('Bearer service-key');
        expect(init.headers['Content-Type']).toBe('image/png');
        expect(init.headers['x-upsert']).toBe('false');
    });

    test('folder 含路徑穿越字元會被清掉', async () => {
        const result = await imageHost.uploadImage({
            buffer: makePng(),
            folder: '../../etc',
        });
        expect(result.storageKey).toMatch(/^etc\/[0-9a-f-]{36}\.png$/);
    });

    test('非圖片在呼叫圖床前就被擋下', async () => {
        await expect(
            imageHost.uploadImage({
                buffer: Buffer.from('<svg></svg>xxxxxxxx'),
            })
        ).rejects.toMatchObject({ code: ENUM_IMAGE_HOST_ERROR.INVALID_IMAGE });
        expect(fetchMock).not.toHaveBeenCalled();
    });

    test('超過大小限制', async () => {
        const big = Buffer.concat([
            makePng(),
            Buffer.alloc(MERCHANT_ASSET_LIMIT.MAX_IMAGE_BYTES),
        ]);
        await expect(
            imageHost.uploadImage({ buffer: big })
        ).rejects.toMatchObject({
            code: ENUM_IMAGE_HOST_ERROR.TOO_LARGE,
        });
    });

    test('缺金鑰時回 NOT_CONFIGURED', async () => {
        delete process.env.SUPABASE_SERVICE_ROLE_KEY;
        expect(imageHost.isImageHostConfigured()).toBe(false);
        await expect(
            imageHost.uploadImage({ buffer: makePng() })
        ).rejects.toMatchObject({
            code: ENUM_IMAGE_HOST_ERROR.NOT_CONFIGURED,
        });
    });

    test('未註冊的 IMAGE_HOST 不會靜默改用其他圖床', async () => {
        process.env.IMAGE_HOST = 'unknown-host';
        await expect(
            imageHost.uploadImage({ buffer: makePng() })
        ).rejects.toMatchObject({
            code: ENUM_IMAGE_HOST_ERROR.NOT_CONFIGURED,
        });
    });

    test('圖床回錯誤時轉成 UPLOAD_FAILED，不外洩細節', async () => {
        fetchMock.mockResolvedValueOnce(
            new Response('bucket secret', { status: 400 })
        );
        const logSpy = jest
            .spyOn(console, 'error')
            .mockImplementation(() => {});
        await expect(
            imageHost.uploadImage({ buffer: makePng() })
        ).rejects.toMatchObject({
            code: ENUM_IMAGE_HOST_ERROR.UPLOAD_FAILED,
            message: '圖片上傳失敗，請稍後再試',
        });
        // 細節只進 server log
        expect(String(logSpy.mock.calls[0][1])).toContain('bucket secret');
    });

    test('SUPABASE_URL 貼成 Data API 網址（/rest/v1/）也只取網域', async () => {
        process.env.SUPABASE_URL = 'https://proj.supabase.co/rest/v1/';
        const result = await imageHost.uploadImage({ buffer: makePng() });
        expect(fetchMock.mock.calls[0][0]).toMatch(
            /^https:\/\/proj\.supabase\.co\/storage\/v1\/object\/merchant-assets\//
        );
        expect(result.url).toMatch(
            /^https:\/\/proj\.supabase\.co\/storage\/v1\/object\/public\//
        );
    });

    test('SUPABASE_URL 格式錯誤視為未設定', async () => {
        process.env.SUPABASE_URL = 'proj.supabase.co';
        expect(imageHost.isImageHostConfigured()).toBe(false);
    });

    test('閘道空白 404：log 帶路徑與設定提示，且不含金鑰', async () => {
        fetchMock.mockResolvedValueOnce(new Response('{}', { status: 404 }));
        const logSpy = jest
            .spyOn(console, 'error')
            .mockImplementation(() => {});
        await expect(
            imageHost.uploadImage({ buffer: makePng(), folder: 'm1' })
        ).rejects.toMatchObject({ code: ENUM_IMAGE_HOST_ERROR.UPLOAD_FAILED });

        const logged = String(logSpy.mock.calls[0][1]);
        expect(logged).toContain('HTTP 404');
        expect(logged).toContain('/storage/v1/object/merchant-assets/m1/');
        expect(logged).toContain('(空白)');
        expect(logged).toContain('SUPABASE_URL');
        expect(logged).not.toContain('service-key');
    });

    test('401 時提示金鑰問題', async () => {
        fetchMock.mockResolvedValueOnce(
            new Response('{"message":"Invalid API key"}', { status: 401 })
        );
        const logSpy = jest
            .spyOn(console, 'error')
            .mockImplementation(() => {});
        await expect(
            imageHost.uploadImage({ buffer: makePng() })
        ).rejects.toBeTruthy();
        expect(String(logSpy.mock.calls[0][1])).toContain(
            'SUPABASE_SERVICE_ROLE_KEY'
        );
    });

    test('deleteImage：Storage 回檔案不存在（404 有內容）視同成功', async () => {
        fetchMock.mockResolvedValueOnce(
            new Response('{"error":"not_found","message":"Object not found"}', {
                status: 404,
            })
        );
        await imageHost.deleteImage({
            provider: 'supabase',
            storageKey: 'm12/a.png',
        });
        const [url, init] = fetchMock.mock.calls[0];
        expect(url).toBe(
            'https://proj.supabase.co/storage/v1/object/merchant-assets/m12/a.png'
        );
        expect(init.method).toBe('DELETE');
    });

    test('deleteImage：閘道空白 404 是設定錯誤，要丟錯而不是靜默成功', async () => {
        fetchMock.mockResolvedValueOnce(new Response('{}', { status: 404 }));
        await expect(
            imageHost.deleteImage({
                provider: 'supabase',
                storageKey: 'm12/a.png',
            })
        ).rejects.toThrow('SUPABASE_URL');
    });
});
