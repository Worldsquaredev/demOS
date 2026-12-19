import React from 'react';
import './styles.css';

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  /**
   * Input label
   */
  label?: string;
  /**
   * Helper text
   */
  helperText?: string;
  /**
   * Error state
   */
  error?: boolean;
  /**
   * Error message
   */
  errorMessage?: string;
  /**
   * Input size variant
   */
  sizeVariant?: 'small' | 'medium' | 'large';
  /**
   * Full width input
   */
  fullWidth?: boolean;
  /**
   * Additional CSS class names
   */
  className?: string;
}

/**
 * Input component for text entry
 */
export const Input = ({
  label,
  helperText,
  error = false,
  errorMessage,
  sizeVariant = 'medium',
  fullWidth = false,
  className = '',
  id,
  ...props
}: InputProps) => {
  const inputId = id || `socra-input-${Math.random().toString(36).substring(2, 9)}`;
  const baseClass = 'socra-input';
  const containerClass = 'socra-input-container';
  const sizeClass = `${baseClass}--${sizeVariant}`;
  const errorClass = error ? `${baseClass}--error` : '';
  const widthClass = fullWidth ? `${baseClass}--full-width` : '';
  const inputClasses = [baseClass, sizeClass, errorClass, widthClass, className]
    .filter(Boolean)
    .join(' ');
  const containerClasses = [containerClass, widthClass]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={containerClasses}>
      {label && <label htmlFor={inputId} className="socra-input-label">{label}</label>}
      <input
        id={inputId}
        className={inputClasses}
        aria-invalid={error}
        {...props}
      />
      {helperText && !error && (
        <div className="socra-input-helper-text">{helperText}</div>
      )}
      {error && errorMessage && (
        <div className="socra-input-error-message">{errorMessage}</div>
      )}
    </div>
  );
};
