import React, { useState, useContext, useEffect } from 'react';
import { View, Text, ScrollView, TouchableOpacity, Image, TextInput } from 'react-native';
import { useRouter } from 'expo-router';
import { Pill, Plus, Users, Bell, Eye, Edit, Calendar } from 'lucide-react-native';
import { HealthRecordItem, SyncLog, Person } from '../types';
import { SyncDashboard } from './SyncDashboard';
import { AppContext } from '../store/AppContext';
import { useAuth } from '../hooks/useAuth';
import { apiClient } from '../services/api-client/client';
import {
  buildParentLocalAppointmentIso,
  formatCoordinatorLocalTime,
  formatTimeForParent,
  getTimezoneAbbreviation,
  getTimezoneForLocation
} from '../utils/timezone';

interface CareViewProps {
  records: HealthRecordItem[];
  onOpenQuickActions: () => void;
  onAskAI: (prompt: string) => void;
  syncLogs: SyncLog[];
  onTriggerSync: () => void;
  isSyncing: boolean;
  people: Person[];
}

export const CareView: React.FC<CareViewProps> = ({
  records: _records,
  onOpenQuickActions,
  onAskAI: _onAskAI,
  syncLogs,
  onTriggerSync,
  isSyncing,
  people
}) => {
  const router = useRouter();
  const context = useContext(AppContext);
  const [activeSegment, setActiveSegment] = useState<'care' | 'plan' | 'sync'>('care');

  // Care dashboard state
  const coordinatorName = context?.coordinatorName || 'Coordinator';
  const primaryParentName = context?.primaryParentName || 'Dad';
  type CareTaskRow = {
    id: string;
    title: string;
    parentName: string;
    assignee: string;
    time: string;
    section: string;
    status: string;
    completedBy?: string;
    completedAt?: string;
  };

  const [tasks, setTasks] = useState<CareTaskRow[]>([
    {
      id: 'task-1',
      title: "Log Dad's midday blood pressure",
      parentName: 'Dad',
      assignee: coordinatorName,
      time: 'Today · 2:00 PM IST',
      section: 'Needs attention',
      status: 'pending'
    },
    {
      id: 'task-2',
      title: "Pick up Dad's lab report",
      parentName: 'Dad',
      assignee: 'Priya',
      time: 'Today · 5:00 PM IST',
      section: 'Today',
      status: 'pending'
    },
    {
      id: 'task-3',
      title: 'Accompany Mom to diabetic eye screening',
      parentName: 'Mom',
      assignee: 'Suresh Kumar',
      time: 'Tomorrow · 10:00 AM IST',
      section: 'Upcoming',
      status: 'pending'
    },
    {
      id: 'task-4',
      title: 'Upload new prescription paperwork',
      parentName: 'Dad',
      assignee: `${primaryParentName} (Parent)`,
      time: 'Waiting for Dad',
      section: 'Waiting for someone',
      status: 'pending'
    },
    {
      id: 'task-5',
      title: 'Verify Metformin morning dose',
      parentName: 'Mom',
      assignee: 'Priya',
      time: 'Today · 8:05 AM IST',
      section: 'Completed',
      status: 'completed'
    }
  ]);

  const [showCreateTask, setShowCreateTask] = useState(false);
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskAssignee, setNewTaskAssignee] = useState('Priya');
  const [newTaskDue, setNewTaskDue] = useState('Today · 5:00 PM IST');
  const [newTaskPersonId, setNewTaskPersonId] = useState<string>(people[0]?.id || 'dad');
  const [isCreatingTask, setIsCreatingTask] = useState(false);
  const [selectedTaskDetail, setSelectedTaskDetail] = useState<{
    id: string;
    title: string;
    assignee: string;
    time: string;
    status: string;
    parentName: string;
    parentRelationship?: string;
    parentCity?: string;
    accessDenied?: boolean;
  } | null>(null);

  const handleOpenTask = async (task: {
    id: string;
    title: string;
    assignee: string;
    time: string;
    status: string;
    parentName?: string;
  }) => {
    setSelectedTaskDetail({
      id: task.id,
      title: task.title,
      assignee: task.assignee,
      time: task.time,
      status: task.status,
      parentName: task.parentName || 'Dad'
    });
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(task.id)) {
      try {
        const res = await apiClient.careTasks.getDetail(task.id, task.assignee);
        const pp = res?.data?.permitted_parent;
        if (pp) {
          setSelectedTaskDetail((prev) =>
            prev && prev.id === task.id
              ? {
                  ...prev,
                  parentName: String(pp.name || prev.parentName),
                  parentRelationship: pp.relationship ? String(pp.relationship) : undefined,
                  parentCity: pp.city ? String(pp.city) : undefined
                }
              : prev
          );
        }
      } catch (err: any) {
        if (err?.status === 401 || err?.status === 403) {
          setSelectedTaskDetail((prev) =>
            prev && prev.id === task.id ? { ...prev, accessDenied: true } : prev
          );
        }
      }
    }
  };

  const handleCompleteTask = async (id: string) => {
    const t = tasks.find((x) => x.id === id);
    const actorName = t?.assignee || coordinatorName;
    const nowLabel = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    setTasks((prev) =>
      prev.map((item) =>
        item.id === id
          ? {
              ...item,
              status: 'completed',
              section: 'Completed',
              completedBy: actorName,
              completedAt: nowLabel
            }
          : item
      )
    );
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(id)) {
      await apiClient.careTasks
        .complete(id, context?.activeFamilyId || id, actorName)
        .catch(() => {});
    }
    if (t) {
      context?.showToast(`Task "${t.title}" completed by ${actorName}.`);
    }
  };

  const handleCreateTask = async () => {
    const title = newTaskTitle.trim();
    if (!title || isCreatingTask) return;
    setIsCreatingTask(true);
    const targetPerson = people.find((p) => p.id === newTaskPersonId) || people[0];
    const parentLabel = targetPerson?.name || (newTaskPersonId === 'mom' ? 'Mom' : 'Dad');
    const dueLabel = newTaskDue.trim() || 'Today · 5:00 PM IST';
    const assigneeLabel = newTaskAssignee.trim() || 'Priya';
    try {
      if (!context) return;
      await context.assignCareTask({
        id: `task-${Date.now()}`,
        personId: targetPerson?.id || newTaskPersonId,
        title,
        assignedTo: assigneeLabel,
        dueAt: dueLabel,
        priority: 'medium',
        status: 'pending'
      });
      setTasks((prev) => {
        const exists = prev.some(
          (t) =>
            t.title.trim().toLowerCase() === title.toLowerCase() &&
            t.assignee.trim().toLowerCase() === assigneeLabel.toLowerCase() &&
            t.status !== 'completed'
        );
        if (exists) return prev;
        return [
          {
            id: `task-${Date.now()}`,
            title,
            parentName: parentLabel,
            assignee: assigneeLabel,
            time: dueLabel,
            section: 'Today',
            status: 'pending'
          },
          ...prev
        ];
      });
      setNewTaskTitle('');
      setShowCreateTask(false);
    } finally {
      setIsCreatingTask(false);
    }
  };

  const handleReassignTask = (id: string) => {
    setTasks((prev) => prev.map((t) => (t.id === id ? { ...t, assignee: 'Priya' } : t)));
    context?.showToast('Reassigned task to Priya.');
  };

  const handleMessageTask = (assignee: string) => {
    context?.showToast(`Message reminder dispatched to ${assignee}.`);
  };

  type CareMedRow = {
    name: string;
    dose: string;
    time: string;
    status: string;
    definitionSource?: string;
    adherenceSource?: string;
  };
  const [dbDadMeds, setDbDadMeds] = useState<CareMedRow[]>([]);
  const [dbMomMeds, setDbMomMeds] = useState<CareMedRow[]>([]);
  const [fhirAppointments, setFhirAppointments] = useState<
    Array<{
      id: string;
      personId: string;
      parentName: string;
      specialty: string;
      doctorName: string;
      timeLabel: string;
      coordinatorTimeLabel?: string;
      location: string;
    }>
  >([]);

  const { user } = useAuth();
  const coordinatorTz =
    user?.timezone || getTimezoneForLocation(user?.city || 'London', user?.country || 'UK');

  const dadSubjectId = people.find(
    (p) => p.id === 'dad' || p.relationship?.toLowerCase().includes('father')
  )?.backendSubjectId;
  const momSubjectId = people.find(
    (p) => p.id === 'mom' || p.relationship?.toLowerCase().includes('mother')
  )?.backendSubjectId;

  useEffect(() => {
    if (!context) return;
    let active = true;
    const mapAdherenceStatus = (raw: unknown) =>
      raw === 'taken' ? 'Taken' : raw === 'due' || raw === 'missed' ? 'Due' : 'Upcoming';

    const loadFhirAndAdherenceMeds = async (subjectId: string): Promise<CareMedRow[]> => {
      const [fhirRes, adherenceRes] = await Promise.allSettled([
        apiClient.medications.getFhirMedicationRequests(subjectId),
        apiClient.medications.listBySubject(subjectId)
      ]);
      const adherenceRows: any[] =
        adherenceRes.status === 'fulfilled' && Array.isArray(adherenceRes.value?.data)
          ? adherenceRes.value.data
          : [];
      const adherenceByName = new Map<string, any>();
      for (const row of adherenceRows) {
        const key = String(row.medication_name || '')
          .trim()
          .toLowerCase();
        if (key && !adherenceByName.has(key)) adherenceByName.set(key, row);
      }

      const merged: CareMedRow[] = [];
      const seen = new Set<string>();
      const fhirEntries: any[] =
        fhirRes.status === 'fulfilled' && Array.isArray(fhirRes.value?.entry)
          ? fhirRes.value.entry
          : [];

      for (const entry of fhirEntries) {
        const res = entry?.resource;
        if (!res || res.resourceType !== 'MedicationRequest') continue;
        const codingName = String(res.medicationCodeableConcept?.coding?.[0]?.display || '').trim();
        const fullText = String(res.medicationCodeableConcept?.text || 'Medication').trim();
        const medName = codingName || fullText.split(/\s+/)[0] || fullText;
        const doseText =
          codingName && fullText.toLowerCase().startsWith(codingName.toLowerCase())
            ? fullText.slice(codingName.length).trim()
            : fullText.split(/\s+/).slice(1).join(' ');
        const rawSched = String(res.dosageInstruction?.[0]?.text || 'Scheduled');
        const scheduledTime = rawSched.replace(/^Scheduled:\s*/i, '').trim() || 'Scheduled';
        const adherence = adherenceByName.get(medName.toLowerCase());
        seen.add(medName.toLowerCase());
        merged.push({
          name: medName,
          dose: doseText || String(adherence?.dose || ''),
          time: scheduledTime,
          status: adherence ? mapAdherenceStatus(adherence.status) : 'Upcoming',
          definitionSource: 'FHIR',
          adherenceSource: 'KinGuardian'
        });
      }

      for (const m of adherenceRows) {
        const medName = String(m.medication_name || 'Medication').trim();
        if (seen.has(medName.toLowerCase())) continue;
        seen.add(medName.toLowerCase());
        merged.push({
          name: medName,
          dose: String(m.dose || ''),
          time: String(m.scheduled_time || 'Scheduled'),
          status: mapAdherenceStatus(m.status),
          definitionSource: 'KinGuardian',
          adherenceSource: 'KinGuardian'
        });
      }
      return merged;
    };

    if (dadSubjectId) {
      loadFhirAndAdherenceMeds(dadSubjectId)
        .then((rows) => {
          if (active && rows.length > 0) setDbDadMeds(rows);
        })
        .catch(() => {});
    }
    if (momSubjectId) {
      loadFhirAndAdherenceMeds(momSubjectId)
        .then((rows) => {
          if (active && rows.length > 0) setDbMomMeds(rows);
        })
        .catch(() => {});
    }

    const familyId = context.activeFamilyId;
    if (familyId && /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(familyId)) {
      apiClient.careTasks
        .list(familyId)
        .then((res) => {
          if (!active || !Array.isArray(res?.data) || res.data.length === 0) return;
          setTasks(
            res.data.map((row: any) => {
              const matchedParent = people.find((p) => p.backendSubjectId === row.subject_id);
              const isDone = row.status === 'completed';
              const isOverdue = row.status === 'overdue';
              return {
                id: String(row.id),
                title: String(row.title || 'Care Task'),
                parentName: matchedParent?.name || 'Dad',
                assignee: String(row.assigned_to || 'Priya'),
                time: String(row.due_at || 'Today'),
                section: isDone ? 'Completed' : isOverdue ? 'Overdue' : 'Today',
                status: String(row.status || 'pending'),
                completedBy: row.completed_by
                  ? String(row.completed_by)
                  : isDone
                    ? String(row.assigned_to || 'Priya')
                    : undefined,
                completedAt: row.completed_at
                  ? new Date(row.completed_at).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit'
                    })
                  : undefined
              };
            })
          );
        })
        .catch(() => {});
    }

    const subjectsToLoad = [
      { sid: dadSubjectId, pid: 'dad', pName: people.find((p) => p.id === 'dad')?.name || 'Dad' },
      { sid: momSubjectId, pid: 'mom', pName: people.find((p) => p.id === 'mom')?.name || 'Mom' }
    ].filter((s): s is { sid: string; pid: string; pName: string } => Boolean(s.sid));

    if (subjectsToLoad.length > 0) {
      Promise.allSettled(
        subjectsToLoad.map((s) =>
          apiClient.subjects.getFhirAppointments(s.sid).then((bundle) => ({ s, bundle }))
        )
      ).then((results) => {
        if (!active) return;
        const collected: Array<{
          id: string;
          personId: string;
          parentName: string;
          specialty: string;
          doctorName: string;
          timeLabel: string;
          coordinatorTimeLabel?: string;
          location: string;
        }> = [];
        for (const r of results) {
          if (r.status !== 'fulfilled') continue;
          const entries = r.value.bundle?.entry || [];
          for (const e of entries) {
            const res = e?.resource;
            if (!res) continue;
            const tz =
              res.extension?.find((ex: any) => String(ex.url || '').includes('parent-timezone'))
                ?.valueString || 'Asia/Kolkata';
            const docPart = res.participant?.find((p: any) => p.actor?.type === 'Practitioner');
            const locPart = res.participant?.find((p: any) => p.actor?.type === 'Location');
            const startStr = String(res.start || '');
            let timeLabel = 'Scheduled';
            let coordinatorTimeLabel: string | undefined;
            if (startStr) {
              const dt = new Date(startStr);
              if (!Number.isNaN(dt.getTime())) {
                const datePart = dt.toLocaleDateString('en-US', {
                  timeZone: tz,
                  month: 'short',
                  day: 'numeric'
                });
                const abbr = getTimezoneAbbreviation(dt, tz) || 'IST';
                timeLabel = `${datePart} · ${formatTimeForParent(startStr, tz)} ${abbr}`;
                if (coordinatorTz && coordinatorTz !== tz) {
                  const coordTime = formatCoordinatorLocalTime(startStr, coordinatorTz);
                  if (coordTime) coordinatorTimeLabel = `Your time: ${coordTime}`;
                }
              }
            }
            collected.push({
              id: String(res.id),
              personId: r.value.s.pid,
              parentName: r.value.s.pName,
              specialty: res.specialty?.[0]?.text || res.description || 'Consultation',
              doctorName: docPart?.actor?.display || 'Dr. Sharma',
              timeLabel,
              coordinatorTimeLabel,
              location: locPart?.actor?.display || 'Apollo Hospital Chennai'
            });
          }
        }
        if (collected.length > 0) setFhirAppointments(collected);
      });
    }

    return () => {
      active = false;
    };
  }, [dadSubjectId, momSubjectId, activeSegment, context]);

  if (!context) return null;

  const isAtorvastatinTaken =
    context.records
      .find((r) => r.id === 'rec-5')
      ?.status?.toLowerCase()
      .includes('taken') || false;

  const ctxDadMeds = context.medications
    .filter((m) => m.personId === 'dad')
    .map((m) => ({
      name: m.name,
      dose: m.dose,
      time: m.scheduledTime || '8:00 PM',
      status: m.status === 'taken' ? 'Taken' : m.status === 'missed' ? 'Due' : 'Upcoming'
    }));

  const dadMeds: CareMedRow[] =
    dbDadMeds.length > 0
      ? dbDadMeds
      : ctxDadMeds.length > 0
        ? ctxDadMeds
        : context.isDemoAccount
          ? [
              {
                name: 'Amlodipine',
                dose: '5 mg',
                time: '8:00 AM',
                status: 'Upcoming'
              },
              {
                name: 'Atorvastatin',
                dose: '20 mg',
                time: '8:00 PM',
                status: isAtorvastatinTaken ? 'Taken' : 'Upcoming'
              }
            ]
          : [];

  const ctxMomMeds = context.medications
    .filter((m) => m.personId === 'mom')
    .map((m) => ({
      name: m.name,
      dose: m.dose,
      time: m.scheduledTime || '8:00 PM',
      status: m.status === 'taken' ? 'Taken' : m.status === 'missed' ? 'Due' : 'Upcoming'
    }));

  const momMeds: CareMedRow[] =
    dbMomMeds.length > 0
      ? dbMomMeds
      : ctxMomMeds.length > 0
        ? ctxMomMeds
        : [
            { name: 'Metformin', dose: '500 mg', time: '8:00 AM', status: 'Upcoming' },
            { name: 'Osteocare Calcium', dose: 'ER', time: '8:00 PM', status: 'Upcoming' }
          ];

  // Segmented Control Switcher
  const renderSwitcher = () => (
    <View className="flex-row bg-neutral-200/60 p-0.5 rounded-xl border border-neutral-200/30">
      <TouchableOpacity
        onPress={() => setActiveSegment('care')}
        className={`flex-1 py-2 rounded-lg items-center justify-center ${activeSegment === 'care' ? 'bg-white shadow-xs' : ''}`}
      >
        <Text
          className={`text-xs font-semibold ${activeSegment === 'care' ? 'text-neutral-900 font-bold' : 'text-neutral-500'}`}
        >
          Care
        </Text>
      </TouchableOpacity>
      <TouchableOpacity
        onPress={() => setActiveSegment('plan')}
        className={`flex-1 py-2 rounded-lg items-center justify-center ${activeSegment === 'plan' ? 'bg-white shadow-xs' : ''}`}
      >
        <Text
          className={`text-xs font-semibold ${activeSegment === 'plan' ? 'text-neutral-900 font-bold' : 'text-neutral-500'}`}
        >
          Medications
        </Text>
      </TouchableOpacity>
      <TouchableOpacity
        onPress={() => setActiveSegment('sync')}
        className={`flex-1 py-2 rounded-lg items-center justify-center ${activeSegment === 'sync' ? 'bg-white shadow-xs' : ''}`}
      >
        <Text
          className={`text-xs font-semibold ${activeSegment === 'sync' ? 'text-neutral-900 font-bold' : 'text-neutral-500'}`}
        >
          Sync
        </Text>
      </TouchableOpacity>
    </View>
  );

  // Sync segment early return
  if (activeSegment === 'sync') {
    return (
      <View className="flex-1 bg-[#f2f2f7]">
        <View className="bg-white border-b border-neutral-100 pt-4 pb-2 px-5">
          {renderSwitcher()}
        </View>
        <SyncDashboard syncLogs={syncLogs} onTriggerSync={onTriggerSync} isSyncing={isSyncing} />
      </View>
    );
  }

  // Care segment early return
  if (activeSegment === 'care') {
    return (
      <View className="flex-1 bg-[#f2f2f7]">
        {/* Header */}
        <View className="bg-white border-b border-neutral-100 pt-5 pb-3 px-6 space-y-3 shadow-xs">
          <View className="flex-row items-center justify-between">
            <Text className="text-2xl font-bold text-neutral-900 tracking-tight">
              Care Dashboard
            </Text>
            <View className="flex-row items-center gap-2">
              <TouchableOpacity
                onPress={() => setShowCreateTask((v) => !v)}
                className="px-3 py-1.5 rounded-full bg-[#007aff] active:opacity-90"
              >
                <Text className="text-[11px] font-bold text-white">
                  {showCreateTask ? 'Close' : '+ New Task'}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={onOpenQuickActions}
                className="w-9 h-9 rounded-full bg-blue-50 items-center justify-center active:scale-95 shadow-xs"
              >
                <Plus size={16} color="#007aff" />
              </TouchableOpacity>
            </View>
          </View>
          {renderSwitcher()}
        </View>

        <ScrollView className="flex-1 p-5 space-y-5">
          {showCreateTask && (
            <View className="bg-white rounded-2xl p-4 border border-blue-100 space-y-3 shadow-sm">
              <Text className="text-xs font-bold text-neutral-900">Create Care Task</Text>
              <TextInput
                value={newTaskTitle}
                onChangeText={setNewTaskTitle}
                placeholder="e.g. Pick up Dad's lab report"
                className="bg-neutral-50 border border-neutral-200 rounded-xl px-3 py-2 text-xs text-neutral-900"
              />
              <View className="flex-row gap-2">
                {people.slice(0, 2).map((p) => (
                  <TouchableOpacity
                    key={p.id}
                    onPress={() => setNewTaskPersonId(p.id)}
                    className={`px-3 py-1.5 rounded-full border ${
                      newTaskPersonId === p.id
                        ? 'bg-[#007aff] border-[#007aff]'
                        : 'bg-neutral-50 border-neutral-200'
                    }`}
                  >
                    <Text
                      className={`text-[11px] font-bold ${
                        newTaskPersonId === p.id ? 'text-white' : 'text-neutral-700'
                      }`}
                    >
                      {p.name}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
              <View className="flex-row gap-2">
                <TextInput
                  value={newTaskAssignee}
                  onChangeText={setNewTaskAssignee}
                  placeholder="Assignee (e.g. Priya)"
                  className="flex-1 bg-neutral-50 border border-neutral-200 rounded-xl px-3 py-2 text-xs text-neutral-900"
                />
                <TextInput
                  value={newTaskDue}
                  onChangeText={setNewTaskDue}
                  placeholder="Due time"
                  className="flex-1 bg-neutral-50 border border-neutral-200 rounded-xl px-3 py-2 text-xs text-neutral-900"
                />
              </View>
              <TouchableOpacity
                onPress={handleCreateTask}
                disabled={isCreatingTask || !newTaskTitle.trim()}
                className="bg-[#007aff] py-2.5 rounded-xl items-center justify-center active:opacity-90"
              >
                <Text className="text-xs font-bold text-white">
                  {isCreatingTask ? 'Assigning...' : 'Assign Task'}
                </Text>
              </TouchableOpacity>
            </View>
          )}
          {selectedTaskDetail && (
            <View className="bg-blue-50/80 rounded-2xl p-4 border border-blue-200 space-y-2">
              <View className="flex-row items-center justify-between">
                <Text className="text-xs font-bold text-blue-900">
                  Assigned Task · Permitted Parent Context Only
                </Text>
                <TouchableOpacity onPress={() => setSelectedTaskDetail(null)}>
                  <Text className="text-[11px] font-bold text-[#007aff]">Close</Text>
                </TouchableOpacity>
              </View>
              {selectedTaskDetail.accessDenied ? (
                <Text className="text-xs font-semibold text-amber-800">
                  Access denied: caregiver grant required for this task.
                </Text>
              ) : (
                <View className="space-y-1">
                  <Text className="text-sm font-bold text-neutral-900">
                    {selectedTaskDetail.title}
                  </Text>
                  <Text className="text-xs font-semibold text-neutral-600">
                    Assignee: {selectedTaskDetail.assignee} · Due: {selectedTaskDetail.time} ·
                    Status: {selectedTaskDetail.status}
                  </Text>
                  <Text className="text-xs font-bold text-blue-800">
                    Permitted Parent: {selectedTaskDetail.parentName}
                    {selectedTaskDetail.parentRelationship
                      ? ` (${selectedTaskDetail.parentRelationship})`
                      : ''}
                    {selectedTaskDetail.parentCity ? ` · ${selectedTaskDetail.parentCity}` : ''}
                  </Text>
                </View>
              )}
            </View>
          )}

          {[
            'Needs attention',
            'Overdue',
            'Today',
            'Upcoming',
            'Waiting for someone',
            'Completed'
          ].map((sec) => {
            const secTasks = tasks.filter((t) => t.section === sec);
            if (secTasks.length === 0) return null;
            return (
              <View key={sec} className="space-y-2.5">
                <Text className="text-xs font-bold uppercase text-neutral-400 tracking-wider pl-1">
                  {sec}
                </Text>
                <View className="space-y-3">
                  {secTasks.map((task) => (
                    <View
                      key={task.id}
                      className="bg-white rounded-2xl p-5 shadow-sm shadow-neutral-100 space-y-4"
                    >
                      <View className="flex-row justify-between items-start">
                        <TouchableOpacity
                          onPress={() => handleOpenTask(task)}
                          className="space-y-1 pr-2 flex-1"
                        >
                          <Text className="text-sm font-bold text-neutral-800 leading-snug">
                            {task.title}
                          </Text>
                          <Text className="text-[10px] font-semibold text-neutral-400">
                            {task.parentName ? `${task.parentName} · ` : ''}Assigned to{' '}
                            {task.assignee} · {task.status}
                            {task.status === 'completed' && task.completedBy
                              ? ` · Completed by ${task.completedBy}${task.completedAt ? ` at ${task.completedAt}` : ''}`
                              : ''}
                          </Text>
                        </TouchableOpacity>
                        <View className="bg-neutral-50 px-2.5 py-0.5 rounded-full shrink-0 border border-neutral-100/50">
                          <Text className="text-[9px] font-semibold text-neutral-500">
                            {task.time}
                          </Text>
                        </View>
                      </View>

                      {/* Actions */}
                      <View className="flex-row gap-2.5 pt-3 border-t border-neutral-100">
                        {task.status !== 'completed' && (
                          <TouchableOpacity
                            onPress={() => handleCompleteTask(task.id)}
                            className="flex-1 bg-[#34c759] py-2 rounded-xl items-center justify-center active:opacity-90"
                          >
                            <Text className="text-[10px] font-bold text-white">Complete</Text>
                          </TouchableOpacity>
                        )}
                        <TouchableOpacity
                          onPress={() => handleReassignTask(task.id)}
                          className="flex-1 bg-neutral-100 py-2 rounded-xl items-center justify-center active:opacity-90"
                        >
                          <Text className="text-[10px] font-bold text-neutral-700">Reassign</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={() => handleMessageTask(task.assignee)}
                          className="flex-1 bg-blue-50 py-2 rounded-xl items-center justify-center active:opacity-90"
                        >
                          <Text className="text-[10px] font-bold text-[#007aff]">Message</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  ))}
                </View>
              </View>
            );
          })}
          <View className="h-24" />
        </ScrollView>
      </View>
    );
  }

  // Medications plan segment
  return (
    <ScrollView className="flex-1 bg-[#f2f2f7]">
      {/* Header */}
      <View className="bg-white border-b border-neutral-100 pt-5 pb-3 px-6 space-y-3 shadow-xs">
        <View className="flex-row items-center justify-between">
          <Text className="text-2xl font-bold text-neutral-900 tracking-tight">Medications</Text>
          <TouchableOpacity
            onPress={onOpenQuickActions}
            className="w-9 h-9 rounded-full bg-blue-50 items-center justify-center active:scale-95 shadow-xs"
          >
            <Plus size={16} color="#007aff" />
          </TouchableOpacity>
        </View>
        {renderSwitcher()}
      </View>

      <View className="p-5 space-y-5">
        {/* Dad Section */}
        <View className="space-y-2.5">
          <View className="flex-row items-center justify-between px-1">
            <View className="flex-row items-center gap-2">
              <Image
                source={{ uri: people.find((p) => p.id === 'dad')?.avatarUrl }}
                className="w-6.5 h-6.5 rounded-full"
              />
              <Text className="text-sm font-bold text-neutral-800">Dad's Medications</Text>
            </View>
            <View className="bg-blue-50 px-2.5 py-0.5 rounded-full">
              <Text className="text-[9px] font-bold text-[#007aff]">Adherence 92%</Text>
            </View>
          </View>

          <View className="bg-white rounded-2xl p-5 shadow-sm shadow-neutral-100 space-y-4">
            {dadMeds.map((med, idx) => (
              <View
                key={idx}
                className="flex-row items-center justify-between border-b border-neutral-100 pb-3 last:border-0 last:pb-0"
              >
                <View className="flex-row items-center gap-3">
                  <View className="w-8 h-8 rounded-full bg-blue-50 items-center justify-center">
                    <Pill size={14} color="#007aff" />
                  </View>
                  <View>
                    <Text className="text-xs font-bold text-neutral-800">{med.name}</Text>
                    <Text className="text-[9px] text-neutral-400 font-semibold mt-0.5">
                      {med.dose} · {med.time}
                      {med.definitionSource
                        ? ` · Rx: ${med.definitionSource} / Adherence: ${med.adherenceSource}`
                        : ''}
                    </Text>
                  </View>
                </View>
                <TouchableOpacity
                  onPress={() => {
                    const isCurrentlyTaken = med.status.includes('Taken');
                    const medId = med.name.toLowerCase().includes('atorvastatin')
                      ? 'rec-5'
                      : `med-${med.name.toLowerCase().replace(/\s+/g, '-')}`;
                    context.handleConfirmMedication(medId, med.name, !isCurrentlyTaken);
                  }}
                  activeOpacity={0.75}
                  className={`px-3 py-1.5 rounded-full ${med.status.includes('Taken') ? 'bg-emerald-50 border border-emerald-200' : 'bg-blue-50 border border-blue-200'}`}
                >
                  <Text
                    className={`text-[9px] font-bold ${med.status.includes('Taken') ? 'text-[#34c759]' : 'text-[#007aff]'}`}
                  >
                    {med.status.includes('Taken') ? '✓ Taken' : 'Mark Taken'}
                  </Text>
                </TouchableOpacity>
              </View>
            ))}

            {/* Dad Actions */}
            <View className="flex-row gap-2.5 pt-3 border-t border-neutral-100">
              <TouchableOpacity
                onPress={() => context.sendMedicationReminder('rec-5')}
                className="flex-1 bg-neutral-50 py-2.5 rounded-xl flex-row items-center justify-center gap-1 active:opacity-90"
              >
                <Bell size={12} color="#007aff" />
                <Text className="text-[10px] font-bold text-[#007aff]">Remind</Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => router.push('/parent/dad')}
                className="flex-1 bg-neutral-50 py-2.5 rounded-xl flex-row items-center justify-center gap-1 active:opacity-90"
              >
                <Eye size={12} color="#8e8e93" />
                <Text className="text-[10px] font-bold text-neutral-600">View</Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={onOpenQuickActions}
                className="flex-1 bg-neutral-50 py-2.5 rounded-xl flex-row items-center justify-center gap-1 active:opacity-90"
              >
                <Edit size={12} color="#8e8e93" />
                <Text className="text-[10px] font-bold text-neutral-600">Edit</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>

        {/* Mom Section */}
        <View className="space-y-2.5">
          <View className="flex-row items-center justify-between px-1">
            <View className="flex-row items-center gap-2">
              <Image
                source={{ uri: people.find((p) => p.id === 'mom')?.avatarUrl }}
                className="w-6.5 h-6.5 rounded-full"
              />
              <Text className="text-sm font-bold text-neutral-800">Mom's Medications</Text>
            </View>
            <View className="bg-blue-50 px-2.5 py-0.5 rounded-full">
              <Text className="text-[9px] font-bold text-[#007aff]">Adherence 98%</Text>
            </View>
          </View>

          <View className="bg-white rounded-2xl p-5 shadow-sm shadow-neutral-100 space-y-4">
            {momMeds.map((med, idx) => (
              <View
                key={idx}
                className="flex-row items-center justify-between border-b border-neutral-100 pb-3 last:border-0 last:pb-0"
              >
                <View className="flex-row items-center gap-3">
                  <View className="w-8 h-8 rounded-full bg-blue-50 items-center justify-center">
                    <Pill size={14} color="#007aff" />
                  </View>
                  <View>
                    <Text className="text-xs font-bold text-neutral-800">{med.name}</Text>
                    <Text className="text-[9px] text-neutral-400 font-semibold mt-0.5">
                      {med.dose} · {med.time}
                      {med.definitionSource
                        ? ` · Rx: ${med.definitionSource} / Adherence: ${med.adherenceSource}`
                        : ''}
                    </Text>
                  </View>
                </View>
                <TouchableOpacity
                  onPress={() => {
                    const isCurrentlyTaken = med.status.includes('Taken');
                    const medId = med.name.toLowerCase().includes('atorvastatin')
                      ? 'rec-5'
                      : `med-${med.name.toLowerCase().replace(/\s+/g, '-')}`;
                    context.handleConfirmMedication(medId, med.name, !isCurrentlyTaken);
                  }}
                  activeOpacity={0.75}
                  className={`px-3 py-1.5 rounded-full ${med.status.includes('Taken') ? 'bg-emerald-50 border border-emerald-200' : 'bg-blue-50 border border-blue-200'}`}
                >
                  <Text
                    className={`text-[9px] font-bold ${med.status.includes('Taken') ? 'text-[#34c759]' : 'text-[#007aff]'}`}
                  >
                    {med.status.includes('Taken') ? '✓ Taken' : 'Mark Taken'}
                  </Text>
                </TouchableOpacity>
              </View>
            ))}

            {/* Mom Actions */}
            <View className="flex-row gap-2.5 pt-3 border-t border-neutral-100">
              <TouchableOpacity
                onPress={() =>
                  context.showToast('Medication adherence check SMS dispatched to Mom.')
                }
                className="flex-1 bg-neutral-50 py-2.5 rounded-xl flex-row items-center justify-center gap-1 active:opacity-90"
              >
                <Bell size={12} color="#007aff" />
                <Text className="text-[10px] font-bold text-[#007aff]">Remind</Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => router.push('/parent/mom')}
                className="flex-1 bg-neutral-50 py-2.5 rounded-xl flex-row items-center justify-center gap-1 active:opacity-90"
              >
                <Eye size={12} color="#8e8e93" />
                <Text className="text-[10px] font-bold text-neutral-600">View</Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={onOpenQuickActions}
                className="flex-1 bg-neutral-50 py-2.5 rounded-xl flex-row items-center justify-center gap-1 active:opacity-90"
              >
                <Edit size={12} color="#8e8e93" />
                <Text className="text-[10px] font-bold text-neutral-600">Edit</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>

        {/* Appointments Section */}
        <View className="space-y-2.5">
          <View className="flex-row items-center gap-2 px-1">
            <Calendar size={16} color="#ff3b30" />
            <Text className="text-xs font-bold text-neutral-400 uppercase tracking-widest">
              Upcoming Appointments
            </Text>
          </View>

          {/* Dynamic FHIR / Context Appointments List (APT-001) */}
          {(fhirAppointments.length > 0
            ? fhirAppointments
            : context.appointments.length > 0
              ? context.appointments.map((a) => {
                  const matchedPerson = people.find((p) => p.id === a.personId);
                  const pTz = matchedPerson?.timezone || 'Asia/Kolkata';
                  const pAbbr = getTimezoneAbbreviation(new Date(), pTz) || 'IST';
                  const hasZone = /\b(IST|GMT|BST|UTC|EST|PST)\b/i.test(a.time || '');
                  const isoGuess = buildParentLocalAppointmentIso(a.date, a.time, pTz);
                  const coordTime =
                    coordinatorTz && coordinatorTz !== pTz
                      ? formatCoordinatorLocalTime(isoGuess, coordinatorTz)
                      : '';
                  return {
                    id: a.id,
                    personId: a.personId,
                    parentName: matchedPerson?.name || (a.personId === 'mom' ? 'Mom' : 'Dad'),
                    specialty: a.specialty,
                    doctorName: a.doctorName,
                    timeLabel: `${a.date} · ${a.time}${hasZone ? '' : ` ${pAbbr}`}`,
                    coordinatorTimeLabel: coordTime ? `Your time: ${coordTime}` : undefined,
                    location: a.location
                  };
                })
              : [
                  {
                    id: 'default-apt-1',
                    personId: 'dad',
                    parentName: people.find((p) => p.id === 'dad')?.name || 'Dad',
                    specialty: 'Cardiology',
                    doctorName: 'Dr. Sharma',
                    timeLabel: 'Tomorrow · 4:00 PM IST',
                    location: 'Apollo Hospital Chennai'
                  }
                ]
          ).map((appt) => (
            <View
              key={appt.id}
              className="bg-white rounded-2xl p-5 shadow-sm shadow-neutral-100 space-y-3.5"
            >
              <View className="flex-row justify-between items-start">
                <View className="space-y-0.5">
                  <Text className="text-xs font-bold text-neutral-400 uppercase tracking-wider">
                    {appt.parentName}
                  </Text>
                  <Text className="text-sm font-bold text-neutral-800">{appt.specialty}</Text>
                </View>
                <View className="bg-red-50 border border-red-100/50 px-2.5 py-0.5 rounded-full">
                  <Text className="text-[9px] font-bold text-[#ff3b30]">{appt.timeLabel}</Text>
                </View>
              </View>
              <Text className="text-xs text-neutral-500 font-semibold">
                {appt.location} · {appt.doctorName}
                {appt.coordinatorTimeLabel ? ` · ${appt.coordinatorTimeLabel}` : ''}
              </Text>

              {/* Actions */}
              <View className="flex-row gap-2.5 pt-3 border-t border-neutral-100">
                <TouchableOpacity
                  onPress={() => router.push(`/parent/${appt.personId}/prepare`)}
                  className="flex-1 bg-blue-50 py-2 rounded-xl items-center justify-center active:opacity-90 shadow-xs"
                >
                  <Text className="text-[10px] font-bold text-[#007aff]">Prepare</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => context.showToast(`${appt.specialty} appointment details shared.`)}
                  className="flex-1 bg-neutral-100 py-2 rounded-xl items-center justify-center active:opacity-90 shadow-xs"
                >
                  <Text className="text-[10px] font-bold text-neutral-600">Share</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() =>
                    context.showToast(`Caregiver Priya assigned to accompany ${appt.parentName}.`)
                  }
                  className="flex-1 bg-neutral-100 py-2 rounded-xl items-center justify-center active:opacity-90 shadow-xs"
                >
                  <Text className="text-[10px] font-bold text-neutral-600">Assign Caregiver</Text>
                </TouchableOpacity>
              </View>
            </View>
          ))}
        </View>

        {/* Care Providers Circle Section */}
        <View className="space-y-2.5 mb-12">
          <View className="flex-row items-center gap-2 px-1">
            <Users size={16} color="#8e8e93" />
            <Text className="text-xs font-bold text-neutral-400 uppercase tracking-widest">
              Active Care circle
            </Text>
          </View>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            className="flex-row gap-3 py-1"
          >
            {context.familyMembers.map((member) => (
              <TouchableOpacity
                key={member.id}
                onPress={() => router.push(`/caregiver/${member.id}`)}
                className="bg-white rounded-2xl p-4 border border-neutral-100 items-center space-y-1.5 w-24 shrink-0 shadow-sm active:scale-95"
              >
                <Image source={{ uri: member.avatarUrl }} className="w-10 h-10 rounded-full" />
                <View className="items-center">
                  <Text
                    className="text-[10px] font-bold text-neutral-800 text-center"
                    numberOfLines={1}
                  >
                    {member.name}
                  </Text>
                  <Text className="text-[8px] text-neutral-400 font-semibold text-center mt-0.5">
                    {member.relationship}
                  </Text>
                </View>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>
        <View className="h-28" />
      </View>
    </ScrollView>
  );
};
