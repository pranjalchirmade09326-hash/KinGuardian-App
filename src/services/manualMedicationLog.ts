import AsyncStorage from '@react-native-async-storage/async-storage';

export interface ManualMedicationEntry {
  name: string;
  dose: string;
  recordedAt: string;
}

const storageKey = (userId: string) => `@kinguardian_${userId}_manual_medication_log`;

export async function loadMedicationLog(userId: string): Promise<ManualMedicationEntry[]> {
  const stored = await AsyncStorage.getItem(storageKey(userId));
  if (stored === null) return [];
  const parsed: unknown = JSON.parse(stored);
  if (
    !Array.isArray(parsed) ||
    !parsed.every(
      (entry) =>
        entry !== null &&
        typeof entry === 'object' &&
        typeof entry.name === 'string' &&
        entry.name.trim().length > 0 &&
        typeof entry.dose === 'string' &&
        typeof entry.recordedAt === 'string' &&
        !Number.isNaN(Date.parse(entry.recordedAt))
    )
  ) {
    throw new Error('Invalid medication log');
  }
  return parsed;
}

export async function saveMedicationLog(
  userId: string,
  entries: ManualMedicationEntry[]
): Promise<void> {
  await AsyncStorage.setItem(storageKey(userId), JSON.stringify(entries));
  const latest = entries[0];
  if (latest && typeof fetch === 'function') {
    import('./api-client/client')
      .then(({ apiClient }) =>
        apiClient.medications.recordAdherence(userId, {
          medication_name: latest.name,
          dose: latest.dose,
          status: 'taken',
          confirmed_by: userId
        })
      )
      .catch(() => {});
  }
}
