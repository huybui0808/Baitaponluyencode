// VI: Tránh nhận lặp một khung QR đang nằm trước camera.
// EN: Suppress repeated payloads until the code changes or leaves the view.
export function createQrScanGate() {
  let last = '', blocked = '', lastSeen = -Infinity;
  return {
    take(text, now, busy = false) {
      if (typeof text !== 'string' || !text) return false;
      if (text === blocked) return false;
      if (text === last && now - lastSeen < 1200) { lastSeen = now; return false; }
      if (busy) return false;
      last = text; blocked = ''; lastSeen = now;
      return true;
    },
    reject(text) { blocked = text; },
    reset() { last = blocked = ''; lastSeen = -Infinity; },
  };
}

// VI: Chỉ lấy tâm và cạnh của hình vuông bao QR, không kéo lệch từng góc.
export function qrSquare(corners, resolution) {
  if (!Array.isArray(corners) || corners.length !== 4 || !resolution
      || !corners.every(p => Number.isFinite(p.x) && Number.isFinite(p.y))) return null;
  const xs = corners.map(p => p.x / resolution), ys = corners.map(p => p.y / resolution);
  const left = Math.min(...xs), right = Math.max(...xs), top = Math.min(...ys), bottom = Math.max(...ys);
  const clamp = (n, low, high) => Math.max(low, Math.min(high, n));
  const size = clamp(Math.max(right - left, bottom - top) * 1.08, .12, .98);
  return { x: clamp((left + right) / 2, size / 2, 1 - size / 2),
    y: clamp((top + bottom) / 2, size / 2, 1 - size / 2), size };
}

// EN: Smooth a square around the QR bounds in normalized camera coordinates.
export function createQrSquareTracker() {
  const home = { x: .5, y: .5, size: .74 };
  let target = { ...home }, drawn = { ...home }, lastSeen = -Infinity, lastFrame = 0, pending = null;
  const clamp = (n, low, high) => Math.max(low, Math.min(high, n));
  return {
    observe(corners, resolution, now) {
      const next = qrSquare(corners, resolution);
      if (!next) return false;
      const jump = Math.hypot(next.x - target.x, next.y - target.y) > Math.max(.2, target.size * .85) ||
        Math.max(next.size, target.size) / Math.min(next.size, target.size) > 2;
      if (now - lastSeen < 900 && jump) {
        if (!pending || now - pending.time > 600 ||
            Math.hypot(next.x - pending.square.x, next.y - pending.square.y) > .14) {
          pending = { square: next, time: now }; return false;
        }
      }
      target = next; lastSeen = now; pending = null;
      return true;
    },
    sample(now, reducedMotion = false) {
      const locked = now - lastSeen < 900;
      if (!locked) target = { ...home };
      const dt = lastFrame ? clamp(now - lastFrame, 0, 50) : 16;
      lastFrame = now;
      const blend = reducedMotion ? 1 : 1 - Math.exp(-dt / (locked ? 38 : 90));
      for (const key of ['x', 'y', 'size']) drawn[key] += (target[key] - drawn[key]) * blend;
      return { ...drawn, locked };
    },
    predict(next, now) {
      if (!next || now - lastSeen >= 900) return false;
      target = next; lastSeen = now; pending = null; return true;
    },
    confirm(next, now) {
      if (!next) return false;
      target = next; lastSeen = now; pending = null; return true;
    },
    reset() { target = { ...home }; drawn = { ...home }; lastSeen = -Infinity; lastFrame = 0; pending = null; },
  };
}
