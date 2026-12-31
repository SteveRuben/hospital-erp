import { useEffect, useState, useRef } from 'react';
import {
  getExamenFichiers, uploadExamenFichier, deleteExamenFichier,
  type ExamenFichierRow,
} from '../services/api';
import { useConfirm } from './ConfirmDialog';
import { intlLocale, t } from '../i18n';
import { labFilePath, openPatientFile } from '../lib/patientFiles';
import { inTz } from '../lib/hospitalTime';

interface Props {
  examenId: number;
  /** Quand `false` (statut antérieur à 'analyse'), l'upload est bloqué côté UI
   *  pour matcher le 409 que renvoie le backend. */
  canUpload: boolean;
  /** Forme compacte (carte Kanban) vs étendue (modale de saisie résultat) */
  variant?: 'compact' | 'full';
  /** Callback pour rafraîchir la carte parent quand le nombre de fichiers change. */
  onChange?: () => void;
}

const ACCEPT = '.pdf,.png,.jpg,.jpeg,.gif,.bmp,.zip,.xlsx,.xls';

const fmtSize = (bytes: number | null) => {
  if (!bytes) return '';
  if (bytes < 1024) return t('files.size_b', { n: bytes });
  if (bytes < 1024 * 1024) return t('files.size_kb', { n: (bytes / 1024).toFixed(0) });
  return t('files.size_mb', { n: (bytes / 1024 / 1024).toFixed(1) });
};

const iconForType = (type: string | null, nom: string): string => {
  const t = (type ?? '').toLowerCase();
  const ext = nom.toLowerCase();
  if (t.startsWith('image/')) return 'bi-file-image';
  if (t === 'application/pdf' || ext.endsWith('.pdf')) return 'bi-file-pdf';
  if (ext.endsWith('.xlsx') || ext.endsWith('.xls')) return 'bi-file-spreadsheet';
  if (ext.endsWith('.zip')) return 'bi-file-zip';
  return 'bi-file-earmark';
};

export default function ExamenFichiers({ examenId, canUpload, variant = 'compact', onChange }: Props) {
  const [files, setFiles] = useState<ExamenFichierRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const { confirm } = useConfirm();
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => { void load(); }, [examenId]);

  // Files are served only to users who may see the patient (no public /uploads link).
  const openFile = (fichierId: number) => {
    setErr(null);
    openPatientFile(labFilePath(examenId, fichierId)).catch(() => setErr(t('files.open_error')));
  };

  const load = async () => {
    setLoading(true); setErr(null);
    try {
      const r = await getExamenFichiers(examenId);
      setFiles(r.data);
    } catch (e: any) {
      setErr(e.response?.data?.error || t('common.load_error'));
    } finally { setLoading(false); }
  };

  const handleUpload = async (file: File) => {
    if (!file) return;
    setUploading(true); setErr(null);
    try {
      await uploadExamenFichier(examenId, file);
      await load();
      if (onChange) onChange();
    } catch (e: any) {
      setErr(e.response?.data?.error || t('files.upload_error'));
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const handleDelete = async (fid: number) => {
    const ok = await confirm({ message: t('files.delete_confirm'), variant: 'danger' });
    if (!ok) return;
    try {
      await deleteExamenFichier(examenId, fid);
      await load();
      if (onChange) onChange();
    } catch (e: any) {
      setErr(e.response?.data?.error || t('common.save_error'));
    }
  };

  const fileInput = (
    <input
      ref={inputRef}
      type="file"
      accept={ACCEPT}
      className="visually-hidden-input"
      disabled={uploading}
      onChange={e => { const f = e.target.files?.[0]; if (f) void handleUpload(f); }}
    />
  );

  // Compact form (board card): a paperclip summary that unfolds the list.
  if (variant === 'compact') {
    return (
      <div className="files-compact">
        {loading ? (
          <span className="text-muted">…</span>
        ) : (
          <details>
            <summary>
              <i className="bi bi-paperclip"></i>
              {files.length === 0 ? t('files.none') : t(files.length > 1 ? 'files.count_other' : 'files.count_one', { n: files.length })}
            </summary>
            <div className="files-compact-list">
              {files.map(f => (
                <div key={f.id} className="files-compact-row">
                  <i className={`bi ${iconForType(f.fichier_type, f.fichier_nom)}`}></i>
                  <button type="button" className="link-button cell-truncate" onClick={() => openFile(f.id)} title={f.fichier_nom}>
                    {f.fichier_nom}
                  </button>
                  <span className="text-muted">{fmtSize(f.fichier_taille)}</span>
                </div>
              ))}
              {canUpload && (
                <label className="btn-ghost btn-sm files-attach">
                  <i className="bi bi-upload"></i> {uploading ? t('files.uploading_short') : t('files.attach')}
                  {fileInput}
                </label>
              )}
              {err && <div className="text-danger">{err}</div>}
            </div>
          </details>
        )}
      </div>
    );
  }

  // Full form (result dialog): file table + an explicit drop zone.
  return (
    <div className="form-group">
      <label className="form-label">{t('files.title')} <span className="text-muted label-hint">{t('files.accepted')}</span></label>
      {loading ? (
        <p className="text-muted">{t('common.loading')}</p>
      ) : (
        <>
          {files.length > 0 && (
            <table className="data-table files-table">
              <tbody>
                {files.map(f => (
                  <tr key={f.id}>
                    <td className="files-icon"><i className={`bi ${iconForType(f.fichier_type, f.fichier_nom)}`}></i></td>
                    <td>
                      <button type="button" className="link-button" onClick={() => openFile(f.id)}>{f.fichier_nom}</button>
                    </td>
                    <td className="text-muted">{fmtSize(f.fichier_taille)}</td>
                    <td className="text-muted">{new Date(f.created_at).toLocaleString(intlLocale(), inTz())}</td>
                    <td className="files-icon">
                      <button type="button" className="btn-icon" onClick={() => handleDelete(f.id)} title={t('common.delete')} aria-label={t('common.delete')}><i className="bi bi-trash text-danger"></i></button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {canUpload ? (
            <label
              className={`dropzone${uploading ? ' dropzone-busy' : ''}`}
              onDragOver={e => { e.preventDefault(); }}
              onDrop={e => {
                e.preventDefault();
                const f = e.dataTransfer.files?.[0];
                if (f) void handleUpload(f);
              }}
            >
              <i className="bi bi-cloud-upload"></i>
              {uploading ? t('files.uploading') : t('files.drop')}
              {fileInput}
            </label>
          ) : (
            <p className="text-muted">{t('files.from_analysis')}</p>
          )}
          {err && <p className="text-danger">{err}</p>}
        </>
      )}
    </div>
  );
}
