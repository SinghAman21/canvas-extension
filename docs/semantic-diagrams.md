# Meaningful layout and visual hierarchy

Implemented for guide items 4 and 5. This extends the readable-output path without replacing it with provider-generated coordinates or raw editor JSON.

## What the user sees

A primary sequence reads in one direction. Supporting dependencies sit beside the components that use them. A title introduces the picture. Optional section headings and dashed structural outlines identify responsibilities. Notes are free-standing text. One explicitly emphasized component receives a blue background and stronger stroke; ordinary components stay neutral.

The review lists roles, importance, relationship kinds and declared sections before Apply. Styling does not add components, relationships or technical claims to the requested graph.

## Coordinate-free plan contract

Existing minimal plans remain valid. New plans may declare `schemaVersion: 2` and these optional fields:

| Field | Accepted values | Meaning |
| --- | --- | --- |
| Node `role` | `process`, `store`, `external`, `annotation` | What the item represents |
| Node `importance` | `primary`, `normal`, `supporting` | Intended visual emphasis |
| Node `sectionId` | A declared section ID | Responsibility/group membership |
| Edge `kind` | `primary`, `secondary`, `feedback` | Normal sequence, side dependency or return path |
| `sections` | Up to four `{id, title}` objects | Labeled visual regions |

Unknown versions, duplicate/unknown sections, invalid endpoints and self/duplicate edges fail validation. An annotation cannot be an edge endpoint: it is supporting text, not a process component. Section IDs use the same restricted identifier alphabet as nodes. No provider coordinates or raw styling attributes are used. The original node labels remain separate from display line breaks.

Only the first node explicitly marked `primary` receives the focal accent if the provider marks several. A minimal legacy plan with no importance metadata remains neutral rather than acquiring invented emphasis.

## Local visual vocabulary

All elements remain editable native editor objects. Required controls are read back through the public UI; unavailable required controls fail explicitly.

| Meaning | Stroke | Width | Line | Roughness | Corners/background | Text |
| --- | --- | --- | --- | --- | --- | --- |
| Ordinary component | Neutral black | 2 | Solid | Artist / 1 | Rounded, transparent | Centered 20px |
| Focal component | Neutral black | 4 | Solid | Artist / 1 | Rounded, light blue | Centered 20px, more padding |
| Supporting component | Neutral gray | 1 | Dashed | Architect / 0 | Rounded, transparent | Centered 20px |
| Primary relationship | Neutral black | 2 | Solid | Artist / 1 | Routed sharp vertices | Destination arrowhead |
| Secondary relationship | Neutral gray | 1 | Dashed | Architect / 0 | Routed sharp vertices | Destination arrowhead |
| Feedback relationship | Blue | 1 | Dotted | Architect / 0 | Outer return route | Destination arrowhead |
| Diagram title | Neutral black | — | — | Font appearance | No container | Left-aligned 28px |
| Section heading | Blue | — | — | Font appearance | No container | Left-aligned 20px |
| Annotation | Neutral gray | — | — | Font appearance | No container | Left-aligned 20px |
| Section outline | Neutral gray | 1 | Dashed | Architect / 0 | Sharp structural polyline, transparent | Separate heading |

Opacity remains 100% so supporting text does not become faint. Colors provide emphasis alongside stroke and geometry, not as the only signal. Full light/dark palette reconciliation remains guide item 7.

Background color is configured and verified. Fill **texture** is checked when its control exists, and otherwise remains the editor's current texture. The tested hosted UI does not expose that control in the inspected workflows; the extension therefore does not promise a particular hatch/solid texture. It does not use hidden editor state to set one.

A section outline is a native closed `line`, not a rectangle container. This is deliberate: a large enclosing rectangle can capture arrow bindings intended for its children. Section outlines provide visual grouping, not an atomic editor group that moves all children together.

## Deterministic composition

1. Validate the graph and semantic references.
2. Identify feedback edges separately from dependency ranking; retain every edge.
3. Select a stable longest primary path. Explicit primary/secondary/feedback relationships guide the choice. A supporting node is not promoted onto the inferred spine unless the edge explicitly requests it.
4. Generate horizontal and vertical spine candidates. Keep primary components aligned and place side dependencies near the average positions of their connected owners.
5. Generate section candidates, ordering members by the primary path. Also consider dependency-layer and folded-row fallbacks.
6. Measure actual labels and decorations with the loaded editor font. Preserve individual node dimensions, add focal padding, reserve title/header space and the debugger-banner allowance.
7. Reject geometry that clips, overlaps unrelated section regions, or lacks space for a heading. An annotation is an obstacle for routes, even though it has no container.
8. Route every edge. Aligned unobstructed nodes get direct two-point arrows. Other paths use the rectilinear visibility grid. Feedback routes use outer-facing ports rather than retracing the primary segment.
9. Score every feasible composition using primary-flow continuity, bends, route length, crossings and side-dependency distance. Primary-flow detours carry a larger penalty than secondary detours. Stable candidate order breaks ties.
10. Apply the best geometry only after user review. No valid edge is silently discarded to improve appearance.

This is a bounded heuristic for small diagrams, not a guarantee of an optimal graph embedding. Crossings remain a cost rather than a reason to reject an otherwise drawable graph. Unreadable size/actual fit failures still stop before application.

## Editor-specific routing constraint

A mouse click near an unrelated node can make Excalidraw finish a multi-point arrow early. Routing therefore keeps intermediate **turn clicks** outside the inspected binding halo (36px minimum), uses outward routing channels, and places final endpoint probes slightly inside their intended shapes. Travel can pass a node without placing a bend click near it. Source/target stub direction is checked so simplification does not leave an unsafe click vertex. Ports and bend clearances are covered by unit and native-scene browser checks.

Do not use Ctrl-modified intermediate clicks as a shortcut: in the tested editor that can disable existing endpoint bindings. That attempted approach was rejected during development.

## Rendering order

1. Create free-standing titles, section headings and annotations.
2. Draw section structural outlines with transparent defaults.
3. Create component rectangles and associated text, resetting body typography after free-standing headings.
4. Draw primary, secondary and return connectors with their semantic style.
5. Clear selection handles and report the actual verification level.

Text-first ordering and non-container section lines prevent headings from becoming bound container labels. Each shape/arrow style is configured after deselecting existing content. Tool defaults change as disclosed in review; existing diagram elements are not restyled.

## Tests and evidence

- `npm test`: graph/schema, deterministic composition, grouping, role/edge styling decisions and safe bend clicks.
- `npm run typecheck` and `npm run build`: static checks and the production extension bundle.
- `CHROME_PATH=/usr/bin/google-chrome npm run test:e2e`: real hosted-editor gesture checks at wide and native-side-panel-sized viewports, plus existing zoom/style regression cases. `e2e/semantic-diagram.spec.ts` reads native scene text, font sizes, colors, stroke styles, widths, roughness, corners and exact arrow endpoint IDs; screenshots are inspected separately.
- `npm run test:live`: opt-in headed check with the unpacked extension, native side panel and real provider request. It incurs provider usage. It checks the title, section headings, node labels and exact bindings. See README for setup.

Test artifacts are local and ignored by Git. Runtime receipts remain **partially verified**: stronger native clipboard readback is performed by tests, not automatically by the extension on every Apply.

## Files to change when extending this design

- `lib/visual-semantics.ts`: bounded style vocabulary and primary-flow classification.
- `lib/semantic-layout.ts`: semantic/group candidates, decoration bounds and composition score.
- `lib/diagram-plan.ts`: validated graph contract and integration with existing layout candidates.
- `lib/diagram-routing.ts`: obstacle avoidance, return ports and safe click vertices.
- `lib/excalidraw-ui.ts`: checked full/compact editor controls and font measurement.
- `lib/adapters/gesture-adapter.ts`: native text/outline/node/connector rendering order.
- `lib/planner.ts`, `skills/excalidraw.md`: provider guidance about meaning, without geometry.

Remaining work includes a faithful graphical preview, automatic semantic readback, broader theme/locale/version coverage and native atomic groups. Those are separate from these completed layout/hierarchy changes.

## Recorded verification

On 14 November 2026:

- `npm test`: 46 tests passed, including section fitting at a native side-panel width and wrapped-title clearance above section headings.
- `npm run typecheck` and `npm run build`: passed.
- The full hosted-editor Playwright suite passed nine scenarios; the three semantic/section scenarios were rerun successfully after the focal-contrast adjustment.
- `npm run test:live` passed through the actual unpacked extension, native side panel and configured Groq model. The final run contained six declared component labels, a 28px title and six arrows with the exact intended source/target IDs. Earlier live runs also exercised section headings and structural outlines. The final screenshot was inspected at a 1030 × 824 viewport using Chromium 158.0.8127.18.
- The runtime still reports partial verification; these stronger readback assertions belong to the tests.
