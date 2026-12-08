/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Official Tagoloan Water District Tariff & Billing Notice Engine
 *
 * OFFICIAL LWUA PROGRESSIVE TARIFF SCHEDULE:
 * - Zero Usage (0 m³)                  : ₱0.00 (No baseline charge, no calculations)
 * - Residential (Domestic):
 *   • 1 – 10 m³ (Minimum Charge, flat) : ₱150.00
 *   • 11 – 20 m³                       : ₱16.00 / m³
 *   • 21 – 30 m³                       : ₱17.50 / m³
 *   • 31 – 40 m³                       : ₱19.50 / m³
 *   • 41 – 50 m³                       : ₱22.00 / m³
 *   • 51+ m³                           : ₱25.00 / m³
 * - Commercial (2× Residential):
 *   • 1 – 10 m³ (Minimum Charge, flat) : ₱300.00
 *   • 11 – 20 m³                       : ₱32.00 / m³
 *   • 21 – 30 m³                       : ₱35.00 / m³
 *   • 31 – 40 m³                       : ₱39.00 / m³
 *   • 41 – 50 m³                       : ₱44.00 / m³
 *   • 51+ m³                           : ₱50.00 / m³
 * - Franchise Tax : 2% of Basic Water Charge (round(billAmount * 0.02, 2))
 * - Late Penalty  : 10% of Basic Water Charge after Due Date (round(billAmount * 0.10, 2))
 * - Total Amount Due (On/Before Due Date): Basic Water Charge + 2% Franchise Tax + Arrears
 * - Amount After Due Date: Total Amount Due + 10% Penalty
 */

import { computeOdometerConsumption, resolveReadingOdometer } from './odometer';

export const OFFICIAL_TARIFF_BASELINE_SCHEMA = 'twd_lwua_min_v3';

export interface WaterTariffConfig {
  baselineSchema?: string;
  version: number;
  updatedAt: string;
  updatedBy: string;
  effectiveDate: string;
  resolutionNumber: string;
  memoNotes: string;
  residential: {
    ratePerM3?: number;    // Starting excess rate (11-20 m³ per-m³ rate, ₱16.00/m³)
    baseMinCharge: number; // Flat minimum charge for 0-10 m³ (₱150.00)
    tier1_rate: number;    // 11-20 m³ per-m³ rate (₱16.00)
    tier2_rate: number;    // 21-30 m³ per-m³ rate (₱17.50)
    tier3_rate: number;    // 31-40 m³ per-m³ rate (₱19.50)
    tier4_rate: number;    // 41-50 m³ per-m³ rate (₱22.00)
    tier5_rate: number;    // 51+ m³ per-m³ rate (₱25.00)
  };
  commercial: {
    ratePerM3?: number;    // Starting excess rate (11-20 m³ per-m³ rate, ₱32.00/m³)
    baseMinCharge: number; // Flat minimum charge for 0-10 m³ (₱300.00)
    tier1_rate: number;    // 11-20 m³ per-m³ rate (₱32.00)
    tier2_rate: number;    // 21-30 m³ per-m³ rate (₱35.00)
    tier3_rate: number;    // 31-40 m³ per-m³ rate (₱39.00)
    tier4_rate: number;    // 41-50 m³ per-m³ rate (₱44.00)
    tier5_rate: number;    // 51+ m³ per-m³ rate (₱50.00)
  };
  franchiseTaxRate: number; // 0.02 (2%)
  latePaymentSurchargeRate: number; // 0.10 (10%)
}

export const DEFAULT_TARIFF_CONFIG: WaterTariffConfig = {
  baselineSchema: OFFICIAL_TARIFF_BASELINE_SCHEMA,
  version: 3,
  updatedAt: '2026-11-10T00:00:00.000Z',
  updatedBy: 'Tagoloan Water District Board',
  effectiveDate: 'November 10, 2026',
  resolutionNumber: 'TWD-BR-2026-72',
  memoNotes:
    'Official Tagoloan Water District LWUA Progressive Tariff Schedule under Board Resolution TWD-BR-2026-72: 0 m³ = ₱0.00 (no baseline charge); Residential ₱150.00 minimum (1–10 m³) + ₱16.00/₱17.50/₱19.50/₱22.00/₱25.00 per excess m³; Commercial ₱300.00 minimum (1–10 m³) + ₱32.00/₱35.00/₱39.00/₱44.00/₱50.00 per excess m³; 2% Franchise Tax and 10% Late Payment Penalty.',
  residential: {
    ratePerM3: 16.00,
    baseMinCharge: 150.00,
    tier1_rate: 16.00,
    tier2_rate: 17.50,
    tier3_rate: 19.50,
    tier4_rate: 22.00,
    tier5_rate: 25.00,
  },
  commercial: {
    ratePerM3: 32.00,
    baseMinCharge: 300.00,
    tier1_rate: 32.00,
    tier2_rate: 35.00,
    tier3_rate: 39.00,
    tier4_rate: 44.00,
    tier5_rate: 50.00,
  },
  franchiseTaxRate: 0.02,
  latePaymentSurchargeRate: 0.10,
};

export const TARIFF_STORAGE_KEY = 'twd_live_v4_tariff_config';

let memoryTariffConfig: WaterTariffConfig = { ...DEFAULT_TARIFF_CONFIG };

export function sanitizeWaterTariffConfig(config: WaterTariffConfig): WaterTariffConfig {
  const srcRes = config?.residential || DEFAULT_TARIFF_CONFIG.residential;
  const srcComm = config?.commercial || DEFAULT_TARIFF_CONFIG.commercial;

  const healAmount = (val: any, fallback: number, maxLimit: number): number => {
    const n = Number(val);
    return Number.isFinite(n) && n >= 0 && n <= maxLimit ? Math.round(n * 100) / 100 : fallback;
  };

  const resMin = healAmount(srcRes.baseMinCharge, DEFAULT_TARIFF_CONFIG.residential.baseMinCharge, 50000);
  const resT1 = healAmount(srcRes.tier1_rate, DEFAULT_TARIFF_CONFIG.residential.tier1_rate, 5000);
  const resT2 = healAmount(srcRes.tier2_rate, DEFAULT_TARIFF_CONFIG.residential.tier2_rate, 5000);
  const resT3 = healAmount(srcRes.tier3_rate, DEFAULT_TARIFF_CONFIG.residential.tier3_rate, 5000);
  const resT4 = healAmount(srcRes.tier4_rate, DEFAULT_TARIFF_CONFIG.residential.tier4_rate, 5000);
  const resT5 = healAmount((srcRes as any).tier5_rate, DEFAULT_TARIFF_CONFIG.residential.tier5_rate, 5000);

  const commMin = healAmount(srcComm.baseMinCharge, DEFAULT_TARIFF_CONFIG.commercial.baseMinCharge, 100000);
  const commT1 = healAmount(srcComm.tier1_rate, DEFAULT_TARIFF_CONFIG.commercial.tier1_rate, 10000);
  const commT2 = healAmount(srcComm.tier2_rate, DEFAULT_TARIFF_CONFIG.commercial.tier2_rate, 10000);
  const commT3 = healAmount(srcComm.tier3_rate, DEFAULT_TARIFF_CONFIG.commercial.tier3_rate, 10000);
  const commT4 = healAmount(srcComm.tier4_rate, DEFAULT_TARIFF_CONFIG.commercial.tier4_rate, 10000);
  const commT5 = healAmount(srcComm.tier5_rate, DEFAULT_TARIFF_CONFIG.commercial.tier5_rate, 10000);

  return {
    ...DEFAULT_TARIFF_CONFIG,
    ...config,
    baselineSchema: OFFICIAL_TARIFF_BASELINE_SCHEMA,
    residential: {
      ratePerM3: resT1,
      baseMinCharge: resMin,
      tier1_rate: resT1,
      tier2_rate: resT2,
      tier3_rate: resT3,
      tier4_rate: resT4,
      tier5_rate: resT5,
    },
    commercial: {
      ratePerM3: commT1,
      baseMinCharge: commMin,
      tier1_rate: commT1,
      tier2_rate: commT2,
      tier3_rate: commT3,
      tier4_rate: commT4,
      tier5_rate: commT5,
    },
    franchiseTaxRate:
      typeof config?.franchiseTaxRate === 'number' && Number.isFinite(config.franchiseTaxRate) && config.franchiseTaxRate >= 0
        ? config.franchiseTaxRate
        : DEFAULT_TARIFF_CONFIG.franchiseTaxRate,
    latePaymentSurchargeRate:
      typeof config?.latePaymentSurchargeRate === 'number' && Number.isFinite(config.latePaymentSurchargeRate) && config.latePaymentSurchargeRate >= 0
        ? config.latePaymentSurchargeRate
        : DEFAULT_TARIFF_CONFIG.latePaymentSurchargeRate,
  };
}

export function isOfficialBaselineSchemaConfig(config: any): config is WaterTariffConfig {
  return Boolean(
    config &&
      config.baselineSchema === OFFICIAL_TARIFF_BASELINE_SCHEMA &&
      config.residential &&
      config.commercial
  );
}

export function getActiveTariffConfig(): WaterTariffConfig {
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      const stored = localStorage.getItem(TARIFF_STORAGE_KEY);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (isOfficialBaselineSchemaConfig(parsed)) {
          const sanitized = sanitizeWaterTariffConfig(parsed);
          if (JSON.stringify(sanitized) !== JSON.stringify(parsed)) {
            try {
              localStorage.setItem(TARIFF_STORAGE_KEY, JSON.stringify(sanitized));
            } catch {}
          }
          memoryTariffConfig = sanitized;
          return sanitized;
        }
        // Auto-migrate stale legacy (pre-v2) cached tariff schedules to the official ₱10/m³ & ₱25/m³ baseline
        const migrated = { ...DEFAULT_TARIFF_CONFIG };
        localStorage.setItem(TARIFF_STORAGE_KEY, JSON.stringify(migrated));
        memoryTariffConfig = migrated;
        return migrated;
      }
    } catch {}
  }
  return memoryTariffConfig;
}

export function saveActiveTariffConfig(config: WaterTariffConfig): void {
  const normalized = sanitizeWaterTariffConfig(config);
  memoryTariffConfig = normalized;
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      localStorage.setItem(TARIFF_STORAGE_KEY, JSON.stringify(normalized));
      window.dispatchEvent(new CustomEvent('twd_tariff_updated', { detail: normalized }));
      window.dispatchEvent(new CustomEvent('twd_database_updated'));
    } catch {}
  }
}

export function resetToDefaultTariffConfig(): WaterTariffConfig {
  saveActiveTariffConfig(DEFAULT_TARIFF_CONFIG);
  return DEFAULT_TARIFF_CONFIG;
}

export interface TariffTierBreakdown {
  tierNumber: number;
  name: string;
  range: string;
  volumeUsed: number;
  ratePerM3: number;
  isFixed: boolean;
  subtotal: number;
  isActive: boolean;
}

export interface OfficialBillingNoticeData {
  accountNumber: string;
  customerName: string;
  address: string;
  addressZone?: string;
  billingMonth: string;
  dueDate: string;
  classification: 'Residential' | 'Commercial' | 'RES' | 'COMM';
  meterBrand: string;
  meterNumber: string;
  sequenceNo: string | number;
  meterReader: string;
  previousReading: number;
  presentReading: number;
  usage: number;
  billAmount: number;
  franchiseTax: number;
  arrears: number;
  totalAmount: number;
  penaltyAmount: number;
  amountAfterDueDate: number;
  isOverdue: boolean;
  readingDate?: string;
}

export function getMinimumCharge(
  classification: 'Residential' | 'Commercial' | 'RES' | 'COMM' = 'Residential',
  customTariff?: WaterTariffConfig
): number {
  const tariff = customTariff ? sanitizeWaterTariffConfig(customTariff) : getActiveTariffConfig();
  const isComm = classification === 'Commercial' || classification === 'COMM';
  return isComm
    ? tariff.commercial.baseMinCharge ?? 300.00
    : tariff.residential.baseMinCharge ?? 150.00;
}

export function getEffectiveRatePerM3(
  classification: 'Residential' | 'Commercial' | 'RES' | 'COMM' = 'Residential',
  customTariff?: WaterTariffConfig
): number {
  const tariff = customTariff ? sanitizeWaterTariffConfig(customTariff) : getActiveTariffConfig();
  const isComm = classification === 'Commercial' || classification === 'COMM';
  if (isComm) {
    return tariff.commercial.tier1_rate ?? tariff.commercial.ratePerM3 ?? 32.00;
  }
  return tariff.residential.tier1_rate ?? tariff.residential.ratePerM3 ?? 16.00;
}

/**
 * Calculates basic water charge (Bill Amt.) under the LWUA progressive block schedule:
 * - 0 m³      : ₱0.00 (No consumption — no baseline minimum charge or calculations)
 * - 1 – 10 m³ : Flat Minimum Charge (₱150.00 Residential / ₱300.00 Commercial)
 * - 11 – 20 m³: tier1_rate per m³ (₱16.00 Res / ₱32.00 Comm)
 * - 21 – 30 m³: tier2_rate per m³ (₱17.50 Res / ₱35.00 Comm)
 * - 31 – 40 m³: tier3_rate per m³ (₱19.50 Res / ₱39.00 Comm)
 * - 41 – 50 m³: tier4_rate per m³ (₱22.00 Res / ₱44.00 Comm)
 * - 51+ m³    : tier5_rate per m³ (₱25.00 Res / ₱50.00 Comm)
 */
export function calculateWaterTariff(
  usage: number,
  classification: 'Residential' | 'Commercial' | 'RES' | 'COMM' = 'Residential',
  customTariff?: WaterTariffConfig
): number {
  const consumption = Math.max(0, Number(usage) || 0);
  // Zero consumption incurs ₱0.00 — no baseline minimum charge and no calculations
  if (consumption <= 0) return 0;

  const tariff = customTariff ? sanitizeWaterTariffConfig(customTariff) : getActiveTariffConfig();
  const isComm = classification === 'Commercial' || classification === 'COMM';
  const blockCfg = isComm ? tariff.commercial : tariff.residential;

  // 1 – 10 m³ flat minimum charge
  let total = blockCfg.baseMinCharge;
  let remaining = Math.max(0, consumption - 10);
  if (remaining <= 0) return Math.round(total * 100) / 100;

  // 11 – 20 m³
  const block1 = Math.min(remaining, 10);
  total += block1 * blockCfg.tier1_rate;
  remaining -= block1;
  if (remaining <= 0) return Math.round(total * 100) / 100;

  // 21 – 30 m³
  const block2 = Math.min(remaining, 10);
  total += block2 * blockCfg.tier2_rate;
  remaining -= block2;
  if (remaining <= 0) return Math.round(total * 100) / 100;

  // 31 – 40 m³
  const block3 = Math.min(remaining, 10);
  total += block3 * blockCfg.tier3_rate;
  remaining -= block3;
  if (remaining <= 0) return Math.round(total * 100) / 100;

  // 41 – 50 m³
  const block4 = Math.min(remaining, 10);
  total += block4 * blockCfg.tier4_rate;
  remaining -= block4;
  if (remaining <= 0) return Math.round(total * 100) / 100;

  // 51+ m³
  total += remaining * blockCfg.tier5_rate;
  return Math.round(total * 100) / 100;
}

/**
 * Returns the authoritative basic water charge for a specific MeterReading:
 * - Honors locked-in `reading.billAmount` when stamped under the official v2 baseline schema (or paid).
 * - Recalculates legacy pre-v2 unpaid readings against the official ₱10/m³ & ₱25/m³ baseline.
 */
/**
 * Parses a tariff effective date (e.g. "November 10, 2026" or "2026-11-10") to local start-of-day ms.
 */
export function parseTariffEffectiveDateMs(tariff?: WaterTariffConfig | null): number {
  if (!tariff) return 0;
  const raw = String(tariff.effectiveDate || '').trim();
  if (raw) {
    const parsed = parseCalendarDate(raw);
    if (parsed) {
      return new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate(), 0, 0, 0, 0).getTime();
    }
  }
  if (tariff.updatedAt) {
    const parsed = new Date(tariff.updatedAt);
    if (!Number.isNaN(parsed.getTime())) {
      return new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate(), 0, 0, 0, 0).getTime();
    }
  }
  return 0;
}

/**
 * Determines whether a reading/bill MUST evaluate against the active Board Resolution tariff schedule.
 * - Paid or partially paid bills (or bills with an OR/payment proof) are ALWAYS locked to preserve settled receipts.
 * - Unissued/pending readings ALWAYS evaluate against the active tariff.
 * - Unpaid issued bills whose reading date is ON OR AFTER the active tariff's effective date
 *   evaluate against the active tariff so dashboard, bill details, and receipts always coincide.
 */
export function shouldApplyActiveTariffToReading(
  reading: any,
  activeTariff: WaterTariffConfig = getActiveTariffConfig()
): boolean {
  if (!reading) return true;
  const isPaidOrPartial =
    reading.paymentStatus === 'paid' ||
    reading.paymentStatus === 'partial' ||
    (typeof reading.paidAmount === 'number' && reading.paidAmount > 0.009) ||
    hasAuthenticPaymentProof(reading);
  if (isPaidOrPartial) return false;

  const isIssued = Boolean(
    reading.isBillingIssued ||
      reading.billingIssuedAt ||
      reading.invoiceNumber ||
      (reading.status === 'verified' && reading.dueDate)
  );
  if (!isIssued) return true;

  const effMs = parseTariffEffectiveDateMs(activeTariff);
  const readDateParsed = parseCalendarDate(reading.readingDate || reading.billingIssuedAt);
  if (readDateParsed && effMs > 0) {
    const readDayMs = new Date(
      readDateParsed.getFullYear(),
      readDateParsed.getMonth(),
      readDateParsed.getDate(),
      0,
      0,
      0,
      0
    ).getTime();
    return readDayMs >= effMs;
  }

  return reading.appliedTariffVersion !== activeTariff.version;
}

export function getReadingEffectiveBillAmount(
  reading:
    | {
        consumption: number;
        classification?: string;
        billAmount?: number;
        readingDate?: string;
        appliedTariffVersion?: number;
        tariffBaselineSchema?: string;
        paymentStatus?: string;
      }
    | null
    | undefined,
  fallbackClassification: 'Residential' | 'Commercial' | 'RES' | 'COMM' = 'Residential'
): number {
  if (!reading) return 0;

  const odoUsage = resolveReadingOdometer(reading as any).consumption;

  const rawClass = reading.classification || fallbackClassification;
  const cls: 'Residential' | 'Commercial' =
    rawClass === 'Commercial' || rawClass === 'COMM' ? 'Commercial' : 'Residential';

  const activeTariff = getActiveTariffConfig();

  const isPaidOrPartial =
    reading.paymentStatus === 'paid' ||
    reading.paymentStatus === 'partial' ||
    (typeof (reading as any).paidAmount === 'number' && (reading as any).paidAmount > 0.009) ||
    hasAuthenticPaymentProof(reading);

  // Zero consumption has NO baseline minimum charge and NO calculations on unpaid statements
  if (!isPaidOrPartial && odoUsage <= 0) {
    return 0;
  }

  // If this is an unpaid reading on/after the active tariff effective date (or unissued), enforce active LWUA tariff (0 m³ = ₱0.00; 1–10 m³ flat minimum + progressive excess tiers)
  if (shouldApplyActiveTariffToReading(reading, activeTariff)) {
    return calculateWaterTariff(odoUsage, cls, activeTariff);
  }

  // Otherwise (paid, partially paid, or historical pre-effective-date bill), honor locked positive stored billAmount.
  // Never lock a ₱0.00 stored billAmount when positive consumption (> 0 m³) exists.
  if (
    typeof reading.billAmount === 'number' &&
    !Number.isNaN(reading.billAmount) &&
    (odoUsage > 0 ? reading.billAmount > 0 : reading.billAmount >= 0)
  ) {
    return Math.round(reading.billAmount * 100) / 100;
  }

  return calculateWaterTariff(odoUsage, cls, activeTariff);
}

/**
 * Calculates 2% Franchise Tax on basic Bill Amount: round(Bill Amt × rate, 2)
 */
export function calculateFranchiseTax(billAmount: number, customTariff?: WaterTariffConfig): number {
  if (billAmount <= 0) return 0;
  const tariff = customTariff || getActiveTariffConfig();
  const rate = tariff.franchiseTaxRate ?? 0.02;
  return Math.round(billAmount * rate * 100) / 100;
}

/**
 * Calculates Late Payment Penalty on basic Bill Amount (10%): round(Bill Amt × rate, 2)
 */
export function calculateLatePenalty(billAmount: number, customTariff?: WaterTariffConfig): number {
  if (billAmount <= 0) return 0;
  const tariff = customTariff || getActiveTariffConfig();
  const rate = tariff.latePaymentSurchargeRate ?? 0.10;
  return Math.round(billAmount * rate * 100) / 100;
}

/**
 * Computes authoritative total assessment for a MeterReading (Basic + 2% Franchise Tax + Arrears, plus 10% Penalty after due date).
 */
export function getReadingTotalAssessment(
  reading:
    | {
        consumption: number;
        classification?: string;
        billAmount?: number;
        franchiseTax?: number;
        arrears?: number;
        totalAmount?: number;
        penaltyAmount?: number;
        amountAfterDueDate?: number;
        readingDate?: string;
        dueDate?: string;
        appliedTariffVersion?: number;
        tariffBaselineSchema?: string;
        paymentStatus?: string;
        paidAmount?: number;
      }
    | null
    | undefined,
  fallbackClassification: 'Residential' | 'Commercial' | 'RES' | 'COMM' = 'Residential'
) {
  const rawClass = reading?.classification || fallbackClassification;
  const cls: 'Residential' | 'Commercial' =
    rawClass === 'Commercial' || rawClass === 'COMM' ? 'Commercial' : 'Residential';
  const ratePerM3 = getEffectiveRatePerM3(cls);

  if (!reading) {
    return {
      classification: cls,
      ratePerM3,
      basicCharge: 0,
      franchiseTax: 0,
      arrears: 0,
      totalBeforeDue: 0,
      penaltyAmount: 0,
      amountAfterDueDate: 0,
    };
  }

  const activeTariff = getActiveTariffConfig();
  const useActiveTariff = shouldApplyActiveTariffToReading(reading, activeTariff);

  const basicCharge = getReadingEffectiveBillAmount(reading, cls);
  const storedBasicDiffers =
    typeof reading.billAmount !== 'number' ||
    Number.isNaN(reading.billAmount) ||
    Math.abs(Math.round(reading.billAmount * 100) / 100 - basicCharge) >= 0.01;
  const mustRecomputeDerived = useActiveTariff || storedBasicDiffers;

  const franchiseTax =
    basicCharge <= 0
      ? 0
      : !mustRecomputeDerived &&
          typeof reading.franchiseTax === 'number' &&
          !Number.isNaN(reading.franchiseTax) &&
          reading.franchiseTax >= 0
        ? Math.round(reading.franchiseTax * 100) / 100
        : calculateFranchiseTax(basicCharge, activeTariff);
  const arrears =
    typeof reading.arrears === 'number' && !Number.isNaN(reading.arrears)
      ? Math.max(0, Math.round(reading.arrears * 100) / 100)
      : 0;
  const canonicalTotalBeforeDue = Math.round((basicCharge + franchiseTax + arrears) * 100) / 100;

  let totalBeforeDue = canonicalTotalBeforeDue;
  if (
    basicCharge > 0 &&
    !mustRecomputeDerived &&
    typeof reading.totalAmount === 'number' &&
    !Number.isNaN(reading.totalAmount) &&
    reading.totalAmount > 0
  ) {
    const roundedStoredTotal = Math.round(reading.totalAmount * 100) / 100;
    // Heal records where totalAmount was accidentally stored as bare basicCharge without 2% franchiseTax
    const droppedFranchiseTax =
      franchiseTax > 0 &&
      Math.abs(roundedStoredTotal - basicCharge) < 0.015 &&
      Math.abs(canonicalTotalBeforeDue - roundedStoredTotal) >= 0.01;
    if (!droppedFranchiseTax) {
      totalBeforeDue = roundedStoredTotal;
    }
  }

  const penaltyAmount =
    basicCharge <= 0
      ? 0
      : !mustRecomputeDerived && typeof reading.penaltyAmount === 'number' && !Number.isNaN(reading.penaltyAmount)
        ? Math.round(reading.penaltyAmount * 100) / 100
        : calculateLatePenalty(basicCharge, activeTariff);
  const amountAfterDueDate =
    basicCharge <= 0
      ? totalBeforeDue
      : !mustRecomputeDerived &&
          typeof reading.amountAfterDueDate === 'number' &&
          !Number.isNaN(reading.amountAfterDueDate) &&
          reading.amountAfterDueDate >= totalBeforeDue
        ? Math.round(reading.amountAfterDueDate * 100) / 100
        : Math.round((totalBeforeDue + penaltyAmount) * 100) / 100;

  const effectiveRatePerM3 =
    !useActiveTariff && reading.consumption > 0 && basicCharge > 0 && reading.consumption <= 10
      ? Math.round((basicCharge / reading.consumption) * 100) / 100
      : ratePerM3;

  return {
    classification: cls,
    ratePerM3: effectiveRatePerM3,
    basicCharge,
    franchiseTax,
    arrears,
    totalBeforeDue,
    penaltyAmount,
    amountAfterDueDate,
  };
}

/**
 * Normalizes a MeterReading record to the official ₱10/m³ (Residential) & ₱25/m³ (Commercial) + 2% Franchise Tax + 10% Penalty baseline.
 * Preserves settled ('paid') and partial ('partial') payments and locked issued bills, ensuring `paidAmount + remainingBalance === totalAmount`.
 */
export function normalizeReadingToOfficialBaseline<
  T extends {
    consumption?: number;
    previousReading?: number;
    currentReading?: number;
    presentReading?: number;
    classification?: string;
    billAmount?: number;
    franchiseTax?: number;
    arrears?: number;
    totalAmount?: number;
    penaltyAmount?: number;
    amountAfterDueDate?: number;
    paidAmount?: number;
    remainingBalance?: number;
    paymentStatus?: string;
    appliedTariffVersion?: number;
    tariffBaselineSchema?: string;
    status?: string;
    isBillingIssued?: boolean;
    billingIssuedAt?: string;
    invoiceNumber?: string;
    orNumber?: string;
    readingDate?: string;
    dueDate?: string;
    billingPeriod?: string;
    isDisconnectionNoticeIssued?: boolean;
    isAnomaly?: boolean;
    anomalyReason?: string;
    meterCondition?: string;
  }
>(reading: T): T {
  if (!reading) {
    return reading;
  }

  const odo = resolveReadingOdometer(reading);
  const prev = odo.previousReading;
  const curr = odo.currentReading;
  const m3 = odo.consumption;

  const resolvedDueDate =
    reading.dueDate ||
    (reading.readingDate ? computeDefaultDueDate(reading.readingDate) : undefined);

  const repairedBillingPeriod = repairMismatchedBillingPeriod(
    reading.billingPeriod,
    reading.readingDate,
    resolvedDueDate
  );

  const hasConditionAlert = Boolean(
    reading.isAnomaly ||
      (reading.meterCondition && reading.meterCondition.trim().toUpperCase() !== 'NORMAL')
  );
  const baseNormalizedStatus =
    (reading.status as string) === 'pending_approval'
      ? 'pending'
      : (reading.status as string) === 'approved'
        ? 'verified'
        : reading.status;
  const shouldFlagHighUsage =
    (baseNormalizedStatus === 'pending' || baseNormalizedStatus === 'flagged_abnormal') &&
    (m3 >= 20 || hasConditionAlert);
  const resolvedUnbilledStatus = shouldFlagHighUsage ? 'flagged_abnormal' : baseNormalizedStatus;
  const resolvedAnomalyReason = shouldFlagHighUsage
    ? reading.anomalyReason || 'High Usage / Condition Alert — Verify'
    : reading.anomalyReason;

  const isPendingUnissuedStatus =
    baseNormalizedStatus === 'PENDING_SYNC' ||
    baseNormalizedStatus === 'pending' ||
    baseNormalizedStatus === 'flagged_abnormal';
  const isIssuedOrPaid =
    !isPendingUnissuedStatus &&
    (isOfficialBillIssued(reading) ||
      reading.paymentStatus === 'paid' ||
      reading.paymentStatus === 'partial' ||
      (typeof reading.paidAmount === 'number' && reading.paidAmount > 0));

  if (reading.tariffBaselineSchema === OFFICIAL_TARIFF_BASELINE_SCHEMA) {
    const needsAnomalyUpgrade =
      shouldFlagHighUsage &&
      (reading.status !== 'flagged_abnormal' || !reading.isAnomaly || !reading.anomalyReason);

    if (isIssuedOrPaid && reading.status !== 'cancelled') {
      const assessment = getReadingTotalAssessment(
        { ...reading, consumption: m3 },
        (reading.classification as 'Residential' | 'Commercial') || 'Residential'
      );
      const rawPaid = Math.max(0, Math.round((Number(reading.paidAmount) || 0) * 100) / 100);
      const isZeroBalance = assessment.totalBeforeDue <= 0.01;
      const isCleared =
        reading.paymentStatus === 'paid' ||
        isZeroBalance ||
        assessment.totalBeforeDue - rawPaid <= 0.01;
      const nextPaid = isCleared
        ? isZeroBalance
          ? rawPaid
          : Math.max(rawPaid, assessment.totalBeforeDue)
        : rawPaid;
      const nextRem = isCleared
        ? 0
        : Math.max(0, Math.round((assessment.totalBeforeDue - nextPaid) * 100) / 100);
      const nextPayStatus = isCleared ? 'paid' : nextPaid > 0 ? 'partial' : reading.paymentStatus || 'unpaid';
      const nextDiscFlag = isCleared ? false : reading.isDisconnectionNoticeIssued;

      if (
        !needsAnomalyUpgrade &&
        reading.previousReading === prev &&
        reading.presentReading === curr &&
        reading.currentReading === curr &&
        reading.consumption === m3 &&
        (repairedBillingPeriod === undefined || reading.billingPeriod === repairedBillingPeriod) &&
        reading.billAmount === assessment.basicCharge &&
        reading.franchiseTax === assessment.franchiseTax &&
        reading.totalAmount === assessment.totalBeforeDue &&
        reading.penaltyAmount === assessment.penaltyAmount &&
        reading.amountAfterDueDate === assessment.amountAfterDueDate &&
        reading.remainingBalance === nextRem &&
        reading.paymentStatus === nextPayStatus &&
        reading.isDisconnectionNoticeIssued === nextDiscFlag &&
        (nextPaid === 0 || reading.paidAmount === nextPaid)
      ) {
        return reading;
      }

      return {
        ...reading,
        ...(repairedBillingPeriod ? { billingPeriod: repairedBillingPeriod } : {}),
        ...(resolvedDueDate && !reading.dueDate ? { dueDate: resolvedDueDate } : {}),
        previousReading: prev,
        presentReading: curr,
        currentReading: curr,
        consumption: m3,
        status: reading.status === 'cancelled' ? 'cancelled' : 'verified',
        isBillingIssued: true,
        billAmount: assessment.basicCharge,
        franchiseTax: assessment.franchiseTax,
        arrears: assessment.arrears,
        totalAmount: assessment.totalBeforeDue,
        penaltyAmount: assessment.penaltyAmount,
        amountAfterDueDate: assessment.amountAfterDueDate,
        ...(nextPaid > 0 ? { paidAmount: nextPaid } : {}),
        remainingBalance: nextRem,
        paymentStatus: nextPayStatus,
        ...(isCleared ? { isDisconnectionNoticeIssued: false } : {}),
      };
    }

    if (
      !needsAnomalyUpgrade &&
      reading.status === resolvedUnbilledStatus &&
      reading.previousReading === prev &&
      reading.presentReading === curr &&
      reading.currentReading === curr &&
      reading.consumption === m3
    ) {
      return reading;
    }
    return {
      ...reading,
      status: resolvedUnbilledStatus,
      ...(shouldFlagHighUsage
        ? { isAnomaly: true, anomalyReason: resolvedAnomalyReason }
        : {}),
      previousReading: prev,
      presentReading: curr,
      currentReading: curr,
      consumption: m3,
    };
  }

  const cls: 'Residential' | 'Commercial' =
    reading.classification === 'Commercial' || reading.classification === 'COMM'
      ? 'Commercial'
      : 'Residential';

  // Unbilled pending readings without billAmount yet (or PENDING_SYNC unissued readings)
  if (
    !isIssuedOrPaid &&
    (resolvedUnbilledStatus === 'pending' ||
      resolvedUnbilledStatus === 'flagged_abnormal' ||
      resolvedUnbilledStatus === 'PENDING_SYNC')
  ) {
    return {
      ...reading,
      status: resolvedUnbilledStatus,
      isBillingIssued: false,
      paymentStatus: 'unpaid',
      ...(shouldFlagHighUsage ? { isAnomaly: true, anomalyReason: resolvedAnomalyReason } : {}),
      previousReading: prev,
      presentReading: curr,
      currentReading: curr,
      consumption: m3,
      tariffBaselineSchema: OFFICIAL_TARIFF_BASELINE_SCHEMA,
    };
  }

  // Lock billAmount ONLY when bill is paid/partial or prior to active tariff effective date (and positive if consumption > 0)
  const activeCfg = getActiveTariffConfig();
  const useActiveTariff = shouldApplyActiveTariffToReading(reading, activeCfg);
  const hasLockedBill =
    !useActiveTariff &&
    typeof reading.billAmount === 'number' &&
    !Number.isNaN(reading.billAmount) &&
    (m3 > 0 ? reading.billAmount > 0 : reading.billAmount >= 0);

  const effectiveCfg = activeCfg;
  const basic = hasLockedBill
    ? Math.round(reading.billAmount! * 100) / 100
    : calculateWaterTariff(m3, cls, effectiveCfg);
  const fTax =
    basic <= 0
      ? 0
      : hasLockedBill && typeof reading.franchiseTax === 'number' && !Number.isNaN(reading.franchiseTax)
        ? Math.round(reading.franchiseTax * 100) / 100
        : calculateFranchiseTax(basic, effectiveCfg);
  const arr = Math.max(0, Math.round((Number(reading.arrears) || 0) * 100) / 100);
  const canonicalTotal = Math.round((basic + fTax + arr) * 100) / 100;
  const total =
    basic > 0 &&
    reading.paymentStatus === 'paid' &&
    typeof reading.totalAmount === 'number' &&
    !Number.isNaN(reading.totalAmount) &&
    reading.totalAmount > 0 &&
    !(fTax > 0 && Math.abs(reading.totalAmount - basic) < 0.015)
      ? Math.round(reading.totalAmount * 100) / 100
      : canonicalTotal;
  const pen =
    basic <= 0
      ? 0
      : hasLockedBill && typeof reading.penaltyAmount === 'number' && !Number.isNaN(reading.penaltyAmount)
        ? Math.round(reading.penaltyAmount * 100) / 100
        : calculateLatePenalty(basic, effectiveCfg);
  const afterDue = Math.round((total + pen) * 100) / 100;
  const rawPaid = Math.max(0, Math.round((Number(reading.paidAmount) || 0) * 100) / 100);
  const isZeroBalance = total <= 0.01;
  const isCleared =
    reading.paymentStatus === 'paid' || isZeroBalance || total - rawPaid <= 0.01;
  const effectivePaid = isCleared ? (isZeroBalance ? rawPaid : Math.max(rawPaid, total)) : rawPaid;
  const rem = isCleared ? 0 : Math.round(Math.max(0, total - effectivePaid) * 100) / 100;
  const nextPaymentStatus = isCleared
    ? 'paid'
    : effectivePaid > 0
      ? 'partial'
      : reading.paymentStatus || 'unpaid';

  return {
    ...reading,
    ...(repairedBillingPeriod ? { billingPeriod: repairedBillingPeriod } : {}),
    ...(isIssuedOrPaid && resolvedDueDate && !reading.dueDate ? { dueDate: resolvedDueDate } : {}),
    status: isIssuedOrPaid && reading.status !== 'cancelled' ? 'verified' : resolvedUnbilledStatus,
    ...(isIssuedOrPaid ? { isBillingIssued: true } : {}),
    ...(shouldFlagHighUsage && !isIssuedOrPaid
      ? { isAnomaly: true, anomalyReason: resolvedAnomalyReason }
      : {}),
    previousReading: prev,
    presentReading: curr,
    currentReading: curr,
    consumption: m3,
    billAmount: basic,
    franchiseTax: fTax,
    arrears: arr,
    totalAmount: total,
    penaltyAmount: pen,
    amountAfterDueDate: afterDue,
    ...(effectivePaid > 0 ? { paidAmount: effectivePaid } : {}),
    remainingBalance: rem,
    paymentStatus: nextPaymentStatus,
    ...(isCleared ? { isDisconnectionNoticeIssued: false } : {}),
    tariffBaselineSchema: OFFICIAL_TARIFF_BASELINE_SCHEMA,
  };
}

/**
 * Computes complete official Tagoloan Water District Billing Notice assessment
 */
export function calculateOfficialBillingNotice(params: {
  accountNumber: string;
  customerName: string;
  address: string;
  addressZone?: string;
  billingMonth?: string;
  dueDate?: string;
  classification?: 'Residential' | 'Commercial' | 'RES' | 'COMM';
  meterBrand?: string;
  meterNumber?: string;
  sequenceNo?: string | number;
  meterReader?: string;
  previousReading: number;
  presentReading: number;
  arrears?: number;
  readingDate?: string;
}): OfficialBillingNoticeData {
  const odo = computeOdometerConsumption(params.previousReading, params.presentReading);
  const previousReading = odo.previousReading;
  const presentReading = odo.currentReading;
  const usage = odo.consumption;
  const classification = params.classification || 'Residential';

  const billAmount = calculateWaterTariff(usage, classification);
  const franchiseTax = calculateFranchiseTax(billAmount);
  const arrears = Math.max(0, Number(params.arrears) || 0);
  const totalAmount = Math.round((billAmount + franchiseTax + arrears) * 100) / 100;
  const penaltyAmount = calculateLatePenalty(billAmount);
  const amountAfterDueDate = Math.round((totalAmount + penaltyAmount) * 100) / 100;

  const dueDate = params.dueDate || 'December 12, 2024';
  const isOverdue = false;

  return {
    accountNumber: params.accountNumber,
    customerName: params.customerName,
    address: params.address,
    addressZone: params.addressZone,
    billingMonth: params.billingMonth || 'October 2024',
    dueDate,
    classification,
    meterBrand: params.meterBrand || 'EVER',
    meterNumber: params.meterNumber || '150307143',
    sequenceNo: params.sequenceNo || '135',
    meterReader: params.meterReader || 'MARCO POLO',
    previousReading,
    presentReading,
    usage,
    billAmount,
    franchiseTax,
    arrears,
    totalAmount,
    penaltyAmount,
    amountAfterDueDate,
    isOverdue,
    readingDate: params.readingDate || new Date().toISOString().split('T')[0],
  };
}

/**
 * Returns itemized tier calculation breakdown for transparency & explanation
 */
export function getTariffBreakdown(
  usage: number,
  classification: 'Residential' | 'Commercial' | 'RES' | 'COMM' = 'Residential',
  customTariff?: WaterTariffConfig
) {
  const consumption = Math.max(0, Number(usage) || 0);
  const isComm = classification === 'Commercial' || classification === 'COMM';
  const tariff = customTariff ? sanitizeWaterTariffConfig(customTariff) : getActiveTariffConfig();
  const blockCfg = isComm ? tariff.commercial : tariff.residential;
  const tiers: TariffTierBreakdown[] = [];

  const baseMinCharge = blockCfg.baseMinCharge;
  const tier1Rate = blockCfg.tier1_rate;
  const tier2Rate = blockCfg.tier2_rate;
  const tier3Rate = blockCfg.tier3_rate;
  const tier4Rate = blockCfg.tier4_rate;
  const tier5Rate = blockCfg.tier5_rate;

  // Zero consumption incurs ₱0.00 — no baseline minimum charge, tax, or penalty calculations
  if (consumption <= 0) {
    return {
      consumption: 0,
      classification: isComm ? 'Commercial' : 'Residential',
      ratePerM3: tier1Rate,
      baseFixedCharge: 0,
      totalBill: 0,
      franchiseTax: 0,
      latePenalty: 0,
      tiers: [],
      explanation: `Tagoloan Water District ${isComm ? 'COMM' : 'RES'} Tariff (${tariff.resolutionNumber}): 0 m³ consumption logged — ₱0.00 water charge (no minimum baseline charge, franchise tax, or penalty applied).`,
    };
  }

  const v0 = Math.min(consumption, 10);
  tiers.push({
    tierNumber: 1,
    name: 'Minimum Charge (1 – 10 m³)',
    range: '1 – 10 m³',
    volumeUsed: v0,
    ratePerM3: baseMinCharge,
    isFixed: true,
    subtotal: Math.round(baseMinCharge * 100) / 100,
    isActive: true,
  });

  if (consumption > 10) {
    const v1 = Math.min(consumption - 10, 10);
    tiers.push({
      tierNumber: 2,
      name: 'Tier 2 (11 – 20 m³)',
      range: '11 – 20 m³',
      volumeUsed: v1,
      ratePerM3: tier1Rate,
      isFixed: false,
      subtotal: Math.round(v1 * tier1Rate * 100) / 100,
      isActive: true,
    });
  }

  if (consumption > 20) {
    const v2 = Math.min(consumption - 20, 10);
    tiers.push({
      tierNumber: 3,
      name: 'Tier 3 (21 – 30 m³)',
      range: '21 – 30 m³',
      volumeUsed: v2,
      ratePerM3: tier2Rate,
      isFixed: false,
      subtotal: Math.round(v2 * tier2Rate * 100) / 100,
      isActive: true,
    });
  }

  if (consumption > 30) {
    const v3 = Math.min(consumption - 30, 10);
    tiers.push({
      tierNumber: 4,
      name: 'Tier 4 (31 – 40 m³)',
      range: '31 – 40 m³',
      volumeUsed: v3,
      ratePerM3: tier3Rate,
      isFixed: false,
      subtotal: Math.round(v3 * tier3Rate * 100) / 100,
      isActive: true,
    });
  }

  if (consumption > 40) {
    const v4 = Math.min(consumption - 40, 10);
    tiers.push({
      tierNumber: 5,
      name: 'Tier 5 (41 – 50 m³)',
      range: '41 – 50 m³',
      volumeUsed: v4,
      ratePerM3: tier4Rate,
      isFixed: false,
      subtotal: Math.round(v4 * tier4Rate * 100) / 100,
      isActive: true,
    });
  }

  if (consumption > 50) {
    const v5 = consumption - 50;
    tiers.push({
      tierNumber: 6,
      name: 'Tier 6 (51+ m³)',
      range: '51+ m³',
      volumeUsed: v5,
      ratePerM3: tier5Rate,
      isFixed: false,
      subtotal: Math.round(v5 * tier5Rate * 100) / 100,
      isActive: true,
    });
  }

  const billAmount = calculateWaterTariff(consumption, classification, tariff);
  const franchiseTax = calculateFranchiseTax(billAmount, tariff);
  const latePenalty = calculateLatePenalty(billAmount, tariff);

  return {
    consumption,
    classification: isComm ? 'Commercial' : 'Residential',
    ratePerM3: tier1Rate,
    baseFixedCharge: Math.round(baseMinCharge * 100) / 100,
    totalBill: billAmount,
    franchiseTax,
    latePenalty,
    tiers,
    explanation: `Tagoloan Water District ${isComm ? 'COMM' : 'RES'} Tariff (${tariff.resolutionNumber}): Minimum charge ₱${baseMinCharge.toFixed(2)} (1–10 m³)${consumption > 10 ? ` + excess ${consumption - 10} m³ progressive tiers` : ''} = ₱${billAmount.toFixed(2)} basic bill + ₱${franchiseTax.toFixed(2)} franchise tax (${(tariff.franchiseTaxRate * 100).toFixed(0)}%). Late penalty after due date: +₱${latePenalty.toFixed(2)} (${(tariff.latePaymentSurchargeRate * 100).toFixed(0)}%).`,
  };
}

/**
 * Determines whether a MeterReading has an official billing statement issued by Administration.
 */
export function isOfficialBillIssued(
  reading:
    | {
        status?: string;
        isBillingIssued?: boolean;
        billingIssuedAt?: string;
        invoiceNumber?: string;
        paymentStatus?: string;
        paidAmount?: number;
        orNumber?: string;
        billAmount?: number;
        dueDate?: string;
        previousReading?: number;
        presentReading?: number;
        currentReading?: number;
        consumption?: number;
      }
    | null
    | undefined
): boolean {
  if (!reading) return false;
  if (
    reading.status === 'cancelled' ||
    reading.status === 'pending' ||
    reading.status === 'pending_approval' ||
    reading.status === 'PENDING_SYNC' ||
    reading.status === 'flagged_abnormal'
  ) {
    return false;
  }
  if (
    reading.paymentStatus === 'paid' ||
    reading.paymentStatus === 'partial' ||
    (typeof reading.paidAmount === 'number' && reading.paidAmount > 0) ||
    Boolean(reading.orNumber) ||
    Boolean(reading.billingIssuedAt) ||
    Boolean(reading.invoiceNumber)
  ) {
    return true;
  }
  if (reading.status !== 'verified' && reading.status !== 'approved') return false;
  if (typeof reading.isBillingIssued === 'boolean') {
    return reading.isBillingIssued;
  }
  const odo = resolveReadingOdometer(reading);
  return (
    (typeof reading.billAmount === 'number' && reading.billAmount > 0) ||
    Boolean(reading.dueDate) ||
    odo.consumption > 0
  );
}

/**
 * Computes a clean formatted default due date (15 calendar days after reading/billing date).
 */
export function computeDefaultDueDate(referenceDate?: string): string {
  const base = referenceDate ? new Date(referenceDate) : new Date();
  const safeBase = Number.isNaN(base.getTime()) ? new Date() : base;
  const due = new Date(safeBase.getTime());
  due.setDate(due.getDate() + 15);
  return due.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
}

/**
 * Parses a date string robustly into a local Date (handling YYYY-MM-DD as local calendar date).
 */
function parseCalendarDate(value?: string | null): Date | null {
  if (!value) return null;
  const trimmed = String(value).trim();
  if (!trimmed) return null;
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(trimmed);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const monthIdx = Number(isoMatch[2]) - 1;
    const day = Number(isoMatch[3]);
    const d = new Date(year, monthIdx, day);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/**
 * Parses a calendar date string (e.g. "YYYY-MM-DD") to the end of that local calendar day (23:59:59.999)
 * so extension deadlines never expire early due to UTC midnight offsets.
 */
export function parseLocalDateEndOfDayMs(value?: string | null): number {
  const d = parseCalendarDate(value);
  if (!d) return 0;
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999).getTime();
}

/**
 * Authoritative extension check: requires explicit Admin approval (`extensionStatus === 'approved'`)
 * and a valid non-expired `extensionGrantedUntil` local calendar date.
 */
export function isConsumerExtensionActive(
  consumer?: { extensionStatus?: string; extensionGrantedUntil?: string } | null,
  referenceNowMs: number = Date.now()
): boolean {
  if (!consumer) return false;
  if (consumer.extensionStatus !== 'approved') return false;
  const deadlineMs = parseLocalDateEndOfDayMs(consumer.extensionGrantedUntil);
  return deadlineMs > 0 && deadlineMs >= referenceNowMs;
}

/**
 * Derives the official Billing Period label (e.g., "September 2026") independently from Billing Date (when issued),
 * anchored to the Due Date's billing cycle month (or Reading Date + 15 days).
 * Example: Reading Date Aug 25, 2026 -> Due Date Sep 9, 2026 -> Billing Period "September 2026".
 */
export function deriveBillingPeriodFromSchedule(
  readingDate?: string | null,
  dueDate?: string | null
): string {
  const parsedDue = parseCalendarDate(dueDate);
  if (parsedDue) {
    return parsedDue.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  }
  const parsedRead = parseCalendarDate(readingDate);
  if (parsedRead) {
    const cycleDue = new Date(parsedRead.getTime());
    cycleDue.setDate(cycleDue.getDate() + 15);
    return cycleDue.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  }
  return new Date().toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
}

/**
 * Repairs legacy records where billingPeriod defaulted to the generation month (e.g. "November 2026")
 * while both Reading Date and Due Date belong to an earlier cycle (e.g. Aug 25 / Sep 9, 2026).
 * Preserves intentionally extended bills whose billingPeriod matches their Reading Date month.
 */
export function repairMismatchedBillingPeriod(
  billingPeriod?: string | null,
  readingDate?: string | null,
  dueDate?: string | null
): string | undefined {
  const trimmedPeriod = String(billingPeriod || '').trim();
  const parsedDue = parseCalendarDate(dueDate);
  if (!parsedDue) return trimmedPeriod || undefined;

  const dueMonthLabel = parsedDue.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  if (!trimmedPeriod) return dueMonthLabel;

  const parsedRead = parseCalendarDate(readingDate);
  const readMonthLabel = parsedRead
    ? parsedRead.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
    : '';

  const periodMatchesDue = trimmedPeriod.toLowerCase() === dueMonthLabel.toLowerCase();
  const periodMatchesRead = Boolean(readMonthLabel && trimmedPeriod.toLowerCase() === readMonthLabel.toLowerCase());
  if (!periodMatchesDue && !periodMatchesRead) {
    return dueMonthLabel;
  }
  return trimmedPeriod;
}

/**
 * Normalizes any legacy/mixed-case consumer status string and `isDisconnected` flag
 * into a canonical Consumer['status'] value.
 */
export function normalizeConsumerStatus(
  status?: string | null,
  isDisconnected?: boolean
):
  | 'active'
  | 'inactive'
  | 'archived'
  | 'blocked'
  | 'pending_approval'
  | 'pending_installation'
  | 'installation_not_scheduled'
  | 'Disconnection Notice'
  | 'disconnected' {
  const raw = String(status || '').trim().toLowerCase();
  if (raw === 'disconnected' || (isDisconnected === true && raw !== 'active' && raw !== 'blocked' && raw !== 'archived')) {
    return 'disconnected';
  }
  if (raw === 'disconnection notice' || raw === 'disconnection_notice') {
    return 'Disconnection Notice';
  }
  if (raw === 'blocked') return 'blocked';
  if (raw === 'archived') return 'archived';
  if (raw === 'inactive') return 'inactive';
  if (raw === 'pending_approval') return 'pending_approval';
  if (raw === 'pending_installation') return 'pending_installation';
  if (raw === 'installation_not_scheduled') return 'installation_not_scheduled';
  return 'active';
}

/**
 * Derives a stable "YYYY-MM" billing month key for a reading so multiple readings
 * issued within the same billing month count as 1 monthly cycle instead of inflating Disconnection counts.
 */
export function getNormalizedBillingPeriodKey(reading: any): string {
  if (!reading) return '';
  const repaired = repairMismatchedBillingPeriod(
    reading.billingPeriod,
    reading.readingDate,
    reading.dueDate
  );
  const candidate = String(repaired || reading.billingPeriod || '').trim();
  if (candidate) {
    const ymMatch = /^(\d{4})-(\d{1,2})$/.exec(candidate);
    if (ymMatch) {
      return `${ymMatch[1]}-${ymMatch[2].padStart(2, '0')}`;
    }
    const monthYearParsed = Date.parse(`${candidate} 1`);
    if (!Number.isNaN(monthYearParsed)) {
      const d = new Date(monthYearParsed);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    }
  }
  const parsedDue = parseCalendarDate(reading.dueDate);
  if (parsedDue) {
    return `${parsedDue.getFullYear()}-${String(parsedDue.getMonth() + 1).padStart(2, '0')}`;
  }
  const parsedRead = parseCalendarDate(reading.readingDate || reading.billingIssuedAt);
  if (parsedRead) {
    const cycleDue = new Date(parsedRead.getTime());
    cycleDue.setDate(cycleDue.getDate() + 15);
    return `${cycleDue.getFullYear()}-${String(cycleDue.getMonth() + 1).padStart(2, '0')}`;
  }
  return String(reading.id || 'unknown');
}


/**
 * Parses a reading's authoritative due-date cutoff (end of calendar due date in local time).
 */
export function parseBillDueDateCutoffMs(reading: any): { dueDateObj: Date; dueCutoffMs: number } | null {
  if (!reading) return null;
  let dueDateObj = parseCalendarDate(reading.dueDate);
  if (!dueDateObj) {
    const readObj = parseCalendarDate(reading.readingDate);
    if (!readObj) return null;
    dueDateObj = new Date(readObj.getTime());
    dueDateObj.setDate(dueDateObj.getDate() + 15);
  }
  const endOfDay = new Date(
    dueDateObj.getFullYear(),
    dueDateObj.getMonth(),
    dueDateObj.getDate(),
    23,
    59,
    59,
    999
  );
  return { dueDateObj, dueCutoffMs: endOfDay.getTime() };
}

/**
 * Canonical single-source-of-truth settlement summary for any MeterReading.
 * Guarantees:
 * - Zero-balance bills (₱0.00 total amount due) are automatically cleared without requiring payment.
 * - Bills with positive arrears or water charges are never auto-cleared until paid.
 * - Overdue & unpaid-cycle flags strictly require genuine remaining balance > ₱0.01.
 */
export function getCanonicalBillSettlement(
  reading: any,
  fallbackClassification: 'Residential' | 'Commercial' | 'RES' | 'COMM' | string = 'Residential',
  referenceNowMs: number = Date.now()
) {
  const cls: 'Residential' | 'Commercial' =
    (reading?.classification || fallbackClassification) === 'Commercial' ||
    (reading?.classification || fallbackClassification) === 'COMM'
      ? 'Commercial'
      : 'Residential';

  if (!reading || reading.status === 'cancelled') {
    const cancelledGross = reading ? getReadingTotalAssessment(reading, cls).totalBeforeDue : 0;
    return {
      grossTotal: cancelledGross,
      basicCharge: 0,
      franchiseTax: 0,
      arrears: 0,
      penaltyAmount: 0,
      amountAfterDueDate: 0,
      paidAmount: 0,
      remainingBalance: 0,
      paymentStatus: 'unpaid' as const,
      isCleared: false,
      isPaid: false,
      isPartial: false,
      isUnpaid: false,
      isZeroBalance: cancelledGross <= 0.01,
      hasOutstandingBalance: false,
      isOverdue: false,
      daysOverdue: 0,
      dueDateObj: null as Date | null,
      qualifiesAsUnpaidCycle: false,
      qualifiesAsOverdueCycle: false,
    };
  }

  const assessment = getReadingTotalAssessment(reading, cls);
  const grossTotal = assessment.totalBeforeDue;
  const rawPaid = Math.max(0, Math.round((Number(reading.paidAmount) || 0) * 100) / 100);
  const isZeroBalance = grossTotal <= 0.01;
  const isCleared =
    reading.paymentStatus === 'paid' || isZeroBalance || grossTotal - rawPaid <= 0.01;
  const paidAmount = isCleared
    ? isZeroBalance
      ? rawPaid
      : Math.max(rawPaid, grossTotal)
    : rawPaid;
  const remainingBalance = isCleared
    ? 0
    : Math.max(0, Math.round((grossTotal - paidAmount) * 100) / 100);
  const hasOutstandingBalance = !isCleared && remainingBalance > 0.01;
  const isPartial =
    hasOutstandingBalance && (paidAmount > 0 || reading.paymentStatus === 'partial');
  const isUnpaid = hasOutstandingBalance && !isPartial;
  const paymentStatus: 'paid' | 'partial' | 'unpaid' = isCleared
    ? 'paid'
    : isPartial
      ? 'partial'
      : 'unpaid';

  const issued = isOfficialBillIssued(reading);
  const dueInfo = parseBillDueDateCutoffMs(reading);
  const isOverdue = Boolean(
    issued && hasOutstandingBalance && dueInfo && referenceNowMs > dueInfo.dueCutoffMs
  );
  const daysOverdue =
    isOverdue && dueInfo
      ? Math.max(1, Math.floor((referenceNowMs - dueInfo.dueCutoffMs) / (1000 * 60 * 60 * 24)) + 1)
      : 0;
  const qualifiesAsUnpaidCycle = Boolean(issued && isUnpaid && hasOutstandingBalance);
  const qualifiesAsOverdueCycle = Boolean(isOverdue && hasOutstandingBalance);

  return {
    grossTotal,
    basicCharge: assessment.basicCharge,
    franchiseTax: assessment.franchiseTax,
    arrears: assessment.arrears,
    penaltyAmount: assessment.penaltyAmount,
    amountAfterDueDate: assessment.amountAfterDueDate,
    paidAmount,
    remainingBalance,
    paymentStatus,
    isCleared,
    isPaid: isCleared,
    isPartial,
    isUnpaid,
    isZeroBalance,
    hasOutstandingBalance,
    isOverdue,
    daysOverdue,
    dueDateObj: dueInfo ? dueInfo.dueDateObj : null,
    qualifiesAsUnpaidCycle,
    qualifiesAsOverdueCycle,
  };
}

export interface CanonicalAccountDelinquencySummary<T = any> {
  issuedBills: T[];
  unpaidBills: T[];
  paidBills: T[];
  carryForwardBills: T[];
  partialBills: T[];
  unpaidFullBills: T[];
  overdueBills: T[];
  outstandingBalance: number;
  unpaidCycles: number;
  overdueCycles: number;
  maxDaysOverdue: number;
  oldestDueDate: string | null;
  hasPartialGoodwill: boolean;
  hasOverdueWarning: boolean;
  isGracePeriodNoticeEligible: boolean;
  isCriticalDisconnectionEligible: boolean;
}

/**
 * Single shared canonical account delinquency & balance evaluator across Consumer Portal,
 * Dynamic Due Alert, Overdue Banner, Grace Period Scanner, and Admin Account Summary.
 */
export function evaluateCanonicalAccountDelinquency<
  T extends {
    id?: string;
    status?: string;
    accountNumber?: string;
    meterNumber?: string;
    consumerName?: string;
    classification?: string;
    dueDate?: string;
    readingDate?: string;
    billingIssuedAt?: string;
    isDisconnectionNoticeIssued?: boolean;
  }
>(
  allReadings: T[],
  accountNumberOrConsumer:
    | string
    | { accountNumber?: string | null; meterNumber?: string | null; name?: string | null; consumerType?: string | null }
    | null
    | undefined,
  fallbackClassification: 'Residential' | 'Commercial' | string = 'Residential',
  referenceNowMs: number = Date.now()
): CanonicalAccountDelinquencySummary<T> {
  const accRaw =
    typeof accountNumberOrConsumer === 'string'
      ? accountNumberOrConsumer
      : accountNumberOrConsumer?.accountNumber;
  const meterRaw =
    typeof accountNumberOrConsumer === 'object' && accountNumberOrConsumer
      ? accountNumberOrConsumer.meterNumber
      : undefined;
  const consumerName =
    typeof accountNumberOrConsumer === 'object' && accountNumberOrConsumer
      ? accountNumberOrConsumer.name
      : undefined;
  const clsFallback =
    (typeof accountNumberOrConsumer === 'object' && accountNumberOrConsumer?.consumerType) ||
    fallbackClassification;

  const normAcc = String(accRaw || '').replace(/^#/, '').trim().toUpperCase();
  const normMeterRaw = String(meterRaw || '').trim().toUpperCase();
  const normMeter =
    normMeterRaw && !normMeterRaw.startsWith('PENDING') && normMeterRaw !== 'UNASSIGNED'
      ? normMeterRaw
      : '';
  const issuedBills = (Array.isArray(allReadings) ? allReadings : []).filter((r) => {
    if (!r || r.status === 'cancelled' || !isOfficialBillIssued(r as any)) return false;
    if (!normAcc && !normMeter) return true;
    const rAcc = String(r.accountNumber || '').replace(/^#/, '').trim().toUpperCase();
    const rMeter = String(r.meterNumber || '').trim().toUpperCase();
    if (normAcc && rAcc === normAcc) return true;
    if (normMeter && rMeter === normMeter) return true;
    if (!rAcc && r.consumerName && consumerName) {
      return String(r.consumerName).toLowerCase() === String(consumerName).toLowerCase();
    }
    return false;
  });

  // Compute non-overlapping incremental obligations so 0 m³ carried-arrears-only echo notices
  // never inflate unpaid/overdue cycle counts or trigger false 3-cycle Disconnection Notices.
  const combinedIncMap = new Map<string, AccountBillIncrementalBreakdown>();
  if (normAcc || normMeter) {
    const singleMap = computeAccountBillIncrementalMap(
      issuedBills,
      normAcc || normMeter,
      clsFallback,
      normMeter || undefined
    );
    singleMap.forEach((v, k) => combinedIncMap.set(k, v));
  } else {
    const accSet = new Set<string>();
    issuedBills.forEach((b) => {
      const bAcc = String(b.accountNumber || '').replace(/^#/, '').trim().toUpperCase();
      if (bAcc) accSet.add(bAcc);
    });
    accSet.forEach((accKey) => {
      const m = computeAccountBillIncrementalMap(issuedBills, accKey, clsFallback);
      m.forEach((v, k) => combinedIncMap.set(k, v));
    });
  }

  const paidBills: T[] = [];
  const unpaidBills: T[] = [];
  const carryForwardBills: T[] = [];
  const partialBills: T[] = [];
  const unpaidFullBills: T[] = [];
  const overdueBills: T[] = [];

  let maxDaysOverdue = 0;
  let oldestDueDate: string | null = null;
  let oldestDueTime = Infinity;
  const overdueCycleKeys = new Set<string>();
  let hasPartialGoodwill = false;

  for (const bill of issuedBills) {
    const st = getCanonicalBillSettlement(
      bill,
      (bill.classification as string) || clsFallback,
      referenceNowMs
    );
    if (!st.hasOutstandingBalance) {
      paidBills.push(bill);
      continue;
    }

    const inc = bill.id !== undefined ? combinedIncMap.get(String(bill.id)) : undefined;
    const hasIncrementalBalance = inc ? inc.incrementalRemaining > 0.01 : st.hasOutstandingBalance;
    if (!hasIncrementalBalance) {
      // Zero-consumption / carried-arrears-only statement whose balance already lives in an earlier bill
      carryForwardBills.push(bill);
      continue;
    }

    unpaidBills.push(bill);
    if (st.isPartial) {
      partialBills.push(bill);
      hasPartialGoodwill = true;
    } else {
      unpaidFullBills.push(bill);
    }

    if (st.isOverdue) {
      overdueBills.push(bill);
      if (st.qualifiesAsOverdueCycle) {
        overdueCycleKeys.add(getNormalizedBillingPeriodKey(bill));
      }
      if (st.daysOverdue > maxDaysOverdue) {
        maxDaysOverdue = st.daysOverdue;
      }
      if (st.dueDateObj && st.dueDateObj.getTime() < oldestDueTime) {
        oldestDueTime = st.dueDateObj.getTime();
        oldestDueDate = st.dueDateObj.toISOString().split('T')[0];
      }
    }
  }

  const overdueCycles = overdueCycleKeys.size;

  const outstandingBalance = computeAccountOutstandingBalance(
    issuedBills,
    normAcc || undefined,
    clsFallback,
    normMeter || undefined
  );

  const hasGenuineOutstanding = outstandingBalance > 0.01 && unpaidBills.length > 0;
  const hasOverdueWarning = hasGenuineOutstanding && overdueBills.length > 0;
  // Strict Disconnection Policy: Partial payments do NOT halt or clear Disconnection eligibility — full payment is required.
  const isGracePeriodNoticeEligible =
    outstandingBalance > 0.5 &&
    overdueBills.length > 0 &&
    (overdueCycles >= 2 || maxDaysOverdue >= 60);
  const isCriticalDisconnectionEligible =
    outstandingBalance > 0.5 &&
    overdueBills.length > 0 &&
    (overdueCycles >= 3 || maxDaysOverdue >= 90);

  return {
    issuedBills,
    unpaidBills,
    paidBills,
    carryForwardBills,
    partialBills,
    unpaidFullBills,
    overdueBills,
    outstandingBalance,
    unpaidCycles: unpaidFullBills.length,
    overdueCycles,
    maxDaysOverdue,
    oldestDueDate,
    hasPartialGoodwill,
    hasOverdueWarning,
    isGracePeriodNoticeEligible,
    isCriticalDisconnectionEligible,
  };
}

/**
 * Strict TWD Policy: Accounts with an active Disconnection Notice, physical disconnection,
 * or grace-period disconnection eligibility CANNOT settle via partial payment — full settlement is required.
 */
export function isAccountDisconnectionPartialLocked(
  consumer?: { status?: string | null } | null,
  delinquencySummary?: Pick<
    CanonicalAccountDelinquencySummary,
    'outstandingBalance' | 'isGracePeriodNoticeEligible' | 'isCriticalDisconnectionEligible'
  > | null
): boolean {
  const st = String(consumer?.status || '').trim().toLowerCase();
  if (
    st === 'disconnection notice' ||
    st === 'disconnection_notice' ||
    st === 'disconnected' ||
    st === 'blocked'
  ) {
    return true;
  }
  if (
    delinquencySummary &&
    delinquencySummary.outstandingBalance > 0.5 &&
    (delinquencySummary.isGracePeriodNoticeEligible || delinquencySummary.isCriticalDisconnectionEligible)
  ) {
    return true;
  }
  return false;
}

/**
 * Strips duplicate rolled-over `arrears` on newer cycle bills when prior issued cycle bills
 * for the same account ALREADY exist as separate rows in the ledger, preventing 2x double-counting
/**
 * Harmonizes multi-bill ledgers for accounts so that:
 * 1. Historical legacy bills remain intact as their own historical records.
 * 2. Unpaid balances from previous billing periods correctly carry forward into subsequent bills as 'Arrears'.
 * 3. Total amounts and remaining balances reconcile cleanly without data duplication or loss.
 */
/**
 * Canonical chronological ascending comparator for bills belonging to the same account.
 * Correctly orders same-day sequential readings by odometer progression (e.g. 0->15, 15->25, 25->35, 35->45)
 * and submission/issuance timestamps so carried arrears NEVER invert backwards.
 */
function compareAccountBillsChronologicalAsc(a: any, b: any): number {
  const bpKeyA = getNormalizedBillingPeriodKey(a);
  const bpKeyB = getNormalizedBillingPeriodKey(b);
  const validBpA = /^\d{4}-\d{2}$/.test(bpKeyA);
  const validBpB = /^\d{4}-\d{2}$/.test(bpKeyB);
  if (validBpA && validBpB && bpKeyA !== bpKeyB) {
    return bpKeyA.localeCompare(bpKeyB);
  }

  const dateA = new Date(a?.readingDate || a?.billingIssuedAt || a?.createdAt || 0).getTime() || 0;
  const dateB = new Date(b?.readingDate || b?.billingIssuedAt || b?.createdAt || 0).getTime() || 0;
  if (dateA !== dateB) return dateA - dateB;

  // For same-day readings on the same meter, order strictly by odometer chain (prev/curr ascending)
  const prevA = Number(a?.previousReading);
  const prevB = Number(b?.previousReading);
  const currA = Number(a?.currentReading ?? a?.presentReading);
  const currB = Number(b?.currentReading ?? b?.presentReading);
  if (Number.isFinite(currA) && Number.isFinite(currB) && currA !== currB) {
    // Check direct odometer chaining first (A's current === B's previous => A strictly precedes B)
    if (Number.isFinite(prevB) && currA === prevB) return -1;
    if (Number.isFinite(prevA) && currB === prevA) return 1;
    // Otherwise non-rollover ascending dial order
    if (Math.abs(currA - currB) < 50000) {
      return currA - currB;
    }
  }
  if (Number.isFinite(prevA) && Number.isFinite(prevB) && prevA !== prevB && Math.abs(prevA - prevB) < 50000) {
    return prevA - prevB;
  }

  const tsA = new Date(a?.submittedAt || a?.billingIssuedAt || a?.createdAt || 0).getTime() || 0;
  const tsB = new Date(b?.submittedAt || b?.billingIssuedAt || b?.createdAt || 0).getTime() || 0;
  if (tsA !== tsB) return tsA - tsB;

  return String(a?.id || '').localeCompare(String(b?.id || ''));
}

export function sanitizeMultiBillDuplicateArrears<T>(readings: T[]): T[] {
  if (!Array.isArray(readings) || readings.length <= 1) return readings;

  const issuedByAccount = new Map<string, any[]>();
  for (const r of readings as any[]) {
    if (!r || r.status === 'cancelled' || !isOfficialBillIssued(r)) continue;
    const acc = String(r.accountNumber || '').replace(/^#/, '').trim().toUpperCase();
    if (!acc) continue;
    const bucket = issuedByAccount.get(acc) || [];
    bucket.push(r);
    issuedByAccount.set(acc, bucket);
  }

  const activeTariff = getActiveTariffConfig();
  const adjustedById = new Map<string, T>();
  issuedByAccount.forEach((bucket) => {
    if (bucket.length <= 1) return;
    // Sort oldest -> newest using canonical date + odometer + timestamp order
    const chronological = [...bucket].sort(compareAccountBillsChronologicalAsc);

    // Precompute sum of later cycles' own gross charges (both stored and active) to detect & heal
    // legacy backwards-sorted phantom arrears accidentally stamped onto the oldest bill (i === 0)
    const laterStoredCycleSum = chronological.slice(1).reduce((acc, b) => {
      const bBasic = typeof b.billAmount === 'number' && !Number.isNaN(b.billAmount) ? b.billAmount : 0;
      const bTax = typeof b.franchiseTax === 'number' && !Number.isNaN(b.franchiseTax) ? b.franchiseTax : Math.round(bBasic * 0.02 * 100) / 100;
      return acc + Math.round((bBasic + bTax) * 100) / 100;
    }, 0);
    const laterActiveCycleSum = chronological.slice(1).reduce((acc, b) => {
      const bCls = b.classification === 'Commercial' || b.classification === 'COMM' ? 'Commercial' : 'Residential';
      const bBasic = getReadingEffectiveBillAmount(b as any, bCls);
      const bTax = calculateFranchiseTax(bBasic, activeTariff);
      return acc + Math.round((bBasic + bTax) * 100) / 100;
    }, 0);

    // Track cumulative carried forward arrears across bills
    for (let i = 0; i < chronological.length; i++) {
      const item = chronological[i];
      const cls =
        item.classification === 'Commercial' || item.classification === 'COMM'
          ? 'Commercial'
          : 'Residential';
      const assessment = getReadingTotalAssessment(item as any, cls);
      const basic = assessment.basicCharge;
      const fTax = assessment.franchiseTax;
      const pen = assessment.penaltyAmount;

      const paidSoFar = Math.max(0, Math.round((Number(item.paidAmount) || 0) * 100) / 100);

      // For bill i, compute unpaid balance from prior bills (0 .. i-1) plus any genuine pre-ledger opening excess
      let priorUnpaidArrears = 0;
      let priorOwnGrossSum = 0;
      if (i > 0) {
        for (let j = 0; j < i; j++) {
          const prior = adjustedById.get(String(chronological[j].id)) || chronological[j];
          const priorSettlement = getCanonicalBillSettlement(prior, prior.classification || cls);
          const priorOwnGross =
            j === 0
              ? Math.round((priorSettlement.basicCharge + priorSettlement.franchiseTax + priorSettlement.arrears) * 100) / 100
              : Math.round((priorSettlement.basicCharge + priorSettlement.franchiseTax) * 100) / 100;
          priorOwnGrossSum += priorOwnGross;
          if (!priorSettlement.isCleared && priorSettlement.remainingBalance > 0) {
            const priorCycle = Math.round((priorSettlement.basicCharge + priorSettlement.franchiseTax + (j === 0 ? priorSettlement.arrears : 0)) * 100) / 100;
            const priorCycleRem = Math.max(0, Math.round((priorCycle - priorSettlement.paidAmount) * 100) / 100);
            priorUnpaidArrears += priorCycleRem;
          }
        }
      }

      let rawRecordedArrears = Math.max(0, Math.round((Number(item.arrears) || 0) * 100) / 100);
      // Heal backwards-sort phantom arrears on the very first reading (e.g. dial 00000->00015 carrying the sum of later bills)
      if (i === 0 && rawRecordedArrears > 0 && item.paymentStatus !== 'paid' && paidSoFar <= 0) {
        const matchesLaterStored = laterStoredCycleSum > 0 && Math.abs(rawRecordedArrears - laterStoredCycleSum) < 0.05;
        const matchesLaterActive = laterActiveCycleSum > 0 && Math.abs(rawRecordedArrears - laterActiveCycleSum) < 0.05;
        const isFreshZeroDial = Number(item.previousReading) === 0;
        if (matchesLaterStored || matchesLaterActive || isFreshZeroDial) {
          rawRecordedArrears = 0;
        }
      }

      const excessOpeningArrears =
        i === 0
          ? rawRecordedArrears
          : Math.max(0, Math.round((rawRecordedArrears - priorOwnGrossSum) * 100) / 100);
      // Preserve locked paid snapshots verbatim; for unpaid/partial bills, dynamically sync carried arrears from prior unpaid cycles
      const isAlreadySettled = item.paymentStatus === 'paid';
      const effectiveArrears =
        i === 0
          ? rawRecordedArrears
          : isAlreadySettled
            ? rawRecordedArrears
            : Math.round((priorUnpaidArrears + (item.paymentStatus === 'partial' || paidSoFar > 0 ? excessOpeningArrears : 0)) * 100) / 100;

      const grossTotal = Math.round((basic + fTax + effectiveArrears) * 100) / 100;
      const isZeroBalance = grossTotal <= 0.01;
      const isNowCleared =
        isAlreadySettled || isZeroBalance || grossTotal - paidSoFar <= 0.01;
      const rem = isNowCleared ? 0 : Math.max(0, Math.round((grossTotal - paidSoFar) * 100) / 100);

      adjustedById.set(String(item.id), {
        ...item,
        arrears: effectiveArrears,
        billAmount: basic,
        franchiseTax: fTax,
        penaltyAmount: pen,
        totalAmount: grossTotal,
        amountAfterDueDate: Math.round((grossTotal + pen) * 100) / 100,
        paidAmount: isNowCleared ? (isZeroBalance ? paidSoFar : Math.max(paidSoFar, grossTotal)) : paidSoFar,
        remainingBalance: rem,
        paymentStatus: isNowCleared ? 'paid' : paidSoFar > 0 ? 'partial' : item.paymentStatus || 'unpaid',
        ...(isNowCleared ? { isDisconnectionNoticeIssued: false } : {}),
      } as T);
    }
  });

  if (adjustedById.size === 0) return readings;
  return readings.map((r: any) => (r && r.id && adjustedById.has(String(r.id)) ? adjustedById.get(String(r.id))! : r));
}

export interface AccountBillIncrementalBreakdown {
  ownCycleGross: number;
  paidCredited: number;
  incrementalRemaining: number;
}

/**
 * Computes per-bill non-overlapping incremental obligations & remaining balances for a single account
 * so multi-bill accounts NEVER double-count carried `arrears` and NEVER drop opening legacy `arrears`.
 */
export function computeAccountBillIncrementalMap(
  readings: any[],
  accountNumber: string,
  fallbackClassification: 'Residential' | 'Commercial' | string = 'Residential',
  meterNumber?: string | null
): Map<string, AccountBillIncrementalBreakdown> {
  const result = new Map<string, AccountBillIncrementalBreakdown>();
  if (!Array.isArray(readings) || (!accountNumber && !meterNumber)) return result;
  const cleanTargetAcc = String(accountNumber || '').replace(/^#/, '').trim().toUpperCase();
  const cleanTargetMeterRaw = String(meterNumber || '').trim().toUpperCase();
  const cleanTargetMeter =
    cleanTargetMeterRaw && !cleanTargetMeterRaw.startsWith('PENDING') && cleanTargetMeterRaw !== 'UNASSIGNED'
      ? cleanTargetMeterRaw
      : '';
  if (!cleanTargetAcc && !cleanTargetMeter) return result;

  const chronological = readings
    .filter(r => {
      if (!r || r.status === 'cancelled' || !isOfficialBillIssued(r)) return false;
      const rAcc = String(r.accountNumber || '').replace(/^#/, '').trim().toUpperCase();
      const rMeter = String(r.meterNumber || '').trim().toUpperCase();
      return (
        (cleanTargetAcc && rAcc === cleanTargetAcc) ||
        (cleanTargetMeter && rMeter === cleanTargetMeter)
      );
    })
    .sort(compareAccountBillsChronologicalAsc);

  if (chronological.length === 0) return result;

  // Detect backwards-sort phantom opening arrears on bill 0 (e.g. dial 00000->00015 carrying sum of later cycles)
  const laterStoredSum = chronological.slice(1).reduce((acc, b) => {
    const bBasic = typeof b.billAmount === 'number' && !Number.isNaN(b.billAmount) ? b.billAmount : 0;
    const bTax = typeof b.franchiseTax === 'number' && !Number.isNaN(b.franchiseTax) ? b.franchiseTax : Math.round(bBasic * 0.02 * 100) / 100;
    return acc + Math.round((bBasic + bTax) * 100) / 100;
  }, 0);

  const items = chronological.map((bill, idx) => {
    const st = getCanonicalBillSettlement(bill, bill.classification || fallbackClassification);
    const cycleBase = Math.round((st.basicCharge + st.franchiseTax) * 100) / 100;
    const rawRecordedPaid = Math.max(0, Math.round((Number(bill.paidAmount) || 0) * 100) / 100);
    let safeRawArrears = st.arrears;
    if (idx === 0 && safeRawArrears > 0 && !st.isCleared && rawRecordedPaid <= 0) {
      const matchesLaterStored = laterStoredSum > 0 && Math.abs(safeRawArrears - laterStoredSum) < 0.05;
      if (matchesLaterStored || Number(bill.previousReading) === 0) {
        safeRawArrears = 0;
      }
    }
    return {
      id: String(bill.id || idx),
      st,
      cycleBase,
      rawArrears: safeRawArrears,
      ownGross: 0,
      remaining: 0,
      rawRecordedPaid,
    };
  });

  let cumulativeOwnGross = 0;
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const excessOpening =
      i === 0 ? it.rawArrears : Math.max(0, Math.round((it.rawArrears - cumulativeOwnGross) * 100) / 100);
    it.ownGross = Math.round((it.cycleBase + excessOpening) * 100) / 100;
    cumulativeOwnGross = Math.round((cumulativeOwnGross + it.ownGross) * 100) / 100;
  }

  // Credit each bill's recorded payments against its own incremental obligation.
  // Excess paid amount above a bill's own cycle charge can ONLY absorb prior unpaid bills (0 <= j < i),
  // and cleared bills without an explicit paidAmount never fabricate phantom overflow against other unpaid bills.
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    let overflow = 0;
    if (it.st.isCleared) {
      it.remaining = 0;
      if (it.rawRecordedPaid > it.ownGross + 0.009) {
        overflow = Math.round((it.rawRecordedPaid - it.ownGross) * 100) / 100;
      }
    } else if (it.rawRecordedPaid >= it.ownGross) {
      it.remaining = 0;
      overflow = Math.round((it.rawRecordedPaid - it.ownGross) * 100) / 100;
    } else {
      it.remaining = Math.max(0, Math.round((it.ownGross - it.rawRecordedPaid) * 100) / 100);
    }

    if (overflow > 0.009) {
      for (let j = 0; j < i && overflow > 0.009; j++) {
        const prior = items[j];
        if (prior.remaining <= 0) continue;
        const absorb = Math.min(prior.remaining, overflow);
        prior.remaining = Math.max(0, Math.round((prior.remaining - absorb) * 100) / 100);
        overflow = Math.max(0, Math.round((overflow - absorb) * 100) / 100);
      }
    }
  }

  for (const it of items) {
    const rem = it.remaining <= 0.01 ? 0 : it.remaining;
    const paidCredited = Math.max(0, Math.round((it.ownGross - rem) * 100) / 100);
    result.set(it.id, {
      ownCycleGross: it.ownGross,
      paidCredited,
      incrementalRemaining: rem,
    });
  }

  return result;
}

/**
 * Computes exact total unsettled balance across an account's bills without double-counting carried arrears
 * and without dropping opening pre-ledger arrears.
 */
export function computeAccountOutstandingBalance(
  readings: any[],
  accountNumber?: string | null,
  fallbackClassification: 'Residential' | 'Commercial' | string = 'Residential',
  meterNumber?: string | null
): number {
  if (!Array.isArray(readings) || readings.length === 0) return 0;
  const cleanTargetAcc = accountNumber
    ? String(accountNumber).replace(/^#/, '').trim().toUpperCase()
    : '';
  const cleanTargetMeterRaw = meterNumber ? String(meterNumber).trim().toUpperCase() : '';
  const cleanTargetMeter =
    cleanTargetMeterRaw && !cleanTargetMeterRaw.startsWith('PENDING') && cleanTargetMeterRaw !== 'UNASSIGNED'
      ? cleanTargetMeterRaw
      : '';

  const validBills = readings.filter(r => {
    if (!r || r.status === 'cancelled' || !isOfficialBillIssued(r)) return false;
    if (cleanTargetAcc || cleanTargetMeter) {
      const rAcc = String(r.accountNumber || '').replace(/^#/, '').trim().toUpperCase();
      const rMeter = String(r.meterNumber || '').trim().toUpperCase();
      if (
        !(cleanTargetAcc && rAcc === cleanTargetAcc) &&
        !(cleanTargetMeter && rMeter === cleanTargetMeter)
      ) {
        return false;
      }
    }
    return true;
  });

  if (validBills.length === 0) return 0;

  if (cleanTargetAcc || cleanTargetMeter) {
    const breakdownMap = computeAccountBillIncrementalMap(
      validBills,
      cleanTargetAcc,
      fallbackClassification,
      cleanTargetMeter || undefined
    );
    let total = 0;
    breakdownMap.forEach((v) => {
      total += v.incrementalRemaining;
    });
    return Math.round(total * 100) / 100;
  }

  const byAccount = new Map<string, any[]>();
  for (const b of validBills) {
    const acc = String(b.accountNumber || '').replace(/^#/, '').trim().toUpperCase();
    if (!acc) continue;
    const bucket = byAccount.get(acc) || [];
    bucket.push(b);
    byAccount.set(acc, bucket);
  }

  let grandTotal = 0;
  byAccount.forEach((bills, acc) => {
    grandTotal += computeAccountOutstandingBalance(bills, acc, fallbackClassification);
  });
  return Math.round(grandTotal * 100) / 100;
}

/**
 * Computes official historical arrears for an account strictly prior to a target reading / cycle,
 * without double-counting previously carried arrears.
 */
export function computeHistoricalArrearsForReading(
  allReadings: any[],
  accountNumber?: string | null,
  targetReadingDateOrPeriod?: string | null,
  targetReadingId?: string | null,
  fallbackClassification: 'Residential' | 'Commercial' | string = 'Residential'
): number {
  if (!Array.isArray(allReadings) || allReadings.length === 0 || !accountNumber) return 0;
  const cleanTargetAcc = String(accountNumber).replace(/^#/, '').trim().toUpperCase();

  let targetTime = Infinity;
  if (targetReadingDateOrPeriod) {
    const parsed = new Date(targetReadingDateOrPeriod).getTime();
    if (!isNaN(parsed)) {
      targetTime = parsed;
    } else {
      const monthParsed = Date.parse(targetReadingDateOrPeriod + ' 1');
      if (!isNaN(monthParsed)) targetTime = monthParsed;
    }
  }

  const targetRec = targetReadingId
    ? allReadings.find(r => r && String(r.id) === String(targetReadingId))
    : undefined;

  const priorBills = allReadings
    .filter(r => {
      if (!r || r.status === 'cancelled' || !isOfficialBillIssued(r)) return false;
      if (targetReadingId && String(r.id) === String(targetReadingId)) return false;
      const rAcc = String(r.accountNumber || '').replace(/^#/, '').trim().toUpperCase();
      if (rAcc !== cleanTargetAcc) return false;

      if (targetRec) {
        return compareAccountBillsChronologicalAsc(r, targetRec) < 0;
      }

      const rDate = r.readingDate || r.billingIssuedAt;
      const rTime = rDate ? new Date(rDate).getTime() : 0;
      if (targetTime !== Infinity && rTime && !isNaN(rTime) && rTime >= targetTime) {
        return false;
      }
      return true;
    });

  if (priorBills.length === 0) return 0;
  return computeAccountOutstandingBalance(priorBills, cleanTargetAcc, fallbackClassification);
}

export interface PaymentAllocationResult {
  allocations: Array<{
    readingId: string;
    allocatedAmount: number;
    newPaidAmount: number;
    newRemainingBalance: number;
    newPaymentStatus: 'paid' | 'partial';
  }>;
  totalAllocated: number;
  excessCash: number;
  updatedReadings: any[];
}

/**
 * Allocates a payment across an account's bills, oldest outstanding bill first, using non-overlapping
 * per-cycle obligations so carried arrears are NEVER double-charged, and refreshes carried arrears on
 * remaining unpaid newer bills cleanly.
 */
export function allocatePaymentOldestFirst(
  allReadings: any[],
  accountNumber: string,
  paymentAmount: number,
  paymentMeta: {
    orNumber?: string;
    paymentMethod?: string;
    cashierName?: string;
    paymentDate?: string;
  } = {}
): PaymentAllocationResult {
  const cleanTargetAcc = String(accountNumber).replace(/^#/, '').trim().toUpperCase();
  const nowIso = new Date().toISOString();
  const payDateStr = paymentMeta.paymentDate || nowIso.split('T')[0];
  const orNo = paymentMeta.orNumber || `OR-2026-${Math.floor(100000 + Math.random() * 900000)}`;

  const incrementalMap = computeAccountBillIncrementalMap(allReadings, cleanTargetAcc);

  const accountBills = allReadings
    .filter((r) => {
      if (!r || r.status === 'cancelled' || !isOfficialBillIssued(r)) return false;
      const rAcc = String(r.accountNumber || '').replace(/^#/, '').trim().toUpperCase();
      if (rAcc !== cleanTargetAcc) return false;
      const inc = incrementalMap.get(String(r.id));
      return Boolean(inc && inc.incrementalRemaining > 0.01);
    })
    .sort((a, b) => {
      const timeA = new Date(a.readingDate || a.billingIssuedAt || 0).getTime();
      const timeB = new Date(b.readingDate || b.billingIssuedAt || 0).getTime();
      if (timeA !== timeB) return timeA - timeB;
      return String(a.id || '').localeCompare(String(b.id || ''));
    });

  let remainingCash = Math.max(0, Math.round(paymentAmount * 100) / 100);
  const allocations: PaymentAllocationResult['allocations'] = [];
  const allocationMap = new Map<string, (typeof allocations)[0]>();

  for (const bill of accountBills) {
    if (remainingCash <= 0) break;
    const inc = incrementalMap.get(String(bill.id))!;
    const dueOnCycle = inc.incrementalRemaining;
    const allocAmount = Math.min(dueOnCycle, remainingCash);

    remainingCash = Math.max(0, Math.round((remainingCash - allocAmount) * 100) / 100);

    const newPaidOnCycle = Math.round((inc.paidCredited + allocAmount) * 100) / 100;
    const newRemOnCycle = Math.max(0, Math.round((inc.ownCycleGross - newPaidOnCycle) * 100) / 100);
    const newStatus: 'paid' | 'partial' = newRemOnCycle <= 0.01 ? 'paid' : 'partial';

    const allocRecord = {
      readingId: String(bill.id),
      allocatedAmount: allocAmount,
      newPaidAmount: newStatus === 'paid' ? inc.ownCycleGross : newPaidOnCycle,
      newRemainingBalance: newStatus === 'paid' ? 0 : newRemOnCycle,
      newPaymentStatus: newStatus,
    };
    allocations.push(allocRecord);
    allocationMap.set(String(bill.id), allocRecord);
  }

  const totalAllocated = Math.round((paymentAmount - remainingCash) * 100) / 100;

  const updatedRawReadings = allReadings.map((r) => {
    if (!r || !allocationMap.has(String(r.id))) return r;
    const alloc = allocationMap.get(String(r.id))!;
    const settlement = getCanonicalBillSettlement(r, r.classification);
    const inc = incrementalMap.get(String(r.id))!;
    const cycleOnlyGross = inc.ownCycleGross;
    const extraArrears = Math.max(0, Math.round((cycleOnlyGross - (settlement.basicCharge + settlement.franchiseTax)) * 100) / 100);
    return {
      ...r,
      status: 'verified',
      isBillingIssued: true,
      tariffBaselineSchema: OFFICIAL_TARIFF_BASELINE_SCHEMA,
      billAmount: settlement.basicCharge,
      franchiseTax: settlement.franchiseTax,
      arrears: extraArrears,
      totalAmount: cycleOnlyGross,
      paidAmount: alloc.newPaidAmount,
      remainingBalance: alloc.newRemainingBalance,
      paymentStatus: alloc.newPaymentStatus,
      paymentDate: payDateStr,
      paymentMethod: paymentMeta.paymentMethod || r.paymentMethod || 'Cash',
      orNumber: orNo,
      paymentReference: orNo,
      cashierName: paymentMeta.cashierName || r.cashierName || 'TWD Cashier',
      isDisconnectionNoticeIssued: false,
      penaltyAmount: alloc.newPaymentStatus === 'paid' ? 0 : r.penaltyAmount,
    };
  });

  // Refresh carried arrears & balances cleanly on any remaining unpaid newer bills of this account
  const updatedReadings = sanitizeMultiBillDuplicateArrears(updatedRawReadings);

  return {
    allocations,
    totalAllocated,
    excessCash: remainingCash,
    updatedReadings,
  };
}

/**
 * Verifies whether a reading snapshot contains authentic payment evidence (Official Receipt,
 * payment reference, payment date/method, cashier, transaction ID, or verified/approved receipt).
 * Prevents phantom corrupted `paymentStatus: "paid"` caches lacking proof from erasing unpaid balances.
 */
export function hasAuthenticPaymentProof(r: any): boolean {
  if (!r || typeof r !== 'object') return false;
  const str = (v: any) => (typeof v === 'string' ? v.trim() : '');
  return Boolean(
    str(r.orNumber) ||
      str(r.paymentReference) ||
      str(r.paymentDate) ||
      str(r.transactionId) ||
      str(r.paymentReceiptUrl) ||
      str(r.cashierName) ||
      str(r.paymentMethod) ||
      r.receiptStatus === 'approved' ||
      r.receiptStatus === 'verified'
  );
}

function isUnissuedPendingReadingSnapshot(s: any): boolean {
  if (!s || typeof s !== 'object') return false;
  const st = String(s.status || '').trim();
  const isPendingLike =
    st === 'PENDING_SYNC' ||
    st === 'pending' ||
    st === 'pending_approval' ||
    st === 'flagged_abnormal';
  return Boolean(
    isPendingLike &&
      !s.isBillingIssued &&
      !s.billingIssuedAt &&
      !s.invoiceNumber &&
      !hasAuthenticPaymentProof(s)
  );
}

function pickRicherMediaField(a?: string, b?: string): string | undefined {
  const sa = typeof a === 'string' ? a.trim() : '';
  const sb = typeof b === 'string' ? b.trim() : '';
  if (!sa && !sb) return undefined;
  const isRealA = Boolean(sa && sa !== '[image-cached-locally]');
  const isRealB = Boolean(sb && sb !== '[image-cached-locally]');
  if (isRealA !== isRealB) return isRealA ? sa : sb;
  if (sa.length !== sb.length) return sa.length > sb.length ? sa : sb;
  return sa >= sb ? sa : sb;
}

function scoreBilledSnapshotDeterministically(s: any): [number, number, number, number, number, number, string, string, string] {
  if (!s || typeof s !== 'object') return [0, 0, 0, 0, 0, 0, '', '', ''];
  const odo = computeOdometerConsumption(
    s.previousReading,
    s.currentReading ?? s.presentReading,
    s.consumption
  );
  const cls: 'Residential' | 'Commercial' =
    s.classification === 'Commercial' || s.classification === 'COMM' ? 'Commercial' : 'Residential';
  const expectedCfg =
    s.appliedTariffVersion !== undefined && Number(s.appliedTariffVersion) > 1
      ? getActiveTariffConfig()
      : DEFAULT_TARIFF_CONFIG;
  const officialBasic = calculateWaterTariff(odo.consumption, cls, expectedCfg);
  const hasProof = hasAuthenticPaymentProof(s) ? 1 : 0;
  const isBilled =
    s.isBillingIssued ||
    s.billingIssuedAt ||
    s.invoiceNumber ||
    hasProof ||
    (s.status === 'verified' && typeof s.billAmount === 'number' && Boolean(s.dueDate))
      ? 1
      : 0;
  const hasOfficialSchema = s.tariffBaselineSchema === OFFICIAL_TARIFF_BASELINE_SCHEMA;
  const matchesOfficialBasic =
    typeof s.billAmount === 'number' &&
    !Number.isNaN(s.billAmount) &&
    Math.abs(s.billAmount - officialBasic) < 0.02;
  const schemaTier =
    hasOfficialSchema && matchesOfficialBasic
      ? 3
      : matchesOfficialBasic
        ? 2
        : hasOfficialSchema
          ? 1
          : 0;
  const tariffVer = Number(s.appliedTariffVersion || 1);
  const billCents = Math.round((Number(s.billAmount) || 0) * 100);
  const totalCents = Math.round((Number(s.totalAmount) || 0) * 100);
  return [
    isBilled,
    hasProof,
    schemaTier,
    tariffVer,
    billCents,
    totalCents,
    String(s.invoiceNumber || ''),
    String(s.billingIssuedAt || ''),
    String(s.dueDate || ''),
  ];
}

function compareSnapshotTuplesDesc<T extends Array<number | string>>(a: T, b: T): number {
  for (let i = 0; i < a.length; i++) {
    const va = a[i];
    const vb = b[i];
    if (va === vb) continue;
    if (typeof va === 'number' && typeof vb === 'number') {
      return va > vb ? 1 : -1;
    }
    return String(va) > String(vb) ? 1 : -1;
  }
  return 0;
}

/**
 * Merges two snapshots of the same MeterReading (e.g. local vs server/Firestore) commutatively
 * without ever dropping 2% Franchise Tax, accepting phantom unverified payments, or ping-ponging values.
 */
export function mergeReadingRecordCanonical<T extends Record<string, any>>(prev: T | null | undefined, incoming: T): T {
  if (!prev) {
    const odo = computeOdometerConsumption(
      incoming.previousReading,
      incoming.currentReading ?? incoming.presentReading,
      incoming.consumption
    );
    return normalizeReadingToOfficialBaseline({
      ...incoming,
      previousReading: odo.previousReading,
      presentReading: odo.currentReading,
      currentReading: odo.currentReading,
      consumption: odo.consumption,
    } as any) as unknown as T;
  }

  const prevPendingUnissued = isUnissuedPendingReadingSnapshot(prev);
  const incPendingUnissued = isUnissuedPendingReadingSnapshot(incoming);
  const prevPhantomFromPending =
    prevPendingUnissued &&
    (Boolean(incoming.isBillingIssued) || incoming.paymentStatus === 'paid' || incoming.status === 'verified') &&
    !hasAuthenticPaymentProof(incoming) &&
    !incoming.invoiceNumber &&
    !incoming.billingIssuedAt;
  const incPhantomFromPending =
    incPendingUnissued &&
    (Boolean(prev.isBillingIssued) || prev.paymentStatus === 'paid' || prev.status === 'verified') &&
    !hasAuthenticPaymentProof(prev) &&
    !prev.invoiceNumber &&
    !prev.billingIssuedAt;
  const isPhantomPendingConflict = prevPhantomFromPending || incPhantomFromPending;

  if (isPhantomPendingConflict) {
    const pendingSide = prevPhantomFromPending ? prev : incoming;
    const otherSide = prevPhantomFromPending ? incoming : prev;
    const odoPending = computeOdometerConsumption(
      pendingSide.previousReading ?? otherSide.previousReading,
      pendingSide.currentReading ?? pendingSide.presentReading ?? otherSide.currentReading ?? otherSide.presentReading,
      pendingSide.consumption ?? otherSide.consumption
    );
    const cleanedPending = {
      ...otherSide,
      ...pendingSide,
      previousReading: odoPending.previousReading,
      presentReading: odoPending.currentReading,
      currentReading: odoPending.currentReading,
      consumption: odoPending.consumption,
      status: pendingSide.status || 'PENDING_SYNC',
      isBillingIssued: false,
      paymentStatus: 'unpaid',
      paidAmount: 0,
      billAmount: 0,
      franchiseTax: 0,
      arrears: 0,
      totalAmount: 0,
      remainingBalance: 0,
      isDisconnectionNoticeIssued: false,
      imageUrl: pickRicherMediaField(prev.imageUrl, incoming.imageUrl),
      meterImageUrl: pickRicherMediaField(prev.meterImageUrl, incoming.meterImageUrl),
    };
    return normalizeReadingToOfficialBaseline(cleanedPending as any) as unknown as T;
  }

  const prevPaidVal = Math.max(0, Math.round((Number(prev.paidAmount) || 0) * 100) / 100);
  const incPaidVal = Math.max(0, Math.round((Number(incoming.paidAmount) || 0) * 100) / 100);
  const maxPaid = Math.max(prevPaidVal, incPaidVal);
  const prevHasProof = hasAuthenticPaymentProof(prev);
  const incHasProof = hasAuthenticPaymentProof(incoming);

  const prevBilled = Boolean(
    prev.isBillingIssued ||
      prev.billingIssuedAt ||
      prev.invoiceNumber ||
      prevHasProof ||
      prev.paymentStatus === 'partial' ||
      (prev.paymentStatus === 'paid' && prevHasProof) ||
      (prev.status === 'verified' && typeof prev.billAmount === 'number' && Boolean(prev.dueDate))
  );
  const incBilled = Boolean(
    incoming.isBillingIssued ||
      incoming.billingIssuedAt ||
      incoming.invoiceNumber ||
      incHasProof ||
      incoming.paymentStatus === 'partial' ||
      (incoming.paymentStatus === 'paid' && incHasProof) ||
      (incoming.status === 'verified' && typeof incoming.billAmount === 'number' && Boolean(incoming.dueDate))
  );
  const mergedBillingIssued = prevBilled || incBilled;

  // Commutative billed snapshot selection: official baseline schema & canonical billAmount always beat legacy values
  const billedCmp = compareSnapshotTuplesDesc(
    scoreBilledSnapshotDeterministically(prev),
    scoreBilledSnapshotDeterministically(incoming)
  );
  const billedSource = billedCmp >= 0 ? prev : incoming;
  const fallbackBilled = billedSource === prev ? incoming : prev;

  // Commutative payment snapshot selection: verified payment proof & higher verified paidAmount always win
  const scorePayment = (s: any): [number, number, number, number, string, string] => [
    hasAuthenticPaymentProof(s) ? 1 : 0,
    s.paymentStatus === 'paid' && hasAuthenticPaymentProof(s) ? 2 : s.paymentStatus === 'partial' ? 1 : 0,
    Math.round((Number(s.paidAmount) || 0) * 100),
    s.receiptStatus === 'verified' || s.receiptStatus === 'approved' ? 1 : 0,
    String(s.orNumber || s.paymentReference || ''),
    String(s.paymentDate || ''),
  ];
  const payCmp = compareSnapshotTuplesDesc(scorePayment(prev), scorePayment(incoming));
  const paymentPrimary = payCmp >= 0 ? prev : incoming;
  const paymentSecondary = paymentPrimary === prev ? incoming : prev;

  const rawCurr =
    billedSource.currentReading ??
    billedSource.presentReading ??
    fallbackBilled.currentReading ??
    fallbackBilled.presentReading ??
    0;
  const candPrev = billedSource.previousReading ?? fallbackBilled.previousReading ?? 0;
  const odoMerged = computeOdometerConsumption(
    candPrev,
    rawCurr,
    billedSource.consumption ?? fallbackBilled.consumption
  );

  const cls: 'Residential' | 'Commercial' =
    (billedSource.classification || fallbackBilled.classification) === 'Commercial' ||
    (billedSource.classification || fallbackBilled.classification) === 'COMM'
      ? 'Commercial'
      : 'Residential';

  const mergedBillAmountRaw =
    typeof billedSource.billAmount === 'number' && !Number.isNaN(billedSource.billAmount) && billedSource.billAmount >= 0
      ? billedSource.billAmount
      : fallbackBilled.billAmount;
  const basicCharge =
    odoMerged.consumption <= 0
      ? 0
      : typeof mergedBillAmountRaw === 'number' && !Number.isNaN(mergedBillAmountRaw) && mergedBillAmountRaw > 0
        ? Math.round(mergedBillAmountRaw * 100) / 100
        : calculateWaterTariff(odoMerged.consumption, cls);

  const rawFTax = billedSource.franchiseTax ?? fallbackBilled.franchiseTax;
  const franchiseTax =
    basicCharge <= 0
      ? 0
      : typeof rawFTax === 'number' && !Number.isNaN(rawFTax) && rawFTax >= 0
        ? Math.round(rawFTax * 100) / 100
        : calculateFranchiseTax(basicCharge);

  const rawArrears = billedSource.arrears ?? fallbackBilled.arrears ?? 0;
  const arrears = Math.max(0, Math.round((Number(rawArrears) || 0) * 100) / 100);
  const canonicalGross = Math.round((basicCharge + franchiseTax + arrears) * 100) / 100;

  const candidateTotal = Number(billedSource.totalAmount ?? fallbackBilled.totalAmount ?? 0);
  const mergedTotalAmount =
    basicCharge > 0 &&
    candidateTotal > 0 &&
    !(franchiseTax > 0 && Math.abs(candidateTotal - basicCharge) < 0.015)
      ? Math.round(candidateTotal * 100) / 100
      : canonicalGross;

  const penaltyAmount =
    basicCharge <= 0
      ? 0
      : typeof (billedSource.penaltyAmount ?? fallbackBilled.penaltyAmount) === 'number'
        ? Math.round(Number(billedSource.penaltyAmount ?? fallbackBilled.penaltyAmount) * 100) / 100
        : calculateLatePenalty(basicCharge);
  const amountAfterDueDate = Math.round((mergedTotalAmount + penaltyAmount) * 100) / 100;

  const isZeroMerged = mergedTotalAmount <= 0.01;
  const bothClaimPaid = prev.paymentStatus === 'paid' && incoming.paymentStatus === 'paid';
  const prevClaimPaid = prev.paymentStatus === 'paid' || (prevPaidVal > 0 && mergedTotalAmount - prevPaidVal <= 0.01);
  const incClaimPaid = incoming.paymentStatus === 'paid' || (incPaidVal > 0 && mergedTotalAmount - incPaidVal <= 0.01);
  const verifiedPaidMax = Math.max(
    prevHasProof || prev.paymentStatus === 'partial' ? prevPaidVal : 0,
    incHasProof || incoming.paymentStatus === 'partial' ? incPaidVal : 0,
    bothClaimPaid ? maxPaid : 0
  );
  const isPaid =
    isZeroMerged ||
    bothClaimPaid ||
    (prevClaimPaid && prevHasProof) ||
    (incClaimPaid && incHasProof) ||
    (verifiedPaidMax > 0 && mergedTotalAmount - verifiedPaidMax <= 0.01);

  const effectivePaid = isPaid ? (isZeroMerged ? verifiedPaidMax : Math.max(verifiedPaidMax, mergedTotalAmount)) : verifiedPaidMax;
  const isPartial =
    !isPaid &&
    (effectivePaid > 0 || prev.paymentStatus === 'partial' || incoming.paymentStatus === 'partial');
  const computedRemaining = isPaid
    ? 0
    : Math.max(0, Math.round((mergedTotalAmount - effectivePaid) * 100) / 100);

  const pickField = <K extends string>(key: K) => billedSource[key] ?? fallbackBilled[key];
  const pickStr = (key: string) => billedSource[key] || fallbackBilled[key];
  const mergedReadingDate = pickStr('readingDate');
  const mergedDueDate = pickStr('dueDate');
  const mergedBillingPeriod =
    repairMismatchedBillingPeriod(pickStr('billingPeriod'), mergedReadingDate, mergedDueDate) ||
    pickStr('billingPeriod');

  const mergedRecord = {
    ...fallbackBilled,
    ...billedSource,
    classification: billedSource.classification || fallbackBilled.classification || cls,
    previousReading: odoMerged.previousReading,
    presentReading: odoMerged.currentReading,
    currentReading: odoMerged.currentReading,
    consumption: odoMerged.consumption,
    readingDate: mergedReadingDate,
    billingPeriod: mergedBillingPeriod,
    submittedAt: pickStr('submittedAt'),
    isBillingIssued: mergedBillingIssued ? true : Boolean(billedSource.isBillingIssued ?? fallbackBilled.isBillingIssued),
    billingIssuedAt: pickStr('billingIssuedAt'),
    billingIssuedBy: pickStr('billingIssuedBy'),
    invoiceNumber: pickStr('invoiceNumber'),
    dueDate: mergedDueDate,
    billAmount: basicCharge,
    franchiseTax,
    arrears,
    totalAmount: mergedTotalAmount,
    penaltyAmount,
    amountAfterDueDate,
    appliedTariffVersion: Math.max(Number(prev.appliedTariffVersion || 1), Number(incoming.appliedTariffVersion || 1)),
    tariffBaselineSchema: OFFICIAL_TARIFF_BASELINE_SCHEMA,
    status:
      prev.status === 'cancelled' || incoming.status === 'cancelled'
        ? 'cancelled'
        : mergedBillingIssued || prev.status === 'verified' || incoming.status === 'verified'
          ? 'verified'
          : pickField('status'),
    paymentStatus: isPaid ? 'paid' : isPartial ? 'partial' : 'unpaid',
    paidAmount: effectivePaid > 0 ? effectivePaid : 0,
    remainingBalance: computedRemaining,
    isDisconnectionNoticeIssued: isPaid
      ? false
      : Boolean(prev.isDisconnectionNoticeIssued || incoming.isDisconnectionNoticeIssued),
    orNumber: paymentPrimary.orNumber || paymentSecondary.orNumber,
    paymentReference: paymentPrimary.paymentReference || paymentSecondary.paymentReference,
    paymentDate: paymentPrimary.paymentDate || paymentSecondary.paymentDate,
    paymentMethod: paymentPrimary.paymentMethod || paymentSecondary.paymentMethod,
    cashierName: paymentPrimary.cashierName || paymentSecondary.cashierName,
    transactionId: paymentPrimary.transactionId || paymentSecondary.transactionId,
    paymentReceiptUrl: paymentPrimary.paymentReceiptUrl || paymentSecondary.paymentReceiptUrl,
    receiptUploadDate: paymentPrimary.receiptUploadDate || paymentSecondary.receiptUploadDate,
    receiptStatus: paymentPrimary.receiptStatus || paymentSecondary.receiptStatus,
    receiptNotes: paymentPrimary.receiptNotes || paymentSecondary.receiptNotes,
    imageUrl: pickRicherMediaField(prev.imageUrl, incoming.imageUrl),
    meterImageUrl: pickRicherMediaField(prev.meterImageUrl, incoming.meterImageUrl),
  };

  return normalizeReadingToOfficialBaseline(mergedRecord as any) as unknown as T;
}
