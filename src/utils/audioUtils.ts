/**
 * Audio Utilities for Voice CLI
 * Handles audio recording, playback, and buffer management
 * Mirrors jasmine-cairiqclinical-app/src/utils/audioUtils.ts for React Native
 */

import {NativeModules, NativeEventEmitter, Platform} from 'react-native';

// Types for audio handling
export interface AudioChunk {
  data: string; // Base64 encoded audio data
  size: number;
}

// Audio configuration matching Deepgram requirements
export const AUDIO_CONFIG = {
  sampleRate: 16000, // Input sample rate for Deepgram
  outputSampleRate: 24000, // Output sample rate from Deepgram
  channels: 1,
  bitsPerSample: 16,
  audioSource: 6, // VOICE_RECOGNITION for Android
  bufferSize: 4096,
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
 * Convert Int16 PCM data to Float32 for processing
 */
export const convertInt16ToFloat32 = (int16Array: Int16Array): Float32Array => {
  const float32Array = new Float32Array(int16Array.length);
  for (let i = 0; i < int16Array.length; i++) {
    float32Array[i] = int16Array[i] / 32768.0;
  }
  return float32Array;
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
 * Convert base64 string to ArrayBuffer
 */
export const base64ToArrayBuffer = (base64: string): ArrayBuffer => {
  // For React Native, we need to decode base64 manually
  const binaryString = atob(base64);
  const bytes = new Uint8Array(binaryString.length);
  for (let i = 0; i < binaryString.length; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes.buffer;
};

/**
 * Convert ArrayBuffer to base64 string
 */
export const arrayBufferToBase64 = (buffer: ArrayBuffer): string => {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
};

/**
 * Process raw audio data from microphone for WebSocket transmission
 * Input: Base64 encoded PCM data from react-native-live-audio-stream
 * Output: ArrayBuffer ready to send to Deepgram
 */
export const processAudioForTransmission = (
  base64Data: string,
  inputSampleRate: number = 44100,
  outputSampleRate: number = 16000,
): ArrayBuffer => {
  // Decode base64 to ArrayBuffer
  const rawBuffer = base64ToArrayBuffer(base64Data);
  
  // Convert to Int16Array (PCM 16-bit)
  const int16Array = new Int16Array(rawBuffer);
  
  // Convert to Float32 for processing
  const float32Array = convertInt16ToFloat32(int16Array);
  
  // Downsample if needed
  const downsampled = downsample(float32Array, inputSampleRate, outputSampleRate);
  
  // Convert back to Int16 for transmission
  return convertFloat32ToInt16(downsampled);
};

/**
 * Audio buffer queue for smooth playback
 */
export class AudioBufferQueue {
  private queue: ArrayBuffer[] = [];
  private isPlaying: boolean = false;
  private onPlaybackComplete?: () => void;

  constructor(onComplete?: () => void) {
    this.onPlaybackComplete = onComplete;
  }

  /**
   * Add audio buffer to queue
   */
  enqueue(buffer: ArrayBuffer): void {
    this.queue.push(buffer);
  }

  /**
   * Get next buffer from queue
   */
  dequeue(): ArrayBuffer | undefined {
    return this.queue.shift();
  }

  /**
   * Clear all buffers
   */
  clear(): void {
    this.queue = [];
    this.isPlaying = false;
  }

  /**
   * Check if queue has buffers
   */
  hasBuffers(): boolean {
    return this.queue.length > 0;
  }

  /**
   * Get queue length
   */
  get length(): number {
    return this.queue.length;
  }

  /**
   * Set playing state
   */
  setPlaying(playing: boolean): void {
    this.isPlaying = playing;
    if (!playing && this.onPlaybackComplete) {
      this.onPlaybackComplete();
    }
  }

  /**
   * Check if currently playing
   */
  get playing(): boolean {
    return this.isPlaying;
  }
}

/**
 * Create WAV header for PCM audio data
 * Required for some audio players that expect WAV format
 */
export const createWavHeader = (
  dataLength: number,
  sampleRate: number = 24000,
  channels: number = 1,
  bitsPerSample: number = 16,
): ArrayBuffer => {
  const headerLength = 44;
  const buffer = new ArrayBuffer(headerLength);
  const view = new DataView(buffer);

  // RIFF header
  writeString(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataLength, true);
  writeString(view, 8, 'WAVE');

  // fmt sub-chunk
  writeString(view, 12, 'fmt ');
  view.setUint32(16, 16, true); // Sub-chunk size
  view.setUint16(20, 1, true); // Audio format (PCM)
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * channels * (bitsPerSample / 8), true); // Byte rate
  view.setUint16(32, channels * (bitsPerSample / 8), true); // Block align
  view.setUint16(34, bitsPerSample, true);

  // data sub-chunk
  writeString(view, 36, 'data');
  view.setUint32(40, dataLength, true);

  return buffer;
};

/**
 * Helper to write string to DataView
 */
const writeString = (view: DataView, offset: number, str: string): void => {
  for (let i = 0; i < str.length; i++) {
    view.setUint8(offset + i, str.charCodeAt(i));
  }
};

/**
 * Combine WAV header with PCM data
 */
export const createWavBuffer = (
  pcmData: ArrayBuffer,
  sampleRate: number = 24000,
): ArrayBuffer => {
  const header = createWavHeader(pcmData.byteLength, sampleRate);
  const combined = new Uint8Array(header.byteLength + pcmData.byteLength);
  combined.set(new Uint8Array(header), 0);
  combined.set(new Uint8Array(pcmData), header.byteLength);
  return combined.buffer;
};

export default {
  AUDIO_CONFIG,
  convertFloat32ToInt16,
  convertInt16ToFloat32,
  downsample,
  base64ToArrayBuffer,
  arrayBufferToBase64,
  processAudioForTransmission,
  AudioBufferQueue,
  createWavHeader,
  createWavBuffer,
};
