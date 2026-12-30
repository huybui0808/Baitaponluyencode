const eyeIcon = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/>
  <circle cx="12" cy="12" r="3"/>
  <path class="password-eye-slash" d="M3 3l18 18"/>
</svg>`;

const waves = new WeakMap();
let measureContext;

function clearWave(input) {
  const wave = waves.get(input);
  if (!wave) return;
  wave.animation.onfinish = null;
  const type = wave.targetVisible ? "text" : "password";
  if (input.type !== type) setInputType(input, type);
  wave.animation.cancel();
  waves.delete(input);
}

function setInputType(input, type) {
  const focused = document.activeElement === input;
  const start = input.selectionStart;
  const end = input.selectionEnd;
  input.type = type;
  if (focused && document.activeElement !== input) input.focus({ preventScroll: true });
  if (start !== null && end !== null) input.setSelectionRange(start, end);
}

// VI: Di chuyển mép cong trên chính ô nhập, không tạo bản sao mật khẩu.
// EN: Move a curved clipping edge on the native input without copying its value.
function waveFrames(input, reverse) {
  const rect = input.getBoundingClientRect();
  if (rect.width < 60 || rect.height < 20) return null;
  const style = getComputedStyle(input);
  const width = rect.width;
  const height = rect.height;
  const left = Math.max(3, parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft) - 3);
  measureContext ||= document.createElement("canvas").getContext("2d");
  if (measureContext) measureContext.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  const textWidth = measureContext?.measureText(input.value).width || input.value.length * parseFloat(style.fontSize);
  const maskedWidth = input.value.length * parseFloat(style.fontSize) * .5;
  const right = Math.min(width - parseFloat(style.paddingRight), left + Math.max(textWidth, maskedWidth) + 5);
  const halfTextHeight = parseFloat(style.fontSize) * .8;
  const top = Math.max(parseFloat(style.borderTopWidth) + 2, height / 2 - halfTextHeight);
  const bottom = Math.min(height - parseFloat(style.borderBottomWidth) - 2, height / 2 + halfTextHeight);
  const outer = `0px 0px, ${width}px 0px, ${width}px ${height}px, 0px ${height}px, 0px 0px`;
  const frames = [];
  for (let step = 0; step <= 32; step++) {
    const progress = step / 32;
    const edge = [];
    for (let column = 0; column <= 24; column++) {
      const x = column / 24;
      const delay = (reverse ? 1 - x : x) * .38;
      const local = Math.max(0, Math.min(1, (progress - delay) / .62));
      const ripple = Math.sin(x * Math.PI * 4 - progress * Math.PI * 2) * 2.5 * Math.sin(local * Math.PI);
      const y = bottom - (bottom - top) * local;
      edge.push(`${(left + (right - left) * x).toFixed(2)}px ${Math.max(top, Math.min(bottom, y + ripple)).toFixed(2)}px`);
    }
    // Reveal each part from bottom to top, or top to bottom in reverse order.
    // The inner polygon leaves the input border in place.
    const hole = [`${left}px ${top}px`, `${right}px ${top}px`, ...edge.slice().reverse()];
    frames.push({ clipPath: `polygon(evenodd, ${outer}, ${hole.join(", ")}, 0px 0px)`, offset: progress });
  }
  return frames;
}

function startPhase(input, wave, type, time) {
  const frames = waveFrames(input, type === "password");
  if (!frames) return false;
  const timing = { easing: "cubic-bezier(.45, 0, .55, 1)", fill: "both" };
  const animation = input.animate(frames, { ...timing, duration: type === "text" ? 620 : 350 });
  animation.pause();
  animation.currentTime = time === "full" ? Number(animation.effect.getTiming().duration) : 0;
  animation.id = type === "text" ? "password-wave-text" : "password-wave-masked";
  wave.animation = animation;
  wave.type = type;
  animation.onfinish = () => {
    if (waves.get(input) !== wave || wave.animation !== animation) return;
    const targetType = wave.targetVisible ? "text" : "password";
    const end = Number(animation.effect.getTiming().duration);
    const current = Number(animation.currentTime);
    if (wave.type === targetType && current >= end - 1) clearWave(input);
    else if (wave.type !== targetType && current <= 1) changePhase(input, wave);
  };
  return true;
}

function changePhase(input, wave) {
  const old = wave.animation;
  const targetType = wave.targetVisible ? "text" : "password";
  // Swap native glyphs only while the entire text area is clipped.
  setInputType(input, targetType);
  if (!startPhase(input, wave, targetType, "empty")) {
    clearWave(input);
    return;
  }
  old.onfinish = null;
  old.cancel();
  wave.animation.playbackRate = 1;
  wave.animation.play();
}

function playTowardTarget(input, wave) {
  const animation = wave.animation;
  const full = wave.type === (wave.targetVisible ? "text" : "password");
  const end = Number(animation.effect.getTiming().duration);
  const current = Number(animation.currentTime);
  if (full && current >= end - 1) { clearWave(input); return; }
  if (!full && current <= 1) { changePhase(input, wave); return; }
  animation.playbackRate = full ? 1 : -1;
  animation.play();
}

function setVisible(input, visible, animate = false) {
  const button = input.parentElement?.querySelector(".password-toggle");
  if (!button) return;
  button.setAttribute("aria-pressed", String(visible));
  button.title = visible ? "Ẩn mật khẩu" : "Hiển thị mật khẩu";
  const canAnimate = animate && input.value && input.animate &&
    !matchMedia("(prefers-reduced-motion: reduce), (forced-colors: active)").matches;
  let wave = waves.get(input);
  if (canAnimate && wave) {
    wave.targetVisible = visible;
    playTowardTarget(input, wave);
    return;
  }
  clearWave(input);
  const type = visible ? "text" : "password";
  if (!canAnimate || input.type === type) {
    if (input.type !== type) setInputType(input, type);
    return;
  }
  // Showing starts with the real text. Hiding reverses that same wave.
  if (visible) setInputType(input, "text");
  wave = { targetVisible: visible };
  if (!startPhase(input, wave, "text", visible ? "empty" : "full")) {
    setInputType(input, type);
    return;
  }
  waves.set(input, wave);
  playTowardTarget(input, wave);
}

export function initPasswordVisibility(root) {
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
