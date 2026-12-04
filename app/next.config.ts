import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  // logo + cover uploads (2 MB each) travel through server actions
  experimental: { serverActions: { bodySizeLimit: "5mb" } },
};

export default nextConfig;
