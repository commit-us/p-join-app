import sharp from "sharp";
import { ApiError } from "../errors.js";

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_IMAGE_DIMENSION = 4096;

export async function processImage(input) {
  if (!Buffer.isBuffer(input) || input.length === 0 || input.length > MAX_IMAGE_BYTES) {
    const tooLarge = input?.length > MAX_IMAGE_BYTES;
    throw ApiError.fromCode(tooLarge ? "FILE_TOO_LARGE" : "INVALID_FILE",
      tooLarge ? "이미지 크기는 5MB 이하여야 합니다." : "이미지 파일이 올바르지 않습니다.",
      { field: "image" });
  }
  try {
    const image = sharp(input, { failOn: "error", limitInputPixels: MAX_IMAGE_DIMENSION ** 2 });
    const metadata = await image.metadata();
    if (!["jpeg", "png"].includes(metadata.format) || !metadata.width || !metadata.height ||
        metadata.width > MAX_IMAGE_DIMENSION || metadata.height > MAX_IMAGE_DIMENSION) {
      throw new Error("unsupported image");
    }
    const body = await image.rotate().webp().toBuffer();
    return { body, contentType: "image/webp", width: metadata.width, height: metadata.height };
  } catch (error) {
    throw ApiError.fromCode("INVALID_FILE", "JPEG 또는 PNG 이미지를 확인해 주세요.", {
      cause: error,
      field: "image",
    });
  }
}
