#!/usr/bin/env node
// Delivery helper for the 29 November 2026 world-news front page.
//
// The artwork itself is a fixed PNG sitting next to this script. Rather than
// trusting it blindly, this program sanity-checks the image first, carries it
// harness wants deliverables (MAKEFUN_OUTPUT_DIR, falling back to /output),
// and then prove the delivered bytes match the originals by hashing both.

import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, readFile, stat } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';

const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const EXPECTED_SIDE = 1024;

const here = dirname(fileURLToPath(import.meta.url));
const sourcePath = join(here, 'entry.png');
const targetDir = resolve(process.env.MAKEFUN_OUTPUT_DIR || '/output');
const targetPath = join(targetDir, 'entry.png');

// Read just the head of the file: the 8-byte signature plus the IHDR chunk
// header is enough to confirm format and pixel dimensions.
async function inspectImage(path) {
  const info = await stat(path);
  const whole = await readFile(path);
  const header = whole.subarray(0, 24);
  const signatureOk = PNG_MAGIC.every((byte, i) => header[i] === byte);
  if (!signatureOk) {
    throw new Error(`${path} does not start with a PNG signature`);
  }
  const chunkName = header.toString('ascii', 12, 16);
  if (chunkName !== 'IHDR') {
    throw new Error(`expected IHDR as first chunk, found "${chunkName}"`);
  }
  return {
    width: header.readUInt32BE(16),
    height: header.readUInt32BE(20),
    size: info.size,
  };
}

async function digestOf(path) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) {
    hash.update(chunk);
  }
  return hash.digest('hex');
}

const meta = await inspectImage(sourcePath);
if (meta.width !== EXPECTED_SIDE || meta.height !== EXPECTED_SIDE) {
  throw new Error(
    `front page should be ${EXPECTED_SIDE}x${EXPECTED_SIDE}, got ${meta.width}x${meta.height}`,
  );
}

await mkdir(targetDir, { recursive: true });
await pipeline(createReadStream(sourcePath), createWriteStream(targetPath));

const [before, after] = await Promise.all([digestOf(sourcePath), digestOf(targetPath)]);
if (before !== after) {
  throw new Error(`hash mismatch after copy: source ${before}, delivered ${after}`);
}

console.log(
  `delivered entry.png (${meta.width}x${meta.height}, ${meta.size} bytes) -> ${targetPath} sha256=${after}`,
);
