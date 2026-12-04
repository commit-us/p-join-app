const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1"]);

export function resolveApiInternalUrl(env = process.env) {
  const configured = env.API_INTERNAL_URL?.trim();
  const production = env.NODE_ENV === "production";
  if (!configured) {
    if (production) throw new Error("API_INTERNAL_URL is required in production");
    return "http://localhost:4000";
  }

  let url;
  try {
    url = new URL(configured);
  } catch {
    throw new Error("API_INTERNAL_URL must be a valid absolute URL");
  }
  if (!new Set(["http:", "https:"]).has(url.protocol)) {
    throw new Error("API_INTERNAL_URL must use http or https");
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new Error("API_INTERNAL_URL cannot include credentials, a query, or a hash");
  }
  if (production && LOCAL_HOSTS.has(url.hostname)) {
    throw new Error("API_INTERNAL_URL cannot target localhost in production");
  }

  return url.toString().replace(/\/$/, "");
}
