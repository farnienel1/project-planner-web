/** A new project or small work starts blank (the required fields are the rulebook's `jobFormRequiredProgress`). */
export function emptyProjectCreateIdentity(): { jobNumber: string; siteName: string } {
  return { jobNumber: '', siteName: '' }
}
