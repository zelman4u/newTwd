import React, { useState, useMemo, useEffect } from 'react';
import { 
  FileText, 
  Download, 
  Printer, 
  Filter, 
  Calendar, 
  MapPin, 
  Users, 
  Gauge, 
  CheckCircle2, 
  AlertTriangle, 
  TrendingUp, 
  TrendingDown,
  Building2, 
  UserCheck, 
  RefreshCw,
  Droplet,
  Search,
  Eye,
  FileSpreadsheet,
  X,
  Layers,
  ChevronRight,
  ShieldAlert,
  Clock,
  Briefcase,
  Moon,
  Sun,
  FileDown,
  CheckSquare
} from 'lucide-react';
import jsPDF from 'jspdf';
import { Modal } from '../ui/Modal';
import autoTable from 'jspdf-autotable';
import { Consumer, MeterReading, WaterMeter, Barangay, MeterReader, User } from '../../types';
import {
  calculateWaterTariff,
  calculateFranchiseTax,
  getActiveTariffConfig,
  getCanonicalBillSettlement,
  getReadingTotalAssessment
} from '../../utils/tariffCalculator';
import { SmartSearchBar } from '../common/SmartSearchBar';
import { smartMatch } from '../../utils/smartSearch';
import { computeOdometerConsumption, formatOdometerReading } from '../../utils/odometer';
import {
  OFFICIAL_GENERAL_MANAGER_NAME,
  OFFICIAL_GENERAL_MANAGER_TITLE,
  loadImageAsPngDataUrl,
  printOfficialReportElement,
} from '../../utils/receiptPdfGenerator';
import { useToast } from '../../context/ToastContext';

interface OfficialReportsGeneratorProps {
  consumers: Consumer[];
  readings: MeterReading[];
  meters: WaterMeter[];
  barangays: Barangay[];
  meterReaders?: MeterReader[];
  currentUser?: User | null;
}

export type ReportCategory = 
  | 'daily_accomplishment'
  | 'unread_meter'
  | 'consumption_trend'
  | 'billing_prep'
  | 'consolidated_master'
  | 'consumption' 
  | 'billing' 
  | 'collection' 
  | 'pending_ar' 
  | 'summary_matrix' 
  | 'barangay_performance' 
  | 'reading_status' 
  | 'meter_reader_perf' 
  | 'abnormal_consumption' 
  | 'arrears_ledger';

const ALL_PRINTABLE_REPORTS: ReportCategory[] = [
  'daily_accomplishment',
  'unread_meter',
  'consumption_trend',
  'billing_prep',
  'consolidated_master',
  'consumption',
  'collection',
  'pending_ar',
  'summary_matrix',
  'barangay_performance',
  'arrears_ledger'
];

const OFFICIAL_LOGO_URL = 'https://lh3.googleusercontent.com/d/1R8aOCfamLWF4BN_r3Nk02-6juOR6Zqjg';
const FALLBACK_LOGO_URL = 'https://drive.google.com/thumbnail?id=1R8aOCfamLWF4BN_r3Nk02-6juOR6Zqjg&sz=w500';
const PH_SEAL_URL = 'https://upload.wikimedia.org/wikipedia/commons/thumb/8/84/Coat_of_arms_of_the_Philippines.svg/500px-Coat_of_arms_of_the_Philippines.svg.png';
const PH_SEAL_FALLBACK = 'https://upload.wikimedia.org/wikipedia/commons/8/84/Coat_of_arms_of_the_Philippines.svg';

// Robust helper to load image as PNG Data URL for PDF embedding (with timeout & canvas rasterization)
const getBase64Image = (url: string, fallbackUrl?: string): Promise<string | null> =>
  loadImageAsPngDataUrl(url, fallbackUrl, 3500);

export const OfficialReportsGenerator: React.FC<OfficialReportsGeneratorProps> = ({
  consumers,
  readings,
  meters,
  barangays,
  meterReaders = [],
  currentUser
}) => {
  const toast = useToast();
  const currentCalendarYear = new Date().getFullYear();
  // Filter States
  const [selectedYear, setSelectedYear] = useState<string>(String(currentCalendarYear));
  const [selectedMonth, setSelectedMonth] = useState<string>('All Months');
  const [selectedBarangay, setSelectedBarangay] = useState<string>('All');
  const [selectedConsumerType, setSelectedConsumerType] = useState<string>('All');
  const [selectedReader, setSelectedReader] = useState<string>('All');
  const [reportCategory, setReportCategory] = useState<ReportCategory>('consolidated_master');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [showPrintModal, setShowPrintModal] = useState<boolean>(false);
  const [printScope, setPrintScope] = useState<'single' | 'all'>('single');
  const [previewTheme, setPreviewTheme] = useState<'dark' | 'paper'>('paper');
  const [isGeneratingPdf, setIsGeneratingPdf] = useState<boolean>(false);
  const [isGeneratingAllPdf, setIsGeneratingAllPdf] = useState<boolean>(false);

  // Lock body scrolling when modal is open and handle Esc key
  useEffect(() => {
    if (!showPrintModal) return;
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowPrintModal(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = originalOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [showPrintModal]);

  // Month list
  const months = [
    'All Months',
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
  ];

  const years = useMemo(() => {
    const yearSet = new Set<number>([
      currentCalendarYear + 1,
      currentCalendarYear,
      currentCalendarYear - 1,
      currentCalendarYear - 2,
      currentCalendarYear - 3,
    ]);
    readings.forEach(r => {
      const m = /(20\d{2})/.exec(r.billingPeriod || r.readingDate || r.meterReaderDate || '');
      if (m) yearSet.add(Number(m[1]));
    });
    return Array.from(yearSet).sort((a, b) => b - a).map(String);
  }, [currentCalendarYear, readings]);

  // Extract unique barangay names
  const barangayNames = useMemo(() => {
    const fromList = barangays.map(b => b.name);
    const fromConsumers = consumers.map(c => c.barangay || c.address?.split(',')[1]?.trim() || '').filter(Boolean);
    const combined = Array.from(new Set([...fromList, ...fromConsumers, 'Poblacion', 'Natumolan', 'Baluarte', 'Sta. Ana', 'Sta. Cruz', 'Mohon', 'Gracia', 'Casinglot', 'Sugbongcogon']));
    return combined.sort();
  }, [barangays, consumers]);

  // Extract unique real meter reader names strictly from registry & actual readings
  const readerNames = useMemo(() => {
    const fromReaders = meterReaders
      .filter(r => r.employmentStatus !== 'inactive' && r.name)
      .map(r => r.name.trim());
    const fromReadings = readings
      .filter(r => r.status !== 'cancelled' && r.meterReaderName)
      .map(r => String(r.meterReaderName).trim())
      .filter(Boolean);
    return Array.from(new Set([...fromReaders, ...fromReadings])).sort();
  }, [meterReaders, readings]);

  // Helper to normalize barangay from reading or consumer
  const getRecordBarangay = (item: { address?: string; route?: string; barangay?: string; accountNumber?: string }) => {
    if (item.barangay) return item.barangay;
    if (item.route) {
      for (const b of barangayNames) {
        if (item.route.toLowerCase().includes(b.toLowerCase())) return b;
      }
    }
    if (item.address) {
      for (const b of barangayNames) {
        if (item.address.toLowerCase().includes(b.toLowerCase())) return b;
      }
    }
    return 'Poblacion';
  };

  // Helper to check a specific calendar year + 1-based month index against billingPeriod or readingDate
  const matchesCalendarYearMonth = (yearNum: number, monthIdx1Based: number, periodStr?: string, readDate?: string): boolean => {
    const yearStr = String(yearNum);
    const monthName = months[monthIdx1Based] || '';
    const shortMonth = monthName.slice(0, 3).toLowerCase();
    const paddedMonth = monthIdx1Based < 10 ? `0${monthIdx1Based}` : `${monthIdx1Based}`;

    if (periodStr) {
      const lowerP = periodStr.toLowerCase();
      if (lowerP.includes(yearStr) && (lowerP.includes(monthName.toLowerCase()) || new RegExp(`\\b${shortMonth}\\b`).test(lowerP))) {
        return true;
      }
      if (periodStr.includes(`${yearStr}-${paddedMonth}`)) {
        return true;
      }
    }
    if (readDate) {
      const cleanDate = String(readDate).trim();
      if (cleanDate.startsWith(`${yearStr}-${paddedMonth}`)) return true;
      const parsed = new Date(cleanDate);
      if (!Number.isNaN(parsed.getTime()) && parsed.getFullYear() === yearNum && parsed.getMonth() + 1 === monthIdx1Based) {
        return true;
      }
    }
    return false;
  };

  // Helper to check billing period match strictly against selectedYear & selectedMonth
  const matchesPeriod = (periodStr?: string, readDate?: string) => {
    if (selectedMonth === 'All Months') {
      if (!selectedYear) return true;
      if (periodStr && periodStr.includes(selectedYear)) return true;
      if (readDate) {
        if (String(readDate).includes(selectedYear)) return true;
        const parsed = new Date(readDate);
        if (!Number.isNaN(parsed.getTime()) && String(parsed.getFullYear()) === selectedYear) return true;
      }
      return false;
    }
    const monthIdx = months.indexOf(selectedMonth);
    if (monthIdx < 1) return false;
    return matchesCalendarYearMonth(Number(selectedYear), monthIdx, periodStr, readDate);
  };

  // Dynamic Meter Reader Zone Assignments derived from real MeterReader registry and actual field readings
  const readerAssignmentMap: Record<string, string[]> = useMemo(() => {
    const map: Record<string, Set<string>> = {};
    const addArea = (readerName: string, rawArea?: string) => {
      const cleanName = (readerName || '').trim();
      const cleanArea = (rawArea || '').trim();
      if (!cleanName || !cleanArea) return;
      if (!map[cleanName]) map[cleanName] = new Set();
      const matchedBrgy = barangayNames.find(b => cleanArea.toLowerCase().includes(b.toLowerCase()));
      map[cleanName].add(matchedBrgy || cleanArea);
    };

    meterReaders.forEach(mr => {
      if (!mr.name || mr.employmentStatus === 'inactive') return;
      (mr.assignedRoutes || []).forEach(route => addArea(mr.name, route));
      if (mr.targetRoute) addArea(mr.name, mr.targetRoute);
      if (mr.zone) addArea(mr.name, mr.zone);
    });

    readings.forEach(r => {
      if (r.status === 'cancelled' || !r.meterReaderName) return;
      addArea(r.meterReaderName, getRecordBarangay(r));
    });

    const result: Record<string, string[]> = {};
    Object.entries(map).forEach(([k, v]) => {
      result[k] = Array.from(v);
    });
    return result;
  }, [meterReaders, readings, barangayNames]);

  // Helper to get reader for a given barangay
  const getAssignedReaderForBarangay = (brgy: string): string => {
    for (const [rName, areas] of Object.entries(readerAssignmentMap)) {
      if (areas.some(a => a.toLowerCase() === brgy.toLowerCase())) {
        return rName;
      }
    }
    return 'Unassigned';
  };

  // Process and Aggregate Data by Barangay & Classification Hierarchy
  const aggregatedData = useMemo(() => {
    // 1. Filter raw readings according to period, reader, and active (non-cancelled) status
    const periodReadings = readings.filter(r => {
      if (r.status === 'cancelled') return false;
      const matchesP = matchesPeriod(r.billingPeriod, r.readingDate || r.meterReaderDate);
      const matchesR = selectedReader === 'All' || (r.meterReaderName && r.meterReaderName.toLowerCase() === selectedReader.toLowerCase());
      const brgy = getRecordBarangay(r);
      const matchesB = selectedBarangay === 'All' || brgy.toLowerCase() === selectedBarangay.toLowerCase();
      
      const cType = r.classification || (consumers.find(c => c.accountNumber === r.accountNumber)?.consumerType) || 'Residential';
      const matchesT = selectedConsumerType === 'All' || cType.toLowerCase() === selectedConsumerType.toLowerCase();

      return matchesP && matchesR && matchesB && matchesT;
    });

    // 2. Build per-barangay statistical summary
    const brgyMap: Record<string, {
      barangay: string;
      assignedReader: string;
      readingSchedule: string;
      residentialM3: number;
      commercialM3: number;
      governmentM3: number;
      totalM3: number;
      residentialConsumers: number;
      commercialConsumers: number;
      governmentConsumers: number;
      totalConsumers: number;
      totalBilled: number;
      totalCollected: number;
      totalPending: number;
      arrears: number;
      readCount: number;
      unreadCount: number;
      abnormalCount: number;
      delinquentCount: number;
      accounts: Array<{
        accountNumber: string;
        consumerName: string;
        meterNumber: string;
        type: string;
        consumption: number;
        billedAmount: number;
        paidAmount: number;
        pendingAmount: number;
        paymentStatus: string;
        readingStatus: string;
        readingDate: string;
        reader: string;
        isAbnormal: boolean;
      }>;
    }> = {};

    // Initialize all active barangays
    barangayNames.forEach(bName => {
      if (selectedBarangay === 'All' || selectedBarangay.toLowerCase() === bName.toLowerCase()) {
        brgyMap[bName] = {
          barangay: bName,
          assignedReader: getAssignedReaderForBarangay(bName),
          readingSchedule: `1st – 5th of ${selectedMonth}`,
          residentialM3: 0,
          commercialM3: 0,
          governmentM3: 0,
          totalM3: 0,
          residentialConsumers: 0,
          commercialConsumers: 0,
          governmentConsumers: 0,
          totalConsumers: 0,
          totalBilled: 0,
          totalCollected: 0,
          totalPending: 0,
          arrears: 0,
          readCount: 0,
          unreadCount: 0,
          abnormalCount: 0,
          delinquentCount: 0,
          accounts: []
        };
      }
    });

    // Map active/issued consumers to barangays (exclude archived & unissued pending applications)
    consumers.forEach(c => {
      const cStatus = String(c.status || '').toLowerCase();
      const acc = (c.accountNumber || '').trim().toUpperCase();
      if (
        !acc ||
        acc.startsWith('PENDING') ||
        cStatus === 'archived' ||
        cStatus === 'pending_approval' ||
        cStatus === 'pending_installation' ||
        cStatus === 'installation_not_scheduled' ||
        cStatus === 'pending'
      ) {
        return;
      }
      const bName = getRecordBarangay(c);
      if (brgyMap[bName]) {
        const type = c.consumerType || 'Residential';
        if (selectedConsumerType !== 'All' && type.toLowerCase() !== selectedConsumerType.toLowerCase()) return;
        if (type === 'Commercial') brgyMap[bName].commercialConsumers += 1;
        else if (type.toLowerCase().includes('gov') || type.toLowerCase().includes('inst')) brgyMap[bName].governmentConsumers += 1;
        else brgyMap[bName].residentialConsumers += 1;
        brgyMap[bName].totalConsumers += 1;

        if (c.outstandingBalance && c.outstandingBalance > 0) {
          brgyMap[bName].arrears += c.outstandingBalance;
          brgyMap[bName].delinquentCount += 1;
        }
      }
    });

    // Aggregate readings
    periodReadings.forEach(r => {
      const bName = getRecordBarangay(r);
      if (!brgyMap[bName]) {
        brgyMap[bName] = {
          barangay: bName,
          assignedReader: r.meterReaderName || getAssignedReaderForBarangay(bName),
          readingSchedule: `1st – 5th of ${selectedMonth}`,
          residentialM3: 0,
          commercialM3: 0,
          governmentM3: 0,
          totalM3: 0,
          residentialConsumers: 0,
          commercialConsumers: 0,
          governmentConsumers: 0,
          totalConsumers: 0,
          totalBilled: 0,
          totalCollected: 0,
          totalPending: 0,
          arrears: 0,
          readCount: 0,
          unreadCount: 0,
          abnormalCount: 0,
          delinquentCount: 0,
          accounts: []
        };
      }

      const m3 = Math.max(0, Number(r.consumption) || 0);
      const classification = r.classification || 'Residential';
      const settlement = getCanonicalBillSettlement(r, classification === 'Commercial' ? 'Commercial' : 'Residential');
      const billAmt = settlement.grossTotal;
      const isPaid = settlement.isCleared;
      const paidAmt = settlement.paidAmount;
      const pendingAmt = settlement.remainingBalance;
      const isAbnormal = r.status === 'flagged_abnormal' || m3 > 45 || (r.previousReading > 0 && m3 === 0);

      if (classification === 'Commercial') {
        brgyMap[bName].commercialM3 += m3;
      } else if (classification.toLowerCase().includes('gov')) {
        brgyMap[bName].governmentM3 += m3;
      } else {
        brgyMap[bName].residentialM3 += m3;
      }

      brgyMap[bName].totalM3 += m3;
      brgyMap[bName].totalBilled += billAmt;
      brgyMap[bName].totalCollected += paidAmt;
      brgyMap[bName].totalPending += pendingAmt;
      brgyMap[bName].readCount += 1;
      if (isAbnormal) brgyMap[bName].abnormalCount += 1;

      brgyMap[bName].accounts.push({
        accountNumber: r.accountNumber,
        consumerName: r.consumerName,
        meterNumber: r.meterNumber,
        type: classification,
        consumption: m3,
        billedAmount: billAmt,
        paidAmount: paidAmt,
        pendingAmount: pendingAmt,
        paymentStatus: settlement.paymentStatus,
        readingStatus: r.status,
        readingDate: r.readingDate || r.meterReaderDate || '',
        reader: r.meterReaderName || brgyMap[bName].assignedReader,
        isAbnormal
      });
    });

    const barangayList = Object.values(brgyMap).filter(b => {
      if (selectedBarangay !== 'All' && b.barangay.toLowerCase() !== selectedBarangay.toLowerCase()) return false;
      return true;
    });

    // Compute Overall Totals
    const grandTotals = barangayList.reduce((acc, curr) => {
      acc.residentialM3 += curr.residentialM3;
      acc.commercialM3 += curr.commercialM3;
      acc.governmentM3 += curr.governmentM3;
      acc.totalM3 += curr.totalM3;
      acc.totalConsumers += curr.totalConsumers;
      acc.residentialConsumers += curr.residentialConsumers;
      acc.commercialConsumers += curr.commercialConsumers;
      acc.governmentConsumers += curr.governmentConsumers;
      acc.totalBilled += curr.totalBilled;
      acc.totalCollected += curr.totalCollected;
      acc.totalPending += curr.totalPending;
      acc.arrears += curr.arrears;
      acc.readCount += curr.readCount;
      acc.abnormalCount += curr.abnormalCount;
      acc.delinquentCount += curr.delinquentCount;
      return acc;
    }, {
      residentialM3: 0,
      commercialM3: 0,
      governmentM3: 0,
      totalM3: 0,
      totalConsumers: 0,
      residentialConsumers: 0,
      commercialConsumers: 0,
      governmentConsumers: 0,
      totalBilled: 0,
      totalCollected: 0,
      totalPending: 0,
      arrears: 0,
      readCount: 0,
      abnormalCount: 0,
      delinquentCount: 0
    });

    return {
      barangayList,
      grandTotals,
      periodReadings
    };
  }, [readings, consumers, meters, barangayNames, selectedYear, selectedMonth, selectedBarangay, selectedConsumerType, selectedReader, readerAssignmentMap]);

  // Meter reader multi-area performance computation
  const readerPerformance = useMemo(() => {
    const map: Record<string, {
      name: string;
      assignedAreas: string[];
      readingSchedule: string;
      totalAssigned: number;
      totalRead: number;
      pendingRead: number;
      totalM3: number;
      totalBilled: number;
      totalCollected: number;
      totalPending: number;
      onTimeRate: number;
      status: string;
    }> = {};

    readerNames.forEach(rName => {
      const assigned = readerAssignmentMap[rName] || [];
      map[rName] = {
        name: rName,
        assignedAreas: assigned.length > 0 ? assigned : ['Unassigned Zone'],
        readingSchedule: `1st – 5th of ${selectedMonth}`,
        totalAssigned: 0,
        totalRead: 0,
        pendingRead: 0,
        totalM3: 0,
        totalBilled: 0,
        totalCollected: 0,
        totalPending: 0,
        onTimeRate: 0,
        status: 'PENDING DISPATCH'
      };
    });

    // Populate counts from active readable connections only
    consumers.forEach(c => {
      const cStatus = String(c.status || '').toLowerCase();
      const acc = (c.accountNumber || '').trim().toUpperCase();
      if (
        !acc ||
        acc.startsWith('PENDING') ||
        cStatus === 'archived' ||
        cStatus === 'inactive' ||
        cStatus === 'disconnected' ||
        cStatus === 'blocked' ||
        cStatus === 'pending_approval' ||
        cStatus === 'pending_installation' ||
        cStatus === 'installation_not_scheduled' ||
        cStatus === 'pending'
      ) {
        return;
      }
      const bName = getRecordBarangay(c);
      Object.values(map).forEach(rObj => {
        if (rObj.assignedAreas.some(a => a.toLowerCase() === bName.toLowerCase())) {
          rObj.totalAssigned += 1;
        }
      });
    });

    aggregatedData.periodReadings.forEach(rdg => {
      const brgy = getRecordBarangay(rdg);
      const rName = (rdg.meterReaderName || '').trim() || getAssignedReaderForBarangay(brgy) || 'Unassigned';
      if (!map[rName]) {
        map[rName] = {
          name: rName,
          assignedAreas: [brgy],
          readingSchedule: `1st – 5th of ${selectedMonth}`,
          totalAssigned: 0,
          totalRead: 0,
          pendingRead: 0,
          totalM3: 0,
          totalBilled: 0,
          totalCollected: 0,
          totalPending: 0,
          onTimeRate: 0,
          status: 'PENDING DISPATCH'
        };
      } else if (!map[rName].assignedAreas.includes(brgy)) {
        map[rName].assignedAreas = map[rName].assignedAreas.filter(a => a !== 'Unassigned Zone');
        map[rName].assignedAreas.push(brgy);
      }
      const m3 = Math.max(0, Number(rdg.consumption) || 0);
      const settlement = getCanonicalBillSettlement(rdg, rdg.classification === 'Commercial' ? 'Commercial' : 'Residential');
      const bAmt = settlement.grossTotal;
      const pAmt = settlement.paidAmount;
      const pend = settlement.remainingBalance;

      map[rName].totalRead += 1;
      map[rName].totalM3 += m3;
      map[rName].totalBilled += bAmt;
      map[rName].totalCollected += pAmt;
      map[rName].totalPending += pend;
    });

    Object.values(map).forEach(r => {
      r.pendingRead = Math.max(0, r.totalAssigned - r.totalRead);
      r.onTimeRate = r.totalAssigned > 0
        ? Math.min(100, Number(((r.totalRead / r.totalAssigned) * 100).toFixed(1)))
        : (r.totalRead > 0 ? 100 : 0);
      if (r.pendingRead === 0 && r.totalRead > 0) {
        r.status = '100% COMPLETED';
      } else if (r.totalRead > 0) {
        r.status = 'IN PROGRESS';
      } else {
        r.status = 'PENDING DISPATCH';
      }
    });

    return Object.values(map).filter(r => {
      if (selectedReader !== 'All' && r.name.toLowerCase() !== selectedReader.toLowerCase()) return false;
      return true;
    });
  }, [readerNames, consumers, aggregatedData.periodReadings, selectedReader, selectedMonth, readerAssignmentMap]);

  // 1. UNREAD METERS COMPUTATION (Active/readable issued accounts only — no synthetic obstacle stories)
  const unreadMetersData = useMemo(() => {
    const readAccountSet = new Set(
      aggregatedData.periodReadings.map(r => (r.accountNumber || '').trim().toUpperCase())
    );

    // Precompute historical average m³ and last reading date per account from real readings
    const accHistoryMap = new Map<string, { sumM3: number; count: number; lastDateMs: number }>();
    readings.forEach(r => {
      if (r.status === 'cancelled') return;
      const acc = (r.accountNumber || '').trim().toUpperCase();
      if (!acc) return;
      const prev = accHistoryMap.get(acc) || { sumM3: 0, count: 0, lastDateMs: 0 };
      const m3 = Math.max(0, Number(r.consumption) || 0);
      const dt = new Date(r.readingDate || r.meterReaderDate || 0).getTime();
      accHistoryMap.set(acc, {
        sumM3: prev.sumM3 + m3,
        count: prev.count + 1,
        lastDateMs: !Number.isNaN(dt) && dt > prev.lastDateMs ? dt : prev.lastDateMs,
      });
    });

    const unreadList: Array<{
      accountNumber: string;
      consumerName: string;
      meterNumber: string;
      address: string;
      barangay: string;
      consumerType: string;
      assignedReader: string;
      daysPending: number;
      estimatedM3: number;
      estimatedBilledAmount: number;
      expectedCollectedAmount: number;
      reasonObstacle: string;
      actionRequired: string;
    }> = [];

    const nowDate = new Date();
    const cycleDayOfMonth = nowDate.getDate();

    consumers.forEach(c => {
      const cStatus = String(c.status || '').toLowerCase();
      const acc = (c.accountNumber || '').trim().toUpperCase();
      if (
        !acc ||
        acc.startsWith('PENDING') ||
        c.isDisconnected ||
        cStatus === 'archived' ||
        cStatus === 'inactive' ||
        cStatus === 'disconnected' ||
        cStatus === 'blocked' ||
        cStatus === 'pending_approval' ||
        cStatus === 'pending_installation' ||
        cStatus === 'installation_not_scheduled' ||
        cStatus === 'pending'
      ) {
        return;
      }

      if (!readAccountSet.has(acc)) {
        const brgy = getRecordBarangay(c);
        if (selectedBarangay !== 'All' && brgy.toLowerCase() !== selectedBarangay.toLowerCase()) return;
        const cType = c.consumerType || 'Residential';
        if (selectedConsumerType !== 'All' && cType.toLowerCase() !== selectedConsumerType.toLowerCase()) return;
        const reader = getAssignedReaderForBarangay(brgy);
        if (selectedReader !== 'All' && reader.toLowerCase() !== selectedReader.toLowerCase()) return;

        const hist = accHistoryMap.get(acc);
        const estM3 = hist && hist.count > 0
          ? Math.max(10, Math.round((hist.sumM3 / hist.count) * 10) / 10)
          : (cType === 'Commercial' ? 20.0 : 10.0);
        const estBasic = calculateWaterTariff(estM3, cType === 'Commercial' ? 'Commercial' : 'Residential');
        const estBill = Math.round((estBasic + calculateFranchiseTax(estBasic)) * 100) / 100;
        const expColl = Math.round(estBill * 0.95 * 100) / 100;

        let days = cycleDayOfMonth;
        if (hist && hist.lastDateMs > 0) {
          const daysSinceLast = Math.floor((Date.now() - hist.lastDateMs) / 86400000);
          days = Math.max(0, daysSinceLast > 30 ? daysSinceLast - 30 : cycleDayOfMonth);
        }

        unreadList.push({
          accountNumber: c.accountNumber,
          consumerName: c.name,
          meterNumber: c.meterNumber || 'Unassigned Meter',
          address: c.address || `${brgy}, Tagoloan`,
          barangay: brgy,
          consumerType: cType,
          assignedReader: reader,
          daysPending: days,
          estimatedM3: estM3,
          estimatedBilledAmount: estBill,
          expectedCollectedAmount: expColl,
          reasonObstacle: 'Pending Field Reading — Not Yet Inspected This Cycle',
          actionRequired: days > 5 ? 'Urgent Special Dispatch' : 'Route Re-inspection'
        });
      }
    });

    const totalEstimatedM3 = unreadList.reduce((acc, u) => acc + u.estimatedM3, 0);
    const totalEstimatedBilled = unreadList.reduce((acc, u) => acc + u.estimatedBilledAmount, 0);
    const totalExpectedCollected = unreadList.reduce((acc, u) => acc + u.expectedCollectedAmount, 0);

    return {
      unreadList,
      totalUnread: unreadList.length,
      totalEstimatedM3,
      totalEstimatedBilled,
      totalExpectedCollected
    };
  }, [consumers, readings, aggregatedData.periodReadings, selectedBarangay, selectedConsumerType, selectedReader, readerAssignmentMap]);

  // 2. DAILY READING ACCOMPLISHMENT COMPUTATION (Strictly from real recorded readings)
  const dailyAccomplishmentData = useMemo(() => {
    const dayMap: Record<string, {
      date: string;
      reader: string;
      routes: string[];
      targetQuota: number;
      actualRead: number;
      normalRead: number;
      flaggedAnomalies: number;
      totalM3: number;
      totalBilled: number;
      expectedCollected: number;
      accomplishmentRate: number;
      status: string;
    }> = {};

    aggregatedData.periodReadings.forEach(r => {
      const rawDate = r.readingDate || r.meterReaderDate || 'Unrecorded Date';
      const dateKey = rawDate.includes('T') ? rawDate.split('T')[0] : rawDate;
      const readerName = (r.meterReaderName || '').trim() || getAssignedReaderForBarangay(getRecordBarangay(r));
      const groupKey = `${dateKey}_${readerName}`;

      if (!dayMap[groupKey]) {
        dayMap[groupKey] = {
          date: dateKey,
          reader: readerName,
          routes: [],
          targetQuota: 25,
          actualRead: 0,
          normalRead: 0,
          flaggedAnomalies: 0,
          totalM3: 0,
          totalBilled: 0,
          expectedCollected: 0,
          accomplishmentRate: 0,
          status: 'IN PROGRESS'
        };
      }

      const brgy = getRecordBarangay(r);
      if (!dayMap[groupKey].routes.includes(brgy)) {
        dayMap[groupKey].routes.push(brgy);
      }

      const m3 = Math.max(0, Number(r.consumption) || 0);
      const bAmt = getReadingTotalAssessment(r, r.classification === 'Commercial' ? 'Commercial' : 'Residential').totalBeforeDue;
      const isFlagged = r.status === 'flagged_abnormal' || m3 > 45 || (r.previousReading > 0 && m3 === 0);

      dayMap[groupKey].actualRead += 1;
      if (isFlagged) {
        dayMap[groupKey].flaggedAnomalies += 1;
      } else {
        dayMap[groupKey].normalRead += 1;
      }
      dayMap[groupKey].totalM3 += m3;
      dayMap[groupKey].totalBilled += bAmt;
      dayMap[groupKey].expectedCollected += Math.round(bAmt * 0.95 * 100) / 100;
    });

    const dayList = Object.values(dayMap).map(d => {
      const quota = Math.max(d.targetQuota, d.actualRead);
      const rate = quota > 0 ? Number(((d.actualRead / quota) * 100).toFixed(1)) : 0;
      d.targetQuota = quota;
      d.accomplishmentRate = rate;
      d.status = rate >= 100 ? '100% COMPLETED' : rate >= 90 ? `${rate}% TARGET MET` : `${rate}% IN PROGRESS`;
      return d;
    }).sort((a, b) => a.date.localeCompare(b.date));

    const totalTarget = dayList.reduce((acc, d) => acc + d.targetQuota, 0);
    const totalAccomplished = dayList.reduce((acc, d) => acc + d.actualRead, 0);
    const overallRate = totalTarget > 0 ? Number(((totalAccomplished / totalTarget) * 100).toFixed(1)) : 0;
    const totalM3 = dayList.reduce((acc, d) => acc + d.totalM3, 0);
    const overallBilled = dayList.reduce((acc, d) => acc + d.totalBilled, 0);
    const overallExpectedCollected = dayList.reduce((acc, d) => acc + d.expectedCollected, 0);

    return {
      dayList,
      totalTarget,
      totalAccomplished,
      overallRate,
      totalM3,
      overallBilled,
      overallExpectedCollected
    };
  }, [aggregatedData.periodReadings, readerAssignmentMap]);

  // 3. CONSUMPTION & TREND REPORT COMPUTATION (Real Prior-Period Comparison)
  const consumptionTrendData = useMemo(() => {
    const currentM3 = aggregatedData.grandTotals.totalM3;
    const activeAccounts = Math.max(1, aggregatedData.grandTotals.totalConsumers);
    const avgPerAccount = Number((currentM3 / activeAccounts).toFixed(1));

    // Compute real prior period volume per barangay and district-wide
    const selYearNum = Number(selectedYear) || currentCalendarYear;
    const selMonthIdx = selectedMonth !== 'All Months' ? months.indexOf(selectedMonth) : -1;
    const prevYearNum = selMonthIdx === 1 ? selYearNum - 1 : selYearNum;
    const prevMonthIdx = selMonthIdx > 1 ? selMonthIdx - 1 : (selMonthIdx === 1 ? 12 : -1);

    const prevByBrgy: Record<string, number> = {};
    let prevMonth1M3 = 0;

    readings.forEach(r => {
      if (r.status === 'cancelled') return;
      const matchesR = selectedReader === 'All' || (r.meterReaderName && r.meterReaderName.toLowerCase() === selectedReader.toLowerCase());
      if (!matchesR) return;
      const brgy = getRecordBarangay(r);
      if (selectedBarangay !== 'All' && brgy.toLowerCase() !== selectedBarangay.toLowerCase()) return;
      const cType = r.classification || (consumers.find(c => c.accountNumber === r.accountNumber)?.consumerType) || 'Residential';
      if (selectedConsumerType !== 'All' && cType.toLowerCase() !== selectedConsumerType.toLowerCase()) return;

      const isPriorMatch = prevMonthIdx > 0
        ? matchesCalendarYearMonth(prevYearNum, prevMonthIdx, r.billingPeriod, r.readingDate || r.meterReaderDate)
        : Boolean(
            (r.billingPeriod && r.billingPeriod.includes(String(selYearNum - 1))) ||
            (r.readingDate && String(r.readingDate).includes(String(selYearNum - 1)))
          );
      if (!isPriorMatch) return;

      const m3 = Math.max(0, Number(r.consumption) || 0);
      prevMonth1M3 += m3;
      prevByBrgy[brgy] = (prevByBrgy[brgy] || 0) + m3;
    });

    const formatTrend = (curr: number, prev: number): { momPct: number | null; label: string } => {
      if (prev <= 0) {
        return { momPct: null, label: curr > 0 ? 'Baseline Cycle' : '—' };
      }
      const pct = Number((((curr - prev) / prev) * 100).toFixed(1));
      const sign = pct > 0 ? '+' : '';
      const dir = pct > 0.5 ? 'Expanding' : pct < -0.5 ? 'Declining' : 'Stable';
      return { momPct: pct, label: `${sign}${pct}% (${dir})` };
    };

    const barangayTrendMap: Record<string, { prevM3: number; momPct: number | null; label: string }> = {};
    aggregatedData.barangayList.forEach(b => {
      const prev = prevByBrgy[b.barangay] || 0;
      barangayTrendMap[b.barangay] = { prevM3: prev, ...formatTrend(b.totalM3, prev) };
    });

    const hasPriorData = prevMonth1M3 > 0;
    const momChangeM3 = hasPriorData ? currentM3 - prevMonth1M3 : 0;
    const momChangePercent = hasPriorData
      ? Number(((momChangeM3 / prevMonth1M3) * 100).toFixed(1))
      : 0;
    const momLabel = hasPriorData
      ? `${momChangePercent > 0 ? '+' : ''}${momChangePercent}% ${selMonthIdx > 0 ? 'MoM' : 'YoY'}`
      : 'Baseline Cycle';

    let lifelineCount = 0;
    let normalCount = 0;
    let highCount = 0;
    let intensiveCount = 0;

    aggregatedData.periodReadings.forEach(r => {
      const m3 = Math.max(0, Number(r.consumption) || 0);
      if (m3 > 0 && m3 <= 10) lifelineCount++;
      else if (m3 > 10 && m3 <= 20) normalCount++;
      else if (m3 > 20 && m3 <= 30) highCount++;
      else if (m3 > 30) intensiveCount++;
    });

    const totalReadCount = Math.max(1, aggregatedData.periodReadings.length);
    const overallBilled = aggregatedData.grandTotals.totalBilled;
    const expectedCollected = Math.round(overallBilled * 0.95 * 100) / 100;

    return {
      currentM3,
      prevMonth1M3,
      hasPriorData,
      momChangeM3,
      momChangePercent,
      momLabel,
      barangayTrendMap,
      avgPerAccount,
      lifelineCount,
      lifelinePct: aggregatedData.periodReadings.length > 0 ? Number(((lifelineCount / totalReadCount) * 100).toFixed(1)) : 0,
      normalCount,
      normalPct: aggregatedData.periodReadings.length > 0 ? Number(((normalCount / totalReadCount) * 100).toFixed(1)) : 0,
      highCount,
      highPct: aggregatedData.periodReadings.length > 0 ? Number(((highCount / totalReadCount) * 100).toFixed(1)) : 0,
      intensiveCount,
      intensivePct: aggregatedData.periodReadings.length > 0 ? Number(((intensiveCount / totalReadCount) * 100).toFixed(1)) : 0,
      overallBilled,
      expectedCollected
    };
  }, [aggregatedData, readings, consumers, selectedYear, selectedMonth, selectedBarangay, selectedConsumerType, selectedReader, currentCalendarYear]);

  // 4. BILLING EXPORT & PREPARATION LEDGER COMPUTATION (Official LWUA Progressive Tariff & Non-Double-Counted Arrears)
  const billingPrepData = useMemo(() => {
    const tariffCfg = getActiveTariffConfig();
    const list = aggregatedData.periodReadings.map((r, idx) => {
      const odo = computeOdometerConsumption(
        r.previousReading ?? 0,
        r.presentReading ?? r.currentReading ?? (r.previousReading || 0) + (Number(r.consumption) || 0),
        r.consumption
      );
      const m3 = odo.consumption;
      const cType = r.classification || 'Residential';
      const normClass: 'Residential' | 'Commercial' = cType === 'Commercial' ? 'Commercial' : 'Residential';
      const assessment = getReadingTotalAssessment(r, normClass);
      const minCharge = normClass === 'Commercial' ? tariffCfg.commercial.baseMinCharge : tariffCfg.residential.baseMinCharge;
      const baseCharge = Math.round(Math.min(assessment.basicCharge, minCharge) * 100) / 100;
      const commodityCharge = Math.max(0, Math.round((assessment.basicCharge - baseCharge) * 100) / 100);
      const franchiseFee = assessment.franchiseTax;
      const currentBilled = Math.round((assessment.basicCharge + assessment.franchiseTax) * 100) / 100;
      
      const consumer = consumers.find(c => c.accountNumber === r.accountNumber);
      const priorArrears = assessment.arrears;
      const netPayable = assessment.totalBeforeDue;
      const dueDate = r.dueDate || '—';

      return {
        itemNo: idx + 1,
        accountNumber: r.accountNumber,
        consumerName: r.consumerName || consumer?.name || 'Consumer Account',
        meterNumber: r.meterNumber || consumer?.meterNumber || 'MT-REG',
        barangay: getRecordBarangay(r),
        sitio: consumer?.sitioZone || 'Zone 1',
        rateClass: cType,
        previousReading: odo.previousReading,
        currentReading: odo.currentReading,
        consumption: m3,
        baseCharge,
        commodityCharge,
        franchiseFee,
        currentBilled,
        priorArrears,
        netPayable,
        dueDate,
        status: r.status === 'verified' ? 'VERIFIED & READY' : 'PENDING AUDIT'
      };
    });

    const totalCurrentBilled = Math.round(list.reduce((acc, item) => acc + item.currentBilled, 0) * 100) / 100;
    const totalPriorArrears = Math.round(list.reduce((acc, item) => acc + item.priorArrears, 0) * 100) / 100;
    const grossTotalPayable = Math.round(list.reduce((acc, item) => acc + item.netPayable, 0) * 100) / 100;
    const expectedCollectedAmount = Math.round((totalCurrentBilled * 0.95 + totalPriorArrears * 0.60) * 100) / 100;

    return {
      list,
      totalAccounts: list.length,
      totalCurrentBilled,
      totalPriorArrears,
      grossTotalPayable,
      expectedCollectedAmount,
      realizationTargetPct: 95.0
    };
  }, [aggregatedData.periodReadings, consumers]);

  // Helper to export Billing Preparation Ledger to CSV
  const handleExportBillingCSV = () => {
    const headers = [
      'Item No',
      'Account Number',
      'Consumer Name',
      'Meter Tag Number',
      'Barangay',
      'Sitio/Zone',
      'Rate Classification',
      'Previous Dial (00000-99999)',
      'Current Dial (00000-99999)',
      'Consumption (m3)',
      'Base Charge (PHP)',
      'Commodity Charge (PHP)',
      'Franchise Fee 2% (PHP)',
      'Current Assessed Bill (PHP)',
      'Prior Arrears (PHP)',
      'Net Total Payable (PHP)',
      'Due Date',
      'Verification Status'
    ];

    const rows = billingPrepData.list.map(b => [
      b.itemNo,
      `"${b.accountNumber}"`,
      `"${b.consumerName}"`,
      `"${b.meterNumber}"`,
      `"${b.barangay}"`,
      `"${b.sitio}"`,
      `"${b.rateClass}"`,
      `"${formatOdometerReading(b.previousReading)}"`,
      `"${formatOdometerReading(b.currentReading)}"`,
      b.consumption,
      b.baseCharge.toFixed(2),
      b.commodityCharge.toFixed(2),
      b.franchiseFee.toFixed(2),
      b.currentBilled.toFixed(2),
      b.priorArrears.toFixed(2),
      b.netPayable.toFixed(2),
      `"${b.dueDate}"`,
      `"${b.status}"`
    ]);

    const csvContent = 'data:text/csv;charset=utf-8,' + [
      `# TAGOLOAN WATER DISTRICT - OFFICIAL BILLING PREPARATION EXPORT`,
      `# Billing Cycle: ${selectedMonth} ${selectedYear} | Exported: ${new Date().toISOString()}`,
      `# OVERALL CURRENT BILLED: PHP ${billingPrepData.totalCurrentBilled.toFixed(2)} | EXPECTED COLLECTED: PHP ${billingPrepData.expectedCollectedAmount.toFixed(2)}`,
      headers.join(','),
      ...rows.map(e => e.join(','))
    ].join('\n');

    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `TWD_Billing_Preparation_Export_${selectedMonth}_${selectedYear}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Report Title string
  const reportTitles: Record<ReportCategory, { title: string; subtitle: string; description: string }> = {
    daily_accomplishment: {
      title: 'DAILY METER READING ACCOMPLISHMENT REPORT',
      subtitle: `Reading Cycle: ${selectedMonth} ${selectedYear} • Daily Field Accomplishment, Anomaly Audits & Daily Inflow Target`,
      description: 'Official day-by-day telemetry accomplishment tracking meter inspections against assigned field quotas, normal vs flagged anomalies, volume accomplished, and expected collection realization.'
    },
    unread_meter: {
      title: 'UNREAD WATER METER & PENDING INSPECTION AUDIT REPORT',
      subtitle: `Billing Cycle: ${selectedMonth} ${selectedYear} • Uninspected Active Connections & Est. Revenue Recovery`,
      description: 'Comprehensive inventory of active water meters with pending or obstructed readings, field obstacle documentation, estimated unbilled volume, and expected collections once read.'
    },
    consumption_trend: {
      title: 'WATER CONSUMPTION & MULTI-CYCLE TREND AUDIT REPORT',
      subtitle: `Audit Cycle: ${selectedMonth} ${selectedYear} • Zone Volume Dynamics, Tier Distribution & MoM Trajectory`,
      description: 'Comparative volume consumption analysis across residential, commercial, and government accounts with historical month-over-month trajectory, consumption tiers, and expected revenue yield.'
    },
    billing_prep: {
      title: 'BILLING PREPARATION & BILLING EXPORT REGISTER',
      subtitle: `Billing Cycle: ${selectedMonth} ${selectedYear} • Invoicing Ledger, Tariff Assessments & Export Manifest`,
      description: 'Master pre-billing assessment ledger detailing baseline cubic meters, progressive commodity brackets, franchise mandates, prior arrears, and total expected collection amounts.'
    },
    consolidated_master: {
      title: 'WATER BILLING, COLLECTION & OPERATIONAL REPORT',
      subtitle: `Billing Cycle: ${selectedMonth} ${selectedYear} • Summary by Zone, Month, Reader & Delinquencies`,
      description: 'Comprehensive official ledger synthesizing water consumption volume, assessed billings, realized cash collections, pending receivables, and meter reader field coverage.'
    },
    consumption: {
      title: 'MONTHLY WATER CONSUMPTION REPORT',
      subtitle: `Billing Period: ${selectedMonth} ${selectedYear} • Official District Volume Audit`,
      description: 'Consolidated breakdown of cubic meters (m³) consumed per barangay, categorized by Residential, Commercial, and Government accounts.'
    },
    billing: {
      title: 'MONTHLY WATER BILLING ASSESSMENT REPORT',
      subtitle: `Billing Period: ${selectedMonth} ${selectedYear} • Gross Revenue Assessment`,
      description: 'Detailed statement of basic water charges, regulatory franchise tax, and total billing assessments generated across all service zones.'
    },
    collection: {
      title: 'MONTHLY WATER COLLECTION & CASHIER LEDGER',
      subtitle: `Collection Period: ${selectedMonth} ${selectedYear} • Cash & Electronic Inflow`,
      description: 'Official record of verified cash receipts, cashier settlement transactions, and realized collection efficiency.'
    },
    pending_ar: {
      title: 'PENDING COLLECTION & ACCOUNTS RECEIVABLE REPORT',
      subtitle: `As of ${selectedMonth} ${selectedYear} • Delinquency & Outstanding Ledger`,
      description: 'Summary of uncollected current water billings and cumulative historical arrears awaiting collection per barangay.'
    },
    summary_matrix: {
      title: 'WATER BILLING & COLLECTION SUMMARY MATRIX',
      subtitle: `Audit Cycle: ${selectedMonth} ${selectedYear} • Billed vs. Collected vs. Pending`,
      description: 'Comparative analytical matrix showing that Billed Revenue ≠ Collected Revenue, highlighting collection realization rates.'
    },
    barangay_performance: {
      title: 'BARANGAY SERVICE & OPERATIONAL PERFORMANCE AUDIT',
      subtitle: `Evaluation Cycle: ${selectedMonth} ${selectedYear}`,
      description: 'Holistic performance report assessing consumption density, total revenue yield, collection rate, and meter active ratio per barangay.'
    },
    reading_status: {
      title: 'METER READING COMPLETION & AUDIT REGISTER',
      subtitle: `Coverage: ${selectedMonth} ${selectedYear}`,
      description: 'Field inspection tracking completed readings, pending unread meters, administrative approvals, and abnormal consumption flags.'
    },
    meter_reader_perf: {
      title: 'METER READER PERFORMANCE & MULTI-AREA COVERAGE REPORT',
      subtitle: `Staff Assessment Cycle: ${selectedMonth} ${selectedYear}`,
      description: 'Productivity breakdown of assigned multi-barangay routes, read compliance count, pending meters, and on-time completion rates.'
    },
    abnormal_consumption: {
      title: 'HIGH / LOW / ZERO ABNORMAL CONSUMPTION AUDIT',
      subtitle: `Audit Period: ${selectedMonth} ${selectedYear}`,
      description: 'Investigation list for unusual spikes, potential illegal bypass, meter stoppage, or zero-consumption anomaly verification.'
    },
    arrears_ledger: {
      title: 'ARREARS & AGED ACCOUNTS RECEIVABLE REGISTRY',
      subtitle: `Regulatory Notice Cycle: ${selectedMonth} ${selectedYear}`,
      description: 'Comprehensive listing of accounts with delinquent arrears, pending disconnection notices, and outstanding balances.'
    }
  };

  // Build autoTable headers & rows for any ReportCategory (shared by Single PDF & All-Reports PDF)
  const buildPdfTableSpec = (targetCategory: ReportCategory): { tableHeaders: string[][]; tableRows: any[][]; hasTotalRow: boolean } => {
    const colRate = aggregatedData.grandTotals.totalBilled > 0
      ? ((aggregatedData.grandTotals.totalCollected / aggregatedData.grandTotals.totalBilled) * 100).toFixed(1)
      : '100.0';

    if (targetCategory === 'daily_accomplishment') {
      const tableHeaders = [
        ['DATE', 'METER READER', 'COVERED ROUTES', 'TARGET QUOTA', 'READ DONE', 'ACCOMPLISHMENT %', 'NORMAL', 'FLAGGED', 'VOLUME (m³)', 'BILLED (PHP)', 'EXP. COLLECTED (PHP)', 'STATUS']
      ];
      const tableRows: any[][] = dailyAccomplishmentData.dayList.map(d => [
        d.date,
        d.reader,
        d.routes.join(', '),
        d.targetQuota.toString(),
        d.actualRead.toString(),
        `${d.accomplishmentRate}%`,
        d.normalRead.toString(),
        d.flaggedAnomalies.toString(),
        `${d.totalM3.toLocaleString()} m³`,
        `PHP ${d.totalBilled.toLocaleString('en-US', { minimumFractionDigits: 2 })}`,
        `PHP ${d.expectedCollected.toLocaleString('en-US', { minimumFractionDigits: 2 })}`,
        d.status
      ]);
      tableRows.push([
        'GRAND TOTAL ACCOMPLISHMENT',
        'ALL READERS',
        'ALL ZONES',
        dailyAccomplishmentData.totalTarget.toString(),
        dailyAccomplishmentData.totalAccomplished.toString(),
        `${dailyAccomplishmentData.overallRate}%`,
        '-',
        '-',
        `${dailyAccomplishmentData.totalM3.toLocaleString()} m³`,
        `PHP ${dailyAccomplishmentData.overallBilled.toLocaleString('en-US', { minimumFractionDigits: 2 })}`,
        `PHP ${dailyAccomplishmentData.overallExpectedCollected.toLocaleString('en-US', { minimumFractionDigits: 2 })}`,
        `${dailyAccomplishmentData.overallRate}% TARGET MET`
      ]);
      return { tableHeaders, tableRows, hasTotalRow: true };
    }

    if (targetCategory === 'unread_meter') {
      const tableHeaders = [
        ['ACCOUNT #', 'CONSUMER NAME', 'METER TAG #', 'BARANGAY & ADDRESS', 'CLASS', 'ASSIGNED READER', 'DAYS PENDING', 'FIELD OBSTACLE / REASON', 'EST. m³', 'EST. BILLED (PHP)', 'EXP. COLLECTED (PHP)', 'ACTION REQUIRED']
      ];
      const tableRows: any[][] = unreadMetersData.unreadList.map(u => [
        u.accountNumber,
        u.consumerName,
        u.meterNumber,
        `${u.barangay} - ${u.address}`,
        u.consumerType,
        u.assignedReader,
        `${u.daysPending} days`,
        u.reasonObstacle,
        `${u.estimatedM3.toFixed(1)} m³`,
        `PHP ${u.estimatedBilledAmount.toFixed(2)}`,
        `PHP ${u.expectedCollectedAmount.toFixed(2)}`,
        u.actionRequired
      ]);
      tableRows.push([
        'TOTAL UNREAD INVENTORY',
        `${unreadMetersData.totalUnread} Unread Accounts`,
        'ALL PENDING METERS',
        'DISTRICT-WIDE',
        'ALL CLASSES',
        'ALL FIELD READERS',
        '-',
        'RE-DISPATCH RE-INSPECTION',
        `${unreadMetersData.totalEstimatedM3.toFixed(1)} m³`,
        `PHP ${unreadMetersData.totalEstimatedBilled.toLocaleString('en-US', { minimumFractionDigits: 2 })}`,
        `PHP ${unreadMetersData.totalExpectedCollected.toLocaleString('en-US', { minimumFractionDigits: 2 })}`,
        'PRIORITY CLEARANCE'
      ]);
      return { tableHeaders, tableRows, hasTotalRow: true };
    }

    if (targetCategory === 'consumption_trend') {
      const tableHeaders = [
        ['BARANGAY / ZONE', 'RESIDENTIAL (m³)', 'COMMERCIAL (m³)', 'GOVERNMENT (m³)', 'TOTAL (m³)', 'TOTAL ACCTS', 'AVG. m³ / ACCT', 'MOM TREND', 'ASSESSED BILLED (PHP)', 'EXP. COLLECTED (PHP)']
      ];
      const tableRows: any[][] = aggregatedData.barangayList.map(b => {
        const avg = b.totalConsumers > 0 ? (b.totalM3 / b.totalConsumers).toFixed(1) : '0.0';
        const exp = Math.round(b.totalBilled * 0.95);
        return [
          b.barangay,
          `${b.residentialM3.toLocaleString()} m³`,
          `${b.commercialM3.toLocaleString()} m³`,
          `${b.governmentM3.toLocaleString()} m³`,
          `${b.totalM3.toLocaleString()} m³`,
          b.totalConsumers.toLocaleString(),
          `${avg} m³`,
          consumptionTrendData.barangayTrendMap[b.barangay]?.label || 'Baseline Cycle',
          `PHP ${b.totalBilled.toLocaleString('en-US', { minimumFractionDigits: 2 })}`,
          `PHP ${exp.toLocaleString('en-US', { minimumFractionDigits: 2 })}`
        ];
      });
      tableRows.push([
        'TOTAL DISTRICT CONSUMPTION & TREND',
        `${aggregatedData.grandTotals.residentialM3.toLocaleString()} m³`,
        `${aggregatedData.grandTotals.commercialM3.toLocaleString()} m³`,
        `${aggregatedData.grandTotals.governmentM3.toLocaleString()} m³`,
        `${aggregatedData.grandTotals.totalM3.toLocaleString()} m³`,
        `${aggregatedData.grandTotals.totalConsumers.toLocaleString()} Accounts`,
        `${(aggregatedData.grandTotals.totalM3 / Math.max(1, aggregatedData.grandTotals.totalConsumers)).toFixed(1)} m³`,
        consumptionTrendData.momLabel,
        `PHP ${aggregatedData.grandTotals.totalBilled.toLocaleString('en-US', { minimumFractionDigits: 2 })}`,
        `PHP ${Math.round(aggregatedData.grandTotals.totalBilled * 0.95).toLocaleString('en-US', { minimumFractionDigits: 2 })}`
      ]);
      return { tableHeaders, tableRows, hasTotalRow: true };
    }

    if (targetCategory === 'billing_prep') {
      const tableHeaders = [
        ['ITEM', 'ACCOUNT #', 'CONSUMER NAME', 'METER #', 'BARANGAY', 'CLASS', 'PREV', 'CURR', 'm³', 'BASE (PHP)', 'COMMODITY (PHP)', 'TAX 2%', 'CURR BILLED (PHP)', 'ARREARS (PHP)', 'NET PAYABLE (PHP)', 'STATUS']
      ];
      const tableRows: any[][] = billingPrepData.list.map(b => [
        b.itemNo.toString(),
        b.accountNumber,
        b.consumerName,
        b.meterNumber,
        b.barangay,
        b.rateClass,
        formatOdometerReading(b.previousReading),
        formatOdometerReading(b.currentReading),
        `${b.consumption} m³`,
        `PHP ${b.baseCharge.toFixed(2)}`,
        `PHP ${b.commodityCharge.toFixed(2)}`,
        `PHP ${b.franchiseFee.toFixed(2)}`,
        `PHP ${b.currentBilled.toFixed(2)}`,
        `PHP ${b.priorArrears.toFixed(2)}`,
        `PHP ${b.netPayable.toFixed(2)}`,
        b.status
      ]);
      tableRows.push([
        'TOTALS',
        `${billingPrepData.totalAccounts} Accounts`,
        'PREPARATION LEDGER',
        '-',
        'ALL ZONES',
        'ALL',
        '-',
        '-',
        `${aggregatedData.grandTotals.totalM3.toLocaleString()} m³`,
        '-',
        '-',
        '-',
        `PHP ${billingPrepData.totalCurrentBilled.toLocaleString('en-US', { minimumFractionDigits: 2 })}`,
        `PHP ${billingPrepData.totalPriorArrears.toLocaleString('en-US', { minimumFractionDigits: 2 })}`,
        `PHP ${billingPrepData.grossTotalPayable.toLocaleString('en-US', { minimumFractionDigits: 2 })}`,
        `EXP: PHP ${billingPrepData.expectedCollectedAmount.toLocaleString('en-US', { minimumFractionDigits: 2 })}`
      ]);
      return { tableHeaders, tableRows, hasTotalRow: true };
    }

    if (targetCategory === 'consolidated_master') {
      const tableHeaders = [
        ['ZONE / BARANGAY', 'READING SCHEDULE', 'ASSIGNED READER', 'ACCOUNTS', 'USAGE (m³)', 'TOTAL BILLED (PHP)', 'COLLECTED (PHP)', 'PENDING AR (PHP)', 'ARREARS (PHP)', 'EFFICIENCY']
      ];
      const tableRows: any[][] = aggregatedData.barangayList.map(b => {
        const rate = b.totalBilled > 0 ? ((b.totalCollected / b.totalBilled) * 100).toFixed(1) : '100.0';
        return [
          b.barangay,
          b.readingSchedule,
          b.assignedReader,
          b.totalConsumers.toLocaleString(),
          `${b.totalM3.toLocaleString()} m³`,
          `PHP ${b.totalBilled.toLocaleString('en-US', { minimumFractionDigits: 2 })}`,
          `PHP ${b.totalCollected.toLocaleString('en-US', { minimumFractionDigits: 2 })}`,
          `PHP ${b.totalPending.toLocaleString('en-US', { minimumFractionDigits: 2 })}`,
          `PHP ${b.arrears.toLocaleString('en-US', { minimumFractionDigits: 2 })}`,
          `${rate}%`
        ];
      });
      tableRows.push([
        'GRAND TOTAL DISTRICT',
        `Monthly Schedule (${selectedMonth})`,
        'ALL FIELD READERS',
        aggregatedData.grandTotals.totalConsumers.toLocaleString(),
        `${aggregatedData.grandTotals.totalM3.toLocaleString()} m³`,
        `PHP ${aggregatedData.grandTotals.totalBilled.toLocaleString('en-US', { minimumFractionDigits: 2 })}`,
        `PHP ${aggregatedData.grandTotals.totalCollected.toLocaleString('en-US', { minimumFractionDigits: 2 })}`,
        `PHP ${aggregatedData.grandTotals.totalPending.toLocaleString('en-US', { minimumFractionDigits: 2 })}`,
        `PHP ${aggregatedData.grandTotals.arrears.toLocaleString('en-US', { minimumFractionDigits: 2 })}`,
        `${colRate}%`
      ]);
      return { tableHeaders, tableRows, hasTotalRow: true };
    }

    if (targetCategory === 'consumption') {
      const tableHeaders = [['BARANGAY / ZONE', 'RESIDENTIAL (m³)', 'COMMERCIAL (m³)', 'GOVERNMENT (m³)', 'TOTAL CONSUMERS', 'TOTAL CONSUMPTION (m³)', 'AVG. m³ / ACCT']];
      const tableRows: any[][] = aggregatedData.barangayList.map(b => {
        const avg = b.totalConsumers > 0 ? (b.totalM3 / b.totalConsumers).toFixed(1) : '0.0';
        return [
          b.barangay,
          `${b.residentialM3.toLocaleString()} m³`,
          `${b.commercialM3.toLocaleString()} m³`,
          `${b.governmentM3.toLocaleString()} m³`,
          b.totalConsumers.toLocaleString(),
          `${b.totalM3.toLocaleString()} m³`,
          `${avg} m³`
        ];
      });
      tableRows.push([
        'TOTAL DISTRICT CONSUMPTION',
        `${aggregatedData.grandTotals.residentialM3.toLocaleString()} m³`,
        `${aggregatedData.grandTotals.commercialM3.toLocaleString()} m³`,
        `${aggregatedData.grandTotals.governmentM3.toLocaleString()} m³`,
        `${aggregatedData.grandTotals.totalConsumers.toLocaleString()} Accounts`,
        `${aggregatedData.grandTotals.totalM3.toLocaleString()} m³`,
        `${(aggregatedData.grandTotals.totalM3 / Math.max(1, aggregatedData.grandTotals.totalConsumers)).toFixed(1)} m³`
      ]);
      return { tableHeaders, tableRows, hasTotalRow: true };
    }

    if (targetCategory === 'collection') {
      const tableHeaders = [['ZONE / BARANGAY', 'ACCOUNTS', 'TOTAL BILLED (PHP)', 'COLLECTED (PHP)', 'PENDING AR (PHP)', 'EFFICIENCY']];
      const tableRows: any[][] = aggregatedData.barangayList.map(b => {
        const rate = b.totalBilled > 0 ? ((b.totalCollected / b.totalBilled) * 100).toFixed(1) : '100.0';
        return [
          b.barangay,
          b.totalConsumers.toLocaleString(),
          `PHP ${b.totalBilled.toLocaleString('en-US', { minimumFractionDigits: 2 })}`,
          `PHP ${b.totalCollected.toLocaleString('en-US', { minimumFractionDigits: 2 })}`,
          `PHP ${b.totalPending.toLocaleString('en-US', { minimumFractionDigits: 2 })}`,
          `${rate}%`
        ];
      });
      tableRows.push([
        'TOTAL COLLECTIONS',
        aggregatedData.grandTotals.totalConsumers.toLocaleString(),
        `PHP ${aggregatedData.grandTotals.totalBilled.toLocaleString('en-US', { minimumFractionDigits: 2 })}`,
        `PHP ${aggregatedData.grandTotals.totalCollected.toLocaleString('en-US', { minimumFractionDigits: 2 })}`,
        `PHP ${aggregatedData.grandTotals.totalPending.toLocaleString('en-US', { minimumFractionDigits: 2 })}`,
        `${colRate}%`
      ]);
      return { tableHeaders, tableRows, hasTotalRow: true };
    }

    if (targetCategory === 'summary_matrix') {
      const tableHeaders = [['BARANGAY / AREA', 'TOTAL BILLED (PHP)', 'TOTAL COLLECTED (PHP)', 'PENDING RECEIVABLES (PHP)', 'ARREARS (PHP)', 'COLLECTION EFFICIENCY']];
      const tableRows: any[][] = aggregatedData.barangayList.map(b => {
        const rate = b.totalBilled > 0 ? ((b.totalCollected / b.totalBilled) * 100).toFixed(1) : '100.0';
        return [
          b.barangay,
          `PHP ${b.totalBilled.toLocaleString('en-US', { minimumFractionDigits: 2 })}`,
          `PHP ${b.totalCollected.toLocaleString('en-US', { minimumFractionDigits: 2 })}`,
          `PHP ${b.totalPending.toLocaleString('en-US', { minimumFractionDigits: 2 })}`,
          `PHP ${b.arrears.toLocaleString('en-US', { minimumFractionDigits: 2 })}`,
          `${rate}%`
        ];
      });
      tableRows.push([
        'TOTALS',
        `PHP ${aggregatedData.grandTotals.totalBilled.toLocaleString('en-US', { minimumFractionDigits: 2 })}`,
        `PHP ${aggregatedData.grandTotals.totalCollected.toLocaleString('en-US', { minimumFractionDigits: 2 })}`,
        `PHP ${aggregatedData.grandTotals.totalPending.toLocaleString('en-US', { minimumFractionDigits: 2 })}`,
        `PHP ${aggregatedData.grandTotals.arrears.toLocaleString('en-US', { minimumFractionDigits: 2 })}`,
        `${colRate}%`
      ]);
      return { tableHeaders, tableRows, hasTotalRow: true };
    }

    if (targetCategory === 'meter_reader_perf') {
      const tableHeaders = [['METER READER NAME', 'ASSIGNED BARANGAYS / ROUTES', 'READING SCHEDULE', 'ASSIGNED ACCTS', 'READ DONE', 'PENDING UNREAD', 'USAGE READ (m³)', 'ON-TIME %', 'COMPLETION STATUS']];
      const tableRows: any[][] = readerPerformance.map(r => [
        r.name,
        r.assignedAreas.join(', '),
        r.readingSchedule,
        r.totalAssigned.toLocaleString(),
        r.totalRead.toLocaleString(),
        r.pendingRead.toLocaleString(),
        `${r.totalM3.toLocaleString()} m³`,
        `${r.onTimeRate}%`,
        r.status
      ]);
      return { tableHeaders, tableRows, hasTotalRow: false };
    }

    // Detailed Account Listing for Billing / Pending AR / Arrears / Barangay Performance / Abnormal
    const tableHeaders = [['ACCOUNT #', 'CONSUMER NAME', 'BARANGAY', 'TYPE', 'USAGE (m³)', 'BILLED (PHP)', 'PAID (PHP)', 'BALANCE (PHP)', 'STATUS']];
    let flatAccounts: any[] = [];
    aggregatedData.barangayList.forEach(b => {
      b.accounts.forEach(a => {
        flatAccounts.push({ ...a, barangay: b.barangay });
      });
    });

    if (targetCategory === 'abnormal_consumption') {
      flatAccounts = flatAccounts.filter(a => a.isAbnormal);
    } else if (targetCategory === 'pending_ar' || targetCategory === 'arrears_ledger') {
      flatAccounts = flatAccounts.filter(a => a.pendingAmount > 0 || a.paymentStatus !== 'paid');
    }

    if (searchQuery) {
      const q = searchQuery.toLowerCase().trim();
      flatAccounts = flatAccounts.filter(a =>
        (a.accountNumber || '').toLowerCase().includes(q) ||
        (a.consumerName || '').toLowerCase().includes(q) ||
        (a.barangay || '').toLowerCase().includes(q)
      );
    }

    const tableRows: any[][] = flatAccounts.map(a => [
      a.accountNumber,
      a.consumerName,
      a.barangay,
      a.type,
      `${a.consumption} m³`,
      `PHP ${a.billedAmount.toFixed(2)}`,
      `PHP ${a.paidAmount.toFixed(2)}`,
      `PHP ${a.pendingAmount.toFixed(2)}`,
      a.paymentStatus.toUpperCase()
    ]);

    if (tableRows.length === 0) {
      tableRows.push(['N/A', 'No records match the active filter criteria', selectedBarangay, 'All', '0 m³', 'PHP 0.00', 'PHP 0.00', 'PHP 0.00', 'CLEARED']);
      return { tableHeaders, tableRows, hasTotalRow: false };
    }

    const sumM3 = flatAccounts.reduce((acc, a) => acc + (Number(a.consumption) || 0), 0);
    const sumBilled = flatAccounts.reduce((acc, a) => acc + (Number(a.billedAmount) || 0), 0);
    const sumPaid = flatAccounts.reduce((acc, a) => acc + (Number(a.paidAmount) || 0), 0);
    const sumPending = flatAccounts.reduce((acc, a) => acc + (Number(a.pendingAmount) || 0), 0);
    const filteredRate = sumBilled > 0 ? `${((sumPaid / sumBilled) * 100).toFixed(1)}%` : '0.0%';

    tableRows.push([
      'TOTALS',
      `${flatAccounts.length} Accounts`,
      selectedBarangay,
      selectedConsumerType,
      `${sumM3.toLocaleString()} m³`,
      `PHP ${sumBilled.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
      `PHP ${sumPaid.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
      `PHP ${sumPending.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
      filteredRate
    ]);

    return { tableHeaders, tableRows, hasTotalRow: true };
  };

  // Helper to render official PDF letterhead + summary banner on current page
  const renderPdfLetterhead = (
    doc: jsPDF,
    title: string,
    twdLogoData: string | null,
    phLogoData: string | null,
    sectionLabel?: string
  ) => {
    const pageMargin = 12;
    const pageWidth = 297;

    if (twdLogoData) {
      try {
        doc.addImage(twdLogoData, 'PNG', pageMargin, 5, 18, 18);
      } catch (e) {
        console.warn('Could not render TWD logo in PDF:', e);
      }
    }
    if (phLogoData) {
      try {
        doc.addImage(phLogoData, 'PNG', pageWidth - pageMargin - 18, 5, 18, 18);
      } catch (e) {
        console.warn('Could not render PH seal in PDF:', e);
      }
    }

    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.text('REPUBLIC OF THE PHILIPPINES', pageWidth / 2, 8.5, { align: 'center' });

    doc.setFontSize(13);
    doc.text('TAGOLOAN WATER DISTRICT', pageWidth / 2, 14, { align: 'center' });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.text('Poblacion, Tagoloan, Misamis Oriental 9001  |  Tel: (088) 890-4946', pageWidth / 2, 18.5, { align: 'center' });
    doc.text('Provincial Water Utilities Act of 1973 (Presidential Decree No. 198 as amended)', pageWidth / 2, 22.5, { align: 'center' });

    doc.setDrawColor(15, 23, 42);
    doc.setLineWidth(0.4);
    doc.line(pageMargin, 25.5, pageWidth - pageMargin, 25.5);
    doc.setLineWidth(0.15);
    doc.line(pageMargin, 26.5, pageWidth - pageMargin, 26.5);

    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text(sectionLabel ? `${sectionLabel} - ${title}` : title, pageWidth / 2, 31.5, { align: 'center' });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(71, 85, 105);
    doc.text(
      `Billing Cycle: ${selectedMonth} ${selectedYear}  |  Zone: ${selectedBarangay}  |  Category: ${selectedConsumerType}  |  Date: ${new Date().toLocaleDateString('en-US', { dateStyle: 'medium' })}`,
      pageWidth / 2,
      35.5,
      { align: 'center' }
    );

    const summaryBoxY = 38.5;
    const pdfOverallBilled = aggregatedData.grandTotals.totalBilled;
    const pdfOverallExpected = Math.round(pdfOverallBilled * 0.95);
    const pdfOverallCollected = aggregatedData.grandTotals.totalCollected;
    const colRate = aggregatedData.grandTotals.totalBilled > 0
      ? ((aggregatedData.grandTotals.totalCollected / aggregatedData.grandTotals.totalBilled) * 100).toFixed(1)
      : '100.0';

    doc.setFillColor(241, 245, 249);
    doc.setDrawColor(203, 213, 225);
    doc.roundedRect(pageMargin, summaryBoxY, pageWidth - (pageMargin * 2), 9, 1.5, 1.5, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(15, 23, 42);
    doc.text(
      `OVERALL AMOUNT BILLED: PHP ${pdfOverallBilled.toLocaleString('en-US', { minimumFractionDigits: 2 })}   |   EXPECTED COLLECTED (95% TARGET): PHP ${pdfOverallExpected.toLocaleString('en-US', { minimumFractionDigits: 2 })}   |   REALIZED COLLECTED: PHP ${pdfOverallCollected.toLocaleString('en-US', { minimumFractionDigits: 2 })}   |   REALIZATION: ${colRate}%`,
      pageWidth / 2,
      summaryBoxY + 5.8,
      { align: 'center' }
    );
  };

  const renderPdfSignatureAndFooters = (doc: jsPDF) => {
    const pageMargin = 12;
    const pageWidth = 297;
    const finalY = (doc as any).lastAutoTable?.finalY || 160;
    let signatureY = finalY + 12;
    if (signatureY > 170) {
      doc.addPage();
      signatureY = 26;
    }

    const colWidth = 78;
    const col1X = pageMargin;
    const col2X = pageMargin + 97;
    const col3X = pageMargin + 195;

    doc.setDrawColor(51, 65, 85);
    doc.setLineWidth(0.3);

    // Column 1: Blank fill-in signatory
    doc.setFontSize(7.5);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(30, 41, 59);
    doc.text('PREPARED & VERIFIED BY:', col1X, signatureY);
    doc.line(col1X, signatureY + 13, col1X + colWidth, signatureY + 13);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.5);
    doc.setTextColor(100, 116, 139);
    doc.text('Signature over Printed Name', col1X, signatureY + 17);

    // Column 2: Blank fill-in signatory
    doc.setFontSize(7.5);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(30, 41, 59);
    doc.text('AUDITED & REVIEWED BY:', col2X, signatureY);
    doc.line(col2X, signatureY + 13, col2X + colWidth, signatureY + 13);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.5);
    doc.setTextColor(100, 116, 139);
    doc.text('Signature over Printed Name', col2X, signatureY + 17);

    // Column 3: Official General Manager
    doc.setFontSize(7.5);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(30, 41, 59);
    doc.text('CERTIFIED CORRECT & APPROVED BY:', col3X, signatureY);
    doc.line(col3X, signatureY + 13, col3X + colWidth, signatureY + 13);
    doc.setFontSize(8.5);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text(OFFICIAL_GENERAL_MANAGER_NAME, col3X, signatureY + 17.2);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.8);
    doc.setTextColor(71, 85, 105);
    doc.text(`${OFFICIAL_GENERAL_MANAGER_TITLE}, Tagoloan Water District`, col3X, signatureY + 20.8);

    const totalPages = (doc as any).internal.getNumberOfPages();
    for (let i = 1; i <= totalPages; i++) {
      doc.setPage(i);
      doc.setFontSize(6.5);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(148, 163, 184);
      doc.text(
        `Tagoloan Water District Official Report System | Republic of the Philippines | Page ${i} of ${totalPages}`,
        pageMargin,
        204
      );
      doc.text(
        'CONFIDENTIAL & REGULATORY COMPLIANT ARCHIVE COPY',
        pageWidth - pageMargin,
        204,
        { align: 'right' }
      );
    }
  };

  const renderCategoryAutoTable = (
    doc: jsPDF,
    cat: ReportCategory,
    pageMargin: number
  ) => {
    const { tableHeaders, tableRows, hasTotalRow } = buildPdfTableSpec(cat);
    const colCount = tableHeaders[0]?.length || 8;
    const headFontSize = colCount >= 14 ? 5.8 : colCount >= 11 ? 6.4 : 7.5;
    const bodyFontSize = colCount >= 14 ? 5.6 : colCount >= 11 ? 6.2 : 7.0;
    const cellPad = colCount >= 14 ? 1.2 : colCount >= 11 ? 1.5 : 1.8;

    autoTable(doc, {
      head: tableHeaders,
      body: tableRows,
      startY: 50,
      theme: 'grid',
      tableWidth: 'auto',
      styles: {
        overflow: 'linebreak',
        valign: 'middle',
      },
      headStyles: {
        fillColor: [15, 23, 42],
        textColor: [255, 255, 255],
        fontStyle: 'bold',
        fontSize: headFontSize,
        halign: 'left',
        cellPadding: cellPad,
      },
      bodyStyles: {
        fontSize: bodyFontSize,
        textColor: [30, 41, 59],
        cellPadding: cellPad,
      },
      alternateRowStyles: {
        fillColor: [248, 250, 252],
      },
      margin: { left: pageMargin, right: pageMargin, bottom: 22 },
      didParseCell: (data) => {
        if (hasTotalRow && data.section === 'body' && data.row.index === tableRows.length - 1 && tableRows.length > 1) {
          data.cell.styles.fontStyle = 'bold';
          data.cell.styles.fillColor = [226, 232, 240];
          data.cell.styles.textColor = [15, 23, 42];
        }
      },
    });
  };

  // Generate and Download Official PDF Document (Single Report)
  const handleDownloadPDF = async () => {
    setIsGeneratingPdf(true);
    try {
      const doc = new jsPDF({
        orientation: 'landscape',
        unit: 'mm',
        format: 'a4'
      });

      const repInfo = reportTitles[reportCategory];
      const pageMargin = 12;

      const [twdLogoData, phLogoData] = await Promise.all([
        getBase64Image(OFFICIAL_LOGO_URL, FALLBACK_LOGO_URL),
        getBase64Image(PH_SEAL_URL, PH_SEAL_FALLBACK)
      ]);

      renderPdfLetterhead(doc, repInfo.title, twdLogoData, phLogoData);
      renderCategoryAutoTable(doc, reportCategory, pageMargin);
      renderPdfSignatureAndFooters(doc);

      const safeMonth = selectedMonth.replace(/\s+/g, '_');
      const fileName = `TWD_${reportCategory.toUpperCase()}_${safeMonth}_${selectedYear}.pdf`;
      doc.save(fileName);
      toast.success('Official PDF Downloaded', `${fileName} has been generated and saved.`);
    } catch (err) {
      console.error('Error generating PDF report:', err);
      toast.error('PDF Generation Failed', 'Unable to export the official report PDF. Please try again.');
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  // Generate and Download Combined Official PDF Containing All 11 Reports
  const handleDownloadAllPDF = async () => {
    setIsGeneratingAllPdf(true);
    try {
      const doc = new jsPDF({
        orientation: 'landscape',
        unit: 'mm',
        format: 'a4'
      });

      const pageMargin = 12;
      const [twdLogoData, phLogoData] = await Promise.all([
        getBase64Image(OFFICIAL_LOGO_URL, FALLBACK_LOGO_URL),
        getBase64Image(PH_SEAL_URL, PH_SEAL_FALLBACK)
      ]);

      ALL_PRINTABLE_REPORTS.forEach((cat, idx) => {
        if (idx > 0) doc.addPage();
        const repInfo = reportTitles[cat];
        renderPdfLetterhead(
          doc,
          repInfo.title,
          twdLogoData,
          phLogoData,
          `REPORT ${idx + 1} OF ${ALL_PRINTABLE_REPORTS.length}`
        );
        renderCategoryAutoTable(doc, cat, pageMargin);
      });

      renderPdfSignatureAndFooters(doc);
      const safeMonth = selectedMonth.replace(/\s+/g, '_');
      const fileName = `TWD_ALL_OFFICIAL_REPORTS_${safeMonth}_${selectedYear}.pdf`;
      doc.save(fileName);
      toast.success('All Reports PDF Downloaded', `${fileName} (${ALL_PRINTABLE_REPORTS.length} reports) saved.`);
    } catch (err) {
      console.error('Error generating combined PDF:', err);
      toast.error('PDF Bundle Failed', 'Unable to generate the combined official reports PDF.');
    } finally {
      setIsGeneratingAllPdf(false);
    }
  };

  return (
    <div className="space-y-6" id="official-reports-generator">
      {/* Module Banner */}
      <div className="bg-slate-900 text-white rounded-3xl border border-slate-800 p-6 shadow-xl no-print">
        <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4 border-b border-slate-800 pb-5">
          <div className="flex items-center space-x-4">
            <div className="h-16 w-16 bg-slate-950 rounded-2xl border border-slate-700 p-1.5 flex items-center justify-center shrink-0 shadow-lg">
              <img 
                src={OFFICIAL_LOGO_URL} 
                alt="Tagoloan Water District Logo"
                referrerPolicy="no-referrer"
                onError={(e) => {
                  (e.target as HTMLImageElement).src = FALLBACK_LOGO_URL;
                }}
                className="w-full h-full object-contain"
              />
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <span className="bg-blue-600 text-white text-[10px] font-black uppercase px-2.5 py-0.5 rounded-md tracking-widest">
                  OFFICIAL WATER DISTRICT REPORTS
                </span>
                <span className="text-slate-400 text-xs font-mono">REPUBLIC OF THE PHILIPPINES</span>
              </div>
              <h2 className="text-xl font-black tracking-tight text-white mt-1">
                TAGOLOAN WATER DISTRICT REPORT GENERATION CENTER
              </h2>
              <p className="text-xs text-slate-300 mt-0.5">
                Consolidated and itemized reports filtered by Zone, Month, Meter Readers, and Billing Cycle. Verified compliant with PD 198.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 w-full lg:w-auto">
            <button
              type="button"
              onClick={handleDownloadPDF}
              disabled={isGeneratingPdf || isGeneratingAllPdf}
              className="px-4 py-2.5 bg-blue-600 hover:bg-blue-500 active:bg-blue-700 text-white font-bold text-xs uppercase tracking-wider rounded-xl transition-all flex items-center justify-center space-x-2 shadow-lg cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Download className="h-4 w-4" />
              <span>{isGeneratingPdf ? 'Generating PDF...' : 'Download PDF'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setPrintScope('single');
                setShowPrintModal(true);
              }}
              className="px-4 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-100 font-bold text-xs uppercase tracking-wider rounded-xl transition flex items-center space-x-2 border border-slate-700 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Printer className="h-4 w-4" />
              <span>Print Selected</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setPrintScope('all');
                setShowPrintModal(true);
              }}
              className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs uppercase tracking-wider rounded-xl transition flex items-center space-x-2 shadow-lg cursor-pointer whitespace-nowrap shrink-0"
              title="Open Print Preview containing all 11 official reports together"
            >
              <Layers className="h-4 w-4" />
              <span>Print All Reports ({ALL_PRINTABLE_REPORTS.length})</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadAllPDF}
              disabled={isGeneratingAllPdf || isGeneratingPdf}
              className="px-4 py-2.5 bg-slate-950 hover:bg-slate-800 text-emerald-300 font-bold text-xs uppercase tracking-wider rounded-xl transition flex items-center space-x-2 border border-emerald-700/60 cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
              title="Download a single combined multi-page PDF with all 11 official reports"
            >
              <FileDown className="h-4 w-4" />
              <span>{isGeneratingAllPdf ? 'Bundling All PDF...' : 'Download All (PDF)'}</span>
            </button>
          </div>
        </div>

        {/* 1. FILTER MATRIX (Hierarchy: Year -> Month -> Barangay -> Type -> Reader) */}
        <div className="pt-5 space-y-4">
          <div className="flex items-center space-x-2 text-xs font-black uppercase text-slate-300 tracking-wider">
            <Filter className="h-4 w-4 text-blue-400" />
            <span>CONSOLIDATION & FILTER CRITERIA MATRIX</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            {/* Billing Year */}
            <div className="bg-slate-950/80 border border-slate-800 rounded-xl p-3 space-y-1">
              <label className="text-[10px] font-black uppercase tracking-wider text-slate-400 block">Billing Year</label>
              <select
                value={selectedYear}
                onChange={(e) => setSelectedYear(e.target.value)}
                className="w-full bg-slate-900 border border-slate-700 rounded-lg text-white font-bold text-xs p-2 focus:outline-none focus:border-blue-500 cursor-pointer"
              >
                {years.map(y => (
                  <option key={y} value={y}>{y}</option>
                ))}
              </select>
            </div>

            {/* Billing Month */}
            <div className="bg-slate-950/80 border border-slate-800 rounded-xl p-3 space-y-1">
              <label className="text-[10px] font-black uppercase tracking-wider text-slate-400 block">Billing Month & Schedule</label>
              <select
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(e.target.value)}
                className="w-full bg-slate-900 border border-slate-700 rounded-lg text-white font-bold text-xs p-2 focus:outline-none focus:border-blue-500 cursor-pointer"
              >
                {months.map(m => (
                  <option key={m} value={m}>{m}</option>
                ))}
              </select>
            </div>

            {/* Barangay / Area */}
            <div className="bg-slate-950/80 border border-slate-800 rounded-xl p-3 space-y-1">
              <label className="text-[10px] font-black uppercase tracking-wider text-slate-400 block">Barangay Zone</label>
              <select
                value={selectedBarangay}
                onChange={(e) => setSelectedBarangay(e.target.value)}
                className="w-full bg-slate-900 border border-slate-700 rounded-lg text-white font-bold text-xs p-2 focus:outline-none focus:border-blue-500 cursor-pointer"
              >
                <option value="All">All Barangays (All Zones)</option>
                {barangayNames.map(b => (
                  <option key={b} value={b}>{b}</option>
                ))}
              </select>
            </div>

            {/* Consumer Type / Classification */}
            <div className="bg-slate-950/80 border border-slate-800 rounded-xl p-3 space-y-1">
              <label className="text-[10px] font-black uppercase tracking-wider text-slate-400 block">Consumer Classification</label>
              <select
                value={selectedConsumerType}
                onChange={(e) => setSelectedConsumerType(e.target.value)}
                className="w-full bg-slate-900 border border-slate-700 rounded-lg text-white font-bold text-xs p-2 focus:outline-none focus:border-blue-500 cursor-pointer"
              >
                <option value="All">All Classifications</option>
                <option value="Residential">Residential (RES)</option>
                <option value="Commercial">Commercial (COMM)</option>
                <option value="Government">Government / Institutional</option>
              </select>
            </div>

            {/* Meter Reader (Multi-Area Assigned) */}
            <div className="bg-slate-950/80 border border-slate-800 rounded-xl p-3 space-y-1">
              <label className="text-[10px] font-black uppercase tracking-wider text-slate-400 block">Meter Reader Officer</label>
              <select
                value={selectedReader}
                onChange={(e) => setSelectedReader(e.target.value)}
                className="w-full bg-slate-900 border border-slate-700 rounded-lg text-white font-bold text-xs p-2 focus:outline-none focus:border-blue-500 cursor-pointer"
              >
                <option value="All">All Meter Readers (Multi-Area)</option>
                {readerNames.map(r => (
                  <option key={r} value={r}>{r}</option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* 2. REPORT CATEGORY SELECTOR TABS */}
        <div className="pt-6 space-y-4">
          {/* PRIMARY REQUIRED REPORTS SECTION */}
          <div>
            <div className="flex items-center space-x-2 mb-2">
              <FileSpreadsheet className="h-3.5 w-3.5 text-blue-400" />
              <label className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                Official Regulatory Reports (Operations & Audits)
              </label>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
              {/* Report 1: Daily Reading Accomplishment */}
              <button
                type="button"
                onClick={() => setReportCategory('daily_accomplishment')}
                className={`p-3.5 rounded-xl text-left font-black transition border cursor-pointer ${
                  reportCategory === 'daily_accomplishment'
                    ? 'bg-blue-600 text-white border-blue-500 shadow-md ring-2 ring-blue-500/30'
                    : 'bg-slate-950/80 text-slate-200 border-slate-800 hover:bg-slate-800 hover:border-slate-700'
                }`}
              >
                <div className="flex items-center justify-between text-[10px] uppercase font-bold opacity-90 mb-1">
                  <span>Report 1</span>
                  <span className={`px-1.5 py-0.5 rounded text-[9px] font-mono ${
                    reportCategory === 'daily_accomplishment'
                      ? 'bg-black/25 text-white'
                      : 'bg-slate-900 text-slate-300 border border-slate-800'
                  }`}>Field Telemetry</span>
                </div>
                <div className="font-black text-sm truncate">
                  Daily Accomplishment
                </div>
                <div className="text-[11px] opacity-80 mt-0.5 truncate">Day-by-day readings & quota completion</div>
              </button>

              {/* Report 2: Unread Meter Report */}
              <button
                type="button"
                onClick={() => setReportCategory('unread_meter')}
                className={`p-3.5 rounded-xl text-left font-black transition border cursor-pointer ${
                  reportCategory === 'unread_meter'
                    ? 'bg-blue-600 text-white border-blue-500 shadow-md ring-2 ring-blue-500/30'
                    : 'bg-slate-950/80 text-slate-200 border-slate-800 hover:bg-slate-800 hover:border-slate-700'
                }`}
              >
                <div className="flex items-center justify-between text-[10px] uppercase font-bold opacity-90 mb-1">
                  <span>Report 2</span>
                  <span className={`px-1.5 py-0.5 rounded text-[9px] font-mono tabular-nums ${
                    reportCategory === 'unread_meter'
                      ? 'bg-black/25 text-white'
                      : 'bg-rose-950/60 text-rose-300 border border-rose-800/60'
                  }`}>{unreadMetersData.totalUnread} Pending</span>
                </div>
                <div className="font-black text-sm truncate">
                  Unread Meter Report
                </div>
                <div className="text-[11px] opacity-80 mt-0.5 truncate">Pending meters, obstacles & est. recovery</div>
              </button>

              {/* Report 3: Consumption Report and Consumption Trend Report */}
              <button
                type="button"
                onClick={() => setReportCategory('consumption_trend')}
                className={`p-3.5 rounded-xl text-left font-black transition border cursor-pointer ${
                  reportCategory === 'consumption_trend'
                    ? 'bg-blue-600 text-white border-blue-500 shadow-md ring-2 ring-blue-500/30'
                    : 'bg-slate-950/80 text-slate-200 border-slate-800 hover:bg-slate-800 hover:border-slate-700'
                }`}
              >
                <div className="flex items-center justify-between text-[10px] uppercase font-bold opacity-90 mb-1">
                  <span>Report 3</span>
                  <span className={`px-1.5 py-0.5 rounded text-[9px] font-mono tabular-nums ${
                    reportCategory === 'consumption_trend'
                      ? 'bg-black/25 text-white'
                      : 'bg-blue-950/60 text-blue-300 border border-blue-800/60'
                  }`}>{consumptionTrendData.currentM3} m³</span>
                </div>
                <div className="font-black text-sm truncate">
                  Consumption & Trend
                </div>
                <div className="text-[11px] opacity-80 mt-0.5 truncate">Volume dynamics, MoM delta & brackets</div>
              </button>

              {/* Report 4: Billing Export or Billing Preparation Report */}
              <button
                type="button"
                onClick={() => setReportCategory('billing_prep')}
                className={`p-3.5 rounded-xl text-left font-black transition border cursor-pointer ${
                  reportCategory === 'billing_prep'
                    ? 'bg-blue-600 text-white border-blue-500 shadow-md ring-2 ring-blue-500/30'
                    : 'bg-slate-950/80 text-slate-200 border-slate-800 hover:bg-slate-800 hover:border-slate-700'
                }`}
              >
                <div className="flex items-center justify-between text-[10px] uppercase font-bold opacity-90 mb-1">
                  <span>Report 4</span>
                  <span className={`px-1.5 py-0.5 rounded text-[9px] font-mono ${
                    reportCategory === 'billing_prep'
                      ? 'bg-black/25 text-white'
                      : 'bg-emerald-950/60 text-emerald-300 border border-emerald-800/60'
                  }`}>CSV / PDF</span>
                </div>
                <div className="font-black text-sm truncate">
                  Billing Export / Prep
                </div>
                <div className="text-[11px] opacity-80 mt-0.5 truncate">Pre-billing ledger, tariffs & export</div>
              </button>
            </div>
          </div>

          {/* ADDITIONAL DIVISIONAL & GENERAL REGISTERS */}
          <div>
            <label className="text-[10px] font-black uppercase tracking-wider text-slate-400 block mb-2">General & Financial Ledgers</label>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-2 text-xs">
              <button
                type="button"
                onClick={() => setReportCategory('consolidated_master')}
                className={`p-2.5 rounded-xl text-left font-black transition border cursor-pointer ${
                  reportCategory === 'consolidated_master'
                    ? 'bg-blue-600 text-white border-blue-500 shadow-md ring-2 ring-blue-500/30'
                    : 'bg-slate-950/80 text-slate-300 border-slate-800 hover:bg-slate-800 hover:border-slate-700'
                }`}
              >
                <div className="text-[9px] uppercase opacity-75">Master</div>
                <div className="font-black truncate">Billing & Collection</div>
              </button>

              <button
                type="button"
                onClick={() => setReportCategory('consumption')}
                className={`p-2.5 rounded-xl text-left font-black transition border cursor-pointer ${
                  reportCategory === 'consumption'
                    ? 'bg-blue-600 text-white border-blue-500 shadow-md ring-2 ring-blue-500/30'
                    : 'bg-slate-950/80 text-slate-300 border-slate-800 hover:bg-slate-800 hover:border-slate-700'
                }`}
              >
                <div className="text-[9px] opacity-75">Summary</div>
                <div className="font-extrabold truncate">Volume by Zone</div>
              </button>

              <button
                type="button"
                onClick={() => setReportCategory('collection')}
                className={`p-2.5 rounded-xl text-left font-black transition border cursor-pointer ${
                  reportCategory === 'collection'
                    ? 'bg-blue-600 text-white border-blue-500 shadow-md ring-2 ring-blue-500/30'
                    : 'bg-slate-950/80 text-slate-300 border-slate-800 hover:bg-slate-800 hover:border-slate-700'
                }`}
              >
                <div className="text-[9px] opacity-75">Ledger</div>
                <div className="font-extrabold truncate">Collections Inflow</div>
              </button>

              <button
                type="button"
                onClick={() => setReportCategory('pending_ar')}
                className={`p-2.5 rounded-xl text-left font-black transition border cursor-pointer ${
                  reportCategory === 'pending_ar'
                    ? 'bg-blue-600 text-white border-blue-500 shadow-md ring-2 ring-blue-500/30'
                    : 'bg-slate-950/80 text-slate-300 border-slate-800 hover:bg-slate-800 hover:border-slate-700'
                }`}
              >
                <div className="text-[9px] opacity-75">AR</div>
                <div className="font-extrabold truncate">Pending Receivables</div>
              </button>

              <button
                type="button"
                onClick={() => setReportCategory('summary_matrix')}
                className={`p-2.5 rounded-xl text-left font-black transition border cursor-pointer ${
                  reportCategory === 'summary_matrix'
                    ? 'bg-blue-600 text-white border-blue-500 shadow-md ring-2 ring-blue-500/30'
                    : 'bg-slate-950/80 text-slate-300 border-slate-800 hover:bg-slate-800 hover:border-slate-700'
                }`}
              >
                <div className="text-[9px] opacity-75">Matrix</div>
                <div className="font-extrabold truncate">Billed vs Collected</div>
              </button>

              <button
                type="button"
                onClick={() => setReportCategory('barangay_performance')}
                className={`p-2.5 rounded-xl text-left font-black transition border cursor-pointer ${
                  reportCategory === 'barangay_performance'
                    ? 'bg-blue-600 text-white border-blue-500 shadow-md ring-2 ring-blue-500/30'
                    : 'bg-slate-950/80 text-slate-300 border-slate-800 hover:bg-slate-800 hover:border-slate-700'
                }`}
              >
                <div className="text-[9px] opacity-75">Zones</div>
                <div className="font-extrabold truncate">Barangay Audit</div>
              </button>

              <button
                type="button"
                onClick={() => setReportCategory('arrears_ledger')}
                className={`p-2.5 rounded-xl text-left font-black transition border cursor-pointer ${
                  reportCategory === 'arrears_ledger'
                    ? 'bg-blue-600 text-white border-blue-500 shadow-md ring-2 ring-blue-500/30'
                    : 'bg-slate-950/80 text-slate-300 border-slate-800 hover:bg-slate-800 hover:border-slate-700'
                }`}
              >
                <div className="text-[9px] opacity-75">Delinquency</div>
                <div className="font-extrabold truncate">Aged Arrears</div>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* 3. EXECUTIVE KPI DASHBOARD SUMMARY (WITH OVERALL AMOUNT & EXPECTED COLLECTED) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 no-print">
        {/* OVERALL AMOUNT (TOTAL BILLED) */}
        <div className="bg-slate-900 border border-slate-800 px-4 py-3.5 rounded-xl flex flex-col justify-between min-w-0">
          <div className="flex items-center justify-between gap-2 min-h-[18px]">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 truncate">
              Overall Amount Billed
            </span>
          </div>
          <div className="text-xl sm:text-[22px] font-bold font-mono tabular-nums tracking-tight leading-none text-white mt-2">
            ₱{aggregatedData.grandTotals.totalBilled.toLocaleString('en-US', { minimumFractionDigits: 2 })}
          </div>
          <div className="text-xs text-slate-400 leading-tight mt-1.5">
            Total Assessed Tariff
          </div>
        </div>

        {/* EXPECTED COLLECTED AMOUNT (TARGET: 95%) */}
        <div className="bg-slate-900 border border-slate-800 px-4 py-3.5 rounded-xl flex flex-col justify-between min-w-0">
          <div className="flex items-center justify-between gap-2 min-h-[18px]">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-amber-400 truncate">
              Expected Collected
            </span>
            <span className="text-[11px] font-mono tabular-nums text-slate-400 shrink-0 whitespace-nowrap">
              95% Target
            </span>
          </div>
          <div className="text-xl sm:text-[22px] font-bold font-mono tabular-nums tracking-tight leading-none text-amber-300 mt-2">
            ₱{Math.round(aggregatedData.grandTotals.totalBilled * 0.95).toLocaleString('en-US', { minimumFractionDigits: 2 })}
          </div>
          <div className="text-xs text-slate-400 leading-tight mt-1.5">
            Target Cash Inflow
          </div>
        </div>

        {/* REALIZED CASH COLLECTIONS */}
        <div className="bg-slate-900 border border-slate-800 px-4 py-3.5 rounded-xl flex flex-col justify-between min-w-0">
          <div className="flex items-center justify-between gap-2 min-h-[18px]">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-emerald-400 truncate">
              Realized Collected
            </span>
          </div>
          <div className="text-xl sm:text-[22px] font-bold font-mono tabular-nums tracking-tight leading-none text-emerald-400 mt-2">
            ₱{aggregatedData.grandTotals.totalCollected.toLocaleString('en-US', { minimumFractionDigits: 2 })}
          </div>
          <div className="text-xs text-slate-400 leading-tight mt-1.5">
            Verified Cashier Settlements
          </div>
        </div>

        {/* COLLECTION REALIZATION RATE */}
        <div className="bg-slate-900 border border-slate-800 px-4 py-3.5 rounded-xl flex flex-col justify-between min-w-0">
          <div className="flex items-center justify-between gap-2 min-h-[18px]">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-cyan-400 truncate">
              Collection Realization
            </span>
          </div>
          <div className="text-xl sm:text-[22px] font-bold font-mono tabular-nums tracking-tight leading-none text-cyan-400 mt-2">
            {aggregatedData.grandTotals.totalBilled > 0
              ? `${((aggregatedData.grandTotals.totalCollected / aggregatedData.grandTotals.totalBilled) * 100).toFixed(1)}%`
              : '100%'}
          </div>
          <div className="text-xs text-slate-400 leading-tight mt-1.5">
            Collection Efficiency
          </div>
        </div>

        {/* TOTAL WATER CONSUMPTION */}
        <div className="bg-slate-900 border border-slate-800 px-4 py-3.5 rounded-xl flex flex-col justify-between min-w-0">
          <div className="flex items-center justify-between gap-2 min-h-[18px]">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-blue-400 truncate">
              Total Volume Consumed
            </span>
          </div>
          <div className="text-xl sm:text-[22px] font-bold font-mono tabular-nums tracking-tight leading-none text-blue-400 mt-2">
            {aggregatedData.grandTotals.totalM3.toLocaleString()}{' '}
            <span className="text-sm font-semibold text-blue-300/80">m³</span>
          </div>
          <div className="text-xs text-slate-400 leading-tight mt-1.5">
            Across {aggregatedData.grandTotals.totalConsumers} accounts
          </div>
        </div>

        {/* UNREAD METERS PENDING */}
        <div className="bg-slate-900 border border-slate-800 px-4 py-3.5 rounded-xl flex flex-col justify-between min-w-0">
          <div className="flex items-center justify-between gap-2 min-h-[18px]">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-rose-400 truncate">
              Unread Meters Pending
            </span>
          </div>
          <div className="text-xl sm:text-[22px] font-bold font-mono tabular-nums tracking-tight leading-none text-rose-400 mt-2">
            {unreadMetersData.totalUnread}
          </div>
          <div className="text-xs text-slate-400 font-mono tabular-nums leading-tight mt-1.5">
            Est: ₱{unreadMetersData.totalEstimatedBilled.toLocaleString('en-US', { minimumFractionDigits: 2 })}
          </div>
        </div>
      </div>

      {/* 4. ACTIVE REPORT PREVIEW HEADER */}
      <div className="bg-slate-900 border border-slate-800 p-5 rounded-2xl flex flex-col xl:flex-row justify-between items-start xl:items-center gap-4 shadow-md no-print">
        <div>
          <div className="flex items-center space-x-2">
            <span className="bg-blue-600 text-white text-[10px] font-black px-2.5 py-0.5 rounded-md uppercase tracking-wider">
              {reportCategory.replace('_', ' ').toUpperCase()}
            </span>
            <span className="text-slate-300 font-mono text-xs font-bold">
              Period: {selectedMonth} {selectedYear} • Cycle: 1st-5th Field Reading
            </span>
          </div>
          <h3 className="text-lg font-black text-white mt-1">{reportTitles[reportCategory].title}</h3>
          <p className="text-xs text-slate-400">{reportTitles[reportCategory].description}</p>
        </div>

        <div className="flex items-center w-full xl:w-auto flex-wrap gap-2.5">
          {/* Billing Prep CSV Export Shortcut */}
          {reportCategory === 'billing_prep' && (
            <button
              type="button"
              onClick={handleExportBillingCSV}
              className="px-3.5 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs uppercase rounded-xl flex items-center space-x-1.5 transition shadow-sm cursor-pointer"
              title="Download CSV file for billing software and Excel"
            >
              <FileDown className="h-4 w-4" />
              <span>Export CSV</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              setPrintScope('single');
              setShowPrintModal(true);
            }}
            className="px-4 py-2.5 bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs uppercase rounded-xl flex items-center space-x-1.5 transition shadow-sm cursor-pointer whitespace-nowrap shrink-0"
          >
            <Printer className="h-4 w-4" />
            <span>Print Selected</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setPrintScope('all');
              setShowPrintModal(true);
            }}
            className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs uppercase rounded-xl flex items-center space-x-1.5 transition shadow-sm cursor-pointer whitespace-nowrap shrink-0"
            title="Print all 11 official reports in one master document"
          >
            <Layers className="h-4 w-4" />
            <span>Print All ({ALL_PRINTABLE_REPORTS.length})</span>
          </button>

          <button
            type="button"
            onClick={handleDownloadPDF}
            disabled={isGeneratingPdf || isGeneratingAllPdf}
            className="px-4 py-2.5 bg-slate-800 hover:bg-slate-700 text-white font-bold text-xs uppercase rounded-xl flex items-center space-x-1.5 transition border border-slate-700 cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Download className="h-4 w-4" />
            <span>{isGeneratingPdf ? 'Generating PDF...' : 'Download PDF'}</span>
          </button>

          <div className="w-full sm:w-72">
            <SmartSearchBar
              variant="dark"
              value={searchQuery}
              onChange={setSearchQuery}
              placeholder="Smart search report rows..."
              id="official-reports-smart-search"
            />
          </div>
        </div>
      </div>

      {/* 5. HIGH-CONTRAST DATA TABLE */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-xl no-print">
        <div className="overflow-x-auto">
          {/* 1. DAILY READING ACCOMPLISHMENT TABLE */}
          {reportCategory === 'daily_accomplishment' && (
            <table className="w-full text-xs text-left border-collapse min-w-[1050px]">
              <thead className="bg-slate-950 text-slate-300 font-extrabold uppercase text-[11px] tracking-wider border-b border-slate-800">
                <tr>
                  <th className="px-4 py-3.5 border-r border-slate-800">Reading Date</th>
                  <th className="px-4 py-3.5 border-r border-slate-800">Meter Reader</th>
                  <th className="px-4 py-3.5 border-r border-slate-800">Covered Routes</th>
                  <th className="px-4 py-3.5 text-center border-r border-slate-800">Target Quota</th>
                  <th className="px-4 py-3.5 text-center border-r border-slate-800">Read Done</th>
                  <th className="px-4 py-3.5 text-center border-r border-slate-800">Accomplishment %</th>
                  <th className="px-4 py-3.5 text-center border-r border-slate-800">Normal / Flagged</th>
                  <th className="px-4 py-3.5 text-right border-r border-slate-800">Volume (m³)</th>
                  <th className="px-4 py-3.5 text-right border-r border-slate-800">Billed Amount (₱)</th>
                  <th className="px-4 py-3.5 text-right border-r border-slate-800">Exp. Collected (₱)</th>
                  <th className="px-4 py-3.5 text-center">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800 text-slate-300">
                {dailyAccomplishmentData.dayList
                  .filter(d =>
                    smartMatch(searchQuery, [
                      d.date,
                      new Date(d.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
                      d.reader,
                      d.routes,
                      d.status,
                      `${d.accomplishmentRate}%`
                    ])
                  )
                  .map((d, idx) => (
                    <tr key={idx} className="hover:bg-slate-900/60 transition">
                      <td className="px-4 py-3 font-mono font-bold text-white border-r border-slate-800">
                        {new Date(d.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                      </td>
                      <td className="px-4 py-3 font-bold text-slate-200 border-r border-slate-800 flex items-center space-x-1.5">
                        <UserCheck className="h-3.5 w-3.5 text-blue-400 shrink-0" />
                        <span>{d.reader}</span>
                      </td>
                      <td className="px-4 py-3 text-slate-300 border-r border-slate-800">
                        {d.routes.join(', ')}
                      </td>
                      <td className="px-4 py-3 text-center font-bold text-slate-400 border-r border-slate-800">
                        {d.targetQuota}
                      </td>
                      <td className="px-4 py-3 text-center font-bold text-emerald-400 border-r border-slate-800">
                        {d.actualRead}
                      </td>
                      <td className="px-4 py-3 text-center border-r border-slate-800">
                        <span className={`px-2 py-0.5 font-mono font-bold text-xs border ${
                          d.accomplishmentRate >= 100 ? 'bg-emerald-950 text-emerald-300 border-emerald-700' :
                          d.accomplishmentRate >= 90 ? 'bg-blue-950 text-blue-300 border-blue-700' :
                          'bg-amber-950 text-amber-300 border-amber-700'
                        }`}>
                          {d.accomplishmentRate}%
                        </span>
                      </td>
                      <td className="px-4 py-3 text-center font-mono text-[11px] border-r border-slate-800">
                        <span className="text-slate-300">{d.normalRead} OK</span>
                        {d.flaggedAnomalies > 0 && (
                          <span className="ml-1 text-rose-400 font-bold">({d.flaggedAnomalies} flagged)</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-black text-blue-400 border-r border-slate-800">
                        {d.totalM3.toLocaleString()} m³
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-bold text-white border-r border-slate-800">
                        ₱{d.totalBilled.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-bold text-amber-300 border-r border-slate-800">
                        ₱{d.expectedCollected.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                      </td>
                      <td className="px-4 py-3 text-center">
                        <span className="px-2 py-0.5 text-[10px] font-bold uppercase bg-slate-900 border border-slate-700 text-slate-300">
                          {d.status}
                        </span>
                      </td>
                    </tr>
                  ))}
              </tbody>
              <tfoot className="bg-slate-900 text-white font-black border-t-2 border-slate-700">
                <tr>
                  <td className="px-4 py-4 uppercase tracking-wider text-amber-400 font-black border-r border-slate-800" colSpan={3}>
                    OVERALL ACCOMPLISHMENT & EXPECTED COLLECTED
                  </td>
                  <td className="px-4 py-4 text-center font-mono font-black text-white border-r border-slate-800">
                    {dailyAccomplishmentData.totalTarget}
                  </td>
                  <td className="px-4 py-4 text-center font-mono font-black text-emerald-400 border-r border-slate-800">
                    {dailyAccomplishmentData.totalAccomplished}
                  </td>
                  <td className="px-4 py-4 text-center font-mono font-black text-amber-400 border-r border-slate-800">
                    {dailyAccomplishmentData.overallRate}%
                  </td>
                  <td className="px-4 py-4 text-center text-slate-400 border-r border-slate-800">
                    -
                  </td>
                  <td className="px-4 py-4 text-right font-mono text-blue-400 text-sm font-black border-r border-slate-800">
                    {dailyAccomplishmentData.totalM3.toLocaleString()} m³
                  </td>
                  <td className="px-4 py-4 text-right font-mono text-white text-sm font-black border-r border-slate-800">
                    ₱{dailyAccomplishmentData.overallBilled.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                  </td>
                  <td className="px-4 py-4 text-right font-mono text-amber-300 text-sm font-black border-r border-slate-800">
                    ₱{dailyAccomplishmentData.overallExpectedCollected.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                  </td>
                  <td className="px-4 py-4 text-center text-emerald-400 font-mono text-xs font-black">
                    {dailyAccomplishmentData.overallRate}% TARGET MET
                  </td>
                </tr>
              </tfoot>
            </table>
          )}

          {/* 2. UNREAD METER REPORT TABLE */}
          {reportCategory === 'unread_meter' && (
            <div>
              {/* Unread Category Subheader Alert */}
              <div className="bg-rose-950/30 border-b border-rose-900/50 p-3.5 flex items-center justify-between flex-wrap gap-2 text-xs">
                <div className="flex items-center space-x-2 text-rose-300">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400" />
                  <span>
                    <strong>{unreadMetersData.totalUnread} Active Meters</strong> currently unread in {selectedMonth} {selectedYear}. Estimated unbilled volume: <strong>{unreadMetersData.totalEstimatedM3.toFixed(1)} m³</strong>.
                  </span>
                </div>
                <div className="text-amber-300 font-mono font-bold">
                  Expected Collections Once Read: ₱{unreadMetersData.totalExpectedCollected.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                </div>
              </div>

              <table className="w-full text-xs text-left border-collapse min-w-[1100px]">
                <thead className="bg-slate-900 text-white font-extrabold uppercase text-[11px] tracking-wider border-b-2 border-slate-800">
                  <tr>
                    <th className="px-4 py-3.5 border-r border-slate-800">Account #</th>
                    <th className="px-4 py-3.5 border-r border-slate-800">Consumer Name</th>
                    <th className="px-4 py-3.5 border-r border-slate-800">Meter Tag #</th>
                    <th className="px-4 py-3.5 border-r border-slate-800">Barangay & Address</th>
                    <th className="px-4 py-3.5 text-center border-r border-slate-800">Classification</th>
                    <th className="px-4 py-3.5 border-r border-slate-800">Assigned Reader</th>
                    <th className="px-4 py-3.5 text-center border-r border-slate-800">Days Pending</th>
                    <th className="px-4 py-3.5 border-r border-slate-800">Field Obstacle / Remarks</th>
                    <th className="px-4 py-3.5 text-right border-r border-slate-800">Est. Usage (m³)</th>
                    <th className="px-4 py-3.5 text-right border-r border-slate-800">Est. Billed (₱)</th>
                    <th className="px-4 py-3.5 text-right border-r border-slate-800">Exp. Collected (₱)</th>
                    <th className="px-4 py-3.5 text-center">Action Required</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800 text-slate-300">
                  {unreadMetersData.unreadList
                    .filter(u =>
                      smartMatch(searchQuery, [
                        u.accountNumber,
                        u.consumerName,
                        u.meterNumber,
                        u.barangay,
                        u.address,
                        u.consumerType,
                        u.assignedReader,
                        u.reasonObstacle,
                        u.actionRequired
                      ])
                    )
                    .map((u, idx) => (
                      <tr key={idx} className="hover:bg-slate-900/60 transition">
                        <td className="px-4 py-3 font-mono font-bold text-blue-400 border-r border-slate-800">{u.accountNumber}</td>
                        <td className="px-4 py-3 font-bold text-white border-r border-slate-800">{u.consumerName}</td>
                        <td className="px-4 py-3 font-mono text-purple-300 border-r border-slate-800">{u.meterNumber}</td>
                        <td className="px-4 py-3 text-slate-300 border-r border-slate-800">
                          <span className="font-bold text-white block">{u.barangay}</span>
                          <span className="text-[11px] text-slate-400 truncate block">{u.address}</span>
                        </td>
                        <td className="px-4 py-3 text-center border-r border-slate-800">
                          <span className={`px-2 py-0.5 text-[10px] font-bold uppercase border ${
                            u.consumerType === 'Commercial' ? 'bg-purple-950 text-purple-300 border-purple-700' : 'bg-blue-950 text-blue-300 border-blue-700'
                          }`}>
                            {u.consumerType}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-slate-300 border-r border-slate-800">{u.assignedReader}</td>
                        <td className="px-4 py-3 text-center font-mono font-bold text-amber-400 border-r border-slate-800">{u.daysPending} days</td>
                        <td className="px-4 py-3 text-rose-300 font-medium border-r border-slate-800">{u.reasonObstacle}</td>
                        <td className="px-4 py-3 text-right font-mono font-bold text-slate-300 border-r border-slate-800">{u.estimatedM3.toFixed(1)} m³</td>
                        <td className="px-4 py-3 text-right font-mono font-bold text-white border-r border-slate-800">₱{u.estimatedBilledAmount.toFixed(2)}</td>
                        <td className="px-4 py-3 text-right font-mono font-bold text-amber-300 border-r border-slate-800">₱{u.expectedCollectedAmount.toFixed(2)}</td>
                        <td className="px-4 py-3 text-center">
                          <span className="px-2 py-0.5 text-[10px] font-black uppercase bg-rose-950 text-rose-300 border border-rose-700">
                            {u.actionRequired}
                          </span>
                        </td>
                      </tr>
                    ))}
                </tbody>
                <tfoot className="bg-slate-900 text-white font-black border-t-2 border-slate-700">
                  <tr>
                    <td className="px-4 py-4 uppercase tracking-wider text-rose-400 font-black border-r border-slate-800" colSpan={4}>
                      TOTAL UNREAD METERS INVENTORY
                    </td>
                    <td className="px-4 py-4 text-center font-black text-amber-400 border-r border-slate-800" colSpan={4}>
                      {unreadMetersData.totalUnread} Uninspected Connections Pending Dispatch
                    </td>
                    <td className="px-4 py-4 text-right font-mono text-blue-400 text-sm font-black border-r border-slate-800">
                      {unreadMetersData.totalEstimatedM3.toFixed(1)} m³
                    </td>
                    <td className="px-4 py-4 text-right font-mono text-white text-sm font-black border-r border-slate-800">
                      ₱{unreadMetersData.totalEstimatedBilled.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                    </td>
                    <td className="px-4 py-4 text-right font-mono text-amber-300 text-sm font-black border-r border-slate-800">
                      ₱{unreadMetersData.totalExpectedCollected.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                    </td>
                    <td className="px-4 py-4 text-center text-rose-400 font-mono text-xs font-black">
                      PRIORITY ACTION
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}

          {/* 3. CONSUMPTION & TREND REPORT TABLE */}
          {reportCategory === 'consumption_trend' && (
            <div>
              {/* MoM Trend Banner & Consumption Brackets */}
              <div className="bg-slate-900 p-4 border-b border-slate-800 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                <div className="bg-slate-950 p-3.5 rounded-xl border border-slate-800 flex flex-col justify-between min-w-0">
                  <span className="text-[10px] uppercase font-semibold tracking-wider text-slate-400 truncate">MoM Volume Trajectory</span>
                  <div className="text-lg font-bold font-mono tabular-nums text-emerald-400 mt-1.5 flex items-center gap-1.5 leading-none">
                    <TrendingUp className="h-4 w-4 shrink-0" />
                    <span>{consumptionTrendData.momLabel}</span>
                  </div>
                  <span className="text-[11px] text-slate-500 mt-1.5">
                    {consumptionTrendData.hasPriorData
                      ? `${consumptionTrendData.momChangeM3 >= 0 ? '+' : ''}${consumptionTrendData.momChangeM3.toLocaleString()} m³ vs prior cycle (${consumptionTrendData.prevMonth1M3.toLocaleString()} m³)`
                      : 'No prior cycle readings recorded yet for comparison'}
                  </span>
                </div>

                <div className="bg-slate-950 p-3.5 rounded-xl border border-slate-800 flex flex-col justify-between min-w-0">
                  <span className="text-[10px] uppercase font-semibold tracking-wider text-slate-400 truncate">Average Household Usage</span>
                  <div className="text-lg font-bold font-mono tabular-nums text-blue-400 mt-1.5 leading-none">
                    {consumptionTrendData.avgPerAccount} m³ / Account
                  </div>
                  <span className="text-[11px] text-slate-500 mt-1.5">Tagoloan residential baseline: 21.5 m³</span>
                </div>

                <div className="bg-slate-950 p-3.5 rounded-xl border border-slate-800 flex flex-col justify-between min-w-0">
                  <span className="text-[10px] uppercase font-semibold tracking-wider text-slate-400 truncate">Lifeline Brackets (1 - 10 m³)</span>
                  <div className="text-lg font-bold font-mono tabular-nums text-amber-300 mt-1.5 leading-none">
                    {consumptionTrendData.lifelinePct}% ({consumptionTrendData.lifelineCount} accts)
                  </div>
                  <span className="text-[11px] text-slate-500 mt-1.5">Qualified for lifeline water subsidies</span>
                </div>

                <div className="bg-slate-950 p-3.5 rounded-xl border border-slate-800 flex flex-col justify-between min-w-0">
                  <span className="text-[10px] uppercase font-semibold tracking-wider text-slate-400 truncate">Expected Revenue from Volume</span>
                  <div className="text-lg font-bold font-mono tabular-nums text-white mt-1.5 leading-none">
                    ₱{consumptionTrendData.expectedCollected.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                  </div>
                  <span className="text-[11px] text-emerald-400 font-medium mt-1.5">95% Collection Realization</span>
                </div>
              </div>

              <table className="w-full text-xs text-left border-collapse min-w-[950px]">
                <thead className="bg-slate-950 text-slate-300 font-extrabold uppercase text-[11px] tracking-wider border-b border-slate-800">
                  <tr>
                    <th className="px-5 py-3.5 border-r border-slate-800 min-w-[180px]">Barangay / Area</th>
                    <th className="px-5 py-3.5 text-right border-r border-slate-800">Residential (m³)</th>
                    <th className="px-5 py-3.5 text-right border-r border-slate-800">Commercial (m³)</th>
                    <th className="px-5 py-3.5 text-right border-r border-slate-800">Government (m³)</th>
                    <th className="px-5 py-3.5 text-right border-r border-slate-800">Total Volume (m³)</th>
                    <th className="px-5 py-3.5 text-center border-r border-slate-800">Active Accounts</th>
                    <th className="px-5 py-3.5 text-right border-r border-slate-800">Avg. m³ / Acct</th>
                    <th className="px-5 py-3.5 text-center border-r border-slate-800">MoM Trend</th>
                    <th className="px-5 py-3.5 text-right border-r border-slate-800">Billed (₱)</th>
                    <th className="px-5 py-3.5 text-right">Exp. Collected (₱)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800 text-slate-300">
                  {aggregatedData.barangayList
                    .filter(b => smartMatch(searchQuery, [b.barangay, b.assignedReader, b.readingSchedule]))
                    .map((b, idx) => {
                      const avg = b.totalConsumers > 0 ? (b.totalM3 / b.totalConsumers).toFixed(1) : '0.0';
                      const exp = Math.round(b.totalBilled * 0.95);
                      return (
                        <tr key={idx} className="hover:bg-slate-900/60 transition">
                          <td className="px-5 py-3 font-bold text-white border-r border-slate-800 flex items-center space-x-1.5">
                            <MapPin className="h-3.5 w-3.5 text-blue-400 shrink-0" />
                            <span>{b.barangay}</span>
                          </td>
                          <td className="px-5 py-3 text-right font-mono font-bold text-slate-300 border-r border-slate-800">{b.residentialM3.toLocaleString()} m³</td>
                          <td className="px-5 py-3 text-right font-mono font-bold text-slate-300 border-r border-slate-800">{b.commercialM3.toLocaleString()} m³</td>
                          <td className="px-5 py-3 text-right font-mono font-bold text-slate-300 border-r border-slate-800">{b.governmentM3.toLocaleString()} m³</td>
                          <td className="px-5 py-3 text-right font-mono font-black text-blue-400 text-sm border-r border-slate-800">{b.totalM3.toLocaleString()} m³</td>
                          <td className="px-5 py-3 text-center font-bold text-slate-200 border-r border-slate-800">{b.totalConsumers}</td>
                          <td className="px-5 py-3 text-right font-mono text-slate-400 border-r border-slate-800">{avg} m³</td>
                          <td className="px-5 py-3 text-center border-r border-slate-800">
                            <span className="px-2 py-0.5 font-mono text-[10px] font-bold bg-emerald-950 text-emerald-300 border border-emerald-700">
                              {consumptionTrendData.barangayTrendMap[b.barangay]?.label || 'Baseline Cycle'}
                            </span>
                          </td>
                          <td className="px-5 py-3 text-right font-mono font-bold text-white border-r border-slate-800">₱{b.totalBilled.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
                          <td className="px-5 py-3 text-right font-mono font-bold text-amber-300">₱{exp.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
                        </tr>
                      );
                    })}
                </tbody>
                <tfoot className="bg-slate-900 text-white font-black border-t-2 border-slate-700">
                  <tr>
                    <td className="px-5 py-4 uppercase tracking-wider text-amber-400 font-black border-r border-slate-800">
                      TOTAL DISTRICT CONSUMPTION & TREND
                    </td>
                    <td className="px-5 py-4 text-right font-mono text-sm font-bold text-slate-200 border-r border-slate-800">
                      {aggregatedData.grandTotals.residentialM3.toLocaleString()} m³
                    </td>
                    <td className="px-5 py-4 text-right font-mono text-sm font-bold text-slate-200 border-r border-slate-800">
                      {aggregatedData.grandTotals.commercialM3.toLocaleString()} m³
                    </td>
                    <td className="px-5 py-4 text-right font-mono text-sm font-bold text-slate-200 border-r border-slate-800">
                      {aggregatedData.grandTotals.governmentM3.toLocaleString()} m³
                    </td>
                    <td className="px-5 py-4 text-right font-mono text-blue-400 text-base font-black border-r border-slate-800">
                      {aggregatedData.grandTotals.totalM3.toLocaleString()} m³
                    </td>
                    <td className="px-5 py-4 text-center font-black text-sm text-white border-r border-slate-800">
                      {aggregatedData.grandTotals.totalConsumers.toLocaleString()} Accounts
                    </td>
                    <td className="px-5 py-4 text-right font-mono text-amber-400 text-sm font-black border-r border-slate-800">
                      {(aggregatedData.grandTotals.totalM3 / Math.max(1, aggregatedData.grandTotals.totalConsumers)).toFixed(1)} m³
                    </td>
                    <td className="px-5 py-4 text-center font-mono text-emerald-300 font-black border-r border-slate-800">
                      {consumptionTrendData.momLabel}
                    </td>
                    <td className="px-5 py-4 text-right font-mono text-white text-sm font-black border-r border-slate-800">
                      ₱{aggregatedData.grandTotals.totalBilled.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                    </td>
                    <td className="px-5 py-4 text-right font-mono text-amber-300 text-sm font-black">
                      ₱{Math.round(aggregatedData.grandTotals.totalBilled * 0.95).toLocaleString('en-US', { minimumFractionDigits: 2 })}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}

          {/* 4. BILLING PREPARATION & BILLING EXPORT TABLE */}
          {reportCategory === 'billing_prep' && (
            <div>
              {/* Billing Preparation Financial Overview */}
              <div className="bg-slate-900/90 p-4 border-b border-slate-800 flex flex-wrap items-center justify-between gap-4 text-xs">
                <div className="flex items-center space-x-6">
                  <div>
                    <span className="text-[10px] font-bold text-slate-400 uppercase block">Current Cycle Assessed</span>
                    <span className="text-lg font-black font-mono text-white">
                      ₱{billingPrepData.totalCurrentBilled.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] font-bold text-slate-400 uppercase block">Prior Arrears Carried</span>
                    <span className="text-lg font-black font-mono text-rose-400">
                      ₱{billingPrepData.totalPriorArrears.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] font-bold text-slate-400 uppercase block">Gross Preparation Value</span>
                    <span className="text-lg font-black font-mono text-blue-400">
                      ₱{billingPrepData.grossTotalPayable.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] font-bold text-amber-400 uppercase block">Expected Collected (95% Target)</span>
                    <span className="text-lg font-black font-mono text-amber-300">
                      ₱{billingPrepData.expectedCollectedAmount.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                    </span>
                  </div>
                </div>

                <div className="flex items-center space-x-2">
                  <button
                    type="button"
                    onClick={handleExportBillingCSV}
                    className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs uppercase rounded flex items-center space-x-1.5 transition shadow-sm cursor-pointer"
                  >
                    <FileDown className="h-4 w-4" />
                    <span>Export Billing Manifest (.CSV)</span>
                  </button>
                </div>
              </div>

              <table className="w-full text-xs text-left border-collapse min-w-[1250px]">
                <thead className="bg-slate-900 text-white font-extrabold uppercase text-[11px] tracking-wider border-b-2 border-slate-800">
                  <tr>
                    <th className="px-3 py-3.5 border-r border-slate-800 text-center">#</th>
                    <th className="px-4 py-3.5 border-r border-slate-800">Account #</th>
                    <th className="px-4 py-3.5 border-r border-slate-800">Consumer Name</th>
                    <th className="px-4 py-3.5 border-r border-slate-800">Meter Tag #</th>
                    <th className="px-4 py-3.5 border-r border-slate-800">Barangay</th>
                    <th className="px-3 py-3.5 text-center border-r border-slate-800">Class</th>
                    <th className="px-3 py-3.5 text-right border-r border-slate-800">Prev Dial</th>
                    <th className="px-3 py-3.5 text-right border-r border-slate-800">Curr Dial</th>
                    <th className="px-3 py-3.5 text-right border-r border-slate-800">Usage (m³)</th>
                    <th className="px-3 py-3.5 text-right border-r border-slate-800">Base Chg</th>
                    <th className="px-3 py-3.5 text-right border-r border-slate-800">Commodity</th>
                    <th className="px-3 py-3.5 text-right border-r border-slate-800">2% Mandate</th>
                    <th className="px-4 py-3.5 text-right border-r border-slate-800">Current Billed (₱)</th>
                    <th className="px-3 py-3.5 text-right border-r border-slate-800">Arrears (₱)</th>
                    <th className="px-4 py-3.5 text-right border-r border-slate-800">Total Payable (₱)</th>
                    <th className="px-3 py-3.5 text-center">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800 text-slate-300">
                  {billingPrepData.list
                    .filter(b =>
                      smartMatch(searchQuery, [
                        b.accountNumber,
                        b.consumerName,
                        b.meterNumber,
                        b.barangay,
                        b.sitio,
                        b.rateClass,
                        formatOdometerReading(b.previousReading),
                        formatOdometerReading(b.currentReading),
                        b.status
                      ])
                    )
                    .map((b) => (
                      <tr key={b.itemNo} className="hover:bg-slate-900/60 transition">
                        <td className="px-3 py-3 text-center font-mono text-slate-400 border-r border-slate-800">{b.itemNo}</td>
                        <td className="px-4 py-3 font-mono font-bold text-blue-400 border-r border-slate-800">{b.accountNumber}</td>
                        <td className="px-4 py-3 font-bold text-white border-r border-slate-800">{b.consumerName}</td>
                        <td className="px-4 py-3 font-mono text-purple-300 border-r border-slate-800">{b.meterNumber}</td>
                        <td className="px-4 py-3 text-slate-300 border-r border-slate-800">{b.barangay}</td>
                        <td className="px-3 py-3 text-center border-r border-slate-800">
                          <span className={`px-2 py-0.5 text-[9px] font-bold uppercase border ${
                            b.rateClass === 'Commercial' ? 'bg-purple-950 text-purple-300 border-purple-700' : 'bg-blue-950 text-blue-300 border-blue-700'
                          }`}>
                            {b.rateClass.slice(0, 3)}
                          </span>
                        </td>
                        <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-400 border-r border-slate-800">{formatOdometerReading(b.previousReading)}</td>
                        <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-200 border-r border-slate-800">{formatOdometerReading(b.currentReading)}</td>
                        <td className="px-3 py-3 text-right font-mono font-black text-blue-400 border-r border-slate-800">{b.consumption} m³</td>
                        <td className="px-3 py-3 text-right font-mono text-slate-400 border-r border-slate-800">₱{b.baseCharge.toFixed(2)}</td>
                        <td className="px-3 py-3 text-right font-mono text-slate-400 border-r border-slate-800">₱{b.commodityCharge.toFixed(2)}</td>
                        <td className="px-3 py-3 text-right font-mono text-slate-400 border-r border-slate-800">₱{b.franchiseFee.toFixed(2)}</td>
                        <td className="px-4 py-3 text-right font-mono font-bold text-white border-r border-slate-800">₱{b.currentBilled.toFixed(2)}</td>
                        <td className="px-3 py-3 text-right font-mono font-bold text-rose-400 border-r border-slate-800">
                          {b.priorArrears > 0 ? `₱${b.priorArrears.toFixed(2)}` : '-'}
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-black text-amber-300 border-r border-slate-800">₱{b.netPayable.toFixed(2)}</td>
                        <td className="px-3 py-3 text-center">
                          <span className="px-2 py-0.5 text-[9px] font-bold uppercase bg-emerald-950 text-emerald-300 border border-emerald-700">
                            {b.status}
                          </span>
                        </td>
                      </tr>
                    ))}
                </tbody>
                <tfoot className="bg-slate-900 text-white font-black border-t-2 border-slate-700">
                  <tr>
                    <td className="px-4 py-4 uppercase tracking-wider text-amber-400 font-black border-r border-slate-800" colSpan={5}>
                      BILLING PREPARATION GRAND TOTALS
                    </td>
                    <td className="px-3 py-4 text-center text-slate-400 border-r border-slate-800" colSpan={3}>
                      {billingPrepData.totalAccounts} Accounts Ready
                    </td>
                    <td className="px-3 py-4 text-right font-mono text-blue-400 text-sm font-black border-r border-slate-800">
                      {aggregatedData.grandTotals.totalM3.toLocaleString()} m³
                    </td>
                    <td className="px-3 py-4 text-center text-slate-400 border-r border-slate-800" colSpan={3}>
                      Rates Applied
                    </td>
                    <td className="px-4 py-4 text-right font-mono text-white text-sm font-black border-r border-slate-800">
                      ₱{billingPrepData.totalCurrentBilled.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                    </td>
                    <td className="px-3 py-4 text-right font-mono text-rose-400 text-sm font-black border-r border-slate-800">
                      ₱{billingPrepData.totalPriorArrears.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                    </td>
                    <td className="px-4 py-4 text-right font-mono text-amber-300 text-base font-black border-r border-slate-800">
                      ₱{billingPrepData.grossTotalPayable.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                    </td>
                    <td className="px-3 py-4 text-center text-emerald-400 font-mono text-xs font-black">
                      EXP: ₱{billingPrepData.expectedCollectedAmount.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}

          {/* MASTER CONSOLIDATED REPORT TABLE */}
          {reportCategory === 'consolidated_master' && (
            <table className="w-full text-xs text-left border-collapse min-w-[950px]">
              <thead className="bg-slate-900 text-white font-extrabold uppercase text-[11px] tracking-wider border-b-2 border-slate-800">
                <tr>
                  <th className="px-4 py-3.5 border-r border-slate-800">Zone / Barangay</th>
                  <th className="px-4 py-3.5 border-r border-slate-800">Reading Schedule</th>
                  <th className="px-4 py-3.5 border-r border-slate-800">Assigned Reader</th>
                  <th className="px-4 py-3.5 text-center border-r border-slate-800">Accounts</th>
                  <th className="px-4 py-3.5 text-right border-r border-slate-800">Volume (m³)</th>
                  <th className="px-4 py-3.5 text-right border-r border-slate-800">Total Billed (₱)</th>
                  <th className="px-4 py-3.5 text-right border-r border-slate-800">Collected (₱)</th>
                  <th className="px-4 py-3.5 text-right border-r border-slate-800">Pending AR (₱)</th>
                  <th className="px-4 py-3.5 text-center">Collection Rate</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800 text-slate-300">
                {aggregatedData.barangayList
                  .filter(b => smartMatch(searchQuery, [b.barangay, b.assignedReader, b.readingSchedule]))
                  .map((b, idx) => {
                    const rate = b.totalBilled > 0 ? ((b.totalCollected / b.totalBilled) * 100).toFixed(1) : '100.0';
                    return (
                      <tr key={idx} className="hover:bg-slate-900/60 transition">
                        <td className="px-4 py-3 font-bold text-white border-r border-slate-800 flex items-center space-x-1.5">
                          <MapPin className="h-3.5 w-3.5 text-blue-400 shrink-0" />
                          <span>{b.barangay}</span>
                        </td>
                        <td className="px-4 py-3 font-mono text-[11px] text-slate-400 border-r border-slate-800">{b.readingSchedule}</td>
                        <td className="px-4 py-3 font-bold text-slate-200 border-r border-slate-800 flex items-center space-x-1.5">
                          <UserCheck className="h-3.5 w-3.5 text-blue-400 shrink-0" />
                          <span>{b.assignedReader}</span>
                        </td>
                        <td className="px-4 py-3 text-center font-bold text-slate-300 border-r border-slate-800">{b.totalConsumers}</td>
                        <td className="px-4 py-3 text-right font-mono font-black text-blue-400 border-r border-slate-800">{b.totalM3.toLocaleString()} m³</td>
                        <td className="px-4 py-3 text-right font-mono font-bold text-white border-r border-slate-800">₱{b.totalBilled.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
                        <td className="px-4 py-3 text-right font-mono font-bold text-emerald-400 border-r border-slate-800">₱{b.totalCollected.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
                        <td className="px-4 py-3 text-right font-mono font-bold text-rose-400 border-r border-slate-800">₱{b.totalPending.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
                        <td className="px-4 py-3 text-center">
                          <span className={`px-2 py-0.5 font-mono font-bold text-xs border ${
                            Number(rate) >= 90 ? 'bg-emerald-950 text-emerald-300 border-emerald-700' :
                            Number(rate) >= 70 ? 'bg-amber-950 text-amber-300 border-amber-700' :
                            'bg-rose-950 text-rose-300 border-rose-700'
                          }`}>
                            {rate}%
                          </span>
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
              <tfoot className="bg-slate-900 text-white font-black border-t-2 border-slate-700">
                <tr>
                  <td className="px-4 py-4 uppercase tracking-wider text-amber-400 font-black border-r border-slate-800">
                    GRAND TOTAL DISTRICT CONSOLIDATION
                  </td>
                  <td className="px-4 py-4 text-xs font-mono text-slate-400 border-r border-slate-800">Monthly Schedule ({selectedMonth})</td>
                  <td className="px-4 py-4 text-xs font-bold text-slate-300 border-r border-slate-800">ALL FIELD READERS</td>
                  <td className="px-4 py-4 text-center font-black text-sm text-white border-r border-slate-800">{aggregatedData.grandTotals.totalConsumers.toLocaleString()}</td>
                  <td className="px-4 py-4 text-right font-mono text-blue-400 text-sm font-black border-r border-slate-800">{aggregatedData.grandTotals.totalM3.toLocaleString()} m³</td>
                  <td className="px-4 py-4 text-right font-mono text-white text-sm font-black border-r border-slate-800">₱{aggregatedData.grandTotals.totalBilled.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
                  <td className="px-4 py-4 text-right font-mono text-emerald-400 text-sm font-black border-r border-slate-800">₱{aggregatedData.grandTotals.totalCollected.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
                  <td className="px-4 py-4 text-right font-mono text-rose-400 text-sm font-black border-r border-slate-800">₱{aggregatedData.grandTotals.totalPending.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
                  <td className="px-4 py-4 text-center text-amber-400 font-mono text-sm font-black">
                    {aggregatedData.grandTotals.totalBilled > 0
                      ? `${((aggregatedData.grandTotals.totalCollected / aggregatedData.grandTotals.totalBilled) * 100).toFixed(1)}%`
                      : '100%'}
                  </td>
                </tr>
              </tfoot>
            </table>
          )}

          {/* A. MONTHLY WATER CONSUMPTION REPORT TABLE */}
          {reportCategory === 'consumption' && (
            <table className="w-full text-xs text-left border-collapse min-w-[850px]">
              <thead className="bg-slate-900 text-white font-extrabold uppercase text-[11px] tracking-wider border-b-2 border-slate-800">
                <tr>
                  <th className="px-5 py-3.5 border-r border-slate-800 min-w-[180px]">Barangay / Area</th>
                  <th className="px-5 py-3.5 text-right border-r border-slate-800">Residential (m³)</th>
                  <th className="px-5 py-3.5 text-right border-r border-slate-800">Commercial (m³)</th>
                  <th className="px-5 py-3.5 text-right border-r border-slate-800">Government (m³)</th>
                  <th className="px-5 py-3.5 text-center border-r border-slate-800">Total Consumers</th>
                  <th className="px-5 py-3.5 text-right border-r border-slate-800">Total Consumption (m³)</th>
                  <th className="px-5 py-3.5 text-right">Avg. m³ / Account</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800 text-slate-300">
                {aggregatedData.barangayList
                  .filter(b => smartMatch(searchQuery, [b.barangay, b.assignedReader, b.readingSchedule]))
                  .map((b, idx) => {
                    const avg = b.totalConsumers > 0 ? (b.totalM3 / b.totalConsumers).toFixed(1) : '0.0';
                    return (
                      <tr key={idx} className="hover:bg-slate-900/60 transition">
                        <td className="px-5 py-3 font-bold text-white border-r border-slate-800 flex items-center space-x-1.5">
                          <MapPin className="h-3.5 w-3.5 text-blue-400 shrink-0" />
                          <span>{b.barangay}</span>
                        </td>
                        <td className="px-5 py-3 text-right font-mono font-bold text-slate-300 border-r border-slate-800">{b.residentialM3.toLocaleString()} m³</td>
                        <td className="px-5 py-3 text-right font-mono font-bold text-slate-300 border-r border-slate-800">{b.commercialM3.toLocaleString()} m³</td>
                        <td className="px-5 py-3 text-right font-mono font-bold text-slate-300 border-r border-slate-800">{b.governmentM3.toLocaleString()} m³</td>
                        <td className="px-5 py-3 text-center font-bold text-slate-200 border-r border-slate-800">{b.totalConsumers.toLocaleString()}</td>
                        <td className="px-5 py-3 text-right font-mono font-black text-blue-400 text-sm border-r border-slate-800">{b.totalM3.toLocaleString()} m³</td>
                        <td className="px-5 py-3 text-right font-mono text-slate-400">{avg} m³</td>
                      </tr>
                    );
                  })}
              </tbody>
              {/* CLEAR, PROMINENT, HIGH-CONTRAST GRAND TOTAL ROW */}
              <tfoot className="bg-slate-900 text-white font-black border-t-2 border-slate-700">
                <tr>
                  <td className="px-5 py-4 uppercase tracking-wider text-amber-400 font-black border-r border-slate-800">
                    TOTAL DISTRICT CONSUMPTION
                  </td>
                  <td className="px-5 py-4 text-right font-mono text-sm font-bold text-slate-200 border-r border-slate-800">
                    {aggregatedData.grandTotals.residentialM3.toLocaleString()} m³
                  </td>
                  <td className="px-5 py-4 text-right font-mono text-sm font-bold text-slate-200 border-r border-slate-800">
                    {aggregatedData.grandTotals.commercialM3.toLocaleString()} m³
                  </td>
                  <td className="px-5 py-4 text-right font-mono text-sm font-bold text-slate-200 border-r border-slate-800">
                    {aggregatedData.grandTotals.governmentM3.toLocaleString()} m³
                  </td>
                  <td className="px-5 py-4 text-center font-black text-sm text-white border-r border-slate-800">
                    {aggregatedData.grandTotals.totalConsumers.toLocaleString()} Accounts
                  </td>
                  <td className="px-5 py-4 text-right font-mono text-blue-400 text-base font-black border-r border-slate-800">
                    {aggregatedData.grandTotals.totalM3.toLocaleString()} m³
                  </td>
                  <td className="px-5 py-4 text-right font-mono text-amber-400 text-sm font-black">
                    {(aggregatedData.grandTotals.totalM3 / Math.max(1, aggregatedData.grandTotals.totalConsumers)).toFixed(1)} m³ / acct
                  </td>
                </tr>
              </tfoot>
            </table>
          )}

          {/* E. WATER BILLING & COLLECTION MATRIX TABLE */}
          {reportCategory === 'summary_matrix' && (
            <table className="w-full text-xs text-left border-collapse min-w-[850px]">
              <thead className="bg-slate-900 text-white font-extrabold uppercase text-[11px] tracking-wider border-b-2 border-slate-800">
                <tr>
                  <th className="px-5 py-3.5 border-r border-slate-800">Barangay / Area</th>
                  <th className="px-5 py-3.5 text-right border-r border-slate-800">Total Billed (PHP)</th>
                  <th className="px-5 py-3.5 text-right border-r border-slate-800">Total Collected (PHP)</th>
                  <th className="px-5 py-3.5 text-right border-r border-slate-800">Pending Collection (PHP)</th>
                  <th className="px-5 py-3.5 text-right border-r border-slate-800">Arrears (PHP)</th>
                  <th className="px-5 py-3.5 text-center">Collection Rate</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800 text-slate-300">
                {aggregatedData.barangayList
                  .filter(b => smartMatch(searchQuery, [b.barangay, b.assignedReader, b.readingSchedule]))
                  .map((b, idx) => {
                    const rate = b.totalBilled > 0 ? ((b.totalCollected / b.totalBilled) * 100).toFixed(1) : '100.0';
                    return (
                      <tr key={idx} className="hover:bg-slate-900/60 transition">
                        <td className="px-5 py-3 font-bold text-white border-r border-slate-800 flex items-center space-x-1.5">
                          <MapPin className="h-3.5 w-3.5 text-blue-400 shrink-0" />
                          <span>{b.barangay}</span>
                        </td>
                        <td className="px-5 py-3 text-right font-mono font-bold text-white border-r border-slate-800">₱{b.totalBilled.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
                        <td className="px-5 py-3 text-right font-mono font-bold text-emerald-400 border-r border-slate-800">₱{b.totalCollected.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
                        <td className="px-5 py-3 text-right font-mono font-bold text-rose-400 border-r border-slate-800">₱{b.totalPending.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
                        <td className="px-5 py-3 text-right font-mono text-slate-400 border-r border-slate-800">₱{b.arrears.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
                        <td className="px-5 py-3 text-center">
                          <span className={`px-2.5 py-0.5 font-mono font-bold text-xs border ${
                            Number(rate) >= 90 ? 'bg-emerald-950 text-emerald-300 border-emerald-700' :
                            Number(rate) >= 70 ? 'bg-amber-950 text-amber-300 border-amber-700' :
                            'bg-rose-950 text-rose-300 border-rose-700'
                          }`}>
                            {rate}%
                          </span>
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
              <tfoot className="bg-slate-900 text-white font-black border-t-2 border-slate-700">
                <tr>
                  <td className="px-5 py-4 uppercase tracking-wider text-amber-400 font-black border-r border-slate-800">TOTAL DISTRICT FINANCIALS</td>
                  <td className="px-5 py-4 text-right font-mono text-white text-sm font-black border-r border-slate-800">₱{aggregatedData.grandTotals.totalBilled.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
                  <td className="px-5 py-4 text-right font-mono text-emerald-400 text-sm font-black border-r border-slate-800">₱{aggregatedData.grandTotals.totalCollected.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
                  <td className="px-5 py-4 text-right font-mono text-rose-400 text-sm font-black border-r border-slate-800">₱{aggregatedData.grandTotals.totalPending.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
                  <td className="px-5 py-4 text-right font-mono text-slate-300 text-sm font-black border-r border-slate-800">₱{aggregatedData.grandTotals.arrears.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
                  <td className="px-5 py-4 text-center text-amber-400 font-mono text-sm font-black">
                    {aggregatedData.grandTotals.totalBilled > 0
                      ? `${((aggregatedData.grandTotals.totalCollected / aggregatedData.grandTotals.totalBilled) * 100).toFixed(1)}%`
                      : '100%'}
                  </td>
                </tr>
              </tfoot>
            </table>
          )}

          {/* H. METER READER MULTI-BARANGAY PERFORMANCE TABLE */}
          {reportCategory === 'meter_reader_perf' && (
            <table className="w-full text-xs text-left border-collapse min-w-[850px]">
              <thead className="bg-slate-900 text-white font-extrabold uppercase text-[11px] tracking-wider border-b-2 border-slate-800">
                <tr>
                  <th className="px-5 py-3.5 border-r border-slate-800">Meter Reader Officer</th>
                  <th className="px-5 py-3.5 border-r border-slate-800">Assigned Coverage Areas</th>
                  <th className="px-5 py-3.5 border-r border-slate-800">Reading Schedule</th>
                  <th className="px-5 py-3.5 text-center border-r border-slate-800">Assigned Accounts</th>
                  <th className="px-5 py-3.5 text-center border-r border-slate-800">Read Completed</th>
                  <th className="px-5 py-3.5 text-center border-r border-slate-800">Pending Meters</th>
                  <th className="px-5 py-3.5 text-right border-r border-slate-800">Volume Read (m³)</th>
                  <th className="px-5 py-3.5 text-center">Completion Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800 text-slate-300">
                {readerPerformance
                  .filter(r => smartMatch(searchQuery, [r.name, r.assignedAreas, r.readingSchedule, r.status]))
                  .map((r, idx) => (
                  <tr key={idx} className="hover:bg-slate-900/60 transition">
                    <td className="px-5 py-3.5 font-black text-white border-r border-slate-800 flex items-center space-x-2">
                      <UserCheck className="h-4 w-4 text-blue-400 shrink-0" />
                      <span>{r.name}</span>
                    </td>
                    <td className="px-5 py-3.5 border-r border-slate-800">
                      <div className="flex flex-wrap gap-1">
                        {r.assignedAreas.map((area, aIdx) => (
                          <span key={aIdx} className="bg-blue-950 text-blue-300 border border-blue-700 px-2 py-0.5 text-[10px] font-bold">
                            {area}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="px-5 py-3.5 font-mono text-[11px] text-slate-400 border-r border-slate-800">{r.readingSchedule}</td>
                    <td className="px-5 py-3.5 text-center font-mono font-bold text-slate-300 border-r border-slate-800">{r.totalAssigned}</td>
                    <td className="px-5 py-3.5 text-center font-mono font-black text-emerald-400 border-r border-slate-800">{r.totalRead}</td>
                    <td className="px-5 py-3.5 text-center font-mono font-bold text-rose-400 border-r border-slate-800">{r.pendingRead}</td>
                    <td className="px-5 py-3.5 text-right font-mono font-black text-blue-400 border-r border-slate-800">{r.totalM3.toLocaleString()} m³</td>
                    <td className="px-5 py-3.5 text-center">
                      <span className="bg-emerald-950 text-emerald-300 border border-emerald-700 font-bold px-2 py-0.5 text-xs">
                        {r.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {/* ITEMIZED LEDGERS (Billing / Collection / AR / Abnormal / Delinquency) */}
          {(reportCategory === 'billing' || reportCategory === 'collection' || reportCategory === 'pending_ar' || reportCategory === 'barangay_performance' || reportCategory === 'reading_status' || reportCategory === 'abnormal_consumption' || reportCategory === 'arrears_ledger') && (
            <table className="w-full text-xs text-left border-collapse min-w-[900px]">
              <thead className="bg-slate-900 text-white font-extrabold uppercase text-[11px] tracking-wider border-b-2 border-slate-800">
                <tr>
                  <th className="px-4 py-3.5 border-r border-slate-800">Account #</th>
                  <th className="px-4 py-3.5 border-r border-slate-800">Consumer Name</th>
                  <th className="px-4 py-3.5 border-r border-slate-800">Barangay Zone</th>
                  <th className="px-4 py-3.5 border-r border-slate-800">Classification</th>
                  <th className="px-4 py-3.5 text-right border-r border-slate-800">Usage (m³)</th>
                  <th className="px-4 py-3.5 text-right border-r border-slate-800">Billed Amount</th>
                  <th className="px-4 py-3.5 text-right border-r border-slate-800">Paid Amount</th>
                  <th className="px-4 py-3.5 text-right border-r border-slate-800">Pending Balance</th>
                  <th className="px-4 py-3.5 text-center">Payment Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800 text-slate-300">
                {(() => {
                  let flatList: any[] = [];
                  aggregatedData.barangayList.forEach(b => {
                    b.accounts.forEach(a => {
                      flatList.push({ ...a, barangay: b.barangay });
                    });
                  });

                  if (reportCategory === 'abnormal_consumption') {
                    flatList = flatList.filter(a => a.isAbnormal);
                  } else if (reportCategory === 'pending_ar' || reportCategory === 'arrears_ledger') {
                    flatList = flatList.filter(a => a.pendingAmount > 0 || a.paymentStatus !== 'paid');
                  } else if (reportCategory === 'collection') {
                    flatList = flatList.filter(a => a.paymentStatus === 'paid' || a.paidAmount > 0);
                  }

                  if (searchQuery.trim()) {
                    flatList = flatList.filter(a =>
                      smartMatch(searchQuery, [
                        a.accountNumber,
                        a.consumerName,
                        a.meterNumber,
                        a.barangay,
                        a.type,
                        a.paymentStatus,
                        a.reader,
                        `${a.consumption} m3`,
                        a.billedAmount?.toFixed?.(2)
                      ])
                    );
                  }

                  if (flatList.length === 0) {
                    return (
                      <tr>
                        <td colSpan={9} className="px-6 py-12 text-center text-slate-400">
                          <p className="font-bold text-slate-300">No records found matching the active filter criteria.</p>
                          <p className="text-xs text-slate-500">Adjust your Year, Month, Barangay, or Classification filters above.</p>
                        </td>
                      </tr>
                    );
                  }

                  return flatList.map((a, idx) => (
                    <tr key={idx} className="hover:bg-slate-900/60 transition">
                      <td className="px-4 py-3 font-mono font-bold text-blue-400 border-r border-slate-800">{a.accountNumber}</td>
                      <td className="px-4 py-3 font-bold text-white border-r border-slate-800">{a.consumerName}</td>
                      <td className="px-4 py-3 text-slate-300 font-medium border-r border-slate-800">{a.barangay}</td>
                      <td className="px-4 py-3 border-r border-slate-800">
                        <span className={`px-2 py-0.5 text-[10px] font-black uppercase border ${
                          a.type === 'Commercial' ? 'bg-purple-950 text-purple-300 border-purple-700' : 'bg-blue-950 text-blue-300 border-blue-700'
                        }`}>
                          {a.type}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-bold text-white border-r border-slate-800">{a.consumption} m³</td>
                      <td className="px-4 py-3 text-right font-mono font-black text-white border-r border-slate-800">₱{a.billedAmount.toFixed(2)}</td>
                      <td className="px-4 py-3 text-right font-mono font-black text-emerald-400 border-r border-slate-800">₱{a.paidAmount.toFixed(2)}</td>
                      <td className="px-4 py-3 text-right font-mono font-black text-rose-400 border-r border-slate-800">₱{a.pendingAmount.toFixed(2)}</td>
                      <td className="px-4 py-3 text-center">
                        <span className={`px-2 py-0.5 text-[10px] font-black uppercase border ${
                          a.paymentStatus === 'paid' ? 'bg-emerald-950 text-emerald-300 border-emerald-700' : 'bg-amber-950 text-amber-300 border-amber-700'
                        }`}>
                          {a.paymentStatus}
                        </span>
                      </td>
                    </tr>
                  ));
                })()}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* =========================================================================
          6. OFFICIAL PRINTABLE DOCUMENT (PORTALED TO BODY FOR INSTANT VIEWPORT CENTER)
          ========================================================================= */}
      <Modal
        portal
        isOpen={showPrintModal}
        onClose={() => setShowPrintModal(false)}
        size="2xl"
        zIndexClass="z-[99999]"
        backdropClassName="fixed inset-0 z-[99999] bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-2.5 sm:p-5 overflow-hidden no-print-bg"
        dialogClassName="bg-slate-900 border border-slate-800 max-w-6xl w-full h-[90vh] max-h-[90vh] flex flex-col shadow-2xl rounded-2xl overflow-hidden text-slate-100"
        ariaLabel="Official Report Print Preview"
      >
            {/* Modal Toolbar (hidden when printing) */}
            <div className="flex-shrink-0 flex justify-between items-center px-4 sm:px-5 py-2.5 sm:py-3 bg-slate-950 border-b border-slate-800 no-print flex-wrap gap-2.5">
              <div className="flex items-center gap-3 min-w-0">
                <div className="h-9 w-9 bg-slate-900 rounded-xl border border-slate-700 p-1 flex items-center justify-center shrink-0">
                  <img 
                    src={OFFICIAL_LOGO_URL} 
                    alt="Logo"
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      (e.target as HTMLImageElement).src = FALLBACK_LOGO_URL;
                    }}
                    className="w-full h-full object-contain"
                  />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm sm:text-base font-bold text-white tracking-tight truncate">
                    {printScope === 'all' ? `Complete Official Reports Batch (${ALL_PRINTABLE_REPORTS.length} Reports)` : 'Official Report Print Preview'}
                  </h3>
                  <p className="text-xs text-slate-400 truncate">
                    {printScope === 'all'
                      ? `${selectedMonth} ${selectedYear} · All 11 Regulatory & Ledger Reports · Auto Page Breaks`
                      : `Centered Official Letterhead · ${reportTitles[reportCategory].title}`}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {/* Print Scope Switcher */}
                <div className="flex items-center bg-slate-900 border border-slate-700 p-0.5 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setPrintScope('single')}
                    className={`px-2.5 py-1.5 rounded-md text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                      printScope === 'single'
                        ? 'bg-blue-600 text-white shadow-sm'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    Current Report
                  </button>
                  <button
                    type="button"
                    onClick={() => setPrintScope('all')}
                    className={`px-2.5 py-1.5 rounded-md text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                      printScope === 'all'
                        ? 'bg-emerald-600 text-white shadow-sm'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    All {ALL_PRINTABLE_REPORTS.length} Reports
                  </button>
                </div>

                {/* Visual Preview Mode Switcher */}
                <div className="flex items-center bg-slate-900 border border-slate-700 p-0.5 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setPreviewTheme('dark')}
                    className={`px-2.5 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap ${
                      previewTheme === 'dark'
                        ? 'bg-blue-600 text-white shadow-sm'
                        : 'text-slate-400 hover:text-white'
                    }`}
                    title="Comfortable dark view for screen reading"
                  >
                    <Moon className="h-3.5 w-3.5" />
                    <span>Dark Comfort</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewTheme('paper')}
                    className={`px-2.5 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap ${
                      previewTheme === 'paper'
                        ? 'bg-slate-200 text-slate-950 shadow-sm'
                        : 'text-slate-400 hover:text-white'
                    }`}
                    title="Soft paper view with black ink"
                  >
                    <Sun className="h-3.5 w-3.5" />
                    <span>Paper</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    printOfficialReportElement('official-print-document', {
                      orientation: 'landscape',
                      title:
                        printScope === 'all'
                          ? `Tagoloan Water District - All Official Reports (${selectedMonth} ${selectedYear})`
                          : `Tagoloan Water District - ${reportTitles[reportCategory].title}`,
                    })
                  }
                  className="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-500 text-white font-semibold text-xs rounded-lg flex items-center gap-1.5 shadow-sm cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Printer className="h-3.5 w-3.5" />
                  <span>{printScope === 'all' ? `Print All (${ALL_PRINTABLE_REPORTS.length})` : 'Print Document'}</span>
                </button>
                <button
                  type="button"
                  onClick={printScope === 'all' ? handleDownloadAllPDF : handleDownloadPDF}
                  disabled={isGeneratingPdf || isGeneratingAllPdf}
                  className="px-3.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold text-xs rounded-lg flex items-center gap-1.5 border border-slate-700 cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>
                    {printScope === 'all'
                      ? (isGeneratingAllPdf ? 'Bundling PDF...' : 'Download All (PDF)')
                      : (isGeneratingPdf ? 'Generating...' : 'Download PDF')}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowPrintModal(false)}
                  className="p-1.5 bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white rounded-lg transition cursor-pointer shrink-0"
                  title="Close Preview (Esc)"
                  aria-label="Close Preview"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Preview Sheet Container with Dynamic Dark / Soft Paper Theme */}
            <div className={`p-3 sm:p-5 overflow-y-auto overflow-x-auto flex-1 min-h-0 flex justify-center ${
              previewTheme === 'dark' ? 'bg-slate-950' : 'bg-slate-900'
            }`}>
              <div 
                id="official-print-document" 
                className={`p-6 sm:p-8 w-full max-w-[1100px] shadow-2xl border font-sans space-y-6 ${
                  previewTheme === 'dark'
                    ? 'bg-slate-900 text-slate-100 border-slate-700'
                    : 'bg-slate-50 text-slate-950 border-slate-400'
                }`}
              >
                {/* 1. NATURAL OFFICIAL LETTERHEAD WITH SIDE-BY-SIDE DUAL LOGOS */}
                <div className={`print-header-center flex items-center justify-between border-b-2 pb-4 mb-4 ${
                  previewTheme === 'dark' ? 'border-slate-700' : 'border-slate-900'
                }`}>
                  {/* Left Logo - Tagoloan Water District Seal */}
                  <div className="w-20 h-20 flex-shrink-0 flex items-center justify-center">
                    <img 
                      src={OFFICIAL_LOGO_URL} 
                      alt="Tagoloan Water District Seal" 
                      referrerPolicy="no-referrer"
                      onError={(e) => {
                        (e.target as HTMLImageElement).src = FALLBACK_LOGO_URL;
                      }}
                      className="h-20 w-20 object-contain"
                    />
                  </div>

                  {/* Center Official Text (High-Contrast Typography) */}
                  <div className="text-center flex-1 px-4">
                    <span className={`text-xs font-bold uppercase tracking-widest block ${
                      previewTheme === 'dark' ? 'text-slate-300' : 'text-slate-700'
                    }`}>
                      Republic of the Philippines
                    </span>
                    <h1 className={`text-xl sm:text-2xl font-black tracking-tight mt-0.5 uppercase ${
                      previewTheme === 'dark' ? 'text-white' : 'text-slate-950'
                    }`}>
                      TAGOLOAN WATER DISTRICT
                    </h1>
                    <p className={`text-xs font-medium mt-0.5 ${
                      previewTheme === 'dark' ? 'text-slate-300' : 'text-slate-700'
                    }`}>
                      Poblacion, Tagoloan, Misamis Oriental 9001 • Tel: (088) 890-4946
                    </p>
                    <p className={`text-[11px] font-mono ${
                      previewTheme === 'dark' ? 'text-slate-400' : 'text-slate-600'
                    }`}>
                      Provincial Water Utilities Act of 1973 (Presidential Decree No. 198 as amended)
                    </p>
                    
                    <div className={`w-48 h-0.5 mx-auto my-2 ${
                      previewTheme === 'dark' ? 'bg-blue-500' : 'bg-slate-900'
                    }`}></div>
                    
                    <h2 className={`text-base sm:text-lg font-black uppercase tracking-tight ${
                      previewTheme === 'dark' ? 'text-blue-400' : 'text-slate-950'
                    }`}>
                      {printScope === 'all'
                        ? `CONSOLIDATED OFFICIAL REPORTS COMPENDIUM (${ALL_PRINTABLE_REPORTS.length} REPORTS)`
                        : reportTitles[reportCategory].title}
                    </h2>
                    <p className={`text-xs font-semibold mt-0.5 ${
                      previewTheme === 'dark' ? 'text-amber-400' : 'text-slate-700'
                    }`}>
                      Billing Period: {selectedMonth} {selectedYear} • Zone: {selectedBarangay} • Classification: {selectedConsumerType} • Date: {new Date().toLocaleDateString('en-US', { dateStyle: 'long' })}
                    </p>
                  </div>

                  {/* Right Logo - Republic of the Philippines Seal */}
                  <div className="w-20 h-20 flex-shrink-0 flex items-center justify-center">
                    <img 
                      src={PH_SEAL_URL} 
                      alt="Republic of the Philippines Coat of Arms" 
                      referrerPolicy="no-referrer"
                      onError={(e) => {
                        (e.target as HTMLImageElement).src = FALLBACK_LOGO_URL;
                      }}
                      className="h-20 w-20 object-contain"
                    />
                  </div>
                </div>

                {/* 1.5 EXECUTIVE FINANCIAL SUMMARY: OVERALL AMOUNT & EXPECTED COLLECTED */}
                <div className={`p-4 border-2 grid grid-cols-2 sm:grid-cols-4 gap-4 ${
                  previewTheme === 'dark' ? 'bg-slate-950 border-slate-700 text-white' : 'bg-slate-100 border-slate-400 text-slate-950'
                }`}>
                  <div>
                    <span className="text-[10px] font-black uppercase text-slate-400 block tracking-wider">Overall Amount Billed</span>
                    <span className="text-base sm:text-lg font-black font-mono text-blue-400 block mt-0.5">
                      ₱{aggregatedData.grandTotals.totalBilled.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                    </span>
                    <span className="text-[10px] text-slate-500">Gross Tariff Assessment</span>
                  </div>

                  <div>
                    <span className="text-[10px] font-black uppercase text-amber-400 block tracking-wider flex items-center space-x-1">
                      <span>Expected Collected Amount</span>
                    </span>
                    <span className="text-base sm:text-lg font-black font-mono text-amber-300 block mt-0.5">
                      ₱{Math.round(aggregatedData.grandTotals.totalBilled * 0.95).toLocaleString('en-US', { minimumFractionDigits: 2 })}
                    </span>
                    <span className="text-[10px] text-amber-400/80 font-bold">95.0% Regulatory Realization Target</span>
                  </div>

                  <div>
                    <span className="text-[10px] font-black uppercase text-emerald-400 block tracking-wider">Realized Cash Collections</span>
                    <span className="text-base sm:text-lg font-black font-mono text-emerald-400 block mt-0.5">
                      ₱{aggregatedData.grandTotals.totalCollected.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                    </span>
                    <span className="text-[10px] text-emerald-500 font-bold">Verified Cashier Settlements</span>
                  </div>

                  <div>
                    <span className="text-[10px] font-black uppercase text-slate-400 block tracking-wider">Collection Realization Rate</span>
                    <span className="text-base sm:text-lg font-black font-mono text-cyan-400 block mt-0.5">
                      {aggregatedData.grandTotals.totalBilled > 0
                        ? `${((aggregatedData.grandTotals.totalCollected / aggregatedData.grandTotals.totalBilled) * 100).toFixed(1)}%`
                        : '100%'}
                    </span>
                    <span className="text-[10px] text-slate-500">Cycle Realization Ratio</span>
                  </div>
                </div>

                {/* 2. MAIN CONSOLIDATED / ITEMIZED DATA TABLES FOR PRINTING (SINGLE OR ALL 11 REPORTS) */}
                {(printScope === 'all' ? ALL_PRINTABLE_REPORTS : [reportCategory]).map((activeCat, repIdx) => (
                  <div
                    key={activeCat}
                    className={`space-y-3 ${
                      printScope === 'all' && repIdx > 0
                        ? `print-break-before pt-6 border-t-2 ${previewTheme === 'dark' ? 'border-slate-700' : 'border-slate-400'}`
                        : ''
                    }`}
                  >
                    {printScope === 'all' && (
                      <div className={`print-avoid-break flex items-center justify-between border-b pb-2 ${
                        previewTheme === 'dark' ? 'border-slate-700' : 'border-slate-400'
                      }`}>
                        <div>
                          <span className={`text-[10px] font-mono font-bold uppercase tracking-wider ${
                            previewTheme === 'dark' ? 'text-emerald-400' : 'text-slate-600'
                          }`}>
                            Report {repIdx + 1} of {ALL_PRINTABLE_REPORTS.length} • {reportTitles[activeCat].subtitle}
                          </span>
                          <h3 className={`text-sm sm:text-base font-black uppercase tracking-tight ${
                            previewTheme === 'dark' ? 'text-white' : 'text-slate-950'
                          }`}>
                            {reportTitles[activeCat].title}
                          </h3>
                        </div>
                        <span className={`text-[10px] font-mono ${
                          previewTheme === 'dark' ? 'text-slate-400' : 'text-slate-600'
                        }`}>
                          {selectedMonth} {selectedYear}
                        </span>
                      </div>
                    )}

                    <div className="overflow-x-auto w-full">
                      {/* PRINT TABLE 1: DAILY READING ACCOMPLISHMENT */}
                      {activeCat === 'daily_accomplishment' ? (
                    <table className={`w-full table-fixed min-w-[850px] text-xs text-left border-collapse border ${
                      previewTheme === 'dark' ? 'border-slate-700' : 'border-slate-600'
                    }`}>
                      <colgroup>
                        <col style={{ width: '12%' }} />
                        <col style={{ width: '15%' }} />
                        <col style={{ width: '15%' }} />
                        <col style={{ width: '7%' }} />
                        <col style={{ width: '7%' }} />
                        <col style={{ width: '8%' }} />
                        <col style={{ width: '9%' }} />
                        <col style={{ width: '13%' }} />
                        <col style={{ width: '14%' }} />
                      </colgroup>
                      <thead className={`font-black uppercase text-[10px] border-b-2 ${
                        previewTheme === 'dark'
                          ? 'bg-slate-950 text-white border-slate-700'
                          : 'bg-slate-200 text-slate-950 border-slate-700'
                      }`}>
                        <tr>
                          <th className="px-2 py-2 border border-slate-700 truncate">Date</th>
                          <th className="px-2 py-2 border border-slate-700 truncate">Meter Reader</th>
                          <th className="px-2 py-2 border border-slate-700 truncate">Routes</th>
                          <th className="px-2 py-2 text-center border border-slate-700 truncate">Quota</th>
                          <th className="px-2 py-2 text-center border border-slate-700 truncate">Read</th>
                          <th className="px-2 py-2 text-center border border-slate-700 truncate">% Done</th>
                          <th className="px-2 py-2 text-right border border-slate-700 truncate">Volume (m³)</th>
                          <th className="px-2 py-2 text-right border border-slate-700 truncate">Billed (₱)</th>
                          <th className="px-2 py-2 text-right border border-slate-700 truncate">Exp. Coll. (₱)</th>
                        </tr>
                      </thead>
                      <tbody className={`divide-y ${previewTheme === 'dark' ? 'divide-slate-800 text-slate-200' : 'divide-slate-300 text-slate-900'}`}>
                        {dailyAccomplishmentData.dayList.map((d, idx) => (
                          <tr key={idx} className={idx % 2 === 0 
                            ? (previewTheme === 'dark' ? 'bg-slate-900' : 'bg-white') 
                            : (previewTheme === 'dark' ? 'bg-slate-950/50' : 'bg-slate-100')
                          }>
                            <td className="px-2 py-1.5 font-mono border border-slate-700 truncate">{d.date}</td>
                            <td className="px-2 py-1.5 font-bold border border-slate-700 truncate">{d.reader}</td>
                            <td className="px-2 py-1.5 border border-slate-700 truncate">{d.routes.join(', ')}</td>
                            <td className="px-2 py-1.5 text-center font-mono border border-slate-700 truncate">{d.targetQuota}</td>
                            <td className="px-2 py-1.5 text-center font-mono font-bold text-emerald-400 border border-slate-700 truncate">{d.actualRead}</td>
                            <td className="px-2 py-1.5 text-center font-mono font-bold border border-slate-700 truncate">{d.accomplishmentRate}%</td>
                            <td className="px-2 py-1.5 text-right font-mono font-bold text-blue-400 border border-slate-700 truncate">{d.totalM3.toLocaleString()} m³</td>
                            <td className="px-2 py-1.5 text-right font-mono border border-slate-700 truncate">₱{d.totalBilled.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
                            <td className="px-2 py-1.5 text-right font-mono font-bold text-amber-300 border border-slate-700 truncate">₱{d.expectedCollected.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot className={`font-black border-t-2 border-b-2 ${
                        previewTheme === 'dark'
                          ? 'bg-slate-950 text-white border-slate-600'
                          : 'bg-slate-300 text-slate-950 border-slate-700'
                      }`}>
                        <tr>
                          <td className="px-2 py-2 uppercase font-black text-amber-400 border border-slate-700 truncate" colSpan={3}>
                            OVERALL ACCOMPLISHMENT & EXPECTED COLLECTED
                          </td>
                          <td className="px-2 py-2 text-center font-mono border border-slate-700 truncate">{dailyAccomplishmentData.totalTarget}</td>
                          <td className="px-2 py-2 text-center font-mono text-emerald-400 border border-slate-700 truncate">{dailyAccomplishmentData.totalAccomplished}</td>
                          <td className="px-2 py-2 text-center font-mono text-amber-400 border border-slate-700 truncate">{dailyAccomplishmentData.overallRate}%</td>
                          <td className="px-2 py-2 text-right font-mono font-black text-blue-400 border border-slate-700 truncate">{dailyAccomplishmentData.totalM3.toLocaleString()} m³</td>
                          <td className="px-2 py-2 text-right font-mono font-black text-white border border-slate-700 truncate">₱{dailyAccomplishmentData.overallBilled.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
                          <td className="px-2 py-2 text-right font-mono font-black text-amber-300 border border-slate-700 truncate">₱{dailyAccomplishmentData.overallExpectedCollected.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
                        </tr>
                      </tfoot>
                    </table>
                  ) : activeCat === 'unread_meter' ? (
                    <table className={`w-full table-fixed min-w-[850px] text-xs text-left border-collapse border ${
                      previewTheme === 'dark' ? 'border-slate-700' : 'border-slate-600'
                    }`}>
                      <colgroup>
                        <col style={{ width: '13%' }} />
                        <col style={{ width: '17%' }} />
                        <col style={{ width: '12%' }} />
                        <col style={{ width: '16%' }} />
                        <col style={{ width: '14%' }} />
                        <col style={{ width: '8%' }} />
                        <col style={{ width: '10%' }} />
                        <col style={{ width: '10%' }} />
                      </colgroup>
                      <thead className={`font-black uppercase text-[10px] border-b-2 ${
                        previewTheme === 'dark'
                          ? 'bg-slate-950 text-white border-slate-700'
                          : 'bg-slate-200 text-slate-950 border-slate-700'
                      }`}>
                        <tr>
                          <th className="px-2 py-2 border border-slate-700 truncate">Account #</th>
                          <th className="px-2 py-2 border border-slate-700 truncate">Consumer Name</th>
                          <th className="px-2 py-2 border border-slate-700 truncate">Meter Tag #</th>
                          <th className="px-2 py-2 border border-slate-700 truncate">Barangay Zone</th>
                          <th className="px-2 py-2 border border-slate-700 truncate">Reason Obstacle</th>
                          <th className="px-2 py-2 text-right border border-slate-700 truncate">Est. m³</th>
                          <th className="px-2 py-2 text-right border border-slate-700 truncate">Est. Billed (₱)</th>
                          <th className="px-2 py-2 text-right border border-slate-700 truncate">Exp. Coll. (₱)</th>
                        </tr>
                      </thead>
                      <tbody className={`divide-y ${previewTheme === 'dark' ? 'divide-slate-800 text-slate-200' : 'divide-slate-300 text-slate-900'}`}>
                        {unreadMetersData.unreadList.map((u, idx) => (
                          <tr key={idx} className={idx % 2 === 0 
                            ? (previewTheme === 'dark' ? 'bg-slate-900' : 'bg-white') 
                            : (previewTheme === 'dark' ? 'bg-slate-950/50' : 'bg-slate-100')
                          }>
                            <td className="px-2 py-1.5 font-mono text-blue-400 border border-slate-700 truncate">{u.accountNumber}</td>
                            <td className="px-2 py-1.5 font-bold border border-slate-700 truncate">{u.consumerName}</td>
                            <td className="px-2 py-1.5 font-mono border border-slate-700 truncate">{u.meterNumber}</td>
                            <td className="px-2 py-1.5 border border-slate-700 truncate">{u.barangay}</td>
                            <td className="px-2 py-1.5 text-rose-300 font-medium border border-slate-700 truncate">{u.reasonObstacle}</td>
                            <td className="px-2 py-1.5 text-right font-mono border border-slate-700 truncate">{u.estimatedM3.toFixed(1)} m³</td>
                            <td className="px-2 py-1.5 text-right font-mono border border-slate-700 truncate">₱{u.estimatedBilledAmount.toFixed(2)}</td>
                            <td className="px-2 py-1.5 text-right font-mono font-bold text-amber-300 border border-slate-700 truncate">₱{u.expectedCollectedAmount.toFixed(2)}</td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot className={`font-black border-t-2 border-b-2 ${
                        previewTheme === 'dark'
                          ? 'bg-slate-950 text-white border-slate-600'
                          : 'bg-slate-300 text-slate-950 border-slate-700'
                      }`}>
                        <tr>
                          <td className="px-2 py-2 uppercase font-black text-rose-400 border border-slate-700 truncate" colSpan={4}>
                            TOTAL UNREAD METERS ({unreadMetersData.totalUnread} Accounts)
                          </td>
                          <td className="px-2 py-2 text-slate-400 border border-slate-700 truncate">ESTIMATED RECOVERY</td>
                          <td className="px-2 py-2 text-right font-mono font-black text-blue-400 border border-slate-700 truncate">{unreadMetersData.totalEstimatedM3.toFixed(1)} m³</td>
                          <td className="px-2 py-2 text-right font-mono font-black text-white border border-slate-700 truncate">₱{unreadMetersData.totalEstimatedBilled.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
                          <td className="px-2 py-2 text-right font-mono font-black text-amber-300 border border-slate-700 truncate">₱{unreadMetersData.totalExpectedCollected.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
                        </tr>
                      </tfoot>
                    </table>
                  ) : activeCat === 'consumption_trend' ? (
                    <table className={`w-full table-fixed min-w-[850px] text-xs text-left border-collapse border ${
                      previewTheme === 'dark' ? 'border-slate-700' : 'border-slate-600'
                    }`}>
                      <colgroup>
                        <col style={{ width: '22%' }} />
                        <col style={{ width: '13%' }} />
                        <col style={{ width: '13%' }} />
                        <col style={{ width: '13%' }} />
                        <col style={{ width: '13%' }} />
                        <col style={{ width: '13%' }} />
                        <col style={{ width: '13%' }} />
                      </colgroup>
                      <thead className={`font-black uppercase text-[10px] border-b-2 ${
                        previewTheme === 'dark'
                          ? 'bg-slate-950 text-white border-slate-700'
                          : 'bg-slate-200 text-slate-950 border-slate-700'
                      }`}>
                        <tr>
                          <th className="px-2 py-2 border border-slate-700 truncate">Barangay Zone</th>
                          <th className="px-2 py-2 text-right border border-slate-700 truncate">Residential (m³)</th>
                          <th className="px-2 py-2 text-right border border-slate-700 truncate">Commercial (m³)</th>
                          <th className="px-2 py-2 text-right border border-slate-700 truncate">Total Volume (m³)</th>
                          <th className="px-2 py-2 text-center border border-slate-700 truncate">MoM Trajectory</th>
                          <th className="px-2 py-2 text-right border border-slate-700 truncate">Assessed Billed (₱)</th>
                          <th className="px-2 py-2 text-right border border-slate-700 truncate">Exp. Coll. (₱)</th>
                        </tr>
                      </thead>
                      <tbody className={`divide-y ${previewTheme === 'dark' ? 'divide-slate-800 text-slate-200' : 'divide-slate-300 text-slate-900'}`}>
                        {aggregatedData.barangayList.map((b, idx) => (
                          <tr key={idx} className={idx % 2 === 0 
                            ? (previewTheme === 'dark' ? 'bg-slate-900' : 'bg-white') 
                            : (previewTheme === 'dark' ? 'bg-slate-950/50' : 'bg-slate-100')
                          }>
                            <td className="px-2 py-1.5 font-bold border border-slate-700 truncate">{b.barangay}</td>
                            <td className="px-2 py-1.5 text-right font-mono border border-slate-700 truncate">{b.residentialM3.toLocaleString()} m³</td>
                            <td className="px-2 py-1.5 text-right font-mono border border-slate-700 truncate">{b.commercialM3.toLocaleString()} m³</td>
                            <td className="px-2 py-1.5 text-right font-mono font-bold text-blue-400 border border-slate-700 truncate">{b.totalM3.toLocaleString()} m³</td>
                            <td className="px-2 py-1.5 text-center font-mono text-emerald-400 border border-slate-700 truncate">
                              {consumptionTrendData.barangayTrendMap[b.barangay]?.label || 'Baseline Cycle'}
                            </td>
                            <td className="px-2 py-1.5 text-right font-mono border border-slate-700 truncate">₱{b.totalBilled.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
                            <td className="px-2 py-1.5 text-right font-mono font-bold text-amber-300 border border-slate-700 truncate">₱{Math.round(b.totalBilled * 0.95).toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot className={`font-black border-t-2 border-b-2 ${
                        previewTheme === 'dark'
                          ? 'bg-slate-950 text-white border-slate-600'
                          : 'bg-slate-300 text-slate-950 border-slate-700'
                      }`}>
                        <tr>
                          <td className="px-2 py-2 uppercase font-black text-amber-400 border border-slate-700 truncate">TOTAL DISTRICT CONSUMPTION & TREND</td>
                          <td className="px-2 py-2 text-right font-mono border border-slate-700 truncate">{aggregatedData.grandTotals.residentialM3.toLocaleString()} m³</td>
                          <td className="px-2 py-2 text-right font-mono border border-slate-700 truncate">{aggregatedData.grandTotals.commercialM3.toLocaleString()} m³</td>
                          <td className="px-2 py-2 text-right font-mono font-black text-blue-400 border border-slate-700 truncate">{aggregatedData.grandTotals.totalM3.toLocaleString()} m³</td>
                          <td className="px-2 py-2 text-center font-mono text-emerald-400 border border-slate-700 truncate">{consumptionTrendData.momLabel}</td>
                          <td className="px-2 py-2 text-right font-mono font-black text-white border border-slate-700 truncate">₱{aggregatedData.grandTotals.totalBilled.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
                          <td className="px-2 py-2 text-right font-mono font-black text-amber-300 border border-slate-700 truncate">₱{Math.round(aggregatedData.grandTotals.totalBilled * 0.95).toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
                        </tr>
                      </tfoot>
                    </table>
                  ) : activeCat === 'billing_prep' ? (
                    <table className={`w-full table-fixed min-w-[850px] text-xs text-left border-collapse border ${
                      previewTheme === 'dark' ? 'border-slate-700' : 'border-slate-600'
                    }`}>
                      <colgroup>
                        <col style={{ width: '5%' }} />
                        <col style={{ width: '12%' }} />
                        <col style={{ width: '18%' }} />
                        <col style={{ width: '12%' }} />
                        <col style={{ width: '11%' }} />
                        <col style={{ width: '8%' }} />
                        <col style={{ width: '11%' }} />
                        <col style={{ width: '11%' }} />
                        <col style={{ width: '12%' }} />
                      </colgroup>
                      <thead className={`font-black uppercase text-[10px] border-b-2 ${
                        previewTheme === 'dark'
                          ? 'bg-slate-950 text-white border-slate-700'
                          : 'bg-slate-200 text-slate-950 border-slate-700'
                      }`}>
                        <tr>
                          <th className="px-1.5 py-2 text-center border border-slate-700">#</th>
                          <th className="px-2 py-2 border border-slate-700 truncate">Account #</th>
                          <th className="px-2 py-2 border border-slate-700 truncate">Consumer Name</th>
                          <th className="px-2 py-2 border border-slate-700 truncate">Meter Tag #</th>
                          <th className="px-2 py-2 border border-slate-700 truncate">Barangay</th>
                          <th className="px-2 py-2 text-right border border-slate-700 truncate">Usage</th>
                          <th className="px-2 py-2 text-right border border-slate-700 truncate">Billed (₱)</th>
                          <th className="px-2 py-2 text-right border border-slate-700 truncate">Arrears (₱)</th>
                          <th className="px-2 py-2 text-right border border-slate-700 truncate">Payable (₱)</th>
                        </tr>
                      </thead>
                      <tbody className={`divide-y ${previewTheme === 'dark' ? 'divide-slate-800 text-slate-200' : 'divide-slate-300 text-slate-900'}`}>
                        {billingPrepData.list.map((b) => (
                          <tr key={b.itemNo} className={b.itemNo % 2 === 0 
                            ? (previewTheme === 'dark' ? 'bg-slate-900' : 'bg-white') 
                            : (previewTheme === 'dark' ? 'bg-slate-950/50' : 'bg-slate-100')
                          }>
                            <td className="px-1.5 py-1.5 text-center font-mono border border-slate-700">{b.itemNo}</td>
                            <td className="px-2 py-1.5 font-mono text-blue-400 border border-slate-700 truncate">{b.accountNumber}</td>
                            <td className="px-2 py-1.5 font-bold border border-slate-700 truncate">{b.consumerName}</td>
                            <td className="px-2 py-1.5 font-mono border border-slate-700 truncate">{b.meterNumber}</td>
                            <td className="px-2 py-1.5 border border-slate-700 truncate">{b.barangay}</td>
                            <td className="px-2 py-1.5 text-right font-mono font-bold text-blue-400 border border-slate-700 truncate">{b.consumption} m³</td>
                            <td className="px-2 py-1.5 text-right font-mono border border-slate-700 truncate">₱{b.currentBilled.toFixed(2)}</td>
                            <td className="px-2 py-1.5 text-right font-mono text-rose-400 border border-slate-700 truncate">₱{b.priorArrears.toFixed(2)}</td>
                            <td className="px-2 py-1.5 text-right font-mono font-bold text-amber-300 border border-slate-700 truncate">₱{b.netPayable.toFixed(2)}</td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot className={`font-black border-t-2 border-b-2 ${
                        previewTheme === 'dark'
                          ? 'bg-slate-950 text-white border-slate-600'
                          : 'bg-slate-300 text-slate-950 border-slate-700'
                      }`}>
                        <tr>
                          <td className="px-2 py-2 uppercase font-black text-amber-400 border border-slate-700 truncate" colSpan={5}>
                            BILLING PREPARATION TOTALS ({billingPrepData.totalAccounts} Accounts)
                          </td>
                          <td className="px-2 py-2 text-right font-mono font-black text-blue-400 border border-slate-700 truncate">{aggregatedData.grandTotals.totalM3.toLocaleString()} m³</td>
                          <td className="px-2 py-2 text-right font-mono font-black text-white border border-slate-700 truncate">₱{billingPrepData.totalCurrentBilled.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
                          <td className="px-2 py-2 text-right font-mono font-black text-rose-400 border border-slate-700 truncate">₱{billingPrepData.totalPriorArrears.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
                          <td className="px-2 py-2 text-right font-mono font-black text-amber-300 border border-slate-700 truncate">₱{billingPrepData.grossTotalPayable.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
                        </tr>
                      </tfoot>
                    </table>
                  ) : activeCat === 'consumption' ? (
                    <table className={`w-full table-fixed min-w-[780px] text-xs text-left border-collapse border ${
                      previewTheme === 'dark' ? 'border-slate-700' : 'border-slate-600'
                    }`}>
                      <colgroup>
                        <col style={{ width: '22%' }} />
                        <col style={{ width: '13%' }} />
                        <col style={{ width: '13%' }} />
                        <col style={{ width: '13%' }} />
                        <col style={{ width: '11%' }} />
                        <col style={{ width: '15%' }} />
                        <col style={{ width: '13%' }} />
                      </colgroup>
                      <thead className={`font-black uppercase text-[11px] border-b-2 ${
                        previewTheme === 'dark'
                          ? 'bg-slate-950 text-white border-slate-700'
                          : 'bg-slate-200 text-slate-950 border-slate-700'
                      }`}>
                        <tr>
                          <th className="px-2.5 py-2.5 border border-slate-700 truncate">Barangay / Zone</th>
                          <th className="px-2.5 py-2.5 text-right border border-slate-700 truncate">Residential (m³)</th>
                          <th className="px-2.5 py-2.5 text-right border border-slate-700 truncate">Commercial (m³)</th>
                          <th className="px-2.5 py-2.5 text-right border border-slate-700 truncate">Government (m³)</th>
                          <th className="px-2.5 py-2.5 text-center border border-slate-700 truncate">Total Accounts</th>
                          <th className="px-2.5 py-2.5 text-right border border-slate-700 truncate">Total Volume (m³)</th>
                          <th className="px-2.5 py-2.5 text-right border border-slate-700 truncate">Avg. m³ / Acct</th>
                        </tr>
                      </thead>
                      <tbody className={`divide-y ${previewTheme === 'dark' ? 'divide-slate-800 text-slate-200' : 'divide-slate-300 text-slate-900'}`}>
                        {aggregatedData.barangayList.map((b, idx) => {
                          const avg = b.totalConsumers > 0 ? (b.totalM3 / b.totalConsumers).toFixed(1) : '0.0';
                          return (
                            <tr key={idx} className={idx % 2 === 0 
                              ? (previewTheme === 'dark' ? 'bg-slate-900' : 'bg-white') 
                              : (previewTheme === 'dark' ? 'bg-slate-950/50' : 'bg-slate-100')
                            }>
                              <td className="px-2.5 py-2 font-bold border border-slate-700 truncate">{b.barangay}</td>
                              <td className="px-2.5 py-2 text-right font-mono border border-slate-700 truncate">{b.residentialM3.toLocaleString()} m³</td>
                              <td className="px-2.5 py-2 text-right font-mono border border-slate-700 truncate">{b.commercialM3.toLocaleString()} m³</td>
                              <td className="px-2.5 py-2 text-right font-mono border border-slate-700 truncate">{b.governmentM3.toLocaleString()} m³</td>
                              <td className="px-2.5 py-2 text-center font-bold border border-slate-700 truncate">{b.totalConsumers}</td>
                              <td className="px-2.5 py-2 text-right font-mono font-bold text-blue-400 border border-slate-700 truncate">{b.totalM3.toLocaleString()} m³</td>
                              <td className="px-2.5 py-2 text-right font-mono border border-slate-700 truncate">{avg} m³</td>
                            </tr>
                          );
                        })}
                      </tbody>
                      <tfoot className={`font-black border-t-2 border-b-2 ${
                        previewTheme === 'dark'
                          ? 'bg-slate-950 text-white border-slate-600'
                          : 'bg-slate-300 text-slate-950 border-slate-700'
                      }`}>
                        <tr>
                          <td className="px-2.5 py-2.5 uppercase font-black text-amber-400 border border-slate-700 truncate">TOTAL DISTRICT</td>
                          <td className="px-2.5 py-2.5 text-right font-mono border border-slate-700 truncate">{aggregatedData.grandTotals.residentialM3.toLocaleString()} m³</td>
                          <td className="px-2.5 py-2.5 text-right font-mono border border-slate-700 truncate">{aggregatedData.grandTotals.commercialM3.toLocaleString()} m³</td>
                          <td className="px-2.5 py-2.5 text-right font-mono border border-slate-700 truncate">{aggregatedData.grandTotals.governmentM3.toLocaleString()} m³</td>
                          <td className="px-2.5 py-2.5 text-center font-black border border-slate-700 truncate">{aggregatedData.grandTotals.totalConsumers.toLocaleString()}</td>
                          <td className="px-2.5 py-2.5 text-right font-mono font-black text-blue-400 border border-slate-700 truncate">{aggregatedData.grandTotals.totalM3.toLocaleString()} m³</td>
                          <td className="px-2.5 py-2.5 text-right font-mono text-amber-400 border border-slate-700 truncate">
                            {(aggregatedData.grandTotals.totalM3 / Math.max(1, aggregatedData.grandTotals.totalConsumers)).toFixed(1)} m³
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  ) : activeCat === 'collection' ? (
                    <table className={`w-full table-fixed min-w-[780px] text-xs text-left border-collapse border ${
                      previewTheme === 'dark' ? 'border-slate-700' : 'border-slate-600'
                    }`}>
                      <colgroup>
                        <col style={{ width: '22%' }} />
                        <col style={{ width: '12%' }} />
                        <col style={{ width: '18%' }} />
                        <col style={{ width: '18%' }} />
                        <col style={{ width: '18%' }} />
                        <col style={{ width: '12%' }} />
                      </colgroup>
                      <thead className={`font-black uppercase text-[11px] border-b-2 ${
                        previewTheme === 'dark'
                          ? 'bg-slate-950 text-white border-slate-700'
                          : 'bg-slate-200 text-slate-950 border-slate-700'
                      }`}>
                        <tr>
                          <th className="px-2.5 py-2.5 border border-slate-700 truncate">Zone / Barangay</th>
                          <th className="px-2.5 py-2.5 text-center border border-slate-700 truncate">Accounts</th>
                          <th className="px-2.5 py-2.5 text-right border border-slate-700 truncate">Total Billed (₱)</th>
                          <th className="px-2.5 py-2.5 text-right border border-slate-700 truncate">Collected (₱)</th>
                          <th className="px-2.5 py-2.5 text-right border border-slate-700 truncate">Pending AR (₱)</th>
                          <th className="px-2.5 py-2.5 text-center border border-slate-700 truncate">Efficiency</th>
                        </tr>
                      </thead>
                      <tbody className={`divide-y ${previewTheme === 'dark' ? 'divide-slate-800 text-slate-200' : 'divide-slate-300 text-slate-900'}`}>
                        {aggregatedData.barangayList.map((b, idx) => {
                          const rate = b.totalBilled > 0 ? ((b.totalCollected / b.totalBilled) * 100).toFixed(1) : '100.0';
                          return (
                            <tr key={idx} className={idx % 2 === 0 
                              ? (previewTheme === 'dark' ? 'bg-slate-900' : 'bg-white') 
                              : (previewTheme === 'dark' ? 'bg-slate-950/50' : 'bg-slate-100')
                            }>
                              <td className="px-2.5 py-2 font-bold border border-slate-700 truncate">{b.barangay}</td>
                              <td className="px-2.5 py-2 text-center font-mono border border-slate-700 truncate">{b.totalConsumers}</td>
                              <td className="px-2.5 py-2 text-right font-mono font-medium border border-slate-700 truncate">₱{b.totalBilled.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
                              <td className="px-2.5 py-2 text-right font-mono font-bold text-emerald-400 border border-slate-700 truncate">₱{b.totalCollected.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
                              <td className="px-2.5 py-2 text-right font-mono font-bold text-rose-400 border border-slate-700 truncate">₱{b.totalPending.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
                              <td className="px-2.5 py-2 text-center font-mono font-bold border border-slate-700 truncate">{rate}%</td>
                            </tr>
                          );
                        })}
                      </tbody>
                      <tfoot className={`font-black border-t-2 border-b-2 ${
                        previewTheme === 'dark'
                          ? 'bg-slate-950 text-white border-slate-600'
                          : 'bg-slate-300 text-slate-950 border-slate-700'
                      }`}>
                        <tr>
                          <td className="px-2.5 py-2.5 uppercase font-black text-amber-400 border border-slate-700 truncate">TOTAL DISTRICT</td>
                          <td className="px-2.5 py-2.5 text-center font-mono border border-slate-700 truncate">{aggregatedData.grandTotals.totalConsumers.toLocaleString()}</td>
                          <td className="px-2.5 py-2.5 text-right font-mono font-black border border-slate-700 truncate">₱{aggregatedData.grandTotals.totalBilled.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
                          <td className="px-2.5 py-2.5 text-right font-mono font-black text-emerald-400 border border-slate-700 truncate">₱{aggregatedData.grandTotals.totalCollected.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
                          <td className="px-2.5 py-2.5 text-right font-mono font-black text-rose-400 border border-slate-700 truncate">₱{aggregatedData.grandTotals.totalPending.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
                          <td className="px-2.5 py-2.5 text-center font-mono font-black text-amber-400 border border-slate-700 truncate">
                            {aggregatedData.grandTotals.totalBilled > 0
                              ? `${((aggregatedData.grandTotals.totalCollected / aggregatedData.grandTotals.totalBilled) * 100).toFixed(1)}%`
                              : '100%'}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  ) : activeCat === 'summary_matrix' ? (
                    <table className={`w-full table-fixed min-w-[780px] text-xs text-left border-collapse border ${
                      previewTheme === 'dark' ? 'border-slate-700' : 'border-slate-600'
                    }`}>
                      <colgroup>
                        <col style={{ width: '22%' }} />
                        <col style={{ width: '17%' }} />
                        <col style={{ width: '17%' }} />
                        <col style={{ width: '17%' }} />
                        <col style={{ width: '15%' }} />
                        <col style={{ width: '12%' }} />
                      </colgroup>
                      <thead className={`font-black uppercase text-[11px] border-b-2 ${
                        previewTheme === 'dark'
                          ? 'bg-slate-950 text-white border-slate-700'
                          : 'bg-slate-200 text-slate-950 border-slate-700'
                      }`}>
                        <tr>
                          <th className="px-2.5 py-2.5 border border-slate-700 truncate">Zone / Barangay</th>
                          <th className="px-2.5 py-2.5 text-right border border-slate-700 truncate">Total Billed (₱)</th>
                          <th className="px-2.5 py-2.5 text-right border border-slate-700 truncate">Total Collected (₱)</th>
                          <th className="px-2.5 py-2.5 text-right border border-slate-700 truncate">Pending AR (₱)</th>
                          <th className="px-2.5 py-2.5 text-right border border-slate-700 truncate">Arrears (₱)</th>
                          <th className="px-2.5 py-2.5 text-center border border-slate-700 truncate">Collection Rate</th>
                        </tr>
                      </thead>
                      <tbody className={`divide-y ${previewTheme === 'dark' ? 'divide-slate-800 text-slate-200' : 'divide-slate-300 text-slate-900'}`}>
                        {aggregatedData.barangayList.map((b, idx) => {
                          const rate = b.totalBilled > 0 ? ((b.totalCollected / b.totalBilled) * 100).toFixed(1) : '100.0';
                          return (
                            <tr key={idx} className={idx % 2 === 0 
                              ? (previewTheme === 'dark' ? 'bg-slate-900' : 'bg-white') 
                              : (previewTheme === 'dark' ? 'bg-slate-950/50' : 'bg-slate-100')
                            }>
                              <td className="px-2.5 py-2 font-bold border border-slate-700 truncate">{b.barangay}</td>
                              <td className="px-2.5 py-2 text-right font-mono font-medium border border-slate-700 truncate">₱{b.totalBilled.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
                              <td className="px-2.5 py-2 text-right font-mono font-bold text-emerald-400 border border-slate-700 truncate">₱{b.totalCollected.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
                              <td className="px-2.5 py-2 text-right font-mono font-bold text-rose-400 border border-slate-700 truncate">₱{b.totalPending.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
                              <td className="px-2.5 py-2 text-right font-mono border border-slate-700 truncate">₱{b.arrears.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
                              <td className="px-2.5 py-2 text-center font-mono font-bold border border-slate-700 truncate">{rate}%</td>
                            </tr>
                          );
                        })}
                      </tbody>
                      <tfoot className={`font-black border-t-2 border-b-2 ${
                        previewTheme === 'dark'
                          ? 'bg-slate-950 text-white border-slate-600'
                          : 'bg-slate-300 text-slate-950 border-slate-700'
                      }`}>
                        <tr>
                          <td className="px-2.5 py-2.5 uppercase font-black text-amber-400 border border-slate-700 truncate">TOTAL MATRIX SUMMARY</td>
                          <td className="px-2.5 py-2.5 text-right font-mono font-black border border-slate-700 truncate">₱{aggregatedData.grandTotals.totalBilled.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
                          <td className="px-2.5 py-2.5 text-right font-mono font-black text-emerald-400 border border-slate-700 truncate">₱{aggregatedData.grandTotals.totalCollected.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
                          <td className="px-2.5 py-2.5 text-right font-mono font-black text-rose-400 border border-slate-700 truncate">₱{aggregatedData.grandTotals.totalPending.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
                          <td className="px-2.5 py-2.5 text-right font-mono font-black border border-slate-700 truncate">₱{aggregatedData.grandTotals.arrears.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
                          <td className="px-2.5 py-2.5 text-center font-mono font-black text-amber-400 border border-slate-700 truncate">
                            {aggregatedData.grandTotals.totalBilled > 0
                              ? `${((aggregatedData.grandTotals.totalCollected / aggregatedData.grandTotals.totalBilled) * 100).toFixed(1)}%`
                              : '100%'}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  ) : (activeCat === 'billing' || activeCat === 'pending_ar' || activeCat === 'arrears_ledger' || activeCat === 'abnormal_consumption' || activeCat === 'barangay_performance' || activeCat === 'reading_status') ? (
                    /* Itemized Consumer Account Ledger Report */
                    <table className={`w-full table-fixed min-w-[780px] text-xs text-left border-collapse border ${
                      previewTheme === 'dark' ? 'border-slate-700' : 'border-slate-600'
                    }`}>
                      <colgroup>
                        <col style={{ width: '12%' }} />
                        <col style={{ width: '18%' }} />
                        <col style={{ width: '14%' }} />
                        <col style={{ width: '10%' }} />
                        <col style={{ width: '8%' }} />
                        <col style={{ width: '10%' }} />
                        <col style={{ width: '10%' }} />
                        <col style={{ width: '10%' }} />
                        <col style={{ width: '8%' }} />
                      </colgroup>
                      <thead className={`font-black uppercase text-[10px] border-b-2 ${
                        previewTheme === 'dark'
                          ? 'bg-slate-950 text-white border-slate-700'
                          : 'bg-slate-200 text-slate-950 border-slate-700'
                      }`}>
                        <tr>
                          <th className="px-2 py-2.5 border border-slate-700 truncate">Account #</th>
                          <th className="px-2 py-2.5 border border-slate-700 truncate">Consumer Name</th>
                          <th className="px-2 py-2.5 border border-slate-700 truncate">Barangay Zone</th>
                          <th className="px-2 py-2.5 text-center border border-slate-700 truncate">Classification</th>
                          <th className="px-2 py-2.5 text-right border border-slate-700 truncate">Usage (m³)</th>
                          <th className="px-2 py-2.5 text-right border border-slate-700 truncate">Billed (₱)</th>
                          <th className="px-2 py-2.5 text-right border border-slate-700 truncate">Paid (₱)</th>
                          <th className="px-2 py-2.5 text-right border border-slate-700 truncate">Pending (₱)</th>
                          <th className="px-2 py-2.5 text-center border border-slate-700 truncate">Status</th>
                        </tr>
                      </thead>
                      {(() => {
                        let flatList: any[] = [];
                        aggregatedData.barangayList.forEach(b => {
                          b.accounts.forEach(a => {
                            flatList.push({ ...a, barangay: b.barangay });
                          });
                        });

                        if (activeCat === 'abnormal_consumption') {
                          flatList = flatList.filter(a => a.isAbnormal);
                        } else if (activeCat === 'pending_ar' || activeCat === 'arrears_ledger') {
                          flatList = flatList.filter(a => a.pendingAmount > 0 || a.paymentStatus !== 'paid');
                        }

                        if (searchQuery) {
                          const q = searchQuery.toLowerCase().trim();
                          flatList = flatList.filter(a =>
                            (a.accountNumber || '').toLowerCase().includes(q) ||
                            (a.consumerName || '').toLowerCase().includes(q) ||
                            (a.barangay || '').toLowerCase().includes(q)
                          );
                        }

                        const sumM3 = flatList.reduce((acc, a) => acc + (Number(a.consumption) || 0), 0);
                        const sumBilled = flatList.reduce((acc, a) => acc + (Number(a.billedAmount) || 0), 0);
                        const sumPaid = flatList.reduce((acc, a) => acc + (Number(a.paidAmount) || 0), 0);
                        const sumPending = flatList.reduce((acc, a) => acc + (Number(a.pendingAmount) || 0), 0);

                        return (
                          <>
                            <tbody className={`divide-y ${previewTheme === 'dark' ? 'divide-slate-800 text-slate-200' : 'divide-slate-300 text-slate-900'}`}>
                              {flatList.length === 0 ? (
                                <tr>
                                  <td colSpan={9} className="px-4 py-8 text-center text-slate-400">
                                    No accounts found matching active criteria.
                                  </td>
                                </tr>
                              ) : (
                                flatList.map((a, idx) => (
                                  <tr key={idx} className={idx % 2 === 0
                                    ? (previewTheme === 'dark' ? 'bg-slate-900' : 'bg-white')
                                    : (previewTheme === 'dark' ? 'bg-slate-950/50' : 'bg-slate-100')
                                  }>
                                    <td className="px-2 py-2 font-mono font-bold text-blue-400 border border-slate-700 truncate">{a.accountNumber}</td>
                                    <td className="px-2 py-2 font-bold border border-slate-700 truncate">{a.consumerName}</td>
                                    <td className="px-2 py-2 font-medium border border-slate-700 truncate">{a.barangay}</td>
                                    <td className="px-2 py-2 text-center border border-slate-700 truncate">
                                      <span className="text-[10px] font-bold uppercase">{a.type}</span>
                                    </td>
                                    <td className="px-2 py-2 text-right font-mono font-bold border border-slate-700 truncate">{a.consumption} m³</td>
                                    <td className="px-2 py-2 text-right font-mono font-medium border border-slate-700 truncate">₱{(a.billedAmount || 0).toFixed(2)}</td>
                                    <td className="px-2 py-2 text-right font-mono font-bold text-emerald-400 border border-slate-700 truncate">₱{(a.paidAmount || 0).toFixed(2)}</td>
                                    <td className="px-2 py-2 text-right font-mono font-bold text-rose-400 border border-slate-700 truncate">₱{(a.pendingAmount || 0).toFixed(2)}</td>
                                    <td className="px-2 py-2 text-center border border-slate-700 truncate">
                                      <span className={`inline-block px-1.5 py-0.5 text-[9px] font-black uppercase ${
                                        a.paymentStatus === 'paid' ? 'text-emerald-400' : 'text-amber-400'
                                      }`}>
                                        {a.paymentStatus}
                                      </span>
                                    </td>
                                  </tr>
                                ))
                              )}
                            </tbody>
                            <tfoot className={`font-black border-t-2 border-b-2 ${
                              previewTheme === 'dark'
                                ? 'bg-slate-950 text-white border-slate-600'
                                : 'bg-slate-300 text-slate-950 border-slate-700'
                            }`}>
                              <tr>
                                <td colSpan={4} className="px-2.5 py-2.5 uppercase font-black text-amber-400 border border-slate-700 truncate">
                                  REPORT SUMMARY TOTALS ({flatList.length} {flatList.length === 1 ? 'ACCOUNT' : 'ACCOUNTS'})
                                </td>
                                <td className="px-2 py-2.5 text-right font-mono font-black text-blue-400 border border-slate-700 truncate">
                                  {sumM3.toLocaleString()} m³
                                </td>
                                <td className="px-2 py-2.5 text-right font-mono font-black border border-slate-700 truncate">
                                  ₱{sumBilled.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </td>
                                <td className="px-2 py-2.5 text-right font-mono font-black text-emerald-400 border border-slate-700 truncate">
                                  ₱{sumPaid.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </td>
                                <td className="px-2 py-2.5 text-right font-mono font-black text-rose-400 border border-slate-700 truncate">
                                  ₱{sumPending.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </td>
                                <td className="px-2 py-2.5 text-center font-mono font-black text-amber-400 border border-slate-700 truncate">
                                  {sumBilled > 0
                                    ? `${((sumPaid / sumBilled) * 100).toFixed(0)}%`
                                    : '0%'}
                                </td>
                              </tr>
                            </tfoot>
                          </>
                        );
                      })()}
                    </table>
                  ) : (
                    /* Primary Water Billing, Collection & Operational Report Table */
                    <table className={`w-full table-fixed min-w-[780px] text-xs text-left border-collapse border ${
                      previewTheme === 'dark' ? 'border-slate-700' : 'border-slate-600'
                    }`}>
                      <colgroup>
                        <col style={{ width: '16%' }} />
                        <col style={{ width: '14%' }} />
                        <col style={{ width: '14%' }} />
                        <col style={{ width: '7%' }} />
                        <col style={{ width: '9%' }} />
                        <col style={{ width: '11%' }} />
                        <col style={{ width: '11%' }} />
                        <col style={{ width: '11%' }} />
                        <col style={{ width: '7%' }} />
                      </colgroup>
                      <thead className={`font-black uppercase text-[11px] border-b-2 ${
                        previewTheme === 'dark'
                          ? 'bg-slate-950 text-white border-slate-700'
                          : 'bg-slate-200 text-slate-950 border-slate-700'
                      }`}>
                        <tr>
                          <th className="px-2.5 py-2.5 border border-slate-700 truncate">Zone / Barangay</th>
                          <th className="px-2 py-2.5 border border-slate-700 truncate">Reading Schedule</th>
                          <th className="px-2 py-2.5 border border-slate-700 truncate">Assigned Reader</th>
                          <th className="px-1.5 py-2.5 text-center border border-slate-700 truncate">Accounts</th>
                          <th className="px-2 py-2.5 text-right border border-slate-700 truncate">Usage (m³)</th>
                          <th className="px-2 py-2.5 text-right border border-slate-700 truncate">Total Billed (₱)</th>
                          <th className="px-2 py-2.5 text-right border border-slate-700 truncate">Collected (₱)</th>
                          <th className="px-2 py-2.5 text-right border border-slate-700 truncate">Pending AR (₱)</th>
                          <th className="px-1.5 py-2.5 text-center border border-slate-700 truncate">Rate</th>
                        </tr>
                      </thead>
                      <tbody className={`divide-y ${previewTheme === 'dark' ? 'divide-slate-800 text-slate-200' : 'divide-slate-300 text-slate-900'}`}>
                        {aggregatedData.barangayList.map((b, idx) => {
                          const rate = b.totalBilled > 0 ? ((b.totalCollected / b.totalBilled) * 100).toFixed(1) : '100.0';
                          return (
                            <tr key={idx} className={idx % 2 === 0 
                              ? (previewTheme === 'dark' ? 'bg-slate-900' : 'bg-white') 
                              : (previewTheme === 'dark' ? 'bg-slate-950/50' : 'bg-slate-100')
                            }>
                              <td className="px-2.5 py-2 font-bold border border-slate-700 truncate">{b.barangay}</td>
                              <td className="px-2 py-2 font-mono text-[11px] text-slate-400 border border-slate-700 truncate">{b.readingSchedule}</td>
                              <td className="px-2 py-2 font-semibold border border-slate-700 truncate">{b.assignedReader}</td>
                              <td className="px-1.5 py-2 text-center font-bold border border-slate-700 truncate">{b.totalConsumers}</td>
                              <td className="px-2 py-2 text-right font-mono font-bold text-blue-400 border border-slate-700 truncate">{b.totalM3.toLocaleString()} m³</td>
                              <td className="px-2 py-2 text-right font-mono font-medium border border-slate-700 truncate">₱{b.totalBilled.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
                              <td className="px-2 py-2 text-right font-mono font-bold text-emerald-400 border border-slate-700 truncate">₱{b.totalCollected.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
                              <td className="px-2 py-2 text-right font-mono font-bold text-rose-400 border border-slate-700 truncate">₱{b.totalPending.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
                              <td className="px-1.5 py-2 text-center font-mono font-bold border border-slate-700 truncate">{rate}%</td>
                            </tr>
                          );
                        })}
                      </tbody>
                      <tfoot className={`font-black border-t-2 border-b-2 ${
                        previewTheme === 'dark'
                          ? 'bg-slate-950 text-white border-slate-600'
                          : 'bg-slate-300 text-slate-950 border-slate-700'
                      }`}>
                        <tr>
                          <td className="px-2.5 py-2.5 uppercase font-black tracking-wide text-amber-400 border border-slate-700 truncate">TOTAL DISTRICT</td>
                          <td className="px-2 py-2.5 text-[11px] font-mono font-bold text-slate-300 border border-slate-700 truncate">Monthly ({selectedMonth})</td>
                          <td className="px-2 py-2.5 text-[11px] font-bold text-slate-300 border border-slate-700 truncate">ALL READERS</td>
                          <td className="px-1.5 py-2.5 text-center font-black border border-slate-700 truncate">{aggregatedData.grandTotals.totalConsumers.toLocaleString()}</td>
                          <td className="px-2 py-2.5 text-right font-mono font-black text-blue-400 border border-slate-700 truncate">{aggregatedData.grandTotals.totalM3.toLocaleString()} m³</td>
                          <td className="px-2 py-2.5 text-right font-mono font-black border border-slate-700 truncate">₱{aggregatedData.grandTotals.totalBilled.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
                          <td className="px-2 py-2.5 text-right font-mono font-black text-emerald-400 border border-slate-700 truncate">₱{aggregatedData.grandTotals.totalCollected.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
                          <td className="px-2 py-2.5 text-right font-mono font-black text-rose-400 border border-slate-700 truncate">₱{aggregatedData.grandTotals.totalPending.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
                          <td className="px-1.5 py-2.5 text-center font-mono font-black text-amber-400 border border-slate-700 truncate">
                            {aggregatedData.grandTotals.totalBilled > 0
                              ? `${((aggregatedData.grandTotals.totalCollected / aggregatedData.grandTotals.totalBilled) * 100).toFixed(1)}%`
                              : '100%'}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  )}
                    </div>

                    {/* 3. METER READER FIELD COVERAGE & SCHEDULE BREAKDOWN (Shown for master and meter reader reports) */}
                    {(activeCat === 'consolidated_master' || activeCat === 'meter_reader_perf') && (
                  <div className="space-y-2 pt-2">
                    <div className={`flex items-center justify-between border-b-2 pb-1 ${
                      previewTheme === 'dark' ? 'border-slate-700' : 'border-slate-800'
                    }`}>
                      <h4 className={`text-xs font-black uppercase tracking-wider ${
                        previewTheme === 'dark' ? 'text-white' : 'text-slate-950'
                      }`}>
                        Meter Reader Route & Schedule Breakdown
                      </h4>
                      <span className={`text-[10px] font-bold uppercase ${
                        previewTheme === 'dark' ? 'text-slate-400' : 'text-slate-600'
                      }`}>
                        Audit Verification: Certified Complete
                      </span>
                    </div>
                    
                    <div className="overflow-x-auto w-full">
                      <table className={`w-full table-fixed min-w-[780px] text-xs text-left border-collapse border ${
                        previewTheme === 'dark' ? 'border-slate-700' : 'border-slate-600'
                      }`}>
                        <colgroup>
                          <col style={{ width: '18%' }} />
                          <col style={{ width: '24%' }} />
                          <col style={{ width: '14%' }} />
                          <col style={{ width: '8%' }} />
                          <col style={{ width: '8%' }} />
                          <col style={{ width: '8%' }} />
                          <col style={{ width: '10%' }} />
                          <col style={{ width: '10%' }} />
                        </colgroup>
                        <thead className={`font-black uppercase text-[10px] border-b-2 ${
                          previewTheme === 'dark'
                            ? 'bg-slate-950 text-white border-slate-700'
                            : 'bg-slate-200 text-slate-950 border-slate-700'
                        }`}>
                          <tr>
                            <th className="px-2.5 py-2 border border-slate-700 truncate">Reader Officer</th>
                            <th className="px-2.5 py-2 border border-slate-700 truncate">Assigned Zone Routes</th>
                            <th className="px-2.5 py-2 border border-slate-700 truncate">Reading Schedule</th>
                            <th className="px-2 py-2 text-center border border-slate-700 truncate">Assigned</th>
                            <th className="px-2 py-2 text-center border border-slate-700 truncate">Read Done</th>
                            <th className="px-2 py-2 text-center border border-slate-700 truncate">Pending</th>
                            <th className="px-2.5 py-2 text-right border border-slate-700 truncate">Volume (m³)</th>
                            <th className="px-2 py-2 text-center border border-slate-700 truncate">Status</th>
                          </tr>
                        </thead>
                        <tbody className={`divide-y ${previewTheme === 'dark' ? 'divide-slate-800 text-slate-200' : 'divide-slate-300 text-slate-900'}`}>
                          {readerPerformance.map((r, idx) => (
                            <tr key={idx} className={idx % 2 === 0 
                              ? (previewTheme === 'dark' ? 'bg-slate-900' : 'bg-white') 
                              : (previewTheme === 'dark' ? 'bg-slate-950/50' : 'bg-slate-100')
                            }>
                              <td className="px-2.5 py-2 font-bold border border-slate-700 truncate">{r.name}</td>
                              <td className="px-2.5 py-2 font-medium border border-slate-700 truncate">{r.assignedAreas.join(', ')}</td>
                              <td className="px-2.5 py-2 font-mono text-[11px] text-slate-400 border border-slate-700 truncate">{r.readingSchedule}</td>
                              <td className="px-2 py-2 text-center font-mono font-bold border border-slate-700 truncate">{r.totalAssigned}</td>
                              <td className="px-2 py-2 text-center font-mono font-black text-emerald-400 border border-slate-700 truncate">{r.totalRead}</td>
                              <td className="px-2 py-2 text-center font-mono font-black text-rose-400 border border-slate-700 truncate">{r.pendingRead}</td>
                              <td className="px-2.5 py-2 text-right font-mono font-bold text-blue-400 border border-slate-700 truncate">{r.totalM3.toLocaleString()} m³</td>
                              <td className="px-2 py-2 text-center border border-slate-700 truncate">
                                <span className={`inline-block px-2 py-0.5 text-[10px] font-black uppercase border shadow-xs ${
                                  r.status.includes('100%') || r.status.includes('COMPLETED')
                                    ? (previewTheme === 'dark' ? 'bg-emerald-950 text-emerald-300 border-emerald-500' : 'bg-emerald-100 text-emerald-950 border-emerald-600')
                                    : r.status.includes('PROGRESS')
                                    ? (previewTheme === 'dark' ? 'bg-amber-950 text-amber-300 border-amber-500' : 'bg-amber-100 text-amber-950 border-amber-600')
                                    : (previewTheme === 'dark' ? 'bg-slate-800 text-slate-300 border-slate-600' : 'bg-slate-200 text-slate-900 border-slate-600')
                                }`}>
                                  {r.status}
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
                  </div>
                ))}

                {/* 4. OFFICIAL DISTRICT CERTIFICATION & SIGNATURES */}
                <div className={`print-avoid-break grid grid-cols-3 gap-8 pt-6 border-t-2 text-xs ${
                  previewTheme === 'dark' ? 'border-slate-700' : 'border-slate-900'
                }`}>
                  <div className="space-y-4">
                    <span className={`font-bold block ${previewTheme === 'dark' ? 'text-slate-300' : 'text-slate-700'}`}>
                      PREPARED &amp; VERIFIED BY:
                    </span>
                    <div className={`border-b pt-8 ${previewTheme === 'dark' ? 'border-slate-600' : 'border-slate-900'}`}></div>
                    <div>
                      <span className={`text-[10px] block ${previewTheme === 'dark' ? 'text-slate-400' : 'text-slate-600'}`}>
                        Signature over Printed Name
                      </span>
                    </div>
                  </div>

                  <div className="space-y-4">
                    <span className={`font-bold block ${previewTheme === 'dark' ? 'text-slate-300' : 'text-slate-700'}`}>
                      AUDITED &amp; REVIEWED BY:
                    </span>
                    <div className={`border-b pt-8 ${previewTheme === 'dark' ? 'border-slate-600' : 'border-slate-900'}`}></div>
                    <div>
                      <span className={`text-[10px] block ${previewTheme === 'dark' ? 'text-slate-400' : 'text-slate-600'}`}>
                        Signature over Printed Name
                      </span>
                    </div>
                  </div>

                  <div className="space-y-4">
                    <span className={`font-bold block ${previewTheme === 'dark' ? 'text-slate-300' : 'text-slate-700'}`}>
                      CERTIFIED CORRECT &amp; APPROVED BY:
                    </span>
                    <div className={`border-b pt-8 ${previewTheme === 'dark' ? 'border-slate-600' : 'border-slate-900'}`}></div>
                    <div>
                      <span className={`font-black block tracking-tight ${previewTheme === 'dark' ? 'text-white' : 'text-slate-950'}`}>
                        {OFFICIAL_GENERAL_MANAGER_NAME}
                      </span>
                      <span className={`text-[10px] block ${previewTheme === 'dark' ? 'text-slate-400' : 'text-slate-600'}`}>
                        {OFFICIAL_GENERAL_MANAGER_TITLE}, Tagoloan Water District
                      </span>
                    </div>
                  </div>
                </div>

                {/* Footer Watermark */}
                <div className={`text-center pt-4 border-t text-[10px] font-mono ${
                  previewTheme === 'dark' ? 'border-slate-800 text-slate-500' : 'border-slate-300 text-slate-500'
                }`}>
                  Tagoloan Water District • Province of Misamis Oriental • Official Administrative Audit Report
                </div>
              </div>
            </div>
      </Modal>
    </div>
  );
};
