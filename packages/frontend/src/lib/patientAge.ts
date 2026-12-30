/** Age in whole years. Patient rows come from Prisma in camelCase
 *  (dateNaissance, ageEstime) on some routes and snake_case on others:
 *  read both (the search page read only snake_case, so its Age column was
 *  always empty). */
export function patientAge(
  p: { dateNaissance?: string | null; date_naissance?: string | null; ageEstime?: number | null; age_estime?: number | null },
  now: Date = new Date(),
): number | null {
  const dob = p.dateNaissance ?? p.date_naissance;
  if (dob) {
    const d = new Date(dob);
    if (!Number.isNaN(d.getTime())) {
      let age = now.getFullYear() - d.getFullYear();
      const beforeBirthday = now.getMonth() < d.getMonth() || (now.getMonth() === d.getMonth() && now.getDate() < d.getDate());
      if (beforeBirthday) age -= 1;
      return age;
    }
  }
  return p.ageEstime ?? p.age_estime ?? null;
}
