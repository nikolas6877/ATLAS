import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chatTurn, runTool, TOOLS, digest } from '../src/main/ai.ts'
import { buildDemo } from '../src/core/demo.ts'
test('Alle KI-Werkzeuge laufen auf den Demodaten und liefern kompakte JSON-Antworten', () => {
  const doc = buildDemo()
  for (const t of TOOLS) {
    const input: any = t.name === 'compound' ? { pv: 1000, pmt: 100, rPa: 0.06, years: 10, target: 20000 } : t.name === 'affordability' ? { amount_eur: 500, date: '2027-02-01' } : {}
    const out = JSON.stringify(runTool(doc, t.name, input)); assert.ok(out.length > 2 && out.length < 12000, `${t.name}: ${out.length}`)
  }
  assert.ok(digest(doc).length < 1500)
})
test('KI-Schleife (simuliert): Werkzeugaufruf, Antwort, Kontext bleibt klein, Nutzung wird gezählt', async () => {
  const doc = buildDemo(); doc.secrets.aiKeys.anthropic = 'sk-test'; const bodies: any[] = []
  let n = 0
  const fakeFetch = (async (_u: string, init: any) => { bodies.push(JSON.parse(init.body)); n++
    const j = n === 1 ? { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't1', name: 'forecast_period', input: {} }], usage: { input_tokens: 1500, output_tokens: 40, cache_creation_input_tokens: 1200 } } : { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Hochrechnung steht.' }], usage: { input_tokens: 1700, output_tokens: 30, cache_read_input_tokens: 1200 } }
    return { ok: true, status: 200, text: async () => JSON.stringify(j) } }) as any
  const chat = await chatTurn(doc, null, 'Wie steht der Monat?', { fetch: fakeFetch })
  assert.equal(chat.messages.length, 2); assert.equal(chat.messages[1]!.text, 'Hochrechnung steht.'); assert.equal(chat.messages[1]!.tools![0]!.name, 'forecast_period')
  assert.equal(chat.messages[1]!.usage!.cacheRead, 1200)
  for (let i = 0; i < 12; i++) { n = 1; await chatTurn(doc, chat.id, 'Frage ' + i, { fetch: (async (_u: string, init: any) => { bodies.push(JSON.parse(init.body)); return { ok: true, status: 200, text: async () => JSON.stringify({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'ok ' + i }], usage: {} }) } }) as any }) }
  const last = bodies[bodies.length - 1]; assert.ok(last.messages.length <= doc.settings.ai.historyTurns * 2 + 1, 'Verlauf wird begrenzt: ' + last.messages.length)
  assert.ok(last.system[0].cache_control && last.tools[last.tools.length - 1].cache_control)
  await assert.rejects(() => chatTurn(newKeyless(), null, 'x'), (e: any) => e.code === 'ATL-4001')
})
import { newDoc } from '../src/core/finance.ts'
const newKeyless = () => newDoc('real')
