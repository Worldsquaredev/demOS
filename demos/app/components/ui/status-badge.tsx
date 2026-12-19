import { cn } from '@/lib/utils';

interface StatusBadgeProps {
  status: 'draft' | 'in_review' | 'published' | 'archived' | string;
  className?: string;
}

export function StatusBadge({ status, className }: StatusBadgeProps) {
  const statusConfig = {
    draft: { label: 'Draft', color: 'bg-gray-100 text-gray-800' },
    in_review: { label: 'In Review', color: 'bg-blue-100 text-blue-800' },
    published: { label: 'Published', color: 'bg-green-100 text-green-800' },
    archived: { label: 'Archived', color: 'bg-gray-100 text-gray-800' },
  };

  const config = statusConfig[status as keyof typeof statusConfig] || statusConfig.draft;

  return (
    <span 
      className={cn(
        'inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium',
        config.color,
        className
      )}
    >
      {config.label}
    </span>
  );
}

interface RoleBadgeProps {
  role: 'admin' | 'editor' | 'viewer' | string;
  className?: string;
}

export function RoleBadge({ role, className }: RoleBadgeProps) {
  const roleConfig = {
    admin: { label: 'Admin', color: 'bg-purple-100 text-purple-800' },
    editor: { label: 'Editor', color: 'bg-blue-100 text-blue-800' },
    viewer: { label: 'Viewer', color: 'bg-gray-100 text-gray-800' },
  };

  const config = roleConfig[role as keyof typeof roleConfig] || roleConfig.viewer;

  return (
    <span 
      className={cn(
        'inline-flex items-center px-2 py-0.5 rounded text-xs font-medium',
        config.color,
        className
      )}
    >
      {config.label}
    </span>
  );
}
