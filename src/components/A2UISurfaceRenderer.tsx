import React, { useMemo } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';

export interface A2UIMessage {
  surfaceUpdate?: {
    surfaceId: string;
    components: Array<{
      id: string;
      component: Record<string, any>;
    }>;
  };
  dataModelUpdate?: {
    surfaceId: string;
    contents: Record<string, any>;
  };
  beginRendering?: {
    surfaceId: string;
    root: string;
  };
}

interface A2UISurfaceRendererProps {
  messages?: A2UIMessage[] | null;
  onAction?: (actionName: string, context?: Record<string, any>) => void;
  compact?: boolean;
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

export const A2UISurfaceRenderer: React.FC<A2UISurfaceRendererProps> = ({
  messages,
  onAction,
  compact = false
}) => {
  const surface = useMemo(() => {
    if (!Array.isArray(messages) || messages.length === 0) return null;

    const componentMap: Record<string, Record<string, any>> = {};
    let dataModel: Record<string, any> = {};
    let rootId: string | null = null;

    for (const msg of messages) {
      if (msg.surfaceUpdate?.components) {
        for (const item of msg.surfaceUpdate.components) {
          if (item?.id && item?.component) {
            componentMap[item.id] = item.component;
          }
        }
      }
      if (msg.dataModelUpdate?.contents) {
        dataModel = { ...dataModel, ...msg.dataModelUpdate.contents };
      }
      if (msg.beginRendering?.root) {
        rootId = msg.beginRendering.root;
      }
    }

    if (!rootId || !componentMap[rootId]) return null;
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
      if (compact) return null;
      return (
        <Text key={nodeId} className="text-xs text-slate-700 font-semibold leading-relaxed">
          {textVal}
        </Text>
      );
    }

    if (comp.Button) {
      const label = resolveBoundText(comp.Button.label, dataModel);
      const action = comp.Button.action;
      return (
        <TouchableOpacity
          key={nodeId}
          onPress={() => onAction?.(action?.name || 'action', action?.context)}
          className="bg-[#007aff] px-3.5 py-2 rounded-xl self-start active:scale-95"
        >
          <Text className="text-[11px] font-bold text-white">{label}</Text>
        </TouchableOpacity>
      );
    }

    return null;
  };

  return <View className="mt-1">{renderNode(rootId)}</View>;
};
