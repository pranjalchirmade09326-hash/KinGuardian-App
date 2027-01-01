import { Redirect, Stack } from 'expo-router';
import { useAuth } from '../../src/hooks/useAuth';

export default function ParentLayout() {
  const { user, isAuthenticated, isLoading } = useAuth();

  if (!isLoading && !isAuthenticated) {
    return <Redirect href="/(auth)/sign-in" />;
  }

  if (!isLoading && user?.role === 'caregiver') {
    return <Redirect href="/(caregiver)" />;
  }

  return <Stack screenOptions={{ headerShown: false }} />;
}
