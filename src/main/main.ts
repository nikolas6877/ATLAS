import { app, BrowserWindow, dialog, ipcMain, Menu, shell } from 'electron'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { createApi } from './ipc'

app.setName('ATLAS')
app.commandLine.appendSwitch('js-flags', '--max-old-space-size=512')
if (!process.env.ATLAS_GPU) app.disableHardwareAcceleration() // spart Arbeitsspeicher und Treiberprobleme auf Mini-PCs; die Diagramme laufen problemlos in Software
if (!app.requestSingleInstanceLock()) { app.quit() }
const dataDir = process.env.ATLAS_DATA || app.getPath('userData')
let win: BrowserWindow | null = null
const asset = (...p: string[]) => path.join(__dirname, ...p)
const b64 = (f: string) => { try { return fs.readFileSync(asset(f)).toString('base64') } catch { return '' } }

function fontCss(): string {
  const ff = (family: string, weight: number, file: string) => { const d = b64('fonts/' + file); return d ? `@font-face{font-family:'${family}';font-weight:${weight};src:url(data:font/woff2;base64,${d}) format('woff2')}` : '' }
  return ff('IBM Plex Sans', 400, 'plex-400.woff2') + ff('IBM Plex Sans', 600, 'plex-600.woff2') + ff('Source Serif 4', 600, 'serif-600.woff2')
}
async function printPdf(html: string): Promise<Buffer> {
  const tmp = path.join(os.tmpdir(), `atlas-report-${Date.now()}.html`); fs.writeFileSync(tmp, html)
  const w = new BrowserWindow({ show: false, webPreferences: { javascript: false, sandbox: true } })
  try {
    await w.loadFile(tmp)
    return await w.webContents.printToPDF({ pageSize: 'A4', printBackground: true, preferCSSPageSize: true, displayHeaderFooter: true, headerTemplate: '<div></div>', footerTemplate: '<div style="font-size:7px;width:100%;text-align:center;color:#7a8396;font-family:Arial,sans-serif">ATLAS · Vertraulich · Seite <span class="pageNumber"></span> von <span class="totalPages"></span></div>' })
  } finally { w.destroy(); fs.rmSync(tmp, { force: true }) }
}
const api = createApi({
  dir: dataDir, version: app.getVersion(), docsDir: path.join(app.getPath('documents'), 'ATLAS'),
  send: (ch, payload) => { if (win && !win.isDestroyed()) win.webContents.send('atlas:' + ch, payload) },
  pickOpen: async (o) => { const r = await dialog.showOpenDialog(win!, { properties: ['openFile'], ...o }); return r.canceled || !r.filePaths[0] ? null : { path: r.filePaths[0] } },
  pickSave: async (o) => { const r = await dialog.showSaveDialog(win!, o); return r.canceled ? null : r.filePath ?? null },
  printPdf, open: (p) => { void shell.openPath(p) },
  assets: { logo: 'data:image/png;base64,' + b64('assets/logo_small.png'), fontCss: fontCss() }
})
ipcMain.handle('atlas:call', (_e, method: string, args: any) => api.call(method, args))

function createWindow() {
  win = new BrowserWindow({ width: 1480, height: 920, minWidth: 1100, minHeight: 700, backgroundColor: '#faf8f2', title: 'ATLAS', icon: asset('assets/icon.png'), show: false, autoHideMenuBar: true, webPreferences: { preload: asset('preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false } })
  Menu.setApplicationMenu(Menu.buildFromTemplate([{ label: 'Ansicht', submenu: [{ role: 'resetZoom' }, { role: 'zoomIn', accelerator: 'CommandOrControl+=' }, { role: 'zoomOut' }, { role: 'togglefullscreen' }] }]))
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (e) => e.preventDefault())
  win.once('ready-to-show', () => win!.show())
  win.on('closed', () => { win = null })
  void win.loadFile(asset('renderer/index.html'))
  if (process.env.ATLAS_TEST) void import('./testdriver').then((m) => m.run(win!, api))
}
app.whenReady().then(() => { createWindow(); setInterval(() => api.idleCheck(), 20000) })
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus() } })
app.on('before-quit', () => api.shutdown())
app.on('window-all-closed', () => { api.shutdown(); app.quit() })
