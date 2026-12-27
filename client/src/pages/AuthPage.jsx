import React, { useState } from 'react';
import { Mail, ShieldCheck, Zap, BarChart3, ArrowRight } from 'lucide-react';
import { Button, Input } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

export function AuthPage() {
  const { login, register } = useAuth();
  const { toast } = useToast();

  const [mode, setMode] = useState('register');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      if (mode === 'register') {
        await register({ name: name.trim(), email: email.trim(), password });
        toast({
          title: 'Workspace created',
          description: 'Connect your Gmail account in Settings to begin sending.',
          tone: 'success',
        });
      } else {
        await login({ email: email.trim(), password });
        toast({ title: 'Welcome back', tone: 'success', duration: 2500 });
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen grid lg:grid-cols-2">
      {/* Left Brand / Value Panel */}
      <div className="relative hidden flex-col justify-between overflow-hidden bg-gradient-to-br from-navy-950 via-navy-900 to-brand-900 p-12 text-white lg:flex">
        <div className="pointer-events-none absolute -top-24 -right-24 h-96 w-96 rounded-full bg-brand-500/20 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 -left-24 h-96 w-96 rounded-full bg-blue-500/20 blur-3xl" />

        <div className="relative z-10 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-brand-500 to-blue-500 shadow-glow">
            <Mail className="h-5 w-5 text-white" />
          </div>
          <div>
            <p className="text-lg font-bold tracking-tight">Sendcraft</p>
            <p className="text-[11px] uppercase tracking-widest text-slate-300">Bulk Mail Studio</p>
          </div>
        </div>

        <div className="relative z-10 max-w-lg space-y-6">
          <h1 className="text-4xl font-bold leading-tight tracking-tight">
            Personalized bulk email, sent straight from your Gmail.
          </h1>
          <p className="text-base leading-relaxed text-slate-300">
            Import CSV lists, personalize every message with dynamic variables, respect Gmail API
            quotas with a controlled sending queue, and monitor deliveries in real time.
          </p>

          <div className="grid gap-4 pt-2">
            {[
              {
                icon: ShieldCheck,
                title: 'Google OAuth 2.0 & Compliance',
                desc: 'Zero passwords stored. AES-256-GCM encrypted tokens, one-click unsubscribe links, and suppression lists.',
              },
              {
                icon: Zap,
                title: 'Quota-Aware Sending Queue',
                desc: 'Individual emails with configurable delays, rate limiting, automatic pause on quota errors, and safe retries.',
              },
              {
                icon: BarChart3,
                title: 'Real-Time Analytics & Exports',
                desc: 'Track live delivery progress per recipient and export sent, failed, or full campaign reports as CSV.',
              },
            ].map((item) => (
              <div key={item.title} className="flex items-start gap-3.5 rounded-2xl border border-white/10 bg-white/5 p-4 backdrop-blur-sm">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-500/20 text-brand-300">
                  <item.icon className="h-4.5 w-4.5" />
                </div>
                <div>
                  <p className="text-sm font-semibold">{item.title}</p>
                  <p className="mt-0.5 text-xs leading-relaxed text-slate-300">{item.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        <p className="relative z-10 text-xs text-slate-400">
          Built for opted-in audiences and policy-compliant outreach via Gmail API.
        </p>
      </div>

      {/* Right Auth Form */}
      <div className="flex items-center justify-center px-6 py-12 sm:px-10">
        <div className="w-full max-w-md space-y-6 animate-fade-in">
          <div className="flex items-center gap-2.5 lg:hidden">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-brand-600 to-blue-600 text-white shadow-glow">
              <Mail className="h-4.5 w-4.5" />
            </div>
            <span className="text-lg font-bold tracking-tight text-navy-900">Sendcraft</span>
          </div>

          <div>
            <h2 className="text-2xl font-bold tracking-tight text-navy-900">
              {mode === 'register' ? 'Create your workspace' : 'Sign in to Sendcraft'}
            </h2>
            <p className="mt-1.5 text-sm text-slate-600">
              {mode === 'register'
                ? 'Start managing opted-in email campaigns in minutes.'
                : 'Enter your workspace credentials to continue.'}
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-card">
            <div className="mb-5 grid grid-cols-2 rounded-xl bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError('');
                }}
                className={`rounded-lg py-2 text-xs font-semibold transition ${
                  mode === 'login' ? 'bg-white text-navy-900 shadow-sm' : 'text-slate-600'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('register');
                  setError('');
                }}
                className={`rounded-lg py-2 text-xs font-semibold transition ${
                  mode === 'register' ? 'bg-white text-navy-900 shadow-sm' : 'text-slate-600'
                }`}
              >
                Create Account
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              {mode === 'register' && (
                <Input
                  id="auth-name"
                  label="Full Name"
                  placeholder="Alex Rivera"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                />
              )}
              <Input
                id="auth-email"
                label="Work Email"
                type="email"
                placeholder="alex@company.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                autoComplete="email"
              />
              <Input
                id="auth-password"
                label="Password"
                type="password"
                placeholder={mode === 'register' ? 'Minimum 8 characters' : 'Your password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                minLength={mode === 'register' ? 8 : 1}
                autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
              />

              {error && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
                  {error}
                </div>
              )}

              <Button
                type="submit"
                size="lg"
                className="w-full"
                loading={submitting}
                iconRight={ArrowRight}
              >
                {mode === 'register' ? 'Create Workspace' : 'Sign In'}
              </Button>
            </form>
          </div>

          <p className="text-center text-xs text-slate-500">
            Your Gmail password is never requested. Gmail access uses Google OAuth 2.0 after you
            sign in.
          </p>
        </div>
      </div>
    </div>
  );
}
