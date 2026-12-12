import { NextResponse } from "next/server";
import { buildLoginHref } from "./lib/auth/navigation.js";

export function proxy(request) {
  if (request.cookies.get("pjoin_session")?.value) return NextResponse.next();

  const { pathname, search } = request.nextUrl;
  return NextResponse.redirect(new URL(buildLoginHref(pathname + search), request.url));
}

export const config = {
  matcher: [
    "/account/:path*",
    "/dashboard/:path*",
    "/new-project/:path*",
    "/admin/project/:path*",
    "/admin/setting/:id/:path*",
    "/admin/applicants/:id/:path*",
    "/project/:id/settings/:path*",
    "/project/:id/dashboard/:path*",
    "/project/:id/issues/:path*",
    "/project/:id/pull-requests/:path*",
  ],
};
