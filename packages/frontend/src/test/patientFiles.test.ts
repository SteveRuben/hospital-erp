import { describe, it, expect, vi, beforeEach } from 'vitest';

const get = vi.fn();
vi.mock('../services/api', () => ({ default: { get: (...a: unknown[]) => get(...a) } }));
const { imageFilePath, labFilePath, openPatientFile } = await import('../lib/patientFiles');

describe('patient file paths', () => {
  it('go through the checked API routes, never /uploads', () => {
    expect(imageFilePath(11)).toBe('/imagerie/11/contenu');
    expect(labFilePath(31, 21)).toBe('/laboratoire/31/fichiers/21/contenu');
  });
});

describe('openPatientFile', () => {
  beforeEach(() => { get.mockReset(); });

  it('fetches the file with the session (blob) and shows it in a tab opened at click time', async () => {
    get.mockResolvedValue({ data: new Blob(['PDF!'], { type: 'application/pdf' }) });
    const tab = { location: { href: '' }, close: vi.fn(), opener: {} as unknown };
    vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window);
    URL.createObjectURL = vi.fn(() => 'blob:file-1');
    URL.revokeObjectURL = vi.fn();
    await openPatientFile('/laboratoire/31/fichiers/21/contenu');
    expect(window.open).toHaveBeenCalledWith('', '_blank');
    expect(get).toHaveBeenCalledWith('/laboratoire/31/fichiers/21/contenu', { responseType: 'blob' });
    expect(tab.opener).toBeNull();
    expect(tab.location.href).toBe('blob:file-1');
  });

  it('closes the empty tab and rethrows when the server refuses', async () => {
    get.mockRejectedValue(new Error('403'));
    const tab = { location: { href: '' }, close: vi.fn(), opener: null };
    vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window);
    await expect(openPatientFile('/imagerie/11/contenu')).rejects.toThrow('403');
    expect(tab.close).toHaveBeenCalled();
  });
});
