import { cleanFileTransfers, handleFileTransfer } from './cloudflare/file-transfer.js';
import { cleanFeedback, handleFeedback, handleFeedbackManagement, handleMyFeedback } from './cloudflare/feedback.js';
import { deliverFeedbackMail } from './cloudflare/feedback-mail.js';

const GITHUB_PAGES_ORIGIN =
  "https://huybui0808.github.io/Baitaponluyencode/";

const LARGE_COMPILER_ASSETS = new Set([
  "/vendor/cpp-compiler/compiler/clang.wasm",
  "/vendor/cpp-compiler/compiler/sysroot.tar",
]);

// VI: Chuyển tiếp hai file compiler quá lớn sang GitHub Pages; EN: Proxy the two oversized compiler files from GitHub Pages.
export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname === '/api/feedback') return handleFeedback(request, env, fetch, ctx);
    if (url.pathname === '/api/feedback/manage') return handleFeedbackManagement(request, env);
    if (url.pathname === '/api/feedback/mine') return handleMyFeedback(request, env);
    if (url.pathname.startsWith('/api/file-transfer/')) return handleFileTransfer(request, env);
    if (!LARGE_COMPILER_ASSETS.has(url.pathname)) {
      return env.ASSETS.fetch(request);
    }

    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Method Not Allowed", { status: 405 });
    }

    const upstreamUrl = new URL(url.pathname.slice(1), GITHUB_PAGES_ORIGIN);
    let upstream;
    try {
      upstream = await fetch(upstreamUrl, { method: request.method });
    } catch {
      return new Response("Compiler asset unavailable", { status: 502, headers: { "Cache-Control": "no-store" } });
    }
    const headers = new Headers(upstream.headers);
    headers.set("Cache-Control", upstream.ok ? "public, max-age=86400" : "no-store");

    return new Response(upstream.body, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers,
    });
  },
  async scheduled(_controller, env) {
    await Promise.all([cleanFileTransfers(env), cleanFeedback(env), deliverFeedbackMail(env)]);
  },
};
