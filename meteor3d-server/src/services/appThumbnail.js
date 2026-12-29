const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const sharp = require('sharp');

const directory = path.join(__dirname, '../../uploads/thumbnails');
const urlPrefix = '/uploads/thumbnails/';
const ownedFilename = /^app-[0-9a-f-]{36}\.webp$/;

async function prepareAppThumbnail(buffer) {
    const image = sharp(buffer, { limitInputPixels: 2_000_000 });
    if ((await image.metadata()).format !== 'png') {
        throw new Error('App cover must be a PNG');
    }
    return image.resize({ width: 640, height: 640, fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 83 })
        .toBuffer();
}

async function writeAppThumbnail(buffer) {
    const filename = `app-${randomUUID()}.webp`;
    await fs.mkdir(directory, { recursive: true });
    await fs.writeFile(path.join(directory, filename), buffer, { flag: 'wx' });
    return urlPrefix + filename;
}

async function removeAppThumbnail(url) {
    const filename = url?.startsWith(urlPrefix) && url.slice(urlPrefix.length);
    if (!filename || !ownedFilename.test(filename)) return;
    try {
        await fs.unlink(path.join(directory, filename));
    } catch (error) {
        if (error.code !== 'ENOENT') console.warn('清理应用封面失败:', error.message);
    }
}

module.exports = { prepareAppThumbnail, writeAppThumbnail, removeAppThumbnail };
