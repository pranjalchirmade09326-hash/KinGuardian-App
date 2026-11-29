import { View, Text, TouchableOpacity, ScrollView, useWindowDimensions } from 'react-native';
import { useRouter } from 'expo-router';
import { Heart, ChevronLeft } from 'lucide-react-native';
import { WearableStoreSection } from '../../src/components/WearableStoreSection';
import { useTheme } from '../../src/hooks/useTheme';

export default function DevicesStoreScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const isMobile = width < 768;

  return (
    <View style={{ flex: 1, backgroundColor: colors.background, width: '100%' }}>
      {/* Top Header */}
      <View
        style={{
          width: '100%',
          backgroundColor: colors.card,
          borderBottomWidth: 1,
          borderBottomColor: colors.borderSubtle,
          paddingHorizontal: isMobile ? 16 : 24,
          paddingVertical: 16,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between'
        }}
      >
        <TouchableOpacity
          onPress={() => router.replace('/(auth)/landing')}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}
        >
          <ChevronLeft size={20} color="#007aff" />
          <View
            style={{
              width: 34,
              height: 34,
              borderRadius: 10,
              backgroundColor: '#007aff',
              alignItems: 'center',
              justifyContent: 'center'
            }}
          >
            <Heart size={18} color="#ffffff" fill="#ffffff" />
          </View>
          <Text style={{ fontSize: 18, fontWeight: '900', color: colors.text }}>KinGuardian</Text>
        </TouchableOpacity>

        <View style={{ flexDirection: 'row', gap: 10 }}>
          <TouchableOpacity
            onPress={() => router.push('/(auth)/sign-in')}
            style={{
              paddingHorizontal: 14,
              paddingVertical: 8,
              borderRadius: 10,
              borderWidth: 1,
              borderColor: colors.border
            }}
          >
            <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>Sign In</Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => router.push('/(auth)/sign-up')}
            style={{
              paddingHorizontal: 16,
              paddingVertical: 8,
              borderRadius: 10,
              backgroundColor: '#007aff'
            }}
          >
            <Text style={{ fontSize: 13, fontWeight: '700', color: '#ffffff' }}>
              Start Free Trial
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView style={{ flex: 1, width: '100%' }} contentContainerStyle={{ paddingBottom: 40 }}>
        <WearableStoreSection />
      </ScrollView>
    </View>
  );
}
