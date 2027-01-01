// Local C++20 compilation and execution shared by practice and the standalone editor.
const TEST_TIME_LIMIT_MS = 1000;
const COMPILER_TIMEOUT_MS = 90_000;
// VI: Tái dùng worker rảnh và tối đa hai module khi mã nguồn không đổi.
// EN: Keep one idle compiler and a small in-memory cache of successful builds.
let idleCompiler = null;
let idleTimer = null;
const compiledSources = new Map();

function takeCompiler(url) {
  if (!idleCompiler) return new Worker(url, { type: 'module' });
  const worker = idleCompiler;
  idleCompiler = null;
  clearTimeout(idleTimer);
  return worker;
}

function releaseCompiler(worker) {
  if (idleCompiler) { worker.terminate(); return; }
  idleCompiler = worker;
  idleTimer = setTimeout(() => {
    if (idleCompiler === worker) { idleCompiler = null; worker.terminate(); }
  }, 90_000);
}
function delay(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new DOMException('Đã hủy phiên chạy.', 'AbortError'));
    const onAbort = () => { clearTimeout(timer); reject(new DOMException('Đã hủy phiên chạy.', 'AbortError')); };
    const timer = setTimeout(() => { signal?.removeEventListener('abort', onAbort); resolve(); }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function workerRequest(
  workerUrl,
  message,
  { signal, timeoutMs, timeoutOnStartMessage = false, onStarted, reuseCompiler = false } = {},
) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted)
      return reject(new DOMException("Đã hủy phiên chạy.", "AbortError"));

    const worker = reuseCompiler ? takeCompiler(workerUrl) : new Worker(workerUrl, { type: "module" });
    let settled = false;
    let timer = null;
    const cleanup = (recycle = false) => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      worker.onmessage = null;
      worker.onerror = null;
      if (recycle) releaseCompiler(worker);
      else worker.terminate();
    };
    const finish = (callback, value) => {
      if (settled) return;
      settled = true;
      cleanup(reuseCompiler && callback === resolve && ["compiled", "compile-error"].includes(value?.type));
      callback(value);
    };
    const onAbort = () =>
      finish(
        reject,
        new DOMException("Đã hủy phiên chạy.", "AbortError"),
      );
    const startTimeout = () => {
      if (timeoutMs && !timer)
        timer = setTimeout(() => finish(resolve, { timedOut: true }), timeoutMs);
    };
    if (timeoutMs && !timeoutOnStartMessage) startTimeout();

    signal?.addEventListener("abort", onAbort, { once: true });
    worker.onmessage = (event) => {
      if (event.data?.type === "started" && timeoutMs) {
        startTimeout();
        onStarted?.();
        return;
      }
      finish(resolve, event.data);
    };
    worker.onerror = (event) =>
      finish(reject, new Error(event.message || "Web Worker gặp lỗi."));
    worker.postMessage(message);
  });
}

async function waitForOfflineCache(signal) {
  const serviceWorker = navigator.serviceWorker;
  if (
    !serviceWorker ||
    location.protocol === "file:" ||
    serviceWorker.controller ||
    navigator.onLine
  )
    return;

  // If this device has no active worker yet, waiting for `ready` can only add
  // the old fixed delay; it cannot make offline compiler assets available.
  const registration = await serviceWorker.getRegistration().catch(() => null);
  if (signal?.aborted)
    throw new DOMException("Đã hủy phiên chạy.", "AbortError");
  if (!registration?.active) return;

  await Promise.race([
    serviceWorker.ready.catch(() => null),
    delay(1000, signal).catch((error) => {
      if (signal?.aborted) throw error;
    }),
  ]);
  if (signal?.aborted)
    throw new DOMException("Đã hủy phiên chạy.", "AbortError");
}

export async function compileCode(code, signal, onStarted) {
  if (!code.trim()) throw new Error("Bạn chưa dán mã nguồn C++.");
  if (signal?.aborted) throw new DOMException("Đã hủy phiên chạy.", "AbortError");
  if (compiledSources.has(code)) {
    const module = compiledSources.get(code);
    compiledSources.delete(code);
    compiledSources.set(code, module);
    return module;
  }
  await waitForOfflineCache(signal);
  const result = await workerRequest(
    new URL("../workers/cpp-compiler-worker.js", import.meta.url),
    { type: "compile", source: code },
    {
      signal,
      timeoutMs: COMPILER_TIMEOUT_MS,
      onStarted,
      reuseCompiler: true,
    },
  );
  if (result.timedOut) {
    const error = new Error(
      "Compiler C++20 không phản hồi trong 90 giây. Worker đã được dừng; lượt này đã dừng. Hãy thử lại khi tài nguyên đã tải xong hoặc kiểm tra kết nối.",
    );
    error.code = "COMPILER_TIMEOUT";
    throw error;
  }
  if (result.type === "compile-error") {
    const error = new Error(result.message || "Biên dịch thất bại.");
    error.code = "COMPILE_ERROR";
    throw error;
  }
  if (result.type !== "compiled" || !result.module)
    throw new Error("Compiler không trả về chương trình đã biên dịch.");
  compiledSources.set(code, result.module);
  if (compiledSources.size > 2) compiledSources.delete(compiledSources.keys().next().value);
  return result.module;
}

export async function runCompiled(module, stdin, signal, { timeLimitMs = TEST_TIME_LIMIT_MS } = {}) {
  const result = await workerRequest(
    new URL("../workers/cpp-runner-worker.js", import.meta.url),
    { type: "run", module, input: stdin },
    {
      signal,
      timeoutMs: timeLimitMs,
      timeoutOnStartMessage: true,
    },
  );
  if (result.timedOut)
    return {
      output: "",
      stderr: "",
      timeLimitExceeded: true,
      exitCode: "TLE",
    };
  return {
    output: String(result.stdout || "").replace(/\r\n?/g, "\n"),
    stderr: String(result.stderr || "").trimEnd(),
    runtimeError: result.runtimeError || "",
    timeLimitExceeded: false,
    exitCode: String(result.exitCode ?? 1),
  };
}

export async function compileRun(stdin, code, signal, onCompileStarted, options) {
  const module = await compileCode(code, signal, onCompileStarted);
  return runCompiled(module, stdin, signal, options);
}
