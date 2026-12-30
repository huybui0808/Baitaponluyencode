const eyeIcon = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/>
  <circle cx="12" cy="12" r="3"/>
  <path class="password-eye-slash" d="M3 3l18 18"/>
</svg>`;

const waves = new WeakMap();
const svgNS = "http://www.w3.org/2000/svg";
let nextFilterId = 0;
let waveMap;
let waveMapImage;

function setInputType(input, type) {
  if (input.type === type) return;
  const focused = document.activeElement === input;
  const start = input.selectionStart;
  const end = input.selectionEnd;
  input.type = type;
  if (focused && document.activeElement !== input) input.focus({ preventScroll: true });
  if (start !== null && end !== null) input.setSelectionRange(start, end);
}

function svgElement(tag, attributes = {}) {
  const element = document.createElementNS(svgNS, tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  return element;
}

// VI: Bản đồ dịch chuyển hình sin làm cong nét chữ gốc trong ô nhập.
// EN: A sinusoidal displacement map bends the native input glyphs.
function getWaveMap() {
  if (waveMap) return waveMap;
  const stops = Array.from({ length: 33 }, (_, index) => {
    const green = Math.round(127.5 + 127.5 * Math.sin(index / 32 * Math.PI * 2));
    return `<stop offset="${index / 32}" stop-color="rgb(128,${green},128)"/>`;
  }).join("");
  const map = `<svg xmlns="${svgNS}" width="4096" height="1" viewBox="0 0 4096 1"><defs><linearGradient id="g" x1="0" y1="0" x2="64" y2="0" gradientUnits="userSpaceOnUse" spreadMethod="repeat" color-interpolation="sRGB">${stops}</linearGradient></defs><rect width="4096" height="1" fill="url(#g)"/></svg>`;
  waveMap = "data:image/svg+xml," + encodeURIComponent(map);
  return waveMap;
}

function createWave(input, visible) {
  const rect = input.getBoundingClientRect();
  if (rect.width < 60 || rect.height < 20 || !window.SVGFEDisplacementMapElement ||
      !window.requestAnimationFrame || !window.CSS?.supports("filter", 'url("#password-displacement")')) return null;
  const width = rect.width;
  const height = rect.height;
  const id = `password-displacement-${++nextFilterId}`;
  // Definitions have no visible surface. The filter is applied to the input itself.
  const definitions = svgElement("svg", {
    width: 0, height: 0, "aria-hidden": "true", style: "position:absolute;pointer-events:none"
  });
  const defs = svgElement("defs");
  const filter = svgElement("filter", {
    id, filterUnits: "userSpaceOnUse", primitiveUnits: "userSpaceOnUse",
    x: -96, y: -16, width: width + 192, height: height + 32,
    "color-interpolation-filters": "sRGB"
  });
  const map = svgElement("feImage", {
    href: getWaveMap(), x: -256, y: -16, width: 4096, height: height + 32,
    preserveAspectRatio: "none", result: "map"
  });
  const offset = svgElement("feOffset", { in: "map", dx: 0, result: "movingMap" });
  const style = getComputedStyle(input);
  const left = Math.max(3, parseFloat(style.paddingLeft) - 3);
  const right = width - Math.max(3, parseFloat(style.paddingRight) - 3);
  if (right <= left) return null;
  const interior = svgElement("feFlood", {
    x: left, y: 3, width: right - left, height: height - 6,
    "flood-color": "white", result: "band"
  });
  const displacement = svgElement("feDisplacementMap", {
    in: "interior", in2: "movingMap", scale: 0,
    xChannelSelector: "R", yChannelSelector: "G", result: "bent"
  });
  const transfer = svgElement("feComponentTransfer", { in: "bent", result: "faded" });
  const alpha = svgElement("feFuncA", { type: "linear", slope: 1 });
  transfer.append(alpha);
  // Preserve the border, focus styling and eye. Only the text area is displaced.
  filter.append(map, offset, interior,
    svgElement("feComposite", { in: "SourceGraphic", in2: "band", operator: "in", result: "interior" }),
    displacement, transfer,
    svgElement("feComposite", { in: "SourceGraphic", in2: "band", operator: "out", result: "base" }),
    svgElement("feComposite", { in: "faded", in2: "band", operator: "in", result: "glyphs" }),
    svgElement("feComposite", { in: "glyphs", in2: "base", operator: "over" }));
  defs.append(filter);
  definitions.append(defs);
  document.body.append(definitions);
  const wave = {
    definitions, offset, displacement, alpha, id, previousFilter: input.style.filter,
    progress: visible ? 0 : 1, target: visible ? 1 : 0, frame: 0, lastTime: 0
  };
  input.style.filter = `url("#${id}")`;
  return wave;
}

function clearWave(input) {
  const wave = waves.get(input);
  if (!wave) return;
  cancelAnimationFrame(wave.frame);
  document.removeEventListener("visibilitychange", wave.onLeave);
  window.removeEventListener("pagehide", wave.onLeave);
  setInputType(input, wave.target ? "text" : "password");
  input.style.filter = wave.previousFilter;
  wave.definitions.remove();
  waves.delete(input);
}

function drawWave(input, wave, time) {
  if (waves.get(input) !== wave) return;
  if (!input.isConnected || document.hidden) { clearWave(input); return; }
  const elapsed = wave.lastTime ? Math.min(32, time - wave.lastTime) : 0;
  wave.lastTime = time;
  const old = wave.progress;
  let progress = old + Math.sign(wave.target - old) * elapsed / 850;
  progress = wave.target ? Math.min(wave.target, progress) : Math.max(0, progress);
  // Cross the glyph swap at zero opacity, even after a dropped frame.
  if ((old < .5 && progress > .5) || (old > .5 && progress < .5)) progress = .5;
  wave.progress = progress;
  const smooth = progress * progress * (3 - 2 * progress);
  const opacity = Math.abs(Math.cos(Math.PI * smooth));
  const strength = Math.sin(Math.PI * smooth);
  wave.alpha.setAttribute("slope", opacity.toFixed(4));
  wave.displacement.setAttribute("scale", (16 * strength).toFixed(3));
  wave.offset.setAttribute("dx", (64 * smooth).toFixed(3));
  if (progress === .5 || old === .5) {
    setInputType(input, progress === .5 ? (wave.target ? "text" : "password") : (progress > .5 ? "text" : "password"));
  }
  if (progress === wave.target) { clearWave(input); return; }
  wave.frame = requestAnimationFrame(next => drawWave(input, wave, next));
}

function setVisible(input, visible, animate = false) {
  const button = input.parentElement?.querySelector(".password-toggle");
  if (!button) return;
  button.setAttribute("aria-pressed", String(visible));
  button.title = visible ? "Ẩn mật khẩu" : "Hiển thị mật khẩu";
  let wave = waves.get(input);
  if (!animate || !input.value || matchMedia("(prefers-reduced-motion: reduce), (forced-colors: active)").matches) {
    clearWave(input);
    setInputType(input, visible ? "text" : "password");
    return;
  }
  if (wave) {
    wave.target = visible ? 1 : 0;
    return;
  }
  wave = createWave(input, visible);
  if (!wave) { setInputType(input, visible ? "text" : "password"); return; }
  waves.set(input, wave);
  wave.onLeave = event => {
    if (document.hidden || event.type === "pagehide") clearWave(input);
  };
  document.addEventListener("visibilitychange", wave.onLeave);
  window.addEventListener("pagehide", wave.onLeave);
  wave.frame = requestAnimationFrame(time => drawWave(input, wave, time));
}

export function initPasswordVisibility(root) {
  // Preload the map before the first interaction so the first wave is ready.
  if (!waveMapImage && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
    waveMapImage = new Image();
    waveMapImage.src = getWaveMap();
  }
  root.querySelectorAll('input[type="password"]').forEach((input) => {
    if (input.parentElement?.classList.contains("password-field")) return;
    input.spellcheck = false;
    input.setAttribute("autocapitalize", "off");
    input.setAttribute("autocorrect", "off");
    const field = document.createElement("div");
    field.className = "password-field";
    const button = document.createElement("button");
    button.type = "button";
    button.className = "password-toggle";
    button.setAttribute("aria-label", "Hiển thị mật khẩu");
    button.setAttribute("aria-pressed", "false");
    if (input.id) button.setAttribute("aria-controls", input.id);
    button.title = "Hiển thị mật khẩu";
    button.innerHTML = eyeIcon;
    input.before(field);
    field.append(input, button);
    let pointerActivated = false, pointerReset = 0;
    const clearPointer = () => {
      clearTimeout(pointerReset);
      pointerActivated = false;
    };
    button.addEventListener("pointerdown", (event) => {
      if (!event.isPrimary || event.button !== 0) return;
      event.preventDefault();
      clearPointer();
      pointerActivated = true;
      setVisible(input, button.getAttribute("aria-pressed") !== "true", true);
    });
    button.addEventListener("pointerup", () => {
      clearTimeout(pointerReset);
      pointerReset = setTimeout(clearPointer, 600);
    });
    button.addEventListener("pointercancel", clearPointer);
    button.addEventListener("keydown", clearPointer);
    button.addEventListener("click", (event) => {
      const alreadyToggled = pointerActivated && (event.isTrusted || event.detail > 0);
      clearPointer();
      if (!alreadyToggled) setVisible(input, button.getAttribute("aria-pressed") !== "true", true);
    });
    for (const event of ["input", "pointerdown", "keydown", "blur"]) {
      input.addEventListener(event, () => clearWave(input));
    }
    input.form?.addEventListener("reset", () => setVisible(input, false));
    input.form?.addEventListener("submit", () => setVisible(input, false));
  });
}

export function resetPasswordVisibility(root) {
  root?.querySelectorAll(".password-field > input").forEach((input) => setVisible(input, false));
}
