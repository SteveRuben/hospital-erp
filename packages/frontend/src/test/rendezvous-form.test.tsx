/**
 * Booking an appointment from a patient record: PatientDetail's "RDV"
 * button opens /app/rendezvous/nouveau?patient_id=N and the form must
 * arrive with that patient chosen, as the consultation form does.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

const createRendezVous = vi.fn(async (_p: unknown) => ({ data: { id: 1 } }));
vi.mock('../services/api', () => ({
  createRendezVous: (p: unknown) => createRendezVous(p),
  getMedecins: async () => ({ data: [{ id: 2, nom: 'Martin', prenom: 'Jean' }] }),
  getServices: async () => ({ data: [] }),
  getMedecinCreneaux: async () => ({ data: { creneaux: [] } }),
  searchPatientsForOrdering: async () => ({ data: [] }),
  getPatient: async (id: number) => ({ data: { id, nom: 'Mbarga-Essomba', prenom: 'Jean-Baptiste' } }),
}));
vi.mock('../components/Snackbar', () => ({ useSnackbar: () => ({ showSnackbar: vi.fn() }) }));

import RendezVousForm from '../pages/RendezVousForm';

describe('appointment form', () => {
  it('opens with the patient from ?patient_id already chosen', async () => {
    render(
      <MemoryRouter initialEntries={['/app/rendezvous/nouveau?patient_id=14']}>
        <Routes><Route path="/app/rendezvous/nouveau" element={<RendezVousForm />} /></Routes>
      </MemoryRouter>,
    );
    await waitFor(() => expect(screen.getByDisplayValue('Jean-Baptiste Mbarga-Essomba')).toBeInTheDocument());
    expect(screen.getByText(/#14/)).toBeInTheDocument();
  });
});
