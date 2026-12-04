import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import { processImage } from "./process.js";

test("decodes JPEG and returns metadata-free WebP", async () => {
  const jpeg = await sharp({
    create: { width: 4, height: 3, channels: 3, background: "#ff0000" },
  }).jpeg().withMetadata({ comment: "private metadata" }).toBuffer();
  const result = await processImage(jpeg);
  const metadata = await sharp(result.body).metadata();
  assert.equal(result.contentType, "image/webp");
  assert.equal(metadata.format, "webp");
  assert.equal(metadata.width, 4);
  assert.equal(metadata.height, 3);
  assert.equal(metadata.exif, undefined);
});

test("rejects GIF and oversized dimensions", async () => {
  const gif = await sharp({
    create: { width: 1, height: 1, channels: 3, background: "#000000" },
  }).gif().toBuffer();
  await assert.rejects(() => processImage(gif), (error) => error.code === "INVALID_FILE");

  const widePng = await sharp({
    create: { width: 4097, height: 1, channels: 3, background: "#000000" },
  }).png().toBuffer();
  await assert.rejects(() => processImage(widePng), (error) => error.code === "INVALID_FILE");
});

test("rejects empty and over-5MB payloads with stable errors", async () => {
  await assert.rejects(() => processImage(Buffer.alloc(0)), (error) => error.code === "INVALID_FILE");
  await assert.rejects(
    () => processImage(Buffer.alloc(5 * 1024 * 1024 + 1)),
    (error) => error.status === 413 && error.code === "FILE_TOO_LARGE",
  );
});
