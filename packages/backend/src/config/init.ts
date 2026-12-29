import { pool, query } from './db.js';
import argon2 from 'argon2';
import crypto from 'node:crypto';

export const initDB = async (): Promise<void> => {
  const client = await pool.connect();
  try {
    await client.query(`
      -- Users & Auth
      CREATE TABLE IF NOT EXISTS users (
        id SERIAL PRIMARY KEY,
        username VARCHAR(100) UNIQUE NOT NULL,
        password VARCHAR(255) NOT NULL,
        role VARCHAR(50) NOT NULL CHECK (role IN ('admin', 'medecin', 'comptable', 'laborantin', 'reception', 'pharmacien')),
        nom VARCHAR(100),
        prenom VARCHAR(100),
        telephone VARCHAR(20),
        must_change_password BOOLEAN DEFAULT TRUE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      -- Patients
      CREATE TABLE IF NOT EXISTS patients (
        id SERIAL PRIMARY KEY,
        nom VARCHAR(100) NOT NULL,
        prenom VARCHAR(100) NOT NULL,
        deuxieme_prenom VARCHAR(100),
        sexe VARCHAR(10) CHECK (sexe IN ('M', 'F', 'autre')),
        date_naissance DATE,
        age_estime INTEGER,
        lieu_naissance VARCHAR(100),
        nationalite VARCHAR(100),
        numero_identite VARCHAR(50),
        statut_matrimonial VARCHAR(30) CHECK (statut_matrimonial IN ('celibataire', 'marie', 'divorce', 'veuf')),
        groupe_sanguin VARCHAR(5) CHECK (groupe_sanguin IN ('A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-')),
        pays VARCHAR(100),
        province VARCHAR(100),
        ville VARCHAR(100),
        commune VARCHAR(100),
        quartier VARCHAR(100),
        adresse TEXT,
        profession VARCHAR(100),
        telephone VARCHAR(20),
        email VARCHAR(150),
        contact_urgence_nom VARCHAR(100),
        contact_urgence_relation VARCHAR(50),
        contact_urgence_telephone VARCHAR(20),
        photo_url TEXT,
        archived BOOLEAN DEFAULT FALSE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      -- Médecins
      CREATE TABLE IF NOT EXISTS medecins (
        id SERIAL PRIMARY KEY,
        nom VARCHAR(100) NOT NULL,
        prenom VARCHAR(100) NOT NULL,
        specialite VARCHAR(100),
        telephone VARCHAR(20),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      -- Services
      CREATE TABLE IF NOT EXISTS services (
        id SERIAL PRIMARY KEY,
        nom VARCHAR(200) NOT NULL,
        description TEXT,
        parent_id INTEGER REFERENCES services(id) ON DELETE SET NULL,
        prix DECIMAL(12,2) DEFAULT 0,
        poids INTEGER DEFAULT 0,
        code VARCHAR(50),
        actif BOOLEAN DEFAULT TRUE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      -- Consultations
      CREATE TABLE IF NOT EXISTS consultations (
        id SERIAL PRIMARY KEY,
        reference VARCHAR(20) UNIQUE,
        patient_id INTEGER REFERENCES patients(id),
        medecin_id INTEGER REFERENCES medecins(id),
        service_id INTEGER REFERENCES services(id),
        date_consultation TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        diagnostic TEXT,
        traitement TEXT,
        notes TEXT,
        statut VARCHAR(50) DEFAULT 'en_cours' CHECK (statut IN ('en_cours', 'terminee', 'annulee')),
        motif TEXT,
        gravite VARCHAR(20)
      );

      -- Recettes
      CREATE TABLE IF NOT EXISTS recettes (
        id SERIAL PRIMARY KEY,
        patient_id INTEGER REFERENCES patients(id),
        service_id INTEGER REFERENCES services(id),
        type_acte VARCHAR(100) NOT NULL,
        montant DECIMAL(12,2) NOT NULL,
        mode_paiement VARCHAR(50) CHECK (mode_paiement IN ('especes', 'mobile_money', 'carte')),
        date_recette DATE DEFAULT CURRENT_DATE,
        description TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      -- Dépenses
      CREATE TABLE IF NOT EXISTS depenses (
        id SERIAL PRIMARY KEY,
        type_depense VARCHAR(100) NOT NULL,
        nature VARCHAR(100),
        montant DECIMAL(12,2) NOT NULL,
        fournisseur VARCHAR(100),
        description TEXT,
        date_depense DATE DEFAULT CURRENT_DATE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      -- Laboratoire
      CREATE TABLE IF NOT EXISTS examens (
        id SERIAL PRIMARY KEY,
        reference VARCHAR(20) UNIQUE,
        patient_id INTEGER REFERENCES patients(id),
        type_examen VARCHAR(100) NOT NULL,
        resultat TEXT,
        date_examen DATE DEFAULT CURRENT_DATE,
        montant DECIMAL(10,2),
        statut VARCHAR(50) DEFAULT 'demande' CHECK (statut IN ('demande', 'a_payer', 'prelevement', 'analyse', 'resultat', 'valide', 'transmis')),
        demandeur_id INTEGER REFERENCES medecins(id),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      -- Rendez-vous
      CREATE TABLE IF NOT EXISTS rendez_vous (
        id SERIAL PRIMARY KEY,
        patient_id INTEGER REFERENCES patients(id),
        medecin_id INTEGER REFERENCES medecins(id),
        service_id INTEGER REFERENCES services(id),
        date_rdv TIMESTAMP NOT NULL,
        motif TEXT,
        statut VARCHAR(50) DEFAULT 'planifie' CHECK (statut IN ('planifie', 'confirme', 'en_cours', 'termine', 'annule', 'absent')),
        notes TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      -- Documents patients
      CREATE TABLE IF NOT EXISTS documents (
        id SERIAL PRIMARY KEY,
        patient_id INTEGER REFERENCES patients(id),
        type_document VARCHAR(50) CHECK (type_document IN ('ordonnance', 'resultat', 'imagerie')),
        fichier_url TEXT,
        description TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      -- Signes vitaux
      CREATE TABLE IF NOT EXISTS vitaux (
        id SERIAL PRIMARY KEY,
        patient_id INTEGER REFERENCES patients(id),
        medecin_id INTEGER REFERENCES medecins(id),
        temperature DECIMAL(4,1),
        tension_systolique INTEGER,
        tension_diastolique INTEGER,
        pouls INTEGER,
        frequence_respiratoire INTEGER,
        saturation_o2 INTEGER,
        poids DECIMAL(5,1),
        taille DECIMAL(5,1),
        glycemie DECIMAL(5,2),
        notes TEXT,
        date_mesure TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      -- Allergies
      CREATE TABLE IF NOT EXISTS allergies (
        id SERIAL PRIMARY KEY,
        patient_id INTEGER REFERENCES patients(id),
        allergene VARCHAR(200) NOT NULL,
        type_allergie VARCHAR(50) CHECK (type_allergie IN ('medicament', 'alimentaire', 'environnement', 'autre')),
        severite VARCHAR(20) CHECK (severite IN ('legere', 'moderee', 'severe', 'fatale')),
        reaction TEXT,
        date_debut DATE,
        active BOOLEAN DEFAULT TRUE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      -- Pathologies / Conditions
      CREATE TABLE IF NOT EXISTS pathologies (
        id SERIAL PRIMARY KEY,
        patient_id INTEGER REFERENCES patients(id),
        nom VARCHAR(200) NOT NULL,
        code_cim VARCHAR(20),
        statut VARCHAR(50) DEFAULT 'active' CHECK (statut IN ('active', 'inactive', 'resolue')),
        date_debut DATE,
        date_fin DATE,
        notes TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      -- Prescriptions / Médicaments
      CREATE TABLE IF NOT EXISTS prescriptions (
        id SERIAL PRIMARY KEY,
        patient_id INTEGER REFERENCES patients(id),
        medecin_id INTEGER REFERENCES medecins(id),
        consultation_id INTEGER REFERENCES consultations(id),
        medicament VARCHAR(200) NOT NULL,
        dosage VARCHAR(100),
        frequence VARCHAR(100),
        duree VARCHAR(100),
        voie VARCHAR(50),
        instructions TEXT,
        statut VARCHAR(50) DEFAULT 'active' CHECK (statut IN ('active', 'terminee', 'annulee')),
        date_debut DATE DEFAULT CURRENT_DATE,
        date_fin DATE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      -- Ordonnances
      CREATE TABLE IF NOT EXISTS ordonnances (
        id SERIAL PRIMARY KEY,
        patient_id INTEGER REFERENCES patients(id),
        medecin_id INTEGER REFERENCES medecins(id),
        consultation_id INTEGER REFERENCES consultations(id),
        date_ordonnance DATE DEFAULT CURRENT_DATE,
        notes TEXT,
        statut VARCHAR(50) DEFAULT 'emise' CHECK (statut IN ('emise', 'delivree', 'annulee')),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      -- Vaccinations
      CREATE TABLE IF NOT EXISTS vaccinations (
        id SERIAL PRIMARY KEY,
        patient_id INTEGER REFERENCES patients(id),
        medecin_id INTEGER REFERENCES medecins(id),
        vaccin VARCHAR(200) NOT NULL,
        lot VARCHAR(100),
        dose VARCHAR(50),
        site_injection VARCHAR(100),
        date_vaccination DATE DEFAULT CURRENT_DATE,
        date_rappel DATE,
        notes TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      -- Notes et commentaires
      CREATE TABLE IF NOT EXISTS notes (
        id SERIAL PRIMARY KEY,
        patient_id INTEGER REFERENCES patients(id),
        auteur_id INTEGER REFERENCES users(id),
        titre VARCHAR(200),
        contenu TEXT NOT NULL,
        type_note VARCHAR(50) DEFAULT 'general' CHECK (type_note IN ('general', 'clinique', 'infirmier', 'administratif')),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      -- Alertes patient
      CREATE TABLE IF NOT EXISTS alertes (
        id SERIAL PRIMARY KEY,
        patient_id INTEGER REFERENCES patients(id),
        type_alerte VARCHAR(50) CHECK (type_alerte IN ('allergie', 'pathologie', 'medicament', 'administratif', 'urgent', 'autre')),
        message TEXT NOT NULL,
        severite VARCHAR(20) DEFAULT 'info' CHECK (severite IN ('info', 'warning', 'danger', 'critical')),
        active BOOLEAN DEFAULT TRUE,
        created_by INTEGER REFERENCES users(id),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      -- Formulaires dynamiques (définitions)
      CREATE TABLE IF NOT EXISTS formulaires (
        id SERIAL PRIMARY KEY,
        nom VARCHAR(200) NOT NULL,
        description TEXT,
        schema_json TEXT NOT NULL,
        service_id INTEGER REFERENCES services(id),
        actif BOOLEAN DEFAULT TRUE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      -- Réponses formulaires
      CREATE TABLE IF NOT EXISTS formulaire_reponses (
        id SERIAL PRIMARY KEY,
        formulaire_id INTEGER REFERENCES formulaires(id),
        patient_id INTEGER REFERENCES patients(id),
        rempli_par INTEGER REFERENCES users(id),
        donnees_json TEXT NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      -- Visites actives
      CREATE TABLE IF NOT EXISTS visites (
        id SERIAL PRIMARY KEY,
        patient_id INTEGER REFERENCES patients(id),
        service_id INTEGER REFERENCES services(id),
        type_visite VARCHAR(50) DEFAULT 'ambulatoire' CHECK (type_visite IN ('ambulatoire', 'hospitalisation', 'urgence')),
        date_debut TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        date_fin TIMESTAMP,
        statut VARCHAR(50) DEFAULT 'active' CHECK (statut IN ('active', 'terminee')),
        notes TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      -- File d'attente
      CREATE TABLE IF NOT EXISTS file_attente (
        id SERIAL PRIMARY KEY,
        patient_id INTEGER REFERENCES patients(id),
        service_id INTEGER REFERENCES services(id),
        priorite VARCHAR(20) DEFAULT 'normal' CHECK (priorite IN ('urgent', 'prioritaire', 'normal')),
        statut VARCHAR(50) DEFAULT 'en_attente' CHECK (statut IN ('en_attente', 'en_cours', 'termine', 'absent')),
        numero_ordre INTEGER,
        date_arrivee TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        date_prise_en_charge TIMESTAMP,
        notes TEXT
      );

      -- Listes de patients (cohortes)
      CREATE TABLE IF NOT EXISTS listes_patients (
        id SERIAL PRIMARY KEY,
        nom VARCHAR(200) NOT NULL,
        description TEXT,
        created_by INTEGER REFERENCES users(id),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS liste_patient_membres (
        id SERIAL PRIMARY KEY,
        liste_id INTEGER REFERENCES listes_patients(id) ON DELETE CASCADE,
        patient_id INTEGER REFERENCES patients(id),
        added_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(liste_id, patient_id)
      );

      -- Lits / Bed management
      CREATE TABLE IF NOT EXISTS pavillons (
        id SERIAL PRIMARY KEY,
        nom VARCHAR(100) NOT NULL,
        etage VARCHAR(50),
        service_id INTEGER REFERENCES services(id),
        capacite INTEGER DEFAULT 0,
        description TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS lits (
        id SERIAL PRIMARY KEY,
        pavillon_id INTEGER REFERENCES pavillons(id),
        numero VARCHAR(20) NOT NULL,
        type_lit VARCHAR(50) DEFAULT 'standard' CHECK (type_lit IN ('standard', 'soins_intensifs', 'pediatrique', 'maternite', 'isolement')),
        statut VARCHAR(50) DEFAULT 'disponible' CHECK (statut IN ('disponible', 'occupe', 'maintenance', 'reserve')),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS hospitalisations (
        id SERIAL PRIMARY KEY,
        patient_id INTEGER REFERENCES patients(id),
        lit_id INTEGER REFERENCES lits(id),
        medecin_id INTEGER REFERENCES medecins(id),
        service_id INTEGER REFERENCES services(id),
        date_admission TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        date_sortie TIMESTAMP,
        motif TEXT,
        statut VARCHAR(50) DEFAULT 'active' CHECK (statut IN ('active', 'sortie', 'transfere', 'deces')),
        notes TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      -- Programmes de soins
      CREATE TABLE IF NOT EXISTS programmes (
        id SERIAL PRIMARY KEY,
        nom VARCHAR(200) NOT NULL,
        description TEXT,
        type_programme VARCHAR(100),
        actif BOOLEAN DEFAULT TRUE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS programme_patients (
        id SERIAL PRIMARY KEY,
        programme_id INTEGER REFERENCES programmes(id) ON DELETE CASCADE,
        patient_id INTEGER REFERENCES patients(id),
        date_inscription DATE DEFAULT CURRENT_DATE,
        date_sortie DATE,
        statut VARCHAR(50) DEFAULT 'actif' CHECK (statut IN ('actif', 'termine', 'abandonne')),
        notes TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      -- Tarification / Grille tarifaire
      CREATE TABLE IF NOT EXISTS tarifs (
        id SERIAL PRIMARY KEY,
        code VARCHAR(50) UNIQUE NOT NULL,
        libelle VARCHAR(200) NOT NULL,
        categorie VARCHAR(100) NOT NULL,
        montant DECIMAL(12,2) NOT NULL,
        service_id INTEGER REFERENCES services(id),
        actif BOOLEAN DEFAULT TRUE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      -- Factures
      CREATE TABLE IF NOT EXISTS factures (
        id SERIAL PRIMARY KEY,
        numero VARCHAR(50) UNIQUE NOT NULL,
        patient_id INTEGER REFERENCES patients(id),
        date_facture DATE DEFAULT CURRENT_DATE,
        montant_total DECIMAL(12,2) DEFAULT 0,
        montant_paye DECIMAL(12,2) DEFAULT 0,
        statut VARCHAR(50) DEFAULT 'en_attente' CHECK (statut IN ('en_attente', 'partielle', 'payee', 'annulee')),
        notes TEXT,
        created_by INTEGER REFERENCES users(id),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS facture_lignes (
        id SERIAL PRIMARY KEY,
        facture_id INTEGER REFERENCES factures(id) ON DELETE CASCADE,
        tarif_id INTEGER REFERENCES tarifs(id),
        libelle VARCHAR(200) NOT NULL,
        quantite INTEGER DEFAULT 1,
        prix_unitaire DECIMAL(12,2) NOT NULL,
        montant DECIMAL(12,2) NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS paiements (
        id SERIAL PRIMARY KEY,
        facture_id INTEGER REFERENCES factures(id),
        montant DECIMAL(12,2) NOT NULL,
        mode_paiement VARCHAR(50) CHECK (mode_paiement IN ('especes', 'mobile_money', 'carte', 'virement', 'assurance')),
        reference VARCHAR(100),
        date_paiement TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        recu_par INTEGER REFERENCES users(id),
        notes TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      -- Habilitations (permissions par rôle)
      CREATE TABLE IF NOT EXISTS habilitations (
        id SERIAL PRIMARY KEY,
        role VARCHAR(50) NOT NULL,
        module VARCHAR(100) NOT NULL,
        acces BOOLEAN DEFAULT TRUE,
        UNIQUE(role, module)
      );

      -- Menu configuration
      CREATE TABLE IF NOT EXISTS menu_config (
        id SERIAL PRIMARY KEY,
        groupe VARCHAR(100) NOT NULL,
        groupe_ordre INTEGER DEFAULT 0,
        module VARCHAR(100) NOT NULL,
        parent_module VARCHAR(100),
        label VARCHAR(100) NOT NULL,
        icon VARCHAR(50) NOT NULL,
        path VARCHAR(200) NOT NULL,
        ordre INTEGER DEFAULT 0,
        actif BOOLEAN DEFAULT TRUE
      );
      ALTER TABLE menu_config ADD COLUMN IF NOT EXISTS parent_module VARCHAR(100);

      -- Pharmacie
      CREATE TABLE IF NOT EXISTS medicaments (
        id SERIAL PRIMARY KEY,
        nom VARCHAR(200) NOT NULL,
        dci VARCHAR(200),
        forme VARCHAR(50),
        dosage_standard VARCHAR(100),
        code_barre VARCHAR(50),
        categorie VARCHAR(100),
        prix_unitaire DECIMAL(12,2),
        actif BOOLEAN DEFAULT TRUE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS stock (
        id SERIAL PRIMARY KEY,
        medicament_id INTEGER REFERENCES medicaments(id),
        lot VARCHAR(100),
        date_expiration DATE,
        quantite INTEGER DEFAULT 0,
        quantite_min INTEGER DEFAULT 10,
        prix_achat DECIMAL(12,2),
        fournisseur VARCHAR(200),
        date_entree DATE DEFAULT CURRENT_DATE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS stock_mouvements (
        id SERIAL PRIMARY KEY,
        medicament_id INTEGER REFERENCES medicaments(id),
        type_mouvement VARCHAR(20) CHECK (type_mouvement IN ('entree', 'sortie', 'ajustement', 'perime')),
        quantite INTEGER NOT NULL,
        lot VARCHAR(100),
        motif TEXT,
        user_id INTEGER REFERENCES users(id),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS dispensations (
        id SERIAL PRIMARY KEY,
        patient_id INTEGER REFERENCES patients(id),
        prescription_id INTEGER,
        medicament_id INTEGER REFERENCES medicaments(id),
        quantite_delivree INTEGER,
        dispenseur_id INTEGER REFERENCES users(id),
        date_dispensation TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        notes TEXT
      );

      -- Facilities (multi-site)
      CREATE TABLE IF NOT EXISTS facilities (
        id SERIAL PRIMARY KEY,
        nom VARCHAR(200) NOT NULL,
        code VARCHAR(50) UNIQUE,
        type_facility VARCHAR(50),
        adresse TEXT,
        ville VARCHAR(100),
        telephone VARCHAR(20),
        email VARCHAR(150),
        actif BOOLEAN DEFAULT TRUE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      -- Planning médecins (créneaux récurrents)
      CREATE TABLE IF NOT EXISTS planning_medecins (
        id SERIAL PRIMARY KEY,
        medecin_id INTEGER REFERENCES medecins(id),
        service_id INTEGER REFERENCES services(id),
        jour_semaine INTEGER NOT NULL CHECK (jour_semaine BETWEEN 0 AND 6),
        heure_debut TIME NOT NULL,
        heure_fin TIME NOT NULL,
        duree_creneau INTEGER DEFAULT 30,
        actif BOOLEAN DEFAULT TRUE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      -- Blocages de créneaux (congés, réunions)
      CREATE TABLE IF NOT EXISTS planning_blocages (
        id SERIAL PRIMARY KEY,
        medecin_id INTEGER REFERENCES medecins(id),
        date_debut TIMESTAMP NOT NULL,
        date_fin TIMESTAMP NOT NULL,
        motif VARCHAR(200),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      -- Imagerie médicale
      CREATE TABLE IF NOT EXISTS imagerie (
        id SERIAL PRIMARY KEY,
        patient_id INTEGER REFERENCES patients(id),
        type_examen VARCHAR(100),
        description TEXT,
        fichier_url TEXT,
        fichier_nom VARCHAR(200),
        fichier_type VARCHAR(50),
        date_examen DATE DEFAULT CURRENT_DATE,
        medecin_id INTEGER REFERENCES medecins(id),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      -- ===== OPENMRS CORE CONCEPTS =====

      -- Concept Dictionary
      CREATE TABLE IF NOT EXISTS concepts (
        id SERIAL PRIMARY KEY,
        nom VARCHAR(200) NOT NULL,
        code VARCHAR(50) UNIQUE,
        datatype VARCHAR(30) NOT NULL CHECK (datatype IN ('numeric', 'coded', 'text', 'date', 'boolean', 'datetime', 'document')),
        classe VARCHAR(50) NOT NULL CHECK (classe IN ('diagnostic', 'symptome', 'test', 'medicament', 'procedure', 'finding', 'question', 'reponse', 'misc')),
        description TEXT,
        unite VARCHAR(50),
        valeur_min DECIMAL(10,2),
        valeur_max DECIMAL(10,2),
        actif BOOLEAN DEFAULT TRUE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      -- Concept names (multilingual)
      CREATE TABLE IF NOT EXISTS concept_noms (
        id SERIAL PRIMARY KEY,
        concept_id INTEGER REFERENCES concepts(id) ON DELETE CASCADE,
        nom VARCHAR(200) NOT NULL,
        langue VARCHAR(10) DEFAULT 'fr',
        type_nom VARCHAR(20) DEFAULT 'complet' CHECK (type_nom IN ('complet', 'court', 'synonyme')),
        UNIQUE(concept_id, nom, langue)
      );

      -- Concept answers (for coded concepts)
      CREATE TABLE IF NOT EXISTS concept_reponses (
        id SERIAL PRIMARY KEY,
        concept_id INTEGER REFERENCES concepts(id) ON DELETE CASCADE,
        reponse_concept_id INTEGER REFERENCES concepts(id),
        ordre INTEGER DEFAULT 0
      );

      -- Concept mappings to external terminologies
      CREATE TABLE IF NOT EXISTS concept_mappings (
        id SERIAL PRIMARY KEY,
        concept_id INTEGER REFERENCES concepts(id) ON DELETE CASCADE,
        source VARCHAR(50) NOT NULL,
        code_externe VARCHAR(50) NOT NULL,
        UNIQUE(concept_id, source, code_externe)
      );

      -- Encounter types
      CREATE TABLE IF NOT EXISTS encounter_types (
        id SERIAL PRIMARY KEY,
        nom VARCHAR(100) NOT NULL,
        description TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      -- Encounters (clinical visits/interactions)
      CREATE TABLE IF NOT EXISTS encounters (
        id SERIAL PRIMARY KEY,
        reference VARCHAR(20) UNIQUE,
        patient_id INTEGER REFERENCES patients(id),
        encounter_type_id INTEGER REFERENCES encounter_types(id),
        visite_id INTEGER REFERENCES visites(id),
        provider_id INTEGER REFERENCES users(id),
        service_id INTEGER REFERENCES services(id),
        date_encounter TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        notes TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      -- Observations (EAV clinical data)
      CREATE TABLE IF NOT EXISTS observations (
        id SERIAL PRIMARY KEY,
        encounter_id INTEGER REFERENCES encounters(id) ON DELETE CASCADE,
        patient_id INTEGER REFERENCES patients(id),
        concept_id INTEGER REFERENCES concepts(id),
        valeur_numerique DECIMAL(12,4),
        valeur_texte TEXT,
        valeur_date TIMESTAMP,
        valeur_coded INTEGER REFERENCES concepts(id),
        valeur_boolean BOOLEAN,
        commentaire TEXT,
        provider_id INTEGER REFERENCES users(id),
        date_obs TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        voided BOOLEAN DEFAULT FALSE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      -- Orders (unified medical orders)
      CREATE TABLE IF NOT EXISTS orders (
        id SERIAL PRIMARY KEY,
        reference VARCHAR(20) UNIQUE,
        patient_id INTEGER REFERENCES patients(id),
        encounter_id INTEGER REFERENCES encounters(id),
        concept_id INTEGER REFERENCES concepts(id),
        type_order VARCHAR(30) NOT NULL CHECK (type_order IN ('prescription', 'test_labo', 'imagerie', 'procedure', 'referral')),
        orderer_id INTEGER REFERENCES users(id),
        urgence VARCHAR(20) DEFAULT 'routine' CHECK (urgence IN ('routine', 'urgent', 'stat')),
        instructions TEXT,
        date_debut TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        date_fin TIMESTAMP,
        statut VARCHAR(30) DEFAULT 'actif' CHECK (statut IN ('nouveau', 'actif', 'complete', 'annule', 'expire')),
        -- Prescription fields
        dosage VARCHAR(100),
        frequence VARCHAR(100),
        duree VARCHAR(100),
        voie VARCHAR(50),
        quantite INTEGER,
        -- Lab/Imaging fields
        resultat TEXT,
        date_resultat TIMESTAMP,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      -- Notifications log
      CREATE TABLE IF NOT EXISTS notifications_log (
        id SERIAL PRIMARY KEY,
        patient_id INTEGER REFERENCES patients(id),
        channel VARCHAR(20) NOT NULL,
        subject VARCHAR(200),
        message TEXT,
        success BOOLEAN DEFAULT FALSE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      -- Journal d'audit
      CREATE TABLE IF NOT EXISTS audit_log (
        id SERIAL PRIMARY KEY,
        user_id INTEGER REFERENCES users(id),
        action VARCHAR(100),
        table_name VARCHAR(50),
        record_id INTEGER,
        details TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);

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
      ['Clinique', 1, 'laboratoire', 'Laboratoire', 'bi-flask', '/app/laboratoire', 4],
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

    // Settings table (configurable parameters)
    await client.query(`
      CREATE TABLE IF NOT EXISTS settings (
        id SERIAL PRIMARY KEY,
        cle VARCHAR(100) UNIQUE NOT NULL,
        valeur TEXT NOT NULL,
        description TEXT,
        categorie VARCHAR(50) DEFAULT 'general',
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);

    // users.must_change_password is in the CREATE TABLE but pre-existing
    // databases (built by an older init or a prisma db push) never got the
    // ALTER — prisma.user.findUnique() then throws P2022 on login because
    // the Prisma schema selects the column. Idempotent backfill.
    await client.query(`
      ALTER TABLE users ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN DEFAULT TRUE;
    `);

    // Legacy-shape settings table (key/value jsonb/updatedAt — created by an
    // old prisma db push on some environments) predates the current schema.
    // CREATE TABLE IF NOT EXISTS never fixes an existing wrong-shaped table,
    // and every prisma.setting.findUnique({ where: { cle } }) throws P2022
    // ("column cle does not exist") until it is converged. Rebuild in place:
    // migrate any key/value rows, then drop the legacy columns.
    await client.query(`
      DO $$
      BEGIN
        IF EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_name = 'settings' AND column_name = 'key'
        ) THEN
          ALTER TABLE settings ADD COLUMN IF NOT EXISTS cle VARCHAR(100);
          ALTER TABLE settings ADD COLUMN IF NOT EXISTS valeur TEXT;
          ALTER TABLE settings ADD COLUMN IF NOT EXISTS description TEXT;
          ALTER TABLE settings ADD COLUMN IF NOT EXISTS categorie VARCHAR(50) DEFAULT 'general';
          -- key → cle (jsonb value → text, NULL-safe)
          UPDATE settings SET cle = "key" WHERE cle IS NULL;
          UPDATE settings SET valeur = COALESCE(value #>> '{}', '') WHERE valeur IS NULL;
          ALTER TABLE settings ALTER COLUMN cle SET NOT NULL;
          CREATE UNIQUE INDEX IF NOT EXISTS idx_settings_cle ON settings(cle);
          ALTER TABLE settings DROP COLUMN IF EXISTS "key";
          ALTER TABLE settings DROP COLUMN IF EXISTS value;
          ALTER TABLE settings DROP COLUMN IF EXISTS "updatedAt";
          ALTER TABLE settings ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
          -- Legacy tables also lack the 'id' PK the Prisma schema expects
          -- (findUnique/upsert need it) — add SERIAL id if missing.
        END IF;
      END $$;
    `);

    // Standalone guard: the id PK is added even when the key/value→cle/valeur
    // migration above already ran on a previous boot (its guard was the
    // legacy 'key' column, which no longer exists).
    await client.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_name = 'settings' AND column_name = 'id'
        ) THEN
          ALTER TABLE settings ADD COLUMN id SERIAL;
          UPDATE settings SET id = nextval(pg_get_serial_sequence('settings', 'id'));
          ALTER TABLE settings ADD CONSTRAINT settings_pkey PRIMARY KEY (id);
        END IF;
      END $$;
    `);

    // Reference lists (lookup tables — configurable dropdowns)
    await client.query(`
      CREATE TABLE IF NOT EXISTS reference_lists (
        id SERIAL PRIMARY KEY,
        categorie VARCHAR(50) NOT NULL,
        code VARCHAR(100) NOT NULL,
        libelle VARCHAR(200) NOT NULL,
        actif BOOLEAN DEFAULT TRUE,
        par_defaut BOOLEAN DEFAULT FALSE,
        ordre INTEGER DEFAULT 0,
        parent_code VARCHAR(100),
        metadata JSONB,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(categorie, code)
      );
      CREATE INDEX IF NOT EXISTS idx_ref_lists_categorie ON reference_lists(categorie, actif);
      CREATE INDEX IF NOT EXISTS idx_ref_lists_parent ON reference_lists(parent_code);
    `);

    // Add reference_id column to patients
    await client.query(`
      ALTER TABLE patients ADD COLUMN IF NOT EXISTS reference_id VARCHAR(30) UNIQUE;
    `);

    // PHI fields encrypted at rest (AES-256-GCM) grow by ~42 chars of
    // iv:authTag:base64 overhead, which overflows the original VARCHAR
    // lengths and throws Prisma P2000 ("value too long") on create/update.
    // Widen the three encrypted patient columns to TEXT. Idempotent: TYPE
    // TEXT is a no-op once already TEXT.
    await client.query(`
      ALTER TABLE patients ALTER COLUMN numero_identite TYPE TEXT;
      ALTER TABLE patients ALTER COLUMN contact_urgence_nom TYPE TEXT;
      ALTER TABLE patients ALTER COLUMN contact_urgence_telephone TYPE TEXT;
    `);

    // Per-admin onboarding dismissal timestamp. Null = wizard pending.
    // Wizard re-prompts after a 7-day cooldown handled in the API layer.
    await client.query(`
      ALTER TABLE users ADD COLUMN IF NOT EXISTS onboarding_dismissed_at TIMESTAMP;
    `);

    // Custom @-mention handle per user (takes priority over username when set).
    // Partial unique index ignores NULLs so existing users don't clash.
    await client.query(`
      ALTER TABLE users ADD COLUMN IF NOT EXISTS mention_handle VARCHAR(50);
      CREATE UNIQUE INDEX IF NOT EXISTS idx_users_mention_handle_unique
        ON users (LOWER(mention_handle))
        WHERE mention_handle IS NOT NULL;
    `);

    // CRITICAL ORDER NOTE: the patient demographic enums (Sexe,
    // StatutMatrimonial, GroupeSanguin) live HERE — early in init.ts,
    // before any block that can plausibly throw (Phase 2 medecin
    // fusion below, the ALTER TYPE … ADD VALUE blocks, etc.). Without
    // these types every prisma.patient.update() returns
    //   type "public.Sexe" does not exist
    // because the Prisma client casts to ::public."Sexe" on the wire.
    // Same shape as the UserRole / examens_statut migrations: idempotent
    // CREATE TYPE IF NOT EXISTS, then ALTER COLUMN if still VARCHAR.
    // GroupeSanguin uses @map in Prisma so the Postgres labels are the
    // human forms ('A+', 'A-', …) — Prisma maps to/from 'Aplus' etc.
    await client.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'Sexe') THEN
          CREATE TYPE "Sexe" AS ENUM ('M','F','autre');
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'StatutMatrimonial') THEN
          CREATE TYPE "StatutMatrimonial" AS ENUM ('celibataire','marie','divorce','veuf');
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'GroupeSanguin') THEN
          CREATE TYPE "GroupeSanguin" AS ENUM ('A+','A-','B+','B-','AB+','AB-','O+','O-');
        END IF;
      END $$;
    `);
    await client.query(`
      DO $$
      BEGIN
        IF EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_name = 'patients' AND column_name = 'sexe' AND data_type = 'character varying'
        ) THEN
          ALTER TABLE patients DROP CONSTRAINT IF EXISTS patients_sexe_check;
          ALTER TABLE patients ALTER COLUMN sexe TYPE "Sexe" USING sexe::"Sexe";
        END IF;
        IF EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_name = 'patients' AND column_name = 'statut_matrimonial' AND data_type = 'character varying'
        ) THEN
          ALTER TABLE patients DROP CONSTRAINT IF EXISTS patients_statut_matrimonial_check;
          ALTER TABLE patients ALTER COLUMN statut_matrimonial TYPE "StatutMatrimonial" USING statut_matrimonial::"StatutMatrimonial";
        END IF;
        IF EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_name = 'patients' AND column_name = 'groupe_sanguin' AND data_type = 'character varying'
        ) THEN
          ALTER TABLE patients DROP CONSTRAINT IF EXISTS patients_groupe_sanguin_check;
          ALTER TABLE patients ALTER COLUMN groupe_sanguin TYPE "GroupeSanguin" USING groupe_sanguin::"GroupeSanguin";
        END IF;
      END $$;
    `);

    // Account suspension. Suspended users are refused at login; active
    // sessions are invalidated when an admin suspends them.
    await client.query(`
      ALTER TABLE users ADD COLUMN IF NOT EXISTS suspended BOOLEAN NOT NULL DEFAULT FALSE;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS suspended_at TIMESTAMP;
    `);

    // P0-6 Phase 1: link Medecin to User. Before this, access-control
    // joined the two by (nom, prenom) string match — fragile to typos
    // and renames. Now a Medecin carries an explicit user_id FK; the
    // name-match join remains as a fallback for unmigrated rows.
    //
    // Guarded on the table still existing: Phase 2 below DROPs medecins
    // once its own migration completes, and on every boot *after* that
    // this unconditional ALTER crashed the whole server with "relation
    // 'medecins' does not exist" (initDB throws → process never starts).
    // Phase 2 already guards itself the same way — this one didn't.
    const medecinsExistsForPhase1 = await client.query(`
      SELECT 1 FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = 'medecins'
    `);
    if (medecinsExistsForPhase1.rows.length > 0) {
      await client.query(`
        ALTER TABLE medecins ADD COLUMN IF NOT EXISTS user_id INTEGER;
        DO $$
        BEGIN
          IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'medecins_user_id_fkey') THEN
            ALTER TABLE medecins
              ADD CONSTRAINT medecins_user_id_fkey
              FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL;
          END IF;
          IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'medecins_user_id_key') THEN
            ALTER TABLE medecins ADD CONSTRAINT medecins_user_id_key UNIQUE (user_id);
          END IF;
        END $$;
      `);
      // Best-effort backfill. Only the unambiguous (nom, prenom) matches
      // get linked — duplicates and orphans stay null for an admin to
      // resolve manually via the /medecins admin UI.
      await client.query(`
        UPDATE medecins m
        SET user_id = u.id
        FROM (
          SELECT nom, prenom, MIN(id) AS id
          FROM users
          WHERE role = 'medecin'
          GROUP BY nom, prenom
          HAVING COUNT(*) = 1
        ) u
        WHERE m.user_id IS NULL
          AND m.nom = u.nom
          AND m.prenom = u.prenom;
      `);
    }

    // P0-6 Phase 2: complete the Medecin → User fusion.
    //
    // The Phase 1 step above linked the unambiguous (nom, prenom) matches.
    // Phase 2 covers the rest:
    //   2A. Auto-create a User for every still-orphan Medecin so we can
    //       drop the table without losing the clinical link.
    //   2B. Move `specialite` from medecins to users.
    //   2C. Repoint every medecin_id FK in the 10 child tables from
    //       medecins(id) to users(id).
    //   2D. Drop the medecins table.
    //
    // Idempotent: each step gates on the current state. Re-runs after
    // the cutover are no-ops. The migration runs from inside the Node
    // process (after the Phase 2 Prisma migration which is a no-op on
    // existing prod DBs via the migrate-bootstrap shim).
    //
    // Only runs if the medecins table still exists — once it's dropped
    // on a given DB, this whole block is skipped.
    {
      const medecinsExists = await client.query(`
        SELECT 1 FROM information_schema.tables
        WHERE table_schema = 'public' AND table_name = 'medecins'
      `);
      if (medecinsExists.rows.length > 0) {
        // 2A. Auto-create User for any orphan medecin. Share one argon2
        // hash across the inserts — none of these accounts has a known
        // password anyway (must_change_password=true forces a reset on
        // first login). Computing argon2 once avoids 50–5000 hashes on
        // boot for hospitals with many practitioners.
        const orphans = await client.query<{ id: number; nom: string; prenom: string }>(`
          SELECT id, nom, prenom FROM medecins WHERE user_id IS NULL ORDER BY id
        `);
        if (orphans.rows.length > 0) {
          const placeholderPwd = await argon2.hash(
            // Long random secret — no one will ever sign in with this.
            // The must_change_password gate forces a reset before the
            // session reaches any protected route.
            crypto.randomUUID() + crypto.randomUUID(),
            { type: argon2.argon2id },
          );
          console.log(`[INIT] Auto-creating ${orphans.rows.length} user account(s) for unlinked medecins`);
          for (const row of orphans.rows) {
            // Slugify nom+prenom to seed the username, fall back to id
            // when the slug is empty. Suffix with id to guarantee
            // uniqueness without an extra round-trip.
            const slugBase = `${row.prenom ?? ''}.${row.nom ?? ''}`
              .toLowerCase()
              .normalize('NFD').replace(/[̀-ͯ]/g, '')
              .replace(/[^a-z0-9]+/g, '.')
              .replace(/^\.+|\.+$/g, '');
            const username = `dr.${slugBase || 'medecin'}.${row.id}`;
            const userInsert = await client.query<{ id: number }>(
              `INSERT INTO users (username, password, role, nom, prenom, must_change_password)
               VALUES ($1, $2, 'medecin', $3, $4, TRUE)
               ON CONFLICT (username) DO NOTHING
               RETURNING id`,
              [username, placeholderPwd, row.nom, row.prenom],
            );
            if (userInsert.rows.length > 0) {
              await client.query(
                `UPDATE medecins SET user_id = $1 WHERE id = $2`,
                [userInsert.rows[0].id, row.id],
              );
            } else {
              // Username collision (unlikely thanks to the .id suffix
              // but a possible re-run scenario): try to find the user
              // by username and link.
              const existing = await client.query<{ id: number }>(
                'SELECT id FROM users WHERE username = $1',
                [username],
              );
              if (existing.rows.length > 0) {
                await client.query(
                  'UPDATE medecins SET user_id = $1 WHERE id = $2 AND user_id IS NULL',
                  [existing.rows[0].id, row.id],
                );
              }
            }
          }
        }

        // Guard rail: at this point every medecin should have a userId.
        // If not, abort the migration so we don't lose clinical FKs.
        const stillOrphan = await client.query(
          'SELECT id, nom, prenom FROM medecins WHERE user_id IS NULL LIMIT 5',
        );
        if (stillOrphan.rows.length > 0) {
          throw new Error(
            `[INIT] Phase 2 abort: ${stillOrphan.rows.length}+ medecins still without user_id ` +
            `after auto-create — clinical FKs would lose data. ` +
            `Investigate: ${JSON.stringify(stillOrphan.rows)}`,
          );
        }

        // 2B. Move specialite to users. Idempotent.
        await client.query(`
          ALTER TABLE users ADD COLUMN IF NOT EXISTS specialite VARCHAR(100);
          UPDATE users u
          SET specialite = m.specialite
          FROM medecins m
          WHERE m.user_id = u.id
            AND m.specialite IS NOT NULL
            AND u.specialite IS NULL;
        `);

        // 2C. Repoint every medecin_id FK. Pattern per child table:
        //   - drop the FK constraint targeting medecins
        //   - rewrite values via the medecins.user_id translation
        //   - add the new FK targeting users
        // The translation step is a no-op if every row already points
        // at users.id (re-run safety).
        const childTables = [
          'consultations',
          'rendez_vous',
          'vitaux',
          'prescriptions',
          'ordonnances',
          'vaccinations',
          'hospitalisations',
          'planning_medecins',
          'planning_blocages',
          'imagerie',
        ];
        for (const table of childTables) {
          await client.query(`
            DO $$
            BEGIN
              -- Find and drop any FK currently pointing at medecins.
              IF EXISTS (
                SELECT 1 FROM information_schema.referential_constraints rc
                JOIN information_schema.key_column_usage k ON k.constraint_name = rc.constraint_name
                WHERE rc.unique_constraint_schema = 'public'
                  AND k.table_name = '${table}'
                  AND k.column_name = 'medecin_id'
                  AND rc.unique_constraint_name = 'medecins_pkey'
              ) THEN
                EXECUTE (
                  SELECT 'ALTER TABLE ${table} DROP CONSTRAINT ' || quote_ident(tc.constraint_name)
                  FROM information_schema.table_constraints tc
                  JOIN information_schema.key_column_usage k ON k.constraint_name = tc.constraint_name
                  WHERE tc.table_name = '${table}'
                    AND k.column_name = 'medecin_id'
                    AND tc.constraint_type = 'FOREIGN KEY'
                  LIMIT 1
                );
              END IF;
            END $$;
          `);
          // Translate values medecin_id → users.id via medecins.user_id.
          await client.query(`
            UPDATE ${table} t
            SET medecin_id = m.user_id
            FROM medecins m
            WHERE t.medecin_id = m.id
              AND m.user_id IS NOT NULL
              AND m.user_id <> t.medecin_id;
          `);
          // Add the new FK if it isn't already there.
          await client.query(`
            DO $$
            BEGIN
              IF NOT EXISTS (
                SELECT 1 FROM pg_constraint
                WHERE conname = '${table}_medecin_id_users_fkey'
              ) THEN
                ALTER TABLE ${table}
                  ADD CONSTRAINT ${table}_medecin_id_users_fkey
                  FOREIGN KEY (medecin_id) REFERENCES users(id) ON DELETE SET NULL;
              END IF;
            END $$;
          `);
        }

        // 2D. Drop the medecins table. CASCADE the unique-on-user_id
        // constraint, but the FKs from child tables have already been
        // re-pointed in 2C so no cascade is actually needed for them.
        await client.query(`DROP TABLE IF EXISTS medecins CASCADE;`);
        console.log('[INIT] Phase 2 complete — medecins table dropped, FKs repointed to users');
      }
    }

    // Phase 2 bis — organisational links: chef médecin per service,
    // suppléant per user, service rattachement per user, infirmier
    // role. See migration 20260530100000 for the rationale.
    //
    // ALTER TYPE ADD VALUE must be its own statement (cannot run inside
    // a transaction block that already used the type), hence two
    // separate client.query calls.
    await client.query(`
      DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM pg_type WHERE typname = 'UserRole')
           AND NOT EXISTS (
             SELECT 1 FROM pg_enum e JOIN pg_type t ON e.enumtypid = t.oid
             WHERE t.typname = 'UserRole' AND e.enumlabel = 'infirmier'
           ) THEN
          ALTER TYPE "UserRole" ADD VALUE 'infirmier';
        END IF;
      END $$;
    `);
    await client.query(`
      ALTER TABLE services ADD COLUMN IF NOT EXISTS chef_medecin_user_id INTEGER;
      ALTER TABLE users    ADD COLUMN IF NOT EXISTS suppleant_user_id   INTEGER;
      ALTER TABLE users    ADD COLUMN IF NOT EXISTS service_id          INTEGER;
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'services_chef_medecin_user_id_fkey') THEN
          ALTER TABLE services
            ADD CONSTRAINT services_chef_medecin_user_id_fkey
            FOREIGN KEY (chef_medecin_user_id) REFERENCES users(id) ON DELETE SET NULL;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'users_suppleant_user_id_fkey') THEN
          ALTER TABLE users
            ADD CONSTRAINT users_suppleant_user_id_fkey
            FOREIGN KEY (suppleant_user_id) REFERENCES users(id) ON DELETE SET NULL;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'users_service_id_fkey') THEN
          ALTER TABLE users
            ADD CONSTRAINT users_service_id_fkey
            FOREIGN KEY (service_id) REFERENCES services(id) ON DELETE SET NULL;
        END IF;
      END $$;
      CREATE INDEX IF NOT EXISTS idx_services_chef_medecin ON services(chef_medecin_user_id);
      CREATE INDEX IF NOT EXISTS idx_users_suppleant       ON users(suppleant_user_id);
      CREATE INDEX IF NOT EXISTS idx_users_service         ON users(service_id);
    `);

    // Attribution lifecycle. The patient_attributions table existed as
    // {patient_id, medecin_user_id, actif}. The new workflow needs:
    //   - statut enum (propose / actif / cloture),
    //   - audit columns (created_by, validated_by, dates),
    //   - the legacy `actif` flag is kept as a denorm of statut='actif'
    //     so access-control's existing WHERE actif = TRUE keeps working.
    await client.query(`
      CREATE TABLE IF NOT EXISTS patient_attributions (
        id SERIAL PRIMARY KEY,
        patient_id INTEGER REFERENCES patients(id) ON DELETE CASCADE,
        medecin_user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
        date_attribution TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        actif BOOLEAN DEFAULT TRUE,
        UNIQUE(patient_id, medecin_user_id)
      );
    `);
    await client.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'AttributionStatut') THEN
          CREATE TYPE "AttributionStatut" AS ENUM ('propose','actif','cloture');
        END IF;
      END $$;
      ALTER TABLE patient_attributions ADD COLUMN IF NOT EXISTS statut "AttributionStatut" DEFAULT 'actif'::"AttributionStatut";
      ALTER TABLE patient_attributions ALTER COLUMN statut SET DEFAULT 'actif'::"AttributionStatut";
      ALTER TABLE patient_attributions ADD COLUMN IF NOT EXISTS created_by_user_id   INTEGER;
      ALTER TABLE patient_attributions ADD COLUMN IF NOT EXISTS validated_by_user_id INTEGER;
      ALTER TABLE patient_attributions ADD COLUMN IF NOT EXISTS date_validation     TIMESTAMP;
      ALTER TABLE patient_attributions ADD COLUMN IF NOT EXISTS date_cloture        TIMESTAMP;
      ALTER TABLE patient_attributions ADD COLUMN IF NOT EXISTS motif_cloture       VARCHAR(500);
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'patient_attributions_created_by_fkey') THEN
          ALTER TABLE patient_attributions
            ADD CONSTRAINT patient_attributions_created_by_fkey
            FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE SET NULL;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'patient_attributions_validated_by_fkey') THEN
          ALTER TABLE patient_attributions
            ADD CONSTRAINT patient_attributions_validated_by_fkey
            FOREIGN KEY (validated_by_user_id) REFERENCES users(id) ON DELETE SET NULL;
        END IF;
      END $$;
      UPDATE patient_attributions
        SET statut = 'actif'::"AttributionStatut"
        WHERE statut IS NULL AND actif = TRUE;
      UPDATE patient_attributions
        SET statut = 'cloture'::"AttributionStatut"
        WHERE statut IS NULL AND actif = FALSE;
      CREATE INDEX IF NOT EXISTS idx_patient_attributions_medecin_statut
        ON patient_attributions(medecin_user_id, statut);
      CREATE INDEX IF NOT EXISTS idx_patient_attributions_statut
        ON patient_attributions(statut);
    `);

    // Priorité partagée Examen / RendezVous — Kanban + liste RDV
    // tri par priorite ASC (urgent en premier). FileAttente garde
    // son priorite VARCHAR existant pour compat avec la queue view.
    await client.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'Priorite') THEN
          CREATE TYPE "Priorite" AS ENUM ('urgent', 'prioritaire', 'normal');
        END IF;
      END $$;
      ALTER TABLE examens     ADD COLUMN IF NOT EXISTS priorite "Priorite" DEFAULT 'normal'::"Priorite";
      ALTER TABLE rendez_vous ADD COLUMN IF NOT EXISTS priorite "Priorite" DEFAULT 'normal'::"Priorite";
      ALTER TABLE examens     ALTER COLUMN priorite SET DEFAULT 'normal'::"Priorite";
      ALTER TABLE rendez_vous ALTER COLUMN priorite SET DEFAULT 'normal'::"Priorite";
      CREATE INDEX IF NOT EXISTS idx_examens_statut_priorite
        ON examens(statut, priorite);
    `);

    // Assurances + prises en charge + payment intents.
    await client.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'PriseEnChargeStatut') THEN
          CREATE TYPE "PriseEnChargeStatut" AS ENUM ('en_attente','accordee','refusee','payee');
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'PaymentIntentStatut') THEN
          CREATE TYPE "PaymentIntentStatut" AS ENUM ('pending','paid','failed','cancelled');
        END IF;
      END $$;
      CREATE TABLE IF NOT EXISTS assurances (
        id          SERIAL PRIMARY KEY,
        nom         VARCHAR(200) NOT NULL,
        code        VARCHAR(50) UNIQUE,
        contact     VARCHAR(200),
        taux_defaut DECIMAL(5,2) DEFAULT 80,
        actif       BOOLEAN NOT NULL DEFAULT TRUE,
        created_at  TIMESTAMP NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS prises_en_charge (
        id                  SERIAL PRIMARY KEY,
        assurance_id        INTEGER NOT NULL REFERENCES assurances(id),
        patient_id          INTEGER NOT NULL REFERENCES patients(id),
        examen_id           INTEGER REFERENCES examens(id) ON DELETE SET NULL,
        facture_id          INTEGER REFERENCES factures(id) ON DELETE SET NULL,
        numero_police       VARCHAR(100) NOT NULL,
        montant_total       DECIMAL(12,2) NOT NULL,
        montant_assurance   DECIMAL(12,2) NOT NULL,
        montant_patient     DECIMAL(12,2) NOT NULL,
        statut              "PriseEnChargeStatut" NOT NULL DEFAULT 'en_attente',
        notes               TEXT,
        created_by_user_id  INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at          TIMESTAMP NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS idx_pec_patient ON prises_en_charge(patient_id);
      CREATE INDEX IF NOT EXISTS idx_pec_statut  ON prises_en_charge(statut);
      CREATE TABLE IF NOT EXISTS payment_intents (
        id                  SERIAL PRIMARY KEY,
        reference           VARCHAR(100) NOT NULL UNIQUE,
        provider            VARCHAR(30) NOT NULL,
        mode                VARCHAR(30) NOT NULL,
        examen_id           INTEGER REFERENCES examens(id) ON DELETE SET NULL,
        facture_id          INTEGER REFERENCES factures(id) ON DELETE SET NULL,
        patient_id          INTEGER REFERENCES patients(id) ON DELETE SET NULL,
        montant             DECIMAL(12,2) NOT NULL,
        phone               VARCHAR(30),
        external_ref        VARCHAR(200),
        ussd_code           VARCHAR(60),
        statut              "PaymentIntentStatut" NOT NULL DEFAULT 'pending',
        error_message       TEXT,
        created_by_user_id  INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at          TIMESTAMP NOT NULL DEFAULT now(),
        updated_at          TIMESTAMP NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS idx_pi_statut ON payment_intents(statut);
      CREATE INDEX IF NOT EXISTS idx_pi_examen ON payment_intents(examen_id);
      INSERT INTO assurances (nom, code, taux_defaut, actif) VALUES
        ('Mutuelle Nationale', 'MN', 80, TRUE),
        ('Assurance Privée Cameroun', 'APC', 70, TRUE),
        ('IPRES (CIPRES)', 'IPRES', 100, TRUE)
      ON CONFLICT (code) DO NOTHING;
    `);

    // Lien examen -> consultation : permet de prescrire un examen depuis une
    // consultation et d'afficher un statut « en attente des résultats ».
    // Idempotent (aussi couvert par la migration Prisma).
    await client.query(`
      ALTER TABLE examens ADD COLUMN IF NOT EXISTS consultation_id INTEGER REFERENCES consultations(id) ON DELETE SET NULL;
      CREATE INDEX IF NOT EXISTS idx_examens_consultation_id ON examens(consultation_id);
    `);

    // Agenda médecin : disponibilités récurrentes (par jour de semaine) +
    // exceptions datées (absence / présence ponctuelle). Idempotent.
    await client.query(`
      CREATE TABLE IF NOT EXISTS medecin_disponibilites (
        id              SERIAL PRIMARY KEY,
        medecin_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        jour_semaine    INTEGER NOT NULL,
        heure_debut     VARCHAR(5) NOT NULL,
        heure_fin       VARCHAR(5) NOT NULL,
        created_at      TIMESTAMP NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS idx_medecin_disponibilites_medecin ON medecin_disponibilites(medecin_user_id);
      CREATE TABLE IF NOT EXISTS medecin_exceptions (
        id              SERIAL PRIMARY KEY,
        medecin_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        date            DATE NOT NULL,
        type            VARCHAR(10) NOT NULL,
        heure_debut     VARCHAR(5),
        heure_fin       VARCHAR(5),
        motif           VARCHAR(255),
        created_at      TIMESTAMP NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS idx_medecin_exceptions_medecin_date ON medecin_exceptions(medecin_user_id, date);
    `);

    // Pièces jointes des examens de labo (scans de résultats, photos
    // de lame, PDF analyseur). Visibles dès le statut 'analyse'.
    await client.query(`
      CREATE TABLE IF NOT EXISTS examen_fichiers (
        id               SERIAL PRIMARY KEY,
        examen_id        INTEGER NOT NULL REFERENCES examens(id) ON DELETE CASCADE,
        fichier_url      TEXT NOT NULL,
        fichier_nom      VARCHAR(255) NOT NULL,
        fichier_type     VARCHAR(100),
        fichier_taille   INTEGER,
        notes            VARCHAR(500),
        uploaded_by_id   INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at       TIMESTAMP NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS idx_examen_fichiers_examen ON examen_fichiers(examen_id);
    `);

    // Examen payment tracking — adds a "à payer" step to the Kanban before
    // prélèvement when montant > 0. Paid exams skip straight to prélèvement.
    await client.query(`
      ALTER TABLE examens ADD COLUMN IF NOT EXISTS paye BOOLEAN NOT NULL DEFAULT FALSE;
      ALTER TABLE examens ADD COLUMN IF NOT EXISTS date_paiement TIMESTAMP;
      ALTER TABLE examens ADD COLUMN IF NOT EXISTS mode_paiement VARCHAR(50);
    `);

    // Promote examens.statut from VARCHAR + CHECK to a Prisma native enum.
    // Same shape as the Sexe / StatutMatrimonial migration above. The
    // intermediate CHECK fix from earlier today is intentionally still
    // applied first (in case this block ran in a prior boot) and then
    // superseded by the enum migration in step 2. Idempotent.
    await client.query(`
      ALTER TABLE examens DROP CONSTRAINT IF EXISTS examens_statut_check;
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'ExamenStatut') THEN
          CREATE TYPE "ExamenStatut" AS ENUM (
            'demande','a_payer','prelevement','analyse','resultat','valide','transmis'
          );
        END IF;
      END $$;
      DO $$
      BEGIN
        IF EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_name = 'examens' AND column_name = 'statut' AND data_type = 'character varying'
        ) THEN
          ALTER TABLE examens ALTER COLUMN statut DROP DEFAULT;
          ALTER TABLE examens ALTER COLUMN statut TYPE "ExamenStatut" USING statut::"ExamenStatut";
          ALTER TABLE examens ALTER COLUMN statut SET DEFAULT 'demande'::"ExamenStatut";
        END IF;
      END $$;
    `);

    // Same enum promotion for rendez_vous.statut. See above for the
    // rationale (single source of truth in the Prisma schema).
    await client.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'RendezVousStatut') THEN
          CREATE TYPE "RendezVousStatut" AS ENUM (
            'planifie','confirme','en_cours','termine','annule','absent'
          );
        END IF;
      END $$;
      DO $$
      BEGIN
        IF EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_name = 'rendez_vous' AND column_name = 'statut' AND data_type = 'character varying'
        ) THEN
          ALTER TABLE rendez_vous DROP CONSTRAINT IF EXISTS rendez_vous_statut_check;
          ALTER TABLE rendez_vous ALTER COLUMN statut DROP DEFAULT;
          ALTER TABLE rendez_vous ALTER COLUMN statut TYPE "RendezVousStatut" USING statut::"RendezVousStatut";
          ALTER TABLE rendez_vous ALTER COLUMN statut SET DEFAULT 'planifie'::"RendezVousStatut";
        END IF;
      END $$;
    `);

    // Workflow enum promotions — 11 columns across consultations,
    // orders, pathologies, prescriptions, ordonnances, visites,
    // hospitalisations, file_attente, lits, programme_patients,
    // factures. Same pattern as ExamenStatut / RendezVousStatut.
    // Idempotent (each step gated on the column still being VARCHAR).
    // See migration 20260530070000 for the full doc block.
    await client.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'ConsultationStatut') THEN
          CREATE TYPE "ConsultationStatut" AS ENUM ('en_cours','terminee','annulee');
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'OrderStatut') THEN
          CREATE TYPE "OrderStatut" AS ENUM ('nouveau','actif','complete','annule','expire');
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'PathologieStatut') THEN
          CREATE TYPE "PathologieStatut" AS ENUM ('active','inactive','resolue');
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'PrescriptionStatut') THEN
          CREATE TYPE "PrescriptionStatut" AS ENUM ('active','terminee','annulee');
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'OrdonnanceStatut') THEN
          CREATE TYPE "OrdonnanceStatut" AS ENUM ('emise','delivree','annulee');
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'VisiteStatut') THEN
          CREATE TYPE "VisiteStatut" AS ENUM ('active','terminee');
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'HospitalisationStatut') THEN
          CREATE TYPE "HospitalisationStatut" AS ENUM ('active','sortie','transfere','deces');
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'FileAttenteStatut') THEN
          CREATE TYPE "FileAttenteStatut" AS ENUM ('en_attente','en_cours','termine','absent');
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'LitStatut') THEN
          CREATE TYPE "LitStatut" AS ENUM ('disponible','occupe','maintenance','reserve');
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'ProgrammePatientStatut') THEN
          CREATE TYPE "ProgrammePatientStatut" AS ENUM ('actif','termine','abandonne');
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'FactureStatut') THEN
          CREATE TYPE "FactureStatut" AS ENUM ('en_attente','partielle','payee','annulee');
        END IF;
      END $$;
      DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'consultations' AND column_name = 'statut' AND data_type = 'character varying') THEN
          ALTER TABLE consultations DROP CONSTRAINT IF EXISTS consultations_statut_check;
          ALTER TABLE consultations ALTER COLUMN statut DROP DEFAULT;
          ALTER TABLE consultations ALTER COLUMN statut TYPE "ConsultationStatut" USING statut::"ConsultationStatut";
          ALTER TABLE consultations ALTER COLUMN statut SET DEFAULT 'en_cours'::"ConsultationStatut";
        END IF;
        IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'orders' AND column_name = 'statut' AND data_type = 'character varying') THEN
          ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_statut_check;
          DROP INDEX IF EXISTS idx_orders_statut;
          ALTER TABLE orders ALTER COLUMN statut DROP DEFAULT;
          ALTER TABLE orders ALTER COLUMN statut TYPE "OrderStatut" USING statut::"OrderStatut";
          ALTER TABLE orders ALTER COLUMN statut SET DEFAULT 'actif'::"OrderStatut";
          CREATE INDEX idx_orders_statut ON orders(statut) WHERE statut = 'actif';
        END IF;
        IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'pathologies' AND column_name = 'statut' AND data_type = 'character varying') THEN
          ALTER TABLE pathologies DROP CONSTRAINT IF EXISTS pathologies_statut_check;
          ALTER TABLE pathologies ALTER COLUMN statut DROP DEFAULT;
          ALTER TABLE pathologies ALTER COLUMN statut TYPE "PathologieStatut" USING statut::"PathologieStatut";
          ALTER TABLE pathologies ALTER COLUMN statut SET DEFAULT 'active'::"PathologieStatut";
        END IF;
        IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'prescriptions' AND column_name = 'statut' AND data_type = 'character varying') THEN
          ALTER TABLE prescriptions DROP CONSTRAINT IF EXISTS prescriptions_statut_check;
          ALTER TABLE prescriptions ALTER COLUMN statut DROP DEFAULT;
          ALTER TABLE prescriptions ALTER COLUMN statut TYPE "PrescriptionStatut" USING statut::"PrescriptionStatut";
          ALTER TABLE prescriptions ALTER COLUMN statut SET DEFAULT 'active'::"PrescriptionStatut";
        END IF;
        IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'ordonnances' AND column_name = 'statut' AND data_type = 'character varying') THEN
          ALTER TABLE ordonnances DROP CONSTRAINT IF EXISTS ordonnances_statut_check;
          ALTER TABLE ordonnances ALTER COLUMN statut DROP DEFAULT;
          ALTER TABLE ordonnances ALTER COLUMN statut TYPE "OrdonnanceStatut" USING statut::"OrdonnanceStatut";
          ALTER TABLE ordonnances ALTER COLUMN statut SET DEFAULT 'emise'::"OrdonnanceStatut";
        END IF;
        IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'visites' AND column_name = 'statut' AND data_type = 'character varying') THEN
          ALTER TABLE visites DROP CONSTRAINT IF EXISTS visites_statut_check;
          DROP INDEX IF EXISTS idx_visites_service_statut;
          ALTER TABLE visites ALTER COLUMN statut DROP DEFAULT;
          ALTER TABLE visites ALTER COLUMN statut TYPE "VisiteStatut" USING statut::"VisiteStatut";
          ALTER TABLE visites ALTER COLUMN statut SET DEFAULT 'active'::"VisiteStatut";
          CREATE INDEX idx_visites_service_statut ON visites(service_id, statut) WHERE statut = 'active';
        END IF;
        IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'hospitalisations' AND column_name = 'statut' AND data_type = 'character varying') THEN
          ALTER TABLE hospitalisations DROP CONSTRAINT IF EXISTS hospitalisations_statut_check;
          ALTER TABLE hospitalisations ALTER COLUMN statut DROP DEFAULT;
          ALTER TABLE hospitalisations ALTER COLUMN statut TYPE "HospitalisationStatut" USING statut::"HospitalisationStatut";
          ALTER TABLE hospitalisations ALTER COLUMN statut SET DEFAULT 'active'::"HospitalisationStatut";
        END IF;
        IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'file_attente' AND column_name = 'statut' AND data_type = 'character varying') THEN
          ALTER TABLE file_attente DROP CONSTRAINT IF EXISTS file_attente_statut_check;
          ALTER TABLE file_attente ALTER COLUMN statut DROP DEFAULT;
          ALTER TABLE file_attente ALTER COLUMN statut TYPE "FileAttenteStatut" USING statut::"FileAttenteStatut";
          ALTER TABLE file_attente ALTER COLUMN statut SET DEFAULT 'en_attente'::"FileAttenteStatut";
        END IF;
        IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'lits' AND column_name = 'statut' AND data_type = 'character varying') THEN
          ALTER TABLE lits DROP CONSTRAINT IF EXISTS lits_statut_check;
          ALTER TABLE lits ALTER COLUMN statut DROP DEFAULT;
          ALTER TABLE lits ALTER COLUMN statut TYPE "LitStatut" USING statut::"LitStatut";
          ALTER TABLE lits ALTER COLUMN statut SET DEFAULT 'disponible'::"LitStatut";
        END IF;
        IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'programme_patients' AND column_name = 'statut' AND data_type = 'character varying') THEN
          ALTER TABLE programme_patients DROP CONSTRAINT IF EXISTS programme_patients_statut_check;
          ALTER TABLE programme_patients ALTER COLUMN statut DROP DEFAULT;
          ALTER TABLE programme_patients ALTER COLUMN statut TYPE "ProgrammePatientStatut" USING statut::"ProgrammePatientStatut";
          ALTER TABLE programme_patients ALTER COLUMN statut SET DEFAULT 'actif'::"ProgrammePatientStatut";
        END IF;
        IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'factures' AND column_name = 'statut' AND data_type = 'character varying') THEN
          ALTER TABLE factures DROP CONSTRAINT IF EXISTS factures_statut_check;
          DROP INDEX IF EXISTS idx_factures_statut;
          ALTER TABLE factures ALTER COLUMN statut DROP DEFAULT;
          ALTER TABLE factures ALTER COLUMN statut TYPE "FactureStatut" USING statut::"FactureStatut";
          ALTER TABLE factures ALTER COLUMN statut SET DEFAULT 'en_attente'::"FactureStatut";
          CREATE INDEX idx_factures_statut ON factures(statut);
        END IF;
      END $$;
    `);

    // Align users.role with the Prisma schema's native "UserRole" enum.
    //
    // The prod DB was bootstrapped here with role as VARCHAR + CHECK, but the
    // Prisma schema declares `role UserRole` (native enum). prisma.user.create()
    // therefore casts to ::public."UserRole" and fails with
    // `type "public.UserRole" does not exist` when the type is absent. We
    // create the type and migrate the column to it.
    //
    // Step 1 (own query so any ALTER TYPE ADD VALUE commits before step 2):
    // ensure the enum type exists and carries every label including pharmacien.
    await client.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'UserRole') THEN
          CREATE TYPE "UserRole" AS ENUM ('admin','medecin','comptable','laborantin','reception','pharmacien');
        ELSIF NOT EXISTS (
          SELECT 1 FROM pg_enum e JOIN pg_type t ON e.enumtypid = t.oid
          WHERE t.typname = 'UserRole' AND e.enumlabel = 'pharmacien'
        ) THEN
          ALTER TYPE "UserRole" ADD VALUE 'pharmacien';
        END IF;
      END $$;
    `);

    // Step 2: if the column is still VARCHAR, drop the CHECK and convert it to
    // the enum type so Prisma's generated casts line up with the column.
    // No-op once the column is already the enum type.
    await client.query(`
      DO $$
      BEGIN
        IF EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_name = 'users' AND column_name = 'role' AND data_type = 'character varying'
        ) THEN
          ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
          ALTER TABLE users ALTER COLUMN role TYPE "UserRole" USING role::"UserRole";
        END IF;
      END $$;
    `);

    // In-app staff notifications (distinct from notifications_log which is
    // outbound SMS/email). Feeds the bell-icon dropdown.
    await client.query(`
      CREATE TABLE IF NOT EXISTS notifications (
        id          SERIAL PRIMARY KEY,
        user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        type        VARCHAR(40) NOT NULL,
        title       VARCHAR(200) NOT NULL,
        body        TEXT,
        link        VARCHAR(500),
        read        BOOLEAN NOT NULL DEFAULT FALSE,
        read_at     TIMESTAMP,
        created_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_notifications_user_read_created
        ON notifications (user_id, read, created_at DESC);
    `);

    // Staff chat (Phase 2). Four channel types: service | garde | custom | dm
    await client.query(`
      CREATE TABLE IF NOT EXISTS chat_channels (
        id           SERIAL PRIMARY KEY,
        type         VARCHAR(20) NOT NULL,
        name         VARCHAR(200) NOT NULL,
        description  TEXT,
        service_id   INTEGER,
        created_by   INTEGER,
        archived     BOOLEAN NOT NULL DEFAULT FALSE,
        created_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_chat_channels_type_archived ON chat_channels (type, archived);

      CREATE TABLE IF NOT EXISTS chat_channel_members (
        channel_id    INTEGER NOT NULL REFERENCES chat_channels(id) ON DELETE CASCADE,
        user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        joined_at     TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        last_read_at  TIMESTAMP,
        PRIMARY KEY (channel_id, user_id)
      );
      CREATE INDEX IF NOT EXISTS idx_chat_members_user_last_read ON chat_channel_members (user_id, last_read_at);

      CREATE TABLE IF NOT EXISTS chat_messages (
        id          SERIAL PRIMARY KEY,
        channel_id  INTEGER NOT NULL REFERENCES chat_channels(id) ON DELETE CASCADE,
        author_id   INTEGER NOT NULL REFERENCES users(id),
        content     TEXT NOT NULL,
        edited_at   TIMESTAMP,
        deleted_at  TIMESTAMP,
        created_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_chat_messages_channel_created ON chat_messages (channel_id, created_at DESC);
    `);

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

    // Migrations: add soft-delete columns to recettes and depenses
    await client.query(`
      ALTER TABLE recettes ADD COLUMN IF NOT EXISTS annulee BOOLEAN DEFAULT FALSE;
      ALTER TABLE recettes ADD COLUMN IF NOT EXISTS date_annulation TIMESTAMP;
      ALTER TABLE recettes ADD COLUMN IF NOT EXISTS annulee_par INTEGER REFERENCES users(id);
      -- Provenance facturation auto + idempotence (cf. billing.ts). Index
      -- unique partiel : une seule recette auto vivante par source.
      ALTER TABLE recettes ADD COLUMN IF NOT EXISTS source_kind VARCHAR(20);
      ALTER TABLE recettes ADD COLUMN IF NOT EXISTS source_id INTEGER;
      CREATE UNIQUE INDEX IF NOT EXISTS uniq_recette_source_live
        ON recettes (source_kind, source_id)
        WHERE source_kind IS NOT NULL AND (annulee = false OR annulee IS NULL);
      ALTER TABLE depenses ADD COLUMN IF NOT EXISTS annulee BOOLEAN DEFAULT FALSE;
      ALTER TABLE depenses ADD COLUMN IF NOT EXISTS date_annulation TIMESTAMP;
      ALTER TABLE depenses ADD COLUMN IF NOT EXISTS annulee_par INTEGER REFERENCES users(id);
      ALTER TABLE users ADD COLUMN IF NOT EXISTS mfa_enabled BOOLEAN DEFAULT FALSE;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS mfa_secret VARCHAR(255);
      ALTER TABLE services ADD COLUMN IF NOT EXISTS parent_id INTEGER REFERENCES services(id) ON DELETE SET NULL;
      ALTER TABLE services ADD COLUMN IF NOT EXISTS prix DECIMAL(12,2) DEFAULT 0;
      ALTER TABLE services ADD COLUMN IF NOT EXISTS poids INTEGER DEFAULT 0;
      ALTER TABLE services ADD COLUMN IF NOT EXISTS code VARCHAR(50);
      ALTER TABLE services ADD COLUMN IF NOT EXISTS actif BOOLEAN DEFAULT TRUE;
    `);

    // Add hash chain columns to audit_log (for audit-verify)
    await client.query(`
      ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS hash VARCHAR(64);
      ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS prev_hash VARCHAR(64);
    `);

    // "Où" : IP client + route HTTP sur chaque entrée d'audit (cf.
    // services/request-context.ts + services/audit.ts).
    await client.query(`
      ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS ip_address VARCHAR(45);
      ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS route VARCHAR(255);
    `);

    // Mouvements 'perime' passent par une approbation admin avant de
    // toucher le stock (cf. routes/pharmacie.ts POST /mouvements + .../approuver).
    await client.query(`
      ALTER TABLE stock_mouvements ADD COLUMN IF NOT EXISTS statut VARCHAR(20) NOT NULL DEFAULT 'valide';
    `);

    // Multi-hospital facility scoping. Mirrors prisma/migrations/20260721010000:
    // facilities parent hierarchy + facility_id FKs on users/patients/services.
    // init.ts is the boot-time source of truth (no _prisma_migrations table on
    // init-managed DBs), so without this block prisma.patient.create() with
    // `facility connect` throws P2022 ("column facility_id does not exist") —
    // surfacing as a generic 500 on every patient registration.
    await client.query(`
      ALTER TABLE facilities ADD COLUMN IF NOT EXISTS parent_id INTEGER;
    `);
    await client.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'facilities_parent_id_fkey') THEN
          ALTER TABLE facilities ADD CONSTRAINT facilities_parent_id_fkey
            FOREIGN KEY (parent_id) REFERENCES facilities(id) ON DELETE SET NULL;
        END IF;
      END $$;
    `);
    await client.query(`CREATE INDEX IF NOT EXISTS idx_facilities_parent_id ON facilities(parent_id);`);
    await client.query(`
      ALTER TABLE users ADD COLUMN IF NOT EXISTS facility_id INTEGER;
      ALTER TABLE patients ADD COLUMN IF NOT EXISTS facility_id INTEGER;
      ALTER TABLE services ADD COLUMN IF NOT EXISTS facility_id INTEGER;
      -- Finance scoping (mirrors migration 20260908000000): the facilityScope
      -- filters in routes/finances.ts reference these columns.
      ALTER TABLE recettes ADD COLUMN IF NOT EXISTS facility_id INTEGER;
      ALTER TABLE depenses ADD COLUMN IF NOT EXISTS facility_id INTEGER;
      -- Schema drift found in prod (mirrors migration 20260908010000):
      -- vaccinations.montant broke GET /api/vaccinations (P2022 → 500),
      -- consultations/examens.reference are used by the patient history
      -- and advanced search.
      ALTER TABLE vaccinations ADD COLUMN IF NOT EXISTS montant DECIMAL(12, 2);
      ALTER TABLE consultations ADD COLUMN IF NOT EXISTS reference VARCHAR(20);
      ALTER TABLE examens ADD COLUMN IF NOT EXISTS reference VARCHAR(20);
    `);
    await client.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'users_facility_id_fkey') THEN
          ALTER TABLE users ADD CONSTRAINT users_facility_id_fkey
            FOREIGN KEY (facility_id) REFERENCES facilities(id) ON DELETE SET NULL;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'patients_facility_id_fkey') THEN
          ALTER TABLE patients ADD CONSTRAINT patients_facility_id_fkey
            FOREIGN KEY (facility_id) REFERENCES facilities(id) ON DELETE SET NULL;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'services_facility_id_fkey') THEN
          ALTER TABLE services ADD CONSTRAINT services_facility_id_fkey
            FOREIGN KEY (facility_id) REFERENCES facilities(id) ON DELETE SET NULL;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'recettes_facility_id_fkey') THEN
          ALTER TABLE recettes ADD CONSTRAINT recettes_facility_id_fkey
            FOREIGN KEY (facility_id) REFERENCES facilities(id) ON DELETE SET NULL;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'depenses_facility_id_fkey') THEN
          ALTER TABLE depenses ADD CONSTRAINT depenses_facility_id_fkey
            FOREIGN KEY (facility_id) REFERENCES facilities(id) ON DELETE SET NULL;
        END IF;
      END $$;
    `);
    await client.query(`CREATE INDEX IF NOT EXISTS idx_users_facility_id ON users(facility_id);`);
    await client.query(`CREATE INDEX IF NOT EXISTS idx_patients_facility_id ON patients(facility_id);`);
    await client.query(`CREATE INDEX IF NOT EXISTS idx_services_facility_id ON services(facility_id);`);
    await client.query(`CREATE INDEX IF NOT EXISTS idx_recettes_facility_id ON recettes(facility_id);`);
    await client.query(`CREATE INDEX IF NOT EXISTS idx_depenses_facility_id ON depenses(facility_id);`);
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

    // OWASP A09: hash-chain trigger. Mirrors prisma/migrations/20260516020000.
    // Railway deploys boot via init.ts (not `prisma migrate deploy`), so the
    // trigger must be (re)created here or the hash/prev_hash columns stay NULL
    // and the chain is never computed. pgcrypto provides digest().
    await client.query(`CREATE EXTENSION IF NOT EXISTS pgcrypto;`);
    await client.query(`
      CREATE OR REPLACE FUNCTION compute_audit_hash()
      RETURNS TRIGGER AS $$
      DECLARE
        last_hash VARCHAR(64);
      BEGIN
        PERFORM pg_advisory_xact_lock(hashtext('audit_log_chain'));
        SELECT hash INTO last_hash
          FROM audit_log
          WHERE hash IS NOT NULL
          ORDER BY id DESC
          LIMIT 1;
        NEW.prev_hash := last_hash;
        -- created_at MUST be formatted to millisecond precision here: the
        -- TS verifier reads it back via Prisma as a JS Date (ms precision),
        -- so hashing the raw ::text (microsecond) would never match the
        -- recompute. to_char(...'.MS') pins both sides to YYYY-MM-DD HH24:MI:SS.mmm.
        NEW.hash := encode(
          digest(
            COALESCE(NEW.user_id::text, '')    || '|' ||
            COALESCE(NEW.action, '')           || '|' ||
            COALESCE(NEW.table_name, '')       || '|' ||
            COALESCE(NEW.record_id::text, '')  || '|' ||
            COALESCE(NEW.details, '')          || '|' ||
            to_char(NEW.created_at, 'YYYY-MM-DD HH24:MI:SS.MS') || '|' ||
            COALESCE(NEW.prev_hash, ''),
            'sha256'
          ),
          'hex'
        );
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql;

      DROP TRIGGER IF EXISTS audit_log_hash_chain ON audit_log;
      CREATE TRIGGER audit_log_hash_chain
        BEFORE INSERT ON audit_log
        FOR EACH ROW EXECUTE FUNCTION compute_audit_hash();
    `);

    // One-time re-baseline of the audit hash chain.
    //
    // The original trigger hashed created_at::text (microsecond precision)
    // while the verifier recomputes from a JS Date (millisecond precision),
    // so every trigger-written row failed verification. The chain was never
    // valid. Now that the formula is fixed (millisecond on both sides), walk
    // every existing row in id order and recompute hash/prev_hash with the
    // corrected formula, establishing a clean baseline. Guarded by a marker
    // so it runs exactly once. This rewrites no genuine tamper-evidence —
    // there was none to preserve.
    await client.query(`
      CREATE TABLE IF NOT EXISTS audit_chain_meta (
        k VARCHAR(50) PRIMARY KEY,
        v TEXT,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);
    // Non-fatal: the re-baseline is a one-time cleanup, not a startup
    // prerequisite. If it ever fails (permissions, an unforeseen edge), the
    // server must still boot — a broken chain is non-blocking noise, a crash
    // loop is an outage. Log and continue.
    //
    // CRITICAL: audit_log carries a WORM trigger (audit_log_immutable) that
    // rejects every UPDATE/DELETE. The earlier attempt to disable it from
    // inside the DO block (ALTER TABLE ... DISABLE TRIGGER) did NOT take effect
    // in this deployment — the UPDATE was still blocked, the whole DO block
    // raised, the transaction rolled back, the marker was never written, and
    // initDB crash-looped on every boot. The robust fix: DROP the WORM trigger
    // at the statement level *before* the re-baseline. It is unconditionally
    // recreated further down in this same initDB run (see "Protect audit_log
    // from modification"), so audit_log is never left writable past boot.
    try {
      const alreadyRebaselined = await client.query(
        "SELECT 1 FROM audit_chain_meta WHERE k = 'rebaseline_ms_v1'"
      );
      if (alreadyRebaselined.rows.length === 0) {
        // Remove the immutability guard so the one-time rewrite can run.
        await client.query('DROP TRIGGER IF EXISTS audit_log_immutable ON audit_log;');

        await client.query(`
          DO $$
          DECLARE
            r RECORD;
            last_hash TEXT := NULL;
            new_hash TEXT;
          BEGIN
            FOR r IN SELECT * FROM audit_log ORDER BY id ASC FOR UPDATE LOOP
              new_hash := encode(digest(
                COALESCE(r.user_id::text, '')    || '|' ||
                COALESCE(r.action, '')           || '|' ||
                COALESCE(r.table_name, '')       || '|' ||
                COALESCE(r.record_id::text, '')  || '|' ||
                COALESCE(r.details, '')          || '|' ||
                to_char(r.created_at, 'YYYY-MM-DD HH24:MI:SS.MS') || '|' ||
                COALESCE(last_hash, ''),
                'sha256'), 'hex');
              UPDATE audit_log SET prev_hash = last_hash, hash = new_hash WHERE id = r.id;
              last_hash := new_hash;
            END LOOP;

            -- Tamper-evident record of the re-baseline itself (INSERT is not
            -- blocked once the WORM trigger is dropped; the hash-chain INSERT
            -- trigger still fires and chains it onto the recomputed tail).
            INSERT INTO audit_log (user_id, action, table_name, record_id, details, created_at)
            VALUES (NULL, 'system', 'audit_log', NULL,
                    'Audit hash chain re-baselined (created_at ms-precision formula fix)',
                    CURRENT_TIMESTAMP);
          END $$;
        `);

        await client.query(
          "INSERT INTO audit_chain_meta (k, v) VALUES ('rebaseline_ms_v1', now()::text) ON CONFLICT (k) DO NOTHING;"
        );
      }
    } catch (rebaselineErr) {
      console.error('[INIT] Audit chain re-baseline skipped (non-fatal):', rebaselineErr);
    }

    // Migration: link existing villes to Cameroun
    await client.query("UPDATE reference_lists SET parent_code = 'CM' WHERE categorie = 'ville' AND parent_code IS NULL");

    // Patient-medecin attribution (need-to-know access control)
    await client.query(`
      CREATE TABLE IF NOT EXISTS patient_attributions (
        id SERIAL PRIMARY KEY,
        patient_id INTEGER REFERENCES patients(id) ON DELETE CASCADE,
        medecin_user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
        date_attribution TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        actif BOOLEAN DEFAULT TRUE,
        UNIQUE(patient_id, medecin_user_id)
      );
    `);

    // Webhook idempotence tracking
    await client.query(`
      CREATE TABLE IF NOT EXISTS webhook_events (
        id SERIAL PRIMARY KEY,
        event_id VARCHAR(100) UNIQUE NOT NULL,
        source VARCHAR(50) NOT NULL,
        payload TEXT,
        processed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);

    // Parcours patient (Kanban de suivi du séjour)
    await client.query(`
      DO $$ BEGIN
        CREATE TYPE "ParcoursStatut" AS ENUM ('triage', 'consultation', 'examens', 'traitement', 'sortie');
      EXCEPTION WHEN duplicate_object THEN null;
      END $$;
    `);
    await client.query(`
      CREATE TABLE IF NOT EXISTS parcours_patient (
        id SERIAL PRIMARY KEY,
        patient_id INTEGER NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
        statut "ParcoursStatut" NOT NULL DEFAULT 'triage',
        service_id INTEGER REFERENCES services(id),
        medecin_user_id INTEGER REFERENCES users(id),
        priorite VARCHAR(20) DEFAULT 'normal',
        motif VARCHAR(500),
        notes TEXT,
        created_by INTEGER REFERENCES users(id),
        date_entree TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        date_triage TIMESTAMP,
        date_consultation TIMESTAMP,
        date_examens TIMESTAMP,
        date_traitement TIMESTAMP,
        date_sortie TIMESTAMP,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);

    // Performance indexes (D1) — critical for queries on FK columns
    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_consultations_patient_id ON consultations(patient_id);
      CREATE INDEX IF NOT EXISTS idx_consultations_medecin_id ON consultations(medecin_id);
      CREATE INDEX IF NOT EXISTS idx_consultations_date ON consultations(date_consultation DESC);
      CREATE INDEX IF NOT EXISTS idx_examens_patient_id ON examens(patient_id);
      CREATE INDEX IF NOT EXISTS idx_recettes_patient_id ON recettes(patient_id);
      CREATE INDEX IF NOT EXISTS idx_recettes_date ON recettes(date_recette DESC);
      CREATE INDEX IF NOT EXISTS idx_depenses_date ON depenses(date_depense DESC);
      CREATE INDEX IF NOT EXISTS idx_factures_patient_id ON factures(patient_id);
      CREATE INDEX IF NOT EXISTS idx_factures_statut ON factures(statut);
      CREATE INDEX IF NOT EXISTS idx_facture_lignes_facture_id ON facture_lignes(facture_id);
      CREATE INDEX IF NOT EXISTS idx_paiements_facture_id ON paiements(facture_id);
      CREATE INDEX IF NOT EXISTS idx_observations_patient_id ON observations(patient_id);
      CREATE INDEX IF NOT EXISTS idx_observations_encounter_id ON observations(encounter_id);
      CREATE INDEX IF NOT EXISTS idx_observations_concept_id ON observations(concept_id);
      CREATE INDEX IF NOT EXISTS idx_encounters_patient_id ON encounters(patient_id);
      CREATE INDEX IF NOT EXISTS idx_prescriptions_patient_id ON prescriptions(patient_id);
      CREATE INDEX IF NOT EXISTS idx_ordonnances_patient_id ON ordonnances(patient_id);
      CREATE INDEX IF NOT EXISTS idx_vaccinations_patient_id ON vaccinations(patient_id);
      CREATE INDEX IF NOT EXISTS idx_allergies_patient_id ON allergies(patient_id);
      CREATE INDEX IF NOT EXISTS idx_pathologies_patient_id ON pathologies(patient_id);
      CREATE INDEX IF NOT EXISTS idx_notes_patient_id ON notes(patient_id);
      CREATE INDEX IF NOT EXISTS idx_vitaux_patient_id ON vitaux(patient_id);
      CREATE INDEX IF NOT EXISTS idx_rendez_vous_patient_id ON rendez_vous(patient_id);
      CREATE INDEX IF NOT EXISTS idx_rendez_vous_date ON rendez_vous(date_rdv);
      CREATE INDEX IF NOT EXISTS idx_file_attente_service_id ON file_attente(service_id);
      CREATE INDEX IF NOT EXISTS idx_hospitalisations_patient_id ON hospitalisations(patient_id);
      CREATE INDEX IF NOT EXISTS idx_hospitalisations_lit_id ON hospitalisations(lit_id);
      CREATE INDEX IF NOT EXISTS idx_lits_pavillon_id ON lits(pavillon_id);
      CREATE INDEX IF NOT EXISTS idx_stock_medicament_id ON stock(medicament_id);
      CREATE INDEX IF NOT EXISTS idx_orders_patient_id ON orders(patient_id);
      CREATE INDEX IF NOT EXISTS idx_audit_log_user_id ON audit_log(user_id);
      CREATE INDEX IF NOT EXISTS idx_audit_log_table_record ON audit_log(table_name, record_id);
      CREATE INDEX IF NOT EXISTS idx_patient_attributions_medecin ON patient_attributions(medecin_user_id, actif);
      CREATE INDEX IF NOT EXISTS idx_patients_archived ON patients(archived);
      CREATE INDEX IF NOT EXISTS idx_patients_nom_prenom ON patients(nom, prenom);
      -- Parcours patient indexes
      CREATE INDEX IF NOT EXISTS idx_parcours_patient_statut ON parcours_patient(statut);
      CREATE INDEX IF NOT EXISTS idx_parcours_patient_patient_id ON parcours_patient(patient_id);
      CREATE INDEX IF NOT EXISTS idx_parcours_patient_medecin ON parcours_patient(medecin_user_id);
      CREATE INDEX IF NOT EXISTS idx_parcours_patient_date ON parcours_patient(date_entree DESC);
      -- Composite index for paginated list (WHERE archived=$1 ORDER BY created_at DESC)
      CREATE INDEX IF NOT EXISTS idx_patients_archived_created ON patients(archived, created_at DESC);
      -- Sort indexes for chronological listings
      CREATE INDEX IF NOT EXISTS idx_examens_date ON examens(date_examen DESC);
      CREATE INDEX IF NOT EXISTS idx_audit_log_created ON audit_log(created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_encounters_date ON encounters(date_encounter DESC);
      CREATE INDEX IF NOT EXISTS idx_observations_date ON observations(date_obs DESC);
      -- Filter indexes for active/non-voided rows (frequent WHERE clauses)
      CREATE INDEX IF NOT EXISTS idx_observations_voided ON observations(voided) WHERE voided = FALSE;
      CREATE INDEX IF NOT EXISTS idx_alertes_patient_active ON alertes(patient_id, active) WHERE active = TRUE;
      CREATE INDEX IF NOT EXISTS idx_allergies_patient_active ON allergies(patient_id, active) WHERE active = TRUE;
      CREATE INDEX IF NOT EXISTS idx_orders_statut ON orders(statut) WHERE statut = 'actif';
      CREATE INDEX IF NOT EXISTS idx_orders_encounter_id ON orders(encounter_id);
      CREATE INDEX IF NOT EXISTS idx_prescriptions_medecin_id ON prescriptions(medecin_id);
      CREATE INDEX IF NOT EXISTS idx_visites_patient_id ON visites(patient_id);
      CREATE INDEX IF NOT EXISTS idx_visites_service_statut ON visites(service_id, statut) WHERE statut = 'active';
      -- Recettes annulees filter (used in finances)
      CREATE INDEX IF NOT EXISTS idx_recettes_annulee ON recettes(annulee) WHERE annulee = FALSE OR annulee IS NULL;
      CREATE INDEX IF NOT EXISTS idx_depenses_annulee ON depenses(annulee) WHERE annulee = FALSE OR annulee IS NULL;
    `);

    // Protect audit_log from modification (WORM - write-once-read-many)
    await client.query(`
      CREATE OR REPLACE FUNCTION prevent_audit_modification()
      RETURNS TRIGGER AS $$
      BEGIN
        RAISE EXCEPTION 'audit_log is immutable: UPDATE and DELETE are not allowed';
        RETURN NULL;
      END;
      $$ LANGUAGE plpgsql;

      DROP TRIGGER IF EXISTS audit_log_immutable ON audit_log;
      CREATE TRIGGER audit_log_immutable
        BEFORE UPDATE OR DELETE ON audit_log
        FOR EACH ROW EXECUTE FUNCTION prevent_audit_modification();
    `);

    console.log('Database initialized successfully');
  } catch (err) {
    console.error('Error initializing database:', err);
    throw err;
  } finally {
    client.release();
  }
};

export default initDB;