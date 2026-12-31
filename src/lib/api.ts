import type {
  AlertInbox,
  AlertLifecycle,
  MappingProfile,
  OnboardingReport,
  OnboardingInspection,
  BackendPlantAsset,
  PlantHealth,
  PlantHealthOverview,
  PlantAsset,
  ScenarioComparison,
  ScenarioSummary,
  Snapshot,
} from '../data/types'

/**
 * The snapshot is a build artifact bundled as its own chunk. Loading it on
 * demand keeps the entry bundle small and lets the browser cache it apart from
 * the application shell.
 */
let snapshotCache: Snapshot | null = null

export async function loadSnapshot(): Promise<Snapshot> {
  if (!snapshotCache) {
    const module = await import('../generated/snapshot.json')
    snapshotCache = module.default as unknown as Snapshot
  }
  return snapshotCache
}

export const API_BASE =
  (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, '') ??
  'http://127.0.0.1:8000/api/v1'

/**
 * Absolute WebSocket base for the API. A relative API base (console and API
 * served from one host) resolves against the current page, so the socket uses
 * the same host and the page's `https` becomes `wss`.
 */
export function websocketBase(): string {
  const base = /^https?:\/\//.test(API_BASE)
    ? API_BASE
    : new URL(API_BASE, window.location.href).toString().replace(/\/$/, '')
  return base.replace(/^http/, 'ws')
}

export type DataSource = 'live' | 'snapshot'

export interface DatasetState {
  data: Snapshot
  source: DataSource
  error: string | null
}

const API_KEY_STORAGE = 'sentinel.apiKey'

/** Platform API key, held only for this browser session. */
export function storedApiKey(): string | null {
  try {
    return window.sessionStorage.getItem(API_KEY_STORAGE)
  } catch {
    return null
  }
}

export function setApiKey(key: string | null): void {
  try {
    if (key && key.trim()) window.sessionStorage.setItem(API_KEY_STORAGE, key.trim())
    else window.sessionStorage.removeItem(API_KEY_STORAGE)
  } catch {
    // Storage can be blocked; requests simply go out without a key.
  }
}

function authHeaders(): Record<string, string> {
  const key = storedApiKey()
  return key ? { 'X-API-Key': key } : {}
}

export async function getJson<T>(path: string, timeoutMs = 12000): Promise<T> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetch(`${API_BASE}${path}`, {
      signal: controller.signal,
      headers: authHeaders(),
    })
    if (!response.ok) throw new Error(`${response.status} ${response.statusText}`)
    return (await response.json()) as T
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Load the platform payload.
 *
 * The snapshot is a build artifact produced by the Python pipeline, not sample
 * data. It is used when the FastAPI service is not reachable (for example in a
 * static preview); the UI always shows which source is active.
 */
export async function loadDataset(): Promise<DatasetState> {
  const snapshot = await loadSnapshot()
  try {
    const status = await getJson<{ status: string; build_version: string }>('/health')
    if (status.status !== 'ok') throw new Error('API reported a degraded state')
    const [fleet, assets, alerts, predictive, anomalies, rul, explainability, maintenance, forecast] =
      await Promise.all([
        getJson<Snapshot['fleet']>('/fleet/summary'),
        getJson<{ assets: Snapshot['assets'] }>('/fleet/assets?sort=health'),
        getJson<{ alerts: Snapshot['alerts'] }>('/alerts?limit=60'),
        getJson<Snapshot['predictive']>('/predictions'),
        getJson<Snapshot['anomalies']>('/anomalies'),
        getJson<Snapshot['rul']>('/rul'),
        getJson<Snapshot['explainability']>('/explainability'),
        getJson<Snapshot['maintenance']>('/maintenance'),
        getJson<Snapshot['forecast']>('/forecast'),
      ])
    const data: Snapshot = {
      ...snapshot,
      fleet: { ...fleet, health_weights: snapshot.fleet.health_weights },
      assets: assets.assets,
      alerts: alerts.alerts,
      predictive,
      anomalies,
      rul,
      explainability,
      maintenance,
      forecast,
    }
    return { data, source: 'live', error: null }
  } catch (error) {
    return {
      data: snapshot,
      source: 'snapshot',
      error: error instanceof Error ? error.message : 'API unreachable',
    }
  }
}

export async function predictFailure(input: Record<string, number | string>) {
  return postJson('/predict/failure', input)
}

export async function explainFailure(input: Record<string, number | string>) {
  return postJson('/predict/failure/explain', input)
}

export async function optimizeMaintenance(budget: number) {
  return postJson('/maintenance/optimize', { budget })
}

/**
 * The actor on a lifecycle transition is decided by the API from the
 * authenticated operator; the console deliberately sends no name of its own.
 */
export async function fetchAlerts(limit = 200): Promise<AlertInbox> {
  return getJson<AlertInbox>(`/alerts?limit=${limit}`)
}

export async function acknowledgeAlert(id: number, note?: string): Promise<AlertLifecycle> {
  return postJson<AlertLifecycle>(`/alerts/${id}/acknowledge`, { note })
}

export async function resolveAlert(id: number, note?: string): Promise<AlertLifecycle> {
  return postJson<AlertLifecycle>(`/alerts/${id}/resolve`, { note })
}

export interface BuildVersion {
  product: string
  version: string
  commit: string
  short_commit: string
  built_at: string
  run_id: string | null
  source: string
  operator: string
  mutations_require_key: boolean
}

/** Which commit the reachable API is serving, for the build badge. */
export async function fetchVersion(): Promise<BuildVersion> {
  return getJson<BuildVersion>('/version', 6000)
}

export type AssistantProvider = 'gemini' | 'openai' | 'anthropic'

export interface AssistantAnswer {
  answer: string
  source: AssistantProvider | 'guard'
  model: string | null
  provider?: AssistantProvider | null
  build: string
}

export interface AssistantProviderInfo {
  name: AssistantProvider
  label: string
  enabled: boolean
  model: string
  models: string[]
}

export interface AssistantStatus {
  enabled: boolean
  provider: AssistantProvider | null
  model: string | null
  providers: AssistantProviderInfo[]
  grounded: boolean
}

/** Which providers have a server-side key, and which one answers by default. */
export async function fetchAssistantStatus(): Promise<AssistantStatus> {
  return getJson<AssistantStatus>('/assistant/status', 6000)
}

/**
 * Ask the backend assistant. The server refuses security questions, and answers
 * only from the build payload it exported; 503 means no provider key is set, in
 * which case the console's local retrieval answers instead. `provider` picks a
 * configured vendor and is ignored by deployments that only have one key.
 */
export async function askAssistantApi(
  question: string,
  provider?: AssistantProvider | null,
): Promise<AssistantAnswer> {
  return requestJson<AssistantAnswer>('/assistant/ask', {
    method: 'POST',
    body: provider ? { question, provider } : { question },
    timeoutMs: 30000,
  })
}

export async function fetchScenarios(): Promise<ScenarioSummary[]> {
  const payload = await getJson<{ scenarios: ScenarioSummary[] }>('/maintenance/scenarios')
  return payload.scenarios
}

export async function saveScenario(name: string, budget: number, note?: string) {
  return postJson<ScenarioSummary>('/maintenance/scenarios', { name, budget, note })
}

export async function compareScenarios(ids: number[]): Promise<ScenarioComparison> {
  const query = ids.map((id) => `ids=${id}`).join('&')
  return getJson<ScenarioComparison>(`/maintenance/scenarios/compare?${query}`, 8000)
}

export async function deleteScenario(id: number): Promise<void> {
  const response = await fetch(`${API_BASE}/maintenance/scenarios/${id}`, {
    method: 'DELETE', headers: authHeaders(),
  })
  if (!response.ok) {
    const payload = (await response.json().catch(() => ({}))) as { error?: { message?: string } }
    throw new Error(payload.error?.message ?? `Request failed (${response.status})`)
  }
}

export async function inspectPlantCsv(text: string, filename = 'upload.csv') {
  const response = await fetch(
    `${API_BASE}/onboarding/inspect?filename=${encodeURIComponent(filename)}`,
    { method: 'POST', headers: { 'Content-Type': 'text/csv', ...authHeaders() }, body: text },
  )
  const payload = (await response.json()) as OnboardingInspection & { error?: { message?: string } }
  if (!response.ok) throw new Error(payload.error?.message ?? `Request failed (${response.status})`)
  return payload
}

export async function validatePlantCsv(
  csv_text: string,
  mapping: Record<string, string>,
  source_file = 'upload.csv',
  profile_id?: number,
): Promise<OnboardingReport> {
  return postJson<OnboardingReport>('/onboarding/validate', {
    csv_text,
    mapping,
    source_file,
    profile_id: profile_id ?? null,
  })
}

export async function importPlantCsv(
  name: string,
  csv_text: string,
  mapping: Record<string, string>,
  source_file = 'upload.csv',
  profile_id?: number,
  accept_drift = false,
) {
  return postJson<{ report: OnboardingReport; assets: PlantAsset[] }>('/onboarding/import', {
    name,
    csv_text,
    mapping,
    source_file,
    profile_id: profile_id ?? null,
    accept_drift,
  })
}

export async function fetchMappingProfiles(): Promise<MappingProfile[]> {
  const payload = await getJson<{ profiles: MappingProfile[] }>('/onboarding/profiles')
  return payload.profiles
}

export async function saveMappingProfile(
  name: string,
  source: string,
  mapping: Record<string, string>,
  expected_columns: string[],
  notes?: string,
): Promise<MappingProfile> {
  return postJson<MappingProfile>('/onboarding/profiles', {
    name,
    source,
    mapping,
    expected_columns,
    notes,
  })
}

export async function applyMappingProfile(
  id: number,
  csvText: string,
): Promise<{ profile_id: number; mapping: Record<string, string>; drift: import('../data/types').SchemaDrift }> {
  const response = await fetch(`${API_BASE}/onboarding/profiles/${id}/apply`, {
    method: 'POST',
    headers: { 'Content-Type': 'text/csv', ...authHeaders() },
    body: csvText,
  })
  const payload = await response.json() as {
    error?: { message?: string }
    profile_id: number
    mapping: Record<string, string>
    drift: import('../data/types').SchemaDrift
  }
  if (!response.ok) throw new Error(payload.error?.message ?? `Request failed (${response.status})`)
  return payload
}

export async function deleteMappingProfile(id: number): Promise<void> {
  const response = await fetch(`${API_BASE}/onboarding/profiles/${id}`, {
    method: 'DELETE', headers: authHeaders(),
  })
  if (!response.ok) {
    const payload = (await response.json().catch(() => ({}))) as { error?: { message?: string } }
    throw new Error(payload.error?.message ?? `Request failed (${response.status})`)
  }
}

export async function fetchPlantAssets(): Promise<BackendPlantAsset[]> {
  const payload = await getJson<{ assets: BackendPlantAsset[] }>('/onboarding/assets')
  return payload.assets
}

export async function fetchPlantHealth(): Promise<PlantHealthOverview> {
  return getJson<PlantHealthOverview>('/onboarding/health')
}

export async function recomputePlantHealth(
  id: number,
): Promise<{ found: boolean; asset: BackendPlantAsset; health: PlantHealth }> {
  return postJson(`/onboarding/assets/${id}/health`, {})
}

export async function scorePlantAsset(id: number) {
  return postJson<{
    eligible: boolean
    prediction: { predicted_rul: number; lower: number; upper: number; model: string; clip: number }
  }>(`/onboarding/assets/${id}/score`, {})
}

/** One request helper for the versioned API: base URL, API key, JSON errors. */
export async function requestJson<T>(
  path: string,
  init: {
    method?: string
    body?: unknown
    headers?: Record<string, string>
    timeoutMs?: number
  } = {},
): Promise<T> {
  const { method = 'GET', body, headers = {}, timeoutMs = 12000 } = init
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetch(`${API_BASE}${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...authHeaders(), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
    })
    const payload = (await response.json().catch(() => ({}))) as T & {
      error?: { message?: string }
    }
    if (!response.ok) {
      throw new Error(payload.error?.message ?? `Request failed (${response.status})`)
    }
    return payload
  } finally {
    clearTimeout(timer)
  }
}

export async function postJson<T = Record<string, unknown>>(path: string, body: unknown): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify(body),
  })
  const payload = (await response.json()) as T & { error?: { message?: string } }
  if (!response.ok) throw new Error(payload.error?.message ?? `Request failed (${response.status})`)
  return payload
}
