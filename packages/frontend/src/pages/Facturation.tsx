import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import api, { getTarifs, getFactures, getFacture, createPaiement, printFacture } from '../services/api';
import { useSnackbar } from '../components/Snackbar';
import PaymentModal from '../components/PaymentModal';
import { useMoney } from '../components/format';
import { useBranding } from '../components/BrandingProvider';
import { StatusBadge, type StatusTone } from '../components/StatusBadge';
import { buildPaymentReceiptHtml } from '../lib/receipt';
import { intlLocale, t } from '../i18n';
import { inTz } from '../lib/hospitalTime';

interface RefItem { code: string; libelle: string }
type PaymentMode = 'mobile_money' | 'carte' | 'virement' | 'especes' | 'assurance';

interface CaisseItem {
  id: number;
  entity_type: 'examen' | 'dispensation' | 'hospitalisation';
  label: string;
  montant: number | string | null;
  patient_id: number;
  patient_nom: string | null;
  patient_prenom: string | null;
  patient_telephone: string | null;
  date: string;
  entity_statut: string;
}

const INVOICE_TONE: Record<string, StatusTone> = { en_attente: 'waiting', partielle: 'progress', payee: 'done', annulee: 'cancelled' };
const QUICK_MODES: Array<{ mode: PaymentMode; icon: string; className: string }> = [
  { mode: 'especes', icon: 'bi-cash', className: 'btn-primary' },
  { mode: 'mobile_money', icon: 'bi-phone', className: 'btn-primary' },
  { mode: 'carte', icon: 'bi-credit-card', className: 'btn-primary' },
  { mode: 'assurance', icon: 'bi-shield-check', className: 'btn-secondary' },
  { mode: 'virement', icon: 'bi-bank', className: 'btn-secondary' },
];

export default function Facturation() {
  const fmt = useMoney();
  const { branding } = useBranding();
  const navigate = useNavigate();
  const [tab, setTab] = useState<'caisse' | 'factures' | 'tarifs' | 'detail'>('caisse');
  const { showSnackbar } = useSnackbar();
  const [caisseItems, setCaisseItems] = useState<CaisseItem[]>([]);
  const [tarifs, setTarifs] = useState<any[]>([]);
  const [factures, setFactures] = useState<any[]>([]);
  const [detail, setDetail] = useState<any>(null);
  const [modesPaiement, setModesPaiement] = useState<RefItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState<string | null>(null);
  const [paiementForm, setPaiementForm] = useState({ facture_id: 0, montant: '', mode_paiement: 'especes', reference: '' });
  // Last-payment banner: the snackbar disappears after a few seconds and is
  // easy to miss while the paid row vanishes from the list; this stays at
  // the top of the cash desk until dismissed or replaced.
  const [lastPayment, setLastPayment] = useState<{ libelle: string; montant: number; mode: string; at: Date } | null>(null);
  // Payment dialog for a cash-desk item (mode + target), with confirmation.
  const [paymentTarget, setPaymentTarget] = useState<{ examen: CaisseItem; mode: PaymentMode } | null>(null);

  useEffect(() => { loadAll(); }, []);

  const loadAll = async () => {
    try {
      const [tr, f, ci, mp] = await Promise.all([
        getTarifs(), getFactures(),
        api.get('/facturation/caisse').catch(() => ({ data: [] })),
        api.get('/reference-lists/mode_paiement').catch(() => ({ data: [] })),
      ]);
      setTarifs(tr.data); setFactures(f.data);
      setCaisseItems((ci.data || []) as unknown as CaisseItem[]);
      setModesPaiement(mp.data);
    } catch (err) { console.error(err); }
    finally { setLoading(false); }
  };

  // Reference-list label for a payment mode code ('mobile_money' → 'Mobile Money').
  const modeLabel = (code?: string | null) =>
    modesPaiement.find(m => m.code.toLowerCase() === String(code ?? '').toLowerCase())?.libelle ?? (code ? t(`billing.mode.${code}`) : '-');

  const onPaymentSuccess = (info: { mode: string; reference?: string; montant: number; assurance?: string; co_paiement?: number }) => {
    if (!paymentTarget) return;
    const { examen } = paymentTarget;
    setCaisseItems(prev => prev.filter(p => !(p.id === examen.id && p.entity_type === examen.entity_type)));
    const mode = info.assurance
      ? (info.co_paiement
        ? t('billing.insurance_copay', { name: info.assurance, amount: fmt(info.co_paiement) })
        : t('billing.insurance', { name: info.assurance }))
      : modeLabel(info.mode);
    setLastPayment({
      libelle: `${examen.label} — ${examen.patient_prenom ?? ''} ${examen.patient_nom ?? ''}`.trim(),
      montant: info.montant, mode, at: new Date(),
    });
    showSnackbar(t('billing.payment_saved_for', { label: examen.label }), 'success');
    setPaymentTarget(null);
    loadAll();
  };

  const viewDetail = async (id: number) => {
    try { const { data } = await getFacture(id); setDetail(data); setTab('detail'); }
    catch { showSnackbar(t('common.load_error'), 'error'); }
  };

  const reste = (f: any) => parseFloat(f.montant_total) - parseFloat(f.montant_paye);

  const handlePaiement = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const montant = parseFloat(paiementForm.montant);
      await createPaiement({ ...paiementForm, montant });
      const facture = factures.find(f => f.id === paiementForm.facture_id);
      const mode = modeLabel(paiementForm.mode_paiement);
      setLastPayment({
        libelle: facture
          ? t('billing.invoice_for', { numero: facture.numero, patient: `${facture.patient_prenom ?? ''} ${facture.patient_nom ?? ''}`.trim() })
          : t('billing.invoice_no', { numero: `#${paiementForm.facture_id}` }),
        montant, mode, at: new Date(),
      });
      showSnackbar(t('billing.payment_saved_amount', { amount: fmt(montant), mode }), 'success');
      setShowModal(null);
      viewDetail(paiementForm.facture_id);
      loadAll();
    } catch (err: any) {
      showSnackbar(err.response?.data?.error || t('billing.payment_error'), 'error');
    }
  };

  const printRecuPaiement = (facture: any, paiement: any, numero: number) => {
    const html = buildPaymentReceiptHtml({
      facture, paiement: { ...paiement, mode_paiement: modeLabel(paiement.mode_paiement) },
      numero, money: fmt, facilityName: branding.nom_etablissement,
    });
    const w = window.open('', '_blank');
    if (w) { w.document.write(html); w.document.close(); w.print(); }
  };

  if (loading) return <div className="loading"><div className="spinner"></div></div>;

  const statusBadge = (s: string) => <StatusBadge tone={INVOICE_TONE[s] ?? 'neutral'}>{t(`billing.status.${s}`)}</StatusBadge>;

  return (
    <div>
      <nav className="breadcrumb"><a href="/app">{t('common.home')}</a><span className="breadcrumb-separator">/</span><span>{t('billing.title')}</span></nav>
      <div className="page-header"><h1 className="page-title">{t('billing.title')}</h1>
        <div className="d-flex gap-1">
          {tab === 'tarifs' && <button className="btn-primary" onClick={() => navigate('/app/facturation/tarifs/nouveau')}><i className="bi bi-plus"></i> {t('billing.new_price')}</button>}
          {tab === 'factures' && <button className="btn-primary" onClick={() => navigate('/app/facturation/factures/nouvelle')}><i className="bi bi-plus"></i> {t('billing.new_invoice')}</button>}
        </div>
      </div>

      <div className="tabs tabs-scroll mb-2" role="tablist">
        <button role="tab" aria-selected={tab === 'caisse'} className={`tab-item ${tab === 'caisse' ? 'active' : ''}`} onClick={() => setTab('caisse')}>
          {t('billing.tab.cashdesk')} {caisseItems.length > 0 && <StatusBadge tone="waiting">{caisseItems.length}</StatusBadge>}
        </button>
        <button role="tab" aria-selected={tab === 'factures'} className={`tab-item ${tab === 'factures' ? 'active' : ''}`} onClick={() => setTab('factures')}>{t('billing.tab.invoices')}</button>
        <button role="tab" aria-selected={tab === 'tarifs'} className={`tab-item ${tab === 'tarifs' ? 'active' : ''}`} onClick={() => setTab('tarifs')}>{t('billing.tab.prices')}</button>
        {detail && <button role="tab" aria-selected={tab === 'detail'} className={`tab-item ${tab === 'detail' ? 'active' : ''}`} onClick={() => setTab('detail')}>{t('billing.invoice_no', { numero: detail.numero })}</button>}
      </div>

      {tab === 'caisse' && (
        <div>
          {lastPayment && (
            <div role="status" className="notification notification-success mb-2 notice-row">
              <i className="bi bi-check-circle-fill notice-icon"></i>
              <div className="notice-body">
                <strong>{t('billing.payment_saved')}</strong>
                <div className="notice-detail">
                  {t('billing.paid_by', { label: lastPayment.libelle, amount: fmt(lastPayment.montant), mode: lastPayment.mode })}
                  <span className="text-muted notice-time">{lastPayment.at.toLocaleTimeString(intlLocale(), inTz())}</span>
                </div>
              </div>
              <button className="btn-ghost btn-sm" onClick={() => setLastPayment(null)} title={t('common.close')} aria-label={t('common.close')}>
                <i className="bi bi-x-lg"></i>
              </button>
            </div>
          )}
          <p className="text-muted mb-2 page-intro">{t('billing.cashdesk_intro')}</p>
          <table className="data-table">
            <thead><tr>
              <th>{t('common.patient')}</th><th>{t('billing.phone')}</th><th>{t('common.type')}</th><th>{t('billing.item')}</th>
              <th>{t('common.date')}</th><th>{t('common.amount')}</th><th className="cell-actions">{t('billing.collect')}</th>
            </tr></thead>
            <tbody>
              {caisseItems.map(item => (
                <tr key={`${item.entity_type}-${item.id}`}>
                  <td className="fw-600">{item.patient_prenom} {item.patient_nom}</td>
                  <td>{item.patient_telephone || '-'}</td>
                  <td><StatusBadge tone={item.entity_type === 'examen' ? 'progress' : 'neutral'}>{t(`billing.kind.${item.entity_type}`)}</StatusBadge></td>
                  <td>{item.label}</td>
                  <td>{new Date(item.date).toLocaleDateString(intlLocale(), inTz())}</td>
                  <td className="fw-600">{item.montant ? fmt(Number(item.montant)) : '-'}</td>
                  <td>
                    {item.entity_type === 'examen' ? (
                      <div className="pay-buttons" role="group" aria-label={t('billing.collect')}>
                        {QUICK_MODES.map(q => (
                          <button key={q.mode} className={`${q.className} btn-sm`} title={t(`billing.mode.${q.mode}`)} onClick={() => setPaymentTarget({ examen: item, mode: q.mode })}>
                            <i className={`bi ${q.icon}`}></i> {t(`billing.mode_short.${q.mode}`)}
                          </button>
                        ))}
                      </div>
                    ) : (
                      <span className="text-muted" title={t('billing.billed_elsewhere_hint')}>
                        <i className="bi bi-arrow-right-circle"></i> {t('billing.billed_elsewhere')}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
              {caisseItems.length === 0 && (
                <tr><td colSpan={7} className="table-empty"><i className="bi bi-cash-stack"></i>{t('billing.nothing_pending')}</td></tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'factures' && (
        <table className="data-table">
          <thead><tr>
            <th>{t('billing.number')}</th><th>{t('common.date')}</th><th>{t('common.patient')}</th><th>{t('billing.total')}</th>
            <th>{t('billing.paid')}</th><th>{t('billing.due')}</th><th>{t('common.status')}</th><th><span className="sr-only">{t('common.actions')}</span></th>
          </tr></thead>
          <tbody>{factures.map((f: any) => (
            <tr key={f.id} className="row-link" onClick={() => viewDetail(f.id)}>
              <td className="fw-600"><button className="link-button" onClick={(e) => { e.stopPropagation(); viewDetail(f.id); }}>{f.numero}</button></td>
              <td>{new Date(f.date_facture).toLocaleDateString(intlLocale(), inTz())}</td><td>{f.patient_prenom} {f.patient_nom}</td>
              <td>{fmt(parseFloat(f.montant_total))}</td><td className="text-success">{fmt(parseFloat(f.montant_paye))}</td><td className="text-danger">{fmt(reste(f))}</td>
              <td>{statusBadge(f.statut)}</td>
              <td onClick={e => e.stopPropagation()}><button className="btn-icon" onClick={() => printFacture(f.id)} title={t('billing.print')} aria-label={t('billing.print')}><i className="bi bi-printer"></i></button></td>
            </tr>
          ))}{factures.length === 0 && <tr><td colSpan={8} className="table-empty">{t('billing.no_invoices')}</td></tr>}</tbody>
        </table>
      )}

      {tab === 'tarifs' && (
        <table className="data-table">
          <thead><tr><th>{t('billing.code')}</th><th>{t('billing.label')}</th><th>{t('billing.category')}</th><th>{t('common.amount')}</th></tr></thead>
          <tbody>{tarifs.map((tr: any) => (
            <tr key={tr.id}><td className="fw-600">{tr.code}</td><td>{tr.libelle}</td><td><StatusBadge tone="neutral">{tr.categorie}</StatusBadge></td><td className="fw-600">{fmt(parseFloat(tr.montant))}</td></tr>
          ))}{tarifs.length === 0 && <tr><td colSpan={4} className="table-empty">{t('billing.no_prices')}</td></tr>}</tbody>
        </table>
      )}

      {tab === 'detail' && detail && (
        <div>
          <div className="tile tile-padded mb-2">
            <div className="detail-head mb-2">
              <div>
                <h3 className="section-title">{t('billing.invoice_no', { numero: detail.numero })}</h3>
                <p className="text-muted">{detail.patient_prenom} {detail.patient_nom} — {new Date(detail.date_facture).toLocaleDateString(intlLocale(), inTz())}</p>
              </div>
              <div className="d-flex gap-1 flex-wrap align-center">
                {statusBadge(detail.statut)}
                <button className="btn-ghost btn-sm" onClick={() => printFacture(detail.id)}><i className="bi bi-printer"></i> {t('billing.print')}</button>
                {/* No payment on a settled or cancelled invoice (the server refuses it too). */}
                {detail.statut !== 'payee' && detail.statut !== 'annulee' && (
                  <button className="btn-primary btn-sm" onClick={() => { setPaiementForm({ facture_id: detail.id, montant: String(reste(detail)), mode_paiement: 'especes', reference: '' }); setShowModal('paiement'); }}>
                    <i className="bi bi-cash"></i> {t('billing.add_payment')}
                  </button>
                )}
              </div>
            </div>
            <table className="data-table">
              <thead><tr><th>{t('billing.item')}</th><th>{t('billing.qty')}</th><th>{t('billing.unit_price')}</th><th>{t('common.amount')}</th></tr></thead>
              <tbody>
                {detail.lignes?.map((l: any) => <tr key={l.id}><td>{l.libelle}</td><td>{l.quantite}</td><td>{fmt(parseFloat(l.prix_unitaire))}</td><td className="fw-600">{fmt(parseFloat(l.montant))}</td></tr>)}
                <tr className="row-total"><td colSpan={3} className="cell-right fw-600">{t('billing.total')}</td><td className="fw-600">{fmt(parseFloat(detail.montant_total))}</td></tr>
              </tbody>
            </table>
          </div>
          {detail.paiements?.length > 0 && (
            <div className="tile tile-padded">
              <h4 className="section-subtitle">{t('billing.history', { n: detail.paiements.length })}</h4>
              <table className="data-table">
                <thead><tr>
                  <th>{t('common.date')}</th><th>{t('common.amount')}</th><th>{t('billing.mode')}</th><th>{t('receipt.reference')}</th>
                  <th>{t('receipt.received_by')}</th><th>{t('receipt.notes')}</th><th><span className="sr-only">{t('common.actions')}</span></th>
                </tr></thead>
                <tbody>{detail.paiements.map((p: any, idx: number) => <tr key={p.id}>
                  <td>{new Date(p.date_paiement).toLocaleString(intlLocale(), inTz())}</td>
                  <td className="text-success fw-600">{fmt(parseFloat(p.montant))}</td>
                  <td><StatusBadge tone="neutral">{modeLabel(p.mode_paiement)}</StatusBadge></td>
                  <td className="text-small">{p.reference || '-'}</td>
                  <td>{p.recu_prenom} {p.recu_nom}</td>
                  <td className="text-small cell-truncate" title={p.notes || ''}>{p.notes || '-'}</td>
                  <td><button className="btn-icon" title={t('billing.print_receipt')} aria-label={t('billing.print_receipt')} onClick={() => printRecuPaiement(detail, p, idx + 1)}><i className="bi bi-printer"></i></button></td>
                </tr>)}</tbody>
              </table>
              <div className="totals-box">
                <div className="totals-row"><span>{t('billing.total_paid')}</span><span className="text-success fw-600">{fmt(detail.paiements.reduce((s: number, p: any) => s + parseFloat(p.montant), 0))}</span></div>
                <div className="totals-row"><span>{t('billing.due')}</span><span className="text-danger fw-600">{fmt(reste(detail))}</span></div>
              </div>
            </div>
          )}
        </div>
      )}

      {showModal === 'paiement' && detail && (
        <div className="modal-overlay" onClick={() => setShowModal(null)}>
          <div className="modal-container" role="dialog" aria-modal="true" aria-labelledby="pay-title" onClick={e => e.stopPropagation()}>
            <div className="modal-header"><h3 id="pay-title">{t('billing.new_payment')}</h3><button className="btn-icon" onClick={() => setShowModal(null)} title={t('common.close')} aria-label={t('common.close')}><i className="bi bi-x-lg"></i></button></div>
            <form onSubmit={handlePaiement}>
              <div className="modal-body">
                <p className="text-muted mb-2">{t('billing.due_now', { amount: fmt(reste(detail)) })}</p>
                <div className="grid-2">
                  <div className="form-group">
                    <label className="form-label" htmlFor="pay-amount">{t('common.amount')} *</label>
                    <input id="pay-amount" type="number" min="1" max={reste(detail)} step="any" className="form-input" value={paiementForm.montant} onChange={e => setPaiementForm({ ...paiementForm, montant: e.target.value })} required />
                  </div>
                  <div className="form-group">
                    <label className="form-label" htmlFor="pay-mode">{t('billing.mode')}</label>
                    <select id="pay-mode" className="form-select" value={paiementForm.mode_paiement} onChange={e => setPaiementForm({ ...paiementForm, mode_paiement: e.target.value })}>
                      {modesPaiement.map(m => <option key={m.code} value={m.code.toLowerCase()}>{m.libelle}</option>)}
                    </select>
                  </div>
                </div>
                <div className="form-group">
                  <label className="form-label" htmlFor="pay-ref">{t('receipt.reference')}</label>
                  <input id="pay-ref" type="text" className="form-input" value={paiementForm.reference} onChange={e => setPaiementForm({ ...paiementForm, reference: e.target.value })} placeholder={t('billing.reference_placeholder')} />
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn-secondary" onClick={() => setShowModal(null)}>{t('common.cancel')}</button>
                <button type="submit" className="btn-primary">{t('billing.save_payment')}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {paymentTarget && (
        <PaymentModal
          examenId={paymentTarget.examen.id}
          patientId={paymentTarget.examen.patient_id}
          patientName={`${paymentTarget.examen.patient_prenom ?? ''} ${paymentTarget.examen.patient_nom ?? ''}`.trim()}
          patientPhone={paymentTarget.examen.patient_telephone}
          montant={Number(paymentTarget.examen.montant ?? 0)}
          mode={paymentTarget.mode}
          onSuccess={onPaymentSuccess}
          onClose={() => setPaymentTarget(null)}
        />
      )}
    </div>
  );
}
