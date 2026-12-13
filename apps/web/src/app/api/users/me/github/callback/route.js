import { resolveApiInternalUrl } from "../../../../../../../config/api-internal-url.mjs";

export async function GET(request) {
  const path = "/api/users/me/github/callback";
  const query = new URL(request.url).search;
  try {
    const upstream = await fetch(`${resolveApiInternalUrl()}${path}${query}`, {
      headers: {
        Cookie: request.headers.get("cookie") ?? "",
        "ngrok-skip-browser-warning": "true",
      },
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    });
    const location = upstream.headers.get("location");
    if (upstream.status !== 303 || !location) {
      return new Response(null, { status: 502 });
    }
    const headers = new Headers({ Location: location, "Cache-Control": "no-store" });
    for (const cookie of upstream.headers.getSetCookie()) headers.append("Set-Cookie", cookie);
    return new Response(null, { status: 303, headers });
  } catch {
    return new Response(null, { status: 502 });
  }
}
