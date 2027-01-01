import React, { useState, useEffect, useContext } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Haptics from 'expo-haptics';
import { AppContext } from './AppContext';
import { AuthContext } from './AuthContext';
import { buildParentLocalAppointmentIso, getTimezoneForLocation } from '../utils/timezone';
import {
  ActiveTab,
  ScreenView,
  HealthObservation,
  HealthRecordItem,
  Person,
  AppNotification,
  DocumentItem,
  SyncLog,
  ChatMessage,
  DemoUser,
  Medication,
  Appointment,
  HealthEvent,
  HealthDocument,
  CareTask,
  AIInsight,
  EmergencyContact,
  EmergencyContactCreate,
  EmergencyContactUpdate,
  AlertIncident,
  AlertCreateInput,
  ListAlertsQuery,
  MedicalProfile,
  MedicalRecordInput,
  MEDICAL_RECORD_CATEGORY,
  createEmptyMedicalProfile,
  ConsentCategory,
  ConsentScopesMap,
  MemberConsentGrant,
  ConsentAuditEntry
} from '../types';
import {
  expireStaleConsents,
  hasConsentScope,
  loadConsentState,
  onConsentCacheInvalidated,
  revokeMemberConsent as revokeMemberConsentInService,
  saveConsentState,
  upsertMemberConsent
} from '../services/ConsentService';
import { apiClient } from '../services/api-client/client';
import { CONFIG } from '../constants/config';
import { ANJALI_USER_ID, PRIYA_USER_ID, RAMESH_USER_ID } from './AuthProvider';
import { validateBloodPressure, validateGlucose } from '../utils/vitalsValidation';
import {
  INITIAL_PEOPLE,
  INITIAL_OBSERVATIONS,
  INITIAL_HEALTH_RECORDS,
  INITIAL_RECENT_SEARCHES,
  INITIAL_NOTIFICATIONS,
  INITIAL_DOCUMENTS,
  INITIAL_SYNC_LOGS
} from '../data/mockData';
import {
  ApiFamilyService,
  MockMedicationService,
  MockHealthEventService,
  MockDocumentService
} from '../services';

const familyService = new ApiFamilyService();
const medicationService = new MockMedicationService();
const healthEventService = new MockHealthEventService();
const documentService = new MockDocumentService();

function generateUUID(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function postCareApi(path: string, method: 'POST' | 'PATCH', body?: Record<string, any>) {
  try {
    const res = await fetch(`${CONFIG.apiUrl}/api/v1${path}`, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined
    });
    if (res.ok) {
      return await res.json();
    }
  } catch (err) {
    console.warn(`Care API sync (${method} ${path}) offline fallback:`, err);
  }
  return null;
}

const INITIAL_EMERGENCY_CONTACTS: EmergencyContact[] = [
  {
    id: '10000000-0000-4000-8000-000000000001',
    user_id: RAMESH_USER_ID,
    name: 'Priya',
    relationship: 'Family Caregiver',
    phone: '+91 92707 56299',
    email: 'priya.care@kinguardian.com',
    is_primary: true,
    priority: 1,
    created_at: '2026-08-01T00:00:00.000Z',
    updated_at: '2026-08-01T00:00:00.000Z'
  },
  {
    id: '10000000-0000-4000-8000-000000000002',
    user_id: RAMESH_USER_ID,
    name: 'Anjali Sharma',
    relationship: 'Daughter / Coordinator',
    phone: '+44 7123 456789',
    email: 'anjali@kinguardian.com',
    is_primary: false,
    priority: 2,
    created_at: '2026-08-01T00:00:00.000Z',
    updated_at: '2026-08-01T00:00:00.000Z'
  },
  {
    id: '10000000-0000-4000-8000-000000000003',
    user_id: RAMESH_USER_ID,
    name: 'Rahul Sharma',
    relationship: 'Son (Dubai)',
    phone: '+971 50 123 4567',
    email: 'rahul@kinguardian.com',
    is_primary: false,
    priority: 3,
    created_at: '2026-08-01T00:00:00.000Z',
    updated_at: '2026-08-01T00:00:00.000Z'
  }
];

export const DEMO_USERS: DemoUser[] = [
  {
    id: 'anjali',
    name: 'Anjali',
    age: 36,
    location: 'London, UK',
    role: 'coordinator',
    relation: 'Coordinator',
    avatarUrl:
      'https://lh3.googleusercontent.com/aida-public/AB6AXuBjb58pDYmLPOvRb2C93qIwVmN3Z3qZ__ljM1T9ZSdVoVI9ovH8x3UkvVX2km1jcc-lJDB8XKVXGhKX0bZL8qDi2s9jgC8eOKs1TubpaykQObp6xTg11e7t9fDFBiO9G_knt_Iu91RQ6oYuQGrd_EwUBKvQprl0XXO1mrgZ2LripRVXQ9ztlZOQr21ScUbgnP5iva9lVWOYFTQ4E6180FpDmnFn1lhIDcG8awhKsT88RjoTEgkPxtmV'
  },
  {
    id: 'ramesh',
    name: 'Ramesh',
    age: 68,
    location: 'Chennai, India',
    role: 'parent',
    relation: 'Father',
    avatarUrl:
      'https://lh3.googleusercontent.com/aida-public/AB6AXuALvS8om7n8gN1nN9dwPrBv-8lUIiusfbDJ_24xukhktin6SS4Fum03pBDjOv6QZq7FG1zrXkOAvuYXPyd3bNWRiExOfo8jITls7X2v_F_ae2gOUZWhU50WGJItnoRtI9opmF1QBZU6bzSEV02qftPpb92imjH5svG7X7JsNrBwsRS4KyeFQ20zUd6kbGNULu6DnWuaKXcPSFfVBT19aNcq-tWb94VlGR9d-nSgRSdV7ns615jW5_9B'
  },
  {
    id: 'lakshmi',
    name: 'Lakshmi',
    age: 64,
    location: 'Chennai, India',
    role: 'parent',
    relation: 'Mother',
    avatarUrl:
      'https://images.unsplash.com/photo-1544005313-94ddf0286df2?auto=format&fit=crop&q=80&w=256'
  }
];

const DEFAULT_MEDICATIONS: Medication[] = [
  {
    id: 'rec-1',
    personId: 'dad',
    name: 'Amlodipine',
    dose: '5mg',
    frequency: 'Once Daily (Morning)',
    scheduledTime: '8:00 AM',
    status: 'taken',
    adherencePercent: 96,
    prescriber: 'Dr. Sharma (Cardiology)'
  },
  {
    id: 'rec-2',
    personId: 'mom',
    name: 'Metformin ER',
    dose: '500mg',
    frequency: 'Twice Daily (Morning/Night)',
    scheduledTime: '9:00 AM',
    status: 'taken',
    adherencePercent: 98,
    prescriber: 'Dr. Nair (Endocrinology)'
  },
  {
    id: 'rec-5',
    personId: 'dad',
    name: 'Atorvastatin',
    dose: '20mg',
    frequency: 'Once Daily (Night)',
    scheduledTime: '8:00 PM',
    status: 'upcoming',
    adherencePercent: 92,
    prescriber: 'Dr. Sharma (Cardiology)'
  }
];

const DEFAULT_CARE_TASKS: CareTask[] = [
  {
    id: 'task-1',
    personId: 'dad',
    title: 'Verify afternoon hydration',
    status: 'completed',
    dueAt: 'Today, 2:00 PM',
    priority: 'high',
    assignedTo: 'Suresh Kumar'
  },
  {
    id: 'task-2',
    personId: 'dad',
    title: 'Walk path verification inside house',
    status: 'pending',
    dueAt: 'Today, 5:30 PM',
    priority: 'medium',
    assignedTo: 'Suresh Kumar'
  }
];

const DEFAULT_AI_INSIGHTS: AIInsight[] = [
  {
    id: 'ins-1',
    personId: 'dad',
    title: 'Midday Step Decreased by 35%',
    summary:
      'Ramesh daily physical activity decreased today. High correlation with local heat levels (39°C).',
    type: 'observation',
    severity: 'attention',
    timeframe: 'Today',
    sources: ['Apple Health']
  }
];

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const auth = useContext(AuthContext);
  const user = auth?.user;
  const isDemoAccount = Boolean(
    user &&
    (user.id === ANJALI_USER_ID ||
      user.id === RAMESH_USER_ID ||
      user.id === PRIYA_USER_ID ||
      user.email?.toLowerCase() === 'anjali@kinguardian.com' ||
      user.email?.toLowerCase() === 'ramesh@kinguardian.com' ||
      user.email?.toLowerCase() === 'priya@kinguardian.com')
  );

  const [currentUser, setCurrentUser] = useState<DemoUser>(DEMO_USERS[0]);
  const [consentApproved, setConsentApproved] = useState<boolean>(true);
  const [memberConsents, setMemberConsents] = useState<MemberConsentGrant[]>([]);
  const [consentAuditLog, setConsentAuditLog] = useState<readonly ConsentAuditEntry[]>(
    Object.freeze([])
  );
  const [consentCacheVersion, setConsentCacheVersion] = useState<number>(0);
  const [currentScenario, setCurrentScenario] = useState<
    | 'normal'
    | 'medication-missed'
    | 'guardian-moment'
    | 'new-lab-report'
    | 'upcoming-appointment'
    | 'parent-feeling-unwell'
  >('normal');

  const switchDemoUser = (userId: string) => {
    const user = DEMO_USERS.find((u) => u.id === userId);
    if (!user) return;

    setCurrentUser(user);
    setAppMode(user.role);

    if (user.role === 'coordinator') {
      setCurrentScreen('health_dashboard');
      setActiveTab('home');
    } else {
      setCurrentPersonId(user.id === 'ramesh' ? 'dad' : 'mom');
      setCurrentScreen('parent_dashboard');
    }

    showToast(`Persona changed to: ${user.name} (${user.location})`);
  };
  // Navigation & Screen Management
  const [currentScreen, setCurrentScreen] = useState<ScreenView>('onboarding');
  const [activeTab, setActiveTab] = useState<ActiveTab>('home');
  const [appMode, setAppMode] = useState<'coordinator' | 'parent'>('coordinator');

  // Data States (default empty; demo data is hydrated only for demo accounts)
  const [people, setPeople] = useState<Person[]>([]);
  const [activeFamilyId, setActiveFamilyId] = useState<string | null>(null);
  const [userFamilies, setUserFamilies] = useState<
    Array<{ id: string; name: string; invite_code?: string; coordinator_name?: string }>
  >([]);
  const activeFamilyInviteCode =
    userFamilies.find((f) => f.id === activeFamilyId)?.invite_code ||
    userFamilies[0]?.invite_code ||
    null;
  const [loadedUserId, setLoadedUserId] = useState<string | null>(null);
  const primaryParent =
    people.find((p) => p.relationship?.toLowerCase().includes('father') || p.id === 'dad') ||
    people[0];
  const secondaryParent =
    people.find((p) => p.relationship?.toLowerCase().includes('mother') || p.id === 'mom') ||
    people[1];

  const primaryParentName =
    user?.role === 'parent' && user?.name
      ? user.name.split(' ')[0] || user.name
      : primaryParent?.name?.split(' ')[0] || (isDemoAccount ? 'Ramesh' : 'Parent');
  const secondaryParentName =
    secondaryParent?.name?.split(' ')[0] || (isDemoAccount ? 'Lakshmi' : 'Parent');
  const familyCoordFromName = userFamilies[0]?.name
    ? userFamilies[0].name.replace(/'s Care Circle$/i, '').trim()
    : '';
  const coordinatorName =
    user?.role === 'coordinator' && user?.name
      ? user.name
      : isDemoAccount
        ? 'Anjali'
        : userFamilies[0]?.coordinator_name || familyCoordFromName || 'Family Coordinator';

  const getPersonName = (personId: string) => {
    const found = people.find((p) => p.id === personId);
    if (found) return found.name;
    if (personId === 'mom') return secondaryParentName;
    return primaryParentName;
  };
  const [currentPersonId, setCurrentPersonId] = useState<string>('dad');
  const [observations, setObservations] =
    useState<Record<string, HealthObservation>>(INITIAL_OBSERVATIONS);
  const [records, setRecords] = useState<HealthRecordItem[]>(INITIAL_HEALTH_RECORDS);
  const [recentSearches, setRecentSearches] = useState<string[]>(INITIAL_RECENT_SEARCHES);

  // Interactive prototype states
  const [notifications, setNotifications] = useState<AppNotification[]>(INITIAL_NOTIFICATIONS);
  const [documents, setDocuments] = useState<DocumentItem[]>(INITIAL_DOCUMENTS);
  const [syncLogs, setSyncLogs] = useState<SyncLog[]>(INITIAL_SYNC_LOGS);

  // Real-time Vitals Telemetry States
  const [currentBP, setCurrentBP] = useState('138/88 mmHg');
  const [currentGlucose, setCurrentGlucose] = useState('98');
  const [isSyncing, setIsSyncing] = useState(false);

  // Overlays
  const [quickActionsOpen, setQuickActionsOpen] = useState(false);
  const [askAIOpen, setAskAIOpen] = useState(false);
  const [askAIQuery, setAskAIQuery] = useState<string>('');
  const [checkInOpen, setCheckInOpen] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [currentLoopStep, setCurrentLoopStep] = useState(0);

  // Vital readings history stores
  const [bpHistory, setBpHistory] = useState<any[]>([
    { date: 'Today', time: '8:45 PM', systolic: 138, diastolic: 88, source: 'Omron Monitor' },
    { date: 'Aug 16', time: '8:30 PM', systolic: 136, diastolic: 86, source: 'Omron Monitor' },
    { date: 'Aug 15', time: '9:10 PM', systolic: 140, diastolic: 90, source: 'Apple Health' },
    { date: 'Aug 14', time: '8:15 PM', systolic: 134, diastolic: 84, source: 'Omron Monitor' }
  ]);

  const [glucoseHistory, setGlucoseHistory] = useState<any[]>([
    { date: 'Today', time: '8:00 AM', glucose: 98, source: 'Dexcom G7 CGM' },
    { date: 'Yesterday', time: '8:15 AM', glucose: 102, source: 'Dexcom G7 CGM' },
    { date: 'Aug 15', time: '8:00 AM', glucose: 94, source: 'Dexcom G7 CGM' },
    { date: 'Aug 14', time: '8:30 AM', glucose: 96, source: 'Dexcom G7 CGM' }
  ]);

  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([
    {
      id: '1',
      sender: 'user',
      senderName: `${coordinatorName} (You)`,
      senderAvatar:
        'https://lh3.googleusercontent.com/aida-public/AB6AXuBjb58pDYmLPOvRb2C93qIwVmN3Z3qZ__ljM1T9ZSdVoVI9ovH8x3UkvVX2km1jcc-lJDB8XKVXGhKX0bZL8qDi2s9jgC8eOKs1TubpaykQObp6xTg11e7t9fDFBiO9G_knt_Iu91RQ6oYuQGrd_EwUBKvQprl0XXO1mrgZ2LripRVXQ9ztlZOQr21ScUbgnP5iva9lVWOYFTQ4E6180FpDmnFn1lhIDcG8awhKsT88RjoTEgkPxtmV',
      text: `Hey everyone, KinGuardian noticed Dad's steps are down 35% over the past 5 days in Chennai and evening BP spiked to 138/88 mmHg. Suresh, has Dad been taking his afternoon walks on the veranda?`,
      timestamp: '3:15 PM IST (9:45 AM UK time)'
    },
    {
      id: '2',
      sender: 'family',
      senderName: 'Suresh Kumar (Caregiver)',
      senderAvatar:
        'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&q=80&w=256',
      text: `Hello ${coordinatorName.split(' ')[0]}! Yes, Chennai weather is very hot (39°C) this week. I advised ${primaryParentName} sir to stay indoors in the AC and do light walking inside instead. I will check his hydration and log a manual BP reading this evening.`,
      timestamp: '3:22 PM IST (9:52 AM UK time)'
    },
    {
      id: '3',
      sender: 'family',
      senderName: `Dad (${primaryParentName})`,
      senderAvatar:
        'https://lh3.googleusercontent.com/aida-public/AB6AXuALvS8om7n8gN1nN9dwPrBv-8lUIiusfbDJ_24xukhktin6SS4Fum03pBDjOv6QZq7FG1zrXkOAvuYXPyd3bNWRiExOfo8jITls7X2v_F_ae2gOUZWhU50WGJItnoRtI9opmF1QBZU6bzSEV02qftPpb92imjH5svG7X7JsNrBwsRS4KyeFQ20zUd6kbGNULu6DnWuaKXcPSFfVBT19aNcq-tWb94VlGR9d-nSgRSdV7ns615jW5_9B',
      text: `I am feeling quite fine, ${coordinatorName.split(' ')[0]}! Staying indoors and drinking buttermilk Suresh made. Just took my morning Amlodipine.`,
      timestamp: '3:30 PM IST (10:00 AM UK time)'
    }
  ]);

  const [medications, setMedications] = useState<Medication[]>(DEFAULT_MEDICATIONS);

  const [appointments, setAppointments] = useState<Appointment[]>([
    {
      id: 'appt-1',
      personId: 'dad',
      doctorName: 'Dr. Sharma',
      specialty: 'Cardiology',
      date: 'Tomorrow',
      time: '10:30 AM',
      location: 'Apollo Cardiology Center, Chennai',
      status: 'upcoming'
    },
    {
      id: 'appt-2',
      personId: 'mom',
      doctorName: 'Dr. Nair',
      specialty: 'Endocrinology',
      date: 'Next Monday',
      time: '4:00 PM',
      location: 'Apollo Metabolic Clinic, Adyar, Chennai',
      status: 'upcoming'
    }
  ]);

  const [careTasks, setCareTasks] = useState<CareTask[]>([]);

  const [aiInsights, setAiInsights] = useState<AIInsight[]>([]);

  // Milestone M2: Emergency Contacts & Live Alerts State
  const [emergencyContacts, setEmergencyContacts] = useState<EmergencyContact[]>([]);
  const [activeAlerts, setActiveAlerts] = useState<AlertIncident[]>([]);

  // Load state when authenticated user changes
  useEffect(() => {
    let cancelled = false;
    const loadState = async () => {
      try {
        if (!user) {
          setActiveFamilyId(null);
          setUserFamilies([]);
          setPeople([]);
          setCurrentPersonId('');
          setMedications([]);
          setNotifications([]);
          setCareTasks([]);
          setRecords([]);
          setEmergencyContacts([]);
          setActiveAlerts([]);
          setLoadedUserId(null);
          return;
        }

        if (!isDemoAccount) {
          // Real / newly created user account: strictly isolate from demo data and previous sessions
          setActiveFamilyId(null);
          setUserFamilies([]);
          const DEMO_PERSON_IDS = new Set(['dad', 'mom', 'anjali', 'rahul', 'priya']);
          const prefix = `@kinguardian_${user.id}_`;
          const [
            storedPeople,
            storedMeds,
            storedNotifs,
            storedTasks,
            storedRecords,
            storedContacts,
            storedAlerts,
            storedFamilyId
          ] = await Promise.all([
            AsyncStorage.getItem(`${prefix}people`),
            AsyncStorage.getItem(`${prefix}medications`),
            AsyncStorage.getItem(`${prefix}notifications`),
            AsyncStorage.getItem(`${prefix}tasks`),
            AsyncStorage.getItem(`${prefix}records`),
            AsyncStorage.getItem(`${prefix}contacts`),
            AsyncStorage.getItem(`${prefix}alerts`),
            AsyncStorage.getItem(`${prefix}family_id`)
          ]);
          if (storedFamilyId) {
            setActiveFamilyId(storedFamilyId);
          }

          if (cancelled) return;

          const rawPeople: Person[] = storedPeople ? JSON.parse(storedPeople) : [];
          const seenKeys = new Set<string>();
          const cleanPeople = rawPeople
            .filter((p) => !DEMO_PERSON_IDS.has(p.id))
            .map((p) => ({
              ...p,
              name: p.name ? p.name.replace(/\\/g, '').trim() : p.name
            }))
            .filter((p) => {
              const key = `${(p.name || '').trim().toLowerCase()}|${(p.relationship || p.relation || '').trim().toLowerCase()}`;
              if (seenKeys.has(key)) return false;
              seenKeys.add(key);
              return true;
            });
          setPeople(cleanPeople);
          setCurrentPersonId(cleanPeople[0]?.id || '');
          setMedications(storedMeds ? JSON.parse(storedMeds) : []);
          setNotifications(storedNotifs ? JSON.parse(storedNotifs) : []);
          setCareTasks(storedTasks ? JSON.parse(storedTasks) : []);
          setRecords(storedRecords ? JSON.parse(storedRecords) : []);
          const rawContacts: EmergencyContact[] = storedContacts ? JSON.parse(storedContacts) : [];
          const DEMO_CONTACT_EMAILS = new Set([
            'priya.care@kinguardian.com',
            'anjali@kinguardian.com',
            'rahul@kinguardian.com'
          ]);
          const DEMO_CONTACT_IDS = new Set([
            '10000000-0000-4000-8000-000000000001',
            '10000000-0000-4000-8000-000000000002',
            '10000000-0000-4000-8000-000000000003'
          ]);
          const cleanContacts = rawContacts
            .filter(
              (c) =>
                !DEMO_CONTACT_IDS.has(c.id) &&
                (!c.email || !DEMO_CONTACT_EMAILS.has(c.email.toLowerCase()))
            )
            .map((c) => ({
              ...c,
              name: c.name ? c.name.replace(/\\/g, '').trim() : c.name
            }));
          setEmergencyContacts(cleanContacts);
          setActiveAlerts(storedAlerts ? JSON.parse(storedAlerts) : []);
          setDocuments([]);
          setSyncLogs([]);
          setAppointments([]);
          setObservations({});
          setBpHistory([]);
          setGlucoseHistory([]);
          setAiInsights([]);
          setChatMessages([]);
          setCurrentBP('');
          setCurrentGlucose('');
          setCurrentScenario('normal');
          setLoadedUserId(user.id);

          // Hydrate live database state for real user accounts (non-blocking)
          (async () => {
            try {
              const [contactsRes, alertsRes, famListRes] = await Promise.all([
                apiClient.contacts.listByUser(user.id).catch(() => null),
                apiClient.alerts.list({ limit: 20 }).catch(() => null),
                apiClient.families.list().catch(() => null)
              ]);
              if (cancelled) return;
              if (contactsRes && Array.isArray(contactsRes.data)) {
                setEmergencyContacts(contactsRes.data);
              }
              if (alertsRes && Array.isArray(alertsRes.data)) {
                setActiveAlerts(alertsRes.data);
              }
              const famId =
                storedFamilyId ||
                (famListRes?.data && famListRes.data.length > 0
                  ? famListRes.data[0].id
                  : undefined);
              if (famId) {
                const activeFamStorageKey = `@kinguardian_${user.id}_family_id`;
                setActiveFamilyId(famId);
                await AsyncStorage.setItem(activeFamStorageKey, famId);
                if (famListRes?.data) {
                  setUserFamilies(
                    famListRes.data.map((f: any) => ({
                      id: f.id,
                      name: f.name,
                      invite_code: f.invite_code,
                      coordinator_name: f.coordinator_name
                    }))
                  );
                }
                const [dash, homeRes, docsRes] = await Promise.all([
                  apiClient.families.getDashboard(famId).catch(() => null),
                  apiClient.families.getHome(famId).catch(() => null),
                  apiClient.documents.listReferences({ family_id: famId }).catch(() => null)
                ]);
                if (cancelled) return;
                if (dash?.data?.subjects && Array.isArray(dash.data.subjects)) {
                  const seenDb = new Set<string>();
                  const dbSubjects: Person[] = dash.data.subjects
                    .map((s: any) => ({
                      id: String(s.id),
                      backendSubjectId: String(s.id),
                      name: (s.name || 'Parent').trim(),
                      relationship: s.relationship || 'Parent',
                      relation: s.relationship || 'Parent',
                      age: s.age || 65,
                      city: s.city || 'India',
                      country: s.country || 'India',
                      timezone: s.timezone || 'Asia/Kolkata',
                      location: `${s.city || 'India'}, ${s.country || 'India'}`,
                      avatarUrl: INITIAL_PEOPLE[0].avatarUrl,
                      wellbeingStatus: s.wellbeing_status || undefined,
                      currentStatus: s.current_status || undefined,
                      lastCheckIn: s.last_checkin_at || undefined
                    }))
                    .filter((p: Person) => {
                      const key = `${p.name.toLowerCase()}|${(p.relationship || '').toLowerCase()}`;
                      if (seenDb.has(key)) return false;
                      seenDb.add(key);
                      return true;
                    });
                  if (dbSubjects.length > 0) {
                    setPeople(dbSubjects);
                    setCurrentPersonId((prev) => prev || dbSubjects[0].id);
                  }
                }
                if (dash?.data?.tasks && Array.isArray(dash.data.tasks)) {
                  setCareTasks(
                    dash.data.tasks.map((t: any) => ({
                      id: String(t.id),
                      personId: String(t.subject_id || ''),
                      title: t.title,
                      status: t.status || 'pending',
                      dueAt: t.due_at || 'Today',
                      priority: t.priority || 'medium',
                      assignedTo: t.assigned_to || 'Caregiver'
                    }))
                  );
                }
                if (homeRes?.data?.medications && Array.isArray(homeRes.data.medications)) {
                  setMedications(
                    homeRes.data.medications.map((m: any) => ({
                      id: String(m.id),
                      personId: String(m.subject_id || ''),
                      name: m.medication_name || m.name || 'Medication',
                      dose: m.dose || '',
                      frequency: m.frequency || 'Daily',
                      scheduledTime: m.scheduled_time || '8:00 AM',
                      status:
                        m.status === 'taken'
                          ? 'taken'
                          : m.status === 'missed'
                            ? 'missed'
                            : 'upcoming'
                    }))
                  );
                }
                if (homeRes?.data?.appointments && Array.isArray(homeRes.data.appointments)) {
                  setAppointments(
                    homeRes.data.appointments.map((a: any) => ({
                      id: String(a.id),
                      personId: String(a.subject_id || ''),
                      doctorName: a.doctor_name || 'Doctor',
                      specialty: a.title || 'Consultation',
                      date: a.scheduled_at
                        ? new Date(a.scheduled_at).toLocaleDateString()
                        : 'Upcoming',
                      time: a.scheduled_at
                        ? new Date(a.scheduled_at).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit'
                          })
                        : '',
                      location: a.clinic_name || a.subject_city || 'Clinic',
                      status: a.status || 'upcoming'
                    }))
                  );
                }
                if (docsRes?.data && Array.isArray(docsRes.data)) {
                  setDocuments(
                    docsRes.data.map((d: any) => ({
                      id: String(d.id),
                      personId: d.subject_id ? String(d.subject_id) : undefined,
                      name: d.title || d.filename || 'Medical Record',
                      category: d.category || 'Medical History',
                      date: d.created_at ? new Date(d.created_at).toLocaleDateString() : 'Uploaded',
                      status: d.status || 'parsed',
                      summary: d.summary || 'Uploaded medical record.',
                      findings: Array.isArray(d.findings) ? d.findings : [],
                      recommendations: Array.isArray(d.recommendations) ? d.recommendations : [],
                      uploader: d.uploaded_by || 'Coordinator',
                      fileSize: d.size_bytes
                        ? `${Math.max(1, Math.round(d.size_bytes / 1024))} KB`
                        : 'Document'
                    }))
                  );
                }
              }
            } catch {
              // Offline fallback preserved
            }
          })();

          return;
        }

        // Demo account (Anjali / Ramesh) — strictly isolated from real user accounts
        const storedScenario = await AsyncStorage.getItem('kinguardian_demo_scenario_v2');
        if (storedScenario) setCurrentScenario(storedScenario as any);

        const storedBP = await AsyncStorage.getItem('kinguardian_demo_bp_v2');
        if (storedBP) setCurrentBP(storedBP);

        const storedPeople = await AsyncStorage.getItem('kinguardian_demo_people_v2');
        setPeople(storedPeople ? JSON.parse(storedPeople) : INITIAL_PEOPLE);
        setCurrentPersonId('dad');

        const storedMeds = await AsyncStorage.getItem('kinguardian_demo_medications_v2');
        setMedications(storedMeds ? JSON.parse(storedMeds) : DEFAULT_MEDICATIONS);

        const storedNotifs = await AsyncStorage.getItem('kinguardian_demo_notifications_v2');
        setNotifications(storedNotifs ? JSON.parse(storedNotifs) : INITIAL_NOTIFICATIONS);

        const storedTasks = await AsyncStorage.getItem('kinguardian_demo_tasks_v2');
        setCareTasks(storedTasks ? JSON.parse(storedTasks) : DEFAULT_CARE_TASKS);

        const storedRecords = await AsyncStorage.getItem('kinguardian_demo_records_v2');
        setRecords(storedRecords ? JSON.parse(storedRecords) : INITIAL_HEALTH_RECORDS);

        // Load persisted emergency contacts for demo
        const storedContacts = await AsyncStorage.getItem('kinguardian_demo_contacts_v2');
        if (storedContacts) {
          try {
            const parsed = JSON.parse(storedContacts);
            if (Array.isArray(parsed) && parsed.length > 0) {
              setEmergencyContacts(parsed);
            } else {
              setEmergencyContacts(INITIAL_EMERGENCY_CONTACTS);
            }
          } catch {
            setEmergencyContacts(INITIAL_EMERGENCY_CONTACTS);
          }
        } else {
          setEmergencyContacts(INITIAL_EMERGENCY_CONTACTS);
        }

        // Load persisted alerts for demo
        const storedAlerts = await AsyncStorage.getItem('kinguardian_demo_alerts_v2');
        if (storedAlerts) {
          try {
            const parsed = JSON.parse(storedAlerts);
            if (Array.isArray(parsed)) {
              setActiveAlerts(parsed);
            }
          } catch {}
        }

        // Background sync emergency contacts with backend REST API
        apiClient.contacts
          .listByUser(RAMESH_USER_ID)
          .then((res) => {
            if (res && Array.isArray(res.data) && res.data.length > 0) {
              setEmergencyContacts(res.data);
              AsyncStorage.setItem('kinguardian_contacts', JSON.stringify(res.data));
            }
          })
          .catch((err) => {
            console.warn(
              'AppProvider: Backend contacts sync offline fallback:',
              err?.message || err
            );
          });

        // Background sync alerts with backend REST API
        apiClient.alerts
          .list({ limit: 20 })
          .then((res) => {
            if (res && Array.isArray(res.data)) {
              setActiveAlerts(res.data);
              AsyncStorage.setItem('kinguardian_alerts', JSON.stringify(res.data));
            }
          })
          .catch((err) => {
            console.warn('AppProvider: Backend alerts sync offline fallback:', err?.message || err);
          });

        if (!cancelled) setLoadedUserId(user.id);
      } catch (err) {
        console.warn('Failed to load persisted offline state:', err);
      }
    };
    loadState();
    return () => {
      cancelled = true;
    };
  }, [user?.id, isDemoAccount]);

  // Save state on changes (only after current user's state has finished hydrating)
  useEffect(() => {
    const saveState = async () => {
      try {
        if (!user || loadedUserId !== user.id) return;

        if (!isDemoAccount) {
          const prefix = `@kinguardian_${user.id}_`;
          await Promise.all([
            AsyncStorage.setItem(`${prefix}people`, JSON.stringify(people)),
            AsyncStorage.setItem(`${prefix}medications`, JSON.stringify(medications)),
            AsyncStorage.setItem(`${prefix}notifications`, JSON.stringify(notifications)),
            AsyncStorage.setItem(`${prefix}tasks`, JSON.stringify(careTasks)),
            AsyncStorage.setItem(`${prefix}records`, JSON.stringify(records)),
            AsyncStorage.setItem(`${prefix}contacts`, JSON.stringify(emergencyContacts)),
            AsyncStorage.setItem(`${prefix}alerts`, JSON.stringify(activeAlerts))
          ]);
          return;
        }

        await AsyncStorage.setItem('kinguardian_demo_scenario_v2', currentScenario);
        await AsyncStorage.setItem('kinguardian_demo_bp_v2', currentBP);
        await AsyncStorage.setItem('kinguardian_demo_people_v2', JSON.stringify(people));
        await AsyncStorage.setItem('kinguardian_demo_medications_v2', JSON.stringify(medications));
        await AsyncStorage.setItem(
          'kinguardian_demo_notifications_v2',
          JSON.stringify(notifications)
        );
        await AsyncStorage.setItem('kinguardian_demo_tasks_v2', JSON.stringify(careTasks));
        await AsyncStorage.setItem('kinguardian_demo_records_v2', JSON.stringify(records));
        await AsyncStorage.setItem(
          'kinguardian_demo_contacts_v2',
          JSON.stringify(emergencyContacts)
        );
        await AsyncStorage.setItem('kinguardian_demo_alerts_v2', JSON.stringify(activeAlerts));
      } catch (err) {
        console.warn('Failed to save offline state:', err);
      }
    };
    saveState();
  }, [
    user?.id,
    loadedUserId,
    isDemoAccount,
    currentScenario,
    currentBP,
    people,
    medications,
    notifications,
    careTasks,
    records,
    emergencyContacts,
    activeAlerts
  ]);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3500);
  };

  async function runWithSyncLoader<T>(callback: () => Promise<T>): Promise<T> {
    setIsSyncing(true);
    try {
      return await callback();
    } finally {
      setIsSyncing(false);
    }
  }

  // --- EMERGENCY CONTACTS METHODS (M2) ---
  const fetchEmergencyContacts = async (
    userId: string = RAMESH_USER_ID
  ): Promise<EmergencyContact[]> => {
    try {
      const res = await apiClient.contacts.listByUser(userId);
      if (res && res.data && Array.isArray(res.data)) {
        setEmergencyContacts(res.data);
        await AsyncStorage.setItem('kinguardian_contacts', JSON.stringify(res.data));
        return res.data;
      }
    } catch (err: any) {
      console.warn('AppProvider: fetchEmergencyContacts offline fallback:', err?.message || err);
    }
    return emergencyContacts;
  };

  const addEmergencyContact = async (
    userId: string,
    data: EmergencyContactCreate
  ): Promise<EmergencyContact | null> => {
    const validUserId = userId && userId.length === 36 ? userId : RAMESH_USER_ID;
    let created: EmergencyContact;

    try {
      const res = await apiClient.contacts.create(validUserId, data);
      if (res && res.data) {
        created = res.data;
      } else {
        throw new Error('No contact data returned');
      }
    } catch (apiErr: any) {
      console.warn(
        'AppProvider: Backend contacts.create offline fallback:',
        apiErr?.message || apiErr
      );
      created = {
        id: generateUUID(),
        user_id: validUserId,
        name: data.name,
        relationship: data.relationship,
        phone: data.phone,
        email: data.email || null,
        is_primary: !!data.is_primary,
        priority: data.priority || emergencyContacts.length + 1,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      };
    }

    const updatedList = [created, ...emergencyContacts];
    setEmergencyContacts(updatedList);
    try {
      await AsyncStorage.setItem('kinguardian_contacts', JSON.stringify(updatedList));
    } catch (storageErr) {
      console.warn('Failed to save emergency contacts to storage:', storageErr);
    }
    showToast(`Added contact: ${created.name}`);
    return created;
  };

  const updateEmergencyContact = async (
    id: string,
    data: EmergencyContactUpdate
  ): Promise<EmergencyContact | null> => {
    let updated: EmergencyContact | null = null;
    try {
      const res = await apiClient.contacts.update(id, data);
      if (res && res.data) {
        updated = res.data;
      }
    } catch (apiErr: any) {
      console.warn(
        'AppProvider: Backend contacts.update offline fallback:',
        apiErr?.message || apiErr
      );
    }

    const updatedList = emergencyContacts.map((c) => {
      if (c.id === id) {
        const merged: EmergencyContact = {
          ...c,
          name: data.name !== undefined ? data.name : c.name,
          relationship: data.relationship !== undefined ? data.relationship : c.relationship,
          phone: data.phone !== undefined ? data.phone : c.phone,
          email: data.email !== undefined ? data.email : c.email,
          is_primary: data.is_primary !== undefined ? data.is_primary : c.is_primary,
          priority: data.priority !== undefined ? data.priority : c.priority,
          updated_at: new Date().toISOString()
        };
        if (!updated) updated = merged;
        return updated || merged;
      }
      return c;
    });

    setEmergencyContacts(updatedList);
    try {
      await AsyncStorage.setItem('kinguardian_contacts', JSON.stringify(updatedList));
    } catch (storageErr) {
      console.warn('Failed to save emergency contacts to storage:', storageErr);
    }
    showToast('Contact updated successfully');
    return updated;
  };

  const deleteEmergencyContact = async (id: string): Promise<boolean> => {
    try {
      await apiClient.contacts.delete(id);
    } catch (apiErr: any) {
      console.warn(
        'AppProvider: Backend contacts.delete offline fallback:',
        apiErr?.message || apiErr
      );
    }

    const updatedList = emergencyContacts.filter((c) => c.id !== id);
    setEmergencyContacts(updatedList);
    try {
      await AsyncStorage.setItem('kinguardian_contacts', JSON.stringify(updatedList));
    } catch (storageErr) {
      console.warn('Failed to save emergency contacts to storage:', storageErr);
    }
    showToast('Emergency contact removed');
    return true;
  };

  // --- ALERTS & INCIDENTS METHODS (M2) ---
  const fetchAlerts = async (query?: ListAlertsQuery): Promise<AlertIncident[]> => {
    try {
      const res = await apiClient.alerts.list(query);
      if (res && res.data && Array.isArray(res.data)) {
        setActiveAlerts(res.data);
        await AsyncStorage.setItem('kinguardian_alerts', JSON.stringify(res.data));
        return res.data;
      }
    } catch (err: any) {
      console.warn('AppProvider: fetchAlerts offline fallback:', err?.message || err);
    }
    return activeAlerts;
  };

  const createAlert = async (data: AlertCreateInput): Promise<AlertIncident | null> => {
    const validUserId = data.userId && data.userId.length === 36 ? data.userId : RAMESH_USER_ID;
    let created: AlertIncident;

    try {
      const res = await apiClient.alerts.create({
        ...data,
        userId: validUserId
      });
      if (res && res.data) {
        created = res.data;
      } else {
        throw new Error('No alert data returned');
      }
    } catch (apiErr: any) {
      console.warn(
        'AppProvider: Backend alerts.create offline fallback:',
        apiErr?.message || apiErr
      );
      created = {
        id: generateUUID(),
        user_id: validUserId,
        type: data.type,
        severity: data.severity || 'high',
        status: data.status || 'triggered',
        location_coords: data.location_coords || null,
        location_name: data.location_name || null,
        description: data.description,
        metadata: data.metadata || {},
        triggered_at: new Date().toISOString(),
        acknowledged_at: null,
        acknowledged_by: null,
        resolved_at: null,
        resolution_notes: null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      };
    }

    const updatedList = [created, ...activeAlerts.filter((a) => a.id !== created.id)];
    setActiveAlerts(updatedList);
    try {
      await AsyncStorage.setItem('kinguardian_alerts', JSON.stringify(updatedList));
    } catch (storageErr) {
      console.warn('Failed to save alerts to storage:', storageErr);
    }

    // Also push to in-app notification center
    const newNotif: AppNotification = {
      id: `alert-notif-${created.id}`,
      title: `🚨 ${created.severity.toUpperCase()} ALERT: ${created.type.replace(/_/g, ' ')}`,
      message: created.description,
      type: 'alert',
      time: 'Just now',
      read: false,
      recipient: 'coordinator',
      category: 'health_change',
      actionScreen: 'health_dashboard'
    };
    setNotifications((prev) => [newNotif, ...prev]);

    return created;
  };

  const acknowledgeAlert = async (
    id: string,
    acknowledgedBy: string
  ): Promise<AlertIncident | null> => {
    let updated: AlertIncident | null = null;
    try {
      const res = await apiClient.alerts.acknowledge(id, { acknowledged_by: acknowledgedBy });
      if (res && res.data) {
        updated = res.data;
      }
    } catch (apiErr: any) {
      console.warn(
        'AppProvider: Backend alerts.acknowledge offline fallback:',
        apiErr?.message || apiErr
      );
    }

    const updatedList = activeAlerts.map((a) => {
      if (a.id === id) {
        const merged: AlertIncident = {
          ...a,
          status: 'acknowledged',
          acknowledged_by: acknowledgedBy,
          acknowledged_at: new Date().toISOString(),
          updated_at: new Date().toISOString()
        };
        if (!updated) updated = merged;
        return updated || merged;
      }
      return a;
    });

    setActiveAlerts(updatedList);
    try {
      await AsyncStorage.setItem('kinguardian_alerts', JSON.stringify(updatedList));
    } catch (storageErr) {
      console.warn('Failed to save alerts to storage:', storageErr);
    }
    showToast('Alert acknowledged');
    return updated;
  };

  const resolveAlert = async (
    id: string,
    resolutionNotes: string
  ): Promise<AlertIncident | null> => {
    let updated: AlertIncident | null = null;
    try {
      const res = await apiClient.alerts.resolve(id, { resolution_notes: resolutionNotes });
      if (res && res.data) {
        updated = res.data;
      }
    } catch (apiErr: any) {
      console.warn(
        'AppProvider: Backend alerts.resolve offline fallback:',
        apiErr?.message || apiErr
      );
    }

    const updatedList = activeAlerts.map((a) => {
      if (a.id === id) {
        const merged: AlertIncident = {
          ...a,
          status: 'resolved',
          resolution_notes: resolutionNotes,
          resolved_at: new Date().toISOString(),
          updated_at: new Date().toISOString()
        };
        if (!updated) updated = merged;
        return updated || merged;
      }
      return a;
    });

    setActiveAlerts(updatedList);
    try {
      await AsyncStorage.setItem('kinguardian_alerts', JSON.stringify(updatedList));
    } catch (storageErr) {
      console.warn('Failed to save alerts to storage:', storageErr);
    }
    showToast('Alert marked resolved');
    return updated;
  };

  const handleManualBPLog = async (vital: {
    systolic: number;
    diastolic: number;
    note: string;
  }) => {
    const bpCheck = validateBloodPressure(vital.systolic, vital.diastolic);
    if (!bpCheck.valid) {
      showToast(bpCheck.error);
      return;
    }

    await runWithSyncLoader(async () => {
      const targetSubject = people.find((p) => p.id === currentPersonId) || people[0];
      const subjectId = targetSubject?.backendSubjectId || targetSubject?.id || 'dad';
      const loggedEvent = await healthEventService.logVitalEvent(subjectId, {
        systolic: vital.systolic,
        diastolic: vital.diastolic,
        note: vital.note
      });
      if (targetSubject?.backendSubjectId && UUID_REGEX.test(targetSubject.backendSubjectId)) {
        apiClient.fhir
          .createObservation({
            subject_id: targetSubject.backendSubjectId,
            systolic: vital.systolic,
            diastolic: vital.diastolic,
            provider: `Manual Log (${coordinatorName})`
          })
          .catch(() => {});
      }
      setCurrentBP(`${vital.systolic}/${vital.diastolic} mmHg`);
      const newLog = {
        date: 'Today',
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        systolic: vital.systolic,
        diastolic: vital.diastolic,
        source: `Manual Log (${coordinatorName})`,
        note: vital.note
      };
      setBpHistory((prev) => [newLog, ...prev]);
      setRecords((prev) => [loggedEvent, ...prev]);

      // Automatically persist vital spike alert if systolic >= 140
      if (vital.systolic >= 140) {
        createAlert({
          userId: user?.id || RAMESH_USER_ID,
          type: 'bp_spike',
          severity: 'high',
          description: `Systolic BP spike: ${vital.systolic}/${vital.diastolic} mmHg. Note: ${vital.note || 'None'}`
        }).catch((err) => console.warn('createAlert bp_spike error:', err));
      }

      showToast(
        `Logged BP ${vital.systolic}/${vital.diastolic} on behalf of ${targetSubject?.name || 'Parent'}.`
      );
    });
  };

  const handleManualGlucoseLog = async (val: number, note: string) => {
    const gluCheck = validateGlucose(val);
    if (!gluCheck.valid) {
      showToast(gluCheck.error);
      return;
    }

    await runWithSyncLoader(async () => {
      const targetSubject = people.find((p) => p.id === currentPersonId) || people[0];
      const subjectId = targetSubject?.backendSubjectId || targetSubject?.id || 'mom';
      const loggedEvent = await healthEventService.logVitalEvent(subjectId, {
        glucose: val,
        note
      });
      if (targetSubject?.backendSubjectId && UUID_REGEX.test(targetSubject.backendSubjectId)) {
        apiClient.fhir
          .createObservation({
            subject_id: targetSubject.backendSubjectId,
            provider: `Manual Glucose (${val} mg/dL)`
          })
          .catch(() => {});
      }
      setCurrentGlucose(val.toString());
      const newLog = {
        date: 'Today',
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        glucose: val,
        source: `Manual Log (${coordinatorName})`,
        note
      };
      setGlucoseHistory((prev) => [newLog, ...prev]);
      setRecords((prev) => [loggedEvent, ...prev]);
      showToast(
        `Logged fasting sugar ${val} mg/dL on behalf of ${targetSubject?.name || 'Parent'}.`
      );
    });
  };

  const handleConfirmMedication = async (id: string, name: string, taken: boolean) => {
    await runWithSyncLoader(async () => {
      await medicationService.markTaken(id, taken ? 'taken' : 'upcoming');
      const timeLabel = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      setRecords((prev) => {
        const matched = prev.some(
          (rec) => rec.id === id || (name && rec.title.toLowerCase().includes(name.toLowerCase()))
        );
        if (!matched) {
          return [
            {
              id,
              category: 'medications',
              personId: currentPersonId || 'dad',
              title: name,
              subtitle: 'Daily Evening · 8:00 PM',
              date: 'Today',
              status: taken ? `✓ Taken at ${timeLabel}` : 'Active • Scheduled 8:00 PM IST',
              tag: primaryParentName,
              icon: 'pill',
              iconBgColor: 'bg-blue-50',
              iconColor: 'text-[#007aff]'
            },
            ...prev
          ];
        }
        return prev.map((rec) => {
          if (rec.id === id || (name && rec.title.toLowerCase().includes(name.toLowerCase()))) {
            return {
              ...rec,
              status: taken ? `✓ Taken at ${timeLabel}` : 'Active • Scheduled 8:00 PM IST'
            };
          }
          return rec;
        });
      });
      setMedications((prev) => {
        const matched = prev.some(
          (m) => m.id === id || (name && m.name.toLowerCase() === name.toLowerCase())
        );
        if (!matched) {
          return [
            {
              id,
              personId: currentPersonId || 'dad',
              name,
              dose: '20 mg',
              frequency: 'Daily Evening',
              scheduledTime: '8:00 PM',
              adherencePercent: 100,
              status: taken ? 'taken' : 'upcoming'
            },
            ...prev
          ];
        }
        return prev.map((m) =>
          m.id === id || (name && m.name.toLowerCase() === name.toLowerCase())
            ? { ...m, status: taken ? 'taken' : 'upcoming' }
            : m
        );
      });

      const newLog: SyncLog = {
        id: `slog-med-${Date.now()}`,
        time: timeLabel,
        device: 'Manual Checklist',
        status: 'synced',
        value: taken ? `✓ Confirmed ${name} at ${timeLabel}` : `Unchecked: ${name}`,
        user: `${primaryParentName} (Parent)`
      };
      setSyncLogs((prev) => [newLog, ...prev]);

      if (taken) {
        const medNotif: AppNotification = {
          id: `sim-notif-med-${Date.now()}`,
          title: 'Medication Adherence Sync',
          message: `${primaryParentName} marked ${name} as taken at ${timeLabel}.`,
          type: 'sync',
          time: timeLabel,
          read: false
        };
        setNotifications((prev) => [medNotif, ...prev]);
      }

      showToast(taken ? `Confirmed ${name} taken!` : `Reset ${name} status.`);
    });
  };

  const handleParentCheckIn = async (
    status: 'Good' | 'Tired' | 'Unwell',
    note?: string,
    idempotencyKey?: string
  ) => {
    await runWithSyncLoader(async () => {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      const updatedPerson = await familyService.updateCheckIn('dad', status);
      const targetSubject = people.find((p) => p.id === currentPersonId) || people[0];
      const subjectUuid =
        targetSubject?.backendSubjectId ||
        (user?.id && UUID_REGEX.test(user.id) ? user.id : undefined);
      const noteText = note?.trim() || `Logged ${status} check-in`;
      const severity: 'low' | 'medium' | 'high' | 'critical' =
        status === 'Unwell'
          ? /chest|breath|dizzy|fall|pain|uncomfortable/i.test(noteText)
            ? 'critical'
            : 'high'
          : status === 'Tired'
            ? 'medium'
            : 'low';

      if (subjectUuid && UUID_REGEX.test(subjectUuid)) {
        const mappedFeeling = status === 'Good' ? 'good' : status === 'Tired' ? 'okay' : 'not_well';
        await postCareApi(`/subjects/${subjectUuid}/check-ins`, 'POST', {
          feeling: mappedFeeling,
          note: noteText,
          severity,
          actor_id: user?.id || subjectUuid,
          idempotency_key: idempotencyKey || `chk-${subjectUuid}-${Date.now()}`
        });
      }

      // Clear active check-in request notification and add coordinator confirmation/alert notification
      setNotifications((prev) => [
        {
          id: `notif-checkin-${Date.now()}`,
          title:
            status === 'Unwell'
              ? `Urgent: ${primaryParentName} reported Not Well`
              : `${primaryParentName} checked in`,
          message:
            status === 'Unwell'
              ? `${noteText} (Severity: ${severity.toUpperCase()})`
              : `Feeling ${status}. Family circle has been updated.`,
          type: status === 'Unwell' ? 'alert' : 'info',
          time: 'Just now',
          read: false,
          recipient: 'coordinator'
        },
        ...prev.map((n) =>
          n.recipient === 'parent' && n.category === 'kinguardian_request'
            ? { ...n, read: true }
            : n
        )
      ]);
      showToast(
        status === 'Unwell'
          ? `Urgent check-in sent (${severity.toUpperCase()}) — ${coordinatorName.split(' ')[0] || 'family'} alerted.`
          : `Check-in saved — ${coordinatorName.split(' ')[0] || 'family'} has been updated.`
      );

      // If Dad says Good, clear the active guardian-moment scenario
      if (currentScenario === 'guardian-moment' && status === 'Good') {
        setCurrentScenario('normal');
        setCurrentBP('120/80 mmHg');
      }

      setPeople((prev) =>
        prev.map((p) => {
          if (p.id === (targetSubject?.id || 'dad') || p.id === 'dad') {
            return {
              ...p,
              ...updatedPerson,
              id: p.id,
              backendSubjectId: p.backendSubjectId,
              wellbeingStatus: status === 'Good' ? ('doing-well' as const) : ('attention' as const),
              currentStatus: status === 'Good' ? 'Good — feeling well' : `Feels ${status}`,
              lastCheckIn: 'Today'
            };
          }
          return p;
        })
      );

      const newLog: SyncLog = {
        id: `slog-checkin-${Date.now()}`,
        time: 'Just now',
        device: 'Wellbeing Sync',
        status: 'synced',
        value: `Check-in: ${primaryParentName} feels ${status}`,
        user: `${primaryParentName} (Dad)`
      };
      setSyncLogs((prev) => [newLog, ...prev]);

      let checkinNotif: AppNotification;
      if (status === 'Tired') {
        checkinNotif = {
          id: `sim-notif-check-${Date.now()}`,
          title: `Care Alert: ${primaryParentName} (Dad)`,
          message:
            'Dad logged feeling Tired 😴. Chennai weather is currently 39°C. Tap to message Suresh.',
          type: 'alert',
          time: 'Just now',
          read: false,
          actionScreen: 'chat_view'
        };
      } else if (status === 'Unwell') {
        checkinNotif = {
          id: `sim-notif-check-${Date.now()}`,
          title: 'Critical Care Warning: Dad Unwell',
          message: `${primaryParentName} logged feeling Unwell 🤒. Click to trigger emergency summary check.`,
          type: 'alert',
          time: 'Just now',
          read: false,
          actionScreen: 'health_dashboard'
        };

        // Automatically record unwell alert to backend PostgreSQL
        createAlert({
          userId: RAMESH_USER_ID,
          type: 'general_emergency',
          severity: 'critical',
          description: `Parent ${primaryParentName} reported feeling Unwell in check-in.`
        }).catch((err) => console.warn('createAlert unwell error:', err));
      } else {
        checkinNotif = {
          id: `sim-notif-check-${Date.now()}`,
          title: 'Check-in Sync: Dad',
          message: 'Dad checked in: Feeling Good 😊. All active sync metrics normal.',
          type: 'info',
          time: 'Just now',
          read: false
        };
      }

      setNotifications((prev) => [checkinNotif, ...prev]);
      showToast(`Logged status: Feeling ${status}`);
    });
  };

  const addParent = async (payload: {
    name: string;
    relationship?: string;
    city?: string;
    countryCode?: string;
    timezone?: string;
    age?: number;
    phone?: string;
  }) => {
    await runWithSyncLoader(async () => {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      const newMember = await familyService.addParent(payload);
      // Ensure a family exists for this coordinator and link the parent subject (FAM-001)
      let familyId: string | undefined;
      try {
        const famKey = `@kinguardian_${user?.id || 'guest'}_family_id`;
        familyId = (await AsyncStorage.getItem(famKey)) || undefined;
        if (!familyId) {
          const famRes = await apiClient.families.create(
            `${coordinatorName}'s Care Circle`,
            user?.id
          );
          if (famRes?.data?.id) {
            familyId = famRes.data.id;
            await AsyncStorage.setItem(famKey, familyId);
            setActiveFamilyId(familyId);
            setUserFamilies((prev) =>
              prev.some((f) => f.id === familyId)
                ? prev
                : [
                    ...prev,
                    {
                      id: familyId!,
                      name: famRes.data?.name || `${coordinatorName}'s Care Circle`,
                      invite_code: famRes.data?.invite_code,
                      coordinator_name: coordinatorName
                    }
                  ]
            );
          }
        }
      } catch {
        // Offline fallback preserved
      }

      // Persist to PostgreSQL care_subjects + family_memberships tables
      const dbSubject = await postCareApi('/subjects', 'POST', {
        family_id: familyId || null,
        name: payload.name,
        relationship: payload.relationship || 'Parent',
        age: payload.age || 65,
        city: payload.city || 'Chennai',
        country: 'India',
        timezone: payload.timezone || 'Asia/Kolkata',
        phone: payload.phone
      });
      if (dbSubject?.data?.id) {
        newMember.backendSubjectId = dbSubject.data.id;
      }
      setPeople((prev) => {
        const newNameKey = (newMember.name || '').trim().toLowerCase();
        const newRelKey = (newMember.relationship || newMember.relation || '').trim().toLowerCase();
        const filtered = prev.filter((p) => {
          if (p.id === newMember.id) return false;
          if (newMember.backendSubjectId && p.backendSubjectId === newMember.backendSubjectId) {
            return false;
          }
          const pNameKey = (p.name || '').trim().toLowerCase();
          const pRelKey = (p.relationship || p.relation || '').trim().toLowerCase();
          if (newNameKey && pNameKey === newNameKey && pRelKey === newRelKey) {
            return false;
          }
          return true;
        });
        return [...filtered, newMember];
      });
      setCurrentPersonId((prevId) => prevId || newMember.id);
      showToast(`Connected ${payload.name} (${payload.relationship || 'Parent'}) successfully.`);
    });
  };

  const handleUploadDocument = async (newDoc: DocumentItem) => {
    await runWithSyncLoader(async () => {
      const uploadedDoc = await documentService.uploadDocument(newDoc);
      setDocuments((prev) => [uploadedDoc, ...prev]);

      const targetSubject = people.find((p) => p.id === currentPersonId) || people[0];
      const subjectId = targetSubject?.backendSubjectId || user?.id || 'dad';
      const safeFilename = `${newDoc.name.toLowerCase().replace(/\s+/g, '_')}.jpg`;
      await apiClient.documents
        .validateUpload({
          subject_id: subjectId,
          filename: safeFilename,
          mime_type: 'image/jpeg',
          size_bytes: 1400000,
          category: newDoc.category || 'prescription',
          actor_id: user?.id
        })
        .catch(() => {});
      const refRes = await apiClient.documents
        .createReference({
          subject_id: subjectId,
          family_id: activeFamilyId,
          title: newDoc.name,
          category: newDoc.category || 'lab_report',
          filename: safeFilename,
          mime_type: 'image/jpeg',
          size_bytes: 1400000,
          summary: newDoc.summary,
          uploaded_by: newDoc.uploader,
          shared_with_coordinator: true
        })
        .catch(() => null);

      if (refRes?.data?.id) {
        apiClient.documents
          .processReference(String(refRes.data.id), 'ready')
          .then((procRes) => {
            if (procRes?.data?.processing_status === 'ready') {
              setDocuments((prev) =>
                prev.map((d) => (d.id === uploadedDoc.id ? { ...d, status: 'parsed' } : d))
              );
            }
          })
          .catch(() => {});
      }

      setNotifications((prev) => [
        {
          id: `notif-doc-${Date.now()}`,
          title: `New report shared: ${newDoc.name}`,
          message: newDoc.summary || `${primaryParentName} shared a new document via FileNest.`,
          type: 'info',
          time: 'Just now',
          read: false,
          recipient: 'coordinator',
          actionScreen: 'search_records',
          actionText: 'Open Records'
        },
        ...prev
      ]);

      const docRecord: HealthRecordItem = {
        id: `rec-doc-${Date.now()}`,
        category: 'documents',
        personId: 'dad',
        title: `OCR Snapshot Ingested: ${newDoc.name}`,
        subtitle: `${newDoc.uploader} • Description: ${newDoc.summary}`,
        date: 'Just now',
        status: 'Parsed',
        tag: 'Camera Ingest',
        icon: 'description',
        iconBgColor: 'bg-[#d9e3f6]',
        iconColor: 'text-[#464554]'
      };
      setRecords((prev) => [docRecord, ...prev]);

      const newLog: SyncLog = {
        id: `slog-doc-${Date.now()}`,
        time: 'Just now',
        device: 'Camera Ingestion',
        status: 'synced',
        value: `Document snapshot upload finalized: ${newDoc.name}`,
        user: `${primaryParentName} (Dad)`
      };
      setSyncLogs((prev) => [newLog, ...prev]);

      const docNotif: AppNotification = {
        id: `sim-notif-doc-${Date.now()}`,
        title: 'New Health Document Uploaded',
        message: `Dad (${primaryParentName}) uploaded a new Cardiology paper snapshot. Click to read AI analysis.`,
        type: 'info',
        time: 'Just now',
        read: false,
        actionScreen: 'search_records'
      };
      setNotifications((prev) => [docNotif, ...prev]);
      showToast('Document transmitted to London Vault!');
    });
  };

  const handleAddMedication = async (med: { name: string; dosage: string; person: string }) => {
    if (!consentApproved) {
      showToast('Permission denied: Medication-management consent is required.');
      return;
    }
    const targetSubject =
      people.find(
        (p) =>
          p.name.toLowerCase() === med.person.toLowerCase() ||
          p.id === med.person ||
          (p.relationship || '').toLowerCase().includes(med.person.toLowerCase())
      ) ||
      people.find((p) => p.id === currentPersonId) ||
      people[0];
    const targetPersonId =
      targetSubject?.id || (med.person.toLowerCase().includes('dad') ? 'dad' : 'mom');
    if (targetSubject?.backendSubjectId && UUID_REGEX.test(targetSubject.backendSubjectId)) {
      try {
        await apiClient.medications.updateDefinition(targetSubject.backendSubjectId, {
          medication_name: med.name,
          dose: med.dosage,
          action: 'create'
        });
      } catch (err: any) {
        if (
          err?.status === 403 ||
          String(err?.message || '')
            .toLowerCase()
            .includes('permission')
        ) {
          showToast('Permission denied: You lack medication-management permission.');
          return;
        }
      }
    }

    const newMedId = `med-${Date.now()}`;
    setMedications((prev) => [
      {
        id: newMedId,
        personId: targetPersonId,
        name: med.name,
        dose: med.dosage,
        frequency: 'Daily',
        scheduledTime: '8:00 AM',
        status: 'upcoming',
        adherencePercent: 100
      },
      ...prev
    ]);
    const medRec: HealthRecordItem = {
      id: newMedId,
      category: 'medications',
      personId: targetPersonId,
      title: med.name,
      subtitle: `${med.dosage} • Prescribed medication`,
      date: 'Today',
      status: 'Active schedule',
      tag: targetSubject?.name || med.person,
      icon: 'pill',
      iconBgColor: 'bg-[#86f2e4]/30',
      iconColor: 'text-[#006a61]'
    };
    setRecords((prev) => [medRec, ...prev]);
    showToast(`Added ${med.name} dosage schedule.`);
  };

  const handleAddAppointment = (appt: {
    specialty: string;
    doctor: string;
    date: string;
    time: string;
  }) => {
    const apptRec: HealthRecordItem = {
      id: `appt-${Date.now()}`,
      category: 'appointments',
      personId: currentPersonId,
      title: `${appt.specialty} Consultation`,
      subtitle: `${appt.doctor} • ${appt.date} at ${appt.time}`,
      date: appt.date,
      status: 'Scheduled',
      tag:
        currentPersonId === 'dad' ? `${primaryParentName} (Dad)` : `${secondaryParentName} (Mom)`,
      icon: 'calendar',
      iconBgColor: 'bg-rose-50',
      iconColor: 'text-[#ff3b30]'
    };
    setRecords((prev) => [apptRec, ...prev]);

    const targetPerson = people.find((p) => p.id === currentPersonId) || people[0];
    const parentTz =
      targetPerson?.timezone ||
      getTimezoneForLocation(targetPerson?.city || 'Chennai', targetPerson?.country || 'India');
    const scheduledAtIso = buildParentLocalAppointmentIso(appt.date, appt.time, parentTz);

    const newAppt: Appointment = {
      id: `appt-new-${Date.now()}`,
      personId: currentPersonId,
      doctorName: appt.doctor,
      specialty: appt.specialty,
      date: appt.date,
      time: appt.time,
      location: 'Apollo Clinic, Chennai',
      status: 'upcoming'
    };
    setAppointments((prev) => [newAppt, ...prev]);

    const subjectUuid = targetPerson?.backendSubjectId;
    if (subjectUuid && UUID_REGEX.test(subjectUuid)) {
      postCareApi(`/subjects/${subjectUuid}/appointments`, 'POST', {
        title: `${appt.specialty} Consultation`,
        doctor_name: appt.doctor,
        clinic_name: 'Apollo Clinic, Chennai',
        scheduled_at: scheduledAtIso,
        timezone: parentTz
      }).catch(() => {});
    }
    showToast(`Scheduled ${appt.specialty} appointment with ${appt.doctor}.`);
  };

  const handleAddContextNote = (note: string) => {
    const noteRec: HealthRecordItem = {
      id: `symptom-${Date.now()}`,
      category: 'symptoms',
      personId: currentPersonId,
      title: 'Proxy caregiver log',
      subtitle: note,
      date: 'Just now',
      status: 'Shared',
      tag: currentPersonId === 'dad' ? 'Dad' : 'Mom',
      icon: 'add_comment',
      iconBgColor: 'bg-[#e6eeff]',
      iconColor: 'text-[#2a14b4]'
    };
    setRecords((prev) => [noteRec, ...prev]);
    showToast('Injected context note to clinical history.');
  };

  // --- PARENT MEDICAL RECORDS ---
  const [medicalProfiles, setMedicalProfiles] = useState<Record<string, MedicalProfile>>({});
  const [medicalLoadedFor, setMedicalLoadedFor] = useState<string | null>(null);
  const medicalStorageKey = user
    ? isDemoAccount
      ? 'kinguardian_demo_medical_profiles_v1'
      : `@kinguardian_${user.id}_medical_profiles`
    : null;

  useEffect(() => {
    let cancelled = false;
    setMedicalLoadedFor(null);
    if (!medicalStorageKey) {
      setMedicalProfiles({});
      return;
    }
    AsyncStorage.getItem(medicalStorageKey)
      .then((stored) => {
        if (cancelled) return;
        setMedicalProfiles(stored ? JSON.parse(stored) : {});
        setMedicalLoadedFor(medicalStorageKey);
      })
      .catch(() => {
        if (cancelled) return;
        setMedicalProfiles({});
        setMedicalLoadedFor(medicalStorageKey);
      });
    return () => {
      cancelled = true;
    };
  }, [medicalStorageKey]);

  useEffect(() => {
    if (!medicalStorageKey || medicalLoadedFor !== medicalStorageKey) return;
    AsyncStorage.setItem(medicalStorageKey, JSON.stringify(medicalProfiles)).catch((err) =>
      console.warn('Failed to save medical profiles:', err)
    );
  }, [medicalProfiles, medicalLoadedFor, medicalStorageKey]);

  const updateMedicalProfile = (personId: string, patch: Partial<MedicalProfile>) => {
    setMedicalProfiles((prev) => {
      const person = people.find((p) => p.id === personId);
      const base = prev[personId] || createEmptyMedicalProfile(personId, person?.conditions || []);
      return { ...prev, [personId]: { ...base, ...patch, personId } };
    });
  };

  const addMedicalRecord = (input: MedicalRecordInput): boolean => {
    const title = input.title.trim();
    if (!input.personId || !title) {
      showToast('Please enter a title for the medical record.');
      return false;
    }
    const record: HealthRecordItem = {
      id: `medrec-${Date.now()}`,
      category: MEDICAL_RECORD_CATEGORY,
      personId: input.personId,
      title,
      subtitle: [input.provider?.trim(), input.date.trim()].filter(Boolean).join(' • '),
      details: input.notes?.trim() || undefined,
      date: input.date.trim() || new Date().toLocaleDateString(),
      status: 'Saved',
      tag: input.type,
      icon: 'description',
      iconBgColor: 'bg-[#e6eeff]',
      iconColor: 'text-[#2a14b4]'
    };
    setRecords((prev) => [record, ...prev]);
    showToast(`${input.type} saved to ${getPersonName(input.personId)}'s medical records.`);
    return true;
  };

  const removeMedicalRecord = (recordId: string) => {
    setRecords((prev) => prev.filter((r) => r.id !== recordId));
    showToast('Medical record removed.');
  };

  // --- USER SPECIFIED STATE MUTATIONS ---
  const markMedicationTaken = async (medicationId: string) => {
    await runWithSyncLoader(async () => {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      const updated = await medicationService.markTaken(medicationId, 'taken');
      const medItem = medications.find((m) => m.id === medicationId);
      const targetSubject =
        people.find((p) => p.id === (medItem?.personId || currentPersonId)) || people[0];
      const subjectUuid = targetSubject?.backendSubjectId;
      if (subjectUuid && UUID_REGEX.test(subjectUuid)) {
        postCareApi(`/subjects/${subjectUuid}/medications/adherence`, 'POST', {
          medication_name: medItem?.name || updated.name || 'Medication',
          dose: medItem?.dose || '',
          scheduled_time: medItem?.scheduledTime || '',
          status: 'taken',
          confirmed_by: user?.name || coordinatorName,
          idempotency_key: `med-${medicationId}-${new Date().toISOString().slice(0, 13)}`
        });
      }
      setMedications((prev) =>
        prev.map((m) => (m.id === medicationId ? { ...m, status: 'taken' } : m))
      );

      // Mark parent medication reminders as read
      setNotifications((prev) =>
        prev.map((n) =>
          n.recipient === 'parent' && n.category === 'medication_reminder'
            ? { ...n, read: true }
            : n
        )
      );

      // Update coordinator records view status to "✓ Confirmed at 8:05 PM"
      setRecords((prev) =>
        prev.map((rec) => {
          if (rec.id === medicationId || rec.id === 'rec-5') {
            return {
              ...rec,
              status: '✓ Confirmed at 8:05 PM'
            };
          }
          return rec;
        })
      );

      // Ingest a new coordinator notification
      const medNotif: AppNotification = {
        id: `sync-notif-med-${Date.now()}`,
        title: 'Medication Adherence Sync',
        message: "Dad's medication was confirmed.",
        type: 'sync',
        time: '8:05 PM',
        read: false
      };
      setNotifications((prev) => [medNotif, ...prev]);

      showToast(`Medication ${updated.name} marked as taken.`);
    });
  };

  const markMedicationMissed = async (medicationId: string) => {
    await runWithSyncLoader(async () => {
      const updated = await medicationService.markTaken(medicationId, 'missed');
      setMedications((prev) =>
        prev.map((m) => (m.id === medicationId ? { ...m, status: 'missed' } : m))
      );
      showToast(`Medication ${updated.name} marked as missed.`);
    });
  };

  const sendMedicationReminder = async (medicationId: string) => {
    await runWithSyncLoader(async () => {
      await medicationService.sendReminder(medicationId);
      const med = medications.find((m) => m.id === medicationId);
      const targetSubject = people.find((p) => p.id === 'dad') || people[0];
      if (targetSubject?.backendSubjectId && UUID_REGEX.test(targetSubject.backendSubjectId)) {
        await apiClient.medications
          .sendReminder(targetSubject.backendSubjectId, {
            medication_name: med?.name || 'Atorvastatin 20mg',
            channel: 'sms',
            actor_id: user?.id
          })
          .catch(() => {});
      }

      const parentNotif: AppNotification = {
        id: `scen-notif-remind-${Date.now()}`,
        title: `${coordinatorName} sent you a reminder. ❤️`,
        message: `Did you take your ${med?.name || 'evening medication'}?`,
        type: 'reminder',
        time: 'Just now',
        read: false,
        recipient: 'parent',
        category: 'medication_reminder'
      };
      setNotifications((prev) => [parentNotif, ...prev]);

      showToast(`Reminder SMS transmitted for ${med?.name || 'Medication'}.`);
    });
  };

  const addCheckIn = async (status: 'Good' | 'Tired' | 'Unwell') => {
    await handleParentCheckIn(status);
  };

  const uploadDocument = async (newDoc: HealthDocument) => {
    await handleUploadDocument(newDoc);
  };

  const completeCareTask = async (taskId: string) => {
    await runWithSyncLoader(async () => {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      setCareTasks((prev) =>
        prev.map((t) => (t.id === taskId ? { ...t, status: 'completed' } : t))
      );
      const task = careTasks.find((t) => t.id === taskId);
      if (UUID_REGEX.test(taskId)) {
        postCareApi(`/care/tasks/${taskId}/complete`, 'PATCH');
      }

      const newLog: SyncLog = {
        id: `slog-task-${Date.now()}`,
        time: 'Just now',
        device: 'Care Team portal',
        status: 'synced',
        value: `Task completed: ${task?.title || 'Care Task'}`,
        user: 'Suresh Kumar'
      };
      setSyncLogs((prev) => [newLog, ...prev]);
      showToast('Task marked as completed.');
    });
  };

  const assignCareTask = async (task: CareTask) => {
    await runWithSyncLoader(async () => {
      const targetSubject = people.find((p) => p.id === task.personId) || people[0];
      const subjectUuid = targetSubject?.backendSubjectId;
      const idemKey = `task-${subjectUuid || task.personId}-${task.title
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')}-${(task.assignedTo || 'unassigned')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')}`;
      const dbTask = await postCareApi('/care/tasks', 'POST', {
        family_id: activeFamilyId && UUID_REGEX.test(activeFamilyId) ? activeFamilyId : undefined,
        subject_id: subjectUuid && UUID_REGEX.test(subjectUuid) ? subjectUuid : undefined,
        title: task.title,
        assigned_to: task.assignedTo,
        priority: task.priority || 'medium',
        due_at: task.dueAt,
        idempotency_key: idemKey
      });
      const persistedTask: CareTask = dbTask?.data?.id ? { ...task, id: dbTask.data.id } : task;
      setCareTasks((prev) =>
        prev.some(
          (t) =>
            t.id === persistedTask.id ||
            (t.title.toLowerCase() === persistedTask.title.toLowerCase() &&
              t.assignedTo.toLowerCase() === persistedTask.assignedTo.toLowerCase() &&
              t.personId === persistedTask.personId)
        )
          ? prev
          : [...prev, persistedTask]
      );
      const newLog: SyncLog = {
        id: `slog-task-${Date.now()}`,
        time: 'Just now',
        device: 'Coordinator portal',
        status: 'synced',
        value: `Assigned new task: ${task.title} to ${task.assignedTo}`,
        user: coordinatorName
      };
      setSyncLogs((prev) => [newLog, ...prev]);
      showToast(`Assigned task: ${task.title}`);
    });
  };

  const sendFamilyMessage = (text: string) => {
    handleSendMessage(text);
  };

  const addHealthEvent = (event: HealthEvent) => {
    setRecords((prev) => [event as HealthRecordItem, ...prev]);
    showToast(`Health Event recorded: ${event.title}`);
  };

  const handleTriggerSimulation = (type: 'bp_spike' | 'missed_med' | 'cgm_sync' | 'suresh_log') => {
    let newNotif: AppNotification;

    if (type === 'bp_spike') {
      setCurrentBP('142/90 mmHg');
      const newLog = {
        date: 'Today',
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        systolic: 142,
        diastolic: 90,
        source: 'Omron Monitor',
        note: 'Simulated BP spike'
      };
      setBpHistory((prev) => [newLog, ...prev]);

      newNotif = {
        id: `sim-notif-${Date.now()}`,
        title: 'BP Spiking Alert (Dad)',
        message: `${primaryParentName}’s evening blood pressure increased to 142/90 mmHg. KinGuardian suggests checking room temperature.`,
        type: 'alert',
        time: 'Just now',
        read: false,
        actionText: 'Analyze Vitals',
        actionScreen: 'vitals_detail',
        actionData: 'dad'
      };
    } else if (type === 'missed_med') {
      newNotif = {
        id: `sim-notif-${Date.now()}`,
        title: 'Medication Non-Adherence Alert',
        message: `Dad (${primaryParentName}) has not checked off his morning Amlodipine 5mg dose. (Scheduled 2h ago).`,
        type: 'reminder',
        time: 'Just now',
        read: false,
        actionText: 'View Med Schedule',
        actionScreen: 'care_view'
      };
    } else if (type === 'cgm_sync') {
      setCurrentGlucose('108');
      const newLog = {
        date: 'Today',
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        glucose: 108,
        source: 'Dexcom G7 CGM',
        note: 'Continuous stream sync'
      };
      setGlucoseHistory((prev) => [newLog, ...prev]);

      newNotif = {
        id: `sim-notif-${Date.now()}`,
        title: 'CGM Sensor Stream Ingestion',
        message:
          'Martha (Mom) fasting glucose is 108 mg/dL. All metabolic trend markers are optimal.',
        type: 'sync',
        time: 'Just now',
        read: false,
        actionText: 'View CGM Graph',
        actionScreen: 'vitals_detail',
        actionData: 'mom'
      };
    } else {
      newNotif = {
        id: `sim-notif-${Date.now()}`,
        title: 'Caregiver Update: Suresh',
        message: 'Suresh completed Dad’s morning walking path. Vitals logged normal.',
        type: 'info',
        time: 'Just now',
        read: false,
        actionText: 'Open Chat',
        actionScreen: 'chat_view'
      };
    }

    setNotifications((prev) => [newNotif, ...prev]);
    showToast(`Simulation triggered: ${newNotif.title}`);
  };

  const handleWearableSyncRefresh = () => {
    setIsSyncing(true);
    showToast('Starting cloud synchronization...');
    setTimeout(() => {
      setIsSyncing(false);
      showToast('Ingested 4 connected devices.');
      const newLog: SyncLog = {
        id: `slog-refresh-${Date.now()}`,
        time: 'Just now',
        device: 'Cloud Gateway',
        status: 'synced',
        value: 'Completed ambulatory sensor sweeps: 0 errors',
        user: 'System Ingest'
      };
      setSyncLogs((prev) => [newLog, ...prev]);
    }, 1500);
  };

  const handleSendMessage = (text: string) => {
    const now = new Date();
    const localTime = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const tzParts = new Intl.DateTimeFormat('en-US', { timeZoneName: 'short' }).formatToParts(now);
    const tzLabel = tzParts.find((p) => p.type === 'timeZoneName')?.value || '';

    const newMsg: ChatMessage = {
      id: Date.now().toString(),
      sender: 'user',
      senderName: user?.name ? `${user.name} (You)` : 'You',
      senderAvatar:
        user?.avatarUrl ||
        'https://lh3.googleusercontent.com/aida-public/AB6AXuBjb58pDYmLPOvRb2C93qIwVmN3Z3qZ__ljM1T9ZSdVoVI9ovH8x3UkvVX2km1jcc-lJDB8XKVXGhKX0bZL8qDi2s9jgC8eOKs1TubpaykQObp6xTg11e7t9fDFBiO9G_knt_Iu91RQ6oYuQGrd_EwUBKvQprl0XXO1mrgZ2LripRVXQ9ztlZOQr21ScUbgnP5iva9lVWOYFTQ4E6180FpDmnFn1lhIDcG8awhKsT88RjoTEgkPxtmV',
      text,
      timestamp: tzLabel ? `${localTime} ${tzLabel}` : localTime
    };
    setChatMessages((prev) => [...prev, newMsg]);
  };

  const handleMarkRead = (id: string) => {
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(id)) {
      postCareApi(`/notifications/${id}/read`, 'POST', {}).catch(() => {});
    }
  };

  const handleDismissNotification = (id: string) => {
    setNotifications((prev) => prev.filter((n) => n.id !== id));
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(id)) {
      postCareApi(`/notifications/${id}/dismiss`, 'POST', {}).catch(() => {});
    }
  };

  const handleClearAllNotifications = () => {
    setNotifications([]);
  };

  const handleResetLoop = () => {
    setCurrentLoopStep(0);
    setCurrentBP('138/88 mmHg');
    setObservations(INITIAL_OBSERVATIONS);
    showToast('Walkthrough simulation reset.');
  };

  // Hydrate & expire stale granular consents for current family/user
  useEffect(() => {
    let active = true;
    const scopeKey = activeFamilyId || user?.id || 'default';
    loadConsentState(scopeKey).then(async ({ grants, auditLog }) => {
      if (!active) return;
      const expiredRes = expireStaleConsents(
        grants,
        auditLog,
        user?.id || 'system',
        user?.name || 'System'
      );
      setMemberConsents(expiredRes.grants);
      setConsentAuditLog(expiredRes.auditLog);
      if (expiredRes.expiredGrantIds.length > 0) {
        await saveConsentState(scopeKey, expiredRes.grants, expiredRes.auditLog);
        setConsentCacheVersion((v) => v + 1);
      }
    });
    const unsubscribe = onConsentCacheInvalidated(() => {
      if (active) {
        setConsentCacheVersion((v) => v + 1);
      }
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [activeFamilyId, user?.id, user?.name]);

  const grantOrUpdateMemberConsent = async (params: {
    granteeId: string;
    granteeName: string;
    granteeRole: string;
    scopes: ConsentScopesMap;
    expiresInSeconds?: number | null;
  }) => {
    const scopeKey = activeFamilyId || user?.id || 'default';
    const subjectId = primaryParent?.backendSubjectId || primaryParent?.id || user?.id || RAMESH_USER_ID;
    const familyId = activeFamilyId || 'kinguardian-family-01';
    const res = await upsertMemberConsent(memberConsents, consentAuditLog, {
      familyId,
      subjectId,
      actorId: user?.id || RAMESH_USER_ID,
      actorName: user?.name || primaryParentName,
      granteeId: params.granteeId,
      granteeName: params.granteeName,
      granteeRole: params.granteeRole,
      scopes: params.scopes,
      expiresInSeconds: params.expiresInSeconds
    });
    setMemberConsents(res.grants);
    setConsentAuditLog(res.auditLog);
    setConsentApproved(res.grants.some((g) => g.status === 'active'));
    setConsentCacheVersion((v) => v + 1);
    await saveConsentState(scopeKey, res.grants, res.auditLog);
  };

  const revokeMemberConsent = async (granteeId: string, granteeName: string, reason?: string) => {
    const scopeKey = activeFamilyId || user?.id || 'default';
    const subjectId = primaryParent?.backendSubjectId || primaryParent?.id || user?.id || RAMESH_USER_ID;
    const familyId = activeFamilyId || 'kinguardian-family-01';
    const res = await revokeMemberConsentInService(memberConsents, consentAuditLog, {
      familyId,
      subjectId,
      actorId: user?.id || RAMESH_USER_ID,
      actorName: user?.name || primaryParentName,
      granteeId,
      granteeName,
      reason
    });
    setMemberConsents(res.grants);
    setConsentAuditLog(res.auditLog);
    setConsentApproved(res.grants.some((g) => g.status === 'active'));
    setConsentCacheVersion((v) => v + 1);
    await saveConsentState(scopeKey, res.grants, res.auditLog);
  };

  const hasConsentFor = (category: ConsentCategory, granteeId?: string): boolean => {
    if (!consentApproved && memberConsents.length === 0) {
      return false;
    }
    const targetGrantee = granteeId || user?.id || ANJALI_USER_ID;
    return hasConsentScope(memberConsents, targetGrantee, category, Date.now(), consentApproved);
  };

  const handleAdvanceLoop = () => {
    const nextStep = currentLoopStep === 7 ? 0 : currentLoopStep + 1;
    setCurrentLoopStep(nextStep);

    if (nextStep === 0) {
      handleResetLoop();
      return;
    }

    if (nextStep === 1) {
      setCurrentBP('142/90 mmHg');
      const newLog = {
        date: 'Today',
        time: 'Just now',
        systolic: 142,
        diastolic: 90,
        source: 'Omron Monitor',
        note: 'Walkthrough Spike'
      };
      setBpHistory((prev) => [newLog, ...prev]);
      showToast(`Step 1: BP spike event logged for ${primaryParentName}.`);
    } else if (nextStep === 2) {
      const logItem: SyncLog = {
        id: `loop-slog-${Date.now()}`,
        time: 'Just now',
        device: 'Omron Monitor',
        status: 'synced',
        value: `Elevated BP reading stored: 142/90 mmHg for ${primaryParentName}`,
        user: primaryParentName
      };
      setSyncLogs((prev) => [logItem, ...prev]);
      showToast('Step 2: Shared state database updated.');
    } else if (nextStep === 3) {
      setObservations((prev) => ({
        ...prev,
        dad: {
          ...prev.dad,
          primaryStatement: `I noticed ${primaryParentName}'s BP rose to 142/90 mmHg. The data shows this is different from ${primaryParentName}'s usual pattern. You may want to discuss this with his doctor.`,
          highlightText:
            'Systolic readings rose by 12% alongside a 35% decrease in outdoor step recovery.'
        }
      }));
      showToast('Step 3: KinGuardian AI clinical reasoning computed.');
    } else if (nextStep === 4) {
      const loopNotif: AppNotification = {
        id: `loop-notif-${Date.now()}`,
        title: `Care Alert: ${primaryParentName}`,
        message: `I noticed ${primaryParentName}’s BP rose to 142/90 mmHg. The data shows this is different from ${primaryParentName}’s usual pattern. You may want to discuss this with his doctor.`,
        type: 'alert',
        time: 'Just now',
        read: false,
        actionScreen: 'chat_view'
      };
      setNotifications((prev) => [loopNotif, ...prev]);
      showToast(`Step 4: ${coordinatorName} notified.`);
    } else if (nextStep === 5) {
      setActiveTab('care');
      setCurrentScreen('care_view');
      const msgUser = {
        id: `loop-msg-user-${Date.now()}`,
        sender: 'user' as const,
        senderName: user?.name ? `${user.name} (You)` : 'You',
        senderAvatar:
          user?.avatarUrl ||
          'https://lh3.googleusercontent.com/aida-public/AB6AXuBjb58pDYmLPOvRb2C93qIwVmN3Z3qZ__ljM1T9ZSdVoVI9ovH8x3UkvVX2km1jcc-lJDB8XKVXGhKX0bZL8qDi2s9jgC8eOKs1TubpaykQObp6xTg11e7t9fDFBiO9G_knt_Iu91RQ6oYuQGrd_EwUBKvQprl0XXO1mrgZ2LripRVXQ9ztlZOQr21ScUbgnP5iva9lVWOYFTQ4E6180FpDmnFn1lhIDcG8awhKsT88RjoTEgkPxtmV',
        text: `Suresh, KinGuardian just flagged ${primaryParentName}'s BP is 142/90! Please check if he is drinking water and keeping cool.`,
        timestamp: 'Just now'
      };
      setChatMessages((prev) => [...prev, msgUser]);
      showToast(`Step 5: Message sent to caregiver Suresh.`);
    } else if (nextStep === 6) {
      const msgSuresh = {
        id: `loop-msg-sur-${Date.now()}`,
        sender: 'family' as const,
        senderName: 'Suresh Kumar (Caregiver)',
        senderAvatar:
          'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&q=80&w=256',
        text: `Hello ${user?.name ? user.name.split(' ')[0] : 'there'}, I am with ${primaryParentName} now. Gave him cold buttermilk and checked the AC. I will check his BP now.`,
        timestamp: 'Just now'
      };
      setChatMessages((prev) => [...prev, msgSuresh]);
      showToast(`Step 6: Suresh verified ${primaryParentName}, logs normal BP.`);
    } else if (nextStep === 7) {
      setCurrentBP('124/80 mmHg');
      const logItem: SyncLog = {
        id: `loop-slog-res-${Date.now()}`,
        time: 'Just now',
        device: 'Manual check',
        status: 'synced',
        value: `Suresh verified BP 124/80 for ${primaryParentName} (Normal)`,
        user: 'Suresh (Caregiver)'
      };
      setSyncLogs((prev) => [logItem, ...prev]);
      setObservations(INITIAL_OBSERVATIONS);
      showToast('Step 7: Shared state returns to normal. Loop complete!');
    }
  };

  const switchScenario = (scenario: typeof currentScenario) => {
    setCurrentScenario(scenario);

    // Reset loop walkthrough state if they change scenario manually to avoid UI conflicts
    setCurrentLoopStep(0);

    // Reset base arrays to initial values first
    let newMeds: Medication[] = [...DEFAULT_MEDICATIONS];
    const newNotifs: AppNotification[] = [...INITIAL_NOTIFICATIONS];
    const newTasks: CareTask[] = [...DEFAULT_CARE_TASKS];
    const newInsights: AIInsight[] = [...DEFAULT_AI_INSIGHTS];
    let newBP = '120/80 mmHg';
    const customAddedParents = people.filter((p) => p.id !== 'dad' && p.id !== 'mom');
    let newPeople = isDemoAccount ? [...INITIAL_PEOPLE, ...customAddedParents] : [...people];

    if (scenario === 'normal') {
      newPeople = newPeople.map((p) => {
        if (p.id === 'dad') {
          return {
            ...p,
            wellbeingStatus: 'doing-well' as const,
            currentStatus: 'All vitals steady & medications taken',
            lastCheckIn: 'Today 9:15 AM'
          };
        }
        if (p.id === 'mom') {
          return {
            ...p,
            wellbeingStatus: 'doing-well' as const,
            currentStatus: 'All vitals steady & medications taken'
          };
        }
        return p;
      });
      showToast('Scenario: Calming Normal activated.');
    } else if (scenario === 'medication-missed') {
      newPeople = newPeople.map((p) => {
        if (p.id === 'dad') {
          return {
            ...p,
            wellbeingStatus: 'attention' as const,
            currentStatus: 'Atorvastatin missed tonight',
            lastCheckIn: 'Today 9:15 AM'
          };
        }
        return p;
      });
      // Flag Dad Atorvastatin as missed
      newMeds = newMeds.map((m) => (m.id === 'rec-5' ? { ...m, status: 'missed' } : m));
      const targetSubject = people.find((p) => p.id === 'dad') || people[0];
      if (targetSubject?.backendSubjectId && UUID_REGEX.test(targetSubject.backendSubjectId)) {
        apiClient.medications
          .recordAdherence(
            targetSubject.backendSubjectId,
            {
              medication_name: 'Atorvastatin',
              dose: '20mg',
              scheduled_time: '8:00 PM',
              status: 'missed',
              confirmed_by: 'scheduler'
            },
            `missed-atorvastatin-${new Date().toISOString().slice(0, 10)}`
          )
          .catch(() => {});
      }
      // Add parent reminder & coordinator escalation notifications (MED-004)
      newNotifs.unshift(
        {
          id: `scen-notif-missed-parent-${Date.now()}`,
          title: 'Medication Reminder: Atorvastatin 20mg',
          message:
            'Hi Dad, your evening Atorvastatin 20mg dose is overdue. Please take it or mark it as taken.',
          type: 'reminder',
          time: 'Just now',
          read: false,
          recipient: 'parent',
          category: 'medication'
        },
        {
          id: `scen-notif-missed-${Date.now()}`,
          title: 'Adherence Alert: Evening Atorvastatin',
          message: 'I noticed Dad missed his evening Atorvastatin dose. Reminder sent to parent.',
          type: 'alert',
          time: 'Just now',
          read: false,
          recipient: 'coordinator',
          category: 'medication'
        }
      );
      // Add care task
      newTasks.unshift({
        id: `scen-task-missed-${Date.now()}`,
        personId: 'dad',
        title: 'Investigate missed Atorvastatin dose',
        status: 'pending',
        dueAt: 'Today · Urgent',
        priority: 'high',
        assignedTo: 'Priya'
      });
      showToast('Scenario: Medication Missed activated.');
    } else if (scenario === 'guardian-moment') {
      newBP = '142/90 mmHg';
      newPeople = newPeople.map((p) => {
        if (p.id === 'dad') {
          return {
            ...p,
            wellbeingStatus: 'attention' as const,
            currentStatus: 'BP Spiking (142/90 mmHg)',
            lastCheckIn: 'Today 9:15 AM'
          };
        }
        return p;
      });
      // Add BP Spike notification
      newNotifs.unshift({
        id: `scen-notif-guard-${Date.now()}`,
        title: 'Care Alert: BP Spike',
        message: `I noticed ${primaryParentName}’s systolic blood pressure rose to 142/90 mmHg. The data shows this is different from Dad’s usual pattern. You may want to discuss this with his doctor.`,
        type: 'alert',
        time: 'Just now',
        read: false,
        recipient: 'coordinator',
        category: 'health_change'
      });
      // Add care task
      newTasks.unshift({
        id: `scen-task-guard-${Date.now()}`,
        personId: 'dad',
        title: `Verify ${primaryParentName} hydration levels & AC cooling`,
        status: 'pending',
        dueAt: 'Today · Urgent',
        priority: 'high',
        assignedTo: 'Suresh Kumar'
      });
      // Add insight
      newInsights.unshift({
        id: `scen-ins-guard-${Date.now()}`,
        personId: 'dad',
        title: 'Systolic Blood Pressure Spike',
        summary: `I noticed ${primaryParentName} sir’s blood pressure spiked to 142/90 mmHg. The data shows this is different from Dad’s usual pattern. You may want to discuss this with his doctor.`,
        type: 'observation',
        severity: 'attention',
        timeframe: 'Just now',
        sources: ['Omron Monitor Sync']
      });
      showToast('Scenario: Guardian Moment activated.');
    } else if (scenario === 'new-lab-report') {
      newPeople = newPeople.map((p) => {
        if (p.id === 'dad') {
          return {
            ...p,
            wellbeingStatus: 'attention' as const,
            currentStatus: 'New metabolic panel results available',
            lastCheckIn: 'Today 9:15 AM'
          };
        }
        return p;
      });
      // Add document notification
      newNotifs.unshift({
        id: `scen-notif-doc-${Date.now()}`,
        title: 'Clinical Document Uploaded',
        message: `I noticed 6 new lab results in the Apollo report. The data shows creatinine has a slight elevation from ${primaryParentName}’s baseline. You may want to discuss this with his doctor.`,
        type: 'sync',
        time: 'Just now',
        read: false,
        recipient: 'coordinator',
        category: 'document'
      });
      // Add care task
      newTasks.unshift({
        id: `scen-task-doc-${Date.now()}`,
        personId: 'dad',
        title: 'Review Apollo Hospital Cardiac Metabolic Panel',
        status: 'pending',
        dueAt: 'Today · 5 PM',
        priority: 'medium',
        assignedTo: coordinatorName
      });
      showToast('Scenario: New Lab Report Ingestion activated.');
    } else if (scenario === 'upcoming-appointment') {
      newPeople = newPeople.map((p) => {
        if (p.id === 'dad') {
          return {
            ...p,
            wellbeingStatus: 'doing-well' as const,
            currentStatus: 'Cardiology video visit tomorrow',
            lastCheckIn: 'Today 9:15 AM'
          };
        }
        return p;
      });
      // Add appointment notification
      newNotifs.unshift({
        id: `scen-notif-appt-${Date.now()}`,
        title: 'Telehealth Visit Reminder',
        message:
          'I noticed Dad has a Cardiology telehealth video visit tomorrow at 4:00 PM IST with Dr. Sharma.',
        type: 'reminder',
        time: '1 hour ago',
        read: false,
        recipient: 'coordinator',
        category: 'appointment'
      });
      // Add care task
      newTasks.unshift({
        id: `scen-task-appt-${Date.now()}`,
        personId: 'dad',
        title: 'Prepare consultation summaries and print CMP metrics',
        status: 'pending',
        dueAt: 'Today · 6 PM',
        priority: 'medium',
        assignedTo: coordinatorName
      });
      showToast('Scenario: Upcoming Appointment activated.');
    } else if (scenario === 'parent-feeling-unwell') {
      newBP = '138/88 mmHg';
      newPeople = newPeople.map((p) => {
        if (p.id === 'dad') {
          return {
            ...p,
            wellbeingStatus: 'attention' as const,
            currentStatus: 'Feeling Unwell',
            lastCheckIn: 'Today 11:15 AM'
          };
        }
        return p;
      });
      // Add checkin notification
      newNotifs.unshift({
        id: `scen-notif-feel-${Date.now()}`,
        title: 'Daily Check-In Alert',
        message:
          'I noticed Dad submitted a check-in feeling Unwell. The data shows this is different from Dad’s usual pattern. You may want to discuss this with his doctor.',
        type: 'alert',
        time: 'Just now',
        read: false,
        recipient: 'coordinator',
        category: 'parent_check-in'
      });
      // Add care task
      newTasks.unshift({
        id: `scen-task-feel-${Date.now()}`,
        personId: 'dad',
        title: `Call ${primaryParentName} sir and perform temperature check`,
        status: 'pending',
        dueAt: 'Today · Urgent',
        priority: 'high',
        assignedTo: 'Priya'
      });
      showToast('Scenario: Parent Feeling Unwell activated.');
    } else {
      showToast('Scenario: Calming Normal activated.');
    }

    setMedications(newMeds);
    setNotifications(newNotifs);
    setCareTasks(newTasks);
    setAiInsights(newInsights);
    setCurrentBP(newBP);
    setPeople(newPeople);
  };

  const sendCheckInRequest = () => {
    const checkinNotif: AppNotification = {
      id: `scen-notif-req-${Date.now()}`,
      title: 'Check-in Request 🛡️',
      message: `${coordinatorName} wants to know how you are feeling today. Tap to check-in.`,
      type: 'reminder',
      time: 'Just now',
      read: false,
      recipient: 'parent',
      category: 'kinguardian_request'
    };
    setNotifications((prev) => [checkinNotif, ...prev]);
    showToast(`Check-in request sent to ${primaryParentName}.`);
  };

  const switchFamily = async (familyId: string) => {
    setActiveFamilyId(familyId);
    try {
      const famKey = `@kinguardian_${user?.id || 'guest'}_family_id`;
      await AsyncStorage.setItem(famKey, familyId);
      const dash = await apiClient.families.getDashboard(familyId);
      if (dash?.data) {
        const famSubjects: Person[] = (dash.data.subjects || []).map((s: any) => ({
          id: String(s.id),
          backendSubjectId: String(s.id),
          name: s.name || 'Parent',
          relationship: s.relationship || 'Parent',
          relation: s.relationship || 'Parent',
          age: s.age || 65,
          city: s.city || 'Chennai',
          country: s.country || 'India',
          timezone: s.timezone || 'Asia/Kolkata',
          location: `${s.city || 'Chennai'}, ${s.country || 'India'}`,
          avatarUrl: INITIAL_PEOPLE[0].avatarUrl,
          wellbeingStatus: s.wellbeing_status || undefined,
          currentStatus: s.current_status || undefined,
          lastCheckIn: s.last_checkin_at || undefined
        }));
        setPeople(famSubjects);
        setCurrentPersonId(famSubjects[0]?.id || '');
        setCareTasks(
          (dash.data.tasks || []).map((t: any) => ({
            id: String(t.id),
            personId: String(t.subject_id || famSubjects[0]?.id || ''),
            title: t.title,
            status: t.status || 'pending',
            dueAt: t.due_at || 'Today',
            priority: t.priority || 'medium',
            assignedTo: t.assigned_to || 'Caregiver'
          }))
        );
        setNotifications(
          (dash.data.notifications || []).map((n: any, idx: number) => ({
            id: String(n.id || `fam-notif-${idx}`),
            title: String(n.event_type || 'Family Update').replace(/\./g, ' '),
            message: typeof n.payload === 'string' ? n.payload : JSON.stringify(n.payload || {}),
            type: 'info',
            time: 'Recent',
            read: false,
            recipient: 'coordinator'
          }))
        );
        setConsentApproved((dash.data.permissions || []).length > 0);
      }
      showToast('Switched family workspace — isolated data loaded.');
    } catch {
      showToast('Switched family context.');
    }
  };

  const completeOnboarding = async (config: {
    userLoc: string;
    parentLoc: string;
    inviteMethod?: 'WhatsApp' | 'SMS' | 'Email';
    parentName?: string;
    parentPhone?: string;
  }): Promise<string | null> => {
    const famKey = `@kinguardian_${user?.id || 'guest'}_family_id`;
    let familyId: string | null = null;
    try {
      familyId = (await AsyncStorage.getItem(famKey)) || null;
      if (!familyId) {
        const listRes = await apiClient.families.list().catch(() => null);
        if (listRes?.data && listRes.data.length > 0) {
          familyId = listRes.data[0].id;
          setUserFamilies(listRes.data.map((f) => ({ id: f.id, name: f.name })));
        }
      }
      if (!familyId) {
        const familyName = `${coordinatorName}'s Care Circle`;
        const famRes = await apiClient.families.create(familyName, user?.id);
        if (famRes?.data?.id) {
          familyId = famRes.data.id;
          setUserFamilies((prev) =>
            prev.some((f) => f.id === familyId)
              ? prev
              : [...prev, { id: familyId!, name: famRes.data?.name || familyName }]
          );
        }
      }
      if (familyId) {
        await AsyncStorage.setItem(famKey, familyId);
        setActiveFamilyId(familyId);
        if (config.parentName && config.parentName.trim()) {
          const cleanParentName = config.parentName.trim();
          const alreadyExists = people.some(
            (p) => p.name.trim().toLowerCase() === cleanParentName.toLowerCase()
          );
          if (!alreadyExists) {
            await addParent({
              name: cleanParentName,
              relationship: 'Parent',
              city: config.parentLoc?.trim() || 'India',
              phone: config.parentPhone?.trim() || undefined
            });
          }
          await apiClient.families
            .createInvitation({
              family_id: familyId,
              invited_name: cleanParentName,
              invited_phone: config.parentPhone || undefined,
              role: 'parent',
              invited_by: user?.id
            })
            .catch(() => {});
        }
      }
      await AsyncStorage.setItem(
        `@kinguardian_${user?.id || 'guest'}_onboarding_loc`,
        JSON.stringify({ userLoc: config.userLoc, parentLoc: config.parentLoc })
      );
      if (!isDemoAccount && config.userLoc && auth?.updateProfile) {
        const locMap: Record<string, { city: string; country: string }> = {
          UK: { city: user?.city || 'London', country: 'United Kingdom' },
          UAE: { city: user?.city || 'Dubai', country: 'United Arab Emirates' },
          USA: { city: user?.city || 'New York', country: 'United States' },
          Singapore: { city: user?.city || 'Singapore', country: 'Singapore' },
          Canada: { city: user?.city || 'Toronto', country: 'Canada' }
        };
        const mapped = locMap[config.userLoc];
        if (mapped && (!user?.country || user.country !== mapped.country)) {
          await auth.updateProfile({
            city: user?.city || mapped.city,
            country: mapped.country
          });
        }
      }
    } catch {
      // Offline fallback preserved
    }
    return familyId;
  };

  const joinFamilyByCode = async (code: string): Promise<boolean> => {
    const trimmed = code.trim();
    if (!trimmed) {
      showToast('Please enter a family invite code.');
      return false;
    }
    try {
      const res = await apiClient.families.joinByCode(trimmed);
      const data = res?.data;
      if (data?.family?.id) {
        const famId = String(data.family.id);
        setActiveFamilyId(famId);
        const famKey = `@kinguardian_${user?.id || 'guest'}_family_id`;
        await AsyncStorage.setItem(famKey, famId);
        setUserFamilies((prev) => {
          const rest = prev.filter((f) => f.id !== famId);
          return [
            {
              id: famId,
              name: data.family.name,
              invite_code: data.family.invite_code,
              coordinator_name: data.coordinator_name || data.family.coordinator_name
            },
            ...rest
          ];
        });
        if (Array.isArray(data.subjects) && data.subjects.length > 0) {
          const mapped: Person[] = data.subjects.map((s: any) => ({
            id: String(s.id),
            backendSubjectId: String(s.id),
            name: (s.name || 'Parent').trim(),
            relationship: s.relationship || 'Parent',
            relation: s.relationship || 'Parent',
            age: s.age || 65,
            city: s.city || 'India',
            country: s.country || 'India',
            timezone: s.timezone || 'Asia/Kolkata',
            location: `${s.city || 'India'}, ${s.country || 'India'}`,
            avatarUrl: INITIAL_PEOPLE[0].avatarUrl,
            wellbeingStatus: s.wellbeing_status || undefined,
            currentStatus: s.current_status || undefined,
            lastCheckIn: s.last_checkin_at || undefined
          }));
          setPeople(mapped);
          if (data.subject_id) setCurrentPersonId(String(data.subject_id));
        }
        showToast(
          `Connected to ${data.family.name}${data.coordinator_name ? ` (${data.coordinator_name})` : ''}!`
        );
        return true;
      }
      showToast('Invalid family invite code.');
      return false;
    } catch (err: any) {
      showToast(err?.message || 'Invalid family invite code. Please check with your coordinator.');
      return false;
    }
  };

  return (
    <AppContext.Provider
      value={{
        activeFamilyInviteCode,
        joinFamilyByCode,
        activeFamilyId,
        userFamilies,
        switchFamily,
        completeOnboarding,
        // --- PARENT MEDICAL RECORDS ---
        medicalProfiles,
        updateMedicalProfile,
        addMedicalRecord,
        removeMedicalRecord,

        // --- EMERGENCY CONTACTS MANAGEMENT (M2) ---
        emergencyContacts,
        fetchEmergencyContacts,
        addEmergencyContact,
        updateEmergencyContact,
        deleteEmergencyContact,

        // --- ALERTS & INCIDENTS PERSISTENCE (M2) ---
        activeAlerts,
        fetchAlerts,
        createAlert,
        acknowledgeAlert,
        resolveAlert,

        // --- USER SPECIFIED SHARED STATE SYSTEM ---
        isDemoAccount,
        currentUser,
        currentRole: appMode,
        familyMembers: people,
        selectedParent: people.find((p) => p.id === currentPersonId) || people[0],
        medications,
        appointments,
        healthEvents: records,
        documents,
        careTasks,
        notifications,
        aiInsights,
        messages: chatMessages,

        // --- USER SPECIFIED STATE MUTATIONS ---
        markMedicationTaken,
        markMedicationMissed,
        sendMedicationReminder,
        addCheckIn,
        uploadDocument,
        completeCareTask,
        assignCareTask,
        sendFamilyMessage,
        addHealthEvent,
        addParent,

        // --- PROTOTYPE NAVIGATION AND UI HELPERS (For compatibility) ---
        demoUsers: DEMO_USERS,
        switchDemoUser,
        appMode,
        setAppMode,
        currentScreen,
        setCurrentScreen,
        activeTab,
        setActiveTab,
        currentPersonId,
        setCurrentPersonId,
        people,
        setPeople,
        observations,
        records,
        recentSearches,
        setRecentSearches,
        syncLogs,
        chatMessages,
        currentBP,
        currentGlucose,
        isSyncing,
        bpHistory,
        glucoseHistory,
        quickActionsOpen,
        setQuickActionsOpen,
        askAIOpen,
        setAskAIOpen,
        askAIQuery,
        setAskAIQuery,
        checkInOpen,
        setCheckInOpen,
        toastMessage,
        showToast,
        handleManualBPLog,
        handleManualGlucoseLog,
        handleConfirmMedication,
        handleParentCheckIn,
        handleUploadDocument,
        handleAddMedication,
        handleAddAppointment,
        handleAddContextNote,
        handleTriggerSimulation,
        handleWearableSyncRefresh,
        handleSendMessage,
        handleMarkRead,
        handleDismissNotification,
        handleClearAllNotifications,
        currentLoopStep,
        handleAdvanceLoop,
        handleResetLoop,
        consentApproved,
        setConsentApproved,
        memberConsents,
        consentAuditLog,
        consentCacheVersion,
        grantOrUpdateMemberConsent,
        revokeMemberConsent,
        hasConsentFor,
        currentScenario,
        switchScenario,
        sendCheckInRequest,
        coordinatorName,
        primaryParentName,
        secondaryParentName,
        getPersonName
      }}
    >
      {children}
    </AppContext.Provider>
  );
};
