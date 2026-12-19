"use client";

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Card, Input, Typography } from '@socra/ui';
import { useAuth } from '@/contexts/AuthContext';
import './styles.css';

export default function ProfilePage() {
  const router = useRouter();
  const { user, isAuthenticated, loading, logout } = useAuth();
  
  const [profileData, setProfileData] = useState({
    displayName: '',
    email: '',
    username: '',
  });
  
  const [isEditing, setIsEditing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [message, setMessage] = useState({ text: '', type: '' });

  // Redirect to login if not authenticated
  useEffect(() => {
    if (!loading && !isAuthenticated) {
      router.push('/auth/login');
    }
  }, [isAuthenticated, loading, router]);

  // Initialize form with user data
  useEffect(() => {
    if (user) {
      setProfileData({
        displayName: user.displayName || '',
        email: user.email,
        username: user.username,
      });
    }
  }, [user]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setProfileData({ ...profileData, [name]: value });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    
    try {
      // In a real app, this would make an API call to update the profile
      await new Promise(resolve => setTimeout(resolve, 800));
      
      setMessage({ text: 'Profile updated successfully!', type: 'success' });
      setIsEditing(false);
    } catch (error) {
      setMessage({ text: 'Failed to update profile. Please try again.', type: 'error' });
    } finally {
      setIsSaving(false);
    }
  };

  // Show loading state while checking authentication
  if (loading) {
    return (
      <div className="profile-loading">
        <Typography variant="h3">Loading...</Typography>
      </div>
    );
  }

  // This should not render due to the redirect, but just in case
  if (!isAuthenticated || !user) {
    return null;
  }

  return (
    <div className="profile-page">
      <div className="profile-container">
        <div className="profile-header">
          <Typography variant="h2">My Profile</Typography>
          <Button 
            variant="outline" 
            onClick={() => router.push('/dashboard')}
          >
            Back to Dashboard
          </Button>
        </div>

        {message.text && (
          <div className={`profile-message ${message.type}`}>
            <Typography variant="body2">{message.text}</Typography>
            <button 
              className="close-message" 
              onClick={() => setMessage({ text: '', type: '' })}
            >
              &times;
            </button>
          </div>
        )}

        <Card className="profile-card">
          <div className="profile-avatar-section">
            <div className="avatar-container">
              {user.avatar ? (
                <img src={user.avatar} alt="Profile" className="avatar" />
              ) : (
                <div className="avatar-placeholder">
                  {user.displayName?.charAt(0) || user.username.charAt(0)}
                </div>
              )}
            </div>
            <Button variant="text" disabled={isEditing}>Change Avatar</Button>
          </div>

          <div className="profile-details">
            {isEditing ? (
              <form onSubmit={handleSubmit} className="profile-form">
                <div className="form-group">
                  <Input
                    label="Display Name"
                    type="text"
                    name="displayName"
                    value={profileData.displayName}
                    onChange={handleChange}
                    fullWidth
                  />
                </div>
                
                <div className="form-group">
                  <Input
                    label="Email"
                    type="email"
                    name="email"
                    value={profileData.email}
                    onChange={handleChange}
                    disabled
                    fullWidth
                  />
                  <Typography variant="caption" color="secondary">
                    Contact support to change your email address
                  </Typography>
                </div>
                
                <div className="form-group">
                  <Input
                    label="Username"
                    type="text"
                    name="username"
                    value={profileData.username}
                    onChange={handleChange}
                    disabled
                    fullWidth
                  />
                  <Typography variant="caption" color="secondary">
                    Username cannot be changed
                  </Typography>
                </div>
                
                <div className="form-actions">
                  <Button 
                    type="button" 
                    variant="outline" 
                    onClick={() => setIsEditing(false)}
                    disabled={isSaving}
                  >
                    Cancel
                  </Button>
                  <Button 
                    type="submit" 
                    variant="primary" 
                    disabled={isSaving}
                  >
                    {isSaving ? 'Saving...' : 'Save Changes'}
                  </Button>
                </div>
              </form>
            ) : (
              <div className="profile-info">
                <div className="info-group">
                  <Typography variant="h6">Display Name</Typography>
                  <Typography variant="body1">{user.displayName || 'Not set'}</Typography>
                </div>
                
                <div className="info-group">
                  <Typography variant="h6">Email</Typography>
                  <Typography variant="body1">{user.email}</Typography>
                </div>
                
                <div className="info-group">
                  <Typography variant="h6">Username</Typography>
                  <Typography variant="body1">{user.username}</Typography>
                </div>
                
                <div className="info-actions">
                  <Button 
                    variant="primary" 
                    onClick={() => setIsEditing(true)}
                  >
                    Edit Profile
                  </Button>
                </div>
              </div>
            )}
          </div>
        </Card>

        <Card className="profile-card security-section">
          <Typography variant="h3">Security Settings</Typography>
          
          <div className="security-options">
            <div className="security-option">
              <div>
                <Typography variant="h6">Password</Typography>
                <Typography variant="body2" color="secondary">Last changed 30 days ago</Typography>
              </div>
              <Button variant="text">Change Password</Button>
            </div>
            
            <div className="security-option">
              <div>
                <Typography variant="h6">Two-Factor Authentication</Typography>
                <Typography variant="body2" color="secondary">Not enabled</Typography>
              </div>
              <Button variant="text">Enable</Button>
            </div>
            
            <div className="security-option">
              <div>
                <Typography variant="h6">Active Sessions</Typography>
                <Typography variant="body2" color="secondary">1 active session</Typography>
              </div>
              <Button variant="text">Manage</Button>
            </div>
          </div>
        </Card>

        <div className="danger-zone">
          <Typography variant="h3">Danger Zone</Typography>
          <Card className="profile-card danger-card">
            <div className="danger-option">
              <div>
                <Typography variant="h6">Delete Account</Typography>
                <Typography variant="body2" color="secondary">
                  This action cannot be undone. All your data will be permanently deleted.
                </Typography>
              </div>
              <Button variant="outline" className="delete-account-btn">Delete Account</Button>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
