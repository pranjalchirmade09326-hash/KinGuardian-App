export const BP_LIMITS = {
  systolic: { min: 70, max: 250 },
  diastolic: { min: 40, max: 150 }
} as const;

export const GLUCOSE_LIMITS = {
  min: 30,
  max: 600
} as const;

export function validateBloodPressure(
  systolic: number,
  diastolic: number
): { valid: true } | { valid: false; error: string } {
  if (
    !Number.isFinite(systolic) ||
    !Number.isFinite(diastolic) ||
    !Number.isInteger(systolic) ||
    !Number.isInteger(diastolic)
  ) {
    return { valid: false, error: 'Please enter whole-number BP values (e.g. 120 / 80).' };
  }

  if (
    systolic < BP_LIMITS.systolic.min ||
    systolic > BP_LIMITS.systolic.max ||
    diastolic < BP_LIMITS.diastolic.min ||
    diastolic > BP_LIMITS.diastolic.max
  ) {
    return {
      valid: false,
      error: `Enter a realistic BP range (${BP_LIMITS.systolic.min}-${BP_LIMITS.systolic.max} / ${BP_LIMITS.diastolic.min}-${BP_LIMITS.diastolic.max} mmHg).`
    };
  }

  if (systolic <= diastolic) {
    return { valid: false, error: 'Systolic value must be higher than diastolic.' };
  }

  if (systolic - diastolic < 15) {
    return {
      valid: false,
      error: 'Difference between systolic and diastolic must be at least 15 mmHg.'
    };
  }

  return { valid: true };
}

export function validateGlucose(
  glucose: number
): { valid: true } | { valid: false; error: string } {
  if (!Number.isFinite(glucose) || !Number.isInteger(glucose)) {
    return { valid: false, error: 'Please enter a whole-number glucose value (e.g. 98).' };
  }

  if (glucose < GLUCOSE_LIMITS.min || glucose > GLUCOSE_LIMITS.max) {
    return {
      valid: false,
      error: `Enter a realistic glucose range (${GLUCOSE_LIMITS.min}-${GLUCOSE_LIMITS.max} mg/dL).`
    };
  }

  return { valid: true };
}
