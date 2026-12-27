import React, { useCallback, useEffect, useState } from 'react';
import {
  Pause,
  Play,
  Square,
  Download,
  FileText,
  RefreshCw,
  AlertTriangle,
  Search,
  CheckCircle2,
  XCircle,
  Clock,
  Ban,
} from 'lucide-react';
import { Modal, Badge, Button, ProgressBar, Tabs } from '../ui';
import { api } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import {
  CAMPAIGN_STATUS_META,
  RECIPIENT_STATUS_META,
  formatDateTime,
  formatNumber,
  formatPercent,
} from '../../lib/format';

export function CampaignDetailModal({ campaignId, open, onClose, onUpdated }) {
  const { subscribeEvents } = useAuth();
  const { toast } = useToast();

  const [campaign, setCampaign] = useState(null);
  const [recipients, setRecipients] = useState([]);
  const [totalRecipients, setTotalRecipients] = useState(0);
  const [statusFilter, setStatusFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');

  const loadCampaign = useCallback(async () => {
    if (!campaignId) return;
    try {
      const data = await api.getCampaign(campaignId);
      setCampaign(data.campaign);
    } catch (err) {
      toast({ title: 'Could not load campaign', description: err.message, tone: 'error' });
    }
  }, [campaignId, toast]);

  const loadRecipients = useCallback(async () => {
    if (!campaignId) return;
    try {
      const data = await api.getCampaignRecipients(campaignId, {
        status: statusFilter === 'all' ? '' : statusFilter,
        search,
        page,
        limit: 50,
      });
      setRecipients(data.recipients || []);
      setTotalRecipients(data.total || 0);
    } catch {
      // Keep previous list on transient hiccup
    } finally {
      setLoading(false);
    }
  }, [campaignId, statusFilter, search, page]);

  useEffect(() => {
    if (open && campaignId) {
      setLoading(true);
      loadCampaign();
      loadRecipients();
    }
  }, [open, campaignId, loadCampaign, loadRecipients]);

  useEffect(() => {
    if (!open || !campaignId) return undefined;
    return subscribeEvents((eventName, payload) => {
      if (
        (eventName === 'campaign:updated' || eventName === 'recipient:updated') &&
        Number(payload?.campaignId) === Number(campaignId)
      ) {
        loadCampaign();
        loadRecipients();
      }
    });
  }, [open, campaignId, subscribeEvents, loadCampaign, loadRecipients]);

  const runAction = async (action, label) => {
    setBusy(action);
    try {
      if (action === 'pause') await api.pauseCampaign(campaignId);
      if (action === 'resume') await api.resumeCampaign(campaignId);
      if (action === 'cancel') await api.cancelCampaign(campaignId);
      if (action === 'retry') await api.retryFailedCampaign(campaignId);
      await loadCampaign();
      await loadRecipients();
      onUpdated?.();
      toast({ title: label, tone: 'success' });
    } catch (err) {
      toast({ title: 'Action failed', description: err.message, tone: 'error' });
    } finally {
      setBusy('');
    }
  };

  if (!open) return null;

  const statusMeta = CAMPAIGN_STATUS_META[campaign?.status] || CAMPAIGN_STATUS_META.draft;
  const processed =
    Number(campaign?.sent_count || 0) +
    Number(campaign?.failed_count || 0) +
    Number(campaign?.skipped_count || 0) +
    Number(campaign?.cancelled_count || 0);
  const total = Number(campaign?.total_recipients || 0);
  const canPause = campaign && ['sending', 'queued'].includes(campaign.status);
  const canResume = campaign && campaign.status === 'paused';
  const canCancel = campaign && ['sending', 'queued', 'paused'].includes(campaign.status);
  const canRetryFailed =
    campaign &&
    Number(campaign.failed_count || 0) > 0 &&
    ['completed', 'completed_with_errors', 'paused', 'failed'].includes(campaign.status);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={campaign?.name || 'Campaign Details'}
      subtitle={campaign ? `Subject: ${campaign.subject}` : 'Loading campaign…'}
      size="xl"
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {campaign && (
              <>
                <a href={api.exportCampaignUrl(campaignId, 'sent')} download>
                  <Button variant="secondary" size="sm" icon={Download}>
                    Sent CSV
                  </Button>
                </a>
                <a href={api.exportCampaignUrl(campaignId, 'failed')} download>
                  <Button variant="secondary" size="sm" icon={Download}>
                    Failed CSV
                  </Button>
                </a>
                <a href={api.campaignReportUrl(campaignId, 'html')} target="_blank" rel="noreferrer">
                  <Button variant="secondary" size="sm" icon={FileText}>
                    Report
                  </Button>
                </a>
              </>
            )}
          </div>
          <Button onClick={onClose} size="sm">
            Close
          </Button>
        </div>
      }
    >
      {!campaign ? (
        <div className="py-12 text-center text-sm text-slate-500">Loading campaign details…</div>
      ) : (
        <div className="space-y-5">
          {/* Status & Controls Bar */}
          <div className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-slate-50/70 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={statusMeta.tone} pulse={statusMeta.pulse}>
                  {statusMeta.label}
                </Badge>
                <span className="text-xs text-slate-500">
                  Created {formatDateTime(campaign.created_at)}
                </span>
                {campaign.completed_at && (
                  <span className="text-xs text-slate-500">
                    · Finished {formatDateTime(campaign.completed_at)}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-600">
                Delay: <span className="font-semibold tabular">{campaign.delay_ms}ms</span> · Rate:{' '}
                <span className="font-semibold tabular">{campaign.max_per_minute}/min</span> · Max
                retries: <span className="font-semibold tabular">{campaign.max_retries}</span>
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {canPause && (
                <Button
                  size="sm"
                  variant="secondary"
                  icon={Pause}
                  loading={busy === 'pause'}
                  onClick={() => runAction('pause', 'Campaign paused')}
                >
                  Pause
                </Button>
              )}
              {canResume && (
                <Button
                  size="sm"
                  variant="success"
                  icon={Play}
                  loading={busy === 'resume'}
                  onClick={() => runAction('resume', 'Campaign resumed')}
                >
                  Resume
                </Button>
              )}
              {canRetryFailed && (
                <Button
                  size="sm"
                  variant="subtle"
                  icon={RefreshCw}
                  loading={busy === 'retry'}
                  onClick={() => runAction('retry', 'Failed recipients re-queued')}
                >
                  Retry Failed
                </Button>
              )}
              {canCancel && (
                <Button
                  size="sm"
                  variant="dangerOutline"
                  icon={Square}
                  loading={busy === 'cancel'}
                  onClick={() => runAction('cancel', 'Campaign cancelled')}
                >
                  Cancel
                </Button>
              )}
            </div>
          </div>

          {campaign.pause_reason && (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-950">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <div>
                <p className="font-semibold">Queue paused</p>
                <p className="mt-0.5">{campaign.pause_reason}</p>
              </div>
            </div>
          )}

          {/* Progress & Metrics */}
          <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-navy-900">Delivery Progress</span>
              <span className="font-semibold text-brand-700 tabular">
                {formatNumber(processed)} / {formatNumber(total)} ({formatPercent(processed, total)})
              </span>
            </div>
            <ProgressBar
              value={processed}
              total={total}
              tone={campaign.status === 'paused' ? 'amber' : 'brand'}
              animated={campaign.status === 'sending'}
              size="lg"
            />
            <div className="grid grid-cols-2 gap-3 pt-1 sm:grid-cols-5">
              {[
                { label: 'Total', value: campaign.total_recipients, color: 'text-navy-900' },
                { label: 'Sent', value: campaign.sent_count, color: 'text-emerald-600', icon: CheckCircle2 },
                { label: 'Failed', value: campaign.failed_count, color: 'text-rose-600', icon: XCircle },
                { label: 'Pending', value: campaign.pending_count, color: 'text-brand-600', icon: Clock },
                { label: 'Suppressed', value: campaign.skipped_count, color: 'text-amber-600', icon: Ban },
              ].map((stat) => (
                <div key={stat.label} className="rounded-xl bg-slate-50 px-3 py-2.5 text-center">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                    {stat.label}
                  </p>
                  <p className={`mt-1 text-xl font-bold tabular ${stat.color}`}>
                    {formatNumber(stat.value)}
                  </p>
                </div>
              ))}
            </div>
          </div>

          {/* Recipient Filter + Table */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <Tabs
              active={statusFilter}
              onChange={(id) => {
                setStatusFilter(id);
                setPage(1);
              }}
              tabs={[
                { id: 'all', label: 'All' },
                { id: 'sent', label: 'Sent' },
                { id: 'pending', label: 'Pending' },
                { id: 'failed', label: 'Failed' },
                { id: 'skipped', label: 'Suppressed' },
              ]}
            />
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Search recipient…"
                className="w-full rounded-xl border border-slate-200 bg-white py-1.5 pl-9 pr-3 text-xs text-navy-900 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20"
              />
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="max-h-80 overflow-auto">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-2.5">Recipient</th>
                    <th className="px-3 py-2.5">Status</th>
                    <th className="px-3 py-2.5">Attempts</th>
                    <th className="px-3 py-2.5">Sent At</th>
                    <th className="px-4 py-2.5">Details / Error</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loading ? (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-slate-500">
                        Loading recipients…
                      </td>
                    </tr>
                  ) : recipients.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-slate-500">
                        No recipients match this filter.
                      </td>
                    </tr>
                  ) : (
                    recipients.map((r) => {
                      const meta = RECIPIENT_STATUS_META[r.status] || RECIPIENT_STATUS_META.pending;
                      return (
                        <tr key={r.id} className="hover:bg-slate-50/70">
                          <td className="px-4 py-2.5">
                            <p className="font-mono text-[11px] font-medium text-navy-900">
                              {r.email}
                            </p>
                            {(r.name || r.company) && (
                              <p className="text-[11px] text-slate-500">
                                {[r.name, r.company].filter(Boolean).join(' · ')}
                              </p>
                            )}
                          </td>
                          <td className="px-3 py-2.5">
                            <Badge tone={meta.tone} pulse={meta.pulse}>
                              {meta.label}
                            </Badge>
                          </td>
                          <td className="px-3 py-2.5 tabular text-slate-600">{r.attempts || 0}</td>
                          <td className="px-3 py-2.5 text-slate-500 whitespace-nowrap">
                            {r.sent_at ? formatDateTime(r.sent_at) : '—'}
                          </td>
                          <td className="max-w-xs truncate px-4 py-2.5 text-[11px] text-slate-600">
                            {r.last_error ? (
                              <span className="text-rose-600" title={r.last_error}>
                                {r.last_error}
                              </span>
                            ) : r.gmail_message_id ? (
                              <span className="font-mono text-emerald-700">
                                id: {r.gmail_message_id.slice(0, 14)}
                              </span>
                            ) : (
                              '—'
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
            {totalRecipients > 50 && (
              <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50 px-4 py-2 text-xs text-slate-600">
                <span>
                  Page {page} · {formatNumber(totalRecipients)} total
                </span>
                <div className="flex gap-2">
                  <Button
                    size="xs"
                    variant="secondary"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => p - 1)}
                  >
                    Prev
                  </Button>
                  <Button
                    size="xs"
                    variant="secondary"
                    disabled={page * 50 >= totalRecipients}
                    onClick={() => setPage((p) => p + 1)}
                  >
                    Next
                  </Button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}
