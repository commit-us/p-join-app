import { randomUUID } from "node:crypto";
import { mkdir, readFile, unlink } from "node:fs/promises";
import { isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import multer from "multer";
import { ApiError } from "../../errors.js";

export const MAX_ATTACHMENT_BYTES = 50 * 1024 * 1024;
export const MAX_ATTACHMENTS = 5;
const keyPattern = /^[0-9a-f-]{36}$/i;
const textExtensions = new Set(["txt", "md", "csv", "json", "yaml", "yml", "xml", "log", "js", "jsx", "ts", "tsx", "py", "java", "c", "cpp", "h", "cs", "go", "rs", "sql", "css", "html", "sh", "ps1", "toml", "ini", "env", "vue", "svelte"]);
const invalid = () => new ApiError(400, "INVALID_FILE", "이미지·PDF·텍스트·코드·ZIP 파일만 첨부할 수 있습니다.");

export function safeFilename(name) {
  return [...String(name ?? "file").split(/[\\/]/).at(-1)].filter((char) => char.codePointAt(0) >= 32 && char.codePointAt(0) !== 127)
    .slice(0, 180).join("").trim() || "file";
}

export function attachmentType(name, bytes) {
  const ext = name.toLowerCase().split(".").at(-1);
  if (!bytes.length || bytes.length > MAX_ATTACHMENT_BYTES) throw new ApiError(413, "FILE_TOO_LARGE", "파일 크기는 0바이트 초과, 50MB 이하여야 합니다.");
  if (["jpg", "jpeg"].includes(ext) && bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255]))) return "image/jpeg";
  if (ext === "png" && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return "image/png";
  if (ext === "gif" && /^GIF8[79]a$/.test(bytes.subarray(0, 6).toString("ascii"))) return "image/gif";
  if (ext === "webp" && bytes.subarray(0, 4).toString() === "RIFF" && bytes.subarray(8, 12).toString() === "WEBP") return "image/webp";
  if (ext === "pdf" && bytes.subarray(0, 5).toString() === "%PDF-") return "application/pdf";
  if (ext === "zip" && ["504b0304", "504b0506", "504b0708"].includes(bytes.subarray(0, 4).toString("hex"))) return "application/zip";
  if (textExtensions.has(ext) && !bytes.includes(0)) {
    try { new TextDecoder("utf-8", { fatal: true }).decode(bytes); return "text/plain"; } catch { /* Reject disguised binary files. */ }
  }
  throw invalid();
}

export function createAttachmentStorage(env = process.env) {
  const configured = env.CHAT_UPLOAD_DIR;
  const root = resolve(configured || fileURLToPath(new URL("../../../.uploads/chat-private/", import.meta.url)));
  function ready() {
    if (env.NODE_ENV === "production" && (!configured || !isAbsolute(configured))) {
      throw new ApiError(503, "SERVICE_UNAVAILABLE", "비공개 CHAT_UPLOAD_DIR 절대 경로 설정이 필요합니다.");
    }
  }
  const pathFor = (key) => {
    ready();
    if (!keyPattern.test(key)) throw new ApiError(400, "INVALID_FILE", "잘못된 파일 식별자입니다.");
    return join(root, key);
  };
  const receive = multer({
    storage: multer.diskStorage({
      destination: (_req, _file, done) => {
        try { ready(); } catch (error) { done(error); return; }
        mkdir(root, { recursive: true, mode: 0o700 }).then(() => done(null, root), done);
      },
      filename: (_req, _file, done) => done(null, randomUUID()),
    }),
    limits: { fileSize: MAX_ATTACHMENT_BYTES, files: 1, fields: 0, parts: 1 },
  }).single("file");
  return {
    pathFor,
    receive(req, res) {
      return new Promise((resolveReceive, reject) => receive(req, res, (error) => {
        if (error) reject(error.code?.startsWith("LIMIT_")
          ? new ApiError(error.code === "LIMIT_FILE_SIZE" ? 413 : 400, "INVALID_FILE", "한 번에 파일 1개, 파일당 50MB까지 업로드할 수 있습니다.") : error);
        else resolveReceive();
      }));
    },
    async inspect(file) {
      if (!file) throw invalid();
      let original = file.originalname;
      if ([...original].every((char) => char.codePointAt(0) <= 255)) {
        try { original = new TextDecoder("utf-8", { fatal: true }).decode(Buffer.from(original, "latin1")); } catch { /* Keep valid legacy names. */ }
      }
      const originalName = safeFilename(original);
      const bytes = await readFile(pathFor(file.filename));
      return { originalName, mediaType: attachmentType(originalName, bytes), sizeBytes: bytes.length, storageKey: file.filename };
    },
    async remove(key) { await unlink(pathFor(key)).catch((error) => { if (error.code !== "ENOENT") throw error; }); },
  };
}
