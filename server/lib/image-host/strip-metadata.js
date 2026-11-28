class InvalidImageError extends Error {
    constructor(message = '圖片檔案格式錯誤') {
        super(message);
        this.name = 'InvalidImageError';
    }
}

// ---------- JPEG ----------

/** JPEG 中會帶個資的 APPn：APP1 = EXIF/XMP、APP13 = Photoshop IPTC */
const JPEG_STRIP_MARKERS = new Set([0xe1, 0xed]);
/** 沒有長度欄位的獨立 marker */
const JPEG_STANDALONE = new Set([
    0x01, 0xd0, 0xd1, 0xd2, 0xd3, 0xd4, 0xd5, 0xd6, 0xd7, 0xd8,
]);
const JPEG_SOS = 0xda;
const JPEG_EOI = 0xd9;
const JPEG_APP2 = 0xe2;
const EXIF_HEADER = Buffer.from('Exif\0\0', 'binary');
/** APP2 中的 MPF（多圖格式）索引：指向 EOI 之後附加的副圖，副圖會被截掉，索引一併移除 */
const MPF_HEADER = Buffer.from('MPF\0', 'binary');

/**
 * 從 EXIF APP1 內容讀出 Orientation（1..8），讀不到回 null。
 * @param {Buffer} seg APP1 內容（不含 marker 與長度）
 */
function readExifOrientation(seg) {
    try {
        if (seg.length < 14 || !seg.subarray(0, 6).equals(EXIF_HEADER)) {
            return null;
        }
        const tiff = seg.subarray(6);
        const order = tiff.toString('ascii', 0, 2);
        const le = order === 'II';
        if (!le && order !== 'MM') {
            return null;
        }
        const u16 = o => (le ? tiff.readUInt16LE(o) : tiff.readUInt16BE(o));
        const u32 = o => (le ? tiff.readUInt32LE(o) : tiff.readUInt32BE(o));
        const ifd0 = u32(4);
        const count = u16(ifd0);
        for (let i = 0; i < count; i++) {
            const entry = ifd0 + 2 + i * 12;
            if (u16(entry) === 0x0112) {
                const value = u16(entry + 8);
                return value >= 1 && value <= 8 ? value : null;
            }
        }
    } catch (_) {
        // EXIF 毀損就當作沒有方向資訊
    }
    return null;
}

/** 只含 Orientation 的最小 EXIF APP1 區段（含 marker 與長度） */
function buildOrientationApp1(orientation) {
    const tiff = Buffer.alloc(26);
    tiff.write('MM', 0, 'ascii');
    tiff.writeUInt16BE(42, 2);
    tiff.writeUInt32BE(8, 4); // IFD0 offset
    tiff.writeUInt16BE(1, 8); // 1 筆 entry
    tiff.writeUInt16BE(0x0112, 10); // Orientation
    tiff.writeUInt16BE(3, 12); // SHORT
    tiff.writeUInt32BE(1, 14); // count
    tiff.writeUInt16BE(orientation, 18);
    tiff.writeUInt32BE(0, 22); // 沒有下一個 IFD
    const payload = Buffer.concat([EXIF_HEADER, tiff]);
    const head = Buffer.from([0xff, 0xe1, 0, 0]);
    head.writeUInt16BE(payload.length + 2, 2);
    return Buffer.concat([head, payload]);
}

/**
 * 從 SOS 區段結束處往後掃過壓縮影像資料，回傳下一個 marker 的位置。
 * 壓縮資料中的 0xFF 會以 FF00 跳脫，FFD0–FFD7 是重新同步標記，兩者都屬於資料本身。
 * 找不到 marker（檔案被截斷）時回傳 buf.length。
 */
function findEndOfScan(buf, start) {
    let i = start;
    while (i < buf.length - 1) {
        if (buf[i] === 0xff) {
            const next = buf[i + 1];
            if (next === 0x00 || (next >= 0xd0 && next <= 0xd7)) {
                i += 2;
                continue;
            }
            return i;
        }
        i += 1;
    }
    return buf.length;
}

function isStrippedJpegSegment(marker, payload) {
    if (JPEG_STRIP_MARKERS.has(marker)) {
        return true;
    }
    return (
        marker === JPEG_APP2 &&
        payload.length >= 4 &&
        payload.subarray(0, 4).equals(MPF_HEADER)
    );
}

/**
 * 逐一走過所有區段（包含 progressive JPEG 在 SOS 之間的區段），
 * 移除帶個資的區段，並在 EOI 截斷：EOI 之後常附加 Motion Photo 影片、
 * MPF 副圖（各自帶 EXIF）、廠商 trailer，都可能含 GPS。
 */
function stripJpeg(buf) {
    const parts = [buf.subarray(0, 2)]; // SOI
    let orientation = null;
    let off = 2;

    while (off < buf.length) {
        if (buf[off] !== 0xff || off + 1 >= buf.length) {
            throw new InvalidImageError();
        }
        const marker = buf[off + 1];
        if (marker === 0xff) {
            off += 1; // 填充位元組
            continue;
        }
        if (marker === JPEG_EOI) {
            parts.push(buf.subarray(off, off + 2));
            break; // EOI 之後的資料一律丟棄
        }
        if (JPEG_STANDALONE.has(marker)) {
            parts.push(buf.subarray(off, off + 2));
            off += 2;
            continue;
        }
        if (off + 4 > buf.length) {
            throw new InvalidImageError();
        }
        const len = buf.readUInt16BE(off + 2);
        const end = off + 2 + len;
        if (len < 2 || end > buf.length) {
            throw new InvalidImageError();
        }
        const payload = buf.subarray(off + 4, end);
        if (isStrippedJpegSegment(marker, payload)) {
            if (marker === 0xe1 && orientation === null) {
                orientation = readExifOrientation(payload);
            }
        } else {
            parts.push(buf.subarray(off, end));
        }
        off = end;

        if (marker === JPEG_SOS) {
            const scanEnd = findEndOfScan(buf, off);
            parts.push(buf.subarray(off, scanEnd));
            off = scanEnd;
        }
    }

    if (orientation && orientation !== 1) {
        // 放在 SOI 正後方
        parts.splice(1, 0, buildOrientationApp1(orientation));
    }
    return Buffer.concat(parts);
}

// ---------- PNG ----------

const PNG_STRIP_CHUNKS = new Set(['eXIf', 'tEXt', 'zTXt', 'iTXt', 'tIME']);

function stripPng(buf) {
    const parts = [buf.subarray(0, 8)];
    let off = 8;
    while (off < buf.length) {
        if (off + 12 > buf.length) {
            throw new InvalidImageError();
        }
        const len = buf.readUInt32BE(off);
        const type = buf.toString('ascii', off + 4, off + 8);
        const end = off + 12 + len;
        if (end > buf.length) {
            throw new InvalidImageError();
        }
        if (!PNG_STRIP_CHUNKS.has(type)) {
            parts.push(buf.subarray(off, end));
        }
        off = end;
        if (type === 'IEND') {
            break;
        }
    }
    return Buffer.concat(parts);
}

// ---------- WebP ----------

const WEBP_STRIP_CHUNKS = new Set(['EXIF', 'XMP ']);
const VP8X_FLAG_EXIF = 0x08;
const VP8X_FLAG_XMP = 0x04;

function stripWebp(buf) {
    const parts = [];
    let off = 12;
    while (off < buf.length) {
        if (off + 8 > buf.length) {
            throw new InvalidImageError();
        }
        const fourcc = buf.toString('ascii', off, off + 4);
        const size = buf.readUInt32LE(off + 4);
        const end = off + 8 + size + (size % 2);
        if (off + 8 + size > buf.length) {
            throw new InvalidImageError();
        }
        const chunkEnd = Math.min(end, buf.length);
        if (!WEBP_STRIP_CHUNKS.has(fourcc)) {
            let chunk = buf.subarray(off, chunkEnd);
            if (fourcc === 'VP8X' && size >= 1) {
                chunk = Buffer.from(chunk);
                chunk[8] &= ~(VP8X_FLAG_EXIF | VP8X_FLAG_XMP);
            }
            parts.push(chunk);
        }
        off = end;
    }
    const body = Buffer.concat(parts);
    const header = Buffer.alloc(12);
    header.write('RIFF', 0, 'ascii');
    header.writeUInt32LE(body.length + 4, 4);
    header.write('WEBP', 8, 'ascii');
    return Buffer.concat([header, body]);
}

// ---------- GIF ----------

const GIF_EXTENSION = 0x21;
const GIF_IMAGE = 0x2c;
const GIF_TRAILER = 0x3b;
const GIF_EXT_COMMENT = 0xfe;
const GIF_EXT_APPLICATION = 0xff;
/** 動畫需要的 application extension（循環次數），其餘（XMP 等）移除 */
const GIF_KEEP_APPLICATIONS = new Set(['NETSCAPE2.0', 'ANIMEXTS1.0']);

/** 色表大小：packed 最高位元為旗標，最低 3 位元決定項目數 */
function gifColorTableBytes(packed) {
    return packed & 0x80 ? 3 * (1 << ((packed & 0x07) + 1)) : 0;
}

/** 走過一串 data sub-block（長度位元組 + 資料，以 0 結束），回傳結束後的位置 */
function skipGifSubBlocks(buf, off) {
    let i = off;
    while (true) {
        if (i >= buf.length) {
            throw new InvalidImageError();
        }
        const size = buf[i];
        i += 1 + size;
        if (size === 0) {
            return i;
        }
    }
}

/**
 * 保留影像與動畫控制區塊，移除註解與 XMP 等 application extension，
 * 並在 trailer 截斷（之後附加的資料一律丟棄）。
 */
function stripGif(buf) {
    if (buf.length < 13) {
        throw new InvalidImageError();
    }
    const headerEnd = 13 + gifColorTableBytes(buf[10]);
    if (headerEnd > buf.length) {
        throw new InvalidImageError();
    }
    const parts = [buf.subarray(0, headerEnd)];
    let off = headerEnd;

    while (true) {
        if (off >= buf.length) {
            // 缺 trailer：補上，讓輸出仍是完整的 GIF
            parts.push(Buffer.from([GIF_TRAILER]));
            break;
        }
        const type = buf[off];
        if (type === GIF_TRAILER) {
            parts.push(buf.subarray(off, off + 1));
            break;
        }
        if (type === GIF_IMAGE) {
            const descEnd = off + 10;
            if (descEnd > buf.length) {
                throw new InvalidImageError();
            }
            const dataStart = descEnd + gifColorTableBytes(buf[off + 9]) + 1; // +1：LZW 最小碼長
            if (dataStart > buf.length) {
                throw new InvalidImageError();
            }
            const end = skipGifSubBlocks(buf, dataStart);
            parts.push(buf.subarray(off, end));
            off = end;
            continue;
        }
        if (type === GIF_EXTENSION) {
            if (off + 2 > buf.length) {
                throw new InvalidImageError();
            }
            const label = buf[off + 1];
            const end = skipGifSubBlocks(buf, off + 2);
            let keep = label !== GIF_EXT_COMMENT;
            if (label === GIF_EXT_APPLICATION) {
                // 第一個 sub-block 是 11 位元組的應用程式識別碼
                const id =
                    buf[off + 2] === 11
                        ? buf.toString('ascii', off + 3, off + 14)
                        : '';
                keep = GIF_KEEP_APPLICATIONS.has(id);
            }
            if (keep) {
                parts.push(buf.subarray(off, end));
            }
            off = end;
            continue;
        }
        throw new InvalidImageError();
    }
    return Buffer.concat(parts);
}

/**
 * @param {Buffer} buffer
 * @param {string} format detectImageFormat 回傳的 format
 * @returns {Buffer}
 */
function stripImageMetadata(buffer, format) {
    switch (format) {
        case 'jpeg':
            return stripJpeg(buffer);
        case 'png':
            return stripPng(buffer);
        case 'webp':
            return stripWebp(buffer);
        case 'gif':
            return stripGif(buffer);
        default:
            // 未支援的格式不該走到這裡（detectImageFormat 已擋下）
            throw new InvalidImageError();
    }
}

module.exports = {
    InvalidImageError,
    stripImageMetadata,
    readExifOrientation,
};
