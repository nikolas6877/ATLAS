import type { Category, IncomeSource, Rule, Tx } from '../shared/types'

// [id, Name, Eltern]
const CATS: [string, string, string?][] = [
  ['c_wohnen', 'Wohnen'], ['c_miete', 'Miete & Nebenkosten', 'c_wohnen'], ['c_strom', 'Strom, Gas, Internet', 'c_wohnen'],
  ['c_lebensmittel', 'Lebensmittel'], ['c_supermarkt', 'Supermarkt', 'c_lebensmittel'], ['c_drogerie', 'Drogerie', 'c_lebensmittel'],
  ['c_essen', 'Essen & Trinken'], ['c_mittag', 'Mittagessen', 'c_essen'], ['c_restaurant', 'Restaurant & Lieferdienst', 'c_essen'], ['c_cafe', 'Café & Snacks', 'c_essen'],
  ['c_mobilitaet', 'Mobilität'], ['c_oepnv', 'Bahn & ÖPNV', 'c_mobilitaet'], ['c_auto', 'Auto & Tanken', 'c_mobilitaet'],
  ['c_freizeit', 'Freizeit'], ['c_gaming', 'Gaming', 'c_freizeit'], ['c_kultur', 'Kino, Events, Sport', 'c_freizeit'],
  ['c_shopping', 'Shopping'], ['c_kleidung', 'Kleidung', 'c_shopping'], ['c_online', 'Online-Handel & Technik', 'c_shopping'],
  ['c_abos', 'Abos & Verträge'], ['c_streaming', 'Streaming & Software', 'c_abos'], ['c_handy', 'Handy', 'c_abos'],
  ['c_gesundheit', 'Gesundheit'], ['c_bildung', 'Bildung'], ['c_reisen', 'Reisen & Urlaub'], ['c_geschenke', 'Geschenke & Spenden'],
  ['c_versicherung', 'Versicherungen'], ['c_gebuehren', 'Steuern & Gebühren'], ['c_sonstiges', 'Sonstiges']
]
export const DEFAULT_CATEGORIES: Category[] = CATS.map(([id, name, parentId]) => ({ id, name, parentId: parentId ?? null }))
export const DEFAULT_INCOME_SOURCES: IncomeSource[] = [
  { id: 'inc_lohn', name: 'Lohn / Gehalt', countsForBase: true },
  { id: 'inc_taschengeld', name: 'Taschengeld', countsForBase: true },
  { id: 'inc_sonstiges', name: 'Sonstige Einnahmen', countsForBase: true },
  { id: 'inc_kapital', name: 'Kapitalerträge', countsForBase: false },
  { id: 'inc_praemie', name: 'Prämien & Boni', countsForBase: false }
]
const R: [string, string][] = [
  ['c_supermarkt', 'rewe,edeka,aldi,lidl,penny,netto,kaufland,norma,tegut,famila,marktkauf,denn s biomarkt,biocompany,real,globus'],
  ['c_drogerie', 'dm drogerie,dm-drogerie,rossmann,mueller,müller drogerie,apotheke'],
  ['c_restaurant', 'lieferando,wolt,uber eats,restaurant,mcdonald,burger king,kfc,subway,pizza,domino,vapiano,imbiss,döner,doener,sushi'],
  ['c_cafe', 'starbucks,backerei,bäckerei,baeckerei,bakery,coffee,café,cafe,kiosk,eis '],
  ['c_oepnv', 'deutsche bahn,db vertrieb,db fernverkehr,bvg,mvv,hvv,rmv,vrr,flixbus,deutschlandticket,db regio,ovag'],
  ['c_auto', 'shell,aral,esso,jet tankstelle,total,tankstelle,adac,parkhaus,parken,tuev,tüv'],
  ['c_streaming', 'netflix,spotify,disney,amazon prime,prime video,youtube,apple.com/bill,apple services,icloud,microsoft,adobe,dropbox,openai,anthropic,google one,patreon,audible,dazn'],
  ['c_handy', 'telekom,vodafone,o2,telefonica,1&1,congstar,aldi talk,otelo,freenet,mobilcom,lebara'],
  ['c_gaming', 'steam,playstation,nintendo,xbox,epic games,riot games,blizzard,ubisoft'],
  ['c_kultur', 'kino,cinemaxx,cineplex,ticketmaster,eventim,fitnessstudio,mcfit,fitx,urban sports,sportscheck,theater,konzert'],
  ['c_kleidung', 'zalando,h&m,h & m,zara,c&a,primark,about you,bershka,pull&bear,nike,adidas,decathlon,snipes,foot locker'],
  ['c_online', 'amazon,ebay,otto,mediamarkt,media markt,saturn,notebooksbilliger,cyberport,alternate,temu,aliexpress,shein'],
  ['c_miete', 'miete,hausverwaltung,wohnungsbau,nebenkosten,vonovia'],
  ['c_strom', 'stadtwerke,vattenfall,eon,e.on,enbw,rwe,strom,gas,telekom internet,vodafone kabel'],
  ['c_versicherung', 'versicherung,allianz,huk,devk,axa,ergo,krankenkasse,techniker,aok,barmer,dak,ideal'],
  ['c_gesundheit', 'arzt,zahnarzt,klinik,physio,optiker,fielmann,apollo optik'],
  ['c_reisen', 'booking.com,airbnb,lufthansa,ryanair,easyjet,eurowings,hotel,hostel,expedia,tui,check24 reise'],
  ['c_bildung', 'uni,universität,hochschule,udemy,coursera,buchhandlung,thalia,schulbuch'],
  ['c_geschenke', 'spende,unicef,betterplace,rotes kreuz'],
  ['c_gebuehren', 'kontoführung,gebühr,entgelt,zinsen,dispo,steuer,finanzamt']
]
export const DEFAULT_RULES: Rule[] = R.flatMap(([categoryId, words], gi) => words.split(',').map((w, i) => ({ id: `r_def_${gi}_${i}`, field: 'any' as const, op: 'contains' as const, value: w.trim(), categoryId, priority: 10 })))

export const norm = (s: string) => (s ?? '').toLowerCase().replace(/[^a-z0-9äöüß& ]+/g, ' ').replace(/\s+/g, ' ').trim()
/** Händlername normalisieren: "REWE Markt 4711 Berlin" → "rewe markt" (Ziffern und Ortsrauschen entfernen) */
export function normMerchant(counterparty: string, purpose = ''): string {
  let s = norm(counterparty || purpose.split(/\s{2,}|,|\//)[0] || '')
  s = s.replace(/\b\d+\b/g, '').replace(/\b(gmbh|ag|kg|ohne|sagt|danke|vielen dank|sepa|lastschrift|kartenzahlung|visa|mastercard|card|payment|online|e\.k|ug|co)\b/g, '').replace(/\s+/g, ' ').trim()
  return s.split(' ').slice(0, 3).join(' ')
}
export function matchRule(r: Rule, t: Pick<Tx, 'counterparty' | 'purpose' | 'amountCents' | 'accountId'>): boolean {
  if (r.accountId && r.accountId !== t.accountId) return false
  const abs = Math.abs(t.amountCents)
  if (r.minCents != null && abs < r.minCents) return false
  if (r.maxCents != null && abs > r.maxCents) return false
  const text = r.field === 'counterparty' ? t.counterparty : r.field === 'purpose' ? t.purpose : `${t.counterparty} ${t.purpose}`
  const hay = text.toLowerCase(), v = r.value.toLowerCase()
  if (r.op === 'equals') return hay.trim() === v
  if (r.op === 'regex') { try { return new RegExp(r.value, 'i').test(text) } catch { return false } }
  return hay.includes(v)
}
export function sortRules(rules: Rule[]): Rule[] {
  return [...rules].sort((a, b) => b.priority - a.priority || b.value.length - a.value.length)
}
export function classify(t: Pick<Tx, 'counterparty' | 'purpose' | 'amountCents' | 'accountId'>, sorted: Rule[]): Rule | null {
  for (const r of sorted) if (matchRule(r, t)) return r
  return null
}
