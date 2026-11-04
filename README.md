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
click the Canvasmith toolbar icon, then use **Attach current tab**. Chrome shows
its normal debugger attachment banner while control is active.

The fixture intentionally performs real editor gestures. Stop or detach before
switching documents. Selectors and shortcuts are capability probes and should be
revalidated against the tested public-site build before release.
