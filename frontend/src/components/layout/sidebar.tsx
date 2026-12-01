import { NavLink, useLocation } from 'react-router-dom'
import { ChevronsLeft, ChevronsRight, CircleDot } from 'lucide-react'

import { Logo } from '@/components/layout/logo'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import { navigation, utilityNavigation, type NavItem } from '@/config/navigation'
import { cn } from '@/lib/utils'

interface SidebarProps {
  collapsed: boolean
  onToggleCollapse: () => void
  onNavigate?: () => void
  /** Mobile drawer renders without the collapse control. */
  isMobile?: boolean
}

function SidebarLink({
  item,
  collapsed,
  onNavigate,
}: {
  item: NavItem
  collapsed: boolean
  onNavigate?: () => void
}) {
  const { pathname } = useLocation()
  const isActive = pathname === item.to
  const link = (
    <NavLink
      to={item.to}
      onClick={onNavigate}
      aria-label={collapsed ? item.label : undefined}
      className={cn(
        'nav-link group relative',
        isActive && 'nav-link-active',
        collapsed && 'justify-center px-0',
      )}
    >
      <item.icon
        className={cn(
          'size-[18px] shrink-0 transition-colors',
          isActive ? 'text-sidebar-foreground' : 'text-sidebar-muted group-hover:text-sidebar-foreground',
        )}
      />
      {!collapsed && <span className="flex-1 truncate">{item.label}</span>}
    </NavLink>
  )

  if (!collapsed) return link

  return (
    <Tooltip delayDuration={150}>
      <TooltipTrigger asChild>{link}</TooltipTrigger>
      <TooltipContent side="right">{item.label}</TooltipContent>
    </Tooltip>
  )
}

export function Sidebar({ collapsed, onToggleCollapse, onNavigate, isMobile = false }: SidebarProps) {
  const showLabels = isMobile || !collapsed
  const isCollapsed = !showLabels
  // Original sidebar exposes only these four navigation sections, in this order.
  // Keep the rest of `navigation` available for routing/page titles.
  const visibleNavigation = navigation.filter((section) =>
    ['Overview', 'Data', 'Analytics', 'AI'].includes(section.title),
  )

  return (
    <div className="flex h-[100dvh] min-h-0 flex-col bg-sidebar">
      {/* Brand */}
      {isCollapsed ? (
        <div className="flex h-20 shrink-0 flex-col items-center justify-center gap-1 border-b border-sidebar-border px-2">
          <Logo variant="sidebar" showWordmark={false} />
          {!isMobile && (
            <button
              type="button"
              onClick={onToggleCollapse}
              aria-label="Expand sidebar"
              className="flex size-8 items-center justify-center rounded-lg text-sidebar-muted transition-colors hover:bg-sidebar-hover hover:text-sidebar-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-active-accent"
            >
              <ChevronsRight className="size-4" />
            </button>
          )}
        </div>
      ) : (
        <div className="flex h-16 shrink-0 items-center justify-between border-b border-sidebar-border px-4">
          <Logo variant="sidebar" showWordmark />
          {!isMobile && (
            <button
              type="button"
              onClick={onToggleCollapse}
              aria-label="Collapse sidebar"
              className="flex size-8 items-center justify-center rounded-lg text-sidebar-muted transition-colors hover:bg-sidebar-hover hover:text-sidebar-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-active-accent"
            >
              <ChevronsLeft className="size-4" />
            </button>
          )}
        </div>
      )}

      {/* Workspace switcher */}
      <div className="border-b border-sidebar-border p-3">
        {isCollapsed ? (
          <Tooltip delayDuration={150}>
            <TooltipTrigger asChild>
              <button
                type="button"
                className="grid size-10 w-full place-items-center rounded-lg bg-sidebar-active-accent text-[11px] font-bold text-white transition-colors hover:bg-sidebar-brand"
              >
                NR
              </button>
            </TooltipTrigger>
            <TooltipContent side="right">Northwind Retail — demo workspace</TooltipContent>
          </Tooltip>
        ) : (
          <div className="flex items-center gap-2.5 rounded-lg bg-sidebar-hover p-2.5 transition-colors hover:bg-sidebar-accent">
            <span className="grid size-8 shrink-0 place-items-center rounded-md bg-sidebar-active-accent text-[11px] font-bold text-white">
              NR
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-semibold text-sidebar-foreground">Northwind Retail</p>
              <p className="truncate text-[11px] text-sidebar-muted">Demo workspace</p>
            </div>
            <CircleDot className="size-3.5 text-sidebar-active-accent" aria-label="Workspace active" />
          </div>
        )}
      </div>

      {/* Navigation */}
      <nav
        data-tour="sidebar-nav"
        className="sidebar-scroll min-h-0 flex-1 overflow-y-scroll overflow-x-hidden px-3 py-3"
        aria-label="Main navigation"
      >
        {visibleNavigation.map((section) => (
          <div key={section.title} className="mb-3 last:mb-0">
            {!isCollapsed && (
              <p className="mb-2 px-3 text-[10px] font-bold uppercase tracking-[0.1em] text-sidebar-heading">
                {section.title}
              </p>
            )}
            <div className="space-y-2">
              {section.items.map((item) => (
                <SidebarLink
                  key={item.to}
                  item={item}
                  collapsed={isCollapsed}
                  onNavigate={onNavigate}
                />
              ))}
            </div>
          </div>
        ))}
      </nav>

      {/* Footer: utility links and help panel */}
      <div className="shrink-0 border-t border-sidebar-border p-3">
        <div className="space-y-2">
          {utilityNavigation.map((item) => (
            <SidebarLink
              key={item.to}
              item={item}
              collapsed={isCollapsed}
              onNavigate={onNavigate}
            />
          ))}
        </div>
      </div>
    </div>
  )
}