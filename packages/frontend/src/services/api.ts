import axios from 'axios';
import type { User, Patient, Medecin, Service, Consultation, Recette, Depense, SortieFonds, ClotureCaisse, Examen, DashboardStats, Bilan, RendezVous } from '../types';
import { enqueue as enqueueOffline } from '../lib/offlineQueue';

const API_URL = import.meta.env.VITE_API_URL || '/api';

// The session is an httpOnly cookie. X-Requested-With is required by the
// server on every cookie-authenticated write (CSRF defence).
const api = axios.create({ baseURL: API_URL, withCredentials: true, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' } });

api.interceptors.request.use((config) => {
  const facilityId = localStorage.getItem('facility_id');
  if (facilityId) config.headers['X-Facility-Id'] = facilityId;
  return config;
});

/**
 * Offline mutation queue. When navigator.onLine is false AND the
 * request is a mutation (POST/PUT/PATCH/DELETE) and the body isn't a
 * FormData (file uploads stay rejected — they don't survive an
 * IndexedDB round-trip cleanly), we stash the request and return a
 * synthetic 202 so the form UI can dismiss its modal. The
 * OfflineBanner shows queue depth and replays on reconnect.
 */
const QUEUEABLE = new Set(['post', 'put', 'patch', 'delete']);
api.interceptors.request.use(async (config) => {
  if (typeof navigator !== 'undefined' && !navigator.onLine && config.method && QUEUEABLE.has(config.method.toLowerCase())) {
    const isFormData = typeof FormData !== 'undefined' && config.data instanceof FormData;
    if (!isFormData) {
      const headers: Record<string, string> = {};
      if (config.headers) {
        for (const [k, v] of Object.entries(config.headers)) {
          if (typeof v === 'string') headers[k] = v;
        }
      }
      const fullUrl = (config.baseURL ?? '') + (config.url ?? '');
      await enqueueOffline({
        method: config.method!.toUpperCase() as 'POST' | 'PUT' | 'PATCH' | 'DELETE',
        url: fullUrl,
        body: config.data,
        headers,
      });
      // Throw a marker axios will surface as an error; the API helper
      // can decide how to message the user. We don't fabricate a fake
      // 202 because optimistic UI on PUT-then-server-disagrees is
      // hairy — better to be honest that the call is deferred.
      return Promise.reject({
        isOfflineQueued: true,
        message: 'Requête mise en file d\'attente (hors-ligne)',
        config,
      });
    }
  }
  return config;
});

/**
 * Whether a 401 ends the staff session (sign-in page, "session expired").
 * Not on the patient portal: there a 401 means a wrong or expired code, and
 * the portal shows its own message. Before, a patient who mistyped the code
 * was sent to the staff sign-in page.
 */
export function redirectsOn401(url: string | undefined, pagePath: string = typeof window === 'undefined' ? '' : window.location.pathname): boolean {
  if (pagePath === '/portail' || pagePath.startsWith('/portail/')) return false;
  return !/^(\/api)?\/portail(\/|$)/.test(url ?? '');
}

api.interceptors.response.use(
  (res) => res,
  (err) => {
    if (err.response?.status === 401 && redirectsOn401(err.config?.url)) {
      localStorage.removeItem('user');
      window.location.href = '/login?expired=1';
    }
    // Safety net: if the server blocks a request because the forced
    // password change isn't done, bounce to the change-password page.
    // Scoped to the specific code so ordinary access-denied 403s are untouched.
    else if (err.response?.status === 403 && err.response?.data?.code === 'PASSWORD_CHANGE_REQUIRED') {
      if (!window.location.pathname.endsWith('/change-password')) {
        window.location.href = '/change-password';
      }
    }
    return Promise.reject(err);
  }
);

/**
 * Authenticated download helper. Replaces the broken `window.open(...?token=...)`
 * pattern: the backend's `authenticate` middleware only reads
 * `Authorization: Bearer`, never `req.query.token`, so the old approach 401'd.
 * Also: JWTs in URLs leak via access logs, referrers, and browser history.
 *
 *  - `filename` omitted   → open in a new tab (HTML responses render, print
 *                            preview works for invoice / ordonnance / labo)
 *  - `filename` provided  → trigger a Save-As download (CSV exports)
 */
async function authedDownload(path: string, filename?: string): Promise<void> {
  const res = await fetch(`${API_URL}${path}`, {
    credentials: 'same-origin',
    headers: { 'X-Requested-With': 'XMLHttpRequest' },
  });
  if (!res.ok) {
    if (res.status === 401) {
      localStorage.removeItem('user');
      window.location.href = '/login?expired=1';
      return;
    }
    throw new Error(`Téléchargement échoué: ${res.status}`);
  }
  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);

  if (filename) {
    const a = document.createElement('a');
    a.href = objectUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  } else {
    window.open(objectUrl, '_blank');
  }
  // Give the browser time to load before reclaiming memory.
  setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
}

export const login = (data: { username: string; password: string }) => api.post('/auth/login', data);
export const getMe = () => api.get<User>('/auth/me');
export const getUsers = () => api.get<User[]>('/auth/users');
export const createUser = (data: unknown) => api.post('/auth/users', data);

export const getPatients = (params?: { search?: string; archived?: string; page?: string; limit?: string }) => api.get<{ data: Patient[]; total: number; page: number; limit: number; totalPages: number }>('/patients', { params });
export const getPatient = (id: number) => api.get<Patient>(`/patients/${id}`);
export const createPatient = (data: unknown) => api.post<Patient>('/patients', data);
export const updatePatient = (id: number, data: unknown) => api.put<Patient>(`/patients/${id}`, data);
export const deletePatient = (id: number) => api.delete(`/patients/${id}`);
export const getPatientHistorique = (id: number) => api.get(`/patients/${id}/historique`);

export const getMedecins = (params?: { search?: string; specialite?: string; telephone?: string }) =>
  api.get<Medecin[]>('/medecins', { params });
// Paginated variant used by the Medecins page. The backend switches to a
// paginated envelope only when `page` is present, so calls without `page`
// keep returning the flat array (legacy dropdowns unchanged).
export const searchMedecins = (params: { search?: string; specialite?: string; telephone?: string; page?: number; limit?: number }) =>
  api.get<{ data: Medecin[]; total: number; page: number; limit: number; totalPages: number }>('/medecins', { params });
export const getMedecinSpecialites = () => api.get<string[]>('/medecins/specialites');

// Agenda médecin : disponibilités récurrentes + exceptions datées.
export interface DispoSlot { id?: number; jour_semaine: number; heure_debut: string; heure_fin: string }
export interface AgendaException { id: number; date: string; type: 'absence' | 'presence'; heure_debut: string | null; heure_fin: string | null; motif: string | null }
export const getMedecinAgenda = (medecinId: number) =>
  api.get<{ disponibilites: DispoSlot[]; exceptions: AgendaException[] }>(`/medecin-agenda/${medecinId}`);
export const saveMedecinDisponibilites = (medecinId: number, items: DispoSlot[]) =>
  api.put(`/medecin-agenda/${medecinId}/disponibilites`, items);
export const addMedecinException = (medecinId: number, data: { date: string; type: 'absence' | 'presence'; heure_debut?: string; heure_fin?: string; motif?: string }) =>
  api.post(`/medecin-agenda/${medecinId}/exceptions`, data);
export const deleteMedecinException = (medecinId: number, exId: number) =>
  api.delete(`/medecin-agenda/${medecinId}/exceptions/${exId}`);
export const getMedecinCreneaux = (medecinId: number, date: string) =>
  api.get<{ date: string; creneaux: string[] }>(`/medecin-agenda/${medecinId}/creneaux`, { params: { date } });
export const getMedecin = (id: number) => api.get<Medecin>(`/medecins/${id}`);
export const createMedecin = (data: unknown) => api.post<Medecin>('/medecins', data);
export const updateMedecin = (id: number, data: unknown) => api.put<Medecin>(`/medecins/${id}`, data);
export const deleteMedecin = (id: number) => api.delete(`/medecins/${id}`);

export const getServices = () => api.get<Service[]>('/services');
export const getService = (id: number) => api.get<Service>(`/services/${id}`);
export const createService = (data: unknown) => api.post<Service>('/services', data);
export const updateService = (id: number, data: unknown) => api.put<Service>(`/services/${id}`, data);
export const deleteService = (id: number) => api.delete(`/services/${id}`);

export const getConsultations = (params?: unknown) => api.get<Consultation[]>('/consultations', { params });
export const getConsultation = (id: number) => api.get<Consultation>(`/consultations/${id}`);
export const createConsultation = (data: unknown) => api.post<Consultation>('/consultations', data);
export const updateConsultation = (id: number, data: unknown) => api.put<Consultation>(`/consultations/${id}`, data);
export const deleteConsultation = (id: number) => api.delete(`/consultations/${id}`);

export const getRecettes = (params?: unknown) => api.get<Recette[]>('/finances/recettes', { params });
export const createRecette = (data: unknown) => api.post<Recette>('/finances/recettes', data);
export const deleteRecette = (id: number) => api.delete(`/finances/recettes/${id}`);

export const getDepenses = (params?: unknown) => api.get<Depense[]>('/finances/depenses', { params });
export const createDepense = (data: unknown) => api.post<Depense>('/finances/depenses', data);
export const deleteDepense = (id: number) => api.delete(`/finances/depenses/${id}`);

export const getCaisse = () => api.get('/finances/caisse');
export const getSortiesFonds = (params?: unknown) => api.get<SortieFonds[]>('/finances/sorties-fonds', { params });
export const createSortieFonds = (data: unknown) => api.post<SortieFonds>('/finances/sorties-fonds', data);
export const getClotures = () => api.get<ClotureCaisse[]>('/finances/caisse/clotures');
export const createCloture = (data: unknown) => api.post<ClotureCaisse>('/finances/caisse/cloture', data);
export const deleteSortieFonds = (id: number) => api.delete(`/finances/sorties-fonds/${id}`);
export const getBilan = (params?: { annee?: number; mois?: number }) => api.get<Bilan>('/finances/bilan', { params });

export const getExamens = (params?: unknown) => api.get<Examen[]>('/laboratoire', { params });
export const getExamen = (id: number) => api.get<Examen>(`/laboratoire/${id}`);
export const createExamen = (data: unknown) => api.post<Examen>('/laboratoire', data);
export const updateExamen = (id: number, data: unknown) => api.put<Examen>(`/laboratoire/${id}`, data);
export const deleteExamen = (id: number) => api.delete(`/laboratoire/${id}`);

export const getDashboard = (month?: string) => api.get<DashboardStats>('/dashboard', { params: month ? { month } : undefined });

// Facilities
export const getFacilities = () => api.get('/facilities');
export const getFacilitiesAll = () => api.get('/facilities/all');
export const getFacility = (id: number) => api.get(`/facilities/${id}`);
export const createFacility = (data: unknown) => api.post('/facilities', data);
export const updateFacility = (id: number, data: unknown) => api.put(`/facilities/${id}`, data);
export const deleteFacility = (id: number) => api.delete(`/facilities/${id}`);

export default api;

// Rendez-vous
export const getRendezVous = (params?: unknown) => api.get<RendezVous[]>('/rendezvous', { params });
export const getRendezVousToday = () => api.get<RendezVous[]>('/rendezvous/today');
export const createRendezVous = (data: unknown) => api.post<RendezVous>('/rendezvous', data);
export const updateRendezVous = (id: number, data: unknown) => api.put<RendezVous>(`/rendezvous/${id}`, data);
export const updateRendezVousStatut = (id: number, statut: string) => api.put(`/rendezvous/${id}/statut`, { statut });
export const deleteRendezVous = (id: number) => api.delete(`/rendezvous/${id}`);

// Signes vitaux
export const getVitaux = (patientId: number) => api.get(`/vitaux/${patientId}`);
export const createVitaux = (data: unknown) => api.post('/vitaux', data);

// Allergies
export const getAllergies = (patientId: number) => api.get(`/allergies/${patientId}`);
export const createAllergie = (data: unknown) => api.post('/allergies', data);
export const updateAllergie = (id: number, data: unknown) => api.put(`/allergies/${id}`, data);
export const deleteAllergie = (id: number) => api.delete(`/allergies/${id}`);

// Pathologies
export const getPathologies = (patientId: number) => api.get(`/pathologies/${patientId}`);
export const createPathologie = (data: unknown) => api.post('/pathologies', data);
export const updatePathologie = (id: number, data: unknown) => api.put(`/pathologies/${id}`, data);
export const deletePathologie = (id: number) => api.delete(`/pathologies/${id}`);

// Prescriptions
export const getPrescriptions = (patientId: number) => api.get(`/prescriptions/${patientId}`);
export const createPrescription = (data: unknown) => api.post('/prescriptions', data);
export const updatePrescriptionStatut = (id: number, statut: string) => api.put(`/prescriptions/${id}/statut`, { statut });

// Ordonnances
export const getOrdonnances = (patientId: number) => api.get(`/ordonnances/${patientId}`);
export const createOrdonnance = (data: unknown) => api.post('/ordonnances', data);
export const updateOrdonnanceStatut = (id: number, statut: string) => api.put(`/ordonnances/${id}/statut`, { statut });

// Vaccinations
export const getVaccinations = (patientId: number) => api.get(`/vaccinations/${patientId}`);
export const createVaccination = (data: unknown) => api.post('/vaccinations', data);

// Notes
export const getNotes = (patientId: number) => api.get(`/notes/${patientId}`);
export const createNote = (data: unknown) => api.post('/notes', data);
export const deleteNote = (id: number) => api.delete(`/notes/${id}`);

// Alertes
export const getAlertes = (patientId: number, active?: boolean) => api.get(`/alertes/${patientId}`, { params: { active } });
export const createAlerte = (data: unknown) => api.post('/alertes', data);
export const toggleAlerte = (id: number) => api.put(`/alertes/${id}/toggle`);


// Visites actives
export const getVisites = (params?: unknown) => api.get('/visites', { params });
export const getVisitesStats = () => api.get('/visites/stats');
export const createVisite = (data: unknown) => api.post('/visites', data);
export const terminerVisite = (id: number) => api.put(`/visites/${id}/terminer`);

// File d'attente
export const getFileAttente = (params?: unknown) => api.get('/file-attente', { params });
export const getFileAttenteStats = () => api.get('/file-attente/stats');
export const addToFileAttente = (data: unknown) => api.post('/file-attente', data);
export const updateFileAttenteStatut = (id: number, statut: string) => api.put(`/file-attente/${id}/statut`, { statut });
export const removeFromFileAttente = (id: number) => api.delete(`/file-attente/${id}`);

// Listes de patients
export const getListesPatients = () => api.get('/listes-patients');
export const getListePatients = (id: number) => api.get(`/listes-patients/${id}`);
export const createListePatients = (data: unknown) => api.post('/listes-patients', data);
export const deleteListePatients = (id: number) => api.delete(`/listes-patients/${id}`);
export const addPatientToListe = (listeId: number, patient_id: number) => api.post(`/listes-patients/${listeId}/patients`, { patient_id });
export const removePatientFromListe = (listeId: number, patientId: number) => api.delete(`/listes-patients/${listeId}/patients/${patientId}`);

// Lits & Hospitalisations
export const getPavillons = () => api.get('/lits/pavillons');
export const createPavillon = (data: unknown) => api.post('/lits/pavillons', data);
export const getLits = (params?: unknown) => api.get('/lits', { params });
export const createLit = (data: unknown) => api.post('/lits', data);
export const updateLitStatut = (id: number, statut: string) => api.put(`/lits/${id}/statut`, { statut });
export const getHospitalisations = (params?: unknown) => api.get('/lits/hospitalisations', { params });
export const createHospitalisation = (data: unknown) => api.post('/lits/hospitalisations', data);
export const sortieHospitalisation = (id: number) => api.put(`/lits/hospitalisations/${id}/sortie`);
export const getLitsStats = () => api.get('/lits/stats');

// Programmes de soins
export const getProgrammes = () => api.get('/programmes');
export const getProgramme = (id: number) => api.get(`/programmes/${id}`);
export const createProgramme = (data: unknown) => api.post('/programmes', data);
export const addPatientToProgramme = (progId: number, patient_id: number) => api.post(`/programmes/${progId}/patients`, { patient_id });
export const deleteProgramme = (id: number) => api.delete(`/programmes/${id}`);

// Facturation
export const getTarifs = (params?: unknown) => api.get('/facturation/tarifs', { params });
export const createTarif = (data: unknown) => api.post('/facturation/tarifs', data);
export const updateTarif = (id: number, data: unknown) => api.put(`/facturation/tarifs/${id}`, data);
export const getFactures = (params?: unknown) => api.get('/facturation/factures', { params });
export const getFacture = (id: number) => api.get(`/facturation/factures/${id}`);
export const createFacture = (data: unknown) => api.post('/facturation/factures', data);
export const createPaiement = (data: unknown) => api.post('/facturation/paiements', data);

// Notifications
export const sendNotificationToPatient = (data: { patient_id: number; subject: string; message: string }) => api.post('/notifications/send', data);
export const sendRappelRdv = (rdvId: number) => api.post(`/notifications/rappel-rdv/${rdvId}`);
export const sendResultatLabo = (examenId: number) => api.post(`/notifications/resultat-labo/${examenId}`);
export const getNotificationLog = (patientId: number) => api.get(`/notifications/log/${patientId}`);

// Print (returns HTML; opens in a new tab via fetch+Blob — no token in URL)
export const printSortieFonds = (id: number) => authedDownload(`/print/sortie-fonds/${id}`);
export const printClotureCaisse = (id: number) => authedDownload(`/print/cloture-caisse/${id}`);
export const printFacture = (id: number) => authedDownload(`/print/facture/${id}`);
export const previewPrintTemplate = (type: 'facture' | 'ordonnance' | 'labo') => authedDownload(`/print/preview/${type}`);
export const printOrdonnance = (patientId: number, medecinId?: number) =>
  authedDownload(`/print/ordonnance/${patientId}?medecin_id=${medecinId || ''}`);
export const printResultatLabo = (patientId: number) => authedDownload(`/print/labo/${patientId}`);
// Fiche de transmission inter-équipes + résumé de sortie : HTML print en
// nouvel onglet. Passent par authedDownload (en-tête Authorization) — un
// window.open direct 401 « Token requis » car le JWT n'est pas envoyé.
export const printFicheTransmission = (patientId: number) => authedDownload(`/print/fiche-transmission/${patientId}`);
export const printResumeSortie = (hospitalisationId: number) => authedDownload(`/print/resume-sortie/${hospitalisationId}`);
// Export CSV d'une liste de référence — Save-As (route derrière authenticate).
export const exportReferenceList = (categorie: string) => authedDownload(`/reference-lists/${categorie}/export`, `${categorie}.csv`);

// Impersonation
export const impersonateUser = (userId: number) => api.post(`/auth/impersonate/${userId}`);
export const stopImpersonate = (adminId: number) => api.post('/auth/stop-impersonate', { admin_id: adminId });

// Import
export const importFile = (type: string, file: File) => {
  const formData = new FormData();
  formData.append('file', file);
  return api.post(`/import/${type}`, formData, { headers: { 'Content-Type': 'multipart/form-data' } });
};
export const downloadTemplate = (type: string) => authedDownload(`/import/template/${type}`, `template_${type}.csv`);

// Habilitations
export const getHabilitations = () => api.get('/habilitations');
export const getMyHabilitations = () => api.get('/habilitations/me');
export const updateHabilitation = (data: { role: string; module: string; acces: boolean }) => api.put('/habilitations', data);
export const getMenuConfig = (all = false) => api.get('/habilitations/menu', { params: all ? { all: 1 } : undefined });
export const updateMenuItem = (id: number, data: unknown) => api.put(`/habilitations/menu/${id}`, data);
export const updateMenuOrder = (items: Array<{ id: number; groupe: string; groupe_ordre: number; ordre: number }>) => api.put('/habilitations/menu-order', { items });

// Branding (public — no auth required, used by login page and app shell)
export interface Branding { nom_etablissement: string; logo_url: string | null; theme: string; code_pays: string; devise: string; timezone?: string; adresse?: string; ville?: string; telephone?: string; email?: string }
export const getBranding = () => api.get<Branding>('/settings/branding');
export const uploadLogo = (file: File) => {
  const fd = new FormData();
  fd.append('file', file);
  return api.post<{ logo_url: string }>('/settings/logo', fd, { headers: { 'Content-Type': 'multipart/form-data' } });
};
export const deleteLogo = () => api.delete('/settings/logo');
export const dismissOnboarding = () => api.post<{ onboarding_dismissed_at: string }>('/auth/dismiss-onboarding');
export const setMyMentionHandle = (mention_handle: string | null) =>
  api.put<{ mention_handle: string | null }>('/auth/me/mention-handle', { mention_handle });

// In-app notification inbox
export interface InboxNotification {
  id: number;
  userId: number;
  type: string;
  title: string;
  body: string | null;
  link: string | null;
  read: boolean;
  readAt: string | null;
  createdAt: string;
}
export const getInbox = (limit = 20) => api.get<InboxNotification[]>(`/inbox?limit=${limit}`);
export const getUnreadCount = () => api.get<{ count: number }>('/inbox/unread-count');
export const markNotifRead = (id: number) => api.patch(`/inbox/${id}/read`);
export const markAllNotifsRead = () => api.patch('/inbox/read-all');
export const deleteNotif = (id: number) => api.delete(`/inbox/${id}`);

// Username typeahead for @mentions
export interface UserLookup { id: number; username: string; mention_handle: string | null; nom: string | null; prenom: string | null; role: string }
export const lookupUsers = (q: string) => api.get<UserLookup[]>(`/auth/users/lookup?q=${encodeURIComponent(q)}`);

// Dynamic forms
export type FormFieldType = 'text' | 'textarea' | 'number' | 'date' | 'boolean' | 'select';
export interface FormField { id: string; label: string; type: FormFieldType; required?: boolean; options?: string[]; placeholder?: string }
export interface FormSchema { fields: FormField[] }
export interface Formulaire { id: number; nom: string; description: string | null; serviceId: number | null; actif: boolean; createdAt: string; schemaJson: string; schema: FormSchema | null }
export interface FormulaireReponse { id: number; formulaireId: number | null; patientId: number | null; rempliPar: number | null; donneesJson: string; createdAt: string; donnees: Record<string, unknown> | null; formulaire_nom: string | null; schema: FormSchema | null; rempli_par_nom: string | null; rempli_par_prenom: string | null }
export const listFormulaires = (params?: { actif?: boolean; service_id?: number }) => api.get<Formulaire[]>('/formulaires', { params });
export const getFormulaire = (id: number) => api.get<Formulaire>(`/formulaires/${id}`);
export const createFormulaire = (data: { nom: string; description?: string; service_id?: number; schema: FormSchema }) => api.post<Formulaire>('/formulaires', data);
export const updateFormulaire = (id: number, data: Partial<{ nom: string; description: string; service_id: number | null; schema: FormSchema; actif: boolean }>) => api.put<Formulaire>(`/formulaires/${id}`, data);
export const deleteFormulaire = (id: number) => api.delete(`/formulaires/${id}`);
export const getFormulaireReponsesPatient = (patientId: number) => api.get<FormulaireReponse[]>(`/formulaires/reponses/patient/${patientId}`);
export const postFormulaireReponse = (data: { formulaire_id: number; patient_id: number; donnees: Record<string, unknown> }) => api.post<FormulaireReponse>('/formulaires/reponses', data);

// ICD-10 (CIM-10) typeahead
export interface Cim10Suggestion { id: number; code: string; libelle: string }
export const searchCim10 = (q: string) => api.get<Cim10Suggestion[]>(`/concepts/cim-10/search?q=${encodeURIComponent(q)}`);

// Laboratoire workflow extras
export const markExamenPaid = (examenId: number, mode_paiement?: string) =>
  api.post(`/laboratoire/${examenId}/marquer-paye`, { mode_paiement });
export const getExamenTypesForPatient = (patientId: number) =>
  api.get<string[]>(`/laboratoire/patient/${patientId}/types`);

// Pièces jointes des examens (résultats scannés, PDF analyseur, photos).
export interface ExamenFichierRow {
  id: number;
  examen_id: number;
  fichier_url: string;
  fichier_nom: string;
  fichier_type: string | null;
  fichier_taille: number | null;
  notes: string | null;
  uploaded_by_id: number | null;
  created_at: string;
}
export const getExamenFichiers = (examenId: number) =>
  api.get<ExamenFichierRow[]>(`/laboratoire/${examenId}/fichiers`);
export const uploadExamenFichier = (examenId: number, file: File, notes?: string) => {
  const fd = new FormData();
  fd.append('file', file);
  if (notes) fd.append('notes', notes);
  return api.post<ExamenFichierRow>(`/laboratoire/${examenId}/fichiers`, fd, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
};
export const deleteExamenFichier = (examenId: number, fichierId: number) =>
  api.delete(`/laboratoire/${examenId}/fichiers/${fichierId}`);
export interface TarifRow { id: number; code: string; libelle: string; categorie: string; montant: number; service_nom: string | null }
export const getTarifsByCategorie = (categorie: string) =>
  api.get<TarifRow[]>('/facturation/tarifs', { params: { categorie } });

// Patient ↔ médecin attribution (workflow d'assignation)
export interface AttributionRow {
  id: number;
  patient_id: number;
  medecin_user_id: number;
  statut: 'propose' | 'actif' | 'cloture';
  actif: boolean;
  created_by_user_id: number | null;
  validated_by_user_id: number | null;
  date_attribution: string;
  date_validation: string | null;
  date_cloture: string | null;
  motif_cloture: string | null;
  patient_nom: string | null;
  patient_prenom: string | null;
  patient_reference: string | null;
  medecin_nom: string | null;
  medecin_prenom: string | null;
  medecin_specialite: string | null;
  created_by_nom: string | null;
  created_by_prenom: string | null;
  created_by_role: string | null;
}
export const getAttributions = (params?: { patient_id?: number; medecin_user_id?: number; statut?: 'propose' | 'actif' | 'cloture' }) =>
  api.get<AttributionRow[]>('/patient-attributions', { params });
export const createAttribution = (data: { patient_id: number; medecin_user_id: number; propose?: boolean }) =>
  api.post<AttributionRow>('/patient-attributions', data);
export const validateAttribution = (id: number) =>
  api.patch<AttributionRow>(`/patient-attributions/${id}/valider`);
export const cloturerAttribution = (id: number, motif?: string) =>
  api.patch<AttributionRow>(`/patient-attributions/${id}/cloturer`, { motif });

// Dispensation (closed loop : Prescription → Dispensation)
export interface DispensationRow {
  id: number;
  patientId: number | null;
  prescriptionId: number | null;
  medicamentId: number | null;
  quantiteDelivree: number | null;
  dispenseurId: number | null;
  dateDispensation: string;
  notes: string | null;
}
export const getPrescriptionDispensations = (patientId: number, prescriptionId: number) =>
  api.get<DispensationRow[]>(`/prescriptions/${patientId}/dispensations/${prescriptionId}`);
// createDispensation declared further down (legacy helper, untyped). Re-using it.

// Payments + insurance
export interface PaymentIntentInit {
  reference: string;
  ussd_code: string | null;
  provider: string;
  mode: string;
  instructions: string;
}
export interface PaymentIntentStatus {
  statut: 'pending' | 'paid' | 'failed' | 'cancelled';
  error_message?: string | null;
}
export const initiatePayment = (data: { mode: 'mobile_money' | 'carte' | 'virement' | 'especes'; examen_id?: number; facture_id?: number; montant: number; phone?: string }) =>
  api.post<PaymentIntentInit>('/payments/initiate', data);
export const getPaymentStatus = (reference: string) =>
  api.get<PaymentIntentStatus>(`/payments/status/${reference}`);
export const confirmPayment = (reference: string, external_ref?: string) =>
  api.post(`/payments/confirm/${reference}`, { external_ref });
export const cancelPayment = (reference: string) =>
  api.post(`/payments/cancel/${reference}`);

export interface AssuranceRow { id: number; nom: string; code: string | null; tauxDefaut: number | string | null; actif: boolean; contact: string | null }
export interface AssuranceAdminRow extends AssuranceRow {
  nb_en_attente: number;
  nb_accordee: number;
  nb_payee: number;
  nb_refusee: number;
  montant_a_recouvrer: number;
  montant_recouvre: number;
}
export const getAssurances = () => api.get<AssuranceRow[]>('/payments/assurances');
export const getAssurancesAdmin = () => api.get<AssuranceAdminRow[]>('/payments/assurances/admin');
export const createAssurance = (data: { nom: string; code?: string; contact?: string; taux_defaut?: number }) =>
  api.post<AssuranceRow>('/payments/assurances', data);
export const updateAssurance = (id: number, data: { nom?: string; code?: string | null; contact?: string | null; taux_defaut?: number; actif?: boolean }) =>
  api.put<AssuranceRow>(`/payments/assurances/${id}`, data);
export const createPriseEnCharge = (data: { assurance_id: number; patient_id: number; examen_id?: number; facture_id?: number; numero_police: string; montant_total: number; montant_assurance: number; montant_patient: number; notes?: string }) =>
  api.post('/payments/prise-en-charge', data);

export interface PriseEnChargeRow {
  id: number;
  assuranceId: number;
  patientId: number;
  examenId: number | null;
  factureId: number | null;
  numeroPolice: string;
  montantTotal: number | string;
  montantAssurance: number | string;
  montantPatient: number | string;
  statut: 'en_attente' | 'accordee' | 'refusee' | 'payee';
  notes: string | null;
  createdAt: string;
  patient_nom: string | null;
  patient_prenom: string | null;
  patient_reference: string | null;
  examen_type: string | null;
  assurance_nom: string;
  assurance_code: string | null;
}
export const getPrisesEnCharge = (params?: { assurance_id?: number; statut?: string; patient_id?: number; debut?: string; fin?: string }) =>
  api.get<PriseEnChargeRow[]>('/payments/prises-en-charge', { params });
export const updatePECStatut = (id: number, statut: 'en_attente' | 'accordee' | 'refusee' | 'payee', notes?: string) =>
  api.patch<PriseEnChargeRow>(`/payments/prises-en-charge/${id}/statut`, { statut, notes });

// Profile + admin user actions
export const updateMe = (data: { nom?: string; prenom?: string; telephone?: string }) => api.put('/auth/me', data);
export const adminResetPassword = (userId: number, new_password: string) => api.post(`/auth/users/${userId}/reset-password`, { new_password });
export const adminSuspendUser = (userId: number) => api.post(`/auth/users/${userId}/suspend`);
export const adminUnsuspendUser = (userId: number) => api.post(`/auth/users/${userId}/unsuspend`);

export interface UserAuditEntry {
  id: number; action: string; tableName: string | null; recordId: number | null;
  details: string | null; createdAt: string;
  direction: 'by' | 'on';
  actor_username: string | null; actor_nom: string | null; actor_prenom: string | null;
}
export const getUserAuditLog = (userId: number, params?: { limit?: number; before?: string }) =>
  api.get<UserAuditEntry[]>(`/auth/users/${userId}/audit-log`, { params });

// Staff chat
export interface ChatChannel { id: number; type: string; name: string; description: string | null; serviceId: number | null; archived: boolean; createdAt: string; lastReadAt: string | null; unread: number }
export interface ChatMessage { id: number; channelId: number; authorId: number; content: string; createdAt: string; editedAt: string | null; deletedAt: string | null; author: { id: number; username: string; nom: string | null; prenom: string | null; role: string }; mentions?: Array<{ id: number; username: string; nom: string | null; prenom: string | null; role: string }> }
export const listMyChannels = () => api.get<ChatChannel[]>('/chat/channels');
export const createChannel = (data: { type: 'custom' | 'dm'; name: string; description?: string; member_ids?: number[] }) => api.post<ChatChannel>('/chat/channels', data);
export const getMessages = (channelId: number, before?: string, limit = 50) =>
  api.get<ChatMessage[]>(`/chat/channels/${channelId}/messages`, { params: { before, limit } });
export const postMessage = (channelId: number, content: string) =>
  api.post<ChatMessage>(`/chat/channels/${channelId}/messages`, { content });
export const markChannelRead = (channelId: number) => api.post(`/chat/channels/${channelId}/read`);
export interface ChannelReceipt { user_id: number; nom: string | null; prenom: string | null; last_read_at: string | null }
export const getChannelReceipts = (channelId: number) => api.get<ChannelReceipt[]>(`/chat/channels/${channelId}/receipts`);
export const deleteChatMessage = (id: number) => api.delete(`/chat/messages/${id}`);

// Quick search
export const quickSearchPatients = (q: string) => api.get('/patients/search/quick', { params: { q } });
// Lookup variant for ordering/registering services (lab exam, imaging, RDV…)
// — same row shape, bypasses the medecin-attribution filter so any
// authorised staff can locate a patient to register a service for them.
export const searchPatientsForOrdering = (q: string) => api.get('/patients/search/ordering', { params: { q } });
export const advancedSearchPatients = (params: unknown) => api.get('/patients/search/advanced', { params });

// Change password
export const changePassword = (data: { old_password: string; new_password: string }) => api.post('/auth/change-password', data);

// Export CSV (triggers download via fetch+Blob — no token in URL)
export const exportRecettes = (params?: { debut?: string; fin?: string }) =>
  authedDownload(`/export/recettes?debut=${params?.debut || ''}&fin=${params?.fin || ''}`, 'recettes.csv');
export const exportSortiesFonds = (params?: { debut?: string; fin?: string }) =>
  authedDownload(`/export/sorties-fonds?debut=${params?.debut || ''}&fin=${params?.fin || ''}`, 'sorties-fonds.csv');
export const exportDepenses = (params?: { debut?: string; fin?: string }) =>
  authedDownload(`/export/depenses?debut=${params?.debut || ''}&fin=${params?.fin || ''}`, 'depenses.csv');
export const exportPatients = () => authedDownload('/export/patients', 'patients.csv');

// Étiquette patient — HTML print, opens in new tab
export const printEtiquette = (patientId: number) => authedDownload(`/export/etiquette/${patientId}`);

// Concepts
export const getConcepts = (params?: unknown) => api.get('/concepts', { params });
export const getConcept = (id: number) => api.get(`/concepts/${id}`);
export const createConcept = (data: unknown) => api.post('/concepts', data);
export const updateConcept = (id: number, data: unknown) => api.put(`/concepts/${id}`, data);
export const addConceptMapping = (id: number, data: unknown) => api.post(`/concepts/${id}/mappings`, data);

// Encounters
export const getEncounterTypes = () => api.get('/encounters/types');
export const getPatientEncounters = (patientId: number) => api.get(`/encounters/patient/${patientId}`);
export const getEncounter = (id: number) => api.get(`/encounters/${id}`);
export const createEncounter = (data: unknown) => api.post('/encounters', data);
export const addObservation = (encounterId: number, data: unknown) => api.post(`/encounters/${encounterId}/observations`, data);

// Orders
export const getPatientOrders = (patientId: number, params?: unknown) => api.get(`/orders/patient/${patientId}`, { params });
export const getOrders = (params?: unknown) => api.get('/orders', { params });
export const createOrder = (data: unknown) => api.post('/orders', data);
export const updateOrderStatut = (id: number, data: { statut: string; resultat?: string }) => api.put(`/orders/${id}/statut`, data);

// Pharmacie
export const getMedicaments = (params?: unknown) => api.get('/pharmacie/medicaments', { params });
export const createMedicament = (data: unknown) => api.post('/pharmacie/medicaments', data);
export const updateMedicament = (id: number, data: unknown) => api.put(`/pharmacie/medicaments/${id}`, data);
export const deleteMedicament = (id: number) => api.delete(`/pharmacie/medicaments/${id}`);
export const getStock = () => api.get('/pharmacie/stock');
export const createStock = (data: unknown) => api.post('/pharmacie/stock', data);
export const createMouvement = (data: unknown) => api.post('/pharmacie/mouvements', data);
export const getMouvements = () => api.get('/pharmacie/mouvements');
export const approuverMouvement = (id: number) => api.post(`/pharmacie/mouvements/${id}/approuver`);
export const rejeterMouvement = (id: number) => api.post(`/pharmacie/mouvements/${id}/rejeter`);
export const createDispensation = (data: unknown) => api.post('/pharmacie/dispensations', data);
export const getDispensations = () => api.get('/pharmacie/dispensations');
export const getPharmacieAlertes = () => api.get('/pharmacie/alertes');
export const getStockAlerts = () => api.get('/pharmacie/alerts/stock-bas');
export const getExpirationAlerts = () => api.get('/pharmacie/alerts/expirations');
export const venteDirecte = (data: { items: Array<{ medicament_id: number; quantite: number; prix_unitaire?: number }>; patient_id?: number }) => api.post('/pharmacie/vente', data);
export const importMedicaments = (file: File) => { const fd = new FormData(); fd.append('file', file); return api.post('/pharmacie/import', fd, { headers: { 'Content-Type': 'multipart/form-data' } }); };

// Patient merge
export const getPatientDuplicates = () => api.get('/patients/duplicates');
export const mergePatients = (keep_id: number, merge_id: number) => api.post('/patients/merge', { keep_id, merge_id });

// Carte patient — HTML print, opens in new tab
export const printCartePatient = (patientId: number) => authedDownload(`/export/carte/${patientId}`);

// Parcours patient (Kanban de suivi)
export interface ParcoursRow {
  id: number;
  patient_id: number;
  statut: 'triage' | 'consultation' | 'examens' | 'traitement' | 'sortie';
  service_id: number | null;
  medecin_user_id: number | null;
  priorite: string;
  motif: string | null;
  notes: string | null;
  created_by: number | null;
  date_entree: string;
  date_triage: string | null;
  date_consultation: string | null;
  date_examens: string | null;
  date_traitement: string | null;
  date_sortie: string | null;
  created_at: string;
  patient_nom: string | null;
  patient_prenom: string | null;
  patient_telephone: string | null;
  patient_reference: string | null;
  patient_sexe: string | null;
  patient_date_naissance: string | null;
  service_nom: string | null;
  medecin_nom: string | null;
  medecin_prenom: string | null;
  medecin_specialite: string | null;
}
export const getParcours = (params?: { statut?: string; patient_id?: number; medecin_user_id?: number; priorite?: string; page?: number; limit?: number }) =>
  api.get<{ data: ParcoursRow[]; total: number; page: number; limit: number; totalPages: number }>('/parcours', { params });
export const getParcoursStats = () => api.get<Record<string, number>>('/parcours/stats');
export const createParcours = (data: { patient_id: number; service_id?: number; medecin_user_id?: number; priorite?: string; motif?: string; notes?: string }) =>
  api.post<ParcoursRow>('/parcours', data);
export const updateParcoursStatut = (id: number, statut: string, extra?: { notes?: string; medecin_user_id?: number; service_id?: number }) =>
  api.patch<ParcoursRow>(`/parcours/${id}/statut`, { statut, ...extra });
export const updateParcours = (id: number, data: { service_id?: number; medecin_user_id?: number; priorite?: string; motif?: string; notes?: string }) =>
  api.put<ParcoursRow>(`/parcours/${id}`, data);
export const deleteParcours = (id: number) => api.delete(`/parcours/${id}`);

// Consultation statut update
export const updateConsultationStatut = (id: number, statut: string) =>
  api.patch(`/consultations/${id}/statut`, { statut });
