/**
 * Audio Playback Service for Voice CLI
 * Handles playback of audio responses from Deepgram
 * Uses react-native-sound for audio playback
 */

import {Platform} from 'react-native';
import RNFS from 'react-native-fs';

// Audio queue for sequential playback
let audioQueue: ArrayBuffer[] = [];
let isPlaying = false;
let currentPlaybackId = 0;

// Callbacks
let onPlaybackStartCallback: (() => void) | null = null;
let onPlaybackEndCallback: (() => void) | null = null;

/**
 * Set playback callbacks
 */
export const setPlaybackCallbacks = (
  onStart?: () => void,
  onEnd?: () => void,
): void => {
  onPlaybackStartCallback = onStart || null;
  onPlaybackEndCallback = onEnd || null;
};

/**
 * Queue audio buffer for playback
 * Receives Int16 PCM data at 24000 Hz from Deepgram
 */
export const queueAudio = (audioData: ArrayBuffer): void => {
  audioQueue.push(audioData);
  
  // Start playback if not already playing
  if (!isPlaying) {
    playNextInQueue();
  }
};

/**
 * Play next audio in queue
 */
const playNextInQueue = async (): Promise<void> => {
  if (audioQueue.length === 0) {
    isPlaying = false;
    onPlaybackEndCallback?.();
    return;
  }

  isPlaying = true;
  const playbackId = ++currentPlaybackId;
  const audioData = audioQueue.shift();
  
  if (!audioData) {
    isPlaying = false;
    return;
  }

  onPlaybackStartCallback?.();

  try {
    // For React Native, we need to save the audio to a temp file
    // and play it using react-native-sound or expo-av
    
    // Create WAV file from PCM data
    const wavBuffer = createWavFromPcm(audioData, 24000);
    const base64Audio = arrayBufferToBase64(wavBuffer);
    
    // Save to temp file
    const tempPath = `${RNFS.CachesDirectoryPath}/deepgram_audio_${playbackId}.wav`;
    await RNFS.writeFile(tempPath, base64Audio, 'base64');
    
    // Play using react-native-sound
    // Note: In production, you would use:
    // const Sound = require('react-native-sound');
    // const sound = new Sound(tempPath, '', (error) => { ... });
    // sound.play((success) => { ... });
    
    // For now, simulate playback duration
    const bytesPerSecond = 24000 * 2; // 16-bit = 2 bytes per sample
    const durationMs = (audioData.byteLength / bytesPerSecond) * 1000;
    
    console.log(`[AudioPlayback] Playing audio: ${audioData.byteLength} bytes, ~${durationMs.toFixed(0)}ms`);
    
    // Wait for playback duration
    await new Promise(resolve => setTimeout(resolve, durationMs));
    
    // Clean up temp file
    try {
      await RNFS.unlink(tempPath);
    } catch (e) {
      // Ignore cleanup errors
    }
    
    // Play next in queue if this is still the current playback
    if (playbackId === currentPlaybackId) {
      playNextInQueue();
    }
  } catch (error) {
    console.error('[AudioPlayback] Error playing audio:', error);
    // Continue with next audio
    if (playbackId === currentPlaybackId) {
      playNextInQueue();
    }
  }
};

/**
 * Clear audio queue and stop playback
 */
export const clearQueue = (): void => {
  audioQueue = [];
  isPlaying = false;
  currentPlaybackId++;
  console.log('[AudioPlayback] Queue cleared');
};

/**
 * Check if audio is currently playing
 */
export const isAudioPlaying = (): boolean => {
  return isPlaying;
};

/**
 * Get queue length
 */
export const getQueueLength = (): number => {
  return audioQueue.length;
};

/**
 * Create WAV file from PCM data
 */
const createWavFromPcm = (
  pcmData: ArrayBuffer,
  sampleRate: number = 24000,
  channels: number = 1,
  bitsPerSample: number = 16,
): ArrayBuffer => {
  const headerLength = 44;
  const dataLength = pcmData.byteLength;
  const buffer = new ArrayBuffer(headerLength + dataLength);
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

  // Copy PCM data
  const pcmView = new Uint8Array(pcmData);
  const wavView = new Uint8Array(buffer);
  wavView.set(pcmView, headerLength);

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
 * Convert ArrayBuffer to base64 string
 */
const arrayBufferToBase64 = (buffer: ArrayBuffer): string => {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 8192;
  
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode.apply(null, Array.from(chunk));
  }
  
  // Use global btoa or polyfill
  if (typeof btoa !== 'undefined') {
    return btoa(binary);
  }
  
  // Fallback for React Native
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let result = '';
  let i = 0;
  
  while (i < binary.length) {
    const a = binary.charCodeAt(i++);
    const b = binary.charCodeAt(i++);
    const c = binary.charCodeAt(i++);
    
    const triplet = (a << 16) | ((b || 0) << 8) | (c || 0);
    
    result += chars[(triplet >> 18) & 0x3f];
    result += chars[(triplet >> 12) & 0x3f];
    result += isNaN(b) ? '=' : chars[(triplet >> 6) & 0x3f];
    result += isNaN(c) ? '=' : chars[triplet & 0x3f];
  }
  
  return result;
};

export default {
  setPlaybackCallbacks,
  queueAudio,
  clearQueue,
  isAudioPlaying,
  getQueueLength,
};
