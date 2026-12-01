export const MEDICAL_RECORD_TYPES = [
  'Diagnosis',
  'Lab Report',
  'Prescription',
  'Surgery',
  'Vaccination',
  'Hospital Visit'
] as const;

export type MedicalRecordType = (typeof MEDICAL_RECORD_TYPES)[number];

export interface MedicalDoctor {
  id: string;
  name: string;
  specialty: string;
  phone?: string;
}

export interface MedicalProfile {
  personId: string;
  bloodGroup: string;
  allergies: string[];
  conditions: string[];
  surgeries: string[];
  doctors: MedicalDoctor[];
  insuranceProvider: string;
  insurancePolicyNumber: string;
  notes: string;
}

export interface MedicalRecordInput {
  personId: string;
  type: MedicalRecordType;
  title: string;
  date: string;
  provider?: string;
  notes?: string;
}

export const MEDICAL_RECORD_CATEGORY = 'medical-records';

export const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'] as const;

export const createEmptyMedicalProfile = (
  personId: string,
  conditions: string[] = []
): MedicalProfile => ({
  personId,
  bloodGroup: '',
  allergies: [],
  conditions,
  surgeries: [],
  doctors: [],
  insuranceProvider: '',
  insurancePolicyNumber: '',
  notes: ''
});
