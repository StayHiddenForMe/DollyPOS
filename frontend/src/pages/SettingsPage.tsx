import React, { useState, useEffect, useRef } from 'react';
import api, { API_BASE_URL } from '../utils/api';
import { StoreSettings, User, Category, Subcategory } from '../types';
import { useAuthStore } from '../store/authStore';
import { useSettingStore } from '../store/settingStore';
import { 
  Settings, 
  Save, 
  Database, 
  Printer, 
  Store, 
  Check, 
  AlertCircle, 
  Layers, 
  ShieldCheck, 
  Zap,
  Users,
  FolderPlus,
  KeyRound,
  Trash2,
  Plus,
  Edit3,
  X,
  Tag,
  Download,
  Upload,
  HardDrive,
  Info,
  Eye,
  EyeOff,
  FileKey,
  Lock,
  Volume2,
  VolumeX,
  Calculator,
  Sliders,
  Sparkles,
  Percent,
  IndianRupee,
  Cloud,
  CloudOff,
  RefreshCw,
  ExternalLink,
  Clock,
  RotateCcw,
  Search,
  FileText,
  CheckCircle2,
  FolderOpen,
  Loader2,
  Smartphone,
  QrCode,
  Copy,
  Globe
} from 'lucide-react';
import { formatINR } from '../utils/formatters';
import { computeExtraCharges, getReadableRuleSummary, evaluateRuleDiagnostics } from '../utils/extraCharges';
import { ThermalReceiptView } from '../components/billing/ThermalReceiptView';
import { printBarcodeStickers, PrintStickerItem } from '../utils/printBarcode';
import { OWNER_SIGNATURE_FOOTER } from '../config/branding';

export const SettingsPage: React.FC = () => {
  const { isOwner } = useAuthStore();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [activeTab, setActiveTab] = useState<'STORE' | 'CHARGES' | 'STAFF' | 'CATEGORIES' | 'PRINTERS' | 'DATABASE' | 'BACKUP' | 'CLEANUP' | 'MOBILE'>('STORE');

  const [settings, setSettings] = useState<Partial<StoreSettings>>({
    shop_name: 'Dolly Toys and Kids Wear',
    tag_line: 'Exclusive Kids Wear & Quality Toys',
    address: 'Agra Road, Near Mahatma Gandhi Statue, Dhule',
    mobile: '7972558842',
    gstin: '',
    show_gst_on_bill: false,
    upi_id: '7972558842@upi',
    show_upi_qr_on_bill: true,
    bill_prefix: 'DLY',
    bill_header: 'Tax Invoice / Retail Bill',
    bill_footer: 'Thank you for shopping at Dolly Toys! No exchange without original bill.',
    footer_font_size: '10px',
    is_footer_bold: false,
    power_footer_text: OWNER_SIGNATURE_FOOTER,
    power_footer_font_size: '9px',
    is_power_footer_bold: false,
    terms_and_conditions: '1. Goods once sold can be exchanged within 7 days with original tag and bill intact.\n2. No cash refund.',
    show_terms_on_bill: true,
    instagram_handle: '@dollytoys_dhule',
    show_instagram_on_bill: true,
    facebook_handle: '',
    show_facebook_on_bill: false,
    custom_social_label: '',
    custom_social_handle: '',
    show_custom_social_on_bill: false,
    thermal_width: '80mm',
    barcode_label_size: '50x25mm',
    theme_mode: 'light',
    sound_enabled: true,

    // Extra Charges (5 Templates)
    extra_charge_enabled_1: false,
    extra_charge_name_1: 'Online / MDR Surcharge',
    extra_charge_condition_1: 'GREATER_THAN',
    extra_charge_threshold_1: 2000,
    extra_charge_type_1: 'PERCENT',
    extra_charge_value_1: 0.04,
    extra_charge_payment_mode_1: 'ONLINE',

    extra_charge_enabled_2: false,
    extra_charge_name_2: 'Fixed Convenience Fee',
    extra_charge_condition_2: 'ALWAYS',
    extra_charge_threshold_2: 0,
    extra_charge_type_2: 'FLAT',
    extra_charge_value_2: 10,
    extra_charge_payment_mode_2: 'ALL',

    extra_charge_enabled_3: false,
    extra_charge_name_3: 'Packaging / Handling Charge',
    extra_charge_condition_3: 'ALWAYS',
    extra_charge_threshold_3: 0,
    extra_charge_type_3: 'FLAT',
    extra_charge_value_3: 5,
    extra_charge_payment_mode_3: 'ALL',

    extra_charge_enabled_4: false,
    extra_charge_name_4: 'Special Processing Fee',
    extra_charge_condition_4: 'GREATER_EQUAL',
    extra_charge_threshold_4: 1000,
    extra_charge_type_4: 'PERCENT',
    extra_charge_value_4: 1.0,
    extra_charge_payment_mode_4: 'ALL',

    extra_charge_enabled_5: false,
    extra_charge_name_5: 'Custom Service Surcharge',
    extra_charge_condition_5: 'ALWAYS',
    extra_charge_threshold_5: 0,
    extra_charge_type_5: 'FLAT',
    extra_charge_value_5: 0,
    extra_charge_payment_mode_5: 'ALL'
  });

  // Interactive Live Rule Simulator State
  const [simAmount, setSimAmount] = useState<number>(2500);
  const [simMode, setSimMode] = useState<string>('ONLINE');

  const [isSaving, setIsSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);

  // Data Purge / Cleanup State
  const [purgeType, setPurgeType] = useState<'INVOICES' | 'EXPENSES' | 'BOTH'>('INVOICES');
  const [purgeStartDate, setPurgeStartDate] = useState('2020-01-01');
  const [purgeEndDate, setPurgeEndDate] = useState('2023-12-31');
  const [purgeConfirmText, setPurgeConfirmText] = useState('');
  const [isPurging, setIsPurging] = useState(false);
  const [purgeResult, setPurgeResult] = useState<string | null>(null);

  // Staff Management State
  const [staffUsers, setStaffUsers] = useState<User[]>([]);
  const [isAddStaffOpen, setIsAddStaffOpen] = useState(false);
  const [newStaff, setNewStaff] = useState({ username: '', full_name: '', password: '', role: 'CASHIER' });
  const [resetPwUserId, setResetPwUserId] = useState<number | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [visiblePasswords, setVisiblePasswords] = useState<{ [userId: number]: boolean }>({});
  const [isEditStaffOpen, setIsEditStaffOpen] = useState(false);
  const [editingStaff, setEditingStaff] = useState<{ id: number; username: string; full_name: string; role: string; is_active: boolean } | null>(null);

  // 21-Word Security Factory Purge State
  const [isGeneratingPurgeKey, setIsGeneratingPurgeKey] = useState(false);
  const [purgeKeyFile, setPurgeKeyFile] = useState<File | null>(null);
  const [purgeKeyTextPreview, setPurgeKeyTextPreview] = useState<string | null>(null);
  const [isWipingTestData, setIsWipingTestData] = useState(false);
  const [factoryPurgeResult, setFactoryPurgeResult] = useState<string | null>(null);
  const purgeFileInputRef = useRef<HTMLInputElement>(null);

  // Mobile Connect & Multi-Store Cloud Sync State
  const [mobileNetworkInfo, setMobileNetworkInfo] = useState<{
    shop_name: string;
    local_ip: string;
    port: number;
    api_base_url: string;
    status: string;
    pairing_code: string;
  } | null>(null);
  const [cloudSyncInfo, setCloudSyncInfo] = useState<{
    store_id?: string;
    store_token: string;
    shop_name: string;
    cloud_hub_url: string;
    cloud_sync_enabled: boolean;
    last_cloud_sync_at: string | null;
    cloud_sync_status: string;
    cloud_sync_error: string | null;
    qr_pairing_string: string;
  } | null>(null);
  const [cloudHubUrlInput, setCloudHubUrlInput] = useState<string>('');
  const [isSavingHubUrl, setIsSavingHubUrl] = useState(false);
  const [saveHubSuccess, setSaveHubSuccess] = useState(false);
  const [customTunnelUrl, setCustomTunnelUrl] = useState<string>(() => localStorage.getItem('dolly_pos_tunnel_url') || '');
  const [copyCodeSuccess, setCopyCodeSuccess] = useState(false);
  const [copyUrlSuccess, setCopyUrlSuccess] = useState(false);
  const [isLoadingMobileInfo, setIsLoadingMobileInfo] = useState(false);
  const [isSyncingHub, setIsSyncingHub] = useState(false);
  const [syncStatusMsg, setSyncStatusMsg] = useState<string | null>(null);

  const fetchMobileInfo = async () => {
    setIsLoadingMobileInfo(true);
    try {
      const [netRes, syncRes] = await Promise.allSettled([
        api.get('/mobile/network-info'),
        api.get('/cloud-sync/status')
      ]);
      if (netRes.status === 'fulfilled') {
        setMobileNetworkInfo(netRes.value.data);
      }
      if (syncRes.status === 'fulfilled') {
        setCloudSyncInfo(syncRes.value.data);
        if (syncRes.value.data?.cloud_hub_url) {
          setCloudHubUrlInput(syncRes.value.data.cloud_hub_url);
        }
      }
    } catch (e) {
      console.error('Failed to fetch mobile & cloud sync info:', e);
    } finally {
      setIsLoadingMobileInfo(false);
    }
  };

  const handleSaveCloudHubUrl = async () => {
    if (!cloudHubUrlInput.trim()) {
      alert('Please enter a valid Cloud Hub Gateway URL');
      return;
    }
    const clean = cloudHubUrlInput.trim().replace(/\/$/, '');
    setIsSavingHubUrl(true);
    setSaveHubSuccess(false);
    try {
      const res = await api.post('/cloud-sync/configure', { cloud_hub_url: clean });
      if (res.data?.status === 'success') {
        setSaveHubSuccess(true);
        setCloudSyncInfo(prev => prev ? { ...prev, cloud_hub_url: clean } : null);
        setTimeout(() => setSaveHubSuccess(false), 3000);
      }
    } catch (err: any) {
      alert(err?.response?.data?.detail || 'Failed to update Cloud Hub URL');
    } finally {
      setIsSavingHubUrl(false);
    }
  };

  const [isTestingHub, setIsTestingHub] = useState(false);
  const [testHubResult, setTestHubResult] = useState<{
    status: 'online' | 'not_found' | 'error' | 'timeout' | 'unreachable';
    message: string;
    latency_ms?: number;
  } | null>(null);

  const handleTestCloudHubConnection = async () => {
    if (!cloudHubUrlInput.trim()) {
      alert('Please enter a Cloud Hub URL to test');
      return;
    }
    const clean = cloudHubUrlInput.trim().replace(/\/$/, '');
    setIsTestingHub(true);
    setTestHubResult(null);
    try {
      const res = await api.post('/cloud-sync/test-connection', { cloud_hub_url: clean });
      setTestHubResult(res.data);
    } catch (err: any) {
      setTestHubResult({
        status: 'error',
        message: err?.response?.data?.detail || 'Connection test failed.'
      });
    } finally {
      setIsTestingHub(false);
    }
  };

  const handleResetDefaultHubUrl = () => {
    setCloudHubUrlInput('https://dollypos-hub.onrender.com');
    setTestHubResult(null);
  };



  const handleTriggerSyncNow = async () => {
    setIsSyncingHub(true);
    setSyncStatusMsg(null);
    try {
      const res = await api.post('/cloud-sync/trigger');
      if (res.data?.status === 'success') {
        setSyncStatusMsg('Synced successfully to Cloud Hub!');
      } else {
        setSyncStatusMsg(res.data?.message || 'Sync completed.');
      }
      const syncRes = await api.get('/cloud-sync/status');
      setCloudSyncInfo(syncRes.data);
    } catch (err: any) {
      setSyncStatusMsg(err?.response?.data?.detail || 'Sync failed.');
    } finally {
      setIsSyncingHub(false);
      setTimeout(() => setSyncStatusMsg(null), 4000);
    }
  };

  const handleSaveTunnelUrl = (val: string) => {
    const clean = val.trim().replace(/\/$/, '');
    setCustomTunnelUrl(clean);
    localStorage.setItem('dolly_pos_tunnel_url', clean);
  };

  // Category Management State
  const [categories, setCategories] = useState<Category[]>([]);
  const [newCatName, setNewCatName] = useState('');
  const [newSubcatName, setNewSubcatName] = useState('');
  const [selectedCatIdForSubcat, setSelectedCatIdForSubcat] = useState<number | null>(null);
  const [editingCategory, setEditingCategory] = useState<{ id: number; name: string } | null>(null);
  const [editingSubcategory, setEditingSubcategory] = useState<{ id: number; name: string } | null>(null);

  // Hardware Printer Test Suite State
  const [testReceiptData, setTestReceiptData] = useState<any | null>(null);
  const [isGeneratingTestBarcode, setIsGeneratingTestBarcode] = useState(false);

  // Longevity & Database Optimization
  const [longevityAudit, setLongevityAudit] = useState<any>(null);
  const [isOptimizing, setIsOptimizing] = useState(false);
  const [optimizeMsg, setOptimizeMsg] = useState<string | null>(null);
  const [isFetchingLongevity, setIsFetchingLongevity] = useState(false);

  // Backup & Disaster Recovery State
  const [existingBackups, setExistingBackups] = useState<any[]>([]);
  const [backupConfig, setBackupConfig] = useState({
    backup_path: 'C:\\DollyPos_Backups',
    auto_backup: true,
    backup_frequency: 'MONTHLY',
    backup_filename_prefix: 'DollyToys'
  });
  const [isSavingPrefix, setIsSavingPrefix] = useState(false);
  const [backupStatus, setBackupStatus] = useState<any>(null);
  const [isCreatingBackup, setIsCreatingBackup] = useState(false);
  const [isSavingBackupPath, setIsSavingBackupPath] = useState(false);
  const [backupMsg, setBackupMsg] = useState<string | null>(null);
  const [isRestoring, setIsRestoring] = useState(false);
  const [restoreMsg, setRestoreMsg] = useState<string | null>(null);
  const [isExportingJson, setIsExportingJson] = useState(false);
  const [downloadingFile, setDownloadingFile] = useState<string | null>(null);

  // Google Drive Cloud Sync & Retention State
  const [googleDriveStatus, setGoogleDriveStatus] = useState<{
    connected: boolean;
    email: string | null;
    folder_name: string;
    folder_id: string | null;
    backup_destination: 'BOTH' | 'GOOGLE_DRIVE_ONLY' | 'LOCAL_ONLY';
    backup_on_app_close: boolean;
    backup_retention_days: number;
    last_cloud_backup_at: string | null;
    has_custom_credentials?: boolean;
  }>({
    connected: false,
    email: null,
    folder_name: 'DollyPOS_Cloud_Backups',
    folder_id: null,
    backup_destination: 'BOTH',
    backup_on_app_close: true,
    backup_retention_days: 30,
    last_cloud_backup_at: null
  });
  const [cloudFiles, setCloudFiles] = useState<any[]>([]);
  const [isFetchingCloudFiles, setIsFetchingCloudFiles] = useState(false);
  const [isSyncingCloud, setIsSyncingCloud] = useState(false);
  const [isConnectingGoogle, setIsConnectingGoogle] = useState(false);
  const [googleMsg, setGoogleMsg] = useState<string | null>(null);

  // Google OAuth Credentials Config
  const [isCredentialsModalOpen, setIsCredentialsModalOpen] = useState(false);
  const [customClientId, setCustomClientId] = useState('');
  const [customClientSecret, setCustomClientSecret] = useState('');
  const [showClientId, setShowClientId] = useState(true);
  const [showClientSecret, setShowClientSecret] = useState(false);
  const [isSavingCredentials, setIsSavingCredentials] = useState(false);

  // Unified Backups Studio State
  const [backupFilter, setBackupFilter] = useState<'ALL' | 'CLOUD' | 'LOCAL'>('ALL');
  const [backupSearch, setBackupSearch] = useState('');
  const [restoringFile, setRestoringFile] = useState<string | null>(null);

  useEffect(() => {
    fetchSettings();
  }, []);

  // Lazy load tab-specific data on-demand when user clicks each tab
  useEffect(() => {
    if (!isOwner()) return;

    if (activeTab === 'STAFF') {
      fetchStaffUsers();
    } else if (activeTab === 'CATEGORIES') {
      fetchCategories();
    } else if (activeTab === 'BACKUP') {
      fetchBackupStatus();
      fetchGoogleDriveStatus();
    } else if (activeTab === 'MOBILE') {
      fetchMobileInfo();
    }
  }, [activeTab]);

  // Listen for Google OAuth popup messages
  useEffect(() => {
    const handleAuthMessage = (event: MessageEvent) => {
      if (event.data && event.data.type === 'GOOGLE_DRIVE_CONNECTED') {
        fetchGoogleDriveStatus();
        fetchSettings();
        setGoogleMsg(`✓ Google Drive successfully connected (${event.data.email || 'Your Account'})!`);
      }
    };
    window.addEventListener('message', handleAuthMessage);
    return () => window.removeEventListener('message', handleAuthMessage);
  }, []);

  // Close active modals on Escape key & quick-switch Settings tabs (Shift+C Categories, Shift+M Mobile)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing = Boolean(
        target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)
      );
      if (!typing && e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey) {
        const k = e.key.toLowerCase();
        if (k === 'c') {
          e.preventDefault();
          setActiveTab('CATEGORIES');
          return;
        }
        if (k === 'm') {
          e.preventDefault();
          setActiveTab('MOBILE');
          return;
        }
      }

      if (e.key === 'Escape') {
        if (isAddStaffOpen) {
          e.preventDefault();
          setIsAddStaffOpen(false);
        } else if (resetPwUserId) {
          e.preventDefault();
          setResetPwUserId(null);
        } else if (selectedCatIdForSubcat) {
          e.preventDefault();
          setSelectedCatIdForSubcat(null);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isAddStaffOpen, resetPwUserId, selectedCatIdForSubcat]);

  const fetchSettings = async () => {
    try {
      const res = await api.get('/settings');
      setSettings(res.data);
      if (res.data.sound_enabled !== undefined) {
        localStorage.setItem('dolly_sound_enabled', String(res.data.sound_enabled));
      }
      if (res.data.backup_path || res.data.backup_filename_prefix) {
        setBackupConfig(prev => ({
          ...prev,
          backup_path: res.data.backup_path || prev.backup_path,
          auto_backup: res.data.auto_backup ?? true,
          backup_frequency: res.data.backup_frequency || prev.backup_frequency || 'DAILY',
          backup_filename_prefix: res.data.backup_filename_prefix || prev.backup_filename_prefix || 'DollyToys'
        }));
      }
    } catch (e) {
      console.error(e);
    }
  };

  const fetchStaffUsers = async () => {
    try {
      const res = await api.get('/auth/users');
      setStaffUsers(res.data);
    } catch (e) {
      console.error(e);
    }
  };

  const fetchCategories = async () => {
    try {
      const res = await api.get('/categories');
      const sorted = (res.data || []).map((c: Category) => ({
        ...c,
        subcategories: [...(c.subcategories || [])].sort((a, b) => (a.id ?? 0) - (b.id ?? 0)),
      }));
      setCategories(sorted);
    } catch (e) {
      console.error(e);
    }
  };

  const handleFetchLongevityAudit = async () => {
    setIsFetchingLongevity(true);
    try {
      const res = await api.get('/settings/longevity-audit');
      setLongevityAudit(res.data);
    } catch (e) {
      console.error('Failed to fetch longevity audit', e);
    } finally {
      setIsFetchingLongevity(false);
    }
  };

  const fetchBackupStatus = async () => {
    try {
      const res = await api.get('/backup/status');
      setBackupStatus(res.data);
      setExistingBackups(res.data.backups || []);
      if (res.data.backup_directory || res.data.backup_filename_prefix) {
        setBackupConfig(prev => ({
          ...prev,
          backup_path: res.data.backup_directory || prev.backup_path,
          auto_backup: res.data.auto_backup_enabled ?? true,
          backup_frequency: res.data.backup_frequency || prev.backup_frequency || 'DAILY',
          backup_filename_prefix: res.data.backup_filename_prefix || prev.backup_filename_prefix || 'DollyToys'
        }));
      }
    } catch (e) {
      console.error(e);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    setSaveSuccess(false);

    try {
      const payload = {
        ...settings,
        power_footer_text: OWNER_SIGNATURE_FOOTER
      };
      const res = await api.put('/settings', payload);
      setSettings(res.data);
      useSettingStore.getState().fetchSettings();
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 3000);
    } catch (err: any) {
      alert(err.response?.data?.detail || 'Failed to update settings');
    } finally {
      setIsSaving(false);
    }
  };

  const handleCreateStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post('/auth/users', newStaff);
      setIsAddStaffOpen(false);
      setNewStaff({ username: '', full_name: '', password: '', role: 'STAFF' });
      fetchStaffUsers();
    } catch (err: any) {
      alert(err.response?.data?.detail || 'Failed to create staff account');
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetPwUserId || !newPassword) return;
    try {
      await api.post('/auth/users/reset-password', {
        user_id: resetPwUserId,
        new_password: newPassword
      });
      alert('Password updated successfully!');
      setResetPwUserId(null);
      setNewPassword('');
      fetchStaffUsers();
    } catch (err: any) {
      alert(err.response?.data?.detail || 'Failed to reset password');
    }
  };

  const handleTogglePasswordVisibility = (userId: number) => {
    setVisiblePasswords(prev => ({
      ...prev,
      [userId]: !prev[userId]
    }));
  };

  const handleOpenEditStaff = (u: User) => {
    setEditingStaff({
      id: u.id,
      username: u.username,
      full_name: u.full_name,
      role: u.role,
      is_active: u.is_active
    });
    setIsEditStaffOpen(true);
  };

  const handleUpdateStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingStaff) return;
    try {
      const res = await api.put(`/auth/users/${editingStaff.id}`, {
        username: editingStaff.username,
        full_name: editingStaff.full_name,
        role: editingStaff.role,
        is_active: editingStaff.is_active
      });
      // If updating the currently logged-in user, refresh auth state immediately
      const currentUser = useAuthStore.getState().user;
      if (currentUser && currentUser.id === editingStaff.id) {
        useAuthStore.getState().setUser(res.data);
      }
      alert('Staff details updated successfully!');
      setIsEditStaffOpen(false);
      setEditingStaff(null);
      fetchStaffUsers();
    } catch (err: any) {
      alert(err.response?.data?.detail || 'Failed to update staff account');
    }
  };

  const handleDeactivateStaff = async (userId: number, name: string) => {
    if (!window.confirm(`Deactivate staff user "${name}"?`)) return;
    try {
      await api.delete(`/auth/users/${userId}`);
      fetchStaffUsers();
    } catch (err: any) {
      alert(err.response?.data?.detail || 'Failed to deactivate user');
    }
  };

  // 21-Word Security Purge Handlers
  const handleGeneratePurgeKey = async () => {
    setIsGeneratingPurgeKey(true);
    setFactoryPurgeResult(null);
    try {
      const res = await api.get('/settings/generate-purge-key');
      const blob = new Blob([res.data.file_content], { type: 'text/plain;charset=utf-8' });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', res.data.filename || 'dolly-pos-master-purge-key.txt');
      document.body.appendChild(link);
      link.click();
      link.remove();
      alert('21-Word Security Authorization Key downloaded successfully!\n\nTo wipe test data, upload this .txt file in Step 2 below.');
    } catch (err: any) {
      alert(err.response?.data?.detail || 'Failed to generate security authorization key');
    } finally {
      setIsGeneratingPurgeKey(false);
    }
  };

  const handlePurgeFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setPurgeKeyFile(file);
      const reader = new FileReader();
      reader.onload = (event) => {
        setPurgeKeyTextPreview(event.target?.result as string);
      };
      reader.readAsText(file);
    }
  };

  const handleFactoryPurgeWipe = async () => {
    if (!purgeKeyTextPreview || !purgeKeyTextPreview.trim()) {
      alert('Please upload the downloaded 21-word key file (.txt) first.');
      return;
    }

    if (!window.confirm('CRITICAL FINAL CONFIRMATION:\n\nThis will permanently wipe all test data (inventory products, sales bills, purchases, expenses, customers, barcodes, damaged stock, whatsapp logs).\n\nYour Admin account and Store Settings will be preserved.\n\nAre you 100% sure you want to perform a factory reset?')) {
      return;
    }

    setIsWipingTestData(true);
    setFactoryPurgeResult(null);
    try {
      const res = await api.post('/settings/purge-all-test-data', {
        key_content: purgeKeyTextPreview
      });
      setFactoryPurgeResult(res.data.message);
      setPurgeKeyFile(null);
      setPurgeKeyTextPreview(null);
      if (purgeFileInputRef.current) {
        purgeFileInputRef.current.value = '';
      }
      alert(res.data.message);
      fetchSettings();
      fetchStaffUsers();
      fetchCategories();
      handleFetchLongevityAudit();
    } catch (err: any) {
      alert(err.response?.data?.detail || 'Failed to execute factory reset purge');
    } finally {
      setIsWipingTestData(false);
    }
  };

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCatName.trim()) return;
    try {
      await api.post('/categories', { name: newCatName.trim() });
      setNewCatName('');
      fetchCategories();
    } catch (err: any) {
      alert(err.response?.data?.detail || 'Failed to add category');
    }
  };

  const handleAddSubcategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCatIdForSubcat || !newSubcatName.trim()) return;
    try {
      await api.post('/categories/subcategories', {
        category_id: selectedCatIdForSubcat,
        name: newSubcatName.trim()
      });
      setNewSubcatName('');
      setSelectedCatIdForSubcat(null);
      fetchCategories();
    } catch (err: any) {
      alert(err.response?.data?.detail || 'Failed to add subcategory');
    }
  };

  const handleUpdateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCategory || !editingCategory.name.trim()) return;
    try {
      await api.put(`/categories/${editingCategory.id}`, { name: editingCategory.name.trim() });
      setEditingCategory(null);
      fetchCategories();
    } catch (err: any) {
      alert(err.response?.data?.detail || 'Failed to update category');
    }
  };

  const handleDeleteCategory = async (catId: number, catName: string) => {
    const confirmDelete = window.confirm(`Are you sure you want to delete Category "${catName}"? All its subcategories will also be deleted.`);
    if (!confirmDelete) return;
    try {
      await api.delete(`/categories/${catId}`);
      fetchCategories();
    } catch (err: any) {
      alert(err.response?.data?.detail || 'Failed to delete category');
    }
  };

  const handleUpdateSubcategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSubcategory || !editingSubcategory.name.trim()) return;
    try {
      await api.put(`/categories/subcategories/${editingSubcategory.id}`, { name: editingSubcategory.name.trim() });
      setEditingSubcategory(null);
      fetchCategories();
    } catch (err: any) {
      alert(err.response?.data?.detail || 'Failed to update subcategory');
    }
  };

  const handleDeleteSubcategory = async (subcatId: number, subcatName: string) => {
    const confirmDelete = window.confirm(`Are you sure you want to delete Subcategory "${subcatName}"?`);
    if (!confirmDelete) return;
    try {
      await api.delete(`/categories/subcategories/${subcatId}`);
      fetchCategories();
    } catch (err: any) {
      alert(err.response?.data?.detail || 'Failed to delete subcategory');
    }
  };

  // Hardware Printer Test Handlers
  const handleTestPrintReceipt = () => {
    const now = new Date();
    const formattedDate = `${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear()} ${now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true })}`;
    
    const mockBill = {
      bill_number: 'TEST-0001',
      bill_date: formattedDate,
      customer_name: 'Test Customer (Hardware Check)',
      customer_phone: '9876543210',
      shop_name: settings.shop_name || 'Dolly Toys & Kids Wear',
      tag_line: settings.tag_line || 'Exclusive Kids Wear & Quality Toys',
      is_tagline_bold: settings.is_tagline_bold || false,
      address: settings.address || 'Agra Road, Near Mahatma Gandhi Statue, Dhule',
      mobile: settings.mobile || '7972558842',
      gstin: settings.gstin || '',
      show_gst_on_bill: settings.show_gst_on_bill || false,
      upi_id: settings.upi_id || '7972558842@upi',
      show_upi_qr_on_bill: settings.show_upi_qr_on_bill !== false,
      bill_header: settings.bill_header || 'Tax Invoice / Retail Bill',
      bill_footer: settings.bill_footer || 'Thank you for shopping with Dolly Toys! Visit Again.',
      footer_font_size: settings.footer_font_size || '10px',
      is_footer_bold: settings.is_footer_bold || false,
      power_footer_text: OWNER_SIGNATURE_FOOTER,
      power_footer_font_size: settings.power_footer_font_size || '9px',
      is_power_footer_bold: settings.is_power_footer_bold || false,
      terms_and_conditions: settings.terms_and_conditions || '1. Goods once sold can be exchanged within 7 days with original tag and bill intact.\n2. No cash refund.',
      show_terms_on_bill: settings.show_terms_on_bill !== false,
      instagram_handle: settings.instagram_handle || '@dollytoys_dhule',
      show_instagram_on_bill: settings.show_instagram_on_bill !== false,
      items: [
        {
          item_name: 'Kids Cotton Party Shirt',
          size: '26',
          color: 'Sky Blue',
          quantity: 2,
          unit_price: 349.00,
          total_price: 698.00
        },
        {
          item_name: 'Plush Musical Teddy Bear',
          size: 'Medium',
          color: 'Brown',
          quantity: 1,
          unit_price: 499.00,
          total_price: 499.00
        }
      ],
      subtotal: 1197.00,
      discount_amount: 97.00,
      tax_amount: settings.show_gst_on_bill ? 55.00 : 0.00,
      grand_total: 1100.00,
      paid_amount: 1100.00,
      due_amount: 0.00,
      payment_mode: 'UPI',
      payment_status: 'PAID'
    };
    setTestReceiptData(mockBill);
  };

  const handleTestPrintBarcode = async (mode: '1UP_50x25' | '2UP_50x25' | 'A4_SHEET') => {
    setIsGeneratingTestBarcode(true);
    try {
      const res1 = await api.get('/barcode/generate/TEST-880011');
      const res2 = await api.get('/barcode/generate/TEST-880012');
      const img1 = res1.data.image_data_url || res1.data.barcode_base64;
      const img2 = res2.data.image_data_url || res2.data.barcode_base64;

      const sampleItems: PrintStickerItem[] = [
        {
          productName: 'Kids Denim Jeans (Test Label)',
          size: '26',
          color: 'Dark Blue',
          barcode: 'TEST-880011',
          mrp: 799.00,
          barcodeImage: img1
        },
        {
          productName: 'Remote Stunt Car (Test Label)',
          size: 'Std',
          color: 'Racing Red',
          barcode: 'TEST-880012',
          mrp: 599.00,
          barcodeImage: img2
        }
      ];

      if (mode === 'A4_SHEET') {
        const fullSheet: PrintStickerItem[] = [];
        for (let i = 0; i < 12; i++) {
          fullSheet.push(sampleItems[0]);
          fullSheet.push(sampleItems[1]);
        }
        printBarcodeStickers(fullSheet, 'A4_SHEET', 'left');
      } else if (mode === '2UP_50x25') {
        printBarcodeStickers(sampleItems, '2UP_50x25', 'left');
      } else {
        printBarcodeStickers([sampleItems[0]], '1UP_50x25', 'left');
      }
    } catch (err) {
      alert('Failed to generate test barcode stickers. Please ensure backend is running.');
    } finally {
      setIsGeneratingTestBarcode(false);
    }
  };

  const handleOptimizeDatabase = async () => {
    setIsOptimizing(true);
    setOptimizeMsg(null);
    try {
      const res = await api.post('/ai/optimize-indexes');
      setOptimizeMsg(res.data.message);
      handleFetchLongevityAudit();
    } catch (e: any) {
      alert(e.response?.data?.detail || 'Failed to optimize indexes');
    } finally {
      setIsOptimizing(false);
    }
  };

  // Backup & Restore Handlers
  const handleSaveBackupFrequency = async (newFreq?: string) => {
    const freq = newFreq || backupConfig.backup_frequency || 'DAILY';
    setBackupConfig(prev => ({ ...prev, backup_frequency: freq }));
    try {
      const res = await api.post('/backup/save-config', {
        backup_path: backupConfig.backup_path,
        auto_backup: backupConfig.auto_backup,
        backup_frequency: freq,
        backup_filename_prefix: backupConfig.backup_filename_prefix || 'DollyToys'
      });
      setBackupMsg(`✓ Backup frequency saved: ${freq === 'DAILY' ? '📅 Daily' : freq === 'WEEKLY_MONDAY' ? '📆 Weekly (Monday)' : '🗓️ Monthly (1st)'}`);
      fetchBackupStatus();
    } catch (err: any) {
      alert(err.response?.data?.detail || 'Failed to save backup schedule frequency');
    }
  };

  const handleSaveBackupPath = async () => {
    setIsSavingBackupPath(true);
    setBackupMsg(null);
    try {
      const res = await api.post('/backup/save-config', {
        backup_path: backupConfig.backup_path,
        auto_backup: backupConfig.auto_backup,
        backup_frequency: backupConfig.backup_frequency || 'DAILY',
        backup_filename_prefix: backupConfig.backup_filename_prefix || 'DollyToys'
      });
      // Also run instant test backup to verify folder works
      const backupRes = await api.post('/backup/create');
      setBackupMsg(`✓ Saved! Target folder set to: ${res.data.backup_path} (${res.data.backup_frequency || 'DAILY'}). Verified with test backup: ${backupRes.data.file_name}`);
      fetchBackupStatus();
    } catch (err: any) {
      alert(err.response?.data?.detail || 'Failed to save backup path');
    } finally {
      setIsSavingBackupPath(false);
    }
  };

  const handleSaveBackupPrefix = async () => {
    setIsSavingPrefix(true);
    setBackupMsg(null);
    try {
      const cleanPrefix = (backupConfig.backup_filename_prefix || 'DollyToys').replace(/[^a-zA-Z0-9_-]/g, '').trim() || 'DollyToys';
      setBackupConfig(prev => ({ ...prev, backup_filename_prefix: cleanPrefix }));
      await api.post('/backup/save-config', {
        backup_path: backupConfig.backup_path,
        auto_backup: backupConfig.auto_backup,
        backup_frequency: backupConfig.backup_frequency || 'DAILY',
        backup_filename_prefix: cleanPrefix
      });
      setBackupMsg(`✓ Backup file prefix saved: "${cleanPrefix}_Backup_..."`);
      fetchBackupStatus();
    } catch (err: any) {
      alert(err.response?.data?.detail || 'Failed to save backup filename prefix');
    } finally {
      setIsSavingPrefix(false);
    }
  };

  const handleExportFullJsonBackup = async () => {
    setIsExportingJson(true);
    try {
      const res = await api.get('/backup/export-full-json', { responseType: 'blob', timeout: 300000 });
      const blob = new Blob([res.data], { type: 'application/json' });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `${backupConfig.backup_filename_prefix || 'DollyToys'}_CompleteDatabaseBackup_${Date.now()}.json`);
      document.body.appendChild(link);
      link.click();
      link.remove();
    } catch (e) {
      alert('Failed to export full database backup. The database is large (>150MB), please ensure backend is connected and try again.');
    } finally {
      setIsExportingJson(false);
    }
  };

  const handleCreateInstantBackup = async () => {
    setIsCreatingBackup(true);
    setBackupMsg(null);
    try {
      const res = await api.post('/backup/create', {}, { timeout: 180000 });
      setBackupMsg(res.data.message || 'Full database backup created successfully in folder!');
      fetchBackupStatus();
    } catch (err: any) {
      alert(err.response?.data?.detail || 'Failed to create backup snapshot');
    } finally {
      setIsCreatingBackup(false);
    }
  };

  const handleDownloadBackupFile = async (filename: string) => {
    setDownloadingFile(filename);
    try {
      const res = await api.get(`/backup/download/${filename}`, { responseType: 'blob', timeout: 300000 });
      const blob = new Blob([res.data], { type: 'application/octet-stream' });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', filename);
      document.body.appendChild(link);
      link.click();
      link.remove();
    } catch (e) {
      alert('Failed to download backup file. The backup file is large, please retry.');
    } finally {
      setDownloadingFile(null);
    }
  };

  const handleImportJsonBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const confirmRestore = window.confirm(`WARNING: Are you sure you want to restore database from "${file.name}"? This will import all products, barcodes, vendors, and customers.`);
    if (!confirmRestore) return;

    const formData = new FormData();
    formData.append('file', file);

    setIsRestoring(true);
    setRestoreMsg(null);
    try {
      const res = await api.post('/backup/import-full-json', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
        timeout: 180000 // 3 minutes timeout for restoring 20,000+ items
      });
      setRestoreMsg(res.data.message);
      alert(res.data.message);
      handleFetchLongevityAudit();
    } catch (err: any) {
      setRestoreMsg(err.response?.data?.detail || err.message || 'Failed to restore database from backup file.');
    } finally {
      setIsRestoring(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleDownloadCloudBackupFile = async (fileId: string, filename: string) => {
    try {
      const res = await api.get(`/google-drive/download/${fileId}`, {
        params: { filename },
        responseType: 'blob'
      });
      const blob = new Blob([res.data], { type: 'application/json' });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', filename);
      document.body.appendChild(link);
      link.click();
      link.remove();
    } catch (e) {
      alert('Failed to download cloud backup file');
    }
  };

  // Google Drive Cloud Sync Handlers
  const fetchGoogleDriveStatus = async () => {
    try {
      const res = await api.get('/google-drive/status');
      setGoogleDriveStatus(res.data);
      if (res.data?.client_id) {
        setCustomClientId(res.data.client_id);
      }
      if (res.data?.client_secret) {
        setCustomClientSecret(res.data.client_secret);
      }
      if (res.data.connected) {
        fetchCloudFiles();
      }
    } catch (e) {
      console.error(e);
    }
  };

  const fetchCloudFiles = async () => {
    setIsFetchingCloudFiles(true);
    try {
      const res = await api.get('/google-drive/cloud-files');
      setCloudFiles(res.data?.files || []);
    } catch (e) {
      console.error(e);
    } finally {
      setIsFetchingCloudFiles(false);
    }
  };

  const handleConnectGoogleDrive = async () => {
    setIsConnectingGoogle(true);
    setGoogleMsg(null);
    try {
      const res = await api.get('/google-drive/auth-url');
      const authUrl = res.data?.auth_url;
      if (authUrl) {
        const width = 550;
        const height = 650;
        const left = window.screen.width / 2 - width / 2;
        const top = window.screen.height / 2 - height / 2;
        window.open(
          authUrl,
          'GoogleDriveAuth',
          `width=${width},height=${height},top=${top},left=${left},scrollbars=yes`
        );
      }
    } catch (err: any) {
      alert(err.response?.data?.detail || 'Failed to initialize Google Authorization.');
    } finally {
      setIsConnectingGoogle(false);
    }
  };

  const handleSaveGoogleCredentials = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customClientId.trim()) {
      alert('Please enter your Google OAuth Client ID');
      return;
    }
    setIsSavingCredentials(true);
    try {
      await api.post('/google-drive/save-credentials', {
        client_id: customClientId.trim(),
        client_secret: customClientSecret.trim() || undefined
      });
      alert('✓ Google OAuth credentials saved successfully! You can now click "Connect Google Account".');
      setIsCredentialsModalOpen(false);
      fetchGoogleDriveStatus();
    } catch (err: any) {
      alert(err.response?.data?.detail || 'Failed to save Google OAuth credentials');
    } finally {
      setIsSavingCredentials(false);
    }
  };

  const handleDisconnectGoogleDrive = async () => {
    const confirmDisc = window.confirm('Are you sure you want to disconnect your Google Account from Dolly POS Cloud Backups?');
    if (!confirmDisc) return;
    try {
      await api.post('/google-drive/disconnect');
      setGoogleMsg('✓ Google Account disconnected successfully.');
      fetchGoogleDriveStatus();
    } catch (err: any) {
      alert(err.response?.data?.detail || 'Failed to disconnect Google Account.');
    }
  };

  const handleSaveBackupPreferences = async (
    updates: Partial<{
      backup_destination: 'BOTH' | 'GOOGLE_DRIVE_ONLY' | 'LOCAL_ONLY';
      backup_on_app_close: boolean;
      backup_retention_days: number;
    }>
  ) => {
    const payload = {
      backup_destination: updates.backup_destination ?? googleDriveStatus.backup_destination,
      backup_on_app_close: updates.backup_on_app_close ?? googleDriveStatus.backup_on_app_close,
      backup_retention_days: updates.backup_retention_days ?? googleDriveStatus.backup_retention_days
    };
    try {
      const res = await api.post('/google-drive/save-preferences', payload);
      setGoogleDriveStatus(prev => ({ ...prev, ...payload }));
      setGoogleMsg('✓ Backup & Retention preferences saved successfully.');
    } catch (err: any) {
      alert(err.response?.data?.detail || 'Failed to save backup preferences.');
    }
  };

  const handleSyncToGoogleDriveNow = async () => {
    setIsSyncingCloud(true);
    setGoogleMsg(null);
    try {
      const res = await api.post('/google-drive/sync-now');
      setGoogleMsg(`✓ Snapshot synced to Google Drive folder "DollyPOS_Cloud_Backups" (${res.data?.local_file?.file_name || 'Backup File'})!`);
      fetchGoogleDriveStatus();
      fetchCloudFiles();
      fetchBackupStatus();
    } catch (err: any) {
      alert(err.response?.data?.detail || 'Failed to sync backup to Google Drive. Please check your internet connection.');
    } finally {
      setIsSyncingCloud(false);
    }
  };

  const handleRestoreFromCloud = async (fileId: string, filename: string) => {
    const confirm = window.confirm(
      `⚠️ RESTORE FROM GOOGLE DRIVE CLOUD\n\nFile: ${filename}\n\nAre you sure you want to restore your database from this cloud snapshot?\nThis will import all products, bills, purchases, expenses, and ledgers into your database.`
    );
    if (!confirm) return;

    setRestoringFile(filename);
    setRestoreMsg(null);
    try {
      const res = await api.post(`/google-drive/restore/${fileId}`);
      const successMessage = res.data?.message || 'Database restored successfully from Google Drive!';
      setRestoreMsg(successMessage);
      alert(successMessage);
      fetchBackupStatus();
      fetchCloudFiles();
      handleFetchLongevityAudit();
    } catch (err: any) {
      const errMsg = err.response?.data?.detail || err.message || 'Failed to restore database from Google Drive.';
      setRestoreMsg(errMsg);
      alert(`Restore Error: ${errMsg}`);
    } finally {
      setRestoringFile(null);
    }
  };

  const handleRestoreFromLocal = async (filename: string) => {
    const confirm = window.confirm(
      `⚠️ RESTORE FROM LOCAL BACKUP DISK\n\nFile: ${filename}\n\nAre you sure you want to restore your database from this local backup?\nThis will import all products, bills, purchases, expenses, and ledgers into your database.`
    );
    if (!confirm) return;

    setRestoringFile(filename);
    setRestoreMsg(null);
    try {
      const res = await api.post(`/backup/restore-local/${filename}`);
      const successMessage = res.data?.message || 'Database restored successfully from local backup file!';
      setRestoreMsg(successMessage);
      alert(successMessage);
      fetchBackupStatus();
      fetchCloudFiles();
      handleFetchLongevityAudit();
    } catch (err: any) {
      const errMsg = err.response?.data?.detail || err.message || 'Failed to restore database from local backup.';
      setRestoreMsg(errMsg);
      alert(`Restore Error: ${errMsg}`);
    } finally {
      setRestoringFile(null);
    }
  };

  const unifiedBackups = React.useMemo(() => {
    const map = new Map<string, {
      key: string;
      filename: string;
      location: 'BOTH' | 'GOOGLE_DRIVE' | 'LOCAL';
      method: 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'ON_CLOSE' | 'MANUAL';
      size_kb: number;
      dateStr: string;
      timestamp: number;
      localPath?: string;
      cloudFileId?: string;
      cloudWebLink?: string;
    }>();

    const getMethod = (fn: string): 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'ON_CLOSE' | 'MANUAL' => {
      if (fn.includes('Monthly')) return 'MONTHLY';
      if (fn.includes('Weekly')) return 'WEEKLY';
      if (fn.includes('Daily')) {
        if (/Daily_\d{4}-\d{2}-\d{2}_\d{2}-\d{2}/i.test(fn)) return 'ON_CLOSE';
        return 'DAILY';
      }
      return 'MANUAL';
    };

    // 1. Process local backup files
    (existingBackups || []).forEach((b: any) => {
      const fn = b.filename;
      const ts = b.created_timestamp
        ? (typeof b.created_timestamp === 'number' && b.created_timestamp < 1e11 ? b.created_timestamp * 1000 : Number(b.created_timestamp))
        : Date.now();
      map.set(fn, {
        key: fn,
        filename: fn,
        location: 'LOCAL',
        method: getMethod(fn),
        size_kb: b.size_kb || 0,
        dateStr: new Date(ts).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }),
        timestamp: ts,
        localPath: b.path
      });
    });

    // 2. Process Google Drive cloud files
    (cloudFiles || []).forEach((cf: any) => {
      const fn = cf.filename;
      const ts = cf.created_time ? new Date(cf.created_time).getTime() : Date.now();
      if (map.has(fn)) {
        const item = map.get(fn)!;
        item.location = 'BOTH';
        item.cloudFileId = cf.id;
        item.cloudWebLink = cf.web_link;
      } else {
        map.set(fn, {
          key: cf.id || fn,
          filename: fn,
          location: 'GOOGLE_DRIVE',
          method: getMethod(fn),
          size_kb: cf.size_kb || 0,
          dateStr: new Date(ts).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }),
          timestamp: ts,
          cloudFileId: cf.id,
          cloudWebLink: cf.web_link
        });
      }
    });

    return Array.from(map.values()).sort((a, b) => b.timestamp - a.timestamp);
  }, [existingBackups, cloudFiles]);

  const filteredBackups = React.useMemo(() => {
    return unifiedBackups.filter(b => {
      if (backupFilter === 'CLOUD' && b.location === 'LOCAL') return false;
      if (backupFilter === 'LOCAL' && b.location === 'GOOGLE_DRIVE') return false;
      if (backupSearch.trim() && !b.filename.toLowerCase().includes(backupSearch.toLowerCase().trim())) return false;
      return true;
    });
  }, [unifiedBackups, backupFilter, backupSearch]);

  const cloudBackupsCount = React.useMemo(() => {
    return unifiedBackups.filter(b => b.location === 'GOOGLE_DRIVE' || b.location === 'BOTH').length;
  }, [unifiedBackups]);

  const localBackupsCount = React.useMemo(() => {
    return unifiedBackups.filter(b => b.location === 'LOCAL' || b.location === 'BOTH').length;
  }, [unifiedBackups]);

  return (
    <div className="flex-1 flex flex-col h-full bg-slate-100 dark:bg-slate-950 overflow-y-auto select-none p-4 space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs">
        <div className="flex items-center space-x-3">
          <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-pink-500 to-rose-600 flex items-center justify-center text-white shadow-md shadow-pink-500/20">
            <Settings className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-lg font-bold text-slate-800 dark:text-white">
              Store, Staff, Hardware & Backup Studio
            </h1>
            <p className="text-xs text-slate-400">
              Manage shop identity, GSTIN display, staff accounts & passwords, categories, hardware printers, and 1-Click database backup & restore.
            </p>
          </div>
        </div>

        {/* Tab Switcher */}
        <div className="flex bg-slate-100 dark:bg-slate-800 p-1 rounded-xl text-xs font-bold flex-wrap gap-1">
          <button
            onClick={() => setActiveTab('STORE')}
            className={`px-3 py-1.5 rounded-lg transition-all ${activeTab === 'STORE' ? 'bg-white dark:bg-slate-700 text-slate-800 dark:text-white shadow-xs' : 'text-slate-500'}`}
          >
            Store Identity
          </button>
          <button
            onClick={() => setActiveTab('CHARGES')}
            className={`px-3 py-1.5 rounded-lg transition-all flex items-center space-x-1.5 ${activeTab === 'CHARGES' ? 'bg-white dark:bg-slate-700 text-amber-600 dark:text-amber-400 font-black shadow-xs' : 'text-slate-500'}`}
          >
            <Zap className="w-3.5 h-3.5 text-amber-500" />
            <span>Charges</span>
          </button>
          <button
            onClick={() => setActiveTab('STAFF')}
            className={`px-3 py-1.5 rounded-lg transition-all ${activeTab === 'STAFF' ? 'bg-white dark:bg-slate-700 text-slate-800 dark:text-white shadow-xs' : 'text-slate-500'}`}
          >
            Staff & Passwords
          </button>
          <button
            onClick={() => setActiveTab('CATEGORIES')}
            className={`px-3 py-1.5 rounded-lg transition-all ${activeTab === 'CATEGORIES' ? 'bg-white dark:bg-slate-700 text-slate-800 dark:text-white shadow-xs' : 'text-slate-500'}`}
          >
            Categories
          </button>
          <button
            onClick={() => setActiveTab('PRINTERS')}
            className={`px-3 py-1.5 rounded-lg transition-all ${activeTab === 'PRINTERS' ? 'bg-white dark:bg-slate-700 text-slate-800 dark:text-white shadow-xs' : 'text-slate-500'}`}
          >
            Printers
          </button>
          <button
            onClick={() => setActiveTab('BACKUP')}
            className={`px-3 py-1.5 rounded-lg transition-all flex items-center space-x-1 ${activeTab === 'BACKUP' ? 'bg-white dark:bg-slate-700 text-pink-600 dark:text-pink-400 shadow-xs' : 'text-slate-500'}`}
          >
            <HardDrive className="w-3.5 h-3.5" />
            <span>Backup & Restore</span>
          </button>
          <button
            onClick={() => setActiveTab('MOBILE')}
            className={`px-3 py-1.5 rounded-lg transition-all flex items-center space-x-1.5 ${activeTab === 'MOBILE' ? 'bg-white dark:bg-slate-700 text-pink-600 dark:text-pink-400 shadow-xs font-bold' : 'text-slate-500'}`}
          >
            <Smartphone className="w-3.5 h-3.5 text-pink-500" />
            <span>Mobile Connect</span>
          </button>
          <button
            onClick={() => {
              setActiveTab('DATABASE');
              handleFetchLongevityAudit();
            }}
            className={`px-3 py-1.5 rounded-lg transition-all ${activeTab === 'DATABASE' ? 'bg-white dark:bg-slate-700 text-slate-800 dark:text-white shadow-xs' : 'text-slate-500'}`}
          >
            50-Yr Scale
          </button>
          <button
            onClick={() => setActiveTab('CLEANUP')}
            className={`px-3 py-1.5 rounded-lg transition-all flex items-center space-x-1 ${activeTab === 'CLEANUP' ? 'bg-white dark:bg-slate-700 text-rose-600 shadow-xs' : 'text-slate-500'}`}
          >
            <Trash2 className="w-3.5 h-3.5 text-rose-500" />
            <span>Data Purge</span>
          </button>
        </div>
      </div>

      {saveSuccess && (
        <div className="p-3 bg-emerald-50 text-emerald-800 rounded-2xl border border-emerald-200 text-xs font-bold flex items-center space-x-2 animate-in fade-in">
          <Check className="w-4 h-4 text-emerald-600" />
          <span>Store settings updated successfully! All receipts and POS modules refreshed.</span>
        </div>
      )}

      {/* TAB 1: STORE IDENTITY & GST */}
      {activeTab === 'STORE' && (
        <form onSubmit={handleSaveSettings} className="space-y-4">
          <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs space-y-4">
            <h2 className="font-bold text-sm text-slate-800 dark:text-white border-b pb-2">
              Store Information & Tax Configuration
            </h2>

            <div className="grid grid-cols-2 gap-4 text-xs">
              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Shop Name
                </label>
                <input
                  type="text"
                  value={settings.shop_name}
                  onChange={(e) => setSettings({ ...settings, shop_name: e.target.value })}
                  className="w-full px-3.5 py-2 bg-slate-50 dark:bg-slate-800 border rounded-xl font-bold"
                  required
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block font-bold text-slate-700 dark:text-slate-300">
                    Tagline / Subtitle
                  </label>
                  <label className="flex items-center space-x-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={settings.is_tagline_bold || false}
                      onChange={(e) => setSettings({ ...settings, is_tagline_bold: e.target.checked })}
                      className="w-3.5 h-3.5 text-pink-600 rounded border-slate-300 focus:ring-pink-500"
                    />
                    <span className="text-[11px] font-bold text-pink-600 dark:text-pink-400">Bold on Bill</span>
                  </label>
                </div>
                <textarea
                  rows={2}
                  value={settings.tag_line || ''}
                  onChange={(e) => setSettings({ ...settings, tag_line: e.target.value })}
                  placeholder="e.g. Exclusive Kids Wear & Quality Toys"
                  className={`w-full px-3.5 py-2 bg-slate-50 dark:bg-slate-800 border rounded-xl ${settings.is_tagline_bold ? 'font-black' : ''}`}
                />

              </div>

              <div className="col-span-2">
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Store Address
                </label>
                <textarea
                  rows={2}
                  value={settings.address || ''}
                  onChange={(e) => setSettings({ ...settings, address: e.target.value })}
                  placeholder="Line 1&#10;Line 2 (or use <br> / <b>bold</b>)"
                  className="w-full px-3.5 py-2 bg-slate-50 dark:bg-slate-800 border rounded-xl"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Contact Mobile Number
                </label>
                <input
                  type="text"
                  value={settings.mobile || ''}
                  onChange={(e) => setSettings({ ...settings, mobile: e.target.value })}
                  className="w-full px-3.5 py-2 bg-slate-50 dark:bg-slate-800 border rounded-xl font-mono font-bold"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block font-bold text-slate-700 dark:text-slate-300">
                    UPI ID (For Dynamic Billing QR)
                  </label>
                  <label className="flex items-center space-x-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={settings.show_upi_qr_on_bill !== false}
                      onChange={(e) => setSettings({ ...settings, show_upi_qr_on_bill: e.target.checked })}
                      className="w-3.5 h-3.5 text-pink-600 rounded border-slate-300 focus:ring-pink-500"
                    />
                    <span className="text-[11px] font-bold text-pink-600 dark:text-pink-400">Show QR on Bill</span>
                  </label>
                </div>
                <input
                  type="text"
                  value={settings.upi_id || ''}
                  onChange={(e) => setSettings({ ...settings, upi_id: e.target.value })}
                  placeholder="e.g. 7972558842@upi"
                  className="w-full px-3.5 py-2 bg-slate-50 dark:bg-slate-800 border rounded-xl font-mono text-pink-600 font-bold"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Shop Opening / Established Date
                </label>
                <input
                  type="date"
                  value={settings.opening_date || '2002-01-01'}
                  onChange={(e) => setSettings({ ...settings, opening_date: e.target.value })}
                  className="w-full px-3.5 py-2 bg-slate-50 dark:bg-slate-800 border rounded-xl font-bold text-slate-800 dark:text-white"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Bill Number Prefix
                </label>
                <input
                  type="text"
                  maxLength={10}
                  value={settings.bill_prefix || 'DLY'}
                  onChange={(e) => setSettings({ ...settings, bill_prefix: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') })}
                  placeholder="e.g. DLY or STR2"
                  className="w-full px-3.5 py-2 uppercase bg-slate-50 dark:bg-slate-800 border rounded-xl font-mono font-bold text-pink-600"
                />
                <span className="text-[10px] text-slate-400 mt-0.5 block">
                  Format: {settings.bill_prefix || 'DLY'}YYMMDD0001 (e.g. DLY2611270001 for Store 1)
                </span>
              </div>
            </div>

            {/* GST Settings Box */}
            <div className="p-4 bg-slate-50 dark:bg-slate-800/50 rounded-2xl border border-slate-200 dark:border-slate-700 space-y-3">
              <h3 className="font-bold text-xs text-slate-800 dark:text-white uppercase tracking-wider">
                GSTIN & Bill Tax Compliance (Optional)
              </h3>
              <div className="grid grid-cols-2 gap-4 text-xs">
                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                    GST Number (GSTIN)
                  </label>
                  <input
                    type="text"
                    value={settings.gstin || ''}
                    onChange={(e) => setSettings({ ...settings, gstin: e.target.value.toUpperCase() })}
                    placeholder="e.g. 27AABCU9603R1ZM (Leave blank if not registered)"
                    className="w-full px-3.5 py-2 uppercase bg-white dark:bg-slate-700 border rounded-xl font-mono font-bold"
                  />
                </div>

                <div className="flex items-center space-x-3 pt-6">
                  <input
                    type="checkbox"
                    id="show_gst"
                    checked={settings.show_gst_on_bill || false}
                    onChange={(e) => setSettings({ ...settings, show_gst_on_bill: e.target.checked })}
                    className="w-4 h-4 text-pink-600 rounded border-slate-300 focus:ring-pink-500"
                  />
                  <label htmlFor="show_gst" className="font-bold text-slate-700 dark:text-slate-300 cursor-pointer">
                    Show GST Number & Tax Breakup on Printed Thermal Bills
                  </label>
                </div>
              </div>
            </div>

            {/* POS Billing Audio & Beep Sound Feedback Toggle */}
            <div className="p-4 bg-slate-50 dark:bg-slate-800/50 rounded-2xl border border-slate-200 dark:border-slate-700 flex items-center justify-between">
              <div>
                <h3 className="font-bold text-xs text-slate-800 dark:text-white uppercase tracking-wider flex items-center gap-1.5">
                  {settings.sound_enabled !== false ? (
                    <Volume2 className="w-4 h-4 text-pink-500" />
                  ) : (
                    <VolumeX className="w-4 h-4 text-slate-400" />
                  )}
                  POS Billing Sound & Audio Feedback
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  Plays audio beep chime when barcode is scanned or products are added to the billing cart.
                </p>
              </div>
              <label className="relative inline-flex items-center cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.sound_enabled !== false}
                  onChange={(e) => {
                    const val = e.target.checked;
                    setSettings({ ...settings, sound_enabled: val });
                    localStorage.setItem('dolly_sound_enabled', String(val));
                  }}
                  className="sr-only peer"
                />
                <div className="w-11 h-6 bg-slate-300 peer-focus:outline-hidden rounded-full peer dark:bg-slate-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-pink-600"></div>
              </label>
            </div>

            {/* Receipt Footers & Branding Configuration */}
            <div className="p-4 bg-slate-50 dark:bg-slate-800/50 rounded-2xl border border-slate-200 dark:border-slate-700 space-y-4">
              <h3 className="font-bold text-xs text-slate-800 dark:text-white uppercase tracking-wider">
                Receipt Footers & Branding Customization
              </h3>

              {/* Footer 1: Customer Greeting / Policy Line */}
              <div className="p-3 bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 space-y-3">
                <div className="flex items-center justify-between">
                  <label className="block font-bold text-slate-700 dark:text-slate-300 text-xs">
                    Footer 1: Customer Greeting / Policy Line
                  </label>
                  <label className="flex items-center space-x-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={settings.is_footer_bold || false}
                      onChange={(e) => setSettings({ ...settings, is_footer_bold: e.target.checked })}
                      className="w-3.5 h-3.5 text-pink-600 rounded border-slate-300 focus:ring-pink-500"
                    />
                    <span className="text-[11px] font-bold text-pink-600 dark:text-pink-400">Bold Text</span>
                  </label>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                  <div className="md:col-span-2">
                    <textarea
                      rows={2}
                      value={settings.bill_footer || ''}
                      onChange={(e) => setSettings({ ...settings, bill_footer: e.target.value })}
                      placeholder="e.g. Thank you for shopping with us!<br><b>Visit again!</b>"
                      className={`w-full px-3.5 py-2 bg-slate-50 dark:bg-slate-900 border rounded-xl ${settings.is_footer_bold ? 'font-black' : 'font-semibold'}`}
                    />
                  </div>

                  <div>
                    <select
                      value={settings.footer_font_size || '10px'}
                      onChange={(e) => setSettings({ ...settings, footer_font_size: e.target.value })}
                      className="w-full px-3.5 py-2 bg-slate-50 dark:bg-slate-900 border rounded-xl font-bold"
                    >
                      <option value="8px">8px — Ultra Compact</option>
                      <option value="9px">9px — Compact (Single Line Fit)</option>
                      <option value="10px">10px — Standard Default</option>
                      <option value="11px">11px — Medium</option>
                      <option value="12px">12px — Large</option>
                    </select>
                  </div>
                </div>
              </div>

              {/* Footer 2: Owner Signature & Established Line (LOCKED / NON-EDITABLE IN UI) */}
              <div className="p-3 bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center space-x-2">
                    <label className="block font-bold text-slate-700 dark:text-slate-300 text-xs">
                      Footer 2: Owner Signature & Established Line
                    </label>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-800">
                      <Lock className="w-2.5 h-2.5" />
                      Locked Signature
                    </span>
                  </div>
                  <label className="flex items-center space-x-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={settings.is_power_footer_bold || false}
                      onChange={(e) => setSettings({ ...settings, is_power_footer_bold: e.target.checked })}
                      className="w-3.5 h-3.5 text-pink-600 rounded border-slate-300 focus:ring-pink-500"
                    />
                    <span className="text-[11px] font-bold text-pink-600 dark:text-pink-400">Bold Text</span>
                  </label>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                  <div className="md:col-span-2">
                    <div
                      title="This signature line is locked against UI changes. To modify, edit OWNER_SIGNATURE_FOOTER in frontend/src/config/branding.ts"
                      className={`w-full px-3.5 py-2 bg-slate-100 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-700 dark:text-slate-300 text-xs flex items-center justify-between select-all cursor-not-allowed ${settings.is_power_footer_bold ? 'font-black' : 'font-semibold'}`}
                    >
                      <span className="truncate">{OWNER_SIGNATURE_FOOTER}</span>
                      <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0 ml-2" />
                    </div>
                    <span className="text-[10px] text-slate-400 font-mono mt-1 block">
                      🔒 Non-editable in UI (Personal Signature). Code location: <code className="text-pink-500 font-bold">frontend/src/config/branding.ts</code>
                    </span>
                  </div>

                  <div>
                    <select
                      value={settings.power_footer_font_size || '9px'}
                      onChange={(e) => setSettings({ ...settings, power_footer_font_size: e.target.value })}
                      className="w-full px-3.5 py-2 bg-slate-50 dark:bg-slate-900 border rounded-xl font-bold"
                    >
                      <option value="8px">8px — Ultra Compact</option>
                      <option value="9px">9px — Compact (Default)</option>
                      <option value="10px">10px — Standard</option>
                      <option value="11px">11px — Medium</option>
                      <option value="12px">12px — Large</option>
                    </select>
                  </div>
                </div>
              </div>
            </div>

            {/* Social Media Branding Box (Point 3: Extended handles) */}
            <div className="p-4 bg-slate-50 dark:bg-slate-800/50 rounded-2xl border border-slate-200 dark:border-slate-700 space-y-4">
              <div>
                <h3 className="font-bold text-xs text-slate-800 dark:text-white uppercase tracking-wider">
                  Social Media & Online Presence (Printed on Bill Footer)
                </h3>
                <p className="text-[11px] text-slate-500">
                  Configure Instagram, Facebook, Threads, Website, and up to 5 custom handles printed in the bill's "Follow Us" section.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-4 text-xs">
                {/* 1. Instagram */}
                <div className="p-3 bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 space-y-2">
                  <label className="block font-bold text-slate-700 dark:text-slate-300">
                    Instagram Handle
                  </label>
                  <input
                    type="text"
                    value={settings.instagram_handle || ''}
                    onChange={(e) => setSettings({ ...settings, instagram_handle: e.target.value })}
                    placeholder="e.g. @dollytoys_dhule"
                    className="w-full px-3 py-1.5 bg-slate-50 dark:bg-slate-700 border rounded-lg font-medium"
                  />
                  <div className="flex items-center space-x-2">
                    <input
                      type="checkbox"
                      id="show_insta"
                      checked={settings.show_instagram_on_bill || false}
                      onChange={(e) => setSettings({ ...settings, show_instagram_on_bill: e.target.checked })}
                      className="w-4 h-4 text-pink-600 rounded"
                    />
                    <label htmlFor="show_insta" className="text-[11px] font-bold text-slate-600 dark:text-slate-300 cursor-pointer">
                      Show Instagram on bill
                    </label>
                  </div>
                </div>

                {/* 2. Facebook */}
                <div className="p-3 bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 space-y-2">
                  <label className="block font-bold text-slate-700 dark:text-slate-300">
                    Facebook Page / Username
                  </label>
                  <input
                    type="text"
                    value={settings.facebook_handle || ''}
                    onChange={(e) => setSettings({ ...settings, facebook_handle: e.target.value })}
                    placeholder="e.g. dollytoysdhule"
                    className="w-full px-3 py-1.5 bg-slate-50 dark:bg-slate-700 border rounded-lg font-medium"
                  />
                  <div className="flex items-center space-x-2">
                    <input
                      type="checkbox"
                      id="show_fb"
                      checked={settings.show_facebook_on_bill || false}
                      onChange={(e) => setSettings({ ...settings, show_facebook_on_bill: e.target.checked })}
                      className="w-4 h-4 text-pink-600 rounded"
                    />
                    <label htmlFor="show_fb" className="text-[11px] font-bold text-slate-600 dark:text-slate-300 cursor-pointer">
                      Show Facebook on bill
                    </label>
                  </div>
                </div>

                {/* 3. Threads */}
                <div className="p-3 bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 space-y-2">
                  <label className="block font-bold text-slate-700 dark:text-slate-300">
                    Threads Handle
                  </label>
                  <input
                    type="text"
                    value={settings.threads_handle || ''}
                    onChange={(e) => setSettings({ ...settings, threads_handle: e.target.value })}
                    placeholder="e.g. @dollytoys_dhule"
                    className="w-full px-3 py-1.5 bg-slate-50 dark:bg-slate-700 border rounded-lg font-medium"
                  />
                  <div className="flex items-center space-x-2">
                    <input
                      type="checkbox"
                      id="show_threads"
                      checked={settings.show_threads_on_bill || false}
                      onChange={(e) => setSettings({ ...settings, show_threads_on_bill: e.target.checked })}
                      className="w-4 h-4 text-pink-600 rounded"
                    />
                    <label htmlFor="show_threads" className="text-[11px] font-bold text-slate-600 dark:text-slate-300 cursor-pointer">
                      Show Threads on bill
                    </label>
                  </div>
                </div>

                {/* 4. Website */}
                <div className="p-3 bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 space-y-2">
                  <label className="block font-bold text-slate-700 dark:text-slate-300">
                    Website URL
                  </label>
                  <input
                    type="text"
                    value={settings.website_url || ''}
                    onChange={(e) => setSettings({ ...settings, website_url: e.target.value })}
                    placeholder="e.g. www.dollytoys.com"
                    className="w-full px-3 py-1.5 bg-slate-50 dark:bg-slate-700 border rounded-lg font-medium"
                  />
                  <div className="flex items-center space-x-2">
                    <input
                      type="checkbox"
                      id="show_web"
                      checked={settings.show_website_on_bill || false}
                      onChange={(e) => setSettings({ ...settings, show_website_on_bill: e.target.checked })}
                      className="w-4 h-4 text-pink-600 rounded"
                    />
                    <label htmlFor="show_web" className="text-[11px] font-bold text-slate-600 dark:text-slate-300 cursor-pointer">
                      Show Website on bill
                    </label>
                  </div>
                </div>
              </div>

              {/* Custom Handles 1 to 5 */}
              <div className="border-t pt-3 space-y-3">
                <span className="font-bold text-[11px] text-slate-700 dark:text-slate-300 uppercase tracking-wider block">
                  Custom Handles & Channels (Up to 5)
                </span>
                
                <div className="grid grid-cols-2 gap-3 text-xs">
                  {/* Custom 1 */}
                  <div className="p-3 bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 space-y-2">
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[10px] font-bold text-slate-500 mb-0.5">Label 1</label>
                        <input
                          type="text"
                          value={settings.custom_social_label || ''}
                          onChange={(e) => setSettings({ ...settings, custom_social_label: e.target.value })}
                          placeholder="e.g. YouTube / WhatsApp"
                          className="w-full px-2.5 py-1 bg-slate-50 dark:bg-slate-700 border rounded-lg font-medium text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-500 mb-0.5">Handle / Link 1</label>
                        <input
                          type="text"
                          value={settings.custom_social_handle || ''}
                          onChange={(e) => setSettings({ ...settings, custom_social_handle: e.target.value })}
                          placeholder="e.g. @dollytoysvlog"
                          className="w-full px-2.5 py-1 bg-slate-50 dark:bg-slate-700 border rounded-lg font-medium text-xs"
                        />
                      </div>
                    </div>
                    <div className="flex items-center space-x-2">
                      <input
                        type="checkbox"
                        id="show_custom1"
                        checked={settings.show_custom_social_on_bill || false}
                        onChange={(e) => setSettings({ ...settings, show_custom_social_on_bill: e.target.checked })}
                        className="w-4 h-4 text-pink-600 rounded"
                      />
                      <label htmlFor="show_custom1" className="text-[11px] font-bold text-slate-600 dark:text-slate-300 cursor-pointer">
                        Show Custom 1 on bill
                      </label>
                    </div>
                  </div>

                  {/* Custom 2 */}
                  <div className="p-3 bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 space-y-2">
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[10px] font-bold text-slate-500 mb-0.5">Label 2</label>
                        <input
                          type="text"
                          value={settings.custom_social_label2 || ''}
                          onChange={(e) => setSettings({ ...settings, custom_social_label2: e.target.value })}
                          placeholder="e.g. Pinterest / Catalog"
                          className="w-full px-2.5 py-1 bg-slate-50 dark:bg-slate-700 border rounded-lg font-medium text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-500 mb-0.5">Handle / Link 2</label>
                        <input
                          type="text"
                          value={settings.custom_social_handle2 || ''}
                          onChange={(e) => setSettings({ ...settings, custom_social_handle2: e.target.value })}
                          placeholder="e.g. wa.me/c/..."
                          className="w-full px-2.5 py-1 bg-slate-50 dark:bg-slate-700 border rounded-lg font-medium text-xs"
                        />
                      </div>
                    </div>
                    <div className="flex items-center space-x-2">
                      <input
                        type="checkbox"
                        id="show_custom2"
                        checked={settings.show_custom_social_on_bill2 || false}
                        onChange={(e) => setSettings({ ...settings, show_custom_social_on_bill2: e.target.checked })}
                        className="w-4 h-4 text-pink-600 rounded"
                      />
                      <label htmlFor="show_custom2" className="text-[11px] font-bold text-slate-600 dark:text-slate-300 cursor-pointer">
                        Show Custom 2 on bill
                      </label>
                    </div>
                  </div>

                  {/* Custom 3 */}
                  <div className="p-3 bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 space-y-2">
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[10px] font-bold text-slate-500 mb-0.5">Label 3</label>
                        <input
                          type="text"
                          value={settings.custom_social_label3 || ''}
                          onChange={(e) => setSettings({ ...settings, custom_social_label3: e.target.value })}
                          placeholder="e.g. Telegram / Channel"
                          className="w-full px-2.5 py-1 bg-slate-50 dark:bg-slate-700 border rounded-lg font-medium text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-500 mb-0.5">Handle / Link 3</label>
                        <input
                          type="text"
                          value={settings.custom_social_handle3 || ''}
                          onChange={(e) => setSettings({ ...settings, custom_social_handle3: e.target.value })}
                          placeholder="e.g. t.me/dollytoys"
                          className="w-full px-2.5 py-1 bg-slate-50 dark:bg-slate-700 border rounded-lg font-medium text-xs"
                        />
                      </div>
                    </div>
                    <div className="flex items-center space-x-2">
                      <input
                        type="checkbox"
                        id="show_custom3"
                        checked={settings.show_custom_social_on_bill3 || false}
                        onChange={(e) => setSettings({ ...settings, show_custom_social_on_bill3: e.target.checked })}
                        className="w-4 h-4 text-pink-600 rounded"
                      />
                      <label htmlFor="show_custom3" className="text-[11px] font-bold text-slate-600 dark:text-slate-300 cursor-pointer">
                        Show Custom 3 on bill
                      </label>
                    </div>
                  </div>

                  {/* Custom 4 */}
                  <div className="p-3 bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 space-y-2">
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[10px] font-bold text-slate-500 mb-0.5">Label 4</label>
                        <input
                          type="text"
                          value={settings.custom_social_label4 || ''}
                          onChange={(e) => setSettings({ ...settings, custom_social_label4: e.target.value })}
                          placeholder="e.g. Google Review"
                          className="w-full px-2.5 py-1 bg-slate-50 dark:bg-slate-700 border rounded-lg font-medium text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-500 mb-0.5">Handle / Link 4</label>
                        <input
                          type="text"
                          value={settings.custom_social_handle4 || ''}
                          onChange={(e) => setSettings({ ...settings, custom_social_handle4: e.target.value })}
                          placeholder="e.g. g.page/r/..."
                          className="w-full px-2.5 py-1 bg-slate-50 dark:bg-slate-700 border rounded-lg font-medium text-xs"
                        />
                      </div>
                    </div>
                    <div className="flex items-center space-x-2">
                      <input
                        type="checkbox"
                        id="show_custom4"
                        checked={settings.show_custom_social_on_bill4 || false}
                        onChange={(e) => setSettings({ ...settings, show_custom_social_on_bill4: e.target.checked })}
                        className="w-4 h-4 text-pink-600 rounded"
                      />
                      <label htmlFor="show_custom4" className="text-[11px] font-bold text-slate-600 dark:text-slate-300 cursor-pointer">
                        Show Custom 4 on bill
                      </label>
                    </div>
                  </div>

                  {/* Custom 5 */}
                  <div className="p-3 bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 space-y-2">
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[10px] font-bold text-slate-500 mb-0.5">Label 5</label>
                        <input
                          type="text"
                          value={settings.custom_social_label5 || ''}
                          onChange={(e) => setSettings({ ...settings, custom_social_label5: e.target.value })}
                          placeholder="e.g. Support Helpline"
                          className="w-full px-2.5 py-1 bg-slate-50 dark:bg-slate-700 border rounded-lg font-medium text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-500 mb-0.5">Handle / Link 5</label>
                        <input
                          type="text"
                          value={settings.custom_social_handle5 || ''}
                          onChange={(e) => setSettings({ ...settings, custom_social_handle5: e.target.value })}
                          placeholder="e.g. support@dollytoys.com"
                          className="w-full px-2.5 py-1 bg-slate-50 dark:bg-slate-700 border rounded-lg font-medium text-xs"
                        />
                      </div>
                    </div>
                    <div className="flex items-center space-x-2">
                      <input
                        type="checkbox"
                        id="show_custom5"
                        checked={settings.show_custom_social_on_bill5 || false}
                        onChange={(e) => setSettings({ ...settings, show_custom_social_on_bill5: e.target.checked })}
                        className="w-4 h-4 text-pink-600 rounded"
                      />
                      <label htmlFor="show_custom5" className="text-[11px] font-bold text-slate-600 dark:text-slate-300 cursor-pointer">
                        Show Custom 5 on bill
                      </label>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Terms and Conditions Box */}
            <div className="p-4 bg-slate-50 dark:bg-slate-800/50 rounded-2xl border border-slate-200 dark:border-slate-700 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-bold text-xs text-slate-800 dark:text-white uppercase tracking-wider">
                  Store Terms & Conditions (Printed on Bill)
                </h3>
                <div className="flex items-center space-x-2">
                  <input
                    type="checkbox"
                    id="show_terms"
                    checked={settings.show_terms_on_bill ?? true}
                    onChange={(e) => setSettings({ ...settings, show_terms_on_bill: e.target.checked })}
                    className="w-4 h-4 text-pink-600 rounded border-slate-300 focus:ring-pink-500"
                  />
                  <label htmlFor="show_terms" className="text-[11px] font-bold text-slate-700 dark:text-slate-300 cursor-pointer">
                    Print Terms on Thermal Bill
                  </label>
                </div>
              </div>
              <textarea
                value={settings.terms_and_conditions || ''}
                onChange={(e) => setSettings({ ...settings, terms_and_conditions: e.target.value })}
                rows={3}
                placeholder="e.g. 1. Exchange possible within 7 days with original tag and bill intact.&#10;2. No cash refund."
                className="w-full px-3.5 py-2 bg-white dark:bg-slate-700 border rounded-xl text-xs leading-relaxed"
              />
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="submit"
                disabled={isSaving}
                className="px-8 py-3 rounded-xl bg-pink-600 hover:bg-pink-500 text-white font-bold text-xs shadow-lg shadow-pink-600/30 transition-all active:scale-95"
              >
                {isSaving ? 'Saving...' : 'Save Store Profile & Settings'}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* TAB 2: SURCHARGES & MDR RULES (5 TEMPLATES) */}
      {activeTab === 'CHARGES' && (
        <form onSubmit={handleSaveSettings} className="space-y-4 animate-in fade-in duration-200">
          {/* Header Banner */}
          <div className="bg-gradient-to-r from-amber-500 via-orange-500 to-rose-500 p-5 rounded-2xl text-white shadow-md flex items-center justify-between">
            <div className="space-y-1">
              <div className="flex items-center space-x-2">
                <span className="px-2.5 py-0.5 rounded-full bg-white/20 backdrop-blur-md text-[11px] font-black tracking-wider uppercase">
                  5 Dynamic Rule Templates
                </span>
                <span className="text-xs font-semibold text-amber-100">
                  • Instant Auto-Calculated at POS Billing
                </span>
              </div>
              <h2 className="text-xl font-black tracking-tight">
                Store Extra Charges & Surcharges
              </h2>
              <p className="text-xs text-amber-100 max-w-2xl leading-relaxed">
                Configure up to 5 flexible charge rules (e.g. MDR 0.04% on bills &gt; ₹2,000, flat convenience fee, packaging charges, or custom service surcharge). Each template can be independently toggled ON/OFF with customized conditions, formulas, and payment mode filters.
              </p>
            </div>

            <button
              type="submit"
              disabled={isSaving}
              className="px-6 py-3 rounded-xl bg-white text-slate-900 font-black text-xs hover:bg-amber-50 shadow-lg transition-all active:scale-95 shrink-0 flex items-center space-x-2"
            >
              <Save className="w-4 h-4 text-amber-600" />
              <span>{isSaving ? 'Saving Rules...' : 'Save All 5 Templates'}</span>
            </button>
          </div>

          {/* Interactive Live Simulator */}
          <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div className="flex items-center space-x-2">
                <div className="w-8 h-8 rounded-xl bg-amber-100 dark:bg-amber-950/60 flex items-center justify-center text-amber-600">
                  <Calculator className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-bold text-xs text-slate-800 dark:text-white uppercase tracking-wider">
                    Interactive Live Rule Simulator
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    Live calculation test simulator — test any bill amount &amp; payment mode instantly in real-time.
                  </p>
                </div>
              </div>

              {/* Status counter */}
              {(() => {
                const activeCount = [1, 2, 3, 4, 5].filter(i => Boolean((settings as any)[`extra_charge_enabled_${i}`])).length;
                return (
                  <div className="flex items-center space-x-1.5 px-3 py-1 bg-slate-100 dark:bg-slate-800 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-300">
                    <span className={`w-2 h-2 rounded-full ${activeCount > 0 ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'}`}></span>
                    <span>{activeCount} of 5 Templates Active</span>
                  </div>
                );
              })()}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {/* Simulator Input: Bill Amount */}
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                  Test Bill Amount (₹)
                </label>
                <div className="relative">
                  <span className="absolute left-3 top-2.5 text-slate-400 font-bold text-xs">₹</span>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={simAmount || ''}
                    onChange={(e) => setSimAmount(parseFloat(e.target.value) || 0)}
                    className="w-full pl-7 pr-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono font-bold text-slate-800 dark:text-white focus:outline-none focus:border-amber-500"
                    placeholder="2500"
                  />
                </div>
                <div className="flex items-center gap-1.5 pt-1">
                  {[500, 1000, 2000, 2500, 5000].map(amt => (
                    <button
                      key={amt}
                      type="button"
                      onClick={() => setSimAmount(amt)}
                      className={`px-2 py-0.5 rounded-lg text-[10px] font-bold transition-all ${
                        simAmount === amt
                          ? 'bg-amber-500 text-white shadow-xs'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200'
                      }`}
                    >
                      ₹{amt}
                    </button>
                  ))}
                </div>
              </div>

              {/* Simulator Input: Payment Mode */}
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                  Test Payment Mode
                </label>
                <div className="grid grid-cols-3 gap-1.5">
                  {[
                    { id: 'ONLINE', label: 'Online (UPI/Card)' },
                    { id: 'UPI', label: 'UPI' },
                    { id: 'CARD', label: 'Card' },
                    { id: 'CASH', label: 'Cash' },
                    { id: 'CREDIT_KHATA', label: 'Khata Due' },
                    { id: 'ALL', label: 'Any Mode' }
                  ].map(m => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setSimMode(m.id)}
                      className={`px-2 py-1.5 rounded-lg text-[11px] font-bold transition-all ${
                        simMode === m.id
                          ? 'bg-amber-600 text-white shadow-xs'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Simulator Output: Live Summary Card */}
              {(() => {
                const simResult = computeExtraCharges(simAmount, 0, simMode, settings);
                const finalSimTotal = Math.round((simAmount + simResult.totalCharges) * 100) / 100;
                return (
                  <div className="p-3.5 bg-gradient-to-br from-slate-900 to-slate-800 text-white rounded-2xl border border-slate-700 space-y-2 flex flex-col justify-between shadow-xs">
                    <div className="space-y-1">
                      <div className="flex justify-between text-[11px] text-slate-400">
                        <span>Test Cart Subtotal:</span>
                        <span className="font-mono font-bold text-slate-200">₹{simAmount.toFixed(2)}</span>
                      </div>
                      
                      {simResult.appliedCharges.length === 0 ? (
                        <div className="text-[11px] text-amber-300/80 italic py-1">
                          No charges triggered for ₹{simAmount} via {simMode}.
                        </div>
                      ) : (
                        <div className="space-y-1 pt-1 border-t border-slate-700/60">
                          {simResult.appliedCharges.map((ac, idx) => (
                            <div key={idx} className="flex justify-between items-center text-[11px]">
                              <span className="text-amber-300 font-semibold truncate max-w-[150px]">
                                + {ac.name} ({ac.formattedRate}):
                              </span>
                              <span className="font-mono font-bold text-amber-400">
                                +₹{ac.chargeAmount.toFixed(2)}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="pt-2 border-t border-slate-700 flex justify-between items-baseline">
                      <span className="text-xs font-bold text-slate-300 uppercase">Simulated Grand Total:</span>
                      <span className="text-base font-black font-mono text-emerald-400">
                        ₹{finalSimTotal.toFixed(2)}
                      </span>
                    </div>
                  </div>
                );
              })()}
            </div>

            {/* Diagnostic Breakdown of All 5 Rules */}
            <div className="p-3 bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-200 dark:border-slate-700/70 space-y-2">
              <div className="text-[11px] font-bold text-slate-600 dark:text-slate-300 flex items-center justify-between">
                <span>Real-Time Evaluation Status of all 5 Rules:</span>
                <span className="text-[10px] text-slate-400 font-mono">Evaluated against ₹{simAmount} via {simMode}</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
                {evaluateRuleDiagnostics(simAmount, 0, simMode, settings).map((diag) => (
                  <div
                    key={diag.templateIndex}
                    className={`p-2.5 rounded-xl border text-xs flex flex-col justify-between space-y-1.5 transition-all ${
                      diag.isTriggered
                        ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-700/60 text-emerald-900 dark:text-emerald-200'
                        : diag.isEnabled
                        ? 'bg-amber-50/70 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800/50 text-amber-900 dark:text-amber-200'
                        : 'bg-white dark:bg-slate-800/80 border-slate-200 dark:border-slate-700 text-slate-400 opacity-70'
                    }`}
                  >
                    <div className="flex items-center justify-between font-bold">
                      <span className="truncate pr-1 font-bold text-[11px]">#{diag.templateIndex} {diag.name}</span>
                      {diag.isTriggered ? (
                        <span className="px-1.5 py-0.2 rounded-md bg-emerald-600 text-white font-black text-[9px]">APPLIED</span>
                      ) : diag.isEnabled ? (
                        <span className="px-1.5 py-0.2 rounded-md bg-amber-500 text-white font-black text-[9px]">NOT MET</span>
                      ) : (
                        <span className="px-1.5 py-0.2 rounded-md bg-slate-400 text-white font-bold text-[9px]">OFF</span>
                      )}
                    </div>
                    
                    <div className="text-[10px] leading-tight">
                      {diag.isTriggered ? (
                        <span className="font-mono font-bold text-emerald-700 dark:text-emerald-300">
                          +₹{diag.calculatedCharge.toFixed(2)} ({diag.type === 'PERCENT' ? `${diag.value}%` : `₹${diag.value}`})
                        </span>
                      ) : (
                        <span className="italic">{diag.reason}</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* 5 Configurable Template Cards */}
          <div className="space-y-4">
            {[1, 2, 3, 4, 5].map((num) => {
              const isEnabled = Boolean((settings as any)[`extra_charge_enabled_${num}`]);
              const name = (settings as any)[`extra_charge_name_${num}`] || '';
              const condition = (settings as any)[`extra_charge_condition_${num}`] || 'ALWAYS';
              const threshold = (settings as any)[`extra_charge_threshold_${num}`] ?? 0;
              const type = (settings as any)[`extra_charge_type_${num}`] || 'PERCENT';
              const value = (settings as any)[`extra_charge_value_${num}`] ?? 0;
              const paymentMode = (settings as any)[`extra_charge_payment_mode_${num}`] || 'ALL';

              const ruleDesc = getReadableRuleSummary(condition, Number(threshold) || 0, type as any, Number(value) || 0, paymentMode);

              return (
                <div
                  key={num}
                  className={`bg-white dark:bg-slate-900 rounded-2xl border transition-all duration-200 overflow-hidden shadow-xs ${
                    isEnabled
                      ? 'border-amber-400/80 dark:border-amber-500/50 ring-2 ring-amber-500/10'
                      : 'border-slate-200 dark:border-slate-800 opacity-90'
                  }`}
                >
                  {/* Card Header */}
                  <div className={`p-4 border-b flex items-center justify-between transition-colors ${
                    isEnabled
                      ? 'bg-amber-50/50 dark:bg-amber-950/20 border-amber-200 dark:border-amber-900/40'
                      : 'bg-slate-50/70 dark:bg-slate-800/40 border-slate-100 dark:border-slate-800'
                  }`}>
                    <div className="flex items-center space-x-3 flex-1 min-w-0 pr-4">
                      <div className={`w-8 h-8 rounded-xl flex items-center justify-center font-black text-xs shrink-0 ${
                        isEnabled
                          ? 'bg-amber-500 text-white shadow-sm shadow-amber-500/30'
                          : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                      }`}>
                        #{num}
                      </div>

                      <div className="flex-1 min-w-0">
                        <div className="flex items-center space-x-2">
                          <input
                            type="text"
                            value={name}
                            onChange={(e) => setSettings({ ...settings, [`extra_charge_name_${num}`]: e.target.value })}
                            placeholder={`Template ${num} Name (e.g. Online / MDR Charges)`}
                            className={`w-full max-w-sm px-2.5 py-1 bg-white dark:bg-slate-800 border rounded-lg font-bold text-xs text-slate-800 dark:text-white focus:outline-none focus:border-amber-500 ${
                              isEnabled ? 'border-amber-300 dark:border-amber-700' : 'border-slate-200 dark:border-slate-700'
                            }`}
                          />
                          {num === 1 && (
                            <span className="hidden sm:inline-flex px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-900/60 text-amber-800 dark:text-amber-300 text-[10px] font-black uppercase tracking-wider shrink-0">
                              Govt / MDR Preset
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Toggle Switch */}
                    <div className="flex items-center space-x-2.5 shrink-0">
                      <span className={`text-xs font-black uppercase tracking-wider ${
                        isEnabled ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'
                      }`}>
                        {isEnabled ? 'ACTIVE (ON)' : 'DISABLED (OFF)'}
                      </span>
                      <button
                        type="button"
                        onClick={() => setSettings({ ...settings, [`extra_charge_enabled_${num}`]: !isEnabled })}
                        className={`w-12 h-6 flex items-center rounded-full p-1 transition-colors duration-200 focus:outline-none ${
                          isEnabled ? 'bg-emerald-500 justify-end' : 'bg-slate-300 dark:bg-slate-700 justify-start'
                        }`}
                      >
                        <div className="w-4 h-4 rounded-full bg-white shadow-md transform transition-transform duration-200" />
                      </button>
                    </div>
                  </div>

                  {/* Card Configuration Form */}
                  <div className="p-4 space-y-3.5">
                    <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
                      {/* 1. Condition Operator */}
                      <div className="space-y-1">
                        <label className="block font-bold text-slate-700 dark:text-slate-300">
                          1. Trigger Condition
                        </label>
                        <select
                          value={condition}
                          onChange={(e) => setSettings({ ...settings, [`extra_charge_condition_${num}`]: e.target.value })}
                          className="w-full px-2.5 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-semibold text-xs text-slate-800 dark:text-white focus:outline-none focus:border-amber-500"
                        >
                          <option value="ALWAYS">Always Apply (Any Bill)</option>
                          <option value="GREATER_THAN">Bill Amount &gt; ₹ (More than Amount)</option>
                          <option value="GREATER_EQUAL">Bill Amount ≥ ₹ (Greater or Equal)</option>
                          <option value="LESS_THAN">Bill Amount &lt; ₹ (Less than Amount)</option>
                          <option value="LESS_EQUAL">Bill Amount ≤ ₹ (Less or Equal)</option>
                        </select>
                      </div>

                      {/* 2. Condition Threshold Amount */}
                      <div className="space-y-1">
                        <label className="block font-bold text-slate-700 dark:text-slate-300">
                          2. Threshold Limit (₹)
                        </label>
                        <div className="relative">
                          <span className="absolute left-3 top-2 text-slate-400 font-bold">₹</span>
                          <input
                            type="number"
                            min="0"
                            step="any"
                            disabled={condition === 'ALWAYS'}
                            value={condition === 'ALWAYS' ? '' : threshold}
                            onChange={(e) => setSettings({ ...settings, [`extra_charge_threshold_${num}`]: e.target.value })}
                            placeholder={condition === 'ALWAYS' ? 'N/A (Always)' : '2000'}
                            className={`w-full pl-7 pr-3 py-1.5 bg-slate-50 dark:bg-slate-800 border rounded-xl font-mono font-bold text-xs text-slate-800 dark:text-white focus:outline-none focus:border-amber-500 ${
                              condition === 'ALWAYS' ? 'opacity-50 cursor-not-allowed border-slate-200 dark:border-slate-800' : 'border-slate-200 dark:border-slate-700'
                            }`}
                          />
                        </div>
                      </div>

                      {/* 3. Formula Type & Value */}
                      <div className="space-y-1">
                        <label className="block font-bold text-slate-700 dark:text-slate-300">
                          3. Charge Type &amp; Value
                        </label>
                        <div className="flex space-x-1.5">
                          <div className="flex bg-slate-100 dark:bg-slate-800 p-0.5 rounded-xl shrink-0">
                            <button
                              type="button"
                              onClick={() => setSettings({ ...settings, [`extra_charge_type_${num}`]: 'PERCENT' })}
                              className={`px-2 py-1 rounded-lg text-[11px] font-black transition-all ${
                                type === 'PERCENT' ? 'bg-amber-600 text-white shadow-xs' : 'text-slate-500 hover:text-slate-800'
                              }`}
                              title="Percentage of bill (e.g. 0.04% for MDR)"
                            >
                              %
                            </button>
                            <button
                              type="button"
                              onClick={() => setSettings({ ...settings, [`extra_charge_type_${num}`]: 'FLAT' })}
                              className={`px-2 py-1 rounded-lg text-[11px] font-black transition-all ${
                                type === 'FLAT' ? 'bg-amber-600 text-white shadow-xs' : 'text-slate-500 hover:text-slate-800'
                              }`}
                              title="Fixed direct rupee amount (e.g. ₹10)"
                            >
                              ₹
                            </button>
                          </div>

                          <div className="relative flex-1">
                            <input
                              type="number"
                              min="0"
                              step="any"
                              value={value}
                              onChange={(e) => setSettings({ ...settings, [`extra_charge_value_${num}`]: e.target.value })}
                              placeholder={type === 'PERCENT' ? '0.04' : '10'}
                              className="w-full px-2.5 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-mono font-bold text-xs text-amber-600 dark:text-amber-400 focus:outline-none focus:border-amber-500"
                            />
                            <span className="absolute right-2.5 top-2 text-[10px] font-bold text-slate-400 uppercase">
                              {type === 'PERCENT' ? '%' : '₹'}
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* 4. Payment Mode Restriction */}
                      <div className="space-y-1">
                        <label className="block font-bold text-slate-700 dark:text-slate-300">
                          4. Applicable Payment Mode
                        </label>
                        <select
                          value={paymentMode}
                          onChange={(e) => setSettings({ ...settings, [`extra_charge_payment_mode_${num}`]: e.target.value })}
                          className="w-full px-2.5 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-semibold text-xs text-slate-800 dark:text-white focus:outline-none focus:border-amber-500"
                        >
                          <option value="ALL">All Modes (Cash, UPI, Card, Khata)</option>
                          <option value="ONLINE">Online Only (UPI &amp; Card)</option>
                          <option value="UPI">UPI Only</option>
                          <option value="CARD">Card Only</option>
                          <option value="CASH">Cash Only</option>
                          <option value="CREDIT_KHATA">Credit / Khata Only</option>
                        </select>
                      </div>
                    </div>

                    {/* Rule Live Summary Banner */}
                    <div className="p-2.5 bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-200/80 dark:border-slate-700/60 flex items-center justify-between text-xs">
                      <div className="flex items-center space-x-2">
                        <Zap className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                        <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                          {ruleDesc}
                        </span>
                      </div>

                      <div className="text-[10px] font-mono text-slate-400 shrink-0">
                        {type === 'PERCENT' ? `Formula: Bill × ${value}%` : `Formula: Flat ₹${value}`}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Bottom Save Bar */}
          <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs flex items-center justify-between">
            <div className="text-xs text-slate-500 flex items-center space-x-2">
              <Check className="w-4 h-4 text-emerald-500" />
              <span>Rules will be automatically calculated on POS billing &amp; thermal receipts when enabled.</span>
            </div>

            <button
              type="submit"
              disabled={isSaving}
              className="px-8 py-3 rounded-xl bg-pink-600 hover:bg-pink-500 text-white font-bold text-xs shadow-lg shadow-pink-600/30 transition-all active:scale-95 flex items-center space-x-2"
            >
              <Save className="w-4 h-4" />
              <span>{isSaving ? 'Saving...' : 'Save Surcharge Configuration'}</span>
            </button>
          </div>
        </form>
      )}

      {/* TAB 2: STAFF & PASSWORDS (OWNER ONLY) */}
      {activeTab === 'STAFF' && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs space-y-4">
            <div className="flex items-center justify-between border-b pb-2">
              <div>
                <h2 className="font-bold text-sm text-slate-800 dark:text-white">
                  Staff Accounts & Counter Permissions
                </h2>
                <p className="text-xs text-slate-400">
                  Add staff members with restricted billing access and reset passwords in 1-click.
                </p>
              </div>
              <button
                onClick={() => setIsAddStaffOpen(true)}
                className="px-4 py-2 bg-pink-600 hover:bg-pink-500 text-white rounded-xl text-xs font-bold flex items-center space-x-1.5 shadow-sm"
              >
                <Plus className="w-4 h-4" />
                <span>Add Staff Account</span>
              </button>
            </div>

            <div className="overflow-hidden border border-slate-200 dark:border-slate-800 rounded-2xl">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/50 text-[11px] font-bold text-slate-400 uppercase">
                  <tr>
                    <th className="py-2.5 px-4">Username</th>
                    <th className="py-2.5 px-4">Full Name</th>
                    <th className="py-2.5 px-3 text-center">Role</th>
                    <th className="py-2.5 px-4 text-center">Password (Admin View)</th>
                    <th className="py-2.5 px-3 text-center">Status</th>
                    <th className="py-2.5 px-4 text-center">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {staffUsers.map((u) => {
                    const isRevealed = !!visiblePasswords[u.id];
                    return (
                      <tr key={u.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="py-3 px-4 font-mono font-bold">{u.username}</td>
                        <td className="py-3 px-4 font-semibold">{u.full_name}</td>
                        <td className="py-3 px-3 text-center">
                          <span className={`px-2 py-0.5 rounded-full font-bold text-[10px] ${
                            u.role === 'OWNER' 
                              ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300' 
                              : u.role === 'ADMIN'
                                ? 'bg-purple-100 text-purple-800 dark:bg-purple-950 dark:text-purple-300'
                                : u.role === 'CASHIER'
                                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                                  : 'bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300'
                          }`}>
                            {u.role === 'CASHIER' ? 'CASHIER (POS Only)' : u.role}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-center">
                          <div className="inline-flex items-center space-x-1.5 bg-slate-50 dark:bg-slate-800 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700">
                            <span className="font-mono font-bold text-[11px] select-all">
                              {isRevealed ? (u.plain_password || '••••••••') : '••••••••'}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleTogglePasswordVisibility(u.id)}
                              className="text-slate-400 hover:text-pink-600 transition-colors"
                              title={isRevealed ? "Hide Password" : "Show Plain Password"}
                            >
                              {isRevealed ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                            </button>
                          </div>
                        </td>
                        <td className="py-3 px-3 text-center">
                          <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            u.is_active ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'
                          }`}>
                            {u.is_active ? 'ACTIVE' : 'DISABLED'}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-center">
                          <div className="flex items-center justify-center space-x-1.5">
                            <button
                              onClick={() => handleOpenEditStaff(u)}
                              className="p-1.5 text-slate-500 hover:text-pink-600 hover:bg-pink-50 dark:hover:bg-slate-800 rounded-lg transition-colors"
                              title="Edit Staff Name & Role"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>

                            <button
                              onClick={() => setResetPwUserId(u.id)}
                              className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-700 dark:text-slate-200 font-bold text-[10px] flex items-center space-x-1"
                              title="Reset Staff Password"
                            >
                              <KeyRound className="w-3 h-3" />
                              <span>Reset</span>
                            </button>

                            {u.role !== 'OWNER' && u.is_active && (
                              <button
                                onClick={() => handleDeactivateStaff(u.id, u.full_name || u.username)}
                                className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/50"
                                title="Deactivate Account"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Add Staff Modal */}
          {isAddStaffOpen && (
            <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center z-50 p-4 select-none">
              <div className="bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-md p-6 space-y-4 text-xs animate-in fade-in zoom-in duration-150">
                <div className="flex items-center justify-between border-b pb-2">
                  <h3 className="font-bold text-sm text-slate-800 dark:text-white flex items-center gap-2">
                    <Users className="w-4 h-4 text-pink-500" />
                    Create Staff / Cashier Account
                  </h3>
                  <button onClick={() => setIsAddStaffOpen(false)} className="text-slate-400">✕</button>
                </div>

                <form onSubmit={handleCreateStaff} className="space-y-3">
                  <div>
                    <label className="block font-bold mb-1">Username (Login ID)</label>
                    <input
                      type="text"
                      value={newStaff.username}
                      onChange={(e) => setNewStaff({ ...newStaff, username: e.target.value })}
                      placeholder="e.g. kishore, counter1, cashier1"
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border rounded-xl font-bold"
                      required
                    />
                  </div>

                  <div>
                    <label className="block font-bold mb-1">Full Name</label>
                    <input
                      type="text"
                      value={newStaff.full_name}
                      onChange={(e) => setNewStaff({ ...newStaff, full_name: e.target.value })}
                      placeholder="e.g. Kishore Patil"
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border rounded-xl"
                      required
                    />
                  </div>

                  <div>
                    <label className="block font-bold mb-1">Account Role & Access Level</label>
                    <select
                      value={newStaff.role}
                      onChange={(e) => setNewStaff({ ...newStaff, role: e.target.value })}
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border rounded-xl font-bold"
                    >
                      <option value="CASHIER">CASHIER (Strictly POS Billing & Returns Only)</option>
                      <option value="STAFF">STAFF (Billing, Inventory, Barcode)</option>
                      <option value="ADMIN">ADMIN (Manager Access)</option>
                      <option value="OWNER">OWNER (Full Master Control)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block font-bold mb-1">Password</label>
                    <input
                      type="text"
                      value={newStaff.password}
                      onChange={(e) => setNewStaff({ ...newStaff, password: e.target.value })}
                      placeholder="e.g. 1234, cash@2026"
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border rounded-xl font-mono"
                      required
                    />
                  </div>

                  <div className="flex justify-end space-x-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setIsAddStaffOpen(false)}
                      className="px-4 py-2 border rounded-xl font-bold"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="px-6 py-2 bg-pink-600 text-white rounded-xl font-bold shadow-md"
                    >
                      Create Account
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}

          {/* Edit Staff Details Modal */}
          {isEditStaffOpen && editingStaff && (
            <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center z-50 p-4 select-none">
              <div className="bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-md p-6 space-y-4 text-xs animate-in fade-in zoom-in duration-150">
                <div className="flex items-center justify-between border-b pb-2">
                  <h3 className="font-bold text-sm text-slate-800 dark:text-white flex items-center gap-2">
                    <Edit3 className="w-4 h-4 text-pink-500" />
                    Edit Staff Profile: {editingStaff.username}
                  </h3>
                  <button onClick={() => { setIsEditStaffOpen(false); setEditingStaff(null); }} className="text-slate-400">✕</button>
                </div>

                <form onSubmit={handleUpdateStaff} className="space-y-3">
                  <div>
                    <label className="block font-bold mb-1">Username (Login ID)</label>
                    <input
                      type="text"
                      value={editingStaff.username}
                      onChange={(e) => setEditingStaff({ ...editingStaff, username: e.target.value })}
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border rounded-xl font-bold font-mono"
                      required
                    />
                  </div>

                  <div>
                    <label className="block font-bold mb-1">Full Name</label>
                    <input
                      type="text"
                      value={editingStaff.full_name}
                      onChange={(e) => setEditingStaff({ ...editingStaff, full_name: e.target.value })}
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border rounded-xl font-semibold"
                      required
                    />
                  </div>

                  <div>
                    <label className="block font-bold mb-1">Role & Permissions</label>
                    <select
                      value={editingStaff.role}
                      onChange={(e) => setEditingStaff({ ...editingStaff, role: e.target.value })}
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border rounded-xl font-bold"
                    >
                      <option value="CASHIER">CASHIER (Strictly POS Billing & Returns Only)</option>
                      <option value="STAFF">STAFF (Billing, Inventory, Barcode)</option>
                      <option value="ADMIN">ADMIN (Manager Access)</option>
                      <option value="OWNER">OWNER (Full Master Control)</option>
                    </select>
                  </div>

                  <div className="flex items-center space-x-2 pt-1">
                    <input
                      type="checkbox"
                      id="edit_staff_active"
                      checked={editingStaff.is_active}
                      onChange={(e) => setEditingStaff({ ...editingStaff, is_active: e.target.checked })}
                      className="w-4 h-4 text-pink-600 rounded"
                    />
                    <label htmlFor="edit_staff_active" className="font-bold cursor-pointer">
                      Account is Active & Enabled for Login
                    </label>
                  </div>

                  <div className="flex justify-end space-x-2 pt-2">
                    <button
                      type="button"
                      onClick={() => { setIsEditStaffOpen(false); setEditingStaff(null); }}
                      className="px-4 py-2 border rounded-xl font-bold"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="px-6 py-2 bg-pink-600 text-white rounded-xl font-bold shadow-md"
                    >
                      Save Changes
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}

          {/* Reset Password Modal */}
          {resetPwUserId && (
            <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center z-50 p-4 select-none">
              <div className="bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-sm p-6 space-y-4 text-xs animate-in fade-in zoom-in duration-150">
                <h3 className="font-bold text-sm text-slate-800 dark:text-white flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-pink-500" />
                  Set New Password
                </h3>

                <form onSubmit={handleResetPassword} className="space-y-3">
                  <div>
                    <label className="block font-bold mb-1">New Password</label>
                    <input
                      type="password"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Enter new password..."
                      className="w-full px-3 py-2 bg-slate-50 border rounded-xl font-bold"
                      required
                      autoFocus
                    />
                  </div>

                  <div className="flex justify-end space-x-2 pt-2">
                    <button
                      type="button"
                      onClick={() => { setResetPwUserId(null); setNewPassword(''); }}
                      className="px-4 py-2 border rounded-xl font-bold"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="px-5 py-2 bg-pink-600 text-white rounded-xl font-bold shadow-md"
                    >
                      Update Password
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: CATEGORIES & SUBCATEGORIES */}
      {activeTab === 'CATEGORIES' && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs space-y-4">
            <div className="flex items-center justify-between border-b pb-2">
              <div>
                <h2 className="font-bold text-sm text-slate-800 dark:text-white">
                  Category & Subcategory Hierarchy
                </h2>
                <p className="text-xs text-slate-400">
                  Organize inventory by creating parent departments, editing existing labels, or removing obsolete categories.
                </p>
              </div>

              {/* Add Parent Category Form */}
              <form onSubmit={handleAddCategory} className="flex items-center space-x-2">
                <input
                  type="text"
                  value={newCatName}
                  onChange={(e) => setNewCatName(e.target.value)}
                  placeholder="New Category (e.g. Winter Wear)..."
                  className="px-3 py-1.5 bg-slate-50 dark:bg-slate-800 border rounded-xl text-xs font-semibold"
                />
                <button
                  type="submit"
                  className="px-3 py-1.5 bg-pink-600 hover:bg-pink-500 text-white font-bold text-xs rounded-xl shadow-xs cursor-pointer"
                >
                  + Add Category
                </button>
              </form>
            </div>

            {/* Category Cards */}
            <div className="grid grid-cols-2 gap-4">
              {categories.map((c) => (
                <div key={c.id} className="p-4 bg-slate-50 dark:bg-slate-800/40 rounded-2xl border border-slate-200 dark:border-slate-700 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center space-x-2">
                      <span className="font-bold text-sm text-slate-800 dark:text-white flex items-center gap-1.5">
                        <FolderPlus className="w-4 h-4 text-pink-500 shrink-0" />
                        {c.name}
                      </span>
                      {/* Edit Category Button */}
                      <button
                        onClick={() => setEditingCategory({ id: c.id, name: c.name })}
                        className="p-1 text-slate-400 hover:text-pink-600 hover:bg-pink-50 dark:hover:bg-slate-700 rounded-lg transition-all"
                        title={`Edit Category "${c.name}"`}
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      {/* Delete Category Button */}
                      <button
                        onClick={() => handleDeleteCategory(c.id, c.name)}
                        className="p-1 text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-slate-700 rounded-lg transition-all"
                        title={`Delete Category "${c.name}"`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <button
                      onClick={() => setSelectedCatIdForSubcat(c.id)}
                      className="px-2.5 py-1 bg-white dark:bg-slate-700 border rounded-lg text-[11px] font-bold text-pink-600 hover:bg-pink-50 transition-all cursor-pointer"
                    >
                      + Subcategory
                    </button>
                  </div>

                  {/* Subcategories Badges */}
                  <div className="flex flex-wrap gap-1.5">
                    {c.subcategories.length > 0 ? (
                      c.subcategories.map((sc) => (
                        <div key={sc.id} className="group inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-700 border border-slate-200 dark:border-slate-600 text-slate-700 dark:text-slate-300 font-semibold text-[11px] shadow-2xs">
                          <span>{sc.name}</span>
                          <button
                            onClick={() => setEditingSubcategory({ id: sc.id, name: sc.name })}
                            className="text-slate-300 group-hover:text-pink-500 hover:text-pink-600 ml-1 transition-colors"
                            title={`Edit Subcategory "${sc.name}"`}
                          >
                            <Edit3 className="w-2.5 h-2.5" />
                          </button>
                          <button
                            onClick={() => handleDeleteSubcategory(sc.id, sc.name)}
                            className="text-slate-300 group-hover:text-red-500 hover:text-red-600 transition-colors"
                            title={`Delete Subcategory "${sc.name}"`}
                          >
                            <X className="w-2.5 h-2.5" />
                          </button>
                        </div>
                      ))
                    ) : (
                      <span className="text-slate-400 italic text-[11px]">No subcategories yet</span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Add Subcategory Modal */}
          {selectedCatIdForSubcat && (
            <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center z-50 p-4 select-none">
              <div className="bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-sm p-6 space-y-3 text-xs animate-in fade-in zoom-in duration-150">
                <h3 className="font-bold text-sm text-slate-800 dark:text-white">
                  Add Subcategory to: {categories.find(c => c.id === selectedCatIdForSubcat)?.name}
                </h3>

                <form onSubmit={handleAddSubcategory} className="space-y-3">
                  <input
                    type="text"
                    value={newSubcatName}
                    onChange={(e) => setNewSubcatName(e.target.value)}
                    placeholder="e.g. Rompers, Mittens, Remote Cars..."
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border rounded-xl font-bold"
                    autoFocus
                    required
                  />

                  <div className="flex justify-end space-x-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setSelectedCatIdForSubcat(null)}
                      className="px-4 py-2 border rounded-xl font-bold cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="px-5 py-2 bg-pink-600 text-white rounded-xl font-bold cursor-pointer shadow-sm"
                    >
                      Save Subcategory
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}

          {/* Edit Category Modal */}
          {editingCategory && (
            <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center z-50 p-4 select-none">
              <div className="bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-sm p-6 space-y-3 text-xs animate-in fade-in zoom-in duration-150">
                <h3 className="font-bold text-sm text-slate-800 dark:text-white flex items-center gap-1.5">
                  <Edit3 className="w-4 h-4 text-pink-500" />
                  Edit Category Name
                </h3>

                <form onSubmit={handleUpdateCategory} className="space-y-3">
                  <input
                    type="text"
                    value={editingCategory.name}
                    onChange={(e) => setEditingCategory({ ...editingCategory, name: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border rounded-xl font-bold"
                    autoFocus
                    required
                  />

                  <div className="flex justify-end space-x-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setEditingCategory(null)}
                      className="px-4 py-2 border rounded-xl font-bold cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="px-5 py-2 bg-pink-600 text-white rounded-xl font-bold cursor-pointer shadow-sm"
                    >
                      Update Category
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}

          {/* Edit Subcategory Modal */}
          {editingSubcategory && (
            <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center z-50 p-4 select-none">
              <div className="bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-sm p-6 space-y-3 text-xs animate-in fade-in zoom-in duration-150">
                <h3 className="font-bold text-sm text-slate-800 dark:text-white flex items-center gap-1.5">
                  <Edit3 className="w-4 h-4 text-pink-500" />
                  Edit Subcategory Name
                </h3>

                <form onSubmit={handleUpdateSubcategory} className="space-y-3">
                  <input
                    type="text"
                    value={editingSubcategory.name}
                    onChange={(e) => setEditingSubcategory({ ...editingSubcategory, name: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border rounded-xl font-bold"
                    autoFocus
                    required
                  />

                  <div className="flex justify-end space-x-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setEditingSubcategory(null)}
                      className="px-4 py-2 border rounded-xl font-bold cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="px-5 py-2 bg-pink-600 text-white rounded-xl font-bold cursor-pointer shadow-sm"
                    >
                      Update Subcategory
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 4: PRINTER DRIVER STUDIO & HARDWARE TEST LAB */}
      {activeTab === 'PRINTERS' && (
        <div className="space-y-5">
          <form onSubmit={handleSaveSettings} className="space-y-4">
            <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs space-y-4">
              <div className="flex items-center justify-between border-b pb-2">
                <div>
                  <h2 className="font-bold text-sm text-slate-800 dark:text-white">
                    Hardware Printer Driver Studio (Universal ESC/POS, TSPL, ZPL, A4)
                  </h2>
                  <p className="text-xs text-slate-400">
                    Configure thermal paper width, barcode sticker rolls, and laser tax invoice sizes.
                  </p>
                </div>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="px-6 py-2 rounded-xl bg-pink-600 hover:bg-pink-500 text-white font-bold text-xs cursor-pointer shadow-xs"
                >
                  {isSaving ? 'Saving...' : 'Save Presets'}
                </button>
              </div>

              <div className="grid grid-cols-2 gap-4 text-xs">
                <div className="p-3 bg-slate-50 dark:bg-slate-800/50 rounded-2xl border space-y-2.5">
                  <span className="font-bold text-slate-700 dark:text-slate-300">Receipt Paper Width & Layout</span>
                  <select
                    value={settings.thermal_width || '80mm'}
                    onChange={(e) => setSettings({ ...settings, thermal_width: e.target.value })}
                    className="w-full px-3 py-2 bg-white dark:bg-slate-700 border rounded-xl font-bold"
                  >
                    <option value="80mm">80mm (3-inch Standard POS Receipt - Epson / TVS / Star / Generic)</option>
                    <option value="58mm">58mm (2-inch Mini Thermal Receipt)</option>
                    <option value="112mm">112mm (4-inch Wide Thermal Format)</option>
                    <option value="A4">A4 Full Page Detailed Tax Invoice (Laser / Inkjet)</option>
                    <option value="A5">A5 Half Page Tax Invoice</option>
                  </select>
                </div>

                <div className="p-3 bg-slate-50 dark:bg-slate-800/50 rounded-2xl border space-y-2.5">
                  <span className="font-bold text-slate-700 dark:text-slate-300">Barcode & Sticker Presets</span>
                  <select
                    value={settings.barcode_label_size || '50x25mm'}
                    onChange={(e) => setSettings({ ...settings, barcode_label_size: e.target.value })}
                    className="w-full px-3 py-2 bg-white dark:bg-slate-700 border rounded-xl font-bold"
                  >
                    <option value="50x25mm">50 x 25 mm (1-Across Standard Thermal Roll - TSC / TVS / Zebra)</option>
                    <option value="50x25mm_2up">50 x 25 mm (2-Across Dual Roll - TSC TE244 / TVS LP46)</option>
                    <option value="38x25mm">38 x 25 mm (1.5" x 1" Small Garment Tag)</option>
                    <option value="50x35mm">50 x 35 mm (2" x 1.4" Detailed Sticker)</option>
                    <option value="100x50mm">100 x 50 mm (4" x 2" Master Box / Carton Label)</option>
                    <option value="a4_24up">A4 Sheet (24 Stickers / Page: 3x8 Grid - Laser/Inkjet)</option>
                    <option value="a4_40up">A4 Sheet (40 Stickers / Page: 4x10 Grid - Laser/Inkjet)</option>
                  </select>
                </div>
              </div>
            </div>
          </form>

          {/* HARDWARE PRINTER TEST LAB */}
          <div className="bg-gradient-to-r from-pink-500/5 via-purple-500/5 to-blue-500/5 p-5 rounded-3xl border border-pink-100 dark:border-pink-900/30 space-y-5">
            <div className="flex items-center justify-between border-b border-pink-200/50 dark:border-pink-900/40 pb-3">
              <div className="flex items-center space-x-2.5">
                <div className="w-9 h-9 rounded-2xl bg-pink-600 text-white flex items-center justify-center shadow-md">
                  <Printer className="w-5 h-5 text-white" />
                </div>
                <div>
                  <h3 className="font-bold text-sm text-slate-800 dark:text-white flex items-center gap-2">
                    Interactive Hardware Printer Test Lab
                    <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300 text-[10px] font-black uppercase">
                      Safe Test Mode • 0% Data Touch
                    </span>
                  </h3>
                  <p className="text-xs text-slate-500">
                    Connect your receipt or barcode printer to USB, then test live printing instantly using your active store headers, footers, and templates.
                  </p>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              {/* Card 1: Thermal Bill Receipt Test */}
              <div className="p-4 bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 space-y-3 shadow-xs">
                <div className="flex items-center space-x-2">
                  <div className="w-7 h-7 rounded-lg bg-pink-50 dark:bg-pink-900/30 text-pink-600 flex items-center justify-center">
                    <Printer className="w-4 h-4" />
                  </div>
                  <div>
                    <h4 className="font-bold text-xs text-slate-800 dark:text-white">
                      Thermal POS Receipt Bill Test
                    </h4>
                    <span className="text-[10px] text-slate-400 font-mono">
                      Layout: {settings.thermal_width || '80mm'} • Dynamic UPI QR • Dual Footers
                    </span>
                  </div>
                </div>

                <p className="text-[11px] text-slate-500">
                  Generates a sample 2-item retail bill with subtotal, discounts, GST breakdown, terms, and custom footers matching your store settings.
                </p>

                <div className="pt-2">
                  <button
                    type="button"
                    onClick={handleTestPrintReceipt}
                    className="w-full py-2.5 bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs rounded-xl flex items-center justify-center space-x-2 shadow-sm transition-all cursor-pointer"
                  >
                    <Printer className="w-4 h-4 text-pink-400" />
                    <span>Test Print POS Receipt (Mock Bill)</span>
                  </button>
                </div>
              </div>

              {/* Card 2: Barcode Label Printer Test */}
              <div className="p-4 bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 space-y-3 shadow-xs">
                <div className="flex items-center space-x-2">
                  <div className="w-7 h-7 rounded-lg bg-purple-50 dark:bg-purple-900/30 text-purple-600 flex items-center justify-center">
                    <Tag className="w-4 h-4" />
                  </div>
                  <div>
                    <h4 className="font-bold text-xs text-slate-800 dark:text-white">
                      Barcode Label & Sticker Roll Test
                    </h4>
                    <span className="text-[10px] text-slate-400 font-mono">
                      TSC TE244 / TVS LP46 / Zebra / Laser Sheet
                    </span>
                  </div>
                </div>

                <p className="text-[11px] text-slate-500">
                  Generates sample Code128 barcode stickers (Item, Size, MRP, Scannable Bars) across single rolls, 2-across rolls, or A4 sheets.
                </p>

                <div className="grid grid-cols-3 gap-2 pt-1">
                  <button
                    type="button"
                    disabled={isGeneratingTestBarcode}
                    onClick={() => handleTestPrintBarcode('1UP_50x25')}
                    className="py-2 px-2 bg-pink-50 hover:bg-pink-100 text-pink-700 dark:bg-pink-900/30 dark:text-pink-300 font-bold text-[11px] rounded-xl border border-pink-200 dark:border-pink-800 flex items-center justify-center space-x-1 cursor-pointer"
                    title="1-Across Single Thermal Roll"
                  >
                    <span>1-Up Roll</span>
                  </button>

                  <button
                    type="button"
                    disabled={isGeneratingTestBarcode}
                    onClick={() => handleTestPrintBarcode('2UP_50x25')}
                    className="py-2 px-2 bg-purple-50 hover:bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-300 font-bold text-[11px] rounded-xl border border-purple-200 dark:border-purple-800 flex items-center justify-center space-x-1 cursor-pointer"
                    title="2-Across Dual Thermal Roll (TE244)"
                  >
                    <span>2-Up Dual</span>
                  </button>

                  <button
                    type="button"
                    disabled={isGeneratingTestBarcode}
                    onClick={() => handleTestPrintBarcode('A4_SHEET')}
                    className="py-2 px-2 bg-blue-50 hover:bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300 font-bold text-[11px] rounded-xl border border-blue-200 dark:border-blue-800 flex items-center justify-center space-x-1 cursor-pointer"
                    title="A4 24-Up Sticker Sheet"
                  >
                    <span>A4 Grid (24)</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Render Test Receipt Modal */}
      {testReceiptData && (
        <ThermalReceiptView
          receiptData={testReceiptData}
          onClose={() => setTestReceiptData(null)}
        />
      )}

      {/* TAB 5: BACKUP & DISASTER RECOVERY & GOOGLE DRIVE CLOUD */}
      {activeTab === 'BACKUP' && (
        <div className="space-y-6">
          {/* Main Studio Container */}
          <div className="bg-white dark:bg-slate-900 p-6 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-6">
            
            {/* Header */}
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-4 flex-wrap gap-4">
              <div>
                <h2 className="font-bold text-base text-slate-800 dark:text-white flex items-center gap-2.5">
                  <Cloud className="w-5 h-5 text-pink-600" />
                  Database Backup & Disaster Recovery Studio
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Zero data loss protection with automated Google Drive cloud backup, local disk snapshots, and 1-click database restore.
                </p>
              </div>

              {/* Primary Action Buttons */}
              <div className="flex items-center space-x-2.5 flex-wrap gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json"
                  onChange={handleImportJsonBackup}
                  className="hidden"
                />

                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isRestoring}
                  className="px-3.5 py-2 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold text-xs rounded-xl shadow-xs transition flex items-center space-x-1.5 cursor-pointer"
                  title="Upload and restore a .json backup file from external drive or PC"
                >
                  <Upload className="w-4 h-4 text-blue-500" />
                  <span>{isRestoring ? 'Restoring File...' : 'Upload & Restore .JSON'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleExportFullJsonBackup}
                  disabled={isExportingJson}
                  className="px-3.5 py-2 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 dark:bg-slate-800 dark:hover:bg-slate-700 text-white font-bold text-xs rounded-xl flex items-center space-x-1.5 shadow-sm transition cursor-pointer"
                  title="Export portable database JSON archive to download folder"
                >
                  {isExportingJson ? (
                    <Loader2 className="w-4 h-4 text-emerald-400 animate-spin" />
                  ) : (
                    <Download className="w-4 h-4 text-emerald-400" />
                  )}
                  <span>{isExportingJson ? 'Exporting (160MB)...' : 'Download .JSON'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleCreateInstantBackup}
                  disabled={isCreatingBackup}
                  className="px-4 py-2 bg-gradient-to-r from-pink-600 to-rose-600 hover:from-pink-500 hover:to-rose-500 text-white font-bold text-xs rounded-xl flex items-center space-x-1.5 shadow-md shadow-pink-500/20 transition cursor-pointer"
                  title="Create instant backup snapshot to local folder"
                >
                  <Zap className="w-4 h-4 text-white" />
                  <span>{isCreatingBackup ? 'Creating Snapshot...' : 'Save Local Backup Now'}</span>
                </button>
              </div>
            </div>

            {/* Notification Banners */}
            {googleMsg && (
              <div className="p-3.5 bg-blue-50 dark:bg-blue-950/40 text-blue-800 dark:text-blue-200 rounded-2xl border border-blue-200 dark:border-blue-800 text-xs font-bold flex items-center justify-between space-x-2 animate-in fade-in">
                <div className="flex items-center space-x-2">
                  <Cloud className="w-4 h-4 text-blue-600 shrink-0" />
                  <span>{googleMsg}</span>
                </div>
                <button onClick={() => setGoogleMsg(null)} className="text-blue-500 hover:text-blue-700 cursor-pointer">✕</button>
              </div>
            )}

            {backupMsg && (
              <div className="p-3.5 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200 rounded-2xl border border-emerald-200 dark:border-emerald-800 text-xs font-bold flex items-center justify-between space-x-2 animate-in fade-in">
                <div className="flex items-center space-x-2">
                  <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>{backupMsg}</span>
                </div>
                <button onClick={() => setBackupMsg(null)} className="text-emerald-500 hover:text-emerald-700 cursor-pointer">✕</button>
              </div>
            )}

            {restoreMsg && (
              <div className="p-3.5 bg-purple-50 dark:bg-purple-950/40 text-purple-800 dark:text-purple-200 rounded-2xl border border-purple-200 dark:border-purple-800 text-xs font-bold flex items-center justify-between space-x-2 animate-in fade-in">
                <div className="flex items-center space-x-2">
                  <Info className="w-4 h-4 text-purple-600 shrink-0" />
                  <span>{restoreMsg}</span>
                </div>
                <button onClick={() => setRestoreMsg(null)} className="text-purple-500 hover:text-purple-700 cursor-pointer">✕</button>
              </div>
            )}

            {/* SECTION 1: GOOGLE DRIVE CLOUD ACCOUNT INTEGRATION */}
            <div className="p-5 bg-gradient-to-r from-blue-500/10 via-indigo-500/10 to-purple-500/10 rounded-3xl border border-blue-200/80 dark:border-blue-900/40 space-y-4">
              <div className="flex items-center justify-between flex-wrap gap-4">
                <div className="flex items-center space-x-3.5">
                  <div className="w-11 h-11 rounded-2xl bg-gradient-to-tr from-blue-600 to-indigo-600 text-white flex items-center justify-center font-black text-sm shadow-md shadow-blue-500/20 shrink-0">
                    <Cloud className="w-6 h-6" />
                  </div>
                  <div>
                    <div className="flex items-center space-x-2.5">
                      <h3 className="font-bold text-sm text-slate-800 dark:text-white">
                        Google Account & Google Drive Cloud Backup
                      </h3>
                      {googleDriveStatus.connected ? (
                        <span className="flex items-center space-x-1.5 px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-300 text-[10px] font-black uppercase tracking-wider">
                          <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
                          <span>Connected</span>
                        </span>
                      ) : (
                        <span className="flex items-center space-x-1.5 px-2.5 py-0.5 rounded-full bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400 text-[10px] font-black uppercase tracking-wider">
                          <span className="w-2 h-2 rounded-full bg-slate-400"></span>
                          <span>Not Connected</span>
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Daily and on-close snapshots are uploaded straight to your private Google Drive in the <b className="text-blue-600 dark:text-blue-400">DollyPOS_Cloud_Backups</b> folder.
                    </p>
                  </div>
                </div>

                {/* Connect / Disconnect / Single Primary Sync Button */}
                <div>
                  {googleDriveStatus.connected ? (
                    <div className="flex items-center space-x-2.5">
                      <button
                        type="button"
                        onClick={() => setIsCredentialsModalOpen(true)}
                        className="px-3.5 py-2.5 bg-white dark:bg-slate-800 hover:bg-slate-50 text-slate-700 dark:text-slate-200 font-bold text-xs rounded-xl border border-slate-300 dark:border-slate-700 transition cursor-pointer shadow-xs flex items-center gap-1.5"
                        title="View or update Google OAuth Client ID & Secret"
                      >
                        <KeyRound className="w-3.5 h-3.5 text-blue-500" />
                        <span>API Credentials</span>
                      </button>

                      <button
                        type="button"
                        onClick={handleSyncToGoogleDriveNow}
                        disabled={isSyncingCloud}
                        className="px-4 py-2.5 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white font-bold text-xs rounded-xl flex items-center space-x-2 shadow-md shadow-blue-500/20 transition cursor-pointer"
                        title="Upload fresh snapshot to Google Drive immediately"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${isSyncingCloud ? 'animate-spin' : ''}`} />
                        <span>{isSyncingCloud ? 'Syncing to Drive...' : 'Sync to Google Drive Now'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={handleDisconnectGoogleDrive}
                        className="px-3.5 py-2.5 bg-rose-50 hover:bg-rose-100 text-rose-600 dark:bg-rose-950/40 dark:text-rose-400 font-bold text-xs rounded-xl border border-rose-200 dark:border-rose-900/40 transition cursor-pointer"
                      >
                        Disconnect Account
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center space-x-2.5">
                      <button
                        type="button"
                        onClick={() => setIsCredentialsModalOpen(true)}
                        className="px-3.5 py-2.5 bg-white dark:bg-slate-800 hover:bg-slate-50 text-slate-700 dark:text-slate-200 font-bold text-xs rounded-xl border border-slate-300 dark:border-slate-700 transition cursor-pointer shadow-xs flex items-center gap-1.5"
                        title="Configure custom Google OAuth Client ID & Secret"
                      >
                        <KeyRound className="w-3.5 h-3.5 text-blue-500" />
                        <span>API Credentials Setup</span>
                      </button>

                      <button
                        type="button"
                        onClick={handleConnectGoogleDrive}
                        disabled={isConnectingGoogle}
                        className="px-5 py-2.5 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white font-bold text-xs rounded-xl flex items-center space-x-2 shadow-md shadow-blue-500/20 transition cursor-pointer"
                      >
                        <Cloud className="w-4 h-4" />
                        <span>{isConnectingGoogle ? 'Opening Google Sign-In...' : 'Connect Google Account'}</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* Status Details Grid */}
              {googleDriveStatus.connected && (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2 text-xs">
                  <div className="p-3 bg-white dark:bg-slate-800/80 rounded-2xl border border-blue-100 dark:border-blue-900/30 space-y-1 shadow-xs">
                    <span className="text-[10px] uppercase font-bold text-slate-400 block">Connected Account</span>
                    <span className="font-bold text-slate-800 dark:text-white truncate block">{googleDriveStatus.email || 'Google User'}</span>
                  </div>
                  <div className="p-3 bg-white dark:bg-slate-800/80 rounded-2xl border border-blue-100 dark:border-blue-900/30 space-y-1 shadow-xs">
                    <span className="text-[10px] uppercase font-bold text-slate-400 block">Target Google Drive Folder</span>
                    <span className="font-mono font-bold text-blue-600 dark:text-blue-400 truncate block">📁 DollyPOS_Cloud_Backups</span>
                  </div>
                  <div className="p-3 bg-white dark:bg-slate-800/80 rounded-2xl border border-blue-100 dark:border-blue-900/30 space-y-1 shadow-xs">
                    <span className="text-[10px] uppercase font-bold text-slate-400 block">Last Cloud Backup</span>
                    <span className="font-bold text-emerald-600 dark:text-emerald-400 block flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5" />
                      {googleDriveStatus.last_cloud_backup_at ? new Date(googleDriveStatus.last_cloud_backup_at).toLocaleString() : 'Not yet synced'}
                    </span>
                  </div>
                </div>
              )}
            </div>

            {/* SECTION 2: AUTOMATION, DESTINATION & RETENTION POLICY */}
            <div className="p-5 bg-slate-50 dark:bg-slate-800/40 rounded-3xl border border-slate-200 dark:border-slate-800 space-y-4">
              <div>
                <h3 className="font-bold text-xs text-slate-800 dark:text-white uppercase tracking-wider flex items-center gap-2">
                  <Sliders className="w-4 h-4 text-pink-500" />
                  Backup Automation, Destination & Retention Rules
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  Configure where snapshots are saved, automatic on-close execution, and safe auto-cleanup policy for older files.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                {/* Destination Dropdown */}
                <div className="p-4 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-2.5 shadow-xs">
                  <label className="block font-bold text-slate-700 dark:text-slate-300">
                    📍 Backup Destination:
                  </label>
                  <select
                    value={googleDriveStatus.backup_destination || 'BOTH'}
                    onChange={(e) => handleSaveBackupPreferences({ backup_destination: e.target.value as any })}
                    className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800 border rounded-xl font-bold text-xs text-slate-800 dark:text-white focus:outline-none focus:border-pink-500 cursor-pointer"
                  >
                    <option value="BOTH">Both (Local Disk + Google Drive Cloud) — [Recommended]</option>
                    <option value="GOOGLE_DRIVE_ONLY">Google Drive Cloud Only</option>
                    <option value="LOCAL_ONLY">Local Folder Only (No Cloud)</option>
                  </select>
                  <span className="text-[11px] text-slate-400 block leading-snug">
                    {googleDriveStatus.backup_destination === 'BOTH' ? '✓ Highest safety: Saves on your laptop and uploads to Google Drive.' : googleDriveStatus.backup_destination === 'GOOGLE_DRIVE_ONLY' ? '✓ Directly saved to your Google Drive cloud.' : '✓ Stored on this computer only.'}
                  </span>
                </div>

                {/* On-Close Backup Toggle */}
                <div className="p-4 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-2.5 shadow-xs flex flex-col justify-between">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-700 dark:text-slate-300">
                      🚪 On-App-Close Safety Backup:
                    </span>
                    <label className="relative inline-flex items-center cursor-pointer">
                      <input
                        type="checkbox"
                        checked={googleDriveStatus.backup_on_app_close}
                        onChange={(e) => handleSaveBackupPreferences({ backup_on_app_close: e.target.checked })}
                        className="sr-only peer"
                      />
                      <div className="w-10 h-5 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-pink-600"></div>
                    </label>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                    When exiting Dolly POS (via [X], Header Exit or Ctrl+W/Q), automatically saves today's billing and transactions safely.
                  </p>
                </div>

                {/* Retention Policy Dropdown */}
                <div className="p-4 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-2.5 shadow-xs">
                  <label className="block font-bold text-slate-700 dark:text-slate-300">
                    🗑️ Retention Policy (Auto-Delete Old):
                  </label>
                  <select
                    value={googleDriveStatus.backup_retention_days ?? 30}
                    onChange={(e) => handleSaveBackupPreferences({ backup_retention_days: Number(e.target.value) })}
                    className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800 border rounded-xl font-bold text-xs text-slate-800 dark:text-white focus:outline-none focus:border-pink-500 cursor-pointer"
                  >
                    <option value={7}>7 Days (Keep latest 1 week)</option>
                    <option value={15}>15 Days (Keep latest 15 days)</option>
                    <option value={30}>30 Days (Keep latest 1 month) — [Recommended]</option>
                    <option value={60}>60 Days (Keep latest 2 months)</option>
                    <option value={90}>90 Days (Keep latest 3 months)</option>
                    <option value={180}>180 Days (Keep latest 6 months)</option>
                    <option value={365}>365 Days (Keep latest 1 Year)</option>
                    <option value={0}>Never Delete (Keep All Backups Forever)</option>
                  </select>
                  <span className="text-[11px] text-slate-400 block leading-snug">
                    Automatically purges snapshots older than the selected timeframe from both Local Disk & Google Drive.
                  </span>
                </div>
              </div>
            </div>

            {/* SECTION 3: LOCAL STARTUP SCHEDULE & CUSTOM BACKUP FOLDER */}
            <div className="p-5 bg-slate-50 dark:bg-slate-800/40 rounded-3xl border border-slate-200 dark:border-slate-800 space-y-4">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div>
                  <h3 className="font-bold text-xs text-slate-800 dark:text-white uppercase tracking-wider flex items-center gap-2">
                    <HardDrive className="w-4 h-4 text-pink-500" />
                    Startup Scheduled Backup & Local Directory
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    Configure startup automatic checks and local disk destination folder.
                  </p>
                </div>

                <label className="relative inline-flex items-center cursor-pointer">
                  <input
                    type="checkbox"
                    checked={backupConfig.auto_backup}
                    onChange={(e) => setBackupConfig({ ...backupConfig, auto_backup: e.target.checked })}
                    className="sr-only peer"
                  />
                  <div className="w-10 h-5 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-pink-600"></div>
                  <span className="ml-2 text-xs font-bold text-slate-700 dark:text-slate-300">
                    {backupConfig.auto_backup ? 'Scheduled Auto-Backup: ON' : 'Scheduled Auto-Backup: OFF'}
                  </span>
                </label>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 text-xs">
                {/* Schedule Frequency Selector */}
                <div className="p-4 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-2 shadow-xs flex flex-col justify-between">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                      ⏰ Startup Backup Frequency:
                    </label>
                    <p className="text-[11px] text-slate-400 mb-2">Automated snapshot schedule on launch</p>
                    <div className="flex items-center space-x-2">
                      <select
                        value={backupConfig.backup_frequency || 'DAILY'}
                        onChange={(e) => {
                          const newFreq = e.target.value;
                          setBackupConfig({ ...backupConfig, backup_frequency: newFreq });
                          handleSaveBackupFrequency(newFreq);
                        }}
                        className="flex-1 px-3 py-2 bg-slate-50 dark:bg-slate-800 border rounded-xl font-bold text-xs text-slate-800 dark:text-white focus:outline-none focus:border-pink-500 cursor-pointer"
                      >
                        <option value="DAILY">📅 Daily on startup</option>
                        <option value="WEEKLY_MONDAY">📆 Weekly (Monday)</option>
                        <option value="MONTHLY_FIRST">🗓️ Monthly (1st of month)</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => handleSaveBackupFrequency()}
                        className="px-3 py-2 bg-pink-600 hover:bg-pink-700 text-white font-bold text-xs rounded-xl shadow-xs transition cursor-pointer flex items-center gap-1 shrink-0"
                      >
                        <Save className="w-3.5 h-3.5" />
                        <span>Save</span>
                      </button>
                    </div>
                  </div>
                  <span className="text-[10px] text-slate-400 mt-2 block">
                    Triggered automatically when Dolly POS opens
                  </span>
                </div>

                {/* Custom Backup Filename Prefix (First Part) */}
                <div className="p-4 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-2 shadow-xs flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                        🏷️ Backup File Prefix:
                      </label>
                      <span className="text-[10px] font-bold text-pink-600 dark:text-pink-400 bg-pink-50 dark:bg-pink-950/50 px-2 py-0.5 rounded-md border border-pink-200 dark:border-pink-900/40">
                        First Part Only
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400 mb-2">
                      Customizes starting name. Suffixes (<span className="font-mono text-[10px]">_Backup_... .json</span>) stay intact.
                    </p>
                    <div className="flex items-center space-x-2">
                      <div className="relative flex-1 flex items-center">
                        <input
                          type="text"
                          value={backupConfig.backup_filename_prefix}
                          onChange={(e) => setBackupConfig({ ...backupConfig, backup_filename_prefix: e.target.value })}
                          placeholder="e.g. DollyToys"
                          className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border rounded-xl font-mono text-xs font-bold text-slate-800 dark:text-white focus:outline-none focus:border-pink-500"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={handleSaveBackupPrefix}
                        disabled={isSavingPrefix}
                        className="px-3 py-2 bg-pink-600 hover:bg-pink-700 text-white font-bold text-xs rounded-xl shadow-xs transition cursor-pointer flex items-center gap-1 shrink-0 disabled:opacity-50"
                        title="Save custom backup filename prefix"
                      >
                        <Save className="w-3.5 h-3.5" />
                        <span>{isSavingPrefix ? 'Saving...' : 'Save'}</span>
                      </button>
                    </div>
                  </div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate mt-2 bg-slate-50 dark:bg-slate-800/60 px-2.5 py-1.5 rounded-lg border border-slate-100 dark:border-slate-800 font-mono">
                    Preview: <b className="text-pink-600 dark:text-pink-400">{(backupConfig.backup_filename_prefix || 'DollyToys').replace(/[^a-zA-Z0-9_-]/g, '') || 'DollyToys'}_Backup_Daily_YYYY-MM-DD.json</b>
                  </div>
                </div>

                {/* Directory Input */}
                <div className="p-4 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-2 shadow-xs flex flex-col justify-between">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                      📁 Local Storage Directory:
                    </label>
                    <p className="text-[11px] text-slate-400 mb-2">Folder on this PC where files are saved</p>
                    <div className="flex items-center space-x-2">
                      <input
                        type="text"
                        value={backupConfig.backup_path}
                        onChange={(e) => setBackupConfig({ ...backupConfig, backup_path: e.target.value })}
                        placeholder="e.g. C:\DollyPos_Backups"
                        className="flex-1 px-3 py-2 bg-slate-50 dark:bg-slate-800 border rounded-xl font-mono text-xs font-bold text-slate-800 dark:text-white focus:outline-none focus:border-pink-500"
                      />
                      <button
                        type="button"
                        onClick={handleSaveBackupPath}
                        disabled={isSavingBackupPath}
                        className="px-3 py-2 bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs rounded-xl flex items-center space-x-1 shadow-xs transition cursor-pointer shrink-0 disabled:opacity-50"
                      >
                        <Save className="w-3.5 h-3.5 text-pink-400" />
                        <span>{isSavingBackupPath ? 'Saving...' : 'Set Path'}</span>
                      </button>
                    </div>
                  </div>
                  <span className="text-[10px] text-slate-400 mt-2 block truncate">
                    Saved directly to: <span className="font-mono">{backupConfig.backup_path || 'Default folder'}</span>
                  </span>
                </div>
              </div>
            </div>

            {/* SECTION 4: UNIFIED BACKUPS & 1-CLICK DISASTER RECOVERY HUB */}
            <div className="space-y-3.5 pt-2">
              {/* Hub Header & Filters */}
              <div className="flex items-center justify-between flex-wrap gap-3">
                <div>
                  <h3 className="font-bold text-sm text-slate-800 dark:text-white flex items-center gap-2">
                    <Database className="w-4 h-4 text-pink-600" />
                    Unified Backups & 1-Click Disaster Recovery Hub
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    All backups across Google Drive Cloud and Local Disk in one place ({unifiedBackups.length} snapshots total). Click <b>Restore</b> on any item to recover 100% of data.
                  </p>
                </div>

                <div className="flex items-center space-x-2">
                  <button
                    type="button"
                    onClick={() => {
                      fetchBackupStatus();
                      fetchCloudFiles();
                    }}
                    disabled={isFetchingCloudFiles}
                    className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-bold flex items-center gap-1.5 shadow-xs cursor-pointer"
                    title="Refresh all local and cloud files"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isFetchingCloudFiles ? 'animate-spin' : ''}`} />
                    <span>Refresh</span>
                  </button>
                </div>
              </div>

              {/* Filter Pills & Search Bar */}
              <div className="flex items-center justify-between flex-wrap gap-3 bg-slate-50 dark:bg-slate-800/60 p-2.5 rounded-2xl border border-slate-200 dark:border-slate-800">
                <div className="flex items-center space-x-1.5">
                  <button
                    type="button"
                    onClick={() => setBackupFilter('ALL')}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                      backupFilter === 'ALL'
                        ? 'bg-pink-600 text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:bg-white dark:hover:bg-slate-700'
                    }`}
                  >
                    All Backups ({unifiedBackups.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setBackupFilter('CLOUD')}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                      backupFilter === 'CLOUD'
                        ? 'bg-blue-600 text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:bg-white dark:hover:bg-slate-700'
                    }`}
                  >
                    <Cloud className="w-3.5 h-3.5 text-blue-400" />
                    <span>Google Drive ({cloudBackupsCount})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setBackupFilter('LOCAL')}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                      backupFilter === 'LOCAL'
                        ? 'bg-purple-600 text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:bg-white dark:hover:bg-slate-700'
                    }`}
                  >
                    <HardDrive className="w-3.5 h-3.5 text-purple-400" />
                    <span>Local Disk ({localBackupsCount})</span>
                  </button>
                </div>

                <div className="relative w-full sm:w-64">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={backupSearch}
                    onChange={(e) => setBackupSearch(e.target.value)}
                    placeholder="Search by filename..."
                    className="w-full pl-8 pr-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-medium text-slate-800 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-pink-500 shadow-xs"
                  />
                  {backupSearch && (
                    <button
                      onClick={() => setBackupSearch('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 text-xs"
                    >
                      ✕
                    </button>
                  )}
                </div>
              </div>

              {/* Scrollable Unified Table */}
              <div className="max-h-[380px] overflow-y-auto border border-slate-200 dark:border-slate-800 rounded-2xl custom-scrollbar shadow-inner bg-white dark:bg-slate-900">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800 text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase sticky top-0 z-10 shadow-xs border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="py-3 px-4">Backup Filename & Method</th>
                      <th className="py-3 px-3">Storage Location</th>
                      <th className="py-3 px-3">Size</th>
                      <th className="py-3 px-3">Date & Time</th>
                      <th className="py-3 px-4 text-right w-[370px] min-w-[370px]">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredBackups.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="text-center py-10 text-slate-400">
                          <div className="flex flex-col items-center justify-center space-y-2">
                            <Database className="w-8 h-8 text-slate-300 dark:text-slate-600" />
                            <p className="font-bold text-xs text-slate-500">
                              {backupSearch
                                ? `No backup matches "${backupSearch}"`
                                : `No backups available under ${backupFilter === 'ALL' ? 'any storage' : backupFilter === 'CLOUD' ? 'Google Drive' : 'Local Disk'}`}
                            </p>
                            <span className="text-[11px] text-slate-400">
                              Click "Save Local Backup Now" or "Sync to Google Drive Now" above to generate a new snapshot.
                            </span>
                          </div>
                        </td>
                      </tr>
                    ) : (
                      filteredBackups.map((b) => (
                        <tr key={b.key} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors">
                          {/* Filename & Type */}
                          <td className="py-3 px-4">
                            <div className="flex flex-col space-y-1">
                              <span className="font-mono font-bold text-slate-800 dark:text-white text-xs select-all">
                                {b.filename}
                              </span>
                              <div>
                                <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold ${
                                  b.method === 'DAILY'
                                    ? 'bg-pink-100 text-pink-700 dark:bg-pink-900/40 dark:text-pink-300'
                                    : b.method === 'ON_CLOSE'
                                    ? 'bg-indigo-100 text-indigo-700 dark:bg-indigo-900/40 dark:text-indigo-300'
                                    : b.method === 'WEEKLY'
                                    ? 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300'
                                    : b.method === 'MONTHLY'
                                    ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300'
                                    : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                                }`}>
                                  {b.method === 'DAILY' && '📅 Auto-Daily'}
                                  {b.method === 'ON_CLOSE' && '🚪 On-Close'}
                                  {b.method === 'WEEKLY' && '📆 Auto-Weekly'}
                                  {b.method === 'MONTHLY' && '🗓️ Auto-Monthly'}
                                  {b.method === 'MANUAL' && '💾 Manual Snapshot'}
                                </span>
                              </div>
                            </div>
                          </td>

                          {/* Storage Location Badge */}
                          <td className="py-3 px-3">
                            {b.location === 'BOTH' ? (
                              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-[11px] font-bold bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                                <Cloud className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                                <HardDrive className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                                <span>Cloud + Local Disk</span>
                              </span>
                            ) : b.location === 'GOOGLE_DRIVE' ? (
                              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-[11px] font-bold bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
                                <Cloud className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                                <span>Google Drive Cloud</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-[11px] font-bold bg-purple-50 text-purple-700 dark:bg-purple-950/50 dark:text-purple-300 border border-purple-200 dark:border-purple-800">
                                <HardDrive className="w-3.5 h-3.5 text-purple-500 shrink-0" />
                                <span>Local Disk Storage</span>
                              </span>
                            )}
                          </td>

                          {/* File Size */}
                          <td className="py-3 px-3 font-mono text-slate-500 dark:text-slate-400 font-medium">
                            {b.size_kb > 0 ? `${b.size_kb} KB` : 'N/A'}
                          </td>

                          {/* Date & Time */}
                          <td className="py-3 px-3 text-slate-600 dark:text-slate-300 font-medium text-[11px]">
                            {b.dateStr}
                          </td>

                          {/* Actions: Fixed-width 3-slot layout for perfect alignment */}
                          <td className="py-3 px-4 text-right whitespace-nowrap w-[370px] min-w-[370px]">
                            <div className="flex items-center justify-end space-x-2">
                              {/* Slot 1: 1-Click Restore Button (Fixed w-36) */}
                              {b.location === 'GOOGLE_DRIVE' ? (
                                <button
                                  type="button"
                                  onClick={() => handleRestoreFromCloud(b.cloudFileId!, b.filename)}
                                  disabled={restoringFile !== null}
                                  className="w-36 shrink-0 py-1.5 px-2 bg-blue-600 hover:bg-blue-500 text-white font-bold rounded-xl text-[11px] shadow-xs transition flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                                  title="Restore database directly from this Google Drive cloud snapshot"
                                >
                                  {restoringFile === b.filename ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  ) : (
                                    <RotateCcw className="w-3.5 h-3.5" />
                                  )}
                                  <span>{restoringFile === b.filename ? 'Restoring...' : 'Restore Cloud'}</span>
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => handleRestoreFromLocal(b.filename)}
                                  disabled={restoringFile !== null}
                                  className="w-36 shrink-0 py-1.5 px-2 bg-pink-600 hover:bg-pink-500 text-white font-bold rounded-xl text-[11px] shadow-xs transition flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                                  title="Restore database directly from this local snapshot"
                                >
                                  {restoringFile === b.filename ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  ) : (
                                    <RotateCcw className="w-3.5 h-3.5" />
                                  )}
                                  <span>{restoringFile === b.filename ? 'Restoring...' : 'Restore Local'}</span>
                                </button>
                              )}

                              {/* Slot 2: Download Button (Fixed w-24) */}
                              {b.location === 'GOOGLE_DRIVE' ? (
                                <button
                                  type="button"
                                  onClick={() => handleDownloadCloudBackupFile(b.cloudFileId!, b.filename)}
                                  className="w-24 shrink-0 py-1.5 px-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 font-bold rounded-xl text-[11px] transition flex items-center justify-center gap-1.5 cursor-pointer"
                                  title="Download cloud backup snapshot JSON to PC"
                                >
                                  <Download className="w-3.5 h-3.5" />
                                  <span>Download</span>
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => handleDownloadBackupFile(b.filename)}
                                  disabled={downloadingFile === b.filename}
                                  className="w-24 shrink-0 py-1.5 px-2 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 font-bold rounded-xl text-[11px] transition flex items-center justify-center gap-1.5 cursor-pointer"
                                  title="Download backup snapshot file to PC"
                                >
                                  {downloadingFile === b.filename ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin text-pink-500" />
                                  ) : (
                                    <Download className="w-3.5 h-3.5" />
                                  )}
                                  <span>{downloadingFile === b.filename ? 'Saving...' : 'Download'}</span>
                                </button>
                              )}

                              {/* Slot 3: Google Drive External Link (Fixed w-20) */}
                              {b.cloudWebLink ? (
                                <a
                                  href={b.cloudWebLink}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="w-20 shrink-0 py-1.5 px-2 bg-blue-50 hover:bg-blue-100 dark:bg-blue-950/50 dark:text-blue-300 text-blue-600 font-bold rounded-xl text-[11px] transition flex items-center justify-center gap-1"
                                  title="Open this backup file in Google Drive web interface"
                                >
                                  <span>Drive</span>
                                  <ExternalLink className="w-3 h-3" />
                                </a>
                              ) : (
                                <div className="w-20 shrink-0 flex items-center justify-center text-slate-300 dark:text-slate-700 text-xs font-mono select-none" title="Local only — not in cloud">
                                  —
                                </div>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

          </div>

          {/* GOOGLE OAUTH CREDENTIALS SETUP MODAL */}
          {isCredentialsModalOpen && (
            <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center z-50 p-4 select-none">
              <div className="bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-lg p-6 space-y-4 animate-in fade-in zoom-in duration-150 text-xs">
                <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
                  <div className="flex items-center space-x-2.5">
                    <div className="w-9 h-9 rounded-2xl bg-blue-600 text-white flex items-center justify-center shadow-md shadow-blue-500/20">
                      <KeyRound className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="font-bold text-sm text-slate-800 dark:text-white">
                        Google Cloud OAuth 2.0 Setup (100% Free)
                      </h3>
                      <p className="text-[11px] text-slate-400">
                        Link your Google Cloud Project to enable Google Drive Cloud Backups
                      </p>
                    </div>
                  </div>
                  <button
                    onClick={() => setIsCredentialsModalOpen(false)}
                    className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-xl transition cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* 2-Minute Setup Checklist */}
                <div className="p-3.5 bg-blue-50 dark:bg-blue-950/40 rounded-2xl border border-blue-200 dark:border-blue-900/40 space-y-2 text-[11px] text-slate-700 dark:text-slate-300">
                  <span className="font-bold text-blue-700 dark:text-blue-300 flex items-center gap-1.5 text-xs">
                    📋 Quick 2-Minute Google Cloud Guide:
                  </span>
                  <ol className="list-decimal list-inside space-y-1 pl-1 leading-relaxed">
                    <li>Go to <a href="https://console.cloud.google.com" target="_blank" rel="noreferrer" className="text-blue-600 font-bold underline">Google Cloud Console</a> & create a free project.</li>
                    <li>Enable <b>Google Drive API</b> in <b>APIs & Services → Library</b>.</li>
                    <li>In <b>Credentials</b> → Click <b>Create Credentials → OAuth Client ID</b>.</li>
                    <li>Set Application Type to <b>Web application</b>.</li>
                    <li>Add Authorized Redirect URI:
                      <div className="mt-1 flex items-center space-x-1.5">
                        <code className="px-2 py-1 bg-white dark:bg-slate-800 border rounded-lg font-mono text-[10px] text-blue-600 select-all">
                          {`${API_BASE_URL.replace(/\/api\/v1\/?$/, '').replace('127.0.0.1', 'localhost')}/api/v1/google-drive/callback`}
                        </code>
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard.writeText(`${API_BASE_URL.replace(/\/api\/v1\/?$/, '').replace('127.0.0.1', 'localhost')}/api/v1/google-drive/callback`);
                            alert('Copied redirect URI to clipboard!');
                          }}
                          className="px-2 py-1 bg-blue-600 text-white rounded-lg font-bold text-[10px] cursor-pointer"
                        >
                          Copy
                        </button>
                      </div>
                    </li>
                    <li>Copy your <b>Client ID</b> and <b>Client Secret</b> and paste below:</li>
                  </ol>
                </div>

                {/* Form Inputs */}
                <form onSubmit={handleSaveGoogleCredentials} className="space-y-3 pt-1">
                  <div>
                    <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                      Google Client ID: <span className="text-rose-500">*</span>
                    </label>
                    <div className="relative flex items-center">
                      <input
                        type={showClientId ? "text" : "password"}
                        value={customClientId}
                        onChange={(e) => setCustomClientId(e.target.value)}
                        placeholder="e.g. 123456789-xxxxxxxx.apps.googleusercontent.com"
                        className="w-full pl-3.5 pr-10 py-2.5 bg-slate-50 dark:bg-slate-800 border rounded-xl font-mono text-xs text-slate-800 dark:text-white focus:outline-none focus:border-blue-500"
                        required
                      />
                      <button
                        type="button"
                        onClick={() => setShowClientId(!showClientId)}
                        className="absolute right-2.5 p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition cursor-pointer"
                        title={showClientId ? "Hide Client ID" : "Show Client ID"}
                      >
                        {showClientId ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                      Google Client Secret: <span className="text-slate-400 font-normal">(Optional / if provided)</span>
                    </label>
                    <div className="relative flex items-center">
                      <input
                        type={showClientSecret ? "text" : "password"}
                        value={customClientSecret}
                        onChange={(e) => setCustomClientSecret(e.target.value)}
                        placeholder="e.g. GOCSPX-xxxxxxxxxxxxxxxx"
                        className="w-full pl-3.5 pr-10 py-2.5 bg-slate-50 dark:bg-slate-800 border rounded-xl font-mono text-xs text-slate-800 dark:text-white focus:outline-none focus:border-blue-500"
                      />
                      <button
                        type="button"
                        onClick={() => setShowClientSecret(!showClientSecret)}
                        className="absolute right-2.5 p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition cursor-pointer"
                        title={showClientSecret ? "Hide Client Secret" : "Show Client Secret"}
                      >
                        {showClientSecret ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center justify-end space-x-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <button
                      type="button"
                      onClick={() => setIsCredentialsModalOpen(false)}
                      className="px-4 py-2 border rounded-xl font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-50 cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={isSavingCredentials}
                      className="px-5 py-2 bg-blue-600 hover:bg-blue-500 text-white font-bold rounded-xl shadow-md shadow-blue-500/20 cursor-pointer transition flex items-center gap-1.5"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>{isSavingCredentials ? 'Saving...' : 'Save & Enable Google Drive'}</span>
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 6: 50-YEAR LONGEVITY & DATABASE */}
      {activeTab === 'DATABASE' && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs space-y-4">
            <div className="flex items-center justify-between border-b pb-3">
              <div>
                <h2 className="font-bold text-sm text-slate-800 dark:text-white flex items-center gap-2">
                  <Database className="w-4 h-4 text-pink-500" />
                  50-Year Longevity & 10 Lakhs Scale Engine
                </h2>
                <p className="text-xs text-slate-400">
                  On-demand benchmark of database storage, barcode capacity, and multi-decade longevity without background lag.
                </p>
              </div>

              <button
                type="button"
                onClick={handleFetchLongevityAudit}
                disabled={isFetchingLongevity}
                className="px-4 py-2 rounded-xl bg-pink-600 hover:bg-pink-500 text-white font-bold text-xs flex items-center space-x-1.5 shadow-sm active:scale-95 transition-all cursor-pointer disabled:opacity-50"
              >
                <Zap className={`w-3.5 h-3.5 ${isFetchingLongevity ? 'animate-spin' : 'text-amber-300'}`} />
                <span>{isFetchingLongevity ? 'Auditing Database...' : 'Fetch System Statistics'}</span>
              </button>
            </div>

            {longevityAudit ? (
              <div className="grid grid-cols-4 gap-3 text-xs">
                <div className="p-3 bg-pink-50/50 dark:bg-pink-950/20 rounded-xl border border-pink-200 dark:border-pink-900/40">
                  <span className="text-pink-600 dark:text-pink-300 block text-[10px] font-bold uppercase">Barcodes Generated</span>
                  <span className="text-lg font-black font-mono text-pink-700 dark:text-pink-200">
                    {longevityAudit.total_barcodes_generated ?? longevityAudit.current_product_count ?? 0}
                  </span>
                </div>
                <div className="p-3 bg-slate-50 dark:bg-slate-800/50 rounded-xl border">
                  <span className="text-slate-400 block text-[10px] font-bold uppercase">Catalog Products</span>
                  <span className="text-lg font-black font-mono text-slate-800 dark:text-white">
                    {longevityAudit.current_product_count ?? 0} SKUs
                  </span>
                </div>
                <div className="p-3 bg-slate-50 dark:bg-slate-800/50 rounded-xl border">
                  <span className="text-slate-400 block text-[10px] font-bold uppercase">Total Invoices</span>
                  <span className="text-lg font-black font-mono text-slate-800 dark:text-white">
                    {longevityAudit.current_invoice_count ?? 0} Bills
                  </span>
                </div>
                <div className="p-3 bg-slate-50 dark:bg-slate-800/50 rounded-xl border">
                  <span className="text-slate-400 block text-[10px] font-bold uppercase">Customers (Khata)</span>
                  <span className="text-lg font-black font-mono text-slate-800 dark:text-white">
                    {longevityAudit.current_customer_count ?? 0} Accounts
                  </span>
                </div>
                <div className="p-3 bg-slate-50 dark:bg-slate-800/50 rounded-xl border">
                  <span className="text-slate-400 block text-[10px] font-bold uppercase">Database Storage</span>
                  <span className="text-lg font-black font-mono text-slate-800 dark:text-white">
                    {longevityAudit.current_database_size_mb ?? 1.2} MB
                  </span>
                </div>
                <div className="p-3 bg-slate-50 dark:bg-slate-800/50 rounded-xl border">
                  <span className="text-slate-400 block text-[10px] font-bold uppercase">50-Year Projected DB Size</span>
                  <span className="text-lg font-black font-mono text-emerald-600">
                    ~{longevityAudit.projected_50_year_size_gb} GB
                  </span>
                </div>
                <div className="p-3 bg-slate-50 dark:bg-slate-800/50 rounded-xl border">
                  <span className="text-slate-400 block text-[10px] font-bold uppercase">Scale Capacity</span>
                  <span className="text-xs font-bold text-pink-600 block mt-1">
                    10,000,000+ Products
                  </span>
                </div>
                <div className="p-3 bg-emerald-50/50 dark:bg-emerald-950/20 rounded-xl border border-emerald-200 dark:border-emerald-900/40">
                  <span className="text-emerald-600 dark:text-emerald-300 block text-[10px] font-bold uppercase">Longevity Status</span>
                  <span className="text-xs font-black text-emerald-700 dark:text-emerald-300 block mt-1">
                    {longevityAudit.status ?? '50+ Years Ready'}
                  </span>
                </div>
              </div>
            ) : (
              <div className="p-6 bg-slate-50 dark:bg-slate-800/40 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 text-center space-y-2">
                <p className="text-xs font-bold text-slate-600 dark:text-slate-300">
                  Statistics are loaded on-demand to guarantee 0ms UI overhead during regular sales operations.
                </p>
                <p className="text-[11px] text-slate-400">
                  Click the <strong>"Fetch System Statistics"</strong> button above to calculate exact catalog barcodes, invoice volume, and 50-year longevity storage metrics.
                </p>
              </div>
            )}

            {/* Explanation of VACUUM ANALYZE & Barcode Integrity */}
            <div className="p-4 bg-blue-50 dark:bg-blue-950/30 rounded-2xl border border-blue-200 dark:border-blue-900/40 text-xs space-y-1.5">
              <div className="font-bold text-blue-900 dark:text-blue-200 flex items-center gap-1.5">
                <Info className="w-4 h-4 text-blue-600" />
                What happens when you click "Optimize 10-Lakhs Search Indexes (VACUUM ANALYZE)"?
              </div>
              <p className="text-blue-800/90 dark:text-blue-300">
                1. <strong>Barcodes & Data are 100% Untouched:</strong> Index optimization will <strong>NEVER</strong> change, rewrite, or regenerate any product barcodes, SKUs, sales bills, or customer records.
              </p>
              <p className="text-blue-800/90 dark:text-blue-300">
                2. <strong>Speed Maintenance:</strong> It instructs PostgreSQL to defragment memory space and update internal B-Tree search trees so 10-lakh item searches return in &lt;10 milliseconds.
              </p>
            </div>

            {optimizeMsg && <div className="p-2.5 rounded-xl bg-emerald-50 text-emerald-800 font-bold text-xs border border-emerald-200">{optimizeMsg}</div>}

            <div className="pt-2">
              <button
                type="button"
                onClick={handleOptimizeDatabase}
                disabled={isOptimizing}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-bold text-xs flex items-center space-x-1.5 shadow-sm"
              >
                <Zap className="w-3.5 h-3.5 text-amber-400" />
                <span>{isOptimizing ? 'Optimizing Indexes...' : 'Optimize 10-Lakhs Search Indexes (VACUUM ANALYZE)'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TAB 7: DATA CLEANUP & HISTORICAL RANGE PURGE */}
      {activeTab === 'CLEANUP' && (
        <div className="space-y-6">
          {/* 1. HISTORICAL DATE-RANGE PURGE CARD (FIRST) */}
          <div className="bg-white dark:bg-slate-900 p-6 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-xs space-y-5">
            <div className="flex items-center space-x-3 border-b border-slate-100 dark:border-slate-800 pb-4">
              <div className="w-10 h-10 rounded-2xl bg-amber-100 dark:bg-amber-950 text-amber-600 flex items-center justify-center font-bold">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  Historical Records Purge & Disk Space Reclaim
                </h2>
                <p className="text-xs text-slate-500">
                  Safely delete expired bills or expenses from past years (e.g. 2020 to 2023) to clear disk storage. Products, inventory stock, and customer khata balances are <strong>never</strong> deleted.
                </p>
              </div>
            </div>

            {/* Warning Alert */}
            <div className="p-4 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 rounded-2xl text-xs space-y-1">
              <div className="font-bold text-amber-900 dark:text-amber-200 flex items-center gap-1.5">
                <AlertCircle className="w-4 h-4 text-amber-600" />
                Important Safety Information
              </div>
              <p className="text-amber-800/90 dark:text-amber-300">
                • Before purging, we recommend exporting a full JSON backup from the <strong>Backup & Restore</strong> tab.
              </p>
              <p className="text-amber-800/90 dark:text-amber-300">
                • Only invoices/expenses strictly within the selected date range will be purged.
              </p>
            </div>

            {/* Purge Form */}
            <div className="grid grid-cols-3 gap-4 text-xs">
              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Select Records to Purge
                </label>
                <select
                  value={purgeType}
                  onChange={(e) => setPurgeType(e.target.value as any)}
                  className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800 border rounded-xl font-bold"
                >
                  <option value="INVOICES">📄 Sales Invoices / Bills Only</option>
                  <option value="EXPENSES">💸 Expenses Logs Only</option>
                  <option value="BOTH">💥 Both Bills & Expenses</option>
                </select>
              </div>

              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Start Date (From)
                </label>
                <input
                  type="date"
                  value={purgeStartDate}
                  onChange={(e) => setPurgeStartDate(e.target.value)}
                  className="w-full px-3.5 py-2 bg-slate-50 dark:bg-slate-800 border rounded-xl font-mono"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  End Date (To)
                </label>
                <input
                  type="date"
                  value={purgeEndDate}
                  onChange={(e) => setPurgeEndDate(e.target.value)}
                  className="w-full px-3.5 py-2 bg-slate-50 dark:bg-slate-800 border rounded-xl font-mono"
                />
              </div>
            </div>

            {/* Confirmation Input */}
            <div className="p-4 bg-rose-50/50 dark:bg-rose-950/20 rounded-2xl border border-rose-200 dark:border-rose-900/40 space-y-3">
              <label className="block text-xs font-bold text-rose-900 dark:text-rose-200">
                Security Confirmation: Type <span className="font-mono bg-rose-200 dark:bg-rose-900 px-1.5 py-0.5 rounded text-rose-900 dark:text-rose-100">DELETE</span> below to authorize:
              </label>
              <div className="flex items-center space-x-3">
                <input
                  type="text"
                  value={purgeConfirmText}
                  onChange={(e) => setPurgeConfirmText(e.target.value)}
                  placeholder="Type DELETE to confirm"
                  className="w-64 px-3.5 py-2 bg-white dark:bg-slate-900 border-2 border-rose-300 dark:border-rose-800 rounded-xl font-mono font-bold text-xs uppercase"
                />
                <button
                  type="button"
                  onClick={async () => {
                    if (purgeConfirmText.trim().toUpperCase() !== 'DELETE') {
                      alert('Please type DELETE in the confirmation box to authorize data purging.');
                      return;
                    }
                    if (!window.confirm(`FINAL WARNING: This will permanently erase ${purgeType} between ${purgeStartDate} and ${purgeEndDate}. This action CANNOT be undone. Proceed?`)) {
                      return;
                    }

                    setIsPurging(true);
                    setPurgeResult(null);
                    try {
                      const res = await api.post('/settings/purge-data', {
                        purge_type: purgeType,
                        start_date: purgeStartDate,
                        end_date: purgeEndDate,
                        confirmation: purgeConfirmText.trim().toUpperCase()
                      }, { timeout: 180000 });
                      setPurgeResult(res.data.message);
                      setPurgeConfirmText('');
                      alert(res.data.message);
                    } catch (err: any) {
                      alert(err.response?.data?.detail || 'Failed to purge data. Please check connection and retry.');
                    } finally {
                      setIsPurging(false);
                    }
                  }}
                  disabled={isPurging || purgeConfirmText.trim().toUpperCase() !== 'DELETE'}
                  className="px-6 py-2.5 bg-rose-600 hover:bg-rose-500 disabled:opacity-40 text-white font-bold text-xs rounded-xl shadow-md shadow-rose-600/30 flex items-center space-x-2 transition-all active:scale-95 cursor-pointer"
                >
                  {isPurging ? (
                    <Loader2 className="w-4 h-4 animate-spin text-white" />
                  ) : (
                    <Trash2 className="w-4 h-4" />
                  )}
                  <span>{isPurging ? 'Purging Records...' : `Purge Range (${purgeStartDate} to ${purgeEndDate})`}</span>
                </button>
              </div>
            </div>

            {purgeResult && (
              <div className="p-3 bg-emerald-50 text-emerald-800 font-bold text-xs rounded-xl border border-emerald-200">
                {purgeResult}
              </div>
            )}
          </div>

          {/* 2. FACTORY RESET & CLEAR ALL TEST DATA CARD (SECOND) */}
          <div className="bg-white dark:bg-slate-900 p-6 rounded-3xl border-2 border-rose-300 dark:border-rose-900/60 shadow-lg space-y-5">
            <div className="flex items-center justify-between border-b border-rose-100 dark:border-rose-900/30 pb-4">
              <div className="flex items-center space-x-3">
                <div className="w-12 h-12 rounded-2xl bg-rose-600 text-white flex items-center justify-center font-bold shadow-md shadow-rose-600/30">
                  <ShieldCheck className="w-6 h-6" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-base font-black text-slate-900 dark:text-white">
                      Clear All Test Data / Factory Reset
                    </h2>
                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300 uppercase tracking-wide border border-rose-200">
                      🔒 21-Word Security Protocol
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Wipes all test data (inventory products, sales bills, purchases, expenses, customers, barcodes, damaged stock, whatsapp logs) for official shop launch.
                  </p>
                </div>
              </div>
            </div>

            {/* Safety & Barcode Guarantees */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              <div className="p-3.5 bg-emerald-50/60 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-900/40 rounded-2xl space-y-1">
                <div className="font-bold text-emerald-900 dark:text-emerald-200 flex items-center gap-1.5">
                  <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>100% Barcode Reuse Guarantee</span>
                </div>
                <p className="text-[11px] text-emerald-800 dark:text-emerald-300">
                  Once test data is cleared, all previously created or scanned product barcodes are completely freed up and can be reused from scratch for your real store products.
                </p>
              </div>

              <div className="p-3.5 bg-blue-50/60 dark:bg-blue-950/20 border border-blue-200 dark:border-blue-900/40 rounded-2xl space-y-1">
                <div className="font-bold text-blue-900 dark:text-blue-200 flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-blue-600 shrink-0" />
                  <span>Permanent Master Key & Admin Protection</span>
                </div>
                <p className="text-[11px] text-blue-800 dark:text-blue-300">
                  The lifetime master authorization key file is saved in your project folder as <code className="font-mono bg-blue-100 dark:bg-blue-900/50 px-1 py-0.5 rounded text-[10px]">dolly_pos_master_security_key.txt</code>. Owner accounts & Store Settings are never deleted.
                </p>
              </div>
            </div>

            {/* Authorization Methods: Upload File OR Type 21 Words */}
            <div className="p-4 bg-slate-50 dark:bg-slate-800/60 rounded-2xl border border-slate-200 dark:border-slate-700 space-y-4 text-xs">
              <h3 className="font-black text-slate-800 dark:text-white text-xs uppercase tracking-wider flex items-center gap-1.5">
                <KeyRound className="w-4 h-4 text-pink-500" />
                Authorize Factory Reset (Choose Method A or B)
              </h3>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Method A: Upload File */}
                <div className="p-3.5 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 space-y-2.5 flex flex-col justify-between">
                  <div className="space-y-1">
                    <span className="font-bold text-slate-700 dark:text-slate-300 block">
                      Method A: Upload Master Key File (.txt)
                    </span>
                    <p className="text-slate-400 text-[11px]">
                      Upload <code className="font-mono bg-slate-100 dark:bg-slate-800 px-1 py-0.5 rounded">dolly_pos_master_security_key.txt</code> from your project folder:
                    </p>
                  </div>

                  <input
                    ref={purgeFileInputRef}
                    type="file"
                    accept=".txt"
                    onChange={handlePurgeFileSelect}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => purgeFileInputRef.current?.click()}
                    className={`w-full py-2.5 px-3 border-2 border-dashed rounded-xl font-bold text-xs flex items-center justify-center space-x-1.5 transition-all ${
                      purgeKeyFile
                        ? 'border-emerald-500 bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                        : 'border-slate-300 dark:border-slate-600 hover:border-pink-500 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    <Upload className="w-4 h-4" />
                    <span>{purgeKeyFile ? `✓ Loaded: ${purgeKeyFile.name}` : 'Select dolly_pos_master_security_key.txt'}</span>
                  </button>
                </div>

                {/* Method B: Paste 21 Words */}
                <div className="p-3.5 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 space-y-2 flex flex-col justify-between">
                  <div className="space-y-1">
                    <span className="font-bold text-slate-700 dark:text-slate-300 block">
                      Method B: Paste 21 Words in Sequence
                    </span>
                    <p className="text-slate-400 text-[11px]">
                      Or paste the 21 words directly from your security key:
                    </p>
                  </div>

                  <textarea
                    rows={2}
                    value={purgeKeyTextPreview || ''}
                    onChange={(e) => setPurgeKeyTextPreview(e.target.value)}
                    placeholder="e.g. DOLLY POS RETAIL SHIELD MATRIX SUMMIT BEACON VECTOR..."
                    className="w-full px-2.5 py-1.5 bg-slate-50 dark:bg-slate-800 border rounded-xl font-mono text-[11px] uppercase resize-none font-bold"
                  />
                </div>
              </div>

              {/* Wipe Action Button */}
              <div className="flex items-center justify-between pt-2 border-t border-slate-200 dark:border-slate-700">
                <div className="text-[11px] text-slate-500">
                  {purgeKeyTextPreview ? (
                    <span className="text-emerald-600 font-bold">✓ 21-Word Security Authorization Key is loaded.</span>
                  ) : (
                    <span className="text-slate-400">Load the master key file or paste the 21 words above to enable data wipe.</span>
                  )}
                </div>

                <button
                  type="button"
                  onClick={handleFactoryPurgeWipe}
                  disabled={isWipingTestData || !purgeKeyTextPreview}
                  className="px-6 py-2.5 bg-rose-600 hover:bg-rose-500 disabled:opacity-40 text-white font-black text-xs rounded-xl shadow-lg shadow-rose-600/30 flex items-center space-x-2 transition-all active:scale-95 whitespace-nowrap"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>{isWipingTestData ? 'Wiping All Test Records...' : 'Execute Factory Reset & Wipe All Test Data'}</span>
                </button>
              </div>
            </div>

            {factoryPurgeResult && (
              <div className="p-3.5 bg-emerald-50 text-emerald-800 font-bold text-xs rounded-2xl border border-emerald-200 flex items-center space-x-2 animate-in fade-in">
                <Check className="w-4 h-4 text-emerald-600 flex-shrink-0" />
                <span>{factoryPurgeResult}</span>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 8: MOBILE COMPANION APP CONNECT */}
      {activeTab === 'MOBILE' && (
        <div className="space-y-6 animate-in fade-in">
          {/* Header Card */}
          <div className="bg-gradient-to-r from-pink-600 to-rose-700 p-6 rounded-3xl text-white shadow-xl flex flex-col md:flex-row items-center justify-between gap-4">
            <div className="space-y-2 text-center md:text-left">
              <div className="inline-flex items-center space-x-2 bg-white/20 backdrop-blur-md px-3 py-1 rounded-full text-xs font-bold tracking-wider uppercase">
                <Smartphone className="w-3.5 h-3.5 text-white" />
                <span>Multi-Device Synchronization</span>
              </div>
              <h2 className="text-2xl font-black tracking-tight">Mobile Companion Setup</h2>
              <p className="text-pink-100 text-xs max-w-xl">
                Monitor your store live from your smartphone. View real-time sales, export Excel & PDF reports with custom dates, send 1-click WhatsApp payment reminders, and check inventory.
              </p>
            </div>
            <div className="bg-white/10 backdrop-blur-md p-4 rounded-2xl border border-white/20 text-center min-w-[180px]">
              <div className="flex items-center justify-center space-x-2 text-emerald-300 font-bold text-xs mb-1">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse"></span>
                <span>API Server Active</span>
              </div>
              <p className="text-[11px] text-pink-100 font-mono">
                {mobileNetworkInfo ? `${mobileNetworkInfo.local_ip}:${mobileNetworkInfo.port}` : 'Checking...'}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* CARD 1: STORE ACCESS TOKEN & QR CODE PAIRING */}
            <div className="bg-white dark:bg-slate-900 p-6 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col items-center text-center space-y-4">
              <div className="flex items-center space-x-2 text-slate-800 dark:text-white font-extrabold text-base">
                <QrCode className="w-5 h-5 text-pink-600" />
                <span>Store Access Token & Quick Pairing</span>
              </div>
              <p className="text-xs text-slate-500 max-w-sm">
                Open the <strong>Dolly POS Mobile App</strong>, enter this <strong>Store Access Token</strong> or scan the QR code to connect 24/7.
              </p>

              {/* Dynamic QR Code Box */}
              <div className="p-4 bg-slate-50 dark:bg-slate-800 rounded-3xl border border-slate-200 dark:border-slate-700 shadow-inner flex flex-col items-center">
                {cloudSyncInfo?.store_token || mobileNetworkInfo ? (
                  <img
                    src={`https://api.qrserver.com/v1/create-qr-code/?size=190x190&margin=8&data=${encodeURIComponent(
                      cloudSyncInfo?.qr_pairing_string || cloudSyncInfo?.store_token || mobileNetworkInfo?.api_base_url || 'DLY-STORE'
                    )}`}
                    alt="Pairing QR Code"
                    className="w-48 h-48 rounded-xl bg-white p-2 shadow-sm"
                  />
                ) : (
                  <div className="w-48 h-48 flex items-center justify-center text-slate-400 text-xs">
                    <Loader2 className="w-6 h-6 animate-spin text-pink-500" />
                  </div>
                )}
                <div className="mt-3 text-xs font-black text-pink-600 dark:text-pink-400 tracking-wider">
                  TOKEN: <span className="font-mono text-sm bg-pink-50 dark:bg-pink-950/50 px-2 py-0.5 rounded-lg border border-pink-200 dark:border-pink-800">{cloudSyncInfo?.store_token || 'Generating...'}</span>
                </div>
              </div>

              {/* One-Click Copy Store Token */}
              <div className="w-full space-y-2 pt-2">
                <label className="text-xs font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider block">
                  Store Access Token:
                </label>
                <div className="flex items-center space-x-2">
                  <input
                    type="text"
                    readOnly
                    value={cloudSyncInfo?.store_token || 'Loading token...'}
                    className="flex-1 px-3.5 py-2.5 text-sm font-black font-mono tracking-wider bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-800 dark:text-slate-200 select-all text-center"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const textToCopy = cloudSyncInfo?.store_token || '';
                      if (textToCopy) {
                        navigator.clipboard.writeText(textToCopy);
                        setCopyCodeSuccess(true);
                        setTimeout(() => setCopyCodeSuccess(false), 2500);
                      }
                    }}
                    className="px-4 py-2.5 bg-pink-600 hover:bg-pink-500 text-white rounded-xl text-xs font-bold flex items-center space-x-1.5 transition-all shadow-sm active:scale-95"
                  >
                    {copyCodeSuccess ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                    <span>{copyCodeSuccess ? 'Copied!' : 'Copy Token'}</span>
                  </button>
                </div>
              </div>
            </div>

            {/* CARD 2: 24/7 CLOUD HUB SYNC STATUS & CONTROLS */}
            <div className="space-y-6">
              <div className="bg-white dark:bg-slate-900 p-6 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center space-x-2 text-slate-800 dark:text-white font-extrabold text-base">
                    <Cloud className="w-5 h-5 text-indigo-600" />
                    <span>24/7 Cloud Hub Sync</span>
                  </div>
                  <div className={`flex items-center space-x-1.5 px-3 py-1 rounded-full text-xs font-bold ${
                    cloudSyncInfo?.cloud_sync_status === 'SUCCESS' 
                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'
                      : cloudSyncInfo?.cloud_sync_status === 'ERROR'
                      ? 'bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800'
                      : cloudSyncInfo?.cloud_sync_status === 'OFFLINE'
                      ? 'bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800'
                      : 'bg-slate-100 text-slate-700 border border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
                  }`}>
                    <span className={`w-2 h-2 rounded-full ${
                      cloudSyncInfo?.cloud_sync_status === 'SUCCESS' ? 'bg-emerald-500 animate-pulse'
                      : cloudSyncInfo?.cloud_sync_status === 'ERROR' ? 'bg-rose-500'
                      : cloudSyncInfo?.cloud_sync_status === 'OFFLINE' ? 'bg-amber-500'
                      : 'bg-slate-400'
                    }`}></span>
                    <span>
                      {cloudSyncInfo?.cloud_sync_status === 'SUCCESS' ? 'Live & Synced'
                      : cloudSyncInfo?.cloud_sync_status === 'ERROR' ? 'Sync Error (404 / Unreachable)'
                      : cloudSyncInfo?.cloud_sync_status === 'OFFLINE' ? 'Cloud Unreachable'
                      : 'Ready / Standby'}
                    </span>
                  </div>
                </div>

                <p className="text-xs text-slate-500 leading-relaxed">
                  Your store automatically syncs sales summaries, profits, and stock counts to the 24/7 Cloud Hub every 30 seconds. Your mobile app can view today's reports even when this laptop is closed or turned off at night.
                </p>

                {/* Last Sync Info & Manual Trigger */}
                <div className="p-4 bg-slate-50 dark:bg-slate-800/60 rounded-2xl border border-slate-200 dark:border-slate-700 flex items-center justify-between">
                  <div>
                    <div className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Last Cloud Sync</div>
                    <div className="text-xs font-mono font-bold text-slate-700 dark:text-slate-200">
                      {cloudSyncInfo?.last_cloud_sync_at 
                        ? (() => {
                            const raw = cloudSyncInfo.last_cloud_sync_at;
                            const utcStr = raw.endsWith('Z') || raw.includes('+') ? raw : `${raw}Z`;
                            return new Date(utcStr).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true });
                          })()
                        : 'Never synced'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleTriggerSyncNow}
                    disabled={isSyncingHub}
                    className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white rounded-xl text-xs font-bold flex items-center space-x-1.5 transition-all shadow-sm active:scale-95"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isSyncingHub ? 'animate-spin' : ''}`} />
                    <span>{isSyncingHub ? 'Syncing...' : 'Sync Now'}</span>
                  </button>
                </div>

                {syncStatusMsg && (
                  <div className="p-3 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 font-bold text-xs rounded-xl border border-indigo-200 dark:border-indigo-800 flex items-center space-x-2 animate-in fade-in">
                    <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
                    <span>{syncStatusMsg}</span>
                  </div>
                )}

                {cloudSyncInfo?.cloud_sync_error && (
                  <div className="p-3 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 font-medium text-xs rounded-xl border border-rose-200 dark:border-rose-800 flex items-start space-x-2">
                    <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
                    <div className="space-y-0.5">
                      <span className="font-bold">Sync Issue: </span>
                      <span>{cloudSyncInfo.cloud_sync_error}</span>
                    </div>
                  </div>
                )}

                {/* Cloud Hub Endpoint (Configurable per Store Owner) */}
                <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-700/60">
                  <div className="flex items-center justify-between">
                    <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300 block">
                      Cloud Hub Server URL (Independent Per Store):
                    </label>
                    <button
                      type="button"
                      onClick={handleResetDefaultHubUrl}
                      className="text-[10px] text-indigo-600 dark:text-indigo-400 hover:underline font-bold"
                    >
                      Reset Default
                    </button>
                  </div>
                  <div className="flex items-center space-x-2">
                    <input
                      type="text"
                      value={cloudHubUrlInput}
                      onChange={(e) => {
                        setCloudHubUrlInput(e.target.value);
                        setTestHubResult(null);
                      }}
                      placeholder="https://store1-hub.onrender.com"
                      className="flex-1 px-3 py-2 text-xs font-mono bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                    <button
                      type="button"
                      onClick={handleTestCloudHubConnection}
                      disabled={isTestingHub}
                      className="px-3 py-2 bg-slate-700 hover:bg-slate-600 disabled:opacity-50 text-white rounded-xl text-xs font-bold flex items-center space-x-1 transition-all shadow-sm active:scale-95 whitespace-nowrap"
                    >
                      <Zap className={`w-3.5 h-3.5 text-amber-400 ${isTestingHub ? 'animate-pulse' : ''}`} />
                      <span>{isTestingHub ? 'Pinging...' : 'Test Ping'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveCloudHubUrl}
                      disabled={isSavingHubUrl}
                      className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white rounded-xl text-xs font-bold flex items-center space-x-1.5 transition-all shadow-sm active:scale-95 whitespace-nowrap"
                    >
                      {saveHubSuccess ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-white" />
                          <span>Saved!</span>
                        </>
                      ) : (
                        <>
                          <Save className="w-3.5 h-3.5" />
                          <span>{isSavingHubUrl ? 'Saving...' : 'Save URL'}</span>
                        </>
                      )}
                    </button>
                  </div>

                  {testHubResult && (
                    <div className={`p-3 rounded-xl border text-xs flex items-center space-x-2 animate-in fade-in ${
                      testHubResult.status === 'online'
                        ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200 border-emerald-300 dark:border-emerald-800'
                        : 'bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-200 border-rose-300 dark:border-rose-800'
                    }`}>
                      {testHubResult.status === 'online' ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0" />
                      ) : (
                        <AlertCircle className="w-4 h-4 text-rose-600 flex-shrink-0" />
                      )}
                      <div className="flex-1 font-bold">
                        {testHubResult.message}
                      </div>
                    </div>
                  )}

                  <p className="text-[10px] text-slate-500 leading-normal">
                    Each store owner can independently host their own Cloud Hub (on Render, Railway, or VPS) and point this laptop here. Click "Test Ping" to confirm your cloud server is online before syncing.
                  </p>
                </div>
              </div>

              {/* Multi-Device Support & Zero Slowdown Guarantee */}
              <div className="bg-slate-50 dark:bg-slate-800/60 p-6 rounded-3xl border border-slate-200 dark:border-slate-700 space-y-3">
                <div className="flex items-center space-x-2 text-slate-800 dark:text-white font-bold text-sm">
                  <ShieldCheck className="w-4 h-4 text-emerald-600" />
                  <span>Zero POS Counter Slowdown Guarantee</span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  Mobile requests query the Cloud Hub directly and never touch your laptop's local database during billing. Even with multiple phones refreshing continuously, counter billing speed is 100% unaffected.
                </p>
                <div className="grid grid-cols-2 gap-2 pt-2 text-[11px] font-bold text-slate-700 dark:text-slate-300">
                  <div className="flex items-center space-x-1.5 bg-white dark:bg-slate-800 p-2 rounded-xl border border-slate-200 dark:border-slate-700">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                    <span>Works When Laptop is OFF</span>
                  </div>
                  <div className="flex items-center space-x-1.5 bg-white dark:bg-slate-800 p-2 rounded-xl border border-slate-200 dark:border-slate-700">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                    <span>No .bat Tunnels Needed</span>
                  </div>
                  <div className="flex items-center space-x-1.5 bg-white dark:bg-slate-800 p-2 rounded-xl border border-slate-200 dark:border-slate-700">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                    <span>Multi-Store Switcher</span>
                  </div>
                  <div className="flex items-center space-x-1.5 bg-white dark:bg-slate-800 p-2 rounded-xl border border-slate-200 dark:border-slate-700">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                    <span>Instant Token Pairing</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
