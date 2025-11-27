/**
 * Audio Service for Voice CLI
 * Manages audio recording and playback for Deepgram voice agent
 */

import {NativeModules, NativeEventEmitter, Platform} from 'react-native';
import {AUDIO_CONFIG, base64ToArrayBuffer, arrayBufferToBase64} from '../utils/audioUtils';

// LiveAudioStream module
let LiveAudioStream: any = null;
let audioStreamEmitter: NativeEventEmitter | null = null;

// Try to load the native module
try {
  LiveAudioStream = NativeModules.LiveAudioStream;
  if (LiveAudioStream) {
    audioStreamEmitter = new NativeEventEmitter(LiveAudioStream);
  }
} catch (e) {
  console.warn('[AudioService] LiveAudioStream not available:', e);
}

// Audio playback state
let audioQueue: ArrayBuffer[] = [];
let isPlaying = false;
let playbackTimeout: NodeJS.Timeout | null = null;

// Callbacks
type AudioDataCallback = (data: ArrayBuffer) => void;
type AudioErrorCallback = (error: Error) => void;

let onAudioDataCallback: AudioDataCallback | null = null;
let onAudioErrorCallback: AudioErrorCallback | null = null;
let audioSubscription: any = null;

/**
 * Initialize audio recording
 */
export const initAudioRecording = (): boolean => {
  if (!LiveAudioStream) {
    console.error('[AudioService] LiveAudioStream module not available');
    return false;
  }

  try {
    LiveAudioStream.init({
      sampleRate: 44100, // Native sample rate, will downsample to 16000
      channels: 1,
      bitsPerSample: 16,
      audioSource: Platform.OS === 'android' ? 6 : undefined, // VOICE_RECOGNITION
      bufferSize: 4096,
    });
    console.log('[AudioService] Audio recording initialized');
    return true;
  } catch (error) {
    console.error('[AudioService] Failed to initialize audio:', error);
    return false;
  }
};

/**
 * Start audio recording and streaming
 */
export const startRecording = (
  onAudioData: AudioDataCallback,
  onError?: AudioErrorCallback,
): boolean => {
  if (!LiveAudioStream || !audioStreamEmitter) {
    console.error('[AudioService] Audio stream not available');
    onError?.(new Error('Audio stream not available'));
    return false;
  }

  onAudioDataCallback = onAudioData;
  onAudioErrorCallback = onError || null;

  try {
    // Remove any existing subscription
    if (audioSubscription) {
      audioSubscription.remove();
    }

    // Subscribe to audio data events
    audioSubscription = audioStreamEmitter.addListener('data', (base64Data: string) => {
      try {
        // Convert base64 to ArrayBuffer
        const rawBuffer = base64ToArrayBuffer(base64Data);
        
        // Convert to Int16Array (PCM 16-bit)
        const int16Array = new Int16Array(rawBuffer);
        
        // Convert to Float32 for processing
        const float32Array = new Float32Array(int16Array.length);
        for (let i = 0; i < int16Array.length; i++) {
          float32Array[i] = int16Array[i] / 32768.0;
        }
        
        // Downsample from 44100 to 16000
        const inputSampleRate = 44100;
        const outputSampleRate = 16000;
        const sampleRateRatio = inputSampleRate / outputSampleRate;
        const newLength = Math.round(float32Array.length / sampleRateRatio);
        const downsampled = new Float32Array(newLength);
        
        let offsetResult = 0;
        let offsetBuffer = 0;
        while (offsetResult < downsampled.length) {
          const nextOffsetBuffer = Math.round((offsetResult + 1) * sampleRateRatio);
          let accum = 0;
          let count = 0;
          for (let i = offsetBuffer; i < nextOffsetBuffer && i < float32Array.length; i++) {
            accum += float32Array[i];
            count++;
          }
          downsampled[offsetResult] = accum / count;
          offsetResult++;
          offsetBuffer = nextOffsetBuffer;
        }
        
        // Convert back to Int16 for transmission
        const outputInt16 = new Int16Array(downsampled.length);
        for (let i = 0; i < downsampled.length; i++) {
          const s = Math.max(-1, Math.min(1, downsampled[i]));
          outputInt16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
        }
        
        // Send to callback
        if (onAudioDataCallback) {
          onAudioDataCallback(outputInt16.buffer);
        }
      } catch (error) {
        console.error('[AudioService] Error processing audio data:', error);
        onAudioErrorCallback?.(error as Error);
      }
    });

    // Start recording
    LiveAudioStream.start();
    console.log('[AudioService] Recording started');
    return true;
  } catch (error) {
    console.error('[AudioService] Failed to start recording:', error);
    onError?.(error as Error);
    return false;
  }
};

/**
 * Stop audio recording
 */
export const stopRecording = (): void => {
  try {
    if (LiveAudioStream) {
      LiveAudioStream.stop();
    }
    if (audioSubscription) {
      audioSubscription.remove();
      audioSubscription = null;
    }
    onAudioDataCallback = null;
    onAudioErrorCallback = null;
    console.log('[AudioService] Recording stopped');
  } catch (error) {
    console.error('[AudioService] Error stopping recording:', error);
  }
};

/**
 * Queue audio for playback
 * Receives Int16 PCM data at 24000 Hz from Deepgram
 */
export const queueAudioForPlayback = (audioData: ArrayBuffer): void => {
  audioQueue.push(audioData);
  
  // Start playback if not already playing
  if (!isPlaying) {
    playNextAudio();
  }
};

/**
 * Play next audio in queue
 * Note: For production, you would use react-native-sound or expo-av
 * This is a placeholder that simulates playback timing
 */
const playNextAudio = (): void => {
  if (audioQueue.length === 0) {
    isPlaying = false;
    return;
  }

  isPlaying = true;
  const audioData = audioQueue.shift();
  
  if (!audioData) {
    isPlaying = false;
    return;
  }

  // Calculate playback duration based on audio length
  // 24000 Hz, 16-bit mono = 48000 bytes per second
  const bytesPerSecond = 24000 * 2; // 16-bit = 2 bytes per sample
  const durationMs = (audioData.byteLength / bytesPerSecond) * 1000;

  // For actual playback, you would use:
  // - react-native-sound
  // - expo-av
  // - react-native-audio-api
  // Here we simulate the timing
  
  console.log(`[AudioService] Playing audio chunk: ${audioData.byteLength} bytes, ~${durationMs.toFixed(0)}ms`);
  
  playbackTimeout = setTimeout(() => {
    playNextAudio();
  }, durationMs);
};

/**
 * Clear audio playback queue
 */
export const clearAudioQueue = (): void => {
  audioQueue = [];
  isPlaying = false;
  if (playbackTimeout) {
    clearTimeout(playbackTimeout);
    playbackTimeout = null;
  }
  console.log('[AudioService] Audio queue cleared');
};

/**
 * Check if audio is currently playing
 */
export const isAudioPlaying = (): boolean => {
  return isPlaying;
};

/**
 * Get audio queue length
 */
export const getAudioQueueLength = (): number => {
  return audioQueue.length;
};

/**
 * Cleanup audio resources
 */
export const cleanup = (): void => {
  stopRecording();
  clearAudioQueue();
  console.log('[AudioService] Audio service cleaned up');
};

export default {
  initAudioRecording,
  startRecording,
  stopRecording,
  queueAudioForPlayback,
  clearAudioQueue,
  isAudioPlaying,
  getAudioQueueLength,
  cleanup,
};
