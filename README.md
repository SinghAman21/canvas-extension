# Canvasmith

Canvasmith is a Chrome Manifest V3 extension for planning diagrams against a drawing editor already open in your browser. The goal is to turn a natural-language request into a reviewable, editor-aware diagram plan and, eventually, produce reliable, editable diagrams in Excalidraw, tldraw, and draw.io without making the user copy a generated image into a separate editor.

**Project status:** This is an experimental prototype, not a production-ready diagram agent. It can connect to a supported editor, request and validate a small AI-generated plan, lay it out locally, and attempt to draw it through browser input in Excalidraw. It cannot yet verify that every label and connector is correct. See [Current limitations](#current-limitations).

## What you can do today

For the planned readability and design improvements, see the [diagram quality implementation guide](docs/diagram-quality-implementation-guide.md). It explains each improvement with simple examples, implementation steps, and acceptance checks.

- **Connect without debugger mode:** detect the active supported editor and read the visible canvas bounds and controls through a content script. This does not attach Chrome's debugger.
- **Test connection:** run a fixed gesture fixture that attempts to draw two labeled rectangles, an arrow, and a selection/move. **This modifies the open document.** Chrome shows its debugger banner only during the run; Canvasmith detaches afterward.
- **Send a prompt:** request a structured diagram plan from a configured OpenAI, Anthropic, Google, Groq, or xAI account using your own model ID and API key. The response is validated before use.
- **Review before applying:** see the plan title, node labels, directed relationships, and counts; choose **Apply** or **Discard**. Applying a plan currently targets **Excalidraw only** and modifies the open document.
- **Guide planning with skills:** bundle base and per-editor Markdown instructions, or import an additional `.md`/`.txt` skill for the connected editor.
- **Choose cursor visibility:** display or suppress Canvasmith's visual cursor during tests and application. Hiding it does **not** disable browser input or Chrome's debugger banner.

| Capability | Excalidraw | tldraw | draw.io |
| --- | --- | --- | --- |
| Connect and observe visible canvas | Prototype | Prototype | Prototype |
| Run fixed connection fixture | Prototype | Prototype | Prototype |
| Plan with editor-specific instructions | Yes | Yes | Yes |
| Apply AI-generated plan with gestures | Experimental | Not available | Not available |
| Native scene/file export | Not implemented | Not implemented | Not implemented |

## Install, run, and reload

Requirements: Chrome 116 or newer and Node.js/npm compatible with this project's dependencies.

```sh
npm install
npm run build
```

1. Open `chrome://extensions` in Chrome.
2. Turn on **Developer mode**.
3. Click **Load unpacked** and select this project's `.output/chrome-mv3` directory.
4. Open `https://excalidraw.com/`, `https://tldraw.com/`, `https://www.tldraw.com/`, or `https://app.diagrams.net/`.
5. Click the Canvasmith toolbar icon to open its side panel and choose **Connect current tab**.

After source changes, run `npm run build`, click **Reload** on the Canvasmith card at `chrome://extensions`, and reload the editor tab if the content script changed. If the build changes permissions, Chrome may ask you to review them. `npm run dev` starts WXT's development workflow; use the production build above for the unpacked-extension workflow documented here. Run `npm run typecheck` to check TypeScript.

## Plan and drawing workflow

1. Open **Settings** and select a provider, its **exact provider-native model ID**, and an API key. Settings are saved for the current browser session. Provider credentials are required before **Send** becomes available.
2. Connect the supported editor tab. The background worker asks the content script to identify the editor and report the canvas rectangle, viewport, and visible controls. Connection itself does not attach a debugger.
3. Optionally import a custom editor skill in Settings. The imported text augments the packaged skill for **that editor only**; only import files you trust. It is included in requests sent to your provider.
4. Write a prompt and click **Send**. Canvasmith constructs the provider instruction from `skills/base.md`, the matching `skills/<editor>.md`, any imported skill, and the plan schema. The extension sends the prompt to the selected provider; it does not run an on-device model.
5. Canvasmith parses and validates the returned JSON: 1–12 labeled nodes, up to 24 directed edges, unique node IDs, valid endpoints, no self-edges or duplicate edges. Cyclic return edges are retained and routed separately from dependency ranking. It assigns coordinates locally from the directed graph and visible canvas bounds. The AI is not allowed to supply screen coordinates.
6. The side panel displays the plan title and counts. **Apply** is a separate, user-triggered step; **Discard** removes the pending plan.
7. For Excalidraw, **Apply** temporarily attaches `chrome.debugger`, dispatches mouse/keyboard events to draw rectangles, text, and arrows, checks text-editor entry for every label, records screenshot change only as diagnostic evidence, reports partial verification, and detaches in a `finally` block. Stop requests are handled at input boundaries.

A simplified plan shape:

```json
{
  "title": "Notification delivery",
  "nodes": [
    { "id": "api", "label": "Notification API", "shape": "rectangle" },
    { "id": "queue", "label": "Queue", "shape": "rectangle" }
  ],
  "edges": [{ "from": "api", "to": "queue", "label": "publish" }]
}
```

The current renderer does not render edge-label text; the sample illustrates planning data, not a guarantee of visible labels or bound arrows.

## Architecture

```mermaid
flowchart TD
    User[User and Chrome side panel] --> Panel[React UI / Zustand]
    Panel -->|versioned runtime messages| Worker[MV3 background service worker]
    Worker -->|observe context| Content[Content script on supported editor]
    Content -->|canvas bounds and visible controls| Worker
    Worker -->|packaged and imported skills| Planner[Planner / provider client]
    Planner -->|HTTP request with prompt and instruction| Provider[Selected AI provider]
    Provider -->|JSON response| Validator[Plan validation]
    Validator --> Layout[Local dependency-layer layout]
    Layout -->|pending plan summary| Panel
    Panel -->|user approves Apply| Worker
    Worker -->|temporary chrome.debugger attachment| Driver[CDP input driver]
    Driver -->|mouse and keyboard gestures| Editor[Open Excalidraw tab]
    Driver -->|optional cursor events| Content
```

### Code ownership

| Component | Files | Responsibility |
| --- | --- | --- |
| Extension declaration | `wxt.config.ts` | MV3 permissions, supported editor hosts, and provider hosts. |
| Panel | `entrypoints/sidepanel/App.tsx`, `entrypoints/sidepanel/store.ts`, `entrypoints/sidepanel/styles.css` | Prompt and settings UI, connect/test/review/apply controls, and in-memory panel state. |
| Background | `entrypoints/background.ts` | Message dispatch, active-tab connection, provider settings, skill storage, pending plan, fixture/apply lifecycle, temporary debugger ownership. |
| Page observer | `entrypoints/content.ts`, `lib/sites.ts` | Detect supported sites; report visible canvas, viewport, and controls; show an optional non-interactive cursor overlay. |
| Planner and skills | `lib/planner.ts`, `lib/skills.ts`, `skills/*.md` | Build editor-specific instructions and call the selected provider directly. |
| Plan and layout | `lib/diagram-plan.ts` | Validate graph structure and assign dependency-based screen positions. Layout is deterministic for a given plan and canvas rectangle, but uses barycenter ordering, routes around node obstacles and penalizes crossings, and rejects plans that do not fit at readable size. |
| Browser-input adapters | `lib/input-driver.ts`, `lib/adapters/*` | Attach to the tab only for an explicit run; send CDP input commands; map editor-specific shortcuts and gesture sequences. |
| Shared protocol | `lib/contracts.ts`, `lib/errors.ts` | Versioned panel/background request types, status, observation types, and errors. |

`CONNECT` calls `OBSERVE_CONTEXT` on the content script; it does **not** call `chrome.debugger.attach`. `RUN_FIXTURE` and Excalidraw `APPLY_PLAN` do attach. The editor connection, full pending plan, and run controller live in background-worker memory and are not durable; the UI receives the ordered node labels and directed relationships for review. Browser navigation or closing the tab disconnects the current connection. A background-worker restart can lose connection and pending-plan state, so reconnect and generate a new plan if that happens.

### Skills and storage

- `skills/base.md` and `skills/excalidraw.md`, `skills/tldraw.md`, `skills/drawio.md` are packaged with the build and inserted into provider instructions for the matching editor.
- To import your own skill, **connect an editor → Settings → Editor skill → choose `.md` or `.txt`**. Imported text is stored in `chrome.storage.local` under an editor-specific key, limited to 12,000 characters, and can be removed in Settings. It is *additional guidance*, not executable extension code.
- The panel's **Loaded instructions** chips in `App.tsx` are currently hard-coded display descriptions and version labels. They do not enumerate the actual imported file contents or guarantee any particular output.
- Provider/model/API key and cursor preference use `chrome.storage.session`. Prompt draft text lives only in the panel's Zustand memory. The pending positioned plan and connection state live only in background-worker memory. Canvasmith does not currently implement durable plan history or recovery.

### Permissions and privacy

The extension requests `sidePanel`, `storage`, `activeTab`, `scripting`, and `debugger` permissions; host permissions cover the supported editors and configured provider API hosts. The selected provider receives the prompt, the assembled instructions (including any imported skill), and the provider request metadata. Provider requests may incur charges and are subject to that provider's data handling and rate limits. API keys are kept in `chrome.storage.session` and sent directly to the configured provider; do not paste credentials into prompts or skill files.

Chrome's debugger warning appears when the user runs a fixture or approves Excalidraw Apply. Restricting host permissions does not suppress Chrome's warning. The current screenshot-difference check observes only that some pixels changed: it does **not** prove the requested shapes or their text/bindings were created correctly.

## Current limitations

- The gesture renderer checks the active textarea and its exact value before committing each label. Committed canvas labels and arrow bindings are still unverified; a completed attempt is reported as partial, never verified success. Overflow is rejected before application. Branches and cycles use routed native arrow vertices; crossings are minimized rather than rejected.
- The local layout uses dependency layers, not a full graph-routing engine; it routes orthogonal connectors around planned nodes, but cannot account for existing document shapes. The `shape` and edge `label` plan fields are not fully represented by the renderer.
- Plan review lists ordered nodes and directed relationships; it is not an editable graphical preview. Applying a plan changes the live document; there is no automatic rollback.
- AI-plan application is restricted to Excalidraw. tldraw and draw.io have connection fixtures but no supported generated-plan application.
- There is **no** `.excalidraw` download/export or native scene importer in this checkout. Native-file generation, reimport validation, save/reopen recovery, targeted edits, editor-native selection and binding verification, and compatibility checks against real site versions remain future work.
- Provider/model combinations are not validated against live APIs here. Some providers or models may reject the requested JSON response format. Manual testing with a real API key and each editor is still needed.

## Development priorities

1. Produce native Excalidraw scene files with valid text/arrow bindings and verify import/reopen in the hosted editor; keep browser gestures for limited edits and connection tests.
2. Add semantic editor readback and checks for labels, element IDs, selection, and arrow bindings; report partial success accurately rather than relying on screenshot changes.
3. Improve plan preview and graph routing (viewport fitting, groups/lanes, label positioning, and avoiding overlaps); add targeted follow-up edits.
4. Extend proven editor-specific output paths to tldraw and draw.io, then add automated and manual compatibility tests for each supported site version.

### Side-panel workflow update

Connect the editor first, then use **Configure provider** when configuration is missing.
**Create plan** sends your prompt and imported skill text to the selected provider.
Review the ordered labels and directed relationships before **Apply** (Excalidraw only)
or **Discard**. Applying changes the open document. Completion reports observed actions,
not verification of labels or connections. Inspect the editor for partial output after
failure or cancellation before retrying. Applied plans are consumed to prevent accidental reapplication.

Settings is a separate screen. Keys remain session-scoped; changing provider no longer
reuses another provider's key. Packaged instructions are available in expandable disclosures,
with custom-skill status and removal in Settings. The document-changing fixture is under
**Connection diagnostic**, not the primary composer. Provider requests time out after 60 seconds.
Stopping planning ignores its eventual response; it does not retract a request already sent.

Manual verification checklist (visual/browser verification remains outstanding):
- At 320px and 480px panel widths, check empty, unconfigured, connected, plan-ready,
  running, failed, cancelled and completed states for clipping and scroll access.
- Tab through Connect, Settings, fields, disclosures, Create plan, Apply/Discard and Stop.
  Confirm visible focus and Enter/Space activation; check announcements with a screen reader.
- Disconnect/restart the background worker, reload the panel, reconnect and create a new plan.
- Check reduced-motion mode, long node labels, no edges, provider rejection, and a slow request.
- Use a disposable Excalidraw document to verify fixture and partial-output recovery.

Automated tests: `npm test`. TypeScript: `npm run typecheck`. Production bundle: `npm run build`.


### Reliable gesture fallback and compatibility limits

The supported output path remains browser gestures on **excalidraw.com only**.
The [documented imperative API](https://github.com/excalidraw/excalidraw/blob/master/dev-docs/docs/@excalidraw/excalidraw/api/props/excalidraw-api.mdx)
requires an embedded React component's `excalidrawAPI` callback. The
[scene loading utility](https://github.com/excalidraw/excalidraw/blob/master/dev-docs/docs/@excalidraw/excalidraw/api/utils/utils-intro.md)
also needs that API to update/read the scene. This extension has neither a supported
hosted-site API reference nor a tested native file-import/readback integration.
No React internals, undocumented page script, or guessed global API is used.
Native import and compatibility with the current hosted build remain unverified.

Layout uses Kahn dependency layers and four alternating barycenter ordering sweeps
(a bounded Sugiyama-style heuristic). Excalidraw labels are measured in the loaded 20px Excalifont
font at the normalized 100% view; explicit line breaks are supported. No scale-down is used. Bounds are
clipped to the viewport and reserve space for the left style panel, top toolbar,
and footer. Each connector uses a rectilinear visibility grid and Dijkstra search
with bend and crossing penalties. Node interiors are hard obstacles; arrow crossings
are a cost, not a reason to reject an otherwise drawable graph. DFS identifies feedback
edges for cycle ranking; these edges are retained and routed as return connectors.
Arrows are authored with the native multi-point click gesture, committed with Enter.
Native endpoint bindings are still not read back by the runtime.

Use an **empty disposable document** or an empty area. Planning normalizes the view
to 100%, and Apply configures and checks a 20px hand-drawn preset. Existing elements
are not restyled, but existing objects and editor snapping are not modeled as layout obstacles.
Canvas bounds are rechecked before applying; resize requires generating a new plan.
Edge-label text remains review-only metadata. All nodes use the rounded rectangle preset. Each label must open
an active Excalidraw textarea and match the inserted value before the next node.
This verifies input, not the committed rendered text. Screenshot changes are diagnostic
only. Partial output may remain on failure, Stop, or debugger detachment; there is no rollback.

### Reproducible Excalidraw check (not run in this environment)

1. Build/reload the extension and open a fresh disposable Excalidraw document at default
   zoom/style, with at least 1500 × 900 CSS pixels of visible canvas. Record the date,
   Chrome version, hosted editor version if available, viewport, and zoom.
2. Request exactly six nodes: Start, Check, Accept, Reject, Audit, Finish; relationships
   Start→Check, Check→Accept, Check→Reject, Accept→Audit, Reject→Audit, Audit→Finish,
   and Audit→Check (backward retry).
3. Review all six labels and seven relationships, including Audit→Check. The cycle
   should be retained and routed, without requiring removal of the return edge.
4. Apply. Expect **partial verification**, never verified success. Visually check all six
   nonempty labels against the review and all seven arrows for direction, clipping, node
   intersections, and unwanted crossings. If the layout rejects this viewport, enlarge it;
   a rejection must make no live edits.
5. Move Check and Audit using the editor selection tool. Record whether connected arrows
   follow their endpoints. Binding is not guaranteed; a failure is a compatibility blocker
   for any future verified-success claim. Save/reopen and compare labels/connectors again.
6. Repeat with a narrow viewport (must reject), resize after review (must reject Apply),
   Stop midway (partial drawing allowed), and close Chrome's debugger banner midway
   (error/partial output, no success claim). Inspect/undo manually before retrying.

Automated coverage exercises graph validation, deterministic fitting, obstacle and crossing
checks, backward ports, cycle routing, text-entry failure, partial receipts, stale viewport,
cancellation, and detachment errors. It does **not** prove hosted-editor compatibility.

### Adaptive layout and local Groq development defaults

Layout now tries horizontal and vertical dependency layers, then folded alternating
rows using the available viewport height. It wraps labels at word boundaries using
measured glyph widths and a 288px text-width target without shrinking text. Every candidate still undergoes obstacle
and crossing checks; a long primary flow no longer fails just because a single row
would be too wide. Extremely dense graphs and long unbroken tokens may still fail.

Fresh sessions default to **Groq / `openai/gpt-oss-120b`**. Explicitly saved provider
settings take precedence. Switching to Groq in Settings selects that model automatically.
For local development, `.env.local` may supply `VITE_GROQ_API_KEY`; the local build
uses it for Groq when there is no saved credential. This file is gitignored, but the
key is embedded in the built extension: remove the variable and rebuild before sharing
the bundle. **Forget key** suppresses the development fallback for the current session.
No live Groq request is part of the automated tests.

### Connection recovery after install/reload

Connect first asks the top-frame content script for context. If the receiver is
missing (for example, the editor tab was open when the extension was reloaded),
Canvasmith checks that the tab still uses a supported HTTPS editor URL, injects
its packaged `content-scripts/content.js` in Chrome's isolated extension world,
and retries observation once. It uses the existing `scripting` and host permissions;
no debugger is attached and the diagram is not modified. Concurrent observers share
one recovery attempt, and replaced content scripts remove their listener and overlay.
Editor-not-ready responses retain their error rather than triggering reinjection.
If Chrome denies injection, check **Extensions → Canvasmith → Site access** for
the editor; the connection error now includes the underlying reason.

Manual check (not run here): leave Excalidraw open, reload Canvasmith at
`chrome://extensions`, reopen its panel and Connect without reloading Excalidraw.
Confirm connection succeeds, only one cursor overlay exists, and the document is
unchanged. Disable site access and confirm the error explains the access failure.

### Label selection and panel lifetime fix

On the hosted Excalidraw build checked on 2026-11-13, clicking a transparent
rectangle's center deselects it. Enter then has no selected container to edit.
Canvasmith now selects the **right border** before Enter, retaining the active
textarea/value checks. A Playwright browser reproduction against excalidraw.com
confirmed the old center-click sequence produced no textarea, while border-click
opened `.excalidraw-wysiwyg`; `Input.insertText` inserted `Verified label`, which
was committed and read back unchanged on reopening from either border. This was
a targeted browser gesture check in a disposable context, not a full extension,
six-node, or arrow-binding integration test.

The panel now sends a heartbeat every 20 seconds, reconnects interrupted runtime
ports and resynchronizes state. Intentional effect cleanup does not publish a false
editor disconnect. The background allows two seconds for panel remount/reconnection
before stopping an active run after the last panel port closes. Late debugger-detach
events from intentional release are ignored. Browser control still detaches after
each run by design; that is separate from the editor connection remaining Connected.
Actual extension reload or background crash can still lose the in-memory plan.

Manual lifecycle check still needed: leave the panel open for several minutes,
switch Settings back and forth, then create/apply a plan. Close/reopen the panel during
a run within two seconds (must continue); close it longer (must stop safely).
Check that normal debugger release keeps the editor Connected without a detach error.


### Routed branch/cycle browser check — actually run

On 2026-11-13 a fresh hosted Excalidraw context at 1435 × 933 CSS pixels was
exercised with Start→Check, Check→Accept, Check→Reject, Accept→Audit,
Reject→Audit, Audit→Finish, and Audit→Check. The generated coordinates and
multi-point mouse/keyboard gestures produced six rectangles and all six expected
labels. Selecting all and reading Excalidraw's standard clipboard JSON returned
seven native arrows, with 2–5 vertices each and non-null bindings at both endpoints.
A preliminary attempt exposed the style panel intercepting left-edge gestures;
the layout now reserves its footprint. Application uses the normal input timing
rather than the previous fast mode to allow editor state transitions to settle.

This checks the browser gestures and native output for that fixture; it does not
prove every provider graph, runtime connection lifecycle, or current user document.
The extension still reports partial verification because it does not perform that
clipboard readback automatically. Existing content, user style overrides, and edge
label text remain outside the verified path.


### Readable output: implementation guide items 1–3

**Create plan changes the Excalidraw view to 100% zoom before calculating layout.**
This is a view change only: planning still creates no document elements. The public
zoom menu is read and its Reset zoom command is used; an unknown/missing control
produces a clear failure rather than assuming a usable zoom. Apply rejects a changed
zoom, canvas size, document context, or preset revision after review.

Apply deselects existing elements before setting drawing defaults through visible
editor controls. The preset uses Excalifont at 20px, centered labels, 2-unit solid
strokes, roughness 1, rounded transparent rectangles, 100% opacity, and sharp
multi-point arrows with no start arrowhead and an arrow at the destination.
The stroke color is the editor's ordinary `#1e1e1e` neutral color. **Tool defaults
are updated and are not restored automatically.** Existing elements retain their
styles. Missing or unconfirmed required controls stop application; this path is
currently tested against the hosted English-language editor UI.

Fonts are loaded before measuring each label with the page's canvas text metrics.
Each node gets its own width and height with 16px horizontal / 12px vertical padding,
minimum 96 × 60px, and word wrapping at 288px text width. Long unbroken identifiers
are preserved and can require wider nodes; unreadable overflow is rejected. Original
labels remain separate from display line breaks. All layout candidates and routing
use the individual measured rectangles rather than a global maximum node size.

Development-only browser tests:

```sh
# Install Playwright's Chromium once, or use an installed Chrome as below.
npx playwright install chromium
npm run test:e2e
# Alternative used in this environment:
CHROME_PATH=/usr/bin/google-chrome npm run test:e2e
```

`e2e/harness.ts` exercises the production UI controller, layout, adapter and CDP
input driver against https://excalidraw.com. A test-only bridge supplies the Chrome
extension transport; it does not load the extension or call the provider. The tests
check 14%, 50%, and 100% starting zoom, inherited code font/small size/bold strokes,
20% opacity and alternate arrows, original element preservation, measured sizing,
multiline/CJK labels, changed/unknown zoom and unavailable style controls. Standard
editor clipboard JSON is read back in tests to inspect text, sizes and styles.
Screenshots/traces live under gitignored `test-results/`. Playwright and esbuild
are development dependencies; neither is part of the shipped browser control flow.
Runtime receipts remain partially verified: native binding readback is still absent.

### Native side-panel live verification

The compact Excalidraw style UI is supported: Canvasmith opens the public color,
font, alignment, stroke and arrow popovers and reads back the selected controls.
Chrome's debugger banner changes the content height after attachment, so Apply
waits for the viewport to settle. A small height reduction is allowed only when
all approved node rectangles and connector vertices remain inside the visible
canvas. The approved geometry is not moved or scaled. Width changes and clipping
still invalidate approval. The view is checked again before each node and arrow,
and completion clears the final selection handles.

The same fit check is used at application entry and throughout drawing, including
late banner animation and height recovery. The reviewed bounds stay the reference;
Apply does not replace them with a temporary smaller viewport. This prevents a
safe banner resize from triggering an exact-bounds rejection later in the run.

Run the opt-in **real extension + real provider** check with:

```sh
npm run build
npm run test:live
# Exercise a late 24px window-height recovery and shrink during Apply:
CANVASMITH_RESIZE_DURING_APPLY=1 npm run test:live
```

This requires Playwright Chromium installed, a graphical desktop, and a built-in
local development credential or another configuration available in the isolated
profile. **It sends a real provider request and can incur usage charges.** It loads
the unpacked build into a temporary Chromium profile, enables Developer mode,
reloads through `chrome://extensions`, opens Excalidraw and the native side panel,
then types a prompt, creates/reviews a plan and clicks Apply. It reads native
clipboard elements to check every committed label and the exact node identities
of both arrow bindings. It does not replace the document with a generated fixture
or mock the provider/background transport. An optional `CANVASMITH_PROMPT`
environment variable changes the test prompt.

Artifacts are written to `test-results/live-extension/`: diagram/review/result
screenshots, native scene JSON and a small verification summary. The test profile
is removed afterward. General browser tests may clear `test-results/`, so save
artifacts separately if needed. Runtime application still reports partial
verification; the stronger clipboard readback is performed by this opt-in test.

On 14 November 2026 the full live path passed against hosted Excalidraw using
Chromium 158.0.8127.18 and Groq `openai/gpt-oss-120b`: **six 20px labels and six
arrows with exact expected endpoint bindings**, at a 1030 × 824 content viewport.
The output screenshot was visually inspected for readable labels, complete bounds
and connector placement. Earlier iterations exposed and fixed compact-control
failures and debugger-banner resizing that the isolated transport harness missed.

On 26 November 2026, the late-resize regression passed through the actual unpacked
extension and Groq provider in Chromium 158.0.8127.18: the content viewport changed
from 1030 × 848 to 1030 × 824 during Apply, and clipboard readback confirmed all six
node labels and six exact arrow endpoint pairs. The regression test also reproduced
the former exact-bounds error before the fix. Unit checks now total 47 passing tests;
typecheck and production build passed. Runtime verification remains partial.


### Meaningful layout and richer diagram styling (guide items 4–5)

The coordinate-free graph now accepts optional semantic roles, importance,
primary/secondary/feedback edges and named sections (`schemaVersion: 2`; existing
minimal plans still work). Local code chooses among primary-flow, grouped-section,
dependency-layer and folded candidates using a deterministic composition score.
Side dependencies stay near their owners when space permits; feedback paths return
outside the main sequence. Original labels and every valid relationship are preserved.

A restrained visual vocabulary distinguishes focal components, ordinary components,
supporting dependencies, return paths, titles, headings and annotations. It varies
stroke style, stroke width, roughness, rounded/sharp geometry, background/stroke
colors and typography. One focal component gets blue emphasis; supporting content
remains readable rather than being faded. Section boundaries use dashed native
structural lines so they cannot steal component arrow bindings. They are visual
regions, not atomic editor groups. Background texture remains editor-controlled
when the hosted UI does not expose a fill-pattern control.

See [the semantic diagram implementation](docs/semantic-diagrams.md) for details.
The planner never supplies screen coordinates or arbitrary raw style values.
Annotations have no container and cannot be connector endpoints. Edge-label text
is still review-only. Graphical preview and automatic runtime binding readback
remain future work; test readback does not change the runtime's partial receipt.

### Compact branched flows

Layout tries multiple spacing levels (48–104px) for layered and folded candidates
while retaining measured label sizes. Feedback edges can use alternative sides
when the preferred outer-facing ports have no safe route; node interiors and
safe bend-click clearance remain obstacles. This avoids rejecting otherwise
readable login flows merely because a return edge has only two permitted ports.
The eight-node, ten-edge login/MFA/retry graph is retained as a regression fixture.
