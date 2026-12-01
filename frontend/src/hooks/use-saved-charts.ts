import { useCallback, useState } from 'react'

import { useNotifications } from '@/context/notification-context'
import type {
  AnalyticsFilters,
  ChartSpec,
} from '@/lib/analytics'
import {
  cloneSavedFilters,
  copyChartName,
  createSavedChartId,
  MAX_SAVED_CHARTS,
  readSavedCharts,
  schemaFingerprint,
  writeSavedCharts,
  type SavedChartSchemaColumn,
  type SavedChartView,
} from '@/lib/saved-charts'

interface SaveChartInput {
  name: string
  spec: ChartSpec
  filters: AnalyticsFilters
  datasetId: string
  datasetName: string
  schema: SavedChartSchemaColumn[]
}

export function useSavedCharts() {
  const { notify } = useNotifications()
  const [views, setViews] = useState<SavedChartView[]>(readSavedCharts)

  const commit = useCallback(
    (next: SavedChartView[]): boolean => {
      if (!writeSavedCharts(next)) {
        notify({
          type: 'warning',
          title: 'Saved charts could not be updated',
          message:
            'This browser blocked local storage. Allow site data for this app, then try saving again.',
          dedupeKey: 'saved-charts-storage-unavailable',
        })
        return false
      }
      setViews(next)
      return true
    },
    [notify],
  )

  const saveView = useCallback(
    (input: SaveChartInput): SavedChartView | null => {
      const name = input.name.trim().slice(0, 60)
      if (!name) return null
      const now = Date.now()
      const view: SavedChartView = {
        id: createSavedChartId(),
        name,
        spec: { ...input.spec },
        filters: cloneSavedFilters(input.filters),
        datasetId: input.datasetId,
        datasetName: input.datasetName,
        schema: input.schema.map((column) => ({ ...column })),
        schemaFingerprint: schemaFingerprint(input.schema),
        createdAt: now,
        updatedAt: now,
      }
      const next = [view, ...views].slice(0, MAX_SAVED_CHARTS)
      if (!commit(next)) return null
      notify({
        type: 'success',
        title: 'Chart view saved',
        message: `“${name}” is stored in this browser and can be reopened from Saved Charts.`,
        dedupeKey: `saved-chart-created-${view.id}`,
      })
      return view
    },
    [commit, notify, views],
  )

  const renameView = useCallback(
    (id: string, name: string): SavedChartView | null => {
      const trimmed = name.trim().slice(0, 60)
      const target = views.find((view) => view.id === id)
      if (!target || !trimmed) return null
      const next = views.map((view) =>
        view.id === id ? { ...view, name: trimmed, updatedAt: Date.now() } : view,
      )
      if (!commit(next)) return null
      notify({
        type: 'success',
        title: 'Chart view renamed',
        message: `The saved view is now called “${trimmed}”.`,
        dedupeKey: `saved-chart-renamed-${id}`,
      })
      return next.find((view) => view.id === id) ?? null
    },
    [commit, notify, views],
  )

  const duplicateView = useCallback(
    (id: string): SavedChartView | null => {
      const source = views.find((view) => view.id === id)
      if (!source) return null
      const now = Date.now()
      const copy: SavedChartView = {
        ...source,
        id: createSavedChartId(),
        name: copyChartName(
          source.name,
          views.map((view) => view.name),
        ),
        spec: { ...source.spec },
        filters: cloneSavedFilters(source.filters),
        schema: source.schema.map((column) => ({ ...column })),
        createdAt: now,
        updatedAt: now,
      }
      const next = [copy, ...views].slice(0, MAX_SAVED_CHARTS)
      if (!commit(next)) return null
      notify({
        type: 'success',
        title: 'Chart view duplicated',
        message: `“${copy.name}” was added to Saved Charts.`,
        dedupeKey: `saved-chart-duplicated-${copy.id}`,
      })
      return copy
    },
    [commit, notify, views],
  )

  const deleteView = useCallback(
    (id: string): boolean => {
      const target = views.find((view) => view.id === id)
      if (!target) return false
      if (!commit(views.filter((view) => view.id !== id))) return false
      notify({
        type: 'success',
        title: 'Chart view deleted',
        message: `“${target.name}” was removed from Saved Charts. Your dataset is unchanged.`,
        dedupeKey: `saved-chart-deleted-${id}`,
      })
      return true
    },
    [commit, notify, views],
  )

  return { views, saveView, renameView, duplicateView, deleteView }
}
