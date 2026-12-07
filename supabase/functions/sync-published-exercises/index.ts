import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const repository = "huybui0808/Baitaponluyencode";
const workflow = "sync-published-exercises.yml";
const branch = "main";
const trustedOrigins = new Set([
  "https://huybui0808.github.io",
  "https://baitaponluyencode.buitrunghuy20082.workers.dev",
  "http://localhost:5500",
  "http://127.0.0.1:5500",
]);

function isTrustedOrigin(origin: string) {
  return !origin ||
    trustedOrigins.has(origin) ||
    /^https:\/\/[a-z0-9-]+\.workers\.dev$/i.test(origin);
}

function jsonResponse(body: Record<string, unknown>, status: number, origin: string) {
  const headers = new Headers({
    "Content-Type": "application/json; charset=utf-8",
    "Vary": "Origin",
  });
  if (origin && isTrustedOrigin(origin)) headers.set("Access-Control-Allow-Origin", origin);
  return new Response(JSON.stringify(body), { status, headers });
}

Deno.serve(async (request: Request) => {
  const origin = request.headers.get("origin") ?? "";
  if (!isTrustedOrigin(origin)) return jsonResponse({ error: "Origin không được phép." }, 403, "");
  if (request.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: {
        "Access-Control-Allow-Origin": origin,
        "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-retry-count, traceparent, tracestate, baggage",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Access-Control-Max-Age": "86400",
        "Vary": "Origin",
      },
    });
  }
  if (request.method !== "POST") {
    return jsonResponse({ error: "Chỉ chấp nhận POST." }, 405, origin);
  }

  const authorization = request.headers.get("authorization");
  if (!authorization?.startsWith("Bearer ")) {
    return jsonResponse({ error: "Bạn cần đăng nhập bằng tài khoản quản trị." }, 401, origin);
  }

  const projectUrl = Deno.env.get("SUPABASE_URL");
  const keyMapText = Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") ?? "{}";
  let publishableKey = "";
  try {
    publishableKey = JSON.parse(keyMapText).default ?? "";
  } catch (_) {
    // Use the legacy anon key when the project has not exposed the key map.
  }
  publishableKey ||= Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  if (!projectUrl || !publishableKey) {
    return jsonResponse({ error: "Thiếu cấu hình xác thực Supabase cho Edge Function." }, 500, origin);
  }

  const adminCheck = await fetch(projectUrl + "/rest/v1/rpc/is_admin", {
    method: "POST",
    headers: {
      apikey: publishableKey,
      authorization,
      "content-type": "application/json",
    },
    body: "{}",
  });
  if (!adminCheck.ok) {
    return jsonResponse({ error: "Không thể xác minh quyền quản trị." }, 403, origin);
  }
  if (await adminCheck.json() !== true) {
    return jsonResponse({ error: "Chỉ quản trị viên mới được đồng bộ bài lên GitHub." }, 403, origin);
  }

  const githubToken = Deno.env.get("GITHUB_SYNC_TOKEN");
  if (!githubToken) {
    return jsonResponse({
      error: "Chưa cấu hình secret GITHUB_SYNC_TOKEN trong Supabase Edge Function.",
    }, 503, origin);
  }

  const dispatchUrl = "https://api.github.com/repos/" + repository +
    "/actions/workflows/" + workflow + "/dispatches";
  const dispatch = await fetch(dispatchUrl, {
    method: "POST",
    headers: {
      accept: "application/vnd.github+json",
      authorization: "Bearer " + githubToken,
      "content-type": "application/json",
      "x-github-api-version": "2022-11-28",
    },
    body: JSON.stringify({ ref: branch }),
  });
  if (!dispatch.ok) {
    console.error("GitHub workflow dispatch failed with status " + dispatch.status + ".");
    return jsonResponse({
      error: "GitHub chưa nhận yêu cầu. Kiểm tra quyền Actions: read/write của secret GITHUB_SYNC_TOKEN.",
    }, 502, origin);
  }
  return jsonResponse({ ok: true, queued: true }, 200, origin);
});
