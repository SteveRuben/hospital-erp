/**
 * A 401 means "staff session over" everywhere except the patient portal,
 * where it means "wrong or expired code". Before, a patient who mistyped the
 * code was sent to the staff sign-in page with "session expired".
 */
import { describe, it, expect } from 'vitest';
import { redirectsOn401 } from '../services/api';

describe('which 401s end the staff session', () => {
  it('a staff request does', () => {
    expect(redirectsOn401('/patients')).toBe(true);
    expect(redirectsOn401('/auth/me')).toBe(true);
  });

  it('a patient portal request does not: the portal shows its own message', () => {
    expect(redirectsOn401('/portail/verify-otp')).toBe(false);
    expect(redirectsOn401('/portail/mes-rdv')).toBe(false);
    expect(redirectsOn401('/api/portail/rdv')).toBe(false);
  });

  it('nor a request made from the portal page', () => {
    expect(redirectsOn401('/settings/branding', '/portail')).toBe(false);
  });
});
