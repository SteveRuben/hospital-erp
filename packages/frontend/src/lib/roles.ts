/** User roles (users.role). Labels: i18n `roles.<role>`, descriptions `roles.<role>.desc`. */
export const ROLES = ['admin', 'medecin', 'comptable', 'laborantin', 'reception', 'pharmacien', 'infirmier', 'chef_pole', 'super_admin'] as const;
export type Role = typeof ROLES[number];

export const ROLE_TAG: Record<string, string> = {
  admin: 'tag-red', super_admin: 'tag-red', medecin: 'tag-blue', chef_pole: 'tag-blue', comptable: 'tag-green',
  laborantin: 'tag-purple', reception: 'tag-orange', pharmacien: 'tag-teal', infirmier: 'tag-cyan',
};

/** Only a super_admin may grant super_admin (the API refuses it otherwise). */
export const assignableRoles = (callerRole?: string) => ROLES.filter(r => r !== 'super_admin' || callerRole === 'super_admin');
