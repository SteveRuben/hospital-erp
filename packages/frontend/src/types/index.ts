export type UserRole = 'admin' | 'medecin' | 'comptable' | 'laborantin' | 'reception' | 'pharmacien' | 'infirmier' | 'super_admin' | 'chef_pole';

export interface User {
  id: number;
  username: string;
  role: UserRole;
  nom: string;
  prenom: string;
  telephone?: string;
  must_change_password?: boolean;
  mfa_enabled?: boolean;
  // Per-admin onboarding wizard dismissal timestamp (ISO string). Null means
  // the admin has never dismissed the wizard. Layout uses it with a 7-day
  // cooldown to decide whether to auto-pop the wizard.
  onboarding_dismissed_at?: string | null;
  // Custom @-mention handle. Null = use username as the mention shortcut.
  mention_handle?: string | null;
  facilityId?: number | null;
}

export interface Facility {
  id: number;
  nom: string;
  code?: string | null;
  typeFacility?: string | null;
  parentId?: number | null;
  adresse?: string | null;
  ville?: string | null;
  telephone?: string | null;
  email?: string | null;
  actif: boolean;
  /** Prisma sends camelCase createdAt; created_at kept for older callers. */
  createdAt?: string;
  created_at?: string;
  children?: Facility[];
  branches?: Facility[];
  parent?: { id: number; nom: string } | null;
  _count?: { users: number; patients: number; services: number };
}

export interface Patient {
  id: number;
  nom: string;
  prenom: string;
  deuxieme_prenom?: string;
  sexe?: 'M' | 'F' | 'autre';
  date_naissance?: string;
  /** API returns Prisma camelCase (dateNaissance) — pages must read both. */
  dateNaissance?: string;
  age_estime?: number;
  ageEstime?: number | null;
  lieu_naissance?: string;
  nationalite?: string;
  numero_identite?: string;
  statut_matrimonial?: 'celibataire' | 'marie' | 'divorce' | 'veuf';
  groupe_sanguin?: 'A+' | 'A-' | 'B+' | 'B-' | 'AB+' | 'AB-' | 'O+' | 'O-';
  pays?: string;
  province?: string;
  ville?: string;
  commune?: string;
  quartier?: string;
  adresse?: string;
  profession?: string;
  telephone?: string;
  email?: string;
  contact_urgence_nom?: string;
  contact_urgence_relation?: string;
  contact_urgence_telephone?: string;
  /** camelCase mirror returned by the API for the emergency contact. */
  contactUrgenceNom?: string | null;
  contactUrgenceRelation?: string | null;
  contactUrgenceTelephone?: string | null;
  referenceId?: string | null;
  photo_url?: string;
  archived: boolean;
  created_at?: string;
}

export interface Medecin {
  id: number;
  nom: string;
  prenom: string;
  specialite?: string;
  telephone?: string;
}

export interface Service {
  id: number;
  nom: string;
  description?: string;
}

export interface Consultation {
  id: number;
  patient_id: number;
  medecin_id: number;
  service_id: number;
  date_consultation: string;
  diagnostic?: string;
  traitement?: string;
  notes?: string;
  patient_nom?: string;
  patient_prenom?: string;
  medecin_nom?: string;
  medecin_prenom?: string;
  specialite?: string;
  service_nom?: string;
}

export interface Recette {
  id: number;
  patient_id?: number;
  service_id?: number;
  type_acte: string;
  montant: number;
  mode_paiement: 'especes' | 'mobile_money' | 'carte';
  date_recette: string;
  description?: string;
  patient_nom?: string;
  patient_prenom?: string;
  service_nom?: string;
}

export interface Depense {
  id: number;
  type_depense: string;
  nature?: string;
  montant: number;
  fournisseur?: string;
  description?: string;
  date_depense: string;
}

export interface SortieFonds {
  id: number;
  montant: number;
  motif: string;
  beneficiaire?: string;
  description?: string;
  date_sortie: string;
  depense_id?: number | null;
  auteur_nom?: string;
  auteur_prenom?: string;
}

export interface ClotureCaisse {
  id: number;
  date_cloture: string;
  report: number;
  recettes: number;
  depenses: number;
  sorties: number;
  solde_theorique: number;
  solde_compte: number;
  ecart: number;
  commentaire?: string;
  auteur_nom?: string;
  auteur_prenom?: string;
}

export interface Examen {
  id: number;
  patient_id: number;
  type_examen: string;
  resultat?: string;
  date_examen: string;
  montant?: number;
  patient_nom?: string;
  patient_prenom?: string;
}

export interface DashboardStats {
  patients: { total: number; nouveaux: number };
  consultations: { aujourdhui: number };
  examens?: { en_attente_resultat: number };
  caisse: {
    jour: { recettes: number; depenses: number; sorties?: number; solde: number };
    mois: { recettes: number; depenses: number; solde: number; month: string };
  };
  servicesActifs: Array<{ nom: string; nb_consultations: number }>;
  medecinsActifs: Array<{ nom: string; prenom: string; specialite?: string; nb_consultations: number }>;
}

export interface Bilan {
  periode: { debut: string; fin: string };
  recettes: Array<{ type_acte: string; total: string }>;
  depenses: Array<{ type_depense: string; total: string }>;
  totalRecettes: number;
  totalDepenses: number;
  resultatNet: number;
}

export type StatutRdv = 'planifie' | 'confirme' | 'en_cours' | 'termine' | 'annule' | 'absent';

export interface RendezVous {
  id: number;
  patient_id: number;
  medecin_id: number;
  service_id: number;
  date_rdv: string;
  motif?: string;
  statut: StatutRdv;
  notes?: string;
  patient_nom?: string;
  patient_prenom?: string;
  patient_telephone?: string;
  medecin_nom?: string;
  medecin_prenom?: string;
  service_nom?: string;
}