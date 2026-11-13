import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseDiagramPlan, summarizeDiagramPlan } from '../lib/diagram-plan.ts'

test('preview preserves ordered labels, direction and edge labels without unrelated fields', () => {
  const plan = parseDiagramPlan({ title: 'Login', nodes: [{ id: 'a', label: 'Start' }, { id: 'b', label: 'Finish' }], edges: [{ from: 'a', to: 'b', label: 'Next' }], apiKey: 'must-not-survive' })
  const preview = summarizeDiagramPlan(plan)
  assert.deepEqual(preview.nodes.map(n => n.label), ['Start', 'Finish'])
  assert.deepEqual(preview.edges, [{ from: 'a', to: 'b', label: 'Next' }])
  assert.equal(JSON.stringify(preview).includes('must-not-survive'), false)
})
test('invalid relationships never reach preview', () => {
  assert.throws(() => parseDiagramPlan({ nodes: [{ id: 'a', label: 'Start' }], edges: [{ from: 'a', to: 'missing' }] }))
})
