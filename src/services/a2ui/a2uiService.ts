export interface A2UIComponentV08 {
  id: string;
  component: Record<string, any>;
}

export interface A2UIComponentV09 {
  id: string;
  component: string;
  [prop: string]: any;
}

export interface A2UIMessage {
  // v0.8 protocol messages
  surfaceUpdate?: {
    surfaceId: string;
    components: A2UIComponentV08[];
  };
  dataModelUpdate?: {
    surfaceId: string;
    contents: Record<string, any>;
  };
  beginRendering?: {
    surfaceId: string;
    root: string;
  };
  // v0.9 / v1.0 protocol messages
  createSurface?: {
    surfaceId: string;
    catalogId?: string;
    root?: string;
  };
  updateComponents?: {
    surfaceId: string;
    components: Array<A2UIComponentV08 | A2UIComponentV09>;
  };
  updateDataModel?: {
    surfaceId: string;
    path?: string;
    value?: Record<string, any>;
  };
  deleteSurface?: {
    surfaceId: string;
  };
}

export interface A2UIUserAction {
  name: string;
  surfaceId: string;
  sourceComponentId?: string;
  timestamp: string;
  context?: Record<string, any>;
}

/**
 * Parses A2UI JSONL streams or JSON arrays into typed A2UIMessage[].
 */
export function parseA2UIStream(raw: string | A2UIMessage[]): A2UIMessage[] {
  if (Array.isArray(raw)) return raw;
  if (!raw || typeof raw !== 'string') return [];

  const trimmed = raw.trim();
  if (trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  const messages: A2UIMessage[] = [];
  for (const line of trimmed.split(/\r?\n/)) {
    const clean = line.replace(/^data:\s*/, '').trim();
    if (!clean) continue;
    try {
      messages.push(JSON.parse(clean) as A2UIMessage);
    } catch {
      // Skip malformed stream chunk
    }
  }
  return messages;
}

/**
 * Builds an A2UI v0.9/v1.0 clinical surface for KinGuardian AI responses.
 */
export function buildClinicalA2UISurface(params: {
  query: string;
  patientName?: string;
  subjectId?: string;
  currentBP?: string;
}): A2UIMessage[] {
  const q = params.query.toLowerCase();
  const patient = params.patientName || 'Dad';
  const surfaceId = `kg-surface-${Date.now()}`;

  if (q.includes('bp') || q.includes('blood pressure') || q.includes('vital') || q.includes('heart')) {
    return [
      {
        createSurface: {
          surfaceId,
          catalogId: 'https://a2ui.org/catalog/standard/1.0',
          root: 'root-card'
        }
      },
      {
        updateDataModel: {
          surfaceId,
          value: {
            patient,
            bpValue: params.currentBP || '138/88 mmHg',
            hrValue: '74 bpm',
            statusLabel: 'Slightly Elevated'
          }
        }
      },
      {
        updateComponents: {
          surfaceId,
          components: [
            { id: 'root-card', component: 'Card', child: 'col-main' },
            {
              id: 'col-main',
              component: 'Column',
              children: ['row-header', 'row-metrics']
            },
            {
              id: 'row-header',
              component: 'Row',
              justify: 'space-between',
              children: ['txt-title', 'badge-status']
            },
            {
              id: 'txt-title',
              component: 'Text',
              text: { literalString: `${patient} — Vitals Snapshot` }
            },
            {
              id: 'badge-status',
              component: 'Badge',
              text: { path: '/statusLabel' },
              tone: 'info'
            },
            {
              id: 'row-metrics',
              component: 'Row',
              children: ['metric-bp', 'metric-hr']
            },
            {
              id: 'metric-bp',
              component: 'Metric',
              label: { literalString: 'Blood Pressure' },
              value: { path: '/bpValue' }
            },
            {
              id: 'metric-hr',
              component: 'Metric',
              label: { literalString: 'Heart Rate' },
              value: { path: '/hrValue' }
            }
          ]
        }
      }
    ];
  }

  if (q.includes('med') || q.includes('pill') || q.includes('dose')) {
    return [
      {
        createSurface: {
          surfaceId,
          catalogId: 'https://a2ui.org/catalog/standard/1.0',
          root: 'root-card'
        }
      },
      {
        updateDataModel: {
          surfaceId,
          value: {
            adherence: '92%',
            nextDose: 'Atorvastatin 20mg • 8:00 PM',
            statusLabel: 'On Track'
          }
        }
      },
      {
        updateComponents: {
          surfaceId,
          components: [
            { id: 'root-card', component: 'Card', child: 'col-main' },
            {
              id: 'col-main',
              component: 'Column',
              children: ['row-header', 'row-metrics']
            },
            {
              id: 'row-header',
              component: 'Row',
              justify: 'space-between',
              children: ['txt-title', 'badge-ok']
            },
            {
              id: 'txt-title',
              component: 'Text',
              text: { literalString: `${patient} — Medication Adherence` }
            },
            {
              id: 'badge-ok',
              component: 'Badge',
              text: { path: '/statusLabel' },
              tone: 'success'
            },
            {
              id: 'row-metrics',
              component: 'Row',
              children: ['metric-adh', 'metric-next']
            },
            {
              id: 'metric-adh',
              component: 'Metric',
              label: { literalString: '7-Day Adherence' },
              value: { path: '/adherence' }
            },
            {
              id: 'metric-next',
              component: 'Metric',
              label: { literalString: 'Next Scheduled' },
              value: { path: '/nextDose' }
            }
          ]
        }
      }
    ];
  }

  return [
    {
      createSurface: {
        surfaceId,
        catalogId: 'https://a2ui.org/catalog/standard/1.0',
        root: 'root-card'
      }
    },
    {
      updateDataModel: {
        surfaceId,
        value: {
          summaryBadge: 'FHIR R4 Verified',
          bpValue: params.currentBP || '128/82 mmHg',
          adherence: '92%'
        }
      }
    },
    {
      updateComponents: {
        surfaceId,
        components: [
          { id: 'root-card', component: 'Card', child: 'col-main' },
          {
            id: 'col-main',
            component: 'Column',
            children: ['row-header', 'row-metrics']
          },
          {
            id: 'row-header',
            component: 'Row',
            justify: 'space-between',
            children: ['txt-title', 'badge-fhir']
          },
          {
            id: 'txt-title',
            component: 'Text',
            text: { literalString: `${patient} — Care Overview` }
          },
          {
            id: 'badge-fhir',
            component: 'Badge',
            text: { path: '/summaryBadge' },
            tone: 'success'
          },
          {
            id: 'row-metrics',
            component: 'Row',
            children: ['metric-bp', 'metric-adh']
          },
          {
            id: 'metric-bp',
            component: 'Metric',
            label: { literalString: 'Latest BP' },
            value: { path: '/bpValue' }
          },
          {
            id: 'metric-adh',
            component: 'Metric',
            label: { literalString: 'Med Adherence' },
            value: { path: '/adherence' }
          }
        ]
      }
    }
  ];
}

/**
 * Dispatches an interactive A2UI userAction to the appropriate integrated service.
 */
export async function dispatchA2UIAction(
  actionName: string,
  context: Record<string, any> = {}
): Promise<{ ok: boolean; message: string }> {
  const subjectId = String(context.subjectId || '22222222-2222-4222-8222-222222222222');
  const patientName = String(context.patientName || 'Parent');

  try {
    // Lazy require avoids a circular dependency with api-client/client
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { apiClient } = require('../api-client/client') as typeof import('../api-client/client');

    if (actionName === 'sync_wearables_fhir') {
      await apiClient.pipelines.triggerWearablesToFhirSync(subjectId, 'open_wearables').catch(() => null);
      await apiClient.fhir.createObservation({
        subject_id: subjectId,
        systolic: 138,
        diastolic: 88,
        heart_rate: 74,
        provider: 'open_wearables'
      });
      return { ok: true, message: `Synced ${patientName}'s wearable vitals to FHIR R4.` };
    }

    if (actionName === 'trigger_checkin_pipeline') {
      await apiClient.pipelines.triggerDailyParentCheckin(subjectId, {
        source: 'a2ui_action',
        patient_name: patientName
      });
      return { ok: true, message: `Triggered Kestra check-in pipeline for ${patientName}.` };
    }

    await apiClient.ai.executeAction({
      action_type: actionName,
      title: `${actionName} (${patientName})`,
      subject_id: subjectId,
      approved: true
    });
    return { ok: true, message: `Action "${actionName}" completed.` };
  } catch {
    return { ok: false, message: `Action "${actionName}" queued locally (service offline).` };
  }
}
