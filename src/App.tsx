/**
 * Voice CLI - Main App Component
 * React Native CLI Android app with Login and Voice Chat
 */

import React, {useState, useCallback} from 'react';
import {StatusBar, SafeAreaView, StyleSheet} from 'react-native';
import LoginScreen from './screens/LoginScreen';
import VoiceScreen from './screens/VoiceScreen';

type AppScreen = 'login' | 'voice';

const App: React.FC = () => {
  const [currentScreen, setCurrentScreen] = useState<AppScreen>('login');

  const handleLoginSuccess = useCallback(() => {
    console.log('[App] Login successful, navigating to voice screen');
    setCurrentScreen('voice');
  }, []);

  const handleLogout = useCallback(() => {
    console.log('[App] Logout, navigating to login screen');
    setCurrentScreen('login');
  }, []);

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar
        barStyle="dark-content"
        backgroundColor="#f8f9fa"
        translucent={false}
      />
      {currentScreen === 'login' ? (
        <LoginScreen onLoginSuccess={handleLoginSuccess} />
      ) : (
        <VoiceScreen onLogout={handleLogout} />
      )}
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f8f9fa',
  },
});

export default App;
