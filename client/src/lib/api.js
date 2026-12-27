class ApiError extends Error {
  constructor(message, status, code, data) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

async function request(path, options = {}) {
  const { body, headers = {}, ...rest } = options;
  const isFormData = body instanceof FormData;

  const finalHeaders = {
    ...(isFormData ? {} : body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    ...headers,
  };

  const res = await fetch(path, {
    credentials: 'include',
    headers: finalHeaders,
    body: isFormData ? body : body !== undefined ? JSON.stringify(body) : undefined,
    ...rest,
  });

  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json().catch(() => null) : null;

  if (!res.ok) {
    const message = data?.error || data?.message || `Request failed (${res.status})`;
    throw new ApiError(message, res.status, data?.code, data);
  }

  return data;
}

export const api = {
  // Auth
  me: () => request('/api/auth/me'),
  register: (payload) => request('/api/auth/register', { method: 'POST', body: payload }),
  login: (payload) => request('/api/auth/login', { method: 'POST', body: payload }),
  logout: () => request('/api/auth/logout', { method: 'POST' }),

  // Dashboard
  getDashboard: () => request('/api/dashboard'),

  // Gmail OAuth
  getGmailStatus: () => request('/api/gmail/status'),
  getGmailAuthUrl: () => request('/api/gmail/auth-url'),
  disconnectGmail: () => request('/api/gmail/disconnect', { method: 'POST' }),

  // Contacts & CSV
  getContacts: (params = {}) => {
    const qs = new URLSearchParams(
      Object.entries(params).filter(([, v]) => v !== undefined && v !== '' && v !== null),
    ).toString();
    return request(`/api/contacts${qs ? `?${qs}` : ''}`);
  },
  getContactIds: (params = {}) => {
    const qs = new URLSearchParams(
      Object.entries(params).filter(([, v]) => v !== undefined && v !== '' && v !== null),
    ).toString();
    return request(`/api/contacts/ids${qs ? `?${qs}` : ''}`);
  },
  getContactBatches: () => request('/api/contacts/batches'),
  previewCsvUpload: (formData) =>
    request('/api/contacts/upload/preview', { method: 'POST', body: formData }),
  importContacts: (payload) =>
    request('/api/contacts/import', { method: 'POST', body: payload }),
  createContact: (payload) => request('/api/contacts', { method: 'POST', body: payload }),
  deleteContacts: (ids) => request('/api/contacts/bulk-delete', { method: 'POST', body: { ids } }),
  deleteBatch: (batchId) => request(`/api/contacts/batches/${batchId}`, { method: 'DELETE' }),
  exportContactsUrl: (params = {}) => {
    const qs = new URLSearchParams(
      Object.entries(params).filter(([, v]) => v !== undefined && v !== '' && v !== null),
    ).toString();
    return `/api/contacts/export${qs ? `?${qs}` : ''}`;
  },

  // Suppression list
  getSuppression: (params = {}) => {
    const qs = new URLSearchParams(
      Object.entries(params).filter(([, v]) => v !== undefined && v !== '' && v !== null),
    ).toString();
    return request(`/api/contacts/suppression${qs ? `?${qs}` : ''}`);
  },
  addSuppression: (payload) =>
    request('/api/contacts/suppression', { method: 'POST', body: payload }),
  removeSuppression: (id) =>
    request(`/api/contacts/suppression/${id}`, { method: 'DELETE' }),

  // Campaigns
  getCampaigns: (params = {}) => {
    const qs = new URLSearchParams(
      Object.entries(params).filter(([, v]) => v !== undefined && v !== '' && v !== null),
    ).toString();
    return request(`/api/campaigns${qs ? `?${qs}` : ''}`);
  },
  getCampaign: (id) => request(`/api/campaigns/${id}`),
  getCampaignRecipients: (id, params = {}) => {
    const qs = new URLSearchParams(
      Object.entries(params).filter(([, v]) => v !== undefined && v !== '' && v !== null),
    ).toString();
    return request(`/api/campaigns/${id}/recipients${qs ? `?${qs}` : ''}`);
  },
  createCampaign: (payload) => request('/api/campaigns', { method: 'POST', body: payload }),
  updateCampaign: (id, payload) =>
    request(`/api/campaigns/${id}`, { method: 'PATCH', body: payload }),
  deleteCampaign: (id) => request(`/api/campaigns/${id}`, { method: 'DELETE' }),
  sendTestEmail: (payload) =>
    request('/api/campaigns/test-send', { method: 'POST', body: payload }),
  launchCampaign: (id, payload = {}) =>
    request(`/api/campaigns/${id}/launch`, { method: 'POST', body: payload }),
  pauseCampaign: (id) => request(`/api/campaigns/${id}/pause`, { method: 'POST' }),
  resumeCampaign: (id) => request(`/api/campaigns/${id}/resume`, { method: 'POST' }),
  cancelCampaign: (id) => request(`/api/campaigns/${id}/cancel`, { method: 'POST' }),
  retryFailedCampaign: (id) =>
    request(`/api/campaigns/${id}/retry-failed`, { method: 'POST' }),
  exportCampaignUrl: (id, type = 'all') =>
    `/api/campaigns/${id}/export?type=${encodeURIComponent(type)}`,
  campaignReportUrl: (id, format = 'html') =>
    `/api/campaigns/${id}/report?format=${encodeURIComponent(format)}`,

  // Settings
  getSettings: () => request('/api/settings'),
  updateSettings: (payload) => request('/api/settings', { method: 'PUT', body: payload }),
};

export { ApiError };
