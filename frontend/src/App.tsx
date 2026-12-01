import { Navigate, Route, Routes } from 'react-router-dom'
import { LogIn } from 'lucide-react'

import { AppShell } from '@/components/layout/app-shell'
import { allNavItems } from '@/config/navigation'
import { AnalyticsProvider } from '@/context/analytics-context'
import { NotificationProvider } from '@/context/notification-context'
import { product } from '@/config/product'
import { AiDashboardsPage } from '@/pages/ai-dashboards-page'
import { AnalyticsPage } from '@/pages/analytics-page'
import { AssistantPage } from '@/pages/assistant-page'
import { CleaningPage } from '@/pages/cleaning-page'
import { DashboardPage } from '@/pages/dashboard-page'
import { DatasetsPage } from '@/pages/datasets-page'
import { ForecastingPage } from '@/pages/forecasting-page'
import { HelpPage } from '@/pages/help-page'
import { InsightsPage } from '@/pages/insights-page'
import { NotFoundPage } from '@/pages/not-found-page'
import { PlaceholderPage } from '@/pages/placeholder-page'
import { RecommendationsPage } from '@/pages/recommendations-page'
import { ReportsPage } from '@/pages/reports-page'
import { UploadPage } from '@/pages/upload-page'

// Every navigation entry that is not built yet still gets a real, routed screen
// so the whole product map is explorable.
const plannedRoutes = allNavItems.filter(
  (item) => item.stage > product.stage && !item.available,
)

export default function App() {
  return (
    <NotificationProvider>
      <AnalyticsProvider>
        <Routes>
      <Route element={<AppShell />}>
        <Route index element={<Navigate to="/dashboard" replace />} />
        <Route path="/dashboard" element={<DashboardPage />} />
        <Route path="/analytics" element={<AnalyticsPage />} />
        <Route path="/insights" element={<InsightsPage />} />
        <Route path="/recommendations" element={<RecommendationsPage />} />
        <Route path="/ai-dashboards" element={<AiDashboardsPage />} />
        <Route path="/forecasting" element={<ForecastingPage />} />
        <Route path="/reports" element={<ReportsPage />} />
        <Route path="/assistant" element={<AssistantPage />} />
        <Route path="/datasets" element={<DatasetsPage />} />
        <Route path="/upload" element={<UploadPage />} />
        <Route path="/cleaning" element={<CleaningPage />} />
        <Route path="/help" element={<HelpPage />} />

        {plannedRoutes.map((item) => (
          <Route
            key={item.to}
            path={item.to}
            element={
              <PlaceholderPage
                path={item.to}
                title={item.label}
                icon={item.icon}
                description={item.description}
              />
            }
          />
        ))}

        <Route
          path="/login"
          element={
            <PlaceholderPage
              path="/login"
              title="Sign in"
              icon={LogIn}
              description="Sign in is not available yet — accounts arriving soon."
            />
          }
        />

        <Route path="*" element={<NotFoundPage />} />
        </Route>
        </Routes>
      </AnalyticsProvider>
    </NotificationProvider>
  )
}
