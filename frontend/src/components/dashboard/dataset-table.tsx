import { Database, MoreHorizontal } from 'lucide-react'

import { Badge } from '@/components/ui/badge'
import { demoDatasets, type DemoDataset } from '@/data/demo'
import { formatBytes, formatNumber, formatShortDate } from '@/lib/format'

const statusStyles: Record<DemoDataset['status'], { label: string; variant: 'success' | 'warning' | 'info' }> = {
  ready: { label: 'Ready', variant: 'success' },
  cleaning: { label: 'Cleaning', variant: 'info' },
  'needs-review': { label: 'Needs review', variant: 'warning' },
}

export function DatasetTable() {
  return (
    // `relative` keeps visually-hidden cells (and any positioned child) inside
    // this scroll container instead of widening the page on small screens.
    <div className="relative overflow-x-auto">
      <table className="w-full min-w-[640px] border-collapse text-left">
        <thead>
          <tr className="border-b border-border/80 text-[11px] uppercase tracking-wide text-muted-foreground">
            <th scope="col" className="pb-2.5 pr-4 font-semibold">Name</th>
            <th scope="col" className="px-3 pb-2.5 font-semibold">Owner</th>
            <th scope="col" className="px-3 pb-2.5 text-right font-semibold">Rows</th>
            <th scope="col" className="px-3 pb-2.5 text-right font-semibold">Columns</th>
            <th scope="col" className="px-3 pb-2.5 text-right font-semibold">Size</th>
            <th scope="col" className="px-3 pb-2.5 font-semibold">Status</th>
            <th scope="col" className="pb-2.5 pl-3 text-right font-semibold">Updated</th>
            <th scope="col" className="w-8 pb-2.5"><span className="sr-only">Actions</span></th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border/60">
          {demoDatasets.map((dataset) => {
            const status = statusStyles[dataset.status]
            return (
              <tr key={dataset.id} className="group text-[13px] transition-colors hover:bg-secondary/40">
                <td className="py-3 pr-4">
                  <div className="flex items-center gap-2.5">
                    <span className="grid size-7 shrink-0 place-items-center rounded-md bg-secondary text-slate-500">
                      <Database className="size-3.5" aria-hidden="true" />
                    </span>
                    <span className="font-medium text-slate-900">{dataset.name}</span>
                  </div>
                </td>
                <td className="px-3 py-3 text-slate-600">{dataset.owner}</td>
                <td className="px-3 py-3 text-right tabular-nums text-slate-600">
                  {formatNumber(dataset.rows)}
                </td>
                <td className="px-3 py-3 text-right tabular-nums text-slate-600">{dataset.columns}</td>
                <td className="px-3 py-3 text-right tabular-nums text-slate-600">
                  {formatBytes(dataset.sizeBytes)}
                </td>
                <td className="px-3 py-3">
                  <Badge variant={status.variant}>{status.label}</Badge>
                </td>
                <td className="pb-3 pb-3 pl-3 pt-3 text-right text-[12px] text-muted-foreground">
                  {formatShortDate(dataset.updatedAt)}
                </td>
                <td className="py-3 pl-1 text-right">
                  <button
                    type="button"
                    className="grid size-7 place-items-center rounded-md text-slate-400 opacity-0 transition-opacity hover:bg-secondary hover:text-slate-700 group-hover:opacity-100"
                    aria-label={`Actions for ${dataset.name}`}
                    disabled
                  >
                    <MoreHorizontal className="size-4" />
                  </button>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
