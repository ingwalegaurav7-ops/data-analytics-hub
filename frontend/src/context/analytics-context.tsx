import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'

import {
  EMPTY_FILTERS,
  fetchAnalyticsColumns,
  fetchAnalyticsQuery,
  type AnalyticsCatalog,
  type AnalyticsFilters,
  type AnalyticsQuery,
  type ColumnMapping,
  type DataVersion,
} from '@/lib/analytics'
import { useNotifications } from '@/context/notification-context'
import { ApiError } from '@/lib/api'
import {
  DATASET_SESSION_EVENT,
  forgetDataset,
  readDatasets,
  type DatasetSession,
} from '@/lib/dataset-session'

export type DashboardMode = 'demo' | 'uploaded'

interface AnalyticsContextValue {
  datasets: DatasetSession[]
  selectedId: string | null
  selectedDataset: DatasetSession | null
  selectDataset: (id: string | null) => void
  version: DataVersion
  setVersion: (version: DataVersion) => void
  catalog: AnalyticsCatalog | null
  catalogLoading: boolean
  catalogError: string | null
  reloadCatalog: () => void
  mapping: ColumnMapping | null
  mappingConfirmed: boolean
  confirmMapping: (mapping: ColumnMapping) => void
  reviewMapping: () => void
  filters: AnalyticsFilters
  setFilters: (filters: AnalyticsFilters) => void
  clearFilters: () => void
  query: AnalyticsQuery | null
  queryLoading: boolean
  queryError: string | null
  refreshQuery: () => void
  lastAnalyzed: string | null
  sessionExpired: boolean
  dashboardMode: DashboardMode
  setDashboardMode: (mode: DashboardMode) => void
}

const AnalyticsContext = createContext<AnalyticsContextValue | null>(null)

const DASHBOARD_MODE_KEY = 'data-analytics-hub.dashboard-mode.v1'
const SELECTED_DATASET_KEY = 'data-analytics-hub.selected-dataset.v1'
const SELECTED_VERSION_KEY = 'data-analytics-hub.selected-version.v1'

function readSelectedDatasetId(): string | null {
  try {
    const stored = window.localStorage.getItem(SELECTED_DATASET_KEY)
    if (stored) return stored
  } catch {
    // Fall through to no memory.
  }
  return null
}

function writeSelectedDatasetId(id: string | null): void {
  try {
    if (id) window.localStorage.setItem(SELECTED_DATASET_KEY, id)
    else window.localStorage.removeItem(SELECTED_DATASET_KEY)
  } catch {
    // Storage can be unavailable; the current page still works.
  }
}

function readSelectedVersion(): DataVersion {
  try {
    const stored = window.localStorage.getItem(SELECTED_VERSION_KEY)
    if (stored === 'original' || stored === 'cleaned') return stored
  } catch {
    // Fall through to the default.
  }
  return 'cleaned'
}

function writeSelectedVersion(version: DataVersion): void {
  try {
    window.localStorage.setItem(SELECTED_VERSION_KEY, version)
  } catch {
    // Storage can be unavailable; the current page still works.
  }
}

function readDashboardMode(): DashboardMode {
  if (!readDatasets().length) return 'demo'
  try {
    const stored = window.localStorage.getItem(DASHBOARD_MODE_KEY)
    if (stored === 'demo' || stored === 'uploaded') return stored
  } catch {
    // Storage unavailable: choose based on what is loaded.
  }
  return 'uploaded'
}

function writeDashboardMode(mode: DashboardMode): void {
  try {
    window.localStorage.setItem(DASHBOARD_MODE_KEY, mode)
  } catch {
    // The choice still applies for this page.
  }
}

function messageFor(error: unknown): string {
  if (error instanceof ApiError) return error.message
  return 'The analysis could not be loaded. Your data is unchanged — try again.'
}

/**
 * Shared by Dashboard and Analytics so the selected dataset, original/cleaned
 * version, confirmed mapping and filters stay in sync. The backend still owns
 * every calculation; this context only coordinates requests and UI state.
 */
export function AnalyticsProvider({ children }: { children: ReactNode }) {
  const { notify } = useNotifications()
  const [datasets, setDatasets] = useState<DatasetSession[]>(readDatasets)
  const [selectedId, setSelectedId] = useState<string | null>(() => {
    const stored = readSelectedDatasetId()
    const list = readDatasets()
    if (stored && list.some((item) => item.id === stored)) return stored
    return list[0]?.id ?? null
  })
  const [version, setVersionState] = useState<DataVersion>(() => readSelectedVersion())
  const [dashboardMode, setDashboardModeState] = useState<DashboardMode>(readDashboardMode)

  const [catalog, setCatalog] = useState<AnalyticsCatalog | null>(null)
  const [catalogLoading, setCatalogLoading] = useState(false)
  const [catalogError, setCatalogError] = useState<string | null>(null)
  const [catalogNonce, setCatalogNonce] = useState(0)
  const [mapping, setMapping] = useState<ColumnMapping | null>(null)
  const [mappingConfirmed, setMappingConfirmed] = useState(false)

  const [filters, setFiltersState] = useState<AnalyticsFilters>(EMPTY_FILTERS)
  const [query, setQuery] = useState<AnalyticsQuery | null>(null)
  const [queryLoading, setQueryLoading] = useState(false)
  const [queryError, setQueryError] = useState<string | null>(null)
  const [queryNonce, setQueryNonce] = useState(0)
  const [sessionExpired, setSessionExpired] = useState(false)

  const setDashboardMode = useCallback((mode: DashboardMode) => {
    setDashboardModeState(mode)
    writeDashboardMode(mode)
  }, [])

  const expire = useCallback(
    (id: string) => {
      forgetDataset(id)
      const remaining = readDatasets()
      setDatasets(remaining)
      setSessionExpired(true)
      setCatalog(null)
      setMapping(null)
      setMappingConfirmed(false)
      setQuery(null)
      setSelectedId((current) => {
        const next = current === id ? (remaining[0]?.id ?? null) : current
        writeSelectedDatasetId(next)
        return next
      })
      notify({
        type: 'warning',
        title: 'Dataset unavailable',
        message: remaining.length
          ? 'A previous dataset is no longer in the local library. Continue with the selected file, or choose another saved dataset.'
          : 'That dataset is no longer in the local library. Choose a saved file on the Datasets page or upload it again.',
        action: { label: 'Open Datasets', href: '/datasets' },
        dedupeKey: 'dataset-session-expired',
      })
    },
    [notify],
  )

  // Uploads from Upload data are announced so this provider can select them.
  useEffect(() => {
    const onChange = (event: Event) => {
      const list = readDatasets()
      setDatasets(list)
      const changedId = (event as CustomEvent<{ id?: string } | null>).detail?.id
      if (changedId) {
        setSelectedId(changedId)
        writeSelectedDatasetId(changedId)
        setDashboardMode('uploaded')
        return
      }
      setSelectedId((current) => {
        const next =
          current && list.some((item) => item.id === current)
            ? current
            : (list[0]?.id ?? null)
        writeSelectedDatasetId(next)
        return next
      })
    }
    window.addEventListener(DATASET_SESSION_EVENT, onChange)
    return () => window.removeEventListener(DATASET_SESSION_EVENT, onChange)
  }, [setDashboardMode])

  // Load the catalog for the current dataset/version. This resets the mapping
  // confirmation because a cleaned frame may have different columns.
  useEffect(() => {
    if (!selectedId) {
      setCatalog(null)
      setCatalogError(null)
      setCatalogLoading(false)
      setMapping(null)
      setMappingConfirmed(false)
      setQuery(null)
      return
    }

    let cancelled = false
    setCatalogLoading(true)
    setCatalogError(null)
    setCatalog(null)
    setMapping(null)
    setMappingConfirmed(false)
    setQuery(null)
    setQueryError(null)
    setFiltersState(EMPTY_FILTERS)

    void (async () => {
      try {
        const result = await fetchAnalyticsColumns(selectedId, version)
        if (cancelled) return
        setCatalog(result)
        setMapping(result.suggestions)
        setSessionExpired(false)
      } catch (error) {
        if (cancelled) return
        if (error instanceof ApiError && error.status === 404) {
          expire(selectedId)
        } else {
          const message = messageFor(error)
          setCatalogError(message)
          notify({
            type: 'error',
            title: 'Dataset could not be inspected',
            message,
            action: { label: 'Review uploads', href: '/upload' },
            dedupeKey: 'analytics-catalog-error',
          })
        }
      } finally {
        if (!cancelled) setCatalogLoading(false)
      }
    })()

    return () => {
      cancelled = true
    }
  }, [selectedId, version, catalogNonce, expire, notify])

  // Debounced summary request: filters and mappings can change quickly, but the
  // backend is only asked once the user pauses for a moment.
  useEffect(() => {
    if (!selectedId || !mapping || !mappingConfirmed) {
      setQuery(null)
      setQueryLoading(false)
      return
    }

    let cancelled = false
    const timer = window.setTimeout(() => {
      setQueryLoading(true)
      setQueryError(null)
      fetchAnalyticsQuery(selectedId, version, mapping, filters)
        .then((result) => {
          if (cancelled) return
          setQuery(result)
          setSessionExpired(false)
        })
        .catch((error: unknown) => {
          if (cancelled) return
          if (error instanceof ApiError && error.status === 404) {
            expire(selectedId)
          } else {
            const message = messageFor(error)
            setQueryError(message)
            notify({
              type: 'error',
              title: 'Analysis could not be updated',
              message,
              dedupeKey: 'analytics-query-error',
            })
          }
        })
        .finally(() => {
          if (!cancelled) setQueryLoading(false)
        })
    }, 320)

    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [selectedId, version, mapping, filters, mappingConfirmed, queryNonce, expire, notify])

  const selectDataset = useCallback(
    (id: string | null) => {
      setSelectedId(id)
      writeSelectedDatasetId(id)
      if (id) setDashboardMode('uploaded')
    },
    [setDashboardMode],
  )

  const setVersion = useCallback((next: DataVersion) => {
    setVersionState(next)
    writeSelectedVersion(next)
  }, [])

  const confirmMapping = useCallback(
    (next: ColumnMapping) => {
      setMapping(next)
      setMappingConfirmed(true)
      setQueryError(null)
      notify({
        type: 'success',
        title: 'Column mappings confirmed',
        message: 'KPIs, charts and filters will now use these column roles for the selected dataset version.',
        dedupeKey: 'mapping-confirmed',
      })
    },
    [notify],
  )

  const reviewMapping = useCallback(() => {
    setMappingConfirmed(false)
    setQuery(null)
  }, [])

  const setFilters = useCallback((next: AnalyticsFilters) => {
    setFiltersState(next)
  }, [])

  const clearFilters = useCallback(() => {
    setFiltersState({ date: null, categories: [], numeric: [] })
  }, [])

  const reloadCatalog = useCallback(() => {
    setCatalogNonce((value) => value + 1)
  }, [])

  const refreshQuery = useCallback(() => {
    setQueryNonce((value) => value + 1)
  }, [])

  const value = useMemo<AnalyticsContextValue>(
    () => ({
      datasets,
      selectedId,
      selectedDataset: datasets.find((item) => item.id === selectedId) ?? null,
      selectDataset,
      version,
      setVersion,
      catalog,
      catalogLoading,
      catalogError,
      reloadCatalog,
      mapping,
      mappingConfirmed,
      confirmMapping,
      reviewMapping,
      filters,
      setFilters,
      clearFilters,
      query,
      queryLoading,
      queryError,
      refreshQuery,
      lastAnalyzed: query?.generated_at ?? null,
      sessionExpired,
      dashboardMode,
      setDashboardMode,
    }),
    [
      datasets,
      selectedId,
      selectDataset,
      version,
      setVersion,
      catalog,
      catalogLoading,
      catalogError,
      reloadCatalog,
      mapping,
      mappingConfirmed,
      confirmMapping,
      reviewMapping,
      filters,
      setFilters,
      clearFilters,
      query,
      queryLoading,
      queryError,
      refreshQuery,
      sessionExpired,
      dashboardMode,
      setDashboardMode,
    ],
  )

  return <AnalyticsContext.Provider value={value}>{children}</AnalyticsContext.Provider>
}

export function useAnalytics(): AnalyticsContextValue {
  const value = useContext(AnalyticsContext)
  if (!value) {
    throw new Error('useAnalytics must be used inside <AnalyticsProvider>')
  }
  return value
}
