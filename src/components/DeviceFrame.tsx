import React, { useContext, useState } from 'react';
import {
  SafeAreaView,
  KeyboardAvoidingView,
  Platform,
  View,
  StatusBar,
  TouchableOpacity,
  Text,
  Modal,
  Image,
  ScrollView,
  useWindowDimensions
} from 'react-native';
import { AppContext } from '../store/AppContext';
import { Wrench, X, MapPin } from 'lucide-react-native';
import { CONFIG } from '../constants/config';

interface DeviceFrameProps {
  children: React.ReactNode;
}

export const DeviceFrame: React.FC<DeviceFrameProps> = ({ children }) => {
  const context = useContext(AppContext);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [simControlsExpanded, setSimControlsExpanded] = useState(false);
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();

  if (!context) return <View className="flex-1 bg-white">{children}</View>;

  const { currentUser, demoUsers, switchDemoUser, appMode } = context;

  // Set safe area background dynamically to match the color themes
  const bgStyle = appMode === 'parent' ? 'bg-[#fffbeb]' : 'bg-[#fdfbf7]';

  const childrenArray = React.Children.toArray(children);
  const mainApp = childrenArray[0] || children;
  const simControls = childrenArray[1] || null;
  const extraElements = childrenArray.slice(2);

  const isWeb = Platform.OS === 'web';
  const isProduction = CONFIG.environment === 'production';

  if (isWeb) {
    // On very small screens (actual mobile browser), fill full screen instead of showing device frame
    const isSmallScreen = screenWidth < 480;
    // 393x852 screen area plus the 12px bezel on each side, shrunk to fit short viewports
    const frameHeight = Math.min(852 + 24, Math.max(screenHeight - 48, 480));

    return (
      <View
        style={{
          flex: 1,
          flexDirection: isSmallScreen ? 'column' : 'row',
          backgroundColor: isSmallScreen
            ? appMode === 'parent'
              ? '#fffbeb'
              : '#fdfbf7'
            : '#020617',
          padding: isSmallScreen ? 0 : 24,
          justifyContent: 'center',
          alignItems: 'center',
          gap: isSmallScreen ? 0 : 32,
          minHeight: '100%' as any,
          width: '100%',
          overflow: 'hidden'
        }}
      >
        {/* Mock Mobile Device Frame */}
        <View
          style={{
            width: isSmallScreen ? '100%' : 393 + 24,
            height: isSmallScreen ? ('100%' as any) : frameHeight,
            borderRadius: isSmallScreen ? 0 : 48,
            borderWidth: isSmallScreen ? 0 : 12,
            borderColor: '#1e293b',
            backgroundColor: '#000000',
            shadowColor: '#000',
            shadowOpacity: 0.5,
            shadowRadius: 40,
            elevation: 24,
            overflow: 'hidden',
            flexShrink: 0,
            alignSelf: isSmallScreen ? 'stretch' : undefined,
            flex: isSmallScreen ? 1 : undefined
          }}
        >
          <SafeAreaView style={{ flex: 1 }} className={bgStyle}>
            <StatusBar
              barStyle="dark-content"
              backgroundColor={appMode === 'parent' ? '#fffbeb' : '#fdfbf7'}
            />
            <KeyboardAvoidingView behavior={undefined} style={{ flex: 1, position: 'relative' }}>
              <View style={{ flex: 1 }} className={bgStyle}>
                {mainApp}
              </View>

              {/* Global Toast Banner */}
              {context.toastMessage && (
                <View
                  pointerEvents="none"
                  style={{
                    position: 'absolute',
                    top: 14,
                    left: 14,
                    right: 14,
                    zIndex: 999
                  }}
                >
                  <View className="bg-slate-900/95 border border-slate-700 rounded-2xl px-4 py-3 shadow-xl flex-row items-center justify-center">
                    <Text className="text-white text-xs font-bold text-center">
                      {context.toastMessage}
                    </Text>
                  </View>
                </View>
              )}

              {/* Developer Switcher Trigger (demo accounts only) */}
              {!isProduction && context.isDemoAccount && (
                <TouchableOpacity
                  onPress={() => setSwitcherOpen(true)}
                  activeOpacity={0.7}
                  className="absolute bottom-24 right-4 z-30 w-8 h-8 rounded-full bg-slate-800/90 items-center justify-center shadow-lg border border-slate-700"
                >
                  <Wrench size={13} color="#ffffff" />
                </TouchableOpacity>
              )}
            </KeyboardAvoidingView>
          </SafeAreaView>
        </View>

        {/* Extra children / modals */}
        {extraElements}

        {/* Switcher Modal */}
        <Modal
          visible={!isProduction && switcherOpen}
          transparent={true}
          animationType="fade"
          onRequestClose={() => setSwitcherOpen(false)}
        >
          <View className="flex-1 justify-center items-center bg-black/60 px-6">
            <View className="w-full max-w-sm bg-white rounded-3xl p-6 shadow-2xl border border-slate-100 space-y-4">
              <View className="flex-row items-center justify-between">
                <View>
                  <Text className="text-sm font-black text-slate-800 uppercase tracking-wide">
                    KinGuardian Demo Switcher
                  </Text>

                  <Text className="text-[10px] text-slate-400 font-bold uppercase mt-0.5">
                    Click to hot-swap persona state
                  </Text>
                </View>
                <TouchableOpacity
                  onPress={() => setSwitcherOpen(false)}
                  className="w-7 h-7 rounded-full bg-slate-100 items-center justify-center"
                >
                  <X size={14} color="#64748b" />
                </TouchableOpacity>
              </View>

              <View className="space-y-3">
                {demoUsers.map((u) => {
                  const isCurrent = currentUser?.id === u.id;
                  return (
                    <TouchableOpacity
                      key={u.id}
                      onPress={() => {
                        switchDemoUser(u.id);
                        setSwitcherOpen(false);
                      }}
                      activeOpacity={0.8}
                      className={`p-3 rounded-2xl border ${
                        isCurrent ? 'border-[#2a14b4] bg-[#eff4ff]' : 'border-slate-100 bg-slate-50'
                      } flex-row items-center gap-3`}
                    >
                      <Image
                        source={{ uri: u.avatarUrl }}
                        className="w-10 h-10 rounded-full border border-slate-200"
                      />
                      <View className="flex-1">
                        <View className="flex-row items-center gap-1.5">
                          <Text className="text-xs font-black text-slate-800">{u.name}</Text>
                          <Text className="text-[8px] font-black uppercase text-slate-400 bg-white px-1.5 py-0.5 rounded border border-slate-100">
                            {u.role}
                          </Text>
                        </View>
                        <Text className="text-[9px] text-slate-400 font-bold mt-0.5">
                          {u.relation} • {u.age} years old
                        </Text>
                        <View className="flex-row items-center gap-1 mt-0.5">
                          <MapPin size={8} color="#94a3b8" />
                          <Text className="text-[8px] text-slate-400 font-bold">{u.location}</Text>
                        </View>
                      </View>
                      {isCurrent && (
                        <View className="w-5 h-5 rounded-full bg-[#2a14b4] items-center justify-center">
                          <Text className="text-[10px] text-white font-bold">✓</Text>
                        </View>
                      )}
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
          </View>
        </Modal>
      </View>
    );
  }

  // Native Mobile Layout
  return (
    <SafeAreaView className={`flex-1 ${bgStyle}`}>
      <StatusBar
        barStyle="dark-content"
        backgroundColor={appMode === 'parent' ? '#fffbeb' : '#fdfbf7'}
      />
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        className="flex-1 relative"
      >
        <View className={`flex-1 ${bgStyle}`}>{mainApp}</View>

        {/* Global Toast Banner (Native) */}
        {context.toastMessage && (
          <View
            pointerEvents="none"
            style={{
              position: 'absolute',
              top: 14,
              left: 14,
              right: 14,
              zIndex: 999
            }}
          >
            <View className="bg-slate-900/95 border border-slate-700 rounded-2xl px-4 py-3 shadow-xl flex-row items-center justify-center">
              <Text className="text-white text-xs font-bold text-center">
                {context.toastMessage}
              </Text>
            </View>
          </View>
        )}

        {/* Collapsible Mobile Simulator Controls Panel */}
        {!isProduction && simControls && (
          <View className="bg-slate-900 border-t border-slate-800 shrink-0">
            <TouchableOpacity
              onPress={() => setSimControlsExpanded(!simControlsExpanded)}
              activeOpacity={0.8}
              className="py-3 px-4 flex-row justify-between items-center bg-slate-950 border-b border-slate-850"
            >
              <Text className="text-[10px] font-black text-slate-300 uppercase tracking-wide">
                🛠️ Simulator Controls {simControlsExpanded ? '▲' : '▼'}
              </Text>
            </TouchableOpacity>
            {simControlsExpanded && (
              <View className="max-h-[280px]">
                <ScrollView className="flex-1">{simControls}</ScrollView>
              </View>
            )}
          </View>
        )}

        {/* Hidden Developer Switcher Trigger - Small Wrench button absolute positioned bottom right */}
        {!isProduction && (
          <TouchableOpacity
            onPress={() => setSwitcherOpen(true)}
            activeOpacity={0.7}
            className="absolute bottom-24 right-4 z-30 w-8 h-8 rounded-full bg-slate-800/90 items-center justify-center shadow-lg border border-slate-700"
          >
            <Wrench size={13} color="#ffffff" />
          </TouchableOpacity>
        )}

        {/* Switcher Modal */}
        <Modal
          visible={!isProduction && switcherOpen}
          transparent={true}
          animationType="fade"
          onRequestClose={() => setSwitcherOpen(false)}
        >
          <View className="flex-1 justify-center items-center bg-black/60 px-6">
            <View className="w-full max-w-sm bg-white rounded-3xl p-6 shadow-2xl border border-slate-100 space-y-4">
              <View className="flex-row items-center justify-between">
                <View>
                  <Text className="text-sm font-black text-slate-800 uppercase tracking-wide">
                    KinGuardian Demo Switcher
                  </Text>

                  <Text className="text-[10px] text-slate-400 font-bold uppercase mt-0.5">
                    Click to hot-swap persona state
                  </Text>
                </View>
                <TouchableOpacity
                  onPress={() => setSwitcherOpen(false)}
                  className="w-7 h-7 rounded-full bg-slate-100 items-center justify-center"
                >
                  <X size={14} color="#64748b" />
                </TouchableOpacity>
              </View>

              <View className="space-y-3">
                {demoUsers.map((u) => {
                  const isCurrent = currentUser?.id === u.id;
                  return (
                    <TouchableOpacity
                      key={u.id}
                      onPress={() => {
                        switchDemoUser(u.id);
                        setSwitcherOpen(false);
                      }}
                      activeOpacity={0.8}
                      className={`p-3 rounded-2xl border ${
                        isCurrent ? 'border-[#2a14b4] bg-[#eff4ff]' : 'border-slate-100 bg-slate-50'
                      } flex-row items-center gap-3`}
                    >
                      <Image
                        source={{ uri: u.avatarUrl }}
                        className="w-10 h-10 rounded-full border border-slate-200"
                      />
                      <View className="flex-1">
                        <View className="flex-row items-center gap-1.5">
                          <Text className="text-xs font-black text-slate-800">{u.name}</Text>
                          <Text className="text-[8px] font-black uppercase text-slate-400 bg-white px-1.5 py-0.5 rounded border border-slate-100">
                            {u.role}
                          </Text>
                        </View>
                        <Text className="text-[9px] text-slate-400 font-bold mt-0.5">
                          {u.relation} • {u.age} years old
                        </Text>
                        <View className="flex-row items-center gap-1 mt-0.5">
                          <MapPin size={8} color="#94a3b8" />
                          <Text className="text-[8px] text-slate-400 font-bold">{u.location}</Text>
                        </View>
                      </View>
                      {isCurrent && (
                        <View className="w-5 h-5 rounded-full bg-[#2a14b4] items-center justify-center">
                          <Text className="text-[10px] text-white font-bold">✓</Text>
                        </View>
                      )}
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
          </View>
        </Modal>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};
