/**
 * Official Five-Digit Mechanical Odometer Reading Utilities (00000 to 99999)
 * Tagoloan Water District — Physical Water Meter Dial Standard
 *
 * Mechanical water meters use a 5-digit odometer register from 00000 to 99999
 * (modulo 100000). When a dial passes 99999, it wraps cleanly back to 00000.
 */

export const ODOMETER_DIGITS = 5;
export const ODOMETER_MIN = 0;
export const ODOMETER_MAX = 99999;
export const ODOMETER_MODULO = 100000;

/**
 * Normalizes any raw meter dial index into a valid integer within [0, 99999].
 * Values >= 100000 wrap modulo 100000; negative/NaN/empty values normalize to 0.
 */
export function normalizeOdometerReading(value: unknown): number {
  if (value === undefined || value === null || value === '') return 0;
  const parsed = typeof value === 'string' ? Number(value.trim()) : Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) return 0;
  const intVal = Math.floor(parsed);
  return ((intVal % ODOMETER_MODULO) + ODOMETER_MODULO) % ODOMETER_MODULO;
}

/**
 * Formats any meter reading index as a zero-padded 5-digit odometer string ("00000" to "99999").
 */
export function formatOdometerReading(value: unknown): string {
  return String(normalizeOdometerReading(value)).padStart(ODOMETER_DIGITS, '0');
}

/**
 * Sanitizes live user typing in a 5-digit odometer input field (digits 0–9 only, max 5 chars).
 */
export function sanitizeOdometerInput(raw: string): string {
  return String(raw ?? '').replace(/\D/g, '').slice(0, ODOMETER_DIGITS);
}

/**
 * Pads a sanitized odometer input string to 5 digits ("00000"–"99999"), e.g. on blur.
 */
export function padOdometerInput(raw: string): string {
  const clean = sanitizeOdometerInput(raw);
  return clean ? clean.padStart(ODOMETER_DIGITS, '0') : '00000';
}

/**
 * Validates that a user-provided string represents a valid 1-to-5-digit odometer reading (00000–99999).
 */
export function isValidOdometerInput(raw: string): boolean {
  const trimmed = String(raw ?? '').trim();
  if (!/^\d{1,5}$/.test(trimmed)) return false;
  const num = Number(trimmed);
  return Number.isInteger(num) && num >= ODOMETER_MIN && num <= ODOMETER_MAX;
}

export interface OdometerConsumptionResult {
  previousReading: number;
  currentReading: number;
  consumption: number;
  rolledOver: boolean;
}

function hasNumericInput(value: unknown): boolean {
  if (value === undefined || value === null || value === '') return false;
  const parsed = typeof value === 'string' ? Number(value.trim()) : Number(value);
  return Number.isFinite(parsed);
}

/**
 * Computes volumetric water consumption (m³) between two 5-digit odometer dial indices,
 * supporting physical 5-digit dial wrap-around (99999 -> 00000) and cleanly repairing
 * partial records where one of (previous, current, consumption) is missing or zeroed out.
 *
 * Examples:
 * - Normal:            previous = 04377, current = 04393 => consumption = 16 m³, rolledOver = false
 * - Rollover:          previous = 99990, current = 00005 => consumption = 15 m³, rolledOver = true
 * - Missing previous:  previous = 0/empty, current = 00036, explicit = 15 => previous = 00021, current = 00036, consumption = 15 m³
 * - Missing current:   previous = 00021, current = empty, explicit = 15 => previous = 00021, current = 00036, consumption = 15 m³
 * - Missing consumes:  previous = 00021, current = 00036, explicit = 0/empty => previous = 00021, current = 00036, consumption = 15 m³
 */
export function computeOdometerConsumption(
  previous: unknown,
  current: unknown,
  explicitConsumption?: unknown
): OdometerConsumptionResult {
  const hasPrevInput = hasNumericInput(previous);
  const hasCurrInput = hasNumericInput(current);
  const hasExpInput = hasNumericInput(explicitConsumption);

  const prev = hasPrevInput ? normalizeOdometerReading(previous) : 0;
  const curr = hasCurrInput ? normalizeOdometerReading(current) : 0;
  const expVal = hasExpInput ? Math.round(Number(explicitConsumption)) : null;
  const validExp = expVal !== null && Number.isFinite(expVal) && expVal >= 0 ? expVal : null;

  // Case 1: Both dials missing, only explicit consumption exists
  if (!hasPrevInput && !hasCurrInput) {
    if (validExp !== null && validExp > 0) {
      return {
        previousReading: 0,
        currentReading: validExp % ODOMETER_MODULO,
        consumption: validExp,
        rolledOver: false,
      };
    }
    return {
      previousReading: 0,
      currentReading: 0,
      consumption: 0,
      rolledOver: false,
    };
  }

  // Case 2: Current dial omitted (or unrecorded 0 with non-rollover positive previous)
  const isUnrecordedCurrZero =
    !hasCurrInput ||
    (curr === 0 && prev > 0 && prev < 95000 && validExp !== null && validExp > 0 && validExp <= 50000);
  if (isUnrecordedCurrZero) {
    if (validExp !== null && validExp >= 0) {
      const derivedCurr = (prev + validExp) % ODOMETER_MODULO;
      return {
        previousReading: prev,
        currentReading: derivedCurr,
        consumption: validExp,
        rolledOver: derivedCurr < prev,
      };
    }
    // Current dial literally omitted and no consumption -> baseline only (no phantom 99999->00000 rollover)
    return {
      previousReading: prev,
      currentReading: prev,
      consumption: 0,
      rolledOver: false,
    };
  }

  // Case 3: Previous dial omitted OR defaulted to 0 while current > 0 and valid positive consumption < current
  // (e.g. previous=0/undefined, current=36, consumption=15 -> true previous is 21, never 00000 -> 00036 = 15)
  const isMissingOrZeroPrevWithConsistentExp =
    (!hasPrevInput && validExp !== null && validExp >= 0 && validExp <= 50000) ||
    (prev === 0 && curr > 0 && validExp !== null && validExp > 0 && validExp < curr);
  if (isMissingOrZeroPrevWithConsistentExp && validExp !== null) {
    const derivedPrev = (((curr - validExp) % ODOMETER_MODULO) + ODOMETER_MODULO) % ODOMETER_MODULO;
    return {
      previousReading: derivedPrev,
      currentReading: curr,
      consumption: validExp,
      rolledOver: curr < derivedPrev,
    };
  }

  // Case 4: Both previous and current are present -> always compute exact consumption (handles missing/0 consumption)
  const rolledOver = curr < prev;
  const computed = rolledOver ? ODOMETER_MODULO - prev + curr : curr - prev;

  if (validExp !== null && (prev + validExp) % ODOMETER_MODULO === curr) {
    return {
      previousReading: prev,
      currentReading: curr,
      consumption: validExp,
      rolledOver,
    };
  }

  return {
    previousReading: prev,
    currentReading: curr,
    consumption: computed,
    rolledOver,
  };
}

/**
 * Resolves the authoritative 5-digit odometer triplet (previousReading, presentReading/currentReading, consumption)
 * from any raw or partially-populated MeterReading record.
 * Guarantees presentReading/currentReading never collapse to 0 when the sibling field holds the true dial,
 * and guarantees (previousReading + consumption) % 100000 === currentReading.
 */
export function resolveReadingOdometer(
  reading?: {
    previousReading?: unknown;
    presentReading?: unknown;
    currentReading?: unknown;
    consumption?: unknown;
  } | null
): OdometerConsumptionResult & { presentReading: number } {
  if (!reading) {
    return {
      previousReading: 0,
      presentReading: 0,
      currentReading: 0,
      consumption: 0,
      rolledOver: false,
    };
  }

  const rawPres = reading.presentReading;
  const rawCurr = reading.currentReading;
  const presNum = hasNumericInput(rawPres) ? normalizeOdometerReading(rawPres) : null;
  const currNum = hasNumericInput(rawCurr) ? normalizeOdometerReading(rawCurr) : null;

  let resolvedDial: unknown = undefined;
  if (presNum !== null && presNum > 0) {
    resolvedDial = presNum;
  } else if (currNum !== null && currNum > 0) {
    resolvedDial = currNum;
  } else if (presNum !== null) {
    resolvedDial = presNum;
  } else if (currNum !== null) {
    resolvedDial = currNum;
  }

  const result = computeOdometerConsumption(
    reading.previousReading,
    resolvedDial,
    reading.consumption
  );

  return {
    ...result,
    presentReading: result.currentReading,
  };
}

/**
 * Detects whether a `current < previous` pair represents an accidental backward typo
 * (e.g. 04377 -> 00439 = 96,062 m³) rather than a genuine mechanical rollover near 99999 -> 00000.
 */
export function isImplausibleRollover(
  previous: unknown,
  current: unknown,
  maxPlausibleRolloverM3 = 5000
): boolean {
  const prev = normalizeOdometerReading(previous);
  const curr = normalizeOdometerReading(current);
  if (curr >= prev) return false;
  const wrappedConsumption = ODOMETER_MODULO - prev + curr;
  return wrappedConsumption > maxPlausibleRolloverM3;
}
