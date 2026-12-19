'use client';

import { FileText, ImageIcon } from 'lucide-react';

interface DocumentPlaceholderProps {
  type: 'image' | 'pdf' | 'document';
  className?: string;
  label?: string;
}

export function DocumentPlaceholder({ 
  type = 'document',
  className = '',
  label
}: DocumentPlaceholderProps) {
  const getIcon = () => {
    switch (type) {
      case 'image':
        return <ImageIcon className="h-12 w-12 text-muted-foreground" />;
      case 'pdf':
        return <FileText className="h-12 w-12 text-muted-foreground" />;
      default:
        return <FileText className="h-12 w-12 text-muted-foreground" />;
    }
  };

  return (
    <div className={`bg-muted/30 rounded-md flex flex-col items-center justify-center p-6 ${className}`}>
      {getIcon()}
      {label && <p className="mt-2 text-sm text-muted-foreground">{label}</p>}
    </div>
  );
}
