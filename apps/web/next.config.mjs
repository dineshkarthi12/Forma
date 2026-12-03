const API = process.env.FORMA_API_ORIGIN ?? "http://localhost:4000";
const isDev = process.env.NODE_ENV !== "production";

/** Content Security Policy: same-origin app, API origin for signed media. */
const csp = [
  "default-src 'self'",
  // Next.js injects inline bootstrap scripts; dev additionally needs eval for HMR.
  // 'wasm-unsafe-eval': HarfBuzz (WebAssembly) shapes Tamil text in the photo editor and its render worker.
  `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' blob: data: ${API}`,
  `media-src 'self' blob: ${API}`,
  `connect-src 'self' ${API} ${API.replace(/^http/, "ws")}${isDev ? " ws:" : ""}`,
  "worker-src 'self' blob:",
  "font-src 'self' data:",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join("; ");

/** @type {import('next').NextConfig} */
export default {
  reactStrictMode: true,
  poweredByHeader: false,
  output: "standalone",
  webpack(config, { isServer }) {
    // harfbuzzjs's Emscripten loader has a Node-only branch (import("module")); browsers never take it.
    if (!isServer) config.resolve.fallback = { ...config.resolve.fallback, module: false, fs: false, path: false, url: false };
    return config;
  },
  async rewrites() {
    // Same-origin proxy so the session cookie stays first-party and HttpOnly.
    return [{ source: "/api/:path*", destination: `${API}/:path*` }];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: csp },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};
