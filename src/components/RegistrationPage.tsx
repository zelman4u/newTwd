/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Waves,
  Briefcase,
  Clock,
  Eye,
  EyeOff,
  CheckCircle2,
  XCircle,
  Lock,
  Phone,
  Calendar,
  Wrench,
} from 'lucide-react';
import { mockDb } from '../mockDb';
import { User, Consumer, Barangay } from '../types';
import { syncDocToFirestore, removeTerminatedAccountKeys, COLLECTIONS } from '../services/firebaseDb';
import { sendRealtimeMessage } from '../services/realtimeSocket';
import { useLoading } from '../context/LoadingContext';
import { useToast } from '../context/ToastContext';
import { normalizePhoneNumber, detectExistingPhoneAccount } from '../utils/phoneValidation';
import { generateApplicationNumber, formatInstallationDateDisplay } from '../utils/installationWorkflow';
import { Modal, ModalHeader, ModalBody, ModalFooter, ModalButton } from './ui/Modal';

const OFFICIAL_LOGO_URL = 'https://lh3.googleusercontent.com/d/1R8aOCfamLWF4BN_r3Nk02-6juOR6Zqjg';
const FALLBACK_LOGO_URL = 'https://drive.google.com/thumbnail?id=1R8aOCfamLWF4BN_r3Nk02-6juOR6Zqjg&sz=w200';

interface RegistrationPageProps {
  onBackToHome: () => void;
  onNavigateToLogin: () => void;
}

export default function RegistrationPage({ onBackToHome, onNavigateToLogin }: RegistrationPageProps) {
  const { showLoading, hideLoading } = useLoading();
  const toast = useToast();

  // 3D Mouse Parallax & Float Interaction (matching UnifiedLogin)
  const [mousePos, setMousePos] = useState({ x: 0, y: 0 });
  const [bgImgSrc, setBgImgSrc] = useState(OFFICIAL_LOGO_URL);
  const [bgImgLoaded, setBgImgLoaded] = useState(false);

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const { innerWidth, innerHeight } = window;
    const x = (e.clientX / innerWidth - 0.5) * 2;
    const y = (e.clientY / innerHeight - 0.5) * 2;
    setMousePos({ x, y });
  };

  const handleMouseLeave = () => {
    setMousePos({ x: 0, y: 0 });
  };

  // Consumer Form State
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [contactNumber, setContactNumber] = useState('');
  const [phoneDuplicateInfo, setPhoneDuplicateInfo] = useState<{
    detected: boolean;
    accountHolder?: string;
    accountType?: string;
    message?: string;
  } | null>(null);
  const [barangay, setBarangay] = useState('');
  const [sitioZone, setSitioZone] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  // Available Barangays loaded from DB
  const [availableBarangays, setAvailableBarangays] = useState<Barangay[]>([]);

  // Consumer Classification State
  const [consumerType, setConsumerType] = useState<'Residential' | 'Commercial'>('Residential');

  // Water Meter Status & Installation Scheduling State
  const [hasExistingMeter, setHasExistingMeter] = useState<boolean>(false);
  const [scheduleOption, setScheduleOption] = useState<'now' | 'later'>('now');
  const [preferredInstallationDate, setPreferredInstallationDate] = useState<string>(() => {
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    return tomorrow.toISOString().split('T')[0];
  });
  const [installationRemarks, setInstallationRemarks] = useState('');
  const [isScheduleModalOpen, setIsScheduleModalOpen] = useState(false);
  const [scheduleModalError, setScheduleModalError] = useState<string | null>(null);

  const minSelectableDate = useMemo(() => new Date().toISOString().split('T')[0], []);
  const [previewApplicationNumber] = useState<string>(() => {
    const existing = [
      ...mockDb.getInstallationRequests().map((r) => r.applicationNumber),
      ...mockDb.getConsumers().map((c) => c.applicationNumber),
    ];
    return generateApplicationNumber(existing);
  });

  // Logic State
  const [error, setError] = useState<string | null>(null);
  const [isValidating, setIsValidating] = useState(false);
  const [isSuccessModal, setIsSuccessModal] = useState(false);
  const [registeredSummary, setRegisteredSummary] = useState<{
    accountNumber: string;
    applicationNumber?: string;
    fullName: string;
    email: string;
    contactNumber: string;
    barangayName: string;
    barangayId?: string;
    sitioZone?: string;
    fullAddress?: string;
    consumerType?: string;
    hasExistingMeter: boolean;
    scheduleOption?: 'now' | 'later';
    preferredInstallationDate?: string;
    installationRemarks?: string;
    status: string;
  } | null>(null);

  useEffect(() => {
    const refreshBarangays = () => {
      setAvailableBarangays(mockDb.getBarangays());
    };
    refreshBarangays();
    window.addEventListener('twd_database_updated', refreshBarangays);
    return () => window.removeEventListener('twd_database_updated', refreshBarangays);
  }, []);

  useEffect(() => {
    if (!isScheduleModalOpen) return;
    const handleEsc = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setIsScheduleModalOpen(false);
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [isScheduleModalOpen]);

  // Handle contact number input with strict 11-digit constraint & real-time duplicate detection
  const handleContactNumberChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const rawDigits = e.target.value.replace(/\D/g, '').slice(0, 11);
    setContactNumber(rawDigits);
    setError(null);

    if (rawDigits.length === 11) {
      if (!rawDigits.startsWith('09')) {
        setPhoneDuplicateInfo({
          detected: true,
          message: 'Mobile number must start with 09 (e.g. 09171234567).',
        });
        return;
      }

      const match = detectExistingPhoneAccount(rawDigits);
      if (match) {
        setPhoneDuplicateInfo({
          detected: true,
          accountHolder: match.name,
          accountType: match.type,
          message: `This mobile number (${rawDigits}) is already connected to an existing account (${match.name}).`,
        });
      } else {
        setPhoneDuplicateInfo({
          detected: false,
        });
      }
    } else {
      setPhoneDuplicateInfo(null);
    }
  };

  const validateAccountFields = (): boolean => {
    setError(null);

    if (!fullName.trim()) {
      setError('Please provide your full official name.');
      return false;
    }

    if (!email.trim() || !contactNumber.trim() || !password.trim()) {
      setError('Please complete all required fields.');
      return false;
    }

    const cleanPhone = normalizePhoneNumber(contactNumber);
    if (cleanPhone.length !== 11) {
      setError(`Mobile number must contain exactly 11 digits (e.g. 09171234567). Current length: ${cleanPhone.length} digits.`);
      return false;
    }

    if (!cleanPhone.startsWith('09')) {
      setError('Mobile number must start with 09 (e.g. 09171234567).');
      return false;
    }

    const existingPhoneAccount = detectExistingPhoneAccount(cleanPhone);
    if (existingPhoneAccount) {
      setError(`Mobile number "${cleanPhone}" is already connected to an existing account (${existingPhoneAccount.name}). Duplicate phone numbers are strictly prohibited in the system.`);
      return false;
    }

    if (!confirmPassword.trim()) {
      setError('Please re-enter your password to confirm.');
      return false;
    }

    if (password !== confirmPassword) {
      setError('Passwords do not match. Please ensure both password fields are identical.');
      return false;
    }

    if (password.length < 6) {
      setError('Password must be at least 6 characters in length.');
      return false;
    }

    if (!barangay || barangay.trim() === '') {
      setError('Barangay selection is mandatory. Please select your registered Barangay from the list.');
      return false;
    }

    if (!sitioZone || sitioZone.trim() === '') {
      setError('Sitio / Zone is mandatory. Please enter your Sitio or Zone.');
      return false;
    }

    return true;
  };

  const executeRegistration = () => {
    const cleanPhone = normalizePhoneNumber(contactNumber);

    setIsValidating(true);
    showLoading(
      hasExistingMeter
        ? 'Provisioning Consumer Profile...'
        : scheduleOption === 'now'
          ? 'Submitting Registration & Installation Request...'
          : 'Provisioning Registration Application...',
      'Validating details with Tagoloan Water District registry'
    );

    setTimeout(() => {
      const users = mockDb.getUsers();
      const existingUser = users.find((u) => (u.email || '').toLowerCase() === email.trim().toLowerCase());
      if (existingUser) {
        hideLoading();
        setError('An account with this email address already exists. Please log in or use a different email.');
        setIsValidating(false);
        return;
      }

      const duplicatePhoneCheck = detectExistingPhoneAccount(cleanPhone);
      if (duplicatePhoneCheck) {
        hideLoading();
        setError(`Mobile number "${cleanPhone}" is already registered to existing account "${duplicatePhoneCheck.name}". Duplicate phone numbers are strictly not allowed.`);
        setIsValidating(false);
        return;
      }

      const matchedBarangay = mockDb.findOrCreateBarangay(barangay);
      const fullAddress = `${sitioZone.trim()}, ${matchedBarangay.name}, Tagoloan, Misamis Oriental`;
      const consumers = mockDb.getConsumers();

      const officialName = fullName.trim();
      const normalizedEmail = email.trim().toLowerCase();
      const cleanPassword = password.trim();
      const nowTs = Date.now();
      const emailDocKey = `email_${normalizedEmail.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
      const newUserId = `user-${nowTs}`;

      // Ensure any prior terminated tombstones for this email/id are cleared upon fresh registration
      removeTerminatedAccountKeys([normalizedEmail, newUserId]);

      const initialUserStatus: User['status'] = hasExistingMeter
        ? 'pending_approval'
        : scheduleOption === 'now'
          ? 'pending_installation'
          : 'installation_not_scheduled';

      const initialConsumerStatus: Consumer['status'] = hasExistingMeter
        ? 'pending_approval'
        : scheduleOption === 'now'
          ? 'pending_installation'
          : 'installation_not_scheduled';

      const appNumber = hasExistingMeter ? undefined : previewApplicationNumber;

      const newUser: User = {
        id: newUserId,
        email: normalizedEmail,
        name: officialName,
        role: 'consumer',
        status: initialUserStatus,
        contactNumber: cleanPhone,
        password: cleanPassword,
        passwordUpdatedAt: nowTs,
        registrationDate: new Date().toISOString().split('T')[0],
      };

      const newConsumer: Consumer = {
        id: newUserId,
        accountNumber: '',
        name: officialName,
        address: fullAddress,
        barangayId: matchedBarangay.id,
        barangay: matchedBarangay.name,
        sitioZone: sitioZone.trim(),
        contactNumber: cleanPhone,
        email: normalizedEmail,
        meterNumber: '',
        rfidTag: '',
        status: initialConsumerStatus,
        applicationNumber: appNumber,
        hasExistingMeter: hasExistingMeter,
        accountValidationStatus: hasExistingMeter ? undefined : 'pending_installation',
        isRegistered: true,
        registrationDate: new Date().toISOString().split('T')[0],
        createdAt: nowTs,
        linkedUserId: newUserId,
        consumerType: consumerType,
        outstandingBalance: 0,
      };

      mockDb.saveUsers([newUser, ...users]);
      mockDb.updateUserPassword({ userId: newUserId, email: normalizedEmail }, cleanPassword, nowTs);
      mockDb.saveConsumers([newConsumer, ...consumers]);

      let createdRequestId: string | undefined;
      if (!hasExistingMeter && scheduleOption === 'now' && appNumber) {
        const createdReq = mockDb.createInstallationRequest({
          applicationNumber: appNumber,
          consumerId: newUserId,
          linkedUserId: newUserId,
          consumerName: officialName,
          consumerEmail: normalizedEmail,
          contactNumber: cleanPhone,
          address: fullAddress,
          barangay: matchedBarangay.name,
          barangayId: matchedBarangay.id,
          sitioZone: sitioZone.trim(),
          consumerType: consumerType,
          preferredInstallationDate: preferredInstallationDate,
          consumerRemarks: installationRemarks.trim(),
        });
        createdRequestId = createdReq.id;
        newConsumer.installationRequestId = createdReq.id;
        newConsumer.installationStatus = 'Pending Review';
        sendRealtimeMessage('INSTALLATION_REQUEST_SUBMITTED', { request: createdReq });
      } else if (!hasExistingMeter && scheduleOption === 'later' && appNumber) {
        mockDb.addAuditLog(
          newUserId,
          officialName,
          'consumer',
          'Customer Portal Self-Registration (Installation Not Scheduled)',
          `Registered without an installed water meter (Application #${appNumber}) in Barangay ${matchedBarangay.name}, ${sitioZone.trim()}. Status: INSTALLATION NOT SCHEDULED.`
        );
        mockDb.addNotification({
          accountNumber: 'PENDING',
          consumerId: newUserId,
          userId: newUserId,
          consumerEmail: normalizedEmail,
          consumerName: officialName,
          applicationNumber: appNumber,
          subject: 'Registration Completed — Water Meter Installation Recommended',
          title: 'Registration Completed — Water Meter Installation Recommended',
          message: [
            `Dear ${officialName},`,
            `Your registration under Application Number ${appNumber} for ${fullAddress} has been recorded with status: Installation Not Scheduled.`,
            `We recommend scheduling your water meter installation through your Consumer Portal as soon as possible, because your official Account Number and Meter Tag Number will only be issued after physical meter installation and administrative validation are completed.`,
            `Thank you.`,
            `Tagoloan Water District`,
          ].join('\n\n'),
          type: 'installation',
          sentByAdmin: 'Tagoloan Water District',
          isFromAdmin: true,
        });
      } else {
        mockDb.addAuditLog(
          newUserId,
          officialName,
          'consumer',
          'Customer Portal Self-Registration',
          `Submitted application for existing water connection in Barangay ${matchedBarangay.name}, ${sitioZone.trim()}. Status: PENDING ADMIN ISSUANCE. Classification: ${consumerType}.`
        );
        mockDb.addNotification({
          accountNumber: 'PENDING',
          userId: newUserId,
          consumerEmail: normalizedEmail,
          consumerName: officialName,
          title: 'Registration Application Submitted',
          message: `Your registration application for Barangay ${matchedBarangay.name}, ${sitioZone.trim()} has been submitted. The administration office will verify your existing meter and issue your official Account Number and Meter Tag Number shortly.`,
          type: 'account_issue',
        });
      }

      // Direct guaranteed write to Cloud Firestore collections
      syncDocToFirestore(COLLECTIONS.USERS, newUserId, newUser, true);
      syncDocToFirestore(COLLECTIONS.USERS, emailDocKey, newUser, true);
      syncDocToFirestore(COLLECTIONS.CONSUMERS, newUserId, newConsumer, true);
      syncDocToFirestore(COLLECTIONS.CONSUMERS, emailDocKey, newConsumer, true);

      // Submit to backend server for cross-device visibility
      fetch('/api/consumers/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: officialName,
          fullName: officialName,
          email: normalizedEmail,
          contactNumber: cleanPhone,
          address: fullAddress,
          barangay: matchedBarangay.name,
          barangayId: matchedBarangay.id,
          sitioZone: sitioZone.trim(),
          consumerType: consumerType,
          linkedUserId: newUserId,
          password: cleanPassword,
          passwordUpdatedAt: nowTs,
          status: initialConsumerStatus,
          applicationNumber: appNumber,
          hasExistingMeter: hasExistingMeter,
          installationRequestId: createdRequestId,
          installationStatus: createdRequestId ? 'Pending Review' : undefined,
          accountValidationStatus: hasExistingMeter ? undefined : 'pending_installation',
        }),
      }).catch((err) => {
        console.warn('[Registration] Backend sync warning:', err);
      });

      // Update barangay consumer count
      const allBarangays = mockDb.getBarangays();
      const updatedBarangays = allBarangays.map((b) => {
        if (b.id === matchedBarangay.id) {
          return {
            ...b,
            consumers: (b.consumers || 0) + 1,
          };
        }
        return b;
      });
      mockDb.saveBarangays(updatedBarangays);

      const displayStatus = hasExistingMeter
        ? 'Pending Admin Issuance'
        : scheduleOption === 'now'
          ? 'Pending Installation'
          : 'Installation Not Scheduled';

      setRegisteredSummary({
        accountNumber: hasExistingMeter
          ? 'Pending Admin Issuance'
          : 'Issued After Meter Installation & Validation',
        applicationNumber: appNumber,
        fullName: officialName,
        email: email.trim(),
        contactNumber: cleanPhone,
        barangayName: matchedBarangay.name,
        barangayId: matchedBarangay.id,
        sitioZone: sitioZone.trim(),
        fullAddress: fullAddress,
        consumerType: consumerType,
        hasExistingMeter: hasExistingMeter,
        scheduleOption: hasExistingMeter ? undefined : scheduleOption,
        preferredInstallationDate: !hasExistingMeter && scheduleOption === 'now' ? preferredInstallationDate : undefined,
        installationRemarks: !hasExistingMeter && scheduleOption === 'now' ? installationRemarks.trim() : undefined,
        status: displayStatus,
      });

      hideLoading();
      setIsValidating(false);
      setIsSuccessModal(true);

      if (!hasExistingMeter && scheduleOption === 'now') {
        toast.success(
          'Installation Request Received',
          `Application ${appNumber} submitted! Preferred date: ${formatInstallationDateDisplay(preferredInstallationDate)}.`
        );
      } else if (!hasExistingMeter && scheduleOption === 'later') {
        toast.info(
          'Registration Completed',
          `Application ${appNumber} saved as Installation Not Scheduled. You can schedule installation anytime in your portal.`
        );
      } else {
        toast.success('Registration Submitted', `Application received for ${officialName}! Awaiting Admin account issuance.`);
      }
    }, 800);
  };

  const handleRegister = (e: React.FormEvent) => {
    e.preventDefault();
    if (!validateAccountFields()) {
      return;
    }

    setScheduleModalError(null);
    setIsScheduleModalOpen(true);
  };

  const handleCompleteRegistrationFromModal = () => {
    if (!hasExistingMeter && scheduleOption === 'now') {
      if (!preferredInstallationDate) {
        setScheduleModalError('Please select your preferred water meter installation date.');
        return;
      }
      if (preferredInstallationDate < minSelectableDate) {
        setScheduleModalError('Preferred installation date cannot be earlier than today.');
        return;
      }
    }

    setScheduleModalError(null);
    setIsScheduleModalOpen(false);
    executeRegistration();
  };

  const computedPreviewAddress =
    sitioZone.trim() && barangay.trim()
      ? `${sitioZone.trim()}, ${barangay.trim()}, Tagoloan, Misamis Oriental`
      : barangay.trim()
        ? `${barangay.trim()}, Tagoloan, Misamis Oriental`
        : 'Address pending';

  return (
    <div
      className="relative min-h-dvh md:h-dvh w-full overflow-x-hidden overflow-y-auto md:overflow-hidden flex flex-col justify-center items-center px-3 py-4 sm:px-6 bg-slate-950 text-slate-100"
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
    >
      {/* Dynamic 3D Parallax Background (matching Login Page) */}
      <div
        className="fixed inset-0 pointer-events-none overflow-hidden z-0"
        style={{ perspective: '1000px' }}
      >
        <div
          className="absolute -inset-[6%] w-[112%] h-[112%] transition-transform duration-500 ease-out animate-float-bg"
          style={{
            transform: `perspective(1000px) rotateX(${mousePos.y * -4}deg) rotateY(${mousePos.x * 5}deg) scale(1.05)`,
            transformStyle: 'preserve-3d',
          }}
        >
          <img
            src={bgImgSrc}
            alt="Tagoloan Water District Background"
            referrerPolicy="no-referrer"
            onLoad={() => setBgImgLoaded(true)}
            onError={() => {
              setBgImgSrc('https://drive.google.com/thumbnail?id=1R8aOCfamLWF4BN_r3Nk02-6juOR6Zqjg&sz=w2000');
            }}
            className={`w-full h-full object-cover object-center transition-all duration-1000 ${
              bgImgLoaded ? 'opacity-85 filter brightness-[0.7] contrast-[1.05]' : 'opacity-0'
            }`}
          />
          <div className="absolute inset-0 bg-slate-950/60"></div>
          <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/40 to-slate-950/70"></div>
        </div>
      </div>

      {/* Floating Ambient Orbs */}
      <div className="fixed top-12 right-16 h-72 w-72 bg-blue-500/10 rounded-full blur-3xl animate-float-orb pointer-events-none"></div>
      <div
        className="fixed bottom-12 left-16 h-80 w-80 bg-cyan-500/10 rounded-full blur-3xl animate-float-orb pointer-events-none"
        style={{ animationDelay: '-4s' }}
      ></div>

      {/* Centered Non-Scrollable Registration Container */}
      <div className="relative z-10 w-full max-w-2xl space-y-3 my-auto">
        {/* Compact Top Navigation Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={onBackToHome}
            className="inline-flex items-center gap-1.5 text-slate-200 hover:text-white text-xs font-medium transition px-3 py-1.5 rounded-xl bg-slate-900/80 backdrop-blur-md border border-white/15 hover:border-white/30 shadow-lg cursor-pointer whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="h-3.5 w-3.5 text-sky-400" />
            <span>Back to homepage</span>
          </button>

          <button
            type="button"
            onClick={onNavigateToLogin}
            className="text-xs text-sky-400 hover:text-sky-300 font-medium transition px-3 py-1.5 rounded-xl bg-slate-900/70 backdrop-blur-md border border-white/10 hover:border-sky-400/40 cursor-pointer whitespace-nowrap shrink-0"
          >
            Already have an account? Sign In
          </button>
        </div>

        {!isSuccessModal ? (
          <div className="bg-slate-900/90 backdrop-blur-2xl border border-white/15 shadow-[0_25px_60px_-15px_rgba(0,0,0,0.9)] rounded-2xl overflow-hidden relative ring-1 ring-blue-500/15">
            <div className="absolute top-0 left-0 right-0 h-[2px] bg-gradient-to-r from-transparent via-sky-400/60 to-transparent" />

            {/* Compact Institutional Header */}
            <div className="px-5 py-4 sm:px-6 border-b border-slate-800/90 flex items-center gap-3.5">
              <div className="h-11 w-11 rounded-xl bg-slate-950 border border-slate-700/80 p-1 flex items-center justify-center shrink-0">
                <img
                  src={OFFICIAL_LOGO_URL}
                  alt="Tagoloan Water District Logo"
                  className="h-full w-full object-contain"
                  onError={(e) => {
                    (e.currentTarget as HTMLImageElement).src = FALLBACK_LOGO_URL;
                  }}
                />
              </div>
              <div className="min-w-0">
                <h1 className="text-lg sm:text-xl font-bold text-white tracking-tight leading-tight">
                  Create Consumer Account
                </h1>
                <p className="text-xs text-slate-400 mt-0.5">
                  Tagoloan Water District · Fill in your details, then set your water meter in the next step.
                </p>
              </div>
            </div>

            <form onSubmit={handleRegister} className="p-5 sm:px-6 sm:py-5 space-y-3.5">
              {/* Row 1: Full Name & Email */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="space-y-1">
                  <label htmlFor="reg-fullname" className="block text-xs font-medium text-slate-300">
                    Full Name <span className="text-rose-400">*</span>
                  </label>
                  <input
                    id="reg-fullname"
                    type="text"
                    required
                    placeholder="e.g. Juan Dela Cruz"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="w-full bg-slate-950/85 border border-slate-700/80 focus:border-sky-500 focus:ring-1 focus:ring-sky-500 rounded-xl py-2 px-3 text-sm text-slate-100 placeholder-slate-500 focus:outline-none transition"
                  />
                </div>

                <div className="space-y-1">
                  <label htmlFor="reg-email" className="block text-xs font-medium text-slate-300">
                    Email Address <span className="text-rose-400">*</span>
                  </label>
                  <input
                    id="reg-email"
                    type="email"
                    autoComplete="email"
                    required
                    placeholder="juan@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full bg-slate-950/85 border border-slate-700/80 focus:border-sky-500 focus:ring-1 focus:ring-sky-500 rounded-xl py-2 px-3 text-sm text-slate-100 placeholder-slate-500 focus:outline-none transition"
                  />
                </div>
              </div>

              {/* Row 2: Mobile Number & Connection Type */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="reg-phone" className="block text-xs font-medium text-slate-300">
                      Mobile Number <span className="text-rose-400">*</span>
                    </label>
                    <span
                      className={`text-[11px] font-mono tabular-nums ${
                        contactNumber.length === 11
                          ? phoneDuplicateInfo?.detected
                            ? 'text-rose-400'
                            : 'text-emerald-400'
                          : 'text-slate-500'
                      }`}
                    >
                      {phoneDuplicateInfo?.detected
                        ? 'Already used'
                        : contactNumber.length === 11
                          ? 'Available'
                          : `${contactNumber.length}/11 digits`}
                    </span>
                  </div>
                  <div className="relative">
                    <Phone className="h-3.5 w-3.5 text-slate-500 absolute left-3 top-2.5 pointer-events-none" />
                    <input
                      id="reg-phone"
                      type="tel"
                      inputMode="numeric"
                      pattern="[0-9]{11}"
                      maxLength={11}
                      required
                      placeholder="09171234567"
                      value={contactNumber}
                      onChange={handleContactNumberChange}
                      className={`w-full rounded-xl py-2 pl-9 pr-3 text-sm font-mono tabular-nums placeholder-slate-500 focus:outline-none transition ${
                        phoneDuplicateInfo?.detected
                          ? 'bg-rose-950/30 border border-rose-500 text-rose-100 focus:ring-1 focus:ring-rose-500'
                          : contactNumber.length === 11
                            ? 'bg-emerald-950/20 border border-emerald-500/80 text-emerald-100 focus:ring-1 focus:ring-emerald-500'
                            : 'bg-slate-950/85 border border-slate-700/80 focus:border-sky-500 focus:ring-1 focus:ring-sky-500 text-slate-100'
                      }`}
                    />
                  </div>
                  {phoneDuplicateInfo?.detected && (
                    <p className="text-[11px] text-rose-400 flex items-center gap-1 leading-tight">
                      <XCircle className="h-3 w-3 shrink-0" />
                      <span className="truncate">
                        {phoneDuplicateInfo.accountHolder
                          ? `Linked to ${phoneDuplicateInfo.accountHolder}`
                          : phoneDuplicateInfo.message}
                      </span>
                    </p>
                  )}
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="block text-xs font-medium text-slate-300">Connection Type</span>
                    <span className="text-[11px] text-slate-500 font-mono tabular-nums">
                      2% tax · 10% late
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setConsumerType('Residential')}
                      className={`py-2 px-2.5 rounded-xl border text-left transition flex items-center justify-between gap-1.5 cursor-pointer ${
                        consumerType === 'Residential'
                          ? 'bg-sky-500/15 border-sky-500 text-white'
                          : 'bg-slate-950/80 border-slate-800 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                      }`}
                    >
                      <span className="flex items-center gap-1.5 text-xs font-medium truncate">
                        <Waves className={`h-3.5 w-3.5 shrink-0 ${consumerType === 'Residential' ? 'text-sky-400' : 'text-slate-500'}`} />
                        <span>Residential</span>
                      </span>
                      <span className="text-[11px] font-mono tabular-nums text-slate-400 shrink-0">₱10</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setConsumerType('Commercial')}
                      className={`py-2 px-2.5 rounded-xl border text-left transition flex items-center justify-between gap-1.5 cursor-pointer ${
                        consumerType === 'Commercial'
                          ? 'bg-sky-500/15 border-sky-500 text-white'
                          : 'bg-slate-950/80 border-slate-800 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                      }`}
                    >
                      <span className="flex items-center gap-1.5 text-xs font-medium truncate">
                        <Briefcase className={`h-3.5 w-3.5 shrink-0 ${consumerType === 'Commercial' ? 'text-sky-400' : 'text-slate-500'}`} />
                        <span>Commercial</span>
                      </span>
                      <span className="text-[11px] font-mono tabular-nums text-slate-400 shrink-0">₱25</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Row 3: Barangay & Sitio/Zone */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="space-y-1">
                  <label htmlFor="reg-barangay" className="block text-xs font-medium text-slate-300">
                    Barangay <span className="text-rose-400">*</span>
                  </label>
                  <select
                    id="reg-barangay"
                    required
                    value={barangay}
                    onChange={(e) => setBarangay(e.target.value)}
                    className="w-full bg-slate-950/85 border border-slate-700/80 focus:border-sky-500 focus:ring-1 focus:ring-sky-500 rounded-xl py-2 px-3 text-sm text-slate-100 focus:outline-none transition"
                  >
                    <option value="">Select Barangay</option>
                    {availableBarangays.map((b) => (
                      <option key={b.id} value={b.name}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label htmlFor="reg-sitio" className="block text-xs font-medium text-slate-300">
                    Sitio / Zone / Street <span className="text-rose-400">*</span>
                  </label>
                  <input
                    id="reg-sitio"
                    type="text"
                    required
                    placeholder="e.g. Zone 4, Sitio Riverside"
                    value={sitioZone}
                    onChange={(e) => setSitioZone(e.target.value)}
                    className="w-full bg-slate-950/85 border border-slate-700/80 focus:border-sky-500 focus:ring-1 focus:ring-sky-500 rounded-xl py-2 px-3 text-sm text-slate-100 placeholder-slate-500 focus:outline-none transition"
                  />
                </div>
              </div>

              {/* Row 4: Password & Confirm Password */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-2.5 border-t border-slate-800/80">
                <div className="space-y-1">
                  <label htmlFor="reg-password" className="block text-xs font-medium text-slate-300">
                    Portal Password <span className="text-rose-400">*</span>
                  </label>
                  <div className="relative">
                    <Lock className="h-3.5 w-3.5 text-slate-500 absolute left-3 top-2.5 pointer-events-none" />
                    <input
                      id="reg-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      required
                      placeholder="At least 6 characters"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full bg-slate-950/85 border border-slate-700/80 focus:border-sky-500 focus:ring-1 focus:ring-sky-500 rounded-xl py-2 pl-9 pr-9 text-sm text-slate-100 placeholder-slate-500 focus:outline-none transition"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-2.5 top-2 text-slate-400 hover:text-slate-200 p-0.5 cursor-pointer"
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="reg-confirm-password" className="block text-xs font-medium text-slate-300">
                      Confirm Password <span className="text-rose-400">*</span>
                    </label>
                    {confirmPassword.length > 0 && (
                      <span
                        className={`text-[11px] flex items-center gap-1 ${
                          confirmPassword === password ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {confirmPassword === password ? (
                          <>
                            <CheckCircle2 className="h-3 w-3 shrink-0" />
                            <span>Matched</span>
                          </>
                        ) : (
                          <>
                            <XCircle className="h-3 w-3 shrink-0" />
                            <span>Mismatch</span>
                          </>
                        )}
                      </span>
                    )}
                  </div>
                  <div className="relative">
                    <Lock
                      className={`h-3.5 w-3.5 absolute left-3 top-2.5 pointer-events-none transition-colors ${
                        confirmPassword.length > 0
                          ? confirmPassword === password
                            ? 'text-emerald-400'
                            : 'text-rose-400'
                          : 'text-slate-500'
                      }`}
                    />
                    <input
                      id="reg-confirm-password"
                      type={showConfirmPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      required
                      placeholder="Re-enter password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      className={`w-full rounded-xl py-2 pl-9 pr-9 text-sm placeholder-slate-500 focus:outline-none transition ${
                        confirmPassword.length > 0
                          ? confirmPassword === password
                            ? 'bg-emerald-950/20 border border-emerald-500/80 text-emerald-100'
                            : 'bg-rose-950/20 border border-rose-500 text-rose-100'
                          : 'bg-slate-950/85 border border-slate-700/80 focus:border-sky-500 focus:ring-1 focus:ring-sky-500 text-slate-100'
                      }`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                      className="absolute right-2.5 top-2 text-slate-400 hover:text-slate-200 p-0.5 cursor-pointer"
                      aria-label={showConfirmPassword ? 'Hide password' : 'Show password'}
                    >
                      {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>
              </div>

              {/* Validation Error */}
              {error && (
                <div className="bg-rose-500/15 border border-rose-500/40 text-rose-300 px-3 py-2 rounded-xl text-xs flex items-center gap-2">
                  <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
                  <span>{error}</span>
                </div>
              )}

              {/* Primary CTA */}
              <button
                type="submit"
                disabled={isValidating}
                className="w-full py-2.5 px-4 bg-gradient-to-r from-blue-600 to-sky-600 hover:from-blue-500 hover:to-sky-500 disabled:opacity-60 text-white font-semibold rounded-xl text-sm transition shadow-lg shadow-blue-600/25 cursor-pointer"
              >
                {isValidating ? 'Validating Account Information...' : 'Continue to Water Meter Setup'}
              </button>
            </form>
          </div>
        ) : (
          /* Clean Confirmation Summary */
          <div className="bg-slate-900/90 backdrop-blur-2xl border border-white/15 shadow-[0_25px_60px_-15px_rgba(0,0,0,0.9)] rounded-2xl p-6 max-w-lg mx-auto w-full space-y-5">
            <div className="flex items-start gap-3.5">
              <div
                className={`h-11 w-11 rounded-xl border flex items-center justify-center shrink-0 ${
                  registeredSummary?.scheduleOption === 'now'
                    ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                    : 'bg-amber-500/10 text-amber-400 border-amber-500/30'
                }`}
              >
                {registeredSummary?.scheduleOption === 'now' ? (
                  <CheckCircle2 className="h-5 w-5" />
                ) : (
                  <Clock className="h-5 w-5" />
                )}
              </div>
              <div className="min-w-0">
                <h2 className="text-lg sm:text-xl font-bold text-white">
                  {registeredSummary?.scheduleOption === 'now'
                    ? 'Registration & Installation Request Submitted'
                    : 'Registration Submitted'}
                </h2>
                <p className="text-sm text-slate-400 mt-1 leading-relaxed">
                  {registeredSummary?.scheduleOption === 'now'
                    ? `We received the installation request for ${registeredSummary.fullName}. District staff will review and confirm your schedule.`
                    : registeredSummary?.scheduleOption === 'later'
                      ? `Your account for ${registeredSummary.fullName} is saved. You can schedule your water meter installation anytime inside your portal.`
                      : `Your application for ${registeredSummary?.fullName} has been sent to the district office for existing meter verification.`}
                </p>
              </div>
            </div>

            <dl className="border-t border-b border-slate-800 divide-y divide-slate-800/80 text-sm">
              {registeredSummary?.applicationNumber && (
                <div className="py-2.5 flex justify-between items-center gap-4">
                  <dt className="text-slate-400">Application No.</dt>
                  <dd className="font-mono tabular-nums font-semibold text-sky-300">
                    {registeredSummary.applicationNumber}
                  </dd>
                </div>
              )}
              <div className="py-2.5 flex justify-between items-center gap-4">
                <dt className="text-slate-400">Consumer Name</dt>
                <dd className="font-medium text-slate-100 text-right">{registeredSummary?.fullName}</dd>
              </div>
              <div className="py-2.5 flex justify-between items-center gap-4">
                <dt className="text-slate-400">Mobile Number</dt>
                <dd className="font-mono tabular-nums text-slate-200">{registeredSummary?.contactNumber}</dd>
              </div>
              <div className="py-2.5 flex justify-between items-start gap-4">
                <dt className="text-slate-400 shrink-0">Service Address</dt>
                <dd className="text-slate-200 text-right">{registeredSummary?.fullAddress}</dd>
              </div>
              {registeredSummary?.preferredInstallationDate && (
                <div className="py-2.5 flex justify-between items-center gap-4">
                  <dt className="text-slate-400">Preferred Date</dt>
                  <dd className="font-mono tabular-nums font-medium text-emerald-400">
                    {formatInstallationDateDisplay(registeredSummary.preferredInstallationDate)}
                  </dd>
                </div>
              )}
              {registeredSummary?.installationRemarks && (
                <div className="py-2.5 space-y-1">
                  <dt className="text-slate-400 text-xs">Site Instructions</dt>
                  <dd className="text-slate-300 text-sm">{registeredSummary.installationRemarks}</dd>
                </div>
              )}
              <div className="py-2.5 flex justify-between items-center gap-4">
                <dt className="text-slate-400">Account & Meter ID</dt>
                <dd className="text-amber-300 font-medium text-right text-xs sm:text-sm">
                  {registeredSummary?.accountNumber}
                </dd>
              </div>
              <div className="py-2.5 flex justify-between items-center gap-4">
                <dt className="text-slate-400">Status</dt>
                <dd className="font-medium text-sky-400">{registeredSummary?.status}</dd>
              </div>
            </dl>

            {!registeredSummary?.hasExistingMeter && (
              <p className="text-xs text-slate-400 leading-relaxed">
                Your official Account Number and Meter Tag Number will be issued once physical installation and district verification are complete.
              </p>
            )}

            <button
              type="button"
              onClick={onNavigateToLogin}
              className="w-full py-2.5 px-4 bg-gradient-to-r from-blue-600 to-sky-600 hover:from-blue-500 hover:to-sky-500 text-white font-semibold rounded-xl text-sm transition cursor-pointer"
            >
              Proceed to Sign In
            </button>
          </div>
        )}
      </div>

      {/* Clean Water Meter Setup Modal */}
      <Modal
        isOpen={Boolean(isScheduleModalOpen && !isSuccessModal)}
        onClose={() => setIsScheduleModalOpen(false)}
        size="lg"
        zIndexClass="z-50"
        ariaLabel="Water Meter Setup"
      >
        <ModalHeader
          icon={
            <img
              src={OFFICIAL_LOGO_URL}
              alt="Tagoloan Water District Logo"
              className="h-5 w-5 object-contain"
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).src = FALLBACK_LOGO_URL;
              }}
            />
          }
          tone="info"
          eyebrow={<span className="font-mono tabular-nums">App #{previewApplicationNumber}</span>}
          title="Water Meter Setup"
          onClose={() => setIsScheduleModalOpen(false)}
        />

        <ModalBody className="space-y-5 text-left">
          {/* Step 1: Meter Status */}
          <div className="space-y-2.5">
            <p className="text-sm font-semibold text-white">
              Do you already have a Tagoloan Water District meter installed?
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => {
                  setHasExistingMeter(false);
                  setScheduleModalError(null);
                }}
                className={`p-3.5 rounded-xl border text-left transition cursor-pointer ${
                  !hasExistingMeter
                    ? 'bg-sky-500/10 border-sky-500 text-white'
                    : 'bg-slate-950 border-slate-800 text-slate-400 hover:border-slate-700'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className={`text-sm font-semibold ${!hasExistingMeter ? 'text-sky-300' : 'text-slate-200'}`}>
                    No, I need a new meter
                  </span>
                  <Wrench className={`h-4 w-4 shrink-0 ${!hasExistingMeter ? 'text-sky-400' : 'text-slate-500'}`} />
                </div>
                <p className="text-xs text-slate-400 mt-1">
                  Request a new meter installation at your service address.
                </p>
              </button>

              <button
                type="button"
                onClick={() => {
                  setHasExistingMeter(true);
                  setScheduleModalError(null);
                }}
                className={`p-3.5 rounded-xl border text-left transition cursor-pointer ${
                  hasExistingMeter
                    ? 'bg-emerald-500/10 border-emerald-500 text-white'
                    : 'bg-slate-950 border-slate-800 text-slate-400 hover:border-slate-700'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className={`text-sm font-semibold ${hasExistingMeter ? 'text-emerald-300' : 'text-slate-200'}`}>
                    Yes, I already have a meter
                  </span>
                  <CheckCircle2 className={`h-4 w-4 shrink-0 ${hasExistingMeter ? 'text-emerald-400' : 'text-slate-500'}`} />
                </div>
                <p className="text-xs text-slate-400 mt-1">
                  My address already has an installed district water meter.
                </p>
              </button>
            </div>
          </div>

          {/* Step 2: Scheduling Options (Directly Visible — No Hidden Toggle) */}
          {!hasExistingMeter ? (
            <div className="pt-5 border-t border-slate-800 space-y-4">
              <div className="space-y-2">
                <p className="text-sm font-semibold text-white">When would you like to schedule installation?</p>
                <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-slate-950 border border-slate-800">
                  <button
                    type="button"
                    onClick={() => {
                      setScheduleOption('now');
                      setScheduleModalError(null);
                    }}
                    className={`py-2 px-3 rounded-lg text-xs sm:text-sm font-medium transition cursor-pointer flex items-center justify-center gap-2 ${
                      scheduleOption === 'now'
                        ? 'bg-blue-600 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Calendar className="h-4 w-4 shrink-0" />
                    <span>Schedule Now</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setScheduleOption('later');
                      setScheduleModalError(null);
                    }}
                    className={`py-2 px-3 rounded-lg text-xs sm:text-sm font-medium transition cursor-pointer flex items-center justify-center gap-2 ${
                      scheduleOption === 'later'
                        ? 'bg-slate-800 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Clock className="h-4 w-4 shrink-0" />
                    <span>Schedule Later</span>
                  </button>
                </div>
              </div>

              {scheduleOption === 'now' ? (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <label htmlFor="modal-install-date" className="block text-xs font-medium text-slate-300">
                        Preferred Installation Date <span className="text-rose-400">*</span>
                      </label>
                      <input
                        id="modal-install-date"
                        type="date"
                        min={minSelectableDate}
                        value={preferredInstallationDate}
                        onChange={(e) => {
                          setPreferredInstallationDate(e.target.value);
                          setScheduleModalError(null);
                        }}
                        className="w-full bg-slate-950 border border-slate-700/80 focus:border-sky-500 focus:ring-1 focus:ring-sky-500 rounded-xl py-2.5 px-3.5 text-sm font-mono tabular-nums text-white focus:outline-none"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <span className="block text-xs font-medium text-slate-300">Selected Schedule</span>
                      <div className="w-full bg-slate-950/60 border border-slate-800 rounded-xl py-2.5 px-3.5 text-sm text-slate-200 flex items-center justify-between gap-2">
                        <span className="font-medium truncate">
                          {preferredInstallationDate
                            ? formatInstallationDateDisplay(preferredInstallationDate)
                            : 'Select a date'}
                        </span>
                        <span className="text-xs text-sky-400 shrink-0">Pending Review</span>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="modal-install-remarks" className="block text-xs font-medium text-slate-300">
                      Site Landmark or Notes <span className="text-slate-500">(optional)</span>
                    </label>
                    <textarea
                      id="modal-install-remarks"
                      rows={2}
                      value={installationRemarks}
                      onChange={(e) => setInstallationRemarks(e.target.value)}
                      placeholder="e.g. Blue gate near barangay chapel, prefer morning visit..."
                      className="w-full bg-slate-950 border border-slate-700/80 focus:border-sky-500 focus:ring-1 focus:ring-sky-500 rounded-xl py-2.5 px-3.5 text-sm text-slate-100 placeholder-slate-500 focus:outline-none resize-none"
                    />
                  </div>
                </div>
              ) : (
                <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-3.5 text-sm text-amber-200 leading-relaxed">
                  Your account will be saved as <strong className="text-amber-100">Installation Not Scheduled</strong>. You can pick an installation date anytime after signing in. Official Account and Meter numbers are issued after meter installation.
                </div>
              )}
            </div>
          ) : (
            <div className="pt-5 border-t border-slate-800">
              <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 p-3.5 text-sm text-emerald-200 leading-relaxed">
                District staff will verify your existing water meter at your service address and issue your official Account Number and Meter Tag Number.
              </div>
            </div>
          )}

          {/* Compact Applicant Summary */}
          <div className="pt-4 border-t border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs text-slate-400">
            <span className="truncate">
              <strong className="text-slate-200 font-medium">{fullName}</strong> ·{' '}
              <span className="font-mono tabular-nums">{contactNumber}</span> · {computedPreviewAddress}
            </span>
            <span className="text-sky-400 font-medium shrink-0">{consumerType}</span>
          </div>

          {scheduleModalError && (
            <div className="bg-rose-500/10 border border-rose-500/40 text-rose-300 px-3.5 py-2.5 rounded-xl text-sm flex items-center gap-2">
              <AlertCircle className="h-4 w-4 text-rose-400 shrink-0" />
              <span>{scheduleModalError}</span>
            </div>
          )}
        </ModalBody>

        <ModalFooter align="between">
          <ModalButton variant="secondary" onClick={() => setIsScheduleModalOpen(false)}>
            Back
          </ModalButton>

          <ModalButton
            variant="primary"
            onClick={handleCompleteRegistrationFromModal}
            disabled={isValidating}
          >
            {isValidating
              ? 'Submitting...'
              : !hasExistingMeter && scheduleOption === 'now'
                ? 'Submit Registration & Schedule'
                : 'Complete Registration'}
          </ModalButton>
        </ModalFooter>
      </Modal>
    </div>
  );
}
