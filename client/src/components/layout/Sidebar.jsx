import React from 'react';
import {
  LayoutDashboard,
  Users,
  Send,
  History,
  Settings,
  LogOut,
  Mail,
  X,
  CheckCircle2,
  AlertCircle,
  Wifi,
} from 'lucide-react';
import { cn } from '../../lib/format';
import { useAuth } from '../../context/AuthContext';

export const NAV_ITEMS = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'contacts', label: 'Contacts', icon: Users },
  { id: 'create', label: 'Create Campaign', icon: Send },
  { id: 'history', label: 'Campaign History', icon: History },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export function Sidebar({ activePage, onNavigate, mobileOpen, onCloseMobile }) {
  const { user, gmail, sseConnected, logout } = useAuth();

  const content = (
    <div className="flex h-full flex-col bg-white border-r border-slate-200/80">
      {/* Brand */}
      <div className="flex h-16 items-center justify-between px-5 border-b border-slate-100">
        <button
          onClick={() => onNavigate('dashboard')}
          className="flex items-center gap-2.5 text-left"
        >
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-brand-600 to-blue-600 text-white shadow-glow">
            <Mail className="h-4.5 w-4.5" />
          </div>
          <div>
            <span className="block text-[15px] font-bold tracking-tight text-navy-900">
              Sendcraft
            </span>
            <span className="block text-[10px] font-medium uppercase tracking-widest text-slate-400">
              Bulk Mail Studio
            </span>
          </div>
        </button>
        <button
          onClick={onCloseMobile}
          className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 lg:hidden"
          aria-label="Close navigation"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Navigation */}
      <nav className="flex-1 space-y-1 px-3 py-4">
        <p className="mb-2 px-3 text-[10px] font-semibold uppercase tracking-widest text-slate-400">
          Workspace
        </p>
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activePage === item.id;
          return (
            <button
              key={item.id}
              onClick={() => {
                onNavigate(item.id);
                onCloseMobile?.();
              }}
              className={cn(
                'group flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-all duration-150',
                isActive
                  ? 'bg-gradient-to-r from-brand-50 to-blue-50/70 text-brand-700 ring-1 ring-brand-200/70'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-navy-900',
              )}
            >
              <Icon
                className={cn(
                  'h-4.5 w-4.5 transition-colors',
                  isActive ? 'text-brand-600' : 'text-slate-400 group-hover:text-slate-600',
                )}
              />
              <span className="truncate">{item.label}</span>
              {isActive && (
                <span className="ml-auto h-1.5 w-1.5 rounded-full bg-brand-600" />
              )}
            </button>
          );
        })}
      </nav>

      {/* Gmail Connection Widget */}
      <div className="px-3 pb-3">
        <button
          onClick={() => {
            onNavigate('settings');
            onCloseMobile?.();
          }}
          className={cn(
            'w-full rounded-xl border p-3 text-left transition-all hover:shadow-sm',
            gmail.connected
              ? 'border-emerald-200/80 bg-emerald-50/50 hover:bg-emerald-50'
              : gmail.configured
                ? 'border-amber-200/80 bg-amber-50/50 hover:bg-amber-50'
                : 'border-slate-200 bg-slate-50/70 hover:bg-slate-100/70',
          )}
        >
          <div className="flex items-center gap-2">
            {gmail.connected ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            ) : (
              <AlertCircle className={cn('h-4 w-4 shrink-0', gmail.configured ? 'text-amber-600' : 'text-slate-500')} />
            )}
            <span className="text-xs font-semibold text-navy-900">
              {gmail.connected
                ? 'Gmail Connected'
                : gmail.configured
                  ? 'Connect Gmail'
                  : 'OAuth Setup Needed'}
            </span>
          </div>
          <p className="mt-1 truncate text-[11px] text-slate-600">
            {gmail.connected
              ? gmail.email
              : gmail.configured
                ? 'Click to sign in with Google'
                : 'Configure credentials in Settings'}
          </p>
        </button>
      </div>

      {/* User Footer */}
      <div className="border-t border-slate-100 p-3">
        <div className="flex items-center gap-2.5 rounded-xl px-2 py-1.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-navy-900 text-xs font-semibold text-white">
            {(user?.name || user?.email || 'U').slice(0, 1).toUpperCase()}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-semibold text-navy-900">{user?.name || 'Account'}</p>
            <div className="flex items-center gap-1.5">
              <p className="truncate text-[11px] text-slate-500">{user?.email}</p>
              {sseConnected && (
                <span title="Live updates connected">
                  <Wifi className="h-3 w-3 text-emerald-500" />
                </span>
              )}
            </div>
          </div>
          <button
            onClick={logout}
            title="Sign out"
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop sidebar */}
      <aside className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 lg:flex lg:w-64 lg:flex-col">
        {content}
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-navy-950/40 backdrop-blur-[1px]" onClick={onCloseMobile} />
          <aside className="relative z-10 flex w-72 max-w-[82vw] flex-col shadow-elevated animate-slide-in">
            {content}
          </aside>
        </div>
      )}
    </>
  );
}
