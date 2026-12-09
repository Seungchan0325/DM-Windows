import fs from 'node:fs';
import path from 'node:path';

const iconsDir = path.resolve(process.cwd(), 'resources', 'icons');
const sizes = [16, 32, 64, 128, 256];
const images = sizes.map((size) => {
  const file = path.join(iconsDir, `icon-${size}.png`);
  return { size, data: fs.readFileSync(file) };
});

// ICO header: 6 bytes + 16 bytes per directory entry (PNG-compressed entries supported since Vista)
const header = Buffer.alloc(6);
header.writeUInt16LE(0, 0); // reserved
header.writeUInt16LE(1, 2); // type = ICO
header.writeUInt16LE(images.length, 4);

const entries = [];
let offset = 6 + images.length * 16;

for (const img of images) {
  const entry = Buffer.alloc(16);
  entry.writeUInt8(img.size >= 256 ? 0 : img.size, 0); // width (0 = 256)
  entry.writeUInt8(img.size >= 256 ? 0 : img.size, 1); // height (0 = 256)
  entry.writeUInt8(0, 2); // color palette
  entry.writeUInt8(0, 3); // reserved
  entry.writeUInt16LE(1, 4); // color planes
  entry.writeUInt16LE(32, 6); // bits per pixel
  entry.writeUInt32LE(img.data.length, 8); // size
  entry.writeUInt32LE(offset, 12); // offset
  entries.push(entry);
  offset += img.data.length;
}

const ico = Buffer.concat([header, ...entries, ...images.map((i) => i.data)]);
const outPath = path.join(iconsDir, 'icon.ico');
fs.writeFileSync(outPath, ico);
console.log(`Generated ${outPath} (${ico.length} bytes, ${images.length} sizes)`);
