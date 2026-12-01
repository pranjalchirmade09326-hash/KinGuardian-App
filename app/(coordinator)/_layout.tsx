import { Redirect, Stack } from 'expo-router';
import { useAuth } from '../../src/hooks/useAuth';

export default function CoordinatorLayout() {
  const { user, isAuthenticated, isLoading } = useAuth();

  if (!isLoading && !isAuthenticated) {
    return <Redirect href="/(auth)/sign-in" />;
  }

  // AUTH-002: Parents cannot access coordinator routes
  if (!isLoading && user?.role === 'parent') {
    return <Redirect href="/(parent)" />;
  }

  return <Stack screenOptions={{ headerShown: false }} />;
}
