// Pure, deterministic core for Custom Media Studio.
// Everything here runs identically in the browser and in Node tests.
// The artwork produced from these plans is procedural canvas drawing.
// It is not output from a machine learning model.

export class StudioError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "StudioError";
    this.code = code;
  }
}

export const MAX_PROMPT_LENGTH = 500;
export const MAX_SEED = 999999999;

export const STYLES = Object.freeze({
  aurora: {
    label: "Aurora drift",
    background: ["#07131f", "#123a4a"],
    palette: ["#7ef0c9", "#4cc9f0", "#b388ff", "#f6e8ff", "#ffd166"],
    shapes: ["orb", "wave", "star", "ring", "dot"],
  },
  cosmic: {
    label: "Cosmic field",
    background: ["#050510", "#1b1035"],
    palette: ["#ffffff", "#ffd166", "#ef476f", "#7b8cff", "#06d6a0"],
    shapes: ["star", "orb", "ring", "dot", "wave"],
  },
  botanical: {
    label: "Botanical bloom",
    background: ["#10231a", "#2d4a32"],
    palette: ["#f4a7b9", "#ffd6a5", "#caffbf", "#9bf6ff", "#fff3b0"],
    shapes: ["petal", "orb", "dot", "ring", "wave"],
  },
  bauhaus: {
    label: "Bauhaus blocks",
    background: ["#f4ead8", "#e8dcc3"],
    palette: ["#d64541", "#1d3557", "#f4b942", "#2a9d8f", "#222222"],
    shapes: ["bar", "ring", "triangle", "dot", "orb"],
  },
  ocean: {
    label: "Ocean swell",
    background: ["#04293e", "#0b5d75"],
    palette: ["#caf0f8", "#48cae4", "#00b4d8", "#ffd166", "#ffffff"],
    shapes: ["wave", "orb", "dot", "ring", "star"],
  },
  sunset: {
    label: "Sunset gradient",
    background: ["#2b1055", "#7597de"],
    palette: ["#ff9a8b", "#ff6a88", "#ff99ac", "#ffd166", "#fff1d6"],
    shapes: ["orb", "wave", "petal", "dot", "ring"],
  },
});

const PALETTE_HINTS = [
  ["sunset", "sunset"], ["dusk", "sunset"], ["ocean", "ocean"], ["sea", "ocean"],
  ["wave", "ocean"], ["forest", "botanical"], ["garden", "botanical"],
  ["flower", "botanical"], ["bloom", "botanical"], ["space", "cosmic"],
  ["galaxy", "cosmic"], ["star", "cosmic"], ["aurora", "aurora"],
  ["northern", "aurora"], ["geometric", "bauhaus"], ["bauhaus", "bauhaus"],
];

const SHAPE_HINTS = [
  ["circle", "orb"], ["orb", "orb"], ["ring", "ring"], ["wave", "wave"],
  ["star", "star"], ["petal", "petal"], ["flower", "petal"],
  ["mountain", "triangle"], ["triangle", "triangle"], ["block", "bar"],
  ["grid", "bar"], ["dot", "dot"],
];

const STOP_WORDS = new Set([
  "a", "an", "the", "of", "with", "and", "in", "on", "over", "under",
  "to", "for", "at", "by", "into", "from", "please", "make", "create",
]);

/** FNV-1a 32-bit hash. Stable across runs and platforms. */
export function hashString(text) {
  let hash = 0x811c9dc5;
  const value = String(text);
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

/** Small deterministic PRNG (mulberry32). Same seed, same sequence. */
export function createRng(seed) {
  let state = (Number(seed) >>> 0) || 1;
  return function next() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function parsePrompt(prompt) {
  if (typeof prompt !== "string" || prompt.trim() === "") {
    throw new StudioError("EMPTY_PROMPT", "Enter a prompt first. A few words about mood, colour or shapes is enough.");
  }
  const text = prompt.trim().replace(/\s+/g, " ");
  if (text.length > MAX_PROMPT_LENGTH) {
    throw new StudioError("PROMPT_TOO_LONG", `Prompt is ${text.length} characters. Keep it under ${MAX_PROMPT_LENGTH}.`);
  }
  const tokens = text.toLowerCase().match(/[a-z0-9']+/g) || [];
  if (tokens.length === 0) {
    throw new StudioError("EMPTY_PROMPT", "The prompt needs at least one word or number.");
  }
  const keywords = tokens.filter((token) => !STOP_WORDS.has(token));
  // Match hints on a light singular form too, so "waves" and "stars"
  // steer the piece the same way "wave" and "star" do.
  const singular = tokens.map((token) => (token.length > 3 && token.endsWith("s") ? token.slice(0, -1) : token));
  const matches = (word) => tokens.includes(word) || singular.includes(word);
  const paletteHint = PALETTE_HINTS.find(([word]) => matches(word))?.[1] ?? null;
  const shapeHint = SHAPE_HINTS.find(([word]) => matches(word))?.[1] ?? null;
  let energy = 1;
  if (tokens.some((t) => ["calm", "slow", "gentle", "quiet", "soft"].includes(t))) energy = 0.55;
  if (tokens.some((t) => ["energetic", "fast", "bold", "electric", "wild"].includes(t))) energy = 1.45;
  return { text, tokens, keywords, paletteHint, shapeHint, energy };
}

export function parseSeed(input, promptText = "") {
  if (input === null || input === undefined || String(input).trim() === "") {
    // Derived seed: the same prompt always reproduces the same artwork.
    return hashString(promptText || "custom-media-studio") % (MAX_SEED + 1);
  }
  const raw = String(input).trim();
  if (!/^\d+$/.test(raw)) {
    throw new StudioError("INVALID_SEED", `Seed "${raw}" is not valid. Use a whole number from 0 to ${MAX_SEED}, or leave it blank.`);
  }
  const seed = Number(raw);
  if (!Number.isSafeInteger(seed) || seed < 0 || seed > MAX_SEED) {
    throw new StudioError("INVALID_SEED", `Seed must be a whole number from 0 to ${MAX_SEED}.`);
  }
  return seed;
}

export function validateStyle(style) {
  if (!Object.prototype.hasOwnProperty.call(STYLES, style)) {
    throw new StudioError("INVALID_STYLE", `Unknown style "${style}". Choose one of: ${Object.keys(STYLES).join(", ")}.`);
  }
  return style;
}

export function validateDimensions(width, height) {
  const w = Number(width);
  const h = Number(height);
  if (!Number.isInteger(w) || !Number.isInteger(h) || w < 256 || h < 256 || w > 2048 || h > 2048) {
    throw new StudioError("INVALID_SIZE", "Canvas size must be whole numbers between 256 and 2048 pixels on each side.");
  }
  const ratio = Math.max(w, h) / Math.min(w, h);
  if (ratio > 3) {
    throw new StudioError("INVALID_SIZE", "Canvas aspect ratio must be 3 to 1 or narrower so exports stay usable.");
  }
  return { width: w, height: h };
}

export function validateComplexity(value) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 20 || n > 240) {
    throw new StudioError("INVALID_COMPLEXITY", "Complexity must be a whole number from 20 to 240 elements.");
  }
  return n;
}

/**
 * Palette for a style. The seed rotates which accent leads, so the same
 * style can still vary, while the same seed always gives the same palette.
 */
export function paletteFor(style, seed) {
  validateStyle(style);
  const base = STYLES[style].palette;
  const offset = Math.abs(Number(seed) || 0) % base.length;
  return base.map((_, i) => base[(i + offset) % base.length]);
}

/**
 * Build a deterministic scene plan: a list of normalised elements the
 * canvas renderer draws and animates. Pure data, so it is unit testable
 * without a browser.
 */
export function generateScenePlan({ prompt, style = "aurora", seed, width = 1024, height = 1024, complexity = 90 } = {}) {
  const parsed = parsePrompt(prompt);
  const chosenStyle = validateStyle(style);
  const dims = validateDimensions(width, height);
  const count = validateComplexity(complexity);
  const resolvedSeed = parseSeed(seed, parsed.text);
  const rng = createRng((resolvedSeed ^ hashString(`${parsed.text}|${chosenStyle}`)) >>> 0);
  const palette = paletteFor(chosenStyle, resolvedSeed);
  const styleDef = STYLES[chosenStyle];
  const shapes = parsed.shapeHint
    ? [parsed.shapeHint, ...styleDef.shapes]
    : styleDef.shapes;

  const elements = [];
  for (let i = 0; i < count; i += 1) {
    // Earlier elements are larger background forms, later ones are detail.
    const depth = i / count;
    elements.push({
      type: shapes[Math.floor(rng() * shapes.length)],
      x: round4(rng()),
      y: round4(rng()),
      size: round4(0.02 + rng() * (0.34 - depth * 0.24)),
      colorIndex: Math.floor(rng() * palette.length),
      alpha: round4(0.16 + rng() * 0.72),
      rotation: round4(rng() * Math.PI * 2),
      speed: round4((0.15 + rng() * 0.85) * parsed.energy),
      phase: round4(rng() * Math.PI * 2),
      drift: round4(0.004 + rng() * 0.03),
    });
  }

  return {
    prompt: parsed.text,
    keywords: parsed.keywords,
    style: chosenStyle,
    styleLabel: styleDef.label,
    seed: resolvedSeed,
    width: dims.width,
    height: dims.height,
    complexity: count,
    energy: parsed.energy,
    background: [...styleDef.background],
    palette,
    elements,
    renderer: "procedural-canvas",
  };
}

function round4(n) {
  return Math.round(n * 10000) / 10000;
}

/**
 * Optional external image API adapter. Off by default. It is never
 * simulated: when disabled it returns a disabled result, and when
 * enabled without an operator-supplied endpoint and key it throws.
 * The key is used only for the request the operator starts and is
 * never stored by this module.
 */
export function validateAdapterConfig(config = {}) {
  if (!config.enabled) return { enabled: false };
  const endpoint = String(config.endpoint || "").trim();
  const apiKey = String(config.apiKey || "").trim();
  const model = String(config.model || "").trim();
  if (!endpoint) {
    throw new StudioError("ADAPTER_NO_ENDPOINT", "External adapter is on but no endpoint URL was given. Add one or switch the adapter off.");
  }
  let url;
  try {
    url = new URL(endpoint);
  } catch {
    throw new StudioError("ADAPTER_BAD_ENDPOINT", "External adapter endpoint is not a valid URL.");
  }
  const isLocal = ["localhost", "127.0.0.1"].includes(url.hostname);
  if (url.protocol !== "https:" && !(isLocal && url.protocol === "http:")) {
    throw new StudioError("ADAPTER_BAD_ENDPOINT", "External adapter endpoint must use https, or http on localhost for local development.");
  }
  if (apiKey.length < 8) {
    throw new StudioError("ADAPTER_NO_KEY", "External adapter needs your own API key (at least 8 characters). Nothing is sent without it.");
  }
  if (!model) {
    throw new StudioError("ADAPTER_NO_MODEL", "External adapter needs a model name exactly as your provider documents it.");
  }
  return { enabled: true, endpoint: url.toString(), apiKey, model };
}

export function buildAdapterRequest(config, prompt) {
  const parsed = parsePrompt(prompt);
  const validated = validateAdapterConfig(config);
  if (!validated.enabled) return null;
  return {
    url: validated.endpoint,
    init: {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${validated.apiKey}`,
      },
      body: JSON.stringify({ model: validated.model, prompt: parsed.text }),
    },
  };
}

/** Pick the first recording MIME type the browser actually supports. */
export function pickRecordingMimeType(isSupported) {
  const candidates = [
    "video/webm;codecs=vp9",
    "video/webm;codecs=vp8",
    "video/webm",
    "video/mp4",
  ];
  if (typeof isSupported !== "function") return null;
  return candidates.find((type) => {
    try { return Boolean(isSupported(type)); } catch { return false; }
  }) ?? null;
}

export function fileStem(plan) {
  const slug = plan.prompt.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "artwork";
  return `${slug}-${plan.style}-${plan.seed}`;
}
