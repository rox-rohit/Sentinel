import {
  Activity,
  AlertTriangle,
  Bell,
  ChevronRight,
  Cpu,
  Database,
  FlaskConical,
  Gauge,
  History,
  LayoutDashboard,
  Menu,
  PlugZap,
  Radio,
  RefreshCw,
  Settings,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Wrench,
  X,
  Wifi,
} from 'lucide-react'
import { useState } from 'react'

import { AssistantDock } from '../assistant/AssistantDock'
import type { DatasetState } from '../../lib/api'
import { cx } from '../../lib/cx'
import { navigate, usePath } from '../../lib/router'
import { HelpDrawer } from './HelpDrawer'
import { ThemeMenu } from './ThemeMenu'

const NAV = [
  {
    group: 'Watch the machines',
    items: [
      { href: '/', label: 'All machines', icon: LayoutDashboard },
      { href: '/live', label: 'Live readings', icon: Wifi },
      { href: '/twins', label: 'Digital twin', icon: Cpu },
      { href: '/assets', label: 'One machine', icon: Gauge },
      { href: '/predictive', label: 'Failure risk', icon: Activity },
      { href: '/anomalies', label: 'Something looks off', icon: AlertTriangle },
      { href: '/rul', label: 'How long is left', icon: History },
      { href: '/forecast', label: 'Sensor forecasts', icon: TrendingUp },
    ],
  },
  {
    group: 'Understand and act',
    items: [
      { href: '/explainability', label: 'Why it says this', icon: Sparkles },
      { href: '/maintenance', label: 'What to fix first', icon: Wrench },
      { href: '/analytics', label: 'Trends over time', icon: Radio },
    ],
  },
  {
    group: 'Your data and settings',
    items: [
      { href: '/models', label: 'How accurate', icon: FlaskConical },
      { href: '/onboarding', label: 'Add your data', icon: PlugZap },
      { href: '/datasets', label: 'Your datasets', icon: Database },
      { href: '/settings', label: 'Settings', icon: Settings },
    ],
  },
]

const TITLES: Record<string, string> = {
  '/': 'All machines',
  '/live': 'Live readings',
  '/twins': 'Digital twin',
  '/assets': 'One machine',
  '/predictive': 'Failure risk',
  '/anomalies': 'Something looks off',
  '/rul': 'How long is left',
  '/forecast': 'Sensor forecasts',
  '/explainability': 'Why it says this',
  '/maintenance': 'What to fix first',
  '/analytics': 'Trends over time',
  '/models': 'How accurate',
  '/onboarding': 'Add your data',
  '/datasets': 'Your datasets',
  '/settings': 'Settings',
}

export function AppShell({
  dataset,
  children,
  refresh,
}: {
  dataset: DatasetState
  children: React.ReactNode
  refresh: () => void
}) {
  const path = usePath()
  const [open, setOpen] = useState(false)
  const title = path.startsWith('/assets/') ? 'Digital twin' : (TITLES[path] ?? 'SENTINEL')
  const snapshot = dataset.data
  const live = dataset.source === 'live'

  return (
    <div className="flex min-h-screen bg-bg text-fg">
      {open && (
        <button className="fixed inset-0 z-30 bg-black/60 lg:hidden" onClick={() => setOpen(false)}
          aria-label="Close navigation" />
      )}
      <aside
        className={cx(
          'fixed inset-y-0 left-0 z-40 flex w-[244px] flex-col border-r border-[var(--color-line)] bg-[var(--color-bg-deep)] transition-transform lg:static lg:translate-x-0',
          open ? 'translate-x-0' : '-translate-x-full',
        )}
      >
        <div className="flex items-center gap-2.5 px-4 py-4">
          <div className="relative grid size-8 place-items-center rounded-[9px] border border-[var(--accent-line)] bg-[var(--accent-soft)]">
            <ShieldCheck className="size-4 text-[var(--color-accent)]" />
          </div>
          <div className="leading-tight">
            <div className="text-[13.5px] font-semibold tracking-[0.16em]">SENTINEL</div>
            <div className="text-[9px] uppercase tracking-[0.14em] text-faint">Industrial Intelligence</div>
          </div>
          <button className="ml-auto text-faint lg:hidden" onClick={() => setOpen(false)} aria-label="Close">
            <X className="size-4" />
          </button>
        </div>

        <div className="mx-3 mb-3 rounded-[9px] border border-[var(--color-line)] bg-[var(--overlay-1)] px-3 py-2">
          <div className="flex items-center justify-between text-[10px] uppercase tracking-[0.1em] text-faint">
            <span>Active fleet</span>
            <span className="numeric text-[var(--color-accent)]">{snapshot.fleet.summary.total}</span>
          </div>
          <div className="mt-0.5 truncate text-[11px] text-muted">
            {snapshot.meta.dataset_versions.cmapss ? `C-MAPSS ${snapshot.settings.cmapss_subset}` : 'C-MAPSS'}
          </div>
        </div>

        <nav className="flex-1 overflow-y-auto px-2 pb-4">
          {NAV.map((section) => (
            <div key={section.group} className="mb-4">
              <div className="px-3 pb-1.5 text-[9.5px] font-medium uppercase tracking-[0.16em] text-faint">
                {section.group}
              </div>
              <ul className="space-y-0.5">
                {section.items.map((item) => {
                  const active = path === item.href || (item.href !== '/' && path.startsWith(item.href))
                  return (
                    <li key={item.href}>
                      <button
                        onClick={() => { navigate(item.href); setOpen(false) }}
                        className={cx(
                          'group flex w-full items-center gap-2.5 rounded-[8px] px-3 py-[7px] text-left text-[12px] transition-colors',
                          active
                            ? 'bg-[var(--accent-soft)] text-fg'
                            : 'text-muted hover:bg-[var(--overlay-2)] hover:text-fg',
                        )}
                      >
                        <item.icon className={cx('size-[15px]', active ? 'text-[var(--color-accent)]' : 'text-faint group-hover:text-muted')} />
                        <span className="truncate">{item.label}</span>
                        {active && <span className="ml-auto size-1 rounded-full bg-[var(--color-accent)]" />}
                      </button>
                    </li>
                  )
                })}
              </ul>
            </div>
          ))}
        </nav>

      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-[54px] items-center gap-3 border-b border-[var(--color-line)] bg-[var(--header-bg)] px-4 backdrop-blur">
          <button className="text-muted lg:hidden" onClick={() => setOpen(true)} aria-label="Open navigation">
            <Menu className="size-5" />
          </button>
          <div className="flex min-w-0 items-center gap-1.5 text-[12px]">
            <span className="hidden text-faint sm:inline">Command centre</span>
            <ChevronRight className="hidden size-3 text-faint sm:inline" />
            <span className="truncate font-medium">{title}</span>
          </div>
          <div className="ml-auto flex items-center gap-2">
            <span
              className={cx(
                'hidden items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] uppercase tracking-[0.08em] sm:inline-flex',
                live
                  ? 'border-[var(--good-line)] bg-[var(--good-soft)] text-[var(--color-good)]'
                  : 'border-[var(--color-line-strong)] bg-[var(--overlay-1)] text-muted',
              )}
              title={live
                ? 'Reading live values from the service'
                : 'The service cannot be reached, so the last saved results are shown.'}
            >
              <span className={cx('size-1.5 rounded-full bg-current', live && 'animate-[pulse-soft_2.6s_ease-in-out_infinite]')} />
              {live ? 'Up to date' : 'Saved results'}
            </span>
            <HelpDrawer />
            <ThemeMenu />
            <button
              onClick={refresh}
              className="flex items-center gap-1.5 rounded-[7px] border border-[var(--color-line)] px-2.5 py-1.5 text-[11px] text-muted transition-colors hover:border-[var(--color-line-strong)] hover:text-fg"
              title="Load the latest readings again"
            >
              <RefreshCw className="size-3.5" />
              <span className="hidden sm:inline">Refresh</span>
            </button>
            <div className="hidden items-center gap-1.5 rounded-[7px] border border-[var(--color-line)] px-2.5 py-1.5 text-[11px] text-muted md:flex">
              <Bell className="size-3.5" />
              <span className="numeric">{snapshot.alerts.length}</span>
            </div>
          </div>
        </header>
        <main className="min-w-0 flex-1 px-4 py-4 lg:px-6 lg:py-5">{children}</main>
      </div>

      <AssistantDock />
    </div>
  )
}
