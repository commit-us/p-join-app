import test from "node:test";
import assert from "node:assert/strict";
import { attachmentType, safeFilename, MAX_ATTACHMENT_BYTES, createAttachmentStorage } from "./attachment-storage.js";

test("file names cannot control storage paths; content is checked independently of supplied MIME", () => {
  assert.equal(safeFilename("../../folder\\example.js\r\n"), "example.js");
  assert.equal(attachmentType("example.js", Buffer.from("const value = 1;")), "text/plain");
  assert.equal(attachmentType("image.png", Buffer.from("89504e470d0a1a0a", "hex")), "image/png");
  assert.throws(() => attachmentType("image.png", Buffer.from("<script>bad</script>")), { code: "INVALID_FILE" });
  assert.throws(() => attachmentType("file.svg", Buffer.from("<svg/>")), { code: "INVALID_FILE" });
  assert.throws(() => attachmentType("file.exe", Buffer.from("binary")), { code: "INVALID_FILE" });
  assert.throws(() => attachmentType("file.txt", Buffer.from([0, 1, 2])), { code: "INVALID_FILE" });
});

test("50 MiB is accepted, oversize files are rejected, and ZIP data is never extracted", () => {
  const maximum = Buffer.alloc(MAX_ATTACHMENT_BYTES);
  Buffer.from("504b0304", "hex").copy(maximum);
  assert.equal(attachmentType("archive.zip", maximum), "application/zip");
  assert.throws(() => attachmentType("archive.zip", Buffer.alloc(MAX_ATTACHMENT_BYTES + 1)), { status: 413 });
});

test("production requires a private absolute storage directory; arbitrary path keys are rejected", () => {
  assert.throws(() => createAttachmentStorage({ NODE_ENV: "production" }).pathFor("../escape"), { status: 503 });
  assert.throws(() => createAttachmentStorage({}).pathFor("../escape"), { status: 400 });
});
