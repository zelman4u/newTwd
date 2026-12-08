import React, { useState, useEffect } from 'react';
import { 
  Building,
  Building2, 
  Home,
  Gauge, 
  Activity, 
  Receipt, 
  CreditCard, 
  ShieldCheck, 
  FileSpreadsheet, 
  Search, 
  Filter, 
  Download, 
  Printer,
  Layers,
  Moon,
  Sun,
  CheckCircle, 
  Check, 
  Calendar, 
  MapPin, 
  UserCheck, 
  Clock, 
  Database,
  ArrowUpDown,
  X,
  FileDown
} from 'lucide-react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { Consumer, WaterMeter, MeterReading, AuditLog } from '../../types';
import { TablePagination } from '../common/TablePagination';
import { SmartSearchBar } from '../common/SmartSearchBar';
import { Modal, ModalHeader, ModalBody, ModalFooter, ModalButton } from '../ui/Modal';
import { smartMatch } from '../../utils/smartSearch';
import {
  isOfficialBillIssued,
  getReadingTotalAssessment
} from '../../utils/tariffCalculator';
import { isPendingConsumerStatus } from '../../utils/installationWorkflow';
import {
  compareAuditLogsCanonical,
  compareConsumersCanonical,
  compareMetersCanonical,
  compareReadingsCanonical,
} from '../../utils/canonicalSort';
import { formatOdometerReading } from '../../utils/odometer';
import {
  OFFICIAL_GENERAL_MANAGER_NAME,
  OFFICIAL_GENERAL_MANAGER_TITLE,
  loadImageAsPngDataUrl,
  printOfficialReportElement,
} from '../../utils/receiptPdfGenerator';
import { useToast } from '../../context/ToastContext';

interface RecordsArchiveViewProps {
  recordsTab: 'consumers' | 'meters' | 'readings' | 'bills' | 'payments' | 'audit';
  setRecordsTab: (tab: any) => void;
  consumers: Consumer[];
  meters: WaterMeter[];
  readings: MeterReading[];
  auditLogs: AuditLog[];
  searchQuery: string;
  setSearchQuery: (q: string) => void;
  classificationFilter: 'all' | 'Residential' | 'Commercial';
  setClassificationFilter: (c: 'all' | 'Residential' | 'Commercial') => void;
  calculateCostOf: (usageOrReading: number | MeterReading, classification?: string) => number;
  handleVerifyReading: (id: string, status: 'verified' | 'flagged_abnormal') => void;
  handleDeleteReading: (id: string) => void;
  exportToCsv: (filename: string, headers: string[], rows: (string | number | undefined)[][]) => void;
}

type ArchiveModuleKey = 'consumers' | 'meters' | 'readings' | 'bills' | 'payments' | 'audit';

const ALL_ARCHIVE_MODULES: { key: ArchiveModuleKey; title: string; subtitle: string }[] = [
  { key: 'consumers', title: 'MASTER CONSUMERS ARCHIVE REGISTRY', subtitle: 'Connected Accounts, Classification & Service Addresses' },
  { key: 'meters', title: 'WATER METERS ASSET INVENTORY', subtitle: 'Meter Serials, Commissioning Dates & Assignments' },
  { key: 'readings', title: 'METER READINGS & ODOMETER AUDIT TRAIL', subtitle: 'Field Odometer Captures, Consumption & Verification' },
  { key: 'bills', title: 'OFFICIAL WATER BILLS ASSESSMENT LEDGER', subtitle: 'Billing Cycles, Tariff Charges & Settlement Status' },
  { key: 'payments', title: 'PAYMENT RECEIPTS & CASHIER LOG', subtitle: 'Official Receipts, Payment Instruments & Cash Settlements' },
  { key: 'audit', title: 'SYSTEM SECURITY & OPERATIONS AUDIT LOG', subtitle: 'Immutable Administrative & Operator Event Registry' },
];

const ARCHIVE_LOGO_URL = 'https://lh3.googleusercontent.com/d/1R8aOCfamLWF4BN_r3Nk02-6juOR6Zqjg';
const ARCHIVE_FALLBACK_LOGO_URL = 'https://drive.google.com/thumbnail?id=1R8aOCfamLWF4BN_r3Nk02-6juOR6Zqjg&sz=w500';
const ARCHIVE_PH_SEAL_URL = 'https://upload.wikimedia.org/wikipedia/commons/thumb/8/84/Coat_of_arms_of_the_Philippines.svg/500px-Coat_of_arms_of_the_Philippines.svg.png';

export const RecordsArchiveView: React.FC<RecordsArchiveViewProps> = ({
  recordsTab,
  consumers,
  meters,
  readings,
  auditLogs,
  searchQuery,
  setSearchQuery,
  classificationFilter,
  setClassificationFilter,
  calculateCostOf,
  handleVerifyReading,
  handleDeleteReading,
  exportToCsv
}) => {
  const toast = useToast();
  const [currentPage, setCurrentPage] = useState(1);
  const [selectedArchiveRecord, setSelectedArchiveRecord] = useState<{
    type: 'consumer' | 'meter' | 'reading' | 'bill' | 'payment' | 'audit';
    data: any;
  } | null>(null);
  const [archivePrintState, setArchivePrintState] = useState<{
    scope: 'current_tab' | 'all_tabs' | 'single';
    singleRecord?: { type: 'consumer' | 'meter' | 'reading' | 'bill' | 'payment' | 'audit'; data: any };
  } | null>(null);
  const [archivePrintTheme, setArchivePrintTheme] = useState<'dark' | 'paper'>('paper');
  const [isExportingPdf, setIsExportingPdf] = useState(false);

  useEffect(() => {
    setCurrentPage(1);
  }, [recordsTab, searchQuery, classificationFilter]);

  useEffect(() => {
    if (!selectedArchiveRecord && !archivePrintState) return;
    const originalOverflow = document.body.style.overflow;
    if (archivePrintState) {
      document.body.style.overflow = 'hidden';
    }
    const handleEsc = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        if (archivePrintState) {
          setArchivePrintState(null);
        } else {
          setSelectedArchiveRecord(null);
        }
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => {
      if (archivePrintState) {
        document.body.style.overflow = originalOverflow;
      }
      window.removeEventListener('keydown', handleEsc);
    };
  }, [selectedArchiveRecord, archivePrintState]);

  // Metrics for Cards
  const totalConsumers = consumers.length;
  const activeConsumers = consumers.filter(c => c.status === 'active').length;

  const totalMeters = meters.length;
  const activeMeters = meters.filter(m => m.status === 'active').length;

  const totalReadings = readings.length;
  const verifiedReadings = readings.filter(r => r.status === 'verified').length;

  const bills = readings.filter(r => isOfficialBillIssued(r));
  const paidBills = bills.filter(r => r.paymentStatus === 'paid' || (r.paymentStatus === 'partial' && Number(r.paidAmount || 0) > 0));
  const totalCollectedAmount = paidBills.reduce((acc, r) => {
    const cost = r.paidAmount && r.paidAmount > 0
      ? r.paidAmount
      : (r.paymentStatus === 'paid' ? calculateCostOf(r, r.classification) : 0);
    return acc + cost;
  }, 0);

  // Filtered Consumers
  const filteredConsumers = consumers
    .filter(c => {
      const isPending = !c.accountNumber || c.accountNumber.trim() === '' || c.accountNumber.toUpperCase().startsWith('PENDING') || isPendingConsumerStatus(c.status);
      const matchesSearch = smartMatch(searchQuery, [
        c.name,
        c.accountNumber,
        c.meterNumber,
        c.address,
        c.barangay,
        c.sitioZone,
        c.contactNumber,
        c.email,
        c.businessName,
        c.consumerType || 'Residential',
        c.status,
        isPending ? 'pending id issuance' : 'active issued',
      ]);
      const matchesType = classificationFilter === 'all' || (c.consumerType || 'Residential') === classificationFilter;
      return matchesSearch && matchesType;
    })
    .sort(compareConsumersCanonical);

  // Filtered Meters
  const filteredMeters = meters
    .filter(m => {
      const linked = consumers.find(c => c.accountNumber === m.linkedAccountNumber);
      return smartMatch(searchQuery, [
        m.meterNumber,
        m.brand,
        m.linkedAccountNumber || 'unassigned',
        linked?.name,
        linked?.barangay,
        linked?.address,
        m.installationDate,
        m.status,
        m.status === 'maintenance' ? 'under maintenance' : m.status,
        m.remarks,
        m.statusUpdatedBy,
      ]);
    })
    .sort(compareMetersCanonical);

  // Filtered Readings
  const filteredReadings = readings
    .filter(r => {
      return smartMatch(searchQuery, [
        r.id,
        r.accountNumber,
        r.consumerName,
        r.meterNumber,
        r.billingPeriod,
        r.readingDate,
        r.meterReaderName,
        r.route,
        r.status,
        r.notes,
        formatOdometerReading(r.previousReading),
        formatOdometerReading(r.currentReading),
        `${r.consumption} m3`,
      ]);
    })
    .sort(compareReadingsCanonical);

  // Filtered Bills
  const filteredBills = bills
    .filter(r => {
      const billAmt = calculateCostOf(r, r.classification).toFixed(2);
      return smartMatch(searchQuery, [
        r.id,
        r.accountNumber,
        r.consumerName,
        r.meterNumber,
        r.billingPeriod,
        r.dueDate,
        r.paymentStatus || 'unpaid',
        r.classification || 'Residential',
        billAmt,
        `${r.consumption} m3`,
      ]);
    })
    .sort(compareReadingsCanonical);

  // Filtered Payments
  const filteredPayments = paidBills
    .filter(r => {
      const paidAmt = (r.paidAmount && r.paidAmount > 0 ? r.paidAmount : calculateCostOf(r, r.classification)).toFixed(2);
      return smartMatch(searchQuery, [
        r.transactionId,
        r.orNumber,
        r.paymentReference,
        r.accountNumber,
        r.consumerName,
        r.billingPeriod,
        r.paymentDate,
        r.readingDate,
        r.paymentMethod || 'Cash',
        paidAmt,
      ]);
    })
    .sort(
      (a, b) =>
        new Date(b.paymentDate || b.readingDate || 0).getTime() -
          new Date(a.paymentDate || a.readingDate || 0).getTime() ||
        compareReadingsCanonical(a, b)
    );

  // Filtered Audit Logs
  const filteredAuditLogs = auditLogs
    .filter(log => {
      const formattedTs = log.timestamp ? new Date(log.timestamp).toLocaleString() : '';
      return smartMatch(searchQuery, [
        log.userName,
        log.userRole,
        log.action,
        log.details,
        log.ipAddress,
        formattedTs,
        log.timestamp,
      ]);
    })
    .sort(compareAuditLogsCanonical);

  const activeTotalCount =
    recordsTab === 'consumers' ? consumers.length :
    recordsTab === 'meters' ? meters.length :
    recordsTab === 'readings' ? readings.length :
    recordsTab === 'bills' ? bills.length :
    recordsTab === 'payments' ? paidBills.length :
    auditLogs.length;

  const activeFilteredCount =
    recordsTab === 'consumers' ? filteredConsumers.length :
    recordsTab === 'meters' ? filteredMeters.length :
    recordsTab === 'readings' ? filteredReadings.length :
    recordsTab === 'bills' ? filteredBills.length :
    recordsTab === 'payments' ? filteredPayments.length :
    filteredAuditLogs.length;

  // CSV Export Triggers
  const handleExportCurrentView = () => {
    const timestamp = new Date().toISOString().split('T')[0];
    if (recordsTab === 'consumers') {
      const headers = ['Account #', 'Consumer Name', 'Address', 'Meter #', 'Type', 'Business Name', 'Status'];
      const rows = filteredConsumers.map(c => [
        c.accountNumber,
        c.name,
        c.address,
        c.meterNumber,
        c.consumerType || 'Residential',
        c.businessName || '',
        c.status
      ]);
      exportToCsv(`TWD_Consumers_Archive_${timestamp}.csv`, headers, rows);
    } else if (recordsTab === 'meters') {
      const headers = ['Meter Tag #', 'Brand/Model', 'Installation Date', 'Assigned Account', 'Status', 'Last Remarks'];
      const rows = filteredMeters.map(m => [
        m.meterNumber,
        m.brand,
        m.installationDate,
        m.linkedAccountNumber || 'Unassigned',
        m.status === 'maintenance' ? 'Under Maintenance' : m.status,
        m.remarks || ''
      ]);
      exportToCsv(`TWD_Meters_Inventory_${timestamp}.csv`, headers, rows);
    } else if (recordsTab === 'readings') {
      const headers = ['Reading ID', 'Account #', 'Consumer Name', 'Previous Dial (00000-99999)', 'Current Dial (00000-99999)', 'Consumption (m³)', 'Date', 'Reader', 'Status'];
      const rows = filteredReadings.map(r => [
        r.id,
        r.accountNumber,
        r.consumerName,
        formatOdometerReading(r.previousReading),
        formatOdometerReading(r.currentReading),
        r.consumption,
        r.readingDate,
        r.meterReaderName || 'Field Reader',
        r.status
      ]);
      exportToCsv(`TWD_Readings_Trail_${timestamp}.csv`, headers, rows);
    } else if (recordsTab === 'bills') {
      const headers = ['Billing Period', 'Account #', 'Consumer Name', 'Consumption (m³)', 'Assessment (PHP)', 'Status'];
      const rows = filteredBills.map(b => [
        b.billingPeriod || 'Current Period',
        b.accountNumber,
        b.consumerName,
        b.consumption,
        calculateCostOf(b, b.classification).toFixed(2),
        b.paymentStatus || 'unpaid'
      ]);
      exportToCsv(`TWD_Bills_Ledger_${timestamp}.csv`, headers, rows);
    } else if (recordsTab === 'payments') {
      const headers = ['Receipt / TXN ID', 'Payment Date', 'Account #', 'Consumer Name', 'Method', 'Amount Paid (PHP)'];
      const rows = filteredPayments.map(p => [
        p.transactionId || 'OR-OFFICIAL',
        p.paymentDate || p.readingDate,
        p.accountNumber,
        p.consumerName,
        p.paymentMethod || 'Cash',
        (p.paidAmount && p.paidAmount > 0 ? p.paidAmount : calculateCostOf(p, p.classification)).toFixed(2)
      ]);
      exportToCsv(`TWD_Payment_Receipts_${timestamp}.csv`, headers, rows);
    } else if (recordsTab === 'audit') {
      const headers = ['Timestamp', 'User Operator', 'Action Performed', 'Event Details', 'Client IP'];
      const rows = filteredAuditLogs.map(a => [
        new Date(a.timestamp).toISOString(),
        a.userName,
        a.action,
        a.details,
        a.ipAddress
      ]);
      exportToCsv(`TWD_Security_Audit_${timestamp}.csv`, headers, rows);
    }
  };

  // Build autoTable headers & rows for any Archive Module
  const buildArchivePdfTable = (modKey: ArchiveModuleKey): { head: string[][]; body: string[][] } => {
    if (modKey === 'consumers') {
      return {
        head: [['ACCOUNT #', 'CONSUMER NAME', 'SERVICE ADDRESS', 'METER #', 'CLASS', 'STATUS']],
        body: filteredConsumers.length > 0
          ? filteredConsumers.map((c) => [
              c.accountNumber || 'PENDING ID',
              c.name || 'N/A',
              c.address || 'N/A',
              c.meterNumber || 'Pending',
              c.consumerType || 'Residential',
              (c.status || 'active').toUpperCase(),
            ])
          : [['-', 'No consumer records match the active filter.', '-', '-', '-', '-']],
      };
    }
    if (modKey === 'meters') {
      return {
        head: [['METER TAG #', 'BRAND / MODEL', 'COMMISSIONING DATE', 'ASSIGNED ACCOUNT #', 'STATUS']],
        body: filteredMeters.length > 0
          ? filteredMeters.map((m) => [
              m.meterNumber || 'N/A',
              m.brand || 'N/A',
              m.installationDate || 'N/A',
              m.linkedAccountNumber || 'Unassigned',
              (m.status === 'maintenance' ? 'UNDER MAINTENANCE' : m.status || 'active').toUpperCase(),
            ])
          : [['-', 'No meter records match the active filter.', '-', '-', '-']],
      };
    }
    if (modKey === 'readings') {
      return {
        head: [['READING ID', 'ACCOUNT #', 'CONSUMER NAME', 'DIAL (PREV -> CURR)', 'VOLUME', 'DATE', 'READER', 'STATUS']],
        body: filteredReadings.length > 0
          ? filteredReadings.map((r) => [
              r.id || 'N/A',
              r.accountNumber || 'N/A',
              r.consumerName || 'N/A',
              `${formatOdometerReading(r.previousReading)} -> ${formatOdometerReading(r.currentReading)}`,
              `${r.consumption ?? 0} m³`,
              r.readingDate || 'N/A',
              r.meterReaderName || 'Field Reader',
              (r.status || 'pending').toUpperCase(),
            ])
          : [['-', '-', 'No reading records match the active filter.', '-', '-', '-', '-', '-']],
      };
    }
    if (modKey === 'bills') {
      return {
        head: [['BILLING PERIOD', 'ACCOUNT #', 'CONSUMER NAME', 'VOLUME', 'ASSESSED AMOUNT (PHP)', 'STATUS']],
        body: filteredBills.length > 0
          ? filteredBills.map((b) => [
              b.billingPeriod || 'Current Period',
              b.accountNumber || 'N/A',
              b.consumerName || 'N/A',
              `${b.consumption ?? 0} m³`,
              `PHP ${calculateCostOf(b, b.classification).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
              (b.paymentStatus || 'unpaid').toUpperCase(),
            ])
          : [['-', '-', 'No bill records match the active filter.', '-', 'PHP 0.00', '-']],
      };
    }
    if (modKey === 'payments') {
      return {
        head: [['OFFICIAL RECEIPT #', 'PAYMENT DATE', 'ACCOUNT #', 'CONSUMER NAME', 'METHOD', 'SETTLED AMOUNT (PHP)']],
        body: filteredPayments.length > 0
          ? filteredPayments.map((p) => {
              const amt = p.paidAmount && p.paidAmount > 0 ? p.paidAmount : calculateCostOf(p, p.classification);
              return [
                p.orNumber || p.transactionId || p.paymentReference || 'OR-OFFICIAL',
                p.paymentDate || p.readingDate || 'N/A',
                p.accountNumber || 'N/A',
                p.consumerName || 'N/A',
                p.paymentMethod || 'Cash',
                `PHP ${amt.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
              ];
            })
          : [['-', '-', '-', 'No payment receipts match the active filter.', '-', 'PHP 0.00']],
      };
    }
    return {
      head: [['AUDIT TIMESTAMP', 'USER OPERATOR', 'ACTION CODE', 'OPERATION DETAILS', 'HOST IP']],
      body: filteredAuditLogs.length > 0
        ? filteredAuditLogs.map((log) => [
            log.timestamp ? new Date(log.timestamp).toLocaleString() : 'N/A',
            log.userName || 'System',
            log.action || 'EVENT',
            log.details || '-',
            log.ipAddress || '127.0.0.1',
          ])
        : [['-', '-', '-', 'No audit log entries match the active filter.', '-']],
    };
  };

  // Build Single-Record rows for PDF extract
  const buildSingleRecordPdfRows = (record: { type: 'consumer' | 'meter' | 'reading' | 'bill' | 'payment' | 'audit'; data: any }): string[][] => {
    const { type, data } = record;
    if (type === 'consumer') {
      return [
        ['Account Number', data.accountNumber || 'Pending ID'],
        ['Consumer Name', data.name || 'N/A'],
        ['Assigned Meter #', data.meterNumber || 'Pending Meter'],
        ['Classification', data.consumerType || 'Residential'],
        ['Business Name (DBA)', data.businessName || '-'],
        ['Contact Number', data.contactNumber || 'N/A'],
        ['Email Address', data.email || 'N/A'],
        ['Service Address', data.address || 'N/A'],
        ['Connection Status', (data.status || 'active').toUpperCase()],
        ['Application #', data.applicationNumber || '-'],
      ];
    }
    if (type === 'meter') {
      return [
        ['Meter Tag Number', data.meterNumber || 'N/A'],
        ['Manufacturer / Brand', data.brand || 'N/A'],
        ['Commissioning Date', data.installationDate || 'N/A'],
        ['Assigned Account #', data.linkedAccountNumber || 'Unassigned'],
        ['Operational Status', (data.status || 'active').toUpperCase()],
        ['Last Odometer Dial', formatOdometerReading(data.lastReadingValue ?? 0)],
        ['Remarks', data.remarks || '-'],
      ];
    }
    if (type === 'audit') {
      return [
        ['Timestamp', data.timestamp ? new Date(data.timestamp).toLocaleString() : 'N/A'],
        ['User Operator', data.userName || 'System'],
        ['Role', data.userRole || 'Admin'],
        ['Action Code', data.action || 'EVENT'],
        ['Host IP', data.ipAddress || '127.0.0.1'],
        ['Operation Details', data.details || '-'],
      ];
    }
    const assessment = getReadingTotalAssessment(data, data.classification === 'Commercial' ? 'Commercial' : 'Residential');
    return [
      ['Record ID', data.id || 'N/A'],
      ['Account Number', data.accountNumber || 'N/A'],
      ['Consumer Name', data.consumerName || 'N/A'],
      ['Meter Tag Number', data.meterNumber || 'N/A'],
      ['Billing Period', data.billingPeriod || 'Current Period'],
      ['Odometer Dial', `${formatOdometerReading(data.previousReading)} -> ${formatOdometerReading(data.currentReading)}`],
      ['Consumption', `${data.consumption ?? 0} m³ (${data.classification || 'Residential'})`],
      ['Basic Water Charge', `PHP ${assessment.basicCharge.toFixed(2)}`],
      ['2% Franchise Tax', `PHP ${assessment.franchiseTax.toFixed(2)}`],
      ['Total Assessed Amount', `PHP ${calculateCostOf(data, data.classification).toFixed(2)}`],
      ['Late Penalty (10% After Due)', `PHP ${assessment.penaltyAmount.toFixed(2)}`],
      ['Payment / Audit Status', (data.paymentStatus || data.status || 'unpaid').toUpperCase()],
      ['Official Receipt / Ref #', data.orNumber || data.transactionId || data.paymentReference || '-'],
      ['Date Recorded', data.paymentDate || data.readingDate || 'N/A'],
      ['Notes', data.notes || '-'],
    ];
  };

  // Official PDF Export Handler (Current Tab / All 6 Archive Modules / Single Record Extract)
  const handleDownloadArchivePdf = async (
    scope: 'current_tab' | 'all_tabs' | 'single',
    singleRecord?: { type: 'consumer' | 'meter' | 'reading' | 'bill' | 'payment' | 'audit'; data: any }
  ) => {
    setIsExportingPdf(true);
    try {
      const isPortrait = scope === 'single';
      const doc = new jsPDF({
        orientation: isPortrait ? 'portrait' : 'landscape',
        unit: 'mm',
        format: 'a4',
      });

      const pageWidth = isPortrait ? 210 : 297;
      const pageHeight = isPortrait ? 297 : 210;
      const pageMargin = 12;

      const [twdLogoData, phLogoData] = await Promise.all([
        loadImageAsPngDataUrl(ARCHIVE_LOGO_URL, ARCHIVE_FALLBACK_LOGO_URL, 3500),
        loadImageAsPngDataUrl(ARCHIVE_PH_SEAL_URL, undefined, 3500),
      ]);

      const renderArchiveHeader = (docTitle: string, subTitle: string) => {
        if (twdLogoData) {
          try {
            doc.addImage(twdLogoData, 'PNG', pageMargin, 6, 17, 17);
          } catch {}
        }
        if (phLogoData) {
          try {
            doc.addImage(phLogoData, 'PNG', pageWidth - pageMargin - 17, 6, 17, 17);
          } catch {}
        }

        doc.setTextColor(15, 23, 42);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.5);
        doc.text('REPUBLIC OF THE PHILIPPINES', pageWidth / 2, 9.5, { align: 'center' });
        doc.setFontSize(13);
        doc.text('TAGOLOAN WATER DISTRICT', pageWidth / 2, 14.8, { align: 'center' });
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.5);
        doc.setTextColor(71, 85, 105);
        doc.text('Poblacion, Tagoloan, Misamis Oriental 9001  |  Tel: (088) 890-4946', pageWidth / 2, 19, { align: 'center' });

        doc.setDrawColor(15, 23, 42);
        doc.setLineWidth(0.45);
        doc.line(pageMargin, 24.5, pageWidth - pageMargin, 24.5);
        doc.setLineWidth(0.15);
        doc.line(pageMargin, 25.5, pageWidth - pageMargin, 25.5);

        doc.setTextColor(15, 23, 42);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(10.5);
        doc.text(docTitle, pageWidth / 2, 31, { align: 'center' });

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.5);
        doc.setTextColor(71, 85, 105);
        doc.text(subTitle, pageWidth / 2, 35.5, { align: 'center' });
      };

      const generatedAt = new Date().toLocaleString();
      const filterDesc = searchQuery ? `Filter: "${searchQuery}"` : 'Complete Active Scope';

      if (scope === 'single' && singleRecord) {
        renderArchiveHeader(
          `OFFICIAL RECORD EXTRACT - ${singleRecord.type.toUpperCase()}`,
          `Generated: ${generatedAt}  |  Tagoloan Water District Central Archive`
        );
        const rows = buildSingleRecordPdfRows(singleRecord);
        autoTable(doc, {
          head: [['ARCHIVE FIELD', 'RECORDED OFFICIAL VALUE']],
          body: rows,
          startY: 41,
          theme: 'grid',
          styles: { overflow: 'linebreak', valign: 'middle' },
          headStyles: {
            fillColor: [15, 23, 42],
            textColor: [255, 255, 255],
            fontStyle: 'bold',
            fontSize: 8.5,
            cellPadding: 2.6,
          },
          bodyStyles: {
            fontSize: 8.5,
            textColor: [15, 23, 42],
            cellPadding: 2.5,
          },
          columnStyles: {
            0: { fontStyle: 'bold', cellWidth: 58, fillColor: [241, 245, 249] },
          },
          margin: { left: pageMargin, right: pageMargin, bottom: 24 },
        });
      } else {
        const modulesToExport =
          scope === 'all_tabs'
            ? ALL_ARCHIVE_MODULES
            : ALL_ARCHIVE_MODULES.filter((m) => m.key === recordsTab);

        modulesToExport.forEach((mod, idx) => {
          if (idx > 0) doc.addPage();
          const heading =
            scope === 'all_tabs'
              ? `ARCHIVE MODULE ${idx + 1} OF ${modulesToExport.length} - ${mod.title}`
              : mod.title;
          renderArchiveHeader(heading, `Generated: ${generatedAt}  |  ${filterDesc}  |  ${mod.subtitle}`);

          const { head, body } = buildArchivePdfTable(mod.key);
          const colCount = head[0]?.length || 6;
          autoTable(doc, {
            head,
            body,
            startY: 41,
            theme: 'grid',
            tableWidth: 'auto',
            styles: { overflow: 'linebreak', valign: 'middle' },
            headStyles: {
              fillColor: [15, 23, 42],
              textColor: [255, 255, 255],
              fontStyle: 'bold',
              fontSize: colCount >= 8 ? 6.8 : 7.5,
              cellPadding: 2,
            },
            bodyStyles: {
              fontSize: colCount >= 8 ? 6.6 : 7.2,
              textColor: [30, 41, 59],
              cellPadding: 1.8,
            },
            alternateRowStyles: {
              fillColor: [248, 250, 252],
            },
            margin: { left: pageMargin, right: pageMargin, bottom: 22 },
          });
        });
      }

      // Official Certification & Signatories (Only General Manager is pre-filled; others blank for fill-in)
      const finalY = (doc as any).lastAutoTable?.finalY || 140;
      let sigY = finalY + 14;
      const maxSigY = pageHeight - 36;
      if (sigY > maxSigY) {
        doc.addPage();
        sigY = 26;
      }

      const usableW = pageWidth - pageMargin * 2;
      const colGap = isPortrait ? 8 : 14;
      const colW = (usableW - colGap * 2) / 3;
      const x1 = pageMargin;
      const x2 = pageMargin + colW + colGap;
      const x3 = pageMargin + (colW + colGap) * 2;

      doc.setDrawColor(51, 65, 85);
      doc.setLineWidth(0.3);

      // Column 1: Blank fill-in
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.2);
      doc.setTextColor(30, 41, 59);
      doc.text('PREPARED & VERIFIED BY:', x1, sigY);
      doc.line(x1, sigY + 13, x1 + colW, sigY + 13);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.5);
      doc.setTextColor(100, 116, 139);
      doc.text('Signature over Printed Name', x1, sigY + 17);

      // Column 2: Blank fill-in
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.2);
      doc.setTextColor(30, 41, 59);
      doc.text('REVIEWED BY:', x2, sigY);
      doc.line(x2, sigY + 13, x2 + colW, sigY + 13);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.5);
      doc.setTextColor(100, 116, 139);
      doc.text('Signature over Printed Name', x2, sigY + 17);

      // Column 3: Official General Manager
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.2);
      doc.setTextColor(30, 41, 59);
      doc.text('CERTIFIED CORRECT & APPROVED BY:', x3, sigY);
      doc.line(x3, sigY + 13, x3 + colW, sigY + 13);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.2);
      doc.setTextColor(15, 23, 42);
      doc.text(OFFICIAL_GENERAL_MANAGER_NAME, x3, sigY + 17.2);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.6);
      doc.setTextColor(71, 85, 105);
      doc.text(`${OFFICIAL_GENERAL_MANAGER_TITLE}, Tagoloan Water District`, x3, sigY + 20.8);

      // Page footers across all pages
      const totalPages = (doc as any).internal.getNumberOfPages();
      for (let i = 1; i <= totalPages; i++) {
        doc.setPage(i);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6.5);
        doc.setTextColor(148, 163, 184);
        doc.text(
          `Tagoloan Water District Central Archive | Republic of the Philippines | Page ${i} of ${totalPages}`,
          pageMargin,
          pageHeight - 6
        );
        doc.text(
          'OFFICIAL ARCHIVE RECORD COPY',
          pageWidth - pageMargin,
          pageHeight - 6,
          { align: 'right' }
        );
      }

      const dateTag = new Date().toISOString().split('T')[0];
      const fileName =
        scope === 'single' && singleRecord
          ? `TWD_Record_${singleRecord.type.toUpperCase()}_${dateTag}.pdf`
          : scope === 'all_tabs'
          ? `TWD_All_Archive_Records_${dateTag}.pdf`
          : `TWD_${recordsTab.toUpperCase()}_Archive_${dateTag}.pdf`;

      doc.save(fileName);
      toast.success('Archive PDF Downloaded', `${fileName} has been generated and saved.`);
    } catch (err) {
      console.error('Error generating archive PDF:', err);
      toast.error('PDF Export Failed', 'Unable to generate the archive PDF. Please try again.');
    } finally {
      setIsExportingPdf(false);
    }
  };

  const pendingConsumersCount = consumers.filter(
    (c) =>
      !c.accountNumber ||
      c.accountNumber.trim() === '' ||
      c.accountNumber.toUpperCase().startsWith('PENDING') ||
      isPendingConsumerStatus(c.status)
  ).length;
  const unassignedMetersCount = meters.filter((m) => !m.linkedAccountNumber).length;
  const pendingReadingsCount = readings.filter((r) => r.status !== 'verified').length;
  const unpaidBillsCount = Math.max(0, bills.length - paidBills.length);

  const activeSummaryItems: { label: string; value: string; tone?: string }[] =
    recordsTab === 'consumers'
      ? [
          { label: 'Total Consumers', value: totalConsumers.toLocaleString() },
          { label: 'Active Accounts', value: activeConsumers.toLocaleString(), tone: 'text-emerald-400' },
          { label: 'Pending ID Issuance', value: pendingConsumersCount.toLocaleString(), tone: pendingConsumersCount > 0 ? 'text-amber-400' : 'text-slate-300' },
        ]
      : recordsTab === 'meters'
        ? [
            { label: 'Total Water Meters', value: totalMeters.toLocaleString() },
            { label: 'Operational', value: activeMeters.toLocaleString(), tone: 'text-emerald-400' },
            { label: 'Unassigned Stock', value: unassignedMetersCount.toLocaleString(), tone: 'text-sky-400' },
          ]
        : recordsTab === 'readings'
          ? [
              { label: 'Total Readings', value: totalReadings.toLocaleString() },
              { label: 'Verified', value: verifiedReadings.toLocaleString(), tone: 'text-emerald-400' },
              { label: 'Awaiting Verification', value: pendingReadingsCount.toLocaleString(), tone: pendingReadingsCount > 0 ? 'text-amber-400' : 'text-slate-300' },
            ]
          : recordsTab === 'bills'
            ? [
                { label: 'Total Issued Bills', value: bills.length.toLocaleString() },
                { label: 'Paid / Settled', value: paidBills.length.toLocaleString(), tone: 'text-emerald-400' },
                { label: 'Unpaid / Pending', value: unpaidBillsCount.toLocaleString(), tone: unpaidBillsCount > 0 ? 'text-amber-400' : 'text-slate-300' },
              ]
            : recordsTab === 'payments'
              ? [
                  { label: 'Official Receipts', value: paidBills.length.toLocaleString() },
                  {
                    label: 'Total Collected',
                    value: `₱${totalCollectedAmount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
                    tone: 'text-emerald-400',
                  },
                  { label: 'Matching Filter', value: filteredPayments.length.toLocaleString(), tone: 'text-sky-400' },
                ]
              : [
                  { label: 'Recorded Events', value: auditLogs.length.toLocaleString() },
                  {
                    label: 'Operators Logged',
                    value: new Set(auditLogs.map((a) => a.userName).filter(Boolean)).size.toLocaleString(),
                    tone: 'text-sky-400',
                  },
                  { label: 'Matching Filter', value: filteredAuditLogs.length.toLocaleString() },
                ];

  return (
    <div className="space-y-4" id="records-archive-view">
      {/* 1. CLEAN CONTEXTUAL SUMMARY BAR (Shows only metrics for the active tab) */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl px-5 py-4 grid grid-cols-1 sm:grid-cols-3 gap-4 sm:gap-0 sm:divide-x sm:divide-slate-800">
        {activeSummaryItems.map((item, idx) => (
          <div key={item.label} className={`${idx > 0 ? 'sm:pl-6' : ''} ${idx < activeSummaryItems.length - 1 ? 'sm:pr-6' : ''}`}>
            <span className="block text-xs text-slate-400">{item.label}</span>
            <span className={`block text-xl font-bold font-mono tabular-nums mt-0.5 ${item.tone || 'text-white'}`}>
              {item.value}
            </span>
          </div>
        ))}
      </div>

      {/* 2. UNIFIED SEARCH, FILTER & EXPORT BAR + DATA TABLE */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
        {/* Clean Toolbar */}
        <div className="p-4 sm:px-5 border-b border-slate-800 flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3">
          <div className="flex flex-col sm:flex-row flex-1 items-stretch sm:items-center gap-2.5">
            <div className="flex-1 max-w-lg w-full">
              <SmartSearchBar
                variant="dark"
                value={searchQuery}
                onChange={setSearchQuery}
                resultCount={activeFilteredCount}
                totalCount={activeTotalCount}
                placeholder={`Search ${recordsTab} by name, account #, meter #, barangay, or date...`}
                id="records-archive-smart-search"
              />
            </div>

            {recordsTab === 'consumers' && (
              <select
                value={classificationFilter}
                onChange={(e) => setClassificationFilter(e.target.value as any)}
                aria-label="Filter by account type"
                className="w-full sm:w-auto bg-slate-950 border border-slate-700/80 rounded-xl text-slate-200 text-sm py-2 px-3 focus:outline-none focus:border-sky-500 cursor-pointer"
              >
                <option value="all">All Account Types</option>
                <option value="Residential">Residential</option>
                <option value="Commercial">Commercial</option>
              </select>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between sm:justify-end gap-2 shrink-0">
            <span className="text-xs font-mono tabular-nums text-slate-400 mr-1">
              {activeFilteredCount} of {activeTotalCount}
            </span>

            <button
              type="button"
              onClick={() => handleDownloadArchivePdf('current_tab')}
              disabled={isExportingPdf}
              className="px-3.5 py-2 bg-blue-600 hover:bg-blue-500 text-white font-medium text-xs sm:text-sm rounded-xl transition inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-50"
              title={`Download PDF of all ${activeFilteredCount} filtered records`}
            >
              <FileDown className="h-4 w-4 shrink-0" />
              <span>{isExportingPdf ? 'Generating...' : 'PDF'}</span>
            </button>

            <button
              type="button"
              onClick={() => setArchivePrintState({ scope: 'current_tab' })}
              className="px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-slate-100 font-medium text-xs sm:text-sm rounded-xl border border-slate-700 transition inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              title={`Print all ${activeFilteredCount} filtered records in this tab`}
            >
              <Printer className="h-4 w-4 text-sky-400 shrink-0" />
              <span>Print</span>
            </button>

            <button
              type="button"
              onClick={handleExportCurrentView}
              className="px-3.5 py-2 bg-slate-950 hover:bg-slate-800 text-slate-200 font-medium text-xs sm:text-sm rounded-xl border border-slate-800 transition inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Download className="h-4 w-4 text-slate-400 shrink-0" />
              <span>CSV</span>
            </button>

            <button
              type="button"
              onClick={() => setArchivePrintState({ scope: 'all_tabs' })}
              className="px-3 py-2 bg-slate-950 hover:bg-slate-800 text-slate-300 hover:text-white font-medium text-xs sm:text-sm rounded-xl border border-slate-800 transition inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              title="Print all 6 archive modules together in one master document"
            >
              <Layers className="h-4 w-4 text-emerald-400 shrink-0" />
              <span>Print All</span>
            </button>
          </div>
        </div>

        {/* SUBTAB A: CONSUMERS ARCHIVE */}
        {recordsTab === 'consumers' && (() => {
          const safePage = Math.min(currentPage, Math.max(1, Math.ceil(filteredConsumers.length / 10)));
          const paginatedConsumers = filteredConsumers.slice((safePage - 1) * 10, safePage * 10);
          return (
            <div>
              <div className="overflow-x-auto">
                <table className="min-w-full text-sm text-left">
                  <thead className="bg-slate-950/60 text-slate-400 text-xs font-medium border-b border-slate-800">
                    <tr>
                      <th className="px-5 py-3">Account #</th>
                      <th className="px-5 py-3">Consumer Name</th>
                      <th className="px-5 py-3">Service Address</th>
                      <th className="px-5 py-3">Meter #</th>
                      <th className="px-5 py-3">Account Type</th>
                      <th className="px-5 py-3 text-right">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70 text-slate-200">
                    {paginatedConsumers.map((c, cIdx) => {
                      const isPending =
                        !c.accountNumber ||
                        c.accountNumber.trim() === '' ||
                        c.accountNumber.toUpperCase().startsWith('PENDING') ||
                        c.accountNumber.toUpperCase() === 'PENDING ADMIN ISSUANCE' ||
                        isPendingConsumerStatus(c.status);
                      const statusText = isPending
                        ? 'Pending ID'
                        : c.status === 'active'
                          ? 'Active'
                          : c.status === 'Disconnection Notice' || (c.status as string) === 'disconnection_notice'
                            ? 'Disconnection Notice'
                            : c.status;
                      const statusTone = isPending
                        ? 'text-amber-400'
                        : c.status === 'active'
                          ? 'text-emerald-400'
                          : 'text-rose-400';

                      return (
                        <tr
                          key={`rec-cons-${c.id || c.accountNumber || c.email || c.applicationNumber || 'cons'}-${cIdx}`}
                          onClick={() => setSelectedArchiveRecord({ type: 'consumer', data: c })}
                          title="Click to inspect full consumer record"
                          className="hover:bg-slate-800/50 transition cursor-pointer"
                        >
                          <td className="px-5 py-3.5 font-mono tabular-nums text-xs font-medium whitespace-nowrap">
                            {isPending ? (
                              <span className="text-amber-400">Pending ID</span>
                            ) : (
                              <span className="text-sky-400">{c.accountNumber}</span>
                            )}
                          </td>
                          <td className="px-5 py-3.5">
                            <div className="font-medium text-white">{c.name}</div>
                            {c.businessName && (
                              <div className="text-xs text-slate-400 mt-0.5">{c.businessName}</div>
                            )}
                          </td>
                          <td className="px-5 py-3.5 text-slate-300 text-xs max-w-[260px] truncate">
                            {c.address}
                          </td>
                          <td className="px-5 py-3.5 font-mono tabular-nums text-xs text-slate-300 whitespace-nowrap">
                            {c.meterNumber && c.meterNumber !== 'Pending' ? (
                              c.meterNumber
                            ) : (
                              <span className="text-amber-400">Pending</span>
                            )}
                          </td>
                          <td className="px-5 py-3.5 text-xs text-slate-300 whitespace-nowrap">
                            {c.consumerType || 'Residential'}
                          </td>
                          <td className="px-5 py-3.5 text-right whitespace-nowrap">
                            <span className={`text-xs font-medium ${statusTone}`}>{statusText}</span>
                          </td>
                        </tr>
                      );
                    })}
                    {filteredConsumers.length === 0 && (
                      <tr>
                        <td colSpan={6} className="px-6 py-12 text-center text-sm text-slate-400">
                          No consumers match your search.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              <TablePagination
                currentPage={safePage}
                totalItems={filteredConsumers.length}
                pageSize={10}
                onPageChange={setCurrentPage}
                itemName="consumers"
              />
            </div>
          );
        })()}

        {/* SUBTAB B: METERS INVENTORY */}
        {recordsTab === 'meters' && (() => {
          const safePage = Math.min(currentPage, Math.max(1, Math.ceil(filteredMeters.length / 10)));
          const paginatedMeters = filteredMeters.slice((safePage - 1) * 10, safePage * 10);
          return (
            <div>
              <div className="overflow-x-auto">
                <table className="min-w-full text-sm text-left">
                  <thead className="bg-slate-950/60 text-slate-400 text-xs font-medium border-b border-slate-800">
                    <tr>
                      <th className="px-5 py-3">Meter Tag #</th>
                      <th className="px-5 py-3">Brand / Model</th>
                      <th className="px-5 py-3">Installed Date</th>
                      <th className="px-5 py-3">Assigned Account</th>
                      <th className="px-5 py-3 text-right">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70 text-slate-200">
                    {paginatedMeters.map((m, mIdx) => {
                      const statusTone =
                        m.status === 'active'
                          ? 'text-emerald-400'
                          : m.status === 'maintenance'
                            ? 'text-amber-400'
                            : m.status === 'inactive'
                              ? 'text-slate-400'
                              : 'text-rose-400';
                      const statusLabel =
                        m.status === 'maintenance'
                          ? 'Under Maintenance'
                          : m.status === 'active'
                            ? 'Active'
                            : m.status === 'inactive'
                              ? 'Inactive'
                              : m.status;
                      return (
                        <tr
                          key={`rec-meter-${m.meterNumber || m.id || mIdx}`}
                          onClick={() => setSelectedArchiveRecord({ type: 'meter', data: m })}
                          title="Click to inspect full water meter record"
                          className="hover:bg-slate-800/50 transition cursor-pointer"
                        >
                          <td className="px-5 py-3.5 font-mono tabular-nums text-xs font-medium text-white whitespace-nowrap">
                            {m.meterNumber}
                          </td>
                          <td className="px-5 py-3.5 text-slate-200">{m.brand}</td>
                          <td className="px-5 py-3.5 font-mono tabular-nums text-xs text-slate-400 whitespace-nowrap">
                            {m.installationDate || '—'}
                          </td>
                          <td className="px-5 py-3.5 font-mono tabular-nums text-xs whitespace-nowrap">
                            {m.linkedAccountNumber ? (
                              <span className="text-sky-400">{m.linkedAccountNumber}</span>
                            ) : (
                              <span className="text-slate-500">Unassigned</span>
                            )}
                          </td>
                          <td className="px-5 py-3.5 text-right whitespace-nowrap">
                            <span className={`text-xs font-medium ${statusTone}`}>{statusLabel}</span>
                          </td>
                        </tr>
                      );
                    })}
                    {filteredMeters.length === 0 && (
                      <tr>
                        <td colSpan={5} className="px-6 py-12 text-center text-sm text-slate-400">
                          No water meters match your search.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              <TablePagination
                currentPage={safePage}
                totalItems={filteredMeters.length}
                pageSize={10}
                onPageChange={setCurrentPage}
                itemName="water meters"
              />
            </div>
          );
        })()}

        {/* SUBTAB C: READINGS TRAIL */}
        {recordsTab === 'readings' && (() => {
          const safePage = Math.min(currentPage, Math.max(1, Math.ceil(filteredReadings.length / 10)));
          const paginatedReadings = filteredReadings.slice((safePage - 1) * 10, safePage * 10);
          return (
            <div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left min-w-[820px]">
                  <thead className="bg-slate-950/60 text-slate-400 text-xs font-medium border-b border-slate-800">
                    <tr>
                      <th className="px-5 py-3">Consumer</th>
                      <th className="px-4 py-3">Meter Dial</th>
                      <th className="px-4 py-3 text-right">Usage</th>
                      <th className="px-4 py-3">Date &amp; Reader</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-5 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70 text-slate-200">
                    {paginatedReadings.map((r, rIdx) => {
                      const statusTone =
                        r.status === 'verified'
                          ? 'text-emerald-400'
                          : r.status === 'pending'
                            ? 'text-amber-400'
                            : 'text-rose-400';
                      const statusLabel =
                        r.status === 'verified'
                          ? 'Verified'
                          : r.status === 'pending'
                            ? 'Pending'
                            : r.status === 'flagged_abnormal'
                              ? 'Flagged'
                              : r.status;
                      return (
                        <tr
                          key={`rec-reading-${r.id || rIdx}`}
                          onClick={() => setSelectedArchiveRecord({ type: 'reading', data: r })}
                          title="Click to inspect full meter reading record"
                          className="hover:bg-slate-800/50 transition cursor-pointer"
                        >
                          <td className="px-5 py-3.5">
                            <div className="font-medium text-white">{r.consumerName}</div>
                            <div className="text-xs font-mono tabular-nums text-sky-400 mt-0.5">
                              {r.accountNumber}
                            </div>
                          </td>
                          <td className="px-4 py-3.5 font-mono tabular-nums text-xs text-slate-300 whitespace-nowrap">
                            {formatOdometerReading(r.previousReading)} →{' '}
                            <span className="text-white font-medium">
                              {formatOdometerReading(r.currentReading)}
                            </span>
                          </td>
                          <td className="px-4 py-3.5 font-mono tabular-nums text-sm font-semibold text-sky-400 text-right whitespace-nowrap">
                            {r.consumption} m³
                          </td>
                          <td className="px-4 py-3.5 text-xs">
                            <div className="font-mono tabular-nums text-slate-300">{r.readingDate}</div>
                            <div className="text-slate-500 mt-0.5">{r.meterReaderName || 'Field Reader'}</div>
                          </td>
                          <td className="px-4 py-3.5 whitespace-nowrap">
                            <span className={`text-xs font-medium ${statusTone}`}>{statusLabel}</span>
                          </td>
                          <td className="px-5 py-3.5 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-2">
                              {r.status !== 'verified' && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleVerifyReading(r.id, 'verified');
                                  }}
                                  className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-500 text-white font-medium text-xs rounded-lg transition inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <CheckCircle className="h-3.5 w-3.5" />
                                  <span>Verify</span>
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleDeleteReading(r.id);
                                }}
                                className="px-2.5 py-1 text-rose-400 hover:text-rose-300 hover:bg-rose-500/10 font-medium text-xs rounded-lg transition cursor-pointer"
                              >
                                Delete
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                    {filteredReadings.length === 0 && (
                      <tr>
                        <td colSpan={6} className="px-6 py-12 text-center text-sm text-slate-400">
                          No meter readings match your search.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              <TablePagination
                currentPage={safePage}
                totalItems={filteredReadings.length}
                pageSize={10}
                onPageChange={setCurrentPage}
                itemName="meter readings"
              />
            </div>
          );
        })()}

        {/* SUBTAB D: BILLS LEDGER */}
        {recordsTab === 'bills' && (() => {
          const safePage = Math.min(currentPage, Math.max(1, Math.ceil(filteredBills.length / 10)));
          const paginatedBills = filteredBills.slice((safePage - 1) * 10, safePage * 10);
          return (
            <div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px] text-sm text-left">
                  <thead className="bg-slate-950/60 text-slate-400 text-xs font-medium border-b border-slate-800">
                    <tr>
                      <th className="px-5 py-3">Billing Month</th>
                      <th className="px-5 py-3">Consumer</th>
                      <th className="px-5 py-3 text-right">Usage</th>
                      <th className="px-5 py-3 text-right">Bill Amount</th>
                      <th className="px-5 py-3 text-right">Payment Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70 text-slate-200">
                    {paginatedBills.map((r, bIdx) => {
                      const totalBill = calculateCostOf(r, r.classification);
                      const payStatus = r.paymentStatus || 'unpaid';
                      const payTone =
                        payStatus === 'paid'
                          ? 'text-emerald-400'
                          : payStatus === 'partial'
                            ? 'text-sky-400'
                            : 'text-amber-400';
                      const payLabel =
                        payStatus === 'paid'
                          ? 'Paid'
                          : payStatus === 'partial'
                            ? 'Partial'
                            : 'Unpaid';
                      return (
                        <tr
                          key={`rec-bill-${r.id || bIdx}`}
                          onClick={() => setSelectedArchiveRecord({ type: 'bill', data: r })}
                          title="Click to inspect full bill details"
                          className="hover:bg-slate-800/50 transition cursor-pointer"
                        >
                          <td className="px-5 py-3.5 text-slate-200 whitespace-nowrap">
                            {r.billingPeriod || 'Current Period'}
                          </td>
                          <td className="px-5 py-3.5">
                            <div className="font-medium text-white">{r.consumerName}</div>
                            <div className="text-xs font-mono tabular-nums text-sky-400 mt-0.5">
                              {r.accountNumber}
                            </div>
                          </td>
                          <td className="px-5 py-3.5 font-mono tabular-nums text-xs text-slate-300 text-right whitespace-nowrap">
                            {r.consumption} m³
                          </td>
                          <td className="px-5 py-3.5 font-mono tabular-nums font-semibold text-white text-right whitespace-nowrap">
                            ₱{totalBill.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </td>
                          <td className="px-5 py-3.5 text-right whitespace-nowrap">
                            <span className={`text-xs font-medium ${payTone}`}>{payLabel}</span>
                          </td>
                        </tr>
                      );
                    })}
                    {filteredBills.length === 0 && (
                      <tr>
                        <td colSpan={5} className="px-6 py-12 text-center text-sm text-slate-400">
                          No water bills match your search.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              <TablePagination
                currentPage={safePage}
                totalItems={filteredBills.length}
                pageSize={10}
                onPageChange={setCurrentPage}
                itemName="water bills"
              />
            </div>
          );
        })()}

        {/* SUBTAB E: PAYMENT RECEIPTS LOG */}
        {recordsTab === 'payments' && (() => {
          const safePage = Math.min(currentPage, Math.max(1, Math.ceil(filteredPayments.length / 10)));
          const paginatedPayments = filteredPayments.slice((safePage - 1) * 10, safePage * 10);
          return (
            <div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[780px] text-sm text-left">
                  <thead className="bg-slate-950/60 text-slate-400 text-xs font-medium border-b border-slate-800">
                    <tr>
                      <th className="px-5 py-3">Receipt #</th>
                      <th className="px-5 py-3">Date Paid</th>
                      <th className="px-5 py-3">Consumer</th>
                      <th className="px-5 py-3">Method</th>
                      <th className="px-5 py-3 text-right">Amount Paid</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70 text-slate-200">
                    {paginatedPayments.map((r, pIdx) => {
                      const totalBill =
                        r.paidAmount && r.paidAmount > 0
                          ? r.paidAmount
                          : calculateCostOf(r, r.classification);
                      return (
                        <tr
                          key={`rec-paid-${r.id || r.transactionId || r.orNumber || pIdx}`}
                          onClick={() => setSelectedArchiveRecord({ type: 'payment', data: r })}
                          title="Click to inspect full payment receipt"
                          className="hover:bg-slate-800/50 transition cursor-pointer"
                        >
                          <td className="px-5 py-3.5 font-mono tabular-nums text-xs font-medium text-emerald-400 whitespace-nowrap">
                            {r.orNumber || r.transactionId || r.paymentReference || 'OR-OFFICIAL'}
                          </td>
                          <td className="px-5 py-3.5 font-mono tabular-nums text-xs text-slate-300 whitespace-nowrap">
                            {r.paymentDate || r.readingDate}
                          </td>
                          <td className="px-5 py-3.5">
                            <div className="font-medium text-white">{r.consumerName}</div>
                            <div className="text-xs font-mono tabular-nums text-sky-400 mt-0.5">
                              {r.accountNumber}
                            </div>
                          </td>
                          <td className="px-5 py-3.5 text-xs text-slate-300 whitespace-nowrap">
                            {r.paymentMethod || 'Cash'}
                          </td>
                          <td className="px-5 py-3.5 font-mono tabular-nums font-semibold text-emerald-400 text-right whitespace-nowrap">
                            ₱{totalBill.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </td>
                        </tr>
                      );
                    })}
                    {filteredPayments.length === 0 && (
                      <tr>
                        <td colSpan={5} className="px-6 py-12 text-center text-sm text-slate-400">
                          No payment receipts match your search.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              <TablePagination
                currentPage={safePage}
                totalItems={filteredPayments.length}
                pageSize={10}
                onPageChange={setCurrentPage}
                itemName="payment receipts"
              />
            </div>
          );
        })()}

        {/* SUBTAB F: ACTIVITY LOG / SECURITY AUDIT */}
        {recordsTab === 'audit' && (() => {
          const safePage = Math.min(currentPage, Math.max(1, Math.ceil(filteredAuditLogs.length / 10)));
          const paginatedAuditLogs = filteredAuditLogs.slice((safePage - 1) * 10, safePage * 10);
          return (
            <div>
              <div className="overflow-x-auto">
                <table className="min-w-full text-sm text-left">
                  <thead className="bg-slate-950/60 text-slate-400 text-xs font-medium border-b border-slate-800">
                    <tr>
                      <th className="px-5 py-3">Date &amp; Time</th>
                      <th className="px-5 py-3">User</th>
                      <th className="px-5 py-3">Action</th>
                      <th className="px-5 py-3">Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70 text-slate-200">
                    {paginatedAuditLogs.map((log, lIdx) => (
                      <tr
                        key={`rec-audit-${log.id || `${log.timestamp}-${lIdx}`}`}
                        onClick={() => setSelectedArchiveRecord({ type: 'audit', data: log })}
                        title="Click to inspect full activity log entry"
                        className="hover:bg-slate-800/50 transition cursor-pointer"
                      >
                        <td className="px-5 py-3.5 font-mono tabular-nums text-xs text-slate-400 whitespace-nowrap">
                          {new Date(log.timestamp).toLocaleString()}
                        </td>
                        <td className="px-5 py-3.5 font-medium text-white whitespace-nowrap">
                          {log.userName}
                        </td>
                        <td className="px-5 py-3.5 text-xs font-medium text-sky-400 whitespace-nowrap">
                          {log.action}
                        </td>
                        <td className="px-5 py-3.5 text-xs text-slate-300 max-w-md truncate">
                          {log.details}
                        </td>
                      </tr>
                    ))}
                    {filteredAuditLogs.length === 0 && (
                      <tr>
                        <td colSpan={4} className="px-6 py-12 text-center text-sm text-slate-400">
                          No activity log entries match your search.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              <TablePagination
                currentPage={safePage}
                totalItems={filteredAuditLogs.length}
                pageSize={10}
                onPageChange={setCurrentPage}
                itemName="activity entries"
              />
            </div>
          );
        })()}
      </div>

      {/* Interactive Archive Record Complete Details Modal */}
      {selectedArchiveRecord && (() => {
        const { type, data } = selectedArchiveRecord;
        const modalTitle =
          type === 'consumer'
            ? 'Consumer Account Details'
            : type === 'meter'
              ? 'Water Meter Details'
              : type === 'reading'
                ? 'Meter Reading Details'
                : type === 'bill'
                  ? 'Water Bill Details'
                  : type === 'payment'
                    ? 'Payment Receipt Details'
                    : 'Activity Log Details';

        const recordIdentifier =
          type === 'consumer'
            ? data.accountNumber || data.applicationNumber || 'Pending ID'
            : type === 'meter'
              ? `Meter #${data.meterNumber}`
              : type === 'audit'
                ? new Date(data.timestamp).toLocaleString()
                : `#${data.orNumber || data.transactionId || data.id || 'N/A'}`;

        const detailRows: { label: string; value: string; mono?: boolean; tone?: string; fullWidth?: boolean }[] =
          type === 'consumer'
            ? [
                { label: 'Consumer Name', value: data.name || 'N/A' },
                { label: 'Account Number', value: data.accountNumber || 'Pending ID', mono: true, tone: 'text-sky-400' },
                { label: 'Meter Number', value: data.meterNumber || 'Pending Meter', mono: true },
                { label: 'Account Type', value: data.consumerType || 'Residential' },
                { label: 'Mobile Number', value: data.contactNumber || 'N/A', mono: true },
                { label: 'Email Address', value: data.email || 'N/A' },
                { label: 'Service Address', value: data.address || 'N/A', fullWidth: true },
                { label: 'Status', value: String(data.status || 'active'), tone: data.status === 'active' ? 'text-emerald-400' : 'text-amber-400' },
                ...(data.applicationNumber ? [{ label: 'Application Number', value: data.applicationNumber, mono: true }] : []),
              ]
            : type === 'meter'
              ? [
                  { label: 'Meter Tag Number', value: data.meterNumber || 'N/A', mono: true },
                  { label: 'Brand / Manufacturer', value: data.brand || 'N/A' },
                  { label: 'Installed Date', value: data.installationDate || 'N/A', mono: true },
                  { label: 'Assigned Account', value: data.linkedAccountNumber || 'Unassigned', mono: true, tone: 'text-sky-400' },
                  { label: 'Status', value: data.status === 'maintenance' ? 'Under Maintenance' : String(data.status || 'active') },
                  { label: 'Last Dial Reading', value: formatOdometerReading(data.lastReadingValue ?? 0), mono: true },
                  ...(data.remarks ? [{ label: 'Remarks', value: data.remarks, fullWidth: true }] : []),
                ]
              : type === 'audit'
                ? [
                    { label: 'User', value: data.userName || 'System' },
                    { label: 'Action', value: data.action || 'Event', tone: 'text-sky-400' },
                    { label: 'Timestamp', value: new Date(data.timestamp).toLocaleString(), mono: true },
                    { label: 'Client IP', value: data.ipAddress || '127.0.0.1', mono: true },
                    { label: 'Details', value: data.details || '—', fullWidth: true },
                  ]
                : (() => {
                    const assessment = getReadingTotalAssessment(
                      data,
                      data.classification === 'Commercial' ? 'Commercial' : 'Residential'
                    );
                    return [
                      { label: 'Consumer Name', value: data.consumerName || 'N/A' },
                      { label: 'Account Number', value: `#${data.accountNumber || 'N/A'}`, mono: true, tone: 'text-sky-400' },
                      { label: 'Billing Month', value: data.billingPeriod || 'Current Period' },
                      { label: 'Meter Number', value: data.meterNumber || 'N/A', mono: true },
                      {
                        label: 'Meter Dial',
                        value: `${formatOdometerReading(data.previousReading)} → ${formatOdometerReading(data.currentReading)}`,
                        mono: true,
                      },
                      {
                        label: 'Consumption',
                        value: `${data.consumption ?? 0} m³ (${data.classification || 'Residential'})`,
                        mono: true,
                        tone: 'text-sky-400',
                      },
                      { label: 'Basic Water Charge', value: `₱${assessment.basicCharge.toFixed(2)}`, mono: true },
                      { label: '2% Franchise Tax', value: `₱${assessment.franchiseTax.toFixed(2)}`, mono: true },
                      { label: 'Total Assessed Amount', value: `₱${calculateCostOf(data, data.classification).toFixed(2)}`, mono: true, tone: 'text-white' },
                      { label: 'Late Penalty (After Due)', value: `+₱${assessment.penaltyAmount.toFixed(2)}`, mono: true, tone: 'text-amber-400' },
                      { label: 'Status', value: String(data.paymentStatus || data.status || 'unpaid') },
                      { label: 'Date Recorded', value: data.paymentDate || data.readingDate || 'N/A', mono: true },
                      ...(data.orNumber || data.transactionId
                        ? [{ label: 'Receipt / Ref #', value: data.orNumber || data.transactionId, mono: true, tone: 'text-emerald-400' }]
                        : []),
                      ...(data.notes ? [{ label: 'Notes', value: data.notes, fullWidth: true }] : []),
                    ];
                  })();

        return (
          <Modal
            isOpen={true}
            onClose={() => setSelectedArchiveRecord(null)}
            size="lg"
            zIndexClass="z-50"
            ariaLabel={modalTitle}
          >
            <ModalHeader
              tone="info"
              icon={<Database className="h-4 w-4" />}
              eyebrow={<span className="font-mono tabular-nums">{recordIdentifier}</span>}
              title={modalTitle}
              onClose={() => setSelectedArchiveRecord(null)}
            />

            <ModalBody>
              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3.5 text-sm">
                {detailRows.map((row) => (
                  <div key={row.label} className={row.fullWidth ? 'sm:col-span-2 pt-2 border-t border-slate-800' : ''}>
                    <dt className="text-xs text-slate-400">{row.label}</dt>
                    <dd
                      className={`mt-0.5 font-medium break-words ${row.mono ? 'font-mono tabular-nums' : ''} ${
                        row.tone || 'text-slate-100'
                      }`}
                    >
                      {row.value}
                    </dd>
                  </div>
                ))}
              </dl>
            </ModalBody>

            <ModalFooter>
              <ModalButton
                variant="primary"
                disabled={isExportingPdf}
                onClick={() => handleDownloadArchivePdf('single', selectedArchiveRecord)}
              >
                <FileDown className="h-3.5 w-3.5" />
                <span>{isExportingPdf ? 'Generating PDF...' : 'Download PDF'}</span>
              </ModalButton>
              <ModalButton
                variant="success"
                onClick={() => {
                  const recordCopy = selectedArchiveRecord;
                  setSelectedArchiveRecord(null);
                  setArchivePrintState({ scope: 'single', singleRecord: recordCopy });
                }}
              >
                <Printer className="h-3.5 w-3.5" />
                <span>Print</span>
              </ModalButton>
              <ModalButton
                variant="secondary"
                onClick={() => setSelectedArchiveRecord(null)}
              >
                Close
              </ModalButton>
            </ModalFooter>
          </Modal>
        );
      })()}

      {/* Portaled Official Archive Print Preview Modal (Individual Record / Current Tab / All 6 Archive Modules) */}
      <Modal
        portal
        isOpen={Boolean(archivePrintState)}
        onClose={() => setArchivePrintState(null)}
        size="2xl"
        zIndexClass="z-[99999]"
        backdropClassName="fixed inset-0 z-[99999] bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-2.5 sm:p-5 overflow-hidden no-print-bg"
        dialogClassName="bg-slate-900 border border-slate-700 max-w-6xl w-full h-[90vh] max-h-[92vh] flex flex-col shadow-2xl rounded-2xl overflow-hidden text-slate-100"
        ariaLabel="Official Archive Print Preview"
      >
        {archivePrintState && (
          <>
            {/* Compact Toolbar (hidden when printing) */}
            <div className="flex-shrink-0 flex justify-between items-center px-4 sm:px-5 py-2.5 sm:py-3 bg-slate-950 border-b border-slate-800 no-print flex-wrap gap-2.5">
              <div className="flex items-center gap-3">
                <div className="h-9 w-9 bg-slate-900 rounded-xl border border-slate-700 p-1 flex items-center justify-center shrink-0">
                  <img
                    src={ARCHIVE_LOGO_URL}
                    alt="Logo"
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      (e.target as HTMLImageElement).src = ARCHIVE_FALLBACK_LOGO_URL;
                    }}
                    className="w-full h-full object-contain"
                  />
                </div>
                <div>
                  <h3 className="text-sm sm:text-base font-bold text-white tracking-tight leading-snug">
                    {archivePrintState.scope === 'single'
                      ? 'Official Individual Archive Record Print Preview'
                      : archivePrintState.scope === 'all_tabs'
                      ? 'Complete Central Archive Compendium (All 6 Modules)'
                      : `${ALL_ARCHIVE_MODULES.find(m => m.key === recordsTab)?.title || 'Archive'} Print Preview`}
                  </h3>
                  <p className="text-xs text-slate-400">
                    {archivePrintState.scope === 'single'
                      ? 'Certified Single-Record Extract · Tagoloan Water District Archive'
                      : archivePrintState.scope === 'all_tabs'
                      ? 'Unpaginated Master Printout of Consumers, Meters, Readings, Bills, Receipts & Audit Logs'
                      : `All ${activeFilteredCount} filtered records included (unpaginated master print)`}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {archivePrintState.scope !== 'single' && (
                  <div className="flex items-center bg-slate-900 border border-slate-700 p-0.5 rounded-xl">
                    <button
                      type="button"
                      onClick={() => setArchivePrintState({ scope: 'current_tab' })}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                        archivePrintState.scope === 'current_tab'
                          ? 'bg-blue-600 text-white shadow-sm'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      Current Tab ({activeFilteredCount})
                    </button>
                    <button
                      type="button"
                      onClick={() => setArchivePrintState({ scope: 'all_tabs' })}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                        archivePrintState.scope === 'all_tabs'
                          ? 'bg-emerald-600 text-white shadow-sm'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      All 6 Archive Modules
                    </button>
                  </div>
                )}

                <div className="flex items-center bg-slate-900 border border-slate-700 p-0.5 rounded-xl">
                  <button
                    type="button"
                    onClick={() => setArchivePrintTheme('dark')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center space-x-1.5 transition cursor-pointer whitespace-nowrap ${
                      archivePrintTheme === 'dark'
                        ? 'bg-blue-600 text-white shadow-sm'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <Moon className="h-3.5 w-3.5" />
                    <span>Dark Comfort View</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setArchivePrintTheme('paper')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center space-x-1.5 transition cursor-pointer whitespace-nowrap ${
                      archivePrintTheme === 'paper'
                        ? 'bg-slate-200 text-slate-950 shadow-sm'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <Sun className="h-3.5 w-3.5" />
                    <span>Paper View</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    printOfficialReportElement('official-print-document', {
                      orientation: archivePrintState.scope === 'single' ? 'portrait' : 'landscape',
                      title:
                        archivePrintState.scope === 'single'
                          ? `Tagoloan Water District - Official Record Extract (${archivePrintState.singleRecord?.type || 'Record'})`
                          : archivePrintState.scope === 'all_tabs'
                          ? 'Tagoloan Water District - Complete Central Archive Compendium'
                          : `Tagoloan Water District - ${ALL_ARCHIVE_MODULES.find(m => m.key === recordsTab)?.title || 'Archive'}`,
                    })
                  }
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs uppercase rounded-xl flex items-center space-x-1.5 shadow-md cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Printer className="h-4 w-4" />
                  <span>
                    {archivePrintState.scope === 'all_tabs'
                      ? 'Print All Records'
                      : archivePrintState.scope === 'single'
                      ? 'Print Record'
                      : 'Print Current Tab'}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={isExportingPdf}
                  onClick={() =>
                    handleDownloadArchivePdf(archivePrintState.scope, archivePrintState.singleRecord)
                  }
                  className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-100 font-bold text-xs uppercase rounded-xl border border-slate-700 flex items-center space-x-1.5 shadow-sm cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <FileDown className="h-4 w-4 text-sky-400" />
                  <span>
                    {isExportingPdf
                      ? 'Generating PDF...'
                      : archivePrintState.scope === 'all_tabs'
                      ? 'Download All (PDF)'
                      : archivePrintState.scope === 'single'
                      ? 'Download PDF'
                      : 'Download Tab (PDF)'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setArchivePrintState(null)}
                  className="p-2 bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white rounded-xl transition cursor-pointer shrink-0"
                  title="Close Preview (Esc)"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            {/* Preview Sheet Container */}
            <div className={`p-3 sm:p-6 overflow-y-auto overflow-x-auto flex-1 flex justify-center ${
              archivePrintTheme === 'dark' ? 'bg-slate-950' : 'bg-slate-900'
            }`}>
              <div
                id="official-print-document"
                className={`p-6 sm:p-8 w-full max-w-[1100px] shadow-2xl border font-sans space-y-6 ${
                  archivePrintTheme === 'dark'
                    ? 'bg-slate-900 text-slate-100 border-slate-700'
                    : 'bg-slate-50 text-slate-950 border-slate-400'
                }`}
              >
                {/* Official Dual-Logo Letterhead */}
                <div className={`print-header-center flex items-center justify-between border-b-2 pb-4 mb-4 ${
                  archivePrintTheme === 'dark' ? 'border-slate-700' : 'border-slate-900'
                }`}>
                  <div className="w-20 h-20 flex-shrink-0 flex items-center justify-center">
                    <img
                      src={ARCHIVE_LOGO_URL}
                      alt="Tagoloan Water District Seal"
                      referrerPolicy="no-referrer"
                      onError={(e) => {
                        (e.target as HTMLImageElement).src = ARCHIVE_FALLBACK_LOGO_URL;
                      }}
                      className="h-20 w-20 object-contain"
                    />
                  </div>
                  <div className="text-center flex-1 px-4">
                    <span className={`text-xs font-bold uppercase tracking-widest block ${
                      archivePrintTheme === 'dark' ? 'text-slate-300' : 'text-slate-700'
                    }`}>
                      Republic of the Philippines
                    </span>
                    <h1 className={`text-xl sm:text-2xl font-black tracking-tight mt-0.5 uppercase ${
                      archivePrintTheme === 'dark' ? 'text-white' : 'text-slate-950'
                    }`}>
                      TAGOLOAN WATER DISTRICT
                    </h1>
                    <p className={`text-xs font-medium mt-0.5 ${
                      archivePrintTheme === 'dark' ? 'text-slate-300' : 'text-slate-700'
                    }`}>
                      Poblacion, Tagoloan, Misamis Oriental 9001 • Tel: (088) 890-4946
                    </p>
                    <div className={`w-48 h-0.5 mx-auto my-2 ${
                      archivePrintTheme === 'dark' ? 'bg-blue-500' : 'bg-slate-900'
                    }`}></div>
                    <h2 className={`text-base sm:text-lg font-black uppercase tracking-tight ${
                      archivePrintTheme === 'dark' ? 'text-blue-400' : 'text-slate-950'
                    }`}>
                      {archivePrintState.scope === 'single'
                        ? `OFFICIAL RECORD EXTRACT — ${(archivePrintState.singleRecord?.type || 'RECORD').toUpperCase()}`
                        : archivePrintState.scope === 'all_tabs'
                        ? 'CENTRAL RECORDS ARCHIVE — COMPLETE MASTER COMPENDIUM'
                        : ALL_ARCHIVE_MODULES.find(m => m.key === recordsTab)?.title || 'CENTRAL RECORDS ARCHIVE'}
                    </h2>
                    <p className={`text-xs font-semibold mt-0.5 ${
                      archivePrintTheme === 'dark' ? 'text-amber-400' : 'text-slate-700'
                    }`}>
                      Generated: {new Date().toLocaleString()} {searchQuery ? `• Filter: "${searchQuery}"` : '• Complete Unfiltered / Active Scope'}
                    </p>
                  </div>
                  <div className="w-20 h-20 flex-shrink-0 flex items-center justify-center">
                    <img
                      src={ARCHIVE_PH_SEAL_URL}
                      alt="Republic of the Philippines Seal"
                      referrerPolicy="no-referrer"
                      onError={(e) => {
                        (e.target as HTMLImageElement).src = ARCHIVE_FALLBACK_LOGO_URL;
                      }}
                      className="h-20 w-20 object-contain"
                    />
                  </div>
                </div>

                {/* BODY: Single Record Extract OR Multi/Single Archive Module Tables */}
                {archivePrintState.scope === 'single' && archivePrintState.singleRecord ? (() => {
                  const { type, data } = archivePrintState.singleRecord;
                  const rows: [string, string][] =
                    type === 'consumer'
                      ? [
                          ['Account Number', data.accountNumber || 'Pending ID'],
                          ['Consumer Name', data.name || 'N/A'],
                          ['Assigned Meter #', data.meterNumber || 'Pending Meter'],
                          ['Classification', data.consumerType || 'Residential'],
                          ['Business Name (DBA)', data.businessName || '—'],
                          ['Contact Number', data.contactNumber || 'N/A'],
                          ['Email Address', data.email || 'N/A'],
                          ['Service Address', data.address || 'N/A'],
                          ['Connection Status', (data.status || 'active').toUpperCase()],
                          ['Application #', data.applicationNumber || '—'],
                        ]
                      : type === 'meter'
                      ? [
                          ['Meter Tag Number', data.meterNumber || 'N/A'],
                          ['Manufacturer / Brand', data.brand || 'N/A'],
                          ['Commissioning Date', data.installationDate || 'N/A'],
                          ['Assigned Account #', data.linkedAccountNumber || 'Unassigned'],
                          ['Operational Status', (data.status || 'active').toUpperCase()],
                          ['Last Odometer Dial', formatOdometerReading(data.lastReadingValue ?? 0)],
                          ['Remarks', data.remarks || '—'],
                        ]
                      : type === 'audit'
                      ? [
                          ['Timestamp', data.timestamp ? new Date(data.timestamp).toLocaleString() : 'N/A'],
                          ['User Operator', data.userName || 'System'],
                          ['Role', data.userRole || 'Admin'],
                          ['Action Code', data.action || 'EVENT'],
                          ['Host IP', data.ipAddress || '127.0.0.1'],
                          ['Operation Details', data.details || '—'],
                        ]
                      : [
                          ['Record ID', data.id || 'N/A'],
                          ['Account Number', data.accountNumber || 'N/A'],
                          ['Consumer Name', data.consumerName || 'N/A'],
                          ['Meter Tag Number', data.meterNumber || 'N/A'],
                          ['Billing Period', data.billingPeriod || 'Current Period'],
                          ['Odometer Dial', `${formatOdometerReading(data.previousReading)} → ${formatOdometerReading(data.currentReading)}`],
                          ['Consumption', `${data.consumption ?? 0} m³`],
                          ['Total Assessed Amount', `₱${calculateCostOf(data, data.classification).toFixed(2)}`],
                          ['Payment / Audit Status', (data.paymentStatus || data.status || 'unpaid').toUpperCase()],
                          ['Official Receipt / Ref #', data.orNumber || data.transactionId || data.paymentReference || '—'],
                          ['Date Recorded', data.paymentDate || data.readingDate || 'N/A'],
                          ['Notes', data.notes || '—'],
                        ];

                  return (
                    <table className={`w-full text-xs text-left border-collapse border ${
                      archivePrintTheme === 'dark' ? 'border-slate-700' : 'border-slate-600'
                    }`}>
                      <thead className={archivePrintTheme === 'dark' ? 'bg-slate-950 text-white' : 'bg-slate-200 text-slate-950'}>
                        <tr>
                          <th className="px-3 py-2.5 border border-slate-700 w-1/3">Archive Field</th>
                          <th className="px-3 py-2.5 border border-slate-700">Recorded Official Value</th>
                        </tr>
                      </thead>
                      <tbody className={`divide-y ${archivePrintTheme === 'dark' ? 'divide-slate-800 text-slate-200' : 'divide-slate-300 text-slate-900'}`}>
                        {rows.map(([label, val], idx) => (
                          <tr key={label} className={idx % 2 === 0
                            ? (archivePrintTheme === 'dark' ? 'bg-slate-900' : 'bg-white')
                            : (archivePrintTheme === 'dark' ? 'bg-slate-950/50' : 'bg-slate-100')
                          }>
                            <td className="px-3 py-2 font-bold uppercase text-[11px] border border-slate-700">{label}</td>
                            <td className="px-3 py-2 font-mono text-xs border border-slate-700">{val}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  );
                })() : (
                  (archivePrintState.scope === 'all_tabs'
                    ? ALL_ARCHIVE_MODULES
                    : ALL_ARCHIVE_MODULES.filter(m => m.key === recordsTab)
                  ).map((mod, modIdx) => (
                    <div
                      key={mod.key}
                      className={`space-y-3 ${
                        archivePrintState.scope === 'all_tabs' && modIdx > 0
                          ? `print-break-before pt-6 border-t-2 ${archivePrintTheme === 'dark' ? 'border-slate-700' : 'border-slate-400'}`
                          : ''
                      }`}
                    >
                      <div className={`print-avoid-break flex items-center justify-between border-b pb-2 ${
                        archivePrintTheme === 'dark' ? 'border-slate-700' : 'border-slate-400'
                      }`}>
                        <div>
                          <span className={`text-[10px] font-mono font-bold uppercase tracking-wider ${
                            archivePrintTheme === 'dark' ? 'text-emerald-400' : 'text-slate-600'
                          }`}>
                            {archivePrintState.scope === 'all_tabs'
                              ? `Archive Module ${modIdx + 1} of ${ALL_ARCHIVE_MODULES.length} • ${mod.subtitle}`
                              : mod.subtitle}
                          </span>
                          <h3 className={`text-sm sm:text-base font-black uppercase tracking-tight ${
                            archivePrintTheme === 'dark' ? 'text-white' : 'text-slate-950'
                          }`}>
                            {mod.title}
                          </h3>
                        </div>
                        <span className={`text-[11px] font-mono font-bold tabular-nums ${
                          archivePrintTheme === 'dark' ? 'text-slate-300' : 'text-slate-700'
                        }`}>
                          {mod.key === 'consumers'
                            ? `${filteredConsumers.length} records`
                            : mod.key === 'meters'
                            ? `${filteredMeters.length} records`
                            : mod.key === 'readings'
                            ? `${filteredReadings.length} records`
                            : mod.key === 'bills'
                            ? `${filteredBills.length} records`
                            : mod.key === 'payments'
                            ? `${filteredPayments.length} records`
                            : `${filteredAuditLogs.length} records`}
                        </span>
                      </div>

                      <div className="overflow-x-auto w-full">
                        {mod.key === 'consumers' && (
                          <table className={`w-full text-xs text-left border-collapse border ${archivePrintTheme === 'dark' ? 'border-slate-700' : 'border-slate-600'}`}>
                            <thead className={archivePrintTheme === 'dark' ? 'bg-slate-950 text-white' : 'bg-slate-200 text-slate-950'}>
                              <tr>
                                <th className="px-2.5 py-2 border border-slate-700">Account #</th>
                                <th className="px-2.5 py-2 border border-slate-700">Consumer Name</th>
                                <th className="px-2.5 py-2 border border-slate-700">Service Address</th>
                                <th className="px-2.5 py-2 border border-slate-700">Meter #</th>
                                <th className="px-2.5 py-2 border border-slate-700">Class</th>
                                <th className="px-2.5 py-2 text-center border border-slate-700">Status</th>
                              </tr>
                            </thead>
                            <tbody className={`divide-y ${archivePrintTheme === 'dark' ? 'divide-slate-800 text-slate-200' : 'divide-slate-300 text-slate-900'}`}>
                              {filteredConsumers.map((c, idx) => (
                                <tr key={`pr-c-${c.id || c.accountNumber || 'cons'}-${idx}`}>
                                  <td className="px-2.5 py-1.5 font-mono font-bold border border-slate-700">{c.accountNumber || 'PENDING ID'}</td>
                                  <td className="px-2.5 py-1.5 font-bold border border-slate-700">{c.name}</td>
                                  <td className="px-2.5 py-1.5 border border-slate-700">{c.address}</td>
                                  <td className="px-2.5 py-1.5 font-mono border border-slate-700">{c.meterNumber || 'Pending'}</td>
                                  <td className="px-2.5 py-1.5 border border-slate-700">{c.consumerType || 'Residential'}</td>
                                  <td className="px-2.5 py-1.5 text-center font-bold uppercase border border-slate-700">{c.status}</td>
                                </tr>
                              ))}
                              {filteredConsumers.length === 0 && (
                                <tr><td colSpan={6} className="px-4 py-4 text-center text-slate-400">No consumer records match the active filter.</td></tr>
                              )}
                            </tbody>
                          </table>
                        )}

                        {mod.key === 'meters' && (
                          <table className={`w-full text-xs text-left border-collapse border ${archivePrintTheme === 'dark' ? 'border-slate-700' : 'border-slate-600'}`}>
                            <thead className={archivePrintTheme === 'dark' ? 'bg-slate-950 text-white' : 'bg-slate-200 text-slate-950'}>
                              <tr>
                                <th className="px-2.5 py-2 border border-slate-700">Meter Tag #</th>
                                <th className="px-2.5 py-2 border border-slate-700">Brand / Model</th>
                                <th className="px-2.5 py-2 border border-slate-700">Commissioning Date</th>
                                <th className="px-2.5 py-2 border border-slate-700">Assigned Account #</th>
                                <th className="px-2.5 py-2 text-center border border-slate-700">Status</th>
                              </tr>
                            </thead>
                            <tbody className={`divide-y ${archivePrintTheme === 'dark' ? 'divide-slate-800 text-slate-200' : 'divide-slate-300 text-slate-900'}`}>
                              {filteredMeters.map((m, idx) => (
                                <tr key={`pr-m-${m.meterNumber || idx}`}>
                                  <td className="px-2.5 py-1.5 font-mono font-bold border border-slate-700">{m.meterNumber}</td>
                                  <td className="px-2.5 py-1.5 font-semibold border border-slate-700">{m.brand}</td>
                                  <td className="px-2.5 py-1.5 font-mono border border-slate-700">{m.installationDate}</td>
                                  <td className="px-2.5 py-1.5 font-mono border border-slate-700">{m.linkedAccountNumber || 'Unassigned'}</td>
                                  <td className="px-2.5 py-1.5 text-center font-bold uppercase border border-slate-700">{m.status === 'maintenance' ? 'Under Maintenance' : m.status}</td>
                                </tr>
                              ))}
                              {filteredMeters.length === 0 && (
                                <tr><td colSpan={5} className="px-4 py-4 text-center text-slate-400">No meter records match the active filter.</td></tr>
                              )}
                            </tbody>
                          </table>
                        )}

                        {mod.key === 'readings' && (
                          <table className={`w-full text-xs text-left border-collapse border ${archivePrintTheme === 'dark' ? 'border-slate-700' : 'border-slate-600'}`}>
                            <thead className={archivePrintTheme === 'dark' ? 'bg-slate-950 text-white' : 'bg-slate-200 text-slate-950'}>
                              <tr>
                                <th className="px-2.5 py-2 border border-slate-700">Reading ID</th>
                                <th className="px-2.5 py-2 border border-slate-700">Account #</th>
                                <th className="px-2.5 py-2 border border-slate-700">Consumer Name</th>
                                <th className="px-2.5 py-2 text-center border border-slate-700">Dial (Prev → Curr)</th>
                                <th className="px-2.5 py-2 text-right border border-slate-700">Volume (m³)</th>
                                <th className="px-2.5 py-2 border border-slate-700">Date</th>
                                <th className="px-2.5 py-2 border border-slate-700">Reader</th>
                                <th className="px-2.5 py-2 text-center border border-slate-700">Status</th>
                              </tr>
                            </thead>
                            <tbody className={`divide-y ${archivePrintTheme === 'dark' ? 'divide-slate-800 text-slate-200' : 'divide-slate-300 text-slate-900'}`}>
                              {filteredReadings.map((r, idx) => (
                                <tr key={`pr-r-${r.id || idx}`}>
                                  <td className="px-2.5 py-1.5 font-mono border border-slate-700">{r.id}</td>
                                  <td className="px-2.5 py-1.5 font-mono font-bold border border-slate-700">{r.accountNumber}</td>
                                  <td className="px-2.5 py-1.5 font-bold border border-slate-700">{r.consumerName}</td>
                                  <td className="px-2.5 py-1.5 font-mono text-center border border-slate-700">{formatOdometerReading(r.previousReading)} → {formatOdometerReading(r.currentReading)}</td>
                                  <td className="px-2.5 py-1.5 font-mono text-right font-bold border border-slate-700">{r.consumption} m³</td>
                                  <td className="px-2.5 py-1.5 font-mono border border-slate-700">{r.readingDate}</td>
                                  <td className="px-2.5 py-1.5 border border-slate-700">{r.meterReaderName || 'Field Reader'}</td>
                                  <td className="px-2.5 py-1.5 text-center font-bold uppercase border border-slate-700">{r.status}</td>
                                </tr>
                              ))}
                              {filteredReadings.length === 0 && (
                                <tr><td colSpan={8} className="px-4 py-4 text-center text-slate-400">No reading records match the active filter.</td></tr>
                              )}
                            </tbody>
                          </table>
                        )}

                        {mod.key === 'bills' && (
                          <table className={`w-full text-xs text-left border-collapse border ${archivePrintTheme === 'dark' ? 'border-slate-700' : 'border-slate-600'}`}>
                            <thead className={archivePrintTheme === 'dark' ? 'bg-slate-950 text-white' : 'bg-slate-200 text-slate-950'}>
                              <tr>
                                <th className="px-2.5 py-2 border border-slate-700">Billing Period</th>
                                <th className="px-2.5 py-2 border border-slate-700">Account #</th>
                                <th className="px-2.5 py-2 border border-slate-700">Consumer Name</th>
                                <th className="px-2.5 py-2 text-right border border-slate-700">Volume (m³)</th>
                                <th className="px-2.5 py-2 text-right border border-slate-700">Assessed Amount</th>
                                <th className="px-2.5 py-2 text-center border border-slate-700">Settlement Status</th>
                              </tr>
                            </thead>
                            <tbody className={`divide-y ${archivePrintTheme === 'dark' ? 'divide-slate-800 text-slate-200' : 'divide-slate-300 text-slate-900'}`}>
                              {filteredBills.map((b, idx) => (
                                <tr key={`pr-b-${b.id || idx}`}>
                                  <td className="px-2.5 py-1.5 font-mono border border-slate-700">{b.billingPeriod || 'Current Period'}</td>
                                  <td className="px-2.5 py-1.5 font-mono font-bold border border-slate-700">{b.accountNumber}</td>
                                  <td className="px-2.5 py-1.5 font-bold border border-slate-700">{b.consumerName}</td>
                                  <td className="px-2.5 py-1.5 font-mono text-right border border-slate-700">{b.consumption} m³</td>
                                  <td className="px-2.5 py-1.5 font-mono text-right font-bold border border-slate-700">₱{calculateCostOf(b, b.classification).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                                  <td className="px-2.5 py-1.5 text-center font-bold uppercase border border-slate-700">{b.paymentStatus || 'unpaid'}</td>
                                </tr>
                              ))}
                              {filteredBills.length === 0 && (
                                <tr><td colSpan={6} className="px-4 py-4 text-center text-slate-400">No bill records match the active filter.</td></tr>
                              )}
                            </tbody>
                          </table>
                        )}

                        {mod.key === 'payments' && (
                          <table className={`w-full text-xs text-left border-collapse border ${archivePrintTheme === 'dark' ? 'border-slate-700' : 'border-slate-600'}`}>
                            <thead className={archivePrintTheme === 'dark' ? 'bg-slate-950 text-white' : 'bg-slate-200 text-slate-950'}>
                              <tr>
                                <th className="px-2.5 py-2 border border-slate-700">Official Receipt #</th>
                                <th className="px-2.5 py-2 border border-slate-700">Payment Date</th>
                                <th className="px-2.5 py-2 border border-slate-700">Account #</th>
                                <th className="px-2.5 py-2 border border-slate-700">Consumer Name</th>
                                <th className="px-2.5 py-2 border border-slate-700">Method</th>
                                <th className="px-2.5 py-2 text-right border border-slate-700">Settled Amount</th>
                              </tr>
                            </thead>
                            <tbody className={`divide-y ${archivePrintTheme === 'dark' ? 'divide-slate-800 text-slate-200' : 'divide-slate-300 text-slate-900'}`}>
                              {filteredPayments.map((p, idx) => {
                                const amt = p.paidAmount && p.paidAmount > 0 ? p.paidAmount : calculateCostOf(p, p.classification);
                                return (
                                  <tr key={`pr-p-${p.id || idx}`}>
                                    <td className="px-2.5 py-1.5 font-mono font-bold border border-slate-700">{p.orNumber || p.transactionId || p.paymentReference || 'OR-OFFICIAL'}</td>
                                    <td className="px-2.5 py-1.5 font-mono border border-slate-700">{p.paymentDate || p.readingDate}</td>
                                    <td className="px-2.5 py-1.5 font-mono font-bold border border-slate-700">{p.accountNumber}</td>
                                    <td className="px-2.5 py-1.5 font-bold border border-slate-700">{p.consumerName}</td>
                                    <td className="px-2.5 py-1.5 border border-slate-700">{p.paymentMethod || 'Cash'}</td>
                                    <td className="px-2.5 py-1.5 font-mono text-right font-bold border border-slate-700">₱{amt.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                                  </tr>
                                );
                              })}
                              {filteredPayments.length === 0 && (
                                <tr><td colSpan={6} className="px-4 py-4 text-center text-slate-400">No payment receipts match the active filter.</td></tr>
                              )}
                            </tbody>
                          </table>
                        )}

                        {mod.key === 'audit' && (
                          <table className={`w-full text-xs text-left border-collapse border ${archivePrintTheme === 'dark' ? 'border-slate-700' : 'border-slate-600'}`}>
                            <thead className={archivePrintTheme === 'dark' ? 'bg-slate-950 text-white' : 'bg-slate-200 text-slate-950'}>
                              <tr>
                                <th className="px-2.5 py-2 border border-slate-700">Audit Timestamp</th>
                                <th className="px-2.5 py-2 border border-slate-700">User Operator</th>
                                <th className="px-2.5 py-2 border border-slate-700">Action Code</th>
                                <th className="px-2.5 py-2 border border-slate-700">Operation Details</th>
                                <th className="px-2.5 py-2 text-right border border-slate-700">Host IP</th>
                              </tr>
                            </thead>
                            <tbody className={`divide-y ${archivePrintTheme === 'dark' ? 'divide-slate-800 text-slate-200' : 'divide-slate-300 text-slate-900'}`}>
                              {filteredAuditLogs.map((log, idx) => (
                                <tr key={`pr-a-${log.id || idx}`}>
                                  <td className="px-2.5 py-1.5 font-mono border border-slate-700">{new Date(log.timestamp).toLocaleString()}</td>
                                  <td className="px-2.5 py-1.5 font-bold border border-slate-700">{log.userName}</td>
                                  <td className="px-2.5 py-1.5 font-mono font-bold border border-slate-700">{log.action}</td>
                                  <td className="px-2.5 py-1.5 border border-slate-700">{log.details}</td>
                                  <td className="px-2.5 py-1.5 font-mono text-right border border-slate-700">{log.ipAddress || '127.0.0.1'}</td>
                                </tr>
                              ))}
                              {filteredAuditLogs.length === 0 && (
                                <tr><td colSpan={5} className="px-4 py-4 text-center text-slate-400">No audit log entries match the active filter.</td></tr>
                              )}
                            </tbody>
                          </table>
                        )}
                      </div>
                    </div>
                  ))
                )}

                {/* Certification Footer */}
                <div className={`print-avoid-break grid grid-cols-1 sm:grid-cols-3 print:grid-cols-3 gap-6 sm:gap-8 pt-6 border-t-2 text-xs ${
                  archivePrintTheme === 'dark' ? 'border-slate-700' : 'border-slate-900'
                }`}>
                  <div className="space-y-4">
                    <span className={`font-bold block ${archivePrintTheme === 'dark' ? 'text-slate-300' : 'text-slate-700'}`}>
                      PREPARED &amp; VERIFIED BY:
                    </span>
                    <div className={`border-b pt-8 ${archivePrintTheme === 'dark' ? 'border-slate-600' : 'border-slate-900'}`}></div>
                    <div>
                      <span className={`text-[10px] block ${archivePrintTheme === 'dark' ? 'text-slate-400' : 'text-slate-600'}`}>
                        Signature over Printed Name
                      </span>
                    </div>
                  </div>
                  <div className="space-y-4">
                    <span className={`font-bold block ${archivePrintTheme === 'dark' ? 'text-slate-300' : 'text-slate-700'}`}>
                      REVIEWED BY:
                    </span>
                    <div className={`border-b pt-8 ${archivePrintTheme === 'dark' ? 'border-slate-600' : 'border-slate-900'}`}></div>
                    <div>
                      <span className={`text-[10px] block ${archivePrintTheme === 'dark' ? 'text-slate-400' : 'text-slate-600'}`}>
                        Signature over Printed Name
                      </span>
                    </div>
                  </div>
                  <div className="space-y-4">
                    <span className={`font-bold block ${archivePrintTheme === 'dark' ? 'text-slate-300' : 'text-slate-700'}`}>
                      CERTIFIED CORRECT &amp; APPROVED BY:
                    </span>
                    <div className={`border-b pt-8 ${archivePrintTheme === 'dark' ? 'border-slate-600' : 'border-slate-900'}`}></div>
                    <div>
                      <span className={`font-black block tracking-tight ${archivePrintTheme === 'dark' ? 'text-white' : 'text-slate-950'}`}>
                        {OFFICIAL_GENERAL_MANAGER_NAME}
                      </span>
                      <span className={`text-[10px] block ${archivePrintTheme === 'dark' ? 'text-slate-400' : 'text-slate-600'}`}>
                        {OFFICIAL_GENERAL_MANAGER_TITLE}, Tagoloan Water District
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </>
        )}
      </Modal>
    </div>
  );
};
