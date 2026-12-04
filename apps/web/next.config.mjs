import { resolveApiInternalUrl } from "./config/api-internal-url.mjs";

/** @type {import('next').NextConfig} */
const apiInternalUrl = resolveApiInternalUrl();

const nextConfig = {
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
