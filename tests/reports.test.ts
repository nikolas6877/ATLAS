import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildReport, defaultKey } from '../src/main/reports.ts'
import { buildDemo } from '../src/core/demo.ts'
test('Berichte (alle vier Arten) enthalten alle aktiven Abschnitte und SVG-Diagramme', () => {
  const doc = buildDemo()
  for (const [tpl, kind] of [['tpl_week', 'week'], ['tpl_month', 'month'], ['tpl_quarter', 'quarter'], ['tpl_year', 'year']] as const) {
    const r = buildReport(doc, tpl, defaultKey(kind as any), { logo: 'data:image/png;base64,AA==', fontCss: '' })
    const t = doc.reportTemplates.find((x) => x.id === tpl)!
    for (const s of t.sections) assert.ok(r.html.includes(`<h2>${s.title}</h2>`), `${tpl}: ${s.title}`)
    assert.ok(!r.html.includes('konnte nicht erzeugt werden'), tpl + ' Fehler im Abschnitt')
    if (kind !== 'week') assert.ok(r.html.includes('<svg'), tpl + ' ohne Diagramm')
  }
})
