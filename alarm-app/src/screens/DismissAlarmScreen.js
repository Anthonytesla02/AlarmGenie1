import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  Alert,
  Vibration,
  BackHandler,
  AppState,
  Dimensions,
  Modal,
} from 'react-native';
import { useAudioPlayer, setAudioModeAsync } from 'expo-audio';
import { Ionicons } from '@expo/vector-icons';
import { keepAwake, allowSleepAsync } from 'expo-keep-awake';
import { AlarmStorage } from '../services/AlarmStorage';
import { MistralService } from '../services/MistralService';
import { NotificationService } from '../services/NotificationService';

export default function DismissAlarmScreen({ route, navigation }) {
  const { alarmId, duration: notificationDuration } = route.params || {};
  const [alarm, setAlarm] = useState(null);
  const [settings, setSettings] = useState(null);
  const [dismissalCodeData, setDismissalCodeData] = useState(null);
  const [userInput, setUserInput] = useState('');
  const [isGeneratingCode, setIsGeneratingCode] = useState(true);
  const [timeRemaining, setTimeRemaining] = useState(300); // Default 5 minutes
  const [isPlaying, setIsPlaying] = useState(true);
  const [attempts, setAttempts] = useState(0);
  const [snoozeData, setSnoozeData] = useState(null);
  const [showSnoozeOptions, setShowSnoozeOptions] = useState(false);
  const [appLockActive, setAppLockActive] = useState(false);
  const [vibrationInterval, setVibrationInterval] = useState(null);
  
  const timerRef = useRef(null);
  const appStateRef = useRef(AppState.currentState);
  const backPressCount = useRef(0);

  // Default alarm sound player - moved to top level to follow hooks rules
  const defaultAudioPlayer = useAudioPlayer(require('../../assets/alarm-sound.wav'), {
    isLooping: true,
    volume: 1.0,
  });

  useEffect(() => {
    initializeAlarmDismissal();
    setupAppLocking();
    
    // Keep screen awake during alarm
    keepAwake();
    
    return () => {
      cleanup();
      allowSleepAsync(); // Allow screen to sleep when component unmounts
    };
  }, []);

  const setupAppLocking = () => {
    // Prevent hardware back button
    const backHandler = BackHandler.addEventListener('hardwareBackPress', handleBackPress);
    
    // Monitor app state changes
    const appStateSubscription = AppState.addEventListener('change', handleAppStateChange);
    
    return () => {
      backHandler.remove();
      appStateSubscription?.remove();
    };
  };

  const handleBackPress = () => {
    if (!settings?.preventAppClose) return false;
    
    backPressCount.current += 1;
    
    if (backPressCount.current === 1) {
      Alert.alert(
        'Alarm Active',
        'You cannot close this app while the alarm is ringing. Enter the code to dismiss the alarm.',
        [{ text: 'OK' }]
      );
      
      // Reset counter after 2 seconds
      setTimeout(() => {
        backPressCount.current = 0;
      }, 2000);
      
      return true; // Prevent default behavior
    }
    
    if (backPressCount.current >= 3) {
      Alert.alert(
        'Security Warning',
        'Multiple attempts to close the app detected. The alarm will continue until dismissed properly.',
        [{ text: 'Understood' }]
      );
      backPressCount.current = 0;
      return true;
    }
    
    return true;
  };

  const handleAppStateChange = (nextAppState) => {
    if (!settings?.preventAppClose) return;
    
    if (appStateRef.current.match(/active|foreground/) && nextAppState === 'background') {
      // User tried to minimize the app
      setAppLockActive(true);
      
      // Show alert when app comes back to foreground
      setTimeout(() => {
        if (isPlaying) {
          Alert.alert(
            'Alarm Still Active',
            'The alarm is still ringing. You must enter the dismissal code to turn it off.',
            [{ text: 'OK' }]
          );
        }
      }, 500);
    }
    
    appStateRef.current = nextAppState;
  };

  const initializeAlarmDismissal = async () => {
    try {
      // Load alarm, settings, and snooze data
      const [alarmData, userSettings, existingSnoozeData] = await Promise.all([
        AlarmStorage.getAlarm(alarmId),
        AlarmStorage.getSettings(),
        AlarmStorage.getSnoozeData(alarmId)
      ]);

      if (alarmData) {
        setAlarm(alarmData);
        const alarmDuration = alarmData.duration || 5;
        setTimeRemaining(alarmDuration * 60);
      }

      // Set default settings if none exist
      const defaultSettings = {
        volume: 1.0,
        vibrationEnabled: true,
        vibrationPattern: 'strong',
        snoozeEnabled: true,
        snoozeInterval: 5,
        maxSnoozes: 3,
        customSoundEnabled: false,
        customSoundUri: null,
        customSoundName: 'Default Alarm',
        preventAppClose: true,
        showSecondsInTimer: true,
      };

      setSettings(userSettings || defaultSettings);
      setSnoozeData(existingSnoozeData);

      // Setup audio mode
      await setupAudioMode();

      // Check for existing dismissal code or generate new one
      let codeData = await AlarmStorage.getDismissalCode(alarmId);
      if (!codeData || isCodeExpired(codeData)) {
        codeData = await MistralService.generateDismissalCode();
        await AlarmStorage.saveDismissalCode(alarmId, codeData);
      }
      
      setDismissalCodeData(codeData);
      setAttempts(codeData.attempts || 0);
      
      // Start alarm sound, vibration, and countdown
      await playAlarmSound(userSettings || defaultSettings);
      startVibration(userSettings || defaultSettings);
      startTimer();
      
    } catch (error) {
      console.error('Error initializing alarm dismissal:', error);
      Alert.alert('Error', 'Failed to load alarm. Please try again.');
    } finally {
      setIsGeneratingCode(false);
    }
  };

  const setupAudioMode = async () => {
    try {
      await setAudioModeAsync({
        playsInSilentModeIOS: true,
        staysActiveInBackground: true,
        shouldDuckAndroid: true,
      });
    } catch (error) {
      console.error('Error setting audio mode:', error);
    }
  };

  const playAlarmSound = async (currentSettings = settings) => {
    try {
      const volume = currentSettings?.volume || 1.0;
      
      // For now, use default sound (custom sounds can be added later)
      // TODO: Implement proper custom sound support with dynamic audio player creation
      if (defaultAudioPlayer) {
        defaultAudioPlayer.volume = volume;
        defaultAudioPlayer.seekTo(0);
        defaultAudioPlayer.play();
        setIsPlaying(true);
      }
    } catch (error) {
      console.error('Error playing alarm sound:', error);
      setIsPlaying(false);
    }
  };

  const startVibration = (currentSettings = settings) => {
    if (!currentSettings?.vibrationEnabled) return;
    
    let pattern;
    switch (currentSettings.vibrationPattern) {
      case 'gentle':
        pattern = [500, 500]; // Gentle pulses
        break;
      case 'medium':
        pattern = [1000, 500]; // Standard
        break;
      case 'strong':
        pattern = [1000, 200, 1000, 1000]; // Strong pattern
        break;
      default:
        pattern = [1000, 1000];
    }
    
    Vibration.vibrate(pattern, true);
    
    // Set up interval for continuous vibration
    const interval = setInterval(() => {
      Vibration.vibrate(pattern, true);
    }, pattern.reduce((a, b) => a + b, 0) + 500);
    
    setVibrationInterval(interval);
  };

  const stopAlarm = async () => {
    try {
      // Stop default sound
      if (defaultAudioPlayer) {
        defaultAudioPlayer.pause();
      }
      
      // Stop vibration
      Vibration.cancel();
      if (vibrationInterval) {
        clearInterval(vibrationInterval);
        setVibrationInterval(null);
      }
      
      setIsPlaying(false);
    } catch (error) {
      console.error('Error stopping alarm:', error);
    }
  };

  const cleanup = () => {
    stopAlarm();
    if (timerRef.current) clearInterval(timerRef.current);
    if (vibrationInterval) clearInterval(vibrationInterval);
  };

  const isCodeExpired = (codeData) => {
    return Date.now() > codeData.expiresAt;
  };

  const startTimer = () => {
    timerRef.current = setInterval(() => {
      setTimeRemaining((prev) => {
        if (prev <= 1) {
          handleTimeout();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
  };

  const handleTimeout = () => {
    stopAlarm();
    Alert.alert(
      'Alarm Timeout',
      `The alarm has been automatically dismissed after ${alarm?.duration || 5} minutes.`,
      [{ text: 'OK', onPress: () => {
        AlarmStorage.removeDismissalCode(alarmId);
        AlarmStorage.clearSnoozeData(alarmId);
        navigation.navigate('AlarmList');
      }}]
    );
  };

  const formatTime = (seconds) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    
    if (settings?.showSecondsInTimer) {
      return `${mins}:${secs.toString().padStart(2, '0')}`;
    }
    return `${mins} minute${mins !== 1 ? 's' : ''}`;
  };

  const handleSnooze = async (snoozeMinutes) => {
    try {
      const currentSnoozeData = snoozeData || { count: 0 };
      const maxSnoozes = settings?.maxSnoozes || 3;
      
      if (maxSnoozes !== 'unlimited' && currentSnoozeData.count >= maxSnoozes) {
        Alert.alert(
          'Maximum Snoozes Reached',
          `You have reached the maximum number of snoozes (${maxSnoozes}). You must dismiss the alarm.`,
          [{ text: 'OK' }]
        );
        return;
      }

      // Stop current alarm
      await stopAlarm();

      // Save snooze data
      const newSnoozeData = {
        count: currentSnoozeData.count + 1,
        totalSnoozes: currentSnoozeData.count + 1,
        snoozeInterval: snoozeMinutes
      };
      
      await AlarmStorage.saveSnoozeData(alarmId, newSnoozeData);

      // Schedule new alarm
      const snoozeTime = new Date(Date.now() + snoozeMinutes * 60000);
      await NotificationService.scheduleSnoozeAlarm(alarmId, snoozeTime, snoozeMinutes);

      Alert.alert(
        'Alarm Snoozed',
        `Alarm will ring again in ${snoozeMinutes} minute${snoozeMinutes !== 1 ? 's' : ''}.${
          maxSnoozes !== 'unlimited' 
            ? ` (${newSnoozeData.count}/${maxSnoozes} snoozes used)`
            : ` (${newSnoozeData.count} snoozes used)`
        }`,
        [{ text: 'OK', onPress: () => navigation.navigate('AlarmList') }]
      );

    } catch (error) {
      console.error('Error snoozing alarm:', error);
      Alert.alert('Error', 'Failed to snooze alarm. Please try again.');
    }
  };

  const handleSubmit = async () => {
    const newAttempts = await AlarmStorage.incrementCodeAttempts(alarmId);
    setAttempts(newAttempts);
    
    if (newAttempts > 5) {
      Alert.alert(
        'Maximum Attempts Exceeded',
        'Too many failed attempts. The alarm will continue until timeout.',
        [{ text: 'OK' }]
      );
      return;
    }
    
    if (userInput.trim().toUpperCase() === dismissalCodeData.code) {
      // Correct code entered
      await stopAlarm();
      await AlarmStorage.removeDismissalCode(alarmId);
      await AlarmStorage.clearSnoozeData(alarmId);
      
      // For one-time alarms, cancel notification and mark as inactive
      if (alarm && alarm.frequency === 'once') {
        if (alarm.notificationId) {
          await NotificationService.cancelAlarm(alarm.notificationId);
        }
        await AlarmStorage.updateAlarm(alarmId, { 
          isActive: false, 
          notificationId: null 
        });
      }
      
      Alert.alert(
        'Alarm Dismissed',
        'Great! You successfully dismissed the alarm.',
        [{ text: 'OK', onPress: () => navigation.navigate('AlarmList') }]
      );
    } else {
      // Incorrect code
      setUserInput('');
      
      if (newAttempts >= 5) {
        Alert.alert(
          'Too Many Failed Attempts',
          'Maximum attempts exceeded. The alarm will continue until time runs out or the correct code is entered.',
          [{ text: 'Continue' }]
        );
      } else {
        Alert.alert(
          'Incorrect Code',
          `The code you entered is incorrect. ${5 - newAttempts} attempts remaining.`,
          [{ text: 'Try Again' }]
        );
      }
    }
  };

  const regenerateCode = async () => {
    setUserInput('');
    setIsGeneratingCode(true);
    try {
      const newCodeData = await MistralService.generateDismissalCode();
      await AlarmStorage.saveDismissalCode(alarmId, newCodeData);
      setDismissalCodeData(newCodeData);
      setAttempts(0);
      Alert.alert(
        'New Code Generated',
        'A new dismissal code has been generated.',
        [{ text: 'OK' }]
      );
    } catch (error) {
      Alert.alert('Error', 'Failed to generate new code. Please try again.');
    } finally {
      setIsGeneratingCode(false);
    }
  };

  const renderSnoozeModal = () => {
    if (!settings?.snoozeEnabled) return null;

    const snoozeOptions = [1, 2, 5, 10, 15, 30];
    const currentSnoozeData = snoozeData || { count: 0 };
    const maxSnoozes = settings?.maxSnoozes || 3;
    const canSnooze = maxSnoozes === 'unlimited' || currentSnoozeData.count < maxSnoozes;

    return (
      <Modal
        visible={showSnoozeOptions}
        transparent={true}
        animationType="slide"
        onRequestClose={() => setShowSnoozeOptions(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.snoozeModal}>
            <Text style={styles.modalTitle}>Snooze Alarm</Text>
            
            {!canSnooze && (
              <Text style={styles.snoozeWarning}>
                Maximum snoozes reached ({maxSnoozes})
              </Text>
            )}
            
            {canSnooze && (
              <>
                <Text style={styles.modalSubtitle}>How long would you like to snooze?</Text>
                <View style={styles.snoozeOptions}>
                  {snoozeOptions.map((minutes) => (
                    <TouchableOpacity
                      key={minutes}
                      style={styles.snoozeOption}
                      onPress={() => {
                        setShowSnoozeOptions(false);
                        handleSnooze(minutes);
                      }}
                    >
                      <Text style={styles.snoozeOptionText}>
                        {minutes} minute{minutes !== 1 ? 's' : ''}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
                
                <View style={styles.snoozeInfo}>
                  <Text style={styles.snoozeInfoText}>
                    Snoozes used: {currentSnoozeData.count}
                    {maxSnoozes !== 'unlimited' ? `/${maxSnoozes}` : ''}
                  </Text>
                </View>
              </>
            )}
            
            <TouchableOpacity
              style={styles.modalCancelButton}
              onPress={() => setShowSnoozeOptions(false)}
            >
              <Text style={styles.modalCancelButtonText}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    );
  };

  if (isGeneratingCode) {
    return (
      <View style={styles.centerContainer}>
        <Ionicons name="hourglass-outline" size={64} color="#007AFF" />
        <Text style={styles.loadingText}>Generating dismissal code...</Text>
        <Text style={styles.loadingSubtext}>Please wait while we create your unique code</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Ionicons name="alarm" size={48} color="#ff4444" />
        <Text style={styles.alarmTitle}>🚨 {alarm?.label || 'ALARM'} 🚨</Text>
        <Text style={styles.timeRemainingText}>
          Time remaining: {formatTime(timeRemaining)}
        </Text>
        {settings?.customSoundEnabled && (
          <Text style={styles.soundInfo}>
            🎵 {settings.customSoundName}
          </Text>
        )}
      </View>

      <View style={styles.codeSection}>
        <Text style={styles.instructionText}>
          Enter this code to dismiss the alarm:
        </Text>
        
        <View style={styles.codeDisplay}>
          <Text style={styles.codeText} selectable={false}>
            {dismissalCodeData?.code || 'Loading...'}
          </Text>
        </View>
        
        <Text style={styles.warningText}>
          ⚠️ This code cannot be copied. You must type it manually.
        </Text>
      </View>

      <View style={styles.inputSection}>
        <TextInput
          style={styles.codeInput}
          value={userInput}
          onChangeText={(text) => {
            if (text.length > userInput.length + 1) {
              return; // Reject paste
            }
            setUserInput(text);
          }}
          placeholder="Enter the code here"
          placeholderTextColor="#999"
          autoCapitalize="characters"
          autoCorrect={false}
          autoComplete="off"
          textContentType="none"
          selectTextOnFocus={false}
          contextMenuHidden={true}
          selection={{start: userInput.length, end: userInput.length}}
          maxLength={8}
          editable={!isGeneratingCode}
        />
        
        <View style={styles.buttonRow}>
          <TouchableOpacity
            style={[styles.submitButton, (!userInput.trim() || isGeneratingCode) && styles.submitButtonDisabled]}
            onPress={handleSubmit}
            disabled={!userInput.trim() || isGeneratingCode}
          >
            <Text style={styles.submitButtonText}>Dismiss Alarm</Text>
          </TouchableOpacity>
          
          {settings?.snoozeEnabled && (
            <TouchableOpacity
              style={styles.snoozeButton}
              onPress={() => setShowSnoozeOptions(true)}
              disabled={isGeneratingCode}
            >
              <Ionicons name="bed" size={20} color="#ff6600" />
              <Text style={styles.snoozeButtonText}>Snooze</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>

      <View style={styles.bottomSection}>
        <TouchableOpacity
          style={styles.regenerateButton}
          onPress={regenerateCode}
          disabled={isGeneratingCode}
        >
          <Ionicons name="refresh" size={20} color="#007AFF" />
          <Text style={styles.regenerateButtonText}>Generate New Code</Text>
        </TouchableOpacity>
        
        <Text style={styles.attemptsText}>
          Attempts: {attempts}/5
        </Text>

        {snoozeData && (
          <Text style={styles.snoozeInfoText}>
            Total snoozes: {snoozeData.count}
          </Text>
        )}

        {appLockActive && (
          <Text style={styles.lockWarning}>
            🔒 App lock is active - alarm must be dismissed to close
          </Text>
        )}
      </View>

      {renderSnoozeModal()}
    </View>
  );
}

const { width, height } = Dimensions.get('window');

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#ffebee',
    padding: 20,
  },
  centerContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#ffebee',
    padding: 20,
  },
  header: {
    alignItems: 'center',
    marginBottom: 30,
  },
  alarmTitle: {
    fontSize: 28,
    fontWeight: 'bold',
    color: '#ff4444',
    marginTop: 10,
    textAlign: 'center',
  },
  timeRemainingText: {
    fontSize: 18,
    color: '#666',
    marginTop: 10,
    fontWeight: '600',
  },
  soundInfo: {
    fontSize: 16,
    color: '#007AFF',
    marginTop: 5,
    fontStyle: 'italic',
  },
  codeSection: {
    backgroundColor: 'white',
    borderRadius: 12,
    padding: 20,
    marginBottom: 30,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  instructionText: {
    fontSize: 18,
    color: '#333',
    textAlign: 'center',
    marginBottom: 20,
  },
  codeDisplay: {
    backgroundColor: '#f0f0f0',
    borderRadius: 8,
    padding: 20,
    marginBottom: 15,
  },
  codeText: {
    fontSize: 32,
    fontWeight: 'bold',
    color: '#007AFF',
    letterSpacing: 4,
    fontFamily: 'monospace',
    userSelect: 'none',
  },
  warningText: {
    fontSize: 14,
    color: '#ff6600',
    textAlign: 'center',
    fontStyle: 'italic',
  },
  inputSection: {
    marginBottom: 30,
  },
  codeInput: {
    borderWidth: 2,
    borderColor: '#007AFF',
    borderRadius: 8,
    padding: 15,
    fontSize: 24,
    textAlign: 'center',
    backgroundColor: 'white',
    letterSpacing: 2,
    fontFamily: 'monospace',
    marginBottom: 20,
  },
  buttonRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  submitButton: {
    backgroundColor: '#007AFF',
    borderRadius: 12,
    padding: 16,
    alignItems: 'center',
    flex: 2,
    marginRight: 10,
  },
  submitButtonDisabled: {
    backgroundColor: '#ccc',
  },
  submitButtonText: {
    color: 'white',
    fontSize: 18,
    fontWeight: '600',
  },
  snoozeButton: {
    backgroundColor: '#fff5f0',
    borderRadius: 12,
    padding: 16,
    alignItems: 'center',
    flexDirection: 'row',
    flex: 1,
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#ff6600',
  },
  snoozeButtonText: {
    color: '#ff6600',
    fontSize: 16,
    fontWeight: '600',
    marginLeft: 8,
  },
  bottomSection: {
    alignItems: 'center',
  },
  regenerateButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'white',
    borderRadius: 8,
    padding: 12,
    marginBottom: 20,
  },
  regenerateButtonText: {
    color: '#007AFF',
    fontSize: 16,
    marginLeft: 8,
  },
  attemptsText: {
    fontSize: 16,
    color: '#666',
    marginBottom: 10,
  },
  snoozeInfoText: {
    fontSize: 14,
    color: '#666',
    marginBottom: 5,
  },
  lockWarning: {
    fontSize: 14,
    color: '#ff4444',
    fontWeight: '600',
    textAlign: 'center',
    marginTop: 10,
  },
  
  // Modal styles
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  snoozeModal: {
    backgroundColor: 'white',
    borderRadius: 20,
    padding: 25,
    width: width * 0.85,
    alignItems: 'center',
  },
  modalTitle: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#333',
    marginBottom: 15,
  },
  modalSubtitle: {
    fontSize: 16,
    color: '#666',
    textAlign: 'center',
    marginBottom: 20,
  },
  snoozeOptions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    marginBottom: 20,
  },
  snoozeOption: {
    backgroundColor: '#f0f7ff',
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    margin: 5,
    borderWidth: 2,
    borderColor: '#007AFF',
  },
  snoozeOptionText: {
    color: '#007AFF',
    fontSize: 16,
    fontWeight: '600',
  },
  snoozeInfo: {
    alignItems: 'center',
    marginBottom: 15,
  },
  snoozeWarning: {
    fontSize: 16,
    color: '#ff4444',
    fontWeight: '600',
    textAlign: 'center',
    marginBottom: 20,
  },
  modalCancelButton: {
    backgroundColor: '#f0f0f0',
    borderRadius: 12,
    paddingHorizontal: 24,
    paddingVertical: 12,
  },
  modalCancelButtonText: {
    color: '#666',
    fontSize: 16,
    fontWeight: '600',
  },
  loadingText: {
    fontSize: 20,
    color: '#007AFF',
    marginTop: 20,
    fontWeight: '500',
  },
  loadingSubtext: {
    fontSize: 16,
    color: '#666',
    marginTop: 10,
    textAlign: 'center',
  },
});