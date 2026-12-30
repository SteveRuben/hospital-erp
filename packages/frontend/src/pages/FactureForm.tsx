import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { getTarifs, createFacture } from '../services/api';
import { useSnackbar } from '../components/Snackbar';
import PatientTypeahead from '../components/PatientTypeahead';
import { useMoney } from '../components/format';
import { t } from '../i18n';

interface Ligne {
  tarif_id: string;
  libelle: string;
  quantite: number;
  prix_unitaire: number;
}


export default function FactureForm() {
  const fmt = useMoney();
  const navigate = useNavigate();
  const { showSnackbar } = useSnackbar();
  const [patientId, setPatientId] = useState('');
  const [lignes, setLignes] = useState<Ligne[]>([{ tarif_id: '', libelle: '', quantite: 1, prix_unitaire: 0 }]);
  const [notes, setNotes] = useState('');
  const [tarifs, setTarifs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    getTarifs().then(({ data }) => setTarifs(data)).catch(() => {}).finally(() => setLoading(false));
  }, []);

  const total = lignes.reduce((s, l) => s + l.prix_unitaire * l.quantite, 0);

  const addLigne = () => setLignes([...lignes, { tarif_id: '', libelle: '', quantite: 1, prix_unitaire: 0 }]);
  const removeLigne = (i: number) => setLignes(lignes.filter((_, idx) => idx !== i));
  const updateLigne = (i: number, field: keyof Ligne, value: string | number) => {
    const next = [...lignes];
    (next[i] as any)[field] = value;
    if (field === 'tarif_id' && value) {
      const t = tarifs.find((t: any) => t.id === Number(value));
      if (t) { next[i].libelle = t.libelle; next[i].prix_unitaire = parseFloat(t.montant); }
    }
    setLignes(next);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const valid = lignes.filter(l => l.libelle && l.prix_unitaire > 0);
    if (!patientId) { showSnackbar(t('invoice_form.patient_req'), 'warning'); return; }
    if (valid.length === 0) { showSnackbar(t('invoice_form.line_req'), 'warning'); return; }
    setSubmitting(true);
    setError('');
    try {
      await createFacture({ patient_id: Number(patientId), lignes: valid, notes: notes || undefined });
      showSnackbar(t('invoice_form.created'), 'success');
      navigate('/app/facturation');
    } catch (err: any) { setError(err.response?.data?.error || t('common.save_error')); }
    finally { setSubmitting(false); }
  };

  if (loading) return <div className="loading"><div className="spinner"></div></div>;

  return (
    <div>
      <nav className="breadcrumb">
        <a href="/app">{t('common.home')}</a><span className="breadcrumb-separator">/</span>
        <a href="/app/facturation">{t('billing.title')}</a><span className="breadcrumb-separator">/</span>
        <span>{t('invoice_form.title')}</span>
      </nav>
      <div className="page-header"><h1 className="page-title">{t('invoice_form.title')}</h1></div>

      {error && <div className="notification notification-error mb-2"><i className="bi bi-exclamation-triangle"></i><span>{error}</span></div>}

      <div className="tile tile-roomy">
        <form onSubmit={handleSubmit}>
          <div className="form-group">
            <label className="form-label">{t('common.patient')} *</label>
            <PatientTypeahead value={patientId} onChange={id => setPatientId(id)} required autoFocus />
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor="invoice-notes">{t('receipt.notes')}</label>
            <textarea id="invoice-notes" className="form-input" rows={2} value={notes} onChange={e => setNotes(e.target.value)} placeholder={t('invoice_form.notes_placeholder')} />
          </div>

          <div className="invoice-lines">
            <div className="d-flex justify-between align-center mb-1">
              <h4 className="section-subtitle">{t('invoice_form.lines')}</h4>
              <button type="button" className="btn-ghost btn-sm" onClick={addLigne}><i className="bi bi-plus"></i> {t('invoice_form.add_line')}</button>
            </div>

            {lignes.map((l, i) => (
              <div key={i} className="invoice-line">
                <select className="form-select line-price" aria-label={t('invoice_form.price_list')} value={l.tarif_id} onChange={e => updateLigne(i, 'tarif_id', e.target.value)}>
                  <option value="">{t('invoice_form.price_optional')}</option>
                  {tarifs.map((tr: any) => <option key={tr.id} value={tr.id}>{tr.code} - {tr.libelle}</option>)}
                </select>
                <input type="text" className="form-input line-label" aria-label={t('billing.item')} value={l.libelle} onChange={e => updateLigne(i, 'libelle', e.target.value)} placeholder={t('billing.item')} />
                <input type="number" className="form-input line-qty" aria-label={t('billing.qty')} value={l.quantite} onChange={e => updateLigne(i, 'quantite', parseInt(e.target.value) || 1)} min={1} />
                <input type="number" className="form-input line-unit" aria-label={t('billing.unit_price')} value={l.prix_unitaire || ''} onChange={e => updateLigne(i, 'prix_unitaire', parseFloat(e.target.value) || 0)} placeholder={t('billing.unit_price')} min="0" />
                <span className="line-amount">{fmt(l.prix_unitaire * l.quantite)}</span>
                {lignes.length > 1
                  ? <button type="button" className="btn-icon line-remove" onClick={() => removeLigne(i)} title={t('invoice_form.remove_line')} aria-label={t('invoice_form.remove_line')}><i className="bi bi-x"></i></button>
                  : <span className="line-remove" />}
              </div>
            ))}

            <div className="invoice-total">{t('invoice_form.total', { amount: fmt(total) })}</div>
          </div>

          <div className="form-actions">
            <button type="button" className="btn-secondary" onClick={() => navigate('/app/facturation')}>{t('common.cancel')}</button>
            <button type="submit" className="btn-primary" disabled={submitting}>
              {submitting ? t('common.saving') : t('invoice_form.create')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
