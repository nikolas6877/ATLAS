import * as esbuild from 'esbuild'
import * as fs from 'node:fs'
import * as path from 'node:path'
const root = process.cwd(), dist = path.join(root, 'dist'), prod = !process.env.DEV
fs.rmSync(dist, { recursive: true, force: true }); fs.mkdirSync(path.join(dist, 'renderer'), { recursive: true }); fs.mkdirSync(path.join(dist, 'assets'), { recursive: true }); fs.mkdirSync(path.join(dist, 'fonts'), { recursive: true })
const common = { bundle: true, logLevel: 'warning', minify: prod, sourcemap: false }
await esbuild.build({ ...common, entryPoints: ['src/main/main.ts'], outfile: 'dist/main.cjs', platform: 'node', format: 'cjs', target: 'node22', external: ['electron'] })
await esbuild.build({ ...common, entryPoints: ['src/main/preload.ts'], outfile: 'dist/preload.cjs', platform: 'node', format: 'cjs', target: 'node22', external: ['electron'] })
await esbuild.build({ ...common, entryPoints: ['src/renderer/main.tsx'], outdir: 'dist/renderer', entryNames: 'app', platform: 'browser', format: 'iife', target: 'chrome132', jsx: 'automatic', loader: { '.woff2': 'file', '.woff': 'file' }, assetNames: 'fonts/[name]-[hash]', define: { 'process.env.NODE_ENV': '"production"' } })
for (const f of ['logo.png', 'logo_small.png', 'mark.png', 'icon.png', 'icon.ico']) fs.copyFileSync(path.join('assets', f), path.join(dist, 'assets', f))
for (const f of ['logo.png', 'mark.png']) fs.copyFileSync(path.join('assets', f), path.join(dist, 'renderer', f))
const fp = (p) => path.join('node_modules/@fontsource', p)
fs.copyFileSync(fp('ibm-plex-sans/files/ibm-plex-sans-latin-400-normal.woff2'), 'dist/fonts/plex-400.woff2'); fs.copyFileSync(fp('ibm-plex-sans/files/ibm-plex-sans-latin-600-normal.woff2'), 'dist/fonts/plex-600.woff2'); fs.copyFileSync(fp('source-serif-4/files/source-serif-4-latin-600-normal.woff2'), 'dist/fonts/serif-600.woff2')
fs.copyFileSync('src/renderer/index.html', 'dist/renderer/index.html')
fs.writeFileSync('dist/package.json', JSON.stringify({ name: 'atlas', productName: 'ATLAS', version: JSON.parse(fs.readFileSync('package.json', 'utf8')).version, main: 'main.cjs' }))
console.log('build ok')
