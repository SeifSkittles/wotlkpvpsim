// Dependency-free, deterministic ZIP for the original 3.3.5a addon client.
import { readFileSync, readdirSync, mkdirSync, writeFileSync, copyFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateRawSync } from 'node:zlib';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const folder = path.join(root, 'addon', 'OnyxiaPvE');
const toc = readFileSync(path.join(folder, 'OnyxiaPvE.toc'), 'utf8');
const version = toc.match(/^## Version: ([\d.]+)\s*$/m)?.[1];
if (!version || !/^## Interface: 30300\s*$/m.test(toc)) throw new Error('Missing 3.3.5a addon manifest/version.');
const files = readdirSync(folder).filter(name => /\.(lua|toc|md)$/.test(name) || name === 'LICENSE').sort();
for (const name of toc.split(/\r?\n/).map(line => line.trim()).filter(line => line && !line.startsWith('#'))) {
	if (!files.includes(name)) throw new Error(`Missing addon manifest file: ${name}`);
}
if (!files.includes('LICENSE') || !files.includes('CREDITS.md')) throw new Error('Addon license and attribution must ship in the ZIP.');

const crcTable = Array.from({ length: 256 }, (_, i) => {
	let crc = i;
	for (let b = 0; b < 8; b++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
	return crc >>> 0;
});
function crc32(data) {
	let crc = 0xffffffff;
	for (const byte of data) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 255];
	return (crc ^ 0xffffffff) >>> 0;
}
const records = [], central = [];
let offset = 0;
for (const file of files) {
	const name = Buffer.from(`OnyxiaPvE/${file}`, 'utf8');
	const content = readFileSync(path.join(folder, file));
	const compressed = deflateRawSync(content);
	const crc = crc32(content);
	const header = Buffer.alloc(30);
	header.writeUInt32LE(0x04034b50, 0);
	header.writeUInt16LE(20, 4);
	header.writeUInt16LE(0x800, 6);
	header.writeUInt16LE(8, 8);
	header.writeUInt16LE(0x5c21, 12); // 2026-01-01, fixed for reproducibility.
	header.writeUInt32LE(crc, 14);
	header.writeUInt32LE(compressed.length, 18);
	header.writeUInt32LE(content.length, 22);
	header.writeUInt16LE(name.length, 26);
	records.push(header, name, compressed);
	const directory = Buffer.alloc(46);
	directory.writeUInt32LE(0x02014b50, 0);
	directory.writeUInt16LE(20, 4);
	directory.writeUInt16LE(20, 6);
	directory.writeUInt16LE(0x800, 8);
	directory.writeUInt16LE(8, 10);
	directory.writeUInt16LE(0x5c21, 14);
	directory.writeUInt32LE(crc, 16);
	directory.writeUInt32LE(compressed.length, 20);
	directory.writeUInt32LE(content.length, 24);
	directory.writeUInt16LE(name.length, 28);
	directory.writeUInt32LE(offset, 42);
	central.push(directory, name);
	offset += header.length + name.length + compressed.length;
}
const directory = Buffer.concat(central);
const end = Buffer.alloc(22);
end.writeUInt32LE(0x06054b50, 0);
end.writeUInt16LE(files.length, 8);
end.writeUInt16LE(files.length, 10);
end.writeUInt32LE(directory.length, 12);
end.writeUInt32LE(offset, 16);
const archive = Buffer.concat([...records, directory, end]);
mkdirSync(path.join(root, 'release'), { recursive: true });
mkdirSync(path.join(root, 'dist', 'wotlk'), { recursive: true });
const filename = `OnyxiaPvE-${version}.zip`;
writeFileSync(path.join(root, 'release', filename), archive);
copyFileSync(path.join(root, 'release', filename), path.join(root, 'dist', 'wotlk', filename));
console.log(`Built ${filename}: ${files.length} files, ${archive.length} bytes. Extract OnyxiaPvE into Interface/AddOns/.`);
