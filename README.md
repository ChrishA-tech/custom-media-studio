# Custom Media Studio

A prompt-to-media studio in the browser. A prompt, a style and a seed drive a
deterministic procedural canvas renderer that produces artwork you can download
as a PNG, record as an animated video, and save to a local gallery history.

Truthful labelling, up front: the built-in renderer is procedural drawing code
(seeded random shapes, gradients and motion on a canvas). It is not a machine
learning model and its output is never described as model output. An optional
external image API adapter exists for operators who have their own endpoint and
key. It is off by default, it is never simulated, and nothing is sent while it
is off.

## Features

- Prompt controls: mood words (calm, gentle, bold, electric) set motion energy,
  shape words (waves, stars, petals, rings, blocks, mountains) bias the forms,
  and scene words (ocean, sunset, galaxy, garden) can suggest a style. The
  suggestion is shown, never applied silently.
- Six styles: Aurora drift, Cosmic field, Botanical bloom, Bauhaus blocks,
  Ocean swell and Sunset gradient, each with its own palette and shape mix.
- Seed control: leave it blank and the seed is derived from the prompt, so the
  same prompt recreates the same piece. Type a seed (0 to 999999999) or roll a
  random one to explore variations of the same prompt and style.
- Canvas sizes: square, landscape, portrait, social square and wide presets.
  Complexity (20 to 240 elements) and motion speed sliders, an animate toggle,
  and an optional prompt caption drawn onto the artwork.
- PNG download at full canvas resolution.
- Animated video export: the canvas is captured with `canvas.captureStream`
  and recorded with the browser `MediaRecorder` API for 3, 5 or 8 seconds.
  WebM (VP9, then VP8, then plain WebM) is preferred, with MP4 as a fallback
  where that is what the browser supports. Where neither capture nor
  MediaRecorder exists, the record button is disabled with an explanation and
  PNG export still works.
- Gallery history: up to 12 saved pieces in browser local storage, newest
  first, with thumbnails, restore (prompt, style, seed, size and complexity
  back into the controls), per-item delete and clear-all. Storage-full and
  blocked-storage failures are reported, not swallowed.
- Optional external adapter: enable it, give an https endpoint (http is
  accepted only on localhost), a model name and your own API key, and the
  studio POSTs `{ "model": ..., "prompt": ... }` with a bearer header. It
  understands a JSON response with an `imageUrl` string or `b64_json` base64
  PNG data (including the nested `data[0]` shape some providers return). Any
  other shape, HTTP error or network failure is reported as an error. The key
  is held in tab memory only and is never written to local storage. A
  server-side proxy is still the safer way to hold a real key.
- Accessible and responsive: labelled controls, visible focus, live status
  announcements, alert role for errors, skip link, single-column layout on
  small screens, and `prefers-reduced-motion` support (still preview frame,
  no smooth scrolling, no hover movement). Recording animates only for the
  clip the user explicitly starts.

## How it works

`src/studio-core.js` is a pure, dependency-free module shared by the browser
and the Node test suite:

- `parsePrompt` validates and tokenises the prompt, extracts keywords, palette
  and shape hints (including simple plurals, so "waves" matches "wave") and a
  motion energy value.
- `parseSeed`, `validateDimensions`, `validateStyle` and `validateComplexity`
  reject bad input with typed `StudioError` codes the UI can act on.
- `generateScenePlan` builds a deterministic scene plan: a seeded PRNG
  (mulberry32 over an FNV-1a hash of prompt, style and seed) produces a list
  of normalised elements with type, position, size, colour index, alpha,
  rotation, speed, phase and drift. Same inputs, identical plan, on any
  machine.
- `paletteFor` rotates the style palette by seed, so variations stay in the
  same colour family.
- `validateAdapterConfig` and `buildAdapterRequest` implement the off-by-
  default adapter contract.
- `pickRecordingMimeType` chooses the first recording format the browser
  actually reports as supported.

`src/app.js` renders the plan on canvas (gradient background, light sweep,
orbs, rings, waves, stars, petals, bars, triangles and dots, then a vignette
and optional caption), animates it with `requestAnimationFrame`, and wires up
PNG export, MediaRecorder video export, the gallery and the adapter.
`scripts/serve.mjs` is a small static file server with a path-traversal guard
for local use. There are no runtime dependencies and no build step.

## Run it

```bash
npm start
# Custom Media Studio at http://localhost:4173/
```

Or serve the folder with any static host. Opening `index.html` from disk also
works in most browsers, but a local server is the reliable route for module
scripts.

## Test it

```bash
npm test
```

Node 20 or newer. The suite uses `node:test` with tiny fixtures to cover
hashing and PRNG determinism, prompt parsing, seed parsing, size validation,
palette determinism, full scene-plan determinism, invalid-input handling, the
adapter off-by-default contract, recording MIME selection and file naming.

## Error handling

| Situation | Behaviour |
| --- | --- |
| Empty or symbol-only prompt | `EMPTY_PROMPT` error, focus returns to the prompt box |
| Prompt over 500 characters | `PROMPT_TOO_LONG` error with the actual length |
| Seed negative, decimal, non-numeric or over 999999999 | `INVALID_SEED` error naming the bad value |
| Canvas side outside 256 to 2048, or aspect ratio over 3 to 1 | `INVALID_SIZE` error |
| Unknown style or complexity outside 20 to 240 | `INVALID_STYLE` / `INVALID_COMPLEXITY` error |
| MediaRecorder or canvas capture unsupported | Record button disabled with an explanation; PNG still works |
| Recording produces no data or errors mid-clip | Error message, controls restored, nothing downloaded |
| PNG encoder returns no blob | Error message suggesting a smaller canvas |
| Gallery storage full or blocked | Error message suggesting clearing the gallery |
| Adapter enabled without endpoint, key or model | Typed error, nothing sent |
| Adapter endpoint not https (and not localhost) | Typed error, nothing sent |
| Adapter HTTP, network or response-shape failure | Error with status or detail, no placeholder image |

## Error analysis from a real run

Verified locally on Node v24.22.1 before publishing:

- First test run: 11 passed, 1 failed. The failing case was prompt parsing:
  "calm aurora waves over a quiet ocean" produced no shape hint, because hint
  matching looked for the exact token "wave" and the prompt said "waves".
  Fixed by matching hints against a light singular form as well. After the
  fix: 12 tests, 12 passed, 0 failed.
- Error-path probe against the core module returned exactly:
  `EMPTY_PROMPT` for a blank prompt, `INVALID_SEED` for seed "12a",
  `INVALID_SIZE` for a 2048 x 256 canvas, `null` (nothing sent) for the
  adapter while off, `ADAPTER_NO_KEY` for the adapter on without a key, and
  `null` from the MIME picker when no format is supported.
- Starter prompt plan: seed 64532623 derived from the prompt, 90 elements,
  renderer recorded as `procedural-canvas`.
- Serve check: `/`, `/src/app.js`, `/src/studio-core.js` and
  `/src/styles.css` each returned HTTP 200 with the right content type, and a
  missing path returned 404.
- Honest limits of this verification: MediaRecorder recording and the canvas
  rendering itself run only in a browser, so they are covered here by unit
  tests around MIME selection and plan determinism plus syntax checks, not by
  a recorded clip in the test run. The external adapter was not called live,
  because that requires an operator endpoint and key; request construction and
  every refusal path are unit tested instead.

## Project layout

```text
index.html                 page structure and controls
src/styles.css             premium dark UI, responsive, reduced motion
src/studio-core.js         pure deterministic core (browser and Node)
src/app.js                 canvas renderer, export, gallery, adapter wiring
scripts/serve.mjs          local static server
test/studio-core.test.js   node:test suite
.github/workflows/ci.yml   CI: tests, syntax checks, serve smoke check
```

## Licence

MIT. See [LICENSE](LICENSE).
