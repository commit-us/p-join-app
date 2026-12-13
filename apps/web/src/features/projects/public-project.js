import { resolveApiInternalUrl } from "../../../config/api-internal-url.mjs";
import { ApiClientError, apiRequest } from "../../lib/api/client.js";

export async function getPublicProject(projectId) {
  const url = `${resolveApiInternalUrl()}/api/projects/${encodeURIComponent(projectId)}`;

  try {
    const payload = await apiRequest(url, { cache: "no-store" }, { notifyOnUnauthenticated: false });
    if (!payload?.data) {
      throw new ApiClientError(200, "INVALID_RESPONSE", "프로젝트 상세 응답에 데이터가 없습니다.");
    }
    return payload.data;
  } catch (error) {
    if (error instanceof ApiClientError && error.code === "PROJECT_NOT_FOUND" && error.status === 404) {
      return null;
    }
    throw error;
  }
}
