import React from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { Home, Users, Sparkles, Activity, User, Pill, Mic } from 'lucide-react-native';
import { ActiveTab, ScreenView } from '../types';

interface NavigationProps {
  activeTab: ActiveTab;
  currentScreen: ScreenView;
  onTabChange: (tab: ActiveTab) => void;
  onOpenQuickActions: () => void;
  onOpenAskAI: () => void;
}

export const BottomNavBar: React.FC<NavigationProps> = ({
  activeTab,
  currentScreen,
  onTabChange,
  onOpenAskAI
}) => {
  if (currentScreen === 'onboarding') return null;

  const renderTab = (
    tab: 'home' | 'parents' | 'care' | 'profile',
    label: string,
    Icon: React.ComponentType<{ size?: number; color?: string }>
  ) => {
    const isActive = activeTab === tab;
    return (
      <TouchableOpacity
        key={tab}
        onPress={() => onTabChange(tab)}
        activeOpacity={0.75}
        className="items-center justify-center py-1.5 min-w-[58px] min-h-[48px]"
      >
        <View
          className={`px-3 py-1 rounded-full items-center justify-center ${
            isActive ? 'bg-[#007aff]/10' : 'bg-transparent'
          }`}
        >
          <Icon size={20} color={isActive ? '#007aff' : '#64748b'} />
        </View>
        <Text
          className={`text-[10.5px] mt-0.5 ${
            isActive ? 'font-bold text-[#007aff]' : 'font-semibold text-[#64748b]'
          }`}
        >
          {label}
        </Text>
      </TouchableOpacity>
    );
  };

  return (
    <View className="absolute bottom-0 left-0 right-0 z-40 bg-white/95 border-t border-neutral-200/90 flex-row justify-around items-end pt-1.5 pb-2.5 px-2 shadow-md">
      {renderTab('home', 'Home', Home)}
      {renderTab('parents', 'Parents', Users)}

      {/* Tab 3: Ask AI (Center Action Button) */}
      <TouchableOpacity
        onPress={onOpenAskAI}
        activeOpacity={0.85}
        className="items-center justify-center min-w-[60px] -top-2.5"
      >
        <View
          style={{ width: 48, height: 48 }}
          className="rounded-full bg-[#007aff] items-center justify-center shadow-lg border-[3px] border-white"
        >
          <Sparkles size={20} color="#ffffff" />
        </View>
        <Text className="text-[10.5px] font-bold text-[#007aff] mt-0.5">Ask AI</Text>
      </TouchableOpacity>

      {renderTab('care', 'Care', Activity)}
      {renderTab('profile', 'Profile', User)}
    </View>
  );
};

interface ParentNavigationProps {
  activeTab: 'home' | 'medicines' | 'ask' | 'profile';
  onTabChange: (tab: 'home' | 'medicines' | 'ask' | 'profile') => void;
}

export const ParentBottomNavBar: React.FC<ParentNavigationProps> = ({ activeTab, onTabChange }) => {
  const tabs: Array<{
    key: 'home' | 'medicines' | 'ask' | 'profile';
    label: string;
    Icon: React.ComponentType<{ size?: number; color?: string }>;
    activeColor: string;
    activeBg: string;
  }> = [
    { key: 'home', label: 'Home', Icon: Home, activeColor: '#007aff', activeBg: 'bg-[#007aff]/10' },
    {
      key: 'medicines',
      label: 'Medicines',
      Icon: Pill,
      activeColor: '#007aff',
      activeBg: 'bg-[#007aff]/10'
    },
    { key: 'ask', label: 'Ask AI', Icon: Mic, activeColor: '#af52de', activeBg: 'bg-[#af52de]/10' },
    {
      key: 'profile',
      label: 'Profile',
      Icon: User,
      activeColor: '#007aff',
      activeBg: 'bg-[#007aff]/10'
    }
  ];

  return (
    <View className="absolute bottom-0 left-0 right-0 z-40 bg-white/95 border-t border-neutral-200/90 flex-row justify-around items-center pt-2 pb-3 px-2 shadow-md">
      {tabs.map(({ key, label, Icon, activeColor, activeBg }) => {
        const isActive = activeTab === key;
        return (
          <TouchableOpacity
            key={key}
            onPress={() => onTabChange(key)}
            activeOpacity={0.75}
            className="items-center justify-center py-1 min-w-[70px] min-h-[50px]"
          >
            <View
              className={`px-3.5 py-1.5 rounded-full items-center justify-center ${
                isActive ? activeBg : 'bg-transparent'
              }`}
            >
              <Icon size={24} color={isActive ? activeColor : '#64748b'} />
            </View>
            <Text
              style={{ color: isActive ? activeColor : '#64748b' }}
              className={`text-[11px] mt-0.5 ${isActive ? 'font-bold' : 'font-semibold'}`}
            >
              {label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
};
