import { publicPolicy } from "./public-policy.mjs";
const api =
  process.env.API_INTERNAL_ORIGIN ??
  "http://127.0.0.1:5001/demo-construction-os/us-central1/construction";
export default function config(phase) {
  if (phase === "phase-production-server") publicPolicy();
  return {
    devIndicators: false,
    poweredByHeader: false,
    async rewrites() {
      return [
        { source: "/v1/:path*", destination: api + "/v1/:path*" },
        { source: "/api/auth/:path*", destination: api + "/api/auth/:path*" },
      ];
    },
  };
}
