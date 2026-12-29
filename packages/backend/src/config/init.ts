/**
 * Boot-time seed data. Idempotent: every statement skips rows that exist.
 *
 * Schema is owned by Prisma migrations ONLY (`prisma migrate deploy` runs
 * before the app in the Procfile / nixpacks start command). Until 2026-12-29
 * this file also re-ran ~320 DDL statements on every boot: that DDL now
 * lives in prisma/migrations (see 20261229000000_init_ts_parity), so a
 * failing ALTER can no longer crash-loop the server. One-off data
 * migrations that used to live here (medecins -> users, legacy settings
 * shape, VARCHAR -> enum conversions, audit-chain re-baseline) have run on
 * every existing environment; fresh databases are created in the final
 * shape by the migrations. See git history before that date for them.
 *
 * Never add DDL here: write a migration.
 */

import { pool } from './db.js';
import argon2 from 'argon2';

export const initDB = async (): Promise<void> => {
  const client = await pool.connect();
  try {
    // OWASP A05/A07: seed only the admin user in production. The demo users
    // (dr.martin / comptable1 / labo1 / reception1) are dev-only fixtures —
    // they create a known-credential surface on every production deploy.
    const hashedPassword = await argon2.hash('admin123', { type: argon2.argon2id });
    const adminUsers = [
      ['admin', hashedPassword, 'admin', 'Administrateur', 'Système'],
    ];
    const demoUsers = process.env.NODE_ENV !== 'production' ? [
      ['dr.martin', hashedPassword, 'medecin', 'Martin', 'Jean'],
      ['comptable1', hashedPassword, 'comptable', 'Dubois', 'Marie'],
      ['labo1', hashedPassword, 'laborantin', 'Petit', 'Paul'],
      ['reception1', hashedPassword, 'reception', 'Leroy', 'Sophie'],
    ] : [];
    for (const [username, pwd, role, nom, prenom] of [...adminUsers, ...demoUsers]) {
      await client.query(
        `INSERT INTO users (username, password, role, nom, prenom) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (username) DO NOTHING`,
        [username, pwd, role, nom, prenom]
      );
    }

    // OWASP A07: log-only audit if admin's password still looks bcrypt-shaped.
    // We do NOT auto-reset to a hardcoded string anymore — that created a
    // known-credential window on every deploy. The admin must change their
    // password via /api/auth/change-password (verifyPassword auto-rehashes
    // a bcrypt hash to argon2 on next successful login).
    const adminUser = await client.query("SELECT id, password FROM users WHERE username = 'admin'");
    if (adminUser.rows.length > 0 && adminUser.rows[0].password.startsWith('$2')) {
      console.warn('[INIT] Admin password is still bcrypt-shaped. It will be auto-rehashed to argon2 on the next successful login. No reset performed.');
    }

    // Seed default habilitations
    const modules = ['dashboard','patients','medecins','consultations','rendezvous','laboratoire','visites','file-attente','finances','services','listes-patients','documentation','utilisateurs','habilitations','import','lits','programmes','facturation','imagerie','orders','concepts','pharmacie','patient-merge','rapports','configuration','securite','formulaires','catalogue-examens','impressions','parametres-generaux','listes-reference','garde','assurances','parcours'];
    const roleAccess: Record<string, string[]> = {
      admin: modules,
      medecin: ['dashboard','garde','patients','medecins','consultations','rendezvous','visites','file-attente','listes-patients','documentation','lits','programmes','imagerie','orders','pharmacie','formulaires','parcours'],
      comptable: ['dashboard','finances','documentation','facturation','rapports','catalogue-examens','assurances'],
      laborantin: ['dashboard','laboratoire','documentation','orders'],
      reception: ['dashboard','patients','rendezvous','visites','file-attente','documentation','parcours'],
      pharmacien: ['dashboard','pharmacie','patients','documentation','orders'],
      // Infirmier (Phase 2 bis): bedside support — needs the patient
      // chart, vitals capture, queue management, file d'attente, and
      // the visite / hospitalisation views to see who is in the unit.
      infirmier: ['dashboard','patients','consultations','visites','file-attente','lits','listes-patients','documentation','programmes','imagerie','formulaires','parcours'],
      super_admin: modules,
      chef_pole: ['dashboard','patients','medecins','consultations','rendezvous','laboratoire','visites','file-attente','finances','services','listes-patients','documentation','lits','programmes','facturation','imagerie','orders','pharmacie','rapports','garde','assurances','parcours'],
    };
    for (const [role, mods] of Object.entries(roleAccess)) {
      for (const mod of modules) {
        await client.query('INSERT INTO habilitations (role, module, acces) VALUES ($1::varchar, $2::varchar, $3::boolean) ON CONFLICT (role, module) DO NOTHING', [role, mod, mods.includes(mod)]);
      }
    }

    // Seed default menu config
    const menuItems = [
      ['Accueil', 0, 'dashboard', 'Dashboard', 'bi-speedometer2', '/app', 0],
      ['Accueil', 0, 'garde', 'Prise de garde', 'bi-clipboard-pulse', '/app/garde', 1],
      ['Clinique', 1, 'parcours', 'Parcours patients', 'bi-signpost-2', '/app/parcours', 0],
      ['Clinique', 1, 'patients', 'Patients', 'bi-people', '/app/patients', 1],
      ['Clinique', 1, 'medecins', 'Médecins', 'bi-person-badge', '/app/medecins', 1],
      ['Clinique', 1, 'consultations', 'Consultations', 'bi-clipboard-pulse', '/app/consultations', 2],
      ['Clinique', 1, 'rendezvous', 'Rendez-vous', 'bi-calendar-event', '/app/rendezvous', 3],
      ['Clinique', 1, 'laboratoire', 'Laboratoire', 'bi-eyedropper', '/app/laboratoire', 4],
      ['Clinique', 1, 'visites', 'Visites actives', 'bi-door-open', '/app/visites', 5],
      ['Clinique', 1, 'file-attente', "File d'attente", 'bi-hourglass-split', '/app/file-attente', 6],
      ['Administration', 2, 'finances', 'Finances', 'bi-cash-coin', '/app/finances', 0],
      ['Administration', 2, 'services', 'Services', 'bi-building', '/app/services', 1],
      ['Administration', 2, 'listes-patients', 'Listes patients', 'bi-list-ul', '/app/listes-patients', 2],
      ['Administration', 2, 'documentation', 'Documentation', 'bi-book', '/app/documentation', 3],
      ['Administration', 2, 'utilisateurs', 'Utilisateurs', 'bi-person-gear', '/app/utilisateurs', 4],
      ['Administration', 2, 'habilitations', 'Habilitations', 'bi-shield-lock', '/app/habilitations', 5],
      ['Administration', 2, 'import', 'Import données', 'bi-cloud-upload', '/app/import', 6],
      ['Clinique', 1, 'lits', 'Lits & Hospitalisation', 'bi-hospital', '/app/lits', 7],
      ['Clinique', 1, 'programmes', 'Programmes de soins', 'bi-heart-pulse', '/app/programmes', 8],
      ['Administration', 2, 'facturation', 'Facturation', 'bi-receipt', '/app/facturation', 7],
      ['Administration', 2, 'assurances', 'Assurances & PEC', 'bi-shield-check', '/app/assurances', 8],
      ['Clinique', 1, 'imagerie', 'Imagerie médicale', 'bi-image', '/app/imagerie', 9],
      ['Clinique', 1, 'orders', 'Ordres médicaux', 'bi-clipboard2-data', '/app/orders', 10],
      ['Administration', 2, 'concepts', 'Dictionnaire concepts', 'bi-book-half', '/app/concepts', 9],
      ['Clinique', 1, 'pharmacie', 'Pharmacie', 'bi-capsule', '/app/pharmacie', 11],
      ['Administration', 2, 'patient-merge', 'Fusion patients', 'bi-people-fill', '/app/patient-merge', 10],
      ['Administration', 2, 'rapports', 'Rapports', 'bi-graph-up', '/app/rapports', 11],
      ['Administration', 2, 'configuration', 'Configuration', 'bi-gear', '/app/configuration', 13],
      ['Administration', 2, 'securite', 'Sécurité', 'bi-shield-check', '/app/securite', 14],
      ['Clinique', 1, 'formulaires', 'Formulaires', 'bi-ui-checks', '/app/formulaires', 12],
      // Tuple format gained an optional 8th slot: parent_module. When set,
      // the sidebar nests this item under that parent with an indent.
      ['Administration', 2, 'catalogue-examens', "Catalogue d'examens", 'bi-list-check', '/app/catalogue-examens', 12, 'configuration'],
      ['Administration', 2, 'impressions', 'Impressions', 'bi-printer', '/app/impressions', 14, 'configuration'],
      ['Administration', 2, 'parametres-generaux', 'Paramètres généraux', 'bi-sliders', '/app/parametres-generaux', 15, 'configuration'],
      ['Administration', 2, 'listes-reference', 'Listes de référence', 'bi-list-ul', '/app/listes-reference', 16, 'configuration'],
    ] as Array<readonly [string, number, string, string, string, string, number] | readonly [string, number, string, string, string, string, number, string]>;
    for (const item of menuItems) {
      const [groupe, groupe_ordre, module, label, icon, path, ordre] = item;
      const parent = item.length === 8 ? item[7] : null;
      await client.query(
        'INSERT INTO menu_config (groupe, groupe_ordre, module, parent_module, label, icon, path, ordre) SELECT $1::varchar, $2::int, $3::varchar, $4::varchar, $5::varchar, $6::varchar, $7::varchar, $8::int WHERE NOT EXISTS (SELECT 1 FROM menu_config WHERE module = $3::varchar)',
        [groupe, groupe_ordre, module, parent, label, icon, path, ordre],
      );
      // Existing rows seeded before parent_module existed: update if the
      // canonical value (set above) differs from what's stored. Lets a fresh
      // boot promote pre-existing items into the new hierarchy.
      if (parent !== undefined) {
        await client.query(
          'UPDATE menu_config SET parent_module = $1::varchar WHERE module = $2::varchar AND (parent_module IS DISTINCT FROM $1::varchar)',
          [parent, module],
        );
      }
    }

    // bi-flask is not in Bootstrap Icons 1.11.2 (blank menu icon): menus
    // seeded before 2026-12-29 still carry it.
    await client.query("UPDATE menu_config SET icon = 'bi-eyedropper' WHERE icon = 'bi-flask'");

    // Seed default encounter types
    const encounterTypes = ['Triage', 'Consultation', 'Laboratoire', 'Pharmacie', 'Imagerie', 'Hospitalisation', 'Urgence', 'Suivi'];
    for (const et of encounterTypes) {
      await client.query('INSERT INTO encounter_types (nom) SELECT $1::varchar WHERE NOT EXISTS (SELECT 1 FROM encounter_types WHERE nom = $1::varchar)', [et]);
    }

    // Seed starter concepts
    const starterConcepts = [
      ['TEMP', 'Température', 'numeric', 'finding', '°C', 35, 42],
      ['TA_SYS', 'Tension artérielle systolique', 'numeric', 'finding', 'mmHg', 60, 250],
      ['TA_DIA', 'Tension artérielle diastolique', 'numeric', 'finding', 'mmHg', 30, 150],
      ['POULS', 'Pouls', 'numeric', 'finding', 'bpm', 30, 200],
      ['SPO2', 'Saturation en oxygène', 'numeric', 'finding', '%', 50, 100],
      ['POIDS', 'Poids', 'numeric', 'finding', 'kg', 0.5, 300],
      ['TAILLE', 'Taille', 'numeric', 'finding', 'cm', 20, 250],
      ['GLYC', 'Glycémie', 'numeric', 'test', 'g/L', 0.3, 5],
      ['DIAG', 'Diagnostic', 'text', 'diagnostic', null, null, null],
      ['MOTIF', 'Motif de consultation', 'text', 'question', null, null, null],
      ['PALUDISME', 'Paludisme', 'boolean', 'diagnostic', null, null, null],
      ['RESULTAT_POS', 'Positif', 'text', 'reponse', null, null, null],
      ['RESULTAT_NEG', 'Négatif', 'text', 'reponse', null, null, null],
    ];
    for (const [code, nom, datatype, classe, unite, vmin, vmax] of starterConcepts) {
      // VALUES (not SELECT) so each parameter takes its target column's type:
      // datatype/classe are VARCHAR on init.ts-built DBs and Prisma enums on
      // migration-built DBs — an explicit ::varchar cast breaks the latter.
      await client.query('INSERT INTO concepts (code, nom, datatype, classe, unite, valeur_min, valeur_max) VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (code) DO NOTHING', [code, nom, datatype, classe, unite, vmin, vmax]);
    }

    // Seed a baseline set of ICD-10 (CIM-10) diagnostic concepts so the
    // pathology / consultation forms can offer real coded diagnoses out of
    // the box. Each entry becomes a Concept (classe='diagnostic') plus a
    // ConceptMapping (source='ICD-10', code_externe=<code>) so external
    // systems and FHIR consumers can resolve to the standard terminology.
    // ~30 codes covering the most common WHO primary-care presentations —
    // not exhaustive, deliberately small to start.
    const icd10: Array<[string, string]> = [
      ['A09', 'Diarrhée et gastroentérite d\'origine infectieuse présumée'],
      ['A15', 'Tuberculose respiratoire'],
      ['B20', 'Maladie due au VIH'],
      ['B50', 'Paludisme à Plasmodium falciparum'],
      ['B54', 'Paludisme, sans précision'],
      ['E11', 'Diabète sucré de type 2'],
      ['E14', 'Diabète sucré, sans précision'],
      ['E66', 'Obésité'],
      ['F32', 'Épisode dépressif'],
      ['G43', 'Migraine'],
      ['I10', 'Hypertension essentielle (primaire)'],
      ['I21', 'Infarctus aigu du myocarde'],
      ['I64', 'Accident vasculaire cérébral, non précisé'],
      ['J06', 'Infections aiguës des voies respiratoires supérieures'],
      ['J18', 'Pneumonie, à micro-organisme non précisé'],
      ['J45', 'Asthme'],
      ['K29', 'Gastrite et duodénite'],
      ['K59', 'Constipation'],
      ['L08', 'Autres infections locales de la peau et du tissu cellulaire sous-cutané'],
      ['M54', 'Dorsalgie'],
      ['N39', 'Infection des voies urinaires, siège non précisé'],
      ['O80', 'Accouchement unique et spontané'],
      ['O82', 'Accouchement unique, par césarienne'],
      ['P07', 'Troubles liés à un raccourcissement de la gestation et à un poids insuffisant à la naissance'],
      ['Q90', 'Syndrome de Down (Trisomie 21)'],
      ['R10', 'Douleurs abdominales et pelviennes'],
      ['R50', 'Fièvre d\'origine autre et inconnue'],
      ['R51', 'Céphalée'],
      ['S52', 'Fracture de l\'avant-bras'],
      ['Z00', 'Examen général et investigation de personnes sans plainte ni diagnostic rapporté'],
      ['Z34', 'Surveillance d\'une grossesse normale'],
    ];
    for (const [code, nom] of icd10) {
      // Upsert the concept by its code; idempotent.
      await client.query(
        `INSERT INTO concepts (code, nom, datatype, classe)
         VALUES ($1, $2, 'coded', 'diagnostic')
         ON CONFLICT (code) DO NOTHING`,
        [`ICD10-${code}`, nom],
      );
      // Attach the ICD-10 mapping (idempotent thanks to the unique constraint).
      await client.query(
        `INSERT INTO concept_mappings (concept_id, source, code_externe)
         SELECT c.id, 'ICD-10', $1::varchar FROM concepts c WHERE c.code = $2::varchar
         ON CONFLICT (concept_id, source, code_externe) DO NOTHING`,
        [code, `ICD10-${code}`],
      );
    }

    // Seed default settings
    const defaultSettings = [
      ['patient_id_format', 'PAT-{YYMM}-{NP}-{SEQ:4}', 'Format de l\'ID patient. Variables: {YYYY}, {YY}, {MM}, {DD}, {NP} (initiales nom+prénom), {SEQ:N} (séquentiel sur N chiffres)', 'patients'],
      ['patient_id_prefix', 'PAT', 'Préfixe de l\'ID patient', 'patients'],
      ['pavillons_defaut', 'Médecine Générale,Chirurgie,Maternité,Pédiatrie,Urgences,VIP,Réanimation', 'Liste des pavillons par défaut (séparés par virgule)', 'lits'],
      ['services_defaut', 'Consultation générale,Consultation spécialisée,Urgence,Contrôle médical,Hospitalisation,Laboratoire,Imagerie médicale,Soins infirmiers,Vaccination,Soins dentaires,Chirurgie,Maternité,Téléconsultation', 'Liste des services par défaut (séparés par virgule)', 'services'],
      ['devise', 'XAF', 'Devise utilisée', 'general'],
      ['nom_etablissement', 'Hospital ERP', 'Nom de l\'établissement (affiché en en-tête et impressions)', 'branding'],
      ['logo_url', '', 'URL du logo de l\'établissement (uploadé via POST /api/settings/logo)', 'branding'],
      ['theme', 'cds-blue', 'Thème de couleur de l\'application. Valeurs: cds-blue, medical-green, royal-purple, coral, teal, slate', 'branding'],
      ['adresse_etablissement', '', 'Adresse postale complète (affichée dans les impressions)', 'coordonnees'],
      ['ville_etablissement', '', 'Ville où se situe l\'établissement', 'coordonnees'],
      ['pays_etablissement', '', 'Pays où se situe l\'établissement', 'coordonnees'],
      ['code_pays', '', 'Code ISO 3166-1 alpha-2 du pays (ex: CM, CI, SN). Utilisé pour formater les numéros de téléphone.', 'coordonnees'],
      ['telephone_etablissement', '', 'Téléphone principal de l\'établissement', 'coordonnees'],
      ['email_etablissement', '', 'Email de contact de l\'établissement', 'coordonnees'],
      ['numero_agrement', '', 'Numéro d\'agrément délivré par le ministère de la santé', 'legal'],
      ['directeur_etablissement', '', 'Nom du directeur médical (apparaît sur les documents officiels)', 'legal'],
      ['entete_facture', '', 'En-tête personnalisé pour les factures (texte libre, multi-lignes). Vide = en-tête standard.', 'impressions'],
      ['pied_facture', '', 'Pied de page personnalisé pour les factures (mentions légales, conditions de paiement, etc.)', 'impressions'],
      ['entete_ordonnance', '', 'En-tête personnalisé pour les ordonnances. Vide = en-tête standard.', 'impressions'],
      ['pied_ordonnance', '', 'Pied de page personnalisé pour les ordonnances.', 'impressions'],
      ['entete_labo', '', 'En-tête personnalisé pour les résultats de laboratoire.', 'impressions'],
      ['pied_labo', '', 'Pied de page personnalisé pour les résultats de laboratoire.', 'impressions'],
      ['chat_retention_months', '72', 'Durée de conservation des messages de chat (mois). HIPAA §164.530(j) impose 6 ans (=72 mois).', 'retention'],
      ['notif_retention_days', '90', 'Durée de conservation des notifications lues (jours). Les notifs non lues ne sont jamais purgées.', 'retention'],
      ['session_timeout_minutes', '30', 'Timeout de session en minutes', 'securite'],
      ['remita_instruction_mm', 'Composez {ussd} sur le téléphone du patient {phone} et validez avec le code PIN.', 'Message affiché au caissier pour le paiement Mobile Money (Remita). Placeholders : {ussd} = code USSD, {phone} = numéro du patient.', 'paiement'],
    ];
    for (const [cle, valeur, description, categorie] of defaultSettings) {
      await client.query('INSERT INTO settings (cle, valeur, description, categorie) SELECT $1::varchar, $2::text, $3::text, $4::varchar WHERE NOT EXISTS (SELECT 1 FROM settings WHERE cle = $1::varchar)', [cle, valeur, description, categorie]);
    }

    // Seed default services (configurable)
    const defaultServices = ['Consultation générale', 'Consultation spécialisée', 'Urgence', 'Contrôle médical', 'Hospitalisation', 'Laboratoire', 'Imagerie médicale', 'Soins infirmiers', 'Vaccination', 'Soins dentaires', 'Chirurgie', 'Maternité', 'Téléconsultation'];
    for (const nom of defaultServices) {
      await client.query('INSERT INTO services (nom) SELECT $1::varchar WHERE NOT EXISTS (SELECT 1 FROM services WHERE nom = $1::varchar)', [nom]);
    }

    // Seed default pavillons
    const defaultPavillons = ['Médecine Générale', 'Chirurgie', 'Maternité', 'Pédiatrie', 'Urgences', 'VIP', 'Réanimation'];
    for (const nom of defaultPavillons) {
      await client.query('INSERT INTO pavillons (nom) SELECT $1::varchar WHERE NOT EXISTS (SELECT 1 FROM pavillons WHERE nom = $1::varchar)', [nom]);
    }

    // Seed reference lists (lookup tables for all dropdowns)
    const refLists: Array<[string, string, string, boolean?, string?]> = [
      // Pavillons
      ['pavillon', 'MED_GEN', 'Médecine Générale'],
      ['pavillon', 'CHIRURGIE', 'Chirurgie'],
      ['pavillon', 'MATERNITE', 'Maternité'],
      ['pavillon', 'PEDIATRIE', 'Pédiatrie'],
      ['pavillon', 'URGENCES', 'Urgences'],
      ['pavillon', 'VIP', 'VIP'],
      ['pavillon', 'REANIMATION', 'Réanimation'],
      // Services / Types de visite
      ['service', 'CONS_GEN', 'Consultation générale', true],
      ['service', 'CONS_SPEC', 'Consultation spécialisée'],
      ['service', 'URGENCE', 'Urgence'],
      ['service', 'CONTROLE', 'Contrôle médical'],
      ['service', 'HOSPIT', 'Hospitalisation'],
      ['service', 'LABO', 'Laboratoire'],
      ['service', 'IMAGERIE', 'Imagerie médicale'],
      ['service', 'SOINS_INF', 'Soins infirmiers'],
      ['service', 'VACCINATION', 'Vaccination'],
      ['service', 'DENTAIRE', 'Soins dentaires'],
      ['service', 'CHIRURGIE', 'Chirurgie'],
      ['service', 'MATERNITE', 'Maternité'],
      ['service', 'TELECONS', 'Téléconsultation'],
      // Pays
      ['pays', 'CM', 'Cameroun', true],
      ['pays', 'GA', 'Gabon'],
      ['pays', 'CG', 'Congo'],
      ['pays', 'TD', 'Tchad'],
      ['pays', 'CF', 'Centrafrique'],
      ['pays', 'GQ', 'Guinée Équatoriale'],
      ['pays', 'NG', 'Nigeria'],
      ['pays', 'CI', 'Côte d\'Ivoire'],
      ['pays', 'SN', 'Sénégal'],
      ['pays', 'FR', 'France'],
      // Villes Cameroun
      ['ville', 'DLA', 'Douala', true, 'CM'],
      ['ville', 'YDE', 'Yaoundé', false, 'CM'],
      ['ville', 'BAF', 'Bafoussam', false, 'CM'],
      ['ville', 'BAM', 'Bamenda', false, 'CM'],
      ['ville', 'GAR', 'Garoua', false, 'CM'],
      ['ville', 'MAR', 'Maroua', false, 'CM'],
      ['ville', 'BER', 'Bertoua', false, 'CM'],
      ['ville', 'EBO', 'Ebolowa', false, 'CM'],
      ['ville', 'NGD', 'Ngaoundéré', false, 'CM'],
      ['ville', 'BUE', 'Buea', false, 'CM'],
      ['ville', 'LIM', 'Limbé', false, 'CM'],
      ['ville', 'KRI', 'Kribi', false, 'CM'],
      // Spécialités médicales
      ['specialite', 'MED_GEN', 'Médecine générale', true],
      ['specialite', 'CARDIO', 'Cardiologie'],
      ['specialite', 'DERMATO', 'Dermatologie'],
      ['specialite', 'GASTRO', 'Gastro-entérologie'],
      ['specialite', 'GYNECO', 'Gynécologie'],
      ['specialite', 'NEURO', 'Neurologie'],
      ['specialite', 'OPH', 'Ophtalmologie'],
      ['specialite', 'ORL', 'ORL'],
      ['specialite', 'ORTHO', 'Orthopédie'],
      ['specialite', 'PEDIATRIE', 'Pédiatrie'],
      ['specialite', 'PNEUMO', 'Pneumologie'],
      ['specialite', 'RADIO', 'Radiologie'],
      ['specialite', 'URO', 'Urologie'],
      ['specialite', 'CHIR_GEN', 'Chirurgie générale'],
      ['specialite', 'ANESTH', 'Anesthésie-Réanimation'],
      // Modes de paiement
      ['mode_paiement', 'ESPECES', 'Espèces', true],
      ['mode_paiement', 'MOBILE_MONEY', 'Mobile Money'],
      ['mode_paiement', 'CARTE', 'Carte bancaire'],
      ['mode_paiement', 'VIREMENT', 'Virement'],
      ['mode_paiement', 'ASSURANCE', 'Assurance'],
      // Types d'examen labo
      ['type_examen', 'SANG', 'Analyse de sang', true],
      ['type_examen', 'URINE', 'Analyse d\'urine'],
      ['type_examen', 'GLYCEMIE', 'Glycémie'],
      ['type_examen', 'CREATININE', 'Créatinine'],
      ['type_examen', 'UREE', 'Urée'],
      ['type_examen', 'CHOLESTEROL', 'Cholestérol'],
      ['type_examen', 'GRP_SANG', 'Groupe sanguin'],
      ['type_examen', 'SEROLOGIE', 'Sérologie'],
      ['type_examen', 'GROSSESSE', 'Test de grossesse'],
      ['type_examen', 'NFS', 'NFS (Numération Formule Sanguine)'],
      ['type_examen', 'VS', 'Vitesse de sédimentation'],
      ['type_examen', 'PARASITO', 'Parasitologie'],
      // Types de programme
      ['type_programme', 'VIH', 'Programme VIH/SIDA'],
      ['type_programme', 'TB', 'Programme Tuberculose'],
      ['type_programme', 'PALU', 'Programme Paludisme'],
      ['type_programme', 'MATERNITE', 'Suivi maternité'],
      ['type_programme', 'DIABETE', 'Programme Diabète'],
      ['type_programme', 'VACCINATION', 'Programme de vaccination'],
      ['type_programme', 'NUTRITION', 'Programme Nutrition'],
      ['type_programme', 'PEDIATRIE', 'Suivi pédiatrique'],
      // Classes de concept (pour le dictionnaire)
      ['concept_classe', 'DIAGNOSTIC', 'Diagnostic'],
      ['concept_classe', 'SYMPTOME', 'Symptôme'],
      ['concept_classe', 'TEST', 'Test / Examen'],
      ['concept_classe', 'MEDICAMENT', 'Médicament'],
      ['concept_classe', 'PROCEDURE', 'Procédure'],
      ['concept_classe', 'FINDING', 'Observation / Finding'],
      ['concept_classe', 'QUESTION', 'Question'],
      ['concept_classe', 'REPONSE', 'Réponse'],
      ['concept_classe', 'MISC', 'Divers'],
      // Types d'acte (Finances → recettes). Each maps to a billable
      // service category; admins can curate the list to match the
      // hospital's actual price grid.
      ['type_acte', 'CONSULTATION', 'Consultation', true],
      ['type_acte', 'EXAMEN', 'Examen'],
      ['type_acte', 'HOSPITALISATION', 'Hospitalisation'],
      ['type_acte', 'SOINS', 'Soins'],
      ['type_acte', 'MEDICAMENTS', 'Médicaments'],
      ['type_acte', 'CHIRURGIE', 'Chirurgie'],
      ['type_acte', 'ACCOUCHEMENT', 'Accouchement'],
      ['type_acte', 'SOINS_DENTAIRES', 'Soins dentaires'],
      // Types de dépense (Finances → depenses). Same idea, expense side.
      ['type_depense', 'ACHAT_MED', 'Achat médicaments', true],
      ['type_depense', 'CONSO_MED', 'Consommables médicaux'],
      ['type_depense', 'SALAIRES', 'Salaires'],
      ['type_depense', 'FACTURES', 'Factures (eau, électricité)'],
      ['type_depense', 'LOYER', 'Loyer'],
      ['type_depense', 'PRESTATAIRES', 'Prestataires'],
      // Types d'imagerie (distinct from type_examen which is the lab
      // catalogue). Used by ImagerieForm.
      ['type_imagerie', 'RADIO', 'Radiographie', true],
      ['type_imagerie', 'ECHO', 'Échographie'],
      ['type_imagerie', 'SCAN', 'Scanner'],
      ['type_imagerie', 'IRM', 'IRM'],
      ['type_imagerie', 'MAMMO', 'Mammographie'],
      ['type_imagerie', 'PANO', 'Panoramique dentaire'],
      ['type_imagerie', 'AUTRE', 'Autre'],
      // Formes pharmaceutiques (Pharmacie). The list drives the form
      // chip when creating a medicament.
      ['forme_pharmaceutique', 'COMP', 'Comprimé', true],
      ['forme_pharmaceutique', 'GEL', 'Gélule'],
      ['forme_pharmaceutique', 'SIR', 'Sirop'],
      ['forme_pharmaceutique', 'INJ', 'Injectable'],
      ['forme_pharmaceutique', 'POM', 'Pommade'],
      ['forme_pharmaceutique', 'SUP', 'Suppositoire'],
      ['forme_pharmaceutique', 'COL', 'Collyre'],
      ['forme_pharmaceutique', 'SAC', 'Sachet'],
      // Types de visite (Visites → nouvelle visite).
      ['type_visite', 'AMBU', 'Ambulatoire', true],
      ['type_visite', 'HOSP', 'Hospitalisation'],
      ['type_visite', 'URG', 'Urgence'],
    ];
    for (const [categorie, code, libelle, parDefaut, parentCode] of refLists) {
      await client.query(
        'INSERT INTO reference_lists (categorie, code, libelle, par_defaut, parent_code) SELECT $1::varchar, $2::varchar, $3::varchar, $4::boolean, $5::varchar WHERE NOT EXISTS (SELECT 1 FROM reference_lists WHERE categorie = $1::varchar AND code = $2::varchar)',
        [categorie, code, libelle, parDefaut || false, parentCode || null]
      );
    }

    // Seed a default facility when none exists and backfill NULL facility_id
    // rows so facilityScope() always resolves a valid connect target.
    await client.query(`
      DO $$
      DECLARE
        default_facility_id INTEGER;
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM facilities LIMIT 1) THEN
          INSERT INTO facilities (nom, type_facility, actif, created_at)
          VALUES ('Hôpital Principal', 'hopital', TRUE, NOW())
          RETURNING id INTO default_facility_id;
        ELSE
          SELECT id INTO default_facility_id FROM facilities WHERE actif = TRUE ORDER BY id LIMIT 1;
        END IF;
        UPDATE users    SET facility_id = default_facility_id WHERE facility_id IS NULL;
        UPDATE patients SET facility_id = default_facility_id WHERE facility_id IS NULL;
        UPDATE services SET facility_id = default_facility_id WHERE facility_id IS NULL;
        UPDATE recettes  SET facility_id = default_facility_id WHERE facility_id IS NULL;
        UPDATE depenses  SET facility_id = default_facility_id WHERE facility_id IS NULL;
      END $$;
    `);

    // Migration: link existing villes to Cameroun
    await client.query("UPDATE reference_lists SET parent_code = 'CM' WHERE categorie = 'ville' AND parent_code IS NULL");

    console.log('Database initialized successfully');
  } catch (err) {
    console.error('Error initializing database:', err);
    throw err;
  } finally {
    client.release();
  }
};

export default initDB;
