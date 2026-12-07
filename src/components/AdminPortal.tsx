/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo, useRef } from 'react';
import { 
  FolderLock, 
  Users, 
  Layers, 
  Droplet, 
  BookOpen, 
  Activity, 
  FileSpreadsheet, 
  TrendingUp, 
  Sliders, 
  CheckCircle, 
  XCircle,
  AlertCircle,
  Plus,
  Trash2,
  Edit2,
  RefreshCw,
  LogOut,
  SlidersHorizontal,
  Route,
  UserCheck,
  CheckCheck,
  Building,
  AlertTriangle,
  ExternalLink,
  Globe,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  UserPlus,
  MapPin,
  Camera,
  CreditCard,
  ShieldCheck,
  ShieldAlert,
  Download,
  Eye,
  EyeOff,
  Lock,
  Cpu,
  X,
  Printer,
  Search,
  Send,
  FileText,
  ReceiptText,
  Check,
  Copy,
  Menu,
  Filter,
  RotateCcw,
  ArrowUpDown,
  Calendar,
  Clock,
  Mail,
  Phone,
  UserX,
  BadgeCheck,
  Gauge,
  Tag,
  Edit3,
  Receipt,
  Home,
  AlertOctagon,
  Zap,
  MessageSquare,
  Smartphone,
  Bell,
  Wrench,
  ArrowLeft,
  Settings
} from 'lucide-react';
import { mockDb } from '../mockDb';
import { User, Barangay, Consumer, MeterReader, WaterMeter, MeterReading, RouteAssignment, Announcement, AuditLog, ConsumerReport, WaterMeterInstallationRequest, MobileBridgeStatus } from '../types';
import { 
  scanAndUpdateAccounts, 
  evaluateAccountGracePeriod,
  getScannerStatus, 
  subscribeToScanner, 
  ScannerStatus,
  grantAccountExtension,
  disconnectAccount,
  reconnectAccount,
  assumeAccount
} from '../services/gracePeriodScannerService';
import { DashboardSkeleton, TableSkeleton, CardsGridSkeleton } from './common/SkeletonLoader';
import DataLoadingIndicator from './common/DataLoadingIndicator';
import { BaymaxChatWidget } from './common/BaymaxChatWidget';
import {
  Modal,
  ModalHeader,
  NotificationModalHeader,
  ModalBody,
  ModalFooter,
  NoticeDetailGrid,
  ActionGuidanceBox,
  ModalButton,
} from './ui/Modal';
import {
  NotificationBellButton,
  NotificationDropdownShell,
  NotificationItemCard,
} from './ui/NotificationCenter';
import AdminAnalyticsSection from './charts/AdminAnalyticsSection';
import { BillDetails } from './consumer/BillDetails';
import { DistrictProfileSection } from './common/DistrictProfileSection';
import { 
  OfficialReportsGenerator, 
  RecordsArchiveView, 
  GracePeriodScannerCard, 
  TariffRateManager, 
  ConsumerReportsManager, 
  AdminInquiryReplyModal, 
  WaterMeterInstallationsManager,
  DisconnectionNoticeSummaryModal
} from './admin';
import { TablePagination } from './common/TablePagination';
import { SmartSearchBar } from './common/SmartSearchBar';
import { smartMatch } from '../utils/smartSearch';
import { useToast } from '../context/ToastContext';
import { useLoading } from '../context/LoadingContext';
import {
  syncDocToFirestore,
  pushIssuedConsumerToFirestore,
  ensureRealtimeFirestoreListeners,
  fetchTariffConfigFromFirestore,
  fetchAdminCollectionsFallbackFromFirestore,
  isRealIssuedAccountNumber,
  isFirestoreReadQuotaExceeded,
  isAccountTerminated,
  getDeletedMeterNumbers,
  COLLECTIONS
} from '../services/firebaseDb';
import { isFirestoreTransportPaused } from '../firebase';
import { initRealtimeSocket, sendRealtimeMessage } from '../services/realtimeSocket';
import { apiClient, safeBackendFetch } from '../services/apiClient';
import { stripOversizedImagesForSync } from '../services/storageSafe';
import {
  calculateWaterTariff,
  calculateFranchiseTax,
  calculateLatePenalty,
  computeAccountBillIncrementalMap,
  computeAccountOutstandingBalance,
  computeHistoricalArrearsForReading,
  computeDefaultDueDate,
  deriveBillingPeriodFromSchedule,
  evaluateCanonicalAccountDelinquency,
  getActiveTariffConfig,
  getCanonicalBillSettlement,
  getEffectiveRatePerM3,
  getReadingEffectiveBillAmount,
  getReadingTotalAssessment,
  isAccountDisconnectionPartialLocked,
  isConsumerExtensionActive,
  isOfficialBaselineSchemaConfig,
  isOfficialBillIssued,
  normalizeConsumerStatus,
  OFFICIAL_TARIFF_BASELINE_SCHEMA,
  sanitizeMultiBillDuplicateArrears,
  sanitizeWaterTariffConfig,
  saveActiveTariffConfig,
  WaterTariffConfig
} from '../utils/tariffCalculator';
import { downloadOfficialReceiptPdf, printCleanElement } from '../utils/receiptPdfGenerator';
import { 
  checkDuplicateAccountNumber, 
  checkDuplicateMeterTag 
} from '../utils/identifierValidation';
import { 
  normalizePhoneNumber, 
  isValid11DigitPhone, 
  detectExistingPhoneAccount 
} from '../utils/phoneValidation';
import {
  buildMeterStatusNotificationPayload,
  formatMeterStatusLabel,
  formatMeterStatusUpdateDate,
  normalizeMeterStatus
} from '../utils/meterStatusNotification';
import { normalizeSingleLinePreview } from '../utils/notificationContext';
import {
  buildAccountActivatedAfterInstallationNotification,
  canAdminIssueIdentifiersForConsumer,
  filterInstallationRequestsForConsumer,
  formatInstallationDateDisplay,
  isPendingConsumerStatus,
  isPendingMeterTag
} from '../utils/installationWorkflow';
import {
  applyIfChanged,
  compareAnnouncementsCanonical,
  compareConsumersCanonical,
  compareMetersCanonical,
  compareReadersCanonical,
  compareReadingsCanonical,
} from '../utils/canonicalSort';
import {
  computeOdometerConsumption,
  formatOdometerReading,
  isImplausibleRollover,
  isValidOdometerInput,
  normalizeOdometerReading,
  padOdometerInput,
  sanitizeOdometerInput,
} from '../utils/odometer';

const CANONICAL_SYSTEM_SITE_HOST = 'twd-6ew3.onrender.com';
const CANONICAL_MOBILE_TERMINAL_HOST = 'meterreader-tyy5.onrender.com';

const rawViteSystemSiteUrl = (
  (import.meta as any).env?.VITE_SYSTEM_SITE_URL || ''
).replace(/\/+$/, '');

const SYSTEM_SITE_URL = (() => {
  if (!rawViteSystemSiteUrl) return `https://${CANONICAL_SYSTEM_SITE_HOST}`;
  try {
    const parsedHost = new URL(rawViteSystemSiteUrl).host.toLowerCase();
    if (parsedHost.endsWith('.onrender.com') && parsedHost !== CANONICAL_SYSTEM_SITE_HOST) {
      return `https://${CANONICAL_SYSTEM_SITE_HOST}`;
    }
    return rawViteSystemSiteUrl;
  } catch {
    return `https://${CANONICAL_SYSTEM_SITE_HOST}`;
  }
})();

const rawViteMobileTerminalUrl = (
  (import.meta as any).env?.VITE_MOBILE_TERMINAL_URL || ''
).replace(/\/+$/, '');

const MOBILE_FIELD_TERMINAL_URL = (() => {
  if (!rawViteMobileTerminalUrl) return `https://${CANONICAL_MOBILE_TERMINAL_HOST}`;
  try {
    const parsedHost = new URL(rawViteMobileTerminalUrl).host.toLowerCase();
    if (parsedHost.endsWith('.onrender.com') && parsedHost !== CANONICAL_MOBILE_TERMINAL_HOST) {
      return `https://${CANONICAL_MOBILE_TERMINAL_HOST}`;
    }
    return rawViteMobileTerminalUrl;
  } catch {
    return `https://${CANONICAL_MOBILE_TERMINAL_HOST}`;
  }
})();

const IS_HOSTED_ON_SYSTEM_SITE =
  typeof window !== 'undefined' &&
  (window.location.origin.replace(/\/+$/, '').toLowerCase() === SYSTEM_SITE_URL.toLowerCase() ||
    window.location.hostname.toLowerCase() === CANONICAL_SYSTEM_SITE_HOST);

function resolveReaderAssignedRoutes(r: any): string[] {
  const collected: string[] = [];
  const pushParsed = (val: unknown) => {
    if (!val) return;
    if (Array.isArray(val)) {
      val.forEach(item => pushParsed(item));
      return;
    }
    if (typeof val === 'string') {
      val
        .split(',')
        .map(part => part.trim())
        .filter(Boolean)
        .forEach(part => collected.push(part));
    }
  };

  if (Array.isArray(r?.assignedRoutes) && r.assignedRoutes.length > 0) {
    pushParsed(r.assignedRoutes);
  } else {
    pushParsed(r?.targetRoute);
    pushParsed(r?.zone);
  }

  const seen = new Set<string>();
  const deduped: string[] = [];
  for (const route of collected) {
    const key = route.toLowerCase().replace(/\s+/g, ' ').trim();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    deduped.push(route);
  }

  return deduped.length > 0 ? deduped : ['Zone 1-4: Poblacion (Main Central)'];
}

interface AdminPortalProps {
  currentUser: User;
  onLogout: () => void;
}

const AdminLiveClock = React.memo(function AdminLiveClock({ lastSyncTime }: { lastSyncTime: string }) {
  const [currentDateStr, setCurrentDateStr] = useState<string>(() => {
    const d = new Date();
    return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
  });
  const [currentTimeStr, setCurrentTimeStr] = useState<string>(() => {
    const d = new Date();
    return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', second: '2-digit', hour12: true });
  });

  useEffect(() => {
    const clockInterval = setInterval(() => {
      const d = new Date();
      setCurrentDateStr(d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }));
      setCurrentTimeStr(d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', second: '2-digit', hour12: true }));
    }, 1000);
    return () => clearInterval(clockInterval);
  }, []);

  return (
    <div
      className="bg-slate-900 text-white border border-slate-700/90 font-bold px-3 sm:px-4 py-2 rounded-2xl flex items-center space-x-2.5 sm:space-x-3 shadow-md select-none"
      title={`System Date & Time (Last server sync: ${lastSyncTime})`}
      id="admin-live-datetime-indicator"
    >

      <div className="flex items-center gap-2 font-mono text-xs sm:text-sm font-bold tracking-tight text-white whitespace-nowrap">
        <span className="text-slate-200 hidden sm:inline-flex items-center gap-1.5 font-medium">
          <Calendar className="h-3.5 w-3.5 text-blue-400 shrink-0" />
          <span>{currentDateStr}</span>
        </span>
        <span className="text-slate-600 hidden sm:inline">•</span>
        <span className="text-white font-extrabold flex items-center gap-1.5">
          <Clock className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
          <span>{currentTimeStr}</span>
        </span>
      </div>
    </div>
  );
});

export default function AdminPortal({ currentUser, onLogout }: AdminPortalProps) {
  const toast = useToast();
  const { showLoading, hideLoading } = useLoading();
  
  // Tariff calculation helper (includes 2% Franchise Tax; honors locked historical paid bills and active tariff for new usage)
  const calculateCostOf = (usageOrReading: number | MeterReading, classification?: string) => {
    const cls = classification === 'Commercial' ? 'Commercial' : 'Residential';
    if (typeof usageOrReading === 'number') {
      const basic = calculateWaterTariff(usageOrReading, cls);
      return Math.round((basic + calculateFranchiseTax(basic)) * 100) / 100;
    }
    return getReadingTotalAssessment(usageOrReading, cls).totalBeforeDue;
  };

  // Navigation Module Selected - All 15 Admin Portal Modules
  const [activeTab, setActiveTab] = useState<
    | 'dashboard'
    | 'records'
    | 'consumers'
    | 'reports'
    | 'approvals'
    | 'bills'
    | 'payments'
    | 'readings'
    | 'meters'
    | 'readers'
    | 'barangays'
    | 'announcements'
    | 'settings'
  >('dashboard');

  // Announcements Module Sub-Tab Switcher: 'bulletin' (Public Advisories) vs 'customer_service' (Customer Inquiries)
  const [announcementsSubTab, setAnnouncementsSubTab] = useState<'bulletin' | 'customer_service'>('bulletin');
  // Water Meters Module Sub-Tab Switcher: 'inventory' (Physical Meter Inventory) vs 'installations' (Installation Requests & Account Validation)
  const [metersSubTab, setMetersSubTab] = useState<'inventory' | 'installations'>('inventory');

  // Loading and Sync states
  const [isInitialLoading, setIsInitialLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isTabLoading, setIsTabLoading] = useState(false);
  const [isSubTabLoading, setIsSubTabLoading] = useState(false);
  const [isAdminBaymaxChatOpen, setIsAdminBaymaxChatOpen] = useState(false);

  // Tab switching handler with data loading transition featuring official water district logo
  const handleTabChange = (tab: typeof activeTab) => {
    if (tab === 'reports') {
      setIsTabLoading(true);
      setActiveTab('announcements');
      setAnnouncementsSubTab('customer_service');
      if (isMobileSidebarOpen) setIsMobileSidebarOpen(false);
      mainScrollRef.current?.scrollTo({ top: 0, behavior: 'auto' });
      setTimeout(() => {
        setIsTabLoading(false);
      }, 350);
      return;
    }
    setIsTabLoading(true);
    setActiveTab(tab);
    if (isMobileSidebarOpen) setIsMobileSidebarOpen(false);
    mainScrollRef.current?.scrollTo({ top: 0, behavior: 'auto' });
    setTimeout(() => {
      setIsTabLoading(false);
    }, 350);
  };

  const handleMetersSubTabChange = (sub: 'inventory' | 'installations') => {
    setIsTabLoading(true);
    setMetersSubTab(sub);
    setTimeout(() => {
      setIsTabLoading(false);
    }, 320);
  };

  const handleAnnouncementsSubTabChange = (sub: 'bulletin' | 'customer_service') => {
    setIsTabLoading(true);
    setAnnouncementsSubTab(sub);
    setTimeout(() => {
      setIsTabLoading(false);
    }, 320);
  };

  // Helper to describe loading state for each tab
  const getTabLoadingMessage = (tab: typeof activeTab) => {
    switch (tab) {
      case 'dashboard': return { title: 'Compiling Operational Dashboard Analytics...', subtitle: 'Calculating real-time water production, billing aggregates, and field metrics' };
      case 'records': return { title: 'Querying Municipal Archive Records...', subtitle: 'Fetching unified data ledger across consumers, meters, readings, and payments' };
      case 'consumers': return { title: 'Fetching Consumer Accounts Registry...', subtitle: 'Loading active water service accounts, meter bindings, and arrears ledgers' };
      case 'reports': return { title: 'Loading Customer Service & Inquiries Dispatch...', subtitle: 'Synchronizing water leak reports, customer service inquiries, and reply threads' };
      case 'approvals': return { title: 'Fetching Reading Approvals Queue...', subtitle: 'Querying telemetry photos, GPS tags, and anomaly flags for validation' };
      case 'bills': return { title: 'Loading Invoicing & Billing Master Ledger...', subtitle: 'Computing tiered block consumption tariffs and overdue statements' };
      case 'payments': return { title: 'Initializing Cashier & Payment Gateway...', subtitle: 'Connecting to Tagoloan revenue counter and official receipt registers' };
      case 'readings': return { title: 'Loading Meter Readings History...', subtitle: 'Retrieving historical cubic meter index telemetry and photographic audit proofs' };
      case 'meters': 
        return metersSubTab === 'installations'
          ? { title: 'Loading Meter Installation Requests & Activations...', subtitle: 'Querying connection application workflows, assigned meter tags, and field inspections' }
          : { title: 'Loading Mechanical Water Meters Inventory...', subtitle: 'Syncing hardware serial registry, installation logs, and meter statuses' };
      case 'readers': return { title: 'Fetching Meter Readers & Route Registry...', subtitle: 'Loading field technician rosters, credentials, and geographic assignments' };
      case 'barangays': return { title: 'Loading Service Area Zones...', subtitle: 'Fetching barangay zone schedules, assigned inspectors, and tariff parameters' };
      case 'announcements': 
        return announcementsSubTab === 'customer_service'
          ? { title: 'Loading Customer Service Inquiries...', subtitle: 'Synchronizing water leak reports, customer service inquiries, and reply threads' }
          : { title: 'Retrieving Public Advisories & Notices...', subtitle: 'Fetching emergency broadcasts, maintenance schedules, and district bulletins' };
      case 'settings':
        return settingsSubTab === 'users'
          ? { title: 'Loading Staff & Permissions Directory...', subtitle: 'Verifying administrative access privileges and system security roles' }
          : settingsSubTab === 'tariff'
            ? { title: 'Loading Water Tariff Rate Engine...', subtitle: 'Retrieving official rate schedules, franchise tax, and surcharge rules' }
            : { title: 'Loading Administrator Settings...', subtitle: 'Retrieving municipal profile configuration and security preferences' };
      default: return { title: 'Fetching data from Tagoloan Water District...', subtitle: 'Synchronizing records with municipal database' };
    }
  };

  const [lastSyncTime, setLastSyncTime] = useState<string>(() => {
    const d = new Date();
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) + ' ' + d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', second: '2-digit', hour12: true });
  });

  // Database States loaded from mockDb
  const [consumers, setConsumers] = useState<Consumer[]>([]);
  const [readers, setReaders] = useState<MeterReader[]>([]);
  const [meters, setMeters] = useState<WaterMeter[]>([]);
  const [readings, setReadings] = useState<MeterReading[]>([]);
  const [routes, setRoutes] = useState<RouteAssignment[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [reports, setReports] = useState<ConsumerReport[]>([]);
  const [installationRequests, setInstallationRequests] = useState<WaterMeterInstallationRequest[]>([]);
  const [selectedInstallationRequestId, setSelectedInstallationRequestId] = useState<string | null>(null);

  // Filtering & Search states for Consumer Database
  const [consumerSearch, setConsumerSearch] = useState('');
  const [consumerStatusFilter, setConsumerStatusFilter] = useState<'all' | 'active' | 'pending_approval' | 'inactive' | 'inactive_archived' | 'blocked' | 'archived' | 'Disconnection Notice' | 'disconnected'>('all');
  const [consumerTypeFilter, setConsumerTypeFilter] = useState<'all' | 'Residential' | 'Commercial'>('all');
  const [consumerBarangayFilter, setConsumerBarangayFilter] = useState<string>('all');
  const [consumerSortBy, setConsumerSortBy] = useState<'recent' | 'name_asc' | 'name_desc' | 'account_asc' | 'balance_desc'>('recent');
  const [seenNewConsumerKeys, setSeenNewConsumerKeys] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem('twd_admin_seen_new_consumers_v1');
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);

  // Disconnection Notice Summary & Lifecycle Action States
  const [isDisconnectionSummaryOpen, setIsDisconnectionSummaryOpen] = useState(false);
  const [extensionModalConsumer, setExtensionModalConsumer] = useState<Consumer | null>(null);
  const [extensionModalDays, setExtensionModalDays] = useState<number>(5);
  const [extensionModalReason, setExtensionModalReason] = useState<string>('Promissory payment agreement');

  const [disconnectModalConsumer, setDisconnectModalConsumer] = useState<Consumer | null>(null);
  const [disconnectModalReason, setDisconnectModalReason] = useState<string>('Non-payment of delinquent water bill past notice and extension');

  const [assumeModalConsumer, setAssumeModalConsumer] = useState<Consumer | null>(null);
  const [assumeFormName, setAssumeFormName] = useState<string>('');
  const [assumeFormPhone, setAssumeFormPhone] = useState<string>('');
  const [assumeFormEmail, setAssumeFormEmail] = useState<string>('');
  const [assumeFormAddress, setAssumeFormAddress] = useState<string>('');
  const [assumeFormNewAccount, setAssumeFormNewAccount] = useState<string>('');

  // Background Grace Period Scanner Service State
  const [scannerStatus, setScannerStatus] = useState<ScannerStatus>(getScannerStatus());
  const [isManualScanning, setIsManualScanning] = useState(false);

  // Meter Reader Filter & Search States
  const [readerFilter, setReaderFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [readerSearch, setReaderSearch] = useState('');
  
  // Modals / Add Form States
  const [showAddMeter, setShowAddMeter] = useState(false);
  const [showAddAnnouncement, setShowAddAnnouncement] = useState(false);
  const [showAdminBellDropdown, setShowAdminBellDropdown] = useState(false);
  const [selectedAdminReportId, setSelectedAdminReportId] = useState<string | null>(null);
  const [activeAdminBellReportId, setActiveAdminBellReportId] = useState<string | null>(null);
  const adminBellRef = useRef<HTMLDivElement | null>(null);
  const mainScrollRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!showAdminBellDropdown) return;
    const handleOutside = (event: MouseEvent | TouchEvent) => {
      if (adminBellRef.current && !adminBellRef.current.contains(event.target as Node)) {
        setShowAdminBellDropdown(false);
      }
    };
    const handleEsc = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setShowAdminBellDropdown(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [showAdminBellDropdown]);

  // Field Data Inspection States
  const [selectedPhotoUrl, setSelectedPhotoUrl] = useState<string | null>(null);
  const [selectedPhotoAccount, setSelectedPhotoAccount] = useState<string | null>(null);
  const [selectedNoticeReading, setSelectedNoticeReading] = useState<MeterReading | null>(null);
  const [selectedNoticeConsumer, setSelectedNoticeConsumer] = useState<Consumer | null>(null);

  const [createBillModal, setCreateBillModal] = useState<{
    isOpen: boolean;
    accountNumber: string;
    billingPeriod: string;
    readingDate: string;
    dueDate: string;
    previousReading: string;
    currentReading: string;
    notes: string;
    sourceReadingId: string;
  }>(() => {
    const todayStr = new Date().toISOString().split('T')[0];
    const defaultDue = computeDefaultDueDate(todayStr);
    return {
      isOpen: false,
      accountNumber: '',
      billingPeriod: deriveBillingPeriodFromSchedule(todayStr, defaultDue),
      readingDate: todayStr,
      dueDate: defaultDue,
      previousReading: '00000',
      currentReading: '00000',
      notes: '',
      sourceReadingId: '',
    };
  });


  const [newMeter, setNewMeter] = useState({
    meterNumber: 'MT-' + Math.floor(1000 + Math.random() * 9000),
    serialNumber: '',
    brand: '',
    installationDate: new Date().toISOString().split('T')[0],
    status: 'active' as const,
    linkedAccountNumber: ''
  });

  const [revealedPasswords, setRevealedPasswords] = useState<{ [readerId: string]: boolean }>({});

  const [newAnnouncement, setNewAnnouncement] = useState({
    title: '',
    content: '',
    category: 'info' as const
  });

  // New Modules State Managers
  // 2. Records Sub-module filter
  const [recordsTab, setRecordsTab] = useState<'reports' | 'consumers' | 'meters' | 'readings' | 'bills' | 'payments' | 'staff' | 'barangays' | 'audit'>('reports');
  const [recordsSearch, setRecordsSearch] = useState('');
  const [recordsClassificationFilter, setRecordsClassificationFilter] = useState<'all' | 'Residential' | 'Commercial'>('all');
  const [readersSubTab, setReadersSubTab] = useState<'officers' | 'routes'>('officers');

  // 4. Approvals Module Correction & History State
  const [approvalsSubTab, setApprovalsSubTab] = useState<'pending' | 'history'>('pending');
  const [approvalHistorySearch, setApprovalHistorySearch] = useState('');
  const [selectedHistoryReaderKey, setSelectedHistoryReaderKey] = useState<string | null>(null);
  const [historyStatusFilter, setHistoryStatusFilter] = useState<'all' | 'verified' | 'corrected' | 'rejected'>('all');
  const [historyShowAllFlatTable, setHistoryShowAllFlatTable] = useState(false);
  const [pendingApprovalSearch, setPendingApprovalSearch] = useState('');
  const [selectedPendingReaderFilter, setSelectedPendingReaderFilter] = useState('all');
  const [collapsedReaderGroups, setCollapsedReaderGroups] = useState<Record<string, boolean>>({});
  const [correctingReadingId, setCorrectingReadingId] = useState<string | null>(null);
  const [correctionValue, setCorrectionValue] = useState<number>(0);
  const [rejectingReadingId, setRejectingReadingId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState<string>('');

  // 10. Unified Settings Module Sub-Navigation & Dynamic Tariff State
  const [settingsSubTab, setSettingsSubTab] = useState<'profile' | 'users' | 'tariff'>('profile');
  const [activeTariff, setActiveTariff] = useState<WaterTariffConfig>(() => getActiveTariffConfig());

  // CSV Export helper
  const exportToCsv = (filename: string, headers: string[], rows: (string | number | undefined)[][]) => {
    const csvContent = "data:text/csv;charset=utf-8," + 
      [headers.join(","), ...rows.map(e => e.map(val => `"${String(val ?? '').replace(/"/g, '""')}"`).join(","))].join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", filename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Meter Readings Module Search & Filter
  const [readingsSearch, setReadingsSearch] = useState('');
  const [readingsStatusFilter, setReadingsStatusFilter] = useState<'all' | 'verified' | 'pending' | 'flagged_abnormal'>('all');

  // Water Meters Module Search & Filter
  const [meterSearch, setMeterSearch] = useState('');
  const [meterStatusFilter, setMeterStatusFilter] = useState<'all' | 'active' | 'inactive' | 'damaged' | 'maintenance' | 'unassigned'>('all');

  // 5. Bills Module Search, Sub-Tab (Billed vs Billing History) & Filter
  const [billSearch, setBillSearch] = useState('');
  const [adminBillsViewTab, setAdminBillsViewTab] = useState<'billed' | 'history'>('billed');
  const [billStatusFilter, setBillStatusFilter] = useState<'all' | 'unpaid' | 'partial' | 'paid' | 'overdue' | 'cancelled'>('all');

  // Additional Smart Search States for Routes, Announcements, Staff, and Barangays Overview
  const [routesSearch, setRoutesSearch] = useState('');
  const [announcementSearch, setAnnouncementSearch] = useState('');
  const [staffSearch, setStaffSearch] = useState('');
  const [barangayOverviewSearch, setBarangayOverviewSearch] = useState('');

  // Table Pagination States (Displays 10 records per page with next/prev page navigation)
  const [consumerPage, setConsumerPage] = useState(1);
  const [approvalHistoryPage, setApprovalHistoryPage] = useState(1);
  const [meterPage, setMeterPage] = useState(1);
  const [readingsPage, setReadingsPage] = useState(1);
  const [billPage, setBillPage] = useState(1);
  const [staffPage, setStaffPage] = useState(1);
  const [barangayConsumersPage, setBarangayConsumersPage] = useState(1);

  useEffect(() => {
    setConsumerPage(1);
  }, [consumerSearch, consumerStatusFilter, consumerTypeFilter, consumerBarangayFilter, consumerSortBy]);

  useEffect(() => {
    setApprovalHistoryPage(1);
  }, [approvalHistorySearch, selectedHistoryReaderKey, historyStatusFilter, historyShowAllFlatTable]);

  useEffect(() => {
    setMeterPage(1);
  }, [meterSearch, meterStatusFilter]);

  useEffect(() => {
    setReadingsPage(1);
  }, [readingsSearch, readingsStatusFilter]);

  useEffect(() => {
    setBillPage(1);
  }, [billSearch, billStatusFilter, adminBillsViewTab]);

  useEffect(() => {
    setStaffPage(1);
  }, [staffSearch]);

  // 6. Process Payment Counter State
  const [paymentSearch, setPaymentSearch] = useState('');
  const [selectedPaymentAccount, setSelectedPaymentAccount] = useState<Consumer | null>(null);
  const [paymentAmountPaid, setPaymentAmountPaid] = useState<number>(0);
  const [paymentMethod, setPaymentMethod] = useState<'Cash'>('Cash');
  const [paymentType, setPaymentType] = useState<'full' | 'partial'>('full');
  const [allocationMode, setAllocationMode] = useState<'auto' | 'manual'>('auto');
  const [selectedBillIds, setSelectedBillIds] = useState<string[]>([]);
  const [manualAllocations, setManualAllocations] = useState<{ [billId: string]: number }>({});
  const [paymentNotes, setPaymentNotes] = useState('');
  const [generatedReceipt, setGeneratedReceipt] = useState<any | null>(null);

  // Keep Cashier Desk selection, bill checkboxes & due amount live-synced whenever Consumer Portal or another tab settles a bill
  useEffect(() => {
    if (!selectedPaymentAccount) return;
    const selAccNorm = String(selectedPaymentAccount.accountNumber || '').replace(/^#/, '').trim().toUpperCase();
    if (!selAccNorm) return;

    const latestConsumer = consumers.find(
      c => String(c.accountNumber || '').replace(/^#/, '').trim().toUpperCase() === selAccNorm
    );
    const activeConsumer = latestConsumer || selectedPaymentAccount;

    if (
      latestConsumer &&
      (latestConsumer.status !== selectedPaymentAccount.status ||
        Math.abs((latestConsumer.outstandingBalance || 0) - (selectedPaymentAccount.outstandingBalance || 0)) > 0.009 ||
        Boolean(latestConsumer.isDisconnected) !== Boolean(selectedPaymentAccount.isDisconnected) ||
        latestConsumer.unpaidCyclesCount !== selectedPaymentAccount.unpaidCyclesCount ||
        latestConsumer.disconnectionNoticeDate !== selectedPaymentAccount.disconnectionNoticeDate)
    ) {
      setSelectedPaymentAccount(latestConsumer);
    }

    const incMap = computeAccountBillIncrementalMap(readings, activeConsumer.accountNumber, activeConsumer.consumerType);
    const unpaidNow = readings.filter(r => {
      const rAccNorm = String(r.accountNumber || '').replace(/^#/, '').trim().toUpperCase();
      if (rAccNorm !== selAccNorm || r.status === 'cancelled' || !isOfficialBillIssued(r)) return false;
      const st = getCanonicalBillSettlement(r, r.classification || activeConsumer.consumerType);
      const inc = incMap.get(r.id);
      return !st.isPaid && (inc ? inc.incrementalRemaining > 0.01 : true);
    });
    const unpaidIdSet = new Set(unpaidNow.map(r => r.id));
    const delinqNow = evaluateCanonicalAccountDelinquency(readings, activeConsumer, activeConsumer.consumerType);
    const lockedNow = isAccountDisconnectionPartialLocked(activeConsumer, delinqNow);

    setSelectedBillIds(prevIds => {
      if (lockedNow) {
        const allLockedIds = unpaidNow.map(r => r.id);
        const same = prevIds.length === allLockedIds.length && prevIds.every(id => unpaidIdSet.has(id));
        return same ? prevIds : allLockedIds;
      }
      const pruned = prevIds.filter(id => unpaidIdSet.has(id));
      if (pruned.length === prevIds.length) return prevIds;
      return pruned;
    });

    if (unpaidNow.length === 0) {
      setPaymentAmountPaid(0);
    } else if (paymentType === 'full' || lockedNow) {
      const activeIds = lockedNow
        ? unpaidNow.map(r => r.id)
        : selectedBillIds.filter(id => unpaidIdSet.has(id));
      const targetDue =
        lockedNow
          ? delinqNow.outstandingBalance
          : Math.round(
              unpaidNow
                .filter(r => activeIds.includes(r.id))
                .reduce(
                  (sum, r) =>
                    sum +
                    (incMap.get(r.id)?.incrementalRemaining ??
                      getCanonicalBillSettlement(r, r.classification || activeConsumer.consumerType).remainingBalance),
                  0
                ) * 100
            ) / 100;
      setPaymentAmountPaid(prevAmt => (Math.abs(prevAmt - targetDue) > 0.009 ? targetDue : prevAmt));
    }
  }, [readings, consumers, selectedPaymentAccount?.accountNumber, paymentType]);

  // 10. Staff Module State
  // Consumer Modal State (View, Edit, Issue IDs)
  const [selectedConsumerModal, setSelectedConsumerModal] = useState<Consumer | null>(null);
  const [consumerModalTab, setConsumerModalTab] = useState<'view' | 'edit' | 'issue_ids'>('view');
  
  // Edit Form State inside modal
  const [modalEditName, setModalEditName] = useState('');
  const [modalEditEmail, setModalEditEmail] = useState('');
  const [modalEditContactNumber, setModalEditContactNumber] = useState('');
  const [modalEditAddress, setModalEditAddress] = useState('');
  const [modalEditConsumerType, setModalEditConsumerType] = useState<'Residential' | 'Commercial'>('Residential');
  const [modalEditBusinessName, setModalEditBusinessName] = useState('');
  const [modalEditBusinessType, setModalEditBusinessType] = useState('');
  const [modalEditHouseholdInfo, setModalEditHouseholdInfo] = useState('');
  const [modalEditStatus, setModalEditStatus] = useState<'active' | 'inactive' | 'blocked' | 'archived' | 'Disconnection Notice' | 'disconnected'>('active');

  // Issue IDs Form State
  const [modalIssueAccountNumber, setModalIssueAccountNumber] = useState('');
  const [modalIssueMeterNumber, setModalIssueMeterNumber] = useState('');
  const [issueSuccessMessage, setIssueSuccessMessage] = useState<{
    title: string;
    message: string;
    accNum: string;
    meterNum: string;
    consumerName: string;
    isUpdate?: boolean;
  } | null>(null);
  const [copiedIssueInfo, setCopiedIssueInfo] = useState(false);

  const [staffList, setStaffList] = useState<{ id: string; name: string; email: string; role: string; department: string; status: string }[]>(() => {
    const users = mockDb.getUsers().filter(u => u.role === 'admin' || u.role === 'staff' || u.role === 'cashier');
    if (users.length > 0) {
      return users.map(u => ({
        id: u.id,
        name: u.name,
        email: u.email,
        role: u.role === 'admin' ? 'Administrator' : u.role.toUpperCase(),
        department: u.role === 'admin' ? 'Executive' : 'Finance/Operations',
        status: u.status
      }));
    }
    return [
      { id: 'ST-001', name: 'Admin', email: 'admin@tagoloanwater.gov.ph', role: 'Administrator', department: 'Executive', status: 'active' }
    ];
  });
  const [editingStaffModal, setEditingStaffModal] = useState<{ id: string; name: string; email: string; role: string; department: string; status: string } | null>(null);

  // 11. Barangays Module State
  const [barangayList, setBarangayList] = useState(mockDb.getBarangays());
  const [showAddBarangay, setShowAddBarangay] = useState(false);
  const [newBarangay, setNewBarangay] = useState({ name: '', code: '', schedule: '', supervisor: 'District Operations Supervisor', ratePerM3: 10.00 });
  const [editingBarangayModal, setEditingBarangayModal] = useState<Barangay | null>(null);
  const [selectedBarangayForDetail, setSelectedBarangayForDetail] = useState<Barangay | null>(null);
  const [expandedBarangayConsumerId, setExpandedBarangayConsumerId] = useState<string | null>(null);
  const [isSyncingBarangays, setIsSyncingBarangays] = useState(false);
  const [barangaySearchQuery, setBarangaySearchQuery] = useState('');
  const [barangayZoneFilter, setBarangayZoneFilter] = useState('all');
  const [barangayStatusFilter, setBarangayStatusFilter] = useState('all');
  const [barangayCategoryFilter, setBarangayCategoryFilter] = useState('all');

  useEffect(() => {
    setBarangayConsumersPage(1);
    setExpandedBarangayConsumerId(null);
  }, [barangaySearchQuery, barangayZoneFilter, barangayStatusFilter, barangayCategoryFilter, selectedBarangayForDetail]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && selectedBarangayForDetail && !selectedConsumerModal && !editingBarangayModal) {
        setSelectedBarangayForDetail(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedBarangayForDetail, selectedConsumerModal, editingBarangayModal]);

  // Additional Edit Modal States
  const [editingMeterModal, setEditingMeterModal] = useState<WaterMeter | null>(null);
  const [editingMeterOriginalNumber, setEditingMeterOriginalNumber] = useState<string>('');
  const [meterStatusRemarks, setMeterStatusRemarks] = useState<string>('');
  const [isSavingMeterUpdate, setIsSavingMeterUpdate] = useState<boolean>(false);
  const [editingAnnouncementModal, setEditingAnnouncementModal] = useState<Announcement | null>(null);
  const [editingReaderModal, setEditingReaderModal] = useState<MeterReader | null>(null);

  // Mobile Field Terminal Bridge Telemetry & Sync State
  const [mobileBridgeStatus, setMobileBridgeStatus] = useState<MobileBridgeStatus | null>(null);
  const [isSyncingMobileBridge, setIsSyncingMobileBridge] = useState<boolean>(false);

  // Interactive Row-Click Read-Only Detail Modals
  const [viewingMeterDetailModal, setViewingMeterDetailModal] = useState<WaterMeter | null>(null);
  const [viewingReadingDetailModal, setViewingReadingDetailModal] = useState<MeterReading | null>(null);
  const [viewingStaffDetailModal, setViewingStaffDetailModal] = useState<any | null>(null);
  const [viewingAnnouncementModal, setViewingAnnouncementModal] = useState<Announcement | null>(null);

  useEffect(() => {
    const handleDetailEsc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (viewingMeterDetailModal) setViewingMeterDetailModal(null);
      else if (viewingReadingDetailModal) setViewingReadingDetailModal(null);
      else if (viewingStaffDetailModal) setViewingStaffDetailModal(null);
      else if (viewingAnnouncementModal) setViewingAnnouncementModal(null);
    };
    window.addEventListener('keydown', handleDetailEsc);
    return () => window.removeEventListener('keydown', handleDetailEsc);
  }, [viewingMeterDetailModal, viewingReadingDetailModal, viewingStaffDetailModal, viewingAnnouncementModal]);

  const resolveLinkedConsumerForMeter = (meter: Pick<WaterMeter, 'linkedAccountNumber' | 'meterNumber'>, consumerList: Consumer[]): Consumer | undefined => {
    const cleanAcc = (meter.linkedAccountNumber || '').replace(/^#/, '').trim().toUpperCase();
    const cleanTag = (meter.meterNumber || '').replace(/^#/, '').trim().toUpperCase();
    if (cleanAcc && isRealIssuedAccountNumber(cleanAcc)) {
      const byAcc = consumerList.find(c => (c.accountNumber || '').replace(/^#/, '').trim().toUpperCase() === cleanAcc);
      if (byAcc) return byAcc;
    }
    if (cleanTag && !isPendingMeterTag(cleanTag)) {
      const byTag = consumerList.find(c => (c.meterNumber || '').replace(/^#/, '').trim().toUpperCase() === cleanTag);
      if (byTag) return byTag;
    }
    if (cleanAcc && isRealIssuedAccountNumber(cleanAcc)) {
      return consumerList.find(c => (c.accountNumber || '').replace(/^#/, '').trim().toUpperCase() === cleanAcc);
    }
    return undefined;
  };

  const resolveInstallationRequestForMeter = (
    meter: Pick<WaterMeter, 'installationRequestId' | 'applicationNumber' | 'serialNumber'>,
    reqs: WaterMeterInstallationRequest[]
  ): WaterMeterInstallationRequest | undefined => {
    const cleanSerial = (meter.serialNumber || '').trim().toUpperCase();
    return reqs.find(r =>
      (meter.installationRequestId && r.id === meter.installationRequestId) ||
      (meter.applicationNumber && r.applicationNumber === meter.applicationNumber) ||
      (cleanSerial && (r.meterSerialNumber || '').trim().toUpperCase() === cleanSerial)
    );
  };

  const handleOpenConsumerForInstallationReq = (req: WaterMeterInstallationRequest) => {
    const allCons = mockDb.getConsumers();
    const targetEmail = (req.consumerEmail || '').trim().toLowerCase();
    const matchedConsumer = allCons.find(c =>
      (req.consumerId && c.id === req.consumerId) ||
      (c.installationRequestId && c.installationRequestId === req.id) ||
      (req.applicationNumber && c.applicationNumber === req.applicationNumber) ||
      (req.linkedUserId && c.linkedUserId === req.linkedUserId) ||
      (targetEmail && c.email && c.email.trim().toLowerCase() === targetEmail)
    );
    setActiveTab('consumers');
    mainScrollRef.current?.scrollTo({ top: 0, behavior: 'auto' });
    if (matchedConsumer) {
      handleOpenConsumerModal(matchedConsumer, 'issue_ids');
    } else {
      setConsumerStatusFilter('pending_approval');
      setConsumerSearch(req.consumerName || req.applicationNumber || '');
      toast.info(
        'Consumer Module Opened',
        `Filtered for ${req.consumerName} (${req.applicationNumber}) to issue Account Number and Meter Tag Number.`
      );
    }
  };

  const openMeterEditModal = (meter: WaterMeter) => {
    const normalizedStatus = normalizeMeterStatus(meter.status);
    const matchedConsumer = resolveLinkedConsumerForMeter(meter, consumers);
    setEditingMeterOriginalNumber(meter.meterNumber);
    setMeterStatusRemarks(meter.remarks || '');
    setEditingMeterModal({
      ...meter,
      status: normalizedStatus,
      linkedAccountNumber: meter.linkedAccountNumber || matchedConsumer?.accountNumber || ''
    });
  };

  // In-App Confirm Dialog State (Sandboxed iFrame Safe)
  const [confirmDialog, setConfirmDialog] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    confirmLabel?: string;
    confirmVariant?: 'danger' | 'primary' | 'success';
    onConfirm: () => void;
  }>({
    isOpen: false,
    title: '',
    message: '',
    confirmLabel: 'Confirm',
    confirmVariant: 'danger',
    onConfirm: () => {}
  });

  // In-App Bill Cancellation Modal State (Sandboxed iFrame Safe)
  const [cancelBillModal, setCancelBillModal] = useState<{
    isOpen: boolean;
    bill: any | null;
    reason: string;
  }>({
    isOpen: false,
    bill: null,
    reason: ''
  });

  // 13. Profile Admin State
  const [adminProfile, setAdminProfile] = useState({
    name: currentUser.email?.toLowerCase() === 'admin@tagoloanwater.gov.ph' ? 'Admin' : currentUser.name,
    email: currentUser.email || 'admin@tagoloanwater.gov.ph',
    phone: '+63 88 567 1234',
    role: 'Chief Utility Administrator',
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
    notifyEmail: true,
    notifySms: true
  });
  const [profileSaveSuccess, setProfileSaveSuccess] = useState(false);
  const [editingRouteId, setEditingRouteId] = useState<string | null>(null);
  const [assignedReaderId, setAssignedReaderId] = useState('');

  // Save Administrator Profile & Password
  const handleSaveAdminProfile = () => {
    // 1. Password validation if user attempted password change
    if (adminProfile.newPassword || adminProfile.confirmPassword) {
      if (!adminProfile.currentPassword) {
        toast.error('Current Password Required', 'Please enter your current password to authorize security modifications.');
        return;
      }
      if (adminProfile.newPassword.length < 6) {
        toast.warning('Weak Password', 'New password must be at least 6 characters long.');
        return;
      }
      if (adminProfile.newPassword !== adminProfile.confirmPassword) {
        toast.error('Password Mismatch', 'New password and confirmation do not match.');
        return;
      }
    }

    // 2. Persist updated user
    const allUsers = mockDb.getUsers();
    const adminIdx = allUsers.findIndex(u => u.id === currentUser.id || (u.email && u.email.toLowerCase() === 'admin@tagoloanwater.gov.ph'));
    const newAdminName = adminProfile.name.trim() || 'Admin';
    const newAdminEmail = adminProfile.email.trim() || 'admin@tagoloanwater.gov.ph';

    if (adminIdx !== -1) {
      allUsers[adminIdx].name = newAdminName;
      allUsers[adminIdx].email = newAdminEmail;
      if (adminProfile.newPassword) {
        allUsers[adminIdx].password = adminProfile.newPassword;
      }
      mockDb.saveUsers(allUsers);
      mockDb.setCurrentUser(allUsers[adminIdx]);
    }

    mockDb.addAuditLog(
      currentUser.id,
      newAdminName,
      'admin',
      'Updated Profile',
      adminProfile.newPassword 
        ? 'Administrator updated personal profile and changed master credentials.'
        : 'Administrator updated personal profile preferences.'
    );

    setProfileSaveSuccess(true);
    setTimeout(() => setProfileSaveSuccess(false), 3000);

    if (adminProfile.newPassword) {
      toast.success('Password & Profile Updated', 'Security credentials and profile information updated successfully.');
      setAdminProfile(prev => ({ ...prev, currentPassword: '', newPassword: '', confirmPassword: '' }));
    } else {
      toast.success('Profile Saved', 'Administrator profile details updated successfully.');
    }
  };

  // Initial Load & State Sync (Local Store + Backend API Live Sync)
  const lastAdminRemoteSyncRef = useRef<number>(0);
  const lastAdminReportsSyncRef = useRef<number>(0);
  const lastAdminFirestoreFallbackRef = useRef<number>(0);
  const lastAdminFirestoreTariffRef = useRef<number>(0);
  const lastPushedBillingsSigRef = useRef<string>('');
  const seenAdminToastKeysRef = useRef<Map<string, number>>(new Map());

  const hasSeenAdminSessionToast = (sessionKey: string): boolean => {
    if (typeof window === 'undefined' || !sessionKey) return false;
    try {
      const raw = window.sessionStorage?.getItem('twd_admin_seen_event_toasts_v1');
      if (!raw) return false;
      const list = JSON.parse(raw);
      return Array.isArray(list) && list.includes(sessionKey);
    } catch {
      return false;
    }
  };

  const markSeenAdminSessionToast = (sessionKey: string) => {
    if (typeof window === 'undefined' || !sessionKey) return;
    try {
      const raw = window.sessionStorage?.getItem('twd_admin_seen_event_toasts_v1');
      const parsed = raw ? JSON.parse(raw) : [];
      const list = Array.isArray(parsed) ? parsed : [];
      if (!list.includes(sessionKey)) {
        const next = [...list, sessionKey].slice(-250);
        window.sessionStorage?.setItem('twd_admin_seen_event_toasts_v1', JSON.stringify(next));
      }
    } catch {
      // Ignore storage restriction
    }
  };

  const emitAdminToastOnce = (
    key: string,
    fn: () => void,
    cooldownMs = 15000,
    persistInSession = false
  ) => {
    const cleanKey = key.trim().toLowerCase();
    if (!cleanKey) return;
    if (persistInSession && hasSeenAdminSessionToast(cleanKey)) return;
    const now = Date.now();
    for (const [k, ts] of seenAdminToastKeysRef.current.entries()) {
      if (now - ts > 60000) seenAdminToastKeysRef.current.delete(k);
    }
    const lastTs = seenAdminToastKeysRef.current.get(cleanKey) || 0;
    if (now - lastTs < cooldownMs) return;
    seenAdminToastKeysRef.current.set(cleanKey, now);
    if (persistInSession) {
      markSeenAdminSessionToast(cleanKey);
    }
    fn();
  };

  const loadAllDataFromStore = (withDelay = false) => {
    if (withDelay) {
      setIsRefreshing(true);
    }
    
    // 1. Reconcile any previously issued consumer IDs locally & load state
    mockDb.reconcileIssuedAccounts();
    applyIfChanged(setConsumers, mockDb.getConsumers());
    applyIfChanged(setReaders, mockDb.getReaders());
    applyIfChanged(setMeters, mockDb.getMeters());
    applyIfChanged(setReadings, mockDb.getReadings());
    applyIfChanged(setRoutes, mockDb.getRoutes());
    applyIfChanged(setAnnouncements, mockDb.getAnnouncements());
    applyIfChanged(setAuditLogs, mockDb.getAuditLogs());
    applyIfChanged(setBarangayList, mockDb.getBarangays());
    applyIfChanged(setReports, mockDb.getReports());
    applyIfChanged(setInstallationRequests, mockDb.getInstallationRequests());
    if (withDelay) {
      const syncD = new Date();
      setLastSyncTime(
        syncD.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) + ' ' +
        syncD.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', second: '2-digit', hour12: true })
      );
    }
    setIsInitialLoading(false);
    if (withDelay) {
      setTimeout(() => setIsRefreshing(false), 300);
    }

    const nowMs = Date.now();
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return;
    }
    if (!withDelay && lastAdminRemoteSyncRef.current > 0 && nowMs - lastAdminRemoteSyncRef.current < 10000) {
      return;
    }
    lastAdminRemoteSyncRef.current = nowMs;

    // 2. Fetch Mobile Bridge Status, Reconcile Water Meters, and Pull Field Readers
    apiClient
      .getMobileBridgeStatus({ skipLogging: true })
      .then(res => {
        if (res?.bridge) {
          setMobileBridgeStatus(res.bridge);
        }
      })
      .catch(() => {});

    apiClient
      .reconcileMeters(mockDb.getMeters(), { skipLogging: true })
      .catch(() => {});

    safeBackendFetch('/api/readers')
      .then(res => (res ? res.json() : null))
      .then(data => {
        if (data && (data.readers || data.staff)) {
          const apiReaders = data.readers || data.staff || [];
          const currentLocal = mockDb.getReaders();
          let hasChanges = false;

          apiReaders.forEach((ar: any) => {
            const arUser = (ar.username || '').trim().toLowerCase();
            const arName = (ar.name || '').trim().toLowerCase();
            const arId = (ar.id || '').trim().toLowerCase();
            const arEmp = (ar.employeeId || '').trim().toLowerCase();
            const arEmail = (ar.email || '').trim().toLowerCase();

            const exists = currentLocal.find(lr => {
              const lrUser = (lr.username || '').trim().toLowerCase();
              const lrName = (lr.name || '').trim().toLowerCase();
              const lrId = (lr.id || '').trim().toLowerCase();
              const lrEmp = (lr.employeeId || '').trim().toLowerCase();
              const lrEmail = (lr.email || '').trim().toLowerCase();
              return (
                (arId && lrId && lrId === arId) ||
                (arId && lrEmp && lrEmp === arId) ||
                (arEmp && lrEmp && lrEmp === arEmp) ||
                (arEmp && lrId && lrId === arEmp) ||
                (arUser && lrUser && lrUser === arUser) ||
                (arName && lrName && lrName === arName) ||
                (arEmail && lrEmail && lrEmail === arEmail)
              );
            });
            const rawStatus = (ar.employmentStatus || ar.status || 'active').toLowerCase();
            if (rawStatus === 'terminated') {
              return;
            }
            const normalizedStatus: 'active' | 'inactive' = 
              rawStatus === 'inactive' ? 'inactive' : 'active';

            const normalizedRoutes = resolveReaderAssignedRoutes(ar);
            const joinedRoutes = normalizedRoutes.join(', ');

            if (!exists) {
              // Add new mobile registrant to local store with all selected route areas preserved
              const newReaderObj: MeterReader = {
                id: ar.id || `reader-${Date.now()}`,
                name: ar.name,
                username: ar.username || ar.name.toLowerCase().replace(/\s+/g, '_'),
                email: ar.email || `${(ar.username || ar.name).toLowerCase().replace(/\s+/g, '_')}@tagoloanwater.gov.ph`,
                employeeId: ar.employeeId || ar.id,
                contactNumber: ar.contactNumber || ar.phone || 'N/A',
                assignedRoutes: normalizedRoutes,
                targetRoute: joinedRoutes,
                zone: joinedRoutes,
                employmentStatus: normalizedStatus,
                completedReadings: 0,
                pendingReadings: 0,
                performanceRating: 5.0,
                deviceInfo: ar.deviceInfo,
                mobileSynced: Boolean(ar.mobileSynced),
                password: ar.password || ar.pin,
                pin: ar.pin || ar.password
              };
              currentLocal.push(newReaderObj);
              hasChanges = true;
            } else {
              if (ar.employmentStatus && exists.employmentStatus !== normalizedStatus) {
                exists.employmentStatus = normalizedStatus;
                hasChanges = true;
              }
              const existingNormalized = resolveReaderAssignedRoutes(exists);
              if (
                normalizedRoutes.length > 0 &&
                (JSON.stringify(existingNormalized) !== JSON.stringify(normalizedRoutes) ||
                  exists.zone !== joinedRoutes ||
                  exists.targetRoute !== joinedRoutes)
              ) {
                exists.assignedRoutes = normalizedRoutes;
                exists.targetRoute = joinedRoutes;
                exists.zone = joinedRoutes;
                hasChanges = true;
              }
              if (ar.deviceInfo && !exists.deviceInfo) {
                exists.deviceInfo = ar.deviceInfo;
                hasChanges = true;
              }
              if (ar.mobileSynced && !exists.mobileSynced) {
                exists.mobileSynced = true;
                hasChanges = true;
              }
            }
          });

          // Multi-identifier deduplication ensures strictly 1 card per reader
          const seen = new Set<string>();
          const uniqueReaders: MeterReader[] = [];
          currentLocal.forEach(r => {
            const kId = (r.id || '').trim().toLowerCase();
            const kEmp = (r.employeeId || '').trim().toLowerCase();
            const kUser = (r.username || '').trim().toLowerCase();
            const kName = (r.name || '').trim().toLowerCase();
            const kEmail = (r.email || '').trim().toLowerCase();

            if (
              (kId && seen.has(kId)) ||
              (kEmp && seen.has(kEmp)) ||
              (kUser && seen.has(kUser)) ||
              (kName && seen.has(kName)) ||
              (kEmail && seen.has(kEmail))
            ) {
              return;
            }

            if (kId) seen.add(kId);
            if (kEmp) seen.add(kEmp);
            if (kUser) seen.add(kUser);
            if (kName) seen.add(kName);
            if (kEmail) seen.add(kEmail);
            uniqueReaders.push(r);
          });

          if (hasChanges || uniqueReaders.length !== currentLocal.length) {
            mockDb.saveReaders(uniqueReaders);
          }
          applyIfChanged(setReaders, mockDb.getReaders());
        }
      })
      .catch(() => {
        // Fallback gracefully if running purely client-side
      });

    // 3. Bidirectional Reconciliation with Backend Server:
    // Pushes ALL locally issued consumer IDs, consumer users & issuance notifications to server
    // AND pulls any newly registered consumers from other browsers/devices
    const localConsumersToSync = mockDb.getConsumers();
    const localUsersToSync = mockDb.getUsers().filter(u => u.role !== 'admin');
    const localNotifsToSync = mockDb
      .getAllNotifications()
      .filter(n => n.type === 'account_issue' || n.type === 'billing' || n.type === 'payment' || n.type === 'meter_status' || n.type === 'installation')
      .slice(0, 80);

    safeBackendFetch('/api/consumers/reconcile', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-portal': 'admin', 'x-role': 'admin' },
      body: JSON.stringify({
        consumers: localConsumersToSync,
        users: localUsersToSync,
        notifications: localNotifsToSync
      })
    })
      .then(res => (res ? res.json() : null))
      .then(data => {
        if (data && (data.consumers || data.data)) {
          const apiConsumers: any[] = data.consumers || data.data || [];
          const currentLocal = mockDb.getConsumers();
          const currentUsers = mockDb.getUsers();
          let hasChanges = false;

          apiConsumers.forEach(ac => {
            const acAcc = (ac.accountNumber || '').replace(/^#/, '').trim().toUpperCase();
            const acHasIssuedAcc = isRealIssuedAccountNumber(acAcc);
            const acEmail = (ac.email || '').trim().toLowerCase();
            const acPhone = normalizePhoneNumber(ac.contactNumber || '');
            const acName = (ac.name || '').trim().toLowerCase();

            const existsIdx = currentLocal.findIndex(lc => {
              const lcAcc = (lc.accountNumber || '').replace(/^#/, '').trim().toUpperCase();
              const lcHasIssuedAcc = isRealIssuedAccountNumber(lcAcc);
              const lcEmail = (lc.email || '').trim().toLowerCase();
              const lcPhone = normalizePhoneNumber(lc.contactNumber || '');
              const lcName = (lc.name || '').trim().toLowerCase();

              if (acHasIssuedAcc && lcHasIssuedAcc && acAcc !== lcAcc) return false;
              if (acEmail && lcEmail && acEmail !== lcEmail) return false;
              if (ac.linkedUserId && lc.linkedUserId && ac.linkedUserId !== lc.linkedUserId) return false;

              if (acHasIssuedAcc && lcHasIssuedAcc && acAcc === lcAcc) return true;
              if (acEmail && lcEmail && acEmail === lcEmail) return true;
              if (ac.linkedUserId && lc.linkedUserId && ac.linkedUserId === lc.linkedUserId) return true;
              if (acPhone && lcPhone && acPhone.length === 11 && acPhone === lcPhone) return true;
              if (acName && lcName && acName === lcName && !acHasIssuedAcc && !lcHasIssuedAcc) return true;
              return false;
            });

            if (existsIdx < 0) {
              // Match real user ID if registered locally rather than inventing a synthetic timestamp ID
              const matchedLocalUser = currentUsers.find(u =>
                u.role !== 'admin' && (
                  (acEmail && u.email && u.email.toLowerCase() === acEmail) ||
                  (ac.linkedUserId && u.id === ac.linkedUserId)
                )
              );

              const normalizedAcStatus = normalizeConsumerStatus(
                ac.status || (acHasIssuedAcc ? 'active' : 'pending_approval'),
                Boolean(ac.isDisconnected)
              );

              const newConsumerObj: Consumer = {
                accountNumber: ac.accountNumber || '',
                name: ac.name,
                address: ac.address || 'Tagoloan, Misamis Oriental',
                barangayId: ac.barangayId || 'BRG-01',
                barangay: ac.barangay || 'Poblacion',
                sitioZone: ac.sitioZone || 'Zone 1',
                meterNumber: ac.meterNumber || '',
                status: normalizedAcStatus,
                statusUpdatedAt: ac.statusUpdatedAt,
                disconnectionNoticeDate: ac.disconnectionNoticeDate,
                disconnectionCutoffDate: ac.disconnectionCutoffDate,
                blockReason: ac.blockReason,
                isDisconnected: normalizedAcStatus === 'disconnected' || Boolean(ac.isDisconnected),
                disconnectedAt: ac.disconnectedAt,
                disconnectionReason: ac.disconnectionReason,
                isAvailableForAssumption: ac.isAvailableForAssumption,
                gracePeriodOverdueDays: typeof ac.gracePeriodOverdueDays === 'number' ? ac.gracePeriodOverdueDays : undefined,
                unpaidCyclesCount: typeof ac.unpaidCyclesCount === 'number' ? ac.unpaidCyclesCount : undefined,
                previousReading: typeof ac.previousReading === 'number' ? ac.previousReading : undefined,
                presentReading: typeof ac.presentReading === 'number' ? ac.presentReading : undefined,
                currentReading: typeof ac.currentReading === 'number' ? ac.currentReading : undefined,
                lastConsumption: typeof ac.lastConsumption === 'number' ? ac.lastConsumption : undefined,
                lastReadingDate: ac.lastReadingDate,
                contactNumber: ac.contactNumber || '',
                email: ac.email || '',
                consumerType: ac.consumerType === 'Commercial' ? 'Commercial' : 'Residential',
                householdInfo: ac.householdInfo,
                businessName: ac.businessName,
                businessType: ac.businessType,
                registrationDate: ac.registrationDate || new Date().toISOString().split('T')[0],
                linkedUserId: matchedLocalUser?.id || ac.linkedUserId || undefined,
                isRegistered: true,
                hasExistingMeter: typeof ac.hasExistingMeter === 'boolean' ? ac.hasExistingMeter : undefined,
                applicationNumber: ac.applicationNumber || undefined,
                installationRequestId: ac.installationRequestId || undefined,
                createdAt: (ac as any).createdAt || Date.now(),
                outstandingBalance: typeof ac.outstandingBalance === 'number' ? ac.outstandingBalance : 0
              };
              currentLocal.unshift(newConsumerObj);
              hasChanges = true;
            } else {
              // Sync status or account number if issued on server
              const existing = currentLocal[existsIdx];
              const existingNorm = normalizeConsumerStatus(existing.status, Boolean(existing.isDisconnected));
              const isLocallyIssuedAndActive = Boolean(
                isRealIssuedAccountNumber(existing.accountNumber) &&
                !isPendingConsumerStatus(existingNorm)
              );

              if (acHasIssuedAcc && (!isRealIssuedAccountNumber(existing.accountNumber) || isPendingConsumerStatus(existingNorm))) {
                const nextIssStatus = normalizeConsumerStatus(
                  ac.status && !isPendingConsumerStatus(ac.status) ? ac.status : 'active',
                  Boolean(ac.isDisconnected)
                );
                existing.accountNumber = ac.accountNumber;
                existing.meterNumber = ac.meterNumber || `MT-${ac.accountNumber}`;
                existing.status = nextIssStatus;
                existing.isDisconnected = nextIssStatus === 'disconnected' || Boolean(ac.isDisconnected);
                if (ac.statusUpdatedAt) existing.statusUpdatedAt = ac.statusUpdatedAt;
                if (ac.disconnectionNoticeDate) existing.disconnectionNoticeDate = ac.disconnectionNoticeDate;
                if (ac.disconnectionCutoffDate) existing.disconnectionCutoffDate = ac.disconnectionCutoffDate;
                if (ac.manualDisconnectionNotice !== undefined) existing.manualDisconnectionNotice = ac.manualDisconnectionNotice;
                if (ac.blockReason) existing.blockReason = ac.blockReason;
                if (ac.disconnectedAt) existing.disconnectedAt = ac.disconnectedAt;
                if (ac.disconnectionReason) existing.disconnectionReason = ac.disconnectionReason;
                hasChanges = true;
              } else if (ac.status && !isPendingConsumerStatus(ac.status)) {
                const acStatus = normalizeConsumerStatus(ac.status, Boolean(ac.isDisconnected));
                const exStatus = existingNorm;
                const acTs = ac.statusUpdatedAt ? Date.parse(ac.statusUpdatedAt) || 0 : 0;
                const exTs = existing.statusUpdatedAt ? Date.parse(existing.statusUpdatedAt) || 0 : 0;
                const shouldAcceptServerStatus = !isLocallyIssuedAndActive
                  ? acStatus !== exStatus
                  : (acStatus !== exStatus && acTs > exTs);

                if (shouldAcceptServerStatus) {
                  existing.status = acStatus;
                  existing.isDisconnected = acStatus === 'disconnected';
                  existing.statusUpdatedAt = ac.statusUpdatedAt || new Date().toISOString();
                  if (acStatus === 'active') {
                    existing.disconnectionNoticeDate = undefined;
                    existing.disconnectionCutoffDate = undefined;
                    existing.manualDisconnectionNotice = undefined;
                    existing.blockReason = undefined;
                    existing.disconnectedAt = undefined;
                    existing.disconnectionReason = undefined;
                    existing.gracePeriodOverdueDays = 0;
                    existing.unpaidCyclesCount = 0;
                  } else {
                    if (ac.disconnectionNoticeDate !== undefined) existing.disconnectionNoticeDate = ac.disconnectionNoticeDate;
                    if (ac.disconnectionCutoffDate !== undefined) existing.disconnectionCutoffDate = ac.disconnectionCutoffDate;
                    if (ac.manualDisconnectionNotice !== undefined) existing.manualDisconnectionNotice = ac.manualDisconnectionNotice;
                    if (ac.blockReason !== undefined) existing.blockReason = ac.blockReason;
                    if (ac.disconnectedAt !== undefined) existing.disconnectedAt = ac.disconnectedAt;
                    if (ac.disconnectionReason !== undefined) existing.disconnectionReason = ac.disconnectionReason;
                  }
                  hasChanges = true;
                } else if (existing.status !== exStatus) {
                  existing.status = exStatus;
                  existing.isDisconnected = exStatus === 'disconnected';
                  hasChanges = true;
                }
              }
              const srvStatusTs = ac.statusUpdatedAt ? Date.parse(ac.statusUpdatedAt) || 0 : 0;
              const locStatusTs = existing.statusUpdatedAt ? Date.parse(existing.statusUpdatedAt) || 0 : 0;
              const canSyncServerBal = srvStatusTs === 0 || locStatusTs === 0 || srvStatusTs >= locStatusTs;
              if (typeof ac.outstandingBalance === 'number' && Math.abs((existing.outstandingBalance || 0) - ac.outstandingBalance) > 0.01 && canSyncServerBal) {
                existing.outstandingBalance = ac.outstandingBalance;
                hasChanges = true;
              }
              if (typeof ac.gracePeriodOverdueDays === 'number' && existing.gracePeriodOverdueDays !== ac.gracePeriodOverdueDays && canSyncServerBal) {
                existing.gracePeriodOverdueDays = ac.gracePeriodOverdueDays;
                hasChanges = true;
              }
              if (typeof ac.unpaidCyclesCount === 'number' && existing.unpaidCyclesCount !== ac.unpaidCyclesCount && canSyncServerBal) {
                existing.unpaidCyclesCount = ac.unpaidCyclesCount;
                hasChanges = true;
              }
              if (typeof ac.isAvailableForAssumption === 'boolean' && existing.isAvailableForAssumption !== ac.isAvailableForAssumption && canSyncServerBal) {
                existing.isAvailableForAssumption = ac.isAvailableForAssumption;
                hasChanges = true;
              }
              // Sync profile edits (name, address, barangay, sitio, contact, classification, business info) when server has newer profileUpdatedAt
              const srvProfTs = ac.profileUpdatedAt ? Date.parse(ac.profileUpdatedAt) || 0 : 0;
              const locProfTs = existing.profileUpdatedAt ? Date.parse(existing.profileUpdatedAt) || 0 : 0;
              if (srvProfTs > locProfTs) {
                if (ac.name && ac.name !== existing.name) { existing.name = ac.name; hasChanges = true; }
                if (ac.address && ac.address !== existing.address) { existing.address = ac.address; hasChanges = true; }
                if (ac.barangay && ac.barangay !== existing.barangay) { existing.barangay = ac.barangay; hasChanges = true; }
                if (ac.barangayId && ac.barangayId !== existing.barangayId) { existing.barangayId = ac.barangayId; hasChanges = true; }
                if (ac.sitioZone !== undefined && ac.sitioZone !== existing.sitioZone) { existing.sitioZone = ac.sitioZone; hasChanges = true; }
                if (ac.contactNumber && ac.contactNumber !== existing.contactNumber) { existing.contactNumber = ac.contactNumber; hasChanges = true; }
                if (ac.email && ac.email !== existing.email) { existing.email = ac.email; hasChanges = true; }
                if (ac.consumerType && ac.consumerType !== existing.consumerType) { existing.consumerType = ac.consumerType; hasChanges = true; }
                if (ac.businessName !== undefined && ac.businessName !== existing.businessName) { existing.businessName = ac.businessName; hasChanges = true; }
                if (ac.businessType !== undefined && ac.businessType !== existing.businessType) { existing.businessType = ac.businessType; hasChanges = true; }
                if (ac.householdInfo !== undefined && ac.householdInfo !== existing.householdInfo) { existing.householdInfo = ac.householdInfo; hasChanges = true; }
                existing.profileUpdatedAt = ac.profileUpdatedAt;
              }
              if (typeof ac.currentReading === 'number' && (!existing.lastReadingDate || (ac.lastReadingDate && ac.lastReadingDate >= existing.lastReadingDate))) {
                if (existing.currentReading !== ac.currentReading) {
                  existing.previousReading = typeof ac.previousReading === 'number' ? ac.previousReading : existing.previousReading;
                  existing.presentReading = typeof ac.presentReading === 'number' ? ac.presentReading : ac.currentReading;
                  existing.currentReading = ac.currentReading;
                  if (typeof ac.lastConsumption === 'number') existing.lastConsumption = ac.lastConsumption;
                  if (ac.lastReadingDate) existing.lastReadingDate = ac.lastReadingDate;
                  hasChanges = true;
                }
              }
              if (ac.extensionStatus && ac.extensionStatus !== existing.extensionStatus) {
                existing.extensionStatus = ac.extensionStatus;
                existing.extensionGrantedUntil = ac.extensionGrantedUntil ?? existing.extensionGrantedUntil;
                existing.extensionDays = ac.extensionDays ?? existing.extensionDays;
                existing.extensionReason = ac.extensionReason ?? existing.extensionReason;
                existing.extensionRequestedAt = ac.extensionRequestedAt ?? existing.extensionRequestedAt;
                hasChanges = true;
              }
              if (typeof ac.hasExistingMeter === 'boolean' && typeof existing.hasExistingMeter !== 'boolean') {
                existing.hasExistingMeter = ac.hasExistingMeter;
                hasChanges = true;
              }
              if (ac.applicationNumber && !existing.applicationNumber) {
                existing.applicationNumber = ac.applicationNumber;
                hasChanges = true;
              }
              if (ac.installationRequestId && !existing.installationRequestId) {
                existing.installationRequestId = ac.installationRequestId;
                hasChanges = true;
              }
              if (!existing.email && ac.email) {
                existing.email = ac.email;
                hasChanges = true;
              }
              if (ac.linkedUserId && !existing.linkedUserId) {
                existing.linkedUserId = ac.linkedUserId;
                hasChanges = true;
              }
            }
          });

          if (hasChanges) {
            mockDb.saveConsumers([...currentLocal]);
            mockDb.reconcileIssuedAccounts();
            applyIfChanged(setConsumers, mockDb.getConsumers());
          }
        }
      })
      .catch(() => {
        // Fallback gracefully if running purely client-side
      });

    // 4. Reconcile & Fetch Reports from Backend API (bi-directional sync without wiping local/Firestore reports)
    const adminLocalReports = mockDb.getReports();
    lastAdminReportsSyncRef.current = nowMs;
    if (adminLocalReports.length > 0) {
      apiClient
        .reconcileReports({ reports: adminLocalReports.slice(0, 30) }, { skipLogging: true })
        .then(res => {
          if (res?.reports && Array.isArray(res.reports) && res.reports.length > 0) {
            const merged = mockDb.mergeExternalReports(res.reports);
            applyIfChanged(setReports, merged);
          }
        })
        .catch((err: any) => {
          if (err?.status === 429 || err?.isRateLimited) return;
          apiClient
            .getReports(undefined, { skipLogging: true })
            .then(res => {
              if (res?.reports && Array.isArray(res.reports) && res.reports.length > 0) {
                const merged = mockDb.mergeExternalReports(res.reports);
                applyIfChanged(setReports, merged);
              }
            })
            .catch(() => {});
        });
    } else {
      apiClient
        .getReports(undefined, { skipLogging: true })
        .then(res => {
          if (res?.reports && Array.isArray(res.reports) && res.reports.length > 0) {
            const merged = mockDb.mergeExternalReports(res.reports);
            applyIfChanged(setReports, merged);
          }
        })
        .catch(() => {});
    }

    // 4b. Sync Announcements & Tariff Config from Backend API
    apiClient.getAnnouncements({ skipLogging: true })
      .then(res => {
        if (res?.announcements && Array.isArray(res.announcements)) {
          const mergedAnns = mockDb.mergeExternalAnnouncements(res.announcements);
          applyIfChanged(setAnnouncements, mergedAnns);
        }
      })
      .catch(() => {});

    let adminApiTariffApplied = false;
    apiClient.getTariffConfig({ skipLogging: true })
      .then(res => {
        if (res?.config && isOfficialBaselineSchemaConfig(res.config)) {
          adminApiTariffApplied = true;
          const sanitized = sanitizeWaterTariffConfig(res.config);
          const cur = getActiveTariffConfig();
          const rVer = Number(sanitized.version || 0);
          const curVer = Number(cur?.version || 0);
          const rTs = new Date(sanitized.updatedAt || 0).getTime();
          const curTs = new Date(cur?.updatedAt || 0).getTime();
          if (rVer > curVer || (rVer === curVer && rTs > curTs)) {
            saveActiveTariffConfig(sanitized);
            setActiveTariff(sanitized);
          }
        }
      })
      .catch(() => {})
      .finally(() => {
        if (
          !adminApiTariffApplied &&
          !isFirestoreReadQuotaExceeded() &&
          nowMs - lastAdminFirestoreTariffRef.current >= 120_000
        ) {
          lastAdminFirestoreTariffRef.current = nowMs;
          fetchTariffConfigFromFirestore()
            .then(cloudCfg => {
              if (cloudCfg && isOfficialBaselineSchemaConfig(cloudCfg)) {
                const sanitized = sanitizeWaterTariffConfig(cloudCfg as unknown as WaterTariffConfig);
                const cur = getActiveTariffConfig();
                const cVer = Number(sanitized.version || 0);
                const curVer = Number(cur?.version || 0);
                const cTs = new Date(sanitized.updatedAt || 0).getTime();
                const curTs = new Date(cur?.updatedAt || 0).getTime();
                if (cVer > curVer || (cVer === curVer && cTs > curTs)) {
                  saveActiveTariffConfig(sanitized);
                  setActiveTariff(sanitized);
                }
              }
            })
            .catch(() => {});
        }
      });

    if (
      !isFirestoreReadQuotaExceeded() &&
      isFirestoreTransportPaused() &&
      nowMs - lastAdminFirestoreFallbackRef.current >= 300_000
    ) {
      lastAdminFirestoreFallbackRef.current = nowMs;
      fetchAdminCollectionsFallbackFromFirestore()
        .then(fsData => {
          if (fsData.readings.length > 0) {
            const mergedR = mockDb.mergeExternalReadings(fsData.readings);
            applyIfChanged(setReadings, [...mergedR]);
          }
          if (fsData.announcements.length > 0) {
            const mergedA = mockDb.mergeExternalAnnouncements(fsData.announcements);
            applyIfChanged(setAnnouncements, mergedA);
          }
          if (fsData.installations.length > 0) {
            const mergedI = mockDb.mergeExternalInstallations(fsData.installations);
            applyIfChanged(setInstallationRequests, mergedI);
          }
          if (fsData.reports.length > 0) {
            const mergedRp = mockDb.mergeExternalReports(fsData.reports);
            applyIfChanged(setReports, mergedRp);
          }
          if (fsData.consumers.length > 0) {
            const curC = mockDb.getConsumers();
            let changedC = false;
            fsData.consumers.forEach(fc => {
              if (isAccountTerminated(fc)) return;
              const fcAcc = String(fc.accountNumber || '').replace(/^#/, '').trim().toUpperCase();
              if (!isRealIssuedAccountNumber(fcAcc)) return;
              const existsC = curC.some(lc => String(lc.accountNumber || '').replace(/^#/, '').trim().toUpperCase() === fcAcc);
              if (!existsC) {
                curC.push(fc);
                changedC = true;
              }
            });
            if (changedC) {
              mockDb.saveConsumers(curC);
              applyIfChanged(setConsumers, mockDb.getConsumers());
            }
          }
          if (fsData.readers.length > 0) {
            const curRd = mockDb.getReaders();
            let changedRd = false;
            fsData.readers.forEach(fr => {
              if (!fr.id && !fr.username) return;
              if (isAccountTerminated(fr)) return;
              const existsRd = curRd.some(lr => (fr.id && lr.id === fr.id) || (fr.username && lr.username === fr.username));
              if (!existsRd) {
                curRd.push(fr);
                changedRd = true;
              }
            });
            if (changedRd) {
              mockDb.saveReaders(curRd);
              applyIfChanged(setReaders, mockDb.getReaders());
            }
          }
          if (fsData.meters.length > 0) {
            const curM = mockDb.getMeters();
            const deletedMetersSet = getDeletedMeterNumbers();
            let changedM = false;
            fsData.meters.forEach(fm => {
              if (!fm.meterNumber) return;
              if (deletedMetersSet.has(String(fm.meterNumber).trim().toUpperCase())) return;
              const existsM = curM.some(lm => lm.meterNumber?.toUpperCase() === fm.meterNumber.toUpperCase());
              if (!existsM) {
                curM.push(fm);
                changedM = true;
              }
            });
            if (changedM) {
              mockDb.saveMeters(curM);
              applyIfChanged(setMeters, mockDb.getMeters());
            }
          }
        })
        .catch(() => {});
    }

    apiClient.getInstallations()
      .then(res => {
        if (res?.installations && Array.isArray(res.installations) && res.installations.length > 0) {
          const mergedInst = mockDb.mergeExternalInstallations(res.installations);
          applyIfChanged(setInstallationRequests, mergedInst);
        }
      })
      .catch(() => {});

    // 5. Sequence Billing Reconciliation FIRST, then fetch mobile readings sequentially
    const applyPostBillingsGraceScan = () => {
      try {
        scanAndUpdateAccounts();
        applyIfChanged(setConsumers, mockDb.getConsumers());
      } catch {
        // Non-blocking safeguard
      }
    };

    let fetchAndMergeMobileReadings = () => {};

    const runBillingsReconciliation = () => {
      const verifiedAndBilledLocal = mockDb
        .getReadings()
        .filter(r => r.status === 'verified' || isOfficialBillIssued(r));

      const billingsSig = verifiedAndBilledLocal
        .map(r => `${r.id}:${r.status}:${r.isBillingIssued ? 1 : 0}:${r.paymentStatus || 'unpaid'}:${r.paidAmount || 0}:${r.remainingBalance ?? ''}`)
        .join('|');

      const onReconcileDone = () => {
        fetchAndMergeMobileReadings();
      };

      if (verifiedAndBilledLocal.length > 0 && (withDelay || billingsSig !== lastPushedBillingsSigRef.current)) {
        lastPushedBillingsSigRef.current = billingsSig;
        apiClient
          .reconcileBillings({ readings: stripOversizedImagesForSync(verifiedAndBilledLocal) }, { skipLogging: true })
          .then((res) => {
            if (res?.readings && Array.isArray(res.readings) && res.readings.length > 0) {
              const merged = mockDb.mergeExternalReadings(res.readings);
              applyIfChanged(setReadings, [...merged]);
              applyPostBillingsGraceScan();
            }
          })
          .catch((err: any) => {
            if (err?.status === 429 || err?.isRateLimited) return;
            return apiClient
              .getBillings(undefined, { skipLogging: true })
              .then((res) => {
                if (res?.readings && Array.isArray(res.readings) && res.readings.length > 0) {
                  const merged = mockDb.mergeExternalReadings(res.readings);
                  applyIfChanged(setReadings, [...merged]);
                  applyPostBillingsGraceScan();
                }
              })
              .catch(() => {});
          })
          .finally(() => {
            onReconcileDone();
          });
      } else {
        apiClient
          .getBillings(undefined, { skipLogging: true })
          .then((res) => {
            if (res?.readings && Array.isArray(res.readings) && res.readings.length > 0) {
              const merged = mockDb.mergeExternalReadings(res.readings);
              applyIfChanged(setReadings, [...merged]);
              applyPostBillingsGraceScan();
            }
          })
          .catch(() => {})
          .finally(() => {
            onReconcileDone();
          });
      }
    };

    fetchAndMergeMobileReadings = () => {
      safeBackendFetch('/api/readings')
        .then(res => (res ? res.json() : null))
        .then(data => {
          const apiReadings: any[] = data?.readings || data?.data || [];
        if (Array.isArray(apiReadings) && apiReadings.length > 0) {
          const currentLocal = mockDb.getReadings();
          const currentConsumers = mockDb.getConsumers();
          let hasReadingChanges = false;

          apiReadings.forEach(ar => {
            if (!ar || !ar.id) return;
            if (ar.status === 'rejected') return;
            const cleanArAcc = String(ar.accountNumber || '').replace(/^#/, '').trim().toUpperCase();
            const cleanArMeter = String(ar.meterNumber || '').trim().toUpperCase();
            const hasIssuedArAcc = isRealIssuedAccountNumber(cleanArAcc);
            const matchedConsumer = currentConsumers.find(c => {
              const cAcc = String(c.accountNumber || '').replace(/^#/, '').trim().toUpperCase();
              const cMeter = String(c.meterNumber || '').trim().toUpperCase();
              if (hasIssuedArAcc && cAcc) return cAcc === cleanArAcc;
              return Boolean(
                (cleanArAcc && cAcc === cleanArAcc) ||
                (!hasIssuedArAcc && cleanArMeter && cMeter === cleanArMeter)
              );
            });

            // Resolve consumer's latest verified 5-digit odometer baseline (00000-99999)
            const priorVerifiedForConsumer = currentLocal
              .filter(lr => {
                if (!lr || lr.id === ar.id || lr.status === 'cancelled') return false;
                if (lr.status !== 'verified' && !isOfficialBillIssued(lr)) return false;
                const lrAcc = String(lr.accountNumber || '').replace(/^#/, '').trim().toUpperCase();
                const lrMeter = String(lr.meterNumber || '').trim().toUpperCase();
                return (cleanArAcc && lrAcc === cleanArAcc) || (cleanArMeter && lrMeter === cleanArMeter);
              })
              .sort(compareReadingsCanonical);

            const verifiedBaseline = priorVerifiedForConsumer.length > 0
              ? normalizeOdometerReading(priorVerifiedForConsumer[0].currentReading ?? priorVerifiedForConsumer[0].presentReading ?? 0)
              : normalizeOdometerReading(matchedConsumer?.currentReading ?? matchedConsumer?.presentReading ?? matchedConsumer?.previousReading ?? 0);

            const currVal = normalizeOdometerReading(ar.currentReading ?? ar.presentReading ?? 0);
            let rawPrev = ar.previousReading !== undefined ? normalizeOdometerReading(ar.previousReading) : verifiedBaseline;
            if (rawPrev === 0 && verifiedBaseline > 0 && (currVal >= verifiedBaseline || !isImplausibleRollover(verifiedBaseline, currVal))) {
              rawPrev = verifiedBaseline;
            }
            if (rawPrev > currVal && isImplausibleRollover(rawPrev, currVal)) {
              rawPrev = verifiedBaseline <= currVal || !isImplausibleRollover(verifiedBaseline, currVal) ? verifiedBaseline : 0;
            }
            const odoIngest = computeOdometerConsumption(rawPrev, currVal, ar.consumption);
            const prevVal = odoIngest.previousReading;
            const consumptionVal = odoIngest.consumption;

            const hasFieldConditionAlert = Boolean(
              ar.isAnomaly ||
              (ar.meterCondition && String(ar.meterCondition).trim().toUpperCase() !== 'NORMAL')
            );

            const hasHighUsageOrConditionAlert = consumptionVal >= 20 || hasFieldConditionAlert;

            const mappedStatus: MeterReading['status'] =
              ar.status === 'approved' || ar.status === 'verified'
                ? 'verified'
                : hasHighUsageOrConditionAlert
                  ? 'flagged_abnormal'
                  : 'pending';

            const existsIdx = currentLocal.findIndex(lr => lr.id === ar.id);
            if (existsIdx < 0) {
              const photo = ar.photoUrl || ar.imageUrl || ar.meterImageUrl || '';
              const cls = matchedConsumer?.consumerType === 'Commercial' ? 'Commercial' : 'Residential';
              const activeTariffCfg = getActiveTariffConfig();
              const computedBill = typeof ar.billAmount === 'number' && ar.billAmount > 0 && ar.tariffBaselineSchema === OFFICIAL_TARIFF_BASELINE_SCHEMA
                ? ar.billAmount
                : calculateWaterTariff(consumptionVal, cls, activeTariffCfg);
              const computedTax = calculateFranchiseTax(computedBill, activeTariffCfg);
              const computedPen = calculateLatePenalty(computedBill, activeTariffCfg);
              const computedGross = Math.round((computedBill + computedTax) * 100) / 100;
              const newReadingRecord: MeterReading = {
                id: ar.id,
                accountNumber: ar.accountNumber || matchedConsumer?.accountNumber || 'UNKNOWN',
                consumerName: ar.consumerName || matchedConsumer?.name || 'Consumer',
                address: matchedConsumer?.address || '',
                addressZone: matchedConsumer?.sitioZone || '',
                meterNumber: ar.meterNumber || matchedConsumer?.meterNumber || '',
                meterBrand: matchedConsumer?.meterBrand || 'EVER',
                classification: cls,
                previousReading: prevVal,
                presentReading: currVal,
                currentReading: currVal,
                consumption: consumptionVal,
                billAmount: computedBill,
                franchiseTax: computedTax,
                totalAmount: computedGross,
                penaltyAmount: computedPen,
                amountAfterDueDate: Math.round((computedGross + computedPen) * 100) / 100,
                appliedTariffVersion: ar.appliedTariffVersion || activeTariffCfg.version,
                tariffBaselineSchema: OFFICIAL_TARIFF_BASELINE_SCHEMA,
                readingDate: ar.readingDate || new Date().toISOString().split('T')[0],
                submittedAt: ar.submittedAt || new Date().toISOString(),
                billingPeriod: ar.billingPeriod || deriveBillingPeriodFromSchedule(ar.readingDate, ar.dueDate),
                meterReaderName: ar.readerName || ar.meterReaderName || 'Field Meter Officer',
                readerId: ar.readerId,
                route: ar.route || matchedConsumer?.barangay || 'Poblacion',
                status: mappedStatus,
                isBillingIssued: Boolean(
                  ar.isBillingIssued ||
                  ar.billingIssuedAt ||
                  ar.invoiceNumber ||
                  ar.paymentStatus === 'paid' ||
                  ar.paymentStatus === 'partial'
                ),
                billingIssuedAt: ar.billingIssuedAt,
                billingIssuedBy: ar.billingIssuedBy,
                invoiceNumber: ar.invoiceNumber,
                dueDate: ar.dueDate,
                paymentStatus:
                  ar.paymentStatus === 'paid' || ar.paymentStatus === 'partial'
                    ? ar.paymentStatus
                    : 'unpaid',
                paidAmount: typeof ar.paidAmount === 'number' ? ar.paidAmount : undefined,
                remainingBalance: typeof ar.remainingBalance === 'number' ? ar.remainingBalance : undefined,
                orNumber: ar.orNumber,
                paymentDate: ar.paymentDate,
                paymentMethod: ar.paymentMethod,
                imageUrl: photo,
                meterImageUrl: photo,
                gpsLocation: ar.coordinates
                  ? `${ar.coordinates.latitude}, ${ar.coordinates.longitude}`
                  : (ar.gpsLocation || ''),
                gpsAccuracy: typeof ar.gpsAccuracy === 'number' ? ar.gpsAccuracy : undefined,
                meterCondition: ar.meterCondition || undefined,
                ocrConfidence: typeof ar.ocrConfidence === 'number' ? ar.ocrConfidence : undefined,
                isAnomaly:
                  typeof ar.isAnomaly === 'boolean'
                    ? ar.isAnomaly || hasHighUsageOrConditionAlert
                    : hasHighUsageOrConditionAlert || undefined,
                anomalyReason:
                  ar.anomalyReason ||
                  (hasHighUsageOrConditionAlert ? 'High Usage / Condition Alert — Verify' : undefined),
                mobileSyncSource: ar.mobileSyncSource || undefined,
                notes: ar.notes || ''
              };
              currentLocal.unshift(newReadingRecord);
              hasReadingChanges = true;
            } else {
              const existingRec = currentLocal[existsIdx];
              const existingRawStatus = String(existingRec.status || '').trim().toLowerCase();
              const isExistingPendingLike =
                existingRawStatus === 'pending' ||
                existingRawStatus === 'flagged_abnormal' ||
                existingRawStatus === 'pending_approval';
              const nextStatus =
                existingRec.status === 'cancelled'
                  ? 'cancelled'
                  : mappedStatus === 'verified'
                    ? 'verified'
                    : isExistingPendingLike
                      ? mappedStatus
                      : existingRec.status;
              const photo = ar.photoUrl || ar.imageUrl || ar.meterImageUrl || '';
              const nextReaderName = existingRec.meterReaderName || ar.readerName || ar.meterReaderName || 'Field Meter Officer';
              const nextImg = existingRec.imageUrl || photo;
              const nextMeterImg = existingRec.meterImageUrl || photo || nextImg;
              const arUpdatedAtMs = Number(ar.updatedAt || ar.submittedAt ? Date.parse(ar.updatedAt || ar.submittedAt) || 0 : 0);
              const exUpdatedAtMs = Number((existingRec as any).updatedAt || existingRec.submittedAt ? Date.parse((existingRec as any).updatedAt || existingRec.submittedAt) || 0 : 0);
              const serverReadingEdited = isExistingPendingLike && arUpdatedAtMs >= exUpdatedAtMs && (
                existingRec.previousReading !== prevVal ||
                existingRec.currentReading !== currVal ||
                existingRec.consumption !== consumptionVal ||
                (ar.billingPeriod && existingRec.billingPeriod !== ar.billingPeriod) ||
                (ar.dueDate && existingRec.dueDate !== ar.dueDate) ||
                (ar.notes !== undefined && existingRec.notes !== ar.notes)
              );
              const cls = matchedConsumer?.consumerType === 'Commercial' ? 'Commercial' : (existingRec.classification || 'Residential');
              const activeTariffCfg = getActiveTariffConfig();
              const editedBill = serverReadingEdited
                ? (typeof ar.billAmount === 'number' && ar.tariffBaselineSchema === OFFICIAL_TARIFF_BASELINE_SCHEMA
                    ? ar.billAmount
                    : calculateWaterTariff(consumptionVal, cls, activeTariffCfg))
                : existingRec.billAmount;
              const editedTax = serverReadingEdited ? calculateFranchiseTax(editedBill || 0, activeTariffCfg) : existingRec.franchiseTax;
              const editedGross = serverReadingEdited
                ? Math.round(((editedBill || 0) + (editedTax || 0) + (existingRec.arrears || 0)) * 100) / 100
                : existingRec.totalAmount;

              if (
                existingRec.status !== nextStatus ||
                serverReadingEdited ||
                (nextReaderName && existingRec.meterReaderName !== nextReaderName) ||
                (nextImg && existingRec.imageUrl !== nextImg)
              ) {
                currentLocal[existsIdx] = {
                  ...existingRec,
                  status: nextStatus,
                  meterReaderName: nextReaderName,
                  imageUrl: nextImg,
                  meterImageUrl: nextMeterImg,
                  ...(serverReadingEdited
                    ? {
                        previousReading: prevVal,
                        presentReading: currVal,
                        currentReading: currVal,
                        consumption: consumptionVal,
                        billingPeriod: ar.billingPeriod || existingRec.billingPeriod,
                        dueDate: ar.dueDate || existingRec.dueDate,
                        notes: ar.notes !== undefined ? ar.notes : existingRec.notes,
                        billAmount: editedBill,
                        franchiseTax: editedTax,
                        totalAmount: editedGross,
                      }
                    : {}),
                  ...(hasHighUsageOrConditionAlert && !isExistingPendingLike
                    ? {}
                    : hasHighUsageOrConditionAlert
                      ? {
                          isAnomaly: true,
                          anomalyReason: existingRec.anomalyReason || ar.anomalyReason || 'High Usage / Condition Alert — Verify',
                        }
                      : {}),
                };
                hasReadingChanges = true;
              }
            }
          });

          if (hasReadingChanges) {
            mockDb.saveReadings([...currentLocal], { skipBackendSync: true });
            applyIfChanged(setReadings, mockDb.getReadings());
          }
        }
      })
      .catch(() => {
        // Fallback gracefully if running purely client-side
      });
    };

    runBillingsReconciliation();
  };

  const syncAdminReportsLive = () => {
    const localReports = mockDb.getReports();
    applyIfChanged(setReports, localReports);
    const nowMs = Date.now();
    if (nowMs - lastAdminReportsSyncRef.current < 10000) {
      return;
    }
    lastAdminReportsSyncRef.current = nowMs;
    if (localReports.length > 0) {
      apiClient
        .reconcileReports({ reports: localReports.slice(0, 30) }, { skipLogging: true })
        .then(res => {
          if (res?.reports && Array.isArray(res.reports)) {
            const merged = mockDb.mergeExternalReports(res.reports);
            applyIfChanged(setReports, merged);
          }
        })
        .catch((err: any) => {
          if (err?.status === 429 || err?.isRateLimited) return;
          apiClient
            .getReports(undefined, { skipLogging: true })
            .then(res => {
              if (res?.reports && Array.isArray(res.reports)) {
                const merged = mockDb.mergeExternalReports(res.reports);
                applyIfChanged(setReports, merged);
              }
            })
            .catch(() => {});
        });
    } else {
      apiClient
        .getReports(undefined, { skipLogging: true })
        .then(res => {
          if (res?.reports && Array.isArray(res.reports)) {
            const merged = mockDb.mergeExternalReports(res.reports);
            applyIfChanged(setReports, merged);
          }
        })
        .catch(() => {});
    }
  };

  useEffect(() => {
    ensureRealtimeFirestoreListeners('admin');
    loadAllDataFromStore();

    // 1. Instantaneous reactive sync when consumer or other components modify data in same window
    const handleDbUpdate = (e: Event) => {
      const changedKey = (e as CustomEvent)?.detail?.key as string | undefined;
      if (changedKey === 'twd_live_v4_notifications' || changedKey === 'twd_live_v4_audit') {
        applyIfChanged(setAuditLogs, mockDb.getAuditLogs());
        return;
      }
      applyIfChanged(setReports, mockDb.getReports());
      loadAllDataFromStore(false);
    };
    window.addEventListener('twd_database_updated', handleDbUpdate);

    // 2. Cross-tab synchronization when data changes in another browser tab
    const handleStorage = (e: StorageEvent) => {
      if (
        e.key === 'twd_live_v4_notifications' ||
        e.key === 'twd_live_v4_audit' ||
        (e.key === 'twd_sync_ping' && ((e.newValue || '').endsWith('_twd_live_v4_notifications') || (e.newValue || '').endsWith('_twd_live_v4_audit')))
      ) {
        applyIfChanged(setAuditLogs, mockDb.getAuditLogs());
        return;
      }
      if (e.key?.startsWith('twd_') || e.key === 'twd_sync_ping') {
        applyIfChanged(setReports, mockDb.getReports());
        loadAllDataFromStore(false);
      }
    };
    window.addEventListener('storage', handleStorage);

    // 3. Adaptive real-time auto-polling to catch live field mobile submissions (backup to live WebSocket)
    const pollTimer = setInterval(() => {
      if (typeof document !== 'undefined' && !document.hidden) {
        loadAllDataFromStore(false);
      }
    }, 15000);

    // 3b. Customer Service Reports & Replies background sync (throttled; instant push via WS & Firestore)
    const reportPollTimer = setInterval(() => {
      if (typeof document !== 'undefined' && !document.hidden) {
        syncAdminReportsLive();
      }
    }, 12000);

    const handleVisibilityChange = () => {
      if (typeof document !== 'undefined' && !document.hidden) {
        syncAdminReportsLive();
        loadAllDataFromStore(false);
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    // 4. Dedicated Live WebSocket + BroadcastChannel Stream for instant 0ms push events
    const cleanupWs = initRealtimeSocket((data) => {
      if (
        data.type === 'READER_REGISTERED_ACTIVE' ||
        data.type === 'READER_REGISTERED_PENDING' ||
        data.type === 'METER_READER_REGISTERED' ||
        data.type === 'staff:registered'
      ) {
        const incomingReader = data.payload?.reader;
        let existedBefore = false;
        if (incomingReader && incomingReader.name) {
          const incomingRoutes = resolveReaderAssignedRoutes(incomingReader);
          const joinedIncomingRoutes = incomingRoutes.join(', ');
          const currentReaders = mockDb.getReaders();
          const matchIdx = currentReaders.findIndex(lr =>
            (incomingReader.id && lr.id === incomingReader.id) ||
            (incomingReader.employeeId && lr.employeeId === incomingReader.employeeId) ||
            (incomingReader.username && lr.username && lr.username.toLowerCase() === String(incomingReader.username).toLowerCase())
          );
          existedBefore = matchIdx >= 0;
          const formattedReader: MeterReader = {
            ...(matchIdx >= 0 ? currentReaders[matchIdx] : {}),
            id: incomingReader.id || `reader-${Date.now()}`,
            name: incomingReader.name,
            username: incomingReader.username || incomingReader.name.toLowerCase().replace(/\s+/g, '_'),
            email: incomingReader.email || `${(incomingReader.username || incomingReader.name).toLowerCase().replace(/\s+/g, '_')}@tagoloanwater.gov.ph`,
            employeeId: incomingReader.employeeId || incomingReader.id,
            contactNumber: incomingReader.contactNumber || incomingReader.phone || 'N/A',
            assignedRoutes: incomingRoutes,
            targetRoute: joinedIncomingRoutes,
            zone: joinedIncomingRoutes,
            employmentStatus: incomingReader.employmentStatus === 'inactive' ? 'inactive' : 'active',
            completedReadings: incomingReader.completedReadings || 0,
            pendingReadings: incomingReader.pendingReadings || 0,
            performanceRating: incomingReader.performanceRating || 5.0,
            deviceInfo: incomingReader.deviceInfo,
            mobileSynced: true,
            password: incomingReader.password || incomingReader.pin,
            pin: incomingReader.pin || incomingReader.password
          };
          if (matchIdx >= 0) {
            currentReaders[matchIdx] = formattedReader;
          } else {
            currentReaders.unshift(formattedReader);
          }
          mockDb.saveReaders(currentReaders);
        }
        if (!existedBefore) {
          const readerKey = `admin-reader:${incomingReader?.id || incomingReader?.username || incomingReader?.employeeId || incomingReader?.name || 'new'}`;
          emitAdminToastOnce(
            readerKey,
            () => {
              toast.info(
                'Meter Reader Registered',
                data.payload?.message || 'New field staff registered via mobile app.',
                undefined,
                { sessionDedupeKey: readerKey }
              );
            },
            30000,
            true
          );
        }
        loadAllDataFromStore(false);
      } else if (data.type === 'READER_TERMINATED' || data.type === 'READER_ACCOUNT_TERMINATED' || data.type === 'staff:terminated') {
        if (data.payload?.readerId || data.payload?.username) {
          mockDb.deleteReader(data.payload.readerId || '', data.payload.employeeId, data.payload.email, data.payload.username, data.payload.name);
        }
        loadAllDataFromStore(false);
      } else if (
        data.type === 'READING_SUBMITTED_FOR_APPROVAL' ||
        data.type === 'reading:submitted' ||
        data.type === 'NEW_READING_SUBMITTED' ||
        data.type === 'readings:new' ||
        data.type === 'READINGS_BATCH_SYNCED'
      ) {
        const incomingReads = Array.isArray(data.payload?.readings)
          ? data.payload.readings
          : data.payload?.reading
            ? [data.payload.reading]
            : [];
        const existingReadings = mockDb.getReadings();
        const existingReadIds = new Set(existingReadings.map((r) => String(r.id || '').trim()).filter(Boolean));
        const incomingIds = incomingReads.map((r: any) => String(r?.id || '').trim()).filter(Boolean);
        const hasGenuineNewReadings =
          incomingIds.length === 0
            ? true
            : incomingIds.some((id: string) => !existingReadIds.has(id));

        if (incomingReads.length > 0) {
          const mergedReads = mockDb.mergeExternalReadings(incomingReads);
          applyIfChanged(setReadings, [...mergedReads]);
        }
        if (hasGenuineNewReadings) {
          const batchKey =
            incomingIds.length > 0
              ? `admin-readings:${incomingIds.slice().sort().slice(0, 8).join(',')}`
              : `admin-readings:batch:${String(data.payload?.message || '').trim().toLowerCase()}`;
          emitAdminToastOnce(
            batchKey,
            () => {
              toast.info(
                'Field Readings Received',
                data.payload?.message || 'Incoming meter readings queued for review.',
                undefined,
                incomingIds.length > 0
                  ? { sessionDedupeKey: batchKey }
                  : { dedupeKey: batchKey, cooldownMs: 30000 }
              );
            },
            30000,
            incomingIds.length > 0
          );
        }
        loadAllDataFromStore(false);
      } else if (
        data.type === 'PAYMENT_RECORDED' ||
        data.type === 'payment:recorded' ||
        data.type === 'CONSUMER_NOTIFICATION_CREATED'
      ) {
        if (Array.isArray(data.payload?.readings) && data.payload.readings.length > 0) {
          const mergedReads = mockDb.mergeExternalReadings(data.payload.readings);
          applyIfChanged(setReadings, mergedReads);
        } else if (data.payload?.reading) {
          const mergedReads = mockDb.mergeExternalReadings([data.payload.reading]);
          applyIfChanged(setReadings, mergedReads);
        }
        if (data.payload?.consumer) {
          const incConsumer = data.payload.consumer as Consumer;
          const incAccNorm = String(incConsumer.accountNumber || '').replace(/^#/, '').trim().toUpperCase();
          const currentLocalConsumers = mockDb.getConsumers();
          const matchIdx = currentLocalConsumers.findIndex(
            c =>
              (incAccNorm && String(c.accountNumber || '').replace(/^#/, '').trim().toUpperCase() === incAccNorm) ||
              (incConsumer.id && c.id === incConsumer.id)
          );
          if (matchIdx >= 0) {
            const nextConsumers = [...currentLocalConsumers];
            nextConsumers[matchIdx] = { ...nextConsumers[matchIdx], ...incConsumer };
            mockDb.saveConsumers(nextConsumers);
            applyIfChanged(setConsumers, nextConsumers);
          }
        }
        if (data.payload?.notification) {
          mockDb.mergeExternalNotifications([data.payload.notification]);
        }
        if (
          data.type !== 'CONSUMER_NOTIFICATION_CREATED' &&
          (data.payload?.source === 'consumer_portal' || data.payload?.notification?.type === 'receipt_upload')
        ) {
          const payAcc = String(data.payload?.accountNumber || data.payload?.consumer?.accountNumber || '').replace(/^#/, '').trim();
          const payOr = String(data.payload?.orNumber || data.payload?.reading?.orNumber || 'VERIFIED').trim();
          const payAmt = Number(data.payload?.amountPaid ?? data.payload?.reading?.paidAmount ?? 0);
          const payToastKey = `admin-consumer-pay:${payAcc}:${payOr}:${payAmt.toFixed(2)}`;
          emitAdminToastOnce(
            payToastKey,
            () => {
              toast.success(
                'Consumer Payment Cleared',
                `Account #${payAcc || 'Consumer'} settled ₱${payAmt.toFixed(2)} (OR #${payOr}). Payment modules updated live.`,
                5000,
                { sessionDedupeKey: payToastKey }
              );
            },
            15000,
            true
          );
        }
        loadAllDataFromStore(false);
      } else if (
        data.type === 'CONSUMER_REGISTERED' ||
        data.type === 'consumer:registered'
      ) {
        const incomingConsumer = data.payload?.consumer as Consumer | undefined;
        const regId = String(
          incomingConsumer?.id ||
          incomingConsumer?.linkedUserId ||
          incomingConsumer?.email ||
          incomingConsumer?.name ||
          Date.now()
        ).trim().toLowerCase();
        const regKey = `admin-consumer-new:${regId}`;
        emitAdminToastOnce(
          regKey,
          () => {
            toast.info(
              'New Consumer Registered',
              data.payload?.message ||
                `${incomingConsumer?.name || 'A new consumer'}${incomingConsumer?.barangay ? ` (Brgy. ${incomingConsumer.barangay})` : ''} registered and is awaiting review in the Consumers module.`,
              undefined,
              { sessionDedupeKey: regKey }
            );
          },
          30000,
          true
        );
        loadAllDataFromStore(false);
      } else if (
        data.type === 'CONSUMER_UPDATED' ||
        data.type === 'READER_APPROVED_ACTIVE' ||
        data.type === 'staff:status_updated' ||
        data.type === 'METER_STATUS_UPDATED' ||
        data.type === 'READING_REJECTED_REINSPECT'
      ) {
        if (data.type === 'CONSUMER_UPDATED' && data.payload?.consumer) {
          const incConsumer = data.payload.consumer as Consumer;
          const incAccNorm = String(incConsumer.accountNumber || '').replace(/^#/, '').trim().toUpperCase();
          const currentLocalConsumers = mockDb.getConsumers();
          const matchIdx = currentLocalConsumers.findIndex(
            c =>
              (incAccNorm && String(c.accountNumber || '').replace(/^#/, '').trim().toUpperCase() === incAccNorm) ||
              (incConsumer.id && c.id === incConsumer.id)
          );
          if (matchIdx >= 0) {
            const nextConsumers = [...currentLocalConsumers];
            nextConsumers[matchIdx] = { ...nextConsumers[matchIdx], ...incConsumer };
            mockDb.saveConsumers(nextConsumers);
            applyIfChanged(setConsumers, nextConsumers);
          }
          if (data.payload?.source === 'consumer_extension_requested') {
            const extKey = `admin-ext-req:${incAccNorm}:${incConsumer.extensionRequestedAt || incConsumer.extensionDays || 'pending'}`;
            emitAdminToastOnce(
              extKey,
              () => {
                toast.info(
                  'Extension Request Received',
                  data.payload?.message || `${incConsumer.name || 'Consumer'} (#${incConsumer.accountNumber}) requested a ${incConsumer.extensionDays || 5}-day disconnection extension.`,
                  5000,
                  { sessionDedupeKey: extKey }
                );
              },
              15000,
              true
            );
          }
        }
        loadAllDataFromStore(false);
      } else if (data.type === 'service:grace_period_scan_complete') {
        loadAllDataFromStore(false);
        setScannerStatus(getScannerStatus());
      } else if (data.type === 'tariff:updated') {
        if (data.payload?.config) {
          saveActiveTariffConfig(data.payload.config);
        }
        setActiveTariff(getActiveTariffConfig());
        loadAllDataFromStore(false);
      } else if (
        data.type === 'ANNOUNCEMENT_PUBLISHED' ||
        data.type === 'ANNOUNCEMENT_UPDATED' ||
        data.type === 'ANNOUNCEMENT_DELETED'
      ) {
        loadAllDataFromStore(false);
      } else if (data.type === 'CONSUMER_REPORT_CREATED' || data.type === 'consumer:report:created') {
        const incomingReport = data.payload?.report;
        const incomingReportId = String(incomingReport?.id || data.payload?.reportId || '').trim();
        const incomingTicket = String(incomingReport?.ticketNumber || data.payload?.ticketNumber || '').trim().toUpperCase();
        const existingReports = mockDb.getReports();
        const existedBefore = existingReports.some(
          (r) =>
            (incomingReportId && r.id === incomingReportId) ||
            (incomingTicket && r.ticketNumber?.trim().toUpperCase() === incomingTicket)
        );
        if (incomingReport) {
          const merged = mockDb.mergeExternalReports([incomingReport]);
          applyIfChanged(setReports, merged);
        }
        if (!existedBefore) {
          const reportKey = `admin-report-new:${incomingReportId || incomingTicket || Date.now()}`;
          emitAdminToastOnce(
            reportKey,
            () => {
              toast.warning(
                'New Consumer Concern Filed',
                data.payload?.message || `${data.payload?.consumerName || 'A consumer'} submitted report #${incomingTicket || incomingReportId}`,
                undefined,
                { sessionDedupeKey: reportKey }
              );
            },
            30000,
            true
          );
        }
        syncAdminReportsLive();
      } else if (
        data.type === 'CONSUMER_REPORT_REPLY' ||
        data.type === 'CONSUMER_REPLIED_TO_REPORT' ||
        data.type === 'consumer:report:replied' ||
        data.type === 'ADMIN_REPLIED_TO_REPORT' ||
        data.type === 'REPORT_STATUS_CHANGED' ||
        data.type === 'CONSUMER_REPORT_UPDATED'
      ) {
        if (data.payload?.report) {
          const merged = mockDb.mergeExternalReports([data.payload.report]);
          applyIfChanged(setReports, merged);
        }
        syncAdminReportsLive();
      } else if (data.type === 'INSTALLATION_REQUEST_SUBMITTED') {
        const incomingReq = data.payload?.request;
        const incomingInstId = String(incomingReq?.id || '').trim();
        const incomingAppNo = String(incomingReq?.applicationNumber || data.payload?.applicationNumber || '').trim().toUpperCase();
        const existingInstallations = mockDb.getInstallationRequests();
        const existedBefore = existingInstallations.some(
          (inst) =>
            (incomingInstId && inst.id === incomingInstId) ||
            (incomingAppNo && inst.applicationNumber?.trim().toUpperCase() === incomingAppNo)
        );
        if (incomingReq) {
          const mergedInst = mockDb.mergeExternalInstallations([incomingReq]);
          applyIfChanged(setInstallationRequests, mergedInst);
        } else {
          applyIfChanged(setInstallationRequests, mockDb.getInstallationRequests());
        }
        if (!existedBefore) {
          const instKey = `admin-inst-new:${incomingInstId || incomingAppNo || Date.now()}`;
          emitAdminToastOnce(
            instKey,
            () => {
              toast.info(
                'New Meter Installation Request',
                data.payload?.message ||
                  `${data.payload?.consumerName || 'A newly registered consumer'} submitted application ${incomingAppNo} for meter installation.`,
                undefined,
                { sessionDedupeKey: instKey }
              );
            },
            30000,
            true
          );
        }
        loadAllDataFromStore(false);
      } else if (data.type === 'INSTALLATION_REQUEST_UPDATED') {
        if (data.payload?.request) {
          const mergedInst = mockDb.mergeExternalInstallations([data.payload.request]);
          applyIfChanged(setInstallationRequests, mergedInst);
        } else {
          applyIfChanged(setInstallationRequests, mockDb.getInstallationRequests());
        }
        loadAllDataFromStore(false);
      }
    });

    // 5. Subscribe to local tariff update events
    const handleTariffUpdated = (e: any) => {
      if (e?.detail) {
        setActiveTariff(e.detail);
      } else {
        setActiveTariff(getActiveTariffConfig());
      }
    };
    window.addEventListener('twd_tariff_updated', handleTariffUpdated);

    // 6. Subscribe to automated grace period background scanner
    const unsubscribeScanner = subscribeToScanner((status) => {
      setScannerStatus(status);
    });

    return () => {
      window.removeEventListener('twd_database_updated', handleDbUpdate);
      window.removeEventListener('storage', handleStorage);
      window.removeEventListener('twd_tariff_updated', handleTariffUpdated);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      clearInterval(pollTimer);
      clearInterval(reportPollTimer);
      cleanupWs();
      unsubscribeScanner();
    };
  }, []);

  // Manual Trigger: Scan Account Grace Periods Now
  const handleTriggerManualGracePeriodScan = () => {
    setIsManualScanning(true);
    try {
      const summary = scanAndUpdateAccounts();
      setConsumers(mockDb.getConsumers());
      setReadings(mockDb.getReadings());
      setScannerStatus(getScannerStatus());
      toast.success(
        'Grace Period Scan Complete',
        `Evaluated ${summary.scannedCount} accounts. ${summary.updatedToDisconnectionCount} updated to Disconnection Notice. ${summary.restoredToActiveCount} restored to Active.`
      );
    } catch (e: any) {
      toast.error('Scan Error', e?.message || 'Failed to complete background grace period scan.');
    } finally {
      setTimeout(() => setIsManualScanning(false), 500);
    }
  };

  // Action: Open Consumer View/Edit/Issue IDs Modal
  const handleOpenConsumerModal = (c: Consumer, initialTab: 'view' | 'edit' | 'issue_ids' = 'view') => {
    setSelectedConsumerModal(c);
    setConsumerModalTab(initialTab);
    setIssueSuccessMessage(null);
    setCopiedIssueInfo(false);
    
    // Populate edit fields
    setModalEditName(c.name || '');
    setModalEditEmail(c.email || '');
    setModalEditContactNumber(c.contactNumber || '');
    setModalEditAddress(c.address || '');
    setModalEditConsumerType(c.consumerType || 'Residential');
    setModalEditBusinessName(c.businessName || '');
    setModalEditBusinessType(c.businessType || '');
    setModalEditHouseholdInfo(c.householdInfo || '');
    const normalizedCStatus = normalizeConsumerStatus(c.status, Boolean(c.isDisconnected));
    setModalEditStatus(
      !c.status || isPendingConsumerStatus(normalizedCStatus) ? 'active' : (normalizedCStatus as any)
    );

    // Populate issue IDs fields (generate suggested account number and meter tag number if unissued)
    const isAlreadyOfficiallyIssued = isRealIssuedAccountNumber(c.accountNumber);

    if (isAlreadyOfficiallyIssued) {
      setModalIssueAccountNumber(c.accountNumber);
      setModalIssueMeterNumber(c.meterNumber || '');
    } else {
      // Suggest sequential/barangay-based account number with guaranteed uniqueness
      const brgCode = c.barangayId || 'TWD';
      const allCons = mockDb.getConsumers();
      const allMtrs = mockDb.getMeters();

      let suggestedAcc = '';
      for (let i = 0; i < 50; i++) {
        const rand = Math.floor(1000 + Math.random() * 9000);
        const cand = `${brgCode}-${rand}`;
        if (!allCons.some(item => item.accountNumber?.toUpperCase() === cand.toUpperCase())) {
          suggestedAcc = cand;
          break;
        }
      }
      if (!suggestedAcc) suggestedAcc = `${brgCode}-${Date.now().toString().slice(-4)}`;

      let suggestedMeter = '';
      for (let i = 0; i < 50; i++) {
        const randM = Math.floor(10000 + Math.random() * 90000);
        const candM = `MT-${randM}`;
        if (!allCons.some(item => item.meterNumber?.toUpperCase() === candM.toUpperCase()) &&
            !allMtrs.some(item => item.meterNumber?.toUpperCase() === candM.toUpperCase())) {
          suggestedMeter = candM;
          break;
        }
      }
      if (!suggestedMeter) suggestedMeter = `MT-${Date.now().toString().slice(-5)}`;

      setModalIssueAccountNumber(suggestedAcc);
      setModalIssueMeterNumber(c.meterNumber && !c.meterNumber.toUpperCase().startsWith('PENDING') ? c.meterNumber : suggestedMeter);
    }
  };

  // Action: Delete / Terminate Consumer Account (Full Erasure & Purge)
  const executeDeleteConsumer = (c: Consumer) => {
    const cleanTargetAcc = String(c.accountNumber || '').replace(/^#/, '').trim().toUpperCase();
    // Permanent erasure across mockDb, user accounts, meters, readings, and firestore
    mockDb.deleteConsumer(c.accountNumber, c.email, c.linkedUserId);
    if (cleanTargetAcc && isRealIssuedAccountNumber(cleanTargetAcc)) {
      const purgedReadingIds = readings
        .filter(r => String(r.accountNumber || '').replace(/^#/, '').trim().toUpperCase() === cleanTargetAcc)
        .map(r => r.id);
      purgedReadingIds.forEach(id => mockDb.deleteReading(id));
      setReadings(prev => prev.filter(r => String(r.accountNumber || '').replace(/^#/, '').trim().toUpperCase() !== cleanTargetAcc));
    }

    // Sync deletion with backend API
    const deleteId = c.accountNumber || c.email || c.linkedUserId || '';
    if (deleteId) {
      safeBackendFetch(`/api/consumers/${encodeURIComponent(deleteId)}`, {
        method: 'DELETE'
      }).catch(() => {});
    }

    sendRealtimeMessage('CONSUMER_DELETED', {
      identifier: deleteId,
      accountNumber: c.accountNumber,
      email: c.email,
      linkedUserId: c.linkedUserId,
    });

    if (selectedConsumerModal && (
      (c.accountNumber && selectedConsumerModal.accountNumber === c.accountNumber) ||
      (c.email && selectedConsumerModal.email === c.email) ||
      (c.linkedUserId && selectedConsumerModal.linkedUserId === c.linkedUserId)
    )) {
      setSelectedConsumerModal(null);
    }

    mockDb.addAuditLog(
      currentUser.id,
      currentUser.name,
      'admin',
      'Purge and Terminate Consumer Account',
      `Permanently terminated and fully erased consumer account ${c.accountNumber ? `#${c.accountNumber}` : 'Pending Profile'} (${c.name}, Email: ${c.email || 'N/A'}).`
    );

    loadAllDataFromStore();
    window.dispatchEvent(new Event('twd_database_updated'));
    toast.error('Consumer Account Erased', `Consumer record for "${c.name}" has been permanently purged and erased.`);
  };

  const handleDeleteConsumer = (c: Consumer) => {
    setConfirmDialog({
      isOpen: true,
      title: 'Permanent Account Termination',
      message: `Are you sure you want to permanently delete and erase consumer "${c.name}" (${c.accountNumber ? `Account #${c.accountNumber}` : 'Pending Application'})?\n\nFull Account Termination:\n• Permanently removes consumer profile from database\n• Erases all consumer portal login credentials and user accounts\n• Unlinks and frees any assigned water meters\n• Purges record from active billing rolls`,
      confirmLabel: 'Permanently Erase',
      confirmVariant: 'danger',
      onConfirm: () => executeDeleteConsumer(c)
    });
  };

  // Action: Update Consumer Details (Edit Tab in Modal)
  const handleUpdateConsumerDetails = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedConsumerModal) return;

    // Validate 11-digit mobile number and duplicate detection
    const cleanPhone = normalizePhoneNumber(modalEditContactNumber);
    if (!cleanPhone || cleanPhone.length !== 11 || !cleanPhone.startsWith('09')) {
      toast.error('Invalid Mobile Number', 'Mobile number must be exactly 11 digits starting with 09 (e.g. 09171234567).');
      return;
    }

    const existingPhone = detectExistingPhoneAccount(cleanPhone, {
      accountNumber: selectedConsumerModal.accountNumber,
      email: selectedConsumerModal.email,
      linkedUserId: selectedConsumerModal.linkedUserId
    });
    if (existingPhone) {
      toast.error('Duplicate Mobile Number Blocked', `Mobile number "${cleanPhone}" is already assigned to "${existingPhone.name}". Duplicate phone numbers are strictly prohibited in the system.`);
      return;
    }

    const hasIssuedAccount = isRealIssuedAccountNumber(selectedConsumerModal.accountNumber);
    const prevNormStatus = normalizeConsumerStatus(selectedConsumerModal.status, Boolean(selectedConsumerModal.isDisconnected));
    const nextEditStatus: Consumer['status'] = hasIssuedAccount
      ? normalizeConsumerStatus(modalEditStatus || 'active', modalEditStatus === 'disconnected')
      : (isPendingConsumerStatus(selectedConsumerModal.status) ? selectedConsumerModal.status : 'pending_approval');
    const clearNoticeFields = nextEditStatus === 'active';
    const isManualNotice = nextEditStatus === 'Disconnection Notice';
    const nowStatusIso = new Date().toISOString();
    const defaultCutoffDate = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
    const updated: Consumer = {
      ...selectedConsumerModal,
      name: modalEditName,
      email: modalEditEmail,
      contactNumber: cleanPhone,
      address: modalEditAddress,
      consumerType: modalEditConsumerType,
      businessName: modalEditConsumerType === 'Commercial' ? modalEditBusinessName : undefined,
      businessType: modalEditConsumerType === 'Commercial' ? modalEditBusinessType : undefined,
      householdInfo: modalEditConsumerType === 'Residential' ? modalEditHouseholdInfo : undefined,
      status: nextEditStatus,
      isDisconnected: nextEditStatus === 'disconnected',
      ...(nextEditStatus === 'disconnected'
        ? {
            disconnectedAt: selectedConsumerModal.disconnectedAt || nowStatusIso,
            manualDisconnectionNotice: undefined,
          }
        : {}),
      ...(isManualNotice
        ? {
            manualDisconnectionNotice: true,
            disconnectionNoticeDate: selectedConsumerModal.disconnectionNoticeDate || nowStatusIso,
            disconnectionCutoffDate: selectedConsumerModal.disconnectionCutoffDate || defaultCutoffDate,
          }
        : {}),
      profileUpdatedAt: nowStatusIso,
      statusUpdatedAt: nextEditStatus !== prevNormStatus ? nowStatusIso : (selectedConsumerModal.statusUpdatedAt || nowStatusIso),
      ...(clearNoticeFields ? {
        disconnectionNoticeDate: undefined,
        disconnectionCutoffDate: undefined,
        manualDisconnectionNotice: undefined,
        blockReason: undefined,
        disconnectedAt: undefined,
        disconnectionReason: undefined,
        extensionStatus: undefined,
        extensionGrantedUntil: undefined,
        gracePeriodOverdueDays: 0,
        unpaidCyclesCount: 0,
      } : {}),
    };

    const newConsumers = consumers.map(item => {
      const hasStrongKey = Boolean(
        selectedConsumerModal.accountNumber ||
        selectedConsumerModal.email ||
        selectedConsumerModal.linkedUserId
      );
      const selAccClean = String(selectedConsumerModal.accountNumber || '').replace(/^#/, '').trim().toUpperCase();
      const itemAccClean = String(item.accountNumber || '').replace(/^#/, '').trim().toUpperCase();
      const isTarget =
        (selAccClean && itemAccClean && itemAccClean === selAccClean) ||
        (selectedConsumerModal.email && item.email && item.email.toLowerCase() === selectedConsumerModal.email.toLowerCase()) ||
        (selectedConsumerModal.linkedUserId && item.linkedUserId === selectedConsumerModal.linkedUserId) ||
        (!hasStrongKey &&
          !item.accountNumber &&
          !item.email &&
          !item.linkedUserId &&
          selectedConsumerModal.name &&
          item.name &&
          item.name.toLowerCase() === selectedConsumerModal.name.toLowerCase() &&
          item.barangay === selectedConsumerModal.barangay);
      return isTarget ? updated : item;
    });
    mockDb.saveConsumers(newConsumers);
    setConsumers(newConsumers);
    setSelectedConsumerModal(updated);

    // Keep linked Water Meter status synchronized when Admin toggles Disconnected <-> Active via Edit modal
    if (hasIssuedAccount && (nextEditStatus === 'disconnected' || (prevNormStatus === 'disconnected' && nextEditStatus === 'active'))) {
      const targetMeterStatus: 'active' | 'inactive' = nextEditStatus === 'disconnected' ? 'inactive' : 'active';
      const targetAccUpper = String(updated.accountNumber || '').replace(/^#/, '').trim().toUpperCase();
      const targetMeterUpper = String(updated.meterNumber || '').trim().toUpperCase();
      const changedMeters: WaterMeter[] = [];
      const nextMetersList = mockDb.getMeters().map(m => {
        const mAcc = String(m.linkedAccountNumber || '').replace(/^#/, '').trim().toUpperCase();
        const mNum = String(m.meterNumber || '').trim().toUpperCase();
        if ((targetAccUpper && mAcc === targetAccUpper) || (targetMeterUpper && mNum === targetMeterUpper)) {
          const nextM: WaterMeter = {
            ...m,
            status: targetMeterStatus,
            statusUpdatedAt: nowStatusIso,
            remarks:
              targetMeterStatus === 'inactive'
                ? `Disconnected via Admin Consumer Profile on ${new Date().toLocaleDateString('en-US')}`
                : `Reconnected via Admin Consumer Profile on ${new Date().toLocaleDateString('en-US')}`,
          };
          changedMeters.push(nextM);
          return nextM;
        }
        return m;
      });
      if (changedMeters.length > 0) {
        mockDb.saveMeters(nextMetersList);
        setMeters(nextMetersList);
        apiClient.reconcileMeters(changedMeters).catch(() => {});
        changedMeters.forEach(um => {
          apiClient.syncMeterStatus(um.meterNumber, {
            status: targetMeterStatus,
            remarks: um.remarks,
            updatedBy: currentUser.name,
            linkedAccountNumber: updated.accountNumber,
          }).catch(() => {});
        });
      }
    }

    // Keep linked consumer user login record synced with updated name/email/phone
    const currentUsersList = mockDb.getUsers();
    let usersModified = false;
    const syncedUsersList = currentUsersList.map(u => {
      if (u.role !== 'consumer') return u;
      const matchesUser =
        (updated.linkedUserId && u.id === updated.linkedUserId) ||
        (selectedConsumerModal.email && u.email && u.email.toLowerCase() === selectedConsumerModal.email.toLowerCase()) ||
        (updated.accountNumber && u.linkedAccountNumber && u.linkedAccountNumber.toUpperCase() === updated.accountNumber.toUpperCase());
      if (!matchesUser) return u;
      usersModified = true;
      return {
        ...u,
        name: updated.name || u.name,
        email: updated.email || u.email,
        contactNumber: updated.contactNumber || u.contactNumber,
      };
    });
    if (usersModified) {
      mockDb.saveUsers(syncedUsersList);
    }

    if (hasIssuedAccount) {
      pushIssuedConsumerToFirestore(updated, undefined, undefined, true).catch(() => {});
      apiClient.reconcileConsumers([updated]).catch(() => {});
    }

    // Sync update to backend server & push live realtime update to Consumer Portal
    safeBackendFetch('/api/consumers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updated)
    }).catch(() => {});

    sendRealtimeMessage('CONSUMER_UPDATED', {
      source: 'admin_profile_edit',
      consumer: updated,
      accountNumber: updated.accountNumber,
      consumerEmail: updated.email,
      userId: updated.linkedUserId,
      status: updated.status,
    });

    mockDb.addAuditLog(
      currentUser.id,
      currentUser.name,
      'admin',
      'Edit Consumer Profile',
      `Updated profile details for consumer #${selectedConsumerModal.accountNumber} (${updated.name}). Status: ${updated.status}.`
    );

    loadAllDataFromStore();
    window.dispatchEvent(new Event('twd_database_updated'));
    toast.success('Consumer Details Updated', `Profile details for ${updated.name} updated successfully. All records synchronized.`);
  };

  // Action: Issue / Update IDs & Meter Tag (Issue IDs Tab in Consumers Modal)
  const handleIssueIdentifiers = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedConsumerModal) return;

    // Check if account already has an issued active record
    const isAlreadyOfficiallyIssued = Boolean(
      isRealIssuedAccountNumber(selectedConsumerModal.accountNumber) &&
      !isPendingConsumerStatus(selectedConsumerModal.status)
    );

    const newAccNum = modalIssueAccountNumber.trim().toUpperCase();

    if (!newAccNum) {
      toast.error('Account Number Required', 'Please provide a valid Account Number.');
      return;
    }

    const previousAccountNumber = selectedConsumerModal.accountNumber;
    const previousEmail = selectedConsumerModal.email?.trim().toLowerCase();
    const previousUserId = selectedConsumerModal.linkedUserId;
    const previousName = selectedConsumerModal.name?.trim().toLowerCase();

    // =========================================================================
    // CASE 1: CONSUMER ALREADY HAS ISSUED ACCOUNT - ALLOW ACCOUNT NUMBER CHANGE
    // (Physical Meter Tag and Serial Tag remain fixed as unique hardware entities)
    // =========================================================================
    if (isAlreadyOfficiallyIssued) {
      if (newAccNum === previousAccountNumber) {
        toast.info('No Changes Detected', `Account Number is already set to #${newAccNum}.`);
        return;
      }

      // Strict Duplicate Account Number Verification
      const duplicateAccCheck = checkDuplicateAccountNumber(newAccNum, selectedConsumerModal);
      if (duplicateAccCheck) {
        toast.error('Duplicate Account Number Blocked', duplicateAccCheck.message);
        return;
      }

      // Retain the permanent assigned Meter Tag Number
      const preservedMeterNum = selectedConsumerModal.meterNumber || `MT-${Math.floor(10000 + Math.random() * 90000)}`;

      const updated: Consumer = {
        ...selectedConsumerModal,
        accountNumber: newAccNum,
        meterNumber: preservedMeterNum,
        status: 'active',
        isRegistered: true
      };

      // 1. Update consumers registry
      const newConsumers = consumers.map(item => {
        const isMatch = (previousAccountNumber && item.accountNumber === previousAccountNumber) ||
                        (previousEmail && item.email && item.email.trim().toLowerCase() === previousEmail) ||
                        (previousUserId && item.linkedUserId === previousUserId);
        return isMatch ? updated : item;
      });
      mockDb.saveConsumers(newConsumers);
      setConsumers(newConsumers);
      setSelectedConsumerModal(updated);
      setModalEditStatus('active');

      // 2. Cascade Account Number update across historical and active Meter Readings
      const allReadings = mockDb.getReadings();
      let readingsUpdated = false;
      const updatedReadings = allReadings.map(r => {
        if (previousAccountNumber && r.accountNumber === previousAccountNumber) {
          readingsUpdated = true;
          return {
            ...r,
            accountNumber: newAccNum,
            consumerName: updated.name
          };
        }
        return r;
      });
      if (readingsUpdated) {
        mockDb.saveReadings(updatedReadings);
        setReadings(updatedReadings);
      }

      // 3. Update linked Water Meter record in meters registry
      const allMeters = mockDb.getMeters();
      const updatedMeters = allMeters.map(m => {
        if ((preservedMeterNum && m.meterNumber === preservedMeterNum) || (previousAccountNumber && m.linkedAccountNumber === previousAccountNumber)) {
          return {
            ...m,
            meterNumber: preservedMeterNum,
            linkedAccountNumber: newAccNum,
            status: 'active' as const
          };
        }
        return m;
      });
      mockDb.saveMeters(updatedMeters);
      setMeters(updatedMeters);

      // 4. Update linked User login credentials in user database
      const allUsers = mockDb.getUsers();
      const updatedUsers = allUsers.map(u => {
        const isUserMatch = (previousUserId && u.id === previousUserId) ||
                            (previousEmail && u.email && u.email.trim().toLowerCase() === previousEmail) ||
                            (previousAccountNumber && u.linkedAccountNumber === previousAccountNumber);
        if (isUserMatch) {
          return {
            ...u,
            linkedAccountNumber: newAccNum,
            status: 'active' as const
          };
        }
        return u;
      });
      mockDb.saveUsers(updatedUsers);

      // 5. Update active session user if currently logged in
      const activeSessionUser = mockDb.getCurrentUser();
      if (activeSessionUser) {
        const isSessionMatch = (previousUserId && activeSessionUser.id === previousUserId) ||
                               (previousEmail && activeSessionUser.email && activeSessionUser.email.trim().toLowerCase() === previousEmail) ||
                               (previousAccountNumber && activeSessionUser.linkedAccountNumber === previousAccountNumber);
        if (isSessionMatch) {
          mockDb.setCurrentUser({
            ...activeSessionUser,
            linkedAccountNumber: newAccNum,
            status: 'active'
          });
        }
      }

      // 6. Direct Firestore sync
      if (previousUserId) {
        syncDocToFirestore(COLLECTIONS.CONSUMERS, previousUserId, updated);
        syncDocToFirestore(COLLECTIONS.USERS, previousUserId, {
          id: previousUserId,
          email: updated.email,
          name: updated.name,
          role: 'consumer',
          status: 'active',
          linkedAccountNumber: newAccNum
        });
      }
      if (previousEmail) {
        const emailDocId = `email_${previousEmail.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
        syncDocToFirestore(COLLECTIONS.CONSUMERS, emailDocId, updated);
        syncDocToFirestore(COLLECTIONS.USERS, emailDocId, {
          email: updated.email,
          name: updated.name,
          role: 'consumer',
          status: 'active',
          linkedAccountNumber: newAccNum
        });
      }
      syncDocToFirestore(COLLECTIONS.CONSUMERS, newAccNum, updated);

      // 7. Backend API sync
      safeBackendFetch('/api/consumers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updated)
      }).catch(() => {});

      // 8. Add Audit Log & Announcement Notification
      mockDb.addAuditLog(
        currentUser.id,
        currentUser.name,
        'admin',
        'Update Account Number',
        `Updated Account Number from #${previousAccountNumber} to #${newAccNum} for ${updated.name}. Preserved permanent Meter Tag #${preservedMeterNum}.`
      );

      const updatedIdNotif = mockDb.addNotification({
        accountNumber: newAccNum,
        consumerId: updated.id,
        userId: updated.linkedUserId,
        consumerEmail: updated.email,
        title: `Account Number Updated to #${newAccNum}`,
        message: `Your water service account identifier has been officially updated to #${newAccNum} by Tagoloan Water District Administration. Your Meter Tag Number (#${preservedMeterNum}) remains permanently assigned.`,
        type: 'account_issue'
      });

      // Update past notifications to point to the new account number
      mockDb.updateConsumerNotifications(
        {
          userId: updated.linkedUserId,
          email: updated.email,
          consumerId: updated.id,
          oldAccountNumber: previousAccountNumber
        },
        {
          accountNumber: newAccNum,
          consumerId: updated.id,
          userId: updated.linkedUserId,
          consumerEmail: updated.email
        }
      );

      // Ensure Cloud Firestore & Backend Reconcile Store receive updated consumer, active user, and notification across all devices
      const matchedUpdatedUser = updatedUsers.find(u =>
        (previousUserId && u.id === previousUserId) ||
        (previousEmail && u.email && u.email.trim().toLowerCase() === previousEmail) ||
        u.linkedAccountNumber === newAccNum
      );
      pushIssuedConsumerToFirestore(updated, updatedIdNotif, matchedUpdatedUser, true, previousAccountNumber).catch(() => {});
      safeBackendFetch('/api/consumers/reconcile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-portal': 'admin', 'x-role': 'admin' },
        body: JSON.stringify({
          consumers: [updated],
          users: matchedUpdatedUser ? [matchedUpdatedUser] : [],
          notifications: [updatedIdNotif]
        })
      }).catch(() => {});

      // Push instant WebSocket confirmation + notification to Consumer Portal
      sendRealtimeMessage('CONSUMER_IDS_ISSUED', {
        consumer: updated,
        notification: updatedIdNotif,
        accountNumber: newAccNum,
        meterNumber: preservedMeterNum,
        email: updated.email,
        linkedUserId: updated.linkedUserId,
        previousAccountNumber,
        isUpdate: true
      });

      // 9. Dispatch instant UI sync events
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('twd_database_updated', { detail: { key: 'twd_live_v4_consumers', timestamp: Date.now() } }));
        window.dispatchEvent(new CustomEvent('twd_database_updated', { detail: { key: 'twd_live_v4_users', timestamp: Date.now() } }));
        window.dispatchEvent(new CustomEvent('twd_database_updated', { detail: { key: 'twd_live_v4_readings', timestamp: Date.now() } }));
        window.dispatchEvent(new CustomEvent('twd_database_updated', { detail: { key: 'twd_live_v4_notifications', timestamp: Date.now() } }));
      }

      // 10. Display rich in-modal message banner and toast notification
      setIssueSuccessMessage({
        title: 'Account Number Updated Successfully!',
        message: `Account Number has been officially updated from #${previousAccountNumber} to #${newAccNum} for ${updated.name}. Meter Tag Number #${preservedMeterNum} remains permanently assigned. All billing ledgers, historical readings, and consumer login credentials have been re-indexed.`,
        accNum: newAccNum,
        meterNum: preservedMeterNum,
        consumerName: updated.name,
        isUpdate: true
      });

      toast.success(
        'Account Number Updated',
        `Successfully updated Account #${newAccNum} for ${updated.name}. Meter Tag #${preservedMeterNum} preserved.`,
        6000
      );
      return;
    }

    // =========================================================================
    // CASE 2: FIRST-TIME ISSUANCE FOR PENDING CONSUMER - STRICT GATING & UNIQUENESS CHECKS
    // =========================================================================
    const allInstallationReqs = mockDb.getInstallationRequests();
    const issuanceGate = canAdminIssueIdentifiersForConsumer(selectedConsumerModal, allInstallationReqs);
    if (!issuanceGate.allowed) {
      toast.error(
        issuanceGate.requiresWaterMeterIdFirst
          ? 'Water Meter ID Required First'
          : 'Installation Confirmation Required',
        issuanceGate.reason || 'Official Account Number and Meter Tag Number cannot be issued until the water meter installation is confirmed as Installed and its Water Meter ID is issued in Water Meters.'
      );
      return;
    }

    const linkedReq =
      issuanceGate.latestRequest ||
      filterInstallationRequestsForConsumer(selectedConsumerModal, allInstallationReqs)[0] ||
      null;

    const rawMeterInput = modalIssueMeterNumber.trim().toUpperCase();
    const fallbackConsumerMeter =
      selectedConsumerModal.meterNumber && !isPendingMeterTag(selectedConsumerModal.meterNumber)
        ? selectedConsumerModal.meterNumber.trim().toUpperCase()
        : '';
    const newMeterNum = rawMeterInput || fallbackConsumerMeter || `MT-${Math.floor(10000 + Math.random() * 90000)}`;

    if (isPendingMeterTag(newMeterNum)) {
      toast.error('Valid Meter Tag Required', 'Please provide an official Meter Tag Number (e.g. MT-88204).');
      return;
    }

    // 1. Strict Duplicate Account Number Check
    const accDupCheck = checkDuplicateAccountNumber(newAccNum, selectedConsumerModal);
    if (accDupCheck) {
      toast.error('Duplicate Account Number Blocked', accDupCheck.message);
      return;
    }

    // 2. Strict Duplicate Meter Tag Number Check
    if (newMeterNum) {
      const meterDupCheck = checkDuplicateMeterTag(newMeterNum, selectedConsumerModal);
      if (meterDupCheck) {
        toast.error('Duplicate Meter Tag Blocked', meterDupCheck.message);
        return;
      }
    }

    const nowIso = new Date().toISOString();
    const updated: Consumer = {
      ...selectedConsumerModal,
      accountNumber: newAccNum,
      meterNumber: newMeterNum,
      status: 'active',
      isRegistered: true,
      ...(linkedReq
        ? {
            installationRequestId: linkedReq.id,
            applicationNumber: linkedReq.applicationNumber || selectedConsumerModal.applicationNumber,
            installationStatus: 'Installed' as const,
            accountValidationStatus: 'validated' as const,
            meterBrand: linkedReq.meterBrand || selectedConsumerModal.meterBrand,
            meterSize: linkedReq.meterSize || selectedConsumerModal.meterSize,
          }
        : {}),
    };

    // 1. Update consumers list (match by previousAccountNumber, previousEmail, previousUserId, or previousName when email/uid do not conflict)
    let matchedAny = false;
    const newConsumers = consumers.map(item => {
      const sameNameNoConflict =
        previousName &&
        item.name &&
        item.name.trim().toLowerCase() === previousName &&
        (!previousEmail || !item.email || item.email.trim().toLowerCase() === previousEmail) &&
        (!previousUserId || !item.linkedUserId || item.linkedUserId === previousUserId) &&
        (item.barangay === selectedConsumerModal.barangay || !item.accountNumber || item.accountNumber.toUpperCase().startsWith('PENDING'));
      const isMatch = (previousAccountNumber && item.accountNumber === previousAccountNumber) ||
                      (previousEmail && item.email && item.email.trim().toLowerCase() === previousEmail) ||
                      (previousUserId && item.linkedUserId === previousUserId) ||
                      sameNameNoConflict;
      if (isMatch) {
        matchedAny = true;
        return updated;
      }
      return item;
    });

    if (!matchedAny) {
      newConsumers.unshift(updated);
    }

    // Deduplicate any older pending twins for the SAME applicant
    const deduplicatedConsumers = newConsumers.filter((c, _idx, arr) => {
      if ((!c.accountNumber || c.accountNumber.toUpperCase().startsWith('PENDING') || isPendingConsumerStatus(c.status)) && 
          arr.some(o => o !== c && (
            (c.email && o.email && o.email.toLowerCase() === c.email.toLowerCase() && o.status === 'active') ||
            (c.linkedUserId && o.linkedUserId && o.linkedUserId === c.linkedUserId && o.status === 'active') ||
            (c.name && o.name && o.name.toLowerCase() === c.name.toLowerCase() && (!c.email || !o.email || c.email.toLowerCase() === o.email.toLowerCase()) && (!c.linkedUserId || !o.linkedUserId || c.linkedUserId === o.linkedUserId) && o.status === 'active')
          ))) {
        return false;
      }
      return true;
    });

    mockDb.saveConsumers(deduplicatedConsumers);
    setConsumers(deduplicatedConsumers);
    setSelectedConsumerModal(updated);
    setModalEditStatus('active');

    // 2. Update linked User record in users database so consumer login connects to the issued account
    const allUsers = mockDb.getUsers();
    const updatedUsers = allUsers.map(u => {
      const sameUserNameNoConflict =
        previousName &&
        u.name &&
        u.name.trim().toLowerCase() === previousName &&
        (!previousEmail || !u.email || u.email.trim().toLowerCase() === previousEmail) &&
        (!previousUserId || !u.id || u.id === previousUserId);
      const isUserMatch = (previousUserId && u.id === previousUserId) ||
                          (previousEmail && u.email && u.email.trim().toLowerCase() === previousEmail) ||
                          (previousAccountNumber && u.linkedAccountNumber === previousAccountNumber) ||
                          sameUserNameNoConflict;
      if (isUserMatch) {
        return {
          ...u,
          linkedAccountNumber: newAccNum,
          status: 'active' as const
        };
      }
      return u;
    });
    mockDb.saveUsers(updatedUsers);

    // 2b. If current session user is this consumer, update current user in mockDb immediately
    const activeSessionUser = mockDb.getCurrentUser();
    if (activeSessionUser) {
      const isSessionUserMatch = (previousUserId && activeSessionUser.id === previousUserId) ||
                                 (previousEmail && activeSessionUser.email && activeSessionUser.email.trim().toLowerCase() === previousEmail) ||
                                 (previousAccountNumber && activeSessionUser.linkedAccountNumber === previousAccountNumber) ||
                                 (previousName && activeSessionUser.name && activeSessionUser.name.trim().toLowerCase() === previousName && (!previousEmail || !activeSessionUser.email || activeSessionUser.email.trim().toLowerCase() === previousEmail));
      if (isSessionUserMatch) {
        mockDb.setCurrentUser({
          ...activeSessionUser,
          linkedAccountNumber: newAccNum,
          status: 'active'
        });
      }
    }

    // 3. Promote pre-registered WaterMeter (from Water Meters module) or register new meter with official Meter Tag # & Account #
    const allMeters = mockDb.getMeters();
    const existingMeter = allMeters.find(m =>
      (linkedReq && (
        (m.installationRequestId && m.installationRequestId === linkedReq.id) ||
        (linkedReq.applicationNumber && m.applicationNumber === linkedReq.applicationNumber) ||
        (linkedReq.meterSerialNumber && (m.serialNumber || '').trim().toUpperCase() === linkedReq.meterSerialNumber.trim().toUpperCase())
      )) ||
      m.meterNumber.trim().toUpperCase() === newMeterNum
    );
    const promotedMeter: WaterMeter = {
      ...(existingMeter || {}),
      meterNumber: newMeterNum,
      serialNumber: existingMeter?.serialNumber || linkedReq?.meterSerialNumber || undefined,
      brand: existingMeter?.brand || linkedReq?.meterBrand || updated.meterBrand || 'EVER',
      type: existingMeter?.type || 'standard',
      size: existingMeter?.size || linkedReq?.meterSize || updated.meterSize || '1/2"',
      installationDate: existingMeter?.installationDate || linkedReq?.completionDate || nowIso.split('T')[0],
      completionDate: existingMeter?.completionDate || linkedReq?.completionDate || undefined,
      installedBy: existingMeter?.installedBy || linkedReq?.responsiblePersonnel || undefined,
      installationRequestId: existingMeter?.installationRequestId || linkedReq?.id,
      applicationNumber: existingMeter?.applicationNumber || linkedReq?.applicationNumber,
      status: 'active',
      linkedAccountNumber: newAccNum,
      lastReadingValue: existingMeter?.lastReadingValue ?? 0,
      statusUpdatedAt: nowIso,
      statusUpdatedBy: currentUser.name,
    };
    const updatedMeters = await mockDb.saveMeterAsync(promotedMeter, existingMeter?.meterNumber);
    setMeters(updatedMeters);

    // 4. Update barangay active meters count
    const allBarangays = mockDb.getBarangays();
    const updatedBarangays = allBarangays.map(b => {
      if (b.id === selectedConsumerModal.barangayId || b.name === selectedConsumerModal.barangay) {
        return {
          ...b,
          activeMeters: (b.activeMeters || 0) + 1
        };
      }
      return b;
    });
    mockDb.saveBarangays(updatedBarangays);

    // 4b. Synchronize all pending/existing readings for this consumer to the new Account Number and Meter Tag
    const allReadings = mockDb.getReadings();
    const prevCleanAccUpper = String(previousAccountNumber || '').replace(/^#/, '').trim().toUpperCase();
    const updatedReadings = allReadings.map(r => {
      const rCleanAccUpper = String(r.accountNumber || '').replace(/^#/, '').trim().toUpperCase();
      const rHasIssuedAcc = isRealIssuedAccountNumber(rCleanAccUpper);
      const isReadingMatch =
        (prevCleanAccUpper && rCleanAccUpper === prevCleanAccUpper) ||
        (!rHasIssuedAcc &&
          previousName &&
          r.consumerName &&
          r.consumerName.trim().toLowerCase() === previousName);
      if (isReadingMatch) {
        return {
          ...r,
          accountNumber: newAccNum,
          meterNumber: newMeterNum,
          meterBrand: updated.meterBrand || r.meterBrand
        };
      }
      return r;
    });
    mockDb.saveReadings(updatedReadings);
    setReadings(updatedReadings);

    // 4c. Mark linked WaterMeterInstallationRequest as validated with official Account # & Meter Tag #
    let updatedInstallReq: WaterMeterInstallationRequest | null = null;
    if (linkedReq) {
      const historyEntry = {
        id: `HIST-VAL-${Date.now()}`,
        status: 'Installed' as const,
        timestamp: nowIso,
        actorName: currentUser.name,
        actorRole: 'admin' as const,
        action: 'Issued Account & Meter Tag Number in Consumers',
        scheduledDate: linkedReq.completionDate || linkedReq.confirmedInstallationDate,
        remarks: `Official Account #${newAccNum} and Meter Tag #${newMeterNum} issued in Consumers module. Consumer portal account activated.`,
      };
      updatedInstallReq = {
        ...linkedReq,
        accountValidationStatus: 'validated',
        assignedAccountNumber: newAccNum,
        assignedMeterTagNumber: newMeterNum,
        validatedAt: nowIso,
        validatedBy: currentUser.name,
        hasUnreadAdminAlert: false,
        updatedAt: nowIso,
        history: [...(linkedReq.history || []), historyEntry],
      };
      const nextReqs = allInstallationReqs.map(r => r.id === linkedReq.id ? updatedInstallReq! : r);
      mockDb.saveInstallationRequests(nextReqs);
      setInstallationRequests(nextReqs);

      safeBackendFetch(`/api/installations/${encodeURIComponent(updatedInstallReq.id)}/validate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          request: updatedInstallReq,
          consumer: updated,
        }),
      }).catch(() => {});

      sendRealtimeMessage('INSTALLATION_REQUEST_UPDATED', {
        request: updatedInstallReq,
        consumer: updated,
        accountNumber: newAccNum,
        meterTagNumber: newMeterNum,
      });
    }

    // 5. Send Activation Notification strictly to this Consumer (NEVER include physical meterSerialNumber)
    const issuedNotif = mockDb.addNotification(
      linkedReq
        ? buildAccountActivatedAfterInstallationNotification({
            consumerName: updated.name,
            consumerEmail: updated.email || selectedConsumerModal.email || linkedReq.consumerEmail,
            consumerId: updated.id,
            userId: updated.linkedUserId || selectedConsumerModal.linkedUserId || linkedReq.linkedUserId,
            applicationNumber: linkedReq.applicationNumber,
            installationRequestId: linkedReq.id,
            accountNumber: newAccNum,
            meterTagNumber: newMeterNum,
            adminName: currentUser.name,
          })
        : {
            accountNumber: newAccNum,
            consumerId: updated.id,
            userId: updated.linkedUserId || selectedConsumerModal.linkedUserId,
            consumerEmail: updated.email || selectedConsumerModal.email,
            title: `Official Account Number & Meter Issued!`,
            message: `Your water service account has been officially activated by Tagoloan Water District Administration. Your permanent Account Number is #${newAccNum} and Meter Tag Number is #${newMeterNum}. Your full dashboard and billing history are now active.`,
            type: 'account_issue'
          }
    );

    // 5b. Strictly update any prior unissued/pending notifications to associate with their newly issued account
    mockDb.updateConsumerNotifications(
      {
        userId: updated.linkedUserId || selectedConsumerModal.linkedUserId,
        email: updated.email || selectedConsumerModal.email,
        consumerId: updated.id,
        oldAccountNumber: previousAccountNumber || 'PENDING'
      },
      {
        accountNumber: newAccNum,
        consumerId: updated.id,
        userId: updated.linkedUserId || selectedConsumerModal.linkedUserId,
        consumerEmail: updated.email || selectedConsumerModal.email
      }
    );

    // 6. Authoritative Cloud Firestore + Backend Reconcile sync across all lookup keys so every device confirms immediately
    const matchedIssuedUser = updatedUsers.find(u =>
      (previousUserId && u.id === previousUserId) ||
      (previousEmail && u.email && u.email.trim().toLowerCase() === previousEmail) ||
      u.linkedAccountNumber === newAccNum
    );
    pushIssuedConsumerToFirestore(updated, issuedNotif, matchedIssuedUser, true, previousAccountNumber).catch(() => {});

    safeBackendFetch('/api/consumers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updated)
    }).catch(() => {});

    safeBackendFetch('/api/consumers/reconcile', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-portal': 'admin', 'x-role': 'admin' },
      body: JSON.stringify({
        consumers: [updated],
        users: matchedIssuedUser ? [matchedIssuedUser] : [],
        notifications: [issuedNotif]
      })
    }).catch(() => {});

    sendRealtimeMessage('CONSUMER_IDS_ISSUED', {
      consumer: updated,
      notification: issuedNotif,
      accountNumber: newAccNum,
      meterNumber: newMeterNum,
      email: updated.email || selectedConsumerModal.email,
      linkedUserId: updated.linkedUserId || selectedConsumerModal.linkedUserId,
      previousAccountNumber: previousAccountNumber || '',
      isUpdate: false
    });

    mockDb.addAuditLog(
      currentUser.id,
      currentUser.name,
      'admin',
      'Issue Identifiers & Activate',
      `Issued Account Number #${newAccNum} and Meter Tag #${newMeterNum} to ${updated.name}${promotedMeter.serialNumber ? ` (linked to Water Meter ID ${promotedMeter.serialNumber})` : ''}. Consumer portal account activated and synchronized.`
    );

    // Dispatch instant events
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('twd_database_updated', { detail: { key: 'twd_live_v4_consumers', timestamp: Date.now() } }));
      window.dispatchEvent(new CustomEvent('twd_database_updated', { detail: { key: 'twd_live_v4_users', timestamp: Date.now() } }));
      window.dispatchEvent(new CustomEvent('twd_database_updated', { detail: { key: 'twd_live_v4_notifications', timestamp: Date.now() } }));
      window.dispatchEvent(new CustomEvent('twd_database_updated', { detail: { key: 'twd_live_v4_meters', timestamp: Date.now() } }));
    }

    // 8. Show rich in-modal confirmation message card and floating toast
    setIssueSuccessMessage({
      title: 'Official IDs Successfully Issued & Account Activated!',
      message: `Official Account Number #${newAccNum} and Meter Tag Number #${newMeterNum} have been successfully issued to ${updated.name}. Consumer account is now active and synchronized across all portals.`,
      accNum: newAccNum,
      meterNum: newMeterNum,
      consumerName: updated.name,
      isUpdate: false
    });

    toast.success(
      'Official IDs Issued & Activated!',
      `Account #${newAccNum} and Meter Tag #${newMeterNum} for ${updated.name} are now active.`,
      6000
    );

    // Switch to 'view' tab so admin sees the activated profile and status badges
    setConsumerModalTab('view');
  };

  // Action: Update Consumer Status (Activate/Deactivate/Archive)
  const handleChangeConsumerStatus = (accountNum: string, nextStatus: 'active' | 'inactive' | 'archived') => {
    let targetConsumer: Consumer | undefined;
    const updated = consumers.map(c => {
      if (c.accountNumber === accountNum) {
        targetConsumer = { ...c, status: nextStatus };
        return targetConsumer;
      }
      return c;
    });
    mockDb.saveConsumers(updated);
    setConsumers(updated);

    if (targetConsumer) {
      safeBackendFetch('/api/consumers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(targetConsumer)
      }).catch(() => {});
    }

    mockDb.addAuditLog(
      currentUser.id,
      currentUser.name,
      'admin',
      'Update Consumer Status',
      `Alter consumer registry status corresponding to #${accountNum} value to ${nextStatus.toUpperCase()}`
    );
    loadAllDataFromStore();
  };

  // Action: Add Water Meter
  const handleCreateMeter = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newMeter.meterNumber) return;

    const meterNumTrimmed = newMeter.meterNumber.trim().toUpperCase();
    const serialNumTrimmed = (newMeter.serialNumber || '').trim().toUpperCase();

    if (!serialNumTrimmed) {
      toast.error('Water Meter Serial Required', 'Please record the physical Water Meter Serial Number.');
      return;
    }

    // Verify Meter Tag Uniqueness across meters and consumers
    const duplicateMeter = meters.find(m => m.meterNumber.toUpperCase() === meterNumTrimmed);
    const duplicateConsumer = consumers.find(c =>
      c.meterNumber && c.meterNumber.toUpperCase() === meterNumTrimmed
    );
    if (duplicateMeter || duplicateConsumer) {
      const owner = duplicateConsumer ? `assigned to consumer "${duplicateConsumer.name}"` : 'already in the water meters registry';
      toast.error('Duplicate Meter Tag Number Detected', `Meter Tag #${meterNumTrimmed} is ${owner}. Every water meter tag is a strictly unique entity.`);
      return;
    }

    const dupSerialCheck = mockDb.checkDuplicateMeterSerial(serialNumTrimmed);
    if (dupSerialCheck) {
      toast.error(
        'Duplicate Water Meter Serial Number',
        `Serial Number "${serialNumTrimmed}" is already registered on Meter Tag #${dupSerialCheck.meterNumber}.`
      );
      return;
    }

    const created: WaterMeter = {
      meterNumber: meterNumTrimmed,
      serialNumber: serialNumTrimmed,
      brand: newMeter.brand || 'Aichi / Actaris Precision',
      installationDate: newMeter.installationDate,
      status: newMeter.status,
      linkedAccountNumber: newMeter.linkedAccountNumber ? newMeter.linkedAccountNumber.trim().toUpperCase() : undefined,
      lastReadingValue: 0
    };

    const updated = [...meters, created];
    mockDb.saveMeters(updated);
    setMeters(updated);

    mockDb.addAuditLog(
      currentUser.id,
      currentUser.name,
      'admin',
      'Register Mechanical Meter',
      `Registered water meter tag #${created.meterNumber} (${created.brand}) in Water Meters inventory.`
    );

    // reset
    setNewMeter({
      meterNumber: 'MT-' + Math.floor(1000 + Math.random() * 9000),
      serialNumber: '',
      brand: '',
      installationDate: new Date().toISOString().split('T')[0],
      status: 'active',
      linkedAccountNumber: ''
    });
    setShowAddMeter(false);
    loadAllDataFromStore();
  };



  // Action: Terminate Meter Reader Account
  const executeTerminateReader = async (reader: MeterReader) => {
    // Permanently erase across all keys, users, readers, route assignments, and Firestore
    mockDb.deleteReader(reader.id, reader.employeeId, reader.email, reader.username, reader.name);
    
    // Propagate termination to Central Web & Mobile Field Terminal (https://meterreader-tyy5.onrender.com)
    try {
      await apiClient.delete(`/api/staff/${encodeURIComponent(reader.id)}`, { 
        employeeId: reader.employeeId, 
        email: reader.email,
        username: reader.username,
        name: reader.name,
        reason: 'Account permanently terminated by Tagoloan Water District Central Administration.',
        terminatedBy: currentUser.name
      });
      sendRealtimeMessage('staff:terminated', {
        readerId: reader.id,
        employeeId: reader.employeeId,
        username: reader.username
      });
    } catch (err) {
      console.warn('[AdminPortal] Error terminating reader via API:', err);
    }

    // Update local state immediately
    const updated = readers.filter(r => 
      r.id !== reader.id && 
      (!reader.employeeId || r.employeeId !== reader.employeeId) &&
      (!reader.username || r.username !== reader.username) &&
      (!reader.email || r.email !== reader.email)
    );
    setReaders(updated);

    // Audit log
    mockDb.addAuditLog(
      currentUser.id,
      currentUser.name,
      'admin',
      'Terminate Meter Reader',
      `Permanently terminated and erased meter reader account for "${reader.name}" (Badge: ${reader.employeeId || reader.id}, User: @${reader.username || ''}).`
    );

    window.dispatchEvent(new Event('twd_database_updated'));
    toast.error('Account Terminated', `${reader.name}'s meter reader account has been permanently erased.`);
  };

  const handleTerminateReader = (reader: MeterReader) => {
    setConfirmDialog({
      isOpen: true,
      title: 'Terminate Meter Reader Account',
      message: `Are you sure you want to permanently terminate the meter reader account for "${reader.name}"?\n\nThis will immediately and fully erase all mobile terminal credentials, revoke login access, and remove their inspector profile.`,
      confirmLabel: 'Terminate Reader',
      confirmVariant: 'danger',
      onConfirm: () => executeTerminateReader(reader)
    });
  };


  // Action: Create Broadcast Announcement
  const handleCreateAnnouncement = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newAnnouncement.title || !newAnnouncement.content) return;

    const created: Announcement = {
      id: `ann-${Date.now()}`,
      title: newAnnouncement.title,
      content: newAnnouncement.content,
      date: new Date().toISOString().split('T')[0],
      category: newAnnouncement.category,
      postedBy: currentUser.name
    };

    const updated = [created, ...announcements];
    mockDb.saveAnnouncements(updated);
    setAnnouncements(updated);

    // Sync announcement to REST backend + broadcast live via WebSocket to all Consumer accounts
    apiClient.createAnnouncement(created).catch(() => {});
    sendRealtimeMessage('ANNOUNCEMENT_PUBLISHED', { announcement: created });

    // Create a single district-wide broadcast notification ('ALL') so every consumer receives an instant bell alert without exhausting Firestore write quota
    const broadcastNotif = mockDb.addNotification({
      accountNumber: 'ALL',
      title: `Official District Advisory: ${created.title}`,
      message: created.content,
      type: 'announcement'
    });
    sendRealtimeMessage('CONSUMER_NOTIFICATION_CREATED', {
      notification: broadcastNotif,
      accountNumber: 'ALL'
    });

    mockDb.addAuditLog(
      currentUser.id,
      currentUser.name,
      'admin',
      'Publish Public Advisory',
      `Released district announcement bulletin: "${created.title}".`
    );

    setNewAnnouncement({
      title: '',
      content: '',
      category: 'info'
    });
    setShowAddAnnouncement(false);
    toast.success('Advisory Published', `"${created.title}" is now live across all Consumer accounts.`);
    loadAllDataFromStore();
  };

  // Action: Delete Water Meter
  const executeDeleteMeter = (m: WaterMeter) => {
    const cleanMeterUpper = String(m.meterNumber || '').trim().toUpperCase();
    mockDb.deleteMeter(m.meterNumber);
    setMeters(prev => prev.filter(item => String(item.meterNumber || '').trim().toUpperCase() !== cleanMeterUpper));

    const updatedConsumers = consumers.map(c =>
      String(c.meterNumber || '').trim().toUpperCase() === cleanMeterUpper
        ? { ...c, meterNumber: 'UNASSIGNED' }
        : c
    );
    const affectedConsumers = updatedConsumers.filter((c, i) => c !== consumers[i]);
    if (affectedConsumers.length > 0) {
      mockDb.saveConsumers(updatedConsumers);
      setConsumers(updatedConsumers);
      apiClient.reconcileConsumers(affectedConsumers).catch(() => {});
    }

    sendRealtimeMessage('METER_DELETED', {
      meterNumber: cleanMeterUpper,
      linkedAccountNumber: m.linkedAccountNumber,
    });

    mockDb.addAuditLog(
      currentUser.id,
      currentUser.name,
      'admin',
      'Delete Water Meter',
      `Decommissioned and deleted water meter #${m.meterNumber} (${m.brand}).`
    );
    loadAllDataFromStore();
    window.dispatchEvent(new Event('twd_database_updated'));
    toast.error('Meter Deleted', `Water meter #${m.meterNumber} has been removed from inventory.`);
  };

  const handleDeleteMeter = (m: WaterMeter) => {
    setConfirmDialog({
      isOpen: true,
      title: 'Decommission Water Meter',
      message: `Are you sure you want to delete and decommission water meter #${m.meterNumber} (${m.brand})?\n\nIf this meter is currently assigned to a consumer, the meter link will be automatically unlinked.`,
      confirmLabel: 'Decommission Meter',
      confirmVariant: 'danger',
      onConfirm: () => executeDeleteMeter(m)
    });
  };

  // Action: Update Water Meter & Send Targeted Consumer Status Notification (Save-Before-Notify)
  const handleUpdateMeter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingMeterModal || isSavingMeterUpdate) return;

    setIsSavingMeterUpdate(true);
    try {
      const allMeters = mockDb.getMeters();
      const lookupSerial = (editingMeterOriginalNumber || editingMeterModal.meterNumber || '').trim();
      const persistedMeter = allMeters.find(
        m => (m.meterNumber || '').trim().toUpperCase() === lookupSerial.toUpperCase()
      );

      const previousStatus = persistedMeter ? normalizeMeterStatus(persistedMeter.status) : 'active';
      const newStatus = normalizeMeterStatus(editingMeterModal.status);
      const statusChanged = previousStatus !== newStatus;

      const updateTimestampIso = new Date().toISOString();
      const trimmedRemarks = meterStatusRemarks.trim();
      const responsibleAdminName = (adminProfile.name || currentUser.name || 'Administrator').trim();

      const allConsumers = mockDb.getConsumers();
      const linkedConsumer = resolveLinkedConsumerForMeter(editingMeterModal, allConsumers);
      const rawLinkedAcc = (
        editingMeterModal.linkedAccountNumber ||
        linkedConsumer?.accountNumber ||
        ''
      )
        .replace(/^#/, '')
        .trim();
      const effectiveLinkedAcc = isRealIssuedAccountNumber(rawLinkedAcc) ? rawLinkedAcc : '';

      const trimmedSerialNum = (editingMeterModal.serialNumber || '').trim().toUpperCase();
      if (trimmedSerialNum) {
        const dupSerial = mockDb.checkDuplicateMeterSerial(trimmedSerialNum, lookupSerial);
        if (dupSerial) {
          toast.error(
            'Duplicate Water Meter ID / Serial Number',
            `Water Meter ID "${trimmedSerialNum}" is already registered in Water Meters inventory.`
          );
          setIsSavingMeterUpdate(false);
          return;
        }
      }

      const updatedMeterObj: WaterMeter = {
        ...editingMeterModal,
        meterNumber: editingMeterModal.meterNumber.trim().toUpperCase(),
        serialNumber: trimmedSerialNum || persistedMeter?.serialNumber || undefined,
        brand: editingMeterModal.brand.trim(),
        linkedAccountNumber: effectiveLinkedAcc || undefined,
        status: newStatus,
        remarks: trimmedRemarks || undefined,
        previousStatus: statusChanged ? previousStatus : persistedMeter?.previousStatus,
        statusUpdatedAt: statusChanged ? updateTimestampIso : (persistedMeter?.statusUpdatedAt || updateTimestampIso),
        statusUpdatedBy: statusChanged ? responsibleAdminName : (persistedMeter?.statusUpdatedBy || responsibleAdminName)
      };

      // 1. Persist the water meter status update FIRST before sending any consumer notification
      const savedMeters = await mockDb.saveMeterAsync(updatedMeterObj, lookupSerial || updatedMeterObj.meterNumber);
      setMeters(savedMeters);

      // 1b. Dispatch real-time meter status update to Central Backend & Mobile Field Terminal (https://meterreader-tyy5.onrender.com)
      apiClient
        .syncMeterStatus(updatedMeterObj.meterNumber, {
          status: newStatus,
          remarks: trimmedRemarks || undefined,
          updatedBy: responsibleAdminName,
          linkedAccountNumber: effectiveLinkedAcc || undefined
        })
        .catch(() => {});

      // 2. Record Activity Log & Trigger Targeted Consumer Notification ONLY if status changed
      const formattedUpdateDate = formatMeterStatusUpdateDate(updateTimestampIso);
      const previousStatusLabel = formatMeterStatusLabel(previousStatus);
      const newStatusLabel = formatMeterStatusLabel(newStatus);

      if (statusChanged) {
        const consumerAuditSummary = linkedConsumer
          ? `${linkedConsumer.name} (Account #${linkedConsumer.accountNumber})`
          : effectiveLinkedAcc
          ? `Account #${effectiveLinkedAcc}`
          : 'Unassigned Meter';

        mockDb.addAuditLog(
          currentUser.id,
          responsibleAdminName,
          'admin',
          'Update Water Meter Status',
          `Administrator ${responsibleAdminName} updated Water Meter Tag #${updatedMeterObj.meterNumber} associated with ${consumerAuditSummary} from ${previousStatusLabel} to ${newStatusLabel} on ${formattedUpdateDate}. Remarks: ${trimmedRemarks || 'None provided'}.`
        );

        // Notify strictly the registered consumer associated with the affected water meter and official account number
        if (linkedConsumer && newStatus !== 'unassigned' && !isPendingMeterTag(updatedMeterObj.meterNumber)) {
          const allUsers = mockDb.getUsers();
          const cleanConsumerAcc = (linkedConsumer.accountNumber || '').replace(/^#/, '').trim().toUpperCase();
          const cleanConsumerEmail = (linkedConsumer.email || '').trim().toLowerCase();
          const matchedUser = allUsers.find(u => {
            if (u.role === 'admin' || u.role === 'meter_reader') return false;
            if (linkedConsumer.linkedUserId && u.id === linkedConsumer.linkedUserId) return true;
            if (cleanConsumerAcc && isRealIssuedAccountNumber(cleanConsumerAcc) && (u.linkedAccountNumber || '').replace(/^#/, '').trim().toUpperCase() === cleanConsumerAcc) {
              return true;
            }
            if (cleanConsumerEmail && (u.email || '').trim().toLowerCase() === cleanConsumerEmail) {
              return true;
            }
            return false;
          });

          const targetAccountNumber = (linkedConsumer.accountNumber || effectiveLinkedAcc || '').replace(/^#/, '').trim();
          if (targetAccountNumber && isRealIssuedAccountNumber(targetAccountNumber)) {
            const notifPayload = buildMeterStatusNotificationPayload({
              accountNumber: targetAccountNumber,
              consumerId: linkedConsumer.id,
              userId: linkedConsumer.linkedUserId || matchedUser?.id,
              consumerEmail: linkedConsumer.email || matchedUser?.email,
              consumerName: linkedConsumer.name,
              meterNumber: updatedMeterObj.meterNumber,
              previousStatus,
              newStatus,
              remarks: trimmedRemarks || undefined,
              adminName: responsibleAdminName,
              updateDateIso: updateTimestampIso
            });

            const createdNotif = mockDb.addNotification(notifPayload);

            // Sync targeted notification to backend & notify online consumer session in real time
            safeBackendFetch('/api/consumers/reconcile', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'x-portal': 'admin', 'x-role': 'admin' },
              body: JSON.stringify({
                consumers: [linkedConsumer],
                users: matchedUser ? [matchedUser] : [],
                notifications: [createdNotif]
              })
            }).catch(() => {});

            sendRealtimeMessage('CONSUMER_NOTIFICATION_CREATED', {
              accountNumber: targetAccountNumber,
              consumerId: linkedConsumer.id,
              userId: linkedConsumer.linkedUserId || matchedUser?.id,
              email: linkedConsumer.email || matchedUser?.email,
              notification: createdNotif
            });

            sendRealtimeMessage('METER_STATUS_UPDATED', {
              accountNumber: targetAccountNumber,
              consumerId: linkedConsumer.id,
              userId: linkedConsumer.linkedUserId || matchedUser?.id,
              email: linkedConsumer.email || matchedUser?.email,
              meter: updatedMeterObj,
              previousStatus,
              newStatus,
              remarks: trimmedRemarks || undefined,
              updatedByAdmin: responsibleAdminName,
              timestamp: updateTimestampIso,
              notification: createdNotif
            });

            setEditingMeterModal(null);
            setEditingMeterOriginalNumber('');
            setMeterStatusRemarks('');
            loadAllDataFromStore();
            window.dispatchEvent(new Event('twd_database_updated'));
            toast.success(
              'Meter Status Updated & Consumer Notified',
              `Meter #${updatedMeterObj.meterNumber} changed from ${previousStatusLabel} to ${newStatusLabel}. Official notification sent to ${linkedConsumer.name} (#${targetAccountNumber}).`
            );
            return;
          }
        }

        setEditingMeterModal(null);
        setEditingMeterOriginalNumber('');
        setMeterStatusRemarks('');
        loadAllDataFromStore();
        window.dispatchEvent(new Event('twd_database_updated'));
        toast.success(
          'Meter Status Updated',
          `Water meter #${updatedMeterObj.meterNumber} status changed from ${previousStatusLabel} to ${newStatusLabel}.`
        );
      } else {
        // Status did NOT change: prevent duplicate consumer notification while still saving hardware/remarks edits
        mockDb.addAuditLog(
          currentUser.id,
          responsibleAdminName,
          'admin',
          'Update Water Meter Details',
          `Administrator ${responsibleAdminName} updated details for Water Meter #${updatedMeterObj.meterNumber} (Status unchanged: ${newStatusLabel}) on ${formattedUpdateDate}. Remarks: ${trimmedRemarks || 'None provided'}.`
        );

        setEditingMeterModal(null);
        setEditingMeterOriginalNumber('');
        setMeterStatusRemarks('');
        loadAllDataFromStore();
        window.dispatchEvent(new Event('twd_database_updated'));
        toast.info(
          'Meter Saved (Status Unchanged)',
          `Water meter #${updatedMeterObj.meterNumber} details saved. No duplicate notification was sent because the status remained ${newStatusLabel}.`
        );
      }
    } catch (err) {
      toast.error(
        'Meter Update Failed',
        'Could not save the water meter update. No consumer notification was sent.'
      );
    } finally {
      setIsSavingMeterUpdate(false);
    }
  };

  // Action: Delete / Terminate Staff Account
  const executeDeleteStaff = (st: { id: string; name: string; email: string; role: string; department: string; status: string }) => {
    mockDb.deleteUser(st.id, st.email, undefined, st.name);
    setStaffList(prev => prev.filter(item => item.id !== st.id && item.email !== st.email));
    
    mockDb.addAuditLog(
      currentUser.id,
      currentUser.name,
      'admin',
      'Terminate Staff User',
      `Permanently terminated and erased staff user "${st.name}" (${st.role}, ${st.email}).`
    );
    loadAllDataFromStore();
    window.dispatchEvent(new Event('twd_database_updated'));
    toast.error('Staff Account Terminated', `Staff account for "${st.name}" has been permanently purged.`);
  };

  const handleDeleteStaff = (st: { id: string; name: string; email: string; role: string; department: string; status: string }) => {
    setConfirmDialog({
      isOpen: true,
      title: 'Terminate Staff Account',
      message: `Are you sure you want to permanently erase and terminate staff member "${st.name}" (${st.email})?\n\nThis will completely erase their system credentials, revoke all administrative access, and remove their profile.`,
      confirmLabel: 'Terminate Staff',
      confirmVariant: 'danger',
      onConfirm: () => executeDeleteStaff(st)
    });
  };

  // Action: Update Staff Member
  const handleUpdateStaff = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingStaffModal) return;

    const allUsers = mockDb.getUsers();
    const roleLower = editingStaffModal.role.toLowerCase();
    const roleCode = roleLower.includes('admin') ? 'admin' : (roleLower.includes('cashier') ? 'cashier' : 'staff');
    const updatedUsers = allUsers.map(u => {
      if (u.id === editingStaffModal.id || (u.email && u.email.toLowerCase() === editingStaffModal.email.toLowerCase())) {
        return {
          ...u,
          name: editingStaffModal.name,
          email: editingStaffModal.email,
          role: roleCode as any,
          status: editingStaffModal.status as any
        };
      }
      return u;
    });
    mockDb.saveUsers(updatedUsers);

    setStaffList(prev => prev.map(s => s.id === editingStaffModal.id ? editingStaffModal : s));
    mockDb.addAuditLog(
      currentUser.id,
      currentUser.name,
      'admin',
      'Update Staff User',
      `Updated staff record for "${editingStaffModal.name}" (${editingStaffModal.role}).`
    );
    setEditingStaffModal(null);
    loadAllDataFromStore();
    window.dispatchEvent(new Event('twd_database_updated'));
    toast.success('Staff Updated', `Staff details for "${editingStaffModal.name}" updated successfully.`);
  };

  // Action: Delete Barangay Zone
  const executeDeleteBarangay = (bg: Barangay) => {
    mockDb.deleteBarangay(bg.id);
    setBarangayList(prev => prev.filter(item => item.id !== bg.id));
    mockDb.addAuditLog(
      currentUser.id,
      currentUser.name,
      'admin',
      'Delete Barangay Zone',
      `Deleted service zone ${bg.name} (${bg.code}).`
    );
    loadAllDataFromStore();
    window.dispatchEvent(new Event('twd_database_updated'));
    toast.error('Zone Removed', `Barangay ${bg.name} has been removed.`);
  };

  const handleDeleteBarangay = (bg: Barangay) => {
    setConfirmDialog({
      isOpen: true,
      title: 'Delete Service Zone',
      message: `Are you sure you want to delete Barangay service zone "${bg.name}" (${bg.code})?\n\nThis will remove the zone definition from the municipal district registry.`,
      confirmLabel: 'Delete Zone',
      confirmVariant: 'danger',
      onConfirm: () => executeDeleteBarangay(bg)
    });
  };

  // Action: Update Barangay Zone
  const handleUpdateBarangay = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingBarangayModal) return;

    const allBarangays = mockDb.getBarangays();
    const updated = allBarangays.map(b => b.id === editingBarangayModal.id ? editingBarangayModal : b);
    mockDb.saveBarangays(updated);
    setBarangayList(updated);

    mockDb.addAuditLog(
      currentUser.id,
      currentUser.name,
      'admin',
      'Update Barangay Zone',
      `Updated zone parameters for ${editingBarangayModal.name} (${editingBarangayModal.code}, ₱${editingBarangayModal.ratePerM3}/m³).`
    );
    setEditingBarangayModal(null);
    loadAllDataFromStore();
    window.dispatchEvent(new Event('twd_database_updated'));
    toast.success('Zone Updated', `Barangay ${editingBarangayModal.name} updated successfully.`);
  };

  // Action: Synchronize All Consumers to their Assigned Barangay & Zone
  const handleSyncConsumersAndBarangays = () => {
    setIsSyncingBarangays(true);
    try {
      let syncCount = 0;
      const updated = consumers.map(c => {
        let changed = false;
        let bName = c.barangay ? c.barangay.trim() : '';
        let bId = c.barangayId ? c.barangayId.trim() : '';
        let sZone = c.sitioZone ? c.sitioZone.trim() : '';

        // Match against known barangays
        const bLower = (bName + ' ' + (c.address || '')).toLowerCase();
        let matchedBg = barangayList.find(b => b.id.toLowerCase() === bId.toLowerCase());

        if (!matchedBg) {
          if (bLower.includes('natumolan') || bLower.includes('natumulan')) {
            matchedBg = barangayList.find(b => b.name === 'Natumolan');
          } else if (bLower.includes('baluarte')) {
            matchedBg = barangayList.find(b => b.name === 'Baluarte');
          } else if ((bLower.includes('sta') && bLower.includes('ana')) || bLower.includes('santa ana')) {
            matchedBg = barangayList.find(b => b.name === 'Sta. Ana');
          } else if ((bLower.includes('sta') && bLower.includes('cruz')) || bLower.includes('santa cruz')) {
            matchedBg = barangayList.find(b => b.name === 'Sta. Cruz');
          } else if (bLower.includes('mohon')) {
            matchedBg = barangayList.find(b => b.name === 'Mohon');
          } else if (bLower.includes('gracia')) {
            matchedBg = barangayList.find(b => b.name === 'Gracia');
          } else if (bLower.includes('casinglot')) {
            matchedBg = barangayList.find(b => b.name === 'Casinglot');
          } else if (bLower.includes('sugbongcogon') || bLower.includes('subongcogon')) {
            matchedBg = barangayList.find(b => b.name === 'Sugbongcogon');
          } else if (bLower.includes('rosario')) {
            matchedBg = barangayList.find(b => b.name === 'Rosario');
          } else {
            matchedBg = barangayList.find(b => b.name === 'Poblacion') || barangayList[0];
          }
        }

        if (matchedBg) {
          if (c.barangay !== matchedBg.name) {
            bName = matchedBg.name;
            changed = true;
          }
          if (c.barangayId !== matchedBg.id) {
            bId = matchedBg.id;
            changed = true;
          }
          if (!sZone) {
            if (matchedBg.code === 'PB-01') sZone = 'Zone 1';
            else if (matchedBg.code === 'NT-02') sZone = 'Zone 5';
            else if (matchedBg.code === 'BL-03') sZone = 'Zone 9';
            else if (matchedBg.code === 'SA-04') sZone = 'Zone 13';
            else if (matchedBg.code === 'SC-05') sZone = 'Zone 17';
            else if (matchedBg.code === 'MH-06') sZone = 'Zone 11';
            else if (matchedBg.code === 'GR-07') sZone = 'Zone 25';
            else if (matchedBg.code === 'CS-08') sZone = 'Zone 21';
            else if (matchedBg.code === 'SG-09') sZone = 'Zone 33';
            else if (matchedBg.code === 'RS-10') sZone = 'Zone 10';
            else sZone = 'Central Zone';
            changed = true;
          }
        }

        if (changed) {
          syncCount++;
          return {
            ...c,
            barangay: bName,
            barangayId: bId,
            sitioZone: sZone
          };
        }
        return c;
      });

      if (syncCount > 0) {
        mockDb.saveConsumers(updated);
        setConsumers(updated);
        mockDb.addAuditLog(
          currentUser.id,
          currentUser.name,
          'admin',
          'Sync Consumer Barangays & Zones',
          `Synchronized ${syncCount} consumer records to official Barangay & Zone parameters.`
        );
        toast.success(
          'Barangay & Zone Sync Complete',
          `Successfully synchronized ${syncCount} consumer records to their designated municipal Barangays and Sitios.`
        );
      } else {
        toast.info(
          '100% Synchronized',
          `All ${consumers.length} consumers are already synchronized with their municipal Barangay and Zone records.`
        );
      }
    } catch (err: any) {
      toast.error('Sync Error', 'Failed to synchronize consumer records.');
    } finally {
      setIsSyncingBarangays(false);
    }
  };

  // Robust synchronization & mapping of consumers to their Barangay and Zone
  const getConsumersForBarangay = (bg: Barangay) => {
    const bgName = (bg.name || '').trim().toLowerCase();
    const bgId = (bg.id || '').trim().toLowerCase();
    const bgCode = (bg.code || '').trim().toLowerCase();

    return consumers.filter(c => {
      // 1. Direct Barangay ID match
      if (c.barangayId && c.barangayId.trim().toLowerCase() === bgId) return true;

      // 2. Exact or normalized barangay name match
      const cBarangay = (c.barangay || '').trim().toLowerCase();
      if (cBarangay) {
        if (cBarangay === bgName) return true;
        if (cBarangay.includes(bgName) || bgName.includes(cBarangay)) return true;
        const cleanC = cBarangay.replace(/\./g, '').replace(/santa/g, 'sta');
        const cleanBg = bgName.replace(/\./g, '').replace(/santa/g, 'sta');
        if (cleanC === cleanBg) return true;
      }

      // 3. Address match
      const cAddr = (c.address || '').trim().toLowerCase();
      if (cAddr) {
        if (cAddr.includes(bgName)) return true;
        if (bgCode && cAddr.includes(bgCode)) return true;
        const cleanAddr = cAddr.replace(/\./g, '').replace(/santa/g, 'sta');
        const cleanBg = bgName.replace(/\./g, '').replace(/santa/g, 'sta');
        if (cleanAddr.includes(cleanBg)) return true;
      }

      // 4. Fallback check for Poblacion if no other barangay matches
      if (bg.code === 'PB-01') {
        const matchesOther = barangayList.some(other => {
          if (other.id === bg.id) return false;
          const otherName = (other.name || '').trim().toLowerCase();
          const otherCode = (other.code || '').trim().toLowerCase();
          const cleanOther = otherName.replace(/\./g, '').replace(/santa/g, 'sta');
          return (c.barangayId && c.barangayId.trim().toLowerCase() === other.id.trim().toLowerCase()) ||
                 (cBarangay && (cBarangay === otherName || cBarangay.replace(/\./g, '').replace(/santa/g, 'sta') === cleanOther)) ||
                 (cAddr && (cAddr.includes(otherName) || (otherCode && cAddr.includes(otherCode))));
        });
        if (!matchesOther) return true;
      }

      return false;
    });
  };

  // Action: Delete Announcement
  const executeDeleteAnnouncement = (ann: Announcement) => {
    mockDb.deleteAnnouncement(ann.id);
    setAnnouncements(prev => prev.filter(item => item.id !== ann.id));
    sendRealtimeMessage('ANNOUNCEMENT_DELETED', { id: ann.id });
    mockDb.addAuditLog(
      currentUser.id,
      currentUser.name,
      'admin',
      'Delete Public Bulletin',
      `Deleted announcement "${ann.title}".`
    );
    loadAllDataFromStore();
    window.dispatchEvent(new Event('twd_database_updated'));
    toast.error('Announcement Deleted', `Bulletin "${ann.title}" removed.`);
  };

  const handleDeleteAnnouncement = (ann: Announcement) => {
    setConfirmDialog({
      isOpen: true,
      title: 'Delete Public Bulletin',
      message: `Are you sure you want to delete announcement "${ann.title}"?`,
      confirmLabel: 'Delete Announcement',
      confirmVariant: 'danger',
      onConfirm: () => executeDeleteAnnouncement(ann)
    });
  };

  // Action: Update Announcement
  const handleUpdateAnnouncement = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingAnnouncementModal) return;

    const allAnnouncements = mockDb.getAnnouncements();
    const updated = allAnnouncements.map(a => a.id === editingAnnouncementModal.id ? editingAnnouncementModal : a);
    mockDb.saveAnnouncements(updated);
    setAnnouncements(updated);

    apiClient.updateAnnouncement(editingAnnouncementModal.id, editingAnnouncementModal).catch(() => {});
    sendRealtimeMessage('ANNOUNCEMENT_UPDATED', { announcement: editingAnnouncementModal });

    mockDb.addAuditLog(
      currentUser.id,
      currentUser.name,
      'admin',
      'Update Public Bulletin',
      `Updated announcement "${editingAnnouncementModal.title}".`
    );
    setEditingAnnouncementModal(null);
    loadAllDataFromStore();
    window.dispatchEvent(new Event('twd_database_updated'));
    toast.success('Announcement Updated', `Bulletin updated successfully.`);
  };

  // Action: Delete / Void Meter Reading
  const executeDeleteReading = (readingId: string) => {
    const targetReading = readings.find(r => r.id === readingId);
    const cleanTargetAcc = String(targetReading?.accountNumber || '').replace(/^#/, '').trim().toUpperCase();
    mockDb.deleteReading(readingId);

    const remainingReadings = readings.filter(r => r.id !== readingId);
    const sanitizedRemaining = sanitizeMultiBillDuplicateArrears<MeterReading>(remainingReadings);
    mockDb.saveReadings(sanitizedRemaining);
    setReadings(sanitizedRemaining);

    if (cleanTargetAcc) {
      const targetConsumer = consumers.find(
        c => String(c.accountNumber || '').replace(/^#/, '').trim().toUpperCase() === cleanTargetAcc
      );
      if (targetConsumer) {
        const verifiedAccountReads = sanitizedRemaining
          .filter(r => String(r.accountNumber || '').replace(/^#/, '').trim().toUpperCase() === cleanTargetAcc && r.status === 'verified')
          .sort(compareReadingsCanonical);
        const latestVerified = verifiedAccountReads[0];
        const newBalance = computeAccountOutstandingBalance(
          sanitizedRemaining,
          targetConsumer.accountNumber,
          targetConsumer.consumerType
        );
        const evalAfter = evaluateAccountGracePeriod(
          { ...targetConsumer, outstandingBalance: newBalance },
          sanitizedRemaining
        );
        const isNotice = normalizeConsumerStatus(targetConsumer.status, Boolean(targetConsumer.isDisconnected)) === 'Disconnection Notice';
        const shouldRestore = Boolean(isNotice && (newBalance <= 0.5 || !evalAfter.isExceeded));
        const nowIso = new Date().toISOString();
        const updatedConsumer: Consumer = {
          ...targetConsumer,
          outstandingBalance: newBalance,
          ...(latestVerified
            ? {
                previousReading: latestVerified.previousReading,
                presentReading: latestVerified.presentReading ?? latestVerified.currentReading,
                currentReading: latestVerified.currentReading,
                lastConsumption: latestVerified.consumption,
                lastReadingDate: latestVerified.readingDate,
              }
            : {}),
          ...(shouldRestore
            ? {
                status: 'active' as const,
                statusUpdatedAt: nowIso,
                disconnectionNoticeDate: undefined,
                disconnectionCutoffDate: undefined,
                blockReason: undefined,
                gracePeriodOverdueDays: 0,
                unpaidCyclesCount: 0,
              }
            : {}),
        };
        const updatedConsumersList = consumers.map(c =>
          String(c.accountNumber || '').replace(/^#/, '').trim().toUpperCase() === cleanTargetAcc ? updatedConsumer : c
        );
        mockDb.saveConsumers(updatedConsumersList);
        setConsumers(updatedConsumersList);

        const changedBillsToSync = sanitizedRemaining.filter(
          r => String(r.accountNumber || '').replace(/^#/, '').trim().toUpperCase() === cleanTargetAcc && r.status !== 'cancelled' && isOfficialBillIssued(r)
        );
        if (changedBillsToSync.length > 0) {
          apiClient.reconcileBillings({ readings: changedBillsToSync, accountNumber: targetConsumer.accountNumber }, { skipLogging: true }).catch(() => {});
        }
        apiClient.reconcileConsumers([updatedConsumer]).catch(() => {});
        pushIssuedConsumerToFirestore(updatedConsumer, undefined, undefined, false).catch(() => {});
      }
    }

    sendRealtimeMessage('READING_DELETED', {
      id: readingId,
      accountNumber: targetReading?.accountNumber,
    });

    mockDb.addAuditLog(
      currentUser.id,
      currentUser.name,
      'admin',
      'Delete Meter Reading',
      `Voided and deleted reading transaction #${readingId}.`
    );
    loadAllDataFromStore();
    window.dispatchEvent(new Event('twd_database_updated'));
    toast.error('Reading Deleted', `Reading #${readingId} has been deleted.`);
  };

  const handleDeleteReading = (readingId: string) => {
    setConfirmDialog({
      isOpen: true,
      title: 'Void Meter Reading',
      message: `Are you sure you want to void and delete meter reading transaction #${readingId}?\n\nThis will permanently remove the reading entry from the system registry.`,
      confirmLabel: 'Void Reading',
      confirmVariant: 'danger',
      onConfirm: () => executeDeleteReading(readingId)
    });
  };

  // Action: Quick Approve Meter Reader Officer
  const handleQuickApproveReader = async (reader: MeterReader) => {
    const allReaders = mockDb.getReaders();
    const updated = allReaders.map(r => {
      if (r.id === reader.id || (reader.employeeId && r.employeeId === reader.employeeId)) {
        return { ...r, employmentStatus: 'active' as const, status: 'active' as const };
      }
      return r;
    });
    mockDb.saveReaders(updated);
    setReaders(updated);

    const allUsers = mockDb.getUsers();
    const updatedUsers = allUsers.map(u => {
      const rEmail = reader.email?.trim().toLowerCase();
      const rUser = reader.username?.trim().toLowerCase();
      const uEmail = u.email?.trim().toLowerCase();
      const uUsername = u.username?.trim().toLowerCase();
      const isMatch =
        u.id === reader.id ||
        (reader.employeeId && u.employeeId === reader.employeeId) ||
        (rEmail && uEmail && uEmail === rEmail) ||
        (rUser && ((uUsername && uUsername === rUser) || (uEmail && uEmail === `${rUser}@twd.gov.ph`)));
      if (isMatch) {
        return { ...u, status: 'active' as const };
      }
      return u;
    });
    mockDb.saveUsers(updatedUsers);

    try {
      await apiClient.patch(`/api/readers/${encodeURIComponent(reader.id)}`, {
        employmentStatus: 'active',
        status: 'active',
        employeeId: reader.employeeId
      });
      sendRealtimeMessage('staff:status_updated', {
        readerId: reader.id,
        employmentStatus: 'active',
        status: 'active'
      });
    } catch (err) {
      console.warn('[AdminPortal] Error syncing reader approval to API:', err);
    }

    mockDb.addAuditLog(
      currentUser.id,
      currentUser.name,
      'admin',
      'Approve Field Officer',
      `Approved and activated meter reader officer "${reader.name}" (ID: ${reader.employeeId || reader.id}).`
    );
    window.dispatchEvent(new Event('twd_database_updated'));
    toast.success('Officer Approved', `${reader.name} has been activated for field inspection duty.`);
  };

  // Action: Toggle Meter Reader Active/Inactive Status
  const handleToggleReaderStatus = async (reader: MeterReader) => {
    const current = reader.employmentStatus || ((reader as any).status === 'inactive' ? 'inactive' : 'active');
    const nextStatus: 'active' | 'inactive' = current === 'active' ? 'inactive' : 'active';

    const allReaders = mockDb.getReaders();
    const updated = allReaders.map(r => {
      if (r.id === reader.id || (reader.employeeId && r.employeeId === reader.employeeId)) {
        return { ...r, employmentStatus: nextStatus, status: nextStatus };
      }
      return r;
    });
    mockDb.saveReaders(updated);
    setReaders(updated);

    const allUsers = mockDb.getUsers();
    const updatedUsers = allUsers.map(u => {
      const rEmail = reader.email?.trim().toLowerCase();
      const rUser = reader.username?.trim().toLowerCase();
      const uEmail = u.email?.trim().toLowerCase();
      const uUsername = u.username?.trim().toLowerCase();
      const isMatch =
        u.id === reader.id ||
        (reader.employeeId && u.employeeId === reader.employeeId) ||
        (rEmail && uEmail && uEmail === rEmail) ||
        (rUser && ((uUsername && uUsername === rUser) || (uEmail && uEmail === `${rUser}@twd.gov.ph`)));
      if (isMatch) {
        return { ...u, status: nextStatus };
      }
      return u;
    });
    mockDb.saveUsers(updatedUsers);

    try {
      await apiClient.patch(`/api/readers/${encodeURIComponent(reader.id)}`, {
        employmentStatus: nextStatus,
        status: nextStatus,
        employeeId: reader.employeeId
      });
      sendRealtimeMessage('staff:status_updated', {
        readerId: reader.id,
        employmentStatus: nextStatus,
        status: nextStatus
      });
    } catch (err) {
      console.warn('[AdminPortal] Error syncing reader toggle status to API:', err);
    }

    mockDb.addAuditLog(
      currentUser.id,
      currentUser.name,
      'admin',
      'Update Staff Status',
      `Changed meter reader "${reader.name}" status to ${nextStatus.toUpperCase()}.`
    );
    window.dispatchEvent(new Event('twd_database_updated'));
    toast.info('Status Updated', `${reader.name} is now marked as ${nextStatus === 'active' ? 'Active' : 'Inactive'}.`);
  };

  // Action: Update Meter Reader Officer
  const handleUpdateReader = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingReaderModal) return;

    const normalizedEditRoutes = resolveReaderAssignedRoutes(editingReaderModal);
    const joinedEditRoutes = normalizedEditRoutes.join(', ');
    const normalizedReaderPayload: MeterReader = {
      ...editingReaderModal,
      assignedRoutes: normalizedEditRoutes,
      targetRoute: joinedEditRoutes,
      zone: joinedEditRoutes
    };

    const allReaders = mockDb.getReaders();
    const updated = allReaders.map(r => r.id === normalizedReaderPayload.id ? normalizedReaderPayload : r);
    mockDb.saveReaders(updated);
    setReaders(updated);

    // Sync user account
    const allUsers = mockDb.getUsers();
    const updatedUsers = allUsers.map(u => {
      const rEmail = normalizedReaderPayload.email?.trim().toLowerCase();
      const rUser = normalizedReaderPayload.username?.trim().toLowerCase();
      const uEmail = u.email?.trim().toLowerCase();
      const uUsername = u.username?.trim().toLowerCase();
      const isMatch =
        u.id === normalizedReaderPayload.id ||
        (normalizedReaderPayload.employeeId && u.employeeId === normalizedReaderPayload.employeeId) ||
        (rEmail && uEmail && uEmail === rEmail) ||
        (rUser && ((uUsername && uUsername === rUser) || (uEmail && uEmail === `${rUser}@twd.gov.ph`)));
      if (isMatch) {
        return {
          ...u,
          name: normalizedReaderPayload.name,
          status: (normalizedReaderPayload.employmentStatus === 'active' ? 'active' : 'inactive') as User['status']
        };
      }
      return u;
    });
    mockDb.saveUsers(updatedUsers);

    // Sync to backend API
    try {
      await apiClient.patch(`/api/readers/${encodeURIComponent(normalizedReaderPayload.id)}`, normalizedReaderPayload);
      sendRealtimeMessage('staff:status_updated', {
        readerId: normalizedReaderPayload.id,
        employmentStatus: normalizedReaderPayload.employmentStatus,
        status: normalizedReaderPayload.employmentStatus,
        reader: normalizedReaderPayload
      });
    } catch (err) {
      console.warn('[AdminPortal] Error syncing reader edit to API:', err);
    }

    mockDb.addAuditLog(
      currentUser.id,
      currentUser.name,
      'admin',
      'Update Meter Reader',
      `Updated profile, routes (${joinedEditRoutes}) & status (${normalizedReaderPayload.employmentStatus}) for field officer "${normalizedReaderPayload.name}".`
    );
    setEditingReaderModal(null);
    window.dispatchEvent(new Event('twd_database_updated'));
    toast.success('Officer Updated', `Reader profile & ${normalizedEditRoutes.length} route area(s) for ${normalizedReaderPayload.name} updated.`);
  };

  // Action: Route assignment changes
  const handleSaveRouteAssignment = (routeId: string) => {
    const selectedReader = readers.find(r => r.id === assignedReaderId);
    if (!selectedReader) return;

    const targetRouteObj = routes.find(r => r.id === routeId);
    const updatedRoutes = routes.map(r => {
      if (r.id === routeId) {
        return {
          ...r,
          assignedReaderId: selectedReader.id,
          assignedReaderName: selectedReader.name,
          status: 'in_progress' as const
        };
      }
      return r;
    });

    mockDb.saveRoutes(updatedRoutes);
    setRoutes(updatedRoutes);

    if (targetRouteObj?.routeName) {
      const mergedReaderRoutes = resolveReaderAssignedRoutes({
        assignedRoutes: [...resolveReaderAssignedRoutes(selectedReader), targetRouteObj.routeName]
      });
      const joinedReaderRoutes = mergedReaderRoutes.join(', ');
      const updatedReadersList = mockDb.getReaders().map(rd =>
        rd.id === selectedReader.id
          ? { ...rd, assignedRoutes: mergedReaderRoutes, targetRoute: joinedReaderRoutes, zone: joinedReaderRoutes }
          : rd
      );
      mockDb.saveReaders(updatedReadersList);
      setReaders(updatedReadersList);
      apiClient
        .patch(`/api/readers/${encodeURIComponent(selectedReader.id)}`, {
          assignedRoutes: mergedReaderRoutes,
          targetRoute: joinedReaderRoutes,
          zone: joinedReaderRoutes
        })
        .catch(() => {});
    }

    mockDb.addAuditLog(
      currentUser.id,
      currentUser.name,
      'admin',
      'Reassign Service Area Route',
      `Reallocated zone route "${targetRouteObj?.routeName}" to field officer "${selectedReader.name}".`
    );

    setEditingRouteId(null);
    loadAllDataFromStore();
  };

  // Action: Verify Mobile Submitted Reading — approving immediately triggers billing & rolls forward consumer baseline
  const handleVerifyReading = (readingId: string, status: 'verified' | 'flagged_abnormal') => {
    if (status === 'verified') {
      const targetRead = readings.find(r => r.id === readingId);
      if (targetRead) {
        handleIssueBillings([targetRead]);
      }
      return;
    }

    const activeCfg = getActiveTariffConfig();
    const updated = readings.map(r => {
      if (r.id === readingId) {
        const billAmt = getReadingEffectiveBillAmount(r, r.classification);
        const fTax = calculateFranchiseTax(billAmt, activeCfg);
        return {
          ...r,
          status,
          isBillingIssued: r.isBillingIssued === true ? true : false,
          billAmount: billAmt,
          franchiseTax: fTax,
          totalAmount: Math.round((billAmt + fTax + (r.arrears || 0)) * 100) / 100,
          appliedTariffVersion: r.appliedTariffVersion || activeCfg.version,
          tariffBaselineSchema: OFFICIAL_TARIFF_BASELINE_SCHEMA,
        };
      }
      return r;
    });

    mockDb.saveReadings(updated);
    setReadings(updated);

    apiClient
      .rejectReading(readingId, 'Flagged by Administrator for field re-inspection', currentUser.name)
      .catch(() => {});

    mockDb.addAuditLog(
      currentUser.id,
      currentUser.name,
      'admin',
      'Flagged Meter Recording',
      `Verification flag updated on reading #${readingId} to ${status.toUpperCase()} and dispatched to Mobile Field Terminal for re-inspection.`
    );
    toast.warning('Flagged for Field Re-inspection', `Reading #${readingId} flagged and dispatched to the Mobile Field Terminal.`);
    loadAllDataFromStore();
  };

  // Action: Manual Two-Way Sync with Live Mobile Field Terminal (https://meterreader-tyy5.onrender.com)
  const handleSyncMobileTerminalNow = async () => {
    if (isSyncingMobileBridge) return;
    setIsSyncingMobileBridge(true);
    try {
      const res = await apiClient.syncMobileBridgeNow();
      if (res?.bridge) {
        setMobileBridgeStatus(res.bridge);
      }
      lastAdminRemoteSyncRef.current = 0;
      loadAllDataFromStore(true);
      toast.success(
        'Mobile Terminal Synchronized',
        res?.message || `Synchronized readers, validated consumers, meters, and field readings with ${MOBILE_FIELD_TERMINAL_URL}.`
      );
    } catch {
      toast.error('Mobile Terminal Unreachable', 'Could not reach the Mobile Field Terminal right now. Automatic background retry is active.');
    } finally {
      setIsSyncingMobileBridge(false);
    }
  };

  // Action: Approve Single Reading or Entire Reader Submission Batch -> Immediately Triggers Official Billing & Consumer Sync
  const handleApproveReadingBatch = (readingsToApprove: MeterReading[], readerNameLabel?: string) => {
    if (!readingsToApprove || readingsToApprove.length === 0) return;
    handleIssueBillings(readingsToApprove, undefined, readerNameLabel);
  };

  // Action: Approve Reading(s) & Issue Official Consumer Billing Statement(s) (Unlocks Receipt, Baseline Continuity & Billing Notice on Consumer Portal)
  const handleIssueBillings = (readingsToBill: MeterReading[], customDueDate?: string, approvalSourceLabel?: string) => {
    if (!readingsToBill || readingsToBill.length === 0) return;
    const activeCfg = getActiveTariffConfig();

    // Process sequential readings in chronological ascending order so multi-cycle approvals chain 5-digit odometer dials (00000–99999) cleanly
    const orderedTargets = [...readingsToBill].sort(
      (a, b) =>
        new Date(a.readingDate || 0).getTime() - new Date(b.readingDate || 0).getTime() ||
        new Date(a.submittedAt || 0).getTime() - new Date(b.submittedAt || 0).getTime() ||
        normalizeOdometerReading(a.currentReading ?? a.presentReading ?? 0) -
          normalizeOdometerReading(b.currentReading ?? b.presentReading ?? 0)
    );
    const targetIds = new Set(orderedTargets.map(r => r.id));
    const baseTimestampMs = Date.now();
    const issuedMap = new Map<string, MeterReading>();
    const workingReadings = [...readings];

    orderedTargets.forEach((targetItem, seqIdx) => {
      const idxInWorking = workingReadings.findIndex(w => w.id === targetItem.id);
      const r = idxInWorking >= 0 ? workingReadings[idxInWorking] : targetItem;
      const cleanAcc = String(r.accountNumber || '').replace(/^#/, '').trim().toUpperCase();
      const cleanMeter = String(r.meterNumber || '').trim().toUpperCase();
      const matchedConsumer = consumers.find(
        c =>
          (cleanAcc && String(c.accountNumber || '').replace(/^#/, '').trim().toUpperCase() === cleanAcc) ||
          (cleanMeter && String(c.meterNumber || '').trim().toUpperCase() === cleanMeter)
      );
      const matchedMeter = meters.find(
        m =>
          (cleanMeter && String(m.meterNumber || '').trim().toUpperCase() === cleanMeter) ||
          (cleanAcc && String(m.linkedAccountNumber || '').replace(/^#/, '').trim().toUpperCase() === cleanAcc)
      );

      const cls: 'Residential' | 'Commercial' =
        (r.classification || matchedConsumer?.consumerType) === 'Commercial' ? 'Commercial' : 'Residential';

      const currVal = normalizeOdometerReading(r.currentReading ?? r.presentReading ?? 0);

      // Find most recent verified baseline chronologically (preserving 5-digit odometer 99999 -> 00000 rollover)
      const priorApprovedForConsumer = workingReadings
        .filter(prev => {
          if (!prev || prev.id === r.id || prev.status === 'cancelled') return false;
          if (prev.status !== 'verified' && !isOfficialBillIssued(prev)) return false;
          const pAcc = String(prev.accountNumber || '').replace(/^#/, '').trim().toUpperCase();
          const pMeter = String(prev.meterNumber || '').trim().toUpperCase();
          return Boolean((cleanAcc && pAcc === cleanAcc) || (cleanMeter && pMeter === cleanMeter));
        })
        .sort(compareReadingsCanonical);

      const fallbackBaseline = normalizeOdometerReading(
        priorApprovedForConsumer[0]?.currentReading ??
          priorApprovedForConsumer[0]?.presentReading ??
          matchedConsumer?.currentReading ??
          matchedConsumer?.previousReading ??
          matchedMeter?.lastReadingValue ??
          0
      );

      let rawPrev = normalizeOdometerReading(r.previousReading ?? 0);
      if (rawPrev === 0 && fallbackBaseline > 0 && (currVal >= fallbackBaseline || !isImplausibleRollover(fallbackBaseline, currVal))) {
        rawPrev = fallbackBaseline;
      }
      if (rawPrev > currVal && isImplausibleRollover(rawPrev, currVal)) {
        rawPrev = fallbackBaseline <= currVal || !isImplausibleRollover(fallbackBaseline, currVal) ? fallbackBaseline : 0;
      }
      const odoCalc = computeOdometerConsumption(rawPrev, currVal, r.consumption);
      const prevVal = odoCalc.previousReading;
      const usageVal = odoCalc.consumption;

      // Compute official arrears representing the customer's unpaid balance from previous billing periods
      const computedArrears = computeHistoricalArrearsForReading(
        workingReadings,
        r.accountNumber,
        r.readingDate || r.billingPeriod,
        r.id,
        cls
      );

      const waterCharge = calculateWaterTariff(usageVal, cls, activeCfg);
      const fTax = calculateFranchiseTax(waterCharge, activeCfg);
      const lPenalty = calculateLatePenalty(waterCharge, activeCfg);
      const totalDue = Math.round((waterCharge + fTax + computedArrears) * 100) / 100;
      const afterDue = Math.round((totalDue + lPenalty) * 100) / 100;
      const finalDueDate = (customDueDate && customDueDate.trim()) || r.dueDate || computeDefaultDueDate(r.readingDate);
      const issuedIso = new Date(baseTimestampMs + seqIdx).toISOString();
      const existingPaid = Math.min(totalDue, Math.max(0, Math.round((Number(r.paidAmount) || 0) * 100) / 100));
      const nextRemaining = Math.max(0, Math.round((totalDue - existingPaid) * 100) / 100);
      const nextPayStatus: 'paid' | 'partial' | 'unpaid' =
        r.paymentStatus === 'paid' || totalDue <= 0.01 || nextRemaining <= 0.009
          ? 'paid'
          : existingPaid > 0 || r.paymentStatus === 'partial'
            ? 'partial'
            : 'unpaid';

      const billedRecord: MeterReading = {
        ...r,
        previousReading: prevVal,
        presentReading: currVal,
        currentReading: currVal,
        consumption: usageVal,
        status: 'verified',
        classification: cls,
        isBillingIssued: true,
        billingIssuedAt: issuedIso,
        billingIssuedBy: currentUser.name,
        invoiceNumber: r.invoiceNumber || `INV-${new Date().getFullYear()}-${Math.floor(100000 + Math.random() * 900000)}`,
        dueDate: finalDueDate,
        billAmount: waterCharge,
        franchiseTax: fTax,
        arrears: computedArrears,
        totalAmount: totalDue,
        penaltyAmount: lPenalty,
        amountAfterDueDate: afterDue,
        appliedTariffVersion: activeCfg.version,
        tariffBaselineSchema: OFFICIAL_TARIFF_BASELINE_SCHEMA,
        paymentStatus: nextPayStatus,
        paidAmount: nextPayStatus === 'paid' ? totalDue : existingPaid,
        remainingBalance: nextPayStatus === 'paid' ? 0 : nextRemaining,
      };

      issuedMap.set(r.id, billedRecord);
      if (idxInWorking >= 0) {
        workingReadings[idxInWorking] = billedRecord;
      } else {
        workingReadings.unshift(billedRecord);
      }
    });

    const targetIdList = Array.from(targetIds);

    const updatedReadings = sanitizeMultiBillDuplicateArrears(
      workingReadings
        .map(r => (targetIds.has(r.id) ? issuedMap.get(r.id) || r : r))
        .sort(compareReadingsCanonical)
    );

    mockDb.saveReadings(updatedReadings, { skipBackendSync: true });
    setReadings(updatedReadings);

    // Recalculate consumer outstandingBalance AND roll forward Previous/Present/Current meter baselines chronologically
    const affectedAccounts = new Set(
      Array.from(issuedMap.values())
        .map(b => (b.accountNumber || '').replace(/^#/, '').trim().toLowerCase())
        .filter(Boolean)
    );
    const syncedChangedConsumers: Consumer[] = [];
    const updatedConsumers = consumers.map(c => {
      const cAcct = (c.accountNumber || '').replace(/^#/, '').trim().toLowerCase();
      if (!affectedAccounts.has(cAcct)) return c;
      const consumerVerified = updatedReadings
        .filter(r => (r.accountNumber || '').replace(/^#/, '').trim().toLowerCase() === cAcct && r.status === 'verified')
        .sort(compareReadingsCanonical);
      const latestVerified = consumerVerified[0];
      const newArrears = computeAccountOutstandingBalance(updatedReadings, c.accountNumber, c.consumerType);
      const isNotice = normalizeConsumerStatus(c.status, Boolean(c.isDisconnected)) === 'Disconnection Notice';
      const evalRes = isNotice ? evaluateAccountGracePeriod(c, updatedReadings) : null;
      const shouldRestore = Boolean(isNotice && (newArrears <= 0.5 || (evalRes && !evalRes.isExceeded)));
      const shouldAdvanceBaseline = Boolean(
        latestVerified &&
        (!c.lastReadingDate || !latestVerified.readingDate || latestVerified.readingDate >= c.lastReadingDate)
      );
      const nextConsumer: Consumer = {
        ...c,
        outstandingBalance: newArrears,
        ...(shouldRestore ? {
          status: 'active' as const,
          statusUpdatedAt: new Date().toISOString(),
          disconnectionNoticeDate: undefined,
          disconnectionCutoffDate: undefined,
          blockReason: undefined,
          gracePeriodOverdueDays: 0,
          unpaidCyclesCount: 0,
        } : {}),
        ...(shouldAdvanceBaseline && latestVerified ? {
          previousReading: latestVerified.previousReading,
          presentReading: latestVerified.presentReading ?? latestVerified.currentReading,
          currentReading: latestVerified.currentReading,
          lastConsumption: latestVerified.consumption,
          lastReadingDate: latestVerified.readingDate,
        } : {}),
      };
      syncedChangedConsumers.push(nextConsumer);
      return nextConsumer;
    });
    mockDb.saveConsumers(updatedConsumers);
    setConsumers(updatedConsumers);
    if (syncedChangedConsumers.length > 0) {
      apiClient.reconcileConsumers(syncedChangedConsumers).catch(() => {});
      syncedChangedConsumers.filter(sc => sc.status === 'active').forEach(sc => {
        pushIssuedConsumerToFirestore(sc, undefined, undefined, false).catch(() => {});
      });
    }

    // Also advance WaterMeter.lastReadingValue chronologically so next meter reader inspection starts from latest approved dial
    let metersChanged = false;
    const updatedMeters = meters.map(m => {
      const mAcct = (m.linkedAccountNumber || '').replace(/^#/, '').trim().toLowerCase();
      if (!mAcct || !affectedAccounts.has(mAcct)) return m;
      const matchingCons = updatedConsumers.find(
        c => (c.accountNumber || '').replace(/^#/, '').trim().toLowerCase() === mAcct
      );
      if (
        matchingCons &&
        typeof matchingCons.currentReading === 'number' &&
        (!m.lastReadingDate || !matchingCons.lastReadingDate || matchingCons.lastReadingDate >= m.lastReadingDate)
      ) {
        metersChanged = true;
        return {
          ...m,
          lastReadingValue: normalizeOdometerReading(matchingCons.currentReading),
          lastReadingDate: matchingCons.lastReadingDate || m.lastReadingDate,
        };
      }
      return m;
    });
    if (metersChanged) {
      mockDb.saveMeters(updatedMeters);
      setMeters(updatedMeters);
    }

    // Dispatch Official Billing Notification + Cross-Device Reconcile + Real-Time Broadcast
    const issuedBillsList = Array.from(issuedMap.values());
    const createdNotifs: any[] = [];
    issuedMap.forEach(bill => {
      const matchedConsumer = updatedConsumers.find(
        c => (c.accountNumber || '').replace(/^#/, '').trim().toLowerCase() === (bill.accountNumber || '').replace(/^#/, '').trim().toLowerCase()
      );
      const notif = mockDb.addNotification({
        accountNumber: bill.accountNumber,
        consumerId: matchedConsumer?.id,
        userId: matchedConsumer?.linkedUserId,
        consumerEmail: matchedConsumer?.email,
        title: `Water Bill Issued - ${bill.billingPeriod || 'New Statement'}`,
        message: `Your meter reading for ${bill.billingPeriod} has been approved by Administration (Previous Dial: ${formatOdometerReading(bill.previousReading)} → Present Dial: ${formatOdometerReading(bill.presentReading ?? bill.currentReading)} • Usage: ${bill.consumption} m³). Basic Charge: ₱${(bill.billAmount || 0).toFixed(2)} | Total Due: ₱${(bill.totalAmount || 0).toFixed(2)} (Due: ${bill.dueDate}). Your official Water Billing Notice & Receipt is now available on your dashboard.`,
        type: 'billing',
        readingId: bill.id,
        billingPeriod: bill.billingPeriod,
        remainingBalance: bill.totalAmount || bill.billAmount || 0,
      });
      createdNotifs.push(notif);

      sendRealtimeMessage('READING_APPROVED_BILL_ISSUED', {
        accountNumber: bill.accountNumber,
        consumerEmail: matchedConsumer?.email,
        userId: matchedConsumer?.linkedUserId,
        billingPeriod: bill.billingPeriod,
        previousReading: bill.previousReading,
        presentReading: bill.presentReading ?? bill.currentReading,
        currentReading: bill.currentReading,
        consumption: bill.consumption,
        reading: bill,
        notification: notif,
        message: `Official water bill for ${bill.billingPeriod} (Dial ${formatOdometerReading(bill.previousReading)} → ${formatOdometerReading(bill.currentReading)} = ${bill.consumption} m³ • ₱${(bill.totalAmount || bill.billAmount || 0).toFixed(2)}) has been issued.`,
      });
      sendRealtimeMessage('CONSUMER_NOTIFICATION_CREATED', {
        accountNumber: bill.accountNumber,
        consumerEmail: matchedConsumer?.email,
        userId: matchedConsumer?.linkedUserId,
        notification: notif,
      });
    });

    // Ordered backend sync: reconcile issued bills first (with stripped oversized images), then approve reading queue IDs, then push consumers/notifications
    void (async () => {
      try {
        if (issuedBillsList.length > 0) {
          await apiClient
            .reconcileBillings({ readings: stripOversizedImagesForSync(issuedBillsList) }, { skipLogging: true })
            .catch(() => {});
        }
        if (targetIdList.length === 1) {
          await apiClient.approveReading(targetIdList[0], currentUser.name).catch(() => {});
        } else if (targetIdList.length > 1) {
          await apiClient.approveReadingBatch(targetIdList, currentUser.name).catch(() => {});
        }
        if (createdNotifs.length > 0) {
          await safeBackendFetch('/api/consumers/reconcile', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-portal': 'admin' },
            body: JSON.stringify({
              consumers: updatedConsumers.filter(c => affectedAccounts.has((c.accountNumber || '').replace(/^#/, '').trim().toLowerCase())),
              notifications: createdNotifs,
            }),
          }).catch(() => {});
        }
      } catch {
        // Non-blocking background reconciliation
      }
    })();

    window.dispatchEvent(new Event('twd_database_updated'));

    if (issuedMap.size === 1) {
      const single = Array.from(issuedMap.values())[0];
      mockDb.addAuditLog(
        currentUser.id,
        currentUser.name,
        'admin',
        'Approved Reading & Issued Official Billing',
        `Approved reading #${single.id} (Dial ${formatOdometerReading(single.previousReading)} → ${formatOdometerReading(single.currentReading)} = ${single.consumption} m³) and issued billing ${single.invoiceNumber} for ${single.consumerName} (Account #${single.accountNumber}, ${single.billingPeriod}, Total Due: ₱${(single.totalAmount || 0).toFixed(2)}).`
      );
      toast.success(
        'Reading Approved & Bill Issued',
        `${single.consumerName} (#${single.accountNumber}): Dial ${formatOdometerReading(single.previousReading)} → ${formatOdometerReading(single.currentReading)} (${single.consumption} m³) • ₱${(single.totalAmount || 0).toFixed(2)} sent to Consumer Portal.`,
        5500
      );
    } else {
      const totalIssuedAmt = Array.from(issuedMap.values()).reduce((s, b) => s + (b.totalAmount || 0), 0);
      mockDb.addAuditLog(
        currentUser.id,
        currentUser.name,
        'admin',
        'Batch Approved Readings & Issued Official Billings',
        `Approved ${issuedMap.size} readings${approvalSourceLabel ? ` from ${approvalSourceLabel}` : ''} and issued official billing statements totaling ₱${totalIssuedAmt.toFixed(2)} to Consumer Portal.`
      );
      toast.success(
        'Batch Approved & Bills Issued',
        `Approved ${issuedMap.size} readings and published ₱${totalIssuedAmt.toFixed(2)} in official billing statements to Consumer Accounts.`,
        5500
      );
    }
  };

  // Action: Open Create / Issue Billing Modal (optionally pre-selecting a consumer or unbilled reading)
  const openCreateBillModal = (preselectedAccount?: string, existingReading?: MeterReading) => {
    const activeConsumers = consumers.filter(
      c => c.accountNumber && !c.accountNumber.toUpperCase().startsWith('PENDING') && c.status !== 'archived'
    );
    const chosenConsumer =
      activeConsumers.find(c => c.accountNumber === (existingReading?.accountNumber || preselectedAccount)) ||
      activeConsumers[0];
    const acc = chosenConsumer?.accountNumber || '';
    const consumerReads = readings
      .filter(r => r.accountNumber === acc && r.status !== 'cancelled')
      .sort(compareReadingsCanonical);
    const unbilledMatch = existingReading || consumerReads.find(r => !isOfficialBillIssued(r));
    const latestIssued = consumerReads.find(r => isOfficialBillIssued(r) && (!unbilledMatch || r.id !== unbilledMatch.id));
    const latestVerified = consumerReads.find(r => r.status === 'verified' && (!unbilledMatch || r.id !== unbilledMatch.id));
    const fallbackBaseline = normalizeOdometerReading(
      latestIssued?.currentReading ??
        latestVerified?.currentReading ??
        chosenConsumer?.currentReading ??
        chosenConsumer?.previousReading ??
        0
    );
    const baseCurr = unbilledMatch
      ? normalizeOdometerReading(unbilledMatch.currentReading ?? unbilledMatch.presentReading ?? fallbackBaseline)
      : fallbackBaseline;
    const basePrev = unbilledMatch
      ? (Number(unbilledMatch.previousReading) > 0
          ? normalizeOdometerReading(unbilledMatch.previousReading)
          : baseCurr >= fallbackBaseline || !isImplausibleRollover(fallbackBaseline, baseCurr)
            ? fallbackBaseline
            : 0)
      : fallbackBaseline;
    const rDate = unbilledMatch?.readingDate || new Date().toISOString().split('T')[0];
    const dDate = unbilledMatch?.dueDate || computeDefaultDueDate(rDate);

    setCreateBillModal({
      isOpen: true,
      accountNumber: acc,
      billingPeriod:
        unbilledMatch?.billingPeriod ||
        deriveBillingPeriodFromSchedule(rDate, dDate),
      readingDate: rDate,
      dueDate: dDate,
      previousReading: formatOdometerReading(basePrev),
      currentReading: formatOdometerReading(baseCurr),
      notes: unbilledMatch?.notes || '',
      sourceReadingId: unbilledMatch?.id || '',
    });
  };

  // Action: Create & Issue Billing directly from Modal
  const handleCreateAndIssueBilling = () => {
    const targetConsumer = consumers.find(c => c.accountNumber === createBillModal.accountNumber);
    if (!targetConsumer) {
      toast.warning('Select Consumer', 'Please choose a valid active consumer account to bill.');
      return;
    }
    if (!isValidOdometerInput(createBillModal.previousReading) || !isValidOdometerInput(createBillModal.currentReading)) {
      toast.warning(
        'Invalid 5-Digit Odometer Dial',
        'Meter readings must be 5-digit odometer numbers between 00000 and 99999.'
      );
      return;
    }
    const prevVal = normalizeOdometerReading(createBillModal.previousReading);
    const currVal = normalizeOdometerReading(createBillModal.currentReading);
    if (isImplausibleRollover(prevVal, currVal)) {
      toast.warning(
        'Invalid Odometer Dial Progression',
        `Present dial (${formatOdometerReading(currVal)}) cannot be lower than Previous dial (${formatOdometerReading(prevVal)}) unless the 5-digit odometer wrapped past 99999 → 00000.`
      );
      return;
    }
    const odoResult = computeOdometerConsumption(prevVal, currVal);
    const usage = odoResult.consumption;
    const readDate = createBillModal.readingDate || new Date().toISOString().split('T')[0];
    const dueLabel = createBillModal.dueDate.trim() || computeDefaultDueDate(readDate);
    const periodLabel = createBillModal.billingPeriod.trim() || deriveBillingPeriodFromSchedule(readDate, dueLabel);
    const cls: 'Residential' | 'Commercial' = targetConsumer.consumerType === 'Commercial' ? 'Commercial' : 'Residential';

    const existingIdx = createBillModal.sourceReadingId
      ? readings.findIndex(r => r.id === createBillModal.sourceReadingId)
      : -1;

    // Only promote if this is an unbilled pending reading from a meter reader (not already an issued bill)
    // If it's already an issued bill or new cycle, we MUST create a new record while retaining all unpaid legacy bills!
    const isPromotingUnissuedReading =
      existingIdx >= 0 && !readings[existingIdx].isBillingIssued;

    if (usage <= 0 && !isPromotingUnissuedReading) {
      toast.warning('Zero Consumption', 'Consumption must be at least 1 m³ to generate a new manual water bill.');
      return;
    }

    const baseRecord: MeterReading =
      isPromotingUnissuedReading
        ? {
            ...readings[existingIdx],
            previousReading: prevVal,
            presentReading: currVal,
            currentReading: currVal,
            consumption: usage,
            readingDate: readDate,
            billingPeriod: periodLabel,
            dueDate: dueLabel,
            notes: createBillModal.notes || readings[existingIdx].notes,
          }
        : {
            id: `BILL-${targetConsumer.accountNumber}-${Date.now().toString().slice(-6)}`,
            accountNumber: targetConsumer.accountNumber,
            consumerName: targetConsumer.name,
            meterNumber: targetConsumer.meterNumber || `MT-${targetConsumer.accountNumber}`,
            meterBrand: targetConsumer.meterBrand || 'EVER',
            sequenceNo: targetConsumer.sequenceNo || Math.floor(100 + Math.random() * 899),
            address: targetConsumer.address,
            addressZone: targetConsumer.sitioZone || targetConsumer.barangay || '',
            route: `${targetConsumer.barangay || 'Poblacion'} Route`,
            previousReading: prevVal,
            presentReading: currVal,
            currentReading: currVal,
            consumption: usage,
            readingDate: readDate,
            meterReaderDate: readDate,
            submittedAt: new Date().toISOString(),
            status: 'verified',
            meterReaderName: currentUser.name || 'Billing Desk Officer',
            imageUrl: '',
            billingPeriod: periodLabel,
            dueDate: dueLabel,
            classification: cls,
            notes: createBillModal.notes || 'Official billing generated by Administration',
          };

    const activeCfg = getActiveTariffConfig();
    const computedArrears = computeHistoricalArrearsForReading(
      readings,
      targetConsumer.accountNumber,
      baseRecord.readingDate || baseRecord.billingPeriod,
      baseRecord.id,
      cls
    );

    const waterCharge = calculateWaterTariff(usage, cls, activeCfg);
    const fTax = calculateFranchiseTax(waterCharge, activeCfg);
    const lPenalty = calculateLatePenalty(waterCharge, activeCfg);
    const totalDue = Math.round((waterCharge + fTax + computedArrears) * 100) / 100;
    const afterDue = Math.round((totalDue + lPenalty) * 100) / 100;

    const finalizedBill: MeterReading = {
      ...baseRecord,
      previousReading: prevVal,
      presentReading: currVal,
      currentReading: currVal,
      consumption: usage,
      status: 'verified',
      classification: cls,
      isBillingIssued: true,
      billingIssuedAt: new Date().toISOString(),
      billingIssuedBy: currentUser.name,
      invoiceNumber: baseRecord.invoiceNumber || `INV-${new Date().getFullYear()}-${Math.floor(100000 + Math.random() * 900000)}`,
      dueDate: dueLabel,
      billAmount: waterCharge,
      franchiseTax: fTax,
      arrears: computedArrears,
      totalAmount: totalDue,
      penaltyAmount: lPenalty,
      amountAfterDueDate: afterDue,
      appliedTariffVersion: activeCfg.version,
      tariffBaselineSchema: OFFICIAL_TARIFF_BASELINE_SCHEMA,
      paymentStatus: totalDue <= 0.01 ? 'paid' : 'unpaid',
      paidAmount: 0,
      remainingBalance: totalDue <= 0.01 ? 0 : totalDue,
    };

    const nextReadings = sanitizeMultiBillDuplicateArrears<MeterReading>(
      (isPromotingUnissuedReading
        ? readings.map((r, i) => (i === existingIdx ? finalizedBill : r))
        : [finalizedBill, ...readings]
      ).sort(compareReadingsCanonical)
    );

    mockDb.saveReadings(nextReadings, { skipBackendSync: true });
    setReadings(nextReadings);

    const newArrears = computeAccountOutstandingBalance(nextReadings, targetConsumer.accountNumber, cls);
    const shouldAdvanceCreateBaseline = !targetConsumer.lastReadingDate || readDate >= targetConsumer.lastReadingDate;
    const isNoticeCreate = normalizeConsumerStatus(targetConsumer.status, Boolean(targetConsumer.isDisconnected)) === 'Disconnection Notice';
    const evalCreate = isNoticeCreate ? evaluateAccountGracePeriod({ ...targetConsumer, outstandingBalance: newArrears }, nextReadings) : null;
    const shouldRestoreCreate = Boolean(isNoticeCreate && (newArrears <= 0.5 || (evalCreate && !evalCreate.isExceeded)));

    const updatedConsumers = consumers.map(c =>
      c.accountNumber === targetConsumer.accountNumber
        ? {
            ...c,
            outstandingBalance: newArrears,
            ...(shouldRestoreCreate
              ? {
                  status: 'active' as const,
                  statusUpdatedAt: new Date().toISOString(),
                  disconnectionNoticeDate: undefined,
                  disconnectionCutoffDate: undefined,
                  blockReason: undefined,
                  gracePeriodOverdueDays: 0,
                  unpaidCyclesCount: 0,
                }
              : {}),
            ...(shouldAdvanceCreateBaseline
              ? {
                  previousReading: prevVal,
                  presentReading: currVal,
                  currentReading: currVal,
                  lastConsumption: usage,
                  lastReadingDate: readDate,
                }
              : {}),
          }
        : c
    );
    mockDb.saveConsumers(updatedConsumers);
    setConsumers(updatedConsumers);
    const updatedTargetCons = updatedConsumers.find(c => c.accountNumber === targetConsumer.accountNumber);
    if (updatedTargetCons) {
      apiClient.reconcileConsumers([updatedTargetCons]).catch(() => {});
    }

    const updatedMeters = meters.map(m =>
      (m.linkedAccountNumber === targetConsumer.accountNumber || m.meterNumber === targetConsumer.meterNumber) &&
      (!m.lastReadingDate || readDate >= m.lastReadingDate)
        ? {
            ...m,
            lastReadingValue: currVal,
            lastReadingDate: readDate,
          }
        : m
    );
    mockDb.saveMeters(updatedMeters);
    setMeters(updatedMeters);

    const createdNotif = mockDb.addNotification({
      accountNumber: targetConsumer.accountNumber,
      consumerId: targetConsumer.id,
      userId: targetConsumer.linkedUserId,
      consumerEmail: targetConsumer.email,
      title: `Water Bill Issued - ${periodLabel}`,
      message: `Your official water billing statement for ${periodLabel} (Dial ${formatOdometerReading(prevVal)} → ${formatOdometerReading(currVal)} • ${usage} m³) has been generated and issued by Tagoloan Water District Administration. Total Basic Charge: ₱${waterCharge.toFixed(2)} (Total Due: ₱${totalDue.toFixed(2)}). Due Date: ${dueLabel}. Your Water Billing Notice & Receipt is now available on your dashboard.`,
      type: 'billing',
      readingId: finalizedBill.id,
      billingPeriod: periodLabel,
      remainingBalance: totalDue,
    });

    void (async () => {
      try {
        await apiClient
          .reconcileBillings(
            { readings: stripOversizedImagesForSync([finalizedBill]), accountNumber: targetConsumer.accountNumber },
            { skipLogging: true }
          )
          .catch(() => {});
        if (isPromotingUnissuedReading) {
          await apiClient.approveReading(finalizedBill.id, currentUser.name).catch(() => {});
        }
      } catch {
        // Non-blocking sync
      }
    })();

    sendRealtimeMessage('READING_APPROVED_BILL_ISSUED', {
      accountNumber: targetConsumer.accountNumber,
      consumerEmail: targetConsumer.email,
      userId: targetConsumer.linkedUserId,
      billingPeriod: periodLabel,
      consumption: usage,
      reading: finalizedBill,
      notification: createdNotif,
      message: `Official water bill for ${periodLabel} (${usage} m³ • ₱${totalDue.toFixed(2)}) has been issued.`,
    });
    sendRealtimeMessage('CONSUMER_NOTIFICATION_CREATED', {
      accountNumber: targetConsumer.accountNumber,
      consumerEmail: targetConsumer.email,
      userId: targetConsumer.linkedUserId,
      notification: createdNotif,
    });

    safeBackendFetch('/api/consumers/reconcile', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-portal': 'admin' },
      body: JSON.stringify({
        consumers: updatedConsumers.filter(c => c.accountNumber === targetConsumer.accountNumber),
        notifications: [createdNotif],
      }),
    }).catch(() => {});

    mockDb.addAuditLog(
      currentUser.id,
      currentUser.name,
      'admin',
      'Created & Issued Official Consumer Billing',
      `Created and issued billing ${finalizedBill.invoiceNumber} for ${targetConsumer.name} (Account #${targetConsumer.accountNumber}, ${periodLabel}, Dial ${formatOdometerReading(prevVal)} → ${formatOdometerReading(currVal)} = ${usage} m³, Total Due: ₱${totalDue.toFixed(2)}).`
    );

    window.dispatchEvent(new Event('twd_database_updated'));
    setCreateBillModal(prev => ({ ...prev, isOpen: false }));
    toast.success(
      'Official Billing Created & Issued',
      `Billing statement for ${targetConsumer.name} (#${targetConsumer.accountNumber}) — ₱${totalDue.toFixed(2)} published to Consumer Portal.`,
      5000
    );
  };

  // Unified canonical helper: whether a consumer record is pending official Account # / Meter issuance
  const isConsumerRecordPending = (c: Consumer): boolean =>
    !isRealIssuedAccountNumber(c.accountNumber) || isPendingConsumerStatus(c.status);

  // Unified live balance helper for Consumers module (uses canonical issued bills when present, falling back to cached consumer balance)
  const getLiveConsumerBalance = (c: Consumer): number => {
    if (!isRealIssuedAccountNumber(c.accountNumber)) return 0;
    const accNorm = String(c.accountNumber || '').replace(/^#/, '').trim().toUpperCase();
    const hasIssued = readings.some(
      r =>
        String(r.accountNumber || '').replace(/^#/, '').trim().toUpperCase() === accNorm &&
        r.status !== 'cancelled' &&
        isOfficialBillIssued(r)
    );
    return hasIssued
      ? computeAccountOutstandingBalance(readings, c.accountNumber, c.consumerType)
      : Number(c.outstandingBalance || 0);
  };

  // Filtered and sorted consumers list logic
  const filteredConsumers = consumers.filter(c => {
    const isPending = isConsumerRecordPending(c);

    // 1. Smart Search Matcher: multi-token + compact ID/phone normalization across all consumer fields
    const matchesSearch = smartMatch(consumerSearch, [
      c.name,
      c.accountNumber,
      c.applicationNumber,
      c.meterNumber,
      c.rfidTag,
      c.email,
      c.contactNumber,
      c.address,
      c.barangay,
      c.sitioZone,
      c.businessName,
      c.status,
      c.consumerType,
      isPending ? 'pending approval issuance installation' : 'issued active',
      c.isRegistered ? 'registered online' : 'offline ledger'
    ]);

    // 2. Status Matcher
    const normStatus = normalizeConsumerStatus(c.status, Boolean(c.isDisconnected));
    const matchesStatus = 
      consumerStatusFilter === 'all' || 
      (consumerStatusFilter === 'pending_approval' 
        ? isPending 
        : consumerStatusFilter === 'Disconnection Notice'
          ? normStatus === 'Disconnection Notice'
          : consumerStatusFilter === 'disconnected'
            ? normStatus === 'disconnected'
            : consumerStatusFilter === 'inactive_archived'
              ? (!isPending && (normStatus === 'inactive' || normStatus === 'archived'))
              : (!isPending && normStatus === normalizeConsumerStatus(consumerStatusFilter, false)));

    // 3. Consumer Classification Matcher
    const matchesType = 
      consumerTypeFilter === 'all' || 
      (c.consumerType || 'Residential') === consumerTypeFilter;

    // 4. Barangay Matcher
    const matchesBarangay = 
      consumerBarangayFilter === 'all' || 
      (c.barangay || '').toLowerCase() === consumerBarangayFilter.toLowerCase() ||
      (c.address || '').toLowerCase().includes(consumerBarangayFilter.toLowerCase());

    return matchesSearch && matchesStatus && matchesType && matchesBarangay;
  }).sort((a, b) => {
    // 1. Pending accounts without issued IDs ALWAYS sit at the very top of the list
    // so administrators can immediately see new accounts without scrolling or searching
    const aPending = isConsumerRecordPending(a);
    const bPending = isConsumerRecordPending(b);

    if (aPending && !bPending) return -1;
    if (!aPending && bPending) return 1;

    // When both are pending, newest created account sits strictly at the very top
    if (aPending && bPending) {
      const aTime = a.createdAt || (a.registrationDate ? new Date(a.registrationDate).getTime() : 0);
      const bTime = b.createdAt || (b.registrationDate ? new Date(b.registrationDate).getTime() : 0);
      if (bTime !== aTime) return bTime - aTime;
    }

    if (consumerSortBy === 'name_asc') {
      return (a.name || '').localeCompare(b.name || '') || compareConsumersCanonical(a, b);
    }
    if (consumerSortBy === 'name_desc') {
      return (b.name || '').localeCompare(a.name || '') || compareConsumersCanonical(a, b);
    }
    if (consumerSortBy === 'account_asc') {
      const aAcc = a.accountNumber || 'ZZZZ';
      const bAcc = b.accountNumber || 'ZZZZ';
      return aAcc.localeCompare(bAcc, undefined, { numeric: true, sensitivity: 'base' }) || compareConsumersCanonical(a, b);
    }
    if (consumerSortBy === 'balance_desc') {
      return getLiveConsumerBalance(b) - getLiveConsumerBalance(a) || compareConsumersCanonical(a, b);
    }

    // Default 'recent': newest created or registered accounts at the top with deterministic canonical tie-breaker
    const aTime = a.createdAt || (a.registrationDate ? new Date(a.registrationDate).getTime() : 0);
    const bTime = b.createdAt || (b.registrationDate ? new Date(b.registrationDate).getTime() : 0);
    if (bTime !== aTime) return bTime - aTime;

    return compareConsumersCanonical(a, b);
  });

  // Basic stats for dashboard banners
  const totalConsumersWeight = consumers.length;
  const registeredWebUsers = consumers.filter(c => c.isRegistered).length;
  const pendingConsumersList = consumers.filter(
    c =>
      !c.accountNumber ||
      c.accountNumber.trim() === '' ||
      c.accountNumber.toUpperCase().startsWith('PENDING') ||
      c.accountNumber.toUpperCase() === 'PENDING ADMIN ISSUANCE' ||
      c.accountNumber.toUpperCase() === 'UNASSIGNED' ||
      c.accountNumber.toUpperCase() === 'UNISSUED' ||
      isPendingConsumerStatus(c.status)
  );
  const pendingConsumersCount = pendingConsumersList.length;
  const completedReadingsCount = readings.filter(r => r.status === 'verified').length;
  const pendingReadingsCount = readings.filter(
    r => (r.status === 'pending' || (r.status as string) === 'pending_approval') && Number(r.consumption || 0) < 20
  ).length;
  const flaggedAbnormalCount = readings.filter(
    r =>
      r.status === 'flagged_abnormal' ||
      ((r.status === 'pending' || (r.status as string) === 'pending_approval') && Number(r.consumption || 0) >= 20)
  ).length;
  const pendingReportsCount = reports.filter(r => r.status === 'pending' || r.hasUnreadConsumerUpdate).length;
  const pendingInstallationsCount = installationRequests.filter(
    r => r.hasUnreadAdminAlert || r.status === 'Pending Review' || (r.status === 'Installed' && !(r.meterSerialNumber && r.meterSerialNumber.trim()))
  ).length;
  const activeTechnicians = readers.filter(r => r.employmentStatus !== 'inactive' && (r as any).status !== 'inactive').length;
  const routesCoveredCount = routes.filter(rt => rt.assignedReaderId || rt.assignedReaderName).length;

  const renderSidebarContent = (isMobile = false) => (
    <>
      <div className="flex flex-col flex-1 min-h-0">
        {/* Platform Title */}
        <div className="h-20 flex items-center justify-between px-6 border-b border-slate-800 text-white shrink-0">
          <div className="flex items-center space-x-3">
            <div className="h-10 w-10 rounded-xl overflow-hidden bg-slate-950 border border-white/20 shadow-md p-0.5 shrink-0">
              <img 
                src="https://lh3.googleusercontent.com/d/1R8aOCfamLWF4BN_r3Nk02-6juOR6Zqjg"
                alt="Tagoloan Water District Logo"
                referrerPolicy="no-referrer"
                onError={(e) => {
                  (e.target as HTMLImageElement).src = 'https://drive.google.com/thumbnail?id=1R8aOCfamLWF4BN_r3Nk02-6juOR6Zqjg&sz=w500';
                }}
                className="w-full h-full object-cover rounded-lg"
              />
            </div>
            <div>
              <h1 className="text-sm font-black tracking-tight font-sans">Tagoloan Water</h1>
              <p className="text-[9px] uppercase tracking-widest text-blue-400 font-bold">Admin Workspace</p>
            </div>
          </div>

          {isMobile && (
            <button
              onClick={() => setIsMobileSidebarOpen(false)}
              className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white transition cursor-pointer"
              aria-label="Close sidebar"
            >
              <X className="h-5 w-5" />
            </button>
          )}
        </div>

        {/* Connected User Badge */}
        <div className="px-5 py-4 bg-slate-850/40 border-b border-slate-800 flex items-center space-x-3 shrink-0">
          <div className="h-8 w-8 rounded-full bg-blue-500/10 text-blue-400 flex items-center justify-center font-bold text-xs">
            AD
          </div>
          <div className="truncate">
            <h4 className="text-xs font-bold text-white leading-normal truncate">{currentUser.email?.toLowerCase() === 'admin@tagoloanwater.gov.ph' ? 'Admin' : currentUser.name}</h4>
            <p className="text-[10px] text-slate-500 uppercase tracking-widest">Office Director</p>
          </div>
        </div>

        {/* Nav links - Admin Portal Modules */}
        <nav className="p-3 space-y-1 overflow-y-auto flex-1 scrollbar-thin">
          {/* Dashboard Module */}
          <button
            id="admin-nav-dashboard"
            onClick={() => handleTabChange('dashboard')}
            className={`w-full flex items-center space-x-3 px-3.5 py-2.5 rounded-lg text-xs font-bold uppercase tracking-wider transition text-left cursor-pointer ${
              activeTab === 'dashboard' ? 'bg-blue-600 text-white shadow-md' : 'hover:text-white hover:bg-slate-800/50 text-slate-400'
            }`}
          >
            <Activity className="h-4 w-4 shrink-0 text-blue-400" />
            <span>Dashboard</span>
          </button>

          {/* Records Module */}
          <button
            id="admin-nav-records"
            onClick={() => handleTabChange('records')}
            className={`w-full flex items-center space-x-3 px-3.5 py-2.5 rounded-lg text-xs font-bold uppercase tracking-wider transition text-left cursor-pointer ${
              activeTab === 'records' ? 'bg-blue-600 text-white shadow-md' : 'hover:text-white hover:bg-slate-800/50 text-slate-400'
            }`}
          >
            <FolderLock className="h-4 w-4 shrink-0 text-amber-400" />
            <span>Records</span>
          </button>

          {/* Consumers Module */}
          <button
            id="admin-nav-consumers"
            onClick={() => handleTabChange('consumers')}
            className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-lg text-xs font-bold uppercase tracking-wider transition text-left cursor-pointer ${
              activeTab === 'consumers' ? 'bg-blue-600 text-white shadow-md' : 'hover:text-white hover:bg-slate-800/50 text-slate-400'
            }`}
          >
            <div className="flex items-center space-x-3">
              <Users className="h-4 w-4 shrink-0 text-emerald-400" />
              <span>Consumers</span>
            </div>
            {pendingConsumersCount > 0 && (
              <span
                className="bg-amber-500 text-slate-950 font-black text-[10px] px-2 py-0.5 rounded-full"
                title={`${pendingConsumersCount} newly registered consumer${pendingConsumersCount === 1 ? '' : 's'} pending review / ID issuance`}
              >
                {pendingConsumersCount}
              </span>
            )}
          </button>

          {/* Approvals Module */}
          <button
            id="admin-nav-approvals"
            onClick={() => handleTabChange('approvals')}
            className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-lg text-xs font-bold uppercase tracking-wider transition text-left cursor-pointer ${
              activeTab === 'approvals' ? 'bg-blue-600 text-white shadow-md' : 'hover:text-white hover:bg-slate-800/50 text-slate-400'
            }`}
          >
            <div className="flex items-center space-x-3">
              <CheckCircle className="h-4 w-4 shrink-0 text-sky-400" />
              <span>Approvals</span>
            </div>
            {(pendingReadingsCount + flaggedAbnormalCount) > 0 && (
              <span className="bg-amber-500 text-slate-950 font-black text-[10px] px-2 py-0.5 rounded-full">
                {pendingReadingsCount + flaggedAbnormalCount}
              </span>
            )}
          </button>

          {/* Bills Module */}
          <button
            id="admin-nav-bills"
            onClick={() => handleTabChange('bills')}
            className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-lg text-xs font-bold uppercase tracking-wider transition text-left cursor-pointer ${
              activeTab === 'bills' ? 'bg-blue-600 text-white shadow-md' : 'hover:text-white hover:bg-slate-800/50 text-slate-400'
            }`}
          >
            <span className="flex items-center space-x-3">
              <FileSpreadsheet className="h-4 w-4 shrink-0 text-purple-400" />
              <span>Bills</span>
            </span>
            {readings.filter(r => r.status === 'verified' && !isOfficialBillIssued(r)).length > 0 && (
              <span className="bg-amber-500 text-slate-950 text-[10px] font-black font-mono px-1.5 py-0.5 rounded-md">
                {readings.filter(r => r.status === 'verified' && !isOfficialBillIssued(r)).length}
              </span>
            )}
          </button>

          {/* Process Payment Module */}
          <button
            id="admin-nav-payments"
            onClick={() => handleTabChange('payments')}
            className={`w-full flex items-center space-x-3 px-3.5 py-2.5 rounded-lg text-xs font-bold uppercase tracking-wider transition text-left cursor-pointer ${
              activeTab === 'payments' ? 'bg-blue-600 text-white shadow-md' : 'hover:text-white hover:bg-slate-800/50 text-slate-400'
            }`}
          >
            <TrendingUp className="h-4 w-4 shrink-0 text-emerald-400" />
            <span>Process Payment</span>
          </button>

          {/* Meter Readings Module */}
          <button
            id="admin-nav-readings"
            onClick={() => handleTabChange('readings')}
            className={`w-full flex items-center space-x-3 px-3.5 py-2.5 rounded-lg text-xs font-bold uppercase tracking-wider transition text-left cursor-pointer ${
              activeTab === 'readings' ? 'bg-blue-600 text-white shadow-md' : 'hover:text-white hover:bg-slate-800/50 text-slate-400'
            }`}
          >
            <Droplet className="h-4 w-4 shrink-0 text-cyan-400" />
            <span>Meter Readings</span>
          </button>

          {/* Water Meters Module */}
          <button
            id="admin-nav-meters"
            onClick={() => handleTabChange('meters')}
            className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-lg text-xs font-bold uppercase tracking-wider transition text-left cursor-pointer ${
              activeTab === 'meters' ? 'bg-blue-600 text-white shadow-md' : 'hover:text-white hover:bg-slate-800/50 text-slate-400'
            }`}
          >
            <span className="flex items-center space-x-3">
              <SlidersHorizontal className="h-4 w-4 shrink-0 text-indigo-400" />
              <span>Water Meters</span>
            </span>
            {pendingInstallationsCount > 0 && (
              <span className="bg-sky-500 text-slate-950 font-black font-mono tabular-nums text-[10px] px-2 py-0.5 rounded-md">
                {pendingInstallationsCount}
              </span>
            )}
          </button>

          {/* Meter Readers Module */}
          <button
            id="admin-nav-readers"
            onClick={() => handleTabChange('readers')}
            className={`w-full flex items-center space-x-3 px-3.5 py-2.5 rounded-lg text-xs font-bold uppercase tracking-wider transition text-left cursor-pointer ${
              activeTab === 'readers' ? 'bg-blue-600 text-white shadow-md' : 'hover:text-white hover:bg-slate-800/50 text-slate-400'
            }`}
          >
            <UserCheck className="h-4 w-4 shrink-0 text-teal-400" />
            <span>Meter Readers</span>
          </button>

          {/* Barangays Module */}
          <button
            id="admin-nav-barangays"
            onClick={() => handleTabChange('barangays')}
            className={`w-full flex items-center space-x-3 px-3.5 py-2.5 rounded-lg text-xs font-bold uppercase tracking-wider transition text-left cursor-pointer ${
              activeTab === 'barangays' ? 'bg-blue-600 text-white shadow-md' : 'hover:text-white hover:bg-slate-800/50 text-slate-400'
            }`}
          >
            <MapPin className="h-4 w-4 shrink-0 text-orange-400" />
            <span>Barangays</span>
          </button>

          {/* Announcements & Customer Service Module */}
          <button
            id="admin-nav-announcements"
            onClick={() => handleTabChange('announcements')}
            className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-lg text-xs font-bold uppercase tracking-wider transition text-left cursor-pointer ${
              activeTab === 'announcements' ? 'bg-blue-600 text-white shadow-md' : 'hover:text-white hover:bg-slate-800/50 text-slate-400'
            }`}
          >
            <div className="flex items-center space-x-3">
              <BookOpen className="h-4 w-4 shrink-0 text-yellow-400" />
              <span>Announcements & Customer Service</span>
            </div>
            {pendingReportsCount > 0 && (
              <span className="bg-rose-500 text-white font-black text-[10px] px-2 py-0.5 rounded-full shadow-sm">
                {pendingReportsCount}
              </span>
            )}
          </button>

          {/* Unified Settings Module (Profile, Staff & Water Tariff Rates) */}
          <button
            id="admin-nav-settings"
            onClick={() => handleTabChange('settings')}
            className={`w-full flex items-center space-x-3 px-3.5 py-2.5 rounded-lg text-xs font-bold uppercase tracking-wider transition text-left cursor-pointer ${
              activeTab === 'settings' ? 'bg-blue-600 text-white shadow-md' : 'hover:text-white hover:bg-slate-800/50 text-slate-400'
            }`}
          >
            <Settings className="h-4 w-4 shrink-0 text-slate-300" />
            <span>Settings</span>
          </button>
        </nav>
      </div>

      {/* Logout Module */}
      <div className="p-3 border-t border-slate-800 shrink-0">
        <button
          onClick={onLogout}
          id="admin-nav-logout"
          className="w-full py-2.5 hover:bg-red-950/20 text-slate-400 hover:text-red-400 text-xs font-bold uppercase tracking-widest rounded-lg transition flex items-center justify-center space-x-2 border border-slate-800 hover:border-red-900/50 cursor-pointer"
        >
          <LogOut className="h-4 w-4 text-red-500" />
          <span>Logout</span>
        </button>
      </div>
    </>
  );

  return (
    <div className="min-h-screen bg-slate-50 flex" id="administrative-portal">
      {/* Steady Side Navigation panel on Desktop (lg+) */}
      <aside className="hidden lg:flex w-64 h-screen sticky top-0 bg-slate-900 text-slate-400 flex-col justify-between shrink-0 border-r border-slate-850 z-30 select-none">
        {renderSidebarContent(false)}
      </aside>

      {/* Collapsible Drawer Side Navigation panel on Mobile (<lg) */}
      {isMobileSidebarOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex" id="admin-mobile-sidebar-drawer">
          {/* Backdrop overlay */}
          <div 
            className="fixed inset-0 bg-slate-950/75 backdrop-blur-xs transition-opacity animate-fade-in"
            onClick={() => setIsMobileSidebarOpen(false)}
            aria-hidden="true"
          />
          {/* Sliding Drawer */}
          <aside className="relative w-72 max-w-[85vw] h-full bg-slate-900 text-slate-400 flex flex-col justify-between shrink-0 border-r border-slate-800 z-10 shadow-2xl animate-fade-in select-none">
            {renderSidebarContent(true)}
          </aside>
        </div>
      )}

      {/* Main Administrative Workplace Area */}
      <main ref={mainScrollRef} className="flex-grow flex flex-col h-screen overflow-y-auto min-w-0">
        {/* Upper Action Bar (Sticky at Top) */}
        <header className="sticky top-0 z-40 h-20 bg-white border-b border-slate-200/85 px-4 sm:px-8 flex items-center justify-between shadow-sm shrink-0">
          <div className="flex items-center space-x-3 min-w-0">
            {/* Mobile Hamburger Menu Button */}
            <button
              onClick={() => setIsMobileSidebarOpen(true)}
              className="lg:hidden p-2 -ml-1 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 transition cursor-pointer shrink-0"
              aria-label="Open navigation menu"
              id="admin-mobile-menu-toggle"
            >
              <Menu className="h-5 w-5" />
            </button>

            <div className="truncate min-w-0">
              <h2 className="text-base sm:text-lg font-black tracking-tight text-slate-900 uppercase truncate">
                {activeTab === 'dashboard' && 'Operational Dashboard'}
                {activeTab === 'records' && 'Records Central Archive (Read-Only)'}
                {activeTab === 'consumers' && 'Consumers Account Management'}
                {activeTab === 'reports' && 'Customer Service & Consumer Inquiries'}
                {activeTab === 'approvals' && 'Reading Approvals & Auto-Billing Verification Queue'}
                {activeTab === 'bills' && 'Bills & Invoicing Ledger Management'}
                {activeTab === 'payments' && 'Process Payments & Cashier Receipt Counter'}
                {activeTab === 'readings' && 'Meter Readings & Field Telemetry'}
                {activeTab === 'meters' && (
                  metersSubTab === 'installations'
                    ? 'Water Meter Installations & Meter ID Issuance'
                    : 'Water Meters Master Inventory'
                )}
                {activeTab === 'readers' && 'Meter Readers Field Staff Registry'}
                {activeTab === 'barangays' && 'Barangays & Service Area Zones'}
                {activeTab === 'announcements' && (
                  announcementsSubTab === 'customer_service'
                    ? 'Customer Service & Consumer Inquiries'
                    : 'Public Advisories & Bulletin Announcements'
                )}
                {activeTab === 'settings' && (
                  settingsSubTab === 'users'
                    ? 'Settings — Staff Directory & Access Permissions'
                    : settingsSubTab === 'tariff'
                      ? 'Settings — Water Tariff Rates & Price Hike'
                      : 'Settings — Administrator & District Profile'
                )}
              </h2>
              <p className="text-[10px] sm:text-[11px] text-slate-500 truncate">Tagoloan Water District Municipal Digitalization Desk</p>
            </div>
          </div>

          <div className="flex items-center space-x-2 sm:space-x-3 shrink-0 ml-2">
            {/* Admin Notification Bell for Consumer Replies, New Registrations, Notice Inquiries & Installation Requests */}
            {(() => {
              const getConsumerSeenKey = (c: Consumer) =>
                String(c.id || c.linkedUserId || c.email || c.applicationNumber || c.name || '').trim().toLowerCase();

              const markConsumerSeen = (keys: string[]) => {
                if (keys.length === 0) return;
                setSeenNewConsumerKeys(prev => {
                  const next = Array.from(new Set([...prev, ...keys]));
                  try {
                    localStorage.setItem('twd_admin_seen_new_consumers_v1', JSON.stringify(next));
                  } catch {
                    // ignore storage quota errors
                  }
                  return next;
                });
              };

              type CombinedAdminAlert =
                | { kind: 'installation'; timestamp: number; isUnread: boolean; req: WaterMeterInstallationRequest }
                | { kind: 'report'; timestamp: number; isUnread: boolean; rep: ConsumerReport }
                | { kind: 'consumer'; timestamp: number; isUnread: boolean; consumer: Consumer; seenKey: string };

              const installationAlertItems: CombinedAdminAlert[] = installationRequests.map(req => ({
                kind: 'installation',
                timestamp: new Date(req.updatedAt || req.submissionDate || 0).getTime(),
                isUnread: mockDb.isInstallationUnreadForAdmin(req),
                req,
              }));

              const reportAlertItems: CombinedAdminAlert[] = reports.map(rep => ({
                kind: 'report',
                timestamp: new Date(rep.updatedAt || rep.createdAt || 0).getTime(),
                isUnread: mockDb.isReportUnreadForAdmin(rep),
                rep,
              }));

              const consumerAlertItems: CombinedAdminAlert[] = pendingConsumersList.map(c => {
                const seenKey = getConsumerSeenKey(c);
                const ts = c.createdAt || (c.registrationDate ? new Date(c.registrationDate).getTime() : 0);
                return {
                  kind: 'consumer',
                  timestamp: ts,
                  isUnread: Boolean(seenKey) && !seenNewConsumerKeys.includes(seenKey),
                  consumer: c,
                  seenKey,
                };
              });

              const combinedAlerts = [...consumerAlertItems, ...installationAlertItems, ...reportAlertItems].sort(
                (a, b) => b.timestamp - a.timestamp
              );
              const unreadAdminCount = combinedAlerts.filter(item => item.isUnread).length;

              const handleMarkAllAdminNotificationsRead = () => {
                const res = mockDb.markAllAdminNotificationsRead(installationRequests, reports);
                setInstallationRequests(res.installations);
                setReports(res.reports);
                markConsumerSeen(consumerAlertItems.map(item => item.kind === 'consumer' ? item.seenKey : '').filter(Boolean));
              };

              return (
                <div ref={adminBellRef} className="relative">
                  <NotificationBellButton
                    id="admin-notification-bell-btn"
                    unreadCount={unreadAdminCount}
                    isOpen={showAdminBellDropdown}
                    onClick={() => setShowAdminBellDropdown(prev => !prev)}
                    title="Notifications, New Consumers, Installations & Consumer Inquiries"
                    ariaLabel="Admin Notification Bell"
                  />

                  {showAdminBellDropdown && (
                    <NotificationDropdownShell
                      id="admin-notification-dropdown"
                      title="Notifications"
                      unreadCount={unreadAdminCount}
                      isEmpty={combinedAlerts.length === 0}
                      emptyText="No new consumer registrations, installation requests, or inquiries yet."
                      onMarkAllRead={handleMarkAllAdminNotificationsRead}
                      onClose={() => setShowAdminBellDropdown(false)}
                      footer={
                        <div className="flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setShowAdminBellDropdown(false);
                              handleTabChange('consumers');
                              if (pendingConsumersCount > 0) setConsumerStatusFilter('pending_approval');
                            }}
                            className="text-xs font-semibold text-emerald-400 hover:text-emerald-300 hover:underline cursor-pointer whitespace-nowrap"
                          >
                            Consumers ({pendingConsumersCount} new)
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setShowAdminBellDropdown(false);
                              setActiveTab('meters');
                              setMetersSubTab('installations');
                              mainScrollRef.current?.scrollTo({ top: 0, behavior: 'auto' });
                            }}
                            className="text-xs font-semibold text-sky-400 hover:text-sky-300 hover:underline cursor-pointer whitespace-nowrap"
                          >
                            Installations ({installationRequests.length})
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setShowAdminBellDropdown(false);
                              setActiveTab('announcements');
                              setAnnouncementsSubTab('customer_service');
                              mainScrollRef.current?.scrollTo({ top: 0, behavior: 'auto' });
                            }}
                            className="text-xs font-semibold text-blue-400 hover:text-blue-300 hover:underline cursor-pointer whitespace-nowrap"
                          >
                            Inquiries ({reports.length})
                          </button>
                        </div>
                      }
                    >
                      {combinedAlerts.slice(0, 18).map((item) => {
                        if (item.kind === 'consumer') {
                          const { consumer, isUnread, seenKey } = item;
                          const gate = canAdminIssueIdentifiersForConsumer(consumer, installationRequests);
                          const regDateLabel = consumer.registrationDate
                            ? new Date(consumer.registrationDate).toLocaleDateString([], { month: 'short', day: 'numeric' })
                            : consumer.createdAt
                            ? new Date(consumer.createdAt).toLocaleDateString([], { month: 'short', day: 'numeric' })
                            : 'New';
                          const statusSummary = gate.allowed
                            ? 'Ready for Account & Meter Tag Issuance'
                            : gate.requiresWaterMeterIdFirst
                            ? 'Meter Installed · Awaiting Water Meter ID'
                            : consumer.status === 'installation_not_scheduled'
                            ? 'Installation Not Scheduled Yet'
                            : 'Awaiting Meter Installation';

                          return (
                            <NotificationItemCard
                              key={`admin-bell-consumer-${seenKey || consumer.name}`}
                              tone="warning"
                              icon={<UserPlus className="h-4 w-4" />}
                              categoryLabel="New Consumer"
                              secondaryMeta={consumer.barangay ? `Brgy. ${consumer.barangay}` : undefined}
                              timestampLabel={regDateLabel}
                              title={consumer.name}
                              preview={`${statusSummary}${consumer.consumerType ? ` · ${consumer.consumerType}` : ''}`}
                              referenceLabel={consumer.applicationNumber ? `#${consumer.applicationNumber}` : consumer.email}
                              actionLabel={gate.allowed ? 'Issue IDs' : 'Review in Consumers'}
                              isUnread={isUnread}
                              onClick={() => {
                                if (seenKey) markConsumerSeen([seenKey]);
                                setShowAdminBellDropdown(false);
                                setActiveTab('consumers');
                                mainScrollRef.current?.scrollTo({ top: 0, behavior: 'auto' });
                                handleOpenConsumerModal(consumer, gate.allowed ? 'issue_ids' : 'view');
                              }}
                              onMarkRead={() => {
                                if (seenKey) markConsumerSeen([seenKey]);
                              }}
                            />
                          );
                        }

                        if (item.kind === 'installation') {
                          const { req, isUnread } = item;
                          const schedDate = req.confirmedInstallationDate || req.preferredInstallationDate;
                          const openInstallationNotification = () => {
                            setShowAdminBellDropdown(false);
                            setIsTabLoading(false);
                            const nextList = mockDb.markInstallationReadByAdmin(req.id, req);
                            setInstallationRequests(
                              Array.isArray(nextList) && nextList.length > 0
                                ? nextList
                                : mockDb.getInstallationRequests()
                            );
                            setActiveTab('meters');
                            setMetersSubTab('installations');
                            mainScrollRef.current?.scrollTo({ top: 0, behavior: 'auto' });
                            setSelectedInstallationRequestId(`${req.id}::${Date.now()}`);
                          };

                          const needsWaterMeterId = req.status === 'Installed' && !(req.meterSerialNumber && req.meterSerialNumber.trim());
                          const needsConsumerIds = req.status === 'Installed' && Boolean(req.meterSerialNumber && req.meterSerialNumber.trim()) && req.accountValidationStatus !== 'validated';

                          return (
                            <NotificationItemCard
                              key={`admin-bell-inst-${req.id}`}
                              tone={
                                needsWaterMeterId || needsConsumerIds
                                  ? 'success'
                                  : 'cyan'
                              }
                              icon={<Wrench className="h-4 w-4" />}
                              categoryLabel="Meter Installation"
                              secondaryMeta={req.consumerName}
                              timestampLabel={new Date(req.updatedAt || req.submissionDate).toLocaleDateString([], {
                                month: 'short',
                                day: 'numeric',
                              })}
                              title={`${req.status}${
                                needsWaterMeterId
                                  ? ' (Issue Water Meter ID)'
                                  : needsConsumerIds
                                  ? ' (Meter ID Issued · Issue Consumer IDs)'
                                  : ''
                              }`}
                              preview={`Brgy. ${req.barangay} · Preferred/Scheduled: ${formatInstallationDateDisplay(schedDate)}${req.consumerRemarks ? ` — "${req.consumerRemarks}"` : ''}`}
                              referenceLabel={`#${req.applicationNumber} · ${req.contactNumber}`}
                              actionLabel={
                                req.status === 'Pending Review'
                                  ? 'Accept / Update'
                                  : needsWaterMeterId
                                  ? 'Issue Water Meter ID'
                                  : needsConsumerIds
                                  ? 'Issue IDs in Consumers'
                                  : 'Update Status'
                              }
                              isUnread={isUnread}
                              onClick={() => {
                                if (needsConsumerIds) {
                                  setShowAdminBellDropdown(false);
                                  const nextList = mockDb.markInstallationReadByAdmin(req.id, req);
                                  setInstallationRequests(
                                    Array.isArray(nextList) && nextList.length > 0
                                      ? nextList
                                      : mockDb.getInstallationRequests()
                                  );
                                  handleOpenConsumerForInstallationReq(req);
                                } else {
                                  openInstallationNotification();
                                }
                              }}
                              onMarkRead={() => {
                                const nextList = mockDb.markInstallationReadByAdmin(req.id, req);
                                setInstallationRequests(
                                  Array.isArray(nextList) && nextList.length > 0
                                    ? nextList
                                    : mockDb.getInstallationRequests()
                                );
                              }}
                            />
                          );
                        }

                        const { rep, isUnread } = item;
                        const consumerReplies = (rep.replies || []).filter(
                          m => m.senderRole === 'consumer'
                        );
                        const rawPreview =
                          consumerReplies.length > 0
                            ? consumerReplies[consumerReplies.length - 1].message
                            : rep.description;
                        const cleanPreview = normalizeSingleLinePreview(rawPreview);
                        const ref = rep.referencedNotice;
                        const openReportNotification = () => {
                          setShowAdminBellDropdown(false);
                          const nextReports = mockDb.markReportReadByAdmin(rep.id, rep);
                          setReports(
                            Array.isArray(nextReports) && nextReports.length > 0
                              ? nextReports
                              : mockDb.getReports()
                          );
                          setActiveAdminBellReportId(rep.id);
                        };

                        return (
                          <NotificationItemCard
                            key={`admin-bell-${rep.id}`}
                            tone={rep.urgency === 'emergency' ? 'danger' : rep.urgency === 'urgent' ? 'warning' : 'indigo'}
                            icon={<MessageSquare className="h-4 w-4" />}
                            categoryLabel={rep.category || 'Consumer Inquiry'}
                            secondaryMeta={rep.consumerName}
                            timestampLabel={new Date(rep.updatedAt || rep.createdAt).toLocaleDateString([], {
                              month: 'short',
                              day: 'numeric',
                            })}
                            title={
                              ref
                                ? ref.meterStatus
                                  ? `Re: Water Meter (${formatMeterStatusLabel(ref.meterStatus)})${ref.meterNumber ? ` · #${ref.meterNumber}` : ''}`
                                  : `Re: ${ref.subject}`
                                : rep.title
                            }
                            preview={cleanPreview}
                            referenceLabel={`#${rep.accountNumber} · #${rep.ticketNumber}`}
                            actionLabel="Read & Reply"
                            isUnread={isUnread}
                            onClick={openReportNotification}
                            onMarkRead={() => {
                              const nextReports = mockDb.markReportReadByAdmin(rep.id, rep);
                              setReports(
                                Array.isArray(nextReports) && nextReports.length > 0
                                  ? nextReports
                                  : mockDb.getReports()
                              );
                            }}
                          />
                        );
                      })}
                    </NotificationDropdownShell>
                  )}
                </div>
              );
            })()}

            {/* Date & Time Indicator (Self-Contained Memoized Clock) */}
            <AdminLiveClock lastSyncTime={lastSyncTime} />
          </div>
        </header>

        {/* TAB WORKSPACE MODULE CONTENT */}
        <div className="p-4 sm:p-8 flex-grow w-full min-w-0">
          
          {/* Data Loading Indicator when initial data, refresh, or tab switch is executing */}
          {isInitialLoading || isRefreshing || isTabLoading ? (
            <DataLoadingIndicator 
              variant="card"
              message={getTabLoadingMessage(activeTab).title}
              subMessage={getTabLoadingMessage(activeTab).subtitle}
              badgeText="MUNICIPAL LEDGER SYNC"
            />
          ) : (
            <>
              {/* 1. OPERATIONAL DASHBOARD */}
              {activeTab === 'dashboard' && (
            <div className="space-y-8 animate-fade-in" id="dashboard-tab">
              
              {/* Statistical Value Banners - Connected directly to functional modules */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
                
                <button
                  type="button"
                  onClick={() => {
                    handleTabChange('consumers');
                    if (pendingConsumersCount > 0) setConsumerStatusFilter('pending_approval');
                  }}
                  className={`bg-white border hover:shadow-md rounded-2xl p-5 shadow-sm flex items-center justify-between text-left transition-all cursor-pointer group ${
                    pendingConsumersCount > 0 ? 'border-amber-500/40 ring-1 ring-amber-400/20 bg-amber-950/25' : 'border-slate-200 hover:border-blue-400'
                  }`}
                  title="View Consumers Directory"
                >
                  <div className="flex items-center space-x-3 min-w-0">
                    <div className={`h-11 w-11 rounded-xl border flex items-center justify-center font-bold shrink-0 group-hover:scale-105 transition ${
                      pendingConsumersCount > 0
                        ? 'bg-amber-100 text-amber-700 border-amber-200'
                        : 'bg-blue-50 text-blue-600 border-blue-100 group-hover:bg-blue-600 group-hover:text-white'
                    }`}>
                      <Users className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <h4 className="text-[10px] font-bold text-slate-500 uppercase tracking-widest leading-none">Connections</h4>
                      <p className="text-xl font-black text-slate-900 mt-1">{totalConsumersWeight}</p>
                      <p className={`text-[9px] mt-0.5 truncate ${pendingConsumersCount > 0 ? 'text-amber-700 font-bold' : 'text-slate-500'}`}>
                        {pendingConsumersCount > 0 ? `${pendingConsumersCount} New Registered` : `${registeredWebUsers} Registered`}
                      </p>
                    </div>
                  </div>
                  <ChevronRight className="h-3.5 w-3.5 text-slate-300 group-hover:text-blue-600 group-hover:translate-x-0.5 transition shrink-0" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    handleTabChange('announcements');
                    setAnnouncementsSubTab('customer_service');
                  }}
                  className={`bg-white border hover:shadow-md rounded-2xl p-5 shadow-sm flex items-center justify-between text-left transition-all cursor-pointer group ${
                    pendingReportsCount > 0 ? 'border-rose-500/40 ring-1 ring-rose-400/20 bg-rose-950/25' : 'border-slate-200 hover:border-rose-400'
                  }`}
                  title="View Customer Service & Inquiries"
                >
                  <div className="flex items-center space-x-3 min-w-0">
                    <div className={`h-11 w-11 rounded-xl border flex items-center justify-center font-bold shrink-0 group-hover:scale-105 transition ${
                      pendingReportsCount > 0
                        ? 'bg-rose-100 text-rose-700 border-rose-200'
                        : 'bg-rose-50 text-rose-600 border-rose-100 group-hover:bg-rose-600 group-hover:text-white'
                    }`}>
                      <MessageSquare className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <h4 className="text-[10px] font-bold text-slate-500 uppercase tracking-widest leading-none">Customer Service</h4>
                      <p className="text-xl font-black text-rose-600 mt-1">{reports.length}</p>
                      <p className="text-[9px] text-rose-700 font-bold mt-0.5 truncate">
                        {pendingReportsCount > 0 ? `${pendingReportsCount} Require Reply` : 'All Resolved'}
                      </p>
                    </div>
                  </div>
                  <ChevronRight className="h-3.5 w-3.5 text-slate-300 group-hover:text-rose-600 group-hover:translate-x-0.5 transition shrink-0" />
                </button>

                <button
                  type="button"
                  onClick={() => handleTabChange('readings')}
                  className="bg-white border border-slate-200 hover:border-amber-400 hover:shadow-md rounded-2xl p-5 shadow-sm flex items-center justify-between text-left transition-all cursor-pointer group"
                  title="View Completed Meter Readings"
                >
                  <div className="flex items-center space-x-3 min-w-0">
                    <div className="h-11 w-11 rounded-xl bg-amber-50 text-amber-600 border border-amber-100 flex items-center justify-center font-bold shrink-0 group-hover:scale-105 group-hover:bg-amber-600 group-hover:text-white transition">
                      <Droplet className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <h4 className="text-[10px] font-bold text-slate-500 uppercase tracking-widest leading-none">Completed Reads</h4>
                      <p className="text-xl font-black text-slate-900 mt-1">{completedReadingsCount}</p>
                      <p className="text-[9px] text-slate-500 mt-0.5 truncate">{pendingReadingsCount} Submitted</p>
                    </div>
                  </div>
                  <ChevronRight className="h-3.5 w-3.5 text-slate-300 group-hover:text-amber-600 group-hover:translate-x-0.5 transition shrink-0" />
                </button>

                <button
                  type="button"
                  onClick={() => handleTabChange('approvals')}
                  className="bg-white border border-slate-200 hover:border-rose-400 hover:shadow-md rounded-2xl p-5 shadow-sm flex items-center justify-between text-left transition-all cursor-pointer group"
                  title="View Flagged Abnormal Readings"
                >
                  <div className="flex items-center space-x-3 min-w-0">
                    <div className="h-11 w-11 rounded-xl bg-rose-50 text-rose-600 border border-rose-100 flex items-center justify-center font-bold shrink-0 group-hover:scale-105 group-hover:bg-rose-600 group-hover:text-white transition">
                      <AlertTriangle className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <h4 className="text-[10px] font-bold text-slate-500 uppercase tracking-widest leading-none">Flagged Abnormal</h4>
                      <p className="text-xl font-black text-rose-600 mt-1">{flaggedAbnormalCount}</p>
                      <p className="text-[9px] text-slate-500 mt-0.5 truncate">Leak Suspected</p>
                    </div>
                  </div>
                  <ChevronRight className="h-3.5 w-3.5 text-slate-300 group-hover:text-rose-600 group-hover:translate-x-0.5 transition shrink-0" />
                </button>

                <button
                  type="button"
                  onClick={() => handleTabChange('readers')}
                  className="bg-white border border-slate-200 hover:border-teal-400 hover:shadow-md rounded-2xl p-5 shadow-sm flex items-center justify-between text-left transition-all cursor-pointer group"
                  title="Open Meter Readers Module"
                >
                  <div className="flex items-center space-x-3 min-w-0">
                    <div className="h-11 w-11 rounded-xl bg-teal-50 text-teal-600 border border-teal-100 flex items-center justify-center font-bold shrink-0 group-hover:scale-105 group-hover:bg-teal-600 group-hover:text-white transition">
                      <UserCheck className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center space-x-1">
                        <h4 className="text-[10px] font-bold text-slate-500 uppercase tracking-widest leading-none">Reader Staff</h4>
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                      </div>
                      <p className="text-xl font-black text-slate-900 mt-1">{activeTechnicians}</p>
                      <p className="text-[9px] text-slate-500 mt-0.5 truncate">
                        {routesCoveredCount} of {routes.length} Routes
                      </p>
                    </div>
                  </div>
                  <ChevronRight className="h-3.5 w-3.5 text-slate-300 group-hover:text-teal-600 group-hover:translate-x-0.5 transition shrink-0" />
                </button>
              </div>

              {/* Advanced Recharts Visualization Section for Consumption Trends & Payment Distribution */}
              <AdminAnalyticsSection
                readings={readings}
                consumers={consumers}
                barangayList={barangayList}
                auditLogs={auditLogs}
              />
            </div>
          )}

          {/* 2. RECORDS MODULE (Read-only Central Archive) */}
          {activeTab === 'records' && (
            <div className="space-y-6 animate-fade-in" id="records-tab">
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xl">
                <div className="flex items-start sm:items-center space-x-3.5">
                  <div className="p-3 bg-blue-600/20 border border-blue-500/30 rounded-xl text-blue-400 shrink-0">
                    <FolderLock className="h-5 w-5" />
                  </div>
                  <div>
                    <h3 className="text-base sm:text-lg font-black text-white tracking-tight font-sans">
                      Central Records & Official Reports Archive
                    </h3>
                    <p className="text-xs text-slate-400 mt-1 max-w-2xl leading-relaxed">
                      Read-only regulatory archive and PD 198 report generation center. Master database records are immutable here for audit compliance.
                    </p>
                  </div>
                </div>
                <div className="flex items-center space-x-2 shrink-0">
                  <div className="bg-slate-950 border border-slate-800 px-3.5 py-2 rounded-xl text-xs font-mono font-bold text-emerald-400 flex items-center gap-2 shadow-inner">
                    <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0" />
                    <span>Audit Locked</span>
                  </div>
                </div>
              </div>

              {/* Records Sub-Navigation Tabs — Unified with Admin Portal Dark Slate Modules */}
              <div className="flex flex-wrap gap-2 border-b border-slate-800 pb-3">
                <button
                  type="button"
                  onClick={() => setRecordsTab('reports')}
                  className={`px-4 py-2.5 rounded-xl text-xs font-bold uppercase tracking-wider transition flex items-center space-x-2 cursor-pointer ${
                    recordsTab === 'reports'
                      ? 'bg-blue-600 text-white shadow-sm ring-2 ring-blue-500/30'
                      : 'bg-slate-900 text-slate-300 border border-slate-800 hover:bg-slate-800 hover:text-white'
                  }`}
                >
                  <FileSpreadsheet className="h-4 w-4 shrink-0" />
                  <span>Official Reports Center (PDF)</span>
                  <span className={`font-mono font-bold text-[10px] px-1.5 py-0.5 rounded-md ${
                    recordsTab === 'reports' ? 'bg-black/25 text-white' : 'bg-slate-800 text-slate-300'
                  }`}>
                    11 Reports
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setRecordsTab('consumers')}
                  className={`px-4 py-2.5 rounded-xl text-xs font-bold uppercase tracking-wider transition cursor-pointer ${
                    recordsTab === 'consumers'
                      ? 'bg-blue-600 text-white shadow-sm ring-2 ring-blue-500/30'
                      : 'bg-slate-900 text-slate-300 border border-slate-800 hover:bg-slate-800 hover:text-white'
                  }`}
                >
                  Consumers Archive ({consumers.length})
                </button>
                <button
                  type="button"
                  onClick={() => setRecordsTab('meters')}
                  className={`px-4 py-2.5 rounded-xl text-xs font-bold uppercase tracking-wider transition cursor-pointer ${
                    recordsTab === 'meters'
                      ? 'bg-blue-600 text-white shadow-sm ring-2 ring-blue-500/30'
                      : 'bg-slate-900 text-slate-300 border border-slate-800 hover:bg-slate-800 hover:text-white'
                  }`}
                >
                  Water Meters Inventory ({meters.length})
                </button>
                <button
                  type="button"
                  onClick={() => setRecordsTab('readings')}
                  className={`px-4 py-2.5 rounded-xl text-xs font-bold uppercase tracking-wider transition cursor-pointer ${
                    recordsTab === 'readings'
                      ? 'bg-blue-600 text-white shadow-sm ring-2 ring-blue-500/30'
                      : 'bg-slate-900 text-slate-300 border border-slate-800 hover:bg-slate-800 hover:text-white'
                  }`}
                >
                  Readings Trail ({readings.length})
                </button>
                <button
                  type="button"
                  onClick={() => setRecordsTab('bills')}
                  className={`px-4 py-2.5 rounded-xl text-xs font-bold uppercase tracking-wider transition cursor-pointer ${
                    recordsTab === 'bills'
                      ? 'bg-blue-600 text-white shadow-sm ring-2 ring-blue-500/30'
                      : 'bg-slate-900 text-slate-300 border border-slate-800 hover:bg-slate-800 hover:text-white'
                  }`}
                >
                  Bills Ledger ({readings.filter(r => isOfficialBillIssued(r)).length})
                </button>
                <button
                  type="button"
                  onClick={() => setRecordsTab('payments')}
                  className={`px-4 py-2.5 rounded-xl text-xs font-bold uppercase tracking-wider transition cursor-pointer ${
                    recordsTab === 'payments'
                      ? 'bg-blue-600 text-white shadow-sm ring-2 ring-blue-500/30'
                      : 'bg-slate-900 text-slate-300 border border-slate-800 hover:bg-slate-800 hover:text-white'
                  }`}
                >
                  Receipts Log ({readings.filter(r => isOfficialBillIssued(r) && (r.paymentStatus === 'paid' || (r.paymentStatus === 'partial' && Number(r.paidAmount || 0) > 0))).length})
                </button>
                <button
                  type="button"
                  onClick={() => setRecordsTab('audit')}
                  className={`px-4 py-2.5 rounded-xl text-xs font-bold uppercase tracking-wider transition cursor-pointer ${
                    recordsTab === 'audit'
                      ? 'bg-blue-600 text-white shadow-sm ring-2 ring-blue-500/30'
                      : 'bg-slate-900 text-slate-300 border border-slate-800 hover:bg-slate-800 hover:text-white'
                  }`}
                >
                  System Security Audit ({auditLogs.length})
                </button>
              </div>

              {/* Reports Center Module View */}
              {recordsTab === 'reports' && (
                <OfficialReportsGenerator
                  consumers={consumers}
                  readings={readings}
                  meters={meters}
                  barangays={barangayList}
                  meterReaders={readers}
                  currentUser={currentUser}
                />
              )}

              {/* Records Content Table (for other tabs) */}
              {recordsTab !== 'reports' && (
                <RecordsArchiveView
                  recordsTab={recordsTab as any}
                  setRecordsTab={setRecordsTab}
                  consumers={consumers}
                  meters={meters}
                  readings={readings}
                  auditLogs={auditLogs}
                  searchQuery={recordsSearch}
                  setSearchQuery={setRecordsSearch}
                  classificationFilter={recordsClassificationFilter}
                  setClassificationFilter={setRecordsClassificationFilter}
                  calculateCostOf={calculateCostOf}
                  handleVerifyReading={handleVerifyReading}
                  handleDeleteReading={handleDeleteReading}
                  exportToCsv={exportToCsv}
                />
              )}
            </div>
          )}

          {/* 4. APPROVALS MODULE */}
          {activeTab === 'approvals' && (
            <div className="space-y-6 animate-fade-in" id="approvals-tab">
              {/* Dark, Eye-Friendly Header */}
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-6 flex flex-col gap-4 shadow-xl">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <h3 className="text-base sm:text-lg font-black text-white tracking-tight font-sans">Meter Reading Approvals & Automatic Billing</h3>
                    <p className="text-xs text-slate-400 mt-1 max-w-2xl leading-relaxed">
                      Review field meter inspections (Previous Baseline → Present Inspection → Current Usage). Approving a reading automatically triggers official consumer billing, preserves 5-digit odometer continuity (00000–99999), and updates both Consumer Portal and Mobile Field Terminal.
                    </p>
                  </div>
                  <div className="flex items-center space-x-3 shrink-0">
                    <div className="bg-slate-950 border border-slate-800 px-4 py-2.5 rounded-xl text-center shadow-inner">
                      <span className="text-xl sm:text-2xl font-black text-amber-400 block leading-tight font-mono">
                        {readings.filter(r => r.status === 'pending' || r.status === 'flagged_abnormal' || (r.status as string) === 'pending_approval').length}
                      </span>
                      <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider">Pending Approvals</span>
                    </div>
                  </div>
                </div>

                {/* Live System Site & Mobile Field Terminal Connection Bar */}
                <div className="pt-3 border-t border-slate-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md font-bold border ${
                      IS_HOSTED_ON_SYSTEM_SITE || mobileBridgeStatus?.systemSiteConnected
                        ? 'bg-blue-950/70 text-blue-300 border-blue-800/70'
                        : 'bg-slate-800/80 text-slate-300 border-slate-700'
                    }`}>
                      <span className={`h-2 w-2 rounded-full ${IS_HOSTED_ON_SYSTEM_SITE || mobileBridgeStatus?.systemSiteConnected ? 'bg-blue-400' : 'bg-amber-400'}`} />
                      <span className="font-mono text-[11px]">{SYSTEM_SITE_URL.replace(/^https?:\/\//, '')}</span>
                    </span>
                    <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md font-bold border ${
                      mobileBridgeStatus?.connected
                        ? 'bg-emerald-950/70 text-emerald-300 border-emerald-800/70'
                        : 'bg-amber-950/70 text-amber-300 border-amber-800/70'
                    }`}>
                      <span className={`h-2 w-2 rounded-full ${mobileBridgeStatus?.connected ? 'bg-emerald-400' : 'bg-amber-400'}`} />
                      <span className="font-mono text-[11px]">{MOBILE_FIELD_TERMINAL_URL.replace(/^https?:\/\//, '')}</span>
                    </span>
                    {typeof mobileBridgeStatus?.latencyMs === 'number' && (
                      <span className="text-slate-500 font-mono text-[11px]">• {mobileBridgeStatus.latencyMs}ms</span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={handleSyncMobileTerminalNow}
                      disabled={isSyncingMobileBridge}
                      className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-60 text-slate-200 font-bold text-xs border border-slate-700 transition inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 text-sky-400 ${isSyncingMobileBridge ? 'animate-spin' : ''}`} />
                      <span>{isSyncingMobileBridge ? 'Syncing...' : 'Sync Live Nodes'}</span>
                    </button>
                    {!IS_HOSTED_ON_SYSTEM_SITE && (
                      <a
                        href={`${SYSTEM_SITE_URL}/`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs border border-slate-700 transition inline-flex items-center gap-1.5"
                      >
                        <Globe className="h-3.5 w-3.5 text-blue-400" />
                        <span>System Site</span>
                        <ExternalLink className="h-3 w-3 opacity-80" />
                      </a>
                    )}
                    <a
                      href={`${MOBILE_FIELD_TERMINAL_URL}/`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-3 py-1.5 rounded-lg bg-blue-600/20 hover:bg-blue-600/30 text-blue-300 font-bold text-xs border border-blue-500/40 transition inline-flex items-center gap-1.5"
                    >
                      <Smartphone className="h-3.5 w-3.5" />
                      <span>Open Mobile App</span>
                      <ExternalLink className="h-3 w-3 opacity-80" />
                    </a>
                  </div>
                </div>
              </div>

              {/* Sub-tab Navigation */}
              <div className="flex border-b border-slate-800 space-x-6">
                <button
                  onClick={() => setApprovalsSubTab('pending')}
                  className={`pb-3 text-xs font-bold transition border-b-2 flex items-center space-x-2 cursor-pointer ${
                    approvalsSubTab === 'pending'
                      ? 'border-blue-500 text-blue-400'
                      : 'border-transparent text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <span>Pending Verification</span>
                  <span className="bg-amber-950/80 text-amber-300 border border-amber-800/80 text-[11px] font-semibold px-2 py-0.5 rounded-full font-mono">
                    {readings.filter(r => r.status === 'pending' || r.status === 'flagged_abnormal' || (r.status as string) === 'pending_approval').length}
                  </span>
                </button>

                <button
                  onClick={() => setApprovalsSubTab('history')}
                  className={`pb-3 text-xs font-bold transition border-b-2 flex items-center space-x-2 cursor-pointer ${
                    approvalsSubTab === 'history'
                      ? 'border-blue-500 text-blue-400'
                      : 'border-transparent text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <span>Approval History</span>
                  <span className="bg-slate-800 text-slate-300 border border-slate-750 text-[11px] font-semibold px-2 py-0.5 rounded-full font-mono">
                    {readings.filter(r => r.status !== 'pending' && r.status !== 'flagged_abnormal' && (r.status as string) !== 'pending_approval').length}
                  </span>
                </button>
              </div>

              {/* PENDING APPROVALS SUB-TAB */}
              {approvalsSubTab === 'pending' && (
                <>
                  {/* Search, Reader Filter, and Summary bar for pending items */}
                  {(() => {
                    const pendingList = readings.filter(r => r.status === 'pending' || r.status === 'flagged_abnormal' || (r.status as string) === 'pending_approval');
                    const distinctReaders: string[] = Array.from(
                      new Set<string>(
                        pendingList.map(r => (r.meterReaderName && r.meterReaderName.trim()) ? r.meterReaderName.trim() : 'Field Reader')
                      )
                    ).sort();

                    return (
                      <div className="flex flex-col md:flex-row justify-between items-stretch md:items-center gap-3">
                        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 flex-1">
                          <div className="flex-1 sm:max-w-lg">
                            <SmartSearchBar
                              variant="dark"
                              value={pendingApprovalSearch}
                              onChange={setPendingApprovalSearch}
                              placeholder="Smart search consumer name, account #, meter #, reader, period, or route..."
                              id="admin-approvals-pending-smart-search"
                            />
                          </div>

                          {/* Filter by Reader Dropdown */}
                          <div className="relative sm:w-64 shrink-0">
                            <select
                              value={selectedPendingReaderFilter}
                              onChange={(e) => setSelectedPendingReaderFilter(e.target.value)}
                              className="w-full min-h-[42px] bg-slate-900 border border-slate-800 rounded-xl py-2.5 pl-3.5 pr-8 text-xs text-slate-200 focus:outline-none focus:border-blue-500 shadow-inner font-medium cursor-pointer"
                            >
                              <option value="all">All Readers ({pendingList.length} readings)</option>
                              {distinctReaders.map((reader) => {
                                const countForReader = pendingList.filter(
                                  x => ((x.meterReaderName && x.meterReaderName.trim()) ? x.meterReaderName.trim() : 'Field Reader') === reader
                                ).length;
                                return (
                                  <option key={`reader-opt-${reader}`} value={reader}>
                                    {reader} ({countForReader} pending)
                                  </option>
                                );
                              })}
                            </select>
                          </div>
                        </div>

                        {/* Batch Action Controls */}
                        {pendingList.length > 0 && (
                          <div className="flex items-center space-x-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                const allCollapsed = distinctReaders.every(r => collapsedReaderGroups[r]);
                                const next: Record<string, boolean> = {};
                                distinctReaders.forEach(r => {
                                  next[r] = !allCollapsed;
                                });
                                setCollapsedReaderGroups(next);
                              }}
                              className="px-3.5 py-2.5 bg-slate-800 hover:bg-slate-750 text-slate-300 hover:text-white font-bold rounded-xl text-xs transition flex items-center space-x-1.5 cursor-pointer border border-slate-700 shadow-xs"
                            >
                              <span>{distinctReaders.every(r => collapsedReaderGroups[r]) ? 'Expand All Readers' : 'Collapse All'}</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                const filtered = pendingList.filter(r => {
                                  const rName = (r.meterReaderName && r.meterReaderName.trim()) ? r.meterReaderName.trim() : 'Field Reader';
                                  if (selectedPendingReaderFilter !== 'all' && rName !== selectedPendingReaderFilter) return false;
                                  return smartMatch(pendingApprovalSearch, [
                                    r.consumerName,
                                    rName,
                                    r.accountNumber,
                                    r.meterNumber,
                                    r.billingPeriod,
                                    r.route,
                                    r.notes,
                                    formatOdometerReading(r.previousReading),
                                    formatOdometerReading(r.presentReading ?? r.currentReading)
                                  ]);
                                });
                                if (filtered.length > 0) {
                                  setConfirmDialog({
                                    isOpen: true,
                                    title: 'Batch Approve & Issue Bills',
                                    message: `Approve all ${filtered.length} pending readings and automatically issue their official consumer billing statements? Previous baselines will be locked and rolled forward automatically.`,
                                    confirmLabel: `Approve & Issue (${filtered.length})`,
                                    confirmVariant: 'success',
                                    onConfirm: () => handleApproveReadingBatch(filtered, 'All Field Readers')
                                  });
                                }
                              }}
                              className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl text-xs transition shadow-md flex items-center space-x-1.5 cursor-pointer border border-emerald-500/40"
                            >
                              <CheckCheck className="h-4 w-4" />
                              <span>Approve & Issue All ({pendingList.length})</span>
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  {(() => {
                    const pendingList = readings.filter(r => r.status === 'pending' || r.status === 'flagged_abnormal' || (r.status as string) === 'pending_approval');
                    const filteredPending = pendingList.filter(r => {
                      const rName = (r.meterReaderName && r.meterReaderName.trim()) ? r.meterReaderName.trim() : 'Field Reader';
                      if (selectedPendingReaderFilter !== 'all' && rName !== selectedPendingReaderFilter) {
                        return false;
                      }
                      return smartMatch(pendingApprovalSearch, [
                        r.consumerName,
                        rName,
                        r.accountNumber,
                        r.meterNumber,
                        r.billingPeriod,
                        r.route,
                        r.notes,
                        formatOdometerReading(r.previousReading),
                        formatOdometerReading(r.presentReading ?? r.currentReading)
                      ]);
                    });

                    if (filteredPending.length === 0) {
                      return (
                        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-12 text-center space-y-3 shadow-xl">
                          <CheckCircle className="h-12 w-12 text-slate-600 mx-auto" />
                          <h4 className="text-base font-bold text-white">
                            {pendingList.length === 0 ? 'No Pending Readings' : 'No Matching Readings'}
                          </h4>
                          <p className="text-xs text-slate-400 max-w-sm mx-auto leading-relaxed">
                            {pendingList.length === 0
                              ? 'All field readings have been reviewed, approved, and billed.'
                              : 'No pending readings match your filter criteria or search query.'}
                          </p>
                        </div>
                      );
                    }

                    // Group readings by meter reader so readings sent by the same reader are NOT separated
                    const readerGroupsMap = new Map<string, MeterReading[]>();
                    filteredPending.forEach(r => {
                      const rName = (r.meterReaderName && r.meterReaderName.trim()) ? r.meterReaderName.trim() : 'Field Reader';
                      if (!readerGroupsMap.has(rName)) {
                        readerGroupsMap.set(rName, []);
                      }
                      readerGroupsMap.get(rName)!.push(r);
                    });

                    const readerGroups = Array.from(readerGroupsMap.entries()).map(([readerName, groupReadings]) => {
                      const totalConsumption = groupReadings.reduce((sum, r) => sum + (Number(r.consumption) || 0), 0);
                      const totalBill = groupReadings.reduce((sum, r) => sum + calculateCostOf(r, r.classification), 0);
                      const routes = Array.from(new Set(groupReadings.map(r => r.route).filter(Boolean)));
                      const latestDate = groupReadings.map(r => r.readingDate || r.meterReaderDate || '').filter(Boolean).sort().reverse()[0] || 'Today';
                      return {
                        readerName,
                        readings: groupReadings,
                        totalConsumption,
                        totalBill,
                        routes,
                        latestDate,
                      };
                    });

                    return (
                      <div className="space-y-6">
                        {readerGroups.map((group, gIdx) => {
                          const isCollapsed = !!collapsedReaderGroups[group.readerName];

                          return (
                            <div 
                              key={`reader-group-${group.readerName}-${gIdx}`}
                              className="bg-slate-900 border border-slate-800 rounded-2xl shadow-xl overflow-hidden transition-all hover:border-slate-700/80"
                            >
                              {/* READER BATCH HEADER: Groups all readings sent by this same reader together */}
                              <div className="bg-slate-950/80 border-b border-slate-800/80 p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
                                <div className="flex items-start sm:items-center space-x-3.5">
                                  <div className="w-11 h-11 rounded-xl bg-blue-600 text-white flex items-center justify-center font-bold shadow-md shrink-0 border border-blue-500/30">
                                    <UserCheck className="h-5 w-5" />
                                  </div>
                                  <div>
                                    <div className="flex items-center gap-2 flex-wrap">
                                      <h4 className="text-base font-black text-white tracking-tight">
                                        {group.readerName}
                                      </h4>
                                      <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider bg-blue-950/80 text-blue-300 px-2.5 py-0.5 rounded-md border border-blue-800/80">
                                        Field Officer Batch
                                      </span>
                                      {group.readings.some(
                                        (r) =>
                                          r.status === 'flagged_abnormal' ||
                                          Number(r.consumption || 0) >= 20 ||
                                          Boolean(r.meterCondition && r.meterCondition.trim().toUpperCase() !== 'NORMAL')
                                      ) && (
                                        <span className="inline-flex items-center gap-1 text-[10px] font-black uppercase tracking-wider bg-rose-950/90 text-rose-300 px-2.5 py-0.5 rounded-md border border-rose-700/80">
                                          <AlertTriangle className="h-3 w-3 text-rose-400 shrink-0" />
                                          <span>
                                            {
                                              group.readings.filter(
                                                (r) =>
                                                  r.status === 'flagged_abnormal' ||
                                                  Number(r.consumption || 0) >= 20 ||
                                                  Boolean(r.meterCondition && r.meterCondition.trim().toUpperCase() !== 'NORMAL')
                                              ).length
                                            }{' '}
                                            High Usage / Condition Alert
                                          </span>
                                        </span>
                                      )}
                                    </div>
                                    <div className="flex items-center gap-2 text-xs text-slate-400 mt-1 flex-wrap">
                                      <span className="flex items-center gap-1">
                                        <MapPin className="h-3.5 w-3.5 text-slate-500 shrink-0" />
                                        <span>{group.routes.join(', ') || 'Tagoloan Municipal Routes'}</span>
                                      </span>
                                      <span>•</span>
                                      <span>Date: <strong className="text-slate-300 font-semibold">{group.latestDate}</strong></span>
                                    </div>
                                  </div>
                                </div>

                                {/* Aggregate Batch Stats & Batch Approval Actions */}
                                <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
                                  {/* Readings Count */}
                                  <div className="bg-slate-900 border border-slate-800 px-3 py-1.5 rounded-xl text-center shadow-inner">
                                    <span className="text-[10px] uppercase font-bold text-slate-500 block leading-tight">Batch Size</span>
                                    <span className="text-xs font-black text-slate-200 font-mono">{group.readings.length} Readings</span>
                                  </div>

                                  {/* Total Volume */}
                                  <div className="bg-slate-900 border border-slate-800 px-3 py-1.5 rounded-xl text-center shadow-inner">
                                    <span className="text-[10px] uppercase font-bold text-slate-500 block leading-tight">Total Volume</span>
                                    <span className="text-xs font-black text-emerald-400 font-mono">{group.totalConsumption} m³</span>
                                  </div>

                                  {/* Total Billing */}
                                  <div className="bg-slate-950 border border-slate-800 px-3 py-1.5 rounded-xl text-center shadow-inner">
                                    <span className="text-[10px] uppercase font-bold text-slate-500 block leading-tight">Batch Billing</span>
                                    <span className="text-xs font-black text-amber-300 font-mono">₱{group.totalBill.toFixed(2)}</span>
                                  </div>

                                  {/* Approve All For This Reader Button */}
                                  <button
                                    type="button"
                                    onClick={() => handleApproveReadingBatch(group.readings, group.readerName)}
                                    className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl text-xs transition shadow-md flex items-center space-x-1.5 cursor-pointer border border-emerald-500/40"
                                    title={`Approve and issue bills for all ${group.readings.length} readings submitted by ${group.readerName}`}
                                  >
                                    <CheckCircle className="h-4 w-4" />
                                    <span>Approve & Issue ({group.readings.length})</span>
                                  </button>

                                  {/* Toggle Collapse/Expand */}
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setCollapsedReaderGroups(prev => ({
                                        ...prev,
                                        [group.readerName]: !prev[group.readerName]
                                      }));
                                    }}
                                    className="p-2 bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white rounded-xl text-xs font-bold transition border border-slate-700 cursor-pointer"
                                    title={isCollapsed ? 'Expand Readings' : 'Collapse Readings'}
                                  >
                                    {isCollapsed ? <ChevronDown className="h-4 w-4" /> : <ChevronUp className="h-4 w-4" />}
                                  </button>
                                </div>
                              </div>

                              {/* LIST OF READINGS SUBMITTED BY THIS READER */}
                              {!isCollapsed && (
                                <div className="p-4 sm:p-5 space-y-3.5 bg-slate-950/40">
                                  {group.readings.map((reading, pIdx) => {
                                    const totalCalculatedBill = calculateCostOf(reading, reading.classification);
                                    const isFlaggedHigh =
                                      reading.status === 'flagged_abnormal' ||
                                      Number(reading.consumption || 0) >= 20 ||
                                      Boolean(
                                        reading.meterCondition &&
                                          reading.meterCondition.trim().toUpperCase() !== 'NORMAL'
                                      );

                                    return (
                                      <div 
                                        key={`reader-${group.readerName}-read-${reading.id || ''}-${reading.accountNumber || ''}-${pIdx}`} 
                                        onClick={() => setViewingReadingDetailModal(reading)}
                                        title="Click to view complete meter reading & account details"
                                        className={`bg-slate-900/90 border rounded-xl p-4 sm:p-5 shadow-md transition space-y-4 cursor-pointer ${
                                          isFlaggedHigh
                                            ? 'border-rose-700/75 hover:border-rose-500'
                                            : 'border-slate-800 hover:border-blue-500/60'
                                        }`}
                                      >
                                        {/* Header: Account Number, Consumer Info, Route, and Coverage */}
                                        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-3 border-b border-slate-800/80">
                                          <div className="space-y-1.5">
                                            <div className="flex items-center gap-2.5 flex-wrap">
                                              {/* High-visibility Account Number Badge */}
                                              <div className="inline-flex items-center gap-1.5 bg-slate-950 text-white px-2.5 py-1 rounded-md border border-slate-800 shadow-2xs">
                                                <span className="text-[10px] uppercase font-bold text-slate-500 tracking-wider">Account</span>
                                                <span className="font-mono text-sm font-black text-amber-300 tracking-wide">
                                                  {reading.accountNumber ? (reading.accountNumber.startsWith('#') ? reading.accountNumber : `#${reading.accountNumber}`) : 'Pending Account'}
                                                </span>
                                              </div>

                                              {/* Consumer Full Name */}
                                              <h4 className="text-base font-bold text-white">{reading.consumerName}</h4>

                                              {/* Classification Tag */}
                                              {reading.classification?.toLowerCase().includes('comm') ? (
                                                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-black uppercase tracking-wider bg-purple-950/80 text-purple-300 border border-purple-800/80 shadow-2xs">
                                                  <Building className="h-3.5 w-3.5 text-purple-400 shrink-0" />
                                                  <span>COMMERCIAL</span>
                                                </span>
                                              ) : (
                                                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-black uppercase tracking-wider bg-emerald-950/80 text-emerald-300 border border-emerald-800/80 shadow-2xs">
                                                  <Home className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                                                  <span>{reading.classification ? reading.classification.toUpperCase() : 'RESIDENTIAL'}</span>
                                                </span>
                                              )}

                                              {reading.meterCondition && (
                                                <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold border ${
                                                  reading.meterCondition.toUpperCase() === 'NORMAL'
                                                    ? 'bg-slate-950 text-slate-300 border-slate-700'
                                                    : 'bg-amber-950/80 text-amber-300 border-amber-700/80'
                                                }`}>
                                                  <Wrench className="h-3 w-3 shrink-0" />
                                                  <span>Meter: {reading.meterCondition}</span>
                                                </span>
                                              )}

                                              {isFlaggedHigh && (
                                                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-black bg-rose-950/90 text-rose-300 border border-rose-700/80 shadow-2xs">
                                                  <AlertTriangle className="h-3.5 w-3.5 text-rose-400 shrink-0" />
                                                  <span>{reading.anomalyReason || 'High Usage / Condition Alert — Verify'}</span>
                                                </span>
                                              )}
                                            </div>

                                            <div className="flex items-center space-x-3 text-xs text-slate-400 flex-wrap">
                                              <span className="flex items-center gap-1">
                                                <MapPin className="h-3.5 w-3.5 text-slate-500 shrink-0" />
                                                <span>{reading.route || 'Poblacion Zone 3 Route'}</span>
                                              </span>
                                              <span>•</span>
                                              <span>Meter No: <strong className="font-mono text-slate-200 font-semibold">{reading.meterNumber}</strong> {reading.meterBrand ? `(${reading.meterBrand})` : ''}</span>
                                            </div>
                                          </div>

                                          <div className="text-left sm:text-right text-xs text-slate-400 shrink-0">
                                            <span className="block text-[11px] text-slate-500">Coverage Period</span>
                                            <span className="font-semibold text-slate-200">{reading.billingPeriod || 'Current Period'}</span>
                                            <span className="block text-[11px] text-slate-500 mt-0.5">Read Date: {reading.readingDate || reading.meterReaderDate || 'Today'}</span>
                                          </div>
                                        </div>

                                        {/* Reading Metrics: Previous (Baseline), Present (Inspection), Current Consumption, Bill */}
                                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-slate-950 border border-slate-800/90 rounded-xl p-3.5 shadow-inner">
                                          <div>
                                            <span className="text-[11px] font-medium text-slate-400 block">Previous Dial (Baseline)</span>
                                            <div className="mt-0.5 flex items-baseline space-x-1.5">
                                              <span className="text-base font-mono tabular-nums font-bold text-slate-200">{formatOdometerReading(reading.previousReading)}</span>
                                              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Dial</span>
                                            </div>
                                          </div>

                                          <div>
                                            <span className="text-[11px] font-medium text-slate-400 block">Present Dial (Inspection)</span>
                                            <div className="mt-0.5 flex items-baseline space-x-1.5">
                                              <span className="text-base font-mono tabular-nums font-bold text-blue-400">{formatOdometerReading(reading.presentReading ?? reading.currentReading)}</span>
                                              <span className="text-[10px] font-bold uppercase tracking-wider text-blue-500">Dial</span>
                                            </div>
                                          </div>

                                          <div>
                                            <span className="text-[11px] font-medium text-slate-400 block">Current Usage (Consumption)</span>
                                            <div className="mt-0.5 flex items-baseline space-x-1">
                                              <span className="text-base font-mono tabular-nums font-bold text-emerald-400">+{reading.consumption}</span>
                                              <span className="text-xs text-emerald-500">m³</span>
                                            </div>
                                          </div>

                                          <div>
                                            <span className="text-[11px] font-medium text-slate-400 block">Calculated Bill</span>
                                            <div className="mt-0.5 flex items-baseline space-x-1">
                                              <span className="text-base font-mono tabular-nums font-black text-amber-300">₱{totalCalculatedBill.toFixed(2)}</span>
                                            </div>
                                            <span className={`text-[10px] font-bold block mt-0.5 ${
                                              reading.classification?.toLowerCase().includes('comm') ? 'text-purple-400' : 'text-emerald-400'
                                            }`}>
                                              {reading.classification?.toLowerCase().includes('comm') ? 'Commercial Tariff' : 'Residential Tariff'}
                                            </span>
                                          </div>
                                        </div>

                                        {/* Verification Details & Actions */}
                                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                                          <div className="flex items-center space-x-3 text-xs text-slate-400 flex-wrap">
                                            <span>Reader: <strong className="text-slate-200 font-semibold">{reading.meterReaderName || group.readerName}</strong></span>
                                            {reading.notes && (
                                              <>
                                                <span>•</span>
                                                <span className="text-slate-400 max-w-xs truncate">{reading.notes}</span>
                                              </>
                                            )}
                                            <button
                                              type="button"
                                              onClick={(e) => {
                                                e.stopPropagation();
                                                setSelectedPhotoUrl(reading.imageUrl || 'https://images.unsplash.com/photo-1585314062340-f1a5a7c9328d?q=80&w=300&auto=format&fit=crop');
                                                setSelectedPhotoAccount(reading.accountNumber);
                                              }}
                                              className="inline-flex items-center gap-1 text-xs text-sky-400 hover:text-sky-300 font-medium cursor-pointer"
                                            >
                                              <Camera className="h-3.5 w-3.5" />
                                              <span>View Dial Photo</span>
                                            </button>
                                          </div>

                                          <div className="flex items-center space-x-2 shrink-0" onClick={(e) => e.stopPropagation()}>
                                            {reading.status !== 'flagged_abnormal' && (
                                              <button
                                                type="button"
                                                onClick={(e) => {
                                                  e.stopPropagation();
                                                  handleVerifyReading(reading.id, 'flagged_abnormal');
                                                }}
                                                className="px-3 py-2 bg-amber-950/70 hover:bg-amber-900/70 text-amber-300 font-bold rounded-lg text-xs transition border border-amber-800/70 cursor-pointer"
                                                title="Flag reading and notify Mobile Field Officer for re-inspection"
                                              >
                                                Re-inspect
                                              </button>
                                            )}
                                            <button
                                              type="button"
                                              onClick={(e) => {
                                                e.stopPropagation();
                                                openCreateBillModal(reading.accountNumber, reading);
                                              }}
                                              className="px-3 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold rounded-lg text-xs transition border border-slate-700 cursor-pointer"
                                              title="Review or adjust Previous/Present readings before issuing bill"
                                            >
                                              Review Indices
                                            </button>
                                            <button
                                              type="button"
                                              onClick={(e) => {
                                                e.stopPropagation();
                                                handleApproveReadingBatch([reading]);
                                              }}
                                              className="w-full sm:w-auto px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-lg text-xs transition shadow-md flex items-center justify-center space-x-1.5 cursor-pointer border border-emerald-500/30"
                                            >
                                              <CheckCircle className="h-4 w-4" />
                                              <span>Approve & Issue Bill</span>
                                            </button>
                                          </div>
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    );
                  })()}
                </>
              )}

              {/* PERMANENT APPROVAL HISTORY SUB-TAB (Reader Directory -> Assigned Consumers Read) */}
              {approvalsSubTab === 'history' && (
                <div className="space-y-4">
                  {(() => {
                    const allHistoryItems = readings
                      .filter(r => r.status !== 'pending' && r.status !== 'flagged_abnormal')
                      .sort(compareReadingsCanonical);

                    // Build canonical reader profiles keyed cleanly (so 'MARCO POLO' & 'Marco Polo' unify)
                    type ReaderHistoryBucket = {
                      key: string;
                      readerName: string;
                      readerObj?: MeterReader;
                      assignedRoutes: string[];
                      readings: MeterReading[];
                      uniqueConsumersRead: Array<{
                        accountNumber: string;
                        consumerName: string;
                        meterNumber: string;
                        classification?: string;
                        barangay?: string;
                        route?: string;
                        latestReading: MeterReading;
                        readingsCount: number;
                      }>;
                      totalAssignedRouteConsumers: number;
                      totalConsumption: number;
                      totalBill: number;
                      verifiedCount: number;
                      correctedCount: number;
                      rejectedCount: number;
                      latestReadDate: string;
                    };

                    const readerBucketsMap = new Map<string, ReaderHistoryBucket>();

                    const findMatchingOfficer = (rawName?: string, rawId?: string): MeterReader | undefined => {
                      const cleanName = (rawName || '').trim().toLowerCase();
                      const cleanId = (rawId || '').trim().toLowerCase();
                      return readers.find((rd) => {
                        const rdName = (rd.name || '').trim().toLowerCase();
                        const rdUser = (rd.username || '').trim().toLowerCase();
                        const rdId = (rd.id || '').trim().toLowerCase();
                        const rdEmp = (rd.employeeId || '').trim().toLowerCase();
                        return (
                          (cleanId && (rdId === cleanId || rdEmp === cleanId)) ||
                          (cleanName && (rdName === cleanName || rdUser === cleanName))
                        );
                      });
                    };

                    const ensureBucket = (key: string, readerName: string, readerObj?: MeterReader): ReaderHistoryBucket => {
                      const existing = readerBucketsMap.get(key);
                      if (existing) return existing;
                      const assignedRoutes = readerObj ? resolveReaderAssignedRoutes(readerObj) : [];
                      const created: ReaderHistoryBucket = {
                        key,
                        readerName,
                        readerObj,
                        assignedRoutes,
                        readings: [],
                        uniqueConsumersRead: [],
                        totalAssignedRouteConsumers: 0,
                        totalConsumption: 0,
                        totalBill: 0,
                        verifiedCount: 0,
                        correctedCount: 0,
                        rejectedCount: 0,
                        latestReadDate: '',
                      };
                      readerBucketsMap.set(key, created);
                      return created;
                    };

                    // Distribute all approval history readings into their Reader bucket (only readers with readings are included)
                    allHistoryItems.forEach((r) => {
                      const rawReaderName = (r.meterReaderName && r.meterReaderName.trim()) ? r.meterReaderName.trim() : 'Field Reader';
                      const matchedOfficer = findMatchingOfficer(rawReaderName, (r as any).meterReaderId);
                      const key = matchedOfficer
                        ? `officer:${(matchedOfficer.id || matchedOfficer.name || '').trim().toLowerCase()}`
                        : `name:${rawReaderName.toLowerCase()}`;
                      const bucket = ensureBucket(key, matchedOfficer ? matchedOfficer.name : rawReaderName, matchedOfficer);
                      bucket.readings.push(r);
                    });

                    // Finalize stats & assigned consumers been read for each reader
                    const consumerByAccount = new Map<string, Consumer>();
                    consumers.forEach((c) => {
                      const acc = (c.accountNumber || '').replace(/^#/, '').trim().toUpperCase();
                      if (acc) consumerByAccount.set(acc, c);
                    });

                    readerBucketsMap.forEach((bucket) => {
                      const consMap = new Map<string, {
                        accountNumber: string;
                        consumerName: string;
                        meterNumber: string;
                        classification?: string;
                        barangay?: string;
                        route?: string;
                        latestReading: MeterReading;
                        readingsCount: number;
                      }>();

                      bucket.readings.forEach((r) => {
                        const accKey = (r.accountNumber || r.meterNumber || r.consumerName || r.id).replace(/^#/, '').trim().toUpperCase();
                        const linkedCon = consumerByAccount.get(accKey);
                        const isCorrected = Boolean(r.notes && r.notes.includes('CORRECTED'));
                        const isRejected = r.status === ('rejected' as any) || Boolean(r.notes && r.notes.includes('REJECTED'));

                        if (isRejected) bucket.rejectedCount += 1;
                        else if (isCorrected) bucket.correctedCount += 1;
                        else bucket.verifiedCount += 1;

                        bucket.totalConsumption += Number(r.consumption || 0);
                        bucket.totalBill += calculateCostOf(r, r.classification || linkedCon?.consumerType);

                        const readDate = r.readingDate || r.meterReaderDate || '';
                        if (readDate && (!bucket.latestReadDate || readDate > bucket.latestReadDate)) {
                          bucket.latestReadDate = readDate;
                        }

                        const existingCons = consMap.get(accKey);
                        if (!existingCons) {
                          consMap.set(accKey, {
                            accountNumber: r.accountNumber || linkedCon?.accountNumber || 'PENDING',
                            consumerName: r.consumerName || linkedCon?.name || 'Consumer',
                            meterNumber: r.meterNumber || linkedCon?.meterNumber || 'N/A',
                            classification: r.classification || linkedCon?.consumerType,
                            barangay: linkedCon?.barangay,
                            route: r.route || linkedCon?.sitioZone,
                            latestReading: r,
                            readingsCount: 1,
                          });
                        } else {
                          existingCons.readingsCount += 1;
                        }
                      });

                      bucket.uniqueConsumersRead = Array.from(consMap.values());

                      // Count consumers assigned to this reader's routes/barangays
                      if (bucket.assignedRoutes.length > 0) {
                        const matchedRouteConsumers = consumers.filter((c) => {
                          if (!c.accountNumber || c.accountNumber.toUpperCase().startsWith('PENDING')) return false;
                          const cBrgy = (c.barangay || '').toLowerCase();
                          const cAddr = (c.address || '').toLowerCase();
                          const cZone = (c.sitioZone || '').toLowerCase();
                          return bucket.assignedRoutes.some((rtName) => {
                            const rtLow = rtName.toLowerCase();
                            return (
                              (cBrgy && (rtLow.includes(cBrgy) || cBrgy.includes(rtLow))) ||
                              (cZone && rtLow.includes(cZone)) ||
                              (cAddr && rtLow.includes(cAddr))
                            );
                          });
                        });
                        bucket.totalAssignedRouteConsumers = Math.max(matchedRouteConsumers.length, bucket.uniqueConsumersRead.length);
                      } else {
                        bucket.totalAssignedRouteConsumers = bucket.uniqueConsumersRead.length;
                      }
                    });

                    const readerBuckets = Array.from(readerBucketsMap.values())
                      .filter((b) => b.readings.length > 0)
                      .sort((a, b) => {
                        if (b.readings.length !== a.readings.length) return b.readings.length - a.readings.length;
                        return a.readerName.localeCompare(b.readerName);
                      });

                    const selectedReaderBucket = selectedHistoryReaderKey
                      ? readerBuckets.find(b => b.key === selectedHistoryReaderKey) || null
                      : null;

                    // VIEW 1: SELECTED READER -> SHOW ASSIGNED CONSUMERS BEEN READ
                    if (selectedReaderBucket && !historyShowAllFlatTable) {
                      const readerHistoryFiltered = selectedReaderBucket.readings.filter((r) => {
                        const isCorrected = Boolean(r.notes && r.notes.includes('CORRECTED'));
                        const isRejected = r.status === ('rejected' as any) || Boolean(r.notes && r.notes.includes('REJECTED'));
                        if (historyStatusFilter === 'verified' && (isRejected || isCorrected || r.status !== 'verified')) return false;
                        if (historyStatusFilter === 'corrected' && !isCorrected) return false;
                        if (historyStatusFilter === 'rejected' && !isRejected) return false;

                        return smartMatch(approvalHistorySearch, [
                          r.id,
                          r.accountNumber,
                          r.consumerName,
                          r.meterNumber,
                          r.billingPeriod,
                          r.readingDate,
                          r.route,
                          r.meterReaderName,
                          r.status,
                          r.notes,
                          formatOdometerReading(r.previousReading),
                          formatOdometerReading(r.presentReading ?? r.currentReading)
                        ]);
                      });

                      const safeReaderPage = Math.min(approvalHistoryPage, Math.max(1, Math.ceil(readerHistoryFiltered.length / 10)));
                      const paginatedReaderHistory = readerHistoryFiltered.slice((safeReaderPage - 1) * 10, safeReaderPage * 10);

                      const readerInitials = selectedReaderBucket.readerName
                        .split(' ')
                        .map(w => w[0])
                        .join('')
                        .substring(0, 2)
                        .toUpperCase() || 'MR';

                      return (
                        <div className="space-y-4 animate-fade-in">
                          {/* Selected Reader Header Card & Back Navigation */}
                          <div className="bg-slate-900 border border-blue-500/40 rounded-2xl p-5 shadow-xl space-y-4">
                            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                              <div className="flex items-start sm:items-center gap-3.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedHistoryReaderKey(null);
                                    setApprovalHistorySearch('');
                                    setHistoryStatusFilter('all');
                                    setApprovalHistoryPage(1);
                                  }}
                                  className="px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white rounded-xl text-xs font-bold border border-slate-700 transition flex items-center gap-1.5 cursor-pointer shrink-0"
                                  id="history-back-to-readers-btn"
                                >
                                  <ArrowLeft className="h-4 w-4" />
                                  <span>Back to Readers</span>
                                </button>

                                <div className="h-11 w-11 rounded-2xl bg-blue-600 text-white font-black text-sm flex items-center justify-center shrink-0 shadow-md">
                                  {readerInitials}
                                </div>

                                <div className="min-w-0">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <h4 className="text-base sm:text-lg font-black text-white tracking-tight">
                                      {selectedReaderBucket.readerName}
                                    </h4>
                                    {selectedReaderBucket.readerObj?.employeeId && (
                                      <span className="px-2 py-0.5 rounded-md bg-slate-950 border border-slate-700 text-sky-400 font-mono text-[10px] font-bold">
                                        {selectedReaderBucket.readerObj.employeeId}
                                      </span>
                                    )}
                                    <span className="px-2.5 py-0.5 rounded-full bg-emerald-950/80 border border-emerald-700/60 text-emerald-300 text-[10px] font-black uppercase tracking-wider">
                                      Assigned Consumers Read: {selectedReaderBucket.uniqueConsumersRead.length}
                                    </span>
                                  </div>
                                  <div className="flex items-center gap-2 text-xs text-slate-400 mt-1 flex-wrap">
                                    <MapPin className="h-3.5 w-3.5 text-sky-400 shrink-0" />
                                    <span className="text-slate-300 font-medium">
                                      {selectedReaderBucket.assignedRoutes.length > 0
                                        ? selectedReaderBucket.assignedRoutes.join(', ')
                                        : 'All Assigned Field Routes'}
                                    </span>
                                    {selectedReaderBucket.latestReadDate && (
                                      <>
                                        <span>•</span>
                                        <span>Latest Read: <strong className="text-amber-300 font-mono">{selectedReaderBucket.latestReadDate}</strong></span>
                                      </>
                                    )}
                                  </div>
                                </div>
                              </div>

                              <button
                                type="button"
                                onClick={() => {
                                  const headers = ['Tx ID', 'Read Date', 'Billing Period', 'Account Number', 'Consumer Name', 'Meter Tag #', 'Prev Dial', 'Curr Dial', 'Consumption (m3)', 'Status', 'Reader Staff', 'Notes'];
                                  const rows = readerHistoryFiltered.map(r => [
                                    r.id, r.readingDate || r.meterReaderDate || '', r.billingPeriod, r.accountNumber, r.consumerName, r.meterNumber, formatOdometerReading(r.previousReading), formatOdometerReading(r.presentReading ?? r.currentReading), r.consumption, r.status.toUpperCase(), r.meterReaderName || selectedReaderBucket.readerName, r.notes || ''
                                  ]);
                                  const safeFileReader = selectedReaderBucket.readerName.toLowerCase().replace(/[^a-z0-9]+/g, '_');
                                  exportToCsv(`twd_reader_history_${safeFileReader}.csv`, headers, rows);
                                }}
                                className="px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl text-xs flex items-center justify-center space-x-2 transition shadow-sm border border-blue-700 shrink-0 cursor-pointer"
                              >
                                <Download className="h-4 w-4 text-white" />
                                <span>Export Reader History CSV</span>
                              </button>
                            </div>

                            {/* Reader KPI Strip */}
                            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-2 border-t border-slate-800/80">
                              <div className="bg-slate-950 border border-slate-800 rounded-xl p-3">
                                <span className="text-[10px] font-bold uppercase text-slate-400 block">Consumers Read</span>
                                <span className="text-base font-black font-mono text-sky-400 mt-0.5 block">
                                  {selectedReaderBucket.uniqueConsumersRead.length}
                                  {selectedReaderBucket.totalAssignedRouteConsumers > selectedReaderBucket.uniqueConsumersRead.length && (
                                    <span className="text-[11px] font-semibold text-slate-500 ml-1">
                                      / {selectedReaderBucket.totalAssignedRouteConsumers} assigned
                                    </span>
                                  )}
                                </span>
                              </div>
                              <div className="bg-slate-950 border border-slate-800 rounded-xl p-3">
                                <span className="text-[10px] font-bold uppercase text-slate-400 block">Total Readings</span>
                                <span className="text-base font-black font-mono text-white mt-0.5 block">
                                  {selectedReaderBucket.readings.length}
                                </span>
                              </div>
                              <div className="bg-slate-950 border border-slate-800 rounded-xl p-3">
                                <span className="text-[10px] font-bold uppercase text-slate-400 block">Verified / Approved</span>
                                <span className="text-base font-black font-mono text-emerald-400 mt-0.5 block">
                                  {selectedReaderBucket.verifiedCount}
                                  {selectedReaderBucket.correctedCount > 0 && (
                                    <span className="text-[11px] text-amber-300 ml-1.5">({selectedReaderBucket.correctedCount} edited)</span>
                                  )}
                                </span>
                              </div>
                              <div className="bg-slate-950 border border-slate-800 rounded-xl p-3">
                                <span className="text-[10px] font-bold uppercase text-slate-400 block">Volume Read</span>
                                <span className="text-base font-black font-mono text-cyan-400 mt-0.5 block">
                                  {selectedReaderBucket.totalConsumption} m³
                                </span>
                              </div>
                              <div className="bg-slate-950 border border-slate-800 rounded-xl p-3">
                                <span className="text-[10px] font-bold uppercase text-slate-400 block">Total Billed</span>
                                <span className="text-base font-black font-mono text-amber-300 mt-0.5 block">
                                  ₱{selectedReaderBucket.totalBill.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </span>
                              </div>
                            </div>
                          </div>

                          {/* Assigned Consumers Been Read - Quick Filter Chips */}
                          {selectedReaderBucket.uniqueConsumersRead.length > 0 && (
                            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-2.5 shadow-md">
                              <div className="flex items-center justify-between gap-2 flex-wrap">
                                <h5 className="text-xs font-black uppercase tracking-wider text-slate-300 flex items-center gap-2">
                                  <Users className="h-3.5 w-3.5 text-sky-400" />
                                  <span>Assigned Consumers Read by {selectedReaderBucket.readerName} ({selectedReaderBucket.uniqueConsumersRead.length})</span>
                                </h5>
                                {approvalHistorySearch.trim() && (
                                  <button
                                    type="button"
                                    onClick={() => setApprovalHistorySearch('')}
                                    className="text-[11px] font-bold text-blue-400 hover:text-blue-300 cursor-pointer"
                                  >
                                    Show all consumers read
                                  </button>
                                )}
                              </div>
                              <div className="flex flex-wrap gap-2 max-h-36 overflow-y-auto pr-1">
                                {selectedReaderBucket.uniqueConsumersRead.map((uc, ucIdx) => {
                                  const isHighlighted = approvalHistorySearch.trim().toLowerCase() === uc.accountNumber.toLowerCase();
                                  return (
                                    <button
                                      key={`reader-cons-chip-${uc.accountNumber}-${ucIdx}`}
                                      type="button"
                                      onClick={() => {
                                        setApprovalHistorySearch(isHighlighted ? '' : uc.accountNumber);
                                      }}
                                      title={`Filter readings for ${uc.consumerName} (#${uc.accountNumber})`}
                                      className={`px-3 py-1.5 rounded-xl border text-left text-xs transition cursor-pointer flex items-center gap-2 ${
                                        isHighlighted
                                          ? 'bg-blue-600/30 border-blue-400 text-white shadow-sm'
                                          : 'bg-slate-950 border-slate-800 hover:border-blue-500/60 text-slate-200'
                                      }`}
                                    >
                                      <span className="font-mono font-black text-sky-400 text-[11px]">#{uc.accountNumber}</span>
                                      <span className="font-bold truncate max-w-[160px]">{uc.consumerName}</span>
                                      <span className="px-1.5 py-0.5 rounded bg-emerald-950/80 border border-emerald-800/70 text-emerald-300 font-mono text-[10px] font-bold">
                                        {uc.latestReading.consumption} m³
                                      </span>
                                      {uc.readingsCount > 1 && (
                                        <span className="text-[10px] text-slate-400 font-mono">({uc.readingsCount}x)</span>
                                      )}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          )}

                          {/* Search & Status Filter inside Reader History */}
                          <div className="flex flex-col sm:flex-row justify-between items-stretch sm:items-center gap-3">
                            <div className="flex-1 sm:max-w-lg">
                              <SmartSearchBar
                                variant="dark"
                                value={approvalHistorySearch}
                                onChange={setApprovalHistorySearch}
                                resultCount={readerHistoryFiltered.length}
                                totalCount={selectedReaderBucket.readings.length}
                                placeholder={`Search ${selectedReaderBucket.readerName}'s read consumers by account #, name, meter #, dial, or period...`}
                                id="admin-approvals-reader-history-smart-search"
                              />
                            </div>

                            <div className="flex items-center gap-1.5 flex-wrap">
                              {([
                                { id: 'all', label: 'All' },
                                { id: 'verified', label: 'Verified' },
                                { id: 'corrected', label: 'Corrected' },
                                { id: 'rejected', label: 'Rejected' },
                              ] as const).map(st => (
                                <button
                                  key={st.id}
                                  type="button"
                                  onClick={() => setHistoryStatusFilter(st.id)}
                                  className={`px-3 py-2 rounded-xl text-xs font-bold transition cursor-pointer border ${
                                    historyStatusFilter === st.id
                                      ? 'bg-blue-600 text-white border-blue-500'
                                      : 'bg-slate-900 text-slate-300 border-slate-800 hover:bg-slate-800'
                                  }`}
                                >
                                  {st.label}
                                </button>
                              ))}
                            </div>
                          </div>

                          {/* Assigned Consumers Read Table */}
                          <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
                            <div className="overflow-x-auto">
                              <table className="w-full text-xs text-left border-collapse">
                                <thead className="bg-slate-950 text-slate-300 font-bold uppercase text-[10px] tracking-wider border-b border-slate-800">
                                  <tr>
                                    <th className="px-3.5 py-3 whitespace-nowrap">Tx ID</th>
                                    <th className="px-3.5 py-3 whitespace-nowrap">Read Date</th>
                                    <th className="px-3.5 py-3 whitespace-nowrap">Billing Period</th>
                                    <th className="px-3.5 py-3 min-w-[160px]">Assigned Consumer Read</th>
                                    <th className="px-3.5 py-3 whitespace-nowrap">Meter Tag #</th>
                                    <th className="px-3.5 py-3 whitespace-nowrap">Odometer Dial (Prev → Curr)</th>
                                    <th className="px-3.5 py-3 whitespace-nowrap">Usage & Bill</th>
                                    <th className="px-3.5 py-3 whitespace-nowrap">Status</th>
                                    <th className="px-3.5 py-3 min-w-[160px]">Route & Audit Notes</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-800/80 text-slate-200 bg-slate-900">
                                  {readerHistoryFiltered.length === 0 ? (
                                    <tr>
                                      <td colSpan={9} className="px-6 py-12 text-center text-slate-400">
                                        <div className="space-y-1">
                                          <p className="text-xs font-bold text-slate-300">No consumer readings recorded for {selectedReaderBucket.readerName}</p>
                                          <p className="text-[11px] text-slate-500">
                                            {approvalHistorySearch || historyStatusFilter !== 'all'
                                              ? 'Try clearing your search or status filter.'
                                              : 'Once readings submitted by this reader are approved or processed, their assigned consumers will appear here.'}
                                          </p>
                                        </div>
                                      </td>
                                    </tr>
                                  ) : (
                                    paginatedReaderHistory.map((r, hIdx) => {
                                      const totalBill = calculateCostOf(r, r.classification);
                                      const isCorrected = r.notes && r.notes.includes('CORRECTED');
                                      const isRejected = r.status === ('rejected' as any) || (r.notes && r.notes.includes('REJECTED'));
                                      const linkedCon = consumerByAccount.get((r.accountNumber || '').replace(/^#/, '').trim().toUpperCase());

                                      return (
                                        <tr
                                          key={`reader-hist-read-${r.id || `${r.accountNumber}-${hIdx}`}`}
                                          onClick={() => setViewingReadingDetailModal(r)}
                                          title="Click row to view complete meter reading, dial photo & verification details"
                                          className="hover:bg-slate-800/70 transition cursor-pointer"
                                        >
                                          <td className="px-3.5 py-3 font-mono font-bold text-slate-400 text-[11px] whitespace-nowrap">
                                            {r.id}
                                          </td>
                                          <td className="px-3.5 py-3 whitespace-nowrap">
                                            <span className="inline-flex items-center gap-1 font-bold text-amber-300 bg-amber-950/60 border border-amber-800/70 px-2 py-0.5 rounded text-[11px]">
                                              📅 {r.readingDate || r.meterReaderDate || 'Recent'}
                                            </span>
                                          </td>
                                          <td className="px-3.5 py-3 font-bold text-slate-200 whitespace-nowrap">
                                            {r.billingPeriod || 'Current Period'}
                                          </td>
                                          <td className="px-3.5 py-3 space-y-1 min-w-[160px]">
                                            <span className="font-bold text-white block leading-tight">{r.consumerName}</span>
                                            <div className="flex items-center gap-1.5 flex-wrap">
                                              <span className="font-mono text-sky-400 text-xs font-black bg-slate-950 px-1.5 py-0.5 rounded border border-slate-800 inline-block">
                                                {r.accountNumber ? (r.accountNumber.startsWith('#') ? r.accountNumber : `#${r.accountNumber}`) : 'Pending Acct'}
                                              </span>
                                              {r.classification?.toLowerCase().includes('comm') ? (
                                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-black uppercase tracking-wider bg-purple-950/80 text-purple-300 border border-purple-800/80">
                                                  <Building className="h-2.5 w-2.5 text-purple-400 shrink-0" />
                                                  <span>COMMERCIAL</span>
                                                </span>
                                              ) : (
                                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-black uppercase tracking-wider bg-emerald-950/80 text-emerald-300 border border-emerald-800/80">
                                                  <Home className="h-2.5 w-2.5 text-emerald-400 shrink-0" />
                                                  <span>RESIDENTIAL</span>
                                                </span>
                                              )}
                                            </div>
                                          </td>
                                          <td className="px-3.5 py-3 font-mono text-slate-200 font-bold whitespace-nowrap">
                                            {r.meterNumber}
                                          </td>
                                          <td className="px-3.5 py-3 font-mono tabular-nums whitespace-nowrap">
                                            <span className="text-slate-400">{formatOdometerReading(r.previousReading)}</span>
                                            <span className="text-slate-500 mx-1">→</span>
                                            <span className="font-bold text-white">{formatOdometerReading(r.presentReading ?? r.currentReading)}</span>
                                          </td>
                                          <td className="px-3.5 py-3 space-y-0.5 whitespace-nowrap">
                                            <span className="font-mono font-bold text-emerald-400 block">{r.consumption} m³</span>
                                            <span className="font-mono font-black text-white text-xs">₱{totalBill.toFixed(2)}</span>
                                          </td>
                                          <td className="px-3.5 py-3 whitespace-nowrap">
                                            <span className={`px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider ${
                                              isRejected
                                                ? 'bg-rose-950/80 text-rose-300 border border-rose-800/80'
                                                : isCorrected
                                                ? 'bg-amber-950/80 text-amber-300 border border-amber-800/80'
                                                : r.status === 'verified'
                                                ? 'bg-emerald-950/80 text-emerald-300 border border-emerald-800/80'
                                                : 'bg-rose-950/80 text-rose-300 border border-rose-800/80'
                                            }`}>
                                              {isRejected ? 'REJECTED' : isCorrected ? 'CORRECTED' : r.status.toUpperCase()}
                                            </span>
                                          </td>
                                          <td className="px-3.5 py-3 max-w-xs space-y-1 min-w-[160px]">
                                            <p className="text-[11px] text-sky-300 font-semibold truncate">
                                              {r.route || linkedCon?.barangay || 'Assigned Route'}
                                            </p>
                                            {r.notes ? (
                                              <p className="text-[11px] text-slate-300 truncate">{r.notes}</p>
                                            ) : (
                                              <span className="text-[11px] text-slate-500 font-medium">Verified & Auto-Billed</span>
                                            )}
                                          </td>
                                        </tr>
                                      );
                                    })
                                  )}
                                </tbody>
                              </table>
                            </div>
                            <TablePagination
                              currentPage={safeReaderPage}
                              totalItems={readerHistoryFiltered.length}
                              pageSize={10}
                              onPageChange={setApprovalHistoryPage}
                              itemName="consumer readings"
                            />
                          </div>
                        </div>
                      );
                    }

                    // VIEW 2: FLAT FULL AUDIT TABLE (optional toggle)
                    if (historyShowAllFlatTable) {
                      const filteredHistory = allHistoryItems.filter(r =>
                        smartMatch(approvalHistorySearch, [
                          r.id,
                          r.accountNumber,
                          r.consumerName,
                          r.meterNumber,
                          r.billingPeriod,
                          r.readingDate,
                          r.meterReaderName,
                          r.status,
                          r.notes,
                          formatOdometerReading(r.previousReading),
                          formatOdometerReading(r.presentReading ?? r.currentReading)
                        ])
                      );
                      const safeApprovalHistoryPage = Math.min(approvalHistoryPage, Math.max(1, Math.ceil(filteredHistory.length / 10)));
                      const paginatedHistory = filteredHistory.slice((safeApprovalHistoryPage - 1) * 10, safeApprovalHistoryPage * 10);

                      return (
                        <>
                          <div className="flex flex-col sm:flex-row justify-between items-stretch sm:items-center gap-3">
                            <div className="flex items-center gap-2.5 flex-1">
                              <button
                                type="button"
                                onClick={() => {
                                  setHistoryShowAllFlatTable(false);
                                  setSelectedHistoryReaderKey(null);
                                }}
                                className="px-3.5 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white rounded-xl text-xs font-bold border border-slate-700 transition flex items-center gap-1.5 cursor-pointer shrink-0"
                              >
                                <ArrowLeft className="h-4 w-4" />
                                <span>Readers View</span>
                              </button>
                              <div className="flex-1 sm:max-w-lg">
                                <SmartSearchBar
                                  variant="dark"
                                  value={approvalHistorySearch}
                                  onChange={setApprovalHistorySearch}
                                  resultCount={filteredHistory.length}
                                  totalCount={allHistoryItems.length}
                                  placeholder="Smart search history by Tx ID, account #, consumer name, meter #, 5-digit dial, reader, or notes..."
                                  id="admin-approvals-history-smart-search"
                                />
                              </div>
                            </div>

                            <button
                              onClick={() => {
                                const headers = ['Tx ID', 'Billing Period', 'Account Number', 'Consumer Name', 'Meter Tag #', 'Prev Dial (00000-99999)', 'Curr Dial (00000-99999)', 'Consumption (m3)', 'Status', 'Reader Staff', 'Notes'];
                                const rows = filteredHistory.map(r => [
                                  r.id, r.billingPeriod, r.accountNumber, r.consumerName, r.meterNumber, formatOdometerReading(r.previousReading), formatOdometerReading(r.presentReading ?? r.currentReading), r.consumption, r.status.toUpperCase(), r.meterReaderName, r.notes || ''
                                ]);
                                exportToCsv('twd_approval_history_audit_export.csv', headers, rows);
                              }}
                              className="px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl text-xs flex items-center justify-center space-x-2 transition shadow-sm border border-blue-700 shrink-0 cursor-pointer"
                            >
                              <Download className="h-4 w-4 text-white" />
                              <span className="text-white font-bold tracking-wide">Export Approval History CSV</span>
                            </button>
                          </div>

                          <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
                            <div className="overflow-x-auto">
                              <table className="w-full text-xs text-left border-collapse">
                                <thead className="bg-slate-950 text-slate-300 font-bold uppercase text-[10px] tracking-wider border-b border-slate-800">
                                  <tr>
                                    <th className="px-3.5 py-3 whitespace-nowrap">Tx ID</th>
                                    <th className="px-3.5 py-3 whitespace-nowrap">Read Date</th>
                                    <th className="px-3.5 py-3 whitespace-nowrap">Billing Period</th>
                                    <th className="px-3.5 py-3 min-w-[140px]">Account & Consumer</th>
                                    <th className="px-3.5 py-3 whitespace-nowrap">Meter Tag #</th>
                                    <th className="px-3.5 py-3 whitespace-nowrap">Odometer Dial (Prev → Curr)</th>
                                    <th className="px-3.5 py-3 whitespace-nowrap">Usage & Bill</th>
                                    <th className="px-3.5 py-3 whitespace-nowrap">Status</th>
                                    <th className="px-3.5 py-3 min-w-[160px]">Audit Notes & Reader</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-800/80 text-slate-200 bg-slate-900">
                                  {filteredHistory.length === 0 ? (
                                    <tr>
                                      <td colSpan={9} className="px-6 py-12 text-center text-slate-400">
                                        <div className="space-y-1">
                                          <p className="text-xs font-bold text-slate-300">No approval history found</p>
                                          <p className="text-[11px] text-slate-500">No verified or rejected meter reading transactions match your filter.</p>
                                        </div>
                                      </td>
                                    </tr>
                                  ) : (
                                    paginatedHistory.map((r, hIdx) => {
                                      const totalBill = calculateCostOf(r, r.classification);
                                      const isCorrected = r.notes && r.notes.includes('CORRECTED');
                                      const isRejected = r.status === ('rejected' as any) || (r.notes && r.notes.includes('REJECTED'));

                                      return (
                                        <tr
                                          key={`hist-read-${r.id || `${r.accountNumber}-${hIdx}`}`}
                                          onClick={() => setViewingReadingDetailModal(r)}
                                          title="Click row to view complete meter reading & verification details"
                                          className="hover:bg-slate-800/70 transition cursor-pointer"
                                        >
                                          <td className="px-3.5 py-3 font-mono font-bold text-slate-400 text-[11px] whitespace-nowrap">
                                            {r.id}
                                          </td>
                                          <td className="px-3.5 py-3 whitespace-nowrap">
                                            <span className="inline-flex items-center gap-1 font-bold text-amber-300 bg-amber-950/60 border border-amber-800/70 px-2 py-0.5 rounded text-[11px]">
                                              📅 {r.readingDate || r.meterReaderDate || 'Recent'}
                                            </span>
                                          </td>
                                          <td className="px-3.5 py-3 font-bold text-slate-200 whitespace-nowrap">
                                            {r.billingPeriod || 'Current Period'}
                                          </td>
                                          <td className="px-3.5 py-3 space-y-1 min-w-[140px]">
                                            <span className="font-bold text-white block leading-tight">{r.consumerName}</span>
                                            <div className="flex items-center gap-1.5 flex-wrap">
                                              <span className="font-mono text-sky-400 text-xs font-black bg-slate-950 px-1.5 py-0.5 rounded border border-slate-800 inline-block">
                                                {r.accountNumber ? (r.accountNumber.startsWith('#') ? r.accountNumber : `#${r.accountNumber}`) : 'Pending Acct'}
                                              </span>
                                              {r.classification?.toLowerCase().includes('comm') ? (
                                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-black uppercase tracking-wider bg-purple-950/80 text-purple-300 border border-purple-800/80">
                                                  <Building className="h-2.5 w-2.5 text-purple-400 shrink-0" />
                                                  <span>COMMERCIAL</span>
                                                </span>
                                              ) : (
                                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-black uppercase tracking-wider bg-emerald-950/80 text-emerald-300 border border-emerald-800/80">
                                                  <Home className="h-2.5 w-2.5 text-emerald-400 shrink-0" />
                                                  <span>RESIDENTIAL</span>
                                                </span>
                                              )}
                                            </div>
                                          </td>
                                          <td className="px-3.5 py-3 font-mono text-slate-200 font-bold whitespace-nowrap">
                                            {r.meterNumber}
                                          </td>
                                          <td className="px-3.5 py-3 font-mono tabular-nums whitespace-nowrap">
                                            <span className="text-slate-400">{formatOdometerReading(r.previousReading)}</span>
                                            <span className="text-slate-500 mx-1">→</span>
                                            <span className="font-bold text-white">{formatOdometerReading(r.presentReading ?? r.currentReading)}</span>
                                          </td>
                                          <td className="px-3.5 py-3 space-y-0.5 whitespace-nowrap">
                                            <span className="font-mono font-bold text-emerald-400 block">{r.consumption} m³</span>
                                            <span className="font-mono font-black text-white text-xs">₱{totalBill.toFixed(2)}</span>
                                          </td>
                                          <td className="px-3.5 py-3 whitespace-nowrap">
                                            <span className={`px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider ${
                                              isRejected
                                                ? 'bg-rose-950/80 text-rose-300 border border-rose-800/80'
                                                : isCorrected
                                                ? 'bg-amber-950/80 text-amber-300 border border-amber-800/80'
                                                : r.status === 'verified'
                                                ? 'bg-emerald-950/80 text-emerald-300 border border-emerald-800/80'
                                                : 'bg-rose-950/80 text-rose-300 border border-rose-800/80'
                                            }`}>
                                              {isRejected ? 'REJECTED' : isCorrected ? 'CORRECTED' : r.status.toUpperCase()}
                                            </span>
                                          </td>
                                          <td className="px-3.5 py-3 max-w-xs space-y-1 min-w-[180px]">
                                            {r.notes ? (
                                              <div className="bg-slate-950/80 border border-slate-800 rounded-lg p-1.5 text-xs text-slate-200 font-medium">
                                                {r.notes.includes('°') ? (
                                                  <div>
                                                    <span className="font-mono font-black text-rose-400 text-[11px] block">📍 {r.notes.split('•')[0].trim()}</span>
                                                    <span className="text-[11px] text-slate-300 font-bold block">{r.notes.split('•').slice(1).join('•').trim() || r.notes}</span>
                                                  </div>
                                                ) : (
                                                  <p className="text-[11px] text-slate-300 font-semibold">{r.notes}</p>
                                                )}
                                              </div>
                                            ) : (
                                              <span className="text-[11px] text-slate-500 font-medium">Verified & Auto-Billed</span>
                                            )}
                                            <p className="text-[11px] text-slate-400 font-medium">
                                              Reader: <strong className="text-slate-200 font-bold">{r.meterReaderName || 'Field Reader'}</strong>
                                            </p>
                                          </td>
                                        </tr>
                                      );
                                    })
                                  )}
                                </tbody>
                              </table>
                            </div>
                            <TablePagination
                              currentPage={safeApprovalHistoryPage}
                              totalItems={filteredHistory.length}
                              pageSize={10}
                              onPageChange={setApprovalHistoryPage}
                              itemName="approval records"
                            />
                          </div>
                        </>
                      );
                    }

                    // VIEW 3 (DEFAULT): CLICKABLE METER READERS DIRECTORY IN APPROVAL HISTORY
                    const filteredReaders = readerBuckets.filter((b) =>
                      smartMatch(approvalHistorySearch, [
                        b.readerName,
                        b.readerObj?.employeeId,
                        b.readerObj?.username,
                        ...b.assignedRoutes,
                        ...b.uniqueConsumersRead.flatMap(c => [c.accountNumber, c.consumerName, c.meterNumber]),
                      ])
                    );

                    return (
                      <div className="space-y-4">
                        <div className="flex flex-col sm:flex-row justify-between items-stretch sm:items-center gap-3">
                          <div className="flex-1 sm:max-w-lg">
                            <SmartSearchBar
                              variant="dark"
                              value={approvalHistorySearch}
                              onChange={setApprovalHistorySearch}
                              resultCount={filteredReaders.length}
                              totalCount={readerBuckets.length}
                              placeholder="Search readers by name, badge ID, assigned route, or consumer read..."
                              id="admin-approvals-history-smart-search"
                            />
                          </div>

                          <div className="flex items-center gap-2 flex-wrap shrink-0">
                            <button
                              type="button"
                              onClick={() => setHistoryShowAllFlatTable(true)}
                              className="px-3.5 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white font-bold rounded-xl text-xs transition flex items-center space-x-1.5 border border-slate-700 cursor-pointer"
                            >
                              <FileSpreadsheet className="h-4 w-4 text-sky-400" />
                              <span>View All History Table ({allHistoryItems.length})</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                const headers = ['Tx ID', 'Billing Period', 'Account Number', 'Consumer Name', 'Meter Tag #', 'Prev Dial (00000-99999)', 'Curr Dial (00000-99999)', 'Consumption (m3)', 'Status', 'Reader Staff', 'Notes'];
                                const rows = allHistoryItems.map(r => [
                                  r.id, r.billingPeriod, r.accountNumber, r.consumerName, r.meterNumber, formatOdometerReading(r.previousReading), formatOdometerReading(r.presentReading ?? r.currentReading), r.consumption, r.status.toUpperCase(), r.meterReaderName, r.notes || ''
                                ]);
                                exportToCsv('twd_approval_history_audit_export.csv', headers, rows);
                              }}
                              className="px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl text-xs flex items-center justify-center space-x-2 transition shadow-sm border border-blue-700 cursor-pointer"
                            >
                              <Download className="h-4 w-4 text-white" />
                              <span className="text-white font-bold tracking-wide">Export All History CSV</span>
                            </button>
                          </div>
                        </div>

                        {filteredReaders.length === 0 ? (
                          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-12 text-center space-y-3 shadow-xl">
                            <Users className="h-12 w-12 text-slate-600 mx-auto" />
                            <h4 className="text-base font-bold text-white">
                              {readerBuckets.length === 0 ? 'No Readers With Reading History' : 'No Matching Field Readers Found'}
                            </h4>
                            <p className="text-xs text-slate-400 max-w-sm mx-auto">
                              {readerBuckets.length === 0
                                ? 'Only meter readers who have performed readings in approval history are displayed here.'
                                : 'No field meter readers with reading history match your search query.'}
                            </p>
                          </div>
                        ) : (
                          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                            {filteredReaders.map((bucket) => {
                              const initials = bucket.readerName
                                .split(' ')
                                .map(w => w[0])
                                .join('')
                                .substring(0, 2)
                                .toUpperCase() || 'MR';

                              return (
                                <button
                                  key={`hist-reader-card-${bucket.key}`}
                                  type="button"
                                  onClick={() => {
                                    setSelectedHistoryReaderKey(bucket.key);
                                    setApprovalHistorySearch('');
                                    setHistoryStatusFilter('all');
                                    setApprovalHistoryPage(1);
                                  }}
                                  className="group text-left bg-slate-900 hover:bg-slate-900/95 border border-slate-800 hover:border-blue-500/70 rounded-2xl p-5 shadow-lg transition-all cursor-pointer flex flex-col justify-between space-y-4"
                                >
                                  <div className="space-y-3">
                                    {/* Reader Header */}
                                    <div className="flex items-start justify-between gap-3">
                                      <div className="flex items-center gap-3 min-w-0">
                                        <div className="h-11 w-11 rounded-2xl bg-blue-600 group-hover:bg-blue-500 text-white font-black text-sm flex items-center justify-center shrink-0 shadow-md transition">
                                          {initials}
                                        </div>
                                        <div className="min-w-0">
                                          <h4 className="text-sm sm:text-base font-black text-white truncate group-hover:text-sky-300 transition">
                                            {bucket.readerName}
                                          </h4>
                                          <div className="flex items-center gap-1.5 text-[11px] text-slate-400 mt-0.5 flex-wrap">
                                            {bucket.readerObj?.employeeId ? (
                                              <span className="font-mono font-bold text-blue-400">{bucket.readerObj.employeeId}</span>
                                            ) : (
                                              <span className="font-medium text-slate-400">Field Meter Staff</span>
                                            )}
                                            {bucket.latestReadDate && (
                                              <>
                                                <span>•</span>
                                                <span className="font-mono text-amber-300">{bucket.latestReadDate}</span>
                                              </>
                                            )}
                                          </div>
                                        </div>
                                      </div>

                                      <span className="px-2.5 py-1 rounded-lg bg-emerald-950/70 border border-emerald-800/70 text-emerald-300 font-mono font-black text-[10px] shrink-0">
                                        {bucket.uniqueConsumersRead.length} Read
                                      </span>
                                    </div>

                                    {/* Assigned Routes */}
                                    <div className="bg-slate-950/90 border border-slate-800/90 rounded-xl p-3 space-y-1">
                                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
                                        Assigned Route(s)
                                      </span>
                                      <p className="text-xs font-semibold text-slate-200 line-clamp-2 flex items-start gap-1.5">
                                        <MapPin className="h-3.5 w-3.5 text-sky-400 shrink-0 mt-0.5" />
                                        <span>
                                          {bucket.assignedRoutes.length > 0
                                            ? bucket.assignedRoutes.join(', ')
                                            : 'District Assigned Consumers'}
                                        </span>
                                      </p>
                                    </div>

                                    {/* Reader Summary Metrics */}
                                    <div className="grid grid-cols-3 gap-2">
                                      <div className="bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-center">
                                        <span className="text-[10px] font-bold text-slate-500 block">Consumers</span>
                                        <span className="text-xs font-black font-mono text-sky-400 mt-0.5 block">
                                          {bucket.uniqueConsumersRead.length} Read
                                        </span>
                                      </div>
                                      <div className="bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-center">
                                        <span className="text-[10px] font-bold text-slate-500 block">Readings</span>
                                        <span className="text-xs font-black font-mono text-white mt-0.5 block">
                                          {bucket.readings.length} Total
                                        </span>
                                      </div>
                                      <div className="bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-center">
                                        <span className="text-[10px] font-bold text-slate-500 block">Volume</span>
                                        <span className="text-xs font-black font-mono text-emerald-400 mt-0.5 block">
                                          {bucket.totalConsumption} m³
                                        </span>
                                      </div>
                                    </div>

                                    {/* Preview of Assigned Consumers Been Read */}
                                    {bucket.uniqueConsumersRead.length > 0 && (
                                      <div className="flex flex-wrap gap-1.5 pt-1">
                                        {bucket.uniqueConsumersRead.slice(0, 3).map((uc, ucIdx) => (
                                          <span
                                            key={`preview-uc-${bucket.key}-${uc.accountNumber}-${ucIdx}`}
                                            className="px-2 py-0.5 rounded-md bg-slate-950 border border-slate-800 text-[10px] text-slate-300 font-medium truncate max-w-[140px]"
                                          >
                                            #{uc.accountNumber} {uc.consumerName.split(',')[0]}
                                          </span>
                                        ))}
                                        {bucket.uniqueConsumersRead.length > 3 && (
                                          <span className="px-2 py-0.5 rounded-md bg-blue-950/60 border border-blue-800/60 text-[10px] font-bold text-blue-300">
                                            +{bucket.uniqueConsumersRead.length - 3} more
                                          </span>
                                        )}
                                      </div>
                                    )}
                                  </div>

                                  {/* Footer Click Prompt */}
                                  <div className="pt-3 border-t border-slate-800/80 flex items-center justify-between text-xs">
                                    <span className="text-amber-300 font-mono font-bold">
                                      ₱{bucket.totalBill.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                    </span>
                                    <span className="font-bold text-blue-400 group-hover:text-blue-300 inline-flex items-center gap-1">
                                      <span>View Assigned Consumers Read</span>
                                      <ChevronRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                                    </span>
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </div>
              )}
            </div>
          )}

          {/* 3. CONSUMERS MANAGEMENT MODULE */}
          {activeTab === 'consumers' && (
            <div className="space-y-6 animate-fade-in" id="consumers-tab">
              {(() => {
                const totalCount = consumers.length;
                const activeCount = consumers.filter(c => {
                  const st = normalizeConsumerStatus(c.status, Boolean(c.isDisconnected));
                  return st === 'active' && isRealIssuedAccountNumber(c.accountNumber) && !isPendingConsumerStatus(st);
                }).length;
                const disconnectionCount = consumers.filter(c => normalizeConsumerStatus(c.status, Boolean(c.isDisconnected)) === 'Disconnection Notice').length;
                const disconnectedCount = consumers.filter(c => normalizeConsumerStatus(c.status, Boolean(c.isDisconnected)) === 'disconnected').length;
                const pendingCount = consumers.filter(c => !isRealIssuedAccountNumber(c.accountNumber) || isPendingConsumerStatus(c.status)).length;
                const blockedCount = consumers.filter(c => normalizeConsumerStatus(c.status, Boolean(c.isDisconnected)) === 'blocked').length;
                const inactiveCount = consumers.filter(c => {
                  const st = normalizeConsumerStatus(c.status, Boolean(c.isDisconnected));
                  return st === 'inactive' || st === 'archived';
                }).length;
                const hasActiveFilters = Boolean(
                  consumerSearch.trim() ||
                  consumerStatusFilter !== 'all' ||
                  consumerTypeFilter !== 'all' ||
                  consumerBarangayFilter !== 'all' ||
                  consumerSortBy !== 'recent'
                );

                const clearAllConsumerFilters = () => {
                  setConsumerSearch('');
                  setConsumerStatusFilter('all');
                  setConsumerTypeFilter('all');
                  setConsumerBarangayFilter('all');
                  setConsumerSortBy('recent');
                };

                // Real-time System Audit: Detect duplicate Account Numbers, Meter Tags, and Phone Numbers
                const accMap = new Map<string, Consumer[]>();
                const meterMap = new Map<string, Consumer[]>();
                const phoneMap = new Map<string, Consumer[]>();

                consumers.forEach(c => {
                  const acc = (c.accountNumber || '').trim().toUpperCase();
                  if (acc && !acc.startsWith('PENDING') && acc !== 'PENDING ADMIN ISSUANCE') {
                    const list = accMap.get(acc) || [];
                    list.push(c);
                    accMap.set(acc, list);
                  }

                  const meter = (c.meterNumber || '').trim().toUpperCase();
                  if (meter && !meter.startsWith('PENDING') && meter !== 'UNASSIGNED') {
                    const list = meterMap.get(meter) || [];
                    list.push(c);
                    meterMap.set(meter, list);
                  }

                  const phone = normalizePhoneNumber(c.contactNumber);
                  if (phone && phone.length === 11) {
                    const list = phoneMap.get(phone) || [];
                    list.push(c);
                    phoneMap.set(phone, list);
                  }
                });

                const duplicateAccounts = new Set<string>();
                accMap.forEach((list, acc) => {
                  if (list.length > 1) duplicateAccounts.add(acc);
                });

                const duplicateMeters = new Set<string>();
                meterMap.forEach((list, meter) => {
                  if (list.length > 1) duplicateMeters.add(meter);
                });

                const duplicatePhones = new Set<string>();
                phoneMap.forEach((list, phone) => {
                  if (list.length > 1) duplicatePhones.add(phone);
                });

                const hasAnyDuplicate = duplicateAccounts.size > 0 || duplicateMeters.size > 0 || duplicatePhones.size > 0;

                return (
                  <>
                    {/* Header & Quick Status Filter Tabs */}
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                      <div>
                        <h3 className="text-xl font-black uppercase tracking-tight text-slate-900 flex flex-wrap items-center gap-2">
                          <span>Consumer Accounts Database</span>
                          <span className="text-xs font-mono font-bold px-2.5 py-0.5 bg-blue-100 text-blue-800 rounded-full border border-blue-200">
                            {totalCount} Registered
                          </span>
                          {pendingCount > 0 && (
                            <button
                              type="button"
                              onClick={() => setConsumerStatusFilter('pending_approval')}
                              className="text-xs font-mono font-bold px-2.5 py-0.5 bg-amber-100 hover:bg-amber-200 text-amber-900 rounded-full border border-amber-300 transition cursor-pointer"
                              title="Click to filter newly registered consumers pending review or ID issuance"
                            >
                              {pendingCount} New Pending
                            </button>
                          )}
                        </h3>
                        <p className="text-xs text-slate-500 mt-0.5">
                          Manage registered water service connections, issue official account &amp; meter identifiers, and monitor status.
                        </p>
                      </div>

                      {/* Action Buttons: Export CSV */}
                      <div className="flex items-center gap-2.5 self-start md:self-auto shrink-0 flex-wrap">
                        <button
                          onClick={() => {
                            const headers = ['Name', 'Email', 'Phone', 'Barangay', 'Sitio / Zone', 'Classification', 'Status', 'Account Number', 'Meter Tag Number', 'Address', 'Outstanding Balance'];
                            const rows = filteredConsumers.map(c => [
                              c.name,
                              c.email,
                              c.contactNumber,
                              c.barangay || '',
                              c.sitioZone || '',
                              c.consumerType || 'Residential',
                              normalizeConsumerStatus(c.status, Boolean(c.isDisconnected)).toUpperCase(),
                              c.accountNumber,
                              c.meterNumber,
                              c.address,
                              getLiveConsumerBalance(c).toFixed(2)
                            ]);
                            exportToCsv('twd_consumers_master_export.csv', headers, rows);
                          }}
                          className="px-4 py-2.5 bg-slate-900 hover:bg-slate-800 active:scale-95 text-white font-bold rounded-xl text-xs flex items-center space-x-2 transition shadow-sm cursor-pointer shrink-0"
                        >
                          <Download className="h-4 w-4 text-white" />
                          <span>Export Filtered List ({filteredConsumers.length})</span>
                        </button>
                      </div>
                    </div>

                    {/* New Consumer Registrations Alert Banner */}
                    {pendingCount > 0 && (() => {
                      const newestPending = [...consumers]
                        .filter(c => isConsumerRecordPending(c))
                        .sort((a, b) => {
                          const aTime = a.createdAt || (a.registrationDate ? new Date(a.registrationDate).getTime() : 0);
                          const bTime = b.createdAt || (b.registrationDate ? new Date(b.registrationDate).getTime() : 0);
                          return bTime - aTime;
                        })
                        .slice(0, 3);

                      return (
                        <div className="bg-amber-50 border border-amber-300 rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 shadow-xs">
                          <div className="flex items-start gap-3 min-w-0">
                            <div className="p-2 bg-amber-500 text-slate-950 rounded-xl shrink-0">
                              <UserPlus className="h-4 w-4" />
                            </div>
                            <div className="min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <h4 className="text-xs font-black uppercase tracking-wider text-amber-950">
                                  {pendingCount} New Consumer Registration{pendingCount === 1 ? '' : 's'} Pending
                                </h4>
                                <span className="text-[10px] font-bold text-amber-800 bg-amber-200/70 px-2 py-0.5 rounded-full">
                                  Sorted at top of ledger
                                </span>
                              </div>
                              <div className="flex flex-wrap items-center gap-1.5">
                                {newestPending.map((pc, idx) => {
                                  const pcGate = canAdminIssueIdentifiersForConsumer(pc, installationRequests);
                                  return (
                                    <button
                                      key={`new-reg-chip-${pc.id || pc.email || 'pending'}-${idx}`}
                                      type="button"
                                      onClick={() => handleOpenConsumerModal(pc, pcGate.allowed ? 'issue_ids' : 'view')}
                                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white hover:bg-amber-100 border border-amber-300 text-xs font-bold text-slate-900 transition cursor-pointer"
                                      title={`Open ${pc.name} (${pc.barangay})`}
                                    >
                                      <span className="truncate max-w-[160px]">{pc.name}</span>
                                      <span className="text-[10px] font-mono text-amber-700">
                                        {pcGate.allowed ? 'Issue IDs' : pcGate.requiresWaterMeterIdFirst ? 'Meter ID' : 'Install'}
                                      </span>
                                    </button>
                                  );
                                })}
                                {pendingCount > 3 && (
                                  <span className="text-[11px] font-semibold text-amber-800 px-1">
                                    +{pendingCount - 3} more
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => setConsumerStatusFilter(consumerStatusFilter === 'pending_approval' ? 'all' : 'pending_approval')}
                            className="px-3.5 py-2 bg-amber-600 hover:bg-amber-700 text-white font-bold rounded-xl text-xs transition cursor-pointer whitespace-nowrap shrink-0 self-start lg:self-center"
                          >
                            {consumerStatusFilter === 'pending_approval' ? 'Show All Consumers' : `Filter New (${pendingCount})`}
                          </button>
                        </div>
                      );
                    })()}

                    {/* Duplicate Integrity Status Banner */}
                    {hasAnyDuplicate ? (
                      <div className="bg-rose-950/90 border border-rose-500/70 rounded-2xl p-4 sm:p-5 flex flex-col md:flex-row items-start md:items-center justify-between gap-4 text-white shadow-xl">
                        <div className="flex items-start space-x-3.5">
                          <div className="p-2.5 bg-rose-600 text-white rounded-xl shadow-md shrink-0">
                            <AlertTriangle className="h-6 w-6" />
                          </div>
                          <div>
                            <h4 className="text-xs font-black uppercase tracking-wider text-rose-100 flex items-center gap-2">
                              <span>Strict System Policy Alert: Duplicate Identifiers Detected</span>
                              <span className="text-[9px] font-black uppercase px-2 py-0.5 bg-rose-500 text-white rounded-full">
                                Duplicates Forbidden
                              </span>
                            </h4>
                            <p className="text-[11px] text-rose-200 mt-1 max-w-3xl leading-relaxed">
                              Tagoloan Water District system policy strictly prohibits duplicate Account Numbers or Meter Tag Numbers.
                              {duplicateAccounts.size > 0 && ` Conflicting Account Number(s): ${Array.from(duplicateAccounts).join(', ')}.`}
                              {duplicateMeters.size > 0 && ` Conflicting Meter Tag(s): ${Array.from(duplicateMeters).join(', ')}.`}
                              {duplicatePhones.size > 0 && ` Conflicting Phone Number(s): ${Array.from(duplicatePhones).join(', ')}.`}
                              {' '}Please re-issue unique identifiers to maintain data integrity.
                            </p>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="bg-emerald-950/40 border border-emerald-500/40 rounded-2xl p-3.5 flex items-center justify-between gap-3 text-white">
                        <div className="flex items-center space-x-2.5">
                          <div className="p-1.5 bg-emerald-500/20 text-emerald-400 rounded-lg border border-emerald-500/40 shrink-0">
                            <ShieldCheck className="h-4 w-4" />
                          </div>
                          <div className="text-xs text-emerald-200">
                            <strong className="text-white font-bold">Uniqueness Verification:</strong> All Account Numbers and Meter Tag Numbers are 100% unique. Duplicate identifiers are strictly forbidden.
                          </div>
                        </div>
                        <span className="text-[10px] font-mono font-bold px-2 py-0.5 bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 rounded-full shrink-0">
                          Audit Passed
                        </span>
                      </div>
                    )}

                    {/* Background Service: Automated 2-Month Grace Period & Disconnection Scanner Banner */}
                    <GracePeriodScannerCard
                      scannerStatus={scannerStatus}
                      disconnectionCount={disconnectionCount}
                      activeCount={activeCount}
                      isManualScanning={isManualScanning}
                      onRunScanNow={handleTriggerManualGracePeriodScan}
                      onPrintNoticeSummary={() => setIsDisconnectionSummaryOpen(true)}
                    />

                    {/* Quick Status Pill Bar */}
                    <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none">
                      <button
                        onClick={() => setConsumerStatusFilter('all')}
                        className={`px-3.5 py-2 rounded-xl text-xs font-black uppercase tracking-wider transition shrink-0 flex items-center space-x-2 ${
                          consumerStatusFilter === 'all'
                            ? 'bg-blue-600 text-white shadow-md'
                            : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
                        }`}
                      >
                        <span>All Accounts</span>
                        <span className={`text-[10px] px-2 py-0.5 rounded-full font-mono ${
                          consumerStatusFilter === 'all' ? 'bg-blue-800 text-white' : 'bg-slate-100 text-slate-700'
                        }`}>
                          {totalCount}
                        </span>
                      </button>

                      <button
                        onClick={() => setConsumerStatusFilter('active')}
                        className={`px-3.5 py-2 rounded-xl text-xs font-black uppercase tracking-wider transition shrink-0 flex items-center space-x-2 ${
                          consumerStatusFilter === 'active'
                            ? 'bg-emerald-600 text-white shadow-md'
                            : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
                        }`}
                      >
                        <span>Active</span>
                        <span className={`text-[10px] px-2 py-0.5 rounded-full font-mono ${
                          consumerStatusFilter === 'active' ? 'bg-emerald-800 text-white' : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                        }`}>
                          {activeCount}
                        </span>
                      </button>

                      {/* Disconnection Notice Filter Pill */}
                      <button
                        onClick={() => setConsumerStatusFilter('Disconnection Notice')}
                        className={`px-3.5 py-2 rounded-xl text-xs font-black uppercase tracking-wider transition shrink-0 flex items-center space-x-2 ${
                          consumerStatusFilter === 'Disconnection Notice'
                            ? 'bg-rose-700 text-white shadow-md ring-2 ring-rose-400'
                            : 'bg-white text-rose-700 hover:bg-rose-50 border border-rose-300'
                        }`}
                      >
                        <AlertOctagon className="h-3.5 w-3.5 text-rose-600" />
                        <span>Disconnection Notice</span>
                        <span className={`text-[10px] px-2 py-0.5 rounded-full font-mono font-bold ${
                          consumerStatusFilter === 'Disconnection Notice' ? 'bg-rose-900 text-white' : 'bg-rose-100 text-rose-800'
                        }`}>
                          {disconnectionCount}
                        </span>
                      </button>

                      {/* Disconnected Filter Pill */}
                      <button
                        onClick={() => setConsumerStatusFilter('disconnected')}
                        className={`px-3.5 py-2 rounded-xl text-xs font-black uppercase tracking-wider transition shrink-0 flex items-center space-x-2 ${
                          consumerStatusFilter === 'disconnected'
                            ? 'bg-slate-800 text-white shadow-md ring-2 ring-slate-400'
                            : 'bg-white text-slate-700 hover:bg-slate-100 border border-slate-300'
                        }`}
                      >
                        <ShieldAlert className="h-3.5 w-3.5 text-slate-600" />
                        <span>Disconnected (Inactive)</span>
                        <span className={`text-[10px] px-2 py-0.5 rounded-full font-mono font-bold ${
                          consumerStatusFilter === 'disconnected' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-800'
                        }`}>
                          {disconnectedCount}
                        </span>
                      </button>

                      <button
                        onClick={() => setConsumerStatusFilter('pending_approval')}
                        className={`px-3.5 py-2 rounded-xl text-xs font-black uppercase tracking-wider transition shrink-0 flex items-center space-x-2 ${
                          consumerStatusFilter === 'pending_approval'
                            ? 'bg-amber-600 text-white shadow-md ring-2 ring-amber-400'
                            : 'bg-amber-950/20 text-amber-500 hover:bg-amber-950/30 border border-amber-800/50'
                        }`}
                      >
                        <span>⏳ Pending ID Issuance</span>
                        <span className={`text-[10px] px-2 py-0.5 rounded-full font-mono font-black ${
                          consumerStatusFilter === 'pending_approval' ? 'bg-amber-800 text-white' : 'bg-amber-900/40 text-amber-400 border border-amber-700/50'
                        }`}>
                          {pendingCount}
                        </span>
                      </button>

                      <button
                        onClick={() => setConsumerStatusFilter('blocked')}
                        className={`px-3.5 py-2 rounded-xl text-xs font-black uppercase tracking-wider transition shrink-0 flex items-center space-x-2 ${
                          consumerStatusFilter === 'blocked'
                            ? 'bg-rose-600 text-white shadow-md'
                            : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
                        }`}
                      >
                        <span>Blocked</span>
                        <span className={`text-[10px] px-2 py-0.5 rounded-full font-mono ${
                          consumerStatusFilter === 'blocked' ? 'bg-rose-800 text-white' : 'bg-rose-50 text-rose-700 border border-rose-200'
                        }`}>
                          {blockedCount}
                        </span>
                      </button>

                      <button
                        onClick={() => setConsumerStatusFilter('inactive_archived')}
                        className={`px-3.5 py-2 rounded-xl text-xs font-black uppercase tracking-wider transition shrink-0 flex items-center space-x-2 ${
                          consumerStatusFilter === 'inactive_archived' || consumerStatusFilter === 'inactive' || consumerStatusFilter === 'archived'
                            ? 'bg-slate-700 text-white shadow-md'
                            : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
                        }`}
                      >
                        <span>Inactive / Archived</span>
                        <span className={`text-[10px] px-2 py-0.5 rounded-full font-mono ${
                          consumerStatusFilter === 'inactive_archived' || consumerStatusFilter === 'inactive' || consumerStatusFilter === 'archived' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700'
                        }`}>
                          {inactiveCount}
                        </span>
                      </button>
                    </div>

                    {/* Master Search & Filter Controls Panel */}
                    <div className="bg-white border border-slate-200 rounded-3xl p-4 sm:p-5 shadow-xs space-y-4">
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3">
                        
                        {/* 1. Primary Smart Search Input */}
                        <div className="lg:col-span-4">
                          <SmartSearchBar
                            variant="light"
                            value={consumerSearch}
                            onChange={setConsumerSearch}
                            resultCount={filteredConsumers.length}
                            totalCount={consumers.length}
                            placeholder="Smart search name, account #, meter #, phone, email, barangay..."
                            id="admin-consumers-smart-search"
                          />
                        </div>

                        {/* 2. Status Filter Dropdown */}
                        <div className="lg:col-span-2">
                          <div className="relative">
                            <select
                              value={consumerStatusFilter}
                              onChange={(e: any) => setConsumerStatusFilter(e.target.value)}
                              className="w-full bg-slate-50 hover:bg-slate-100/60 focus:bg-white border border-slate-200 focus:border-blue-500 rounded-2xl py-2.5 px-3 text-xs font-bold text-slate-700 focus:outline-none transition cursor-pointer appearance-none shadow-2xs"
                            >
                              <option value="all">All Statuses</option>
                              <option value="active">Active</option>
                              <option value="Disconnection Notice">⚠️ Disconnection Notice</option>
                              <option value="disconnected">🔌 Disconnected</option>
                              <option value="pending_approval">Pending ID Issuance</option>
                              <option value="inactive_archived">Inactive / Archived</option>
                              <option value="inactive">Inactive Only</option>
                              <option value="blocked">Blocked</option>
                              <option value="archived">Archived Only</option>
                            </select>
                            <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center px-2.5 text-slate-500">
                              <Filter className="h-3.5 w-3.5" />
                            </div>
                          </div>
                        </div>

                        {/* 3. Classification Filter (Residential / Commercial) */}
                        <div className="lg:col-span-2">
                          <div className="relative">
                            <select
                              value={consumerTypeFilter}
                              onChange={(e: any) => setConsumerTypeFilter(e.target.value)}
                              className="w-full bg-slate-50 hover:bg-slate-100/60 focus:bg-white border border-slate-200 focus:border-blue-500 rounded-2xl py-2.5 px-3 text-xs font-bold text-slate-700 focus:outline-none transition cursor-pointer appearance-none shadow-2xs"
                            >
                              <option value="all">All Classifications</option>
                              <option value="Residential">Residential</option>
                              <option value="Commercial">Commercial</option>
                            </select>
                            <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center px-2.5 text-slate-500">
                              <Building className="h-3.5 w-3.5" />
                            </div>
                          </div>
                        </div>

                        {/* 4. Barangay Filter */}
                        <div className="lg:col-span-2">
                          <div className="relative">
                            <select
                              value={consumerBarangayFilter}
                              onChange={(e) => setConsumerBarangayFilter(e.target.value)}
                              className="w-full bg-slate-50 hover:bg-slate-100/60 focus:bg-white border border-slate-200 focus:border-blue-500 rounded-2xl py-2.5 px-3 text-xs font-bold text-slate-700 focus:outline-none transition cursor-pointer appearance-none shadow-2xs"
                            >
                              <option value="all">All Barangays</option>
                              {barangayList.map((b) => (
                                <option key={b.id || b.code} value={b.name}>
                                  {b.name}
                                </option>
                              ))}
                            </select>
                            <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center px-2.5 text-slate-500">
                              <MapPin className="h-3.5 w-3.5" />
                            </div>
                          </div>
                        </div>

                        {/* 5. Sort Dropdown */}
                        <div className="lg:col-span-2">
                          <div className="relative">
                            <select
                              value={consumerSortBy}
                              onChange={(e: any) => setConsumerSortBy(e.target.value)}
                              className="w-full bg-slate-50 hover:bg-slate-100/60 focus:bg-white border border-slate-200 focus:border-blue-500 rounded-2xl py-2.5 px-3 text-xs font-bold text-slate-700 focus:outline-none transition cursor-pointer appearance-none shadow-2xs"
                            >
                              <option value="recent">Sort: Priority / Recent</option>
                              <option value="name_asc">Name: A to Z</option>
                              <option value="name_desc">Name: Z to A</option>
                              <option value="account_asc">Account # Sequential</option>
                              <option value="balance_desc">Highest Outstanding Balance</option>
                            </select>
                            <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center px-2.5 text-slate-500">
                              <ArrowUpDown className="h-3.5 w-3.5" />
                            </div>
                          </div>
                        </div>

                      </div>

                      {/* Active Filter Chips & Feedback Counter */}
                      <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-xs border-t border-slate-100">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-slate-500 font-medium">
                            Showing <strong className="text-slate-900 font-black">{filteredConsumers.length}</strong> of <strong className="text-slate-900 font-black">{totalCount}</strong> accounts
                          </span>

                          {/* Active Chips */}
                          {consumerSearch && (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-blue-50 text-blue-800 border border-blue-200 text-[11px] font-bold">
                              <span>Query: "{consumerSearch}"</span>
                              <button onClick={() => setConsumerSearch('')} className="hover:text-blue-950">
                                <X className="h-3 w-3" />
                              </button>
                            </span>
                          )}

                          {consumerStatusFilter !== 'all' && (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 text-[11px] font-bold">
                              <span>Status: {consumerStatusFilter.replace('_', ' ').toUpperCase()}</span>
                              <button onClick={() => setConsumerStatusFilter('all')} className="hover:text-emerald-950">
                                <X className="h-3 w-3" />
                              </button>
                            </span>
                          )}

                          {consumerTypeFilter !== 'all' && (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-purple-50 text-purple-800 border border-purple-200 text-[11px] font-bold">
                              <span>Type: {consumerTypeFilter}</span>
                              <button onClick={() => setConsumerTypeFilter('all')} className="hover:text-purple-950">
                                <X className="h-3 w-3" />
                              </button>
                            </span>
                          )}

                          {consumerBarangayFilter !== 'all' && (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-teal-50 text-teal-800 border border-teal-200 text-[11px] font-bold">
                              <span>Barangay: {consumerBarangayFilter}</span>
                              <button onClick={() => setConsumerBarangayFilter('all')} className="hover:text-teal-950">
                                <X className="h-3 w-3" />
                              </button>
                            </span>
                          )}
                        </div>

                        {hasActiveFilters && (
                          <button
                            onClick={clearAllConsumerFilters}
                            className="inline-flex items-center gap-1 text-slate-500 hover:text-rose-600 font-bold transition text-xs cursor-pointer ml-auto"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            <span>Reset All Filters</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Citizen Self-Service Registration Architecture Notice */}
                    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-5 flex flex-col md:flex-row items-start md:items-center justify-between gap-4 text-white shadow-sm">
                      <div className="flex items-start space-x-3.5">
                        <div className="p-2.5 bg-blue-600/30 text-blue-400 rounded-xl border border-blue-500/30 shrink-0">
                          <UserCheck className="h-5 w-5" />
                        </div>
                        <div>
                          <h4 className="text-xs font-black uppercase tracking-wider text-white flex items-center gap-2">
                            <span>Consumer Self-Registration Architecture</span>
                            <span className="text-[9px] font-black uppercase px-2 py-0.5 bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 rounded">
                              Auto-Sync Active
                            </span>
                          </h4>
                          <p className="text-[11px] text-slate-300 mt-1 max-w-2xl leading-relaxed">
                            Water consumers register directly via the Consumer Portal registration form. Barangay selection and Sitio/Zone are mandatory. Upon submission, accounts and their assigned Barangay IDs are automatically synchronized into this master administrative ledger.
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center space-x-2 shrink-0">
                        <span className="inline-flex items-center px-3 py-1.5 bg-slate-800 text-slate-200 font-mono text-[11px] font-bold rounded-xl border border-slate-700">
                          <CheckCircle className="h-4 w-4 text-emerald-400 mr-2" />
                          <span>{filteredConsumers.length} Matching Accounts</span>
                        </span>
                      </div>
                    </div>

                    {/* Consumers Grid/Table or Empty State - Eye-Friendly Dark Navy Slate Theme */}
                    {filteredConsumers.length === 0 ? (
                      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-12 text-center space-y-4 shadow-xl">
                        <div className="h-16 w-16 bg-slate-800 text-slate-400 rounded-2xl flex items-center justify-center mx-auto border border-slate-700">
                          <Search className="h-8 w-8 text-slate-400" />
                        </div>
                        <div className="space-y-1 max-w-md mx-auto">
                          <h4 className="text-base font-extrabold text-white">No Consumers Found</h4>
                          <p className="text-xs text-slate-400">
                            {hasActiveFilters 
                              ? `No consumer records match your current search "${consumerSearch || 'all'}" with the selected filters.`
                              : "No registered water consumers found in the master database."}
                          </p>
                        </div>
                        {hasActiveFilters && (
                          <button
                            onClick={clearAllConsumerFilters}
                            className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white font-bold rounded-xl text-xs transition inline-flex items-center space-x-1.5 cursor-pointer shadow-sm"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            <span>Clear All Filters</span>
                          </button>
                        )}
                      </div>
                    ) : (
                      <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-xl text-slate-100">
                        {/* Table Header Bar */}
                        <div className="px-5 py-3.5 bg-slate-950 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
                          <div className="flex items-center space-x-2.5">
                            <div className="w-2.5 h-2.5 rounded-full bg-emerald-400 shadow-xs"></div>
                            <span className="font-extrabold text-white uppercase tracking-wider text-[11px]">
                              Consumers Master Ledger
                            </span>
                            <span className="text-slate-400 text-[10px] hidden sm:inline">
                              • High-Contrast Eye-Friendly Mode
                            </span>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="text-[11px] font-mono font-bold text-slate-300 bg-slate-900 px-2.5 py-1 rounded-lg border border-slate-800">
                              Showing {filteredConsumers.length} of {consumers.length}
                            </span>
                            {pendingCount > 0 && (
                              <span className="text-[11px] font-bold text-amber-300 bg-amber-950/70 border border-amber-800/80 px-2.5 py-1 rounded-lg flex items-center gap-1.5 shadow-2xs">
                                <span className="w-1.5 h-1.5 rounded-full bg-amber-400"></span>
                                <span>{pendingCount} Pending ID Issuance</span>
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="w-full overflow-x-auto">
                          <table className="w-full text-xs text-left min-w-[1100px]">
                            <thead className="bg-slate-950 text-slate-300 font-bold uppercase text-[10px] tracking-wider border-b border-slate-800">
                              <tr>
                                <th className="px-4 py-3.5 whitespace-nowrap min-w-[190px]">Consumer Details</th>
                                <th className="px-3 py-3.5 whitespace-nowrap min-w-[170px]">Official Account #</th>
                                <th className="px-3 py-3.5 whitespace-nowrap min-w-[160px]">Meter Tag Number</th>
                                <th className="px-3 py-3.5 text-center whitespace-nowrap min-w-[120px]">Classification</th>
                                <th className="px-3 py-3.5 whitespace-nowrap min-w-[120px]">Phone (11 Digits)</th>
                                <th className="px-3 py-3.5 whitespace-nowrap min-w-[140px]">Barangay & Sitio</th>
                                <th className="px-3 py-3.5 text-center whitespace-nowrap min-w-[100px]">Status</th>
                                <th className="px-4 py-3.5 text-right whitespace-nowrap min-w-[140px]">Actions</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-800/80 text-slate-200">
                              {(() => {
                                const safeConsumerPage = Math.min(consumerPage, Math.max(1, Math.ceil(filteredConsumers.length / 10)));
                                const paginatedConsumers = filteredConsumers.slice((safeConsumerPage - 1) * 10, safeConsumerPage * 10);
                                return paginatedConsumers.map((c, cIdx) => {
                                const addrParts = c.address.split(',').map(p => p.trim());
                                const barangayDisplay = c.barangay || (addrParts.length >= 2 ? addrParts[1] : c.address);
                                const isPending = isConsumerRecordPending(c);
                                const rowGate = isPending ? canAdminIssueIdentifiersForConsumer(c, installationRequests) : null;

                                const isDupAccount = Boolean(c.accountNumber && !c.accountNumber.toUpperCase().startsWith('PENDING') && duplicateAccounts.has(c.accountNumber.trim().toUpperCase()));
                                const isDupMeter = Boolean(c.meterNumber && !c.meterNumber.toUpperCase().startsWith('PENDING') && c.meterNumber !== 'UNASSIGNED' && duplicateMeters.has(c.meterNumber.trim().toUpperCase()));
                                const isDupPhone = Boolean(c.contactNumber && duplicatePhones.has(normalizePhoneNumber(c.contactNumber)));

                                return (
                                  <tr 
                                    key={`cons-row-${c.id || c.accountNumber || c.email || c.applicationNumber || c.linkedUserId || 'cons'}-${cIdx}`} 
                                    onClick={() => handleOpenConsumerModal(c, 'view')}
                                    title="Click row to view complete consumer account details"
                                    className={`transition-colors cursor-pointer ${
                                      isDupAccount || isDupMeter || isDupPhone
                                        ? 'bg-rose-950/40 hover:bg-rose-900/50'
                                        : isPending 
                                          ? 'bg-amber-950/25 hover:bg-amber-950/45' 
                                          : 'bg-slate-900/90 hover:bg-slate-800/80'
                                    }`}
                                  >
                                    {/* 1. Consumer Details */}
                                    <td className="px-4 py-3.5 space-y-1">
                                      <div className="flex items-center space-x-1.5">
                                        <span className="font-bold text-[13px] text-white truncate max-w-[180px]" title={c.name}>{c.name}</span>
                                        {isPending && (
                                          <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/40 font-black text-[9px] uppercase tracking-wider shrink-0 shadow-2xs">
                                            NEW
                                          </span>
                                        )}
                                      </div>
                                      <div className="font-mono text-[10px] text-slate-400 truncate max-w-[180px]" title={c.email}>
                                        {c.email}
                                      </div>
                                      {c.applicationNumber && (
                                        <div className="font-mono tabular-nums text-[10px] text-sky-400 truncate max-w-[180px]">
                                          App: {c.applicationNumber}
                                        </div>
                                      )}
                                    </td>

                                    {/* 2. Official Account # (Strictly Unique) */}
                                    <td className="px-3 py-3.5 whitespace-nowrap">
                                      {!isPending ? (
                                        <div className="space-y-1">
                                          <span 
                                            onClick={(e) => e.stopPropagation()}
                                            className="font-mono font-bold text-xs text-white bg-slate-950 hover:bg-slate-800 px-2.5 py-1 rounded-lg border border-slate-700 inline-flex items-center gap-1.5 shadow-xs select-all transition-colors cursor-copy" 
                                            title={`Official Account #: ${c.accountNumber}`}
                                          >
                                            <span className="text-sky-400 font-black text-[11px]">#</span>
                                            <span className="tracking-wide font-black text-white">{c.accountNumber}</span>
                                          </span>
                                          {isDupAccount && (
                                            <div className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-rose-600 text-white text-[9px] font-black tracking-wider shadow-xs w-fit">
                                              <AlertTriangle className="h-2.5 w-2.5 shrink-0" />
                                              <span>DUPLICATE ACC #</span>
                                            </div>
                                          )}
                                        </div>
                                      ) : rowGate && !rowGate.allowed ? (
                                        <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-950 border border-amber-500/40 text-amber-300 shadow-xs">
                                          <Lock className="w-3 h-3 text-amber-400 shrink-0" />
                                          <span className="font-bold text-amber-200 text-[11px] tracking-wide">
                                            {rowGate.requiresWaterMeterIdFirst
                                              ? 'Awaiting Water Meter ID'
                                              : c.status === 'installation_not_scheduled'
                                              ? 'Not Scheduled Yet'
                                              : 'Awaiting Meter Install'}
                                          </span>
                                        </div>
                                      ) : (
                                        <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-500/15 border border-amber-500/40 text-amber-300 shadow-xs">
                                          <span className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0" />
                                          <span className="font-bold text-amber-200 text-[11px] tracking-wide">Pending ID Issuance</span>
                                        </div>
                                      )}
                                    </td>

                                    {/* 3. Meter Tag Number (Strictly Unique) */}
                                    <td className="px-3 py-3.5 whitespace-nowrap">
                                      <div className="space-y-1.5">
                                        <div className="flex items-center gap-1.5 text-[11px] font-mono font-bold">
                                          <Gauge className="h-3.5 w-3.5 text-blue-400 shrink-0" />
                                          <span className="text-slate-400 font-medium text-[10px]">Meter:</span>
                                          {c.meterNumber && c.meterNumber !== 'Pending' && c.meterNumber !== 'UNASSIGNED' ? (
                                            <span className="font-black text-slate-100">{c.meterNumber}</span>
                                          ) : (
                                            <span className="font-bold text-amber-300/90 bg-amber-950/40 px-1.5 py-0.5 rounded border border-amber-800/60 text-[10px]">
                                              Pending Tag
                                            </span>
                                          )}
                                        </div>
                                        {isDupMeter && (
                                          <div className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-rose-600 text-white text-[8px] font-black w-fit">
                                            <AlertTriangle className="h-2.5 w-2.5 shrink-0" />
                                            <span>DUPLICATE METER TAG</span>
                                          </div>
                                        )}
                                      </div>
                                    </td>

                                    {/* 4. Classification */}
                                    <td className="px-3 py-3.5 text-center whitespace-nowrap">
                                      <div className="inline-flex flex-col items-center justify-center">
                                        <span className={`inline-flex items-center justify-center gap-1.5 text-[10px] font-black uppercase px-2.5 py-1 rounded-md border shadow-2xs min-w-[104px] ${
                                          c.consumerType === 'Commercial'
                                            ? 'bg-purple-950/60 text-purple-200 border-purple-700/70'
                                            : 'bg-emerald-950/60 text-emerald-200 border-emerald-700/70'
                                        }`}>
                                          {c.consumerType === 'Commercial' ? (
                                            <Building className="h-3 w-3 text-purple-400 shrink-0" />
                                          ) : (
                                            <Home className="h-3 w-3 text-emerald-400 shrink-0" />
                                          )}
                                          <span>{c.consumerType || 'Residential'}</span>
                                        </span>
                                        {c.consumerType === 'Commercial' && c.businessName && (
                                          <span className="text-[10px] text-slate-400 font-medium truncate max-w-[120px] mt-0.5" title={c.businessName}>
                                            {c.businessName}
                                          </span>
                                        )}
                                      </div>
                                    </td>

                                    {/* 5. Phone (11 Digits) */}
                                    <td className="px-3 py-3.5 whitespace-nowrap">
                                      <div className="font-mono text-[11px] text-slate-200 font-bold flex items-center gap-1">
                                        <Phone className="h-3 w-3 text-slate-400 shrink-0" />
                                        <span>{c.contactNumber}</span>
                                      </div>
                                      {isDupPhone && (
                                        <div className="mt-0.5 flex items-center gap-1 px-1.5 py-0.5 rounded bg-rose-600 text-white text-[8px] font-black w-fit">
                                          <AlertTriangle className="h-2.5 w-2.5 shrink-0" />
                                          <span>DUPLICATE PHONE</span>
                                        </div>
                                      )}
                                    </td>

                                    {/* 6. Barangay & Sitio */}
                                    <td className="px-3 py-3.5" title={`${barangayDisplay} ${c.sitioZone || ''}`}>
                                      <span className="font-semibold text-white truncate block max-w-[180px]">
                                        {barangayDisplay}
                                      </span>
                                      {c.sitioZone && (
                                        <span className="text-[10px] text-slate-400 block truncate max-w-[180px] mt-0.5 font-medium">
                                          {c.sitioZone}
                                        </span>
                                      )}
                                    </td>

                                    {/* 7. Status */}
                                    <td className="px-3 py-3.5 text-center whitespace-nowrap">
                                      {(() => {
                                        const rowNormStatus = normalizeConsumerStatus(c.status, Boolean(c.isDisconnected));
                                        const rowHasActiveExt = isConsumerExtensionActive(c);
                                        const rowHasPendingExt = c.extensionStatus === 'pending';
                                        const rowDelinq =
                                          rowNormStatus === 'Disconnection Notice' && !isPending
                                            ? evaluateCanonicalAccountDelinquency(readings, c, c.consumerType || 'Residential')
                                            : null;
                                        const rowOverdueDays = rowDelinq?.maxDaysOverdue || c.gracePeriodOverdueDays || 0;
                                        return (
                                      <div className="flex flex-col items-center justify-center space-y-1">
                                        <span className={`inline-block px-2.5 py-0.5 rounded text-[9px] font-black uppercase border shrink-0 ${
                                          isPending
                                            ? rowGate?.latestRequest?.status === 'Installed'
                                              ? 'bg-emerald-950/60 text-emerald-300 border-emerald-700/70'
                                              : 'bg-amber-500/20 text-amber-300 border-amber-500/40 shadow-xs'
                                            : rowNormStatus === 'Disconnection Notice'
                                            ? 'bg-rose-700 text-white border-rose-800 shadow-xs ring-1 ring-rose-500 font-black'
                                            : rowNormStatus === 'disconnected'
                                            ? 'bg-slate-950 text-rose-300 border-rose-700/70 font-black'
                                            : rowNormStatus === 'blocked'
                                            ? 'bg-rose-950/60 text-rose-300 border-rose-800/60'
                                            : rowNormStatus === 'active'
                                            ? 'bg-emerald-950/60 text-emerald-300 border-emerald-800/60'
                                            : 'bg-slate-800 text-slate-300 border-slate-700'
                                        }`}>
                                          {rowNormStatus === 'Disconnection Notice'
                                            ? 'DISCONNECTION NOTICE'
                                            : rowNormStatus === 'disconnected'
                                            ? 'DISCONNECTED'
                                            : isPending
                                            ? rowGate?.latestRequest?.status === 'Installed'
                                              ? 'INSTALLED · VALIDATE'
                                              : rowNormStatus === 'installation_not_scheduled'
                                              ? 'NOT SCHEDULED'
                                              : rowNormStatus === 'pending_installation' || (rowGate && !rowGate.allowed)
                                              ? 'PENDING INSTALL'
                                              : 'PENDING ID'
                                            : rowNormStatus.toUpperCase()}
                                        </span>
                                        {rowNormStatus === 'Disconnection Notice' && (
                                          rowHasActiveExt ? (
                                            <span className="text-[8px] font-black text-emerald-300 bg-emerald-950/70 border border-emerald-700/60 px-1.5 py-0.5 rounded block uppercase tracking-tight">
                                              Ext. until {c.extensionGrantedUntil}
                                            </span>
                                          ) : rowHasPendingExt ? (
                                            <span className="text-[8px] font-black text-amber-300 bg-amber-950/70 border border-amber-700/60 px-1.5 py-0.5 rounded block uppercase tracking-tight">
                                              Ext. Requested ({c.extensionDays || 5}d)
                                            </span>
                                          ) : (
                                            <span className="text-[8px] font-black text-rose-400 block uppercase tracking-tight">
                                              {rowOverdueDays > 0
                                                ? `${rowOverdueDays}d Overdue`
                                                : c.manualDisconnectionNotice
                                                  ? 'Admin Notice'
                                                  : '60+ Days Overdue'}
                                            </span>
                                          )
                                        )}
                                        <span className={`text-[9px] font-bold shrink-0 ${c.isRegistered ? 'text-emerald-400' : 'text-slate-400'}`}>
                                          {c.isRegistered ? '• Registered' : '• Offline'}
                                        </span>
                                      </div>
                                        );
                                      })()}
                                    </td>

                                    {/* 8. Actions */}
                                    <td className="px-4 py-3.5 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                                      <div className="flex items-center justify-end space-x-1.5 shrink-0">
                                        {isPending ? (
                                          rowGate && !rowGate.allowed ? (
                                            <>
                                              {rowGate.latestRequest ? (
                                                <button
                                                  type="button"
                                                  onClick={(e) => {
                                                    e.stopPropagation();
                                                    setActiveTab('meters');
                                                    setMetersSubTab('installations');
                                                    setSelectedInstallationRequestId(rowGate.latestRequest!.id);
                                                  }}
                                                  className={`px-2.5 py-1.5 font-bold rounded-lg text-xs flex items-center space-x-1 transition shadow-sm cursor-pointer shrink-0 whitespace-nowrap ${
                                                    rowGate.requiresWaterMeterIdFirst
                                                      ? 'bg-indigo-600 hover:bg-indigo-500 text-white'
                                                      : 'bg-sky-600 hover:bg-sky-500 text-white'
                                                  }`}
                                                  title={
                                                    rowGate.requiresWaterMeterIdFirst
                                                      ? 'Issue physical Water Meter ID in Water Meters first before assigning Account # and Meter Tag #'
                                                      : 'Manage Water Meter Installation Schedule first'
                                                  }
                                                >
                                                  <Wrench className="h-3.5 w-3.5 text-white shrink-0" />
                                                  <span>{rowGate.requiresWaterMeterIdFirst ? 'Issue Meter ID' : 'Manage Install'}</span>
                                                </button>
                                              ) : (
                                                <button
                                                  type="button"
                                                  onClick={(e) => {
                                                    e.stopPropagation();
                                                    handleOpenConsumerModal(c, 'issue_ids');
                                                  }}
                                                  className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-amber-300 border border-amber-500/40 font-bold rounded-lg text-xs flex items-center space-x-1 transition cursor-pointer shrink-0 whitespace-nowrap"
                                                  title="Installation not yet confirmed — ID issuance locked"
                                                >
                                                  <Lock className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                                                  <span>IDs Locked</span>
                                                </button>
                                              )}
                                              <button
                                                type="button"
                                                onClick={(e) => {
                                                  e.stopPropagation();
                                                  handleOpenConsumerModal(c, 'view');
                                                }}
                                                className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 font-bold rounded-lg text-xs flex items-center space-x-1 transition cursor-pointer shrink-0 whitespace-nowrap"
                                                title="View Consumer Details"
                                              >
                                                <Eye className="h-3.5 w-3.5 shrink-0" />
                                                <span>View</span>
                                              </button>
                                            </>
                                          ) : (
                                            <button 
                                              onClick={(e) => {
                                                e.stopPropagation();
                                                handleOpenConsumerModal(c, 'issue_ids');
                                              }}
                                              className="px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-lg text-xs flex items-center space-x-1 transition shadow-sm cursor-pointer shrink-0 whitespace-nowrap"
                                              title="Issue Official Account Number & Meter Tag Number"
                                            >
                                              <ShieldCheck className="h-3.5 w-3.5 text-white shrink-0" />
                                              <span className="text-white font-bold">Issue IDs</span>
                                            </button>
                                          )
                                        ) : (
                                          <button 
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              handleOpenConsumerModal(c, 'view');
                                            }}
                                            className="px-2.5 py-1.5 bg-blue-600 hover:bg-blue-500 text-white font-bold rounded-lg text-xs flex items-center space-x-1 transition shadow-sm cursor-pointer shrink-0 whitespace-nowrap"
                                            title="View Consumer Details"
                                          >
                                            <Eye className="h-3.5 w-3.5 text-white shrink-0" />
                                            <span className="text-white font-bold">View</span>
                                          </button>
                                        )}

                                        {/* Disconnection Notice: Extend & Disconnect Buttons */}
                                        {normalizeConsumerStatus(c.status, Boolean(c.isDisconnected)) === 'Disconnection Notice' && (
                                          <>
                                            <button
                                              type="button"
                                              onClick={(e) => {
                                                e.stopPropagation();
                                                setExtensionModalConsumer(c);
                                                setExtensionModalDays(5);
                                                setExtensionModalReason('Promissory agreement for payment release');
                                              }}
                                              className="px-2 py-1.5 bg-amber-600/20 hover:bg-amber-600 text-amber-300 hover:text-white font-bold rounded-lg text-xs flex items-center space-x-1 transition border border-amber-500/40 cursor-pointer shrink-0"
                                              title="Grant extension of days"
                                            >
                                              <Clock className="h-3.5 w-3.5 shrink-0" />
                                              <span>Extend</span>
                                            </button>
                                            <button
                                              type="button"
                                              onClick={(e) => {
                                                e.stopPropagation();
                                                setDisconnectModalConsumer(c);
                                                setDisconnectModalReason('Unpaid water bills exceeding 2 months');
                                              }}
                                              className="px-2 py-1.5 bg-rose-600/20 hover:bg-rose-600 text-rose-300 hover:text-white font-bold rounded-lg text-xs flex items-center space-x-1 transition border border-rose-500/40 cursor-pointer shrink-0"
                                              title="Disconnect water service connection"
                                            >
                                              <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                                              <span>Cut</span>
                                            </button>
                                          </>
                                        )}

                                        {/* Disconnected: Reconnect Button + 6+ Months Assume Account Button */}
                                        {normalizeConsumerStatus(c.status, Boolean(c.isDisconnected)) === 'disconnected' && (
                                          <button
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              const res = reconnectAccount(c.accountNumber, currentUser.name);
                                              if (res.success && res.updatedConsumer) {
                                                setConsumers(prev =>
                                                  prev.map(item =>
                                                    String(item.accountNumber || '').replace(/^#/, '').trim().toUpperCase() ===
                                                    String(res.updatedConsumer!.accountNumber || '').replace(/^#/, '').trim().toUpperCase()
                                                      ? res.updatedConsumer!
                                                      : item
                                                  )
                                                );
                                                setMeters(mockDb.getMeters());
                                                toast.success('Account Reconnected', res.message);
                                              } else {
                                                toast.error('Reconnection Error', res.message);
                                              }
                                            }}
                                            className="px-2 py-1.5 bg-emerald-600/20 hover:bg-emerald-600 text-emerald-300 hover:text-white font-bold rounded-lg text-xs flex items-center space-x-1 transition border border-emerald-500/40 cursor-pointer shrink-0"
                                            title="Reconnect water service & reactivate meter"
                                          >
                                            <RotateCcw className="h-3.5 w-3.5 shrink-0" />
                                            <span>Reconnect</span>
                                          </button>
                                        )}
                                        {normalizeConsumerStatus(c.status, Boolean(c.isDisconnected)) === 'disconnected' && c.isAvailableForAssumption && (
                                          <button
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              setAssumeModalConsumer(c);
                                              setAssumeFormName('');
                                              setAssumeFormPhone('');
                                              setAssumeFormEmail('');
                                              setAssumeFormAddress(c.address || '');
                                              setAssumeFormNewAccount(`ACC-2026-${Math.floor(1000 + Math.random() * 9000)}`);
                                            }}
                                            className="px-2 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white font-bold rounded-lg text-xs flex items-center space-x-1 transition shadow-xs cursor-pointer shrink-0"
                                            title="Assume Account (Inactive 6+ months) - Transfer Name and Line"
                                          >
                                            <UserCheck className="h-3.5 w-3.5 shrink-0" />
                                            <span>Assume</span>
                                          </button>
                                        )}

                                        <button 
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            handleDeleteConsumer(c);
                                          }}
                                          className="px-2.5 py-1.5 bg-rose-600/20 hover:bg-rose-600 text-rose-300 hover:text-white font-bold rounded-lg text-xs flex items-center space-x-1 transition border border-rose-500/30 cursor-pointer shrink-0 whitespace-nowrap"
                                          title={`Delete Consumer Record`}
                                        >
                                          <Trash2 className="h-3.5 w-3.5 shrink-0" />
                                          <span className="font-bold">Delete</span>
                                        </button>
                                      </div>
                                    </td>
                                  </tr>
                                );
                              });
                            })()}
                            </tbody>
                          </table>
                        </div>
                        <TablePagination
                          currentPage={Math.min(consumerPage, Math.max(1, Math.ceil(filteredConsumers.length / 10)))}
                          totalItems={filteredConsumers.length}
                          pageSize={10}
                          onPageChange={setConsumerPage}
                          itemName="consumer accounts"
                        />
                      </div>
                    )}
                  </>
                );
              })()}
            </div>
          )}

          {/* 3. METER READER MANAGEMENT MODULE */}
          {activeTab === 'readers' && (() => {
            const filteredStaff = (() => {
              const seen = new Set<string>();
              return readers
                .filter(r => {
                  const currentStatus = r.employmentStatus || ((r as any).status === 'inactive' ? 'inactive' : 'active');
                  if (readerFilter !== 'all' && currentStatus !== readerFilter) {
                    return false;
                  }
                  const resolvedRoutes = resolveReaderAssignedRoutes(r);
                  return smartMatch(readerSearch, [
                    r.name,
                    r.username,
                    r.employeeId,
                    r.id,
                    r.email,
                    r.contactNumber,
                    resolvedRoutes.join(' '),
                    r.targetRoute,
                    r.zone
                  ]);
                })
                .filter(r => {
                  const kId = (r.id || '').trim().toLowerCase();
                  const kEmp = (r.employeeId || '').trim().toLowerCase();
                  const kUser = (r.username || '').trim().toLowerCase();
                  const kName = (r.name || '').trim().toLowerCase();
                  const kEmail = (r.email || '').trim().toLowerCase();

                  if (
                    (kId && seen.has(kId)) ||
                    (kEmp && seen.has(kEmp)) ||
                    (kUser && seen.has(kUser)) ||
                    (kName && seen.has(kName)) ||
                    (kEmail && seen.has(kEmail))
                  ) {
                    return false;
                  }

                  if (kId) seen.add(kId);
                  if (kEmp) seen.add(kEmp);
                  if (kUser) seen.add(kUser);
                  if (kName) seen.add(kName);
                  if (kEmail) seen.add(kEmail);
                  return true;
                })
                .sort(compareReadersCanonical);
            })();

            const uniqueRoutesCount = new Set(
              readers.flatMap(r => resolveReaderAssignedRoutes(r).map(rt => rt.toLowerCase()))
            ).size;

            return (
              <div className="space-y-6 animate-fade-in" id="readers-tab">
                {/* Readers & Routes Sub-Navigation */}
                <div className="flex space-x-2 border-b border-slate-800 pb-3">
                  <button
                    type="button"
                    onClick={() => setReadersSubTab('officers')}
                    className={`px-4 py-2.5 rounded-xl text-xs font-bold uppercase tracking-wider transition cursor-pointer flex items-center space-x-2 ${
                      readersSubTab === 'officers'
                        ? 'bg-blue-600 text-white shadow-sm ring-2 ring-blue-500/30'
                        : 'bg-slate-900 text-slate-300 border border-slate-800 hover:bg-slate-800 hover:text-white'
                    }`}
                  >
                    <UserCheck className="h-4 w-4" />
                    <span>Field Staff Officers ({readers.length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setReadersSubTab('routes')}
                    className={`px-4 py-2.5 rounded-xl text-xs font-bold uppercase tracking-wider transition cursor-pointer flex items-center space-x-2 ${
                      readersSubTab === 'routes'
                        ? 'bg-blue-600 text-white shadow-sm ring-2 ring-blue-500/30'
                        : 'bg-slate-900 text-slate-300 border border-slate-800 hover:bg-slate-800 hover:text-white'
                    }`}
                  >
                    <MapPin className="h-4 w-4" />
                    <span>Zone Route Allocations ({routes.length})</span>
                  </button>
                </div>

                {readersSubTab === 'officers' && (
                  <>
                    {/* Header & Main Controls */}
                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                      <div>
                        <h3 className="text-base sm:text-lg font-black text-white uppercase tracking-wider font-sans">
                          Meter Reading Staff Registry
                        </h3>
                        <p className="text-xs text-slate-400 font-medium mt-0.5">
                          Manage municipal field inspectors, monitor connected handheld terminals, and synchronize route rosters with the Mobile Field App.
                        </p>
                      </div>
                      
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <span className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border ${
                          mobileBridgeStatus?.connected
                            ? 'bg-emerald-950/60 border-emerald-800/70 text-emerald-300'
                            : 'bg-slate-900 border-slate-800 text-slate-300'
                        }`}>
                          <span className={`h-2 w-2 rounded-full ${mobileBridgeStatus?.connected ? 'bg-emerald-400' : 'bg-amber-400'}`} />
                          <span>{mobileBridgeStatus?.connected ? 'Live Cloud Sync' : 'Bridge Standby'}</span>
                        </span>
                        <button
                          type="button"
                          onClick={handleSyncMobileTerminalNow}
                          disabled={isSyncingMobileBridge}
                          className="px-3.5 py-2 bg-slate-900 hover:bg-slate-800 disabled:opacity-60 border border-slate-700 rounded-xl text-xs text-slate-200 font-bold inline-flex items-center gap-1.5 transition cursor-pointer"
                        >
                          <RefreshCw className={`h-3.5 w-3.5 text-sky-400 ${isSyncingMobileBridge ? 'animate-spin' : ''}`} />
                          <span>{isSyncingMobileBridge ? 'Syncing...' : 'Sync Live Nodes'}</span>
                        </button>
                        {!IS_HOSTED_ON_SYSTEM_SITE && (
                          <a
                            href={`${SYSTEM_SITE_URL}/`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-3.5 py-2 bg-slate-900 hover:bg-slate-800 border border-slate-700 rounded-xl text-xs text-slate-200 font-bold inline-flex items-center gap-1.5 transition"
                          >
                            <Globe className="h-4 w-4 text-blue-400" />
                            <span>System Site</span>
                            <ExternalLink className="h-3.5 w-3.5 opacity-80" />
                          </a>
                        )}
                        <a
                          href={`${MOBILE_FIELD_TERMINAL_URL}/`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-3.5 py-2 bg-sky-950/80 hover:bg-sky-900/80 border border-sky-700/70 rounded-xl text-xs text-sky-200 font-bold inline-flex items-center gap-1.5 transition"
                        >
                          <Smartphone className="h-4 w-4 text-sky-400" />
                          <span>Open Mobile Terminal</span>
                          <ExternalLink className="h-3.5 w-3.5 opacity-80" />
                        </a>
                      </div>
                    </div>

                {/* Status Summary & Quick Stats Chips */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="p-3.5 rounded-2xl border bg-slate-900 border-slate-800 shadow-md">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 block">Total Registered</span>
                    <span className="text-xl sm:text-2xl font-black text-white">{readers.length}</span>
                    <span className="text-[10px] text-slate-500 block mt-0.5">Mobile field officers</span>
                  </div>

                  <div className="p-3.5 rounded-2xl border bg-emerald-950/40 border-emerald-800/60 ring-1 ring-emerald-500/20 shadow-md">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-400 block">Active Terminals</span>
                      <span className="h-2 w-2 rounded-full bg-emerald-500"></span>
                    </div>
                    <span className="text-xl sm:text-2xl font-black text-emerald-300">{activeTechnicians}</span>
                    <span className="text-[10px] text-emerald-400/80 block mt-0.5">Field duty authorized</span>
                  </div>

                  <div className="p-3.5 rounded-2xl border bg-blue-950/40 border-blue-800/60 shadow-md">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-blue-400 block">Mobile Access</span>
                      <Zap className="h-3.5 w-3.5 text-blue-400" />
                    </div>
                    <span className="text-xl sm:text-2xl font-black text-blue-300">Auto-Active</span>
                    <span className="text-[10px] text-blue-400/80 block mt-0.5">Instant mobile access</span>
                  </div>

                  <div className="p-3.5 rounded-2xl border bg-indigo-950/40 border-indigo-800/60 shadow-md">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-400 block">Coverage Zones</span>
                    <span className="text-xl sm:text-2xl font-black text-indigo-300">{uniqueRoutesCount || 1}</span>
                    <span className="text-[10px] text-indigo-400/80 block mt-0.5">Assigned water routes</span>
                  </div>
                </div>

                {/* Filter and Search Controls */}
                <div className="bg-slate-900 border border-slate-800 p-4 rounded-2xl shadow-xl space-y-3">
                  <SmartSearchBar
                    variant="dark"
                    value={readerSearch}
                    onChange={setReaderSearch}
                    resultCount={filteredStaff.length}
                    totalCount={readers.length}
                    placeholder="Smart search officer name, @username, badge ID, route zone, email, or phone..."
                    id="admin-readers-smart-search"
                  />

                  {/* Filter Pills */}
                  <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-800">
                    <button
                      type="button"
                      onClick={() => setReaderFilter('all')}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                        readerFilter === 'all'
                          ? 'bg-slate-800 text-white shadow-xs border border-slate-700'
                          : 'bg-slate-950 text-slate-400 border border-slate-800 hover:bg-slate-800 hover:text-slate-200'
                      }`}
                    >
                      All Officers ({readers.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setReaderFilter('active')}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer flex items-center space-x-1.5 ${
                        readerFilter === 'active'
                          ? 'bg-emerald-600 text-white shadow-xs'
                          : 'bg-emerald-950/40 text-emerald-400 border border-emerald-900/60 hover:bg-emerald-900/40'
                      }`}
                    >
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                      <span>Active Duty ({activeTechnicians})</span>
                    </button>
                    {readers.length > activeTechnicians && (
                      <button
                        type="button"
                        onClick={() => setReaderFilter('inactive')}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                          readerFilter === 'inactive'
                            ? 'bg-slate-700 text-white shadow-xs'
                            : 'bg-slate-950 text-slate-400 border border-slate-800 hover:bg-slate-800 hover:text-slate-200'
                        }`}
                      >
                        Inactive ({readers.length - activeTechnicians})
                      </button>
                    )}
                  </div>
                </div>

                {/* Notice: Field Officers Register via Mobile App Only */}
                <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs shadow-md">
                  <div className="flex items-center gap-3">
                    <div className="p-2.5 bg-sky-950/80 border border-sky-800/80 rounded-xl text-sky-400 shrink-0">
                      <Smartphone className="h-5 w-5" />
                    </div>
                    <div>
                      <h4 className="font-bold text-white text-sm">Mobile Self-Registration Active</h4>
                      <p className="text-slate-400 text-xs mt-0.5">
                        Field meter readers register directly through the Mobile Reader application. Newly registered officers automatically appear in this registry where administrators can manage duty status, verify terminals, and reallocate coverage zones.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 px-3 py-1.5 bg-slate-950 rounded-xl border border-slate-800 text-[11px] text-emerald-400 font-mono font-bold">
                    <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
                    Live Sync Ready
                  </div>
                </div>

                {/* Empty State */}
                {filteredStaff.length === 0 && (
                  <div className="bg-slate-900 border border-slate-800 rounded-2xl p-12 text-center space-y-3 shadow-xl">
                    <div className="h-12 w-12 rounded-full bg-slate-800 text-slate-400 mx-auto flex items-center justify-center font-bold text-xl">
                      🔍
                    </div>
                    <h4 className="text-base font-bold text-white">No Meter Readers Found</h4>
                    <p className="text-xs text-slate-400 max-w-sm mx-auto">
                      {readerSearch ? `No staff records matching "${readerSearch}". Try a different keyword or clear search.` : 'No meter readers recorded.'}
                    </p>
                    {readerSearch && (
                      <button
                        onClick={() => setReaderSearch('')}
                        className="px-4 py-2 bg-slate-800 text-slate-200 rounded-xl text-xs font-bold hover:bg-slate-700 transition cursor-pointer border border-slate-700"
                      >
                        Clear Search
                      </button>
                    )}
                  </div>
                )}

                {/* Unified Meter Readers Cards Grid */}
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
                  {filteredStaff.map((r, rIdx) => {
                    const initials = r.name.split(' ').map(n => n[0]).join('').substring(0, 2).toUpperCase() || 'MR';
                    const readerKey = r.id || `reader-${rIdx}`;
                    const isPasswordRevealed = !!revealedPasswords[readerKey];
                    const displayedPassword = r.password || r.pin || '1234';
                    const readerRoutes = resolveReaderAssignedRoutes(r);
                    const targetRouteDisplay = readerRoutes.join(', ');

                    const currentStatus = r.employmentStatus || ((r as any).status === 'inactive' ? 'inactive' : ((r as any).status === 'pending_approval' ? 'pending_approval' : 'active'));

                    return (
                      <div 
                        key={`reader-unified-card-${r.id || r.employeeId || r.username || rIdx}`} 
                        onClick={() => setViewingStaffDetailModal({ ...r, isFieldOfficer: true, targetRouteDisplay, assignedRoutesList: readerRoutes, currentStatus })}
                        title="Click card to view complete Field Staff Officer details"
                        className="bg-slate-900 rounded-2xl p-5 shadow-xl border border-slate-800 hover:border-blue-500/60 hover:shadow-2xl transition-all flex flex-col justify-between space-y-4 relative cursor-pointer"
                      >
                        {/* Card Header: Avatar, Name & Dynamic Status Pill */}
                        <div className="space-y-4">
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex items-center space-x-3 min-w-0">
                              <div className="h-11 w-11 rounded-2xl flex items-center justify-center font-black text-sm shrink-0 shadow-xs text-white bg-blue-600">
                                {initials}
                              </div>
                              <div className="min-w-0">
                                <h4 className="text-sm sm:text-base font-black text-white truncate">
                                  {r.name}
                                </h4>
                                <p className="text-[11px] text-blue-400 font-mono font-bold truncate">
                                  @{r.username || r.name.toLowerCase().replace(/\s+/g, '_')}
                                </p>
                              </div>
                            </div>

                            {/* Status Pill: Uniform Active Duty */}
                            <span className="px-2.5 py-1 rounded-lg text-[10px] font-extrabold uppercase tracking-wider shrink-0 border bg-emerald-950/60 text-emerald-300 border-emerald-800/80 flex items-center space-x-1.5 shadow-2xs">
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                              <span>Active Duty</span>
                            </span>
                          </div>

                          {/* Mobile Meter Reader Info Details Card */}
                          <div className="space-y-2.5 text-xs bg-slate-950 border border-slate-800/80 p-4 rounded-xl">
                            {/* Employee Badge ID */}
                            <div className="flex items-center justify-between text-slate-300 pb-2 border-b border-slate-800/80">
                              <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Badge / ID</span>
                              <span className="font-mono font-bold text-slate-200 text-xs truncate max-w-[170px]">
                                {r.employeeId || r.id}
                              </span>
                            </div>

                            {/* Full Name */}
                            <div className="flex items-center justify-between text-slate-300 pb-2 border-b border-slate-800/80">
                              <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Full Name</span>
                              <span className="font-bold text-white text-xs truncate max-w-[170px]">
                                {r.name}
                              </span>
                            </div>

                            {/* Contact Number */}
                            <div className="flex items-center justify-between text-slate-300 pb-2 border-b border-slate-800/80">
                              <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Contact</span>
                              <span className="font-mono text-slate-300 text-xs truncate max-w-[170px]">
                                {r.contactNumber || 'N/A'}
                              </span>
                            </div>

                            {/* Username */}
                            <div className="flex items-center justify-between text-slate-300 pb-2 border-b border-slate-800/80">
                              <div className="flex items-center space-x-1.5 text-slate-400">
                                <UserCheck className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                                <span className="text-[11px] font-bold uppercase tracking-wider">Username</span>
                              </div>
                              <span className="font-mono font-bold text-blue-300 bg-blue-950/70 border border-blue-900/60 px-2 py-0.5 rounded text-xs">
                                {r.username || r.name.toLowerCase().replace(/\s+/g, '_')}
                              </span>
                            </div>

                            {/* Password */}
                            <div className="flex items-center justify-between text-slate-300 pb-2 border-b border-slate-800/80">
                              <div className="flex items-center space-x-1.5 text-slate-400">
                                <Lock className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                                <span className="text-[11px] font-bold uppercase tracking-wider">Password</span>
                              </div>
                              <div className="flex items-center space-x-1.5">
                                <span className="font-mono font-bold text-slate-200 bg-slate-900 px-2 py-0.5 rounded border border-slate-800 text-xs">
                                  {isPasswordRevealed ? displayedPassword : '••••••••'}
                                </span>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setRevealedPasswords(prev => ({ ...prev, [readerKey]: !prev[readerKey] }));
                                  }}
                                  className="p-1 text-slate-400 hover:text-slate-200 hover:bg-slate-800 rounded transition cursor-pointer"
                                  title={isPasswordRevealed ? "Hide Password" : "Show Password"}
                                >
                                  {isPasswordRevealed ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                                </button>
                              </div>
                            </div>

                            {/* Assigned Route Area(s) — displays all 1, 2, or more selected mobile route areas */}
                            <div className="pt-1">
                              <div className="flex items-center justify-between text-[11px] font-bold text-slate-400 uppercase tracking-wider mb-1.5 gap-2">
                                <div className="flex items-center space-x-1 min-w-0">
                                  <MapPin className="h-3.5 w-3.5 text-blue-400 shrink-0" />
                                  <span className="truncate">
                                    {readerRoutes.length > 1 ? 'Assigned Route Areas' : 'Assigned Route Area'}
                                  </span>
                                </div>
                                <span className="text-[10px] text-blue-300 bg-blue-950/80 px-2 py-0.5 rounded-md font-mono font-extrabold border border-blue-800/70 shrink-0">
                                  {readerRoutes.length} {readerRoutes.length === 1 ? 'Route Area' : 'Route Areas'}
                                </span>
                              </div>
                              <div className="p-2.5 bg-blue-950/40 rounded-lg border border-blue-800/70 flex flex-wrap gap-1.5">
                                {readerRoutes.map((routeArea, idx) => (
                                  <span
                                    key={`${readerKey}-route-${idx}-${routeArea}`}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-blue-900/60 border border-blue-700/70 text-blue-200 font-bold text-xs shadow-2xs"
                                  >
                                    <MapPin className="h-3 w-3 text-blue-400 shrink-0" />
                                    <span>{routeArea}</span>
                                  </span>
                                ))}
                              </div>
                            </div>
                          </div>
                        </div>

                        {/* Card Action Footer: Single Uniform Terminate Button Only */}
                        <div className="pt-3 border-t border-slate-800 flex items-center" onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleTerminateReader(r);
                            }}
                            className="w-full py-2.5 px-4 bg-rose-950/40 hover:bg-rose-600 active:scale-95 text-rose-300 hover:text-white font-bold text-xs rounded-xl border border-rose-900/60 hover:border-rose-600 transition shadow-2xs flex items-center justify-center space-x-2 cursor-pointer group"
                            title={`Terminate ${r.name}`}
                          >
                            <UserX className="h-4 w-4 text-rose-400 group-hover:text-white transition" />
                            <span>Terminate</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}

            {readersSubTab === 'routes' && (
              <div className="space-y-6 animate-fade-in" id="readers-routes-tab">
                <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 sm:p-8 space-y-4 shadow-xl">
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    <div>
                      <h3 className="text-sm font-extrabold text-white uppercase tracking-widest leading-none">Geographic Service Route Assignments</h3>
                      <p className="text-xs text-slate-400 mt-1.5">Assign designated zones directly to registered reader handheld mobile applications.</p>
                    </div>
                    <div className="w-full lg:w-96">
                      <SmartSearchBar
                        variant="dark"
                        value={routesSearch}
                        onChange={setRoutesSearch}
                        resultCount={routes.filter(rt => smartMatch(routesSearch, [rt.routeName, rt.description, rt.assignedReaderName, rt.status])).length}
                        totalCount={routes.length}
                        placeholder="Smart search zone route, barangay, or assigned reader..."
                        id="admin-routes-smart-search"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-4">
                    {routes
                      .filter(rt => {
                        const matchingReaderNames = readers
                          .filter(rd => {
                            const rdRoutes = resolveReaderAssignedRoutes(rd);
                            const rtLower = (rt.routeName || '').toLowerCase();
                            const bgLower = (rt.barangay || '').toLowerCase();
                            return rdRoutes.some(rArea => {
                              const areaLower = rArea.toLowerCase();
                              return (
                                (rtLower && (areaLower === rtLower || rtLower.includes(areaLower) || areaLower.includes(rtLower))) ||
                                (bgLower && (areaLower === bgLower || areaLower.includes(bgLower)))
                              );
                            });
                          })
                          .map(rd => rd.name)
                          .join(' ');
                        return smartMatch(routesSearch, [rt.routeName, rt.description, rt.assignedReaderName, matchingReaderNames, rt.status]);
                      })
                      .map((rt, rtIdx) => {
                        const matchedZoneOfficers = readers.filter(rd => {
                          const rdRoutes = resolveReaderAssignedRoutes(rd);
                          const rtLower = (rt.routeName || '').toLowerCase();
                          const bgLower = (rt.barangay || '').toLowerCase();
                          return rdRoutes.some(rArea => {
                            const areaLower = rArea.toLowerCase();
                            return (
                              (rtLower && (areaLower === rtLower || rtLower.includes(areaLower) || areaLower.includes(rtLower))) ||
                              (bgLower && (areaLower === bgLower || areaLower.includes(bgLower)))
                            );
                          });
                        });
                        const assignedOfficerDisplay =
                          matchedZoneOfficers.length > 0
                            ? Array.from(new Set(matchedZoneOfficers.map(o => o.name))).join(', ')
                            : rt.assignedReaderName;

                        return (
                      <div key={`route-card-${rt.id || ''}-${rtIdx}`} className="bg-slate-950 border border-slate-800 rounded-2xl p-6 space-y-4 shadow-lg">
                        <div className="flex justify-between items-start">
                          <div>
                            <h4 className="text-base font-extrabold text-white">{rt.routeName}</h4>
                            <p className="text-xs text-slate-400">{rt.description}</p>
                          </div>
                          <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider ${
                            rt.status === 'completed' 
                              ? 'bg-emerald-950/60 text-emerald-300 border border-emerald-800/60' 
                              : rt.status === 'in_progress' 
                              ? 'bg-blue-950/60 text-blue-300 border border-blue-800/60' 
                              : 'bg-slate-800 text-slate-300 border border-slate-700'
                          }`}>
                            {rt.status.replace('_', ' ')}
                          </span>
                        </div>

                        <div className="flex flex-wrap justify-between items-center gap-2 text-xs">
                          <div>
                            <span className="text-slate-400">Consumers in zone:</span>
                            <span className="font-bold text-slate-200 ml-1.5">{rt.totalConsumers} connections</span>
                          </div>
                          <div>
                            <span className="text-slate-400">Assigned Reader(s):</span>
                            <span className="font-extrabold text-blue-400 ml-1.5">{assignedOfficerDisplay}</span>
                          </div>
                        </div>

                        <div className="pt-4 border-t border-slate-800 flex justify-end">
                          {editingRouteId === rt.id ? (
                            <div className="flex items-center space-x-2 w-full">
                              <select
                                value={assignedReaderId}
                                onChange={(e) => setAssignedReaderId(e.target.value)}
                                className="bg-slate-900 border border-slate-700 rounded-lg py-1.5 px-3 text-xs w-full font-bold text-slate-100 focus:outline-none focus:border-blue-500 cursor-pointer"
                              >
                                <option value="">Choose Reader Staff...</option>
                                {readers.map((r, rIdx) => (
                                  <option key={`route-reader-opt-${r.id || ''}-${r.employeeId || ''}-${rIdx}`} value={r.id}>{r.name}</option>
                                ))}
                              </select>
                              <button
                                onClick={() => handleSaveRouteAssignment(rt.id)}
                                className="px-3 py-1.5 bg-blue-600 text-white rounded-lg text-xs font-bold shrink-0 hover:bg-blue-700 cursor-pointer"
                              >
                                Save Assignment
                              </button>
                              <button
                                onClick={() => setEditingRouteId(null)}
                                className="px-3 py-1.5 bg-slate-800 text-slate-300 rounded-lg text-xs font-bold shrink-0 hover:bg-slate-700 cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              onClick={() => {
                                setEditingRouteId(rt.id);
                                setAssignedReaderId(rt.assignedReaderId);
                              }}
                              className="px-4 py-2 bg-slate-800 border border-slate-700 text-slate-200 hover:text-blue-400 hover:border-blue-500/50 text-xs font-bold rounded-lg transition cursor-pointer"
                            >
                              Reassign Route Zone
                            </button>
                          )}
                        </div>
                      </div>
                        );
                      })}
                  </div>
                </div>
              </div>
            )}
              </div>
            );
          })()}


          {/* 4. WATER METER REGISTRATION, INVENTORY & NEW CONSUMER INSTALLATIONS */}
          {activeTab === 'meters' && (
            <div className="space-y-6 animate-fade-in" id="meters-tab">
              {/* Sub-Module Segmented Navigation */}
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-2 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2 shadow-lg">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleMetersSubTabChange('inventory')}
                    className={`px-4 py-2.5 rounded-xl text-xs font-bold transition flex items-center gap-2 cursor-pointer whitespace-nowrap shrink-0 ${
                      metersSubTab === 'inventory'
                        ? 'bg-blue-600 text-white shadow-sm'
                        : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                    }`}
                  >
                    <Gauge className="h-4 w-4 shrink-0" />
                    <span>Physical Meter Inventory &amp; Status</span>
                    <span className="font-mono tabular-nums text-[11px] opacity-85">({meters.length})</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleMetersSubTabChange('installations')}
                    className={`px-4 py-2.5 rounded-xl text-xs font-bold transition flex items-center gap-2 cursor-pointer whitespace-nowrap shrink-0 ${
                      metersSubTab === 'installations'
                        ? 'bg-blue-600 text-white shadow-sm'
                        : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                    }`}
                  >
                    <Wrench className="h-4 w-4 shrink-0" />
                    <span>Installation Requests &amp; Meter ID Issuance</span>
                    <span className="font-mono tabular-nums text-[11px] opacity-85">({installationRequests.length})</span>
                    {pendingInstallationsCount > 0 && (
                      <span className="px-1.5 py-0.5 rounded bg-amber-400 text-slate-950 font-mono tabular-nums font-black text-[10px]">
                        {pendingInstallationsCount} action
                      </span>
                    )}
                  </button>
                </div>

                <div className="text-[11px] text-slate-400 px-2 hidden lg:block">
                  Water Meters issues Water Meter IDs only · Account &amp; Tag Numbers are issued in Consumers.
                </div>
              </div>

              {metersSubTab === 'installations' ? (
                <WaterMeterInstallationsManager
                  requests={installationRequests}
                  consumers={consumers}
                  barangays={barangayList}
                  adminUser={currentUser}
                  initialSelectedRequestId={selectedInstallationRequestId}
                  onClearInitialSelection={() => setSelectedInstallationRequestId(null)}
                  onOpenConsumerForRequest={handleOpenConsumerForInstallationReq}
                  onRefreshData={() => loadAllDataFromStore(false)}
                />
              ) : (
                <>
                  {/* Header */}
                  <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 shadow-xl flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div className="flex items-center space-x-3.5">
                      <div className="p-3 bg-blue-950/60 text-blue-400 rounded-2xl border border-blue-800/70">
                        <Gauge className="h-6 w-6" />
                      </div>
                      <div>
                        <h3 className="text-base sm:text-lg font-black text-white uppercase tracking-wider font-sans">Mechanical Water Meter Catalog &amp; Hardware Inventory</h3>
                        <p className="text-xs text-slate-400 font-medium mt-0.5">Track physical serial numbers, official meter tag numbers, hardware brands, and linked consumer accounts</p>
                      </div>
                    </div>

                    <div className="flex items-center space-x-2.5">
                      <button
                        type="button"
                        onClick={() => setShowAddMeter(!showAddMeter)}
                        className="px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl text-xs uppercase tracking-wider transition flex items-center space-x-2 shadow-xs cursor-pointer active:scale-95 whitespace-nowrap shrink-0"
                      >
                        <Plus className="h-4 w-4" />
                        <span>{showAddMeter ? 'Close Form' : 'Register Mechanical Meter'}</span>
                      </button>
                    </div>
                  </div>

                  {/* Add Meter Form */}
                  {showAddMeter && (
                    <form onSubmit={handleCreateMeter} className="bg-slate-900 border border-blue-500/40 p-6 rounded-3xl shadow-2xl space-y-4 max-w-4xl animate-slide-down">
                      <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                        <h4 className="text-sm font-bold uppercase text-white flex items-center gap-2">
                          <Plus className="w-4 h-4 text-blue-400" />
                          Register New Water Meter Hardware
                        </h4>
                        <span className="text-[11px] text-slate-400 font-medium">Water Meters Hardware Registry</span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                        <div>
                          <label className="block text-xs font-bold text-slate-300 uppercase mb-1">Meter Tag Number *</label>
                          <input 
                            type="text" 
                            required
                            placeholder="e.g. MT-8844"
                            value={newMeter.meterNumber}
                            onChange={(e) => setNewMeter({ ...newMeter, meterNumber: e.target.value })}
                            className="w-full bg-slate-950 border border-slate-800 rounded-xl py-2 px-3 text-xs font-mono tabular-nums font-medium text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-slate-300 uppercase mb-1">Water Meter Serial Number *</label>
                          <input 
                            type="text" 
                            required
                            placeholder="e.g. SN-TWD-2026-0001"
                            value={newMeter.serialNumber}
                            onChange={(e) => setNewMeter({ ...newMeter, serialNumber: e.target.value })}
                            className="w-full bg-slate-950 border border-slate-800 rounded-xl py-2 px-3 text-xs font-mono tabular-nums font-medium text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-slate-300 uppercase mb-1">Manufacturer / Brand *</label>
                          <input 
                            type="text" 
                            required
                            placeholder="e.g. NBI WaterTech / Kent"
                            value={newMeter.brand}
                            onChange={(e) => setNewMeter({ ...newMeter, brand: e.target.value })}
                            className="w-full bg-slate-950 border border-slate-800 rounded-xl py-2 px-3 text-xs font-medium text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-slate-300 uppercase mb-1">Linked Account Number</label>
                          <input 
                            type="text" 
                            placeholder="e.g. BRG-01-1001 (optional)"
                            value={newMeter.linkedAccountNumber}
                            onChange={(e) => setNewMeter({ ...newMeter, linkedAccountNumber: e.target.value })}
                            className="w-full bg-slate-950 border border-slate-800 rounded-xl py-2 px-3 text-xs font-mono tabular-nums font-medium text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                          />
                        </div>
                      </div>
                      <div className="flex justify-end space-x-2 pt-3 border-t border-slate-800">
                        <button 
                          type="button" 
                          onClick={() => setShowAddMeter(false)} 
                          className="px-4 py-2 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-xl text-xs font-bold text-slate-300 transition cursor-pointer whitespace-nowrap shrink-0"
                        >
                          Cancel
                        </button>
                        <button 
                          type="submit" 
                          className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition shadow-xs cursor-pointer active:scale-95 whitespace-nowrap shrink-0"
                        >
                          Insert Water Meter
                        </button>
                      </div>
                    </form>
                  )}

                  {/* Meter Summary & Filter Chips */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                    <button
                      type="button"
                      onClick={() => setMeterStatusFilter('all')}
                      className={`p-3.5 rounded-2xl border text-left transition cursor-pointer ${
                        meterStatusFilter === 'all'
                          ? 'bg-slate-800 border-blue-500 ring-2 ring-blue-500/20 shadow-md'
                          : 'bg-slate-900 border-slate-800 hover:bg-slate-800/80'
                      }`}
                    >
                      <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 block">Total Meters</span>
                      <span className="text-xl sm:text-2xl font-black font-mono tabular-nums text-white">{meters.length}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setMeterStatusFilter('active')}
                      className={`p-3.5 rounded-2xl border text-left transition cursor-pointer ${
                        meterStatusFilter === 'active'
                          ? 'bg-emerald-950/80 border-emerald-500 ring-2 ring-emerald-500/20 shadow-md'
                          : 'bg-emerald-950/40 border-emerald-900/60 hover:bg-emerald-900/50'
                      }`}
                    >
                      <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-400 block">Active</span>
                      <span className="text-xl sm:text-2xl font-black font-mono tabular-nums text-emerald-300">{meters.filter(m => m.status === 'active').length}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setMeterStatusFilter('unassigned')}
                      className={`p-3.5 rounded-2xl border text-left transition cursor-pointer ${
                        meterStatusFilter === 'unassigned'
                          ? 'bg-sky-950/80 border-sky-500 ring-2 ring-sky-500/20 shadow-md'
                          : 'bg-sky-950/40 border-sky-900/60 hover:bg-sky-900/50'
                      }`}
                    >
                      <span className="text-[11px] font-bold uppercase tracking-wider text-sky-400 block">Pending IDs</span>
                      <span className="text-xl sm:text-2xl font-black font-mono tabular-nums text-sky-300">{meters.filter(m => m.status === 'unassigned').length}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setMeterStatusFilter('inactive')}
                      className={`p-3.5 rounded-2xl border text-left transition cursor-pointer ${
                        meterStatusFilter === 'inactive'
                          ? 'bg-slate-800 border-slate-400 ring-2 ring-slate-400/20 shadow-md'
                          : 'bg-slate-900/90 border-slate-700/80 hover:bg-slate-800/70'
                      }`}
                    >
                      <span className="text-[11px] font-bold uppercase tracking-wider text-slate-300 block">Inactive</span>
                      <span className="text-xl sm:text-2xl font-black font-mono tabular-nums text-slate-200">{meters.filter(m => m.status === 'inactive').length}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setMeterStatusFilter('damaged')}
                      className={`p-3.5 rounded-2xl border text-left transition cursor-pointer ${
                        meterStatusFilter === 'damaged'
                          ? 'bg-rose-950/80 border-rose-500 ring-2 ring-rose-500/20 shadow-md'
                          : 'bg-rose-950/40 border-rose-900/60 hover:bg-rose-900/50'
                      }`}
                    >
                      <span className="text-[11px] font-bold uppercase tracking-wider text-rose-400 block">Damaged</span>
                      <span className="text-xl sm:text-2xl font-black font-mono tabular-nums text-rose-300">{meters.filter(m => m.status === 'damaged').length}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setMeterStatusFilter('maintenance')}
                      className={`p-3.5 rounded-2xl border text-left transition cursor-pointer ${
                        meterStatusFilter === 'maintenance'
                          ? 'bg-amber-950/80 border-amber-500 ring-2 ring-amber-500/20 shadow-md'
                          : 'bg-amber-950/40 border-amber-900/60 hover:bg-amber-900/50'
                      }`}
                    >
                      <span className="text-[11px] font-bold uppercase tracking-wider text-amber-400 block">Maintenance</span>
                      <span className="text-xl sm:text-2xl font-black font-mono tabular-nums text-amber-300">{meters.filter(m => m.status === 'maintenance').length}</span>
                    </button>
                  </div>

                  {/* Search and Filters Bar & Meter List Table */}
                  {(() => {
                    const filteredMetersList = meters
                      .filter((m) => {
                        if (meterStatusFilter !== 'all' && m.status !== meterStatusFilter) {
                          return false;
                        }
                        const linkedConsumer = resolveLinkedConsumerForMeter(m, consumers);
                        const linkedReq = resolveInstallationRequestForMeter(m, installationRequests);
                        return smartMatch(meterSearch, [
                          isPendingMeterTag(m.meterNumber) ? 'Pending in Consumers' : m.meterNumber,
                          m.serialNumber,
                          m.brand,
                          m.linkedAccountNumber || linkedConsumer?.accountNumber,
                          m.installationDate,
                          m.status,
                          formatMeterStatusLabel(m.status),
                          m.remarks,
                          linkedConsumer?.name || linkedReq?.consumerName,
                          linkedConsumer?.barangay || linkedReq?.barangay,
                          linkedReq?.applicationNumber,
                          linkedConsumer?.consumerType,
                          formatOdometerReading(m.lastReadingValue ?? linkedConsumer?.currentReading ?? linkedConsumer?.previousReading ?? 0)
                        ]);
                      })
                      .sort(compareMetersCanonical);
                    const safeMeterPage = Math.min(meterPage, Math.max(1, Math.ceil(filteredMetersList.length / 10)));
                    const paginatedMeters = filteredMetersList.slice((safeMeterPage - 1) * 10, safeMeterPage * 10);

                    return (
                      <>
                        <div className="bg-slate-900 border border-slate-800 p-4 rounded-2xl shadow-xl flex flex-col sm:flex-row items-center gap-3">
                          <div className="flex-1 w-full">
                            <SmartSearchBar
                              variant="dark"
                              value={meterSearch}
                              onChange={setMeterSearch}
                              resultCount={filteredMetersList.length}
                              totalCount={meters.length}
                              placeholder="Smart search Water Meter ID, meter tag #, brand, linked account #, consumer name, status, or remarks..."
                              id="admin-meters-smart-search"
                            />
                          </div>

                          <div className="flex items-center gap-2 w-full sm:w-auto">
                            <select
                              value={meterStatusFilter}
                              onChange={(e) => setMeterStatusFilter(e.target.value as any)}
                              className="min-h-[42px] bg-slate-950 border border-slate-800 text-slate-200 rounded-xl px-3 py-2 text-xs font-bold focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 cursor-pointer w-full sm:w-auto"
                            >
                              <option value="all">All Meter Statuses</option>
                              <option value="active">Active Only</option>
                              <option value="unassigned">Pending Consumer IDs (Unassigned)</option>
                              <option value="inactive">Inactive Only</option>
                              <option value="damaged">Damaged Only</option>
                              <option value="maintenance">Under Maintenance Only</option>
                            </select>

                            {(meterSearch || meterStatusFilter !== 'all') && (
                              <button
                                type="button"
                                onClick={() => {
                                  setMeterSearch('');
                                  setMeterStatusFilter('all');
                                }}
                                className="min-h-[42px] px-3 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs rounded-xl transition cursor-pointer whitespace-nowrap shrink-0 border border-slate-700"
                              >
                                Reset
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
                        <div className="overflow-x-auto">
                          <table className="w-full text-xs text-left border-collapse">
                            <thead className="bg-slate-950 text-slate-300 font-bold uppercase text-[11px] tracking-wider border-b border-slate-800">
                              <tr>
                                <th className="px-4 py-3.5 whitespace-nowrap">Meter Tag #</th>
                                <th className="px-4 py-3.5 whitespace-nowrap">Water Meter ID / Serial #</th>
                                <th className="px-4 py-3.5 min-w-[150px]">Brand / Manufacturer</th>
                                <th className="px-4 py-3.5 whitespace-nowrap">Installation Date</th>
                                <th className="px-4 py-3.5 min-w-[185px]">Linked Consumer Account</th>
                                <th className="px-4 py-3.5 whitespace-nowrap text-center min-w-[160px]">Operational Status</th>
                                <th className="px-4 py-3.5 whitespace-nowrap text-right min-w-[175px]">Actions</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-800/80 text-slate-200 font-medium bg-slate-900">
                              {filteredMetersList.length === 0 ? (
                                <tr>
                                  <td colSpan={7} className="px-6 py-12 text-center text-slate-500 text-xs">
                                    No water meters found matching your filter criteria.
                                  </td>
                                </tr>
                              ) : (
                                paginatedMeters.map((m, mIdx) => {
                                  const linkedConsumer = resolveLinkedConsumerForMeter(m, consumers);
                                  const linkedInstallReq = resolveInstallationRequestForMeter(m, installationRequests);
                                  const rawDisplayAccount = m.linkedAccountNumber || linkedConsumer?.accountNumber;
                                  const displayAccountNumber = isRealIssuedAccountNumber(rawDisplayAccount) ? rawDisplayAccount : undefined;
                                  const isTagPending = isPendingMeterTag(m.meterNumber);
                                  const statusNorm = normalizeMeterStatus(m.status);
                                  const statusLabel = formatMeterStatusLabel(statusNorm);
                                  return (
                                    <tr
                                      key={`meter-inv-${m.meterNumber || m.serialNumber || mIdx}`}
                                      onClick={() => setViewingMeterDetailModal(m)}
                                      title="Click row to view complete water meter & linked account details"
                                      className="hover:bg-slate-800/70 transition-colors cursor-pointer"
                                    >
                                      {/* Meter Tag # */}
                                      <td className="px-4 py-3.5 whitespace-nowrap">
                                        {isTagPending ? (
                                          <span className="text-[10px] font-bold text-amber-300 bg-amber-950/60 px-2 py-0.5 rounded border border-amber-800/60 inline-block">
                                            Pending in Consumers
                                          </span>
                                        ) : (
                                          <div className="flex items-center gap-1.5 font-mono tabular-nums text-white font-black text-xs">
                                            <Tag className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                                            <span>{m.meterNumber}</span>
                                          </div>
                                        )}
                                      </td>

                                      {/* Physical Water Meter ID / Serial # (Restricted strictly to Water Meters module) */}
                                      <td className="px-4 py-3.5 whitespace-nowrap">
                                        {m.serialNumber ? (
                                          <span className="font-mono tabular-nums text-xs font-bold text-indigo-300">
                                            {m.serialNumber}
                                          </span>
                                        ) : (
                                          <span className="text-[11px] text-slate-500 font-mono">—</span>
                                        )}
                                      </td>

                                      {/* Brand */}
                                      <td className="px-4 py-3.5">
                                        <span className="font-bold text-slate-200 text-xs block">{m.brand}</span>
                                        <span className="text-[10px] text-slate-400">
                                          {m.size ? `${m.size} · ` : ''}Mechanical Meter
                                        </span>
                                      </td>

                                      {/* Date */}
                                      <td className="px-4 py-3.5 font-mono tabular-nums text-slate-400 whitespace-nowrap text-xs">
                                        {m.installationDate || 'N/A'}
                                      </td>

                                      {/* Linked Consumer */}
                                      <td className="px-4 py-3.5">
                                        {displayAccountNumber ? (
                                          <div className="flex flex-col gap-0.5">
                                            <div className="flex items-center gap-1.5">
                                              <span className="font-mono tabular-nums font-bold text-sky-400 text-xs">#{displayAccountNumber}</span>
                                              {linkedConsumer?.consumerType && (
                                                <span className="px-1.5 py-0.2 bg-slate-800 text-slate-300 rounded text-[9px] font-sans border border-slate-700">
                                                  {linkedConsumer.consumerType}
                                                </span>
                                              )}
                                            </div>
                                            <span className="text-white font-semibold text-[11px] truncate max-w-[190px]" title={linkedConsumer?.name}>
                                              {linkedConsumer?.name || 'Consumer Assigned'}
                                            </span>
                                          </div>
                                        ) : linkedInstallReq ? (
                                          <div className="flex flex-col gap-0.5">
                                            <span className="text-[10px] font-bold text-amber-300 bg-amber-950/50 px-2 py-0.5 rounded border border-amber-800/60 w-fit">
                                              Pending Consumer IDs
                                            </span>
                                            <span className="text-slate-200 font-semibold text-[11px] truncate max-w-[190px]" title={linkedInstallReq.consumerName}>
                                              {linkedInstallReq.consumerName}
                                            </span>
                                          </div>
                                        ) : (
                                          <span className="text-[10px] font-bold text-slate-400 bg-slate-950 px-2 py-0.5 rounded border border-slate-800 inline-block">
                                            UNASSIGNED
                                          </span>
                                        )}
                                      </td>

                                      {/* Status & Remarks Preview */}
                                      <td className="px-4 py-3.5 text-center">
                                        <div className="inline-flex flex-col items-center gap-1">
                                          <span className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider border shadow-2xs inline-flex items-center gap-1 whitespace-nowrap ${
                                            statusNorm === 'active'
                                              ? 'bg-emerald-950/80 text-emerald-300 border-emerald-800/80'
                                              : statusNorm === 'damaged'
                                              ? 'bg-rose-950/80 text-rose-300 border-rose-800/80'
                                              : statusNorm === 'maintenance'
                                              ? 'bg-amber-950/80 text-amber-300 border-amber-800/80'
                                              : 'bg-slate-800 text-slate-300 border-slate-700'
                                          }`}>
                                            {statusNorm === 'active' ? (
                                              <CheckCircle className="w-3 h-3 shrink-0" />
                                            ) : statusNorm === 'damaged' ? (
                                              <AlertTriangle className="w-3 h-3 shrink-0" />
                                            ) : statusNorm === 'maintenance' ? (
                                              <Wrench className="w-3 h-3 shrink-0" />
                                            ) : (
                                              <XCircle className="w-3 h-3 shrink-0" />
                                            )}
                                            <span>{statusLabel}</span>
                                          </span>
                                          {m.remarks && (
                                            <span
                                              className="text-[10px] text-slate-400 max-w-[170px] truncate block"
                                              title={m.remarks}
                                            >
                                              Note: {m.remarks}
                                            </span>
                                          )}
                                        </div>
                                      </td>

                                      {/* Actions */}
                                      <td className="px-4 py-3.5 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                                        <div className="flex items-center justify-end gap-1.5">
                                          <button
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              openMeterEditModal(m);
                                            }}
                                            className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-sky-300 border border-slate-700 rounded-lg text-xs font-bold transition cursor-pointer inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                                            title="Update Water Meter Status & Notify Consumer"
                                          >
                                            <Edit3 className="w-3.5 h-3.5" />
                                            <span>Update Status</span>
                                          </button>
                                          <button
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              handleDeleteMeter(m);
                                            }}
                                            className="px-2.5 py-1.5 bg-rose-950/60 hover:bg-rose-900/80 text-rose-300 border border-rose-800/60 rounded-lg text-xs font-bold transition cursor-pointer inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                                            title="Deregister Meter"
                                          >
                                            <Trash2 className="w-3.5 h-3.5" />
                                            <span>Delete</span>
                                          </button>
                                        </div>
                                      </td>
                                    </tr>
                                  );
                                })
                              )}
                            </tbody>
                          </table>
                        </div>
                        <TablePagination
                          currentPage={safeMeterPage}
                          totalItems={filteredMetersList.length}
                          pageSize={10}
                          onPageChange={setMeterPage}
                          itemName="water meters"
                        />
                      </div>
                      </>
                    );
                  })()}
                </>
              )}
            </div>
          )}

          {/* 5. READING MONITORING MODULE */}
          {activeTab === 'readings' && (
            <div className="space-y-6 animate-fade-in" id="readings-tab">
              
              {/* Readings Control Header */}
              <div className="bg-white border border-slate-200 rounded-3xl p-6 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="flex items-center space-x-3.5">
                  <div className="p-3 bg-blue-50 text-blue-600 rounded-2xl border border-blue-100">
                    <Activity className="h-6 w-6" />
                  </div>
                  <div>
                    <h3 className="text-base font-extrabold text-slate-900 tracking-tight">Field Meter Readings & Telemetry Desk</h3>
                    <p className="text-xs text-slate-500 mt-0.5">Real-time inspection and telemetry of field meter readings submitted by mobile inspectors</p>
                  </div>
                </div>

                <div className="flex items-center space-x-2.5">
                  <button 
                    type="button"
                    onClick={() => {
                      setActiveTab('settings');
                      setSettingsSubTab('tariff');
                    }}
                    className="px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold transition flex items-center space-x-2 shadow-xs cursor-pointer"
                    title="Set or change water rate price hikes on meter readings"
                  >
                    <TrendingUp className="h-4 w-4 text-emerald-400" />
                    <span>Adjust Reading Price Hike</span>
                  </button>
                </div>
              </div>

              {/* Readings Summary & Quick Filter Chips */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <button
                  type="button"
                  onClick={() => setReadingsStatusFilter('all')}
                  className={`p-3.5 rounded-2xl border text-left transition cursor-pointer ${
                    readingsStatusFilter === 'all'
                      ? 'bg-blue-50 border-blue-300 ring-2 ring-blue-500/20 shadow-xs'
                      : 'bg-white border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block">Total Readings</span>
                  <span className="text-xl sm:text-2xl font-black text-slate-900">{readings.length}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setReadingsStatusFilter('verified')}
                  className={`p-3.5 rounded-2xl border text-left transition cursor-pointer ${
                    readingsStatusFilter === 'verified'
                      ? 'bg-emerald-50 border-emerald-300 ring-2 ring-emerald-500/20 shadow-xs'
                      : 'bg-white border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 block">Verified / Approved</span>
                  <span className="text-xl sm:text-2xl font-black text-emerald-900">{readings.filter(r => r.status === 'verified').length}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setReadingsStatusFilter('pending')}
                  className={`p-3.5 rounded-2xl border text-left transition cursor-pointer ${
                    readingsStatusFilter === 'pending'
                      ? 'bg-amber-50 border-amber-300 ring-2 ring-amber-500/20 shadow-xs'
                      : 'bg-white border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <span className="text-[11px] font-bold uppercase tracking-wider text-amber-700 block">Pending Review</span>
                  <span className="text-xl sm:text-2xl font-black text-amber-900">{readings.filter(r => r.status === 'pending').length}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setReadingsStatusFilter('flagged_abnormal')}
                  className={`p-3.5 rounded-2xl border text-left transition cursor-pointer ${
                    readingsStatusFilter === 'flagged_abnormal'
                      ? 'bg-rose-50 border-rose-300 ring-2 ring-rose-500/20 shadow-xs'
                      : 'bg-white border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <span className="text-[11px] font-bold uppercase tracking-wider text-rose-700 block">High Usage Alerts (20+ m³)</span>
                  <span className="text-xl sm:text-2xl font-black text-rose-900">{readings.filter(r => r.status === 'flagged_abnormal' || r.consumption >= 20).length}</span>
                </button>
              </div>

              {/* Search and Filters Bar & Readings Table */}
              {(() => {
                const filteredReadingsList = readings
                  .filter((r) => {
                    if (readingsStatusFilter === 'verified' && r.status !== 'verified') return false;
                    if (readingsStatusFilter === 'pending' && r.status !== 'pending') return false;
                    if (readingsStatusFilter === 'flagged_abnormal' && r.status !== 'flagged_abnormal' && r.consumption < 20) return false;

                    return smartMatch(readingsSearch, [
                      r.id,
                      r.consumerName,
                      r.accountNumber,
                      r.meterNumber,
                      r.billingPeriod,
                      r.readingDate,
                      r.meterReaderName,
                      r.route,
                      r.status,
                      r.notes,
                      `${r.consumption} m3`,
                      formatOdometerReading(r.previousReading),
                      formatOdometerReading(r.presentReading ?? r.currentReading)
                    ]);
                  })
                  .sort(compareReadingsCanonical);
                const safeReadingsPage = Math.min(readingsPage, Math.max(1, Math.ceil(filteredReadingsList.length / 10)));
                const paginatedReadings = filteredReadingsList.slice((safeReadingsPage - 1) * 10, safeReadingsPage * 10);

                return (
                  <>
                    <div className="bg-white border border-slate-200 p-4 rounded-2xl shadow-xs flex flex-col sm:flex-row items-center gap-3">
                      <div className="flex-1 w-full">
                        <SmartSearchBar
                          variant="light"
                          value={readingsSearch}
                          onChange={setReadingsSearch}
                          resultCount={filteredReadingsList.length}
                          totalCount={readings.length}
                          placeholder="Smart search Tx ID, consumer name, account #, meter #, period, reader, or route..."
                          id="admin-readings-smart-search"
                        />
                      </div>

                      <div className="flex items-center gap-2 w-full sm:w-auto">
                        <select
                          value={readingsStatusFilter}
                          onChange={(e) => setReadingsStatusFilter(e.target.value as any)}
                          className="min-h-[42px] bg-slate-50 border border-slate-200 text-slate-700 rounded-xl px-3 py-2 text-xs font-bold focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 cursor-pointer w-full sm:w-auto"
                        >
                          <option value="all">All Statuses</option>
                          <option value="verified">Approved Only</option>
                          <option value="pending">Pending Only</option>
                          <option value="flagged_abnormal">Flagged Anomalies</option>
                        </select>

                        {(readingsSearch || readingsStatusFilter !== 'all') && (
                          <button
                            type="button"
                            onClick={() => {
                              setReadingsSearch('');
                              setReadingsStatusFilter('all');
                            }}
                            className="min-h-[42px] px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-xl transition cursor-pointer whitespace-nowrap shrink-0"
                          >
                            Reset
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs text-left border-collapse">
                        <thead className="bg-slate-950 text-slate-300 font-bold uppercase text-[11px] tracking-wider border-b border-slate-800">
                          <tr>
                            <th className="px-4 py-3.5 whitespace-nowrap">Tx ID</th>
                            <th className="px-4 py-3.5 min-w-[200px]">Consumer & Account</th>
                            <th className="px-4 py-3.5 whitespace-nowrap">Period</th>
                            <th className="px-4 py-3.5 whitespace-nowrap">Odometer Dial (Prev → Curr)</th>
                            <th className="px-4 py-3.5 min-w-[170px]">Telemetry & Verification</th>
                            <th className="px-4 py-3.5 whitespace-nowrap">Consumption</th>
                            <th className="px-4 py-3.5 whitespace-nowrap text-center">Status</th>
                            <th className="px-4 py-3.5 whitespace-nowrap text-right min-w-[150px]">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/80 text-slate-200 bg-slate-900">
                          {filteredReadingsList.length === 0 ? (
                            <tr>
                              <td colSpan={8} className="px-6 py-12 text-center text-slate-500 text-xs">
                                No meter readings found matching your filter criteria.
                              </td>
                            </tr>
                          ) : (
                            paginatedReadings.map((r, rIdx) => {
                              const isAbnormal = r.consumption >= 20 || r.status === 'flagged_abnormal';
                              const resolvedClassification = r.classification || 'Residential';
                              return (
                                <tr
                                  key={`board-reading-${r.id || rIdx}`}
                                  onClick={() => setViewingReadingDetailModal(r)}
                                  title="Click row to view complete meter reading & telemetry details"
                                  className={`hover:bg-slate-800/70 transition-colors cursor-pointer ${
                                    isAbnormal && r.status !== 'verified' ? 'bg-rose-950/25' : ''
                                  }`}
                                >
                                  {/* Tx ID */}
                                  <td className="px-4 py-3.5 font-mono font-bold text-slate-400 text-[11px] whitespace-nowrap">
                                    {r.id}
                                  </td>

                                  {/* Consumer & Account */}
                                  <td className="px-4 py-3.5">
                                    <div className="flex flex-col gap-1">
                                      <div className="flex items-center gap-1.5 flex-wrap">
                                        <span className="font-bold text-white text-xs">{r.consumerName}</span>
                                        <span
                                          className={`text-[9px] font-black uppercase px-2 py-0.5 rounded border tracking-wider shrink-0 ${
                                            resolvedClassification === 'Commercial'
                                              ? 'bg-purple-950/80 text-purple-300 border-purple-800/80'
                                              : 'bg-blue-950/80 text-blue-300 border-blue-800/80'
                                          }`}
                                        >
                                          {resolvedClassification}
                                        </span>
                                      </div>
                                      <div className="flex items-center gap-2 text-[10px] text-slate-400 font-mono flex-wrap">
                                        <span>Acc: <strong className="text-sky-400 font-bold">{r.accountNumber}</strong></span>
                                        <span>•</span>
                                        <span>Meter: <strong className="text-slate-300 font-bold">{r.meterNumber}</strong></span>
                                      </div>
                                    </div>
                                  </td>

                                  {/* Billing Period */}
                                  <td className="px-4 py-3.5 text-slate-300 font-semibold whitespace-nowrap text-xs">
                                    {r.billingPeriod}
                                  </td>

                                  {/* 5-Digit Odometer Dial Readings */}
                                  <td className="px-4 py-3.5 font-mono tabular-nums whitespace-nowrap">
                                    <span className="text-slate-400 text-xs">{formatOdometerReading(r.previousReading)}</span>
                                    <span className="text-slate-500 mx-1 font-sans">→</span>
                                    <span className="font-black text-white text-xs">{formatOdometerReading(r.presentReading ?? r.currentReading)}</span>
                                  </td>

                                  {/* Telemetry (GPS / Photo) */}
                                  <td className="px-4 py-3.5">
                                    <div className="flex flex-col gap-1.5">
                                      {r.gpsLocation ? (
                                        <div className="flex items-center text-[10px] font-sans text-slate-300 font-medium">
                                          <MapPin className="h-3 w-3 text-rose-400 mr-1 shrink-0" />
                                          <span className="truncate max-w-[140px]" title={r.gpsLocation}>{r.gpsLocation}</span>
                                        </div>
                                      ) : (
                                        <span className="text-[10px] text-slate-500 italic">No GPS</span>
                                      )}
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setSelectedPhotoUrl(
                                            r.meterImageUrl ||
                                              'https://images.unsplash.com/photo-1585314062340-f1a5a7c9328d?q=80&w=300&auto=format&fit=crop'
                                          );
                                          setSelectedPhotoAccount(r.accountNumber);
                                        }}
                                        className="inline-flex items-center gap-1 px-2 py-1 bg-slate-800 hover:bg-slate-700 text-sky-300 border border-slate-700 rounded-lg text-[10px] font-bold transition uppercase tracking-wider w-fit cursor-pointer"
                                      >
                                        <Camera className="h-3 w-3 shrink-0 text-sky-400" />
                                        <span>Dial Photo</span>
                                      </button>
                                    </div>
                                  </td>

                                  {/* Consumption */}
                                  <td className="px-4 py-3.5 whitespace-nowrap">
                                    <div className="flex flex-col gap-0.5">
                                      <span
                                        className={`font-mono font-black text-xs ${
                                          isAbnormal ? 'text-rose-400' : 'text-emerald-400'
                                        }`}
                                      >
                                        {r.consumption} m³
                                      </span>
                                      {isAbnormal && (
                                        <span className="bg-rose-950/80 border border-rose-800/80 text-rose-300 text-[8px] font-black uppercase px-1.5 py-0.5 rounded tracking-wide inline-flex items-center gap-0.5 w-fit">
                                          <AlertTriangle className="h-2.5 w-2.5 shrink-0" />
                                          <span>High Usage</span>
                                        </span>
                                      )}
                                    </div>
                                  </td>

                                  {/* Status */}
                                  <td className="px-4 py-3.5 whitespace-nowrap text-center">
                                    <span
                                      className={`inline-flex items-center px-2 py-0.5 rounded-lg text-[10px] font-black uppercase tracking-wider border shadow-2xs ${
                                        r.status === 'verified'
                                          ? 'bg-emerald-950/80 text-emerald-300 border-emerald-800/80'
                                          : r.status === 'flagged_abnormal'
                                          ? 'bg-rose-950/80 text-rose-300 border-rose-800/80'
                                          : 'bg-amber-950/80 text-amber-300 border-amber-800/80'
                                      }`}
                                    >
                                      {r.status === 'flagged_abnormal' ? 'ANOMALY' : r.status}
                                    </span>
                                  </td>

                                  {/* Actions */}
                                  <td className="px-4 py-3.5 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                                    <div className="flex items-center justify-end gap-1.5">
                                      {r.status === 'pending' || r.status === 'flagged_abnormal' ? (
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            handleVerifyReading(r.id, 'verified');
                                          }}
                                          className="px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white font-black text-[11px] uppercase rounded-lg transition inline-flex items-center gap-1 shadow-xs cursor-pointer tracking-wider active:scale-95 shrink-0"
                                          id={`approve-read-btn-${r.id}`}
                                          title="Approve Reading"
                                        >
                                          <CheckCircle className="h-3.5 w-3.5 shrink-0" />
                                          <span>Approve</span>
                                        </button>
                                      ) : isOfficialBillIssued(r) ? (
                                        <span className="text-[10px] text-emerald-300 font-bold bg-emerald-950/80 px-2 py-1 rounded-lg border border-emerald-800/80 inline-flex items-center gap-1 shrink-0">
                                          <Check className="h-3 w-3 text-emerald-400 shrink-0" />
                                          <span>Billed</span>
                                        </span>
                                      ) : (
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            handleIssueBillings([r]);
                                          }}
                                          className="px-2.5 py-1.5 bg-blue-600 hover:bg-blue-500 text-white font-black text-[11px] uppercase rounded-lg transition inline-flex items-center gap-1 shadow-xs cursor-pointer tracking-wider shrink-0"
                                          title="Generate & Issue Official Consumer Billing Statement"
                                        >
                                          <ReceiptText className="h-3.5 w-3.5 shrink-0" />
                                          <span>Issue Bill</span>
                                        </button>
                                      )}
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          handleDeleteReading(r.id);
                                        }}
                                        className="px-2.5 py-1.5 bg-rose-950/60 hover:bg-rose-900/80 text-rose-300 border border-rose-800/60 font-bold text-[11px] rounded-lg transition inline-flex items-center cursor-pointer shrink-0"
                                        title="Void / Delete Reading"
                                      >
                                        Delete
                                      </button>
                                    </div>
                                  </td>
                                </tr>
                              );
                            })
                          )}
                        </tbody>
                      </table>
                    </div>
                    <TablePagination
                      currentPage={safeReadingsPage}
                      totalItems={filteredReadingsList.length}
                      pageSize={10}
                      onPageChange={setReadingsPage}
                      itemName="meter readings"
                    />
                  </div>
                </>
                );
              })()}
            </div>
          )}

          {/* 8. PUBLIC ANNOUNCEMENTS & CUSTOMER SERVICE MODULE */}
          {activeTab === 'announcements' && (
            <div className="space-y-6 animate-fade-in" id="announcements-tab">
              {/* Header & Sub-tab Switcher */}
              <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h3 className="text-base font-bold text-slate-900 tracking-tight">
                    {announcementsSubTab === 'customer_service' ? 'Customer Service & Inquiries Desk' : 'Public Advisories & Bulletin Announcements'}
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {announcementsSubTab === 'customer_service' 
                      ? 'Review and respond to consumer service requests, water leak tickets, and emergency inquiries.' 
                      : 'Publish emergency maintenance schedules, water disruption notices, and municipal advisories.'}
                  </p>
                </div>

                <div className="flex items-center space-x-2 bg-slate-100 p-1 rounded-xl shrink-0">
                  <button
                    type="button"
                    onClick={() => handleAnnouncementsSubTabChange('bulletin')}
                    className={`px-4 py-2 rounded-lg text-xs font-bold transition flex items-center space-x-2 cursor-pointer ${
                      announcementsSubTab === 'bulletin'
                        ? 'bg-white text-blue-600 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <BookOpen className="h-3.5 w-3.5" />
                    <span>Advisories Bulletin</span>
                    <span className="text-[10px] px-1.5 py-0.2 bg-slate-200 text-slate-700 rounded-full font-mono font-bold">
                      {announcements.length}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleAnnouncementsSubTabChange('customer_service')}
                    className={`px-4 py-2 rounded-lg text-xs font-bold transition flex items-center space-x-2 cursor-pointer ${
                      announcementsSubTab === 'customer_service'
                        ? 'bg-white text-blue-600 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <MessageSquare className="h-3.5 w-3.5 text-rose-500" />
                    <span>Customer Service</span>
                    {pendingReportsCount > 0 ? (
                      <span className="text-[10px] px-1.5 py-0.2 bg-rose-500 text-white rounded-full font-mono font-black shadow-2xs">
                        {pendingReportsCount}
                      </span>
                    ) : (
                      <span className="text-[10px] px-1.5 py-0.2 bg-slate-200 text-slate-700 rounded-full font-mono font-bold">
                        {reports.length}
                      </span>
                    )}
                  </button>
                </div>
              </div>

              {/* Sub-tab A: Public Advisories Bulletin */}
              {announcementsSubTab === 'bulletin' && (
                <div className="space-y-6 animate-fade-in">
                  <div className="flex flex-col sm:flex-row justify-between items-stretch sm:items-center gap-3">
                    <div className="flex-1 sm:max-w-lg">
                      <SmartSearchBar
                        variant="light"
                        value={announcementSearch}
                        onChange={setAnnouncementSearch}
                        resultCount={announcements.filter(ann => smartMatch(announcementSearch, [ann.title, ann.content, ann.category, ann.date, ann.postedBy])).length}
                        totalCount={announcements.length}
                        placeholder="Smart search public advisories by title, category, content, date, or author..."
                        id="admin-announcements-smart-search"
                      />
                    </div>
                    
                    <button
                      onClick={() => setShowAddAnnouncement(!showAddAnnouncement)}
                      className="px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl text-xs uppercase tracking-wider transition flex items-center justify-center space-x-2 cursor-pointer shadow-xs shrink-0"
                    >
                      <Plus className="h-4.5 w-4.5" />
                      <span>Publish Advisory Notice</span>
                    </button>
                  </div>

                  {/* Add Announcement Form */}
                  {showAddAnnouncement && (
                    <form onSubmit={handleCreateAnnouncement} className="bg-white border border-slate-200 p-6 rounded-2xl shadow-lg space-y-4 max-w-2xl">
                      <h4 className="text-sm font-bold uppercase text-slate-850">Publish Advisory Bulletin specs</h4>
                      <div className="space-y-4">
                        <div>
                          <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Notice Title</label>
                          <input 
                            type="text" 
                            required
                            placeholder="e.g. Pipeline Disruption Natumolan Station"
                            value={newAnnouncement.title}
                            onChange={(e) => setNewAnnouncement({ ...newAnnouncement, title: e.target.value })}
                            className="w-full bg-slate-50 border border-slate-200 rounded-lg py-2 px-3 text-xs"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Notice Category</label>
                          <select
                            value={newAnnouncement.category}
                            onChange={(e: any) => setNewAnnouncement({ ...newAnnouncement, category: e.target.value })}
                            className="bg-slate-50 border border-slate-200 rounded-lg py-2.5 px-3 text-xs font-bold text-slate-700"
                          >
                            <option value="disruption">Service Disruption / Interruption</option>
                            <option value="maintenance">Preventive Maintenance</option>
                            <option value="event">Community Event</option>
                            <option value="info">General Info Announcement</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Notice Content Context</label>
                          <textarea 
                            rows={4}
                            required
                            placeholder="Tell the water consumers about this schedule..."
                            value={newAnnouncement.content}
                            onChange={(e) => setNewAnnouncement({ ...newAnnouncement, content: e.target.value })}
                            className="w-full bg-slate-50 border border-slate-200 rounded-lg py-2 px-3 text-xs"
                          ></textarea>
                        </div>
                      </div>
                      <div className="flex justify-end space-x-2 pt-2 border-t border-slate-100">
                        <button 
                          type="button" 
                          onClick={() => setShowAddAnnouncement(false)} 
                          className="px-4.5 py-2 bg-slate-100 border border-slate-200 rounded-lg text-xs font-bold text-slate-705 cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button 
                          type="submit" 
                          className="px-4.5 py-2 bg-blue-600 text-white rounded-lg text-xs font-bold cursor-pointer"
                        >
                          Publish Advisory
                        </button>
                      </div>
                    </form>
                  )}

                  {/* Announcements list */}
                  <div className="space-y-4">
                    {announcements
                      .filter(ann => smartMatch(announcementSearch, [ann.title, ann.content, ann.category, ann.date, ann.postedBy]))
                      .sort(compareAnnouncementsCanonical)
                      .map((ann, aIdx) => (
                      <div
                        key={`ann-card-${ann.id || aIdx}`}
                        onClick={() => setViewingAnnouncementModal(ann)}
                        title="Click advisory card to view complete announcement details"
                        className="bg-white border border-slate-200 hover:border-blue-400 rounded-2xl p-6 shadow-sm hover:shadow-md transition flex flex-col justify-between cursor-pointer"
                      >
                        <div>
                          <div className="flex justify-between items-center text-xs font-bold mb-2">
                            <span className="text-blue-600 bg-blue-50 border border-blue-105 px-2 py-0.5 rounded text-[10px] uppercase">{ann.category}</span>
                            <span className="text-slate-400">{ann.date}</span>
                          </div>
                          <h4 className="text-base font-extrabold text-slate-900">{ann.title}</h4>
                          <p className="text-xs text-slate-600 mt-2 leading-relaxed">{ann.content}</p>
                        </div>
                        <div className="pt-3 border-t border-slate-50 mt-4 flex justify-between items-center text-[10px] uppercase font-bold text-slate-400">
                          <span>Posted by: {ann.postedBy}</span>
                          <div className="flex items-center space-x-3" onClick={(e) => e.stopPropagation()}>
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                setEditingAnnouncementModal({ ...ann });
                              }}
                              className="text-blue-600 hover:underline cursor-pointer"
                            >
                              Edit
                            </button>
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDeleteAnnouncement(ann);
                              }}
                              className="text-rose-600 hover:underline cursor-pointer"
                            >
                              Delete
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Sub-tab B: Customer Service Inquiries */}
              {announcementsSubTab === 'customer_service' && (
                <div className="animate-fade-in">
                  <ConsumerReportsManager
                    currentUser={currentUser}
                    reports={reports}
                    barangays={barangayList}
                    onRefreshReports={syncAdminReportsLive}
                    selectedReportId={selectedAdminReportId}
                    onClearSelectedReport={() => setSelectedAdminReportId(null)}
                  />
                </div>
              )}
            </div>
          )}

          {/* 5. BILLS MODULE */}
          {activeTab === 'bills' && (
            <div className="w-full min-w-0 space-y-6 animate-fade-in" id="bills-tab">
              {/* Security & Separation of Duties Audit Notice */}
              <div className="bg-slate-900 border border-amber-500/40 p-5 rounded-2xl shadow-sm flex flex-col md:flex-row items-start md:items-center justify-between gap-4 text-white">
                <div className="flex items-start gap-3.5 min-w-0">
                  <div className="p-2.5 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-400 shrink-0 mt-0.5">
                    <ShieldCheck className="h-5 w-5" />
                  </div>
                  <div className="min-w-0 space-y-1">
                    <p className="text-xs font-semibold text-amber-300">Billing Audit Policy</p>
                    <h4 className="text-sm sm:text-base font-bold text-white leading-snug">Strict Audit &amp; Immutable Records Notice</h4>
                    <p className="text-[13px] text-slate-300 leading-relaxed">
                      Bills in this ledger are immutable financial records. Direct payment collection or amount editing is disabled here. To collect payments, open the{' '}
                      <button onClick={() => setActiveTab('payments')} className="underline font-semibold text-emerald-400 hover:text-emerald-300 cursor-pointer">
                        Process Payment (Cashier Counter)
                      </button>{' '}
                      module.
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => setActiveTab('payments')}
                  className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs rounded-xl transition shrink-0 flex items-center gap-2 cursor-pointer shadow-sm whitespace-nowrap"
                >
                  <CreditCard className="h-4 w-4" />
                  <span>Go to Process Payment</span>
                </button>
              </div>

              {/* Bills Module Summary KPI Header */}
              {(() => {
                const isAdminBillCleared = (r: MeterReading): boolean => {
                  if (r.status === 'cancelled') return false;
                  return getCanonicalBillSettlement(r, r.classification).isPaid;
                };

                const issuedBills = readings.filter(r => isOfficialBillIssued(r)).sort(compareReadingsCanonical);
                const unbilledVerified = readings
                  .filter(r => r.status === 'verified' && !isOfficialBillIssued(r))
                  .sort(compareReadingsCanonical);
                const billedToSettleAll = issuedBills.filter(r => r.status !== 'cancelled' && !isAdminBillCleared(r));
                const clearedHistoryAll = readings
                  .filter(r => (isOfficialBillIssued(r) && isAdminBillCleared(r)) || r.status === 'cancelled')
                  .sort(compareReadingsCanonical);
                const unpaidTotal = Math.round(
                  billedToSettleAll.reduce(
                    (sum, r) => sum + getCanonicalBillSettlement(r, r.classification).remainingBalance,
                    0
                  ) * 100
                ) / 100;

                return (
                  <div className="space-y-5">
                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
                      <button
                        type="button"
                        onClick={() => {
                          setAdminBillsViewTab('billed');
                          setBillStatusFilter('all');
                        }}
                        className={`bg-white border rounded-2xl p-4 shadow-2xs flex items-center justify-between text-left transition cursor-pointer ${
                          adminBillsViewTab === 'billed'
                            ? 'border-amber-400 ring-2 ring-amber-500/20'
                            : 'border-slate-200 hover:border-amber-300'
                        }`}
                      >
                        <div>
                          <p className="text-[11px] font-black uppercase tracking-wider text-amber-700">Billed (To Settle)</p>
                          <p className="text-2xl font-black text-slate-900 font-mono tabular-nums mt-0.5">{billedToSettleAll.length}</p>
                        </div>
                        <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-amber-700">
                          <FileText className="h-5 w-5" />
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setAdminBillsViewTab('history');
                          setBillStatusFilter('all');
                        }}
                        className={`bg-white border rounded-2xl p-4 shadow-2xs flex items-center justify-between text-left transition cursor-pointer ${
                          adminBillsViewTab === 'history'
                            ? 'border-emerald-400 ring-2 ring-emerald-500/20'
                            : 'border-slate-200 hover:border-emerald-300'
                        }`}
                      >
                        <div>
                          <p className="text-[11px] font-black uppercase tracking-wider text-emerald-700">Billing History (Cleared)</p>
                          <p className="text-2xl font-black text-emerald-950 font-mono tabular-nums mt-0.5">{clearedHistoryAll.length}</p>
                        </div>
                        <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-700">
                          <CheckCircle className="h-5 w-5" />
                        </div>
                      </button>

                      <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-2xs flex items-center justify-between">
                        <div>
                          <p className="text-[11px] font-black uppercase tracking-wider text-slate-500">Ready to Bill</p>
                          <p className="text-2xl font-black text-indigo-950 font-mono tabular-nums mt-0.5">{unbilledVerified.length}</p>
                        </div>
                        <div className="p-3 bg-indigo-50 border border-indigo-200 rounded-xl text-indigo-700">
                          <ReceiptText className="h-5 w-5" />
                        </div>
                      </div>

                      <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-2xs flex items-center justify-between">
                        <div>
                          <p className="text-[11px] font-black uppercase tracking-wider text-slate-500">Unsettled Receivables</p>
                          <p className="text-2xl font-black text-amber-950 font-mono tabular-nums mt-0.5">₱{unpaidTotal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</p>
                        </div>
                        <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-amber-700">
                          <CreditCard className="h-5 w-5" />
                        </div>
                      </div>
                    </div>

                    {/* UNBILLED VERIFIED READINGS QUEUE — ADMIN BILLING ISSUANCE TRIGGER */}
                    {unbilledVerified.length > 0 && (
                      <div className="bg-slate-900 border border-indigo-500/40 rounded-2xl p-5 shadow-xl space-y-4 text-slate-100">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-800">
                          <div className="flex items-start space-x-3">
                            <div className="p-2.5 bg-indigo-500/20 border border-indigo-500/30 rounded-xl text-indigo-300 shrink-0">
                              <ReceiptText className="h-5 w-5" />
                            </div>
                            <div>
                              <h4 className="text-sm font-black text-white">
                                Verified Readings Ready for Official Billing ({unbilledVerified.length})
                              </h4>
                              <p className="text-xs text-slate-400 mt-0.5">
                                Consumer receipts and dashboard billing notices remain hidden until you issue their official billing statement below. Click any row to inspect full reading details.
                              </p>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleIssueBillings(unbilledVerified)}
                            className="px-4 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white font-black text-xs uppercase tracking-wider rounded-xl transition flex items-center space-x-2 cursor-pointer shrink-0 shadow-md"
                          >
                            <CheckCheck className="h-4 w-4" />
                            <span>Issue All Pending Billings ({unbilledVerified.length})</span>
                          </button>
                        </div>

                        <div className="w-full overflow-x-auto">
                          <table className="w-full min-w-[920px] table-fixed text-xs text-left border-collapse">
                            <colgroup>
                              <col className="w-[13%]" />
                              <col className="w-[13%]" />
                              <col className="w-[20%]" />
                              <col className="w-[15%]" />
                              <col className="w-[10%]" />
                              <col className="w-[12%]" />
                              <col className="w-[17%]" />
                            </colgroup>
                            <thead className="text-[11px] font-bold uppercase tracking-wider text-slate-400 border-b border-slate-800">
                              <tr>
                                <th className="py-2.5 pr-3.5 whitespace-nowrap">Period</th>
                                <th className="py-2.5 px-3.5 whitespace-nowrap">Account #</th>
                                <th className="py-2.5 px-3.5 whitespace-nowrap">Consumer</th>
                                <th className="py-2.5 px-3.5 whitespace-nowrap">Odometer Dial (Prev → Curr)</th>
                                <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Usage</th>
                                <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Est. Charge</th>
                                <th className="py-2.5 pl-3.5 text-right whitespace-nowrap">Action</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-800/70">
                              {unbilledVerified.map((ur, uIdx) => {
                                const estAmt = calculateCostOf(ur.consumption, ur.classification || 'Residential');
                                return (
                                  <tr
                                    key={`unbilled-row-${ur.id || uIdx}`}
                                    onClick={() => setViewingReadingDetailModal(ur)}
                                    title="Click row to inspect complete verified reading details"
                                    className="hover:bg-slate-800/60 transition-colors cursor-pointer"
                                  >
                                    <td className="py-3 pr-3.5 font-bold text-white truncate" title={ur.billingPeriod}>{ur.billingPeriod}</td>
                                    <td className="py-3 px-3.5 font-mono tabular-nums font-bold text-sky-400 truncate">{ur.accountNumber}</td>
                                    <td className="py-3 px-3.5 font-bold text-slate-200 truncate" title={ur.consumerName}>{ur.consumerName}</td>
                                    <td className="py-3 px-3.5 font-mono tabular-nums text-slate-300 whitespace-nowrap">{formatOdometerReading(ur.previousReading)} → {formatOdometerReading(ur.presentReading ?? ur.currentReading)}</td>
                                    <td className="py-3 px-3.5 text-right font-mono tabular-nums font-black text-cyan-300 whitespace-nowrap">{ur.consumption} m³</td>
                                    <td className="py-3 px-3.5 text-right font-mono tabular-nums font-black text-white whitespace-nowrap">₱{estAmt.toFixed(2)}</td>
                                    <td className="py-3 pl-3.5 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                                      <div className="inline-flex items-center justify-end gap-1.5">
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            openCreateBillModal(ur.accountNumber, ur);
                                          }}
                                          className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-bold text-[11px] rounded-lg transition cursor-pointer shrink-0"
                                        >
                                          Review
                                        </button>
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            handleIssueBillings([ur]);
                                          }}
                                          className="px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white font-black text-[11px] uppercase tracking-wider rounded-lg transition inline-flex items-center space-x-1 cursor-pointer shadow-xs shrink-0"
                                        >
                                          <ReceiptText className="h-3.5 w-3.5 shrink-0" />
                                          <span>Issue Bill</span>
                                        </button>
                                      </div>
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Bills Smart Search, Billed vs Billing History Tabs & Interactive Table */}
              {(() => {
                const isAdminBillCleared = (r: MeterReading): boolean => {
                  if (r.status === 'cancelled') return false;
                  return getCanonicalBillSettlement(r, r.classification).isPaid;
                };

                const verifiedBillsAll = readings
                  .filter(r => isOfficialBillIssued(r) || r.status === 'cancelled')
                  .sort(compareReadingsCanonical);
                // Accounts that still have a bill/balance to settle stay in Billed; cleared monthly accounts move to Billing History
                const billedAccountsToSettle = verifiedBillsAll.filter(
                  r => r.status !== 'cancelled' && !isAdminBillCleared(r)
                );
                const billingHistoryCleared = verifiedBillsAll.filter(
                  r => isAdminBillCleared(r) || r.status === 'cancelled'
                );

                const activeTabPool = adminBillsViewTab === 'billed' ? billedAccountsToSettle : billingHistoryCleared;

                const filteredBills = activeTabPool
                  .filter(r => {
                    const st = getCanonicalBillSettlement(r, r.classification);
                    if (adminBillsViewTab === 'billed') {
                      if (billStatusFilter === 'unpaid') return st.isUnpaid;
                      if (billStatusFilter === 'partial') return st.isPartial;
                      if (billStatusFilter === 'overdue') return Boolean(r.isOverdue);
                      return true;
                    } else {
                      if (billStatusFilter === 'paid') return isAdminBillCleared(r);
                      if (billStatusFilter === 'cancelled') return r.status === 'cancelled';
                      return true;
                    }
                  })
                  .filter(r => {
                    const st = getCanonicalBillSettlement(r, r.classification);
                    return smartMatch(billSearch, [
                      r.accountNumber,
                      r.consumerName,
                      r.meterNumber,
                      r.billingPeriod,
                      r.id,
                      r.orNumber,
                      r.paymentReference,
                      st.paymentStatus,
                      r.classification,
                      `${r.consumption} m3`,
                      st.grossTotal.toFixed(2),
                      st.remainingBalance.toFixed(2),
                      formatOdometerReading(r.previousReading),
                      formatOdometerReading(r.presentReading ?? r.currentReading)
                    ]);
                  })
                  .sort(compareReadingsCanonical);

                const safeBillPage = Math.min(billPage, Math.max(1, Math.ceil(filteredBills.length / 10)));
                const paginatedBills = filteredBills.slice((safeBillPage - 1) * 10, safeBillPage * 10);

                const openBillNoticeModalForRow = (bill: MeterReading) => {
                  const exactAcctOutstanding = computeAccountOutstandingBalance(
                    readings,
                    bill.accountNumber,
                    bill.classification
                  );
                  const matchedCons = consumers.find(c => c.accountNumber === bill.accountNumber);
                  const foundConsumer = matchedCons
                    ? { ...matchedCons, outstandingBalance: exactAcctOutstanding }
                    : {
                        accountNumber: bill.accountNumber,
                        name: bill.consumerName,
                        address: bill.address || 'SIHAYON-LEFT (ZONE-11A)',
                        sitioZone: bill.addressZone || 'ZONE-11A',
                        contactNumber: '+63 917 000 0000',
                        email: 'consumer@tagoloanwater.gov.ph',
                        meterNumber: bill.meterNumber,
                        meterBrand: bill.meterBrand || 'EVER',
                        status: 'active' as const,
                        isRegistered: true,
                        consumerType: (bill.classification || 'Residential') as 'Residential' | 'Commercial',
                        outstandingBalance: exactAcctOutstanding,
                        sequenceNo: bill.sequenceNo || '135',
                      };
                  setSelectedNoticeConsumer(foundConsumer);
                  setSelectedNoticeReading(bill);
                };

                return (
                  <>
                    {/* Billed (Accounts to Settle) vs Billing History (Cleared) Segmented Switcher */}
                    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-2 flex flex-col md:flex-row md:items-center justify-between gap-2 shadow-lg">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setAdminBillsViewTab('billed');
                            setBillStatusFilter('all');
                          }}
                          className={`px-4 py-2.5 rounded-xl text-xs font-bold transition flex items-center gap-2 cursor-pointer whitespace-nowrap shrink-0 ${
                            adminBillsViewTab === 'billed'
                              ? 'bg-amber-500 text-slate-950 shadow-sm'
                              : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                          }`}
                        >
                          <CreditCard className="h-4 w-4 shrink-0" />
                          <span>Billed (Accounts to Settle)</span>
                          <span
                            className={`font-mono tabular-nums text-[11px] font-black px-2 py-0.5 rounded-md ${
                              adminBillsViewTab === 'billed'
                                ? 'bg-slate-950/20 text-slate-950'
                                : 'bg-slate-800 text-amber-300'
                            }`}
                          >
                            {billedAccountsToSettle.length}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setAdminBillsViewTab('history');
                            setBillStatusFilter('all');
                          }}
                          className={`px-4 py-2.5 rounded-xl text-xs font-bold transition flex items-center gap-2 cursor-pointer whitespace-nowrap shrink-0 ${
                            adminBillsViewTab === 'history'
                              ? 'bg-emerald-600 text-white shadow-sm'
                              : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                          }`}
                        >
                          <CheckCircle className="h-4 w-4 shrink-0" />
                          <span>Billing History (Cleared)</span>
                          <span
                            className={`font-mono tabular-nums text-[11px] font-black px-2 py-0.5 rounded-md ${
                              adminBillsViewTab === 'history'
                                ? 'bg-white/20 text-white'
                                : 'bg-slate-800 text-emerald-300'
                            }`}
                          >
                            {billingHistoryCleared.length}
                          </span>
                        </button>
                      </div>

                      <p className="text-[11px] text-slate-400 px-2">
                        {adminBillsViewTab === 'billed'
                          ? 'Accounts with unsettled or partial balances remain here until cleared in full.'
                          : 'Monthly bills cleared in full automatically move into Billing History.'}
                      </p>
                    </div>

                    <div className="bg-white border border-slate-200 rounded-3xl p-4 shadow-sm flex flex-col lg:flex-row justify-between items-stretch lg:items-center gap-4">
                      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 flex-1">
                        <div className="flex-1 sm:max-w-lg">
                          <SmartSearchBar
                            variant="light"
                            value={billSearch}
                            onChange={setBillSearch}
                            resultCount={filteredBills.length}
                            totalCount={activeTabPool.length}
                            placeholder={
                              adminBillsViewTab === 'billed'
                                ? 'Search unsettled bills by account #, consumer name, meter #, period, or amount...'
                                : 'Search billing history by account #, consumer name, OR #, period, or amount...'
                            }
                            id="admin-bills-smart-search"
                          />
                        </div>
                        <select
                          value={billStatusFilter}
                          onChange={(e: any) => setBillStatusFilter(e.target.value)}
                          className="min-h-[42px] bg-slate-50 border border-slate-200 rounded-xl py-2 px-3 text-xs font-black text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500 shadow-2xs shrink-0 cursor-pointer"
                        >
                          {adminBillsViewTab === 'billed' ? (
                            <>
                              <option value="all">All Unsettled ({billedAccountsToSettle.length})</option>
                              <option value="unpaid">Unpaid Only</option>
                              <option value="partial">Partial Balance</option>
                              <option value="overdue">Overdue Only</option>
                            </>
                          ) : (
                            <>
                              <option value="all">All History ({billingHistoryCleared.length})</option>
                              <option value="paid">Cleared / Paid Only</option>
                              <option value="cancelled">Cancelled Only</option>
                            </>
                          )}
                        </select>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => openCreateBillModal()}
                          className="min-h-[42px] px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white font-black rounded-xl text-xs uppercase tracking-wider transition shadow-sm flex items-center space-x-2 cursor-pointer"
                          id="admin-create-issue-bill-btn"
                        >
                          <Plus className="h-4 w-4 text-white" />
                          <span>Create / Issue Billing</span>
                        </button>
                        <button
                          onClick={() => {
                            toast.success('Export Completed', 'TWD Water Bills Ledger exported as PDF/CSV.');
                          }}
                          className="min-h-[42px] px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white font-black rounded-xl text-xs uppercase tracking-wider transition shadow-2xs flex items-center space-x-2 cursor-pointer"
                        >
                          <Download className="h-3.5 w-3.5 text-slate-300" />
                          <span>Export Ledger</span>
                        </button>
                      </div>
                    </div>

                    <div className="w-full min-w-0 bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
                    <div className="w-full overflow-x-auto">
                      <table className="w-full min-w-[1040px] table-fixed text-xs text-left border-collapse">
                        <colgroup>
                          <col className="w-[12%]" />
                          <col className="w-[11%]" />
                          <col className="w-[16%]" />
                          <col className="w-[9%]" />
                          <col className="w-[9%]" />
                          <col className="w-[13%]" />
                          <col className="w-[10%]" />
                          <col className="w-[20%]" />
                        </colgroup>
                        <thead className="bg-slate-950 text-slate-300 font-bold uppercase border-b border-slate-800 text-[11px] select-none tracking-wider">
                          <tr>
                            <th className="px-4 py-3.5 whitespace-nowrap">Billing Period</th>
                            <th className="px-3.5 py-3.5 whitespace-nowrap">Account #</th>
                            <th className="px-3.5 py-3.5 whitespace-nowrap">Consumer Name</th>
                            <th className="px-3.5 py-3.5 whitespace-nowrap">Meter #</th>
                            <th className="px-3.5 py-3.5 whitespace-nowrap text-right">Consumption</th>
                            <th className="px-3.5 py-3.5 whitespace-nowrap text-right">
                              {adminBillsViewTab === 'billed' ? 'Balance to Settle' : 'Settled & OR #'}
                            </th>
                            <th className="px-3 py-3.5 whitespace-nowrap text-center">Status</th>
                            <th className="px-4 py-3.5 whitespace-nowrap text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/80 text-xs font-medium bg-slate-900 text-slate-200">
                          {filteredBills.length === 0 ? (
                            <tr>
                              <td colSpan={8} className="px-6 py-14 text-center text-slate-400 bg-slate-900">
                                <div className="flex flex-col items-center justify-center space-y-2 max-w-md mx-auto">
                                  <FileText className="h-8 w-8 text-slate-500" />
                                  <p className="font-extrabold text-sm text-slate-200">
                                    {adminBillsViewTab === 'billed'
                                      ? 'All billed accounts for this view are settled!'
                                      : 'No cleared billing history records match your filter'}
                                  </p>
                                  <p className="text-xs text-slate-400 font-medium">
                                    {adminBillsViewTab === 'billed'
                                      ? 'Cleared monthly accounts have moved to the Billing History tab.'
                                      : 'Settled monthly bills appear here automatically once paid in full.'}
                                  </p>
                                </div>
                              </td>
                            </tr>
                          ) : (
                            paginatedBills.map((bill, bIdx) => {
                              const settlement = getCanonicalBillSettlement(bill, bill.classification);
                              const accIncMap = computeAccountBillIncrementalMap(readings, bill.accountNumber, bill.classification || 'Residential');
                              const billInc = accIncMap.get(String(bill.id));
                              const cycleGross = billInc
                                ? billInc.ownCycleGross
                                : Math.round((settlement.basicCharge + settlement.franchiseTax) * 100) / 100;
                              const cycleBalanceDue = billInc ? billInc.incrementalRemaining : settlement.remainingBalance;
                              const totalBill = settlement.grossTotal;
                              const paidAmt = billInc ? billInc.paidCredited : settlement.paidAmount;
                              const balanceDue = cycleBalanceDue;
                              const isCleared = bill.status !== 'cancelled' && settlement.isPaid;
                              const isPartial = bill.status !== 'cancelled' && settlement.isPartial;
                              const isCancelled = bill.status === 'cancelled';

                              return (
                                <tr
                                  key={`bill-row-${bill.id || bIdx}`}
                                  onClick={() => openBillNoticeModalForRow(bill)}
                                  title="Click row to view complete Official Water Billing Notice & account statement"
                                  className="hover:bg-slate-800/70 transition-colors bg-slate-900 cursor-pointer"
                                >
                                  <td className="px-4 py-3.5 whitespace-nowrap">
                                    <span className="font-black text-white block truncate" title={bill.billingPeriod || 'Current Period'}>
                                      {bill.billingPeriod || 'Current Period'}
                                    </span>
                                    <span className="text-[10px] font-mono tabular-nums text-slate-400 block truncate">
                                      {adminBillsViewTab === 'history'
                                        ? bill.paymentDate
                                          ? `Cleared ${bill.paymentDate}`
                                          : `Read ${bill.readingDate || 'Recorded'}`
                                        : `Due ${bill.dueDate || '20th of Month'}`}
                                    </span>
                                  </td>
                                  <td className="px-3.5 py-3.5 whitespace-nowrap">
                                    <span className="font-mono tabular-nums font-bold text-sky-400 bg-slate-950 px-2 py-0.5 rounded border border-slate-800 text-xs inline-block max-w-full truncate" title={bill.accountNumber}>
                                      {bill.accountNumber}
                                    </span>
                                  </td>
                                  <td className="px-3.5 py-3.5">
                                    <span className="font-black text-white block truncate" title={bill.consumerName}>
                                      {bill.consumerName}
                                    </span>
                                    <span className="text-[10px] text-slate-400 font-semibold block truncate">
                                      {bill.classification || 'Residential'}
                                    </span>
                                  </td>
                                  <td className="px-3.5 py-3.5 whitespace-nowrap font-mono tabular-nums font-extrabold text-slate-200 text-xs truncate" title={bill.meterNumber}>
                                    {bill.meterNumber}
                                  </td>
                                  <td className="px-3.5 py-3.5 whitespace-nowrap text-right">
                                    <span className="inline-flex items-center justify-end space-x-1 bg-slate-950 text-cyan-300 font-mono tabular-nums font-black text-xs px-2 py-1 rounded-md border border-slate-800 shadow-2xs">
                                      <Droplet className="h-3 w-3 text-cyan-400 shrink-0" />
                                      <span>{bill.consumption} m³</span>
                                    </span>
                                  </td>
                                  <td className="px-3.5 py-3.5 whitespace-nowrap text-right font-mono tabular-nums">
                                    {isCancelled ? (
                                      <div className="flex flex-col items-end">
                                        <span className="line-through text-slate-500 font-bold text-sm">₱{cycleGross.toFixed(2)}</span>
                                        <span className="text-[10px] text-slate-500">Voided</span>
                                      </div>
                                    ) : adminBillsViewTab === 'billed' ? (
                                      <div className="flex flex-col items-end">
                                        <span className="text-amber-300 font-black text-sm">₱{balanceDue.toFixed(2)}</span>
                                        {isPartial ? (
                                          <span className="text-[10px] text-sky-300 truncate max-w-full">
                                            Paid ₱{paidAmt.toFixed(2)} / ₱{cycleGross.toFixed(2)}
                                          </span>
                                        ) : settlement.arrears > 0.01 ? (
                                          <span className="text-[10px] text-slate-400">Stmt w/ Arrears: ₱{totalBill.toFixed(2)}</span>
                                        ) : (
                                          <span className="text-[10px] text-slate-500">Cycle Bill (Basic + 2%)</span>
                                        )}
                                      </div>
                                    ) : (
                                      <div className="flex flex-col items-end">
                                        <span className="text-emerald-300 font-black text-sm">
                                          ₱{(paidAmt > 0 ? paidAmt : cycleGross).toFixed(2)}
                                        </span>
                                        <span className="text-[10px] text-emerald-400/90 font-semibold truncate max-w-full" title={bill.orNumber || bill.paymentReference || 'OR Recorded'}>
                                          {bill.orNumber || bill.paymentReference || 'OR Recorded'}
                                        </span>
                                      </div>
                                    )}
                                  </td>
                                  <td className="px-3 py-3.5 whitespace-nowrap text-center">
                                    <span className={`inline-flex items-center px-2 py-0.5 rounded-lg text-[10px] font-black uppercase border ${
                                      isCancelled
                                        ? 'bg-slate-800 text-slate-300 border-slate-700'
                                        : isCleared
                                        ? 'bg-emerald-950/80 text-emerald-300 border-emerald-800/80'
                                        : isPartial
                                        ? 'bg-sky-950/80 text-sky-300 border-sky-800/80'
                                        : bill.isOverdue
                                        ? 'bg-rose-950/80 text-rose-300 border-rose-800/80'
                                        : 'bg-amber-950/80 text-amber-300 border-amber-800/80'
                                    }`}>
                                      {isCancelled
                                        ? 'CANCELLED'
                                        : isCleared
                                        ? 'CLEARED'
                                        : isPartial
                                        ? 'PARTIAL'
                                        : bill.isOverdue
                                        ? 'OVERDUE'
                                        : 'UNPAID'}
                                    </span>
                                  </td>
                                  <td className="px-4 py-3.5 whitespace-nowrap text-right" onClick={(e) => e.stopPropagation()}>
                                    <div className="inline-flex items-center justify-end gap-1">
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          openBillNoticeModalForRow(bill);
                                        }}
                                        className="px-2 py-1.5 bg-blue-950 hover:bg-blue-900 text-blue-200 hover:text-white font-bold text-[11px] rounded-lg transition inline-flex items-center gap-1 cursor-pointer border border-blue-800/80 shrink-0"
                                        title="View & Print Official Water Billing Notice"
                                      >
                                        <ReceiptText className="h-3.5 w-3.5 text-blue-300 shrink-0" />
                                        <span>{isCancelled || isCleared ? 'View Notice' : 'Notice'}</span>
                                      </button>

                                      {!isCancelled && !isCleared && (
                                        <>
                                          <button
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              const billAccNorm = String(bill.accountNumber || '').replace(/^#/, '').trim().toUpperCase();
                                              const matchedConsumer = consumers.find(
                                                c => String(c.accountNumber || '').replace(/^#/, '').trim().toUpperCase() === billAccNorm
                                              );
                                              if (matchedConsumer) {
                                                const mDelinq = evaluateCanonicalAccountDelinquency(readings, matchedConsumer, matchedConsumer.consumerType);
                                                const mLocked = isAccountDisconnectionPartialLocked(matchedConsumer, mDelinq);
                                                const mAllUnpaidIds = mDelinq.unpaidBills.map(ub => ub.id);
                                                setSelectedPaymentAccount(matchedConsumer);
                                                setSelectedBillIds(mLocked && mAllUnpaidIds.length > 0 ? mAllUnpaidIds : [bill.id]);
                                                setPaymentAmountPaid(mLocked ? mDelinq.outstandingBalance : balanceDue);
                                                setPaymentType('full');
                                                setAllocationMode('auto');
                                                setManualAllocations({});
                                                setActiveTab('payments');
                                              }
                                            }}
                                            className="px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[11px] rounded-lg transition inline-flex items-center gap-1 cursor-pointer shadow-2xs shrink-0"
                                            title="Settle / Clear Bill in Process Payment"
                                          >
                                            <CreditCard className="h-3.5 w-3.5 text-white shrink-0" />
                                            <span>Settle</span>
                                          </button>

                                          <button
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              const billAccNorm = String(bill.accountNumber || '').replace(/^#/, '').trim().toUpperCase();
                                              const matchedConsumer = consumers.find(
                                                c => String(c.accountNumber || '').replace(/^#/, '').trim().toUpperCase() === billAccNorm
                                              );
                                              const syncedBill: MeterReading = {
                                                ...bill,
                                                status: 'verified',
                                                isBillingIssued: true,
                                                billingIssuedAt: bill.billingIssuedAt || new Date().toISOString(),
                                              };
                                              apiClient
                                                .reconcileBillings({ readings: stripOversizedImagesForSync([syncedBill]), accountNumber: bill.accountNumber }, { skipLogging: true })
                                                .catch(() => {});
                                              sendRealtimeMessage('READING_APPROVED_BILL_ISSUED', {
                                                accountNumber: bill.accountNumber,
                                                consumerEmail: matchedConsumer?.email,
                                                userId: matchedConsumer?.linkedUserId,
                                                billingPeriod: bill.billingPeriod,
                                                consumption: bill.consumption,
                                                reading: syncedBill,
                                                message: `Official water bill for ${bill.billingPeriod} (${bill.consumption} m³ • ₱${totalBill.toFixed(2)}) has been sent to your dashboard.`,
                                              });
                                              toast.success(
                                                'Billing Notice Synced & Resent',
                                                `Bill statement (₱${totalBill.toFixed(2)}) pushed live to ${bill.consumerName} (Account #${bill.accountNumber}).`
                                              );
                                            }}
                                            className="h-7 w-7 inline-flex items-center justify-center bg-blue-600 hover:bg-blue-500 text-white rounded-lg transition cursor-pointer shadow-2xs shrink-0"
                                            title="Push & Resend Billing Notice to Consumer Portal"
                                            aria-label="Resend Notice"
                                          >
                                            <Send className="h-3.5 w-3.5 text-white" />
                                          </button>

                                          <button
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              setCancelBillModal({
                                                isOpen: true,
                                                bill: bill,
                                                reason: ''
                                              });
                                            }}
                                            className="h-7 w-7 inline-flex items-center justify-center bg-rose-950/80 hover:bg-rose-600 text-rose-300 hover:text-white border border-rose-800/80 rounded-lg transition cursor-pointer shadow-2xs shrink-0"
                                            title="Cancel / Void Bill"
                                            aria-label="Cancel Bill"
                                          >
                                            <XCircle className="h-3.5 w-3.5" />
                                          </button>
                                        </>
                                      )}
                                    </div>
                                  </td>
                                </tr>
                              );
                            })
                          )}
                        </tbody>
                      </table>
                    </div>
                    <TablePagination
                      currentPage={safeBillPage}
                      totalItems={filteredBills.length}
                      pageSize={10}
                      onPageChange={setBillPage}
                      itemName={adminBillsViewTab === 'billed' ? 'unsettled bills' : 'billing history records'}
                    />
                  </div>
                  </>
                );
              })()}
            </div>
          )}

          {/* 6. PROCESS PAYMENT MODULE */}
          {activeTab === 'payments' && (
            <div className="space-y-6 animate-fade-in" id="payments-tab">
              <div className="bg-gradient-to-r from-emerald-900 via-slate-900 to-slate-900 text-white rounded-3xl p-6 shadow-md border border-emerald-800/50 flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
                <div>
                  <div className="flex items-center space-x-2">
                    <span className="bg-emerald-500/20 text-emerald-300 text-[10px] font-black px-2.5 py-0.5 rounded-full uppercase tracking-wider border border-emerald-500/30">
                      In-Office Cashier Desk
                    </span>
                    <span className="bg-blue-500/20 text-blue-300 text-[10px] font-black px-2.5 py-0.5 rounded-full uppercase tracking-wider border border-blue-500/30">
                      Real-Time Consumer Portal Sync
                    </span>
                  </div>
                  <h3 className="text-xl font-black uppercase tracking-tight mt-1 text-white">Process Consumer Payments & Issue Official Receipts (OR)</h3>
                  <p className="text-xs text-emerald-200/80 mt-0.5">Search consumer by Account Number, Name, Phone, or Meter Tag # to process cash payments and issue official receipts.</p>
                </div>
                <div className="bg-emerald-950/90 border border-emerald-800/80 p-4 rounded-2xl text-center shrink-0 min-w-[200px]">
                  <span className="text-2xl font-black text-emerald-400 font-mono block">
                    ₱{readings.filter(r => r.paymentStatus === 'paid' || r.paymentStatus === 'partial').reduce((acc, r) => acc + (r.paidAmount || 0), 0).toFixed(2)}
                  </span>
                  <span className="text-[10px] text-emerald-300 uppercase tracking-widest font-bold">Today's Settled Collections</span>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
                {/* 1. Lookup Consumer Account Panel */}
                <div className="lg:col-span-5 bg-white border border-slate-200 rounded-3xl p-6 shadow-sm space-y-4">
                  <div className="flex justify-between items-center border-b border-slate-100 pb-3">
                    <h4 className="text-xs font-extrabold text-slate-900 uppercase tracking-wider">1. Lookup Consumer Account</h4>
                    <span className="text-[10px] font-bold text-slate-400">Prioritizing Unpaid</span>
                  </div>
                  
                  <div className="space-y-2">
                    <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest">Smart Search Name, Account #, Meter Tag #, or Phone</label>
                    <SmartSearchBar
                      variant="light"
                      value={paymentSearch}
                      onChange={setPaymentSearch}
                      placeholder="e.g. BRG-01-1001, Juan Dela Cruz, 09171234567, MT-..."
                      id="admin-cashier-payment-smart-search"
                    />
                  </div>

                  <div className="space-y-2 max-h-[420px] overflow-y-auto pr-1">
                    {consumers
                      .filter(c =>
                        smartMatch(paymentSearch, [
                          c.accountNumber,
                          c.name,
                          c.contactNumber,
                          c.meterNumber,
                          c.barangay,
                          c.address,
                          c.email
                        ])
                      )
                      .sort((a, b) => {
                        const aInc = computeAccountBillIncrementalMap(readings, a.accountNumber, a.consumerType);
                        const bInc = computeAccountBillIncrementalMap(readings, b.accountNumber, b.consumerType);
                        const aUnpaid = Array.from(aInc.values()).filter(v => v.incrementalRemaining > 0.01).length;
                        const bUnpaid = Array.from(bInc.values()).filter(v => v.incrementalRemaining > 0.01).length;
                        return bUnpaid - aUnpaid || compareConsumersCanonical(a, b); // Prioritize unpaid consumers first with deterministic tie-breaker
                      })
                      .map((c, cIdx) => {
                        const cAccNorm = String(c.accountNumber || '').replace(/^#/, '').trim().toUpperCase();
                        const selAccNorm = String(selectedPaymentAccount?.accountNumber || '').replace(/^#/, '').trim().toUpperCase();
                        const isSelected = Boolean(selAccNorm && selAccNorm === cAccNorm);
                        const cIncMap = computeAccountBillIncrementalMap(readings, c.accountNumber, c.consumerType);
                        const consumerReadings = readings.filter(
                          r =>
                            String(r.accountNumber || '').replace(/^#/, '').trim().toUpperCase() === cAccNorm &&
                            r.status !== 'cancelled' &&
                            isOfficialBillIssued(r)
                        );
                        const unpaidReadings = consumerReadings.filter(r => {
                          const st = getCanonicalBillSettlement(r, r.classification || c.consumerType);
                          const inc = cIncMap.get(r.id);
                          return !st.isPaid && (inc ? inc.incrementalRemaining > 0.01 : true);
                        });
                        const unpaidCount = unpaidReadings.length;
                        const unbilledVerifiedCount = readings.filter(
                          r =>
                            String(r.accountNumber || '').replace(/^#/, '').trim().toUpperCase() === cAccNorm &&
                            r.status === 'verified' &&
                            !isOfficialBillIssued(r)
                        ).length;

                        // Total due calculation aligned with Consumer Portal official tariff breakdown
                        const totalArrears = computeAccountOutstandingBalance(readings, c.accountNumber, c.consumerType);

                        return (
                          <div
                            key={`pos-cons-${c.id || c.accountNumber || c.email || c.applicationNumber || 'cons'}-${cIdx}`}
                            onClick={() => {
                              setSelectedPaymentAccount(c);
                              const unpaidList = unpaidReadings;
                              const unpaidIds = unpaidList.map(r => r.id);
                              setSelectedBillIds(unpaidIds);
                              
                               // Auto calculate exact non-overlapping total due matching Consumer Portal
                              const exactDue = computeAccountOutstandingBalance(readings, c.accountNumber, c.consumerType);

                              setPaymentAmountPaid(exactDue);
                              setPaymentType('full');
                              setAllocationMode('auto');
                              setManualAllocations({});
                            }}
                            className={`p-3.5 rounded-2xl border cursor-pointer transition flex justify-between items-center ${
                              isSelected ? 'bg-emerald-50 border-emerald-500 shadow-sm' : 'bg-slate-50 border-slate-200 hover:border-slate-300'
                            }`}
                          >
                            <div>
                              <div className="flex items-center space-x-2">
                                <span className="font-mono font-bold text-blue-600 text-xs">#{c.accountNumber}</span>
                                {c.meterNumber && (
                                  <span className="bg-slate-200 text-slate-700 text-[9px] font-mono px-1.5 py-0.2 rounded font-semibold">{c.meterNumber}</span>
                                )}
                              </div>
                              <h5 className="font-extrabold text-slate-900 text-xs mt-0.5">{c.name}</h5>
                              <p className="text-[10px] text-slate-500 truncate max-w-[180px]">{c.address}</p>
                            </div>
                            <div className="text-right">
                              {unpaidCount > 0 ? (
                                <div className="space-y-1">
                                  <span className="bg-amber-100 text-amber-900 text-[10px] font-black px-2 py-0.5 rounded-full inline-block">
                                    {unpaidCount} Unpaid Bill{unpaidCount > 1 ? 's' : ''}
                                  </span>
                                  <span className="font-mono font-black text-amber-700 text-xs block">₱{totalArrears.toFixed(2)}</span>
                                </div>
                              ) : unbilledVerifiedCount > 0 ? (
                                <span className="bg-indigo-100 text-indigo-800 text-[10px] font-black px-2.5 py-0.5 rounded-full inline-block">
                                  {unbilledVerifiedCount} Unbilled Reading{unbilledVerifiedCount > 1 ? 's' : ''}
                                </span>
                              ) : (
                                <span className="bg-emerald-100 text-emerald-800 text-[10px] font-black px-2.5 py-0.5 rounded-full inline-block">
                                  Cleared (₱0.00)
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                  </div>
                </div>

                {/* 2. Cashier Payment Processing & Allocation Panel */}
                <div className="lg:col-span-7 bg-white border border-slate-200 rounded-3xl p-6 shadow-sm space-y-6">
                  {selectedPaymentAccount ? (() => {
                    const selectedIncMap = computeAccountBillIncrementalMap(
                      readings,
                      selectedPaymentAccount.accountNumber,
                      selectedPaymentAccount.consumerType
                    );
                    const sumSelectedIncrementalDue = (ids: string[]) =>
                      Math.round(
                        readings
                          .filter(x => ids.includes(x.id))
                          .reduce(
                            (acc, x) =>
                              acc +
                              (selectedIncMap.get(x.id)?.incrementalRemaining ??
                                getCanonicalBillSettlement(x, x.classification || selectedPaymentAccount.consumerType).remainingBalance),
                            0
                          ) * 100
                      ) / 100;

                    const cashierDelinq = evaluateCanonicalAccountDelinquency(
                      readings,
                      selectedPaymentAccount,
                      selectedPaymentAccount.consumerType
                    );
                    const isCashierDisconnectionLocked = isAccountDisconnectionPartialLocked(
                      selectedPaymentAccount,
                      cashierDelinq
                    );

                    return (
                    <div className="space-y-6">
                      {/* Consumer Details Header */}
                      <div className="flex justify-between items-start border-b border-slate-100 pb-4">
                        <div>
                          <span className="text-[10px] text-slate-400 font-bold uppercase tracking-widest block">Selected Consumer Account</span>
                          <h4 className="text-lg font-black text-slate-900">{selectedPaymentAccount.name}</h4>
                          <p className="text-xs text-slate-500 font-mono">
                            Account #{selectedPaymentAccount.accountNumber} • Meter #{selectedPaymentAccount.meterNumber}
                          </p>
                        </div>
                        <div className="text-right">
                          <span className="bg-blue-100 text-blue-800 font-bold text-xs px-3 py-1 rounded-xl inline-block mb-1">
                            {selectedPaymentAccount.consumerType || 'Residential'}
                          </span>
                          <p className="text-[10px] text-slate-500 font-medium">{selectedPaymentAccount.address}</p>
                        </div>
                      </div>

                      {isCashierDisconnectionLocked && (
                        <div className="bg-amber-50 border border-amber-300 rounded-2xl p-4 flex items-start space-x-3 text-xs text-amber-950">
                          <AlertTriangle className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
                          <div>
                            <span className="font-black uppercase tracking-wider text-amber-900 block">
                              Disconnection Policy: Full Payment Required (100%)
                            </span>
                            <p className="text-[11px] text-amber-800 mt-0.5 leading-relaxed">
                              This account is under Disconnection Notice or Disconnection. Partial payments and selective bill unchecking are disabled — full settlement of{' '}
                              <strong className="font-mono">₱{cashierDelinq.outstandingBalance.toFixed(2)}</strong> is required.
                            </p>
                          </div>
                        </div>
                      )}

                      {/* Quick Issue Billing Helper if Consumer has Verified Unbilled Readings */}
                      {(() => {
                        const selAccNormPanel = String(selectedPaymentAccount.accountNumber || '').replace(/^#/, '').trim().toUpperCase();
                        const unbilledForSelected = readings.filter(
                          r =>
                            String(r.accountNumber || '').replace(/^#/, '').trim().toUpperCase() === selAccNormPanel &&
                            r.status === 'verified' &&
                            !isOfficialBillIssued(r)
                        );
                        if (unbilledForSelected.length === 0) return null;
                        return (
                          <div className="bg-indigo-50 border border-indigo-200 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div>
                              <span className="text-xs font-black text-indigo-950 block">
                                {unbilledForSelected.length} Verified Meter Reading{unbilledForSelected.length > 1 ? 's' : ''} Pending Bill Issuance
                              </span>
                              <span className="text-[11px] text-indigo-700 font-medium">
                                Issue the official billing statement first to unlock it on the Consumer Dashboard and enable payment settlement.
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                handleIssueBillings(unbilledForSelected);
                                setTimeout(() => {
                                  const latestReads = mockDb.getReadings();
                                  const latestIncMap = computeAccountBillIncrementalMap(
                                    latestReads,
                                    selectedPaymentAccount.accountNumber,
                                    selectedPaymentAccount.consumerType
                                  );
                                  const nowUnpaid = latestReads.filter(r => {
                                    if (
                                      String(r.accountNumber || '').replace(/^#/, '').trim().toUpperCase() !== selAccNormPanel ||
                                      !isOfficialBillIssued(r)
                                    ) return false;
                                    const st = getCanonicalBillSettlement(r, r.classification || selectedPaymentAccount.consumerType);
                                    const inc = latestIncMap.get(r.id);
                                    return st.hasOutstandingBalance && (inc ? inc.incrementalRemaining > 0.01 : true);
                                  });
                                  setSelectedBillIds(nowUnpaid.map(r => r.id));
                                  const exactDue = computeAccountOutstandingBalance(
                                    latestReads,
                                    selectedPaymentAccount.accountNumber,
                                    selectedPaymentAccount.consumerType
                                  );
                                  setPaymentAmountPaid(exactDue);
                                }, 60);
                              }}
                              className="px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs rounded-xl transition shadow-sm shrink-0 cursor-pointer"
                            >
                              Issue Billing Now
                            </button>
                          </div>
                        );
                      })()}

                      {/* Outstanding Itemized Bills Table */}
                      <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3">
                        <div className="flex justify-between items-center">
                          <h5 className="text-xs font-black uppercase text-slate-800 flex items-center space-x-2">
                            <FileText className="h-4 w-4 text-emerald-600" />
                            <span>Unpaid & Partial Water Bills</span>
                          </h5>
                          <span className="text-[10px] font-bold text-slate-500">Select bills to settle</span>
                        </div>

                        {readings.filter(r => {
                          if (
                            String(r.accountNumber || '').replace(/^#/, '').trim().toUpperCase() !==
                              String(selectedPaymentAccount.accountNumber || '').replace(/^#/, '').trim().toUpperCase() ||
                            r.status === 'cancelled' ||
                            !isOfficialBillIssued(r)
                          ) return false;
                          const st = getCanonicalBillSettlement(r, r.classification || selectedPaymentAccount.consumerType);
                          const inc = selectedIncMap.get(r.id);
                          return !st.isPaid && (inc ? inc.incrementalRemaining > 0.01 : true);
                        }).length === 0 ? (
                          <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl p-4 text-center text-xs font-bold space-y-1">
                            <CheckCircle className="h-6 w-6 text-emerald-600 mx-auto" />
                            <p>No unpaid issued bills for this account. Current balance is ₱0.00.</p>
                          </div>
                        ) : (
                          <div className="space-y-2 max-h-[220px] overflow-y-auto pr-1">
                            {readings
                              .filter(r => {
                                if (
                                  String(r.accountNumber || '').replace(/^#/, '').trim().toUpperCase() !==
                                    String(selectedPaymentAccount.accountNumber || '').replace(/^#/, '').trim().toUpperCase() ||
                                  r.status === 'cancelled' ||
                                  !isOfficialBillIssued(r)
                                ) return false;
                                const st = getCanonicalBillSettlement(r, r.classification || selectedPaymentAccount.consumerType);
                                const inc = selectedIncMap.get(r.id);
                                return !st.isPaid && (inc ? inc.incrementalRemaining > 0.01 : true);
                              })
                              .sort(compareReadingsCanonical)
                              .map((r, bIdx) => {
                                const st = getCanonicalBillSettlement(r, r.classification || selectedPaymentAccount.consumerType);
                                const inc = selectedIncMap.get(r.id);
                                const grossTotal = inc ? inc.ownCycleGross : st.grossTotal;
                                const isOverdue = st.isOverdue;
                                const alreadyPaid = inc ? inc.paidCredited : st.paidAmount;
                                const netBalanceDue = inc ? inc.incrementalRemaining : st.remainingBalance;
                                const isChecked = selectedBillIds.includes(r.id);

                                return (
                                  <div 
                                    key={`pos-bill-chk-${r.id || bIdx}`} 
                                    className={`p-3 rounded-xl border transition flex items-center justify-between text-xs ${
                                      isChecked ? 'bg-white border-emerald-400 shadow-2xs' : 'bg-slate-100/70 border-slate-200 opacity-60'
                                    }`}
                                  >
                                    <div className="flex items-center space-x-3">
                                      <input
                                        type="checkbox"
                                        checked={isCashierDisconnectionLocked ? true : isChecked}
                                        disabled={isCashierDisconnectionLocked}
                                        onChange={(e) => {
                                          if (isCashierDisconnectionLocked) return;
                                          const nextIds = e.target.checked
                                            ? [...selectedBillIds, r.id]
                                            : selectedBillIds.filter(id => id !== r.id);
                                          setSelectedBillIds(nextIds);
                                          if (paymentType === 'full') {
                                            setPaymentAmountPaid(sumSelectedIncrementalDue(nextIds));
                                          }
                                        }}
                                        className={`h-4 w-4 text-emerald-600 rounded border-slate-300 focus:ring-emerald-500 ${
                                          isCashierDisconnectionLocked ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'
                                        }`}
                                      />
                                      <div>
                                        <div className="flex items-center space-x-2">
                                          <span className="font-bold text-slate-900">{r.billingPeriod}</span>
                                          {st.isPartial ? (
                                            <span className="bg-amber-100 text-amber-800 text-[9px] font-black px-1.5 py-0.2 rounded uppercase">PARTIAL</span>
                                          ) : (
                                            <span className="bg-rose-100 text-rose-800 text-[9px] font-black px-1.5 py-0.2 rounded uppercase">UNPAID</span>
                                          )}
                                          {isOverdue && (
                                            <span className="bg-purple-100 text-purple-800 text-[9px] font-black px-1.5 py-0.2 rounded uppercase">OVERDUE</span>
                                          )}
                                        </div>
                                        <div className="text-[10px] text-slate-500 font-mono mt-0.5">
                                          Usage: {r.consumption} m³ • Cycle Charge: ₱{grossTotal.toFixed(2)}
                                        </div>
                                      </div>
                                    </div>

                                    <div className="text-right font-mono">
                                      <span className="font-black text-slate-900 block text-sm">₱{netBalanceDue.toFixed(2)}</span>
                                      {alreadyPaid > 0 && (
                                        <span className="text-[9px] text-slate-400 block">Paid so far: ₱{alreadyPaid.toFixed(2)}</span>
                                      )}
                                    </div>
                                  </div>
                                );
                              })}
                          </div>
                        )}
                      </div>

                      {/* Payment Settings & Controls */}
                      <div className="space-y-4">
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          <div>
                            <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1.5">Payment Mode</label>
                            <div className="grid grid-cols-2 gap-2 bg-slate-100 p-1 rounded-xl">
                              <button
                                type="button"
                                onClick={() => {
                                  setPaymentType('full');
                                  setAllocationMode('auto');
                                  const targetIds = isCashierDisconnectionLocked
                                    ? cashierDelinq.unpaidBills.map(ub => ub.id)
                                    : selectedBillIds;
                                  if (isCashierDisconnectionLocked) {
                                    setSelectedBillIds(targetIds);
                                  }
                                  setPaymentAmountPaid(
                                    isCashierDisconnectionLocked
                                      ? cashierDelinq.outstandingBalance
                                      : sumSelectedIncrementalDue(targetIds)
                                  );
                                }}
                                className={`py-2 rounded-lg text-xs font-bold transition ${
                                  paymentType === 'full' ? 'bg-white text-emerald-800 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                                }`}
                              >
                                Full Payment
                              </button>
                              <button
                                type="button"
                                disabled={isCashierDisconnectionLocked}
                                onClick={() => {
                                  if (isCashierDisconnectionLocked) return;
                                  setPaymentType('partial');
                                }}
                                className={`py-2 rounded-lg text-xs font-bold transition ${
                                  isCashierDisconnectionLocked
                                    ? 'text-slate-400 opacity-50 cursor-not-allowed'
                                    : paymentType === 'partial'
                                    ? 'bg-white text-amber-800 shadow-2xs'
                                    : 'text-slate-600 hover:text-slate-900'
                                }`}
                              >
                                {isCashierDisconnectionLocked ? 'Partial (Locked)' : 'Partial Payment'}
                              </button>
                            </div>
                          </div>

                          <div>
                            <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1.5">Payment Method (Office Policy)</label>
                            <div className="bg-slate-50 border border-slate-200 rounded-xl py-2 px-3 flex items-center justify-between text-xs font-bold text-slate-800">
                              <span className="flex items-center space-x-2">
                                <CreditCard className="h-4 w-4 text-emerald-600" />
                                <span>CASH OVER COUNTER</span>
                              </span>
                              <span className="bg-emerald-100 text-emerald-800 text-[9px] font-black px-2 py-0.5 rounded">
                                IN-OFFICE ONLY
                              </span>
                            </div>
                          </div>
                        </div>

                        {/* Partial Payment Allocation Strategy */}
                        {paymentType === 'partial' && !isCashierDisconnectionLocked && (
                          <div className="bg-amber-50/70 border border-amber-200 rounded-2xl p-4 space-y-3 animate-fade-in">
                            <div className="flex justify-between items-center">
                              <span className="text-xs font-black uppercase text-amber-900">Partial Payment Distribution Strategy</span>
                              <div className="flex space-x-2 text-[10px] font-bold">
                                <button
                                  type="button"
                                  onClick={() => setAllocationMode('auto')}
                                  className={`px-2.5 py-1 rounded-lg ${allocationMode === 'auto' ? 'bg-amber-800 text-white' : 'bg-amber-100 text-amber-800'}`}
                                >
                                  Auto (Oldest First)
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setAllocationMode('manual')}
                                  className={`px-2.5 py-1 rounded-lg ${allocationMode === 'manual' ? 'bg-amber-800 text-white' : 'bg-amber-100 text-amber-800'}`}
                                >
                                  Manual Per Bill
                                </button>
                              </div>
                            </div>
                            <p className="text-[10px] text-amber-800">
                              {allocationMode === 'auto' 
                                ? 'System automatically applies received cash to the oldest unpaid bill first until exhausted.'
                                : 'Enter custom payment allocations for each selected bill below.'
                              }
                            </p>
                          </div>
                        )}

                        {/* Amount Tendered Input */}
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          <div>
                            <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-1.5">
                              Amount Tendered / Received (₱)
                            </label>
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              value={paymentAmountPaid}
                              onChange={(e) => setPaymentAmountPaid(parseFloat(e.target.value) || 0)}
                              className="w-full bg-slate-50 border border-slate-300 focus:border-emerald-500 rounded-xl py-3 px-4 text-base font-mono font-black text-slate-900"
                              placeholder="0.00"
                            />
                          </div>

                          {/* Cash Change Display */}
                          <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 flex flex-col justify-center">
                            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block">Calculated Cash Change</span>
                            <span className="font-mono font-black text-slate-900 text-lg mt-0.5">
                              ₱{(() => {
                                const totalNetDue = isCashierDisconnectionLocked
                                  ? cashierDelinq.outstandingBalance
                                  : sumSelectedIncrementalDue(selectedBillIds);
                                const change = paymentAmountPaid - totalNetDue;
                                return change > 0 ? change.toFixed(2) : '0.00';
                              })()}
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Process Payment CTA Button */}
                      <button
                        onClick={() => {
                          const effectiveBillIds = isCashierDisconnectionLocked
                            ? cashierDelinq.unpaidBills.map(ub => ub.id)
                            : selectedBillIds;

                          if (effectiveBillIds.length === 0) {
                            toast.warning('No Bill Selected', 'Please select at least one bill to process payment.');
                            return;
                          }
                          if (paymentAmountPaid <= 0) {
                            toast.warning('Invalid Amount', 'Please enter a valid cash amount tendered greater than 0.');
                            return;
                          }

                          if (
                            isCashierDisconnectionLocked &&
                            (paymentType === 'partial' || paymentAmountPaid + 0.01 < cashierDelinq.outstandingBalance)
                          ) {
                            toast.error(
                              'Disconnection Full-Payment Policy',
                              `Accounts under Disconnection Notice or Disconnected status do not accept partial payments. Full payment of ₱${cashierDelinq.outstandingBalance.toFixed(2)} is required.`
                            );
                            return;
                          }

                          // Selected bills sorted by reading date (oldest first)
                          const selectedReadings = readings
                            .filter(r => effectiveBillIds.includes(r.id))
                            .sort((a, b) => new Date(a.readingDate).getTime() - new Date(b.readingDate).getTime());

                          let remainingCash = paymentAmountPaid;
                          const allocations: { [billId: string]: { allocated: number; newPaid: number; newRem: number; newStatus: 'paid' | 'partial'; basicCharge: number; franchiseTax: number; arrears: number; grossTotal: number; penaltyAmount: number } } = {};

                          selectedReadings.forEach(r => {
                            const st = getCanonicalBillSettlement(r, r.classification || selectedPaymentAccount.consumerType);
                            const inc = selectedIncMap.get(r.id);
                            const ownGross = inc ? inc.ownCycleGross : st.grossTotal;
                            const cycleExtraArrears = Math.max(
                              0,
                              Math.round((ownGross - (st.basicCharge + st.franchiseTax)) * 100) / 100
                            );
                            const penaltyAmount = r.penaltyAmount || 0;
                            const alreadyCredited = inc ? inc.paidCredited : st.paidAmount;
                            const netDue = inc ? inc.incrementalRemaining : st.remainingBalance;

                            let alloc = 0;
                            if (allocationMode === 'auto' || isCashierDisconnectionLocked) {
                              alloc = Math.min(netDue, remainingCash);
                              remainingCash = Math.max(0, Math.round((remainingCash - alloc) * 100) / 100);
                            } else {
                              alloc = Math.min(netDue, manualAllocations[r.id] || 0);
                            }

                            const rawPaid = Math.round((alreadyCredited + alloc) * 100) / 100;
                            const rawRem = Math.max(0, Math.round((ownGross - rawPaid) * 100) / 100);
                            const newStatus: 'paid' | 'partial' = rawRem <= 0.01 ? 'paid' : 'partial';
                            const newPaid = newStatus === 'paid' ? ownGross : rawPaid;
                            const newRem = newStatus === 'paid' ? 0 : rawRem;

                            allocations[r.id] = {
                              allocated: Math.round(alloc * 100) / 100,
                              newPaid,
                              newRem,
                              newStatus,
                              basicCharge: st.basicCharge,
                              franchiseTax: st.franchiseTax,
                              arrears: cycleExtraArrears,
                              grossTotal: ownGross,
                              penaltyAmount
                            };
                          });

                          const totalApplied = Math.round(
                            Object.values(allocations).reduce((sum, a) => sum + a.allocated, 0) * 100
                          ) / 100;
                          if (totalApplied <= 0) {
                            toast.warning('Zero Allocation', 'Allocated payment amount must be greater than ₱0.00.');
                            return;
                          }
                          if (isCashierDisconnectionLocked && totalApplied + 0.01 < cashierDelinq.outstandingBalance) {
                            toast.error(
                              'Disconnection Full-Payment Policy',
                              `Partial payment cannot be processed for Disconnection Notice / Disconnected accounts. Required full amount: ₱${cashierDelinq.outstandingBalance.toFixed(2)}.`
                            );
                            return;
                          }
                          const cashChange = Math.max(0, Math.round((paymentAmountPaid - totalApplied) * 100) / 100);
                          const generatedOrNumber = `OR-2026-${Math.floor(100000 + Math.random() * 900000)}`;
                          const nowPayStatusIso = new Date().toISOString();
                          const paymentDateStr = nowPayStatusIso.split('T')[0];

                          // Atomic Database Update followed by canonical multi-bill arrears sanitization
                          const rawUpdatedReadings = readings.map(r => {
                            if (effectiveBillIds.includes(r.id)) {
                              const alloc = allocations[r.id];
                              const updatedRecord: MeterReading = {
                                ...r,
                                status: 'verified',
                                isBillingIssued: true,
                                billingIssuedAt: r.billingIssuedAt || nowPayStatusIso,
                                billingIssuedBy: r.billingIssuedBy || currentUser.name,
                                invoiceNumber: r.invoiceNumber || `INV-${new Date().getFullYear()}-${Math.floor(100000 + Math.random() * 900000)}`,
                                dueDate: r.dueDate || computeDefaultDueDate(r.readingDate),
                                classification: r.classification || selectedPaymentAccount.consumerType,
                                billAmount: alloc.basicCharge,
                                franchiseTax: alloc.franchiseTax,
                                arrears: alloc.arrears,
                                totalAmount: alloc.grossTotal,
                                tariffBaselineSchema: OFFICIAL_TARIFF_BASELINE_SCHEMA,
                                paymentStatus: alloc.newStatus,
                                paidAmount: alloc.newPaid,
                                remainingBalance: alloc.newRem,
                                penaltyAmount: alloc.newStatus === 'paid' ? 0 : alloc.penaltyAmount,
                                isDisconnectionNoticeIssued: alloc.newStatus === 'paid' ? false : r.isDisconnectionNoticeIssued,
                                receiptStatus: 'verified',
                                receiptUploadDate: r.receiptUploadDate || nowPayStatusIso,
                                paymentDate: paymentDateStr,
                                paymentMethod: 'Cash',
                                orNumber: generatedOrNumber,
                                paymentReference: generatedOrNumber,
                                cashierName: currentUser.name,
                                transactionId: `TXN-CASH-${selectedPaymentAccount.accountNumber}-${Date.now().toString().slice(-5)}`
                              };
                              return updatedRecord;
                            }
                            return r;
                          });

                          const updatedReadings = sanitizeMultiBillDuplicateArrears<MeterReading>(rawUpdatedReadings);
                          const cleanSelAcctUpper = String(selectedPaymentAccount.accountNumber || '').replace(/^#/, '').trim().toUpperCase();
                          const paidReadingsPayload = updatedReadings.filter(
                            r =>
                              effectiveBillIds.includes(r.id) ||
                              (String(r.accountNumber || '').replace(/^#/, '').trim().toUpperCase() === cleanSelAcctUpper &&
                                r.status !== 'cancelled' &&
                                isOfficialBillIssued(r))
                          );
                          const syncSafePaidPayload = stripOversizedImagesForSync(paidReadingsPayload);

                          // Commit atomic updates locally + Firestore, then single clean /api/billings/reconcile POST
                          mockDb.saveReadings(updatedReadings, { skipBackendSync: true });
                          setReadings(updatedReadings);

                          if (syncSafePaidPayload.length > 0) {
                            apiClient
                              .reconcileBillings(
                                { readings: syncSafePaidPayload, accountNumber: selectedPaymentAccount.accountNumber },
                                { skipLogging: true }
                              )
                              .catch(() => {});
                          }

                          // Recalculate Consumer Outstanding Arrears across officially issued unpaid/partial bills
                          const updatedUnpaid = updatedReadings.filter(
                            r =>
                              String(r.accountNumber || '').replace(/^#/, '').trim().toUpperCase() === cleanSelAcctUpper &&
                              r.status !== 'cancelled' &&
                              isOfficialBillIssued(r) &&
                              !getCanonicalBillSettlement(r, r.classification || selectedPaymentAccount.consumerType).isPaid
                          );
                          const newConsumerArrears = computeAccountOutstandingBalance(
                            updatedReadings,
                            selectedPaymentAccount.accountNumber,
                            selectedPaymentAccount.consumerType
                          );

                          const evalAfterPay = evaluateAccountGracePeriod(
                            { ...selectedPaymentAccount, outstandingBalance: newConsumerArrears },
                            updatedReadings
                          );
                          const normCashierConsumerStatus = normalizeConsumerStatus(
                            selectedPaymentAccount.status,
                            Boolean(selectedPaymentAccount.isDisconnected)
                          );
                          const isNoticeOrBlockedStatus =
                            normCashierConsumerStatus === 'Disconnection Notice' ||
                            normCashierConsumerStatus === 'blocked';
                          const shouldRestoreStatus = Boolean(
                            isNoticeOrBlockedStatus &&
                              (newConsumerArrears <= 0.5 ||
                                (!selectedPaymentAccount.manualDisconnectionNotice && !evalAfterPay.isExceeded))
                          );

                          const updatedTargetConsumer: Consumer = {
                            ...selectedPaymentAccount,
                            outstandingBalance: newConsumerArrears,
                            ...(shouldRestoreStatus
                              ? {
                                  status: 'active' as const,
                                  isDisconnected: false,
                                  manualDisconnectionNotice: undefined,
                                  statusUpdatedAt: nowPayStatusIso,
                                  disconnectionNoticeDate: undefined,
                                  disconnectionCutoffDate: undefined,
                                  blockReason: undefined,
                                  gracePeriodOverdueDays: 0,
                                  unpaidCyclesCount: 0,
                                }
                              : {}),
                          };

                          const updatedConsumersList = consumers.map(c =>
                            String(c.accountNumber || '').replace(/^#/, '').trim().toUpperCase() === cleanSelAcctUpper
                              ? updatedTargetConsumer
                              : c
                          );
                          mockDb.saveConsumers(updatedConsumersList);
                          setConsumers(updatedConsumersList);
                          setSelectedPaymentAccount(updatedTargetConsumer);
                          setSelectedBillIds(updatedUnpaid.map(r => r.id));
                          setPaymentAmountPaid(newConsumerArrears);
                          pushIssuedConsumerToFirestore(updatedTargetConsumer, undefined, undefined, false).catch(() => {});

                          // Immutable Audit Log
                          mockDb.addAuditLog(
                            currentUser.id,
                            currentUser.name,
                            'admin',
                            'Processed In-Office Cash Payment',
                            `Collected ₱${totalApplied.toFixed(2)} cash for Account #${selectedPaymentAccount.accountNumber}. OR #${generatedOrNumber}. Updated ${paidReadingsPayload.length} bill(s).`
                          );

                          // Real-Time Consumer Portal Sync & Notification
                          const paymentNotif = mockDb.addNotification({
                            accountNumber: selectedPaymentAccount.accountNumber,
                            consumerId: selectedPaymentAccount.id,
                            userId: selectedPaymentAccount.linkedUserId,
                            consumerEmail: selectedPaymentAccount.email,
                            title: `Official Receipt Issued - OR #${generatedOrNumber}`,
                            message: `In-office cash payment of ₱${totalApplied.toFixed(2)} processed at Tagoloan Water District Office Cashier. OR #${generatedOrNumber}. Updated ${paidReadingsPayload.length} bill(s). Remaining Arrears Balance: ₱${newConsumerArrears.toFixed(2)}.`,
                            type: 'payment',
                            readingId: paidReadingsPayload[0]?.id,
                            billingPeriod: paidReadingsPayload[0]?.billingPeriod,
                            orNumber: generatedOrNumber,
                            amountPaid: totalApplied,
                            remainingBalance: newConsumerArrears
                          });

                          safeBackendFetch('/api/consumers/reconcile', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json', 'x-portal': 'admin' },
                            body: JSON.stringify({
                              consumers: [updatedTargetConsumer],
                              notifications: [paymentNotif],
                            }),
                          }).catch(() => {});

                          sendRealtimeMessage('PAYMENT_RECORDED', {
                            source: 'admin_cashier',
                            accountNumber: selectedPaymentAccount.accountNumber,
                            consumerEmail: selectedPaymentAccount.email,
                            userId: selectedPaymentAccount.linkedUserId,
                            orNumber: generatedOrNumber,
                            amountPaid: totalApplied,
                            remainingBalance: newConsumerArrears,
                            paymentDate: paymentDateStr,
                            readings: syncSafePaidPayload,
                            reading: syncSafePaidPayload[0],
                            consumer: updatedTargetConsumer,
                            notification: paymentNotif,
                            message: `Official Receipt #${generatedOrNumber} issued — ₱${totalApplied.toFixed(2)} settled.`,
                          });
                          sendRealtimeMessage('CONSUMER_NOTIFICATION_CREATED', {
                            accountNumber: selectedPaymentAccount.accountNumber,
                            consumerEmail: selectedPaymentAccount.email,
                            userId: selectedPaymentAccount.linkedUserId,
                            notification: paymentNotif,
                          });

                          window.dispatchEvent(new Event('twd_database_updated'));
                          toast.success(
                            'Payment Cleared & Official Receipt Issued',
                            `OR #${generatedOrNumber} • Collected ₱${totalApplied.toFixed(2)} for #${selectedPaymentAccount.accountNumber}. Consumer portal updated.`,
                            5000
                          );

                          // Construct Receipt Object
                          const receiptData = {
                            orNumber: generatedOrNumber,
                            date: new Date().toLocaleString(),
                            accountNumber: selectedPaymentAccount.accountNumber,
                            consumerName: selectedPaymentAccount.name,
                            address: selectedPaymentAccount.address,
                            meterNumber: selectedPaymentAccount.meterNumber,
                            consumerType: selectedPaymentAccount.consumerType || 'Residential',
                            bills: selectedReadings.map(r => {
                              const alloc = allocations[r.id];
                              const resolvedPres =
                                typeof r.presentReading === 'number' && r.presentReading > 0
                                  ? r.presentReading
                                  : typeof r.currentReading === 'number' && r.currentReading > 0
                                    ? r.currentReading
                                    : r.presentReading ?? r.currentReading;
                              const odo = computeOdometerConsumption(
                                r.previousReading,
                                resolvedPres,
                                r.consumption
                              );
                              return {
                                billingPeriod: r.billingPeriod,
                                previousReading: odo.previousReading,
                                presentReading: odo.currentReading,
                                consumption: odo.consumption,
                                grossTotal: alloc.grossTotal,
                                amountApplied: alloc.allocated,
                                remainingBalance: alloc.newRem,
                                status: alloc.newStatus
                              };
                            }),
                            cashTendered: paymentAmountPaid,
                            totalApplied: totalApplied,
                            cashChange: cashChange,
                            remainingArrears: newConsumerArrears,
                            cashier: currentUser.name
                          };

                          setGeneratedReceipt(receiptData);
                        }}
                        className="w-full py-4 bg-emerald-700 hover:bg-emerald-800 text-white font-black rounded-2xl text-xs uppercase tracking-widest transition shadow-lg flex items-center justify-center space-x-2 cursor-pointer"
                      >
                        <CreditCard className="h-5 w-5" />
                        <span>PROCESS CASH PAYMENT & PRINT OFFICIAL RECEIPT (OR)</span>
                      </button>
                    </div>
                    );
                  })() : (
                    <div className="text-center py-20 space-y-3 text-slate-400">
                      <CreditCard className="h-12 w-12 mx-auto text-slate-300" />
                      <h4 className="text-sm font-bold uppercase text-slate-600">No Consumer Account Selected</h4>
                      <p className="text-xs max-w-xs mx-auto">Search and select a consumer account from the left panel to begin in-office cash payment processing.</p>
                    </div>
                  )}
                </div>
              </div>

              {/* Official Receipt (OR) Printable Modal */}
              <Modal
                isOpen={Boolean(generatedReceipt)}
                onClose={() => setGeneratedReceipt(null)}
                size="md"
                zIndexClass="z-50"
                dialogClassName="contents"
                ariaLabel="Official Receipt"
              >
                {generatedReceipt && (
                  <div id="admin-official-receipt-card" className="bg-white rounded-2xl p-5 sm:p-6 max-w-lg w-full max-h-[88vh] overflow-y-auto border border-slate-200 shadow-2xl space-y-4">
                    {/* Receipt Header */}
                    <div className="text-center space-y-1 border-b border-slate-200 pb-4">
                      <div className="flex justify-center items-center space-x-2">
                        <Droplet className="h-5 w-5 text-blue-600 fill-blue-600" />
                        <span className="font-extrabold text-xs text-slate-800 tracking-wider uppercase font-mono">TAGOLOAN WATER DISTRICT</span>
                      </div>
                      <p className="text-[10px] text-slate-500 font-medium">Zone 1, Poblacion, Tagoloan, Misamis Oriental • BIR TIN: 002-841-992-000</p>
                      <div className="pt-1.5">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-800 bg-emerald-100 px-2.5 py-0.5 rounded-md border border-emerald-300">
                          Official Receipt (OR)
                        </span>
                      </div>
                      <h3 className="text-xl font-black text-slate-900 tracking-tight font-mono tabular-nums pt-0.5">{generatedReceipt.orNumber}</h3>
                      <p className="text-xs text-slate-500 font-mono tabular-nums">{generatedReceipt.date}</p>
                    </div>

                    {/* Consumer & Cashier Details */}
                    <div className="grid grid-cols-2 gap-2.5 text-xs bg-slate-50 p-3.5 rounded-xl border border-slate-200 font-mono">
                      <div>
                        <span className="text-slate-400 text-[10px] uppercase block font-bold">Account #</span>
                        <span className="font-bold text-blue-600 tabular-nums">{generatedReceipt.accountNumber}</span>
                      </div>
                      <div>
                        <span className="text-slate-400 text-[10px] uppercase block font-bold">Meter #</span>
                        <span className="font-bold text-slate-800 tabular-nums">{generatedReceipt.meterNumber}</span>
                      </div>
                      <div className="col-span-2">
                        <span className="text-slate-400 text-[10px] uppercase block font-bold">Consumer Name</span>
                        <span className="font-extrabold text-slate-900 font-sans">{generatedReceipt.consumerName}</span>
                      </div>
                      <div className="col-span-2">
                        <span className="text-slate-400 text-[10px] uppercase block font-bold">Address</span>
                        <span className="text-slate-700 text-[11px] font-sans">{generatedReceipt.address}</span>
                      </div>
                      <div className="col-span-2 flex justify-between items-baseline border-t border-slate-200 pt-2">
                        <span className="text-slate-400 text-[10px] uppercase font-bold">Total Net Usage</span>
                        <span className="font-black text-blue-700 tabular-nums">
                          {generatedReceipt.bills.reduce((s: number, b: any) => s + Math.max(0, Number(b.consumption) || 0), 0)} m³
                        </span>
                      </div>
                    </div>

                    {/* Itemized Bills Table */}
                    <div className="space-y-1.5">
                      <h5 className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Settled Bills Breakdown</h5>
                      <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden text-xs">
                        {generatedReceipt.bills.map((b: any, idx: number) => (
                          <div key={idx} className="p-2.5 bg-white flex justify-between items-center font-mono tabular-nums">
                            <div>
                              <span className="font-bold text-slate-900 font-sans block">{b.billingPeriod}</span>
                              <span className="text-[10px] text-blue-700 font-bold block">
                                Net Usage: {Math.max(0, Number(b.consumption) || 0)} m³
                                {typeof b.previousReading === 'number' && typeof b.presentReading === 'number'
                                  ? ` (${formatOdometerReading(b.previousReading)} → ${formatOdometerReading(b.presentReading)})`
                                  : ''}
                              </span>
                              <span className="text-[10px] text-slate-500">Gross: ₱{b.grossTotal.toFixed(2)} • Applied: ₱{b.amountApplied.toFixed(2)}</span>
                            </div>
                            <div className="text-right">
                              <span className="font-bold text-emerald-700 block">₱{b.amountApplied.toFixed(2)}</span>
                              {b.remainingBalance > 0 ? (
                                <span className="text-[10px] text-amber-700 font-bold bg-amber-50 px-1.5 py-0.5 rounded">Rem: ₱{b.remainingBalance.toFixed(2)}</span>
                              ) : (
                                <span className="text-[10px] text-emerald-700 font-bold bg-emerald-50 px-1.5 py-0.5 rounded">FULL</span>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Financial Totals Summary */}
                    <div className="space-y-1.5 text-xs bg-slate-900 text-white p-3.5 rounded-xl font-mono tabular-nums">
                      <div className="flex justify-between">
                        <span className="text-slate-400 font-sans">Cash Tendered:</span>
                        <span className="font-bold">₱{generatedReceipt.cashTendered.toFixed(2)}</span>
                      </div>
                      <div className="flex justify-between border-t border-slate-800 pt-1.5">
                        <span className="text-emerald-400 font-bold font-sans">Total Payment Applied:</span>
                        <span className="font-black text-emerald-400 text-sm">₱{generatedReceipt.totalApplied.toFixed(2)}</span>
                      </div>
                      <div className="flex justify-between text-slate-300">
                        <span className="font-sans">Cash Change Returned:</span>
                        <span className="font-bold text-amber-300">₱{generatedReceipt.cashChange.toFixed(2)}</span>
                      </div>
                      <div className="flex justify-between border-t border-slate-800 pt-1.5 text-slate-400 text-[11px]">
                        <span className="font-sans">Remaining Account Arrears:</span>
                        <span className="font-bold text-white">₱{generatedReceipt.remainingArrears.toFixed(2)}</span>
                      </div>
                    </div>

                    {/* Official Stamp & Cashier Sign-Off */}
                    <div className="text-center pt-1 border-t border-slate-100 space-y-0.5">
                      <p className="text-[11px] text-slate-500 font-mono">Issued by Cashier: <strong className="text-slate-800 font-sans">{generatedReceipt.cashier}</strong></p>
                      <p className="text-[10px] text-slate-400">Official proof of payment to Tagoloan Water District.</p>
                    </div>

                    {/* Modal Actions */}
                    <div className="flex flex-wrap sm:flex-nowrap gap-2 pt-1 print:hidden">
                      <button
                        type="button"
                        onClick={async () => {
                          if (!generatedReceipt) return;
                          const totalBasic = generatedReceipt.bills.reduce((s: number, b: any) => s + (b.grossTotal ? b.grossTotal * 0.98 : 0), 0);
                          const totalTax = generatedReceipt.bills.reduce((s: number, b: any) => s + (b.grossTotal ? b.grossTotal * 0.02 : 0), 0);
                          const totalArr = generatedReceipt.remainingArrears;
                          const totalNetUsage = generatedReceipt.bills.reduce((s: number, b: any) => s + Math.max(0, Number(b.consumption) || 0), 0);
                          const singleBill = generatedReceipt.bills.length === 1 ? generatedReceipt.bills[0] : null;
                          await downloadOfficialReceiptPdf({
                            orNumber: generatedReceipt.orNumber,
                            cashierName: generatedReceipt.cashier,
                            paymentDate: generatedReceipt.date,
                            paymentMethod: 'Cash (TWD Office Cashier)',
                            accountNumber: generatedReceipt.accountNumber,
                            consumerName: generatedReceipt.consumerName,
                            address: generatedReceipt.address,
                            meterNumber: generatedReceipt.meterNumber,
                            consumption: totalNetUsage,
                            previousReading: singleBill?.previousReading,
                            presentReading: singleBill?.presentReading,
                            basicCharge: totalBasic,
                            franchiseTax: totalTax,
                            arrears: totalArr,
                            grossTotal: generatedReceipt.totalApplied + generatedReceipt.remainingArrears,
                            amountPaid: generatedReceipt.totalApplied,
                            remainingBalance: generatedReceipt.remainingArrears,
                          });
                        }}
                        className="flex-1 py-2 px-3 bg-blue-600 hover:bg-blue-500 text-white font-semibold rounded-lg text-xs transition flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                        id="admin-download-receipt-pdf-btn"
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span>Download PDF</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          printCleanElement('admin-official-receipt-card');
                        }}
                        className="flex-1 py-2 px-3 bg-slate-900 hover:bg-black text-white font-semibold rounded-lg text-xs transition flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                        id="admin-print-receipt-btn"
                      >
                        <Printer className="h-3.5 w-3.5" />
                        <span>Print Receipt</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setGeneratedReceipt(null)}
                        className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-lg text-xs transition cursor-pointer whitespace-nowrap"
                      >
                        Done
                      </button>
                    </div>
                  </div>
                )}
              </Modal>
            </div>
          )}

          {/* 10. UNIFIED SETTINGS MODULE (ADMINISTRATOR PROFILE, STAFF & TARIFF RATES) */}
          {activeTab === 'settings' && (
            <div className="space-y-6 animate-fade-in" id="settings-tab">
              {/* Settings Module Sub-Navigation */}
              <div className="flex flex-wrap items-center justify-between gap-4 pb-2 border-b border-slate-200">
                <div className="flex flex-wrap gap-2 overflow-x-auto scrollbar-none">
                  <button
                    type="button"
                    onClick={() => setSettingsSubTab('profile')}
                    className={`px-4 py-2.5 rounded-none text-xs font-black uppercase tracking-wider transition flex items-center space-x-2 border cursor-pointer ${
                      settingsSubTab === 'profile'
                        ? 'bg-slate-900 text-white border-slate-900 shadow'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <Building className="h-4 w-4 shrink-0 text-sky-400" />
                    <span>Admin Profile & District</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setSettingsSubTab('users')}
                    className={`px-4 py-2.5 rounded-none text-xs font-black uppercase tracking-wider transition flex items-center space-x-2 border cursor-pointer ${
                      settingsSubTab === 'users'
                        ? 'bg-slate-900 text-white border-slate-900 shadow'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <Users className="h-4 w-4 shrink-0 text-blue-400" />
                    <span>Staff Directory & Access Roles</span>
                    <span className="bg-slate-800 text-slate-300 font-mono text-[10px] px-1.5 py-0.5 rounded-sm">
                      {staffList.length}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setSettingsSubTab('tariff')}
                    className={`px-4 py-2.5 rounded-lg text-xs font-bold tracking-wide transition flex items-center space-x-2 border cursor-pointer ${
                      settingsSubTab === 'tariff'
                        ? 'bg-blue-600 text-white border-blue-500 shadow-sm'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <TrendingUp
                      className={`h-4 w-4 shrink-0 ${
                        settingsSubTab === 'tariff' ? 'text-emerald-300' : 'text-emerald-600'
                      }`}
                    />
                    <span>Water Tariff &amp; Price Adjustments</span>
                  </button>
                </div>
              </div>

              {/* VIEW 1: ADMINISTRATOR PROFILE & DISTRICT SETTINGS */}
              {settingsSubTab === 'profile' && (
                <div className="space-y-6">
                  <div className="bg-white border border-slate-200 rounded-3xl p-8 max-w-3xl shadow-sm space-y-6">
                    <div className="border-b border-slate-100 pb-4">
                      <h3 className="text-base font-black text-slate-900 uppercase">Administrator Profile Settings</h3>
                      <p className="text-xs text-slate-500 mt-0.5">Manage your administrative credentials and security options.</p>
                    </div>

                    {profileSaveSuccess && (
                      <div className="bg-emerald-100 text-emerald-800 p-4 rounded-2xl text-xs font-bold flex items-center space-x-2">
                        <CheckCircle className="h-4 w-4 text-emerald-600" />
                        <span>Profile preferences successfully updated!</span>
                      </div>
                    )}

                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        handleSaveAdminProfile();
                      }}
                      className="space-y-4"
                    >
                      <div className="space-y-4">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <div>
                            <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1.5">Administrator Name</label>
                            <input
                              type="text"
                              autoComplete="name"
                              value={adminProfile.name}
                              onChange={(e) => setAdminProfile({ ...adminProfile, name: e.target.value })}
                              className="w-full bg-slate-50 border border-slate-200 rounded-xl py-2.5 px-3.5 text-xs text-slate-800 font-bold"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1.5">Email Address</label>
                            <input
                              type="email"
                              autoComplete="username"
                              value={adminProfile.email}
                              onChange={(e) => setAdminProfile({ ...adminProfile, email: e.target.value })}
                              className="w-full bg-slate-50 border border-slate-200 rounded-xl py-2.5 px-3.5 text-xs text-slate-800 font-medium"
                            />
                          </div>
                        </div>

                        <div className="border-t border-slate-100 pt-4 space-y-3">
                          <h4 className="text-xs font-black uppercase text-slate-800">Change Password Security</h4>
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                            <input
                              type="password"
                              autoComplete="current-password"
                              placeholder="Current Password"
                              value={adminProfile.currentPassword}
                              onChange={(e) => setAdminProfile({ ...adminProfile, currentPassword: e.target.value })}
                              className="bg-slate-50 border border-slate-200 rounded-xl py-2 px-3 text-xs"
                            />
                            <input
                              type="password"
                              autoComplete="new-password"
                              placeholder="New Password"
                              value={adminProfile.newPassword}
                              onChange={(e) => setAdminProfile({ ...adminProfile, newPassword: e.target.value })}
                              className="bg-slate-50 border border-slate-200 rounded-xl py-2 px-3 text-xs"
                            />
                            <input
                              type="password"
                              autoComplete="new-password"
                              placeholder="Confirm Password"
                              value={adminProfile.confirmPassword}
                              onChange={(e) => setAdminProfile({ ...adminProfile, confirmPassword: e.target.value })}
                              className="bg-slate-50 border border-slate-200 rounded-xl py-2 px-3 text-xs"
                            />
                          </div>
                        </div>
                      </div>

                      <div className="flex justify-end pt-4 border-t border-slate-100">
                        <button
                          type="submit"
                          className="px-6 py-3 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl text-xs uppercase tracking-wider transition shadow-md flex items-center space-x-2 cursor-pointer"
                        >
                          <ShieldCheck className="h-4 w-4" />
                          <span>Save Profile Changes</span>
                        </button>
                      </div>
                    </form>
                  </div>

                  {/* Official District Profile, Mission, Vision, Core Values & Staffing Structure */}
                  <div className="pt-4">
                    <DistrictProfileSection id="admin-district-profile" isDarkTheme={true} />
                  </div>
                </div>
              )}

              {/* VIEW 2: STAFF DIRECTORY */}
              {settingsSubTab === 'users' && (
                <div className="space-y-6">
                  {/* Quick Tariff Summary Banner */}
                  <div className="bg-gradient-to-r from-blue-900 via-indigo-950 to-slate-900 text-white p-5 rounded-3xl border border-blue-800/80 shadow-md flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                    <div className="flex items-center space-x-3.5">
                      <div className="p-3 bg-blue-500/20 rounded-2xl border border-blue-400/40 text-blue-300 shrink-0">
                        <SlidersHorizontal className="h-5 w-5" />
                      </div>
                      <div>
                        <div className="flex items-center space-x-2">
                          <span className="text-[10px] font-black uppercase tracking-wider text-emerald-300 bg-emerald-500/20 px-2 py-0.5 rounded-md border border-emerald-400/40">
                            Active Tariff: {activeTariff.resolutionNumber}
                          </span>
                          <span className="text-[11px] text-slate-300 font-mono">
                            Effective: {activeTariff.effectiveDate}
                          </span>
                        </div>
                        <p className="text-xs text-slate-200 mt-1 font-medium">
                          0 m³ = <strong className="text-slate-100 font-mono">₱0.00</strong> • Residential: <strong className="text-emerald-400 font-mono">₱{activeTariff.residential.baseMinCharge.toFixed(2)} min (1–10 m³)</strong> • Commercial: <strong className="text-blue-400 font-mono">₱{activeTariff.commercial.baseMinCharge.toFixed(2)} min (1–10 m³)</strong> • Franchise Tax: <strong className="text-indigo-300 font-mono">{(activeTariff.franchiseTaxRate * 100).toFixed(0)}%</strong> • Late Penalty: <strong className="text-amber-300 font-mono">{(activeTariff.latePaymentSurchargeRate * 100).toFixed(0)}%</strong>
                        </p>
                      </div>
                    </div>

                    <button
                      onClick={() => setSettingsSubTab('tariff')}
                      className="px-4 py-2.5 bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs rounded-xl transition flex items-center space-x-2 shadow-md cursor-pointer shrink-0"
                    >
                      <TrendingUp className="h-4 w-4" />
                      <span>Adjust Rates / Set Price Hike</span>
                    </button>
                  </div>

                  {/* Staff List Search & Table */}
                  {(() => {
                    const filteredStaffUsers = staffList.filter(st =>
                      smartMatch(staffSearch, [
                        st.id,
                        st.name,
                        st.email,
                        st.role,
                        st.department,
                        st.status
                      ])
                    );
                    const paginatedStaff = filteredStaffUsers.slice((staffPage - 1) * 10, staffPage * 10);
                    return (
                      <>
                        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                          <div>
                            <h3 className="text-sm font-extrabold text-slate-950 uppercase tracking-wider">Admin Staff & System Permissions</h3>
                            <p className="text-xs text-slate-500 mt-0.5">Manage administrative portal users and role access levels.</p>
                          </div>
                          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 w-full lg:w-auto">
                            <div className="w-full sm:w-80">
                              <SmartSearchBar
                                variant="light"
                                value={staffSearch}
                                onChange={setStaffSearch}
                                resultCount={filteredStaffUsers.length}
                                totalCount={staffList.length}
                                placeholder="Smart search staff ID, name, email, role, or dept..."
                                id="admin-staff-smart-search"
                              />
                            </div>
                            <div className="flex items-center gap-2 px-3.5 py-2 bg-slate-900 border border-slate-800 rounded-xl text-xs text-slate-300 shrink-0">
                              <ShieldCheck className="h-4 w-4 text-emerald-400" />
                              <span>RBAC Managed</span>
                            </div>
                          </div>
                        </div>

                        <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
                          <div className="overflow-x-auto">
                            <table className="min-w-full text-xs text-left">
                              <thead className="bg-slate-950 text-slate-300 font-bold uppercase border-b border-slate-800 text-[10px] tracking-wider">
                                <tr>
                                  <th className="px-6 py-4">Staff ID</th>
                                  <th className="px-6 py-4">Name & Email</th>
                                  <th className="px-6 py-4">Role Title</th>
                                  <th className="px-6 py-4">Department</th>
                                  <th className="px-6 py-4">Status</th>
                                  <th className="px-6 py-4 text-right">Actions</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-800/80 font-medium text-slate-200 bg-slate-900">
                                {paginatedStaff.map((st, sIdx) => (
                                  <tr
                                    key={`staff-user-${st.id || ''}-${st.email || ''}-${sIdx}`}
                                    onClick={() => setViewingStaffDetailModal({ ...st, isFieldOfficer: false })}
                                    title="Click row to view complete staff profile & role permissions"
                                    className="hover:bg-slate-800/70 transition cursor-pointer"
                                  >
                                    <td className="px-6 py-4 font-mono font-bold text-white">{st.id}</td>
                                    <td className="px-6 py-4">
                                      <span className="font-extrabold text-white block">{st.name}</span>
                                      <span className="text-slate-400 text-[10px] font-mono">{st.email}</span>
                                    </td>
                                    <td className="px-6 py-4 font-bold text-sky-400">{st.role}</td>
                                    <td className="px-6 py-4 text-slate-300">{st.department}</td>
                                    <td className="px-6 py-4">
                                      <span className="bg-emerald-950/80 text-emerald-300 border border-emerald-800/80 font-bold px-2.5 py-1 rounded-full text-[10px] uppercase">
                                        {st.status}
                                      </span>
                                    </td>
                                    <td className="px-6 py-4 text-right space-x-2" onClick={(e) => e.stopPropagation()}>
                                      <button
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setEditingStaffModal({ ...st });
                                        }}
                                        className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-sky-300 border border-slate-700 font-bold text-[10px] uppercase rounded-lg transition cursor-pointer"
                                      >
                                        Edit
                                      </button>
                                      <button
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          toast.info('Password Reset Initiated', `Password reset notification initiated for ${st.email}`);
                                        }}
                                        className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-[10px] uppercase rounded-lg transition cursor-pointer"
                                      >
                                        Reset Pwd
                                      </button>
                                      <button
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          handleDeleteStaff(st);
                                        }}
                                        className="px-2.5 py-1 bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold text-[10px] uppercase rounded-lg transition cursor-pointer"
                                      >
                                        Terminate
                                      </button>
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                          <TablePagination
                            currentPage={staffPage}
                            totalItems={filteredStaffUsers.length}
                            pageSize={10}
                            onPageChange={setStaffPage}
                            itemName="staff users"
                          />
                        </div>
                      </>
                    );
                  })()}
                </div>
              )}

              {/* VIEW 3: TARIFF RATES & PRICE HIKE MANAGER */}
              {settingsSubTab === 'tariff' && (
                <TariffRateManager
                  currentUser={currentUser}
                  consumers={consumers}
                  setConsumers={setConsumers}
                  readings={readings}
                  setReadings={setReadings}
                  setAnnouncements={setAnnouncements}
                  onTariffApplied={(newConfig) => {
                    setActiveTariff(newConfig);
                    loadAllDataFromStore(false);
                  }}
                />
              )}
            </div>
          )}

          {/* 11. BARANGAYS MODULE */}
          {activeTab === 'barangays' && (() => {
            // Robust synchronization & mapping of consumers to their Barangay and Zone
            const getConsumersForBarangay = (bg: Barangay) => {
              const bgName = (bg.name || '').trim().toLowerCase();
              const bgId = (bg.id || '').trim().toLowerCase();
              const bgCode = (bg.code || '').trim().toLowerCase();

              return consumers.filter(c => {
                // 1. Direct Barangay ID match
                if (c.barangayId && c.barangayId.trim().toLowerCase() === bgId) return true;

                // 2. Exact or normalized barangay name match
                const cBarangay = (c.barangay || '').trim().toLowerCase();
                if (cBarangay) {
                  if (cBarangay === bgName) return true;
                  if (cBarangay.includes(bgName) || bgName.includes(cBarangay)) return true;
                  const cleanC = cBarangay.replace(/\./g, '').replace(/santa/g, 'sta');
                  const cleanBg = bgName.replace(/\./g, '').replace(/santa/g, 'sta');
                  if (cleanC === cleanBg) return true;
                }

                // 3. Address match
                const cAddr = (c.address || '').trim().toLowerCase();
                if (cAddr) {
                  if (cAddr.includes(bgName)) return true;
                  if (bgCode && cAddr.includes(bgCode)) return true;
                  const cleanAddr = cAddr.replace(/\./g, '').replace(/santa/g, 'sta');
                  const cleanBg = bgName.replace(/\./g, '').replace(/santa/g, 'sta');
                  if (cleanAddr.includes(cleanBg)) return true;
                }

                // 4. Fallback check for Poblacion if no other barangay matches
                if (bg.code === 'PB-01') {
                  const matchesOther = barangayList.some(other => {
                    if (other.id === bg.id) return false;
                    const otherName = (other.name || '').trim().toLowerCase();
                    const otherCode = (other.code || '').trim().toLowerCase();
                    const cleanOther = otherName.replace(/\./g, '').replace(/santa/g, 'sta');
                    return (c.barangayId && c.barangayId.trim().toLowerCase() === other.id.trim().toLowerCase()) ||
                           (cBarangay && (cBarangay === otherName || cBarangay.replace(/\./g, '').replace(/santa/g, 'sta') === cleanOther)) ||
                           (cAddr && (cAddr.includes(otherName) || (otherCode && cAddr.includes(otherCode))));
                  });
                  if (!matchesOther) return true;
                }

                return false;
              });
            };

            return (
              <div className="space-y-6 animate-fade-in" id="barangays-tab">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <h3 className="text-base sm:text-lg font-black text-white uppercase tracking-wider font-sans">Barangays & Service Area Zones</h3>
                    <p className="text-xs text-slate-400 font-medium mt-0.5">Municipal water distribution zones, collection schedules, and real-time consumer synchronization in Tagoloan.</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="flex items-center gap-2 px-3.5 py-2 bg-slate-900 border border-slate-800 rounded-xl text-xs text-slate-300">
                      <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
                      <span className="font-bold text-white">{consumers.length}</span> Total Consumers Synced Across <span className="font-bold text-white">{barangayList.length}</span> Barangays
                    </div>
                    <button
                      type="button"
                      onClick={handleSyncConsumersAndBarangays}
                      disabled={isSyncingBarangays}
                      className="px-3.5 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-bold transition flex items-center space-x-1.5 shadow-md cursor-pointer disabled:opacity-50"
                      title="Validate and synchronize every consumer into their respective Barangay and Sitio Zone"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${isSyncingBarangays ? 'animate-spin' : ''}`} />
                      <span>{isSyncingBarangays ? 'Syncing...' : 'Sync Consumers & Zones'}</span>
                    </button>
                  </div>
                </div>

                <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 shadow-xl">
                  <SmartSearchBar
                    variant="dark"
                    value={barangayOverviewSearch}
                    onChange={setBarangayOverviewSearch}
                    resultCount={
                      barangayList.filter(bg => {
                        const bgConsumers = getConsumersForBarangay(bg);
                        return smartMatch(barangayOverviewSearch, [
                          bg.name,
                          bg.code,
                          bg.supervisor,
                          bg.schedule,
                          ...bgConsumers.flatMap(c => [c.name, c.accountNumber, c.meterNumber, c.sitioZone, c.contactNumber])
                        ]);
                      }).length
                    }
                    totalCount={barangayList.length}
                    placeholder="Smart search barangay zone, code, supervisor, sitio, or any consumer name / account # inside..."
                    id="admin-barangays-overview-smart-search"
                  />
                </div>

                {/* Barangay Cards Grid */}
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                  {barangayList
                    .filter(bg => {
                      const bgConsumers = getConsumersForBarangay(bg);
                      return smartMatch(barangayOverviewSearch, [
                        bg.name,
                        bg.code,
                        bg.supervisor,
                        bg.schedule,
                        ...bgConsumers.flatMap(c => [c.name, c.accountNumber, c.meterNumber, c.sitioZone, c.contactNumber])
                      ]);
                    })
                    .map((bg, bgIdx) => {
                    const bgConsumers = getConsumersForBarangay(bg);
                    const activeCount = bgConsumers.filter(c => c.status === 'active').length;
                    const pendingCount = bgConsumers.filter(c => isPendingConsumerStatus(c.status)).length;
                    const inactiveCount = bgConsumers.filter(c => c.status === 'inactive').length;
                    const activeMeters = bgConsumers.filter(c => c.meterNumber && c.status === 'active').length;
                    const resCount = bgConsumers.filter(c => (c.consumerType || 'Residential') === 'Residential').length;
                    const commCount = bgConsumers.filter(c => c.consumerType === 'Commercial').length;
                    const uniqueSitios = Array.from(new Set(bgConsumers.map(c => (c.sitioZone || '').trim()).filter(Boolean)));

                    return (
                      <div 
                        key={`bg-card-${bg.id || bg.code || bgIdx}-${bgIdx}`} 
                        onClick={() => {
                          setSelectedBarangayForDetail(bg);
                          setBarangaySearchQuery('');
                          setBarangayZoneFilter('all');
                          setBarangayStatusFilter('all');
                          setBarangayConsumersPage(1);
                          setExpandedBarangayConsumerId(null);
                        }}
                        className="bg-slate-900 border border-slate-800 rounded-3xl p-6 shadow-xl space-y-4 hover:border-blue-500/80 hover:shadow-2xl hover:scale-[1.01] transition-all cursor-pointer group flex flex-col justify-between relative overflow-hidden"
                      >
                        <div className="space-y-4">
                          <div className="flex justify-between items-start">
                            <div>
                              <div className="flex items-center gap-2">
                                <h4 className="text-base font-black text-white group-hover:text-blue-400 transition-colors">{bg.name}</h4>
                                <span className="text-[10px] font-mono font-bold text-sky-400 bg-slate-950 px-2 py-0.5 rounded border border-slate-800">
                                  {bg.code || 'ZONE'}
                                </span>
                              </div>
                              <span className="text-[11px] text-slate-400 font-medium">Tagoloan Water District Coverage Area</span>
                            </div>
                            <div className="p-2.5 rounded-2xl bg-blue-950/60 border border-blue-800/70 text-blue-400 group-hover:bg-blue-600 group-hover:text-white transition-all shadow-xs">
                              <MapPin className="h-5 w-5" />
                            </div>
                          </div>

                          {/* Connection Metrics */}
                          <div className="grid grid-cols-2 gap-2 text-xs bg-slate-950 p-3.5 rounded-2xl border border-slate-800/80">
                            <div>
                              <span className="text-[10px] text-slate-400 font-bold uppercase block">Consumers</span>
                              <span className="font-extrabold text-white text-sm flex items-center gap-1.5">
                                {bgConsumers.length} Total
                                {pendingCount > 0 && (
                                  <span className="text-[9px] px-1.5 py-0.2 bg-amber-950/80 text-amber-400 rounded border border-amber-800/60 font-semibold">
                                    {pendingCount} new
                                  </span>
                                )}
                              </span>
                            </div>
                            <div>
                              <span className="text-[10px] text-slate-400 font-bold uppercase block">Active Meters</span>
                              <span className="font-bold text-emerald-400 text-sm">{activeMeters} installed</span>
                            </div>
                            <div className="pt-2 border-t border-slate-900 col-span-2 flex items-center justify-between text-[11px] text-slate-400">
                              <span>Classification:</span>
                              <span className="font-bold text-slate-200">{resCount} Res • {commCount} Comm</span>
                            </div>
                          </div>

                          {/* Zone / Sitio Coverage Preview with Consumer Counts */}
                          <div className="space-y-1.5">
                            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">Zones & Sitios</span>
                            <div className="flex flex-wrap gap-1.5">
                              {uniqueSitios.length > 0 ? (
                                uniqueSitios.slice(0, 3).map((st, sIdx) => {
                                  const countInSitio = bgConsumers.filter(c => (c.sitioZone || '').trim() === st).length;
                                  return (
                                    <span key={`st-chip-${sIdx}`} className="text-[10px] font-mono px-2 py-0.5 bg-slate-800/80 text-slate-300 rounded border border-slate-700/80 flex items-center gap-1">
                                      <span>{st}</span>
                                      <span className="text-sky-400 font-bold">({countInSitio})</span>
                                    </span>
                                  );
                                })
                              ) : (
                                <span className="text-[10px] text-slate-500 italic">Central Service Zone</span>
                              )}
                              {uniqueSitios.length > 3 && (
                                <span className="text-[10px] font-mono px-1.5 py-0.5 bg-slate-800 text-slate-400 rounded">
                                  +{uniqueSitios.length - 3} more
                                </span>
                              )}
                            </div>
                          </div>

                          {/* Supervisor & Rate */}
                          <div className="text-[11px] text-slate-400 flex justify-between items-center pt-2 border-t border-slate-800/80">
                            <span className="truncate max-w-[160px]" title={bg.supervisor || 'District Lead'}>
                              Lead: <strong className="text-slate-200">{bg.supervisor || 'District Lead'}</strong>
                            </span>
                            <span className="font-mono font-bold text-emerald-400 bg-emerald-950/50 px-2 py-0.5 rounded border border-emerald-800/60 shrink-0">
                              ₱{bg.ratePerM3}/m³
                            </span>
                          </div>
                        </div>

                        {/* Card Action Buttons */}
                        <div className="flex items-center justify-between pt-3 border-t border-slate-800 gap-2">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedBarangayForDetail(bg);
                              setBarangaySearchQuery('');
                              setBarangayZoneFilter('all');
                              setBarangayStatusFilter('all');
                              setBarangayConsumersPage(1);
                              setExpandedBarangayConsumerId(null);
                            }}
                            className="flex-1 py-2 px-3 bg-blue-600/20 hover:bg-blue-600 text-blue-300 hover:text-white rounded-xl text-xs font-bold transition flex items-center justify-center space-x-1.5 border border-blue-500/30 cursor-pointer shadow-xs"
                          >
                            <Users className="h-3.5 w-3.5" />
                            <span>View Consumers ({bgConsumers.length}) & Details</span>
                            <ChevronRight className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setEditingBarangayModal({ ...bg });
                            }}
                            className="p-2 bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white rounded-xl text-xs font-bold transition border border-slate-700 cursor-pointer"
                            title="Edit Zone Parameters"
                          >
                            <Edit2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })()}


          </>
          )}

        </div>
      </main>

      {/* 11. BARANGAY CONSUMERS & ZONE DETAILS DRILL-DOWN ROOT OVERLAY MODAL */}
      {selectedBarangayForDetail && (() => {
        const bg = barangayList.find(b => b.id === selectedBarangayForDetail.id) || selectedBarangayForDetail;
        const allInBarangay = getConsumersForBarangay(bg);
        const uniqueSitios = Array.from(new Set(allInBarangay.map(c => (c.sitioZone || '').trim()).filter(Boolean)));
        const activeMeters = allInBarangay.filter(c => c.meterNumber && c.status === 'active').length;
        const activeCount = allInBarangay.filter(c => c.status === 'active').length;
        const pendingCount = allInBarangay.filter(c => isPendingConsumerStatus(c.status)).length;
        const resCount = allInBarangay.filter(c => (c.consumerType || 'Residential') === 'Residential').length;
        const commCount = allInBarangay.filter(c => c.consumerType === 'Commercial').length;
        const totalArrearsInBarangay = allInBarangay.reduce((sum, c) => sum + (Number(c.outstandingBalance) || 0), 0);

        // Filter consumers based on search, zone, status, and category
        const filteredModalConsumers = allInBarangay.filter(c => {
          if (barangayZoneFilter !== 'all') {
            if ((c.sitioZone || '').trim() !== barangayZoneFilter) return false;
          }
          if (barangayStatusFilter !== 'all') {
            if (c.status !== barangayStatusFilter) return false;
          }
          if (barangayCategoryFilter !== 'all') {
            if ((c.consumerType || 'Residential') !== barangayCategoryFilter) return false;
          }
          return smartMatch(barangaySearchQuery, [
            c.name,
            c.accountNumber,
            c.meterNumber,
            c.sitioZone,
            c.contactNumber,
            c.email,
            c.address,
            c.consumerType,
            c.status
          ]);
        });

        const paginatedBarangayConsumers = filteredModalConsumers.slice(
          (barangayConsumersPage - 1) * 10,
          barangayConsumersPage * 10
        );

        return (
          <Modal
            isOpen={true}
            onClose={() => setSelectedBarangayForDetail(null)}
            size="2xl"
            maxHeightClass="max-h-[88vh]"
            zIndexClass="z-[110]"
            ariaLabel={`Barangay ${bg.name} Details`}
          >
              {/* Modal Header */}
              <ModalHeader
                code={bg.code || 'ZONE'}
                eyebrow={
                  <span className="inline-flex items-center gap-1.5">
                    <span className="font-mono tabular-nums text-emerald-400">{allInBarangay.length} Consumers</span>
                    <span aria-hidden="true" className="text-slate-600">·</span>
                    <span className="truncate">Lead: <span className="text-slate-200 font-medium">{bg.supervisor || 'Operations Lead'}</span></span>
                  </span>
                }
                title={`Barangay ${bg.name}`}
                tone="info"
                icon={<MapPin className="h-4 w-4" />}
                actions={
                  <ModalButton
                    variant="secondary"
                    size="sm"
                    onClick={() => setEditingBarangayModal({ ...bg })}
                    className="hidden sm:inline-flex"
                    title="Edit Zone Parameters & Tariff"
                  >
                    <Edit2 className="h-3.5 w-3.5 text-sky-400" />
                    <span>Edit Zone</span>
                  </ModalButton>
                }
                onClose={() => setSelectedBarangayForDetail(null)}
                closeLabel="Close Barangay details"
              />

              {/* Modal Scrollable Body */}
              <div className="overflow-y-auto px-5 py-4 space-y-4 flex-1 min-h-0">
                {/* 5 Summary Stat Metrics */}
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                  <div className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 shadow-xs space-y-1">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">Total Consumers</span>
                    <span className="text-xl sm:text-2xl font-black text-white">{allInBarangay.length}</span>
                    <span className="text-[10px] text-slate-500 block truncate">
                      {activeCount} active • {pendingCount} pending
                    </span>
                  </div>

                  <div className="p-3.5 rounded-2xl bg-emerald-950/30 border border-emerald-900/50 shadow-xs space-y-1">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-400 block">Active Meters</span>
                    <span className="text-xl sm:text-2xl font-black text-emerald-300">{activeMeters}</span>
                    <span className="text-[10px] text-emerald-400/70 block truncate">Operational connections</span>
                  </div>

                  <div className="p-3.5 rounded-2xl bg-blue-950/30 border border-blue-900/50 shadow-xs space-y-1">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-blue-400 block">Classification</span>
                    <span className="text-base sm:text-lg font-black text-blue-200">{resCount} Res • {commCount} Comm</span>
                    <span className="text-[10px] text-blue-400/70 block truncate">Connection types</span>
                  </div>

                  <div className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 shadow-xs space-y-1">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">Tariff & Cycle</span>
                    <span className="text-base sm:text-lg font-mono font-black text-emerald-400">₱{Number(bg.ratePerM3 || 0).toFixed(2)}/m³</span>
                    <span className="text-[10px] text-slate-400 block truncate" title={bg.schedule}>{bg.schedule || 'Monthly'}</span>
                  </div>

                  <div className="p-3.5 rounded-2xl bg-amber-950/20 border border-amber-900/40 shadow-xs space-y-1 col-span-2 sm:col-span-1">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-amber-400 block">Outstanding Dues</span>
                    <span className="text-base sm:text-lg font-mono font-black text-amber-300">₱{totalArrearsInBarangay.toFixed(2)}</span>
                    <span className="text-[10px] text-amber-400/70 block truncate">Total receivables</span>
                  </div>
                </div>

                {/* Zone / Sitio Filter Matrix */}
                {uniqueSitios.length > 0 && (
                  <div className="bg-slate-950/80 p-4 rounded-2xl border border-slate-800/80 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
                        <Route className="h-3.5 w-3.5 text-blue-400" />
                        <span>Filter by Sitio / Service Zone</span>
                      </span>
                      <span className="text-[11px] text-slate-400 font-mono">{uniqueSitios.length} zones recorded</span>
                    </div>
                    <div className="flex flex-wrap gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setBarangayZoneFilter('all')}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                          barangayZoneFilter === 'all'
                            ? 'bg-blue-600 text-white shadow-xs'
                            : 'bg-slate-900 text-slate-300 border border-slate-800 hover:bg-slate-850'
                        }`}
                      >
                        All Zones ({allInBarangay.length})
                      </button>
                      {uniqueSitios.map((st, sIdx) => {
                        const stCount = allInBarangay.filter(c => (c.sitioZone || '').trim() === st).length;
                        return (
                          <button
                            key={`filter-st-${sIdx}`}
                            type="button"
                            onClick={() => setBarangayZoneFilter(st)}
                            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer flex items-center gap-1.5 ${
                              barangayZoneFilter === st
                                ? 'bg-blue-600 text-white shadow-xs'
                                : 'bg-slate-900 text-slate-300 border border-slate-800 hover:bg-slate-850'
                            }`}
                          >
                            <span>{st}</span>
                            <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-black/40 text-slate-200 font-mono font-bold">
                              {stCount}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Search and Filters Bar */}
                <div className="flex flex-col sm:flex-row items-center justify-between gap-3 bg-slate-950 p-3.5 rounded-2xl border border-slate-800">
                  <div className="flex-1 w-full">
                    <SmartSearchBar
                      variant="dark"
                      value={barangaySearchQuery}
                      onChange={setBarangaySearchQuery}
                      resultCount={filteredModalConsumers.length}
                      totalCount={allInBarangay.length}
                      placeholder={`Smart search in ${bg.name} by name, account #, meter #, sitio, phone, or address...`}
                      id="admin-barangay-modal-smart-search"
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                    <select
                      value={barangayStatusFilter}
                      onChange={(e) => setBarangayStatusFilter(e.target.value)}
                      className="bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-xs font-bold text-slate-200 focus:outline-none cursor-pointer"
                    >
                      <option value="all">All Statuses</option>
                      <option value="active">Active Only</option>
                      <option value="pending_approval">Pending Approval</option>
                      <option value="inactive">Inactive</option>
                    </select>

                    <select
                      value={barangayCategoryFilter}
                      onChange={(e) => setBarangayCategoryFilter(e.target.value)}
                      className="bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-xs font-bold text-slate-200 focus:outline-none cursor-pointer"
                    >
                      <option value="all">All Types</option>
                      <option value="Residential">Residential</option>
                      <option value="Commercial">Commercial</option>
                    </select>

                    {(barangaySearchQuery || barangayZoneFilter !== 'all' || barangayStatusFilter !== 'all' || barangayCategoryFilter !== 'all') && (
                      <button
                        type="button"
                        onClick={() => {
                          setBarangaySearchQuery('');
                          setBarangayZoneFilter('all');
                          setBarangayStatusFilter('all');
                          setBarangayCategoryFilter('all');
                        }}
                        className="px-3 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-bold transition cursor-pointer shrink-0"
                      >
                        Reset
                      </button>
                    )}
                  </div>
                </div>

                {/* Detailed Consumers Table */}
                <div className="bg-slate-950 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs text-left border-collapse">
                      <thead className="bg-slate-900 text-slate-300 uppercase text-[10px] tracking-wider font-extrabold border-b border-slate-800">
                        <tr>
                          <th className="py-3 px-4">Account Number</th>
                          <th className="py-3 px-4">Consumer Name</th>
                          <th className="py-3 px-4">Sitio / Zone</th>
                          <th className="py-3 px-4">Meter Tag &amp; Brand</th>
                          <th className="py-3 px-4">Category</th>
                          <th className="py-3 px-4">Outstanding Due</th>
                          <th className="py-3 px-4">Status</th>
                          <th className="py-3 px-4 text-right">Details &amp; Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/80 text-slate-200 font-medium">
                        {paginatedBarangayConsumers.length > 0 ? (
                          paginatedBarangayConsumers.map((c, cIdx) => {
                            const isPending = !c.accountNumber || String(c.accountNumber).toUpperCase().startsWith('PENDING') || isPendingConsumerStatus(c.status);
                            const consumerKey = String(c.accountNumber || c.id || `c-${cIdx}`);
                            const isExpanded = expandedBarangayConsumerId === consumerKey;

                            return (
                              <React.Fragment key={`bg-con-${consumerKey}`}>
                                <tr
                                  onClick={() => handleOpenConsumerModal(c, 'view')}
                                  title="Click row to open complete consumer account details"
                                  className={`hover:bg-slate-900/70 transition cursor-pointer ${isExpanded ? 'bg-slate-900/80' : ''}`}
                                >
                                  <td className="py-3 px-4 font-mono font-bold whitespace-nowrap">
                                    {isPending ? (
                                      <span className="text-amber-400 bg-amber-950/80 px-2 py-0.5 rounded border border-amber-800 text-[11px]">
                                        Pending Issuance
                                      </span>
                                    ) : (
                                      <span className="text-sky-400 bg-slate-900 px-2 py-0.5 rounded border border-slate-800">
                                        #{c.accountNumber}
                                      </span>
                                    )}
                                  </td>
                                  <td className="py-3 px-4">
                                    <p className="font-bold text-white leading-tight">{c.name}</p>
                                    <p className="text-[10px] text-slate-400 truncate max-w-[180px]">{c.email || c.contactNumber || 'No contact on file'}</p>
                                  </td>
                                  <td className="py-3 px-4 whitespace-nowrap">
                                    <span className="inline-block px-2.5 py-0.5 rounded-md bg-slate-900 text-slate-300 font-mono text-[11px] border border-slate-800">
                                      {c.sitioZone || 'Central Zone'}
                                    </span>
                                  </td>
                                  <td className="py-3 px-4 whitespace-nowrap font-mono">
                                    {c.meterNumber ? (
                                      <span className="text-white font-bold">{c.meterNumber} <span className="text-slate-400 text-[10px]">({c.meterBrand || 'EVER'})</span></span>
                                    ) : (
                                      <span className="text-slate-500 italic">No meter linked</span>
                                    )}
                                  </td>
                                  <td className="py-3 px-4 whitespace-nowrap">
                                    <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                      c.consumerType === 'Commercial'
                                        ? 'bg-purple-950 text-purple-300 border border-purple-800'
                                        : 'bg-blue-950 text-blue-300 border border-blue-800'
                                    }`}>
                                      {c.consumerType || 'Residential'}
                                    </span>
                                  </td>
                                  <td className="py-3 px-4 whitespace-nowrap font-mono">
                                    {(Number(c.outstandingBalance) || 0) > 0 ? (
                                      <span className="text-amber-400 font-bold">₱{(Number(c.outstandingBalance) || 0).toFixed(2)}</span>
                                    ) : (
                                      <span className="text-emerald-400 font-bold">₱0.00</span>
                                    )}
                                  </td>
                                  <td className="py-3 px-4 whitespace-nowrap">
                                    <span className={`inline-block px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase border ${
                                      c.status === 'active'
                                        ? 'bg-emerald-950 text-emerald-300 border-emerald-800'
                                        : isPendingConsumerStatus(c.status)
                                        ? 'bg-amber-950 text-amber-300 border-amber-800'
                                        : 'bg-slate-800 text-slate-400 border-slate-700'
                                    }`}>
                                      {c.status === 'pending_approval'
                                        ? 'Pending Approval'
                                        : c.status === 'pending_installation'
                                        ? 'Pending Installation'
                                        : c.status === 'installation_not_scheduled'
                                        ? 'Installation Not Scheduled'
                                        : c.status}
                                    </span>
                                  </td>
                                  <td className="py-3 px-4 text-right whitespace-nowrap space-x-1.5" onClick={(e) => e.stopPropagation()}>
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setExpandedBarangayConsumerId(isExpanded ? null : consumerKey);
                                      }}
                                      className={`px-2.5 py-1 rounded-lg text-xs font-bold transition cursor-pointer border inline-flex items-center gap-1 ${
                                        isExpanded
                                          ? 'bg-blue-600 text-white border-blue-500'
                                          : 'bg-slate-800 hover:bg-slate-700 text-sky-300 border-slate-700'
                                      }`}
                                      title={isExpanded ? 'Collapse Quick Details' : 'View Quick Details'}
                                    >
                                      <span>{isExpanded ? 'Hide' : 'Details'}</span>
                                      {isExpanded ? <ChevronUp className="h-3 w-3 inline" /> : <ChevronDown className="h-3 w-3 inline" />}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleOpenConsumerModal(c, 'view');
                                      }}
                                      className="px-2.5 py-1 bg-slate-800 hover:bg-blue-600 text-slate-200 hover:text-white rounded-lg text-xs font-bold transition cursor-pointer border border-slate-700"
                                      title="View Full Profile & Ledger"
                                    >
                                      Profile
                                    </button>
                                  </td>
                                </tr>

                                {/* Expandable Consumer Details Drawer */}
                                {isExpanded && (
                                  <tr className="bg-slate-900/90 border-b border-slate-800">
                                    <td colSpan={8} className="p-4 bg-slate-950/80 border-t border-slate-800/80">
                                      <div className="bg-slate-900 p-4 rounded-2xl border border-slate-800 space-y-3">
                                        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-800">
                                          <div className="flex items-center gap-2">
                                            <span className="font-mono font-bold text-sky-400 text-xs">#{c.accountNumber || 'PENDING'}</span>
                                            <span className="text-xs font-bold text-white">{c.name}</span>
                                            <span className="text-[10px] px-2 py-0.5 rounded bg-slate-800 text-slate-300 font-mono">
                                              Barangay {bg.name} ({c.sitioZone || 'Central Zone'})
                                            </span>
                                          </div>
                                          <button
                                            type="button"
                                            onClick={() => {
                                              setSelectedConsumerModal(c);
                                            }}
                                            className="px-3 py-1 bg-blue-600 hover:bg-blue-500 text-white rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1.5"
                                          >
                                            <ExternalLink className="h-3.5 w-3.5" />
                                            <span>Open Full Profile & Ledger</span>
                                          </button>
                                        </div>

                                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                                          <div className="p-3 bg-slate-950 rounded-xl border border-slate-800/80 space-y-1">
                                            <span className="text-[10px] text-slate-400 font-bold uppercase block">Registered Address</span>
                                            <p className="font-semibold text-slate-200">{c.address || `${c.sitioZone || 'Central'}, ${bg.name}, Tagoloan`}</p>
                                            <span className="text-[10px] text-slate-500 block">Designated Zone: {c.sitioZone || 'Zone 1'}</span>
                                          </div>

                                          <div className="p-3 bg-slate-950 rounded-xl border border-slate-800/80 space-y-1">
                                            <span className="text-[10px] text-slate-400 font-bold uppercase block">Contact Information</span>
                                            <p className="font-semibold text-slate-200">{c.contactNumber || 'No phone recorded'}</p>
                                            <p className="text-[11px] text-slate-400 truncate">{c.email || 'No email recorded'}</p>
                                          </div>

                                          <div className="p-3 bg-slate-950 rounded-xl border border-slate-800/80 space-y-1">
                                            <span className="text-[10px] text-slate-400 font-bold uppercase block">Water Meter Specs</span>
                                            <p className="font-semibold text-emerald-400 font-mono">{c.meterNumber || 'Unassigned Meter'}</p>
                                            <p className="text-[10px] text-slate-400">Brand: {c.meterBrand || 'EVER Standard'} • Size: {c.meterSize || '1/2"'}</p>
                                          </div>

                                          <div className="p-3 bg-slate-950 rounded-xl border border-slate-800/80 space-y-1">
                                            <span className="text-[10px] text-slate-400 font-bold uppercase block">Reading & Billing Cycle</span>
                                            <p className="font-semibold text-sky-300">{bg.schedule || 'Monthly Schedule'}</p>
                                            <p className="text-[10px] text-slate-400 font-mono">Current Tariff: ₱{Number(bg.ratePerM3 || 0).toFixed(2)}/m³</p>
                                          </div>
                                        </div>
                                      </div>
                                    </td>
                                  </tr>
                                )}
                              </React.Fragment>
                            );
                          })
                        ) : (
                          <tr>
                            <td colSpan={8} className="py-12 text-center text-slate-400">
                              <p className="font-bold text-white text-sm">No consumers match your filter in Barangay {bg.name}</p>
                              <p className="text-xs text-slate-500 mt-1">Try resetting the search query or selecting "All Zones".</p>
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>

                  <TablePagination
                    currentPage={barangayConsumersPage}
                    totalItems={filteredModalConsumers.length}
                    pageSize={10}
                    onPageChange={setBarangayConsumersPage}
                    itemName="consumers"
                  />
                </div>
              </div>

              {/* Modal Footer */}
              <div className="bg-slate-950 px-4 sm:px-5 py-2.5 border-t border-slate-800 flex flex-wrap items-center justify-between gap-2 shrink-0">
                <span className="text-xs text-slate-400">
                  Showing <strong className="text-white font-mono tabular-nums">{filteredModalConsumers.length}</strong> of <strong className="text-white font-mono tabular-nums">{allInBarangay.length}</strong> consumers in Barangay {bg.name}
                </span>
                <div className="flex items-center gap-2">
                  <ModalButton
                    variant="secondary"
                    size="sm"
                    onClick={() => setEditingBarangayModal({ ...bg })}
                    className="sm:hidden"
                  >
                    Edit Zone
                  </ModalButton>
                  <ModalButton
                    variant="primary"
                    size="sm"
                    onClick={() => setSelectedBarangayForDetail(null)}
                  >
                    Close Details
                  </ModalButton>
                </div>
              </div>
          </Modal>
        );
      })()}

      {/* DIAL PHOTO INSPECTION OVERLAY MODAL */}
      <Modal
        isOpen={Boolean(selectedPhotoUrl)}
        onClose={() => { setSelectedPhotoUrl(null); setSelectedPhotoAccount(null); }}
        size="md"
        zIndexClass="z-50"
        id="dial-photo-modal"
        ariaLabel="Meter Face Photo Validator"
      >
        <ModalHeader
          eyebrow={`Account #${selectedPhotoAccount || 'N/A'}`}
          title="Meter Face Photo Validator"
          tone="info"
          icon={<Camera className="h-4 w-4" />}
          onClose={() => { setSelectedPhotoUrl(null); setSelectedPhotoAccount(null); }}
        />
        <ModalBody>
          <div className="rounded-xl overflow-hidden border border-slate-800 bg-slate-950 p-2 relative flex items-center justify-center min-h-[280px]">
            <img 
              src={selectedPhotoUrl || ''} 
              alt="Meter face verification file" 
              className="max-h-[360px] w-auto object-contain rounded-lg shadow"
              referrerPolicy="no-referrer"
              onError={(e) => {
                (e.target as HTMLElement).style.display = 'none';
                const fb = document.getElementById('meter-dial-fallback-view');
                if (fb) fb.style.display = 'flex';
              }}
            />
            <div id="meter-dial-fallback-view" style={{ display: 'none' }} className="flex-col items-center justify-center p-6 text-center space-y-2.5 bg-slate-900/90 rounded-xl border border-slate-800">
              <Activity className="h-12 w-12 text-amber-400 mx-auto" />
              <div>
                <p className="text-sm font-bold text-white">Field Meter Dial Photo Verified</p>
                <p className="text-xs text-slate-400 mt-0.5">Recorded Index for Account: {selectedPhotoAccount}</p>
              </div>
            </div>
            <div className="absolute bottom-3 left-3 bg-slate-950/85 text-slate-200 border border-slate-800 px-2.5 py-1.5 rounded-lg text-[10px] font-mono tabular-nums">
              <span className="text-emerald-400 font-bold inline-flex items-center gap-1.5">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 inline-block"></span>
                <span>Lens Verified Dial · 10025-V-TWD</span>
              </span>
            </div>
          </div>
        </ModalBody>
        <ModalFooter>
          <ModalButton
            variant="primary"
            onClick={() => { setSelectedPhotoUrl(null); setSelectedPhotoAccount(null); }}
          >
            Close Inspection
          </ModalButton>
        </ModalFooter>
      </Modal>

      {/* OFFICIAL WATER BILLING NOTICE STATEMENT MODAL */}
      {selectedNoticeReading && selectedNoticeConsumer && (
        <BillDetails
          isModal={true}
          isOpen={true}
          reading={selectedNoticeReading}
          consumer={selectedNoticeConsumer}
          onClose={() => {
            setSelectedNoticeReading(null);
            setSelectedNoticeConsumer(null);
          }}
        />
      )}

      {/* CONSUMER VIEW / EDIT / ISSUE IDS MODAL */}
      <Modal
        portal
        isOpen={Boolean(selectedConsumerModal)}
        onClose={() => setSelectedConsumerModal(null)}
        size="lg"
        maxHeightClass="max-h-[88vh]"
        zIndexClass="z-[155]"
        ariaLabel={selectedConsumerModal ? `${selectedConsumerModal.name} Account Details` : 'Consumer Account Details'}
      >
        {selectedConsumerModal && (
          <>
            {/* Modal Header (Non-scrolling) */}
            <ModalHeader
              code={`Account #${selectedConsumerModal.accountNumber || 'Pending'}`}
              eyebrow={`Meter #${selectedConsumerModal.meterNumber || 'Unassigned'}`}
              status={{
                label: selectedConsumerModal.status.replace('_', ' '),
                tone:
                  selectedConsumerModal.status === 'blocked'
                    ? 'danger'
                    : selectedConsumerModal.status === 'active'
                    ? 'success'
                    : 'warning',
              }}
              title={selectedConsumerModal.name}
              onClose={() => setSelectedConsumerModal(null)}
              closeLabel="Close consumer details"
            />

            {/* Modal Tab Buttons (Non-scrolling) */}
            <div className="shrink-0 flex border-b border-slate-800 bg-slate-950/90 px-5 pt-2.5 gap-2 overflow-x-auto">
              <button
                type="button"
                onClick={() => setConsumerModalTab('view')}
                className={`px-3.5 py-2 text-xs font-bold transition rounded-t-xl flex items-center gap-1.5 shrink-0 cursor-pointer ${
                  consumerModalTab === 'view'
                    ? 'bg-blue-600 text-white shadow-md'
                    : 'bg-slate-800/80 text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <Eye className="h-3.5 w-3.5" />
                <span>View Profile</span>
              </button>

              <button
                type="button"
                onClick={() => setConsumerModalTab('edit')}
                className={`px-3.5 py-2 text-xs font-bold transition rounded-t-xl flex items-center gap-1.5 shrink-0 cursor-pointer ${
                  consumerModalTab === 'edit'
                    ? 'bg-blue-600 text-white shadow-md'
                    : 'bg-slate-800/80 text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <Edit2 className="h-3.5 w-3.5" />
                <span>Edit Details</span>
              </button>

              <button
                type="button"
                onClick={() => setConsumerModalTab('issue_ids')}
                className={`px-3.5 py-2 text-xs font-bold transition rounded-t-xl flex items-center gap-1.5 shrink-0 cursor-pointer ${
                  consumerModalTab === 'issue_ids'
                    ? 'bg-blue-600 text-white shadow-md'
                    : 'bg-slate-800/80 text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                <span>
                  {selectedConsumerModal.accountNumber && 
                   !selectedConsumerModal.accountNumber.toUpperCase().startsWith('PENDING') &&
                   !isPendingConsumerStatus(selectedConsumerModal.status)
                    ? 'Account & Tag IDs'
                    : 'Issue IDs & Tag'}
                </span>
              </button>
            </div>

            {/* Modal Body - Scrollable Content Area */}
            <div className="flex-1 overflow-y-auto min-h-0 px-5 py-4 space-y-3.5 text-left bg-slate-900 text-slate-100">
              {/* PROMINENT ISSUE IDs SUCCESS CONFIRMATION BANNER */}
              {issueSuccessMessage && (
                <div className="bg-gradient-to-r from-emerald-950/95 via-slate-900 to-emerald-950/95 border-2 border-emerald-500/80 rounded-2xl p-4 sm:p-5 text-emerald-100 shadow-2xl space-y-3 relative overflow-hidden">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start space-x-3">
                      <div className="p-2.5 bg-emerald-500/20 rounded-xl border border-emerald-500/40 text-emerald-400 shrink-0">
                        <CheckCircle className="h-6 w-6 text-emerald-400" />
                      </div>
                      <div>
                        <div className="flex items-center space-x-2 flex-wrap gap-y-1">
                          <h4 className="text-sm sm:text-base font-black text-white">{issueSuccessMessage.title}</h4>
                          <span className="px-2 py-0.5 text-[10px] font-black uppercase rounded bg-emerald-500 text-slate-950">
                            {issueSuccessMessage.isUpdate ? 'Updated' : 'Official IDs Active'}
                          </span>
                        </div>
                        <p className="text-xs text-emerald-200/90 font-medium mt-1 leading-relaxed">
                          {issueSuccessMessage.message}
                        </p>
                      </div>
                    </div>
                    <button 
                      type="button"
                      onClick={() => setIssueSuccessMessage(null)}
                      className="text-slate-400 hover:text-white p-1 hover:bg-slate-800/60 rounded-lg transition shrink-0 cursor-pointer"
                      title="Dismiss message"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>

                  {/* Issued Credentials Quick Bar */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1 text-xs">
                    <div className="bg-slate-950/90 p-2.5 rounded-xl border border-emerald-500/40 flex flex-col">
                      <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Official Account Number</span>
                      <span className="font-mono font-black text-white text-xs mt-0.5">#{issueSuccessMessage.accNum}</span>
                    </div>
                    <div className="bg-slate-950/90 p-2.5 rounded-xl border border-emerald-500/40 flex flex-col">
                      <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Meter Tag Number</span>
                      <span className="font-mono font-black text-blue-300 text-xs mt-0.5">{issueSuccessMessage.meterNum}</span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        const info = `Tagoloan Water District - Official Identifiers\nConsumer: ${issueSuccessMessage.consumerName}\nAccount Number: #${issueSuccessMessage.accNum}\nMeter Tag Number: #${issueSuccessMessage.meterNum}`;
                        navigator.clipboard.writeText(info);
                        setCopiedIssueInfo(true);
                        setTimeout(() => setCopiedIssueInfo(false), 3000);
                        toast.success('Copied to Clipboard', 'Account identifiers copied.');
                      }}
                      className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-lg text-xs flex items-center space-x-1.5 transition cursor-pointer shadow-xs"
                    >
                      {copiedIssueInfo ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                      <span>{copiedIssueInfo ? 'Copied to Clipboard!' : 'Copy Account Details'}</span>
                    </button>

                    {consumerModalTab !== 'view' && (
                      <button
                        type="button"
                        onClick={() => setConsumerModalTab('view')}
                        className="text-xs text-emerald-300 hover:text-white font-bold underline flex items-center space-x-1 cursor-pointer"
                      >
                        <span>View Full Profile</span>
                        <ChevronRight className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* VIEW TAB */}
              {consumerModalTab === 'view' && (() => {
                const allR = readings.length > 0 ? readings : mockDb.getReadings();
                const isIssued = isRealIssuedAccountNumber(selectedConsumerModal.accountNumber);
                const modalAccNorm = String(selectedConsumerModal.accountNumber || '').replace(/^#/, '').trim().toUpperCase();
                const modalMeterNorm = String(selectedConsumerModal.meterNumber || '').trim().toUpperCase();
                const modalReadings = isIssued
                  ? allR.filter(
                      r =>
                        String(r.accountNumber || '').replace(/^#/, '').trim().toUpperCase() === modalAccNorm ||
                        (modalMeterNorm && String(r.meterNumber || '').trim().toUpperCase() === modalMeterNorm)
                    )
                  : [];
                const computedOutstanding = isIssued
                  ? getLiveConsumerBalance(selectedConsumerModal)
                  : 0;
                const modalNormStatus = normalizeConsumerStatus(
                  selectedConsumerModal.status,
                  Boolean(selectedConsumerModal.isDisconnected)
                );
                const modalExtActive = isConsumerExtensionActive(selectedConsumerModal);

                return (
                <div className="space-y-4">
                  {/* Status Banner */}
                  <div className="bg-slate-800/90 p-4 rounded-xl border border-slate-700 shadow-xs grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                    <div>
                      <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider block">Identifiers Status</span>
                      <span className="font-extrabold text-white text-xs flex items-center space-x-1 mt-1.5">
                        {isIssued ? (
                          <span className="text-emerald-300 font-black flex items-center bg-emerald-950/80 px-2.5 py-1 rounded border border-emerald-600/50">
                            <CheckCircle className="h-3.5 w-3.5 text-emerald-400 mr-1.5 inline shrink-0" /> Issued (#{selectedConsumerModal.accountNumber})
                          </span>
                        ) : (
                          <span className="text-amber-300 font-black bg-amber-950/80 px-2.5 py-1 rounded border border-amber-600/50">⚠️ Pending Issue</span>
                        )}
                      </span>
                    </div>

                    <div>
                      <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider block">Account Status</span>
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        <span className={`inline-block font-black text-xs uppercase px-3 py-1 rounded border ${
                          modalNormStatus === 'Disconnection Notice'
                            ? 'bg-rose-700 text-white border-rose-500'
                            : modalNormStatus === 'disconnected'
                            ? 'bg-slate-950 text-rose-300 border-rose-600/70'
                            : modalNormStatus === 'blocked'
                            ? 'bg-rose-950/80 text-rose-300 border-rose-600/50'
                            : modalNormStatus === 'active'
                            ? 'bg-emerald-950/80 text-emerald-300 border-emerald-600/50'
                            : 'bg-amber-950/80 text-amber-300 border-amber-600/50'
                        }`}>
                          {modalNormStatus}
                        </span>
                        {modalExtActive && (
                          <span className="inline-block font-bold text-[10px] px-2 py-0.5 rounded bg-emerald-950/80 text-emerald-300 border border-emerald-600/50">
                            Ext. until {selectedConsumerModal.extensionGrantedUntil}
                          </span>
                        )}
                        {!modalExtActive && selectedConsumerModal.extensionStatus === 'pending' && (
                          <span className="inline-block font-bold text-[10px] px-2 py-0.5 rounded bg-amber-950/80 text-amber-300 border border-amber-600/50">
                            Ext. Requested ({selectedConsumerModal.extensionDays || 5}d)
                          </span>
                        )}
                      </div>
                      {modalNormStatus === 'disconnected' && selectedConsumerModal.disconnectedAt && (
                        <span className="text-[10px] text-rose-300/90 font-mono block mt-1">
                          Cut on {new Date(selectedConsumerModal.disconnectedAt).toLocaleDateString('en-US')}
                        </span>
                      )}
                      {modalNormStatus === 'Disconnection Notice' && selectedConsumerModal.disconnectionCutoffDate && !modalExtActive && (
                        <span className="text-[10px] text-rose-300/90 font-mono block mt-1">
                          Cutoff: {selectedConsumerModal.disconnectionCutoffDate}
                        </span>
                      )}
                    </div>

                    <div>
                      <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider block">Outstanding Balance</span>
                      <span className={`font-mono font-black text-base mt-1 block ${
                        computedOutstanding > 0 ? 'text-amber-400' : 'text-emerald-400'
                      }`}>
                        ₱{computedOutstanding.toFixed(2)}
                      </span>
                    </div>
                  </div>

                  {/* Detail Grid */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 text-xs">
                    <div className="bg-slate-800 p-3.5 rounded-xl border border-slate-700 space-y-1">
                      <span className="text-[10px] text-slate-400 font-black uppercase tracking-wider block">Full Name</span>
                      <span className="font-black text-white text-xs truncate block" title={selectedConsumerModal.name}>{selectedConsumerModal.name}</span>
                    </div>

                    <div className="bg-slate-800 p-3.5 rounded-xl border border-slate-700 space-y-1">
                      <span className="text-[10px] text-slate-400 font-black uppercase tracking-wider block">Email Address</span>
                      <span className="font-mono text-slate-200 font-bold text-xs truncate block" title={selectedConsumerModal.email || 'N/A'}>{selectedConsumerModal.email || 'N/A'}</span>
                    </div>

                    <div className="bg-slate-800 p-3.5 rounded-xl border border-slate-700 space-y-1">
                      <span className="text-[10px] text-slate-400 font-black uppercase tracking-wider block">Phone Number</span>
                      <span className="font-mono text-slate-200 font-bold text-xs truncate block">{selectedConsumerModal.contactNumber || 'N/A'}</span>
                    </div>

                    <div className="bg-slate-800 p-3.5 rounded-xl border border-slate-700 space-y-1">
                      <span className="text-[10px] text-slate-400 font-black uppercase tracking-wider block">Address / Barangay</span>
                      <span className="font-bold text-slate-200 text-xs truncate block" title={selectedConsumerModal.address}>{selectedConsumerModal.address}</span>
                    </div>

                    <div className="bg-slate-800 p-3.5 rounded-xl border border-slate-700 space-y-1">
                      <span className="text-[10px] text-slate-400 font-black uppercase tracking-wider block">Consumer Type</span>
                      <span className="font-black text-white text-xs block">{selectedConsumerModal.consumerType || 'Residential'}</span>
                    </div>

                    <div className="bg-slate-800 p-3.5 rounded-xl border border-slate-700 space-y-1">
                      <span className="text-[10px] text-slate-400 font-black uppercase tracking-wider block">Assigned Meter Tag</span>
                      <span className="font-mono font-black text-blue-300 text-xs truncate block">{selectedConsumerModal.meterNumber || 'UNASSIGNED'}</span>
                    </div>

                    <div className="bg-slate-800 p-3.5 rounded-xl border border-slate-700 space-y-1">
                      <span className="text-[10px] text-slate-400 font-black uppercase tracking-wider block">Barangay &amp; Zone</span>
                      <span className="font-bold text-slate-200 text-xs truncate block" title={`${selectedConsumerModal.barangay || 'Tagoloan'}${selectedConsumerModal.sitioZone ? ` • ${selectedConsumerModal.sitioZone}` : ''}`}>
                        {selectedConsumerModal.barangay || 'Tagoloan'}{selectedConsumerModal.sitioZone ? ` • ${selectedConsumerModal.sitioZone}` : ''}
                      </span>
                    </div>

                    <div className="bg-slate-800 p-3.5 rounded-xl border border-slate-700 space-y-1">
                      <span className="text-[10px] text-slate-400 font-black uppercase tracking-wider block">Current Odometer Dial</span>
                      <span className="font-mono tabular-nums font-black text-emerald-300 text-xs block">
                        {formatOdometerReading(selectedConsumerModal.currentReading ?? selectedConsumerModal.previousReading ?? 0)}
                      </span>
                    </div>
                  </div>

                  {selectedConsumerModal.consumerType === 'Commercial' && (
                    <div className="bg-purple-950/60 p-4 rounded-xl border border-purple-700/60 text-xs flex items-center justify-between">
                      <div>
                        <span className="text-[10px] font-black text-purple-300 uppercase tracking-wider block">Commercial Establishment</span>
                        <span className="font-black text-white text-xs">{selectedConsumerModal.businessName || 'N/A'}</span>
                      </div>
                      <span className="text-purple-200 font-extrabold text-[11px] bg-purple-900/80 px-3 py-1 rounded-md border border-purple-600/60">Type: {selectedConsumerModal.businessType || 'General Commercial'}</span>
                    </div>
                  )}
                </div>
                );
              })()}

              {/* EDIT TAB */}
              {consumerModalTab === 'edit' && (
                <form onSubmit={handleUpdateConsumerDetails} className="bg-slate-800 p-5 rounded-xl border border-slate-700 space-y-4 text-xs">
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
                    <div>
                      <label className="block text-slate-200 font-extrabold mb-1.5 text-xs">Consumer Name *</label>
                      <input
                        type="text"
                        required
                        value={modalEditName}
                        onChange={(e) => setModalEditName(e.target.value)}
                        className="w-full bg-slate-950 border border-slate-700 rounded-lg p-2.5 font-bold text-white focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 text-xs shadow-2xs"
                      />
                    </div>

                    <div>
                      <label className="block text-slate-200 font-extrabold mb-1.5 text-xs">Email Address *</label>
                      <input
                        type="email"
                        required
                        value={modalEditEmail}
                        onChange={(e) => setModalEditEmail(e.target.value)}
                        className="w-full bg-slate-950 border border-slate-700 rounded-lg p-2.5 font-bold text-white focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 text-xs shadow-2xs"
                      />
                    </div>

                    <div>
                      {(() => {
                        const cleanNorm = normalizePhoneNumber(modalEditContactNumber);
                        const isPhoneValid = cleanNorm.length === 11 && cleanNorm.startsWith('09');
                        const phoneDup = cleanNorm.length === 11 ? detectExistingPhoneAccount(cleanNorm, {
                          accountNumber: selectedConsumerModal.accountNumber,
                          email: selectedConsumerModal.email,
                          linkedUserId: selectedConsumerModal.linkedUserId
                        }) : null;

                        return (
                          <>
                            <div className="flex items-center justify-between mb-1.5">
                              <label className="block text-slate-200 font-extrabold text-xs">
                                Phone Number (11 Digits) *
                              </label>
                              <span className={`text-[9px] font-mono font-bold px-1.5 py-0.5 rounded ${
                                cleanNorm.length === 11
                                  ? phoneDup
                                    ? 'bg-rose-900/60 text-rose-300 border border-rose-700/60'
                                    : 'bg-emerald-900/60 text-emerald-300 border border-emerald-700/60'
                                  : cleanNorm.length > 0
                                    ? 'bg-amber-900/40 text-amber-300 border border-amber-700/40'
                                    : 'bg-slate-800 text-slate-400'
                              }`}>
                                {cleanNorm.length}/11 digits
                              </span>
                            </div>
                            <input
                              type="tel"
                              inputMode="numeric"
                              pattern="[0-9]{11}"
                              maxLength={11}
                              required
                              placeholder="09XXXXXXXXX (11 digits)"
                              value={modalEditContactNumber}
                              onChange={(e) => {
                                const digits = e.target.value.replace(/\D/g, '').slice(0, 11);
                                setModalEditContactNumber(digits);
                              }}
                              className={`w-full rounded-lg p-2.5 font-mono font-bold text-xs shadow-2xs focus:outline-none transition ${
                                phoneDup
                                  ? 'bg-rose-950/60 border-2 border-rose-500 text-rose-100 ring-1 ring-rose-500'
                                  : isPhoneValid
                                    ? 'bg-slate-950 border border-emerald-500/80 text-emerald-100'
                                    : 'bg-slate-950 border border-slate-700 text-white focus:border-blue-500'
                              }`}
                            />
                            {phoneDup ? (
                              <div className="mt-1 p-2 bg-rose-950/90 border border-rose-500/70 rounded-lg text-rose-200 text-[10px] leading-tight">
                                <span className="font-bold">Duplicate Detected:</span> Connected to existing account "{phoneDup.name}". Duplicate phone numbers are strictly prohibited.
                              </div>
                            ) : cleanNorm.length > 0 && cleanNorm.length < 11 ? (
                              <p className="text-[10px] text-amber-400 mt-1">Allowed only 11 digits starting with 09.</p>
                            ) : null}
                          </>
                        );
                      })()}
                    </div>

                    <div>
                      <label className="block text-slate-200 font-extrabold mb-1.5 text-xs">Address / Barangay *</label>
                      <input
                        type="text"
                        required
                        value={modalEditAddress}
                        onChange={(e) => setModalEditAddress(e.target.value)}
                        className="w-full bg-slate-950 border border-slate-700 rounded-lg p-2.5 font-bold text-white focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 text-xs shadow-2xs"
                      />
                    </div>

                    <div>
                      <label className="block text-slate-200 font-extrabold mb-1.5 text-xs">Classification</label>
                      <select
                        value={modalEditConsumerType}
                        onChange={(e) => setModalEditConsumerType(e.target.value as any)}
                        className="w-full bg-slate-950 border border-slate-700 rounded-lg p-2.5 font-bold text-white focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 text-xs shadow-2xs cursor-pointer"
                      >
                        <option value="Residential">Residential</option>
                        <option value="Commercial">Commercial</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-slate-200 font-extrabold mb-1.5 text-xs">Account Status</label>
                      <select
                        value={modalEditStatus}
                        onChange={(e) => setModalEditStatus(e.target.value as any)}
                        className="w-full bg-slate-950 border border-slate-700 rounded-lg p-2.5 font-bold text-white focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 text-xs shadow-2xs cursor-pointer"
                      >
                        <option value="active">Active</option>
                        <option value="Disconnection Notice">⚠️ Disconnection Notice</option>
                        <option value="disconnected">🔌 Disconnected</option>
                        <option value="inactive">Inactive</option>
                        <option value="blocked">Blocked</option>
                        <option value="archived">Archived</option>
                      </select>
                    </div>
                  </div>

                  {modalEditConsumerType === 'Commercial' && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-purple-950/60 p-3.5 rounded-xl border border-purple-700/60">
                      <div>
                        <label className="block text-purple-200 font-black mb-1.5 text-xs">Business Name</label>
                        <input
                          type="text"
                          value={modalEditBusinessName}
                          onChange={(e) => setModalEditBusinessName(e.target.value)}
                          className="w-full bg-slate-950 border border-purple-600/60 rounded-lg p-2.5 text-white font-bold focus:outline-none focus:border-purple-400 text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-purple-200 font-black mb-1.5 text-xs">Business Type</label>
                        <input
                          type="text"
                          value={modalEditBusinessType}
                          onChange={(e) => setModalEditBusinessType(e.target.value)}
                          className="w-full bg-slate-950 border border-purple-600/60 rounded-lg p-2.5 text-white font-bold focus:outline-none focus:border-purple-400 text-xs"
                        />
                      </div>
                    </div>
                  )}

                  <div className="pt-2 flex justify-end">
                    <button
                      type="submit"
                      className="px-6 py-2.5 bg-blue-600 hover:bg-blue-500 text-white font-black rounded-xl text-xs transition shadow-md cursor-pointer uppercase tracking-wider"
                    >
                      Update Details
                    </button>
                  </div>
                </form>
              )}

              {/* ISSUE / UPDATE IDS TAB */}
              {consumerModalTab === 'issue_ids' && (() => {
                const isAlreadyIssued = Boolean(
                  selectedConsumerModal.accountNumber && 
                  !selectedConsumerModal.accountNumber.toUpperCase().startsWith('PENDING') &&
                  selectedConsumerModal.accountNumber.toUpperCase() !== 'PENDING ADMIN ISSUANCE' &&
                  !isPendingConsumerStatus(selectedConsumerModal.status)
                );
                const modalGate: {
                  allowed: boolean;
                  requiresInstallationFirst: boolean;
                  requiresWaterMeterIdFirst?: boolean;
                  latestRequest?: WaterMeterInstallationRequest;
                  reason?: string;
                } = !isAlreadyIssued
                  ? canAdminIssueIdentifiersForConsumer(selectedConsumerModal, installationRequests)
                  : { allowed: true, requiresInstallationFirst: false, reason: '' };
                const isIssuanceLocked = !isAlreadyIssued && !modalGate.allowed;

                return (
                <form onSubmit={handleIssueIdentifiers} className="bg-slate-800 p-5 rounded-xl border border-slate-700 space-y-4 text-xs">
                  {isAlreadyIssued ? (
                    <div className="bg-slate-950 p-4 rounded-xl border border-blue-500/50 space-y-1.5 shadow-2xs">
                      <h5 className="font-black text-blue-300 flex items-center space-x-1.5 text-xs">
                        <Cpu className="h-4 w-4 text-blue-400 mr-1 inline shrink-0" />
                        <span>Assigned Meter Tag Number &amp; Editable Account Number</span>
                      </h5>
                      <p className="text-slate-300 font-medium text-[11px] leading-relaxed">
                        The Meter Tag Number (<strong>#{selectedConsumerModal.meterNumber}</strong>) remains permanently linked to the consumer&apos;s installed water meter. You can update or transfer the <strong>Account Number</strong> below (e.g. for change of ownership, transfer of service, or account re-numbering) while retaining the assigned meter tag.
                      </p>
                    </div>
                  ) : isIssuanceLocked ? (
                    <div className="bg-amber-950/35 p-5 rounded-2xl border border-amber-500/45 space-y-3">
                      <div className="flex items-start gap-3">
                        <div className="p-2.5 bg-amber-500/20 text-amber-300 rounded-xl border border-amber-500/40 shrink-0">
                          <Lock className="h-5 w-5" />
                        </div>
                        <div className="space-y-1">
                          <h5 className="font-black text-amber-200 text-xs sm:text-sm">
                            {modalGate.requiresWaterMeterIdFirst
                              ? 'Water Meter ID Required First — Identifier Issuance Locked'
                              : 'Water Meter Installation Confirmation Required — Identifier Issuance Locked'}
                          </h5>
                          <p className="text-amber-100/90 font-medium text-[11px] leading-relaxed">
                            {modalGate.reason}
                          </p>
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 text-[11px] text-slate-300 font-mono tabular-nums">
                            {selectedConsumerModal.applicationNumber && (
                              <span>Application: <strong className="text-white">{selectedConsumerModal.applicationNumber}</strong></span>
                            )}
                            {modalGate.latestRequest ? (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>Installation Status: <strong className="text-amber-300">{modalGate.latestRequest.status}</strong></span>
                                <span aria-hidden="true">·</span>
                                <span>
                                  Schedule: <strong className="text-white">{formatInstallationDateDisplay(modalGate.latestRequest.confirmedInstallationDate || modalGate.latestRequest.preferredInstallationDate)}</strong>
                                </span>
                              </>
                            ) : (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>Status: <strong className="text-amber-300">Installation Not Yet Scheduled</strong></span>
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-amber-500/25">
                        <button
                          type="button"
                          onClick={() => {
                            const reqId = modalGate.latestRequest?.id || null;
                            setSelectedConsumerModal(null);
                            setActiveTab('meters');
                            setMetersSubTab('installations');
                            setSelectedInstallationRequestId(reqId);
                          }}
                          className="px-4 py-2 bg-sky-600 hover:bg-sky-500 text-white font-bold rounded-xl text-xs transition cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                        >
                          <Wrench className="h-3.5 w-3.5 shrink-0" />
                          <span>
                            {modalGate.requiresWaterMeterIdFirst
                              ? 'Open Water Meters → Issue Water Meter ID'
                              : 'Open Water Meters → Installation Requests'}
                          </span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <div className="bg-blue-950/60 p-4 rounded-xl border border-blue-600/60 space-y-1">
                        <h5 className="font-black text-blue-200 flex items-center space-x-1.5 text-xs">
                          <ShieldCheck className="h-4 w-4 text-blue-400 mr-1 inline shrink-0" />
                          <span>Issue Official Identifiers &amp; Activate Consumer Account</span>
                        </h5>
                        <p className="text-blue-100 font-medium text-[11px]">
                          Assign official Account Number and Meter Tag Number for <strong>{selectedConsumerModal.name}</strong> ({selectedConsumerModal.barangay || 'Tagoloan'}). Every Account Number and Meter Tag Number must be strictly unique in the water district.
                        </p>
                      </div>

                      {modalGate.latestRequest && modalGate.latestRequest.status === 'Installed' && modalGate.latestRequest.meterSerialNumber && (
                        <div className="bg-emerald-950/40 p-3.5 rounded-xl border border-emerald-600/50 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div className="text-[11px] text-emerald-100 leading-relaxed">
                            <strong className="text-emerald-300">Physical Meter Installed &amp; Water Meter ID Registered ({modalGate.latestRequest.applicationNumber}):</strong>{' '}
                            Water Meter ID <span className="font-mono font-bold text-white">{modalGate.latestRequest.meterSerialNumber}</span>
                            {modalGate.latestRequest.meterBrand ? ` · ${modalGate.latestRequest.meterBrand}` : ''}
                            {modalGate.latestRequest.meterSize ? ` (${modalGate.latestRequest.meterSize})` : ''} is registered in Water Meters. Assign the official Account Number and Meter Tag Number below to activate this consumer account.
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {(() => {
                    const accWarning = modalIssueAccountNumber.trim() ? checkDuplicateAccountNumber(modalIssueAccountNumber, selectedConsumerModal) : null;
                    const meterWarning = modalIssueMeterNumber.trim() ? checkDuplicateMeterTag(modalIssueMeterNumber, selectedConsumerModal) : null;
                    const hasAnyDuplicate = Boolean(accWarning || (!isAlreadyIssued && meterWarning));

                    return (
                      <>
                        <div className={`grid grid-cols-1 sm:grid-cols-2 gap-4 ${isIssuanceLocked ? 'opacity-50 pointer-events-none select-none' : ''}`}>
                          {/* ACCOUNT NUMBER (ALWAYS EDITABLE WHEN UNLOCKED) */}
                          <div>
                            <div className="flex items-center justify-between mb-1.5">
                              <label className="block text-slate-200 font-extrabold text-xs">Account Number *</label>
                              {isAlreadyIssued && (
                                <span className="text-[10px] font-black text-blue-300 bg-blue-950/80 px-2 py-0.5 rounded border border-blue-600/60 flex items-center space-x-0.5">
                                  <Edit2 className="h-3 w-3 mr-0.5 inline shrink-0" /> Editable
                                </span>
                              )}
                            </div>
                            <input
                              type="text"
                              required
                              disabled={isIssuanceLocked}
                              placeholder="e.g. BRG-01-1001"
                              value={modalIssueAccountNumber}
                              onChange={(e) => setModalIssueAccountNumber(e.target.value)}
                              className={`w-full text-white border rounded-lg p-2.5 font-mono font-black text-xs shadow-2xs focus:outline-none transition ${
                                accWarning
                                  ? 'bg-rose-950/80 border-2 border-rose-500 text-rose-100 ring-2 ring-rose-500/30'
                                  : 'bg-slate-950 border-slate-700 focus:border-blue-500 focus:ring-1 focus:ring-blue-500'
                              }`}
                            />
                            {accWarning ? (
                              <div className="mt-1.5 p-2 bg-rose-950/90 border border-rose-500/80 rounded-lg text-rose-200 text-[10px] flex items-start gap-1.5 leading-tight">
                                <XCircle className="h-3.5 w-3.5 text-rose-400 shrink-0 mt-0.5" />
                                <div>
                                  <strong className="font-bold text-rose-100">Duplicate Account:</strong> {accWarning.message}
                                </div>
                              </div>
                            ) : (
                              <p className="text-[10px] text-slate-400 mt-1">
                                {isAlreadyIssued 
                                  ? 'Editable for account updates, transfer, or re-numbering.'
                                  : 'Assign unique official municipal account number.'}
                              </p>
                            )}
                          </div>

                          {/* METER TAG NUMBER (LOCKED IF ISSUED) */}
                          <div>
                            <div className="flex items-center justify-between mb-1.5">
                              <label className="block text-slate-200 font-extrabold text-xs">Meter Tag Number *</label>
                              {isAlreadyIssued && (
                                <span className="text-[10px] font-black text-amber-300 bg-amber-950/80 px-2 py-0.5 rounded border border-amber-600/60 flex items-center space-x-0.5">
                                  <Lock className="h-3 w-3 mr-0.5 inline shrink-0" /> Permanent
                                </span>
                              )}
                            </div>
                            <input
                              type="text"
                              required
                              disabled={isIssuanceLocked}
                              placeholder="e.g. MT-88204"
                              value={modalIssueMeterNumber}
                              onChange={(e) => setModalIssueMeterNumber(e.target.value)}
                              readOnly={isAlreadyIssued}
                              className={`w-full border rounded-lg p-2.5 font-mono font-black text-xs shadow-2xs transition ${
                                isAlreadyIssued
                                  ? 'bg-slate-950/80 text-slate-400 border-slate-800 cursor-not-allowed select-none'
                                  : meterWarning
                                    ? 'bg-rose-950/80 border-2 border-rose-500 text-rose-100 ring-2 ring-rose-500/30'
                                    : 'bg-slate-950 text-white border-slate-700 focus:outline-none focus:border-blue-500'
                              }`}
                            />
                            {meterWarning && !isAlreadyIssued ? (
                              <div className="mt-1.5 p-2 bg-rose-950/90 border border-rose-500/80 rounded-lg text-rose-200 text-[10px] flex items-start gap-1.5 leading-tight">
                                <XCircle className="h-3.5 w-3.5 text-rose-400 shrink-0 mt-0.5" />
                                <div>
                                  <strong className="font-bold text-rose-100">Duplicate Tag:</strong> {meterWarning.message}
                                </div>
                              </div>
                            ) : (
                              <p className="text-[10px] text-slate-400 mt-1">
                                {isAlreadyIssued
                                  ? 'Fixed official meter tag attached on-site.'
                                  : 'Assign unique official meter tag number.'}
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="pt-2 flex justify-end">
                          {isAlreadyIssued ? (
                            <button
                              type="submit"
                              disabled={hasAnyDuplicate}
                              className={`px-6 py-2.5 font-black rounded-xl text-xs transition shadow-md uppercase tracking-wider flex items-center space-x-1.5 ${
                                hasAnyDuplicate
                                  ? 'bg-slate-700 text-slate-400 cursor-not-allowed opacity-60'
                                  : 'bg-blue-600 hover:bg-blue-500 text-white cursor-pointer'
                              }`}
                            >
                              <RefreshCw className="h-4 w-4" />
                              <span>{hasAnyDuplicate ? 'Resolve Duplicate First' : 'Update Account Number'}</span>
                            </button>
                          ) : (
                            <button
                              type="submit"
                              disabled={hasAnyDuplicate || isIssuanceLocked}
                              className={`px-6 py-2.5 font-black rounded-xl text-xs transition shadow-md uppercase tracking-wider flex items-center space-x-1.5 ${
                                hasAnyDuplicate || isIssuanceLocked
                                  ? 'bg-slate-700 text-slate-400 cursor-not-allowed opacity-60'
                                  : 'bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer'
                              }`}
                            >
                              {isIssuanceLocked ? <Lock className="h-4 w-4" /> : <ShieldCheck className="h-4 w-4" />}
                              <span>
                                {isIssuanceLocked
                                  ? 'Awaiting Meter Installation Confirmation'
                                  : hasAnyDuplicate
                                  ? 'Resolve Duplicate First'
                                  : 'Issue Identifiers & Activate Account'}
                              </span>
                            </button>
                          )}
                        </div>
                      </>
                    );
                  })()}
                </form>
                );
              })()}
            </div>

            {/* Modal Footer (Non-scrolling) */}
            <div className="shrink-0 bg-slate-950 px-4 sm:px-5 py-2.5 border-t border-slate-800 flex items-center justify-between gap-2">
              <div className="text-xs text-slate-400 font-mono tabular-nums hidden sm:block">
                Consumer ID: <span className="text-slate-200 font-semibold">{selectedConsumerModal.accountNumber || 'Unissued'}</span>
              </div>
              <ModalButton
                variant="secondary"
                onClick={() => setSelectedConsumerModal(null)}
                className="ml-auto"
              >
                Close
              </ModalButton>
            </div>
          </>
        )}
      </Modal>

      {/* DISCONNECTION NOTICE SUMMARY & PRINT MODAL */}
      <DisconnectionNoticeSummaryModal
        isOpen={isDisconnectionSummaryOpen}
        onClose={() => setIsDisconnectionSummaryOpen(false)}
        consumers={consumers}
        readings={readings}
        onGrantExtension={(c) => {
          setIsDisconnectionSummaryOpen(false);
          setExtensionModalConsumer(c);
          setExtensionModalDays(5);
          setExtensionModalReason('Promissory agreement for payment release');
        }}
        onDisconnectAccount={(c) => {
          setIsDisconnectionSummaryOpen(false);
          setDisconnectModalConsumer(c);
          setDisconnectModalReason('Unpaid water bills exceeding 2 months');
        }}
        onReconnectAccount={(c) => {
          const res = reconnectAccount(c.accountNumber, currentUser.name);
          if (res.success && res.updatedConsumer) {
            setConsumers(prev =>
              prev.map(item =>
                String(item.accountNumber || '').replace(/^#/, '').trim().toUpperCase() ===
                String(res.updatedConsumer!.accountNumber || '').replace(/^#/, '').trim().toUpperCase()
                  ? res.updatedConsumer!
                  : item
              )
            );
            setMeters(mockDb.getMeters());
            toast.success('Account Reconnected', res.message);
          } else {
            toast.error('Reconnection Error', res.message);
          }
        }}
        onAssumeAccount={(c) => {
          setIsDisconnectionSummaryOpen(false);
          setAssumeModalConsumer(c);
          setAssumeFormName('');
          setAssumeFormPhone('');
          setAssumeFormEmail('');
          setAssumeFormAddress(c.address || '');
          setAssumeFormNewAccount(`ACC-2026-${Math.floor(1000 + Math.random() * 9000)}`);
        }}
      />

      {/* GRANT EXTENSION MODAL */}
      <Modal
        isOpen={Boolean(extensionModalConsumer)}
        onClose={() => setExtensionModalConsumer(null)}
        size="md"
        zIndexClass="z-[140]"
        ariaLabel="Grant Disconnection Extension"
      >
        {extensionModalConsumer && (
          <>
            <NotificationModalHeader
              title="Grant Disconnection Extension"
              idCode={`#${extensionModalConsumer.accountNumber}`}
              status={{ label: 'Extension Notice', tone: 'warning' }}
              tone="warning"
              icon={<Clock className="h-4 w-4" />}
              onClose={() => setExtensionModalConsumer(null)}
            />
            <ModalBody>
              <NoticeDetailGrid
                columns={2}
                items={[
                  { label: 'Consumer Name', value: extensionModalConsumer.name },
                  {
                    label: 'Overdue Balance',
                    value: `₱${getLiveConsumerBalance(extensionModalConsumer).toFixed(2)}`,
                    tone: 'danger',
                    mono: true,
                  },
                  {
                    label: 'Service Address',
                    value: `${extensionModalConsumer.address}, ${extensionModalConsumer.barangay}`,
                  },
                ]}
              />

              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                    Extension Days to Grant
                  </label>
                  <div className="grid grid-cols-5 gap-2">
                    {[3, 5, 7, 10, 15].map(days => (
                      <button
                        key={`ext-days-${days}`}
                        type="button"
                        onClick={() => setExtensionModalDays(days)}
                        className={`py-2 rounded-xl text-xs font-mono tabular-nums font-bold transition cursor-pointer border ${
                          extensionModalDays === days 
                            ? 'bg-amber-600 text-white border-amber-500 shadow-xs' 
                            : 'bg-slate-950 text-slate-300 hover:bg-slate-800 border-slate-800'
                        }`}
                      >
                        {days}d
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                    Reason / Promissory Note
                  </label>
                  <input
                    type="text"
                    value={extensionModalReason}
                    onChange={(e) => setExtensionModalReason(e.target.value)}
                    placeholder="e.g. Salary release scheduled on 15th"
                    className="w-full px-3.5 py-2 bg-slate-950 border border-slate-800 rounded-xl text-[13.5px] text-white placeholder:text-slate-500 focus:outline-hidden focus:border-amber-500"
                  />
                </div>
              </div>
            </ModalBody>
            <ModalFooter>
              <ModalButton variant="secondary" onClick={() => setExtensionModalConsumer(null)}>
                Cancel
              </ModalButton>
              <ModalButton
                variant="warning"
                onClick={() => {
                  const res = grantAccountExtension(
                    extensionModalConsumer.accountNumber,
                    extensionModalDays,
                    extensionModalReason,
                    currentUser.name
                  );
                  if (res.success && res.updatedConsumer) {
                    setConsumers(prev =>
                      prev.map(c =>
                        String(c.accountNumber || '').replace(/^#/, '').trim().toUpperCase() ===
                        String(res.updatedConsumer!.accountNumber || '').replace(/^#/, '').trim().toUpperCase()
                          ? res.updatedConsumer!
                          : c
                      )
                    );
                    toast.success('Extension Granted', res.message);
                  } else {
                    toast.error('Extension Error', res.message);
                  }
                  setExtensionModalConsumer(null);
                }}
              >
                Grant Extension
              </ModalButton>
            </ModalFooter>
          </>
        )}
      </Modal>

      {/* DISCONNECT CONFIRM MODAL */}
      <Modal
        isOpen={Boolean(disconnectModalConsumer)}
        onClose={() => setDisconnectModalConsumer(null)}
        size="md"
        zIndexClass="z-[140]"
        ariaLabel="Confirm Service Disconnection"
      >
        {disconnectModalConsumer && (
          <>
            <NotificationModalHeader
              title="Confirm Service Disconnection"
              idCode={`#${disconnectModalConsumer.accountNumber}`}
              status={{ label: 'Disconnection Action', tone: 'danger' }}
              tone="danger"
              icon={<ShieldAlert className="h-4 w-4" />}
              onClose={() => setDisconnectModalConsumer(null)}
            />
            <ModalBody>
              <NoticeDetailGrid
                columns={3}
                items={[
                  { label: 'Consumer Name', value: disconnectModalConsumer.name },
                  { label: 'Meter Number', value: disconnectModalConsumer.meterNumber, mono: true },
                  {
                    label: 'Delinquent Balance',
                    value: `₱${getLiveConsumerBalance(disconnectModalConsumer).toFixed(2)}`,
                    tone: 'danger',
                    mono: true,
                  },
                ]}
              />

              <ActionGuidanceBox
                tone="danger"
                title="Service Disconnection Impact"
                description="This updates the consumer status to Disconnected and marks the water meter inactive. The consumer may still log in to inspect past statements and settle balances; all ledger records remain strictly accountable to this consumer."
              />
            </ModalBody>
            <ModalFooter>
              <ModalButton variant="secondary" onClick={() => setDisconnectModalConsumer(null)}>
                Cancel
              </ModalButton>
              <ModalButton
                variant="danger"
                onClick={() => {
                  const res = disconnectAccount(
                    disconnectModalConsumer.accountNumber,
                    currentUser.name,
                    disconnectModalReason
                  );
                  if (res.success && res.updatedConsumer) {
                    setConsumers(prev =>
                      prev.map(c =>
                        String(c.accountNumber || '').replace(/^#/, '').trim().toUpperCase() ===
                        String(res.updatedConsumer!.accountNumber || '').replace(/^#/, '').trim().toUpperCase()
                          ? res.updatedConsumer!
                          : c
                      )
                    );
                    setMeters(mockDb.getMeters());
                    toast.success('Account Disconnected', res.message);
                  } else {
                    toast.error('Disconnection Error', res.message);
                  }
                  setDisconnectModalConsumer(null);
                }}
              >
                Confirm Disconnect
              </ModalButton>
            </ModalFooter>
          </>
        )}
      </Modal>

      {/* ASSUME ACCOUNT MODAL (6-Month Inactive Line Assumption) */}
      <Modal
        isOpen={Boolean(assumeModalConsumer)}
        onClose={() => setAssumeModalConsumer(null)}
        size="md"
        zIndexClass="z-[140]"
        ariaLabel="Assume Inactive Water Connection"
      >
        {assumeModalConsumer && (
          <>
            <NotificationModalHeader
              title="Assume Inactive Water Connection"
              idCode={`#${assumeModalConsumer.accountNumber}`}
              status={{ label: '6+ Months Inactive', tone: 'info' }}
              tone="info"
              icon={<UserCheck className="h-4 w-4" />}
              onClose={() => setAssumeModalConsumer(null)}
            />
            <ModalBody>
              <NoticeDetailGrid
                columns={2}
                items={[
                  { label: 'Previous Owner', value: assumeModalConsumer.name },
                  { label: 'Physical Meter Tag', value: assumeModalConsumer.meterNumber, tone: 'info', mono: true },
                ]}
              />

              <ActionGuidanceBox
                tone="success"
                title="Ledger Accountability Guarantee"
                description="Past billing and payments remain strictly in the previous owner's ledger."
              />

              <div className="space-y-3 text-xs">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    New Registered Consumer Full Name <span className="text-rose-400">*</span>
                  </label>
                  <input
                    type="text"
                    value={assumeFormName}
                    onChange={(e) => setAssumeFormName(e.target.value)}
                    placeholder="e.g. Maria Santos Del Rosario"
                    className="w-full px-3.5 py-2 bg-slate-950 border border-slate-800 rounded-xl text-[13.5px] text-white focus:outline-hidden focus:border-indigo-500 font-semibold"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">
                      Contact Number
                    </label>
                    <input
                      type="text"
                      value={assumeFormPhone}
                      onChange={(e) => setAssumeFormPhone(e.target.value)}
                      placeholder="0917-xxx-xxxx"
                      className="w-full px-3.5 py-2 bg-slate-950 border border-slate-800 rounded-xl text-[13.5px] text-white focus:outline-hidden focus:border-indigo-500 font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">
                      Email Address
                    </label>
                    <input
                      type="email"
                      value={assumeFormEmail}
                      onChange={(e) => setAssumeFormEmail(e.target.value)}
                      placeholder="consumer@email.com"
                      className="w-full px-3.5 py-2 bg-slate-950 border border-slate-800 rounded-xl text-[13.5px] text-white focus:outline-hidden focus:border-indigo-500 font-mono"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Service Address / Sitio Zone
                  </label>
                  <input
                    type="text"
                    value={assumeFormAddress}
                    onChange={(e) => setAssumeFormAddress(e.target.value)}
                    placeholder="Sitio Zone, Barangay"
                    className="w-full px-3.5 py-2 bg-slate-950 border border-slate-800 rounded-xl text-[13.5px] text-white focus:outline-hidden focus:border-indigo-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Updated Account Number (Optional)
                  </label>
                  <input
                    type="text"
                    value={assumeFormNewAccount}
                    onChange={(e) => setAssumeFormNewAccount(e.target.value)}
                    placeholder="Leave as is or enter new account #"
                    className="w-full px-3.5 py-2 bg-slate-950 border border-slate-800 rounded-xl text-[13.5px] text-white focus:outline-hidden focus:border-indigo-500 font-mono tabular-nums"
                  />
                </div>
              </div>
            </ModalBody>
            <ModalFooter>
              <ModalButton variant="secondary" onClick={() => setAssumeModalConsumer(null)}>
                Cancel
              </ModalButton>
              <ModalButton
                variant="primary"
                onClick={() => {
                  if (!assumeFormName.trim()) {
                    toast.warning('Name Required', 'Please enter the assuming consumer name.');
                    return;
                  }
                  const res = assumeAccount(
                    assumeModalConsumer.accountNumber,
                    {
                      name: assumeFormName,
                      contactNumber: assumeFormPhone,
                      email: assumeFormEmail,
                      address: assumeFormAddress,
                      newAccountNumber: assumeFormNewAccount || undefined
                    },
                    currentUser.name
                  );
                  if (res.success && res.updatedConsumer) {
                    setConsumers(prev => prev.map(c => c.accountNumber === assumeModalConsumer.accountNumber ? res.updatedConsumer! : c));
                    toast.success('Account Assumed', res.message);
                  } else {
                    toast.error('Assumption Error', res.message);
                  }
                  setAssumeModalConsumer(null);
                }}
              >
                Approve Assumption
              </ModalButton>
            </ModalFooter>
          </>
        )}
      </Modal>

      {/* EDIT STAFF MODAL */}
      <Modal
        isOpen={Boolean(editingStaffModal)}
        onClose={() => setEditingStaffModal(null)}
        size="md"
        zIndexClass="z-50"
        ariaLabel="Edit Staff Member"
      >
        {editingStaffModal && (
          <>
            <ModalHeader
              eyebrow="Staff Administration"
              title="Edit Staff Member"
              subtitle="Update system credentials and role permissions"
              tone="info"
              icon={<UserPlus className="h-4 w-4" />}
              onClose={() => setEditingStaffModal(null)}
            />
            <form onSubmit={handleUpdateStaff} className="flex flex-col flex-1 min-h-0">
              <ModalBody>
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">Full Name</label>
                  <input
                    type="text"
                    required
                    value={editingStaffModal.name}
                    onChange={(e) => setEditingStaffModal({ ...editingStaffModal, name: e.target.value })}
                    className="w-full bg-slate-950 border border-slate-800 focus:border-blue-500 rounded-xl px-3.5 py-2 text-[13.5px] text-white focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">Email Address</label>
                  <input
                    type="email"
                    required
                    value={editingStaffModal.email}
                    onChange={(e) => setEditingStaffModal({ ...editingStaffModal, email: e.target.value })}
                    className="w-full bg-slate-950 border border-slate-800 focus:border-blue-500 rounded-xl px-3.5 py-2 text-[13.5px] text-white font-mono focus:outline-none"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">Role</label>
                    <select
                      value={editingStaffModal.role}
                      onChange={(e) => setEditingStaffModal({ ...editingStaffModal, role: e.target.value })}
                      className="w-full bg-slate-950 border border-slate-800 focus:border-blue-500 rounded-xl px-3.5 py-2 text-[13.5px] text-white focus:outline-none cursor-pointer"
                    >
                      <option value="Administrator">Administrator</option>
                      <option value="Supervisor">Supervisor</option>
                      <option value="Cashier">Cashier</option>
                      <option value="Billing Officer">Billing Officer</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">Status</label>
                    <select
                      value={editingStaffModal.status}
                      onChange={(e) => setEditingStaffModal({ ...editingStaffModal, status: e.target.value })}
                      className="w-full bg-slate-950 border border-slate-800 focus:border-blue-500 rounded-xl px-3.5 py-2 text-[13.5px] text-white focus:outline-none cursor-pointer"
                    >
                      <option value="active">Active</option>
                      <option value="inactive">Inactive</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">Department</label>
                  <input
                    type="text"
                    value={editingStaffModal.department}
                    onChange={(e) => setEditingStaffModal({ ...editingStaffModal, department: e.target.value })}
                    className="w-full bg-slate-950 border border-slate-800 focus:border-blue-500 rounded-xl px-3.5 py-2 text-[13.5px] text-white focus:outline-none"
                  />
                </div>
              </ModalBody>
              <ModalFooter>
                <ModalButton variant="secondary" onClick={() => setEditingStaffModal(null)}>
                  Cancel
                </ModalButton>
                <ModalButton type="submit" variant="primary">
                  Save Changes
                </ModalButton>
              </ModalFooter>
            </form>
          </>
        )}
      </Modal>

      {/* EDIT BARANGAY MODAL */}
      <Modal
        isOpen={Boolean(editingBarangayModal)}
        onClose={() => setEditingBarangayModal(null)}
        size="md"
        zIndexClass="z-[130]"
        ariaLabel="Edit Barangay Service Area"
      >
        {editingBarangayModal && (
          <>
            <ModalHeader
              eyebrow="Service Zone Configuration"
              title="Edit Barangay Service Area"
              subtitle="Configure zone parameters and rate per cubic meter"
              tone="info"
              icon={<MapPin className="h-4 w-4" />}
              onClose={() => setEditingBarangayModal(null)}
            />
            <form onSubmit={handleUpdateBarangay} className="flex flex-col flex-1 min-h-0">
              <ModalBody>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">Barangay Name</label>
                    <input
                      type="text"
                      required
                      value={editingBarangayModal.name}
                      onChange={(e) => setEditingBarangayModal({ ...editingBarangayModal, name: e.target.value })}
                      className="w-full bg-slate-950 border border-slate-800 focus:border-blue-500 rounded-xl px-3.5 py-2 text-[13.5px] text-white focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">Zone Code</label>
                    <input
                      type="text"
                      required
                      value={editingBarangayModal.code}
                      onChange={(e) => setEditingBarangayModal({ ...editingBarangayModal, code: e.target.value })}
                      className="w-full bg-slate-950 border border-slate-800 focus:border-blue-500 rounded-xl px-3.5 py-2 text-[13.5px] text-white font-mono focus:outline-none"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">Supervisor</label>
                    <input
                      type="text"
                      value={editingBarangayModal.supervisor}
                      onChange={(e) => setEditingBarangayModal({ ...editingBarangayModal, supervisor: e.target.value })}
                      className="w-full bg-slate-950 border border-slate-800 focus:border-blue-500 rounded-xl px-3.5 py-2 text-[13.5px] text-white focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">Rate (₱/m³)</label>
                    <input
                      type="number"
                      step="0.01"
                      required
                      value={editingBarangayModal.ratePerM3}
                      onChange={(e) => setEditingBarangayModal({ ...editingBarangayModal, ratePerM3: parseFloat(e.target.value) || 0 })}
                      className="w-full bg-slate-950 border border-slate-800 focus:border-blue-500 rounded-xl px-3.5 py-2 text-[13.5px] text-white font-mono tabular-nums focus:outline-none"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">Billing / Reading Schedule</label>
                  <input
                    type="text"
                    value={editingBarangayModal.schedule}
                    onChange={(e) => setEditingBarangayModal({ ...editingBarangayModal, schedule: e.target.value })}
                    className="w-full bg-slate-950 border border-slate-800 focus:border-blue-500 rounded-xl px-3.5 py-2 text-[13.5px] text-white focus:outline-none"
                  />
                </div>
              </ModalBody>
              <ModalFooter>
                <ModalButton variant="secondary" onClick={() => setEditingBarangayModal(null)}>
                  Cancel
                </ModalButton>
                <ModalButton type="submit" variant="primary">
                  Save Changes
                </ModalButton>
              </ModalFooter>
            </form>
          </>
        )}
      </Modal>

      {/* EDIT METER MODAL (Restricted strictly to Water Meters Module) */}
      {activeTab === 'meters' && editingMeterModal && (() => {
        const lookupSerial = (editingMeterOriginalNumber || editingMeterModal.meterNumber || '').trim();
        const persistedMeter = meters.find(
          m => (m.meterNumber || '').trim().toUpperCase() === lookupSerial.toUpperCase()
        );
        const baselineStatus = persistedMeter ? normalizeMeterStatus(persistedMeter.status) : 'active';
        const selectedStatus = normalizeMeterStatus(editingMeterModal.status);
        const willChangeStatus = baselineStatus !== selectedStatus;
        const modalLinkedConsumer = resolveLinkedConsumerForMeter(editingMeterModal, consumers);
        const modalInstallReq = resolveInstallationRequestForMeter(editingMeterModal, installationRequests);
        const modalAccountNum = (editingMeterModal.linkedAccountNumber || modalLinkedConsumer?.accountNumber || '').replace(/^#/, '').trim();
        const isEditMeterTagPending = isPendingMeterTag(editingMeterModal.meterNumber);

        return (
          <Modal
            portal
            isOpen={true}
            onClose={() => {
              setEditingMeterModal(null);
              setEditingMeterOriginalNumber('');
              setMeterStatusRemarks('');
            }}
            size="lg"
            maxHeightClass="max-h-[88vh]"
            zIndexClass="z-[155]"
            ariaLabel={`Update Water Meter ${isEditMeterTagPending ? editingMeterModal.serialNumber || '' : `#${editingMeterModal.meterNumber}`}`}
          >
              <div className="px-4 sm:px-5 py-2.5 sm:py-3 bg-slate-950 border-b border-slate-800 flex items-center justify-between gap-3 shrink-0">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="p-2 bg-sky-500/15 border border-sky-500/30 rounded-xl text-sky-400 shrink-0">
                    <Gauge className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold text-sky-400 leading-tight">Water Meter Administration</p>
                    <h3 className="text-sm sm:text-base font-bold text-white leading-snug truncate">
                      {isEditMeterTagPending
                        ? `Update Water Meter ${editingMeterModal.serialNumber || '(Pending Consumer IDs)'}`
                        : `Update Water Meter #${editingMeterModal.meterNumber}`}
                    </h3>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setEditingMeterModal(null);
                    setEditingMeterOriginalNumber('');
                    setMeterStatusRemarks('');
                  }}
                  className="text-slate-400 hover:text-white p-1.5 rounded-lg hover:bg-slate-800 cursor-pointer shrink-0 transition"
                  aria-label="Close meter editor"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <form onSubmit={handleUpdateMeter} className="flex flex-col flex-1 min-h-0">
                <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-3.5 text-xs">
                  {/* Linked Consumer Summary */}
                  <div className="bg-slate-950/75 border border-slate-800 rounded-xl px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="space-y-0.5 min-w-0">
                      <span className="text-[11px] font-medium text-slate-400 block">
                        Associated Consumer Account
                      </span>
                      {modalLinkedConsumer ? (
                        <>
                          <p className="text-xs font-bold text-white truncate">{modalLinkedConsumer.name}</p>
                          <p className="text-[11px] text-slate-300 font-mono tabular-nums">
                            Account #{modalAccountNum} · Brgy. {modalLinkedConsumer.barangay}
                          </p>
                        </>
                      ) : modalAccountNum && isRealIssuedAccountNumber(modalAccountNum) ? (
                        <p className="text-xs font-bold text-sky-300 font-mono tabular-nums">Account #{modalAccountNum}</p>
                      ) : modalInstallReq ? (
                        <>
                          <p className="text-xs font-bold text-amber-300 truncate">{modalInstallReq.consumerName}</p>
                          <p className="text-[11px] text-slate-400 font-mono tabular-nums">
                            App #{modalInstallReq.applicationNumber} · Account &amp; Tag # pending in Consumers module
                          </p>
                        </>
                      ) : (
                        <p className="text-xs text-slate-400">No consumer account currently linked</p>
                      )}
                    </div>
                    <div className="shrink-0 sm:text-right">
                      <span className="text-[11px] font-medium text-slate-400 block">
                        Current Status
                      </span>
                      <span className="text-xs font-bold text-slate-200 block mt-0.5">
                        {formatMeterStatusLabel(baselineStatus)}
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-300 mb-1">Meter Tag # *</label>
                      <input
                        type="text"
                        required
                        value={editingMeterModal.meterNumber}
                        onChange={(e) => setEditingMeterModal({ ...editingMeterModal, meterNumber: e.target.value })}
                        readOnly={isEditMeterTagPending}
                        className={`w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-[13px] font-mono tabular-nums focus:outline-none focus:border-blue-500 ${
                          isEditMeterTagPending ? 'text-amber-300/80 cursor-not-allowed' : 'text-white'
                        }`}
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-300 mb-1">Water Meter ID / Serial #</label>
                      <input
                        type="text"
                        placeholder="e.g. WM-TWD-2026-0001"
                        value={editingMeterModal.serialNumber || ''}
                        onChange={(e) => setEditingMeterModal({ ...editingMeterModal, serialNumber: e.target.value })}
                        className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-[13px] text-white font-mono tabular-nums focus:outline-none focus:border-blue-500"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-300 mb-1">Brand *</label>
                      <input
                        type="text"
                        required
                        value={editingMeterModal.brand}
                        onChange={(e) => setEditingMeterModal({ ...editingMeterModal, brand: e.target.value })}
                        className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-[13px] text-white focus:outline-none focus:border-blue-500"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-300 mb-1">Linked Account #</label>
                      <input
                        type="text"
                        value={editingMeterModal.linkedAccountNumber || ''}
                        placeholder="Assigned in Consumers module"
                        onChange={(e) => setEditingMeterModal({ ...editingMeterModal, linkedAccountNumber: e.target.value })}
                        readOnly={isEditMeterTagPending}
                        className={`w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-[13px] font-mono tabular-nums focus:outline-none focus:border-blue-500 ${
                          isEditMeterTagPending ? 'text-slate-400 cursor-not-allowed' : 'text-white'
                        }`}
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-300 mb-1">Water Meter Status *</label>
                      <select
                        value={editingMeterModal.status}
                        onChange={(e) => setEditingMeterModal({ ...editingMeterModal, status: e.target.value as WaterMeter['status'] })}
                        className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-[13px] font-semibold text-white focus:outline-none focus:border-blue-500 cursor-pointer"
                      >
                        <option value="active">Active</option>
                        <option value="unassigned">Pending Consumer IDs (Unassigned)</option>
                        <option value="inactive">Inactive</option>
                        <option value="damaged">Damaged</option>
                        <option value="maintenance">Under Maintenance</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="block text-xs font-semibold text-slate-300">
                        Administrator Remarks (Sent in Consumer Notice)
                      </label>
                      {meterStatusRemarks && (
                        <button
                          type="button"
                          onClick={() => setMeterStatusRemarks('')}
                          className="text-xs font-semibold text-slate-400 hover:text-slate-200 cursor-pointer"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                    <textarea
                      rows={3}
                      value={meterStatusRemarks}
                      onChange={(e) => setMeterStatusRemarks(e.target.value)}
                      placeholder="Optional: Add inspection findings, scheduled maintenance details, or instructions..."
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-[13px] text-white placeholder-slate-500 focus:outline-none focus:border-blue-500 resize-none leading-relaxed"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">Installation Date</label>
                    <input
                      type="date"
                      value={editingMeterModal.installationDate}
                      onChange={(e) => setEditingMeterModal({ ...editingMeterModal, installationDate: e.target.value })}
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-[13px] text-white font-mono tabular-nums focus:outline-none focus:border-blue-500"
                    />
                  </div>

                  <ActionGuidanceBox
                    tone={willChangeStatus && modalLinkedConsumer ? 'info' : 'neutral'}
                    icon={<Bell className="h-4 w-4" />}
                    title={
                      willChangeStatus && modalLinkedConsumer
                        ? `Automatic Notification Ready: ${formatMeterStatusLabel(baselineStatus)} → ${formatMeterStatusLabel(selectedStatus)}`
                        : 'Consumer Notification Behavior'
                    }
                    description={
                      willChangeStatus && modalLinkedConsumer ? (
                        <>
                          Once saved, <strong className="text-white">{modalLinkedConsumer.name}</strong> (<span className="font-mono tabular-nums">#{modalAccountNum}</span>) will automatically receive an official notice in their Notification Center.
                        </>
                      ) : willChangeStatus && !modalLinkedConsumer ? (
                        <>
                          Status will update to <strong className="text-slate-100">{formatMeterStatusLabel(selectedStatus)}</strong> in Activity Logs (no consumer linked to notify).
                        </>
                      ) : (
                        <>
                          Meter status remains <strong className="text-slate-100">{formatMeterStatusLabel(selectedStatus)}</strong>. Hardware or remarks updates will not trigger a duplicate notice.
                        </>
                      )
                    }
                  />
                </div>

                <div className="px-4 sm:px-5 py-2.5 bg-slate-950 border-t border-slate-800 flex items-center justify-end gap-2 shrink-0">
                  <ModalButton
                    variant="secondary"
                    disabled={isSavingMeterUpdate}
                    onClick={() => {
                      setEditingMeterModal(null);
                      setEditingMeterOriginalNumber('');
                      setMeterStatusRemarks('');
                    }}
                  >
                    Cancel
                  </ModalButton>
                  <ModalButton
                    type="submit"
                    variant="primary"
                    disabled={isSavingMeterUpdate}
                  >
                    {isSavingMeterUpdate
                      ? 'Saving Update...'
                      : willChangeStatus && modalLinkedConsumer
                      ? 'Save & Notify Consumer'
                      : 'Save Changes'}
                  </ModalButton>
                </div>
              </form>
          </Modal>
        );
      })()}

      {/* EDIT ANNOUNCEMENT MODAL */}
      <Modal
        isOpen={Boolean(editingAnnouncementModal)}
        onClose={() => setEditingAnnouncementModal(null)}
        size="md"
        zIndexClass="z-50"
        ariaLabel="Edit Advisory Bulletin"
      >
        {editingAnnouncementModal && (
          <>
            <ModalHeader
              eyebrow="District Advisory"
              title="Edit Advisory Bulletin"
              tone="info"
              icon={<BookOpen className="h-4 w-4" />}
              onClose={() => setEditingAnnouncementModal(null)}
            />
            <form onSubmit={handleUpdateAnnouncement} className="flex flex-col flex-1 min-h-0">
              <ModalBody>
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">Title</label>
                  <input
                    type="text"
                    required
                    value={editingAnnouncementModal.title}
                    onChange={(e) => setEditingAnnouncementModal({ ...editingAnnouncementModal, title: e.target.value })}
                    className="w-full bg-slate-950 border border-slate-800 focus:border-blue-500 rounded-xl px-3.5 py-2 text-[13.5px] text-white focus:outline-none"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">Category</label>
                    <select
                      value={editingAnnouncementModal.category}
                      onChange={(e: any) => setEditingAnnouncementModal({ ...editingAnnouncementModal, category: e.target.value })}
                      className="w-full bg-slate-950 border border-slate-800 focus:border-blue-500 rounded-xl px-3.5 py-2 text-[13.5px] text-white focus:outline-none cursor-pointer"
                    >
                      <option value="disruption">Service Disruption</option>
                      <option value="maintenance">Preventive Maintenance</option>
                      <option value="event">Community Event</option>
                      <option value="info">General Info</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">Posted By</label>
                    <input
                      type="text"
                      value={editingAnnouncementModal.postedBy}
                      onChange={(e) => setEditingAnnouncementModal({ ...editingAnnouncementModal, postedBy: e.target.value })}
                      className="w-full bg-slate-950 border border-slate-800 focus:border-blue-500 rounded-xl px-3.5 py-2 text-[13.5px] text-white focus:outline-none"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">Content</label>
                  <textarea
                    rows={5}
                    required
                    value={editingAnnouncementModal.content}
                    onChange={(e) => setEditingAnnouncementModal({ ...editingAnnouncementModal, content: e.target.value })}
                    className="w-full bg-slate-950 border border-slate-800 focus:border-blue-500 rounded-xl px-3.5 py-2.5 text-[13.5px] leading-relaxed text-white focus:outline-none resize-none"
                  />
                </div>
              </ModalBody>
              <ModalFooter>
                <ModalButton variant="secondary" onClick={() => setEditingAnnouncementModal(null)}>
                  Cancel
                </ModalButton>
                <ModalButton type="submit" variant="primary">
                  Save Changes
                </ModalButton>
              </ModalFooter>
            </form>
          </>
        )}
      </Modal>

      {/* EDIT METER READER MODAL */}
      <Modal
        isOpen={Boolean(editingReaderModal)}
        onClose={() => setEditingReaderModal(null)}
        size="md"
        zIndexClass="z-50"
        ariaLabel="Edit Meter Reader Officer"
      >
        {editingReaderModal && (
          <>
            <ModalHeader
              eyebrow="Field Operations Roster"
              title="Edit Meter Reader Officer"
              subtitle="Update field credentials, duty status, and service route"
              tone="info"
              icon={<UserCheck className="h-4 w-4" />}
              onClose={() => setEditingReaderModal(null)}
            />
            <form onSubmit={handleUpdateReader} className="flex flex-col flex-1 min-h-0">
              <ModalBody>
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">Full Officer Name</label>
                  <input
                    type="text"
                    required
                    value={editingReaderModal.name}
                    onChange={(e) => setEditingReaderModal({ ...editingReaderModal, name: e.target.value })}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2 text-[13px] font-medium text-slate-100 placeholder-slate-500 focus:outline-none focus:border-blue-500"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">Username / Badge ID</label>
                    <input
                      type="text"
                      required
                      value={editingReaderModal.username || ''}
                      onChange={(e) => setEditingReaderModal({ ...editingReaderModal, username: e.target.value })}
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2 text-[13px] font-mono text-slate-100 placeholder-slate-500 focus:outline-none focus:border-blue-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">Duty Status</label>
                    <select
                      value={editingReaderModal.employmentStatus || 'active'}
                      onChange={(e: any) => setEditingReaderModal({ 
                        ...editingReaderModal, 
                        employmentStatus: e.target.value,
                        status: e.target.value
                      })}
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2 text-[13px] font-semibold text-slate-200 focus:outline-none focus:border-blue-500 cursor-pointer"
                    >
                      <option value="active">Active Duty</option>
                      <option value="pending_approval">Pending Approval</option>
                      <option value="inactive">Inactive / Standby</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">Mobile Phone / Contact</label>
                    <input
                      type="text"
                      placeholder="09XXXXXXXXX"
                      value={editingReaderModal.contactNumber || ''}
                      onChange={(e) => setEditingReaderModal({ ...editingReaderModal, contactNumber: e.target.value })}
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2 text-[13px] font-mono tabular-nums text-slate-100 placeholder-slate-500 focus:outline-none focus:border-blue-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">Terminal PIN / Password</label>
                    <input
                      type="text"
                      placeholder="e.g. 1234"
                      value={editingReaderModal.password || editingReaderModal.pin || ''}
                      onChange={(e) => setEditingReaderModal({ 
                        ...editingReaderModal, 
                        password: e.target.value,
                        pin: e.target.value
                      })}
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2 text-[13px] font-mono text-slate-100 placeholder-slate-500 focus:outline-none focus:border-blue-500"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">Email Address</label>
                  <input
                    type="email"
                    placeholder="officer@tagoloanwater.ph"
                    value={editingReaderModal.email || ''}
                    onChange={(e) => setEditingReaderModal({ ...editingReaderModal, email: e.target.value })}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2 text-[13px] font-medium text-slate-100 placeholder-slate-500 focus:outline-none focus:border-blue-500"
                  />
                </div>

                <div>
                  {(() => {
                    const selectedEditRoutes = resolveReaderAssignedRoutes(editingReaderModal);
                    const optionPool: string[] = [];
                    const seenOpt = new Set<string>();
                    const addOpt = (label?: string) => {
                      const clean = (label || '').trim();
                      if (!clean) return;
                      const key = clean.toLowerCase();
                      if (seenOpt.has(key)) return;
                      seenOpt.add(key);
                      optionPool.push(clean);
                    };
                    selectedEditRoutes.forEach(addOpt);
                    barangayList.forEach(bg => addOpt(bg.name));
                    routes.forEach(rt => addOpt(rt.routeName));

                    const toggleRouteSelection = (routeLabel: string) => {
                      const lowerTarget = routeLabel.toLowerCase();
                      const isSelected = selectedEditRoutes.some(item => item.toLowerCase() === lowerTarget);
                      let nextRoutes: string[];
                      if (isSelected) {
                        if (selectedEditRoutes.length <= 1) return;
                        nextRoutes = selectedEditRoutes.filter(item => item.toLowerCase() !== lowerTarget);
                      } else {
                        nextRoutes = [...selectedEditRoutes, routeLabel];
                      }
                      const joinedNext = nextRoutes.join(', ');
                      setEditingReaderModal({
                        ...editingReaderModal,
                        assignedRoutes: nextRoutes,
                        targetRoute: joinedNext,
                        zone: joinedNext
                      });
                    };

                    return (
                      <>
                        <div className="flex items-center justify-between mb-1.5">
                          <label className="block text-xs font-semibold text-slate-300">
                            Assigned Route Areas (Select 1 or more)
                          </label>
                          <span className="text-[11px] font-mono tabular-nums font-semibold text-blue-300">
                            {selectedEditRoutes.length} Selected
                          </span>
                        </div>
                        <div className="bg-slate-950 border border-slate-800 rounded-xl p-2.5 max-h-44 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                          {optionPool.map(opt => {
                            const checked = selectedEditRoutes.some(item => item.toLowerCase() === opt.toLowerCase());
                            return (
                              <button
                                key={`edit-reader-route-${opt}`}
                                type="button"
                                onClick={() => toggleRouteSelection(opt)}
                                className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-left text-xs font-semibold border transition cursor-pointer ${
                                  checked
                                    ? 'bg-blue-950/80 border-blue-600 text-blue-200'
                                    : 'bg-slate-900/70 border-slate-800 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                                }`}
                              >
                                <span className="truncate">{opt}</span>
                                <span
                                  className={`w-4 h-4 rounded flex items-center justify-center shrink-0 text-[10px] border ${
                                    checked
                                      ? 'bg-blue-600 border-blue-500 text-white'
                                      : 'border-slate-700 bg-slate-950 text-transparent'
                                  }`}
                                >
                                  ✓
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </>
                    );
                  })()}
                </div>
              </ModalBody>
              <ModalFooter>
                <ModalButton variant="secondary" onClick={() => setEditingReaderModal(null)}>
                  Cancel
                </ModalButton>
                <ModalButton type="submit" variant="primary">
                  Save Officer Profile
                </ModalButton>
              </ModalFooter>
            </form>
          </>
        )}
      </Modal>

      {/* ------------------------------------------------------------- */}
      {/* GLOBAL SANDBOX-SAFE CONFIRMATION MODAL                        */}
      {/* ------------------------------------------------------------- */}
      <Modal
        isOpen={confirmDialog.isOpen}
        onClose={() => setConfirmDialog(prev => ({ ...prev, isOpen: false }))}
        size="sm"
        zIndexClass="z-50"
        ariaLabel={confirmDialog.title || 'Action Confirmation'}
      >
        <NotificationModalHeader
          title={confirmDialog.title}
          status={{
            label: 'Action Confirmation',
            tone:
              confirmDialog.confirmVariant === 'success'
                ? 'success'
                : confirmDialog.confirmVariant === 'primary'
                ? 'info'
                : 'danger',
          }}
          tone={
            confirmDialog.confirmVariant === 'success'
              ? 'success'
              : confirmDialog.confirmVariant === 'primary'
              ? 'info'
              : 'danger'
          }
          icon={
            confirmDialog.confirmVariant === 'success' ? (
              <CheckCheck className="h-4 w-4" />
            ) : confirmDialog.confirmVariant === 'primary' ? (
              <CheckCircle className="h-4 w-4" />
            ) : (
              <AlertTriangle className="h-4 w-4" />
            )
          }
          onClose={() => setConfirmDialog(prev => ({ ...prev, isOpen: false }))}
        />
        <ModalBody>
          <p className="text-[13.5px] text-slate-200 leading-[1.6] whitespace-pre-line">
            {confirmDialog.message}
          </p>
        </ModalBody>
        <ModalFooter>
          <ModalButton
            variant="secondary"
            onClick={() => setConfirmDialog(prev => ({ ...prev, isOpen: false }))}
          >
            Cancel
          </ModalButton>
          <ModalButton
            variant={
              confirmDialog.confirmVariant === 'success'
                ? 'success'
                : confirmDialog.confirmVariant === 'primary'
                ? 'primary'
                : 'danger'
            }
            onClick={() => {
              const action = confirmDialog.onConfirm;
              setConfirmDialog(prev => ({ ...prev, isOpen: false }));
              action();
            }}
          >
            {confirmDialog.confirmLabel || 'Confirm'}
          </ModalButton>
        </ModalFooter>
      </Modal>

      {/* ------------------------------------------------------------- */}
      {/* IN-APP WATER BILL CANCELLATION MODAL                           */}
      {/* ------------------------------------------------------------- */}
      <Modal
        isOpen={Boolean(cancelBillModal.isOpen && cancelBillModal.bill)}
        onClose={() => setCancelBillModal({ isOpen: false, bill: null, reason: '' })}
        size="md"
        zIndexClass="z-50"
        ariaLabel="Cancel Water Billing Statement"
      >
        {cancelBillModal.bill && (
          <>
            <NotificationModalHeader
              title="Cancel Water Billing Statement"
              idCode={`#${cancelBillModal.bill.id}`}
              status={{ label: 'Bill Cancellation', tone: 'danger' }}
              tone="danger"
              icon={<XCircle className="h-4 w-4" />}
              onClose={() => setCancelBillModal({ isOpen: false, bill: null, reason: '' })}
            />
            <ModalBody>
              <NoticeDetailGrid
                columns={2}
                items={[
                  { label: 'Consumer Name', value: cancelBillModal.bill.consumerName },
                  { label: 'Account Number', value: `#${cancelBillModal.bill.accountNumber}`, tone: 'info', mono: true },
                  { label: 'Billing Period', value: cancelBillModal.bill.billingPeriod || 'N/A' },
                  {
                    label: 'Billed Amount',
                    value: `₱${(cancelBillModal.bill.totalAmount || calculateCostOf(cancelBillModal.bill.consumption, cancelBillModal.bill.classification)).toFixed(2)}`,
                    tone: 'danger',
                    mono: true,
                  },
                ]}
              />

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-300">
                  Reason for Cancellation <span className="text-rose-400">*</span>
                </label>
                <textarea
                  value={cancelBillModal.reason}
                  onChange={(e) => setCancelBillModal(prev => ({ ...prev, reason: e.target.value }))}
                  placeholder="e.g. Erroneous meter reading entered, administrative rate adjustment, or leak disputed..."
                  rows={3}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-[13.5px] leading-relaxed text-white placeholder-slate-500 focus:outline-none focus:border-rose-500 resize-none"
                />
                <p className="text-xs text-slate-400 leading-relaxed">
                  This reason will be recorded permanently in the official utility audit trail.
                </p>
              </div>
            </ModalBody>
            <ModalFooter>
              <ModalButton
                variant="secondary"
                onClick={() => setCancelBillModal({ isOpen: false, bill: null, reason: '' })}
              >
                Keep Bill
              </ModalButton>
              <ModalButton
                variant="danger"
                disabled={!cancelBillModal.reason.trim()}
                onClick={() => {
                  const bill = cancelBillModal.bill;
                  const reason = cancelBillModal.reason.trim();
                  if (!bill || !reason) return;

                  const cancelledBill: MeterReading = {
                    ...bill,
                    status: 'cancelled' as any,
                    isDisconnectionNoticeIssued: false,
                  };
                  const rawUpdatedReadings = readings.map(r => (r.id === bill.id ? cancelledBill : r));
                  const updatedReadings = sanitizeMultiBillDuplicateArrears<MeterReading>(rawUpdatedReadings);
                  setReadings(updatedReadings);
                  mockDb.saveReadings(updatedReadings);

                  const cleanBillAcc = String(bill.accountNumber || '').replace(/^#/, '').trim().toUpperCase();
                  const accountIssuedRemaining = updatedReadings.filter(
                    r =>
                      String(r.accountNumber || '').replace(/^#/, '').trim().toUpperCase() === cleanBillAcc &&
                      r.status !== 'cancelled' &&
                      isOfficialBillIssued(r)
                  );
                  apiClient
                    .reconcileBillings(
                      { readings: [cancelledBill, ...accountIssuedRemaining], accountNumber: bill.accountNumber },
                      { skipLogging: true }
                    )
                    .catch(() => {});

                  if (cleanBillAcc) {
                    const targetConsumer = consumers.find(
                      c => String(c.accountNumber || '').replace(/^#/, '').trim().toUpperCase() === cleanBillAcc
                    );
                    if (targetConsumer) {
                      const newBalance = computeAccountOutstandingBalance(
                        updatedReadings,
                        targetConsumer.accountNumber,
                        targetConsumer.consumerType
                      );
                      const verifiedRemaining = updatedReadings
                        .filter(
                          r =>
                            String(r.accountNumber || '').replace(/^#/, '').trim().toUpperCase() === cleanBillAcc &&
                            r.status === 'verified'
                        )
                        .sort(compareReadingsCanonical);
                      const latestVerified = verifiedRemaining[0];
                      const evalAfter = evaluateAccountGracePeriod(
                        { ...targetConsumer, outstandingBalance: newBalance },
                        updatedReadings
                      );
                      const isNotice =
                        normalizeConsumerStatus(targetConsumer.status, Boolean(targetConsumer.isDisconnected)) === 'Disconnection Notice';
                      const shouldRestore = Boolean(isNotice && (newBalance <= 0.5 || !evalAfter.isExceeded));
                      const nowIso = new Date().toISOString();
                      const updatedConsumer: Consumer = {
                        ...targetConsumer,
                        outstandingBalance: newBalance,
                        ...(latestVerified
                          ? {
                              previousReading: latestVerified.previousReading,
                              presentReading: latestVerified.presentReading ?? latestVerified.currentReading,
                              currentReading: latestVerified.currentReading,
                              lastConsumption: latestVerified.consumption,
                              lastReadingDate: latestVerified.readingDate,
                            }
                          : {}),
                        ...(shouldRestore
                          ? {
                              status: 'active' as const,
                              statusUpdatedAt: nowIso,
                              disconnectionNoticeDate: undefined,
                              disconnectionCutoffDate: undefined,
                              blockReason: undefined,
                              gracePeriodOverdueDays: 0,
                              unpaidCyclesCount: 0,
                            }
                          : {}),
                      };
                      const nextConsumers = consumers.map(c =>
                        String(c.accountNumber || '').replace(/^#/, '').trim().toUpperCase() === cleanBillAcc
                          ? updatedConsumer
                          : c
                      );
                      mockDb.saveConsumers(nextConsumers);
                      setConsumers(nextConsumers);
                      apiClient.reconcileConsumers([updatedConsumer]).catch(() => {});
                      pushIssuedConsumerToFirestore(updatedConsumer, undefined, undefined, false).catch(() => {});
                    }
                  }

                  sendRealtimeMessage('BILL_CANCELLED', {
                    reading: cancelledBill,
                    accountNumber: bill.accountNumber,
                    reason,
                  });

                  mockDb.addAuditLog(
                    currentUser.id,
                    currentUser.name,
                    'admin',
                    'Cancel Water Bill Statement',
                    `Cancelled bill #${bill.id} for Account #${bill.accountNumber} (${bill.consumerName}). Reason: "${reason}".`
                  );

                  window.dispatchEvent(new Event('twd_database_updated'));
                  toast.success('Bill Cancelled', `Bill #${bill.id} has been marked as CANCELLED.`);
                  setCancelBillModal({ isOpen: false, bill: null, reason: '' });
                }}
              >
                Confirm Cancellation
              </ModalButton>
            </ModalFooter>
          </>
        )}
      </Modal>

      {/* CREATE & ISSUE OFFICIAL CONSUMER BILLING MODAL */}
      {createBillModal.isOpen && (() => {
        const activeConsumers = consumers.filter(
          c => c.accountNumber && !c.accountNumber.toUpperCase().startsWith('PENDING') && c.status !== 'archived'
        );
        const selectedCons = activeConsumers.find(c => c.accountNumber === createBillModal.accountNumber);
        const cls: 'Residential' | 'Commercial' = selectedCons?.consumerType === 'Commercial' ? 'Commercial' : 'Residential';
        const odoPreview = computeOdometerConsumption(createBillModal.previousReading, createBillModal.currentReading);
        const prevIdx = odoPreview.previousReading;
        const currIdx = odoPreview.currentReading;
        const implausibleWrap = isImplausibleRollover(prevIdx, currIdx);
        const previewUsage = implausibleWrap ? 0 : odoPreview.consumption;
        const previewCfg = getActiveTariffConfig();
        const previewMinCharge = cls === 'Commercial' ? previewCfg.commercial.baseMinCharge : previewCfg.residential.baseMinCharge;
        const previewRatePerM3 = getEffectiveRatePerM3(cls, previewCfg);
        const previewWaterAmt = calculateWaterTariff(previewUsage, cls, previewCfg);
        const previewTax = calculateFranchiseTax(previewWaterAmt, previewCfg);
        const previewPenalty = calculateLatePenalty(previewWaterAmt, previewCfg);
        const previewArrears = selectedCons
          ? computeHistoricalArrearsForReading(
              readings,
              selectedCons.accountNumber,
              createBillModal.readingDate,
              createBillModal.sourceReadingId,
              cls
            )
          : 0;
        const previewTotal = Math.round((previewWaterAmt + previewTax + previewArrears) * 100) / 100;
        const previewAfterDue = Math.round((previewTotal + previewPenalty) * 100) / 100;
        const previewBillingDateLabel = new Date().toLocaleDateString('en-US', {
          month: 'short',
          day: 'numeric',
          year: 'numeric',
        });

        return (
          <Modal
            isOpen={true}
            onClose={() => setCreateBillModal(prev => ({ ...prev, isOpen: false }))}
            size="lg"
            zIndexClass="z-50"
            ariaLabel="Create and Issue Official Consumer Billing"
          >
            <ModalHeader
              eyebrow="Official Billing Issuance"
              title="Create & Issue Official Consumer Billing"
              subtitle="Unlocks the Water Billing Notice & Receipt on the consumer's dashboard."
              tone="info"
              icon={<ReceiptText className="h-4 w-4" />}
              onClose={() => setCreateBillModal(prev => ({ ...prev, isOpen: false }))}
            />

            <ModalBody>
                <div>
                  <label className="block font-semibold text-slate-300 text-xs mb-1.5">
                    Consumer Account <span className="text-rose-400">*</span>
                  </label>
                  <select
                    value={createBillModal.accountNumber}
                    onChange={e => {
                      const nextAcc = e.target.value;
                      const cReads = readings
                        .filter(r => r.accountNumber === nextAcc && r.status !== 'cancelled')
                        .sort(compareReadingsCanonical);
                      const unbilled = cReads.find(r => !isOfficialBillIssued(r));
                      const lastBilled = cReads.find(r => isOfficialBillIssued(r));
                      const p = unbilled ? unbilled.previousReading : lastBilled ? lastBilled.currentReading : 0;
                      const c = unbilled ? unbilled.currentReading : p;
                      setCreateBillModal(prev => {
                        const nextRDate = unbilled?.readingDate || prev.readingDate;
                        const nextDue = unbilled?.dueDate || computeDefaultDueDate(nextRDate);
                        return {
                          ...prev,
                          accountNumber: nextAcc,
                          sourceReadingId: unbilled?.id || '',
                          billingPeriod:
                            unbilled?.billingPeriod || deriveBillingPeriodFromSchedule(nextRDate, nextDue),
                          readingDate: nextRDate,
                          dueDate: nextDue,
                          previousReading: formatOdometerReading(p),
                          currentReading: formatOdometerReading(c),
                        };
                      });
                    }}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-sm font-semibold text-white focus:outline-none focus:border-blue-500 cursor-pointer"
                  >
                    {activeConsumers.map((c, idx) => (
                      <option key={`bill-opt-${c.accountNumber || c.id || 'cons'}-${idx}`} value={c.accountNumber}>
                        #{c.accountNumber} — {c.name} ({c.consumerType || 'Residential'} · Meter #{c.meterNumber || 'N/A'})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-300 text-xs mb-1.5">Reading Date</label>
                    <input
                      type="date"
                      value={createBillModal.readingDate}
                      onChange={e => {
                        const nextReadDate = e.target.value;
                        const nextDueDate = computeDefaultDueDate(nextReadDate);
                        setCreateBillModal(prev => ({
                          ...prev,
                          readingDate: nextReadDate,
                          dueDate: nextDueDate,
                          billingPeriod: deriveBillingPeriodFromSchedule(nextReadDate, nextDueDate),
                        }));
                      }}
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-sm font-semibold text-white focus:outline-none focus:border-blue-500 font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-300 text-xs mb-1.5">Billing Period</label>
                    <input
                      type="text"
                      value={createBillModal.billingPeriod}
                      onChange={e => setCreateBillModal(prev => ({ ...prev, billingPeriod: e.target.value }))}
                      placeholder="e.g. October 2026"
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-sm font-semibold text-white focus:outline-none focus:border-blue-500"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-300 text-xs mb-1.5">Due Date</label>
                    <input
                      type="text"
                      value={createBillModal.dueDate}
                      onChange={e => setCreateBillModal(prev => ({ ...prev, dueDate: e.target.value }))}
                      placeholder="e.g. November 11, 2026"
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-sm font-semibold text-white focus:outline-none focus:border-blue-500"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-300 text-xs mb-1.5">Billing Date (Issued)</label>
                    <div className="w-full bg-slate-900/70 border border-slate-800 rounded-xl px-3.5 py-2.5 text-sm font-semibold text-slate-300 font-mono tabular-nums">
                      {previewBillingDateLabel}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-300 text-xs mb-1.5">
                      Previous Dial (00000–99999)
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={5}
                      pattern="[0-9]{1,5}"
                      placeholder="00000"
                      value={createBillModal.previousReading}
                      onChange={e =>
                        setCreateBillModal(prev => ({
                          ...prev,
                          previousReading: sanitizeOdometerInput(e.target.value),
                        }))
                      }
                      onBlur={() =>
                        setCreateBillModal(prev => ({
                          ...prev,
                          previousReading: padOdometerInput(prev.previousReading),
                        }))
                      }
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-sm font-mono tabular-nums tracking-widest font-bold text-white focus:outline-none focus:border-blue-500"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-300 text-xs mb-1.5">
                      Present Dial (00000–99999)
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={5}
                      pattern="[0-9]{1,5}"
                      placeholder="00000"
                      value={createBillModal.currentReading}
                      onChange={e =>
                        setCreateBillModal(prev => ({
                          ...prev,
                          currentReading: sanitizeOdometerInput(e.target.value),
                        }))
                      }
                      onBlur={() =>
                        setCreateBillModal(prev => ({
                          ...prev,
                          currentReading: padOdometerInput(prev.currentReading),
                        }))
                      }
                      className={`w-full bg-slate-950 border rounded-xl px-3.5 py-2.5 text-sm font-mono tabular-nums tracking-widest font-bold focus:outline-none ${
                        implausibleWrap
                          ? 'border-rose-500 text-rose-300 focus:border-rose-400'
                          : 'border-slate-800 text-sky-400 focus:border-blue-500'
                      }`}
                    />
                  </div>
                </div>

                {odoPreview.rolledOver && !implausibleWrap && (
                  <div className="bg-sky-950/50 border border-sky-700/60 rounded-xl px-4 py-2.5 text-xs text-sky-200 font-medium flex items-center justify-between gap-2">
                    <span>5-Digit Odometer Rollover Detected (99999 → 00000)</span>
                    <span className="font-mono tabular-nums font-bold text-sky-300">
                      {formatOdometerReading(prevIdx)} → {formatOdometerReading(currIdx)} (+{odoPreview.consumption} m³)
                    </span>
                  </div>
                )}

                {implausibleWrap && (
                  <div className="bg-rose-950/60 border border-rose-700/60 rounded-xl px-4 py-2.5 text-xs text-rose-200 font-medium leading-relaxed">
                    Present dial ({formatOdometerReading(currIdx)}) is lower than Previous dial ({formatOdometerReading(prevIdx)}). Enter a reading ≥ {formatOdometerReading(prevIdx)} unless the 5-digit odometer wrapped past 99999 → 00000.
                  </div>
                )}

                {/* Live 3-Pillar Preview */}
                <div className="bg-slate-950/75 border border-slate-800 rounded-xl p-4 space-y-2 text-[13px]">
                  <div className="flex justify-between text-slate-400">
                    <span>Odometer Dial Span</span>
                    <span className="font-mono tabular-nums font-semibold text-slate-200">
                      {formatOdometerReading(prevIdx)} → {formatOdometerReading(currIdx)}
                    </span>
                  </div>
                  <div className="flex justify-between text-slate-400">
                    <span>
                      {previewUsage <= 0
                        ? `Net Consumption (${cls} · 0 m³ — No Water Charge / ₱0.00)`
                        : `Net Consumption (${cls} · Min ₱${previewMinCharge.toFixed(2)} for 1–10 m³${previewUsage > 10 ? `, excess from ₱${previewRatePerM3.toFixed(2)}/m³` : ''})`}
                    </span>
                    <span className="font-mono tabular-nums font-bold text-cyan-300">{previewUsage} m³</span>
                  </div>
                  <div className="flex justify-between text-slate-300">
                    <span>Basic Water Charge (Bill Amt.)</span>
                    <span className="font-mono tabular-nums font-semibold text-white">₱{previewWaterAmt.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between text-slate-300">
                    <span>2% Local Franchise Tax</span>
                    <span className="font-mono tabular-nums font-semibold text-white">₱{previewTax.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between text-slate-300">
                    <span>Unpaid Arrears</span>
                    <span className="font-mono tabular-nums font-semibold text-amber-300">₱{previewArrears.toFixed(2)}</span>
                  </div>
                  <div className="pt-2.5 border-t border-slate-800 flex justify-between items-baseline">
                    <span className="font-bold text-white">Total Amount Due</span>
                    <span className="font-mono tabular-nums font-bold text-lg text-emerald-400">₱{previewTotal.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between text-xs text-rose-300 pt-0.5">
                    <span>Amount After Due Date (+10% Penalty: +₱{previewPenalty.toFixed(2)})</span>
                    <span className="font-mono tabular-nums font-bold">₱{previewAfterDue.toFixed(2)}</span>
                  </div>
                </div>
            </ModalBody>

            <ModalFooter>
              <ModalButton
                variant="secondary"
                onClick={() => setCreateBillModal(prev => ({ ...prev, isOpen: false }))}
              >
                Cancel
              </ModalButton>
              <ModalButton
                variant="primary"
                onClick={handleCreateAndIssueBilling}
              >
                <ReceiptText className="h-3.5 w-3.5" />
                <span>Generate &amp; Issue Billing</span>
              </ModalButton>
            </ModalFooter>
          </Modal>
        );
      })()}

      {/* DIRECT ADMIN NOTIFICATION BELL MODAL (READ & REPLY IN PLACE) */}
      <AdminInquiryReplyModal
        report={
          activeAdminBellReportId
            ? reports.find(
                r => r.id === activeAdminBellReportId || r.ticketNumber === activeAdminBellReportId
              ) || null
            : null
        }
        currentUser={currentUser}
        onClose={() => setActiveAdminBellReportId(null)}
        onReportUpdated={() => {
          syncAdminReportsLive();
        }}
        onOpenInCustomerService={(rep) => {
          setActiveAdminBellReportId(null);
          setActiveTab('announcements');
          setAnnouncementsSubTab('customer_service');
          setSelectedAdminReportId(rep.id);
        }}
      />

      {/* INTERACTIVE ROW-CLICK DETAIL MODAL 1: WATER METER & LINKED ACCOUNT COMPLETE DETAILS */}
      {viewingMeterDetailModal && (() => {
        const linkedConsumer = resolveLinkedConsumerForMeter(viewingMeterDetailModal, consumers);
        const linkedInstallReq = resolveInstallationRequestForMeter(viewingMeterDetailModal, installationRequests);
        const rawDisplayAcc = viewingMeterDetailModal.linkedAccountNumber || linkedConsumer?.accountNumber;
        const displayAcc = isRealIssuedAccountNumber(rawDisplayAcc) ? rawDisplayAcc : undefined;
        const isTagPending = isPendingMeterTag(viewingMeterDetailModal.meterNumber);
        const statusNorm = normalizeMeterStatus(viewingMeterDetailModal.status);
        const statusLabel = formatMeterStatusLabel(statusNorm);

        return (
          <Modal
            portal
            isOpen={true}
            onClose={() => setViewingMeterDetailModal(null)}
            size="md"
            zIndexClass="z-[155]"
            ariaLabel="Water Meter and Linked Account Details"
          >
              <div className="px-4 sm:px-5 py-2.5 sm:py-3 bg-slate-950 border-b border-slate-800 flex items-center justify-between gap-3 shrink-0">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="p-2 bg-sky-500/15 border border-sky-500/30 rounded-xl text-sky-400 shrink-0">
                    <Gauge className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[11px] font-mono tabular-nums text-sky-400 leading-tight">
                      {isTagPending
                        ? `Water Meter ID ${viewingMeterDetailModal.serialNumber || 'Pending'} · ${statusLabel}`
                        : `Meter Tag #${viewingMeterDetailModal.meterNumber} · ${statusLabel}`}
                    </p>
                    <h3 className="text-sm sm:text-base font-bold text-white leading-snug truncate">
                      Water Meter &amp; Linked Account Details
                    </h3>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setViewingMeterDetailModal(null)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer shrink-0"
                  aria-label="Close meter details"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="px-5 py-4 space-y-3.5 overflow-y-auto text-xs flex-1 min-h-0">
                <div className="bg-slate-950/75 border border-slate-800 rounded-xl px-3.5 py-3 grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <span className="text-[11px] font-medium text-slate-400 block">Official Meter Tag #</span>
                    <span className={`font-mono tabular-nums font-bold text-xs mt-0.5 block ${isTagPending ? 'text-amber-300' : 'text-white'}`}>
                      {isTagPending ? 'Pending Issuance in Consumers' : viewingMeterDetailModal.meterNumber}
                    </span>
                  </div>
                  <div>
                    <span className="text-[11px] font-medium text-slate-400 block">Water Meter ID / Serial #</span>
                    <span className="font-mono tabular-nums font-bold text-indigo-300 text-xs mt-0.5 block">
                      {viewingMeterDetailModal.serialNumber || 'Not recorded'}
                    </span>
                  </div>
                  <div>
                    <span className="text-[11px] font-medium text-slate-400 block">Meter Brand / Type</span>
                    <span className="font-semibold text-slate-200 mt-0.5 block">
                      {viewingMeterDetailModal.brand || 'EVER'}{viewingMeterDetailModal.size ? ` (${viewingMeterDetailModal.size})` : ''} · Mechanical Meter
                    </span>
                  </div>
                  <div>
                    <span className="text-[11px] font-medium text-slate-400 block">Installation Date</span>
                    <span className="font-mono tabular-nums text-slate-200 mt-0.5 block">
                      {viewingMeterDetailModal.installationDate || 'N/A'}
                    </span>
                  </div>
                  <div className="sm:col-span-2 pt-2 border-t border-slate-800/80 flex items-center justify-between">
                    <span className="text-[11px] font-medium text-slate-400">
                      Current 5-Digit Odometer Dial (00000–99999)
                    </span>
                    <span className="font-mono tabular-nums font-bold text-emerald-400 text-sm tracking-widest">
                      {formatOdometerReading(
                        viewingMeterDetailModal.lastReadingValue ??
                          linkedConsumer?.currentReading ??
                          linkedConsumer?.previousReading ??
                          0
                      )}
                    </span>
                  </div>
                </div>

                {viewingMeterDetailModal.remarks && (
                  <ActionGuidanceBox
                    tone="warning"
                    title="Operational Status Note / Remarks"
                    description={viewingMeterDetailModal.remarks}
                  />
                )}

                <div className="bg-slate-950/75 border border-slate-800 rounded-xl px-3.5 py-3 space-y-2">
                  <span className="text-[11px] font-semibold text-sky-400 block">
                    Linked Consumer Account Information
                  </span>
                  {linkedConsumer || displayAcc ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <span className="text-[11px] text-slate-400 block">Consumer Name</span>
                        <span className="font-semibold text-white block mt-0.5">
                          {linkedConsumer?.name || 'Assigned Consumer'}
                        </span>
                      </div>
                      <div>
                        <span className="text-[11px] text-slate-400 block">Official Account #</span>
                        <span className="font-mono tabular-nums font-bold text-sky-400 block mt-0.5">
                          #{displayAcc}
                        </span>
                      </div>
                      <div>
                        <span className="text-[11px] text-slate-400 block">Classification</span>
                        <span className="font-semibold text-slate-200 block mt-0.5">
                          {linkedConsumer?.consumerType || 'Residential'}
                        </span>
                      </div>
                      <div>
                        <span className="text-[11px] text-slate-400 block">Contact Number</span>
                        <span className="font-mono tabular-nums text-slate-200 block mt-0.5">
                          {linkedConsumer?.contactNumber || 'N/A'}
                        </span>
                      </div>
                      <div className="sm:col-span-2">
                        <span className="text-[11px] text-slate-400 block">Service Address / Barangay</span>
                        <span className="text-slate-200 block mt-0.5">
                          {linkedConsumer?.address || linkedConsumer?.barangay || 'Tagoloan Service Area'}
                        </span>
                      </div>
                    </div>
                  ) : linkedInstallReq ? (
                    <div className="space-y-1.5 text-xs">
                      <p className="text-amber-200 font-semibold">
                        {linkedInstallReq.consumerName} <span className="font-mono text-sky-400">({linkedInstallReq.applicationNumber})</span>
                      </p>
                      <p className="text-slate-400 text-[11px]">
                        Water Meter ID is registered. Official Account Number and Meter Tag Number are pending issuance in the Consumers module.
                      </p>
                    </div>
                  ) : (
                    <p className="text-slate-400">This water meter is currently unassigned in inventory.</p>
                  )}
                </div>
              </div>

              <div className="px-5 py-3 bg-slate-950 border-t border-slate-800 flex flex-wrap items-center justify-end gap-2 shrink-0">
                {linkedConsumer ? (
                  <ModalButton
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      const target = linkedConsumer;
                      setViewingMeterDetailModal(null);
                      handleOpenConsumerModal(target, 'view');
                    }}
                  >
                    Open Consumer Account
                  </ModalButton>
                ) : linkedInstallReq ? (
                  <ModalButton
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      const req = linkedInstallReq;
                      setViewingMeterDetailModal(null);
                      handleOpenConsumerForInstallationReq(req);
                    }}
                  >
                    Issue Account &amp; Tag in Consumers
                  </ModalButton>
                ) : null}
                <ModalButton
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    const target = viewingMeterDetailModal;
                    setViewingMeterDetailModal(null);
                    openMeterEditModal(target);
                  }}
                >
                  Update Meter Status
                </ModalButton>
                <ModalButton
                  variant="secondary"
                  size="sm"
                  onClick={() => setViewingMeterDetailModal(null)}
                >
                  Close
                </ModalButton>
              </div>
          </Modal>
        );
      })()}

      {/* INTERACTIVE ROW-CLICK DETAIL MODAL 2: METER READING & TELEMETRY COMPLETE DETAILS */}
      {viewingReadingDetailModal && (() => {
        const rd = viewingReadingDetailModal;
        const estBill = calculateCostOf(rd, rd.classification);
        const linkedCon = consumers.find(c => c.accountNumber === rd.accountNumber);
        const dialImg = rd.meterImageUrl || rd.imageUrl;

        return (
          <Modal
            isOpen={true}
            onClose={() => setViewingReadingDetailModal(null)}
            size="lg"
            zIndexClass="z-50"
            ariaLabel={`${rd.consumerName} Meter Reading Record`}
          >
            <ModalHeader
              eyebrow={
                <span className="font-mono tabular-nums">
                  Tx {rd.id} · Account #{rd.accountNumber} · {rd.billingPeriod || 'Current Period'}
                </span>
              }
              title={`${rd.consumerName} — Meter Reading Record`}
              tone="info"
              icon={<Activity className="h-4 w-4" />}
              onClose={() => setViewingReadingDetailModal(null)}
            />

            <ModalBody>
              <NoticeDetailGrid
                columns={4}
                items={[
                  { label: 'Previous Dial', value: formatOdometerReading(rd.previousReading), mono: true },
                  { label: 'Present Dial', value: formatOdometerReading(rd.presentReading ?? rd.currentReading), tone: 'info', mono: true },
                  { label: 'Consumption', value: `+${rd.consumption} m³`, tone: 'success', mono: true },
                  { label: 'Computed Charge', value: `₱${estBill.toFixed(2)}`, tone: 'warning', mono: true },
                ]}
              />

              <NoticeDetailGrid
                columns={2}
                items={[
                  {
                    label: 'Consumer & Classification',
                    value: `${rd.consumerName} (${rd.classification || linkedCon?.consumerType || 'Residential'})`,
                  },
                  {
                    label: 'Account # & Meter Tag #',
                    value: `#${rd.accountNumber} · Meter ${rd.meterNumber}`,
                    tone: 'info',
                    mono: true,
                  },
                  {
                    label: 'Reading Date & Status',
                    value: `${rd.readingDate || rd.meterReaderDate || 'Recorded'} · ${rd.status.toUpperCase()}`,
                  },
                  {
                    label: 'Field Inspector & Route',
                    value: `${rd.meterReaderName || 'Field Staff'} · ${rd.route || linkedCon?.barangay || 'Assigned Route'}`,
                  },
                  ...(rd.meterCondition
                    ? [
                        {
                          label: 'Field Meter Condition',
                          value: rd.meterCondition,
                          tone: (rd.meterCondition.toUpperCase() === 'NORMAL' ? 'success' : 'warning') as 'success' | 'warning',
                        },
                      ]
                    : []),
                  ...(typeof rd.ocrConfidence === 'number'
                    ? [
                        {
                          label: 'Handheld Camera OCR Confidence',
                          value: rd.ocrConfidence <= 1 ? `${Math.round(rd.ocrConfidence * 100)}%` : `${Math.round(rd.ocrConfidence)}%`,
                          tone: 'info' as const,
                          mono: true,
                        },
                      ]
                    : []),
                  ...(rd.gpsLocation
                    ? [
                        {
                          label: 'GPS Telemetry Coordinates',
                          value: `${rd.gpsLocation}${typeof rd.gpsAccuracy === 'number' ? ` (±${Math.round(rd.gpsAccuracy)}m)` : ''}`,
                          mono: true,
                        },
                      ]
                    : []),
                  ...(rd.notes
                    ? [
                        {
                          label: 'Inspector / Audit Notes',
                          value: rd.notes,
                        },
                      ]
                    : []),
                ]}
              />

              {rd.anomalyReason && (
                <ActionGuidanceBox
                  tone="danger"
                  title="Handheld Anomaly Alert"
                  description={rd.anomalyReason}
                />
              )}

              {dialImg && (
                <div className="bg-slate-950/75 border border-slate-800 rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-3">
                  <div>
                    <span className="text-xs font-semibold text-white block">Meter Dial Verification Photo</span>
                    <span className="text-slate-400 text-[11px]">Captured during field inspection for Account #{rd.accountNumber}</span>
                  </div>
                  <ModalButton
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setSelectedPhotoUrl(dialImg);
                      setSelectedPhotoAccount(rd.accountNumber);
                    }}
                  >
                    <Camera className="h-3.5 w-3.5 text-sky-400" />
                    <span>Open Photo</span>
                  </ModalButton>
                </div>
              )}
            </ModalBody>

            <ModalFooter>
              {rd.status === 'pending' && (
                <ModalButton
                  variant="warning"
                  size="sm"
                  onClick={() => {
                    const targetId = rd.id;
                    setViewingReadingDetailModal(null);
                    handleVerifyReading(targetId, 'flagged_abnormal');
                  }}
                >
                  <AlertTriangle className="h-3.5 w-3.5" />
                  <span>Flag for Re-inspection</span>
                </ModalButton>
              )}
              {(rd.status === 'pending' || rd.status === 'flagged_abnormal') && (
                <ModalButton
                  variant="success"
                  size="sm"
                  onClick={() => {
                    const target = rd;
                    setViewingReadingDetailModal(null);
                    handleApproveReadingBatch([target]);
                  }}
                >
                  <CheckCircle className="h-3.5 w-3.5" />
                  <span>Approve &amp; Issue Bill</span>
                </ModalButton>
              )}
              {rd.status === 'verified' && !isOfficialBillIssued(rd) && (
                <ModalButton
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    const target = rd;
                    setViewingReadingDetailModal(null);
                    handleIssueBillings([target]);
                  }}
                >
                  <ReceiptText className="h-3.5 w-3.5" />
                  <span>Issue Billing Statement</span>
                </ModalButton>
              )}
              <ModalButton
                variant="secondary"
                size="sm"
                onClick={() => setViewingReadingDetailModal(null)}
              >
                Close
              </ModalButton>
            </ModalFooter>
          </Modal>
        );
      })()}

      {/* INTERACTIVE ROW-CLICK DETAIL MODAL 3: STAFF / FIELD OFFICER COMPLETE PROFILE */}
      <Modal
        isOpen={Boolean(viewingStaffDetailModal)}
        onClose={() => setViewingStaffDetailModal(null)}
        size="md"
        zIndexClass="z-50"
        ariaLabel="Staff or Field Officer Complete Profile"
      >
        {viewingStaffDetailModal && (
          <>
            <ModalHeader
              eyebrow={viewingStaffDetailModal.isFieldOfficer ? 'Field Meter Reader Officer' : viewingStaffDetailModal.role}
              title={viewingStaffDetailModal.name}
              tone="info"
              icon={<UserCheck className="h-4 w-4" />}
              onClose={() => setViewingStaffDetailModal(null)}
            />
            <ModalBody>
              <NoticeDetailGrid
                columns={2}
                items={[
                  {
                    label: 'Staff / Badge ID',
                    value: viewingStaffDetailModal.employeeId || viewingStaffDetailModal.id,
                    mono: true,
                  },
                  {
                    label: 'Duty Status',
                    value: String(viewingStaffDetailModal.currentStatus || viewingStaffDetailModal.status || 'Active').toUpperCase(),
                    tone: 'success',
                  },
                  ...(viewingStaffDetailModal.email
                    ? [{ label: 'Official Email', value: viewingStaffDetailModal.email, mono: true }]
                    : []),
                  ...(viewingStaffDetailModal.username
                    ? [{ label: 'Handheld Username', value: `@${viewingStaffDetailModal.username}`, tone: 'info' as const, mono: true }]
                    : []),
                  ...(viewingStaffDetailModal.contactNumber
                    ? [{ label: 'Contact Number', value: viewingStaffDetailModal.contactNumber, mono: true }]
                    : []),
                  ...(viewingStaffDetailModal.department
                    ? [{ label: 'Department', value: viewingStaffDetailModal.department }]
                    : []),
                ]}
              />

              {(viewingStaffDetailModal.targetRouteDisplay || viewingStaffDetailModal.isFieldOfficer) && (
                <div>
                  {(() => {
                    const modalRoutes: string[] = Array.isArray(viewingStaffDetailModal.assignedRoutesList) && viewingStaffDetailModal.assignedRoutesList.length > 0
                      ? viewingStaffDetailModal.assignedRoutesList
                      : resolveReaderAssignedRoutes(viewingStaffDetailModal);
                    return (
                      <>
                        <div className="flex items-center justify-between gap-2 mb-1.5">
                          <span className="text-xs font-semibold text-slate-300">
                            {modalRoutes.length > 1 ? 'Assigned Service Route Areas' : 'Assigned Service Route / Zone'}
                          </span>
                          <span className="text-[11px] font-mono tabular-nums font-semibold text-sky-300">
                            {modalRoutes.length} {modalRoutes.length === 1 ? 'Route Area' : 'Route Areas'}
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-1.5 p-2.5 rounded-xl bg-slate-950/75 border border-slate-800">
                          {modalRoutes.map((rtArea, idx) => (
                            <span
                              key={`staff-modal-route-${idx}-${rtArea}`}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-blue-950/70 border border-blue-800/80 text-blue-200 font-semibold text-xs"
                            >
                              <MapPin className="h-3 w-3 text-blue-400 shrink-0" />
                              <span>{rtArea}</span>
                            </span>
                          ))}
                        </div>
                      </>
                    );
                  })()}
                </div>
              )}
            </ModalBody>
            <ModalFooter>
              {viewingStaffDetailModal.isFieldOfficer ? (
                <ModalButton
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    const target = viewingStaffDetailModal;
                    const normalizedRoutes = resolveReaderAssignedRoutes(target);
                    setViewingStaffDetailModal(null);
                    setEditingReaderModal({
                      ...target,
                      assignedRoutes: normalizedRoutes,
                      targetRoute: normalizedRoutes.join(', '),
                      zone: normalizedRoutes.join(', ')
                    });
                  }}
                >
                  Edit Assigned Routes &amp; Profile
                </ModalButton>
              ) : (
                <ModalButton
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    const target = viewingStaffDetailModal;
                    setViewingStaffDetailModal(null);
                    setEditingStaffModal({
                      id: target.id,
                      name: target.name,
                      email: target.email,
                      role: target.role,
                      department: target.department,
                      status: target.status,
                    });
                  }}
                >
                  Edit Permissions
                </ModalButton>
              )}
              <ModalButton
                variant="secondary"
                size="sm"
                onClick={() => setViewingStaffDetailModal(null)}
              >
                Close
              </ModalButton>
            </ModalFooter>
          </>
        )}
      </Modal>

      {/* INTERACTIVE ROW-CLICK DETAIL MODAL 4: DISTRICT ADVISORY COMPLETE DETAILS */}
      <Modal
        isOpen={Boolean(viewingAnnouncementModal)}
        onClose={() => setViewingAnnouncementModal(null)}
        size="md"
        zIndexClass="z-50"
        ariaLabel="District Advisory Complete Details"
      >
        {viewingAnnouncementModal && (
          <>
            <NotificationModalHeader
              title={viewingAnnouncementModal.title}
              idCode={viewingAnnouncementModal.id}
              status={{ label: viewingAnnouncementModal.category, tone: 'info' }}
              category={`Posted by ${viewingAnnouncementModal.postedBy}`}
              timestamp={viewingAnnouncementModal.date}
              tone="info"
              icon={<BookOpen className="h-4 w-4" />}
              onClose={() => setViewingAnnouncementModal(null)}
            />
            <ModalBody>
              <p className="text-[13.5px] text-slate-100 leading-[1.6] whitespace-pre-line">
                {viewingAnnouncementModal.content}
              </p>
            </ModalBody>
            <ModalFooter>
              <ModalButton
                variant="primary"
                size="sm"
                onClick={() => {
                  const target = viewingAnnouncementModal;
                  setViewingAnnouncementModal(null);
                  setEditingAnnouncementModal({ ...target });
                }}
              >
                Edit Advisory
              </ModalButton>
              <ModalButton
                variant="secondary"
                size="sm"
                onClick={() => setViewingAnnouncementModal(null)}
              >
                Close
              </ModalButton>
            </ModalFooter>
          </>
        )}
      </Modal>

      {/* Baymax 2.0 AI Admin Companion Widget */}
      <BaymaxChatWidget
        mode="admin"
        adminUser={currentUser}
        stats={{
          totalConsumers: consumers.length,
          activeReaders: readers.length,
          unbilledReadings: readings.filter(r => r.status !== 'cancelled' && !getCanonicalBillSettlement(r, r.classification).isCleared).length
        }}
        isOpen={isAdminBaymaxChatOpen}
        onOpenChange={setIsAdminBaymaxChatOpen}
      />

    </div>
  );
}
