import { queryOptions } from "@tanstack/react-query";
import { ApiClientError } from "../api/client.js";
import { getCurrentUser } from "./client.js";
import { markAuthenticated, wasAuthenticated } from "./session-state.js";

export const AUTH_SESSION_QUERY_KEY = ["auth", "session"];

export function authSessionQueryOptions({ signedOut = false } = {}) {
  return queryOptions({
    queryKey: AUTH_SESSION_QUERY_KEY,
    queryFn: async ({ signal }) => {
      try {
        const payload = await getCurrentUser({ notifyOnUnauthenticated: false, signal });
        signal.throwIfAborted();
        markAuthenticated();
        return { user: payload?.data ?? null, expired: false };
      } catch (error) {
        if (error instanceof ApiClientError && error.code === "UNAUTHENTICATED") {
          return { user: null, expired: wasAuthenticated(), signedOut };
        }
        throw error;
      }
    },
    staleTime: 30_000,
    refetchOnWindowFocus: "always",
  });
}
