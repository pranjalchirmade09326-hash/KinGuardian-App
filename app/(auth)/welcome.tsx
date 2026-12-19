import { useContext, useEffect } from 'react';
import { AppContext } from '../../src/store/AppContext';
import { OnboardingScreen } from '../../src/components/OnboardingScreen';
import { DeviceFrame } from '../../src/components/DeviceFrame';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useAuth } from '../../src/hooks/useAuth';

export default function WelcomeRoute() {
  const context = useContext(AppContext);
  const router = useRouter();
  const { user } = useAuth();
  const params = useLocalSearchParams<{ role?: string }>();

  useEffect(() => {
    SplashScreen.hideAsync().catch(() => {});
  }, []);

  if (!context) return null;

  return (
    <DeviceFrame>
      <OnboardingScreen
        onComplete={async (config) => {
          await context.completeOnboarding(config);
          context.setCurrentScreen('health_dashboard');
          context.showToast('Onboarding complete! Family circle active.');
          const roleParam =
            params.role === 'parent' || params.role === 'coordinator' ? params.role : null;
          const destinationRole = roleParam || user?.role || 'coordinator';
          router.replace(destinationRole === 'parent' ? '/(parent)' : '/(coordinator)');
        }}
        onBackToAuth={() => {
          router.push('/(auth)/sign-in');
        }}
      />
    </DeviceFrame>
  );
}
