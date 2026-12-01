/**
 * Datasets are persisted by the backend and addressed with random tokens. We
 * remember only those tokens and a little display metadata in localStorage so
 * Dashboard, Analytics, Upload data, Data cleaning and Datasets all work on
 * the same file after a refresh or browser restart. The files themselves never
 * live in browser storage.
 */
const SESSION_KEY = 'data-analytics-hub.dataset.v1'
const LIST_KEY = 'data-analytics-hub.datasets.v1'
const MAX_REMEMBERED = 10

export const DATASET_SESSION_EVENT = 'data-analytics-hub:datasets-changed'

export interface DatasetSession {
  id: string
  filename: string
  rows: number
  columns: number
  uploadedAt: string
}

export interface DatasetMemoryInput {
  id: string
  filename: string
  rows: number
  columns: number
  uploaded_at: string
}

function parseSession(value: unknown): DatasetSession | null {
  if (!value || typeof value !== 'object') return null
  const parsed = value as Partial<DatasetSession>
  if (typeof parsed.id !== 'string' || !parsed.id) return null
  return {
    id: parsed.id,
    filename: typeof parsed.filename === 'string' ? parsed.filename : 'dataset',
    rows: typeof parsed.rows === 'number' ? parsed.rows : 0,
    columns: typeof parsed.columns === 'number' ? parsed.columns : 0,
    uploadedAt: typeof parsed.uploadedAt === 'string' ? parsed.uploadedAt : '',
  }
}

function readRaw(key: string): string | null {
  try {
    const current = window.localStorage.getItem(key)
    if (current !== null) return current
  } catch {
    // Fall through to session storage or no memory.
  }
  try {
    // Older builds stored the library per tab; migrate it on first read.
    return window.sessionStorage.getItem(key)
  } catch {
    return null
  }
}

function writeList(list: DatasetSession[]): void {
  try {
    window.localStorage.setItem(LIST_KEY, JSON.stringify(list.slice(0, MAX_REMEMBERED)))
    if (list[0]) {
      window.localStorage.setItem(SESSION_KEY, JSON.stringify(list[0]))
    } else {
      window.localStorage.removeItem(SESSION_KEY)
    }
  } catch {
    // Storage can be unavailable in private mode; the current page still works.
  }
  try {
    window.sessionStorage.removeItem(LIST_KEY)
    window.sessionStorage.removeItem(SESSION_KEY)
  } catch {
    // Nothing to migrate if session storage is unavailable.
  }
}

function notify(id?: string): void {
  window.dispatchEvent(
    new CustomEvent(DATASET_SESSION_EVENT, { detail: id ? { id } : null }),
  )
}

export function rememberDataset(meta: DatasetMemoryInput): void {
  const session: DatasetSession = {
    id: meta.id,
    filename: meta.filename,
    rows: meta.rows,
    columns: meta.columns,
    uploadedAt: meta.uploaded_at,
  }
  const existing = readDatasets().filter((item) => item.id !== session.id)
  writeList([session, ...existing])
  notify(session.id)
}

export function readDatasets(): DatasetSession[] {
  const raw = readRaw(LIST_KEY)
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as unknown
      if (Array.isArray(parsed)) {
        const list = parsed
          .map(parseSession)
          .filter((item): item is DatasetSession => item !== null)
        if (list.length) return list
      }
    } catch {
      // Fall through to the legacy single-dataset key.
    }
  }

  const legacy = readRaw(SESSION_KEY)
  if (legacy) {
    try {
      const single = parseSession(JSON.parse(legacy))
      return single ? [single] : []
    } catch {
      return []
    }
  }
  return []
}

export function readDatasetSession(): DatasetSession | null {
  return readDatasets()[0] ?? null
}

/**
 * Forget one upload. With no id, forget the most recent upload (the legacy
 * behaviour used by Upload data's "Start over").
 */
export function forgetDataset(id?: string): void {
  const list = readDatasets()
  const target = id ?? readDatasetSession()?.id
  if (!target) return
  const next = list.filter((item) => item.id !== target)
  writeList(next)
  notify()
}

export function forgetAllDatasets(): void {
  try {
    window.localStorage.removeItem(LIST_KEY)
    window.localStorage.removeItem(SESSION_KEY)
  } catch {
    // Nothing to do if storage is unavailable.
  }
  try {
    window.sessionStorage.removeItem(LIST_KEY)
    window.sessionStorage.removeItem(SESSION_KEY)
  } catch {
    // Nothing to do if legacy storage is unavailable.
  }
  notify()
}
