import React, { useCallback, useEffect, useState } from 'react';
import {
  Send,
  Eye,
  Save,
  Users,
  ShieldCheck,
  Gauge,
  AlertTriangle,
  UploadCloud,
  CheckCircle2,
  Mail,
} from 'lucide-react';
import { Card, Button, Input, Badge, Alert } from '../components/ui';
import { RichTextEditor } from '../components/editor/RichTextEditor';
import { EmailPreviewModal } from '../components/editor/EmailPreviewModal';
import { CsvUploadModal } from '../components/contacts/CsvUploadModal';
import { api } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { formatNumber, SENDING_PRESETS, estimateCampaignMinutes } from '../lib/format';

const DEFAULT_BODY = `<p>Hi {{name|there}},</p>
<p>Thanks for opting in to updates from our team. I wanted to share a quick note tailored for {{company|your team}}.</p>
<ul>
  <li>Highlight your first key update or announcement</li>
  <li>Share a helpful resource or guide</li>
</ul>
<p>If you have any questions, simply reply directly to this email.</p>
<p>Best regards,<br/>The Sendcraft Team</p>`;

export function CreateCampaignPage({ preselectedIds = [], onClearPreselected, onCampaignLaunched }) {
  const { user, gmail } = useAuth();
  const { toast } = useToast();

  const [name, setName] = useState('');
  const [senderName, setSenderName] = useState(user?.name || '');
  const [subject, setSubject] = useState('');
  const [htmlBody, setHtmlBody] = useState(DEFAULT_BODY);
  const [delayMs, setDelayMs] = useState(15000);
  const [maxPerMinute, setMaxPerMinute] = useState(4);
  const [maxRetries, setMaxRetries] = useState(3);
  const [optInConfirmed, setOptInConfirmed] = useState(false);

  const [settings, setSettings] = useState({});
  const [batches, setBatches] = useState([]);
  const [contacts, setContacts] = useState([]);
  const [totalActiveContacts, setTotalActiveContacts] = useState(0);
  const [selectionMode, setSelectionMode] = useState(preselectedIds.length > 0 ? 'custom' : 'all');
  const [selectedBatchId, setSelectedBatchId] = useState('');
  const [customIds, setCustomIds] = useState(new Set(preselectedIds));
  const [extraVars, setExtraVars] = useState([]);

  const [previewOpen, setPreviewOpen] = useState(false);
  const [csvOpen, setCsvOpen] = useState(false);
  const [sendingTest, setSendingTest] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [launching, setLaunching] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const [sRes, bRes, cRes] = await Promise.all([
        api.getSettings(),
        api.getContactBatches(),
        api.getContacts({ excludeSuppressed: true, limit: 100 }),
      ]);
      const s = sRes.settings || {};
      setSettings(s);
      if (s.default_sender_name) setSenderName(s.default_sender_name);
      if (s.default_delay_ms) setDelayMs(Number(s.default_delay_ms));
      if (s.default_max_per_minute) setMaxPerMinute(Number(s.default_max_per_minute));
      if (s.default_max_retries !== undefined) setMaxRetries(Number(s.default_max_retries));

      setBatches(bRes.batches || []);
      const activeList = cRes.contacts || [];
      setContacts(activeList);
      setTotalActiveContacts(cRes.total || 0);

      // Extract custom variable names from imported contacts
      const varSet = new Set();
      activeList.slice(0, 20).forEach((c) => {
        if (c.custom_fields && typeof c.custom_fields === 'object') {
          Object.keys(c.custom_fields).forEach((k) => varSet.add(k));
        }
      });
      setExtraVars(Array.from(varSet));
    } catch {
      // handled cleanly by empty states
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    if (preselectedIds.length > 0) {
      setSelectionMode('custom');
      setCustomIds(new Set(preselectedIds));
    }
  }, [preselectedIds]);

  const computeRecipientCount = () => {
    if (selectionMode === 'all') return totalActiveContacts;
    if (selectionMode === 'batch') {
      const batch = batches.find((b) => String(b.id) === String(selectedBatchId));
      return Number(batch?.active_count ?? batch?.contact_count ?? 0);
    }
    return customIds.size;
  };

  const recipientCount = computeRecipientCount();

  const buildPayload = () => ({
    name: name.trim() || subject.trim() || 'Untitled Campaign',
    senderName: senderName.trim(),
    subject: subject.trim(),
    htmlBody,
    delayMs: Number(delayMs),
    maxPerMinute: Number(maxPerMinute),
    maxRetries: Number(maxRetries),
    selectionMode,
    batchId: selectionMode === 'batch' ? Number(selectedBatchId) : null,
    contactIds: selectionMode === 'custom' ? Array.from(customIds) : [],
    optInConfirmed,
  });

  const handleSaveDraft = async () => {
    if (!subject.trim()) {
      toast({ title: 'Subject is required', tone: 'warning' });
      return;
    }
    setSavingDraft(true);
    try {
      const { campaign } = await api.createCampaign(buildPayload());
      toast({
        title: 'Draft saved',
        description: `"${campaign.name}" saved to Campaign History.`,
        tone: 'success',
      });
      onClearPreselected?.();
      onCampaignLaunched?.(campaign.id);
    } catch (err) {
      toast({ title: 'Could not save draft', description: err.message, tone: 'error' });
    } finally {
      setSavingDraft(false);
    }
  };

  const handleSendTest = async (toEmail, sampleContact) => {
    if (!gmail.connected) {
      toast({
        title: 'Gmail not connected',
        description: 'Connect your Gmail account in Settings to send a test email.',
        tone: 'warning',
      });
      return;
    }
    if (!subject.trim()) {
      toast({ title: 'Enter an email subject first', tone: 'warning' });
      return;
    }
    setSendingTest(true);
    try {
      const target = toEmail || gmail.email;
      await api.sendTestEmail({
        to: target,
        senderName: senderName.trim(),
        subject: subject.trim(),
        htmlBody,
        sampleContact: sampleContact || contacts[0] || {},
      });
      toast({
        title: 'Test email sent',
        description: `Delivered via Gmail API to ${target}.`,
        tone: 'success',
      });
    } catch (err) {
      toast({ title: 'Test send failed', description: err.message, tone: 'error' });
    } finally {
      setSendingTest(false);
    }
  };

  const handleLaunch = async () => {
    if (!gmail.connected) {
      toast({
        title: 'Connect Gmail first',
        description: 'Configure Google OAuth 2.0 and connect your Gmail account in Settings before launching.',
        tone: 'warning',
      });
      return;
    }
    if (!subject.trim()) {
      toast({ title: 'Subject line required', tone: 'warning' });
      return;
    }
    if (recipientCount === 0) {
      toast({ title: 'Select at least one recipient', tone: 'warning' });
      return;
    }
    if (selectionMode === 'batch' && !selectedBatchId) {
      toast({ title: 'Choose a contact list batch', tone: 'warning' });
      return;
    }
    if (!optInConfirmed) {
      toast({
        title: 'Opt-in confirmation required',
        description: 'Please confirm that all recipients have explicitly opted in or have a valid lawful basis.',
        tone: 'warning',
      });
      return;
    }

    setLaunching(true);
    try {
      const { campaign } = await api.createCampaign(buildPayload());
      await api.launchCampaign(campaign.id, {
        optInConfirmed: true,
        selectionMode,
        batchId: selectionMode === 'batch' ? Number(selectedBatchId) : null,
        contactIds: selectionMode === 'custom' ? Array.from(customIds) : [],
      });
      toast({
        title: 'Campaign launched',
        description: `Queued for individual delivery via Gmail API.`,
        tone: 'success',
      });
      onClearPreselected?.();
      onCampaignLaunched?.(campaign.id);
    } catch (err) {
      toast({ title: 'Launch failed', description: err.message, tone: 'error' });
    } finally {
      setLaunching(false);
    }
  };

  const toggleCustomId = (id) => {
    setCustomIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const estimatedMinutes = estimateCampaignMinutes({
    recipientCount,
    delayMs,
    maxPerMinute,
  });
  const isFastForPersonalGmail = Number(delayMs) < 10000 || Number(maxPerMinute) > 6;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-brand-600">Composer</p>
          <h2 className="mt-1 text-2xl font-bold tracking-tight text-navy-900">
            Create Email Campaign
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Every email is personalized and sent individually via Gmail API with automatic
            unsubscribe headers.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" size="sm" icon={Eye} onClick={() => setPreviewOpen(true)}>
            Preview
          </Button>
          <Button
            variant="secondary"
            size="sm"
            icon={Mail}
            loading={sendingTest}
            disabled={!gmail.connected}
            onClick={() => handleSendTest(gmail.email)}
          >
            Send Test to Self
          </Button>
          <Button
            variant="secondary"
            size="sm"
            icon={Save}
            loading={savingDraft}
            onClick={handleSaveDraft}
          >
            Save Draft
          </Button>
        </div>
      </div>

      {!gmail.connected && (
        <Alert
          tone={gmail.configured ? 'info' : 'amber'}
          title={
            gmail.configured
              ? 'Gmail account not connected yet'
              : 'Gmail OAuth credentials not configured'
          }
        >
          You can compose, preview, and save drafts right now. Sending test emails and launching
          live campaigns requires a connected Gmail account in <strong>Settings</strong>.
        </Alert>
      )}

      <div className="grid gap-6 xl:grid-cols-3">
        {/* Left 2 Columns: Campaign Details & Rich Text Composer */}
        <div className="space-y-5 xl:col-span-2">
          <Card className="space-y-4 p-5">
            <h3 className="text-sm font-semibold text-navy-900">1. Campaign Details</h3>
            <div className="grid gap-4 sm:grid-cols-2">
              <Input
                label="Campaign Name"
                placeholder="e.g. April Product Release"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
              <Input
                label="Sender Display Name"
                placeholder="e.g. Alex from Northstar"
                value={senderName}
                onChange={(e) => setSenderName(e.target.value)}
                hint={
                  gmail.connected
                    ? `Sent from: ${senderName || gmail.name || 'You'} <${gmail.email}>`
                    : 'Shown beside your connected Gmail address'
                }
              />
            </div>
            <Input
              label="Email Subject Line"
              required
              placeholder="Quick update for {{company|your team}}, {{name|friend}}"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              hint="Supports personalization variables like {{name}}, {{email}}, and {{company}}."
            />
          </Card>

          <Card className="space-y-3 p-5">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-navy-900">2. Message Body</h3>
              <button
                type="button"
                onClick={() => setPreviewOpen(true)}
                className="text-xs font-semibold text-brand-600 hover:text-brand-700"
              >
                Open live preview →
              </button>
            </div>
            <RichTextEditor value={htmlBody} onChange={setHtmlBody} extraVariables={extraVars} />
            <p className="text-[11px] text-slate-500">
              A plain-text fallback and a unique one-click unsubscribe link (plus{' '}
              <code className="rounded bg-slate-100 px-1 font-mono">List-Unsubscribe</code> header)
              are automatically included on every sent message.
            </p>
          </Card>
        </div>

        {/* Right Column: Audience, Queue Settings, Compliance & Launch */}
        <div className="space-y-5">
          {/* Recipients Selection */}
          <Card className="space-y-4 p-5">
            <div className="flex items-center justify-between">
              <h3 className="inline-flex items-center gap-2 text-sm font-semibold text-navy-900">
                <Users className="h-4 w-4 text-brand-600" />
                3. Recipients
              </h3>
              <button
                type="button"
                onClick={() => setCsvOpen(true)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-brand-600 hover:text-brand-700"
              >
                <UploadCloud className="h-3.5 w-3.5" />
                Import CSV
              </button>
            </div>

            <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-slate-100 p-1 text-[11px] font-semibold">
              {[
                { id: 'all', label: 'All Valid' },
                { id: 'batch', label: 'List Batch' },
                { id: 'custom', label: 'Selected' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setSelectionMode(opt.id)}
                  className={`rounded-lg py-1.5 transition ${
                    selectionMode === opt.id ? 'bg-white text-navy-900 shadow-sm' : 'text-slate-600'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {selectionMode === 'all' && (
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs text-slate-600">
                Sending to all{' '}
                <strong className="text-navy-900 tabular">{formatNumber(totalActiveContacts)}</strong>{' '}
                valid, non-suppressed contacts.
              </div>
            )}

            {selectionMode === 'batch' && (
              <select
                value={selectedBatchId}
                onChange={(e) => setSelectedBatchId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-medium text-navy-900 focus:border-brand-500 focus:outline-none"
              >
                <option value="">Choose an uploaded CSV list…</option>
                {batches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({formatNumber(b.active_count ?? b.contact_count)} active)
                  </option>
                ))}
              </select>
            )}

            {selectionMode === 'custom' && (
              <div className="max-h-48 overflow-y-auto rounded-xl border border-slate-200 divide-y divide-slate-100">
                {contacts.length === 0 ? (
                  <p className="p-3 text-center text-xs text-slate-500">No contacts uploaded yet.</p>
                ) : (
                  contacts.map((c) => (
                    <label
                      key={c.id}
                      className="flex cursor-pointer items-center gap-2.5 px-3 py-2 text-xs hover:bg-slate-50"
                    >
                      <input
                        type="checkbox"
                        checked={customIds.has(c.id)}
                        onChange={() => toggleCustomId(c.id)}
                        className="h-3.5 w-3.5 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                      />
                      <span className="min-w-0 flex-1 truncate">
                        <span className="font-medium text-navy-900">{c.name || c.email}</span>
                        {c.name && <span className="ml-1 text-slate-400">({c.email})</span>}
                      </span>
                    </label>
                  ))
                )}
              </div>
            )}

            <div className="flex items-center justify-between rounded-xl bg-brand-50/70 px-3.5 py-2.5 text-xs">
              <span className="font-medium text-brand-900">Selected recipients</span>
              <Badge tone="indigo">{formatNumber(recipientCount)}</Badge>
            </div>
          </Card>

          {/* Sending Queue Settings */}
          <Card className="space-y-4 p-5">
            <h3 className="inline-flex items-center gap-2 text-sm font-semibold text-navy-900">
              <Gauge className="h-4 w-4 text-brand-600" />
              4. Queue & Rate Limits
            </h3>

            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold text-slate-600">Speed Preset</p>
              <div className="grid grid-cols-3 gap-1.5">
                {SENDING_PRESETS.map((preset) => {
                  const active =
                    Number(delayMs) === preset.delayMs && Number(maxPerMinute) === preset.maxPerMinute;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => {
                        setDelayMs(preset.delayMs);
                        setMaxPerMinute(preset.maxPerMinute);
                      }}
                      className={`rounded-xl border px-2 py-2 text-left transition ${
                        active
                          ? 'border-brand-300 bg-brand-50 text-brand-800 ring-1 ring-brand-200'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <span className="block text-[11px] font-semibold">{preset.label}</span>
                      <span className="block text-[10px] text-slate-500">{preset.hint}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <Input
                label="Delay (ms)"
                type="number"
                min={250}
                max={120000}
                step={500}
                value={delayMs}
                onChange={(e) => setDelayMs(e.target.value)}
              />
              <Input
                label="Max / minute"
                type="number"
                min={1}
                max={120}
                value={maxPerMinute}
                onChange={(e) => setMaxPerMinute(e.target.value)}
              />
            </div>

            <Input
              label="Max retry attempts (temporary errors)"
              type="number"
              min={0}
              max={6}
              value={maxRetries}
              onChange={(e) => setMaxRetries(e.target.value)}
            />

            {isFastForPersonalGmail && (
              <div className="flex items-start gap-2 rounded-xl border border-amber-200/80 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
                <span>
                  Fast pace for personal <strong>@gmail.com</strong> accounts — Gmail may bounce
                  emails with <em>"reached a limit for sending mail"</em>. Use{' '}
                  <strong>Safe Gmail</strong> or <strong>Ultra-Safe</strong> preset for better
                  delivery.
                </span>
              </div>
            )}

            <p className="text-[11px] leading-relaxed text-slate-500">
              Emails are spaced evenly with human-like jitter (+0–25%) plus a ~2 min cooldown every
              20 emails. Estimated duration:{' '}
              <strong className="text-navy-900">~{recipientCount > 0 ? estimatedMinutes : 0} min</strong>.
              Automatically pauses if Gmail returns a quota or rate-limit error.
            </p>
          </Card>

          {/* Compliance & Launch */}
          <Card className="space-y-4 border-brand-200/80 bg-gradient-to-b from-white to-brand-50/30 p-5">
            <h3 className="inline-flex items-center gap-2 text-sm font-semibold text-navy-900">
              <ShieldCheck className="h-4 w-4 text-emerald-600" />
              5. Compliance & Send
            </h3>

            <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 bg-white p-3 text-xs leading-relaxed text-slate-700">
              <input
                type="checkbox"
                checked={optInConfirmed}
                onChange={(e) => setOptInConfirmed(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
              />
              <span>
                I confirm that all selected recipients have <strong>explicitly opted in</strong> or
                have a valid lawful basis to receive this message, and this campaign complies with
                Gmail API policies.
              </span>
            </label>

            {!gmail.connected && (
              <div className="flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2 text-[11px] text-amber-900 border border-amber-200/80">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
                <span>Connect Gmail in Settings to enable live sending.</span>
              </div>
            )}

            <Button
              size="lg"
              className="w-full"
              icon={Send}
              loading={launching}
              disabled={!gmail.connected || !optInConfirmed || recipientCount === 0}
              onClick={handleLaunch}
            >
              Send Campaign ({formatNumber(recipientCount)})
            </Button>

            <div className="flex items-center justify-center gap-1.5 text-[11px] text-slate-500">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
              Individual To: headers · Zero CC exposure
            </div>
          </Card>
        </div>
      </div>

      <EmailPreviewModal
        open={previewOpen}
        onClose={() => setPreviewOpen(false)}
        subject={subject}
        htmlBody={htmlBody}
        senderName={senderName}
        senderEmail={gmail.email || user?.email}
        sampleContacts={contacts}
        physicalAddress={settings.physical_address}
        unsubscribeText={settings.unsubscribe_text || 'Unsubscribe from future emails'}
        gmailConnected={gmail.connected}
        onSendTest={handleSendTest}
      />

      <CsvUploadModal
        open={csvOpen}
        onClose={() => setCsvOpen(false)}
        onImported={() => loadData()}
      />
    </div>
  );
}
