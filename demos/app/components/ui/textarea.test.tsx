import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Textarea } from './textarea';

describe('Textarea', () => {
  it('renders as a textarea element', () => {
    render(<Textarea data-testid="textarea" />);
    
    const textarea = screen.getByTestId('textarea');
    expect(textarea).toBeInTheDocument();
    expect(textarea.tagName).toBe('TEXTAREA');
    // Native textarea elements don't have role="textbox" by default
    expect(textarea).toHaveProperty('nodeName', 'TEXTAREA');
  });
  
  it('handles user input correctly', async () => {
    const user = userEvent.setup();
    render(<Textarea data-testid="textarea" />);
    
    const textarea = screen.getByTestId('textarea');
    await user.type(textarea, 'Hello, world!');
    
    expect(textarea).toHaveValue('Hello, world!');
  });
  
  it('passes through custom props', () => {
    render(
      <Textarea 
        data-testid="custom-textarea"
        className="custom-class"
        id="textarea-id"
        placeholder="Enter text here"
        rows={5}
        cols={40}
      />
    );
    
    const textarea = screen.getByTestId('custom-textarea');
    expect(textarea).toHaveClass('custom-class');
    expect(textarea).toHaveAttribute('id', 'textarea-id');
    expect(textarea).toHaveAttribute('placeholder', 'Enter text here');
    expect(textarea).toHaveAttribute('rows', '5');
    expect(textarea).toHaveAttribute('cols', '40');
  });
  
  it('handles disabled state', () => {
    render(<Textarea data-testid="disabled-textarea" disabled />);
    
    const textarea = screen.getByTestId('disabled-textarea');
    expect(textarea).toBeDisabled();
  });
  
  it('handles readonly state', () => {
    render(<Textarea data-testid="readonly-textarea" readOnly />);
    
    const textarea = screen.getByTestId('readonly-textarea');
    expect(textarea).toHaveAttribute('readonly');
  });
  
  it('handles onChange events', () => {
    const handleChange = jest.fn();
    render(<Textarea data-testid="textarea" onChange={handleChange} />);
    
    const textarea = screen.getByTestId('textarea');
    fireEvent.change(textarea, { target: { value: 'test input' } });
    
    expect(handleChange).toHaveBeenCalledTimes(1);
    expect(textarea).toHaveValue('test input');
  });
  
  it('handles default value', () => {
    render(<Textarea data-testid="textarea" defaultValue="Default text" />);
    
    const textarea = screen.getByTestId('textarea');
    expect(textarea).toHaveValue('Default text');
  });
});
