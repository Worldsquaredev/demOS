"use client";

import React, { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Card, Typography } from '@socra/ui';
import { useAuth } from '@/contexts/AuthContext';
import './styles.css';

export default function DashboardPage() {
  const router = useRouter();
  const { isAuthenticated, user, loading, logout } = useAuth();

  // Redirect to login if not authenticated
  useEffect(() => {
    if (!loading && !isAuthenticated) {
      router.push('/auth/login');
    }
  }, [isAuthenticated, loading, router]);

  const handleLogout = async () => {
    await logout();
    router.push('/');
  };

  // Show loading state while checking authentication
  if (loading) {
    return (
      <div className="dashboard-loading">
        <Typography variant="h3">Loading...</Typography>
      </div>
    );
  }

  // This should not render due to the redirect, but just in case
  if (!isAuthenticated || !user) {
    return null;
  }

  return (
    <div className="dashboard-page">
      <div className="dashboard-header">
        <Typography variant="h2">Dashboard</Typography>
        <Button variant="outline" onClick={handleLogout}>Logout</Button>
      </div>

      <div className="dashboard-content">
        <Card className="profile-card">
          <div className="profile-header">
            <div className="avatar-container">
              {user.avatar ? (
                <img src={user.avatar} alt="Profile" className="avatar" />
              ) : (
                <div className="avatar-placeholder">
                  {user.displayName?.charAt(0) || user.username.charAt(0)}
                </div>
              )}
            </div>
            <div className="profile-info">
              <Typography variant="h3">{user.displayName || user.username}</Typography>
              <Typography variant="body2" color="secondary">{user.email}</Typography>
            </div>
          </div>
        </Card>

        <div className="dashboard-grid">
          <Card className="dashboard-card">
            <Typography variant="h4">Activity</Typography>
            <div className="card-content">
              <Typography variant="body1">No recent activity</Typography>
            </div>
          </Card>

          <Card className="dashboard-card">
            <Typography variant="h4">Messages</Typography>
            <div className="card-content">
              <Typography variant="body1">No new messages</Typography>
            </div>
          </Card>

          <Card className="dashboard-card">
            <Typography variant="h4">Settings</Typography>
            <div className="card-content">
              <Button variant="text" fullWidth>Account Settings</Button>
              <Button variant="text" fullWidth>Privacy Settings</Button>
              <Button variant="text" fullWidth>Notification Preferences</Button>
            </div>
          </Card>

          <Card className="dashboard-card">
            <Typography variant="h4">Quick Actions</Typography>
            <div className="card-content">
              <Button variant="primary" fullWidth>Create New Post</Button>
              <Button variant="outline" fullWidth>Browse Community</Button>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
