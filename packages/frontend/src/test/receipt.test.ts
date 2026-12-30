import { describe, it, expect } from 'vitest';
import { buildPaymentReceiptHtml, escapeHtml } from '../lib/receipt';

const money = (n: number) => `${n} EUR`;
const facture = {
  numero: 'FAC-0007', montant_total: '10000', patient_prenom: 'Aïcha', patient_nom: '<img src=x onerror=alert(1)>',
  paiements: [{ montant: '4000' }, { montant: '2500' }],
};
const paiement = { montant: '2500', date_paiement: '2026-12-30T09:15:00Z', mode_paiement: 'especes',
  reference: '"><script>steal()</script>', recu_prenom: 'Awa', recu_nom: 'Diallo', notes: '<b>reste</b>' };

describe('payment receipt', () => {
  const html = buildPaymentReceiptHtml({ facture, paiement, numero: 2, money, facilityName: 'Clinique <Espoir>' });

  it('escapes every value that comes from people', () => {
    expect(html).not.toContain('<img src=x');
    expect(html).not.toContain('<script>steal');
    expect(html).not.toContain('<b>reste</b>');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(html).toContain('Clinique &lt;Espoir&gt;');
  });

  it('uses the hospital currency, never a hard-coded XOF', () => {
    expect(html).not.toContain('XOF');
    expect(html).toContain('2500 EUR');   // this payment
    expect(html).toContain('6500 EUR');   // paid so far
    expect(html).toContain('3500 EUR');   // still owed
  });

  it('escapeHtml covers the five special characters', () => {
    expect(escapeHtml(`<a href="x">'&'</a>`)).toBe('&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;');
  });
});
