import { maintainPanelConnection } from '../../lib/panel-connection'
import { useEffect, useRef, useState } from 'react'
import {
  ArrowDown, ArrowUp, Check, CheckCircle2, CircleStop, Command, KeyRound,
  Eye, EyeOff, HelpCircle, Link2, LoaderCircle, MousePointer2, Play, Save, Settings2, Sparkles, Unplug, X
} from 'lucide-react'
import {
  PROTOCOL_VERSION, makeRequest,
  type BackgroundEvent, type ConnectionStatus, type PlanReply, type ProviderSettings,
  type RuntimeResponse
} from '../../lib/contracts'
import type { DiagramPlanSummary } from '../../lib/diagram-plan'
import { usePanelStore } from './store'

const CHAT_KEY = 'canvasmith-chat-session'
const providerOptions: Array<{ id: ProviderSettings['provider']; label: string }> = [
  { id: 'groq', label: 'Groq' },
  { id: 'openai', label: 'OpenAI' },
  { id: 'anthropic', label: 'Anthropic' },
  { id: 'google', label: 'Google' },
  { id: 'xai', label: 'xAI' }
]
type Turn = { id: string; prompt: string; tabId?: number; planId?: string; plan?: DiagramPlanSummary; error?: string; working?: boolean }
type SavedChat = { turns: Turn[]; prompt: string; selectedPlanId?: string; appliedPlanId?: string; failedExecution?: boolean }

async function request<T>(kind: Parameters<typeof makeRequest>[0], payload?: unknown): Promise<T> {
  const response = await chrome.runtime.sendMessage(makeRequest(kind, payload)) as RuntimeResponse<T>
  if (!response?.ok) throw new Error(response?.error.message ?? 'The extension did not respond.')
  return response.value
}

function PlanCard({ turn, number, selected, applied, failedExecution, disabled, canApply, onSelect, onApply }: {
  turn: Turn; number: number; selected: boolean; applied: boolean; failedExecution: boolean; disabled: boolean; canApply: boolean
  onSelect(): void; onApply(): void
}) {
  const plan = turn.plan!
  const labels = new Map(plan.nodes.map(node => [node.id, node.label]))
  return <article className={`plan-card ${selected ? 'selected' : ''}`}>
    <div className="plan-topline"><span className="plan-number">PLAN {String(number).padStart(2, '0')}</span>{applied && <span className="applied-badge"><Check size={13} /> {failedExecution ? 'Attempted' : 'Executed'}</span>}</div>
    <h3>{plan.title}</h3>
    <div className="plan-meta"><span>{plan.nodeCount} steps</span><span className="meta-dot" /><span>{plan.edgeCount} connections</span></div>
    <div className="flow-preview" aria-label="Plan flow">
      {plan.nodes.slice(0, 5).map((node, index) => <span className="flow-item" key={node.id}>{index > 0 && <span className="flow-arrow">→</span>}<span className="flow-node">{node.label}</span></span>)}
      {plan.nodes.length > 5 && <span className="more-nodes">+{plan.nodes.length - 5} more</span>}
    </div>
    <details className="plan-details"><summary>Read full plan <ArrowDown size={14} /></summary>
      {Boolean(plan.sections?.length) && <div className="detail-block"><strong>Sections</strong><p>{plan.sections!.map(section => section.title).join(' · ')}</p></div>}
      <div className="detail-block"><strong>Steps</strong><ol>{plan.nodes.map(node => <li key={node.id}>{node.label}{node.role && <small>{node.role}</small>}</li>)}</ol></div>
      <div className="detail-block"><strong>Connections</strong>{plan.edges.length ? <ul>{plan.edges.map((edge, index) => <li key={`${edge.from}-${edge.to}-${index}`}>{labels.get(edge.from)} → {labels.get(edge.to)}{edge.label && <small>{edge.label}</small>}</li>)}</ul> : <p>No connections in this plan.</p>}</div>
    </details>
    <div className="plan-footer">
      <button className={`select-plan ${selected ? 'is-selected' : ''}`} onClick={onSelect} disabled={disabled || applied} aria-pressed={selected}>{selected ? <><CheckCircle2 size={16} /> Selected</> : 'Choose this plan'}</button>
      {selected && !applied && <button className="button primary execute-button" onClick={onApply} disabled={disabled || !canApply}><Play size={15} fill="currentColor" />Execute</button>}
    </div>
  </article>
}

function SettingsPanel({ onClose }: { onClose(): void }) {
  const settings = usePanelStore(state => state.settings)
  const setSettings = usePanelStore(state => state.setSettings)
  const setError = usePanelStore(state => state.setError)
  const [provider, setProvider] = useState(settings.provider)
  const [model, setModel] = useState(settings.model)
  const [apiKey, setApiKey] = useState('')
  const [showApiKey, setShowApiKey] = useState(false)
  const [cursorVisible, setCursorVisible] = useState(settings.cursorVisible)
  const [saving, setSaving] = useState(false)

  async function save() {
    setSaving(true); setError(undefined)
    try {
      const value = await request<ProviderSettings>('SAVE_SETTINGS', { provider, model, apiKey, cursorVisible })
      setSettings(value); setApiKey(''); onClose()
    } catch (error) { setError(error instanceof Error ? error.message : String(error)) }
    finally { setSaving(false) }
  }

  async function forget() {
    try { setSettings(await request<ProviderSettings>('FORGET_KEY')); setApiKey('') }
    catch (error) { setError(error instanceof Error ? error.message : String(error)) }
  }

  return <main className="settings-page">
    <div className="sheet-head"><div><span className="eyebrow">Preferences</span><h2>Settings</h2></div><button className="icon-button" onClick={onClose} aria-label="Close settings"><X size={19} /></button></div>
    <p className="settings-intro">Choose the model that creates your plans. Settings are kept in this browser session.</p>
    <div className="settings-group">
      <fieldset className="provider-field"><legend>Provider</legend><div className="provider-options">{providerOptions.map(option =>
        <label className={`provider-option ${provider === option.id ? 'active' : ''}`} key={option.id}>
          <input type="radio" name="provider" value={option.id} checked={provider === option.id} onChange={() => { setProvider(option.id); setModel(option.id === 'groq' ? 'openai/gpt-oss-120b' : ''); setApiKey(''); setShowApiKey(false) }} />
          <span>{option.label}</span>
        </label>
      )}</div></fieldset>
      <label htmlFor="model-id">Model ID</label><input id="model-id" value={model} onChange={event => setModel(event.target.value)} placeholder="Enter an exact model ID" />
      <label htmlFor="api-key">API key</label><div className="key-field"><KeyRound size={18} aria-hidden="true" /><input id="api-key" value={apiKey} onChange={event => setApiKey(event.target.value)} type={showApiKey ? 'text' : 'password'} autoComplete="off" spellCheck={false} placeholder={settings.hasApiKey && settings.provider === provider ? 'Replace saved key' : 'Enter API key'} /><button type="button" className="key-visibility" onClick={() => setShowApiKey(value => !value)} disabled={!apiKey} aria-label={showApiKey ? 'Hide API key' : 'Show API key'} title={showApiKey ? 'Hide API key' : 'Show API key'}>{showApiKey ? <EyeOff size={18} /> : <Eye size={18} />}</button></div>
      {settings.hasApiKey && settings.provider === provider && <p className="key-hint">Saved key ending in ••••{settings.keyHint}. Enter a new key to replace it.</p>}
      {settings.hasApiKey && settings.provider === provider && <button className="text-button" onClick={() => void forget()}>Forget saved key</button>}
    </div>
    <label className="cursor-setting"><span className="cursor-icon"><MousePointer2 size={18} /></span><span><strong>Show cursor on canvas</strong><small>Only show Canvasmith’s cursor while it works</small></span><input type="checkbox" checked={cursorVisible} onChange={event => setCursorVisible(event.target.checked)} /></label>
    <button className="button primary settings-save" onClick={() => void save()} disabled={saving || !model.trim()}>{saving ? <LoaderCircle className="spin" size={17} /> : <Check size={17} />}{saving ? 'Saving…' : 'Save settings'}</button>
    <p className="settings-footnote">Prompts are sent to your selected provider to create plans. Credentials stay in browser session storage.</p>
  </main>
}

export function App() {
  const status = usePanelStore(state => state.status)
  const settings = usePanelStore(state => state.settings)
  const busy = usePanelStore(state => state.busy)
  const prompt = usePanelStore(state => state.prompt)
  const error = usePanelStore(state => state.error)
  const { setStatus, setSettings, setBusy, setPrompt, setError } = usePanelStore()
  const [turns, setTurns] = useState<Turn[]>([])
  const [selectedPlanId, setSelectedPlanId] = useState<string>()
  const [appliedPlanId, setAppliedPlanId] = useState<string>()
  const [failedExecution, setFailedExecution] = useState(false)
  const [showSettings, setShowSettings] = useState(false)
  const [showHelp, setShowHelp] = useState(false)
  const [saved, setSaved] = useState(false)
  const bottomRef = useRef<HTMLDivElement>(null)
  const isRunning = ['reading-selection', 'planning-layout', 'drawing', 'verifying'].includes(status.stage)
  const planCount = turns.filter(turn => turn.plan).length
  const lastAppliedIndex = appliedPlanId ? turns.findIndex(turn => turn.planId === appliedPlanId) : -1

  useEffect(() => {
    let mounted = true
    void chrome.storage.session.get(CHAT_KEY).then(result => {
      const chat = result[CHAT_KEY] as SavedChat | undefined
      if (!mounted || !chat || !Array.isArray(chat.turns)) return
      setTurns(chat.turns.map(turn => ({ ...turn, working: false })))
      setPrompt(chat.prompt || '')
      setAppliedPlanId(chat.appliedPlanId)
      setFailedExecution(Boolean(chat.failedExecution))
      const appliedIndex = chat.appliedPlanId ? chat.turns.findIndex(turn => turn.planId === chat.appliedPlanId) : -1
      setSelectedPlanId(chat.selectedPlanId ?? [...chat.turns].slice(appliedIndex + 1).reverse().find(turn => turn.planId)?.planId)
      setSaved(true)
    })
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
    return () => { mounted = false; chrome.runtime.onMessage.removeListener(listener); closeConnection() }
  }, [setError, setPrompt, setSettings, setStatus])

  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }) }, [turns.length, turns.at(-1)?.planId])

  async function action(kind: 'CONNECT' | 'DISCONNECT' | 'STOP') {
    if (kind !== 'STOP' && usePanelStore.getState().busy) return
    setBusy(true); setError(undefined)
    try { await request(kind) }
    catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)) }
    finally { setBusy(false) }
  }

  async function sendPrompt() {
    const message = prompt.trim()
    if (!message || busy || isRunning) return
    if (!settings.hasApiKey || !settings.model) { setShowSettings(true); return }
    setBusy(true); setError(undefined)
    let connectedStatus = status
    try {
      if (!connectedStatus.connected) {
        connectedStatus = await request<ConnectionStatus>('CONNECT')
        setStatus(connectedStatus)
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
      setBusy(false)
      return
    }
    const id = crypto.randomUUID()
    const tabId = connectedStatus.tabId
    const context = turns.filter(turn => turn.plan).slice(-4).map(turn => {
      const plan = turn.plan!
      return `User: ${turn.prompt}\nPlan: ${plan.title}\nNodes: ${plan.nodes.map(node => `${node.id}=${node.label}`).join(', ')}\nConnections: ${plan.edges.map(edge => `${edge.from}->${edge.to}${edge.label ? ` (${edge.label})` : ''}`).join(', ')}`
    }).join('\n\n').slice(-7800)
    setTurns(previous => [...previous, { id, prompt: message, working: true }]); setPrompt(''); setSaved(false)
    try {
      const reply = await request<PlanReply>('PLAN_PROMPT', { prompt: message, context })
      setTurns(previous => previous.map(turn => turn.id === id ? { ...turn, working: false, tabId, planId: reply.id, plan: reply.summary } : turn))
      setSelectedPlanId(reply.id)
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : String(reason)
      setTurns(previous => previous.map(turn => turn.id === id ? { ...turn, working: false, error: message } : turn))
    } finally { setBusy(false) }
  }

  async function execute(planId: string) {
    setBusy(true); setError(undefined)
    try { await request('APPLY_PLAN', { planId }); setFailedExecution(false) }
    catch (reason) { setFailedExecution(true); setError(reason instanceof Error ? reason.message : String(reason)) }
    finally { setAppliedPlanId(planId); setSaved(false); setBusy(false) }
  }

  async function saveSession() {
    try {
      await chrome.storage.session.set({ [CHAT_KEY]: { turns: turns.map(({ working, ...turn }) => turn), prompt, selectedPlanId, appliedPlanId, failedExecution } satisfies SavedChat })
      setSaved(true)
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)) }
  }

  const editorName = status.editorId ? ({ excalidraw: 'Excalidraw', tldraw: 'tldraw', drawio: 'draw.io' })[status.editorId] : 'Editor'
  if (showSettings) return <><SettingsPanel onClose={() => setShowSettings(false)} />{error && <div className="error-banner" role="alert">{error}</div>}</>
  return <main className="app-shell">
    <header className="app-header">
      <div className="brand-mark"><Command size={20} strokeWidth={2.3} /></div>
      <div className="brand"><h1>Canvasmith<span className="brand-dot">.</span></h1><span>YOUR DIAGRAM COPILOT</span></div>
      <button className="icon-button help-trigger" onClick={() => setShowHelp(value => !value)} aria-label={showHelp ? 'Close workflow tip' : 'Open workflow tip'} aria-expanded={showHelp} title="How to get a better plan"><HelpCircle size={19} /></button>
      <button className="icon-button settings-trigger" onClick={() => setShowSettings(true)} aria-label="Open settings" title="Settings"><Settings2 size={19} /></button>
    </header>

    {showHelp && <aside className="workflow-tip" aria-label="How to get a better plan">
      <div><strong>Get a better plan</strong><button className="tip-close" onClick={() => setShowHelp(false)} aria-label="Close workflow tip"><X size={16} /></button></div>
      <ol><li>Write your preferences in a note or chat.</li><li>Describe the diagram you want.</li><li>Use them to write a clear prompt, then paste it here.</li><li>Read the plan and iterate with follow-up details.</li></ol>
    </aside>}

    <div className="top-bar">
      <div className="site-state"><span className={`status-light ${status.connected ? 'online' : ''}`} /><span>{status.connected ? `Connected to ${editorName}` : 'No site connected'}</span></div>
      <button className={`connect-button ${status.connected ? 'connected' : ''}`} disabled={busy || isRunning} onClick={() => void action(status.connected ? 'DISCONNECT' : 'CONNECT')}>{status.connected ? <><Unplug size={15} /> Disconnect</> : <><Link2 size={15} /> Connect</>}</button>
    </div>

    {error && <div className="error-banner" role="alert"><span>{error}</span><button onClick={() => setError(undefined)} aria-label="Dismiss error"><X size={16} /></button></div>}

    <section className="conversation" aria-label="Conversation">
      {turns.length === 0 && <div className="welcome">
        <div className="welcome-orb"><Sparkles size={24} /></div>
        <span className="eyebrow">START WITH AN IDEA</span>
        <h2>What should we <em>make?</em></h2>
        <p>Describe a diagram. Refine it in conversation, explore each plan, then execute the one you like.</p>
        <div className="welcome-hint"><span>Try asking</span><button onClick={() => { setPrompt('Create a login flow with MFA and a recovery path'); document.querySelector('textarea')?.focus() }}>“Create a login flow with MFA…” <ArrowUp size={14} /></button></div>
      </div>}
      {turns.map((turn, index) => <div className="turn" key={turn.id}>
        <div className="user-message"><span className="message-label">YOU</span><div className="message-bubble">{turn.prompt}</div></div>
        <div className="assistant-message"><div className="assistant-avatar"><Sparkles size={16} /></div><div className="assistant-content"><span className="message-label">CANVASMITH</span>
          {turn.working ? <div className="thinking"><LoaderCircle className="spin" size={16} /> Crafting your plan…</div> : turn.error ? <div className="turn-error">Couldn’t create this plan. {turn.error}</div> : turn.plan && turn.planId ? <><p className="assistant-intro">Here’s {index === 0 ? 'a plan based on your idea' : 'an updated plan with your changes'}.</p><PlanCard turn={turn} number={turns.slice(0, index + 1).filter(item => item.plan).length} selected={selectedPlanId === turn.planId} applied={appliedPlanId === turn.planId} failedExecution={failedExecution} disabled={busy || isRunning || (lastAppliedIndex >= 0 && index <= lastAppliedIndex)} canApply={status.connected && status.editorId === 'excalidraw' && status.tabId === turn.tabId} onSelect={() => { setSelectedPlanId(turn.planId); setSaved(false) }} onApply={() => void execute(turn.planId!)} /></> : null}
        </div></div></div>
      )}
      {appliedPlanId && <div className={`completion-note ${failedExecution ? 'failed' : ''}`}><CheckCircle2 size={18} /><span>{failedExecution ? 'Execution stopped. Inspect the editor before planning again.' : 'Plan executed. Review the result in your editor.'}</span></div>}
      <div ref={bottomRef} />
    </section>

    <div className="composer-dock">
      {(isRunning || status.stage === 'partial' || status.stage === 'error') && <div className="activity"><span>{status.detail}</span>{isRunning && <button onClick={() => void action('STOP')}><CircleStop size={15} /> Stop</button>}</div>}
      <div className="composer-box"><textarea aria-label="Message Canvasmith" maxLength={4000} value={prompt} onChange={event => { setPrompt(event.target.value); setSaved(false) }} onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); void sendPrompt() } }} placeholder={turns.length ? 'Add a detail or ask for a different plan…' : 'Describe the diagram you have in mind…'} rows={2} disabled={busy || isRunning} /><div className="composer-bottom"><span>{!settings.hasApiKey || !settings.model ? 'Send opens model setup' : !status.connected ? 'Send connects to the current editor' : 'Enter to send · Shift + Enter for a new line'}</span><button className="send-button" onClick={() => void sendPrompt()} disabled={!prompt.trim() || busy || isRunning} aria-label="Send message" title="Send message"><ArrowUp size={19} /></button></div></div>
      <div className="dock-footer"><span>{planCount ? `${planCount} plan${planCount === 1 ? '' : 's'} in this conversation` : 'Plan together. Create with confidence.'}</span><button onClick={() => void saveSession()} disabled={busy || isRunning} title="Keep this conversation for this browser session"><Save size={15} />{saved ? 'Saved' : 'Save session'}</button></div>
    </div>
  </main>
}
