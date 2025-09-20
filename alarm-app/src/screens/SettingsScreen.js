import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Switch,
  Alert,
  TouchableOpacity,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Slider from '@react-native-community/slider';
import * as DocumentPicker from 'expo-document-picker';
import { useAudioPlayer, setAudioModeAsync } from 'expo-audio';
import { AlarmStorage } from '../services/AlarmStorage';

export default function SettingsScreen({ navigation }) {
  const [settings, setSettings] = useState({
    volume: 1.0,
    vibrationEnabled: true,
    vibrationPattern: 'strong', // 'gentle', 'medium', 'strong'
    snoozeEnabled: true,
    snoozeInterval: 5, // minutes
    maxSnoozes: 3,
    customSoundEnabled: false,
    customSoundUri: null,
    customSoundName: 'Default Alarm',
    preventAppClose: true,
    showSecondsInTimer: true,
  });

  // Audio player for testing sounds
  const defaultAudioPlayer = useAudioPlayer(require('../../assets/alarm-sound.wav'), {
    volume: settings.volume,
  });

  const [customAudioPlayer, setCustomAudioPlayer] = useState(null);
  const [isTestingSound, setIsTestingSound] = useState(false);

  useEffect(() => {
    loadSettings();
    setupAudioMode();
  }, []);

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

  const loadSettings = async () => {
    try {
      const savedSettings = await AlarmStorage.getSettings();
      if (savedSettings) {
        setSettings(prev => ({ ...prev, ...savedSettings }));
      }
    } catch (error) {
      console.error('Error loading settings:', error);
    }
  };

  const saveSettings = async (newSettings) => {
    try {
      await AlarmStorage.saveSettings(newSettings);
      setSettings(newSettings);
    } catch (error) {
      console.error('Error saving settings:', error);
      Alert.alert('Error', 'Failed to save settings. Please try again.');
    }
  };

  const updateSetting = (key, value) => {
    const newSettings = { ...settings, [key]: value };
    saveSettings(newSettings);
  };

  const pickCustomSound = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ['audio/*'],
        copyToCacheDirectory: true,
      });

      if (!result.canceled && result.assets && result.assets[0]) {
        const asset = result.assets[0];
        const soundName = asset.name || 'Custom Sound';
        
        updateSetting('customSoundUri', asset.uri);
        updateSetting('customSoundName', soundName);
        updateSetting('customSoundEnabled', true);

        Alert.alert(
          'Custom Sound Added',
          `"${soundName}" has been set as your alarm sound.`,
          [{ text: 'OK' }]
        );
      }
    } catch (error) {
      console.error('Error picking custom sound:', error);
      Alert.alert('Error', 'Failed to select custom sound. Please try again.');
    }
  };

  const testCurrentSound = async () => {
    if (isTestingSound) {
      // Stop current test
      if (defaultAudioPlayer) defaultAudioPlayer.pause();
      if (customAudioPlayer) customAudioPlayer.pause();
      setIsTestingSound(false);
      return;
    }

    try {
      setIsTestingSound(true);

      if (settings.customSoundEnabled && settings.customSoundUri) {
        // Test custom sound
        if (customAudioPlayer) {
          customAudioPlayer.seekTo(0);
          customAudioPlayer.play();
        }
      } else {
        // Test default sound
        defaultAudioPlayer.seekTo(0);
        defaultAudioPlayer.play();
      }

      // Auto-stop after 3 seconds
      setTimeout(() => {
        if (defaultAudioPlayer) defaultAudioPlayer.pause();
        if (customAudioPlayer) customAudioPlayer.pause();
        setIsTestingSound(false);
      }, 3000);

    } catch (error) {
      console.error('Error testing sound:', error);
      setIsTestingSound(false);
    }
  };

  const resetToDefaultSound = () => {
    Alert.alert(
      'Reset to Default Sound',
      'Are you sure you want to reset to the default alarm sound?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Reset',
          style: 'destructive',
          onPress: () => {
            updateSetting('customSoundEnabled', false);
            updateSetting('customSoundUri', null);
            updateSetting('customSoundName', 'Default Alarm');
          }
        }
      ]
    );
  };

  const getVibrationPatternDescription = (pattern) => {
    switch (pattern) {
      case 'gentle': return 'Gentle pulses';
      case 'medium': return 'Standard vibration';
      case 'strong': return 'Strong vibration';
      default: return 'Standard vibration';
    }
  };

  return (
    <ScrollView style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity 
          style={styles.backButton}
          onPress={() => navigation.goBack()}
        >
          <Ionicons name="arrow-back" size={24} color="#007AFF" />
        </TouchableOpacity>
        <Text style={styles.title}>Settings</Text>
      </View>

      {/* Sound Settings */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>🔊 Sound Settings</Text>
        
        <View style={styles.settingRow}>
          <Text style={styles.settingLabel}>Volume</Text>
          <View style={styles.sliderContainer}>
            <Slider
              style={styles.slider}
              minimumValue={0.1}
              maximumValue={1.0}
              value={settings.volume}
              onValueChange={(value) => updateSetting('volume', value)}
              minimumTrackTintColor="#007AFF"
              maximumTrackTintColor="#ddd"
              thumbStyle={{ backgroundColor: '#007AFF' }}
            />
            <Text style={styles.volumeText}>{Math.round(settings.volume * 100)}%</Text>
          </View>
        </View>

        <View style={styles.settingRow}>
          <Text style={styles.settingLabel}>Current Sound</Text>
          <Text style={styles.soundName}>{settings.customSoundName}</Text>
        </View>

        <View style={styles.buttonRow}>
          <TouchableOpacity style={styles.actionButton} onPress={testCurrentSound}>
            <Ionicons 
              name={isTestingSound ? "pause" : "play"} 
              size={20} 
              color="#007AFF" 
            />
            <Text style={styles.actionButtonText}>
              {isTestingSound ? 'Stop Test' : 'Test Sound'}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity style={styles.actionButton} onPress={pickCustomSound}>
            <Ionicons name="musical-notes" size={20} color="#007AFF" />
            <Text style={styles.actionButtonText}>Add Custom</Text>
          </TouchableOpacity>
        </View>

        {settings.customSoundEnabled && (
          <TouchableOpacity style={styles.resetButton} onPress={resetToDefaultSound}>
            <Ionicons name="refresh" size={20} color="#ff6600" />
            <Text style={styles.resetButtonText}>Reset to Default</Text>
          </TouchableOpacity>
        )}
      </View>

      {/* Vibration Settings */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>📳 Vibration Settings</Text>
        
        <View style={styles.settingRow}>
          <Text style={styles.settingLabel}>Enable Vibration</Text>
          <Switch
            value={settings.vibrationEnabled}
            onValueChange={(value) => updateSetting('vibrationEnabled', value)}
            trackColor={{ false: '#ddd', true: '#007AFF' }}
          />
        </View>

        {settings.vibrationEnabled && (
          <View style={styles.settingRow}>
            <Text style={styles.settingLabel}>Vibration Pattern</Text>
            <View style={styles.patternSelector}>
              {['gentle', 'medium', 'strong'].map((pattern) => (
                <TouchableOpacity
                  key={pattern}
                  style={[
                    styles.patternButton,
                    settings.vibrationPattern === pattern && styles.patternButtonActive
                  ]}
                  onPress={() => updateSetting('vibrationPattern', pattern)}
                >
                  <Text style={[
                    styles.patternButtonText,
                    settings.vibrationPattern === pattern && styles.patternButtonTextActive
                  ]}>
                    {pattern.charAt(0).toUpperCase() + pattern.slice(1)}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        )}
      </View>

      {/* Snooze Settings */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>😴 Snooze Settings</Text>
        
        <View style={styles.settingRow}>
          <Text style={styles.settingLabel}>Enable Snooze</Text>
          <Switch
            value={settings.snoozeEnabled}
            onValueChange={(value) => updateSetting('snoozeEnabled', value)}
            trackColor={{ false: '#ddd', true: '#007AFF' }}
          />
        </View>

        {settings.snoozeEnabled && (
          <>
            <View style={styles.settingRow}>
              <Text style={styles.settingLabel}>Snooze Interval</Text>
              <View style={styles.intervalSelector}>
                {[1, 2, 5, 10, 15].map((minutes) => (
                  <TouchableOpacity
                    key={minutes}
                    style={[
                      styles.intervalButton,
                      settings.snoozeInterval === minutes && styles.intervalButtonActive
                    ]}
                    onPress={() => updateSetting('snoozeInterval', minutes)}
                  >
                    <Text style={[
                      styles.intervalButtonText,
                      settings.snoozeInterval === minutes && styles.intervalButtonTextActive
                    ]}>
                      {minutes}m
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>

            <View style={styles.settingRow}>
              <Text style={styles.settingLabel}>Max Snoozes</Text>
              <View style={styles.intervalSelector}>
                {[1, 2, 3, 5, 'unlimited'].map((count) => (
                  <TouchableOpacity
                    key={count}
                    style={[
                      styles.intervalButton,
                      settings.maxSnoozes === count && styles.intervalButtonActive
                    ]}
                    onPress={() => updateSetting('maxSnoozes', count)}
                  >
                    <Text style={[
                      styles.intervalButtonText,
                      settings.maxSnoozes === count && styles.intervalButtonTextActive
                    ]}>
                      {count === 'unlimited' ? '∞' : count}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          </>
        )}
      </View>

      {/* Security Settings */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>🔒 Security Settings</Text>
        
        <View style={styles.settingRow}>
          <View style={styles.settingInfo}>
            <Text style={styles.settingLabel}>Prevent App Close During Alarm</Text>
            <Text style={styles.settingDescription}>
              Prevents closing or minimizing the app when alarm is ringing
            </Text>
          </View>
          <Switch
            value={settings.preventAppClose}
            onValueChange={(value) => updateSetting('preventAppClose', value)}
            trackColor={{ false: '#ddd', true: '#007AFF' }}
          />
        </View>

        <View style={styles.settingRow}>
          <View style={styles.settingInfo}>
            <Text style={styles.settingLabel}>Show Seconds in Timer</Text>
            <Text style={styles.settingDescription}>
              Display seconds countdown on alarm dismissal screen
            </Text>
          </View>
          <Switch
            value={settings.showSecondsInTimer}
            onValueChange={(value) => updateSetting('showSecondsInTimer', value)}
            trackColor={{ false: '#ddd', true: '#007AFF' }}
          />
        </View>
      </View>

      <View style={styles.footer}>
        <Text style={styles.footerText}>
          All settings are automatically saved
        </Text>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f5f5f5',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 20,
    paddingTop: 50,
    backgroundColor: 'white',
    borderBottomWidth: 1,
    borderBottomColor: '#eee',
  },
  backButton: {
    marginRight: 15,
  },
  title: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#333',
  },
  section: {
    backgroundColor: 'white',
    marginTop: 20,
    paddingHorizontal: 20,
    paddingVertical: 15,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: '#333',
    marginBottom: 15,
  },
  settingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#f0f0f0',
  },
  settingLabel: {
    fontSize: 16,
    color: '#333',
    flex: 1,
  },
  settingInfo: {
    flex: 1,
  },
  settingDescription: {
    fontSize: 14,
    color: '#666',
    marginTop: 2,
  },
  sliderContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 2,
  },
  slider: {
    flex: 1,
    height: 40,
  },
  volumeText: {
    fontSize: 16,
    color: '#007AFF',
    marginLeft: 10,
    minWidth: 40,
    textAlign: 'right',
  },
  soundName: {
    fontSize: 16,
    color: '#666',
    flex: 1,
    textAlign: 'right',
  },
  buttonRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    paddingVertical: 15,
    borderBottomWidth: 1,
    borderBottomColor: '#f0f0f0',
  },
  actionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f0f7ff',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 8,
    flex: 1,
    marginHorizontal: 5,
    justifyContent: 'center',
  },
  actionButtonText: {
    color: '#007AFF',
    fontSize: 16,
    marginLeft: 5,
  },
  resetButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#fff5f0',
    paddingVertical: 12,
    borderRadius: 8,
    marginTop: 10,
  },
  resetButtonText: {
    color: '#ff6600',
    fontSize: 16,
    marginLeft: 5,
  },
  patternSelector: {
    flexDirection: 'row',
    flex: 1,
    justifyContent: 'flex-end',
  },
  patternButton: {
    backgroundColor: '#f0f0f0',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 15,
    marginLeft: 8,
  },
  patternButtonActive: {
    backgroundColor: '#007AFF',
  },
  patternButtonText: {
    fontSize: 14,
    color: '#666',
  },
  patternButtonTextActive: {
    color: 'white',
  },
  intervalSelector: {
    flexDirection: 'row',
    flex: 1,
    justifyContent: 'flex-end',
  },
  intervalButton: {
    backgroundColor: '#f0f0f0',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 12,
    marginLeft: 6,
    minWidth: 35,
    alignItems: 'center',
  },
  intervalButtonActive: {
    backgroundColor: '#007AFF',
  },
  intervalButtonText: {
    fontSize: 14,
    color: '#666',
  },
  intervalButtonTextActive: {
    color: 'white',
  },
  footer: {
    padding: 20,
    alignItems: 'center',
  },
  footerText: {
    fontSize: 14,
    color: '#666',
    fontStyle: 'italic',
  },
});