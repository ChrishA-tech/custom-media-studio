import {
  STYLES,
  StudioError,
  buildAdapterRequest,
  fileStem,
  generateScenePlan,
  parsePrompt,
  pickRecordingMimeType,
} from "./studio-core.js";

const $ = (id) => document.getElementById(id);
const els = {
  form: $("studio-form"), prompt: $("prompt"), style: $("style"), size: $("size"),
  seed: $("seed"), randomSeed: $("random-seed"), duration: $("duration"),
  complexity: $("complexity"), complexityValue: $("complexity-value"),
  speed: $("speed"), speedValue: $("speed-value"), animate: $("animate"),
  caption: $("caption"), generate: $("generate"), downloadPng: $("download-png"),
  recordVideo: $("record-video"), saveGallery: $("save-gallery"),
  recordSupport: $("record-support"), canvas: $("canvas"), meta: $("artwork-meta"),
  status: $("status"), error: $("error"), styleHint: $("style-hint"),
  galleryGrid: $("gallery-grid"), galleryEmpty: $("gallery-empty"),
  clearGallery: $("clear-gallery"),
  adapterEnabled: $("adapter-enabled"), adapterEndpoint: $("adapter-endpoint"),
  adapterModel: $("adapter-model"), adapterKey: $("adapter-key"),
  adapterRun: $("adapter-run"), externalResult: $("external-result"),
  externalImage: $("external-image"),
};

const GALLERY_KEY = "custom-media-studio.gallery.v1";
const GALLERY_LIMIT = 12;
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

let plan = null;
let animationFrame = null;
let startTime = performance.now();
let recording = false;

function setStatus(message) {
  els.status.textContent = message;
  els.error.hidden = true;
  els.error.textContent = "";
}

function setError(error) {
  const message = error instanceof Error ? error.message : String(error);
  els.error.textContent = message;
  els.error.hidden = false;
  els.status.textContent = "";
}

function currentInputs() {
  const [width, height] = els.size.value.split("x").map(Number);
  return {
    prompt: els.prompt.value,
    style: els.style.value,
    seed: els.seed.value,
    width,
    height,
    complexity: Number(els.complexity.value),
  };
}

function regenerate({ announce = true } = {}) {
  try {
    plan = generateScenePlan(currentInputs());
  } catch (error) {
    setError(error);
    if (error instanceof StudioError && error.code === "EMPTY_PROMPT") els.prompt.focus();
    if (error instanceof StudioError && error.code === "INVALID_SEED") els.seed.focus();
    return null;
  }
  els.canvas.width = plan.width;
  els.canvas.height = plan.height;
  els.canvas.setAttribute(
    "aria-label",
    `Procedural ${plan.styleLabel} artwork for prompt: ${plan.prompt}. Seed ${plan.seed}.`,
  );
  els.meta.textContent =
    `${plan.styleLabel} - seed ${plan.seed} - ${plan.width} x ${plan.height} - ` +
    `${plan.complexity} elements - procedural canvas, not a model output.`;
  startTime = performance.now();
  restartAnimation();
  if (announce) setStatus(`Generated "${plan.prompt}" with seed ${plan.seed}. Same inputs recreate this piece.`);
  return plan;
}

function shouldAnimate() {
  return els.animate.checked && !reducedMotion.matches;
}

function restartAnimation() {
  if (animationFrame !== null) cancelAnimationFrame(animationFrame);
  animationFrame = null;
  if (!plan) return;
  if (shouldAnimate() || recording) {
    const tick = (now) => {
      draw((now - startTime) / 1000);
      animationFrame = requestAnimationFrame(tick);
    };
    animationFrame = requestAnimationFrame(tick);
  } else {
    draw(0);
    if (reducedMotion.matches && els.animate.checked) {
      setStatus("Reduced motion is on in your system settings, so the preview is a still frame. PNG export still works, and recording will animate only for the clip you start.");
    }
  }
}

function draw(tSeconds) {
  if (!plan) return;
  const ctx = els.canvas.getContext("2d");
  const { width: w, height: h } = plan;
  const speed = Number(els.speed.value);
  const t = tSeconds * speed;

  const bg = ctx.createLinearGradient(0, 0, w, h);
  bg.addColorStop(0, plan.background[0]);
  bg.addColorStop(1, plan.background[1]);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Soft diagonal light sweep, phase locked to the seed through element 0.
  const sweep = ctx.createRadialGradient(w * 0.78, h * 0.16, 10, w * 0.78, h * 0.16, Math.max(w, h) * 0.85);
  sweep.addColorStop(0, hexToRgba(plan.palette[0], 0.28));
  sweep.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = sweep;
  ctx.fillRect(0, 0, w, h);

  for (const el of plan.elements) drawElement(ctx, el, t, w, h);

  const vignette = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.max(w, h) * 0.78);
  vignette.addColorStop(0, "rgba(0,0,0,0)");
  vignette.addColorStop(1, "rgba(0,0,0,0.34)");
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, w, h);

  if (els.caption.checked) drawCaption(ctx, w, h);
}

function drawElement(ctx, el, t, w, h) {
  const colour = plan.palette[el.colorIndex];
  const driftX = Math.sin(t * el.speed + el.phase) * el.drift * w;
  const driftY = Math.cos(t * el.speed * 0.8 + el.phase) * el.drift * h;
  const x = el.x * w + driftX;
  const y = el.y * h + driftY;
  const size = el.size * Math.min(w, h);
  ctx.save();
  ctx.globalAlpha = el.alpha;
  ctx.translate(x, y);
  ctx.rotate(el.rotation + Math.sin(t * el.speed * 0.35 + el.phase) * 0.14);

  switch (el.type) {
    case "orb": {
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, size);
      g.addColorStop(0, hexToRgba(colour, 0.95));
      g.addColorStop(0.55, hexToRgba(colour, 0.38));
      g.addColorStop(1, hexToRgba(colour, 0));
      ctx.fillStyle = g;
      circle(ctx, 0, 0, size);
      break;
    }
    case "ring": {
      ctx.strokeStyle = colour;
      ctx.lineWidth = Math.max(2, size * 0.07);
      ctx.setLineDash([size * 0.55, size * 0.28]);
      ctx.lineDashOffset = -t * 24 * el.speed;
      circleStroke(ctx, 0, 0, size * 0.72);
      break;
    }
    case "wave": {
      ctx.strokeStyle = colour;
      ctx.lineWidth = Math.max(2, size * 0.045);
      ctx.lineCap = "round";
      ctx.beginPath();
      const span = size * 3.4;
      for (let i = 0; i <= 48; i += 1) {
        const px = -span / 2 + (span * i) / 48;
        const py = Math.sin(i / 48 * Math.PI * 4 + t * 2.2 * el.speed + el.phase) * size * 0.24;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.stroke();
      break;
    }
    case "star": {
      const twinkle = 0.55 + 0.45 * Math.sin(t * 2.4 * el.speed + el.phase);
      ctx.globalAlpha = el.alpha * Math.max(0.15, twinkle);
      ctx.fillStyle = colour;
      sparkle(ctx, size * 0.55);
      break;
    }
    case "petal": {
      ctx.fillStyle = colour;
      ctx.beginPath();
      ctx.ellipse(0, -size * 0.34, size * 0.34, size * 0.72, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = el.alpha * 0.55;
      ctx.beginPath();
      ctx.ellipse(size * 0.3, size * 0.1, size * 0.26, size * 0.55, 0.7, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case "bar": {
      ctx.fillStyle = colour;
      roundRect(ctx, -size * 0.9, -size * 0.18, size * 1.8, size * 0.36, size * 0.16);
      ctx.fill();
      break;
    }
    case "triangle": {
      ctx.fillStyle = colour;
      ctx.beginPath();
      ctx.moveTo(0, -size * 0.8);
      ctx.lineTo(size * 0.85, size * 0.65);
      ctx.lineTo(-size * 0.85, size * 0.65);
      ctx.closePath();
      ctx.fill();
      break;
    }
    default: { // dot
      ctx.fillStyle = colour;
      circle(ctx, 0, 0, Math.max(2, size * 0.16));
    }
  }
  ctx.restore();
}

function circle(ctx, x, y, r) { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); }
function circleStroke(ctx, x, y, r) { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke(); }
function sparkle(ctx, r) {
  ctx.beginPath();
  for (let i = 0; i < 8; i += 1) {
    const angle = (i / 8) * Math.PI * 2;
    const radius = i % 2 === 0 ? r : r * 0.22;
    const px = Math.cos(angle) * radius;
    const py = Math.sin(angle) * radius;
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
}
function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function hexToRgba(hex, alpha) {
  const value = hex.replace("#", "");
  const r = parseInt(value.slice(0, 2), 16);
  const g = parseInt(value.slice(2, 4), 16);
  const b = parseInt(value.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}
function drawCaption(ctx, w, h) {
  const fontSize = Math.max(20, Math.round(Math.min(w, h) * 0.038));
  ctx.save();
  ctx.font = `700 ${fontSize}px Inter, system-ui, sans-serif`;
  ctx.textAlign = "center";
  const text = plan.prompt.length > 72 ? `${plan.prompt.slice(0, 69)}...` : plan.prompt;
  const boxW = Math.min(w * 0.88, ctx.measureText(text).width + fontSize * 1.6);
  const boxH = fontSize * 1.9;
  ctx.fillStyle = "rgba(4,8,14,0.62)";
  roundRect(ctx, (w - boxW) / 2, h - boxH - fontSize, boxW, boxH, fontSize * 0.5);
  ctx.fill();
  ctx.fillStyle = "#ffffff";
  ctx.textBaseline = "middle";
  ctx.fillText(text, w / 2, h - fontSize - boxH / 2 + 1);
  ctx.restore();
}

function ensurePlan() {
  if (!plan) return regenerate();
  // Rebuild if controls changed since the last generation, so exports
  // always match what the controls say.
  try {
    const inputs = currentInputs();
    const fresh = generateScenePlan(inputs);
    if (JSON.stringify(fresh) !== JSON.stringify(plan)) {
      plan = fresh;
      els.canvas.width = plan.width;
      els.canvas.height = plan.height;
      els.meta.textContent =
        `${plan.styleLabel} - seed ${plan.seed} - ${plan.width} x ${plan.height} - ` +
        `${plan.complexity} elements - procedural canvas, not a model output.`;
      startTime = performance.now();
      restartAnimation();
    }
    return plan;
  } catch (error) {
    setError(error);
    return null;
  }
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function exportPng() {
  if (!ensurePlan()) return;
  draw(performance.now() / 1000 - startTime / 1000);
  try {
    els.canvas.toBlob((blob) => {
      if (!blob) {
        setError(new Error("PNG export failed: the browser returned no image data. Try a smaller canvas size."));
        return;
      }
      downloadBlob(blob, `${fileStem(plan)}.png`);
      setStatus(`PNG downloaded: ${fileStem(plan)}.png (${Math.round(blob.size / 1024)} KB).`);
    }, "image/png");
  } catch (error) {
    setError(new Error(`PNG export failed: ${error.message}`));
  }
}

function recordingMimeType() {
  if (typeof MediaRecorder === "undefined") return null;
  return pickRecordingMimeType((type) => MediaRecorder.isTypeSupported(type));
}

function updateRecordSupport() {
  const mime = recordingMimeType();
  const hasCapture = typeof els.canvas.captureStream === "function";
  if (!hasCapture || !mime) {
    els.recordSupport.textContent =
      "Video recording is not supported in this browser (canvas capture or MediaRecorder is missing). PNG download and the animated preview still work. Recent Chrome, Edge and Firefox support WebM recording.";
    els.recordVideo.disabled = true;
  } else {
    const ext = mime.includes("mp4") ? "MP4" : "WebM";
    els.recordSupport.textContent = `Video export records the animated canvas as ${ext} (${mime}) using MediaRecorder.`;
    els.recordVideo.disabled = false;
  }
}

async function recordVideo() {
  if (recording) return;
  if (!ensurePlan()) return;
  const mime = recordingMimeType();
  if (typeof els.canvas.captureStream !== "function" || !mime) {
    setError(new Error("Video recording is not supported in this browser. Use PNG download, or open this page in a recent Chrome, Edge or Firefox for WebM recording."));
    return;
  }
  const seconds = Number(els.duration.value);
  recording = true;
  els.recordVideo.disabled = true;
  els.generate.disabled = true;
  const wasAnimating = els.animate.checked;
  els.animate.checked = true;
  startTime = performance.now();
  restartAnimation();

  const chunks = [];
  let recorder;
  try {
    const stream = els.canvas.captureStream(30);
    recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 8_000_000 });
  } catch (error) {
    recording = false;
    els.animate.checked = wasAnimating;
    els.recordVideo.disabled = false;
    els.generate.disabled = false;
    restartAnimation();
    setError(new Error(`Could not start recording: ${error.message}`));
    return;
  }

  const finished = new Promise((resolve, reject) => {
    recorder.ondataavailable = (event) => { if (event.data.size > 0) chunks.push(event.data); };
    recorder.onstop = resolve;
    recorder.onerror = (event) => reject(event.error || new Error("MediaRecorder reported an error."));
  });

  try {
    recorder.start(250);
    for (let remaining = seconds; remaining > 0; remaining -= 1) {
      setStatus(`Recording ${seconds} second clip... ${remaining} second${remaining === 1 ? "" : "s"} left. Keep this tab visible.`);
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
    recorder.stop();
    await finished;
    if (chunks.length === 0) throw new Error("Recording produced no data. Keep the tab visible and try again.");
    const blob = new Blob(chunks, { type: mime.split(";")[0] });
    const ext = mime.includes("mp4") ? "mp4" : "webm";
    downloadBlob(blob, `${fileStem(plan)}.${ext}`);
    setStatus(`Video downloaded: ${fileStem(plan)}.${ext} (${(blob.size / 1024 / 1024).toFixed(2)} MB, ${seconds} seconds).`);
  } catch (error) {
    setError(new Error(`Video export failed: ${error.message}`));
  } finally {
    recording = false;
    els.animate.checked = wasAnimating;
    els.recordVideo.disabled = false;
    els.generate.disabled = false;
    restartAnimation();
  }
}

// Gallery, stored locally only.
function readGallery() {
  try {
    const raw = localStorage.getItem(GALLERY_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}
function writeGallery(items) {
  localStorage.setItem(GALLERY_KEY, JSON.stringify(items.slice(0, GALLERY_LIMIT)));
}
function thumbnail() {
  const scale = 320 / Math.max(plan.width, plan.height);
  const thumb = document.createElement("canvas");
  thumb.width = Math.max(1, Math.round(plan.width * scale));
  thumb.height = Math.max(1, Math.round(plan.height * scale));
  thumb.getContext("2d").drawImage(els.canvas, 0, 0, thumb.width, thumb.height);
  return thumb.toDataURL("image/jpeg", 0.72);
}
function saveToGallery() {
  if (!ensurePlan()) return;
  draw(performance.now() / 1000 - startTime / 1000);
  const item = {
    id: `${Date.now()}-${plan.seed}`,
    prompt: plan.prompt, style: plan.style, seed: plan.seed,
    width: plan.width, height: plan.height, complexity: plan.complexity,
    createdAt: new Date().toISOString(), thumb: thumbnail(),
  };
  try {
    writeGallery([item, ...readGallery()]);
  } catch (error) {
    setError(new Error(`Could not save to gallery: browser storage is full or blocked (${error.message}). Clear the gallery and try again.`));
    return;
  }
  renderGallery();
  setStatus("Saved to gallery history in this browser.");
}
function renderGallery() {
  const items = readGallery();
  els.galleryGrid.replaceChildren();
  els.galleryEmpty.hidden = items.length > 0;
  for (const item of items) {
    const li = document.createElement("li");
    const img = document.createElement("img");
    img.src = item.thumb;
    img.alt = `Saved procedural artwork: ${item.prompt}`;
    img.loading = "lazy";
    const body = document.createElement("div");
    body.className = "card-body";
    const title = document.createElement("p");
    title.className = "card-title";
    title.textContent = item.prompt;
    const meta = document.createElement("p");
    meta.className = "card-meta";
    meta.textContent = `${STYLES[item.style]?.label || item.style} - seed ${item.seed} - ${item.width} x ${item.height}`;
    const actions = document.createElement("div");
    actions.className = "card-actions";
    const restore = document.createElement("button");
    restore.type = "button";
    restore.className = "button";
    restore.textContent = "Restore";
    restore.addEventListener("click", () => {
      els.prompt.value = item.prompt;
      els.style.value = item.style;
      els.seed.value = String(item.seed);
      els.size.value = `${item.width}x${item.height}`;
      els.complexity.value = String(item.complexity);
      syncRangeLabels();
      regenerate();
      els.canvas.scrollIntoView({ behavior: reducedMotion.matches ? "auto" : "smooth", block: "center" });
    });
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "button ghost";
    remove.textContent = "Delete";
    remove.addEventListener("click", () => {
      try { writeGallery(readGallery().filter((entry) => entry.id !== item.id)); } catch { /* storage blocked */ }
      renderGallery();
      setStatus("Removed that piece from the gallery.");
    });
    actions.append(restore, remove);
    body.append(title, meta, actions);
    li.append(img, body);
    els.galleryGrid.append(li);
  }
}

// Optional external adapter. Off by default, never simulated.
async function runAdapter() {
  let request;
  try {
    parsePrompt(els.prompt.value);
    request = buildAdapterRequest({
      enabled: els.adapterEnabled.checked,
      endpoint: els.adapterEndpoint.value,
      apiKey: els.adapterKey.value,
      model: els.adapterModel.value,
    }, els.prompt.value);
  } catch (error) {
    setError(error);
    return;
  }
  if (!request) {
    setError(new Error("External adapter is off, so nothing was sent. Switch it on and add your endpoint, model and key, or use the built-in procedural renderer."));
    return;
  }
  els.adapterRun.disabled = true;
  setStatus("Sending prompt to your configured external endpoint...");
  try {
    const response = await fetch(request.url, request.init);
    const text = await response.text();
    let data = null;
    try { data = JSON.parse(text); } catch { /* handled below */ }
    if (!response.ok) {
      throw new Error(`Endpoint returned HTTP ${response.status}. ${data?.error?.message || text.slice(0, 200) || "No error detail returned."}`);
    }
    const imageUrl = data?.imageUrl || data?.data?.[0]?.url;
    const b64 = data?.b64_json || data?.data?.[0]?.b64_json;
    if (imageUrl) {
      els.externalImage.src = imageUrl;
    } else if (b64) {
      els.externalImage.src = `data:image/png;base64,${b64}`;
    } else {
      throw new Error("Endpoint responded, but with no imageUrl or b64_json field this studio understands. Check your provider response shape.");
    }
    els.externalResult.hidden = false;
    setStatus("External endpoint returned an image. It is shown below the canvas and labelled as external.");
  } catch (error) {
    setError(new Error(`External adapter request failed: ${error.message}`));
  } finally {
    els.adapterRun.disabled = false;
  }
}

function syncRangeLabels() {
  els.complexityValue.textContent = `${els.complexity.value} elements`;
  els.speedValue.textContent = `${Number(els.speed.value).toFixed(1)}x`;
}

function updateStyleHint() {
  try {
    const parsed = parsePrompt(els.prompt.value);
    if (parsed.paletteHint && parsed.paletteHint !== els.style.value) {
      els.styleHint.hidden = false;
      els.styleHint.textContent = `Your prompt hints at the ${STYLES[parsed.paletteHint].label} style. Change the style menu if you want it - nothing changes automatically.`;
      return;
    }
  } catch { /* empty prompt while typing */ }
  els.styleHint.hidden = true;
}

els.form.addEventListener("submit", (event) => { event.preventDefault(); regenerate(); });
els.prompt.addEventListener("input", updateStyleHint);
els.randomSeed.addEventListener("click", () => {
  els.seed.value = String(Math.floor(Math.random() * 1_000_000_000));
  regenerate();
});
els.complexity.addEventListener("input", syncRangeLabels);
els.speed.addEventListener("input", syncRangeLabels);
els.animate.addEventListener("change", restartAnimation);
els.caption.addEventListener("change", () => { if (!shouldAnimate()) draw(0); });
els.downloadPng.addEventListener("click", exportPng);
els.recordVideo.addEventListener("click", recordVideo);
els.saveGallery.addEventListener("click", saveToGallery);
els.clearGallery.addEventListener("click", () => {
  try { localStorage.removeItem(GALLERY_KEY); } catch { /* storage blocked */ }
  renderGallery();
  setStatus("Gallery cleared from this browser.");
});
els.adapterRun.addEventListener("click", runAdapter);
reducedMotion.addEventListener?.("change", restartAnimation);

syncRangeLabels();
updateStyleHint();
updateRecordSupport();
renderGallery();
regenerate({ announce: false });
setStatus("Ready. The starter piece is procedural canvas artwork from the prompt, style and seed on the left.");
