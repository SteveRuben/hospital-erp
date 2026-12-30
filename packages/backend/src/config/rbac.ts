/**
 * Server-side role groups (OWASP A01).
 *
 * The permissions screen (habilitations) only decides which menu entries a
 * role sees; it is not consulted by the API, because its modules are menu
 * entries, not APIs (the lab, billing and pharmacy pages all read
 * /api/patients without holding the "patients" module). These groups are
 * the limits the API itself enforces, whatever the menu shows.
 *
 * super_admin passes every authorize() that admits admin (see middleware/auth.ts).
 */
import type { UserRole } from '../types/index.js';

/** Takings, expenses, cash register, balance sheet, invoices. */
export const FINANCE_READ: UserRole[] = ['admin', 'comptable', 'chef_pole'];
/** Activity and money reports. */
export const REPORTS_READ: UserRole[] = ['admin', 'comptable', 'chef_pole'];
/** Stock movements and direct sales take effect immediately. */
export const STOCK_WRITE: UserRole[] = ['admin', 'pharmacien'];
/** Handing medicine to a patient. */
export const DISPENSE: UserRole[] = ['admin', 'pharmacien', 'infirmier'];
/** Free-text and reminder messages to patients, and their history. */
export const PATIENT_MESSAGE: UserRole[] = ['admin', 'reception', 'medecin', 'infirmier'];
/** "Your results are ready" messages. */
export const LAB_RESULT_MESSAGE: UserRole[] = ['admin', 'laborantin', 'medecin'];
