import { ApiError } from "../errors.js";

export async function runSerializable(prisma, operation) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await prisma.$transaction(operation, { isolationLevel: "Serializable" });
    } catch (error) {
      if (error.code !== "P2034") throw error;
      if (attempt === 3) {
        throw ApiError.fromCode("SERVICE_UNAVAILABLE", "동시에 변경이 발생했습니다. 다시 시도해 주세요.", { cause: error });
      }
    }
  }
}
