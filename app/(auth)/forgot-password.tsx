import { useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  useWindowDimensions
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { ArrowLeft, CheckCircle2, Mail } from 'lucide-react-native';
import { useAuth } from '../../src/hooks/useAuth';

export default function ForgotPasswordScreen() {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const isDesktop = width >= 768;
  const { resetPassword, clearError } = useAuth();

  const [email, setEmail] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const handleReset = async () => {
    clearError();
    setStatusMessage(null);

    if (!email.trim()) {
      setStatusMessage('Please enter your email address.');
      return;
    }

    setIsSubmitting(true);
    const result = await resetPassword(email);
    setIsSubmitting(false);

    if (result.success) {
      setStatusMessage('If an account exists for this email, reset instructions were sent.');
      return;
    }

    setStatusMessage(result.error || 'Unable to process reset request right now.');
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: '#f8fafc' }}>
      <View
        style={{
          flex: 1,
          justifyContent: 'center',
          alignItems: 'center',
          paddingHorizontal: 20
        }}
      >
        <View
          style={{
            width: '100%',
            maxWidth: isDesktop ? 480 : 420,
            backgroundColor: '#ffffff',
            borderRadius: 20,
            borderWidth: 1,
            borderColor: '#e2e8f0',
            padding: 24
          }}
        >
          <TouchableOpacity onPress={() => router.back()} className="self-start mb-4">
            <ArrowLeft size={20} color="#1e293b" />
          </TouchableOpacity>

          <View className="w-12 h-12 rounded-xl bg-blue-50 items-center justify-center mb-4">
            <Mail size={20} color="#007aff" />
          </View>

          <Text className="text-xl font-extrabold text-slate-900">Reset your password</Text>
          <Text className="text-xs text-slate-500 mt-1 mb-5">
            Enter your account email and we&apos;ll send reset instructions.
          </Text>

          <Text className="text-xs font-bold text-neutral-700 mb-1.5">Email Address</Text>
          <View className="bg-neutral-50 border border-neutral-200 rounded-xl px-4 py-3">
            <TextInput
              value={email}
              onChangeText={setEmail}
              placeholder="you@example.com"
              placeholderTextColor="#a3a3a3"
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              className="text-sm text-neutral-900"
            />
          </View>

          {statusMessage && (
            <View className="mt-4 p-3 rounded-xl bg-slate-50 border border-slate-200 flex-row gap-2">
              <CheckCircle2 size={16} color="#16a34a" />
              <Text className="text-xs text-slate-600 font-medium flex-1">{statusMessage}</Text>
            </View>
          )}

          <TouchableOpacity
            onPress={handleReset}
            disabled={isSubmitting}
            className="w-full bg-[#007aff] py-3.5 rounded-xl items-center justify-center mt-5"
          >
            {isSubmitting ? (
              <ActivityIndicator color="#ffffff" size="small" />
            ) : (
              <Text className="text-sm font-bold text-white">Send reset instructions</Text>
            )}
          </TouchableOpacity>

          <TouchableOpacity onPress={() => router.replace('/(auth)/sign-in')} className="mt-4">
            <Text className="text-center text-xs font-semibold text-[#007aff]">
              Back to Sign In
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    </SafeAreaView>
  );
}
