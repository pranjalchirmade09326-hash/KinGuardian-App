import { useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  TextInput,
  ActivityIndicator,
  useWindowDimensions,
  Platform,
  KeyboardAvoidingView
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { ArrowLeft, Eye, EyeOff, AlertCircle } from 'lucide-react-native';
import { KinGuardianLogo } from '../../src/components/KinGuardianLogo';
import { useAuth } from '../../src/hooks/useAuth';
import { signInSchema } from '../../src/utils/validation';
import { navigateToMarketing } from '../../src/utils/domainConfig';

export default function SignInScreen() {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const isDesktop = width >= 768;
  const isSmallMobile = width < 380;
  const { signIn, error: authError, clearError } = useAuth();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSignIn = async () => {
    setValidationError(null);
    clearError();

    const parseResult = signInSchema.safeParse({ email, password });
    if (!parseResult.success) {
      setValidationError(parseResult.error.errors[0]?.message || 'Please check your inputs');
      return;
    }

    setIsSubmitting(true);
    const result = await signIn(email, password);
    setIsSubmitting(false);

    if (result.success) {
      if (result.user?.role === 'parent') {
        router.replace('/(parent)');
      } else if (result.user?.role === 'caregiver') {
        router.replace('/(caregiver)');
      } else {
        router.replace('/(coordinator)');
      }
    }
  };

  const displayError = validationError || authError;
  const isWeb = Platform.OS === 'web';

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: isDesktop ? '#f8fafc' : '#ffffff' }}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          style={{ flex: 1, backgroundColor: isDesktop ? '#f8fafc' : '#ffffff' }}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{
            flexGrow: 1,
            paddingBottom: 40,
            ...(isDesktop
              ? {
                  justifyContent: 'center',
                  alignItems: 'center',
                  paddingVertical: 40,
                  paddingHorizontal: 24
                }
              : {})
          }}
        >
          <View
            style={{
              width: '100%',
              ...(isDesktop
                ? {
                    maxWidth: 460,
                    backgroundColor: '#ffffff',
                    borderRadius: 24,
                    borderWidth: 1,
                    borderColor: '#e2e8f0',
                    shadowColor: '#000',
                    shadowOpacity: 0.06,
                    shadowRadius: 24,
                    shadowOffset: { width: 0, height: 10 },
                    overflow: 'hidden'
                  }
                : {})
            }}
          >
            {/* Top Bar */}
            <View
              style={{ paddingHorizontal: isSmallMobile ? 16 : 24, paddingVertical: 16 }}
              className="flex-row items-center justify-between border-b border-neutral-100"
            >
              {isWeb ? (
                <TouchableOpacity
                  onPress={() => navigateToMarketing(router)}
                  className="p-1.5 rounded-full active:bg-neutral-100 -ml-1.5"
                >
                  <ArrowLeft size={20} color="#1c1c1e" />
                </TouchableOpacity>
              ) : (
                <View className="w-7" />
              )}
              <View className="flex-row items-center gap-2">
                <KinGuardianLogo size={28} borderRadius={8} />
                <Text className="text-base font-extrabold text-neutral-900">KinGuardian</Text>
              </View>
              <View className="w-7" />
            </View>

            <View
              style={{
                paddingHorizontal: isSmallMobile ? 16 : 24,
                paddingTop: isDesktop ? 24 : 20,
                paddingBottom: isDesktop ? 28 : 16
              }}
            >
              {/* Mobile/Web Auth Mode Switcher */}
              <View className="flex-row bg-neutral-100 p-1 rounded-xl mb-5">
                <View className="flex-1 bg-white py-2 rounded-lg items-center shadow-xs">
                  <Text className="text-xs font-bold text-[#007aff]">Sign In</Text>
                </View>
                <TouchableOpacity
                  onPress={() => router.replace('/(auth)/sign-up')}
                  activeOpacity={0.8}
                  className="flex-1 py-2 rounded-lg items-center"
                >
                  <Text className="text-xs font-semibold text-neutral-500">Sign Up</Text>
                </TouchableOpacity>
              </View>
              <Text className="text-2xl font-extrabold text-neutral-900 tracking-tight">
                Welcome back
              </Text>
              <Text className="text-xs text-neutral-400 mt-1">
                Sign in to coordinate health care for your aging family members.
              </Text>

              {/* Error Feedback Banner */}
              {displayError && (
                <View className="mt-4 p-3 bg-red-50 border border-red-200 rounded-xl flex-row items-center gap-2.5">
                  <AlertCircle size={16} color="#ff3b30" />
                  <Text className="text-xs text-red-600 font-semibold flex-1">{displayError}</Text>
                </View>
              )}

              {/* Form Fields */}
              <View className="mt-6 space-y-4">
                <View>
                  <Text className="text-xs font-bold text-neutral-700 mb-1.5">Email Address</Text>
                  <View className="bg-neutral-50 border border-neutral-200 rounded-xl px-4 py-3">
                    <TextInput
                      value={email}
                      onChangeText={(text) => {
                        setEmail(text);
                        if (validationError) setValidationError(null);
                      }}
                      placeholder="you@example.com"
                      placeholderTextColor="#a3a3a3"
                      keyboardType="email-address"
                      inputMode="email"
                      autoComplete="email"
                      textContentType="emailAddress"
                      autoCapitalize="none"
                      autoCorrect={false}
                      className="text-sm text-neutral-900"
                    />
                  </View>
                </View>

                <View>
                  <Text className="text-xs font-bold text-neutral-700 mb-1.5">Password</Text>
                  <View className="bg-neutral-50 border border-neutral-200 rounded-xl px-4 py-3 flex-row items-center">
                    <TextInput
                      value={password}
                      onChangeText={(text) => {
                        setPassword(text);
                        if (validationError) setValidationError(null);
                      }}
                      placeholder="Enter your password"
                      placeholderTextColor="#a3a3a3"
                      secureTextEntry={!showPassword}
                      autoComplete="current-password"
                      textContentType="password"
                      autoCapitalize="none"
                      autoCorrect={false}
                      className="flex-1 text-sm text-neutral-900 mr-2"
                    />
                    <TouchableOpacity
                      onPress={() => setShowPassword(!showPassword)}
                      hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                    >
                      {showPassword ? (
                        <EyeOff size={18} color="#8e8e93" />
                      ) : (
                        <Eye size={18} color="#8e8e93" />
                      )}
                    </TouchableOpacity>
                  </View>
                  <TouchableOpacity
                    onPress={() => router.push('/(auth)/forgot-password')}
                    className="self-end mt-2"
                  >
                    <Text className="text-[11px] font-semibold text-[#007aff]">
                      Forgot password?
                    </Text>
                  </TouchableOpacity>
                </View>

                <TouchableOpacity
                  onPress={handleSignIn}
                  disabled={isSubmitting}
                  activeOpacity={0.85}
                  className="w-full bg-[#007aff] py-3.5 rounded-xl items-center justify-center mt-2 shadow-sm"
                >
                  {isSubmitting ? (
                    <ActivityIndicator color="#ffffff" size="small" />
                  ) : (
                    <Text className="text-sm font-bold text-white">Sign In</Text>
                  )}
                </TouchableOpacity>
              </View>

              {/* Link to Sign Up */}
              <View className="mt-8 flex-row justify-center items-center gap-1.5">
                <Text className="text-xs text-neutral-500">Don't have an account?</Text>
                <TouchableOpacity onPress={() => router.push('/(auth)/sign-up')}>
                  <Text className="text-xs font-bold text-[#007aff]">Sign Up</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
