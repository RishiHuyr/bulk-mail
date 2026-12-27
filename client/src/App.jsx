import React, { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ToastProvider, useToast } from './context/ToastContext';
import { AppShell } from './components/layout/AppShell';
import { AuthPage } from './pages/AuthPage';
import { DashboardPage } from './pages/DashboardPage';
import { ContactsPage } from './pages/ContactsPage';
import { CreateCampaignPage } from './pages/CreateCampaignPage';
import { CampaignHistoryPage } from './pages/CampaignHistoryPage';
import { SettingsPage } from './pages/SettingsPage';

function WorkspaceApp() {
  const { user, loading, refreshGmail } = useAuth();
  const { toast } = useToast();

  const [activePage, setActivePage] = useState('dashboard');
  const [preselectedIds, setPreselectedIds] = useState([]);
  const [openCampaignId, setOpenCampaignId] = useState(null);

  // Handle Google OAuth redirect result query params
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const gmailParam = params.get('gmail');
    const errParam = params.get('error');
    const pageParam = params.get('page');

    if (pageParam && ['dashboard', 'contacts', 'create', 'history', 'settings'].includes(pageParam)) {
      setActivePage(pageParam);
    }

    if (gmailParam === 'connected') {
      toast({
        title: 'Gmail connected successfully',
        description: 'Your Google OAuth 2.0 connection is active and ready to send.',
        tone: 'success',
      });
      refreshGmail();
      setActivePage('settings');
      window.history.replaceState({}, '', window.location.pathname);
    } else if (gmailParam === 'error' || errParam) {
      toast({
        title: 'Google OAuth failed',
        description: params.get('message') || errParam || 'Authorization was not completed.',
        tone: 'error',
      });
      setActivePage('settings');
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, [toast, refreshGmail]);

  if (loading) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 text-slate-600">
        <Loader2 className="h-7 w-7 animate-spin text-brand-600" />
        <p className="text-sm font-medium">Loading Sendcraft…</p>
      </div>
    );
  }

  if (!user) {
    return <AuthPage />;
  }

  return (
    <AppShell activePage={activePage} onNavigate={setActivePage}>
      {activePage === 'dashboard' && <DashboardPage onNavigate={setActivePage} />}
      {activePage === 'contacts' && (
        <ContactsPage
          onNavigateWithRecipients={(ids) => {
            setPreselectedIds(ids);
            setActivePage('create');
          }}
        />
      )}
      {activePage === 'create' && (
        <CreateCampaignPage
          preselectedIds={preselectedIds}
          onClearPreselected={() => setPreselectedIds([])}
          onCampaignLaunched={(id) => {
            setOpenCampaignId(id);
            setActivePage('history');
          }}
        />
      )}
      {activePage === 'history' && (
        <CampaignHistoryPage
          onNavigate={setActivePage}
          initialCampaignId={openCampaignId}
          onClearInitial={() => setOpenCampaignId(null)}
        />
      )}
      {activePage === 'settings' && <SettingsPage />}
    </AppShell>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <WorkspaceApp />
      </AuthProvider>
    </ToastProvider>
  );
}
