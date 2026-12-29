import test from "node:test";
import assert from "node:assert/strict";
import { Mp3Encoder } from "@breezystack/lamejs";
import sharp from "sharp";
import { MediaError, uploadDataUrl } from "../lib/server/media.ts";

function memoryStorage() {
  const uploads = [];
  const bucket = {
    upload(path, buffer, options) {
      uploads.push({ path, buffer, ...options });
      return { error: null };
    },
    getPublicUrl(path) {
      return { data: { publicUrl: `memory://media/${path}` } };
    },
  };
  function from(name) {
    assert.equal(name, "media");
    return bucket;
  }
  return { uploads, storage: { from } };
}

const dataUrl = (mime, bytes) => `data:${mime};base64,${bytes.toString("base64")}`;
const image = (width = 48, height = 40) =>
  sharp({ create: { width, height, channels: 3, background: "#222" } });

function silence() {
  const encoder = new Mp3Encoder(1, 24000, 48);
  return Buffer.concat([
    Buffer.from(encoder.encodeBuffer(new Int16Array(2400))),
    Buffer.from(encoder.flush()),
  ]);
}

async function reject(url, kind = "image") {
  const db = memoryStorage();
  await assert.rejects(uploadDataUrl(db, url, "answers", kind), MediaError);
  assert.equal(db.uploads.length, 0);
}

for (const format of ["png", "webp"]) {
  test(`normalizes ${format} to WebP and removes metadata`, async () => {
    const db = memoryStorage();
    const bytes = await image(1280, 40).withMetadata().toFormat(format).toBuffer();
    const { path, url } = await uploadDataUrl(db, dataUrl(`image/${format}`, bytes), "shares", "image");
    assert.equal(db.uploads.length, 1);
    const [file] = db.uploads;
    assert.equal(path, file.path);
    assert.match(file.path, /^shares\/.+\.webp$/);
    assert.equal(url, `memory://media/${file.path}`);
    assert.equal(file.contentType, "image/webp");
    const meta = await sharp(file.buffer).metadata();
    assert.deepEqual([meta.format, meta.width, meta.height, meta.exif], ["webp", 1280, 40, undefined]);
  });
}

test("rejects disguised files, truncated images and malformed Base64", async () => {
  const png = await image().png().toBuffer();
  await reject(dataUrl("image/png", Buffer.from("<svg/>")));
  await reject(dataUrl("image/png", png.subarray(0, 12)));
  await reject("data:image/webp;base64,%%%");
});

test("rejects mismatched image declarations and cross-kind uploads", async () => {
  const png = await image().png().toBuffer();
  await reject(dataUrl("image/webp", png));
  await reject(dataUrl("image/png", await image().webp().toBuffer()));
  await reject(dataUrl("image/png", png), "voice");
  await reject(dataUrl("audio/mpeg", silence()));
});

test("rejects images wider or taller than 1280 pixels", async () => {
  await reject(dataUrl("image/png", await image(1281, 1).png().toBuffer()));
  await reject(dataUrl("image/webp", await image(1, 1281).webp().toBuffer()));
});

test("rejects oversized uploads even with valid image and voice headers", async () => {
  const png = await image().png().toBuffer();
  await reject(dataUrl("image/png", Buffer.concat([png], 1.5 * 1024 * 1024 + 1)));
  const mp3 = silence();
  const copies = Math.floor(320 * 1024 / mp3.length) + 1;
  await reject(dataUrl("audio/mpeg", Buffer.concat(Array(copies).fill(mp3))), "voice");
});

test("rejects invalid, truncated and damaged voice frames", async () => {
  const mp3 = silence();
  await reject(dataUrl("audio/mpeg", Buffer.alloc(288)), "voice");
  await reject(dataUrl("audio/mpeg", mp3.subarray(0, -1)), "voice");
  mp3[144] = 0;
  await reject(dataUrl("audio/mpeg", mp3), "voice");
});

test("stores a mono MP3 from the in-app encoder unchanged", async () => {
  const db = memoryStorage();
  const mp3 = silence();
  await uploadDataUrl(db, dataUrl("audio/mpeg", mp3), "projects", "voice");
  assert.equal(db.uploads.length, 1);
  const [file] = db.uploads;
  assert.match(file.path, /^projects\/.+\.mp3$/);
  assert.equal(file.contentType, "audio/mpeg");
  assert.deepEqual(file.buffer, mp3);
});
