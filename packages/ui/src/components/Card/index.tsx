import React from 'react';
import './styles.css';

export interface CardProps {
  /**
   * Card contents
   */
  children: React.ReactNode;
  /**
   * Card variant
   */
  variant?: 'default' | 'outlined' | 'elevated';
  /**
   * Additional CSS class names
   */
  className?: string;
  /**
   * Optional onClick handler
   */
  onClick?: () => void;
}

/**
 * Card component for containing content
 */
export const Card = ({
  children,
  variant = 'default',
  className = '',
  ...props
}: CardProps) => {
  const baseClass = 'socra-card';
  const variantClass = `${baseClass}--${variant}`;
  const classes = [baseClass, variantClass, className]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={classes} {...props}>
      {children}
    </div>
  );
};
