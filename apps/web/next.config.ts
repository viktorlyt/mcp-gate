import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@mcp-gate/core"],
  async rewrites() {
    return [{ source: "/favicon.ico", destination: "/icon.svg" }];
  },
};

export default nextConfig;
