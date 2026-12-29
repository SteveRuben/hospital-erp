import { useState, useEffect } from 'react';
import { getLocale, setLocale, availableLocales, Locale } from '../i18n';

const PHONE = '(max-width: 768px)';
const isPhone = () => typeof window.matchMedia === 'function' && window.matchMedia(PHONE).matches;

export default function LocaleSelector() {
  const [current, setCurrent] = useState<Locale>(getLocale());
  // Full names do not fit the phone header ("Englis"): show FR/EN/ES/PT there.
  const [phone, setPhone] = useState(isPhone);

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia(PHONE);
    const onChange = () => setPhone(mq.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  useEffect(() => {
    const handler = () => setCurrent(getLocale());
    window.addEventListener('locale-changed', handler);
    return () => window.removeEventListener('locale-changed', handler);
  }, []);

  const handleChange = (locale: Locale) => {
    setLocale(locale);
    setCurrent(locale);
    // No reload — components using useTranslation() rerender on locale-changed.
  };

  return (
    <select
      value={current}
      onChange={e => handleChange(e.target.value as Locale)}
      title="Langue"
      className="header-locale"
    >
      {availableLocales.map(l => (
        <option key={l.code} value={l.code} title={l.label}>{phone ? l.code.toUpperCase() : l.label}</option>
      ))}
    </select>
  );
}