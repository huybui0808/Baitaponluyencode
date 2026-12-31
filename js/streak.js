import {
  DEFAULT_STREAK_TIME_ZONE, STREAK_MILESTONES, calendarCells,
  effectiveStreakDays, streakFlameSvg, streakTier, studyDateAt, summarizeStreak,
} from "./streak-core.js";
import { pendingStreakDays } from "./streak-sync.js";

// VI: Giao diện và đồng bộ chuỗi học độc lập với điểm và lịch sử mã nguồn.
// EN: Study streak UI and sync are separate from scoring and source history.
const byId = (id) => document.getElementById(id);
const snapshotKey = (userId) => `onluyencpp_streak_snapshot_${userId}`;
const knownUserKey = "onluyencpp_streak_known_user";
const state = {
  userId: null, timezone: DEFAULT_STREAK_TIME_ZONE, pendingTimezone: null,
  pendingEffectiveAt: null, days: [], pending: [], error: "", syncError: "", serverOffset: 0,
  calendarYear: 0, calendarMonth: 0, loading: false,
};
let options = null;
let refreshToken = 0;
let pendingReadToken = 0;
let celebrationTimer = 0;
const flushingUsers = new Set();
const retryAfterFlush = new Set();
const RPC_TIMEOUT_MS = 10000;

async function streakRpc(client, name, args) {
  const controller = new AbortController();
  const request = client.rpc(name, args);
  if (typeof request.abortSignal === "function") request.abortSignal(controller.signal);
  let timer;
  try {
    return await Promise.race([
      request,
      new Promise((_, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(new Error("timeout"));
        }, RPC_TIMEOUT_MS);
      }),
    ]);
  } finally { clearTimeout(timer); }
}

function activeUserId() {
  const signedIn = options?.getUser()?.id;
  if (signedIn) return signedIn;
  return !navigator.onLine ? state.userId : null;
}

function currentInstant() { return Date.now() + state.serverOffset; }
function currentStudyDate() { return studyDateAt(currentInstant(), state.timezone); }
function countedDays() { return effectiveStreakDays(state.days, state.pending); }

function loadSnapshot(userId) {
  try {
    const saved = JSON.parse(localStorage.getItem(snapshotKey(userId)) || "null");
    if (saved && Array.isArray(saved.days)) {
      state.days = saved.days;
      state.timezone = saved.timezone || DEFAULT_STREAK_TIME_ZONE;
      state.pendingTimezone = saved.pendingTimezone || null;
      state.pendingEffectiveAt = saved.pendingEffectiveAt || null;
    }
  } catch (_) { /* An invalid local cache must not block the page. */ }
}

function saveSnapshot() {
  if (!state.userId) return;
  try {
    localStorage.setItem(snapshotKey(state.userId), JSON.stringify({
      days: state.days, timezone: state.timezone,
      pendingTimezone: state.pendingTimezone, pendingEffectiveAt: state.pendingEffectiveAt,
    }));
  } catch (_) { /* Streak remains available from Supabase when storage is full. */ }
}

function setMonthFromToday() {
  const today = currentStudyDate();
  state.calendarYear = Number(today.slice(0, 4));
  state.calendarMonth = Number(today.slice(5, 7));
}

function paintRecent() {
  const root = byId("streakRecent");
  root.replaceChildren();
  if (!state.userId) { root.textContent = "Đăng nhập để xem lịch sử ngày học."; return; }
  const recent = countedDays().sort((a, b) => b.study_date.localeCompare(a.study_date)).slice(0, 3);
  if (!recent.length) { root.textContent = "Chưa có ngày học nào được lưu."; return; }
  for (const entry of recent) {
    const item = document.createElement("div");
    item.className = "streak-recent-item";
    const mark = document.createElement("span");
    mark.textContent = "✓";
    const detail = document.createElement("div");
    const name = document.createElement("strong");
    name.textContent = entry.problem_id
      ? `#${String(entry.problem_id).padStart(3, "0")} · ${options?.problemTitle(entry.problem_id) || "Bài tập"}`
      : "Ngày học đã lưu";
    const date = document.createElement("small");
    date.textContent = `Ngày học ${entry.study_date.split("-").reverse().join("/")}`;
    detail.append(name, date);
    item.append(mark, detail);
    root.append(item);
  }
}

function paintCalendar(today) {
  const root = byId("streakCalendar");
  root.replaceChildren();
  const { calendarYear: year, calendarMonth: month } = state;
  byId("streakMonthLabel").textContent = `Tháng ${month}/${year}`;
  const todayMonth = today.slice(0, 7);
  byId("streakNextMonth").disabled = `${year}-${String(month).padStart(2, "0")}` >= todayMonth;
  const confirmed = new Set(countedDays().map((entry) => entry.study_date));
  const pending = new Set(state.pending.filter(entry => !entry.rejected).map(entry => entry.studyDate));
  const synced = new Set(state.days.map(entry => entry.study_date));
  for (const date of calendarCells(year, month)) {
    const cell = document.createElement("span");
    cell.className = "streak-day";
    cell.setAttribute("role", "gridcell");
    if (date) {
      cell.textContent = String(Number(date.slice(8)));
      cell.classList.toggle("done", confirmed.has(date));
      cell.classList.toggle("pending", pending.has(date) && !synced.has(date));
      cell.classList.toggle("today", date === today);
      cell.classList.toggle("future", date > today);
      cell.setAttribute("aria-label", `${date.split("-").reverse().join("/")}: ${pending.has(date) && !synced.has(date) ? "Chờ đồng bộ" : confirmed.has(date) ? "Đã học" : date > today ? "Chưa tới" : "Chưa học"}`);
    } else cell.setAttribute("aria-hidden", "true");
    root.append(cell);
  }
}

function paint() {
  if (!options) return;
  const today = currentStudyDate();
  if (!state.calendarYear) setMonthFromToday();
  // VI: Dấu mốc đã lưu trên máy được tính ngay, kể cả khi chưa đồng bộ.
  // EN: Count locally saved marks immediately, including while offline.
  const summary = summarizeStreak(countedDays(), today);
  const rejected = state.pending.filter((entry) => entry.rejected);
  const pending = state.pending.filter((entry) => !entry.rejected);
  const rejectionNote = rejected.some((entry) => /Suspended accounts/i.test(entry.rejected))
    ? "Tài khoản đang bị đình chỉ; ngày học bị từ chối không được tính."
    : rejected.some((entry) => /Offline study time/i.test(entry.rejected))
      ? "Có ngày học quá hạn xác minh; hãy thử đồng bộ lại."
      : "Có bài chưa được máy chủ chấp nhận; hãy thử đồng bộ lại.";
  const count = state.userId ? summary.current : 0;
  const tier = streakTier(count);
  const badge = byId("streakNav");
  badge.dataset.tier = String(tier);
  badge.querySelector(".streak-flame-frame").innerHTML = streakFlameSvg(tier, "navbar");
  badge.dataset.pending = pending.length ? "true" : "false";
  badge.title = pending.length ? "Có ngày học đang chờ đồng bộ" : "Mở chuỗi ngày học";
  badge.setAttribute("aria-label", state.userId ? `Chuỗi ngày học: ${count} ngày${pending.length ? ", đang chờ đồng bộ" : ""}. Mở chi tiết` : "Đăng nhập để xem chuỗi ngày học");
  byId("streakNavCount").textContent = state.userId ? String(count) : "—";
  const page = byId("streakOverlay").querySelector(".streak-page");
  page.dataset.tier = String(tier);
  page.querySelector(".streak-number .streak-flame").outerHTML = streakFlameSvg(tier, "streak-page");
  byId("streakCurrent").textContent = String(count);
  byId("streakLongest").textContent = `${state.userId ? summary.longest : 0} ngày`;
  byId("streakToday").textContent = !state.userId ? "Đăng nhập" : summary.completedToday ? "Đã học" : "Chưa học";
  byId("streakTodayNote").textContent = !state.userId
    ? "Đăng nhập để lưu chuỗi học của bạn."
    : summary.completedToday ? "Đã lưu ngày học hôm nay."
        : summary.pendingToday ? "Chuỗi hôm qua còn nguyên; hãy nộp một bài hôm nay."
          : "Nộp và chấm xong một bài để bắt đầu chuỗi.";
  byId("streakSyncStatus").textContent = !state.userId ? "Đăng nhập để đồng bộ trên các thiết bị."
    : rejected.length ? rejectionNote
      : state.syncError || state.error || (pending.length ? "Đã lưu trên thiết bị; đang đồng bộ với tài khoản."
      : navigator.onLine ? "Đã đồng bộ với tài khoản." : "Đang offline; hiển thị dữ liệu đã lưu trên thiết bị.");
  byId("streakRetry").hidden = !state.pending.length;
  byId("streakRetry").disabled = !navigator.onLine || !options.getUser();
  byId("streakTimezone").value = state.pendingTimezone || state.timezone;
  byId("streakTimezone").disabled = !options.getUser() || !navigator.onLine;
  byId("streakTimezoneForm").querySelector("button").disabled = !options.getUser() || !navigator.onLine;
  if (state.pendingTimezone && state.pendingEffectiveAt) {
    byId("streakTimezoneMessage").textContent = `Múi giờ ${state.pendingTimezone} sẽ áp dụng từ ${new Date(state.pendingEffectiveAt).toLocaleString("vi-VN", { timeZone: state.timezone })}.`;
  }
  byId("streakContinue").textContent = state.userId ? "Tiếp tục luyện bài" : "Đăng nhập để lưu chuỗi";
  paintCalendar(today);
  paintRecent();
}

function showCelebration(days) {
  byId("streakCelebrationTitle").textContent = `Chúc mừng! Bạn đã giữ chuỗi ${days} ngày.`;
  const notice = byId("streakCelebration");
  notice.dataset.milestone = String(days);
  notice.querySelector("span").textContent = String.fromCodePoint(10024, 32, 128293, 32, 10024);
  notice.hidden = false;
  clearTimeout(celebrationTimer);
  celebrationTimer = setTimeout(() => { notice.hidden = true; }, 4200);
}

async function checkCelebration(day, userId) {
  if (!options?.getUser() || options.getUser().id !== userId) return;
  const summary = summarizeStreak(state.days, day);
  if (!STREAK_MILESTONES.includes(summary.current) || summary.lastDay !== day) return;
  const entry = state.days.find((item) => item.study_date === day);
  if (!entry || entry.celebrated_at) return;
  let data;
  let error;
  try { ({ data, error } = await streakRpc(options.getSupabase(), "take_streak_celebration", { p_study_date: day })); }
  catch (_) { return; }
  if (error || !data || activeUserId() !== userId) return;
  entry.celebrated_at = new Date().toISOString();
  saveSnapshot();
  showCelebration(summary.current);
}

async function readPending(userId) {
  const token = ++pendingReadToken;
  try {
    const entries = await pendingStreakDays.list(userId);
    if (token === pendingReadToken && state.userId === userId) state.pending = entries;
  } catch (_) {
    if (token === pendingReadToken && state.userId === userId)
      state.error = "Trình duyệt không đọc được ngày học đã lưu trên thiết bị.";
  }
}

async function flushPending(userId) {
  const client = options?.getSupabase();
  if (flushingUsers.has(userId)) { retryAfterFlush.add(userId); return; }
  if (!client || !navigator.onLine || options.getUser()?.id !== userId) return;
  flushingUsers.add(userId);
  try {
   for (const entry of [...state.pending]) {
    if (activeUserId() !== userId) return;
    if (entry.rejected) continue;
    let data;
    let error;
    try {
      ({ data, error } = await streakRpc(client, "claim_streak_day", {
        p_event_id: entry.eventId, p_problem_id: entry.problemId,
        p_completed_at: entry.completedAt,
        p_offline: entry.offline || currentInstant() - Date.parse(entry.completedAt) > 60_000,
      }));
    } catch (_) {
      error = { message: "timeout" };
    }
    if (activeUserId() !== userId) return;
    if (error) {
      if (/This problem is unavailable|Suspended accounts|Offline study time/i.test(error.message || "")) {
        entry.rejected = String(error.message).slice(0, 180);
        ++pendingReadToken;
        try { await pendingStreakDays.put(entry); } catch (_) {}
        if (activeUserId() !== userId) return;
        paint();
        continue;
      }
      if (!entry.offline && error.code !== "PGRST202") {
        entry.offline = true;
        try { await pendingStreakDays.put(entry); } catch (_) {}
      }
      state.syncError = error.code === "PGRST202" ? "Chức năng chuỗi cần áp dụng SQL 20261205 trên Supabase."
          : /timeout/i.test(error.message || "")
            ? "Supabase chưa phản hồi trong 10 giây. Lượt học vẫn nằm trên thiết bị và sẽ được gửi lại."
            : `Supabase chưa lưu ngày học: ${String(error.message || error.code || "lỗi kết nối").slice(0, 180)}`;
      paint();
      return;
    }
    if (!/^(recorded|already_counted)$/.test(data?.status || "")
        || !/^\d{4}-\d{2}-\d{2}$/.test(data?.study_date || "")) {
      state.syncError = "Supabase trả dữ liệu chuỗi không hợp lệ; lượt học vẫn được giữ để thử lại.";
      paint();
      return;
    }
    if (!state.days.some((day) => day.study_date === data.study_date)) {
      state.days.push({ study_date: data.study_date, problem_id: entry.problemId, celebrated_at: null });
      saveSnapshot();
    }
    try { await pendingStreakDays.delete(entry.key, userId); } catch (_) {
      state.syncError = "Đã lưu với tài khoản nhưng chưa dọn được dấu mốc trên thiết bị.";
      paint();
      return;
    }
    if (activeUserId() !== userId) return;
    ++pendingReadToken;
    state.pending = state.pending.filter((item) => item.key !== entry.key);
    state.syncError = "";
    paint();
    await loadRemote(userId);
    if (data?.status === "recorded") await checkCelebration(data.study_date, userId);
   }
  } finally {
    flushingUsers.delete(userId);
    if (retryAfterFlush.delete(userId) && activeUserId() === userId)
      queueMicrotask(() => { void flushPending(userId).catch(() => {}); });
  }
}

async function loadRemote(userId) {
  const client = options?.getSupabase();
  if (!client || !navigator.onLine || options.getUser()?.id !== userId) return;
  let data;
  let error;
  try { ({ data, error } = await streakRpc(client, "get_my_streak")); }
  catch (_) { error = { message: "timeout" }; }
  if (activeUserId() !== userId) return;
  if (error) {
    state.error = error.code === "PGRST202"
      ? "Chức năng chuỗi cần áp dụng SQL 20261205 trên Supabase."
      : "Chưa tải được chuỗi từ Supabase. Đang hiển thị các ngày đã xác nhận trước đó trên thiết bị này.";
    paint();
    return;
  }
  if (!Array.isArray(data?.days) || !data?.timezone) {
    state.error = "Supabase trả dữ liệu chuỗi không hợp lệ; giữ các ngày đã xác nhận trước đó.";
    paint();
    return;
  }
  state.error = "";
  // VI: Một phản hồi đọc bắt đầu trước lượt ghi không được xóa ngày vừa xác nhận.
  // EN: A read started before a confirmed write must not hide that new day.
  state.days = [...new Map([...state.days, ...data.days].map((day) => [day.study_date, day])).values()];
  state.timezone = data.timezone;
  state.pendingTimezone = data?.pending_timezone || null;
  state.pendingEffectiveAt = data?.pending_effective_at || null;
  state.serverOffset = data?.server_time ? new Date(data.server_time).getTime() - Date.now() : 0;
  saveSnapshot();
  setMonthFromToday();
  paint();
  if (!state.pending.length) await checkCelebration(currentStudyDate(), userId);
}

export async function refreshStreak() {
  if (!options) return;
  const userId = activeUserId();
  const token = ++refreshToken;
  if (!userId) { state.userId = null; state.days = []; state.pending = []; state.error = ""; state.syncError = ""; paint(); return; }
  if (state.userId !== userId) {
    state.userId = userId;
    state.days = [];
    state.pending = [];
    state.timezone = DEFAULT_STREAK_TIME_ZONE;
    state.pendingTimezone = null;
    state.pendingEffectiveAt = null;
    state.serverOffset = 0;
    state.error = "";
    state.syncError = "";
    state.calendarYear = 0;
    loadSnapshot(userId);
  }
  await readPending(userId);
  if (token !== refreshToken || state.userId !== userId) return;
  paint();
  await Promise.all([loadRemote(userId), flushPending(userId)]);
}

export function setStreakSession(user) {
  if (user?.id) {
    try { localStorage.setItem(knownUserKey, user.id); } catch (_) {}
    state.userId = user.id;
    state.days = [];
    state.pending = [];
    state.timezone = DEFAULT_STREAK_TIME_ZONE;
    state.pendingTimezone = null;
    state.pendingEffectiveAt = null;
    state.serverOffset = 0;
    state.error = "";
    state.syncError = "";
    state.calendarYear = 0;
    loadSnapshot(user.id);
  } else {
    try { localStorage.removeItem(knownUserKey); } catch (_) {}
    state.userId = null;
    state.days = [];
    state.pending = [];
  }
  void refreshStreak();
}

export function streakUserId() { return activeUserId(); }

export function localStreakView(userId) {
  if (!userId || state.userId !== userId) return null;
  return { today: currentStudyDate(), days: countedDays() };
}

export async function recordCompletedBatch({ problemId, userIdAtStart, suspended }) {
  const userId = activeUserId();
  if (!userId || userId !== userIdAtStart || suspended) return;
  if (state.pendingTimezone && state.pendingEffectiveAt
      && new Date(state.pendingEffectiveAt).getTime() <= currentInstant()) {
    state.timezone = state.pendingTimezone;
    state.pendingTimezone = null;
    state.pendingEffectiveAt = null;
  }
  const completedAt = new Date(currentInstant()).toISOString();
  const studyDate = studyDateAt(completedAt, state.timezone);
  if (state.days.some((day) => day.study_date === studyDate)
      || state.pending.some((entry) => entry.studyDate === studyDate && !entry.rejected)) return;
  const entry = { key: `${userId}:${studyDate}`, eventId: crypto.randomUUID(), userId,
    problemId: Number(problemId), completedAt, studyDate, offline: !navigator.onLine };
  try {
    await pendingStreakDays.put(entry);
    if (activeUserId() !== userId || state.userId !== userId) return;
    ++pendingReadToken;
    state.pending = [...state.pending.filter((item) => item.key !== entry.key), entry];
    state.error = "";
    state.syncError = "";
    paint();
    if (navigator.onLine && options.getUser()?.id === userId) void flushPending(userId).catch((error) => {
      console.warn("Chưa đồng bộ được ngày học:", error);
      state.error = "Chưa đồng bộ được ngày học; dấu mốc vẫn lưu trên thiết bị.";
      paint();
    });
  } catch (_) {
    state.error = "Không lưu được ngày học trên thiết bị này. Hãy kiểm tra quyền lưu trữ của trình duyệt.";
    paint();
  }
}

export function openStreak() {
  byId("streakOverlay").hidden = false;
  document.body.classList.add("no-scroll");
  byId("streakOverlay").querySelector(".streak-close").focus();
  void refreshStreak();
}

export function initStreak(config) {
  options = config;
  if (!config.getUser() && !navigator.onLine) {
    try { state.userId = localStorage.getItem(knownUserKey); } catch (_) {}
    if (state.userId) loadSnapshot(state.userId);
  }
  const list = byId("streakTimezoneList");
  const zones = typeof Intl.supportedValuesOf === "function"
    ? Intl.supportedValuesOf("timeZone") : ["Asia/Ho_Chi_Minh", "UTC", "Asia/Tokyo", "Europe/London"];
  for (const zone of [DEFAULT_STREAK_TIME_ZONE, ...zones.filter((item) => item !== DEFAULT_STREAK_TIME_ZONE)]) {
    const option = document.createElement("option");
    option.value = zone;
    list.append(option);
  }
  byId("streakNav").addEventListener("click", openStreak);
  byId("streakRetry").addEventListener("click", async () => {
    const userId = activeUserId();
    if (!userId) return;
    for (const entry of state.pending.filter((item) => item.rejected)) {
      const retry = { ...entry, rejected: null, offline: true };
      try { await pendingStreakDays.put(retry); } catch (_) { continue; }
    }
    if (activeUserId() === userId) await refreshStreak();
  });
  byId("streakContinue").addEventListener("click", () => {
    byId("streakOverlay").hidden = true;
    if (!document.querySelector(".auth-overlay:not([hidden])")) document.body.classList.remove("no-scroll");
    if (!state.userId) config.onLogin();
  });
  byId("streakPrevMonth").addEventListener("click", () => {
    state.calendarMonth--;
    if (state.calendarMonth < 1) { state.calendarMonth = 12; state.calendarYear--; }
    paint();
  });
  byId("streakNextMonth").addEventListener("click", () => {
    const next = state.calendarYear * 12 + state.calendarMonth;
    const today = currentStudyDate();
    if (next > Number(today.slice(0, 4)) * 12 + Number(today.slice(5, 7)) - 1) return;
    state.calendarMonth++;
    if (state.calendarMonth > 12) { state.calendarMonth = 1; state.calendarYear++; }
    paint();
  });
  byId("streakTimezoneForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const zone = byId("streakTimezone").value.trim();
    const message = byId("streakTimezoneMessage");
    if (!config.getUser() || !config.getSupabase()) return;
    try { new Intl.DateTimeFormat("en-US", { timeZone: zone }); }
    catch (_) { message.textContent = "Hãy chọn một múi giờ hợp lệ trong danh sách."; return; }
    const button = event.currentTarget.querySelector("button");
    button.disabled = true;
    let error;
    try { ({ error } = await config.getSupabase().rpc("set_my_streak_timezone", { p_timezone: zone })); }
    catch (_) { error = { message: "Network unavailable" }; }
    button.disabled = false;
    if (error) { message.textContent = "Chưa lưu được múi giờ. Hãy thử lại."; return; }
    message.textContent = "Đã lưu. Múi giờ mới áp dụng từ ngày học tiếp theo.";
    await refreshStreak();
  });
  window.addEventListener("online", () => { void refreshStreak(); });
  window.addEventListener("storage", (event) => {
    if (event.key?.startsWith("onluyencpp_streak_pending_v2:")) void refreshStreak();
  });
  window.addEventListener("focus", () => { void refreshStreak(); });
  document.addEventListener("visibilitychange", () => { if (!document.hidden) void refreshStreak(); });
  setInterval(() => {
    if (document.hidden) return;
    // VI: Tab đang mở cũng cần thấy ngày học từ thiết bị khác và thử lại lượt đang chờ.
    // EN: Poll visible tabs for cross-device marks and retry queued submissions.
    if (navigator.onLine && options.getUser())
      void refreshStreak();
    else paint();
  }, 60_000);
  void refreshStreak();
}
