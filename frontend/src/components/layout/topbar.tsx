import { Link, useLocation, useNavigate } from 'react-router-dom'
import {
  ChevronDown,
  CircleHelp,
  Compass,
  LogOut,
  Menu,
  Settings,
  UserRound,
  Info,
} from 'lucide-react'

import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { NotificationBell } from '@/components/notifications/notification-bell'
import { useTutorial } from '@/components/tutorial/tutorial-provider'
import { allNavItems } from '@/config/navigation'
import { useAnalytics } from '@/context/analytics-context'

interface TopbarProps {
  onOpenMobileNav: () => void
}

export function Topbar({ onOpenMobileNav }: TopbarProps) {
  const location = useLocation()
  const navigate = useNavigate()
  const { startTour } = useTutorial()
  const { dashboardMode } = useAnalytics()
  const current = allNavItems.find((item) => item.to === location.pathname)
  const isDatasetPage = ['/upload', '/cleaning', '/analytics'].includes(location.pathname)
  const showDemoBadge =
    !isDatasetPage && !(location.pathname === '/dashboard' && dashboardMode === 'uploaded')

  return (
    <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-border/80 bg-card/85 px-4 backdrop-blur-md sm:px-6">
      <button
        type="button"
        onClick={onOpenMobileNav}
        className="grid size-9 place-items-center rounded-lg text-slate-600 transition-colors hover:bg-secondary hover:text-slate-900 lg:hidden"
        aria-label="Open navigation menu"
      >
        <Menu className="size-5" />
      </button>

      <div className="min-w-0 flex-1">
        <h1 className="truncate text-[15px] font-semibold text-slate-900">
          {current?.label ?? 'Dashboard'}
        </h1>
        <p className="hidden truncate text-xs text-muted-foreground sm:block">
          Northwind Retail · Demo workspace
        </p>
      </div>

      <div className="flex items-center gap-1.5">
        {/* Demo data indicator — only where the figures are actually demo data */}
        {showDemoBadge && (
          <span className="demo-badge hidden md:inline-flex">
            <Info className="size-3" /> Demo data
          </span>
        )}

        <Button
          asChild
          variant="ghost"
          size="icon"
          className="hidden sm:inline-flex"
          aria-label="Help and guides"
        >
          <Link to="/help">
            <CircleHelp className="size-[18px]" />
          </Link>
        </Button>

        {/* Notifications */}
        <NotificationBell />

        {/* Account */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className="flex items-center gap-2 rounded-lg p-1 pr-1.5 transition-colors hover:bg-secondary"
              aria-label="Open account menu"
            >
              <Avatar className="size-8">
                <AvatarFallback className="bg-primary-soft text-[11px] font-bold text-primary">
                  JB
                </AvatarFallback>
              </Avatar>
              <span className="hidden text-left md:block">
                <span className="block text-[13px] font-semibold leading-tight text-slate-900">
                  Jordan Blake
                </span>
                <span className="block text-[11px] leading-tight text-muted-foreground">Owner</span>
              </span>
              <ChevronDown className="hidden size-3.5 text-muted-foreground md:block" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuLabel>Jordan Blake · Owner</DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => navigate('/settings')}>
              <UserRound /> Profile
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => navigate('/settings')}>
              <Settings /> Settings
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => startTour()}>
              <Compass /> Take a tour
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => navigate('/help')}>
              <CircleHelp /> Help &amp; guides
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem disabled>
              <LogOut /> Sign out — coming soon
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  )
}
