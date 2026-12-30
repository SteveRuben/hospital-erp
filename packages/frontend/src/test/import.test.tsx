/**
 * User import: the server gives every imported account a unique random
 * password and returns them once as credentials_csv. The page never offered
 * that file and still said the password was "Changeme1", so the new accounts
 * were unreachable.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const importFile = vi.fn(async () => ({ data: { imported: 2, total: 2, errors: [], credentials_csv: '\ufeffusername,password\nanna,Xy7!pQ\nbob,Zr4$kL', note: 'n' } }));
vi.mock('../services/api', () => ({ importFile, downloadTemplate: vi.fn() }));

const { default: Import } = await import('../pages/Import');

describe('user import', () => {
  it('offers the generated passwords for download, and never mentions Changeme1', async () => {
    const createObjectURL = vi.fn(() => 'blob:x');
    Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() });
    const { container } = render(<MemoryRouter><Import /></MemoryRouter>);
    fireEvent.click(screen.getByTestId('import-type-users'));
    expect(container.textContent).not.toMatch(/Changeme1/);

    const input = container.querySelector('input[type=file]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File(['username,role\nanna,medecin'], 'u.csv', { type: 'text/csv' })] } });
    fireEvent.click(screen.getByTestId('import-submit'));

    const btn = await screen.findByTestId('download-credentials');
    fireEvent.click(btn);
    expect(createObjectURL).toHaveBeenCalledTimes(1);
  });

  it('accepts only the formats the server takes', () => {
    const { container } = render(<MemoryRouter><Import /></MemoryRouter>);
    expect((container.querySelector('input[type=file]') as HTMLInputElement).accept).toBe('.csv,.txt');
  });
});
