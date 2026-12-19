'use client';

import React, { useEffect, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { X } from 'lucide-react';

// This component will help us detect and display image errors in the UI
export function ImageErrorDetector() {
  const [errors, setErrors] = useState<Array<{url: string; element: string; time: string}>>([]);
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    // Function to intercept and log image errors
    const handleImageError = (event: ErrorEvent) => {
      const target = event.target as HTMLImageElement;
      if (target.tagName === 'IMG') {
        const url = target.src || 'unknown';
        const elementInfo = `${target.alt || ''} (${target.width}x${target.height})`;
        
        setErrors(prev => [
          ...prev, 
          { 
            url, 
            element: elementInfo, 
            time: new Date().toLocaleTimeString() 
          }
        ]);
        
        console.error(`Image Error: Failed to load ${url}`);
      }
    };

    // Add global error event listener
    window.addEventListener('error', handleImageError, true);

    return () => {
      window.removeEventListener('error', handleImageError, true);
    };
  }, []);

  if (!visible) return null;

  return (
    <div className="fixed bottom-4 right-4 z-50 w-96 max-h-[80vh] overflow-auto shadow-lg">
      <Card>
        <CardHeader className="flex flex-row items-center justify-between py-2">
          <CardTitle className="text-sm font-medium">
            Image Error Detector ({errors.length})
          </CardTitle>
          <Button variant="ghost" size="sm" onClick={() => setVisible(false)}>
            <X className="h-4 w-4" />
          </Button>
        </CardHeader>
        <CardContent className="p-2">
          {errors.length === 0 ? (
            <p className="text-sm text-muted-foreground">No image errors detected yet.</p>
          ) : (
            <div className="space-y-2">
              {errors.map((error, index) => (
                <div key={index} className="rounded-md bg-red-50 dark:bg-red-900/20 p-2 text-xs">
                  <div className="font-medium text-red-800 dark:text-red-300">
                    {new URL(error.url).pathname.split('/').pop() || error.url}
                  </div>
                  <div className="text-red-600 dark:text-red-400 truncate">
                    {error.url}
                  </div>
                  <div className="flex items-center justify-between mt-1">
                    <Badge variant="outline" className="text-xs">
                      {error.element}
                    </Badge>
                    <span className="text-xs text-muted-foreground">{error.time}</span>
                  </div>
                </div>
              ))}
              <Button 
                variant="outline" 
                size="sm" 
                className="w-full mt-2" 
                onClick={() => setErrors([])}
              >
                Clear Errors
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
