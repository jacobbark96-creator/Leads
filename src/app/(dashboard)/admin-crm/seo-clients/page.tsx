'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabase';
import {
  Plus, Loader2, Link2, Copy, ExternalLink, Pencil, Trash2, KeyRound,
  Database, X, Check, Globe, Users, FileText, Send, Upload, ImageIcon,
} from 'lucide-react';
import toast from 'react-hot-toast';

type Integration = {
  id: string;
  seo_client_id: string;
  provider: string;
  label: string | null;
  status: string;
  last_synced_at: string | null;
  last_error?: string | null;
};

type SeoClient = {
  id: string;
  slug: string;
  name: string;
  company_name: string | null;
  contact_email: string | null;
  website: string | null;
  logo_url: string | null;
  accent_color: string | null;
  ingest_token: string;
  is_active: boolean;
  report_enabled: boolean;
  report_frequency: string;
  report_recipients: string[] | null;
  white_label_name: string | null;
  white_label_tagline: string | null;
  report_last_sent_at: string | null;
  created_at: string;
  integrations: Integration[];
};

const PROVIDERS: { key: string; label: string }[] = [
  { key: 'ga4', label: 'Google Analytics 4' },
  { key: 'google_ads', label: 'Google Ads' },
  { key: 'meta', label: 'Meta (Facebook / Instagram)' },
  { key: 'search_console', label: 'Google Search Console' },
  { key: 'rank_tracker', label: 'Rank Tracker' },
  { key: 'other', label: 'Other' },
];

const providerLabel = (key: string) => PROVIDERS.find((p) => p.key === key)?.label || key;

const emptyForm = {
  id: '',
  name: '',
  slug: '',
  company_name: '',
  contact_email: '',
  website: '',
  logo_url: '',
  accent_color: '#2563eb',
  password: '',
  is_active: true,
  white_label_name: '',
  white_label_tagline: '',
  report_enabled: false,
  report_frequency: 'monthly',
  report_recipients: '',
};

export default function SeoClientsPage() {
  const [clients, setClients] = useState<SeoClient[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState({ ...emptyForm });
  const [integrationsFor, setIntegrationsFor] = useState<SeoClient | null>(null);
  const [origin, setOrigin] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window !== 'undefined') setOrigin(window.location.origin);
  }, []);

  const authHeaders = useCallback(async () => {
    const { data: { session } } = await supabase.auth.getSession();
    return {
      'Content-Type': 'application/json',
      ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}),
    } as Record<string, string>;
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/seo/clients', { headers: await authHeaders(), cache: 'no-store' });
      if (!res.ok) throw new Error(await res.text());
      const json = await res.json();
      setClients(json.clients || []);
    } catch (err) {
      console.error(err);
      toast.error('Failed to load SEO clients');
    } finally {
      setLoading(false);
    }
  }, [authHeaders]);

  useEffect(() => {
    load();
  }, [load]);

  // Handle the redirect back from the Google OAuth consent screen.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const g = params.get('google');
    if (!g) return;

    const missing = params.get('missing');
    const why = params.get('why');
    if (g === 'connected') {
      if (missing) {
        if (why) console.error('[seo] google discovery failed:', why);
        toast(
          `Google connected — no data found for: ${missing.replace(/,/g, ', ')}${why ? ` — ${why}` : ''}`,
          { icon: '⚠️', duration: 20000 }
        );
      } else {
        toast.success('Google connected — data will sync shortly');
      }
      load();
    } else if (g === 'denied') {
      toast.error('Google connection cancelled');
    } else {
      toast.error(`Google connection failed (${g})`);
    }

    params.delete('google');
    params.delete('missing');
    params.delete('why');
    const qs = params.toString();
    window.history.replaceState({}, '', window.location.pathname + (qs ? `?${qs}` : ''));
  }, [load]);

  const openCreate = () => {
    setForm({ ...emptyForm });
    setFormOpen(true);
  };

  const openEdit = (c: SeoClient) => {
    setForm({
      id: c.id,
      name: c.name,
      slug: c.slug,
      company_name: c.company_name || '',
      contact_email: c.contact_email || '',
      website: c.website || '',
      logo_url: c.logo_url || '',
      accent_color: c.accent_color || '#2563eb',
      password: '',
      is_active: c.is_active,
      white_label_name: c.white_label_name || '',
      white_label_tagline: c.white_label_tagline || '',
      report_enabled: !!c.report_enabled,
      report_frequency: c.report_frequency || 'monthly',
      report_recipients: (c.report_recipients || []).join(', '),
    });
    setFormOpen(true);
  };

  const handleSave = async () => {
    if (!form.name.trim()) return toast.error('Name is required');
    setSaving(true);
    try {
      const headers = await authHeaders();
      const isEdit = !!form.id;
      const payload: Record<string, any> = {
        name: form.name.trim(),
        slug: form.slug.trim() || undefined,
        company_name: form.company_name || null,
        contact_email: form.contact_email || null,
        website: form.website || null,
        logo_url: form.logo_url || null,
        accent_color: form.accent_color || '#2563eb',
        is_active: form.is_active,
        white_label_name: form.white_label_name || null,
        white_label_tagline: form.white_label_tagline || null,
        report_enabled: form.report_enabled,
        report_frequency: form.report_frequency || 'monthly',
        report_recipients: form.report_recipients
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      };
      if (form.password) payload.password = form.password;
      if (isEdit) payload.id = form.id;

      const res = await fetch('/api/seo/clients', {
        method: isEdit ? 'PATCH' : 'POST',
        headers,
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Save failed');
      toast.success(isEdit ? 'Dashboard updated' : 'Dashboard created');
      setFormOpen(false);
      load();
    } catch (err: any) {
      toast.error(err.message || 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (c: SeoClient) => {
    if (!confirm(`Delete the dashboard for "${c.name}"? This also removes its data.`)) return;
    setBusyId(c.id);
    try {
      const res = await fetch(`/api/seo/clients?id=${c.id}`, { method: 'DELETE', headers: await authHeaders() });
      if (!res.ok) throw new Error((await res.json()).error || 'Delete failed');
      toast.success('Dashboard deleted');
      load();
    } catch (err: any) {
      toast.error(err.message || 'Delete failed');
    } finally {
      setBusyId(null);
    }
  };

  const handleSeed = async (c: SeoClient) => {
    setBusyId(c.id);
    try {
      const res = await fetch('/api/seo/seed', {
        method: 'POST',
        headers: await authHeaders(),
        body: JSON.stringify({ id: c.id }),
      });
      if (!res.ok) throw new Error((await res.json()).error || 'Seed failed');
      toast.success('Sample data generated');
    } catch (err: any) {
      toast.error(err.message || 'Seed failed');
    } finally {
      setBusyId(null);
    }
  };

  const copyLink = async (c: SeoClient) => {
    const url = `${origin || ''}/${c.slug}`;
    try {
      await navigator.clipboard.writeText(url);
      toast.success('Dashboard link copied');
    } catch {
      toast.error('Could not copy link');
    }
  };

  const handleSendReport = async (c: SeoClient) => {
    const recipients = (c.report_recipients || []).filter(Boolean);
    const toLabel = recipients.length ? recipients.join(', ') : c.contact_email || 'no recipients set';
    if (!confirm(`Email the white-label report for "${c.name}" to ${toLabel}?`)) return;
    setBusyId(c.id);
    try {
      const res = await fetch('/api/seo/report', {
        method: 'POST',
        headers: await authHeaders(),
        body: JSON.stringify({ id: c.id }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Send failed');
      toast.success(`Report sent${json.sent?.length ? ` to ${json.sent.join(', ')}` : ''}`);
      load();
    } catch (err: any) {
      toast.error(err.message || 'Send failed');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-gray-100">
        <div>
          <h1 className="text-lg font-black tracking-tight text-gray-900 flex items-center gap-2">
            <Globe className="w-5 h-5 text-blue-600" />
            SEO Client Dashboards
          </h1>
          <p className="text-xs font-medium text-gray-500 mt-1">
            Give each client a private link + password. Link their analytics & ad accounts, and their dashboard updates live.
          </p>
        </div>
        <button
          onClick={openCreate}
          className="inline-flex items-center gap-2 px-4 py-2.5 bg-gray-900 text-white rounded-xl text-xs font-bold hover:bg-black transition-colors shadow-sm shrink-0"
        >
          <Plus className="w-4 h-4" />
          New Dashboard
        </button>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-24">
          <Loader2 className="w-6 h-6 animate-spin text-gray-400" />
        </div>
      ) : clients.length === 0 ? (
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-12 text-center">
          <div className="w-12 h-12 rounded-2xl bg-gray-50 flex items-center justify-center mx-auto mb-4">
            <Users className="w-5 h-5 text-gray-300" />
          </div>
          <h3 className="text-sm font-black text-gray-900 mb-1">No dashboards yet</h3>
          <p className="text-xs text-gray-500 mb-5">Create your first client dashboard to get started.</p>
          <button onClick={openCreate} className="inline-flex items-center gap-2 px-4 py-2 bg-gray-900 text-white rounded-xl text-xs font-bold">
            <Plus className="w-4 h-4" /> New Dashboard
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {clients.map((c) => (
            <div key={c.id} className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 flex flex-col">
              <div className="flex items-start gap-3">
                <div
                  className="w-10 h-10 rounded-xl flex items-center justify-center text-white text-sm font-black shrink-0 overflow-hidden"
                  style={{ backgroundColor: c.accent_color || '#2563eb' }}
                >
                  {c.logo_url ? (
                    <img src={c.logo_url} alt={c.name} className="w-full h-full object-contain bg-white" />
                  ) : (
                    c.name.charAt(0).toUpperCase()
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-black text-gray-900 truncate">{c.name}</h3>
                    {!c.is_active && (
                      <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-gray-100 text-gray-500 uppercase">Inactive</span>
                    )}
                  </div>
                  {c.company_name && <p className="text-[11px] font-medium text-gray-400 truncate">{c.company_name}</p>}
                </div>
              </div>

              <button
                onClick={() => copyLink(c)}
                className="mt-3 flex items-center gap-2 px-3 py-2 bg-gray-50 rounded-xl border border-gray-100 hover:border-gray-200 transition-colors group"
              >
                <Link2 className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                <span className="text-[11px] font-bold text-gray-700 truncate flex-1 text-left">
                  {(origin || '').replace(/^https?:\/\//, '')}/{c.slug}
                </span>
                <Copy className="w-3.5 h-3.5 text-gray-400 group-hover:text-gray-700 shrink-0" />
              </button>

              <div className="flex flex-wrap gap-1.5 mt-3">
                {c.integrations.length ? (
                  c.integrations.map((i) => (
                    <span
                      key={i.id}
                      title={i.last_error || undefined}
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold ${
                        i.status === 'connected'
                          ? 'bg-emerald-50 text-emerald-600'
                          : i.status === 'error'
                          ? 'bg-red-50 text-red-600'
                          : 'bg-gray-100 text-gray-500'
                      }`}
                    >
                      <span className={`w-1.5 h-1.5 rounded-full ${i.status === 'connected' ? 'bg-emerald-500' : i.status === 'error' ? 'bg-red-500' : 'bg-gray-400'}`} />
                      {i.label || providerLabel(i.provider)}
                    </span>
                  ))
                ) : (
                  <span className="text-[10px] font-semibold text-gray-300">No integrations linked</span>
                )}
              </div>

              {c.report_enabled && (
                <div className="flex items-center gap-1.5 mt-3 text-[10px] font-bold text-gray-400">
                  <FileText className="w-3 h-3 text-gray-300" />
                  <span className="capitalize">{c.report_frequency}</span> report
                  <span className="text-gray-300">·</span>
                  <span className="truncate">
                    {c.report_last_sent_at
                      ? `last sent ${new Date(c.report_last_sent_at).toLocaleDateString()}`
                      : 'not sent yet'}
                  </span>
                </div>
              )}

              <div className="flex flex-wrap gap-1.5 mt-4 pt-4 border-t border-gray-50">
                <ActionBtn onClick={() => window.open(`/${c.slug}`, '_blank')} icon={ExternalLink} label="View" />
                <ActionBtn onClick={() => setIntegrationsFor(c)} icon={KeyRound} label="API Keys" />
                <ActionBtn onClick={() => openEdit(c)} icon={Pencil} label="Edit" />
                <ActionBtn
                  onClick={() => window.open(`/${c.slug}/report`, '_blank')}
                  icon={FileText}
                  label="PDF report"
                />
                <ActionBtn
                  onClick={() => handleSendReport(c)}
                  icon={Send}
                  label="Send report"
                  busy={busyId === c.id}
                />
                <ActionBtn
                  onClick={() => handleSeed(c)}
                  icon={Database}
                  label="Sample data"
                  busy={busyId === c.id}
                />
                <button
                  onClick={() => handleDelete(c)}
                  disabled={busyId === c.id}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[10px] font-bold text-red-500 hover:bg-red-50 transition-colors disabled:opacity-50"
                >
                  <Trash2 className="w-3 h-3" /> Delete
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {formOpen && (
        <ClientFormModal
          form={form}
          setForm={setForm}
          saving={saving}
          onClose={() => setFormOpen(false)}
          onSave={handleSave}
        />
      )}

      {integrationsFor && (
        <IntegrationsModal
          client={integrationsFor}
          onClose={() => setIntegrationsFor(null)}
          onChanged={() => {
            load();
          }}
          authHeaders={authHeaders}
        />
      )}
    </div>
  );
}

function ActionBtn({ onClick, icon: Icon, label, busy }: { onClick: () => void; icon: any; label: string; busy?: boolean }) {
  return (
    <button
      onClick={onClick}
      disabled={busy}
      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[10px] font-bold text-gray-600 hover:bg-gray-50 transition-colors disabled:opacity-50"
    >
      {busy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Icon className="w-3 h-3" />}
      {label}
    </button>
  );
}

function ClientFormModal({
  form, setForm, saving, onClose, onSave,
}: {
  form: typeof emptyForm;
  setForm: (f: typeof emptyForm) => void;
  saving: boolean;
  onClose: () => void;
  onSave: () => void;
}) {
  const isEdit = !!form.id;
  const set = (k: keyof typeof emptyForm, v: any) => setForm({ ...form, [k]: v });
  const [uploadingLogo, setUploadingLogo] = useState(false);

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setUploadingLogo(true);
      const ext = file.name.split('.').pop() || 'png';
      const path = `seo-logos/${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;
      const { error } = await supabase.storage.from('profile_photos').upload(path, file);
      if (error) throw error;
      const { data: { publicUrl } } = supabase.storage.from('profile_photos').getPublicUrl(path);
      set('logo_url', publicUrl);
      toast.success('Logo uploaded');
    } catch (err: any) {
      toast.error(err.message || 'Upload failed');
    } finally {
      setUploadingLogo(false);
      e.target.value = '';
    }
  };

  return (
    <Overlay onClose={onClose}>
      <div className="bg-white rounded-2xl border border-gray-100 shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100 sticky top-0 bg-white">
          <h2 className="text-sm font-black text-gray-900">{isEdit ? 'Edit dashboard' : 'New dashboard'}</h2>
          <button onClick={onClose} className="p-1.5 text-gray-400 hover:text-gray-700"><X className="w-4 h-4" /></button>
        </div>

        <div className="p-6 space-y-4">
          <Field label="Client name" required>
            <input value={form.name} onChange={(e) => set('name', e.target.value)} placeholder="Close & Cooper" className={inputCls} />
          </Field>

          <Field label="Custom link" hint="Leave blank to auto-generate from the name">
            <div className="flex items-center">
              <span className="px-3 py-2.5 bg-gray-100 border border-r-0 border-gray-200 rounded-l-xl text-xs font-bold text-gray-400">/</span>
              <input
                value={form.slug}
                onChange={(e) => set('slug', e.target.value)}
                placeholder="closecooper"
                className={`${inputCls} rounded-l-none`}
              />
            </div>
          </Field>

          <div className="grid grid-cols-2 gap-4">
            <Field label="Company name">
              <input value={form.company_name} onChange={(e) => set('company_name', e.target.value)} className={inputCls} />
            </Field>
            <Field label="Contact email">
              <input value={form.contact_email} onChange={(e) => set('contact_email', e.target.value)} className={inputCls} />
            </Field>
          </div>

          <Field label="Website">
            <input value={form.website} onChange={(e) => set('website', e.target.value)} placeholder="https://..." className={inputCls} />
          </Field>

          <Field label="Logo" hint="Upload an image, or paste a direct image URL (ending .png/.jpg/.svg). A Facebook/Google page link won't work.">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-xl border border-gray-200 bg-gray-50 flex items-center justify-center overflow-hidden shrink-0">
                {form.logo_url ? (
                  <img src={form.logo_url} alt="Logo preview" className="w-full h-full object-contain bg-white" />
                ) : (
                  <ImageIcon className="w-4 h-4 text-gray-300" />
                )}
              </div>
              <div className="flex-1 min-w-0 flex gap-2">
                <input value={form.logo_url} onChange={(e) => set('logo_url', e.target.value)} placeholder="https://..." className={inputCls} />
                <label className="cursor-pointer shrink-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold text-gray-600 border border-gray-200 hover:bg-gray-50">
                  {uploadingLogo ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                  Upload
                  <input type="file" accept="image/*" className="hidden" onChange={handleLogoUpload} />
                </label>
              </div>
            </div>
          </Field>

          <div className="grid grid-cols-2 gap-4">
            <Field label="Accent colour">
              <div className="flex items-center gap-2">
                <input type="color" value={form.accent_color} onChange={(e) => set('accent_color', e.target.value)} className="w-10 h-10 rounded-lg border border-gray-200 cursor-pointer" />
                <input value={form.accent_color} onChange={(e) => set('accent_color', e.target.value)} className={inputCls} />
              </div>
            </Field>
            <Field label="Password" hint={isEdit ? 'Leave blank to keep current' : 'Default: Admin123'}>
              <input
                type="text"
                value={form.password}
                onChange={(e) => set('password', e.target.value)}
                placeholder={isEdit ? '••••••••' : 'Admin123'}
                className={inputCls}
              />
            </Field>
          </div>

          <label className="flex items-center gap-2 cursor-pointer">
            <input type="checkbox" checked={form.is_active} onChange={(e) => set('is_active', e.target.checked)} className="w-4 h-4 rounded" />
            <span className="text-xs font-bold text-gray-700">Active (accessible)</span>
          </label>

          <div className="pt-4 border-t border-gray-100 space-y-4">
            <div>
              <h3 className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">White-label report</h3>
              <p className="text-[11px] font-medium text-gray-400 mt-0.5">Branding used on the PDF export & email summary.</p>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <Field label="Brand name" hint="Defaults to client name">
                <input value={form.white_label_name} onChange={(e) => set('white_label_name', e.target.value)} placeholder={form.name || 'Brand'} className={inputCls} />
              </Field>
              <Field label="Tagline">
                <input value={form.white_label_tagline} onChange={(e) => set('white_label_tagline', e.target.value)} placeholder="SEO Performance Report" className={inputCls} />
              </Field>
            </div>

            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={form.report_enabled} onChange={(e) => set('report_enabled', e.target.checked)} className="w-4 h-4 rounded" />
              <span className="text-xs font-bold text-gray-700">Email the report automatically</span>
            </label>

            <Field label="Frequency">
              <select
                value={form.report_frequency}
                onChange={(e) => set('report_frequency', e.target.value)}
                className={inputCls}
                disabled={!form.report_enabled}
              >
                <option value="weekly">Weekly</option>
                <option value="monthly">Monthly</option>
                <option value="quarterly">Quarterly</option>
              </select>
            </Field>

            <Field label="Recipients" hint="Comma-separated emails">
              <input
                value={form.report_recipients}
                onChange={(e) => set('report_recipients', e.target.value)}
                placeholder="client@example.com, you@agency.com"
                className={inputCls}
                disabled={!form.report_enabled}
              />
            </Field>
          </div>
        </div>

        <div className="flex justify-end gap-2 px-6 py-4 border-t border-gray-100 sticky bottom-0 bg-white">
          <button onClick={onClose} className="px-4 py-2.5 rounded-xl text-xs font-bold text-gray-600 hover:bg-gray-50">Cancel</button>
          <button
            onClick={onSave}
            disabled={saving}
            className="inline-flex items-center gap-2 px-5 py-2.5 bg-gray-900 text-white rounded-xl text-xs font-bold hover:bg-black disabled:opacity-50"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
            {isEdit ? 'Save changes' : 'Create dashboard'}
          </button>
        </div>
      </div>
    </Overlay>
  );
}

function IntegrationsModal({
  client, onClose, onChanged, authHeaders,
}: {
  client: SeoClient;
  onClose: () => void;
  onChanged: () => void;
  authHeaders: () => Promise<Record<string, string>>;
}) {
  const existing = useMemo(() => {
    const map: Record<string, Integration> = {};
    for (const i of client.integrations) map[i.provider] = i;
    return map;
  }, [client]);

  return (
    <Overlay onClose={onClose}>
      <div className="bg-white rounded-2xl border border-gray-100 shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100 sticky top-0 bg-white">
          <div>
            <h2 className="text-sm font-black text-gray-900">API keys</h2>
            <p className="text-[11px] font-medium text-gray-400">{client.name}</p>
          </div>
          <button onClick={onClose} className="p-1.5 text-gray-400 hover:text-gray-700"><X className="w-4 h-4" /></button>
        </div>

        <div className="p-6 space-y-3">
          <ConnectGoogleButton clientId={client.id} authHeaders={authHeaders} />
          <GooglePropertyPicker clientId={client.id} authHeaders={authHeaders} onChanged={onChanged} />
          {PROVIDERS.map((p) => (
            <ProviderRow
              key={p.key}
              providerKey={p.key}
              providerLabel={p.label}
              clientId={client.id}
              integration={existing[p.key]}
              authHeaders={authHeaders}
              onChanged={onChanged}
            />
          ))}
        </div>

        <div className="px-6 py-4 border-t border-gray-100 bg-gray-50/50">
          <p className="text-[10px] font-semibold text-gray-400 leading-relaxed">
            Credentials are stored against this client only and are never sent to the browser dashboard.
            Link the real APIs here, or push metrics in via the ingest endpoint.
          </p>
        </div>
      </div>
    </Overlay>
  );
}

function ConnectGoogleButton({
  clientId, authHeaders,
}: {
  clientId: string;
  authHeaders: () => Promise<Record<string, string>>;
}) {
  const [busy, setBusy] = useState(false);

  const connect = async () => {
    setBusy(true);
    try {
      const res = await fetch('/api/seo/oauth/google/start', {
        method: 'POST',
        headers: await authHeaders(),
        body: JSON.stringify({ seo_client_id: clientId }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to start connection');
      window.location.href = json.url;
    } catch (err: any) {
      toast.error(err.message || 'Failed to start Google connection');
      setBusy(false);
    }
  };

  return (
    <div className="flex items-center justify-between gap-3 p-3 rounded-xl border border-blue-100 bg-blue-50/50">
      <div className="min-w-0">
        <div className="text-xs font-bold text-gray-900">Google Analytics 4 + Search Console</div>
        <div className="text-[10px] text-gray-500 leading-snug">
          Connect once — traffic, clicks and keyword rankings then refresh automatically each day.
        </div>
      </div>
      <button
        onClick={connect}
        disabled={busy}
        className="shrink-0 inline-flex items-center gap-1.5 px-3 py-2 bg-blue-600 text-white rounded-lg text-[11px] font-bold hover:bg-blue-700 disabled:opacity-50"
      >
        {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Link2 className="w-3.5 h-3.5" />}
        Connect
      </button>
    </div>
  );
}

function GooglePropertyPicker({
  clientId, authHeaders, onChanged,
}: {
  clientId: string;
  authHeaders: () => Promise<Record<string, string>>;
  onChanged: () => void;
}) {
  const [loading, setLoading] = useState(true);
  const [notConnected, setNotConnected] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ga4, setGa4] = useState<{ selected: string | null; options: any[]; reason: string | null }>({
    selected: null, options: [], reason: null,
  });
  const [gsc, setGsc] = useState<{ selected: string | null; options: any[]; reason: string | null }>({
    selected: null, options: [], reason: null,
  });
  const [savingKey, setSavingKey] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    setNotConnected(false);
    try {
      const res = await fetch(
        `/api/seo/integrations/google-properties?clientId=${encodeURIComponent(clientId)}`,
        { headers: await authHeaders(), cache: 'no-store' }
      );
      const json = await res.json().catch(() => ({}));
      if (res.status === 400) {
        // Google simply isn't linked yet — the Connect button covers that case.
        setNotConnected(true);
        return;
      }
      if (!res.ok) throw new Error(json.error || 'Failed to load Google properties');
      setGa4({
        selected: json.ga4?.selected ?? null,
        options: json.ga4?.options ?? [],
        reason: json.ga4?.reason ?? null,
      });
      setGsc({
        selected: json.gsc?.selected ?? null,
        options: json.gsc?.options ?? [],
        reason: json.gsc?.reason ?? null,
      });
    } catch (err: any) {
      setError(err.message || 'Failed to load Google properties');
    } finally {
      setLoading(false);
    }
  }, [clientId, authHeaders]);

  useEffect(() => {
    load();
  }, [load]);

  const save = async (provider: 'ga4' | 'search_console', value: string) => {
    if (!value) return;
    setSavingKey(provider);
    try {
      const res = await fetch('/api/seo/integrations/google-properties', {
        method: 'POST',
        headers: await authHeaders(),
        body: JSON.stringify({ seo_client_id: clientId, provider, value }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Failed to save selection');
      if (provider === 'ga4') setGa4((s) => ({ ...s, selected: value }));
      else setGsc((s) => ({ ...s, selected: value }));
      toast.success(provider === 'ga4' ? 'GA4 property updated' : 'Search Console site updated');
      onChanged();
    } catch (err: any) {
      toast.error(err.message || 'Failed to save selection');
    } finally {
      setSavingKey(null);
    }
  };

  if (notConnected) return null;

  if (loading) {
    return (
      <div className="flex items-center gap-2 px-1 text-[10px] font-semibold text-gray-400">
        <Loader2 className="w-3 h-3 animate-spin" /> Loading Google properties…
      </div>
    );
  }

  const rows: {
    key: 'ga4' | 'search_console';
    label: string;
    state: { selected: string | null; options: any[]; reason: string | null };
    placeholder: string;
  }[] = [
    { key: 'ga4', label: 'GA4 property', state: ga4, placeholder: 'Select a GA4 property…' },
    { key: 'search_console', label: 'Search Console site', state: gsc, placeholder: 'Select a Search Console site…' },
  ];

  return (
    <div className="border border-gray-100 rounded-xl p-4 space-y-3 bg-gray-50/50">
      <div className="flex items-center justify-between">
        <div>
          <div className="text-[10px] font-bold text-gray-500 uppercase tracking-wider">Data source</div>
          <div className="text-[10px] text-gray-400">Choose which property &amp; site this dashboard reports on.</div>
        </div>
        {error && <div className="text-[10px] font-semibold text-red-500 text-right max-w-[50%]">{error}</div>}
      </div>

      {rows.map((r) => {
        const empty = r.state.options.length === 0;
        return (
          <div key={r.key}>
            <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">{r.label}</label>
            <div className="flex items-center gap-2 mt-1">
              <select
                value={r.state.selected || ''}
                onChange={(e) => save(r.key, e.target.value)}
                disabled={empty || savingKey === r.key}
                className={inputCls}
              >
                <option value="">{empty ? r.state.reason || 'Nothing available' : r.placeholder}</option>
                {r.state.options.map((o) => {
                  const value = r.key === 'ga4' ? o.id : o.siteUrl;
                  const text = r.key === 'ga4' ? o.label || o.name || o.id : o.siteUrl;
                  return (
                    <option key={value} value={value}>
                      {text}
                    </option>
                  );
                })}
              </select>
              {savingKey === r.key && <Loader2 className="w-3.5 h-3.5 animate-spin text-gray-400 shrink-0" />}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function ProviderRow({
  providerKey, providerLabel, clientId, integration, authHeaders, onChanged,
}: {
  providerKey: string;
  providerLabel: string;
  clientId: string;
  integration?: Integration;
  authHeaders: () => Promise<Record<string, string>>;
  onChanged: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [label, setLabel] = useState(integration?.label || '');
  const [creds, setCreds] = useState('');
  const [saving, setSaving] = useState(false);
  const connected = integration?.status === 'connected';

  const connect = async () => {
    let parsed: any = {};
    if (creds.trim()) {
      try {
        parsed = JSON.parse(creds);
      } catch {
        toast.error('Credentials must be valid JSON');
        return;
      }
    }
    setSaving(true);
    try {
      const res = await fetch('/api/seo/integrations', {
        method: 'POST',
        headers: await authHeaders(),
        body: JSON.stringify({
          seo_client_id: clientId,
          provider: providerKey,
          label: label || providerLabel,
          credentials: parsed,
          status: 'connected',
        }),
      });
      if (!res.ok) throw new Error((await res.json()).error || 'Failed');
      toast.success(`${providerLabel} connected`);
      setOpen(false);
      onChanged();
    } catch (err: any) {
      toast.error(err.message || 'Failed');
    } finally {
      setSaving(false);
    }
  };

  const disconnect = async () => {
    setSaving(true);
    try {
      const res = await fetch(
        `/api/seo/integrations?clientId=${clientId}&provider=${providerKey}`,
        { method: 'DELETE', headers: await authHeaders() }
      );
      if (!res.ok) throw new Error((await res.json()).error || 'Failed');
      toast.success(`${providerLabel} disconnected`);
      onChanged();
    } catch (err: any) {
      toast.error(err.message || 'Failed');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="border border-gray-100 rounded-xl overflow-hidden">
      <button
        onClick={() => setOpen(!open)}
        className="w-full flex items-center justify-between px-4 py-3 hover:bg-gray-50 transition-colors"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <span className={`w-2 h-2 rounded-full shrink-0 ${connected ? 'bg-emerald-500' : integration?.status === 'error' ? 'bg-red-500' : 'bg-gray-300'}`} />
          <div className="min-w-0 text-left">
            <span className="text-xs font-bold text-gray-800">{providerLabel}</span>
            {!connected && integration?.last_error && (
              <p className="text-[10px] font-semibold text-red-500 truncate max-w-[260px]" title={integration.last_error}>
                {integration.last_error}
              </p>
            )}
          </div>
        </div>
        <span className={`text-[10px] font-bold uppercase tracking-wider ${integration?.status === 'error' ? 'text-red-500' : 'text-gray-400'}`}>
          {connected ? 'Connected' : integration?.status === 'error' ? 'Error' : 'Not linked'}
        </span>
      </button>

      {open && (
        <div className="px-4 pb-4 space-y-3 border-t border-gray-50 pt-3">
          <div>
            <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">Display label</label>
            <input
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder={providerLabel}
              className={inputCls}
            />
          </div>
          <div>
            <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">
              Credentials (JSON)
            </label>
            <textarea
              value={creds}
              onChange={(e) => setCreds(e.target.value)}
              rows={4}
              placeholder='{ "api_key": "...", "account_id": "..." }'
              className={`${inputCls} font-mono text-[11px] resize-none`}
            />
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={connect}
              disabled={saving}
              className="inline-flex items-center gap-2 px-4 py-2 bg-gray-900 text-white rounded-lg text-[11px] font-bold hover:bg-black disabled:opacity-50"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
              {connected ? 'Update' : 'Connect'}
            </button>
            {connected && (
              <button
                onClick={disconnect}
                disabled={saving}
                className="inline-flex items-center gap-2 px-4 py-2 text-red-500 rounded-lg text-[11px] font-bold hover:bg-red-50 disabled:opacity-50"
              >
                Disconnect
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function Overlay({ children, onClose }: { children: React.ReactNode; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/30 backdrop-blur-sm" onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} className="w-full max-w-lg flex justify-center">
        {children}
      </div>
    </div>
  );
}

function Field({ label, hint, required, children }: { label: string; hint?: string; required?: boolean; children: React.ReactNode }) {
  return (
    <div>
      <label className="flex items-center gap-1 text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-1.5">
        {label}
        {required && <span className="text-red-400">*</span>}
        {hint && <span className="text-gray-300 font-medium normal-case tracking-normal">· {hint}</span>}
      </label>
      {children}
    </div>
  );
}

const inputCls =
  'w-full px-3 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs font-medium text-gray-900 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-gray-900/10 focus:border-gray-300';
