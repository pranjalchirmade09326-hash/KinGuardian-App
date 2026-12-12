import { Platform } from 'react-native';

export type SiteMode = 'marketing' | 'app' | 'combined';

export const APP_ORIGIN =
  process.env.EXPO_PUBLIC_APP_URL || 'https://app.kinguardian.space';
export const MARKETING_ORIGIN =
  process.env.EXPO_PUBLIC_MARKETING_URL || 'https://www.kinguardian.space';

/**
 * Determine whether the current web host is the marketing site (`www.kinguardian.space`),
 * the application subdomain (`app.kinguardian.space`), or local development (`combined`).
 */
export function getSiteMode(): SiteMode {
  if (Platform.OS !== 'web' || typeof window === 'undefined') {
    return 'app';
  }
  const host = (window.location.hostname || '').toLowerCase();
  if (host.startsWith('app.')) {
    return 'app';
  }
  if (host === 'kinguardian.space' || host.startsWith('www.')) {
    return 'marketing';
  }
  return 'combined';
}

function buildWebUrl(origin: string, path: string, params?: Record<string, string>): string {
  const cleanPath = path.replace(/^\/\(auth\)/, '');
  const base = `${origin.replace(/\/$/, '')}${cleanPath.startsWith('/') ? cleanPath : `/${cleanPath}`}`;
  if (!params || Object.keys(params).length === 0) return base;
  const qs = new URLSearchParams(params).toString();
  return `${base}?${qs}`;
}

/**
 * Navigate to an application route (`/sign-in`, `/sign-up`, `/(coordinator)`, etc.),
 * jumping across subdomains when currently on `www.kinguardian.space`.
 */
export function navigateToApp(
  router: { push: (target: any) => void },
  pathname: string,
  params?: Record<string, string>
): void {
  if (Platform.OS === 'web' && typeof window !== 'undefined' && getSiteMode() === 'marketing') {
    window.location.href = buildWebUrl(APP_ORIGIN, pathname, params);
    return;
  }
  if (params && Object.keys(params).length > 0) {
    router.push({ pathname, params });
  } else {
    router.push(pathname);
  }
}

/**
 * Navigate back to the marketing site (`www.kinguardian.space`),
 * jumping across subdomains when currently on `app.kinguardian.space`.
 */
export function navigateToMarketing(
  router: { replace: (target: any) => void; push: (target: any) => void },
  pathname = '/(auth)/landing'
): void {
  if (Platform.OS === 'web' && typeof window !== 'undefined' && getSiteMode() === 'app') {
    const clean = pathname === '/(auth)/landing' ? '/' : pathname.replace(/^\/\(auth\)/, '');
    window.location.href = `${MARKETING_ORIGIN.replace(/\/$/, '')}${clean}`;
    return;
  }
  router.replace(pathname);
}
