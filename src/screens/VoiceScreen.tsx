/**
 * Voice Screen for Voice CLI
 * Deepgram voice agent with WebSocket connection
 * Full audio input/output implementation matching web app
 */

import React, {useState, useEffect, useRef, useCallback} from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Alert,
  PermissionsAndroid,
  Platform,
  ScrollView,
} from 'react-native';
import {
  getDeepgramAuthToken,
  sendSocketMessage,
  sendKeepAliveMessage,
  buildDeepgramWsUrl,
} from '../utils/deepgramUtils';
import {stsConfig} from '../utils/deepgramConstants';
import {logout} from '../services/authService';
import {
  initAudioRecording,
  startRecording as startAudioRecording,
  stopRecording as stopAudioRecording,
  queueAudioForPlayback,
  clearAudioQueue,
  cleanup as cleanupAudio,
} from '../services/audioService';

interface VoiceScreenProps {
  onLogout: () => void;
}

interface ConversationMessage {
  role: string;
  content: string;
  timestamp: Date;
}

const VoiceScreen: React.FC<VoiceScreenProps> = ({onLogout}) => {
  // UI state
  const [transcript, setTranscript] = useState('Connecting to voice assistant...');
  const [wsConnected, setWsConnected] = useState(false);
  const [isDeepgramReady, setIsDeepgramReady] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [hasUserStarted, setHasUserStarted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conversationData, setConversationData] = useState<ConversationMessage[]>([]);

  // Refs
  const wsRef = useRef<WebSocket | null>(null);
  const keepAliveIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const isDeepgramReadyRef = useRef<boolean>(false);
  const isRecordingRef = useRef<boolean>(false);

  // Request microphone permission (Android)
  const requestMicrophonePermission = async (): Promise<boolean> => {
    if (Platform.OS === 'android') {
      try {
        const granted = await PermissionsAndroid.request(
          PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
          {
            title: 'Microphone Permission',
            message: 'Voice CLI needs access to your microphone for voice chat.',
            buttonNeutral: 'Ask Me Later',
            buttonNegative: 'Cancel',
            buttonPositive: 'OK',
          },
        );
        return granted === PermissionsAndroid.RESULTS.GRANTED;
      } catch (err) {
        console.error('Permission error:', err);
        return false;
      }
    }
    return true; // iOS handles permissions differently
  };

  // Handle WebSocket messages (both text and binary audio)
  const handleWebSocketMessage = useCallback((event: WebSocketMessageEvent) => {
    if (!event.data) return;
    // Check if this is binary audio data
    if (event.data instanceof ArrayBuffer) {
      // Audio data from Deepgram - queue for playback
      queueAudioForPlayback(event.data);
      return;
    }

    // Handle text messages
    try {
      const data = JSON.parse(event.data);

      if (data.type === 'ConversationText') {
        if (data.role === 'user') {
          setTranscript(`You: ${data.content}`);
          setConversationData((prev: ConversationMessage[]) => [
            ...prev,
            {role: 'user', content: data.content, timestamp: new Date()},
          ]);
        } else if (data.role === 'assistant') {
          // Check if this is the greeting
          const isGreeting = data.content.toLowerCase().includes('jasmine') || 
                            data.content.toLowerCase().includes('hello') ||
                            data.content.toLowerCase().includes('hi');
          
          if (isGreeting || hasUserStarted || isRecordingRef.current) {
            setTranscript(`Assistant: ${data.content}`);
          }
          setConversationData((prev: ConversationMessage[]) => [
            ...prev,
            {role: 'assistant', content: data.content, timestamp: new Date()},
          ]);
        }
      } else if (data.type === 'SettingsApplied') {
        setIsDeepgramReady(true);
        isDeepgramReadyRef.current = true;
        setTranscript('Voice assistant ready. Tap the microphone to start.');
        // Initialize audio recording
        initAudioRecording();
      } else if (data.type === 'UserStartedSpeaking') {
        console.log('[Voice] User started speaking');
        // Clear audio buffer when user interrupts
        clearAudioQueue();
        setIsSpeaking(false);
      } else if (data.type === 'AgentStartedSpeaking') {
        console.log('[Voice] Agent started speaking');
        setIsSpeaking(true);
      } else if (data.type === 'AgentAudioDone') {
        console.log('[Voice] Agent finished speaking');
        setIsSpeaking(false);
      } else if (data.type === 'Error') {
        console.error('[Voice] Error from server:', data.message);
        setError(data.message || 'An error occurred');
      }
    } catch (e) {
      // May be binary data that wasn't caught above
      console.log('[Voice] Received non-JSON message');
    }
  }, [hasUserStarted]);

  // Connect to Deepgram
  const connectToDeepgram = useCallback(async () => {
    try {
      setTranscript('Connecting to voice service...');

      // Get JWT token for proxy authentication
      let token: string;
      try {
        token = await getDeepgramAuthToken();
        console.log('[Voice] Got JWT token for proxy authentication');
      } catch (err) {
        console.error('[Voice] Failed to get auth token:', err);
        setError('Authentication failed. Please login again.');
        await logout();
        onLogout();
        return;
      }

      // Build WebSocket URL
      const wsUrl = buildDeepgramWsUrl(token);
      console.log('[Voice] Connecting to Deepgram...');

      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      // Connection timeout
      const connectionTimeout = setTimeout(() => {
        if (ws.readyState !== WebSocket.OPEN) {
          console.error('[Voice] Connection timeout');
          ws.close();
          setError('Connection timeout. Please try again.');
          setTranscript('Connection failed. Please try again.');
        }
      }, 30000);

      ws.onopen = () => {
        clearTimeout(connectionTimeout);
        setWsConnected(true);
        setTranscript('Voice assistant connected. Tap the microphone to start.');
        console.log('[Voice] WebSocket connected');

        // Send settings to initialize Deepgram
        sendSocketMessage(ws, stsConfig);

        // Set up keep-alive
        keepAliveIntervalRef.current = setInterval(
          sendKeepAliveMessage(ws),
          10000,
        );
      };

      ws.onmessage = handleWebSocketMessage;

      ws.onerror = (err) => {
        console.error('[Voice] WebSocket error:', err);
        setError('Connection error occurred.');
        setIsRecording(false);
      };

      ws.onclose = (event) => {
        console.warn('[Voice] WebSocket closed:', event.code, event.reason);
        setWsConnected(false);
        setIsDeepgramReady(false);
        setIsRecording(false);

        if (keepAliveIntervalRef.current) {
          clearInterval(keepAliveIntervalRef.current);
          keepAliveIntervalRef.current = null;
        }

        if (event.code === 1000) {
          setTranscript('Disconnected. Tap microphone to reconnect.');
        } else if (event.code === 1006) {
          setTranscript('Connection lost. Reconnecting...');
          // Auto-reconnect
          setTimeout(() => {
            if (!wsRef.current) {
              connectToDeepgram();
            }
          }, 2000);
        }
      };
    } catch (err) {
      console.error('[Voice] Failed to connect:', err);
      setError('Failed to connect to voice service');
    }
  }, [handleWebSocketMessage, onLogout]);

  // Send audio data to WebSocket
  const sendAudioToWebSocket = useCallback((audioData: ArrayBuffer) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(audioData);
    }
  }, []);

  // Start recording
  const startRecording = async () => {
    if (!wsConnected) {
      setError('Voice assistant not connected. Please wait...');
      return;
    }

    if (!isDeepgramReadyRef.current) {
      setError('Voice assistant is initializing. Please wait...');
      return;
    }

    // Request microphone permission
    const hasPermission = await requestMicrophonePermission();
    if (!hasPermission) {
      Alert.alert(
        'Permission Required',
        'Microphone permission is required for voice chat.',
      );
      return;
    }

    // Mark that user has started interaction
    if (!hasUserStarted) {
      setHasUserStarted(true);
    }

    setIsRecording(true);
    isRecordingRef.current = true;
    setTranscript('Listening... Speak now.');

    // Send StartRecording message to trigger greeting
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({type: 'StartRecording'}));
      console.log('[Voice] Sent StartRecording message');
    }

    // Start audio recording and stream to WebSocket
    const started = startAudioRecording(
      (audioData: ArrayBuffer) => {
        // Send audio data to WebSocket
        sendAudioToWebSocket(audioData);
      },
      (error: Error) => {
        console.error('[Voice] Audio recording error:', error);
        setError('Microphone error: ' + error.message);
        setIsRecording(false);
        isRecordingRef.current = false;
      },
    );

    if (!started) {
      setError('Failed to start microphone. Please check permissions.');
      setIsRecording(false);
      isRecordingRef.current = false;
    }
  };

  // Stop recording
  const stopRecording = () => {
    // Stop audio recording
    stopAudioRecording();
    
    setIsRecording(false);
    isRecordingRef.current = false;
    setTranscript('Tap the microphone to speak again.');
    console.log('[Voice] Stopped recording');
  };

  // Handle logout
  const handleLogout = async () => {
    Alert.alert('Logout', 'Are you sure you want to logout?', [
      {text: 'Cancel', style: 'cancel'},
      {
        text: 'Logout',
        style: 'destructive',
        onPress: async () => {
          // Stop recording and cleanup audio
          stopAudioRecording();
          clearAudioQueue();
          cleanupAudio();
          
          // Close WebSocket
          if (wsRef.current) {
            wsRef.current.close(1000, 'User logout');
            wsRef.current = null;
          }
          if (keepAliveIntervalRef.current) {
            clearInterval(keepAliveIntervalRef.current);
          }
          await logout();
          onLogout();
        },
      },
    ]);
  };

  // Connect on mount
  useEffect(() => {
    connectToDeepgram();

    return () => {
      // Cleanup on unmount
      stopAudioRecording();
      clearAudioQueue();
      cleanupAudio();
      
      if (wsRef.current) {
        wsRef.current.close(1000, 'Component unmounting');
        wsRef.current = null;
      }
      if (keepAliveIntervalRef.current) {
        clearInterval(keepAliveIntervalRef.current);
      }
    };
  }, [connectToDeepgram]);

  return (
    <View style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <View style={styles.iconContainer}>
            <Text style={styles.iconText}>🎙️</Text>
          </View>
          <View>
            <Text style={styles.title}>Voice CLI</Text>
            <View style={styles.statusRow}>
              <View
                style={[
                  styles.statusDot,
                  {
                    backgroundColor: isDeepgramReady
                      ? '#4caf50'
                      : wsConnected
                      ? '#ff9800'
                      : '#f44336',
                  },
                ]}
              />
              <Text style={styles.statusText}>
                {isDeepgramReady
                  ? 'Ready'
                  : wsConnected
                  ? 'Initializing...'
                  : 'Not connected'}
              </Text>
            </View>
          </View>
        </View>

        <TouchableOpacity onPress={handleLogout} style={styles.logoutButton}>
          <Text style={styles.logoutText}>Logout</Text>
        </TouchableOpacity>
      </View>

      {/* Error message */}
      {error && (
        <View style={styles.errorContainer}>
          <Text style={styles.errorText}>{error}</Text>
          <TouchableOpacity onPress={() => setError(null)}>
            <Text style={styles.dismissText}>Dismiss</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Speaking indicator */}
      {isSpeaking && (
        <View style={styles.speakingIndicator}>
          <Text style={styles.speakingIcon}>🔊</Text>
          <Text style={styles.speakingText}>Assistant is speaking...</Text>
        </View>
      )}

      {/* Main mic button */}
      <View style={styles.micContainer}>
        <TouchableOpacity
          style={[
            styles.micButton,
            isRecording && styles.micButtonRecording,
            isSpeaking && styles.micButtonSpeaking,
            (!wsConnected || !isDeepgramReady) && styles.micButtonDisabled,
          ]}
          onPress={isRecording ? stopRecording : startRecording}
          disabled={!wsConnected || !isDeepgramReady}>
          {!wsConnected ? (
            <ActivityIndicator size="large" color="#fff" />
          ) : isSpeaking ? (
            <Text style={styles.micIcon}>🔊</Text>
          ) : (
            <Text style={styles.micIcon}>{isRecording ? '⏹️' : '🎤'}</Text>
          )}
        </TouchableOpacity>
        <Text style={styles.micHint}>
          {isSpeaking 
            ? 'Assistant speaking...' 
            : isRecording 
              ? 'Listening... Tap to stop' 
              : 'Tap to speak'}
        </Text>
      </View>

      {/* Live Transcript */}
      <View style={styles.transcriptContainer}>
        <View style={styles.transcriptHeader}>
          <Text style={styles.transcriptLabel}>Live Transcript</Text>
          {isRecording && (
            <View style={styles.recordingBadge}>
              <View style={styles.recordingDot} />
              <Text style={styles.recordingText}>REC</Text>
            </View>
          )}
        </View>
        <ScrollView style={styles.transcriptScroll}>
          <Text style={styles.transcriptText}>{transcript}</Text>
        </ScrollView>
      </View>

      {/* Connection status badge */}
      <View style={styles.statusBadge}>
        <View
          style={[
            styles.statusBadgeDot,
            {backgroundColor: wsConnected ? '#28a745' : '#9ca3af'},
          ]}
        />
        <Text style={styles.statusBadgeText}>
          {wsConnected ? 'LIVE' : 'OFFLINE'}
        </Text>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f8f9fa',
    padding: 16,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 24,
    paddingTop: Platform.OS === 'ios' ? 44 : 16,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  iconContainer: {
    width: 48,
    height: 48,
    borderRadius: 12,
    backgroundColor: '#007AFF',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  iconText: {
    fontSize: 24,
  },
  title: {
    fontSize: 20,
    fontWeight: '700',
    color: '#343a40',
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4,
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginRight: 6,
  },
  statusText: {
    fontSize: 12,
    color: '#6c757d',
  },
  logoutButton: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: '#f8f9fa',
    borderWidth: 1,
    borderColor: '#dee2e6',
  },
  logoutText: {
    color: '#dc3545',
    fontWeight: '600',
  },
  errorContainer: {
    backgroundColor: '#ffebee',
    padding: 12,
    borderRadius: 8,
    marginBottom: 16,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderLeftWidth: 4,
    borderLeftColor: '#f44336',
  },
  errorText: {
    color: '#c62828',
    flex: 1,
  },
  dismissText: {
    color: '#007AFF',
    fontWeight: '600',
    marginLeft: 12,
  },
  micContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  micButton: {
    width: 120,
    height: 120,
    borderRadius: 60,
    backgroundColor: '#007AFF',
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#007AFF',
    shadowOffset: {width: 0, height: 8},
    shadowOpacity: 0.3,
    shadowRadius: 16,
    elevation: 8,
  },
  micButtonRecording: {
    backgroundColor: '#dc3545',
    shadowColor: '#dc3545',
  },
  micButtonSpeaking: {
    backgroundColor: '#28a745',
    shadowColor: '#28a745',
  },
  micButtonDisabled: {
    backgroundColor: '#9ca3af',
    shadowColor: '#9ca3af',
  },
  micIcon: {
    fontSize: 48,
  },
  micHint: {
    marginTop: 16,
    fontSize: 14,
    color: '#6c757d',
    textAlign: 'center',
  },
  speakingIndicator: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#e8f5e9',
    padding: 12,
    borderRadius: 8,
    marginBottom: 16,
  },
  speakingIcon: {
    fontSize: 20,
    marginRight: 8,
  },
  speakingText: {
    color: '#2e7d32',
    fontWeight: '600',
  },
  transcriptContainer: {
    backgroundColor: '#fff',
    padding: 16,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e9ecef',
    borderLeftWidth: 4,
    borderLeftColor: '#007AFF',
    minHeight: 120,
    maxHeight: 200,
    marginBottom: 16,
  },
  transcriptHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  transcriptLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: '#343a40',
  },
  transcriptScroll: {
    flex: 1,
  },
  transcriptText: {
    fontSize: 16,
    lineHeight: 24,
    color: '#495057',
  },
  recordingBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#dc3545',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
  },
  recordingDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#fff',
    marginRight: 4,
  },
  recordingText: {
    color: '#fff',
    fontSize: 10,
    fontWeight: '700',
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: '#343a40',
    alignSelf: 'center',
  },
  statusBadgeDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    marginRight: 8,
  },
  statusBadgeText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '600',
  },
});

export default VoiceScreen;
