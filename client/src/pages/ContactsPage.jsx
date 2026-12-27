import React, { useCallback, useEffect, useState } from 'react';
import {
  UploadCloud,
  Search,
  Trash2,
  Download,
  UserPlus,
  Send,
  ShieldBan,
  Users,
  Plus,
  FileSpreadsheet,
} from 'lucide-react';
import {
  Card,
  Button,
  Badge,
  Tabs,
  Modal,
  Input,
  EmptyState,
  Skeleton,
} from '../components/ui';
import { CsvUploadModal } from '../components/contacts/CsvUploadModal';
import { api } from '../lib/api';
import { downloadSampleCsv } from '../lib/csv';
import { useToast } from '../context/ToastContext';
import { useAuth } from '../context/AuthContext';
import { formatDateTime, formatNumber } from '../lib/format';

export function ContactsPage({ onNavigateWithRecipients }) {
  const { toast } = useToast();
  const { subscribeEvents } = useAuth();

  const [tab, setTab] = useState('contacts');
  const [contacts, setContacts] = useState([]);
  const [total, setTotal] = useState(0);
  const [batches, setBatches] = useState([]);
  const [selectedBatch, setSelectedBatch] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [selectedIds, setSelectedIds] = useState(new Set());

  const [csvOpen, setCsvOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [newContact, setNewContact] = useState({ name: '', email: '', company: '' });

  // Suppression tab state
  const [suppression, setSuppression] = useState([]);
  const [supTotal, setSupTotal] = useState(0);
  const [supSearch, setSupSearch] = useState('');
  const [supEmail, setSupEmail] = useState('');
  const [supReason, setSupReason] = useState('manual');

  const loadContacts = useCallback(async () => {
    setLoading(true);
    try {
      const [cData, bData] = await Promise.all([
        api.getContacts({ search, batchId: selectedBatch, page, limit: 50 }),
        api.getContactBatches(),
      ]);
      setContacts(cData.contacts || []);
      setTotal(cData.total || 0);
      setBatches(bData.batches || []);
    } catch (err) {
      toast({ title: 'Failed to load contacts', description: err.message, tone: 'error' });
    } finally {
      setLoading(false);
    }
  }, [search, selectedBatch, page, toast]);

  const loadSuppression = useCallback(async () => {
    try {
      const data = await api.getSuppression({ search: supSearch });
      setSuppression(data.items || []);
      setSupTotal(data.total || 0);
    } catch (err) {
      toast({ title: 'Failed to load suppression list', description: err.message, tone: 'error' });
    }
  }, [supSearch, toast]);

  useEffect(() => {
    if (tab === 'contacts') loadContacts();
    else loadSuppression();
  }, [tab, loadContacts, loadSuppression]);

  useEffect(() => {
    return subscribeEvents((eventName) => {
      if (eventName === 'contacts:updated') {
        loadContacts();
        loadSuppression();
      }
    });
  }, [subscribeEvents, loadContacts, loadSuppression]);

  const toggleRow = (id) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const togglePage = () => {
    const selectable = contacts.filter((c) => !c.is_suppressed).map((c) => c.id);
    const allSelected = selectable.length > 0 && selectable.every((id) => selectedIds.has(id));
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allSelected) selectable.forEach((id) => next.delete(id));
      else selectable.forEach((id) => next.add(id));
      return next;
    });
  };

  const selectAllFiltered = async () => {
    try {
      const { ids } = await api.getContactIds({ search, batchId: selectedBatch, excludeSuppressed: true });
      setSelectedIds(new Set(ids));
      toast({ title: `Selected ${formatNumber(ids.length)} active contacts`, tone: 'info', duration: 2500 });
    } catch (err) {
      toast({ title: 'Selection failed', description: err.message, tone: 'error' });
    }
  };

  const handleBulkDelete = async () => {
    if (selectedIds.size === 0) return;
    try {
      await api.deleteContacts(Array.from(selectedIds));
      toast({ title: `Deleted ${selectedIds.size} contacts`, tone: 'success' });
      setSelectedIds(new Set());
      loadContacts();
    } catch (err) {
      toast({ title: 'Delete failed', description: err.message, tone: 'error' });
    }
  };

  const handleAddContact = async (e) => {
    e.preventDefault();
    try {
      await api.createContact(newContact);
      toast({ title: 'Contact added', tone: 'success' });
      setNewContact({ name: '', email: '', company: '' });
      setAddOpen(false);
      loadContacts();
    } catch (err) {
      toast({ title: 'Could not add contact', description: err.message, tone: 'error' });
    }
  };

  const handleAddSuppression = async (e) => {
    e.preventDefault();
    if (!supEmail.trim()) return;
    try {
      await api.addSuppression({ email: supEmail.trim(), reason: supReason });
      setSupEmail('');
      toast({ title: 'Address added to suppression list', tone: 'success' });
      loadSuppression();
      loadContacts();
    } catch (err) {
      toast({ title: 'Failed to suppress email', description: err.message, tone: 'error' });
    }
  };

  const handleRemoveSuppression = async (id) => {
    try {
      await api.removeSuppression(id);
      toast({ title: 'Removed from suppression list', tone: 'info' });
      loadSuppression();
      loadContacts();
    } catch (err) {
      toast({ title: 'Failed to remove', description: err.message, tone: 'error' });
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-brand-600">
            Audience
          </p>
          <h2 className="mt-1 text-2xl font-bold tracking-tight text-navy-900">
            Contacts & Suppression List
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Upload CSV lists, validate and deduplicate addresses, select recipients, and manage
            opt-outs.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" size="sm" icon={FileSpreadsheet} onClick={downloadSampleCsv}>
            Sample CSV
          </Button>
          <Button variant="secondary" size="sm" icon={UserPlus} onClick={() => setAddOpen(true)}>
            Add Contact
          </Button>
          <Button size="sm" icon={UploadCloud} onClick={() => setCsvOpen(true)}>
            Import CSV
          </Button>
        </div>
      </div>

      <Tabs
        active={tab}
        onChange={setTab}
        tabs={[
          { id: 'contacts', label: 'All Contacts', icon: Users, count: formatNumber(total) },
          { id: 'suppression', label: 'Suppression List', icon: ShieldBan, count: formatNumber(supTotal) },
        ]}
      />

      {tab === 'contacts' ? (
        <Card className="overflow-hidden">
          {/* Toolbar */}
          <div className="flex flex-col gap-3 border-b border-slate-100 p-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative w-full sm:w-64">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Search name, email, company…"
                  className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-3 text-xs text-navy-900 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20"
                />
              </div>

              <select
                value={selectedBatch}
                onChange={(e) => {
                  setSelectedBatch(e.target.value);
                  setPage(1);
                  setSelectedIds(new Set());
                }}
                className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-navy-900 focus:border-brand-500 focus:outline-none"
              >
                <option value="">All Lists ({batches.length})</option>
                {batches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({formatNumber(b.contact_count)})
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {selectedIds.size > 0 && (
                <>
                  <Badge tone="indigo">{formatNumber(selectedIds.size)} selected</Badge>
                  <Button
                    size="xs"
                    icon={Send}
                    onClick={() => onNavigateWithRecipients?.(Array.from(selectedIds))}
                  >
                    Email Selected
                  </Button>
                  <Button
                    size="xs"
                    variant="dangerOutline"
                    icon={Trash2}
                    onClick={handleBulkDelete}
                  >
                    Delete
                  </Button>
                </>
              )}
              {total > 0 && (
                <button
                  onClick={selectAllFiltered}
                  className="text-xs font-semibold text-brand-600 hover:text-brand-700"
                >
                  Select all valid
                </button>
              )}
              <a href={api.exportContactsUrl({ batchId: selectedBatch, search })} download>
                <Button variant="secondary" size="xs" icon={Download}>
                  Export CSV
                </Button>
              </a>
            </div>
          </div>

          {loading ? (
            <div className="space-y-2 p-5">
              {[...Array(5)].map((_, i) => (
                <Skeleton key={i} className="h-10 rounded-lg" />
              ))}
            </div>
          ) : contacts.length === 0 ? (
            <div className="p-6">
              <EmptyState
                icon={UploadCloud}
                title="No contacts imported yet"
                description="Upload a CSV file containing columns like Name, Email, and Company. We auto-detect the email column, validate formatting, and skip duplicates."
                action={
                  <div className="flex flex-wrap gap-2">
                    <Button icon={UploadCloud} onClick={() => setCsvOpen(true)}>
                      Upload CSV File
                    </Button>
                    <Button variant="secondary" icon={Download} onClick={downloadSampleCsv}>
                      Download Sample CSV
                    </Button>
                  </div>
                }
              />
            </div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-100 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="w-10 px-4 py-3">
                        <input
                          type="checkbox"
                          onChange={togglePage}
                          checked={
                            contacts.some((c) => !c.is_suppressed) &&
                            contacts
                              .filter((c) => !c.is_suppressed)
                              .every((c) => selectedIds.has(c.id))
                          }
                          className="h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                        />
                      </th>
                      <th className="px-4 py-3">Email</th>
                      <th className="px-4 py-3">Name</th>
                      <th className="px-4 py-3">Company</th>
                      <th className="px-4 py-3">List</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3 text-right">Added</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {contacts.map((c) => (
                      <tr
                        key={c.id}
                        className={c.is_suppressed ? 'bg-amber-50/30 text-slate-500' : 'hover:bg-slate-50'}
                      >
                        <td className="px-4 py-3">
                          <input
                            type="checkbox"
                            disabled={Boolean(c.is_suppressed)}
                            checked={selectedIds.has(c.id)}
                            onChange={() => toggleRow(c.id)}
                            className="h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500 disabled:opacity-40"
                          />
                        </td>
                        <td className="px-4 py-3 font-mono text-[11px] font-medium text-navy-900">
                          {c.email}
                        </td>
                        <td className="px-4 py-3">{c.name || '—'}</td>
                        <td className="px-4 py-3">{c.company || '—'}</td>
                        <td className="px-4 py-3">
                          {c.batch_name ? (
                            <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600">
                              {c.batch_name}
                            </span>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="px-4 py-3">
                          {c.is_suppressed ? (
                            <Badge tone="amber">Suppressed</Badge>
                          ) : (
                            <Badge tone="emerald">Valid</Badge>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right text-slate-500 whitespace-nowrap">
                          {formatDateTime(c.created_at)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {total > 50 && (
                <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50/60 px-4 py-3 text-xs text-slate-600">
                  <span className="tabular">
                    Showing {(page - 1) * 50 + 1}–{Math.min(page * 50, total)} of{' '}
                    {formatNumber(total)}
                  </span>
                  <div className="flex gap-2">
                    <Button
                      size="xs"
                      variant="secondary"
                      disabled={page <= 1}
                      onClick={() => setPage((p) => p - 1)}
                    >
                      Previous
                    </Button>
                    <Button
                      size="xs"
                      variant="secondary"
                      disabled={page * 50 >= total}
                      onClick={() => setPage((p) => p + 1)}
                    >
                      Next
                    </Button>
                  </div>
                </div>
              )}
            </>
          )}
        </Card>
      ) : (
        <div className="space-y-4">
          <Card className="p-4">
            <form
              onSubmit={handleAddSuppression}
              className="flex flex-col gap-3 sm:flex-row sm:items-end"
            >
              <Input
                label="Add email to suppression list"
                type="email"
                placeholder="unsubscribed@example.com"
                value={supEmail}
                onChange={(e) => setSupEmail(e.target.value)}
                required
              />
              <div className="w-full sm:w-44">
                <label className="mb-1.5 block text-xs font-semibold text-slate-700">Reason</label>
                <select
                  value={supReason}
                  onChange={(e) => setSupReason(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-navy-900 focus:border-brand-500 focus:outline-none"
                >
                  <option value="unsubscribed">Unsubscribed</option>
                  <option value="bounced">Hard Bounce</option>
                  <option value="complaint">Complaint</option>
                  <option value="manual">Manual Block</option>
                </select>
              </div>
              <Button type="submit" icon={Plus} className="shrink-0">
                Suppress Email
              </Button>
            </form>
          </Card>

          <Card className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-100 p-4">
              <div className="relative w-full sm:w-72">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  value={supSearch}
                  onChange={(e) => setSupSearch(e.target.value)}
                  placeholder="Filter suppressed emails…"
                  className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-3 text-xs text-navy-900 focus:border-brand-500 focus:outline-none"
                />
              </div>
              <span className="text-xs text-slate-500 tabular">{formatNumber(supTotal)} blocked</span>
            </div>

            {suppression.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  icon={ShieldBan}
                  title="Suppression list is empty"
                  description="Unsubscribed recipients and hard-bounced addresses are automatically added here so they are never emailed again."
                />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-100 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="px-5 py-3">Email</th>
                      <th className="px-4 py-3">Reason</th>
                      <th className="px-4 py-3">Notes</th>
                      <th className="px-4 py-3">Added</th>
                      <th className="px-5 py-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {suppression.map((item) => (
                      <tr key={item.id} className="hover:bg-slate-50">
                        <td className="px-5 py-3 font-mono text-[11px] font-medium text-navy-900">
                          {item.email}
                        </td>
                        <td className="px-4 py-3">
                          <Badge tone={item.reason === 'bounced' ? 'rose' : 'amber'}>
                            {item.reason}
                          </Badge>
                        </td>
                        <td className="px-4 py-3 text-slate-500">{item.notes || '—'}</td>
                        <td className="px-4 py-3 text-slate-500 whitespace-nowrap">
                          {formatDateTime(item.created_at)}
                        </td>
                        <td className="px-5 py-3 text-right">
                          <Button
                            size="xs"
                            variant="ghost"
                            onClick={() => handleRemoveSuppression(item.id)}
                          >
                            Remove
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      )}

      <CsvUploadModal
        open={csvOpen}
        onClose={() => setCsvOpen(false)}
        onImported={() => loadContacts()}
      />

      <Modal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="Add Contact"
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setAddOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="add-contact-form">
              Save Contact
            </Button>
          </>
        }
      >
        <form id="add-contact-form" onSubmit={handleAddContact} className="space-y-4">
          <Input
            label="Email Address"
            type="email"
            required
            placeholder="maya@northstarlabs.example"
            value={newContact.email}
            onChange={(e) => setNewContact((c) => ({ ...c, email: e.target.value }))}
          />
          <Input
            label="Full Name"
            placeholder="Maya Patel"
            value={newContact.name}
            onChange={(e) => setNewContact((c) => ({ ...c, name: e.target.value }))}
          />
          <Input
            label="Company"
            placeholder="Northstar Labs"
            value={newContact.company}
            onChange={(e) => setNewContact((c) => ({ ...c, company: e.target.value }))}
          />
        </form>
      </Modal>
    </div>
  );
}
