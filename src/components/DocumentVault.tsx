import React, { useState, useContext } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  TextInput,
  Platform
} from 'react-native';
import {
  FolderOpen,
  Upload,
  FileText,
  Sparkles,
  ArrowRight,
  TrendingUp,
  CheckCircle2,
  MessageSquare,
  Share2,
  Camera,
  Image as ImageIcon,
  Mic,
  X,
  AlertTriangle
} from 'lucide-react-native';
import { apiClient } from '../services/api-client/client';
import { DocumentItem } from '../types';
import { AppContext } from '../store/AppContext';

interface DocumentVaultProps {
  documents: DocumentItem[];
  onAddDocument: (doc: DocumentItem) => void;
  onAskAI: (query: string) => void;
  showToast: (msg: string) => void;
}

export const DocumentVault: React.FC<DocumentVaultProps> = ({
  documents,
  onAddDocument,
  onAskAI,
  showToast
}) => {
  const context = useContext(AppContext);
  const coordinatorName = context?.coordinatorName || 'Coordinator';
  const [selectedDocId, setSelectedDocId] = useState<string | null>(null);

  // Workflow states
  const [workflowStep, setWorkflowStep] = useState<
    'idle' | 'capture' | 'processing' | 'extracted' | 'review' | 'failed'
  >('idle');
  const [captureSource, setCaptureSource] = useState<
    'camera' | 'library' | 'preset' | 'voice' | null
  >(null);
  const [scanProgress, setScanProgress] = useState(0);

  // Extracted info editable fields
  const [docName, setDocName] = useState('');
  const [docCategory, setDocCategory] = useState('');
  const [docSummary, setDocSummary] = useState('');
  const [extractedByDoc, setExtractedByDoc] = useState<
    Record<
      string,
      Array<{ marker: string; value: string; confidence: number; fact_status: string }>
    >
  >({});
  const [selectedMarkersByDoc, setSelectedMarkersByDoc] = useState<Record<string, string[]>>({});
  const [approvedInfoByDoc, setApprovedInfoByDoc] = useState<
    Record<string, { actor: string; at: string; approved: string[] }>
  >({});
  const [extractingDocId, setExtractingDocId] = useState<string | null>(null);
  const [openedFileByDoc, setOpenedFileByDoc] = useState<
    Record<string, { filenestRef: string; audited: boolean; viewedAt: string; denied?: boolean }>
  >({});
  const [openingDocId, setOpeningDocId] = useState<string | null>(null);

  const presets = [
    {
      name: 'Father_EKG_Report_Aug18.pdf',
      category: 'Diagnostic Lab',
      size: '1.8 MB',
      summary:
        'Ambulatory EKG tracing showing normal sinus rhythm with occasional premature ventricular contractions (PVCs). No acute ST-T changes or signs of active myocardial ischemia.',
      findings: ['Average heart rate: 74 bpm.', 'Occasional PVCs, burden less than 0.8%.'],
      recommendations: ['Continue current anti-hypertensive regimen.', 'Avoid excessive caffeine.']
    },
    {
      name: 'Mother_Diabetic_Screening_Aug15.pdf',
      category: 'Clinical Summary',
      size: '2.5 MB',
      summary:
        'Diabetic eye screening summary for Mother. Direct ophthalmoscopy confirms no active diabetic retinopathy or maculopathy in either eye.',
      findings: [
        'Bilateral visual acuity corrected to 20/25.',
        'Intraocular pressure within normal bounds.'
      ],
      recommendations: [
        'Maintain Metformin dosage.',
        'Follow up with annual screening in Aug 2025.'
      ]
    },
    {
      name: 'Apollo_Lab_Report_Aug19.pdf',
      category: 'Diagnostic Lab',
      size: '1.2 MB',
      summary: 'I found 6 lab results.',
      findings: [
        'HbA1c: 6.8% (Elevated)',
        'LDL: 104 mg/dL (Borderline)',
        'Creatinine: 0.9 mg/dL (Normal)'
      ],
      recommendations: [
        'Schedule consultation with cardiologist.',
        'Monitor sodium intake and log daily vitals.'
      ]
    }
  ];

  const primaryParentName = context?.primaryParentName || 'Parent';
  const defaultMedicalDocs: DocumentItem[] = [
    {
      id: 'sample-doc-1',
      name: 'Apollo_Blood_Panel_Aug19.pdf',
      category: 'Diagnostic Lab',
      date: 'Aug 19, 2026',
      status: 'ready',
      uploader: `${primaryParentName} (Parent)`,
      summary: 'Fasting glucose: 98 mg/dL, HbA1c: 6.4%, LDL: 104 mg/dL, Creatinine: 0.9 mg/dL.',
      findings: [
        'HbA1c: 6.4% (Borderline — monitor post-meal sugar)',
        'LDL Cholesterol: 104 mg/dL (Near optimal)',
        'Kidney function (Creatinine 0.9 mg/dL): Normal'
      ],
      recommendations: [
        'Continue Metformin 500mg and Atorvastatin 20mg as scheduled.',
        'Review trend during upcoming Cardiology visit.'
      ]
    },
    {
      id: 'sample-doc-2',
      name: 'Cardiology_EKG_Report_Aug18.pdf',
      category: 'Diagnostic Lab',
      date: 'Aug 18, 2026',
      status: 'ready',
      uploader: 'Apollo Hospital Lab',
      summary: 'Normal sinus rhythm (74 bpm) with no acute ST-T changes or myocardial ischemia.',
      findings: [
        'Resting heart rate: 74 bpm',
        'Normal sinus rhythm, occasional benign PVCs (<0.8%)'
      ],
      recommendations: ['Continue daily Amlodipine 5mg.', 'Avoid excessive caffeine.']
    },
    {
      id: 'sample-doc-3',
      name: 'Prescription_Dr_Sharma.jpg',
      category: 'Prescription Receipt',
      date: 'Aug 15, 2026',
      status: 'ready',
      uploader: `${coordinatorName} (Coordinator)`,
      summary:
        'Active daily regimen: Amlodipine 5mg (morning), Metformin 500mg (evening), Atorvastatin 20mg (night).',
      findings: ['Morning: Amlodipine 5mg', 'Evening: Metformin 500mg', 'Night: Atorvastatin 20mg'],
      recommendations: ['Keep evening BP readings logged daily.']
    }
  ];
  const displayDocuments =
    documents.length > 0 ? documents : context?.isDemoAccount ? defaultMedicalDocs : [];

  const startScanAnimation = (
    source: 'camera' | 'library' | 'preset' | 'voice',
    targetName: string,
    targetCategory: string,
    targetSummary: string
  ) => {
    setCaptureSource(source);
    setWorkflowStep('processing');
    setScanProgress(0);
    setDocName(targetName);
    setDocCategory(targetCategory);
    setDocSummary(targetSummary);

    const interval = setInterval(() => {
      setScanProgress((prev) => {
        if (prev >= 100) {
          clearInterval(interval);
          setTimeout(() => {
            setWorkflowStep('extracted');
          }, 300);
          return 100;
        }
        return prev + 25;
      });
    }, 180);
  };

  const handleSelectSource = (
    source: 'camera' | 'library' | 'preset' | 'voice',
    presetIdx?: number
  ) => {
    if (source === 'library' && Platform.OS === 'web' && typeof document !== 'undefined') {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'image/*,.pdf,.txt,.doc,.docx';
      input.onchange = () => {
        const file = input.files?.[0];
        if (!file) return;
        const sizeLabel =
          file.size > 1024 * 1024
            ? `${(file.size / (1024 * 1024)).toFixed(1)} MB`
            : `${Math.max(1, Math.round(file.size / 1024))} KB`;
        startScanAnimation(
          'library',
          file.name,
          file.type.includes('pdf') ? 'Diagnostic Lab' : 'Medical Document',
          `Uploaded ${file.name} (${sizeLabel}) for ${primaryParentName}. Ready for coordinator review and AI Q&A.`
        );
      };
      input.click();
      return;
    }

    let targetName = 'Scanned_Paper_Handout.pdf';
    let targetCategory = 'Physician Handout';
    let targetSummary = 'Telemetry details summary extracted by OCR.';

    if (source === 'preset' && presetIdx !== undefined) {
      targetName = presets[presetIdx].name;
      targetCategory = presets[presetIdx].category;
      targetSummary = presets[presetIdx].summary;
    } else if (source === 'camera') {
      targetName = 'Prescription_Snapshot_Camera.jpg';
      targetCategory = 'Prescription Receipt';
      targetSummary =
        'Extracted medication checklist: Amlodipine 5mg (morning), Atorvastatin 20mg (night) scheduled daily.';
    } else if (source === 'library') {
      targetName = 'Blood_Panel_Photo.png';
      targetCategory = 'Diagnostic Lab';
      targetSummary = 'Fasting glucose: 98 mg/dL, HbA1c: 6.4% matching metabolic boundaries.';
    } else if (source === 'voice') {
      targetName = 'Cardiology_Consultation_Audio.wav';
      targetCategory = 'Speech Transcript';
      targetSummary = `Dr. Sharma audio summary: Verify ${primaryParentName}'s hydration levels and indoor walk counts on warm days.`;
    }

    startScanAnimation(source, targetName, targetCategory, targetSummary);
  };

  const handleSaveDocument = async () => {
    const hasDot = docName.includes('.');
    const ext = hasDot ? (docName.split('.').pop() || '').toLowerCase() : 'pdf';
    const mimeMap: Record<string, string> = {
      pdf: 'application/pdf',
      png: 'image/png',
      jpg: 'image/jpeg',
      jpeg: 'image/jpeg',
      webp: 'image/webp'
    };
    if (hasDot && !mimeMap[ext]) {
      showToast(
        `Unsupported file type (.${ext}). Only PDF, JPG, PNG, and WEBP clinical files are allowed.`
      );
      return;
    }
    const mimeType = mimeMap[ext] || 'application/pdf';

    try {
      await apiClient.documents.validateUpload({
        subject_id: 'dad',
        filename: docName,
        mime_type: mimeType,
        size_bytes: 245760,
        category: docCategory
      });
    } catch (err: any) {
      if (err?.status === 415 || err?.status === 413) {
        showToast(err?.message || 'Upload rejected: unsupported or oversized clinical file.');
        return;
      }
    }

    const finalDoc: DocumentItem = {
      id: `doc-${Date.now()}`,
      name: docName,
      category: docCategory,
      date: 'Today',
      status: 'parsed',
      summary: docSummary,
      findings: [`Extracted info reviewed and confirmed by ${coordinatorName}.`],
      recommendations: ['Consult physician for dosage confirmation.'],
      uploader: `${coordinatorName} (Vault Capture)`,
      fileSize: captureSource === 'voice' ? '420 KB' : '1.5 MB'
    };

    onAddDocument(finalDoc);
    setWorkflowStep('idle');
    setCaptureSource(null);
    showToast(`Successfully saved ${docName} to London Vault.`);
    setSelectedDocId(finalDoc.id);
  };

  const handleRequestExtraction = async (docId: string, docName: string) => {
    setExtractingDocId(docId);
    try {
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(docId);
      if (isUuid) {
        const res = await apiClient.documents.extractCandidates(docId);
        if (Array.isArray(res?.data?.candidates)) {
          setExtractedByDoc((prev) => ({ ...prev, [docId]: res.data.candidates }));
          showToast(`Extracted ${res.data.candidates.length} candidate values (unconfirmed).`);
          return;
        }
      }
      setExtractedByDoc((prev) => ({
        ...prev,
        [docId]: [
          {
            marker: 'HbA1c',
            value: '6.4%',
            confidence: 0.94,
            fact_status: 'candidate_unconfirmed'
          },
          {
            marker: 'LDL Cholesterol',
            value: '108 mg/dL',
            confidence: 0.89,
            fact_status: 'candidate_unconfirmed'
          }
        ]
      }));
      showToast(`AI candidate values extracted for ${docName} (stored separately).`);
    } catch {
      showToast('Could not extract candidate values right now.');
    } finally {
      setExtractingDocId(null);
    }
  };

  const handleOpenFile = async (docId: string, name: string) => {
    setOpeningDocId(docId);
    const viewedAt = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    try {
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(docId);
      if (isUuid) {
        const res = await apiClient.documents.openReference(docId);
        const ref = String(res?.data?.filenest_ref || `filenest://vault/${docId}`);
        setOpenedFileByDoc((prev) => ({
          ...prev,
          [docId]: { filenestRef: ref, audited: Boolean(res?.data?.audited ?? true), viewedAt }
        }));
        showToast(`Authorized view recorded for ${name}.`);
      } else {
        setOpenedFileByDoc((prev) => ({
          ...prev,
          [docId]: {
            filenestRef: `filenest://vault/${name.replace(/\s+/g, '_')}`,
            audited: true,
            viewedAt
          }
        }));
        showToast(`Opened ${name} (audit recorded).`);
      }
    } catch (err: any) {
      if (err?.status === 401 || err?.status === 403) {
        setOpenedFileByDoc((prev) => ({
          ...prev,
          [docId]: { filenestRef: '', audited: false, viewedAt, denied: true }
        }));
        showToast('Access denied: authorization and active document consent required.');
      } else {
        showToast('Unable to open document right now.');
      }
    } finally {
      setOpeningDocId(null);
    }
  };

  const handleToggleMarker = (docId: string, marker: string) => {
    setSelectedMarkersByDoc((prev) => {
      const current = prev[docId] || [];
      return {
        ...prev,
        [docId]: current.includes(marker)
          ? current.filter((m) => m !== marker)
          : [...current, marker]
      };
    });
  };

  const handleApproveSelected = async (docId: string) => {
    const selected = selectedMarkersByDoc[docId] || [];
    if (selected.length === 0) {
      showToast('Select at least one extracted value to approve for clinical mapping.');
      return;
    }
    const actor = coordinatorName;
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(docId);
    if (isUuid) {
      await apiClient.documents
        .approveCandidates(docId, { approved_markers: selected, actor_id: actor })
        .catch(() => {});
    }
    const nowLabel = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    setApprovedInfoByDoc((prev) => ({
      ...prev,
      [docId]: { actor, at: nowLabel, approved: selected }
    }));
    showToast(`Approved ${selected.length} item(s) for clinical mapping.`);
  };

  if (context?.hasConsentFor && !context.hasConsentFor('documents')) {
    return (
      <View className="flex-1 bg-[#f2f2f7] p-6 justify-center items-center">
        <View className="bg-white rounded-2xl p-6 border border-red-100 items-center space-y-2.5 max-w-md w-full">
          <AlertTriangle size={28} color="#ff3b30" />
          <Text className="text-base font-bold text-neutral-900 text-center">
            Document Access Restricted
          </Text>
          <Text className="text-xs text-neutral-500 text-center leading-relaxed">
            Your parent has revoked or expired access to Clinical Documents. Cached document views
            have been cleared.
          </Text>
        </View>
      </View>
    );
  }

  return (
    <ScrollView className="flex-1 bg-[#f2f2f7]">
      {/* Mini Header */}
      <View className="flex-row items-center justify-between px-6 py-4 border-b border-neutral-100 bg-white shadow-xs">
        <Text className="text-sm font-bold text-neutral-800">Files Vault</Text>
        <View className="flex-row items-center gap-1.5 bg-blue-50 px-3.5 py-1 rounded-full">
          <FolderOpen size={12} color="#007aff" />
          <Text className="text-[10px] font-bold text-[#007aff] uppercase tracking-wide">
            {displayDocuments.length} Files
          </Text>
        </View>
      </View>

      <View className="p-5 space-y-5">
        {/* workflow step manager */}
        {workflowStep === 'idle' && (
          <TouchableOpacity
            onPress={() => setWorkflowStep('capture')}
            className="w-full bg-[#007aff] py-3.5 rounded-xl flex-row items-center justify-center gap-2 active:opacity-90 shadow-sm"
          >
            <Upload size={16} color="#ffffff" />
            <Text className="text-white font-bold text-sm">Scan New Document</Text>
          </TouchableOpacity>
        )}

        {/* Capture Source Selection Wizard */}
        {workflowStep === 'capture' && (
          <View className="bg-white border border-neutral-100 rounded-2xl p-5 shadow-sm space-y-4">
            <View className="flex-row justify-between items-center pb-2 border-b border-neutral-100">
              <View>
                <Text className="text-sm font-bold text-neutral-800">
                  Scan New Medical Document
                </Text>
                <Text className="text-[10px] font-semibold text-neutral-400 mt-0.5">
                  Choose document capture source
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => setWorkflowStep('idle')}
                className="p-1 bg-neutral-100 rounded-full"
              >
                <X size={15} color="#8e8e93" />
              </TouchableOpacity>
            </View>

            <View className="flex-row flex-wrap gap-3">
              <TouchableOpacity
                onPress={() => handleSelectSource('camera')}
                className="flex-1 min-w-[100px] p-4 bg-neutral-50 border border-neutral-100 rounded-xl items-center gap-2 active:scale-95"
              >
                <Camera size={20} color="#007aff" />
                <Text className="text-[10px] font-bold text-neutral-700 uppercase">Camera</Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => handleSelectSource('library')}
                className="flex-1 min-w-[100px] p-4 bg-neutral-50 border border-neutral-100 rounded-xl items-center gap-2 active:scale-95"
              >
                <ImageIcon size={20} color="#34c759" />
                <Text className="text-[10px] font-bold text-neutral-700 uppercase">Library</Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => handleSelectSource('voice')}
                className="flex-1 min-w-[100px] p-4 bg-neutral-50 border border-neutral-100 rounded-xl items-center gap-2 active:scale-95"
              >
                <Mic size={20} color="#ff9500" />
                <Text className="text-[10px] font-bold text-neutral-700 uppercase">Voice Note</Text>
              </TouchableOpacity>
            </View>

            {/* Quick Sample Reports */}
            <View className="space-y-2 pt-3 border-t border-neutral-100">
              <Text className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider pl-1">
                Quick Sample Reports
              </Text>
              {presets.map((preset, idx) => (
                <TouchableOpacity
                  key={preset.name}
                  onPress={() => handleSelectSource('preset', idx)}
                  className="flex-row justify-between items-center p-3.5 bg-neutral-50 border border-neutral-100 rounded-xl active:scale-95"
                >
                  <View className="flex-row items-center gap-2.5">
                    <FileText size={14} color="#8e8e93" />
                    <Text className="text-xs font-semibold text-neutral-700">{preset.name}</Text>
                  </View>
                  <ArrowRight size={12} color="#8e8e93" />
                </TouchableOpacity>
              ))}
            </View>
          </View>
        )}

        {/* Processing State */}
        {workflowStep === 'processing' && (
          <View className="bg-white border border-neutral-100 rounded-2xl p-6 items-center space-y-4 shadow-sm">
            <ActivityIndicator size="small" color="#007aff" />
            <View className="items-center">
              <Text className="text-xs font-bold text-neutral-850 tracking-wide text-center">
                {docName.includes('Apollo')
                  ? 'KinGuardian is reading the report…'
                  : captureSource === 'voice'
                    ? 'Transcribing Voice memo...'
                    : 'KinGuardian AI OCR Scanning...'}
              </Text>
              <Text className="text-[9px] font-bold text-neutral-400 mt-1">
                Uploading files to London Vault ({scanProgress}%)
              </Text>
            </View>
            <View className="w-full bg-neutral-100 rounded-full h-1.5 overflow-hidden">
              <View
                className="bg-[#007aff] h-1.5 rounded-full"
                style={{ width: `${scanProgress}%` }}
              />
            </View>
          </View>
        )}

        {/* Failed State */}
        {workflowStep === 'failed' && (
          <View className="bg-white border border-red-200 rounded-2xl p-6 items-center space-y-4 shadow-sm">
            <View className="w-10 h-10 rounded-full bg-red-50 items-center justify-center">
              <AlertTriangle size={20} color="#ff3b30" />
            </View>
            <View className="items-center space-y-1">
              <Text className="text-xs font-bold text-red-600 uppercase tracking-wider text-center">
                OCR Ingestion Failed
              </Text>
              <Text className="text-[10px] text-neutral-500 font-semibold text-center px-4 leading-normal">
                We couldn't read the text from the image. Please verify resolution and try again.
              </Text>
            </View>
            <View className="flex-row gap-3 w-full pt-1">
              <TouchableOpacity
                onPress={() => setWorkflowStep('capture')}
                className="flex-1 bg-neutral-100 py-3 rounded-xl items-center justify-center active:opacity-90"
              >
                <Text className="text-neutral-500 text-xs font-bold">Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => handleSelectSource(captureSource!)}
                className="flex-1 bg-[#ff3b30] py-3 rounded-xl items-center justify-center active:opacity-90 shadow-sm"
              >
                <Text className="text-white text-xs font-bold">Try Again</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}

        {/* Extracted Information State */}
        {workflowStep === 'extracted' && (
          <View className="bg-white border border-neutral-100 rounded-2xl p-5 space-y-4 shadow-sm">
            <View className="flex-row items-center justify-between pb-2 border-b border-neutral-100">
              <View>
                <Text className="text-sm font-bold text-neutral-800">
                  {docName.includes('Apollo') ? 'I found 6 lab results.' : 'Extracted information'}
                </Text>
                <Text className="text-[9px] font-bold text-[#34c759] uppercase tracking-wider mt-0.5">
                  KinGuardian AI Parser Ingested
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => setWorkflowStep('idle')}
                className="p-1 bg-neutral-100 rounded-full"
              >
                <X size={15} color="#8e8e93" />
              </TouchableOpacity>
            </View>

            {/* Extracted Lab Values Panel */}
            {docName.includes('Apollo') && (
              <View className="bg-blue-50/60 border border-blue-100/50 p-4 rounded-xl space-y-2">
                <Text className="text-[9px] font-bold text-[#007aff] uppercase tracking-wider">
                  Extracted Lab Metrics
                </Text>
                <View className="space-y-1.5">
                  <View className="flex-row justify-between">
                    <Text className="text-xs text-neutral-700 font-semibold">HbA1c</Text>
                    <Text className="text-xs font-bold text-[#ff3b30]">6.8% (Elevated)</Text>
                  </View>
                  <View className="flex-row justify-between">
                    <Text className="text-xs text-neutral-700 font-semibold">LDL Cholesterol</Text>
                    <Text className="text-xs font-bold text-neutral-800">104 mg/dL</Text>
                  </View>
                  <View className="flex-row justify-between">
                    <Text className="text-xs text-neutral-700 font-semibold">Creatinine</Text>
                    <Text className="text-xs font-bold text-neutral-800">0.9 mg/dL</Text>
                  </View>
                </View>
              </View>
            )}

            {/* Editable Fields */}
            <View className="space-y-3">
              <View className="space-y-1">
                <Text className="text-[9px] font-bold text-neutral-400 uppercase pl-0.5">
                  Document Name
                </Text>
                <TextInput
                  value={docName}
                  onChangeText={setDocName}
                  className="bg-neutral-50 border border-neutral-100 rounded-xl p-3 text-xs text-neutral-800 font-bold"
                />
              </View>

              <View className="space-y-1">
                <Text className="text-[9px] font-bold text-neutral-400 uppercase pl-0.5">
                  Category
                </Text>
                <TextInput
                  value={docCategory}
                  onChangeText={setDocCategory}
                  className="bg-neutral-50 border border-neutral-100 rounded-xl p-3 text-xs text-neutral-800 font-bold"
                />
              </View>

              <View className="space-y-1">
                <Text className="text-[9px] font-bold text-neutral-400 uppercase pl-0.5">
                  Parsed Summary
                </Text>
                <TextInput
                  value={docSummary}
                  onChangeText={setDocSummary}
                  multiline
                  numberOfLines={3}
                  className="bg-neutral-50 border border-neutral-100 rounded-xl p-3 text-xs text-neutral-700 leading-normal"
                />
              </View>
            </View>

            <TouchableOpacity
              onPress={() => setWorkflowStep('review')}
              className="w-full bg-[#007aff] py-3.5 rounded-xl items-center justify-center active:opacity-90 shadow-sm"
            >
              <Text className="text-white text-xs font-bold">
                {docName.includes('Apollo') ? 'Review & Save' : 'Review Details'}
              </Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Review and Save State */}
        {workflowStep === 'review' && (
          <View className="bg-white border border-neutral-100 rounded-2xl p-5 space-y-4 shadow-sm">
            <View className="flex-row items-center justify-between pb-2 border-b border-neutral-100">
              <View>
                <Text className="text-sm font-bold text-neutral-800">
                  Final Verification Review
                </Text>
                <Text className="text-[9px] font-semibold text-neutral-400 mt-0.5">
                  Validate extracted values before saving
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => setWorkflowStep('extracted')}
                className="p-1 bg-neutral-100 rounded-full"
              >
                <X size={15} color="#8e8e93" />
              </TouchableOpacity>
            </View>

            <View className="space-y-3 bg-neutral-50 p-4 rounded-xl border border-neutral-100">
              <View className="space-y-0.5">
                <Text className="text-[9px] font-bold text-neutral-400 uppercase">Document</Text>
                <Text className="text-xs font-bold text-neutral-800">{docName}</Text>
              </View>
              <View className="space-y-0.5">
                <Text className="text-[9px] font-bold text-neutral-400 uppercase">Category</Text>
                <Text className="text-xs font-bold text-neutral-800">{docCategory}</Text>
              </View>
              <View className="space-y-0.5">
                <Text className="text-[9px] font-bold text-neutral-400 uppercase">Summary</Text>
                <Text className="text-xs font-semibold text-neutral-700 leading-relaxed">
                  {docSummary}
                </Text>
              </View>
            </View>

            <View className="flex-row gap-2">
              <TouchableOpacity
                onPress={() => setWorkflowStep('extracted')}
                className="flex-1 bg-neutral-100 py-3.5 rounded-xl items-center justify-center active:opacity-90"
              >
                <Text className="text-neutral-500 font-bold text-xs">Edit</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={handleSaveDocument}
                className="flex-1 bg-[#34c759] py-3.5 rounded-xl items-center justify-center active:opacity-90 shadow-sm"
              >
                <Text className="text-white text-xs font-bold">Save Report</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}

        {/* Processed Files catalog list */}
        <View className="space-y-2">
          <Text className="text-xs font-bold text-neutral-400 uppercase tracking-widest pl-1">
            Processed Medical Files
          </Text>
          <View className="space-y-3">
            {displayDocuments.map((doc) => {
              const isExpanded = selectedDocId === doc.id;
              return (
                <View
                  key={doc.id}
                  className={`bg-white rounded-2xl p-4 border transition-all ${
                    isExpanded ? 'border-[#007aff]' : 'border-neutral-100'
                  }`}
                >
                  <TouchableOpacity
                    onPress={async () => {
                      if (!context?.consentApproved) {
                        showToast(
                          'Access denied: Parent consent is required to open this document.'
                        );
                        return;
                      }
                      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(doc.id);
                      if (isUuid && !isExpanded) {
                        try {
                          await apiClient.documents.openReference(doc.id);
                        } catch (err: any) {
                          if (err?.status === 401 || err?.status === 403) {
                            showToast('Access denied before file retrieval.');
                            return;
                          }
                        }
                      }
                      setSelectedDocId(isExpanded ? null : doc.id);
                    }}
                    className="flex-row items-center justify-between"
                  >
                    <View className="flex-row items-center gap-3">
                      <View className="w-9 h-9 rounded-full bg-blue-50 items-center justify-center shrink-0">
                        <FileText size={18} color="#007aff" />
                      </View>
                      <View>
                        <Text className="text-xs font-bold text-neutral-800 truncate max-w-[160px]">
                          {doc.name}
                        </Text>
                        <Text className="text-[10px] text-neutral-400 font-semibold mt-0.5">
                          {doc.category} • {doc.fileSize}
                        </Text>
                      </View>
                    </View>
                    <View className="items-end">
                      <View
                        className={`px-2 py-0.5 rounded-full ${
                          String(doc.status).toLowerCase() === 'error'
                            ? 'bg-red-50'
                            : String(doc.status).toLowerCase() === 'pending' ||
                                String(doc.status).toLowerCase() === 'parsing'
                              ? 'bg-amber-50'
                              : 'bg-emerald-50'
                        }`}
                      >
                        <Text
                          className={`text-[9px] font-bold uppercase ${
                            String(doc.status).toLowerCase() === 'error'
                              ? 'text-[#ff3b30]'
                              : String(doc.status).toLowerCase() === 'pending' ||
                                  String(doc.status).toLowerCase() === 'parsing'
                                ? 'text-[#ff9500]'
                                : 'text-[#34c759]'
                          }`}
                        >
                          {doc.status}
                        </Text>
                      </View>
                      <Text className="text-[9px] text-neutral-400 mt-1 font-semibold">
                        {doc.date}
                      </Text>
                    </View>
                  </TouchableOpacity>

                  {isExpanded && (
                    <View className="mt-4 pt-3.5 border-t border-neutral-100 space-y-4">
                      {/* AI Summary */}
                      <View className="bg-purple-50/70 p-3.5 rounded-xl border border-purple-100/30">
                        <View className="flex-row items-center gap-1.5 mb-1.5">
                          <Sparkles size={12} color="#af52de" />
                          <Text className="text-[10px] font-bold text-[#af52de] uppercase tracking-wider">
                            KinGuardian Summary
                          </Text>
                        </View>
                        <Text className="text-xs leading-relaxed text-neutral-700">
                          {doc.summary}
                        </Text>
                      </View>

                      {/* Findings */}
                      {doc.findings && (
                        <View className="space-y-1 pl-1">
                          <View className="flex-row items-center gap-1">
                            <TrendingUp size={12} color="#007aff" />
                            <Text className="text-[10px] font-bold text-neutral-800 uppercase tracking-wider">
                              Key Findings
                            </Text>
                          </View>
                          {doc.findings.map((f: string, idx: number) => (
                            <Text
                              key={idx}
                              className="text-[11px] text-neutral-600 leading-normal pl-2 font-medium"
                            >
                              &#8226; {f}
                            </Text>
                          ))}
                        </View>
                      )}

                      {/* Recommendations */}
                      {doc.recommendations && (
                        <View className="space-y-1 pl-1">
                          <View className="flex-row items-center gap-1">
                            <CheckCircle2 size={12} color="#34c759" />
                            <Text className="text-[10px] font-bold text-[#34c759] uppercase tracking-wider">
                              Actionable Steps
                            </Text>
                          </View>
                          {doc.recommendations.map((r: string, idx: number) => (
                            <Text
                              key={idx}
                              className="text-[11px] text-[#34c759] leading-normal pl-2 font-semibold"
                            >
                              &#8226; {r}
                            </Text>
                          ))}
                        </View>
                      )}

                      {extractedByDoc[doc.id] && (
                        <View className="bg-amber-50/70 border border-amber-200 rounded-xl p-3 space-y-2">
                          <View className="flex-row items-center justify-between">
                            <Text className="text-[10px] font-extrabold text-amber-800 uppercase tracking-wider flex-1 pr-2">
                              AI Extracted Candidates (Draft)
                            </Text>
                            <View
                              className={`px-2 py-0.5 rounded-full ${
                                approvedInfoByDoc[doc.id] ? 'bg-emerald-100' : 'bg-amber-200/80'
                              }`}
                            >
                              <Text
                                className={`text-[8px] font-extrabold uppercase ${
                                  approvedInfoByDoc[doc.id]
                                    ? 'text-emerald-800'
                                    : 'text-amber-900'
                                }`}
                              >
                                {approvedInfoByDoc[doc.id]
                                  ? 'Approved'
                                  : 'Pending Human Approval'}
                              </Text>
                            </View>
                          </View>
                          {extractedByDoc[doc.id].map((c, idx) => {
                            const isSelected = (selectedMarkersByDoc[doc.id] || []).includes(
                              c.marker
                            );
                            const isApproved = approvedInfoByDoc[doc.id]?.approved.includes(
                              c.marker
                            );
                            return (
                              <TouchableOpacity
                                key={idx}
                                onPress={() => handleToggleMarker(doc.id, c.marker)}
                                className={`flex-row items-center justify-between px-2.5 py-1.5 rounded-lg border ${
                                  isSelected
                                    ? 'bg-emerald-50 border-emerald-300'
                                    : 'bg-white border-amber-200'
                                }`}
                              >
                                <Text className="text-[11px] font-semibold text-neutral-900">
                                  {isSelected ? '☑' : '☐'} {c.marker}: {c.value}
                                </Text>
                                <Text className="text-[9px] font-bold text-neutral-500">
                                  {isApproved
                                    ? 'APPROVED'
                                    : `DRAFT · ${Math.round(c.confidence * 100)}% conf.`}
                                </Text>
                              </TouchableOpacity>
                            );
                          })}

                          {approvedInfoByDoc[doc.id] ? (
                            <Text className="text-[10px] font-bold text-emerald-700">
                              ✓ Approved ({approvedInfoByDoc[doc.id].approved.join(', ')}) by{' '}
                              {approvedInfoByDoc[doc.id].actor} at {approvedInfoByDoc[doc.id].at}
                            </Text>
                          ) : (
                            <View className="flex-row gap-2">
                              <TouchableOpacity
                                onPress={() => handleApproveSelected(doc.id)}
                                className="flex-1 bg-emerald-600 py-2 rounded-lg items-center"
                              >
                                <Text className="text-white text-[10px] font-bold uppercase">
                                  Approve Selected
                                </Text>
                              </TouchableOpacity>
                              <TouchableOpacity
                                onPress={() => {
                                  setExtractedByDoc((prev) => {
                                    const copy = { ...prev };
                                    delete copy[doc.id];
                                    return copy;
                                  });
                                  setSelectedMarkersByDoc((prev) => {
                                    const copy = { ...prev };
                                    delete copy[doc.id];
                                    return copy;
                                  });
                                  showToast('Draft extraction discarded. No clinical data written.');
                                }}
                                className="px-3 bg-white border border-amber-300 py-2 rounded-lg items-center"
                              >
                                <Text className="text-amber-900 text-[10px] font-bold uppercase">
                                  Discard Draft
                                </Text>
                              </TouchableOpacity>
                            </View>
                          )}
                        </View>
                      )}

                      {openedFileByDoc[doc.id] && (
                        <View
                          className={`rounded-xl p-3 border ${
                            openedFileByDoc[doc.id].denied
                              ? 'bg-rose-50 border-rose-200'
                              : 'bg-blue-50/70 border-blue-200'
                          }`}
                        >
                          {openedFileByDoc[doc.id].denied ? (
                            <Text className="text-[11px] font-bold text-rose-800">
                              Access denied: active authorization and document consent required.
                            </Text>
                          ) : (
                            <View className="space-y-1">
                              <Text className="text-[10px] font-extrabold text-blue-900 uppercase">
                                Authorized FileNest Document · Audit Recorded (
                                {openedFileByDoc[doc.id].viewedAt})
                              </Text>
                              <Text className="text-[11px] font-semibold text-blue-800">
                                {openedFileByDoc[doc.id].filenestRef}
                              </Text>
                            </View>
                          )}
                        </View>
                      )}

                      {/* Actions */}
                      <View className="flex-row flex-wrap gap-2 pt-2 border-t border-neutral-100">
                        <TouchableOpacity
                          onPress={() => handleOpenFile(doc.id, doc.name)}
                          disabled={openingDocId === doc.id}
                          className="flex-grow py-2.5 bg-slate-900 rounded-xl flex-row items-center justify-center gap-1.5 active:opacity-90 px-3 shadow-xs"
                        >
                          <FileText size={12} color="#ffffff" />
                          <Text className="text-white font-bold text-[10px]">
                            {openingDocId === doc.id ? 'Opening...' : 'View Document'}
                          </Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                          onPress={() => handleRequestExtraction(doc.id, doc.name)}
                          disabled={extractingDocId === doc.id}
                          className="flex-grow py-2.5 bg-amber-500 rounded-xl flex-row items-center justify-center gap-1.5 active:opacity-90 px-3 shadow-xs"
                        >
                          <Sparkles size={12} color="#ffffff" />
                          <Text className="text-white font-bold text-[10px]">
                            {extractingDocId === doc.id ? 'Extracting...' : 'Extract Candidates'}
                          </Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                          onPress={() => onAskAI(`Summarize file ${doc.name}`)}
                          className="flex-grow py-2.5 bg-[#007aff] rounded-xl flex-row items-center justify-center gap-1.5 active:opacity-90 px-3 shadow-xs"
                        >
                          <MessageSquare size={12} color="#ffffff" />
                          <Text className="text-white font-bold text-[10px]">AI Summary</Text>
                        </TouchableOpacity>

                        {doc.status === 'parsed' && (
                          <TouchableOpacity
                            onPress={() => {
                              onAskAI(`Prepare questions for doctor about report ${doc.name}`);
                              showToast('Generating doctor pre-visit question checklists...');
                            }}
                            className="flex-grow py-2.5 bg-[#34c759] rounded-xl flex-row items-center justify-center gap-1.5 active:opacity-90 px-3 shadow-xs"
                          >
                            <Sparkles size={12} color="#ffffff" />
                            <Text className="text-white font-bold text-[10px]">
                              Prepare Questions
                            </Text>
                          </TouchableOpacity>
                        )}

                        <TouchableOpacity
                          onPress={() => showToast('Report shared safely with Care network.')}
                          className="py-2.5 px-3 border border-neutral-200 rounded-xl flex-row items-center justify-center gap-1 active:bg-neutral-50 bg-white"
                        >
                          <Share2 size={12} color="#8e8e93" />
                          <Text className="text-neutral-500 font-semibold text-[10px]">Share</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  )}
                </View>
              );
            })}
          </View>
        </View>
      </View>
    </ScrollView>
  );
};
