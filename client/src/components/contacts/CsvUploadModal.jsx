import React, { useMemo, useRef, useState } from 'react';
import {
  UploadCloud,
  FileSpreadsheet,
  CheckCircle2,
  AlertCircle,
  CopyX,
  Download,
  ArrowRight,
  RotateCcw,
} from 'lucide-react';
import { Modal, Button, Input, Badge, Tabs } from '../ui';
import { parseCsvFile, analyzeCsvRows, downloadSampleCsv } from '../../lib/csv';
import { api } from '../../lib/api';
import { useToast } from '../../context/ToastContext';
import { formatNumber } from '../../lib/format';

export function CsvUploadModal({ open, onClose, onImported }) {
  const { toast } = useToast();
  const fileInputRef = useRef(null);

  const [dragging, setDragging] = useState(false);
  const [file, setFile] = useState(null);
  const [parsed, setParsed] = useState(null);
  const [mapping, setMapping] = useState({
    emailCol: '',
    nameCol: '',
    firstNameCol: '',
    lastNameCol: '',
    companyCol: '',
  });
  const [batchName, setBatchName] = useState('');
  const [selectedSet, setSelectedSet] = useState(new Set());
  const [previewFilter, setPreviewFilter] = useState('all');
  const [importing, setImporting] = useState(false);

  const reset = () => {
    setFile(null);
    setParsed(null);
    setMapping({ emailCol: '', nameCol: '', firstNameCol: '', lastNameCol: '', companyCol: '' });
    setBatchName('');
    setSelectedSet(new Set());
    setPreviewFilter('all');
  };

  const handleClose = () => {
    if (importing) return;
    reset();
    onClose();
  };

  const handleFile = async (selectedFile) => {
    if (!selectedFile) return;
    if (!selectedFile.name.toLowerCase().endsWith('.csv') && selectedFile.type !== 'text/csv') {
      toast({
        title: 'Invalid file type',
        description: 'Please upload a .csv file.',
        tone: 'error',
      });
      return;
    }
    try {
      const result = await parseCsvFile(selectedFile);
      setFile(selectedFile);
      setParsed(result);
      setMapping(result.detected);
      setBatchName(selectedFile.name.replace(/\.csv$/i, '').slice(0, 60));

      const analyzed = analyzeCsvRows(result.rows, result.detected);
      const nextSelected = new Set();
      analyzed.rows.forEach((r) => {
        if (r.status === 'valid') nextSelected.add(r.rowNumber);
      });
      setSelectedSet(nextSelected);
    } catch (err) {
      toast({ title: 'Failed to parse CSV', description: err.message, tone: 'error' });
    }
  };

  const analysis = useMemo(() => {
    if (!parsed || !mapping.emailCol) {
      return { rows: [], summary: { total: parsed?.rows?.length || 0, valid: 0, invalid: 0, duplicate: 0 } };
    }
    return analyzeCsvRows(parsed.rows, mapping);
  }, [parsed, mapping]);

  const handleMappingChange = (field, value) => {
    const next = { ...mapping, [field]: value };
    setMapping(next);
    if (parsed && next.emailCol) {
      const recalculated = analyzeCsvRows(parsed.rows, next);
      const nextSet = new Set();
      recalculated.rows.forEach((r) => {
        if (r.status === 'valid') nextSet.add(r.rowNumber);
      });
      setSelectedSet(nextSet);
    }
  };

  const filteredRows = useMemo(() => {
    if (previewFilter === 'all') return analysis.rows;
    return analysis.rows.filter((r) => r.status === previewFilter);
  }, [analysis.rows, previewFilter]);

  const validRows = useMemo(() => analysis.rows.filter((r) => r.status === 'valid'), [analysis.rows]);

  const toggleRow = (rowNumber) => {
    setSelectedSet((prev) => {
      const next = new Set(prev);
      if (next.has(rowNumber)) next.delete(rowNumber);
      else next.add(rowNumber);
      return next;
    });
  };

  const toggleAllValid = () => {
    if (selectedSet.size === validRows.length && validRows.length > 0) {
      setSelectedSet(new Set());
    } else {
      setSelectedSet(new Set(validRows.map((r) => r.rowNumber)));
    }
  };

  const handleImport = async () => {
    const contactsToImport = validRows
      .filter((r) => selectedSet.has(r.rowNumber))
      .map((r) => ({
        email: r.email,
        name: r.name,
        company: r.company,
        customFields: r.customFields,
      }));

    if (contactsToImport.length === 0) {
      toast({
        title: 'No recipients selected',
        description: 'Select at least one valid email address to import.',
        tone: 'warning',
      });
      return;
    }

    setImporting(true);
    try {
      const result = await api.importContacts({
        batchName: batchName.trim() || file?.name || 'CSV Import',
        filename: file?.name || 'upload.csv',
        contacts: contactsToImport,
        stats: analysis.summary,
      });
      toast({
        title: `Imported ${formatNumber(result.inserted)} contacts`,
        description: `${formatNumber(result.duplicatesSkipped)} duplicates skipped · ${formatNumber(result.suppressedCount)} on suppression list.`,
        tone: 'success',
      });
      onImported?.(result);
      handleClose();
    } catch (err) {
      toast({ title: 'Import failed', description: err.message, tone: 'error' });
    } finally {
      setImporting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title="Import Contacts from CSV"
      subtitle="Upload hundreds or thousands of opted-in contacts. Email columns are auto-detected, validated, and deduplicated."
      size="xl"
      footer={
        parsed ? (
          <div className="flex w-full flex-wrap items-center justify-between gap-3">
            <Button variant="ghost" size="sm" icon={RotateCcw} onClick={reset} disabled={importing}>
              Choose another file
            </Button>
            <div className="flex items-center gap-2.5">
              <Button variant="secondary" onClick={handleClose} disabled={importing}>
                Cancel
              </Button>
              <Button
                iconRight={ArrowRight}
                loading={importing}
                disabled={!mapping.emailCol || selectedSet.size === 0}
                onClick={handleImport}
              >
                Import {formatNumber(selectedSet.size)} Contacts
              </Button>
            </div>
          </div>
        ) : (
          <Button variant="secondary" onClick={handleClose}>
            Close
          </Button>
        )
      }
    >
      {!parsed ? (
        <div className="space-y-5">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              handleFile(e.dataTransfer.files?.[0]);
            }}
            onClick={() => fileInputRef.current?.click()}
            className={`group flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-14 text-center transition-all ${
              dragging
                ? 'border-brand-500 bg-brand-50/70'
                : 'border-slate-300 bg-slate-50/50 hover:border-brand-400 hover:bg-brand-50/30'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={(e) => handleFile(e.target.files?.[0])}
            />
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-white text-brand-600 shadow-card ring-1 ring-slate-200/80 transition group-hover:scale-105">
              <UploadCloud className="h-7 w-7" />
            </div>
            <p className="mt-4 text-base font-semibold text-navy-900">
              Drop your CSV file here, or <span className="text-brand-600">browse</span>
            </p>
            <p className="mt-1.5 text-xs text-slate-500">
              Supports Name, Email, Company, and any custom columns (e.g. Role, City) for
              personalization.
            </p>
          </div>

          <div className="flex flex-col items-start justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
                <FileSpreadsheet className="h-5 w-5" />
              </div>
              <div>
                <p className="text-sm font-semibold text-navy-900">Need an example CSV?</p>
                <p className="text-xs text-slate-500">
                  Download our template with valid rows, a duplicate, and an invalid address to test
                  validation.
                </p>
              </div>
            </div>
            <Button variant="secondary" size="sm" icon={Download} onClick={downloadSampleCsv}>
              Download Sample CSV
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Column mapping & batch name */}
          <div className="grid gap-3 rounded-2xl border border-slate-200 bg-slate-50/60 p-4 sm:grid-cols-2 lg:grid-cols-4">
            <Input
              label="List / Batch Name"
              value={batchName}
              onChange={(e) => setBatchName(e.target.value)}
              placeholder="e.g. Q1 Newsletter"
            />
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                Email Column <span className="text-rose-500">*</span>
              </label>
              <select
                value={mapping.emailCol}
                onChange={(e) => handleMappingChange('emailCol', e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-navy-900 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20"
              >
                <option value="">Select column…</option>
                {parsed.headers.map((h) => (
                  <option key={h} value={h}>
                    {h}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                Name Column
              </label>
              <select
                value={mapping.nameCol}
                onChange={(e) => handleMappingChange('nameCol', e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-navy-900 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20"
              >
                <option value="">(None / Auto first+last)</option>
                {parsed.headers.map((h) => (
                  <option key={h} value={h}>
                    {h}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                Company Column
              </label>
              <select
                value={mapping.companyCol}
                onChange={(e) => handleMappingChange('companyCol', e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-navy-900 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20"
              >
                <option value="">(None)</option>
                {parsed.headers.map((h) => (
                  <option key={h} value={h}>
                    {h}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Summary Counters */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-3.5">
              <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
                Total Rows
              </p>
              <p className="mt-1 text-2xl font-bold text-navy-900 tabular">
                {formatNumber(analysis.summary.total)}
              </p>
            </div>
            <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/60 p-3.5">
              <p className="inline-flex items-center gap-1 text-[11px] font-medium uppercase tracking-wider text-emerald-700">
                <CheckCircle2 className="h-3.5 w-3.5" /> Valid
              </p>
              <p className="mt-1 text-2xl font-bold text-emerald-700 tabular">
                {formatNumber(analysis.summary.valid)}
              </p>
            </div>
            <div className="rounded-xl border border-rose-200/80 bg-rose-50/60 p-3.5">
              <p className="inline-flex items-center gap-1 text-[11px] font-medium uppercase tracking-wider text-rose-700">
                <AlertCircle className="h-3.5 w-3.5" /> Invalid
              </p>
              <p className="mt-1 text-2xl font-bold text-rose-700 tabular">
                {formatNumber(analysis.summary.invalid)}
              </p>
            </div>
            <div className="rounded-xl border border-amber-200/80 bg-amber-50/60 p-3.5">
              <p className="inline-flex items-center gap-1 text-[11px] font-medium uppercase tracking-wider text-amber-800">
                <CopyX className="h-3.5 w-3.5" /> Duplicates
              </p>
              <p className="mt-1 text-2xl font-bold text-amber-800 tabular">
                {formatNumber(analysis.summary.duplicate)}
              </p>
            </div>
          </div>

          {/* Filter & Select Controls */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Tabs
              active={previewFilter}
              onChange={setPreviewFilter}
              tabs={[
                { id: 'all', label: 'All', count: analysis.summary.total },
                { id: 'valid', label: 'Valid', count: analysis.summary.valid },
                { id: 'invalid', label: 'Invalid', count: analysis.summary.invalid },
                { id: 'duplicate', label: 'Duplicates', count: analysis.summary.duplicate },
              ]}
            />
            <button
              type="button"
              onClick={toggleAllValid}
              className="text-xs font-semibold text-brand-600 hover:text-brand-700"
            >
              {selectedSet.size === validRows.length && validRows.length > 0
                ? 'Deselect all valid'
                : `Select all ${formatNumber(validRows.length)} valid`}
            </button>
          </div>

          {/* Preview Table */}
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="max-h-72 overflow-auto">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="w-10 px-3 py-2.5">
                      <input
                        type="checkbox"
                        checked={validRows.length > 0 && selectedSet.size === validRows.length}
                        onChange={toggleAllValid}
                        className="h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                      />
                    </th>
                    <th className="px-3 py-2.5">Email</th>
                    <th className="px-3 py-2.5">Name</th>
                    <th className="px-3 py-2.5">Company</th>
                    <th className="px-3 py-2.5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredRows.slice(0, 200).map((row) => (
                    <tr
                      key={row.rowNumber}
                      className={row.status === 'valid' ? 'hover:bg-slate-50' : 'bg-slate-50/50 text-slate-500'}
                    >
                      <td className="px-3 py-2">
                        <input
                          type="checkbox"
                          disabled={row.status !== 'valid'}
                          checked={selectedSet.has(row.rowNumber)}
                          onChange={() => toggleRow(row.rowNumber)}
                          className="h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500 disabled:opacity-40"
                        />
                      </td>
                      <td className="px-3 py-2 font-mono text-[11px] text-navy-900">
                        {row.email || <span className="italic text-slate-400">(empty)</span>}
                      </td>
                      <td className="px-3 py-2">{row.name || '—'}</td>
                      <td className="px-3 py-2">{row.company || '—'}</td>
                      <td className="px-3 py-2">
                        {row.status === 'valid' && <Badge tone="emerald">Valid</Badge>}
                        {row.status === 'invalid' && (
                          <Badge tone="rose">{row.reason || 'Invalid'}</Badge>
                        )}
                        {row.status === 'duplicate' && <Badge tone="amber">Duplicate</Badge>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {filteredRows.length > 200 && (
              <div className="border-t border-slate-100 bg-slate-50 px-4 py-2 text-center text-[11px] text-slate-500">
                Showing first 200 of {formatNumber(filteredRows.length)} rows. All{' '}
                {formatNumber(selectedSet.size)} selected valid contacts will be imported.
              </div>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}
