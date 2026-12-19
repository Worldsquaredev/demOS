'use client';

import React, { useState, useCallback } from 'react';
import { useDropzone } from 'react-dropzone';
import { FileUp, X, FileText, ImageIcon, Loader2, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useToast } from '@/components/ui/use-toast';

export type MediaAttachment = {
  id: string;
  name: string;
  type: string;
  size: number;
  url: string;
  thumbnailUrl?: string;
  createdAt: string;
  uploadedBy?: {
    id: string;
    name: string;
  };
};

interface MediaAttachmentManagerProps {
  attachments: MediaAttachment[];
  onAttachmentAdd: (file: File) => Promise<MediaAttachment>;
  onAttachmentRemove: (attachmentId: string) => Promise<void>;
  maxSize?: number;
  accept?: string;
  maxFiles?: number;
  className?: string;
  readOnly?: boolean;
}

// Must match the server's allowlist in
// lib/proposals/local-attachment-storage.ts exactly.
const SERVER_ACCEPT =
  'image/jpeg,image/png,image/gif,image/webp,application/pdf,text/plain,' +
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document,' +
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,' +
  'application/vnd.openxmlformats-officedocument.presentationml.presentation,' +
  'application/msword,application/vnd.ms-excel,application/vnd.ms-powerpoint';

const MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/gif': '.gif',
  'image/webp': '.webp',
  'application/pdf': '.pdf',
  'text/plain': '.txt',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': '.xlsx',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': '.pptx',
  'application/msword': '.doc',
  'application/vnd.ms-excel': '.xls',
  'application/vnd.ms-powerpoint': '.ppt',
};

export function MediaAttachmentManager({
  attachments = [],
  onAttachmentAdd,
  onAttachmentRemove,
  maxSize = 10 * 1024 * 1024, // 10 MiB
  accept = SERVER_ACCEPT,
  maxFiles = 10,
  className = '',
  readOnly = false,
}: MediaAttachmentManagerProps) {
  const { toast } = useToast();
  const [isUploading, setIsUploading] = useState(false);
  const [brokenImages, setBrokenImages] = useState<Set<string>>(new Set());
  
  const onDrop = useCallback(async (acceptedFiles: File[]) => {
    if (attachments.length + acceptedFiles.length > maxFiles) {
      toast({
        title: 'Too many files',
        description: `You can only upload a maximum of ${maxFiles} files.`,
        variant: 'destructive',
      });
      return;
    }
    
    setIsUploading(true);
    
    try {
      for (const file of acceptedFiles) {
        await onAttachmentAdd(file);
      }
      
      toast({
        title: 'Files uploaded',
        description: `Successfully uploaded ${acceptedFiles.length} file(s).`,
      });
    } catch (error) {
      toast({
        title: 'Upload failed',
        description: error instanceof Error ? error.message : 'Failed to upload files.',
        variant: 'destructive',
      });
    } finally {
      setIsUploading(false);
    }
  }, [attachments.length, maxFiles, onAttachmentAdd, toast]);
  
  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    maxSize,
    accept: accept.split(',').reduce((acc, curr) => {
      const trimmed = curr.trim();
      if (trimmed.startsWith('.')) {
        (acc['application/octet-stream'] ??= []).push(trimmed);
      } else if (trimmed.includes('/')) {
        // Proper react-dropzone shape: { 'image/jpeg': ['.jpg', '.jpeg'] }
        (acc[trimmed] ??= []).push(MIME_TO_EXT[trimmed] ?? '');
      }
      return acc;
    }, {} as Record<string, string[]>),
    disabled: readOnly || isUploading || attachments.length >= maxFiles,
  });
  
  const handleRemove = async (id: string) => {
    try {
      await onAttachmentRemove(id);
      toast({
        title: 'File removed',
        description: 'Successfully removed the file.',
      });
    } catch (error) {
      toast({
        title: 'Removal failed',
        description: error instanceof Error ? error.message : 'Failed to remove file.',
        variant: 'destructive',
      });
    }
  };
  
  const isImage = (type: string) => type.startsWith('image/');
  
  return (
    <div className={cn('space-y-4', className)}>
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
        {attachments.map((attachment) => (
          <div 
            key={attachment.id}
            className="relative border rounded-md overflow-hidden group"
          >
            <div className="aspect-square bg-muted flex items-center justify-center">
              {isImage(attachment.type) && !brokenImages.has(attachment.id) ? (
                <img
                  src={attachment.thumbnailUrl || attachment.url}
                  alt={attachment.name}
                  className="object-cover w-full h-full"
                  onError={() =>
                    setBrokenImages((prev) => new Set(prev).add(attachment.id))
                  }
                />
              ) : isImage(attachment.type) ? (
                <ImageIcon className="h-10 w-10 text-muted-foreground" />
              ) : (
                <FileText className="h-10 w-10 text-muted-foreground" />
              )}
            </div>
            <div className="p-2 bg-background">
              <p className="text-sm font-medium truncate" title={attachment.name}>
                {attachment.name}
              </p>
              <p className="text-xs text-muted-foreground">
                {(attachment.size / 1024).toFixed(1)} KB
              </p>
            </div>
            {!readOnly && (
              <Button
                variant="destructive"
                size="icon"
                className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 transition-opacity"
                onClick={() => handleRemove(attachment.id)}
                aria-label={`Remove ${attachment.name}`}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            )}
          </div>
        ))}
        
        {!readOnly && attachments.length < maxFiles && (
          <div 
            {...getRootProps()} 
            className={cn(
              'border-2 border-dashed rounded-md flex flex-col items-center justify-center p-4 cursor-pointer hover:border-primary transition-colors aspect-square',
              isDragActive && 'border-primary bg-primary/5',
              (isUploading || attachments.length >= maxFiles) && 'opacity-50 cursor-not-allowed'
            )}
          >
            <input {...getInputProps()} />
            {isUploading ? (
              <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
            ) : (
              <>
                <FileUp className="h-8 w-8 text-muted-foreground mb-2" />
                <p className="text-sm text-center text-muted-foreground">
                  {isDragActive ? 'Drop files here' : 'Drag files or click to upload'}
                </p>
                <p className="text-xs text-center text-muted-foreground mt-1">
                  Up to {maxFiles} files, {(maxSize / (1024 * 1024)).toFixed(0)} MB each — images, PDF, text, or Office documents
                </p>
              </>
            )}
          </div>
        )}
      </div>
      
      {attachments.length > 0 && (
        <p className="text-sm text-muted-foreground">
          {attachments.length} of {maxFiles} files used
        </p>
      )}
    </div>
  );
}

export default MediaAttachmentManager;
