/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from 'react';
import { 
  Compass, 
  Users, 
  Droplet, 
  BookOpen, 
  Activity, 
  Lock, 
  LogOut, 
  HelpCircle,
  FileText,
  User,
  AlertCircle,
  TrendingDown,
  TrendingUp,
  ChevronRight,
  Calculator,
  Calendar,
  Waves,
  CreditCard,
  Smartphone,
  ReceiptText,
  FileCheck,
  ShieldCheck,
  Wifi,
  Send,
  CheckCircle2,
  X,
  Menu,
  Clock,
  Bell,
  BarChart3,
  ListFilter,
  Eye,
  EyeOff,
  Printer,
  RefreshCw,
  MapPin,
  Tag,
  Hash,
  Phone,
  Mail,
  Home,
  Briefcase,
  Layers,
  Info,
  AlertTriangle,
  ArrowRight,
  LayoutDashboard,
  ExternalLink,
  Check,
  Upload,
  Camera,
  ZoomIn,
  Download,
  AlertOctagon,
  Image as ImageIcon,
  Award,
  MessageSquare,
  Plus,
  UserCheck,
  Gauge,
  Wrench,
  Building
} from 'lucide-react';
import { mockDb } from '../mockDb';
import { User as UserType, Consumer, MeterReading, Announcement, ConsumerNotification, ConsumerReport, WaterMeterInstallationRequest } from '../types';
import { ConsumerPortalSkeleton, TableSkeleton, CardsGridSkeleton } from './common/SkeletonLoader';
import DataLoadingIndicator from './common/DataLoadingIndicator';
import { BaymaxChatWidget } from './common/BaymaxChatWidget';
import { OverdueBillBanner, markOverdueBannerDismissedForBill } from './consumer/OverdueBillBanner';
import { DynamicDueAlert } from './consumer/DynamicDueAlert';
import { UploadReceiptModal } from './consumer/UploadReceiptModal';
import { MonthlyUsageReportModal, downloadConsumerUsageReportPdf } from './consumer/MonthlyUsageReportModal';
import { BillDetails } from './consumer/BillDetails';
import {
  OverallBillComputationModal,
  ComputationModalTab,
} from './consumer/OverallBillComputationModal';
import { ConsumerReportsSection } from './consumer/ConsumerReportsSection';
import { ConsumerInstallationSection } from './consumer/ConsumerInstallationSection';
import {
  Modal,
  NotificationModalHeader,
  ModalBody,
  ModalFooter,
  NoticeDetailGrid,
  ActionGuidanceBox,
  ModalButton,
  ModalTone,
} from './ui/Modal';
import {
  PortalMotionProvider,
  ModuleStage,
  SubViewStage,
  AnimatedHeaderTitle,
  ActiveNavIndicator,
} from './ui/PortalMotion';
import { AnimatePresence, motion } from 'motion/react';
import {
  NotificationBellButton,
  NotificationDropdownShell,
  NotificationItemCard,
  InlineNotificationBanner,
  NotificationTone,
} from './ui/NotificationCenter';
import { downloadOfficialReceiptPdf, printCleanElement } from '../utils/receiptPdfGenerator';
import { useToast } from '../context/ToastContext';
import { useLoading } from '../context/LoadingContext';
import {
  calculateWaterTariff,
  calculateFranchiseTax,
  computeAccountBillIncrementalMap,
  computeAccountOutstandingBalance,
  evaluateCanonicalAccountDelinquency,
  getActiveTariffConfig,
  getCanonicalBillSettlement,
  getEffectiveRatePerM3,
  getReadingEffectiveBillAmount,
  getReadingTotalAssessment,
  isConsumerExtensionActive as checkConsumerExtensionActive,
  isOfficialBaselineSchemaConfig,
  isOfficialBillIssued,
  normalizeConsumerStatus,
  normalizeReadingToOfficialBaseline,
  sanitizeWaterTariffConfig,
  saveActiveTariffConfig,
  WaterTariffConfig
} from '../utils/tariffCalculator';
import {
  formatOdometerReading,
  normalizeOdometerReading,
  resolveReadingOdometer,
} from '../utils/odometer';
import { inferNotificationType, isTransactionalPaymentOrReceiptItem, normalizeAdvisoryComparisonTitle, sanitizeAnnouncements } from '../utils/announcementSanitizer';
import { apiClient, safeBackendFetch } from '../services/apiClient';
import { initRealtimeSocket, sendRealtimeMessage } from '../services/realtimeSocket';
import {
  resolveConsumerAccountInFirestore,
  ensureRealtimeFirestoreListeners,
  subscribeToConsumerIdentityInFirestore,
  fetchConsumerReadingsFromFirestore,
  fetchTariffConfigFromFirestore,
  pushIssuedConsumerToFirestore,
  isRealIssuedAccountNumber,
  isFirestoreReadQuotaExceeded,
  syncDocToFirestore,
  COLLECTIONS
} from '../services/firebaseDb';
import { TablePagination } from './common/TablePagination';
import { SmartSearchBar } from './common/SmartSearchBar';
import { smartMatch } from '../utils/smartSearch';
import {
  formatMeterStatusLabel,
  formatMeterStatusUpdateDate,
  normalizeMeterStatus
} from '../utils/meterStatusNotification';
import {
  filterInstallationRequestsForConsumer,
  formatInstallationDateDisplay,
  isPendingConsumerStatus
} from '../utils/installationWorkflow';
import {
  getNotificationAdminAttribution,
  buildReferencedNoticeFromNotification,
  getReportCategoryForNotification,
  getReportUrgencyForNotification,
  buildContextualInquiryTitle,
  findLinkedReportForNotification,
  normalizeCompactParagraphs,
  normalizeSingleLinePreview
} from '../utils/notificationContext';
import {
  applyIfChanged,
  compareReadingsCanonical,
  compareReportsCanonical
} from '../utils/canonicalSort';
import { safeStorageGetItem, safeStorageSetStructured } from '../services/storageSafe';
import {
  getNotificationSemanticKey,
  isNotificationReadPersistently,
  markNotificationsReadPersistently,
} from '../utils/notificationDeduper';
import { requestAccountExtension } from '../services/gracePeriodScannerService';

const SEEN_CONSUMER_BANNERS_KEY = 'twd_live_v4_consumer_seen_banners_v1';

interface PersistedConsumerBannerState {
  seenAccounts: string[];
  seenBills: string[];
  dismissedSpotlights: string[];
  seenPayments: string[];
  seenLiveNotifs: string[];
}

function readConsumerBannerState(viewerKey: string): PersistedConsumerBannerState {
  const empty: PersistedConsumerBannerState = {
    seenAccounts: [],
    seenBills: [],
    dismissedSpotlights: [],
    seenPayments: [],
    seenLiveNotifs: [],
  };
  if (!viewerKey) return empty;
  try {
    const raw = safeStorageGetItem(SEEN_CONSUMER_BANNERS_KEY);
    if (!raw) return empty;
    const parsed = JSON.parse(raw);
    const entry = parsed?.[viewerKey];
    if (!entry || typeof entry !== 'object') return empty;
    return {
      seenAccounts: Array.isArray(entry.seenAccounts) ? entry.seenAccounts : [],
      seenBills: Array.isArray(entry.seenBills) ? entry.seenBills : [],
      dismissedSpotlights: Array.isArray(entry.dismissedSpotlights) ? entry.dismissedSpotlights : [],
      seenPayments: Array.isArray(entry.seenPayments) ? entry.seenPayments : [],
      seenLiveNotifs: Array.isArray(entry.seenLiveNotifs) ? entry.seenLiveNotifs : [],
    };
  } catch {
    return empty;
  }
}

function updateConsumerBannerState(
  viewerKey: string,
  updater: (prev: PersistedConsumerBannerState) => PersistedConsumerBannerState
): void {
  if (!viewerKey) return;
  try {
    const raw = safeStorageGetItem(SEEN_CONSUMER_BANNERS_KEY);
    const all = raw ? JSON.parse(raw) : {};
    const safeAll = all && typeof all === 'object' ? all : {};
    const current = readConsumerBannerState(viewerKey);
    const next = updater(current);
    const trim = (arr: string[], max = 200) => Array.from(new Set(arr.filter(Boolean))).slice(-max);
    safeAll[viewerKey] = {
      seenAccounts: trim(next.seenAccounts, 50),
      seenBills: trim(next.seenBills, 200),
      dismissedSpotlights: trim(next.dismissedSpotlights, 200),
      seenPayments: trim(next.seenPayments, 200),
      seenLiveNotifs: trim(next.seenLiveNotifs, 300),
    };
    safeStorageSetStructured(SEEN_CONSUMER_BANNERS_KEY, safeAll);
  } catch {
    // Non-fatal
  }
}

function resolveImmediateConsumer(user: UserType): Consumer {
  const allConsumers = mockDb.getConsumers();
  const userEmail = (user.email || '').trim().toLowerCase();
  const userAcc = isRealIssuedAccountNumber(user.linkedAccountNumber)
    ? user.linkedAccountNumber!.trim().toUpperCase()
    : '';

  // 1. Try to find existing consumer in local DB
  const matched = allConsumers.find(c =>
    (userAcc && c.accountNumber && c.accountNumber.trim().toUpperCase() === userAcc) ||
    (c.linkedUserId && c.linkedUserId === user.id) ||
    (userEmail && c.email && c.email.trim().toLowerCase() === userEmail)
  );

  if (matched) {
    if (userAcc && (!matched.accountNumber || matched.accountNumber.toUpperCase().startsWith('PENDING'))) {
      const updated: Consumer = {
        ...matched,
        accountNumber: userAcc,
        meterNumber: matched.meterNumber && !matched.meterNumber.toUpperCase().startsWith('PENDING')
          ? matched.meterNumber
          : `MT-${userAcc}`,
        status: 'active'
      };
      return updated;
    }
    return matched;
  }

  // 2. Try to find matching installation request
  const allInstallations = mockDb.getInstallationRequests();
  const userAppNo = (((user as any)?.applicationNumber || '') as string).toUpperCase().trim();
  const matchedInst = allInstallations.find(inst =>
    (userAppNo && inst.applicationNumber?.toUpperCase().trim() === userAppNo) ||
    (userEmail && inst.consumerEmail?.toLowerCase().trim() === userEmail) ||
    (user.id && inst.linkedUserId === user.id)
  );

  const syntheticAcc = userAcc || (matchedInst as any)?.accountNumber || 'PENDING';
  const syntheticStatus: Consumer['status'] = isRealIssuedAccountNumber(syntheticAcc) ? 'active' : 'pending_installation';
  const fallbackRecord: Consumer = {
    id: `cons-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    accountNumber: syntheticAcc,
    meterNumber: (matchedInst as any)?.meterNumber || (isRealIssuedAccountNumber(syntheticAcc) ? `MT-${syntheticAcc}` : 'PENDING'),
    name: user.name || matchedInst?.consumerName || 'Consumer',
    address: matchedInst?.address || 'Tagoloan, Misamis Oriental',
    barangay: matchedInst?.barangay || 'Poblacion',
    barangayId: matchedInst?.barangayId || 'BRG-01',
    sitioZone: matchedInst?.sitioZone || 'Zone 1',
    contactNumber: user.contactNumber || matchedInst?.contactNumber || '',
    email: user.email || matchedInst?.consumerEmail || '',
    consumerType: (matchedInst?.consumerType as any) || 'Residential',
    meterSize: '1/2"',
    outstandingBalance: 0,
    status: syntheticStatus,
    isRegistered: true,
    linkedUserId: user.id,
    applicationNumber: userAppNo || matchedInst?.applicationNumber,
    registrationDate: matchedInst?.submissionDate || new Date().toISOString()
  };

  const consumers = mockDb.getConsumers();
  consumers.unshift(fallbackRecord);
  mockDb.saveConsumers(consumers);
  return fallbackRecord;
}

interface ConsumerPortalProps {
  currentUser: UserType;
  onLogout: () => void;
}

export default function ConsumerPortal({ currentUser, onLogout }: ConsumerPortalProps) {
  const toast = useToast();
  const { showLoading, hideLoading } = useLoading();

  // Navigation Modules: Dashboard, My Bills, My Usage (includes Installation Tracker), Reports & Inquiries, Notifications, My Profile
  const [activeTab, setActiveTab] = useState<'dashboard' | 'installation' | 'bills' | 'usage' | 'reports' | 'notifications' | 'profile'>('dashboard');
  const [usageSubTab, setUsageSubTab] = useState<'consumption' | 'installation'>('consumption');
  const [isDownloadingReceiptPdf, setIsDownloadingReceiptPdf] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [isBaymaxChatOpen, setIsBaymaxChatOpen] = useState(false);

  // Loading States
  const [isInitialLoading, setIsInitialLoading] = useState(true);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isTabLoading, setIsTabLoading] = useState(false);

  const mainScrollRef = useRef<HTMLDivElement | null>(null);

  const scrollMainToTop = (smooth = false) => {
    mainScrollRef.current?.scrollTo({ top: 0, behavior: smooth ? 'smooth' : 'auto' });
  };

  // Instant, zero-latency tab switching paired with smooth compositor ModuleStage animations
  const handleConsumerTabChange = (tab: typeof activeTab) => {
    if (tab === 'installation') {
      setActiveTab('usage');
      setUsageSubTab('installation');
      if (mobileSidebarOpen) setMobileSidebarOpen(false);
      scrollMainToTop(true);
      return;
    }
    setActiveTab(tab);
    if (mobileSidebarOpen) setMobileSidebarOpen(false);
    scrollMainToTop(true);
  };

  const handleUsageSubTabChange = (sub: 'consumption' | 'installation') => {
    setUsageSubTab(sub);
    if (activeTab === 'installation') setActiveTab('usage');
    scrollMainToTop(true);
  };

  // Close mobile sidebar drawer cleanly on Escape key
  useEffect(() => {
    if (!mobileSidebarOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileSidebarOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileSidebarOpen]);

  const getConsumerTabLoadingMessage = (tab: typeof activeTab) => {
    switch (tab) {
      case 'dashboard': return { title: 'Compiling Water Service Dashboard...', subtitle: 'Fetching current cubic meter index, billing summary, and active notices' };
      case 'installation': return { title: 'Loading Water Meter Installation Tracker...', subtitle: 'Retrieving installation schedule, field progress, and account validation status' };
      case 'bills': return { title: 'Loading My Water Bills Ledger...', subtitle: 'Calculating itemized tariff breakdown, due dates, and official payment receipts' };
      case 'usage': 
        return usageSubTab === 'installation'
          ? { title: 'Loading Water Meter Installation Tracker...', subtitle: 'Retrieving installation schedule, field progress, and account validation status' }
          : { title: 'Querying Historical Consumption Telemetry...', subtitle: 'Aggregating monthly cubic meter trends and conservation metrics' };
      case 'reports': return { title: 'Querying Consumer Service Reports...', subtitle: 'Retrieving water leak reports, pressure issues, and administrative reply threads' };
      case 'notifications': return { title: 'Retrieving Account Alerts & Bulletins...', subtitle: 'Loading water advisory notices, billing alerts, and payment confirmations' };
      case 'profile': return { title: 'Loading Consumer Profile Information...', subtitle: 'Fetching registered address, account credentials, and meter tag identifiers' };
      default: return { title: 'Fetching Consumer Records...', subtitle: 'Synchronizing with Tagoloan Water District database' };
    }
  };

  // Core Data States
  const [consumerRecord, setConsumerRecord] = useState<Consumer>(() => resolveImmediateConsumer(currentUser));
  const [readings, setReadings] = useState<MeterReading[]>([]);
  const [allHistoryReadings, setAllHistoryReadings] = useState<MeterReading[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [notifications, setNotifications] = useState<ConsumerNotification[]>([]);
  const [reports, setReports] = useState<ConsumerReport[]>([]);
  const [installationRequests, setInstallationRequests] = useState<WaterMeterInstallationRequest[]>([]);
  const [selectedReportId, setSelectedReportId] = useState<string | null>(null);
  const [lastSyncTime, setLastSyncTime] = useState<string>(new Date().toLocaleTimeString());

  // Notification spotlight, bell dropdown, and notification detail modal states
  const [spotlightReading, setSpotlightReading] = useState<MeterReading | null>(null);
  const [highlightedReadingId, setHighlightedReadingId] = useState<string | null>(null);
  const [showNotifDropdown, setShowNotifDropdown] = useState(false);
  const [selectedBellNotification, setSelectedBellNotification] = useState<ConsumerNotification | null>(null);

  // Immediate Real-Time Payment Confirmation Toast/Banner
  const [paymentConfirmationToast, setPaymentConfirmationToast] = useState<{
    period: string;
    amount: number;
    remaining?: number;
    isPartial?: boolean;
    reference: string;
    date: string;
  } | null>(null);

  // Immediate Real-Time Account & Meter ID Issuance Confirmation Banner
  const [idConfirmedBanner, setIdConfirmedBanner] = useState<{
    accountNumber: string;
    meterNumber: string;
    confirmedAt: string;
    isUpdate?: boolean;
  } | null>(null);

  // Profile Edit States
  const [editName, setEditName] = useState('');
  const [editContact, setEditContact] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editAddress, setEditAddress] = useState('');
  const [editSitioZone, setEditSitioZone] = useState('');
  const [editBarangay, setEditBarangay] = useState('');
  const [editHouseholdInfo, setEditHouseholdInfo] = useState('');
  const [editBusinessName, setEditBusinessName] = useState('');
  const [editBusinessType, setEditBusinessType] = useState('');
  const [passwordOld, setPasswordOld] = useState('');
  const [passwordNew, setPasswordNew] = useState('');
  const [passwordConfirm, setPasswordConfirm] = useState('');
  const [showPasswordOld, setShowPasswordOld] = useState(false);
  const [showPasswordNew, setShowPasswordNew] = useState(false);
  const [showPasswordConfirm, setShowPasswordConfirm] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ type: 'success' | 'err'; msg: string } | null>(null);
  const [profileSavedNotice, setProfileSavedNotice] = useState<string | null>(null);
  const [phoneValidationError, setPhoneValidationError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [isUpdatingPassword, setIsUpdatingPassword] = useState(false);
  const [isDownloadingUsagePdf, setIsDownloadingUsagePdf] = useState(false);
  const isProfileFormDirtyRef = useRef(false);
  const lastProfileFormSeedRef = useRef('');

  // My Bills, My Usage & Notifications Smart Search + Filter State
  const [consumerBillingSection, setConsumerBillingSection] = useState<'billed' | 'history'>('billed');
  const [billFilter, setBillFilter] = useState<'all' | 'unpaid' | 'paid' | 'partial'>('all');
  const [consumerBillSearch, setConsumerBillSearch] = useState('');
  const [consumerUsageSearch, setConsumerUsageSearch] = useState('');
  const [consumerNotifSearch, setConsumerNotifSearch] = useState('');
  const [consumerBillsPage, setConsumerBillsPage] = useState(1);
  const [showCarryForwardNotices, setShowCarryForwardNotices] = useState(false);
  const [consumerUsagePage, setConsumerUsagePage] = useState(1);
  const [selectedUsageReadingModal, setSelectedUsageReadingModal] = useState<MeterReading | null>(null);

  useEffect(() => {
    setConsumerBillsPage(1);
  }, [consumerBillingSection, billFilter, consumerBillSearch]);

  useEffect(() => {
    if (!selectedUsageReadingModal) return;
    const handleEsc = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setSelectedUsageReadingModal(null);
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [selectedUsageReadingModal]);

  useEffect(() => {
    setConsumerUsagePage(1);
  }, [consumerUsageSearch]);

  // Notifications Filter State
  const [notifFilter, setNotifFilter] = useState<'all' | 'installation' | 'meter_status' | 'billing' | 'payment' | 'account_issue' | 'announcement'>('all');

  // Official Office Receipt Upload & Validation Modal States
  const [isUploadReceiptOpen, setIsUploadReceiptOpen] = useState(false);
  const [uploadReceiptReading, setUploadReceiptReading] = useState<MeterReading | null>(null);
  const [viewingReceiptReading, setViewingReceiptReading] = useState<MeterReading | null>(null);

  // Digital Receipt Modal
  const [receiptDetailModal, setReceiptDetailModal] = useState<MeterReading | null>(null);

  // Bill Details Modal States
  const [billDetailsReading, setBillDetailsReading] = useState<MeterReading | null>(null);
  const [isBillDetailsOpen, setIsBillDetailsOpen] = useState(false);

  // Monthly Usage & Household Benchmark Report Modal State
  const [isUsageReportModalOpen, setIsUsageReportModalOpen] = useState(false);

  // Dynamic Tariff Schedule State & Modal
  const [activeTariff, setActiveTariff] = useState<WaterTariffConfig>(() => getActiveTariffConfig());
  const [showTariffScheduleModal, setShowTariffScheduleModal] = useState(false);

  // Overall Bill Computation & Disconnection Notice Breakdown Modal
  const [isOverallComputationOpen, setIsOverallComputationOpen] = useState(false);
  const [overallComputationTab, setOverallComputationTab] = useState<ComputationModalTab>('computation');
  const openOverallComputationModal = (tab: ComputationModalTab = 'computation') => {
    setOverallComputationTab(tab);
    setIsOverallComputationOpen(true);
  };

  // Disconnection Notice Days Extension Request State
  const [isExtensionModalOpen, setIsExtensionModalOpen] = useState(false);
  const [extensionDaysSelected, setExtensionDaysSelected] = useState<number>(7);
  const [extensionReasonInput, setExtensionReasonInput] = useState('');
  const [isSubmittingExtension, setIsSubmittingExtension] = useState(false);

  // Track previous readings to detect admin payment modifications
  const prevReadingsRef = useRef<MeterReading[]>([]);
  const consumerRecordRef = useRef<Consumer>(resolveImmediateConsumer(currentUser));
  const readingsRef = useRef<MeterReading[]>([]);
  const notifsRef = useRef<any[]>([]);
  const installationsRef = useRef<WaterMeterInstallationRequest[]>([]);
  const announcementsRef = useRef<any[]>([]);
  const lastMetaSyncRef = useRef<number>(0);
  const lastBillingsSyncRef = useRef<number>(0);
  const lastFirestoreReadingsSyncRef = useRef<number>(0);
  const lastFirestoreTariffSyncRef = useRef<number>(0);
  const lastReportsSyncRef = useRef<number>(0);
  const lastAccountResolveRef = useRef<number>(0);
  const syncTimeoutRef = useRef<any>(null);
  const debounceDbUpdateRef = useRef<any>(null);
  const alertedOverdueRef = useRef<Set<string>>(new Set());
  const announcedIssuedBillIdsRef = useRef<Set<string>>(new Set());
  const dismissedSpotlightIdsRef = useRef<Set<string>>(new Set());
  const seenPaymentKeysRef = useRef<Set<string>>(new Set());
  const seenLiveNotifKeysRef = useRef<Set<string>>(new Set());
  const hasHydratedReadingsOnceRef = useRef<boolean>(false);
  const hasCompletedFirstRemoteBillSyncRef = useRef<boolean>(false);
  const hasCompletedFirestoreReadingsSyncRef = useRef<boolean>(false);
  const wasAccountPendingRef = useRef<boolean | null>(null);
  const lastAnnouncedAccountRef = useRef<string>('');
  const confirmedIssuedAccRef = useRef<string>('');
  const reconciledIssuedAccRef = useRef<string>('');
  const notifDropdownRef = useRef<HTMLDivElement | null>(null);

  const getViewerBannerStorageKey = (): string => {
    return String(
      currentUser?.id || currentUser?.email || currentUser?.linkedAccountNumber || 'consumer'
    )
      .trim()
      .toLowerCase();
  };

  const buildPaymentBannerKey = (readingId?: string, amount?: number, orNum?: string): string => {
    const cleanId = String(readingId || '').trim();
    const cleanAmt = Number(amount || 0).toFixed(2);
    const cleanOr = String(orNum || '').trim().toUpperCase();
    return `${cleanId}::${cleanAmt}::${cleanOr}`;
  };

  const isBillNotificationAlreadyRead = (bill?: MeterReading | null, notifList?: ConsumerNotification[]): boolean => {
    if (!bill) return false;
    const list = notifList || notifsRef.current || [];
    const targetBp = String(bill.billingPeriod || '').trim().toLowerCase();
    return list.some((n) => {
      if (!n || (!n.read && !isNotificationReadPersistently(n))) return false;
      const t = inferNotificationType(n);
      if (t !== 'billing' && t !== 'balance' && t !== 'disconnection') return false;
      if (n.readingId && n.readingId === bill.id) return true;
      if (targetBp && String(n.billingPeriod || '').trim().toLowerCase() === targetBp) return true;
      return false;
    });
  };

  const isPaymentNotificationAlreadyRead = (bill?: MeterReading | null, orNum?: string, notifList?: ConsumerNotification[]): boolean => {
    const list = notifList || notifsRef.current || [];
    const cleanOr = String(orNum || bill?.orNumber || bill?.paymentReference || '').trim().toLowerCase();
    const targetBp = String(bill?.billingPeriod || '').trim().toLowerCase();
    return list.some((n) => {
      if (!n || (!n.read && !isNotificationReadPersistently(n))) return false;
      const t = inferNotificationType(n);
      if (t !== 'payment' && t !== 'receipt_upload') return false;
      if (bill?.id && n.readingId === bill.id) return true;
      if (cleanOr && String(n.orNumber || '').trim().toLowerCase() === cleanOr) return true;
      if (targetBp && String(n.billingPeriod || '').trim().toLowerCase() === targetBp) return true;
      return false;
    });
  };

  // Close Notification Bell dropdown on outside click or Escape key
  useEffect(() => {
    if (!showNotifDropdown) return;
    const handleOutsideClick = (event: MouseEvent | TouchEvent) => {
      if (notifDropdownRef.current && !notifDropdownRef.current.contains(event.target as Node)) {
        setShowNotifDropdown(false);
      }
    };
    const handleEsc = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setShowNotifDropdown(false);
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('touchstart', handleOutsideClick);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('touchstart', handleOutsideClick);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [showNotifDropdown]);

  const [bellReplyText, setBellReplyText] = useState('');
  const [isSubmittingBellReply, setIsSubmittingBellReply] = useState(false);

  // Reset inline reply draft when switching notifications in the Bell Detail Modal
  useEffect(() => {
    setBellReplyText('');
  }, [selectedBellNotification?.id]);

  // Close Notification Detail Modal on Escape key
  useEffect(() => {
    if (!selectedBellNotification) return;
    const handleModalEsc = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setSelectedBellNotification(null);
      }
    };
    document.addEventListener('keydown', handleModalEsc);
    return () => {
      document.removeEventListener('keydown', handleModalEsc);
    };
  }, [selectedBellNotification]);

  // Helper: Check whether a consumer record has officially issued IDs
  const isConsumerRecordIssued = (rec?: Consumer | null): boolean => {
    if (!rec) return false;
    if (!isRealIssuedAccountNumber(rec.accountNumber)) {
      return false;
    }
    const mtr = (rec.meterNumber || '').trim().toUpperCase();
    if (mtr && mtr.startsWith('PENDING')) {
      return false;
    }
    return true;
  };

  // Helper: Detect whether a notification is a Consumer Report / Concern Reply notification
  const isReportNotification = (n?: ConsumerNotification | null): boolean => {
    if (!n) return false;
    if (n.type && n.type !== 'report') return false;
    if (n.type === 'report' || Boolean(n.reportId || n.ticketNumber)) return true;
    const combined = `${n.title || ''} ${n.message || ''}`;
    return /concern\s*#?twd-cr-|ticket\s*#?twd-cr-|official reply on concern/i.test(combined);
  };

  // Direct Contextual Reply inside Notification Bell Detail Modal
  const handleSendBellNotificationReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedBellNotification || !bellReplyText.trim() || !consumerRecord) return;

    const n = selectedBellNotification;
    const cleanMsg = bellReplyText.trim();
    const existingLinkedReport = findLinkedReportForNotification(n, reports);

    setIsSubmittingBellReply(true);
    try {
      if (existingLinkedReport) {
        const replyId = `REP-MSG-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        const replyTimestamp = new Date().toISOString();
        const senderId = consumerRecord.accountNumber || currentUser.id || 'consumer';
        const senderName = consumerRecord.name || currentUser.name || 'Consumer';

        const updated = mockDb.replyToReport(existingLinkedReport.id, {
          id: replyId,
          timestamp: replyTimestamp,
          senderId,
          senderName,
          senderRole: 'consumer',
          message: cleanMsg,
        });

        setBellReplyText('');
        const refreshed = getConsumerReportsFromLocal(consumerRecord);
        setReports(refreshed);

        if (updated) {
          sendRealtimeMessage('CONSUMER_REPLIED_TO_REPORT', {
            report: updated,
            reply: {
              id: replyId,
              reportId: updated.id,
              senderId,
              senderName,
              senderRole: 'consumer',
              message: cleanMsg,
              timestamp: replyTimestamp,
            },
            ticketNumber: updated.ticketNumber,
            message: `Consumer ${senderName} replied regarding "${updated.referencedNotice?.subject || updated.title}" [Ticket #${updated.ticketNumber}].`,
          });

          toast.success(
            'Reply Sent to Administration',
            `Your reply was added to Ticket #${updated.ticketNumber} with the referenced Official Notice attached.`
          );

          apiClient
            .replyToReport(existingLinkedReport.id, {
              id: replyId,
              replyId,
              timestamp: replyTimestamp,
              senderId,
              senderName,
              senderRole: 'consumer',
              message: cleanMsg,
              report: existingLinkedReport,
            })
            .then((res) => {
              if (res?.report) {
                mockDb.mergeExternalReports([res.report]);
                setReports(getConsumerReportsFromLocal(consumerRecord));
              }
            })
            .catch(() => {});
        }
      } else {
        const referencedNotice = buildReferencedNoticeFromNotification(n, consumerRecord);
        const contextualTitle = buildContextualInquiryTitle(n, consumerRecord);
        const category = getReportCategoryForNotification(n);
        const urgency = getReportUrgencyForNotification(n);

        const created = mockDb.createReport({
          accountNumber: consumerRecord.accountNumber || currentUser.linkedAccountNumber || 'PENDING',
          consumerName: consumerRecord.name || currentUser.name || 'Valued Consumer',
          consumerEmail: (consumerRecord.email || currentUser.email || '').trim().toLowerCase(),
          consumerPhone: consumerRecord.contactNumber || '',
          barangay: consumerRecord.barangay || 'Poblacion',
          address: consumerRecord.address || '',
          meterNumber: n.meterNumber || consumerRecord.meterNumber || '',
          category,
          urgency,
          title: contextualTitle,
          description: cleanMsg,
          sourceNotificationId: n.id,
          referencedNotice,
        });

        setBellReplyText('');
        setReports(getConsumerReportsFromLocal(consumerRecord));

        sendRealtimeMessage('CONSUMER_REPORT_CREATED', {
          report: created,
          ticketNumber: created.ticketNumber,
          consumerName: created.consumerName,
          accountNumber: created.accountNumber,
          category: created.category,
          title: created.title,
          urgency: created.urgency,
          message: `Consumer ${created.consumerName} (#${created.accountNumber}) replied directly to Official Notice "${referencedNotice.subject}" [${created.ticketNumber}].`,
        });

        toast.success(
          'Contextual Reply Sent to Administration',
          `Ticket #${created.ticketNumber} created with Official Notice "${referencedNotice.subject}" automatically attached so Admin knows your exact concern.`
        );

        apiClient
          .createReport(created)
          .then((res) => {
            if (res?.report) {
              mockDb.mergeExternalReports([res.report]);
              setReports(getConsumerReportsFromLocal(consumerRecord));
            }
          })
          .catch(() => {});
      }
    } finally {
      setIsSubmittingBellReply(false);
    }
  };

  // Helper: Resolve exact report ID or ticket number from a notification
  const resolveNotificationReportTarget = (n?: ConsumerNotification | null): string | null => {
    if (!n) return null;
    if (n.reportId) return n.reportId;
    if (n.ticketNumber) return n.ticketNumber;
    const combined = `${n.title || ''} ${n.message || ''}`;
    const match = combined.match(/TWD-CR-\d{4}-\d+/i);
    if (match?.[0]) {
      const cleanTicket = match[0].toUpperCase();
      const found = mockDb.getReports().find(r => r.ticketNumber.toUpperCase() === cleanTicket);
      return found ? found.id : cleanTicket;
    }
    return null;
  };

  // Helper: Read local reports strictly belonging to this consumer (by accountNumber or email)
  const getConsumerReportsFromLocal = (rec?: Consumer | null): ConsumerReport[] => {
    const activeRec = rec ?? consumerRecordRef.current;
    const acc = (activeRec?.accountNumber || currentUser.linkedAccountNumber || '').trim();
    const byAcc =
      acc && !acc.toUpperCase().startsWith('PENDING')
        ? mockDb.getReports(acc)
        : [];
    const myEmail = (activeRec?.email || currentUser.email || '').trim().toLowerCase();
    const byEmail = myEmail
      ? mockDb.getReports().filter(rep => (rep.consumerEmail || '').trim().toLowerCase() === myEmail)
      : [];
    const seenIds = new Set<string>();
    return [...byAcc, ...byEmail]
      .filter(rep => {
        if (!rep?.id || seenIds.has(rep.id)) return false;
        seenIds.add(rep.id);
        return true;
      })
      .sort(
        (a, b) =>
          new Date(b.updatedAt || b.createdAt).getTime() - new Date(a.updatedAt || a.createdAt).getTime() ||
          compareReportsCanonical(a, b)
      );
  };

  // Helper: Read local notifications strictly belonging to this consumer
  const getConsumerNotificationsFromLocal = (rec?: Consumer | null): ConsumerNotification[] => {
    const activeRec = rec ?? consumerRecordRef.current;
    if (activeRec) {
      return mockDb.getNotifications(activeRec.accountNumber, {
        userId: activeRec.linkedUserId || currentUser.id,
        email: activeRec.email || currentUser.email,
        consumerId: activeRec.id
      });
    }
    return mockDb.getNotifications(currentUser.linkedAccountNumber, {
      userId: currentUser.id,
      email: currentUser.email
    });
  };

  // Fast bi-directional reconciliation of reports & notifications (works in <2s on Vercel even when Firestore quota is full)
  const syncConsumerReportsAndNotifications = (silent = true) => {
    const activeRec = consumerRecordRef.current;
    const localReports = getConsumerReportsFromLocal(activeRec);
    applyIfChanged(setReports, localReports);

    const localNotifs = getConsumerNotificationsFromLocal(activeRec);
    if (JSON.stringify(notifsRef.current) !== JSON.stringify(localNotifs)) {
      notifsRef.current = localNotifs;
      setNotifications(localNotifs);
    }

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return;
    }

    const nowMs = Date.now();
    const shouldPollReportsAndNotifs = !silent || nowMs - lastReportsSyncRef.current >= 10000;

    const acc = (activeRec?.accountNumber || currentUser.linkedAccountNumber || '').trim();
    const validAcc = acc && !acc.toUpperCase().startsWith('PENDING') ? acc : undefined;
    const myEmail = (activeRec?.email || currentUser.email || '').trim().toLowerCase() || undefined;

    if (shouldPollReportsAndNotifs && (validAcc || myEmail)) {
      lastReportsSyncRef.current = nowMs;
      if (localReports.length > 0) {
        apiClient
          .reconcileReports(
            {
              reports: localReports.slice(0, 20),
              accountNumber: validAcc,
              email: myEmail
            },
            { skipLogging: true }
          )
          .then(res => {
            if (res?.success && Array.isArray(res.reports)) {
              if (res.reports.length > 0) {
                mockDb.mergeExternalReports(res.reports);
              }
              applyIfChanged(setReports, getConsumerReportsFromLocal());
            }
          })
          .catch((err: any) => {
            if (err?.status === 429 || err?.isRateLimited) return;
            apiClient
              .getReports({ accountNumber: validAcc, email: myEmail }, { skipLogging: true })
              .then(res => {
                if (res?.success && Array.isArray(res.reports) && res.reports.length > 0) {
                  mockDb.mergeExternalReports(res.reports);
                  applyIfChanged(setReports, getConsumerReportsFromLocal());
                }
              })
              .catch(() => {});
          });
      } else {
        apiClient
          .getReports({ accountNumber: validAcc, email: myEmail }, { skipLogging: true })
          .then(res => {
            if (res?.success && Array.isArray(res.reports) && res.reports.length > 0) {
              mockDb.mergeExternalReports(res.reports);
              applyIfChanged(setReports, getConsumerReportsFromLocal());
            }
          })
          .catch(() => {});
      }
    }

    if (validAcc && (!silent || nowMs - lastBillingsSyncRef.current >= 12000)) {
      lastBillingsSyncRef.current = nowMs;
      const validAccUpper = validAcc.replace(/^#/, '').trim().toUpperCase();
      const recMeterUpper = (activeRec?.meterNumber || '').trim().toUpperCase();

      const mergeRemoteBillsSnapshot = (incomingBills: MeterReading[]) => {
        if (!Array.isArray(incomingBills) || incomingBills.length === 0) return;
        if (!hasCompletedFirstRemoteBillSyncRef.current) {
          const viewerKey = getViewerBannerStorageKey();
          const seededBillIds: string[] = [];
          const seededPayKeys: string[] = [];
          incomingBills.forEach((br: MeterReading) => {
            if (!br?.id) return;
            if (isOfficialBillIssued(br)) {
              announcedIssuedBillIdsRef.current.add(br.id);
              seededBillIds.push(br.id);
            }
            const st = getCanonicalBillSettlement(br, activeRec?.consumerType);
            if (st.isPaid || st.isPartial) {
              const pk = buildPaymentBannerKey(br.id, st.paidAmount || st.grossTotal, br.orNumber || br.paymentReference);
              seenPaymentKeysRef.current.add(pk);
              seededPayKeys.push(pk);
            }
          });
          if (seededBillIds.length > 0 || seededPayKeys.length > 0) {
            updateConsumerBannerState(viewerKey, (prev) => ({
              ...prev,
              seenBills: [...prev.seenBills, ...seededBillIds],
              seenPayments: [...prev.seenPayments, ...seededPayKeys],
            }));
          }
        }
        const mergedReadings = mockDb.mergeExternalReadings(incomingBills);
        const customerVerified = mergedReadings
          .filter(r => {
            const rAccUpper = (r.accountNumber || '').replace(/^#/, '').trim().toUpperCase();
            const rMeterUpper = (r.meterNumber || '').trim().toUpperCase();
            const stLower = String(r.status || '').trim().toLowerCase();
            return (
              ((validAccUpper && rAccUpper === validAccUpper) ||
                (recMeterUpper && !recMeterUpper.startsWith('PENDING') && rMeterUpper === recMeterUpper)) &&
              (stLower === 'verified' || stLower === 'approved')
            );
          })
          .sort(compareReadingsCanonical);
        if (JSON.stringify(readingsRef.current) !== JSON.stringify(customerVerified)) {
          loadConsumerInfo(true);
        }
      };

      let gotApiBillings = false;
      apiClient
        .getBillings({ accountNumber: validAccUpper }, { skipLogging: true })
        .then(bRes => {
          hasCompletedFirstRemoteBillSyncRef.current = true;
          if (bRes?.success && Array.isArray(bRes.readings) && bRes.readings.length > 0) {
            gotApiBillings = true;
            mergeRemoteBillsSnapshot(bRes.readings);
          }
        })
        .catch(() => {
          hasCompletedFirstRemoteBillSyncRef.current = true;
        })
        .finally(() => {
          if (
            !gotApiBillings &&
            !isFirestoreReadQuotaExceeded() &&
            (!silent || nowMs - lastFirestoreReadingsSyncRef.current >= 300_000)
          ) {
            lastFirestoreReadingsSyncRef.current = nowMs;
            fetchConsumerReadingsFromFirestore({
              accountNumber: validAccUpper,
              meterNumber: recMeterUpper,
            })
              .then(fsReadings => {
                hasCompletedFirestoreReadingsSyncRef.current = true;
                if (Array.isArray(fsReadings) && fsReadings.length > 0) {
                  mergeRemoteBillsSnapshot(fsReadings);
                }
              })
              .catch(() => {
                hasCompletedFirestoreReadingsSyncRef.current = true;
              });
          } else {
            hasCompletedFirestoreReadingsSyncRef.current = true;
          }
        });
    }

    const localInstallations = filterInstallationRequestsForConsumer(
      activeRec,
      mockDb.getInstallationRequests(),
      currentUser.email,
      currentUser.id
    );
    if (JSON.stringify(installationsRef.current) !== JSON.stringify(localInstallations)) {
      installationsRef.current = localInstallations;
      setInstallationRequests(localInstallations);
    }

    if (shouldPollReportsAndNotifs) {
      const notifParams = new URLSearchParams();
      if (validAcc) notifParams.set('accountNumber', validAcc);
      if (activeRec?.linkedUserId || currentUser.id) notifParams.set('userId', activeRec?.linkedUserId || currentUser.id);
      if (myEmail) notifParams.set('email', myEmail);
      if (activeRec?.id) notifParams.set('consumerId', activeRec.id);
      if ([...notifParams.keys()].length > 0) {
        safeBackendFetch(`/api/notifications?${notifParams.toString()}`)
          .then(res => (res ? res.json() : null))
          .then(nData => {
            if (nData?.success && Array.isArray(nData.notifications) && nData.notifications.length > 0) {
              nData.notifications.forEach((n: ConsumerNotification) => {
                if (n) {
                  seenLiveNotifKeysRef.current.add(getNotificationSemanticKey(n));
                }
              });
              if (mockDb.mergeExternalNotifications(nData.notifications)) {
                const refreshed = getConsumerNotificationsFromLocal();
                notifsRef.current = refreshed;
                setNotifications(refreshed);
              }
            }
          })
          .catch(() => {});
      }

      apiClient
        .getInstallations(
          {
            email: myEmail,
            userId: activeRec?.linkedUserId || currentUser.id,
            applicationNumber: activeRec?.applicationNumber,
          },
          { skipLogging: true }
        )
        .then((instData) => {
          if (instData?.success && Array.isArray(instData.installations) && instData.installations.length > 0) {
            mockDb.mergeExternalInstallations(instData.installations);
            const refreshedInst = filterInstallationRequestsForConsumer(
              consumerRecordRef.current,
              mockDb.getInstallationRequests(),
              currentUser.email,
              currentUser.id
            );
            if (JSON.stringify(installationsRef.current) !== JSON.stringify(refreshedInst)) {
              installationsRef.current = refreshedInst;
              setInstallationRequests(refreshedInst);
            }
          }
        })
        .catch(() => {});
    }
  };

  // Helper: Match whether an incoming consumer or notification payload belongs to the logged-in consumer
  const doesPayloadBelongToCurrentUser = (payload: any): boolean => {
    if (!payload) return false;
    const targetConsumer = payload.consumer || payload.request || payload.report || payload;
    const myEmail = (currentUser.email || consumerRecordRef.current?.email || '').trim().toLowerCase();
    const myUid = (currentUser.id || consumerRecordRef.current?.linkedUserId || '').trim();
    const myAcc = (currentUser.linkedAccountNumber || consumerRecordRef.current?.accountNumber || '').trim().toUpperCase();
    const myAppNo = (consumerRecordRef.current?.applicationNumber || installationsRef.current[0]?.applicationNumber || '').trim().toUpperCase();
    const myName = (currentUser.name || consumerRecordRef.current?.name || '').trim().toLowerCase();

    const pEmail = (targetConsumer.email || targetConsumer.consumerEmail || payload.email || payload.consumerEmail || '').trim().toLowerCase();
    const pUid = (targetConsumer.linkedUserId || payload.linkedUserId || payload.userId || '').trim();
    const pAcc = (targetConsumer.accountNumber || targetConsumer.assignedAccountNumber || payload.accountNumber || '').trim().toUpperCase();
    const pPrevAcc = (payload.previousAccountNumber || '').trim().toUpperCase();
    const pAppNo = (targetConsumer.applicationNumber || payload.applicationNumber || '').trim().toUpperCase();
    const pName = (targetConsumer.name || targetConsumer.consumerName || '').trim().toLowerCase();

    if (pAcc === 'ALL' || pAcc === 'BROADCAST' || pAcc === 'DISTRICT') return true;
    if (myUid && pUid && myUid === pUid) return true;
    if (myEmail && pEmail && myEmail === pEmail) return true;
    if (myAppNo && pAppNo && myAppNo === pAppNo) return true;
    if (myAcc && !myAcc.startsWith('PENDING') && ((pAcc && myAcc === pAcc) || (pPrevAcc && myAcc === pPrevAcc))) return true;
    if (myName && pName && myName === pName && !pEmail && !pUid) return true;
    return false;
  };

  // Helper: Persist confirmed consumer + user session + notification and surface instant confirmation UI
  const applyAutomaticIdConfirmation = (
    issuedConsumer: Consumer,
    incomingNotif?: ConsumerNotification,
    isUpdate = false,
    triggerBanner = true
  ) => {
    if (!issuedConsumer || !isConsumerRecordIssued(issuedConsumer)) return;

    const accNum = issuedConsumer.accountNumber.trim().toUpperCase();
    const meterNum = (issuedConsumer.meterNumber || `MT-${accNum}`).trim().toUpperCase();

    const localConsumers = mockDb.getConsumers();
    const existingIdx = localConsumers.findIndex(lc =>
      (lc.accountNumber && lc.accountNumber.toUpperCase() === accNum) ||
      (issuedConsumer.email && lc.email && lc.email.toLowerCase() === issuedConsumer.email.toLowerCase()) ||
      (issuedConsumer.linkedUserId && lc.linkedUserId && lc.linkedUserId === issuedConsumer.linkedUserId)
    );
    const existingConsumer = existingIdx >= 0 ? localConsumers[existingIdx] : consumerRecordRef.current;
    const localStatusTs = existingConsumer?.statusUpdatedAt ? Date.parse(existingConsumer.statusUpdatedAt) || 0 : 0;
    const remoteStatusTs = issuedConsumer.statusUpdatedAt ? Date.parse(issuedConsumer.statusUpdatedAt) || 0 : 0;
    const remoteNormStatus: Consumer['status'] =
      issuedConsumer.status && !isPendingConsumerStatus(issuedConsumer.status)
        ? ((issuedConsumer.status as string) === 'disconnection_notice' ? 'Disconnection Notice' : issuedConsumer.status)
        : 'active';
    const localNormStatus: Consumer['status'] =
      existingConsumer?.status && !isPendingConsumerStatus(existingConsumer.status)
        ? ((existingConsumer.status as string) === 'disconnection_notice' ? 'Disconnection Notice' : existingConsumer.status)
        : 'active';
    const isRemoteActiveWithZeroBal =
      remoteNormStatus === 'active' &&
      Number(issuedConsumer.outstandingBalance ?? existingConsumer?.outstandingBalance ?? 0) <= 0.5;
    let resolvedStatus: Consumer['status'] =
      localStatusTs > remoteStatusTs && !isRemoteActiveWithZeroBal
        ? localNormStatus
        : remoteNormStatus;

    // Protect Disconnection Notice against stale 'active' overwrites when canonical bills still exceed 2-month grace period
    const mergedForCheck = { ...(existingConsumer || {}), ...issuedConsumer, accountNumber: accNum };
    const localAccVerifiedReads = mockDb.getReadings().filter(
      (r) =>
        r &&
        r.status === 'verified' &&
        String(r.accountNumber || '').replace(/^#/, '').trim().toUpperCase() === accNum
    );
    const localDelinqCheck =
      localAccVerifiedReads.length > 0
        ? evaluateCanonicalAccountDelinquency(localAccVerifiedReads, mergedForCheck, mergedForCheck.consumerType || 'Residential')
        : null;
    const extApprovedUntil = mergedForCheck.extensionGrantedUntil;
    const extActiveCheck = Boolean(
      mergedForCheck.extensionStatus === 'approved' &&
        extApprovedUntil &&
        new Date(extApprovedUntil).getTime() >= new Date().setHours(0, 0, 0, 0)
    );
    if (
      resolvedStatus !== 'disconnected' &&
      localDelinqCheck &&
      localDelinqCheck.outstandingBalance > 0.5 &&
      localDelinqCheck.isGracePeriodNoticeEligible &&
      !extActiveCheck
    ) {
      resolvedStatus = 'Disconnection Notice';
    } else if (
      resolvedStatus === 'active' &&
      (localNormStatus === 'Disconnection Notice' || remoteNormStatus === 'Disconnection Notice') &&
      (Boolean(mergedForCheck.manualDisconnectionNotice) ||
        (Math.max(Number(existingConsumer?.outstandingBalance ?? 0), Number(issuedConsumer.outstandingBalance ?? 0)) > 0.5 &&
          !extActiveCheck &&
          (!localDelinqCheck || localDelinqCheck.isGracePeriodNoticeEligible)))
    ) {
      resolvedStatus = 'Disconnection Notice';
    }

    const localProfTs = existingConsumer?.profileUpdatedAt ? Date.parse(existingConsumer.profileUpdatedAt) || 0 : 0;
    const remoteProfTs = issuedConsumer.profileUpdatedAt ? Date.parse(issuedConsumer.profileUpdatedAt) || 0 : 0;
    const keepLocalProfile = localProfTs > remoteProfTs && Boolean(existingConsumer);
    const profileSource = keepLocalProfile ? existingConsumer! : issuedConsumer;
    const profileFallback = keepLocalProfile ? issuedConsumer : existingConsumer;
    const maxProfTs = Math.max(localProfTs, remoteProfTs);

    const normalizedConsumer: Consumer = {
      ...consumerRecordRef.current,
      ...issuedConsumer,
      accountNumber: accNum,
      meterNumber: meterNum,
      name: profileSource.name || profileFallback?.name || '',
      address: profileSource.address || profileFallback?.address || '',
      barangay: profileSource.barangay || profileFallback?.barangay,
      barangayId: profileSource.barangayId || profileFallback?.barangayId,
      sitioZone: profileSource.sitioZone ?? profileFallback?.sitioZone,
      contactNumber: profileSource.contactNumber ?? profileFallback?.contactNumber ?? '',
      email: profileSource.email || profileFallback?.email || '',
      householdInfo: profileSource.householdInfo ?? profileFallback?.householdInfo,
      businessName: profileSource.businessName ?? profileFallback?.businessName,
      businessType: profileSource.businessType ?? profileFallback?.businessType,
      ...(maxProfTs > 0 ? { profileUpdatedAt: new Date(maxProfTs).toISOString() } : {}),
      status: resolvedStatus,
      isDisconnected: resolvedStatus === 'disconnected',
      ...(resolvedStatus === 'active'
        ? {
            disconnectedAt: undefined,
            disconnectionReason: undefined,
            disconnectionNoticeDate: undefined,
            disconnectionCutoffDate: undefined,
            manualDisconnectionNotice: undefined,
            blockReason: undefined,
            gracePeriodOverdueDays: 0,
            unpaidCyclesCount: 0,
          }
        : {}),
      isRegistered: true
    };

    // 1. Update local consumers store & remove any stale pending duplicate ONLY if changed
    let matched = false;
    const updatedConsumers = localConsumers.map(lc => {
      const same =
        (lc.accountNumber && lc.accountNumber.toUpperCase() === accNum) ||
        (normalizedConsumer.email && lc.email && lc.email.toLowerCase() === normalizedConsumer.email.toLowerCase()) ||
        (normalizedConsumer.linkedUserId && lc.linkedUserId && lc.linkedUserId === normalizedConsumer.linkedUserId);
      if (same) {
        matched = true;
        return { ...lc, ...normalizedConsumer };
      }
      return lc;
    });
    if (!matched) {
      updatedConsumers.unshift(normalizedConsumer);
    }
    if (JSON.stringify(localConsumers) !== JSON.stringify(updatedConsumers)) {
      mockDb.saveConsumers(updatedConsumers);
    }

    // 2. Update local users store & active currentUser session so linkedAccountNumber is permanently bound ONLY if changed
    const localUsers = mockDb.getUsers();
    const updatedUsers = localUsers.map(u => {
      const isMe =
        (currentUser.id && u.id === currentUser.id) ||
        (normalizedConsumer.linkedUserId && u.id === normalizedConsumer.linkedUserId) ||
        (currentUser.email && u.email && u.email.toLowerCase() === currentUser.email.toLowerCase());
      if (isMe) {
        return { ...u, linkedAccountNumber: accNum, status: 'active' as const };
      }
      return u;
    });
    if (JSON.stringify(localUsers) !== JSON.stringify(updatedUsers)) {
      mockDb.saveUsers(updatedUsers);
    }

    const sessionUser = mockDb.getCurrentUser();
    if (sessionUser && (sessionUser.id === currentUser.id || (sessionUser.email && currentUser.email && sessionUser.email.toLowerCase() === currentUser.email.toLowerCase()))) {
      if (sessionUser.linkedAccountNumber !== accNum || sessionUser.status !== 'active') {
        mockDb.setCurrentUser({
          ...sessionUser,
          linkedAccountNumber: accNum,
          status: 'active'
        });
      }
    }

    // 3. Re-associate prior pending notifications & ensure official account_issue notification exists
    mockDb.updateConsumerNotifications(
      {
        userId: normalizedConsumer.linkedUserId || currentUser.id,
        email: normalizedConsumer.email || currentUser.email,
        consumerId: normalizedConsumer.id
      },
      {
        accountNumber: accNum,
        userId: normalizedConsumer.linkedUserId || currentUser.id,
        consumerEmail: normalizedConsumer.email || currentUser.email
      }
    );

    if (incomingNotif) {
      mockDb.mergeExternalNotifications([{
        ...incomingNotif,
        accountNumber: accNum,
        userId: incomingNotif.userId || normalizedConsumer.linkedUserId || currentUser.id,
        consumerEmail: incomingNotif.consumerEmail || normalizedConsumer.email || currentUser.email
      }]);
    } else {
      const existingNotifs = mockDb.getNotifications(accNum, {
        userId: normalizedConsumer.linkedUserId || currentUser.id,
        email: normalizedConsumer.email || currentUser.email,
        consumerId: normalizedConsumer.id
      });
      const hasIssuanceNotif = existingNotifs.some(
        n =>
          n.type === 'account_issue' &&
          !(n.title || '').toLowerCase().includes('registration application submitted') &&
          (n.accountNumber || '').replace(/^#/, '').trim().toUpperCase() === accNum
      );
      if (!hasIssuanceNotif) {
        mockDb.addNotification({
          accountNumber: accNum,
          consumerId: normalizedConsumer.id,
          userId: normalizedConsumer.linkedUserId || currentUser.id,
          consumerEmail: normalizedConsumer.email || currentUser.email,
          title: isUpdate ? `Account Number Updated to #${accNum}` : `Official Account Number & Meter Tag Issued!`,
          message: `Your water service account has been officially confirmed and activated by Tagoloan Water District Administration. Your permanent Account Number is #${accNum} and Meter Tag Number is #${meterNum}.`,
          type: 'account_issue'
        });
      }
    }

    confirmedIssuedAccRef.current = accNum;

    const wasPendingTransition = wasAccountPendingRef.current === true;

    // 4. Refresh React state immediately so portal unlocks without reload
    if (JSON.stringify(consumerRecordRef.current) !== JSON.stringify(normalizedConsumer)) {
      consumerRecordRef.current = normalizedConsumer;
      setConsumerRecord(normalizedConsumer);
    }
    wasAccountPendingRef.current = false;

    const refreshedNotifs = mockDb.getNotifications(accNum, {
      userId: normalizedConsumer.linkedUserId || currentUser.id,
      email: normalizedConsumer.email || currentUser.email,
      consumerId: normalizedConsumer.id
    });
    if (JSON.stringify(notifsRef.current) !== JSON.stringify(refreshedNotifs)) {
      notifsRef.current = refreshedNotifs;
      setNotifications(refreshedNotifs);
    }

    // 5. Announce confirmation banner & toast strictly once per newly confirmed account number
    const viewerKey = getViewerBannerStorageKey();
    const persistedBanners = readConsumerBannerState(viewerKey);
    const alreadyReadAccountNotif = refreshedNotifs.some(
      (n) =>
        (n.read || isNotificationReadPersistently(n)) &&
        inferNotificationType(n) === 'account_issue' &&
        !(n.title || '').toLowerCase().includes('registration application submitted') &&
        (n.accountNumber || '').replace(/^#/, '').trim().toUpperCase() === accNum
    );
    const alreadySeenAcc =
      lastAnnouncedAccountRef.current === accNum ||
      persistedBanners.seenAccounts.includes(accNum) ||
      alreadyReadAccountNotif;

    if (alreadySeenAcc) {
      lastAnnouncedAccountRef.current = accNum;
      if (!persistedBanners.seenAccounts.includes(accNum)) {
        updateConsumerBannerState(viewerKey, (prev) => ({
          ...prev,
          seenAccounts: [...prev.seenAccounts, accNum],
        }));
      }
    } else if (triggerBanner && wasPendingTransition) {
      lastAnnouncedAccountRef.current = accNum;
      updateConsumerBannerState(viewerKey, (prev) => ({
        ...prev,
        seenAccounts: [...prev.seenAccounts, accNum],
      }));
      setIdConfirmedBanner({
        accountNumber: accNum,
        meterNumber: meterNum,
        confirmedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        isUpdate
      });
      toast.success(
        isUpdate ? `Account Updated to #${accNum}` : 'Official Account Confirmed & Activated!',
        `Account #${accNum} and Meter Tag #${meterNum} have been issued by Administration. Your portal and notifications are now live.`,
        7000,
        { sessionDedupeKey: `consumer-id-confirmed:${accNum}:${isUpdate ? 'upd' : 'new'}` }
      );
    }
  };

  // Tariff calculation helper (includes 2% Franchise Tax; honors locked historical paid bills and active tariff for new usage)
  const calculateCostOf = (
    usageOrReading: number | MeterReading,
    classification: 'Residential' | 'Commercial' = 'Residential'
  ) => {
    const cls = classification === 'Commercial' ? 'Commercial' : 'Residential';
    if (typeof usageOrReading === 'number') {
      const basic = calculateWaterTariff(usageOrReading, cls);
      return Math.round((basic + calculateFranchiseTax(basic)) * 100) / 100;
    }
    return getReadingTotalAssessment(usageOrReading, cls).totalBeforeDue;
  };

  // Real-Time Data Loader
  const loadConsumerInfo = (silent = false) => {
    if (!silent) setIsSyncing(true);

    if (syncTimeoutRef.current) {
      clearTimeout(syncTimeoutRef.current);
    }

    syncTimeoutRef.current = setTimeout(() => {
      // Detect whether the active persisted consumer session was still unlinked before reconciliation
      const sessionBefore = mockDb.getCurrentUser() || currentUser;
      const sessionWasUnlinked = Boolean(
        !sessionBefore?.linkedAccountNumber ||
        sessionBefore.linkedAccountNumber.toUpperCase().startsWith('PENDING') ||
        isPendingConsumerStatus(sessionBefore.status)
      );

      // Heal any locally stored issued accounts & notifications first
      mockDb.reconcileIssuedAccounts();

      const resolvePayload = {
        email: consumerRecordRef.current?.email || currentUser.email,
        userId: currentUser.id || consumerRecordRef.current?.linkedUserId,
        accountNumber: consumerRecordRef.current?.accountNumber || sessionBefore?.linkedAccountNumber || currentUser.linkedAccountNumber,
        name: consumerRecordRef.current?.name || currentUser.name,
        contactNumber: consumerRecordRef.current?.contactNumber
      };

      const applyRemoteResolution = (resolvedData: { isIssued?: boolean; consumer?: Consumer | null; notifications?: ConsumerNotification[] } | null) => {
        if (!resolvedData) return;
        if (Array.isArray(resolvedData.notifications) && resolvedData.notifications.length > 0) {
          const notifMerged = mockDb.mergeExternalNotifications(resolvedData.notifications);
          if (notifMerged) {
            const refreshedNotifs = mockDb.getNotifications(
              resolvedData.consumer?.accountNumber || consumerRecordRef.current?.accountNumber || currentUser.linkedAccountNumber,
              {
                userId: resolvedData.consumer?.linkedUserId || currentUser.id,
                email: resolvedData.consumer?.email || currentUser.email,
                consumerId: resolvedData.consumer?.id
              }
            );
            if (JSON.stringify(notifsRef.current) !== JSON.stringify(refreshedNotifs)) {
              notifsRef.current = refreshedNotifs;
              setNotifications(refreshedNotifs);
            }
          }
        }

        const matchedRemote = resolvedData.consumer;
        if (matchedRemote) {
          if (isConsumerRecordIssued(matchedRemote)) {
            const remoteAccUpper = matchedRemote.accountNumber.trim().toUpperCase();
            if (confirmedIssuedAccRef.current !== remoteAccUpper) {
              const shouldShowBanner = wasAccountPendingRef.current === true || sessionWasUnlinked;
              applyAutomaticIdConfirmation(matchedRemote, undefined, false, shouldShowBanner);
            } else {
              const currentLocal = mockDb.getConsumers();
              const prevSnapshot = JSON.stringify(currentLocal);
              const idx = currentLocal.findIndex(lc =>
                (matchedRemote.accountNumber && lc.accountNumber === matchedRemote.accountNumber) ||
                (matchedRemote.email && lc.email && lc.email.toLowerCase() === matchedRemote.email.toLowerCase()) ||
                (matchedRemote.linkedUserId && lc.linkedUserId === matchedRemote.linkedUserId)
              );
              let targetConsumer = matchedRemote;
              if (idx >= 0) {
                const localRec = currentLocal[idx];
                const localTs = localRec?.statusUpdatedAt ? Date.parse(localRec.statusUpdatedAt) || 0 : 0;
                const remoteTs = matchedRemote.statusUpdatedAt ? Date.parse(matchedRemote.statusUpdatedAt) || 0 : 0;
                const remoteStatus =
                  matchedRemote.status && !isPendingConsumerStatus(matchedRemote.status)
                    ? normalizeConsumerStatus(matchedRemote.status, matchedRemote.isDisconnected)
                    : 'active';
                const localStatus =
                  localRec?.status && !isPendingConsumerStatus(localRec.status)
                    ? normalizeConsumerStatus(localRec.status, localRec.isDisconnected)
                    : 'active';
                const remoteZeroActive =
                  remoteStatus === 'active' &&
                  Number(matchedRemote.outstandingBalance ?? localRec?.outstandingBalance ?? 0) <= 0.5;
                const useLocalStatus = localTs > remoteTs && !remoteZeroActive;
                let chosenStatus = useLocalStatus ? localStatus : remoteStatus;

                const mergedForCheck = { ...localRec, ...matchedRemote, accountNumber: remoteAccUpper };
                const accVerifiedReads = mockDb.getReadings().filter(
                  (r) =>
                    r &&
                    r.status === 'verified' &&
                    String(r.accountNumber || '').replace(/^#/, '').trim().toUpperCase() === remoteAccUpper
                );
                const delinqCheck =
                  accVerifiedReads.length > 0
                    ? evaluateCanonicalAccountDelinquency(accVerifiedReads, mergedForCheck, mergedForCheck.consumerType || 'Residential')
                    : null;
                const extActiveCheck = checkConsumerExtensionActive(mergedForCheck);
                if (
                  chosenStatus !== 'disconnected' &&
                  delinqCheck &&
                  delinqCheck.outstandingBalance > 0.5 &&
                  delinqCheck.isGracePeriodNoticeEligible &&
                  !extActiveCheck
                ) {
                  chosenStatus = 'Disconnection Notice';
                } else if (
                  chosenStatus === 'active' &&
                  (localStatus === 'Disconnection Notice' || remoteStatus === 'Disconnection Notice') &&
                  Math.max(Number(localRec?.outstandingBalance ?? 0), Number(matchedRemote.outstandingBalance ?? 0)) > 0.5 &&
                  !extActiveCheck &&
                  (!delinqCheck || delinqCheck.isGracePeriodNoticeEligible)
                ) {
                  chosenStatus = 'Disconnection Notice';
                }

                const localProfTs = localRec?.profileUpdatedAt ? Date.parse(localRec.profileUpdatedAt) || 0 : 0;
                const remoteProfTs = matchedRemote.profileUpdatedAt ? Date.parse(matchedRemote.profileUpdatedAt) || 0 : 0;
                const keepLocalProf = localProfTs > remoteProfTs;
                const profSrc = keepLocalProf ? localRec : matchedRemote;
                const profFb = keepLocalProf ? matchedRemote : localRec;
                const maxProfTs = Math.max(localProfTs, remoteProfTs);

                targetConsumer = {
                  ...localRec,
                  ...matchedRemote,
                  name: profSrc.name || profFb.name,
                  address: profSrc.address || profFb.address,
                  barangay: profSrc.barangay || profFb.barangay,
                  barangayId: profSrc.barangayId || profFb.barangayId,
                  sitioZone: profSrc.sitioZone ?? profFb.sitioZone,
                  contactNumber: profSrc.contactNumber ?? profFb.contactNumber ?? '',
                  email: profSrc.email || profFb.email || '',
                  householdInfo: profSrc.householdInfo ?? profFb.householdInfo,
                  businessName: profSrc.businessName ?? profFb.businessName,
                  businessType: profSrc.businessType ?? profFb.businessType,
                  ...(maxProfTs > 0 ? { profileUpdatedAt: new Date(maxProfTs).toISOString() } : {}),
                  status: chosenStatus,
                  isDisconnected: chosenStatus === 'disconnected',
                  statusUpdatedAt:
                    Math.max(localTs, remoteTs) > 0
                      ? new Date(Math.max(localTs, remoteTs)).toISOString()
                      : (matchedRemote.statusUpdatedAt || localRec?.statusUpdatedAt),
                  ...(chosenStatus === 'active'
                    ? {
                        disconnectedAt: undefined,
                        disconnectionReason: undefined,
                        disconnectionNoticeDate: undefined,
                        disconnectionCutoffDate: undefined,
                        manualDisconnectionNotice: undefined,
                        blockReason: undefined,
                        gracePeriodOverdueDays: 0,
                        unpaidCyclesCount: 0,
                      }
                    : {}),
                };
                currentLocal[idx] = targetConsumer;
              } else {
                currentLocal.unshift(matchedRemote);
              }
              if (prevSnapshot !== JSON.stringify(currentLocal)) {
                mockDb.saveConsumers(currentLocal);
              }
              if (!consumerRecordRef.current || JSON.stringify(consumerRecordRef.current) !== JSON.stringify(targetConsumer)) {
                consumerRecordRef.current = targetConsumer;
                setConsumerRecord(targetConsumer);
              }
            }
          } else {
            const currentLocal = mockDb.getConsumers();
            const prevSnapshot = JSON.stringify(currentLocal);
            const idx = currentLocal.findIndex(lc =>
              (matchedRemote.accountNumber && lc.accountNumber === matchedRemote.accountNumber) ||
              (matchedRemote.email && lc.email && lc.email.toLowerCase() === matchedRemote.email.toLowerCase()) ||
              (matchedRemote.linkedUserId && lc.linkedUserId === matchedRemote.linkedUserId)
            );
            let targetConsumer = matchedRemote;
            if (idx >= 0) {
              const localRec = currentLocal[idx];
              const localTs = localRec?.statusUpdatedAt ? Date.parse(localRec.statusUpdatedAt) || 0 : 0;
              const remoteTs = matchedRemote.statusUpdatedAt ? Date.parse(matchedRemote.statusUpdatedAt) || 0 : 0;
              const useLocalStatus = localTs > remoteTs && !(matchedRemote.status === 'active' && Number(matchedRemote.outstandingBalance ?? 0) <= 0.5);

              const localProfTs = localRec?.profileUpdatedAt ? Date.parse(localRec.profileUpdatedAt) || 0 : 0;
              const remoteProfTs = matchedRemote.profileUpdatedAt ? Date.parse(matchedRemote.profileUpdatedAt) || 0 : 0;
              const keepLocalProf = localProfTs > remoteProfTs;
              const profSrc = keepLocalProf ? localRec : matchedRemote;
              const profFb = keepLocalProf ? matchedRemote : localRec;
              const maxProfTs = Math.max(localProfTs, remoteProfTs);

              targetConsumer = {
                ...localRec,
                ...matchedRemote,
                name: profSrc.name || profFb.name,
                address: profSrc.address || profFb.address,
                barangay: profSrc.barangay || profFb.barangay,
                barangayId: profSrc.barangayId || profFb.barangayId,
                sitioZone: profSrc.sitioZone ?? profFb.sitioZone,
                contactNumber: profSrc.contactNumber ?? profFb.contactNumber ?? '',
                email: profSrc.email || profFb.email || '',
                householdInfo: profSrc.householdInfo ?? profFb.householdInfo,
                businessName: profSrc.businessName ?? profFb.businessName,
                businessType: profSrc.businessType ?? profFb.businessType,
                ...(maxProfTs > 0 ? { profileUpdatedAt: new Date(maxProfTs).toISOString() } : {}),
                ...(useLocalStatus ? { status: localRec.status } : {})
              };
              currentLocal[idx] = targetConsumer;
            } else {
              currentLocal.unshift(matchedRemote);
            }
            if (prevSnapshot !== JSON.stringify(currentLocal)) {
              mockDb.saveConsumers(currentLocal);
            }
            if (!isConsumerRecordIssued(consumerRecordRef.current)) {
              consumerRecordRef.current = idx >= 0 ? currentLocal[idx] : matchedRemote;
              setConsumerRecord(consumerRecordRef.current);
            }
          }
        }
      };

      const now = Date.now();
      const elapsedSinceResolve = now - lastAccountResolveRef.current;
      const minInterval = silent ? 90000 : 12000;
      const shouldRunRemoteResolve = elapsedSinceResolve >= minInterval;

      if (shouldRunRemoteResolve) {
        lastAccountResolveRef.current = now;
        // 1a. Authoritative account & notification resolution against backend API first
        safeBackendFetch('/api/consumers/resolve-account', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-portal': 'consumer' },
          body: JSON.stringify(resolvePayload)
        })
          .then(res => (res && res.ok ? res.json() : null))
          .then(resolvedData => {
            if (resolvedData?.success && resolvedData.consumer) {
              applyRemoteResolution(resolvedData);
              return;
            }
            // 1b. Fallback to Cloud Firestore ONLY if backend did not resolve a consumer (prevents 429 runQuery storms)
            if (
              !isFirestoreReadQuotaExceeded() &&
              (!silent || !isConsumerRecordIssued(consumerRecordRef.current))
            ) {
              resolveConsumerAccountInFirestore(resolvePayload)
                .then(fsResolved => {
                  if (fsResolved) applyRemoteResolution(fsResolved);
                })
                .catch(() => {});
            }
          })
          .catch(() => {
            if (
              !isFirestoreReadQuotaExceeded() &&
              (!silent || !isConsumerRecordIssued(consumerRecordRef.current))
            ) {
              resolveConsumerAccountInFirestore(resolvePayload)
                .then(fsResolved => {
                  if (fsResolved) applyRemoteResolution(fsResolved);
                })
                .catch(() => {});
            }
          });
      }

      const consumers = mockDb.getConsumers();
      const allReadings = mockDb.getReadings();
      const allUsers = mockDb.getUsers();
      
      // Find latest live user data in case admin updated it in background
      const liveUser = allUsers.find(
        u => (currentUser.id && u.id === currentUser.id) ||
             (currentUser.email && u.email && u.email.toLowerCase() === currentUser.email.toLowerCase()) ||
             (currentUser.linkedAccountNumber && !currentUser.linkedAccountNumber.toUpperCase().startsWith('PENDING') && u.linkedAccountNumber === currentUser.linkedAccountNumber) ||
             (currentUser.name && u.name && u.name.toLowerCase() === currentUser.name.toLowerCase())
      );

      // Match linked account number, user id, email, phone, or verified name
      const matching = consumers.filter(c => {
        // 1. Valid Issued Account Number Match
        const userAcc = (currentUser.linkedAccountNumber || liveUser?.linkedAccountNumber || '').trim();
        if (userAcc && !userAcc.toUpperCase().startsWith('PENDING') && c.accountNumber && c.accountNumber.toUpperCase() === userAcc.toUpperCase()) {
          return true;
        }
        // 2. User ID Match
        const uid = currentUser.id || liveUser?.id;
        if (uid && c.linkedUserId && c.linkedUserId === uid) {
          return true;
        }
        // 3. Email Match
        const userEmail = (currentUser.email || liveUser?.email || '').trim().toLowerCase();
        const consumerEmail = (c.email || '').trim().toLowerCase();
        if (userEmail && consumerEmail && userEmail === consumerEmail) {
          return true;
        }
        // 4. Name match whenever emails do not belong to a different account
        const userName = (currentUser.name || liveUser?.name || '').trim().toLowerCase();
        const consumerName = (c.name || '').trim().toLowerCase();
        if (userName && consumerName && userName === consumerName) {
          if (!userEmail || !consumerEmail || userEmail === consumerEmail) {
            return true;
          }
        }
        return false;
      });

      // Sort matching so active issued record always takes top precedence over stale pending records
      matching.sort((a, b) => (isConsumerRecordIssued(b) ? 1 : 0) - (isConsumerRecordIssued(a) ? 1 : 0));

      const userLinkedAcc = isRealIssuedAccountNumber(liveUser?.linkedAccountNumber)
        ? liveUser!.linkedAccountNumber!.trim().toUpperCase()
        : isRealIssuedAccountNumber(currentUser.linkedAccountNumber)
          ? currentUser.linkedAccountNumber!.trim().toUpperCase()
          : '';

      let record = matching.length > 0 ? matching[0] : null;

      // Upgrade unissued record or synthesize record if user session already carries an Admin-issued linkedAccountNumber
      if (userLinkedAcc && (!record || !isConsumerRecordIssued(record))) {
        record = {
          ...(record || {
            name: liveUser?.name || currentUser.name,
            address: 'Tagoloan, Misamis Oriental',
            barangay: 'Poblacion',
            barangayId: 'BRG-01',
            sitioZone: 'Zone 1',
            contactNumber: '',
            email: liveUser?.email || currentUser.email || '',
            consumerType: 'Residential',
            meterSize: '1/2"',
            outstandingBalance: 0,
            isRegistered: true,
            linkedUserId: liveUser?.id || currentUser.id,
          }),
          accountNumber: userLinkedAcc,
          meterNumber:
            record?.meterNumber && !record.meterNumber.toUpperCase().startsWith('PENDING')
              ? record.meterNumber
              : `MT-${userLinkedAcc}`,
          status: 'active',
        };
      }

      // Self-healing fallback: If consumer record is still null for an authenticated consumer, synthesize from user session & installations
      if (!record && (currentUser.role === 'consumer' || currentUser.email)) {
        const allInstallations = mockDb.getInstallationRequests();
        const userEmailLower = (liveUser?.email || currentUser.email || '').toLowerCase().trim();
        const userAppNo = (((liveUser as any)?.applicationNumber || (currentUser as any).applicationNumber || '') as string).toUpperCase().trim();
        const matchedInst = allInstallations.find(inst =>
          (userAppNo && inst.applicationNumber?.toUpperCase().trim() === userAppNo) ||
          (userEmailLower && inst.consumerEmail?.toLowerCase().trim() === userEmailLower) ||
          (currentUser.id && inst.linkedUserId === currentUser.id)
        );

        const stableUid = (liveUser?.id || currentUser.id || userEmailLower || 'user').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 16);
        const syntheticAcc = userLinkedAcc || (matchedInst as any)?.accountNumber || `PENDING-${stableUid.toUpperCase()}`;
        const syntheticStatus: Consumer['status'] = isRealIssuedAccountNumber(syntheticAcc) ? 'active' : 'pending_installation';
        record = {
          id: `cons-${stableUid}`,
          accountNumber: syntheticAcc,
          meterNumber: (matchedInst as any)?.meterNumber || `MT-${syntheticAcc}`,
          name: liveUser?.name || currentUser.name || matchedInst?.consumerName || 'Valued Consumer',
          address: matchedInst?.address || 'Tagoloan, Misamis Oriental',
          barangay: matchedInst?.barangay || 'Poblacion',
          barangayId: matchedInst?.barangayId || 'BRG-01',
          sitioZone: matchedInst?.sitioZone || 'Zone 1',
          contactNumber: matchedInst?.contactNumber || '',
          email: liveUser?.email || currentUser.email || matchedInst?.consumerEmail || '',
          consumerType: (matchedInst?.consumerType as any) || 'Residential',
          meterSize: '1/2"',
          outstandingBalance: 0,
          status: syntheticStatus,
          isRegistered: true,
          linkedUserId: liveUser?.id || currentUser.id,
          applicationNumber: userAppNo || matchedInst?.applicationNumber,
          registrationDate: matchedInst?.submissionDate || new Date().toISOString()
        };

        const currentLocal = mockDb.getConsumers();
        const prevSnapshot = JSON.stringify(currentLocal);
        const existingIdx = currentLocal.findIndex(c =>
          (c.accountNumber && c.accountNumber === record!.accountNumber) ||
          (c.email && c.email.toLowerCase() === record!.email?.toLowerCase()) ||
          (c.linkedUserId && c.linkedUserId === record!.linkedUserId)
        );
        if (existingIdx >= 0) {
          currentLocal[existingIdx] = { ...currentLocal[existingIdx], ...record };
          record = currentLocal[existingIdx];
        } else {
          currentLocal.unshift(record);
        }
        if (prevSnapshot !== JSON.stringify(currentLocal)) {
          mockDb.saveConsumers(currentLocal);
        }
      }

      if (record) {
        const nowIssued = isConsumerRecordIssued(record);
        const wasPendingBefore = wasAccountPendingRef.current;
        let shouldCommitRecordAtEnd = false;

        if (nowIssued) {
          const normalizedStatus = isPendingConsumerStatus(record.status)
            ? 'active'
            : normalizeConsumerStatus(record.status, record.isDisconnected);
          const normalizedRecord: Consumer = {
            ...record,
            status: normalizedStatus,
            isDisconnected: normalizedStatus === 'disconnected',
          };
          record = normalizedRecord;

          const normalizedAccUpper = record.accountNumber.trim().toUpperCase();

          // Check if consumer's issuance notification is already present; if session was unlinked or notification missing, apply full confirmation once
          const existingLocalNotifs = mockDb.getNotifications(record.accountNumber, {
            userId: record.linkedUserId || currentUser.id,
            email: record.email || currentUser.email,
            consumerId: record.id
          });
          const hasIssuanceNotif = existingLocalNotifs.some(
            n => n.type === 'account_issue' && !(n.title || '').toLowerCase().includes('registration application submitted')
          );

          if (
            confirmedIssuedAccRef.current !== normalizedAccUpper &&
            (wasPendingBefore === true || sessionWasUnlinked || !hasIssuanceNotif)
          ) {
            applyAutomaticIdConfirmation(record, undefined, false, wasPendingBefore === true);
          } else {
            confirmedIssuedAccRef.current = normalizedAccUpper;
            wasAccountPendingRef.current = false;
            if (!lastAnnouncedAccountRef.current) {
              lastAnnouncedAccountRef.current = normalizedAccUpper;
            }
            shouldCommitRecordAtEnd = true;
          }

          // Reconcile confirmed local record once per issued account with backend REST store (never write to Firestore in polling loop)
          if (reconciledIssuedAccRef.current !== normalizedAccUpper) {
            reconciledIssuedAccRef.current = normalizedAccUpper;
            const accountIssueNotifs = mockDb.getNotifications(record.accountNumber, {
              userId: record.linkedUserId || currentUser.id,
              email: record.email || currentUser.email,
              consumerId: record.id
            }).filter(n => n.type === 'account_issue' && !(n.title || '').toLowerCase().includes('registration application submitted'));

            safeBackendFetch('/api/consumers/reconcile', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'x-portal': 'consumer' },
              body: JSON.stringify({
                consumers: [record],
                notifications: accountIssueNotifs
              })
            }).catch(() => {});
          }
        } else {
          wasAccountPendingRef.current = true;
          if (JSON.stringify(consumerRecordRef.current) !== JSON.stringify(record)) {
            consumerRecordRef.current = record;
            setConsumerRecord(record);
          }
        }
        
        // Filter readings belonging strictly to this customer's valid issued identifiers (case-insensitive)
        const recAccClean = (record.accountNumber || '').replace(/^#/, '').trim().toUpperCase();
        const recMeterClean = (record.meterNumber || '').trim().toUpperCase();
        const hasValidAccId = Boolean(recAccClean && !recAccClean.startsWith('PENDING'));
        const hasValidMeterId = Boolean(recMeterClean && !recMeterClean.startsWith('PENDING'));

        const allCustomerReads = hasValidAccId || hasValidMeterId
          ? allReadings
              .filter(r => {
                if (r.status === 'cancelled') return false;
                const rAcc = (r.accountNumber || '').replace(/^#/, '').trim().toUpperCase();
                const rMeter = (r.meterNumber || '').trim().toUpperCase();
                return (hasValidAccId && rAcc === recAccClean) || (hasValidMeterId && rMeter === recMeterClean);
              })
              .map(r => {
                const odo = resolveReadingOdometer(r);
                const aligned: MeterReading = {
                  ...r,
                  classification: r.classification || record.consumerType,
                  previousReading: odo.previousReading,
                  presentReading: odo.presentReading,
                  currentReading: odo.currentReading,
                  consumption: odo.consumption,
                };
                return normalizeReadingToOfficialBaseline(aligned);
              })
          : [];
        // Sort newest first deterministically by Billing Month (YYYY-MM) desc -> readingDate desc -> dueDate desc -> dial desc
        allCustomerReads.sort(compareReadingsCanonical);
        
        // CRITICAL GHOST-PROCESS PREVENTION:
        // Only APPROVED / VERIFIED readings trigger billing operations, payable ledgers, and overdue calculations!
        const verifiedReads = allCustomerReads.filter(r => {
          const stLower = String(r.status || '').trim().toLowerCase();
          return stLower === 'verified' || stLower === 'approved';
        });
        
        // Detect newly issued bills AND newly recorded Admin/Cashier full or partial payments in real time
        const viewerKey = getViewerBannerStorageKey();
        if (hasHydratedReadingsOnceRef.current) {
          const newlyIssuedForToast: Array<{ bill: MeterReading; grossTotal: number }> = [];
          const newSeenBillIds: string[] = [];

          verifiedReads.forEach(newR => {
            const oldR = prevReadingsRef.current.find(o => o.id === newR.id);
            const wasIssuedBefore = oldR ? isOfficialBillIssued(oldR) : false;
            const isIssuedNow = isOfficialBillIssued(newR);
            const newSt = getCanonicalBillSettlement(newR, record.consumerType);
            const oldSt = oldR ? getCanonicalBillSettlement(oldR, record.consumerType) : null;

            const billToastKey = `bill-toast:${newR.id}`;
            if (
              !wasIssuedBefore &&
              isIssuedNow &&
              !announcedIssuedBillIdsRef.current.has(newR.id) &&
              !seenLiveNotifKeysRef.current.has(billToastKey) &&
              !isBillNotificationAlreadyRead(newR)
            ) {
              announcedIssuedBillIdsRef.current.add(newR.id);
              seenLiveNotifKeysRef.current.add(billToastKey);
              newSeenBillIds.push(newR.id);
              if (!dismissedSpotlightIdsRef.current.has(newR.id)) {
                setSpotlightReading(newR);
              }
              if (!newSt.isPaid) {
                newlyIssuedForToast.push({ bill: newR, grossTotal: newSt.grossTotal });
              }
            } else if (isIssuedNow && !announcedIssuedBillIdsRef.current.has(newR.id)) {
              announcedIssuedBillIdsRef.current.add(newR.id);
            }

            if (oldSt) {
              if (!oldSt.isPaid && newSt.isPaid) {
                const payKey = buildPaymentBannerKey(newR.id, newSt.paidAmount || newSt.grossTotal, newR.orNumber || newR.paymentReference);
                if (!seenPaymentKeysRef.current.has(payKey) && !isPaymentNotificationAlreadyRead(newR)) {
                  seenPaymentKeysRef.current.add(payKey);
                  updateConsumerBannerState(viewerKey, (prev) => ({
                    ...prev,
                    seenPayments: [...prev.seenPayments, payKey],
                  }));
                  setPaymentConfirmationToast({
                    period: newR.billingPeriod,
                    amount: newSt.paidAmount || newSt.grossTotal,
                    remaining: 0,
                    isPartial: false,
                    reference: newR.orNumber || newR.paymentReference || 'OR-ISSUED',
                    date: newR.paymentDate || new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
                  });
                }
              } else if (!newSt.isPaid && newSt.isPartial && newSt.paidAmount > oldSt.paidAmount + 0.009) {
                const payKey = buildPaymentBannerKey(newR.id, newSt.paidAmount, newR.orNumber || newR.paymentReference);
                if (!seenPaymentKeysRef.current.has(payKey) && !isPaymentNotificationAlreadyRead(newR)) {
                  seenPaymentKeysRef.current.add(payKey);
                  updateConsumerBannerState(viewerKey, (prev) => ({
                    ...prev,
                    seenPayments: [...prev.seenPayments, payKey],
                  }));
                  setPaymentConfirmationToast({
                    period: newR.billingPeriod,
                    amount: newSt.paidAmount,
                    remaining: newSt.remainingBalance,
                    isPartial: true,
                    reference: newR.orNumber || newR.paymentReference || 'OR-ISSUED',
                    date: newR.paymentDate || new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
                  });
                }
              }
            } else if (newSt.isPaid || newSt.isPartial) {
              const payKey = buildPaymentBannerKey(newR.id, newSt.paidAmount || newSt.grossTotal, newR.orNumber || newR.paymentReference);
              seenPaymentKeysRef.current.add(payKey);
            }
          });

          if (newSeenBillIds.length > 0) {
            updateConsumerBannerState(viewerKey, (prev) => ({
              ...prev,
              seenBills: [...prev.seenBills, ...newSeenBillIds],
              seenLiveNotifs: [...prev.seenLiveNotifs, ...newSeenBillIds.map(id => `bill-toast:${id}`)],
            }));
          }

          if (newlyIssuedForToast.length === 1) {
            const { bill, grossTotal } = newlyIssuedForToast[0];
            const presDial = bill.presentReading ?? bill.currentReading;
            toast.info(
              `Water Bill Issued — ${bill.billingPeriod}`,
              `Dial: ${formatOdometerReading(bill.previousReading)} → ${formatOdometerReading(presDial)} (${bill.consumption} m³ used). Total Due: ₱${grossTotal.toFixed(2)}.`,
              6500,
              { sessionDedupeKey: `consumer-bill-issued:${bill.id}` }
            );
          } else if (newlyIssuedForToast.length > 1) {
            const totalAmt = newlyIssuedForToast.reduce((s, item) => s + item.grossTotal, 0);
            const batchKey = newlyIssuedForToast.map(i => i.bill.id).sort().slice(0, 6).join(',');
            toast.info(
              `${newlyIssuedForToast.length} New Water Bills Issued`,
              `Latest billing cycle: ${newlyIssuedForToast[0].bill.billingPeriod}. Combined amount due: ₱${totalAmt.toFixed(2)}. Open My Bills to review.`,
              6500,
              { sessionDedupeKey: `consumer-bill-issued:${batchKey}` }
            );
          }
        } else {
          const seededBillIds: string[] = [];
          const seededPayKeys: string[] = [];
          verifiedReads.forEach(r => {
            if (isOfficialBillIssued(r)) {
              announcedIssuedBillIdsRef.current.add(r.id);
              seededBillIds.push(r.id);
            }
            const st = getCanonicalBillSettlement(r, record.consumerType);
            if (st.isPaid || st.isPartial) {
              const pk = buildPaymentBannerKey(r.id, st.paidAmount || st.grossTotal, r.orNumber || r.paymentReference);
              seenPaymentKeysRef.current.add(pk);
              seededPayKeys.push(pk);
            }
          });
          if (seededBillIds.length > 0 || seededPayKeys.length > 0) {
            updateConsumerBannerState(viewerKey, (prev) => ({
              ...prev,
              seenBills: [...prev.seenBills, ...seededBillIds],
              seenPayments: [...prev.seenPayments, ...seededPayKeys],
            }));
          }
          hasHydratedReadingsOnceRef.current = true;
        }
        
        // Check and generate automated overdue alert notifications & disconnection notices ONLY for Admin-issued bills!
        const canonicalDelinquency = evaluateCanonicalAccountDelinquency<MeterReading>(
          verifiedReads,
          record,
          record.consumerType
        );
        const issuedBills = canonicalDelinquency.issuedBills;
        const unpaidList = canonicalDelinquency.unpaidBills;

        const hasCompletedAllBillSyncsPre =
          hasCompletedFirstRemoteBillSyncRef.current && hasCompletedFirestoreReadingsSyncRef.current;
        const expectedCyclesPre = Number(record.unpaidCyclesCount || 0);
        const missingExpectedPre =
          issuedBills.length === 0 || (expectedCyclesPre >= 2 && issuedBills.length < expectedCyclesPre);

        // Keep consumerRecord.outstandingBalance strictly synchronized with canonical remaining balances across issued bills
        if (hasValidAccId) {
          if (issuedBills.length > 0) {
            const canonicalAccountBal = canonicalDelinquency.outstandingBalance;
            const allIssuedClearedNow = unpaidList.length === 0 && canonicalAccountBal <= 0.01;
            const allowOverwriteBal =
              allIssuedClearedNow ||
              hasCompletedAllBillSyncsPre ||
              !missingExpectedPre ||
              canonicalAccountBal >= (record.outstandingBalance || 0);
            if (allowOverwriteBal && Math.abs((record.outstandingBalance || 0) - canonicalAccountBal) > 0.009) {
              record = { ...record, outstandingBalance: canonicalAccountBal };
              shouldCommitRecordAtEnd = true;
            }
          } else if (hasCompletedAllBillSyncsPre && Number(record.outstandingBalance || 0) > 0.009) {
            // Confirmed zero readings / zero issued bills after remote sync: eliminate any stale phantom balance
            record = { ...record, outstandingBalance: 0 };
            shouldCommitRecordAtEnd = true;
          }
        }

        // Keep open receipt & bill details modals synchronized with live payment updates
        setReceiptDetailModal(prevModal => {
          if (!prevModal) return prevModal;
          const refreshed = verifiedReads.find(v => v.id === prevModal.id);
          return refreshed && JSON.stringify(refreshed) !== JSON.stringify(prevModal) ? refreshed : prevModal;
        });
        setBillDetailsReading(prevBillModal => {
          if (!prevBillModal) return prevBillModal;
          const refreshed = verifiedReads.find(v => v.id === prevBillModal.id);
          return refreshed && JSON.stringify(refreshed) !== JSON.stringify(prevBillModal) ? refreshed : prevBillModal;
        });

        // Keep spotlightReading synchronized with live updates, respecting persisted dismissals & read notifications
        setSpotlightReading(prevSpot => {
          if (prevSpot) {
            if (
              dismissedSpotlightIdsRef.current.has(prevSpot.id) ||
              isBillNotificationAlreadyRead(prevSpot)
            ) {
              return null;
            }
            const refreshedSpot = verifiedReads.find(v => v.id === prevSpot.id);
            if (refreshedSpot) {
              if (
                dismissedSpotlightIdsRef.current.has(refreshedSpot.id) ||
                isBillNotificationAlreadyRead(refreshedSpot)
              ) {
                return null;
              }
              return JSON.stringify(refreshedSpot) !== JSON.stringify(prevSpot) ? refreshedSpot : prevSpot;
            }
          }
          if (
            unpaidList.length > 0 &&
            !dismissedSpotlightIdsRef.current.has(unpaidList[0].id) &&
            !isBillNotificationAlreadyRead(unpaidList[0])
          ) {
            return unpaidList[0];
          }
          return null;
        });
        
        // 1. Per-bill overdue alert (only for past Admin-issued bills with genuine balance > ₱0.01)
        canonicalDelinquency.overdueBills.forEach(r => {
          const rSt = getCanonicalBillSettlement(r, record.consumerType);
          if (rSt.isOverdue && rSt.hasOutstandingBalance && !alertedOverdueRef.current.has(r.id)) {
            const net = rSt.remainingBalance;
            const existingNotifs = mockDb.getNotifications(record.accountNumber, {
              userId: record.linkedUserId || currentUser.id,
              email: record.email || currentUser.email,
              consumerId: record.id
            });
            const hasAlert = existingNotifs.some(
              n => (n.readingId === r.id || n.billingPeriod === r.billingPeriod) &&
                   ((n.title || '').toLowerCase().includes('overdue') || (n.title || '').toLowerCase().includes('urgent'))
            );

            if (!hasAlert) {
              alertedOverdueRef.current.add(r.id);
              mockDb.addNotification({
                accountNumber: record.accountNumber,
                consumerId: record.id,
                userId: record.linkedUserId || currentUser.id,
                consumerEmail: record.email || currentUser.email,
                title: `URGENT: Water Tariff Overdue — ${r.billingPeriod}`,
                message: `Your water tariff bill of ₱${net.toFixed(2)} for ${r.billingPeriod} (${r.consumption} m³) is past its due date. Standard 10% late surcharge applies. Settle online or upload your office payment receipt to prevent service disruption.`,
                type: 'billing',
                readingId: r.id,
                billingPeriod: r.billingPeriod,
                remainingBalance: net
              });
            }
          }
        });

        // 2. Official 2-Month Disconnection & Cutting Notice Check (strictly requires genuine unpaid overdue cycles > ₱0.50)
        // Disconnection Notice remains active until full balance settlement or approved extension
        const has2MonthsOverdue = canonicalDelinquency.isGracePeriodNoticeEligible;

        // Extension check: if consumer has an active extension granted, notice is deferred
        const isExtensionActive = checkConsumerExtensionActive(record);

        const recordNormStatus = normalizeConsumerStatus(record.status, record.isDisconnected);
        const isCurrentlyNotice = recordNormStatus === 'Disconnection Notice';
        const hasCompletedAllBillSyncs =
          hasCompletedFirstRemoteBillSyncRef.current && hasCompletedFirestoreReadingsSyncRef.current;
        const expectedUnpaidCycles = Number(record.unpaidCyclesCount || 0);
        const missingExpectedBillLedger =
          issuedBills.length === 0 ||
          (expectedUnpaidCycles >= 2 && issuedBills.length < expectedUnpaidCycles);
        const isConfirmedZeroOrSettled =
          hasCompletedAllBillSyncs &&
          !missingExpectedBillLedger &&
          canonicalDelinquency.outstandingBalance <= 0.5 &&
          (issuedBills.length > 0 || Number(record.outstandingBalance || 0) <= 0.5);
        const shouldAutoRestoreNotice =
          isCurrentlyNotice &&
          !record.manualDisconnectionNotice &&
          (isConfirmedZeroOrSettled ||
            (hasCompletedAllBillSyncs &&
              !missingExpectedBillLedger &&
              issuedBills.length > 0 &&
              !has2MonthsOverdue));

        if (shouldAutoRestoreNotice) {
          const restoredIso = new Date().toISOString();
          record = {
            ...record,
            status: 'active',
            isDisconnected: false,
            statusUpdatedAt: restoredIso,
            disconnectionNoticeDate: undefined,
            disconnectionCutoffDate: undefined,
            manualDisconnectionNotice: undefined,
            blockReason: undefined,
            gracePeriodOverdueDays: 0,
            unpaidCyclesCount: 0,
          };
          shouldCommitRecordAtEnd = true;
          const currentAll = mockDb.getConsumers();
          const target = currentAll.find(c => c.accountNumber === record.accountNumber);
          if (target && normalizeConsumerStatus(target.status, target.isDisconnected) === 'Disconnection Notice') {
            const restoredRec: Consumer = {
              ...target,
              status: 'active' as const,
              isDisconnected: false,
              statusUpdatedAt: restoredIso,
              disconnectionNoticeDate: undefined,
              disconnectionCutoffDate: undefined,
              manualDisconnectionNotice: undefined,
              blockReason: undefined,
              gracePeriodOverdueDays: 0,
              unpaidCyclesCount: 0,
            };
            const allC = currentAll.map(c => c.accountNumber === record.accountNumber ? restoredRec : c);
            mockDb.saveConsumers(allC);
            apiClient.reconcileConsumers([restoredRec]).catch(() => {});
            pushIssuedConsumerToFirestore(restoredRec, undefined, undefined, false).catch(() => {});
          }
        }

        if (
          has2MonthsOverdue &&
          canonicalDelinquency.outstandingBalance > 0.5 &&
          !isExtensionActive &&
          recordNormStatus !== 'disconnected' &&
          recordNormStatus !== 'Disconnection Notice'
        ) {
          record = {
            ...record,
            status: 'Disconnection Notice',
            isDisconnected: false,
            statusUpdatedAt: record.statusUpdatedAt || new Date().toISOString(),
            unpaidCyclesCount: canonicalDelinquency.overdueCycles,
          };
          shouldCommitRecordAtEnd = true;
        }

        if (shouldCommitRecordAtEnd && JSON.stringify(consumerRecordRef.current) !== JSON.stringify(record)) {
          consumerRecordRef.current = record;
          setConsumerRecord(record);
          const normRecAcc = (record.accountNumber || '').replace(/^#/, '').trim().toUpperCase();
          if (normRecAcc) {
            const currLocalList = mockDb.getConsumers();
            let changedLocal = false;
            const nextLocalList = currLocalList.map(c => {
              if ((c.accountNumber || '').replace(/^#/, '').trim().toUpperCase() === normRecAcc) {
                changedLocal = true;
                return { ...c, ...record };
              }
              return c;
            });
            if (changedLocal) {
              mockDb.saveConsumers(nextLocalList);
            }
          }
        }

        if (has2MonthsOverdue && unpaidList.length > 0 && !isExtensionActive && record.status !== 'disconnected') {
          const existingNotifs = mockDb.getNotifications(record.accountNumber, {
            userId: record.linkedUserId || currentUser.id,
            email: record.email || currentUser.email,
            consumerId: record.id
          });
          const hasDisconnectionAlert = existingNotifs.some(
            n => n.type === 'disconnection' || (n.title || '').toLowerCase().includes('disconnection') || (n.title || '').toLowerCase().includes('cutting')
          );
          if (!hasDisconnectionAlert) {
            const primaryOverdue = unpaidList[0];
            const net = getCanonicalBillSettlement(primaryOverdue, record.consumerType).remainingBalance;
            mockDb.addNotification({
              accountNumber: record.accountNumber,
              consumerId: record.id,
              userId: record.linkedUserId || currentUser.id,
              consumerEmail: record.email || currentUser.email,
              title: `CRITICAL: Disconnection & Cutting Order Notice`,
              message: `Your water account #${record.accountNumber} has unpaid statements exceeding ${Math.max(2, canonicalDelinquency.overdueCycles)} billing cycles. In accordance with Tagoloan Water District policy, partial payments are not accepted under Disconnection Notice — please settle the full balance of ₱${canonicalDelinquency.outstandingBalance.toFixed(2)} or submit an extension request immediately.`,
              type: 'disconnection',
              readingId: primaryOverdue.id,
              billingPeriod: primaryOverdue.billingPeriod,
              remainingBalance: net
            });
          }
        }

        // If zero balance, reset alerts
        if (unpaidList.length === 0) {
          alertedOverdueRef.current.clear();
        }

        prevReadingsRef.current = verifiedReads;
        if (JSON.stringify(readingsRef.current) !== JSON.stringify(verifiedReads)) {
          readingsRef.current = verifiedReads;
          setReadings(verifiedReads);
        }
        applyIfChanged(setAllHistoryReadings, allCustomerReads);

        // Synchronize consumer notifications & concern reports (local + bi-directional backend sync)
        syncConsumerReportsAndNotifications(true);
      } else {
        if (consumerRecordRef.current !== null) {
          consumerRecordRef.current = null;
          setConsumerRecord(null);
        }
        syncConsumerReportsAndNotifications(true);
      }

      const allAnnouncements = mockDb.getAnnouncements();
      if (JSON.stringify(announcementsRef.current) !== JSON.stringify(allAnnouncements)) {
        announcementsRef.current = allAnnouncements;
        setAnnouncements(allAnnouncements);
      }

      // Throttle District Advisories & Tariff Config background REST checks to once per 30s (instant push still via WS/BroadcastChannel)
      const nowMs = Date.now();
      if (!silent || nowMs - lastMetaSyncRef.current >= 30000) {
        lastMetaSyncRef.current = nowMs;
        apiClient.getAnnouncements({ skipLogging: true })
          .then(res => {
            if (res?.announcements && Array.isArray(res.announcements)) {
              const mergedAnns = mockDb.mergeExternalAnnouncements(res.announcements);
              if (JSON.stringify(announcementsRef.current) !== JSON.stringify(mergedAnns)) {
                announcementsRef.current = mergedAnns;
                setAnnouncements(mergedAnns);
              }
            }
          })
          .catch(() => {});

        let consumerApiTariffApplied = false;
        apiClient.getTariffConfig({ skipLogging: true })
          .then(res => {
            if (res?.config && isOfficialBaselineSchemaConfig(res.config)) {
              consumerApiTariffApplied = true;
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
              !consumerApiTariffApplied &&
              !isFirestoreReadQuotaExceeded() &&
              (!silent || nowMs - lastFirestoreTariffSyncRef.current >= 300000)
            ) {
              lastFirestoreTariffSyncRef.current = nowMs;
              fetchTariffConfigFromFirestore()
                .then(fsTariff => {
                  if (fsTariff && isOfficialBaselineSchemaConfig(fsTariff as any)) {
                    const sanitized = sanitizeWaterTariffConfig(fsTariff as WaterTariffConfig);
                    const cur = getActiveTariffConfig();
                    const fsVer = Number(sanitized.version || 0);
                    const curVer = Number(cur?.version || 0);
                    const fsTs = new Date(sanitized.updatedAt || 0).getTime();
                    const curTs = new Date(cur?.updatedAt || 0).getTime();
                    if (fsVer > curVer || (fsVer === curVer && fsTs > curTs)) {
                      saveActiveTariffConfig(sanitized);
                      setActiveTariff(sanitized);
                    }
                  }
                })
                .catch(() => {});
            }
          });
      }

      setLastSyncTime(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
      setIsInitialLoading(false);
      setIsSyncing(false);
    }, silent ? 0 : 40);
  };

  // Initial Load & Real-Time Sync Event Listeners
  useEffect(() => {
    const viewerKey = getViewerBannerStorageKey();
    const persisted = readConsumerBannerState(viewerKey);

    // Clear notifications and active cache on user identity switch to prevent cross-account display
    setNotifications([]);
    notifsRef.current = [];
    setInstallationRequests([]);
    installationsRef.current = [];
    const initialRec = resolveImmediateConsumer(currentUser);
    setConsumerRecord(initialRec);
    consumerRecordRef.current = initialRec;
    setReadings([]);
    readingsRef.current = [];
    prevReadingsRef.current = [];
    setIdConfirmedBanner(null);
    setPaymentConfirmationToast(null);
    setSpotlightReading(null);

    alertedOverdueRef.current.clear();
    announcedIssuedBillIdsRef.current = new Set(persisted.seenBills);
    dismissedSpotlightIdsRef.current = new Set(persisted.dismissedSpotlights);
    seenPaymentKeysRef.current = new Set(persisted.seenPayments);
    seenLiveNotifKeysRef.current = new Set(persisted.seenLiveNotifs);
    hasHydratedReadingsOnceRef.current = false;
    hasCompletedFirstRemoteBillSyncRef.current = false;
    hasCompletedFirestoreReadingsSyncRef.current = false;
    confirmedIssuedAccRef.current = '';
    reconciledIssuedAccRef.current = '';
    lastAccountResolveRef.current = 0;
    lastReportsSyncRef.current = 0;

    // Synchronously seed local account & reading baselines BEFORE attaching async Firestore/WS listeners
    // so existing active accounts never falsely pop "Official Account Confirmed" or historical bill/payment banners on load!
    const localConsumersOnMount = mockDb.getConsumers();
    const myEmailLower = String(currentUser.email || '').trim().toLowerCase();
    const myLinkedAccUpper = String(currentUser.linkedAccountNumber || '').replace(/^#/, '').trim().toUpperCase();
    const matchedOnMount = localConsumersOnMount
      .filter((c) => {
        const cAcc = String(c.accountNumber || '').replace(/^#/, '').trim().toUpperCase();
        const cEmail = String(c.email || '').trim().toLowerCase();
        return (
          (myLinkedAccUpper && !myLinkedAccUpper.startsWith('PENDING') && cAcc === myLinkedAccUpper) ||
          (currentUser.id && c.linkedUserId === currentUser.id) ||
          (myEmailLower && cEmail === myEmailLower)
        );
      })
      .sort((a, b) => (isConsumerRecordIssued(b) ? 1 : 0) - (isConsumerRecordIssued(a) ? 1 : 0))[0];

    if (matchedOnMount && isConsumerRecordIssued(matchedOnMount)) {
      const mountAccUpper = matchedOnMount.accountNumber.replace(/^#/, '').trim().toUpperCase();
      consumerRecordRef.current = matchedOnMount;
      wasAccountPendingRef.current = false;
      confirmedIssuedAccRef.current = mountAccUpper;
      lastAnnouncedAccountRef.current = mountAccUpper;
      updateConsumerBannerState(viewerKey, (prev) => ({
        ...prev,
        seenAccounts: [...prev.seenAccounts, mountAccUpper],
      }));
    } else if (isRealIssuedAccountNumber(currentUser.linkedAccountNumber)) {
      const mountAccUpper = String(currentUser.linkedAccountNumber).replace(/^#/, '').trim().toUpperCase();
      wasAccountPendingRef.current = false;
      confirmedIssuedAccRef.current = mountAccUpper;
      lastAnnouncedAccountRef.current = mountAccUpper;
      updateConsumerBannerState(viewerKey, (prev) => ({
        ...prev,
        seenAccounts: [...prev.seenAccounts, mountAccUpper],
      }));
    } else if (persisted.seenAccounts.length > 0) {
      lastAnnouncedAccountRef.current = persisted.seenAccounts[persisted.seenAccounts.length - 1];
    }

    // Seed baseline live-notification keys from already persisted local notifications, advisories,
    // installation statuses, and report replies so WS/sync replays never pop existing items as new.
    const existingBaselineNotifs = getConsumerNotificationsFromLocal(matchedOnMount || initialRec);
    const existingBaselineAnns = mockDb.getAnnouncements();
    const existingBaselineInsts = filterInstallationRequestsForConsumer(
      matchedOnMount || initialRec,
      mockDb.getInstallationRequests(),
      currentUser.email,
      currentUser.id
    );
    const existingBaselineReports = getConsumerReportsFromLocal(matchedOnMount || initialRec);
    const baselineKeysToSeed: string[] = [];
    existingBaselineNotifs.forEach((n) => {
      baselineKeysToSeed.push(getNotificationSemanticKey(n));
      if (inferNotificationType(n) === 'announcement' && n.title) {
        baselineKeysToSeed.push(`ann:${String(n.title).trim().toLowerCase()}`);
      }
    });
    existingBaselineAnns.forEach((a) => {
      if (a.id) baselineKeysToSeed.push(`ann:${a.id}`);
      if (a.title) baselineKeysToSeed.push(`ann:${String(a.title).trim().toLowerCase()}`);
    });
    existingBaselineInsts.forEach((inst) => {
      if (inst.status) {
        baselineKeysToSeed.push(`inst:${inst.applicationNumber || inst.id || ''}::${inst.status}`);
      }
    });
    existingBaselineReports.forEach((rep) => {
      const adminReplies = (rep.replies || []).filter((m) => m.senderRole === 'admin');
      adminReplies.forEach((m) => {
        baselineKeysToSeed.push(`rep:${rep.id || rep.ticketNumber || ''}::${m.id || ''}`);
      });
    });
    baselineKeysToSeed.forEach((k) => seenLiveNotifKeysRef.current.add(k));

    loadConsumerInfo();

    // 0. Live Cloud Firestore Push Subscription for instant cross-device ID confirmation & bill updates
    const cleanupFirestoreIdentity = subscribeToConsumerIdentityInFirestore(
      {
        userId: currentUser.id,
        email: currentUser.email,
        accountNumber: matchedOnMount?.accountNumber || currentUser.linkedAccountNumber,
        name: currentUser.name,
      },
      (resolved) => {
        if (resolved.notifications && resolved.notifications.length > 0) {
          mockDb.mergeExternalNotifications(resolved.notifications);
        }
        if (resolved.isIssued && resolved.consumer && isConsumerRecordIssued(resolved.consumer)) {
          const prevAcc = (consumerRecordRef.current?.accountNumber || '').trim().toUpperCase();
          const nextAcc = resolved.consumer.accountNumber.trim().toUpperCase();
          const wasUnissued = wasAccountPendingRef.current === true && !isConsumerRecordIssued(consumerRecordRef.current);
          const isAccChanged = Boolean(prevAcc && !prevAcc.startsWith('PENDING') && prevAcc !== nextAcc);
          const issuanceNotif = resolved.notifications?.find(
            (n) =>
              n.type === 'account_issue' &&
              !(n.title || '').toLowerCase().includes('registration application submitted')
          );
          if (wasUnissued || isAccChanged) {
            applyAutomaticIdConfirmation(resolved.consumer, issuanceNotif, isAccChanged, true);
          } else {
            applyAutomaticIdConfirmation(resolved.consumer, issuanceNotif, false, false);
            loadConsumerInfo(true);
          }
        }
      },
      (fsAccReadings) => {
        hasCompletedFirestoreReadingsSyncRef.current = true;
        if (Array.isArray(fsAccReadings) && fsAccReadings.length > 0) {
          mockDb.mergeExternalReadings(fsAccReadings);
          loadConsumerInfo(true);
        }
      }
    );

    // 1. Instantaneous reactive sync with minimal 40ms debounce (ignores notification-only writes to prevent feedback loops)
    const handleDbUpdate = (e: Event) => {
      const changedKey = (e as CustomEvent)?.detail?.key as string | undefined;
      if (changedKey === 'twd_live_v4_audit') return;
      const freshNotifs = getConsumerNotificationsFromLocal();
      if (JSON.stringify(notifsRef.current) !== JSON.stringify(freshNotifs)) {
        notifsRef.current = freshNotifs;
        setNotifications(freshNotifs);
      }
      if (changedKey === 'twd_live_v4_notifications') {
        return;
      }
      setReports(getConsumerReportsFromLocal());
      if (debounceDbUpdateRef.current) clearTimeout(debounceDbUpdateRef.current);
      debounceDbUpdateRef.current = setTimeout(() => {
        loadConsumerInfo(true);
      }, 300);
    };
    window.addEventListener('twd_database_updated', handleDbUpdate);

    // 2. Cross-tab synchronization when Admin modifies data in another browser tab
    const handleStorage = (e: StorageEvent) => {
      if (
        e.key === 'twd_live_v4_audit' ||
        (e.key === 'twd_sync_ping' && (e.newValue || '').endsWith('_twd_live_v4_audit'))
      ) {
        return;
      }
      if (
        e.key === 'twd_live_v4_notifications' ||
        (e.key === 'twd_sync_ping' && (e.newValue || '').endsWith('_twd_live_v4_notifications'))
      ) {
        const freshNotifs = getConsumerNotificationsFromLocal();
        if (JSON.stringify(notifsRef.current) !== JSON.stringify(freshNotifs)) {
          notifsRef.current = freshNotifs;
          setNotifications(freshNotifs);
        }
        return;
      }
      if (e.key?.startsWith('twd_') || e.key === 'twd_sync_ping') {
        setReports(getConsumerReportsFromLocal());
        const freshNotifs = getConsumerNotificationsFromLocal();
        if (JSON.stringify(notifsRef.current) !== JSON.stringify(freshNotifs)) {
          notifsRef.current = freshNotifs;
          setNotifications(freshNotifs);
        }
        if (debounceDbUpdateRef.current) clearTimeout(debounceDbUpdateRef.current);
        debounceDbUpdateRef.current = setTimeout(() => {
          loadConsumerInfo(true);
        }, 300);
      }
    };
    window.addEventListener('storage', handleStorage);

    // 3. Tariff rate update listener for instant price hike propagation
    const handleTariffUpdated = () => {
      setActiveTariff(getActiveTariffConfig());
      loadConsumerInfo(true);
    };
    window.addEventListener('twd_tariff_updated', handleTariffUpdated);

    // 4. Dedicated Live WebSocket + BroadcastChannel Stream for 0ms ID confirmation, bill issuance, payment clearance & report replies
    const cleanupWs = initRealtimeSocket((data) => {
      if (
        data.type === 'CONSUMER_IDS_ISSUED' ||
        data.type === 'CONSUMER_ACTIVATED_FOR_READER' ||
        data.type === 'CONSUMER_UPDATED'
      ) {
        const payload = data.payload;
        if (doesPayloadBelongToCurrentUser(payload)) {
          const incomingConsumer = payload?.consumer;
          if (incomingConsumer && isConsumerRecordIssued(incomingConsumer)) {
            const prevAcc = (consumerRecordRef.current?.accountNumber || '').replace(/^#/, '').trim().toUpperCase();
            const nextAcc = incomingConsumer.accountNumber.replace(/^#/, '').trim().toUpperCase();
            const wasUnissued = !isConsumerRecordIssued(consumerRecordRef.current);
            const isAccChanged = Boolean(prevAcc && prevAcc !== nextAcc);
            const shouldTriggerBanner =
              data.type === 'CONSUMER_IDS_ISSUED' ||
              data.type === 'CONSUMER_ACTIVATED_FOR_READER' ||
              wasUnissued ||
              isAccChanged;
            applyAutomaticIdConfirmation(
              incomingConsumer,
              payload?.notification,
              Boolean(payload?.isUpdate) || isAccChanged,
              shouldTriggerBanner
            );
            return;
          }
        }
        loadConsumerInfo(true);
      } else if (data.type === 'CONSUMER_NOTIFICATION_CREATED') {
        const notif = data.payload?.notification;
        if (notif && doesPayloadBelongToCurrentUser(notif)) {
          const notifSemKey = getNotificationSemanticKey(notif);
          const effType = inferNotificationType(notif);
          const pairedKeys: string[] = [notifSemKey];
          if (effType === 'installation' && notif.installationStatus) {
            pairedKeys.push(`inst:${notif.applicationNumber || notif.installationRequestId || ''}::${notif.installationStatus}`);
          }
          if (effType === 'announcement' && notif.title) {
            pairedKeys.push(`ann:${String(notif.title).trim().toLowerCase()}`);
          }
          const alreadyHad =
            notifsRef.current.some(existing => existing.id === notif.id || getNotificationSemanticKey(existing) === notifSemKey) ||
            pairedKeys.some((k) => seenLiveNotifKeysRef.current.has(k)) ||
            Boolean(notif.read) ||
            isNotificationReadPersistently(notif);
          mockDb.mergeExternalNotifications([notif]);
          const refreshedNotifs = getConsumerNotificationsFromLocal();
          if (JSON.stringify(notifsRef.current) !== JSON.stringify(refreshedNotifs)) {
            notifsRef.current = refreshedNotifs;
            setNotifications(refreshedNotifs);
          }
          if (!alreadyHad) {
            pairedKeys.forEach((k) => seenLiveNotifKeysRef.current.add(k));
            updateConsumerBannerState(viewerKey, (prev) => ({
              ...prev,
              seenLiveNotifs: [...prev.seenLiveNotifs, ...pairedKeys],
            }));
            if (effType === 'meter_status') {
              const statusNorm = normalizeMeterStatus(notif.meterStatus);
              const statusText = formatMeterStatusLabel(statusNorm);
              if (statusNorm === 'active') {
                toast.success(
                  'Water Meter Status Update',
                  `Your water meter status has been updated to ${statusText}. Check your Notification Center for details.`,
                  undefined,
                  { sessionDedupeKey: notifSemKey }
                );
              } else {
                toast.warning(
                  'Important Notice Regarding Your Water Meter',
                  `Your water meter status has been marked as ${statusText}. Open your Notification Center for full details.`,
                  undefined,
                  { sessionDedupeKey: notifSemKey }
                );
              }
            } else if (effType === 'installation') {
              const instSessionKey = pairedKeys[1] || notifSemKey;
              toast.info(
                notif.title || 'Water Meter Installation Update',
                'A new update on your water meter installation request is available in your Notification Center.',
                undefined,
                { sessionDedupeKey: instSessionKey }
              );
            }
          }
        }
      } else if (
        data.type === 'INSTALLATION_REQUEST_UPDATED' ||
        data.type === 'INSTALLATION_REQUEST_SUBMITTED'
      ) {
        const payload = data.payload;
        const incomingReq = payload?.request as WaterMeterInstallationRequest | undefined;
        const priorInst = incomingReq
          ? installationsRef.current.find(
              (r) =>
                (incomingReq.id && r.id === incomingReq.id) ||
                (incomingReq.applicationNumber && r.applicationNumber === incomingReq.applicationNumber)
            )
          : undefined;
        const prevStatusBeforeMerge = priorInst?.status;

        if (incomingReq) {
          mockDb.mergeExternalInstallations([incomingReq]);
        }
        const belongsToMe =
          doesPayloadBelongToCurrentUser(payload) ||
          (incomingReq && doesPayloadBelongToCurrentUser(incomingReq)) ||
          (payload?.notification && doesPayloadBelongToCurrentUser(payload.notification));
        if (payload?.notification && belongsToMe) {
          mockDb.mergeExternalNotifications([payload.notification]);
        }
        if (belongsToMe) {
          const refreshedInst = filterInstallationRequestsForConsumer(
            consumerRecordRef.current,
            mockDb.getInstallationRequests(),
            currentUser.email,
            currentUser.id
          );
          installationsRef.current = refreshedInst;
          setInstallationRequests(refreshedInst);
          const refreshedNotifs = getConsumerNotificationsFromLocal();
          notifsRef.current = refreshedNotifs;
          setNotifications(refreshedNotifs);

          const effectiveReq = incomingReq || refreshedInst[0];
          const effectiveStatus = incomingReq?.status || payload?.status || effectiveReq?.status;
          if (data.type === 'INSTALLATION_REQUEST_UPDATED' && effectiveStatus) {
            if (payload?.consumer && isConsumerRecordIssued(payload.consumer)) {
              applyAutomaticIdConfirmation(payload.consumer, payload?.notification, false, true);
              return;
            }
            const instKey = `inst:${effectiveReq?.applicationNumber || effectiveReq?.id || ''}::${effectiveStatus}`;
            const pairedNotifSemKey = payload?.notification
              ? getNotificationSemanticKey(payload.notification)
              : '';
            const statusUnchanged = Boolean(prevStatusBeforeMerge && prevStatusBeforeMerge === effectiveStatus);
            const notifAlreadyRead = payload?.notification && (payload.notification.read || isNotificationReadPersistently(payload.notification));
            const alreadyHandled =
              statusUnchanged ||
              seenLiveNotifKeysRef.current.has(instKey) ||
              (pairedNotifSemKey && seenLiveNotifKeysRef.current.has(pairedNotifSemKey)) ||
              notifAlreadyRead;

            if (!alreadyHandled) {
              const keysToRecord = pairedNotifSemKey ? [instKey, pairedNotifSemKey] : [instKey];
              keysToRecord.forEach((k) => seenLiveNotifKeysRef.current.add(k));
              updateConsumerBannerState(viewerKey, (prev) => ({
                ...prev,
                seenLiveNotifs: [...prev.seenLiveNotifs, ...keysToRecord],
              }));
              if (effectiveStatus === 'Installed') {
                toast.success(
                  'Your Water Meter Has Been Installed!',
                  `Application ${effectiveReq?.applicationNumber || payload?.applicationNumber || ''} is now awaiting administrative validation. Please wait while we update your account and issue your official Account & Meter Tag Numbers.`,
                  undefined,
                  { sessionDedupeKey: instKey }
                );
              } else {
                toast.info(
                  `Installation Update — ${effectiveStatus}`,
                  `Application ${effectiveReq?.applicationNumber || payload?.applicationNumber || ''} status updated to ${effectiveStatus}.`,
                  undefined,
                  { sessionDedupeKey: instKey }
                );
              }
            }
          }
        }
        loadConsumerInfo(true);
      } else if (data.type === 'METER_STATUS_UPDATED') {
        const payload = data.payload;
        const notif = payload?.notification;
        const belongsToMe =
          doesPayloadBelongToCurrentUser(payload) ||
          (notif && doesPayloadBelongToCurrentUser(notif));
        if (belongsToMe && notif) {
          const notifSemKey = getNotificationSemanticKey(notif);
          const alreadyHad =
            notifsRef.current.some(existing => existing.id === notif.id || getNotificationSemanticKey(existing) === notifSemKey) ||
            seenLiveNotifKeysRef.current.has(notifSemKey) ||
            Boolean(notif.read) ||
            isNotificationReadPersistently(notif);
          mockDb.mergeExternalNotifications([notif]);
          const refreshedNotifs = getConsumerNotificationsFromLocal();
          if (JSON.stringify(notifsRef.current) !== JSON.stringify(refreshedNotifs)) {
            notifsRef.current = refreshedNotifs;
            setNotifications(refreshedNotifs);
          }
          if (!alreadyHad) {
            seenLiveNotifKeysRef.current.add(notifSemKey);
            updateConsumerBannerState(viewerKey, (prev) => ({
              ...prev,
              seenLiveNotifs: [...prev.seenLiveNotifs, notifSemKey],
            }));
            const statusNorm = normalizeMeterStatus(notif.meterStatus || payload?.newStatus);
            const statusText = formatMeterStatusLabel(statusNorm);
            if (statusNorm === 'active') {
              toast.success(
                'Water Meter Status Update',
                `Your water meter status has been updated to ${statusText}. Check your Notification Center for details.`,
                undefined,
                { sessionDedupeKey: notifSemKey }
              );
            } else {
              toast.warning(
                'Important Notice Regarding Your Water Meter',
                `Your water meter status has been marked as ${statusText}. Open your Notification Center for full details.`,
                undefined,
                { sessionDedupeKey: notifSemKey }
              );
            }
          }
        }
      } else if (
        data.type === 'CONSUMER_REPORT_REPLY' ||
        data.type === 'ADMIN_REPLIED_TO_REPORT' ||
        data.type === 'consumer:report:replied'
      ) {
        const payload = data.payload;
        const belongsToMe =
          doesPayloadBelongToCurrentUser(payload) ||
          doesPayloadBelongToCurrentUser(payload?.report) ||
          doesPayloadBelongToCurrentUser(payload?.notification);
        const repId = payload?.report?.id || payload?.ticketNumber || payload?.reportId || '';
        const replyId = payload?.reply?.id || payload?.replyId || (payload?.notification ? getNotificationSemanticKey(payload.notification) : '') || (payload?.message || '').slice(0, 60);
        const existingLocalReport = repId
          ? getConsumerReportsFromLocal().find((r) => r.id === repId || r.ticketNumber === repId)
          : undefined;
        const replyAlreadyPresent = Boolean(
          payload?.reply?.id &&
            existingLocalReport?.replies?.some((m) => m.id === payload.reply.id)
        );

        if (payload?.report) {
          mockDb.mergeExternalReports([payload.report]);
        }
        if (payload?.notification && belongsToMe) {
          mockDb.mergeExternalNotifications([payload.notification]);
        }
        if (belongsToMe) {
          setReports(getConsumerReportsFromLocal());
          const refreshedNotifs = getConsumerNotificationsFromLocal();
          notifsRef.current = refreshedNotifs;
          setNotifications(refreshedNotifs);

          const replyDedupeKey = `rep:${repId}::${replyId}`;
          const notifSemKey = payload?.notification ? getNotificationSemanticKey(payload.notification) : '';
          const notifAlreadyRead = Boolean(payload?.notification && (payload.notification.read || isNotificationReadPersistently(payload.notification)));
          if (
            !replyAlreadyPresent &&
            !seenLiveNotifKeysRef.current.has(replyDedupeKey) &&
            (!notifSemKey || !seenLiveNotifKeysRef.current.has(notifSemKey)) &&
            !notifAlreadyRead
          ) {
            const keysToSave = notifSemKey ? [replyDedupeKey, notifSemKey] : [replyDedupeKey];
            keysToSave.forEach((k) => seenLiveNotifKeysRef.current.add(k));
            updateConsumerBannerState(viewerKey, (prev) => ({
              ...prev,
              seenLiveNotifs: [...prev.seenLiveNotifs, ...keysToSave],
            }));
            toast.info(
              'New Administrative Reply',
              payload?.message || 'The water district desk replied to your report.',
              undefined,
              { sessionDedupeKey: replyDedupeKey }
            );
          }
        }
        syncConsumerReportsAndNotifications(true);
      } else if (data.type === 'ANNOUNCEMENT_PUBLISHED') {
        const ann = data.payload?.announcement;
        if (ann && !isTransactionalPaymentOrReceiptItem(ann)) {
          const cleanAnnTitle = String(ann.title || '').trim().toLowerCase();
          const existedBefore = announcementsRef.current.some(
            (existing) =>
              (ann.id && existing.id === ann.id) ||
              (cleanAnnTitle && String(existing.title || '').trim().toLowerCase() === cleanAnnTitle)
          );
          const merged = mockDb.mergeExternalAnnouncements([ann]);
          announcementsRef.current = merged;
          setAnnouncements(merged);
          const annIdKey = ann.id ? `ann:${ann.id}` : '';
          const annTitleKey = cleanAnnTitle ? `ann:${cleanAnnTitle}` : '';
          const annKey = annIdKey || annTitleKey || `ann:${Date.now()}`;
          if (
            !existedBefore &&
            (!annIdKey || !seenLiveNotifKeysRef.current.has(annIdKey)) &&
            (!annTitleKey || !seenLiveNotifKeysRef.current.has(annTitleKey))
          ) {
            if (annIdKey) seenLiveNotifKeysRef.current.add(annIdKey);
            if (annTitleKey) seenLiveNotifKeysRef.current.add(annTitleKey);
            updateConsumerBannerState(viewerKey, (prev) => ({
              ...prev,
              seenLiveNotifs: [
                ...prev.seenLiveNotifs,
                ...(annIdKey ? [annIdKey] : []),
                ...(annTitleKey ? [annTitleKey] : []),
              ],
            }));
            toast.info(
              'Official District Advisory',
              ann.title || 'A new water district advisory has been posted.',
              undefined,
              { sessionDedupeKey: annKey }
            );
          }
        }
        loadConsumerInfo(true);
      } else if (data.type === 'ANNOUNCEMENT_UPDATED' || data.type === 'ANNOUNCEMENT_DELETED') {
        if (data.type === 'ANNOUNCEMENT_DELETED' && data.payload?.id) {
          mockDb.deleteAnnouncement(data.payload.id);
        } else if (data.payload?.announcement) {
          mockDb.mergeExternalAnnouncements([data.payload.announcement]);
        }
        loadConsumerInfo(true);
      } else if (data.type === 'tariff:updated') {
        if (data.payload?.config && isOfficialBaselineSchemaConfig(data.payload.config)) {
          saveActiveTariffConfig(sanitizeWaterTariffConfig(data.payload.config));
        }
        setActiveTariff(getActiveTariffConfig());
        loadConsumerInfo(true);
      } else if (
        data.type === 'CONSUMER_REPORT_UPDATED' ||
        data.type === 'REPORT_STATUS_CHANGED' ||
        data.type === 'CONSUMER_REPORT_CREATED' ||
        data.type === 'consumer:report:created' ||
        data.type === 'CONSUMER_REPLIED_TO_REPORT'
      ) {
        if (data.payload?.report) {
          mockDb.mergeExternalReports([data.payload.report]);
          setReports(getConsumerReportsFromLocal());
        }
        syncConsumerReportsAndNotifications(true);
      } else if (
        data.type === 'READING_APPROVED_BILL_ISSUED' ||
        data.type === 'bill:issued' ||
        data.type === 'BILLING_ISSUED'
      ) {
        const payload = data.payload;
        const incomingBills = Array.isArray(payload?.readings)
          ? payload.readings
          : payload?.reading
            ? [payload.reading]
            : [];
        const preExistingById = new Map(readingsRef.current.map((r) => [r.id, r]));
        if (incomingBills.length > 0) {
          mockDb.mergeExternalReadings(incomingBills);
        }
        const belongsToMe =
          doesPayloadBelongToCurrentUser(payload) ||
          incomingBills.some((b: any) => doesPayloadBelongToCurrentUser(b));
        if (payload?.notification && belongsToMe) {
          mockDb.mergeExternalNotifications([payload.notification]);
          const refreshedNotifs = getConsumerNotificationsFromLocal();
          notifsRef.current = refreshedNotifs;
          setNotifications(refreshedNotifs);
        }
        if (belongsToMe && incomingBills.length > 0) {
          const toToast: MeterReading[] = [];
          const newSeenIds: string[] = [];
          incomingBills.forEach((rawBill: any) => {
            const bill = rawBill as MeterReading;
            const prevLocal = preExistingById.get(bill.id);
            const wasAlreadyIssuedLocal = Boolean(prevLocal && isOfficialBillIssued(prevLocal));
            const billToastKey = `bill-toast:${bill.id}`;
            if (
              !wasAlreadyIssuedLocal &&
              !announcedIssuedBillIdsRef.current.has(bill.id) &&
              !seenLiveNotifKeysRef.current.has(billToastKey) &&
              !isBillNotificationAlreadyRead(bill)
            ) {
              announcedIssuedBillIdsRef.current.add(bill.id);
              seenLiveNotifKeysRef.current.add(billToastKey);
              dismissedSpotlightIdsRef.current.delete(bill.id);
              newSeenIds.push(bill.id);
              toToast.push(bill);
            }
          });
          if (newSeenIds.length > 0) {
            updateConsumerBannerState(viewerKey, (prev) => ({
              ...prev,
              seenBills: [...prev.seenBills, ...newSeenIds],
              seenLiveNotifs: [...prev.seenLiveNotifs, ...newSeenIds.map(id => `bill-toast:${id}`)],
              dismissedSpotlights: prev.dismissedSpotlights.filter((id) => !newSeenIds.includes(id)),
            }));
          }
          if (toToast.length > 0) {
            const primary = toToast[0];
            setSpotlightReading(primary);
            if (toToast.length === 1) {
              toast.info(
                `Water Bill Issued — ${primary.billingPeriod}`,
                `Meter reading: ${primary.consumption} m³ (Dial: ${formatOdometerReading(primary.currentReading)}). Total Due: ₱${calculateCostOf(primary, consumerRecordRef.current?.consumerType).toFixed(2)}.`,
                6500,
                { sessionDedupeKey: `consumer-bill-issued:${primary.id}` }
              );
            } else {
              const totalDue = toToast.reduce(
                (sum, b) => sum + calculateCostOf(b, consumerRecordRef.current?.consumerType),
                0
              );
              const batchKey = toToast.map((b) => b.id).sort().slice(0, 6).join(',');
              toast.info(
                `${toToast.length} New Water Bills Issued`,
                `Latest period: ${primary.billingPeriod}. Combined amount due: ₱${totalDue.toFixed(2)}.`,
                6500,
                { sessionDedupeKey: `consumer-bill-issued:${batchKey}` }
              );
            }
          }
        }
        loadConsumerInfo(true);
      } else if (
        data.type === 'PAYMENT_RECORDED' ||
        data.type === 'payment:recorded'
      ) {
        const payload = data.payload;
        const incomingPaid = Array.isArray(payload?.readings)
          ? payload.readings
          : payload?.reading
            ? [payload.reading]
            : [];
        if (incomingPaid.length > 0) {
          mockDb.mergeExternalReadings(incomingPaid);
        }
        const belongsToMe =
          doesPayloadBelongToCurrentUser(payload) ||
          incomingPaid.some((b: any) => doesPayloadBelongToCurrentUser(b));
        if (payload?.consumer && belongsToMe) {
          const incAccNorm = String(payload.consumer.accountNumber || '').replace(/^#/, '').trim().toUpperCase();
          const allLocalConsumers = mockDb.getConsumers();
          const cIdx = allLocalConsumers.findIndex(
            c =>
              (incAccNorm &&
                String(c.accountNumber || '').replace(/^#/, '').trim().toUpperCase() === incAccNorm) ||
              (payload.consumer.id && c.id === payload.consumer.id)
          );
          if (cIdx >= 0) {
            const mergedConsumer: Consumer = { ...allLocalConsumers[cIdx], ...payload.consumer };
            allLocalConsumers[cIdx] = mergedConsumer;
            mockDb.saveConsumers(allLocalConsumers);
            consumerRecordRef.current = mergedConsumer;
            setConsumerRecord(mergedConsumer);
          } else if (consumerRecordRef.current) {
            const mergedConsumer: Consumer = { ...consumerRecordRef.current, ...payload.consumer };
            consumerRecordRef.current = mergedConsumer;
            setConsumerRecord(mergedConsumer);
          }
        }
        if (payload?.notification && belongsToMe) {
          mockDb.mergeExternalNotifications([payload.notification]);
          const refreshedNotifs = getConsumerNotificationsFromLocal();
          notifsRef.current = refreshedNotifs;
          setNotifications(refreshedNotifs);
        }
        if (belongsToMe) {
          // Bypass 12s billings throttle so multi-bill settlements reflect immediately
          lastBillingsSyncRef.current = 0;

          const primaryBill = incomingPaid[0] as MeterReading | undefined;
          if (primaryBill) {
            announcedIssuedBillIdsRef.current.add(primaryBill.id);
            if (!dismissedSpotlightIdsRef.current.has(primaryBill.id)) {
              setSpotlightReading(primaryBill);
            }
            setReceiptDetailModal(prev => (prev && prev.id === primaryBill.id ? primaryBill : prev));
            setBillDetailsReading(prev => (prev && prev.id === primaryBill.id ? primaryBill : prev));
          }

          // If Admin Cashier just cleared the bill currently open in UploadReceiptModal, close the modal to prevent duplicate submission
          const clearedIds = new Set(
            incomingPaid
              .filter((b: any) => getCanonicalBillSettlement(b, consumerRecordRef.current?.consumerType).isPaid)
              .map((b: any) => String(b.id))
          );
          const accountNowFullyCleared = Number(payload?.remainingBalance ?? payload?.consumer?.outstandingBalance ?? 1) <= 0.01;
          if (accountNowFullyCleared || clearedIds.size > 0) {
            setUploadReceiptReading(prevTarget => {
              if (accountNowFullyCleared || (prevTarget && clearedIds.has(String(prevTarget.id)))) {
                setIsUploadReceiptOpen(false);
                return null;
              }
              return prevTarget;
            });
          }

          const st = primaryBill
            ? getCanonicalBillSettlement(primaryBill, consumerRecordRef.current?.consumerType)
            : null;
          const isPartial = st ? st.isPartial : (payload?.remainingBalance || 0) > 0;
          const paidAmtVal = payload?.amountPaid ?? st?.paidAmount ?? primaryBill?.paidAmount ?? 0;
          const refVal = payload?.orNumber || primaryBill?.orNumber || 'OR-ISSUED';
          const payKey = buildPaymentBannerKey(primaryBill?.id || payload?.billingPeriod, paidAmtVal, refVal);
          if (!seenPaymentKeysRef.current.has(payKey) && !isPaymentNotificationAlreadyRead(primaryBill, refVal)) {
            seenPaymentKeysRef.current.add(payKey);
            updateConsumerBannerState(viewerKey, (prev) => ({
              ...prev,
              seenPayments: [...prev.seenPayments, payKey],
            }));
            setPaymentConfirmationToast({
              period: primaryBill?.billingPeriod || payload?.billingPeriod || 'Water Bill',
              amount: paidAmtVal,
              remaining: st ? st.remainingBalance : (payload?.remainingBalance ?? primaryBill?.remainingBalance ?? 0),
              isPartial,
              reference: refVal,
              date: payload?.paymentDate || primaryBill?.paymentDate || new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
            });
          }
        }
        loadConsumerInfo(true);
      }
    });

    // 5a. Lightweight background live sync for Reports, Replies, Billings & Notifications (throttled to avoid HTTP 429)
    const reportSyncInterval = setInterval(() => {
      if (typeof document !== 'undefined' && !document.hidden) {
        syncConsumerReportsAndNotifications(true);
      }
    }, 12000);

    // 5b. Full consumer account & billing sync every 15 seconds (instant updates already arrive via WS & Firestore)
    const interval = setInterval(() => {
      if (typeof document !== 'undefined' && !document.hidden) {
        loadConsumerInfo(true);
      }
    }, 15000);

    const handleVisibility = () => {
      if (typeof document !== 'undefined' && !document.hidden) {
        syncConsumerReportsAndNotifications(true);
        loadConsumerInfo(true);
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      window.removeEventListener('twd_database_updated', handleDbUpdate);
      window.removeEventListener('storage', handleStorage);
      window.removeEventListener('twd_tariff_updated', handleTariffUpdated);
      document.removeEventListener('visibilitychange', handleVisibility);
      clearInterval(reportSyncInterval);
      clearInterval(interval);
      cleanupFirestoreIdentity();
      cleanupWs();
      if (syncTimeoutRef.current) clearTimeout(syncTimeoutRef.current);
      if (debounceDbUpdateRef.current) clearTimeout(debounceDbUpdateRef.current);
    };
  }, [currentUser?.id, currentUser?.email]);

  // Populate profile edit fields when record is loaded or switched (never clobber active unsaved edits)
  useEffect(() => {
    if (!consumerRecord) return;
    const accKey = (consumerRecord.accountNumber || consumerRecord.id || '').trim().toUpperCase();
    const prevSeedAcc = lastProfileFormSeedRef.current.split('|')[0] || '';
    if (prevSeedAcc && prevSeedAcc !== accKey) {
      isProfileFormDirtyRef.current = false;
    }
    const profileSig = [
      accKey,
      consumerRecord.profileUpdatedAt || '',
      consumerRecord.name || '',
      consumerRecord.contactNumber || '',
      consumerRecord.email || '',
      consumerRecord.address || '',
      consumerRecord.sitioZone || '',
      consumerRecord.barangay || '',
      consumerRecord.householdInfo || '',
      consumerRecord.businessName || '',
      consumerRecord.businessType || '',
    ].join('|');

    if (!isProfileFormDirtyRef.current && lastProfileFormSeedRef.current !== profileSig) {
      lastProfileFormSeedRef.current = profileSig;
      setEditName(consumerRecord.name || '');
      setEditContact(consumerRecord.contactNumber || '');
      setEditEmail(consumerRecord.email || '');
      setEditAddress(consumerRecord.address || '');
      setEditSitioZone(consumerRecord.sitioZone || '');
      setEditBarangay(consumerRecord.barangay || '');
      setEditHouseholdInfo(consumerRecord.householdInfo || '');
      setEditBusinessName(consumerRecord.businessName || '');
      setEditBusinessType(consumerRecord.businessType || '');
      setPhoneValidationError(null);
    }
  }, [consumerRecord]);

  // Check Account Setup Pending Status (Awaiting Admin Account & Meter Issuance)
  const isAccountPending = !isConsumerRecordIssued(consumerRecord) && !isRealIssuedAccountNumber(currentUser.linkedAccountNumber);

  // Compute Account Metrics & Unbreakable Reading Basis (Previous -> Present -> Current)
  // These 3 reading indices are NEVER absent on an active consumer account:
  // - Previous Reading: baseline index from the prior cycle (never lost when new readings arrive)
  // - Present Reading: dial index recorded by the meter reader at inspection
  // - Current Reading: latest tracked dial index & net consumption (Present - Previous)
  const latestRead = (readings && readings.length > 0) ? readings[0] : null;
  const hasApprovedReading = Boolean(latestRead);
  const pendingInspectionRead = (allHistoryReadings || []).find(
    r => r.status === 'pending' || r.status === 'flagged_abnormal'
  ) || null;

  const latestOdo = latestRead ? resolveReadingOdometer(latestRead) : null;
  const prevReadingVal = latestOdo
    ? latestOdo.previousReading
    : normalizeOdometerReading(consumerRecord?.previousReading ?? 0);
  const presReadingVal = latestOdo ? latestOdo.presentReading : 0;
  const currReadingVal = latestOdo ? latestOdo.currentReading : prevReadingVal;
  const currentConsumptionVal = latestOdo ? latestOdo.consumption : 0;
  const isOdometerRollover = latestOdo ? latestOdo.rolledOver : false;

  // Official Billings & canonical delinquency summary (auto-clears ₱0.00 bills; requires genuine arrears for overdue/disconnection)
  const delinquencySummary = evaluateCanonicalAccountDelinquency<MeterReading>(
    readings,
    consumerRecord || {
      accountNumber: currentUser.linkedAccountNumber || '',
      meterNumber: '',
      name: currentUser.name,
    },
    consumerRecord?.consumerType || 'Residential'
  );
  const billedReadings = delinquencySummary.issuedBills;
  const latestBill = billedReadings.length > 0 ? billedReadings[0] : null;
  const accountBillIncMap = computeAccountBillIncrementalMap(
    billedReadings,
    consumerRecord?.accountNumber || currentUser.linkedAccountNumber || '',
    consumerRecord?.consumerType || 'Residential',
    consumerRecord?.meterNumber
  );

  // If no billing has been issued by Administration yet (or account is pending), current bill is 0.00
  const currentBillSettlement =
    consumerRecord && latestBill && !isAccountPending
      ? getCanonicalBillSettlement(latestBill, consumerRecord.consumerType)
      : null;
  const latestBillInc = latestBill ? accountBillIncMap.get(String(latestBill.id)) : undefined;
  const currentBillCycleGross = latestBillInc
    ? latestBillInc.ownCycleGross
    : currentBillSettlement
      ? Math.round((currentBillSettlement.basicCharge + currentBillSettlement.franchiseTax) * 100) / 100
      : 0;
  const currentBillAmount = latestBillInc
    ? latestBillInc.incrementalRemaining
    : currentBillSettlement
      ? currentBillSettlement.remainingBalance
      : 0;

  // Helper: Check if an issued bill has been cleared / settled in full (includes ₱0.00 zero-balance bills)
  const isConsumerBillCleared = (r: MeterReading): boolean => {
    if (r.status === 'cancelled') return false;
    return !getCanonicalBillSettlement(r, consumerRecord?.consumerType).hasOutstandingBalance;
  };

  // Unpaid/To-Settle vs Cleared (Billing History) Admin-issued bills
  const unpaidBills = delinquencySummary.unpaidBills;
  const paidBills = delinquencySummary.paidBills;
  const partialBills = delinquencySummary.partialBills;
  const unpaidFullBills = delinquencySummary.unpaidFullBills;
  const overdueBills = delinquencySummary.overdueBills;

  // Dynamic accurate outstanding sum across genuinely unsettled bills only
  const outstandingSum = delinquencySummary.outstandingBalance;

  const partialBalanceSum = Math.round(
    partialBills.reduce((acc, b) => {
      return acc + getCanonicalBillSettlement(b, consumerRecord?.consumerType).remainingBalance;
    }, 0) * 100
  ) / 100;

  // Guard Disconnection Notice display strictly against zero-balance while honoring Admin manual notices
  // and preserving clear visibility when an approved payment extension is active
  const isConsumerExtensionActive = checkConsumerExtensionActive(consumerRecord);
  const normalizedConsumerStatus = consumerRecord
    ? normalizeConsumerStatus(consumerRecord.status, consumerRecord.isDisconnected)
    : 'pending_approval';
  const liveDisplayBalance = billedReadings.length > 0 ? outstandingSum : 0;
  const isNoticeDerivedFromBills = Boolean(
    consumerRecord &&
      normalizedConsumerStatus !== 'disconnected' &&
      outstandingSum > 0.5 &&
      delinquencySummary.isGracePeriodNoticeEligible
  );
  const isAccountUnderNoticeStatus = Boolean(
    consumerRecord &&
      normalizedConsumerStatus !== 'disconnected' &&
      (isNoticeDerivedFromBills ||
        (normalizedConsumerStatus === 'Disconnection Notice' &&
          Boolean(consumerRecord.manualDisconnectionNotice)))
  );
  const hasApprovedExtensionUnderNotice = Boolean(
    consumerRecord &&
      normalizedConsumerStatus !== 'disconnected' &&
      isConsumerExtensionActive &&
      (isAccountUnderNoticeStatus || normalizedConsumerStatus === 'Disconnection Notice' || liveDisplayBalance > 0.5)
  );
  const hasActiveDisconnectionNotice = Boolean(
    isAccountUnderNoticeStatus && !isConsumerExtensionActive
  );

  // Trend vs Previous Month & Problem / Leak Detection (strictly resolve distinct prior billing cycle)
  const currentPeriodNormalized = latestRead ? (latestRead.billingPeriod || '').trim().toLowerCase() : '';
  const latestReadDateMs = latestRead?.readingDate ? new Date(latestRead.readingDate).getTime() : 0;

  const previousMonthRead = (readings || []).find(r => {
    if (!r || !latestRead || r.id === latestRead.id) return false;
    const rPeriod = (r.billingPeriod || '').trim().toLowerCase();
    if (rPeriod && currentPeriodNormalized && rPeriod === currentPeriodNormalized) return false;
    const rDateMs = r.readingDate ? new Date(r.readingDate).getTime() : 0;
    if (latestReadDateMs > 0 && rDateMs > 0 && rDateMs >= latestReadDateMs) return false;
    return true;
  }) || null;
  const prevMonthConsumptionVal = previousMonthRead ? resolveReadingOdometer(previousMonthRead).consumption : 0;
  const consumptionDiff = previousMonthRead ? currentConsumptionVal - prevMonthConsumptionVal : 0;
  const consumptionPercentChange = previousMonthRead && prevMonthConsumptionVal > 0
    ? ((consumptionDiff / prevMonthConsumptionVal) * 100).toFixed(1)
    : null;

  const isAbnormalSpike = Boolean(
    latestRead && (
      latestRead.status === 'flagged_abnormal' ||
      currentConsumptionVal >= 20 ||
      (previousMonthRead && prevMonthConsumptionVal >= 5 && consumptionDiff >= 12 && (consumptionDiff / prevMonthConsumptionVal) >= 0.4)
    )
  );

  // Chart Data preparation (chronological order)
  const chartReadings = [...readings].reverse().slice(-6); // last 6 verified readings in chronological order
  const chartBillings = [...billedReadings].reverse().slice(-6); // last 6 Admin-issued billings in chronological order

  // Unread notification count
  const unreadNotifCount = notifications.filter(n => !n.read).length;
  // Unread admin reply count on filed reports
  const unreadReportsCount = reports.filter(r => r.hasUnreadAdminReply).length;

  // Helper: Resolve an exact linked MeterReading for billing/payment/disconnection notifications
  const resolveNotificationLinkedReading = (notif?: ConsumerNotification | null): MeterReading | undefined => {
    if (!notif) return undefined;
    const effType = inferNotificationType(notif);
    if (effType === 'announcement' || effType === 'account_issue' || effType === 'installation' || effType === 'report' || isReportNotification(notif)) {
      return undefined;
    }
    const candidateBills = readings.filter(r => isOfficialBillIssued(r));
    if (notif.readingId) {
      const byId = candidateBills.find(r => r.id === notif.readingId) || readings.find(r => r.id === notif.readingId);
      if (byId) return byId;
    }
    if (notif.orNumber) {
      const targetOr = notif.orNumber.trim().toLowerCase();
      const byOr = candidateBills.find(
        r => (r.orNumber || r.paymentReference || '').trim().toLowerCase() === targetOr
      );
      if (byOr) return byOr;
    }
    if (notif.billingPeriod) {
      const targetBp = notif.billingPeriod.trim().toLowerCase();
      const byBp = candidateBills.find(r => (r.billingPeriod || '').trim().toLowerCase() === targetBp);
      if (byBp) return byBp;
    }
    const nTitle = (notif.title || '').toLowerCase();
    const nMsg = (notif.message || '').toLowerCase();
    return candidateBills.find(r => {
      const bp = (r.billingPeriod || '').trim().toLowerCase();
      return bp ? nTitle.includes(bp) || nMsg.includes(bp) : false;
    });
  };

  // Synchronize banner dismissal state whenever one or more notifications are marked as read
  const acknowledgeNotificationBanners = (notifsToAck: ConsumerNotification[]) => {
    if (!Array.isArray(notifsToAck) || notifsToAck.length === 0) return;
    markNotificationsReadPersistently(notifsToAck, notifications);
    const viewerKey = getViewerBannerStorageKey();
    const seenAccsToAdd: string[] = [];
    const seenBillsToAdd: string[] = [];
    const dismissedSpotsToAdd: string[] = [];
    const seenPaysToAdd: string[] = [];
    const seenLiveToAdd: string[] = [];

    for (const notif of notifsToAck) {
      if (!notif) continue;
      const sem = getNotificationSemanticKey(notif);
      seenLiveNotifKeysRef.current.add(sem);
      seenLiveToAdd.push(sem);

      const effType = inferNotificationType(notif);
      if (effType === 'account_issue') {
        const cleanAcc = String(notif.accountNumber || consumerRecord?.accountNumber || '').replace(/^#/, '').trim().toUpperCase();
        if (cleanAcc && !cleanAcc.startsWith('PENDING')) {
          lastAnnouncedAccountRef.current = cleanAcc;
          seenAccsToAdd.push(cleanAcc);
        }
        setIdConfirmedBanner(null);
      } else if (effType === 'payment' || effType === 'receipt_upload') {
        const linked = resolveNotificationLinkedReading(notif);
        if (linked) {
          const st = getCanonicalBillSettlement(linked, consumerRecord?.consumerType);
          const pk = buildPaymentBannerKey(linked.id, st.paidAmount || st.grossTotal, linked.orNumber || linked.paymentReference);
          seenPaymentKeysRef.current.add(pk);
          seenPaysToAdd.push(pk);
        }
        setPaymentConfirmationToast(null);
      } else if (effType === 'billing' || effType === 'balance' || effType === 'disconnection') {
        const linked = resolveNotificationLinkedReading(notif);
        const billId = notif.readingId || linked?.id;
        if (billId) {
          announcedIssuedBillIdsRef.current.add(billId);
          dismissedSpotlightIdsRef.current.add(billId);
          seenBillsToAdd.push(billId);
          dismissedSpotsToAdd.push(billId);
          setSpotlightReading((prev) => (prev && prev.id === billId ? null : prev));
          const titleLower = String(notif.title || '').toLowerCase();
          if (effType === 'disconnection' || titleLower.includes('overdue') || titleLower.includes('urgent')) {
            markOverdueBannerDismissedForBill(
              consumerRecord?.accountNumber || consumerRecord?.email || currentUser.email || 'anon',
              billId
            );
          }
        }
      }
    }

    updateConsumerBannerState(viewerKey, (prev) => ({
      ...prev,
      seenAccounts: [...prev.seenAccounts, ...seenAccsToAdd],
      seenBills: [...prev.seenBills, ...seenBillsToAdd],
      dismissedSpotlights: [...prev.dismissedSpotlights, ...dismissedSpotsToAdd],
      seenPayments: [...prev.seenPayments, ...seenPaysToAdd],
      seenLiveNotifs: [...prev.seenLiveNotifs, ...seenLiveToAdd],
    }));
  };

  // Action: Open Notification Detail Pop-Up Modal (marks notification as read and closes bell popover)
  const handleOpenNotificationDetailModal = (notif: ConsumerNotification) => {
    if (notif.id && !notif.id.startsWith('ADVISORY-PREVIEW-')) {
      acknowledgeNotificationBanners([notif]);
      if (!notif.read) {
        mockDb.markNotificationRead(notif.id);
        const targetSem = getNotificationSemanticKey(notif);
        const updated = notifications.map(n =>
          n.id === notif.id || getNotificationSemanticKey(n) === targetSem ? { ...n, read: true } : n
        );
        notifsRef.current = updated;
        setNotifications(updated);
      }
    }
    setShowNotifDropdown(false);
    setSelectedBellNotification({ ...notif, read: true });
  };

  // Action: Handle clicking a notification action to route accurately to the requested view (Reports & Inquiries ONLY for report replies)
  const handleNotificationClick = (
    notif: ConsumerNotification,
    targetPreference?: 'dashboard' | 'installation' | 'bills' | 'announcements' | 'profile' | 'reports'
  ) => {
    // 1. Mark as read in storage and state & silence recurring banners
    if (notif.id && !notif.id.startsWith('ADVISORY-PREVIEW-')) {
      acknowledgeNotificationBanners([notif]);
      if (!notif.read) {
        mockDb.markNotificationRead(notif.id);
        const targetSem = getNotificationSemanticKey(notif);
        const updated = notifications.map(n =>
          n.id === notif.id || getNotificationSemanticKey(n) === targetSem ? { ...n, read: true } : n
        );
        notifsRef.current = updated;
        setNotifications(updated);
      }
    }
    setShowNotifDropdown(false);
    setSelectedBellNotification(null);

    // STRICT RULE: Report / Concern Reply notifications MUST ONLY route to Reports & Inquiries (never Dashboard or Profile)
    if (isReportNotification(notif)) {
      const targetReport = resolveNotificationReportTarget(notif);
      if (targetReport) {
        setSelectedReportId(targetReport);
      }
      syncConsumerReportsAndNotifications(true);
      setActiveTab('reports');
      scrollMainToTop();
      return;
    }

    // Determine effective target for non-report notifications
    const effectiveNotifType = inferNotificationType(notif);
    const effectiveTarget: 'dashboard' | 'installation' | 'bills' | 'announcements' | 'profile' | 'reports' =
      targetPreference ||
      (effectiveNotifType === 'installation'
        ? 'installation'
        : effectiveNotifType === 'account_issue'
        ? 'profile'
        : effectiveNotifType === 'announcement'
        ? 'announcements'
        : effectiveNotifType === 'billing' || effectiveNotifType === 'balance'
        ? 'bills'
        : 'dashboard');

    if (effectiveTarget === 'installation') {
      setActiveTab('installation');
      scrollMainToTop();
      return;
    }

    if (effectiveTarget === 'profile') {
      setActiveTab('profile');
      scrollMainToTop();
      return;
    }

    if (effectiveTarget === 'announcements') {
      setActiveTab('notifications');
      setNotifFilter('announcement');
      scrollMainToTop();
      return;
    }

    if (effectiveTarget === 'reports') {
      const targetReport = resolveNotificationReportTarget(notif);
      if (targetReport) {
        setSelectedReportId(targetReport);
      }
      setActiveTab('reports');
      scrollMainToTop();
      return;
    }

    // Resolve matching Admin-billed reading for Dashboard or Bills navigation
    const candidateBills = readings.filter(r => isOfficialBillIssued(r));
    let matchedReading: MeterReading | undefined;
    if (notif.readingId) {
      matchedReading = candidateBills.find(r => r.id === notif.readingId);
    }
    if (!matchedReading && notif.billingPeriod) {
      matchedReading = candidateBills.find(r => (r.billingPeriod || '').toLowerCase() === (notif.billingPeriod || '').toLowerCase());
    }
    if (!matchedReading) {
      const nTitle = (notif.title || '').toLowerCase();
      const nMsg = (notif.message || '').toLowerCase();
      matchedReading = candidateBills.find(r => {
        const bp = (r.billingPeriod || '').toLowerCase();
        return bp ? (nTitle.includes(bp) || nMsg.includes(bp)) : false;
      });
    }
    if (!matchedReading && candidateBills.length > 0 && effectiveNotifType !== 'account_issue') {
      matchedReading = candidateBills[0];
    }

    if (matchedReading) {
      setSpotlightReading(matchedReading);
      setHighlightedReadingId(matchedReading.id);
    }

    // If clicked directly without explicit tab override and it's a paid or partial receipt notification, open receipt modal
    const matchedSt = matchedReading
      ? getCanonicalBillSettlement(matchedReading, consumerRecord?.consumerType)
      : null;
    if (
      !targetPreference &&
      effectiveNotifType === 'payment' &&
      matchedReading &&
      matchedSt &&
      (matchedSt.isPaid || matchedSt.isPartial)
    ) {
      setReceiptDetailModal(matchedReading);
      return;
    }

    if (effectiveTarget === 'bills') {
      setActiveTab('bills');
      if (matchedReading && matchedSt) {
        if (matchedSt.isPaid) {
          setConsumerBillingSection('history');
          setBillFilter('all');
        } else if (matchedSt.isPartial) {
          setConsumerBillingSection('billed');
          setBillFilter('partial');
        } else {
          setConsumerBillingSection('billed');
          setBillFilter('unpaid');
        }
      }
      scrollMainToTop();
    } else {
      setActiveTab('dashboard');
      scrollMainToTop();
    }
  };

  const handleMarkAllNotifsRead = () => {
    const unreadItems = notifications.filter(n => !n.read);
    const unreadIds = unreadItems.map(n => n.id);
    acknowledgeNotificationBanners(notifications);
    setIdConfirmedBanner(null);
    setSpotlightReading(null);
    setPaymentConfirmationToast(null);
    overdueBills.forEach((ob) => {
      markOverdueBannerDismissedForBill(
        consumerRecord?.accountNumber || consumerRecord?.email || currentUser.email || 'anon',
        ob.id
      );
    });
    mockDb.markAllNotificationsRead(unreadIds);
    const updatedNotifs = notifications.map(n => ({ ...n, read: true }));
    notifsRef.current = updatedNotifs;
    setNotifications(updatedNotifs);
    toast.success('Notifications Updated', 'All notifications have been marked as read.');
  };

  // Direct One-Click PDF Download Handler for My Usage
  const handleDirectDownloadUsagePdf = async () => {
    if (!consumerRecord || isDownloadingUsagePdf) return;
    setIsDownloadingUsagePdf(true);
    try {
      await downloadConsumerUsageReportPdf({
        consumer: consumerRecord,
        allHistoryReadings,
      });
      toast.success(
        'Usage Report Downloaded',
        `Downloaded Monthly Water Usage & Efficiency Report PDF for Account #${consumerRecord.accountNumber || 'Consumer'}.`
      );
    } catch (err) {
      console.error('Direct Usage PDF download error:', err);
      toast.error(
        'PDF Generation Failed',
        'Unable to generate the PDF report directly. Opening interactive report preview instead.'
      );
      setIsUsageReportModalOpen(true);
    } finally {
      setIsDownloadingUsagePdf(false);
    }
  };

  // Cashier Receipt Verification & Payment Trigger
  const handleStartPayment = (reading: MeterReading, _presetMode: 'full' | 'partial' = 'full') => {
    setUploadReceiptReading(reading);
    setIsUploadReceiptOpen(true);
  };

  const handleOpenSimulatedPayment = (
    reading: MeterReading, 
    _mode: 'full' | 'partial' = 'full',
    _tab: 'online' | 'receipt' = 'receipt'
  ) => {
    setUploadReceiptReading(reading);
    setIsUploadReceiptOpen(true);
  };

  // Normalize Philippine mobile number to standard 11-digit 09XXXXXXXXX format
  const normalizePhone11 = (raw?: string | null): string => {
    if (!raw) return '';
    let digits = String(raw).replace(/\D/g, '');
    if (digits.startsWith('63') && digits.length === 12) {
      digits = '0' + digits.slice(2);
    } else if (digits.length === 10 && digits.startsWith('9')) {
      digits = '0' + digits;
    }
    return digits;
  };

  // Validate 11-digit PH mobile number & check duplicates across all consumers, portal users, and field readers
  const validatePhoneInput = (
    rawPhone: string,
    allowUnchangedOrEmpty = false
  ): { valid: boolean; normalized: string; error: string | null } => {
    const trimmed = (rawPhone || '').trim();
    const existingTrimmed = String(consumerRecord?.contactNumber || '').trim();
    if (allowUnchangedOrEmpty) {
      if (!trimmed) {
        return { valid: true, normalized: '', error: null };
      }
      if (existingTrimmed && trimmed === existingTrimmed) {
        return { valid: true, normalized: trimmed, error: null };
      }
    }
    if (!trimmed) {
      return { valid: false, normalized: '', error: 'Mobile phone number is required.' };
    }
    const normalized = normalizePhone11(trimmed);
    if (!/^09\d{9}$/.test(normalized)) {
      return {
        valid: false,
        normalized,
        error: 'Enter a valid 11-digit Philippine mobile number starting with 09 (e.g. 09171234567).',
      };
    }

    const myAccount = (consumerRecord?.accountNumber || currentUser.linkedAccountNumber || '').trim().toUpperCase();
    const myUserId = (currentUser.id || consumerRecord?.linkedUserId || '').trim();
    const myEmail = (currentUser.email || consumerRecord?.email || '').trim().toLowerCase();

    // 1. Check Consumer records
    const duplicateConsumer = mockDb.getConsumers().find((c) => {
      const cPhone = normalizePhone11(c.contactNumber);
      if (!cPhone || cPhone !== normalized) return false;
      const cAcc = (c.accountNumber || '').trim().toUpperCase();
      const cUid = (c.linkedUserId || '').trim();
      const cEmail = (c.email || '').trim().toLowerCase();
      const isSelf =
        (myAccount && cAcc && myAccount === cAcc) ||
        (myUserId && cUid && myUserId === cUid) ||
        (myEmail && cEmail && myEmail === cEmail);
      return !isSelf;
    });
    if (duplicateConsumer) {
      return {
        valid: false,
        normalized,
        error: `Mobile number ${normalized} is already registered to another account. Duplicate phone numbers are not allowed.`,
      };
    }

    // 2. Check Portal User records
    const duplicateUser = mockDb.getUsers().find((u) => {
      const uPhone = normalizePhone11(u.contactNumber);
      if (!uPhone || uPhone !== normalized) return false;
      const uId = (u.id || '').trim();
      const uAcc = (u.linkedAccountNumber || '').trim().toUpperCase();
      const uEmail = (u.email || '').trim().toLowerCase();
      const isSelf =
        (myUserId && uId && myUserId === uId) ||
        (myAccount && uAcc && myAccount === uAcc) ||
        (myEmail && uEmail && myEmail === uEmail);
      return !isSelf;
    });
    if (duplicateUser) {
      return {
        valid: false,
        normalized,
        error: `Mobile number ${normalized} is already linked to another user account. Duplicate phone numbers are not allowed.`,
      };
    }

    // 3. Check Field Reader / Staff records
    const duplicateReader = mockDb.getReaders().find((r) => {
      const rPhone = normalizePhone11(r.contactNumber);
      if (!rPhone || rPhone !== normalized) return false;
      const rId = (r.id || '').trim();
      const rEmail = (r.email || '').trim().toLowerCase();
      const isSelf = (myUserId && rId && myUserId === rId) || (myEmail && rEmail && myEmail === rEmail);
      return !isSelf;
    });
    if (duplicateReader) {
      return {
        valid: false,
        normalized,
        error: `Mobile number ${normalized} is already registered to a district staff account. Duplicate phone numbers are not allowed.`,
      };
    }

    return { valid: true, normalized, error: null };
  };

  // Profile Update Handler (saves Name, Place/Address/Barangay/Sitio, and Contact across local, backend & Firestore)
  const handleUpdateProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!consumerRecord || isSavingProfile) return;

    const newName = editName.trim();
    const newAddress = editAddress.trim();
    if (!newName) {
      const msg = 'Full Legal Name cannot be empty.';
      setStatusMsg({ type: 'err', msg });
      toast.error('Name Required', msg);
      return;
    }
    if (!newAddress) {
      const msg = 'Service Address / Place cannot be empty.';
      setStatusMsg({ type: 'err', msg });
      toast.error('Address Required', msg);
      return;
    }

    const newEmail = (editEmail.trim() || consumerRecord.email || '').toLowerCase();
    const newBarangay = editBarangay.trim() || consumerRecord.barangay || 'Poblacion';
    const matchedBrg = mockDb.getBarangays().find(
      (b) => b.name.trim().toLowerCase() === newBarangay.toLowerCase()
    );
    const newBarangayId = matchedBrg?.id || consumerRecord.barangayId || 'BRG-01';
    const newSitioZone = editSitioZone.trim();

    // 1. Validate Phone Number only if modified to a new value (never block Name/Place edits on legacy/empty phone)
    const phoneCheck = validatePhoneInput(editContact, true);
    if (!phoneCheck.valid) {
      setPhoneValidationError(phoneCheck.error);
      setStatusMsg({ type: 'err', msg: phoneCheck.error || 'Invalid or duplicate phone number.' });
      toast.error('Phone Validation Failed', phoneCheck.error || 'Duplicate or invalid phone number.');
      return;
    }
    setPhoneValidationError(null);
    const normalizedPhone = phoneCheck.normalized;

    // 2. Check Duplicate Email across other users/consumers
    const myAccount = (consumerRecord.accountNumber || currentUser.linkedAccountNumber || '').trim().toUpperCase();
    const myUserId = (currentUser.id || consumerRecord.linkedUserId || '').trim();
    const prevEmail = (consumerRecord.email || currentUser.email || '').trim().toLowerCase();

    if (newEmail) {
      const emailTakenByUser = mockDb.getUsers().find((u) => {
        const uEmail = (u.email || '').trim().toLowerCase();
        if (!uEmail || uEmail !== newEmail) return false;
        const isSelf =
          (myUserId && u.id === myUserId) ||
          (myAccount && (u.linkedAccountNumber || '').trim().toUpperCase() === myAccount) ||
          (prevEmail && uEmail === prevEmail);
        return !isSelf;
      });
      if (emailTakenByUser) {
        const errText = `Email address ${newEmail} is already registered to another account.`;
        setStatusMsg({ type: 'err', msg: errText });
        toast.error('Duplicate Email Detected', errText);
        return;
      }
    }

    setIsSavingProfile(true);
    setProfileSavedNotice(null);
    try {
      const profileUpdatedAt = new Date().toISOString();
      const updatedFields: Partial<Consumer> = {
        name: newName,
        contactNumber: normalizedPhone,
        email: newEmail,
        address: newAddress,
        barangay: newBarangay,
        barangayId: newBarangayId,
        sitioZone: newSitioZone,
        householdInfo: editHouseholdInfo.trim(),
        businessName: editBusinessName.trim(),
        businessType: editBusinessType.trim(),
        profileUpdatedAt,
      };

      // 3. Validate & Persist on Backend Server first (checks global cross-device phone duplicates)
      const identifier =
        consumerRecord.accountNumber ||
        consumerRecord.linkedUserId ||
        currentUser.id ||
        consumerRecord.email ||
        newEmail;
      let updatedConsumerObj: Consumer = { ...consumerRecord, ...updatedFields };
      if (identifier) {
        const res = await safeBackendFetch(`/api/consumers/${encodeURIComponent(identifier)}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...updatedFields,
            linkedUserId: currentUser.id || consumerRecord.linkedUserId,
          }),
        });
        if (res && res.status === 404) {
          await safeBackendFetch('/api/consumers/reconcile', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-portal': 'consumer' },
            body: JSON.stringify({ consumers: [updatedConsumerObj] }),
          });
        } else if (res && !res.ok) {
          let serverErr = 'Could not save profile changes to server.';
          try {
            const payload = await res.json();
            if (payload?.message || payload?.error) serverErr = payload.message || payload.error;
          } catch {}
          if (res.status === 409 || res.status === 400) {
            setPhoneValidationError(serverErr);
          }
          setStatusMsg({ type: 'err', msg: serverErr });
          toast.error('Update Rejected', serverErr);
          return;
        } else if (res && res.ok) {
          try {
            const payload = await res.json();
            if (payload?.consumer) {
              updatedConsumerObj = { ...updatedConsumerObj, ...payload.consumer, ...updatedFields };
            }
          } catch {}
        }
      }

      // 4. Update Consumer Record in local store & ALL matching Firestore consumer docs
      const allConsumers = mockDb.getConsumers();
      let consumerMatched = false;
      const updatedConsumers = allConsumers.map((c) => {
        const isTarget =
          (myAccount && (c.accountNumber || '').trim().toUpperCase() === myAccount) ||
          (myUserId && c.linkedUserId && c.linkedUserId === myUserId) ||
          (prevEmail && c.email && c.email.trim().toLowerCase() === prevEmail);
        if (isTarget) {
          consumerMatched = true;
          updatedConsumerObj = { ...c, ...updatedConsumerObj, ...updatedFields };
          return updatedConsumerObj;
        }
        return c;
      });
      if (!consumerMatched) {
        updatedConsumers.unshift(updatedConsumerObj);
      }
      isProfileFormDirtyRef.current = false;
      lastProfileFormSeedRef.current = [
        (updatedConsumerObj.accountNumber || updatedConsumerObj.id || '').trim().toUpperCase(),
        profileUpdatedAt,
        updatedConsumerObj.name || '',
        updatedConsumerObj.contactNumber || '',
        updatedConsumerObj.email || '',
        updatedConsumerObj.address || '',
        updatedConsumerObj.sitioZone || '',
        updatedConsumerObj.barangay || '',
        updatedConsumerObj.householdInfo || '',
        updatedConsumerObj.businessName || '',
        updatedConsumerObj.businessType || '',
      ].join('|');

      mockDb.saveConsumers(updatedConsumers);
      setEditName(newName);
      setEditContact(normalizedPhone);
      setEditEmail(newEmail);
      setEditAddress(newAddress);
      setEditSitioZone(newSitioZone);
      setEditBarangay(newBarangay);
      setConsumerRecord(updatedConsumerObj);
      consumerRecordRef.current = updatedConsumerObj;

      const consumerDocIds = new Set<string>();
      if (updatedConsumerObj.accountNumber) consumerDocIds.add(updatedConsumerObj.accountNumber);
      if (updatedConsumerObj.linkedUserId) consumerDocIds.add(updatedConsumerObj.linkedUserId);
      if (currentUser.id) consumerDocIds.add(currentUser.id);
      if (updatedConsumerObj.id) consumerDocIds.add(updatedConsumerObj.id);
      if (newEmail) consumerDocIds.add(`email_${newEmail.replace(/[^a-zA-Z0-9_-]/g, '_')}`.slice(0, 120));
      if (prevEmail && prevEmail !== newEmail) {
        consumerDocIds.add(`email_${prevEmail.replace(/[^a-zA-Z0-9_-]/g, '_')}`.slice(0, 120));
      }
      consumerDocIds.forEach((docId) => {
        syncDocToFirestore(COLLECTIONS.CONSUMERS, docId, updatedConsumerObj, true).catch(() => {});
      });

      // 5. Synchronize matching Portal User record & Firestore
      let syncedUserObj: UserType | null = null;
      const allUsers = mockDb.getUsers().map((u) => {
        const isMe =
          (myUserId && u.id === myUserId) ||
          (myAccount && (u.linkedAccountNumber || '').trim().toUpperCase() === myAccount) ||
          (prevEmail && u.email && u.email.trim().toLowerCase() === prevEmail);
        if (isMe) {
          const nextU: UserType = {
            ...u,
            name: newName,
            email: newEmail,
            contactNumber: normalizedPhone,
            profileUpdatedAt,
          };
          syncedUserObj = nextU;
          return nextU;
        }
        return u;
      });
      mockDb.saveUsers(allUsers);

      if (syncedUserObj) {
        const uObj = syncedUserObj as UserType;
        const userDocIds = new Set<string>();
        if (uObj.id) userDocIds.add(uObj.id);
        if (uObj.email) userDocIds.add(`email_${uObj.email.trim().toLowerCase().replace(/[^a-zA-Z0-9_-]/g, '_')}`.slice(0, 120));
        if (prevEmail && prevEmail !== newEmail) {
          userDocIds.add(`email_${prevEmail.replace(/[^a-zA-Z0-9_-]/g, '_')}`.slice(0, 120));
        }
        userDocIds.forEach((uDocId) => {
          syncDocToFirestore(COLLECTIONS.USERS, uDocId, uObj, true).catch(() => {});
        });
      }

      // 6. Synchronize meter readings under this account if issued
      if (myAccount && !myAccount.startsWith('PENDING')) {
        const allReadings = mockDb.getReadings().map((r) =>
          (r.accountNumber || '').trim().toUpperCase() === myAccount
            ? { ...r, consumerName: newName }
            : r
        );
        mockDb.saveReadings(allReadings);
      }

      // 7. Synchronize active session user
      const latestSession = mockDb.getCurrentUser() || currentUser;
      const updatedCurrentUser: UserType = {
        ...latestSession,
        name: newName,
        email: newEmail,
        contactNumber: normalizedPhone,
        profileUpdatedAt,
      };
      mockDb.setCurrentUser(updatedCurrentUser);

      mockDb.addAuditLog(
        currentUser.id,
        newName,
        'consumer',
        'Update Profile Information',
        `Updated name (${newName}), place (${newAddress}, Brgy. ${newBarangay}), and contact details for consumer account #${consumerRecord.accountNumber || 'PENDING'}.`
      );

      setStatusMsg({ type: 'success', msg: 'Your name, place, and contact details have been saved!' });
      setProfileSavedNotice('Changes saved and synced across your account.');
      toast.success('Profile Saved', 'Your name, address, and contact details have been updated.');
      loadConsumerInfo(true);
      setTimeout(() => {
        setStatusMsg(null);
        setProfileSavedNotice(null);
      }, 4500);
    } finally {
      setIsSavingProfile(false);
    }
  };

  // Password Change Handler (validates current password, blocks reusing old/same password, and persists new password everywhere)
  const handleUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isUpdatingPassword) return;
    setPasswordError(null);

    if (!passwordOld || !passwordNew || !passwordConfirm) {
      const msg = 'Please fill in your current password, new password, and confirmation.';
      setPasswordError(msg);
      toast.warning('Incomplete Form', msg);
      return;
    }

    // Locate stored user record to verify current password & prevent reusing previous password
    const myUserId = (currentUser.id || consumerRecord?.linkedUserId || '').trim();
    const myEmail = (currentUser.email || consumerRecord?.email || '').trim().toLowerCase();
    const myAccount = (consumerRecord?.accountNumber || currentUser.linkedAccountNumber || '').trim().toUpperCase();

    const storedUsers = mockDb.getUsers();
    const sessionUserNow = mockDb.getCurrentUser();
    const matchedUser = storedUsers.find(
      (u) =>
        (myUserId && u.id === myUserId) ||
        (myEmail && u.email && u.email.trim().toLowerCase() === myEmail) ||
        (myAccount && !myAccount.startsWith('PENDING') && (u.linkedAccountNumber || '').trim().toUpperCase() === myAccount)
    );

    const activeStoredPassword =
      (matchedUser && (matchedUser.passwordUpdatedAt || 0) >= (sessionUserNow?.passwordUpdatedAt || 0)
        ? matchedUser.password
        : sessionUserNow?.password) ??
      matchedUser?.password ??
      sessionUserNow?.password ??
      currentUser.password;

    // 1. Verify current password matches stored password
    if (activeStoredPassword && passwordOld !== activeStoredPassword) {
      const msg = 'Your current password is incorrect. Please enter your valid existing password.';
      setPasswordError(msg);
      setStatusMsg({ type: 'err', msg });
      toast.error('Incorrect Current Password', msg);
      return;
    }

    // 2. Strictly disallow reusing the same / old password
    if (passwordNew === passwordOld || (activeStoredPassword && passwordNew === activeStoredPassword)) {
      const msg = 'New password cannot be the same as your current or previous password. Please create a new, unique password.';
      setPasswordError(msg);
      setStatusMsg({ type: 'err', msg });
      toast.error('Same Password Not Allowed', msg);
      return;
    }

    // 3. Enforce minimum security length
    if (passwordNew.length < 6) {
      const msg = 'New password must be at least 6 characters long.';
      setPasswordError(msg);
      setStatusMsg({ type: 'err', msg });
      toast.error('Weak Password', msg);
      return;
    }

    // 4. Confirm new password match
    if (passwordNew !== passwordConfirm) {
      const msg = 'New password and confirmation password do not match.';
      setPasswordError(msg);
      setStatusMsg({ type: 'err', msg });
      toast.error('Password Mismatch', msg);
      return;
    }

    const pwUpdatedAt = Date.now();
    setIsUpdatingPassword(true);
    try {
      // 5. Sync password change to Backend API (/api/consumers/change-password)
      const res = await safeBackendFetch('/api/consumers/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: myUserId || undefined,
          email: myEmail || undefined,
          accountNumber: myAccount || undefined,
          currentPassword: passwordOld,
          newPassword: passwordNew,
          passwordUpdatedAt: pwUpdatedAt,
        }),
      });

      if (res && !res.ok && (res.status === 400 || res.status === 401)) {
        let serverErr = 'Unable to update password.';
        try {
          const payload = await res.json();
          if (payload?.error) serverErr = payload.error;
        } catch {}
        setPasswordError(serverErr);
        setStatusMsg({ type: 'err', msg: serverErr });
        toast.error('Password Change Rejected', serverErr);
        setIsUpdatingPassword(false);
        return;
      }

      // 6. Atomically persist updated password in local override authority, all matching User records, active session, and BOTH Firestore user docs (id + email_...)
      mockDb.updateUserPassword(
        {
          userId: myUserId || currentUser.id,
          email: myEmail || currentUser.email,
          accountNumber: myAccount || currentUser.linkedAccountNumber,
        },
        passwordNew,
        pwUpdatedAt
      );

      mockDb.addAuditLog(
        currentUser.id,
        currentUser.name,
        'consumer',
        'Password Rotation',
        `Changed access password for consumer user "${myEmail || currentUser.email}".`
      );

      setPasswordOld('');
      setPasswordNew('');
      setPasswordConfirm('');
      setShowPasswordOld(false);
      setShowPasswordNew(false);
      setShowPasswordConfirm(false);
      setPasswordError(null);
      setStatusMsg({ type: 'success', msg: 'Account password updated and saved! Use your new password on your next sign-in.' });
      toast.success('Password Saved', 'Your new password is now active. Please use your updated password the next time you sign in.');
      setTimeout(() => setStatusMsg(null), 4500);
    } finally {
      setIsUpdatingPassword(false);
    }
  };

  // Initial loading screen with steady Tagoloan Water District crest icon
  if (isInitialLoading) {
    return (
      <DataLoadingIndicator
        variant="fullscreen"
        title="Loading Your Consumer Portal..."
        subtitle="Fetching your water bills, meter readings, and district advisories..."
      />
    );
  }

  return (
    <PortalMotionProvider>
    <div className="flex h-dvh w-full max-w-full bg-slate-950 text-slate-100 overflow-hidden font-sans" id="consumer-portal-container">
      
      {/* Mobile Backdrop (Smooth Fade) */}
      <AnimatePresence>
        {mobileSidebarOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2, ease: 'easeOut' }}
            className="fixed inset-0 bg-slate-950/75 z-40 lg:hidden backdrop-blur-xs"
            onClick={() => setMobileSidebarOpen(false)}
            aria-hidden="true"
          />
        )}
      </AnimatePresence>

      {/* SIDEBAR NAVIGATION - ALWAYS VISIBLE ON DESKTOP & SMOOTH SLIDE-OUT ON MOBILE */}
      <aside 
        className={`fixed lg:static inset-y-0 left-0 z-50 w-72 max-w-[85vw] bg-slate-900 text-white flex flex-col border-r border-slate-800 transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] shrink-0 shadow-2xl lg:shadow-none ${
          mobileSidebarOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
        id="consumer-sidebar-nav"
      >
        {/* District Brand Header */}
        <div className="p-5 border-b border-slate-800/80 flex items-center justify-between">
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
              <h1 className="text-sm font-black text-white tracking-tight leading-tight">
                Tagoloan Water
              </h1>
              <p className="text-[10px] uppercase font-bold tracking-wider text-blue-400">
                Consumer Portal
              </p>
            </div>
          </div>
          <button 
            onClick={() => setMobileSidebarOpen(false)}
            className="lg:hidden text-slate-400 hover:text-white p-1 rounded-lg cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Consumer Quick Identity Card */}
        <div className="p-4 mx-4 mt-4 bg-slate-800/80 rounded-2xl border border-slate-700/60 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[10px] uppercase font-black tracking-wider text-slate-400">Connected Account</span>
            {isAccountPending ? (
              <span className="inline-flex items-center space-x-1 px-1.5 py-0.5 rounded text-[9px] font-black uppercase bg-amber-500/15 text-amber-300 border border-amber-500/30">
                <span className="h-1.5 w-1.5 rounded-full bg-amber-400"></span>
                <span>
                  {consumerRecord.status === 'installation_not_scheduled'
                    ? 'Schedule Needed'
                    : consumerRecord.status === 'pending_installation' || installationRequests.length > 0
                    ? installationRequests[0]?.status === 'Installed'
                      ? 'Awaiting Validation'
                      : 'Pending Installation'
                    : 'Pending Issuance'}
                </span>
              </span>
            ) : (
              <span className={`inline-flex items-center space-x-1 px-1.5 py-0.5 rounded text-[9px] font-black uppercase border ${
                normalizedConsumerStatus === 'disconnected'
                  ? 'bg-rose-500/15 text-rose-400 border-rose-500/30'
                  : hasApprovedExtensionUnderNotice
                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                  : hasActiveDisconnectionNotice
                  ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                  : 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
              }`}>
                <span className={`h-1.5 w-1.5 rounded-full ${
                  normalizedConsumerStatus === 'disconnected'
                    ? 'bg-rose-400'
                    : hasApprovedExtensionUnderNotice
                    ? 'bg-emerald-400'
                    : hasActiveDisconnectionNotice
                    ? 'bg-amber-400'
                    : 'bg-emerald-400'
                }`}></span>
                <span>
                  {normalizedConsumerStatus === 'disconnected'
                    ? 'Disconnected (Inactive)'
                    : hasApprovedExtensionUnderNotice
                    ? 'Extension Active'
                    : hasActiveDisconnectionNotice
                    ? 'Disconnection Notice'
                    : 'Line Active'}
                </span>
              </span>
            )}
          </div>
          <div>
            <h4 className="text-xs font-black text-white truncate">{consumerRecord.name}</h4>
            <div className="flex flex-wrap items-center gap-1.5 mt-1 font-mono tabular-nums text-[10px]">
              <span className="text-blue-300 bg-blue-950/60 px-1.5 py-0.2 rounded border border-blue-800/50">
                {isAccountPending
                  ? consumerRecord.applicationNumber || installationRequests[0]?.applicationNumber
                    ? `${consumerRecord.applicationNumber || installationRequests[0]?.applicationNumber}`
                    : 'Acc #PENDING'
                  : `Acc #${consumerRecord.accountNumber}`}
              </span>
              <span className="text-slate-300 bg-slate-700/60 px-1.5 py-0.2 rounded">
                Tag #{isAccountPending ? 'PENDING' : (consumerRecord.meterNumber || 'ISSUED')}
              </span>
            </div>
          </div>
        </div>

        {/* Visible Modules Navigation Section */}
        <div className="flex-1 px-4 py-5 overflow-y-auto space-y-6">
          <div className="space-y-1.5">
            <span className="px-3 text-[10px] font-black uppercase tracking-wider text-slate-400 block">
              PORTAL MODULES
            </span>

            {/* Module 1: Dashboard */}
            <button
              type="button"
              onClick={() => handleConsumerTabChange('dashboard')}
              className={`relative w-full flex items-center justify-between px-3.5 py-3 rounded-xl text-left transition-colors cursor-pointer group ${
                activeTab === 'dashboard'
                  ? 'text-white font-bold'
                  : 'text-slate-300 hover:text-white hover:bg-slate-800/60'
              }`}
              id="sidebar-mod-dashboard"
            >
              {activeTab === 'dashboard' && (
                <ActiveNavIndicator layoutId="consumer-sidebar-pill" className="absolute inset-0 rounded-xl bg-blue-600 shadow-md shadow-blue-600/30" />
              )}
              <div className="relative z-10 flex items-center space-x-3 min-w-0">
                <div className={`p-1.5 rounded-lg transition-transform duration-200 group-hover:scale-105 ${activeTab === 'dashboard' ? 'bg-white/20 text-white' : 'bg-slate-800 text-blue-400 group-hover:text-blue-300'}`}>
                  <Activity className="h-4 w-4" />
                </div>
                <div className="truncate">
                  <div className="text-xs font-bold leading-tight">Dashboard</div>
                  <div className={`text-[10px] truncate ${activeTab === 'dashboard' ? 'text-blue-100' : 'text-slate-400'}`}>
                    Overview &amp; real-time stats
                  </div>
                </div>
              </div>
              <ChevronRight className={`relative z-10 h-3.5 w-3.5 shrink-0 transition-transform duration-200 ${activeTab === 'dashboard' ? 'rotate-90 text-white' : 'text-slate-600 group-hover:text-slate-400 group-hover:translate-x-0.5'}`} />
            </button>

            {/* Module 2: My Bills */}
            <button
              type="button"
              onClick={() => handleConsumerTabChange('bills')}
              className={`relative w-full flex items-center justify-between px-3.5 py-3 rounded-xl text-left transition-colors cursor-pointer group ${
                activeTab === 'bills'
                  ? 'text-white font-bold'
                  : 'text-slate-300 hover:text-white hover:bg-slate-800/60'
              }`}
              id="sidebar-mod-bills"
            >
              {activeTab === 'bills' && (
                <ActiveNavIndicator layoutId="consumer-sidebar-pill" className="absolute inset-0 rounded-xl bg-blue-600 shadow-md shadow-blue-600/30" />
              )}
              <div className="relative z-10 flex items-center space-x-3 min-w-0">
                <div className={`p-1.5 rounded-lg transition-transform duration-200 group-hover:scale-105 ${activeTab === 'bills' ? 'bg-white/20 text-white' : 'bg-slate-800 text-emerald-400 group-hover:text-emerald-300'}`}>
                  <CreditCard className="h-4 w-4" />
                </div>
                <div className="truncate">
                  <div className="text-xs font-bold leading-tight">My Bills</div>
                  <div className={`text-[10px] truncate ${activeTab === 'bills' ? 'text-blue-100' : 'text-slate-400'}`}>
                    Billing ledger &amp; pay online
                  </div>
                </div>
              </div>
              {!isAccountPending && unpaidBills.length > 0 ? (
                <span
                  className={`relative z-10 px-2 py-0.5 text-[10px] font-black rounded-full shadow-xs whitespace-nowrap shrink-0 tabular-nums ${
                    unpaidFullBills.length > 0 && partialBills.length === 0
                      ? 'bg-rose-500 text-white'
                      : 'bg-amber-500 text-slate-950'
                  }`}
                  title={
                    partialBills.length > 0 && unpaidFullBills.length > 0
                      ? `${unpaidFullBills.length} unpaid · ${partialBills.length} partial balance`
                      : partialBills.length > 0
                      ? `${partialBills.length} bill(s) with partial balance`
                      : `${unpaidFullBills.length} unpaid bill(s)`
                  }
                >
                  {unpaidFullBills.length > 0 && partialBills.length === 0
                    ? `${unpaidFullBills.length} unpaid`
                    : partialBills.length > 0 && unpaidFullBills.length === 0
                    ? `${partialBills.length} partial`
                    : `${unpaidBills.length} due`}
                </span>
              ) : (
                <ChevronRight className={`relative z-10 h-3.5 w-3.5 shrink-0 transition-transform duration-200 ${activeTab === 'bills' ? 'rotate-90 text-white' : 'text-slate-600 group-hover:text-slate-400 group-hover:translate-x-0.5'}`} />
              )}
            </button>

            {/* Module 3: My Usage */}
            <button
              type="button"
              onClick={() => handleConsumerTabChange('usage')}
              className={`relative w-full flex items-center justify-between px-3.5 py-3 rounded-xl text-left transition-colors cursor-pointer group ${
                activeTab === 'usage' || activeTab === 'installation'
                  ? 'text-white font-bold'
                  : 'text-slate-300 hover:text-white hover:bg-slate-800/60'
              }`}
              id="sidebar-mod-usage"
            >
              {(activeTab === 'usage' || activeTab === 'installation') && (
                <ActiveNavIndicator layoutId="consumer-sidebar-pill" className="absolute inset-0 rounded-xl bg-blue-600 shadow-md shadow-blue-600/30" />
              )}
              <div className="relative z-10 flex items-center space-x-3 min-w-0">
                <div className={`p-1.5 rounded-lg transition-transform duration-200 group-hover:scale-105 ${activeTab === 'usage' || activeTab === 'installation' ? 'bg-white/20 text-white' : 'bg-slate-800 text-sky-400 group-hover:text-sky-300'}`}>
                  <BarChart3 className="h-4 w-4" />
                </div>
                <div className="truncate">
                  <div className="text-xs font-bold leading-tight">My Usage</div>
                  <div className={`text-[10px] truncate ${activeTab === 'usage' || activeTab === 'installation' ? 'text-blue-100' : 'text-slate-400'}`}>
                    Meter reading history &amp; trends
                  </div>
                </div>
              </div>
              <ChevronRight className={`relative z-10 h-3.5 w-3.5 shrink-0 transition-transform duration-200 ${activeTab === 'usage' || activeTab === 'installation' ? 'rotate-90 text-white' : 'text-slate-600 group-hover:text-slate-400 group-hover:translate-x-0.5'}`} />
            </button>

            {/* Module: Reports & Concerns */}
            <button
              type="button"
              onClick={() => handleConsumerTabChange('reports')}
              className={`relative w-full flex items-center justify-between px-3.5 py-3 rounded-xl text-left transition-colors cursor-pointer group ${
                activeTab === 'reports'
                  ? 'text-white font-bold'
                  : 'text-slate-300 hover:text-white hover:bg-slate-800/60'
              }`}
              id="sidebar-mod-reports"
            >
              {activeTab === 'reports' && (
                <ActiveNavIndicator layoutId="consumer-sidebar-pill" className="absolute inset-0 rounded-xl bg-blue-600 shadow-md shadow-blue-600/30" />
              )}
              <div className="relative z-10 flex items-center space-x-3 min-w-0">
                <div className={`p-1.5 rounded-lg transition-transform duration-200 group-hover:scale-105 ${activeTab === 'reports' ? 'bg-white/20 text-white' : 'bg-slate-800 text-teal-400 group-hover:text-teal-300'}`}>
                  <MessageSquare className="h-4 w-4" />
                </div>
                <div className="truncate">
                  <div className="text-xs font-bold leading-tight">Reports &amp; Inquiries</div>
                  <div className={`text-[10px] truncate ${activeTab === 'reports' ? 'text-blue-100' : 'text-slate-400'}`}>
                    Leaks, pressure &amp; admin replies
                  </div>
                </div>
              </div>
              {unreadReportsCount > 0 ? (
                <span className="relative z-10 px-2 py-0.5 bg-amber-400 text-slate-950 text-[10px] font-black rounded-full shadow-xs whitespace-nowrap shrink-0 tabular-nums">
                  {unreadReportsCount} new
                </span>
              ) : (
                <ChevronRight className={`relative z-10 h-3.5 w-3.5 shrink-0 transition-transform duration-200 ${activeTab === 'reports' ? 'rotate-90 text-white' : 'text-slate-600 group-hover:text-slate-400 group-hover:translate-x-0.5'}`} />
              )}
            </button>

            {/* Module 4: Notifications */}
            <button
              type="button"
              onClick={() => handleConsumerTabChange('notifications')}
              className={`relative w-full flex items-center justify-between px-3.5 py-3 rounded-xl text-left transition-colors cursor-pointer group ${
                activeTab === 'notifications'
                  ? 'text-white font-bold'
                  : 'text-slate-300 hover:text-white hover:bg-slate-800/60'
              }`}
              id="sidebar-mod-notifications"
            >
              {activeTab === 'notifications' && (
                <ActiveNavIndicator layoutId="consumer-sidebar-pill" className="absolute inset-0 rounded-xl bg-blue-600 shadow-md shadow-blue-600/30" />
              )}
              <div className="relative z-10 flex items-center space-x-3 min-w-0">
                <div className={`p-1.5 rounded-lg transition-transform duration-200 group-hover:scale-105 ${activeTab === 'notifications' ? 'bg-white/20 text-white' : 'bg-slate-800 text-amber-400 group-hover:text-amber-300'}`}>
                  <Bell className="h-4 w-4" />
                </div>
                <div className="truncate">
                  <div className="text-xs font-bold leading-tight">Notifications</div>
                  <div className={`text-[10px] truncate ${activeTab === 'notifications' ? 'text-blue-100' : 'text-slate-400'}`}>
                    Receipts &amp; district alerts
                  </div>
                </div>
              </div>
              {unreadNotifCount > 0 ? (
                <span className="relative z-10 px-2 py-0.5 bg-blue-500 text-white text-[10px] font-black rounded-full whitespace-nowrap shrink-0 tabular-nums">
                  {unreadNotifCount}
                </span>
              ) : (
                <ChevronRight className={`relative z-10 h-3.5 w-3.5 shrink-0 transition-transform duration-200 ${activeTab === 'notifications' ? 'rotate-90 text-white' : 'text-slate-600 group-hover:text-slate-400 group-hover:translate-x-0.5'}`} />
              )}
            </button>

            {/* Module 5: My Profile */}
            <button
              type="button"
              onClick={() => handleConsumerTabChange('profile')}
              className={`relative w-full flex items-center justify-between px-3.5 py-3 rounded-xl text-left transition-colors cursor-pointer group ${
                activeTab === 'profile'
                  ? 'text-white font-bold'
                  : 'text-slate-300 hover:text-white hover:bg-slate-800/60'
              }`}
              id="sidebar-mod-profile"
            >
              {activeTab === 'profile' && (
                <ActiveNavIndicator layoutId="consumer-sidebar-pill" className="absolute inset-0 rounded-xl bg-blue-600 shadow-md shadow-blue-600/30" />
              )}
              <div className="relative z-10 flex items-center space-x-3 min-w-0">
                <div className={`p-1.5 rounded-lg transition-transform duration-200 group-hover:scale-105 ${activeTab === 'profile' ? 'bg-white/20 text-white' : 'bg-slate-800 text-purple-400 group-hover:text-purple-300'}`}>
                  <User className="h-4 w-4" />
                </div>
                <div className="truncate">
                  <div className="text-xs font-bold leading-tight">My Profile</div>
                  <div className={`text-[10px] truncate ${activeTab === 'profile' ? 'text-blue-100' : 'text-slate-400'}`}>
                    Contact details &amp; security
                  </div>
                </div>
              </div>
              <ChevronRight className={`relative z-10 h-3.5 w-3.5 shrink-0 transition-transform duration-200 ${activeTab === 'profile' ? 'rotate-90 text-white' : 'text-slate-600 group-hover:text-slate-400 group-hover:translate-x-0.5'}`} />
            </button>
          </div>

          {/* District Assistance Support Box */}
          <div className="p-3.5 rounded-2xl bg-slate-800/60 border border-slate-700/50 space-y-2 text-xs">
            <div className="flex items-center space-x-2 text-blue-400 font-bold">
              <Phone className="h-3.5 w-3.5 shrink-0" />
              <span className="text-[11px] uppercase tracking-wider">Water District Office</span>
            </div>
            <p className="text-[11px] text-slate-300">
              Call: <a href="tel:0888904946" className="text-white hover:text-blue-300 transition font-bold">(088) 890 – 4946</a>
            </p>
            <p className="text-[10px] text-slate-400">
              Hours: <span className="text-slate-300 font-medium">Mon-Fri: 8:00am – 5:00pm</span>
            </p>
            <p className="text-[10px] text-slate-400 truncate">
              Email: <a href="mailto:tagoloan_waterdistrict@yahoo.com" className="text-blue-400 hover:underline">tagoloan_waterdistrict@yahoo.com</a>
            </p>
            <p className="text-[10px] text-slate-400">
              Office: <span className="text-slate-300">Arellano St, Poblacion</span>
            </p>
          </div>
        </div>

        {/* Sidebar Footer */}
        <div className="p-4 border-t border-slate-800 shrink-0">
          <button
            onClick={onLogout}
            className="w-full py-2.5 px-3 bg-slate-800/80 hover:bg-rose-600/90 text-slate-200 hover:text-white rounded-xl text-xs font-bold transition flex items-center justify-center space-x-2 border border-slate-700/80 hover:border-rose-500 cursor-pointer"
            id="sidebar-logout-btn"
          >
            <LogOut className="h-4 w-4" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* MAIN VIEWPORT AREA */}
      <div ref={mainScrollRef} className="flex-1 flex flex-col min-w-0 h-dvh overflow-y-auto overflow-x-hidden bg-slate-950 text-slate-100">
        
        {/* Top Header Bar */}
        <header className="sticky top-0 bg-slate-900/95 backdrop-blur-md border-b border-slate-800 z-30 shadow-md px-3 sm:px-6 lg:px-8 py-3 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center space-x-2.5 sm:space-x-3.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileSidebarOpen(true)}
              className="lg:hidden h-10 w-10 flex items-center justify-center rounded-xl text-slate-300 hover:text-white hover:bg-slate-800 border border-slate-700 cursor-pointer shrink-0"
              aria-label="Open Sidebar Menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <AnimatedHeaderTitle titleKey={`${activeTab}-${usageSubTab}`} className="min-w-0">
              <div className="flex items-center space-x-2">
                <span className="hidden sm:inline text-[10px] font-black uppercase tracking-wider text-slate-400">
                  Consumer Portal
                </span>
                <span className="hidden sm:inline text-slate-600">/</span>
                <span className="text-[11px] sm:text-xs font-black uppercase tracking-wider text-blue-400 truncate">
                  {activeTab === 'dashboard' && 'Dashboard Overview'}
                  {activeTab === 'installation' && 'Water Meter Installation'}
                  {activeTab === 'bills' && 'My Water Bills'}
                  {activeTab === 'usage' && 'Consumption & Usage'}
                  {activeTab === 'reports' && 'Service Reports & Inquiries'}
                  {activeTab === 'notifications' && 'Notifications & Alerts'}
                  {activeTab === 'profile' && 'Consumer Profile'}
                </span>
              </div>
              <h2 className="text-sm sm:text-base font-black text-white capitalize tracking-tight mt-0.5 truncate">
                {activeTab === 'dashboard' && 'Account & Telemetry Dashboard'}
                {activeTab === 'installation' && 'Installation Scheduling & Account Activation'}
                {activeTab === 'bills' && 'Billing Ledger & Online Settle'}
                {activeTab === 'usage' && 'Meter Telemetry & Historical Readings'}
                {activeTab === 'reports' && 'Service Concerns & Administrator Replies'}
                {activeTab === 'notifications' && 'Official Advisories & Receipts'}
                {activeTab === 'profile' && 'Personal Information & Security'}
              </h2>
            </AnimatedHeaderTitle>
          </div>

          {/* Quick Header Actions */}
          <div className="flex items-center space-x-2 sm:space-x-3 shrink-0">
            {outstandingSum > 0 && activeTab !== 'bills' && (
              <button
                onClick={() => {
                  setActiveTab('bills');
                  if (unpaidBills.length > 0) handleStartPayment(unpaidBills[0]);
                }}
                className="hidden sm:flex items-center space-x-1.5 px-3 py-1.5 bg-rose-600 hover:bg-rose-500 text-white rounded-xl text-xs font-bold shadow-xs transition cursor-pointer"
              >
                <CreditCard className="h-3.5 w-3.5" />
                <span className="tabular-nums">Pay ₱{outstandingSum.toFixed(2)}</span>
              </button>
            )}

            {/* Responsive Notification Bell with Shared NotificationCenter UI */}
            <div className="relative" ref={notifDropdownRef}>
              <NotificationBellButton
                id="header-notif-bell-btn"
                unreadCount={unreadNotifCount}
                isOpen={showNotifDropdown}
                onClick={() => setShowNotifDropdown(prev => !prev)}
                title="Notifications & Advisories"
                ariaLabel="Open Notifications Menu"
              />

              {showNotifDropdown && (
                <NotificationDropdownShell
                  id="header-notif-dropdown"
                  title="Notifications"
                  unreadCount={unreadNotifCount}
                  isEmpty={notifications.length === 0}
                  emptyText="No notifications yet."
                  onMarkAllRead={handleMarkAllNotifsRead}
                  onClose={() => setShowNotifDropdown(false)}
                  footer={
                    <div className="text-center">
                      <button
                        type="button"
                        onClick={() => {
                          setActiveTab('notifications');
                          setShowNotifDropdown(false);
                        }}
                        className="text-xs font-semibold text-sky-400 hover:text-sky-300 hover:underline cursor-pointer"
                      >
                        View All Notifications ({notifications.length})
                      </button>
                    </div>
                  }
                >
                  {notifications.slice(0, 25).map((n, idx) => {
                    const effectiveType = inferNotificationType(n);
                    const isReport = isReportNotification(n) || effectiveType === 'report';
                    const isAnnouncement = !isReport && effectiveType === 'announcement';
                    const isInstallation = !isReport && !isAnnouncement && effectiveType === 'installation';
                    const isMeterStatus = !isReport && !isAnnouncement && !isInstallation && effectiveType === 'meter_status';
                    const meterStatusNorm = isMeterStatus ? normalizeMeterStatus(n.meterStatus) : 'active';
                    const isBilling = !isReport && !isAnnouncement && !isInstallation && !isMeterStatus && (effectiveType === 'billing' || effectiveType === 'balance');
                    const isReceiptUpload = !isReport && !isAnnouncement && !isInstallation && !isMeterStatus && effectiveType === 'receipt_upload';
                    const isPayment = !isReport && !isAnnouncement && !isInstallation && !isMeterStatus && (effectiveType === 'payment' || isReceiptUpload);
                    const isAccountIssue = !isReport && !isAnnouncement && !isInstallation && !isMeterStatus && effectiveType === 'account_issue';
                    const isDisconnection = !isReport && !isAnnouncement && !isInstallation && !isMeterStatus && effectiveType === 'disconnection';
                    const isPartialAlert =
                      !isReport &&
                      (isPayment || isBilling) &&
                      ((n.title || '').toLowerCase().includes('partial') ||
                        (n.message || '').toLowerCase().includes('remaining'));

                    const categoryLabel = isReport
                      ? 'Support Inquiry'
                      : isAnnouncement
                      ? 'District Advisory'
                      : isInstallation
                      ? `Meter Installation${n.installationStatus ? ` · ${n.installationStatus}` : ''}`
                      : isMeterStatus
                      ? `Meter Status · ${formatMeterStatusLabel(meterStatusNorm)}`
                      : isDisconnection
                      ? 'Disconnection Notice'
                      : isAccountIssue
                      ? 'Account & ID'
                      : isPartialAlert
                      ? 'Balance Notice'
                      : isBilling
                      ? 'Bill Issued'
                      : isReceiptUpload
                      ? 'Receipt Verified'
                      : isPayment
                      ? 'Payment Receipt'
                      : 'Notice';

                    const tone: NotificationTone = isReport || isAnnouncement
                      ? 'indigo'
                      : isInstallation
                      ? 'cyan'
                      : isMeterStatus
                      ? meterStatusNorm === 'damaged'
                        ? 'danger'
                        : meterStatusNorm === 'maintenance'
                        ? 'warning'
                        : meterStatusNorm === 'active'
                        ? 'success'
                        : 'neutral'
                      : isDisconnection
                      ? 'danger'
                      : isAccountIssue
                      ? 'purple'
                      : isPartialAlert
                      ? 'warning'
                      : isBilling
                      ? 'info'
                      : isPayment
                      ? 'success'
                      : 'neutral';

                    const iconNode = isReport ? (
                      <MessageSquare className="h-4 w-4" />
                    ) : isAnnouncement ? (
                      <Bell className="h-4 w-4" />
                    ) : isInstallation ? (
                      <Wrench className="h-4 w-4" />
                    ) : isMeterStatus ? (
                      <Gauge className="h-4 w-4" />
                    ) : isDisconnection ? (
                      <AlertOctagon className="h-4 w-4" />
                    ) : isAccountIssue ? (
                      <UserCheck className="h-4 w-4" />
                    ) : isPartialAlert ? (
                      <AlertTriangle className="h-4 w-4" />
                    ) : isBilling ? (
                      <ReceiptText className="h-4 w-4" />
                    ) : isPayment ? (
                      <CheckCircle2 className="h-4 w-4" />
                    ) : (
                      <Info className="h-4 w-4" />
                    );

                    const attribution = getNotificationAdminAttribution(n);
                    const linkedThread = findLinkedReportForNotification(n, reports);
                    const secondaryMeta = attribution.isFromAdmin
                      ? attribution.senderBadgeLabel
                      : isReport && n.referencedNotice
                      ? n.referencedNotice.meterStatus
                        ? `Re: Meter (${formatMeterStatusLabel(n.referencedNotice.meterStatus)})`
                        : `Re: ${n.referencedNotice.subject}`
                      : undefined;
                    const referenceLabel =
                      linkedThread && !isReport
                        ? `#${linkedThread.ticketNumber}`
                        : n.ticketNumber
                        ? `#${n.ticketNumber}`
                        : n.billingPeriod || '';

                    return (
                      <NotificationItemCard
                        key={`dropdown-notif-${n.id || idx}`}
                        tone={tone}
                        icon={iconNode}
                        categoryLabel={categoryLabel}
                        secondaryMeta={secondaryMeta}
                        timestampLabel={new Date(n.timestamp).toLocaleDateString([], { month: 'short', day: 'numeric' })}
                        title={n.title || n.subject || 'Official Notice'}
                        preview={normalizeSingleLinePreview(n.message)}
                        referenceLabel={referenceLabel}
                        actionLabel={attribution.canReplyDirectly ? 'Read & Reply' : 'Read full info'}
                        isUnread={!n.read}
                        onClick={() => handleOpenNotificationDetailModal(n)}
                        onMarkRead={
                          !n.read && n.id
                            ? () => {
                                acknowledgeNotificationBanners([n]);
                                mockDb.markNotificationRead(n.id);
                                const targetSem = getNotificationSemanticKey(n);
                                const updated = notifications.map(item =>
                                  item.id === n.id || getNotificationSemanticKey(item) === targetSem
                                    ? { ...item, read: true }
                                    : item
                                );
                                notifsRef.current = updated;
                                setNotifications(updated);
                              }
                            : undefined
                        }
                      />
                    );
                  })}
                </NotificationDropdownShell>
              )}
            </div>

            <div className="hidden md:flex items-center space-x-2 px-3 py-1.5 bg-slate-800/90 rounded-xl border border-slate-700">
              <span className={`h-2 w-2 rounded-full ${isAccountPending ? 'bg-amber-400' : 'bg-emerald-400'}`}></span>
              <span className="text-[11px] font-mono tabular-nums font-bold text-slate-200">
                {isAccountPending ? 'Pending Issuance' : `#${consumerRecord.accountNumber}`}
              </span>
            </div>

            <button
              onClick={onLogout}
              className="p-2.5 min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-300 hover:text-rose-300 hover:bg-rose-950/60 border border-slate-700 hover:border-rose-700 transition cursor-pointer"
              title="Sign Out"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </header>

        {/* Scrollable Body Content */}
        <main className="flex-1 p-3 sm:p-6 lg:p-8 space-y-5 sm:space-y-6 w-full max-w-[1600px] mx-auto min-w-0">

        {/* IMMEDIATE REAL-TIME ACCOUNT & METER ID CONFIRMATION BANNER */}
        {idConfirmedBanner && (
          <InlineNotificationBanner
            tone="success"
            icon={<UserCheck className="h-4 w-4" />}
            eyebrow="Official Confirmation"
            meta={`Account #${idConfirmedBanner.accountNumber} · Meter #${idConfirmedBanner.meterNumber}`}
            title={
              idConfirmedBanner.isUpdate
                ? 'Account Number Updated & Confirmed'
                : 'Official Account & Meter Confirmed'
            }
            description={`Tagoloan Water District Administration has officially issued and confirmed your water service identifiers (${idConfirmedBanner.confirmedAt}). Your Consumer Portal dashboard, telemetry history, billing ledger, and official activation notification are now active.`}
            actions={
              <button
                type="button"
                onClick={() => {
                  if (idConfirmedBanner?.accountNumber) {
                    const cleanAcc = idConfirmedBanner.accountNumber.replace(/^#/, '').trim().toUpperCase();
                    lastAnnouncedAccountRef.current = cleanAcc;
                    updateConsumerBannerState(getViewerBannerStorageKey(), (prev) => ({
                      ...prev,
                      seenAccounts: [...prev.seenAccounts, cleanAcc],
                    }));
                  }
                  setActiveTab('notifications');
                  setNotifFilter('account_issue');
                  setIdConfirmedBanner(null);
                }}
                className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold transition cursor-pointer shadow-xs whitespace-nowrap shrink-0"
              >
                View Notification
              </button>
            }
            onDismiss={() => {
              if (idConfirmedBanner?.accountNumber) {
                const cleanAcc = idConfirmedBanner.accountNumber.replace(/^#/, '').trim().toUpperCase();
                lastAnnouncedAccountRef.current = cleanAcc;
                updateConsumerBannerState(getViewerBannerStorageKey(), (prev) => ({
                  ...prev,
                  seenAccounts: [...prev.seenAccounts, cleanAcc],
                }));
              }
              setIdConfirmedBanner(null);
            }}
            dismissAriaLabel="Dismiss confirmation banner"
          />
        )}

        {/* IMMEDIATE REAL-TIME PAYMENT CONFIRMATION BANNER */}
        {paymentConfirmationToast && (
          <InlineNotificationBanner
            tone={paymentConfirmationToast.isPartial ? 'warning' : 'success'}
            icon={<CheckCircle2 className="h-4 w-4" />}
            eyebrow={paymentConfirmationToast.isPartial ? 'Partial Settlement' : 'Payment Confirmed'}
            meta={`Official Receipt #${paymentConfirmationToast.reference}`}
            title={
              paymentConfirmationToast.isPartial
                ? 'Partial Payment Credited'
                : 'Payment Settlement Confirmed'
            }
            description={
              paymentConfirmationToast.isPartial ? (
                <>
                  Your partial payment of <strong className="font-mono tabular-nums text-white">₱{paymentConfirmationToast.amount.toFixed(2)}</strong> for billing cycle <strong className="text-white">{paymentConfirmationToast.period}</strong> has been credited on {paymentConfirmationToast.date}. Remaining balance due: <strong className="font-mono tabular-nums text-amber-300">₱{(paymentConfirmationToast.remaining ?? 0).toFixed(2)}</strong>.
                </>
              ) : (
                <>
                  Your water tariff payment of <strong className="font-mono tabular-nums text-white">₱{paymentConfirmationToast.amount.toFixed(2)}</strong> for billing cycle <strong className="text-white">{paymentConfirmationToast.period}</strong> has been cleared and stamped into the central district records on {paymentConfirmationToast.date}. Outstanding balance updated.
                </>
              )
            }
            actions={(() => {
              const targetReceiptReading = billedReadings.find(
                b =>
                  (paymentConfirmationToast.reference &&
                    (b.orNumber || b.paymentReference || '').toUpperCase() ===
                      paymentConfirmationToast.reference.toUpperCase()) ||
                  b.billingPeriod === paymentConfirmationToast.period
              );
              if (!targetReceiptReading) return null;
              return (
                <button
                  type="button"
                  onClick={() => setReceiptDetailModal(targetReceiptReading)}
                  className="px-3.5 py-2 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white text-xs font-bold rounded-xl transition cursor-pointer flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <ReceiptText className="h-3.5 w-3.5 text-emerald-400" />
                  <span>View Receipt</span>
                </button>
              );
            })()}
            onDismiss={() => {
              const matchedBill = billedReadings.find(
                b =>
                  (paymentConfirmationToast.reference &&
                    (b.orNumber || b.paymentReference || '').toUpperCase() ===
                      paymentConfirmationToast.reference.toUpperCase()) ||
                  b.billingPeriod === paymentConfirmationToast.period
              );
              const pk = buildPaymentBannerKey(
                matchedBill?.id || paymentConfirmationToast.period,
                paymentConfirmationToast.amount,
                paymentConfirmationToast.reference
              );
              seenPaymentKeysRef.current.add(pk);
              updateConsumerBannerState(getViewerBannerStorageKey(), (prev) => ({
                ...prev,
                seenPayments: [...prev.seenPayments, pk],
              }));
              setPaymentConfirmationToast(null);
            }}
            dismissAriaLabel="Dismiss payment confirmation"
          />
        )}

        {/* STATUS / ERROR BANNER */}
        {statusMsg && (
          <InlineNotificationBanner
            tone={statusMsg.type === 'success' ? 'success' : 'danger'}
            icon={<AlertCircle className="h-4 w-4" />}
            eyebrow={statusMsg.type === 'success' ? 'Confirmed' : 'Attention'}
            title={statusMsg.type === 'success' ? 'Update Complete' : 'Action Required'}
            description={statusMsg.msg}
            onDismiss={() => setStatusMsg(null)}
            dismissAriaLabel="Dismiss status notice"
          />
        )}

        {/* AUTOMATED OVERDUE BILL NOTIFICATION BANNER (non-Dashboard tabs; Dashboard renders DynamicDueAlert) */}
        {consumerRecord && overdueBills.length > 0 && !isAccountPending && activeTab !== 'dashboard' && (() => {
          const primaryOverdue = overdueBills[0];
          const primaryBpLower = String(primaryOverdue.billingPeriod || '').trim().toLowerCase();
          const hasReadOverdueNotif = notifications.some((n) => {
            if (!n || (!n.read && !isNotificationReadPersistently(n))) return false;
            const t = inferNotificationType(n);
            if (t !== 'billing' && t !== 'disconnection' && t !== 'balance') return false;
            const titleLower = String(n.title || '').toLowerCase();
            const isOverdueNotice = t === 'disconnection' || titleLower.includes('overdue') || titleLower.includes('urgent') || titleLower.includes('disconnection');
            if (!isOverdueNotice) return false;
            if (n.readingId && n.readingId === primaryOverdue.id) return true;
            if (primaryBpLower && String(n.billingPeriod || '').trim().toLowerCase() === primaryBpLower) return true;
            return t === 'disconnection';
          });
          return (
            <OverdueBillBanner
              overdueBills={overdueBills}
              consumerRecord={consumerRecord}
              hasReadOverdueNotification={hasReadOverdueNotif}
              onPayNow={(reading, mode) => handleOpenSimulatedPayment(reading, mode || 'full')}
              onViewBillDetails={(reading) => {
                setActiveTab('bills');
                setBillFilter('unpaid');
                setHighlightedReadingId(reading.id);
                setSpotlightReading(reading);
              }}
              onUploadReceipt={(reading) => {
                setUploadReceiptReading(reading);
                setIsUploadReceiptOpen(true);
              }}
              calculateCostOf={calculateCostOf}
            />
          );
        })()}

        {/* ACCOUNT STATUS: ONLY DISPLAYED IN DASHBOARD MODULE */}
        {activeTab === 'dashboard' && (
          isAccountPending ? (
            <div className="space-y-5">
              <div className="bg-slate-900 border border-amber-500/40 rounded-3xl p-6 sm:p-8 text-slate-100 space-y-5 shadow-lg">
                <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
                  <div className="flex items-start space-x-4">
                    <div className="p-3 bg-amber-500/20 text-amber-400 border border-amber-500/30 rounded-2xl shrink-0">
                      {consumerRecord.hasExistingMeter === false || installationRequests.length > 0 ? (
                        <Wrench className="h-7 w-7" />
                      ) : (
                        <Clock className="h-7 w-7" />
                      )}
                    </div>
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-amber-300 font-semibold">
                        <span>
                          {consumerRecord.status === 'installation_not_scheduled'
                            ? 'Installation Not Scheduled'
                            : installationRequests[0]?.status === 'Installed'
                            ? 'Water Meter Installed · Awaiting Account Validation'
                            : consumerRecord.status === 'pending_installation' || installationRequests.length > 0
                            ? `Pending Water Meter Installation (${installationRequests[0]?.status || 'Pending Review'})`
                            : 'Account Setup Pending'}
                        </span>
                        {(consumerRecord.applicationNumber || installationRequests[0]?.applicationNumber) && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums text-sky-300">
                              App #{consumerRecord.applicationNumber || installationRequests[0]?.applicationNumber}
                            </span>
                          </>
                        )}
                      </div>
                      <h3 className="text-lg font-black text-white">
                        {consumerRecord.status === 'installation_not_scheduled'
                          ? 'Schedule Your Water Meter Installation to Unlock Official Account Issuance'
                          : installationRequests[0]?.status === 'Installed'
                          ? 'Physical Water Meter Installed — Pending Administrative Validation'
                          : consumerRecord.hasExistingMeter === false || installationRequests.length > 0
                          ? 'Water Meter Installation & Official Account Activation in Progress'
                          : 'Official Account & Meter Identifiers Pending Administrative Issuance'}
                      </h3>
                      <p className="text-xs text-slate-300 leading-relaxed max-w-3xl">
                        {consumerRecord.hasExistingMeter === false || installationRequests.length > 0 ? (
                          <>
                            Your official permanent <strong className="text-white">Account Number</strong> and{' '}
                            <strong className="text-white">Meter Tag Number</strong> will be issued strictly after physical water meter installation is completed and verified by the Tagoloan Water District administrator.
                          </>
                        ) : (
                          <>
                            Your registration application for water connection service has been received and verified. The Tagoloan Water District administration office is currently provisioning your official permanent <strong className="text-white">Account Number</strong> and physical <strong className="text-white">Meter Tag Number</strong>.
                          </>
                        )}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-3 border-t border-slate-800 text-xs">
                  <div className="bg-slate-950 p-3.5 rounded-xl border border-slate-800">
                    <span className="text-[11px] text-slate-400 font-medium block">Applicant Name</span>
                    <span className="font-bold text-white mt-0.5 block">{consumerRecord.name}</span>
                  </div>
                  <div className="bg-slate-950 p-3.5 rounded-xl border border-slate-800">
                    <span className="text-[11px] text-slate-400 font-medium block">Designated Barangay</span>
                    <span className="font-bold text-white mt-0.5 block">{consumerRecord.barangay || 'Poblacion'}</span>
                  </div>
                  <div className="bg-slate-950 p-3.5 rounded-xl border border-slate-800">
                    <span className="text-[11px] text-slate-400 font-medium block">Classification</span>
                    <span className="font-bold text-white mt-0.5 block">{consumerRecord.consumerType || 'Residential'}</span>
                  </div>
                </div>
              </div>

              {(consumerRecord.hasExistingMeter === false ||
                isPendingConsumerStatus(consumerRecord.status) ||
                installationRequests.length > 0) && (
                <ConsumerInstallationSection
                  user={currentUser}
                  consumerRecord={consumerRecord}
                  installationRequests={installationRequests}
                  onRefresh={() => loadConsumerInfo(true)}
                  compactHeader
                />
              )}
            </div>
          ) : (
            /* OFFICIAL IDENTIFIERS ACTIVE BANNER */
            <div className="space-y-4">
              <div className={`rounded-3xl p-6 sm:p-7 text-white shadow-lg relative overflow-hidden ${
                normalizedConsumerStatus === 'disconnected'
                  ? 'bg-gradient-to-r from-rose-950 via-slate-900 to-slate-900 border border-rose-700/60'
                  : hasApprovedExtensionUnderNotice
                  ? 'bg-gradient-to-r from-emerald-950 via-slate-900 to-blue-950 border border-emerald-600/50'
                  : hasActiveDisconnectionNotice
                  ? 'bg-gradient-to-r from-amber-950 via-slate-900 to-blue-950 border border-amber-600/50'
                  : 'bg-gradient-to-r from-blue-700 via-blue-650 to-sky-600'
              }`}>
                <div className="absolute top-0 right-0 h-48 w-48 bg-white/5 rounded-full blur-2xl transform translate-x-1/4 -translate-y-1/4"></div>
                
                <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-center relative">
                  <div className="md:col-span-8 space-y-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-blue-100 font-semibold">
                      <span className="text-white font-bold">
                        {consumerRecord.consumerType || 'Residential'} Line
                      </span>
                      <span aria-hidden="true" className="text-blue-200/70">·</span>
                      <span className={
                        normalizedConsumerStatus === 'disconnected'
                          ? 'text-rose-400 font-bold flex items-center gap-1'
                          : hasApprovedExtensionUnderNotice
                          ? 'text-emerald-300 font-bold flex items-center gap-1'
                          : hasActiveDisconnectionNotice
                          ? 'text-amber-300 font-bold flex items-center gap-1'
                          : 'text-emerald-200 font-bold'
                      }>
                        {normalizedConsumerStatus === 'disconnected' ? (
                          <>
                            <span className="h-1.5 w-1.5 rounded-full bg-rose-400"></span>
                            Water Service Disconnected (Inactive Account)
                          </>
                        ) : hasApprovedExtensionUnderNotice ? (
                          <>
                            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400"></span>
                            Extension Active (Until {consumerRecord.extensionGrantedUntil})
                          </>
                        ) : hasActiveDisconnectionNotice ? (
                          <>
                            <span className="h-1.5 w-1.5 rounded-full bg-amber-400"></span>
                            {delinquencySummary.isCriticalDisconnectionEligible || delinquencySummary.overdueCycles >= 3 || delinquencySummary.maxDaysOverdue >= 90
                              ? `Final Disconnection Notice (${Math.max(3, delinquencySummary.overdueCycles)} Cycles Past Due)`
                              : consumerRecord.manualDisconnectionNotice && delinquencySummary.overdueCycles < 2
                              ? 'Disconnection Notice (Admin Issued)'
                              : `Disconnection Notice (${Math.max(2, delinquencySummary.overdueCycles)} Cycles Unpaid)`}
                          </>
                        ) : (
                          'Line Active'
                        )}
                      </span>
                    </div>
                    
                    <h2 className="text-2xl sm:text-3xl font-black tracking-tight">{consumerRecord.name}</h2>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-blue-100">
                      <span className="flex items-center space-x-1">
                        <MapPin className="h-3.5 w-3.5 text-sky-300 shrink-0" />
                        <span>{consumerRecord.address}</span>
                      </span>
                      <span className="flex items-center space-x-1 font-bold text-amber-200">
                        <MapPin className="h-3.5 w-3.5 shrink-0" />
                        <span>Barangay: {consumerRecord.barangay || 'Poblacion'}</span>
                      </span>
                    </div>
                  </div>

                  {/* Official Account Number & Tag Number Identifiers Display */}
                  <div className="md:col-span-4 bg-white/10 backdrop-blur-md rounded-2xl p-4 border border-white/15 space-y-2.5">
                    <div className="flex justify-between items-center text-xs">
                      <span className="text-blue-200 font-medium">Account Number:</span>
                      <span className="font-mono tabular-nums font-black text-amber-300 text-sm">
                        {consumerRecord.accountNumber}
                      </span>
                    </div>
                    <div className="flex justify-between items-center text-xs">
                      <span className="text-blue-200 font-medium">Meter Tag Number:</span>
                      <span className="font-mono tabular-nums font-black text-white text-sm">
                        {consumerRecord.meterNumber || 'MT-7711'}
                      </span>
                    </div>
                    <div className="flex justify-between items-center text-xs">
                      <span className="text-blue-200 font-medium">Classification:</span>
                      <span className="font-bold text-blue-100">{consumerRecord.consumerType || 'Residential'}</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* DISCONNECTED INACTIVE ACCOUNT BANNER */}
              {normalizedConsumerStatus === 'disconnected' && (
                <div className="p-6 rounded-2xl bg-slate-900 border border-rose-500/45 text-slate-100 space-y-4 shadow-lg">
                  <div className="flex items-start gap-3.5">
                    <div className="p-2.5 bg-rose-500/15 text-rose-400 rounded-xl border border-rose-500/30 shrink-0 mt-0.5">
                      <AlertOctagon className="h-5 w-5" />
                    </div>
                    <div className="space-y-1 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-400">
                        <span className="font-semibold text-rose-400">Account Inactive</span>
                        <span aria-hidden="true" className="text-slate-600">·</span>
                        <span className="font-mono tabular-nums">
                          Disconnected {consumerRecord.disconnectedAt ? new Date(consumerRecord.disconnectedAt).toLocaleDateString('en-US') : 'by Administration Order'}
                        </span>
                      </div>
                      <h4 className="text-base sm:text-lg font-bold text-white leading-snug">
                        Water Service Disconnected (Physical Curb Stop Locked)
                      </h4>
                    </div>
                  </div>
                  <p className="text-sm text-slate-200 leading-[1.6]">
                    <strong className="text-white">Account Access &amp; Accountability:</strong> You can still view your statement history and official receipts here. All past payments remain credited and existing outstanding obligations (<span className="text-rose-300 font-mono tabular-nums font-bold">₱{liveDisplayBalance.toLocaleString('en-PH', { minimumFractionDigits: 2 })}</span>) remain due under your account.
                  </p>
                  <div className="p-4 bg-slate-950/75 rounded-xl border border-slate-800 space-y-1.5">
                    <p className="text-xs font-bold text-amber-300 flex items-center gap-1.5">
                      <Clock className="h-3.5 w-3.5 shrink-0" />
                      <span>6-Month Inactivity Notice &amp; Account Assumption Policy</span>
                    </p>
                    <p className="text-[13px] text-slate-300 leading-relaxed">
                      In accordance with Tagoloan Water District regulations, accounts that remain disconnected and inactive for 6 months (180 days) become eligible for <strong className="text-white">Account Assumption (Transfer of Account &amp; Name)</strong> by incoming residents or prospective applicants at the TWD Office.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2.5 pt-1">
                    <button
                      type="button"
                      onClick={() => handleConsumerTabChange('bills')}
                      className="px-4 py-2.5 bg-rose-600 hover:bg-rose-500 text-white font-bold rounded-xl text-xs transition cursor-pointer flex items-center gap-1.5 shadow whitespace-nowrap shrink-0"
                    >
                      <ReceiptText className="h-3.5 w-3.5" />
                      <span>Review Outstanding Bills &amp; Settle</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openOverallComputationModal('computation')}
                      className="px-4 py-2.5 bg-blue-600 hover:bg-blue-500 text-white font-bold rounded-xl text-xs transition cursor-pointer flex items-center gap-1.5 shadow whitespace-nowrap shrink-0"
                      id="consumer-disconnected-view-computation-btn"
                    >
                      <Calculator className="h-3.5 w-3.5" />
                      <span>View Total Computation</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIsUploadReceiptOpen(true);
                      }}
                      className="px-4 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold rounded-xl text-xs transition cursor-pointer border border-slate-700 flex items-center gap-1.5 whitespace-nowrap shrink-0"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      <span>Upload Proof of Office Payment</span>
                    </button>
                  </div>
                </div>
              )}

              {/* UNIFIED DISCONNECTION NOTICE & EXTENSION REQUEST BANNER */}
              {(hasActiveDisconnectionNotice || hasApprovedExtensionUnderNotice) && (() => {
                const isManualOnlyNotice =
                  Boolean(consumerRecord.manualDisconnectionNotice) &&
                  delinquencySummary.overdueCycles < 2 &&
                  delinquencySummary.maxDaysOverdue < 60;
                const noticeCycles = isManualOnlyNotice
                  ? delinquencySummary.overdueCycles
                  : Math.max(2, delinquencySummary.overdueCycles || Number(consumerRecord.unpaidCyclesCount || 2));
                const noticeDays = isManualOnlyNotice
                  ? delinquencySummary.maxDaysOverdue
                  : Math.max(60, delinquencySummary.maxDaysOverdue || Number(consumerRecord.gracePeriodOverdueDays || 60));
                const isFinalCycle =
                  !hasApprovedExtensionUnderNotice &&
                  !isManualOnlyNotice &&
                  (delinquencySummary.isCriticalDisconnectionEligible || noticeCycles >= 3 || noticeDays >= 90);
                return (
                <div className={`p-6 rounded-2xl bg-slate-900 border ${
                  hasApprovedExtensionUnderNotice
                    ? 'border-emerald-500/45'
                    : isFinalCycle
                    ? 'border-rose-500/50'
                    : 'border-amber-500/45'
                } text-slate-100 space-y-4 shadow-lg`}>
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="flex items-start gap-3.5 min-w-0">
                      <div className={`p-2.5 rounded-xl border shrink-0 mt-0.5 ${
                        hasApprovedExtensionUnderNotice
                          ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                          : isFinalCycle
                          ? 'bg-rose-500/15 text-rose-400 border-rose-500/30'
                          : 'bg-amber-500/15 text-amber-400 border-amber-500/30'
                      }`}>
                        {hasApprovedExtensionUnderNotice ? (
                          <Clock className="h-5 w-5" />
                        ) : isFinalCycle ? (
                          <AlertOctagon className="h-5 w-5" />
                        ) : (
                          <AlertTriangle className="h-5 w-5" />
                        )}
                      </div>
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-400">
                          <span className={`font-semibold ${
                            hasApprovedExtensionUnderNotice
                              ? 'text-emerald-400'
                              : isFinalCycle
                              ? 'text-rose-400'
                              : 'text-amber-300'
                          }`}>
                            {hasApprovedExtensionUnderNotice
                              ? 'Disconnection Extension Active'
                              : isFinalCycle
                              ? 'Final Disconnection Notice'
                              : 'Disconnection Notice'}
                          </span>
                          <span aria-hidden="true" className="text-slate-600">·</span>
                          <span className="tabular-nums">
                            {isManualOnlyNotice
                              ? 'Administration Notice Issued'
                              : `${noticeCycles} Cycle(s) Past Due (${noticeDays} Days Overdue)`}
                          </span>
                          <span aria-hidden="true" className="text-slate-600">·</span>
                          <span className="font-mono tabular-nums text-white font-semibold">Full Balance: ₱{liveDisplayBalance.toFixed(2)}</span>
                        </div>
                        <h4 className="text-base sm:text-lg font-bold text-white leading-snug">
                          {hasApprovedExtensionUnderNotice
                            ? `Physical Disconnection Deferred Until ${consumerRecord.extensionGrantedUntil}`
                            : isManualOnlyNotice
                            ? 'Administration Disconnection Notice — Account Settlement Required'
                            : `Unpaid Statements Exceed ${noticeCycles} Billing Cycles — Full Settlement Required`}
                        </h4>
                      </div>
                    </div>
                    {hasApprovedExtensionUnderNotice ? (
                      <span className="text-xs font-mono tabular-nums font-bold text-emerald-400 shrink-0 self-start sm:self-center">
                        Extension Active until {consumerRecord.extensionGrantedUntil}
                      </span>
                    ) : consumerRecord.extensionStatus === 'pending' ? (
                      <span className="text-xs font-mono tabular-nums font-bold text-amber-300 shrink-0 self-start sm:self-center">
                        Extension Pending Review ({consumerRecord.extensionDays} Days)
                      </span>
                    ) : (
                      <span className="text-xs font-mono tabular-nums font-bold text-rose-400 shrink-0 self-start sm:self-center">
                        Cutoff: {consumerRecord.disconnectionCutoffDate || 'Subject to Physical Cutting'}
                      </span>
                    )}
                  </div>

                  <p className="text-sm text-slate-200 leading-[1.6] max-w-3xl">
                    {hasApprovedExtensionUnderNotice ? (
                      <>
                        Your payment grace extension has been approved by Tagoloan Water District Administration through{' '}
                        <strong className="font-mono tabular-nums text-emerald-300">{consumerRecord.extensionGrantedUntil}</strong>. Please settle your full outstanding balance of{' '}
                        <strong className="font-mono tabular-nums text-white">₱{liveDisplayBalance.toFixed(2)}</strong> on or before the deadline to prevent physical meter disconnection.
                      </>
                    ) : (
                      <>
                        Partial payments are not accepted under Disconnection Notice — full balance settlement of{' '}
                        <strong className="font-mono tabular-nums text-white">₱{liveDisplayBalance.toFixed(2)}</strong> is required (or submit an extension request for administration review) to avoid physical meter disconnection and reconnection fees.
                      </>
                    )}
                  </p>

                  {overdueBills.length > 0 && (() => {
                    const bannerIncMap = computeAccountBillIncrementalMap(
                      billedReadings,
                      consumerRecord.accountNumber,
                      consumerRecord.consumerType
                    );
                    return (
                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      {overdueBills.slice(0, 4).map((b, idx) => {
                        const bSt = getCanonicalBillSettlement(b, consumerRecord.consumerType);
                        const bInc = bannerIncMap.get(String(b.id));
                        const pillDue = bInc ? bInc.incrementalRemaining : bSt.remainingBalance;
                        return (
                          <div
                            key={`banner-overdue-${b.id || idx}`}
                            className="text-xs bg-slate-950/80 border border-slate-800 px-3 py-1.5 rounded-xl flex items-center gap-2"
                          >
                            <span className="font-semibold text-slate-300">{b.billingPeriod}</span>
                            <span className="font-mono tabular-nums font-bold text-white">₱{pillDue.toFixed(2)}</span>
                            <span className="text-slate-400">({b.dueDate || 'Past Due'})</span>
                          </div>
                        );
                      })}
                    </div>
                    );
                  })()}

                  <div className="flex flex-wrap items-center gap-2.5 pt-1">
                    {!hasApprovedExtensionUnderNotice && (
                      <button
                        type="button"
                        onClick={() => setIsExtensionModalOpen(true)}
                        className="px-4 py-2.5 bg-amber-600 hover:bg-amber-500 text-white font-bold rounded-xl text-xs transition cursor-pointer flex items-center gap-1.5 shadow whitespace-nowrap shrink-0"
                      >
                        <Clock className="h-3.5 w-3.5" />
                        <span>{consumerRecord.extensionStatus === 'pending' ? 'Update Extension Request' : 'Request Extension of Days'}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleConsumerTabChange('bills')}
                      className="px-4 py-2.5 bg-blue-600 hover:bg-blue-500 text-white font-bold rounded-xl text-xs transition cursor-pointer flex items-center gap-1.5 shadow whitespace-nowrap shrink-0"
                    >
                      <CreditCard className="h-3.5 w-3.5" />
                      <span>Settle Full Balance (₱{liveDisplayBalance.toFixed(2)})</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openOverallComputationModal('computation')}
                      className="px-4 py-2.5 bg-slate-800 hover:bg-slate-700 text-sky-300 font-bold rounded-xl text-xs transition cursor-pointer border border-sky-500/35 flex items-center gap-1.5 whitespace-nowrap shrink-0"
                      id="consumer-disconnection-view-computation-btn"
                    >
                      <Calculator className="h-3.5 w-3.5" />
                      <span>View Total Computation</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsUploadReceiptOpen(true)}
                      className="px-4 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold rounded-xl text-xs transition cursor-pointer border border-slate-700 flex items-center gap-1.5 whitespace-nowrap shrink-0"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      <span>Upload Official Receipt</span>
                    </button>
                  </div>
                </div>
                );
              })()}
            </div>
          )
        )}

        {/* ------------------------------------------------------------- */}
        {/* DATA LOADING INDICATOR FOR INITIAL LOAD, SYNC, OR TAB SWITCH  */}
        {/* ------------------------------------------------------------- */}
        {isInitialLoading || isSyncing || isTabLoading ? (
          <DataLoadingIndicator 
            variant="card"
            message={getConsumerTabLoadingMessage(activeTab).title}
            subMessage={getConsumerTabLoadingMessage(activeTab).subtitle}
            badgeText="TAGOLOAN CONSUMER LEDGER"
          />
        ) : (
          <ModuleStage moduleKey={activeTab} className="w-full min-w-0 space-y-6">
            {/* ------------------------------------------------------------- */}
            {/* MODULE 1: DASHBOARD                                          */}
            {/* ------------------------------------------------------------- */}
            {activeTab === 'dashboard' && (
          <div className="space-y-8 animate-fade-in" id="consumer-tab-dashboard">
            
            {/* DYNAMIC DUE ALERT & OVERDUE FLAGGING COMPONENT */}
            {consumerRecord && billedReadings.length > 0 && (
              <DynamicDueAlert
                consumerRecord={consumerRecord}
                readings={billedReadings}
                overdueBills={overdueBills}
                unpaidBills={unpaidBills}
                suppressDisconnectionNoticeCard={hasActiveDisconnectionNotice || hasApprovedExtensionUnderNotice || normalizedConsumerStatus === 'disconnected'}
                onPayNow={(reading, mode) => handleOpenSimulatedPayment(reading, mode || 'full')}
                onViewBillDetails={(reading) => {
                  setBillDetailsReading(reading);
                  setIsBillDetailsOpen(true);
                }}
                onUploadReceipt={(reading) => {
                  setUploadReceiptReading(reading);
                  setIsUploadReceiptOpen(true);
                }}
                calculateCostOf={calculateCostOf}
              />
            )}

            {/* OFFICIAL WATER TARIFF UPDATE & PRICE HIKE ADVISORY BANNER */}
            <div className="bg-slate-900 text-slate-100 rounded-2xl p-5 sm:p-6 border border-slate-800 shadow-lg flex flex-col md:flex-row items-start md:items-center justify-between gap-4 animate-fade-in" id="consumer-tariff-advisory-banner">
              <div className="flex items-start gap-3.5 min-w-0">
                <div className="p-2.5 bg-blue-500/15 rounded-xl border border-blue-500/30 text-blue-400 shrink-0 mt-0.5">
                  <Waves className="h-5 w-5" />
                </div>
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-400">
                    <span className="font-semibold text-emerald-400">
                      Approved Tariff Schedule · {activeTariff.resolutionNumber}
                    </span>
                    <span aria-hidden="true" className="text-slate-600">·</span>
                    <span className="font-mono tabular-nums">
                      Effective {activeTariff.effectiveDate}
                    </span>
                  </div>
                  <h4 className="text-base font-bold text-white leading-snug">
                    Official Tagoloan Water District Tariff Schedule
                  </h4>
                  <p className="text-sm text-slate-300 max-w-2xl leading-[1.6]">
                    LWUA progressive rate under Board Resolution {activeTariff.resolutionNumber}:{' '}
                    0 m³ has no charge (₱0.00); {consumerRecord?.consumerType === 'Commercial' ? 'Commercial' : 'Domestic / Residential'} minimum (1–10 m³) is{' '}
                    <strong className="text-emerald-400 font-mono tabular-nums">
                      ₱{(consumerRecord?.consumerType === 'Commercial' ? activeTariff.commercial.baseMinCharge : activeTariff.residential.baseMinCharge).toFixed(2)}
                    </strong>{' '}
                    with excess from{' '}
                    <strong className="text-sky-300 font-mono tabular-nums">
                      ₱{getEffectiveRatePerM3(consumerRecord?.consumerType === 'Commercial' ? 'Commercial' : 'Residential', activeTariff).toFixed(2)}/m³
                    </strong>{' '}
                    plus <strong className="text-indigo-300 font-mono tabular-nums">{(activeTariff.franchiseTaxRate * 100).toFixed(0)}% Franchise Tax</strong> and{' '}
                    <strong className="text-amber-300 font-mono tabular-nums">{(activeTariff.latePaymentSurchargeRate * 100).toFixed(0)}% Late Penalty</strong> after due date.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0 self-end md:self-center">
                <button
                  type="button"
                  onClick={() => openOverallComputationModal('computation')}
                  className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs rounded-xl transition flex items-center gap-2 shadow-md cursor-pointer whitespace-nowrap shrink-0"
                  id="consumer-dashboard-view-computation-btn"
                >
                  <Calculator className="h-4 w-4" />
                  <span>View Total Computation</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowTariffScheduleModal(true)}
                  className="px-4 py-2.5 bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs rounded-xl transition flex items-center gap-2 shadow-md cursor-pointer whitespace-nowrap shrink-0"
                >
                  <FileText className="h-4 w-4" />
                  <span>View Rate Schedule</span>
                </button>
              </div>
            </div>
            
            {/* SPOTLIGHT: METER READING & BILL ISSUED NOTIFICATION FOCUS CARD */}
            {spotlightReading && isOfficialBillIssued(spotlightReading) && (() => {
              const spotOdo = resolveReadingOdometer(spotlightReading);
              const spotSt = getCanonicalBillSettlement(spotlightReading, consumerRecord?.consumerType);
              const spotInc = accountBillIncMap.get(String(spotlightReading.id));
              const spotCycleGross = spotInc
                ? spotInc.ownCycleGross
                : Math.round((spotSt.basicCharge + spotSt.franchiseTax) * 100) / 100;
              const spotCycleRemaining = spotInc ? spotInc.incrementalRemaining : spotSt.remainingBalance;
              const isZeroUsageCarryForward = spotOdo.consumption === 0 && spotSt.basicCharge === 0 && spotSt.arrears > 0;
              return (
              <div 
                className="bg-slate-900 border border-sky-500/45 rounded-2xl p-5 shadow-lg relative overflow-hidden animate-fade-in text-slate-100"
                id="dashboard-reading-spotlight"
              >
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6 pb-5 border-b border-slate-800">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
                      <span className="text-blue-400">Issued Meter Reading & Bill</span>
                      <span aria-hidden="true" className="text-slate-600">·</span>
                      <span className="text-slate-300">Period: {spotlightReading.billingPeriod}</span>
                      <span aria-hidden="true" className="text-slate-600">·</span>
                      <span className={
                        spotSt.isPaid
                          ? 'text-emerald-400 font-bold'
                          : spotSt.isPartial
                          ? 'text-amber-400 font-bold'
                          : 'text-rose-400 font-bold'
                      }>
                        {spotSt.isPaid ? 'Paid in Full' : spotSt.isPartial ? `Partial Paid (₱${spotSt.paidAmount.toFixed(2)} Credited)` : 'Unpaid Statement'}
                      </span>
                    </div>

                    <h3 className="text-xl font-black text-white tracking-tight">
                      Official Meter Reading for {spotlightReading.billingPeriod}
                    </h3>
                    <p className="text-xs text-slate-300 max-w-2xl leading-relaxed">
                      {isZeroUsageCarryForward ? (
                        <>
                          Your meter reading was approved by Administration. Baseline Dial <strong className="text-slate-100 font-mono tabular-nums">{formatOdometerReading(spotOdo.previousReading)}</strong> to Present Dial <strong className="text-white font-mono tabular-nums">{formatOdometerReading(spotOdo.presentReading)}</strong> logged <strong className="text-sky-300 font-mono tabular-nums">0 m³</strong> current usage (<strong className="text-slate-200 font-mono tabular-nums">₱0.00</strong> current water charge) and carries forward <strong className="text-amber-300 font-mono tabular-nums">₱{spotSt.arrears.toFixed(2)}</strong> in prior unpaid arrears (total due <strong className="text-emerald-400 font-mono tabular-nums">₱{spotSt.grossTotal.toFixed(2)}</strong>).
                        </>
                      ) : (
                        <>
                          Your meter reading was approved by Administration. Baseline Dial <strong className="text-slate-100 font-mono tabular-nums">{formatOdometerReading(spotOdo.previousReading)}</strong> to Present Dial <strong className="text-white font-mono tabular-nums">{formatOdometerReading(spotOdo.presentReading)}</strong> yielded <strong className="text-sky-300 font-mono tabular-nums">{spotOdo.consumption} m³</strong> net usage with a current cycle bill of <strong className="text-emerald-400 font-mono tabular-nums">₱{spotCycleGross.toFixed(2)}</strong>
                          {spotSt.arrears > 0.01 ? (
                            <> (+ <strong className="text-amber-300 font-mono tabular-nums">₱{spotSt.arrears.toFixed(2)}</strong> prior arrears · Total Statement: <strong className="text-white font-mono tabular-nums">₱{spotSt.grossTotal.toFixed(2)}</strong>)</>
                          ) : null}
                          {spotSt.isPartial ? (
                            <> (Credited: <strong className="text-emerald-300 font-mono tabular-nums">₱{spotSt.paidAmount.toFixed(2)}</strong> · Remaining Due: <strong className="text-amber-300 font-mono tabular-nums">₱{spotCycleRemaining.toFixed(2)}</strong>)</>
                          ) : null}.
                        </>
                      )}
                    </p>
                  </div>

                  <div className="flex items-center space-x-2 shrink-0 self-end lg:self-center">
                    <button
                      onClick={() => {
                        if (spotlightReading?.id) {
                          const spotId = spotlightReading.id;
                          dismissedSpotlightIdsRef.current.add(spotId);
                          updateConsumerBannerState(getViewerBannerStorageKey(), (prev) => ({
                            ...prev,
                            dismissedSpotlights: [...prev.dismissedSpotlights, spotId],
                          }));
                        }
                        setSpotlightReading(null);
                      }}
                      className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
                      title="Dismiss Spotlight"
                    >
                      <X className="h-5 w-5" />
                    </button>
                  </div>
                </div>

                {/* 4 Index & Bill Basis Metric Tiles */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5 my-5">
                  <div className="bg-slate-950 border border-slate-800 rounded-2xl p-3.5 space-y-1">
                    <span className="text-[11px] font-semibold text-slate-400 block">
                      Previous Reading
                    </span>
                    <span className="text-lg font-black font-mono tabular-nums text-slate-200 block">
                      {formatOdometerReading(spotOdo.previousReading)}
                    </span>
                    <span className="text-[10px] text-slate-500">5-digit dial baseline</span>
                  </div>

                  <div className="bg-slate-950 border border-blue-500/30 rounded-2xl p-3.5 space-y-1">
                    <span className="text-[11px] font-semibold text-blue-400 block">
                      Present Reading
                    </span>
                    <span className="text-lg font-black font-mono tabular-nums text-white block">
                      {formatOdometerReading(spotOdo.presentReading)}
                    </span>
                    <span className="text-[10px] text-blue-400 font-medium">5-digit dial at inspection</span>
                  </div>

                  <div className="bg-slate-950 border border-sky-500/30 rounded-2xl p-3.5 space-y-1">
                    <span className="text-[11px] font-semibold text-sky-400 block">
                      Current Reading & Usage
                    </span>
                    <span className="text-lg font-black font-mono tabular-nums text-sky-300 block">
                      {spotOdo.consumption} m³
                    </span>
                    <span className="text-[10px] text-sky-400/80 font-mono tabular-nums font-medium">
                      Dial {formatOdometerReading(spotOdo.currentReading)} · Net used
                    </span>
                  </div>

                  <div className={`bg-slate-950 border rounded-2xl p-3.5 space-y-1 ${
                    spotSt.isPartial ? 'border-amber-500/40' : 'border-emerald-500/30'
                  }`}>
                    <span className={`text-[11px] font-semibold block ${
                      spotSt.isPartial ? 'text-amber-400' : 'text-emerald-400'
                    }`}>
                      {spotSt.isPartial ? 'Cycle Balance Due' : 'Calculated Cycle Bill'}
                    </span>
                    <span className={`text-lg font-black font-mono tabular-nums block ${
                      spotSt.isPartial ? 'text-amber-300' : 'text-emerald-300'
                    }`}>
                      ₱{(spotSt.isPartial ? spotCycleRemaining : spotCycleGross).toFixed(2)}
                    </span>
                    <span className={`text-[10px] font-medium block ${
                      spotSt.isPartial ? 'text-emerald-400' : 'text-emerald-400/80'
                    }`}>
                      {spotSt.isPaid
                        ? 'Settled in full'
                        : spotSt.isPartial
                        ? `Paid ₱${spotSt.paidAmount.toFixed(2)} of ₱${spotSt.grossTotal.toFixed(2)}`
                        : spotSt.arrears > 0.01
                        ? `Total Statement: ₱${spotSt.grossTotal.toFixed(2)}`
                        : `Due ${spotlightReading.dueDate || '20th of Month'}`}
                    </span>
                  </div>
                </div>

                {/* Footer Strip with Reading Meta & Direct Action Buttons */}
                <div className="pt-4 border-t border-slate-800 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-400 font-medium">
                    <span>Reading Date: <strong className="text-slate-200">{spotlightReading.readingDate}</strong></span>
                    <span aria-hidden="true">·</span>
                    <span>Field Officer: <strong className="text-slate-200">{spotlightReading.meterReaderName || 'Field Tech'}</strong></span>
                    <span aria-hidden="true">·</span>
                    <span>Due Date: <strong className="text-rose-400">{spotlightReading.dueDate || '20th of Month'}</strong></span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto">
                    <button
                      onClick={() => {
                        setBillDetailsReading(spotlightReading);
                        setIsBillDetailsOpen(true);
                      }}
                      className="px-4 py-2.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-blue-300 font-bold text-xs rounded-xl transition flex items-center justify-center space-x-1.5 cursor-pointer"
                      id="spotlight-bill-breakdown-btn"
                      title="View itemized fixed, volumetric, and tax breakdown"
                    >
                      <Calculator className="h-4 w-4 text-blue-400" />
                      <span>Bill Details</span>
                    </button>
                    {!spotSt.isPaid ? (
                      <>
                        {spotSt.isPartial && (
                          <button
                            onClick={() => setReceiptDetailModal(spotlightReading)}
                            className="px-4 py-2.5 bg-emerald-600/90 hover:bg-emerald-500 text-white font-bold text-xs rounded-xl shadow-xs transition flex items-center space-x-1.5 cursor-pointer"
                            title="View Official Partial Payment Receipt"
                          >
                            <ReceiptText className="h-3.5 w-3.5" />
                            <span>Official Receipt</span>
                          </button>
                        )}
                        <button
                          onClick={() => {
                            setUploadReceiptReading(spotlightReading);
                            setIsUploadReceiptOpen(true);
                          }}
                          className="flex-1 sm:flex-initial px-5 py-2.5 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs rounded-xl shadow-md transition flex items-center justify-center space-x-1.5 cursor-pointer"
                          title="Upload physical cashier receipt"
                        >
                          <Upload className="h-3.5 w-3.5" />
                          <span>
                            {spotSt.isPartial
                              ? `Settle Balance (₱${spotCycleRemaining.toFixed(2)})`
                              : `Upload Receipt (₱${spotCycleRemaining.toFixed(2)})`}
                          </span>
                        </button>
                        <button
                          onClick={() => {
                            setActiveTab('bills');
                            setConsumerBillingSection('billed');
                            setBillFilter(spotSt.isPartial ? 'partial' : 'all');
                            setHighlightedReadingId(spotlightReading.id);
                          }}
                          className="px-4 py-2.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-bold text-xs rounded-xl transition flex items-center space-x-1.5 cursor-pointer"
                        >
                          <ReceiptText className="h-3.5 w-3.5" />
                          <span>View in My Bills</span>
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          onClick={() => setReceiptDetailModal(spotlightReading)}
                          className="flex-1 sm:flex-initial px-5 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs rounded-xl shadow-md transition flex items-center justify-center space-x-1.5 cursor-pointer"
                        >
                          <ReceiptText className="h-4 w-4" />
                          <span>View Official Receipt</span>
                        </button>
                        {spotlightReading.paymentReceiptUrl && (
                          <button
                            onClick={() => setViewingReceiptReading(spotlightReading)}
                            className="px-4 py-2.5 bg-blue-950/60 hover:bg-blue-900/80 text-blue-300 border border-blue-700/60 font-bold text-xs rounded-xl transition flex items-center space-x-1.5 cursor-pointer"
                            title="View uploaded cashier slip photo"
                          >
                            <ImageIcon className="h-3.5 w-3.5" />
                            <span>Uploaded Slip</span>
                          </button>
                        )}
                        <button
                          onClick={() => {
                            setActiveTab('bills');
                            setConsumerBillingSection('history');
                            setBillFilter('all');
                            setHighlightedReadingId(spotlightReading.id);
                          }}
                          className="px-4 py-2.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-bold text-xs rounded-xl transition flex items-center space-x-1.5 cursor-pointer"
                        >
                          <ReceiptText className="h-3.5 w-3.5" />
                          <span>View in My Bills</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
              );
            })()}
            
            {/* 4 CORE OVERVIEW METRIC CARDS */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
              
              {/* Card 1: Current Month Consumption */}
              <div className="bg-slate-900 border border-slate-800 rounded-3xl p-5 shadow-md space-y-3">
                <div className="flex justify-between items-start">
                  <div>
                    <span className="text-xs font-semibold text-slate-400 block">
                      Current Consumption
                    </span>
                    <span className="text-[11px] font-mono tabular-nums text-slate-500 block mt-0.5">
                      {hasApprovedReading
                        ? `Dial ${formatOdometerReading(prevReadingVal)} → ${formatOdometerReading(presReadingVal)}`
                        : `Baseline ${formatOdometerReading(prevReadingVal)} · No inspection yet`}
                    </span>
                  </div>
                  <div className="p-2 bg-blue-500/15 text-blue-400 border border-blue-500/20 rounded-xl">
                    <Droplet className="h-5 w-5" />
                  </div>
                </div>
                <div>
                  <div className="flex items-baseline space-x-2">
                    <span className="text-3xl font-black text-white font-mono tabular-nums">
                      {currentConsumptionVal}
                    </span>
                    <span className="text-xs font-semibold text-slate-400">m³ (cubic meters)</span>
                  </div>
                  <div className="flex items-center space-x-1 text-[11px] mt-1">
                    {previousMonthRead && consumptionDiff > 0 ? (
                      <span className="text-rose-400 font-bold flex items-center tabular-nums">
                        <TrendingUp className="h-3.5 w-3.5 mr-0.5" />
                        +{consumptionDiff} m³ ({consumptionPercentChange}%)
                      </span>
                    ) : previousMonthRead && consumptionDiff < 0 ? (
                      <span className="text-emerald-400 font-bold flex items-center tabular-nums">
                        <TrendingDown className="h-3.5 w-3.5 mr-0.5" />
                        {consumptionDiff} m³ ({consumptionPercentChange}%)
                      </span>
                    ) : previousMonthRead ? (
                      <span className="text-slate-400 font-medium">Constant vs last month</span>
                    ) : (
                      <span className="text-slate-400 font-medium">{hasApprovedReading ? 'Initial baseline reading' : 'No recorded cycles yet'}</span>
                    )}
                    {previousMonthRead && <span className="text-slate-500">vs prev</span>}
                  </div>
                </div>
              </div>

              {/* Card 2: Latest Meter Reading */}
              <div className="bg-slate-900 border border-slate-800 rounded-3xl p-5 shadow-md space-y-3">
                <div className="flex justify-between items-start">
                  <div>
                    <span className="text-xs font-semibold text-slate-400 block">
                      Latest Meter Reading
                    </span>
                    <span className="text-[11px] font-mono tabular-nums text-sky-400/90 block mt-0.5">
                      Baseline Dial: {formatOdometerReading(prevReadingVal)}
                    </span>
                  </div>
                  <div className="p-2 bg-sky-500/15 text-sky-400 border border-sky-500/20 rounded-xl">
                    <Activity className="h-5 w-5" />
                  </div>
                </div>
                <div>
                  <div className="flex items-baseline space-x-2">
                    <span className="text-3xl font-black text-white font-mono tabular-nums">
                      {hasApprovedReading ? formatOdometerReading(currReadingVal) : '—'}
                    </span>
                    <span className="text-xs font-semibold text-slate-400">
                      {hasApprovedReading ? '5-Digit Dial' : 'No readings yet'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-slate-400 mt-1 font-medium">
                    <span>
                      {latestRead ? `Recorded: ${latestRead.readingDate}` : 'Awaiting first approved meter inspection'}
                    </span>
                    {latestRead && isOfficialBillIssued(latestRead) ? (
                      <span className="text-[10px] font-bold text-sky-400">
                        Billed
                      </span>
                    ) : pendingInspectionRead ? (
                      <span className="text-[10px] font-bold text-amber-400">
                        New Read Pending
                      </span>
                    ) : null}
                  </div>
                </div>
              </div>

              {/* Card 3: Current Bill Amount */}
              <div 
                onClick={() => {
                  if (latestBill && !isAccountPending && currentBillSettlement) {
                    if (currentBillSettlement.isPaid || currentBillSettlement.isPartial) {
                      setReceiptDetailModal(latestBill);
                    } else {
                      setBillDetailsReading(latestBill);
                      setIsBillDetailsOpen(true);
                    }
                  }
                }}
                className={`bg-slate-900 border rounded-3xl p-5 shadow-md space-y-3 relative overflow-hidden ${
                  currentBillSettlement?.isPartial
                    ? 'border-amber-500/40'
                    : 'border-slate-800'
                } ${
                  latestBill && !isAccountPending
                    ? 'hover:border-indigo-500/60 hover:bg-slate-900/90 transition-all cursor-pointer group'
                    : ''
                }`}
                id="card-current-bill-amount"
                title={latestBill && !isAccountPending ? 'Click to view official payment receipt or full itemized bill' : 'Billing statement will be available once issued by Administration'}
              >
                <div className="flex justify-between items-start">
                  <div>
                    <span className="text-xs font-semibold text-slate-400 block">
                      {currentBillSettlement?.isPartial ? 'Remaining Bill Balance' : 'Current Bill Amount'}
                    </span>
                    {latestBill && !isAccountPending && currentBillSettlement ? (
                      currentBillSettlement.isPaid ? (
                        <span className="text-[11px] font-semibold text-emerald-400 group-hover:text-emerald-300 flex items-center mt-0.5">
                          <span>Settled {latestBill.orNumber ? `· ${latestBill.orNumber}` : '· Official OR'}</span>
                          <ArrowRight className="h-3 w-3 ml-1 group-hover:translate-x-0.5 transition-transform" />
                        </span>
                      ) : currentBillSettlement.isPartial ? (
                        <span className="text-[11px] font-semibold text-amber-400 group-hover:text-amber-300 flex items-center mt-0.5">
                          <span>Paid ₱{currentBillSettlement.paidAmount.toFixed(2)} · View Receipt</span>
                          <ArrowRight className="h-3 w-3 ml-1 group-hover:translate-x-0.5 transition-transform" />
                        </span>
                      ) : (
                        <span className="text-[11px] font-semibold text-indigo-400 group-hover:text-indigo-300 flex items-center mt-0.5">
                          <span>View 3-Pillar Breakdown</span>
                          <ArrowRight className="h-3 w-3 ml-1 group-hover:translate-x-0.5 transition-transform" />
                        </span>
                      )
                    ) : (
                      <span className="text-[11px] font-medium text-slate-500 block mt-0.5">
                        Awaiting Admin Billing
                      </span>
                    )}
                  </div>
                  <div className={`p-2 rounded-xl border ${
                    currentBillSettlement?.isPaid
                      ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/20 group-hover:bg-emerald-600 group-hover:text-white transition-colors'
                      : currentBillSettlement?.isPartial
                        ? 'bg-amber-500/15 text-amber-400 border-amber-500/25 group-hover:bg-amber-600 group-hover:text-white transition-colors'
                        : latestBill && !isAccountPending
                          ? 'bg-indigo-500/15 text-indigo-400 border-indigo-500/20 group-hover:bg-indigo-600 group-hover:text-white transition-colors'
                          : 'bg-indigo-500/15 text-indigo-400 border-indigo-500/20 opacity-70'
                  }`}>
                    <Calculator className="h-5 w-5" />
                  </div>
                </div>
                <div>
                  <div className="flex items-baseline space-x-2">
                    <span className={`text-3xl font-black font-mono tabular-nums ${
                      currentBillSettlement
                        ? currentBillSettlement.isPaid
                          ? 'text-emerald-400'
                          : currentBillSettlement.isPartial
                            ? 'text-amber-300'
                            : 'text-indigo-300'
                        : 'text-slate-400'
                    }`}>
                      ₱{currentBillAmount.toFixed(2)}
                    </span>
                    {currentBillSettlement?.isPartial ? (
                      <span className="text-[11px] font-mono text-slate-400">
                        of ₱{currentBillCycleGross.toFixed(2)}
                      </span>
                    ) : currentBillSettlement && !currentBillSettlement.isPaid && currentBillSettlement.arrears > 0.01 ? (
                      <span className="text-[11px] font-mono text-slate-400">
                        (+₱{currentBillSettlement.arrears.toFixed(2)} arrears)
                      </span>
                    ) : null}
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-slate-400 mt-1 font-medium">
                    <span>
                      Cycle: {latestBill ? latestBill.billingPeriod : 'No Billing Issued Yet'}
                    </span>
                    <span className={`text-[10px] font-semibold ${
                      currentBillSettlement?.isPaid
                        ? 'text-emerald-400'
                        : currentBillSettlement?.isPartial
                          ? 'text-amber-400'
                          : 'text-slate-500'
                    }`}>
                      {currentBillSettlement
                        ? currentBillSettlement.isPaid
                          ? 'Paid · View Receipt'
                          : currentBillSettlement.isPartial
                            ? 'Partial · View Receipt'
                            : 'Basic + 2% Tax'
                        : 'No Receipt Yet'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Card 4: Outstanding Balance */}
              <div className={`bg-slate-900 border rounded-3xl p-5 shadow-md space-y-3 ${
                outstandingSum > 0 
                  ? partialBills.length > 0 && unpaidFullBills.length === 0
                    ? 'border-amber-500/40'
                    : 'border-rose-500/40' 
                  : 'border-emerald-500/40'
              }`}>
                <div className="flex justify-between items-start">
                  <div>
                    <span className="text-xs font-semibold text-slate-400 block">
                      Outstanding Balance
                    </span>
                    {partialBills.length > 0 && (
                      <span className="text-[11px] font-semibold text-emerald-400 block mt-0.5">
                        Partial credit deducted
                      </span>
                    )}
                  </div>
                  <div className={`p-2 rounded-xl border ${
                    outstandingSum > 0
                      ? partialBills.length > 0 && unpaidFullBills.length === 0
                        ? 'bg-amber-500/15 text-amber-400 border-amber-500/25'
                        : 'bg-rose-500/15 text-rose-400 border-rose-500/25'
                      : 'bg-emerald-500/15 text-emerald-400 border-emerald-500/25'
                  }`}>
                    <ReceiptText className="h-5 w-5" />
                  </div>
                </div>
                <div>
                  <div className="flex items-baseline space-x-1">
                    <span className={`text-3xl font-black font-mono tabular-nums ${
                      outstandingSum > 0
                        ? partialBills.length > 0 && unpaidFullBills.length === 0
                          ? 'text-amber-300'
                          : 'text-rose-400'
                        : 'text-emerald-400'
                    }`}>
                      ₱{outstandingSum.toFixed(2)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between mt-1">
                    <span className="text-[11px] text-slate-300 font-medium">
                      {outstandingSum > 0 
                        ? `${unpaidBills.length} bill(s)${partialBills.length > 0 ? ` (${partialBills.length} partial)` : ''}`
                        : 'Account cleared'}
                    </span>
                    {outstandingSum > 0 && (
                      <button
                        onClick={() => {
                          setActiveTab('bills');
                          if (unpaidBills.length > 0) handleStartPayment(unpaidBills[0], 'full');
                        }}
                        className="text-xs font-bold text-rose-400 hover:text-rose-300 hover:underline cursor-pointer"
                      >
                        Settle Now →
                      </button>
                    )}
                  </div>
                </div>
              </div>

            </div>

            {/* PERMANENT METER READING BASIS & CONTINUITY PANEL (Previous -> Present -> Current) */}
            {!isAccountPending && (
              <div
                className="bg-slate-900 border border-slate-800 rounded-3xl p-5 sm:p-6 shadow-md space-y-4"
                id="consumer-reading-continuity-panel"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3.5 border-b border-slate-800">
                  <div>
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                      <h3 className="text-sm font-bold text-white">
                        Meter Reading Basis & Consumption Continuity
                      </h3>
                      <span aria-hidden="true" className="text-slate-600">·</span>
                      <span className="text-xs font-mono tabular-nums text-sky-400 font-semibold">
                        Meter #{consumerRecord?.meterNumber || latestRead?.meterNumber || 'Assigned'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Your Previous Reading sets the baseline, Present Reading records usage at inspection, and Current Reading tracks latest water consumption for billing and leak detection.
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => setActiveTab('usage')}
                    className="px-4 py-2 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-bold text-xs rounded-xl transition flex items-center space-x-1.5 cursor-pointer self-start sm:self-center shrink-0"
                  >
                    <BarChart3 className="h-3.5 w-3.5 text-sky-400" />
                    <span>View Monthly Usage</span>
                    <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
                  </button>
                </div>

                {/* 3-Column Reading Continuity Basis */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {/* 1. Previous Reading (Baseline) */}
                  <div className="bg-slate-950/90 border border-slate-800 rounded-2xl p-4 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                        Previous Reading
                      </span>
                      <span className="text-[11px] font-medium text-slate-500">
                        Baseline Index
                      </span>
                    </div>
                    <div className="flex items-baseline space-x-2">
                      <span className="text-2xl font-black font-mono tabular-nums text-slate-200">
                        {formatOdometerReading(prevReadingVal)}
                      </span>
                      <span className="text-xs font-semibold text-slate-400">Dial (00000–99999)</span>
                    </div>
                    <p className="text-[11px] text-slate-500 leading-snug">
                      {previousMonthRead
                        ? `Carried forward from ${previousMonthRead.billingPeriod} (${previousMonthRead.readingDate})`
                        : consumerRecord?.registrationDate
                        ? `Initial connection dial baseline registered on ${consumerRecord.registrationDate}`
                        : 'Preserved baseline dial index prior to latest inspection'}
                    </p>
                  </div>

                  {/* 2. Present Reading (Inspection) */}
                  <div className="bg-slate-950/90 border border-blue-500/30 rounded-2xl p-4 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-blue-400">
                        Present Reading
                      </span>
                      <span className="text-[11px] font-medium text-blue-300/80">
                        Inspection Index
                      </span>
                    </div>
                    <div className="flex items-baseline space-x-2">
                      <span className="text-2xl font-black font-mono tabular-nums text-white">
                        {hasApprovedReading ? formatOdometerReading(presReadingVal) : '—'}
                      </span>
                      <span className="text-xs font-semibold text-slate-400">
                        {hasApprovedReading ? 'Dial (00000–99999)' : 'Not yet inspected'}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400 leading-snug">
                      {latestRead
                        ? `Recorded on ${latestRead.readingDate} (${latestRead.billingPeriod})`
                        : 'Awaiting first approved field meter inspection'}
                    </p>
                  </div>

                  {/* 3. Current Reading & Latest Consumption */}
                  <div className="bg-slate-950/90 border border-sky-500/30 rounded-2xl p-4 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-sky-400">
                        Current Reading & Usage
                      </span>
                      <span className="text-[11px] font-mono tabular-nums font-semibold text-sky-300">
                        {hasApprovedReading ? `Dial: ${formatOdometerReading(currReadingVal)}` : 'No Dial Read'}
                      </span>
                    </div>
                    <div className="flex items-baseline justify-between gap-2">
                      <div className="flex items-baseline space-x-2">
                        <span className="text-2xl font-black font-mono tabular-nums text-sky-300">
                          {currentConsumptionVal}
                        </span>
                        <span className="text-xs font-semibold text-slate-300">m³ used</span>
                      </div>
                      <span className="text-[11px] font-mono tabular-nums text-slate-400">
                        {!hasApprovedReading
                          ? 'No readings recorded yet'
                          : isOdometerRollover
                          ? `Rollover ${formatOdometerReading(prevReadingVal)} → ${formatOdometerReading(presReadingVal)} = ${currentConsumptionVal} m³`
                          : `${formatOdometerReading(presReadingVal)} − ${formatOdometerReading(prevReadingVal)} = ${currentConsumptionVal} m³`}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400 leading-snug">
                      {latestBill
                        ? `Cycle Bill: ₱${currentBillCycleGross.toFixed(2)} (${latestBill.paymentStatus === 'paid' ? 'Paid' : 'Billed'})`
                        : latestRead
                        ? `Estimated Charge: ₱${calculateCostOf(latestRead, consumerRecord?.consumerType).toFixed(2)}`
                        : 'No bill calculated until your first approved reading'}
                    </p>
                  </div>
                </div>

                {/* Comparison, Expense Management & Leak / Problem Detection Strip */}
                <div className="pt-3 border-t border-slate-800/80 flex flex-col lg:flex-row lg:items-center justify-between gap-3 text-xs">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                    {isAbnormalSpike ? (
                      <span className="text-rose-400 font-bold flex items-center gap-1.5">
                        <AlertTriangle className="h-4 w-4 shrink-0" />
                        <span>High Usage Alert — Possible Concealed Leak Detected:</span>
                      </span>
                    ) : consumptionDiff < 0 && previousMonthRead ? (
                      <span className="text-emerald-400 font-bold flex items-center gap-1.5">
                        <CheckCircle2 className="h-4 w-4 shrink-0" />
                        <span>Lower Water Usage vs Prior Cycle:</span>
                      </span>
                    ) : (
                      <span className="text-slate-300 font-semibold flex items-center gap-1.5">
                        <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0" />
                        <span>Reading Continuity & Leak Check:</span>
                      </span>
                    )}
                    <span className="text-slate-400">
                      {isAbnormalSpike
                        ? `Latest usage (${currentConsumptionVal} m³) rose sharply${previousMonthRead ? ` from ${prevMonthConsumptionVal} m³` : ''}. Inspect indoor fixtures, float valves, and service lines.`
                        : previousMonthRead
                        ? `Compared to ${previousMonthRead.billingPeriod} (${prevMonthConsumptionVal} m³), usage changed by ${consumptionDiff > 0 ? `+${consumptionDiff}` : consumptionDiff} m³.`
                        : latestRead
                        ? `Baseline Dial ${formatOdometerReading(prevReadingVal)} → Present Dial ${formatOdometerReading(presReadingVal)} established for account initial billing cycle with normal consumption.`
                        : 'Previous baseline will automatically chain forward when your meter is read.'}
                    </span>
                  </div>

                  {pendingInspectionRead && (() => {
                    const pendOdo = resolveReadingOdometer(pendingInspectionRead);
                    return (
                      <div className="text-[11px] font-mono tabular-nums text-amber-300 bg-amber-950/40 border border-amber-700/40 rounded-xl px-3 py-1.5 shrink-0">
                        New Field Inspection Logged (Dial {formatOdometerReading(pendOdo.previousReading)} → {formatOdometerReading(pendOdo.presentReading)} · {pendOdo.consumption} m³) — Awaiting Admin Approval
                      </div>
                    );
                  })()}
                </div>
              </div>
            )}

            {/* OFFICIAL DISTRICT ADVISORIES & ANNOUNCEMENTS BULLETIN */}
            {announcements.length > 0 && (
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-md space-y-4" id="dashboard-advisories-section">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3.5 border-b border-slate-800">
                  <div className="flex items-start gap-3">
                    <div className="p-2.5 bg-blue-500/15 text-blue-400 rounded-xl border border-blue-500/25 shrink-0">
                      <Bell className="h-5 w-5" />
                    </div>
                    <div className="space-y-0.5">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-400">
                        <span className="font-semibold text-blue-400">Public Bulletins</span>
                        <span aria-hidden="true" className="text-slate-600">·</span>
                        <span className="font-mono tabular-nums">
                          {announcements.length} Active Bulletin{announcements.length === 1 ? '' : 's'}
                        </span>
                      </div>
                      <h3 className="text-base font-bold text-white leading-snug">
                        Official District Advisories &amp; Announcements
                      </h3>
                      <p className="text-xs text-slate-400 leading-relaxed">
                        Live public service bulletins, scheduled maintenance advisories, and board announcements from Tagoloan Water District.
                      </p>
                    </div>
                  </div>
                  <button
                    onClick={() => {
                      setActiveTab('notifications');
                      setNotifFilter('announcement');
                    }}
                    className="px-4 py-2 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-bold rounded-xl transition flex items-center gap-1.5 cursor-pointer self-start sm:self-auto shrink-0 whitespace-nowrap"
                  >
                    <span>View All Advisories</span>
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {announcements.slice(0, 3).map((ann, idx) => {
                    const cat = (ann.category || (ann as any).type || 'info').toLowerCase();
                    const isAlert = cat === 'disruption' || cat === 'alert' || cat === 'emergency' || cat === 'urgent';
                    const isMaint = cat === 'maintenance' || cat === 'warning';
                    const isEvent = cat === 'event';
                    const catLabel = isAlert
                      ? 'Service Interruption'
                      : isMaint
                      ? 'Preventive Maintenance'
                      : isEvent
                      ? 'Community Event'
                      : 'General Notice';
                    return (
                      <div
                        key={`dash-ann-${ann.id || idx}`}
                        onClick={() =>
                          handleOpenNotificationDetailModal({
                            id: `ADVISORY-PREVIEW-${ann.id || idx}`,
                            accountNumber: consumerRecord?.accountNumber || 'ALL',
                            title: ann.title,
                            message: ann.content,
                            type: 'announcement',
                            timestamp: ann.date || new Date().toISOString().split('T')[0],
                            read: true,
                          })
                        }
                        title="Click to read complete advisory"
                        className={`rounded-2xl p-4 border flex flex-col justify-between gap-3 transition bg-slate-950/80 cursor-pointer ${
                          isAlert
                            ? 'border-rose-500/40 hover:border-rose-400'
                            : isMaint
                            ? 'border-amber-500/40 hover:border-amber-400'
                            : isEvent
                            ? 'border-emerald-500/35 hover:border-emerald-400'
                            : 'border-slate-800 hover:border-blue-500/60'
                        }`}
                      >
                        <div className="space-y-2">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className={`font-semibold ${
                              isAlert
                                ? 'text-rose-400'
                                : isMaint
                                ? 'text-amber-400'
                                : isEvent
                                ? 'text-emerald-400'
                                : 'text-sky-400'
                            }`}>
                              {catLabel}
                            </span>
                            <span className="font-mono tabular-nums text-slate-400">{ann.date}</span>
                          </div>
                          <h4 className="text-sm font-bold text-white leading-snug">{ann.title}</h4>
                          <p className="text-[13px] text-slate-300 leading-relaxed line-clamp-3">{ann.content}</p>
                        </div>
                        <div className="pt-2 border-t border-slate-800/80 flex items-center justify-between text-xs text-slate-400">
                          <span>By {ann.postedBy || (ann as any).author || 'TWD Administration'}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* CONSUMER SERVICE ASSISTANCE & REPORT CONCERN DASHBOARD BANNER */}
            <div className="bg-slate-900 text-slate-100 border border-slate-800 rounded-2xl p-6 shadow-md flex flex-col md:flex-row items-start md:items-center justify-between gap-6" id="dashboard-reports-banner">
              <div className="flex items-start gap-3.5 min-w-0">
                <div className="p-2.5 bg-blue-500/15 text-blue-400 rounded-xl border border-blue-500/30 shrink-0 mt-0.5">
                  <MessageSquare className="h-5 w-5" />
                </div>
                <div className="space-y-1.5 max-w-2xl min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-400">
                    <span className="font-semibold text-blue-400">24/7 Consumer Assistance Desk</span>
                    {unreadReportsCount > 0 && (
                      <>
                        <span aria-hidden="true" className="text-slate-600">·</span>
                        <span className="font-bold text-amber-300 font-mono tabular-nums">
                          {unreadReportsCount} Admin Reply Awaiting Review
                        </span>
                      </>
                    )}
                    {reports.length > 0 && (
                      <>
                        <span aria-hidden="true" className="text-slate-600">·</span>
                        <span className="font-mono tabular-nums text-slate-300">
                          Latest: {reports[0].ticketNumber}
                        </span>
                      </>
                    )}
                  </div>
                  <h3 className="text-base sm:text-lg font-bold text-white leading-snug">
                    Need Help? Report a Water Leak, Pressure Drop, or Billing Concern
                  </h3>
                  <p className="text-sm text-slate-300 leading-[1.6]">
                    Have an issue at your service connection? File an official report directly to Tagoloan Water District. Admins and maintenance crew receive instant alerts and reply directly to your ticket with status updates.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 shrink-0 w-full md:w-auto">
                <button
                  onClick={() => {
                    setActiveTab('reports');
                  }}
                  className="px-4 py-2.5 bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs rounded-xl transition flex items-center justify-center gap-2 shadow-md cursor-pointer flex-1 md:flex-initial whitespace-nowrap"
                >
                  <Plus className="h-4 w-4" />
                  <span>Report An Issue</span>
                </button>
                <button
                  onClick={() => {
                    setActiveTab('reports');
                    if (reports.length > 0) {
                      setSelectedReportId(reports[0].id);
                    }
                  }}
                  className="px-4 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-100 font-bold text-xs rounded-xl border border-slate-700 transition flex items-center justify-center gap-1.5 cursor-pointer flex-1 md:flex-initial whitespace-nowrap"
                >
                  <Eye className="h-4 w-4 text-sky-400" />
                  <span>View My Tickets ({reports.length})</span>
                </button>
              </div>
            </div>

            {/* EMBEDDED DASHBOARD BILL DETAILS BREAKDOWN COMPONENT — ONLY DISPLAY RECEIPT/STATEMENT WHEN ADMIN HAS ISSUED BILLING */}
            {consumerRecord && (
              latestBill && !isAccountPending ? (
                <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 shadow-md space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-800">
                    <div className="flex items-center space-x-3">
                      <div className="p-2.5 bg-indigo-500/15 text-indigo-400 border border-indigo-500/25 rounded-2xl">
                        <Calculator className="h-6 w-6" />
                      </div>
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-base font-bold text-white">
                            Current Water Bill Details & Tariff Itemization
                          </h3>
                          <span aria-hidden="true" className="text-slate-600">·</span>
                          <span className="text-xs font-semibold text-indigo-400">
                            Fixed + Volumetric + Taxes
                          </span>
                        </div>
                        <p className="text-xs text-slate-400">
                          Itemized accounting breakdown of your assessed water charges for <strong className="text-white font-bold">{latestBill.billingPeriod}</strong> ({consumerRecord.consumerType} classification)
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {latestBill.paymentStatus === 'paid' && (
                        <button
                          onClick={() => setReceiptDetailModal(latestBill)}
                          className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold rounded-xl transition flex items-center space-x-1.5 shadow-sm cursor-pointer"
                          title="Open Official Cashier Receipt (OR)"
                        >
                          <ReceiptText className="h-3.5 w-3.5" />
                          <span>View Official Receipt {latestBill.orNumber ? `(${latestBill.orNumber})` : ''}</span>
                        </button>
                      )}
                      <button
                        onClick={() => {
                          setBillDetailsReading(latestBill);
                          setIsBillDetailsOpen(true);
                        }}
                        className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-indigo-300 border border-slate-700 text-xs font-bold rounded-xl transition flex items-center space-x-1.5 cursor-pointer"
                        title="Open full interactive breakdown modal"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        <span>Expand Modal View</span>
                      </button>
                    </div>
                  </div>

                  <BillDetails
                    reading={latestBill}
                    consumer={consumerRecord}
                    calculateCostOf={calculateCostOf}
                    isModal={false}
                    onPayBill={(r) => {
                      setActiveTab('bills');
                      handleStartPayment(r, 'full');
                    }}
                  />
                </div>
              ) : (
                <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 sm:p-8 shadow-md" id="dashboard-no-billing-notice">
                  <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                    <div className="flex items-start space-x-4">
                      <div className="p-3 bg-slate-950 border border-slate-800 text-slate-400 rounded-2xl shrink-0">
                        <ReceiptText className="h-6 w-6" />
                      </div>
                      <div className="space-y-1.5 max-w-2xl">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-base font-bold text-white">
                            No Official Billing Statement or Receipt Issued Yet
                          </h3>
                          <span aria-hidden="true" className="text-slate-600">·</span>
                          <span className="text-xs font-semibold text-amber-400">
                            Awaiting Admin Billing
                          </span>
                        </div>
                        <p className="text-xs text-slate-400 leading-relaxed">
                          For transparency, your Water Billing Notice and official receipt are hidden until Tagoloan Water District Administration generates and issues a billing statement for Account <strong className="text-slate-200 font-mono">#{consumerRecord.accountNumber || 'PENDING'}</strong>.
                          {latestRead
                            ? ` Your latest verified meter reading (${latestRead.consumption} m³ recorded on ${latestRead.readingDate}) is on file and awaiting official billing issuance by Administration.`
                            : ' No billing cycle has been issued for your account yet.'}
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              )
            )}

            {/* TWO ANALYTICAL VISUAL CHARTS: CONSUMPTION CHART & BILLING CHART */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              
              {/* Monthly Consumption Chart */}
              <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 shadow-md space-y-4">
                <div className="flex justify-between items-center">
                  <div>
                    <h3 className="text-sm font-bold text-white">
                      Monthly Consumption Trend
                    </h3>
                    <p className="text-[11px] text-slate-400 font-medium">
                      Historical volume consumed in cubic meters (m³)
                    </p>
                  </div>
                  <span className="text-xs font-mono tabular-nums font-semibold text-blue-400">
                    6-Cycle View
                  </span>
                </div>

                {chartReadings.length > 0 ? (
                  <div className="bg-slate-950 border border-slate-800 rounded-2xl p-5 pt-8 h-64 flex items-end justify-around relative">
                    <div className="absolute left-4 top-3 text-[10px] font-mono text-slate-500">
                      Y-Axis: m³ Consumption
                    </div>
                    {chartReadings.map((r, idx) => {
                      const maxVal = Math.max(...chartReadings.map(c => c.consumption), 30);
                      const barHeight = Math.max(20, Math.min(180, (r.consumption / maxVal) * 170));
                      const isAbnormal = r.status === 'flagged_abnormal' || r.consumption > 40;

                      return (
                        <div key={`chart-cons-${r.id || r.billingPeriod || idx}`} className="flex flex-col items-center space-y-2 w-14 group">
                          <span className="text-[10px] font-mono tabular-nums font-bold text-slate-300 opacity-85 group-hover:opacity-100 transition">
                            {r.consumption} m³
                          </span>
                          <div 
                            className={`w-8 rounded-t-lg transition-all duration-500 ${
                              isAbnormal 
                                ? 'bg-rose-500 hover:bg-rose-400 shadow-sm' 
                                : 'bg-blue-500 hover:bg-blue-400 shadow-sm'
                            }`}
                            style={{ height: `${barHeight}px` }}
                            title={`${r.billingPeriod}: ${r.consumption} m³`}
                          ></div>
                          <span className="text-[10px] font-medium text-slate-400 truncate w-full text-center">
                            {r.billingPeriod.split(' ')[0]}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="h-64 bg-slate-950 border border-slate-800 rounded-2xl flex items-center justify-center text-xs text-slate-500">
                    No consumption data recorded yet.
                  </div>
                )}
              </div>

              {/* Monthly Billing Chart */}
              <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 shadow-md space-y-4">
                <div className="flex justify-between items-center">
                  <div>
                    <h3 className="text-sm font-bold text-white">
                      Monthly Billing History
                    </h3>
                    <p className="text-[11px] text-slate-400 font-medium">
                      Calculated tariff costs in Philippine Pesos (₱)
                    </p>
                  </div>
                  <span className="text-xs font-mono tabular-nums font-semibold text-indigo-400">
                    Tariff Tier
                  </span>
                </div>

                {chartBillings.length > 0 ? (
                  <div className="bg-slate-950 border border-slate-800 rounded-2xl p-5 pt-8 h-64 flex items-end justify-around relative">
                    <div className="absolute left-4 top-3 text-[10px] font-mono text-slate-500">
                      Y-Axis: Billed Amount (₱)
                    </div>
                    {chartBillings.map((r, idx) => {
                      const chartSt = getCanonicalBillSettlement(r, consumerRecord.consumerType);
                      const cost = chartSt.grossTotal;
                      const maxCost = Math.max(...chartBillings.map(c => getCanonicalBillSettlement(c, consumerRecord.consumerType).grossTotal), 500);
                      const barHeight = Math.max(20, Math.min(180, (cost / maxCost) * 170));
                      const isPaid = chartSt.isPaid;

                      return (
                        <div key={`chart-cost-${r.id || r.billingPeriod || idx}`} className="flex flex-col items-center space-y-2 w-14 group">
                          <span className="text-[10px] font-mono tabular-nums font-bold text-slate-300 opacity-85 group-hover:opacity-100 transition">
                            ₱{cost > 999 ? `${(cost/1000).toFixed(1)}k` : cost.toFixed(0)}
                          </span>
                          <div 
                            className={`w-8 rounded-t-lg transition-all duration-500 ${
                              isPaid 
                                ? 'bg-emerald-500 hover:bg-emerald-400 shadow-sm' 
                                : 'bg-amber-500 hover:bg-amber-400 shadow-sm'
                            }`}
                            style={{ height: `${barHeight}px` }}
                            title={`${r.billingPeriod}: ₱${cost.toFixed(2)} (${isPaid ? 'PAID' : 'UNPAID'})`}
                          ></div>
                          <span className="text-[10px] font-medium text-slate-400 truncate w-full text-center">
                            {r.billingPeriod.split(' ')[0]}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="h-64 bg-slate-950 border border-slate-800 rounded-2xl flex items-center justify-center text-xs text-slate-500">
                    No official billings issued by Administration yet.
                  </div>
                )}
              </div>

            </div>

            {/* RECENT BILLS LIST & RECENT READINGS LIST */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              
              {/* Recent Bills List (7 Cols) */}
              <div className="lg:col-span-7 bg-slate-900 border border-slate-800 rounded-3xl p-6 shadow-md space-y-4">
                <div className="flex justify-between items-center">
                  <h3 className="text-sm font-bold text-white flex items-center gap-2">
                    <ReceiptText className="h-4 w-4 text-blue-400" />
                    <span>Recent Bills</span>
                  </h3>
                  <button 
                    onClick={() => setActiveTab('bills')}
                    className="text-xs font-bold text-blue-400 hover:text-blue-300 flex items-center cursor-pointer"
                  >
                    <span>View All Bills</span>
                    <ChevronRight className="h-3.5 w-3.5 ml-0.5" />
                  </button>
                </div>

                <div className="divide-y divide-slate-800">
                  {billedReadings.length === 0 ? (
                    <div className="py-8 text-center text-xs text-slate-400 space-y-2">
                      <ReceiptText className="h-8 w-8 mx-auto text-slate-600" />
                      <p className="font-semibold text-slate-300">No billing statements issued yet.</p>
                      <p className="text-[11px] text-slate-500">Statements and receipts will appear here automatically once billing is issued by Administration.</p>
                    </div>
                  ) : (
                    billedReadings.slice(0, 3).map((r, idx) => {
                      const st = getCanonicalBillSettlement(r, consumerRecord.consumerType);
                      const inc = accountBillIncMap.get(String(r.id));
                      const cost = inc ? inc.ownCycleGross : Math.round((st.basicCharge + st.franchiseTax) * 100) / 100;
                      const isPaid = st.isPaid;
                      const isPartial = st.isPartial;
                      const paidAmt = isPaid ? Math.max(cost, inc ? inc.paidCredited : st.paidAmount) : (inc ? inc.paidCredited : st.paidAmount);
                      const remainingDue = inc ? inc.incrementalRemaining : st.remainingBalance;

                      const isHighlight = highlightedReadingId === r.id;

                      return (
                        <div 
                          key={`dash-bill-${r.id || idx}`} 
                          onClick={() => {
                            setBillDetailsReading(r);
                            setIsBillDetailsOpen(true);
                          }}
                          title="Click to view complete bill statement & account details"
                          className={`py-3.5 px-3 rounded-2xl transition flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 cursor-pointer ${
                            isHighlight ? 'bg-blue-950/50 border border-blue-500/50 shadow-xs' : 'hover:bg-slate-800/60'
                          }`}
                        >
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className={`text-xs font-bold ${isHighlight ? 'text-blue-300' : 'text-white'}`}>
                                {r.billingPeriod} Statement
                              </span>
                              <span aria-hidden="true" className="text-slate-600">·</span>
                              <span className={`text-[11px] font-semibold ${
                                isPaid 
                                  ? 'text-emerald-400' 
                                  : isPartial
                                  ? 'text-amber-400'
                                  : 'text-rose-400'
                              }`}>
                                {isPaid ? 'Paid in Full' : isPartial ? `Partial (₱${remainingDue.toFixed(2)} Due)` : 'Unpaid'}
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-400 font-medium">
                              Consumption: <strong className="text-slate-200 font-mono tabular-nums font-bold">{r.consumption} m³</strong> · Due: <span className="text-slate-300 font-semibold">{r.dueDate || '20th of Month'}</span>
                            </p>
                            {isPartial && (
                              <p className="text-[11px] text-amber-400 font-semibold font-mono tabular-nums">
                                Credited: ₱{paidAmt.toFixed(2)} · Remaining: ₱{remainingDue.toFixed(2)}
                              </p>
                            )}
                          </div>

                          <div className="flex items-center space-x-3 text-right shrink-0 w-full sm:w-auto justify-between sm:justify-end">
                            <div>
                              <span className="font-mono tabular-nums font-black text-white text-sm block">
                                {isPartial ? `₱${remainingDue.toFixed(2)}` : `₱${cost.toFixed(2)}`}
                              </span>
                              <span className="text-[10px] text-slate-400 font-mono tabular-nums font-medium block">
                                {isPaid 
                                  ? (r.paymentDate ? `Paid ${r.paymentDate}` : 'Settled')
                                  : isPartial 
                                  ? `Total Bill ₱${cost.toFixed(2)}` 
                                  : 'Amount Payable'}
                              </span>
                            </div>
                            {isPaid ? (
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setReceiptDetailModal(r);
                                }}
                                className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs rounded-xl shadow-xs transition inline-flex items-center space-x-1.5 cursor-pointer"
                                id={`dashboard-receipt-btn-${r.id}`}
                                title="Click to view Official Electronic Payment Receipt"
                              >
                                <ReceiptText className="h-4 w-4" />
                                <span>Receipt</span>
                              </button>
                            ) : isPartial ? (
                              <div className="flex items-center space-x-2">
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setReceiptDetailModal(r);
                                  }}
                                  className="px-2.5 py-2 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-bold text-xs rounded-xl transition cursor-pointer"
                                  title="View Partial Payment Receipt"
                                >
                                  <ReceiptText className="h-4 w-4" />
                                </button>
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setActiveTab('bills');
                                    handleStartPayment(r, 'full');
                                  }}
                                  className="px-3.5 py-2 bg-amber-600 hover:bg-amber-500 text-white font-bold text-xs rounded-xl shadow-xs transition inline-flex items-center space-x-1.5 cursor-pointer"
                                  id={`dashboard-pay-partial-${r.id}`}
                                >
                                  <CreditCard className="h-4 w-4" />
                                  <span>Pay ₱{remainingDue.toFixed(2)}</span>
                                </button>
                              </div>
                            ) : (
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setActiveTab('bills');
                                  handleStartPayment(r, 'full');
                                }}
                                className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs rounded-xl shadow-xs transition inline-flex items-center space-x-1.5 cursor-pointer"
                                id={`dashboard-pay-btn-${r.id}`}
                              >
                                <CreditCard className="h-4 w-4" />
                                <span>Pay Bill</span>
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Recent Readings List (5 Cols) */}
              <div className="lg:col-span-5 bg-slate-900 border border-slate-800 rounded-3xl p-6 shadow-md space-y-4">
                <div className="flex justify-between items-center">
                  <h3 className="text-sm font-bold text-white flex items-center gap-2">
                    <Activity className="h-4 w-4 text-sky-400" />
                    <span>Recent Readings</span>
                  </h3>
                  <button 
                    onClick={() => setActiveTab('usage')}
                    className="text-xs font-bold text-blue-400 hover:text-blue-300 flex items-center cursor-pointer"
                  >
                    <span>Full Ledger</span>
                    <ChevronRight className="h-3.5 w-3.5 ml-0.5" />
                  </button>
                </div>

                <div className="divide-y divide-slate-800">
                  {readings.length === 0 ? (
                    <div className="py-8 text-center text-xs text-slate-400 space-y-2">
                      <Activity className="h-8 w-8 mx-auto text-slate-600" />
                      <p className="font-semibold text-slate-300">No physical readings logged yet.</p>
                      <p className="text-[11px] text-slate-500">Field meter recordings will appear here in chronological order.</p>
                    </div>
                  ) : (
                    readings.slice(0, 4).map((r, idx) => {
                      const odo = resolveReadingOdometer(r);
                      return (
                        <div
                          key={`dash-read-${r.id || idx}`}
                          onClick={() => setSelectedUsageReadingModal(r)}
                          title="Click to inspect full meter reading details"
                          className="py-3.5 px-3 rounded-xl space-y-1 hover:bg-slate-800/60 transition cursor-pointer"
                        >
                          <div className="flex justify-between items-center">
                            <span className="text-xs font-bold text-slate-200">
                              {r.billingPeriod || r.readingDate}
                              <span className="text-[10px] text-slate-500 font-normal ml-1.5">({r.readingDate})</span>
                            </span>
                            <span className={`text-[11px] font-semibold ${
                              r.status === 'flagged_abnormal'
                                ? 'text-rose-400'
                                : 'text-emerald-400'
                            }`}>
                              {r.status === 'flagged_abnormal' ? 'High / Flagged' : 'Verified'}
                            </span>
                          </div>
                          <div className="flex justify-between items-baseline text-xs">
                            <span className="text-slate-400 font-mono tabular-nums text-[11px]">
                              Dial {formatOdometerReading(odo.previousReading)} → {formatOdometerReading(odo.presentReading)}
                            </span>
                            <span className="font-mono tabular-nums font-black text-sky-400 text-sm">
                              {odo.consumption} m³
                            </span>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

            </div>

          </div>
        )}

        {/* ------------------------------------------------------------- */}
        {/* MODULE 2: MY BILLS                                           */}
        {/* ------------------------------------------------------------- */}
        {activeTab === 'bills' && (
          <div className="w-full min-w-0 space-y-6 animate-fade-in" id="consumer-tab-bills">
            
            {/* Complete Bills Search, Billed vs Billing History Split & Responsive Interactive Ledger */}
            {(() => {
              const billsIncMap = computeAccountBillIncrementalMap(
                readings,
                consumerRecord?.accountNumber || currentUser.linkedAccountNumber || '',
                consumerRecord?.consumerType || 'Residential',
                consumerRecord?.meterNumber
              );
              const sourceBills = consumerBillingSection === 'billed' ? unpaidBills : paidBills;
              const filteredBills = sourceBills
                .filter(r => {
                  if (consumerBillingSection === 'billed') {
                    const isPart = getCanonicalBillSettlement(r, consumerRecord?.consumerType).isPartial;
                    if (billFilter === 'unpaid') return !isPart;
                    if (billFilter === 'partial') return isPart;
                    return true;
                  }
                  return true;
                })
                .filter(r => {
                  const inc = billsIncMap.get(String(r.id));
                  const rowAmt = inc ? inc.ownCycleGross : calculateCostOf(r, consumerRecord?.consumerType);
                  const rowOdo = resolveReadingOdometer(r);
                  return smartMatch(consumerBillSearch, [
                    r.billingPeriod,
                    r.id,
                    r.orNumber,
                    r.paymentReference,
                    r.transactionId,
                    r.dueDate,
                    r.paymentDate,
                    r.readingDate,
                    r.meterNumber,
                    r.paymentStatus || 'unpaid',
                    formatOdometerReading(rowOdo.previousReading),
                    formatOdometerReading(rowOdo.presentReading),
                    `${rowOdo.consumption} m3`,
                    rowAmt.toFixed(2)
                  ]);
                })
                .sort(compareReadingsCanonical);
              const safeBillsPage = Math.min(consumerBillsPage, Math.max(1, Math.ceil(filteredBills.length / 10)));
              const paginatedBills = filteredBills.slice((safeBillsPage - 1) * 10, safeBillsPage * 10);
              const carryForwardList = delinquencySummary.carryForwardBills || [];

              return (
                <>
                  {/* Header, Billed vs Billing History Tabs, Smart Search & Sub-Filters */}
                  <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 sm:p-7 shadow-lg space-y-5 text-white">
                    <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4">
                      <div>
                        <div className="flex items-center space-x-2.5">
                          <span className="p-2 bg-blue-500/20 text-blue-400 border border-blue-500/30 rounded-xl">
                            <ReceiptText className="h-4 w-4" />
                          </span>
                          <h3 className="text-base font-black text-white uppercase tracking-wider">
                            {consumerBillingSection === 'billed'
                              ? 'Billed Statements to Settle'
                              : 'Billing History (Cleared Monthly Accounts)'}
                          </h3>
                        </div>
                        <p className="text-xs text-slate-400 mt-1.5 font-medium">
                          {consumerBillingSection === 'billed'
                            ? 'Active bills with an outstanding or partial balance to settle. Click any row to view full statement details.'
                            : 'Cleared monthly water bills settled in full. Click any row to view full statement or official receipt.'}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2.5 w-full lg:w-auto justify-between sm:justify-end">
                        <button
                          type="button"
                          onClick={() => openOverallComputationModal('computation')}
                          className="px-3.5 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl text-xs transition flex items-center gap-1.5 shadow cursor-pointer whitespace-nowrap shrink-0"
                          id="consumer-bills-view-computation-btn"
                        >
                          <Calculator className="h-3.5 w-3.5 shrink-0" />
                          <span>View Total Computation</span>
                        </button>

                        {/* Primary Section Switcher: Billed (To Settle) vs Billing History (Cleared) */}
                        <div className="inline-flex items-center p-1 bg-slate-950 rounded-2xl border border-slate-800 gap-1 flex-1 sm:flex-initial">
                        <button
                          type="button"
                          onClick={() => {
                            setConsumerBillingSection('billed');
                            setBillFilter('all');
                          }}
                          className={`flex-1 sm:flex-initial px-4 py-2.5 rounded-xl text-xs font-black transition flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap ${
                            consumerBillingSection === 'billed'
                              ? 'bg-blue-600 text-white shadow-md shadow-blue-600/30'
                              : 'text-slate-300 hover:text-white hover:bg-slate-900'
                          }`}
                          id="consumer-bills-tab-billed"
                        >
                          <Clock className="h-3.5 w-3.5 shrink-0" />
                          <span>Billed (To Settle)</span>
                          <span className={`font-mono tabular-nums text-[11px] px-2 py-0.5 rounded-md ${
                            consumerBillingSection === 'billed' ? 'bg-black/30 text-white' : 'bg-slate-800 text-amber-300'
                          }`}>
                            {unpaidBills.length}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setConsumerBillingSection('history');
                            setBillFilter('all');
                          }}
                          className={`flex-1 sm:flex-initial px-4 py-2.5 rounded-xl text-xs font-black transition flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap ${
                            consumerBillingSection === 'history'
                              ? 'bg-emerald-600 text-white shadow-md shadow-emerald-600/30'
                              : 'text-slate-300 hover:text-white hover:bg-slate-900'
                          }`}
                          id="consumer-bills-tab-history"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                          <span>Billing History</span>
                          <span className={`font-mono tabular-nums text-[11px] px-2 py-0.5 rounded-md ${
                            consumerBillingSection === 'history' ? 'bg-black/30 text-white' : 'bg-slate-800 text-emerald-300'
                          }`}>
                            {paidBills.length}
                          </span>
                        </button>
                      </div>
                      </div>
                    </div>

                    {/* Sub-Filter / Status Bar — Constant height across Billed and Billing History to prevent vertical layout shift */}
                    <div className="flex flex-wrap items-center gap-2 pt-1 min-h-[36px]">
                      <div className="flex items-center space-x-1.5 pr-1 text-slate-400 text-[11px] font-black uppercase tracking-wider">
                        <ListFilter className="h-3.5 w-3.5 text-blue-400" />
                        <span>Status:</span>
                      </div>

                      {consumerBillingSection === 'billed' ? (
                        <>
                          <button
                            type="button"
                            onClick={() => setBillFilter('all')}
                            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center space-x-1.5 cursor-pointer ${
                              billFilter === 'all'
                                ? 'bg-slate-800 text-white border border-slate-600'
                                : 'bg-slate-950 text-slate-400 hover:text-white border border-slate-800'
                            }`}
                            id="filter-bills-all"
                          >
                            <span>All To Settle ({unpaidBills.length})</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => setBillFilter('unpaid')}
                            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center space-x-1.5 cursor-pointer ${
                              billFilter === 'unpaid'
                                ? 'bg-rose-600 text-white border border-rose-500'
                                : 'bg-slate-950 text-rose-300 hover:text-rose-200 border border-rose-900/60'
                            }`}
                            id="filter-bills-unpaid"
                          >
                            <span>Unpaid ({unpaidFullBills.length})</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => setBillFilter('partial')}
                            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center space-x-1.5 cursor-pointer ${
                              billFilter === 'partial'
                                ? 'bg-amber-600 text-white border border-amber-500'
                                : 'bg-slate-950 text-amber-300 hover:text-amber-200 border border-amber-900/60'
                            }`}
                            id="filter-bills-partial"
                          >
                            <span>Partial Balance ({partialBills.length})</span>
                          </button>
                        </>
                      ) : (
                        <span className="px-3 py-1.5 rounded-xl text-xs font-bold bg-emerald-950/70 text-emerald-300 border border-emerald-800/80 inline-flex items-center gap-1.5">
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                          <span>Cleared Monthly Statements ({paidBills.length})</span>
                        </span>
                      )}
                    </div>

                    <SmartSearchBar
                      variant="dark"
                      value={consumerBillSearch}
                      onChange={setConsumerBillSearch}
                      resultCount={filteredBills.length}
                      totalCount={sourceBills.length}
                      placeholder={
                        consumerBillingSection === 'billed'
                          ? 'Search unsettled bills by billing period, statement #, amount, m³, or due date...'
                          : 'Search cleared billing history by billing period, OR #, payment date, or amount...'
                      }
                      id="consumer-bills-smart-search"
                    />
                  </div>

                  <div className="w-full min-w-0 bg-slate-900 border border-slate-800 rounded-3xl overflow-hidden shadow-xl text-slate-100">
                  {/* Desktop & Tablet Table View */}
                  <div className="hidden md:block w-full overflow-x-auto">
                    <table className="w-full min-w-[1040px] table-fixed text-xs text-left border-collapse">
                      <colgroup>
                        <col className="w-[13%]" />
                        <col className="w-[12%]" />
                        <col className="w-[8%]" />
                        <col className="w-[10%]" />
                        <col className="w-[10%]" />
                        <col className="w-[11%]" />
                        <col className="w-[9%]" />
                        <col className="w-[9%]" />
                        <col className="w-[18%]" />
                      </colgroup>
                      <thead className="bg-slate-950 text-slate-300 font-black uppercase text-[11px] tracking-wider border-b border-slate-800 select-none">
                        <tr>
                          <th className="px-4 py-3.5 whitespace-nowrap">Billing Period</th>
                          <th className="px-3.5 py-3.5 whitespace-nowrap">Odometer Dial</th>
                          <th className="px-3.5 py-3.5 whitespace-nowrap text-right">Usage</th>
                          <th className="px-3.5 py-3.5 whitespace-nowrap text-right">Gross Bill</th>
                          <th className="px-3.5 py-3.5 whitespace-nowrap text-right">Paid / Credit</th>
                          <th className="px-3.5 py-3.5 whitespace-nowrap text-right">
                            {consumerBillingSection === 'history' ? 'OR # / Reference' : 'Net Balance Due'}
                          </th>
                          <th className="px-3 py-3.5 whitespace-nowrap">
                            {consumerBillingSection === 'history' ? 'Date Cleared' : 'Due Date'}
                          </th>
                          <th className="px-3 py-3.5 whitespace-nowrap text-center">Status</th>
                          <th className="px-4 py-3.5 text-right whitespace-nowrap">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/80 text-slate-200 font-medium">
                        {paginatedBills.length === 0 ? (
                          <tr>
                            <td colSpan={9} className="px-6 py-14 text-center text-slate-400">
                              <div className="max-w-md mx-auto space-y-2">
                                <ReceiptText className="h-8 w-8 mx-auto text-slate-600" />
                                <p className="text-sm font-bold text-slate-200">
                                  {billedReadings.length === 0
                                    ? 'No Official Billings or Receipts Issued Yet'
                                    : consumerBillingSection === 'billed'
                                    ? 'All Issued Monthly Bills Are Cleared!'
                                    : 'No Cleared Billing History Yet'}
                                </p>
                                <p className="text-xs text-slate-400 leading-relaxed">
                                  {billedReadings.length === 0
                                    ? 'Your billing statements and official receipts will appear here automatically once Tagoloan Water District Administration generates and issues your billing.'
                                    : consumerBillingSection === 'billed'
                                    ? 'You have no unsettled bills at this time. View your settled monthly statements under the Billing History tab.'
                                    : 'Once your monthly water bill is settled in full, it automatically moves into Billing History.'}
                                </p>
                              </div>
                            </td>
                          </tr>
                        ) : paginatedBills.map((r, idx) => {
                        const rowOdo = resolveReadingOdometer(r);
                        const st = getCanonicalBillSettlement(r, consumerRecord.consumerType);
                        const inc = billsIncMap.get(String(r.id));
                        const totalAmount = inc ? inc.ownCycleGross : st.grossTotal;
                        const isPaid = st.isPaid;
                        const paidAmt = isPaid ? Math.max(totalAmount, inc ? inc.paidCredited : st.paidAmount) : (inc ? inc.paidCredited : st.paidAmount);
                        const remainingDue = inc ? inc.incrementalRemaining : st.remainingBalance;
                        const isPartial = st.isPartial;
                        const isHighlight = highlightedReadingId === r.id;

                        return (
                          <tr 
                            key={`tbl-bill-${r.id || idx}`} 
                            onClick={() => {
                              setBillDetailsReading(r);
                              setIsBillDetailsOpen(true);
                            }}
                            title="Click row to open complete bill statement & account details"
                            className={`transition-colors duration-150 cursor-pointer ${
                              isHighlight 
                                ? 'bg-blue-950/80 ring-1 ring-inset ring-blue-500/50 text-white' 
                                : 'hover:bg-slate-800/70'
                            }`}
                          >
                            {/* Billing Period & ID */}
                            <td className="px-4 py-3.5 whitespace-nowrap">
                              <div className="flex items-center space-x-1.5 min-w-0">
                                <span className={`font-black text-xs truncate ${isHighlight ? 'text-blue-300 font-extrabold' : 'text-white'}`} title={r.billingPeriod}>
                                  {r.billingPeriod}
                                </span>
                                {isHighlight && (
                                  <span className="px-1.5 py-0.5 bg-blue-600 text-white font-black text-[9px] uppercase tracking-wider rounded shadow-xs shrink-0">
                                    Selected
                                  </span>
                                )}
                              </div>
                              <span className="text-[10px] text-slate-400 font-mono tabular-nums font-medium block truncate">
                                #{r.id}
                              </span>
                            </td>

                            {/* Meter Readings Index (Previous -> Present) */}
                            <td className="px-3.5 py-3.5 whitespace-nowrap font-mono tabular-nums text-slate-300 font-medium">
                              <div className="truncate">
                                <span className="text-slate-400">{formatOdometerReading(rowOdo.previousReading)}</span> → <strong className="text-white font-bold">{formatOdometerReading(rowOdo.presentReading)}</strong>
                              </div>
                              <span className="text-[10px] text-slate-500 block truncate">
                                Dial: {formatOdometerReading(rowOdo.currentReading)}
                              </span>
                            </td>

                            {/* Consumption Volume */}
                            <td className="px-3.5 py-3.5 whitespace-nowrap text-right font-mono tabular-nums font-bold text-sky-300">
                              {rowOdo.consumption} m³
                            </td>

                            {/* Gross Bill */}
                            <td className="px-3.5 py-3.5 whitespace-nowrap text-right font-mono tabular-nums font-black text-white text-sm">
                              ₱{totalAmount.toFixed(2)}
                            </td>

                            {/* Paid / Credited */}
                            <td className="px-3.5 py-3.5 whitespace-nowrap text-right font-mono tabular-nums font-bold text-emerald-300">
                              {paidAmt > 0 ? (
                                <span className="bg-emerald-950/80 px-2 py-0.5 rounded border border-emerald-800/80 inline-block">
                                  ₱{paidAmt.toFixed(2)}
                                </span>
                              ) : (
                                <span className="text-slate-500">₱0.00</span>
                              )}
                            </td>

                            {/* Remaining Balance Due OR Official Receipt # */}
                            <td className="px-3.5 py-3.5 whitespace-nowrap text-right font-mono tabular-nums font-black text-sm">
                              {consumerBillingSection === 'history' ? (
                                <span className="text-emerald-300 text-xs font-bold block truncate" title={r.orNumber || r.paymentReference || r.transactionId || 'Cleared'}>
                                  {r.orNumber || r.paymentReference || r.transactionId || 'Cleared'}
                                </span>
                              ) : isPartial ? (
                                <span className="text-amber-300 font-black bg-amber-950/80 px-2 py-0.5 rounded border border-amber-800/80 inline-block">
                                  ₱{remainingDue.toFixed(2)}
                                </span>
                              ) : (
                                <span className="text-rose-300 font-black bg-rose-950/80 px-2 py-0.5 rounded border border-rose-800/80 inline-block">
                                  ₱{remainingDue.toFixed(2)}
                                </span>
                              )}
                            </td>

                            {/* Due Date / Date Cleared */}
                            <td className="px-3 py-3.5 whitespace-nowrap text-slate-300 font-mono tabular-nums text-[11px] font-semibold truncate">
                              {consumerBillingSection === 'history'
                                ? r.paymentDate || r.readingDate || 'Cleared'
                                : r.dueDate || '20th of Month'}
                            </td>

                            {/* Payment Status */}
                            <td className="px-3 py-3.5 whitespace-nowrap text-center">
                              <span className={`inline-flex items-center px-2 py-0.5 rounded-lg text-[10px] font-black uppercase tracking-wider border ${
                                isPaid 
                                  ? 'bg-emerald-950/90 text-emerald-300 border-emerald-800' 
                                  : isPartial
                                  ? 'bg-amber-950/90 text-amber-300 border-amber-800'
                                  : 'bg-rose-950/90 text-rose-300 border-rose-800'
                              }`}>
                                {isPaid ? 'Cleared' : isPartial ? 'Partial' : 'Unpaid'}
                              </span>
                            </td>

                            {/* Action Buttons */}
                            <td className="px-4 py-3.5 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                              <div className="inline-flex items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setBillDetailsReading(r);
                                    setIsBillDetailsOpen(true);
                                  }}
                                  className="h-7 w-7 inline-flex items-center justify-center bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white rounded-lg transition cursor-pointer border border-slate-700 shrink-0"
                                  id={`table-breakdown-btn-${r.id}`}
                                  title="View Itemized 3-Pillar Bill Breakdown"
                                  aria-label="View Bill Breakdown"
                                >
                                  <Calculator className="h-3.5 w-3.5 text-indigo-400" />
                                </button>
                                {isPaid ? (
                                  <>
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setReceiptDetailModal(r);
                                      }}
                                      className="px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-500 active:bg-emerald-700 text-white font-black text-[11px] rounded-lg shadow-xs transition inline-flex items-center gap-1 cursor-pointer border border-emerald-500 shrink-0"
                                      id={`table-receipt-btn-${r.id}`}
                                      title="View Official Electronic Payment Receipt"
                                    >
                                      <ReceiptText className="h-3.5 w-3.5 shrink-0" />
                                      <span>Receipt</span>
                                    </button>
                                    {r.paymentReceiptUrl && (
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setViewingReceiptReading(r);
                                        }}
                                        className="h-7 w-7 inline-flex items-center justify-center bg-blue-900/60 hover:bg-blue-800 text-blue-300 rounded-lg transition cursor-pointer border border-blue-700 shrink-0"
                                        title="View Uploaded Cashier Slip"
                                        aria-label="View Uploaded Slip"
                                      >
                                        <ImageIcon className="h-3.5 w-3.5" />
                                      </button>
                                    )}
                                  </>
                                ) : isPartial ? (
                                  <>
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setReceiptDetailModal(r);
                                      }}
                                      className="h-7 w-7 inline-flex items-center justify-center bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg transition cursor-pointer border border-slate-700 shrink-0"
                                      title="View Partial Receipt"
                                      aria-label="View Partial Receipt"
                                    >
                                      <ReceiptText className="h-3.5 w-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setUploadReceiptReading(r);
                                        setIsUploadReceiptOpen(true);
                                      }}
                                      className="px-2.5 py-1.5 bg-amber-600 hover:bg-amber-500 active:bg-amber-700 text-white font-black text-[11px] rounded-lg shadow-xs transition inline-flex items-center gap-1 cursor-pointer shrink-0"
                                      id={`table-pay-partial-${r.id}`}
                                      title={`Upload municipal cashier receipt to settle remaining ₱${remainingDue.toFixed(2)}`}
                                    >
                                      <Upload className="h-3.5 w-3.5 shrink-0" />
                                      <span>Settle</span>
                                    </button>
                                  </>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setUploadReceiptReading(r);
                                      setIsUploadReceiptOpen(true);
                                    }}
                                    className="px-2.5 py-1.5 bg-blue-600 hover:bg-blue-500 active:bg-blue-700 text-white font-black text-[11px] rounded-lg shadow-xs transition inline-flex items-center gap-1 cursor-pointer shrink-0"
                                    id={`table-pay-btn-${r.id}`}
                                    title="Upload physical Official Receipt (OR) issued by municipal cashier"
                                  >
                                    <ReceiptText className="h-3.5 w-3.5 shrink-0" />
                                    <span>Upload Receipt</span>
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

              {/* Mobile Card List View for Perfect Fitting on Small Screens */}
              <div className="block md:hidden divide-y divide-slate-800/80">
                {paginatedBills.length === 0 ? (
                  <div className="p-8 text-center space-y-2 text-slate-400">
                    <ReceiptText className="h-8 w-8 mx-auto text-slate-600" />
                    <p className="text-sm font-bold text-slate-200">
                      {billedReadings.length === 0
                        ? 'No Official Billings or Receipts Issued Yet'
                        : consumerBillingSection === 'billed'
                        ? 'All Monthly Bills Are Cleared!'
                        : 'No Cleared Billing History Yet'}
                    </p>
                    <p className="text-xs text-slate-400 leading-relaxed">
                      {billedReadings.length === 0
                        ? 'Statements and official receipts will appear here once Administration generates and issues your billing.'
                        : consumerBillingSection === 'billed'
                        ? 'Switch to Billing History above to inspect your cleared monthly statements.'
                        : 'Cleared bills automatically move here once settled in full.'}
                    </p>
                  </div>
                ) : paginatedBills.map((r, idx) => {
                    const rowOdo = resolveReadingOdometer(r);
                    const st = getCanonicalBillSettlement(r, consumerRecord.consumerType);
                    const inc = billsIncMap.get(String(r.id));
                    const totalAmount = inc ? inc.ownCycleGross : st.grossTotal;
                    const isPaid = st.isPaid;
                    const paidAmt = isPaid ? Math.max(totalAmount, inc ? inc.paidCredited : st.paidAmount) : (inc ? inc.paidCredited : st.paidAmount);
                    const remainingDue = inc ? inc.incrementalRemaining : st.remainingBalance;
                    const isPartial = st.isPartial;
                    const isHighlight = highlightedReadingId === r.id;

                    return (
                      <div 
                        key={`mob-bill-${r.id || idx}`}
                        onClick={() => {
                          setBillDetailsReading(r);
                          setIsBillDetailsOpen(true);
                        }}
                        className={`p-4 space-y-3 transition-colors cursor-pointer ${
                          isHighlight ? 'bg-blue-950/75 ring-1 ring-inset ring-blue-500/40' : 'hover:bg-slate-800/60'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <div>
                            <div className="flex items-center space-x-2">
                              <span className="font-black text-white text-sm">{r.billingPeriod}</span>
                              {isHighlight && (
                                <span className="px-1.5 py-0.2 bg-blue-600 text-white font-black text-[9px] uppercase rounded">
                                  Selected
                                </span>
                              )}
                            </div>
                            <span className="text-[11px] text-slate-400 font-mono font-medium">#{r.id}</span>
                          </div>
                          <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase ${
                            isPaid 
                              ? 'bg-emerald-950/90 text-emerald-300 border border-emerald-800' 
                              : isPartial
                              ? 'bg-amber-950/90 text-amber-300 border border-amber-800'
                              : 'bg-rose-950/90 text-rose-300 border border-rose-800'
                          }`}>
                            {isPaid ? 'Cleared' : isPartial ? 'Partial' : 'Unpaid'}
                          </span>
                        </div>

                        <div className="grid grid-cols-2 gap-2 text-xs bg-slate-950/80 p-2.5 rounded-xl border border-slate-800">
                          <div>
                            <span className="text-[10px] text-slate-400 font-bold uppercase block">Consumption</span>
                            <span className="font-mono font-black text-blue-300">{rowOdo.consumption} m³</span>
                            <span className="text-[10px] text-slate-500 font-mono block">
                              Dial {formatOdometerReading(rowOdo.previousReading)} → {formatOdometerReading(rowOdo.presentReading)}
                            </span>
                          </div>
                          <div>
                            <span className="text-[10px] text-slate-400 font-bold uppercase block">Gross Bill</span>
                            <span className="font-mono font-black text-white">₱{totalAmount.toFixed(2)}</span>
                          </div>
                          <div>
                            <span className="text-[10px] text-slate-400 font-bold uppercase block">
                              {isPaid ? 'Date Cleared' : isPartial ? 'Paid / Credited' : 'Due Date'}
                            </span>
                            <span className={`font-semibold ${isPartial ? 'font-mono font-black text-emerald-300' : 'text-slate-300'}`}>
                              {isPaid ? (r.paymentDate || 'Cleared') : isPartial ? `₱${paidAmt.toFixed(2)}` : (r.dueDate || '20th')}
                            </span>
                          </div>
                          <div>
                            <span className="text-[10px] text-slate-400 font-bold uppercase block">Balance Due</span>
                            <span className={`font-mono font-black ${isPaid ? 'text-emerald-400' : isPartial ? 'text-amber-300' : 'text-rose-300'}`}>
                              ₱{(isPaid ? 0 : remainingDue).toFixed(2)}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 pt-1">
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setBillDetailsReading(r);
                              setIsBillDetailsOpen(true);
                            }}
                            className="px-3 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white font-bold text-xs rounded-xl transition flex items-center justify-center space-x-1 cursor-pointer border border-slate-700"
                            id={`mob-breakdown-btn-${r.id}`}
                            title="View itemized breakdown"
                          >
                            <Calculator className="h-3.5 w-3.5 text-indigo-400" />
                            <span>Breakdown</span>
                          </button>
                          {isPaid ? (
                            <div className="flex items-center gap-1.5 flex-1">
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setReceiptDetailModal(r);
                                }}
                                className="flex-1 py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs rounded-xl shadow-xs transition flex items-center justify-center space-x-1.5 cursor-pointer"
                              >
                                <ReceiptText className="h-3.5 w-3.5" />
                                <span>Receipt</span>
                              </button>
                              {r.paymentReceiptUrl && (
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setViewingReceiptReading(r);
                                  }}
                                  className="px-3 py-2 bg-blue-900/60 hover:bg-blue-800 text-blue-300 font-bold text-xs rounded-xl border border-blue-700 cursor-pointer"
                                  title="View Uploaded Slip"
                                >
                                  <ImageIcon className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          ) : isPartial ? (
                            <div className="flex items-center space-x-1.5 flex-1">
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setReceiptDetailModal(r);
                                }}
                                className="px-2.5 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs rounded-xl transition cursor-pointer border border-slate-700"
                                title="Receipt"
                              >
                                <ReceiptText className="h-3.5 w-3.5" />
                              </button>
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setUploadReceiptReading(r);
                                  setIsUploadReceiptOpen(true);
                                }}
                                className="flex-1 py-2 bg-amber-600 hover:bg-amber-500 text-white font-black text-xs rounded-xl shadow-xs transition flex items-center justify-center space-x-1.5 cursor-pointer"
                              >
                                <Upload className="h-3.5 w-3.5" />
                                <span>Settle Balance (₱{remainingDue.toFixed(2)})</span>
                              </button>
                            </div>
                          ) : (
                            <div className="flex items-center gap-1.5 flex-1">
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setUploadReceiptReading(r);
                                  setIsUploadReceiptOpen(true);
                                }}
                                className="flex-1 py-2 bg-blue-600 hover:bg-blue-500 text-white font-black text-xs rounded-xl shadow-xs transition flex items-center justify-center space-x-1.5 cursor-pointer"
                              >
                                <ReceiptText className="h-3.5 w-3.5" />
                                <span>Upload Cashier Receipt (OTC)</span>
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
              </div>

              <TablePagination
                currentPage={safeBillsPage}
                totalItems={filteredBills.length}
                pageSize={10}
                onPageChange={setConsumerBillsPage}
                itemName={consumerBillingSection === 'billed' ? 'bills to settle' : 'cleared bills'}
              />
            </div>

            {consumerBillingSection === 'billed' && carryForwardList.length > 0 && (
              <div className="bg-slate-900/70 border border-slate-800 rounded-2xl overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowCarryForwardNotices(prev => !prev)}
                  className="w-full px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-slate-800/40 transition cursor-pointer"
                  id="toggle-carry-forward-notices-btn"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Info className="h-4 w-4 text-sky-400 shrink-0" />
                    <div className="min-w-0">
                      <span className="text-xs font-bold text-slate-200 block">
                        0 m³ Carry-Forward Statements ({carryForwardList.length})
                      </span>
                      <span className="text-[11px] text-slate-400 block truncate">
                        Zero-consumption monthly reminders carrying prior unpaid arrears (excluded from duplicate billing &amp; balance totals).
                      </span>
                    </div>
                  </div>
                  <span className="text-[11px] font-bold text-sky-400 shrink-0">
                    {showCarryForwardNotices ? 'Hide' : 'Inspect'}
                  </span>
                </button>
                {showCarryForwardNotices && (
                  <div className="border-t border-slate-800 divide-y divide-slate-800/80">
                    {carryForwardList.map((cf, cfIdx) => {
                      const cfOdo = resolveReadingOdometer(cf);
                      const cfSt = getCanonicalBillSettlement(cf, consumerRecord?.consumerType);
                      return (
                        <div
                          key={`cf-bill-${cf.id || cfIdx}`}
                          onClick={() => {
                            setBillDetailsReading(cf);
                            setIsBillDetailsOpen(true);
                          }}
                          className="px-5 py-3 flex flex-wrap items-center justify-between gap-3 text-xs hover:bg-slate-800/40 cursor-pointer"
                        >
                          <div className="min-w-0">
                            <span className="font-bold text-slate-200 block">{cf.billingPeriod}</span>
                            <span className="text-[10px] font-mono text-slate-400">
                              #{cf.id} · Dial {formatOdometerReading(cfOdo.previousReading)} → {formatOdometerReading(cfOdo.presentReading)} ({cfOdo.consumption} m³)
                            </span>
                          </div>
                          <div className="text-right font-mono tabular-nums">
                            <span className="text-[11px] text-slate-300 block">
                              Cycle Charge: ₱0.00 · Carried Arrears: ₱{cfSt.arrears.toFixed(2)}
                            </span>
                            <span className="text-[10px] text-slate-500">
                              Due {cf.dueDate || '—'} · Click to inspect notice
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
            </>
          );
        })()}

          </div>
        )}

        {/* ------------------------------------------------------------- */}
        {/* MODULE 3: MY USAGE                                           */}
        {/* ------------------------------------------------------------- */}
        {(activeTab === 'usage' || activeTab === 'installation') && (
          <div className="space-y-6 animate-fade-in" id="consumer-tab-usage">
            {/* Top Sub-Navigation Selector for My Usage Module */}
            <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-900 border border-slate-800 p-2 sm:p-2.5 rounded-2xl shadow-lg">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleUsageSubTabChange('consumption')}
                  className={`relative px-4 py-2.5 rounded-xl text-xs font-bold transition-colors flex items-center space-x-2 cursor-pointer whitespace-nowrap ${
                    usageSubTab === 'consumption' && activeTab !== 'installation'
                      ? 'text-white'
                      : 'text-slate-300 hover:text-white hover:bg-slate-800'
                  }`}
                  id="usage-subtab-consumption-btn"
                >
                  {usageSubTab === 'consumption' && activeTab !== 'installation' && (
                    <ActiveNavIndicator layoutId="consumer-usage-subtab" className="absolute inset-0 rounded-xl bg-blue-600 shadow-md shadow-blue-600/30" />
                  )}
                  <BarChart3 className="relative z-10 h-4 w-4 shrink-0" />
                  <span className="relative z-10">Monthly Consumption Telemetry</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleUsageSubTabChange('installation')}
                  className={`relative px-4 py-2.5 rounded-xl text-xs font-bold transition-colors flex items-center space-x-2 cursor-pointer whitespace-nowrap ${
                    usageSubTab === 'installation' || activeTab === 'installation'
                      ? 'text-white'
                      : 'text-slate-300 hover:text-white hover:bg-slate-800'
                  }`}
                  id="usage-subtab-installation-btn"
                >
                  {(usageSubTab === 'installation' || activeTab === 'installation') && (
                    <ActiveNavIndicator layoutId="consumer-usage-subtab" className="absolute inset-0 rounded-xl bg-blue-600 shadow-md shadow-blue-600/30" />
                  )}
                  <Wrench className="relative z-10 h-4 w-4 text-cyan-300 shrink-0" />
                  <span className="relative z-10">Meter Installation Schedule &amp; Activation Tracker</span>
                </button>
              </div>

              {usageSubTab === 'consumption' && activeTab !== 'installation' && (
                <button
                  type="button"
                  onClick={handleDirectDownloadUsagePdf}
                  disabled={isDownloadingUsagePdf}
                  className={`px-3.5 py-2 bg-blue-600/90 hover:bg-blue-500 text-white font-bold text-xs rounded-xl flex items-center space-x-2 transition shadow-sm cursor-pointer whitespace-nowrap ${
                    isDownloadingUsagePdf ? 'opacity-70 cursor-wait' : ''
                  }`}
                  id="usage-direct-download-pdf-btn"
                >
                  {isDownloadingUsagePdf ? (
                    <>
                      <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                      <span>Downloading PDF...</span>
                    </>
                  ) : (
                    <>
                      <Download className="h-3.5 w-3.5" />
                      <span>Download Usage (PDF)</span>
                    </>
                  )}
                </button>
              )}
            </div>

            <SubViewStage moduleKey={usageSubTab === 'installation' || activeTab === 'installation' ? 'installation' : 'consumption'} className="space-y-6 w-full min-w-0">
            {usageSubTab === 'installation' || activeTab === 'installation' ? (
              <ConsumerInstallationSection
                user={currentUser}
                consumerRecord={consumerRecord}
                installationRequests={installationRequests}
                onRefresh={() => loadConsumerInfo(true)}
              />
            ) : (
              <>
                {/* Header & Usage Summary Statistics */}
                <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 sm:p-8 shadow-lg space-y-6 text-slate-100">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div>
                      <h3 className="text-base font-bold text-white">
                    Meter Reading History & Usage Analytics
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Complete timeline of physical meter inspections conducted by authorized Tagoloan Water District field readers.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={handleDirectDownloadUsagePdf}
                  disabled={isDownloadingUsagePdf}
                  className={`px-4 py-2.5 bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs rounded-xl flex items-center space-x-2 transition shadow-md shadow-blue-600/20 cursor-pointer self-start sm:self-auto shrink-0 ${
                    isDownloadingUsagePdf ? 'opacity-70 cursor-wait' : ''
                  }`}
                  id="usage-direct-download-pdf-btn"
                >
                  {isDownloadingUsagePdf ? (
                    <>
                      <RefreshCw className="h-4 w-4 animate-spin" />
                      <span>Downloading PDF...</span>
                    </>
                  ) : (
                    <>
                      <Download className="h-4 w-4" />
                      <span>Download Usage Report (PDF)</span>
                    </>
                  )}
                </button>
              </div>

              {/* Household Consumption vs District Average Benchmark Feature Banner */}
              <div className="bg-gradient-to-r from-blue-950 via-indigo-950 to-slate-950 rounded-2xl p-5 text-white shadow-sm flex flex-col md:flex-row items-start md:items-center justify-between gap-4 border border-blue-800/50">
                <div className="flex items-start space-x-3.5">
                  <div className="p-2.5 bg-blue-500/20 text-blue-400 rounded-xl border border-blue-500/30 shrink-0">
                    <Award className="h-5 w-5" />
                  </div>
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <h4 className="text-xs font-bold text-white">
                        Monthly Water Usage & Efficiency Report
                      </h4>
                      <span aria-hidden="true" className="text-blue-400/50">·</span>
                      <span className="text-[11px] font-semibold text-emerald-400">
                        PDF Available
                      </span>
                    </div>
                    <p className="text-xs text-blue-100/85 max-w-2xl leading-relaxed">
                      Preview and download an official PDF report summarizing your monthly consumption against the Tagoloan municipal average household usage. Includes efficiency rating, tariff breakdown, and official document signatures.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsUsageReportModalOpen(true)}
                  className="px-4 py-2.5 bg-blue-500 hover:bg-blue-400 text-white font-bold text-xs rounded-xl flex items-center space-x-1.5 transition shadow-sm cursor-pointer shrink-0"
                  id="usage-open-report-modal-btn"
                >
                  <FileText className="h-3.5 w-3.5" />
                  <span>Generate PDF Report</span>
                </button>
              </div>

              {/* Summary Stats Grid (calculated from approved cycles when available so pending drafts never double-count) */}
              {(() => {
                const statsSource = readings.length > 0 ? readings : allHistoryReadings;
                const totalVol = statsSource.reduce((acc, r) => acc + resolveReadingOdometer(r).consumption, 0);
                const avgVol = statsSource.length > 0 ? (totalVol / statsSource.length).toFixed(1) : '0';
                const peakVol = statsSource.length > 0 ? Math.max(...statsSource.map(r => resolveReadingOdometer(r).consumption)) : 0;
                const maxBarM3 = Math.max(25, peakVol);
                const monthlySeries = [...statsSource].slice(0, 8).reverse();

                return (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                      <div className="bg-slate-950 p-4 rounded-2xl border border-slate-800">
                        <span className="text-[11px] text-slate-400 font-semibold block">Total Volume Consumed</span>
                        <span className="text-2xl font-black font-mono tabular-nums text-sky-400 mt-1 block">
                          {totalVol} m³
                        </span>
                        <span className="text-[11px] text-slate-500 mt-0.5 block font-mono tabular-nums">
                          {hasApprovedReading ? `Latest Dial: ${formatOdometerReading(currReadingVal)}` : `Baseline Dial: ${formatOdometerReading(prevReadingVal)}`}
                        </span>
                      </div>
                      <div className="bg-slate-950 p-4 rounded-2xl border border-slate-800">
                        <span className="text-[11px] text-slate-400 font-semibold block">Average Monthly Usage</span>
                        <span className="text-2xl font-black font-mono tabular-nums text-white mt-1 block">
                          {avgVol} m³
                        </span>
                        <span className="text-[11px] text-slate-500 mt-0.5 block">
                          Across {statsSource.length} reading cycle{statsSource.length === 1 ? '' : 's'}
                        </span>
                      </div>
                      <div className="bg-slate-950 p-4 rounded-2xl border border-slate-800">
                        <span className="text-[11px] text-slate-400 font-semibold block">Peak Cycle Consumption</span>
                        <span className="text-2xl font-black font-mono tabular-nums text-rose-400 mt-1 block">
                          {peakVol} m³
                        </span>
                        <span className="text-[11px] text-slate-500 mt-0.5 block font-mono tabular-nums">
                          {hasApprovedReading
                            ? `Dial Now: ${formatOdometerReading(prevReadingVal)} → ${formatOdometerReading(presReadingVal)}`
                            : 'No meter inspection recorded yet'}
                        </span>
                      </div>
                      <div className="bg-slate-950 p-4 rounded-2xl border border-slate-800">
                        <span className="text-[11px] text-slate-400 font-semibold block">Audited Reading Cycles</span>
                        <span className="text-2xl font-black font-mono tabular-nums text-emerald-400 mt-1 block">
                          {readings.length} Approved
                        </span>
                        <span className="text-[11px] text-slate-500 mt-0.5 block">
                          {allHistoryReadings.length > readings.length
                            ? `${allHistoryReadings.length - readings.length} awaiting Admin approval`
                            : 'All field readings verified'}
                        </span>
                      </div>
                    </div>

                    {/* Monthly Consumption & Expense Comparison Breakdown */}
                    {monthlySeries.length > 0 && (
                      <div className="bg-slate-950/90 border border-slate-800 rounded-2xl p-5 space-y-4">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div>
                            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-200">
                              Monthly Water Consumption & Reading Progression
                            </h4>
                            <p className="text-[11px] text-slate-400 mt-0.5">
                              Cycle-by-cycle comparison of Previous baseline, Present inspection reading, net m³ consumed, and billed expense.
                            </p>
                          </div>
                          <span className="text-[11px] font-mono tabular-nums text-slate-400">
                            Showing {monthlySeries.length} recent cycle{monthlySeries.length === 1 ? '' : 's'}
                          </span>
                        </div>

                        <div className="space-y-3">
                          {monthlySeries.map((cycleRead, idx) => {
                            const cycleOdo = resolveReadingOdometer(cycleRead);
                            const priorCycle = idx > 0 ? monthlySeries[idx - 1] : null;
                            const priorConsumption = priorCycle ? resolveReadingOdometer(priorCycle).consumption : 0;
                            const deltaM3 = priorCycle ? cycleOdo.consumption - priorConsumption : 0;
                            const pctWidth = Math.max(6, Math.min(100, Math.round((cycleOdo.consumption / maxBarM3) * 100)));
                            const estBill = calculateCostOf(cycleRead, consumerRecord?.consumerType);
                            const spikeFlag =
                              cycleRead.status === 'flagged_abnormal' ||
                              cycleOdo.consumption >= 45 ||
                              (priorCycle && priorConsumption >= 5 && deltaM3 >= 12);

                            return (
                              <div key={`monthly-prog-${cycleRead.id || idx}`} className="space-y-1.5">
                                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                                    <span className="font-bold text-white">{cycleRead.billingPeriod || cycleRead.readingDate}</span>
                                    <span className="text-[11px] font-mono tabular-nums text-slate-400">
                                      Dial {formatOdometerReading(cycleOdo.previousReading)} → {formatOdometerReading(cycleOdo.presentReading)}
                                    </span>
                                    {spikeFlag && (
                                      <span className="text-[11px] font-semibold text-rose-400">
                                        · High Usage Spike
                                      </span>
                                    )}
                                  </div>
                                  <div className="flex items-center gap-3 font-mono tabular-nums">
                                    {priorCycle && (
                                      <span className={`text-[11px] font-semibold ${
                                        deltaM3 > 0 ? 'text-rose-400' : deltaM3 < 0 ? 'text-emerald-400' : 'text-slate-500'
                                      }`}>
                                        {deltaM3 > 0 ? `+${deltaM3} m³` : deltaM3 < 0 ? `${deltaM3} m³` : '0 m³'} vs prev
                                      </span>
                                    )}
                                    <span className="font-black text-sky-400">{cycleOdo.consumption} m³</span>
                                    <span className="text-slate-300 font-bold">₱{estBill.toFixed(2)}</span>
                                  </div>
                                </div>
                                <div className="h-2 w-full bg-slate-900 rounded-full overflow-hidden border border-slate-800/80">
                                  <div
                                    className={`h-full rounded-full transition-all ${
                                      spikeFlag ? 'bg-rose-500' : 'bg-sky-500'
                                    }`}
                                    style={{ width: `${pctWidth}%` }}
                                  />
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </>
                );
              })()}
            </div>

            {/* Comprehensive Reading History Table */}
            {(() => {
              const filteredUsageReadings = allHistoryReadings.filter(r => {
                const odo = resolveReadingOdometer(r);
                return smartMatch(consumerUsageSearch, [
                  r.readingDate,
                  r.billingPeriod,
                  r.meterNumber,
                  `${odo.consumption} m3`,
                  odo.previousReading,
                  odo.presentReading,
                  odo.currentReading,
                  formatOdometerReading(odo.previousReading),
                  formatOdometerReading(odo.presentReading),
                  formatOdometerReading(odo.currentReading),
                  r.status,
                  r.meterReaderName,
                  r.notes
                ]);
              }).sort(compareReadingsCanonical);
              const safeUsagePage = Math.min(consumerUsagePage, Math.max(1, Math.ceil(filteredUsageReadings.length / 10)));
              const paginatedUsageReadings = filteredUsageReadings.slice((safeUsagePage - 1) * 10, safeUsagePage * 10);
              return (
                <div className="bg-slate-900 border border-slate-800 rounded-3xl overflow-hidden shadow-xl text-slate-100">
                  <div className="p-4 sm:p-5 border-b border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h4 className="text-sm font-black text-white uppercase tracking-wider">Historical Meter Reading Log (Previous · Present · Current)</h4>
                      <p className="text-xs text-slate-400 mt-0.5">Complete ledger preserving every Previous baseline, Present inspection reading, Current dial index, consumption variance, and billed statement.</p>
                    </div>
                    <div className="w-full sm:w-96">
                      <SmartSearchBar
                        variant="dark"
                        value={consumerUsageSearch}
                        onChange={setConsumerUsageSearch}
                        resultCount={filteredUsageReadings.length}
                        totalCount={allHistoryReadings.length}
                        placeholder="Search period, date, prev/present index, m³, or status..."
                        id="consumer-usage-smart-search"
                      />
                    </div>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="min-w-full text-xs text-left">
                      <thead className="bg-slate-950 text-slate-300 font-bold text-xs border-b border-slate-800">
                        <tr>
                          <th className="px-5 py-4">Billing Cycle & Date</th>
                          <th className="px-5 py-4">Previous Reading</th>
                          <th className="px-5 py-4">Present Reading</th>
                          <th className="px-5 py-4">Current & Usage (m³)</th>
                          <th className="px-5 py-4">Bill & Expense</th>
                          <th className="px-5 py-4">Status & Leak Check</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/80 text-slate-200 font-medium bg-slate-900">
                        {paginatedUsageReadings.length === 0 ? (
                          <tr>
                            <td colSpan={6} className="px-6 py-10 text-center text-slate-400">
                              {consumerUsageSearch.trim()
                                ? `No meter readings match "${consumerUsageSearch}".`
                                : 'No meter reading inspections recorded yet for this account.'}
                            </td>
                          </tr>
                        ) : (
                          paginatedUsageReadings.map((r, idx) => {
                            const rowOdo = resolveReadingOdometer(r);
                            const fullIdx = allHistoryReadings.findIndex(item => item.id === r.id);
                            const olderRead = fullIdx >= 0 ? allHistoryReadings[fullIdx + 1] : null;
                            const olderConsumption = olderRead ? resolveReadingOdometer(olderRead).consumption : 0;
                            const diffVsOlder = olderRead ? rowOdo.consumption - olderConsumption : null;
                            const billIssued = isOfficialBillIssued(r);
                            const billTotal = calculateCostOf(r, consumerRecord?.consumerType);
                            const highUsage =
                              r.status === 'flagged_abnormal' ||
                              rowOdo.consumption >= 45 ||
                              (olderRead && olderConsumption >= 5 && (diffVsOlder || 0) >= 12);

                            return (
                              <tr
                                key={`usage-tbl-${r.id || idx}`}
                                onClick={() => setSelectedUsageReadingModal(r)}
                                title="Click row to open complete meter reading & consumption record"
                                className="hover:bg-slate-800/70 transition cursor-pointer"
                              >
                                <td className="px-5 py-4">
                                  <span className="font-bold text-white block">{r.billingPeriod || 'Field Cycle'}</span>
                                  <span className="text-[11px] text-slate-400 font-mono tabular-nums block mt-0.5">
                                    Read: {r.readingDate} · #{r.meterNumber}
                                  </span>
                                </td>
                                <td className="px-5 py-4 font-mono tabular-nums">
                                  <span className="text-slate-200 font-bold text-sm">{formatOdometerReading(rowOdo.previousReading)}</span>
                                  <span className="text-[10px] text-slate-500 block">Prior 5-digit dial</span>
                                </td>
                                <td className="px-5 py-4 font-mono tabular-nums">
                                  <span className="text-white font-bold text-sm">{formatOdometerReading(rowOdo.presentReading)}</span>
                                  <span className="text-[10px] text-blue-400/90 block">Inspection 5-digit dial</span>
                                </td>
                                <td className="px-5 py-4 font-mono tabular-nums">
                                  <div className="flex items-baseline gap-2">
                                    <span className="font-black text-sky-400 text-sm">{rowOdo.consumption} m³</span>
                                    <span className="text-[11px] text-slate-400">(Dial {formatOdometerReading(rowOdo.currentReading)})</span>
                                  </div>
                                  {diffVsOlder !== null ? (
                                    <span className={`text-[10px] font-semibold block mt-0.5 ${
                                      diffVsOlder > 0 ? 'text-rose-400' : diffVsOlder < 0 ? 'text-emerald-400' : 'text-slate-500'
                                    }`}>
                                      {diffVsOlder > 0 ? `+${diffVsOlder} m³` : diffVsOlder < 0 ? `${diffVsOlder} m³` : 'Same m³'} vs prior read
                                    </span>
                                  ) : (
                                    <span className="text-[10px] text-slate-500 block mt-0.5">Initial baseline cycle</span>
                                  )}
                                </td>
                                <td className="px-5 py-4 font-mono tabular-nums">
                                  {billIssued ? (
                                    <div className="space-y-1">
                                      <span className="font-bold text-white block">₱{billTotal.toFixed(2)}</span>
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          if (isConsumerBillCleared(r)) {
                                            setReceiptDetailModal(r);
                                          } else {
                                            setBillDetailsReading(r);
                                            setIsBillDetailsOpen(true);
                                          }
                                        }}
                                        className="text-[11px] font-sans font-bold text-sky-400 hover:text-sky-300 hover:underline cursor-pointer"
                                      >
                                        {isConsumerBillCleared(r) ? 'View Receipt →' : 'View Bill Notice →'}
                                      </button>
                                    </div>
                                  ) : (
                                    <div>
                                      <span className="text-slate-400 font-semibold block">₱{billTotal.toFixed(2)} est.</span>
                                      <span className="text-[10px] font-sans text-amber-400 block">Pending Admin Approval</span>
                                    </div>
                                  )}
                                </td>
                                <td className="px-5 py-4">
                                  <span className={`font-semibold text-xs block ${
                                    r.status === 'flagged_abnormal'
                                      ? 'text-rose-400'
                                      : r.status === 'pending'
                                      ? 'text-amber-400'
                                      : 'text-emerald-400'
                                  }`}>
                                    {r.status === 'flagged_abnormal'
                                      ? 'Flagged Abnormal — Pending Review'
                                      : r.status === 'pending'
                                      ? 'Submitted — Awaiting Admin Approval'
                                      : r.paymentStatus === 'paid'
                                      ? 'Approved & Paid'
                                      : 'Approved & Billed'}
                                  </span>
                                  <span className={`text-[11px] block mt-0.5 ${
                                    highUsage ? 'text-rose-300/90' : 'text-slate-400'
                                  }`}>
                                    {highUsage
                                      ? 'Elevated consumption — check pipes/valves'
                                      : r.notes || 'Normal consumption trajectory'}
                                  </span>
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>

                  <TablePagination
                    currentPage={safeUsagePage}
                    totalItems={filteredUsageReadings.length}
                    pageSize={10}
                    onPageChange={setConsumerUsagePage}
                    itemName="reading records"
                  />
                </div>
              );
            })()}
              </>
            )}
            </SubViewStage>

          </div>
        )}

        {/* ------------------------------------------------------------- */}
        {/* MODULE: SERVICE REPORTS & CONCERNS                            */}
        {/* ------------------------------------------------------------- */}
        {activeTab === 'reports' && consumerRecord && (
          <ConsumerReportsSection
            consumer={consumerRecord}
            currentUser={currentUser}
            reports={reports}
            onRefreshReports={() => syncConsumerReportsAndNotifications(false)}
            selectedReportId={selectedReportId}
            onClearSelectedReport={() => setSelectedReportId(null)}
          />
        )}

        {/* ------------------------------------------------------------- */}
        {/* MODULE 4: NOTIFICATIONS                                      */}
        {/* ------------------------------------------------------------- */}
        {activeTab === 'notifications' && (
          <div className="space-y-6 animate-fade-in" id="consumer-tab-notifications">
            
            {/* Notifications Search, Filter & Grid */}
            {(() => {
              const cleanAnnouncements = sanitizeAnnouncements(announcements);
              const announcementTitleKeys = new Set(
                cleanAnnouncements
                  .map(ann => normalizeAdvisoryComparisonTitle(ann.title))
                  .filter(Boolean)
              );

              // Prevent duplicate cards when a published District Advisory exists in both `announcements` and broadcast `notifications`
              const displayNotifications = notifications.filter(n => {
                const effType = inferNotificationType(n);
                if (effType === 'announcement') {
                  const normKey = normalizeAdvisoryComparisonTitle(n.title);
                  if (normKey && announcementTitleKeys.has(normKey)) {
                    return false;
                  }
                }
                return true;
              });

              const countInstallation = displayNotifications.filter(n => {
                const t = inferNotificationType(n);
                return !isReportNotification(n) && t === 'installation';
              }).length;
              const countMeterStatus = displayNotifications.filter(n => {
                const t = inferNotificationType(n);
                return !isReportNotification(n) && t === 'meter_status';
              }).length;
              const countAccountAndId = displayNotifications.filter(n => {
                const t = inferNotificationType(n);
                return t === 'account_issue' || t === 'disconnection' || t === 'report' || isReportNotification(n);
              }).length;
              const countBilling = displayNotifications.filter(n => {
                const t = inferNotificationType(n);
                return !isReportNotification(n) && (t === 'billing' || t === 'balance');
              }).length;
              const countPayments = displayNotifications.filter(n => {
                const t = inferNotificationType(n);
                return !isReportNotification(n) && (t === 'payment' || t === 'receipt_upload');
              }).length;
              const countStandaloneAdvisoryNotifs = displayNotifications.filter(
                n => !isReportNotification(n) && inferNotificationType(n) === 'announcement'
              ).length;
              const countAdvisories = cleanAnnouncements.length + countStandaloneAdvisoryNotifs;

              const filteredNotifications = displayNotifications
                .filter(n => {
                  const effType = inferNotificationType(n);
                  if (notifFilter === 'all') return true;
                  if (notifFilter === 'installation') return !isReportNotification(n) && effType === 'installation';
                  if (notifFilter === 'meter_status') return !isReportNotification(n) && effType === 'meter_status';
                  if (notifFilter === 'billing') return !isReportNotification(n) && (effType === 'billing' || effType === 'balance');
                  if (notifFilter === 'payment') return !isReportNotification(n) && (effType === 'payment' || effType === 'receipt_upload');
                  if (notifFilter === 'account_issue') return effType === 'account_issue' || effType === 'disconnection' || effType === 'report' || isReportNotification(n);
                  if (notifFilter === 'announcement') return !isReportNotification(n) && effType === 'announcement';
                  return notifFilter === effType;
                })
                .filter(n =>
                  smartMatch(consumerNotifSearch, [
                    n.title,
                    n.subject,
                    n.message,
                    inferNotificationType(n),
                    n.billingPeriod,
                    n.consumerName,
                    n.accountNumber,
                    n.applicationNumber,
                    n.installationStatus,
                    n.meterNumber,
                    n.meterStatus ? formatMeterStatusLabel(n.meterStatus) : undefined,
                    n.remarks,
                    new Date(n.timestamp).toLocaleString()
                  ])
                );
              const showAnnouncements = notifFilter === 'all' || notifFilter === 'announcement';
              const filteredAnnouncements = showAnnouncements
                ? cleanAnnouncements.filter(ann =>
                    smartMatch(consumerNotifSearch, [
                      ann.title,
                      ann.content,
                      ann.category,
                      ann.date,
                      ann.postedBy
                    ])
                  )
                : [];
              const totalVisible = filteredNotifications.length + filteredAnnouncements.length;

              return (
                <>
                  {/* Header, Smart Search & Filter - Dark Slate Theme */}
                  <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 shadow-lg space-y-4 text-slate-100">
                    <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-3">
                          <h3 className="text-base font-bold text-white">
                            Notification Center & History
                          </h3>
                          {unreadNotifCount > 0 && (
                            <button
                              type="button"
                              onClick={handleMarkAllNotifsRead}
                              className="text-xs font-bold text-blue-400 hover:text-blue-300 underline cursor-pointer"
                            >
                              Mark all {unreadNotifCount} as read
                            </button>
                          )}
                        </div>
                        <p className="text-xs text-slate-400">
                          Complete history of water meter installation updates, meter status notices, payment confirmations, account activations, and district advisories.
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 p-1.5 bg-slate-950 rounded-2xl border border-slate-800">
                        <button
                          type="button"
                          onClick={() => setNotifFilter('all')}
                          className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                            notifFilter === 'all' 
                              ? 'bg-blue-600 text-white shadow-sm' 
                              : 'text-slate-300 hover:text-white hover:bg-slate-800'
                          }`}
                          id="filter-notif-all"
                        >
                          All ({displayNotifications.length + cleanAnnouncements.length})
                        </button>
                        {countInstallation > 0 && (
                          <button
                            type="button"
                            onClick={() => setNotifFilter('installation')}
                            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                              notifFilter === 'installation'
                                ? 'bg-cyan-600 text-white shadow-sm'
                                : 'text-cyan-300 hover:text-white hover:bg-slate-800'
                            }`}
                            id="filter-notif-installation"
                          >
                            Installation ({countInstallation})
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setNotifFilter('meter_status')}
                          className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                            notifFilter === 'meter_status'
                              ? 'bg-amber-600 text-white shadow-sm'
                              : 'text-amber-300 hover:text-white hover:bg-slate-800'
                          }`}
                          id="filter-notif-meter-status"
                        >
                          Meter Status ({countMeterStatus})
                        </button>
                        <button
                          type="button"
                          onClick={() => setNotifFilter('account_issue')}
                          className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                            notifFilter === 'account_issue' 
                              ? 'bg-purple-600 text-white shadow-sm' 
                              : 'text-purple-300 hover:text-white hover:bg-slate-800'
                          }`}
                          id="filter-notif-account"
                        >
                          Account & ID ({countAccountAndId})
                        </button>
                        <button
                          type="button"
                          onClick={() => setNotifFilter('billing')}
                          className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                            notifFilter === 'billing' 
                              ? 'bg-sky-600 text-white shadow-sm' 
                              : 'text-sky-300 hover:text-white hover:bg-slate-800'
                          }`}
                          id="filter-notif-billing"
                        >
                          Bills & Balances ({countBilling})
                        </button>
                        <button
                          type="button"
                          onClick={() => setNotifFilter('payment')}
                          className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                            notifFilter === 'payment' 
                              ? 'bg-emerald-600 text-white shadow-sm' 
                              : 'text-emerald-300 hover:text-white hover:bg-slate-800'
                          }`}
                          id="filter-notif-payment"
                        >
                          Payments ({countPayments})
                        </button>
                        <button
                          type="button"
                          onClick={() => setNotifFilter('announcement')}
                          className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                            notifFilter === 'announcement' 
                              ? 'bg-indigo-600 text-white shadow-sm' 
                              : 'text-indigo-300 hover:text-white hover:bg-slate-800'
                          }`}
                          id="filter-notif-advisories"
                        >
                          Advisories ({countAdvisories})
                        </button>
                      </div>
                    </div>

                    <SmartSearchBar
                      variant="dark"
                      value={consumerNotifSearch}
                      onChange={setConsumerNotifSearch}
                      resultCount={totalVisible}
                      totalCount={displayNotifications.length + cleanAnnouncements.length}
                      placeholder="Smart search water meter status updates, remarks, advisories, account ID notices, or billing alerts..."
                      id="consumer-notifications-smart-search"
                    />
                  </div>

                  {totalVisible === 0 ? (
                    <div className="bg-slate-900 border border-slate-800 rounded-3xl p-10 text-center space-y-2 text-slate-400">
                      <Bell className="h-8 w-8 mx-auto text-slate-600" />
                      <p className="text-sm font-bold text-slate-200">
                        {consumerNotifSearch.trim() ? `No notifications match "${consumerNotifSearch}"` : 'No notifications in this category'}
                      </p>
                      <p className="text-xs text-slate-500">Water meter status notices, billing statements, and district advisories will appear here.</p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 gap-4">
                  {/* Account, Installation, Meter Status, Payment, Billing & Standalone Advisory Notifications */}
                  {filteredNotifications.map((n, idx) => {
                    const effectiveType = inferNotificationType(n);
                    const isReport = isReportNotification(n) || effectiveType === 'report';
                    const isAnnouncement = !isReport && effectiveType === 'announcement';
                    const isInstallation = !isReport && !isAnnouncement && effectiveType === 'installation';
                    const isMeterStatus = !isReport && !isAnnouncement && !isInstallation && effectiveType === 'meter_status';
                    const meterStatusNorm = isMeterStatus ? normalizeMeterStatus(n.meterStatus) : 'active';
                    const meterStatusLabel = formatMeterStatusLabel(meterStatusNorm);
                    const isBilling = !isReport && !isAnnouncement && !isInstallation && !isMeterStatus && (effectiveType === 'billing' || effectiveType === 'balance');
                    const isReceiptUpload = !isReport && !isAnnouncement && !isInstallation && !isMeterStatus && effectiveType === 'receipt_upload';
                    const isPayment = !isReport && !isAnnouncement && !isInstallation && !isMeterStatus && (effectiveType === 'payment' || isReceiptUpload);
                    const isAccountIssue = !isReport && !isAnnouncement && !isInstallation && !isMeterStatus && effectiveType === 'account_issue';
                    const isDisconnection = !isReport && !isAnnouncement && !isInstallation && !isMeterStatus && effectiveType === 'disconnection';
                    const isPartialAlert =
                      !isReport &&
                      (isPayment || isBilling) &&
                      ((n.title || '').toLowerCase().includes('partial') ||
                        (n.message || '').toLowerCase().includes('remaining'));

                    return (
                      <div 
                        key={`notif-tab-${n.id || idx}`}
                        onClick={() => handleOpenNotificationDetailModal(n)}
                        className={`border rounded-2xl p-4 sm:p-5 shadow-md flex flex-col lg:flex-row items-start justify-between gap-4 transition cursor-pointer ${
                          !n.read
                            ? 'bg-sky-950/30 border-sky-500/50 text-white hover:border-sky-400/70'
                            : 'bg-slate-900 border-slate-800 text-slate-100 hover:border-slate-700'
                        }`}
                      >
                        <div className="flex items-start gap-3.5 min-w-0 flex-1">
                          <div className={`p-2.5 rounded-xl border shrink-0 mt-0.5 ${
                            isReport || isAnnouncement
                              ? 'bg-indigo-500/15 text-indigo-400 border-indigo-500/30'
                              : isInstallation
                              ? 'bg-cyan-500/15 text-cyan-400 border-cyan-500/30'
                              : isMeterStatus
                              ? meterStatusNorm === 'damaged'
                                ? 'bg-rose-500/15 text-rose-400 border-rose-500/30'
                                : meterStatusNorm === 'maintenance'
                                ? 'bg-amber-500/15 text-amber-400 border-amber-500/30'
                                : meterStatusNorm === 'active'
                                ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                                : 'bg-slate-700/40 text-slate-300 border-slate-600/60'
                              : isDisconnection
                              ? 'bg-rose-500/15 text-rose-400 border-rose-500/30'
                              : isAccountIssue
                              ? 'bg-purple-500/15 text-purple-400 border-purple-500/30'
                              : isPartialAlert
                              ? 'bg-amber-500/15 text-amber-400 border-amber-500/30'
                              : isBilling
                              ? 'bg-sky-500/15 text-sky-400 border-sky-500/30'
                              : isPayment
                              ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                              : 'bg-slate-800 text-slate-300 border-slate-700'
                          }`}>
                            {isReport ? (
                              <MessageSquare className="h-5 w-5" />
                            ) : isAnnouncement ? (
                              <Bell className="h-5 w-5" />
                            ) : isInstallation ? (
                              <Wrench className="h-5 w-5" />
                            ) : isMeterStatus ? (
                              <Gauge className="h-5 w-5" />
                            ) : isDisconnection ? (
                              <AlertOctagon className="h-5 w-5" />
                            ) : isAccountIssue ? (
                              <UserCheck className="h-5 w-5" />
                            ) : isPartialAlert ? (
                              <AlertTriangle className="h-5 w-5" />
                            ) : isBilling ? (
                              <ReceiptText className="h-5 w-5" />
                            ) : isPayment ? (
                              <CheckCircle2 className="h-5 w-5" />
                            ) : (
                              <Info className="h-5 w-5" />
                            )}
                          </div>
                          <div className="space-y-1.5 min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-400">
                              <span className={`font-semibold ${
                                isReport || isAnnouncement
                                  ? 'text-indigo-400'
                                  : isInstallation
                                  ? 'text-cyan-400'
                                  : isMeterStatus
                                  ? meterStatusNorm === 'damaged'
                                    ? 'text-rose-400'
                                    : meterStatusNorm === 'maintenance'
                                    ? 'text-amber-400'
                                    : meterStatusNorm === 'active'
                                    ? 'text-emerald-400'
                                    : 'text-slate-300'
                                  : isDisconnection
                                  ? 'text-rose-400'
                                  : isAccountIssue
                                  ? 'text-purple-400'
                                  : isPartialAlert
                                  ? 'text-amber-400'
                                  : isBilling
                                  ? 'text-sky-400'
                                  : isPayment
                                  ? 'text-emerald-400'
                                  : 'text-slate-300'
                              }`}>
                                {isReport
                                  ? 'Reports & Inquiries'
                                  : isAnnouncement
                                  ? 'District Advisory'
                                  : isInstallation
                                  ? 'Water Meter Installation'
                                  : isMeterStatus
                                  ? 'Water Meter Status Notice'
                                  : isDisconnection
                                  ? 'Disconnection Notice'
                                  : isAccountIssue
                                  ? 'Account & ID Notice'
                                  : isPartialAlert
                                  ? 'Remaining Balance'
                                  : isBilling
                                  ? 'Bill Issued'
                                  : isReceiptUpload
                                  ? 'Receipt Verified'
                                  : isPayment
                                  ? 'Payment Success'
                                  : 'System Notice'}
                              </span>
                              {(() => {
                                const cardAttr = getNotificationAdminAttribution(n);
                                const cardThread = findLinkedReportForNotification(n, reports);
                                return (
                                  <>
                                    {cardAttr.isFromAdmin && (
                                      <>
                                        <span aria-hidden="true" className="text-slate-600">·</span>
                                        <span className="text-sky-300 font-semibold">
                                          {cardAttr.senderBadgeLabel} ({cardAttr.senderName})
                                        </span>
                                      </>
                                    )}
                                    {cardThread && !isReport && (
                                      <>
                                        <span aria-hidden="true" className="text-slate-600">·</span>
                                        <span className="font-mono tabular-nums text-indigo-300 font-semibold">
                                          Replied · {cardThread.ticketNumber}
                                        </span>
                                      </>
                                    )}
                                  </>
                                );
                              })()}
                              <span aria-hidden="true" className="text-slate-600">·</span>
                              <span className="font-mono tabular-nums text-slate-400">
                                {new Date(n.timestamp).toLocaleString()}
                              </span>
                              {!n.read && (
                                <>
                                  <span aria-hidden="true" className="text-slate-600">·</span>
                                  <span className="font-bold text-blue-400">Unread</span>
                                </>
                              )}
                            </div>
                            <h4 className="text-base font-bold text-white leading-snug">{n.title || n.subject}</h4>

                            {/* Structured Installation Summary Strip */}
                            {isInstallation && (n.applicationNumber || n.installationStatus || n.confirmedDate || n.preferredDate) && (
                              <div className="bg-slate-950/75 border border-slate-800 rounded-xl p-3.5 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs my-1.5">
                                {n.applicationNumber && (
                                  <div>
                                    <span className="text-slate-400 font-medium block">Application No.</span>
                                    <span className="font-mono tabular-nums text-cyan-300 font-bold mt-0.5 block">{n.applicationNumber}</span>
                                  </div>
                                )}
                                {n.installationStatus && (
                                  <div>
                                    <span className="text-slate-400 font-medium block">Installation Status</span>
                                    <span className="text-white font-bold mt-0.5 block">{n.installationStatus}</span>
                                  </div>
                                )}
                                {(n.confirmedDate || n.preferredDate) && (
                                  <div>
                                    <span className="text-slate-400 font-medium block">
                                      {n.confirmedDate ? 'Confirmed Date' : 'Preferred Date'}
                                    </span>
                                    <span className="font-mono tabular-nums text-slate-200 mt-0.5 block">
                                      {formatInstallationDateDisplay(n.confirmedDate || n.preferredDate)}
                                    </span>
                                  </div>
                                )}
                              </div>
                            )}

                            {/* Structured Water Meter Status Summary Strip */}
                            {isMeterStatus && (
                              <div className="bg-slate-950/75 border border-slate-800 rounded-xl p-3.5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs my-1.5">
                                <div>
                                  <span className="text-slate-400 font-medium block">Consumer</span>
                                  <span className="text-white font-semibold mt-0.5 block">{n.consumerName || consumerRecord?.name || 'Registered Consumer'}</span>
                                </div>
                                <div>
                                  <span className="text-slate-400 font-medium block">Account Number</span>
                                  <span className="font-mono tabular-nums text-sky-300 font-bold mt-0.5 block">
                                    #{n.accountNumber || consumerRecord?.accountNumber}
                                  </span>
                                </div>
                                <div>
                                  <span className="text-slate-400 font-medium block">Water Meter Status</span>
                                  <span className={`font-bold mt-0.5 block ${
                                    meterStatusNorm === 'damaged'
                                      ? 'text-rose-400'
                                      : meterStatusNorm === 'maintenance'
                                      ? 'text-amber-400'
                                      : meterStatusNorm === 'active'
                                      ? 'text-emerald-400'
                                      : 'text-slate-300'
                                  }`}>
                                    {meterStatusLabel}
                                  </span>
                                </div>
                                <div>
                                  <span className="text-slate-400 font-medium block">Date Updated</span>
                                  <span className="font-mono tabular-nums text-slate-200 mt-0.5 block">
                                    {formatMeterStatusUpdateDate(n.statusUpdateDate || n.timestamp)}
                                  </span>
                                </div>
                                {n.remarks && (
                                  <div className="sm:col-span-2 lg:col-span-4 pt-2 border-t border-slate-800/80">
                                    <span className="text-slate-400 font-semibold mr-1.5">Administrator Remarks:</span>
                                    <span className="text-slate-200">{n.remarks}</span>
                                  </div>
                                )}
                              </div>
                            )}

                            <p className="text-sm text-slate-200 leading-[1.6] max-w-3xl line-clamp-3">
                              {normalizeCompactParagraphs(n.message, {
                                stripAdminEnvelope: true,
                                hideDuplicateRemarks: isMeterStatus,
                              }).join(' ')}
                            </p>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 self-end lg:self-center shrink-0">
                          {isReport ? (
                            <>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleOpenNotificationDetailModal(n);
                                }}
                                className="px-3.5 py-2 bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs rounded-xl transition flex items-center space-x-1.5 cursor-pointer whitespace-nowrap shrink-0"
                                title="Read & Reply Directly"
                              >
                                <Send className="h-3.5 w-3.5" />
                                <span>Read & Reply</span>
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleNotificationClick(n, 'reports');
                                }}
                                className="px-3.5 py-2 bg-indigo-950/60 hover:bg-indigo-900/80 text-indigo-200 font-bold text-xs rounded-xl border border-indigo-700/60 transition flex items-center space-x-1.5 cursor-pointer whitespace-nowrap shrink-0"
                                title="Open in Reports & Inquiries"
                              >
                                <MessageSquare className="h-3.5 w-3.5 text-indigo-400" />
                                <span>Full Ticket</span>
                              </button>
                            </>
                          ) : isAnnouncement ? (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleNotificationClick(n, 'announcements');
                              }}
                              className="px-3.5 py-2 bg-indigo-950/60 hover:bg-indigo-900/80 text-indigo-200 font-bold text-xs rounded-xl border border-indigo-700/60 transition flex items-center space-x-1.5 cursor-pointer whitespace-nowrap shrink-0"
                              title="View in District Advisories"
                            >
                              <Bell className="h-3.5 w-3.5 text-indigo-400" />
                              <span>District Advisories</span>
                            </button>
                          ) : (
                            <>
                              {getNotificationAdminAttribution(n).canReplyDirectly && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleOpenNotificationDetailModal(n);
                                  }}
                                  className="px-3.5 py-2 bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs rounded-xl transition flex items-center space-x-1.5 cursor-pointer whitespace-nowrap shrink-0"
                                  title="Open Official Notice and Reply Directly to Admin"
                                >
                                  <MessageSquare className="h-3.5 w-3.5" />
                                  <span>{findLinkedReportForNotification(n, reports) ? 'View Reply Thread' : 'Reply to Notice'}</span>
                                </button>
                              )}

                              {isInstallation && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleNotificationClick(n, 'installation');
                                  }}
                                  className="px-3.5 py-2 bg-cyan-950/60 hover:bg-cyan-900/80 text-cyan-200 font-bold text-xs rounded-xl border border-cyan-700/60 transition flex items-center space-x-1.5 cursor-pointer whitespace-nowrap shrink-0"
                                  title="Open Water Meter Installation Tracker"
                                >
                                  <Wrench className="h-3.5 w-3.5 text-cyan-400" />
                                  <span>Track Installation</span>
                                </button>
                              )}

                              {/* View Account Profile Button (for Account & ID notifications) */}
                              {isAccountIssue && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleNotificationClick(n, 'profile');
                                  }}
                                  className="px-3.5 py-2 bg-purple-950/60 hover:bg-purple-900/80 text-purple-200 font-bold text-xs rounded-xl border border-purple-700/60 transition flex items-center space-x-1.5 cursor-pointer whitespace-nowrap shrink-0"
                                  title="Navigate to My Account Profile"
                                >
                                  <UserCheck className="h-3.5 w-3.5 text-purple-400" />
                                  <span>View Account Profile</span>
                                </button>
                              )}

                              {/* View on Dashboard Button */}
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleNotificationClick(n, 'dashboard');
                                }}
                                className="px-3.5 py-2 bg-blue-950/60 hover:bg-blue-900/80 text-blue-200 font-bold text-xs rounded-xl border border-blue-700/60 transition flex items-center space-x-1.5 cursor-pointer whitespace-nowrap shrink-0"
                                title="Navigate to Consumer Dashboard"
                              >
                                <LayoutDashboard className="h-3.5 w-3.5 text-blue-400" />
                                <span>View on Dashboard</span>
                              </button>

                              {/* View in Bills Button */}
                              {(isBilling || isPayment) && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleNotificationClick(n, 'bills');
                                  }}
                                  className="px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs rounded-xl border border-slate-700 transition flex items-center space-x-1.5 cursor-pointer whitespace-nowrap shrink-0"
                                  title="View Statement in My Bills"
                                >
                                  <ReceiptText className="h-3.5 w-3.5 text-sky-400" />
                                  <span>View in Bills</span>
                                </button>
                              )}

                              {/* Direct Pay or Receipt Action matched to Notification Bill */}
                              {isBilling && (() => {
                                const matchedBill = billedReadings.find(
                                  r =>
                                    (n.readingId && r.id === n.readingId) ||
                                    (n.billingPeriod && (r.billingPeriod || '').toLowerCase() === (n.billingPeriod || '').toLowerCase())
                                );
                                const matchedSt = matchedBill
                                  ? getCanonicalBillSettlement(matchedBill, consumerRecord?.consumerType)
                                  : null;

                                if (matchedBill && matchedSt?.isPaid) {
                                  return (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setReceiptDetailModal(matchedBill);
                                      }}
                                      className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs rounded-xl shadow-xs transition flex items-center space-x-1.5 cursor-pointer"
                                    >
                                      <ReceiptText className="h-3.5 w-3.5" />
                                      <span>Receipt</span>
                                    </button>
                                  );
                                }

                                const targetBill = matchedBill || unpaidBills[0];
                                if (!targetBill) return null;
                                return (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setActiveTab('bills');
                                      handleStartPayment(targetBill, 'full');
                                    }}
                                    className="px-3.5 py-2 bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs rounded-xl shadow-xs transition flex items-center space-x-1.5 cursor-pointer"
                                  >
                                    <CreditCard className="h-3.5 w-3.5" />
                                    <span>Settle Now</span>
                                  </button>
                                );
                              })()}
                            </>
                          )}

                          {!n.read && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                acknowledgeNotificationBanners([n]);
                                mockDb.markNotificationRead(n.id);
                                const targetSem = getNotificationSemanticKey(n);
                                const updated = notifications.map(item =>
                                  item.id === n.id || getNotificationSemanticKey(item) === targetSem
                                    ? { ...item, read: true }
                                    : item
                                );
                                notifsRef.current = updated;
                                setNotifications(updated);
                              }}
                              className="text-xs font-bold text-slate-400 hover:text-white hover:underline shrink-0 cursor-pointer px-2 py-1"
                            >
                              Mark Read
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}

                  {/* District Announcements */}
                  {filteredAnnouncements.map((ann, idx) => {
                    const annCat = (ann.category || (ann as any).type || 'info').toLowerCase();
                    const isAlert = annCat === 'disruption' || annCat === 'alert' || annCat === 'emergency' || annCat === 'urgent';
                    const isMaint = annCat === 'maintenance' || annCat === 'warning';
                    const isEvent = annCat === 'event';
                    const annCatLabel = isAlert
                      ? 'Service Interruption'
                      : isMaint
                      ? 'Preventive Maintenance'
                      : isEvent
                      ? 'Community Event'
                      : 'General Notice';
                    return (
                    <div
                      key={`ann-${ann.id || idx}`}
                      onClick={() =>
                        handleOpenNotificationDetailModal({
                          id: `ADVISORY-PREVIEW-${ann.id || idx}`,
                          accountNumber: 'ALL',
                          title: ann.title,
                          message: ann.content,
                          timestamp: ann.date || new Date().toISOString(),
                          type: 'announcement',
                          read: true,
                        })
                      }
                      className={`bg-slate-900 border rounded-2xl p-4 sm:p-5 shadow-md flex items-start justify-between gap-4 text-slate-100 transition cursor-pointer ${
                        isAlert
                          ? 'border-rose-500/40 hover:border-rose-400'
                          : isMaint
                          ? 'border-amber-500/40 hover:border-amber-400'
                          : 'border-slate-800 hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-start gap-3.5 min-w-0">
                        <div className={`p-2.5 border rounded-xl shrink-0 mt-0.5 ${
                          isAlert
                            ? 'bg-rose-500/15 text-rose-400 border-rose-500/30'
                            : isMaint
                            ? 'bg-amber-500/15 text-amber-400 border-amber-500/30'
                            : isEvent
                            ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                            : 'bg-sky-500/15 text-sky-400 border-sky-500/30'
                        }`}>
                          <Bell className="h-5 w-5" />
                        </div>
                        <div className="space-y-1.5 min-w-0">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-400">
                            <span className={`font-semibold ${
                              isAlert
                                ? 'text-rose-400'
                                : isMaint
                                ? 'text-amber-400'
                                : isEvent
                                ? 'text-emerald-400'
                                : 'text-sky-400'
                            }`}>
                              {annCatLabel}
                            </span>
                            <span aria-hidden="true" className="text-slate-600">·</span>
                            <span className="font-mono tabular-nums text-slate-400">{ann.date}</span>
                            <span aria-hidden="true" className="text-slate-600">·</span>
                            <span className="text-slate-400">Issued by {ann.postedBy || (ann as any).author || 'TWD Administration'}</span>
                          </div>
                          <h4 className="text-base font-bold text-white leading-snug">{ann.title}</h4>
                          <p className="text-sm text-slate-200 leading-[1.6] max-w-3xl">{ann.content}</p>
                        </div>
                      </div>
                    </div>
                    );
                  })}
                    </div>
                  )}
                </>
              );
            })()}

          </div>
        )}

        {/* ------------------------------------------------------------- */}
        {/* MODULE 5: MY PROFILE                                         */}
        {/* ------------------------------------------------------------- */}
        {activeTab === 'profile' && (
          <div className="space-y-8 animate-fade-in" id="consumer-tab-profile">
            
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
              
              {/* Left Column: Edit Personal Information & Contact Details (7 Cols) */}
              <div className="lg:col-span-7 bg-slate-900 border border-slate-800 rounded-3xl p-6 sm:p-8 shadow-lg space-y-6 text-slate-100">
                <div>
                  <h3 className="text-base font-bold text-white">
                    Edit Personal Information & Contact Details
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Keep your registered 11-digit mobile contact, email, and service address updated. Duplicate mobile numbers registered to other accounts are strictly prevented.
                  </p>
                </div>

                <form onSubmit={handleUpdateProfile} className="space-y-4">
                  
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                      Full Legal Name
                    </label>
                    <input
                      type="text"
                      required
                      value={editName}
                      onChange={(e) => {
                        isProfileFormDirtyRef.current = true;
                        setEditName(e.target.value);
                      }}
                      className="w-full bg-slate-950 border border-slate-700 focus:border-blue-500 focus:outline-none rounded-xl py-2.5 px-3.5 text-xs text-white font-semibold"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                        Contact Mobile Number (11 Digits)
                      </label>
                      <input
                        type="tel"
                        maxLength={13}
                        placeholder="09171234567"
                        value={editContact}
                        onChange={(e) => {
                          isProfileFormDirtyRef.current = true;
                          const val = e.target.value;
                          setEditContact(val);
                          const trimmed = val.trim();
                          const existingPhone = String(consumerRecord?.contactNumber || '').trim();
                          if (!trimmed || (existingPhone && trimmed === existingPhone)) {
                            setPhoneValidationError(null);
                          } else {
                            const check = validatePhoneInput(val, true);
                            setPhoneValidationError(check.error);
                          }
                        }}
                        className={`w-full bg-slate-950 border rounded-xl py-2.5 px-3.5 text-xs text-white font-mono tabular-nums font-bold focus:outline-none ${
                          phoneValidationError
                            ? 'border-rose-500 focus:border-rose-400 ring-1 ring-rose-500/40'
                            : 'border-slate-700 focus:border-blue-500'
                        }`}
                      />
                      {phoneValidationError ? (
                        <p className="mt-1.5 text-[11px] text-rose-400 font-semibold flex items-start gap-1.5">
                          <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5 text-rose-400" />
                          <span>{phoneValidationError}</span>
                        </p>
                      ) : (
                        <p className="mt-1 text-[11px] text-slate-500">
                          Must be a unique 11-digit PH mobile number (e.g. 0917XXXXXXX) when updating phone.
                        </p>
                      )}
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                        Registered Email
                      </label>
                      <input
                        type="email"
                        required
                        value={editEmail}
                        onChange={(e) => {
                          isProfileFormDirtyRef.current = true;
                          setEditEmail(e.target.value);
                        }}
                        className="w-full bg-slate-950 border border-slate-700 focus:border-blue-500 focus:outline-none rounded-xl py-2.5 px-3.5 text-xs text-white font-mono"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                        Sitio / Zone / House #
                      </label>
                      <input
                        type="text"
                        value={editSitioZone}
                        onChange={(e) => {
                          isProfileFormDirtyRef.current = true;
                          setEditSitioZone(e.target.value);
                        }}
                        placeholder="e.g. Zone 2, Sitio Sto. Nino"
                        className="w-full bg-slate-950 border border-slate-700 focus:border-blue-500 focus:outline-none rounded-xl py-2.5 px-3.5 text-xs text-white placeholder:text-slate-600"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                        Barangay (Place)
                      </label>
                      <select
                        value={editBarangay}
                        onChange={(e) => {
                          isProfileFormDirtyRef.current = true;
                          setEditBarangay(e.target.value);
                        }}
                        className="w-full bg-slate-950 border border-slate-700 focus:border-blue-500 focus:outline-none rounded-xl py-2.5 px-3.5 text-xs text-white"
                      >
                        {(() => {
                          const list = mockDb.getBarangays();
                          const names = Array.from(
                            new Set([
                              ...list.map((b) => b.name),
                              ...(editBarangay ? [editBarangay] : []),
                              ...(consumerRecord.barangay ? [consumerRecord.barangay] : []),
                            ])
                          ).filter(Boolean);
                          return names.map((name) => (
                            <option key={name} value={name}>
                              {name}
                            </option>
                          ));
                        })()}
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                      Full Service Address / Street
                    </label>
                    <input
                      type="text"
                      required
                      value={editAddress}
                      onChange={(e) => {
                        isProfileFormDirtyRef.current = true;
                        setEditAddress(e.target.value);
                      }}
                      className="w-full bg-slate-950 border border-slate-700 focus:border-blue-500 focus:outline-none rounded-xl py-2.5 px-3.5 text-xs text-white"
                    />
                  </div>

                  {consumerRecord.consumerType === 'Commercial' ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-800">
                      <div>
                        <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                          Business Name
                        </label>
                        <input
                          type="text"
                          value={editBusinessName}
                          onChange={(e) => {
                            isProfileFormDirtyRef.current = true;
                            setEditBusinessName(e.target.value);
                          }}
                          className="w-full bg-slate-950 border border-slate-700 focus:border-blue-500 focus:outline-none rounded-xl py-2.5 px-3.5 text-xs text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                          Business Type
                        </label>
                        <input
                          type="text"
                          value={editBusinessType}
                          onChange={(e) => {
                            isProfileFormDirtyRef.current = true;
                            setEditBusinessType(e.target.value);
                          }}
                          className="w-full bg-slate-950 border border-slate-700 focus:border-blue-500 focus:outline-none rounded-xl py-2.5 px-3.5 text-xs text-white"
                        />
                      </div>
                    </div>
                  ) : (
                    <div>
                      <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                        Household Information / Members
                      </label>
                      <input
                        type="text"
                        value={editHouseholdInfo}
                        onChange={(e) => {
                          isProfileFormDirtyRef.current = true;
                          setEditHouseholdInfo(e.target.value);
                        }}
                        placeholder="e.g. 4 family members"
                        className="w-full bg-slate-950 border border-slate-700 focus:border-blue-500 focus:outline-none rounded-xl py-2.5 px-3.5 text-xs text-white placeholder:text-slate-600"
                      />
                    </div>
                  )}

                  <div className="pt-2 flex flex-wrap items-center gap-3">
                    <button
                      type="submit"
                      disabled={isSavingProfile || Boolean(phoneValidationError)}
                      className={`px-6 py-2.5 font-bold text-xs rounded-xl shadow-md transition flex items-center space-x-2 ${
                        isSavingProfile || Boolean(phoneValidationError)
                          ? 'bg-slate-800 text-slate-500 border border-slate-700 cursor-not-allowed'
                          : 'bg-blue-600 hover:bg-blue-500 text-white cursor-pointer'
                      }`}
                    >
                      {isSavingProfile ? (
                        <>
                          <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                          <span>Saving Profile...</span>
                        </>
                      ) : (
                        <span>Save Profile Changes</span>
                      )}
                    </button>
                    {profileSavedNotice && (
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-400">
                        <CheckCircle2 className="h-4 w-4 shrink-0" />
                        <span>{profileSavedNotice}</span>
                      </span>
                    )}
                  </div>

                </form>
              </div>

              {/* Right Column: Security Credentials & Official Parameters (5 Cols) */}
              <div className="lg:col-span-5 space-y-6">
                
                {/* Official Parameters Read-Only Card */}
                <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 shadow-lg space-y-4 text-slate-100">
                  <h4 className="text-xs font-bold text-slate-300">
                    Official Connection Parameters
                  </h4>

                  <div className="divide-y divide-slate-800 text-xs">
                    <div className="py-2.5 flex justify-between">
                      <span className="text-slate-400">Official Account Number:</span>
                      <span className="font-mono tabular-nums font-bold text-amber-300">{consumerRecord.accountNumber || 'Pending Issuance'}</span>
                    </div>
                    <div className="py-2.5 flex justify-between">
                      <span className="text-slate-400">Water Meter Tag Number:</span>
                      <span className="font-mono tabular-nums font-bold text-sky-400">{consumerRecord.meterNumber || 'Pending Issuance'}</span>
                    </div>
                    <div className="py-2.5 flex justify-between">
                      <span className="text-slate-400">Assigned Barangay:</span>
                      <span className="font-bold text-white">{consumerRecord.barangay || 'Poblacion'}</span>
                    </div>
                    <div className="py-2.5 flex justify-between">
                      <span className="text-slate-400">Classification:</span>
                      <span className="font-bold text-white">{consumerRecord.consumerType || 'Residential'}</span>
                    </div>
                    <div className="py-2.5 flex justify-between">
                      <span className="text-slate-400">Connection Status:</span>
                      <span className={`font-bold capitalize ${
                        normalizedConsumerStatus === 'disconnected'
                          ? 'text-rose-400'
                          : hasApprovedExtensionUnderNotice
                          ? 'text-emerald-300'
                          : hasActiveDisconnectionNotice
                          ? 'text-amber-300'
                          : 'text-emerald-400'
                      }`}>
                        {normalizedConsumerStatus === 'disconnected'
                          ? 'Disconnected'
                          : hasApprovedExtensionUnderNotice
                          ? `Extension Active (Until ${consumerRecord.extensionGrantedUntil})`
                          : hasActiveDisconnectionNotice
                          ? 'Disconnection Notice'
                          : normalizedConsumerStatus}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Change Password Form */}
                <form onSubmit={handleUpdatePassword} className="bg-slate-900 border border-slate-800 rounded-3xl p-6 shadow-lg space-y-4 text-slate-100">
                  <div className="border-b border-slate-800 pb-2.5">
                    <h4 className="text-sm font-bold text-white">
                      Change Account Password
                    </h4>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      New password must be at least 6 characters and different from your current password.
                    </p>
                  </div>

                  {passwordError && (
                    <div className="p-3 bg-rose-950/80 border border-rose-500/40 rounded-xl text-xs text-rose-200 flex items-start gap-2">
                      <AlertCircle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
                      <span className="font-medium">{passwordError}</span>
                    </div>
                  )}

                  <div className="space-y-3">
                    <input
                      type="email"
                      name="username"
                      autoComplete="username"
                      value={currentUser.email || consumerRecord.email || ''}
                      readOnly
                      tabIndex={-1}
                      aria-hidden="true"
                      className="sr-only"
                    />
                    <div>
                      <label className="block text-xs font-semibold text-slate-300 mb-1">
                        Current Password
                      </label>
                      <div className="relative">
                        <input
                          type={showPasswordOld ? 'text' : 'password'}
                          autoComplete="current-password"
                          required
                          value={passwordOld}
                          onChange={(e) => {
                            setPasswordOld(e.target.value);
                            setPasswordError(null);
                          }}
                          placeholder="Enter current password"
                          className="w-full bg-slate-950 border border-slate-700 focus:border-blue-500 focus:outline-none rounded-xl py-2.5 pl-3 pr-10 text-xs text-white placeholder:text-slate-600"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPasswordOld((prev) => !prev)}
                          className="absolute inset-y-0 right-0 px-3 flex items-center text-slate-400 hover:text-white transition cursor-pointer"
                          title={showPasswordOld ? 'Hide current password' : 'Show current password'}
                          aria-label={showPasswordOld ? 'Hide current password' : 'Show current password'}
                        >
                          {showPasswordOld ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-300 mb-1">
                        New Password
                      </label>
                      <div className="relative">
                        <input
                          type={showPasswordNew ? 'text' : 'password'}
                          autoComplete="new-password"
                          required
                          minLength={6}
                          value={passwordNew}
                          onChange={(e) => {
                            setPasswordNew(e.target.value);
                            setPasswordError(null);
                          }}
                          placeholder="At least 6 characters (must be new)"
                          className={`w-full bg-slate-950 border rounded-xl py-2.5 pl-3 pr-10 text-xs text-white placeholder:text-slate-600 focus:outline-none ${
                            passwordNew && passwordOld && passwordNew === passwordOld
                              ? 'border-rose-500 focus:border-rose-400'
                              : 'border-slate-700 focus:border-blue-500'
                          }`}
                        />
                        <button
                          type="button"
                          onClick={() => setShowPasswordNew((prev) => !prev)}
                          className="absolute inset-y-0 right-0 px-3 flex items-center text-slate-400 hover:text-white transition cursor-pointer"
                          title={showPasswordNew ? 'Hide new password' : 'Show new password'}
                          aria-label={showPasswordNew ? 'Hide new password' : 'Show new password'}
                        >
                          {showPasswordNew ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                      </div>
                      {passwordNew && passwordOld && passwordNew === passwordOld && (
                        <p className="mt-1 text-[11px] text-rose-400 font-semibold">
                          New password cannot be the same as your current password.
                        </p>
                      )}
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-300 mb-1">
                        Confirm New Password
                      </label>
                      <div className="relative">
                        <input
                          type={showPasswordConfirm ? 'text' : 'password'}
                          autoComplete="new-password"
                          required
                          value={passwordConfirm}
                          onChange={(e) => {
                            setPasswordConfirm(e.target.value);
                            setPasswordError(null);
                          }}
                          placeholder="Re-enter new password"
                          className={`w-full bg-slate-950 border rounded-xl py-2.5 pl-3 pr-10 text-xs text-white placeholder:text-slate-600 focus:outline-none ${
                            passwordConfirm && passwordNew && passwordConfirm !== passwordNew
                              ? 'border-rose-500 focus:border-rose-400'
                              : 'border-slate-700 focus:border-blue-500'
                          }`}
                        />
                        <button
                          type="button"
                          onClick={() => setShowPasswordConfirm((prev) => !prev)}
                          className="absolute inset-y-0 right-0 px-3 flex items-center text-slate-400 hover:text-white transition cursor-pointer"
                          title={showPasswordConfirm ? 'Hide confirmation password' : 'Show confirmation password'}
                          aria-label={showPasswordConfirm ? 'Hide confirmation password' : 'Show confirmation password'}
                        >
                          {showPasswordConfirm ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                      </div>
                      {passwordConfirm && passwordNew && passwordConfirm !== passwordNew && (
                        <p className="mt-1 text-[11px] text-rose-400 font-semibold">
                          Confirmation does not match new password.
                        </p>
                      )}
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={
                      isUpdatingPassword ||
                      Boolean(passwordNew && passwordOld && passwordNew === passwordOld) ||
                      Boolean(passwordConfirm && passwordNew && passwordConfirm !== passwordNew)
                    }
                    className={`w-full py-2.5 font-bold text-xs rounded-xl transition flex items-center justify-center space-x-2 ${
                      isUpdatingPassword ||
                      Boolean(passwordNew && passwordOld && passwordNew === passwordOld) ||
                      Boolean(passwordConfirm && passwordNew && passwordConfirm !== passwordNew)
                        ? 'bg-slate-800 text-slate-500 border border-slate-700 cursor-not-allowed'
                        : 'bg-blue-600 hover:bg-blue-500 text-white shadow-md cursor-pointer'
                    }`}
                  >
                    {isUpdatingPassword ? (
                      <>
                        <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                        <span>Saving New Password...</span>
                      </>
                    ) : (
                      <span>Update & Save Password</span>
                    )}
                  </button>
                </form>

              </div>

            </div>

          </div>
        )}
        </ModuleStage>
      )}

      </main>

      {/* DIGITAL RECEIPT MODAL */}
      <Modal
        isOpen={Boolean(
          receiptDetailModal &&
            isOfficialBillIssued(receiptDetailModal) &&
            (receiptDetailModal.paymentStatus === 'paid' ||
              receiptDetailModal.paymentStatus === 'partial' ||
              (receiptDetailModal.paidAmount || 0) > 0)
        )}
        onClose={() => setReceiptDetailModal(null)}
        size="sm"
        zIndexClass="z-50"
        backdropClassName="fixed inset-0 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center z-50 p-2.5 sm:p-4 animate-fade-in print:bg-white print:p-0"
        dialogClassName="contents"
        ariaLabel="Official Electronic Payment Receipt"
      >
        {receiptDetailModal && (
          <div
            id="consumer-receipt-slip-area"
            className="bg-slate-900 border border-slate-800 text-slate-100 print:bg-white print:text-slate-900 print:border-slate-200 rounded-2xl w-full max-w-sm max-h-[88vh] overflow-y-auto p-5 space-y-4 relative shadow-2xl animate-scale-up"
            onClick={(e) => e.stopPropagation()}
          >
            <button 
              type="button"
              onClick={() => setReceiptDetailModal(null)}
              className="absolute top-3.5 right-3.5 p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer print:hidden"
              title="Close"
              aria-label="Close receipt"
            >
              <X className="h-4 w-4" />
            </button>

            <div className="text-center space-y-0.5 pt-1">
              <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-400 print:text-emerald-700">
                <ShieldCheck className="h-4 w-4 shrink-0" />
                <span>Tagoloan Water District</span>
              </div>
              <h3 className="text-sm sm:text-base font-semibold text-white print:text-slate-900 leading-tight">
                Official Electronic Payment Receipt
              </h3>
            </div>

            <div className="border-t border-b border-slate-800 print:border-slate-200 border-dashed py-3 space-y-2 text-xs text-slate-300 print:text-slate-700 font-mono tabular-nums">
              <div className="flex justify-between gap-2">
                <span className="text-slate-400 font-sans">Consumer Name:</span>
                <span className="font-bold text-white print:text-slate-900 font-sans text-right">{consumerRecord.name}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-400 font-sans">Billing Cycle:</span>
                <span className="font-bold text-white print:text-slate-900">{receiptDetailModal.billingPeriod}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-400 font-sans">Account Number:</span>
                <span className="font-bold text-amber-300 print:text-slate-900">{receiptDetailModal.accountNumber}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-400 font-sans">Water Meter Tag:</span>
                <span className="font-bold text-sky-400 print:text-blue-700">{receiptDetailModal.meterNumber}</span>
              </div>
              {(() => {
                const odo = resolveReadingOdometer(receiptDetailModal);
                return (
                  <>
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-400 font-sans">Meter Reading:</span>
                      <span className="font-bold text-slate-200 print:text-slate-800">
                        {formatOdometerReading(odo.previousReading)} → {formatOdometerReading(odo.presentReading)}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-400 font-sans">Net Usage:</span>
                      <span className="font-black text-sky-400 print:text-blue-700">
                        {odo.consumption} m³
                      </span>
                    </div>
                  </>
                );
              })()}
              <div className="flex justify-between gap-2">
                <span className="text-slate-400 font-sans">Method:</span>
                <span className="font-bold text-slate-200 print:text-slate-800 uppercase">{receiptDetailModal.paymentMethod || 'Online Gateway'}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-400 font-sans">Official Receipt #:</span>
                <span className="font-bold text-white print:text-slate-900 uppercase">{receiptDetailModal.orNumber || receiptDetailModal.paymentReference || 'N/A'}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-400 font-sans">Date Settled:</span>
                <span className="font-bold text-slate-200 print:text-slate-800">{receiptDetailModal.paymentDate || 'N/A'}</span>
              </div>
              {(() => {
                const st = getCanonicalBillSettlement(receiptDetailModal, consumerRecord.consumerType);
                const totalCost = st.grossTotal;
                const isPart = st.isPartial;
                const paid = st.isPaid ? Math.max(totalCost, st.paidAmount) : st.paidAmount;
                const rem = st.remainingBalance;

                return (
                  <>
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-400 font-sans">Payment Status:</span>
                      <span className={`font-bold font-sans ${isPart ? 'text-amber-400 print:text-amber-700' : 'text-emerald-400 print:text-emerald-700'}`}>
                        {isPart ? 'Partial Payment Credited' : 'Paid in Full (Settled)'}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-400 font-sans">Basic Water Charge:</span>
                      <span className="font-bold text-slate-200 print:text-slate-800">₱{st.basicCharge.toFixed(2)}</span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-400 font-sans">2% Franchise Tax:</span>
                      <span className="font-bold text-slate-200 print:text-slate-800">₱{st.franchiseTax.toFixed(2)}</span>
                    </div>
                    {st.arrears > 0 && (
                      <div className="flex justify-between gap-2">
                        <span className="text-slate-400 font-sans">Arrears Included:</span>
                        <span className="font-bold text-slate-200 print:text-slate-800">₱{st.arrears.toFixed(2)}</span>
                      </div>
                    )}
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-400 font-sans">Gross Statement Total:</span>
                      <span className="font-bold text-white print:text-slate-900">₱{totalCost.toFixed(2)}</span>
                    </div>
                    <div className="pt-2 border-t border-slate-800 print:border-slate-200 border-dashed flex justify-between items-baseline">
                      <span className="text-xs font-bold text-white print:text-slate-900 font-sans">{isPart ? 'Amount Paid / Credited:' : 'Total Amount Paid:'}</span>
                      <span className="text-lg font-black text-emerald-400 print:text-emerald-700 font-sans tabular-nums">
                        ₱{paid.toFixed(2)}
                      </span>
                    </div>
                    <div className="flex justify-between items-baseline pt-0.5">
                      <span className={`text-xs font-bold font-sans ${isPart ? 'text-amber-400 print:text-amber-700' : 'text-emerald-400 print:text-emerald-700'}`}>
                        Remaining Balance Due:
                      </span>
                      <span className={`text-xs font-black font-sans tabular-nums ${isPart ? 'text-amber-300 print:text-amber-700' : 'text-emerald-400 print:text-emerald-700'}`}>
                        ₱{rem.toFixed(2)}
                      </span>
                    </div>
                  </>
                );
              })()}
            </div>

            <div className="text-center space-y-0.5">
              <p className="text-xs font-mono tracking-[4px] text-slate-600 print:text-slate-300">|||||| |||| ||||||</p>
              <p className="text-[10px] text-slate-400 font-mono font-semibold">TWD-OR-{receiptDetailModal.id}</p>
            </div>

            <div className="flex items-center gap-2 pt-1 print:hidden">
              <ModalButton
                variant="primary"
                onClick={async () => {
                  if (!consumerRecord || isDownloadingReceiptPdf) return;
                  setIsDownloadingReceiptPdf(true);
                  try {
                    const st = getCanonicalBillSettlement(receiptDetailModal, consumerRecord.consumerType);
                    const odo = resolveReadingOdometer(receiptDetailModal);
                    await downloadOfficialReceiptPdf({
                      orNumber: receiptDetailModal.orNumber || receiptDetailModal.paymentReference || `OR-${receiptDetailModal.id}`,
                      cashierName: receiptDetailModal.cashierName || 'Official TWD Cashier',
                      paymentDate: receiptDetailModal.paymentDate,
                      paymentMethod: receiptDetailModal.paymentMethod || 'Online Gateway',
                      transactionId: receiptDetailModal.transactionId,
                      accountNumber: receiptDetailModal.accountNumber || consumerRecord.accountNumber,
                      consumerName: consumerRecord.name,
                      address: consumerRecord.address,
                      barangay: consumerRecord.barangay,
                      meterNumber: receiptDetailModal.meterNumber || consumerRecord.meterNumber,
                      consumption: odo.consumption,
                      previousReading: odo.previousReading,
                      presentReading: odo.presentReading,
                      basicCharge: st.basicCharge,
                      franchiseTax: st.franchiseTax,
                      arrears: st.arrears,
                      grossTotal: st.grossTotal,
                      amountPaid: st.isPaid ? Math.max(st.grossTotal, st.paidAmount) : st.paidAmount,
                      remainingBalance: st.remainingBalance,
                    });
                  } finally {
                    setIsDownloadingReceiptPdf(false);
                  }
                }}
                disabled={isDownloadingReceiptPdf}
                className="flex-1"
                id="consumer-download-receipt-pdf-btn"
              >
                <Download className="h-3.5 w-3.5" />
                <span>{isDownloadingReceiptPdf ? 'Downloading...' : 'Download PDF'}</span>
              </ModalButton>

              <ModalButton
                variant="secondary"
                onClick={() => printCleanElement('consumer-receipt-slip-area')}
                className="flex-1"
                id="consumer-print-receipt-btn"
              >
                <Printer className="h-3.5 w-3.5" />
                <span>Print</span>
              </ModalButton>
              <ModalButton
                variant="ghost"
                onClick={() => setReceiptDetailModal(null)}
              >
                Close
              </ModalButton>
            </div>

          </div>
        )}
      </Modal>

      {/* BILL DETAILS ITEMIZED BREAKDOWN MODAL */}
      {consumerRecord && isBillDetailsOpen && (billDetailsReading || latestBill) && isOfficialBillIssued(billDetailsReading || latestBill) && (
        <BillDetails
          reading={billDetailsReading || latestBill}
          consumer={consumerRecord}
          calculateCostOf={calculateCostOf}
          isModal={true}
          isOpen={isBillDetailsOpen}
          onClose={() => {
            setIsBillDetailsOpen(false);
            setBillDetailsReading(null);
          }}
          onPayBill={(r) => {
            setIsBillDetailsOpen(false);
            setActiveTab('bills');
            handleStartPayment(r, 'full');
          }}
        />
      )}

      {/* OVERALL BILL COMPUTATION & DISCONNECTION NOTICE BREAKDOWN MODAL */}
      {consumerRecord && (
        <OverallBillComputationModal
          isOpen={isOverallComputationOpen}
          onClose={() => setIsOverallComputationOpen(false)}
          consumer={consumerRecord}
          billedReadings={billedReadings}
          activeTariff={activeTariff}
          delinquencySummary={delinquencySummary}
          accountBillIncMap={accountBillIncMap}
          liveDisplayBalance={liveDisplayBalance}
          hasActiveDisconnectionNotice={hasActiveDisconnectionNotice}
          hasApprovedExtensionUnderNotice={hasApprovedExtensionUnderNotice}
          normalizedConsumerStatus={normalizedConsumerStatus}
          initialTab={overallComputationTab}
          onSettleBalance={() => {
            handleConsumerTabChange('bills');
            const targetBill = unpaidBills[0] || overdueBills[0] || latestBill;
            if (targetBill) {
              handleStartPayment(targetBill, 'full');
            }
          }}
          onRequestExtension={() => setIsExtensionModalOpen(true)}
          onViewBillDetails={(reading) => {
            setBillDetailsReading(reading);
            setIsBillDetailsOpen(true);
          }}
        />
      )}

      {/* OFFICIAL CASHIER RECEIPT UPLOAD & VALIDATION MODAL */}
      {consumerRecord && (
        <UploadReceiptModal
          isOpen={isUploadReceiptOpen}
          reading={uploadReceiptReading || unpaidBills[0] || latestBill}
          allReadings={billedReadings}
          consumerRecord={consumerRecord}
          onClose={() => {
            setIsUploadReceiptOpen(false);
            setUploadReceiptReading(null);
          }}
          onSuccess={(updatedReading) => {
            setSpotlightReading(updatedReading);
            setReceiptDetailModal(updatedReading);
            const cleanTargetAcc = String(consumerRecord.accountNumber || '').replace(/^#/, '').trim().toUpperCase();
            const allMockR = mockDb.getReadings();
            const allLocalR = allMockR
              .filter(r => r && r.status === 'verified' && String(r.accountNumber || '').replace(/^#/, '').trim().toUpperCase() === cleanTargetAcc)
              .sort(compareReadingsCanonical);
            setReadings(allLocalR);
            readingsRef.current = allLocalR;
            setConsumerRecord(prev => {
              const currentBal = computeAccountOutstandingBalance(allMockR, prev.accountNumber, prev.consumerType);
              const delinqAfter = evaluateCanonicalAccountDelinquency(allLocalR, prev, prev.consumerType);
              const prevNormStatus = normalizeConsumerStatus(prev.status, prev.isDisconnected);
              const canRestoreActive =
                prevNormStatus !== 'disconnected' &&
                (currentBal <= 0.5 || (!prev.manualDisconnectionNotice && !delinqAfter.isGracePeriodNoticeEligible));
              const nextStatus = canRestoreActive ? 'active' : prevNormStatus;
              const next: Consumer = {
                ...prev,
                outstandingBalance: currentBal,
                status: nextStatus,
                isDisconnected: nextStatus === 'disconnected',
                ...(canRestoreActive
                  ? {
                      statusUpdatedAt: new Date().toISOString(),
                      disconnectionNoticeDate: undefined,
                      disconnectionCutoffDate: undefined,
                      manualDisconnectionNotice: undefined,
                      blockReason: undefined,
                      gracePeriodOverdueDays: 0,
                      unpaidCyclesCount: 0,
                    }
                  : {}),
              };
              consumerRecordRef.current = next;
              return next;
            });
            loadConsumerInfo(true);
          }}
          onReceiptValidated={(receipt) => {
            setPaymentConfirmationToast({
              period: receipt.billingPeriod,
              amount: receipt.amountPaid,
              remaining: receipt.remainingBalance,
              isPartial: receipt.isPartial,
              reference: receipt.orNumber,
              date: receipt.paymentDate
            });
            const cleanTargetAcc = String(consumerRecord.accountNumber || '').replace(/^#/, '').trim().toUpperCase();
            const allMockR = mockDb.getReadings();
            const allLocalR = allMockR
              .filter(r => r && r.status === 'verified' && String(r.accountNumber || '').replace(/^#/, '').trim().toUpperCase() === cleanTargetAcc)
              .sort(compareReadingsCanonical);
            setReadings(allLocalR);
            readingsRef.current = allLocalR;
            setConsumerRecord(prev => {
              const currentBal = computeAccountOutstandingBalance(allMockR, prev.accountNumber, prev.consumerType);
              const delinqAfter = evaluateCanonicalAccountDelinquency(allLocalR, prev, prev.consumerType);
              const prevNormStatus = normalizeConsumerStatus(prev.status, prev.isDisconnected);
              const canRestoreActive =
                prevNormStatus !== 'disconnected' &&
                (currentBal <= 0.5 || (!prev.manualDisconnectionNotice && !delinqAfter.isGracePeriodNoticeEligible));
              const nextStatus = canRestoreActive ? 'active' : prevNormStatus;
              const next: Consumer = {
                ...prev,
                outstandingBalance: currentBal,
                status: nextStatus,
                isDisconnected: nextStatus === 'disconnected',
                ...(canRestoreActive
                  ? {
                      statusUpdatedAt: new Date().toISOString(),
                      disconnectionNoticeDate: undefined,
                      disconnectionCutoffDate: undefined,
                      manualDisconnectionNotice: undefined,
                      blockReason: undefined,
                      gracePeriodOverdueDays: 0,
                      unpaidCyclesCount: 0,
                    }
                  : {}),
              };
              consumerRecordRef.current = next;
              return next;
            });
            loadConsumerInfo(true);
          }}
          calculateCostOf={calculateCostOf}
        />
      )}

      {/* CONSUMER MONTHLY USAGE & HOUSEHOLD BENCHMARK REPORT MODAL */}
      {consumerRecord && (
        <MonthlyUsageReportModal
          isOpen={isUsageReportModalOpen}
          consumer={consumerRecord}
          readings={readings}
          allHistoryReadings={allHistoryReadings}
          onClose={() => setIsUsageReportModalOpen(false)}
        />
      )}

      {/* UPLOADED PHYSICAL RECEIPT VIEWER MODAL */}
      <Modal
        isOpen={Boolean(viewingReceiptReading)}
        onClose={() => setViewingReceiptReading(null)}
        size="md"
        zIndexClass="z-50"
        ariaLabel="Validated Cashier Slip"
      >
        {viewingReceiptReading && (
          <>
            <NotificationModalHeader
              title="Validated Cashier Slip"
              idCode={viewingReceiptReading.orNumber || 'OR-PENDING'}
              status={{ label: 'Verified Receipt', tone: 'success' }}
              category="Official Physical Receipt Verification"
              timestamp={viewingReceiptReading.paymentDate || undefined}
              tone="success"
              icon={<ShieldCheck className="h-4 w-4" />}
              onClose={() => setViewingReceiptReading(null)}
            />
            <ModalBody>
              <NoticeDetailGrid
                columns={2}
                items={[
                  {
                    label: 'OR Number',
                    value: viewingReceiptReading.orNumber || 'OR-PENDING',
                    tone: 'warning',
                    mono: true,
                  },
                  {
                    label: 'Amount Credited',
                    value: `₱${(viewingReceiptReading.paidAmount || 0).toFixed(2)}`,
                    tone: 'success',
                    mono: true,
                  },
                  {
                    label: 'Billing Period',
                    value: viewingReceiptReading.billingPeriod,
                  },
                  {
                    label: 'Verification Date',
                    value: viewingReceiptReading.paymentDate || 'Verified',
                    mono: true,
                  },
                ]}
              />

              {viewingReceiptReading.paymentReceiptUrl ? (
                <div className="rounded-xl overflow-hidden border border-slate-800 bg-slate-950 p-2 max-h-80 flex items-center justify-center">
                  <img
                    src={viewingReceiptReading.paymentReceiptUrl}
                    alt="Physical Cashier Receipt"
                    className="max-h-72 w-auto object-contain rounded-lg shadow"
                    referrerPolicy="no-referrer"
                  />
                </div>
              ) : (
                <div className="py-8 text-center text-xs text-slate-400 bg-slate-950/75 rounded-xl border border-slate-800">
                  No image photo attached for this statement.
                </div>
              )}
            </ModalBody>
            <ModalFooter>
              <ModalButton variant="secondary" onClick={() => setViewingReceiptReading(null)}>
                Close Viewer
              </ModalButton>
            </ModalFooter>
          </>
        )}
      </Modal>

      {/* Official Tariff Schedule & Price Hike Modal */}
      <Modal
        isOpen={showTariffScheduleModal}
        onClose={() => setShowTariffScheduleModal(false)}
        size="lg"
        zIndexClass="z-[120]"
        ariaLabel="Water Tariff Rates and Adjustment Schedule"
      >
        <NotificationModalHeader
          title="Water Tariff Rates & Price Adjustment Schedule"
          idCode={activeTariff.resolutionNumber}
          status={{ label: 'Official Schedule', tone: 'info' }}
          timestamp={activeTariff.effectiveDate}
          tone="info"
          icon={<FileText className="h-4 w-4" />}
          onClose={() => setShowTariffScheduleModal(false)}
        />
        <ModalBody>
          <ActionGuidanceBox
            tone="info"
            title={`Effective Implementation Date: ${activeTariff.effectiveDate}`}
            description={
              activeTariff.memoNotes ||
              'Tagoloan Water District operational tariff schedule adjustment implemented under Presidential Decree No. 198 and LWUA regulatory guidelines.'
            }
          />

          <div className="space-y-2.5">
            <h4 className="text-xs font-semibold text-slate-300">
              Active Rate Brackets · {consumerRecord?.consumerType === 'Commercial' ? 'Commercial Connections' : 'Domestic / Residential Connections'}
            </h4>

            <div className="border border-slate-800 rounded-xl overflow-x-auto">
              <table className="min-w-full text-xs text-left">
                <thead className="bg-slate-950 text-[11px] font-semibold text-slate-400 border-b border-slate-800">
                  <tr>
                    <th className="py-2 px-3.5">Consumption Tier</th>
                    <th className="py-2 px-3.5">Volume Range</th>
                    <th className="py-2 px-3.5 text-right">Approved Rate (₱)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800 font-medium text-slate-200">
                  {consumerRecord?.consumerType === 'Commercial' ? (
                    <>
                      <tr className="bg-slate-950/60">
                        <td className="py-2 px-3.5 font-semibold text-slate-300">No Consumption (No Charge)</td>
                        <td className="py-2 px-3.5 text-slate-400 font-mono tabular-nums">0 m³</td>
                        <td className="py-2 px-3.5 text-right font-mono tabular-nums font-bold text-slate-300">₱0.00</td>
                      </tr>
                      <tr className="bg-blue-950/40">
                        <td className="py-2 px-3.5 font-bold text-white">Minimum Charge (Flat)</td>
                        <td className="py-2 px-3.5 text-slate-400 font-mono tabular-nums">1 – 10 m³</td>
                        <td className="py-2 px-3.5 text-right font-mono tabular-nums font-bold text-blue-400">₱{activeTariff.commercial.baseMinCharge.toFixed(2)}</td>
                      </tr>
                      <tr className="hover:bg-slate-850">
                        <td className="py-2 px-3.5">Tier 1: Incremental</td>
                        <td className="py-2 px-3.5 text-slate-400 font-mono tabular-nums">11 – 20 m³</td>
                        <td className="py-2 px-3.5 text-right font-mono tabular-nums text-white">₱{activeTariff.commercial.tier1_rate.toFixed(2)} / m³</td>
                      </tr>
                      <tr className="hover:bg-slate-850">
                        <td className="py-2 px-3.5">Tier 2: Commercial</td>
                        <td className="py-2 px-3.5 text-slate-400 font-mono tabular-nums">21 – 30 m³</td>
                        <td className="py-2 px-3.5 text-right font-mono tabular-nums text-white">₱{activeTariff.commercial.tier2_rate.toFixed(2)} / m³</td>
                      </tr>
                      <tr className="hover:bg-slate-800/50">
                        <td className="py-2 px-3.5">Tier 3: Commercial</td>
                        <td className="py-2 px-3.5 text-slate-400 font-mono tabular-nums">31 – 40 m³</td>
                        <td className="py-2 px-3.5 text-right font-mono tabular-nums text-white">₱{activeTariff.commercial.tier3_rate.toFixed(2)} / m³</td>
                      </tr>
                      <tr className="hover:bg-slate-800/50">
                        <td className="py-2 px-3.5">Tier 4: High Commercial</td>
                        <td className="py-2 px-3.5 text-slate-400 font-mono tabular-nums">41 – 50 m³</td>
                        <td className="py-2 px-3.5 text-right font-mono tabular-nums text-white">₱{activeTariff.commercial.tier4_rate.toFixed(2)} / m³</td>
                      </tr>
                      <tr className="hover:bg-slate-800/50">
                        <td className="py-2 px-3.5">Tier 5: Industrial / Max</td>
                        <td className="py-2 px-3.5 text-slate-400 font-mono tabular-nums">51+ m³</td>
                        <td className="py-2 px-3.5 text-right font-mono tabular-nums text-white">₱{activeTariff.commercial.tier5_rate.toFixed(2)} / m³</td>
                      </tr>
                    </>
                  ) : (
                    <>
                      <tr className="bg-slate-950/60">
                        <td className="py-2 px-3.5 font-semibold text-slate-300">No Consumption (No Charge)</td>
                        <td className="py-2 px-3.5 text-slate-400 font-mono tabular-nums">0 m³</td>
                        <td className="py-2 px-3.5 text-right font-mono tabular-nums font-bold text-slate-300">₱0.00</td>
                      </tr>
                      <tr className="bg-emerald-950/40">
                        <td className="py-2 px-3.5 font-bold text-white">Minimum Charge (Flat)</td>
                        <td className="py-2 px-3.5 text-slate-400 font-mono tabular-nums">1 – 10 m³</td>
                        <td className="py-2 px-3.5 text-right font-mono tabular-nums font-bold text-emerald-400">₱{activeTariff.residential.baseMinCharge.toFixed(2)}</td>
                      </tr>
                      <tr className="hover:bg-slate-800/50">
                        <td className="py-2 px-3.5">Tier 1: Incremental</td>
                        <td className="py-2 px-3.5 text-slate-400 font-mono tabular-nums">11 – 20 m³</td>
                        <td className="py-2 px-3.5 text-right font-mono tabular-nums text-white">₱{activeTariff.residential.tier1_rate.toFixed(2)} / m³</td>
                      </tr>
                      <tr className="hover:bg-slate-800/50">
                        <td className="py-2 px-3.5">Tier 2: Standard Domestic</td>
                        <td className="py-2 px-3.5 text-slate-400 font-mono tabular-nums">21 – 30 m³</td>
                        <td className="py-2 px-3.5 text-right font-mono tabular-nums text-white">₱{activeTariff.residential.tier2_rate.toFixed(2)} / m³</td>
                      </tr>
                      <tr className="hover:bg-slate-800/50">
                        <td className="py-2 px-3.5">Tier 3: Moderate Domestic</td>
                        <td className="py-2 px-3.5 text-slate-400 font-mono tabular-nums">31 – 40 m³</td>
                        <td className="py-2 px-3.5 text-right font-mono tabular-nums text-white">₱{activeTariff.residential.tier3_rate.toFixed(2)} / m³</td>
                      </tr>
                      <tr className="hover:bg-slate-800/50">
                        <td className="py-2 px-3.5">Tier 4: High Domestic</td>
                        <td className="py-2 px-3.5 text-slate-400 font-mono tabular-nums">41 – 50 m³</td>
                        <td className="py-2 px-3.5 text-right font-mono tabular-nums text-white">₱{activeTariff.residential.tier4_rate.toFixed(2)} / m³</td>
                      </tr>
                      <tr className="hover:bg-slate-800/50">
                        <td className="py-2 px-3.5">Tier 5: Heavy Consumption</td>
                        <td className="py-2 px-3.5 text-slate-400 font-mono tabular-nums">51+ m³</td>
                        <td className="py-2 px-3.5 text-right font-mono tabular-nums text-white">₱{activeTariff.residential.tier5_rate.toFixed(2)} / m³</td>
                      </tr>
                    </>
                  )}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400 font-mono tabular-nums">
              <span>0 m³ = <strong className="text-slate-200">₱0.00</strong> · Residential Min: <strong className="text-emerald-400">₱{activeTariff.residential.baseMinCharge.toFixed(2)}</strong> · Commercial Min: <strong className="text-blue-400">₱{activeTariff.commercial.baseMinCharge.toFixed(2)}</strong> (1–10 m³)</span>
              <span>Franchise Tax: <strong className="text-slate-200">{(activeTariff.franchiseTaxRate * 100).toFixed(0)}%</strong> · Late Penalty: <strong className="text-slate-200">{(activeTariff.latePaymentSurchargeRate * 100).toFixed(0)}%</strong></span>
            </div>
          </div>
        </ModalBody>
        <ModalFooter>
          <ModalButton variant="primary" onClick={() => setShowTariffScheduleModal(false)}>
            Acknowledge &amp; Close
          </ModalButton>
        </ModalFooter>
      </Modal>

      {/* NOTIFICATION DETAIL POP-UP MODAL */}
      {selectedBellNotification && (() => {
        const n = selectedBellNotification;
        const effectiveType = inferNotificationType(n);
        const isReport = isReportNotification(n) || effectiveType === 'report';
        const isAnnouncement = !isReport && effectiveType === 'announcement';
        const isInstallation = !isReport && !isAnnouncement && effectiveType === 'installation';
        const isMeterStatus = !isReport && !isAnnouncement && !isInstallation && effectiveType === 'meter_status';
        const meterStatusNorm = isMeterStatus ? normalizeMeterStatus(n.meterStatus) : 'active';
        const meterStatusLabel = formatMeterStatusLabel(meterStatusNorm);
        const isBilling = !isReport && !isAnnouncement && !isInstallation && !isMeterStatus && (effectiveType === 'billing' || effectiveType === 'balance');
        const isReceiptUpload = !isReport && !isAnnouncement && !isInstallation && !isMeterStatus && effectiveType === 'receipt_upload';
        const isPayment = !isReport && !isAnnouncement && !isInstallation && !isMeterStatus && (effectiveType === 'payment' || isReceiptUpload);
        const isAccountIssue = !isReport && !isAnnouncement && !isInstallation && !isMeterStatus && effectiveType === 'account_issue';
        const isDisconnection = !isReport && !isAnnouncement && !isInstallation && !isMeterStatus && effectiveType === 'disconnection';
        const isPartialAlert =
          !isReport &&
          (isPayment || isBilling) &&
          ((n.title || '').toLowerCase().includes('partial') ||
            (n.message || '').toLowerCase().includes('remaining'));

        const categoryLabel = isReport
          ? 'Reports & Inquiries Update'
          : isAnnouncement
          ? 'District Advisory'
          : isInstallation
          ? `Water Meter Installation${n.installationStatus ? ` · ${n.installationStatus}` : ''}`
          : isMeterStatus
          ? `Water Meter Status Notice · ${meterStatusLabel}`
          : isDisconnection
          ? 'Disconnection Notice'
          : isAccountIssue
          ? 'Account & Meter ID Notice'
          : isPartialAlert
          ? 'Remaining Balance Notice'
          : isBilling
          ? 'Official Billing Statement'
          : isReceiptUpload
          ? 'Cashier Receipt Verification'
          : isPayment
          ? 'Payment Confirmation'
          : 'System Notice';

        const modalTone: 'neutral' | 'info' | 'success' | 'warning' | 'danger' =
          isDisconnection || (isMeterStatus && meterStatusNorm === 'damaged')
            ? 'danger'
            : isPartialAlert || (isMeterStatus && meterStatusNorm === 'maintenance')
            ? 'warning'
            : isPayment || (isMeterStatus && meterStatusNorm === 'active')
            ? 'success'
            : isReport || isAnnouncement || isInstallation || isBilling || isAccountIssue
            ? 'info'
            : 'neutral';

        const linkedReading = resolveNotificationLinkedReading(n);
        const reportTarget = isReport ? resolveNotificationReportTarget(n) : null;
        const matchedReport =
          findLinkedReportForNotification(n, reports) ||
          (reportTarget
            ? reports.find(
                r =>
                  r.id === reportTarget ||
                  r.ticketNumber.toUpperCase() === String(reportTarget).toUpperCase()
              )
            : undefined);

        const attribution = getNotificationAdminAttribution(n);
        const isPreviewAdvisory = Boolean(n.id && n.id.startsWith('ADVISORY-PREVIEW-'));
        const canReplyInModal = attribution.canReplyDirectly && !isPreviewAdvisory;
        const effectiveRefNotice =
          n.referencedNotice ||
          matchedReport?.referencedNotice ||
          (!isReport && canReplyInModal ? buildReferencedNoticeFromNotification(n, consumerRecord) : undefined);

        const parsedDate = n.timestamp ? new Date(n.timestamp) : null;
        const formattedTimestamp =
          parsedDate && !Number.isNaN(parsedDate.getTime())
            ? parsedDate.toLocaleString([], {
                year: 'numeric',
                month: 'short',
                day: 'numeric',
                hour: 'numeric',
                minute: '2-digit',
              })
            : n.timestamp || 'N/A';

        const rawAcc = (n.accountNumber || '').trim();
        const scopeLabel =
          !rawAcc || rawAcc.toUpperCase() === 'ALL' || isAnnouncement
            ? 'All Registered Consumers (District-Wide)'
            : rawAcc.toUpperCase().startsWith('PENDING')
            ? consumerRecord.accountNumber && !consumerRecord.accountNumber.toUpperCase().startsWith('PENDING')
              ? `Account #${consumerRecord.accountNumber}`
              : n.applicationNumber
              ? `Application #${n.applicationNumber}`
              : 'Pending Account Issuance'
            : `Account #${rawAcc}`;

        const effectiveBillingPeriod = n.billingPeriod || linkedReading?.billingPeriod;
        const effectiveOrNumber =
          n.orNumber ||
          (isPayment ? linkedReading?.orNumber || linkedReading?.paymentReference : undefined);
        const effectiveAmountPaid =
          typeof n.amountPaid === 'number'
            ? n.amountPaid
            : isPayment && typeof linkedReading?.paidAmount === 'number' && linkedReading.paidAmount > 0
            ? linkedReading.paidAmount
            : undefined;
        const effectiveBalance =
          typeof n.remainingBalance === 'number'
            ? n.remainingBalance
            : isBilling && linkedReading
            ? Math.max(
                0,
                calculateCostOf(linkedReading, consumerRecord.consumerType) - (linkedReading.paidAmount || 0)
              )
            : undefined;
        const attachedReceiptImg =
          n.receiptUrl || (isPayment && linkedReading?.paymentReceiptUrl ? linkedReading.paymentReceiptUrl : undefined);

        const humanReplies = matchedReport
          ? mockDb
              .dedupeReplies(matchedReport.replies)
              .filter(
                rep =>
                  !(rep.id || '').startsWith('ACK-') && rep.senderId !== 'system-admin-ack'
              )
          : [];

        const firstReplyMatchesDesc =
          matchedReport &&
          humanReplies.length > 0 &&
          humanReplies[0].senderRole === 'consumer' &&
          humanReplies[0].message.trim().toLowerCase() ===
            (matchedReport.description || '').trim().toLowerCase();

        const followUpReplies = firstReplyMatchesDesc
          ? humanReplies.slice(1)
          : humanReplies;

        const hasAdminHumanReply = humanReplies.some(
          rep => rep.senderRole === 'admin' || rep.senderRole === 'staff'
        );

        const noticeParagraphs = normalizeCompactParagraphs(n.message, {
          stripAdminEnvelope: true,
          hideDuplicateRemarks: isMeterStatus || isInstallation,
        });

        const hasBillingOrAccountSummary = Boolean(
          !isMeterStatus &&
            !isInstallation &&
            !isReport &&
            (effectiveBillingPeriod ||
              linkedReading ||
              effectiveOrNumber ||
              typeof effectiveAmountPaid === 'number' ||
              typeof effectiveBalance === 'number' ||
              (isAccountIssue && !isAccountPending))
        );

        const notifIcon = isReport ? (
          <MessageSquare className="h-4 w-4" />
        ) : isAnnouncement ? (
          <Bell className="h-4 w-4" />
        ) : isInstallation ? (
          <Wrench className="h-4 w-4" />
        ) : isMeterStatus ? (
          <Gauge className="h-4 w-4" />
        ) : isDisconnection ? (
          <AlertOctagon className="h-4 w-4" />
        ) : isAccountIssue ? (
          <UserCheck className="h-4 w-4" />
        ) : isPartialAlert ? (
          <AlertTriangle className="h-4 w-4" />
        ) : isBilling ? (
          <ReceiptText className="h-4 w-4" />
        ) : isPayment ? (
          <CheckCircle2 className="h-4 w-4" />
        ) : (
          <Info className="h-4 w-4" />
        );

        const headerStatus: { label: string; tone: ModalTone } | undefined = matchedReport
          ? matchedReport.status === 'pending'
            ? { label: 'Pending Review', tone: 'warning' }
            : matchedReport.status === 'in_progress'
            ? { label: 'In Progress', tone: 'info' }
            : matchedReport.status === 'resolved'
            ? { label: 'Resolved', tone: 'success' }
            : { label: 'Closed', tone: 'neutral' }
          : isMeterStatus
          ? { label: meterStatusLabel, tone: modalTone }
          : isInstallation && n.installationStatus
          ? { label: n.installationStatus, tone: 'info' }
          : undefined;

        const ticketOrCode = matchedReport?.ticketNumber || n.ticketNumber || undefined;

        return (
          <Modal
            isOpen={true}
            onClose={() => setSelectedBellNotification(null)}
            size="lg"
            maxHeightClass="max-h-[90vh]"
            zIndexClass="z-[130]"
            ariaLabel={n.title || n.subject || 'Notification details'}
          >
            {/* 1. Compact Header: Title + Close, Single-Line Meta (ID, Status, Category, Timestamp), Sender Context */}
            <NotificationModalHeader
              icon={notifIcon}
              tone={modalTone}
              title={n.title || n.subject}
              idCode={ticketOrCode}
              status={headerStatus}
              category={
                <span className="font-medium text-slate-300">{categoryLabel}</span>
              }
              timestamp={formattedTimestamp}
              context={
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                  <div>
                    <span className="text-slate-200 font-medium">
                      {attribution.isFromAdmin ? attribution.senderBadgeLabel : scopeLabel}
                    </span>
                    {matchedReport?.assignedStaff && (
                      <>
                        <span aria-hidden="true" className="text-slate-600 mx-1.5">·</span>
                        <span className="whitespace-nowrap">
                          Assigned: <span className="text-slate-200">{matchedReport.assignedStaff}</span>
                        </span>
                      </>
                    )}
                  </div>
                </div>
              }
              onClose={() => setSelectedBellNotification(null)}
            />

            {/* 2. Reference Information: Collapsible Original Notice Strip */}
            {isReport && effectiveRefNotice && (() => {
              const refMeterNorm = effectiveRefNotice.meterStatus
                ? normalizeMeterStatus(effectiveRefNotice.meterStatus)
                : null;
              const refMeterLabel = refMeterNorm ? formatMeterStatusLabel(refMeterNorm) : null;
              return (
                <details className="group bg-slate-950/45 border-b border-slate-800 px-4 sm:px-5 py-1.5 text-xs shrink-0">
                  <summary className="flex items-center justify-between gap-2 cursor-pointer list-none select-none">
                    <div className="flex items-center gap-1.5 min-w-0 truncate">
                      <span className="text-[11px] font-medium text-slate-400 shrink-0">
                        Referenced Notice:
                      </span>
                      <span className="text-xs font-medium text-sky-300 truncate">
                        {effectiveRefNotice.subject}
                      </span>
                    </div>
                    <span className="inline-flex items-center gap-1 text-[11px] text-slate-400 group-hover:text-slate-200 shrink-0">
                      <span className="hidden sm:inline">Details</span>
                      <ChevronRight className="h-3.5 w-3.5 transition-transform group-open:rotate-90" />
                    </span>
                  </summary>
                  <div className="mt-1.5 pt-1.5 border-t border-slate-800/80 space-y-1 text-[11px] text-slate-400">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      {effectiveRefNotice.meterNumber && (
                        <>
                          <span>
                            Meter{' '}
                            <strong className="font-mono tabular-nums text-slate-200">
                              #{effectiveRefNotice.meterNumber}
                            </strong>
                          </span>
                          <span aria-hidden="true" className="text-slate-600">·</span>
                        </>
                      )}
                      {effectiveRefNotice.accountNumber && (
                        <>
                          <span>
                            Account{' '}
                            <strong className="font-mono tabular-nums text-sky-300">
                              #{effectiveRefNotice.accountNumber}
                            </strong>
                          </span>
                          <span aria-hidden="true" className="text-slate-600">·</span>
                        </>
                      )}
                      <span className="font-mono tabular-nums">
                        {formatMeterStatusUpdateDate(
                          effectiveRefNotice.statusUpdateDate || effectiveRefNotice.sentAt
                        )}
                      </span>
                      {refMeterLabel && (
                        <>
                          <span aria-hidden="true" className="text-slate-600">·</span>
                          <span
                            className={`font-semibold ${
                              refMeterNorm === 'damaged'
                                ? 'text-rose-400'
                                : refMeterNorm === 'maintenance'
                                ? 'text-amber-300'
                                : refMeterNorm === 'active'
                                ? 'text-emerald-400'
                                : 'text-slate-300'
                            }`}
                          >
                            {effectiveRefNotice.previousMeterStatus
                              ? `${effectiveRefNotice.previousMeterStatus} → ${refMeterLabel}`
                              : `Meter Status: ${refMeterLabel}`}
                          </span>
                        </>
                      )}
                    </div>
                    {effectiveRefNotice.remarks && (
                      <p className="text-xs text-slate-300 leading-relaxed">
                        <span className="text-slate-400 font-semibold">Remarks: </span>
                        {effectiveRefNotice.remarks}
                      </p>
                    )}
                  </div>
                </details>
              );
            })()}

            {/* 3. Body & Conversation Stream */}
            <ModalBody className="bg-slate-900 px-4 sm:px-5 py-3 space-y-2.5">
              {/* Summary Strip — Water Meter Installation */}
              {isInstallation && (
                <div className="rounded-xl bg-slate-950/75 border border-slate-800 px-3.5 py-2.5 text-xs space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-slate-300">
                      {n.applicationNumber && (
                        <span>
                          Application:{' '}
                          <strong className="font-mono tabular-nums text-cyan-300">
                            {n.applicationNumber}
                          </strong>
                        </span>
                      )}
                      {(n.confirmedDate || n.preferredDate) && (
                        <>
                          <span aria-hidden="true" className="text-slate-600">·</span>
                          <span>
                            {n.confirmedDate ? 'Confirmed Date:' : 'Preferred Date:'}{' '}
                            <strong className="font-mono tabular-nums text-white">
                              {formatInstallationDateDisplay(n.confirmedDate || n.preferredDate)}
                            </strong>
                          </span>
                        </>
                      )}
                    </div>
                    {n.installationStatus && (
                      <span className="font-semibold whitespace-nowrap shrink-0 text-cyan-400">
                        {n.installationStatus}
                      </span>
                    )}
                  </div>
                  {n.remarks && n.remarks.trim() && (
                    <p className="text-[13px] text-slate-200 pt-1.5 border-t border-slate-800/80 leading-relaxed">
                      <span className="text-slate-400 font-semibold">Admin Remarks: </span>
                      {n.remarks.trim()}
                    </p>
                  )}
                </div>
              )}

              {/* Summary Strip — Meter Status */}
              {isMeterStatus && (
                <div className="rounded-xl bg-slate-950/75 border border-slate-800 px-3.5 py-2.5 text-xs space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-slate-300">
                      <span>
                        Meter:{' '}
                        <strong className="font-mono tabular-nums text-white">
                          #{n.meterNumber || consumerRecord.meterNumber || 'N/A'}
                        </strong>
                      </span>
                      <span aria-hidden="true" className="text-slate-600">·</span>
                      <span>
                        Account:{' '}
                        <strong className="font-mono tabular-nums text-sky-300">
                          #{n.accountNumber || consumerRecord.accountNumber}
                        </strong>
                      </span>
                    </div>
                    <span
                      className={`font-semibold whitespace-nowrap shrink-0 ${
                        meterStatusNorm === 'damaged'
                          ? 'text-rose-400'
                          : meterStatusNorm === 'maintenance'
                          ? 'text-amber-300'
                          : meterStatusNorm === 'active'
                          ? 'text-emerald-400'
                          : 'text-slate-300'
                      }`}
                    >
                      {n.previousMeterStatus
                        ? `${n.previousMeterStatus} → ${meterStatusLabel}`
                        : `Status: ${meterStatusLabel}`}
                    </span>
                  </div>
                  {n.remarks && n.remarks.trim() && (
                    <p className="text-[13px] text-slate-200 pt-1.5 border-t border-slate-800/80 leading-relaxed">
                      <span className="text-slate-400 font-semibold">Admin Remarks: </span>
                      {n.remarks.trim()}
                    </p>
                  )}
                </div>
              )}

              {/* Summary Strip — Billing / Payment / Account Identifiers */}
              {hasBillingOrAccountSummary && (
                <div className="rounded-xl bg-slate-950/75 border border-slate-800 px-3.5 py-2.5 text-xs flex flex-wrap items-center gap-x-4 gap-y-1.5">
                  {effectiveBillingPeriod && (
                    <span>
                      <span className="text-slate-400">Cycle: </span>
                      <strong className="text-white">{effectiveBillingPeriod}</strong>
                    </span>
                  )}
                  {(isBilling || isPayment || isDisconnection) && linkedReading && (() => {
                    const lnkOdo = resolveReadingOdometer(linkedReading);
                    return (
                      <span>
                        <span className="text-slate-400">Readings: </span>
                        <strong className="font-mono tabular-nums text-sky-300">
                          {formatOdometerReading(lnkOdo.previousReading)} → {formatOdometerReading(lnkOdo.presentReading)} ({lnkOdo.consumption} m³)
                        </strong>
                      </span>
                    );
                  })()}
                  {effectiveOrNumber && (
                    <span>
                      <span className="text-slate-400">OR #: </span>
                      <strong className="font-mono tabular-nums text-amber-300">{effectiveOrNumber}</strong>
                    </span>
                  )}
                  {typeof effectiveAmountPaid === 'number' && (
                    <span>
                      <span className="text-slate-400">Paid: </span>
                      <strong className="font-mono tabular-nums text-emerald-400">
                        ₱{effectiveAmountPaid.toFixed(2)}
                      </strong>
                    </span>
                  )}
                  {typeof effectiveBalance === 'number' && (
                    <span>
                      <span className="text-slate-400">Balance: </span>
                      <strong
                        className={`font-mono tabular-nums ${
                          effectiveBalance > 0 ? 'text-rose-400' : 'text-emerald-400'
                        }`}
                      >
                        ₱{effectiveBalance.toFixed(2)}
                      </strong>
                    </span>
                  )}
                  {linkedReading?.dueDate && (isBilling || isDisconnection) && (
                    <span>
                      <span className="text-slate-400">Due: </span>
                      <strong className="text-amber-300">{linkedReading.dueDate}</strong>
                    </span>
                  )}
                  {isAccountIssue && !isAccountPending && (
                    <>
                      <span>
                        <span className="text-slate-400">Account: </span>
                        <strong className="font-mono tabular-nums text-amber-300">
                          #{consumerRecord.accountNumber}
                        </strong>
                      </span>
                      {consumerRecord.meterNumber && (
                        <span>
                          <span className="text-slate-400">Meter: </span>
                          <strong className="font-mono tabular-nums text-sky-400">
                            #{consumerRecord.meterNumber}
                          </strong>
                        </span>
                      )}
                    </>
                  )}
                </div>
              )}

              {/* Primary Message or Unified Conversation Stream */}
              {isReport && matchedReport ? (
                <div className="space-y-2.5">
                  {/* Consumer's Initial Inquiry / Reply */}
                  <div className="flex flex-col items-end gap-0.5">
                    <div className="flex items-center justify-end gap-1.5 text-[11px] leading-tight text-slate-400 px-1">
                      <span className="font-medium text-slate-300">You ({consumerRecord.name})</span>
                      <span aria-hidden="true" className="text-slate-600">·</span>
                      <span className="font-mono tabular-nums">
                        {new Date(matchedReport.createdAt).toLocaleString([], {
                          month: 'short',
                          day: 'numeric',
                          hour: 'numeric',
                          minute: '2-digit',
                        })}
                      </span>
                    </div>
                    <div className="w-fit max-w-[82%] sm:max-w-[70%] rounded-xl rounded-tr-sm bg-slate-800/90 border border-slate-700/75 px-3 py-2 text-[13.5px] text-slate-100 leading-[1.55] space-y-1.5 break-words">
                      {normalizeCompactParagraphs(matchedReport.description).map((p, idx) => (
                        <p key={idx}>{p}</p>
                      ))}
                    </div>
                  </div>

                  {/* Chronological Replies */}
                  {followUpReplies.map((rep, rIdx) => {
                    const fromAdmin = rep.senderRole === 'admin' || rep.senderRole === 'staff';
                    const repParagraphs = normalizeCompactParagraphs(rep.message, {
                      stripAdminEnvelope: true,
                    });
                    return (
                      <div
                        key={rep.id || rIdx}
                        className={`flex flex-col gap-0.5 ${fromAdmin ? 'items-start' : 'items-end'}`}
                      >
                        <div
                          className={`flex items-center gap-1.5 text-[11px] leading-tight text-slate-400 px-1 ${
                            fromAdmin ? 'justify-start' : 'justify-end'
                          }`}
                        >
                          <span className={fromAdmin ? 'font-medium text-sky-300' : 'font-medium text-slate-300'}>
                            {fromAdmin ? `Admin · ${rep.senderName}` : `You (${consumerRecord.name})`}
                          </span>
                          <span aria-hidden="true" className="text-slate-600">·</span>
                          <span className="font-mono tabular-nums">
                            {new Date(rep.timestamp).toLocaleString([], {
                              month: 'short',
                              day: 'numeric',
                              hour: 'numeric',
                              minute: '2-digit',
                            })}
                          </span>
                        </div>
                        <div
                          className={`w-fit max-w-[82%] sm:max-w-[70%] rounded-xl px-3 py-2 text-[13.5px] leading-[1.55] space-y-1.5 border break-words ${
                            fromAdmin
                              ? 'rounded-tl-sm bg-blue-950/75 text-slate-50 border-blue-700/50'
                              : 'rounded-tr-sm bg-slate-800/90 text-slate-100 border-slate-700/75'
                          }`}
                        >
                          {repParagraphs.map((p, pIdx) => (
                            <p key={pIdx}>{p}</p>
                          ))}
                        </div>
                      </div>
                    );
                  })}

                  {!hasAdminHumanReply && (
                    <p className="text-[11px] text-slate-400 text-center pt-0.5">
                      Delivered to Tagoloan Water District Administration ({matchedReport.ticketNumber}) — awaiting reply.
                    </p>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  {/* Normalized Notice Body */}
                  <div className="space-y-2 text-[13.5px] text-slate-100 leading-[1.6] break-words">
                    {noticeParagraphs.length > 0 ? (
                      noticeParagraphs.map((para, pIdx) => <p key={pIdx}>{para}</p>)
                    ) : (
                      <p>{n.message}</p>
                    )}
                  </div>

                  {/* Attached Receipt Image Preview if Available */}
                  {attachedReceiptImg && (
                    <div className="rounded-xl overflow-hidden border border-slate-800 bg-slate-950 p-2 flex items-center justify-center max-h-48">
                      <img
                        src={attachedReceiptImg}
                        alt="Attached Payment Receipt"
                        referrerPolicy="no-referrer"
                        className="max-h-44 w-auto object-contain rounded-lg"
                      />
                    </div>
                  )}

                  {/* Inline Thread if Consumer Already Replied to This Official Notice */}
                  {matchedReport && (
                    <div className="pt-2.5 border-t border-slate-800 space-y-2.5">
                      <div className="flex items-center justify-between text-[11px] text-slate-400">
                        <span className="font-semibold text-slate-200">
                          Conversation on This Notice
                        </span>
                        <span className="font-mono tabular-nums text-sky-300 font-medium">
                          {matchedReport.ticketNumber}
                        </span>
                      </div>

                      {/* Initial Consumer Reply */}
                      <div className="flex flex-col items-end gap-0.5">
                        <div className="flex items-center justify-end gap-1.5 text-[11px] leading-tight text-slate-400 px-1">
                          <span className="font-medium text-slate-300">You</span>
                          <span aria-hidden="true" className="text-slate-600">·</span>
                          <span className="font-mono tabular-nums">
                            {new Date(matchedReport.createdAt).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                        </div>
                        <div className="w-fit max-w-[82%] sm:max-w-[70%] rounded-xl rounded-tr-sm bg-slate-800/90 border border-slate-700/75 px-3 py-2 text-[13.5px] text-slate-100 leading-[1.55] space-y-1.5 break-words">
                          {normalizeCompactParagraphs(matchedReport.description).map((p, idx) => (
                            <p key={idx}>{p}</p>
                          ))}
                        </div>
                      </div>

                      {/* Follow-up Messages */}
                      {followUpReplies.map((rep, rIdx) => {
                        const fromAdmin = rep.senderRole === 'admin' || rep.senderRole === 'staff';
                        return (
                          <div
                            key={rep.id || rIdx}
                            className={`flex flex-col gap-0.5 ${fromAdmin ? 'items-start' : 'items-end'}`}
                          >
                            <div
                              className={`flex items-center gap-1.5 text-[11px] leading-tight text-slate-400 px-1 ${
                                fromAdmin ? 'justify-start' : 'justify-end'
                              }`}
                            >
                              <span className={fromAdmin ? 'font-medium text-sky-300' : 'font-medium text-slate-300'}>
                                {fromAdmin ? `Admin · ${rep.senderName}` : 'You'}
                              </span>
                              <span aria-hidden="true" className="text-slate-600">·</span>
                              <span className="font-mono tabular-nums">
                                {new Date(rep.timestamp).toLocaleTimeString([], {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}
                              </span>
                            </div>
                            <div
                              className={`w-fit max-w-[82%] sm:max-w-[70%] rounded-xl px-3 py-2 text-[13.5px] leading-[1.55] space-y-1.5 border break-words ${
                                fromAdmin
                                  ? 'rounded-tl-sm bg-blue-950/75 text-slate-50 border-blue-700/50'
                                  : 'rounded-tr-sm bg-slate-800/90 text-slate-100 border-slate-700/75'
                              }`}
                            >
                              {normalizeCompactParagraphs(rep.message, {
                                stripAdminEnvelope: true,
                              }).map((p, pIdx) => (
                                <p key={pIdx}>{p}</p>
                              ))}
                            </div>
                          </div>
                        );
                      })}

                      {!hasAdminHumanReply && (
                        <p className="text-[11px] text-slate-400 text-right">
                          Delivered to Administration — awaiting official reply.
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}
            </ModalBody>

            {/* 4. Reply & Action Section: Compact Input + Aligned Action Row */}
            <div className="px-4 sm:px-5 py-2 bg-slate-900 border-t border-slate-800 shrink-0 space-y-1.5">
              {canReplyInModal && (
                <form onSubmit={handleSendBellNotificationReply}>
                  <div className="flex items-end gap-2">
                    <textarea
                      rows={1}
                      value={bellReplyText}
                      onChange={(e) => setBellReplyText(e.target.value)}
                      disabled={isSubmittingBellReply}
                      placeholder={
                        isMeterStatus
                          ? `Reply regarding this ${meterStatusLabel.toLowerCase()} meter notice...`
                          : matchedReport
                          ? 'Write a follow-up reply to Administration...'
                          : 'Write a reply or question to Administration...'
                      }
                      className="flex-1 min-h-[40px] max-h-24 px-3 py-2 bg-slate-950 border border-slate-700 focus:border-blue-500 rounded-lg text-[13.5px] text-white placeholder:text-slate-500 focus:outline-none resize-y leading-snug"
                    />
                    <ModalButton
                      type="submit"
                      variant="primary"
                      disabled={isSubmittingBellReply || !bellReplyText.trim()}
                      className="h-[40px] px-4"
                    >
                      <Send className="h-3.5 w-3.5" />
                      <span>{isSubmittingBellReply ? 'Sending...' : 'Send Reply'}</span>
                    </ModalButton>
                  </div>
                </form>
              )}

              <div className="flex items-center justify-between gap-2 text-[11px] leading-tight pt-0.5">
                <div className="flex flex-wrap items-center gap-3 min-w-0">
                  {(isReport || matchedReport) && (
                    <button
                      type="button"
                      onClick={() => handleNotificationClick(n, 'reports')}
                      className="text-indigo-300 hover:text-indigo-200 font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                    >
                      <span>Open in Inquiries</span>
                      <ExternalLink className="h-3 w-3" />
                    </button>
                  )}

                  {isAnnouncement && (
                    <button
                      type="button"
                      onClick={() => handleNotificationClick(n, 'announcements')}
                      className="text-indigo-300 hover:text-indigo-200 font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                    >
                      <span>All Advisories</span>
                      <ExternalLink className="h-3 w-3" />
                    </button>
                  )}

                  {isInstallation && (
                    <button
                      type="button"
                      onClick={() => handleNotificationClick(n, 'installation')}
                      className="text-cyan-300 hover:text-cyan-200 font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                    >
                      <span>Track Installation</span>
                      <ExternalLink className="h-3 w-3" />
                    </button>
                  )}

                  {isAccountIssue && (
                    <button
                      type="button"
                      onClick={() => handleNotificationClick(n, 'profile')}
                      className="text-purple-300 hover:text-purple-200 font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                    >
                      <span>Account Profile</span>
                      <ExternalLink className="h-3 w-3" />
                    </button>
                  )}

                  {isPayment &&
                    linkedReading &&
                    isOfficialBillIssued(linkedReading) &&
                    (linkedReading.paymentStatus === 'paid' ||
                      linkedReading.paymentStatus === 'partial' ||
                      (linkedReading.paidAmount || 0) > 0) && (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedBellNotification(null);
                          setReceiptDetailModal(linkedReading);
                        }}
                        className="text-emerald-300 hover:text-emerald-200 font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                      >
                        <span>Official Receipt</span>
                        <ExternalLink className="h-3 w-3" />
                      </button>
                    )}

                  {(isBilling || isDisconnection) &&
                    linkedReading &&
                    isOfficialBillIssued(linkedReading) && (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedBellNotification(null);
                          setBillDetailsReading(linkedReading);
                          setIsBillDetailsOpen(true);
                        }}
                        className="text-sky-300 hover:text-sky-200 font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                      >
                        <span>Itemized Statement</span>
                        <ExternalLink className="h-3 w-3" />
                      </button>
                    )}

                  {(isBilling || isPayment || isDisconnection) && (
                    <button
                      type="button"
                      onClick={() => handleNotificationClick(n, 'bills')}
                      className="text-slate-300 hover:text-white font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                    >
                      <span>My Bills</span>
                      <ExternalLink className="h-3 w-3" />
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setSelectedBellNotification(null)}
                  className="text-slate-300 hover:text-white font-semibold cursor-pointer whitespace-nowrap shrink-0 ml-auto"
                >
                  Close
                </button>
              </div>
            </div>
          </Modal>
        );
      })()}

      {/* Interactive Meter Reading & Consumption Record Details Modal */}
      <Modal
        isOpen={Boolean(selectedUsageReadingModal)}
        onClose={() => setSelectedUsageReadingModal(null)}
        size="md"
        zIndexClass="z-50"
        ariaLabel="Meter Reading and Consumption Details"
      >
        {selectedUsageReadingModal && (() => {
          const r = selectedUsageReadingModal;
          const modalOdo = resolveReadingOdometer(r);
          const billIssued = isOfficialBillIssued(r);
          const isCleared = isConsumerBillCleared(r);
          const estCost = calculateCostOf(r, consumerRecord?.consumerType);

          return (
            <>
              <NotificationModalHeader
                title="Meter Reading & Consumption Details"
                idCode={`#${r.id}`}
                status={{
                  label: r.status === 'flagged_abnormal' ? 'Flagged' : r.status === 'pending' ? 'Pending' : isCleared ? 'Cleared' : 'Verified',
                  tone: r.status === 'flagged_abnormal' ? 'danger' : r.status === 'pending' ? 'warning' : 'success',
                }}
                category={r.billingPeriod || 'Field Cycle'}
                timestamp={r.readingDate}
                tone="info"
                icon={<Activity className="h-4 w-4" />}
                onClose={() => setSelectedUsageReadingModal(null)}
              />

              <ModalBody>
                <NoticeDetailGrid
                  columns={3}
                  items={[
                    {
                      label: 'Account Number',
                      value: `#${consumerRecord?.accountNumber || r.accountNumber || 'PENDING'}`,
                      tone: 'info',
                      mono: true,
                    },
                    {
                      label: 'Meter Tag Number',
                      value: `#${r.meterNumber || consumerRecord?.meterNumber || 'N/A'}`,
                      mono: true,
                    },
                    {
                      label: 'Inspection Date',
                      value: r.readingDate,
                      mono: true,
                    },
                  ]}
                />

                <NoticeDetailGrid
                  columns={3}
                  items={[
                    {
                      label: 'Previous Dial',
                      value: formatOdometerReading(modalOdo.previousReading),
                      mono: true,
                    },
                    {
                      label: 'Present Dial',
                      value: formatOdometerReading(modalOdo.presentReading),
                      mono: true,
                    },
                    {
                      label: 'Consumption',
                      value: `${modalOdo.consumption} m³`,
                      tone: 'info',
                      mono: true,
                    },
                  ]}
                />

                <NoticeDetailGrid
                  columns={2}
                  items={[
                    {
                      label: 'Verification Status',
                      value:
                        r.status === 'flagged_abnormal'
                          ? 'Flagged Abnormal — Under Review'
                          : r.status === 'pending'
                          ? 'Submitted — Awaiting Admin Approval'
                          : isCleared
                          ? 'Verified & Cleared'
                          : 'Verified & Approved',
                      tone:
                        r.status === 'flagged_abnormal'
                          ? 'danger'
                          : r.status === 'pending'
                          ? 'warning'
                          : 'success',
                    },
                    {
                      label: billIssued ? 'Assessed Water Bill' : 'Estimated Tariff Charge',
                      value: `₱${estCost.toFixed(2)}`,
                      mono: true,
                    },
                    {
                      label: 'Field Meter Reader',
                      value: r.meterReaderName || 'Authorized TWD Field Inspector',
                    },
                    {
                      label: 'Inspection Remarks',
                      value: r.notes || 'Normal mechanical dial reading verified.',
                    },
                  ]}
                />
              </ModalBody>

              <ModalFooter align="between">
                {billIssued ? (
                  <ModalButton
                    variant="primary"
                    onClick={() => {
                      setSelectedUsageReadingModal(null);
                      if (isCleared) {
                        setReceiptDetailModal(r);
                      } else {
                        setBillDetailsReading(r);
                        setIsBillDetailsOpen(true);
                      }
                    }}
                  >
                    <ReceiptText className="h-3.5 w-3.5" />
                    <span>{isCleared ? 'Open Official Receipt' : 'Open Statement Breakdown'}</span>
                  </ModalButton>
                ) : (
                  <span className="text-xs text-slate-400">
                    Statement unlocks once Administration issues billing.
                  </span>
                )}
                <ModalButton variant="secondary" onClick={() => setSelectedUsageReadingModal(null)} className="ml-auto">
                  Close
                </ModalButton>
              </ModalFooter>
            </>
          );
        })()}
      </Modal>

      {/* Footer */}
      <footer className="bg-slate-900 text-slate-400 py-6 border-t border-slate-800 shrink-0">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 text-center text-xs space-y-1">
          <p className="font-semibold text-slate-300">Tagoloan Water District • Official Consumer Portal</p>
          <p className="text-slate-500 text-[11px]">
            Municipal Hall Compound, Poblacion, Tagoloan, Misamis Oriental • Hotline: (088) 555-0145
          </p>
        </div>
      </footer>

      {/* DISCONNECTION NOTICE DAYS EXTENSION REQUEST MODAL */}
      <Modal
        isOpen={isExtensionModalOpen}
        onClose={() => setIsExtensionModalOpen(false)}
        size="md"
        zIndexClass="z-50"
        ariaLabel="Request Days Extension"
      >
        <NotificationModalHeader
          title="Request Days Extension"
          idCode={consumerRecord?.accountNumber ? `#${consumerRecord.accountNumber}` : undefined}
          status={{ label: 'Deferral Request', tone: 'warning' }}
          tone="warning"
          icon={<Clock className="h-4 w-4" />}
          onClose={() => setIsExtensionModalOpen(false)}
        />

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!extensionReasonInput.trim()) {
              toast.error('Please specify a valid reason for requesting an extension.');
              return;
            }
            setIsSubmittingExtension(true);
            try {
              const res = requestAccountExtension(
                consumerRecord.accountNumber,
                extensionDaysSelected,
                extensionReasonInput.trim()
              );
              if (res.success && res.updatedConsumer) {
                setConsumerRecord(res.updatedConsumer);
                consumerRecordRef.current = res.updatedConsumer;
                toast.success(res.message);
                setIsExtensionModalOpen(false);
                setExtensionReasonInput('');
              } else {
                toast.error(res.message || 'Failed to submit extension request.');
              }
            } catch (err: any) {
              toast.error(err?.message || 'Error submitting extension.');
            } finally {
              setIsSubmittingExtension(false);
            }
          }}
          className="flex flex-col flex-1 min-h-0"
        >
          <ModalBody>
            <NoticeDetailGrid
              columns={3}
              items={[
                { label: 'Account Number', value: consumerRecord.accountNumber, mono: true },
                { label: 'Registered Name', value: consumerRecord.name },
                {
                  label: 'Outstanding Balance',
                  value: `₱${liveDisplayBalance.toLocaleString('en-PH', { minimumFractionDigits: 2 })}`,
                  tone: 'danger',
                  mono: true,
                },
              ]}
            />

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                Select Requested Extension Period
              </label>
              <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                {[3, 5, 7, 10, 15].map((days) => (
                  <button
                    key={days}
                    type="button"
                    onClick={() => setExtensionDaysSelected(days)}
                    className={`py-2 px-2 rounded-xl text-center border font-bold text-xs transition cursor-pointer flex flex-col items-center justify-center ${
                      extensionDaysSelected === days
                        ? 'bg-amber-500/20 border-amber-400 text-amber-300 ring-1 ring-amber-400/40'
                        : 'bg-slate-950/75 border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-700'
                    }`}
                  >
                    <span className="text-sm font-black font-mono tabular-nums">{days}</span>
                    <span className="text-[11px] font-medium">Days</span>
                  </button>
                ))}
              </div>
              <p className="text-xs text-slate-400 mt-1.5">
                Deferred until:{' '}
                <strong className="text-amber-300 font-mono tabular-nums">
                  {new Date(Date.now() + extensionDaysSelected * 86400000).toLocaleDateString('en-US', {
                    month: 'short',
                    day: 'numeric',
                    year: 'numeric',
                  })}
                </strong>
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                Reason for Extension Request <span className="text-rose-400">*</span>
              </label>
              <textarea
                rows={3}
                value={extensionReasonInput}
                onChange={(e) => setExtensionReasonInput(e.target.value)}
                placeholder="e.g. Awaiting monthly salary on the 15th, family medical emergency, or delayed harvest collection..."
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-[13.5px] text-white placeholder-slate-500 focus:outline-none focus:border-amber-500 leading-relaxed resize-none"
                required
              />
            </div>

            <ActionGuidanceBox
              tone="warning"
              title="Tagoloan Water District Extension Policy"
              description="Submission of this request places your disconnection order on temporary review. If granted, failure to remit payment on or before the granted extension date will result in immediate physical disconnection at the curb stop."
            />
          </ModalBody>

          <ModalFooter>
            <ModalButton variant="secondary" onClick={() => setIsExtensionModalOpen(false)}>
              Cancel
            </ModalButton>
            <ModalButton type="submit" variant="warning" disabled={isSubmittingExtension}>
              <Clock className="h-3.5 w-3.5" />
              <span>{isSubmittingExtension ? 'Submitting...' : 'Submit Extension Request'}</span>
            </ModalButton>
          </ModalFooter>
        </form>
      </Modal>

      {/* Baymax 1.0 AI Consumer Companion Widget */}
      <BaymaxChatWidget
        mode="consumer"
        consumer={consumerRecord}
        bills={readings}
        isOpen={isBaymaxChatOpen}
        onOpenChange={setIsBaymaxChatOpen}
      />

      </div>
    </div>
    </PortalMotionProvider>
  );
}
