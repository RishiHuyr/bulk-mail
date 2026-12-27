import React, { useState } from 'react';
import { Monitor, Smartphone, Send, Mail } from 'lucide-react';
import { Modal, Button, Input } from '../ui';
import { renderTemplatePreview, escapeHtml } from '../../lib/format';

export function EmailPreviewModal({
  open,
  onClose,
  subject,
  htmlBody,
  senderName,
  senderEmail,
  sampleContacts = [],
  physicalAddress = '',
  unsubscribeText = 'Unsubscribe from future emails',
  gmailConnected = false,
  onSendTest,
}) {
  const [viewport, setViewport] = useState('desktop');
  const [contactIndex, setContactIndex] = useState(0);
  const [testEmail, setTestEmail] = useState(senderEmail || '');
  const [sendingTest, setSendingTest] = useState(false);

  const sample = sampleContacts[contactIndex] || {
    name: 'Maya Patel',
    email: 'maya.patel@northstarlabs.example',
    company: 'Northstar Labs',
  };

  const renderedSubject = renderTemplatePreview(subject || '(No subject)', sample);
  const renderedHtml = renderTemplatePreview(htmlBody || '<p>No message content yet.</p>', {
    ...sample,
    name: escapeHtml(sample.name || ''),
    email: escapeHtml(sample.email || ''),
    company: escapeHtml(sample.company || ''),
  });

  const handleTestSend = async () => {
    if (!onSendTest) return;
    setSendingTest(true);
    try {
      await onSendTest(testEmail || senderEmail, sample);
    } finally {
      setSendingTest(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Email Preview"
      subtitle="Inspect personalization and layout before launching your campaign."
      size="xl"
      footer={
        <div className="flex w-full flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-1 items-center gap-2">
            <Input
              placeholder="Send test email to..."
              value={testEmail}
              onChange={(e) => setTestEmail(e.target.value)}
              className="max-w-xs py-2 text-xs"
            />
            <Button
              size="sm"
              variant="secondary"
              icon={Send}
              loading={sendingTest}
              disabled={!gmailConnected || !(testEmail || senderEmail)}
              onClick={handleTestSend}
              title={!gmailConnected ? 'Connect Gmail first to send a test email' : ''}
            >
              Send Test
            </Button>
          </div>
          <Button variant="primary" size="sm" onClick={onClose}>
            Done
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className="text-xs font-medium text-slate-500">Preview as:</span>
            {sampleContacts.length > 0 ? (
              <select
                value={contactIndex}
                onChange={(e) => setContactIndex(Number(e.target.value))}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-navy-900 focus:border-brand-500 focus:outline-none"
              >
                {sampleContacts.slice(0, 15).map((c, idx) => (
                  <option key={c.id || idx} value={idx}>
                    {c.name ? `${c.name} (${c.email})` : c.email}
                  </option>
                ))}
              </select>
            ) : (
              <span className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700">
                Sample Contact ({sample.name} · {sample.company})
              </span>
            )}
          </div>

          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
            <button
              onClick={() => setViewport('desktop')}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition ${
                viewport === 'desktop' ? 'bg-white text-navy-900 shadow-sm' : 'text-slate-500'
              }`}
            >
              <Monitor className="h-3.5 w-3.5" />
              Desktop
            </button>
            <button
              onClick={() => setViewport('mobile')}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition ${
                viewport === 'mobile' ? 'bg-white text-navy-900 shadow-sm' : 'text-slate-500'
              }`}
            >
              <Smartphone className="h-3.5 w-3.5" />
              Mobile
            </button>
          </div>
        </div>

        <div className="flex justify-center rounded-2xl border border-slate-200/80 bg-slate-100/70 p-4 sm:p-6">
          <div
            className={`w-full overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-card transition-all duration-200 ${
              viewport === 'mobile' ? 'max-w-[390px]' : 'max-w-[680px]'
            }`}
          >
            {/* Email Client Envelope Header */}
            <div className="border-b border-slate-100 bg-slate-50/70 px-5 py-4">
              <div className="flex items-start gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-600 text-xs font-semibold text-white">
                  <Mail className="h-4 w-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <h3 className="text-base font-semibold text-navy-900 break-words">
                    {renderedSubject}
                  </h3>
                  <p className="mt-1 text-xs text-slate-600">
                    <span className="font-semibold text-navy-900">
                      {senderName || 'Your Name'}
                    </span>{' '}
                    &lt;{senderEmail || 'you@gmail.com'}&gt;
                  </p>
                  <p className="text-xs text-slate-500">To: {sample.email}</p>
                </div>
              </div>
            </div>

            {/* Message Body (rendered from sanitized HTML / TipTap editor output) */}
            <div className="px-6 py-6 text-[15px] leading-relaxed text-slate-800">
              <div
                className="email-preview-body"
                dangerouslySetInnerHTML={{ __html: renderedHtml }}
              />
              <hr className="my-6 border-slate-200" />
              <div className="text-center text-xs leading-relaxed text-slate-500">
                <p>
                  You received this email because you opted in to updates from{' '}
                  {senderName || senderEmail || 'our team'}.
                </p>
                {physicalAddress && <p className="mt-1">{physicalAddress}</p>}
                <p className="mt-2">
                  <span className="cursor-default font-medium text-brand-600 underline">
                    {unsubscribeText}
                  </span>{' '}
                  (unique one-click link attached automatically on send)
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </Modal>
  );
}
