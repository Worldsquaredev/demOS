"use client";

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Card, Input, Typography } from '@socra/ui';
import { useAuth } from '@/contexts/AuthContext';
import './styles.css';

export default function LoginPage() {
  const router = useRouter();
  const { login, error, clearError } = useAuth();
  const [formData, setFormData] = useState({
    email: '',
    password: '',
  });
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setFormData({ ...formData, [name]: value });
    if (error) clearError();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    
    try {
      await login(formData.email, formData.password);
      router.push('/');
    } catch (err) {
      // Error is handled by the auth context
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="auth-page">
      <div className="auth-container">
        <Card className="auth-card">
          <Typography variant="h2" className="auth-title">Log In</Typography>
          
          {error && (
            <div className="auth-error">
              <Typography variant="body2" color="error">{error}</Typography>
            </div>
          )}
          
          <form onSubmit={handleSubmit} className="auth-form">
            <div className="form-group">
              <Input
                label="Email"
                type="email"
                name="email"
                value={formData.email}
                onChange={handleChange}
                required
                fullWidth
              />
            </div>
            
            <div className="form-group">
              <Input
                label="Password"
                type="password"
                name="password"
                value={formData.password}
                onChange={handleChange}
                required
                fullWidth
              />
            </div>
            
            <div className="form-actions">
              <Button 
                type="submit" 
                variant="primary" 
                fullWidth
                disabled={isSubmitting}
              >
                {isSubmitting ? 'Logging in...' : 'Log In'}
              </Button>
            </div>
          </form>
          
          <div className="auth-links">
            <Typography variant="body2">
              Don't have an account?{' '}
              <a href="/auth/register" className="auth-link">Sign up</a>
            </Typography>
            <Typography variant="body2">
              <a href="/auth/forgot-password" className="auth-link">Forgot password?</a>
            </Typography>
          </div>
        </Card>
      </div>
    </div>
  );
}
