/**
 * Deepgram Utilities for Voice CLI
 * Handles WebSocket communication with Deepgram voice agent
 * Mirrors jasmine-cairiqclinical-app/src/utils/deepgramUtils.ts
 */

import {resolveBaseUrl} from '../config/env';
import {getAuthToken as getUserAuthToken} from '../services/authService';

/**
 * Get Deepgram authentication token from backend
 */
export const getDeepgramAuthToken = async (): Promise<string> => {
  const baseUrl = resolveBaseUrl();
  const token = await getUserAuthToken();

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  console.log('[Deepgram] Requesting JWT token from backend...');
  const response = await fetch(`${baseUrl}/api/deepgram/authenticate`, {
    method: 'GET',
    headers,
  });

  if (!response.ok) {
    const errorText = await response.text();
    console.error(`[Deepgram] Backend response: ${response.status} - ${errorText}`);
    throw new Error(`Failed to get Deepgram token: ${response.status}`);
  }

  const result = await response.json();
  const authToken = result.access_token || result.key;

  if (!authToken) {
    throw new Error('No token received from backend');
  }

  console.log('[Deepgram] Successfully obtained JWT token');
  return authToken;
};

/**
 * Convert Float32Array to Int16Array buffer for audio transmission
 */
export const convertFloat32ToInt16 = (float32Array: Float32Array): ArrayBuffer => {
  const int16Array = new Int16Array(float32Array.length);
  for (let i = 0; i < float32Array.length; i++) {
    const s = Math.max(-1, Math.min(1, float32Array[i]));
    int16Array[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  return int16Array.buffer;
};

/**
 * Downsample audio buffer from input sample rate to output sample rate
 */
export const downsample = (
  buffer: Float32Array,
  inputSampleRate: number,
  outputSampleRate: number,
): Float32Array => {
  if (outputSampleRate === inputSampleRate) {
    return buffer;
  }
  if (outputSampleRate > inputSampleRate) {
    throw new Error('downsampling rate must be less than original sample rate');
  }
  const sampleRateRatio = inputSampleRate / outputSampleRate;
  const newLength = Math.round(buffer.length / sampleRateRatio);
  const result = new Float32Array(newLength);
  let offsetResult = 0;
  let offsetBuffer = 0;
  while (offsetResult < result.length) {
    const nextOffsetBuffer = Math.round((offsetResult + 1) * sampleRateRatio);
    let accum = 0;
    let count = 0;
    for (let i = offsetBuffer; i < nextOffsetBuffer && i < buffer.length; i++) {
      accum += buffer[i];
      count++;
    }
    result[offsetResult] = accum / count;
    offsetResult++;
    offsetBuffer = nextOffsetBuffer;
  }
  return result;
};

/**
 * Send a JSON message over WebSocket
 */
export const sendSocketMessage = (socket: WebSocket, message: DGMessage): void => {
  if (socket.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify(message));
  }
};

/**
 * Create a keep-alive message sender
 */
export const sendKeepAliveMessage = (socket: WebSocket) => (): void => {
  sendSocketMessage(socket, {type: 'KeepAlive'});
};

/**
 * Build WebSocket URL for Deepgram agent
 */
export const buildDeepgramWsUrl = (token: string): string => {
  const baseUrl = resolveBaseUrl();
  const wsBaseUrl = baseUrl.replace('http://', 'ws://').replace('https://', 'wss://');
  return `${wsBaseUrl}/ws/deepgram/agent?token=${token}`;
};

// Type definitions for Deepgram messages
export interface AudioConfig {
  input: {
    encoding: string;
    sample_rate: number;
  };
  output: {
    encoding: string;
    sample_rate: number;
    container?: string;
  };
}

export interface AgentConfig {
  listen: {provider: {type: 'deepgram'; model: string}};
  think: {
    provider: {type: string; model: string};
    prompt: string;
    functions?: LlmFunction[];
  };
  speak: SpeakConfig;
  greeting?: string;
}

export interface SpeakConfig {
  provider: {type: 'deepgram'; model: string};
}

export interface StsConfig {
  type: 'Settings';
  audio: AudioConfig;
  agent: AgentConfig;
  language?: string;
  experimental?: boolean;
}

export interface LlmFunction {
  name: string;
  description: string;
  parameters: LlmParameterObject | Record<string, never>;
  endpoint: {
    url: string;
    headers: Record<string, string>;
    method: string;
  };
}

export type LlmParameter = LlmParameterScalar | LlmParameterObject;

export interface LlmParameterBase {
  type: string;
  description?: string;
}

export interface LlmParameterObject extends LlmParameterBase {
  type: 'object';
  properties: Record<string, LlmParameter>;
  required?: string[];
}

export interface LlmParameterScalar extends LlmParameterBase {
  type: 'string' | 'integer';
}

export type DGMessage =
  | {type: 'Settings'; audio: AudioConfig; agent: AgentConfig}
  | {type: 'UpdatePrompt'; prompt: string}
  | {type: 'UpdateSpeak'; speak: SpeakConfig}
  | {type: 'KeepAlive'}
  | {type: 'StartRecording'};
