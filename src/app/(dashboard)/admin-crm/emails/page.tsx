"use client";

import React, { useState, useEffect } from 'react';
import { Mail, Plus, Save, Trash2, Edit2, Check, X, FileText, Send, Clock, Image as ImageIcon, MessageSquare } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import toast from 'react-hot-toast';
import dynamic from 'next/dynamic';
import { ImageHostingModal } from '@/components/ImageHostingModal';
import { CustomHtmlEmailModal } from '@/components/CustomHtmlEmailModal';
import 'react-quill-new/dist/quill.snow.css';

// Force rebuild with react-quill-new
const ReactQuill = dynamic(() => import('react-quill-new'), { ssr: false });

interface Template {
  id: string;
  name: string;
  subject: string;
  body: string;
  type: 'request_bills' | 'chase_bills' | 'intro' | 'follow' | 'chase' | 'custom';
  created_at: string;
}

type TabId = 'request_bills' | 'chase_bills' | 'intro' | 'follow' | 'chase' | 'custom' | 'residential_sms';

interface SmsTemplate {
  id: string;
  name: string;
  body: string;
  type: string;
  is_active: boolean;
  created_at: string;
}

// Rough segment calculator for the phone preview. £ and other non-ASCII symbols
// force UCS-2 (70 chars/segment), plain ASCII uses GSM-7 (160 chars/segment).
function smsSegmentInfo(text: string) {
  const unicode = /[^\x00-\x7F]/.test(text);
  const single = unicode ? 70 : 160;
  const multi = unicode ? 67 : 153;
  const length = text.length;
  const segments = length === 0 ? 1 : (length <= single ? 1 : Math.ceil(length / multi));
  return { length, segments, unicode };
}

export default function EmailsPage() {
  const [activeTab, setActiveTab] = useState<TabId>('request_bills');
  const [templates, setTemplates] = useState<Template[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<Partial<Template>>({});
  const [showImageHosting, setShowImageHosting] = useState(false);
  const [showSendCustomEmail, setShowSendCustomEmail] = useState(false);

  // Residential SMS
  const [smsTemplates, setSmsTemplates] = useState<SmsTemplate[]>([]);
  const [smsEditingId, setSmsEditingId] = useState<string | null>(null);
  const [smsEditForm, setSmsEditForm] = useState<Partial<SmsTemplate>>({});
  const [companyNumber, setCompanyNumber] = useState('');
  const [autotextEnabled, setAutotextEnabled] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);

  useEffect(() => {
    fetchTemplates();
    fetchSmsData();
  }, []);

  const fetchSmsData = async () => {
    try {
      const { data: sms } = await supabase
        .from('sms_templates')
        .select('*')
        .order('created_at', { ascending: false });
      setSmsTemplates(sms || []);

      const { data: settings } = await supabase
        .from('system_settings')
        .select('key, value')
        .in('key', ['company_sms_number', 'residential_autotext_enabled']);
      const map: Record<string, string> = {};
      (settings || []).forEach((s: any) => { map[s.key] = s.value; });
      setCompanyNumber(map['company_sms_number'] || '');
      setAutotextEnabled(map['residential_autotext_enabled'] === 'true');
    } catch (error: any) {
      toast.error('Failed to load SMS settings: ' + error.message);
    }
  };

  const saveResidentialSettings = async () => {
    try {
      setSavingSettings(true);
      const { error } = await supabase.from('system_settings').upsert([
        { key: 'company_sms_number', value: companyNumber, updated_at: new Date().toISOString() },
        { key: 'residential_autotext_enabled', value: autotextEnabled ? 'true' : 'false', updated_at: new Date().toISOString() },
      ]);
      if (error) throw error;
      toast.success('Settings saved!');
    } catch (error: any) {
      toast.error('Failed to save settings: ' + error.message);
    } finally {
      setSavingSettings(false);
    }
  };

  const handleCreateSmsTemplate = async () => {
    const newTemplate = {
      name: 'New SMS Template',
      body: 'Hi {first_name}, thanks for your enquiry with Open Energy Services. One of our advisors will call you shortly. To opt out, reply STOP.',
      type: 'residential_welcome',
      is_active: true
    };
    try {
      const { data, error } = await supabase
        .from('sms_templates')
        .insert([newTemplate])
        .select()
        .single();
      if (error) throw error;
      setSmsTemplates([data, ...smsTemplates]);
      setSmsEditingId(data.id);
      setSmsEditForm(data);
      toast.success('SMS template created!');
    } catch (error: any) {
      toast.error('Failed to create template: ' + error.message);
    }
  };

  const handleSaveSmsTemplate = async (id: string) => {
    try {
      const { error } = await supabase
        .from('sms_templates')
        .update({
          name: smsEditForm.name,
          body: smsEditForm.body,
          is_active: smsEditForm.is_active,
        })
        .eq('id', id);
      if (error) throw error;
      setSmsTemplates(smsTemplates.map(t => t.id === id ? { ...t, ...smsEditForm } as SmsTemplate : t));
      setSmsEditingId(null);
      toast.success('Template saved!');
    } catch (error: any) {
      toast.error('Failed to save: ' + error.message);
    }
  };

  const handleDeleteSmsTemplate = async (id: string) => {
    if (!confirm('Are you sure you want to delete this SMS template?')) return;
    try {
      const { error } = await supabase.from('sms_templates').delete().eq('id', id);
      if (error) throw error;
      setSmsTemplates(smsTemplates.filter(t => t.id !== id));
      toast.success('Template deleted');
    } catch (error: any) {
      toast.error('Failed to delete: ' + error.message);
    }
  };

  const fetchTemplates = async () => {
    try {
      setLoading(true);
      const { data, error } = await supabase
        .from('email_templates')
        .select('*')
        .order('created_at', { ascending: false });

      if (error) throw error;
      setTemplates(data || []);
    } catch (error: any) {
      toast.error('Failed to load templates: ' + error.message);
    } finally {
      setLoading(false);
    }
  };

  const handleCreateTemplate = async () => {
    const newTemplate = {
      name: 'New Template',
      subject: 'New Subject',
      body: 'Type your message here...',
      type: activeTab
    };

    try {
      const { data, error } = await supabase
        .from('email_templates')
        .insert([newTemplate])
        .select()
        .single();

      if (error) throw error;
      setTemplates([data, ...templates]);
      setEditingId(data.id);
      setEditForm(data);
      toast.success('Template created!');
    } catch (error: any) {
      toast.error('Failed to create template: ' + error.message);
    }
  };

  const handleSave = async (id: string) => {
    try {
      const { error } = await supabase
        .from('email_templates')
        .update({
          name: editForm.name,
          subject: editForm.subject,
          body: editForm.body,
          type: editForm.type
        })
        .eq('id', id);

      if (error) throw error;
      
      setTemplates(templates.map(t => t.id === id ? { ...t, ...editForm } as Template : t));
      setEditingId(null);
      toast.success('Template saved!');
    } catch (error: any) {
      toast.error('Failed to save: ' + error.message);
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Are you sure you want to delete this template?')) return;

    try {
      const { error } = await supabase
        .from('email_templates')
        .delete()
        .eq('id', id);

      if (error) throw error;
      setTemplates(templates.filter(t => t.id !== id));
      toast.success('Template deleted');
    } catch (error: any) {
      toast.error('Failed to delete: ' + error.message);
    }
  };

  const filteredTemplates = templates.filter(t => t.type === activeTab);

  const quillModules = {
    toolbar: [
      [{ 'header': [1, 2, false] }],
      ['bold', 'italic', 'underline', 'strike', 'blockquote'],
      [{ 'list': 'ordered' }, { 'list': 'bullet' }, { 'indent': '-1' }, { 'indent': '+1' }],
      ['link', 'image'],
      ['clean']
    ],
  };

  const quillFormats = [
    'header',
    'bold', 'italic', 'underline', 'strike', 'blockquote',
    'list', 'indent',
    'link', 'image'
  ];

  return (
    <div className="p-6">
      <div className="flex justify-between items-center mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Communications</h1>
          <p className="text-gray-500 text-sm">Manage email templates and the residential lead text message.</p>
        </div>
        {activeTab !== 'residential_sms' && (
        <div className="flex items-center gap-3">
          <button 
            onClick={() => setShowSendCustomEmail(true)}
            className="bg-white hover:bg-gray-50 text-gray-700 border border-gray-200 px-4 py-2 rounded-lg flex items-center gap-2 transition-colors font-medium shadow-sm"
          >
            <Send className="w-4 h-4 text-blue-500" /> Send Email
          </button>
          <button 
            onClick={() => setShowImageHosting(true)}
            className="bg-white hover:bg-gray-50 text-gray-700 border border-gray-200 px-4 py-2 rounded-lg flex items-center gap-2 transition-colors font-medium shadow-sm"
          >
            <ImageIcon className="w-4 h-4 text-blue-500" /> Image Hosting
          </button>
          <button 
            onClick={handleCreateTemplate}
            className="bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded-lg flex items-center gap-2 transition-colors font-medium shadow-sm"
          >
            <Plus className="w-4 h-4" /> Create Template
          </button>
        </div>
        )}
      </div>

      <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden">
        <div className="flex border-b border-gray-200 bg-gray-50/50 overflow-x-auto custom-scrollbar">
          {[
            { id: 'request_bills', label: 'Request Bills', icon: FileText },
            { id: 'chase_bills', label: 'Chase Bills', icon: Clock },
            { id: 'intro', label: 'BD: Intro', icon: Send },
            { id: 'follow', label: 'BD: Follow Up', icon: Mail },
            { id: 'chase', label: 'BD: Chase Up', icon: Clock },
            { id: 'custom', label: 'Custom', icon: Mail },
            { id: 'residential_sms', label: 'Residential SMS', icon: MessageSquare }
          ].map(tab => (
            <button
              key={tab.id}
              onClick={() => {
                setActiveTab(tab.id as any);
                setEditingId(null);
              }}
              className={`flex items-center gap-2 px-6 py-4 text-sm font-medium transition-colors relative whitespace-nowrap ${
                activeTab === tab.id 
                ? 'text-blue-600 bg-white border-r border-l first:border-l-0 border-gray-200' 
                : 'text-gray-500 hover:text-gray-700 hover:bg-gray-100/50'
              }`}
            >
              <tab.icon className={`w-4 h-4 ${activeTab === tab.id ? 'text-blue-600' : 'text-gray-400'}`} />
              {tab.label}
              {activeTab === tab.id && (
                <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-blue-600" />
              )}
            </button>
          ))}
        </div>

        <div className="p-6">
          {activeTab === 'residential_sms' ? (
            <div>
              {/* Sender + automation */}
              <div className="mb-6 border border-gray-200 rounded-xl p-5 bg-gray-50/40">
                <h3 className="font-bold text-gray-900 mb-1">Residential lead text — sender &amp; automation</h3>
                <p className="text-xs text-gray-500 mb-4">
                  When a new residential lead is received, the active template below is sent automatically from this number.
                  Replies are logged in the lead&apos;s notes.
                </p>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-1">Company SMS Number</label>
                    <input
                      className="w-full text-sm border-gray-200 rounded-lg focus:ring-blue-500 focus:border-blue-500"
                      value={companyNumber}
                      onChange={e => setCompanyNumber(e.target.value)}
                      placeholder="+447..."
                    />
                  </div>
                  <div className="flex items-end">
                    <label className="flex items-center gap-2 text-sm font-medium text-gray-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={autotextEnabled}
                        onChange={e => setAutotextEnabled(e.target.checked)}
                        className="rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                      />
                      Automatically text new residential leads
                    </label>
                  </div>
                </div>
                <button
                  onClick={saveResidentialSettings}
                  disabled={savingSettings}
                  className="mt-4 bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white px-4 py-2 rounded-lg flex items-center gap-2 transition-colors font-medium shadow-sm"
                >
                  <Save className="w-4 h-4" /> {savingSettings ? 'Saving...' : 'Save Settings'}
                </button>
              </div>

              {/* Templates */}
              <div className="flex items-center justify-between mb-3">
                <h3 className="font-bold text-gray-900">Residential SMS templates</h3>
                <button
                  onClick={handleCreateSmsTemplate}
                  className="bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded-lg flex items-center gap-2 transition-colors font-medium shadow-sm"
                >
                  <Plus className="w-4 h-4" /> New Template
                </button>
              </div>

              {smsTemplates.length === 0 ? (
                <div className="text-center py-12">
                  <MessageSquare className="w-12 h-12 text-gray-300 mx-auto mb-3" />
                  <p className="text-gray-500 font-medium">No SMS templates yet.</p>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-6">
                  {smsTemplates.map(template => {
                    const info = smsSegmentInfo(smsEditingId === template.id ? (smsEditForm.body || '') : template.body);
                    const previewBody = smsEditingId === template.id ? (smsEditForm.body || '') : template.body;
                    return (
                      <div
                        key={template.id}
                        className={`border rounded-xl transition-all ${
                          smsEditingId === template.id ? 'border-blue-300 shadow-md ring-1 ring-blue-100' : 'border-gray-200 hover:border-gray-300'
                        }`}
                      >
                        <div className="p-4 border-b border-gray-100 flex justify-between items-center bg-gray-50/30">
                          {smsEditingId === template.id ? (
                            <input
                              className="font-bold text-gray-900 bg-transparent border-none focus:ring-0 p-0 w-full"
                              value={smsEditForm.name || ''}
                              onChange={e => setSmsEditForm({ ...smsEditForm, name: e.target.value })}
                              placeholder="Template Name"
                            />
                          ) : (
                            <h3 className="font-bold text-gray-900">{template.name}</h3>
                          )}
                          <div className="flex items-center gap-2 shrink-0">
                            {smsEditingId === template.id ? (
                              <>
                                <button onClick={() => handleSaveSmsTemplate(template.id)} className="p-1.5 text-green-600 hover:bg-green-50 rounded-lg transition-colors" title="Save">
                                  <Check className="w-4 h-4" />
                                </button>
                                <button onClick={() => setSmsEditingId(null)} className="p-1.5 text-gray-400 hover:bg-gray-100 rounded-lg transition-colors" title="Cancel">
                                  <X className="w-4 h-4" />
                                </button>
                              </>
                            ) : (
                              <>
                                <button
                                  onClick={() => { setSmsEditingId(template.id); setSmsEditForm(template); }}
                                  className="p-1.5 text-gray-400 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-colors"
                                  title="Edit"
                                >
                                  <Edit2 className="w-4 h-4" />
                                </button>
                                <button onClick={() => handleDeleteSmsTemplate(template.id)} className="p-1.5 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors" title="Delete">
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </>
                            )}
                          </div>
                        </div>

                        <div className="p-5 grid grid-cols-1 lg:grid-cols-2 gap-5">
                          <div className="space-y-3">
                            <label className="block text-[10px] font-bold text-gray-400 uppercase tracking-wider">Message</label>
                            {smsEditingId === template.id ? (
                              <textarea
                                className="w-full h-40 text-sm border border-gray-200 rounded-lg focus:ring-blue-500 focus:border-blue-500 p-3 font-mono"
                                value={smsEditForm.body || ''}
                                onChange={e => setSmsEditForm({ ...smsEditForm, body: e.target.value })}
                              />
                            ) : (
                              <div className="text-sm text-gray-800 bg-gray-50 p-4 rounded-lg border border-gray-200 whitespace-pre-wrap">{template.body}</div>
                            )}

                            {smsEditingId === template.id && (
                              <div className="flex flex-wrap items-center gap-2">
                                {['{first_name}', '{name}', '{company}'].map(token => (
                                  <button
                                    key={token}
                                    onClick={() => setSmsEditForm({ ...smsEditForm, body: (smsEditForm.body || '') + token })}
                                    className="text-[11px] font-mono px-2 py-1 rounded-md bg-blue-50 text-blue-700 hover:bg-blue-100 border border-blue-100"
                                  >
                                    {token}
                                  </button>
                                ))}
                              </div>
                            )}

                            <div className="flex items-center gap-4 text-xs">
                              <span className="text-gray-500">
                                {info.length} characters · {info.segments} SMS
                              </span>
                              {info.unicode && <span className="text-amber-600 font-medium">Contains special characters (shorter limit)</span>}
                            </div>

                            {smsEditingId === template.id && (
                              <label className="flex items-center gap-2 text-sm text-gray-700 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={!!smsEditForm.is_active}
                                  onChange={e => setSmsEditForm({ ...smsEditForm, is_active: e.target.checked })}
                                  className="rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                                />
                                Active (used for new residential leads)
                              </label>
                            )}
                          </div>

                          {/* Phone preview */}
                          <div>
                            <label className="block text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-2">Phone preview</label>
                            <div className="mx-auto w-[260px] rounded-[28px] border-4 border-gray-800 bg-gray-800 p-2 shadow-lg">
                              <div className="bg-white rounded-[20px] overflow-hidden">
                                <div className="bg-gray-100 px-3 py-2 text-center text-[11px] font-semibold text-gray-600">
                                  Open Energy Services
                                </div>
                                <div className="p-3 min-h-[140px] bg-gray-50">
                                  <div className="max-w-[85%] bg-blue-500 text-white text-[13px] leading-snug rounded-2xl rounded-bl-sm px-3 py-2 whitespace-pre-wrap">
                                    {previewBody || 'Your message will appear here.'}
                                  </div>
                                </div>
                              </div>
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : loading ? (
            <div className="flex justify-center py-12">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600"></div>
            </div>
          ) : filteredTemplates.length === 0 ? (
            <div className="text-center py-12">
              <Mail className="w-12 h-12 text-gray-300 mx-auto mb-3" />
              <p className="text-gray-500 font-medium">No templates found for this category.</p>
              <button 
                onClick={handleCreateTemplate}
                className="mt-4 text-blue-600 hover:text-blue-700 text-sm font-semibold"
              >
                Create your first template
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-6">
              {filteredTemplates.map(template => (
                <div 
                  key={template.id} 
                  className={`border rounded-xl transition-all ${
                    editingId === template.id ? 'border-blue-300 shadow-md ring-1 ring-blue-100' : 'border-gray-200 hover:border-gray-300'
                  }`}
                >
                  <div className="p-4 border-b border-gray-100 flex justify-between items-center bg-gray-50/30">
                    {editingId === template.id ? (
                      <input 
                        className="font-bold text-gray-900 bg-transparent border-none focus:ring-0 p-0 w-full"
                        value={editForm.name || ''}
                        onChange={e => setEditForm({ ...editForm, name: e.target.value })}
                        placeholder="Template Name"
                      />
                    ) : (
                      <h3 className="font-bold text-gray-900">{template.name}</h3>
                    )}
                    
                    <div className="flex items-center gap-2 shrink-0">
                      {editingId === template.id ? (
                        <>
                          <button 
                            onClick={() => handleSave(template.id)}
                            className="p-1.5 text-green-600 hover:bg-green-50 rounded-lg transition-colors"
                            title="Save"
                          >
                            <Check className="w-4 h-4" />
                          </button>
                          <button 
                            onClick={() => setEditingId(null)}
                            className="p-1.5 text-gray-400 hover:bg-gray-100 rounded-lg transition-colors"
                            title="Cancel"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </>
                      ) : (
                        <>
                          <button 
                            onClick={() => {
                              setEditingId(template.id);
                              setEditForm(template);
                            }}
                            className="p-1.5 text-gray-400 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-colors"
                            title="Edit"
                          >
                            <Edit2 className="w-4 h-4" />
                          </button>
                          <button 
                            onClick={() => handleDelete(template.id)}
                            className="p-1.5 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                            title="Delete"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                  
                  <div className="p-5 space-y-4">
                    <div>
                      <label className="block text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-1">Email Subject</label>
                      {editingId === template.id ? (
                        <input 
                          className="w-full text-sm font-medium border-gray-200 rounded-lg focus:ring-blue-500 focus:border-blue-500"
                          value={editForm.subject || ''}
                          onChange={e => setEditForm({ ...editForm, subject: e.target.value })}
                          placeholder="Subject"
                        />
                      ) : (
                        <p className="text-sm font-medium text-gray-700">{template.subject}</p>
                      )}
                    </div>
                    
                    <div>
                      <label className="block text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-1">Email Body</label>
                      {editingId === template.id ? (
                        <div className="bg-white">
                          <ReactQuill 
                            theme="snow"
                            value={editForm.body || ''}
                            onChange={content => setEditForm({ ...editForm, body: content })}
                            modules={quillModules}
                            formats={quillFormats}
                            className="rounded-lg h-64 mb-12"
                          />
                        </div>
                      ) : (
                        <div 
                          className="text-sm text-gray-800 bg-white p-4 rounded-lg border border-gray-200 quill-preview"
                          dangerouslySetInnerHTML={{ __html: template.body }}
                        />
                      )}
                    </div>

                    <div className="pt-2 flex flex-col gap-2 text-[10px] text-gray-400">
                      <div className="flex items-center gap-1">
                        <Check className="w-3 h-3 text-green-500" />
                        Standard Placeholders: <span className="text-gray-600 font-mono">{'{company_name}'}</span>, <span className="text-gray-600 font-mono">{'{contact_name}'}</span>, <span className="text-gray-600 font-mono">{'{Rep_Name}'}</span>
                      </div>
                      {['intro', 'follow', 'chase'].includes(activeTab) && (
                        <div className="flex items-center gap-1">
                          <Check className="w-3 h-3 text-blue-500" />
                          BD Placeholders: <span className="text-gray-600 font-mono">{'{{Name}}'}</span>, <span className="text-gray-600 font-mono">{'{{Company}}'}</span>, <span className="text-gray-600 font-mono">{'{{Roof size}}'}</span>, <span className="text-gray-600 font-mono">{'{{Location}}'}</span>, <span className="text-gray-600 font-mono">{'{{Industry}}'}</span>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <ImageHostingModal 
        isOpen={showImageHosting} 
        onClose={() => setShowImageHosting(false)} 
      />
      <CustomHtmlEmailModal
        isOpen={showSendCustomEmail}
        onClose={() => setShowSendCustomEmail(false)}
      />
    </div>
  );
}
