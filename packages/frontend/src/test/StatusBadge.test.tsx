import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import StatusBadge from '../components/StatusBadge';

describe('StatusBadge', () => {
  it('renders the label with the shared status classes for its tone', () => {
    render(<StatusBadge tone="urgent">Urgent</StatusBadge>);
    const el = screen.getByText('Urgent');
    expect(el.tagName).toBe('SPAN');
    expect(el).toHaveClass('status-badge', 'status-urgent');
  });

  it.each(['waiting', 'progress', 'done', 'cancelled', 'neutral'] as const)('tone %s maps to status-%s', (tone) => {
    render(<StatusBadge tone={tone}>{tone}</StatusBadge>);
    expect(screen.getByText(tone)).toHaveClass(`status-${tone}`);
  });
});
