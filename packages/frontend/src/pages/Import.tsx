import { useState, useRef } from 'react';
import { importFile, downloadTemplate } from '../services/api';
import { t } from '../i18n';

type ImportType = 'patients' | 'medecins' | 'tarifs' | 'users';
const IMPORT_TYPES: Array<{ id: ImportType; icon: string; fields: string; aliases: Array<[string, string]> }> = [
  { id: 'patients', icon: 'bi-people', fields: 'nom, prenom, sexe, date_naissance, telephone, email, adresse, ville, profession, nationalite, contact_urgence_nom, contact_urgence_telephone',
    aliases: [['nom', 'name, last_name, nom_famille'], ['prenom', 'first_name, prenom_usuel'], ['sexe', 'genre, sex, gender'], ['date_naissance', 'dob, birth_date, date_de_naissance'], ['telephone', 'tel, phone, mobile'], ['email', 'mail, courriel']] },
  { id: 'medecins', icon: 'bi-person-badge', fields: 'nom, prenom, specialite, telephone',
    aliases: [['nom', 'name, last_name'], ['prenom', 'first_name'], ['specialite', 'specialty, speciality']] },
  { id: 'tarifs', icon: 'bi-receipt', fields: 'code, libelle, categorie, montant',
    aliases: [['libelle', 'label, designation, description'], ['categorie', 'category, type'], ['montant', 'prix, price, amount']] },
  { id: 'users', icon: 'bi-person-gear', fields: 'username, role, nom, prenom, telephone',
    aliases: [['username', 'login, identifiant'], ['role', 'profil, profile']] },
];
// The server's upload filter takes CSV/TXT only (XLS/XLSX used to be offered and then refused).
const ACCEPT = '.csv,.txt';

interface ImportResult { imported: number; total: number; errors: string[]; credentials_csv?: string }

/** Saves the one-time credentials file. The passwords exist nowhere else. */
function saveCredentials(csv: string) {
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `identifiants_${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export default function Import() {
  const [selectedType, setSelectedType] = useState<ImportType>('patients');
  const [result, setResult] = useState<ImportResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const pick = (id: ImportType) => { setSelectedType(id); setResult(null); setError(''); setSaved(false); };

  const handleImport = async () => {
    const file = fileRef.current?.files?.[0];
    if (!file) { setError(t('import.pick_file')); return; }
    if (!/\.(csv|txt)$/i.test(file.name)) { setError(t('import.bad_format')); return; }
    setLoading(true); setError(''); setResult(null); setSaved(false);
    try {
      const { data } = await importFile(selectedType, file);
      setResult({ ...data, errors: Array.isArray(data.errors) ? data.errors : [] });
      if (fileRef.current) fileRef.current.value = '';
    } catch (err) {
      setError((err as { response?: { data?: { error?: string } } }).response?.data?.error || t('import.failed'));
    } finally { setLoading(false); }
  };

  const current = IMPORT_TYPES.find(x => x.id === selectedType)!;
  const label = t(`import.type.${current.id}`);
  const hasCredentials = !!result?.credentials_csv && result.imported > 0;

  return (
    <div>
      <nav className="breadcrumb"><a href="/app">{t('common.home')}</a><span className="breadcrumb-separator">/</span><span>{t('import.title')}</span></nav>
      <div className="page-header"><h1 className="page-title">{t('import.title')}</h1></div>

      <div className="import-types mb-3" role="radiogroup" aria-label={t('import.what')}>
        {IMPORT_TYPES.map(x => (
          <button key={x.id} type="button" role="radio" aria-checked={selectedType === x.id} data-testid={`import-type-${x.id}`}
            className={`tile import-type ${selectedType === x.id ? 'import-type-active' : ''}`} onClick={() => pick(x.id)}>
            <i className={`bi ${x.icon}`} aria-hidden="true"></i>
            <span className="fw-600">{t(`import.type.${x.id}`)}</span>
            <span className="text-muted text-small">{t(`import.desc.${x.id}`)}</span>
          </button>
        ))}
      </div>

      <div className="grid-2">
        <section className="tile tile-padded">
          <h2 className="section-title mb-2">{t('import.import_x', { what: label })}</h2>
          <div className="drop-zone mb-2">
            <i className="bi bi-cloud-upload" aria-hidden="true"></i>
            <input type="file" ref={fileRef} accept={ACCEPT} aria-label={t('import.file')} aria-describedby="import-formats" />
            <p id="import-formats" className="text-muted text-small">{t('import.formats')}</p>
          </div>
          <div className="d-flex gap-1 flex-wrap">
            <button className="btn-primary" onClick={handleImport} disabled={loading} data-testid="import-submit">{loading ? t('import.running') : t('import.import_x', { what: label })}</button>
            <button className="btn-ghost" onClick={() => downloadTemplate(selectedType)}><i className="bi bi-download"></i> {t('import.template')}</button>
          </div>

          {error && <div className="notification notification-error mt-2" role="alert"><i className="bi bi-exclamation-circle"></i><span>{error}</span></div>}

          {result && (
            <div className={`notification ${result.errors.length === 0 ? 'notification-success' : 'notification-warning'} mt-2`} role="status">
              <div>
                <strong>{t('import.result', { n: result.imported, total: result.total })}</strong>
                {result.imported < result.total - result.errors.length && <p className="text-small">{t('import.skipped', { n: result.total - result.errors.length - result.imported })}</p>}
                {result.errors.length > 0 && (
                  <details className="mt-1">
                    <summary className="text-small">{t('import.errors_n', { n: result.errors.length })}</summary>
                    <ul className="text-small">{result.errors.map((e, i) => <li key={i}>{e}</li>)}</ul>
                  </details>
                )}
              </div>
            </div>
          )}

          {hasCredentials && (
            <div className="notification notification-warning mt-2" role="alert">
              <i className="bi bi-key"></i>
              <div>
                <strong>{t('import.credentials_title')}</strong>
                <p className="text-small">{t('import.credentials_hint')}</p>
                <button className="btn-primary btn-sm mt-1" data-testid="download-credentials" onClick={() => { saveCredentials(result!.credentials_csv!); setSaved(true); }}>
                  <i className="bi bi-download"></i> {t('import.credentials_download')}
                </button>
                {saved && <p className="text-small mt-1">{t('import.credentials_saved')}</p>}
              </div>
            </div>
          )}
        </section>

        <section className="tile tile-padded">
          <h2 className="section-title mb-2">{t('import.format_title')}</h2>
          <div className="notification notification-info mb-2"><i className="bi bi-info-circle"></i><span>{t('import.header_hint')}</span></div>
          <h3 className="group-heading">{t('import.columns')}</h3>
          <p className="option-box mono mb-2">{current.fields}</p>
          <h3 className="group-heading">{t('import.aliases')}</h3>
          <table className="data-table">
            <thead><tr><th>{t('import.column')}</th><th>{t('import.accepted')}</th></tr></thead>
            <tbody>{current.aliases.map(([col, alt]) => <tr key={col}><td className="mono">{col}</td><td className="mono">{alt}</td></tr>)}</tbody>
          </table>
          <div className="notification notification-warning mt-2"><i className="bi bi-exclamation-triangle"></i><span className="text-small">{t(`import.warn.${current.id}`)}</span></div>
        </section>
      </div>
    </div>
  );
}
