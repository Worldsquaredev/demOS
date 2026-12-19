"use client";

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Card, Input, Typography } from '@socra/ui';
import { useAuth } from '@/contexts/AuthContext';
import './styles.css';

interface SettingsOption {
  id: string;
  label: string;
  description: string;
  value: boolean;
}

export default function SettingsPage() {
  const router = useRouter();
  const { isAuthenticated, loading } = useAuth();
  
  const [activeTab, setActiveTab] = useState('general');
  const [isSaving, setIsSaving] = useState(false);
  const [message, setMessage] = useState({ text: '', type: '' });
  
  // Sample settings
  const [generalSettings, setGeneralSettings] = useState<SettingsOption[]>([
    { id: 'darkMode', label: 'Dark Mode', description: 'Enable dark mode for the application', value: false },
    { id: 'compactView', label: 'Compact View', description: 'Use a more compact layout', value: false },
    { id: 'autoSave', label: 'Auto Save', description: 'Automatically save changes', value: true },
  ]);
  
  const [notificationSettings, setNotificationSettings] = useState<SettingsOption[]>([
    { id: 'emailNotifications', label: 'Email Notifications', description: 'Receive notifications via email', value: true },
    { id: 'pushNotifications', label: 'Push Notifications', description: 'Receive push notifications', value: false },
    { id: 'activitySummary', label: 'Activity Summary', description: 'Receive weekly activity summary', value: true },
    { id: 'securityAlerts', label: 'Security Alerts', description: 'Receive alerts about security events', value: true },
  ]);
  
  const [privacySettings, setPrivacySettings] = useState<SettingsOption[]>([
    { id: 'profileVisibility', label: 'Public Profile', description: 'Make your profile visible to everyone', value: false },
    { id: 'activityTracking', label: 'Activity Tracking', description: 'Allow tracking of your activity for personalization', value: true },
    { id: 'dataSharing', label: 'Data Sharing', description: 'Share anonymous usage data to improve the service', value: true },
  ]);

  // Redirect to login if not authenticated
  useEffect(() => {
    if (!loading && !isAuthenticated) {
      router.push('/auth/login');
    }
  }, [isAuthenticated, loading, router]);

  const handleToggleSetting = (settingId: string, settingType: 'general' | 'notification' | 'privacy') => {
    if (settingType === 'general') {
      setGeneralSettings((settings: SettingsOption[]) => 
        settings.map((setting: SettingsOption) => 
          setting.id === settingId ? { ...setting, value: !setting.value } : setting
        )
      );
    } else if (settingType === 'notification') {
      setNotificationSettings((settings: SettingsOption[]) => 
        settings.map((setting: SettingsOption) => 
          setting.id === settingId ? { ...setting, value: !setting.value } : setting
        )
      );
    } else if (settingType === 'privacy') {
      setPrivacySettings((settings: SettingsOption[]) => 
        settings.map((setting: SettingsOption) => 
          setting.id === settingId ? { ...setting, value: !setting.value } : setting
        )
      );
    }
  };

  const handleSaveSettings = async () => {
    setIsSaving(true);
    
    try {
      // In a real app, this would make an API call to save settings
      await new Promise(resolve => setTimeout(resolve, 800));
      
      setMessage({ text: 'Settings saved successfully!', type: 'success' });
      
      // Clear message after 3 seconds
      setTimeout(() => {
        setMessage({ text: '', type: '' });
      }, 3000);
    } catch (error) {
      setMessage({ text: 'Failed to save settings. Please try again.', type: 'error' });
    } finally {
      setIsSaving(false);
    }
  };

  // Show loading state while checking authentication
  if (loading) {
    return (
      <div className="settings-loading">
        <Typography variant="h3">Loading...</Typography>
      </div>
    );
  }

  // This should not render due to the redirect, but just in case
  if (!isAuthenticated) {
    return null;
  }

  return (
    <div className="settings-page">
      <div className="settings-container">
        <div className="settings-header">
          <Typography variant="h2">Settings</Typography>
          <Button 
            variant="outline" 
            onClick={() => router.push('/dashboard')}
          >
            Back to Dashboard
          </Button>
        </div>

        {message.text && (
          <div className={`settings-message ${message.type}`}>
            <Typography variant="body2">{message.text}</Typography>
            <button 
              className="close-message" 
              onClick={() => setMessage({ text: '', type: '' })}
            >
              &times;
            </button>
          </div>
        )}

        <div className="settings-content">
          <div className="settings-tabs">
            <button 
              className={`tab-button ${activeTab === 'general' ? 'active' : ''}`}
              onClick={() => setActiveTab('general')}
            >
              General
            </button>
            <button 
              className={`tab-button ${activeTab === 'notifications' ? 'active' : ''}`}
              onClick={() => setActiveTab('notifications')}
            >
              Notifications
            </button>
            <button 
              className={`tab-button ${activeTab === 'privacy' ? 'active' : ''}`}
              onClick={() => setActiveTab('privacy')}
            >
              Privacy
            </button>
          </div>

          <Card className="settings-card">
            {activeTab === 'general' && (
              <div className="settings-section">
                <Typography variant="h3">General Settings</Typography>
                <div className="settings-options">
                  {generalSettings.map((setting: SettingsOption) => (
                    <div key={setting.id} className="settings-option">
                      <div className="option-info">
                        <Typography variant="h6">{setting.label}</Typography>
                        <Typography variant="body2" color="secondary">{setting.description}</Typography>
                      </div>
                      <label className="toggle-switch">
                        <input 
                          type="checkbox" 
                          checked={setting.value} 
                          onChange={() => handleToggleSetting(setting.id, 'general')}
                        />
                        <span className="toggle-slider"></span>
                      </label>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {activeTab === 'notifications' && (
              <div className="settings-section">
                <Typography variant="h3">Notification Settings</Typography>
                <div className="settings-options">
                  {notificationSettings.map((setting: SettingsOption) => (
                    <div key={setting.id} className="settings-option">
                      <div className="option-info">
                        <Typography variant="h6">{setting.label}</Typography>
                        <Typography variant="body2" color="secondary">{setting.description}</Typography>
                      </div>
                      <label className="toggle-switch">
                        <input 
                          type="checkbox" 
                          checked={setting.value} 
                          onChange={() => handleToggleSetting(setting.id, 'notification')}
                        />
                        <span className="toggle-slider"></span>
                      </label>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {activeTab === 'privacy' && (
              <div className="settings-section">
                <Typography variant="h3">Privacy Settings</Typography>
                <div className="settings-options">
                  {privacySettings.map((setting: SettingsOption) => (
                    <div key={setting.id} className="settings-option">
                      <div className="option-info">
                        <Typography variant="h6">{setting.label}</Typography>
                        <Typography variant="body2" color="secondary">{setting.description}</Typography>
                      </div>
                      <label className="toggle-switch">
                        <input 
                          type="checkbox" 
                          checked={setting.value} 
                          onChange={() => handleToggleSetting(setting.id, 'privacy')}
                        />
                        <span className="toggle-slider"></span>
                      </label>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="settings-actions">
              <Button 
                variant="primary" 
                onClick={handleSaveSettings}
                disabled={isSaving}
              >
                {isSaving ? 'Saving...' : 'Save Settings'}
              </Button>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
