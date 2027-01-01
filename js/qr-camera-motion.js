// VI: Theo dõi ảnh giữa các lần giải mã để khung bám camera ở tốc độ hiển thị.
// EN: Track image motion between decoder results without decoding on every frame.
export const QR_MOTION_SIZE = 224;

export function qrMotionPixels(rgba) {
  const gray = new Uint8Array(QR_MOTION_SIZE ** 2);
  for (let i = 0, j = 0; j < gray.length; i += 4, j++) {
    gray[j] = (rgba[i] * 77 + rgba[i + 1] * 150 + rgba[i + 2] * 29) >> 8;
  }
  return gray;
}

const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

function soften(pixels, n) {
  const temp = new Uint8Array(n * n), out = new Uint8Array(n * n), r = 2, span = 2 * r + 1;
  for (let y = 0; y < n; y++) {
    let sum = 0;
    for (let k = -r; k <= r; k++) sum += pixels[y * n + clamp(k, 0, n - 1)];
    for (let x = 0; x < n; x++) {
      temp[y * n + x] = sum / span;
      sum += pixels[y * n + clamp(x + r + 1, 0, n - 1)] - pixels[y * n + clamp(x - r, 0, n - 1)];
    }
  }
  for (let x = 0; x < n; x++) {
    let sum = 0;
    for (let k = -r; k <= r; k++) sum += temp[clamp(k, 0, n - 1) * n + x];
    for (let y = 0; y < n; y++) {
      out[y * n + x] = sum / span;
      sum += temp[clamp(y + r + 1, 0, n - 1) * n + x] - temp[clamp(y - r, 0, n - 1) * n + x];
    }
  }
  return out;
}

export function createQrCameraMotion() {
  const n = QR_MOTION_SIZE;
  let reference = null, confirmed = -Infinity;
  function template(box, pixels) {
    const points = [], values = [];
    let sum = 0;
    for (let y = 0; y < 13; y++) for (let x = 0; x < 13; x++) {
      // VI: Lấy mẫu lệch nhẹ để tránh trùng đều với các ô QR.
      const u = .08 + .84 * (x + ((y * 7 + x * 3) % 11) / 11) / 13 - .5;
      const v = .08 + .84 * (y + ((x * 5 + y * 2) % 11) / 11) / 13 - .5;
      const px = clamp(Math.round((box.x + u * box.size) * n), 0, n - 1);
      const py = clamp(Math.round((box.y + v * box.size) * n), 0, n - 1);
      const value = pixels[py * n + px];
      points.push([u, v]); values.push(value); sum += value;
    }
    const mean = sum / values.length;
    let variance = 0;
    for (let i = 0; i < values.length; i++) { values[i] -= mean; variance += values[i] ** 2; }
    return { points, values, variance };
  }
  function locate(box, before, after, elapsed, wide) {
    let t = template(box, before), image = after;
    if (t.variance < 10000) return null;
    let best = null, bestScore = -Infinity;
    function score(x, y, size) {
      if (size < .12 || size > .98 || x < size / 2 || y < size / 2 ||
          x > 1 - size / 2 || y > 1 - size / 2) return;
      let sum = 0, squares = 0, cross = 0;
      for (let i = 0; i < t.points.length; i++) {
        const [u, v] = t.points[i];
        const px = Math.round((x + u * size) * n), py = Math.round((y + v * size) * n);
        const value = image[py * n + px];
        sum += value; squares += value * value; cross += value * t.values[i];
      }
      const variance = squares - sum * sum / t.points.length;
      if (variance < 10000) return;
      const correlation = cross / Math.sqrt(t.variance * variance);
      const penalty = .012 * distance({ x, y }, box) / Math.max(box.size, .12)
        + .015 * Math.abs(Math.log(size / box.size));
      const rank = correlation - penalty;
      if (rank > bestScore) { bestScore = rank; best = { x, y, size, correlation }; }
    }
    score(box.x, box.y, box.size);
    if (bestScore < .96) {
      // VI: Làm mờ nhẹ để tìm chuyển động lớn trước khi so khớp chi tiết.
      t = template(box, soften(before, n)); image = soften(after, n);
      best = null; bestScore = -Infinity;
      score(box.x, box.y, box.size);
      const radius = wide ? 44 : clamp(elapsed * .16, 5, 26);
      const step = wide ? 6 : Math.max(2, radius / 3);
      const scales = wide ? [.75, .87, 1, 1.16, 1.33] : [.90, .95, 1, 1.05, 1.10];
      for (let dy = -radius; dy <= radius; dy += step)
        for (let dx = -radius; dx <= radius; dx += step)
          for (const scale of scales) score(box.x + dx / n, box.y + dy / n, box.size * scale);
      for (const fine of [step / 2, step / 4]) {
        if (!best) break;
        const center = best;
        for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++)
          for (const scale of [.98, 1, 1.02])
            score(center.x + dx * fine / n, center.y + dy * fine / n, center.size * scale);
      }
      if (best) {
        const center = best;
        t = template(box, before); image = after; best = null; bestScore = -Infinity;
        for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++)
          for (const scale of [.985, 1, 1.015])
            score(center.x + dx * .5 / n, center.y + dy * .5 / n, center.size * scale);
      }
    }
    if (!best || best.correlation < .60) return null;
    return { x: best.x, y: best.y, size: best.size };
  }
  return {
    snapshot() { return reference ? { ...reference.box } : null; },
    confirm(box, pixels, time, previousBox, currentPixels, now) {
      if (!box || !pixels || !currentPixels || now - time > 1200) return null;
      // VI: Kết quả giải mã có thể đến sau khi mã đã di chuyển.
      if (reference && previousBox && now - reference.time < 150 &&
          distance(box, previousBox) < .08 && Math.abs(Math.log(box.size / previousBox.size)) < .25) {
        confirmed = now; return { ...reference.box };
      }
      const current = now - time < 35 ? box : locate(box, pixels, currentPixels, now - time, true);
      if (!current) return null;
      reference = { box: current, pixels: currentPixels, time: now };
      confirmed = now; return { ...current };
    },
    advance(pixels, now) {
      if (!reference || now - confirmed > 1400 || now - reference.time > 500) return null;
      const box = locate(reference.box, reference.pixels, pixels, now - reference.time, now - reference.time > 100);
      if (!box) return null;
      reference = { box, pixels, time: now }; return { ...box };
    },
    reset() { reference = null; confirmed = -Infinity; },
  };
}
