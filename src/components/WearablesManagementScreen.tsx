import React, { useState, useEffect, useContext } from 'react';
import { AppContext } from '../store/AppContext';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  Modal,
  Switch,
  Alert,
  ActivityIndicator
} from 'react-native';
import {
  ArrowLeft,
  Watch,
  Activity,
  Heart,
  Moon,
  ShieldCheck,
  RefreshCw,
  Unlink,
  ExternalLink,
  CheckCircle2,
  ChevronRight,
  Info,
  Lock,
  Battery,
  Flame
} from 'lucide-react-native';

export interface WearableDeviceItem {
  id: string;
  name: string;
  provider: 'apple_watch' | 'garmin' | 'fitbit' | 'oura' | 'health_connect' | 'whoop';
  model?: string;
  status: 'connected' | 'not_connected' | 'syncing' | 'error';
  lastSyncedText: string;
  batteryLevel?: number;
  permissions: {
    activity: boolean;
    sleep: boolean;
    heartRate: boolean;
    bloodOxygen: boolean;
    workouts: boolean;
  };
}

interface WearablesManagementScreenProps {
  personId?: string;
  subjectId?: string;
  parentName?: string;
  onBack: () => void;
}

export const WearablesManagementScreen: React.FC<WearablesManagementScreenProps> = ({
  personId: _personId = 'dad',
  subjectId,
  parentName = 'Parent',
  onBack
}) => {
  const context = useContext(AppContext);
  const [devices, setDevices] = useState<WearableDeviceItem[]>([
    {
      id: 'dev_apple_watch',
      name: 'Apple Watch',
      provider: 'apple_watch',
      model: 'Series 9 • 45mm',
      status: 'connected',
      lastSyncedText: 'Last synced 8 minutes ago',
      batteryLevel: 92,
      permissions: {
        activity: true,
        sleep: true,
        heartRate: true,
        bloodOxygen: true,
        workouts: true
      }
    },
    {
      id: 'dev_garmin',
      name: 'Garmin',
      provider: 'garmin',
      model: 'Venu 3 • Slate Black',
      status: 'connected',
      lastSyncedText: 'Last synced today, 10:45 AM',
      batteryLevel: 78,
      permissions: {
        activity: true,
        sleep: true,
        heartRate: true,
        bloodOxygen: false,
        workouts: true
      }
    },
    {
      id: 'dev_fitbit',
      name: 'Fitbit',
      provider: 'fitbit',
      model: 'Charge 6',
      status: 'not_connected',
      lastSyncedText: 'Not connected',
      permissions: {
        activity: false,
        sleep: false,
        heartRate: false,
        bloodOxygen: false,
        workouts: false
      }
    },
    {
      id: 'dev_oura',
      name: 'Oura Ring',
      provider: 'oura',
      model: 'Gen 3 Horizon',
      status: 'not_connected',
      lastSyncedText: 'Not connected',
      permissions: {
        activity: false,
        sleep: false,
        heartRate: false,
        bloodOxygen: false,
        workouts: false
      }
    }
  ]);

  const [selectedDeviceForPerms, setSelectedDeviceForPerms] = useState<WearableDeviceItem | null>(
    null
  );
  const [connectModalDevice, setConnectModalDevice] = useState<WearableDeviceItem | null>(null);
  const [isConnecting, setIsConnecting] = useState(false);
  const [syncingDeviceId, setSyncingDeviceId] = useState<string | null>(null);
  const [staleIssue, setStaleIssue] = useState(false);
  const [staleHours, setStaleHours] = useState<number>(14);
  const [normalizedActivity, setNormalizedActivity] = useState<{
    steps: number;
    activeMinutes: number;
    heartRateBpm: number;
    sleepHours: number;
    provider: string;
    contributingSources?: string[];
  } | null>(null);

  useEffect(() => {
    if (!subjectId || !/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(subjectId)) return;
    import('../services/api-client/client')
      .then(({ apiClient }) => apiClient.subjects.getWearableLatest(subjectId))
      .then((res) => {
        if (res?.is_stale) {
          setStaleIssue(true);
          if (typeof res.stale_hours === 'number') setStaleHours(res.stale_hours);
        }
      })
      .catch(() => {});
    import('../services/WearableDataGateway')
      .then(({ WearableDataGateway }) => WearableDataGateway.getRecentActivity(subjectId))
      .then((list) => {
        if (list.length > 0) {
          setNormalizedActivity(list[0]);
        }
      })
      .catch(() => {});
  }, [subjectId]);

  const handleSimulateStaleSync = async () => {
    setStaleIssue(true);
    setStaleHours(14);
    setDevices((prev) =>
      prev.map((d, idx) =>
        idx === 0
          ? { ...d, status: 'error', lastSyncedText: 'Last synced 14 hours ago (Stale)' }
          : d
      )
    );
    if (subjectId && /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(subjectId)) {
      const { apiClient } = await import('../services/api-client/client');
      await apiClient.subjects.checkWearableStale(subjectId, true).catch(() => {});
    }
  };

  // ACTION 1: Connect / Reconnect Flow
  const handleInitiateConnect = (device: WearableDeviceItem) => {
    setConnectModalDevice(device);
  };

  const handleConfirmOAuthConnect = async (device: WearableDeviceItem) => {
    setIsConnecting(true);
    if (subjectId && /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(subjectId)) {
      const { apiClient } = await import('../services/api-client/client');
      await apiClient.subjects
        .connectWearable(subjectId, {
          provider: device.provider,
          scopes: ['activity', 'sleep', 'heart_rate']
        })
        .catch(() => {});
    }
    setTimeout(() => {
      setDevices((prev) =>
        prev.map((d) =>
          d.id === device.id
            ? {
                ...d,
                status: 'connected',
                lastSyncedText: 'Last synced just now',
                batteryLevel: 100
              }
            : d
        )
      );
      setIsConnecting(false);
      setConnectModalDevice(null);
      Alert.alert(
        'Device Connected',
        `${device.name} is now connected via Open Wearables (last-sync active).`
      );
    }, 900);
  };

  // ACTION 2: Sync / Reconnect
  const handleSyncDevice = (deviceId: string) => {
    setSyncingDeviceId(deviceId);
    setTimeout(() => {
      setDevices((prev) =>
        prev.map((d) =>
          d.id === deviceId
            ? {
                ...d,
                lastSyncedText: 'Last synced just now',
                status: 'connected'
              }
            : d
        )
      );
      setSyncingDeviceId(null);
    }, 1000);
  };

  // ACTION 3: Disconnect Device
  const handleDisconnectDevice = (device: WearableDeviceItem) => {
    Alert.alert(
      `Disconnect ${device.name}?`,
      `This will revoke the Open Wearables connection link. Historical health records in KinGuardian will be preserved, but new telemetry will pause.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Disconnect',
          style: 'destructive',
          onPress: async () => {
            if (subjectId && /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(subjectId)) {
              const { apiClient } = await import('../services/api-client/client');
              await apiClient.subjects
                .disconnectWearable(subjectId, device.provider)
                .catch(() => {});
            }
            setDevices((prev) =>
              prev.map((d) =>
                d.id === device.id
                  ? {
                      ...d,
                      status: 'not_connected',
                      lastSyncedText: 'Disconnected',
                      batteryLevel: undefined
                    }
                  : d
              )
            );
          }
        }
      ]
    );
  };

  // ACTION 4: Toggle Permissions
  const handleTogglePermission = (key: keyof WearableDeviceItem['permissions'], value: boolean) => {
    if (!selectedDeviceForPerms) return;
    const updatedPerms = {
      ...selectedDeviceForPerms.permissions,
      [key]: value
    };
    const updatedDev = {
      ...selectedDeviceForPerms,
      permissions: updatedPerms
    };
    setSelectedDeviceForPerms(updatedDev);
    setDevices((prev) => prev.map((d) => (d.id === updatedDev.id ? updatedDev : d)));
  };

  const connectedDevices = devices.filter((d) => d.status === 'connected');
  const availableDevices = devices.filter((d) => d.status !== 'connected');

  if (context?.hasConsentFor && !context.hasConsentFor('wearables')) {
    return (
      <View className="flex-1 bg-[#f8f9ff] p-6 justify-center items-center">
        <View className="bg-white rounded-2xl p-6 border border-red-100 items-center space-y-3 max-w-md w-full">
          <Lock size={28} color="#ff3b30" />
          <Text className="text-base font-bold text-neutral-900 text-center">
            Wearables Access Restricted
          </Text>
          <Text className="text-xs text-neutral-500 text-center leading-relaxed">
            {parentName} has revoked or expired your Wearable Telemetry consent scope.
          </Text>
          <TouchableOpacity
            onPress={onBack}
            className="bg-[#007aff] px-5 py-2.5 rounded-xl mt-1"
          >
            <Text className="text-white text-xs font-bold">Go Back</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  return (
    <ScrollView className="flex-1 bg-[#f8f9ff]">
      {staleIssue && (
        <View className="mx-5 mt-4 bg-amber-50 border border-amber-200 rounded-2xl p-4 space-y-1.5">
          <Text className="text-[10px] font-extrabold text-amber-800 uppercase tracking-wider">
            Data Availability Issue (Not a Health-Change Alert)
          </Text>
          <Text className="text-xs font-semibold text-amber-950 leading-relaxed">
            {parentName}'s wearable data is stale (last sync {staleHours}h ago). No health trend
            change detected — this is not a health alert.
          </Text>
        </View>
      )}
      {normalizedActivity && (
        <View className="mx-5 mt-3 bg-indigo-50/70 border border-indigo-200 rounded-2xl p-4 space-y-1">
          <Text className="text-[10px] font-extrabold text-[#2a14b4] uppercase tracking-wider">
            Normalized Activity (WearableDataGateway • Primary: {normalizedActivity.provider})
          </Text>
          <Text className="text-xs font-bold text-slate-800">
            {normalizedActivity.steps.toLocaleString()} steps • {normalizedActivity.activeMinutes}{' '}
            min active • {normalizedActivity.heartRateBpm} bpm • {normalizedActivity.sleepHours}h
            sleep
          </Text>
          <Text className="text-[10px] font-semibold text-indigo-700">
            Source provenance:{' '}
            {normalizedActivity.contributingSources?.join(', ') || normalizedActivity.provider} (no
            double counting)
          </Text>
        </View>
      )}
      <View className="px-5 pt-3">
        <TouchableOpacity
          onPress={handleSimulateStaleSync}
          className="bg-white border border-neutral-200 rounded-xl py-2 px-3 self-start"
        >
          <Text className="text-[11px] font-bold text-neutral-700">
            Check / Simulate Stale Sync (14h+)
          </Text>
        </TouchableOpacity>
      </View>
      {/* Top App Header */}
      <View className="bg-white border-b border-slate-200 px-5 pt-4 pb-4">
        {/* Navigation Breadcrumb Bar */}
        <View className="flex-row items-center gap-1.5 mb-2">
          <TouchableOpacity onPress={onBack} className="p-1 -ml-1">
            <ArrowLeft size={18} color="#2a14b4" />
          </TouchableOpacity>
          <Text className="text-[11px] font-bold text-slate-400">Parent</Text>
          <ChevronRight size={12} color="#94a3b8" />
          <Text className="text-[11px] font-bold text-slate-400">Health Sources</Text>
          <ChevronRight size={12} color="#94a3b8" />
          <Text className="text-[11px] font-black text-[#2a14b4] uppercase tracking-wider">
            Wearables
          </Text>
        </View>

        <View className="flex-row items-center justify-between">
          <View>
            <Text className="text-2xl font-black text-slate-900">Wearable Devices</Text>
            <Text className="text-xs text-slate-500 font-medium mt-0.5">
              Care Subject: <Text className="font-bold text-slate-800">{parentName}</Text>
            </Text>
          </View>
          <View className="bg-indigo-50 border border-indigo-100 rounded-full px-3 py-1.5 flex-row items-center gap-1.5">
            <ShieldCheck size={14} color="#2a14b4" />
            <Text className="text-[11px] font-black text-[#2a14b4]">Open Wearables</Text>
          </View>
        </View>
      </View>

      {/* Info Banner */}
      <View className="p-5 space-y-6">
        <View className="bg-gradient-to-r from-[#2a14b4] to-[#4338ca] bg-[#2a14b4] rounded-2xl p-4 shadow-sm flex-row items-center gap-3.5">
          <View className="w-10 h-10 rounded-xl bg-white/10 items-center justify-center">
            <Activity size={22} color="#ffffff" />
          </View>
          <View className="flex-1">
            <Text className="text-white text-xs font-black uppercase tracking-wider">
              Continuous Telemetry Ingestion
            </Text>
            <Text className="text-white/80 text-[11px] font-medium leading-relaxed mt-0.5">
              Biometrics flow from hardware into KinGuardian Guardian AI to detect mobility and
              recovery trends.
            </Text>
          </View>
        </View>

        {/* ========================================================================= */}
        {/* SECTION 1: CONNECTED DEVICES                                              */}
        {/* ========================================================================= */}
        <View className="space-y-3">
          <View className="flex-row items-center justify-between">
            <Text className="text-xs font-black text-slate-700 uppercase tracking-wider">
              Connected Devices ({connectedDevices.length})
            </Text>
            <Text className="text-[11px] text-emerald-600 font-bold flex-row items-center">
              ● All Systems Active
            </Text>
          </View>

          {connectedDevices.map((device) => {
            const isSyncing = syncingDeviceId === device.id;
            return (
              <View
                key={device.id}
                className="bg-white border border-slate-200 rounded-3xl p-5 shadow-sm space-y-4"
              >
                {/* Header row */}
                <View className="flex-row items-center justify-between">
                  <View className="flex-row items-center gap-3">
                    <View className="w-12 h-12 rounded-2xl bg-indigo-50 border border-indigo-100 items-center justify-center">
                      <Watch size={24} color="#2a14b4" />
                    </View>
                    <View>
                      <View className="flex-row items-center gap-2">
                        <Text className="text-base font-black text-slate-900">{device.name}</Text>
                        <View className="bg-emerald-50 border border-emerald-200 rounded-full px-2 py-0.5 flex-row items-center gap-1">
                          <CheckCircle2 size={10} color="#059669" />
                          <Text className="text-[10px] font-bold text-emerald-700">Connected</Text>
                        </View>
                      </View>
                      <Text className="text-xs text-slate-500 font-medium">{device.model}</Text>
                    </View>
                  </View>

                  {device.batteryLevel && (
                    <View className="flex-row items-center gap-1 bg-slate-50 px-2.5 py-1 rounded-full border border-slate-200">
                      <Battery size={12} color="#64748b" />
                      <Text className="text-[10px] font-bold text-slate-600">
                        {device.batteryLevel}%
                      </Text>
                    </View>
                  )}
                </View>

                {/* Sync status row */}
                <View className="bg-slate-50 rounded-2xl px-4 py-2.5 border border-slate-100 flex-row items-center justify-between">
                  <View className="flex-row items-center gap-2">
                    <RefreshCw size={12} color="#64748b" />
                    <Text className="text-xs font-semibold text-slate-700">
                      {device.lastSyncedText}
                    </Text>
                  </View>
                  <TouchableOpacity
                    onPress={() => handleSyncDevice(device.id)}
                    disabled={isSyncing}
                    className="flex-row items-center gap-1 bg-white border border-slate-200 rounded-xl px-2.5 py-1 shadow-2xs"
                  >
                    {isSyncing ? (
                      <ActivityIndicator size="small" color="#2a14b4" />
                    ) : (
                      <>
                        <RefreshCw size={11} color="#2a14b4" />
                        <Text className="text-[11px] font-bold text-[#2a14b4]">Sync Now</Text>
                      </>
                    )}
                  </TouchableOpacity>
                </View>

                {/* Active telemetry tags */}
                <View className="flex-row flex-wrap gap-1.5">
                  <View className="bg-indigo-50 rounded-lg px-2.5 py-1 flex-row items-center gap-1">
                    <Activity size={10} color="#2a14b4" />
                    <Text className="text-[10px] font-bold text-[#2a14b4]">Steps & Energy</Text>
                  </View>
                  <View className="bg-indigo-50 rounded-lg px-2.5 py-1 flex-row items-center gap-1">
                    <Moon size={10} color="#2a14b4" />
                    <Text className="text-[10px] font-bold text-[#2a14b4]">Sleep Stages</Text>
                  </View>
                  <View className="bg-indigo-50 rounded-lg px-2.5 py-1 flex-row items-center gap-1">
                    <Heart size={10} color="#2a14b4" />
                    <Text className="text-[10px] font-bold text-[#2a14b4]">HRV & Resting HR</Text>
                  </View>
                </View>

                {/* Action buttons */}
                <View className="flex-row items-center gap-2 pt-1 border-t border-slate-100">
                  <TouchableOpacity
                    onPress={() => handleInitiateConnect(device)}
                    className="flex-1 bg-slate-100 py-2.5 rounded-xl items-center justify-center flex-row gap-1.5"
                  >
                    <RefreshCw size={13} color="#334155" />
                    <Text className="text-xs font-bold text-slate-700">Reconnect</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    onPress={() => setSelectedDeviceForPerms(device)}
                    className="flex-1 bg-indigo-50 border border-indigo-100 py-2.5 rounded-xl items-center justify-center flex-row gap-1.5"
                  >
                    <Lock size={13} color="#2a14b4" />
                    <Text className="text-xs font-bold text-[#2a14b4]">Permissions</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    onPress={() => handleDisconnectDevice(device)}
                    className="p-2.5 bg-rose-50 border border-rose-100 rounded-xl items-center justify-center"
                  >
                    <Unlink size={14} color="#e11d48" />
                  </TouchableOpacity>
                </View>
              </View>
            );
          })}
        </View>

        {/* ========================================================================= */}
        {/* SECTION 2: AVAILABLE / NOT CONNECTED DEVICES                              */}
        {/* ========================================================================= */}
        <View className="space-y-3">
          <Text className="text-xs font-black text-slate-700 uppercase tracking-wider">
            Available Providers
          </Text>

          {availableDevices.map((device) => (
            <View
              key={device.id}
              className="bg-white border border-slate-200 rounded-3xl p-5 shadow-sm flex-row items-center justify-between"
            >
              <View className="flex-row items-center gap-3 flex-1 mr-3">
                <View className="w-12 h-12 rounded-2xl bg-slate-100 items-center justify-center">
                  <Watch size={24} color="#64748b" />
                </View>
                <View className="flex-1">
                  <View className="flex-row items-center gap-2">
                    <Text className="text-base font-black text-slate-900">{device.name}</Text>
                    <View className="bg-slate-100 rounded-full px-2 py-0.5">
                      <Text className="text-[10px] font-bold text-slate-500">Not connected</Text>
                    </View>
                  </View>
                  <Text className="text-xs text-slate-500 font-medium">
                    {device.model || 'Third-party wearable'}
                  </Text>
                </View>
              </View>

              <TouchableOpacity
                onPress={() => handleInitiateConnect(device)}
                className="bg-[#2a14b4] px-4 py-2.5 rounded-xl flex-row items-center gap-1.5 shadow-sm"
              >
                <ExternalLink size={13} color="#ffffff" />
                <Text className="text-xs font-black text-white">Connect</Text>
              </TouchableOpacity>
            </View>
          ))}
        </View>
      </View>

      {/* ========================================================================= */}
      {/* MODAL 1: VIEW DATA PERMISSIONS                                            */}
      {/* ========================================================================= */}
      <Modal
        visible={!!selectedDeviceForPerms}
        transparent
        animationType="slide"
        onRequestClose={() => setSelectedDeviceForPerms(null)}
      >
        <View className="flex-1 bg-black/50 justify-end">
          <View className="bg-white rounded-t-3xl p-6 space-y-5 max-h-[85%]">
            <View className="flex-row items-center justify-between pb-3 border-b border-slate-100">
              <View className="flex-row items-center gap-2.5">
                <View className="w-9 h-9 rounded-xl bg-indigo-50 items-center justify-center">
                  <Lock size={18} color="#2a14b4" />
                </View>
                <View>
                  <Text className="text-base font-black text-slate-900">Data Permissions</Text>
                  <Text className="text-xs text-slate-500 font-medium">
                    {selectedDeviceForPerms?.name} • Consent Scope
                  </Text>
                </View>
              </View>
              <TouchableOpacity
                onPress={() => setSelectedDeviceForPerms(null)}
                className="p-2 bg-slate-100 rounded-full"
              >
                <Text className="text-xs font-bold text-slate-700">Done</Text>
              </TouchableOpacity>
            </View>

            <View className="bg-indigo-50/70 border border-indigo-100 rounded-2xl p-3.5 flex-row items-start gap-2.5">
              <Info size={16} color="#2a14b4" className="mt-0.5" />
              <Text className="text-xs text-slate-600 font-medium leading-relaxed flex-1">
                KinGuardian only requests read-only telemetry. Zero account credentials or passwords
                are ever received or stored on your device.
              </Text>
            </View>

            {selectedDeviceForPerms && (
              <View className="space-y-4">
                {/* Perm 1: Steps & Daily Activity */}
                <View className="flex-row items-center justify-between py-2 border-b border-slate-100">
                  <View className="flex-1 pr-3">
                    <View className="flex-row items-center gap-1.5">
                      <Activity size={14} color="#2a14b4" />
                      <Text className="text-xs font-black text-slate-900">
                        Daily Activity & Movement
                      </Text>
                    </View>
                    <Text className="text-[11px] text-slate-500 mt-0.5">
                      Steps, distance, active minutes, and estimated active calories.
                    </Text>
                  </View>
                  <Switch
                    value={selectedDeviceForPerms.permissions.activity}
                    onValueChange={(val) => handleTogglePermission('activity', val)}
                    trackColor={{ false: '#cbd5e1', true: '#2a14b4' }}
                  />
                </View>

                {/* Perm 2: Sleep Architecture */}
                <View className="flex-row items-center justify-between py-2 border-b border-slate-100">
                  <View className="flex-1 pr-3">
                    <View className="flex-row items-center gap-1.5">
                      <Moon size={14} color="#2a14b4" />
                      <Text className="text-xs font-black text-slate-900">
                        Sleep Architecture & Duration
                      </Text>
                    </View>
                    <Text className="text-[11px] text-slate-500 mt-0.5">
                      Sleep stages (Deep, REM, Light), total sleep duration, and rest scores.
                    </Text>
                  </View>
                  <Switch
                    value={selectedDeviceForPerms.permissions.sleep}
                    onValueChange={(val) => handleTogglePermission('sleep', val)}
                    trackColor={{ false: '#cbd5e1', true: '#2a14b4' }}
                  />
                </View>

                {/* Perm 3: Continuous Heart Rate & Recovery */}
                <View className="flex-row items-center justify-between py-2 border-b border-slate-100">
                  <View className="flex-1 pr-3">
                    <View className="flex-row items-center gap-1.5">
                      <Heart size={14} color="#2a14b4" />
                      <Text className="text-xs font-black text-slate-900">
                        Cardiovascular & HRV Telemetry
                      </Text>
                    </View>
                    <Text className="text-[11px] text-slate-500 mt-0.5">
                      Resting heart rate, continuous pulse, and HRV autonomic recovery.
                    </Text>
                  </View>
                  <Switch
                    value={selectedDeviceForPerms.permissions.heartRate}
                    onValueChange={(val) => handleTogglePermission('heartRate', val)}
                    trackColor={{ false: '#cbd5e1', true: '#2a14b4' }}
                  />
                </View>

                {/* Perm 4: Blood Oxygen SpO2 */}
                <View className="flex-row items-center justify-between py-2 border-b border-slate-100">
                  <View className="flex-1 pr-3">
                    <View className="flex-row items-center gap-1.5">
                      <Flame size={14} color="#2a14b4" />
                      <Text className="text-xs font-black text-slate-900">
                        Pulse Oximetry (SpO2)
                      </Text>
                    </View>
                    <Text className="text-[11px] text-slate-500 mt-0.5">
                      Nocturnal oxygen saturation and respiratory rates.
                    </Text>
                  </View>
                  <Switch
                    value={selectedDeviceForPerms.permissions.bloodOxygen}
                    onValueChange={(val) => handleTogglePermission('bloodOxygen', val)}
                    trackColor={{ false: '#cbd5e1', true: '#2a14b4' }}
                  />
                </View>

                {/* Perm 5: Workouts */}
                <View className="flex-row items-center justify-between py-2">
                  <View className="flex-1 pr-3">
                    <View className="flex-row items-center gap-1.5">
                      <Activity size={14} color="#2a14b4" />
                      <Text className="text-xs font-black text-slate-900">
                        Exercise & Workout Sessions
                      </Text>
                    </View>
                    <Text className="text-[11px] text-slate-500 mt-0.5">
                      Walking, running, and cardio sessions recorded by the provider.
                    </Text>
                  </View>
                  <Switch
                    value={selectedDeviceForPerms.permissions.workouts}
                    onValueChange={(val) => handleTogglePermission('workouts', val)}
                    trackColor={{ false: '#cbd5e1', true: '#2a14b4' }}
                  />
                </View>
              </View>
            )}

            <TouchableOpacity
              onPress={() => setSelectedDeviceForPerms(null)}
              className="bg-[#2a14b4] py-3.5 rounded-2xl items-center shadow-sm mt-2"
            >
              <Text className="text-white text-xs font-black uppercase tracking-wider">
                Save Permission Settings
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* ========================================================================= */}
      {/* MODAL 2: ZERO-CREDENTIAL CONNECT FLOW                                     */}
      {/* ========================================================================= */}
      <Modal
        visible={!!connectModalDevice}
        transparent
        animationType="slide"
        onRequestClose={() => setConnectModalDevice(null)}
      >
        <View className="flex-1 bg-black/50 justify-end">
          <View className="bg-white rounded-t-3xl p-6 space-y-5">
            <View className="flex-row items-center justify-between pb-3 border-b border-slate-100">
              <Text className="text-base font-black text-slate-900">
                Connect {connectModalDevice?.name}
              </Text>
              <TouchableOpacity
                onPress={() => setConnectModalDevice(null)}
                className="p-1.5 bg-slate-100 rounded-full"
              >
                <Text className="text-xs font-bold text-slate-600">✕</Text>
              </TouchableOpacity>
            </View>

            <View className="items-center py-2 space-y-2">
              <View className="w-16 h-16 rounded-3xl bg-indigo-50 items-center justify-center border border-indigo-100">
                <Watch size={32} color="#2a14b4" />
              </View>
              <Text className="text-sm font-black text-slate-900 text-center">
                Wearable Health Data Consent
              </Text>
              <Text className="text-xs text-slate-500 text-center font-medium px-4 leading-relaxed">
                Wearable data is protected health information. Please confirm the data scopes to
                share with KinGuardian.
              </Text>
            </View>

            {/* MANDATORY PRE-CONNECTION DISCLOSURES */}
            <View className="bg-indigo-50/60 rounded-2xl p-4 border border-indigo-100 space-y-2.5">
              <Text className="text-xs font-black text-[#2a14b4] uppercase tracking-wider">
                What KinGuardian can receive
              </Text>
              <View className="space-y-1.5 pl-1">
                <View className="flex-row items-center gap-2">
                  <CheckCircle2 size={14} color="#059669" />
                  <Text className="text-xs font-bold text-slate-800">
                    Activity (Steps, movement, active minutes)
                  </Text>
                </View>
                <View className="flex-row items-center gap-2">
                  <CheckCircle2 size={14} color="#059669" />
                  <Text className="text-xs font-bold text-slate-800">
                    Sleep (Duration, stages, sleep quality)
                  </Text>
                </View>
                <View className="flex-row items-center gap-2">
                  <CheckCircle2 size={14} color="#059669" />
                  <Text className="text-xs font-bold text-slate-800">
                    Heart rate (Resting pulse, continuous HR, HRV)
                  </Text>
                </View>
              </View>
              <View className="pt-2 border-t border-indigo-100 flex-row items-center gap-1.5">
                <ShieldCheck size={14} color="#2a14b4" />
                <Text className="text-[11px] font-bold text-slate-600">
                  You can disconnect this device at any time.
                </Text>
              </View>
            </View>

            <View className="bg-slate-50 rounded-2xl p-3.5 border border-slate-100 space-y-1">
              <View className="flex-row items-center gap-1.5">
                <Lock size={12} color="#64748b" />
                <Text className="text-[11px] font-bold text-slate-700">
                  Zero Credential Guarantee
                </Text>
              </View>
              <Text className="text-[10px] text-slate-500 font-medium leading-relaxed">
                KinGuardian never receives or stores your device passwords or vendor login
                credentials.
              </Text>
            </View>

            <TouchableOpacity
              onPress={() => connectModalDevice && handleConfirmOAuthConnect(connectModalDevice)}
              disabled={isConnecting}
              className="bg-[#2a14b4] py-3.5 rounded-2xl items-center shadow-sm flex-row justify-center gap-2"
            >
              {isConnecting ? (
                <ActivityIndicator size="small" color="#ffffff" />
              ) : (
                <>
                  <ExternalLink size={15} color="#ffffff" />
                  <Text className="text-white text-xs font-black uppercase tracking-wider">
                    Authenticate via {connectModalDevice?.name}
                  </Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
};
