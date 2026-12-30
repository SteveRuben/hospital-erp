/**
 * Form builder (pass 5c).
 * - The options box split on every keystroke and dropped the trailing comma:
 *   a second option could never be typed.
 * - A new field reused the code of an existing one after a deletion, and the
 *   server refused the whole form ("Identifiant en doublon").
 * - Doctors and department heads reached a builder the server does not let
 *   them save.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AuthContext } from '../App';
import { nextFieldId, parseOptions } from '../lib/formBuilder';

const createFormulaire = vi.fn(async (d: unknown) => ({ data: { id: 9, nom: 'x', description: null, actif: true, schema: (d as { schema: unknown }).schema } }));
vi.mock('../services/api', () => ({
  listFormulaires: vi.fn(async () => ({ data: [{ id: 1, nom: 'Suivi diabète', description: null, actif: true, schema: { fields: [{ id: 'glycemie', label: 'Glycémie', type: 'number' }] } }] })),
  createFormulaire: (d: unknown) => createFormulaire(d),
  updateFormulaire: vi.fn(), deleteFormulaire: vi.fn(),
}));
vi.mock('../components/Snackbar', () => ({ useSnackbar: () => ({ showSnackbar: vi.fn() }) }));
vi.mock('../components/ConfirmDialog', () => ({ useConfirm: () => ({ confirm: vi.fn(async () => true) }) }));

const { default: Formulaires } = await import('../pages/Formulaires');
const renderAs = (role: string) => render(
  <AuthContext.Provider value={{ user: { id: 1, username: 'u', role }, loading: false, login: vi.fn(), logout: vi.fn() } as never}>
    <MemoryRouter><Formulaires /></MemoryRouter>
  </AuthContext.Provider>,
);

beforeEach(() => { createFormulaire.mockClear(); });

describe('form builder helpers', () => {
  it('parses options only on separators, keeping what is being typed', () => {
    expect(parseOptions('Oui, Non, ')).toEqual(['Oui', 'Non']);
    expect(parseOptions(' A ,B,,C ')).toEqual(['A', 'B', 'C']);
  });
  it('picks a field code no other field uses', () => {
    expect(nextFieldId([{ id: 'champ_2' }, { id: 'champ_3' }])).toBe('champ_1');
    expect(nextFieldId([{ id: 'champ_1' }, { id: 'champ_2' }])).toBe('champ_3');
  });
});

describe('form builder page', () => {
  it('lets an admin type several options for a list field', async () => {
    renderAs('admin');
    fireEvent.change(screen.getByLabelText(/^nom du formulaire|^form name/i), { target: { value: 'Dépistage' } });
    fireEvent.click(screen.getByTestId('add-field'));
    fireEvent.change(screen.getByLabelText(/^type du champ 1|^field 1 type/i), { target: { value: 'select' } });
    const opts = screen.getByLabelText(/options du champ 1|field 1 options/i) as HTMLInputElement;
    fireEvent.change(opts, { target: { value: 'Oui,' } });
    expect(opts.value).toBe('Oui,');
    fireEvent.change(opts, { target: { value: 'Oui, Non' } });
    fireEvent.click(screen.getByTestId('save-form'));
    await waitFor(() => expect(createFormulaire).toHaveBeenCalled());
    const sent = createFormulaire.mock.calls[0][0] as { schema: { fields: Array<{ options?: string[] }> } };
    expect(sent.schema.fields[0].options).toEqual(['Oui', 'Non']);
  });

  it('shows a doctor the forms read-only', async () => {
    renderAs('medecin');
    fireEvent.click(await screen.findByText('Suivi diabète'));
    expect(screen.queryByTestId('add-field')).toBeNull();
    expect(screen.queryByTestId('save-form')).toBeNull();
    expect(screen.getByText(/Glycémie/)).toBeInTheDocument();
  });
});
