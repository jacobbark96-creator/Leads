'use client';

import React, { useEffect, useState, useRef, Suspense } from 'react';
import { format, addMinutes } from 'date-fns';
import Link from 'next/link';
import { useSearchParams, useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { useAuthStore } from '@/store/authStore';
import { useTextSizeStore, getTextSizeScale } from '@/store/textSizeStore';
import { Lead, StaffUser, LeadNote } from '@/types';
import AiCallSummaryCard from '@/components/AiCallSummaryCard';
import toast from 'react-hot-toast';
import { useDialer } from '@/contexts/DialerContext';
import { useLoadScript, Autocomplete } from '@react-google-maps/api';
import { calculateMatchScore, calculateEstimatedSystemSize, calculateIndicativeSystemValue, formatSensibleCurrency } from '@/lib/utils';

const libraries: "places"[] = ['places'];

import { 
  LayoutDashboard, 
  Users, 
  Building2, 
  Contact, 
  Calendar, 
  CheckSquare, 
  Settings,
  Phone,
  Mail,
  MoreHorizontal,
  Plus,
  ArrowRight,
  ArrowLeft,
  Sparkles,
  MapPin,
  MessageSquare,
  Pin,
  Pencil,
  CheckCircle2,
  Loader2,
  X,
  Bell,
  Save,
  Trash2,
  Linkedin,
  AlertTriangle,
  Database,
  Eye,
  CheckCircle,
  Flame,
  User,
  UserCheck,
  Search,
  Filter,
  Zap,
  Banknote,
  Tag,
  Edit3,
  Shield,
  CreditCard,
  ChevronDown,
  Check,
  Briefcase,
  Send,
  Copy,
  AlertCircle,
  Info,
  Sun,
  Cloud,
  Battery,
  Building,
  Clock,
  MoreVertical,
  PlusCircle
} from 'lucide-react';
import { PricePromotionModal } from '@/components/PricePromotionModal';

import { AdminNotifications } from '@/components/AdminNotifications';
import { SmsNotifications } from '@/components/SmsNotifications';
import { MagicCheckoutModal } from '@/components/MagicCheckoutModal';
import { MarketplaceLeadModal } from '@/components/MarketplaceLeadModal';
import { SmsChatModal } from '@/components/SmsChatModal';
import { EmailModal } from '@/components/EmailModal';
import { BdEmailSender } from './components/BdEmailSender';
import { StatusTransitionModal } from '@/components/StatusTransitionModal';

const noteTimestampFormatter = new Intl.DateTimeFormat(undefined, {
  dateStyle: 'medium',
  timeStyle: 'short'
});

const RECORDING_RETENTION_MS = 29 * 24 * 60 * 60 * 1000;

const formatNoteTimestamp = (value: string) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : noteTimestampFormatter.format(date);
};

const getCallRecordingState = (note: Pick<LeadNote, 'content' | 'created_at' | 'recording_url'>) => {
  if (!note.content.startsWith('📞') || !note.content.includes(': Answered ')) {
    return null;
  }

  const createdAt = new Date(note.created_at);
  if (Number.isNaN(createdAt.getTime())) {
    return null;
  }

  if (Date.now() - createdAt.getTime() >= RECORDING_RETENTION_MS) {
    return { label: 'Recording expired', href: null };
  }

  if (!note.recording_url) {
    return { label: 'Recording processing...', href: null };
  }

  return {
    label: 'Listen to recording',
    href: `/api/twilio/media?url=${encodeURIComponent(note.recording_url)}`
  };
};

const CalendarModal = ({ isOpen, onClose, onSetReminder }: any) => {
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [content, setContent] = useState('Follow up call');

  React.useEffect(() => {
    if (isOpen) {
      // Reset to current date and a default time (e.g., next hour)
      const now = new Date();
      const dateStr = now.toISOString().split('T')[0];
      setDate(dateStr);
      setTime('10:00');
      setContent('Follow up call');
    }
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[110] flex items-center justify-center bg-black/50 p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden">
        <div className="p-6 border-b border-gray-100 flex justify-between items-center">
          <h3 className="text-lg font-bold text-gray-900 flex items-center gap-2">
            <Calendar className="w-5 h-5 text-blue-600" /> Set Task / Reminder
          </h3>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600">
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="p-6 space-y-4">
          <div>
            <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Date</label>
            <input 
              type="date" 
              value={date} 
              onChange={(e) => setDate(e.target.value)}
              className="w-full border border-gray-300 px-3 py-2 rounded-xl focus:ring-blue-500 focus:border-blue-500 shadow-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Time</label>
            <input 
              type="time" 
              value={time} 
              onChange={(e) => setTime(e.target.value)}
              className="w-full border border-gray-300 px-3 py-2 rounded-xl focus:ring-blue-500 focus:border-blue-500 shadow-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Reminder Note</label>
            <textarea 
              value={content} 
              onChange={(e) => setContent(e.target.value)}
              placeholder="What is this task for?"
              className="w-full border border-gray-300 px-3 py-2 rounded-xl focus:ring-blue-500 focus:border-blue-500 shadow-sm"
              rows={3}
            />
          </div>
          <button
            onClick={() => {
              try {
                const combined = `${date}T${time}`;
                const reminderDate = new Date(combined);
                if (isNaN(reminderDate.getTime())) {
                  toast.error('Please select a valid date and time');
                  return;
                }
                onSetReminder(reminderDate.toISOString(), content);
              } catch (err) {
                toast.error('Error creating reminder date');
              }
            }}
            disabled={!date || !time}
            className="w-full bg-blue-600 text-white font-bold py-3 rounded-xl hover:bg-blue-700 disabled:opacity-50 transition-colors flex items-center justify-center gap-2"
          >
            Save Task <Bell className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
};

const AddEditContactModal = ({ isOpen, onClose, onSave, name, setName, role, setRole, email, setEmail, phone, setPhone, isEditing }: any) => {
  if (!isOpen) return null;
  return (
    <div className="fixed inset-0 z-[110] flex items-center justify-center bg-black/50 p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden">
        <div className="p-6 border-b border-gray-100 flex justify-between items-center">
          <h3 className="text-lg font-bold text-gray-900 flex items-center gap-2">
            <Users className="w-5 h-5 text-blue-600" /> {isEditing ? 'Edit Contact' : 'Add Additional Contact'}
          </h3>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600">
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="p-6 space-y-4">
          <div>
            <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Name</label>
            <input 
              type="text" 
              value={name} 
              onChange={(e) => setName(e.target.value)}
              className="w-full border border-gray-300 px-3 py-2 rounded-xl focus:ring-blue-500 focus:border-blue-500 shadow-sm"
              placeholder="e.g. Jane Doe"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Role / Job Title</label>
            <input 
              type="text" 
              value={role} 
              onChange={(e) => setRole(e.target.value)}
              className="w-full border border-gray-300 px-3 py-2 rounded-xl focus:ring-blue-500 focus:border-blue-500 shadow-sm"
              placeholder="e.g. Operations Manager"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Email</label>
            <input 
              type="email" 
              value={email} 
              onChange={(e) => setEmail(e.target.value)}
              className="w-full border border-gray-300 px-3 py-2 rounded-xl focus:ring-blue-500 focus:border-blue-500 shadow-sm"
              placeholder="e.g. jane@company.com"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Phone</label>
            <input 
              type="tel" 
              value={phone} 
              onChange={(e) => setPhone(e.target.value)}
              className="w-full border border-gray-300 px-3 py-2 rounded-xl focus:ring-blue-500 focus:border-blue-500 shadow-sm"
              placeholder="e.g. 07123 456789"
            />
          </div>
          <button
            onClick={onSave}
            disabled={!name.trim()}
            className="w-full bg-blue-600 text-white font-bold py-3 rounded-xl hover:bg-blue-700 disabled:opacity-50 transition-colors flex items-center justify-center gap-2 mt-2"
          >
            {isEditing ? 'Save Changes' : 'Add Contact'}
          </button>
        </div>
      </div>
    </div>
  );
};

const AddBuildingModal = ({ isOpen, onClose, onAdd, isLoaded, onLoadAutocomplete, onPlaceChanged, address, setAddress }: any) => {
  if (!isOpen) return null;
  return (
    <div className="fixed inset-0 z-[110] flex items-center justify-center bg-black/50 p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden">
        <div className="p-6 border-b border-gray-100 flex justify-between items-center">
          <h3 className="text-lg font-bold text-gray-900 flex items-center gap-2">
            <Building2 className="w-5 h-5 text-blue-600" /> Add Additional Location
          </h3>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600">
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="p-6 space-y-4">
          <div>
            <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Address</label>
            {isLoaded ? (
              <Autocomplete
                onLoad={onLoadAutocomplete}
                onPlaceChanged={onPlaceChanged}
                options={{
                  componentRestrictions: { country: "gb" },
                  fields: ['formatted_address', 'geometry', 'name']
                }}
              >
                <input 
                  type="text" 
                  value={address} 
                  onChange={(e) => setAddress(e.target.value)}
                  className="w-full border border-gray-300 px-3 py-2 rounded-xl focus:ring-blue-500 focus:border-blue-500 shadow-sm"
                  placeholder="Start typing address..."
                />
              </Autocomplete>
            ) : (
              <input 
                type="text" 
                value={address} 
                onChange={(e) => setAddress(e.target.value)}
                className="w-full border border-gray-300 px-3 py-2 rounded-xl focus:ring-blue-500 focus:border-blue-500 shadow-sm"
                placeholder="Start typing address..."
              />
            )}
          </div>
          <button
            onClick={onAdd}
            disabled={!address.trim()}
            className="w-full bg-blue-600 text-white font-bold py-3 rounded-xl hover:bg-blue-700 disabled:opacity-50 transition-colors flex items-center justify-center gap-2 mt-2"
          >
            Add Location
          </button>
        </div>
      </div>
    </div>
  );
};

const EditPrimaryContactModal = ({ isOpen, onClose, onSave, form, setForm }: any) => {
  if (!isOpen) return null;
  return (
    <div className="fixed inset-0 z-[110] flex items-center justify-center bg-black/50 p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden">
          <div className="p-6 border-b border-gray-100 flex justify-between items-center">
            <h3 className="text-lg font-bold text-gray-900 flex items-center gap-2">
              <Contact className="w-5 h-5 text-blue-600" /> Edit Details
            </h3>
            <button onClick={onClose} className="text-gray-400 hover:text-gray-600">
              <X className="w-5 h-5" />
            </button>
          </div>
          <div className="p-6 space-y-4 max-h-[70vh] overflow-y-auto">
            <div>
              <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Company Name</label>
              <input 
                type="text" 
                value={form.company || ''} 
                onChange={(e) => setForm({...form, company: e.target.value})}
                className="w-full border border-gray-300 px-3 py-2 rounded-xl focus:ring-blue-500 focus:border-blue-500 shadow-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Contact Name</label>
              <input 
                type="text" 
                value={form.name || ''} 
                onChange={(e) => setForm({...form, name: e.target.value})}
                className="w-full border border-gray-300 px-3 py-2 rounded-xl focus:ring-blue-500 focus:border-blue-500 shadow-sm"
              />
            </div>
          <div>
            <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Job Title</label>
            <input 
              type="text" 
              value={form.job_title || ''} 
              onChange={(e) => setForm({...form, job_title: e.target.value})}
              className="w-full border border-gray-300 px-3 py-2 rounded-xl focus:ring-blue-500 focus:border-blue-500 shadow-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Email</label>
            <input 
              type="email" 
              value={form.email || ''} 
              onChange={(e) => setForm({...form, email: e.target.value})}
              className="w-full border border-gray-300 px-3 py-2 rounded-xl focus:ring-blue-500 focus:border-blue-500 shadow-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Primary Phone</label>
            <input 
              type="tel" 
              value={form.phone || ''} 
              onChange={(e) => setForm({...form, phone: e.target.value})}
              className="w-full border border-gray-300 px-3 py-2 rounded-xl focus:ring-blue-500 focus:border-blue-500 shadow-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Secondary Phone</label>
            <input 
              type="tel" 
              value={form.secondary_phone || ''} 
              onChange={(e) => setForm({...form, secondary_phone: e.target.value})}
              className="w-full border border-gray-300 px-3 py-2 rounded-xl focus:ring-blue-500 focus:border-blue-500 shadow-sm"
              placeholder="Optional additional number"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-gray-500 uppercase mb-1">LinkedIn URL</label>
            <input 
              type="url" 
              value={form.linkedin_url || ''} 
              onChange={(e) => setForm({...form, linkedin_url: e.target.value})}
              className="w-full border border-gray-300 px-3 py-2 rounded-xl focus:ring-blue-500 focus:border-blue-500 shadow-sm"
              placeholder="https://linkedin.com/in/..."
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Domain</label>
            <input 
              type="text" 
              value={form.domain || ''} 
              onChange={(e) => setForm({...form, domain: e.target.value})}
              className="w-full border border-gray-300 px-3 py-2 rounded-xl focus:ring-blue-500 focus:border-blue-500 shadow-sm"
              placeholder="example.com"
            />
          </div>
          <div className="flex items-center gap-2 mt-4 bg-gray-50 p-3 rounded-xl border border-gray-100">
            <input
              type="checkbox"
              id="marked_as_sold"
              checked={form.marked_as_sold || false}
              onChange={(e) => setForm({...form, marked_as_sold: e.target.checked})}
              className="w-4 h-4 text-blue-600 rounded border-gray-300 focus:ring-blue-500"
            />
            <label htmlFor="marked_as_sold" className="text-sm font-semibold text-gray-700">
              Show in "Recently Sold" Carousel
            </label>
          </div>
          <button
            onClick={onSave}
            className="w-full bg-blue-600 text-white font-bold py-3 rounded-xl hover:bg-blue-700 transition-colors flex items-center justify-center gap-2 mt-2"
          >
            Save Contact
          </button>
        </div>
      </div>
    </div>
  );
};

const getInitials = (name: string) => {
  if (!name) return '?';
  return name.split(' ').map(n => n[0]).join('').substring(0, 2).toUpperCase();
};

function LeadDetailsV2Content() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { profile } = useAuthStore();
  const { textSize } = useTextSizeStore();
  // Persisted store rehydrates after hydration, so only apply the user's text
  // size once mounted to avoid a server/client style mismatch.
  const [isTextSizeMounted, setIsTextSizeMounted] = useState(false);
  useEffect(() => setIsTextSizeMounted(true), []);
  
  const id = searchParams.get('id');
  const tab = searchParams.get('tab') || 'unqualified';
  const packId = searchParams.get('pack');
  const smartViewId = searchParams.get('smartview');

  const [lead, setLead] = useState<Lead | null>(null);
  const [leadPurchase, setLeadPurchase] = useState<any>(null);
  const [leadOwner, setLeadOwner] = useState<{ company_name: string | null; contact_name: string | null } | null>(null);
  const [isBdLead, setIsBdLead] = useState(false);
  const [isStatusModalOpen, setIsStatusModalOpen] = useState(false);
  const [pendingStatus, setPendingStatus] = useState<string | null>(null);
  const [packInfo, setPackInfo] = useState<any>(null);
  const [packMembership, setPackMembership] = useState<any>(null);
  const [notes, setNotes] = useState<LeadNote[]>([]);
  const [staffUsers, setStaffUsers] = useState<StaffUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [newNote, setNewNote] = useState('');
  const [nextLeadId, setNextLeadId] = useState<string | null>(null);
  const [prevLeadId, setPrevLeadId] = useState<string | null>(null);
  const [typingUsers, setTypingUsers] = useState<string[]>([]);
  const [isAutoDialEnabled, setIsAutoDialEnabled] = useState(false);
  const [autoDialCountdown, setAutoDialCountdown] = useState<number | null>(null);
  const userActivityTimeRef = useRef<number>(Date.now());
  const userDidActivityRef = useRef<boolean>(false);
  const isPostCallRef = useRef<boolean>(false);
  const hasDialedRef = useRef(false);
  
  // Refs to avoid stale closures in the interval
  const goToNextLeadRef = useRef<() => void>(() => {});
  const handlePackDispositionRef = useRef<(d: string) => void>(() => {});

  // Tracks which lead the in-flight fetches belong to so late responses for a
  // previous lead can never overwrite the lead currently on screen.
  const activeLeadIdRef = useRef<string | null>(null);

  // Guards against a note being inserted twice (double submit).
  const isSubmittingNoteRef = useRef(false);

  const [tasks, setTasks] = useState<any[]>([]);
  const [otherContacts, setOtherContacts] = useState<any[]>([]);
  const [availableGrants, setAvailableGrants] = useState<any[]>([]);
  
  const [isCalendarModalOpen, setIsCalendarModalOpen] = useState(false);
  const [isMagicLinkModalOpen, setIsMagicLinkModalOpen] = useState(false);
  const [isReferModalOpen, setIsReferModalOpen] = useState(false);
  const [isReferDropdownOpen, setIsReferDropdownOpen] = useState(false);
  const [partners, setPartners] = useState<any[]>([]);
  const [selectedPartnerId, setSelectedPartnerId] = useState<string>('');
  const [referDivisionId, setReferDivisionId] = useState('');
  const [divisions, setDivisions] = useState<any[]>([]);
  const [isAddContactModalOpen, setIsAddContactModalOpen] = useState(false);
  const [editingContactIndex, setEditingContactIndex] = useState<number | null>(null);
  const [newContactName, setNewContactName] = useState('');
  const [newContactRole, setNewContactRole] = useState('');
  const [newContactEmail, setNewContactEmail] = useState('');
  const [newContactPhone, setNewContactPhone] = useState('');
  
  const [isEnhancingNotes, setIsEnhancingNotes] = useState(false);
  const [isEnrichingCompany, setIsEnrichingCompany] = useState(false);
  const [isCalculatingRoof, setIsCalculatingRoof] = useState(false);
  const [isGeocoding, setIsGeocoding] = useState(false);

  // The dashboard is authored against a fixed virtual canvas (the old hardcoded
  // zoom: 0.67 + height: 149.25vh trick). Fit that canvas to the viewport using
  // the *largest* scale that still shows the whole screen, so the content is as
  // large as possible without spilling off the user's screen. Recalculated on
  // resize rather than left as a fixed zoom.
  const [viewportScale, setViewportScale] = useState<{ zoom: number; height: string }>({
    zoom: 0.67,
    height: '149.25vh',
  });

  useEffect(() => {
    const apply = () => {
      const width = window.innerWidth;
      const height = window.innerHeight;
      if (width < 768) {
        setViewportScale({ zoom: 1, height: 'auto' });
        return;
      }
      // Natural size of the canvas the layout is designed against.
      const DESIGN_WIDTH = 2400; // matches the content's max-w-[2400px]
      const DESIGN_HEIGHT = 1612; // 1080 / 0.67 — the height the original zoom filled
      // Render a little larger than a strict fit (the strict height fit leaves a
      // bit of slack once the inner columns' own padding is taken into account)
      // while still keeping everything on screen.
      const FIT_BOOST = 1.12;
      const scale = Math.min(width / DESIGN_WIDTH, (height / DESIGN_HEIGHT) * FIT_BOOST, 1);
      // height compensates for the zoom so the canvas fills exactly one screen.
      setViewportScale({ zoom: scale, height: `${(100 / scale).toFixed(2)}vh` });
    };
    apply();
    window.addEventListener('resize', apply);
    window.addEventListener('orientationchange', apply);
    return () => {
      window.removeEventListener('resize', apply);
      window.removeEventListener('orientationchange', apply);
    };
  }, []);
  
  const attemptGeocode = async (targetLead: Lead) => {
    if (!targetLead.location || (targetLead.latitude && targetLead.longitude) || isGeocoding) return;
    
    setIsGeocoding(true);
    try {
      const geocoder = new window.google.maps.Geocoder();
      geocoder.geocode({ address: targetLead.location }, async (results, status) => {
        if (status === 'OK' && results && results[0]) {
          const loc = results[0].geometry.location;
          const lat = loc.lat();
          const lng = loc.lng();
          
          // Update local state
          setLead(prev => prev ? { ...prev, latitude: lat, longitude: lng } : null);
          
          // Update DB silently
          await supabase.from('leads').update({ latitude: lat, longitude: lng }).eq('id', targetLead.id);
          
          console.log('Successfully auto-geocoded lead:', targetLead.id);
        }
        setIsGeocoding(false);
      });
    } catch (err) {
      console.error('Auto-geocoding failed:', err);
      setIsGeocoding(false);
    }
  };

  const handleDivisionChange = async (newDivisionId: string) => {
    if (!lead) return;
    try {
      const { error } = await supabase
        .from('leads')
        .update({ division_id: newDivisionId || null })
        .eq('id', lead.id);

      if (error) throw error;

      setLead({ ...lead, division_id: newDivisionId || null });
      toast.success('Division updated successfully');
    } catch (err: any) {
      toast.error('Failed to update division: ' + err.message);
    }
  };

  const [editingCard, setEditingCard] = useState<string | null>(null);
  const [isRoofTypeDropdownOpen, setIsRoofTypeDropdownOpen] = useState(false);
  const [files, setFiles] = useState<any[]>([]);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [editForm, setEditForm] = useState<Partial<Lead>>({});
  const [currentImageIndex, setCurrentImageIndex] = useState(0);
  
  const [isPrimaryContactModalOpen, setIsPrimaryContactModalOpen] = useState(false);
  const [isMoreMenuOpen, setIsMoreMenuOpen] = useState(false);
  const [isAddBuildingModalOpen, setIsAddBuildingModalOpen] = useState(false);
  const [newBuildingAddress, setNewBuildingAddress] = useState('');
  const [newBuildingCoords, setNewBuildingCoords] = useState<{ lat: number | null, lng: number | null }>({ lat: null, lng: null });
  const [activeBuildingIndex, setActiveBuildingIndex] = useState(0);

  // When switching tabs, exit edit mode to prevent showing stale data from the previous tab
  useEffect(() => {
    if (editingCard === 'building') {
      setEditingCard(null);
    }
  }, [activeBuildingIndex]);

  const [isMarketConfirmOpen, setIsMarketConfirmOpen] = useState(false);
  const handleReferToResidential = async () => {
    if (!lead || !profile) return;
    try {
      const { error } = await supabase
        .from('leads')
        .update({
          building_type: 'Residential',
          assigned_to: null,
          bd_pipeline_status: null
        })
        .eq('id', lead.id);

      if (error) throw error;

      setLead({ ...lead, building_type: 'Residential', assigned_to: null, bd_pipeline_status: null });
      setIsReferDropdownOpen(false);
      toast.success('Lead referred to Residential (New Pool)');
    } catch (err: any) {
      toast.error('Failed to refer to Residential: ' + err.message);
    }
  };

  const handleReferToBD = async () => {
    if (!lead || !profile) return;
    try {
      const { error } = await supabase
        .from('leads')
        .update({
          bd_pipeline_status: 'Fresh',
          assigned_to: profile.id
        })
        .eq('id', lead.id);

      if (error) throw error;
      
      setLead({ ...lead, bd_pipeline_status: 'Fresh', assigned_to: profile.id });
      setIsReferDropdownOpen(false);
      toast.success('Lead moved to your BD pipeline');
    } catch (err: any) {
      toast.error('Failed to move to BD: ' + err.message);
    }
  };

  const handleReferLead = async () => {
    if (!selectedPartnerId) {
      toast.error('Please select a referral partner.');
      return;
    }

    const partner = partners.find(p => p.id === selectedPartnerId);
    if (!partner) return;

    try {
      // 1. Update lead source to match partner_id string (e.g. REF-XXXXXX)
      const { error: leadError } = await supabase
        .from('leads')
        .update({ lead_source: partner.partner_id })
        .eq('id', lead!.id);

      if (leadError) throw leadError;

      // 2. Insert into referral_tracking to link to partner dashboard
      const { error: trackError } = await supabase
        .from('referral_tracking')
        .insert({
          lead_id: lead!.id,
          partner_id: partner.id,
          kanban_status: 'NEW'
        });

      if (trackError && !trackError.message?.includes('duplicate key')) {
        throw trackError;
      }

      toast.success('Lead successfully linked to referral partner!');
      setIsReferModalOpen(false);
      await fetchLeadAndNotes();
    } catch (err: any) {
      toast.error('Failed to link referral: ' + err.message);
    }
  };

  const [isInHouseConfirmOpen, setIsInHouseConfirmOpen] = useState(false);
  const [salesStaff, setSalesStaff] = useState<any[]>([]);
  const [selectedSalesmanId, setSelectedSalesmanId] = useState<string | null>(null);
  const [isScheduling, setIsScheduling] = useState(false);
  const [availableSlots, setAvailableSlots] = useState<Date[]>([]);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [selectedSlot, setSelectedSlot] = useState<Date | null>(null);
  const [isWriteupOpen, setIsWriteupOpen] = useState(false);
  const [isPricePromotionModalOpen, setIsPricePromotionModalOpen] = useState(false);
  const [isSmsChatOpen, setIsSmsChatOpen] = useState(false);
  const [smsChatFromNumber, setSmsChatFromNumber] = useState<string | undefined>(undefined);
  const [companySmsNumber, setCompanySmsNumber] = useState<string>('');
  const [matchedContractors, setMatchedContractors] = useState<any[]>([]);
  const [selectedContractors, setSelectedContractors] = useState<string[]>([]);
  const [isFetchingMatches, setIsFetchingMatches] = useState(false);
  const [installerMatchScores, setInstallerMatchScores] = useState<{installer: any, score: number}[]>([]);
  const [isLoadingLeaderboard, setIsLoadingLeaderboard] = useState(false);
  const [isEditConfirmOpen, setIsEditConfirmOpen] = useState(false);
  const [pendingEditAction, setPendingEditAction] = useState<(() => void) | null>(null);
  const [isEmailModalOpen, setIsEmailModalOpen] = useState(false);
  const [emailModalType, setEmailModalType] = useState<'request_bills' | 'chase_bills' | 'custom' | undefined>(undefined);
  const [isCallBlockedModalOpen, setIsCallBlockedModalOpen] = useState(false);
  const [blockedTask, setBlockedTask] = useState<any>(null);
  const [selectedNote, setSelectedNote] = useState<LeadNote | null>(null);

  const { isLoaded } = useLoadScript({
    googleMapsApiKey: process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY || '',
    libraries,
  });

  useEffect(() => {
    if (isLoaded && lead && lead.location && (!lead.latitude || !lead.longitude)) {
      attemptGeocode(lead);
    }
  }, [isLoaded, lead?.id, lead?.location, lead?.latitude, lead?.longitude]);

  // Fetch company SMS number (used for replying to inbound SMS)
  useEffect(() => {
    const fetchCompanySmsNumber = async () => {
      try {
        const { data } = await supabase
          .from('system_settings')
          .select('value')
          .eq('key', 'company_sms_number')
          .maybeSingle();
        if (data?.value) {
          setCompanySmsNumber(data.value);
        }
      } catch (err) {
        console.error('Failed to fetch company SMS number:', err);
      }
    };
    fetchCompanySmsNumber();
  }, []);

  const [autocomplete, setAutocomplete] = useState<google.maps.places.Autocomplete | null>(null);
  const [buildingAutocomplete, setBuildingAutocomplete] = useState<google.maps.places.Autocomplete | null>(null);
  const onLoadAutocomplete = (autoC: google.maps.places.Autocomplete) => setAutocomplete(autoC);
  const onLoadBuildingAutocomplete = (autoC: google.maps.places.Autocomplete) => setBuildingAutocomplete(autoC);
  
  const onPlaceChanged = () => {
    if (autocomplete !== null) {
      const place = autocomplete.getPlace();
      if (place) {
        const lat = place.geometry?.location?.lat() || null;
        const lng = place.geometry?.location?.lng() || null;

        let finalAddress = place.formatted_address || place.name || '';
        if (place.name && place.formatted_address && !place.formatted_address.includes(place.name)) {
          finalAddress = `${place.name}, ${place.formatted_address}`;
        }

        setEditForm(prev => ({ 
          ...prev, 
          location: finalAddress || prev.location,
          latitude: lat,
          longitude: lng
        }));
      }
    }
  };

  const onBuildingPlaceChanged = () => {
    if (buildingAutocomplete !== null) {
      const place = buildingAutocomplete.getPlace();
      if (place) {
        const lat = place.geometry?.location?.lat() || null;
        const lng = place.geometry?.location?.lng() || null;
        
        let finalAddress = place.formatted_address || place.name || '';
        if (place.name && place.formatted_address && !place.formatted_address.includes(place.name)) {
          finalAddress = `${place.name}, ${place.formatted_address}`;
        }
        setNewBuildingAddress(finalAddress);
        setNewBuildingCoords({ lat, lng });
      }
    }
  };

  useEffect(() => {
    const calculateSystemSize = () => {
      const estKw = calculateEstimatedSystemSize(editForm.roof_size, editForm.monthly_spend, editForm.unit_rate, editForm.est_ann_consumption);
      if (estKw && estKw > 0) {
         setEditForm(prev => {
            if (prev.est_system_size === `${estKw.toFixed(1)} kW`) return prev;
            return { ...prev, est_system_size: `${estKw.toFixed(1)} kW` };
         });
      }
    };

    if (editingCard === 'building' || editingCard === 'opportunity' || editingCard === 'keyinfo') {
      calculateSystemSize();
    }
  }, [editForm.roof_size, editForm.monthly_spend, editForm.unit_rate, editingCard]);

  const { makeCall, activeCall } = useDialer();
  
  const notesEndRef = useRef<HTMLDivElement>(null);
  const typingTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const wasInCallRef = useRef(false);

  useEffect(() => {
    const handleActivity = () => {
      userActivityTimeRef.current = Date.now();
      if (isPostCallRef.current) {
        userDidActivityRef.current = true;
      }
    };
    window.addEventListener('mousedown', handleActivity);
    window.addEventListener('keydown', handleActivity);
    return () => {
      window.removeEventListener('mousedown', handleActivity);
      window.removeEventListener('keydown', handleActivity);
    };
  }, []);

  // Reset dial ref when lead changes
  useEffect(() => {
    hasDialedRef.current = false;
    isPostCallRef.current = false;
    userDidActivityRef.current = false;
    setAutoDialCountdown(null);
  }, [lead?.id]);

  // Dial on load if autodial is enabled
  useEffect(() => {
    if (isAutoDialEnabled && !activeCall && lead?.phone && !hasDialedRef.current) {
      hasDialedRef.current = true;
      onCallClick(lead.phone);
    }
  }, [isAutoDialEnabled, activeCall, lead?.phone, lead?.id]);

  useEffect(() => {
    // When the call ends, start the post-call sequence
    if (wasInCallRef.current && !activeCall && isAutoDialEnabled) {
      isPostCallRef.current = true;
      userDidActivityRef.current = false;
      userActivityTimeRef.current = Date.now(); // reset timer start
    }
    
    // When a call starts, clear post-call state
    if (!wasInCallRef.current && activeCall) {
      isPostCallRef.current = false;
      userDidActivityRef.current = false;
      setAutoDialCountdown(null);
    }
    
    wasInCallRef.current = !!activeCall;
  }, [activeCall, isAutoDialEnabled]);

  useEffect(() => {
    if (!isAutoDialEnabled) {
      setAutoDialCountdown(null);
      isPostCallRef.current = false;
      return;
    }

    const interval = setInterval(() => {
      if (isPostCallRef.current && !activeCall) {
        const timeSinceActivity = Date.now() - userActivityTimeRef.current;
        const remaining = Math.max(0, 8 - Math.floor(timeSinceActivity / 1000));
        
        setAutoDialCountdown(remaining);

        if (timeSinceActivity >= 8000) {
          // Time is up!
          isPostCallRef.current = false;
          setAutoDialCountdown(null);
          
          if (!userDidActivityRef.current) {
            // No activity -> mark as voicemail and move on
            if (packId || smartViewId) {
              handlePackDispositionRef.current('Voicemail');
            } else if (nextLeadId) {
              goToNextLeadRef.current();
            }
          } else {
            // Activity occurred -> move on (assuming they saved notes or something)
            if (packId || smartViewId) {
              handlePackDispositionRef.current('Call Back');
            } else if (nextLeadId) {
              goToNextLeadRef.current();
            }
          }
        }
      } else {
        setAutoDialCountdown(null);
      }
    }, 100);

    return () => clearInterval(interval);
  }, [isAutoDialEnabled, activeCall, nextLeadId, packId]);

  useEffect(() => {
    let mounted = true;
    const initPack = async () => {
      if (smartViewId && profile?.id) {
        // Handle SmartView dialing via localStorage queue
        const { data: sv } = await supabase.from('smart_views').select('*, lead_packs(*)').eq('id', smartViewId).maybeSingle();
        if (sv && mounted) setPackInfo(sv.lead_packs);

        const queueStr = localStorage.getItem('smartViewQueue');
        const queueTimeStr = localStorage.getItem('smartViewQueueTime');
        
        if (queueStr && queueTimeStr) {
          const queue = JSON.parse(queueStr);
          
          if (!id) {
            // Initial load of smart view, take first lead from queue
            if (queue.length > 0 && mounted) {
              const { data: nextData } = await supabase.rpc('reserve_next_lead_from_smartview_queue', {
                p_smart_view_id: smartViewId,
                p_lead_ids: queue,
                p_rep_id: profile.id,
                p_queue_time: new Date(parseInt(queueTimeStr)).toISOString()
              });

              if (nextData && nextData.length > 0 && mounted) {
                router.replace(`/sales-crm/lead-v2?smartview=${smartViewId}&id=${nextData[0].lead_id}`);
              } else {
                toast.error('No available leads in this SmartView queue!');
                if (mounted) setLoading(false);
              }
            } else {
              toast.error('No leads available in this SmartView queue!');
              if (mounted) setLoading(false);
            }
          } else {
            // We have an ID, figure out next and prev from queue
            const currentIndex = queue.indexOf(id);
            if (currentIndex !== -1) {
              if (currentIndex > 0 && mounted) setPrevLeadId(queue[currentIndex - 1]);
              if (currentIndex < queue.length - 1 && mounted) setNextLeadId(queue[currentIndex + 1]);
            }
            
            // Check membership based on SmartView item to get status
            const { data: svItem } = await supabase.from('smart_view_items').select('*, lead_pack_memberships(*)').eq('smart_view_id', smartViewId).eq('lead_id', id).maybeSingle();
            if (svItem && svItem.lead_pack_memberships && mounted) setPackMembership(svItem.lead_pack_memberships);
          }
        } else {
          // Fallback if no queue found
          if (!id) {
            toast.error('SmartView queue not found. Please start from the SmartView details page.');
            router.push(`/sales-crm/smart-views/${smartViewId}`);
          }
        }
      } else if (packId && profile?.id) {
        // Fetch pack info
      const { data: pack } = await supabase.from('lead_packs').select('*').eq('id', packId).maybeSingle();
      if (pack && mounted) setPackInfo(pack);

        // If no lead id is provided, reserve the next lead
        if (!id) {
          const { data, error } = await supabase.rpc('reserve_next_lead_in_pack', { p_lead_pack_id: packId, p_rep_id: profile.id });
          if (error) {
            toast.error('Error getting next lead: ' + error.message);
            if (mounted) setLoading(false);
          } else if (data) {
            if (mounted) router.replace(`/sales-crm/lead-v2?pack=${packId}&id=${data.lead_id}`);
          } else {
            toast.error('No leads available in this pack!');
            if (mounted) setLoading(false);
          }
        } else {
          // Check membership
          const { data: member } = await supabase.from('lead_pack_memberships').select('*').eq('lead_pack_id', packId).eq('lead_id', id).maybeSingle();
          if (member && mounted) setPackMembership(member);
        }
      }
    };
    initPack();
    return () => { mounted = false; };
  }, [packId, smartViewId, id, profile?.id, router]);

  // Heartbeat to keep the lead reserved if the rep takes a long time on the call
  useEffect(() => {
    if (!packId || !packMembership || !profile?.id) return;

    // Ping every 5 minutes (300,000 ms)
    const interval = setInterval(() => {
      supabase.rpc('extend_lead_pack_reservation', { p_membership_id: packMembership.id })
        .then(({ error }) => {
          if (error) console.error('Failed to extend lead reservation heartbeat:', error);
        });
    }, 300000);

    return () => clearInterval(interval);
  }, [packId, packMembership, profile?.id]);

  useEffect(() => {
    const fetchDivisions = async () => {
      const { data } = await supabase.from('divisions').select('*').order('name');
      if (data) setDivisions(data);
    };

    const fetchPartners = async () => {
      const { data } = await supabase
        .from('partners')
        .select(`
          id,
          partner_id,
          users (name)
        `)
        .order('created_at', { ascending: false });
      if (data) setPartners(data);
    };

    fetchDivisions();
    fetchPartners();

    if (id) {
      // Never show the previous lead's timeline on a newly selected lead.
      setNotes([]);

      fetchLeadAndNotes();
      fetchStaffUsers();
      fetchTasks();
      fetchCategories();

      // Real-time notes subscription
      const notesChannel = supabase
        .channel(`lead-notes-${id}`)
        .on('postgres_changes', { 
          event: '*', 
          table: 'lead_notes', 
          schema: 'public', 
          filter: `lead_id=eq.${id}` 
        }, (payload) => {
          // A disposition writes a note server-side, and its realtime event can
          // land after we've already navigated to the next lead. Drop anything
          // that isn't for the lead currently on screen, otherwise the previous
          // lead's note gets appended to the new lead's timeline.
          if (activeLeadIdRef.current !== id) return;
          const payloadLeadId = (payload.eventType === 'DELETE' ? payload.old : payload.new) as { lead_id?: string } | undefined;
          if (payloadLeadId?.lead_id && payloadLeadId.lead_id !== activeLeadIdRef.current) return;
          if (payload.eventType === 'INSERT') {
            const newNote = payload.new as LeadNote;
            setNotes(prev => {
              if (prev.find(n => n.id === newNote.id)) return prev;
              return [...prev, newNote].sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
            });
          } else if (payload.eventType === 'UPDATE') {
            const updatedNote = payload.new as LeadNote;
            setNotes(prev => prev.map(n => n.id === updatedNote.id ? updatedNote : n));
          } else if (payload.eventType === 'DELETE') {
            setNotes(prev => Array.isArray(prev) ? prev.filter(n => n.id !== payload.old.id) : prev);
          }
        })
        .subscribe();

      // Typing indicator subscription
      const presenceChannel = supabase.channel(`lead-presence-${id}`, {
        config: { presence: { key: profile?.id || 'unknown' } }
      });

      presenceChannel
        .on('presence', { event: 'sync' }, () => {
          const state = presenceChannel.presenceState();
          const typing: string[] = [];
          Object.values(state).forEach((presences: any) => {
            presences.forEach((p: any) => {
              if (p.isTyping && p.userId !== profile?.id) {
                typing.push(p.userName);
              }
            });
          });
          setTypingUsers(typing);
        })
        .on('presence', { event: 'join' }, () => {
          const state = presenceChannel.presenceState();
          const typing: string[] = [];
          Object.values(state).forEach((presences: any) => {
            presences.forEach((p: any) => {
              if (p.isTyping && p.userId !== profile?.id) {
                typing.push(p.userName);
              }
            });
          });
          setTypingUsers(typing);
        })
        .on('presence', { event: 'leave' }, () => {
          const state = presenceChannel.presenceState();
          const typing: string[] = [];
          Object.values(state).forEach((presences: any) => {
            presences.forEach((p: any) => {
              if (p.isTyping && p.userId !== profile?.id) {
                typing.push(p.userName);
              }
            });
          });
          setTypingUsers(typing);
        })
        .subscribe(async (status) => {
          if (status === 'SUBSCRIBED' && profile?.id) {
            await presenceChannel.track({
              userId: profile.id,
              userName: profile.name,
              isTyping: false
            });
          }
        });

      return () => {
        supabase.removeChannel(notesChannel);
        supabase.removeChannel(presenceChannel);
      };
    }
  }, [id, tab, profile?.id]);

  const [categories, setCategories] = useState<any[]>([]);

  useEffect(() => {
    // Scroll to bottom of notes when they load or update
    notesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [notes]);

  const fetchCategories = async () => {
    try {
      const { data, error } = await supabase.from('categories').select('id, name').order('name');
      if (!error && data) {
        setCategories(data);
      }
    } catch (e) {
      console.error(e);
    }
  };

  const fetchTasks = async () => {
    if (!id) return;
    try {
      const { data, error } = await supabase
        .from('lead_reminders')
        .select('*')
        .eq('lead_id', id)
        .eq('is_completed', false)
        .order('reminder_at', { ascending: true });
        
      if (!error && data) {
        setTasks(data);
      }
    } catch (e) {
      console.error(e);
    }
  };

  const handleCompleteTask = async (taskId: string) => {
    try {
      const { error } = await supabase
        .from('lead_reminders')
        .update({ is_completed: true })
        .eq('id', taskId);
      
      if (error) throw error;
      
      toast.success('Task completed');
      setTasks(tasks.filter(t => t.id !== taskId));
    } catch (error: any) {
      toast.error('Failed to complete task: ' + error.message);
    }
  };

  const fetchStaffUsers = async () => {
    try {
      const { data, error } = await supabase.rpc('get_staff_users');
      if (error) throw error;
      setStaffUsers(data || []);
    } catch (error) {
      console.error('Failed to load staff users', error);
    }
  };

  const fetchLeadAndNotes = async () => {
    if (!id) return;
    const targetId = id;
    activeLeadIdRef.current = targetId;
    const isStale = () => activeLeadIdRef.current !== targetId;
    try {
      setLoading(true);
      
      // Join with companies, buildings, and contacts for the full enriched view
      const leadQuery = supabase
        .from('leads')
        .select(`
          *,
          categories!leads_category_id_fkey (
            name
          ),
          companies!companies_lead_id_fkey (
            id, normalized_name, company_number, incorporation_date, sic_code, industry, employee_count, estimated_revenue, description,
            contacts (
              id, full_name, role, email, mobile, linkedin_url, confidence_score, source
            )
          ),
          buildings!buildings_lead_id_fkey (
            id, property_type, roof_type, roof_area_estimate, solar_potential_score, epc_rating, orientation, estimated_energy_usage, installation_complexity, max_array_panels_count, max_sunshine_hours_per_year, satellite_image_url, latitude, longitude, marketplace_notes, use_primary_notes, address, building_type, roof_condition, annual_consumption, grid_connection, shading_score, suitability_score
          )
        `)
        .eq('id', id)
        .maybeSingle();

      // Everything that only depends on the lead id is loaded at the same time.
      // Awaiting these one after another was the main reason the page felt slow:
      // notes and files only started loading after three sequential round-trips.
      const purchaseQuery = supabase
        .from('lead_purchases')
        .select('*')
        .eq('lead_id', id)
        .order('purchased_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      const filesQuery = supabase
        .from('files')
        .select('*')
        .eq('lead_id', id)
        .order('created_at', { ascending: false });

      const notesQuery = supabase
        .from('lead_notes')
        .select('*')
        .eq('lead_id', id)
        .order('created_at', { ascending: true });

      const grantsQuery = supabase
        .from('government_grants')
        .select('*')
        .order('updated_at', { ascending: false })
        .limit(5);

      const [leadRes, purchaseRes, filesRes, notesRes, grantsRes] = await Promise.all([
        leadQuery, purchaseQuery, filesQuery, notesQuery, grantsQuery,
      ]);

      if (leadRes.error) throw leadRes.error;
      const leadData = leadRes.data;
      if (!leadData) throw new Error('Lead not found or you do not have permission to view it.');
      if (isStale()) return;
      setLead(leadData);

      // These were all fetched in parallel above — publish the results now.
      if (!isStale()) {
        setLeadPurchase(purchaseRes.data || null);
        if (filesRes.data) setFiles(filesRes.data);
        if (!notesRes.error && notesRes.data) setNotes(notesRes.data);
        if (!grantsRes.error && grantsRes.data) setAvailableGrants(grantsRes.data);
        setIsBdLead(!!leadData.bd_pipeline_status);
      }

      // Resolve the installer that purchased the lead (Lead Owner). Depends on
      // the purchase result, so it runs after the batch above.
      const ownerClientId = purchaseRes.data?.client_id || leadData.client_id;
      if (ownerClientId) {
        const { data: ownerData } = await supabase
          .from('clients')
          .select('company_name, contact_name')
          .eq('id', ownerClientId)
          .maybeSingle();
        if (!isStale()) setLeadOwner(ownerData || null);
      } else if (!isStale()) {
        setLeadOwner(null);
      }

      // Extract other contacts if stored in JSON or similar (depends on DB structure)
      // For now we assume they might be in a separate table or json field.
      // We will parse `lead.other_contacts` if it exists.
      let parsedContacts = [];
      if (leadData.other_contacts) {
        if (typeof leadData.other_contacts === 'string') {
          try {
            parsedContacts = JSON.parse(leadData.other_contacts);
            if (!Array.isArray(parsedContacts)) {
              parsedContacts = [{ name: leadData.other_contacts, phone: leadData.other_contact_numbers }];
            }
          } catch (e) {
            parsedContacts = [{ name: leadData.other_contacts, phone: leadData.other_contact_numbers }];
          }
        } else if (Array.isArray(leadData.other_contacts)) {
          parsedContacts = leadData.other_contacts;
        }
      }
      setOtherContacts(parsedContacts);

      if (!packId) {
        const fetchNextPrev = async () => {
          let nextQuery = supabase.from('leads').select('id, last_dialed_at, created_at').eq('is_in_pack', false);
          if (tab === 'qualified') {
            nextQuery = nextQuery.eq('status', 'qualified');
          } else {
            nextQuery = nextQuery.neq('status', 'qualified');
          }
          
          if (leadData.last_dialed_at === null) {
            nextQuery = nextQuery.or(`and(last_dialed_at.is.null,or(created_at.lt.${leadData.created_at},and(created_at.eq.${leadData.created_at},id.lt.${leadData.id}))),last_dialed_at.not.is.null`);
          } else {
            nextQuery = nextQuery.or(`last_dialed_at.gt.${leadData.last_dialed_at},and(last_dialed_at.eq.${leadData.last_dialed_at},or(created_at.lt.${leadData.created_at},and(created_at.eq.${leadData.created_at},id.lt.${leadData.id})))`);
          }

          const nextPromise = nextQuery
            .is('being_dialed_by', null)
            .order('last_dialed_at', { ascending: true, nullsFirst: true })
            .order('created_at', { ascending: false })
            .order('id', { ascending: false })
            .limit(1)
            .then(({ data }) => setNextLeadId(!isStale() && data && data.length > 0 ? data[0].id : null));

          // Prev Lead Query
          let prevQuery = supabase.from('leads').select('id, last_dialed_at, created_at').eq('is_in_pack', false);
          if (tab === 'qualified') {
            prevQuery = prevQuery.eq('status', 'qualified');
          } else {
            prevQuery = prevQuery.neq('status', 'qualified');
          }
          
          if (leadData.last_dialed_at === null) {
            prevQuery = prevQuery.or(`and(last_dialed_at.is.null,or(created_at.gt.${leadData.created_at},and(created_at.eq.${leadData.created_at},id.gt.${leadData.id})))`);
          } else {
            prevQuery = prevQuery.or(`last_dialed_at.lt.${leadData.last_dialed_at},and(last_dialed_at.eq.${leadData.last_dialed_at},or(created_at.gt.${leadData.created_at},and(created_at.eq.${leadData.created_at},id.gt.${leadData.id}))),last_dialed_at.is.null`);
          }

          const prevPromise = prevQuery
            .is('being_dialed_by', null)
            .order('last_dialed_at', { ascending: false, nullsFirst: false })
            .order('created_at', { ascending: true })
            .order('id', { ascending: true })
            .limit(1)
            .then(({ data }) => setPrevLeadId(!isStale() && data && data.length > 0 ? data[0].id : null));

          await Promise.all([nextPromise, prevPromise]);
        };
        fetchNextPrev();
      } else {
        // We don't pre-fetch next/prev IDs for packs here because RPC handles it on disposition
        setNextLeadId(null);
        setPrevLeadId(null);
      }
      
    } catch (error: any) {
      if (!isStale()) toast.error('Failed to load lead details: ' + error.message);
    } finally {
      if (!isStale()) setLoading(false);
    }
  };

  const assignLead = async (userId: string) => {
    if (!lead) return;
    const newAssignedTo = userId === 'unassigned' ? null : userId;
    
    try {
      // If assigning to a user, ensure the lead becomes active (is_in_pack = true)
      // so it appears in their 'My Leads' counter on the Unqualified Leads page.
      const updatePayload: any = { assigned_to: newAssignedTo };
      if (newAssignedTo) {
        updatePayload.is_in_pack = true;
      }

      const { error } = await supabase
        .from('leads')
        .update(updatePayload)
        .eq('id', lead.id);

      if (error) throw error;
      setLead({ ...lead, ...updatePayload });
      toast.success('Lead assigned successfully');
    } catch (error: any) {
      toast.error('Failed to assign lead: ' + error.message);
    }
  };

  const updateLeadStatus = async (newStatus: string) => {
    if (!lead) return;
    try {
      const updatePayload: any = { status: newStatus };
      if (newStatus === 'qualified' || newStatus === 'marketplace') {
        updatePayload.qualified_at = new Date().toISOString();
      }
      
      if (newStatus === 'designing' && lead.region_id) {
        const { data: region } = await supabase.from('regions').select('installer_id').eq('id', lead.region_id).single();
        if (region && region.installer_id) {
          const { data: installer } = await supabase.from('installers').select('client_id').eq('id', region.installer_id).single();
          if (installer && installer.client_id) {
            updatePayload.assigned_to = installer.client_id;
            updatePayload.partner_plus_status = 'needs_designs';
          }
        }
      }
      
      const { error } = await supabase
        .from('leads')
        .update(updatePayload)
        .eq('id', lead.id);

      if (error) throw error;

      // Remove from smart views if status is one of the terminating ones
      if (['dnc', 'not viable', 'qualified', 'dead', 'sold', 'refunded', 'archive'].includes(newStatus.toLowerCase())) {
        await supabase.from('smart_view_items').delete().eq('lead_id', lead.id);
      }

      setLead({ ...lead, ...updatePayload });
      toast.success(updatePayload.assigned_to ? 'Status updated and assigned to Partner+ Kanban!' : 'Status updated');
    } catch (error: any) {
      toast.error('Failed to update status: ' + error.message);
    }
  };

  const onStatusTransitionSuccess = async (updatedData: any) => {
    if (leadPurchase) {
      const newPurchase = { ...leadPurchase, ...updatedData };
      setLeadPurchase(newPurchase);
      
      // If survey is happening today, add to Super Admin and Growth Manager's todo list
      if (updatedData.status === 'sat' && updatedData.metadata?.sat?.date) {
        const surveyDate = new Date(updatedData.metadata.sat.date);
        const today = new Date();
        
        // Use local date comparison to check if it's "today"
        const isToday = surveyDate.getFullYear() === today.getFullYear() &&
                        surveyDate.getMonth() === today.getMonth() &&
                        surveyDate.getDate() === today.getDate();

        if (isToday) {
          try {
            const { data: staff } = await supabase
              .from('users')
              .select('id')
              .in('role', ['super_admin', 'growth_manager']);
            
            if (staff && staff.length > 0) {
              const satData = updatedData.metadata.sat;
              const surveyTime = satData.time || '';
              const installer = satData.installer || 'Assigned Installer';
              
              // Format time (e.g., 14:00 to 2pm)
              let timeLabel = surveyTime;
              if (surveyTime.includes(':')) {
                const [h] = surveyTime.split(':').map(Number);
                const ampm = h >= 12 ? 'pm' : 'am';
                const displayH = h % 12 || 12;
                timeLabel = `${displayH}${ampm}`;
              }

              const reminders = staff.map(user => ({
                lead_id: lead?.id,
                user_id: user.id,
                reminder_at: new Date().toISOString(),
                content: `"${lead?.company || lead?.name}" survey at ${timeLabel} by ${installer} and to get feedback.`,
                is_completed: false
              }));
              
              await supabase.from('lead_reminders').insert(reminders);
              toast.success('Survey task added to admin todo list');
            }
          } catch (err) {
            console.error('Failed to create survey reminders', err);
          }
        }
      }
    }
  };

  const handleEditClick = (cardName: string) => {
    if (editingCard === cardName) {
      // Save
      saveEdit();
    } else {
      // Enter edit mode
      setEditingCard(cardName);
      if (cardName === 'building') {
        if (activeBuildingIndex > 0 && buildings.length >= activeBuildingIndex) {
          // Populating edit form with non-primary building data
          const b = buildings[activeBuildingIndex - 1];
          setEditForm({
            ...lead,
            location: b.address || '',
            building_type: b.building_type,
            roof_material: b.roof_type,
            roof_condition: b.roof_condition,
            est_ann_consumption: b.annual_consumption,
            electrical_supply: b.grid_connection,
            solar_location: b.orientation,
            roof_size: b.roof_area_estimate ? `${b.roof_area_estimate}` : null,
            epc_rating: b.epc_rating,
            marketplace_notes: b.marketplace_notes,
            use_primary_notes: b.use_primary_notes
          } as any);
        } else {
          // Explicitly clear building-specific fields for the primary location if they aren't on the lead object
          setEditForm({
            ...(lead || {}),
            location: lead?.location || ''
          } as any);
        }
      } else {
        setEditForm(lead || {});
      }
    }
  };

  const confirmPrimaryContactSave = async () => {
    if (!lead) return;
    try {
      const { id, created_at, clients, lead_notes, other_contacts, csv_data, companies, buildings, ...updatePayload } = editForm as any;
      const { error } = await supabase
        .from('leads')
        .update({
            name: updatePayload.name,
            company: updatePayload.company,
            job_title: updatePayload.job_title,
            email: updatePayload.email,
            phone: updatePayload.phone,
            secondary_phone: updatePayload.secondary_phone,
            linkedin_url: updatePayload.linkedin_url,
            domain: updatePayload.domain,
            marked_as_sold: updatePayload.marked_as_sold
          })
        .eq('id', lead.id);

      if (error) throw error;
      
      const { data: freshLead } = await supabase
        .from('leads')
        .select(`
          *,
          categories!leads_category_id_fkey (
            name
          ),
          companies!companies_lead_id_fkey (
            id, normalized_name, company_number, incorporation_date, sic_code, industry, employee_count, estimated_revenue, description,
            contacts (
              id, full_name, role, email, mobile, linkedin_url, confidence_score, source
            )
          ),
          buildings!buildings_lead_id_fkey (
            id, property_type, roof_type, roof_area_estimate, solar_potential_score, epc_rating, orientation, estimated_energy_usage, installation_complexity, max_array_panels_count, max_sunshine_hours_per_year, satellite_image_url, latitude, longitude, marketplace_notes, use_primary_notes, address, building_type, roof_condition, annual_consumption, grid_connection, shading_score, suitability_score
          )
        `)
        .eq('id', lead.id)
        .single();
        
      setLead(freshLead || { ...lead, ...updatePayload });
      setIsPrimaryContactModalOpen(false);
      setIsMoreMenuOpen(false);
      toast.success('Primary contact updated successfully');
      router.refresh();
    } catch (error: any) {
      toast.error('Failed to update contact: ' + error.message);
    }
  };

  const handlePrimaryContactSave = async () => {
    if (lead?.is_marketed) {
      setPendingEditAction(() => confirmPrimaryContactSave);
      setIsEditConfirmOpen(true);
    } else {
      await confirmPrimaryContactSave();
    }
  };

  const confirmSaveEdit = async () => {
    if (!lead) return;
    try {
      const { id, created_at, clients, lead_notes, other_contacts, csv_data, companies, buildings: leadBuildings, categories, ...updatePayload } = editForm as any;
      
      if (editingCard === 'building' && activeBuildingIndex > 0 && buildings.length >= activeBuildingIndex) {
        // Saving to non-primary building
        const b = buildings[activeBuildingIndex - 1];
        const buildingUpdate = {
          address: updatePayload.location,
          building_type: updatePayload.building_type,
          roof_type: updatePayload.roof_material,
          roof_condition: updatePayload.roof_condition,
          annual_consumption: updatePayload.est_ann_consumption,
          grid_connection: updatePayload.electrical_supply,
          orientation: updatePayload.solar_location,
          roof_area_estimate: updatePayload.roof_size ? parseFloat(updatePayload.roof_size) : null,
          epc_rating: updatePayload.epc_rating,
          marketplace_notes: updatePayload.marketplace_notes,
          use_primary_notes: updatePayload.use_primary_notes
        };

        const { error: buildingError } = await supabase
          .from('buildings')
          .update(buildingUpdate)
          .eq('id', b.id);

        if (buildingError) throw buildingError;
      } else {
        // Intercept building_type change to Residential to fully remove from commercial packs
        if (updatePayload.building_type && updatePayload.building_type.toLowerCase() === 'residential') {
          updatePayload.division_id = 'c59d862c-8379-47f8-a6ed-adb64104a9b9'; // Open Energy residential
          updatePayload.is_marketed = false; // Remove from marketplace packs
          if (['marketplace', 'dead', 'Intro'].includes(lead.status)) {
            updatePayload.status = 'new'; // Reset status so it appears in the Fresh column
          }
        }

        // Saving to primary lead record
        const { error } = await supabase
          .from('leads')
          .update(updatePayload)
          .eq('id', lead.id);

        if (error) throw error;
        
        // Remove from smart views if status is one of the terminating ones
        if (updatePayload.status && ['dnc', 'not viable', 'qualified', 'dead', 'sold', 'refunded', 'archive'].includes(updatePayload.status.toLowerCase())) {
          await supabase.from('smart_view_items').delete().eq('lead_id', lead.id);
        }
      }
      
      // Add activity if status changed to qualified
      if (updatePayload.status === 'qualified' && lead.status !== 'qualified' && profile) {
        await supabase.from('activities').insert([{
          lead_id: lead.id,
          user_id: profile.id,
          activity_type: 'qualified',
          description: `Lead status changed from ${lead.status} to qualified`,
          metadata: {
            old_status: lead.status,
            new_status: 'qualified'
          }
        }]);
      }
      
      // Force a fresh fetch to ensure all data is in sync
      const { data: freshLead } = await supabase
        .from('leads')
        .select(`
          *,
          categories!leads_category_id_fkey (
            name
          ),
          companies!companies_lead_id_fkey (
            id, normalized_name, company_number, incorporation_date, sic_code, industry, employee_count, estimated_revenue, description,
            contacts (
              id, full_name, role, email, mobile, linkedin_url, confidence_score, source
            )
          ),
          buildings!buildings_lead_id_fkey (
            id, property_type, roof_type, roof_area_estimate, solar_potential_score, epc_rating, orientation, estimated_energy_usage, installation_complexity, max_array_panels_count, max_sunshine_hours_per_year, satellite_image_url, latitude, longitude
          )
        `)
        .eq('id', lead.id)
        .maybeSingle();
        
      setLead(freshLead || { ...lead, ...updatePayload });
      setEditingCard(null);
      toast.success('Updated successfully');
      router.refresh();
    } catch (error: any) {
      toast.error('Failed to update: ' + error.message);
    }
  };

  const saveEdit = async () => {
    if (lead?.is_marketed) {
      setPendingEditAction(() => confirmSaveEdit);
      setIsEditConfirmOpen(true);
    } else {
      await confirmSaveEdit();
    }
  };

  const enhanceMarketplaceNotes = async () => {
    if (!editForm) return;
    setIsEnhancingNotes(true);
    try {
      const response = await fetch('/api/enhance-notes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          notes: (editForm as any).marketplace_notes,
          leadData: {
            monthly_spend: lead?.monthly_spend,
            timeframe: lead?.timeframe,
            roof_size: lead?.roof_size,
            payment_options: lead?.payment_options,
            property_type: lead?.property_type,
            industry: lead?.industry
          }
        })
      });

      if (!response.ok) {
        throw new Error('Failed to enhance notes');
      }

      const data = await response.json();
      if (data.enhancedNotes) {
        setEditForm({ ...editForm, marketplace_notes: data.enhancedNotes } as any);
        toast.success('Notes enhanced by AI');
      }
    } catch (err: any) {
      toast.error('Failed to enhance notes: ' + err.message);
    } finally {
      setIsEnhancingNotes(false);
    }
  };

  const enrichCompanyData = async () => {
    if (!lead || !lead.company) {
      toast.error('Lead does not have a company name.');
      return;
    }
    setIsEnrichingCompany(true);
    try {
      const response = await fetch('/api/enrich-company', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          companyName: lead.company,
          location: lead.location,
          leadId: lead.id
        })
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.error || 'Failed to enrich company data');
      }

      const data = await response.json();
      if (data.enrichmentData) {
        setLead({
          ...lead,
          csv_data: {
            ...lead.csv_data,
            ch_enrichment: data.enrichmentData
          }
        });
        toast.success('Company data pulled from Companies House');
      }
    } catch (err: any) {
      toast.error('Enrichment failed: ' + err.message);
    } finally {
      setIsEnrichingCompany(false);
    }
  };

  const clearEnrichmentData = async () => {
    if (!lead) return;
    
    try {
      // Optimistic local update
      const updatedCsvData = { ...lead.csv_data };
      delete updatedCsvData.ch_enrichment;
      
      setLead({
        ...lead,
        csv_data: updatedCsvData
      });

      // DB Update
      const { error } = await supabase
        .from('leads')
        .update({ csv_data: updatedCsvData })
        .eq('id', lead.id);

      if (error) throw error;
      toast.success('Companies House data cleared');
    } catch (error) {
      console.error('Error clearing company data:', error);
      toast.error('Failed to clear data');
    }
  };

  const markAsSoleTrader = async () => {
    if (!lead) return;
    try {
      const updatedCsvData = { ...(lead.csv_data || {}) };
      updatedCsvData.ch_enrichment = {
        is_sole_trader: true,
        company_number: "N/A",
        active_company: "Sole Trader",
        years_trading: "N/A",
        positive_net_assets: "N/A",
        latest_accounts_filed: "N/A",
        insolvency_indicators: "N/A",
        charges: "N/A",
        number_of_directors: "1",
        finance_grade: "N/A",
        finance_score_label: "Sole Trader (No CH Data)"
      };

      setLead({
        ...lead,
        csv_data: updatedCsvData
      });

      const { error } = await supabase
        .from('leads')
        .update({ csv_data: updatedCsvData })
        .eq('id', lead.id);

      if (error) throw error;
      toast.success('Marked as Sole Trader');
    } catch (error) {
      console.error('Error marking as sole trader:', error);
      toast.error('Failed to mark as sole trader');
    }
  };

  const openMarketConfirmModal = async () => {
    setIsMarketConfirmOpen(true);
    if (!lead) return;
    setIsFetchingMatches(true);
    try {
      const { data, error } = await supabase
        .rpc('get_matched_contractors_for_lead', { p_lead_id: lead.id });
      if (error) throw error;
      setMatchedContractors(data || []);
      setSelectedContractors((data || []).map((c: any) => c.id));
    } catch (err) {
      console.error('Failed to fetch matched contractors', err);
    } finally {
      setIsFetchingMatches(false);
    }
  };

  useEffect(() => {
    if (isInHouseConfirmOpen && profile) {
      const fetchSalesStaff = async () => {
        let roleToFilter = lead?.lead_type === 'residential' ? 'Residential Sales' : 'Commercial Sales';
        
        const { data, error } = await supabase
          .from('users')
          .select('id, name, role, division_id')
          .eq('role', roleToFilter)
          .eq('division_id', lead?.division_id || profile.division_id);
        
        if (!error && data) {
          setSalesStaff(data);
        }
      };
      fetchSalesStaff();
    }
  }, [isInHouseConfirmOpen, profile, lead?.division_id]);

  useEffect(() => {
    const fetchMatches = async () => {
      if (!lead) return;
      setIsLoadingLeaderboard(true);
      
      // Installers in the CRM are represented by contractors with 'onboarded' status
      const { data, error } = await supabase
        .from('contractors')
        .select('*, clients(min_system_size_kw, preferred_roof_types, service_areas)')
        .eq('status', 'onboarded');
        
      if (!error && data) {
        const scored = data.map(contractor => {
          // Combine the contractor data with their client preferences
          const prefs = contractor.clients ? {
            min_system_size_kw: contractor.clients.min_system_size_kw,
            preferred_roof_types: contractor.clients.preferred_roof_types,
            service_areas: contractor.clients.service_areas,
            latitude: contractor.latitude,
            longitude: contractor.longitude
          } : {
            latitude: contractor.latitude,
            longitude: contractor.longitude
          };
          
          return {
            installer: contractor,
            score: calculateMatchScore(lead, prefs)
          };
        }).sort((a, b) => b.score - a.score);
        
        setInstallerMatchScores(scored);
      } else if (error) {
        console.error('Error fetching matches:', error);
      }
      setIsLoadingLeaderboard(false);
    };

    fetchMatches();
  }, [lead]);

  const fetchAvailability = async (userId: string) => {
    setLoadingSlots(true);
    try {
      const start = new Date();
      start.setHours(0, 0, 0, 0);
      const end = new Date();
      end.setDate(end.getDate() + 7); // Check next 7 days

      const res = await fetch(`/api/google/calendar/events?userId=${userId}&timeMin=${start.toISOString()}&timeMax=${end.toISOString()}`);
      
      let events = [];
      if (res.ok) {
        const data = await res.json();
        if (data.error === 'NOT_CONNECTED') {
          console.warn('Google Calendar user not connected. Falling back to all slots available.');
          events = [];
        } else if (Array.isArray(data)) {
          events = data;
        } else if (data.items) {
          events = data.items;
        } else {
          events = data; // fallback
        }
      } else {
        console.warn('Google Calendar fetch failed. Falling back to all slots available.');
      }

      // Generate slots: 9 AM to 6 PM, 1 hour each, 15 min buffer
      const slots: Date[] = [];
      for (let i = 0; i < 7; i++) {
        const day = new Date();
        day.setDate(day.getDate() + i);
        day.setMinutes(0, 0, 0);
        
        // Skip weekends
        if (day.getDay() === 0 || day.getDay() === 6) continue;

        for (let hour = 9; hour < 18; hour++) {
          const slotStart = new Date(day);
          slotStart.setHours(hour, 0, 0, 0);
          
          const slotEnd = new Date(slotStart);
          slotEnd.setHours(hour + 1, 0, 0, 0);

          // Check for conflicts (including 15 min buffer)
          const bufferStart = new Date(slotStart);
          bufferStart.setMinutes(-15);
          const bufferEnd = new Date(slotEnd);
          bufferEnd.setMinutes(15);

          const hasConflict = events.some((event: any) => {
            const eventStart = new Date(event.start?.dateTime || event.start?.date);
            const eventEnd = new Date(event.end?.dateTime || event.end?.date);
            return (eventStart < bufferEnd && eventEnd > bufferStart);
          });

          if (!hasConflict && slotStart > new Date()) {
            slots.push(slotStart);
          }
        }
      }
      setAvailableSlots(slots);
    } catch (err) {
      console.error('Error fetching availability:', err);
      toast.error('Could not fetch salesman availability. Make sure they have connected Google Calendar.');
    } finally {
      setLoadingSlots(false);
    }
  };

  const handleSendInHouse = async () => {
    if (!lead || !selectedSalesmanId || !selectedSlot) return;
    try {
      setLoading(true);
      
      // 1. Create Google Calendar event for the salesman
      const slotEnd = new Date(selectedSlot);
      slotEnd.setHours(slotEnd.getHours() + 1);

      const eventRes = await fetch('/api/google/calendar/events', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: selectedSalesmanId,
          summary: `Lead: ${lead.company || lead.name}`,
          description: `Appointment for lead ${lead.id}. Location: ${lead.location || 'N/A'}. Phone: ${lead.phone}`,
          start: { dateTime: selectedSlot.toISOString() },
          end: { dateTime: slotEnd.toISOString() }
        })
      });

      const errData = await eventRes.json();
      if (!eventRes.ok || errData.error) {
        throw new Error(errData.error || errData.message || 'Failed to create calendar event');
      }

      // 2. Update lead status and assignment
      const { error } = await supabase
        .from('leads')
        .update({ 
          status: 'awaiting_sales',
          sales_pipeline_status: 'Upcoming',
          assigned_to: selectedSalesmanId,
          booking_date: selectedSlot.toISOString()
        })
        .eq('id', lead.id);

      if (error) throw error;

      await fetchLeadAndNotes();
      setIsInHouseConfirmOpen(false);
      setIsScheduling(false);
      setSelectedSalesmanId(null);
      setSelectedSlot(null);
      toast.success('Lead sent to In-House Sales and appointment booked!');
    } catch (err: any) {
      console.error('Error sending in-house:', err);
      toast.error(err.message || 'Failed to send lead in-house');
    } finally {
      setLoading(false);
    }
  };

  const handleMarketLead = async (pushToWhatsapp: boolean) => {
    if (!lead) return;
    try {
      setLoading(true);
      const { error } = await supabase
        .from('leads')
        .update({ 
          is_marketed: true, 
          status: 'marketplace', 
          push_to_whatsapp: pushToWhatsapp,
          qualified_at: new Date().toISOString()
        })
        .eq('id', lead.id);

      if (error) throw error;
      
      // Directly trigger the broadcast API from the client to avoid relying on Supabase pg_net trigger
      // which can fail in production if base_url is not correctly configured in the database settings.
      if (pushToWhatsapp) {
        fetch('/api/marketplace/broadcast', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            record: { ...lead, is_marketed: true, push_to_whatsapp: true },
            selectedContractorIds: selectedContractors
          })
        }).then(async res => {
          if (!res.ok) {
            const errData = await res.json();
            console.error('Broadcast endpoint returned error:', errData);
            toast.error('Failed to send WhatsApp broadcast.');
          } else {
            const data = await res.json();
            console.log('Broadcast success:', data);
            if (data.errors && data.errors.length > 0) {
              toast.error('Twilio Error: ' + data.errors[0].error);
            }
          }
        }).catch(err => console.error('Broadcast fetch failed:', err));
      }

      setLead({ ...lead, is_marketed: true, status: 'marketplace' });
      setIsMarketConfirmOpen(false);
      toast.success(pushToWhatsapp ? 'Lead pushed to marketplace and contractors notified via WhatsApp!' : 'Lead pushed to marketplace (No WhatsApp notifications sent)');
      router.refresh();
    } catch (err: any) {
      toast.error('Failed to market lead: ' + err.message);
    } finally {
      setLoading(false);
    }
  };

  const setReminder = async (reminderAt: string, content: string) => {
    if (!lead || !profile) return;
    try {
      const { error: reminderError } = await supabase
        .from('lead_reminders')
        .insert([{
          lead_id: lead.id,
          user_id: profile.id,
          reminder_at: reminderAt,
          content: content
        }]);

      if (reminderError) throw reminderError;

      // Sync with Google Calendar
      try {
        const start = reminderAt;
        const end = addMinutes(new Date(reminderAt), 30).toISOString();
        
        await fetch('/api/google/calendar/events', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            userId: profile.id,
            summary: `Call: ${lead.company || lead.name}`,
            description: `Lead Task: ${content}\n\nLead View: ${window.location.origin}/sales-crm/lead-v2?id=${lead.id}`,
            location: lead.location || '',
            start,
            end
          })
        });
      } catch (googleError) {
        console.error('Failed to sync with Google Calendar:', googleError);
        // We don't throw here to avoid blocking the local task creation
      }

      const { data: noteData, error: noteError } = await supabase
        .from('lead_notes')
        .insert([{
          lead_id: lead.id,
          user_id: profile.id,
          author_name: profile.name,
          content: `📅 Reminder set for ${new Date(reminderAt).toLocaleString()}: ${content}`
        }])
        .select()
        .single();

      if (noteError) throw noteError;
      
      await supabase.from('leads').update({ last_dialed_at: new Date().toISOString() }).eq('id', lead.id);
      
      setNotes(prev =>
        prev.find(n => n.id === noteData.id)
          ? prev
          : [...prev, noteData].sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime())
      );
      fetchTasks();
      setIsCalendarModalOpen(false);
      toast.success('Task added successfully');
    } catch (error: any) {
      toast.error('Failed to set task: ' + error.message);
    }
  };

  const handleAddContact = async () => {
    if (!lead || !newContactName.trim()) return;
    try {
      const newContact = { name: newContactName, role: newContactRole, email: newContactEmail, phone: newContactPhone };
      let updatedContacts = [];
      
      // Attempt to parse existing contacts if it's a JSON string
      if (typeof lead.other_contacts === 'string') {
        try {
          const parsed = JSON.parse(lead.other_contacts);
          if (Array.isArray(parsed)) {
            updatedContacts = parsed;
          } else {
            updatedContacts = [{ name: lead.other_contacts }];
          }
        } catch (e) {
          updatedContacts = [{ name: lead.other_contacts }];
        }
      } else if (Array.isArray(lead.other_contacts)) {
        updatedContacts = [...lead.other_contacts];
      } else if (otherContacts && otherContacts.length > 0) {
        updatedContacts = [...otherContacts];
      }
      
      if (editingContactIndex !== null) {
        updatedContacts[editingContactIndex] = newContact;
      } else {
        updatedContacts.push(newContact);
      }
      
      const { error } = await supabase
        .from('leads')
        .update({ other_contacts: JSON.stringify(updatedContacts) })
        .eq('id', lead.id);

      if (error) throw error;
      
      setOtherContacts(updatedContacts);
      setLead({ ...lead, other_contacts: JSON.stringify(updatedContacts) as any });
      setIsAddContactModalOpen(false);
      setEditingContactIndex(null);
      setNewContactName('');
      setNewContactRole('');
      setNewContactEmail('');
      setNewContactPhone('');
      toast.success(editingContactIndex !== null ? 'Contact updated' : 'Contact added');
    } catch (error: any) {
      toast.error('Failed to save contact: ' + error.message);
    }
  };

  const handleDeleteContact = async (index: number) => {
    if (!lead || !window.confirm('Are you sure you want to delete this contact?')) return;
    try {
      let updatedContacts = [...otherContacts];
      updatedContacts.splice(index, 1);
      
      const { error } = await supabase
        .from('leads')
        .update({ other_contacts: JSON.stringify(updatedContacts) })
        .eq('id', lead.id);

      if (error) throw error;
      
      setOtherContacts(updatedContacts);
      setLead({ ...lead, other_contacts: JSON.stringify(updatedContacts) as any });
      toast.success('Contact deleted');
    } catch (error: any) {
      toast.error('Failed to delete contact: ' + error.message);
    }
  };

  const submitNote = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!newNote.trim()) {
      return;
    }
    
    if (!profile) {
      toast.error('Error: User profile not loaded yet.');
      return;
    }
    
    if (!lead) {
      toast.error('Error: Lead data not loaded yet.');
      return;
    }

    // A second submit (fast double click / Enter) would insert the note twice.
    if (isSubmittingNoteRef.current) return;
    isSubmittingNoteRef.current = true;

    try {
      const targetLeadId = lead.id;
      const payload = {
        lead_id: targetLeadId,
        user_id: profile.id,
        author_name: profile.name || 'User',
        content: newNote.trim()
      };
      console.log('Submitting note payload:', payload);

      const { data, error } = await supabase
        .from('lead_notes')
        .insert([payload])
        .select()
        .single();

      if (error) {
        console.error('Note insert error:', error);
        throw error;
      }
      
      const { error: updateError } = await supabase.from('leads').update({ last_dialed_at: new Date().toISOString() }).eq('id', targetLeadId);
      if (updateError) {
        console.error('Failed to update last_dialed_at:', updateError);
      }
      
      // The realtime INSERT handler may have already added this note, so dedupe.
      // Only touch the list if this note's lead is still the one on screen —
      // otherwise a slow insert would append onto the next lead's timeline.
      if (activeLeadIdRef.current === targetLeadId) {
        setNotes(prev =>
          prev.find(n => n.id === data.id)
            ? prev
            : [...prev, data].sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime())
        );
        setNewNote('');
      }
      handleTyping(false);
    } catch (error: any) {
      console.error('Submit note caught error:', error);
      toast.error('Failed to add note: ' + error.message);
    } finally {
      isSubmittingNoteRef.current = false;
    }
  };

  const togglePinNote = async (noteId: string, currentPinned: boolean) => {
    try {
      const { error } = await supabase
        .from('lead_notes')
        .update({ is_pinned: !currentPinned })
        .eq('id', noteId);

      if (error) throw error;
      setNotes(prev => prev.map(n => n.id === noteId ? { ...n, is_pinned: !currentPinned } : n));
    } catch (error: any) {
      toast.error('Failed to pin note: ' + error.message);
    }
  };

  const handleTyping = async (isTyping: boolean) => {
    try {
      if (!profile?.id) return;
      const presenceChannel = supabase.channel(`lead-presence-${id}`);
      
      if (presenceChannel.state === 'joined') {
        await presenceChannel.track({
          userId: profile.id,
          userName: profile.name || 'User',
          isTyping
        });
      }
    } catch (e) {
      console.error('Presence error:', e);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files || e.target.files.length === 0 || !lead || !profile) return;
    const selectedFiles = Array.from(e.target.files);
    const leadId = lead.id;
    const userId = profile.id;
    const userName = profile.name;

    try {
      setUploadingFile(true);

      const uploaded: any[] = [];
      let failures = 0;

      for (const file of selectedFiles) {
        try {
          const fileExt = file.name.split('.').pop();
          const fileName = `${leadId}/${Date.now()}_${Math.random().toString(36).substring(7)}.${fileExt}`;

          const { error: uploadError } = await supabase.storage
            .from('lead_documents')
            .upload(fileName, file);

          if (uploadError) {
            if (uploadError.message.includes('bucket not found')) {
              toast.error('Storage bucket "lead_documents" is missing in Supabase.');
              break;
            }
            throw uploadError;
          }

          const { data: { publicUrl } } = supabase.storage
            .from('lead_documents')
            .getPublicUrl(fileName);

          let fileType = 'pdf';
          if (fileExt?.includes('xls') || fileExt?.includes('csv')) fileType = 'excel';
          if (fileExt?.match(/(jpg|jpeg|png|gif)/i)) fileType = 'image';

          const { data: newFile, error: dbError } = await supabase
            .from('files')
            .insert([{
              lead_id: leadId,
              uploader_id: userId,
              file_name: file.name,
              file_url: publicUrl,
              file_type: fileType,
              file_size: file.size
            }])
            .select()
            .single();

          if (dbError) throw dbError;

          uploaded.push(newFile);

          // Also log it in notes
          await supabase.from('lead_notes').insert([{
            lead_id: leadId,
            user_id: userId,
            author_name: userName,
            content: `📎 Uploaded a file: ${file.name}`
          }]);
        } catch (fileError) {
          console.error(`Failed to upload ${file.name}:`, fileError);
          failures++;
        }
      }

      if (uploaded.length) {
        setFiles(prev => [...uploaded, ...prev]);
      }

      if (uploaded.length && !failures) {
        toast.success(uploaded.length === 1 ? 'File uploaded successfully' : `${uploaded.length} files uploaded successfully`);
      } else if (uploaded.length && failures) {
        toast.error(`${uploaded.length} file${uploaded.length > 1 ? 's' : ''} uploaded, ${failures} failed`);
      } else if (failures) {
        toast.error(`Failed to upload ${failures} file${failures > 1 ? 's' : ''}`);
      }

      if (uploaded.length) router.refresh();
    } finally {
      setUploadingFile(false);
      // Reset input
      e.target.value = '';
    }
  };

  const handleAudioUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files || e.target.files.length === 0 || !lead || !profile) return;
    const file = e.target.files[0];
    
    try {
      setUploadingFile(true);
      const fileExt = file.name.split('.').pop();
      const fileName = `${lead.id}/${Date.now()}_${Math.random().toString(36).substring(7)}.${fileExt}`;
      
      const { error: uploadError } = await supabase.storage
        .from('lead_documents')
        .upload(fileName, file);

      if (uploadError) {
        if (uploadError.message.includes('bucket not found')) {
           toast.error('Storage bucket "lead_documents" is missing in Supabase.');
           setUploadingFile(false);
           return;
        }
        throw uploadError;
      }

      const { data: { publicUrl } } = supabase.storage
        .from('lead_documents')
        .getPublicUrl(fileName);

      const fileType = 'audio';

      const { data: newFile, error: dbError } = await supabase
        .from('files')
        .insert([{
          lead_id: lead.id,
          uploader_id: profile.id,
          file_name: file.name,
          file_url: publicUrl,
          file_type: fileType,
          file_size: file.size
        }])
        .select()
        .single();

      if (dbError) throw dbError;

      setFiles(prev => [newFile, ...prev]);
      
      // Also log it in notes
      await supabase.from('lead_notes').insert([{
        lead_id: lead.id,
        user_id: profile.id,
        author_name: profile.name,
        content: `🎧 Uploaded a call recording: ${file.name}`
      }]);
      
      toast.success('Audio file uploaded successfully');
      router.refresh();
    } catch (error: any) {
      toast.error('Failed to upload audio: ' + error.message);
    } finally {
      setUploadingFile(false);
      e.target.value = '';
    }
  };

  const deleteFile = async (fileId: string) => {
    try {
      const { error } = await supabase
        .from('files')
        .delete()
        .eq('id', fileId);

      if (error) throw error;
      setFiles(prev => Array.isArray(prev) ? prev.filter(f => f.id !== fileId) : prev);
      toast.success('File deleted');
      router.refresh();
    } catch (error: any) {
      toast.error('Failed to delete file: ' + error.message);
    }
  };

  const handleBuildingImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files || e.target.files.length === 0 || !lead) return;
    const file = e.target.files[0];
    
    try {
      toast.loading('Uploading image...', { id: 'building-upload' });
      const fileExt = file.name.split('.').pop();
      const fileName = `buildings/${lead.id}/${Date.now()}_${Math.random().toString(36).substring(7)}.${fileExt}`;
      
      const { error: uploadError } = await supabase.storage
        .from('lead-photos')
        .upload(fileName, file);

      if (uploadError) {
        if (uploadError.message.includes('bucket not found')) {
           throw new Error('Storage bucket "lead-photos" is missing.');
        }
        throw uploadError;
      }

      const { data: { publicUrl } } = supabase.storage
        .from('lead-photos')
        .getPublicUrl(fileName);

      const newPhotos = [publicUrl, ...(lead.photos || [])];
      const { error } = await supabase.from('leads').update({ photos: newPhotos }).eq('id', lead.id);
      
      if (error) throw error;
      
      setLead({ ...lead, photos: newPhotos });
      toast.success('Building image updated', { id: 'building-upload' });
      router.refresh();
    } catch (error: any) {
      toast.error('Failed to upload image: ' + error.message, { id: 'building-upload' });
    } finally {
      e.target.value = '';
    }
  };

  const handleBuildingImageDelete = async () => {
    if (!lead || !lead.photos || lead.photos.length === 0) return;
    try {
      const newPhotos = [...lead.photos];
      newPhotos.splice(currentImageIndex, 1);
      const { error } = await supabase.from('leads').update({ photos: newPhotos }).eq('id', lead.id);
      if (error) throw error;
      
      setLead({ ...lead, photos: newPhotos });
      if (currentImageIndex >= newPhotos.length && newPhotos.length > 0) {
        setCurrentImageIndex(newPhotos.length - 1);
      } else if (newPhotos.length === 0) {
        setCurrentImageIndex(0);
      }
      
      toast.success('Building image removed');
      router.refresh();
    } catch (error: any) {
      toast.error('Failed to remove image: ' + error.message);
    }
  };

  const autoCalculateRoofSize = async () => {
    const addressToUse = (editForm as any).location || (editForm as any).address;
    if (!addressToUse) {
      toast.error('Please enter an address first');
      return;
    }
    setIsCalculatingRoof(true);
    const toastId = toast.loading('Calculating roof size...');
    try {
      const res = await fetch('/api/solar-roof-size', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ address: addressToUse })
      });
      const data = await res.json();
      if (res.ok && data.roof_size) {
        setEditForm(prev => ({ ...prev, roof_size: data.roof_size.toString() } as any));
        toast.success('Roof size calculated successfully', { id: toastId });
      } else {
        toast.error(data.error || 'Failed to calculate roof size', { id: toastId });
      }
    } catch (error) {
      toast.error('An error occurred while calculating roof size', { id: toastId });
    } finally {
      setIsCalculatingRoof(false);
    }
  };

  const handleAddBuilding = async () => {
    if (!lead || !newBuildingAddress.trim()) return;

    try {
      toast.loading('Adding location...', { id: 'add-building' });
      
      const { data, error } = await supabase
        .from('buildings')
        .insert([{
          lead_id: lead.id,
          address: newBuildingAddress,
          latitude: newBuildingCoords.lat,
          longitude: newBuildingCoords.lng,
          use_primary_notes: true
        }])
        .select()
        .single();

      if (error) throw error;

      // Refresh lead to get new buildings array
      await fetchLeadAndNotes();
      
      setNewBuildingAddress('');
      setNewBuildingCoords({ lat: null, lng: null });
      setIsAddBuildingModalOpen(false);
      setActiveBuildingIndex(buildings.length + 1); // Switch to the new building
      
      toast.success('Additional location added', { id: 'add-building' });
    } catch (error: any) {
      toast.error('Failed to add location: ' + error.message, { id: 'add-building' });
    }
  };

  const onNoteInputChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setNewNote(e.target.value);
    handleTyping(true);
    
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = setTimeout(() => {
      handleTyping(false);
    }, 2000);
  };

  const goToNextLead = async () => {
    if (packId && packMembership) {
      // If we are in a pack but haven't dispositioned, we shouldn't just skip, but if we do:
      // We could release the lead or just get the next one.
      toast.error('Please use the disposition buttons at the bottom to progress in a Lead Pack.');
      return;
    }
    
    if (smartViewId) {
        const queueStr = localStorage.getItem('smartViewQueue');
        const queueTimeStr = localStorage.getItem('smartViewQueueTime');
        
        if (queueStr && queueTimeStr) {
          const queue = JSON.parse(queueStr);
          const currentIndex = queue.indexOf(id);
          const remainingQueue = currentIndex !== -1 ? queue.slice(currentIndex + 1) : queue;
          
          if (remainingQueue.length > 0) {
            const { data: nextData } = await supabase.rpc('reserve_next_lead_from_smartview_queue', {
              p_smart_view_id: smartViewId,
              p_lead_ids: remainingQueue,
              p_rep_id: profile?.id,
              p_queue_time: new Date(parseInt(queueTimeStr)).toISOString()
            });

            if (nextData && nextData.length > 0) {
              router.replace(`/sales-crm/lead-v2?smartview=${smartViewId}&id=${nextData[0].lead_id}&tab=${tab}`);
            } else {
              toast.success('SmartView completed! No more available leads.');
              router.push(`/sales-crm/smart-views/${smartViewId}`);
            }
          }
        }
    } else if (nextLeadId) {
      router.push(`/sales-crm/lead-v2?id=${nextLeadId}&tab=${tab}`);
    }
  };
  goToNextLeadRef.current = goToNextLead;

  const handlePackDisposition = async (disposition: string) => {
    if ((!packId && !smartViewId) || !packMembership || !profile?.id) return;
    try {
      setLoading(true);
      // Save disposition
      const { error } = await supabase.rpc('complete_lead_in_pack', {
        p_membership_id: packMembership.id,
        p_disposition: disposition,
        p_notes: newNote || disposition
      });
      if (error) throw error;
      
      // If the disposition is terminating, remove from all smart views
      if (['dnc', 'not viable', 'qualified'].includes(disposition.toLowerCase())) {
        await supabase.from('smart_view_items').delete().eq('lead_id', id);
      }

      if (newNote) {
        await submitNote();
      }

      toast.success('Lead completed. Loading next...');

      // Fetch next lead
      if (smartViewId) {
        const queueStr = localStorage.getItem('smartViewQueue');
        const queueTimeStr = localStorage.getItem('smartViewQueueTime');
        
        if (queueStr && queueTimeStr) {
          const queue = JSON.parse(queueStr);
          const currentIndex = queue.indexOf(id);
          const remainingQueue = currentIndex !== -1 ? queue.slice(currentIndex + 1) : queue;
          
          if (remainingQueue.length > 0) {
            const { data: nextData, error: nextError } = await supabase.rpc('reserve_next_lead_from_smartview_queue', {
              p_smart_view_id: smartViewId,
              p_lead_ids: remainingQueue,
              p_rep_id: profile.id,
              p_queue_time: new Date(parseInt(queueTimeStr)).toISOString()
            });

            if (nextError) {
              toast.error('Error getting next lead: ' + nextError.message);
              setLoading(false);
            } else if (nextData && nextData.length > 0) {
              router.replace(`/sales-crm/lead-v2?smartview=${smartViewId}&id=${nextData[0].lead_id}&tab=${tab}`);
            } else {
              toast.success('SmartView completed! No more available leads.');
              router.push(`/sales-crm/smart-views/${smartViewId}`);
            }
          } else {
            toast.success('SmartView completed! No more leads available.');
            router.push(`/sales-crm/smart-views/${smartViewId}`);
          }
        }
      } else {
        const { data: nextData, error: nextError } = await supabase.rpc('reserve_next_lead_in_pack', { 
          p_lead_pack_id: packId, 
          p_rep_id: profile.id 
        });

        if (nextError) throw nextError;

        if (nextData && nextData.lead_id) {
          router.replace(`/sales-crm/lead-v2?pack=${packId}&id=${nextData.lead_id}`);
        } else {
          toast.success('Pack completed! No more leads available.');
          router.push('/sales-crm');
        }
      }
    } catch (err: any) {
      toast.error('Error: ' + err.message);
      setLoading(false);
    }
  };
  handlePackDispositionRef.current = handlePackDisposition;

  const goToPrevLead = () => {
    if (prevLeadId) {
      if (smartViewId) {
        router.push(`/sales-crm/lead-v2?smartview=${smartViewId}&id=${prevLeadId}&tab=${tab}`);
      } else if (packId) {
        router.push(`/sales-crm/lead-v2?pack=${packId}&id=${prevLeadId}&tab=${tab}`);
      } else {
        router.push(`/sales-crm/lead-v2?id=${prevLeadId}&tab=${tab}`);
      }
    }
  };

  const onCallClick = async (phoneNumber: string) => {
    if (!phoneNumber || phoneNumber === 'No Phone') {
      toast.error('No valid phone number available to dial');
      return;
    }
    
    // Check if qualified lead has a future task
    if (lead?.status === 'qualified') {
      try {
        // Fetch fresh tasks from DB to avoid race conditions with Autodialer or real-time changes by other users
        const { data: freshTasks, error } = await supabase
          .from('lead_reminders')
          .select('*')
          .eq('lead_id', lead.id)
          .eq('is_completed', false);
          
        if (!error && freshTasks) {
          const now = new Date();
          const futureTask = freshTasks.find(t => {
            if (!t.reminder_at) return false;
            const dueDate = new Date(t.reminder_at);
            return dueDate > now;
          });

          if (futureTask) {
            // If the user who created the task is no longer a system user, we shouldn't block the call
            const taskCreatorStillExists = staffUsers.some(u => u.id === futureTask.user_id);
            if (taskCreatorStillExists) {
              // If autodialer is on, skip this lead and go to next
              if (isAutoDialEnabled) {
                const taskCreator = staffUsers.find(u => u.id === futureTask.user_id)?.name || 'another user';
                toast.error(`Skipping lead: ${taskCreator} has an active future task`);
                
                // If in a pack/smartview we should technically disposition or skip. 
                // Using a generic 'Skipped' disposition if in a pack
                if (packId || smartViewId) {
                  handlePackDispositionRef.current('Skipped');
                } else {
                  goToNextLeadRef.current();
                }
                return;
              }

              setBlockedTask(futureTask);
              setIsCallBlockedModalOpen(true);
              return;
            }
          }
        }
      } catch (err) {
        console.error('Failed to check fresh tasks', err);
      }
    }
    
    if (profile?.twilio_number) {
      makeCall(phoneNumber, lead?.id || '', profile.name);
    } else {
      window.location.href = `tel:${phoneNumber}`;
    }
  };

  if (loading) {
    return <div className="h-screen w-full flex justify-center items-center bg-[#f5f7fb]"><div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600"></div></div>;
  }

  if (!lead) {
    return <div className="h-screen w-full flex justify-center items-center bg-[#f5f7fb]">Lead not found.</div>;
  }

  // Security Check: If it's a residential lead and user has no access, block them.
  if (lead.building_type === 'Residential' && profile?.has_residential_access === false) {
    return (
      <div className="h-screen w-full flex flex-col justify-center items-center bg-[#f5f7fb]">
        <div className="bg-white p-8 rounded-2xl shadow-sm text-center max-w-md">
          <div className="w-16 h-16 bg-red-100 text-red-600 rounded-full flex items-center justify-center mx-auto mb-4">
            <svg className="w-8 h-8" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
            </svg>
          </div>
          <h2 className="text-xl font-bold text-gray-900 mb-2">Access Denied</h2>
          <p className="text-gray-500 mb-6">You do not have permission to view Residential leads.</p>
          <Link href="/sales-crm" className="inline-flex items-center px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 font-medium">
            Return to Dashboard
          </Link>
        </div>
      </div>
    );
  }

  // Extract enriched data safely
  const companyEnrichment = (lead as any)?.companies && (lead as any).companies.length > 0 ? (lead as any).companies[0] : null;
  const buildings = (lead as any)?.buildings || [];
  const buildingEnrichment = activeBuildingIndex > 0 ? buildings[activeBuildingIndex - 1] : null;
  const additionalContacts = companyEnrichment?.contacts || [];
  const isResidential = lead.building_type === 'Residential';

  // The user-selected text size multiplies the fitted zoom. The height is
  // re-derived so the scaled canvas still fills exactly one screen.
  const effectiveZoom = viewportScale.zoom * (isTextSizeMounted ? getTextSizeScale(textSize) : 1);
  const effectiveHeight = viewportScale.height === 'auto' ? 'auto' : `${(100 / effectiveZoom).toFixed(2)}vh`;

  return (
    <div className="min-h-screen bg-[#f5f7fb] font-sans text-[#111827] flex flex-col md:overflow-hidden" style={{ zoom: effectiveZoom, height: effectiveHeight }}>
      {/* PACK TOP BAR */}
      {packId && packInfo && (
        <div className="h-auto md:h-20 bg-[#111827] text-white flex flex-col md:flex-row items-center justify-between px-4 md:px-8 py-4 md:py-0 flex-shrink-0 z-50 gap-4">
          <div className="flex items-center gap-4 w-full md:w-auto">
            <Link href="/sales-crm" className="w-10 h-10 bg-white/10 hover:bg-white/20 rounded-xl flex items-center justify-center transition-colors">
              <ArrowLeft className="w-5 h-5" />
            </Link>
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg flex items-center justify-center text-white shadow-inner" style={{ backgroundColor: packInfo.color || '#3B82F6' }}>
                {packInfo.icon ? <span className="text-2xl">{packInfo.icon}</span> : <Database className="w-5 h-5" />}
              </div>
              <div>
                <h2 className="font-bold text-lg md:text-xl leading-tight">{packInfo.name}</h2>
                <p className="text-[11px] text-gray-400 uppercase tracking-wider font-semibold">Calling Session</p>
              </div>
            </div>
          </div>
          <div className="flex items-center justify-between md:justify-end gap-4 md:gap-8 w-full md:w-auto">
            <div className="flex flex-col items-end">
              <span className="text-[11px] text-gray-400 uppercase tracking-wider font-bold mb-0.5">Progress</span>
              <span className="font-bold text-lg md:text-xl leading-none">{packInfo.leads_called} / {packInfo.total_leads}</span>
            </div>
            <div className="hidden md:block w-px h-8 bg-white/10"></div>
            <div className="flex flex-col items-end">
              <span className="text-[11px] text-gray-400 uppercase tracking-wider font-bold mb-0.5">Remaining</span>
              <span className="font-bold text-emerald-400 text-lg md:text-xl leading-none">{packInfo.leads_remaining}</span>
            </div>
          </div>
        </div>
      )}

      <div className="flex w-full flex-1 md:overflow-hidden">
        {/* LEFT SIDEBAR (84px) */}
        {!packId && (
        <aside className="w-[84px] bg-[#111827] flex-shrink-0 h-full z-10 hidden md:flex flex-col items-center py-6 shadow-xl relative">
        <div className="w-10 h-10 bg-blue-600 rounded-xl flex items-center justify-center mb-10 text-white font-bold">
          OL
        </div>
        <nav className="flex-1 flex flex-col gap-8 w-full items-center">
          <Link href="/staff" className="text-gray-400 hover:text-white transition-colors">
            <LayoutDashboard className="w-6 h-6" />
          </Link>
          <Link href="/sales-crm" className="text-white bg-white/10 p-3 rounded-xl transition-colors">
            <Users className="w-6 h-6" />
          </Link>
          <Link href="/sales-crm/pipeline" className="text-gray-400 hover:text-white transition-colors">
            <Building2 className="w-6 h-6" />
          </Link>
          <Link href="/sales-crm/qualified" className="text-gray-400 hover:text-white transition-colors">
            <CheckCircle className="w-6 h-6" />
          </Link>
          <Link href="/sales-crm" className="text-gray-400 hover:text-white transition-colors">
            <Calendar className="w-6 h-6" />
          </Link>
          <Link href="/sales-crm" className="text-gray-400 hover:text-white transition-colors">
            <CheckSquare className="w-6 h-6" />
          </Link>
        </nav>
        <div className="mt-auto flex flex-col gap-6 items-center">
          <div className="w-10 h-10 rounded-full bg-gray-600 border-2 border-gray-700 cursor-pointer"></div>
        </div>
      </aside>
      )}

      {/* MAIN CONTENT WRAPPER */}
      <main className="flex-1 flex justify-center h-full overflow-y-auto md:overflow-y-auto">
        {/* INNER CONTAINER (Max width expanded) */}
        <div className="w-full max-w-[2400px] flex flex-col px-0 md:px-6 py-0 md:py-4 gap-4 h-full">
          
          {/* TOP NAVIGATION BAR */}
          <div className="shrink-0 px-4 md:px-2 py-3 md:py-1 bg-white md:bg-transparent border-b md:border-none border-gray-200 flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
            <div className="flex items-center text-sm font-medium text-gray-500 w-full md:flex-1 md:min-w-0 overflow-x-auto whitespace-nowrap hide-scrollbar">
              <Link href="/sales-crm" className="hover:text-gray-900 transition-colors shrink-0">Sales CRM</Link>
              <span className="mx-2 shrink-0">/</span>
              <Link href={`/sales-crm?tab=${tab}`} className="hover:text-gray-900 transition-colors capitalize shrink-0">{tab} Leads</Link>
              <span className="mx-2 shrink-0">/</span>
              <span className="text-gray-900 truncate max-w-[150px] md:max-w-none shrink-0">{lead.company || lead.name}</span>
              {lead.is_marketed && profile?.role === 'super_admin' && (
                <div className="flex items-center gap-2 ml-4">
                  <span className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">Division:</span>
                  <select
                    value={lead.division_id || ''}
                    onChange={(e) => handleDivisionChange(e.target.value)}
                    className="text-xs font-bold bg-white border border-gray-200 rounded-lg px-2 py-1 focus:ring-blue-500 focus:border-blue-500 shadow-sm"
                  >
                    <option value="">No Division</option>
                    {divisions.map(d => (
                      <option key={d.id} value={d.id}>{d.name}</option>
                    ))}
                  </select>
                </div>
              )}
            </div>
            <div className="flex flex-wrap items-center justify-end gap-3 md:gap-4 w-full md:w-auto md:shrink-0">
              {(packId || smartViewId) && (profile?.role === 'super_admin' || profile?.role === 'rep' || profile?.role === 'admin' || profile?.permissions?.includes('can_autodial')) && (
                <button
                  onClick={() => setIsAutoDialEnabled(!isAutoDialEnabled)}
                  className={`px-3 py-1.5 rounded-xl font-bold text-xs flex items-center gap-2 transition-colors shadow-sm ${isAutoDialEnabled ? 'bg-amber-100 text-amber-700 hover:bg-amber-200 border border-amber-200' : 'bg-emerald-100 text-emerald-700 hover:bg-emerald-200 border border-emerald-200'}`}
                >
                  <Phone className="w-4 h-4" />
                  {isAutoDialEnabled ? 'Pause Autodial' : 'Start Autodial'}
                  {isAutoDialEnabled && autoDialCountdown !== null && (
                    <span className="bg-amber-700 text-white text-[10px] px-1.5 py-0.5 rounded-md ml-1">{autoDialCountdown}s</span>
                  )}
                </button>
              )}
              {(packId || smartViewId) && (
                <div className="flex items-center gap-1.5 md:gap-2 bg-white px-2 py-1 rounded-xl border border-gray-200 shadow-sm overflow-x-auto no-scrollbar max-w-full">
                  <span className="text-[9px] md:text-[10px] font-bold text-gray-400 uppercase tracking-wider mr-1 shrink-0">Log:</span>
                  <button
                    onClick={() => handlePackDisposition('Voicemail')}
                    className="px-2 md:px-2.5 py-1 rounded-lg font-bold text-[10px] md:text-[11px] bg-blue-50 text-blue-700 hover:bg-blue-100 transition-colors shrink-0"
                  >
                    Voicemail
                  </button>
                  <button
                    onClick={() => handlePackDisposition('Not viable')}
                    className="px-2 md:px-2.5 py-1 rounded-lg font-bold text-[10px] md:text-[11px] bg-amber-50 text-amber-700 hover:bg-amber-100 transition-colors shrink-0"
                  >
                    Not viable
                  </button>
                  <button
                    onClick={() => handlePackDisposition('Call Back')}
                    className="px-2 md:px-2.5 py-1 rounded-lg font-bold text-[10px] md:text-[11px] bg-purple-50 text-purple-700 hover:bg-purple-100 transition-colors shrink-0"
                  >
                    Call Back
                  </button>
                  <button
                    onClick={() => handlePackDisposition('Potential')}
                    className="px-2 md:px-2.5 py-1 rounded-lg font-bold text-[10px] md:text-[11px] bg-indigo-50 text-indigo-700 hover:bg-indigo-100 transition-colors shrink-0"
                  >
                    Potential
                  </button>
                  <button
                    onClick={() => handlePackDisposition('DNC')}
                    className="px-2 md:px-2.5 py-1 rounded-lg font-bold text-[10px] md:text-[11px] bg-red-50 text-red-700 hover:bg-red-100 transition-colors shrink-0"
                  >
                    DNC
                  </button>
                  <button
                    onClick={() => handlePackDisposition('Qualified')}
                    className="px-2 md:px-2.5 py-1 rounded-lg font-bold text-[10px] md:text-[11px] bg-emerald-50 text-emerald-700 hover:bg-emerald-100 transition-colors shrink-0"
                  >
                    Qualified
                  </button>
                  <div className="w-px h-4 bg-gray-200 mx-1 shrink-0"></div>
                  <button
                    onClick={() => handlePackDisposition('Has Solar')}
                    className="px-2 md:px-2.5 py-1 rounded-lg font-bold text-[10px] md:text-[11px] bg-gray-100 text-gray-700 hover:bg-gray-200 transition-colors flex items-center gap-1 shrink-0"
                  >
                    Has Solar <ArrowRight className="w-3 h-3" />
                  </button>
                </div>
              )}
              {profile?.role === 'super_admin' && lead.status === 'qualified' && !lead.is_marketed && (
                <div className="flex items-center gap-2">
                  <button 
                    onClick={() => setIsInHouseConfirmOpen(true)}
                    className="bg-emerald-600 text-white px-3 py-1.5 rounded-lg text-sm font-bold shadow-sm hover:bg-emerald-700 transition-colors whitespace-nowrap"
                  >
                    In-House
                  </button>
                  {(!divisions || !divisions.find(d => d.id === lead.division_id)?.name?.toLowerCase()?.includes('residential')) && (
                    <button 
                      onClick={openMarketConfirmModal}
                      className="bg-blue-600 text-white px-3 py-1.5 rounded-lg text-sm font-bold shadow-sm hover:bg-blue-700 transition-colors whitespace-nowrap"
                    >
                      Market Lead
                    </button>
                  )}
                </div>
              )}
              {(lead.is_marketed || lead.status === 'marketplace' || lead.status === 'awaiting_sales' || (lead.status === 'qualified' && divisions?.find(d => d.id === lead.division_id)?.name?.toLowerCase()?.includes('residential'))) && (
                <button 
                  onClick={() => setIsWriteupOpen(true)}
                  className="bg-gray-800 text-white px-3 py-1.5 rounded-lg text-sm font-bold shadow-sm hover:bg-gray-900 transition-colors whitespace-nowrap"
                >
                  Writeup
                </button>
              )}
              <div className="flex items-center gap-3 md:gap-4">
                <AdminNotifications />
                <SmsNotifications />
                {profile?.role === 'super_admin' && (
                  <button 
                    onClick={() => setIsMagicLinkModalOpen(true)}
                    title="Generate Magic Checkout Link"
                    className="w-8 h-8 flex items-center justify-center text-indigo-600 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 rounded-lg transition-colors shadow-sm"
                  >
                    <span className="text-lg font-bold">£</span>
                  </button>
                )}
                <div className="relative">
                  <button 
                    onClick={() => setIsReferDropdownOpen(!isReferDropdownOpen)}
                    className="bg-indigo-600 text-white px-3 py-1.5 rounded-lg text-sm font-bold shadow-sm hover:bg-indigo-700 transition-colors whitespace-nowrap flex items-center gap-1"
                  >
                    Refer
                    <svg className={`w-4 h-4 transition-transform ${isReferDropdownOpen ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" /></svg>
                  </button>
                  
                  {isReferDropdownOpen && (
                    <div className="absolute top-full mt-1 right-0 w-48 bg-white border border-gray-200 rounded-xl shadow-lg py-1 z-50">
                      {!lead.company && (
                        <button
                          onClick={handleReferToResidential}
                          className="w-full text-left px-4 py-2 text-sm text-gray-700 hover:bg-gray-50 hover:text-indigo-600 font-medium"
                        >
                          Refer to Residential
                        </button>
                      )}
                      <button 
                        onClick={handleReferToBD}
                        className="w-full text-left px-4 py-2 text-sm text-gray-700 hover:bg-gray-50 hover:text-indigo-600 font-medium"
                      >
                        Refer to BD
                      </button>
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <button 
                    onClick={goToPrevLead} 
                    disabled={!prevLeadId} 
                    className="p-1.5 rounded-lg border border-gray-300 text-gray-600 bg-white hover:bg-gray-50 hover:text-gray-900 disabled:opacity-30 transition-colors shadow-sm"
                    title="Previous Lead"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                  <button 
                    onClick={goToNextLead} 
                    disabled={!nextLeadId} 
                    className="p-1.5 rounded-lg border border-gray-300 text-gray-600 bg-white hover:bg-gray-50 hover:text-gray-900 disabled:opacity-30 transition-colors shadow-sm"
                    title="Next Lead"
                  >
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          </div>

          <div className="flex flex-col md:flex-row flex-1 gap-4 min-h-0 md:overflow-hidden pb-10">
            {/* LEFT CONTENT SIDEBAR (300px) */}
            <aside className="w-full md:w-[300px] flex-shrink-0 flex flex-col gap-4 h-auto md:h-full md:overflow-y-auto hide-scrollbar">
            
            {/* 1. COMPANY HEADER CARD */}
            <div className="bg-white rounded-xl border border-[#e5e7eb] shadow-[0_1px_2px_rgba(0,0,0,0.04)] p-4 flex flex-col items-center text-center relative shrink-0">
              <button className="absolute top-3 right-3 text-gray-400 hover:text-gray-600">
                <MoreHorizontal className="w-4 h-4" />
              </button>
              {lead.csv_data?.ch_enrichment?.finance_grade ? (
                <div className={`w-16 h-16 rounded-xl flex items-center justify-center font-black text-3xl mb-3 shadow-sm ${
                  lead.csv_data.ch_enrichment.finance_grade === 'A' ? 'bg-emerald-100 text-emerald-600 border border-emerald-200' :
                  lead.csv_data.ch_enrichment.finance_grade === 'B' ? 'bg-yellow-100 text-yellow-600 border border-yellow-200' :
                  lead.csv_data.ch_enrichment.finance_grade === 'C' ? 'bg-[#8B4513] text-white border border-[#5c2e0c]' :
                  lead.csv_data.ch_enrichment.finance_grade === 'P' ? 'bg-purple-100 text-purple-600 border border-purple-200' :
                  'bg-red-100 text-red-600 border border-red-200'
                }`}>
                  {lead.csv_data.ch_enrichment.finance_grade}
                </div>
              ) : (
                <div className="w-16 h-16 rounded-xl bg-gray-100 flex items-center justify-center text-gray-400 border border-gray-200 mb-3 overflow-hidden">
                  <img src={`https://ui-avatars.com/api/?name=${encodeURIComponent(lead.company || lead.name)}&background=0D8ABC&color=fff&size=64`} alt="Company Logo" className="w-full h-full object-cover" />
                </div>
              )}
              <h1 className="text-lg font-bold text-gray-900 tracking-tight leading-tight">{lead.company || lead.name}</h1>
              {lead.domain && (
                <a 
                  href={lead.domain.startsWith('http') ? lead.domain : `https://${lead.domain}`} 
                  target="_blank" 
                  rel="noopener noreferrer" 
                  className="text-blue-600 hover:underline text-xs mt-1 max-w-[250px] truncate block"
                  title={lead.domain}
                >
                  {lead.domain}
                </a>
              )}

              {isResidential && (
                <div className="flex items-center justify-center gap-2 mt-3">
                  <button onClick={() => onCallClick(lead.phone || '')} className="group relative p-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 flex items-center justify-center transition-colors shadow-sm">
                    <Phone className="w-4 h-4" />
                    <span className="hidden md:block absolute bottom-full left-1/2 -translate-x-1/2 mb-2 px-2.5 py-1.5 bg-gray-900 text-white text-xs font-medium rounded opacity-0 group-hover:opacity-100 whitespace-nowrap pointer-events-none z-[100] transition-opacity shadow-lg">
                      {lead.phone || 'No phone'}
                      <span className="absolute top-full left-1/2 -translate-x-1/2 border-4 border-transparent border-t-gray-900"></span>
                    </span>
                  </button>
                  <button onClick={() => setIsSmsChatOpen(true)} className="group relative p-2 bg-white border border-gray-300 text-gray-700 rounded-lg hover:bg-gray-50 flex items-center justify-center transition-colors shadow-sm">
                    <MessageSquare className="w-4 h-4" />
                    <span className="hidden md:block absolute bottom-full left-1/2 -translate-x-1/2 mb-2 px-2.5 py-1.5 bg-gray-900 text-white text-xs font-medium rounded opacity-0 group-hover:opacity-100 whitespace-nowrap pointer-events-none z-[100] transition-opacity shadow-lg">
                      {lead.phone || 'No phone'}
                      <span className="absolute top-full left-1/2 -translate-x-1/2 border-4 border-transparent border-t-gray-900"></span>
                    </span>
                  </button>
                  {lead.email && (
                    <button 
                      onClick={() => {
                        setEmailModalType(undefined);
                        setIsEmailModalOpen(true);
                      }} 
                      className="group relative p-2 bg-white border border-gray-300 text-gray-700 rounded-lg hover:bg-gray-50 flex items-center justify-center transition-colors shadow-sm"
                    >
                      <Mail className="w-4 h-4" />
                      <span className="hidden md:block absolute bottom-full left-1/2 -translate-x-1/2 mb-2 px-2.5 py-1.5 bg-gray-900 text-white text-xs font-medium rounded opacity-0 group-hover:opacity-100 whitespace-nowrap pointer-events-none z-[100] transition-opacity shadow-lg">
                        {lead.email}
                        <span className="absolute top-full left-1/2 -translate-x-1/2 border-4 border-transparent border-t-gray-900"></span>
                      </span>
                    </button>
                  )}
                </div>
              )}
              
              <div className="flex gap-2 mt-4 w-full">
                  {lead.linkedin_url && (
                    <a href={lead.linkedin_url.startsWith('http') ? lead.linkedin_url : `https://${lead.linkedin_url}`} target="_blank" rel="noopener noreferrer" className="group relative p-2 bg-white border border-gray-300 text-[#0077b5] rounded-lg hover:bg-gray-50 flex items-center justify-center transition-colors shadow-sm w-full">
                      <Linkedin className="w-4 h-4" />
                      <span className="hidden md:block absolute bottom-full left-1/2 -translate-x-1/2 mb-2 px-2.5 py-1.5 bg-gray-900 text-white text-xs font-medium rounded opacity-0 group-hover:opacity-100 whitespace-nowrap pointer-events-none z-[100] transition-opacity shadow-lg">
                        LinkedIn Profile
                        <span className="absolute top-full left-1/2 -translate-x-1/2 border-4 border-transparent border-t-gray-900"></span>
                      </span>
                    </a>
                  )}
                  <div className="relative w-full">
                    <button onClick={() => setIsMoreMenuOpen(!isMoreMenuOpen)} className="group relative p-2 bg-white border border-gray-300 text-gray-700 rounded-lg hover:bg-gray-50 flex items-center justify-center transition-colors shadow-sm h-full w-full">
                      <MoreHorizontal className="w-4 h-4" />
                      <span className="hidden md:block absolute bottom-full left-1/2 -translate-x-1/2 mb-2 px-2.5 py-1.5 bg-gray-900 text-white text-xs font-medium rounded opacity-0 group-hover:opacity-100 whitespace-nowrap pointer-events-none z-[100] transition-opacity shadow-lg">
                        More Options
                        <span className="absolute top-full left-1/2 -translate-x-1/2 border-4 border-transparent border-t-gray-900"></span>
                      </span>
                    </button>
                    {isMoreMenuOpen && (
                      <div className="absolute top-full mt-1 right-0 w-48 bg-white border border-gray-200 rounded-xl shadow-lg py-1 z-50">
                        <button 
                              onClick={() => {
                                setEditForm(lead || {});
                                setIsPrimaryContactModalOpen(true);
                                setIsMoreMenuOpen(false);
                              }}
                              className="w-full text-left px-4 py-2 text-sm text-gray-700 hover:bg-gray-50 flex items-center gap-2"
                            >
                              <Pencil className="w-4 h-4" /> Edit Details
                            </button>
                      </div>
                    )}
                  </div>
                </div>
              <div className="flex flex-wrap justify-center gap-1.5 mt-4">
                {isBdLead ? (
                  <select
                    value={lead.bd_pipeline_status || 'Fresh'}
                    onChange={async (e) => {
                      const newStatus = e.target.value;
                      try {
                        const { error } = await supabase
                          .from('leads')
                          .update({ 
                            bd_pipeline_status: newStatus,
                            status: newStatus 
                          })
                          .eq('id', lead.id);
                        if (error) throw error;
                        setLead({ ...lead, bd_pipeline_status: newStatus, status: newStatus });
                        toast.success('BD Status updated');
                      } catch (err: any) {
                        toast.error('Failed to update BD status: ' + err.message);
                      }
                    }}
                    className={`px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase border-none focus:ring-1 focus:ring-blue-500 cursor-pointer ${
                      lead.bd_pipeline_status === 'Sold' || lead.status === 'sold' || lead.bd_pipeline_status === 'Intent call' ? 'bg-green-100 text-green-700' :
                      lead.bd_pipeline_status === 'Fresh' ? 'bg-blue-100 text-blue-700' :
                      lead.bd_pipeline_status === 'Intro' ? 'bg-purple-100 text-purple-700' :
                      lead.bd_pipeline_status === 'Follow up' ? 'bg-orange-100 text-orange-700' :
                      lead.bd_pipeline_status === 'Chase up' ? 'bg-red-100 text-red-700' :
                      lead.bd_pipeline_status === 'Market' ? 'bg-yellow-100 text-yellow-700' :
                      'bg-gray-100 text-gray-700'
                    }`}
                  >
                    {['Fresh', 'Intro', 'Follow up', 'Chase up', 'Intent call', 'Market', 'Sold'].map(s => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                ) : (
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase ${
                    lead.status === 'sold' ? 'bg-green-100 text-green-700' :
                    lead.status === 'qualified' ? 'bg-blue-100 text-blue-700' :
                    lead.status === 'fresh' ? 'bg-green-100 text-green-700' :
                    lead.status === 'dnc' ? 'bg-red-100 text-red-700' :
                    lead.status === 'potential' ? 'bg-indigo-100 text-indigo-700' :
                    'bg-gray-100 text-gray-700'
                  }`}>{lead.status}</span>
                )}
                {/* @ts-ignore */}
                {lead.score && <span className="px-2 py-0.5 rounded-full bg-blue-100 text-blue-700 text-[10px] font-semibold">Score: {lead.score}</span>}
              </div>
            </div>

            {/* 2. COMPANY SNAPSHOT CARD (commercial only) / LEAD OVERVIEW (residential) */}
            {isResidential ? (
              <div className="bg-white rounded-xl border border-[#e5e7eb] shadow-[0_1px_2px_rgba(0,0,0,0.04)] p-4 shrink-0">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-xs font-semibold text-gray-900 uppercase tracking-wider">Lead Overview</h3>
                  <button onClick={() => handleEditClick('overview')} className="text-gray-400 hover:text-blue-600 transition-colors">
                    {editingCard === 'overview' ? <Save className="w-3.5 h-3.5" /> : <Pencil className="w-3.5 h-3.5" />}
                  </button>
                </div>
                <div className="flex flex-col gap-2">
                  <div className="flex justify-between items-center py-1 border-b border-gray-50">
                    <span className="text-gray-500 text-xs">Status</span>
                    {editingCard === 'overview' ? (
                      <select value={editForm.status || 'fresh'} onChange={e => setEditForm({...editForm, status: e.target.value})} className="border rounded px-1.5 py-0.5 text-xs w-32 focus:ring-1 focus:ring-blue-500">
                        <option value="fresh">Fresh</option>
                        <option value="qualified">Qualified</option>
                        <option value="rest">Rest</option>
                        <option value="long-term">Long-Term</option>
                        <option value="potential">Potential</option>
                        <option value="dnc">DNC</option>
                        <option value="call back">Call Back</option>
                      </select>
                    ) : (
                      <span className="text-gray-900 text-sm font-medium capitalize">{lead.status}</span>
                    )}
                  </div>
                  <div className="flex justify-between items-center py-1 border-b border-gray-50">
                    <span className="text-gray-500 text-xs">Owner</span>
                    {editingCard === 'overview' ? (
                      <select value={editForm.assigned_to || 'unassigned'} onChange={e => setEditForm({...editForm, assigned_to: e.target.value === 'unassigned' ? null : e.target.value})} className="border rounded px-1.5 py-0.5 text-xs w-32 focus:ring-1 focus:ring-blue-500">
                        <option value="unassigned">Unassigned</option>
                        {staffUsers.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
                      </select>
                    ) : (
                      <span className="text-gray-900 text-sm font-medium flex items-center gap-2">
                        {lead.assigned_to ? (
                          <>
                            <div className="w-4 h-4 rounded-full bg-blue-100 text-blue-600 flex items-center justify-center text-[10px] font-bold">
                              {getInitials(staffUsers.find(u => u.id === lead.assigned_to)?.name || '?')}
                            </div> 
                            {staffUsers.find(u => u.id === lead.assigned_to)?.name || 'Unknown'}
                          </>
                        ) : 'Unassigned'}
                      </span>
                    )}
                  </div>
                  <div className="flex justify-between items-center py-1 border-b border-gray-50">
                    <span className="text-gray-500 text-xs">Lead Source</span>
                    {editingCard === 'overview' ? (
                      <input type="text" value={editForm.upload_name || ''} onChange={e => setEditForm({...editForm, upload_name: e.target.value})} className="border rounded px-1.5 py-0.5 text-xs text-right w-32 focus:ring-1 focus:ring-blue-500" />
                    ) : (
                      <span className="text-gray-900 text-sm font-medium truncate max-w-[120px]" title={lead.upload_name || 'N/A'}>{lead.upload_name || 'Manual'}</span>
                    )}
                  </div>
                  <div className="flex justify-between items-center py-1">
                    <span className="text-gray-500 text-xs">First Contact</span>
                    <span className="text-gray-900 text-sm font-medium">{new Date(lead.created_at).toLocaleDateString()}</span>
                  </div>
                </div>
              </div>
            ) : (
            <div className="bg-white rounded-xl border border-[#e5e7eb] shadow-[0_1px_2px_rgba(0,0,0,0.04)] p-4 shrink-0">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-xs font-semibold text-gray-900 uppercase tracking-wider flex items-center gap-2">
                    <Building2 className="w-3.5 h-3.5 text-gray-500" />
                    Company Snapshot
                  </h3>
                  <div className="flex items-center gap-2">
                      {(lead.status === 'qualified' || lead.status === 'marketplace') && (
                        <div className="flex items-center gap-1">
                          <button 
                            onClick={enrichCompanyData}
                            disabled={isEnrichingCompany}
                            className="text-emerald-500 hover:text-emerald-600 hover:bg-emerald-50 p-1 rounded transition-colors disabled:opacity-50"
                            title="Pull data from Companies House"
                          >
                            {isEnrichingCompany ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                          </button>
                          <button
                            onClick={markAsSoleTrader}
                            className="text-yellow-500 hover:text-yellow-600 hover:bg-yellow-50 p-1 rounded transition-colors"
                            title="Mark as Sole Trader"
                          >
                            <User className="w-3.5 h-3.5" />
                          </button>
                          {lead.csv_data?.ch_enrichment && (
                            <button
                              onClick={clearEnrichmentData}
                              className="text-red-400 hover:text-red-600 hover:bg-red-50 p-1 rounded transition-colors"
                              title="Clear Companies House data"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      )}
                    <button onClick={() => handleEditClick('snapshot')} className="text-gray-400 hover:text-blue-600 transition-colors">
                      {editingCard === 'snapshot' ? <Save className="w-3.5 h-3.5" /> : <Pencil className="w-3.5 h-3.5" />}
                    </button>
                  </div>
              </div>
              <div className="flex flex-col gap-2.5">
                {lead.csv_data?.ch_enrichment && editingCard !== 'snapshot' ? (
                    <>
                      <div className="flex justify-between items-center py-0.5">
                        <span className="text-gray-500 text-xs">Company No.</span>
                        <span className="text-gray-900 text-xs font-medium text-right ml-2">{lead.csv_data.ch_enrichment.company_number || companyEnrichment?.company_number || (lead as any).company_number || 'N/A'}</span>
                      </div>
                      <div className="flex justify-between items-center py-0.5">
                        <span className="text-gray-500 text-xs">Active Company</span>
                        <span className="text-gray-900 text-xs font-medium text-right ml-2">{lead.csv_data.ch_enrichment.active_company}</span>
                      </div>
                    <div className="flex justify-between items-center py-0.5">
                      <span className="text-gray-500 text-xs">Years Trading</span>
                      <span className="text-gray-900 text-xs font-medium text-right ml-2">{lead.csv_data.ch_enrichment.years_trading}</span>
                    </div>
                    <div className="flex justify-between items-center py-0.5">
                      <span className="text-gray-500 text-xs">Positive Net Assets</span>
                      <span className="text-gray-900 text-xs font-medium text-right ml-2">{lead.csv_data.ch_enrichment.positive_net_assets}</span>
                    </div>
                    <div className="flex justify-between items-center py-0.5">
                      <span className="text-gray-500 text-xs">Latest Accounts</span>
                      <span className="text-gray-900 text-xs font-medium text-right ml-2">{lead.csv_data.ch_enrichment.latest_accounts_filed}</span>
                    </div>
                    <div className="flex justify-between items-center py-0.5">
                      <span className="text-gray-500 text-xs">Insolvency</span>
                      <span className="text-gray-900 text-xs font-medium text-right ml-2">{lead.csv_data.ch_enrichment.insolvency_indicators}</span>
                    </div>
                    <div className="flex justify-between items-center py-0.5">
                      <span className="text-gray-500 text-xs">Charges</span>
                      <span className="text-gray-900 text-xs font-medium text-right ml-2">{lead.csv_data.ch_enrichment.charges}</span>
                    </div>
                    <div className="flex justify-between items-center py-0.5">
                      <span className="text-gray-500 text-xs">Directors</span>
                      <span className="text-gray-900 text-xs font-medium text-right ml-2">{lead.csv_data.ch_enrichment.number_of_directors}</span>
                    </div>
                    <div className="mt-2 p-2 bg-gray-50 rounded-lg border border-gray-100 flex flex-col items-center justify-center text-center">
                      <span className="text-[10px] text-gray-500 uppercase tracking-wider font-semibold mb-1">Openlead Finance Score</span>
                      <div className={`text-sm font-black ${
                        lead.csv_data.ch_enrichment.finance_grade === 'A' ? 'text-emerald-600' :
                        lead.csv_data.ch_enrichment.finance_grade === 'B' ? 'text-yellow-600' :
                        lead.csv_data.ch_enrichment.finance_grade === 'C' ? 'text-[#8B4513]' :
                        lead.csv_data.ch_enrichment.finance_grade === 'P' ? 'text-purple-600' :
                        'text-red-600'
                      }`}>
                        Grade {lead.csv_data.ch_enrichment.finance_grade}
                      </div>
                      <span className="text-[10px] text-gray-600 mt-0.5">{lead.csv_data.ch_enrichment.finance_score_label}</span>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="flex justify-between items-center py-0.5">
                      <span className="text-gray-500 text-xs">Industry</span>
                      {editingCard === 'snapshot' ? (
                        <input type="text" value={(editForm as any).industry || ''} onChange={e => setEditForm({...editForm, industry: e.target.value} as any)} className="border rounded px-1.5 py-0.5 text-xs text-right w-32 focus:ring-1 focus:ring-blue-500" />
                      ) : (
                        <span className="text-gray-900 text-xs font-medium text-right ml-2">{companyEnrichment?.industry || (lead as any).industry || 'N/A'}</span>
                      )}
                    </div>
                    <div className="flex justify-between items-center py-0.5">
                      <span className="text-gray-500 text-xs">Company Type</span>
                      {editingCard === 'snapshot' ? (
                        <input type="text" value={(editForm as any).company_type || ''} onChange={e => setEditForm({...editForm, company_type: e.target.value} as any)} className="border rounded px-1.5 py-0.5 text-xs text-right w-32 focus:ring-1 focus:ring-blue-500" />
                      ) : (
                        <span className="text-gray-900 text-xs font-medium text-right ml-2">{companyEnrichment?.description?.replace('Status: ', '') || (lead as any).company_type || 'N/A'}</span>
                      )}
                    </div>
                    <div className="flex justify-between items-center py-0.5">
                      <span className="text-gray-500 text-xs">Company No.</span>
                      {editingCard === 'snapshot' ? (
                        <input type="text" value={(editForm as any).company_number || ''} onChange={e => setEditForm({...editForm, company_number: e.target.value} as any)} className="border rounded px-1.5 py-0.5 text-xs text-right w-32 focus:ring-1 focus:ring-blue-500" />
                      ) : (
                        <span className="text-gray-900 text-xs font-medium text-right ml-2">{companyEnrichment?.company_number || (lead as any).company_number || 'N/A'}</span>
                      )}
                    </div>
                    <div className="flex justify-between items-center py-0.5">
                      <span className="text-gray-500 text-xs">Est. Revenue</span>
                      {editingCard === 'snapshot' ? (
                        <input type="text" value={(editForm as any).revenue || ''} onChange={e => setEditForm({...editForm, revenue: e.target.value} as any)} className="border rounded px-1.5 py-0.5 text-xs text-right w-32 focus:ring-1 focus:ring-blue-500" />
                      ) : (
                        <span className="text-gray-900 text-xs font-medium text-right ml-2">{companyEnrichment?.estimated_revenue || (lead as any).revenue || 'N/A'}</span>
                      )}
                    </div>
                    <div className="flex justify-between items-center py-0.5">
                      <span className="text-gray-500 text-xs">Employees</span>
                      {editingCard === 'snapshot' ? (
                        <input type="text" value={(editForm as any).employees || ''} onChange={e => setEditForm({...editForm, employees: e.target.value} as any)} className="border rounded px-1.5 py-0.5 text-xs text-right w-32 focus:ring-1 focus:ring-blue-500" />
                      ) : (
                        <span className="text-gray-900 text-xs font-medium text-right ml-2">{companyEnrichment?.employee_count || (lead as any).employees || 'N/A'}</span>
                      )}
                    </div>
                  </>
                )}
                </div>
              </div>
            )}



            {/* 4. FILES & DOCUMENTS CARD */}
            <div className="bg-white rounded-xl border border-[#e5e7eb] shadow-[0_1px_2px_rgba(0,0,0,0.04)] p-4 flex flex-col h-auto md:h-1/2 min-h-[200px]">
              <div className="flex items-center justify-between mb-4 shrink-0">
                <h3 className="text-xs font-semibold text-gray-900 uppercase tracking-wider">Files & Documents</h3>
                <label className="text-blue-600 hover:text-blue-700 bg-blue-50 p-1 rounded-md transition-colors cursor-pointer relative">
                  <Plus className="w-3.5 h-3.5" />
                  <input type="file" accept=".pdf,.xlsx,.csv,image/*" multiple onChange={handleFileUpload} disabled={uploadingFile} className="hidden" />
                  {uploadingFile && <span className="absolute -top-1 -right-1 flex h-2 w-2"><span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-blue-400 opacity-75"></span><span className="relative inline-flex rounded-full h-2 w-2 bg-blue-500"></span></span>}
                </label>
              </div>
              <div className="flex flex-col gap-3 overflow-y-auto min-h-0 custom-scrollbar pr-1">
                {files && files.filter(f => f.file_type !== 'audio' && !f.file_name?.toLowerCase().match(/\.(mp3|wav|m4a|ogg)$/)).length > 0 ? files.filter(f => f.file_type !== 'audio' && !f.file_name?.toLowerCase().match(/\.(mp3|wav|m4a|ogg)$/)).map(file => {
                  const isPdf = file.file_type === 'pdf' || file.file_name?.toLowerCase().includes('.pdf');
                  return (
                    <div key={file.id} className="flex items-center justify-between p-2 rounded-lg border border-gray-100 hover:bg-gray-50 transition-colors group shrink-0">
                      <div className="flex items-center gap-2">
                        <div className={`w-8 h-8 rounded flex items-center justify-center relative overflow-hidden ${isPdf ? 'bg-red-50 text-red-600' : 'bg-blue-50 text-blue-600'}`}>
                          <svg className="w-4 h-4 group-hover:opacity-0 transition-opacity" fill="currentColor" viewBox="0 0 24 24">
                            {isPdf ? (
                              <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-1 15h-2v-2h2v2zm0-4h-2V7h2v6z"/>
                            ) : (
                              <path d="M14 2H6c-1.1 0-1.99.9-1.99 2L4 20c0 1.1.89 2 1.99 2H18c1.1 0 2-.9 2-2V8l-6-6zm2 16H8v-2h8v2zm0-4H8v-2h8v2zm-3-5V3.5L18.5 9H13z"/>
                            )}
                          </svg>
                          <button onClick={(e) => { e.preventDefault(); e.stopPropagation(); deleteFile(file.id); }} className="absolute inset-0 flex items-center justify-center opacity-0 md:opacity-0 md:group-hover:opacity-100 transition-opacity bg-red-100 text-red-600 hover:text-red-700 hover:bg-red-200 z-10" title="Delete file">
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                        <div className="flex flex-col min-w-0 max-w-[150px]">
                          <span className="text-xs font-medium text-gray-900 truncate" title={file.file_name}>{file.file_name}</span>
                          <span className="text-[10px] text-gray-500 truncate">{new Date(file.created_at).toLocaleDateString()}</span>
                        </div>
                      </div>
                      <a href={file.file_url} target="_blank" rel="noopener noreferrer" className="text-blue-600 hover:text-blue-800 text-xs font-medium px-2 py-1 rounded hover:bg-blue-50 shrink-0">View</a>
                    </div>
                  );
                }) : (
                  <div className="flex flex-col items-center justify-center py-6 border-2 border-dashed border-gray-100 rounded-xl shrink-0">
                    <p className="text-xs text-gray-400 mb-3">No files uploaded yet.</p>
                    <button 
                      onClick={() => {
                        setEmailModalType('request_bills');
                        setIsEmailModalOpen(true);
                      }}
                      className="px-4 py-1.5 bg-blue-50 text-blue-700 text-xs font-bold rounded-lg border border-blue-100 hover:bg-blue-100 transition-colors flex items-center gap-1.5"
                    >
                      <Mail className="w-3.5 h-3.5" /> Request bills
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* 5. CALLS CARD */}
            <div className="bg-white rounded-xl border border-[#e5e7eb] shadow-[0_1px_2px_rgba(0,0,0,0.04)] p-4 flex flex-col h-auto md:h-1/2 min-h-[200px]">
              <div className="flex items-center justify-between mb-4 shrink-0">
                <h3 className="text-xs font-semibold text-gray-900 uppercase tracking-wider">Calls</h3>
                <label className="text-blue-600 hover:text-blue-700 bg-blue-50 p-1 rounded-md transition-colors cursor-pointer relative">
                  <Plus className="w-3.5 h-3.5" />
                  <input type="file" accept="audio/*" onChange={handleAudioUpload} disabled={uploadingFile} className="hidden" />
                  {uploadingFile && <span className="absolute -top-1 -right-1 flex h-2 w-2"><span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-blue-400 opacity-75"></span><span className="relative inline-flex rounded-full h-2 w-2 bg-blue-500"></span></span>}
                </label>
              </div>
              <div className="flex flex-col gap-3 overflow-y-auto min-h-0 custom-scrollbar pr-1">
                {files && files.filter(f => f.file_type === 'audio' || f.file_name?.toLowerCase().match(/\.(mp3|wav|m4a|ogg)$/)).length > 0 ? files.filter(f => f.file_type === 'audio' || f.file_name?.toLowerCase().match(/\.(mp3|wav|m4a|ogg)$/)).map(file => {
                  return (
                    <div key={file.id} className="flex flex-col p-3 rounded-lg border border-gray-100 hover:bg-gray-50 transition-colors group shrink-0 gap-2">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <div className="w-8 h-8 rounded flex items-center justify-center relative overflow-hidden bg-emerald-50 text-emerald-600">
                            <svg className="w-4 h-4 group-hover:opacity-0 transition-opacity" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 11a7 7 0 01-7 7m0 0a7 7 0 01-7-7m7 7v4m0 0H8m4 0h4m-4-8a3 3 0 01-3-3V5a3 3 0 116 0v6a3 3 0 01-3 3z" />
                            </svg>
                            <button onClick={(e) => { e.preventDefault(); e.stopPropagation(); deleteFile(file.id); }} className="absolute inset-0 flex items-center justify-center opacity-0 md:opacity-0 md:group-hover:opacity-100 transition-opacity bg-red-100 text-red-600 hover:text-red-700 hover:bg-red-200 z-10" title="Delete call">
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                          <div className="flex flex-col min-w-0 max-w-[150px]">
                            <span className="text-xs font-medium text-gray-900 truncate" title={file.file_name}>{file.file_name}</span>
                            <span className="text-[10px] text-gray-500 truncate">{new Date(file.created_at).toLocaleDateString()}</span>
                          </div>
                        </div>
                      </div>
                      <audio controls src={file.file_url} className="w-full h-8" />
                    </div>
                  );
                }) : (
                  <div className="flex flex-col items-center justify-center py-6 border-2 border-dashed border-gray-100 rounded-xl shrink-0">
                    <p className="text-xs text-gray-400 mb-3">No calls uploaded yet.</p>
                  </div>
                )}
              </div>
            </div>
            </aside>
          
          {/* CONTENT GRID: main content (cols 1-2) + right sidebar (col 3) */}
          <div className="flex-1 grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_320px] md:grid-rows-[auto_auto_minmax(0,1fr)] gap-4 min-h-0 min-w-0">
            
            {/* TOP CONTACT & ADDITIONAL CONTACTS ROW */}
            {!isResidential && (
            <div className="md:col-span-2 md:col-start-1 md:row-start-1 flex flex-col md:flex-row gap-4 shrink-0 overflow-visible relative">
              {/* PRIMARY CONTACT HEADER CARD */}
              <div className={`bg-white rounded-xl border border-[#e5e7eb] shadow-[0_1px_2px_rgba(0,0,0,0.04)] p-4 md:p-5 flex flex-col md:flex-row items-start md:items-center justify-between w-full ${isResidential ? '' : 'md:w-[60%] lg:w-[70%]'} overflow-visible relative gap-4`}>
                <div className="flex items-center gap-4">
                  <div className="w-12 h-12 md:w-14 md:h-14 rounded-full bg-blue-50 border border-blue-100 flex items-center justify-center text-blue-600 font-bold text-lg flex-shrink-0 relative overflow-hidden">
                    <img src={`https://ui-avatars.com/api/?name=${encodeURIComponent(lead.name || 'Unknown')}&background=0D8ABC&color=fff`} alt="Contact Avatar" className="w-full h-full object-cover" />
                    <span className="absolute bottom-0 right-0 w-3.5 h-3.5 rounded-full bg-green-500 border-2 border-white" title="Online"></span>
                  </div>
                <div className="flex flex-col">
                  <div className="flex items-center gap-2">
                    <h2 className="text-lg md:text-xl font-bold text-gray-900 tracking-tight leading-none">{lead.name || 'Unknown Contact'}</h2>
                  </div>
                  <div className="text-sm text-gray-500 mt-1 mb-1.5">
                    {/* @ts-ignore */}
                    {lead.job_title || 'Contact'} <span className="mx-1">•</span> {lead.company || lead.name}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {/* @ts-ignore */}
                    {lead.authority && <span className="px-2 py-0.5 rounded bg-purple-50 text-purple-700 text-[10px] font-semibold border border-purple-100">{lead.authority}</span>}
                    {lead.status === 'qualified' && <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 text-[10px] font-semibold border border-blue-100">Qualified</span>}
                  </div>
                </div>
              </div>
              
              <div className="flex items-center justify-between md:justify-end gap-3 w-full md:w-auto">
                <div className="flex items-center gap-2">
                    <button onClick={() => onCallClick(lead.phone || '')} className="group relative p-2.5 md:p-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 flex items-center justify-center transition-colors shadow-sm">
                      <Phone className="w-4 h-4 md:w-4 md:h-4" />
                      <span className="hidden md:block absolute bottom-full left-1/2 -translate-x-1/2 mb-2 px-2.5 py-1.5 bg-gray-900 text-white text-xs font-medium rounded opacity-0 group-hover:opacity-100 whitespace-nowrap pointer-events-none z-[100] transition-opacity shadow-lg">
                        {lead.phone || 'No phone number'}
                        <span className="absolute top-full left-1/2 -translate-x-1/2 border-4 border-transparent border-t-gray-900"></span>
                      </span>
                    </button>
                    
                    <button onClick={() => setIsSmsChatOpen(true)} className="group relative p-2.5 md:p-2 bg-white border border-gray-300 text-gray-700 rounded-lg hover:bg-gray-50 flex items-center justify-center transition-colors shadow-sm">
                      <MessageSquare className="w-4 h-4 md:w-4 md:h-4" />
                      <span className="hidden md:block absolute bottom-full left-1/2 -translate-x-1/2 mb-2 px-2.5 py-1.5 bg-gray-900 text-white text-xs font-medium rounded opacity-0 group-hover:opacity-100 whitespace-nowrap pointer-events-none z-[100] transition-opacity shadow-lg">
                        {lead.phone || 'No phone number'}
                        <span className="absolute top-full left-1/2 -translate-x-1/2 border-4 border-transparent border-t-gray-900"></span>
                      </span>
                    </button>

                    {lead.email && (
                      <button 
                        onClick={() => {
                          setEmailModalType(undefined);
                          setIsEmailModalOpen(true);
                        }} 
                        className="group relative p-2.5 md:p-2 bg-white border border-gray-300 text-gray-700 rounded-lg hover:bg-gray-50 flex items-center justify-center transition-colors shadow-sm"
                      >
                        <Mail className="w-4 h-4 md:w-4 md:h-4" />
                        <span className="hidden md:block absolute bottom-full left-1/2 -translate-x-1/2 mb-2 px-2.5 py-1.5 bg-gray-900 text-white text-xs font-medium rounded opacity-0 group-hover:opacity-100 whitespace-nowrap pointer-events-none z-[100] transition-opacity shadow-lg">
                          {lead.email}
                          <span className="absolute top-full left-1/2 -translate-x-1/2 border-4 border-transparent border-t-gray-900"></span>
                        </span>
                      </button>
                    )}
                </div>
                <button className="p-2.5 md:p-2 bg-white border border-gray-300 text-gray-700 rounded-lg hover:bg-gray-50 flex items-center justify-center transition-colors shadow-sm" title="More">
                  <MoreHorizontal className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* ADDITIONAL CONTACTS HEADER CARD */}
            {!isResidential && (
            <div className="bg-white rounded-xl border border-[#e5e7eb] shadow-[0_1px_2px_rgba(0,0,0,0.04)] p-4 w-full md:w-[40%] lg:w-[30%] flex flex-col overflow-visible relative">
               <div className="flex items-center justify-between mb-3 shrink-0">
                <h3 className="text-xs font-semibold text-gray-900 uppercase tracking-wider flex items-center gap-2">
                  <Users className="w-3.5 h-3.5 text-gray-500" />
                  Additional Contacts
                </h3>
                <button onClick={() => setIsAddContactModalOpen(true)} className="text-blue-600 hover:text-blue-700 bg-blue-50 p-1 rounded-md transition-colors">
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="flex flex-wrap gap-3 mt-1 flex-1 overflow-y-auto">
                {(() => {
                  const combinedContacts = [
                    ...(otherContacts || []),
                    ...(additionalContacts?.map((c: any) => ({
                      name: c.full_name,
                      role: c.role,
                      email: c.email,
                      phone: c.mobile,
                      source: c.source
                    })) || [])
                  ];

                  return combinedContacts.length > 0 ? (
                    combinedContacts.map((contact, i) => {
                      const isOtherContact = i < (otherContacts || []).length;
                      return (
                        <div key={i} className="flex flex-col items-center p-3 bg-gray-50 border border-gray-100 rounded-xl hover:bg-gray-100 transition-colors w-32 shrink-0 group relative">
                          <div className="w-8 h-8 rounded-full bg-white border border-gray-200 flex items-center justify-center text-xs font-bold text-gray-600 mb-2">
                            {getInitials(contact.name || contact.contact_name)}
                          </div>
                          <span className="text-xs font-bold text-gray-900 text-center w-full truncate mb-1" title={contact.name || contact.contact_name}>
                            {contact.name || contact.contact_name}
                          </span>
                          <span className="text-[9px] text-gray-500 text-center w-full truncate mb-2" title={contact.role || contact.job_title || 'Contact'}>
                            {contact.role || contact.job_title || 'Contact'}
                          </span>
                          <div className="flex items-center gap-1.5 mt-auto">
                            {contact.phone && (
                              <button onClick={(e) => { e.stopPropagation(); onCallClick(contact.phone); }} className="p-1.5 bg-white text-gray-600 hover:text-blue-600 rounded-lg shadow-sm border border-gray-200 transition-colors" title="Call">
                                <Phone className="w-3 h-3" />
                              </button>
                            )}
                            {contact.email && (
                              <a href={`mailto:${contact.email}`} onClick={e => e.stopPropagation()} className="p-1.5 bg-white text-gray-600 hover:text-blue-600 rounded-lg shadow-sm border border-gray-200 transition-colors" title="Email">
                                <Mail className="w-3 h-3" />
                              </a>
                            )}
                          </div>
                          
                          {/* Delete/Edit buttons overlay */}
                          {isOtherContact && (
                            <div className="absolute top-1 right-1 opacity-0 group-hover:opacity-100 flex flex-col gap-1 transition-opacity">
                              <button 
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setEditingContactIndex(i);
                                  setNewContactName(contact.name || '');
                                  setNewContactRole(contact.role || '');
                                  setNewContactEmail(contact.email || '');
                                  setNewContactPhone(contact.phone || '');
                                  setIsAddContactModalOpen(true);
                                }}
                                className="p-1 bg-white text-gray-500 hover:text-blue-600 rounded shadow-sm border border-gray-200"
                              >
                                <Pencil className="w-2.5 h-2.5" />
                              </button>
                              <button 
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleDeleteContact(i);
                                }}
                                className="p-1 bg-white text-gray-500 hover:text-red-600 rounded shadow-sm border border-gray-200"
                              >
                                <Trash2 className="w-2.5 h-2.5" />
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })
                  ) : (
                    <div className="text-xs text-gray-500 w-full mt-2">No additional contacts.</div>
                  );
                })()}
              </div>
            </div>
            )}
          </div>
            )}

            {/* TOP 3 CARDS */}
            <div className={`${isResidential ? 'md:col-start-1 md:row-start-1 flex flex-row gap-4' : 'md:col-span-2 md:col-start-1 md:row-start-2 grid grid-cols-1 lg:grid-cols-3'} ${isResidential ? '' : 'grid'} ${isResidential ? 'shrink-0 mb-4' : 'gap-4 shrink-0 mb-4'}`}>
              {!isResidential && (
              <div className="bg-white rounded-xl border border-[#e5e7eb] shadow-[0_1px_2px_rgba(0,0,0,0.04)] p-5">
                <div className="flex items-center justify-between mb-4">
                  <h3 className="text-sm font-semibold text-gray-900 uppercase tracking-wider">Lead Overview</h3>
                  <button onClick={() => handleEditClick('overview')} className="text-gray-400 hover:text-blue-600 transition-colors">
                    {editingCard === 'overview' ? <Save className="w-3.5 h-3.5" /> : <Pencil className="w-3.5 h-3.5" />}
                  </button>
                </div>
                <div className="flex flex-col gap-3">
                  <div className="flex justify-between items-center py-1 border-b border-gray-50">
                    <span className="text-gray-500 text-xs">Category</span>
                    {editingCard === 'overview' ? (
                      <select value={editForm.category_id || ''} onChange={e => setEditForm({...editForm, category_id: e.target.value})} className="border rounded px-1.5 py-0.5 text-xs w-32 focus:ring-1 focus:ring-blue-500">
                        <option value="">Uncategorized</option>
                        {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                      </select>
                    ) : (
                      <span className="text-gray-900 text-sm font-medium">
                        {lead.category_id ? categories.find(c => c.id === lead.category_id)?.name || (lead as any).categories?.name || 'Unknown' : 'Uncategorized'}
                      </span>
                    )}
                  </div>
                  <div className="flex justify-between items-center py-1 border-b border-gray-50">
                    <span className="text-gray-500 text-xs">Status</span>
                    {editingCard === 'overview' ? (
                      <select value={editForm.status || 'fresh'} onChange={e => setEditForm({...editForm, status: e.target.value})} className="border rounded px-1.5 py-0.5 text-xs w-32 focus:ring-1 focus:ring-blue-500">
                        <option value="fresh">Fresh</option>
                        <option value="qualified">Qualified</option>
                        <option value="rest">Rest</option>
                        <option value="long-term">Long-Term</option>
                        <option value="potential">Potential</option>
                        <option value="dnc">DNC</option>
                        <option value="call back">Call Back</option>
                      </select>
                    ) : (
                      <span className="text-gray-900 text-sm font-medium capitalize">{lead.status}</span>
                    )}
                  </div>
                  <div className="flex justify-between items-center py-1 border-b border-gray-50">
                    <span className="text-gray-500 text-xs">Lead Source</span>
                    <div className="flex items-center gap-2">
                      {profile?.role === 'super_admin' && (
                        <button 
                          onClick={() => setIsReferModalOpen(true)}
                          className="text-indigo-600 hover:text-indigo-700 transition-colors shrink-0"
                          title="Mark as Referral"
                        >
                          <div className="w-4 h-4 rounded-full border border-indigo-600 flex items-center justify-center text-[9px] font-black bg-indigo-50 hover:bg-indigo-100 shadow-sm">R</div>
                        </button>
                      )}
                      {editingCard === 'overview' ? (
                        <input type="text" value={editForm.upload_name || ''} onChange={e => setEditForm({...editForm, upload_name: e.target.value})} className="border rounded px-1.5 py-0.5 text-xs text-right w-32 focus:ring-1 focus:ring-blue-500" />
                      ) : (
                        <span className="text-gray-900 text-sm font-medium truncate max-w-[120px]" title={lead.upload_name || 'N/A'}>{lead.upload_name || 'Manual'}</span>
                      )}
                    </div>
                  </div>
                  <div className="flex justify-between items-center py-1 border-b border-gray-50">
                    <span className="text-gray-500 text-xs">Owner</span>
                    {editingCard === 'overview' ? (
                      <select value={editForm.assigned_to || 'unassigned'} onChange={e => setEditForm({...editForm, assigned_to: e.target.value === 'unassigned' ? null : e.target.value})} className="border rounded px-1.5 py-0.5 text-xs w-32 focus:ring-1 focus:ring-blue-500">
                        <option value="unassigned">Unassigned</option>
                        {staffUsers.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
                      </select>
                    ) : (
                      <span className="text-gray-900 text-sm font-medium flex items-center gap-2">
                        {lead.assigned_to ? (
                          <>
                            <div className="w-4 h-4 rounded-full bg-blue-100 text-blue-600 flex items-center justify-center text-[10px] font-bold">
                              {getInitials(staffUsers.find(u => u.id === lead.assigned_to)?.name || '?')}
                            </div> 
                            {staffUsers.find(u => u.id === lead.assigned_to)?.name || 'Unknown'}
                          </>
                        ) : 'Unassigned'}
                      </span>
                    )}
                  </div>
                  <div className="flex justify-between items-center py-1 border-b border-gray-50">
                    <span className="text-gray-500 text-xs">First Contact</span>
                    <span className="text-gray-900 text-sm font-medium">{new Date(lead.created_at).toLocaleDateString()}</span>
                  </div>
                  <div className="flex justify-between items-center py-1 border-b border-gray-50">
                    <span className="text-gray-500 text-xs">Sole Decision Maker</span>
                    {editingCard === 'overview' ? (
                      <select value={editForm.sole_decision_maker ? 'yes' : 'no'} onChange={e => setEditForm({...editForm, sole_decision_maker: e.target.value === 'yes'} as any)} className="border rounded px-1.5 py-0.5 text-xs w-32 focus:ring-1 focus:ring-blue-500 bg-white">
                        <option value="yes">Yes</option>
                        <option value="no">No</option>
                      </select>
                    ) : (
                      <span className="text-gray-900 text-sm font-medium">{lead.sole_decision_maker ? 'Yes' : 'No'}</span>
                    )}
                  </div>
                </div>
              </div>
              )}
              {!isResidential && (
              <div className="bg-white rounded-xl border border-[#e5e7eb] shadow-[0_1px_2px_rgba(0,0,0,0.04)] p-5">
                <div className="flex items-center justify-between mb-4">
                  <h3 className="text-sm font-semibold text-gray-900 uppercase tracking-wider">
                    {lead.bd_pipeline_status === 'Sold' || lead.status === 'sold' ? 'Lead Status' : 'Solar Opportunity'}
                  </h3>
                  {lead.bd_pipeline_status !== 'Sold' && lead.status !== 'sold' && (
                    <button onClick={() => handleEditClick('opportunity')} className="text-gray-400 hover:text-blue-600 transition-colors">
                      {editingCard === 'opportunity' ? <Save className="w-3.5 h-3.5" /> : <Pencil className="w-3.5 h-3.5" />}
                    </button>
                  )}
                </div>
                
                {lead.bd_pipeline_status === 'Sold' || lead.status === 'sold' ? (
                  <div className="flex flex-col gap-4">
                    {!leadPurchase ? (
                      <div className="flex flex-col items-center justify-center py-6 text-center">
                        <AlertCircle className="w-8 h-8 text-amber-500 mb-2" />
                        <p className="text-xs text-gray-500 font-medium">No client purchase record found.</p>
                        <p className="text-[10px] text-gray-400 mt-1">Status tracking is only available for purchased leads.</p>
                      </div>
                    ) : (
                      <>
                        <div className="flex flex-col gap-1.5">
                          <span className="text-gray-500 text-[10px] font-bold uppercase tracking-wider">Lead Owner</span>
                          <div className="flex items-center gap-2">
                            <div className="w-5 h-5 rounded-full bg-blue-100 text-blue-600 flex items-center justify-center text-[10px] font-bold">
                              {getInitials(leadOwner?.company_name || leadOwner?.contact_name || '?')}
                            </div>
                            <span className="text-gray-900 text-sm font-medium">
                              {leadOwner?.company_name || leadOwner?.contact_name || 'Unknown installer'}
                            </span>
                          </div>
                        </div>

                        <div className="flex flex-col gap-1.5">
                          <span className="text-gray-500 text-[10px] font-bold uppercase tracking-wider">Current Client Status</span>
                          <div className="flex flex-wrap gap-2">
                            {[
                              { id: 'new', label: 'Purchased', color: 'blue' },
                              { id: 'contacted', label: 'Contacted', color: 'purple' },
                              { id: 'sat', label: 'Surveyed', color: 'amber' },
                              { id: 'proposal', label: 'Proposal', color: 'indigo' },
                              { id: 'won', label: 'Won', color: 'emerald' },
                              { id: 'archive', label: 'Archive', color: 'slate' }
                            ].map((s) => (
                              <button
                                key={s.id}
                                onClick={() => {
                                  if (leadPurchase?.status === s.id) return;
                                  setPendingStatus(s.id);
                                  setIsStatusModalOpen(true);
                                }}
                                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all border ${
                                  leadPurchase?.status === s.id
                                    ? `bg-${s.color}-600 text-white border-${s.color}-600 shadow-md`
                                    : `bg-white text-gray-600 border-gray-200 hover:border-${s.color}-300 hover:bg-${s.color}-50`
                                }`}
                              >
                                {s.label}
                              </button>
                            ))}
                          </div>
                        </div>

                        {leadPurchase?.metadata && (
                          <div className="mt-2 space-y-3 pt-3 border-t border-gray-50">
                            {leadPurchase.metadata.contacted && (
                              <div className="flex flex-col gap-1">
                                <span className="text-[10px] font-bold text-gray-400 uppercase">Contacted Details</span>
                                <div className="bg-gray-50 rounded-lg p-2 text-xs">
                                  <p className="text-gray-600"><span className="font-semibold">Date:</span> {leadPurchase.metadata.contacted.date}</p>
                                  <p className="text-gray-600"><span className="font-semibold">Method:</span> {leadPurchase.metadata.contacted.method}</p>
                                  {leadPurchase.metadata.contacted.description && (
                                    <p className="text-gray-500 mt-1 italic line-clamp-2">{leadPurchase.metadata.contacted.description}</p>
                                  )}
                                </div>
                              </div>
                            )}
                            {leadPurchase.metadata.sat && (
                              <div className="flex flex-col gap-1">
                                <span className="text-[10px] font-bold text-gray-400 uppercase">Survey Details</span>
                                <div className="bg-gray-50 rounded-lg p-2 text-xs">
                                  <p className="text-gray-600"><span className="font-semibold">Date:</span> {leadPurchase.metadata.sat.date}</p>
                                  <p className="text-gray-600"><span className="font-semibold">Method:</span> {leadPurchase.metadata.sat.method}</p>
                                  {leadPurchase.metadata.sat.notes && (
                                    <p className="text-gray-500 mt-1 italic line-clamp-2">{leadPurchase.metadata.sat.notes}</p>
                                  )}
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                ) : (
                  (() => {
                    const systemSizeKwp = buildingEnrichment?.max_array_panels_count
                      ? (buildingEnrichment.max_array_panels_count * 0.4)
                      : calculateEstimatedSystemSize(lead.roof_size || (lead as any).roof_size_sqm, lead.monthly_spend, lead.unit_rate, lead.est_ann_consumption)
                        || ((lead as any).est_system_size ? parseFloat((lead as any).est_system_size) : null);
                        
                    const indicativeValue = calculateIndicativeSystemValue(systemSizeKwp);
                    
                    return (
                      <div className="flex flex-col gap-3">
                        <div className="flex justify-between items-center py-1 border-b border-gray-50">
                          <span className="text-gray-500 text-xs">Est. System Size</span>
                          {editingCard === 'opportunity' ? (
                            <input type="text" value={(editForm as any).est_system_size || ''} onChange={e => setEditForm({...editForm, est_system_size: e.target.value} as any)} className="border rounded px-1.5 py-0.5 text-xs text-right w-24 focus:ring-1 focus:ring-blue-500" />
                          ) : (
                            <span className="text-gray-900 text-sm font-medium">
                              {systemSizeKwp ? `${systemSizeKwp.toFixed(1)} kWp` : 'N/A'}
                            </span>
                          )}
                        </div>
                        <div className="flex justify-between items-center py-1 border-b border-gray-50">
                          <span className="text-gray-500 text-xs">Est. Generation</span>
                          {editingCard === 'opportunity' ? (
                            <input type="text" value={(editForm as any).est_ann_generation || ''} onChange={e => setEditForm({...editForm, est_ann_generation: e.target.value} as any)} className="border rounded px-1.5 py-0.5 text-xs text-right w-24 focus:ring-1 focus:ring-blue-500" />
                          ) : (
                            <span className="text-gray-900 text-sm font-medium">
                              {systemSizeKwp
                                ? `${(Math.min(systemSizeKwp * 850, lead.est_ann_consumption || Infinity)).toLocaleString('en-GB', { maximumFractionDigits: 0 })} kWh/yr`
                                : (lead as any).est_ann_generation || 'N/A'}
                            </span>
                          )}
                        </div>
                        
                        <div className="flex flex-col py-2 border-b border-gray-50">
                          <div className="flex justify-between items-center mb-1">
                            <span className="text-gray-500 text-xs">Indicative System Value</span>
                            {editingCard === 'opportunity' ? (
                              <input type="text" value={(editForm as any).est_savings || ''} onChange={e => setEditForm({...editForm, est_savings: e.target.value} as any)} className="border rounded px-1.5 py-0.5 text-xs text-right w-24 focus:ring-1 focus:ring-blue-500" />
                            ) : (
                              <span className="text-green-600 text-sm font-bold">
                                {indicativeValue 
                                  ? `£${indicativeValue.central.toLocaleString('en-GB', { maximumFractionDigits: 0 })}` 
                                  : (lead as any).est_savings ? `£${(lead as any).est_savings}` : 'N/A'}
                              </span>
                            )}
                          </div>
                          
                          {indicativeValue && (
                            <>
                              <div className="flex justify-between items-center mt-1">
                                <span className="text-gray-400 text-[10px]">Estimated Cost</span>
                                <span className="text-gray-500 text-[10px] font-medium">£{indicativeValue.rate}/kWp</span>
                              </div>
                              <div className="flex justify-between items-center mt-0.5">
                                <span className="text-gray-400 text-[10px]">Estimated range</span>
                                <span className="text-gray-500 text-[10px] font-medium">
                                  {formatSensibleCurrency(indicativeValue.rangeMin)}–{formatSensibleCurrency(indicativeValue.rangeMax)}
                                </span>
                              </div>
                              <div className="mt-2 text-[9px] text-gray-400 leading-tight italic">
                                Indicative estimate based on typical UK commercial solar installation costs. Final pricing is subject to site survey, roof condition, DNO requirements, system design and installer specification.
                              </div>
                            </>
                          )}
                        </div>
                        
                        {profile?.role === 'super_admin' && (
                          <>
                            <div className="flex justify-between items-center py-1 border-b border-gray-50">
                              <span className="text-gray-500 text-xs">Exclusive Price</span>
                              {editingCard === 'opportunity' ? (
                                <input type="number" value={editForm.exclusive_price || ''} onChange={e => setEditForm({...editForm, exclusive_price: Number(e.target.value)})} className="border rounded px-1.5 py-0.5 text-xs text-right w-24 focus:ring-1 focus:ring-blue-500" placeholder="e.g. 135" />
                              ) : (
                                <span className="text-gray-900 text-sm font-medium flex items-center gap-2">
                                  {lead.exclusive_price ? `£${lead.exclusive_price}` : 'N/A'}
                                  {lead.exclusive_price && (
                                    <button 
                                      onClick={() => setIsPricePromotionModalOpen(true)}
                                      className="text-gray-400 hover:text-blue-600 transition-colors"
                                      title="Promotions & Discounts"
                                    >
                                      <Tag className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                </span>
                              )}
                            </div>
                          </>
                        )}
                      </div>
                    );
                  })()
                )}
              </div>
              )}
                <div className={`bg-white rounded-xl border border-[#e5e7eb] shadow-[0_1px_2px_rgba(0,0,0,0.04)] p-5 ${isResidential ? 'flex-1 min-w-0' : ''}`}>
                  <div className="flex items-center justify-between mb-4">
                    <h3 className="text-sm font-semibold text-gray-900 uppercase tracking-wider">Key Information</h3>
                  <button onClick={() => handleEditClick('keyinfo')} className="text-gray-400 hover:text-blue-600 transition-colors">
                    {editingCard === 'keyinfo' ? <Save className="w-3.5 h-3.5" /> : <Pencil className="w-3.5 h-3.5" />}
                  </button>
                </div>
                <div className="flex flex-col gap-3">
                  <div className="flex justify-between items-center py-1 border-b border-gray-50">
                    <span className="text-gray-500 text-xs">Primary Need</span>
                    {editingCard === 'keyinfo' ? (
                      <input type="text" value={(editForm as any).primary_need || ''} onChange={e => setEditForm({...editForm, primary_need: e.target.value} as any)} className="border rounded px-1.5 py-0.5 text-xs text-right w-24 focus:ring-1 focus:ring-blue-500" />
                    ) : (
                      <span className="text-gray-900 text-sm font-medium truncate max-w-[120px]">{(lead as any).primary_need || 'Reduce bills'}</span>
                    )}
                  </div>
                  <div className="flex justify-between items-center py-1 border-b border-gray-50">
                    <span className="text-gray-500 text-xs">Monthly Spend</span>
                    {editingCard === 'keyinfo' ? (
                      <input type="number" value={editForm.monthly_spend || ''} onChange={e => setEditForm({...editForm, monthly_spend: Number(e.target.value)})} className="border rounded px-1.5 py-0.5 text-xs text-right w-24 focus:ring-1 focus:ring-blue-500" />
                    ) : (
                      <span className="text-gray-900 text-sm font-medium">{lead.monthly_spend ? `£${lead.monthly_spend}` : 'N/A'}</span>
                    )}
                  </div>
                  <div className="flex justify-between items-center py-1 border-b border-gray-50">
                    <span className="text-gray-500 text-xs">Day Unit Rate</span>
                    {editingCard === 'keyinfo' ? (
                      <input type="text" value={(editForm as any).unit_rate || ''} onChange={e => setEditForm({...editForm, unit_rate: e.target.value} as any)} className="border rounded px-1.5 py-0.5 text-xs text-right w-24 focus:ring-1 focus:ring-blue-500" placeholder="e.g. 0.28" />
                    ) : (
                      <span className="text-gray-900 text-sm font-medium">{(lead as any).unit_rate ? `£${(lead as any).unit_rate}` : 'N/A'}</span>
                    )}
                  </div>
                  <div className="flex justify-between items-center py-1 border-b border-gray-50">
                    <span className="text-gray-500 text-xs">Night Unit Rate</span>
                    {editingCard === 'keyinfo' ? (
                      <input type="text" value={(editForm as any).night_unit_rate || ''} onChange={e => setEditForm({...editForm, night_unit_rate: e.target.value} as any)} className="border rounded px-1.5 py-0.5 text-xs text-right w-24 focus:ring-1 focus:ring-blue-500" placeholder="e.g. 0.12" />
                    ) : (
                      <span className="text-gray-900 text-sm font-medium">{(lead as any).night_unit_rate ? `£${(lead as any).night_unit_rate}` : 'N/A'}</span>
                    )}
                  </div>
                  <div className="flex justify-between items-center py-1 border-b border-gray-50">
                    <span className="text-gray-500 text-xs">Timeframe</span>
                    {editingCard === 'keyinfo' ? (
                      <select value={editForm.timeframe || ''} onChange={e => setEditForm({...editForm, timeframe: e.target.value})} className="border rounded px-1.5 py-0.5 text-xs text-right w-32 focus:ring-1 focus:ring-blue-500 bg-white">
                        <option value="">Select...</option>
                        <option value="ASAP">ASAP</option>
                        <option value="1 to 3 months">1 to 3 months</option>
                        <option value="3 to 6 months">3 to 6 months</option>
                        <option value="6 Months +">6 Months +</option>
                      </select>
                    ) : (
                      <span className="text-gray-900 text-sm font-medium">{lead.timeframe || 'N/A'}</span>
                    )}
                  </div>
                  <div className="flex justify-between items-center py-1 border-b border-gray-50">
                    <span className="text-gray-500 text-xs">Finance Options</span>
                    {editingCard === 'keyinfo' ? (
                      <select value={(editForm as any).payment_options || ''} onChange={e => setEditForm({...editForm, payment_options: e.target.value} as any)} className="border rounded px-1.5 py-0.5 text-xs text-right w-32 focus:ring-1 focus:ring-blue-500 bg-white">
                        <option value="">Select...</option>
                        <option value="Capex">Capex</option>
                        <option value="PPA">PPA</option>
                        <option value="Finance">Finance</option>
                        <option value="Will consider all payment options">Will consider all payment options</option>
                      </select>
                    ) : (
                      <span className="text-gray-900 text-sm font-medium">{(lead as any).payment_options || 'N/A'}</span>
                    )}
                  </div>
                </div>
              </div>

            {isResidential && (
              <div className="bg-white rounded-xl border border-[#e5e7eb] shadow-[0_1px_2px_rgba(0,0,0,0.04)] p-5 flex-1 min-w-0 flex flex-col">
                <div className="flex items-center justify-between mb-4 shrink-0">
                  <h3 className="text-sm font-semibold text-gray-900 uppercase tracking-wider">Tasks</h3>
                  <button onClick={() => setIsCalendarModalOpen(true)} className="text-blue-600 hover:text-blue-700 bg-blue-50 p-1 rounded-md transition-colors">
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="flex flex-col gap-3 flex-1 overflow-y-auto min-h-0">
                  {tasks && tasks.length > 0 ? (
                    tasks.map(task => (
                      <div key={task.id} className="flex items-start gap-2">
                        {task.user_id === profile?.id ? (
                          <input
                            type="checkbox"
                            className="mt-0.5 rounded border-gray-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                            onChange={() => handleCompleteTask(task.id)}
                          />
                        ) : (
                          <div className="mt-0.5 w-3.5 h-3.5 rounded border border-gray-300 bg-gray-100 flex-shrink-0" title="Only the creator can complete this task"></div>
                        )}
                        <div className="flex flex-col">
                          <span className="text-xs font-medium text-gray-900">{task.content}</span>
                          <span className={`text-[10px] font-medium ${new Date(task.reminder_at) < new Date() ? 'text-red-500' : 'text-gray-500'}`}>
                            Due {new Date(task.reminder_at).toLocaleDateString()}
                          </span>
                        </div>
                      </div>
                    ))
                  ) : (
                    <div className="text-xs text-gray-500 text-center mt-2">No pending tasks.</div>
                  )}
                </div>
              </div>
            )}
            </div>

            {/* BUILDING DETAILS (col 1, row 3) */}
              <div className={`${isResidential ? 'md:col-start-1 md:col-span-1 md:row-start-2 md:row-span-2' : 'md:col-start-1 md:row-start-3'} bg-white rounded-xl border border-[#e5e7eb] shadow-[0_1px_2px_rgba(0,0,0,0.04)] p-5 flex flex-col h-auto md:h-full min-h-0`}>
                <div className="flex items-center justify-between mb-4 shrink-0">
                  <div className="flex items-center gap-3">
                    <h3 className="text-sm font-semibold text-gray-900 uppercase tracking-wider">Building Details</h3>
                    <button 
                      onClick={() => setIsAddBuildingModalOpen(true)}
                      className="p-1 rounded-md bg-blue-50 text-blue-600 hover:bg-blue-100 transition-colors"
                      title="Add another location"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <button onClick={() => handleEditClick('building')} className="text-gray-400 hover:text-blue-600 transition-colors">
                    {editingCard === 'building' ? <Save className="w-3.5 h-3.5" /> : <Pencil className="w-3.5 h-3.5" />}
                  </button>
                </div>

                {/* Building Tabs */}
                {buildings.length > 0 && (
                  <div className="flex items-center gap-2 mb-4 overflow-x-auto pb-2 scrollbar-hide shrink-0">
                    <button
                      onClick={() => setActiveBuildingIndex(0)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap ${
                        activeBuildingIndex === 0 
                          ? 'bg-blue-600 text-white shadow-md' 
                          : 'bg-gray-100 text-gray-500 hover:bg-gray-200'
                      }`}
                    >
                      Primary Location
                    </button>
                    {buildings.map((b: any, idx: number) => (
                      <button
                        key={b.id}
                        onClick={() => setActiveBuildingIndex(idx + 1)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap ${
                          activeBuildingIndex === idx + 1 
                            ? 'bg-blue-600 text-white shadow-md' 
                            : 'bg-gray-100 text-gray-500 hover:bg-gray-200'
                        }`}
                      >
                        Location {idx + 2}
                      </button>
                    ))}
                  </div>
                )}
                <div className="flex flex-col md:flex-row gap-4 flex-1 min-h-0">
                  <div className="w-full md:w-[45%] h-48 md:h-full shrink-0 bg-gray-200 rounded-lg overflow-hidden relative group cursor-pointer">
                  <img src={buildingEnrichment?.satellite_image_url || (!buildingEnrichment && lead.photos && lead.photos.length > 0 ? lead.photos[currentImageIndex] : "https://images.unsplash.com/photo-1613545325278-f24b0cae1224?ixlib=rb-4.0.3&auto=format&fit=crop&w=1000&q=80")} alt="Building Aerial" className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105" />
                  
                  {/* Left/Right Controls */}
                  {!buildingEnrichment && lead.photos && lead.photos.length > 1 && (
                    <>
                      <button 
                        onClick={(e) => { e.preventDefault(); e.stopPropagation(); setCurrentImageIndex(prev => (prev > 0 ? prev - 1 : lead.photos!.length - 1)); }}
                        className="absolute left-2 top-1/2 -translate-y-1/2 p-1.5 bg-white/90 backdrop-blur-sm rounded-full text-gray-700 hover:text-blue-600 shadow-sm opacity-100 md:opacity-0 md:group-hover:opacity-100 transition-opacity z-20"
                      >
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" /></svg>
                      </button>
                      <button 
                        onClick={(e) => { e.preventDefault(); e.stopPropagation(); setCurrentImageIndex(prev => (prev < lead.photos!.length - 1 ? prev + 1 : 0)); }}
                        className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 bg-white/90 backdrop-blur-sm rounded-full text-gray-700 hover:text-blue-600 shadow-sm opacity-100 md:opacity-0 md:group-hover:opacity-100 transition-opacity z-20"
                      >
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" /></svg>
                      </button>
                    </>
                  )}

                  {/* Image Edit Controls */}
                  <div className="absolute top-2 left-2 flex gap-1 opacity-100 md:opacity-0 md:group-hover:opacity-100 transition-opacity z-20">
                    <label className="p-1.5 bg-white/90 backdrop-blur-sm rounded-md text-gray-700 hover:text-blue-600 cursor-pointer shadow-sm" title="Upload new photo">
                      <Plus className="w-4 h-4" />
                      <input type="file" accept="image/*" className="hidden" onChange={handleBuildingImageUpload} />
                    </label>
                    {(buildingEnrichment ? buildingEnrichment.satellite_image_url : (lead.photos && lead.photos.length > 0)) && (
                      <button onClick={(e) => { e.preventDefault(); e.stopPropagation(); handleBuildingImageDelete(); }} className="p-1.5 bg-white/90 backdrop-blur-sm rounded-md text-gray-700 hover:text-red-600 shadow-sm" title="Delete current photo">
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>

                  <div className="absolute inset-0 bg-black/20 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center pointer-events-none">
                    <a href={`https://earth.google.com/web/search/${encodeURIComponent((editingCard === 'building' && editForm.location !== undefined ? editForm.location : (buildingEnrichment ? buildingEnrichment.address : lead.location)) || '')}`} target="_blank" rel="noopener noreferrer" className="bg-white/90 text-gray-900 text-xs font-bold px-3 py-1.5 rounded-md shadow-sm flex items-center gap-1.5 pointer-events-auto hover:bg-white hover:text-blue-600 transition-colors">
                      <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3.055 11H5a2 2 0 012 2v1a2 2 0 002 2 2 2 0 012 2v2.945M8 3.935V5.5A2.5 2.5 0 0010.5 8h.5a2 2 0 012 2 2 2 0 104 0 2 2 0 012-2h1.064M15 20.488V18a2 2 0 012-2h3.064M21 12a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
                      Google Earth View
                    </a>
                  </div>
                  <div className="absolute top-2 right-2 bg-white/90 backdrop-blur-sm px-2 py-1 rounded-md text-xs font-bold text-gray-900 shadow-sm z-20">
                    High Suitability
                  </div>
                  {!buildingEnrichment && lead.photos && lead.photos.length > 1 && (
                    <div className="absolute bottom-2 left-1/2 -translate-x-1/2 bg-black/50 text-white text-[10px] px-2 py-0.5 rounded-full z-20 font-medium">
                      {currentImageIndex + 1} / {lead.photos.length}
                    </div>
                  )}
                </div>
                <div className={`w-full md:w-[55%] grid grid-cols-2 gap-x-3 gap-y-2 flex-1 overflow-y-auto pr-2 custom-scrollbar ${editingCard === 'building' ? 'pb-32' : ''}`}>
                  <div className="flex flex-col col-span-2">
                    <span className="text-gray-500 text-[11px] uppercase tracking-wider">Address</span>
                    <div className="relative">
                      {editingCard === 'building' ? (
                        isLoaded ? (
                          <Autocomplete
                            onLoad={onLoadAutocomplete}
                            onPlaceChanged={onPlaceChanged}
                            options={{
                              componentRestrictions: { country: "gb" },
                              fields: ['formatted_address', 'geometry', 'name']
                            }}
                          >
                            <input type="text" value={editForm.location || ''} onChange={e => setEditForm({...editForm, location: e.target.value})} className="border rounded px-1.5 py-0.5 pr-8 text-sm focus:ring-1 focus:ring-blue-500 w-full mt-1" />
                          </Autocomplete>
                        ) : (
                          <input type="text" value={editForm.location || ''} onChange={e => setEditForm({...editForm, location: e.target.value})} className="border rounded px-1.5 py-0.5 pr-8 text-sm focus:ring-1 focus:ring-blue-500 w-full mt-1" />
                        )
                      ) : (
                        <span className="text-gray-900 text-sm font-medium">{buildingEnrichment ? (buildingEnrichment.address || 'N/A') : (lead.location || 'N/A')}</span>
                      )}
                      
                      {/* Geocode Status Indicator */}
                      {(editingCard === 'building' ? (editForm.latitude && editForm.longitude) : (buildingEnrichment ? (buildingEnrichment.latitude && buildingEnrichment.longitude) : (lead.latitude && lead.longitude))) ? (
                        <div className={`absolute ${editingCard === 'building' ? 'right-2 top-2.5' : '-right-6 top-0.5'}`} title="Location coordinates found - will show on map">
                          <CheckCircle className="h-3.5 w-3.5 text-green-500" />
                        </div>
                      ) : ((buildingEnrichment ? buildingEnrichment.address : lead.location) || (editingCard === 'building' && editForm.location)) && (
                        <div className={`absolute ${editingCard === 'building' ? 'right-2 top-2.5' : '-right-6 top-0.5'} group/geo`} title="Coordinates missing - lead will not show on map">
                          <div className="flex items-center gap-1.5">
                            {isGeocoding ? (
                              <Loader2 className="h-3.5 w-3.5 text-blue-500 animate-spin" />
                            ) : (
                              <>
                                <Info className="h-3.5 w-3.5 text-amber-500 cursor-help" />
                                {editingCard === 'building' && (
                                  <button 
                                    onClick={async (e) => {
                                      e.preventDefault();
                                      e.stopPropagation();
                                      if (!editForm.location) return;
                                      try {
                                        setIsGeocoding(true);
                                        toast.loading('Fetching coordinates...', { id: 'geocoding' });
                                        const geocoder = new window.google.maps.Geocoder();
                                        geocoder.geocode({ address: editForm.location }, (results, status) => {
                                          if (status === 'OK' && results && results[0]) {
                                            const loc = results[0].geometry.location;
                                            setEditForm(prev => ({
                                              ...prev,
                                              latitude: loc.lat(),
                                              longitude: loc.lng(),
                                              location: results[0].formatted_address
                                            }));
                                            toast.success('Coordinates found!', { id: 'geocoding' });
                                          } else {
                                            toast.error('Could not find coordinates for this address', { id: 'geocoding' });
                                          }
                                          setIsGeocoding(false);
                                        });
                                      } catch (err) {
                                        toast.error('Geocoding failed', { id: 'geocoding' });
                                        setIsGeocoding(false);
                                      }
                                    }}
                                    className="hidden group-hover/geo:flex absolute right-0 top-0 -translate-y-full mb-1 bg-white border border-gray-200 rounded px-2 py-1 shadow-lg text-[10px] font-bold text-blue-600 whitespace-nowrap items-center gap-1 hover:bg-blue-50 transition-colors z-[110]"
                                  >
                                    <MapPin className="w-2.5 h-2.5" />
                                    Fix Map Location
                                  </button>
                                )}
                              </>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-col">
                    <span className="text-gray-500 text-[11px] uppercase tracking-wider">Building Type</span>
                    {editingCard === 'building' ? (
                      <input type="text" value={(editForm as any).building_type || ''} onChange={e => setEditForm({...editForm, building_type: e.target.value} as any)} className="border rounded px-1.5 py-0.5 text-sm focus:ring-1 focus:ring-blue-500 mt-1" />
                    ) : (
                      <span className="text-gray-900 text-sm font-medium capitalize">{buildingEnrichment ? (buildingEnrichment.property_type || buildingEnrichment.building_type || 'N/A') : ((lead as any).building_type || 'N/A')}</span>
                    )}
                  </div>
                  <div className="flex flex-col">
                    <span className="text-gray-500 text-[11px] uppercase tracking-wider">Ownership Status</span>
                    {editingCard === 'building' ? (
                      <select value={editForm.property_ownership || ''} onChange={e => setEditForm({...editForm, property_ownership: e.target.value})} className="border rounded px-1.5 py-0.5 text-sm focus:ring-1 focus:ring-blue-500 mt-1 bg-white">
                        <option value="">Select...</option>
                        <option value="Owned">Owned</option>
                        <option value="Leased">Leased</option>
                      </select>
                    ) : (
                      <span className="text-gray-900 text-sm font-medium">{lead.property_ownership || 'N/A'}</span>
                    )}
                  </div>
                  {((editingCard === 'building' && editForm.property_ownership === 'Leased') || (editingCard !== 'building' && lead.property_ownership === 'Leased')) && (
                    <>
                      <div className="flex flex-col">
                        <span className="text-gray-500 text-[11px] uppercase tracking-wider">Length of Lease</span>
                        {editingCard === 'building' ? (
                          <input type="text" value={editForm.lease_duration || ''} onChange={e => setEditForm({...editForm, lease_duration: e.target.value})} className="border rounded px-1.5 py-0.5 text-sm focus:ring-1 focus:ring-blue-500 mt-1" />
                        ) : (
                          <span className="text-gray-900 text-sm font-medium">{lead.lease_duration || 'N/A'}</span>
                        )}
                      </div>
                      <div className="flex flex-col">
                        <span className="text-gray-500 text-[11px] uppercase tracking-wider">Permission from Landlord</span>
                        {editingCard === 'building' ? (
                          <select value={editForm.landlord_permission || ''} onChange={e => setEditForm({...editForm, landlord_permission: e.target.value})} className="border rounded px-1.5 py-0.5 text-sm focus:ring-1 focus:ring-blue-500 mt-1 bg-white">
                            <option value="">Select...</option>
                            <option value="Yes">Yes</option>
                            <option value="No">No</option>
                            <option value="Pending">Pending</option>
                          </select>
                        ) : (
                          <span className="text-gray-900 text-sm font-medium">{lead.landlord_permission || 'N/A'}</span>
                        )}
                      </div>
                    </>
                  )}
                  <div className="flex flex-col">
                    <span className="text-gray-500 text-[11px] uppercase tracking-wider">Annual Consumption</span>
                    {editingCard === 'building' ? (
                      <input type="number" value={(editForm as any).est_ann_consumption || ''} onChange={e => setEditForm({...editForm, est_ann_consumption: Number(e.target.value)} as any)} className="border rounded px-1.5 py-0.5 text-sm focus:ring-1 focus:ring-blue-500 mt-1" />
                    ) : (
                      <span className="text-gray-900 text-sm font-medium">{buildingEnrichment ? (buildingEnrichment.annual_consumption ? `${buildingEnrichment.annual_consumption} kWh` : 'N/A') : ((lead as any).est_ann_consumption ? `${(lead as any).est_ann_consumption} kWh` : 'N/A')}</span>
                    )}
                  </div>
                  <div className="flex flex-col">
                    <span className="text-gray-500 text-[11px] uppercase tracking-wider">Grid Connection</span>
                    {editingCard === 'building' ? (
                      <select value={(editForm as any).electrical_supply || ''} onChange={e => setEditForm({...editForm, electrical_supply: e.target.value} as any)} className="border rounded px-1.5 py-0.5 text-sm focus:ring-1 focus:ring-blue-500 mt-1 bg-white">
                        <option value="">Select...</option>
                        <option value="Single Phase">Single Phase</option>
                        <option value="Three Phase">Three Phase</option>
                      </select>
                    ) : (
                      <span className="text-gray-900 text-sm font-medium">{buildingEnrichment ? (buildingEnrichment.grid_connection || 'N/A') : ((lead as any).electrical_supply || 'N/A')}</span>
                    )}
                  </div>
                  <div className="flex flex-col">
                    <span className="text-gray-500 text-[11px] uppercase tracking-wider">Cover Skylights</span>
                    {editingCard === 'building' ? (
                      <select 
                        value={editForm.cover_skylights === true ? 'yes' : editForm.cover_skylights === false ? 'no' : 'na'} 
                        onChange={e => setEditForm({...editForm, cover_skylights: e.target.value === 'na' ? null : e.target.value === 'yes'} as any)} 
                        className="border rounded px-1.5 py-0.5 text-sm focus:ring-1 focus:ring-blue-500 mt-1 bg-white"
                      >
                        <option value="yes">Yes</option>
                        <option value="no">No</option>
                        <option value="na">N/A</option>
                      </select>
                    ) : (
                      <span className="text-gray-900 text-sm font-medium">
                        {buildingEnrichment 
                          ? ((buildingEnrichment as any).cover_skylights === true ? 'Yes' : (buildingEnrichment as any).cover_skylights === false ? 'No' : 'N/A')
                          : (lead.cover_skylights === true ? 'Yes' : lead.cover_skylights === false ? 'No' : 'N/A')
                        }
                      </span>
                    )}
                  </div>
                  <div className="flex flex-col relative">
                    <span className="text-gray-500 text-[11px] uppercase tracking-wider">Roof Type</span>
                    {editingCard === 'building' ? (
                      <div className="relative mt-1">
                        <button 
                          type="button"
                          onClick={() => setIsRoofTypeDropdownOpen(!isRoofTypeDropdownOpen)}
                          className="border rounded px-1.5 py-0.5 text-sm text-left bg-white w-full flex justify-between items-center focus:ring-1 focus:ring-blue-500 h-[26px]"
                        >
                          <span className="truncate">{(editForm as any).roof_material || 'Select...'}</span>
                          <span className="text-gray-400 text-[10px] ml-1">▼</span>
                        </button>
                        {isRoofTypeDropdownOpen && (
                          <div className="absolute bottom-full left-0 mb-1 w-full min-w-[180px] bg-white border border-gray-200 rounded-md shadow-lg z-[100] p-2 grid grid-cols-2 gap-2">
                            {['Pitched', 'Flat', 'Metal', 'Tile', 'Slate', 'Fiber Cement', 'Asbestos'].map(roof => {
                              const currentTypes = Array.isArray((editForm as any).roof_material) 
                                ? (editForm as any).roof_material 
                                : ((editForm as any).roof_material || '').split(',').map((t: string) => t.trim()).filter(Boolean);
                              return (
                                <label key={roof} className="flex items-center gap-1.5 text-xs text-gray-700 cursor-pointer">
                                  <input 
                                    type="checkbox" 
                                    className="rounded border-gray-300 text-blue-600 focus:ring-blue-500 w-3 h-3"
                                    checked={currentTypes.includes(roof)}
                                    onChange={(e) => {
                                      const updated = e.target.checked 
                                        ? [...currentTypes, roof] 
                                        : Array.isArray(currentTypes) ? currentTypes.filter((r: string) => r !== roof) : [];
                                      setEditForm({...editForm, roof_material: updated.join(', ')} as any);
                                    }}
                                  />
                                  <span>{roof}</span>
                                </label>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    ) : (
                      <span className="text-gray-900 text-sm font-medium mt-1">{buildingEnrichment ? (buildingEnrichment.roof_type || 'N/A') : ((lead as any).roof_material || 'N/A')}</span>
                    )}
                  </div>
                  <div className="flex flex-col">
                    <span className="text-gray-500 text-[11px] uppercase tracking-wider">Roof Condition</span>
                    {editingCard === 'building' ? (
                      <select value={(editForm as any).roof_condition || ''} onChange={e => setEditForm({...editForm, roof_condition: e.target.value} as any)} className="border rounded px-1.5 py-0.5 text-sm focus:ring-1 focus:ring-blue-500 mt-1 bg-white">
                        <option value="">Select...</option>
                        <option value="New">New</option>
                        <option value="Excellent">Excellent</option>
                        <option value="Good">Good</option>
                        <option value="Old">Old</option>
                        <option value="Bad">Bad</option>
                      </select>
                    ) : (
                      <span className="text-gray-900 text-sm font-medium">{buildingEnrichment ? (buildingEnrichment.roof_condition || 'N/A') : ((lead as any).roof_condition || 'N/A')}</span>
                    )}
                  </div>
                  <div className="flex flex-col">
                    <div className="flex justify-between items-center">
                      <span className="text-gray-500 text-[11px] uppercase tracking-wider">Usable Roof Area</span>
                      {editingCard === 'building' && (
                        <button 
                          onClick={autoCalculateRoofSize} 
                          disabled={isCalculatingRoof}
                          className="text-blue-600 hover:text-blue-800 text-[9px] font-bold flex items-center gap-1 disabled:opacity-50"
                        >
                          <Zap className="w-2.5 h-2.5" /> Auto
                        </button>
                      )}
                    </div>
                    {editingCard === 'building' ? (
                      <input type="text" value={(editForm as any).roof_size || ''} onChange={e => setEditForm({...editForm, roof_size: e.target.value} as any)} className="border rounded px-1.5 py-0.5 text-sm focus:ring-1 focus:ring-blue-500 mt-1" />
                    ) : (
                      <span className="text-gray-900 text-sm font-medium">
                        {buildingEnrichment?.roof_area_estimate ? `${buildingEnrichment.roof_area_estimate} m²` : (lead as any).roof_size || 'N/A'}
                      </span>
                    )}
                  </div>
                  <div className="flex flex-col">
                    <span className="text-gray-500 text-[11px] uppercase tracking-wider">Orientation</span>
                    {editingCard === 'building' ? (
                      <select value={(editForm as any).solar_location || ''} onChange={e => setEditForm({...editForm, solar_location: e.target.value} as any)} className="border rounded px-1.5 py-0.5 text-sm focus:ring-1 focus:ring-blue-500 mt-1 bg-white">
                        <option value="">Select...</option>
                        <option value="North">North</option>
                        <option value="North East">North East</option>
                        <option value="East">East</option>
                        <option value="South East">South East</option>
                        <option value="South">South</option>
                        <option value="South West">South West</option>
                        <option value="West">West</option>
                        <option value="North West">North West</option>
                      </select>
                    ) : (
                      <span className="text-gray-900 text-sm font-medium">{buildingEnrichment?.orientation || (lead as any).solar_location || 'N/A'}</span>
                    )}
                  </div>
                  <div className="flex flex-col">
                    <span className="text-gray-500 text-[11px] uppercase tracking-wider">Suitability</span>
                    <span className="text-green-600 text-sm font-medium">
                      {buildingEnrichment?.solar_potential_score ? `${buildingEnrichment.solar_potential_score}/100` : '95% (Excellent)'}
                    </span>
                  </div>
                  <div className="flex flex-col">
                    <span className="text-gray-500 text-[11px] uppercase tracking-wider">EPC Rating</span>
                    {editingCard === 'building' ? (
                      <input type="text" value={(editForm as any).epc_rating || ''} onChange={e => setEditForm({...editForm, epc_rating: e.target.value} as any)} className="border rounded px-1.5 py-0.5 text-sm focus:ring-1 focus:ring-blue-500 mt-1" />
                    ) : (
                      <span className="text-gray-900 text-sm font-medium flex items-center gap-1">{(buildingEnrichment?.epc_rating || (lead as any).epc_rating) ? <><span className="w-4 h-4 bg-green-500 text-white rounded-sm flex items-center justify-center text-[10px] font-bold">{(buildingEnrichment?.epc_rating || (lead as any).epc_rating)[0]}</span> {(buildingEnrichment?.epc_rating || (lead as any).epc_rating)}</> : 'N/A'}</span>
                    )}
                  </div>
                  <div className="flex flex-col">
                    <span className="text-gray-500 text-[11px] uppercase tracking-wider">Shading</span>
                    {editingCard === 'building' ? (
                      <select value={(editForm as any).shading || ''} onChange={e => setEditForm({...editForm, shading: e.target.value} as any)} className="border rounded px-1.5 py-0.5 text-sm focus:ring-1 focus:ring-blue-500 mt-1 bg-white">
                        <option value="">Select...</option>
                        <option value="None">None</option>
                        <option value="Light">Light</option>
                        <option value="Moderate">Moderate</option>
                        <option value="Heavy">Heavy</option>
                      </select>
                    ) : (
                      <span className="text-gray-900 text-sm font-medium">{(lead as any).shading || 'N/A'}</span>
                    )}
                  </div>
                  <div className="flex flex-col">
                    <span className="text-gray-500 text-[11px] uppercase tracking-wider">Roof Suitability</span>
                    {editingCard === 'building' ? (
                      <select value={(editForm as any).roof_suitability || ''} onChange={e => setEditForm({...editForm, roof_suitability: e.target.value} as any)} className="border rounded px-1.5 py-0.5 text-sm focus:ring-1 focus:ring-blue-500 mt-1 bg-white">
                        <option value="">Select...</option>
                        <option value="Excellent">Excellent</option>
                        <option value="Good">Good</option>
                        <option value="Fair">Fair</option>
                        <option value="Poor">Poor</option>
                      </select>
                    ) : (
                      <span className="text-gray-900 text-sm font-medium">{(lead as any).roof_suitability || 'N/A'}</span>
                    )}
                  </div>
                  <div className="flex flex-col">
                    <span className="text-gray-500 text-[11px] uppercase tracking-wider">Solar Exposure</span>
                    {editingCard === 'building' ? (
                      <select value={(editForm as any).solar_exposure || ''} onChange={e => setEditForm({...editForm, solar_exposure: e.target.value} as any)} className="border rounded px-1.5 py-0.5 text-sm focus:ring-1 focus:ring-blue-500 mt-1 bg-white">
                        <option value="">Select...</option>
                        <option value="Excellent">Excellent</option>
                        <option value="Good">Good</option>
                        <option value="Fair">Fair</option>
                        <option value="Poor">Poor</option>
                      </select>
                    ) : (
                      <span className="text-gray-900 text-sm font-medium">{(lead as any).solar_exposure || 'N/A'}</span>
                    )}
                  </div>
                  {!isResidential && (
                  <div className="flex flex-col col-span-2 mt-2">
                      <div className="flex items-center justify-between mb-1">
                        <div className="flex items-center gap-2">
                          <span className="text-gray-500 text-[11px] uppercase tracking-wider">Marketplace Notes</span>
                          {editingCard === 'building' && !(editForm as any).use_primary_notes && (
                            <button
                              onClick={enhanceMarketplaceNotes}
                              disabled={isEnhancingNotes}
                              className="flex items-center gap-1 text-[10px] font-bold text-purple-600 bg-purple-50 hover:bg-purple-100 px-2 py-0.5 rounded transition-colors disabled:opacity-50"
                              title="Use AI to rewrite notes to make them attractive to installers"
                            >
                              <Sparkles className="w-3 h-3" />
                              {isEnhancingNotes ? 'Enhancing...' : 'AI Enhance'}
                            </button>
                          )}
                        </div>
                        {editingCard === 'building' && activeBuildingIndex > 0 && (
                        <label className="flex items-center gap-1.5 cursor-pointer">
                          <input 
                            type="checkbox" 
                            checked={(editForm as any).use_primary_notes || false} 
                            onChange={e => setEditForm({...editForm, use_primary_notes: e.target.checked} as any)}
                            className="rounded border-gray-300 text-blue-600 focus:ring-blue-500 w-3.5 h-3.5"
                          />
                          <span className="text-[10px] font-medium text-gray-600">Same notes as other location</span>
                        </label>
                      )}
                    </div>
                    {editingCard === 'building' ? (
                      <textarea 
                        value={(editForm as any).marketplace_notes || ''} 
                        onChange={e => setEditForm({...editForm, marketplace_notes: e.target.value} as any)} 
                        className={`border rounded px-2 py-1.5 text-sm font-bold focus:ring-1 focus:ring-blue-500 w-full h-32 resize-none ${(editForm as any).use_primary_notes && activeBuildingIndex > 0 ? 'bg-gray-50 text-gray-400 cursor-not-allowed' : ''}`}
                        placeholder="These notes will be visible to contractors on the marketplace..."
                        disabled={(editForm as any).use_primary_notes && activeBuildingIndex > 0}
                      />
                    ) : (
                      <div className="bg-gray-50 p-2 rounded border border-gray-100 h-32 overflow-y-auto custom-scrollbar">
                        <p className="text-gray-900 text-sm font-bold whitespace-pre-wrap">
                          {activeBuildingIndex > 0 && (buildingEnrichment as any)?.use_primary_notes 
                            ? (lead as any).marketplace_notes 
                            : (buildingEnrichment as any)?.marketplace_notes || (lead as any).marketplace_notes || 'No marketplace notes added.'
                          }
                        </p>
                      </div>
                    )}
                  </div>
                  )}
                </div>
                </div>
                <div className="mt-4 pt-4 border-t border-gray-100 flex flex-wrap gap-2 shrink-0">
                  <span className="px-2.5 py-1 bg-gray-100 text-gray-600 text-[11px] font-semibold rounded-md">Technical Survey</span>
                  <span className="px-2.5 py-1 bg-gray-100 text-gray-600 text-[11px] font-semibold rounded-md">Battery Potential</span>
                  <span className="px-2.5 py-1 bg-blue-50 text-blue-600 text-[11px] font-semibold rounded-md">EV Charging Potential</span>
                </div>
              </div>
              <div className={`${isBdLead ? 'p-0 overflow-hidden' : 'bg-white rounded-xl border border-[#e5e7eb] shadow-[0_1px_2px_rgba(0,0,0,0.04)] p-5'} ${isResidential ? 'md:col-start-2 md:col-span-2 md:row-start-1 md:row-span-3' : 'md:col-start-2 md:col-span-2 md:row-start-3'} flex flex-col h-auto md:h-full ${isResidential ? 'min-h-[520px]' : 'min-h-[400px]'}`}>
                {isBdLead ? (
                  <BdEmailSender lead={lead!} user={profile!} onSendSuccess={fetchLeadAndNotes} />
                ) : (
                  <>
                    <h3 className="text-sm font-semibold text-gray-900 mb-4 uppercase tracking-wider shrink-0">Team Notes</h3>
                    <div className="flex-1 flex flex-col min-h-0 bg-gray-50/50 rounded-lg border border-gray-100 overflow-hidden">
                      <div className="flex-1 p-4 overflow-y-auto flex flex-col gap-4" ref={notesEndRef}>
                        {Array.isArray(notes) ? notes.map((note, idx) => {
                          const isCall = note.content.startsWith('📞');
                          const isSmsSent = note.content.startsWith('✉️ Sent SMS:');
                          const isSmsReceived = note.content.startsWith('✉️ Received SMS:');
                          const isSmsNote = isSmsSent || isSmsReceived;
                          const isEmailNote = note.content.startsWith('✉️') && !isSmsNote;
                          const isTask = note.content.startsWith('📅');
                          const isActivity = isCall || isEmailNote || isSmsNote || isTask || note.author_name === 'System';
                          const smsBody = isSmsNote ? note.content.replace(/^✉️ (?:Sent|Received) SMS:\s*/, '').trim() : '';
                          const hasMeaningfulSummary = !!note.ai_summary && !note.ai_summary.trim().toLowerCase().startsWith('no conversation');
                          const recordingState = getCallRecordingState(note);
                          // Check if this SMS note is a chain continuation (previous note is also an SMS note)
                          const prevNote = idx > 0 ? notes[idx - 1] : null;
                          const prevIsSms = prevNote ? (prevNote.content.startsWith('✉️ Sent SMS:') || prevNote.content.startsWith('✉️ Received SMS:')) : false;
                          const isSmsChain = isSmsNote && prevIsSms;
                          let activityIcon = <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" /></svg>;
                          let activityBg = "bg-purple-100 text-purple-600";
                          if (isCall) { activityIcon = <Phone className="w-3.5 h-3.5" />; activityBg = "bg-green-100 text-green-600"; }
                          else if (isSmsNote) { activityIcon = <MessageSquare className="w-3.5 h-3.5" />; activityBg = "bg-blue-100 text-blue-600"; }
                          else if (isEmailNote) { activityIcon = <Mail className="w-3.5 h-3.5" />; activityBg = "bg-blue-100 text-blue-600"; }
                          else if (isTask) { activityIcon = <Calendar className="w-3.5 h-3.5" />; activityBg = "bg-amber-100 text-amber-600"; }
                          const handleSmsReply = () => {
                            // If replying to a received SMS, use the company number; otherwise use the user's number
                            setSmsChatFromNumber(isSmsReceived && companySmsNumber ? companySmsNumber : undefined);
                            setIsSmsChatOpen(true);
                          };
                          return (
                            <React.Fragment key={note.id}>
                              {isActivity ? (
                                <div className={`flex gap-3 ${isEmailNote ? 'cursor-pointer' : ''} ${isSmsChain ? 'ml-8 relative' : ''}`} onClick={() => isEmailNote && setSelectedNote(note)}>
                                  {isSmsChain && (
                                    <div className="absolute -left-8 top-0 w-8 h-8 pointer-events-none">
                                      <svg viewBox="0 0 32 32" className="w-full h-full text-gray-300" fill="none" stroke="currentColor" strokeWidth="1.5">
                                        <path d="M16 0 V16 H28 L24 12 M24 20 L28 16" strokeLinecap="round" strokeLinejoin="round" />
                                      </svg>
                                    </div>
                                  )}
                                  <div className={`w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0 ${activityBg}`}>{activityIcon}</div>
                                  <div className="flex flex-col flex-1 min-w-0">
                                    <div className="flex items-center justify-between gap-2">
                                      <span className="text-sm font-medium text-gray-900">
                                        {isSmsSent ? 'SMS sent' : isSmsReceived ? 'SMS received' : note.content.split('\n')[0]}
                                      </span>
                                      {isEmailNote && <Eye className="w-3.5 h-3.5 text-gray-400" />}
                                    </div>
                                    {isSmsNote && smsBody && (
                                      <div className={`mt-1 text-sm p-2.5 rounded-xl rounded-tl-none border whitespace-pre-wrap break-words ${isSmsSent ? 'bg-blue-50 border-blue-100 text-gray-700' : 'bg-white border-gray-200 text-gray-700'}`}>
                                        {smsBody}
                                      </div>
                                    )}
                                    <div className="flex items-center gap-2 flex-wrap mt-0.5">
                                      <span className="text-[10px] text-gray-500">{formatNoteTimestamp(note.created_at)}</span>
                                      {isSmsNote && (
                                        <button
                                          onClick={(e) => { e.stopPropagation(); handleSmsReply(); }}
                                          className="text-[10px] font-medium text-blue-600 hover:text-blue-700 hover:underline"
                                          title={isSmsReceived && companySmsNumber ? `Reply from ${companySmsNumber}` : 'Reply'}
                                        >
                                          reply
                                        </button>
                                      )}
                                      {recordingState && (
                                        recordingState.href ? (
                                          <a href={recordingState.href} target="_blank" rel="noreferrer" className="text-[10px] font-medium text-blue-600 hover:text-blue-700">{recordingState.label}</a>
                                        ) : (
                                          <span className="text-[10px] text-gray-500">{recordingState.label}</span>
                                        )
                                      )}
                                    </div>
                                  </div>
                                </div>
                              ) : (
                                <div className="flex gap-3">
                                  <div className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold flex-shrink-0 ${note.is_pinned ? 'bg-amber-100 text-amber-700' : 'bg-blue-100 text-blue-600'}`}>
                                    {getInitials(note.author_name)}
                                  </div>
                                  <div className="flex flex-col flex-1">
                                    <div className="flex items-center justify-between mb-1">
                                      <div className="flex items-center gap-2">
                                        <span className="text-sm font-bold text-gray-900">{note.author_name}</span>
                                        <span className="text-xs text-gray-400">{formatNoteTimestamp(note.created_at)}</span>
                                      </div>
                                      <button onClick={() => togglePinNote(note.id, !!note.is_pinned)} className={`p-1 rounded hover:bg-gray-100 ${note.is_pinned ? 'text-amber-500' : 'text-gray-400'}`}>
                                        <Pin className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                    <div className={`text-sm p-3 rounded-xl rounded-tl-none shadow-sm ${note.is_pinned ? 'bg-amber-50 border border-amber-200 text-amber-900' : 'bg-white border border-gray-200 text-gray-700'}`}>
                                      {note.content}
                                    </div>
                                  </div>
                                </div>
                              )}
                              {hasMeaningfulSummary && <AiCallSummaryCard summary={note.ai_summary!} createdAt={note.created_at} />}
                            </React.Fragment>
                          );
                        }) : null}
                        
                        {typingUsers.length > 0 && (
                          <div className="flex gap-3 items-center">
                            <div className="w-8 h-8 rounded-full bg-gray-100 flex items-center justify-center flex-shrink-0">
                                <div className="flex gap-1">
                                  <span className="w-1.5 h-1.5 bg-gray-400 rounded-full animate-bounce"></span>
                                  <span className="w-1.5 h-1.5 bg-gray-400 rounded-full animate-bounce" style={{ animationDelay: '0.2s' }}></span>
                                  <span className="w-1.5 h-1.5 bg-gray-400 rounded-full animate-bounce" style={{ animationDelay: '0.4s' }}></span>
                                </div>
                            </div>
                            <span className="text-xs text-gray-500 italic">{typingUsers.join(', ')} {typingUsers.length === 1 ? 'is' : 'are'} typing...</span>
                          </div>
                        )}
                      </div>
                      <div className="p-3 bg-white border-t border-gray-200">
                        <form onSubmit={submitNote} className="relative flex gap-2">
                          <div className="relative flex-1">
                            <textarea 
                              value={newNote}
                              onChange={onNoteInputChange}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' && !e.shiftKey) {
                                  e.preventDefault();
                                  submitNote(e as any);
                                }
                              }}
                              className="w-full bg-gray-50 border border-gray-200 rounded-lg pl-3 pr-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500 focus:bg-white resize-none" 
                              placeholder="Write a note..."
                              rows={2}
                            ></textarea>
                          </div>
                          <button type="submit" disabled={!newNote.trim()} className="self-end p-2 bg-blue-600 text-white rounded-md hover:bg-blue-700 disabled:opacity-50 flex items-center justify-center">
                            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14 5l7 7m0 0l-7 7m7-7H3" /></svg>
                          </button>
                        </form>
                      </div>
                    </div>
                  </>
                )}
              </div>

            {/* BOTTOM SECTION */}
            {/* REMOVED: Other Active Leads */}

          {/* RIGHT SIDEBAR (col 3, rows 1-2) */}
          {!isResidential && (
          <aside className={`md:col-start-3 md:row-start-1 md:row-span-2 flex flex-col gap-4 h-auto md:h-full min-h-0`}>
            <div className={`bg-white rounded-xl border border-[#e5e7eb] shadow-[0_1px_2px_rgba(0,0,0,0.04)] p-5 ${isResidential ? 'flex flex-col flex-1 min-h-[200px]' : 'shrink-0'}`}>
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-sm font-semibold text-gray-900 uppercase tracking-wider">Tasks</h3>
                <button onClick={() => setIsCalendarModalOpen(true)} className="text-blue-600 hover:text-blue-700 bg-blue-50 p-1 rounded-md transition-colors">
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className={`flex flex-col gap-3 ${isResidential ? 'flex-1 overflow-y-auto min-h-0' : ''}`}>
                {tasks && tasks.length > 0 ? (
                  tasks.map(task => (
                    <div key={task.id} className="flex items-start gap-2">
                      {task.user_id === profile?.id ? (
                        <input 
                          type="checkbox" 
                          className="mt-0.5 rounded border-gray-300 text-blue-600 focus:ring-blue-500 cursor-pointer" 
                          onChange={() => handleCompleteTask(task.id)}
                        />
                      ) : (
                        <div className="mt-0.5 w-3.5 h-3.5 rounded border border-gray-300 bg-gray-100 flex-shrink-0" title="Only the creator can complete this task"></div>
                      )}
                      <div className="flex flex-col">
                        <span className="text-xs font-medium text-gray-900">{task.content}</span>
                        <span className={`text-[10px] font-medium ${new Date(task.reminder_at) < new Date() ? 'text-red-500' : 'text-gray-500'}`}>
                          Due {new Date(task.reminder_at).toLocaleDateString()}
                        </span>
                      </div>
                    </div>
                  ))
                ) : (
                  <div className="text-xs text-gray-500 text-center mt-2">No pending tasks.</div>
                )}
              </div>
            </div>

            {!isResidential && (
            <div className="bg-white rounded-xl border border-[#e5e7eb] shadow-[0_1px_2px_rgba(0,0,0,0.04)] p-5 flex flex-col flex-1 min-h-[200px]">
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2">
                  <Flame className="w-5 h-5 text-orange-500" />
                  <h3 className="text-sm font-semibold text-gray-900 uppercase tracking-wider">Installer Match</h3>
                </div>
              </div>
              
              {isLoadingLeaderboard ? (
                <div className="flex justify-center items-center flex-1">
                  <div className="animate-spin rounded-full h-6 w-6 border-b-2 border-blue-600"></div>
                </div>
              ) : installerMatchScores.length > 0 ? (
                <div className="overflow-y-auto pr-2 flex-1 space-y-3">
                  {installerMatchScores.slice(0, 5).map((match, idx) => (
                    <Link href={`/contractor-crm/contractor-v2?id=${match.installer.id}`} key={match.installer.id}>
                      <div className="p-3 rounded-lg border border-gray-100 bg-gray-50 flex flex-col gap-2 hover:bg-gray-100 transition-colors cursor-pointer mb-3">
                        <div className="flex justify-between items-start">
                          <div className="flex items-center gap-2">
                            <div className={`flex items-center justify-center w-5 h-5 rounded-full text-[10px] font-bold ${
                              idx === 0 ? 'bg-yellow-100 text-yellow-700' :
                              idx === 1 ? 'bg-gray-100 text-gray-600' :
                              idx === 2 ? 'bg-orange-100 text-orange-700' :
                              'bg-gray-200 text-gray-500'
                            }`}>
                              {idx + 1}
                            </div>
                            <span className="text-xs font-bold text-gray-900 truncate max-w-[120px] hover:text-blue-600 transition-colors" title={match.installer.company_name || match.installer.contact_name}>
                              {match.installer.company_name || match.installer.contact_name}
                            </span>
                          </div>
                          {(() => {
                          let colorClass = "text-emerald-600 bg-emerald-50";
                          if (match.score < 40) colorClass = "text-red-600 bg-red-50";
                          else if (match.score < 60) colorClass = "text-amber-600 bg-amber-50";
                          else if (match.score < 80) colorClass = "text-blue-600 bg-blue-50";
                          
                          return (
                            <div className={`px-2 py-0.5 rounded text-[10px] font-bold ${colorClass}`}>
                              {match.score}%
                            </div>
                          );
                        })()}
                      </div>
                      
                      <div className="flex flex-col gap-1">
                        <div className="w-full h-1.5 bg-gray-200 rounded-full overflow-hidden">
                          <div 
                            className={`h-full rounded-full ${
                              match.score >= 80 ? 'bg-green-500' :
                              match.score >= 60 ? 'bg-blue-500' :
                              match.score >= 40 ? 'bg-yellow-500' :
                              'bg-gray-400'
                            }`}
                            style={{ width: `${Math.min(100, Math.max(0, match.score))}%` }}
                          ></div>
                        </div>
                      </div>
                      </div>
                    </Link>
                  ))}
                </div>
              ) : (
                <div className="text-center py-6 text-gray-500 text-xs italic">
                  No active installers found.
                </div>
              )}
            </div>
            )}
          </aside>
          )}
          </div>
          </div>
        </div>
      </main>

      <CalendarModal 
        isOpen={isCalendarModalOpen} 
        onClose={() => setIsCalendarModalOpen(false)} 
        onSetReminder={setReminder}
      />

      <AddBuildingModal 
        isOpen={isAddBuildingModalOpen}
        onClose={() => setIsAddBuildingModalOpen(false)}
        onAdd={handleAddBuilding}
        isLoaded={isLoaded}
        onLoadAutocomplete={onLoadBuildingAutocomplete}
        onPlaceChanged={onBuildingPlaceChanged}
        address={newBuildingAddress}
        setAddress={setNewBuildingAddress}
      />
      <AddEditContactModal
        isOpen={isAddContactModalOpen}
        onClose={() => {
          setIsAddContactModalOpen(false);
          setEditingContactIndex(null);
          setNewContactName('');
          setNewContactRole('');
          setNewContactEmail('');
          setNewContactPhone('');
        }}
        onSave={handleAddContact}
        name={newContactName}
        setName={setNewContactName}
        role={newContactRole}
        setRole={setNewContactRole}
        email={newContactEmail}
        setEmail={setNewContactEmail}
        phone={newContactPhone}
        setPhone={setNewContactPhone}
        isEditing={editingContactIndex !== null}
      />
      <EditPrimaryContactModal
        isOpen={isPrimaryContactModalOpen}
        onClose={() => setIsPrimaryContactModalOpen(false)}
        onSave={handlePrimaryContactSave}
        form={editForm}
        setForm={setEditForm}
      />

      {isCallBlockedModalOpen && blockedTask && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/50 p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm overflow-hidden p-6 text-center">
            <div className="mx-auto flex items-center justify-center h-12 w-12 rounded-full bg-red-100 mb-4">
              <svg className="h-6 w-6 text-red-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
              </svg>
            </div>
            <h3 className="text-lg font-bold text-gray-900 mb-2">Cannot Call Lead</h3>
            <p className="text-sm text-gray-500 mb-6">
              Cannot call {lead?.name || lead?.company || 'this lead'}, {staffUsers.find(u => u.id === blockedTask.user_id)?.name || 'another user'} has an active task on {new Date(blockedTask.reminder_at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}
            </p>
            <button 
              onClick={() => setIsCallBlockedModalOpen(false)} 
              className="w-full px-4 py-2 border border-transparent rounded-lg shadow-sm text-sm font-medium text-white bg-blue-600 hover:bg-blue-700"
            >
              Understood
            </button>
          </div>
        </div>
      )}

      {isReferModalOpen && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/50 p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm overflow-hidden p-6 text-center">
            <h3 className="text-lg font-bold text-gray-900 mb-2">Link to Referrer</h3>
            <p className="text-sm text-gray-500 mb-4">Select the partner who referred this lead.</p>
            
            <div className="mb-6 text-left">
              <label className="block text-sm font-medium text-gray-700 mb-2">Referral Partner</label>
              <select
                value={selectedPartnerId}
                onChange={(e) => setSelectedPartnerId(e.target.value)}
                className="w-full border-gray-300 rounded-lg shadow-sm focus:ring-blue-500 focus:border-blue-500 text-sm"
              >
                <option value="">Select Partner</option>
                {partners.map(p => (
                  <option key={p.id} value={p.id}>
                    {(p.users as any)?.name || 'Unknown'} ({p.partner_id})
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-3">
              <button onClick={handleReferLead} className="w-full px-4 py-3 bg-indigo-600 text-white rounded-lg text-sm font-bold hover:bg-indigo-700">
                Link Partner
              </button>
              <button onClick={() => setIsReferModalOpen(false)} className="w-full px-4 py-2 mt-2 border border-gray-300 rounded-lg text-sm font-bold text-gray-700 hover:bg-gray-50">
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {isMarketConfirmOpen && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/50 p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm overflow-hidden p-6 text-center">
            <h3 className="text-lg font-bold text-gray-900 mb-2">Market Lead</h3>
            <p className="text-sm text-gray-500 mb-4">You are about to push this lead to the marketplace. Below are the eligible contractors in this area:</p>
            
            {isFetchingMatches ? (
              <div className="flex justify-center mb-6">
                <div className="animate-spin rounded-full h-6 w-6 border-b-2 border-blue-600"></div>
              </div>
            ) : (
              <div className="mb-6 bg-gray-50 rounded-lg p-4 text-left">
                <p className="text-sm font-bold text-gray-700 mb-2">
                  Select installers to notify ({matchedContractors.length} found):
                </p>
                {matchedContractors.length > 0 ? (
                  <ul className="text-xs text-gray-600 max-h-48 overflow-y-auto space-y-2">
                    {matchedContractors.map(c => (
                      <li key={c.id} className="flex items-center gap-2 bg-white p-2 rounded border border-gray-100 shadow-sm cursor-pointer hover:bg-gray-50"
                          onClick={() => {
                            if (selectedContractors.includes(c.id)) {
                              setSelectedContractors(Array.isArray(selectedContractors) ? selectedContractors.filter(id => id !== c.id) : []);
                            } else {
                              setSelectedContractors([...selectedContractors, c.id]);
                            }
                          }}>
                        <input 
                          type="checkbox" 
                          className="rounded border-gray-300 text-emerald-600 focus:ring-emerald-500 cursor-pointer pointer-events-none"
                          checked={selectedContractors.includes(c.id)}
                          readOnly
                        />
                        <div className="flex flex-col flex-1">
                          <span className="font-semibold text-gray-800">{c.company_name || c.contact_name || 'Unknown Contractor'}</span>
                          <span className="text-[10px] text-gray-400">{c.phone || 'No phone'}</span>
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs text-gray-500 italic">No contractors in this area match the criteria.</p>
                )}
              </div>
            )}

            <div className="flex flex-col gap-3">
              <button 
                onClick={() => handleMarketLead(true)} 
                disabled={isFetchingMatches || selectedContractors.length === 0}
                className="w-full px-4 py-3 bg-emerald-600 text-white rounded-lg text-sm font-bold hover:bg-emerald-700 disabled:opacity-50 flex items-center justify-center gap-2">
                Send to {selectedContractors.length} Installer{selectedContractors.length !== 1 && 's'}
              </button>
              <button onClick={() => handleMarketLead(false)} className="w-full px-4 py-2 border border-gray-300 rounded-lg text-sm font-bold text-gray-700 hover:bg-gray-50">
                Push without Notifying
              </button>
              <button onClick={() => setIsMarketConfirmOpen(false)} className="w-full px-4 py-2 mt-2 text-sm font-bold text-gray-400 hover:text-gray-600">
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {isInHouseConfirmOpen && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/50 p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden flex flex-col max-h-[90vh]">
            <div className="p-6 border-b border-gray-100 flex items-center justify-between">
              <h3 className="text-lg font-bold text-gray-900">
                {isScheduling ? 'Select Appointment Slot' : 'Send In-House'}
              </h3>
              <button 
                onClick={() => {
                  setIsInHouseConfirmOpen(false);
                  setIsScheduling(false);
                  setSelectedSalesmanId(null);
                  setSelectedSlot(null);
                }} 
                className="text-gray-400 hover:text-gray-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto">
              {!isScheduling ? (
                <div className="space-y-4">
                  <p className="text-sm text-gray-500">Select a salesman from your division to assign this lead to.</p>
                  <div className="space-y-2 max-h-60 overflow-y-auto">
                    {salesStaff.map(staff => (
                      <button
                        key={staff.id}
                        onClick={() => setSelectedSalesmanId(staff.id)}
                        className={`w-full text-left px-4 py-3 rounded-xl border transition-all ${
                          selectedSalesmanId === staff.id 
                            ? 'border-blue-500 bg-blue-50 text-blue-700 shadow-sm' 
                            : 'border-gray-200 hover:border-blue-200 hover:bg-gray-50'
                        }`}
                      >
                        <div className="flex justify-between items-center">
                          <span className="font-bold">{staff.name}</span>
                          <span className="text-[10px] uppercase tracking-wider font-semibold opacity-60">{staff.role}</span>
                        </div>
                      </button>
                    ))}
                    {salesStaff.length === 0 && (
                      <p className="text-sm text-gray-400 italic text-center py-4">No sales staff found in your division.</p>
                    )}
                  </div>
                  <button
                    disabled={!selectedSalesmanId}
                    onClick={() => {
                      setIsScheduling(true);
                      if (selectedSalesmanId) fetchAvailability(selectedSalesmanId);
                    }}
                    className="w-full py-3 bg-emerald-600 text-white rounded-xl text-sm font-bold shadow-md hover:bg-emerald-700 transition-all disabled:opacity-50"
                  >
                    Confirm Salesman & View Availability
                  </button>
                </div>
              ) : (
                <div className="space-y-4">
                  {loadingSlots ? (
                    <div className="flex flex-col items-center justify-center py-12 gap-3">
                      <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600"></div>
                      <p className="text-sm text-gray-500 font-medium">Fetching salesman's availability...</p>
                    </div>
                  ) : (
                    <>
                      <p className="text-sm text-gray-500">Select a 1-hour slot. We've included a 15-minute buffer between appointments.</p>
                      <div className="grid grid-cols-2 gap-2 max-h-80 overflow-y-auto p-1">
                        {availableSlots.map((slot, i) => (
                          <button
                            key={i}
                            onClick={() => setSelectedSlot(slot)}
                            className={`px-3 py-2 rounded-lg text-xs font-bold border transition-all ${
                              selectedSlot?.getTime() === slot.getTime()
                                ? 'bg-blue-600 text-white border-blue-600 shadow-md scale-[1.02]'
                                : 'bg-white text-gray-700 border-gray-200 hover:border-blue-300 hover:bg-blue-50'
                            }`}
                          >
                            {slot.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}
                            <br />
                            {slot.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}
                          </button>
                        ))}
                        {availableSlots.length === 0 && (
                          <div className="col-span-2 py-8 text-center">
                            <p className="text-sm text-gray-400 italic">No available slots found in the next 7 days.</p>
                          </div>
                        )}
                      </div>
                      <div className="flex gap-3 pt-2">
                        <button
                          onClick={() => {
                            setIsScheduling(false);
                            setSelectedSlot(null);
                          }}
                          className="flex-1 py-3 border border-gray-300 rounded-xl text-sm font-bold text-gray-700 hover:bg-gray-50 transition-all"
                        >
                          Back
                        </button>
                        <button
                          disabled={!selectedSlot || loading}
                          onClick={handleSendInHouse}
                          className="flex-[2] py-3 bg-blue-600 text-white rounded-xl text-sm font-bold shadow-md hover:bg-blue-700 transition-all disabled:opacity-50 flex items-center justify-center gap-2"
                        >
                          {loading ? (
                            <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                          ) : (
                            <>Book & Send In-House</>
                          )}
                        </button>
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {isEditConfirmOpen && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/50 p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm overflow-hidden p-6 text-center">
            <h3 className="text-lg font-bold text-red-600 mb-2 flex justify-center items-center gap-2">
              <AlertTriangle className="w-5 h-5" /> Warning
            </h3>
            <p className="text-sm text-gray-500 mb-6">This lead is currently on the marketplace. Any edits you save will be instantly reflected to all contractors viewing it. Are you sure you want to save?</p>
            <div className="flex gap-3 justify-center">
              <button onClick={() => { setIsEditConfirmOpen(false); setPendingEditAction(null); }} className="px-4 py-2 border border-gray-300 rounded-lg text-sm font-bold text-gray-700 hover:bg-gray-50">Cancel</button>
              <button onClick={() => { if (pendingEditAction) pendingEditAction(); setIsEditConfirmOpen(false); setPendingEditAction(null); }} className="px-4 py-2 bg-red-600 text-white rounded-lg text-sm font-bold hover:bg-red-700">Yes, Save Edits</button>
            </div>
          </div>
        </div>
      )}

      {isMagicLinkModalOpen && lead && (
        <MagicCheckoutModal 
          isOpen={isMagicLinkModalOpen} 
          onClose={() => setIsMagicLinkModalOpen(false)} 
          lead={lead} 
        />
      )}

      {selectedNote && (
        <div className="fixed inset-0 z-[130] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden border border-white/20">
            <div className="bg-gray-900 px-6 py-4 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-blue-500/20 flex items-center justify-center">
                  <Mail className="w-5 h-5 text-blue-400" />
                </div>
                <div>
                  <h3 className="text-white font-bold">Sent Email</h3>
                  <p className="text-gray-400 text-xs">{new Date(selectedNote.created_at).toLocaleString()}</p>
                </div>
              </div>
              <button onClick={() => setSelectedNote(null)} className="p-2 text-gray-400 hover:text-white transition-colors">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6">
              <div 
                className="text-sm text-gray-700 bg-gray-50 p-4 rounded-xl border border-gray-100 max-h-[60vh] overflow-y-auto quill-preview"
                dangerouslySetInnerHTML={{ __html: selectedNote.content.replace(/^✉️ Sent Email: .*?\n\n---\n\n/, '') }}
              />
              <button 
                onClick={() => setSelectedNote(null)}
                className="w-full mt-6 bg-gray-900 text-white font-bold py-3 rounded-xl hover:bg-gray-800 transition-colors"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {isWriteupOpen && lead && (
        <MarketplaceLeadModal
          isOpen={isWriteupOpen}
          onClose={() => setIsWriteupOpen(false)}
          lead={lead}
          onPurchase={() => setIsWriteupOpen(false)}
          isResidential={divisions?.find(d => d.id === lead.division_id)?.name?.toLowerCase()?.includes('residential')}
        />
      )}
      
      {isSmsChatOpen && lead && (
        <SmsChatModal
          isOpen={isSmsChatOpen}
          onClose={() => setIsSmsChatOpen(false)}
          lead={lead}
          fromNumber={smsChatFromNumber}
        />
      )}

      {isEmailModalOpen && lead && (
        <EmailModal
          isOpen={isEmailModalOpen}
          onClose={() => setIsEmailModalOpen(false)}
          lead={lead}
          defaultType={emailModalType}
        />
      )}

      {isPricePromotionModalOpen && lead && (
        <PricePromotionModal
          isOpen={isPricePromotionModalOpen}
          onClose={() => setIsPricePromotionModalOpen(false)}
          lead={lead}
          onSave={(updatedCsvData: any) => {
            setLead({ ...lead, csv_data: updatedCsvData } as any);
          }}
        />
      )}

      {isStatusModalOpen && pendingStatus && leadPurchase && (
        <StatusTransitionModal
          isOpen={isStatusModalOpen}
          onClose={() => {
            setIsStatusModalOpen(false);
            setPendingStatus(null);
          }}
          lead={{ ...lead, purchase_id: leadPurchase.id, metadata: leadPurchase.metadata }}
          newStatus={pendingStatus}
          onSuccess={onStatusTransitionSuccess}
        />
      )}
      
      </div>
    </div>
  );
}

export default function LeadDetailsV2() {
  return (
    <Suspense fallback={<div className="h-screen w-full flex justify-center items-center bg-[#f5f7fb]"><div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600"></div></div>}>
      <LeadDetailsV2Content />
    </Suspense>
  );
}
