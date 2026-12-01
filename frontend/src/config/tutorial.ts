import {
  BarChart3,
  Bot,
  CheckCircle2,
  Database,
  FileBarChart,
  Filter,
  LayoutDashboard,
  LifeBuoy,
  ListChecks,
  Maximize2,
  Save,
  Sparkles,
  Table2,
  Upload,
  Wand2,
  type LucideIcon,
} from 'lucide-react'

export interface TutorialStep {
  id: string
  /** Small uppercase label above the title. */
  eyebrow: string
  title: string
  summary: string
  icon: LucideIcon
  /** Route the tour should navigate to for this step. */
  route?: string
  /** CSS selector for the element to highlight. */
  target?: string
  /** Exactly what the user should click, in order. */
  clicks: string[]
  /** What happens after those clicks. */
  next: string
  /** Honest note about anything that is not shipped yet. */
  comingSoon?: string
  /** Optional jump to the screen this step describes. */
  cta?: { label: string; to: string }
}

/**
 * The guided tour. Every step only points at screens and buttons that exist;
 * anything planned is labelled Coming Soon rather than described as working.
 */
export const tutorialSteps: TutorialStep[] = [
  {
    id: 'welcome',
    eyebrow: 'Step 1 — Welcome',
    title: 'Welcome to Data Analytics Hub',
    summary:
      'Data Analytics Hub helps you upload business data, clean it, analyze real values, and visualize the result in one place.',
    icon: Sparkles,
    route: '/dashboard',
    target: '[data-tour="dashboard-heading"]',
    clicks: [
      'Read the Dashboard heading and description.',
      'Use the Demo data / Uploaded data switch to choose your source.',
    ],
    next: 'The tour will move to the sidebar next.',
  },
  {
    id: 'sidebar',
    eyebrow: 'Step 2 — Sidebar navigation',
    title: 'Move between sections',
    summary:
      'The sidebar groups the product into Overview, Data, Analytics, and AI. Settings and Help & guides live below.',
    icon: LayoutDashboard,
    route: '/dashboard',
    target: '[data-tour="sidebar-nav"]',
    clicks: ['Look at the navigation sections and their order.'],
    next: 'The tour will highlight the Dashboard overview next.',
  },
  {
    id: 'dashboard',
    eyebrow: 'Step 3 — Dashboard',
    title: 'Your overview',
    summary:
      'The Dashboard summarizes the selected dataset or demo data and keeps navigation, mode switching, and help in one place.',
    icon: LayoutDashboard,
    route: '/dashboard',
    target: '[data-tour="dashboard-heading"]',
    clicks: ['Switch between Demo data and Uploaded data when a dataset is available.'],
    next: 'The tour will highlight dataset selection next.',
  },
  {
    id: 'dataset-selection',
    eyebrow: 'Step 4 — Dataset selection',
    title: 'Choose the active dataset',
    summary:
      'When uploaded data is active, the dataset selector shows available uploads and versions.',
    icon: Database,
    route: '/dashboard',
    target: '[data-tour="dataset-selector"]',
    clicks: ['Select a dataset or version from the selector.'],
    next: 'The tour will open Upload data next.',
  },
  {
    id: 'upload',
    eyebrow: 'Step 5 — Upload data',
    title: 'Bring in a CSV or Excel file',
    summary:
      'Uploading saves the file to the local library, checks every column, and shows a preview before you change anything.',
    icon: Upload,
    route: '/upload',
    target: '[data-tour="upload-control"]',
    clicks: [
      'Drop or choose a .csv, .xlsx or .xls file.',
      'Press Upload and profile, then read the quality score and preview.',
    ],
    next: 'The tour will open Data cleaning next.',
    cta: { label: 'Open the Upload data screen', to: '/upload' },
  },
  {
    id: 'cleaning',
    eyebrow: 'Step 6 — Data cleaning',
    title: 'Fix gaps, duplicates, and messy formats',
    summary:
      'Data cleaning lets you choose fixes, preview results, and apply only what you want. Steps remain reversible.',
    icon: Wand2,
    route: '/cleaning',
    target: '[data-tour="cleaning-controls"]',
    clicks: [
      'Tick the cleaning steps you want.',
      'Press Preview changes, then Apply cleaning when it looks right.',
    ],
    next: 'The tour will return to Analytics filters next.',
    cta: { label: 'Open Data cleaning', to: '/cleaning' },
  },
  {
    id: 'filters',
    eyebrow: 'Step 7 — Filters',
    title: 'Filter the data',
    summary:
      'Date, category, and numeric filters update KPIs, charts, and the table together.',
    icon: Filter,
    route: '/analytics',
    target: '[data-tour="filters"]',
    clicks: [
      'Use date ranges, category checkboxes, and numeric min/max filters.',
      'Remove active filter chips or clear all filters.',
    ],
    next: 'The tour will highlight KPI cards next.',
  },
  {
    id: 'kpis',
    eyebrow: 'Step 8 — KPI cards',
    title: 'Read metrics with definitions',
    summary:
      'KPI cards are calculated from the filtered rows in the selected dataset version.',
    icon: ListChecks,
    route: '/analytics',
    target: '[data-tour="kpi-cards"]',
    clicks: ['Read each KPI card and its definition.'],
    next: 'The tour will highlight the Analytics page next.',
  },
  {
    id: 'analytics',
    eyebrow: 'Step 9 — Analytics',
    title: 'Analytics workspace',
    summary:
      'The Analytics page combines filters, KPIs, the chart builder, saved charts, and the detailed data table.',
    icon: BarChart3,
    route: '/analytics',
    target: '[data-tour="analytics-heading"]',
    clicks: ['Review the page heading and available controls.'],
    next: 'The tour will highlight Quick Chart Presets next.',
  },
  {
    id: 'presets',
    eyebrow: 'Step 10 — Quick Chart Presets',
    title: 'Use chart presets',
    summary:
      'Preset buttons configure the chart builder for common views such as revenue over time.',
    icon: BarChart3,
    route: '/analytics',
    target: '[data-tour="quick-presets"]',
    clicks: ['Select a preset and watch the chart update.'],
    next: 'The tour will highlight the Chart Builder next.',
  },
  {
    id: 'chart-builder',
    eyebrow: 'Step 11 — Chart Builder',
    title: 'Customize charts',
    summary:
      'Choose chart type, X-axis, Y-axis, aggregation, grouping, sorting, and Top N.',
    icon: BarChart3,
    route: '/analytics',
    target: '[data-tour="chart-builder"]',
    clicks: [
      'Change the chart type and axes.',
      'Adjust aggregation and sorting.',
    ],
    next: 'The tour will highlight chart actions next.',
  },
  {
    id: 'chart-actions',
    eyebrow: 'Step 12 — Chart actions',
    title: 'View and export charts',
    summary:
      'Use PNG and SVG controls to export the current chart.',
    icon: Maximize2,
    route: '/analytics',
    target: '[data-tour="chart-actions"]',
    clicks: ['Try PNG or SVG export.'],
    next: 'The tour will highlight Saved Charts next.',
  },
  {
    id: 'saved-charts',
    eyebrow: 'Step 13 — Saved Charts',
    title: 'Save and reopen charts',
    summary:
      'Saved charts keep your configured chart views for later use in this browser.',
    icon: Save,
    route: '/analytics',
    target: '[data-tour="saved-charts"]',
    clicks: ['Save a chart and reopen it from the saved list.'],
    next: 'The tour will highlight the data table next.',
  },
  {
    id: 'data-table',
    eyebrow: 'Step 14 — Detailed data table',
    title: 'Inspect filtered rows',
    summary:
      'The detailed data table supports sorting and paging over the filtered dataset.',
    icon: Table2,
    route: '/analytics',
    target: '[data-tour="data-table"]',
    clicks: ['Sort columns and move between pages.'],
    next: 'The tour will open Reports next.',
  },
  {
    id: 'reports',
    eyebrow: 'Step 15 — Reports',
    title: 'Reports',
    summary:
      'Reports are planned for a later stage. The route is available as a placeholder.',
    icon: FileBarChart,
    route: '/reports',
    comingSoon: 'Saved, shareable, and scheduled reports are not implemented yet.',
    clicks: ['Review the placeholder screen.'],
    next: 'The tour will open AI Assistant next.',
  },
  {
    id: 'assistant',
    eyebrow: 'Step 16 — AI Assistant',
    title: 'AI Assistant',
    summary:
      'Ask plain-English questions about the selected upload and get answers calculated from your own data, with the table, chart and method shown.',
    icon: Bot,
    route: '/assistant',
    clicks: [
      'Choose a saved dataset and version, or use a suggested question.',
      'Ask a supported question such as a total, ranking or trend.',
      'Review the calculated answer, its evidence and the visible method.',
    ],
    next: 'The tour will open AI Dashboards next.',
  },
  {
    id: 'ai-dashboards',
    eyebrow: 'Step 17 — AI Dashboards',
    title: 'AI Dashboards',
    summary:
      'Generate a starter dashboard from the selected upload, then rename, resize, hide or reconfigure its KPI cards and charts before saving it locally.',
    icon: Sparkles,
    route: '/ai-dashboards',
    clicks: [
      'Press Generate dashboard to create a draft from the confirmed mapping and active filters.',
      'Edit a widget title, chart type or width, then press Save dashboard.',
      'Reopen the board from the saved list to recalculate it from your data.',
    ],
    next: 'The tour will highlight Help & guides next.',
  },
  {
    id: 'help',
    eyebrow: 'Step 18 — Help & guides',
    title: 'Get help',
    summary:
      'Help & guides and the sidebar tour button remain available whenever you need a reminder.',
    icon: LifeBuoy,
    route: '/dashboard',
    target: '[data-tour="sidebar-nav"]',
    clicks: ['Open Help & guides or restart the tour from the dashboard.'],
    next: 'The tour will finish next.',
  },
  {
    id: 'finish',
    eyebrow: 'Step 19 — Tour complete',
    title: "You're ready to explore",
    summary:
      'That is the working journey: upload, clean, map, analyze, filter, visualize, and customize.',
    icon: CheckCircle2,
    route: '/dashboard',
    target: '[data-tour="dashboard-heading"]',
    clicks: ['Press Finish to close the tour.'],
    next: 'Reopen the tour anytime from Help & guides or the dashboard.',
  },
]

export type TutorialStatus = 'unseen' | 'in-progress' | 'completed' | 'skipped'

/** Where the visitor's tour choice is remembered. */
export const TUTORIAL_STORAGE_KEY = 'data-analytics-hub.tutorial.v1'