import { cleanFileTransfers, handleFileTransfer } from './cloudflare/file-transfer.js';
import { cleanFeedback, handleFeedback, handleFeedbackManagement, handleMyFeedback } from './cloudflare/feedback.js';
import { deliverFeedbackMail } from './cloudflare/feedback-mail.js';

const GITHUB_PAGES_ORIGIN =
  "https://huybui0808.github.io/Baitaponluyencode/";

const LARGE_COMPILER_ASSETS = new Set([
  "/vendor/cpp-compiler/compiler/clang.wasm",
  "/vendor/cpp-compiler/compiler/sysroot.tar",
]);

// VI: Không chuyển cookie hoặc header điều khiển từ máy chủ nguồn về tên miền web.
// EN: Proxy only compiler bytes and explicitly selected response headers.
function compilerResponse(body, status, contentType, cacheControl) {
  return new Response(body, { status, headers: {
    "Content-Type": contentType,
    "Cache-Control": cacheControl,
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Content-Security-Policy": "frame-ancestors 'none'",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Strict-Transport-Security": "max-age=31536000",
  } });
}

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
      return compilerResponse("Method Not Allowed", 405, "text/plain; charset=utf-8", "no-store");
    }

    const upstreamUrl = new URL(url.pathname.slice(1), GITHUB_PAGES_ORIGIN);
    let upstream;
    try {
      upstream = await fetch(upstreamUrl, { method: request.method, redirect: "manual" });
    } catch {
      return compilerResponse("Compiler asset unavailable", 502, "text/plain; charset=utf-8", "no-store");
    }
    if (!upstream.ok) {
      await upstream.body?.cancel().catch(() => {});
      const status = upstream.status === 404 ? 404 : 502;
      return compilerResponse("Compiler asset unavailable", status, "text/plain; charset=utf-8", "no-store");
    }
    const type = url.pathname.endsWith(".wasm") ? "application/wasm" : "application/x-tar";
    return compilerResponse(request.method === "HEAD" ? null : upstream.body, upstream.status, type, "public, max-age=86400");
  },
  async scheduled(controller, env) {
    if (controller.cron === '* * * * *') {
      await cleanFileTransfers(env);
      return;
    }
    await Promise.all([cleanFileTransfers(env), cleanFeedback(env), deliverFeedbackMail(env)]);
  },
};
