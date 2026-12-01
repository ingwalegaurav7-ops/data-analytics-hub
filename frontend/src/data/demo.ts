/**
 * ---------------------------------------------------------------------------
 * DEMO DATA ONLY
 * ---------------------------------------------------------------------------
 * Every number in this file is fabricated sample data used to present the
 * dashboard. Nothing here is connected to a database, a file upload, or the
 * FastAPI backend. Replace it when real datasets are connected.
 */

export interface KpiMetric {
  id: string
  label: string
  value: number
  format: 'currency' | 'number' | 'percent'
  delta: number
  comparison: string
  icon: 'revenue' | 'orders' | 'customers' | 'conversion'
}

export const kpiMetrics: KpiMetric[] = [
  {
    id: 'revenue',
    label: 'Total revenue',
    value: 482650,
    format: 'currency',
    delta: 12.4,
    comparison: 'vs. previous 30 days',
    icon: 'revenue',
  },
  {
    id: 'orders',
    label: 'Orders',
    value: 3842,
    format: 'number',
    delta: 8.1,
    comparison: 'vs. previous 30 days',
    icon: 'orders',
  },
  {
    id: 'customers',
    label: 'Active customers',
    value: 1267,
    format: 'number',
    delta: 4.6,
    comparison: 'vs. previous 30 days',
    icon: 'customers',
  },
  {
    id: 'conversion',
    label: 'Conversion rate',
    value: 3.8,
    format: 'percent',
    delta: -0.9,
    comparison: 'vs. previous 30 days',
    icon: 'conversion',
  },
]

export interface RevenuePoint {
  label: string
  revenue: number
  target: number
}

/** 12 weeks of demo revenue against a flat target line. */
export const revenueTrend: RevenuePoint[] = [
  { label: 'Wk 1', revenue: 28400, target: 30000 },
  { label: 'Wk 2', revenue: 32100, target: 30000 },
  { label: 'Wk 3', revenue: 30850, target: 30000 },
  { label: 'Wk 4', revenue: 36200, target: 32000 },
  { label: 'Wk 5', revenue: 34900, target: 32000 },
  { label: 'Wk 6', revenue: 38750, target: 34000 },
  { label: 'Wk 7', revenue: 41300, target: 34000 },
  { label: 'Wk 8', revenue: 39600, target: 36000 },
  { label: 'Wk 9', revenue: 44100, target: 36000 },
  { label: 'Wk 10', revenue: 46800, target: 38000 },
  { label: 'Wk 11', revenue: 45200, target: 38000 },
  { label: 'Wk 12', revenue: 51200, target: 40000 },
]

export interface ChannelPoint {
  channel: string
  revenue: number
}

export const revenueByChannel: ChannelPoint[] = [
  { channel: 'Online', revenue: 186400 },
  { channel: 'Retail', revenue: 132800 },
  { channel: 'Partner', revenue: 96400 },
  { channel: 'Wholesale', revenue: 67050 },
]

export interface RegionPoint {
  region: string
  share: number
}

export const revenueByRegion: RegionPoint[] = [
  { region: 'North America', share: 42 },
  { region: 'Europe', share: 27 },
  { region: 'Asia Pacific', share: 19 },
  { region: 'Latin America', share: 8 },
  { region: 'Middle East & Africa', share: 4 },
]

export interface InsightPreview {
  id: string
  title: string
  detail: string
  tone: 'positive' | 'attention' | 'neutral'
  category: string
}

export const insightPreviews: InsightPreview[] = [
  {
    id: 'ins-1',
    title: 'Online channel grew 18% week over week',
    detail: 'Demo insight — automatic trend detection is coming in a future update.',
    tone: 'positive',
    category: 'Trend',
  },
  {
    id: 'ins-2',
    title: 'Conversion rate dipped for returning customers',
    detail: 'Demo insight — anomaly detection is coming in a future update.',
    tone: 'attention',
    category: 'Anomaly',
  },
  {
    id: 'ins-3',
    title: 'Europe is 6 points behind its quarterly plan',
    detail: 'Demo insight — target tracking will connect to your real data.',
    tone: 'neutral',
    category: 'Target',
  },
]

export interface DemoDataset {
  id: string
  name: string
  rows: number
  columns: number
  sizeBytes: number
  status: 'ready' | 'cleaning' | 'needs-review'
  owner: string
  updatedAt: string
}

export const demoDatasets: DemoDataset[] = [
  {
    id: 'ds-1',
    name: 'Q3 Sales Export',
    rows: 18420,
    columns: 22,
    sizeBytes: 2411724,
    status: 'ready',
    owner: 'Priya Nair',
    updatedAt: '2026-11-18',
  },
  {
    id: 'ds-2',
    name: 'Customer Accounts',
    rows: 4820,
    columns: 14,
    sizeBytes: 892340,
    status: 'ready',
    owner: 'Marcus Lee',
    updatedAt: '2026-11-16',
  },
  {
    id: 'ds-3',
    name: 'Marketing Spend',
    rows: 9640,
    columns: 9,
    sizeBytes: 421890,
    status: 'needs-review',
    owner: 'Ana Souza',
    updatedAt: '2026-11-15',
  },
  {
    id: 'ds-4',
    name: 'Product Catalogue',
    rows: 2310,
    columns: 11,
    sizeBytes: 176240,
    status: 'ready',
    owner: 'Priya Nair',
    updatedAt: '2026-11-12',
  },
]

export interface ActivityItem {
  id: string
  actor: string
  action: string
  target: string
  when: string
}

export const recentActivity: ActivityItem[] = [
  {
    id: 'act-1',
    actor: 'Priya Nair',
    action: 'created a dashboard from',
    target: 'Q3 Sales Export',
    when: '2 hours ago',
  },
  {
    id: 'act-2',
    actor: 'Marcus Lee',
    action: 'shared',
    target: 'Weekly Revenue Overview',
    when: 'Yesterday',
  },
  {
    id: 'act-3',
    actor: 'Ana Souza',
    action: 'uploaded a new dataset',
    target: 'Marketing Spend',
    when: '2 days ago',
  },
  {
    id: 'act-4',
    actor: 'Jordan Blake',
    action: 'invited 3 teammates to',
    target: 'Northwind Retail',
    when: '3 days ago',
  },
]

export interface TeamMember {
  id: string
  name: string
  email: string
  role: 'Owner' | 'Admin' | 'Analyst' | 'Viewer'
  status: 'active' | 'invited'
}

export const teamMembers: TeamMember[] = [
  { id: 'u-1', name: 'Jordan Blake', email: 'jordan@salesiq.demo', role: 'Owner', status: 'active' },
  { id: 'u-2', name: 'Priya Nair', email: 'priya@salesiq.demo', role: 'Admin', status: 'active' },
  { id: 'u-3', name: 'Marcus Lee', email: 'marcus@salesiq.demo', role: 'Analyst', status: 'active' },
  { id: 'u-4', name: 'Ana Souza', email: 'ana@salesiq.demo', role: 'Analyst', status: 'active' },
  { id: 'u-5', name: 'Dev Patel', email: 'dev@salesiq.demo', role: 'Viewer', status: 'invited' },
]
