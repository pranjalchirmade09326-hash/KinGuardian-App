import { Redirect, Stack } from 'expo-router';
import { useAuth } from '../../src/hooks/useAuth';

export default function CoordinatorLayout() {
  const { user, isAuthenticated, isLoading } = useAuth();

  if (!isLoading && !isAuthenticated) {
    return <Redirect href="/(auth)/sign-in" />;
  }

  // AUTH-002: Parents & Caregivers cannot access coordinator routes
  if (!isLoading && user?.role === 'parent') {
    return <Redirect href="/(parent)" />;
  }

  if (!isLoading && user?.role === 'caregiver') {
    return <Redirect href="/(caregiver)" />;
  }

  return <Stack screenOptions={{ headerShown: false }} />;
}
