/** "Oui, Non, " → ["Oui", "Non"]. Parsed when saving, not on every keystroke
 *  (that ate the comma being typed). */
export function parseOptions(text: string): string[] {
  return text.split(',').map(o => o.trim()).filter(Boolean);
}

/** First champ_<n> no field uses (a count-based code collided after a deletion). */
export function nextFieldId(fields: Array<{ id: string }>): string {
  const used = new Set(fields.map(f => f.id));
  let n = 1;
  while (used.has(`champ_${n}`)) n++;
  return `champ_${n}`;
}
