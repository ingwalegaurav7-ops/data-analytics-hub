import { Badge } from '@/components/ui/badge'
import type { PreviewPage } from '@/lib/api'
import { cn } from '@/lib/utils'

interface DataPreviewTableProps {
  preview: PreviewPage
  className?: string
}

/**
 * Spreadsheet-style preview. Values are shown exactly as uploaded (as text) and
 * empty cells are marked with an em dash so gaps are obvious.
 */
export function DataPreviewTable({ preview, className }: DataPreviewTableProps) {
  if (!preview.columns.length) {
    return (
      <div className={cn('rounded-lg border border-dashed border-border p-6 text-center', className)}>
        <p className="text-[12.5px] text-muted-foreground">This dataset has no columns to preview.</p>
      </div>
    )
  }

  return (
    <div className={cn('overflow-x-auto rounded-lg border border-border', className)}>
      <table className="min-w-full border-collapse text-left text-[12px]">
        <thead className="bg-secondary/70">
          <tr>
            <th className="w-12 border-b border-border px-2.5 py-2 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
              #
            </th>
            {preview.columns.map((column) => (
              <th
                key={column.name}
                className="whitespace-nowrap border-b border-l border-border px-3 py-2 font-semibold text-slate-800"
              >
                <span className="flex items-center gap-1.5">
                  {column.name}
                  <Badge variant="secondary" className="font-normal">
                    {column.kind}
                  </Badge>
                </span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {preview.rows.map((row, rowIndex) => {
            const absoluteRow = (preview.page - 1) * preview.page_size + rowIndex + 1
            return (
              <tr key={absoluteRow} className="odd:bg-card even:bg-secondary/25">
                <td className="border-b border-border/70 px-2.5 py-1.5 text-right text-[10.5px] tabular-nums text-muted-foreground">
                  {absoluteRow}
                </td>
                {preview.columns.map((column, columnIndex) => {
                  const value = row[columnIndex]
                  return (
                    <td
                      key={`${absoluteRow}-${column.name}`}
                      className="max-w-[22rem] truncate whitespace-nowrap border-b border-l border-border/70 px-3 py-1.5 text-slate-700"
                      title={value ?? undefined}
                    >
                      {value === null || value === '' ? (
                        <span className="text-slate-400" aria-label="Empty cell">
                          —
                        </span>
                      ) : (
                        value
                      )}
                    </td>
                  )
                })}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
