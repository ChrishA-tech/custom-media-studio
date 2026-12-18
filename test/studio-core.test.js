import assert from "node:assert/strict";
import test from "node:test";

import {
  StudioError,
  buildAdapterRequest,
  createRng,
  fileStem,
  generateScenePlan,
  hashString,
  paletteFor,
  parsePrompt,
  parseSeed,
  pickRecordingMimeType,
  validateAdapterConfig,
  validateDimensions,
} from "../src/studio-core.js";

// Tiny fixtures only. These strings exist to exercise parsing, they are
// not presented as project data anywhere.
const PROMPT = "calm aurora waves over a quiet ocean";

test("hash and rng are deterministic", () => {
  assert.equal(hashString(PROMPT), hashString(PROMPT));
  assert.notEqual(hashString(PROMPT), hashString(`${PROMPT}!`));
  const a = createRng(42);
  const b = createRng(42);
  assert.deepEqual([a(), a(), a()], [b(), b(), b()]);
});

test("parsePrompt extracts keywords, hints and energy", () => {
  const parsed = parsePrompt(`  ${PROMPT}  `);
  assert.equal(parsed.text, PROMPT);
  assert.equal(parsed.paletteHint, "ocean");
  assert.equal(parsed.shapeHint, "wave");
  assert.equal(parsed.energy, 0.55);
  assert.ok(!parsed.keywords.includes("over"));
  assert.equal(parsePrompt("bold electric stars").energy, 1.45);
  assert.equal(parsePrompt("soft petals").shapeHint, "petal");
});

test("parsePrompt rejects empty and overlong prompts", () => {
  for (const bad of ["", "   ", null, 42, "!!!"]) {
    assert.throws(() => parsePrompt(bad), (e) => e instanceof StudioError && e.code === "EMPTY_PROMPT");
  }
  assert.throws(() => parsePrompt("x".repeat(501)), (e) => e.code === "PROMPT_TOO_LONG");
});

test("parseSeed derives from prompt when blank and validates input", () => {
  assert.equal(parseSeed("", PROMPT), parseSeed(null, PROMPT));
  assert.equal(parseSeed(" 12345 ", PROMPT), 12345);
  assert.equal(parseSeed("0"), 0);
  assert.equal(parseSeed("999999999"), 999999999);
  for (const bad of ["-1", "1.5", "abc", "1000000000", "12a"]) {
    assert.throws(() => parseSeed(bad), (e) => e.code === "INVALID_SEED", bad);
  }
});

test("validateDimensions enforces bounds and aspect ratio", () => {
  assert.deepEqual(validateDimensions(1280, 720), { width: 1280, height: 720 });
  for (const [w, h] of [[100, 100], [3000, 3000], [2048, 256], [1024.5, 1024]]) {
    assert.throws(() => validateDimensions(w, h), (e) => e.code === "INVALID_SIZE", `${w}x${h}`);
  }
});

test("palette is deterministic per style and seed", () => {
  assert.deepEqual(paletteFor("aurora", 7), paletteFor("aurora", 7));
  assert.deepEqual([...paletteFor("aurora", 7)].sort(), [...paletteFor("aurora", 8)].sort());
  assert.throws(() => paletteFor("nope", 1), (e) => e.code === "INVALID_STYLE");
});

test("scene plan is fully deterministic and labelled procedural", () => {
  const input = { prompt: PROMPT, style: "aurora", seed: "20261218", width: 1280, height: 720, complexity: 60 };
  const first = generateScenePlan(input);
  const second = generateScenePlan(input);
  assert.deepEqual(first, second);
  assert.equal(first.renderer, "procedural-canvas");
  assert.equal(first.elements.length, 60);
  for (const el of first.elements) {
    assert.ok(el.x >= 0 && el.x <= 1 && el.y >= 0 && el.y <= 1);
    assert.ok(el.colorIndex >= 0 && el.colorIndex < first.palette.length);
    assert.ok(el.alpha > 0 && el.alpha <= 1);
  }
  const otherSeed = generateScenePlan({ ...input, seed: "20261219" });
  assert.notDeepEqual(first.elements, otherSeed.elements);
});

test("scene plan rejects invalid style, size, seed and complexity", () => {
  assert.throws(() => generateScenePlan({ prompt: PROMPT, style: "nope" }), (e) => e.code === "INVALID_STYLE");
  assert.throws(() => generateScenePlan({ prompt: PROMPT, width: 10, height: 10 }), (e) => e.code === "INVALID_SIZE");
  assert.throws(() => generateScenePlan({ prompt: PROMPT, seed: "-3" }), (e) => e.code === "INVALID_SEED");
  assert.throws(() => generateScenePlan({ prompt: PROMPT, complexity: 500 }), (e) => e.code === "INVALID_COMPLEXITY");
  assert.throws(() => generateScenePlan({ prompt: "" }), (e) => e.code === "EMPTY_PROMPT");
});

test("external adapter is off by default and never faked", () => {
  assert.deepEqual(validateAdapterConfig({}), { enabled: false });
  assert.equal(buildAdapterRequest({ enabled: false }, PROMPT), null);
  assert.throws(
    () => validateAdapterConfig({ enabled: true, endpoint: "", apiKey: "longenoughkey", model: "m" }),
    (e) => e.code === "ADAPTER_NO_ENDPOINT",
  );
  assert.throws(
    () => validateAdapterConfig({ enabled: true, endpoint: "https://example.com/v1", apiKey: "", model: "m" }),
    (e) => e.code === "ADAPTER_NO_KEY",
  );
  assert.throws(
    () => validateAdapterConfig({ enabled: true, endpoint: "http://example.com/v1", apiKey: "longenoughkey", model: "m" }),
    (e) => e.code === "ADAPTER_BAD_ENDPOINT",
  );
  assert.throws(
    () => validateAdapterConfig({ enabled: true, endpoint: "https://example.com/v1", apiKey: "longenoughkey", model: "" }),
    (e) => e.code === "ADAPTER_NO_MODEL",
  );
});

test("adapter request carries operator key and model only when enabled", () => {
  const request = buildAdapterRequest(
    { enabled: true, endpoint: "https://example.com/v1/images", apiKey: "operator-key-123", model: "example-model" },
    PROMPT,
  );
  assert.equal(request.url, "https://example.com/v1/images");
  assert.equal(request.init.method, "POST");
  assert.equal(request.init.headers.Authorization, "Bearer operator-key-123");
  assert.deepEqual(JSON.parse(request.init.body), { model: "example-model", prompt: PROMPT });
});

test("recording mime picker respects browser support", () => {
  assert.equal(pickRecordingMimeType(() => false), null);
  assert.equal(pickRecordingMimeType(null), null);
  assert.equal(pickRecordingMimeType((t) => t === "video/webm"), "video/webm");
  assert.equal(pickRecordingMimeType(() => true), "video/webm;codecs=vp9");
  assert.equal(pickRecordingMimeType(() => { throw new Error("no"); }), null);
});

test("file stem is a safe slug with style and seed", () => {
  const plan = generateScenePlan({ prompt: "Sunset over the Bay!!", style: "sunset", seed: "9" });
  assert.equal(fileStem(plan), "sunset-over-the-bay-sunset-9");
});
