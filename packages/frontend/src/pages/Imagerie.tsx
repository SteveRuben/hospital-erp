import { useState, useEffect, useRef } from 'react';
import { getMedecins } from '../services/api';
import PatientTypeahead from '../components/PatientTypeahead';
import { useSnackbar } from '../components/Snackbar';
import api from '../services/api';
import type { Medecin } from '../types';
import { intlLocale, t } from '../i18n';
import { imageFilePath, openPatientFile, usePatientFileUrl } from '../lib/patientFiles';
import { inTz } from '../lib/hospitalTime';

interface RefItem { code: string; libelle: string }
interface ImageRow {
  id: number; type_examen: string | null; description: string | null; date_examen: string;
  fichier_nom: string | null; fichier_type: string | null; medecin_nom: string | null; medecin_prenom: string | null;
}

const EMPTY_FORM = { patient_id: '', type_examen: '', description: '', date_examen: '', medecin_id: '' };
const isImage = (type: string | null) => !!type?.startsWith('image/');
const errorOf = (err: unknown) => (err as { response?: { data?: { error?: string } } }).response?.data?.error;

/** Image preview fetched with the session (files are not public). */
function Preview({ image, className }: { image: ImageRow; className: string }) {
  const url = usePatientFileUrl(isImage(image.fichier_type) ? imageFilePath(image.id) : null);
  if (!isImage(image.fichier_type)) {
    return <div className={`${className} imaging-file`}><i className="bi bi-file-medical"></i><span className="text-small">{image.fichier_nom}</span></div>;
  }
  return url
    ? <img className={className} src={url} alt={image.description || image.type_examen || ''} />
    : <div className={`${className} imaging-file`}><div className="spinner"></div></div>;
}

export default function Imagerie() {
  const { showSnackbar } = useSnackbar();
  const [images, setImages] = useState<ImageRow[]>([]);
  const [medecins, setMedecins] = useState<Medecin[]>([]);
  const [typeExamens, setTypeExamens] = useState<RefItem[]>([]);
  const [selectedPatient, setSelectedPatient] = useState('');
  const [loading, setLoading] = useState(false);
  const [showModal, setShowModal] = useState(false);
  const [viewer, setViewer] = useState<ImageRow | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    Promise.all([getMedecins(), api.get('/reference-lists/type_imagerie').catch(() => ({ data: [] }))])
      .then(([m, ty]) => { setMedecins(m.data); setTypeExamens(ty.data); })
      .catch(err => console.error(err));
  }, []);
  useEffect(() => { if (selectedPatient) void loadImages(selectedPatient); }, [selectedPatient]);

  const loadImages = async (patientId: string) => {
    setLoading(true);
    try { const { data } = await api.get(`/imagerie/${patientId}`); setImages(data); }
    catch { showSnackbar(t('common.load_error'), 'error'); }
    finally { setLoading(false); }
  };

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    const file = fileRef.current?.files?.[0];
    if (!file || !form.patient_id) { showSnackbar(t('imaging.file_required'), 'warning'); return; }
    const formData = new FormData();
    formData.append('file', file);
    Object.entries(form).forEach(([k, v]) => { if (v) formData.append(k, v); });
    try {
      await api.post('/imagerie', formData, { headers: { 'Content-Type': 'multipart/form-data' } });
      showSnackbar(t('imaging.uploaded'), 'success');
      setShowModal(false);
      // Show the patient the file was added for.
      if (selectedPatient === form.patient_id) void loadImages(selectedPatient); else setSelectedPatient(form.patient_id);
      setForm(EMPTY_FORM);
    } catch (err) { showSnackbar(errorOf(err) || t('common.save_error'), 'error'); }
  };

  const download = (image: ImageRow) =>
    openPatientFile(imageFilePath(image.id)).catch(() => showSnackbar(t('files.open_error'), 'error'));
  const day = (v: string) => new Date(v).toLocaleDateString(intlLocale(), inTz());

  return (
    <div>
      <nav className="breadcrumb"><a href="/app">{t('common.home')}</a><span className="breadcrumb-separator">/</span><span>{t('imaging.title')}</span></nav>
      <div className="page-header"><h1 className="page-title">{t('imaging.title')}</h1><button className="btn-primary" onClick={() => setShowModal(true)}><i className="bi bi-upload"></i> {t('imaging.add')}</button></div>

      <div className="tile tile-padded mb-2">
        <div className="form-group form-group-flush field-narrow">
          <label className="form-label">{t('imaging.pick_patient')} <span className="text-muted label-hint">{t('imaging.name_or_ref')}</span></label>
          <PatientTypeahead value={selectedPatient} onChange={id => setSelectedPatient(id)} />
        </div>
      </div>

      {loading ? <div className="loading"><div className="spinner"></div></div> : selectedPatient ? (
        images.length === 0 ? (
          <div className="table-empty"><i className="bi bi-image"></i>{t('imaging.none')}</div>
        ) : (
          <div className="imaging-grid">
            {images.map(img => (
              <button key={img.id} type="button" className="tile imaging-card" onClick={() => setViewer(img)}>
                <Preview image={img} className="imaging-thumb" />
                <span className="imaging-card-body">
                  <span className="fw-600">{img.type_examen || t('imaging.default_type')}</span>
                  <span className="text-muted text-small">{day(img.date_examen)}</span>
                  {img.description && <span className="text-muted text-small">{img.description}</span>}
                </span>
              </button>
            ))}
          </div>
        )
      ) : (
        <div className="table-empty"><i className="bi bi-arrow-up"></i>{t('imaging.pick_first')}</div>
      )}

      {viewer && (
        <div className="modal-overlay" onClick={() => setViewer(null)}>
          <div className="imaging-viewer" role="dialog" aria-modal="true" aria-label={viewer.type_examen || t('imaging.default_type')} onClick={e => e.stopPropagation()}>
            <button className="btn-icon imaging-viewer-close" onClick={() => setViewer(null)} title={t('common.close')} aria-label={t('common.close')}><i className="bi bi-x-lg"></i></button>
            <Preview image={viewer} className="imaging-viewer-media" />
            <div className="imaging-viewer-caption">
              <span>
                {viewer.type_examen || t('imaging.default_type')} — {day(viewer.date_examen)}
                {viewer.medecin_nom ? ` — ${t('common.dr_name', { name: `${viewer.medecin_prenom ?? ''} ${viewer.medecin_nom}`.trim() })}` : ''}
              </span>
              <button className="btn-ghost btn-sm" onClick={() => download(viewer)}><i className="bi bi-download"></i> {t('imaging.download')}</button>
            </div>
          </div>
        </div>
      )}

      {showModal && (
        <div className="modal-overlay" onClick={() => setShowModal(false)}>
          <div className="modal-container" role="dialog" aria-modal="true" aria-labelledby="img-modal-title" onClick={e => e.stopPropagation()}>
            <div className="modal-header"><h3 id="img-modal-title">{t('imaging.add_title')}</h3><button className="btn-icon" onClick={() => setShowModal(false)} title={t('common.close')} aria-label={t('common.close')}><i className="bi bi-x-lg"></i></button></div>
            <form onSubmit={handleUpload}>
              <div className="modal-body">
                <div className="grid-2">
                  <div className="form-group">
                    <label className="form-label">{t('common.patient')} * <span className="text-muted label-hint">{t('imaging.name_or_ref')}</span></label>
                    <PatientTypeahead value={form.patient_id} onChange={id => setForm({ ...form, patient_id: id })} required autoFocus />
                  </div>
                  <div className="form-group"><label className="form-label" htmlFor="img-type">{t('imaging.type')}</label><select id="img-type" className="form-select" value={form.type_examen} onChange={e => setForm({ ...form, type_examen: e.target.value })}><option value="">{t('common.select')}</option>{typeExamens.map(x => <option key={x.code} value={x.libelle}>{x.libelle}</option>)}</select></div>
                </div>
                <div className="form-group"><label className="form-label" htmlFor="img-file">{t('imaging.file')} * <span className="text-muted label-hint">{t('imaging.formats')}</span></label><input id="img-file" type="file" ref={fileRef} accept=".dcm,.jpg,.jpeg,.png,.gif,.bmp,.tiff,.pdf" className="form-file" required /></div>
                <div className="form-group"><label className="form-label" htmlFor="img-desc">{t('finance.description')}</label><input id="img-desc" type="text" className="form-input" value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} /></div>
                <div className="grid-2">
                  <div className="form-group"><label className="form-label" htmlFor="img-date">{t('common.date')}</label><input id="img-date" type="date" className="form-input" value={form.date_examen} onChange={e => setForm({ ...form, date_examen: e.target.value })} /></div>
                  <div className="form-group"><label className="form-label" htmlFor="img-doc">{t('imaging.doctor')}</label><select id="img-doc" className="form-select" value={form.medecin_id} onChange={e => setForm({ ...form, medecin_id: e.target.value })}><option value="">{t('common.select')}</option>{medecins.map(m => <option key={m.id} value={m.id}>{t('common.dr_name', { name: `${m.prenom} ${m.nom}` })}</option>)}</select></div>
                </div>
              </div>
              <div className="modal-footer"><button type="button" className="btn-secondary" onClick={() => setShowModal(false)}>{t('common.cancel')}</button><button type="submit" className="btn-primary">{t('imaging.add')}</button></div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
