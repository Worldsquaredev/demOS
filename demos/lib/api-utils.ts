import { NextResponse } from 'next/server';

type ErrorResponse = {
  status: number;
  message: string;
  details?: any;
};

export class ApiError extends Error {
  status: number;
  details?: any;

  constructor({ status, message, details }: ErrorResponse) {
    super(message);
    this.status = status;
    this.details = details;
  }

  toResponse() {
    return NextResponse.json(
      { error: this.message, details: this.details },
      { status: this.status }
    );
  }
}

export const handleApiError = (error: unknown) => {
  console.error('API Error:', error);
  
  if (error instanceof ApiError) {
    return error.toResponse();
  }
  
  if (error instanceof Error) {
    return new ApiError({
      status: 500,
      message: 'Internal Server Error',
      details: process.env.NODE_ENV === 'development' ? error.message : undefined,
    }).toResponse();
  }
  
  return new ApiError({
    status: 500,
    message: 'An unknown error occurred',
  }).toResponse();
};

export const requireAuth = async (session: any) => {
  if (!session?.user?.id) {
    throw new ApiError({
      status: 401,
      message: 'You must be signed in to perform this action',
    });
  }
  return session.user;
};
