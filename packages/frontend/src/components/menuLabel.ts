import fr from '../i18n/fr.json';
import en from '../i18n/en.json';
import es from '../i18n/es.json';
import pt from '../i18n/pt.json';
import { t } from '../i18n';

const DICTS: Array<Record<string, string>> = [fr, en, es, pt];

/**
 * Sidebar label for a menu_config row. Rows keep the seeded French label
 * unless an admin renamed them: a stock label (equal to the module's text in
 * any language) follows the user's language, a custom one is shown as typed.
 */
export function menuLabel(module: string, label: string): string {
  const key = `module.${module.replace(/-/g, '_')}`;
  if (!(key in fr)) return label;
  const stock = DICTS.some((d) => d[key] === label);
  return stock ? t(key) : label;
}
