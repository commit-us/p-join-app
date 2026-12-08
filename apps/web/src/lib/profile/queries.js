import { queryOptions } from "@tanstack/react-query";
import { getProfile } from "../auth/client.js";

export const CURRENT_PROFILE_QUERY_KEY = ["profile", "me"];

export function currentProfileQueryKey(userId) {
  return [...CURRENT_PROFILE_QUERY_KEY, userId];
}

export function currentProfileQueryOptions(userId) {
  return queryOptions({
    queryKey: currentProfileQueryKey(userId),
    queryFn: async () => {
      const payload = await getProfile();
      return payload?.data ?? null;
    },
    staleTime: 0,
  });
}
