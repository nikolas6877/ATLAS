// Nur für automatisierte Tests: meldet das Demo-Profil an und macht Screenshots aller Seiten.
import * as fs from 'node:fs'
import * as path from 'node:path'
import type { BrowserWindow } from 'electron'
export async function run(win: BrowserWindow, api: any) {
  const out = process.env.ATLAS_SHOT_DIR || '/tmp/shots'; fs.mkdirSync(out, { recursive: true })
  win.webContents.on('console-message', (...a: any[]) => { const d = a[0]?.message !== undefined ? a[0] : { level: a[1], message: a[2], sourceId: a[4], lineNumber: a[3] }; if (d.level === 'error' || d.level === 3 || d.level === 'warning' || d.level === 2) console.log('CONSOLE', d.level, String(d.message).slice(0, 400), String(d.sourceId ?? '').split('/').pop() + ':' + d.lineNumber) })
  win.webContents.on('render-process-gone', (_e, d) => console.log('RENDER GONE', JSON.stringify(d)))
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
  const shot = async (name: string) => { const img = await win.webContents.capturePage(); fs.writeFileSync(path.join(out, name + '.png'), img.toPNG()) }
  const js = (code: string) => win.webContents.executeJavaScript(code)
  await new Promise<void>((r) => win.webContents.once('did-finish-load', () => r())); await sleep(1200); await shot('00-login')
  await js(`window.__demoLogin && window.__demoLogin()`); await sleep(2500)
  const pages = (process.env.ATLAS_PAGES || 'cockpit,transactions,accounts,household,analysis,portfolio,future,reports,ask,sync,settings').split(',')
  for (const p of pages) { await js(`window.__nav && window.__nav(${JSON.stringify(p)})`); await sleep(1800); await shot('p-' + p) }
  if (process.env.ATLAS_EXTRA) { for (const code of process.env.ATLAS_EXTRA.split('||')) { await js(code); await sleep(1500); await shot('x-' + Math.abs([...code].reduce((a, c) => a * 31 + c.charCodeAt(0) | 0, 7)).toString(36)) } }
  if (process.env.ATLAS_HOLD) await sleep(+process.env.ATLAS_HOLD * 1000)
  const mem = await api.call('diag.info'); console.log('DIAG', JSON.stringify({ mem: mem.data?.memoryMB, tx: mem.data?.tx }))
  process.exit(0)
}
