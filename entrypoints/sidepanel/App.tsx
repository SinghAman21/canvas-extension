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
  const index = stageIndex(status.stage)
  const running = activeStages.includes(status.stage)
  return (
    <section className="card progress-card">
      <div className="section-title-row">
        <span className="eyebrow">Run progress</span>
        <span className={`run-state ${status.stage}`}>{status.stage.replace('-', ' ')}</span>
      </div>
      <div className="timeline">
        {stages.map((stage, itemIndex) => {
          const active = stage.id === status.stage
          const done = index > itemIndex || status.stage === 'complete'
          return (
            <div className={`timeline-item ${active ? 'active' : ''} ${done ? 'done' : ''}`} key={stage.id}>
              <span className="timeline-dot">
                {active && running ? <LoaderCircle size={13} /> : done ? '✓' : ''}
              </span>
              <span>{stage.label}</span>
            </div>
          )
        })}
      </div>
      <p className="detail">{status.detail}</p>
      {status.error && <p className="inline-error">{status.error}</p>}
    </section>
  )
}

function SkillChips({ editorId }: Pick<ConnectionStatus, 'editorId'>) {
  const [open, setOpen] = useState<string>()
  const skills = [
    { id: 'active-site', name: 'Active-site authoring', version: '0.1.0', reason: 'Restricts execution to verified browser gestures and visible editor controls.' },
    { id: 'editor', name: editorId ? `${editorId} guide` : 'Editor guide', version: '0.1.0', reason: editorId ? `Provides ${editorId}-specific shortcuts and capability limits.` : 'Loaded after the editor is detected.' }
  ]
  return (
    <section className="skill-section">
      <div className="section-title-row"><span className="eyebrow">Loaded instructions</span><span className="count">{skills.length}</span></div>
      <div className="skills">
        {skills.map(skill => (
          <button className={`skill-chip ${open === skill.id ? 'open' : ''}`} key={skill.id} onClick={() => setOpen(open === skill.id ? undefined : skill.id)}>
            <span className="skill-icon"><Bot size={14} /></span>
            <span className="skill-copy"><strong>{skill.name}</strong><small>v{skill.version}</small>{open === skill.id && <em>{skill.reason}</em>}</span>
            <ChevronDown size={14} />
          </button>
        ))}
      </div>
    </section>
  )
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
      setSettings(value); setApiKey('')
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
      <p className="muted">Credentials stay in extension session storage and disappear when the browser session ends.</p>
      <label>Provider<select value={provider} onChange={event => setProvider(event.target.value as ProviderSettings['provider'])}>
        <option value="openai">OpenAI</option><option value="anthropic">Anthropic</option><option value="google">Google</option><option value="groq">Groq</option><option value="xai">xAI</option>
      </select></label>
      <label>Exact model ID<input value={model} onChange={event => setModel(event.target.value)} placeholder="e.g. gpt-5.1" /></label>
      <label>API key<div className="key-field"><KeyRound size={15} /><input value={apiKey} onChange={event => setApiKey(event.target.value)} type="password" placeholder={settings.hasApiKey ? 'Key saved for this session' : 'Enter API key'} /></div></label>
      <label className="toggle-field"><input type="checkbox" checked={cursorVisible} onChange={event => setCursorVisible(event.target.checked)} />Show Canvasmith cursor while testing or applying</label>
      <div className="skill-import"><span>Editor skill{editorId ? ` · ${editorId}` : ''}</span>{editorId ? <><input type="file" accept=".md,.txt,text/markdown,text/plain" disabled={saving} onChange={event => void importSkill(event.target.files?.[0])} /><small>{skill?.hasCustomSkill ? `Custom skill loaded (${skill.customSkillCharacters} characters). It is sent only for ${editorId} plans.` : `Packaged ${editorId} skill v${skill?.packagedVersion ?? '1.0.0'} is active.`}</small>{skill?.hasCustomSkill && <button className="button secondary" onClick={() => void removeSkill()} disabled={saving}>Remove custom skill</button>}</> : <small>Connect an editor to import a scoped custom skill.</small>}</div>
      <div className="sheet-actions"><button className="button secondary" onClick={forget} disabled={!settings.hasApiKey}>Forget key</button><button className="button primary" onClick={save} disabled={saving || !model.trim()}>{saving ? 'Saving…' : 'Save session'}</button></div>
      <div className="notice"><ShieldCheck size={16} /><span>Prompts are sent directly to the selected provider only when you press Send. Credentials remain in session storage.</span></div>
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
    const port = chrome.runtime.connect({ name: 'canvasmith-panel' })
    const listener = (event: BackgroundEvent) => {
      if (event?.protocolVersion === PROTOCOL_VERSION && event.target === 'panel' && event.kind === 'STATE_CHANGED') setStatus(event.payload)
    }
    chrome.runtime.onMessage.addListener(listener)
    void Promise.all([request<ConnectionStatus>('GET_STATE'), request<ProviderSettings>('GET_SETTINGS')])
      .then(([nextStatus, nextSettings]) => { setStatus(nextStatus); setSettings(nextSettings) })
      .catch(reason => setError(reason instanceof Error ? reason.message : String(reason)))
    return () => { chrome.runtime.onMessage.removeListener(listener); port.disconnect() }
  }, [setError, setSettings, setStatus])

  const editorName = useMemo(() => status.editorId ? ({ excalidraw: 'Excalidraw', tldraw: 'tldraw', drawio: 'draw.io' })[status.editorId] : 'No editor', [status.editorId])

  async function action(kind: 'CONNECT' | 'DISCONNECT' | 'RUN_FIXTURE' | 'PLAN_PROMPT' | 'APPLY_PLAN' | 'DISCARD_PLAN' | 'STOP', payload?: unknown) {
    setBusy(true); setError(undefined)
    try { await request(kind, payload) }
    catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)) }
    finally { setBusy(false) }
  }

  return (
    <main>
      <header className="app-header">
        <div className="brand-mark"><MousePointer2 size={19} strokeWidth={2.5} /></div>
        <div className="brand"><h1>Canvasmith</h1><span>active-site preview</span></div>
        <button className="icon-button" onClick={() => setShowSettings(true)} aria-label="Open settings"><Settings2 size={18} /></button>
      </header>

      <section className="connection-card">
        <div className="connection-main">
          <span className={`connection-icon ${status.connected ? 'connected' : ''}`}>{status.connected ? <Link2 size={16} /> : <Unplug size={16} />}</span>
          <div className="connection-copy"><strong>{editorName}</strong><span title={status.title}>{status.connected ? status.title : 'Connect the current supported tab'}</span></div>
          <span className={`connection-pill ${status.connected ? 'connected' : ''}`}>{status.debuggerAttached ? 'Testing' : status.connected ? 'Connected' : 'Offline'}</span>
        </div>
        <div className="capabilities"><span>Browser input</span><i>·</i><span>{status.supportedActions.length ? `${status.supportedActions.length} actions` : 'Capabilities pending'}</span></div>
        <button className={`button ${status.connected ? 'secondary' : 'primary'} wide`} disabled={busy || isRunning} onClick={() => action(status.connected ? 'DISCONNECT' : 'CONNECT')}>
          {status.connected ? <><Unplug size={16} />Disconnect</> : <><Plug size={16} />Connect current tab</>}
        </button>
      </section>

      {error && <div className="error-banner"><span>{error}</span><button onClick={() => setError(undefined)}><X size={14} /></button></div>}

      <section className="composer card">
        <div className="composer-label"><span>Describe a diagram</span><small>{status.pendingPlan ? 'Review the generated plan before applying it.' : 'Plans are laid out locally and applied only after approval.'}</small></div>
        <textarea value={prompt} onChange={event => setPrompt(event.target.value)} placeholder="Create a login flow with MFA…" rows={3} disabled={busy || isRunning} />
        <div className="composer-actions">
          {isRunning ? (
            <button className="button danger" onClick={() => action('STOP')}><CircleStop size={16} />Stop safely</button>
          ) : (
            <button className="button secondary" onClick={() => action('RUN_FIXTURE')} disabled={!status.connected || busy}><Play size={16} />Test connection</button>
          )}
          <button className="button primary" onClick={() => action('PLAN_PROMPT', { prompt })} disabled={!status.connected || !settings.hasApiKey || busy || isRunning || Boolean(status.pendingPlan) || !prompt.trim()} title={settings.hasApiKey ? undefined : 'Save an API key in settings before sending a prompt.'}><Send size={16} />Send</button>
        </div>
        {status.pendingPlan && <div className="plan-review">
          <div><span className="eyebrow">Plan ready</span><strong>{status.pendingPlan.title}</strong><p>{status.pendingPlan.nodeCount} nodes · {status.pendingPlan.edgeCount} connectors · deterministic layout</p></div>
          <div className="plan-actions"><button className="button secondary" onClick={() => action('DISCARD_PLAN')} disabled={busy}><Trash2 size={15} />Discard</button><button className="button primary" onClick={() => action('APPLY_PLAN')} disabled={busy || status.editorId !== 'excalidraw'} title={status.editorId === 'excalidraw' ? undefined : 'Plan application is currently validated only for Excalidraw.'}><Check size={15} />Apply</button></div>
        </div>}
      </section>

      <Progress status={status} />
      <SkillChips editorId={status.editorId} />

      <footer><span>{settings.hasApiKey ? `${settings.provider} · ${settings.model}` : 'No model configured'}</span><span>MV3 · session {status.runId?.slice(0, 6) ?? 'idle'}</span></footer>
      {showSettings && <SettingsPanel editorId={status.editorId} onClose={() => setShowSettings(false)} />}
    </main>
  )
}
