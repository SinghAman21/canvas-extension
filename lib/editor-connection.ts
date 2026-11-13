import type { ObservedContext } from './contracts'
import { CanvasmithError } from './errors'
import { isSupportedUrl, identifyEditor } from './sites'

type ObservationResponse = { ok: boolean; value?: ObservedContext; error?: string }
export type EditorTransport = {
  request(tabId: number): Promise<ObservationResponse | undefined>
  tabUrl(tabId: number): Promise<string | undefined>
  inject(tabId: number): Promise<unknown>
}

const chromeTransport: EditorTransport = {
  request: tabId => chrome.tabs.sendMessage(tabId, { target: 'content', kind: 'OBSERVE_CONTEXT' }, { frameId: 0 }),
  tabUrl: async tabId => (await chrome.tabs.get(tabId)).url,
  inject: tabId => chrome.scripting.executeScript({
    target: { tabId, frameIds: [0] },
    files: ['content-scripts/content.js'],
    world: 'ISOLATED'
  })
}

// Share a recovery attempt so simultaneous observers cannot install duplicate listeners.
export function createEditorObserver(transport: EditorTransport = chromeTransport) {
  const recovering = new Map<number, Promise<void>>()
  async function recover(tabId: number) {
    const existing = recovering.get(tabId)
    if (existing) return existing
    const attempt = (async () => {
      const url = await transport.tabUrl(tabId)
      if (!isSupportedUrl(url) || new URL(url).protocol !== 'https:') {
        throw new CanvasmithError('unsupported_page', 'The tab navigated away from a supported HTTPS editor. Open the editor and connect again.')
      }
      await transport.inject(tabId)
    })()
    recovering.set(tabId, attempt)
    try { await attempt } finally { recovering.delete(tabId) }
  }
  return async (tabId: number): Promise<ObservedContext> => {
    let response: ObservationResponse | undefined
    try { response = await transport.request(tabId) } catch { /* missing receiver after install/reload */ }
    if (!response) {
      try {
        await recover(tabId)
        response = await transport.request(tabId)
      } catch (error) {
        if (error instanceof CanvasmithError) throw error
        const reason = error instanceof Error ? error.message : String(error)
        throw new CanvasmithError('target_lost', `Could not restore the editor connection: ${reason}. Check Chrome's extension site access for this editor, then connect again.`)
      }
    }
    // An editor-not-ready response is not a transport failure; do not reinject.
    if (!response?.ok || !response.value) throw new CanvasmithError('target_lost', response?.error ?? 'The editor did not respond after restoring its content script. Check extension site access, then reconnect.')
    if (identifyEditor(response.value.url) !== response.value.editorId) throw new CanvasmithError('unsupported_page', 'The editor returned an inconsistent identity. Connect again.')
    return response.value
  }
}

export const observeEditor = createEditorObserver()
