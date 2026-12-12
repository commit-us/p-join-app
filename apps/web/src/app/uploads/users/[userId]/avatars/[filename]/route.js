import { resolveApiInternalUrl } from "../../../../../../../config/api-internal-url.mjs";
import { avatarPathPattern } from "../../../../../../lib/profile/avatar-url.js";

export async function GET(_request, { params }) {
  const { userId, filename } = await params;
  const path = `/uploads/users/${userId}/avatars/${filename}`;
  if (!avatarPathPattern.test(path)) return new Response(null, { status: 404 });

  try {
    const upstream = await fetch(`${resolveApiInternalUrl()}${path}`, {
      headers: { "ngrok-skip-browser-warning": "true" },
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
    });
    if (upstream.status === 404) return new Response(null, { status: 404 });
    if (!upstream.ok || upstream.headers.get("content-type") !== "image/webp") {
      return new Response(null, { status: 502 });
    }
    return new Response(upstream.body, {
      headers: {
        "Content-Type": "image/webp",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return new Response(null, { status: 502 });
  }
}
