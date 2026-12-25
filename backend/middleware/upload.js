const fs = require('fs');
const path = require('path');
const multer = require('multer');
const env = require('../config/env');
const { randomToken } = require('../utils/crypto');
const { badRequest } = require('../utils/errors');

fs.mkdirSync(env.uploadDir, { recursive: true });

/** Trust the file's own bytes, not its name or the type the browser claims. SVG is refused because it can carry scripts. */
const sniff = (b) => {
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  return null;
};

const memory = (mb) => multer({ storage: multer.memoryStorage(), limits: { fileSize: mb * 1024 * 1024, files: 1 } }).single('file');

const image = [memory(3), async (req, _res, next) => {
  try {
    if (!req.file) return next(badRequest('Choose an image'));
    const ext = sniff(req.file.buffer);
    if (!ext) return next(badRequest('Use a PNG, JPG or WebP image'));
    const name = `${randomToken(16)}.${ext}`;
    await fs.promises.writeFile(path.join(env.uploadDir, name), req.file.buffer);
    req.file.url = `/uploads/${name}`;
    return next();
  } catch (err) { return next(err); }
}];

module.exports = { image, sheet: memory(5) };
