import React, { useContext, useEffect, useState, useMemo } from 'react';
import { View, Text, ScrollView, TextInput, TouchableOpacity } from 'react-native';
import { AppContext } from '../store/AppContext';
import { apiClient } from '../services/api-client/client';
import {
  ArrowLeft,
  Search,
  X,
  Mic,
  Pill,
  Calendar,
  History,
  Activity,
  Upload,
  CheckCircle2
} from 'lucide-react-native';
import { HealthRecordItem, DocumentItem } from '../types';
import { DocumentVault } from './DocumentVault';
import { MedicalRecordsPanel } from './MedicalRecordsPanel';

type Segment = 'search' | 'vault' | 'medical';

const SegmentTabs: React.FC<{ active: Segment; onChange: (s: Segment) => void }> = ({
  active,
  onChange
}) => (
  <View className="flex-row bg-neutral-200/60 p-0.5 rounded-xl">
    {(
      [
        { id: 'search', label: 'Timeline' },
        { id: 'medical', label: 'Medical Records' },
        { id: 'vault', label: 'Documents' }
      ] as const
    ).map((tab) => (
      <TouchableOpacity
        key={tab.id}
        onPress={() => onChange(tab.id)}
        className={`flex-1 py-1.5 rounded-lg items-center justify-center ${active === tab.id ? 'bg-white shadow-sm' : ''}`}
      >
        <Text
          className={`text-xs ${active === tab.id ? 'font-bold text-neutral-900' : 'font-semibold text-neutral-500'}`}
        >
          {tab.label}
        </Text>
      </TouchableOpacity>
    ))}
  </View>
);

interface SearchRecordsScreenProps {
  records: HealthRecordItem[];
  recentSearches: string[];
  onBack: () => void;
  onSelectRecord: (record: HealthRecordItem) => void;
  onAskAIQuery: (query: string) => void;
  onClearRecentSearches: () => void;
  onRemoveRecentSearch: (search: string) => void;
  documents: DocumentItem[];
  onAddDocument: (doc: DocumentItem) => void;
  showToast: (msg: string) => void;
  onNavigateModule?: (route: string) => void;
}

interface TimelineItem {
  id: string;
  dateGroup: 'Today' | 'Yesterday' | 'Aug 14' | 'Aug 12' | string;
  category: 'medication' | 'lab' | 'vital' | 'appointment' | 'document' | 'symptom';
  title: string;
  subtitle: string;
  time: string;
}

const timelineData: TimelineItem[] = [
  {
    id: 'time-1',
    dateGroup: 'Today',
    category: 'medication',
    title: 'Medication taken',
    subtitle: 'Atorvastatin 20mg • Daily Dose',
    time: '8:05 AM'
  },
  {
    id: 'time-2',
    dateGroup: 'Yesterday',
    category: 'vital',
    title: 'Blood pressure recorded',
    subtitle: '142/88 mmHg • Omron Device',
    time: '3:15 PM'
  },
  {
    id: 'time-3',
    dateGroup: 'Yesterday',
    category: 'appointment',
    title: 'Doctor appointment',
    subtitle: 'Cardiology Consultation • Dr. Sharma',
    time: '11:30 AM'
  },
  {
    id: 'time-4',
    dateGroup: 'Aug 14',
    category: 'document',
    title: 'Lab report uploaded',
    subtitle: 'Apollo Fasting Blood Panel scan',
    time: '5:40 PM'
  },
  {
    id: 'time-5',
    dateGroup: 'Aug 12',
    category: 'symptom',
    title: 'Check-in completed',
    subtitle: 'Dad reported feeling fine & hydrated',
    time: '9:00 AM'
  }
];

export const SearchRecordsScreen: React.FC<SearchRecordsScreenProps> = ({
  records,
  recentSearches,
  onBack,
  onSelectRecord,
  onAskAIQuery,
  onClearRecentSearches,
  onRemoveRecentSearch,
  documents,
  onAddDocument,
  showToast,
  onNavigateModule
}) => {
  const context = useContext(AppContext);
  const [activeSegment, setActiveSegment] = useState<Segment>('search');
  const [searchQuery, setSearchQuery] = useState('');
  const [timelineFilter, setTimelineFilter] = useState<
    'all' | 'medication' | 'lab' | 'vital' | 'appointment' | 'document' | 'symptom'
  >('all');
  const [fhirAccessDenied, setFhirAccessDenied] = useState(false);
  const [timelineItems, setTimelineItems] = useState<TimelineItem[]>([]);
  const [timelineCursor, setTimelineCursor] = useState<string | null>(null);
  const [timelineHasMore, setTimelineHasMore] = useState(false);
  const [timelineLoadingMore, setTimelineLoadingMore] = useState(false);
  const [localPageSize, setLocalPageSize] = useState(4);
  const [dbSearchResults, setDbSearchResults] = useState<
    Array<{
      id: string;
      module: string;
      route: string;
      title: string;
      subtitle: string;
      subject_name?: string;
      tag?: string;
    }>
  >([]);
  const [fhirLabReports, setFhirLabReports] = useState<
    Array<{
      id: string;
      panel: string;
      source: string;
      dateLabel: string;
      values: Array<{ name: string; value: string; ref?: string }>;
    }>
  >([]);

  const activeSubjectId =
    context?.people.find((p) => p.id === context.currentPersonId)?.backendSubjectId ||
    context?.people[0]?.backendSubjectId;

  useEffect(() => {
    let active = true;
    if (!activeSubjectId || !/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(activeSubjectId)) {
      setFhirLabReports([]);
      return;
    }
    apiClient.subjects
      .getFhirDiagnosticReports(activeSubjectId)
      .then((bundle: any) => {
        if (!active) return;
        const entries: any[] = Array.isArray(bundle?.entry) ? bundle.entry : [];
        const reports = entries
          .map((e) => e?.resource)
          .filter((r) => r?.resourceType === 'DiagnosticReport');
        const obsList = entries
          .map((e) => e?.resource)
          .filter((r) => r?.resourceType === 'Observation');
        setFhirAccessDenied(false);
        setFhirLabReports(
          reports.map((dr, idx) => {
            const rawDate = dr.effectiveDateTime || dr.issued;
            const dateLabel = rawDate
              ? new Date(rawDate).toLocaleDateString('en-US', {
                  month: 'short',
                  day: 'numeric',
                  year: 'numeric'
                })
              : 'Recent';
            return {
              id: String(dr.id || `dr-${idx}`),
              panel: String(dr.code?.text || 'Laboratory Panel'),
              source: `${dr.performer?.[0]?.display || 'FHIR Lab'} · FHIR R4`,
              dateLabel,
              values: obsList.map((o) => ({
                name: String(o.code?.text || o.code?.coding?.[0]?.display || 'Lab'),
                value:
                  o.valueQuantity?.value !== undefined
                    ? `${o.valueQuantity.value} ${o.valueQuantity.unit || ''}`.trim()
                    : 'Recorded',
                ref: o.referenceRange?.[0]?.text ? String(o.referenceRange[0].text) : undefined
              }))
            };
          })
        );
      })
      .catch((err: any) => {
        if (!active) return;
        setFhirLabReports([]);
        if (err?.status === 401 || err?.status === 403) {
          setFhirAccessDenied(true);
        }
      });
    return () => {
      active = false;
    };
  }, [activeSubjectId]);

  useEffect(() => {
    const q = searchQuery.trim();
    const famId = context?.activeFamilyId;
    if (!q || !famId || !/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(famId)) {
      setDbSearchResults([]);
      return;
    }
    let active = true;
    const timer = setTimeout(() => {
      apiClient.search
        .query(q, famId)
        .then((res) => {
          if (active && Array.isArray(res?.data?.results)) {
            setDbSearchResults(res.data.results);
          }
        })
        .catch(() => {
          if (active) setDbSearchResults([]);
        });
    }, 200);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [searchQuery, context?.activeFamilyId]);

  const timelineFilters = [
    { id: 'all', label: 'All' },
    { id: 'medication', label: 'Medications' },
    { id: 'lab', label: 'Labs' },
    { id: 'vital', label: 'Vitals' },
    { id: 'appointment', label: 'Appointments' },
    { id: 'document', label: 'Documents' },
    { id: 'symptom', label: 'Symptoms' }
  ] as const;

  useEffect(() => {
    setLocalPageSize(4);
    const sid = activeSubjectId;
    const famId = context?.activeFamilyId;
    const hasUuid =
      (sid && /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(sid)) ||
      (famId && /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(famId));
    if (!hasUuid) {
      setTimelineItems([]);
      setTimelineCursor(null);
      setTimelineHasMore(false);
      return;
    }
    let active = true;
    apiClient.timeline
      .list({
        subject_id: sid && /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(sid) ? sid : undefined,
        family_id: famId && /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(famId) ? famId : undefined,
        category: timelineFilter,
        limit: 4
      })
      .then((res) => {
        if (!active) return;
        const items = Array.isArray(res?.data?.items) ? res.data.items : [];
        setTimelineItems(items);
        setTimelineCursor(res?.data?.next_cursor || null);
        setTimelineHasMore(Boolean(res?.data?.has_more));
      })
      .catch(() => {
        if (active) {
          setTimelineItems([]);
          setTimelineCursor(null);
          setTimelineHasMore(false);
        }
      });
    return () => {
      active = false;
    };
  }, [activeSubjectId, context?.activeFamilyId, timelineFilter]);

  const handleLoadMoreTimeline = async () => {
    if (timelineLoadingMore) return;
    if (timelineItems.length > 0 && timelineCursor) {
      setTimelineLoadingMore(true);
      try {
        const sid = activeSubjectId;
        const famId = context?.activeFamilyId;
        const res = await apiClient.timeline.list({
          subject_id: sid && /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(sid) ? sid : undefined,
          family_id: famId && /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(famId) ? famId : undefined,
          category: timelineFilter,
          cursor: timelineCursor,
          limit: 4
        });
        const nextItems: TimelineItem[] = Array.isArray(res?.data?.items) ? res.data.items : [];
        setTimelineItems((prev) => {
          const seen = new Set(prev.map((p) => p.id));
          return [...prev, ...nextItems.filter((item) => !seen.has(item.id))];
        });
        setTimelineCursor(res?.data?.next_cursor || null);
        setTimelineHasMore(Boolean(res?.data?.has_more));
      } finally {
        setTimelineLoadingMore(false);
      }
    } else {
      setLocalPageSize((prev) => prev + 4);
    }
  };

  const filteredTimeline = useMemo(() => {
    if (timelineItems.length > 0) return timelineItems;
    const base =
      timelineFilter === 'all'
        ? timelineData
        : timelineData.filter((item) => item.category === timelineFilter);
    return base.slice(0, localPageSize);
  }, [timelineItems, timelineFilter, localPageSize]);

  const canLoadMoreTimeline =
    timelineItems.length > 0
      ? timelineHasMore
      : (timelineFilter === 'all'
          ? timelineData.length
          : timelineData.filter((item) => item.category === timelineFilter).length) > localPageSize;

  // Grouped timeline helper
  const groupedTimeline = useMemo(() => {
    const groups: { [key: string]: TimelineItem[] } = {};
    filteredTimeline.forEach((item) => {
      if (!groups[item.dateGroup]) {
        groups[item.dateGroup] = [];
      }
      groups[item.dateGroup].push(item);
    });
    return groups;
  }, [filteredTimeline]);

  // Filtered records
  const filteredRecords = useMemo(() => {
    return records.filter((rec) => {
      const matchesCategory = timelineFilter !== 'all' ? rec.category === timelineFilter : true;
      const query = searchQuery.trim().toLowerCase();
      if (!query) return matchesCategory;
      const tokens = query.split(/\s+/).filter(Boolean);
      const hay = [
        rec.title,
        rec.subtitle || '',
        rec.details || '',
        rec.tag || '',
        rec.category || '',
        rec.personId || ''
      ]
        .join(' ')
        .toLowerCase();
      const matchesText = tokens.every((tok) => hay.includes(tok));
      return matchesCategory && matchesText;
    });
  }, [records, timelineFilter, searchQuery]);

  if (activeSegment === 'vault' || activeSegment === 'medical') {
    return (
      <View className="flex-1 bg-[#f2f2f7]">
        {/* Header Segment */}
        <View className="bg-white border-b border-neutral-100 pt-5 pb-3 px-5 space-y-3">
          <View className="flex-row items-center justify-between">
            <TouchableOpacity onPress={onBack} className="p-1.5 bg-neutral-100 rounded-full">
              <ArrowLeft size={16} color="#8e8e93" />
            </TouchableOpacity>
            <Text className="text-lg font-bold text-neutral-900">Health Records</Text>
            <View className="w-8 h-8" />
          </View>

          <SegmentTabs active={activeSegment} onChange={setActiveSegment} />
        </View>

        {activeSegment === 'medical' ? (
          <MedicalRecordsPanel />
        ) : (
          <DocumentVault
            documents={documents}
            onAddDocument={onAddDocument}
            onAskAI={onAskAIQuery}
            showToast={showToast}
          />
        )}
      </View>
    );
  }

  return (
    <ScrollView className="flex-1 bg-[#f2f2f7]">
      {/* Search Header Segment */}
      <View className="bg-white border-b border-neutral-100 pt-5 pb-3 px-5 space-y-3">
        <View className="flex-row items-center justify-between">
          <TouchableOpacity onPress={onBack} className="p-1.5 bg-neutral-100 rounded-full">
            <ArrowLeft size={16} color="#8e8e93" />
          </TouchableOpacity>
          <Text className="text-lg font-bold text-neutral-900">Health Timeline</Text>
          <View className="w-8 h-8" />
        </View>

        <SegmentTabs active={activeSegment} onChange={setActiveSegment} />
      </View>

      <View className="p-5 space-y-6">
        {/* Search Input bar */}
        <View className="relative flex-row items-center bg-white rounded-xl px-4 py-0.5 border border-neutral-200 shadow-xs">
          <Search size={15} color="#8e8e93" />
          <TextInput
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Search timeline & reports..."
            placeholderTextColor="#8e8e93"
            className="flex-1 px-3 py-3 text-xs text-neutral-800 font-semibold"
          />
          {searchQuery ? (
            <TouchableOpacity onPress={() => setSearchQuery('')}>
              <X size={14} color="#ff3b30" />
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              onPress={() => onAskAIQuery('Search all recent clinical notes and medications')}
            >
              <Mic size={14} color="#8e8e93" />
            </TouchableOpacity>
          )}
        </View>

        {/* Timeline Horizontal Filters */}
        <View className="space-y-2">
          <Text className="text-[10px] font-bold text-neutral-400 uppercase tracking-widest pl-1">
            Filters
          </Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            className="flex-row gap-2.5 py-1"
          >
            {timelineFilters.map((filter) => (
              <TouchableOpacity
                key={filter.id}
                onPress={() => setTimelineFilter(filter.id)}
                className={`px-4 py-2 rounded-full border ${
                  timelineFilter === filter.id
                    ? 'bg-[#007aff] border-[#007aff]'
                    : 'bg-white border-neutral-200'
                }`}
              >
                <Text
                  className={`text-xs font-bold ${
                    timelineFilter === filter.id ? 'text-white' : 'text-neutral-700'
                  }`}
                >
                  {filter.label}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>

        {/* FHIR Access Restricted Banner (non-leaking) */}
        {(timelineFilter === 'lab' || timelineFilter === 'all') && fhirAccessDenied && (
          <View className="bg-amber-50 rounded-2xl p-4 border border-amber-200">
            <Text className="text-xs font-bold text-amber-900">
              Clinical lab access is restricted. Active authorization and consent are required.
            </Text>
          </View>
        )}

        {/* FHIR DiagnosticReport + Observations (Labs) */}
        {(timelineFilter === 'lab' || timelineFilter === 'all') && fhirLabReports.length > 0 && (
          <View className="space-y-2.5">
            <Text className="text-xs font-black text-slate-800">
              Lab Reports (FHIR DiagnosticReport)
            </Text>
            {fhirLabReports.map((rep) => (
              <View
                key={rep.id}
                className="bg-white rounded-2xl p-4 border border-blue-100 space-y-2"
              >
                <View className="flex-row items-center justify-between">
                  <Text className="text-xs font-black text-slate-900 flex-1 pr-2">
                    {rep.panel}
                  </Text>
                  <View className="bg-blue-50 px-2 py-0.5 rounded-full">
                    <Text className="text-[9px] font-bold text-[#007aff]">FHIR R4</Text>
                  </View>
                </View>
                <Text className="text-[10px] font-semibold text-slate-500">
                  Source: {rep.source} · Date: {rep.dateLabel}
                </Text>
                <View className="border-t border-slate-100 pt-2 space-y-1">
                  {rep.values.map((v, vIdx) => (
                    <View key={vIdx} className="flex-row items-center justify-between">
                      <Text className="text-xs font-semibold text-slate-700">{v.name}</Text>
                      <Text className="text-xs font-bold text-emerald-700">
                        {v.value}
                        {v.ref ? ` (Ref ${v.ref})` : ''}
                      </Text>
                    </View>
                  ))}
                </View>
              </View>
            ))}
          </View>
        )}

        {/* Results for active search queries */}
        {searchQuery.trim().length > 0 && (
          <View className="space-y-3">
            {dbSearchResults.length > 0 && (
              <View className="space-y-2.5">
                <Text className="text-xs font-black text-slate-800">
                  Authorized Family Results ({dbSearchResults.length})
                </Text>
                {dbSearchResults.map((res) => (
                  <TouchableOpacity
                    key={res.id}
                    onPress={() => onNavigateModule?.(res.route)}
                    className="bg-white rounded-2xl p-4 border border-blue-100 flex-row gap-3 items-start"
                  >
                    <View className="w-8 h-8 rounded-full bg-blue-50 items-center justify-center shrink-0">
                      <Pill size={14} color="#007aff" />
                    </View>
                    <View className="flex-1 space-y-1">
                      <View className="flex-row justify-between items-start">
                        <Text className="text-xs font-black text-slate-900 flex-1 pr-2">
                          {res.title}
                        </Text>
                        <View className="bg-blue-50 px-2 py-0.5 rounded-full shrink-0">
                          <Text className="text-[8px] font-black text-[#007aff] uppercase">
                            {res.tag || res.module}
                          </Text>
                        </View>
                      </View>
                      <Text className="text-[10px] text-slate-500 font-semibold">
                        {res.subtitle} · Open {res.module} →
                      </Text>
                    </View>
                  </TouchableOpacity>
                ))}
              </View>
            )}

            <Text className="text-xs font-black text-slate-800">
              Filtered Records ({filteredRecords.length})
            </Text>
            {filteredRecords.length === 0 ? (
              <View className="bg-white rounded-2xl p-6 border border-slate-100 items-center justify-center">
                <Text className="text-xs font-bold text-slate-400">No matching records found.</Text>
              </View>
            ) : (
              <View className="space-y-2.5">
                {filteredRecords.map((rec) => (
                  <TouchableOpacity
                    key={rec.id}
                    onPress={() => onSelectRecord(rec)}
                    className="bg-white rounded-2xl p-4 border border-slate-100 flex-row gap-3 items-start"
                  >
                    <View
                      className={`w-8 h-8 rounded-full ${rec.iconBgColor || 'bg-slate-100'} items-center justify-center shrink-0`}
                    >
                      <Activity size={14} color="#4338ca" />
                    </View>
                    <View className="flex-1 space-y-1">
                      <View className="flex-row justify-between items-start">
                        <Text className="text-xs font-black text-slate-900 truncate max-w-[70%]">
                          {rec.title}
                        </Text>
                        {rec.tag && (
                          <View className="bg-[#eff4ff] px-2 py-0.5 rounded-full shrink-0">
                            <Text className="text-[8px] font-black text-[#4338ca] uppercase">
                              {rec.tag}
                            </Text>
                          </View>
                        )}
                      </View>
                      <Text className="text-[10px] text-slate-400 font-semibold leading-relaxed">
                        {rec.subtitle}
                      </Text>
                    </View>
                  </TouchableOpacity>
                ))}
              </View>
            )}
          </View>
        )}

        {/* APPROACHABLE TIMELINE BLOCK */}
        {!searchQuery && (
          <View className="space-y-4">
            <Text className="text-xs font-bold text-neutral-400 uppercase tracking-widest pl-1">
              Timeline
            </Text>

            {Object.keys(groupedTimeline).length === 0 ? (
              <View className="bg-white rounded-2xl p-6 border border-neutral-200/80 items-center justify-center">
                <Text className="text-xs font-semibold text-neutral-400">
                  No items match this filter.
                </Text>
              </View>
            ) : (
              <View className="space-y-6 relative pl-3">
                {/* Visual Timeline vertical line */}
                <View className="absolute left-[20px] top-[10px] bottom-[10px] w-0.5 bg-neutral-200" />

                {Object.keys(groupedTimeline).map((date) => (
                  <View key={date} className="space-y-3.5">
                    {/* Date Heading */}
                    <View className="flex-row items-center gap-2">
                      <View className="w-4 h-4 rounded-full bg-white border-[3px] border-[#007aff] z-10" />
                      <Text className="text-xs font-bold text-neutral-800">{date}</Text>
                    </View>

                    {/* Timeline group items */}
                    <View className="space-y-3 pl-6">
                      {groupedTimeline[date].map((item) => {
                        const iconColor =
                          item.category === 'medication'
                            ? '#007aff'
                            : item.category === 'vital'
                              ? '#ff3b30'
                              : item.category === 'appointment'
                                ? '#ff9500'
                                : item.category === 'document'
                                  ? '#34c759'
                                  : '#8e8e93';

                        return (
                          <View
                            key={item.id}
                            className="bg-white rounded-2xl p-4 border border-neutral-100 flex-row items-center justify-between shadow-xs"
                          >
                            <View className="flex-row items-center gap-3.5">
                              <View className="w-8 h-8 rounded-full bg-neutral-50 items-center justify-center border border-neutral-100">
                                {item.category === 'medication' ? (
                                  <Pill size={14} color={iconColor} />
                                ) : item.category === 'vital' ? (
                                  <Activity size={14} color={iconColor} />
                                ) : item.category === 'appointment' ? (
                                  <Calendar size={14} color={iconColor} />
                                ) : item.category === 'document' ? (
                                  <Upload size={14} color={iconColor} />
                                ) : (
                                  <CheckCircle2 size={14} color={iconColor} />
                                )}
                              </View>
                              <View className="space-y-0.5">
                                <Text className="text-xs font-bold text-neutral-800">
                                  {item.title}
                                </Text>
                                <Text className="text-[10px] text-neutral-400 font-semibold">
                                  {item.subtitle}
                                </Text>
                              </View>
                            </View>
                            <Text className="text-[9px] font-bold text-neutral-400">
                              {item.time}
                            </Text>
                          </View>
                        );
                      })}
                    </View>
                  </View>
                ))}
                {canLoadMoreTimeline && (
                  <TouchableOpacity
                    onPress={handleLoadMoreTimeline}
                    disabled={timelineLoadingMore}
                    className="bg-white border border-blue-200 rounded-2xl py-3 items-center justify-center active:opacity-90"
                  >
                    <Text className="text-xs font-bold text-[#007aff]">
                      {timelineLoadingMore ? 'Loading more...' : 'Load More Events'}
                    </Text>
                  </TouchableOpacity>
                )}
              </View>
            )}
          </View>
        )}

        {/* Recent Searches */}
        {!searchQuery && (
          <View className="space-y-3 pb-12">
            <View className="flex-row items-center justify-between border-b border-neutral-200/80 pb-2">
              <Text className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider">
                Recent Searches
              </Text>
              {recentSearches.length > 0 && (
                <TouchableOpacity onPress={onClearRecentSearches}>
                  <Text className="text-xs font-bold text-[#007aff]">Clear All</Text>
                </TouchableOpacity>
              )}
            </View>

            {recentSearches.length === 0 ? (
              <Text className="text-[10px] text-neutral-400 italic font-bold">
                No recent searches.
              </Text>
            ) : (
              <View className="space-y-2">
                {recentSearches.map((item, idx) => (
                  <TouchableOpacity
                    key={idx}
                    onPress={() => setSearchQuery(item)}
                    className="bg-white rounded-2xl p-3 border border-neutral-100 flex-row justify-between items-center"
                  >
                    <View className="flex-row items-center gap-3">
                      <History size={14} color="#8e8e93" />
                      <Text className="text-xs font-bold text-neutral-800">{item}</Text>
                    </View>
                    <TouchableOpacity onPress={() => onRemoveRecentSearch(item)}>
                      <X size={14} color="#8e8e93" />
                    </TouchableOpacity>
                  </TouchableOpacity>
                ))}
              </View>
            )}
          </View>
        )}
        <View className="h-28" />
      </View>
    </ScrollView>
  );
};
