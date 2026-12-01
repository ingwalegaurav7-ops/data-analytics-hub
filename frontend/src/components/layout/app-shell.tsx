import { useEffect, useState } from 'react'
import { Outlet } from 'react-router-dom'

import { BackendHealthNotifier } from '@/components/common/backend-health-notifier'
import { Sidebar } from '@/components/layout/sidebar'
import { Topbar } from '@/components/layout/topbar'
import { NotificationToaster } from '@/components/notifications/notification-toaster'
import { TutorialProvider } from '@/components/tutorial/tutorial-provider'
import { Dialog, SheetContent } from '@/components/ui/sheet'
import { TooltipProvider } from '@/components/ui/tooltip'
import { product } from '@/config/product'
import { cn } from '@/lib/utils'

const COLLAPSE_STORAGE_KEY = 'salesiq.sidebar.collapsed'

export function AppShell() {
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false
    return window.localStorage.getItem(COLLAPSE_STORAGE_KEY) === 'true'
  })
  const [mobileOpen, setMobileOpen] = useState(false)

  useEffect(() => {
    window.localStorage.setItem(COLLAPSE_STORAGE_KEY, String(collapsed))
  }, [collapsed])

  // The drawer closes itself through Sidebar's onNavigate handler, so no
  // route-watching effect is needed here.

  return (
    <TutorialProvider>
      <TooltipProvider>
        <div className="min-h-screen bg-background">
          <BackendHealthNotifier />
          <NotificationToaster />
          {/* Desktop sidebar */}
          <aside
            className={cn(
              'fixed inset-y-0 left-0 z-40 hidden border-r border-sidebar-border transition-[width] duration-200 lg:block',
              collapsed ? 'w-[72px]' : 'w-[240px]',
            )}
          >
            <Sidebar
              collapsed={collapsed}
              onToggleCollapse={() => setCollapsed((value) => !value)}
            />
          </aside>

          {/* Mobile drawer */}
          <Dialog open={mobileOpen} onOpenChange={setMobileOpen}>
            <SheetContent aria-label="Navigation">
              <Sidebar collapsed={false} onToggleCollapse={() => undefined} onNavigate={() => setMobileOpen(false)} isMobile />
            </SheetContent>
          </Dialog>

          <div
            className={cn(
              'flex min-h-screen flex-col transition-[padding] duration-200',
              collapsed ? 'lg:pl-[72px]' : 'lg:pl-[240px]',
            )}
          >
            <Topbar onOpenMobileNav={() => setMobileOpen(true)} />

            <main className="flex-1">
              <Outlet />
            </main>

            <footer className="border-t border-border/70 px-4 py-4 sm:px-6 lg:px-8">
              <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-1 text-[11.5px] text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
                <p>
                  {product.name} · {product.tagline}
                </p>
                <p>Dashboard demo is optional · uploaded datasets are saved locally.</p>
              </div>
            </footer>
          </div>
        </div>
      </TooltipProvider>
    </TutorialProvider>
  )
}
