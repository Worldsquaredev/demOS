import React from 'react';
import './styles.css';

export interface TypographyProps {
  /**
   * Typography content
   */
  children: React.ReactNode;
  /**
   * Typography variant
   */
  variant?: 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6' | 'body1' | 'body2' | 'caption' | 'overline';
  /**
   * Text alignment
   */
  align?: 'left' | 'center' | 'right';
  /**
   * Text color
   */
  color?: 'primary' | 'secondary' | 'error' | 'warning' | 'info' | 'success';
  /**
   * Additional CSS class names
   */
  className?: string;
  /**
   * HTML element to render
   */
  component?: React.ElementType;
}

/**
 * Typography component for text display
 */
export const Typography = ({
  children,
  variant = 'body1',
  align = 'left',
  color,
  className = '',
  component,
  ...props
}: TypographyProps) => {
  const baseClass = 'socra-typography';
  const variantClass = `${baseClass}--${variant}`;
  const alignClass = align !== 'left' ? `${baseClass}--align-${align}` : '';
  const colorClass = color ? `${baseClass}--color-${color}` : '';
  const classes = [baseClass, variantClass, alignClass, colorClass, className]
    .filter(Boolean)
    .join(' ');

  // Handle custom component if provided
  if (component) {
    // Use type assertion to tell TypeScript this is a valid JSX element type
    const CustomTag = component as React.ComponentType<any>;
    return (
      <CustomTag className={classes} {...props}>
        {children}
      </CustomTag>
    );
  }

  // Render the appropriate HTML element based on variant
  switch (variant) {
    case 'h1':
      return <h1 className={classes} {...props}>{children}</h1>;
    case 'h2':
      return <h2 className={classes} {...props}>{children}</h2>;
    case 'h3':
      return <h3 className={classes} {...props}>{children}</h3>;
    case 'h4':
      return <h4 className={classes} {...props}>{children}</h4>;
    case 'h5':
      return <h5 className={classes} {...props}>{children}</h5>;
    case 'h6':
      return <h6 className={classes} {...props}>{children}</h6>;
    case 'caption':
    case 'overline':
      return <span className={classes} {...props}>{children}</span>;
    case 'body1':
    case 'body2':
    default:
      return <p className={classes} {...props}>{children}</p>;
  }
};
