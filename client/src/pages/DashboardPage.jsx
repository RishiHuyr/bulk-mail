import React, { useCallback, useEffect, useState } from 'react';
import {
  Users,
  CheckCircle2,
  XCircle,
  Clock,
  ArrowRight,
  UploadCloud,
  Send,
  ShieldCheck,
  Sparkles,
  Activity,
} from 'lucide-react';
import {
  Card,
  StatCard,
  Button,
  Badge,
  ProgressBar,
  EmptyState,
  Skeleton,
  Alert,
} from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import {
  CAMPAIGN_STATUS_META,
  formatDateTime,
  formatNumber,
  formatPercent,
} from '../lib/format';
import { CampaignDetailModal } from '../components/campaigns/CampaignDetailModal';

export function DashboardPage({ onNavigate }) {
  const { gmail, subscribeEvents } = useAuth();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [selectedCampaignId, setSelectedCampaignId] = useState(null);

  const loadDashboard = useCallback(async () => {
    try {
      const res = await api.getDashboard();
      setData(res);
    } catch {
      // handled gracefully with empty fallback
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  useEffect(() => {
    return subscribeEvents((eventName) => {
      if (
        ['dashboard:updated', 'campaign:updated', 'recipient:updated', 'contacts:updated'].includes(
          eventName,
        )
      ) {
        loadDashboard();
      }
    });
  }, [subscribeEvents, loadDashboard]);

  const metrics = data?.metrics || {
    totalContacts: 0,
    totalSent: 0,
    totalFailed: 0,
    totalPending: 0,
    totalSuppressed: 0,
    sentToday: 0,
    dailyLimit: 100,
  };
  const recentCampaigns = data?.recentCampaigns || [];
  const activeCampaigns = recentCampaigns.filter((c) => ['sending', 'queued', 'paused'].includes(c.status));
  const dailySeries = data?.dailySeries || [];
  const maxDay = Math.max(1, ...dailySeries.map((d) => d.sent + d.failed));

  const workflowSteps = [
    {
      label: 'Connect Gmail OAuth',
      done: Boolean(gmail.connected),
      action: () => onNavigate('settings'),
      cta: gmail.configured ? 'Connect' : 'Setup',
    },
    {
      label: 'Upload CSV contacts',
      done: metrics.totalContacts > 0,
      action: () => onNavigate('contacts'),
      cta: 'Import CSV',
    },
    {
      label: 'Compose & test email',
      done: recentCampaigns.length > 0,
      action: () => onNavigate('create'),
      cta: 'Compose',
    },
    {
      label: 'Monitor live delivery',
      done: metrics.totalSent > 0,
      action: () => onNavigate('history'),
      cta: 'View History',
    },
  ];
  const completedSteps = workflowSteps.filter((s) => s.done).length;

  return (
    <div className="space-y-6">
      {/* OAuth Setup / Connection Banner */}
      {!gmail.connected && (
        <Alert
          tone={gmail.configured ? 'info' : 'amber'}
          title={
            gmail.configured
              ? 'Connect your Gmail account to start sending campaigns'
              : 'Google OAuth 2.0 credentials required to send real emails'
          }
          action={
            <Button
              size="sm"
              variant={gmail.configured ? 'primary' : 'secondary'}
              iconRight={ArrowRight}
              onClick={() => onNavigate('settings')}
            >
              {gmail.configured ? 'Connect Gmail' : 'Open Setup Guide'}
            </Button>
          }
        >
          {gmail.configured
            ? 'You can import contacts and compose emails right now. Connect Google OAuth 2.0 to send through your Gmail account.'
            : 'Sendcraft never fakes sending success. Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to .env — full instructions are ready in Settings.'}
        </Alert>
      )}

      {/* Hero Welcome + Quick Actions */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-brand-600">
            Overview
          </p>
          <h2 className="mt-1 text-2xl font-bold tracking-tight text-navy-900 sm:text-3xl">
            Campaign Performance
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Real-time contact totals, queue health, and delivery activity across your workspace.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <Button variant="secondary" icon={UploadCloud} onClick={() => onNavigate('contacts')}>
            Upload CSV
          </Button>
          <Button icon={Send} onClick={() => onNavigate('create')}>
            Create Campaign
          </Button>
        </div>
      </div>

      {/* KPI Metric Cards */}
      {loading ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[...Array(4)].map((_, i) => (
            <Skeleton key={i} className="h-32 rounded-2xl" />
          ))}
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard
            label="Total Contacts"
            value={formatNumber(metrics.totalContacts)}
            hint={`${formatNumber(metrics.totalSuppressed)} suppressed`}
            icon={Users}
            tone="indigo"
          />
          <StatCard
            label="Emails Sent"
            value={formatNumber(metrics.totalSent)}
            hint={`${formatPercent(metrics.totalSent, metrics.totalSent + metrics.totalFailed)} delivery rate`}
            icon={CheckCircle2}
            tone="emerald"
          />
          <StatCard
            label="Failed Emails"
            value={formatNumber(metrics.totalFailed)}
            hint="Retry or export failed CSV"
            icon={XCircle}
            tone="rose"
          />
          <StatCard
            label="Pending in Queue"
            value={formatNumber(metrics.totalPending)}
            hint={`Today: ${formatNumber(metrics.sentToday)} / ${formatNumber(metrics.dailyLimit)} daily cap`}
            icon={Clock}
            tone="amber"
          />
        </div>
      )}

      {/* Active Queue Live Monitor */}
      {activeCampaigns.length > 0 && (
        <Card className="overflow-hidden border-brand-200/80 bg-gradient-to-r from-brand-50/70 via-white to-blue-50/50 p-5">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Activity className="h-4.5 w-4.5 text-brand-600" />
              <h3 className="text-sm font-semibold text-navy-900">Active Sending Queue</h3>
            </div>
            <Badge tone="indigo" pulse>
              Live
            </Badge>
          </div>
          <div className="space-y-3">
            {activeCampaigns.map((c) => {
              const processed =
                Number(c.sent_count || 0) +
                Number(c.failed_count || 0) +
                Number(c.skipped_count || 0) +
                Number(c.cancelled_count || 0);
              const meta = CAMPAIGN_STATUS_META[c.status] || CAMPAIGN_STATUS_META.queued;
              return (
                <button
                  key={c.id}
                  onClick={() => setSelectedCampaignId(c.id)}
                  className="block w-full rounded-xl border border-slate-200/80 bg-white p-3.5 text-left transition hover:border-brand-300 hover:shadow-sm"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="truncate text-sm font-semibold text-navy-900">{c.name}</span>
                      <Badge tone={meta.tone} pulse={meta.pulse}>
                        {meta.label}
                      </Badge>
                    </div>
                    <span className="text-xs font-semibold text-slate-600 tabular">
                      {formatNumber(c.sent_count)} sent · {formatNumber(c.failed_count)} failed ·{' '}
                      {formatNumber(c.pending_count)} pending
                    </span>
                  </div>
                  <div className="mt-2.5">
                    <ProgressBar
                      value={processed}
                      total={c.total_recipients || 1}
                      tone={c.status === 'paused' ? 'amber' : 'brand'}
                      animated={c.status === 'sending'}
                      size="sm"
                    />
                  </div>
                  {c.pause_reason && (
                    <p className="mt-1.5 text-[11px] font-medium text-amber-700">
                      {c.pause_reason}
                    </p>
                  )}
                </button>
              );
            })}
          </div>
        </Card>
      )}

      {/* Charts + Workflow Checklist Row */}
      <div className="grid gap-6 lg:grid-cols-3">
        {/* 7-day Sending Activity Chart */}
        <Card className="p-5 lg:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-navy-900">Sending Activity (Last 7 Days)</h3>
              <p className="text-xs text-slate-500">
                Daily outbound volume processed through Gmail API
              </p>
            </div>
            <div className="flex items-center gap-3 text-[11px] text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-brand-600" /> Sent
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-rose-400" /> Failed
              </span>
            </div>
          </div>

          <div className="flex h-48 items-end justify-between gap-2 pt-4">
            {dailySeries.length === 0 ? (
              <div className="flex h-full w-full items-center justify-center rounded-xl border border-dashed border-slate-200 text-xs text-slate-400">
                No sending activity recorded yet.
              </div>
            ) : (
              dailySeries.map((day) => {
                const sentHeight = Math.round((day.sent / maxDay) * 100);
                const failedHeight = Math.round((day.failed / maxDay) * 100);
                return (
                  <div key={day.date} className="flex flex-1 flex-col items-center gap-2">
                    <div
                      className="flex h-36 w-full max-w-[44px] flex-col justify-end gap-0.5 rounded-lg bg-slate-50 p-1"
                      title={`${day.label}: ${day.sent} sent, ${day.failed} failed`}
                    >
                      {day.failed > 0 && (
                        <div
                          className="w-full rounded-sm bg-rose-400 transition-all duration-500"
                          style={{ height: `${Math.max(4, failedHeight)}%` }}
                        />
                      )}
                      {day.sent > 0 && (
                        <div
                          className="w-full rounded-sm bg-gradient-to-t from-brand-600 to-blue-500 transition-all duration-500"
                          style={{ height: `${Math.max(6, sentHeight)}%` }}
                        />
                      )}
                    </div>
                    <span className="text-[10px] font-medium text-slate-500 tabular">{day.label}</span>
                  </div>
                );
              })
            )}
          </div>
        </Card>

        {/* Guided Setup Progress */}
        <Card className="p-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-brand-600" />
              <h3 className="text-sm font-semibold text-navy-900">Quick Start</h3>
            </div>
            <span className="text-xs font-semibold text-brand-700 tabular">
              {completedSteps}/4
            </span>
          </div>
          <div className="mt-2.5">
            <ProgressBar value={completedSteps} total={4} size="sm" />
          </div>

          <div className="mt-4 space-y-2.5">
            {workflowSteps.map((step, i) => (
              <div
                key={step.label}
                className="flex items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50/60 px-3 py-2.5"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold ${
                      step.done
                        ? 'bg-emerald-100 text-emerald-700'
                        : 'bg-white text-slate-500 ring-1 ring-slate-200'
                    }`}
                  >
                    {step.done ? <CheckCircle2 className="h-3.5 w-3.5" /> : i + 1}
                  </span>
                  <span
                    className={`truncate text-xs font-medium ${
                      step.done ? 'text-slate-500 line-through' : 'text-navy-900'
                    }`}
                  >
                    {step.label}
                  </span>
                </div>
                {!step.done && (
                  <button
                    onClick={step.action}
                    className="shrink-0 text-[11px] font-semibold text-brand-600 hover:text-brand-700"
                  >
                    {step.cta}
                  </button>
                )}
              </div>
            ))}
          </div>

          <div className="mt-4 flex items-center gap-2 rounded-xl bg-brand-50/70 px-3 py-2.5 text-[11px] text-brand-900">
            <ShieldCheck className="h-4 w-4 shrink-0 text-brand-600" />
            <span>
              Daily quota usage:{' '}
              <strong className="tabular">
                {formatNumber(metrics.sentToday)} / {formatNumber(metrics.dailyLimit)}
              </strong>
            </span>
          </div>
        </Card>
      </div>

      {/* Recent Campaigns Table */}
      <Card className="overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <div>
            <h3 className="text-sm font-semibold text-navy-900">Recent Campaigns</h3>
            <p className="text-xs text-slate-500">Click any campaign to inspect live status or export CSVs.</p>
          </div>
          <Button
            variant="ghost"
            size="sm"
            iconRight={ArrowRight}
            onClick={() => onNavigate('history')}
          >
            View all
          </Button>
        </div>

        {recentCampaigns.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={Send}
              title="No campaigns yet"
              description="Upload your first opted-in CSV contact list, craft a personalized email, preview it, and launch your first campaign."
              action={
                <Button icon={Send} onClick={() => onNavigate('create')}>
                  Create First Campaign
                </Button>
              }
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-100 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-5 py-3">Campaign</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Progress</th>
                  <th className="px-4 py-3 text-right">Sent</th>
                  <th className="px-4 py-3 text-right">Failed</th>
                  <th className="px-4 py-3 text-right">Pending</th>
                  <th className="px-5 py-3 text-right">Created</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {recentCampaigns.map((c) => {
                  const meta = CAMPAIGN_STATUS_META[c.status] || CAMPAIGN_STATUS_META.draft;
                  const processed =
                    Number(c.sent_count || 0) +
                    Number(c.failed_count || 0) +
                    Number(c.skipped_count || 0) +
                    Number(c.cancelled_count || 0);
                  return (
                    <tr
                      key={c.id}
                      onClick={() => setSelectedCampaignId(c.id)}
                      className="cursor-pointer transition hover:bg-slate-50"
                    >
                      <td className="px-5 py-3.5">
                        <p className="font-semibold text-navy-900">{c.name}</p>
                        <p className="max-w-xs truncate text-[11px] text-slate-500">{c.subject}</p>
                      </td>
                      <td className="px-4 py-3.5">
                        <Badge tone={meta.tone} pulse={meta.pulse}>
                          {meta.label}
                        </Badge>
                      </td>
                      <td className="w-40 px-4 py-3.5">
                        <div className="flex items-center gap-2">
                          <ProgressBar
                            value={processed}
                            total={c.total_recipients || 1}
                            tone={c.status === 'paused' ? 'amber' : 'brand'}
                            size="sm"
                          />
                          <span className="w-9 text-right text-[11px] font-medium text-slate-600 tabular">
                            {formatPercent(processed, c.total_recipients)}
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-right font-semibold text-emerald-600 tabular">
                        {formatNumber(c.sent_count)}
                      </td>
                      <td className="px-4 py-3.5 text-right font-semibold text-rose-600 tabular">
                        {formatNumber(c.failed_count)}
                      </td>
                      <td className="px-4 py-3.5 text-right font-medium text-slate-600 tabular">
                        {formatNumber(c.pending_count)}
                      </td>
                      <td className="px-5 py-3.5 text-right text-slate-500 whitespace-nowrap">
                        {formatDateTime(c.created_at)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <CampaignDetailModal
        campaignId={selectedCampaignId}
        open={Boolean(selectedCampaignId)}
        onClose={() => setSelectedCampaignId(null)}
        onUpdated={loadDashboard}
      />
    </div>
  );
}
