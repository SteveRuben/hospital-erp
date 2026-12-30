import { useEffect, useState } from 'react';
import api from '../services/api';

/**
 * Patient files (imaging, lab attachments) are no longer public under
 * /uploads: the API serves them only to users who may see the patient, so
 * they are fetched with the session and shown from a blob URL.
 */
export const imageFilePath = (imageId: number) => `/imagerie/${imageId}/contenu`;
export const labFilePath = (examenId: number, fichierId: number) => `/laboratoire/${examenId}/fichiers/${fichierId}/contenu`;

async function fetchBlobUrl(apiPath: string): Promise<string> {
  const { data } = await api.get(apiPath, { responseType: 'blob' });
  return URL.createObjectURL(data as Blob);
}

/** Opens the file in a new tab. The tab is opened at click time so popup
 *  blockers allow it, then pointed at the file once it has downloaded. */
export async function openPatientFile(apiPath: string): Promise<void> {
  const tab = window.open('', '_blank');
  try {
    const url = await fetchBlobUrl(apiPath);
    if (tab) {
      tab.opener = null;
      tab.location.href = url;
    } else {
      window.location.assign(url);
    }
    // Long enough for the tab to load it; the tab keeps its own copy.
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  } catch (err) {
    tab?.close();
    throw err;
  }
}

/** Blob URL of a patient file for an <img>, revoked when no longer shown. */
export function usePatientFileUrl(apiPath: string | null): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!apiPath) { setUrl(null); return; }
    let objectUrl: string | null = null;
    let cancelled = false;
    fetchBlobUrl(apiPath)
      .then(u => { if (cancelled) URL.revokeObjectURL(u); else { objectUrl = u; setUrl(u); } })
      .catch(() => { if (!cancelled) setUrl(null); });
    return () => { cancelled = true; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [apiPath]);
  return url;
}
