import assert from 'node:assert/strict'
import { test } from 'node:test'
import { effectiveSettings } from '../lib/provider-defaults'

test('fresh settings default to the Groq model and a hidden cursor', () => {
  assert.equal(effectiveSettings().provider,'groq')
  assert.equal(effectiveSettings().model,'openai/gpt-oss-120b')
  assert.equal(effectiveSettings().apiKey,undefined)
  assert.equal(effectiveSettings().cursorVisible,false)
})
test('explicit settings and forgotten credentials override defaults', () => {
  assert.equal(effectiveSettings({provider:'groq',apiKey:''}).apiKey,'')
  assert.equal(effectiveSettings({provider:'groq',apiKey:'test-key'}).apiKey,'test-key')
  const other = effectiveSettings({provider:'openai',model:'custom'})
  assert.equal(other.model,'custom')
  assert.equal(other.apiKey,undefined)
})
