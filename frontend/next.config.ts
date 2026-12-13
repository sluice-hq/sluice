import type { NextConfig } from "next";

// Pages renamed in PR 1.2. Every old path, with any sub-path and query string, redirects permanently to the new
// one: /jobs/<id>?returnTo=governance lands on /runs/<id>?returnTo=governance. API and /api/* paths did not change.
const movedPages = [
  ["/jobs", "/runs"],
  ["/assets", "/media"],
  ["/governance", "/decisions"],
  ["/pipelines", "/policies"],
  ["/quick-start", "/developers"],
] as const;

const nextConfig: NextConfig = {
  output: "standalone",
  reactCompiler: true,
  async redirects() {
    // ":path*" matches no segment as well, so "/jobs" is covered by the same rule as "/jobs/<id>".
    return movedPages.map(([from, to]) => ({ source: `${from}/:path*`, destination: `${to}/:path*`, permanent: true }));
  },
};

export default nextConfig;
