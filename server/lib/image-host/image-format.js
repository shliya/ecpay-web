/**
 * 圖片格式判斷：一律看檔頭 magic bytes，不信任副檔名與 Content-Type。
 *
 * 刻意不收 SVG：SVG 是 XML，可內嵌 <script>，放在公開網址等於開 XSS 洞。
 */

const FORMATS = {
    png: { mime: 'image/png', ext: 'png' },
    jpeg: { mime: 'image/jpeg', ext: 'jpg' },
    gif: { mime: 'image/gif', ext: 'gif' },
    webp: { mime: 'image/webp', ext: 'webp' },
};

const PNG_SIGNATURE = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);

/**
 * @param {Buffer} buffer
 * @returns {{ format: string, mime: string, ext: string } | null}
 */
function detectImageFormat(buffer) {
    if (!Buffer.isBuffer(buffer) || buffer.length < 12) {
        return null;
    }

    if (buffer.subarray(0, 8).equals(PNG_SIGNATURE)) {
        return { format: 'png', ...FORMATS.png };
    }
    if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
        return { format: 'jpeg', ...FORMATS.jpeg };
    }
    const head6 = buffer.toString('ascii', 0, 6);
    if (head6 === 'GIF87a' || head6 === 'GIF89a') {
        return { format: 'gif', ...FORMATS.gif };
    }
    if (
        buffer.toString('ascii', 0, 4) === 'RIFF' &&
        buffer.toString('ascii', 8, 12) === 'WEBP'
    ) {
        return { format: 'webp', ...FORMATS.webp };
    }
    return null;
}

module.exports = {
    detectImageFormat,
};
