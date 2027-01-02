// VI: Cập nhật giao diện và tái sử dụng compiler đã cache, tránh tải lại khoảng 95 MB. EN: Refresh the app shell while reusing cached compiler assets to avoid another ~95 MB download.
// Bump the patch for static UI/cache revisions; minor/major for app-level changes.
const CACHE_NAME = "onluyencpp-offline-v2.1.194";
const APP_FILES = [
  "./",
  "./index.html",
  "./editor.html",
  "./image/site-icon.png",
  "./css/playground.css",
  "./js/playground.js",
  "./js/cpp-file-transfer.js",
  "./js/file-relay.js",
  "./js/qr-scan-visual.js",
  "./js/qr-camera-motion.js",
  "./js/offline-file-relay.js",
  "./js/offline-relay-code.js",
  "./js/relay-file-picker.js",
  "./js/share-relay-code.js",
  "./js/transfer-editor-handoff.js",
  "./js/offline-compiler-cache.js",
  "./vendor/qr/qrcode-generator-1.4.4.js",
  "./vendor/qr/jsQR-1.4.0.js",
  "./vendor/qr/jsQR-1.4.0-onlscan1.js",
  "./js/feedback.js",
  "./js/feedback-api.js",
  "./js/feedback-session.js",
  "./js/feedback-admin.js",
  "./js/gmail-message.js",
  "./js/console-preview.js",
  "./js/cpp-runtime.js",
  "./js/compiler-engine.js",
  "./js/grade-persistence.js",
  "./css/Style.css",
  "./css/base.css",
  "./css/accounts.css",
  "./css/navigation.css",
  "./css/themes.css",
  "./css/dialogs.css",
  "./css/member-profile.css",
  "./css/mobile.css",
  "./css/streak.css",
  "./css/welcome.css",
  "./css/workspace-refinements.css",
  "./css/cpp-editor.css",
  "./css/cpp-transfer.css",
  "./css/feedback.css",
  "./css/feedback-workspace.css",
  "./css/readability.css",
  "./css/grid-layout.css",
  "./vendor/fonts/CascadiaCode.woff2",
  "./js/theme.js",
  "./js/script.js",
  "./js/code-highlight.js",
  "./js/cpp-editor.js",
  "./js/code-drafts.js",
  "./js/draft-storage.js",
  "./js/cloud-code-drafts.js",
  "./js/cpp-indent-guides.js",
  "./js/code-theme-picker.js",
  "./js/cpp-completion.js",
  "./js/cpp-completion-data.js",
  "./js/password-visibility.js",
  "./vendor/codemirror/codemirror-6.0.2-r5.js",
  "./vendor/supabase/supabase-2.119.0.js",
  "./js/task-pdf.js",
  "./js/checker.js",
  "./js/problem-presentation.js",
  "./js/grid-layout.js",
  "./js/site-announcements.js",
  "./js/streak-core.js",
  "./js/streak-sync.js",
  "./js/streak.js",
  "./js/admin.js",
  "./js/admin-import.js",
  "./js/admin-export.js",
  "./js/task-parts.js",
  "./js/catalog-order.js",
  "./css/admin.css",
  "./workers/cpp-compiler-worker.js",
  "./workers/cpp-runner-worker.js",
  "./workers/qr-square-worker.js",
  "./vendor/cpp-compiler/compiler/index.js",
  "./vendor/cpp-compiler/compiler/clang.wasm",
  "./vendor/cpp-compiler/compiler/lld.wasm",
  "./vendor/cpp-compiler/compiler/sysroot.tar",
  "./vendor/cpp-compiler/compiler/iostream.pch.gz",
  "./vendor/cpp-compiler/compiler/clang.js",
  "./vendor/cpp-compiler/compiler/lld.js",
  "./vendor/cpp-compiler/wasi/index.js",
  "./vendor/cpp-compiler/wasi/wasi.js",
  "./vendor/cpp-compiler/wasi/wasi_defs.js",
  "./vendor/cpp-compiler/wasi/fd.js",
  "./vendor/cpp-compiler/wasi/fs_mem.js",
  "./vendor/cpp-compiler/wasi/fs_opfs.js",
  "./vendor/cpp-compiler/wasi/debug.js",
  "./vendor/cpp-compiler/wasi/strace.js",
  "./data/manifest.json",
];

// Chỉ tài nguyên công khai đã khai báo mới được lưu vào Cache Storage.
const publicPaths = new Set(APP_FILES.map((path) => new URL(path, self.registration.scope).pathname));
const scopePath = new URL(self.registration.scope).pathname;
const editorPath = new URL("./editor", self.registration.scope).pathname;
const editorFile = new URL("./editor.html", self.registration.scope).href;
const htmlRedirects = new Map([
  [new URL("./index.html", self.registration.scope).pathname, scopePath],
  [new URL(editorFile).pathname, editorPath],
]);
publicPaths.add(editorPath);
const isPublicResponse = (response) => response.ok && response.type === "basic" &&
  !/(?:^|,)\s*(?:no-store|private)(?:\s|,|=|$)/i.test(response.headers.get("Cache-Control") || "");

// VI: Cloudflare chuyển .html sang đường dẫn chuẩn. Bỏ dấu redirect khi lưu để mở offline.
// EN: Store a fresh response for known same-origin HTML redirects so navigation works offline.
function responseForCache(request, response) {
  if (!isPublicResponse(response)) return null;
  if (!response.redirected) return response;
  const from = new URL(request.url), to = new URL(response.url);
  if (to.origin !== from.origin || to.search || htmlRedirects.get(from.pathname) !== to.pathname) return null;
  const headers = new Headers(response.headers);
  for (const name of ["Content-Encoding", "Content-Length", "Transfer-Encoding"]) headers.delete(name);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      const previousCaches = (await caches.keys())
        .filter((key) => key.startsWith("onluyencpp-offline-") && key !== CACHE_NAME)
        .reverse();
      const largeAssets = APP_FILES.filter((path) => path.startsWith("./vendor/cpp-compiler/"));
      const manifestRequest = new Request(new URL("./data/manifest.json", self.registration.scope), { cache: "reload", credentials: "omit" });
      const manifestResponse = await fetch(manifestRequest);
      if (!isPublicResponse(manifestResponse)) throw new Error("Không thể lưu danh mục công khai.");
      const { parts } = await manifestResponse.json();
      if (!Array.isArray(parts) || !parts.length || parts.length > 99 || new Set(parts).size !== parts.length ||
          parts.some(part => !Number.isInteger(part) || part < 1 || part > 99)) throw new Error("Danh mục không hợp lệ.");
      const shellAndData = APP_FILES.filter((path) => !path.startsWith("./vendor/cpp-compiler/"))
        .concat(parts.map(part => `./data/part${part}.json`));
      const oldCache = previousCaches.length
        ? await caches.open(previousCaches[0])
        : await caches.open(CACHE_NAME);
      for (const path of largeAssets) {
        const url = new URL(path, self.registration.scope).href;
        const saved = oldCache ? await oldCache.match(url) : null;
        if (saved) await cache.put(url, saved);
      }

      await Promise.all(shellAndData.map(async (path) => {
        const request = new Request(new URL(path, self.registration.scope), { cache: "reload", credentials: "omit" });
        const response = await fetch(request);
        const stored = responseForCache(request, response);
        if (!stored) throw new Error("Không thể lưu tài nguyên công khai: " + path);
        await cache.put(request, stored);
      }));
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter(
              (key) =>
                key.startsWith("onluyencpp-offline-") && key !== CACHE_NAME,
            )
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

// VI: Chuẩn bị compiler sau khi giao diện đã dùng được. Cache từng tệp để có thể tiếp tục.
// EN: Cache compiler assets after activation without delaying the app shell.
let preparingCompiler = null;
const compilerPorts = new Set();
function compilerProgress(value) {
  for (const port of compilerPorts) { try { port.postMessage(value); } catch { compilerPorts.delete(port); } }
}
self.addEventListener("message", event => {
  if (event.data?.type !== "prepare-offline-compiler" || !event.ports[0]) return;
  const port = event.ports[0]; compilerPorts.add(port);
  if (!preparingCompiler) {
    preparingCompiler = (async () => {
      const cache = await caches.open(CACHE_NAME);
      const paths = APP_FILES.filter(path => path.startsWith("./vendor/cpp-compiler/"));
      let done = 0;
      for (const path of paths) {
        const request = new Request(new URL(path, self.registration.scope), { credentials: "omit" });
        try {
          if (!await cache.match(request)) {
            const response = await fetch(request);
            const stored = responseForCache(request, response);
            if (!stored) continue;
            await cache.put(request, stored);
          }
          done++;
        } catch { /* Giữ các tệp đã tải để lần sau tiếp tục. */ }
        compilerProgress({ state: "loading", done, total: paths.length });
      }
      compilerProgress({ state: done === paths.length ? "ready" : "incomplete", done, total: paths.length });
    })().catch(() => compilerProgress({ state: "incomplete" })).finally(() => {
      preparingCompiler = null; compilerPorts.clear();
    });
  }
  event.waitUntil(preparingCompiler);
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  const catalogPart = url.pathname.startsWith(scopePath) &&
    /^data\/part\d+\.json$/.test(url.pathname.slice(scopePath.length));
  // VI: Không lưu phản hồi có phiên đăng nhập hoặc dữ liệu API vào cache dùng chung.
  // EN: Keep authenticated requests and API responses out of the shared cache.
  if (request.method !== "GET" || url.origin !== self.location.origin ||
      request.headers.has("Authorization") || request.cache === "no-store" ||
      /\/api(?:\/|$)/i.test(url.pathname) || url.search ||
      (!publicPaths.has(url.pathname) && !catalogPart)) return;

  const isAppShell =
    request.mode === "navigate" ||
    (/\.(?:html|css|js|json)$/i.test(url.pathname) && !url.pathname.includes("/vendor/"));

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);

    // VI: Luon kiem tra ban moi cua giao dien/du lieu khi co mang; cache de du phong offline.
    // EN: Revalidate app shell/data online; use the cached copy when offline.
    if (isAppShell) {
      try {
        const response = await fetch(new Request(request, { cache: "no-cache" }));
        const stored = responseForCache(request, response.clone());
        if (stored) {
          try {
            await cache.put(request, stored);
          } catch (_) {
            // Keep the live response usable even if the browser cache is full.
          }
        }
        return response;
      } catch (error) {
        const cached = await cache.match(request) ||
          (url.pathname === editorPath ? await cache.match(editorFile) : null) || await caches.match(request);
        if (cached) return cached;
        if (request.mode === "navigate") {
          const shell = await caches.match("./index.html");
          if (shell) return shell;
        }
        throw error;
      }
    }

    // VI: Cac file compiler lon dung cache-first de tranh tai lai WASM.
    // EN: Keep large compiler assets cache-first to avoid repeated WASM downloads.
    const cached = await cache.match(request) || await caches.match(request);
    if (cached) return cached;
    const response = await fetch(request);
    const stored = responseForCache(request, response.clone());
    if (stored) {
      try {
        await cache.put(request, stored);
      } catch (_) {
        // Keep the live response usable even if the browser cache is full.
      }
    }
    return response;
  })());
});
