/**
 * API Service for Voice CLI
 * Handles HTTP requests to the backend
 * Mirrors jasmine-cairiqclinical-app/src/services/apiService.ts
 */

import {resolveBaseUrl} from '../config/env';
import {getValidToken, logout} from './authService';

/**
 * Make a GET request to the API
 */
export async function apiGet<T>(
  endpoint: string,
  options?: RequestInit,
): Promise<T> {
  const baseUrl = resolveBaseUrl();
  console.log(`[apiService] GET: ${endpoint}`);

  try {
    const token = await getValidToken();
    const authHeader = {Authorization: `Bearer ${token}`};

    const res = await fetch(`${baseUrl}${endpoint}`, {
      ...options,
      method: 'GET',
      headers: {
        'Content-Type': 'application/json',
        ...authHeader,
        ...(options?.headers || {}),
      },
    });

    if (!res.ok) {
      console.error(`[apiService] GET ${endpoint} failed: ${res.status}`);
      if (res.status === 401 || res.status === 403) {
        console.log('[apiService] Unauthorized, logging out');
        await logout();
      }
      throw new Error(`Request failed with status: ${res.status}`);
    }

    return res.json();
  } catch (error) {
    console.error(`[apiService] GET error for ${endpoint}:`, error);
    throw error;
  }
}

/**
 * Make a POST request to the API
 */
export async function apiPost<T>(
  endpoint: string,
  data: any,
  options?: RequestInit,
): Promise<T> {
  const baseUrl = resolveBaseUrl();
  console.log(`[apiService] POST: ${endpoint}`);

  try {
    const token = await getValidToken();
    const authHeader = {Authorization: `Bearer ${token}`};

    const res = await fetch(`${baseUrl}${endpoint}`, {
      ...options,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...authHeader,
        ...(options?.headers || {}),
      },
      body: JSON.stringify(data),
    });

    if (!res.ok) {
      console.error(`[apiService] POST ${endpoint} failed: ${res.status}`);
      if (res.status === 401 || res.status === 403) {
        console.log('[apiService] Unauthorized, logging out');
        await logout();
      }
      throw new Error(`Request failed with status: ${res.status}`);
    }

    return res.json();
  } catch (error) {
    console.error(`[apiService] POST error for ${endpoint}:`, error);
    throw error;
  }
}
