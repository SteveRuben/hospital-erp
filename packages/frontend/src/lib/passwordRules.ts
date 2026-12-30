/** Same five rules as backend middleware/security.ts validatePassword, so a
 *  password the form accepts is never refused by the server (the reset
 *  dialog skipped the special-character rule). Labels: i18n `password.rule.<key>`. */
const SPECIAL = /[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/;

export type PasswordRuleKey = 'length' | 'upper' | 'lower' | 'digit' | 'special';

export function passwordRules(pwd: string): { key: PasswordRuleKey; ok: boolean }[] {
  return [
    { key: 'length', ok: pwd.length >= 8 },
    { key: 'upper', ok: /[A-Z]/.test(pwd) },
    { key: 'lower', ok: /[a-z]/.test(pwd) },
    { key: 'digit', ok: /[0-9]/.test(pwd) },
    { key: 'special', ok: SPECIAL.test(pwd) },
  ];
}

export const passwordValid = (pwd: string) => passwordRules(pwd).every(r => r.ok);
