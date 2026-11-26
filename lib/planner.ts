import type { EditorId, ProviderSettings } from './contracts'
import { parseDiagramPlan, type DiagramPlan } from './diagram-plan'
import { CanvasmithError } from './errors'
import { buildPlannerInstruction } from './skills'

type ProviderCredentials = ProviderSettings & { apiKey?: string }

const planSchemaInstruction = `Return only a coordinate-free JSON graph: {"schemaVersion":2,"title":"concise title","sections":[{"id":"delivery","title":"Delivery"}],"nodes":[{"id":"queue","label":"Message Queue","role":"process","importance":"primary","sectionId":"delivery","shape":"rectangle"}],"edges":[{"from":"source","to":"queue","kind":"primary"}]}. Sections and semantic fields are optional. Roles: process, store, external, annotation. Importance: primary, normal, supporting. Mark at most one focal component primary; ordinary components remain normal. Edge kinds: primary for the main sequence, secondary for side dependencies, feedback for retries/returns. Annotations are optional unconnected free-standing notes, never connector endpoints. Use 1–12 nodes, at most 24 unique directed edges, and at most 4 sections only when useful. IDs start with a letter and contain only letters, digits, hyphens, underscores. Unique IDs, valid endpoints, no self edges. Favor a concise primary flow with only necessary branches. Do not invent capacities, API details or extra relationships. Do not emit coordinates, font sizes, colors or raw editor styles: local code controls layout and the semantic visual vocabulary. Edge labels are review metadata only.`


function extractJson(text: string) {
  const trimmed = text.trim()
  if (trimmed.startsWith('```')) {
    return trimmed.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')
  }
  return trimmed
}

async function readError(response: Response) {
  const text = (await response.text()).trim()
  return text ? text.slice(0, 500) : `${response.status} ${response.statusText}`
}

async function requestJson(url: string, init: RequestInit) {
  let response: Response
  try {
    response = await fetch(url, { ...init, signal: AbortSignal.timeout(60000) })
  } catch {
    throw new CanvasmithError('provider_request_failed', 'Canvasmith could not reach the configured AI provider.')
  }
  if (!response.ok) {
    throw new CanvasmithError('provider_request_failed', `The AI provider rejected the request: ${await readError(response)}`)
  }
  try {
    return await response.json() as unknown
  } catch {
    throw new CanvasmithError('provider_request_failed', 'The AI provider returned an unreadable response.')
  }
}

function requireConfiguration(settings: ProviderCredentials) {
  if (!settings.model.trim() || !settings.apiKey?.trim()) {
    throw new CanvasmithError('provider_not_configured', 'Set a model ID and API key in Canvasmith settings before sending a prompt.')
  }
  return { model: settings.model.trim(), apiKey: settings.apiKey.trim() }
}

async function requestOpenAiCompatible(endpoint: string, settings: ProviderCredentials, prompt: string, systemPrompt: string) {
  const { model, apiKey } = requireConfiguration(settings)
  const body = await requestJson(endpoint, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: prompt }
      ],
      response_format: { type: 'json_object' },
      temperature: 0.2
    })
  }) as { choices?: Array<{ message?: { content?: string } }> }
  const content = body.choices?.[0]?.message?.content
  if (!content) throw new CanvasmithError('provider_request_failed', 'The AI provider did not return a diagram plan.')
  return content
}

async function requestAnthropic(settings: ProviderCredentials, prompt: string, systemPrompt: string) {
  const { model, apiKey } = requireConfiguration(settings)
  const body = await requestJson('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
      'content-type': 'application/json'
    },
    body: JSON.stringify({
      model,
      max_tokens: 1200,
      temperature: 0.2,
      system: systemPrompt,
      messages: [{ role: 'user', content: prompt }]
    })
  }) as { content?: Array<{ type?: string; text?: string }> }
  const content = body.content?.find(part => part.type === 'text')?.text
  if (!content) throw new CanvasmithError('provider_request_failed', 'The AI provider did not return a diagram plan.')
  return content
}

async function requestGoogle(settings: ProviderCredentials, prompt: string, systemPrompt: string) {
  const { model, apiKey } = requireConfiguration(settings)
  const body = await requestJson(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.2, responseMimeType: 'application/json' }
    })
  }) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> }
  const content = body.candidates?.[0]?.content?.parts?.map(part => part.text ?? '').join('')
  if (!content) throw new CanvasmithError('provider_request_failed', 'The AI provider did not return a diagram plan.')
  return content
}

export async function planDiagram(settings: ProviderCredentials, prompt: string, editorId: EditorId, customSkill?: string | null): Promise<DiagramPlan> {
  const normalizedPrompt = prompt.trim()
  if (!normalizedPrompt) throw new CanvasmithError('invalid_plan', 'Describe the diagram you want to create before sending it.')

  const systemPrompt = `${buildPlannerInstruction(editorId, customSkill)}\n\n${planSchemaInstruction}`
  let content: string
  switch (settings.provider) {
    case 'openai': content = await requestOpenAiCompatible('https://api.openai.com/v1/chat/completions', settings, normalizedPrompt, systemPrompt); break
    case 'groq': content = await requestOpenAiCompatible('https://api.groq.com/openai/v1/chat/completions', settings, normalizedPrompt, systemPrompt); break
    case 'xai': content = await requestOpenAiCompatible('https://api.x.ai/v1/chat/completions', settings, normalizedPrompt, systemPrompt); break
    case 'anthropic': content = await requestAnthropic(settings, normalizedPrompt, systemPrompt); break
    case 'google': content = await requestGoogle(settings, normalizedPrompt, systemPrompt); break
  }

  try {
    return parseDiagramPlan(JSON.parse(extractJson(content)))
  } catch (error) {
    if (error instanceof CanvasmithError) throw error
    throw new CanvasmithError('invalid_plan', 'The AI provider returned a plan that was not valid JSON. Try the prompt again.')
  }
}
