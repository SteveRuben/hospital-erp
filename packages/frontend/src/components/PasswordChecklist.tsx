import { passwordRules } from '../lib/passwordRules';
import { t } from '../i18n';

/** Live checklist of the server's password rules (+ optional confirmation match). */
export function PasswordChecklist({ password, confirm }: { password: string; confirm?: string }) {
  const rules = passwordRules(password).map(r => ({ ok: r.ok, label: t(`password.rule.${r.key}`) }));
  if (confirm !== undefined) rules.push({ ok: password.length > 0 && password === confirm, label: t('password.rule.match') });
  return (
    <ul className="pwd-rules" aria-label={t('password.rules')}>
      {rules.map(r => (
        <li key={r.label} className={r.ok ? 'pwd-rule-ok' : undefined}>
          <i className={`bi ${r.ok ? 'bi-check-circle-fill' : 'bi-circle'}`} aria-hidden="true"></i> {r.label}
          <span className="sr-only">{r.ok ? t('password.ok') : t('password.missing')}</span>
        </li>
      ))}
    </ul>
  );
}
