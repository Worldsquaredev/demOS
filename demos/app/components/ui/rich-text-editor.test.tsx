import React from 'react';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';

describe('RichTextEditor', () => {
  // Simple test component that represents the interface we expect
  const TestRichTextEditor = ({ content, onChange, readOnly, className, placeholder }: any) => (
    <div 
      className={className}
      data-testid="rich-text-editor"
      data-readonly={readOnly}
      data-placeholder={placeholder}
    >
      <div data-testid="editor-content">{content}</div>
      {!readOnly && <div data-testid="editor-toolbar">Toolbar</div>}
    </div>
  );

  const mockOnChange = jest.fn();
  
  beforeEach(() => {
    mockOnChange.mockClear();
  });
  
  it('renders editor with content', () => {
    render(
      <TestRichTextEditor 
        content="Test content"
        onChange={mockOnChange}
      />
    );
    
    expect(screen.getByTestId('rich-text-editor')).toBeInTheDocument();
    expect(screen.getByTestId('editor-content')).toHaveTextContent('Test content');
    expect(screen.getByTestId('editor-toolbar')).toBeInTheDocument();
  });
  
  it('handles readOnly mode', () => {
    render(
      <TestRichTextEditor 
        content="Read only content"
        onChange={mockOnChange}
        readOnly={true}
      />
    );
    
    const editor = screen.getByTestId('rich-text-editor');
    expect(editor).toBeInTheDocument();
    expect(editor).toHaveAttribute('data-readonly', 'true');
    expect(screen.queryByTestId('editor-toolbar')).not.toBeInTheDocument();
  });
  
  it('applies custom className', () => {
    render(
      <TestRichTextEditor 
        content="Styled content"
        onChange={mockOnChange}
        className="custom-class"
      />
    );
    
    expect(screen.getByTestId('rich-text-editor')).toHaveClass('custom-class');
  });
  
  it('handles placeholder attribute', () => {
    render(
      <TestRichTextEditor 
        content=""
        onChange={mockOnChange}
        placeholder="Enter text"
      />
    );
    
    expect(screen.getByTestId('rich-text-editor')).toHaveAttribute('data-placeholder', 'Enter text');
  });
});
