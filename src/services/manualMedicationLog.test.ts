import AsyncStorage from '@react-native-async-storage/async-storage';
import { loadMedicationLog, saveMedicationLog } from './manualMedicationLog';

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: { getItem: jest.fn(), setItem: jest.fn() }
}));

const getItem = jest.mocked(AsyncStorage.getItem);
const setItem = jest.mocked(AsyncStorage.setItem);

beforeEach(() => {
  jest.resetAllMocks();
});

test('saves and loads a self-reported entry under the account key', async () => {
  const entries = [{ name: 'Medicine A', dose: '5 mg', recordedAt: '2026-01-01T10:00:00.000Z' }];
  setItem.mockResolvedValue();
  await saveMedicationLog('parent-1', entries);
  expect(setItem).toHaveBeenCalledWith(
    '@kinguardian_parent-1_manual_medication_log',
    JSON.stringify(entries)
  );
  getItem.mockResolvedValue(JSON.stringify(entries));
  await expect(loadMedicationLog('parent-1')).resolves.toEqual(entries);
  expect(getItem).toHaveBeenCalledWith('@kinguardian_parent-1_manual_medication_log');
});

test('returns an empty log only when no stored value exists', async () => {
  getItem.mockResolvedValue(null);
  await expect(loadMedicationLog('parent-2')).resolves.toEqual([]);
  expect(getItem).toHaveBeenCalledWith('@kinguardian_parent-2_manual_medication_log');
});

test.each(['not json', '{}', '[{"name":"A","dose":"","recordedAt":"invalid"}]'])(
  'rejects invalid stored data without overwriting it',
  async (stored) => {
    getItem.mockResolvedValue(stored);
    await expect(loadMedicationLog('parent-1')).rejects.toThrow();
    expect(setItem).not.toHaveBeenCalled();
  }
);

test('propagates storage failures', async () => {
  getItem.mockRejectedValue(new Error('read failed'));
  await expect(loadMedicationLog('parent-1')).rejects.toThrow('read failed');
  setItem.mockRejectedValue(new Error('write failed'));
  await expect(saveMedicationLog('parent-1', [])).rejects.toThrow('write failed');
});
