import React, { useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Check,
  ExternalLink,
  ShieldCheck,
  KeyRound,
  AlertTriangle,
  Unplug,
  RefreshCw,
} from 'lucide-react';
import { Card, Button, Badge, Alert } from '../ui';
import { api } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { formatDateTime } from '../../lib/format';

function CopyField({ label, value }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    await navigator.clipboard.writeText(value);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
            {label}
          </p>
          <code className="mt-0.5 block truncate font-mono text-xs text-navy-900">{value}</code>
        </div>
        <button
          onClick={handleCopy}
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition hover:bg-slate-100"
          title={`Copy ${label}`}
        >
          {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
        </button>
      </div>
    </div>
  );
}

export function GmailSetupGuide({ compact = false }) {
  const { gmail, refreshGmail } = useAuth();
  const { toast } = useToast();
  const [connecting, setConnecting] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);

  const redirectUri = gmail.redirectUri || 'http://localhost:4000/api/gmail/callback';
  const envSnippet = `GOOGLE_CLIENT_ID=your-client-id.apps.googleusercontent.com\nGOOGLE_CLIENT_SECRET=your-client-secret\nGOOGLE_REDIRECT_URI=${redirectUri}`;

  const handleConnect = async () => {
    try {
      setConnecting(true);
      const { url } = await api.getGmailAuthUrl();
      window.location.href = url;
    } catch (err) {
      toast({ title: 'Could not start Google OAuth', description: err.message, tone: 'error' });
      setConnecting(false);
    }
  };

  const handleDisconnect = async () => {
    try {
      setDisconnecting(true);
      await api.disconnectGmail();
      await refreshGmail();
      toast({
        title: 'Gmail disconnected',
        description: 'OAuth tokens have been revoked and removed from Sendcraft.',
        tone: 'info',
      });
    } catch (err) {
      toast({ title: 'Disconnect failed', description: err.message, tone: 'error' });
    } finally {
      setDisconnecting(false);
    }
  };

  if (gmail.connected) {
    return (
      <Card className="overflow-hidden border-emerald-200/80">
        <div className="flex flex-col gap-4 bg-gradient-to-r from-emerald-50/80 to-white p-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3.5">
            {gmail.picture ? (
              <img
                src={gmail.picture}
                alt={gmail.name || gmail.email}
                className="h-12 w-12 rounded-full border-2 border-white object-cover shadow-sm"
                referrerPolicy="no-referrer"
              />
            ) : (
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-emerald-600 text-lg font-bold text-white shadow-sm">
                {(gmail.name || gmail.email || 'G').slice(0, 1).toUpperCase()}
              </div>
            )}
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <p className="truncate text-sm font-semibold text-navy-900">
                  {gmail.name || gmail.email}
                </p>
                <Badge tone="emerald">
                  <CheckCircle2 className="h-3 w-3" />
                  Connected via OAuth 2.0
                </Badge>
              </div>
              <p className="mt-0.5 truncate text-xs text-slate-600">{gmail.email}</p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Connected {formatDateTime(gmail.connectedAt)} · Sent today:{' '}
                <span className="font-semibold text-navy-900 tabular">{gmail.sentToday ?? 0}</span> /{' '}
                <span className="tabular">{gmail.dailyLimit ?? 100}</span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              icon={RefreshCw}
              onClick={handleConnect}
              loading={connecting}
            >
              Reconnect
            </Button>
            <Button
              variant="dangerOutline"
              size="sm"
              icon={Unplug}
              onClick={handleDisconnect}
              loading={disconnecting}
            >
              Disconnect
            </Button>
          </div>
        </div>
        {gmail.needsReconnect && (
          <div className="border-t border-amber-200 bg-amber-50 px-5 py-3 text-xs text-amber-900">
            <strong>Action required:</strong>{' '}
            {gmail.lastError ||
              'Your Google OAuth token expired or was revoked. Click Reconnect above to resume paused campaigns.'}
          </div>
        )}
      </Card>
    );
  }

  if (gmail.configured) {
    return (
      <Card className="p-6">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-4">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-brand-50 text-brand-600 ring-1 ring-brand-100">
              <ShieldCheck className="h-6 w-6" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base font-semibold text-navy-900">
                  Connect your Gmail account
                </h3>
                <Badge tone="indigo">OAuth 2.0 Ready</Badge>
              </div>
              <p className="mt-1 max-w-xl text-sm text-slate-600">
                Sign in securely with Google to send campaigns directly through your Gmail account.
                Sendcraft never asks for or stores your Gmail password and only requests{' '}
                <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-xs">
                  gmail.send
                </code>{' '}
                plus basic profile info.
              </p>
            </div>
          </div>
          <Button size="lg" icon={ShieldCheck} onClick={handleConnect} loading={connecting}>
            Connect with Google
          </Button>
        </div>
      </Card>
    );
  }

  // OAuth credentials not configured on server -> Honest Setup Screen
  return (
    <Card className="overflow-hidden border-amber-200/90">
      <div className="border-b border-amber-100 bg-gradient-to-r from-amber-50/90 via-white to-brand-50/40 px-6 py-5">
        <div className="flex items-start gap-3.5">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-amber-100 text-amber-700">
            <KeyRound className="h-5 w-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base font-semibold text-navy-900">
                Google OAuth 2.0 Credentials Not Configured
              </h3>
              <Badge tone="amber">
                <AlertTriangle className="h-3 w-3" />
                Setup Required
              </Badge>
            </div>
            <p className="mt-1 max-w-2xl text-sm text-slate-600">
              Sendcraft never simulates or fakes email delivery. You can upload CSVs, compose
              templates, preview emails, and create draft campaigns right now. To connect Gmail and
              send real emails, add your Google OAuth credentials to the server{' '}
              <code className="rounded bg-white px-1.5 py-0.5 font-mono text-xs text-navy-900 border border-slate-200">
                .env
              </code>{' '}
              file and restart the server.
            </p>
          </div>
        </div>
      </div>

      {!compact && (
        <div className="grid gap-6 p-6 lg:grid-cols-2">
          <div className="space-y-4">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              4-Step Setup Checklist
            </h4>
            <ol className="space-y-3 text-sm text-slate-700">
              {[
                {
                  title: 'Create a Google Cloud Project & enable Gmail API',
                  body: 'Open Google Cloud Console, select or create a project, and enable the Gmail API under APIs & Services → Library.',
                },
                {
                  title: 'Configure the OAuth Consent Screen',
                  body: 'Choose External (or Internal for Google Workspace), add your email under Test Users while in testing, and include scope gmail.send.',
                },
                {
                  title: 'Create an OAuth 2.0 Client ID (Web application)',
                  body: 'Add the Authorized Redirect URI below and copy your Client ID and Client Secret.',
                },
                {
                  title: 'Update .env and restart the backend',
                  body: 'Paste the credentials into your root .env file, restart the server, and click Connect with Google.',
                },
              ].map((step, i) => (
                <li key={i} className="flex items-start gap-3">
                  <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-600 text-xs font-semibold text-white">
                    {i + 1}
                  </span>
                  <div>
                    <p className="font-semibold text-navy-900">{step.title}</p>
                    <p className="mt-0.5 text-xs leading-relaxed text-slate-600">{step.body}</p>
                  </div>
                </li>
              ))}
            </ol>

            <a
              href="https://console.cloud.google.com/apis/credentials"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-600 hover:text-brand-700"
            >
              Open Google Cloud Credentials
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>

          <div className="space-y-3">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Configuration Values
            </h4>
            <CopyField label="Authorized Redirect URI" value={redirectUri} />
            <CopyField
              label="Required OAuth Scope"
              value="https://www.googleapis.com/auth/gmail.send"
            />
            <div className="rounded-xl border border-slate-200 bg-navy-950 p-4 text-slate-100">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Add to root .env
                </span>
                <button
                  onClick={async () => {
                    await navigator.clipboard.writeText(envSnippet);
                    toast({ title: 'Copied .env snippet', tone: 'success', duration: 2200 });
                  }}
                  className="inline-flex items-center gap-1 rounded-md bg-white/10 px-2 py-1 text-[11px] font-medium text-white hover:bg-white/20"
                >
                  <Copy className="h-3 w-3" />
                  Copy
                </button>
              </div>
              <pre className="overflow-x-auto font-mono text-[11px] leading-relaxed text-emerald-300">
                {envSnippet}
              </pre>
            </div>
            <Alert tone="info" title="Security Note">
              OAuth tokens are encrypted at rest with AES-256-GCM. See <code>README.md</code> for
              production HTTPS and Google OAuth verification instructions.
            </Alert>
          </div>
        </div>
      )}
    </Card>
  );
}
