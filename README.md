# AR Studio — WebAR / WebXR 3D Model Viewer & Real-World Placement

A production-oriented, mobile-first WebAR application. Upload a 3D model, inspect it in a
studio-quality browser viewer, then place it in your real room at true 1:1 scale using
**native WebXR `immersive-ar` with hit-testing** (Android Chrome + ARCore), with
**Google Scene Viewer** (Android fallback) and **Apple AR Quick Look** (iOS) as the
platform-correct fallbacks. Nothing is simulated: if a device cannot do AR, AR Studio says
so and keeps the 3D viewer fully usable.

The WebXR implementations follow the W3C [Immersive Web samples](https://immersive-web.github.io/webxr-samples/)
(`immersive-ar-session`, `hit-test`, `anchors`, `room-scale`) — the reticle is matrix-driven, the
render loop is owned by `renderer.setAnimationLoop(time, frame)` while an XR session is active,
and the session is fully torn down on exit.

---

## 1. Feature summary

| Area | What is implemented |
| --- | --- |
| **3D viewer** | Orbit / pan / zoom, perspective **and** orthographic cameras, fit-to-view, reset, grid, axes, wireframe, ground shadows, 5 IBL lighting presets, 4 backgrounds, fullscreen, model dimensions + triangle/mesh/texture stats, screenshot export |
| **Upload** | Drag & drop anywhere, file picker, multi-file drops (each model becomes a library entry), OBJ+MTL+texture bundling, progress UI, thumbnails, per-model metadata, replace/remove |
| **Formats** | GLB, GLTF (external `.bin`/textures), OBJ (+MTL), STL (ASCII/binary), PLY, FBX, Draco + Meshopt compressed GLB; USDZ accepted as an iOS companion |
| **Manipulation** | TransformControls gizmo (move/rotate/scale), numeric fields, sliders, 90°/180° rotation shortcuts, uniform + per-axis scale, lock, duplicate, delete, undo/redo, reset |
| **Real-world scale** | Source unit selector (m/cm/mm/ft/in), per-model calibration ("this model must be 3 m tall"), 1:1 vs original scale, live real-size readout |
| **AR (native)** | `immersive-ar` session, required `hit-test`, optional `local-floor`, `anchors`, `dom-overlay`, `light-estimation`; reticle placement, tap to place, one-finger drag, two-finger pinch-scale and twist-rotate, D-pad + scale buttons, up to 12 placements, contact shadows, clean exit |
| **AR (fallback)** | Google Scene Viewer handoff via `<model-viewer>` / intent URL, Apple Quick Look via USDZ, honest capability explanation when neither is possible |
| **Diagnostics** | Live test panel with real PASS/FAIL results (secure context, WebGL, WebXR API, `immersive-ar`, offscreen render readback, GLB parse) and explicit NOT TESTED status for hardware-only checks |
| **UX** | Desktop 3-pane studio layout, dedicated mobile layout (sheets, compact toolbar, big AR button), first-run tutorial with "don't show again", contextual in-AR instructions, help panel, toasts, keyboard shortcuts |

Not implemented (documented rather than faked): AR still-photo/video capture, model annotations,
measurement tool, GLB re-export, shareable arrangement links, server-side GLB→USDZ conversion.
AR Studio never claims these work.

---

## 2. Quick start

```bash
cd ar-studio
npm install
npm run dev          # http://localhost:5173
```

Other scripts:

```bash
npm run typecheck    # tsc project build
npm run test         # vitest unit tests (16 tests)
npm run build        # typecheck + production bundle into dist/
npm run preview      # serve the production build (http://localhost:4173)
npm run dev:https    # HTTPS dev server with a self-signed cert (for phone testing)
```

### Trying it without a model of your own
Five sample models ship in `public/models/` (Astronaut + USDZ, Coffee Rig, Horse, Flamingo,
Shish Kebab) — click one in the left sidebar. They are served from the app origin, which also
makes them usable by Scene Viewer / Quick Look (those need a real URL, not a `blob:`).

---

## 3. Testing real AR (this matters)

WebXR AR needs **HTTPS** (or `localhost`) **and** a real ARCore device. Two ways to get there:

**A. Same Wi-Fi, self-signed HTTPS**
```bash
npm run dev:https        # stop `npm run dev` first (Vite allows one dev server per project;
                         #  or run: HTTPS_DEV=1 npx vite --host --bypass-lock)
# open https://<your-computer-LAN-IP>:5173 on the phone
# accept the certificate warning (self-signed) — the secure context is then satisfied
```

**B. Tunnel / deploy (recommended, no certificate warnings)**
```bash
npm run build
npx serve dist -l 4173          # or: npm run preview
# then tunnel it:
ngrok http 4173                 # or cloudflared tunnel --url http://localhost:4173
# open the https://…ngrok… URL on the phone
```
Deploy targets: Vercel / Netlify / Cloudflare Pages / GitHub Pages all work — the app is a
static SPA. Use the repo root as the build root, `npm run build`, publish `dist`.

### Server requirements
* Valid TLS certificate (WebXR refuses insecure origins, except `localhost`).
* SPA fallback to `index.html` for client routing (single route today, but harmless).
* Correct MIME types: `.glb → model/gltf-binary`, `.gltf → model/gltf+json`,
  `.usdz → model/vnd.usdz+zip`. Static hosts do this automatically; if not, add the mappings.
  Models are fetched with `fetch()`, so MIME is not strictly required, but Quick Look and
  Scene Viewer care about the file being reachable and CORS-readable.
* No `Permissions-Policy` that blocks `xr-spatial-tracking` or `camera` (none is sent by default).
* If you host models on a different origin, enable CORS for them.

### Device matrix

| Device / browser | AR engine | Requirements | Verified |
| --- | --- | --- | --- |
| Android Chrome / Edge, ARCore phone with Google Play Services for AR | **WebXR `immersive-ar` + hit-test** (in-page) | HTTPS, GLB, ARCore present | Code path complete; **needs a physical device** (see §8) |
| Android Chrome without ARCore / no WebXR AR | **Google Scene Viewer** handoff | Public HTTPS GLB URL | Launcher implemented + UI verified; native handoff needs a device |
| Android with old/missing Google Play Services for AR | Scene Viewer launch fails → explicit error toast | up-to-date AR services | Error path implemented |
| iOS Safari / Chrome / Edge / Firefox | **Apple AR Quick Look** | USDZ file | Launcher implemented (model-viewer + `rel="ar"` fallback); needs a device |
| Desktop Chrome / Edge / Firefox / Safari | 3D viewer only | — | ✅ verified in this workspace |

iOS **never** exposes immersive WebXR AR. That is a platform limitation, not a bug — AR Studio
detects it and routes to Quick Look instead of pretending.

---

## 4. Architecture

```
src/
  components/
    Navigation/TopNav.tsx            # logo, nav, device status, shortcuts
    ModelUploader/ModelUploader.tsx  # drag & drop + samples
    ModelLibrary/ModelLibrary.tsx    # thumbnails, visibility, lock, duplicate, delete
    ModelViewer/Viewport.tsx         # 3D canvas host, HUD, dock toolbar
    ARViewer/ARButton.tsx            # "VIEW IN YOUR SPACE — AR" + support state
    ARViewer/ARViewer.tsx            # XR canvas + dom-overlay UI (presenting state machine)
    ARViewer/ARFallbackSheet.tsx     # Scene Viewer / Quick Look handoff
    ARViewer/CompatibilityModal.tsx  # device capability report
    TransformControls/TransformPanel.tsx
    LightingControls/ScenePanel.tsx
    ModelProperties/ModelProperties.tsx
    InstructionModal/, HelpPanel/, DiagnosticsPanel/, MobileToolbar/, ui/
  hooks/
    useModelImport.ts   # grouping, loading, thumbnails, errors
    useARSession.ts     # engine selection: native AR / Scene Viewer / Quick Look / none
  services/
    modelLoader.ts      # GLTF/OBJ/STL/PLY/FBX + Draco/Meshopt + companion-file bundling
    arService.ts        # capability probes, Scene Viewer intent, diagnostics runner
    sampleModels.ts, modelViewer.ts
  three/
    SceneManager.ts     # 3D renderer, cameras, IBL, gizmo, raycast selection, snapshots
    ARManager.ts        # immersive-ar session, hit-test reticle, anchors, gestures, teardown
  store/                # zustand: modelStore (records + undo/redo), viewerStore, arStore, uiStore
  utils/                # units & real-world scale, device detection, geometry helpers
  types/, __tests__/
```

Why plain three.js instead of React Three Fiber: the AR path needs direct ownership of the
`WebGLRenderer` / `XRWebGLLayer` / `setAnimationLoop` lifecycle, of `renderer.xr`, and of the raw
`XRFrame` hit-test loop. A single imperative `ARManager` + `SceneManager` pair keeps React purely
declarative (UI ↔ zustand ↔ manager) and avoids two competing render loops. All 3D rendering,
loading and XR code is isolated in `src/three` and `src/services`.

### Two renderers, on purpose
`SceneManager` owns the viewer canvas. `ARManager` creates a *separate* short-lived renderer +
canvas for the immersive session (alpha: true, clear colour transparent, `xr.enabled = true`).
The viewer renderer is paused (`setAnimationLoop(null)`) for the duration of the session, so
there is never more than one animation loop, and the viewer's GL state is untouched when the
session ends. Models are cloned (skinned meshes rebound) into the AR scene and disposed on exit.

---

## 5. AR workflow (native path)

1. **Start** — `navigator.xr.requestSession('immersive-ar', { requiredFeatures: ['hit-test'],
   optionalFeatures: ['local-floor','anchors','dom-overlay','light-estimation'], domOverlay })`.
   If the browser rejects the DOM overlay, one retry happens without it (then taps arrive through
   the XR `select` event instead).
2. **Reference space** — `local-floor` when granted, otherwise `local`; a `viewer` space is used as
   the hit-test source space (`requestHitTestSource({ space: viewerSpace })`).
3. **Reticle** — every `XRFrame`, `getHitTestResults()` → pose → the reticle's `matrix` is set
   directly (`matrixAutoUpdate = false`), and the matrix is decomposed to read position/yaw.
4. **Placement** — the model is cloned, scaled by `unit → metres × calibration × user scale`,
   oriented with **yaw only** (so it stands upright on the floor) and positioned at the hit point.
   If `anchors` is supported an `XRAnchor` is created so the model stays put while you walk.
5. **Manipulation** — one-finger drag projects onto a horizontal plane at the model's height;
   two fingers pinch (scale) and twist (yaw). With an anchor, the manipulation is stored as an
   offset on top of the anchor pose, so the anchor keeps re-localising instead of fighting the gesture.
6. **Exit** — `session.end()` → listeners removed, hit-test source cancelled, geometries/materials/
   textures disposed, renderer disposed, anchors deleted, viewer renderer resumed, no state lost.

In-AR UI is the session's `dom-overlay` root, so every control (place, scale, rotate, D-pad,
delete, exit) is a real DOM element; pointers are stopped from bubbling into the placement
gesture handler by the control containers.

---

## 6. Formats & scale

Uploads are normalised: each model is re-centred on X/Z and dropped onto `y = 0` so it rests on
the detected floor. Dimensions are taken from the bounding box in *source units*, then converted
with the unit you select (`m`, `cm`, `mm`, `ft`, `in`). If you know the true height, hit
**Apply** next to *Known real height* — the calibration factor is stored per model and used
identically in the viewer and in AR (`naturalSize × unit × realScale × userScale`).

Example: a 3 m tall building model authored in centimetres → select unit `cm`, set known height
`3` → it measures 3.00 m tall and appears 3 m tall in AR.

---

## 7. Known limitations (honest list)

* **No physical ARCore device or iOS device was available in this environment.** The WebXR
  session, hit-test, anchoring, gesture and fallback-launch code paths are complete and reviewed,
  but their on-device behaviour could not be executed here. §8 is the exact checklist to verify them.
* **AR capture** is not offered — a WebXR page cannot read the camera feed, so a "photo" would be
  the virtual layer only. The 3D viewport snapshot (PNG) is real and works.
* **Scene Viewer / Quick Look need public URLs.** Browser uploads are `blob:` URLs, which other
  apps cannot fetch; the fallback sheet explains this and the sample models provide hosted URLs.
* **GLB → USDZ conversion is not performed in the browser.** Attach your own `.usdz` next to the GLB
  (or use the Astronaut sample) for iOS Quick Look.
* Draco geometry, Meshopt geometry and KTX2/Basis textures are all decoded locally (`public/draco`, `public/basis`).
* Single animation mixer in the 3D viewer (the most recently added animated model plays).

---

## 8. Test report & manual device checklist

### Verified automatically in this workspace (headless Chromium + SwiftShader)
| Check | Result |
| --- | --- |
| Production build (`tsc -b && vite build`) | ✅ passes, no type errors |
| Unit tests (`npm test`) | ✅ 16/16 pass (units/scale maths, store + undo/redo, geometry grounding, format routing) |
| Sample GLB load, thumbnails, framing | ✅ Astronaut, Coffee Rig (KTX2 textures), Horse, Flamingo, Shish Kebab |
| Own-file uploads | ✅ OBJ+MTL bundle, binary STL, GLB via drop / file picker / multi-file |
| Gizmo drag → store → sliders (live) | ✅ dragging the Y arrow wrote `0.301 m` into the transform panel |
| Undo / redo / duplicate / delete / lock / visibility | ✅ |
| Orthographic camera, backgrounds, lighting presets, wireframe, axes, shadows, fullscreen | ✅ |
| Unit switching + 1:1 calibration maths | ✅ (e.g. `3.00 m` target → factor `1.4919×`) |
| Desktop AR click → compatibility screen + explanation | ✅ |
| Android UA → Scene Viewer fallback sheet with correct model URL | ✅ |
| AR overlay hand-off / error state when no XR device | ✅ |
| Mobile layout (390×844): sheets, toolbar, AR button | ✅ |
| Diagnostics panel | ✅ real PASS/FAIL for secure context, WebGL, WebXR API, GLB parse, offscreen render |

### Requires a real device (do these before shipping)
**Android (ARCore phone, Chrome)**
1. Open the HTTPS URL → upload a GLB (or pick a sample).
2. Tap **VIEW IN YOUR SPACE — AR** → allow camera.
3. Move the phone slowly over the floor → the mint ring appears.
4. Tap the ring → the model sits on the floor at its configured size, stays put when you walk
   (anchors) and keeps its contact shadow.
5. One-finger drag moves it; pinch resizes; twist rotates; D-pad nudges; delete removes it.
6. Place a second model from the bottom model strip.
7. **Exit AR** → back in the 3D viewer, model and transforms intact, no console errors.

**Android without ARCore** → the fallback sheet must offer Scene Viewer with a sample model
(browser uploads correctly refuse). Launches the Google app / Scene Viewer, or shows the failure toast.

**iOS (Safari + Chrome)**
1. Open the HTTPS URL, load the Astronaut sample (has a USDZ) → **VIEW IN YOUR SPACE — AR** →
   the fallback sheet → **Launch Apple AR Quick Look** → model opens in AR → Done returns to the page.
2. A GLB without a USDZ must clearly say Quick Look needs a USDZ.

**Failure cases to confirm** — deny camera permission (clear message + fallback offered), stand in a
featureless/dark room (no ring appears, contextual hint tells you to move/lit), interrupt a session
(home button → return: state resets cleanly), upload a corrupted GLB (error toast with reason, no blank screen).

---

## 9. Troubleshooting

| Symptom | Cause / fix |
| --- | --- |
| "AR is not available on this device" | Not a WebXR AR browser/device: needs Android Chrome + ARCore on HTTPS. iOS → Quick Look. |
| AR button works, no reticle | Poor lighting or featureless surface; move slowly, aim at the floor, avoid mirrors/blank walls. |
| Ring appears but the model floats/sinks | Source file had an off-centre pivot; AR Studio grounds it, use the Y slider to correct. |
| Model is tiny/huge | Wrong source unit — set it in **Info → Source units**, or calibrate with a known height. |
| Scene Viewer button disabled | Uploaded model has no public URL (blob:). Use a sample or host your GLB on HTTPS. |
| Quick Look button disabled | No USDZ for this model — attach a `.usdz` next to the GLB. |
| Camera blocked on the phone | Non-HTTPS origin. Use `npm run dev:https`, a tunnel, or deploy. |

---

## 10. Credits

Sample models: Astronaut (Google model-viewer shared assets, with USDZ), Coffee Rig (three.js examples, KTX2) / Horse /
Flamingo (three.js examples), Shish Kebab (Google model-viewer shared assets). Draco decoder ships
from the `three` package (`public/draco`). Replace them with your own assets for production.

---

## 0. Live deployment

**https://irvora-ar-studio.vercel.app** — production build on Vercel (HTTPS, no interstitial).
Open `/TEST-ON-PHONE.html` on that domain for a phone-ready QR landing page with the
Android (WebXR) and iOS (Quick Look) walkthroughs.

Tunnel back-ups (only alive while the dev sandbox runs): `https://printed-footwear-heavily-surfaces.trycloudflare.com`
and `https://irvora-ar-studios-ar.loca.lt` (password `136.86.178.250`).

## 0.2 Persistence, storage and stability (v1.2)

### What survives a reload

Uploaded models are written to **IndexedDB** (`irvora-ar-studio`) as the *original
files*, before the upload is reported as successful. Reopening the app rebuilds the
three.js assets from those bytes — no re-upload, no re-download.

| Object store | Contents |
| --- | --- |
| `models` | manifest: id, name, format, unit, realScale, naturalSize, timestamps, file refs |
| `modelFiles` | the primary GLB/GLTF/OBJ/STL/PLY/FBX binary as a `Blob` |
| `modelCompanionFiles` | MTL, `.bin`, textures and an optional USDZ (role-tagged) |
| `modelMetadata` | triangle/mesh counts, texture flag, public source URL |
| `modelThumbnails` | the viewer thumbnail (data URL) |
| `modelConfigurations` | position, rotation, scale, unit, realScale, visible, locked, name |

Source code: `src/services/storage/{database,modelRepository,assetRepository,storageQuota,storageMigration}.ts`,
`src/services/persistence.ts`, `src/hooks/usePersistentModels.ts`.

### Saving behaviour

* Uploads and samples are stored **before** the success toast (`Saving…` → `Saved locally`).
* Transform edits are debounced (600 ms) into `modelConfigurations`; thumbnails are
  written when they change; deletions remove every row for that model in one transaction.
* Pending writes are flushed on `pagehide`, on `visibilitychange`, and whenever AR
  starts or exits.
* The header pill shows the real state — it only says **Saved locally** after the
  IndexedDB transaction has committed.

### Backup / restore

`Local storage` panel → **Export all (ZIP)** / **Export selected** / **Import backup**.
The ZIP contains `irvora-ar-studio-backup.json`, `files/<id>/<filename>` and
`thumbnails/<id>.txt`. The import validates the manifest, never overwrites an existing
model (colliding ids are re-imported under a new id) and reports what it skipped.
ZIP is read/written by `src/services/storage/zip.ts` — no third-party dependency.

### AR exit lifecycle

`ARManager` owns an explicit machine:

```
IDLE → STARTING → ACTIVE → EXITING → RESTORING_3D → IDLE
```

* The tick button, “Exit AR”, a React unmount and a browser-initiated `session.end()`
  all funnel into one idempotent `end()` that shares a single teardown promise, so a
  double tap cannot tear down twice (the old blank-screen bug).
* `onEnd` is emitted exactly once per session; `setAcceptingInput(false)` freezes
  gestures the moment exit starts.
* AR clones are detached with `disposeClone()`; **shared** geometry/materials/textures
  belong to the model asset and are only released when the model is deleted. Disposing
  them from a clone is what used to make models vanish after AR.
* After exiting, `sceneManager.recover()` re-sizes, re-renders and verifies the canvas
  before the transition completes; a lost WebGL context raises a banner with
  “Retry viewer”, and a React error boundary offers the same recovery instead of a
  blank screen.

### Test matrix (what is actually covered)

`npm test` (32 tests) — storage layer under `fake-indexeddb`:

| Area | Test |
| --- | --- |
| DB init / schema | implicit in every repository test (6 object stores) |
| Save + retrieve | manifest + original binary round-trip |
| Companion files | MTL / PNG / USDZ stored with roles |
| Metadata + transforms | configuration row persisted and reloaded |
| Multiple models | ordering + all ids restorable |
| Deletion | every row for the model removed, others untouched |
| Duplication | independent binaries; deleting the source keeps the copy |
| Migration / corruption | manifest without bytes is dropped by `verifyAndRepairLibrary` |
| Quota failure | `QuotaExceededError` surfaced as `StorageError.kind = 'quota'` |
| ZIP | CRC32 vector, store round-trip, reject non-backup ZIPs |
| Backup | export → import remaps colliding ids instead of overwriting |
| AR lifecycle | `end()` idempotent (repeated + concurrent), `onEnd` once, EXITING→IDLE |

End-to-end in a real Chromium browser (Playwright, scripted):

* **A/E** import → reload → model and its exact transform/unit/realScale return
* **B** two models → reload → both return, plus a duplicate persists as a third
* **C/D** AR → place → tick → 3D, repeated **4×** — one placement per round, canvas
  healthy each time, exactly one canvas after exit, model count unchanged, no errors
* **G** delete all → reload → still empty
* **Backup** export (2.88 MB ZIP, validated with Python’s `zipfile`) → delete all →
  import → reload → model restored
* **AR→3D sync** scale 1.331× in camera AR → “copy size” → 3D record updated → survives reload
* **H** simulated `NotSupportedError` from `requestSession` → error + hint shown,
  fallbacks still offered, closing returns to a healthy viewer with the model intact

### Honest limits of local storage

* IndexedDB is **per browser, per profile, per origin**. It does not sync between
  devices and is not encrypted; anyone with the device/profile can read it.
* Data can still be evicted: low disk space, “clear browsing data”, private/incognito
  windows (which usually block or wipe IndexedDB), and Safari’s eviction of data for
  sites that have not been used for ~7 days. `navigator.storage.persist()` is
  requested on boot, but it is a request — Safari/Firefox may decline, and the badge
  tells you which state you actually got.
* Quota varies wildly (Chrome typically ~60 % of free disk, Safari much less). The
  app writes in transactions, surfaces `QuotaExceededError` as “Storage full” and
  leaves existing models untouched.
* Large uploads are capped at 120 MB per batch for mobile memory reasons.

## 0.1 AR engines (why it works on Android **and** iOS)

`View in AR` now opens an engine chooser instead of guessing:

| Engine | Where it works | Tracking | Notes |
| --- | --- | --- | --- |
| **In-page AR (best)** | Android Chrome/Edge with ARCore | real WebXR `hit-test` + anchors | True surface detection, model stays anchored while you walk. |
| **Camera mode (works everywhere)** | any browser with `getUserMedia` — iOS Safari/Chrome, in-app browsers, Android without ARCore, desktop webcam | **none** — manual placement on an estimated floor (~1.45 m below the phone) | Clearly labelled “no surface tracking”. Drag to aim, tap once to place, then Move/Rotate/Scale. |
| **Google Scene Viewer** | Android | ARCore, via the Google app | Needs a hosted GLB (samples have one); local `blob:` uploads cannot be handed off. |
| **AR Quick Look** | iOS Safari | ARKit | Needs a USDZ; the Astronaut sample ships one. |

### Why "View in AR" used to do nothing on Android

`XRSession.requestSession('immersive-ar')` is only allowed inside a *transient user
activation*. The old flow awaited capability probes (`isSessionSupported`, WebGL
detection) between the tap and the request, so Chrome often rejected it — silently,
because the rejection was swallowed into a generic message. Now:

* `ARManager.requestImmersiveSession()` is called **synchronously inside the tap
  handler** (`ARViewer.startWebXR`), and the resulting promise is passed to
  `arManager.start({ pendingSession })`.
* The request degrades gracefully: `['hit-test','dom-overlay','local-floor','anchors','light-estimation']`
  → `['hit-test','dom-overlay']` → `['hit-test']`.
* Reference spaces are negotiated (`local-floor` → `local` → `viewer`), so a device
  that rejects one does not kill the session.
* Failures are translated (`NotSupportedError`, `NotAllowedError`, `SecurityError`,
  `InvalidStateError`) into a message **plus** an actionable hint **plus** the raw
  browser error, shown on the chooser screen — no dead buttons, no infinite spinner.
* In-app browsers (WhatsApp, Instagram, Facebook, TikTok, LINE, Google app) are
  detected up front and the screen tells you to open Chrome/Safari instead.

## 11. Live demo (temporary tunnels)

Two public HTTPS instances are running from this workspace for on-device testing:

| Purpose | URL | Notes |
| --- | --- | --- |
| **Branded link** | `https://irvora-ar-studios-ar.loca.lt` | localtunnel custom subdomain. First visit shows a "Tunnel website ahead" page; the one-time password is the tunnel host's public IP (`136.86.178.250`). |
| **Direct link** | `https://printed-footwear-heavily-surfaces.trycloudflare.com` | Cloudflare quick tunnel, no interstitial, fastest. Hostname is random — account-less quick tunnels cannot choose a name. |

Open `TEST-ON-PHONE.html` in the project root for a QR code plus Android/iOS steps.

Both are served by `node server.mjs 4173` (production build in `dist/`, correct MIME types for
`.glb` / `.gltf` / `.usdz`) and both stop when this sandbox stops. To reproduce locally:

```bash
npm run build && npm run serve                     # local production server on :4173
cloudflared tunnel --url http://localhost:4173     # temporary public HTTPS URL (random name)
npx localtunnel --port 4173 --subdomain my-app     # temporary HTTPS URL with a chosen subdomain
```

**Getting a branded, permanent URL**

* `*.trycloudflare.com` names are generated by Cloudflare and cannot be chosen. A custom hostname
  needs a **named tunnel** bound to a Cloudflare account plus a domain in that account
  (`cloudflared tunnel login` → `tunnel create` → `route dns`).
* `irvora.ar` currently returns NXDOMAIN (no A record), so nothing can be pointed at it yet.
* Fastest permanent option with a chosen project name — needs a token, then one command:

```bash
npx vercel deploy --prod --token=$VERCEL_TOKEN     # → https://irvora-ar-studios.vercel.app
npx netlify deploy --prod --dir=dist --auth=$NETLIFY_TOKEN
npx wrangler pages deploy dist --project-name irvora-ar-studios   # needs CLOUDFLARE_API_TOKEN
```

Notes for permanent hosting: keep the `dist/` output and ensure `.usdz` is served as
`model/vnd.usdz+zip` (and `.glb` as `model/gltf-binary`) for Quick Look / Scene Viewer — the
included `server.mjs` does both and most static hosts do too. If you deploy under a sub-path, set
`base` in `vite.config.ts`.
