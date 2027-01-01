import { Redirect, Stack } from 'expo-router';
import { useAuth } from '../../src/hooks/useAuth';

export default function CaregiverLayout() {
  const { isAuthenticated, isLoading, user } = useAuth();

  if (!isLoading && !isAuthenticated) {
    return <Redirect href="/(auth)/sign-in" />;
  }

  if (!isLoading && user?.role === 'parent') {
    return <Redirect href="/(parent)" />;
  }

  if (!isLoading && user?.role === 'coordinator') {
    return <Redirect href="/(coordinator)" />;
  }

  return <Stack screenOptions={{ headerShown: false }} />;
}
