/**
 * Environment configuration for Voice CLI app
 * Uses the same backend as jasmine-cairiqclinical-app
 */

export const ENV_CONFIG = {
  // API Base URL - same as web app
  API_BASE_URL: 'https://api.dev.cairiq.ai',
  
  // For local development, uncomment:
  // API_BASE_URL: 'http://192.168.10.60:8000',
  
  // App info
  APP_NAME: 'Voice-cli',
  APP_VERSION: '1.0.0',
};

export const resolveBaseUrl = (): string => {
  return ENV_CONFIG.API_BASE_URL;
};
