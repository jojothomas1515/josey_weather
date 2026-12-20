import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  allowedDevOrigins: ["192.168.1.190", "*.ngrok-free.dev"],
  images: {
    remotePatterns: [
      {hostname: "*"}
    ]
  }
};

export default nextConfig;
