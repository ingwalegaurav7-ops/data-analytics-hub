import {
  AlertTriangle,
  ArrowUpRight,
  Calculator,
  CheckCircle2,
  Database,
  Sparkles,
  Table2,
} from 'lucide-react'

import { DynamicChart } from '@/components/analytics/dynamic-chart'
import { Badge } from '@/components/ui/badge'
import { type AssistantAnswer } from '@/lib/assistant'
import { formatAnalysisTime, formatNumber } from '@/lib/format'
import { cn } from '@/lib/utils'

function AnswerTable({ table }: { table: NonNullable<AssistantAnswer['table']> }) {
  return (
    <div className="overflow-hidden rounded-lg border border-border/80">
      <div className="flex items-center justify-between gap-2 border-b border-border/70 bg-secondary/30 px-3 py-2">
        <p className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-700">
          <Table2 className="size-3.5 text-primary" /> {table.title}
        </p>
        {table.note && (
          <p className="hidden max-w-[60%] truncate text-[10.5px] text-muted-foreground sm:block">
            {table.note}
          </p>
        )}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-[11.5px]">
          <thead>
            <tr className="bg-secondary/20">
              {table.columns.map((column) => (
                <th
                  key={column}
                  scope="col"
                  className="whitespace-nowrap px-3 py-2 font-semibold text-slate-600"
                >
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.map((row, rowIndex) => (
              <tr
                key={`${row[0]}-${rowIndex}`}
                className="border-t border-border/60 last:border-b-0"
              >
                {row.map((cell, cellIndex) => (
                  <td
                    key={`${cellIndex}-${String(cell)}`}
                    className={cn(
                      'px-3 py-1.5 text-slate-700',
                      cellIndex > 0 && 'tabular-nums',
                    )}
                  >
                    {cell === null ? '—' : String(cell)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {table.note && (
        <p className="border-t border-border/60 px-3 py-1.5 text-[10.5px] text-muted-foreground sm:hidden">
          {table.note}
        </p>
      )}
    </div>
  )
}

export function AssistantAnswerCard({
  answer,
  onAsk,
}: {
  answer: AssistantAnswer
  onAsk?: (question: string) => void
}) {
  const source = answer.data_source

  return (
    <div className="space-y-3">
      {answer.supported ? (
        <div className="flex items-start gap-2">
          <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600" aria-hidden="true" />
          <div className="min-w-0">
            <p className="text-[13px] font-semibold text-slate-900">{answer.title}</p>
            <p className="mt-1 text-[13px] leading-relaxed text-slate-700">{answer.answer}</p>
          </div>
        </div>
      ) : (
        <div className="flex items-start gap-2">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden="true" />
          <div className="min-w-0">
            <p className="text-[13px] font-semibold text-slate-900">{answer.title}</p>
            <p className="mt-1 text-[12.5px] leading-relaxed text-slate-700">{answer.answer}</p>
            {answer.capabilities && answer.capabilities.length > 0 && (
              <ul className="mt-2 grid gap-1 sm:grid-cols-2">
                {answer.capabilities.map((item) => (
                  <li key={item} className="flex items-start gap-1.5 text-[11.5px] text-slate-600">
                    <span className="mt-1 size-1 shrink-0 rounded-full bg-slate-400" />
                    {item}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {answer.facts.length > 0 && (
        <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {answer.facts.map((fact) => (
            <div
              key={fact.label}
              className="rounded-lg border border-border/70 bg-secondary/20 px-2.5 py-2"
            >
              <dt className="truncate text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                {fact.label}
              </dt>
              <dd className="mt-0.5 truncate text-[13px] font-semibold tabular-nums text-slate-900">
                {fact.display}
              </dd>
            </div>
          ))}
        </dl>
      )}

      {answer.warnings.length > 0 && (
        <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2">
          {answer.warnings.map((warning) => (
            <p key={warning} className="flex items-start gap-1.5 text-[11px] text-amber-900">
              <AlertTriangle className="mt-0.5 size-3 shrink-0" />
              {warning}
            </p>
          ))}
        </div>
      )}

      {answer.chart && (
        <div className="rounded-lg border border-border/70 bg-card p-2">
          <div className="mb-1 flex flex-wrap items-center justify-between gap-1 px-1">
            <p className="text-[11.5px] font-semibold text-slate-800">{answer.chart.title}</p>
            <span className="text-[10px] text-muted-foreground">
              {answer.chart.x_label} · {answer.chart.y_label}
            </span>
          </div>
          <DynamicChart chart={answer.chart} currency={source.currency} height={230} />
        </div>
      )}

      {answer.table && <AnswerTable table={answer.table} />}

      <details className="group rounded-lg border border-border/70 bg-secondary/20 px-3 py-2">
        <summary className="flex cursor-pointer list-none items-center gap-1.5 text-[11px] font-semibold text-slate-700">
          <Calculator className="size-3.5 text-primary" />
          How this was calculated
          <ArrowUpRight className="size-3 text-muted-foreground transition-transform group-open:rotate-90" />
        </summary>
        <p className="mt-1.5 text-[11px] leading-relaxed text-slate-600">{answer.calculation}</p>
      </details>

      {answer.ai_explanation && (
        <div className="rounded-lg border border-primary/20 bg-primary-soft/50 px-3 py-2">
          <p className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-wide text-primary">
            <Sparkles className="size-3.5" /> AI explanation · based on the calculated facts
          </p>
          <p className="mt-1 text-[12px] leading-relaxed text-slate-700">
            {answer.ai_explanation}
          </p>
          <p className="mt-1 text-[10px] text-muted-foreground">
            The AI did not calculate these numbers and did not receive your dataset rows.
          </p>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-border/60 pt-2 text-[10.5px] text-muted-foreground">
        <span className="inline-flex items-center gap-1">
          <Database className="size-3" />
          {source.filename ?? 'Selected dataset'} · {source.version_label}
        </span>
        <span>
          {formatNumber(source.rows_analysed)} of {formatNumber(source.total_rows)} rows
        </span>
        <span>Calculated {formatAnalysisTime(source.generated_at)}</span>
        <Badge variant={answer.mode === 'ai' ? 'default' : 'secondary'} className="h-5">
          {answer.mode === 'ai' ? 'AI explanation' : 'Deterministic calculation'}
        </Badge>
        {source.filters.length > 0 && (
          <span className="w-full truncate">Filters: {source.filters.join(' · ')}</span>
        )}
      </div>

      {answer.followups.length > 0 && onAsk && (
        <div className="flex flex-wrap gap-1.5">
          {answer.followups.slice(0, 3).map((followup) => (
            <button
              key={followup}
              type="button"
              onClick={() => onAsk(followup)}
              className="rounded-full border border-border bg-card px-2.5 py-1 text-[11px] font-medium text-slate-700 transition-colors hover:border-primary/40 hover:bg-primary-soft hover:text-primary"
            >
              {followup}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
