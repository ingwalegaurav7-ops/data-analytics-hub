import {
  BarChart3,
  Bot,
  Database,
  FileBarChart,
  Home,
  LayoutDashboard,
  Lightbulb,
  Settings,
  Sparkles,
  TrendingUp,
  Upload,
  Users,
  Wand2,
  LifeBuoy,
  Building2,
  type LucideIcon,
} from 'lucide-react'

export interface NavItem {
  label: string
  to: string
  icon: LucideIcon
  /** Stage in which the page becomes functional. 1 = usable now. */
  stage: number
  /** Already built even if its roadmap stage has not shipped yet. */
  available?: boolean
  description: string
}

export interface NavSection {
  title: string
  items: NavItem[]
}

export const navigation: NavSection[] = [
  {
    title: 'Overview',
    items: [
      {
        label: 'Dashboard',
        to: '/dashboard',
        icon: Home,
        stage: 1,
        description: 'Your business at a glance with headline KPIs and trends.',
      },
      {
        label: 'Insights',
        to: '/insights',
        icon: Lightbulb,
        stage: 4,
        available: true,
        description: 'Automatic findings and AI-generated business insights.',
      },
      {
        label: 'Recommendations',
        to: '/recommendations',
        icon: Lightbulb,
        stage: 4,
        available: true,
        description: 'Prioritised actions with the calculations behind each one.',
      },
    ],
  },
  {
    title: 'Data',
    items: [
      {
        label: 'Datasets',
        to: '/datasets',
        icon: Database,
        stage: 4,
        available: true,
        description: 'A saved library of every spreadsheet and table you have imported.',
      },
      {
        label: 'Upload data',
        to: '/upload',
        icon: Upload,
        stage: 2,
        description: 'Upload a CSV or Excel file and review its automatic profile.',
      },
      {
        label: 'Data cleaning',
        to: '/cleaning',
        icon: Wand2,
        stage: 2,
        description: 'Preview, apply and undo fixes for missing or messy values.',
      },
    ],
  },
  {
    title: 'Analytics',
    items: [
      {
        label: 'Analytics',
        to: '/analytics',
        icon: BarChart3,
        stage: 3,
        description: 'Map columns, build charts and filter your uploaded data.',
      },
      {
        label: 'Forecasting',
        to: '/forecasting',
        icon: TrendingUp,
        stage: 4,
        available: true,
        description: 'Project a metric forward with validation against your own history.',
      },
      {
        label: 'Reports',
        to: '/reports',
        icon: FileBarChart,
        stage: 6,
        available: true,
        description: 'Saved and scheduled reports for your team.',
      },
    ],
  },
  {
    title: 'AI',
    items: [
      {
        label: 'AI Assistant',
        to: '/assistant',
        icon: Bot,
        stage: 6,
        available: true,
        description: 'Ask plain-English questions and get calculated answers from your data.',
      },
      {
        label: 'AI Dashboards',
        to: '/ai-dashboards',
        icon: Sparkles,
        stage: 4,
        available: true,
        description: 'Generate and save an editable dashboard from your dataset.',
      },
    ],
  },
  {
    title: 'Workspace',
    items: [
      {
        label: 'Team',
        to: '/team',
        icon: Users,
        stage: 8,
        description: 'Invite teammates and manage their access.',
      },
      {
        label: 'Workspace',
        to: '/workspace',
        icon: Building2,
        stage: 8,
        description: 'Workspace details, branding and billing.',
      },
    ],
  },
]

export const utilityNavigation: NavItem[] = [
  {
    label: 'Settings',
    to: '/settings',
    icon: Settings,
    stage: 8,
    description: 'Personal preferences and account settings.',
  },
  {
    label: 'Help & guides',
    to: '/help',
    icon: LifeBuoy,
    stage: 1,
    description: 'Short guides that explain the basics step by step.',
  },
]

/** Quick-access cards shown on the dashboard. */
export const quickActions: Array<{
  label: string
  to: string
  description: string
  icon: LucideIcon
  stage: number
  available?: boolean
}> = [
  {
    label: 'Upload data',
    to: '/upload',
    description: 'CSV or Excel, profiled and previewed',
    icon: Upload,
    stage: 2,
  },
  {
    label: 'Ask the assistant',
    to: '/assistant',
    description: 'Plain-English questions, calculated answers',
    icon: Bot,
    stage: 6,
    available: true,
  },
  {
    label: 'Build a dashboard',
    to: '/ai-dashboards',
    description: 'Charts assembled automatically',
    icon: LayoutDashboard,
    stage: 4,
    available: true,
  },
]

export const allNavItems: NavItem[] = [
  ...navigation.flatMap((section) => section.items),
  ...utilityNavigation,
]
