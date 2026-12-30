/**
 * Facilities: GET /api/facilities returns only the top-level facilities, each
 * carrying its `branches`. The page looked for branches in the flat list
 * (parentId), so every facility said "no branches" and the count was 0.
 * Detail read created_at while Prisma sends createdAt.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

const tree = [{
  id: 1, nom: 'Hôpital Central', code: 'HC', typeFacility: 'hopital', ville: 'Douala', parentId: null, actif: true,
  createdAt: '2026-03-14T00:00:00.000Z',
  branches: [{ id: 2, nom: 'Antenne Bonabéri', typeFacility: 'branche', ville: 'Douala', parentId: 1, actif: true }],
}];

vi.mock('../services/api', () => ({
  getFacilities: vi.fn(async () => ({ data: tree })),
  getFacility: vi.fn(async () => ({ data: { ...tree[0], children: tree[0].branches, parent: null, _count: { users: 3, patients: 40, services: 5 } } })),
  deleteFacility: vi.fn(),
}));
vi.mock('../components/Snackbar', () => ({ useSnackbar: () => ({ showSnackbar: vi.fn() }) }));
vi.mock('../components/ConfirmDialog', () => ({ useConfirm: () => ({ confirm: vi.fn() }) }));

const { default: Facilities } = await import('../pages/Facilities');
const { default: FacilityDetail } = await import('../pages/FacilityDetail');

describe('facilities', () => {
  it('lists the branches the API nests under each facility', async () => {
    render(<MemoryRouter><Facilities /></MemoryRouter>);
    expect(await screen.findByText('Antenne Bonabéri')).toBeTruthy();
    expect(screen.getByTestId('count-branches').textContent).toBe('1');
  });

  it('detail shows the creation date from createdAt', async () => {
    render(<MemoryRouter initialEntries={['/app/etablissements/1']}><Routes><Route path="/app/etablissements/:id" element={<FacilityDetail />} /></Routes></MemoryRouter>);
    await screen.findAllByText('Hôpital Central');
    expect(screen.getByTestId('created-at').textContent).toMatch(/2026/);
  });
});
