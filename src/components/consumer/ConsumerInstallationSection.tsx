import React, { useState, useMemo } from 'react';
import {
  Calendar,
  CheckCircle2,
  MapPin,
  Phone,
  Send,
  User as UserIcon,
  Wrench,
  XCircle,
  AlertCircle,
  History,
  ChevronRight,
} from 'lucide-react';
import { Consumer, User, WaterMeterInstallationRequest } from '../../types';
import { mockDb } from '../../mockDb';
import { apiClient } from '../../services/apiClient';
import { sendRealtimeMessage } from '../../services/realtimeSocket';
import { useToast } from '../../context/ToastContext';
import {
  canConsumerSubmitInstallationRequest,
  formatInstallationDateDisplay,
  generateApplicationNumber,
} from '../../utils/installationWorkflow';
import { Modal, ModalHeader, ModalBody, ModalFooter, NoticeDetailGrid, ModalButton } from '../ui/Modal';

interface ConsumerInstallationSectionProps {
  user: User;
  consumerRecord: Consumer | null;
  installationRequests: WaterMeterInstallationRequest[];
  onRefresh: () => void;
  compactHeader?: boolean;
}

export const ConsumerInstallationSection: React.FC<ConsumerInstallationSectionProps> = ({
  user,
  consumerRecord,
  installationRequests,
  onRefresh,
  compactHeader = false,
}) => {
  const toast = useToast();

  const latestRequest = installationRequests[0] || null;
  const submissionCheck = useMemo(
    () =>
      canConsumerSubmitInstallationRequest(
        consumerRecord,
        installationRequests,
        user.email,
        user.id
      ),
    [consumerRecord, installationRequests, user.email, user.id]
  );

  const minSelectableDate = useMemo(() => new Date().toISOString().split('T')[0], []);

  const defaultApplicationNumber = useMemo(() => {
    if (consumerRecord?.applicationNumber) return consumerRecord.applicationNumber;
    if (latestRequest?.applicationNumber && latestRequest.status !== 'Cancelled') {
      return latestRequest.applicationNumber;
    }
    const existing = [
      ...mockDb.getInstallationRequests().map((r) => r.applicationNumber),
      ...mockDb.getConsumers().map((c) => c.applicationNumber),
    ];
    return generateApplicationNumber(existing);
  }, [consumerRecord?.applicationNumber, latestRequest]);

  const [consumerName, setConsumerName] = useState(
    consumerRecord?.name || user.name || ''
  );
  const [contactNumber, setContactNumber] = useState(
    consumerRecord?.contactNumber || user.contactNumber || ''
  );
  const [address, setAddress] = useState(consumerRecord?.address || '');
  const [barangay, setBarangay] = useState(consumerRecord?.barangay || '');
  const [preferredDate, setPreferredDate] = useState(() => {
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    return tomorrow.toISOString().split('T')[0];
  });
  const [consumerRemarks, setConsumerRemarks] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [justSubmittedReq, setJustSubmittedReq] = useState<WaterMeterInstallationRequest | null>(null);
  const [isScheduleModalOpen, setIsScheduleModalOpen] = useState(false);
  const [selectedHistoryEntry, setSelectedHistoryEntry] = useState<any | null>(null);

  const availableBarangays = useMemo(() => mockDb.getBarangays(), []);

  const handleSubmitRequest = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!submissionCheck.allowed) {
      setFormError(
        submissionCheck.reason ||
          'An active water meter installation request is already on file for your account.'
      );
      return;
    }

    const cleanName = (consumerName || consumerRecord?.name || user.name || '').trim();
    const cleanContact = (contactNumber || consumerRecord?.contactNumber || '').replace(/\D/g, '').slice(0, 11);
    const cleanBarangay = (barangay || consumerRecord?.barangay || '').trim();
    const cleanAddress =
      (address || consumerRecord?.address || '').trim() ||
      (cleanBarangay ? `${cleanBarangay}, Tagoloan, Misamis Oriental` : '');

    if (!cleanName) {
      setFormError('Please provide your full consumer name.');
      return;
    }
    if (cleanContact.length !== 11 || !cleanContact.startsWith('09')) {
      setFormError('Please provide a valid 11-digit mobile number starting with 09.');
      return;
    }
    if (!cleanBarangay) {
      setFormError('Please select your official Barangay.');
      return;
    }
    if (!cleanAddress) {
      setFormError('Please provide your complete service address.');
      return;
    }
    if (!preferredDate) {
      setFormError('Please select your preferred installation date.');
      return;
    }

    setIsSubmitting(true);

    try {
      const newReq = mockDb.createInstallationRequest({
        applicationNumber: defaultApplicationNumber,
        consumerName: cleanName,
        consumerEmail: user.email,
        contactNumber: cleanContact,
        barangay: cleanBarangay,
        address: cleanAddress,
        preferredInstallationDate: preferredDate,
        consumerRemarks: consumerRemarks.trim() || undefined,
        userId: user.id,
        linkedUserId: user.id,
      });

      apiClient.createInstallation(newReq).catch(() => {});

      sendRealtimeMessage('INSTALLATION_REQUEST_SUBMITTED', {
        request: newReq,
        applicationNumber: newReq.applicationNumber,
        consumerName: newReq.consumerName,
        preferredDate: newReq.preferredInstallationDate,
        barangay: newReq.barangay,
      });

      mockDb.addNotification({
        accountNumber: consumerRecord?.accountNumber,
        title: 'Water Meter Installation Scheduled',
        message: `Your water meter installation request under Application #${newReq.applicationNumber} has been received for ${formatInstallationDateDisplay(
          newReq.preferredInstallationDate
        )}. Tagoloan Water District staff will inspect your premises.`,
        type: 'installation',
      });

      setJustSubmittedReq(newReq);
      setIsScheduleModalOpen(false);
      setConsumerRemarks('');
      toast.success(
        'Installation Request Submitted',
        `Your request under Application #${newReq.applicationNumber} is being processed.`
      );
      onRefresh();
    } catch (err: any) {
      setFormError(err?.message || 'Could not submit installation request. Please retry.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const activeStepIndex = useMemo(() => {
    if (!latestRequest) return 0;
    if (latestRequest.status === 'Cancelled') return 0;
    if (latestRequest.accountValidationStatus === 'validated') return 4;
    if (latestRequest.status === 'Installed') return 3;
    if (
      latestRequest.status === 'Scheduled' ||
      latestRequest.confirmedInstallationDate
    ) {
      return 2;
    }
    return 1;
  }, [latestRequest]);

  const getStatusTextClass = (status: string) => {
    switch (status) {
      case 'Installed':
        return 'text-emerald-400';
      case 'Scheduled':
        return 'text-sky-400';
      case 'Pending Review':
        return 'text-amber-400';
      case 'Cancelled':
        return 'text-rose-400';
      default:
        return 'text-slate-300';
    }
  };

  const getValidationSummary = (req: WaterMeterInstallationRequest) => {
    if (req.accountValidationStatus === 'validated') {
      return { label: 'Validated & Active', tone: 'text-emerald-400' };
    }
    if (req.status === 'Installed' || req.accountValidationStatus === 'awaiting_validation') {
      return { label: 'Awaiting District Validation', tone: 'text-amber-400' };
    }
    if (req.status === 'Cancelled') {
      return { label: 'Request Cancelled', tone: 'text-rose-400' };
    }
    return { label: 'Pending Meter Installation', tone: 'text-slate-400' };
  };

  const issuedAcc =
    latestRequest?.assignedAccountNumber ||
    (consumerRecord?.accountNumber && !consumerRecord.accountNumber.toUpperCase().startsWith('PENDING')
      ? consumerRecord.accountNumber
      : '');
  const issuedTag =
    latestRequest?.assignedMeterTagNumber ||
    (consumerRecord?.meterNumber && !consumerRecord.meterNumber.toUpperCase().startsWith('PENDING')
      ? consumerRecord.meterNumber
      : '');

  const applicationRef = latestRequest?.applicationNumber || consumerRecord?.applicationNumber;

  const progressSteps = latestRequest
    ? [
        {
          step: 1,
          title: 'Request Received',
          desc: formatInstallationDateDisplay(latestRequest.submissionDate),
        },
        {
          step: 2,
          title: 'Schedule Confirmed',
          desc: latestRequest.confirmedInstallationDate
            ? formatInstallationDateDisplay(latestRequest.confirmedInstallationDate)
            : 'Pending review',
        },
        {
          step: 3,
          title: 'Meter Installed',
          desc: latestRequest.completionDate
            ? formatInstallationDateDisplay(latestRequest.completionDate)
            : 'Awaiting field crew',
        },
        {
          step: 4,
          title: 'Account Activated',
          desc:
            latestRequest.accountValidationStatus === 'validated'
              ? 'ID & tag issued'
              : 'Admin verification',
        },
      ]
    : [];

  return (
    <div className="space-y-5" id="consumer-meter-installation-section">
      {/* Clean Section Header */}
      {!compactHeader && (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="flex items-start gap-3.5 min-w-0">
            <div className="h-10 w-10 rounded-xl bg-sky-500/10 border border-sky-500/25 flex items-center justify-center text-sky-400 shrink-0 mt-0.5">
              <Wrench className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-lg font-bold text-white tracking-tight">
                Water Meter Installation
              </h2>
              <p className="text-sm text-slate-400 mt-0.5 leading-relaxed">
                Schedule your meter installation and follow each step through account activation.
              </p>
            </div>
          </div>

          {applicationRef && (
            <div className="sm:text-right shrink-0">
              <span className="block text-xs text-slate-500">Application No.</span>
              <span className="font-mono tabular-nums text-sm font-semibold text-sky-400">
                {applicationRef}
              </span>
            </div>
          )}
        </div>
      )}

      {/* Post-Submission Confirmation Banner */}
      {justSubmittedReq && (
        <div className="rounded-2xl bg-emerald-500/10 border border-emerald-500/30 p-4 sm:p-5 flex items-start gap-3">
          <CheckCircle2 className="h-5 w-5 text-emerald-400 shrink-0 mt-0.5" />
          <div className="text-sm text-emerald-100 space-y-1">
            <p className="font-semibold text-emerald-300">
              Installation request received
            </p>
            <p className="text-emerald-200/90 leading-relaxed">
              Application{' '}
              <span className="font-mono tabular-nums font-medium text-white">
                {justSubmittedReq.applicationNumber}
              </span>{' '}
              is logged for preferred date{' '}
              <span className="font-mono tabular-nums font-medium text-white">
                {formatInstallationDateDisplay(justSubmittedReq.preferredInstallationDate)}
              </span>
              . You will be notified as soon as district staff confirm your schedule.
            </p>
          </div>
        </div>
      )}

      {/* Clean Schedule Action Banner (when unscheduled or cancelled) */}
      {submissionCheck.allowed && (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="flex items-start gap-3.5 min-w-0">
            <div className="h-10 w-10 rounded-xl bg-amber-500/10 border border-amber-500/25 text-amber-400 flex items-center justify-center shrink-0 mt-0.5">
              <Calendar className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <p
                className={`text-xs font-medium ${
                  latestRequest?.status === 'Cancelled' ? 'text-rose-400' : 'text-amber-400'
                }`}
              >
                {latestRequest?.status === 'Cancelled'
                  ? 'Previous request cancelled'
                  : 'Installation not yet scheduled'}
              </p>
              <h3 className="text-base font-semibold text-white mt-0.5">
                {latestRequest?.status === 'Cancelled'
                  ? 'Pick a new installation date'
                  : 'Schedule your water meter installation'}
              </h3>
              <p className="text-sm text-slate-400 mt-1 leading-relaxed max-w-2xl">
                Choose your preferred date so our field team can inspect your location and install your water meter.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              setFormError(null);
              setIsScheduleModalOpen(true);
            }}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold transition cursor-pointer whitespace-nowrap shrink-0"
            id="schedule-installation-trigger-btn"
          >
            <Calendar className="h-4 w-4 shrink-0" />
            <span>Schedule Installation</span>
          </button>
        </div>
      )}

      {/* Main Single-Elevation Installation Tracker */}
      {latestRequest && (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl divide-y divide-slate-800">
          {/* Tracker Header */}
          <div className="p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <h3 className="text-base font-semibold text-white">
                Installation Progress
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Application{' '}
                <span className="font-mono tabular-nums text-slate-200">
                  {latestRequest.applicationNumber}
                </span>
              </p>
            </div>

            {(() => {
              const validation = getValidationSummary(latestRequest);
              return (
                <div className="flex items-center gap-2 text-xs sm:text-sm font-medium flex-wrap">
                  <span className={getStatusTextClass(latestRequest.status)}>
                    {latestRequest.status}
                  </span>
                  <span className="text-slate-600">·</span>
                  <span className={validation.tone}>{validation.label}</span>
                </div>
              );
            })()}
          </div>

          {/* 4-Step Progress Rail (or Cancelled Notice) */}
          <div className="p-5 sm:p-6">
            {latestRequest.status !== 'Cancelled' ? (
              <ol className="grid grid-cols-1 sm:grid-cols-4 gap-4 sm:gap-3">
                {progressSteps.map((item) => {
                  const isCompleted = activeStepIndex >= item.step;
                  const isCurrent = activeStepIndex === item.step;
                  return (
                    <li key={item.step} className="flex sm:flex-col items-start gap-3 sm:gap-2">
                      <div className="flex items-center sm:w-full gap-2">
                        <div
                          className={`h-7 w-7 rounded-full flex items-center justify-center text-xs font-mono tabular-nums font-semibold shrink-0 border ${
                            isCompleted
                              ? item.step === 4
                                ? 'bg-emerald-500/15 border-emerald-500/60 text-emerald-300'
                                : 'bg-sky-500/15 border-sky-500/60 text-sky-300'
                              : 'bg-slate-950 border-slate-700 text-slate-500'
                          }`}
                        >
                          {isCompleted ? (
                            <CheckCircle2 className="h-4 w-4" />
                          ) : (
                            item.step
                          )}
                        </div>
                        {item.step < 4 && (
                          <div
                            className={`hidden sm:block h-px flex-1 ${
                              activeStepIndex > item.step ? 'bg-sky-500/60' : 'bg-slate-800'
                            }`}
                          />
                        )}
                      </div>
                      <div className="min-w-0">
                        <p
                          className={`text-sm font-medium ${
                            isCurrent
                              ? 'text-white'
                              : isCompleted
                                ? 'text-slate-200'
                                : 'text-slate-500'
                          }`}
                        >
                          {item.title}
                        </p>
                        <p className="text-xs font-mono tabular-nums text-slate-400 mt-0.5">
                          {item.desc}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ol>
            ) : (
              <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 p-4 flex items-start gap-3 text-sm text-rose-200">
                <XCircle className="h-5 w-5 text-rose-400 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold text-rose-200">
                    This installation request was cancelled.
                  </p>
                  {latestRequest.adminRemarks && (
                    <p className="text-rose-200/90 mt-1">Remarks: {latestRequest.adminRemarks}</p>
                  )}
                  <p className="text-xs text-rose-300/80 mt-1">
                    Use the Schedule Installation button above to submit a new preferred date.
                  </p>
                </div>
              </div>
            )}

            {/* Status Callouts (Installed awaiting validation OR Validated Credentials) */}
            {latestRequest.status === 'Installed' &&
              latestRequest.accountValidationStatus !== 'validated' && (
                <div className="mt-5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 p-4 flex items-start gap-3 text-sm text-emerald-200">
                  <CheckCircle2 className="h-5 w-5 text-emerald-400 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold text-emerald-300">
                      Meter installed — awaiting final validation
                    </p>
                    <p className="text-emerald-200/90 mt-0.5 leading-relaxed">
                      Our field crew has completed physical installation. Once district administration completes verification, your Account Number and Meter Tag Number will appear below.
                    </p>
                  </div>
                </div>
              )}

            {latestRequest.accountValidationStatus === 'validated' && issuedAcc && issuedTag && (
              <div className="mt-5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                <div className="flex items-start gap-3">
                  <CheckCircle2 className="h-5 w-5 text-emerald-400 shrink-0 mt-0.5" />
                  <div>
                    <p className="text-sm font-semibold text-emerald-300">
                      Account Validated & Active
                    </p>
                    <p className="text-xs text-emerald-200/80 mt-0.5">
                      Your official credentials are now linked to your portal account.
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-6 shrink-0">
                  <div>
                    <span className="block text-xs text-slate-400">Account Number</span>
                    <span className="font-mono tabular-nums text-sm font-semibold text-emerald-300">
                      {issuedAcc}
                    </span>
                  </div>
                  <div>
                    <span className="block text-xs text-slate-400">Meter Tag Number</span>
                    <span className="font-mono tabular-nums text-sm font-semibold text-sky-300">
                      {issuedTag}
                    </span>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Flat Key-Value Details Grid (Zero Nested Cards) */}
          <dl className="p-5 sm:p-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-x-6 gap-y-4">
            <div>
              <dt className="text-xs text-slate-400">Application Number</dt>
              <dd className="text-sm font-mono tabular-nums font-medium text-white mt-0.5">
                {latestRequest.applicationNumber}
              </dd>
            </div>

            <div>
              <dt className="text-xs text-slate-400">Request Submitted</dt>
              <dd className="text-sm font-mono tabular-nums text-slate-200 mt-0.5">
                {formatInstallationDateDisplay(latestRequest.submissionDate)}
              </dd>
            </div>

            <div>
              <dt className="text-xs text-slate-400">Preferred Date</dt>
              <dd className="text-sm font-mono tabular-nums text-slate-200 mt-0.5">
                {formatInstallationDateDisplay(latestRequest.preferredInstallationDate)}
              </dd>
            </div>

            <div>
              <dt className="text-xs text-slate-400">Confirmed Schedule</dt>
              <dd className="text-sm font-mono tabular-nums font-medium text-sky-400 mt-0.5">
                {latestRequest.confirmedInstallationDate
                  ? formatInstallationDateDisplay(latestRequest.confirmedInstallationDate)
                  : 'Awaiting confirmation'}
              </dd>
            </div>

            <div>
              <dt className="text-xs text-slate-400">Completion Date</dt>
              <dd className="text-sm font-mono tabular-nums text-slate-200 mt-0.5">
                {latestRequest.completionDate
                  ? formatInstallationDateDisplay(latestRequest.completionDate)
                  : 'Pending completion'}
              </dd>
            </div>

            <div className="sm:col-span-2 lg:col-span-3">
              <dt className="text-xs text-slate-400">Account Validation</dt>
              <dd className="text-sm text-slate-200 mt-0.5">
                {latestRequest.accountValidationStatus === 'validated'
                  ? 'Verified — Official Account Number and Meter Tag issued'
                  : latestRequest.status === 'Installed'
                    ? 'Meter installed — awaiting district verification'
                    : 'Issued after physical meter installation and verification'}
              </dd>
            </div>
          </dl>

          {/* Remarks & Service Location */}
          <div className="p-5 sm:p-6 grid grid-cols-1 sm:grid-cols-2 gap-6">
            <div className="space-y-1">
              <h4 className="text-xs font-medium text-slate-400">District Remarks</h4>
              <p className="text-sm text-slate-200 leading-relaxed">
                {latestRequest.adminRemarks || 'No remarks from Tagoloan Water District yet.'}
              </p>
            </div>

            <div className="space-y-1">
              <h4 className="text-xs font-medium text-slate-400">Service Location & Notes</h4>
              <p className="text-sm text-slate-200 leading-relaxed">{latestRequest.address}</p>
              {latestRequest.consumerRemarks && (
                <p className="text-xs text-slate-400 mt-1">
                  Note: {latestRequest.consumerRemarks}
                </p>
              )}
            </div>
          </div>

          {/* Clean Hairline-Divided Activity Log */}
          {Array.isArray(latestRequest.history) && latestRequest.history.length > 0 && (
            <div className="p-5 sm:p-6 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-xs font-semibold text-slate-300 flex items-center gap-2">
                  <History className="h-4 w-4 text-sky-400" />
                  <span>Activity History</span>
                </h4>
                <span className="text-xs text-slate-500">Click any row for details</span>
              </div>

              <div className="divide-y divide-slate-800/80 border-t border-slate-800 max-h-64 overflow-y-auto">
                {[...latestRequest.history]
                  .sort((a, b) => new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime())
                  .map((entry) => (
                    <button
                      type="button"
                      key={entry.id}
                      onClick={() => setSelectedHistoryEntry(entry)}
                      className="w-full py-3 px-1 hover:bg-slate-800/40 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5 text-left transition cursor-pointer"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-2 flex-wrap text-sm">
                          <span className="font-medium text-slate-100">
                            {entry.action || entry.status}
                          </span>
                          <span className="text-slate-600">·</span>
                          <span className={`text-xs font-medium ${getStatusTextClass(entry.status)}`}>
                            {entry.status}
                          </span>
                          {entry.scheduledDate && (
                            <>
                              <span className="text-slate-600">·</span>
                              <span className="text-xs font-mono tabular-nums text-sky-400">
                                {formatInstallationDateDisplay(entry.scheduledDate)}
                              </span>
                            </>
                          )}
                        </div>
                        {entry.remarks && (
                          <p className="text-xs text-slate-400 line-clamp-1">{entry.remarks}</p>
                        )}
                      </div>

                      <div className="flex items-center gap-2 text-xs text-slate-400 shrink-0">
                        <div className="sm:text-right">
                          <div className="font-mono tabular-nums">
                            {new Date(entry.timestamp).toLocaleString()}
                          </div>
                          <div className="text-slate-500">
                            {entry.actorRole === 'admin' ? 'Tagoloan Water District' : entry.actorName}
                          </div>
                        </div>
                        <ChevronRight className="h-4 w-4 text-slate-600 hidden sm:block shrink-0" />
                      </div>
                    </button>
                  ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Clean Schedule Water Meter Installation Modal */}
      <Modal
        isOpen={Boolean(isScheduleModalOpen && submissionCheck.allowed)}
        onClose={() => setIsScheduleModalOpen(false)}
        size="lg"
        zIndexClass="z-50"
        ariaLabel="Schedule Water Meter Installation"
      >
        <ModalHeader
          icon={<Wrench className="h-4 w-4" />}
          tone="info"
          eyebrow={
            <span className="font-mono tabular-nums">
              Application #{defaultApplicationNumber}
            </span>
          }
          title="Schedule Water Meter Installation"
          onClose={() => setIsScheduleModalOpen(false)}
        />

        <form onSubmit={handleSubmitRequest} className="flex flex-col flex-1 min-h-0 overflow-hidden text-left">
          <ModalBody className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label htmlFor="sched-name" className="block text-xs font-medium text-slate-300">
                  Consumer Name <span className="text-rose-400">*</span>
                </label>
                <div className="relative">
                  <UserIcon className="h-4 w-4 text-slate-500 absolute left-3.5 top-3 pointer-events-none" />
                  <input
                    id="sched-name"
                    type="text"
                    required
                    value={consumerName}
                    onChange={(e) => setConsumerName(e.target.value)}
                    className="w-full rounded-xl border border-slate-700/80 bg-slate-950 pl-10 pr-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-sky-500 focus:ring-1 focus:ring-sky-500"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="sched-phone" className="block text-xs font-medium text-slate-300">
                  Mobile Number <span className="text-rose-400">*</span>
                </label>
                <div className="relative">
                  <Phone className="h-4 w-4 text-slate-500 absolute left-3.5 top-3 pointer-events-none" />
                  <input
                    id="sched-phone"
                    type="tel"
                    inputMode="numeric"
                    maxLength={11}
                    required
                    value={contactNumber}
                    onChange={(e) => setContactNumber(e.target.value.replace(/\D/g, '').slice(0, 11))}
                    placeholder="09171234567"
                    className="w-full rounded-xl border border-slate-700/80 bg-slate-950 pl-10 pr-3.5 py-2.5 text-sm font-mono tabular-nums text-white focus:outline-none focus:border-sky-500 focus:ring-1 focus:ring-sky-500"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="sched-barangay" className="block text-xs font-medium text-slate-300">
                  Barangay <span className="text-rose-400">*</span>
                </label>
                <select
                  id="sched-barangay"
                  required
                  value={barangay}
                  onChange={(e) => setBarangay(e.target.value)}
                  className="w-full rounded-xl border border-slate-700/80 bg-slate-950 px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-sky-500 focus:ring-1 focus:ring-sky-500"
                >
                  <option value="">Select Barangay</option>
                  {availableBarangays.map((b) => (
                    <option key={b.id} value={b.name}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="sched-date" className="block text-xs font-medium text-slate-300">
                  Preferred Installation Date <span className="text-rose-400">*</span>
                </label>
                <input
                  id="sched-date"
                  type="date"
                  required
                  min={minSelectableDate}
                  value={preferredDate}
                  onChange={(e) => setPreferredDate(e.target.value)}
                  className="w-full rounded-xl border border-slate-700/80 bg-slate-950 px-3.5 py-2.5 text-sm font-mono tabular-nums text-white focus:outline-none focus:border-sky-500 focus:ring-1 focus:ring-sky-500"
                />
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <label htmlFor="sched-address" className="block text-xs font-medium text-slate-300">
                  Complete Service Address <span className="text-rose-400">*</span>
                </label>
                <div className="relative">
                  <MapPin className="h-4 w-4 text-slate-500 absolute left-3.5 top-3 pointer-events-none" />
                  <input
                    id="sched-address"
                    type="text"
                    required
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="Sitio / Zone / Street, Barangay, Tagoloan, Misamis Oriental"
                    className="w-full rounded-xl border border-slate-700/80 bg-slate-950 pl-10 pr-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-sky-500 focus:ring-1 focus:ring-sky-500"
                  />
                </div>
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <label htmlFor="sched-remarks" className="block text-xs font-medium text-slate-300">
                  Site Landmark or Instructions <span className="text-slate-500">(optional)</span>
                </label>
                <textarea
                  id="sched-remarks"
                  rows={2}
                  value={consumerRemarks}
                  onChange={(e) => setConsumerRemarks(e.target.value)}
                  placeholder="House landmark, gate instructions, or preferred time of day..."
                  className="w-full rounded-xl border border-slate-700/80 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-sky-500 focus:ring-1 focus:ring-sky-500 resize-none"
                />
              </div>
            </div>

            {formError && (
              <div className="rounded-xl bg-rose-500/10 border border-rose-500/40 px-3.5 py-2.5 flex items-center gap-2 text-sm text-rose-300">
                <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
                <span>{formError}</span>
              </div>
            )}
          </ModalBody>

          <ModalFooter>
            <ModalButton variant="secondary" onClick={() => setIsScheduleModalOpen(false)}>
              Cancel
            </ModalButton>
            <ModalButton type="submit" variant="primary" disabled={isSubmitting}>
              <Send className="h-3.5 w-3.5" />
              <span>{isSubmitting ? 'Submitting...' : 'Submit Request'}</span>
            </ModalButton>
          </ModalFooter>
        </form>
      </Modal>

      {/* Installation Activity Detail Modal */}
      <Modal
        isOpen={Boolean(selectedHistoryEntry && latestRequest)}
        onClose={() => setSelectedHistoryEntry(null)}
        size="sm"
        zIndexClass="z-50"
        ariaLabel="Installation Activity Detail"
      >
        {selectedHistoryEntry && latestRequest && (
          <>
            <ModalHeader
              icon={<History className="h-4 w-4" />}
              tone="info"
              eyebrow={
                <span className="font-mono tabular-nums">
                  Application #{latestRequest.applicationNumber}
                </span>
              }
              title={selectedHistoryEntry.action || selectedHistoryEntry.status}
              onClose={() => setSelectedHistoryEntry(null)}
            />
            <ModalBody className="text-left space-y-4">
              <NoticeDetailGrid
                items={[
                  { label: 'Status', value: selectedHistoryEntry.status },
                  {
                    label: 'Recorded At',
                    value: new Date(selectedHistoryEntry.timestamp).toLocaleString(),
                    mono: true,
                  },
                  ...(selectedHistoryEntry.scheduledDate
                    ? [
                        {
                          label: 'Scheduled Date',
                          value: formatInstallationDateDisplay(selectedHistoryEntry.scheduledDate),
                          tone: 'info' as const,
                          mono: true,
                        },
                      ]
                    : []),
                  {
                    label: 'Updated By',
                    value:
                      selectedHistoryEntry.actorRole === 'admin'
                        ? 'Tagoloan Water District'
                        : selectedHistoryEntry.actorName,
                  },
                ]}
              />

              {selectedHistoryEntry.remarks && (
                <div className="pt-3 border-t border-slate-800 space-y-1">
                  <div className="text-xs text-slate-400">Remarks &amp; Details</div>
                  <p className="text-sm text-slate-200 leading-relaxed whitespace-pre-wrap">
                    {selectedHistoryEntry.remarks}
                  </p>
                </div>
              )}
            </ModalBody>
            <ModalFooter>
              <ModalButton variant="primary" onClick={() => setSelectedHistoryEntry(null)}>
                Close
              </ModalButton>
            </ModalFooter>
          </>
        )}
      </Modal>
    </div>
  );
};

export default ConsumerInstallationSection;
