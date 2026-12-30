export type Kind = 'income' | 'expense' | 'transfer' | 'trade' | 'dividend' | 'interest' | 'bonus' | 'tax' | 'fee'
export type AccountRole = 'distribution' | 'consumption' | 'investment' | 'reserve' | 'cash' | 'other'
export type AccountType = 'checking' | 'savings' | 'broker' | 'cash' | 'credit' | 'other'

export interface Account {
  id: string; name: string; type: AccountType; role: AccountRole; iban?: string; currency: string
  connectionId?: string; archived?: boolean; needsSetup?: boolean; liquid?: boolean; color?: string
  note?: string; createdAt: string
}
export interface Sec { isin: string; name?: string; assetClass?: string; shares: number; price?: number; type: 'buy' | 'sell' | 'receipt' | 'dividend' | 'perk' }
export interface Tx {
  id: string; accountId: string; date: string; ts?: string
  amountCents: number; feeCents?: number; taxCents?: number; currency: string
  counterparty: string; counterIban?: string; purpose: string
  kind: Kind; categoryId?: string | null; incomeSourceId?: string | null; oneOff?: boolean
  transferPairId?: string | null; transferToAccountId?: string | null
  sec?: Sec; extId?: string; key: string; source: 'bank' | 'csv' | 'manual' | 'demo'; batchId?: string
  note?: string; tags?: string[]; splits?: { categoryId: string; cents: number }[]
  manual?: { category?: boolean; kind?: boolean }; createdAt: string
}
export interface Category { id: string; name: string; parentId?: string | null; color?: string; fixed?: boolean }
export interface IncomeSource { id: string; name: string; countsForBase: boolean }
export interface Rule { id: string; field: 'any' | 'counterparty' | 'purpose'; op: 'contains' | 'equals' | 'regex'; value: string; categoryId?: string; incomeSourceId?: string; kind?: Kind; accountId?: string; minCents?: number; maxCents?: number; priority: number; learned?: boolean }
export interface ImportBatch { id: string; at: string; source: string; filename?: string; accountId?: string; added: number; skipped: number; txIds: string[]; profile?: string }
export interface BalanceSnap { id: string; accountId: string; date: string; cents: number; source: 'bank' | 'manual' }
export interface Plan {
  id: string; name: string; validFrom: string; baseMode: 'avg3' | 'month'
  distribution: { accountId: string; pct: number }[]
  limits: { categoryId: string; pct: number }[]
  reserveTargetMonths: number; note?: string
}
export interface Epoch { id: string; name: string; from: string; to: string; color?: string }
export interface PlannedEvent { id: string; name: string; cents: number; date: string; endDate?: string; everyMonths?: number; kind: 'income' | 'expense' }
export interface Valuation { id: string; date: string; isin: string | 'TOTAL'; valueCents?: number; price?: number }
export interface Security { isin: string; name: string; assetClass?: string; teilfreistellung?: number }
export interface Scenario { id: string; name: string; params: any; createdAt: string }
export interface Connection { id: string; name: string; yaxiId: string; displayName: string; userLabel?: string; passLabel?: string; lastSyncAt?: string; saveCredentials: boolean }
export interface ChatMsg { role: 'user' | 'assistant'; text: string; at: string; tools?: { name: string; input: any; bytes: number }[]; usage?: { input: number; output: number; cacheRead?: number; cacheWrite?: number } }
export interface Chat { id: string; title: string; createdAt: string; updatedAt: string; messages: ChatMsg[]; summary?: string }
export interface ReportTemplate { id: string; name: string; kind: 'week' | 'month' | 'quarter' | 'year'; subtitle: string; sections: { id: string; title: string; enabled: boolean }[]; note?: string }
export interface ReportRecord { id: string; templateId: string; kind: string; label: string; file: string; createdAt: string }
export interface Settings {
  periodStartDay: number
  taxes: { allowanceCents: number; ratePct: number }
  ai: { provider: 'anthropic' | 'openai'; model: string; maxTokens: number; historyTurns: number; shareMerchants: boolean }
  autolockMin: number; backupDir: string; ui: { range?: { from: string; to: string; label: string } }
  incomeBaseDefault: 'avg3' | 'month'
}
export interface Doc {
  schema: number
  meta: { id: string; createdAt: string; appVersion: string; lastMigration?: string; profile: 'real' | 'demo' }
  settings: Settings
  secrets: { yaxiKeyId?: string; yaxiSecret?: string; aiKeys: { anthropic?: string; openai?: string }; logins: Record<string, { userId: string; password: string }> }
  accounts: Account[]; categories: Category[]; incomeSources: IncomeSource[]; rules: Rule[]
  transactions: Tx[]; imports: ImportBatch[]; balances: BalanceSnap[]
  plans: Plan[]; epochs: Epoch[]; events: PlannedEvent[]; valuations: Valuation[]; securities: Security[]
  scenarios: Scenario[]; connections: Connection[]; chats: Chat[]; reportTemplates: ReportTemplate[]; reports: ReportRecord[]
  importProfiles: Record<string, any>; audit: { t: string; a: string; d: any }[]
}
export interface Range { from: string; to: string }
