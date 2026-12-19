"use client";

import React, { useState, useEffect } from 'react';
import { getErrorStats, resetErrorStats, setMonitoringEnabled } from '@/lib/monitoring/image-error-monitor';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { AlertCircle, RefreshCw } from 'lucide-react';

/**
 * Image Error Dashboard Component
 * 
 * A developer tool to monitor and track image loading errors across the application.
 * This component displays error statistics and provides controls to manage monitoring.
 */
export function ImageErrorDashboard() {
  const [stats, setStats] = useState<{
    totalErrors: number;
    errorCounts: Record<string, number>;
    timestamp: string;
  }>({
    totalErrors: 0,
    errorCounts: {},
    timestamp: new Date().toISOString()
  });
  
  const [isEnabled, setIsEnabled] = useState(true);
  const [isExpanded, setIsExpanded] = useState(false);
  
  // Update stats periodically
  useEffect(() => {
    const intervalId = setInterval(() => {
      setStats(getErrorStats());
    }, 2000);
    
    return () => clearInterval(intervalId);
  }, []);
  
  // Toggle monitoring
  const handleToggleMonitoring = (enabled: boolean) => {
    setIsEnabled(enabled);
    setMonitoringEnabled(enabled);
  };
  
  // Reset error counters
  const handleReset = () => {
    resetErrorStats();
    setStats(getErrorStats());
  };
  
  // Format timestamp for display
  const formatTime = (isoString: string) => {
    try {
      return new Date(isoString).toLocaleTimeString();
    } catch (e) {
      return "Invalid time";
    }
  };
  
  // Get component entries sorted by error count
  const sortedComponents = Object.entries(stats.errorCounts)
    .sort(([, countA], [, countB]) => countB - countA);
  
  return (
    <div className="fixed bottom-4 right-4 z-50 max-w-sm">
      <Card className="shadow-lg border-primary/20">
        <CardHeader className="py-3 cursor-pointer" onClick={() => setIsExpanded(!isExpanded)}>
          <div className="flex items-center justify-between">
            <CardTitle className="text-sm flex items-center">
              <AlertCircle className="h-4 w-4 mr-2 text-primary" />
              Image Error Monitor
              {stats.totalErrors > 0 && (
                <Badge variant="destructive" className="ml-2">
                  {stats.totalErrors}
                </Badge>
              )}
            </CardTitle>
            <Button variant="ghost" size="sm" className="h-6 w-6 p-0">
              {isExpanded ? '−' : '+'}
            </Button>
          </div>
          {!isExpanded && stats.totalErrors > 0 && (
            <CardDescription className="text-xs mt-1">
              {stats.totalErrors} error{stats.totalErrors !== 1 ? 's' : ''} detected
            </CardDescription>
          )}
        </CardHeader>
        
        {isExpanded && (
          <>
            <CardContent className="py-2 px-4">
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center space-x-2">
                  <Switch 
                    id="monitoring-toggle"
                    checked={isEnabled}
                    onCheckedChange={handleToggleMonitoring}
                  />
                  <Label htmlFor="monitoring-toggle">
                    {isEnabled ? 'Monitoring active' : 'Monitoring paused'}
                  </Label>
                </div>
                <Button 
                  variant="outline" 
                  size="sm"
                  onClick={handleReset}
                  className="h-8"
                >
                  <RefreshCw className="h-3 w-3 mr-1" />
                  Reset
                </Button>
              </div>
              
              <div className="space-y-2 max-h-60 overflow-y-auto">
                {stats.totalErrors === 0 ? (
                  <p className="text-sm text-muted-foreground text-center py-4">
                    No image errors detected
                  </p>
                ) : (
                  <>
                    <div className="text-xs text-muted-foreground mb-2">
                      Last updated: {formatTime(stats.timestamp)}
                    </div>
                    
                    <div className="space-y-2">
                      {sortedComponents.map(([component, count]) => (
                        <div 
                          key={component}
                          className="flex items-center justify-between bg-muted/50 p-2 rounded-md"
                        >
                          <span className="text-sm font-medium">{component}</span>
                          <Badge variant={count > 5 ? "destructive" : "outline"}>
                            {count}
                          </Badge>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </div>
            </CardContent>
            
            <CardFooter className="py-2 px-4 flex justify-between text-xs text-muted-foreground">
              <span>Total: {stats.totalErrors}</span>
              <span>Components: {Object.keys(stats.errorCounts).length}</span>
            </CardFooter>
          </>
        )}
      </Card>
    </div>
  );
}
