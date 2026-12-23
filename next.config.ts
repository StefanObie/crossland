import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  // unzipper, which exceljs needs, asks for an optional S3 client that isn't
  // installed, and bundling it would fail the build.
  serverExternalPackages: ["exceljs"],
};

export default nextConfig;
