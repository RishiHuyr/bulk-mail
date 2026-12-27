import React, { useState } from 'react';
import { Menu, Plus, CheckCircle2, AlertTriangle } from 'lucide-react';
import { Sidebar, NAV_ITEMS } from './Sidebar';
import { Button, Badge } from '../ui';
import { useAuth } from '../../context/AuthContext';

export function AppShell({ activePage, onNavigate, children }) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const { gmail } = useAuth();
  const current = NAV_ITEMS.find((i) => i.id === activePage) || NAV_ITEMS[0];

  return (
    <div className="min-h-screen">
      <Sidebar
        activePage={activePage}
        onNavigate={onNavigate}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
      />

      <div className="flex min-h-screen flex-col lg:pl-64">
        {/* Topbar */}
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-4 border-b border-slate-200/70 bg-white/80 px-4 backdrop-blur-md sm:px-6 lg:px-8">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileOpen(true)}
              className="rounded-xl border border-slate-200 bg-white p-2 text-slate-600 hover:bg-slate-50 lg:hidden"
              aria-label="Open navigation"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <h1 className="truncate text-base font-semibold tracking-tight text-navy-900 sm:text-lg">
                {current.label}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            {gmail.connected ? (
              <button
                onClick={() => onNavigate('settings')}
                className="hidden items-center gap-1.5 rounded-full border border-emerald-200/80 bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-700 transition hover:bg-emerald-100 sm:inline-flex"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span className="max-w-[180px] truncate">{gmail.email}</span>
              </button>
            ) : (
              <button
                onClick={() => onNavigate('settings')}
                className="hidden sm:inline-flex"
              >
                <Badge tone={gmail.configured ? 'amber' : 'slate'}>
                  <AlertTriangle className="h-3 w-3" />
                  {gmail.configured ? 'Gmail Disconnected' : 'Setup Gmail OAuth'}
                </Badge>
              </button>
            )}

            {activePage !== 'create' && (
              <Button size="sm" icon={Plus} onClick={() => onNavigate('create')}>
                New Campaign
              </Button>
            )}
          </div>
        </header>

        {/* Main Content */}
        <main className="mx-auto w-full max-w-[1400px] flex-1 px-4 py-6 sm:px-6 lg:px-8">
          <div key={activePage} className="animate-fade-in">
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
