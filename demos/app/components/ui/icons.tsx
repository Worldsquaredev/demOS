'use client';

import * as React from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  Bot,
  Check,
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  CreditCard,
  Download,
  FileText,
  HelpCircle,
  History,
  Image,
  Key,
  Laptop,
  Loader2,
  Lock,
  Moon,
  MoreVertical,
  PenLine,
  Plus,
  Save,
  Settings,
  ShieldCheck,
  SunMedium,
  Trash,
  User,
  Users,
  Vote,
  XCircle,
  X,
  type LucideIcon,
} from 'lucide-react';

export type Icon = LucideIcon;

const LogoIcon = (props: React.SVGProps<SVGSVGElement>) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    {...props}
  >
    <circle cx="12" cy="12" r="10" />
    <path d="M8 12h8" />
    <path d="M12 8v8" />
  </svg>
);

export const Icons = {
  logo: LogoIcon,
  close: X,
  spinner: Loader2,
  chevronLeft: ChevronLeft,
  chevronRight: ChevronRight,
  trash: Trash,
  post: FileText,
  page: FileText,
  media: Image,
  settings: Settings,
  billing: CreditCard,
  ellipsis: MoreVertical,
  add: Plus,
  warning: AlertTriangle,
  user: User,
  arrowRight: ArrowRight,
  help: HelpCircle,
  laptop: Laptop,
  sun: SunMedium,
  moon: Moon,
  lock: Lock,
  key: Key,
  bell: Bell,
  creditCard: CreditCard,
  check: Check,
  vote: Vote,
  save: Save,
  chevronDown: ChevronDown,
  download: Download,
  bot: Bot,
  users: Users,
  history: History,
  xCircle: XCircle,
  checkCircle: CheckCircle2,
  pen: PenLine,
  penLine: PenLine,
  copy: Copy,
  shieldCheck: ShieldCheck,
  alertCircle: AlertCircle,
};
