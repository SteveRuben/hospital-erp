export interface AssuranceFormState { nom: string; code: string; contact: string; taux_defaut: string; actif: boolean }

/** Body for POST/PUT /payments/assurances. The API clears a field only when
 *  it receives null, so an emptied code/contact is sent as null on edit. A
 *  0 % rate is kept (it used to fall back to 70 % through `|| 70`). */
export function assurancePayload(form: AssuranceFormState, isEdit: boolean) {
  const rate = form.taux_defaut.trim() === '' ? 70 : Number(form.taux_defaut);
  const body = {
    nom: form.nom.trim(),
    code: form.code.trim() || (isEdit ? null : undefined),
    contact: form.contact.trim() || (isEdit ? null : undefined),
    taux_defaut: Number.isFinite(rate) ? rate : 70,
  };
  return isEdit ? { ...body, actif: form.actif } : body;
}
