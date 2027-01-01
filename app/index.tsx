import { useEffect } from 'react';
import { View, ActivityIndicator, Platform } from 'react-native';
import { Redirect } from 'expo-router';
import { useAuth } from '../src/hooks/useAuth';
import { APP_ORIGIN, getSiteMode } from '../src/utils/domainConfig';

export default function IndexRoute() {
  const { isAuthenticated, isLoading, user } = useAuth();
  const siteMode = getSiteMode();

  useEffect(() => {
    if (!isLoading && isAuthenticated && Platform.OS === 'web' && siteMode === 'marketing') {
      window.location.href = APP_ORIGIN;
    }
  }, [isLoading, isAuthenticated, siteMode]);

  if (isLoading) {
    return (
      <View className="flex-1 justify-center items-center bg-white">
        <ActivityIndicator size="large" color="#007aff" />
      </View>
    );
  }

  if (!isAuthenticated) {
    if (Platform.OS === 'web' && siteMode !== 'app') {
      return <Redirect href="/(auth)/landing" />;
    }
    return <Redirect href="/(auth)/sign-in" />;
  }

  if (user?.role === 'parent') {
    return <Redirect href="/(parent)" />;
  }

  if (user?.role === 'caregiver') {
    return <Redirect href="/(caregiver)" />;
  }

  return <Redirect href="/(coordinator)" />;
}
