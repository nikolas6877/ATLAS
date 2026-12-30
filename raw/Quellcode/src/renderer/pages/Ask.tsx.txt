import { useEffect, useRef, useState } from 'react'
import { call, onEvent } from '../api'
import { Badge, Btn, Card, Md, useApp, useData, errMsg } from '../ui'
const IDEAS = ['Wo habe ich zuletzt mein Budget überschritten?', 'Wie steht der Monat und wo lande ich am Monatsende?', 'Welche Abos und festen Kosten habe ich, und welche sind gestiegen?', 'Wie entwickelt sich mein Vermögen in 10 Jahren, wenn ich 300 € pro Monat spare?', 'Kann ich mir im Dezember einen Laptop für 1.500 € leisten?', 'Vergleiche meine Ausgaben der letzten 6 Monate mit den 6 Monaten davor.']
export default function Ask() {
  const { toast, nav } = useApp(), chats = useData<any[]>('ai.chats', {}), sec = useData<any>('secrets.status', {})
  const [cur, setCur] = useState<any>(null), [text, setText] = useState(''), [busy, setBusy] = useState(false), [tools, setTools] = useState<string[]>([]), end = useRef<HTMLDivElement>(null)
  useEffect(() => onEvent((e) => { if (e.type === 'ai') setTools((t) => [...t, e.name]) }), [])
  useEffect(() => { end.current?.scrollIntoView({ behavior: 'smooth' }) }, [cur?.messages?.length, busy])
  const open = async (id: string) => setCur(await call('ai.chat.get', { id }))
  const send = async (q?: string) => {
    const t = (q ?? text).trim(); if (!t || busy) return
    setBusy(true); setTools([]); setText(''); setCur((c: any) => ({ ...(c ?? { id: null, messages: [] }), messages: [...(c?.messages ?? []), { role: 'user', text: t, at: new Date().toISOString() }] }))
    try { const c = await call('ai.chat', { chatId: cur?.id ?? null, text: t }); setCur(c); chats.reload() } catch (e) { toast(errMsg(e), 'err'); if (cur?.id) await open(cur.id) } finally { setBusy(false) }
  }
  const noKey = sec.data && !sec.data.anthropic && !sec.data.openai
  return <div className="chat">
    <div className="list"><Btn onClick={() => setCur(null)}>+ Neuer Chat</Btn><div style={{ height: 10 }} />{(chats.data ?? []).map((c) => <div key={c.id} className={'list-item' + (cur?.id === c.id ? ' on' : '')} onClick={() => open(c.id)}><b style={{ color: 'var(--ink)', fontSize: 13 }}>{c.title}</b><small>{new Date(c.updatedAt).toLocaleDateString('de-DE')} · {c.n} Nachrichten</small></div>)}
      {(chats.data?.length ?? 0) > 0 && <Btn kind="danger" small onClick={async () => { if (confirm('Alle Chats unwiderruflich löschen?')) { await call('ai.chat.deleteAll'); setCur(null); chats.reload() } }}>Alle Chats löschen</Btn>}</div>
    <div className="main">
      {cur?.id && <div className="row c" style={{ padding: '8px 16px', borderBottom: '1px solid var(--line2)' }}><b style={{ color: 'var(--ink)' }}>{cur.title}</b><div className="grow" /><Btn small kind="danger" onClick={async () => { await call('ai.chat.delete', { id: cur.id }); setCur(null); chats.reload() }}>Chat löschen</Btn></div>}
      <div className="msgs">
        {!cur?.messages?.length && <div><h3 style={{ marginBottom: 6 }}>Frag deine Finanzdaten</h3><p className="note" style={{ marginTop: 0 }}>Die KI sieht alles außer Passwörtern und Schlüsseln, aber nur über gezielte Abfragen. Rechnungen macht ATLAS selbst, die KI erklärt sie.{noKey && <> <b className="warn">Noch kein API-Schlüssel hinterlegt.</b> <a style={{ color: 'var(--gold)', cursor: 'pointer' }} onClick={() => nav('settings')}>Einstellungen → KI</a></>}</p>{IDEAS.map((i) => <span key={i} className="chip" onClick={() => send(i)}>{i}</span>)}</div>}
        {(cur?.messages ?? []).map((m: any, i: number) => <div key={i} className={'msg ' + m.role}>{m.role === 'assistant' ? <Md text={m.text} /> : m.text}
          {m.role === 'assistant' && <div className="meta">{m.tools?.length ? <>Abfragen: {[...new Set(m.tools.map((t: any) => t.name))].join(', ')} · </> : null}{m.usage ? `${m.usage.input} Tokens ein${m.usage.cacheRead ? ` (davon ${m.usage.cacheRead} aus dem Zwischenspeicher)` : ''}, ${m.usage.output} aus` : ''}</div>}</div>)}
        {busy && <div className="msg assistant"><span className="mute">ATLAS rechnet{tools.length ? ` … (${tools.slice(-1)[0]})` : ' …'}</span></div>}<div ref={end} /></div>
      <div className="chatin"><textarea value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send() } }} placeholder="Frage stellen … (Enter sendet, Umschalt+Enter neue Zeile)" /><Btn disabled={busy || !text.trim() || noKey} onClick={() => send()}>Senden</Btn></div>
    </div></div>
}
void Badge; void Card
