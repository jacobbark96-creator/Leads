"use client";
import React, { useState, useEffect } from 'react';
import { Upload, Briefcase, ChevronDown } from 'lucide-react';
import toast from 'react-hot-toast';
import { supabase } from '@/lib/supabase';
import { useAuthStore } from '@/store/authStore';
import { useSearchParams } from 'next/navigation';

export default function LeadImport() {
  const searchParams = useSearchParams();
  const { profile } = useAuthStore();
  const packNameParam = searchParams.get('pack');
  
  const [isUploading, setIsUploading] = useState(false);
  const [uploadTarget, setUploadTarget] = useState<'fresh' | 'qualified'>('fresh');
  const [uploadName, setUploadName] = useState('');
  const [leadPacks, setLeadPacks] = useState<{ id: string, name: string }[]>([]);
  const [selectedPackId, setSelectedPackId] = useState<string>('');
  const [loadingPacks, setLoadingPacks] = useState(true);
  
  const [progress, setProgress] = useState<{ 
    total: number; 
    processed: number; 
    duplicates: number; 
    added: number; 
    failed: number;
    failedList: any[];
    duplicateList: any[];
  } | null>(null);
  const [showDetailModal, setShowDetailModal] = useState<'failed' | 'duplicates' | null>(null);

  useEffect(() => {
    fetchLeadPacks();
  }, []);

  const fetchLeadPacks = async () => {
    try {
      setLoadingPacks(true);
      const { data, error } = await supabase
        .from('lead_packs')
        .select('id, name')
        .eq('status', 'active')
        .order('name');

      if (error) throw error;
      setLeadPacks((data || []).filter(p => p.name !== 'Business Development'));

      // If we have a pack name in the URL, try to find and select it
      if (packNameParam && data) {
        const matchingPack = data.find(p => p.name.toLowerCase() === packNameParam.toLowerCase());
        if (matchingPack) {
          setSelectedPackId(matchingPack.id);
          toast.success(`Targeting pack: ${matchingPack.name}`);
        }
      }
    } catch (err) {
      console.error('Failed to load lead packs:', err);
    } finally {
      setLoadingPacks(false);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    try {
      const file = e.target.files?.[0];
      if (!file) return;

      setIsUploading(true);
      setProgress({ 
        total: 100, 
        processed: 0, 
        duplicates: 0, 
        added: 0, 
        failed: 0,
        failedList: [],
        duplicateList: []
      });

      const fileText = await file.text();

      // We simulate progress to the user while waiting for the server
      const progressInterval = setInterval(() => {
        setProgress(prev => prev ? { ...prev, processed: Math.min(prev.processed + 10, 90) } : null);
      }, 500);

      const response = await fetch('/api/leads/import', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          csvText: fileText,
          uploadTarget: uploadTarget,
          uploadName: uploadName || undefined,
          leadPackId: selectedPackId || undefined,
          uploadedByUserId: profile?.id,
          uploaderName: profile?.name
        }),
      });

      clearInterval(progressInterval);

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.error || 'Failed to import leads');
      }

      const data = await response.json();
      
      setProgress({
        total: data.count,
        processed: data.count,
        duplicates: 0,
        added: data.count,
        failed: 0,
        failedList: [],
        duplicateList: []
      });

      toast.success(data.message || `Successfully queued ${data.count} leads for enrichment!`);
      
      // Reset input
      const fileInput = document.getElementById('file-upload') as HTMLInputElement;
      if (fileInput) fileInput.value = '';

    } catch (err: any) {
      console.error("Upload error:", err);
      toast.error(`Error uploading: ${err.message || String(err)}`);
    } finally {
      setIsUploading(false);
    }
  };

  return (
    <div className="max-w-2xl mx-auto">
      <div className="sm:flex sm:items-center sm:justify-between mb-6">
        <div>
          <h2 className="text-xl font-medium text-gray-900">Import Leads (CSV)</h2>
          <p className="text-sm text-gray-500">Upload a CSV file to add new leads. Duplicates will be automatically ignored.</p>
        </div>
      </div>

      <div className="mt-8 flex flex-col items-center px-6 pt-5 pb-6 border-2 border-gray-300 border-dashed rounded-md">
        
        <div className="mb-6 w-full max-w-xs space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">Upload Name (Optional)</label>
            <input
              type="text"
              value={uploadName}
              onChange={(e) => setUploadName(e.target.value)}
              placeholder="e.g. November 2024 Campaign"
              className="block w-full pl-3 pr-3 py-2 text-base border-gray-300 focus:outline-none focus:ring-blue-500 focus:border-blue-500 sm:text-sm rounded-md"
              disabled={isUploading}
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">Upload Destination</label>
            <select
              value={uploadTarget}
              onChange={(e) => setUploadTarget(e.target.value as 'fresh' | 'qualified')}
              className="block w-full pl-3 pr-10 py-2 text-base border-gray-300 focus:outline-none focus:ring-blue-500 focus:border-blue-500 sm:text-sm rounded-md"
              disabled={isUploading}
            >
              <option value="fresh">Unqualified Leads (Fresh)</option>
              <option value="qualified">Qualified Leads</option>
            </select>
          </div>

          <div>
            <div className="flex items-center gap-2 mb-2">
              <label className="block text-sm font-medium text-gray-700">Assign to Lead Pack</label>
              <Briefcase className="w-3.5 h-3.5 text-gray-400" />
            </div>
            <select
              value={selectedPackId}
              onChange={(e) => setSelectedPackId(e.target.value)}
              className="block w-full pl-3 pr-10 py-2 text-base border-gray-300 focus:outline-none focus:ring-blue-500 focus:border-blue-500 sm:text-sm rounded-md"
              disabled={isUploading || loadingPacks}
            >
              <option value="">No specific pack (Global Pool)</option>
              {leadPacks.map(pack => (
                <option key={pack.id} value={pack.id}>{pack.name}</option>
              ))}
            </select>
            <p className="mt-1.5 text-[10px] text-gray-400 italic">
              {selectedPackId 
                ? "Leads will be automatically added to this pack's dialling queue." 
                : "Leads will go to the general pool for any rep to pick up."}
            </p>
          </div>
        </div>

        <div className="space-y-1 text-center">
          <Upload className="mx-auto h-12 w-12 text-gray-400" />
          <div className="flex text-sm text-gray-600 justify-center">
            <label
              htmlFor="file-upload"
              className="relative cursor-pointer bg-white rounded-md font-medium text-blue-600 hover:text-blue-500 focus-within:outline-none focus-within:ring-2 focus-within:ring-offset-2 focus-within:ring-blue-500"
            >
              <span>Upload a file</span>
              <input
                id="file-upload"
                name="file-upload"
                type="file"
                accept=".csv"
                className="sr-only"
                onChange={handleFileUpload}
                disabled={isUploading}
              />
            </label>
            <p className="pl-1">or drag and drop</p>
          </div>
          <p className="text-xs text-gray-500">CSV up to 10MB</p>
        </div>
      </div>

      {progress && (
        <div className="mt-8 bg-gray-50 rounded-lg p-6 border border-gray-200">
          <h3 className="text-lg font-medium text-gray-900 mb-4">Import Progress</h3>
          
          <div className="relative pt-1 mb-4">
            <div className="flex mb-2 items-center justify-between">
              <div>
                <span className="text-xs font-semibold inline-block py-1 px-2 uppercase rounded-full text-blue-600 bg-blue-200">
                  {Math.round((progress.processed / progress.total) * 100) || 0}%
                </span>
              </div>
              <div className="text-right">
                <span className="text-xs font-semibold inline-block text-blue-600">
                  {progress.processed} / {progress.total}
                </span>
              </div>
            </div>
            <div className="overflow-hidden h-2 mb-4 text-xs flex rounded bg-blue-200">
              <div style={{ width: `${(progress.processed / progress.total) * 100}%` }} className="shadow-none flex flex-col text-center whitespace-nowrap text-white justify-center bg-blue-500 transition-all duration-500"></div>
            </div>
          </div>

          <dl className="grid grid-cols-1 gap-5 sm:grid-cols-3">
            <div className="px-4 py-5 bg-white shadow rounded-lg overflow-hidden sm:p-6 border border-green-100">
              <dt className="text-sm font-medium text-gray-500 truncate">Added Successfully</dt>
              <dd className="mt-1 text-3xl font-semibold text-green-600">{progress.added}</dd>
            </div>
            <button 
              onClick={() => progress.duplicates > 0 && setShowDetailModal('duplicates')}
              className={`px-4 py-5 bg-white shadow rounded-lg overflow-hidden sm:p-6 border border-yellow-100 text-left transition-all ${progress.duplicates > 0 ? 'hover:shadow-md hover:border-yellow-300 cursor-pointer' : 'cursor-default'}`}
            >
              <dt className="text-sm font-medium text-gray-500 truncate">Duplicates Skipped</dt>
              <dd className="mt-1 text-3xl font-semibold text-yellow-600">{progress.duplicates}</dd>
              {progress.duplicates > 0 && <p className="mt-2 text-xs text-yellow-500 font-medium">Click to view details →</p>}
            </button>
            <button 
              onClick={() => progress.failed > 0 && setShowDetailModal('failed')}
              className={`px-4 py-5 bg-white shadow rounded-lg overflow-hidden sm:p-6 border border-red-100 text-left transition-all ${progress.failed > 0 ? 'hover:shadow-md hover:border-red-300 cursor-pointer' : 'cursor-default'}`}
            >
              <dt className="text-sm font-medium text-gray-500 truncate">Failed to Add</dt>
              <dd className="mt-1 text-3xl font-semibold text-red-600">{progress.failed}</dd>
              {progress.failed > 0 && <p className="mt-2 text-xs text-red-500 font-medium">Click to view details →</p>}
            </button>
          </dl>
        </div>
      )}

      {/* Detail Modal */}
      {showDetailModal && progress && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-4xl max-h-[80vh] flex flex-col overflow-hidden">
            <div className="p-6 border-b border-slate-200 flex justify-between items-center bg-slate-50">
              <h3 className="text-xl font-bold text-slate-900">
                {showDetailModal === 'failed' ? 'Failed Imports' : 'Skipped Duplicates'} 
                <span className="ml-2 text-sm font-medium text-slate-500">
                  ({showDetailModal === 'failed' ? progress.failedList.length : progress.duplicateList.length} items)
                </span>
              </h3>
              <button 
                onClick={() => setShowDetailModal(null)}
                className="p-2 hover:bg-slate-200 rounded-full transition-colors"
              >
                <svg className="w-6 h-6 text-slate-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
            
            <div className="flex-1 overflow-auto p-6">
              <div className="inline-block min-w-full align-middle">
                <table className="min-w-full divide-y divide-slate-200">
                  <thead>
                    <tr>
                      <th className="px-4 py-3 text-left text-xs font-bold text-slate-500 uppercase tracking-wider">Name</th>
                      <th className="px-4 py-3 text-left text-xs font-bold text-slate-500 uppercase tracking-wider">Phone</th>
                      <th className="px-4 py-3 text-left text-xs font-bold text-slate-500 uppercase tracking-wider">Company</th>
                      <th className="px-4 py-3 text-left text-xs font-bold text-slate-500 uppercase tracking-wider text-red-600">Reason</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(showDetailModal === 'failed' ? progress.failedList : progress.duplicateList).map((item, idx) => (
                      <tr key={idx} className="hover:bg-slate-50 transition-colors">
                        <td className="px-4 py-3 text-sm text-slate-900">{item.name || item.Name || item.fullName || 'N/A'}</td>
                        <td className="px-4 py-3 text-sm text-slate-600 font-mono">{item.phone || item.Phone || item['Phone Number'] || 'N/A'}</td>
                        <td className="px-4 py-3 text-sm text-slate-600">{item.company || item.Company || item.companyName || 'N/A'}</td>
                        <td className="px-4 py-3 text-sm font-medium text-red-600">{item.reason || 'Unknown error'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
            
            <div className="p-6 border-t border-slate-200 bg-slate-50 flex justify-end">
              <button 
                onClick={() => setShowDetailModal(null)}
                className="px-6 py-2 bg-slate-900 text-white rounded-xl font-bold hover:bg-slate-800 transition-all"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};