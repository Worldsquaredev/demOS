// Mock for @/components/ui/dropdown-menu
import * as React from 'react';

type DropdownProps = { children?: React.ReactNode };
type DropdownItemProps = { children?: React.ReactNode; onClick?: () => void };

export const DropdownMenu: React.FC<DropdownProps> = ({ children }) => (
  <div data-testid="dropdown-menu">{children}</div>
);
export const DropdownMenuTrigger: React.FC<DropdownProps> = ({ children }) => (
  <div data-testid="dropdown-trigger">{children}</div>
);
export const DropdownMenuContent: React.FC<DropdownProps> = ({ children }) => (
  <div data-testid="dropdown-content">{children}</div>
);
export const DropdownMenuItem: React.FC<DropdownItemProps> = ({ children, onClick }) => (
  <div data-testid={`menu-item-${children ? children.toString().toLowerCase().replace(/\s+/g, '-') : ''}`}
    onClick={onClick}
    role="menuitem"
    tabIndex={0}
    style={{ cursor: onClick ? 'pointer' : 'default' }}
  >
    {children}
  </div>
);
export const DropdownMenuLabel: React.FC<DropdownProps> = ({ children }) => (
  <div data-testid="dropdown-label">{children}</div>
);
export const DropdownMenuSeparator: React.FC = () => <div data-testid="dropdown-separator" />;
export const DropdownMenuShortcut: React.FC<DropdownProps> = ({ children }) => (
  <div data-testid="dropdown-shortcut">{children}</div>
);
export const DropdownMenuGroup: React.FC<DropdownProps> = ({ children }) => (
  <div data-testid="dropdown-group">{children}</div>
);
export const DropdownMenuPortal: React.FC<DropdownProps> = ({ children }) => (
  <div data-testid="dropdown-portal">{children}</div>
);
export const DropdownMenuSub: React.FC<DropdownProps> = ({ children }) => (
  <div data-testid="dropdown-sub">{children}</div>
);
export const DropdownMenuSubContent: React.FC<DropdownProps> = ({ children }) => (
  <div data-testid="dropdown-sub-content">{children}</div>
);
export const DropdownMenuSubTrigger: React.FC<DropdownProps> = ({ children }) => (
  <div data-testid="dropdown-sub-trigger">{children}</div>
);
// Optionally add displayName for test selectors
DropdownMenuSubTrigger.displayName = 'DropdownMenuSubTrigger';
DropdownMenuSubContent.displayName = 'DropdownMenuSubContent';
