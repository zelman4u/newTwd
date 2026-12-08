/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useId, useEffect } from 'react';
import {
  RotateCcw,
  ShieldCheck,
  Building2,
  Home,
  ArrowRight,
  Layers,
  Check,
  AlertTriangle,
  Calendar,
  FileText,
  Bell,
  Megaphone,
  Droplets,
} from 'lucide-react';
import {
  WaterTariffConfig,
  DEFAULT_TARIFF_CONFIG,
  getActiveTariffConfig,
  sanitizeWaterTariffConfig,
  calculateWaterTariff,
  calculateFranchiseTax,
  calculateLatePenalty,
  getTariffBreakdown,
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
import { ActiveNavIndicator, SubViewStage } from '../ui/PortalMotion';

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
type InputMethod = 'manual' | 'direct_min' | 'flat_m3' | 'percentage';

export const TariffRateManager: React.FC<TariffRateManagerProps> = ({
  currentUser,
  consumers,
  readings,
  setReadings,
  setAnnouncements,
  onTariffApplied,
}) => {
  const toast = useToast();

  // Active saved tariff
  const [activeTariff, setActiveTariff] = useState<WaterTariffConfig>(() =>
    sanitizeWaterTariffConfig(getActiveTariffConfig())
  );

  // Target classification: Residential | Commercial | both
  const [targetScope, setTargetScope] = useState<TargetScope>('Residential');

  // Adjustment mode: Tier Table (default — full LWUA 6-tier visibility), Minimum Charge, +₱/m³, or +%
  const [inputMethod, setInputMethod] = useState<InputMethod>('manual');
  const [quickFlatValue, setQuickFlatValue] = useState<number>(0);
  const [quickPercentValue, setQuickPercentValue] = useState<number>(10);

  // Proposed tariff config (starts equal to activeTariff)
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
      'Official Tagoloan Water District LWUA progressive rate adjustment for power, water treatment, and pipeline maintenance.',
  }));

  // Keep synced if another tab or live sync updates the active tariff
  useEffect(() => {
    const syncActive = () => {
      const latest = sanitizeWaterTariffConfig(getActiveTariffConfig());
      setActiveTariff(latest);
    };
    window.addEventListener('twd_tariff_updated', syncActive);
    return () => window.removeEventListener('twd_tariff_updated', syncActive);
  }, []);

  // Notification & publication options
  const [notifyAllConsumers, setNotifyAllConsumers] = useState(true);
  const [postAnnouncement, setPostAnnouncement] = useState(true);

  // Live impact simulator state (supports 0 m³ minimum check through 60+ m³)
  const [simUsage, setSimUsage] = useState<number>(15);
  const [previewClass, setPreviewClass] = useState<'Residential' | 'Commercial'>('Residential');

  // Confirmation modal state
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [isApplying, setIsApplying] = useState(false);

  const formEffectiveDateId = useId();
  const formResolutionNumberId = useId();

  // Registered account counts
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

  const activeResMin = activeTariff.residential.baseMinCharge;
  const activeCommMin = activeTariff.commercial.baseMinCharge;
  const proposedResMin = formConfig.residential.baseMinCharge;
  const proposedCommMin = formConfig.commercial.baseMinCharge;

  // Directly update 1–10 m³ Minimum Charge (flat ₱; 0 m³ = ₱0.00)
  const applyMinimumChargeForClass = (cls: 'Residential' | 'Commercial', newMin: number) => {
    const clean = Math.max(0, Math.round((Number.isFinite(newMin) ? newMin : 0) * 100) / 100);
    setFormConfig((prev) =>
      cls === 'Residential'
        ? { ...prev, residential: { ...prev.residential, baseMinCharge: clean } }
        : { ...prev, commercial: { ...prev.commercial, baseMinCharge: clean } }
    );
  };

  // Uniform +₱/m³ adjustment: adds +10×hike to the 1–10 m³ flat minimum and +hike to every excess m³ tier
  const recomputeQuickFlat = (hikePerM3: number, scope: TargetScope) => {
    const safeHike = Number.isFinite(hikePerM3) ? Math.max(-50, Math.min(500, hikePerM3)) : 0;
    setQuickFlatValue(safeHike);
    setFormConfig((prev) => {
      const nextRes =
        scope === 'Residential' || scope === 'both'
          ? {
              baseMinCharge: Math.max(0, Math.round((activeTariff.residential.baseMinCharge + safeHike * 10) * 100) / 100),
              ratePerM3: Math.max(0, Math.round((activeTariff.residential.tier1_rate + safeHike) * 100) / 100),
              tier1_rate: Math.max(0, Math.round((activeTariff.residential.tier1_rate + safeHike) * 100) / 100),
              tier2_rate: Math.max(0, Math.round((activeTariff.residential.tier2_rate + safeHike) * 100) / 100),
              tier3_rate: Math.max(0, Math.round((activeTariff.residential.tier3_rate + safeHike) * 100) / 100),
              tier4_rate: Math.max(0, Math.round((activeTariff.residential.tier4_rate + safeHike) * 100) / 100),
              tier5_rate: Math.max(0, Math.round((activeTariff.residential.tier5_rate + safeHike) * 100) / 100),
            }
          : { ...activeTariff.residential };

      const commHike = scope === 'both' ? Math.round(safeHike * 2 * 100) / 100 : safeHike;
      const nextComm =
        scope === 'Commercial' || scope === 'both'
          ? {
              baseMinCharge: Math.max(0, Math.round((activeTariff.commercial.baseMinCharge + commHike * 10) * 100) / 100),
              ratePerM3: Math.max(0, Math.round((activeTariff.commercial.tier1_rate + commHike) * 100) / 100),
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

  // Uniform +% adjustment across Minimum Charge + all excess tiers
  const recomputeQuickPercent = (pct: number, scope: TargetScope) => {
    const safePct = Number.isFinite(pct) ? Math.max(-50, Math.min(200, pct)) : 0;
    setQuickPercentValue(safePct);
    const multiplier = 1 + safePct / 100;
    setFormConfig((prev) => {
      const nextRes =
        scope === 'Residential' || scope === 'both'
          ? {
              baseMinCharge: Math.max(0, Math.round(activeTariff.residential.baseMinCharge * multiplier * 100) / 100),
              ratePerM3: Math.max(0, Math.round(activeTariff.residential.tier1_rate * multiplier * 100) / 100),
              tier1_rate: Math.max(0, Math.round(activeTariff.residential.tier1_rate * multiplier * 100) / 100),
              tier2_rate: Math.max(0, Math.round(activeTariff.residential.tier2_rate * multiplier * 100) / 100),
              tier3_rate: Math.max(0, Math.round(activeTariff.residential.tier3_rate * multiplier * 100) / 100),
              tier4_rate: Math.max(0, Math.round(activeTariff.residential.tier4_rate * multiplier * 100) / 100),
              tier5_rate: Math.max(0, Math.round(activeTariff.residential.tier5_rate * multiplier * 100) / 100),
            }
          : { ...activeTariff.residential };

      const nextComm =
        scope === 'Commercial' || scope === 'both'
          ? {
              baseMinCharge: Math.max(0, Math.round(activeTariff.commercial.baseMinCharge * multiplier * 100) / 100),
              ratePerM3: Math.max(0, Math.round(activeTariff.commercial.tier1_rate * multiplier * 100) / 100),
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
    toast.info(
      `Loaded official LWUA baseline: 0 m³ = ₱0.00; Residential ₱${DEFAULT_TARIFF_CONFIG.residential.baseMinCharge.toFixed(2)} min (1–10 m³) and Commercial ₱${DEFAULT_TARIFF_CONFIG.commercial.baseMinCharge.toFixed(2)} min (1–10 m³).`
    );
  };

  // Detect whether any rate or tariff metadata changed vs activeTariff
  const hasRateChanges =
    JSON.stringify(formConfig.residential) !== JSON.stringify(activeTariff.residential) ||
    JSON.stringify(formConfig.commercial) !== JSON.stringify(activeTariff.commercial) ||
    (formConfig.resolutionNumber || '').trim() !== (activeTariff.resolutionNumber || '').trim() ||
    (formConfig.effectiveDate || '').trim() !== (activeTariff.effectiveDate || '').trim();

  const handleApplyTariff = async () => {
    const resMin = formConfig.residential.baseMinCharge;
    const resTiers = [
      formConfig.residential.tier1_rate,
      formConfig.residential.tier2_rate,
      formConfig.residential.tier3_rate,
      formConfig.residential.tier4_rate,
      formConfig.residential.tier5_rate,
    ];
    const commMin = formConfig.commercial.baseMinCharge;
    const commTiers = [
      formConfig.commercial.tier1_rate,
      formConfig.commercial.tier2_rate,
      formConfig.commercial.tier3_rate,
      formConfig.commercial.tier4_rate,
      formConfig.commercial.tier5_rate,
    ];

    if (!Number.isFinite(resMin) || resMin < 0 || resMin > 50000 || resTiers.some((v) => !Number.isFinite(v) || v < 0 || v > 5000)) {
      toast.error('Invalid Residential Rates', 'Please enter valid non-negative amounts for Residential minimum charge and excess tiers.');
      return;
    }
    if (!Number.isFinite(commMin) || commMin < 0 || commMin > 100000 || commTiers.some((v) => !Number.isFinite(v) || v < 0 || v > 10000)) {
      toast.error('Invalid Commercial Rates', 'Please enter valid non-negative amounts for Commercial minimum charge and excess tiers.');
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
      setReadings(mockDb.getReadings());

      const rCfg = finalConfig.residential;
      const cCfg = finalConfig.commercial;

      if (notifyAllConsumers) {
        const scopeLabel =
          targetScope === 'Residential'
            ? 'Residential'
            : targetScope === 'Commercial'
              ? 'Commercial'
              : 'District-Wide';
        const resLine = `Residential: ₱${rCfg.baseMinCharge.toFixed(2)} minimum (1–10 m³; 0 m³ = ₱0.00), excess ₱${rCfg.tier1_rate.toFixed(2)}–₱${rCfg.tier5_rate.toFixed(2)}/m³`;
        const commLine = `Commercial: ₱${cCfg.baseMinCharge.toFixed(2)} minimum (1–10 m³; 0 m³ = ₱0.00), excess ₱${cCfg.tier1_rate.toFixed(2)}–₱${cCfg.tier5_rate.toFixed(2)}/m³`;
        const summaryMsg = `Pursuant to Board Resolution ${finalConfig.resolutionNumber}, water rates effective ${finalConfig.effectiveDate} apply to meter readings and unpaid statements on or after ${finalConfig.effectiveDate} (${
          targetScope === 'Commercial'
            ? commLine
            : targetScope === 'both'
              ? `${resLine} · ${commLine}`
              : resLine
        }; 2% Franchise Tax, 10% Late Penalty). Previously settled/paid receipts remain permanently locked.`;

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
        const newAnn: Announcement = {
          id: `ann-tariff-${Date.now()}`,
          title: `District Advisory: Water Tariff Rate Adjustment (${finalConfig.resolutionNumber})`,
          content: `Notice to all Tagoloan Water District Consumers: Effective ${finalConfig.effectiveDate}, the LWUA progressive water tariff schedule under ${finalConfig.resolutionNumber} is active. Zero consumption (0 m³) has no charge (₱0.00). Residential: ₱${rCfg.baseMinCharge.toFixed(2)} minimum (1–10 m³) + ₱${rCfg.tier1_rate.toFixed(2)}/₱${rCfg.tier2_rate.toFixed(2)}/₱${rCfg.tier3_rate.toFixed(2)}/₱${rCfg.tier4_rate.toFixed(2)}/₱${rCfg.tier5_rate.toFixed(2)} per excess m³. Commercial: ₱${cCfg.baseMinCharge.toFixed(2)} minimum (1–10 m³) + ₱${cCfg.tier1_rate.toFixed(2)}/₱${cCfg.tier2_rate.toFixed(2)}/₱${cCfg.tier3_rate.toFixed(2)}/₱${cCfg.tier4_rate.toFixed(2)}/₱${cCfg.tier5_rate.toFixed(2)} per excess m³. Settled receipts remain unchanged.`,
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
        `Adjusted ${targetScope} LWUA water tariff under ${finalConfig.resolutionNumber} (v${finalConfig.version}). Effective ${finalConfig.effectiveDate}.`
      );

      window.dispatchEvent(new CustomEvent('twd_database_updated'));
      window.dispatchEvent(new CustomEvent('twd_tariff_updated', { detail: finalConfig }));

      if (onTariffApplied) {
        onTariffApplied(finalConfig);
      }

      setShowConfirmModal(false);
      toast.success(
        'Tariff Rates Published',
        `Updated across Admin Billing, Consumer Portal, and the Public Landing Page (${finalConfig.resolutionNumber}).`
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

  const newBreakdown = getTariffBreakdown(simUsage, simClass, formConfig);
  const newBase = newBreakdown.totalBill;
  const newTax = newBreakdown.franchiseTax;
  const newTotal = Math.round((newBase + newTax) * 100) / 100;
  const newPenalty = newBreakdown.latePenalty;
  const newAfterDue = Math.round((newTotal + newPenalty) * 100) / 100;

  const simDiff = Math.round((newTotal - oldTotal) * 100) / 100;
  const simPctChange = oldTotal > 0 ? Math.round((simDiff / oldTotal) * 1000) / 10 : 0;

  const activeRes10 = Math.round(
    (calculateWaterTariff(10, 'Residential', activeTariff) +
      calculateFranchiseTax(calculateWaterTariff(10, 'Residential', activeTariff), activeTariff)) *
      100
  ) / 100;
  const activeComm10 = Math.round(
    (calculateWaterTariff(10, 'Commercial', activeTariff) +
      calculateFranchiseTax(calculateWaterTariff(10, 'Commercial', activeTariff), activeTariff)) *
      100
  ) / 100;

  const resMinDelta = Math.round((proposedResMin - activeResMin) * 100) / 100;
  const commMinDelta = Math.round((proposedCommMin - activeCommMin) * 100) / 100;

  return (
    <div className="space-y-6 animate-fade-in" id="tariff-rate-manager">
      {/* Clean Header & Current Active Rates Bar */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-xl font-bold text-white tracking-tight">
              Water Tariff &amp; Price Adjustments
            </h2>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-400">
              <span className="font-mono text-slate-200">{activeTariff.resolutionNumber}</span>
              <span aria-hidden="true">·</span>
              <span>Effective {activeTariff.effectiveDate}</span>
              <span aria-hidden="true">·</span>
              <span>0 m³ = ₱0.00 · LWUA Minimum (1–10 m³) + Progressive Excess Tiers · Syncs live to Portals &amp; Landing Page</span>
            </div>
          </div>

          <button
            type="button"
            onClick={handleResetToBaseline}
            className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white font-semibold text-xs rounded-xl transition inline-flex items-center gap-2 cursor-pointer border border-slate-700 whitespace-nowrap shrink-0 self-start md:self-center"
            title="Load official LWUA baseline rates into the editor"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Reset to LWUA Baseline</span>
          </button>
        </div>

        {/* Clean Horizontal Current Rates Summary */}
        <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-slate-800 pt-4 border-t border-slate-800">
          <div className="pb-4 sm:pb-0 sm:pr-6 flex items-center justify-between gap-4">
            <div className="space-y-0.5">
              <span className="text-xs font-semibold text-slate-400 block">
                Residential Minimum (1 – 10 m³)
              </span>
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-bold font-mono tabular-nums text-emerald-400">
                  ₱{activeResMin.toFixed(2)}
                </span>
                <span className="text-xs text-slate-400 font-mono">flat</span>
              </div>
              <span className="text-[11px] font-mono tabular-nums text-slate-400 block">
                Excess: ₱{activeTariff.residential.tier1_rate.toFixed(2)} → ₱{activeTariff.residential.tier5_rate.toFixed(2)}/m³
              </span>
            </div>
            <div className="text-right text-xs text-slate-400 space-y-0.5">
              <div className="font-mono tabular-nums text-slate-200">
                1–10 m³ = ₱{activeRes10.toFixed(2)}
              </div>
              <div>0 m³ = ₱0.00 · {residentialConsumersCount} accounts</div>
            </div>
          </div>

          <div className="pt-4 sm:pt-0 sm:pl-6 flex items-center justify-between gap-4">
            <div className="space-y-0.5">
              <span className="text-xs font-semibold text-slate-400 block">
                Commercial Minimum (1 – 10 m³)
              </span>
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-bold font-mono tabular-nums text-sky-400">
                  ₱{activeCommMin.toFixed(2)}
                </span>
                <span className="text-xs text-slate-400 font-mono">flat</span>
              </div>
              <span className="text-[11px] font-mono tabular-nums text-slate-400 block">
                Excess: ₱{activeTariff.commercial.tier1_rate.toFixed(2)} → ₱{activeTariff.commercial.tier5_rate.toFixed(2)}/m³
              </span>
            </div>
            <div className="text-right text-xs text-slate-400 space-y-0.5">
              <div className="font-mono tabular-nums text-slate-200">
                1–10 m³ = ₱{activeComm10.toFixed(2)}
              </div>
              <div>0 m³ = ₱0.00 · {commercialConsumersCount} accounts</div>
            </div>
          </div>
        </div>
      </div>

      {/* Main 2-Column Rate Workbench */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* LEFT COLUMN (7 Cols): Clean 3-Part Editor on One Flat Surface */}
        <div className="lg:col-span-7 bg-slate-900 border border-slate-800 rounded-2xl divide-y divide-slate-800">
          {/* 01. Consumer Group */}
          <section className="p-6 space-y-4">
            <div>
              <h3 className="text-sm font-bold text-white">01. Select Consumer Group</h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Choose which consumer classification receives this tariff adjustment.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {[
                {
                  id: 'Residential' as const,
                  label: 'Residential',
                  icon: Home,
                  count: `${residentialConsumersCount} accounts`,
                  summary: `Min ₱${activeResMin.toFixed(2)} → ₱${proposedResMin.toFixed(2)}`,
                  activeCls: 'bg-emerald-950/50 border-emerald-500/70 text-white',
                  iconCls: 'text-emerald-400',
                },
                {
                  id: 'Commercial' as const,
                  label: 'Commercial',
                  icon: Building2,
                  count: `${commercialConsumersCount} accounts`,
                  summary: `Min ₱${activeCommMin.toFixed(2)} → ₱${proposedCommMin.toFixed(2)}`,
                  activeCls: 'bg-sky-950/50 border-sky-500/70 text-white',
                  iconCls: 'text-sky-400',
                },
                {
                  id: 'both' as const,
                  label: 'Both Groups',
                  icon: Layers,
                  count: `${residentialConsumersCount + commercialConsumersCount} accounts`,
                  summary: `₱${proposedResMin.toFixed(0)} / ₱${proposedCommMin.toFixed(0)} min`,
                  activeCls: 'bg-blue-950/50 border-blue-500/70 text-white',
                  iconCls: 'text-blue-400',
                },
              ].map((opt) => {
                const Icon = opt.icon;
                const isSelected = targetScope === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => handleSelectScope(opt.id)}
                    className={`p-3.5 rounded-xl border text-left transition cursor-pointer flex flex-col justify-between gap-2.5 ${
                      isSelected
                        ? opt.activeCls
                        : 'bg-slate-950/60 border-slate-800 text-slate-300 hover:border-slate-700 hover:bg-slate-950'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold whitespace-nowrap">
                        <Icon className={`h-3.5 w-3.5 shrink-0 ${opt.iconCls}`} />
                        <span>{opt.label}</span>
                      </span>
                      {isSelected && <Check className={`h-3.5 w-3.5 shrink-0 ${opt.iconCls}`} />}
                    </div>
                    <div className="space-y-0.5">
                      <span className="text-[11px] text-slate-400 block">{opt.count}</span>
                      <span className="text-xs font-mono tabular-nums font-semibold text-slate-200 block">
                        {opt.summary}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* 02. Set New Water Rates */}
          <section className="p-6 space-y-5">
            <div>
              <h3 className="text-sm font-bold text-white">02. Set Water Tariff Schedule</h3>
              <p className="text-xs text-slate-400 mt-0.5">
                0 m³ has no charge (₱0.00); 1–10 m³ is billed as a flat minimum charge; usage from 11 m³ onward is billed per cubic meter by tier.
              </p>
            </div>

            {/* Clean Segmented Mode Switch */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1 p-1 bg-slate-950 rounded-xl border border-slate-800">
              {[
                { id: 'manual' as const, label: 'Tier Table' },
                { id: 'direct_min' as const, label: 'Minimum Charge' },
                { id: 'flat_m3' as const, label: 'Add +₱/m³' },
                { id: 'percentage' as const, label: 'Add +%' },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => handleSelectMethod(tab.id)}
                  className={`relative py-2 px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    inputMethod === tab.id
                      ? 'text-white'
                      : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  {inputMethod === tab.id && (
                    <ActiveNavIndicator layoutId="tariff-mode-pill" className="absolute inset-0 rounded-lg bg-blue-600 shadow-xs" />
                  )}
                  <span className="relative z-10">{tab.label}</span>
                </button>
              ))}
            </div>

            <SubViewStage moduleKey={inputMethod}>
            {/* Mode 1 (Default): Full 6-Bracket LWUA Tier Table */}
            {inputMethod === 'manual' && (
              <div className="space-y-5">
                {(targetScope === 'both' || targetScope === 'Residential') && (
                  <div className="space-y-2">
                    <div className="text-xs font-bold text-emerald-400">
                      Residential Consumption Brackets
                    </div>
                    <div className="overflow-x-auto border border-slate-800 rounded-xl">
                      <table className="w-full text-xs text-left">
                        <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
                          <tr>
                            <th className="px-3.5 py-2.5 font-semibold">Consumption Tier</th>
                            <th className="px-3.5 py-2.5 font-semibold">Billing Basis</th>
                            <th className="px-3.5 py-2.5 font-semibold text-right">Current</th>
                            <th className="px-3.5 py-2.5 font-semibold text-right">New Rate (₱)</th>
                            <th className="px-3.5 py-2.5 font-semibold text-right">Change</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/80 font-mono tabular-nums">
                          <tr className="bg-slate-950/60">
                            <td className="px-3.5 py-2 font-sans text-slate-300 font-semibold">0 m³ (No Consumption)</td>
                            <td className="px-3.5 py-2 font-sans text-[11px] text-slate-400">No Charge</td>
                            <td className="px-3.5 py-2 text-right text-slate-400">₱0.00</td>
                            <td className="px-3.5 py-2 text-right font-bold text-slate-300">₱0.00</td>
                            <td className="px-3.5 py-2 text-right text-slate-500">—</td>
                          </tr>
                          {[
                            { label: '1 – 10 m³ (Minimum)', basis: 'Flat Minimum', key: 'baseMinCharge' as const, cur: activeTariff.residential.baseMinCharge, val: formConfig.residential.baseMinCharge, step: '1' },
                            { label: '11 – 20 m³', basis: 'Per m³', key: 'tier1_rate' as const, cur: activeTariff.residential.tier1_rate, val: formConfig.residential.tier1_rate, step: '0.50' },
                            { label: '21 – 30 m³', basis: 'Per m³', key: 'tier2_rate' as const, cur: activeTariff.residential.tier2_rate, val: formConfig.residential.tier2_rate, step: '0.50' },
                            { label: '31 – 40 m³', basis: 'Per m³', key: 'tier3_rate' as const, cur: activeTariff.residential.tier3_rate, val: formConfig.residential.tier3_rate, step: '0.50' },
                            { label: '41 – 50 m³', basis: 'Per m³', key: 'tier4_rate' as const, cur: activeTariff.residential.tier4_rate, val: formConfig.residential.tier4_rate, step: '0.50' },
                            { label: '51+ m³', basis: 'Per m³', key: 'tier5_rate' as const, cur: activeTariff.residential.tier5_rate, val: formConfig.residential.tier5_rate, step: '0.50' },
                          ].map((tier) => {
                            const diff = Math.round((tier.val - tier.cur) * 100) / 100;
                            return (
                              <tr key={tier.label} className={tier.key === 'baseMinCharge' ? 'bg-emerald-950/25' : 'hover:bg-slate-800/40'}>
                                <td className="px-3.5 py-2 font-sans text-slate-100 font-semibold">
                                  {tier.label}
                                </td>
                                <td className="px-3.5 py-2 font-sans text-[11px] text-slate-400">
                                  {tier.basis}
                                </td>
                                <td className="px-3.5 py-2 text-right text-slate-400">
                                  ₱{tier.cur.toFixed(2)}
                                </td>
                                <td className="px-3.5 py-2 text-right">
                                  <input
                                    type="number"
                                    step={tier.step}
                                    min="0"
                                    max={tier.key === 'baseMinCharge' ? '50000' : '5000'}
                                    value={tier.val}
                                    onChange={(e) => {
                                      const num = Math.max(0, Number(e.target.value) || 0);
                                      setFormConfig((prev) => ({
                                        ...prev,
                                        residential: {
                                          ...prev.residential,
                                          [tier.key]: num,
                                          ...(tier.key === 'tier1_rate' ? { ratePerM3: num } : {}),
                                        },
                                      }));
                                    }}
                                    className="w-24 text-right font-bold text-emerald-300 bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1 focus:outline-hidden focus:border-emerald-500"
                                  />
                                </td>
                                <td
                                  className={`px-3.5 py-2 text-right font-semibold ${
                                    diff > 0
                                      ? 'text-amber-400'
                                      : diff < 0
                                        ? 'text-emerald-400'
                                        : 'text-slate-500'
                                  }`}
                                >
                                  {diff === 0
                                    ? '—'
                                    : diff > 0
                                      ? `+₱${diff.toFixed(2)}`
                                      : `-₱${Math.abs(diff).toFixed(2)}`}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {(targetScope === 'both' || targetScope === 'Commercial') && (
                  <div className="space-y-2">
                    <div className="text-xs font-bold text-sky-400">
                      Commercial Consumption Brackets
                    </div>
                    <div className="overflow-x-auto border border-slate-800 rounded-xl">
                      <table className="w-full text-xs text-left">
                        <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
                          <tr>
                            <th className="px-3.5 py-2.5 font-semibold">Consumption Tier</th>
                            <th className="px-3.5 py-2.5 font-semibold">Billing Basis</th>
                            <th className="px-3.5 py-2.5 font-semibold text-right">Current</th>
                            <th className="px-3.5 py-2.5 font-semibold text-right">New Rate (₱)</th>
                            <th className="px-3.5 py-2.5 font-semibold text-right">Change</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/80 font-mono tabular-nums">
                          <tr className="bg-slate-950/60">
                            <td className="px-3.5 py-2 font-sans text-slate-300 font-semibold">0 m³ (No Consumption)</td>
                            <td className="px-3.5 py-2 font-sans text-[11px] text-slate-400">No Charge</td>
                            <td className="px-3.5 py-2 text-right text-slate-400">₱0.00</td>
                            <td className="px-3.5 py-2 text-right font-bold text-slate-300">₱0.00</td>
                            <td className="px-3.5 py-2 text-right text-slate-500">—</td>
                          </tr>
                          {[
                            { label: '1 – 10 m³ (Minimum)', basis: 'Flat Minimum', key: 'baseMinCharge' as const, cur: activeTariff.commercial.baseMinCharge, val: formConfig.commercial.baseMinCharge, step: '1' },
                            { label: '11 – 20 m³', basis: 'Per m³', key: 'tier1_rate' as const, cur: activeTariff.commercial.tier1_rate, val: formConfig.commercial.tier1_rate, step: '0.50' },
                            { label: '21 – 30 m³', basis: 'Per m³', key: 'tier2_rate' as const, cur: activeTariff.commercial.tier2_rate, val: formConfig.commercial.tier2_rate, step: '0.50' },
                            { label: '31 – 40 m³', basis: 'Per m³', key: 'tier3_rate' as const, cur: activeTariff.commercial.tier3_rate, val: formConfig.commercial.tier3_rate, step: '0.50' },
                            { label: '41 – 50 m³', basis: 'Per m³', key: 'tier4_rate' as const, cur: activeTariff.commercial.tier4_rate, val: formConfig.commercial.tier4_rate, step: '0.50' },
                            { label: '51+ m³', basis: 'Per m³', key: 'tier5_rate' as const, cur: activeTariff.commercial.tier5_rate, val: formConfig.commercial.tier5_rate, step: '0.50' },
                          ].map((tier) => {
                            const diff = Math.round((tier.val - tier.cur) * 100) / 100;
                            return (
                              <tr key={tier.label} className={tier.key === 'baseMinCharge' ? 'bg-sky-950/25' : 'hover:bg-slate-800/40'}>
                                <td className="px-3.5 py-2 font-sans text-slate-100 font-semibold">
                                  {tier.label}
                                </td>
                                <td className="px-3.5 py-2 font-sans text-[11px] text-slate-400">
                                  {tier.basis}
                                </td>
                                <td className="px-3.5 py-2 text-right text-slate-400">
                                  ₱{tier.cur.toFixed(2)}
                                </td>
                                <td className="px-3.5 py-2 text-right">
                                  <input
                                    type="number"
                                    step={tier.step}
                                    min="0"
                                    max={tier.key === 'baseMinCharge' ? '100000' : '10000'}
                                    value={tier.val}
                                    onChange={(e) => {
                                      const num = Math.max(0, Number(e.target.value) || 0);
                                      setFormConfig((prev) => ({
                                        ...prev,
                                        commercial: {
                                          ...prev.commercial,
                                          [tier.key]: num,
                                          ...(tier.key === 'tier1_rate' ? { ratePerM3: num } : {}),
                                        },
                                      }));
                                    }}
                                    className="w-24 text-right font-bold text-sky-300 bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1 focus:outline-hidden focus:border-sky-500"
                                  />
                                </td>
                                <td
                                  className={`px-3.5 py-2 text-right font-semibold ${
                                    diff > 0
                                      ? 'text-amber-400'
                                      : diff < 0
                                        ? 'text-emerald-400'
                                        : 'text-slate-500'
                                  }`}
                                >
                                  {diff === 0
                                    ? '—'
                                    : diff > 0
                                      ? `+₱${diff.toFixed(2)}`
                                      : `-₱${Math.abs(diff).toFixed(2)}`}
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
            )}

            {/* Mode 2: Quick Minimum Charge Adjustment */}
            {inputMethod === 'direct_min' && (
              <div className="space-y-4">
                {(targetScope === 'Residential' || targetScope === 'both') && (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 py-3 border-b border-slate-800/80">
                    <div>
                      <span className="text-xs font-bold text-white block">
                        Residential Minimum Charge (1 – 10 m³ flat)
                      </span>
                      <span className="text-[11px] text-slate-400 font-mono tabular-nums">
                        Current: ₱{activeResMin.toFixed(2)}
                        {resMinDelta !== 0 && (
                          <span className={resMinDelta > 0 ? ' text-amber-400' : ' text-emerald-400'}>
                            {' '}({resMinDelta > 0 ? `+₱${resMinDelta.toFixed(2)}` : `-₱${Math.abs(resMinDelta).toFixed(2)}`})
                          </span>
                        )}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="flex items-center bg-slate-950 border border-slate-700 focus-within:border-emerald-500 rounded-xl px-3 py-2 w-40">
                        <span className="text-xs font-bold text-slate-400 mr-1.5">₱</span>
                        <input
                          type="number"
                          step="5"
                          min="0"
                          max="50000"
                          value={proposedResMin}
                          onChange={(e) =>
                            applyMinimumChargeForClass('Residential', parseFloat(e.target.value) || 0)
                          }
                          className="w-full text-sm font-mono tabular-nums font-bold text-emerald-300 bg-transparent focus:outline-hidden"
                        />
                      </div>
                      <div className="flex items-center gap-1">
                        {[10, 20, 50].map((step) => (
                          <button
                            key={`res-step-${step}`}
                            type="button"
                            onClick={() => applyMinimumChargeForClass('Residential', activeResMin + step)}
                            className="px-2.5 py-2 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-800 text-[11px] font-mono font-semibold text-slate-300 hover:text-white cursor-pointer whitespace-nowrap"
                          >
                            +₱{step}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {(targetScope === 'Commercial' || targetScope === 'both') && (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 py-3 border-b border-slate-800/80">
                    <div>
                      <span className="text-xs font-bold text-white block">
                        Commercial Minimum Charge (1 – 10 m³ flat)
                      </span>
                      <span className="text-[11px] text-slate-400 font-mono tabular-nums">
                        Current: ₱{activeCommMin.toFixed(2)}
                        {commMinDelta !== 0 && (
                          <span className={commMinDelta > 0 ? ' text-amber-400' : ' text-emerald-400'}>
                            {' '}({commMinDelta > 0 ? `+₱${commMinDelta.toFixed(2)}` : `-₱${Math.abs(commMinDelta).toFixed(2)}`})
                          </span>
                        )}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="flex items-center bg-slate-950 border border-slate-700 focus-within:border-sky-500 rounded-xl px-3 py-2 w-40">
                        <span className="text-xs font-bold text-slate-400 mr-1.5">₱</span>
                        <input
                          type="number"
                          step="10"
                          min="0"
                          max="100000"
                          value={proposedCommMin}
                          onChange={(e) =>
                            applyMinimumChargeForClass('Commercial', parseFloat(e.target.value) || 0)
                          }
                          className="w-full text-sm font-mono tabular-nums font-bold text-sky-300 bg-transparent focus:outline-hidden"
                        />
                      </div>
                      <div className="flex items-center gap-1">
                        {[20, 50, 100].map((step) => (
                          <button
                            key={`comm-step-${step}`}
                            type="button"
                            onClick={() => applyMinimumChargeForClass('Commercial', activeCommMin + step)}
                            className="px-2.5 py-2 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-800 text-[11px] font-mono font-semibold text-slate-300 hover:text-white cursor-pointer whitespace-nowrap"
                          >
                            +₱{step}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                <p className="text-[11px] text-slate-400">
                  0 m³ has no charge (₱0.00). The flat minimum charge covers consumption from 1 to 10 m³. Use the Tier Table tab to edit excess tiers (11–20 m³ up to 51+ m³).
                </p>
              </div>
            )}

            {/* Mode 3: Add +₱/m³ across all brackets */}
            {inputMethod === 'flat_m3' && (
              <div className="space-y-4">
                <div className="flex flex-wrap gap-2">
                  {[0, 0.5, 1.0, 2.0, 3.0, 5.0].map((amt) => (
                    <button
                      key={`preset-${amt}`}
                      type="button"
                      onClick={() => recomputeQuickFlat(amt, targetScope)}
                      className={`px-3.5 py-2 rounded-xl text-xs font-mono tabular-nums font-semibold transition cursor-pointer border whitespace-nowrap ${
                        quickFlatValue === amt
                          ? 'bg-blue-600 text-white border-blue-500'
                          : 'bg-slate-950 text-slate-300 hover:bg-slate-800 border-slate-800'
                      }`}
                    >
                      {amt === 0 ? 'No Change' : `+₱${amt.toFixed(2)}/m³`}
                    </button>
                  ))}
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
                  <label className="text-xs font-semibold text-slate-300">
                    Adds +10× to 1–10 m³ minimum &amp; +₱/m³ to each excess tier:
                  </label>
                  <div className="flex items-center bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 w-full sm:w-44">
                    <span className="text-xs font-bold text-slate-400 mr-1.5">₱</span>
                    <input
                      type="number"
                      step="0.25"
                      min="-50"
                      max="500"
                      value={quickFlatValue}
                      onChange={(e) => recomputeQuickFlat(Number(e.target.value) || 0, targetScope)}
                      className="w-full text-sm font-mono tabular-nums font-bold text-white bg-transparent focus:outline-hidden"
                    />
                    <span className="text-xs text-slate-400 font-mono ml-1">/m³</span>
                  </div>
                </div>
              </div>
            )}

            {/* Mode 4: Add +% across all brackets */}
            {inputMethod === 'percentage' && (
              <div className="space-y-4">
                <div className="flex flex-wrap gap-2">
                  {[5, 10, 15, 20, 25].map((pct) => (
                    <button
                      key={`preset-pct-${pct}`}
                      type="button"
                      onClick={() => recomputeQuickPercent(pct, targetScope)}
                      className={`px-3.5 py-2 rounded-xl text-xs font-mono tabular-nums font-semibold transition cursor-pointer border whitespace-nowrap ${
                        quickPercentValue === pct
                          ? 'bg-blue-600 text-white border-blue-500'
                          : 'bg-slate-950 text-slate-300 hover:bg-slate-800 border-slate-800'
                      }`}
                    >
                      +{pct}%
                    </button>
                  ))}
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
                  <label className="text-xs font-semibold text-slate-300">
                    Scales minimum charge &amp; all excess tiers by percentage:
                  </label>
                  <div className="flex items-center bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 w-full sm:w-44">
                    <span className="text-xs font-bold text-slate-400 mr-1.5">+</span>
                    <input
                      type="number"
                      step="1"
                      min="-50"
                      max="200"
                      value={quickPercentValue}
                      onChange={(e) => recomputeQuickPercent(Number(e.target.value) || 0, targetScope)}
                      className="w-full text-sm font-mono tabular-nums font-bold text-white bg-transparent focus:outline-hidden"
                    />
                    <span className="text-xs text-slate-400 font-mono ml-1">%</span>
                  </div>
                </div>
              </div>
            )}
            </SubViewStage>
          </section>

          {/* 03. Schedule & Consumer Notices */}
          <section className="p-6 space-y-4">
            <div>
              <h3 className="text-sm font-bold text-white">03. Schedule &amp; Consumer Notices</h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Set the official effective date and Board Resolution number.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor={formEffectiveDateId}
                  className="flex items-center gap-1.5 text-xs font-semibold text-slate-300 mb-1.5"
                >
                  <Calendar className="h-3.5 w-3.5 text-slate-400" />
                  <span>Effective Date</span>
                </label>
                <input
                  id={formEffectiveDateId}
                  type="text"
                  value={formConfig.effectiveDate}
                  onChange={(e) => setFormConfig({ ...formConfig, effectiveDate: e.target.value })}
                  className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-xs font-semibold text-white focus:outline-hidden focus:border-blue-500"
                />
              </div>

              <div>
                <label
                  htmlFor={formResolutionNumberId}
                  className="flex items-center gap-1.5 text-xs font-semibold text-slate-300 mb-1.5"
                >
                  <FileText className="h-3.5 w-3.5 text-slate-400" />
                  <span>Board Resolution #</span>
                </label>
                <input
                  id={formResolutionNumberId}
                  type="text"
                  value={formConfig.resolutionNumber}
                  onChange={(e) => setFormConfig({ ...formConfig, resolutionNumber: e.target.value })}
                  className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-xs font-mono font-semibold text-white focus:outline-hidden focus:border-blue-500"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-x-6 gap-y-2.5 pt-1">
              <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={notifyAllConsumers}
                  onChange={(e) => setNotifyAllConsumers(e.target.checked)}
                  className="h-4 w-4 rounded-sm accent-blue-500"
                />
                <Bell className="h-3.5 w-3.5 text-slate-400" />
                <span>Notify consumers in-app</span>
              </label>

              <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={postAnnouncement}
                  onChange={(e) => setPostAnnouncement(e.target.checked)}
                  className="h-4 w-4 rounded-sm accent-blue-500"
                />
                <Megaphone className="h-3.5 w-3.5 text-slate-400" />
                <span>Post public bulletin</span>
              </label>
            </div>
          </section>
        </div>

        {/* RIGHT COLUMN (5 Cols): Sticky Consumer Bill Preview & Primary Action */}
        <div className="lg:col-span-5 lg:sticky lg:top-24">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-5">
            <div className="flex items-center justify-between gap-2 pb-4 border-b border-slate-800">
              <div>
                <h3 className="text-sm font-bold text-white">Consumer Bill Preview</h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Before-and-after impact for {simClass.toLowerCase()} usage
                </p>
              </div>

              {targetScope === 'both' && (
                <div className="inline-flex p-0.5 bg-slate-950 border border-slate-800 rounded-lg text-xs font-semibold">
                  <button
                    type="button"
                    onClick={() => setPreviewClass('Residential')}
                    className={`px-2.5 py-1 rounded-md cursor-pointer transition ${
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
                    className={`px-2.5 py-1 rounded-md cursor-pointer transition ${
                      previewClass === 'Commercial'
                        ? 'bg-sky-600 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Comm
                  </button>
                </div>
              )}
            </div>

            {/* Consumption Slider + 4 Quick Presets (includes 0 m³ & 10 m³ minimum checks) */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-300 inline-flex items-center gap-1.5">
                  <Droplets className="h-3.5 w-3.5 text-sky-400" />
                  <span>Sample Monthly Usage</span>
                </span>
                <span className="text-base font-bold font-mono tabular-nums text-white">
                  {simUsage} m³
                </span>
              </div>

              <input
                type="range"
                min={0}
                max={60}
                value={simUsage}
                onChange={(e) => setSimUsage(Math.max(0, Number(e.target.value) || 0))}
                className="w-full accent-blue-500 cursor-pointer"
              />

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                {[0, 10, 25, 55].map((vol) => (
                  <button
                    key={vol}
                    type="button"
                    onClick={() => setSimUsage(vol)}
                    className={`py-1.5 px-2 rounded-lg text-xs font-mono tabular-nums font-semibold border transition cursor-pointer whitespace-nowrap ${
                      simUsage === vol
                        ? 'bg-slate-800 text-white border-blue-500/70'
                        : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-slate-200'
                    }`}
                  >
                    {vol} m³
                  </button>
                ))}
              </div>
            </div>

            {/* Active Tier Breakdown for Selected Usage */}
            <div className="border-t border-slate-800 pt-4 space-y-1.5 text-[11px]">
              {newBreakdown.tiers.length === 0 ? (
                <div className="flex items-center justify-between text-slate-400">
                  <span>0 m³ (No consumption — no minimum charge or tax)</span>
                  <span className="font-mono tabular-nums text-emerald-400 font-semibold">₱0.00</span>
                </div>
              ) : (
                newBreakdown.tiers.map((t) => (
                  <div key={t.tierNumber} className="flex items-center justify-between text-slate-400">
                    <span>
                      {t.range}{' '}
                      {t.isFixed
                        ? '(Flat Min)'
                        : `(${t.volumeUsed} m³ × ₱${t.ratePerM3.toFixed(2)})`}
                    </span>
                    <span className="font-mono tabular-nums text-slate-200 font-semibold">
                      ₱{t.subtotal.toFixed(2)}
                    </span>
                  </div>
                ))
              )}
            </div>

            {/* Crisp Itemized Comparison Ledger */}
            <div className="border-t border-slate-800 pt-4 space-y-2.5 text-xs">
              <div className="flex items-center justify-between text-slate-400">
                <span>Basic Water Charge ({simUsage} m³)</span>
                <span className="font-mono tabular-nums inline-flex items-center gap-1.5">
                  <span>₱{oldBase.toFixed(2)}</span>
                  <ArrowRight className="h-3 w-3 text-slate-600" />
                  <strong className="text-slate-100">₱{newBase.toFixed(2)}</strong>
                </span>
              </div>

              <div className="flex items-center justify-between text-slate-400">
                <span>Franchise Tax (2%)</span>
                <span className="font-mono tabular-nums inline-flex items-center gap-1.5">
                  <span>₱{oldTax.toFixed(2)}</span>
                  <ArrowRight className="h-3 w-3 text-slate-600" />
                  <strong className="text-slate-100">₱{newTax.toFixed(2)}</strong>
                </span>
              </div>

              <div className="flex items-center justify-between text-slate-400">
                <span>After Due Date (+10% Penalty)</span>
                <span className="font-mono tabular-nums text-slate-300">
                  ₱{newAfterDue.toFixed(2)}
                </span>
              </div>

              <div className="pt-3 mt-1 border-t border-slate-800 flex items-end justify-between gap-4">
                <div>
                  <span className="text-xs font-semibold text-slate-300 block">
                    Proposed Monthly Bill
                  </span>
                  <span className="text-[11px] font-mono tabular-nums text-slate-400">
                    Current: ₱{oldTotal.toFixed(2)}
                  </span>
                </div>
                <div className="text-right">
                  <span className="text-2xl font-bold font-mono tabular-nums text-white block leading-none">
                    ₱{newTotal.toFixed(2)}
                  </span>
                  <span
                    className={`text-xs font-mono tabular-nums font-semibold block mt-1 ${
                      simDiff > 0
                        ? 'text-amber-400'
                        : simDiff < 0
                          ? 'text-emerald-400'
                          : 'text-slate-500'
                    }`}
                  >
                    {simDiff > 0
                      ? `+₱${simDiff.toFixed(2)} (+${simPctChange}%)`
                      : simDiff < 0
                        ? `-₱${Math.abs(simDiff).toFixed(2)} (${simPctChange}%)`
                        : 'No bill change'}
                  </span>
                </div>
              </div>
            </div>

            {/* Publish CTA */}
            <div className="pt-4 border-t border-slate-800 space-y-2.5">
              <button
                type="button"
                disabled={!hasRateChanges}
                onClick={() => setShowConfirmModal(true)}
                className="w-full py-3 px-5 bg-blue-600 hover:bg-blue-500 disabled:bg-slate-800 disabled:text-slate-500 disabled:cursor-not-allowed text-white font-semibold text-sm rounded-xl transition flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
                id="apply-tariff-adjustment-btn"
              >
                <ShieldCheck className="h-4 w-4 shrink-0" />
                <span>Review &amp; Publish Rate Update</span>
              </button>

              <p className="text-[11px] text-slate-400 text-center">
                {hasRateChanges
                  ? 'Publishes live to Admin Billing, Consumer Portal, and the Public Landing Page.'
                  : 'Edit any tier or minimum charge on the left to enable publishing.'}
              </p>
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
            New LWUA tariff rates will take effect immediately across Admin Reading Approval &amp; Billing, Consumer Statements (on or after the effective date), and the Public Landing Page, while settled receipts remain permanently locked.
          </p>

          <NoticeDetailGrid
            columns={2}
            items={[
              {
                label: 'Target Classification',
                value: <span>{targetScope === 'both' ? 'Residential & Commercial' : targetScope}</span>,
              },
              {
                label: 'Effective Date',
                value: formConfig.effectiveDate,
                mono: true,
              },
              ...(targetScope === 'both' || targetScope === 'Residential'
                ? [
                    {
                      label: 'Residential Min (1–10 m³)',
                      value: `₱${activeResMin.toFixed(2)} → ₱${proposedResMin.toFixed(2)}`,
                      tone: 'success' as const,
                      mono: true,
                    },
                  ]
                : []),
              ...(targetScope === 'both' || targetScope === 'Commercial'
                ? [
                    {
                      label: 'Commercial Min (1–10 m³)',
                      value: `₱${activeCommMin.toFixed(2)} → ₱${proposedCommMin.toFixed(2)}`,
                      tone: 'info' as const,
                      mono: true,
                    },
                  ]
                : []),
              {
                label: 'Historical Receipts',
                value: `Locked & preserved (${readings.length})`,
                tone: 'success',
              },
            ]}
          />

          <ActionGuidanceBox
            tone="warning"
            title="Required Confirmation"
            description="Confirming will publish this tariff update across Admin Billing, Consumer Portals, and the Public Landing Page."
          />
        </ModalBody>
        <ModalFooter>
          <ModalButton variant="secondary" onClick={() => setShowConfirmModal(false)}>
            Cancel
          </ModalButton>
          <ModalButton variant="primary" onClick={handleApplyTariff} disabled={isApplying}>
            {isApplying ? 'Publishing...' : 'Confirm & Publish'}
          </ModalButton>
        </ModalFooter>
      </Modal>
    </div>
  );
};

export default TariffRateManager;
