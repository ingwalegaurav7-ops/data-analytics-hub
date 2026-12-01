export interface PagePlan {
  summary: string
  planned: string[]
  /** What the user can do on this page today, if anything. */
  availableNote?: string
}

export const pagePlans: Record<string, PagePlan> = {
  '/insights': {
    summary:
      'Automatic findings surface what changed in your numbers, where value is concentrated and what looks unusual — no chart-building required.',
    availableNote:
      'Findings are calculated deterministically from the selected dataset version and active filters, with the evidence shown on every card.',
    planned: [
      'Plain-English insight cards generated from your datasets',
      'Trend, anomaly and target-tracking detection',
      'One-click jump from an insight to the supporting chart',
      'Weekly insight digest without opening the dashboard',
    ],
  },
  '/datasets': {
    summary:
      'A single home for every spreadsheet your team imports, with a spreadsheet-style preview before you analyse it.',
    planned: [
      'List of imported datasets with size, rows and freshness',
      'Airtable-style grid preview of the first rows',
      'Column types, quality score and rename controls',
      'Search, filter and archive for older files',
    ],
  },
  '/upload': {
    summary:
      'A guided upload flow for CSV and Excel files, built so a first-time user cannot get lost.',
    planned: [
      'Drag-and-drop upload with a clear file-size guide',
      'Automatic column detection and type guessing',
      'Step-by-step review before anything is saved',
      'Helpful, non-technical error messages',
    ],
  },
  '/cleaning': {
    summary:
      'Simple, reversible suggestions for messy data — missing values, duplicates and inconsistent formats.',
    planned: [
      'Suggested fixes with a plain-English reason for each',
      'Preview before/after for every change',
      'Approve individual fixes or all safe fixes at once',
      'Undo and a record of every cleaning step',
    ],
  },
  '/analytics': {
    summary:
      'Interactive charts you can build with clicks, not code, and filter down to the question you actually have.',
    planned: [
      'Drag-and-drop chart builder with sensible defaults',
      'Filters for date range, region, channel and more',
      'Save any view as a reusable chart',
      'Export a chart as an image or CSV',
    ],
  },
  '/reports': {
    summary:
      'Turn a dashboard or chart into a report you can share with people who do not log in.',
    planned: [
      'Save snapshots of dashboards',
      'Shareable read-only links',
      'Scheduled email delivery',
      'Branded PDF export',
    ],
  },
  '/assistant': {
    summary:
      'Ask a question in everyday language and get an answer with the chart that proves it.',
    planned: [
      'Natural-language questions about your own data',
      'Answers combined with the chart that supports them',
      'Follow-up questions with conversation context',
      'A visible log of the query used, for trust',
    ],
  },
  '/ai-dashboards': {
    summary:
      'Describe the dashboard you want and let the assistant propose a layout you can adjust.',
    planned: [
      'Generate a starter dashboard from a short description',
      'Suggested chart types with a reason for each',
      'Rearrange and edit any generated block',
      'Save the result as a normal dashboard',
    ],
  },
  '/team': {
    summary:
      'Invite colleagues and give them exactly the access they need — nothing more.',
    planned: [
      'Invite by email with role presets',
      'Owner, Admin, Analyst and Viewer roles',
      'Pending invitation status and resend',
      'Remove access instantly',
    ],
  },
  '/workspace': {
    summary:
      'Workspace name, branding and plan details in one place.',
    planned: [
      'Rename the workspace and upload a logo',
      'Manage plan and seats',
      'Danger-zone actions with confirmation',
      'Workspace-level defaults for new datasets',
    ],
  },
  '/settings': {
    summary: 'Personal preferences for how the product looks and behaves for you.',
    planned: [
      'Profile details and password change',
      'Default date range and number formats',
      'Notification preferences',
      'Connected AI provider key, added when AI ships',
    ],
  },
  '/login': {
    summary:
      'Sign-in and registration, so every workspace is private and every report is shared with the right people.',
    planned: [
      'Email and password sign in',
      'Registration with email verification',
      'Protected routes and session handling',
      'Password reset flow',
    ],
  },
}
