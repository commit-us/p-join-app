export const DEFAULT_AUTH_DESTINATION = "/dashboard";
const AUTH_ENTRY_PATHS = new Set(["/login", "/signup"]);

function normalizedPathname(pathname) {
  return pathname === "/" ? pathname : pathname.replace(/\/+$/, "");
}

export function safeReturnTo(value) {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//")) {
    return DEFAULT_AUTH_DESTINATION;
  }

  try {
    const url = new URL(value, "https://pjoin.local");
    let decodedPathname;
    try {
      decodedPathname = decodeURIComponent(url.pathname);
    } catch {
      return DEFAULT_AUTH_DESTINATION;
    }
    if (url.origin !== "https://pjoin.local" || decodedPathname.includes("\\") ||
        decodedPathname.startsWith("//") || AUTH_ENTRY_PATHS.has(normalizedPathname(decodedPathname))) {
      return DEFAULT_AUTH_DESTINATION;
    }
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return DEFAULT_AUTH_DESTINATION;
  }
}
