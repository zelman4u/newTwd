/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useId, useRef } from 'react';
import {
  TrendingUp,
  PhilippinePeso,
  RotateCcw,
  ShieldCheck,
  Sliders,
  Building2,
  Home,
  ArrowRight,
  Layers,
  Percent,
  Check,
  AlertTriangle,
  Calendar,
  FileText,
  Bell,
  Megaphone,
  Droplets,
  Info,
} from 'lucide-react';
import {
  WaterTariffConfig,
  DEFAULT_TARIFF_CONFIG,
  getActiveTariffConfig,
  sanitizeWaterTariffConfig,
  calculateWaterTariff,
  calculateFranchiseTax,
} from '../../utils/tariffCalculator';
import { mockDb } from '../../mockDb';
import { User, Consumer, MeterReading, Announcement } from '../../types';
import { sendRealtimeMessage } from '../../services/realtimeSocket';
import { apiClient } from '../../services/apiClient';
import { useToast } from '../../context/ToastContext';
import {
  Modal,
  ModalHeader,
  ModalBody,
  ModalFooter,
  ModalButton,
  NoticeDetailGrid,
  ActionGuidanceBox,
} from '../ui/Modal';

interface TariffRateManagerProps {
  currentUser: User;
  consumers: Consumer[];
  setConsumers?: React.Dispatch<React.SetStateAction<Consumer[]>>;
  readings: MeterReading[];
  setReadings: React.Dispatch<React.SetStateAction<MeterReading[]>>;
  setAnnouncements: React.Dispatch<React.SetStateAction<Announcement[]>>;
  onTariffApplied?: (config: WaterTariffConfig) => void;
}

type TargetScope = 'Residential' | 'Commercial' | 'both';
type InputMethod = 'flat_m3' | 'percentage' | 'manual';

export const TariffRateManager: React.FC<TariffRateManagerProps> = ({
  currentUser,
  consumers,
  readings,
  setAnnouncements,
  onTariffApplied,
}) => {
  const toast = useToast();

  // Active saved tariff
  const [activeTariff, setActiveTariff] = useState<WaterTariffConfig>(() => sanitizeWaterTariffConfig(getActiveTariffConfig()));

  // Target classification state: 'Residential' | 'Commercial' | 'both'
  const [targetScope, setTargetScope] = useState<TargetScope>('Residential');

  // Single unified input method: Flat +₱/m³, Percentage +%, or Manual Brackets
  const [inputMethod, setInputMethod] = useState<InputMethod>('flat_m3');
  const [quickFlatValue, setQuickFlatValue] = useState<number>(0);
  const [quickPercentValue, setQuickPercentValue] = useState<number>(10);

  // Proposed tariff config (starts matching activeTariff with zero surprise changes)
  const [formConfig, setFormConfig] = useState<WaterTariffConfig>(() => ({
    ...activeTariff,
    version: (activeTariff.version || 1) + 1,
    updatedAt: new Date().toISOString(),
    updatedBy: currentUser.name || 'Admin Operations Staff',
    effectiveDate: new Date().toLocaleDateString('en-US', {
      month: 'long',
      day: 'numeric',
      year: 'numeric',
    }),
    resolutionNumber: `TWD-BR-${new Date().getFullYear()}-${String(Math.floor(10 + Math.random() * 90))}`,
    memoNotes:
      'Official Tagoloan Water District rate adjustment for power, water treatment, and pipeline maintenance.',
  }));

  // Notification options
  const [notifyAllConsumers, setNotifyAllConsumers] = useState(true);
  const [postAnnouncement, setPostAnnouncement] = useState(true);

  // Live impact simulator state
  const [simUsage, setSimUsage] = useState<number>(18);
  const [previewClass, setPreviewClass] = useState<'Residential' | 'Commercial'>('Residential');

  // Confirmation modal state
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [isApplying, setIsApplying] = useState(false);

  // Section refs for smooth step navigation
  const step1Ref = useRef<HTMLDivElement | null>(null);
  const step2Ref = useRef<HTMLDivElement | null>(null);
  const step3Ref = useRef<HTMLDivElement | null>(null);

  const formEffectiveDateId = useId();
  const formResolutionNumberId = useId();

  // Active registered account counts
  const residentialConsumersCount = consumers.filter(
    (c) =>
      c.consumerType !== 'Commercial' &&
      c.accountNumber &&
      !c.accountNumber.toUpperCase().startsWith('PENDING')
  ).length;
  const commercialConsumersCount = consumers.filter(
    (c) =>
      c.consumerType === 'Commercial' &&
      c.accountNumber &&
      !c.accountNumber.toUpperCase().startsWith('PENDING')
  ).length;

  const activeResRate = activeTariff.residential.ratePerM3 ?? activeTariff.residential.baseMinCharge;
  const activeCommRate = activeTariff.commercial.ratePerM3 ?? activeTariff.commercial.baseMinCharge;
  const effectiveResRate = formConfig.residential.ratePerM3 ?? formConfig.residential.baseMinCharge;
  const effectiveCommRate = formConfig.commercial.ratePerM3 ?? formConfig.commercial.baseMinCharge;

  // Recomputes proposed residential/commercial tiers cleanly from activeTariff for the given scope
  const recomputeQuickFlat = (hikePerM3: number, scope: TargetScope) => {
    const safeHike = Number.isFinite(hikePerM3) ? Math.max(-50, Math.min(200, hikePerM3)) : 0;
    setQuickFlatValue(safeHike);
    setFormConfig((prev) => {
      const nextRes =
        scope === 'Residential' || scope === 'both'
          ? {
              ratePerM3: Math.max(0, Math.round((activeResRate + safeHike) * 100) / 100),
              baseMinCharge: Math.max(0, Math.round((activeResRate + safeHike) * 100) / 100),
              tier1_rate: Math.max(0, Math.round((activeTariff.residential.tier1_rate + safeHike) * 100) / 100),
              tier2_rate: Math.max(0, Math.round((activeTariff.residential.tier2_rate + safeHike) * 100) / 100),
              tier3_rate: Math.max(0, Math.round((activeTariff.residential.tier3_rate + safeHike) * 100) / 100),
              tier4_rate: Math.max(0, Math.round((activeTariff.residential.tier4_rate + safeHike) * 100) / 100),
            }
          : { ...activeTariff.residential };

      const commHike = scope === 'both' ? Math.round(safeHike * 1.5 * 100) / 100 : safeHike;
      const nextComm =
        scope === 'Commercial' || scope === 'both'
          ? {
              ratePerM3: Math.max(0, Math.round((activeCommRate + commHike) * 100) / 100),
              baseMinCharge: Math.max(0, Math.round((activeCommRate + commHike) * 100) / 100),
              tier1_rate: Math.max(0, Math.round((activeTariff.commercial.tier1_rate + commHike) * 100) / 100),
              tier2_rate: Math.max(0, Math.round((activeTariff.commercial.tier2_rate + commHike) * 100) / 100),
              tier3_rate: Math.max(0, Math.round((activeTariff.commercial.tier3_rate + commHike) * 100) / 100),
              tier4_rate: Math.max(0, Math.round((activeTariff.commercial.tier4_rate + commHike) * 100) / 100),
              tier5_rate: Math.max(0, Math.round((activeTariff.commercial.tier5_rate + commHike) * 100) / 100),
            }
          : { ...activeTariff.commercial };

      return { ...prev, residential: nextRes, commercial: nextComm };
    });
  };

  const recomputeQuickPercent = (pct: number, scope: TargetScope) => {
    const safePct = Number.isFinite(pct) ? Math.max(-50, Math.min(200, pct)) : 0;
    setQuickPercentValue(safePct);
    const multiplier = 1 + safePct / 100;
    setFormConfig((prev) => {
      const nextRes =
        scope === 'Residential' || scope === 'both'
          ? {
              ratePerM3: Math.max(0, Math.round(activeResRate * multiplier * 100) / 100),
              baseMinCharge: Math.max(0, Math.round(activeResRate * multiplier * 100) / 100),
              tier1_rate: Math.max(0, Math.round(activeTariff.residential.tier1_rate * multiplier * 100) / 100),
              tier2_rate: Math.max(0, Math.round(activeTariff.residential.tier2_rate * multiplier * 100) / 100),
              tier3_rate: Math.max(0, Math.round(activeTariff.residential.tier3_rate * multiplier * 100) / 100),
              tier4_rate: Math.max(0, Math.round(activeTariff.residential.tier4_rate * multiplier * 100) / 100),
            }
          : { ...activeTariff.residential };

      const nextComm =
        scope === 'Commercial' || scope === 'both'
          ? {
              ratePerM3: Math.max(0, Math.round(activeCommRate * multiplier * 100) / 100),
              baseMinCharge: Math.max(0, Math.round(activeCommRate * multiplier * 100) / 100),
              tier1_rate: Math.max(0, Math.round(activeTariff.commercial.tier1_rate * multiplier * 100) / 100),
              tier2_rate: Math.max(0, Math.round(activeTariff.commercial.tier2_rate * multiplier * 100) / 100),
              tier3_rate: Math.max(0, Math.round(activeTariff.commercial.tier3_rate * multiplier * 100) / 100),
              tier4_rate: Math.max(0, Math.round(activeTariff.commercial.tier4_rate * multiplier * 100) / 100),
              tier5_rate: Math.max(0, Math.round(activeTariff.commercial.tier5_rate * multiplier * 100) / 100),
            }
          : { ...activeTariff.commercial };

      return { ...prev, residential: nextRes, commercial: nextComm };
    });
  };

  const handleSelectScope = (nextScope: TargetScope) => {
    setTargetScope(nextScope);
    if (nextScope === 'Residential') setPreviewClass('Residential');
    if (nextScope === 'Commercial') setPreviewClass('Commercial');

    if (inputMethod === 'flat_m3') {
      recomputeQuickFlat(quickFlatValue, nextScope);
    } else if (inputMethod === 'percentage') {
      recomputeQuickPercent(quickPercentValue, nextScope);
    }
  };

  const handleSelectMethod = (method: InputMethod) => {
    setInputMethod(method);
    if (method === 'flat_m3') {
      recomputeQuickFlat(quickFlatValue, targetScope);
    } else if (method === 'percentage') {
      recomputeQuickPercent(quickPercentValue, targetScope);
    }
  };

  const handleResetToBaseline = () => {
    setQuickFlatValue(0);
    setQuickPercentValue(0);
    setFormConfig((prev) => ({
      ...prev,
      residential: { ...DEFAULT_TARIFF_CONFIG.residential },
      commercial: { ...DEFAULT_TARIFF_CONFIG.commercial },
      franchiseTaxRate: DEFAULT_TARIFF_CONFIG.franchiseTaxRate,
      latePaymentSurchargeRate: DEFAULT_TARIFF_CONFIG.latePaymentSurchargeRate,
    }));
    toast.info('Rates reset to standard baseline (₱10.00/m³ Residential, ₱25.00/m³ Commercial).');
  };

  const scrollToStep = (ref: React.RefObject<HTMLDivElement | null>) => {
    ref.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  // Detect whether any rate actually changed vs activeTariff
  const hasRateChanges =
    JSON.stringify(formConfig.residential) !== JSON.stringify(activeTariff.residential) ||
    JSON.stringify(formConfig.commercial) !== JSON.stringify(activeTariff.commercial);

  const handleApplyTariff = async () => {
    const resFields = [
      formConfig.residential.ratePerM3 ?? formConfig.residential.baseMinCharge ?? 0,
      formConfig.residential.tier1_rate,
      formConfig.residential.tier2_rate,
      formConfig.residential.tier3_rate,
      formConfig.residential.tier4_rate,
    ];
    const commFields = [
      formConfig.commercial.ratePerM3 ?? formConfig.commercial.baseMinCharge ?? 0,
      formConfig.commercial.tier1_rate,
      formConfig.commercial.tier2_rate,
      formConfig.commercial.tier3_rate,
      formConfig.commercial.tier4_rate,
      formConfig.commercial.tier5_rate,
    ];
    if (resFields.some((v) => !Number.isFinite(v) || v < 0 || v >= 100)) {
      toast.error(
        'Invalid Residential Rate',
        'Enter per-cubic-meter rates below ₱100.00/m³ (e.g. ₱10.00/m³), not legacy 10 m³ bulk minimum charges.'
      );
      return;
    }
    if (commFields.some((v) => !Number.isFinite(v) || v < 0 || v >= 200)) {
      toast.error(
        'Invalid Commercial Rate',
        'Enter per-cubic-meter rates below ₱200.00/m³ (e.g. ₱25.00/m³), not legacy 10 m³ bulk minimum charges.'
      );
      return;
    }

    setIsApplying(true);
    try {
      const finalConfig: WaterTariffConfig = sanitizeWaterTariffConfig({
        ...formConfig,
        version: (activeTariff.version || 1) + 1,
        updatedAt: new Date().toISOString(),
        updatedBy: currentUser.name || 'Admin Operations Staff',
      });

      mockDb.saveTariffConfig(finalConfig);
      setActiveTariff(finalConfig);
      apiClient.saveTariffConfig(finalConfig).catch(() => {});

      // Re-normalize readings against the newly saved tariff schedule so unpaid bills on/after effectiveDate update immediately
      const refreshedReadings = mockDb.getReadings();
      mockDb.saveReadings(refreshedReadings);

      if (notifyAllConsumers) {
        const scopeLabel =
          targetScope === 'Residential'
            ? 'Residential'
            : targetScope === 'Commercial'
              ? 'Commercial'
              : 'District-Wide';
        const resBase = finalConfig.residential.ratePerM3 ?? finalConfig.residential.baseMinCharge;
        const commBase = finalConfig.commercial.ratePerM3 ?? finalConfig.commercial.baseMinCharge;
        const summaryMsg = `Pursuant to Board Resolution ${finalConfig.resolutionNumber}, water rates effective ${finalConfig.effectiveDate} apply to meter readings and unpaid statements on or after ${finalConfig.effectiveDate} (${
          targetScope === 'Commercial'
            ? `Commercial: ₱${commBase.toFixed(2)}/m³`
            : targetScope === 'both'
              ? `Residential: ₱${resBase.toFixed(2)}/m³ · Commercial: ₱${commBase.toFixed(2)}/m³`
              : `Residential: ₱${resBase.toFixed(2)}/m³`
        }, 2% Franchise Tax, 10% Late Penalty). Previously settled/paid receipts remain permanently locked.`;

        const createdNotif = mockDb.addNotification({
          accountNumber: 'ALL',
          title: `Official Advisory: ${scopeLabel} Water Tariff Adjustment (${finalConfig.resolutionNumber})`,
          message: summaryMsg,
          type: 'announcement',
        });

        sendRealtimeMessage('CONSUMER_NOTIFICATION_CREATED', {
          notification: createdNotif,
          accountNumber: 'ALL',
        });
      }

      if (postAnnouncement) {
        const resBase = finalConfig.residential.ratePerM3 ?? finalConfig.residential.baseMinCharge;
        const commBase = finalConfig.commercial.ratePerM3 ?? finalConfig.commercial.baseMinCharge;
        const newAnn: Announcement = {
          id: `ann-tariff-${Date.now()}`,
          title: `District Advisory: Water Tariff Rate Adjustment (${finalConfig.resolutionNumber})`,
          content: `Notice to all Tagoloan Water District Consumers: Effective ${finalConfig.effectiveDate}, an official water tariff rate adjustment has been implemented under ${finalConfig.resolutionNumber}. New baseline rates: Residential ₱${resBase.toFixed(2)}/m³, Commercial ₱${commBase.toFixed(2)}/m³. Existing/prior billed statements remain unchanged.`,
          category: 'info',
          date: new Date().toLocaleDateString('en-US', {
            month: 'short',
            day: 'numeric',
            year: 'numeric',
          }),
          postedBy: currentUser.name || 'Board of Directors / General Manager',
        };
        const currentAnns = mockDb.getAnnouncements();
        mockDb.saveAnnouncements([newAnn, ...currentAnns]);
        setAnnouncements((prev) => [newAnn, ...prev.filter((a) => a.id !== newAnn.id)]);
        apiClient.createAnnouncement(newAnn).catch(() => {});
        sendRealtimeMessage('ANNOUNCEMENT_PUBLISHED', { announcement: newAnn });
      }

      sendRealtimeMessage('tariff:updated', {
        config: finalConfig,
        version: finalConfig.version,
        targetScope,
        resolutionNumber: finalConfig.resolutionNumber,
        effectiveDate: finalConfig.effectiveDate,
      });

      mockDb.addAuditLog(
        currentUser.id,
        currentUser.name,
        'admin',
        `Water Tariff Price Adjustment (${targetScope.toUpperCase()})`,
        `Adjusted ${targetScope} water tariff under ${finalConfig.resolutionNumber} (v${finalConfig.version}). Effective ${finalConfig.effectiveDate} for NEW readings only.`
      );

      window.dispatchEvent(new CustomEvent('twd_database_updated'));
      window.dispatchEvent(new CustomEvent('twd_tariff_updated', { detail: finalConfig }));

      if (onTariffApplied) {
        onTariffApplied(finalConfig);
      }

      setShowConfirmModal(false);
      toast.success(
        'Tariff Rates Updated',
        'New rates are active for upcoming readings. Existing bills remain locked.'
      );
    } catch (err: any) {
      toast.error(
        'Update Failed',
        err?.message || 'Unable to save water tariff configuration.'
      );
    } finally {
      setIsApplying(false);
    }
  };

  // Simulator calculations for active preview classification
  const simClass: 'Residential' | 'Commercial' =
    targetScope === 'both' ? previewClass : targetScope;

  const oldBase = calculateWaterTariff(simUsage, simClass, activeTariff);
  const oldTax = calculateFranchiseTax(oldBase, activeTariff);
  const oldTotal = Math.round((oldBase + oldTax) * 100) / 100;

  const newBase = calculateWaterTariff(simUsage, simClass, formConfig);
  const newTax = calculateFranchiseTax(newBase, formConfig);
  const newTotal = Math.round((newBase + newTax) * 100) / 100;

  const simDiff = Math.round((newTotal - oldTotal) * 100) / 100;

  return (
    <div className="space-y-5 animate-fade-in" id="tariff-rate-manager">
      {/* Compact Top Summary & Quick Step Jumper */}
      <div className="bg-[#131D2E] border border-[#223147] rounded-2xl p-5 shadow-lg space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2.5 py-1 bg-emerald-950/70 border border-emerald-500/30 text-emerald-300 font-bold text-[10px] uppercase tracking-wider rounded-lg flex items-center gap-1.5">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                <span>v{activeTariff.version || 1} Active</span>
              </span>
              <span className="px-2.5 py-1 bg-[#0E1626] text-slate-300 font-mono text-[10px] rounded-lg border border-[#223147]">
                {activeTariff.resolutionNumber}
              </span>
              <span className="inline-flex items-center gap-1 text-[11px] text-sky-300">
                <Info className="h-3.5 w-3.5 text-sky-400 shrink-0" />
                <span>Applies only to new readings; past bills stay protected.</span>
              </span>
            </div>
            <h2 className="text-lg sm:text-xl font-black text-slate-100 tracking-tight">
              Water Tariff &amp; Price Adjustment
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="bg-[#0E1626] border border-[#223147] rounded-xl px-3.5 py-2 flex items-center gap-2.5">
              <Home className="h-4 w-4 text-emerald-400 shrink-0" />
              <div>
                <span className="text-[10px] text-slate-400 uppercase font-bold block leading-none">
                  Residential Now
                </span>
                <span className="text-sm font-black text-emerald-400 font-mono">
                  ₱{activeResRate.toFixed(2)}/m³
                </span>
              </div>
            </div>

            <div className="bg-[#0E1626] border border-[#223147] rounded-xl px-3.5 py-2 flex items-center gap-2.5">
              <Building2 className="h-4 w-4 text-blue-400 shrink-0" />
              <div>
                <span className="text-[10px] text-slate-400 uppercase font-bold block leading-none">
                  Commercial Now
                </span>
                <span className="text-sm font-black text-blue-400 font-mono">
                  ₱{activeCommRate.toFixed(2)}/m³
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={handleResetToBaseline}
              className="px-3 py-2.5 bg-[#0E1626] hover:bg-[#152238] text-slate-300 hover:text-white font-bold text-xs rounded-xl transition flex items-center gap-1.5 cursor-pointer border border-[#223147]"
              title="Reset rates to ₱10.00/m³ Residential and ₱25.00/m³ Commercial"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset Default</span>
            </button>
          </div>
        </div>

        {/* Clickable 3-Step Navigation Strip */}
        <div className="grid grid-cols-3 gap-2 pt-3 border-t border-[#223147]">
          <button
            type="button"
            onClick={() => scrollToStep(step1Ref)}
            className="flex items-center gap-2.5 p-2.5 rounded-xl bg-[#0E1626] hover:bg-[#152238] border border-[#223147] text-left transition cursor-pointer"
          >
            <span className="h-6 w-6 rounded-full bg-blue-600 text-white font-black text-xs flex items-center justify-center shrink-0">
              1
            </span>
            <div className="min-w-0">
              <span className="text-[10px] text-slate-400 uppercase font-bold block">Who</span>
              <span className="text-xs font-bold text-slate-100 truncate block">
                {targetScope === 'both' ? 'Res & Comm' : targetScope}
              </span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => scrollToStep(step2Ref)}
            className="flex items-center gap-2.5 p-2.5 rounded-xl bg-[#0E1626] hover:bg-[#152238] border border-[#223147] text-left transition cursor-pointer"
          >
            <span className="h-6 w-6 rounded-full bg-blue-600 text-white font-black text-xs flex items-center justify-center shrink-0">
              2
            </span>
            <div className="min-w-0">
              <span className="text-[10px] text-slate-400 uppercase font-bold block">New Rate</span>
              <span className="text-xs font-bold text-emerald-400 font-mono truncate block">
                {targetScope === 'Commercial'
                  ? `₱${effectiveCommRate.toFixed(2)}/m³`
                  : targetScope === 'both'
                    ? `₱${effectiveResRate.toFixed(2)} / ₱${effectiveCommRate.toFixed(2)}`
                    : `₱${effectiveResRate.toFixed(2)}/m³`}
              </span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => scrollToStep(step3Ref)}
            className="flex items-center gap-2.5 p-2.5 rounded-xl bg-[#0E1626] hover:bg-[#152238] border border-[#223147] text-left transition cursor-pointer"
          >
            <span className="h-6 w-6 rounded-full bg-blue-600 text-white font-black text-xs flex items-center justify-center shrink-0">
              3
            </span>
            <div className="min-w-0">
              <span className="text-[10px] text-slate-400 uppercase font-bold block">Publish</span>
              <span className="text-xs font-bold text-slate-100 truncate block">
                {formConfig.effectiveDate || 'Set Date'}
              </span>
            </div>
          </button>
        </div>
      </div>

      {/* Main 2-Column Guided Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* LEFT COLUMN (7 Cols): Steps 1, 2, 3 */}
        <div className="lg:col-span-7 space-y-5">
          {/* STEP 1: Choose Consumer Group */}
          <div
            ref={step1Ref}
            className="bg-[#131D2E] border border-[#223147] rounded-2xl p-5 space-y-3.5"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="h-6 w-6 rounded-full bg-blue-600 text-white font-black text-xs flex items-center justify-center shrink-0">
                  1
                </span>
                <div>
                  <h3 className="text-sm font-black text-slate-100">
                    Choose Consumer Group
                  </h3>
                  <p className="text-xs text-slate-400">
                    Select which accounts will use the updated rate.
                  </p>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {/* Residential */}
              <button
                type="button"
                onClick={() => handleSelectScope('Residential')}
                className={`p-3.5 rounded-xl border text-left transition cursor-pointer flex flex-col justify-between ${
                  targetScope === 'Residential'
                    ? 'bg-emerald-950/60 border-emerald-500 ring-1 ring-emerald-500/40'
                    : 'bg-[#0E1626] border-[#223147] hover:bg-[#152238]'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <span className="inline-flex items-center gap-1.5 text-xs font-black text-emerald-300">
                      <Home className="h-3.5 w-3.5 text-emerald-400" />
                      <span>Residential</span>
                    </span>
                    {targetScope === 'Residential' && (
                      <Check className="h-4 w-4 text-emerald-400 shrink-0" />
                    )}
                  </div>
                  <p className="text-[11px] text-slate-400">
                    {residentialConsumersCount} accounts
                  </p>
                </div>
                <div className="mt-2.5 pt-2 border-t border-[#223147] flex items-center justify-between text-xs font-mono">
                  <span className="text-slate-400">₱{activeResRate.toFixed(2)}</span>
                  <ArrowRight className="h-3 w-3 text-slate-500" />
                  <span className="font-bold text-emerald-300">₱{effectiveResRate.toFixed(2)}</span>
                </div>
              </button>

              {/* Commercial */}
              <button
                type="button"
                onClick={() => handleSelectScope('Commercial')}
                className={`p-3.5 rounded-xl border text-left transition cursor-pointer flex flex-col justify-between ${
                  targetScope === 'Commercial'
                    ? 'bg-blue-950/60 border-blue-500 ring-1 ring-blue-500/40'
                    : 'bg-[#0E1626] border-[#223147] hover:bg-[#152238]'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <span className="inline-flex items-center gap-1.5 text-xs font-black text-blue-300">
                      <Building2 className="h-3.5 w-3.5 text-blue-400" />
                      <span>Commercial</span>
                    </span>
                    {targetScope === 'Commercial' && (
                      <Check className="h-4 w-4 text-blue-400 shrink-0" />
                    )}
                  </div>
                  <p className="text-[11px] text-slate-400">
                    {commercialConsumersCount} accounts
                  </p>
                </div>
                <div className="mt-2.5 pt-2 border-t border-[#223147] flex items-center justify-between text-xs font-mono">
                  <span className="text-slate-400">₱{activeCommRate.toFixed(2)}</span>
                  <ArrowRight className="h-3 w-3 text-slate-500" />
                  <span className="font-bold text-blue-300">₱{effectiveCommRate.toFixed(2)}</span>
                </div>
              </button>

              {/* Both */}
              <button
                type="button"
                onClick={() => handleSelectScope('both')}
                className={`p-3.5 rounded-xl border text-left transition cursor-pointer flex flex-col justify-between ${
                  targetScope === 'both'
                    ? 'bg-purple-950/60 border-purple-500 ring-1 ring-purple-500/40'
                    : 'bg-[#0E1626] border-[#223147] hover:bg-[#152238]'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <span className="inline-flex items-center gap-1.5 text-xs font-black text-purple-300">
                      <Layers className="h-3.5 w-3.5 text-purple-400" />
                      <span>Both Groups</span>
                    </span>
                    {targetScope === 'both' && (
                      <Check className="h-4 w-4 text-purple-400 shrink-0" />
                    )}
                  </div>
                  <p className="text-[11px] text-slate-400">
                    {residentialConsumersCount + commercialConsumersCount} total accounts
                  </p>
                </div>
                <div className="mt-2.5 pt-2 border-t border-[#223147] text-[11px] font-mono font-bold text-purple-300 truncate">
                  Res ₱{effectiveResRate.toFixed(2)} · Comm ₱{effectiveCommRate.toFixed(2)}
                </div>
              </button>
            </div>
          </div>

          {/* STEP 2: Set Rate Change */}
          <div
            ref={step2Ref}
            className="bg-[#131D2E] border border-[#223147] rounded-2xl p-5 space-y-4"
          >
            <div className="flex items-center gap-2.5">
              <span className="h-6 w-6 rounded-full bg-blue-600 text-white font-black text-xs flex items-center justify-center shrink-0">
                2
              </span>
              <div>
                <h3 className="text-sm font-black text-slate-100">
                  Set Rate Adjustment
                </h3>
                <p className="text-xs text-slate-400">
                  Pick a quick preset or edit each consumption bracket directly.
                </p>
              </div>
            </div>

            {/* Single Clean 3-Way Method Selector */}
            <div className="grid grid-cols-3 gap-1.5 p-1 bg-[#0E1626] rounded-xl border border-[#223147]">
              <button
                type="button"
                onClick={() => handleSelectMethod('flat_m3')}
                className={`py-2 px-2.5 rounded-lg text-xs font-bold transition cursor-pointer flex items-center justify-center gap-1.5 ${
                  inputMethod === 'flat_m3'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <PhilippinePeso className="h-3.5 w-3.5 shrink-0" />
                <span>Add +₱/m³</span>
              </button>
              <button
                type="button"
                onClick={() => handleSelectMethod('percentage')}
                className={`py-2 px-2.5 rounded-lg text-xs font-bold transition cursor-pointer flex items-center justify-center gap-1.5 ${
                  inputMethod === 'percentage'
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Percent className="h-3.5 w-3.5 shrink-0" />
                <span>Add +%</span>
              </button>
              <button
                type="button"
                onClick={() => handleSelectMethod('manual')}
                className={`py-2 px-2.5 rounded-lg text-xs font-bold transition cursor-pointer flex items-center justify-center gap-1.5 ${
                  inputMethod === 'manual'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Sliders className="h-3.5 w-3.5 shrink-0" />
                <span>Custom Tiers</span>
              </button>
            </div>

            {/* Method A: Flat Increase */}
            {inputMethod === 'flat_m3' && (
              <div className="bg-[#0E1626] border border-[#223147] rounded-xl p-4 space-y-3.5">
                <div>
                  <span className="text-[11px] font-bold text-slate-400 uppercase block mb-2">
                    Quick Increase Presets
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {[0, 0.5, 1.0, 1.5, 2.0, 3.0, 5.0].map((amt) => (
                      <button
                        key={`preset-${amt}`}
                        type="button"
                        onClick={() => recomputeQuickFlat(amt, targetScope)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-mono font-bold transition cursor-pointer border ${
                          quickFlatValue === amt
                            ? 'bg-emerald-600 text-white border-emerald-500'
                            : 'bg-[#131D2E] text-slate-300 hover:bg-[#152238] border-[#223147]'
                        }`}
                      >
                        {amt === 0 ? 'No Change (₱0)' : `+₱${amt.toFixed(2)}/m³`}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-[#223147]">
                  <label className="text-xs font-bold text-slate-300">
                    Or enter custom ₱ per m³ increase:
                  </label>
                  <div className="flex items-center bg-[#131D2E] border border-[#273852] rounded-xl px-3 py-2 w-full sm:w-44">
                    <span className="text-xs font-bold text-slate-400 mr-1.5">₱</span>
                    <input
                      type="number"
                      step="0.25"
                      min="-50"
                      max="200"
                      value={quickFlatValue}
                      onChange={(e) => recomputeQuickFlat(Number(e.target.value) || 0, targetScope)}
                      className="w-full text-sm font-mono font-bold text-slate-100 bg-transparent focus:outline-hidden"
                    />
                    <span className="text-xs text-slate-400 font-mono ml-1">/m³</span>
                  </div>
                </div>
              </div>
            )}

            {/* Method B: Percentage Increase */}
            {inputMethod === 'percentage' && (
              <div className="bg-[#0E1626] border border-[#223147] rounded-xl p-4 space-y-3.5">
                <div>
                  <span className="text-[11px] font-bold text-slate-400 uppercase block mb-2">
                    Quick Percentage Presets
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {[5, 10, 15, 20, 25].map((pct) => (
                      <button
                        key={`preset-pct-${pct}`}
                        type="button"
                        onClick={() => recomputeQuickPercent(pct, targetScope)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-mono font-bold transition cursor-pointer border ${
                          quickPercentValue === pct
                            ? 'bg-blue-600 text-white border-blue-500'
                            : 'bg-[#131D2E] text-slate-300 hover:bg-[#152238] border-[#223147]'
                        }`}
                      >
                        +{pct}%
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-[#223147]">
                  <label className="text-xs font-bold text-slate-300">
                    Or enter custom % increase:
                  </label>
                  <div className="flex items-center bg-[#131D2E] border border-[#273852] rounded-xl px-3 py-2 w-full sm:w-44">
                    <span className="text-xs font-bold text-slate-400 mr-1.5">+</span>
                    <input
                      type="number"
                      step="1"
                      min="-50"
                      max="200"
                      value={quickPercentValue}
                      onChange={(e) => recomputeQuickPercent(Number(e.target.value) || 0, targetScope)}
                      className="w-full text-sm font-mono font-bold text-slate-100 bg-transparent focus:outline-hidden"
                    />
                    <span className="text-xs text-slate-400 font-mono ml-1">%</span>
                  </div>
                </div>
              </div>
            )}

            {/* Method C: Direct Tier Bracket Editing */}
            {inputMethod === 'manual' && (
              <div className="bg-[#0E1626] border border-[#223147] rounded-xl p-4 space-y-4">
                {(targetScope === 'both' || targetScope === 'Residential') && (
                  <div className="space-y-2">
                    <span className="text-xs font-black text-emerald-400 flex items-center gap-1.5">
                      <Home className="h-3.5 w-3.5" />
                      <span>Residential Brackets (₱/m³ per cubic meter)</span>
                    </span>
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs font-mono">
                      {[
                        { label: '0–10 m³ (₱/m³)', key: 'base' as const, cur: activeResRate, val: effectiveResRate },
                        { label: '11–20 m³ (₱/m³)', key: 'tier1_rate' as const, cur: activeTariff.residential.tier1_rate, val: formConfig.residential.tier1_rate },
                        { label: '21–30 m³ (₱/m³)', key: 'tier2_rate' as const, cur: activeTariff.residential.tier2_rate, val: formConfig.residential.tier2_rate },
                        { label: '31–40 m³ (₱/m³)', key: 'tier3_rate' as const, cur: activeTariff.residential.tier3_rate, val: formConfig.residential.tier3_rate },
                        { label: '41+ m³ (₱/m³)', key: 'tier4_rate' as const, cur: activeTariff.residential.tier4_rate, val: formConfig.residential.tier4_rate },
                      ].map((tier) => (
                        <div key={tier.label} className="p-2.5 bg-[#131D2E] rounded-xl border border-[#223147]">
                          <span className="text-[10px] text-slate-400 block font-sans">{tier.label}</span>
                          <span className="text-[10px] text-slate-500 block">Now: ₱{tier.cur.toFixed(2)}/m³</span>
                          <input
                            type="number"
                            step="0.25"
                            min="0"
                            value={tier.val}
                            onChange={(e) => {
                              const num = Math.max(0, Number(e.target.value) || 0);
                              setFormConfig((prev) => ({
                                ...prev,
                                residential:
                                  tier.key === 'base'
                                    ? { ...prev.residential, ratePerM3: num, baseMinCharge: num }
                                    : { ...prev.residential, [tier.key]: num },
                              }));
                            }}
                            className="w-full font-bold text-emerald-300 bg-[#0B0F19] border border-[#273852] rounded-lg px-2 py-1 mt-1 focus:outline-hidden focus:border-emerald-500"
                          />
                        </div>
                      ))}
                    </div>
                    {effectiveResRate >= 100 && (
                      <div className="p-2.5 bg-amber-950/60 border border-amber-500/40 rounded-xl text-[11px] text-amber-200 flex items-start gap-2">
                        <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
                        <span>
                          Notice: <strong>0–10 m³</strong> is a <strong>per-cubic-meter rate (₱/m³)</strong>, not a 10 m³ flat minimum. Entering ₱{effectiveResRate.toFixed(2)}/m³ charges ₱{(effectiveResRate * 10).toFixed(2)} for 10 m³. Standard baseline is ₱10.00/m³.
                        </span>
                      </div>
                    )}
                  </div>
                )}

                {(targetScope === 'both' || targetScope === 'Commercial') && (
                  <div className="space-y-2 pt-2 border-t border-[#223147]">
                    <span className="text-xs font-black text-blue-400 flex items-center gap-1.5">
                      <Building2 className="h-3.5 w-3.5" />
                      <span>Commercial Brackets (₱/m³ per cubic meter)</span>
                    </span>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs font-mono">
                      {[
                        { label: '0–10 m³ (₱/m³)', key: 'base' as const, cur: activeCommRate, val: effectiveCommRate },
                        { label: '11–20 m³ (₱/m³)', key: 'tier1_rate' as const, cur: activeTariff.commercial.tier1_rate, val: formConfig.commercial.tier1_rate },
                        { label: '21–30 m³ (₱/m³)', key: 'tier2_rate' as const, cur: activeTariff.commercial.tier2_rate, val: formConfig.commercial.tier2_rate },
                        { label: '31–40 m³ (₱/m³)', key: 'tier3_rate' as const, cur: activeTariff.commercial.tier3_rate, val: formConfig.commercial.tier3_rate },
                        { label: '41–50 m³ (₱/m³)', key: 'tier4_rate' as const, cur: activeTariff.commercial.tier4_rate, val: formConfig.commercial.tier4_rate },
                        { label: '51+ m³ (₱/m³)', key: 'tier5_rate' as const, cur: activeTariff.commercial.tier5_rate, val: formConfig.commercial.tier5_rate },
                      ].map((tier) => (
                        <div key={tier.label} className="p-2.5 bg-[#131D2E] rounded-xl border border-[#223147]">
                          <span className="text-[10px] text-slate-400 block font-sans">{tier.label}</span>
                          <span className="text-[10px] text-slate-500 block">Now: ₱{tier.cur.toFixed(2)}/m³</span>
                          <input
                            type="number"
                            step="0.50"
                            min="0"
                            value={tier.val}
                            onChange={(e) => {
                              const num = Math.max(0, Number(e.target.value) || 0);
                              setFormConfig((prev) => ({
                                ...prev,
                                commercial:
                                  tier.key === 'base'
                                    ? { ...prev.commercial, ratePerM3: num, baseMinCharge: num }
                                    : { ...prev.commercial, [tier.key]: num },
                              }));
                            }}
                            className="w-full font-bold text-blue-300 bg-[#0B0F19] border border-[#273852] rounded-lg px-2 py-1 mt-1 focus:outline-hidden focus:border-blue-500"
                          />
                        </div>
                      ))}
                    </div>
                    {effectiveCommRate >= 200 && (
                      <div className="p-2.5 bg-amber-950/60 border border-amber-500/40 rounded-xl text-[11px] text-amber-200 flex items-start gap-2">
                        <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
                        <span>
                          Notice: <strong>0–10 m³</strong> is a <strong>per-cubic-meter rate (₱/m³)</strong>, not a 10 m³ flat minimum. Standard baseline is ₱25.00/m³.
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* STEP 3: Effective Date, Resolution & Notifications */}
          <div
            ref={step3Ref}
            className="bg-[#131D2E] border border-[#223147] rounded-2xl p-5 space-y-4"
          >
            <div className="flex items-center gap-2.5">
              <span className="h-6 w-6 rounded-full bg-blue-600 text-white font-black text-xs flex items-center justify-center shrink-0">
                3
              </span>
              <div>
                <h3 className="text-sm font-black text-slate-100">
                  Schedule &amp; Consumer Notices
                </h3>
                <p className="text-xs text-slate-400">
                  Confirm effective date, resolution number, and automatic consumer advisories.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor={formEffectiveDateId}
                  className="flex items-center gap-1.5 text-[11px] font-bold text-slate-300 uppercase mb-1.5"
                >
                  <Calendar className="h-3.5 w-3.5 text-sky-400" />
                  <span>Effective Date</span>
                </label>
                <input
                  id={formEffectiveDateId}
                  type="text"
                  value={formConfig.effectiveDate}
                  onChange={(e) => setFormConfig({ ...formConfig, effectiveDate: e.target.value })}
                  className="w-full px-3 py-2.5 bg-[#0E1626] border border-[#273852] rounded-xl text-xs font-bold text-slate-100 focus:outline-hidden focus:border-blue-500"
                />
              </div>

              <div>
                <label
                  htmlFor={formResolutionNumberId}
                  className="flex items-center gap-1.5 text-[11px] font-bold text-slate-300 uppercase mb-1.5"
                >
                  <FileText className="h-3.5 w-3.5 text-sky-400" />
                  <span>Board Resolution #</span>
                </label>
                <input
                  id={formResolutionNumberId}
                  type="text"
                  value={formConfig.resolutionNumber}
                  onChange={(e) => setFormConfig({ ...formConfig, resolutionNumber: e.target.value })}
                  className="w-full px-3 py-2.5 bg-[#0E1626] border border-[#273852] rounded-xl text-xs font-mono font-bold text-slate-100 focus:outline-hidden focus:border-blue-500"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <label className="p-3 bg-[#0E1626] border border-[#223147] rounded-xl flex items-start gap-2.5 cursor-pointer hover:bg-[#152238] transition">
                <input
                  type="checkbox"
                  checked={notifyAllConsumers}
                  onChange={(e) => setNotifyAllConsumers(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded-sm accent-emerald-500"
                />
                <span className="text-xs text-slate-300 leading-snug flex items-start gap-1.5">
                  <Bell className="h-3.5 w-3.5 text-emerald-400 shrink-0 mt-0.5" />
                  <span>Notify affected consumers in-app</span>
                </span>
              </label>

              <label className="p-3 bg-[#0E1626] border border-[#223147] rounded-xl flex items-start gap-2.5 cursor-pointer hover:bg-[#152238] transition">
                <input
                  type="checkbox"
                  checked={postAnnouncement}
                  onChange={(e) => setPostAnnouncement(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded-sm accent-blue-500"
                />
                <span className="text-xs text-slate-300 leading-snug flex items-start gap-1.5">
                  <Megaphone className="h-3.5 w-3.5 text-blue-400 shrink-0 mt-0.5" />
                  <span>Post public announcement bulletin</span>
                </span>
              </label>
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN (5 Cols): Sticky Live Bill Impact Calculator & Apply Button */}
        <div className="lg:col-span-5 lg:sticky lg:top-24 space-y-4">
          <div className="bg-[#131D2E] border border-[#223147] rounded-2xl p-5 shadow-xl space-y-4">
            <div className="flex items-center justify-between gap-2 border-b border-[#223147] pb-3">
              <div className="flex items-center gap-2">
                <div className="p-2 bg-blue-950/70 border border-blue-500/30 rounded-xl text-blue-400">
                  <TrendingUp className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-sm font-black text-slate-100">Live Bill Impact Preview</h3>
                  <p className="text-[11px] text-slate-400">Test any cubic meter usage before applying</p>
                </div>
              </div>

              {targetScope === 'both' && (
                <div className="inline-flex p-0.5 bg-[#0E1626] border border-[#223147] rounded-lg text-[10px] font-bold">
                  <button
                    type="button"
                    onClick={() => setPreviewClass('Residential')}
                    className={`px-2 py-1 rounded-md cursor-pointer transition ${
                      previewClass === 'Residential'
                        ? 'bg-emerald-600 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Res
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewClass('Commercial')}
                    className={`px-2 py-1 rounded-md cursor-pointer transition ${
                      previewClass === 'Commercial'
                        ? 'bg-blue-600 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Comm
                  </button>
                </div>
              )}
            </div>

            {/* Interactive Usage Quick Chips + Slider */}
            <div className="bg-[#0E1626] border border-[#223147] rounded-xl p-3.5 space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-300 font-bold flex items-center gap-1.5">
                  <Droplets className="h-3.5 w-3.5 text-sky-400" />
                  <span>Sample Consumption</span>
                </span>
                <span className="font-mono font-black text-sky-300 text-sm">{simUsage} m³</span>
              </div>

              <input
                type="range"
                min={1}
                max={80}
                value={simUsage}
                onChange={(e) => setSimUsage(Number(e.target.value) || 10)}
                className="w-full accent-blue-500 cursor-pointer"
              />

              <div className="grid grid-cols-3 gap-1.5">
                {[
                  { vol: 10, label: '10 m³ Base' },
                  { vol: 18, label: '18 m³ Avg' },
                  { vol: 30, label: '30 m³ Heavy' },
                ].map((sample) => (
                  <button
                    key={sample.vol}
                    type="button"
                    onClick={() => setSimUsage(sample.vol)}
                    className={`py-1.5 px-2 rounded-lg text-[11px] font-bold border transition cursor-pointer ${
                      simUsage === sample.vol
                        ? 'bg-blue-600 text-white border-blue-500'
                        : 'bg-[#131D2E] text-slate-300 border-[#223147] hover:bg-[#152238]'
                    }`}
                  >
                    {sample.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Side-by-Side Current vs Proposed Bill */}
            <div className="bg-[#0E1626] border border-[#223147] rounded-xl p-4 space-y-2.5 text-xs">
              <div className="flex justify-between text-slate-400">
                <span>Water Charge ({simClass})</span>
                <span className="font-mono">
                  ₱{oldBase.toFixed(2)} → <strong className="text-slate-100">₱{newBase.toFixed(2)}</strong>
                </span>
              </div>
              <div className="flex justify-between text-slate-400">
                <span>2% Franchise Tax</span>
                <span className="font-mono">
                  ₱{oldTax.toFixed(2)} → <strong className="text-slate-100">₱{newTax.toFixed(2)}</strong>
                </span>
              </div>
              <div className="pt-2.5 border-t border-[#223147] flex items-center justify-between">
                <div>
                  <span className="text-[10px] uppercase font-bold text-slate-400 block">
                    Total Bill Impact
                  </span>
                  <span className="text-xs text-slate-400 font-mono">
                    Current ₱{oldTotal.toFixed(2)}
                  </span>
                </div>
                <div className="text-right">
                  <span className="text-lg font-black text-slate-100 font-mono block">
                    ₱{newTotal.toFixed(2)}
                  </span>
                  <span
                    className={`text-[11px] font-mono font-bold ${
                      simDiff > 0
                        ? 'text-amber-400'
                        : simDiff < 0
                          ? 'text-emerald-400'
                          : 'text-slate-400'
                    }`}
                  >
                    {simDiff > 0
                      ? `+₱${simDiff.toFixed(2)} increase`
                      : simDiff < 0
                        ? `-₱${Math.abs(simDiff).toFixed(2)} decrease`
                        : 'No bill change'}
                  </span>
                </div>
              </div>
            </div>

            {/* Quick 3-Scenario Table */}
            <div className="grid grid-cols-3 gap-2 text-center">
              {[10, 18, 30].map((vol) => {
                const oB = calculateWaterTariff(vol, simClass, activeTariff);
                const oT = oB + calculateFranchiseTax(oB, activeTariff);
                const nB = calculateWaterTariff(vol, simClass, formConfig);
                const nT = nB + calculateFranchiseTax(nB, formConfig);
                const d = Math.round((nT - oT) * 100) / 100;
                return (
                  <div
                    key={`quick-row-${vol}`}
                    className="p-2.5 bg-[#0E1626] border border-[#223147] rounded-xl"
                  >
                    <span className="text-[10px] text-slate-400 font-bold block">{vol} m³</span>
                    <span className="text-xs font-mono font-black text-slate-100 block mt-0.5">
                      ₱{nT.toFixed(2)}
                    </span>
                    <span
                      className={`text-[10px] font-mono font-bold ${
                        d > 0 ? 'text-amber-400' : d < 0 ? 'text-emerald-400' : 'text-slate-500'
                      }`}
                    >
                      {d >= 0 ? `+₱${d.toFixed(2)}` : `-₱${Math.abs(d).toFixed(2)}`}
                    </span>
                  </div>
                );
              })}
            </div>

            {/* Primary CTA */}
            <div className="pt-2 border-t border-[#223147] space-y-2.5">
              {!hasRateChanges && (
                <p className="text-[11px] text-amber-300 bg-amber-950/40 border border-amber-500/30 rounded-xl px-3 py-2 text-center">
                  Select a preset or adjust a rate in Step 2 to enable saving.
                </p>
              )}

              <button
                type="button"
                disabled={!hasRateChanges}
                onClick={() => setShowConfirmModal(true)}
                className="w-full py-3.5 px-6 bg-blue-600 hover:bg-blue-500 disabled:bg-slate-800 disabled:text-slate-500 disabled:cursor-not-allowed active:scale-[0.99] text-white font-black text-xs uppercase tracking-wider rounded-xl shadow-lg shadow-blue-600/20 transition flex items-center justify-center gap-2 cursor-pointer"
                id="apply-tariff-adjustment-btn"
              >
                <ShieldCheck className="h-4 w-4" />
                <span>Review &amp; Apply Tariff Adjustment</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Confirmation Modal */}
      <Modal
        isOpen={showConfirmModal}
        onClose={() => setShowConfirmModal(false)}
        size="sm"
        zIndexClass="z-[120]"
        ariaLabel="Confirm Water Tariff Adjustment"
      >
        <ModalHeader
          eyebrow="Tariff Rate Adjustment"
          title="Confirm New Water Rates"
          subtitle={`Resolution ${formConfig.resolutionNumber}`}
          icon={<AlertTriangle className="h-4 w-4" />}
          tone="warning"
          onClose={() => setShowConfirmModal(false)}
        />
        <ModalBody>
          <p className="text-[13.5px] text-slate-200 leading-[1.6]">
            New tariff rates will apply automatically to all upcoming water meter readings while keeping historical bills locked at their original rates.
          </p>

          <NoticeDetailGrid
            columns={2}
            items={[
              {
                label: 'Target Classification',
                value: <span className="uppercase">{targetScope}</span>,
              },
              {
                label: 'Effective Date',
                value: formConfig.effectiveDate,
                mono: true,
              },
              ...(targetScope === 'both' || targetScope === 'Residential'
                ? [
                    {
                      label: 'Residential (0–10 m³)',
                      value: `₱${activeResRate.toFixed(2)} → ₱${effectiveResRate.toFixed(2)}/m³`,
                      tone: 'success' as const,
                      mono: true,
                    },
                  ]
                : []),
              ...(targetScope === 'both' || targetScope === 'Commercial'
                ? [
                    {
                      label: 'Commercial (0–10 m³)',
                      value: `₱${activeCommRate.toFixed(2)} → ₱${effectiveCommRate.toFixed(2)}/m³`,
                      tone: 'info' as const,
                      mono: true,
                    },
                  ]
                : []),
              {
                label: 'Historical Bills',
                value: `Locked & preserved (${readings.length})`,
                tone: 'success',
              },
            ]}
          />

          <ActionGuidanceBox
            tone="warning"
            title="Required Confirmation"
            description="Confirming will publish this tariff update across Admin Billing and Consumer portals."
          />
        </ModalBody>
        <ModalFooter>
          <ModalButton variant="secondary" onClick={() => setShowConfirmModal(false)}>
            Cancel
          </ModalButton>
          <ModalButton variant="primary" onClick={handleApplyTariff} disabled={isApplying}>
            {isApplying ? 'Applying...' : 'Confirm & Implement'}
          </ModalButton>
        </ModalFooter>
      </Modal>
    </div>
  );
};

export default TariffRateManager;
