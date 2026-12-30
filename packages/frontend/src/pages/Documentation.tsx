import { useState } from 'react';
import { Link } from 'react-router-dom';
import { getLocale, t } from '../i18n';
import { DOC_SECTIONS_FR } from '../content/documentation.fr';

/** User guide. The text is French for now; other languages say so. */
export default function Documentation() {
  const [activeSection, setActiveSection] = useState(DOC_SECTIONS_FR[0].id);
  const section = DOC_SECTIONS_FR.find(s => s.id === activeSection);

  return (
    <div>
      <nav className="breadcrumb"><Link to="/app">{t('common.home')}</Link><span className="breadcrumb-separator">/</span><span>{t('docs.title')}</span></nav>
      <div className="page-header"><h1 className="page-title">{t('docs.title')}</h1></div>
      {getLocale() !== 'fr' && <div className="notification notification-info mb-2"><i className="bi bi-translate"></i><span>{t('docs.french_only')}</span></div>}

      <div className="master-detail docs-layout">
        <nav aria-label={t('docs.sections')}>
          <ul className="docs-nav">
            {DOC_SECTIONS_FR.map(s => (
              <li key={s.id}>
                <button type="button" className={`docs-nav-item${activeSection === s.id ? ' docs-nav-item-active' : ''}`} aria-current={activeSection === s.id ? 'true' : undefined} onClick={() => setActiveSection(s.id)}>
                  <i className={`bi ${s.icon}`} aria-hidden="true"></i>
                  <span>{t(`docs.section.${s.id}`)}</span>
                </button>
              </li>
            ))}
          </ul>
        </nav>

        <article className="tile tile-padded docs-content" lang="fr">
          {/* Static guide text from content/documentation.fr.ts — no user input. */}
          {section && <div dangerouslySetInnerHTML={{ __html: section.content }} />}
        </article>
      </div>
    </div>
  );
}
