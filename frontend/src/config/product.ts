export const product = {
  name: 'Data Analytics Hub',
  tagline: 'Upload • Clean • Analyze • Visualize • Report',
  description:
    'Upload your business data, clean messy datasets, explore trends, visualize performance, and generate useful reports—all in one place.',
  /** The stage currently built in this repository. */
  stage: 5,
  totalStages: 8,
} as const

/** Product roadmap shown on the Help page. */
export const roadmap = [
  { stage: 1, title: 'Dashboard & navigation', detail: 'Your business at a glance, with the full product map.', available: true },
  { stage: 2, title: 'Upload & clean data', detail: 'CSV and Excel upload, automatic profiling, reversible cleaning and export.', available: true },
  { stage: 3, title: 'Dynamic analytics', detail: 'Dataset mapping, real KPIs, filters, interactive charts and a filtered table.', available: true },
  { stage: 4, title: 'Library, forecasting & insights', detail: 'A saved dataset library, validated projections and plain-English findings that explain what changed.', available: true },
  { stage: 5, title: 'AI dashboards & recommendations', detail: 'Generate an editable dashboard and prioritised actions, each with the calculations behind it.', available: true },
  { stage: 6, title: 'AI assistant', detail: 'Ask questions in plain English and get calculated, visual answers.', available: true },
  { stage: 7, title: 'Reports & natural-language dashboards', detail: 'Saved, shareable and scheduled reports, plus dashboards built from a written brief.', available: false },
  { stage: 8, title: 'Teams & workspaces', detail: 'Members, roles, permissions and workspace settings.', available: false },
] as const
