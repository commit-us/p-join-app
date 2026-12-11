import { resolveApiInternalUrl } from "./config/api-internal-url.mjs";

/** @type {import('next').NextConfig} */
const apiInternalUrl = resolveApiInternalUrl();

const nextConfig = {
  // One 50 MiB file per upload request, plus multipart overhead.
  experimental: { proxyClientMaxBodySize: "52mb" },
  async rewrites() {
    return [
      {
        source: "/api/:path*",
        destination: `${apiInternalUrl}/api/:path*`,
      },
    ];
  },
};

export default nextConfig;
