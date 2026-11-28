class InvalidImageError extends Error {
    constructor(message = '圖片檔案格式錯誤') {
        super(message);
        this.name = 'InvalidImageError';
    }
}

// ---------- JPEG ----------

const JPEG_MARKER_PREFIX = 0xff;
const JPEG_MARKER_SOS = 0xda; // Start of Scan：之後接壓縮影像資料
const JPEG_MARKER_EOI = 0xd9; // End of Image
const JPEG_MARKER_APP1 = 0xe1; // EXIF／XMP
const JPEG_MARKER_APP2 = 0xe2; // ICC 色彩設定檔／MPF
const JPEG_MARKER_APP13 = 0xed; // Photoshop IPTC
/** JPEG 中會帶個資的 APPn 區段 */
const JPEG_PRIVATE_DATA_MARKERS = new Set([
    JPEG_MARKER_APP1,
    JPEG_MARKER_APP13,
]);
/** 沒有長度欄位的獨立 marker（TEM、RST0–RST7、SOI） */
const JPEG_STANDALONE_MARKERS = new Set([
    0x01, 0xd0, 0xd1, 0xd2, 0xd3, 0xd4, 0xd5, 0xd6, 0xd7, 0xd8,
]);
const JPEG_SOI_BYTES = 2;
const JPEG_MARKER_BYTES = 2;
const JPEG_SEGMENT_HEADER_BYTES = 4; // marker（2）＋長度欄位（2）
const EXIF_HEADER = Buffer.from('Exif\0\0', 'binary');
/** APP2 中的 MPF（多圖格式）索引：指向 EOI 之後附加的副圖，副圖會被截掉，索引一併移除 */
const MPF_HEADER = Buffer.from('MPF\0', 'binary');

const EXIF_TAG_ORIENTATION = 0x0112;
const EXIF_TYPE_SHORT = 3;
const EXIF_IFD_ENTRY_BYTES = 12;
const MIN_ORIENTATION = 1;
const MAX_ORIENTATION = 8;

/**
 * 從 EXIF APP1 內容讀出 Orientation（1..8），讀不到回 null。
 * @param {Buffer} app1Payload APP1 內容（不含 marker 與長度欄位）
 */
function readExifOrientation(app1Payload) {
    try {
        if (
            app1Payload.length < 14 ||
            !app1Payload.subarray(0, EXIF_HEADER.length).equals(EXIF_HEADER)
        ) {
            return null;
        }
        const tiffData = app1Payload.subarray(EXIF_HEADER.length);
        const byteOrder = tiffData.toString('ascii', 0, 2);
        const isLittleEndian = byteOrder === 'II';
        if (!isLittleEndian && byteOrder !== 'MM') {
            return null;
        }
        const readUint16 = position =>
            isLittleEndian
                ? tiffData.readUInt16LE(position)
                : tiffData.readUInt16BE(position);
        const readUint32 = position =>
            isLittleEndian
                ? tiffData.readUInt32LE(position)
                : tiffData.readUInt32BE(position);

        const ifd0Offset = readUint32(4);
        const entryCount = readUint16(ifd0Offset);
        for (let entryIndex = 0; entryIndex < entryCount; entryIndex++) {
            const entryOffset =
                ifd0Offset + 2 + entryIndex * EXIF_IFD_ENTRY_BYTES;
            if (readUint16(entryOffset) === EXIF_TAG_ORIENTATION) {
                const orientation = readUint16(entryOffset + 8);
                return orientation >= MIN_ORIENTATION &&
                    orientation <= MAX_ORIENTATION
                    ? orientation
                    : null;
            }
        }
    } catch (_) {
        // EXIF 毀損就當作沒有方向資訊
    }
    return null;
}

/** 只含 Orientation 的最小 EXIF APP1 區段（含 marker 與長度欄位） */
function buildOrientationApp1(orientation) {
    const tiffData = Buffer.alloc(26);
    tiffData.write('MM', 0, 'ascii'); // big-endian
    tiffData.writeUInt16BE(42, 2); // TIFF 識別碼
    tiffData.writeUInt32BE(8, 4); // IFD0 位置
    tiffData.writeUInt16BE(1, 8); // 1 筆 entry
    tiffData.writeUInt16BE(EXIF_TAG_ORIENTATION, 10);
    tiffData.writeUInt16BE(EXIF_TYPE_SHORT, 12);
    tiffData.writeUInt32BE(1, 14); // 值的個數
    tiffData.writeUInt16BE(orientation, 18);
    tiffData.writeUInt32BE(0, 22); // 沒有下一個 IFD
    const app1Payload = Buffer.concat([EXIF_HEADER, tiffData]);
    const segmentHeader = Buffer.from([
        JPEG_MARKER_PREFIX,
        JPEG_MARKER_APP1,
        0,
        0,
    ]);
    // 長度欄位包含自己的 2 位元組
    segmentHeader.writeUInt16BE(app1Payload.length + 2, 2);
    return Buffer.concat([segmentHeader, app1Payload]);
}

/**
 * 從 SOS 區段結束處往後掃過壓縮影像資料，回傳下一個 marker 的位置。
 * 壓縮資料中的 0xFF 會以 FF00 跳脫，FFD0–FFD7 是重新同步標記，兩者都屬於資料本身。
 * 找不到 marker（檔案被截斷）時回傳檔案長度。
 */
function findScanDataEnd(jpegBuffer, scanDataStart) {
    let position = scanDataStart;
    while (position < jpegBuffer.length - 1) {
        if (jpegBuffer[position] === JPEG_MARKER_PREFIX) {
            const nextByte = jpegBuffer[position + 1];
            const isEscapedByte = nextByte === 0x00;
            const isRestartMarker = nextByte >= 0xd0 && nextByte <= 0xd7;
            if (isEscapedByte || isRestartMarker) {
                position += 2;
                continue;
            }
            return position;
        }
        position += 1;
    }
    return jpegBuffer.length;
}

function isPrivateDataSegment(marker, segmentPayload) {
    if (JPEG_PRIVATE_DATA_MARKERS.has(marker)) {
        return true;
    }
    return (
        marker === JPEG_MARKER_APP2 &&
        segmentPayload.length >= MPF_HEADER.length &&
        segmentPayload.subarray(0, MPF_HEADER.length).equals(MPF_HEADER)
    );
}

/**
 * 逐一走過所有區段（包含 progressive JPEG 在 SOS 之間的區段），
 * 移除帶個資的區段，並在 EOI 截斷：EOI 之後常附加 Motion Photo 影片、
 * MPF 副圖（各自帶 EXIF）、廠商 trailer，都可能含 GPS。
 */
function stripJpeg(jpegBuffer) {
    const keptParts = [jpegBuffer.subarray(0, JPEG_SOI_BYTES)];
    let orientation = null;
    let offset = JPEG_SOI_BYTES;

    while (offset < jpegBuffer.length) {
        if (
            jpegBuffer[offset] !== JPEG_MARKER_PREFIX ||
            offset + 1 >= jpegBuffer.length
        ) {
            throw new InvalidImageError();
        }
        const marker = jpegBuffer[offset + 1];
        if (marker === JPEG_MARKER_PREFIX) {
            offset += 1; // 填充位元組
            continue;
        }
        if (marker === JPEG_MARKER_EOI) {
            keptParts.push(
                jpegBuffer.subarray(offset, offset + JPEG_MARKER_BYTES)
            );
            break; // EOI 之後的資料一律丟棄
        }
        if (JPEG_STANDALONE_MARKERS.has(marker)) {
            keptParts.push(
                jpegBuffer.subarray(offset, offset + JPEG_MARKER_BYTES)
            );
            offset += JPEG_MARKER_BYTES;
            continue;
        }
        if (offset + JPEG_SEGMENT_HEADER_BYTES > jpegBuffer.length) {
            throw new InvalidImageError();
        }
        // 長度欄位包含自己的 2 位元組，不含 marker
        const segmentLength = jpegBuffer.readUInt16BE(offset + 2);
        const segmentEnd = offset + JPEG_MARKER_BYTES + segmentLength;
        if (segmentLength < 2 || segmentEnd > jpegBuffer.length) {
            throw new InvalidImageError();
        }
        const segmentPayload = jpegBuffer.subarray(
            offset + JPEG_SEGMENT_HEADER_BYTES,
            segmentEnd
        );
        if (isPrivateDataSegment(marker, segmentPayload)) {
            if (marker === JPEG_MARKER_APP1 && orientation === null) {
                orientation = readExifOrientation(segmentPayload);
            }
        } else {
            keptParts.push(jpegBuffer.subarray(offset, segmentEnd));
        }
        offset = segmentEnd;

        if (marker === JPEG_MARKER_SOS) {
            const scanDataEnd = findScanDataEnd(jpegBuffer, offset);
            keptParts.push(jpegBuffer.subarray(offset, scanDataEnd));
            offset = scanDataEnd;
        }
    }

    if (orientation && orientation !== MIN_ORIENTATION) {
        // 放在 SOI 正後方
        keptParts.splice(1, 0, buildOrientationApp1(orientation));
    }
    return Buffer.concat(keptParts);
}

// ---------- PNG ----------

const PNG_SIGNATURE_BYTES = 8;
const PNG_CHUNK_OVERHEAD_BYTES = 12; // 長度（4）＋類型（4）＋CRC（4）
const PNG_PRIVATE_DATA_CHUNKS = new Set([
    'eXIf',
    'tEXt',
    'zTXt',
    'iTXt',
    'tIME',
]);

function stripPng(pngBuffer) {
    const keptParts = [pngBuffer.subarray(0, PNG_SIGNATURE_BYTES)];
    let offset = PNG_SIGNATURE_BYTES;
    while (offset < pngBuffer.length) {
        if (offset + PNG_CHUNK_OVERHEAD_BYTES > pngBuffer.length) {
            throw new InvalidImageError();
        }
        const chunkDataLength = pngBuffer.readUInt32BE(offset);
        const chunkType = pngBuffer.toString('ascii', offset + 4, offset + 8);
        const chunkEnd = offset + PNG_CHUNK_OVERHEAD_BYTES + chunkDataLength;
        if (chunkEnd > pngBuffer.length) {
            throw new InvalidImageError();
        }
        if (!PNG_PRIVATE_DATA_CHUNKS.has(chunkType)) {
            keptParts.push(pngBuffer.subarray(offset, chunkEnd));
        }
        offset = chunkEnd;
        if (chunkType === 'IEND') {
            break; // IEND 之後的資料一律丟棄
        }
    }
    return Buffer.concat(keptParts);
}

// ---------- WebP ----------

const WEBP_RIFF_HEADER_BYTES = 12; // 'RIFF'＋檔案長度＋'WEBP'
const WEBP_CHUNK_HEADER_BYTES = 8; // 類型（4）＋長度（4）
const WEBP_PRIVATE_DATA_CHUNKS = new Set(['EXIF', 'XMP ']);
const VP8X_FLAG_EXIF = 0x08;
const VP8X_FLAG_XMP = 0x04;
const VP8X_FLAGS_OFFSET = WEBP_CHUNK_HEADER_BYTES; // 旗標是 VP8X 資料的第一個位元組

function stripWebp(webpBuffer) {
    const keptChunks = [];
    let offset = WEBP_RIFF_HEADER_BYTES;
    while (offset < webpBuffer.length) {
        if (offset + WEBP_CHUNK_HEADER_BYTES > webpBuffer.length) {
            throw new InvalidImageError();
        }
        const chunkType = webpBuffer.toString('ascii', offset, offset + 4);
        const chunkDataSize = webpBuffer.readUInt32LE(offset + 4);
        const chunkDataEnd = offset + WEBP_CHUNK_HEADER_BYTES + chunkDataSize;
        if (chunkDataEnd > webpBuffer.length) {
            throw new InvalidImageError();
        }
        // 奇數長度的 chunk 後面有 1 位元組補齊；最後一個 chunk 可能省略
        const paddedChunkEnd = chunkDataEnd + (chunkDataSize % 2);
        const chunkEnd = Math.min(paddedChunkEnd, webpBuffer.length);
        if (!WEBP_PRIVATE_DATA_CHUNKS.has(chunkType)) {
            let chunk = webpBuffer.subarray(offset, chunkEnd);
            if (chunkType === 'VP8X' && chunkDataSize >= 1) {
                chunk = Buffer.from(chunk);
                chunk[VP8X_FLAGS_OFFSET] &= ~(VP8X_FLAG_EXIF | VP8X_FLAG_XMP);
            }
            keptChunks.push(chunk);
        }
        offset = paddedChunkEnd;
    }
    const chunksData = Buffer.concat(keptChunks);
    const riffHeader = Buffer.alloc(WEBP_RIFF_HEADER_BYTES);
    riffHeader.write('RIFF', 0, 'ascii');
    riffHeader.writeUInt32LE(chunksData.length + 4, 4); // 長度包含 'WEBP' 4 位元組
    riffHeader.write('WEBP', 8, 'ascii');
    return Buffer.concat([riffHeader, chunksData]);
}

// ---------- GIF ----------

const GIF_BLOCK_EXTENSION = 0x21;
const GIF_BLOCK_IMAGE = 0x2c;
const GIF_BLOCK_TRAILER = 0x3b;
const GIF_EXTENSION_COMMENT = 0xfe;
const GIF_EXTENSION_APPLICATION = 0xff;
/** 檔頭（6）＋邏輯螢幕描述（7） */
const GIF_HEADER_BYTES = 13;
/** 邏輯螢幕描述中的 packed fields 位置（含全域色表旗標） */
const GIF_SCREEN_PACKED_FIELDS_OFFSET = 10;
const GIF_IMAGE_DESCRIPTOR_BYTES = 10;
/** 影像描述中的 packed fields 位置（含區域色表旗標），相對於區塊開頭 */
const GIF_IMAGE_PACKED_FIELDS_OFFSET = 9;
const GIF_LZW_CODE_SIZE_BYTES = 1;
const GIF_APPLICATION_ID_BYTES = 11;
/** 動畫需要的 application extension（循環次數），其餘（XMP 等）移除 */
const GIF_KEPT_APPLICATIONS = new Set(['NETSCAPE2.0', 'ANIMEXTS1.0']);

/** 色表大小：packed fields 最高位元為「有色表」旗標，最低 3 位元決定項目數 */
function getGifColorTableBytes(packedFields) {
    const hasColorTable = (packedFields & 0x80) !== 0;
    return hasColorTable ? 3 * (1 << ((packedFields & 0x07) + 1)) : 0;
}

/** 走過一串 data sub-block（長度位元組＋資料，以長度 0 結束），回傳結束後的位置 */
function findSubBlocksEnd(gifBuffer, subBlocksStart) {
    let position = subBlocksStart;
    while (true) {
        if (position >= gifBuffer.length) {
            throw new InvalidImageError();
        }
        const subBlockSize = gifBuffer[position];
        position += 1 + subBlockSize;
        if (subBlockSize === 0) {
            return position;
        }
    }
}

/**
 * 保留影像與動畫控制區塊，移除註解與 XMP 等 application extension，
 * 並在 trailer 截斷（之後附加的資料一律丟棄）。
 */
function stripGif(gifBuffer) {
    if (gifBuffer.length < GIF_HEADER_BYTES) {
        throw new InvalidImageError();
    }
    const headerEnd =
        GIF_HEADER_BYTES +
        getGifColorTableBytes(gifBuffer[GIF_SCREEN_PACKED_FIELDS_OFFSET]);
    if (headerEnd > gifBuffer.length) {
        throw new InvalidImageError();
    }
    const keptParts = [gifBuffer.subarray(0, headerEnd)];
    let offset = headerEnd;

    while (true) {
        if (offset >= gifBuffer.length) {
            // 缺 trailer：補上，讓輸出仍是完整的 GIF
            keptParts.push(Buffer.from([GIF_BLOCK_TRAILER]));
            break;
        }
        const blockType = gifBuffer[offset];

        if (blockType === GIF_BLOCK_TRAILER) {
            keptParts.push(gifBuffer.subarray(offset, offset + 1));
            break;
        }

        if (blockType === GIF_BLOCK_IMAGE) {
            const descriptorEnd = offset + GIF_IMAGE_DESCRIPTOR_BYTES;
            if (descriptorEnd > gifBuffer.length) {
                throw new InvalidImageError();
            }
            const imageDataStart =
                descriptorEnd +
                getGifColorTableBytes(
                    gifBuffer[offset + GIF_IMAGE_PACKED_FIELDS_OFFSET]
                ) +
                GIF_LZW_CODE_SIZE_BYTES;
            if (imageDataStart > gifBuffer.length) {
                throw new InvalidImageError();
            }
            const imageBlockEnd = findSubBlocksEnd(gifBuffer, imageDataStart);
            keptParts.push(gifBuffer.subarray(offset, imageBlockEnd));
            offset = imageBlockEnd;
            continue;
        }

        if (blockType === GIF_BLOCK_EXTENSION) {
            if (offset + 2 > gifBuffer.length) {
                throw new InvalidImageError();
            }
            const extensionLabel = gifBuffer[offset + 1];
            const extensionEnd = findSubBlocksEnd(gifBuffer, offset + 2);
            let shouldKeep = extensionLabel !== GIF_EXTENSION_COMMENT;
            if (extensionLabel === GIF_EXTENSION_APPLICATION) {
                // 第一個 sub-block 是 11 位元組的應用程式識別碼
                const hasApplicationId =
                    gifBuffer[offset + 2] === GIF_APPLICATION_ID_BYTES;
                const applicationId = hasApplicationId
                    ? gifBuffer.toString(
                          'ascii',
                          offset + 3,
                          offset + 3 + GIF_APPLICATION_ID_BYTES
                      )
                    : '';
                shouldKeep = GIF_KEPT_APPLICATIONS.has(applicationId);
            }
            if (shouldKeep) {
                keptParts.push(gifBuffer.subarray(offset, extensionEnd));
            }
            offset = extensionEnd;
            continue;
        }

        throw new InvalidImageError();
    }
    return Buffer.concat(keptParts);
}

/**
 * @param {Buffer} imageBuffer
 * @param {string} format detectImageFormat 回傳的 format
 * @returns {Buffer}
 */
function stripImageMetadata(imageBuffer, format) {
    switch (format) {
        case 'jpeg':
            return stripJpeg(imageBuffer);
        case 'png':
            return stripPng(imageBuffer);
        case 'webp':
            return stripWebp(imageBuffer);
        case 'gif':
            return stripGif(imageBuffer);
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
