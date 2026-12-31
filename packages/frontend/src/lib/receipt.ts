import { intlLocale, t } from '../i18n';
import { inTz } from './hospitalTime';

/**
 * Printable payment receipt. Opened with window.open('') it shares the app's
 * origin, so every value typed by people (names, reference, notes) is
 * escaped. Amounts go through the caller's money formatter, which carries
 * the hospital's configured currency.
 */
export function escapeHtml(v: unknown): string {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

interface ReceiptInput {
  facture: { numero: string; montant_total: string | number; patient_prenom?: string | null; patient_nom?: string | null; paiements: Array<{ montant: string | number }> };
  paiement: { montant: string | number; date_paiement: string; mode_paiement?: string | null; reference?: string | null; recu_prenom?: string | null; recu_nom?: string | null; notes?: string | null };
  numero: number;
  money: (n: number) => string;
  facilityName: string;
}

export function buildPaymentReceiptHtml({ facture, paiement, numero, money, facilityName }: ReceiptInput): string {
  const e = escapeHtml;
  const totalPaye = facture.paiements.reduce((s, p) => s + Number(p.montant), 0);
  const total = Number(facture.montant_total);
  const reste = total - totalPaye;
  const n = facture.paiements.length;
  return `<!DOCTYPE html><html lang="${e(intlLocale())}"><head><meta charset="utf-8"><title>${e(t('receipt.title'))}</title>
<style>body{font-family:'IBM Plex Sans',sans-serif;margin:2rem;color:#161616;font-size:14px}
h1{font-size:1.25rem;font-weight:400}table{width:100%;border-collapse:collapse;margin:1rem 0}
th{background:#e0e0e0;padding:0.5rem;text-align:left;font-size:0.75rem;text-transform:uppercase}
td{padding:0.5rem;border-bottom:1px solid #e0e0e0}.r{text-align:right}
.header{display:flex;justify-content:space-between;border-bottom:2px solid #0f62fe;padding-bottom:1rem;margin-bottom:1rem}
.amount{font-size:1.5rem;font-weight:600;color:#0f62fe;text-align:center;margin:1.5rem 0}
.footer{margin-top:2rem;padding-top:1rem;border-top:1px solid #e0e0e0;font-size:0.75rem;color:#525252}
.badge{display:inline-block;padding:0.25rem 0.5rem;border-radius:4px;font-size:0.75rem;font-weight:600}
.badge-partial{background:#fcf4d6;color:#684e00}.badge-paid{background:#defbe6;color:#0e6027}
.paid{color:#0e6027}.due{color:#a2191f;font-weight:600}
@media print{body{margin:0}}</style></head><body>
<div class="header"><div><h1>${e(facilityName)}</h1><p>${e(t('receipt.number', { n: numero, total: n }))}</p><p>${e(t('receipt.invoice', { numero: facture.numero }))}</p></div>
<div class="r"><p>${e(t('receipt.date', { date: new Date(paiement.date_paiement).toLocaleString(intlLocale(), inTz()) }))}</p>
<p>${e(t('receipt.patient', { name: `${facture.patient_prenom ?? ''} ${facture.patient_nom ?? ''}`.trim() }))}</p></div></div>
<div class="amount">${e(money(Number(paiement.montant)))}</div>
<table><tbody>
<tr><td><strong>${e(t('receipt.mode'))}</strong></td><td>${e(paiement.mode_paiement)}</td></tr>
<tr><td><strong>${e(t('receipt.reference'))}</strong></td><td>${e(paiement.reference || '-')}</td></tr>
<tr><td><strong>${e(t('receipt.received_by'))}</strong></td><td>${e(`${paiement.recu_prenom ?? ''} ${paiement.recu_nom ?? ''}`.trim())}</td></tr>
${paiement.notes ? `<tr><td><strong>${e(t('receipt.notes'))}</strong></td><td>${e(paiement.notes)}</td></tr>` : ''}
</tbody></table>
<table><thead><tr><th>${e(t('receipt.summary'))}</th><th class="r">${e(t('common.amount'))}</th></tr></thead><tbody>
<tr><td>${e(t('receipt.total'))}</td><td class="r">${e(money(total))}</td></tr>
<tr><td>${e(t('receipt.paid_count', { n }))}</td><td class="r paid">${e(money(totalPaye))}</td></tr>
<tr><td><strong>${e(t('receipt.due'))}</strong></td><td class="r ${reste > 0 ? 'due' : 'paid'}">${e(money(reste))}</td></tr>
</tbody></table>
<p style="text-align:center;margin-top:1rem"><span class="badge ${reste <= 0 ? 'badge-paid' : 'badge-partial'}">${e(reste <= 0 ? t('receipt.settled') : t('receipt.partial'))}</span></p>
<div class="footer"><p>${e(t('receipt.footer', { name: facilityName, date: new Date().toLocaleString(intlLocale(), inTz()) }))}</p></div></body></html>`;
}
