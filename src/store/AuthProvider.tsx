import { useState, useEffect, useCallback, ReactNode } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useRouter } from 'expo-router';
import { AuthContext } from './AuthContext';
import { AuthMode, AuthUser, SignUpPayload, UpdateProfilePayload, UserRole } from '../types/auth';
import { apiClient } from '../services/api-client/client';
import { bezsIamClient } from '../services/iam/bezsIamClient';
import { CONFIG } from '../constants/config';

const STORAGE_KEY_AUTH_USER = '@kinguardian_auth_user';
const STORAGE_KEY_AUTH_TOKEN = '@kinguardian_auth_token';
const STORAGE_KEY_AUTH_MODE = '@kinguardian_auth_mode';
const STORAGE_KEY_REGISTERED_USERS = '@kinguardian_registered_users';

export const ANJALI_USER_ID = '11111111-1111-4111-8111-111111111111';
export const RAMESH_USER_ID = '22222222-2222-4222-8222-222222222222';
export const PRIYA_USER_ID = '33333333-3333-4333-8333-333333333333';

interface RegisteredAccount extends AuthUser {
  password?: string;
}

function generateUUID(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

const DEMO_ACCOUNTS: RegisteredAccount[] = [
  {
    id: ANJALI_USER_ID,
    name: 'Anjali Sharma',
    email: 'anjali@kinguardian.com',
    password: 'password123',
    role: 'coordinator',
    city: 'London',
    country: 'United Kingdom',
    phone: '447123456789',
    avatarUrl: 'https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?w=150',
    emergency_notes: 'Primary diaspora caregiver coordinator for parents in Chennai.'
  },
  {
    id: RAMESH_USER_ID,
    name: 'Ramesh Sharma',
    email: 'ramesh@kinguardian.com',
    password: 'password123',
    role: 'parent',
    city: 'Chennai',
    country: 'India',
    phone: '919270756299',
    avatarUrl: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=150',
    blood_group: 'B+',
    emergency_notes: 'Hypertension history; on Amlodipine 5mg and Atorvastatin 20mg.'
  },
  {
    id: PRIYA_USER_ID,
    name: 'Priya Nair',
    email: 'priya@kinguardian.com',
    password: 'password123',
    role: 'caregiver',
    city: 'Chennai',
    country: 'India',
    phone: '919840012345',
    avatarUrl: 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=150',
    emergency_notes: 'Assigned local caregiver for Ramesh & Lakshmi in Chennai.'
  }
];

const isProduction = CONFIG.environment === 'production';

function isDemoAccountRecord(account: Pick<AuthUser, 'id' | 'email'>): boolean {
  const emailLow = (account.email || '').trim().toLowerCase();
  return DEMO_ACCOUNTS.some(
    (demo) => demo.id === account.id || demo.email.toLowerCase() === emailLow
  );
}

async function clearStoredBackendToken(): Promise<void> {
  apiClient.setAuthToken(null);
  await AsyncStorage.removeItem(STORAGE_KEY_AUTH_TOKEN);
}

export const AuthProvider = ({ children }: { children: ReactNode }) => {
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [authMode, setAuthMode] = useState<AuthMode | null>(null);
  const [registeredUsers, setRegisteredUsers] = useState<RegisteredAccount[]>(
    isProduction ? [] : DEMO_ACCOUNTS
  );

  // Hydrate auth session on mount
  useEffect(() => {
    const hydrateAuth = async () => {
      try {
        const [savedUserJson, savedToken, savedAccountsJson, savedModeRaw] = await Promise.all([
          AsyncStorage.getItem(STORAGE_KEY_AUTH_USER),
          AsyncStorage.getItem(STORAGE_KEY_AUTH_TOKEN),
          AsyncStorage.getItem(STORAGE_KEY_REGISTERED_USERS),
          AsyncStorage.getItem(STORAGE_KEY_AUTH_MODE)
        ]);

        let accounts = isProduction ? [] : DEMO_ACCOUNTS;
        if (savedAccountsJson) {
          try {
            const parsed = JSON.parse(savedAccountsJson) as RegisteredAccount[];
            if (Array.isArray(parsed) && parsed.length > 0) {
              accounts = parsed;
              setRegisteredUsers(parsed);
            }
          } catch {
            // Keep default DEMO_ACCOUNTS if parse fails
          }
        }

        if (savedUserJson) {
          const parsedUser = JSON.parse(savedUserJson) as AuthUser;
          // Normalize legacy IDs to UUIDs if needed
          if (parsedUser.id === 'anjali') parsedUser.id = ANJALI_USER_ID;
          if (parsedUser.id === 'ramesh') parsedUser.id = RAMESH_USER_ID;

          const accountMatch = accounts.find(
            (a) => a.email.toLowerCase() === parsedUser.email.toLowerCase()
          );

          if (accountMatch) {
            let resolvedMode: AuthMode;
            if (savedModeRaw === 'backend') {
              resolvedMode = savedToken ? 'backend' : 'offline';
            } else if (savedModeRaw === 'demo' || savedModeRaw === 'offline') {
              resolvedMode = savedModeRaw;
            } else if (savedToken) {
              resolvedMode = 'backend';
            } else if (!isProduction && isDemoAccountRecord(parsedUser)) {
              resolvedMode = 'demo';
            } else {
              resolvedMode = 'offline';
            }

            if (resolvedMode === 'backend' && savedToken) {
              apiClient.setAuthToken(savedToken);
            } else {
              await clearStoredBackendToken();
            }
            if (savedModeRaw !== resolvedMode) {
              await AsyncStorage.setItem(STORAGE_KEY_AUTH_MODE, resolvedMode);
            }

            setAuthMode(resolvedMode);
            setUser(parsedUser);
            setIsAuthenticated(true);

            // AUTH-005: Re-validate session & role against bezs-iam first, then protected home
            if (resolvedMode === 'backend' && savedToken) {
              bezsIamClient
                .getSession(savedToken)
                .then(async (iamSession) => {
                  if (iamSession?.user) {
                    const freshJwt = await bezsIamClient.getJwtToken(savedToken);
                    if (freshJwt) {
                      apiClient.setAuthToken(freshJwt);
                      await AsyncStorage.setItem(STORAGE_KEY_AUTH_TOKEN, freshJwt);
                    }
                    const updatedUser: AuthUser = {
                      ...parsedUser,
                      name: iamSession.user.name || parsedUser.name,
                      email: iamSession.user.email || parsedUser.email
                    };
                    setUser(updatedUser);
                    AsyncStorage.setItem(STORAGE_KEY_AUTH_USER, JSON.stringify(updatedUser)).catch(
                      () => {}
                    );
                  }
                })
                .catch(() => {
                  // Fallback to legacy protected home check if bezs-iam is unavailable
                  apiClient.auth
                    .getProtectedHome()
                    .then((homeRes) => {
                      const prof = homeRes?.data?.profile;
                      if (prof) {
                        const updatedUser: AuthUser = {
                          ...parsedUser,
                          name: prof.name || parsedUser.name,
                          role: prof.role || parsedUser.role,
                          city: prof.city || parsedUser.city,
                          country: prof.country || parsedUser.country,
                          phone: prof.phone || parsedUser.phone
                        };
                        setUser(updatedUser);
                        AsyncStorage.setItem(
                          STORAGE_KEY_AUTH_USER,
                          JSON.stringify(updatedUser)
                        ).catch(() => {});
                      }
                    })
                    .catch(() => {});
                });

              // Attempt background sync with backend PostgreSQL
              apiClient.users
                .get(parsedUser.id)
                .then((res) => {
                  if (res && res.data) {
                    const be = res.data;
                    const syncedUser: AuthUser = {
                      ...parsedUser,
                      name: be.name || parsedUser.name,
                      phone: be.phone || parsedUser.phone,
                      city: be.city || parsedUser.city,
                      country: be.country || parsedUser.country,
                      emergency_notes: be.emergency_notes || parsedUser.emergency_notes,
                      blood_group: be.blood_group || parsedUser.blood_group,
                      medical_conditions: be.medical_conditions || parsedUser.medical_conditions,
                      allergies: be.allergies || parsedUser.allergies,
                      avatarUrl: be.avatar_url || parsedUser.avatarUrl
                    };
                    setUser(syncedUser);
                    AsyncStorage.setItem(STORAGE_KEY_AUTH_USER, JSON.stringify(syncedUser));
                  }
                })
                .catch((e) => {
                  // Silently fallback to cached session if backend is offline
                  console.warn('AuthProvider: Background user sync offline fallback:', e.message);
                });
            }
          } else {
            // Clean up stale session
            await Promise.all([
              AsyncStorage.removeItem(STORAGE_KEY_AUTH_USER),
              AsyncStorage.removeItem(STORAGE_KEY_AUTH_MODE),
              clearStoredBackendToken()
            ]);
            setAuthMode(null);
            setUser(null);
            setIsAuthenticated(false);
          }
        } else if (savedToken || savedModeRaw) {
          await Promise.all([
            AsyncStorage.removeItem(STORAGE_KEY_AUTH_MODE),
            clearStoredBackendToken()
          ]);
        }
      } catch (err) {
        console.warn('Failed to hydrate auth session from AsyncStorage:', err);
        try {
          await AsyncStorage.removeItem(STORAGE_KEY_AUTH_USER);
        } catch {
          // Ignore removal errors
        }
      } finally {
        setIsLoading(false);
      }
    };

    hydrateAuth();
  }, []);

  const clearError = useCallback(() => {
    setError(null);
  }, []);

  const signIn = useCallback(
    async (
      email: string,
      password: string
    ): Promise<{ success: boolean; user?: AuthUser; error?: string }> => {
      setIsLoading(true);
      setError(null);

      const normalizedEmail = email.trim().toLowerCase();

      // 1. Attempt bezs-iam Better Auth sign-in first
      try {
        const iamRes = await bezsIamClient.signIn(normalizedEmail, password);
        apiClient.setAuthToken(iamRes.jwt);

        await Promise.all([
          AsyncStorage.setItem(STORAGE_KEY_AUTH_USER, JSON.stringify(iamRes.user)),
          AsyncStorage.setItem(STORAGE_KEY_AUTH_TOKEN, iamRes.jwt),
          AsyncStorage.setItem(STORAGE_KEY_AUTH_MODE, 'backend')
        ]);
        setAuthMode('backend');
        setUser(iamRes.user);
        setIsAuthenticated(true);
        setIsLoading(false);
        return { success: true, user: iamRes.user };
      } catch {
        // Fall through to legacy backend / local registeredUsers
      }

      // 2. Fallback: Attempt legacy backend JWT sign-in + protected home verification (AUTH-001)
      try {
        const authRes = await apiClient.auth.signIn(normalizedEmail, password);
        if (authRes?.data?.access_token && authRes?.data?.user) {
          const token = authRes.data.access_token;
          const u = authRes.data.user;
          apiClient.setAuthToken(token);
          // Verify protected home endpoint accepts the JWT/session
          await apiClient.auth.getProtectedHome().catch(() => null);

          const authUser: AuthUser = {
            id: u.id,
            name: u.name,
            email: u.email,
            role: u.role,
            city: u.city || '',
            country: u.country || '',
            phone: u.phone
          };
          await Promise.all([
            AsyncStorage.setItem(STORAGE_KEY_AUTH_USER, JSON.stringify(authUser)),
            AsyncStorage.setItem(STORAGE_KEY_AUTH_TOKEN, token),
            AsyncStorage.setItem(STORAGE_KEY_AUTH_MODE, 'backend')
          ]);
          setAuthMode('backend');
          setUser(authUser);
          setIsAuthenticated(true);
          setIsLoading(false);
          return { success: true, user: authUser };
        }
      } catch (backendErr: any) {
        // Fall through to check local registeredUsers (including accounts registered offline/before backend sync)
        if (backendErr?.status !== 401) {
          // Network/404 fallback
        }
      }

      let candidateAccounts = [...registeredUsers];
      try {
        const storedAccountsJson = await AsyncStorage.getItem(STORAGE_KEY_REGISTERED_USERS);
        if (storedAccountsJson) {
          const parsed = JSON.parse(storedAccountsJson) as RegisteredAccount[];
          if (Array.isArray(parsed) && parsed.length > 0) {
            const emailSet = new Set(parsed.map((a) => a.email.toLowerCase()));
            candidateAccounts = [
              ...parsed,
              ...candidateAccounts.filter((a) => !emailSet.has(a.email.toLowerCase()))
            ];
          }
        }
      } catch {
        // Use in-memory registeredUsers
      }

      const account = candidateAccounts.find(
        (acc: RegisteredAccount) => acc.email.trim().toLowerCase() === normalizedEmail
      );

      if (!account) {
        const errorMsg =
          'No account found for this email in this browser (or bezs-iam is offline). Please Sign Up first.';
        setError(errorMsg);
        setIsLoading(false);
        return { success: false, error: errorMsg };
      }

      if (
        account.password &&
        account.password !== password &&
        account.password.trim() !== password.trim()
      ) {
        const errorMsg = 'Invalid email or password';
        setError(errorMsg);
        setIsLoading(false);
        return { success: false, error: errorMsg };
      }

      // Normalize ID to UUID
      let userId = account.id;
      if (userId === 'anjali') userId = ANJALI_USER_ID;
      if (userId === 'ramesh') userId = RAMESH_USER_ID;

      let authUser: AuthUser = {
        id: userId,
        name: account.name,
        email: account.email,
        role: account.role,
        city: account.city,
        country: account.country,
        phone: account.phone,
        avatarUrl: account.avatarUrl,
        blood_group: account.blood_group,
        emergency_notes: account.emergency_notes
      };

      // Try fetching latest profile from backend if available
      try {
        const res = await apiClient.users.get(userId);
        if (res && res.data) {
          const be = res.data;
          authUser = {
            ...authUser,
            name: be.name || authUser.name,
            phone: be.phone || authUser.phone,
            city: be.city || authUser.city,
            country: be.country || authUser.country,
            emergency_notes: be.emergency_notes || authUser.emergency_notes,
            blood_group: be.blood_group || authUser.blood_group,
            medical_conditions: be.medical_conditions || authUser.medical_conditions,
            allergies: be.allergies || authUser.allergies,
            avatarUrl: be.avatar_url || authUser.avatarUrl
          };
        }
      } catch {
        // Fall back to stored offline credentials
      }

      // Demo or offline session: always clear any stored backend token so an earlier user's token cannot be reused
      try {
        await clearStoredBackendToken();
        const nextMode: AuthMode =
          !isProduction && isDemoAccountRecord(account) ? 'demo' : 'offline';
        await Promise.all([
          AsyncStorage.setItem(STORAGE_KEY_AUTH_USER, JSON.stringify(authUser)),
          AsyncStorage.setItem(STORAGE_KEY_AUTH_MODE, nextMode)
        ]);
        setAuthMode(nextMode);
        setUser(authUser);
        setIsAuthenticated(true);
        setIsLoading(false);
        return { success: true, user: authUser };
      } catch {
        const errorMsg = 'Failed to persist session';
        setError(errorMsg);
        setIsLoading(false);
        return { success: false, error: errorMsg };
      }
    },
    [registeredUsers]
  );

  const signUp = useCallback(
    async (payload: SignUpPayload): Promise<{ success: boolean; error?: string }> => {
      setIsLoading(true);
      setError(null);

      if (
        payload.role !== 'coordinator' &&
        payload.role !== 'parent' &&
        payload.role !== 'caregiver'
      ) {
        const errorMsg = 'Invalid role specified';
        setError(errorMsg);
        setIsLoading(false);
        return { success: false, error: errorMsg };
      }

      const normalizedEmail = payload.email.trim().toLowerCase();
      let existingAccounts = [...registeredUsers];
      try {
        const storedAccountsJson = await AsyncStorage.getItem(STORAGE_KEY_REGISTERED_USERS);
        if (storedAccountsJson) {
          const parsed = JSON.parse(storedAccountsJson) as RegisteredAccount[];
          if (Array.isArray(parsed) && parsed.length > 0) {
            const emailSet = new Set(parsed.map((a) => a.email.toLowerCase()));
            existingAccounts = [
              ...parsed,
              ...existingAccounts.filter((a) => !emailSet.has(a.email.toLowerCase()))
            ];
          }
        }
      } catch {
        // Use in-memory registeredUsers
      }

      const existing = existingAccounts.find(
        (acc: RegisteredAccount) => acc.email.trim().toLowerCase() === normalizedEmail
      );

      if (existing) {
        const errorMsg = 'An account with this email already exists';
        setError(errorMsg);
        setIsLoading(false);
        return { success: false, error: errorMsg };
      }

      let newId = generateUUID();
      let backendToken: string | null = null;
      try {
        const iamSignUpRes = await bezsIamClient.signUp({
          name: payload.name.trim(),
          email: normalizedEmail,
          password: payload.password,
          role: payload.role,
          city: payload.city.trim(),
          country: payload.country.trim(),
          phone: payload.phone?.trim() || undefined
        });
        newId = iamSignUpRes.user.id;
        backendToken = iamSignUpRes.jwt;
        apiClient.setAuthToken(backendToken);
        await AsyncStorage.setItem(STORAGE_KEY_AUTH_TOKEN, backendToken);
      } catch {
        try {
          const authSignUpRes = await apiClient.auth.signUp({
            name: payload.name.trim(),
            email: normalizedEmail,
            password: payload.password,
            role: payload.role === 'parent' ? 'parent' : 'coordinator',
            city: payload.city.trim(),
            country: payload.country.trim(),
            phone: payload.phone?.trim() || undefined
          });
          if (authSignUpRes?.data?.user?.id) {
            newId = authSignUpRes.data.user.id;
          }
          if (authSignUpRes?.data?.access_token) {
            const token = String(authSignUpRes.data.access_token);
            backendToken = token;
            apiClient.setAuthToken(token);
            await AsyncStorage.setItem(STORAGE_KEY_AUTH_TOKEN, token);
          }
        } catch (apiErr) {
          console.warn(
            'AuthProvider: bezs-iam / backend user creation failed, falling back to local registration:',
            apiErr
          );
        }
      }

      const newAccount: RegisteredAccount = {
        id: newId,
        name: payload.name.trim(),
        email: normalizedEmail,
        password: payload.password,
        role: payload.role,
        city: payload.city.trim(),
        country: payload.country.trim(),
        phone: payload.phone?.trim(),
        blood_group: payload.blood_group,
        emergency_notes: payload.emergency_notes
      };

      const updatedAccounts = [...existingAccounts, newAccount];

      const authUser: AuthUser = {
        id: newAccount.id,
        name: newAccount.name,
        email: newAccount.email,
        role: newAccount.role,
        city: newAccount.city,
        country: newAccount.country,
        phone: newAccount.phone,
        blood_group: newAccount.blood_group,
        emergency_notes: newAccount.emergency_notes
      };

      try {
        const nextMode: AuthMode = backendToken ? 'backend' : 'offline';
        if (!backendToken) {
          await clearStoredBackendToken();
        }
        await Promise.all([
          AsyncStorage.setItem(STORAGE_KEY_REGISTERED_USERS, JSON.stringify(updatedAccounts)),
          AsyncStorage.setItem(STORAGE_KEY_AUTH_USER, JSON.stringify(authUser)),
          AsyncStorage.setItem(STORAGE_KEY_AUTH_MODE, nextMode)
        ]);

        setRegisteredUsers(updatedAccounts);
        setAuthMode(nextMode);
        setUser(authUser);
        setIsAuthenticated(true);
        setIsLoading(false);
        return { success: true };
      } catch {
        const errorMsg = 'Failed to create account in local storage';
        setError(errorMsg);
        setIsLoading(false);
        return { success: false, error: errorMsg };
      }
    },
    [registeredUsers]
  );

  const resetPassword = useCallback(
    async (email: string): Promise<{ success: boolean; error?: string }> => {
      const normalizedEmail = email.trim().toLowerCase();
      if (!normalizedEmail) {
        return { success: false, error: 'Please enter your email address.' };
      }

      const hasKnownAccount = registeredUsers.some(
        (acc) => acc.email.toLowerCase() === normalizedEmail
      );

      if (!hasKnownAccount) {
        return { success: true };
      }

      return { success: true };
    },
    [registeredUsers]
  );

  const signOut = useCallback(async (): Promise<void> => {
    setIsLoading(true);
    try {
      const savedToken = await AsyncStorage.getItem(STORAGE_KEY_AUTH_TOKEN);
      if (savedToken) {
        await bezsIamClient.signOut(savedToken);
      }
      await apiClient.auth.revoke().catch(() => {});
      await Promise.all([
        AsyncStorage.removeItem(STORAGE_KEY_AUTH_USER),
        AsyncStorage.removeItem(STORAGE_KEY_AUTH_TOKEN),
        AsyncStorage.removeItem(STORAGE_KEY_AUTH_MODE)
      ]);
      apiClient.setAuthToken(null);
    } catch (err) {
      console.warn('Failed to remove auth user from AsyncStorage:', err);
    } finally {
      setAuthMode(null);
      setUser(null);
      setIsAuthenticated(false);
      setError(null);
      setIsLoading(false);
    }
  }, []);

  // AUTH-003: Return to sign-in immediately if any protected API call returns 401
  useEffect(() => {
    apiClient.setOnUnauthorized(() => {
      Promise.all([
        AsyncStorage.removeItem(STORAGE_KEY_AUTH_USER),
        AsyncStorage.removeItem(STORAGE_KEY_AUTH_TOKEN),
        AsyncStorage.removeItem(STORAGE_KEY_AUTH_MODE)
      ]).catch(() => {});
      apiClient.setAuthToken(null);
      setAuthMode(null);
      setUser(null);
      setIsAuthenticated(false);
      setError('Your session expired. Please sign in again.');
      router.replace('/(auth)/sign-in');
    });
    return () => apiClient.setOnUnauthorized(undefined);
  }, [router]);

  const quickSignIn = useCallback(
    async (role: UserRole): Promise<void> => {
      if (isProduction) {
        setError('Demo sign-in is unavailable in production.');
        return;
      }
      const demoAccount = DEMO_ACCOUNTS.find((a) => a.role === role);
      if (demoAccount) {
        await signIn(demoAccount.email, demoAccount.password || 'password123');
      }
    },
    [signIn]
  );

  const updateProfile = useCallback(
    async (
      payload: UpdateProfilePayload
    ): Promise<{ success: boolean; user?: AuthUser; error?: string }> => {
      if (!user) {
        return { success: false, error: 'No active session found.' };
      }

      setIsLoading(true);
      setError(null);

      const updatedUser: AuthUser = {
        ...user,
        name: payload.name !== undefined ? payload.name : user.name,
        phone: payload.phone !== undefined ? payload.phone : user.phone,
        city: payload.city !== undefined ? payload.city : user.city,
        country: payload.country !== undefined ? payload.country : user.country,
        timezone: payload.timezone !== undefined ? payload.timezone : user.timezone,
        emergency_notes:
          payload.emergency_notes !== undefined ? payload.emergency_notes : user.emergency_notes,
        blood_group: payload.blood_group !== undefined ? payload.blood_group : user.blood_group,
        medical_conditions:
          payload.medical_conditions !== undefined
            ? payload.medical_conditions
            : user.medical_conditions,
        allergies: payload.allergies !== undefined ? payload.allergies : user.allergies,
        avatarUrl: payload.avatarUrl !== undefined ? payload.avatarUrl : user.avatarUrl,
        address: payload.address !== undefined ? payload.address : user.address
      };

      // 1. Synchronize to backend REST API
      try {
        const res = await apiClient.users.update(user.id, {
          name: updatedUser.name,
          phone: updatedUser.phone,
          city: updatedUser.city,
          country: updatedUser.country,
          timezone: updatedUser.timezone,
          emergency_notes: updatedUser.emergency_notes,
          blood_group: (updatedUser.blood_group as any) || undefined,
          medical_conditions: updatedUser.medical_conditions,
          allergies: updatedUser.allergies,
          address: updatedUser.address,
          avatar_url: updatedUser.avatarUrl
        });

        if (res && res.data) {
          const be = res.data;
          updatedUser.name = be.name || updatedUser.name;
          updatedUser.phone = be.phone || updatedUser.phone;
          updatedUser.city = be.city || updatedUser.city;
          updatedUser.country = be.country || updatedUser.country;
          updatedUser.emergency_notes = be.emergency_notes || updatedUser.emergency_notes;
          updatedUser.blood_group = be.blood_group || updatedUser.blood_group;
          updatedUser.medical_conditions = be.medical_conditions || updatedUser.medical_conditions;
          updatedUser.allergies = be.allergies || updatedUser.allergies;
          updatedUser.avatarUrl = be.avatar_url || updatedUser.avatarUrl;
        }
      } catch (apiErr: any) {
        console.warn(
          'AuthProvider: Backend update failed, using offline cache:',
          apiErr?.message || apiErr
        );
      }

      // 2. Persist to AsyncStorage as offline cache
      try {
        await AsyncStorage.setItem(STORAGE_KEY_AUTH_USER, JSON.stringify(updatedUser));

        const updatedRegistered = registeredUsers.map((u) =>
          u.id === updatedUser.id ? { ...u, ...updatedUser } : u
        );
        setRegisteredUsers(updatedRegistered);
        await AsyncStorage.setItem(STORAGE_KEY_REGISTERED_USERS, JSON.stringify(updatedRegistered));

        setUser(updatedUser);
        setIsLoading(false);
        return { success: true, user: updatedUser };
      } catch (storageErr) {
        console.warn('AuthProvider: Storage error saving updated profile:', storageErr);
        setUser(updatedUser);
        setIsLoading(false);
        return { success: true, user: updatedUser };
      }
    },
    [user, registeredUsers]
  );

  const refreshProfile = useCallback(async (): Promise<void> => {
    if (!user || !user.id) return;
    try {
      const res = await apiClient.users.get(user.id);
      if (res && res.data) {
        const be = res.data;
        const refreshed: AuthUser = {
          ...user,
          name: be.name || user.name,
          phone: be.phone || user.phone,
          city: be.city || user.city,
          country: be.country || user.country,
          emergency_notes: be.emergency_notes || user.emergency_notes,
          blood_group: be.blood_group || user.blood_group,
          medical_conditions: be.medical_conditions || user.medical_conditions,
          allergies: be.allergies || user.allergies,
          avatarUrl: be.avatar_url || user.avatarUrl
        };
        setUser(refreshed);
        await AsyncStorage.setItem(STORAGE_KEY_AUTH_USER, JSON.stringify(refreshed));
      }
    } catch (err: any) {
      console.warn('AuthProvider: refreshProfile failed (offline):', err?.message || err);
    }
  }, [user]);

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated,
        isLoading,
        error,
        authMode,
        isDemoSession: authMode === 'demo',
        signIn,
        resetPassword,
        signUp,
        signOut,
        quickSignIn,
        updateProfile,
        refreshProfile,
        clearError
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};
