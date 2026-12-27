import React, { useEffect, useState } from 'react';
import { Save, Gauge, ShieldCheck, User, Mail } from 'lucide-react';
import { Card, Button, Input, Textarea } from '../components/ui';
import { GmailSetupGuide } from '../components/gmail/GmailSetupGuide';
import { api } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

export function SettingsPage() {
  const { user } = useAuth();
  const { toast } = useToast();

  const [form, setForm] = useState({
    defaultSenderName: '',
    defaultDelayMs: 1500,
    defaultMaxPerMinute: 30,
    defaultDailyLimit: 450,
    defaultMaxRetries: 3,
    physicalAddress: '',
    unsubscribeText: 'Unsubscribe from future emails',
  });
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .getSettings()
      .then(({ settings }) => {
        if (settings) {
          setForm({
            defaultSenderName: settings.default_sender_name || user?.name || '',
            defaultDelayMs: Number(settings.default_delay_ms ?? 1500),
            defaultMaxPerMinute: Number(settings.default_max_per_minute ?? 30),
            defaultDailyLimit: Number(settings.default_daily_limit ?? 450),
            defaultMaxRetries: Number(settings.default_max_retries ?? 3),
            physicalAddress: settings.physical_address || '',
            unsubscribeText: settings.unsubscribe_text || 'Unsubscribe from future emails',
          });
        }
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [user]);

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.updateSettings(form);
      toast({
        title: 'Settings saved',
        description: 'Your default sending limits and compliance footer have been updated.',
        tone: 'success',
      });
    } catch (err) {
      toast({ title: 'Could not save settings', description: err.message, tone: 'error' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-widest text-brand-600">
          Configuration
        </p>
        <h2 className="mt-1 text-2xl font-bold tracking-tight text-navy-900">Settings</h2>
        <p className="mt-1 text-sm text-slate-600">
          Connect your Gmail account via Google OAuth 2.0 and configure queue limits and compliance
          defaults.
        </p>
      </div>

      {/* Gmail OAuth Connection or Setup Screen */}
      <section className="space-y-2.5">
        <h3 className="inline-flex items-center gap-2 text-sm font-semibold text-navy-900">
          <Mail className="h-4 w-4 text-brand-600" />
          Gmail API & Google OAuth 2.0
        </h3>
        <GmailSetupGuide />
      </section>

      <form onSubmit={handleSave} className="grid gap-6 lg:grid-cols-2">
        {/* Queue Defaults */}
        <Card className="space-y-4 p-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
              <Gauge className="h-4.5 w-4.5" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-navy-900">Sending Queue Defaults</h3>
              <p className="text-xs text-slate-500">Protect your sender reputation & Gmail quota</p>
            </div>
          </div>

          <Input
            label="Default Sender Display Name"
            placeholder="Alex from Northstar Labs"
            value={form.defaultSenderName}
            onChange={(e) => setForm((f) => ({ ...f, defaultSenderName: e.target.value }))}
          />
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Delay between emails (ms)"
              type="number"
              min={250}
              max={60000}
              step={250}
              value={form.defaultDelayMs}
              onChange={(e) => setForm((f) => ({ ...f, defaultDelayMs: Number(e.target.value) }))}
            />
            <Input
              label="Max emails / minute"
              type="number"
              min={1}
              max={120}
              value={form.defaultMaxPerMinute}
              onChange={(e) =>
                setForm((f) => ({ ...f, defaultMaxPerMinute: Number(e.target.value) }))
              }
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Daily sending cap"
              type="number"
              min={1}
              max={2000}
              value={form.defaultDailyLimit}
              onChange={(e) =>
                setForm((f) => ({ ...f, defaultDailyLimit: Number(e.target.value) }))
              }
              hint="Consumer Gmail: ~500/day · Workspace: ~2,000/day"
            />
            <Input
              label="Max retries on temp error"
              type="number"
              min={0}
              max={6}
              value={form.defaultMaxRetries}
              onChange={(e) =>
                setForm((f) => ({ ...f, defaultMaxRetries: Number(e.target.value) }))
              }
            />
          </div>
        </Card>

        {/* Compliance Footer */}
        <Card className="flex flex-col justify-between space-y-4 p-6">
          <div className="space-y-4">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
                <ShieldCheck className="h-4.5 w-4.5" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-navy-900">Compliance & Footer</h3>
                <p className="text-xs text-slate-500">
                  Automatically appended to outbound campaign emails
                </p>
              </div>
            </div>

            <Input
              label="Unsubscribe Link Label"
              value={form.unsubscribeText}
              onChange={(e) => setForm((f) => ({ ...f, unsubscribeText: e.target.value }))}
              placeholder="Unsubscribe from future emails"
            />

            <Textarea
              label="Sender Organization & Postal Address (CAN-SPAM / GDPR)"
              rows={3}
              value={form.physicalAddress}
              onChange={(e) => setForm((f) => ({ ...f, physicalAddress: e.target.value }))}
              placeholder="Northstar Labs Inc., 100 Market Street, Suite 400, San Francisco, CA 94105"
              hint="Recommended for commercial emails in many jurisdictions."
            />

            <div className="rounded-xl border border-slate-100 bg-slate-50 p-3.5 text-xs text-slate-600">
              <div className="flex items-center gap-2 font-semibold text-navy-900">
                <User className="h-3.5 w-3.5 text-slate-500" />
                Workspace Account
              </div>
              <p className="mt-1">
                Signed in as <strong>{user?.name}</strong> ({user?.email})
              </p>
            </div>
          </div>

          <div className="flex justify-end pt-2">
            <Button type="submit" icon={Save} loading={saving} disabled={loading}>
              Save Settings
            </Button>
          </div>
        </Card>
      </form>
    </div>
  );
}
