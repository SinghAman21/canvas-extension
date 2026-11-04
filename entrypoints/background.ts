import * as v from 'valibot'
import { defineBackground } from 'wxt/utils/define-background'
import { createDrawingAdapter } from '../lib/adapters/registry'
import type { DrawingAdapter } from '../lib/adapters/types'
import {
  PROTOCOL_VERSION, panelRequestSchema,
  type BackgroundEvent, type ConnectionStatus, type ObservedContext,
  type ProviderSettings, type RuntimeResponse
} from '../lib/contracts'
import { CanvasmithError } from '../lib/errors'
import { CdpInputDriver } from '../lib/input-driver'
import { identifyEditor, isSupportedUrl } from '../lib/sites'

const SETTINGS_KEY = 'canvasmith-provider-settings'
type StoredSettings = { provider: ProviderSettings['provider']; model: string; apiKey?: string }

class ExtensionRuntime {
  private status: ConnectionStatus = {
    attached: false,
    mode: 'active-site',
    stage: 'idle',
    detail: 'Open a supported editor and attach the current tab.',
    supportedActions: []
  }
  private driver?: CdpInputDriver
  private adapter?: DrawingAdapter
  private abortController?: AbortController

  state() { return this.status }

  private publish(patch: Partial<ConnectionStatus>) {
    this.status = { ...this.status, ...patch }
    const event: BackgroundEvent = {
      protocolVersion: PROTOCOL_VERSION,
      target: 'panel', kind: 'STATE_CHANGED', payload: this.status
    }
    void chrome.runtime.sendMessage(event).catch(() => {})
  }

  private async observe(tabId: number): Promise<ObservedContext> {
    let response: { ok: boolean; value?: ObservedContext; error?: string }
    try {
      response = await chrome.tabs.sendMessage(tabId, { target: 'content', kind: 'OBSERVE_CONTEXT' })
    } catch {
      throw new CanvasmithError('target_lost', 'Canvasmith could not reach the editor. Reload the editor tab once, then attach again.')
    }
    if (!response?.ok || !response.value) throw new CanvasmithError('target_lost', response?.error ?? 'The editor canvas is not ready.')
    return response.value
  }

  async attach() {
    if (this.status.attached) return this.status
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
    if (!tab?.id || !isSupportedUrl(tab.url)) {
      throw new CanvasmithError('unsupported_page', 'Open excalidraw.com, tldraw.com, or app.diagrams.net in the active tab.')
    }
    const editorId = identifyEditor(tab.url)!
    const driver = new CdpInputDriver(tab.id, async event => {
      await chrome.tabs.sendMessage(tab.id!, { target: 'content', kind: 'CURSOR_EVENT', payload: event }).catch(() => {})
    })
    try {
      await driver.attach()
      const adapter = createDrawingAdapter(editorId, {
        driver,
        observe: () => this.observe(tab.id!),
        setStage: (stage, detail) => this.publish({ stage, detail })
      })
      await adapter.attach()
      this.driver = driver
      this.adapter = adapter
      this.publish({
        attached: true, tabId: tab.id, title: tab.title, url: tab.url, editorId,
        stage: 'idle', detail: `Attached to ${tab.title ?? editorId}.`, error: undefined,
        supportedActions: adapter.capabilities.operations
      })
      return this.status
    } catch (error) {
      await driver.detach()
      throw error
    }
  }

  async runFixture() {
    if (!this.adapter || !this.status.attached) throw new CanvasmithError('not_attached', 'Attach a supported editor first.')
    if (this.abortController) throw new CanvasmithError('run_in_progress', 'A run is already active.')
    const controller = new AbortController()
    this.abortController = controller
    const runId = crypto.randomUUID()
    this.publish({ runId, stage: 'reading-selection', detail: 'Starting the connection fixture.', error: undefined })
    try {
      const receipt = await this.adapter.runConnectionFixture(controller.signal)
      this.publish({
        stage: 'complete',
        detail: `Applied ${receipt.operations.length} real editor actions; verification is UI-only and undo takes multiple steps.`
      })
      return receipt
    } catch (error) {
      const stopped = controller.signal.aborted
      this.publish({
        stage: stopped ? 'stopped' : 'error',
        detail: stopped ? 'Stopped at an input boundary.' : 'The fixture stopped without claiming completion.',
        error: error instanceof Error ? error.message : String(error)
      })
      throw error
    } finally {
      this.abortController = undefined
    }
  }

  stop() {
    this.abortController?.abort()
    this.publish({ stage: 'stopped', detail: 'Stopping at the next input boundary.' })
  }

  async detach(detail = 'Detached from the editor.') {
    this.abortController?.abort()
    this.abortController = undefined
    await this.adapter?.dispose().catch(() => {})
    this.adapter = undefined
    const tabId = this.status.tabId
    await this.driver?.detach()
    this.driver = undefined
    if (tabId) void chrome.tabs.sendMessage(tabId, { target: 'content', kind: 'OVERLAY_CLEAR' }).catch(() => {})
    this.status = {
      attached: false, mode: 'active-site', stage: 'idle', detail,
      supportedActions: []
    }
    this.publish({})
  }

  onDebuggerDetach(tabId?: number) {
    if (!tabId || tabId !== this.status.tabId) return
    this.driver?.markDetached()
    this.driver = undefined
    this.adapter = undefined
    this.abortController?.abort()
    this.abortController = undefined
    this.status = {
      attached: false, mode: 'active-site', stage: 'error',
      detail: 'Chrome detached browser control.', error: 'Reconnect before sending more actions.',
      supportedActions: []
    }
    this.publish({})
  }

  async getSettings(): Promise<ProviderSettings> {
    const stored = (await chrome.storage.session.get(SETTINGS_KEY))[SETTINGS_KEY] as StoredSettings | undefined
    return {
      provider: stored?.provider ?? 'openai',
      model: stored?.model ?? '',
      hasApiKey: Boolean(stored?.apiKey)
    }
  }

  async saveSettings(payload: unknown) {
    const schema = v.object({
      provider: v.picklist(['openai', 'anthropic', 'google', 'groq', 'xai']),
      model: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(160)),
      apiKey: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(512)))
    })
    const next = v.parse(schema, payload)
    const previous = (await chrome.storage.session.get(SETTINGS_KEY))[SETTINGS_KEY] as StoredSettings | undefined
    await chrome.storage.session.set({
      [SETTINGS_KEY]: {
        provider: next.provider, model: next.model,
        apiKey: next.apiKey || previous?.apiKey
      } satisfies StoredSettings
    })
    return this.getSettings()
  }

  async forgetKey() {
    const stored = (await chrome.storage.session.get(SETTINGS_KEY))[SETTINGS_KEY] as StoredSettings | undefined
    if (stored) await chrome.storage.session.set({ [SETTINGS_KEY]: { provider: stored.provider, model: stored.model } })
    return this.getSettings()
  }
}

export default defineBackground(() => {
  const runtime = new ExtensionRuntime()
  void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true })

  chrome.debugger.onDetach.addListener(source => runtime.onDebuggerDetach(source.tabId))
  chrome.tabs.onRemoved.addListener(tabId => {
    if (runtime.state().tabId === tabId) void runtime.detach('The attached tab was closed.')
  })
  chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
    if (runtime.state().tabId === tabId && changeInfo.url) void runtime.detach('Navigation invalidated the editor connection.')
  })
  chrome.runtime.onConnect.addListener(port => {
    if (port.name !== 'canvasmith-panel') return
    port.onDisconnect.addListener(() => {
      if (runtime.state().attached) void runtime.detach('The side panel closed; browser control stopped.')
    })
  })
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (sender.id !== chrome.runtime.id) return
    const parsed = v.safeParse(panelRequestSchema, message)
    if (!parsed.success) return
    const request = parsed.output
    const respond = async (): Promise<RuntimeResponse> => {
      try {
        let value: unknown
        switch (request.kind) {
          case 'GET_STATE': value = runtime.state(); break
          case 'ATTACH': value = await runtime.attach(); break
          case 'DETACH': value = await runtime.detach(); break
          case 'RUN_FIXTURE': value = await runtime.runFixture(); break
          case 'STOP': value = runtime.stop(); break
          case 'GET_SETTINGS': value = await runtime.getSettings(); break
          case 'SAVE_SETTINGS': value = await runtime.saveSettings(request.payload); break
          case 'FORGET_KEY': value = await runtime.forgetKey(); break
        }
        return { ok: true, requestId: request.requestId, value }
      } catch (error) {
        return {
          ok: false, requestId: request.requestId,
          error: {
            code: error instanceof CanvasmithError ? error.code : 'internal_error',
            message: error instanceof Error ? error.message : String(error)
          }
        }
      }
    }
    void respond().then(sendResponse)
    return true
  })
})
