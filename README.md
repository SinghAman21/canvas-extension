# Canvasmith extension spike

Chrome MV3 extension foundation for controlling the user's existing Excalidraw,
tldraw, or draw.io tab through `chrome.debugger` input. This first slice is a
connection/gesture spike, not an AI planner.

## Run it

```bash
npm install
npm run build
```

Load `.output/chrome-mv3` as an unpacked extension, open a supported editor,
click the Canvasmith toolbar icon, then use **Connect current tab**. Connecting
only verifies the editor and reads its visible context; it does not attach the
Chrome debugger. Use **Test connection** to run the fixture. Chrome shows its
normal debugger attachment banner only while the fixture sends real browser input,
and Canvasmith detaches when that run finishes.

The fixture intentionally performs real editor gestures. Stop or disconnect before
switching documents. Selectors and shortcuts are capability probes and should be
revalidated against the tested public-site build before release.

## Prompt planning

For a connected tab, **Send** sends the prompt directly to the provider configured
in Settings and requires a session-only API key. Canvasmith validates the returned
JSON plan, then applies a deterministic local layout. Review the returned node and
connector counts before pressing **Apply**. Applying a generated plan is currently
validated only for Excalidraw; Canvasmith attaches the Chrome debugger only during
that approved browser-input operation and detaches when it finishes.

This milestone does not yet provide editor-native semantic readback, selection-aware
follow-up edits, import/export, save/reopen recovery, or cross-version browser
validation. A visible screenshot change is the only current execution verification.
