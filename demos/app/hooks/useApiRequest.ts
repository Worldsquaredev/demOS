'use client';

import { useState, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { useToast } from '@/components/ui/use-toast';

type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

interface ApiRequestOptions<T = any> {
  url: string;
  method?: HttpMethod;
  body?: T;
  headers?: Record<string, string>;
  onSuccess?: (data: any) => void;
  onError?: (error: Error) => void;
  successMessage?: string;
  errorMessage?: string;
}

export function useApiRequest() {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const router = useRouter();
  const { toast } = useToast();

  const request = useCallback(
    async <T = any, R = any>({
      url,
      method = 'GET',
      body,
      headers = {},
      onSuccess,
      onError,
      successMessage,
      errorMessage,
    }: ApiRequestOptions<T>): Promise<R | null> => {
      setIsLoading(true);
      setError(null);

      try {
        const response = await fetch(url, {
          method,
          headers: {
            'Content-Type': 'application/json',
            ...headers,
          },
          body: body ? JSON.stringify(body) : undefined,
          credentials: 'include',
        });

        const data = await response.json().catch(() => ({}));

        if (!response.ok) {
          const error = new Error(data.message || 'Something went wrong');
          (error as any).status = response.status;
          throw error;
        }

        if (successMessage) {
          toast({
            title: 'Success',
            description: successMessage,
            variant: 'default',
          });
        }

        if (onSuccess) {
          onSuccess(data);
        }

        return data;
      } catch (err) {
        const error = err instanceof Error ? err : new Error('An unknown error occurred');
        setError(error);

        if (onError) {
          onError(error);
        } else {
          // Handle common errors
          if ((error as any).status === 401) {
            // Unauthorized - redirect to login
            router.push(`/login?callbackUrl=${encodeURIComponent(window.location.pathname)}`);
            toast({
              title: 'Session Expired',
              description: 'Please sign in to continue',
              variant: 'destructive',
            });
          } else {
            toast({
              title: 'Error',
              description: errorMessage || error.message || 'Something went wrong',
              variant: 'destructive',
            });
          }
        }

        return null;
      } finally {
        setIsLoading(false);
      }
    },
    [router]
  );

  return { request, isLoading, error };
}
