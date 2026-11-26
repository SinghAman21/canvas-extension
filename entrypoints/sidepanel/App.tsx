import { maintainPanelConnection } from '../../lib/panel-connection'
import { useEffect, useMemo, useState } from 'react'
import {
  Bot, Check, ChevronDown, CircleStop, MousePointer2, KeyRound,
  Link2, LoaderCircle, Play, Plug, Send, Settings2, ShieldCheck, Trash2, Unplug, X
} from 'lucide-react'
import {
  PROTOCOL_VERSION, makeRequest,
  type BackgroundEvent, type ConnectionStatus, type EditorId, type EditorSkillStatus, type ProviderSettings,
  type RunStage, type RuntimeResponse
} from '../../lib/contracts'
import { packagedInstructionLayers } from '../../lib/skills'
import { usePanelStore } from './store'

const stages: Array<{ id: RunStage; label: string }> = [
  { id: 'reading-selection', label: 'Reading selection' },
  { id: 'planning-layout', label: 'Planning layout' },
  { id: 'drawing', label: 'Drawing' },
  { id: 'verifying', label: 'Verifying' }
]

const activeStages: RunStage[] = ['reading-selection', 'planning-layout', 'drawing', 'verifying']

async function request<T>(kind: Parameters<typeof makeRequest>[0], payload?: unknown): Promise<T> {
  const response = await chrome.runtime.sendMessage(makeRequest(kind, payload)) as RuntimeResponse<T>
  if (!response?.ok) throw new Error(response?.error.message ?? 'The extension runtime did not respond.')
  return response.value
}

function stageIndex(stage: RunStage) {
  if (stage === 'complete') return stages.length
  return stages.findIndex(item => item.id === stage)
}

function Progress({ status }: { status: ConnectionStatus }) {
  if (['idle', 'paused'].includes(status.stage)) return null
  return <section className="card progress-card" role="status" aria-live="polite">
    <h2>{status.stage === 'complete' ? 'Actions completed · inspect editor' : status.stage === 'stopped' ? 'Cancelled · inspect for partial changes' : status.stage.replaceAll('-', ' ')}</h2>
    <p>{status.detail}</p>{status.error && <p>{status.error}</p>}
  </section>
}

function SkillChips({ editorId }: Pick<ConnectionStatus, 'editorId'>) {
  const [skill, setSkill] = useState<EditorSkillStatus>()
  useEffect(() => {
    if (editorId) void request<EditorSkillStatus>('GET_EDITOR_SKILL', { editorId }).then(setSkill).catch(() => setSkill(undefined))
  }, [editorId])
  return <details className="card instructions"><summary>Planner instructions</summary>
    {packagedInstructionLayers(editorId).map(layer => <details key={layer.title}><summary>{layer.title} · packaged</summary><p>{layer.content}</p></details>)}
    <p>{editorId ? `Packaged ${editorId} skill: editor shortcuts and limitations.` : 'Connect to select the packaged editor skill.'}</p>
    <p>{skill?.hasCustomSkill ? `Custom ${editorId} skill active · ${skill.customSkillCharacters} characters. Remove it in Settings.` : 'No custom skill confirmed.'}</p>
    <p>The planner also receives the structured plan schema. Prompt and imported text go to your selected provider.</p>
  </details>
}

function SettingsPanel({ editorId, onClose }: { editorId?: EditorId; onClose(): void }) {
  const settings = usePanelStore(state => state.settings)
  const setSettings = usePanelStore(state => state.setSettings)
  const setError = usePanelStore(state => state.setError)
  const [provider, setProvider] = useState(settings.provider)
  const [model, setModel] = useState(settings.model)
  const [apiKey, setApiKey] = useState('')
  const [cursorVisible, setCursorVisible] = useState(settings.cursorVisible)
  const [skill, setSkill] = useState<EditorSkillStatus>()
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!editorId) { setSkill(undefined); return }
    void request<EditorSkillStatus>('GET_EDITOR_SKILL', { editorId }).then(setSkill).catch(error => setError(error instanceof Error ? error.message : String(error)))
  }, [editorId, setError])

  async function save() {
    setSaving(true); setError(undefined)
    try {
      const value = await request<ProviderSettings>('SAVE_SETTINGS', { provider, model, apiKey, cursorVisible })
      setSettings(value); setApiKey(''); onClose()
    } catch (error) { setError(error instanceof Error ? error.message : String(error)) }
    finally { setSaving(false) }
  }

  async function forget() {
    const value = await request<ProviderSettings>('FORGET_KEY')
    setSettings(value); setApiKey('')
  }

  async function importSkill(file?: File) {
    if (!editorId || !file) return
    setSaving(true); setError(undefined)
    try {
      const content = await file.text()
      const value = await request<EditorSkillStatus>('SAVE_EDITOR_SKILL', { editorId, content })
      setSkill(value)
    } catch (error) { setError(error instanceof Error ? error.message : String(error)) }
    finally { setSaving(false) }
  }

  async function removeSkill() {
    if (!editorId) return
    setSaving(true); setError(undefined)
    try { setSkill(await request<EditorSkillStatus>('REMOVE_EDITOR_SKILL', { editorId })) }
    catch (error) { setError(error instanceof Error ? error.message : String(error)) }
    finally { setSaving(false) }
  }

  return (
    <div className="settings-sheet">
      <div className="sheet-head"><div><span className="eyebrow">Configuration</span><h2>Model provider</h2></div><button className="icon-button" onClick={onClose} aria-label="Close settings"><X size={18} /></button></div>
      <p className="muted">Saved credentials stay in session storage. Local development builds may include a configured development key.</p>
      <label>Provider<select value={provider} onChange={event => { const next = event.target.value as ProviderSettings['provider']; setProvider(next); setModel(next === 'groq' ? 'openai/gpt-oss-120b' : ''); setApiKey('') }}>
        <option value="openai">OpenAI</option><option value="anthropic">Anthropic</option><option value="google">Google</option><option value="groq">Groq</option><option value="xai">xAI</option>
      </select></label>
      <label>Exact model ID<input value={model} onChange={event => setModel(event.target.value)} placeholder="e.g. openai/gpt-oss-120b" /></label>
      <label>API key<div className="key-field"><KeyRound size={15} /><input value={apiKey} onChange={event => setApiKey(event.target.value)} type="password" placeholder={settings.hasApiKey ? 'Key saved for this session' : 'Enter API key'} /></div></label>
      <label className="toggle-field"><input type="checkbox" checked={cursorVisible} onChange={event => setCursorVisible(event.target.checked)} />Show Canvasmith cursor while testing or applying</label>
      <div className="skill-import"><span>Editor skill{editorId ? ` · ${editorId}` : ''}</span>{editorId ? <><input aria-label="Import custom editor skill" type="file" accept=".md,.txt,text/markdown,text/plain" disabled={saving} onChange={event => void importSkill(event.target.files?.[0])} /><small>{skill?.hasCustomSkill ? `Custom skill loaded (${skill.customSkillCharacters} characters). It is sent only for ${editorId} plans.` : `Packaged ${editorId} skill is included in planning.`}</small>{skill?.hasCustomSkill && <button className="button secondary" onClick={() => void removeSkill()} disabled={saving}>Remove custom skill</button>}</> : <small>Connect an editor to import a scoped custom skill.</small>}</div>
      <div className="sheet-actions"><button className="button secondary" onClick={() => void forget().catch(reason => setError(String(reason)))} disabled={!settings.hasApiKey}>Forget key</button><button className="button primary" onClick={save} disabled={saving || !model.trim()}>{saving ? 'Saving…' : 'Save session'}</button></div>
      <div className="notice"><ShieldCheck size={16} /><span>Your prompt and imported skill text are sent to the selected provider when you create a plan. Saved credentials remain in session storage; development keys are included in the local build.</span></div>
    </div>
  )
}

export function App() {
  const status = usePanelStore(state => state.status)
  const settings = usePanelStore(state => state.settings)
  const busy = usePanelStore(state => state.busy)
  const prompt = usePanelStore(state => state.prompt)
  const error = usePanelStore(state => state.error)
  const { setStatus, setSettings, setBusy, setPrompt, setError } = usePanelStore()
  const [showSettings, setShowSettings] = useState(false)
  const isRunning = activeStages.includes(status.stage)

  useEffect(() => {
    const listener = (event: BackgroundEvent) => {
      if (event?.protocolVersion === PROTOCOL_VERSION && event.target === 'panel' && event.kind === 'STATE_CHANGED') setStatus(event.payload)
    }
    chrome.runtime.onMessage.addListener(listener)
    const closeConnection = maintainPanelConnection({
      open: () => chrome.runtime.connect({ name: 'canvasmith-panel' }),
      sync: async () => {
        const [nextStatus, nextSettings] = await Promise.all([request<ConnectionStatus>('GET_STATE'), request<ProviderSettings>('GET_SETTINGS')])
        setStatus(nextStatus); setSettings(nextSettings)
      },
      onError: reason => setError(reason instanceof Error ? reason.message : String(reason))
    })
    return () => { chrome.runtime.onMessage.removeListener(listener); closeConnection() }
  }, [setError, setSettings, setStatus])

  const editorName = useMemo(() => status.editorId ? ({ excalidraw: 'Excalidraw', tldraw: 'tldraw', drawio: 'draw.io' })[status.editorId] : 'No editor', [status.editorId])

  async function action(kind: 'CONNECT' | 'DISCONNECT' | 'RUN_FIXTURE' | 'PLAN_PROMPT' | 'APPLY_PLAN' | 'DISCARD_PLAN' | 'STOP', payload?: unknown) {
    if (kind !== 'STOP' && usePanelStore.getState().busy) return
    setBusy(true); setError(undefined)
    try { await request(kind, payload) }
    catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)) }
    finally { setBusy(false) }
  }

  if (showSettings) return <main><SettingsPanel editorId={status.editorId} onClose={() => setShowSettings(false)} />{error && <p role="alert">{error}</p>}</main>
  return (
    <main>
      <header className="app-header">
        <div className="brand-mark"><MousePointer2 size={19} strokeWidth={2.5} /></div>
        <div className="brand"><h1>Canvasmith</h1><span>Plan • review • apply</span></div>
        <button className="button secondary" disabled={busy || isRunning} onClick={() => setShowSettings(true)} aria-label="Open settings"><Settings2 size={18} />Settings</button>
      </header>

      <section className="connection-card">
        <div className="connection-main">
          <span className={`connection-icon ${status.connected ? 'connected' : ''}`}>{status.connected ? <Link2 size={16} /> : <Unplug size={16} />}</span>
          <div className="connection-copy"><strong>{editorName}</strong><span title={status.title}>{status.connected ? status.title : 'Connect the current supported tab'}</span></div>
          <span className={`connection-pill ${status.connected ? 'connected' : ''}`}>{status.debuggerAttached ? 'Browser control active' : status.connected ? 'Connected' : 'Offline'}</span>
        </div>
        <p>{status.connected ? 'Apply is available only in Excalidraw.' : 'Open Excalidraw, tldraw, or draw.io, then connect. Connecting does not change your document.'}</p>
        <button className={`button ${status.connected ? 'secondary' : 'primary'} wide`} disabled={busy || isRunning} onClick={() => action(status.connected ? 'DISCONNECT' : 'CONNECT')}>
          {status.connected ? <><Unplug size={16} />Disconnect</> : <><Plug size={16} />Connect current tab</>}
        </button>
      </section>

      {error && <div className="error-banner" role="alert"><span>{error}</span><button aria-label="Dismiss error" onClick={() => setError(undefined)}><X size={14} /></button></div>}

      {status.connected && (!settings.hasApiKey || !settings.model) && <section className="card instructions"><h2>Configure your provider</h2><p>Add an exact model ID and a session API key to create a plan.</p><button className="button primary" onClick={() => setShowSettings(true)}>Configure provider</button></section>}
      <section className="composer card">
        <div className="composer-label"><span>Describe a diagram</span><small>{status.pendingPlan ? 'Review the generated plan before applying it.' : 'Planning sets Excalidraw to 100% zoom for readable text. Apply remains separate.'}</small></div>
        <textarea aria-label="Describe a diagram" maxLength={4000} value={prompt} onChange={event => setPrompt(event.target.value)} placeholder="Create a login flow with MFA…" rows={3} disabled={busy || isRunning} />
        <div className="composer-actions">
          {isRunning ? (
            <button className="button danger" onClick={() => action('STOP')}><CircleStop size={16} />Stop safely</button>
          ) : (
            <span />
          )}
          <button className="button primary" onClick={() => action('PLAN_PROMPT', { prompt })} disabled={!status.connected || !settings.hasApiKey || !settings.model || busy || isRunning || Boolean(status.pendingPlan) || !prompt.trim()} title={settings.hasApiKey ? undefined : 'Save an API key in settings before sending a prompt.'}><Send size={16} />Create plan</button>
        </div>
        <p className="muted">{!status.connected ? 'Connect an editor first.' : !settings.hasApiKey || !settings.model ? 'Complete provider settings first.' : status.pendingPlan ? 'Apply or discard this plan before creating another.' : 'Describe your diagram, then create a plan. Nothing is drawn until you approve Apply.'}</p>
        {status.pendingPlan && <div className="plan-review">
          <div><span className="eyebrow">Plan ready</span><strong>{status.pendingPlan.title}</strong><p>{status.pendingPlan.nodeCount} nodes · {status.pendingPlan.edgeCount} connectors · deterministic layout</p></div>
          {Boolean(status.pendingPlan.sections?.length) && <p>Sections: {status.pendingPlan.sections!.map(s=>s.title).join(' · ')}</p>}
          <h3>Nodes in plan order</h3><ol>{status.pendingPlan.nodes.map(node => <li key={node.id}>{node.label} <small>({node.id}{node.role ? ` · ${node.role}` : ''}{node.importance ? ` · ${node.importance}` : ''})</small></li>)}</ol>
          <p className="muted">Visual hierarchy: blue emphasis marks the focal component; thin dashed connections mark secondary paths and dotted blue connections mark feedback. Titles and notes are free-standing. Edge labels are review-only. Background fill texture follows the editor when controls do not expose it. Text entry is checked; final labels and arrow bindings require visual inspection. Planning sets the view to 100%. Apply uses 20px hand-drawn text and updates drawing tool defaults. Existing elements keep their styles.</p><h3>Directed relationships</h3><ul>{status.pendingPlan.edges.map((edge, i) => <li key={i}>{status.pendingPlan!.nodes.find(n => n.id === edge.from)?.label} → {status.pendingPlan!.nodes.find(n => n.id === edge.to)?.label}{edge.kind ? ` · ${edge.kind}` : ''}{edge.label ? ` · ${edge.label}` : ''}</li>)}</ul>
          {!status.pendingPlan.edges.length && <p>No relationships.</p>}
          <p>Structure and viewport fit checked. Keep the editor zoom and canvas size unchanged after review. Final content still requires verification.</p>
          <p>{status.editorId === 'excalidraw' ? 'Apply changes the open Excalidraw document. Inspect labels and connections afterward.' : 'Planning only: applying to this editor is not supported.'}</p>
          <div className="plan-actions"><button className="button secondary" onClick={() => action('DISCARD_PLAN')} disabled={busy}><Trash2 size={15} />Discard</button><button className="button primary" onClick={() => action('APPLY_PLAN')} disabled={busy || status.editorId !== 'excalidraw'} title={status.editorId === 'excalidraw' ? undefined : 'Plan application is currently validated only for Excalidraw.'}><Check size={15} />Apply</button></div>
        </div>}
      </section>

      <Progress status={status} />
      <SkillChips editorId={status.editorId} />

      {status.connected && <details className="instructions"><summary>Connection diagnostic</summary><p>This optional test draws two rectangles and an arrow and moves shapes in your live document.</p><button className="button secondary" disabled={busy || isRunning || Boolean(status.pendingPlan)} onClick={() => action('RUN_FIXTURE')}>Draw test in editor</button></details>}
      <footer>{settings.hasApiKey ? `${settings.provider} · ${settings.model}` : 'No model configured'}</footer>
    </main>
  )
}
