import type { VisualStyle } from '../lib/visual-semantics'
import { readEditorZoom, normalizeEditorZoom, measureEditorLabels, configureEditorStyle, finishEditorStyle, checkEditorLabel } from '../lib/excalidraw-ui'
import { defineContentScript } from 'wxt/utils/define-content-script'
import type { CursorEvent, EditorId, ObservedContext, Rect } from '../lib/contracts'
import { identifyEditor } from '../lib/sites'

type ContentMessage =
  | { target: 'content'; kind: 'OBSERVE_CONTEXT' }
  | { target: 'content'; kind: 'CHECK_LABEL'; expected?: string; fontSize?:number }
  | { target: 'content'; kind: 'PREPARE_LAYOUT'; nodes: Array<{id: string; label: string;role?:string}>;title?:string;sections?:Array<{id:string;title:string}> }
  | { target: 'content'; kind: 'CONFIGURE_STYLE'; tool: 'rectangle' | 'text' | 'arrow' | 'line';style?:VisualStyle }
  | { target: 'content'; kind: 'FINISH_STYLE' }
  | { target: 'content'; kind: 'CURSOR_EVENT'; payload: CursorEvent }
  | { target: 'content'; kind: 'OVERLAY_CLEAR' }

function rectOf(element: Element): Rect {
  const rect = element.getBoundingClientRect()
  return { x: rect.left, y: rect.top, width: rect.width, height: rect.height }
}

function largestVisible(elements: Element[]) {
  return elements
    .filter(element => {
      const rect = element.getBoundingClientRect()
      return rect.width > 320 && rect.height > 240
    })
    .sort((a, b) => {
      const ar = a.getBoundingClientRect(), br = b.getBoundingClientRect()
      return br.width * br.height - ar.width * ar.height
    })[0]
}

function findCanvas(editorId: EditorId) {
  const selectors: Record<EditorId, string[]> = {
    excalidraw: ['.excalidraw__canvas', '.excalidraw canvas', '.excalidraw'],
    tldraw: ['.tl-canvas', '.tl-container', '[data-testid="canvas"]'],
    drawio: ['.geDiagramContainer', '.geDiagramContainer svg', '#graph']
  }
  const elements = selectors[editorId].flatMap(selector => [...document.querySelectorAll(selector)])
  return largestVisible(elements)
}

function findControls() {
  const controls: ObservedContext['controls'] = []
  const elements = document.querySelectorAll('[aria-label], [title], [data-tooltip], [data-testid]')
  for (const element of elements) {
    const name = [
      element.getAttribute('aria-label'), element.getAttribute('title'),
      element.getAttribute('data-tooltip'), element.getAttribute('data-testid')
    ].find(Boolean)?.trim()
    if (!name || !/(rect|square|connect|arrow|select)/i.test(name)) continue
    const rect = element.getBoundingClientRect()
    if (rect.width < 8 || rect.height < 8 || rect.bottom < 0 || rect.right < 0) continue
    controls.push({ name, rect: rectOf(element) })
    if (controls.length >= 80) break
  }
  return controls
}

function observe(): ObservedContext {
  const editorId = identifyEditor(location.href)
  if (!editorId) throw new Error('This page is not a supported editor.')
  const canvas = findCanvas(editorId)
  if (!canvas) throw new Error('The editor canvas is not ready. Wait for it to load and retry.')
  const bounds = rectOf(canvas)
  const rect = { x: Math.max(0, bounds.x), y: Math.max(0, bounds.y), width: Math.min(innerWidth, bounds.x + bounds.width) - Math.max(0, bounds.x), height: Math.min(innerHeight, bounds.y + bounds.height) - Math.max(0, bounds.y) }
  const contextToken = [
    editorId, location.origin, location.pathname, performance.timeOrigin,
    // Viewport bounds are checked separately; browser banners can resize them.
  ].join(':')
  return {
    editorId,
    url: location.href,
    title: document.title,
    canvas: rect,
    viewport: { width: innerWidth, height: innerHeight, devicePixelRatio },
    controls: findControls(),
    zoom: editorId === 'excalidraw' ? readEditorZoom() : null,
    contextToken
  }
}

function createOverlay() {
  const host = document.createElement('canvasmith-overlay')
  host.setAttribute('aria-hidden', 'true')
  Object.assign(host.style, {
    all: 'initial', position: 'fixed', inset: '0', zIndex: '2147483647',
    pointerEvents: 'none', display: 'block'
  })
  const shadow = host.attachShadow({ mode: 'closed' })
  const style = document.createElement('style')
  style.textContent = `
    :host { pointer-events: none; }
    .cursor { position: fixed; width: 24px; height: 30px; opacity: 0; transform: translate3d(24px,24px,0);
      transition: opacity 120ms ease; will-change: transform; filter: drop-shadow(0 3px 5px #0b102033); }
    .cursor svg { display: block; overflow: visible; }
    .label { position: absolute; left: 22px; top: 17px; max-width: 220px; white-space: nowrap;
      overflow: hidden; text-overflow: ellipsis; padding: 5px 8px; border-radius: 8px;
      color: #fff; background: #26243d; font: 600 11px/1.2 ui-sans-serif, system-ui, sans-serif;
      box-shadow: 0 5px 20px #11132b33; opacity: 0; transition: opacity 120ms ease; }
    .cursor.active .label { opacity: 1; }
    .cursor.down { transform-origin: 2px 2px; }
    @media (prefers-reduced-motion: reduce) { .cursor, .label { transition: none; } }
  `
  const cursor = document.createElement('div')
  cursor.className = 'cursor'
  cursor.innerHTML = `<svg width="24" height="30" viewBox="0 0 24 30" fill="none"><path d="M2 2L21 17.5L12 19.3L7.4 27L2 2Z" fill="#7C5CFC" stroke="white" stroke-width="2" stroke-linejoin="round"/></svg><span class="label"></span>`
  shadow.append(style, cursor)
  document.documentElement.append(host)
  const label = cursor.querySelector<HTMLElement>('.label')!
  let labelTimer: number | undefined

  return {
    event(event: CursorEvent) {
      cursor.style.opacity = '1'
      cursor.style.transform = `translate3d(${event.x}px, ${event.y}px, 0)`
      cursor.classList.toggle('down', event.type === 'down')
      if (event.label) {
        label.textContent = event.label
        cursor.classList.add('active')
        clearTimeout(labelTimer)
        labelTimer = window.setTimeout(() => cursor.classList.remove('active'), 1100)
      }
    },
    clear() { cursor.style.opacity = '0'; cursor.classList.remove('active', 'down'); label.textContent = '' },
    remove() { clearTimeout(labelTimer); host.remove() }
  }
}

export default defineContentScript({
  matches: [
    'https://excalidraw.com/*',
    'https://tldraw.com/*',
    'https://www.tldraw.com/*',
    'https://app.diagrams.net/*'
  ],
  runAt: 'document_idle',
  main(ctx) {
    document.querySelectorAll('canvasmith-overlay').forEach(element => element.remove())
    const overlay = createOverlay()
    const listener = (message: ContentMessage, _sender: chrome.runtime.MessageSender, sendResponse: (response: unknown) => void) => {
      if (ctx.isInvalid) return
      if (!message || message.target !== 'content') return
      if (message.kind === 'CHECK_LABEL') {
        sendResponse({ ok: checkEditorLabel(message.expected,message.fontSize) })
        return
      }
      if (message.kind === 'PREPARE_LAYOUT' || message.kind === 'CONFIGURE_STYLE' || message.kind === 'FINISH_STYLE') {
        const run = async () => {
          if (identifyEditor(location.href) !== 'excalidraw') throw new Error('This action is Excalidraw-only.')
          if (message.kind === 'PREPARE_LAYOUT') {
            await normalizeEditorZoom()
            const measurements = await measureEditorLabels(message.nodes,message.title,message.sections)
            return { measurements, context: observe() }
          }
          if (message.kind === 'CONFIGURE_STYLE') return configureEditorStyle(message.tool,message.style)
          finishEditorStyle()
        }
        void run().then(value => sendResponse({ ok: true, value })).catch(error => sendResponse({ ok: false, error: error instanceof Error ? error.message : String(error) }))
        return true
      }
      if (message.kind === 'OBSERVE_CONTEXT') {
        try { sendResponse({ ok: true, value: observe() }) }
        catch (error) { sendResponse({ ok: false, error: error instanceof Error ? error.message : String(error) }) }
        return
      }
      if (message.kind === 'CURSOR_EVENT') overlay.event(message.payload)
      if (message.kind === 'OVERLAY_CLEAR') overlay.clear()
    }
    chrome.runtime.onMessage.addListener(listener)
    ctx.onInvalidated(() => {
      try { chrome.runtime.onMessage.removeListener(listener) } catch { /* extension context may already be gone */ }
      overlay.remove()
    })
  }
})
