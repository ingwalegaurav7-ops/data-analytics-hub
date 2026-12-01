import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowUpRight,
  Bot,
  Calculator,
  Loader2,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  UploadCloud,
} from 'lucide-react'

import { DatasetSelector } from '@/components/analytics/dataset-selector'
import { AssistantAnswerCard } from '@/components/assistant/assistant-answer'
import { PageHeader } from '@/components/common/page-header'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { useAnalytics } from '@/context/analytics-context'
import { useNotifications } from '@/context/notification-context'
import { ApiError } from '@/lib/api'
import {
  askAssistant,
  clearConversation,
  fetchAssistantStatus,
  fetchConversation,
  type AssistantAnswer,
  type AssistantHistoryTurn,
  type AssistantStatus,
} from '@/lib/assistant'
import { formatNumber } from '@/lib/format'

type ChatEntry =
  | { id: string; role: 'user'; text: string }
  | {
      id: string
      role: 'assistant'
      answer?: AssistantAnswer
      error?: string
      question?: string
    }

const MAX_QUESTION = 500

function entryId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`
}

function buildSuggestions(
  mapping: NonNullable<ReturnType<typeof useAnalytics>['mapping']> | null,
  columns: Array<{ name: string; kind: string }>,
): string[] {
  if (!mapping) return ['Summarize this dataset.']
  const hasColumn = (name: string | null | undefined) =>
    Boolean(name && columns.some((column) => column.name === name))
  const revenue =
    hasColumn(mapping.revenue) ||
    (hasColumn(mapping.price) && hasColumn(mapping.quantity))

  const suggestions: string[] = []
  if (revenue) {
    suggestions.push('What is my total revenue?')
    if (hasColumn(mapping.product)) suggestions.push('Which product has the highest sales?')
    if (hasColumn(mapping.date)) suggestions.push('Show monthly sales trends.')
    if (hasColumn(mapping.location)) suggestions.push('Which city generates the most revenue?')
    if (hasColumn(mapping.category)) suggestions.push('Compare sales across categories.')
  } else {
    suggestions.push('Summarize this dataset.')
    const numeric = columns.find((column) => column.kind === 'numeric')
    if (numeric) suggestions.push(`What is the average ${numeric.name.replace(/[_-]+/g, ' ')}?`)
    suggestions.push('How many rows are there?')
  }
  suggestions.push('Are there any unusual sales patterns?')
  return suggestions.slice(0, 6)
}

function filterLabels(filters: ReturnType<typeof useAnalytics>['filters']): string[] {
  const labels: string[] = []
  if (filters.date) {
    labels.push(`Date ${filters.date.start} to ${filters.date.end}`)
  }
  for (const item of filters.categories) {
    labels.push(`${item.column}: ${item.values.slice(0, 3).join(', ')}`)
  }
  for (const item of filters.numeric) {
    labels.push(
      `${item.column}: ${item.min ?? 'any'}–${item.max ?? 'any'}`,
    )
  }
  return labels
}

function LoadingBubble() {
  return (
    <div className="flex items-start gap-2" aria-live="polite">
      <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-full bg-primary-soft text-primary">
        <Bot className="size-4" />
      </span>
      <div className="flex items-center gap-2 rounded-xl rounded-tl-sm border border-border/70 bg-secondary/30 px-3 py-2.5 text-[12px] text-slate-600">
        <Loader2 className="size-3.5 animate-spin text-primary" />
        Calculating from your dataset…
      </div>
    </div>
  )
}

export function AssistantPage() {
  const {
    datasets,
    selectedId,
    version,
    catalog,
    catalogLoading,
    catalogError,
    reloadCatalog,
    mapping,
    mappingConfirmed,
    filters,
    sessionExpired,
    setDashboardMode,
  } = useAnalytics()
  const { notify } = useNotifications()

  const effectiveMapping = mappingConfirmed && mapping ? mapping : catalog?.suggestions ?? null
  const columns = useMemo(
    () => (catalog?.columns ?? []).map((column) => ({ name: column.name, kind: column.kind })),
    [catalog],
  )
  const suggestions = useMemo(
    () => buildSuggestions(effectiveMapping, columns),
    [effectiveMapping, columns],
  )

  const [messages, setMessages] = useState<ChatEntry[]>([])
  const [composer, setComposer] = useState('')
  const [pending, setPending] = useState(false)
  const [historyLoading, setHistoryLoading] = useState(false)
  const [conversationError, setConversationError] = useState<string | null>(null)
  const [clearOpen, setClearOpen] = useState(false)
  const [clearing, setClearing] = useState(false)
  const [status, setStatus] = useState<AssistantStatus | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const requestSeq = useRef(0)
  const historySeq = useRef(0)

  // One saved conversation per dataset + version. Column mapping changes do
  // not clear it because the conversation belongs to the data, not the chart
  // configuration currently shown on Analytics.
  useEffect(() => {
    setMessages([])
    setComposer('')
    setPending(false)
    setConversationError(null)
    requestSeq.current += 1
    historySeq.current += 1
    const token = historySeq.current

    if (!selectedId) {
      setHistoryLoading(false)
      return
    }

    setHistoryLoading(true)
    fetchConversation(selectedId, version)
      .then((saved) => {
        if (token !== historySeq.current) return
        const restored: ChatEntry[] = saved.messages.map((message) => {
          if (message.role === 'user') {
            return {
              id: `saved-${message.id}`,
              role: 'user',
              text: message.content,
            }
          }
          if (message.answer) {
            return {
              id: `saved-${message.id}`,
              role: 'assistant',
              answer: message.answer,
            }
          }
          return {
            id: `saved-${message.id}`,
            role: 'assistant',
            error: message.content,
          }
        })
        setMessages(restored)
      })
      .catch((error: unknown) => {
        if (token !== historySeq.current) return
        const message =
          error instanceof ApiError
            ? error.message
            : 'The saved conversation could not be restored.'
        setConversationError(message)
      })
      .finally(() => {
        if (token === historySeq.current) setHistoryLoading(false)
      })
  }, [selectedId, version])

  useEffect(() => {
    let cancelled = false
    fetchAssistantStatus()
      .then((result) => {
        if (!cancelled) setStatus(result)
      })
      .catch(() => {
        // The assistant still works; the status card falls back to deterministic.
      })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    const node = scrollRef.current
    if (node) node.scrollTop = node.scrollHeight
  }, [messages, pending])

  const history: AssistantHistoryTurn[] = useMemo(
    () =>
      messages.flatMap<AssistantHistoryTurn>((entry) => {
        if (entry.role === 'user') return [{ role: 'user', content: entry.text }]
        if (entry.answer) return [{ role: 'assistant', content: entry.answer.answer }]
        return []
      }),
    [messages],
  )

  const ask = useCallback(
    async (raw: string) => {
      const question = raw.trim()
      if (!question || pending || historyLoading || !selectedId || !effectiveMapping) return
      const datasetId = selectedId
      const currentVersion = version
      const currentMapping = effectiveMapping
      const priorHistory = history.slice(-6)

      setMessages((current) => [
        ...current,
        { id: entryId(), role: 'user', text: question },
      ])
      setComposer('')
      setPending(true)
      const token = ++requestSeq.current

      try {
        const answer = await askAssistant(
          datasetId,
          currentVersion,
          currentMapping,
          filters,
          question,
          priorHistory,
        )
        if (token !== requestSeq.current) return
        setMessages((current) => [
          ...current,
          { id: entryId(), role: 'assistant', answer },
        ])
      } catch (error) {
        if (token !== requestSeq.current) return
        const message =
          error instanceof ApiError
            ? error.message
            : 'The question could not be answered. Your data is unchanged — try again.'
        setMessages((current) => [
          ...current,
          { id: entryId(), role: 'assistant', error: message, question },
        ])
      } finally {
        if (token === requestSeq.current) setPending(false)
      }
    },
    [effectiveMapping, filters, history, historyLoading, pending, selectedId, version],
  )

  const clearSavedConversation = useCallback(async () => {
    if (!selectedId || clearing) return
    const targetId = selectedId
    const targetVersion = version
    const token = historySeq.current
    setClearing(true)
    try {
      await clearConversation(targetId, targetVersion)
      if (token === historySeq.current) {
        setMessages([])
        setConversationError(null)
      }
      setClearOpen(false)
      notify({
        type: 'success',
        title: 'Conversation cleared',
        message:
          'The saved chat for this dataset version was removed. Your dataset, mapping and filters are unchanged.',
        dedupeKey: 'assistant-conversation-cleared',
      })
    } catch (error) {
      notify({
        type: 'error',
        title: 'Conversation could not be cleared',
        message:
          error instanceof ApiError
            ? error.message
            : 'The saved conversation could not be cleared. Try again.',
        dedupeKey: 'assistant-conversation-clear-error',
      })
    } finally {
      setClearing(false)
    }
  }, [clearing, notify, selectedId, version])

  const activeFilters = filterLabels(filters)
  const canAsk = Boolean(selectedId && effectiveMapping && !pending && !historyLoading)

  if (!datasets.length || !selectedId) {
    return (
      <div className="page-container space-y-5">
        <PageHeader
          title="AI Assistant"
          description="Ask plain-English questions about your own uploaded data. Every number is calculated by the backend — never guessed."
        />
        <Card>
          <CardContent className="flex flex-col items-center px-6 py-12 text-center">
            <span className="grid size-12 place-items-center rounded-2xl bg-primary-soft text-primary">
              {sessionExpired ? (
                <AlertTriangle className="size-6" />
              ) : (
                <Bot className="size-6" />
              )}
            </span>
            <h3 className="mt-3 text-base font-semibold text-slate-900">
              {sessionExpired
                ? 'Dataset unavailable'
                : 'Upload a dataset to start asking questions'}
            </h3>
            <p className="mt-1.5 max-w-md text-[12.5px] leading-relaxed text-muted-foreground">
              The assistant only works on the dataset you upload and select. It never falls back to
              demo data, and it cannot answer questions about data that is not in your file.
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <Button asChild size="sm">
                <Link to="/upload">
                  <UploadCloud className="size-4" /> Upload data
                </Link>
              </Button>
              <Button
                asChild
                variant="outline"
                size="sm"
                onClick={() => setDashboardMode('demo')}
              >
                <Link to="/dashboard">Open demo dashboard</Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    )
  }

  return (
    <div className="page-container space-y-5">
      <PageHeader
        title="AI Assistant"
        description="Ask questions about the selected upload. Totals, rankings, averages and trends are calculated by pandas on the backend; the assistant explains them without inventing numbers."
        actions={<DatasetSelector />}
      />

      {sessionExpired && (
        <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-[11.5px] text-amber-900">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
          A previous dataset was removed from the local library. Questions use the dataset selected above.
        </div>
      )}

      {catalogLoading && !catalog && (
        <div className="space-y-4">
          <Skeleton className="h-24 rounded-xl" />
          <Skeleton className="h-[540px] rounded-xl" />
        </div>
      )}

      {catalogError && !catalog && (
        <Card className="border-red-200 bg-red-50/50">
          <CardContent className="flex flex-col items-start gap-2 p-5">
            <p className="flex items-center gap-2 text-[13px] font-semibold text-slate-900">
              <AlertTriangle className="size-4 text-red-600" /> Could not inspect this dataset
            </p>
            <p className="text-[12px] text-slate-600">{catalogError}</p>
            <Button type="button" size="sm" onClick={reloadCatalog}>
              Try again
            </Button>
          </CardContent>
        </Card>
      )}

      {catalog && !effectiveMapping && (
        <Card className="border-amber-200 bg-amber-50/50">
          <CardContent className="flex items-start gap-2 p-5 text-[12.5px] text-amber-900">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" />
            Column roles could not be prepared for this dataset, so questions cannot be answered
            accurately yet. Review the columns on the Analytics page, then return here.
          </CardContent>
        </Card>
      )}

      {catalog && effectiveMapping && (
        <>
          {!mappingConfirmed && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-secondary/30 px-3.5 py-2.5 text-[11.5px] text-slate-700">
              <Sparkles className="size-3.5 text-primary" />
              Using the backend&apos;s suggested column roles for this dataset.
              <Link
                to="/analytics"
                className="inline-flex items-center gap-1 font-semibold text-primary hover:underline"
              >
                Review mappings <ArrowUpRight className="size-3" />
              </Link>
            </div>
          )}

          {activeFilters.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-primary/20 bg-primary-soft/40 px-3.5 py-2.5 text-[11.5px] text-slate-700">
              <Calculator className="size-3.5 text-primary" />
              Answers respect {activeFilters.length} active analytics filter
              {activeFilters.length === 1 ? '' : 's'}:
              <span className="truncate font-medium">{activeFilters.join(' · ')}</span>
              <Link to="/analytics" className="font-semibold text-primary hover:underline">
                Adjust
              </Link>
            </div>
          )}

          <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_300px]">
            <Card className="flex min-h-[560px] flex-col overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 px-4 py-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-primary-soft text-primary">
                    <Bot className="size-[18px]" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-[13px] font-semibold text-slate-900">AI Data Analyst</p>
                    <p className="truncate text-[10.5px] text-muted-foreground">
                      {catalog.dataset.filename} · {catalog.dataset.version_label} ·{' '}
                      {formatNumber(catalog.dataset.rows)} rows
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant={status?.mode === 'ai' ? 'default' : 'secondary'} className="h-7">
                    {status?.mode === 'ai' ? 'AI explanations on' : 'Deterministic mode'}
                  </Badge>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setClearOpen(true)}
                    disabled={
                      (!messages.length && !conversationError) || pending || historyLoading
                    }
                    aria-label="Clear saved conversation"
                  >
                    <Trash2 className="size-3.5" /> Clear
                  </Button>
                </div>
              </div>

              <div
                ref={scrollRef}
                className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4"
                aria-live="polite"
                aria-label="Conversation"
              >
                {historyLoading && messages.length === 0 && (
                  <div className="flex items-center justify-center gap-2 py-12 text-[12px] text-muted-foreground">
                    <Loader2 className="size-4 animate-spin text-primary" />
                    Restoring the saved conversation…
                  </div>
                )}

                {messages.length === 0 && !pending && !historyLoading && (
                  <div className="flex h-full min-h-[360px] flex-col items-center justify-center px-4 text-center">
                    <span className="grid size-14 place-items-center rounded-2xl bg-primary-soft text-primary">
                      <Bot className="size-7" />
                    </span>
                    <h3 className="mt-3 text-[15px] font-semibold text-slate-900">
                      Ask your data a question
                    </h3>
                    <p className="mt-1.5 max-w-md text-[12px] leading-relaxed text-muted-foreground">
                      Try a total, a ranking, a trend or a summary. The assistant will show the
                      calculated values, the method and the exact rows and filters it used.
                    </p>
                    <div className="mt-4 flex max-w-xl flex-wrap justify-center gap-1.5">
                      {suggestions.slice(0, 4).map((suggestion) => (
                        <button
                          key={suggestion}
                          type="button"
                          onClick={() => void ask(suggestion)}
                          className="rounded-full border border-border bg-card px-3 py-1.5 text-[11.5px] font-medium text-slate-700 transition-colors hover:border-primary/40 hover:bg-primary-soft hover:text-primary"
                        >
                          {suggestion}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {messages.map((entry) =>
                  entry.role === 'user' ? (
                    <div key={entry.id} className="flex justify-end">
                      <div className="max-w-[85%] rounded-xl rounded-tr-sm bg-primary px-3.5 py-2 text-[12.5px] leading-relaxed text-primary-foreground shadow-sm">
                        {entry.text}
                      </div>
                    </div>
                  ) : (
                    <div key={entry.id} className="flex items-start gap-2">
                      <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-full bg-primary-soft text-primary">
                        <Bot className="size-4" />
                      </span>
                      <div className="min-w-0 flex-1 rounded-xl rounded-tl-sm border border-border/70 bg-card px-3.5 py-3 shadow-sm">
                        {entry.answer ? (
                          <AssistantAnswerCard
                            answer={entry.answer}
                            onAsk={(question) => void ask(question)}
                          />
                        ) : (
                          <div className="space-y-2">
                            <p className="flex items-start gap-2 text-[12.5px] text-red-800">
                              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-red-600" />
                              {entry.error}
                            </p>
                            {entry.question && (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => void ask(entry.question ?? '')}
                                disabled={pending}
                              >
                                Try again
                              </Button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  ),
                )}

                {pending && <LoadingBubble />}
              </div>

              <form
                onSubmit={(event) => {
                  event.preventDefault()
                  void ask(composer)
                }}
                className="border-t border-border/70 bg-secondary/20 p-3"
              >
                <div className="flex items-end gap-2">
                  <Input
                    value={composer}
                    onChange={(event) => setComposer(event.target.value)}
                    placeholder={
                      canAsk
                        ? 'Ask about revenue, products, cities, trends or unusual values…'
                        : 'Preparing this dataset…'
                    }
                    aria-label="Question about the selected dataset"
                    maxLength={MAX_QUESTION}
                    disabled={!canAsk}
                    className="h-10 flex-1 bg-card"
                  />
                  <Button
                    type="submit"
                    size="icon"
                    className="size-10"
                    disabled={!canAsk || !composer.trim()}
                    aria-label="Send question"
                  >
                    {pending ? (
                      <Loader2 className="size-4 animate-spin" />
                    ) : (
                      <Send className="size-4" />
                    )}
                  </Button>
                </div>
                <p className="mt-1.5 px-0.5 text-[10px] text-muted-foreground">
                  Calculations run on the backend with pandas. Questions are limited to{' '}
                  {MAX_QUESTION} characters; unsupported questions are refused, not guessed.
                </p>
              </form>
            </Card>

            <aside className="space-y-3">
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="flex items-center gap-1.5 text-[13px]">
                    <Sparkles className="size-3.5 text-primary" /> Suggested questions
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-1.5 pt-0">
                  {suggestions.map((suggestion) => (
                    <button
                      key={suggestion}
                      type="button"
                      onClick={() => void ask(suggestion)}
                      disabled={!canAsk}
                      className="flex w-full items-start gap-1.5 rounded-lg border border-transparent px-2 py-1.5 text-left text-[11.5px] leading-snug text-slate-700 transition-colors hover:border-border hover:bg-secondary/40 disabled:opacity-50"
                    >
                      <ArrowUpRight className="mt-0.5 size-3 shrink-0 text-primary" />
                      {suggestion}
                    </button>
                  ))}
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="flex items-center gap-1.5 text-[13px]">
                    <ShieldCheck className="size-3.5 text-primary" /> How answers work
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-2 pt-0 text-[11px] leading-relaxed text-slate-600">
                  <p>
                    Every number comes from a fixed, allowlisted calculation over the selected
                    dataset version and filters. No SQL or generated code is executed.
                  </p>
                  <p>
                    Rankings and totals exclude blank, missing and non-numeric cells rather than
                    filling them in.
                  </p>
                  <p>
                    Calculated facts are always labelled. AI wording, when enabled, is shown
                    separately and never receives your rows.
                  </p>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="flex items-center gap-1.5 text-[13px]">
                    <Bot className="size-3.5 text-primary" /> Answer mode
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-1.5 pt-0 text-[11px] leading-relaxed text-slate-600">
                  <Badge variant={status?.mode === 'ai' ? 'default' : 'secondary'}>
                    {status?.mode === 'ai' ? 'AI explanations' : 'Deterministic only'}
                  </Badge>
                  <p>
                    {status?.note ??
                      'Calculations are deterministic. No AI key is configured, so answers are calculated and explained entirely by the backend.'}
                  </p>
                  {status?.ai_configured && status.model && (
                    <p className="text-[10.5px] text-muted-foreground">
                      Explanation model: {status.model}
                    </p>
                  )}
                </CardContent>
              </Card>
            </aside>
          </div>
        </>
      )}

      {conversationError && (
        <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-[11.5px] text-amber-900">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
          <span>
            The saved conversation could not be restored ({conversationError}). New questions
            still work and will be saved for this dataset version.
          </span>
        </div>
      )}

      <ConfirmDialog
        open={clearOpen}
        onOpenChange={setClearOpen}
        title="Clear this saved conversation?"
        description="This permanently removes the chat saved for this dataset and version, for every refresh and browser restart. The dataset, cleaning history, mappings and filters are not affected."
        confirmLabel="Clear conversation"
        pending={clearing}
        onConfirm={() => void clearSavedConversation()}
      />
    </div>
  )
}
