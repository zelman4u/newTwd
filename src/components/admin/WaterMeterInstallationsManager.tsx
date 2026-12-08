/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo } from 'react';
import { Modal, ModalHeader, ModalFooter, ModalButton, ModalTone } from '../ui/Modal';
import {
  Wrench,
  Calendar,
  CheckCircle2,
  Clock,
  AlertCircle,
  UserCheck,
  MapPin,
  Phone,
  Mail,
  FileText,
  ShieldCheck,
  RefreshCw,
  Lock,
  Sparkles,
  Gauge,
  Building,
  Home,
  Check,
  ArrowRight,
} from 'lucide-react';
import {
  Barangay,
  Consumer,
  InstallationStatus,
  User,
  WaterMeterInstallationRequest,
} from '../../types';
import { mockDb } from '../../mockDb';
import {
  INSTALLATION_STATUS_OPTIONS,
  formatInstallationDateDisplay,
  isPendingConsumerStatus,
} from '../../utils/installationWorkflow';
import { SmartSearchBar } from '../common/SmartSearchBar';
import { TablePagination } from '../common/TablePagination';
import { smartMatch } from '../../utils/smartSearch';
import { sendRealtimeMessage } from '../../services/realtimeSocket';
import { useToast } from '../../context/ToastContext';
import { compareInstallationsCanonical } from '../../utils/canonicalSort';
import { formatOdometerReading } from '../../utils/odometer';

export interface WaterMeterInstallationsManagerProps {
  requests: WaterMeterInstallationRequest[];
  consumers: Consumer[];
  barangays: Barangay[];
  adminUser: User;
  initialSelectedRequestId?: string | null;
  onClearInitialSelection?: () => void;
  onOpenConsumerForRequest?: (req: WaterMeterInstallationRequest) => void;
  onRefreshData: () => void;
}

const METER_BRANDS = [
  'EVER',
  'NBI WaterTech',
  'Itron',
  'Sensus',
  'Zenner',
  'Arad',
  'Badger Meter',
];

const METER_SIZES = ['1/2"', '3/4"', '1"', '1 1/2"', '2"'];

function getStatusTextClass(status: InstallationStatus): string {
  switch (status) {
    case 'Pending Review':
      return 'text-amber-300';
    case 'Approved':
      return 'text-sky-300';
    case 'Scheduled':
      return 'text-blue-400';
    case 'Rescheduled':
      return 'text-indigo-300';
    case 'Installation in Progress':
      return 'text-cyan-300';
    case 'Installed':
      return 'text-emerald-400';
    case 'Cancelled':
      return 'text-rose-400';
    default:
      return 'text-slate-300';
  }
}

export const WaterMeterInstallationsManager: React.FC<WaterMeterInstallationsManagerProps> = ({
  requests,
  consumers,
  barangays: _barangays,
  adminUser,
  initialSelectedRequestId,
  onClearInitialSelection,
  onOpenConsumerForRequest,
  onRefreshData,
}) => {
  const toast = useToast();

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<
    'All' | InstallationStatus | 'Awaiting Meter ID' | 'Pending Consumer IDs'
  >('All');
  const [currentPage, setCurrentPage] = useState(1);

  // Modal 0: Complete Read-Only Request & Applicant Details Viewer (Row Click)
  const [viewingRequestDetail, setViewingRequestDetail] = useState<WaterMeterInstallationRequest | null>(null);

  // Modal 1: Review & Schedule Management
  const [reviewingRequest, setReviewingRequest] = useState<WaterMeterInstallationRequest | null>(null);
  const [editStatus, setEditStatus] = useState<InstallationStatus>('Pending Review');
  const [editConfirmedDate, setEditConfirmedDate] = useState('');
  const [editCompletionDate, setEditCompletionDate] = useState('');
  const [editAdminRemarks, setEditAdminRemarks] = useState('');
  const [isSavingSchedule, setIsSavingSchedule] = useState(false);

  // Modal 2: Physical Water Meter ID Issuance (Water Meters Module ONLY — Account & Tag # issued in Consumers module)
  const [validatingRequest, setValidatingRequest] = useState<WaterMeterInstallationRequest | null>(null);
  const [valSerialNumber, setValSerialNumber] = useState('');
  const [valMeterBrand, setValMeterBrand] = useState('EVER');
  const [valMeterSize, setValMeterSize] = useState('1/2"');
  const [valCompletionDate, setValCompletionDate] = useState('');
  const [valError, setValError] = useState<string | null>(null);
  const [isValidatingAccount, setIsValidatingAccount] = useState(false);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, statusFilter]);

  const openReviewModal = (req: WaterMeterInstallationRequest) => {
    const wasUnread = mockDb.isInstallationUnreadForAdmin(req);
    mockDb.markInstallationReadByAdmin(req.id, req);
    if (wasUnread) {
      onRefreshData();
    }
    setReviewingRequest({ ...req, hasUnreadAdminAlert: false });
    // When opening a Pending Review request, pre-select 'Approved' so the next action is immediately clear
    setEditStatus(req.status === 'Pending Review' ? 'Approved' : req.status);
    setEditConfirmedDate(req.confirmedInstallationDate || req.preferredInstallationDate || '');
    setEditCompletionDate(req.completionDate || new Date().toISOString().split('T')[0]);
    setEditAdminRemarks(req.adminRemarks || '');
  };

  const generateSuggestedWaterMeterId = (): string => {
    const year = new Date().getFullYear();
    for (let i = 0; i < 30; i++) {
      const rand = Math.floor(100000 + Math.random() * 900000);
      const candidate = `WM-TWD-${year}-${rand}`;
      if (!mockDb.checkDuplicateMeterSerial(candidate)) return candidate;
    }
    return `WM-TWD-${year}-${Date.now().toString().slice(-6)}`;
  };

  const openValidationModal = (req: WaterMeterInstallationRequest) => {
    if (req.status !== 'Installed') {
      toast.warning(
        'Installation Confirmation Required',
        `Water Meter ID issuance is locked until physical installation status is confirmed as "Installed" (currently "${req.status}").`
      );
      return;
    }
    const wasUnread = mockDb.isInstallationUnreadForAdmin(req);
    mockDb.markInstallationReadByAdmin(req.id, req);
    if (wasUnread) {
      onRefreshData();
    }

    setValidatingRequest({ ...req, hasUnreadAdminAlert: false });
    setValSerialNumber(req.meterSerialNumber || '');
    setValMeterBrand(req.meterBrand || 'EVER');
    setValMeterSize(req.meterSize || (req.consumerType === 'Commercial' ? '3/4"' : '1/2"'));
    setValCompletionDate(req.completionDate || new Date().toISOString().split('T')[0]);
    setValError(null);
  };

  // Handle deep-link selection from Admin Notification Bell or Consumers tab
  useEffect(() => {
    if (!initialSelectedRequestId) return;
    const cleanTargetId = String(initialSelectedRequestId).split('::')[0].trim();
    if (!cleanTargetId) return;

    const candidatePool =
      Array.isArray(requests) && requests.length > 0
        ? requests
        : mockDb.getInstallationRequests();
    const found = candidatePool.find(
      (r) => r.id === cleanTargetId || r.applicationNumber === cleanTargetId
    );
    if (found) {
      setStatusFilter('All');
      setSearchQuery('');
      setViewingRequestDetail(null);
      if (found.status === 'Installed' && !found.meterSerialNumber) {
        openValidationModal(found);
      } else {
        openReviewModal(found);
      }
      onClearInitialSelection?.();
    }
  }, [initialSelectedRequestId, requests]);

  // Metrics
  const stats = useMemo(() => {
    const total = requests.length;
    const pendingReview = requests.filter((r) => r.status === 'Pending Review').length;
    const scheduledActive = requests.filter((r) =>
      ['Approved', 'Scheduled', 'Rescheduled', 'Installation in Progress'].includes(r.status)
    ).length;
    const awaitingMeterId = requests.filter(
      (r) => r.status === 'Installed' && !r.meterSerialNumber
    ).length;
    const meterIdIssued = requests.filter(
      (r) => r.status === 'Installed' && Boolean(r.meterSerialNumber)
    ).length;
    const pendingConsumerIds = requests.filter(
      (r) => r.status === 'Installed' && Boolean(r.meterSerialNumber) && r.accountValidationStatus !== 'validated'
    ).length;
    const validated = requests.filter((r) => r.accountValidationStatus === 'validated').length;
    return {
      total,
      pendingReview,
      scheduledActive,
      awaitingMeterId,
      meterIdIssued,
      pendingConsumerIds,
      validated,
    };
  }, [requests]);

  const filteredRequests = useMemo(() => {
    return requests
      .filter((r) => {
        if (statusFilter === 'Awaiting Meter ID') {
          if (!(r.status === 'Installed' && !r.meterSerialNumber)) return false;
        } else if (statusFilter === 'Pending Consumer IDs') {
          if (!(r.status === 'Installed' && Boolean(r.meterSerialNumber) && r.accountValidationStatus !== 'validated')) {
            return false;
          }
        } else if (statusFilter !== 'All' && r.status !== statusFilter) {
          return false;
        }
        return smartMatch(searchQuery, [
          r.applicationNumber,
          r.consumerName,
          r.consumerEmail,
          r.contactNumber,
          r.address,
          r.barangay,
          r.sitioZone,
          r.status,
          r.preferredInstallationDate,
          r.confirmedInstallationDate,
          r.adminRemarks,
          r.consumerRemarks,
          r.assignedAccountNumber,
          r.assignedMeterTagNumber,
          r.meterSerialNumber,
          r.responsiblePersonnel,
        ]);
      })
      .sort(
        (a, b) =>
          Number(Boolean(b.hasUnreadAdminAlert)) - Number(Boolean(a.hasUnreadAdminAlert)) ||
          new Date(b.updatedAt || b.submissionDate || 0).getTime() -
            new Date(a.updatedAt || a.submissionDate || 0).getTime() ||
          compareInstallationsCanonical(a, b)
      );
  }, [requests, statusFilter, searchQuery]);

  const safePage = Math.min(currentPage, Math.max(1, Math.ceil(filteredRequests.length / 10)));

  const paginatedRequests = useMemo(() => {
    const start = (safePage - 1) * 10;
    return filteredRequests.slice(start, start + 10);
  }, [filteredRequests, safePage]);

  const handleSaveScheduleAndStatus = (proceedToValidation = false) => {
    if (!reviewingRequest) return;

    if (
      reviewingRequest.status === 'Pending Review' &&
      editStatus === 'Pending Review' &&
      editAdminRemarks.trim() === (reviewingRequest.adminRemarks || '').trim()
    ) {
      toast.warning(
        'Select Next Status Action',
        'Please update the status (for example "Approved" to accept the schedule, or "Installed" once the water meter is mounted) so the consumer receives an official update.'
      );
      return;
    }

    const needsScheduleDate = ['Approved', 'Scheduled', 'Rescheduled'].includes(editStatus);
    if (needsScheduleDate && !editConfirmedDate.trim()) {
      toast.error('Schedule Date Required', 'Please select a confirmed or revised installation schedule date.');
      return;
    }

    setIsSavingSchedule(true);
    try {
      const updated = mockDb.updateInstallationRequestStatus(reviewingRequest.id, {
        status: editStatus,
        confirmedInstallationDate: editConfirmedDate.trim() || undefined,
        completionDate: editStatus === 'Installed' ? editCompletionDate.trim() || undefined : undefined,
        adminRemarks: editAdminRemarks.trim(),
        adminId: adminUser.id,
        adminName: adminUser.name || 'TWD Administrator',
      });

      if (updated) {
        const matchedDispatchedNotif = mockDb
          .getAllNotifications()
          .find(
            (n) =>
              n.installationRequestId === updated.id &&
              n.installationStatus === updated.status
          );

        sendRealtimeMessage('INSTALLATION_REQUEST_UPDATED', {
          request: updated,
          notification: matchedDispatchedNotif || undefined,
          requestId: updated.id,
          applicationNumber: updated.applicationNumber,
          status: updated.status,
          consumerEmail: updated.consumerEmail,
          userId: updated.linkedUserId,
        });

        if (matchedDispatchedNotif) {
          sendRealtimeMessage('CONSUMER_NOTIFICATION_CREATED', {
            notification: matchedDispatchedNotif,
            accountNumber: matchedDispatchedNotif.accountNumber,
            consumerEmail: updated.consumerEmail,
            userId: updated.linkedUserId,
          });
        }

        onRefreshData();
        if (updated.status === 'Installed') {
          toast.success(
            'Water Meter Marked Installed · Consumer Notified',
            `${updated.consumerName} has been notified that their water meter is installed. Issue the physical Water Meter ID below, then assign Account # & Meter Tag # in Consumers.`
          );
        } else {
          toast.success(
            'Installation Status Updated',
            `Application ${updated.applicationNumber} updated to "${updated.status}". Official notification sent to ${updated.consumerName}.`
          );
        }
        setReviewingRequest(null);
        if (proceedToValidation && updated.status === 'Installed') {
          openValidationModal(updated);
        }
      }
    } finally {
      setIsSavingSchedule(false);
    }
  };

  const handleIssueWaterMeterIdSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validatingRequest) return;
    setValError(null);

    if (validatingRequest.status !== 'Installed') {
      setValError('Physical installation must be confirmed as "Installed" before issuing the Water Meter ID.');
      return;
    }

    if (!valSerialNumber.trim()) {
      setValError('Please enter or generate the physical Water Meter ID.');
      return;
    }
    if (!valCompletionDate.trim()) {
      setValError('Please record the Installation Completion Date.');
      return;
    }

    setIsValidatingAccount(true);
    try {
      const result = await mockDb.registerInstalledWaterMeterId({
        requestId: validatingRequest.id,
        meterSerialNumber: valSerialNumber.trim(),
        meterBrand: valMeterBrand,
        meterSize: valMeterSize,
        completionDate: valCompletionDate.trim(),
        adminId: adminUser.id,
        adminName: adminUser.name || 'TWD Administrator',
      });

      if (!result.success || !result.request) {
        setValError(result.error || 'Unable to register Water Meter ID. Please verify your inputs.');
        return;
      }

      sendRealtimeMessage('INSTALLATION_REQUEST_UPDATED', {
        request: result.request,
        requestId: result.request.id,
        applicationNumber: result.request.applicationNumber,
        status: result.request.status,
        accountValidationStatus: result.request.accountValidationStatus,
        consumerEmail: result.request.consumerEmail,
        userId: result.request.linkedUserId,
      });

      onRefreshData();
      toast.success(
        'Water Meter ID Issued',
        `Water Meter ID ${result.request.meterSerialNumber} registered for ${result.request.consumerName}. Issue official Account # & Meter Tag # in the Consumers module.`
      );
      setValidatingRequest(null);
    } finally {
      setIsValidatingAccount(false);
    }
  };

  // Consumers who registered with "Schedule Later" (no installation request submitted yet)
  const unscheduledApplicantsCount = useMemo(() => {
    return consumers.filter(
      (c) =>
        isPendingConsumerStatus(c.status) &&
        (c.status === 'installation_not_scheduled' || c.hasExistingMeter === false) &&
        !requests.some(
          (r) =>
            (c.applicationNumber && r.applicationNumber === c.applicationNumber) ||
            (c.email && r.consumerEmail.toLowerCase() === c.email.toLowerCase())
        )
    ).length;
  }, [consumers, requests]);

  return (
    <div className="space-y-5">
      {/* UNIFIED 5-COLUMN PIPELINE KPI RIBBON (Single-Elevation Surface) */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 divide-y lg:divide-y-0 sm:divide-x divide-slate-800">
          <button
            type="button"
            onClick={() => setStatusFilter('All')}
            className={`p-4 text-left transition cursor-pointer ${
              statusFilter === 'All'
                ? 'bg-slate-800/60 shadow-[inset_0_-2px_0_0_#3b82f6]'
                : 'hover:bg-slate-800/35'
            }`}
          >
            <div className="text-xs font-medium text-slate-400">Total Requests</div>
            <div className="text-2xl font-bold text-white font-mono tabular-nums mt-1 leading-none">
              {stats.total}
            </div>
            <div className="text-[11px] text-slate-500 mt-1.5 truncate">
              {unscheduledApplicantsCount > 0
                ? `${unscheduledApplicantsCount} yet to schedule`
                : 'All meter applications'}
            </div>
          </button>

          <button
            type="button"
            onClick={() => setStatusFilter(statusFilter === 'Pending Review' ? 'All' : 'Pending Review')}
            className={`p-4 text-left transition cursor-pointer ${
              statusFilter === 'Pending Review'
                ? 'bg-amber-950/25 shadow-[inset_0_-2px_0_0_#f59e0b]'
                : 'hover:bg-slate-800/35'
            }`}
          >
            <div className="text-xs font-medium text-amber-300/90">Pending Review</div>
            <div className="text-2xl font-bold text-amber-400 font-mono tabular-nums mt-1 leading-none">
              {stats.pendingReview}
            </div>
            <div className="text-[11px] text-slate-500 mt-1.5 truncate">
              Awaiting schedule approval
            </div>
          </button>

          <button
            type="button"
            onClick={() => setStatusFilter(statusFilter === 'Scheduled' ? 'All' : 'Scheduled')}
            className={`p-4 text-left transition cursor-pointer ${
              statusFilter === 'Scheduled'
                ? 'bg-blue-950/25 shadow-[inset_0_-2px_0_0_#3b82f6]'
                : 'hover:bg-slate-800/35'
            }`}
          >
            <div className="text-xs font-medium text-blue-300/90">Scheduled &amp; Field</div>
            <div className="text-2xl font-bold text-blue-400 font-mono tabular-nums mt-1 leading-none">
              {stats.scheduledActive}
            </div>
            <div className="text-[11px] text-slate-500 mt-1.5 truncate">
              Approved &amp; in progress
            </div>
          </button>

          <button
            type="button"
            onClick={() =>
              setStatusFilter(statusFilter === 'Awaiting Meter ID' ? 'All' : 'Awaiting Meter ID')
            }
            className={`p-4 text-left transition cursor-pointer ${
              statusFilter === 'Awaiting Meter ID'
                ? 'bg-cyan-950/25 shadow-[inset_0_-2px_0_0_#06b6d4]'
                : 'hover:bg-slate-800/35'
            }`}
          >
            <div className="text-xs font-medium text-cyan-300/90">Awaiting Meter ID</div>
            <div className="text-2xl font-bold text-cyan-400 font-mono tabular-nums mt-1 leading-none">
              {stats.awaitingMeterId}
            </div>
            <div className="text-[11px] text-slate-500 mt-1.5 truncate">
              Installed · ready for ID
            </div>
          </button>

          <button
            type="button"
            onClick={() =>
              setStatusFilter(statusFilter === 'Pending Consumer IDs' ? 'All' : 'Pending Consumer IDs')
            }
            className={`p-4 text-left transition cursor-pointer col-span-2 sm:col-span-1 ${
              statusFilter === 'Pending Consumer IDs'
                ? 'bg-emerald-950/25 shadow-[inset_0_-2px_0_0_#10b981]'
                : 'hover:bg-slate-800/35'
            }`}
          >
            <div className="text-xs font-medium text-emerald-300/90">Meter ID Issued</div>
            <div className="text-2xl font-bold text-emerald-400 font-mono tabular-nums mt-1 leading-none">
              {stats.meterIdIssued}
            </div>
            <div className="text-[11px] text-slate-500 mt-1.5 truncate">
              {stats.pendingConsumerIds > 0
                ? `${stats.pendingConsumerIds} awaiting Account & Tag`
                : `${stats.validated} active with Account #`}
            </div>
          </button>
        </div>

        {/* COMPACT LINEAR 3-STEP WORKFLOW RAIL */}
        <div className="border-t border-slate-800 bg-slate-950/60 px-4 py-2.5 flex flex-col xl:flex-row xl:items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-slate-300">
            <span className="inline-flex items-center gap-1.5">
              <span className="font-mono tabular-nums font-bold text-amber-400">01.</span>
              <span>Accept &amp; confirm schedule</span>
            </span>
            <ArrowRight className="h-3.5 w-3.5 text-slate-600 hidden sm:inline shrink-0" />
            <span className="inline-flex items-center gap-1.5">
              <span className="font-mono tabular-nums font-bold text-emerald-400">02.</span>
              <span>Mark physical meter installed</span>
            </span>
            <ArrowRight className="h-3.5 w-3.5 text-slate-600 hidden sm:inline shrink-0" />
            <span className="inline-flex items-center gap-1.5">
              <span className="font-mono tabular-nums font-bold text-cyan-400">03.</span>
              <span>Issue physical Water Meter ID</span>
            </span>
          </div>
          <span className="text-[11px] text-slate-400 shrink-0">
            Account # &amp; Meter Tag # are issued separately in the <strong className="text-slate-200 font-semibold">Consumers</strong> module.
          </span>
        </div>
      </div>

      {/* UNIFIED SEARCH, FILTER BAR & REQUESTS LEDGER */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
        {/* Toolbar */}
        <div className="p-4 border-b border-slate-800 space-y-3">
          <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3">
            <div className="flex-1 max-w-2xl">
              <SmartSearchBar
                variant="dark"
                value={searchQuery}
                onChange={setSearchQuery}
                resultCount={filteredRequests.length}
                totalCount={requests.length}
                placeholder="Search by applicant name, application #, barangay, phone, water meter ID, or account #..."
                id="admin-installations-smart-search"
              />
            </div>
            {(searchQuery || statusFilter !== 'All') && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setStatusFilter('All');
                }}
                className="px-3 py-2 text-xs font-semibold text-slate-300 hover:text-white bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg transition cursor-pointer whitespace-nowrap shrink-0 self-start lg:self-auto"
              >
                Clear Filters
              </button>
            )}
          </div>

          {/* Segmented Status Filter Bar */}
          <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
            {(
              [
                'All',
                'Pending Review',
                'Approved',
                'Scheduled',
                'Rescheduled',
                'Installation in Progress',
                'Installed',
                'Awaiting Meter ID',
                'Pending Consumer IDs',
                'Cancelled',
              ] as const
            ).map((tab) => {
              const isActive = statusFilter === tab;
              return (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setStatusFilter(tab)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition cursor-pointer ${
                    isActive
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'text-slate-400 hover:text-white hover:bg-slate-800/80'
                  }`}
                >
                  {tab === 'Installation in Progress' ? 'In Progress' : tab}
                </button>
              );
            })}
          </div>
        </div>

        {/* High-Clarity Requests Table (Clean Horizontal Dividers) */}
        <div className="overflow-x-auto">
          <table className="min-w-full text-xs text-left border-collapse">
            <thead className="bg-slate-950/75 text-slate-400 font-semibold border-b border-slate-800">
              <tr>
                <th className="px-4 py-3 whitespace-nowrap">Application</th>
                <th className="px-4 py-3">Applicant &amp; Contact</th>
                <th className="px-4 py-3">Premises / Barangay</th>
                <th className="px-4 py-3 whitespace-nowrap">Schedule</th>
                <th className="px-4 py-3 whitespace-nowrap">Status &amp; Next Step</th>
                <th className="px-4 py-3">Water Meter ID &amp; Account</th>
                <th className="px-4 py-3">Remarks</th>
                <th className="px-4 py-3 text-right whitespace-nowrap">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/75 text-slate-200">
              {paginatedRequests.map((req) => {
                const isInstalled = req.status === 'Installed';
                const hasMeterId = Boolean(req.meterSerialNumber && req.meterSerialNumber.trim());
                const isValidated = req.accountValidationStatus === 'validated';
                const isUnreadAlert = mockDb.isInstallationUnreadForAdmin(req);
                const submittedDisplay = formatInstallationDateDisplay(req.submissionDate);

                return (
                  <tr
                    key={req.id}
                    onClick={() => {
                      const wasUnread = mockDb.isInstallationUnreadForAdmin(req);
                      mockDb.markInstallationReadByAdmin(req.id, req);
                      if (wasUnread) {
                        onRefreshData();
                      }
                      setViewingRequestDetail({ ...req, hasUnreadAdminAlert: false });
                    }}
                    title="Click row to open complete installation & applicant details"
                    className={`transition cursor-pointer ${
                      isUnreadAlert
                        ? 'bg-sky-950/20 hover:bg-sky-950/35'
                        : 'hover:bg-slate-800/45'
                    }`}
                  >
                    {/* Application # & Submitted */}
                    <td className="px-4 py-3.5 align-top whitespace-nowrap">
                      <div className="flex items-center gap-2">
                        <span className="font-mono tabular-nums font-semibold text-sky-300">
                          {req.applicationNumber}
                        </span>
                        {isUnreadAlert && (
                          <span className="text-[11px] font-semibold text-amber-300">New</span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
                        {submittedDisplay}
                      </div>
                    </td>

                    {/* Applicant & Contact */}
                    <td className="px-4 py-3.5 align-top min-w-[185px]">
                      <div className="flex items-baseline gap-1.5 flex-wrap">
                        <span className="font-semibold text-white">{req.consumerName}</span>
                        <span className="text-[11px] text-slate-400">
                          · {req.consumerType || 'Residential'}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400 font-mono tabular-nums mt-0.5">
                        {req.contactNumber || 'No contact'}
                      </div>
                      {req.consumerEmail && (
                        <div className="text-[11px] text-slate-500 truncate max-w-[200px]">
                          {req.consumerEmail}
                        </div>
                      )}
                    </td>

                    {/* Address / Barangay */}
                    <td className="px-4 py-3.5 align-top min-w-[180px]">
                      <div className="text-slate-200 leading-snug">{req.address}</div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        Brgy. {req.barangay || 'Tagoloan'}
                        {req.sitioZone ? ` · ${req.sitioZone}` : ''}
                      </div>
                    </td>

                    {/* Schedule */}
                    <td className="px-4 py-3.5 align-top whitespace-nowrap space-y-0.5 text-[11px]">
                      <div className="text-slate-400">
                        Pref:{' '}
                        <span className="font-mono tabular-nums text-slate-200">
                          {formatInstallationDateDisplay(req.preferredInstallationDate)}
                        </span>
                      </div>
                      <div className={req.confirmedInstallationDate ? 'text-sky-300' : 'text-slate-500'}>
                        Conf:{' '}
                        <span className="font-mono tabular-nums">
                          {req.confirmedInstallationDate
                            ? formatInstallationDateDisplay(req.confirmedInstallationDate)
                            : 'Not set'}
                        </span>
                      </div>
                      {req.completionDate && (
                        <div className="text-emerald-400">
                          Done:{' '}
                          <span className="font-mono tabular-nums">
                            {formatInstallationDateDisplay(req.completionDate)}
                          </span>
                        </div>
                      )}
                    </td>

                    {/* Status & Next Step (Zero-Pill Typography) */}
                    <td className="px-4 py-3.5 align-top whitespace-nowrap">
                      <div className={`font-semibold ${getStatusTextClass(req.status)}`}>
                        {req.status}
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        {req.status === 'Pending Review' && 'Step 1 · Confirm schedule'}
                        {['Approved', 'Scheduled', 'Rescheduled', 'Installation in Progress'].includes(req.status) &&
                          'Step 2 · Mark installed'}
                        {isInstalled && !hasMeterId && 'Step 3 · Issue Meter ID'}
                        {isInstalled && hasMeterId && !isValidated && 'Next · Consumers IDs'}
                        {isValidated && 'Completed'}
                        {req.status === 'Cancelled' && 'Closed'}
                      </div>
                    </td>

                    {/* Water Meter ID & Validation */}
                    <td className="px-4 py-3.5 align-top min-w-[195px]">
                      {isValidated ? (
                        <div className="space-y-0.5 text-[11px]">
                          <div className="text-emerald-400 font-semibold flex items-center gap-1">
                            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                            <span>Validated &amp; Active</span>
                          </div>
                          {req.meterSerialNumber && (
                            <div className="font-mono tabular-nums text-amber-300 font-medium">
                              {req.meterSerialNumber}
                            </div>
                          )}
                          <div className="font-mono tabular-nums text-slate-400">
                            #{req.assignedAccountNumber}
                            {req.assignedMeterTagNumber ? ` · Tag #${req.assignedMeterTagNumber}` : ''}
                          </div>
                        </div>
                      ) : isInstalled && hasMeterId ? (
                        <div className="space-y-0.5 text-[11px]">
                          <div className="font-mono tabular-nums font-semibold text-amber-300">
                            {req.meterSerialNumber}
                          </div>
                          <div className="text-emerald-400 font-medium">Meter ID issued</div>
                          <div className="text-slate-500">Pending Account &amp; Tag</div>
                        </div>
                      ) : isInstalled ? (
                        <div className="space-y-0.5 text-[11px]">
                          <div className="text-cyan-300 font-semibold">Awaiting Water Meter ID</div>
                          <div className="text-slate-400">Ready to register hardware</div>
                        </div>
                      ) : (
                        <div className="space-y-0.5 text-[11px] text-slate-500">
                          <div className="inline-flex items-center gap-1 font-medium text-slate-400">
                            <Lock className="h-3 w-3 shrink-0" />
                            <span>Locked until Installed</span>
                          </div>
                          <div>Confirm physical mount first</div>
                        </div>
                      )}
                    </td>

                    {/* Remarks */}
                    <td className="px-4 py-3.5 align-top max-w-[190px]">
                      {req.adminRemarks ? (
                        <p className="text-[11px] text-slate-300 line-clamp-2 leading-snug">
                          {req.adminRemarks}
                        </p>
                      ) : req.consumerRemarks ? (
                        <p className="text-[11px] text-slate-400 italic line-clamp-2 leading-snug">
                          &ldquo;{req.consumerRemarks}&rdquo;
                        </p>
                      ) : (
                        <span className="text-[11px] text-slate-600">—</span>
                      )}
                    </td>

                    {/* Actions */}
                    <td className="px-4 py-3.5 align-top text-right whitespace-nowrap">
                      <div className="flex flex-col sm:flex-row items-end sm:items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openReviewModal(req);
                          }}
                          className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition cursor-pointer inline-flex items-center gap-1.5 ${
                            req.status === 'Pending Review'
                              ? 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                              : ['Approved', 'Scheduled', 'Rescheduled', 'Installation in Progress'].includes(
                                  req.status
                                )
                              ? 'bg-blue-600 hover:bg-blue-500 text-white'
                              : 'bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200'
                          }`}
                        >
                          <RefreshCw className="h-3 w-3 shrink-0" />
                          <span>
                            {req.status === 'Pending Review'
                              ? 'Accept / Schedule'
                              : ['Approved', 'Scheduled', 'Rescheduled', 'Installation in Progress'].includes(
                                  req.status
                                )
                              ? 'Mark Installed'
                              : 'Update Status'}
                          </span>
                        </button>

                        {hasMeterId ? (
                          <>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                openValidationModal(req);
                              }}
                              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-emerald-300 text-xs font-semibold whitespace-nowrap shrink-0 transition cursor-pointer inline-flex items-center gap-1"
                            >
                              <Gauge className="h-3.5 w-3.5 shrink-0" />
                              <span>{isValidated ? 'Meter ID' : 'Edit ID'}</span>
                            </button>
                            {!isValidated && onOpenConsumerForRequest && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onOpenConsumerForRequest(req);
                                }}
                                className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold whitespace-nowrap shrink-0 transition cursor-pointer inline-flex items-center gap-1"
                                title="Open Consumer profile in Consumers module to issue Account Number & Meter Tag Number"
                              >
                                <UserCheck className="h-3.5 w-3.5 shrink-0" />
                                <span>Issue IDs</span>
                              </button>
                            )}
                          </>
                        ) : (
                          <button
                            type="button"
                            disabled={!isInstalled}
                            onClick={(e) => {
                              e.stopPropagation();
                              openValidationModal(req);
                            }}
                            title={
                              isInstalled
                                ? 'Register physical Water Meter ID in Water Meters inventory'
                                : 'Locked: Update installation status to Installed first before issuing Water Meter ID'
                            }
                            className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition inline-flex items-center gap-1 ${
                              isInstalled
                                ? 'bg-cyan-600 hover:bg-cyan-500 text-white cursor-pointer'
                                : 'bg-slate-950 border border-slate-800 text-slate-500 cursor-not-allowed'
                            }`}
                          >
                            {isInstalled ? (
                              <Gauge className="h-3.5 w-3.5 shrink-0" />
                            ) : (
                              <Lock className="h-3 w-3 shrink-0" />
                            )}
                            <span>Issue Meter ID</span>
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}

              {filteredRequests.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-6 py-14 text-center text-slate-400">
                    <Wrench className="h-8 w-8 mx-auto mb-2.5 text-slate-600" />
                    <div className="text-sm font-semibold text-slate-200">
                      No water meter installation requests match your current filter.
                    </div>
                    <p className="text-xs text-slate-500 mt-1">
                      Newly registered consumers without an existing water meter appear here once they request installation.
                    </p>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <TablePagination
          currentPage={safePage}
          totalItems={filteredRequests.length}
          pageSize={10}
          onPageChange={setCurrentPage}
          itemName="installation requests"
        />
      </div>

      {/* =====================================================================
          MODAL 1: REVIEW & UPDATE INSTALLATION STATUS / SCHEDULE
      ====================================================================== */}
      <Modal
        portal
        isOpen={Boolean(reviewingRequest)}
        onClose={() => setReviewingRequest(null)}
        size="lg"
        zIndexClass="z-[160]"
        ariaLabel="Review Installation Request and Schedule"
      >
        {reviewingRequest && (() => {
          const reqStatusTone: ModalTone =
            reviewingRequest.status === 'Installed'
              ? 'success'
              : reviewingRequest.status === 'Cancelled' || reviewingRequest.status === 'Rejected'
              ? 'danger'
              : reviewingRequest.status === 'Pending Review' || reviewingRequest.status === 'Rescheduled'
              ? 'warning'
              : 'info';
          return (
          <>
            <ModalHeader
              icon={<Calendar className="h-4 w-4" />}
              tone="info"
              code={reviewingRequest.applicationNumber}
              eyebrow="Installation Request"
              status={{ label: reviewingRequest.status, tone: reqStatusTone }}
              title="Review Installation Request & Schedule"
              subtitle={
                <>
                  <span className="font-medium text-slate-200">{reviewingRequest.consumerName}</span>
                  <span aria-hidden="true" className="text-slate-600 mx-1.5">·</span>
                  <span>Brgy. {reviewingRequest.barangay}</span>
                </>
              }
              onClose={() => setReviewingRequest(null)}
            />

            {/* Body */}
            <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-3.5">
              {/* Applicant Info Summary */}
              <div className="bg-slate-950 border border-slate-800 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <span className="text-slate-400 block text-[10px] uppercase font-bold">Consumer Name</span>
                  <strong className="text-white text-sm">{reviewingRequest.consumerName}</strong>
                  <span className="ml-2 text-[10px] text-slate-400">
                    ({reviewingRequest.consumerType || 'Residential'})
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 block text-[10px] uppercase font-bold">Contact Information</span>
                  <strong className="text-slate-200 font-mono tabular-nums">
                    {reviewingRequest.contactNumber || 'N/A'}
                  </strong>
                  <div className="text-[11px] text-slate-400 truncate">{reviewingRequest.consumerEmail}</div>
                </div>
                <div className="sm:col-span-2">
                  <span className="text-slate-400 block text-[10px] uppercase font-bold">
                    Service Premises Address &amp; Barangay
                  </span>
                  <strong className="text-slate-200">
                    {reviewingRequest.address} (Brgy. {reviewingRequest.barangay})
                  </strong>
                </div>
                <div>
                  <span className="text-slate-400 block text-[10px] uppercase font-bold">
                    Preferred Installation Date
                  </span>
                  <strong className="text-amber-300 font-mono tabular-nums">
                    {formatInstallationDateDisplay(reviewingRequest.preferredInstallationDate)}
                  </strong>
                </div>
                <div>
                  <span className="text-slate-400 block text-[10px] uppercase font-bold">
                    Request Submission Date
                  </span>
                  <strong className="text-slate-200 font-mono tabular-nums">
                    {formatInstallationDateDisplay(reviewingRequest.submissionDate)}
                  </strong>
                </div>
                {reviewingRequest.consumerRemarks && (
                  <div className="sm:col-span-2 pt-2 border-t border-slate-800/80">
                    <span className="text-slate-400 block text-[10px] uppercase font-bold">
                      Consumer Installation Instructions / Remarks
                    </span>
                    <p className="text-slate-200 mt-0.5 leading-relaxed">
                      {reviewingRequest.consumerRemarks}
                    </p>
                  </div>
                )}
              </div>

              {/* Guided Quick-Action Status Selection Cards */}
              <div className="space-y-2">
                <label className="block text-[11px] font-extrabold uppercase tracking-wider text-sky-300">
                  Choose What To Do Next (Updates Status &amp; Notifies Consumer)
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-left">
                  <button
                    type="button"
                    onClick={() => {
                      setEditStatus('Approved');
                      if (!editConfirmedDate) {
                        setEditConfirmedDate(
                          reviewingRequest.preferredInstallationDate ||
                            new Date().toISOString().split('T')[0]
                        );
                      }
                    }}
                    className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                      editStatus === 'Approved' || editStatus === 'Scheduled'
                        ? 'bg-sky-950/60 border-sky-400 ring-1 ring-sky-400/30'
                        : 'bg-slate-950 border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    <div className="text-xs font-black text-sky-300 flex items-center justify-between">
                      <span>1. Accept Schedule</span>
                      {(editStatus === 'Approved' || editStatus === 'Scheduled') && (
                        <CheckCircle2 className="h-3.5 w-3.5 text-sky-400 shrink-0" />
                      )}
                    </div>
                    <p className="text-[10px] text-slate-400 mt-1 leading-snug">
                      Approve request &amp; notify consumer of confirmed installation date.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setEditStatus('Installation in Progress')}
                    className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                      editStatus === 'Installation in Progress'
                        ? 'bg-cyan-950/60 border-cyan-400 ring-1 ring-cyan-400/30'
                        : 'bg-slate-950 border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    <div className="text-xs font-black text-cyan-300 flex items-center justify-between">
                      <span>2. In Progress</span>
                      {editStatus === 'Installation in Progress' && (
                        <CheckCircle2 className="h-3.5 w-3.5 text-cyan-400 shrink-0" />
                      )}
                    </div>
                    <p className="text-[10px] text-slate-400 mt-1 leading-snug">
                      Field crew is on-site installing the physical water meter.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setEditStatus('Installed');
                      if (!editCompletionDate) {
                        setEditCompletionDate(new Date().toISOString().split('T')[0]);
                      }
                    }}
                    className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                      editStatus === 'Installed'
                        ? 'bg-emerald-950/60 border-emerald-400 ring-1 ring-emerald-400/30'
                        : 'bg-slate-950 border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    <div className="text-xs font-black text-emerald-300 flex items-center justify-between">
                      <span>3. Meter Installed</span>
                      {editStatus === 'Installed' && (
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                      )}
                    </div>
                    <p className="text-[10px] text-slate-400 mt-1 leading-snug">
                      Notifies consumer meter is installed &amp; waiting for account validation.
                    </p>
                  </button>
                </div>
              </div>

              {/* Status & Schedule Controls */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1.5">
                    Installation Status <span className="text-rose-400">*</span>
                  </label>
                  <select
                    value={editStatus}
                    onChange={(e) => setEditStatus(e.target.value as InstallationStatus)}
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 text-xs font-bold text-white focus:outline-none focus:border-blue-500 cursor-pointer"
                  >
                    {INSTALLATION_STATUS_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1.5">
                    {editStatus === 'Rescheduled'
                      ? 'Revised Installation Date *'
                      : 'Confirmed Installation Schedule Date'}
                  </label>
                  <input
                    type="date"
                    value={editConfirmedDate}
                    onChange={(e) => setEditConfirmedDate(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 text-xs font-mono tabular-nums text-white focus:outline-none focus:border-blue-500"
                  />
                </div>

                {editStatus === 'Installed' && (
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-bold text-emerald-300 mb-1.5">
                      Physical Installation Completion Date
                    </label>
                    <input
                      type="date"
                      value={editCompletionDate}
                      onChange={(e) => setEditCompletionDate(e.target.value)}
                      className="w-full bg-slate-950 border border-emerald-700/60 rounded-xl px-3.5 py-2.5 text-xs font-mono tabular-nums text-white focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1.5">
                  Administrator Remarks / Consumer Instructions
                </label>
                <textarea
                  rows={3}
                  value={editAdminRemarks}
                  onChange={(e) => setEditAdminRemarks(e.target.value)}
                  placeholder={
                    editStatus === 'Rescheduled'
                      ? 'Provide the reason for rescheduling and any instructions for the consumer...'
                      : editStatus === 'Installed'
                      ? 'Optional installation completion remarks (Consumer will be notified that their water meter is installed and to wait for account validation)...'
                      : 'Provide schedule confirmation notes, site preparation instructions, or remarks...'
                  }
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-blue-500"
                />
              </div>

              {/* Automatic Notification Live Outcome Preview */}
              <div
                className={`bg-slate-950 border rounded-xl p-3.5 text-xs leading-relaxed ${
                  editStatus === 'Installed'
                    ? 'border-emerald-700/70 text-emerald-100'
                    : 'border-sky-900/60 text-slate-300'
                }`}
              >
                <strong className={editStatus === 'Installed' ? 'text-emerald-300' : 'text-sky-300'}>
                  Automatic Consumer Notification ({editStatus}):
                </strong>{' '}
                {editStatus === 'Installed' ? (
                  <>
                    Saving will immediately notify <strong className="text-white">{reviewingRequest.consumerName}</strong> that{' '}
                    <strong className="text-emerald-300">their physical water meter has been installed</strong> and instruct them to{' '}
                    <strong className="text-emerald-300">wait while Administration validates and updates their account</strong> to issue their official Account Number and Meter Tag Number.
                  </>
                ) : (
                  <>
                    Saving changes will automatically dispatch an official Tagoloan Water District{' '}
                    <strong className="text-white">&ldquo;{editStatus}&rdquo;</strong> notice to{' '}
                    <strong className="text-white">{reviewingRequest.consumerName}</strong> in their Consumer Portal Notification Center.
                  </>
                )}
              </div>

              {/* Activity Timeline */}
              {reviewingRequest.history && reviewingRequest.history.length > 0 && (
                <div className="space-y-2 pt-2 border-t border-slate-800">
                  <h4 className="text-[11px] font-extrabold uppercase tracking-wider text-slate-400">
                    Installation Request History
                  </h4>
                  <div className="space-y-2 max-h-44 overflow-y-auto pr-1">
                    {[...reviewingRequest.history].reverse().map((h) => (
                      <div
                        key={h.id}
                        className="bg-slate-950 border border-slate-800/90 rounded-xl px-3.5 py-2.5 text-xs flex flex-col gap-0.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-white">{h.action || h.status}</span>
                          <span className="text-[10px] font-mono tabular-nums text-slate-400">
                            {new Date(h.timestamp).toLocaleString()}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-400">
                          By <strong className="text-slate-300">{h.actorName}</strong> ({h.actorRole})
                          {h.scheduledDate ? ` · Schedule: ${formatInstallationDateDisplay(h.scheduledDate)}` : ''}
                        </div>
                        {h.remarks && <p className="text-[11px] text-slate-300 mt-0.5">{h.remarks}</p>}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <ModalFooter>
              <ModalButton
                variant="secondary"
                onClick={() => setReviewingRequest(null)}
              >
                Cancel
              </ModalButton>

              {editStatus === 'Installed' && !reviewingRequest.meterSerialNumber && (
                <ModalButton
                  variant="primary"
                  disabled={isSavingSchedule}
                  onClick={() => handleSaveScheduleAndStatus(true)}
                >
                  <span>Save &amp; Issue Water Meter ID</span>
                  <ArrowRight className="h-3.5 w-3.5 shrink-0" />
                </ModalButton>
              )}

              <ModalButton
                variant="primary"
                disabled={isSavingSchedule}
                onClick={() => handleSaveScheduleAndStatus(false)}
              >
                <Check className="h-3.5 w-3.5 shrink-0" />
                <span>{isSavingSchedule ? 'Saving...' : 'Save Update & Notify Consumer'}</span>
              </ModalButton>
            </ModalFooter>
          </>
          );
        })()}
      </Modal>

      {/* =====================================================================
          MODAL 2: PHYSICAL WATER METER ID ISSUANCE (WATER METERS MODULE ONLY)
          (Account Number and Meter Tag Number are issued in Consumers Module)
      ====================================================================== */}
      <Modal
        portal
        isOpen={Boolean(validatingRequest)}
        onClose={() => setValidatingRequest(null)}
        size="lg"
        zIndexClass="z-[165]"
        ariaLabel="Issue Physical Water Meter ID"
      >
        {validatingRequest && (
          <form
            onSubmit={handleIssueWaterMeterIdSubmit}
            className="flex flex-col flex-1 min-h-0 overflow-hidden"
          >
            <ModalHeader
              icon={<Gauge className="h-4 w-4" />}
              tone="info"
              code={validatingRequest.applicationNumber}
              eyebrow="Water Meters Module"
              status={
                validatingRequest.accountValidationStatus === 'validated'
                  ? { label: 'Validated & Active', tone: 'success' }
                  : validatingRequest.meterSerialNumber
                  ? { label: 'Meter ID Issued', tone: 'info' }
                  : { label: 'Meter Installed', tone: 'success' }
              }
              title={
                validatingRequest.accountValidationStatus === 'validated'
                  ? 'Water Meter ID & Linked Consumer Account'
                  : validatingRequest.meterSerialNumber
                  ? 'Update Physical Water Meter ID'
                  : 'Issue Physical Water Meter ID'
              }
              subtitle={
                <>
                  <span className="font-medium text-slate-200">{validatingRequest.consumerName}</span>
                  <span aria-hidden="true" className="text-slate-600 mx-1.5">·</span>
                  <span>Brgy. {validatingRequest.barangay}</span>
                </>
              }
              onClose={() => setValidatingRequest(null)}
            />

            {/* Body */}
            <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-3.5">
              {valError && (
                <div className="p-3.5 rounded-xl bg-rose-950/70 border border-rose-700/70 text-rose-200 text-xs flex items-start gap-2.5">
                  <AlertCircle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
                  <span>{valError}</span>
                </div>
              )}

              {/* Consumer & Installation Context */}
              <div className="bg-slate-950 border border-slate-800 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <span className="text-slate-400 block text-[10px] uppercase font-bold">Consumer Name</span>
                  <strong className="text-white text-sm">{validatingRequest.consumerName}</strong>
                </div>
                <div>
                  <span className="text-slate-400 block text-[10px] uppercase font-bold">Classification &amp; Barangay</span>
                  <strong className="text-slate-200">
                    {validatingRequest.consumerType || 'Residential'} · Brgy. {validatingRequest.barangay}
                  </strong>
                </div>
                <div className="sm:col-span-2">
                  <span className="text-slate-400 block text-[10px] uppercase font-bold">Service Address</span>
                  <strong className="text-slate-200">{validatingRequest.address}</strong>
                </div>
              </div>

              {validatingRequest.accountValidationStatus === 'validated' ? (
                <div className="bg-emerald-950/25 border border-emerald-800/60 rounded-2xl p-5 space-y-4 text-xs">
                  <div className="flex items-center gap-2 text-emerald-400 font-extrabold uppercase tracking-wider">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    <span>Water Meter ID Registered &amp; Consumer IDs Issued</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <span className="text-slate-400 block text-[10px] uppercase font-bold">
                        Physical Water Meter ID
                      </span>
                      <strong className="text-amber-300 font-mono tabular-nums text-base">
                        {validatingRequest.meterSerialNumber}
                      </strong>
                    </div>
                    <div>
                      <span className="text-slate-400 block text-[10px] uppercase font-bold">Meter Brand &amp; Size</span>
                      <strong className="text-slate-200">
                        {validatingRequest.meterBrand || 'EVER'} · {validatingRequest.meterSize || '1/2"'}
                      </strong>
                    </div>
                    <div>
                      <span className="text-slate-400 block text-[10px] uppercase font-bold">
                        Official Account Number (Issued in Consumers)
                      </span>
                      <strong className="text-sky-300 font-mono tabular-nums text-sm">
                        #{validatingRequest.assignedAccountNumber}
                      </strong>
                    </div>
                    <div>
                      <span className="text-slate-400 block text-[10px] uppercase font-bold">
                        Official Meter Tag Number (Issued in Consumers)
                      </span>
                      <strong className="text-white font-mono tabular-nums text-sm">
                        #{validatingRequest.assignedMeterTagNumber}
                      </strong>
                    </div>
                    <div>
                      <span className="text-slate-400 block text-[10px] uppercase font-bold">Installation Completion Date</span>
                      <strong className="text-slate-200 font-mono tabular-nums">
                        {formatInstallationDateDisplay(validatingRequest.completionDate)}
                      </strong>
                    </div>
                    <div>
                      <span className="text-slate-400 block text-[10px] uppercase font-bold">Initial Odometer Dial</span>
                      <strong className="text-emerald-300 font-mono tabular-nums">{formatOdometerReading(0)} (00000–99999)</strong>
                    </div>
                    {validatingRequest.validatedBy && (
                      <div className="sm:col-span-2 pt-2 border-t border-emerald-800/40 text-slate-400">
                        Consumer IDs issued by <strong className="text-white">{validatingRequest.validatedBy}</strong> on{' '}
                        <span className="font-mono tabular-nums">
                          {validatingRequest.validatedAt
                            ? new Date(validatingRequest.validatedAt).toLocaleString()
                            : 'N/A'}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <>
                  {/* Physical Water Meter ID Registration Fields ONLY */}
                  <div className="space-y-4">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <h4 className="text-xs font-extrabold uppercase tracking-wider text-amber-300 flex items-center gap-1.5">
                        <Gauge className="h-4 w-4 shrink-0" />
                        <span>Physical Water Meter ID Registration</span>
                      </h4>
                      <span className="text-[11px] text-amber-300/90">
                        Visible only in Admin Water Meters
                      </span>
                    </div>

                    <div className="space-y-4">
                      <div>
                        <div className="flex items-center justify-between mb-1.5">
                          <label className="text-xs font-bold text-slate-200">
                            Water Meter ID / Serial Number <span className="text-rose-400">*</span>
                          </label>
                          <button
                            type="button"
                            onClick={() => setValSerialNumber(generateSuggestedWaterMeterId())}
                            className="text-[11px] font-bold text-amber-400 hover:text-amber-300 cursor-pointer"
                          >
                            Generate Water Meter ID
                          </button>
                        </div>
                        <input
                          type="text"
                          required
                          value={valSerialNumber}
                          onChange={(e) => setValSerialNumber(e.target.value.toUpperCase())}
                          placeholder="e.g., WM-TWD-2026-482910"
                          className="w-full bg-slate-950 border border-amber-700/60 rounded-xl px-3.5 py-2.5 text-xs font-mono tabular-nums text-amber-200 placeholder-slate-500 focus:outline-none focus:border-amber-400"
                        />
                        <p className="text-[11px] text-slate-400 mt-1">
                          Unique Water Meter ID recorded in the Admin Water Meters hardware catalog.
                        </p>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                        <div>
                          <label className="block text-xs font-bold text-slate-300 mb-1.5">
                            Meter Brand / Model
                          </label>
                          <select
                            value={valMeterBrand}
                            onChange={(e) => setValMeterBrand(e.target.value)}
                            className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 text-xs font-bold text-white focus:outline-none focus:border-blue-500 cursor-pointer"
                          >
                            {METER_BRANDS.map((b) => (
                              <option key={b} value={b}>
                                {b}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label className="block text-xs font-bold text-slate-300 mb-1.5">
                            Meter Pipe Size
                          </label>
                          <select
                            value={valMeterSize}
                            onChange={(e) => setValMeterSize(e.target.value)}
                            className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 text-xs font-bold text-white focus:outline-none focus:border-blue-500 cursor-pointer"
                          >
                            {METER_SIZES.map((s) => (
                              <option key={s} value={s}>
                                {s}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label className="block text-xs font-bold text-slate-300 mb-1.5">
                            Installation Completion Date <span className="text-rose-400">*</span>
                          </label>
                          <input
                            type="date"
                            required
                            value={valCompletionDate}
                            onChange={(e) => setValCompletionDate(e.target.value)}
                            className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 text-xs font-mono tabular-nums text-white focus:outline-none focus:border-blue-500"
                          />
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="bg-slate-950 border border-sky-900/60 rounded-xl p-3.5 text-xs text-slate-300 leading-relaxed space-y-1.5">
                    <div>
                      <strong className="text-sky-300">Next Step — Consumers Module:</strong> The Water Meters module only issues the physical <strong className="text-amber-300">Water Meter ID</strong>. Once saved, open the <strong className="text-white">Consumers</strong> module to issue <strong className="text-white">{validatingRequest.consumerName}</strong>&apos;s official <strong className="text-sky-300">Account Number</strong> and <strong className="text-white">Meter Tag Number</strong> and activate their portal account.
                    </div>
                  </div>
                </>
              )}
            </div>

            <ModalFooter align={validatingRequest.meterSerialNumber && validatingRequest.accountValidationStatus !== 'validated' && onOpenConsumerForRequest ? 'between' : 'end'}>
              {validatingRequest.meterSerialNumber && validatingRequest.accountValidationStatus !== 'validated' && onOpenConsumerForRequest && (
                <ModalButton
                  variant="primary"
                  onClick={() => {
                    const targetReq = validatingRequest;
                    setValidatingRequest(null);
                    onOpenConsumerForRequest(targetReq);
                  }}
                >
                  <UserCheck className="h-3.5 w-3.5 shrink-0" />
                  <span>Issue Account &amp; Tag in Consumers</span>
                </ModalButton>
              )}

              <div className="flex items-center gap-2 ml-auto">
                <ModalButton
                  variant="secondary"
                  onClick={() => setValidatingRequest(null)}
                >
                  {validatingRequest.accountValidationStatus === 'validated' ? 'Close' : 'Cancel'}
                </ModalButton>

                {validatingRequest.accountValidationStatus !== 'validated' && (
                  <ModalButton
                    type="submit"
                    variant="success"
                    disabled={isValidatingAccount}
                  >
                    <Gauge className="h-3.5 w-3.5 shrink-0" />
                    <span>
                      {isValidatingAccount
                        ? 'Saving Water Meter ID...'
                        : validatingRequest.meterSerialNumber
                        ? 'Update Water Meter ID'
                        : 'Issue Water Meter ID'}
                    </span>
                  </ModalButton>
                )}
              </div>
            </ModalFooter>
          </form>
        )}
      </Modal>

      {/* Complete Read-Only Installation Request & Applicant Details Modal (Row Click) */}
      <Modal
        portal
        isOpen={Boolean(viewingRequestDetail)}
        onClose={() => setViewingRequestDetail(null)}
        size="lg"
        zIndexClass="z-[160]"
        ariaLabel="Installation Request Details"
      >
        {viewingRequestDetail && (() => {
          const detailStatusTone: ModalTone =
            viewingRequestDetail.status === 'Installed'
              ? 'success'
              : viewingRequestDetail.status === 'Cancelled' || viewingRequestDetail.status === 'Rejected'
              ? 'danger'
              : viewingRequestDetail.status === 'Pending Review' || viewingRequestDetail.status === 'Rescheduled'
              ? 'warning'
              : 'info';
          return (
          <>
            <ModalHeader
              icon={<FileText className="h-4 w-4" />}
              tone="info"
              code={viewingRequestDetail.applicationNumber}
              eyebrow={`Submitted ${formatInstallationDateDisplay(viewingRequestDetail.submissionDate)}`}
              status={{ label: viewingRequestDetail.status, tone: detailStatusTone }}
              title={viewingRequestDetail.consumerName}
              subtitle={`Brgy. ${viewingRequestDetail.barangay || 'Tagoloan'} · ${viewingRequestDetail.consumerType || 'Residential'}`}
              onClose={() => setViewingRequestDetail(null)}
            />

            <div className="px-5 py-4 space-y-3.5 flex-1 min-h-0 overflow-y-auto text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-slate-950 border border-slate-800 rounded-xl p-4">
                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-500 block">Consumer Name</span>
                  <span className="font-bold text-white">{viewingRequestDetail.consumerName}</span>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-500 block">Classification</span>
                  <span className="font-semibold text-slate-200">{viewingRequestDetail.consumerType || 'Residential'}</span>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-500 block">Contact Number</span>
                  <span className="font-mono tabular-nums text-slate-200">{viewingRequestDetail.contactNumber || 'N/A'}</span>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-500 block">Email Address</span>
                  <span className="text-slate-200">{viewingRequestDetail.consumerEmail || 'N/A'}</span>
                </div>
                <div className="sm:col-span-2">
                  <span className="text-[10px] font-bold uppercase text-slate-500 block">Service Address &amp; Barangay</span>
                  <span className="text-slate-200 font-medium">
                    {viewingRequestDetail.address} (Brgy. {viewingRequestDetail.barangay || 'Tagoloan'})
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-slate-950 border border-slate-800 rounded-xl p-4">
                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-500 block">Requested Schedule</span>
                  <span className="font-mono tabular-nums font-bold text-slate-200">
                    {formatInstallationDateDisplay(viewingRequestDetail.preferredInstallationDate)}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-500 block">Confirmed Schedule</span>
                  <span className="font-mono tabular-nums font-bold text-sky-300">
                    {viewingRequestDetail.confirmedInstallationDate
                      ? formatInstallationDateDisplay(viewingRequestDetail.confirmedInstallationDate)
                      : 'Not yet confirmed'}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-500 block">Completion Date</span>
                  <span className="font-mono tabular-nums font-bold text-emerald-400">
                    {viewingRequestDetail.completionDate
                      ? formatInstallationDateDisplay(viewingRequestDetail.completionDate)
                      : 'Pending completion'}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-slate-950 border border-slate-800 rounded-xl p-4">
                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-500 block">Official Account #</span>
                  <span className="font-mono tabular-nums font-bold text-sky-400">
                    {viewingRequestDetail.assignedAccountNumber ? `#${viewingRequestDetail.assignedAccountNumber}` : 'Pending Validation'}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-500 block">Official Meter Tag #</span>
                  <span className="font-mono tabular-nums font-bold text-white">
                    {viewingRequestDetail.assignedMeterTagNumber ? `#${viewingRequestDetail.assignedMeterTagNumber}` : 'Pending Validation'}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-500 block">Water Meter ID / Serial #</span>
                  <span className="font-mono tabular-nums font-bold text-amber-300">
                    {viewingRequestDetail.meterSerialNumber || 'Not issued yet'}
                  </span>
                </div>
              </div>

              {(viewingRequestDetail.consumerRemarks || viewingRequestDetail.adminRemarks || viewingRequestDetail.responsiblePersonnel) && (
                <div className="bg-slate-950 border border-slate-800 rounded-xl p-4 space-y-2.5">
                  {viewingRequestDetail.responsiblePersonnel && (
                    <div>
                      <span className="text-[10px] font-bold uppercase text-slate-500 block">Field Route Assignment</span>
                      <span className="text-slate-200 font-semibold">{viewingRequestDetail.responsiblePersonnel}</span>
                    </div>
                  )}
                  {viewingRequestDetail.consumerRemarks && (
                    <div>
                      <span className="text-[10px] font-bold uppercase text-slate-500 block">Applicant Instructions / Remarks</span>
                      <p className="text-slate-300 leading-relaxed">{viewingRequestDetail.consumerRemarks}</p>
                    </div>
                  )}
                  {viewingRequestDetail.adminRemarks && (
                    <div>
                      <span className="text-[10px] font-bold uppercase text-slate-500 block">Administrator Remarks</span>
                      <p className="text-slate-200 leading-relaxed">{viewingRequestDetail.adminRemarks}</p>
                    </div>
                  )}
                </div>
              )}

              {Array.isArray(viewingRequestDetail.history) && viewingRequestDetail.history.length > 0 && (
                <div className="space-y-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                    Activity &amp; Schedule History
                  </span>
                  <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                    {[...viewingRequestDetail.history]
                      .sort((a, b) => new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime())
                      .map((h) => (
                        <div
                          key={h.id}
                          className="p-2.5 rounded-xl bg-slate-950 border border-slate-800 flex items-center justify-between gap-2 text-[11px]"
                        >
                          <div>
                            <span className="font-bold text-white">{h.action || h.status}</span>
                            {h.remarks && <p className="text-slate-400 mt-0.5">{h.remarks}</p>}
                          </div>
                          <span className="font-mono tabular-nums text-[10px] text-slate-500 shrink-0">
                            {new Date(h.timestamp).toLocaleString()}
                          </span>
                        </div>
                      ))}
                  </div>
                </div>
              )}
            </div>

            <ModalFooter align="between">
              <div className="flex flex-wrap items-center gap-2">
                <ModalButton
                  variant="warning"
                  onClick={() => {
                    const target = viewingRequestDetail;
                    setViewingRequestDetail(null);
                    openReviewModal(target);
                  }}
                >
                  {viewingRequestDetail.status === 'Pending Review'
                    ? 'Accept / Update Status'
                    : 'Update Status & Schedule'}
                </ModalButton>
                {viewingRequestDetail.status === 'Installed' && (
                  <ModalButton
                    variant="primary"
                    onClick={() => {
                      const target = viewingRequestDetail;
                      setViewingRequestDetail(null);
                      openValidationModal(target);
                    }}
                  >
                    <Gauge className="h-3.5 w-3.5" />
                    <span>
                      {viewingRequestDetail.meterSerialNumber
                        ? 'Water Meter ID Details'
                        : 'Issue Water Meter ID'}
                    </span>
                  </ModalButton>
                )}
                {viewingRequestDetail.status === 'Installed' &&
                  Boolean(viewingRequestDetail.meterSerialNumber) &&
                  viewingRequestDetail.accountValidationStatus !== 'validated' &&
                  onOpenConsumerForRequest && (
                    <ModalButton
                      variant="success"
                      onClick={() => {
                        const target = viewingRequestDetail;
                        setViewingRequestDetail(null);
                        onOpenConsumerForRequest(target);
                      }}
                    >
                      <UserCheck className="h-3.5 w-3.5" />
                      <span>Issue IDs in Consumers</span>
                    </ModalButton>
                  )}
              </div>

              <ModalButton
                variant="secondary"
                onClick={() => setViewingRequestDetail(null)}
                className="ml-auto"
              >
                Close
              </ModalButton>
            </ModalFooter>
          </>
          );
        })()}
      </Modal>
    </div>
  );
};
