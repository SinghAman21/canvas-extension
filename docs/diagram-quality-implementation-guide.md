# Canvasmith: making diagrams readable and natural

Implementation guide · 14 November 2026

This document explains what to improve, why it matters, and how to check that each improvement works. Items **1–5 are implemented** as described in the status note below; the remaining items describe planned work. It starts with simple examples, followed by instructions for the person implementing the change.

## Implementation status: items 1–5

Implemented on 14 November 2026. The detailed sections below remain the design and
acceptance criteria. Current behavior uses the allowed **normalize-to-100%** option:
Create plan resets the editor view before measuring/layout; Apply rejects a changed
zoom after review. It does not preserve a 14% view by scaling fonts up.

A checked UI preset sets 20px Excalifont, rounded transparent boxes, medium solid
strokes, full opacity, and explicit arrow style/heads. Existing elements are deselected
first and keep their styling. Drawing tool defaults change and are not restored;
the review explains this. Labels are measured after font loading, and each box has
its own measured size and padding. Original labels and display wrapping are separate.

Unit coverage is in `tests/readable-layout.test.ts`; reproducible editor coverage is
in `e2e/readable-diagram.spec.ts`. See README for commands and the test transport's
limits. Items 4 and 5 now add meaning-based candidate scoring, primary flows with nearby side dependencies, 28px titles, free-standing annotations, labeled sections and a semantic visual vocabulary. See [Meaningful layout and visual hierarchy](semantic-diagrams.md) for the contract, style table, algorithms and editor-specific limits. Native runtime readback, visual preview, and items 6–13 beyond the required dependencies remain separate work.

Validation recorded on 14 November 2026:

- `npm test`: 33 unit tests passed.
- `CHROME_PATH=/usr/bin/google-chrome npm run test:e2e` with focused selections:
  all five editor scenarios passed across the final focused runs. These covered
  14%/50%/100% starting zoom with wrapped and CJK labels/inherited styles,
  changed/unknown zoom, and an unavailable required style control.
- Browser: Google Chrome 153.0.8010.52 against hosted excalidraw.com, 1435 × 933
  CSS-pixel viewport. The hosted editor build identifier was unavailable.
- The 14% starting-zoom screenshot was inspected for readable text and padding.
- `npm run typecheck` and `npm run build`: passed.
- The browser harness bridges extension transport; full unpacked-extension lifecycle
  and native runtime binding verification were not established by these checks.

### Follow-up: real extension iteration

A later live check used the actual unpacked extension and native Chrome side
panel, with a real configured Groq request. This exposed compact style controls
and debugger-banner resizing that the transport harness had not exercised.
Both paths were fixed: compact public popovers are configured/read back; Apply
waits for stable bounds and preserves approved geometry only if it still fits.
View changes are checked before each node/connector. Native scene readback in the
live test confirmed six labels and six arrows with the exact intended bindings.

The reproducible opt-in command is `npm run test:live` after building. It uses an
isolated profile and sends a real provider request. See README for setup,
artifacts, charges, and limits. This establishes the complete flow for the tested
fixture, not automatic runtime scene verification for every user request.

## What we are trying to build

A user types: “Draw a notification system.” Canvasmith makes a diagram that is easy to read, shows the important relationships, and stays editable in Excalidraw. The user reviews it before changing the live document.

Think of a diagram as a picture book. Big boxes and connecting lines are useful only if someone can read the words and follow the story.

“Natural” means that the arrangement follows the idea: a queue sits between producers and workers; a retry arrow comes back around the outside; related components stay together. It does not mean adding random colors, unnecessary shapes, or wobbly lines everywhere.

## What exists today

The provider returns a graph: labeled nodes and directed edges without coordinates. Local code validates the graph, places nodes, and routes connectors. Excalidraw application uses browser mouse and keyboard input. It checks label textarea values, but does not routinely read back committed scene elements or endpoint identities.

Recent work added word wrapping, alternate layout orientations, folded rows, routed connectors, cycle handling, border selection for label editing, and connection recovery. These improvements do not yet solve zoom-aware typography, controlled styling, or preview fidelity.

The recording exposed the main remaining problem: the editor was at **14% zoom**. Rectangles were drawn using screen distances, while labels retained an editor font size expressed in drawing units. A 20-unit label at 14% zoom is approximately 2.8 screen pixels tall. “The label exists” therefore does not mean “the label is readable.”

### Items 4–5 completion checks

- [x] A stable primary path and nearby side dependencies guide the composition.
- [x] Multiple fitting candidates are scored for continuity, bends, crossings, length and grouping.
- [x] Titles, section headings, components and annotations have distinct visual roles.
- [x] Stroke style/width, roughness, geometry, background/stroke color and typography convey meaning.
- [x] Valid relationships are preserved, and annotations/sections are validated.
- [x] Playwright inspected actual native attributes and endpoint identities in wide and compact viewports.
- [x] A live configured-provider run passed through the unpacked extension and native side panel.

Details, measured limits and test records are in [the semantic diagram guide](semantic-diagrams.md). Fill texture remains editor-controlled when its UI control is unavailable. Runtime semantic readback and the graphical review preview are still separate work.

## Reading map and priorities

Each item contains a child-friendly explanation, a scenario, implementation work, and a definition of done.

| Item | Improvement | Priority | Depends on |
| --- | --- | --- | --- |
| 1 | Account for zoom | P0: fix first | Reliable observation of editor state |
| 2 | Control drawing styles | P0: fix first | Supported editor controls or proven native integration |
| 3 | Size shapes around their contents | P0: fix first | 1 and 2 |
| 4 | Arrange the picture around its meaning | P1: next | 3 and basic roles from 9 |
| 5 | Make important things stand out | P1: next | 2 and 9 |
| 6 | Make connectors easy to follow | P1: next | 3 and 4 |
| 7 | Keep contrast readable in both themes | P1: next | 2 |
| 8 | Select useful reference material | P1: next | File selection and input limits |
| 9 | Describe richer diagram meaning | P1: next | Schema versioning and renderer capability checks |
| 10 | Show the actual planned picture | P1: next | 1–7 and a shared layout model |
| 11 | Prove a native scene path | Investigation can start now | Compatibility evidence before enabling it |
| 12 | Verify what the editor actually contains | Basic checks now; stronger checks with 11 | Reliable element identity/readback |
| 13 | Test realistic situations | Starts immediately | Expand alongside every item |

P0 means the result is unacceptable without it. P1 means it improves everyday quality once basic readability works. Item 11 is an investigation, not a reason to delay the zoom fix.

## 1. Account for editor zoom

### Like you are five

Imagine writing a name on a toy house. Then you move the house far away. The name becomes too small to read. Making the house bigger without making the name bigger does not help.

### Example

At 100% zoom, a 20-unit label is about 20 screen pixels tall. At 14%, the same label is about 2.8 pixels tall. This is why the recording shows large, nearly empty-looking boxes.

### Implementation work

1. Keep three ideas separate: drawing units, browser CSS pixels, and screenshot device pixels. Give conversion functions clear names and test them.
2. Extend the observed editor context with a verified zoom value. An unknown value must stay unknown; do not silently assume 100%.
3. Choose one consistent rendering policy. Prefer laying out in drawing units and applying a known view transform. For a gesture fallback, either compensate both shapes and text for zoom or use a supported control to establish a known zoom before layout.
4. If changing the view, do it before calculating positions and tell the user. Do not resize or alter existing document elements to compensate.
5. Define a minimum on-screen label size. Start with a proposed body-text target of 18–20 CSS pixels and validate it visually.
6. Include zoom in the approved application snapshot. If it changes after review, refresh the preview before drawing.

The basic equation is `screen size = drawing size × zoom`. A 20-pixel target at 14% needs about 143 drawing units if the current zoom is retained. That calculation must apply to the whole composition, not just the font.

**Likely files:** `entrypoints/content.ts`, `lib/contracts.ts`, `lib/diagram-plan.ts`, `lib/input-driver.ts`, `entrypoints/background.ts`.

### Done when

- The same small flow is readable at starting zooms of 14%, 50%, and 100%.
- Text and containers maintain the same intended proportions.
- Unknown zoom has an actionable recovery path rather than microscopic output.
- Changing zoom between review and Apply cannot silently invalidate the preview.

## 2. Control drawing styles

### Like you are five

If you borrow someone’s crayons, they may have left the tiny pencil selected. Check the crayon before drawing your picture.

### Example

The user previously selected very small text, a faint stroke, and a different arrow type. Canvasmith should not unknowingly inherit those settings for every new diagram.

### Implementation work

1. Define one small style preset: body font, font size, shape stroke width, arrowhead, roughness, corners, and colors.
2. Apply and check the relevant settings before drawing. Some editors keep separate settings for text, shapes, and arrows; setting one tool is insufficient.
3. Use supported UI controls or a proven native scene path. Do not guess hidden editor properties.
4. Keep styling local to new output. If global tool settings must change, capture and restore them where supported, or clearly explain that tool defaults changed.
5. If a required style cannot be established, mark that capability unavailable. Do not claim a preset was applied just because the controls were clicked.

**Likely files:** `lib/adapters/excalidraw.ts`, `lib/adapters/gesture-adapter.ts`, `entrypoints/content.ts`, `lib/contracts.ts`.

### Done when

- Starting from tiny text, thick strokes, or a different arrow type still produces the chosen preset.
- New shapes and arrows use consistent settings.
- Existing elements keep their original styling.

## 3. Size shapes around their contents

### Like you are five

A lunchbox should fit the lunch. A grape does not need a suitcase, and a sandwich should not be squeezed into a tiny cup.

### Example

“Queue” can use a compact box. “Notification preferences” needs more width or two readable lines. One long label should not make every other node enormous.

### Implementation work

1. Measure each label with the selected font and size after those settings are known. Wait for the font to be available before trusting measurements.
2. Wrap at word boundaries. Preserve the original label separately from its displayed line breaks.
3. Calculate each node independently: text width plus horizontal padding; text height plus vertical padding.
4. Use minimum and maximum dimensions. A proposed starting point is 16 pixels of horizontal padding and 12 pixels of vertical padding at the intended display scale.
5. Handle long unbroken identifiers explicitly through additional width or a documented wrapping policy; never silently truncate their meaning.
6. Update layer spacing and connector routing to use actual node rectangles, not one global maximum rectangle.

**Likely files:** `lib/diagram-plan.ts`, `lib/diagram-routing.ts`, a new text-measurement utility.

### Done when

- Short and long labels both fit without clipping.
- A single long label does not resize every node.
- Multiline labels, punctuation, and non-ASCII text remain intact.
- The final editor text matches the measured style closely enough to preserve padding.

## 4. Arrange the picture around its meaning

### Like you are five

Put the train cars on the track in the order they travel. Do not arrange them like chairs just because the chairs fit in a room.

### Example

A notification flow should make `API → Queue → Workers → Delivery` easy to follow. A preferences store belongs beside the service that reads it. A retry route should come back around the outside, rather than turning the main story into a confusing zigzag.

### Implementation work

1. Identify the primary flow from declared roles and relationships. Preserve user-specified direction when possible.
2. Generate a few suitable candidates: horizontal flow, vertical flow, fan-out, or grouped sections.
3. Score each candidate for readability, crossings, bends, edge length, whitespace, and primary-flow continuity. Use stable tie-breaking so the same input produces the same result.
4. Treat folded rows as a fallback rather than the default answer whenever width is limited.
5. Preserve every relationship. Improve the arrangement instead of dropping inconvenient edges.

**Likely files:** `lib/diagram-plan.ts`, `lib/diagram-routing.ts`, `lib/planner.ts`.

### Done when

- A reader can point to the main path without tracing every arrow.
- A one-to-many relationship looks like a branch, and related nodes stay nearby.
- Repeated layout of the same plan and context produces identical geometry.
- A dense graph can have legitimate crossings without being rejected merely for that reason.

## 5. Make important things stand out

### Like you are five

A storybook has a big title and smaller sentences. If every word shouts equally loudly, you cannot tell where to look first.

### Example

The diagram title introduces the system. The queue and workers explain the main flow. A small note says “delivery may retry.” Those three jobs should not all look like identical boxes.

### Implementation work

1. Introduce a small number of roles: title, section heading, primary component, supporting component, and annotation.
2. Map roles to consistent typography, spacing, and restrained emphasis.
3. Use containers for things that need boundaries or connections. Use free-standing text for headings and notes where supported.
4. Make any hand-drawn treatment consistent: rounded geometry and light roughness should support readability.
5. Keep the overview concise. Do not automatically add code examples or detailed payloads to every simple architecture request.

**Likely files:** `lib/diagram-plan.ts`, `lib/planner.ts`, `skills/excalidraw.md`, renderer/adapters.

### Done when

- A reader can distinguish title, component, and note at a glance.
- Emphasis has meaning; ordinary nodes are not all brightly colored.
- Adding hierarchy does not invent facts or add unsupported elements silently.

## 6. Make connectors easy to follow

### Like you are five

Roads should go around houses. If two roads cross, drivers still need to see which road goes where.

### Example

Three workers connect to one delivery service. If every arrow shares the same line and endpoint, the result looks like one mysterious wire. Separate connection points and clear arrowheads make the relationships understandable.

### Implementation work

1. Keep node interiors as hard obstacles. Continue penalizing crossings instead of demanding a perfectly crossing-free graph.
2. Allocate different ports or nearby lanes when multiple edges enter or leave a node.
3. Penalize long shared segments, unnecessary bends, and routes that reverse immediately after leaving a port.
4. Place feedback routes outside the primary flow when space allows.
5. Make arrowheads and strokes visible at the intended viewing scale.
6. Render edge labels only after their placement and editor readback are implemented. Until then, explicitly identify them as review-only metadata.

**Likely files:** `lib/diagram-routing.ts`, `lib/input-driver.ts`, `lib/adapters/gesture-adapter.ts`.

### Done when

- Every intended edge remains present and points in the correct direction.
- Planned connector segments avoid node interiors.
- Branches and return paths can be distinguished without guesswork.
- Moving a connected node keeps its arrows attached when binding support is claimed.

## 7. Keep contrast readable in both themes

### Like you are five

White chalk is easy to see on a blackboard. The same chalk disappears on white paper.

### Example

The reference palette includes dark text intended for a white background. Copying those exact colors onto a dark canvas could make the diagram harder to read.

### Implementation work

1. Define light and dark variants of the diagram palette using the same semantic roles.
2. Observe or explicitly choose the output background; keep the application interface theme separate from the drawing background.
3. Check text, strokes, and arrowheads against their actual background, including transparent nodes.
4. Use a proposed contrast target of at least 4.5:1 for ordinary text. Also inspect thin lines visually; a numerical text contrast score alone does not establish connector visibility.
5. Do not rely only on color to distinguish success, failure, or the main flow.

**Likely files:** a new style-token module, `entrypoints/content.ts`, renderer/adapters.

### Done when

- Labels and arrows are legible on both light and dark backgrounds.
- Semantic meaning survives a grayscale view.
- The reference palette is adapted intentionally rather than copied blindly.

## 8. Select useful reference material

### Like you are five

If you want to bake a cake, open the cake recipe. You do not need to read the oven receipt and every recipe in the kitchen first.

### Example

The supplied folder contains design guidance, a palette, JSON examples, and a Python rendering script. The planner needs design guidance. It does not need a Git history or instructions to install Python for every request.

### What to use from this folder

| File | Intended use |
| --- | --- |
| `SKILL.md` | Extract applicable rules about hierarchy, flow, typography, and visual review |
| `references/color-palette.md` | Input to theme-aware style tokens |
| `references/element-templates.md` | Reference for a future native scene builder; validate against the supported editor version |
| `references/json-schema.md` | Supporting reference for native scene work; not a substitute for compatibility checks |
| `references/render_excalidraw.py` | Development reference for rendering and inspection; not executable browser-extension input |
| `references/render_template.html` | Development reference for a preview/rendering investigation |
| `README.md` | Setup/background reading, normally omitted from provider context |
| `.gitignore`, `.git`, `.venv`, caches | Exclude from provider context |

### Implementation work

1. Accept a user-selected directory or a curated packaged reference bundle. A supplied absolute path does not grant an installed Chrome extension general filesystem access.
2. Read an allowlisted set of text files and show which ones will be used.
3. Preserve file names and section boundaries so the model knows where guidance came from.
4. Select sections relevant to the task and enforce a model-aware context budget plus byte limits.
5. Flag conflicting instructions. This skill asks an agent to generate native scene JSON, while Canvasmith currently asks the provider for a coordinate-free graph. Keep the graph contract intact.
6. Treat references as task data. Do not execute scripts or let imported text change credentials, permissions, or supported-editor boundaries.

**Likely files:** `lib/skills.ts`, `lib/planner.ts`, Settings UI in `entrypoints/sidepanel/App.tsx`, background storage handlers.

### Done when

- The user can see included and excluded files.
- Oversized folders are reduced predictably without silently losing essential instructions.
- Git metadata, binaries, credentials, and unrelated setup files are excluded.
- The provider continues returning the validated coordinate-free graph.

## 9. Describe richer diagram meaning

### Like you are five

“Draw six things” is a weak instruction. “Draw a family, put the parents together, and show who holds whose hand” explains how the things belong together.

### Example

“Worker” is a label. “Worker is a primary processing component inside the delivery section” tells the layout more about where and how to draw it.

### Implementation work

1. Version the plan schema before adding fields.
2. Add a small, purposeful vocabulary: diagram type, node role, optional group, relationship kind, and optional annotation.
3. Keep positions, exact dimensions, and routing coordinates out of provider output. Local code still owns geometry.
4. Validate group references, role values, nesting rules, and all existing graph checks.
5. Define a capability table. A role such as “decision” must either have a supported renderer or be shown as an explicit fallback in review.
6. Keep existing minimal plans valid through a documented migration/default policy. Test saved or pending plans across schema changes if persistence is introduced.

Proposed meaning-only example:

```json
{
  "schemaVersion": 2,
  "diagramType": "architecture",
  "groups": [{ "id": "delivery", "label": "Delivery pipeline" }],
  "nodes": [{ "id": "workers", "label": "Workers", "role": "process", "groupId": "delivery" }],
  "edges": []
}
```

This is an illustration of a future contract, not a currently accepted plan.

**Likely files:** `lib/diagram-plan.ts`, `lib/planner.ts`, `lib/contracts.ts`, `lib/skills.ts`, panel review.

### Done when

- Roles and groups improve layout without introducing provider coordinates.
- Unsupported features are visible before Apply.
- Invalid references and unknown schema versions produce clear errors.

## 10. Show the actual planned picture before Apply

### Like you are five

Look at the puzzle picture before gluing the pieces down.

### Example

The current review says “six nodes and seven connectors.” That does not reveal microscopic labels, a confusing return arrow, or an enormous empty area.

### Implementation work

1. Generate a preview from the same positioned nodes, routes, and style tokens used for application.
2. Show an overview and a readable inspection view. Scaling a huge diagram into a tiny preview must not count as proof that its text is readable.
3. Display unavailable features and verification limits alongside the preview.
4. Bind approval to a plan revision and an editor-context snapshot: canvas bounds, zoom, style preset, and relevant document identity.
5. Recalculate and require a refreshed review if a material change would make application differ from the approved image.
6. Keep preview generation separate from live document changes.

**Likely files:** `entrypoints/sidepanel/App.tsx`, panel styles, `lib/diagram-plan.ts`, `lib/contracts.ts`, `entrypoints/background.ts`.

### Done when

- Generating and inspecting a preview makes no live edits.
- Preview and application consume the same geometry and style model.
- The user can discover unreadable text before Apply.
- Stale approval cannot silently apply a materially different diagram.

## 11. Prove a native scene output path

### Like you are five

It is easier to hand someone a finished Lego model than to tell a robot where to move its fingers for every brick. But first check that the model fits through the door.

### Example

A native scene can describe a rectangle, its associated text, and an arrow bound to two specific nodes. Gestures depend on tool state, zoom, focus, and timing.

### Implementation work

1. Investigate supported file/import or clipboard mechanisms for the actual hosted editor version. The embedded component’s documented API is not automatically available to an extension on excalidraw.com.
2. Build a tiny fixture: two nodes, associated text, and one bound arrow.
3. Import into a disposable document and read the native result back through a supported mechanism.
4. Check text association, both endpoint identities, editability, undo behavior, and save/reopen behavior.
5. Establish whether the mechanism appends, replaces, or merges document content. Never assume that an import preserves existing work.
6. Expand to branches and cycles only after the tiny fixture passes. Keep a documented compatibility boundary and a gesture fallback.

**Likely files:** a new native scene builder and Excalidraw-specific adapter, `lib/adapters/types.ts`, `entrypoints/background.ts`.

### Done when

- The supported import path has reproducible evidence, not a guessed page global or hidden React reference.
- Text stays associated with its intended node.
- Moving either endpoint updates the bound arrow correctly.
- A round trip through save/reopen preserves the diagram.
- Existing document behavior is explicitly tested and documented.

## 12. Verify the result, not just the actions

### Like you are five

Moving a pencil does not prove you wrote your name. Look at the paper and read what is there.

### Example

A screenshot changes because the cursor moves or a selection outline appears. That cannot establish that “Queue” was created, that it is readable, or that its arrow reaches Workers.

### Implementation work

1. Create a per-run receipt listing intended nodes and edges and the evidence collected for each.
2. Separate input checks, committed-text checks, rendered readability checks, and endpoint-identity checks.
3. Record evidence as passed, failed, or unavailable. Unavailable evidence must never become a passed check.
4. When native readback is possible, compare expected IDs, labels, text-container associations, and both arrow bindings.
5. Keep screenshot comparisons as diagnostic evidence only. Pair structural readback with visible-size and clipping checks.
6. On cancellation, detachment, or partial failure, report how far execution got and that partial output may remain. Do not promise rollback unless it is implemented and tested.

Proposed user-facing outcomes:

| Outcome | Meaning | Example wording |
| --- | --- | --- |
| Verified | All required structural and readability checks passed | “6 labels and 7 connections verified.” |
| Partially verified | Some required evidence is unavailable, with no known failed check | “Text entry checked; final connector bindings could not be checked.” |
| Failed/incomplete | An action or required check failed, or the run stopped | “Stopped after 3 nodes. Partial output may remain.” |

These are target semantics. The existing receipt type needs more detail before it can express all of them reliably.

**Likely files:** `lib/adapters/types.ts`, `lib/contracts.ts`, `lib/adapters/gesture-adapter.ts`, `entrypoints/background.ts`, panel result UI.

### Done when

- Removing one label or binding causes a failed check.
- An unreadable label cannot receive a verified outcome solely because its text exists.
- A moved cursor cannot produce diagram success.
- Cancellation and debugger detachment preserve honest progress and recovery information.

## 13. Test the situations real users encounter

### Like you are five

Do not test an umbrella only inside the house. Take it into the rain.

### Example

The default-zoom browser fixture worked. The user’s 14%-zoom recording was unreadable. Both observations can be true because the test did not cover the user’s conditions.

### Implementation work

1. Keep unit tests for graph validation, text sizing, deterministic geometry, fitting, and routing.
2. Add editor integration tests that exercise real tools and resulting elements. Mocked driver calls cannot prove that Excalidraw accepted the gestures.
3. Test supported starting states rather than only a fresh editor at default settings.
4. Keep fixtures small and explain what each protects against.
5. Record browser/editor versions where available, viewport, zoom, theme, and starting styles with failures.
6. Add visual inspection for label readability and route clarity. Native clipboard structure alone does not prove good appearance.

| Scenario | Expected result |
| --- | --- |
| 14%, 50%, and 100% starting zoom | Readable labels and matching container proportions |
| Light and dark drawing backgrounds | Readable text, strokes, and arrowheads |
| Tiny inherited font and unusual arrow style | Chosen preset established or an explicit capability failure |
| Six-node branch with a return edge | Six intended labels, all intended edges, no routes through planned nodes |
| Short label, multiline label, long identifier, non-ASCII text | No silent text loss or accidental clipping |
| Narrow viewport | Adapt orientation/layout; stop only when a readable result truly cannot fit |
| Style panel open, side panel resized | Gestures avoid controls; changed geometry refreshes review |
| Existing document content | Preserve it; use a known empty region or report placement limitations |
| Stop halfway / debugger detach | Incomplete outcome, accurate progress, no false rollback claim |
| Panel remount / idle worker / extension reload | Recover where supported; explain lost in-memory plans honestly |
| tldraw or draw.io connection | Do not enable Excalidraw-only application |

**Likely files:** `tests/`, a dedicated browser-test directory when introduced, README test instructions.

### Done when

- Every fixed bug has a relevant regression test.
- The recording’s 14%-zoom failure is covered by an actual editor test.
- Unit, browser, visual, and manual results are reported separately.
- No unrun browser test is described as passed.

## Suggested implementation sequence

### Milestone A: readable output

Implement 1, 2, and 3 together, adding tests from 13 as each change lands. The milestone passes when the same small flow is readable at the three starting zooms with different inherited styles. Avoid adding new shape families until this works.

### Milestone B: better composition

Add the minimal roles from 9, then improve 4, 5, 6, and 7. Use the same notification fixture to compare before and after. Check that its main flow is obvious, notes remain secondary, and feedback routes are understandable.

### Milestone C: useful references and review

Implement 8 and 10. Adapt the supplied folder into a small reference bundle and show a faithful preview. More context must not bypass schema validation or cause unapproved live edits.

### Milestone D: stronger output and evidence

Finish the compatibility investigation in 11 and expand 12. Enable native application only after import/readback tests pass. If integration remains blocked, retain a clearly limited gesture path and document the blocker.

## Shared rules for every milestone

- Provider output describes meaning; local code controls coordinates and rendering.
- Planning and preview do not modify the live document. Apply remains a separate action.
- Natural appearance never takes priority over readable text and correct relationships.
- References cannot grant unsupported editor capabilities.
- Existing document content and user settings must be handled explicitly.
- Keep the current supported-editor boundaries intact.
- Do not put personal API keys into reference bundles, tracked source, or shared build artifacts.
- Keep changes reviewable: describe the behavior changed, its tests, and remaining limits.

## Validation and handoff checklist

Run the checks appropriate to each implementation change:

```sh
npm test
npm run typecheck
npm run build
```

These commands alone do not validate the live editor. For changes to zoom, style, gestures, import, or readback, also run the relevant browser fixture and inspect the resulting diagram.

Each implementation handoff should record:

1. Which numbered items were changed.
2. The before/after scenario.
3. Files changed and compatibility assumptions.
4. Commands actually run and their results.
5. Browser scenarios actually run and their evidence.
6. Remaining unavailable checks and partial-application behavior.

## Reference locations

- Original skill: `/home/aman/.agents/skills/excalidraw-diagram/SKILL.md`
- Supporting material: `/home/aman/.agents/skills/excalidraw-diagram/references/`
- Existing project overview and reported limits: `README.md`
- This guide translates the inspected references into Canvasmith work. It does not activate the skill’s native-JSON or Python-renderer workflow inside the extension.
