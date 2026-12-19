import type { ButtonHTMLAttributes, HTMLAttributes, ReactNode } from 'react';

export function Button({
  variant = 'brand',
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'brand' | 'outline' }) {
  return <button className={`btn btn-${variant} ${className}`.trim()} {...props} />;
}

export function Card({
  elevated,
  className = '',
  ...props
}: HTMLAttributes<HTMLDivElement> & { elevated?: boolean }) {
  return <div className={`card${elevated ? ' card-elevated' : ''} ${className}`.trim()} {...props} />;
}

export function Callout({
  tone = 'info',
  className = '',
  ...props
}: HTMLAttributes<HTMLDivElement> & { tone?: 'info' | 'warning' }) {
  return <div className={`callout${tone === 'warning' ? ' callout-warning' : ''} ${className}`.trim()} {...props} />;
}

export function Badge({
  accent,
  className = '',
  ...props
}: HTMLAttributes<HTMLSpanElement> & { accent?: boolean }) {
  return <span className={`badge${accent ? ' badge-accent' : ''} ${className}`.trim()} {...props} />;
}

export function Stat({ value, label }: { value: ReactNode; label: string }) {
  return (
    <div className="stat">
      <span className="stat-value">{value}</span>
      <span className="stat-label">{label}</span>
    </div>
  );
}
