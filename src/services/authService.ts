/**
 * Authentication Service for Voice CLI
 * Handles login, token management, and user session
 * Mirrors jasmine-cairiqclinical-app/src/services/authService.ts
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import {resolveBaseUrl} from '../config/env';

// Storage keys
const AUTH_TOKEN_KEY = 'auth_token';
const TOKEN_EXPIRATION_KEY = 'token_expiration';
const USER_KEY = 'user';

/**
 * User profile interface from /auth/me endpoint
 */
export interface UserProfile {
  email: string;
  first_name: string;
  last_name: string;
  phone: string;
  database_name: string;
  tenant_name: string;
  tenant_url: string;
  is_active: boolean;
  createdAt: string;
  updatedAt: string;
}

/**
 * Auth response interface for login endpoint
 */
export interface AuthResponse {
  access_token: string;
  token_type: string;
  expires_in: number;
  user: UserProfile;
  tenant_url?: string;
}

/**
 * Get the authentication token from AsyncStorage
 */
export const getAuthToken = async (): Promise<string | null> => {
  try {
    return await AsyncStorage.getItem(AUTH_TOKEN_KEY);
  } catch (error) {
    console.error('Error getting auth token:', error);
    return null;
  }
};

/**
 * Get the token expiration time from AsyncStorage
 */
export const getTokenExpiration = async (): Promise<number | null> => {
  try {
    const expirationString = await AsyncStorage.getItem(TOKEN_EXPIRATION_KEY);
    return expirationString ? parseInt(expirationString, 10) : null;
  } catch (error) {
    console.error('Error getting token expiration:', error);
    return null;
  }
};

/**
 * Set the authentication token in AsyncStorage
 */
export const setAuthToken = async (
  token: string,
  expiresIn?: number,
): Promise<void> => {
  try {
    await AsyncStorage.setItem(AUTH_TOKEN_KEY, token);

    if (expiresIn) {
      const expirationTime = Date.now() + expiresIn * 1000;
      await AsyncStorage.setItem(
        TOKEN_EXPIRATION_KEY,
        expirationTime.toString(),
      );
      console.log(
        `[AuthService] Token stored with expiration in ${expiresIn}s`,
      );
    }
  } catch (error) {
    console.error('Error setting auth token:', error);
  }
};

/**
 * Remove the authentication token from AsyncStorage
 */
export const removeAuthToken = async (): Promise<void> => {
  try {
    await AsyncStorage.multiRemove([AUTH_TOKEN_KEY, TOKEN_EXPIRATION_KEY]);
  } catch (error) {
    console.error('Error removing auth token:', error);
  }
};

/**
 * Check if the user is authenticated
 */
export const isAuthenticated = async (): Promise<boolean> => {
  const token = await getAuthToken();
  return !!token;
};

/**
 * Get the current user from AsyncStorage
 */
export const getCurrentUser = async (): Promise<UserProfile | null> => {
  try {
    const userString = await AsyncStorage.getItem(USER_KEY);
    if (!userString) return null;
    return JSON.parse(userString);
  } catch (error) {
    console.error('Error getting current user:', error);
    return null;
  }
};

/**
 * Set the current user in AsyncStorage
 */
export const setCurrentUser = async (user: UserProfile): Promise<void> => {
  try {
    await AsyncStorage.setItem(USER_KEY, JSON.stringify(user));
  } catch (error) {
    console.error('Error setting current user:', error);
  }
};

/**
 * Check if the token is expired or about to expire
 */
export const isTokenExpired = async (bufferSeconds = 300): Promise<boolean> => {
  const expiration = await getTokenExpiration();
  if (!expiration) {
    return true;
  }

  const currentTime = Date.now();
  const bufferTime = bufferSeconds * 1000;
  return currentTime + bufferTime >= expiration;
};

/**
 * Login with email and password
 * Uses form-data format like the web app
 */
export const login = async (
  email: string,
  password: string,
): Promise<AuthResponse> => {
  const baseUrl = resolveBaseUrl();
  console.log('[AuthService] Attempting login for:', email);

  // Create form data for the request (same as web app)
  const formData = new FormData();
  formData.append('email', email);
  formData.append('password', password);

  const response = await fetch(`${baseUrl}/auth/login`, {
    method: 'POST',
    body: formData,
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(
      errorData.detail ||
        errorData.message ||
        `Login failed with status: ${response.status}`,
    );
  }

  const responseData: AuthResponse = await response.json();
  console.log('[AuthService] Login successful');

  // Store the token and user data
  await setAuthToken(responseData.access_token, responseData.expires_in);
  await setCurrentUser(responseData.user);

  return responseData;
};

/**
 * Logout and clear all auth data
 */
export const logout = async (): Promise<void> => {
  try {
    await AsyncStorage.multiRemove([
      AUTH_TOKEN_KEY,
      TOKEN_EXPIRATION_KEY,
      USER_KEY,
    ]);
    console.log('[AuthService] Logged out successfully');
  } catch (error) {
    console.error('Error during logout:', error);
  }
};

/**
 * Get a valid token, refreshing if needed
 */
export const getValidToken = async (): Promise<string> => {
  const token = await getAuthToken();
  if (!token) {
    throw new Error('No token available');
  }

  const expired = await isTokenExpired();
  if (expired) {
    // For now, just return the token - refresh logic can be added later
    console.log('[AuthService] Token may be expired');
  }

  return token;
};
