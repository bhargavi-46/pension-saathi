import type { NextConfig } from "next";

// The browser always talks to "/api/*" on the same host it loaded the page
// from; Next forwards those calls to the backend. Inside docker compose the
// backend is reachable as http://backend:8000; locally it is localhost:8000.
const BACKEND_URL = (process.env.BACKEND_URL || "http://localhost:8000").replace(/\/+$/, "");

const nextConfig: NextConfig = {
  output: "standalone",
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${BACKEND_URL}/:path*` }];
  },
};

export default nextConfig;
