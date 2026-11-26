import type { LabelMeasurement } from '../lib/diagram-style'
import { observeEditor } from '../lib/editor-connection'
import { effectiveSettings } from '../lib/provider-defaults'
import * as v from 'valibot'
import { defineBackground } from 'wxt/utils/define-background'
import { createDrawingAdapter } from '../lib/adapters/registry'
import type { DrawingAdapter } from '../lib/adapters/types'
import { layoutDiagramPlan, summarizeDiagramPlan, type PositionedDiagramPlan } from '../lib/diagram-plan'
import { getPackagedSkill } from '../lib/skills'
import { planDiagram } from '../lib/planner'
import {
  PROTOCOL_VERSION, panelRequestSchema,
  type BackgroundEvent, type ConnectionStatus, type ObservedContext,
  type EditorId, type EditorSkillStatus, type ProviderSettings, type RuntimeResponse
} from '../lib/contracts'
import { CanvasmithError } from '../lib/errors'
import { CdpInputDriver } from '../lib/input-driver'
import { identifyEditor, isSupportedUrl } from '../lib/sites'

const SETTINGS_KEY = 'canvasmith-provider-settings'
const customSkillKey = (editorId: EditorId) => `canvasmith-custom-skill:${editorId}`
type StoredSettings = { provider: ProviderSettings['provider']; model: string; apiKey?: string; cursorVisible?: boolean }

class ExtensionRuntime {
  private status: ConnectionStatus = {
    connected: false,
    debuggerAttached: false,
    mode: 'active-site',
    stage: 'idle',
    detail: 'Open a supported editor and connect the current tab.',
    supportedActions: []
  }
  private driver?: CdpInputDriver
  private adapter?: DrawingAdapter
  private abortController?: AbortController
  private pendingPlan?: PositionedDiagramPlan
  private releasingDebugger = false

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
    return observeEditor(tabId)
  }

  async connect() {
    this.discardPlan()
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
    if (!tab?.id || !isSupportedUrl(tab.url)) {
      throw new CanvasmithError('unsupported_page', 'Open excalidraw.com, tldraw.com, or app.diagrams.net in the active tab.')
    }

    const context = await this.observe(tab.id)
    this.publish({
      connected: true,
      debuggerAttached: false,
      tabId: tab.id,
      title: tab.title,
      url: tab.url,
      editorId: context.editorId,
      stage: 'idle',
      detail: `Connected to ${tab.title ?? context.editorId}. Browser control is off until you run a test.`,
      error: undefined,
      supportedActions: ['createShape', 'setLabel', 'moveShape', 'connectShapes', 'select']
    })
    return this.status
  }

  private async releaseBrowserControl() {
    await this.adapter?.dispose().catch(() => {})
    this.adapter = undefined
    const driver = this.driver
    this.driver = undefined
    if (driver) {
      this.releasingDebugger = true
      try { await driver.detach() }
      finally { this.releasingDebugger = false }
    }
  }

  async runFixture() {
    if (!this.status.connected || !this.status.tabId || !this.status.editorId) {
      throw new CanvasmithError('not_attached', 'Connect to a supported editor before running the test.')
    }
    if (this.abortController) throw new CanvasmithError('run_in_progress', 'A run is already active.')

    const tabId = this.status.tabId
    const { cursorVisible } = await this.getSettings()
    const controller = new AbortController()
    const driver = new CdpInputDriver(tabId, async event => {
      if (cursorVisible) await chrome.tabs.sendMessage(tabId, { target: 'content', kind: 'CURSOR_EVENT', payload: event }).catch(() => {})
    })
    this.abortController = controller
    const runId = crypto.randomUUID()
    this.publish({ runId, stage: 'reading-selection', detail: 'Temporarily enabling browser control for the connection test.', error: undefined })
    try {
      await driver.attach()
      this.driver = driver
      this.publish({ debuggerAttached: true })
      const adapter = createDrawingAdapter(this.status.editorId, {
        driver,
        observe: () => this.observe(tabId),
        setStage: (stage, detail) => this.publish({ stage, detail })
      })
      this.adapter = adapter
      await adapter.attach()

      const receipt = await adapter.runConnectionFixture(controller.signal)
      this.publish({
        stage: 'complete',
        detail: 'Test actions completed. Inspect the editor: diagram content is not verified.',
        supportedActions: adapter.capabilities.operations
      })
      return receipt
    } catch (error) {
      const stopped = controller.signal.aborted && driver.isAttached
      this.publish({
        stage: stopped ? 'stopped' : 'error',
        detail: stopped ? 'Stopped at an input boundary.' : 'The fixture stopped without claiming completion.',
        error: error instanceof Error ? error.message : String(error)
      })
      throw error
    } finally {
      this.abortController = undefined
      await this.releaseBrowserControl()
      if (this.status.connected) this.publish({ debuggerAttached: false })
    }
  }

  private async customSkill(editorId: EditorId) {
    const stored = await chrome.storage.local.get(customSkillKey(editorId))
    const value = stored[customSkillKey(editorId)]
    return typeof value === 'string' ? value : null
  }

  async getEditorSkill(payload: unknown): Promise<EditorSkillStatus> {
    const request = v.parse(v.object({ editorId: v.picklist(['excalidraw', 'tldraw', 'drawio']) }), payload)
    const custom = await this.customSkill(request.editorId)
    return {
      editorId: request.editorId,
      packagedVersion: getPackagedSkill(request.editorId).match(/version:\s*([^\n]+)/i)?.[1] ?? 'bundled',
      hasCustomSkill: Boolean(custom),
      customSkillCharacters: custom?.length ?? 0
    }
  }

  async saveEditorSkill(payload: unknown): Promise<EditorSkillStatus> {
    const request = v.parse(v.object({
      editorId: v.picklist(['excalidraw', 'tldraw', 'drawio']),
      content: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(12000))
    }), payload)
    await chrome.storage.local.set({ [customSkillKey(request.editorId)]: request.content })
    return this.getEditorSkill({ editorId: request.editorId })
  }

  async removeEditorSkill(payload: unknown): Promise<EditorSkillStatus> {
    const request = v.parse(v.object({ editorId: v.picklist(['excalidraw', 'tldraw', 'drawio']) }), payload)
    await chrome.storage.local.remove(customSkillKey(request.editorId))
    return this.getEditorSkill({ editorId: request.editorId })
  }

  private planningGeneration = 0

  async planPrompt(payload: unknown) {
    if (this.status.stage === 'planning-layout' || this.abortController) throw new Error('A run is already active.')
    const generation = ++this.planningGeneration
    if (!this.status.connected || !this.status.tabId) {
      throw new CanvasmithError('not_attached', 'Connect to a supported editor before sending a prompt.')
    }
    const request = v.parse(v.object({ prompt: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(4000)) }), payload)
    const stored = (await chrome.storage.session.get(SETTINGS_KEY))[SETTINGS_KEY] as StoredSettings | undefined
    this.publish({ stage: 'planning-layout', detail: 'Requesting a structured diagram plan from the configured provider.', error: undefined, pendingPlan: undefined })
    this.pendingPlan = undefined
    try {
    const effective = effectiveSettings(stored)
    const plan = await planDiagram({ ...effective, hasApiKey: Boolean(effective.apiKey) }, request.prompt, this.status.editorId!, await this.customSkill(this.status.editorId!))
    if (generation !== this.planningGeneration) return
    const context = await this.observe(this.status.tabId)
    if (context.editorId === 'excalidraw') {
      this.publish({ detail: 'Preparing a readable layout: setting the editor view to 100% and measuring 20px labels. Existing shapes are unchanged.' })
      const prepared = await chrome.tabs.sendMessage(this.status.tabId, { target: 'content', kind: 'PREPARE_LAYOUT', nodes: plan.nodes,title:plan.title,sections:plan.sections }, { frameId: 0 }) as { ok: boolean; value?: {context: ObservedContext; measurements: Record<string, LabelMeasurement>}; error?: string }
      if (generation !== this.planningGeneration) return
      if (!prepared.ok || !prepared.value) throw new CanvasmithError('verification_failed', prepared.error ?? 'Could not prepare editor text and zoom.')
      this.pendingPlan = layoutDiagramPlan(plan, prepared.value.context.canvas, { measurements: prepared.value.measurements, context: prepared.value.context })
    } else this.pendingPlan = layoutDiagramPlan(plan, context.canvas)
    this.publish({
      stage: 'paused',
      detail: `Plan ready: ${this.pendingPlan.nodes.length} nodes and ${this.pendingPlan.edges.length} connectors. Review and apply it when ready. Excalidraw uses a 100% view and a 20px preset; Apply updates tool defaults without restyling existing shapes.`,
      pendingPlan: summarizeDiagramPlan(this.pendingPlan)
    })
    return summarizeDiagramPlan(this.pendingPlan)
    } catch (error) {
      if (generation !== this.planningGeneration) return
      this.publish({ stage: 'error', detail: 'Planning failed. Check provider settings or simplify your prompt, then try again.' })
      throw error
    }
  }

  discardPlan() {
    this.pendingPlan = undefined
    this.publish({ stage: 'idle', detail: 'Discarded the pending diagram plan.', pendingPlan: undefined })
  }

  async applyPlan() {
    if (!this.status.connected || !this.status.tabId || !this.status.editorId) {
      throw new CanvasmithError('not_attached', 'Connect to a supported editor before applying a plan.')
    }
    if (!this.pendingPlan) throw new CanvasmithError('plan_not_found', 'Send a prompt and review its plan before applying it.')
    if (this.status.editorId !== 'excalidraw') {
      throw new CanvasmithError('unsupported_editor_action', 'Applying AI-generated plans is currently validated only for Excalidraw. You can still use Test connection on this editor.')
    }
    if (this.abortController) throw new CanvasmithError('run_in_progress', 'A browser-input run is already active.')

    const tabId = this.status.tabId
    const plan = this.pendingPlan
    this.pendingPlan = undefined
    this.publish({ pendingPlan: undefined })
    const { cursorVisible } = await this.getSettings()
    const controller = new AbortController()
    const driver = new CdpInputDriver(tabId, async event => {
      if (cursorVisible) await chrome.tabs.sendMessage(tabId, { target: 'content', kind: 'CURSOR_EVENT', payload: event }).catch(() => {})
    })
    this.abortController = controller
    const runId = crypto.randomUUID()
    this.publish({ runId, stage: 'drawing', detail: 'Temporarily enabling browser control to apply the approved plan quickly.', error: undefined })
    try {
      await driver.attach()
      this.driver = driver
      this.publish({ debuggerAttached: true })
      const adapter = createDrawingAdapter('excalidraw', {
        driver,
        observe: () => this.observe(tabId),
        setStage: (stage, detail) => this.publish({ stage, detail })
      })
      this.adapter = adapter
      await adapter.attach()
      if (!adapter.applyDiagramPlan) throw new CanvasmithError('unsupported_editor_action', 'This editor does not support applying structured plans.')

      const receipt = await adapter.applyDiagramPlan(plan, controller.signal)
      this.pendingPlan = undefined
      this.publish({
        stage: receipt.verified === 'verified' ? 'complete' : 'partial',
        detail: receipt.changed ? 'Drawing actions completed; visual changes observed. Partially verified: text entry checked; committed labels and arrow bindings are unverified. Inspect the editor before continuing.' : 'Drawing actions ended without confirmed visual changes. Inspect the editor before retrying.',
        pendingPlan: undefined
      })
      return receipt
    } catch (error) {
      const stopped = controller.signal.aborted && driver.isAttached
      this.publish({
        stage: stopped ? 'stopped' : 'error',
        detail: stopped ? 'Stopped at an input boundary. Partial output may remain; no rollback was performed.' : 'The plan was not applied completely. Partial output may remain; no rollback was performed.',
        error: error instanceof Error ? error.message : String(error)
      })
      throw error
    } finally {
      this.abortController = undefined
      await this.releaseBrowserControl()
      if (this.status.connected) this.publish({ debuggerAttached: false })
    }
  }

  stop() {
    ++this.planningGeneration
    this.abortController?.abort()
    this.publish({ stage: 'stopped', detail: 'Stopping at the next input boundary.' })
  }

  async disconnect(detail = 'Disconnected from the editor.') {
    ++this.planningGeneration
    this.abortController?.abort()
    this.abortController = undefined
    const tabId = this.status.tabId
    await this.releaseBrowserControl()
    if (tabId) void chrome.tabs.sendMessage(tabId, { target: 'content', kind: 'OVERLAY_CLEAR' }).catch(() => {})
    this.pendingPlan = undefined
    this.status = {
      connected: false,
      debuggerAttached: false,
      mode: 'active-site', stage: 'idle', detail,
      supportedActions: []
    }
    this.publish({})
  }

  onDebuggerDetach(tabId?: number) {
    // releaseBrowserControl clears ownership before detaching. Ignore a delayed
    // onDetach event from that intentional release instead of publishing an error.
    if (this.releasingDebugger || !this.driver?.isAttached || !tabId || tabId !== this.status.tabId) return
    this.driver?.markDetached()
    this.driver = undefined
    this.adapter = undefined
    this.abortController?.abort()
    if (this.status.connected) {
      this.publish({
        debuggerAttached: false,
        stage: 'error',
        detail: 'Chrome detached browser control. The editor connection remains available.',
        error: 'Run the test again to re-enable browser control.'
      })
    }
  }

  async getSettings(): Promise<ProviderSettings> {
    const stored = (await chrome.storage.session.get(SETTINGS_KEY))[SETTINGS_KEY] as StoredSettings | undefined
    const { apiKey, ...settings } = effectiveSettings(stored)
    return { ...settings, hasApiKey: Boolean(apiKey) }
  }

  async saveSettings(payload: unknown) {
    const schema = v.object({
      provider: v.picklist(['openai', 'anthropic', 'google', 'groq', 'xai']),
      model: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(160)),
      apiKey: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(512))),
      cursorVisible: v.boolean()
    })
    const next = v.parse(schema, payload)
    const previous = (await chrome.storage.session.get(SETTINGS_KEY))[SETTINGS_KEY] as StoredSettings | undefined
    await chrome.storage.session.set({
      [SETTINGS_KEY]: {
        provider: next.provider, model: next.model,
        apiKey: next.apiKey || (previous?.provider === next.provider ? effectiveSettings(previous).apiKey : next.provider === 'groq' ? effectiveSettings().apiKey : undefined),
        cursorVisible: next.cursorVisible
      } satisfies StoredSettings
    })
    return this.getSettings()
  }

  async forgetKey() {
    const stored = (await chrome.storage.session.get(SETTINGS_KEY))[SETTINGS_KEY] as StoredSettings | undefined
    const settings = effectiveSettings(stored)
    await chrome.storage.session.set({ [SETTINGS_KEY]: { provider: settings.provider, model: settings.model, cursorVisible: settings.cursorVisible, apiKey: '' } })
    return this.getSettings()
  }
}

export default defineBackground(() => {
  const runtime = new ExtensionRuntime()
  void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true })

  chrome.debugger.onDetach.addListener(source => runtime.onDebuggerDetach(source.tabId))
  chrome.tabs.onRemoved.addListener(tabId => {
    if (runtime.state().tabId === tabId) void runtime.disconnect('The connected tab was closed.')
  })
  chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
    if (runtime.state().tabId === tabId && changeInfo.url) void runtime.disconnect('Navigation invalidated the editor connection.')
  })
  const panelPorts = new Set<chrome.runtime.Port>()
  let panelCloseTimer: ReturnType<typeof setTimeout> | undefined
  chrome.runtime.onConnect.addListener(port => {
    if (port.name !== 'canvasmith-panel') return
    panelPorts.add(port)
    if (panelCloseTimer) clearTimeout(panelCloseTimer)
    // Receiving messages keeps the MV3 worker alive; opening a port alone does not.
    port.onMessage.addListener(() => { /* heartbeat; no document action */ })
    port.onDisconnect.addListener(() => {
      panelPorts.delete(port)
      if (panelPorts.size) return
      // Allow React Strict Mode remounts and transient port reconnections.
      panelCloseTimer = setTimeout(() => {
        if (!panelPorts.size && runtime.state().debuggerAttached) runtime.stop()
      }, 2000)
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
          case 'CONNECT': value = await runtime.connect(); break
          case 'DISCONNECT': value = await runtime.disconnect(); break
          case 'RUN_FIXTURE': value = await runtime.runFixture(); break
          case 'PLAN_PROMPT': value = await runtime.planPrompt(request.payload); break
          case 'APPLY_PLAN': value = await runtime.applyPlan(); break
          case 'DISCARD_PLAN': value = runtime.discardPlan(); break
          case 'STOP': value = runtime.stop(); break
          case 'GET_SETTINGS': value = await runtime.getSettings(); break
          case 'SAVE_SETTINGS': value = await runtime.saveSettings(request.payload); break
          case 'FORGET_KEY': value = await runtime.forgetKey(); break
          case 'GET_EDITOR_SKILL': value = await runtime.getEditorSkill(request.payload); break
          case 'SAVE_EDITOR_SKILL': value = await runtime.saveEditorSkill(request.payload); break
          case 'REMOVE_EDITOR_SKILL': value = await runtime.removeEditorSkill(request.payload); break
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
