import test from "node:test";
import assert from "node:assert/strict";
import { Mp3Encoder } from "@breezystack/lamejs";
import sharp from "sharp";
import { MediaError, uploadDataUrl } from "../lib/server/media.ts";
import { clipboardFiles, compressImageFile } from "../lib/image-input.ts";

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

for (const format of ["jpeg", "png", "webp"]) {
  test(`normalizes ${format} to JPEG and removes metadata`, async () => {
    const db = memoryStorage();
    const bytes = await image(1280, 40).withMetadata().toFormat(format).toBuffer();
    const { path, url } = await uploadDataUrl(db, dataUrl(`image/${format}`, bytes), "shares", "image");
    assert.equal(db.uploads.length, 1);
    const [file] = db.uploads;
    assert.equal(path, file.path);
    assert.match(file.path, /^shares\/.+\.jpg$/);
    assert.equal(url, `memory://media/${file.path}`);
    assert.equal(file.contentType, "image/jpeg");
    const meta = await sharp(file.buffer).metadata();
    assert.deepEqual([meta.format, meta.width, meta.height, meta.exif], ["jpeg", 1280, 40, undefined]);
  });
}

test("clipboard extraction uses file items only and never adds duplicate representations", () => {
  const image = new File(["image"], "image.png", { type: "image/png" });
  const items = [{ kind: "string" }, { kind: "file", getAsFile: () => image }];
  assert.deepEqual(clipboardFiles({files:[image],items}),[image]);
  assert.deepEqual(clipboardFiles({files:[],items}),[image]);
  assert.deepEqual(clipboardFiles({items:[{kind:"string"}]}),[]);
});

test("an extensionless clipboard image still needs a matching signature and MIME", async () => {
  const bytes=await image().png().toBuffer();
  const renamed=new File([bytes], "image", {type:"image/jpeg"});
  const unnamed=new File([bytes], "", {type:"image/png"});
  await assert.rejects(compressImageFile(renamed, "clipboard"), /图片格式不符/);
  await assert.rejects(compressImageFile(unnamed), /图片格式不符/);
  await assert.rejects(compressImageFile(new File([bytes], "fake.exe", {type:"image/png"}), "clipboard"), /图片格式不符/);
});

test("stored JPEG uses quality 30, flattens transparency to white and strips trailing bytes",async () => {
  const db = memoryStorage();
  const bytes = await sharp({ create: {width:96,height:64,channels:4,background:"#00000000"} }).png().toBuffer();
  await uploadDataUrl(db,dataUrl("image/png",Buffer.concat([bytes,Buffer.from("trailing-test-data")])),"questions","image");
  const stored = db.uploads[0].buffer;
  assert(!stored.includes("trailing-test-data"));
  const expected=await sharp(bytes).flatten({background:"#fff"}).jpeg({quality:30,mozjpeg:true}).toBuffer();
  assert.deepEqual(stored,expected);
  assert((await sharp(stored).raw().toBuffer()).every(n=>n>250));
});

test("rejects disguised files, truncated images and malformed Base64", async () => {
  const png = await image().png().toBuffer();
  const jpeg = await image().jpeg().toBuffer();
  await reject(dataUrl("image/jpeg", jpeg.subarray(0, 18)));
  await reject(dataUrl("image/jpeg", png));
  await reject(dataUrl("image/jpeg",Buffer.from([0xff,0xd8,0xff,0,1,2,3])));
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
