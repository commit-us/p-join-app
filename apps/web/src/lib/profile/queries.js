import { queryOptions } from "@tanstack/react-query";
import { ApiClientError } from "../api/client.js";
import { getProfile } from "../auth/client.js";

export const CURRENT_PROFILE_QUERY_KEY = ["profile", "me"];

export function currentProfileQueryKey(userId) {
  return [...CURRENT_PROFILE_QUERY_KEY, userId];
}

export function currentProfileQueryOptions(userId) {
  return queryOptions({
    queryKey: currentProfileQueryKey(userId),
    queryFn: async ({ signal }) => {
      const payload = await getProfile({ signal });
      const profile = payload?.data ?? null;
      if (!profile || typeof profile.id !== "string" || profile.id !== userId) {
        throw new ApiClientError(200, "INVALID_RESPONSE", "프로필 응답의 사용자 정보가 올바르지 않습니다.");
      }
      return profile;
    },
    staleTime: 0,
  });
}
