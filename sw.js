// VI: Cập nhật giao diện và tái sử dụng compiler đã cache, tránh tải lại khoảng 95 MB. EN: Refresh the app shell while reusing cached compiler assets to avoid another ~95 MB download.
// Bump the patch for static UI/cache revisions; minor/major for app-level changes.
const CACHE_NAME = "onluyencpp-offline-v2.1.117";
const APP_FILES = [
  "./",
  "./index.html",
  "./editor.html",
  "./css/playground.css",
  "./js/playground.js",
  "./js/cpp-file-transfer.js",
  "./js/file-relay.js",
  "./js/feedback.js",
  "./js/feedback-api.js",
  "./js/feedback-session.js",
  "./js/feedback-admin.js",
  "./js/gmail-message.js",
  "./js/console-preview.js",
  "./js/cpp-runtime.js",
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
  "./css/grid-layout.css",
  "./vendor/fonts/CascadiaCode.woff2",
  "./js/theme.js",
  "./js/script.js",
  "./js/code-highlight.js",
  "./js/cpp-editor.js",
  "./js/code-drafts.js",
  "./js/cpp-indent-guides.js",
  "./js/code-theme-picker.js",
  "./js/cpp-completion.js",
  "./js/cpp-completion-data.js",
  "./js/password-visibility.js",
  "./vendor/codemirror/codemirror-6.0.2-r5.js",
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
  "./css/admin.css",
  "./workers/cpp-compiler-worker.js",
  "./workers/cpp-runner-worker.js",
  "./vendor/cpp-compiler/compiler/index.js",
  "./vendor/cpp-compiler/compiler/clang.wasm",
  "./vendor/cpp-compiler/compiler/lld.wasm",
  "./vendor/cpp-compiler/compiler/sysroot.tar",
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
  "./data/part1.json",
  "./data/part2.json",
  "./data/part3.json",
  "./data/part4.json",
  "./data/part5.json",
  "./data/part6.json",
  "./data/manifest.json",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      const previousCaches = (await caches.keys())
        .filter((key) => key.startsWith("onluyencpp-offline-") && key !== CACHE_NAME)
        .reverse();
      const largeAssets = APP_FILES.filter((path) => path.startsWith("./vendor/cpp-compiler/"));
      const shellAndData = APP_FILES.filter((path) => !path.startsWith("./vendor/cpp-compiler/"));
      const oldCache = previousCaches.length
        ? await caches.open(previousCaches[0])
        : await caches.open(CACHE_NAME);
      for (const path of largeAssets) {
        const url = new URL(path, self.registration.scope).href;
        const saved = oldCache ? await oldCache.match(url) : null;
        if (saved) await cache.put(url, saved);
      }

      await cache.addAll([
        ...shellAndData.map((path) => new Request(new URL(path, self.registration.scope), { cache: "reload" })),
      ]);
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

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;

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
        if (response.ok && response.type === "basic") {
          try {
            await cache.put(request, response.clone());
          } catch (_) {
            // Keep the live response usable even if the browser cache is full.
          }
        }
        return response;
      } catch (error) {
        const cached = await cache.match(request) || await caches.match(request);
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
    if (response.ok && response.type === "basic") {
      try {
        await cache.put(request, response.clone());
      } catch (_) {
        // Keep the live response usable even if the browser cache is full.
      }
    }
    return response;
  })());
});
