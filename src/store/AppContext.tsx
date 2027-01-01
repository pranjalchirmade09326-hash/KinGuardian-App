import { createContext } from 'react';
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
  DemoRole,
  FamilyMember,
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
  ConsentCategory,
  ConsentScopesMap,
  MemberConsentGrant,
  ConsentAuditEntry
} from '../types';

export interface AppContextType {
  // --- FAMILY LINKING ---
  activeFamilyInviteCode: string | null;
  joinFamilyByCode: (code: string) => Promise<boolean>;

  // --- PARENT MEDICAL RECORDS ---
  medicalProfiles: Record<string, MedicalProfile>;
  updateMedicalProfile: (personId: string, patch: Partial<MedicalProfile>) => void;
  addMedicalRecord: (input: MedicalRecordInput) => boolean;
  removeMedicalRecord: (recordId: string) => void;

  // --- EMERGENCY CONTACTS MANAGEMENT (M2) ---
  emergencyContacts: EmergencyContact[];
  fetchEmergencyContacts: (userId?: string) => Promise<EmergencyContact[]>;
  addEmergencyContact: (
    userId: string,
    data: EmergencyContactCreate
  ) => Promise<EmergencyContact | null>;
  updateEmergencyContact: (
    id: string,
    data: EmergencyContactUpdate
  ) => Promise<EmergencyContact | null>;
  deleteEmergencyContact: (id: string) => Promise<boolean>;

  // --- ALERTS & INCIDENTS PERSISTENCE (M2) ---
  activeAlerts: AlertIncident[];
  fetchAlerts: (query?: ListAlertsQuery) => Promise<AlertIncident[]>;
  createAlert: (data: AlertCreateInput) => Promise<AlertIncident | null>;
  acknowledgeAlert: (id: string, acknowledgedBy: string) => Promise<AlertIncident | null>;
  resolveAlert: (id: string, resolutionNotes: string) => Promise<AlertIncident | null>;

  // --- USER SPECIFIED SHARED STATE SYSTEM ---
  isDemoAccount: boolean;
  currentUser: DemoUser;
  currentRole: DemoRole;
  familyMembers: FamilyMember[];
  selectedParent: FamilyMember;
  medications: Medication[];
  appointments: Appointment[];
  healthEvents: HealthEvent[];
  documents: HealthDocument[];
  careTasks: CareTask[];
  notifications: AppNotification[];
  aiInsights: AIInsight[];
  messages: ChatMessage[];

  // --- USER SPECIFIED STATE MUTATIONS ---
  markMedicationTaken(medicationId: string): void;
  markMedicationMissed(medicationId: string): void;
  sendMedicationReminder(medicationId: string): void;
  addCheckIn(status: 'Good' | 'Tired' | 'Unwell'): void;
  uploadDocument(newDoc: HealthDocument): void;
  completeCareTask(taskId: string): void;
  assignCareTask(task: CareTask): void;
  sendFamilyMessage(text: string): void;
  addHealthEvent(event: HealthEvent): void;
  addParent(payload: {
    name: string;
    relationship?: string;
    city?: string;
    countryCode?: string;
    timezone?: string;
    age?: number;
    phone?: string;
  }): Promise<void>;

  // --- PROTOTYPE NAVIGATION AND UI HELPERS (For compatibility) ---
  coordinatorName: string;
  primaryParentName: string;
  secondaryParentName: string;
  getPersonName: (personId: string) => string;
  appMode: 'coordinator' | 'parent';
  setAppMode: (mode: 'coordinator' | 'parent') => void;
  currentScreen: ScreenView;
  setCurrentScreen: (screen: ScreenView) => void;
  activeTab: ActiveTab;
  setActiveTab: (tab: ActiveTab) => void;
  currentPersonId: string;
  setCurrentPersonId: (id: string) => void;
  people: Person[];
  setPeople: React.Dispatch<React.SetStateAction<Person[]>>;
  observations: Record<string, HealthObservation>;
  records: HealthRecordItem[];
  recentSearches: string[];
  setRecentSearches: React.Dispatch<React.SetStateAction<string[]>>;
  syncLogs: SyncLog[];
  chatMessages: ChatMessage[];
  currentBP: string;
  currentGlucose: string;
  isSyncing: boolean;
  bpHistory: any[];
  glucoseHistory: any[];
  quickActionsOpen: boolean;
  setQuickActionsOpen: (open: boolean) => void;
  askAIOpen: boolean;
  setAskAIOpen: (open: boolean) => void;
  askAIQuery: string;
  setAskAIQuery: (query: string) => void;
  checkInOpen: boolean;
  setCheckInOpen: (open: boolean) => void;
  toastMessage: string | null;
  showToast: (msg: string) => void;
  demoUsers: DemoUser[];
  switchDemoUser: (userId: string) => void;

  // Backward compatible mutations
  handleManualBPLog: (vital: { systolic: number; diastolic: number; note: string }) => void;
  handleManualGlucoseLog: (val: number, note: string) => void;
  handleConfirmMedication: (id: string, name: string, taken: boolean) => void;
  handleParentCheckIn: (
    status: 'Good' | 'Tired' | 'Unwell',
    note?: string,
    idempotencyKey?: string
  ) => void | Promise<void>;
  handleUploadDocument: (newDoc: DocumentItem) => void;
  handleAddMedication: (med: { name: string; dosage: string; person: string }) => void;
  handleAddAppointment: (appt: {
    specialty: string;
    doctor: string;
    date: string;
    time: string;
  }) => void;
  handleAddContextNote: (note: string) => void;
  handleTriggerSimulation: (type: 'bp_spike' | 'missed_med' | 'cgm_sync' | 'suresh_log') => void;
  handleWearableSyncRefresh: () => void;
  handleSendMessage: (text: string) => void;
  handleMarkRead: (id: string) => void;
  handleDismissNotification: (id: string) => void;
  handleClearAllNotifications: () => void;
  currentLoopStep: number;
  handleAdvanceLoop: () => void;
  handleResetLoop: () => void;
  consentApproved: boolean;
  setConsentApproved: (approved: boolean) => void;
  memberConsents: MemberConsentGrant[];
  consentAuditLog: readonly ConsentAuditEntry[];
  consentCacheVersion: number;
  grantOrUpdateMemberConsent: (params: {
    granteeId: string;
    granteeName: string;
    granteeRole: string;
    scopes: ConsentScopesMap;
    expiresInSeconds?: number | null;
  }) => Promise<void>;
  revokeMemberConsent: (granteeId: string, granteeName: string, reason?: string) => Promise<void>;
  hasConsentFor: (category: ConsentCategory, granteeId?: string) => boolean;
  currentScenario:
    | 'normal'
    | 'medication-missed'
    | 'guardian-moment'
    | 'new-lab-report'
    | 'upcoming-appointment'
    | 'parent-feeling-unwell';
  switchScenario: (
    scenario:
      | 'normal'
      | 'medication-missed'
      | 'guardian-moment'
      | 'new-lab-report'
      | 'upcoming-appointment'
      | 'parent-feeling-unwell'
  ) => void;
  sendCheckInRequest: () => void;
  activeFamilyId: string | null;
  userFamilies: Array<{ id: string; name: string }>;
  switchFamily: (familyId: string) => Promise<void>;
  completeOnboarding: (config: {
    userLoc: string;
    parentLoc: string;
    inviteMethod?: 'WhatsApp' | 'SMS' | 'Email';
    parentName?: string;
    parentPhone?: string;
  }) => Promise<string | null>;
}

export const AppContext = createContext<AppContextType | undefined>(undefined);
