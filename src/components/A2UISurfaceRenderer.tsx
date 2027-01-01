import React, { useMemo } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import {
  A2UIComponentV08,
  A2UIComponentV09,
  A2UIMessage
} from '../services/a2ui/a2uiService';

export type { A2UIMessage } from '../services/a2ui/a2uiService';

export type DraftSaveState = 'saving' | 'committed' | 'needs_check' | 'rejected';

export interface DraftActionStatus {
  state: DraftSaveState;
  message?: string;
}

interface A2UISurfaceRendererProps {
  messages?: A2UIMessage[] | null;
  onAction?: (actionName: string, context?: Record<string, any>) => void;
  compact?: boolean;
  draftStates?: Record<string, DraftActionStatus>;
}

function resolvePointer(dataModel: Record<string, any>, pointer?: string): string {
  if (!pointer) return '';
  const parts = pointer.replace(/^\//, '').split('/').filter(Boolean);
  let cur: any = dataModel;
  for (const part of parts) {
    if (cur == null || typeof cur !== 'object') return '';
    cur = cur[part];
  }
  return cur == null ? '' : String(cur);
}

function resolveBoundText(
  bound: { literalString?: string; path?: string } | string | undefined,
  dataModel: Record<string, any>
): string {
  if (!bound) return '';
  if (typeof bound === 'string') return bound;
  if (bound.literalString !== undefined) return bound.literalString;
  if (bound.path) return resolvePointer(dataModel, bound.path);
  return '';
}

function normalizeComponent(item: A2UIComponentV08 | A2UIComponentV09): Record<string, any> | null {
  if (!item || !item.component) return null;
  // v0.8 nested shape: { id, component: { Card: { child: '...' } } }
  if (typeof item.component === 'object') {
    return item.component;
  }
  // v0.9 / v1.0 flat shape: { id, component: 'Card', child: '...' }
  if (typeof item.component === 'string') {
    const { id: _id, component: typeName, ...props } = item as A2UIComponentV09;
    return { [typeName]: props };
  }
  return null;
}

export const A2UISurfaceRenderer: React.FC<A2UISurfaceRendererProps> = ({
  messages,
  onAction,
  compact = false,
  draftStates
}) => {
  const surface = useMemo(() => {
    if (!Array.isArray(messages) || messages.length === 0) return null;

    const componentMap: Record<string, Record<string, any>> = {};
    let dataModel: Record<string, any> = {};
    let rootId: string | null = null;
    let deleted = false;

    for (const msg of messages) {
      if (msg.deleteSurface) {
        deleted = true;
        continue;
      }

      // v0.8 surfaceUpdate / v0.9 updateComponents
      const components = msg.surfaceUpdate?.components || msg.updateComponents?.components;
      if (components) {
        for (const item of components) {
          const normalized = normalizeComponent(item);
          if (item?.id && normalized) {
            componentMap[item.id] = normalized;
          }
        }
      }

      // v0.8 dataModelUpdate / v0.9 updateDataModel
      if (msg.dataModelUpdate?.contents) {
        dataModel = { ...dataModel, ...msg.dataModelUpdate.contents };
      }
      if (msg.updateDataModel?.value) {
        dataModel = { ...dataModel, ...msg.updateDataModel.value };
      }

      // v0.8 beginRendering / v0.9 createSurface
      if (msg.beginRendering?.root) {
        deleted = false;
        rootId = msg.beginRendering.root;
      }
      if (msg.createSurface) {
        deleted = false;
        rootId = msg.createSurface.root || rootId || 'root';
      }
    }

    if (deleted || !rootId || !componentMap[rootId]) return null;
    return { componentMap, dataModel, rootId };
  }, [messages]);

  if (!surface) return null;

  const { componentMap, dataModel, rootId } = surface;

  const renderNode = (nodeId: string, depth = 0): React.ReactNode => {
    if (depth > 12) return null;
    const comp = componentMap[nodeId];
    if (!comp) return null;

    if (comp.Card) {
      const childId = comp.Card.child;
      return (
        <View
          key={nodeId}
          className="rounded-2xl bg-slate-50 border border-slate-200/80 p-3 space-y-2.5"
        >
          {childId ? renderNode(childId, depth + 1) : null}
        </View>
      );
    }

    if (comp.Column) {
      const children: string[] = comp.Column.children || [];
      return (
        <View key={nodeId} className="space-y-2">
          {children.map((cid) => renderNode(cid, depth + 1))}
        </View>
      );
    }

    if (comp.Row) {
      const children: string[] = comp.Row.children || [];
      const justify = comp.Row.justify === 'space-between' ? 'justify-between' : 'justify-start';
      return (
        <View key={nodeId} className={`flex-row flex-wrap items-center gap-2 ${justify}`}>
          {children.map((cid) => renderNode(cid, depth + 1))}
        </View>
      );
    }

    if (comp.List) {
      const children: string[] = comp.List.children || [];
      return (
        <View key={nodeId} className="space-y-1.5">
          {children.map((cid) => renderNode(cid, depth + 1))}
        </View>
      );
    }

    if (comp.Divider) {
      return <View key={nodeId} className="h-[1px] bg-slate-200 my-1" />;
    }

    if (comp.Badge) {
      const label = resolveBoundText(comp.Badge.text, dataModel);
      const isSuccess = comp.Badge.tone === 'success';
      return (
        <View
          key={nodeId}
          className={`px-2.5 py-1 rounded-full border ${
            isSuccess ? 'bg-emerald-50 border-emerald-200' : 'bg-blue-50 border-blue-200'
          }`}
        >
          <Text
            className={`text-[10px] font-bold ${isSuccess ? 'text-emerald-700' : 'text-blue-700'}`}
          >
            {label}
          </Text>
        </View>
      );
    }

    if (comp.Metric) {
      const label = resolveBoundText(comp.Metric.label, dataModel);
      const value = resolveBoundText(comp.Metric.value, dataModel);
      return (
        <View
          key={nodeId}
          className="flex-1 min-w-[110px] bg-white rounded-xl border border-slate-200/70 px-3 py-2"
        >
          <Text className="text-[9px] font-bold uppercase tracking-wider text-slate-400">
            {label}
          </Text>
          <Text className="text-xs font-extrabold text-slate-800 mt-0.5">{value}</Text>
        </View>
      );
    }

    if (comp.Text) {
      const textVal = resolveBoundText(comp.Text.text, dataModel);
      if (compact && !nodeId.startsWith('fhir-draft-')) return null;
      return (
        <Text key={nodeId} className="text-xs text-slate-700 font-semibold leading-relaxed">
          {textVal}
        </Text>
      );
    }

    if (comp.Button) {
      const label = resolveBoundText(comp.Button.label, dataModel);
      const action = comp.Button.action;
      const draftId = action?.name === 'approve_fhir_write' ? String(action?.context?.draft_id || '') : '';
      const draftStatus = draftId ? draftStates?.[draftId] : undefined;
      const isDisabled =
        draftStatus?.state === 'saving' ||
        draftStatus?.state === 'committed' ||
        draftStatus?.state === 'needs_check';

      let displayLabel = label;
      let btnBg = 'bg-[#007aff]';
      if (draftStatus?.state === 'saving') {
        displayLabel = 'Saving...';
        btnBg = 'bg-slate-400';
      } else if (draftStatus?.state === 'committed') {
        displayLabel = 'Saved to Health Record';
        btnBg = 'bg-emerald-600';
      } else if (draftStatus?.state === 'needs_check') {
        displayLabel = 'Needs Checking (Unconfirmed)';
        btnBg = 'bg-amber-600';
      }

      return (
        <View key={nodeId} className="space-y-1">
          <TouchableOpacity
            disabled={isDisabled}
            onPress={() => {
              void onAction?.(action?.name || 'action', action?.context);
            }}
            className={`${btnBg} px-3.5 py-2 rounded-xl self-start ${isDisabled ? 'opacity-70' : 'active:scale-95'}`}
          >
            <Text className="text-[11px] font-bold text-white">{displayLabel}</Text>
          </TouchableOpacity>
          {draftStatus?.message ? (
            <Text
              className={`text-[10px] font-semibold ${
                draftStatus.state === 'committed'
                  ? 'text-emerald-700'
                  : draftStatus.state === 'needs_check'
                    ? 'text-amber-700'
                    : draftStatus.state === 'rejected'
                      ? 'text-red-600'
                      : 'text-slate-600'
              }`}
            >
              {draftStatus.message}
            </Text>
          ) : null}
        </View>
      );
    }

    return null;
  };

  return <View className="mt-1">{renderNode(rootId)}</View>;
};
