/**
 * Self-service pages (pass 5c).
 * - Changing the password ends every session, the current one included, and
 *   the server hands back a fresh token. The page kept the old token, so a
 *   new user was sent back to the login screen right after the forced
 *   first-login change.
 * - The checklist skipped the special-character rule the server enforces.
 * - The profile labelled only 6 roles: a nurse, department head or super
 *   admin saw the raw code.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AuthContext } from '../App';

const post = vi.fn();
vi.mock('../services/api', () => ({ default: { post: (...a: unknown[]) => post(...a) }, updateMe: vi.fn() }));
vi.mock('../components/Snackbar', () => ({ useSnackbar: () => ({ showSnackbar: vi.fn() }) }));
vi.mock('../components/MentionHandleDialog', () => ({ default: () => null }));

const { default: ChangePassword } = await import('../pages/ChangePassword');
const { default: Profil } = await import('../pages/Profil');

const user = { id: 3, username: 'aline', role: 'infirmier', nom: 'Mbarga', prenom: 'Aline', must_change_password: true };
const renderWith = (ui: React.ReactNode, login = vi.fn(), u: object = user) => render(
  <AuthContext.Provider value={{ user: u, loading: false, login, logout: vi.fn() } as never}>
    <MemoryRouter>{ui}</MemoryRouter>
  </AuthContext.Provider>,
);
const fill = (label: RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

beforeEach(() => { post.mockReset(); });

describe('change password', () => {
  it('keeps the button off until the special-character rule is met', () => {
    renderWith(<ChangePassword />);
    fill(/actuel|current/i, 'Ancien1!');
    fill(/^nouveau|^new/i, 'Abcdefg1');
    fill(/confirm/i, 'Abcdefg1');
    expect(screen.getByTestId('change-password-submit')).toBeDisabled();
    fill(/^nouveau|^new/i, 'Abcdefg1!');
    fill(/confirm/i, 'Abcdefg1!');
    expect(screen.getByTestId('change-password-submit')).not.toBeDisabled();
  });

  it('clears the forced-change flag; the server renews the session cookie itself', async () => {
    post.mockResolvedValue({ data: { message: 'ok' } });
    const login = vi.fn();
    renderWith(<ChangePassword />, login);
    fill(/actuel|current/i, 'Ancien1!');
    fill(/^nouveau|^new/i, 'Abcdefg1!');
    fill(/confirm/i, 'Abcdefg1!');
    fireEvent.click(screen.getByTestId('change-password-submit'));
    await waitFor(() => expect(login).toHaveBeenCalled());
    expect(login.mock.calls[0]).toHaveLength(1);
    expect(localStorage.getItem('token')).toBeNull();
    expect(login.mock.calls[0][0]).toMatchObject({ must_change_password: false });
  });
});

describe('two-factor from the profile', () => {
  it('sets it up on the page instead of sending to the admin-only security page', async () => {
    post.mockImplementation(async (url: string) => url === '/auth/mfa/setup' ? { data: { qrCode: 'data:image/png;base64,AAAA', secret: 'JBSWY3DP' } } : { data: { message: 'ok' } });
    const login = vi.fn();
    renderWith(<Profil />, login, { ...user, mfa_enabled: false });
    fireEvent.click(screen.getByTestId('mfa-open'));
    expect(await screen.findByTestId('mfa-secret')).toHaveTextContent('JBSWY3DP');
    fireEvent.change(screen.getByLabelText(/code/i), { target: { value: '123456' } });
    fireEvent.click(screen.getByTestId('mfa-submit'));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/auth/mfa/verify', { token: '123456' }));
    expect(login.mock.calls.at(-1)![0]).toMatchObject({ mfa_enabled: true });
  });

  it('turning it off sends the password and a current code', async () => {
    post.mockResolvedValue({ data: { message: 'ok' } });
    renderWith(<Profil />, vi.fn(), { ...user, mfa_enabled: true });
    fireEvent.click(screen.getByTestId('mfa-open'));
    fireEvent.change(screen.getByLabelText(/mot de passe|password/i), { target: { value: 'Right1!pw' } });
    fireEvent.change(screen.getByLabelText(/code/i), { target: { value: '654321' } });
    fireEvent.click(screen.getByTestId('mfa-submit'));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/auth/mfa/disable', { password: 'Right1!pw', mfa_token: '654321' }));
  });
});

describe('profile', () => {
  it.each(['infirmier', 'chef_pole', 'super_admin'])('names the %s role instead of showing its code', (role) => {
    renderWith(<Profil />, vi.fn(), { ...user, role });
    const field = screen.getByLabelText(/rôle|role/i) as HTMLInputElement;
    expect(field.value).not.toBe(role);
    expect(field.value.length).toBeGreaterThan(0);
  });
});
