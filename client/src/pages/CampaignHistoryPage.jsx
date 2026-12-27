import React, { useCallback, useEffect, useState } from 'react';
import {
  Search,
  Send,
  Pause,
  Play,
  Download,
  Trash2,
  Eye,
  History,
  FileText,
} from 'lucide-react';
import {
  Card,
  Button,
  Badge,
  ProgressBar,
  Tabs,
  EmptyState,
  Skeleton,
} from '../components/ui';
import { CampaignDetailModal } from '../components/campaigns/CampaignDetailModal';
import { api } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import {
  CAMPAIGN_STATUS_META,
  formatDateTime,
  formatNumber,
  formatPercent,
} from '../lib/format';

export function CampaignHistoryPage({ onNavigate, initialCampaignId = null, onClearInitial }) {
  const { subscribeEvents } = useAuth();
  const { toast } = useToast();

  const [campaigns, setCampaigns] = useState([]);
  const [statusFilter, setStatusFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState(initialCampaignId);

  useEffect(() => {
    if (initialCampaignId) {
      setSelectedId(initialCampaignId);
      onClearInitial?.();
    }
  }, [initialCampaignId, onClearInitial]);

  const loadCampaigns = useCallback(async () => {
    try {
      const data = await api.getCampaigns({
        status: statusFilter === 'all' ? '' : statusFilter,
        search,
      });
      setCampaigns(data.campaigns || []);
    } catch (err) {
      toast({ title: 'Could not load campaigns', description: err.message, tone: 'error' });
    } finally {
      setLoading(false);
    }
  }, [statusFilter, search, toast]);

  useEffect(() => {
    loadCampaigns();
  }, [loadCampaigns]);

  useEffect(() => {
    return subscribeEvents((eventName) => {
      if (eventName === 'campaign:updated' || eventName === 'recipient:updated') {
        loadCampaigns();
      }
    });
  }, [subscribeEvents, loadCampaigns]);

  const handlePause = async (e, id) => {
    e.stopPropagation();
    try {
      await api.pauseCampaign(id);
      toast({ title: 'Campaign paused', tone: 'info' });
      loadCampaigns();
    } catch (err) {
      toast({ title: 'Could not pause', description: err.message, tone: 'error' });
    }
  };

  const handleResume = async (e, id) => {
    e.stopPropagation();
    try {
      await api.resumeCampaign(id);
      toast({ title: 'Campaign resumed', tone: 'success' });
      loadCampaigns();
    } catch (err) {
      toast({ title: 'Could not resume', description: err.message, tone: 'error' });
    }
  };

  const handleDelete = async (e, id) => {
    e.stopPropagation();
    try {
      await api.deleteCampaign(id);
      toast({ title: 'Campaign deleted', tone: 'info' });
      loadCampaigns();
    } catch (err) {
      toast({ title: 'Delete failed', description: err.message, tone: 'error' });
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-brand-600">Archive</p>
          <h2 className="mt-1 text-2xl font-bold tracking-tight text-navy-900">Campaign History</h2>
          <p className="mt-1 text-sm text-slate-600">
            Track recipient-level delivery statuses, pause or resume active queues, and export CSV
            reports.
          </p>
        </div>
        <Button icon={Send} onClick={() => onNavigate('create')}>
          New Campaign
        </Button>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Tabs
          active={statusFilter}
          onChange={setStatusFilter}
          tabs={[
            { id: 'all', label: 'All' },
            { id: 'sending', label: 'Sending' },
            { id: 'paused', label: 'Paused' },
            { id: 'completed', label: 'Completed' },
            { id: 'draft', label: 'Drafts' },
          ]}
        />
        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search campaign or subject…"
            className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-3 text-xs text-navy-900 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20"
          />
        </div>
      </div>

      <Card className="overflow-hidden">
        {loading ? (
          <div className="space-y-3 p-5">
            {[...Array(4)].map((_, i) => (
              <Skeleton key={i} className="h-14 rounded-xl" />
            ))}
          </div>
        ) : campaigns.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={History}
              title="No campaigns found"
              description="Create your first email campaign to see real-time progress, recipient logs, and downloadable reports here."
              action={
                <Button icon={Send} onClick={() => onNavigate('create')}>
                  Create Campaign
                </Button>
              }
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-100 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-5 py-3">Campaign & Subject</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Progress</th>
                  <th className="px-3 py-3 text-right">Total</th>
                  <th className="px-3 py-3 text-right">Sent</th>
                  <th className="px-3 py-3 text-right">Failed</th>
                  <th className="px-3 py-3 text-right">Pending</th>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {campaigns.map((c) => {
                  const meta = CAMPAIGN_STATUS_META[c.status] || CAMPAIGN_STATUS_META.draft;
                  const processed =
                    Number(c.sent_count || 0) +
                    Number(c.failed_count || 0) +
                    Number(c.skipped_count || 0) +
                    Number(c.cancelled_count || 0);
                  return (
                    <tr
                      key={c.id}
                      onClick={() => setSelectedId(c.id)}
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
                      <td className="w-36 px-4 py-3.5">
                        <div className="flex items-center gap-2">
                          <ProgressBar
                            value={processed}
                            total={c.total_recipients || 1}
                            tone={c.status === 'paused' ? 'amber' : 'brand'}
                            animated={c.status === 'sending'}
                            size="sm"
                          />
                          <span className="w-9 text-right text-[11px] text-slate-600 tabular">
                            {formatPercent(processed, c.total_recipients)}
                          </span>
                        </div>
                      </td>
                      <td className="px-3 py-3.5 text-right font-medium text-navy-900 tabular">
                        {formatNumber(c.total_recipients)}
                      </td>
                      <td className="px-3 py-3.5 text-right font-semibold text-emerald-600 tabular">
                        {formatNumber(c.sent_count)}
                      </td>
                      <td className="px-3 py-3.5 text-right font-semibold text-rose-600 tabular">
                        {formatNumber(c.failed_count)}
                      </td>
                      <td className="px-3 py-3.5 text-right font-medium text-slate-600 tabular">
                        {formatNumber(c.pending_count)}
                      </td>
                      <td className="px-4 py-3.5 text-slate-500 whitespace-nowrap">
                        {formatDateTime(c.created_at)}
                      </td>
                      <td
                        className="px-5 py-3.5 text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1">
                          {['sending', 'queued'].includes(c.status) && (
                            <button
                              onClick={(e) => handlePause(e, c.id)}
                              title="Pause"
                              className="rounded-lg p-1.5 text-amber-600 hover:bg-amber-50"
                            >
                              <Pause className="h-4 w-4" />
                            </button>
                          )}
                          {c.status === 'paused' && (
                            <button
                              onClick={(e) => handleResume(e, c.id)}
                              title="Resume"
                              className="rounded-lg p-1.5 text-emerald-600 hover:bg-emerald-50"
                            >
                              <Play className="h-4 w-4" />
                            </button>
                          )}
                          <button
                            onClick={() => setSelectedId(c.id)}
                            title="Inspect recipients"
                            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-navy-900"
                          >
                            <Eye className="h-4 w-4" />
                          </button>
                          <a
                            href={api.exportCampaignUrl(c.id, 'all')}
                            download
                            title="Export full CSV"
                            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-navy-900"
                          >
                            <Download className="h-4 w-4" />
                          </a>
                          <a
                            href={api.campaignReportUrl(c.id, 'html')}
                            target="_blank"
                            rel="noreferrer"
                            title="Open campaign report"
                            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-navy-900"
                          >
                            <FileText className="h-4 w-4" />
                          </a>
                          {!['sending', 'queued'].includes(c.status) && (
                            <button
                              onClick={(e) => handleDelete(e, c.id)}
                              title="Delete campaign"
                              className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          )}
                        </div>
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
        campaignId={selectedId}
        open={Boolean(selectedId)}
        onClose={() => setSelectedId(null)}
        onUpdated={loadCampaigns}
      />
    </div>
  );
}
