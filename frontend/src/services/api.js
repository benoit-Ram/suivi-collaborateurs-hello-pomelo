const API = '/api';
const TOKEN_KEY = 'hp_auth_token';

function getToken() {
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

async function request(path, options = {}) {
  const token = getToken();
  const headers = { 'Content-Type': 'application/json', ...options.headers };
  if (token) headers['Authorization'] = `Bearer ${token}`;

  const res = await fetch(`${API}${path}`, {
    ...options,
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });

  if (res.status === 401) {
    // Token expired or invalid — clear session and redirect via AuthContext.
    // Only flag the "session expired" notice if we actually HAD a token (otherwise
    // any anonymous visit to / would show the banner without reason).
    const hadToken = !!token;
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem('hp_auth_session');
    if (hadToken) sessionStorage.setItem('hp_auth_expired_notice', '1');
    // Dispatch event so AuthContext can handle the redirect
    window.dispatchEvent(new Event('auth-expired'));
    throw new Error('Session expirée, reconnectez-vous');
  }

  if (!res.ok) {
    const err = await res.json().catch(() => ({ message: res.statusText }));
    // Attache le status HTTP à l'erreur pour que les callers puissent distinguer
    // 401 (vraie expiration) d'une erreur réseau (à ne pas traiter comme logout).
    const e = new Error(err.message || 'Erreur API');
    e.status = res.status;
    throw e;
  }
  return res.json();
}

export const api = {
  // Auth
  login: (credential) => request('/auth/login', { method: 'POST', body: { credential } }),

  // Collaborateurs
  getCollaborateurs: () => request('/collaborateurs'),
  getCollaborateur: (id) => request(`/collaborateurs/${id}`),
  createCollaborateur: (data) => request('/collaborateurs', { method: 'POST', body: data }),
  updateCollaborateur: (id, data) => request(`/collaborateurs/${id}`, { method: 'PUT', body: data }),
  deleteCollaborateur: (id) => request(`/collaborateurs/${id}`, { method: 'DELETE' }),
  getArchivedCollaborateurs: () => request('/collaborateurs/archived'),

  // Objectifs
  getObjectifs: (filters) => request('/objectifs?' + new URLSearchParams(filters || {})),
  createObjectif: (data) => request('/objectifs', { method: 'POST', body: data }),
  updateObjectif: (id, data) => request(`/objectifs/${id}`, { method: 'PUT', body: data }),
  deleteObjectif: (id) => request(`/objectifs/${id}`, { method: 'DELETE' }),

  // Absences
  getAbsences: (filters) => request('/absences?' + new URLSearchParams(filters || {})),
  createAbsence: (data) => request('/absences', { method: 'POST', body: data }),
  updateAbsence: (id, data) => request(`/absences/${id}`, { method: 'PUT', body: data }),
  deleteAbsence: (id) => request(`/absences/${id}`, { method: 'DELETE' }),

  // Settings
  getSettings: () => request('/settings'),
  updateSetting: (id, data) => request(`/settings/${id}`, { method: 'PUT', body: data }),
  upsertSetting: (key, value) => request('/settings/upsert', { method: 'POST', body: { key, value } }),

  // Clients
  getClients: () => request('/clients'),
  getClient: (id) => request(`/clients/${id}`),
  createClient: (data) => request('/clients', { method: 'POST', body: data }),
  updateClient: (id, data) => request(`/clients/${id}`, { method: 'PUT', body: data }),
  deleteClient: (id) => request(`/clients/${id}`, { method: 'DELETE' }),
  listClientResponsables: (id) => request(`/clients/${id}/responsables`),
  addClientResponsable: (id, collaborateurId) => request(`/clients/${id}/responsables`, { method: 'POST', body: { collaborateur_id: collaborateurId } }),
  removeClientResponsable: (id, pairingId) => request(`/clients/${id}/responsables/${pairingId}`, { method: 'DELETE' }),
  getRapportScope: (forCollab) => request('/projets/scope' + (forCollab ? `?for_collab=${forCollab}` : '')),
  autoAssignOwners: (apply = false) => request('/projets/auto-assign-owners', { method: 'POST', body: { apply } }),
  getMyBu: (year, forCollab) => {
    const p = new URLSearchParams();
    if (year) p.set('year', year);
    if (forCollab) p.set('for_collab', forCollab);
    const qs = p.toString();
    return request('/referentiels/business-units/mine' + (qs ? `?${qs}` : ''));
  },

  // Missions
  getMissions: (filters) => request('/missions?' + new URLSearchParams(filters || {})),
  getMission: (id) => request(`/missions/${id}`),
  createMission: (data) => request('/missions', { method: 'POST', body: data }),
  updateMission: (id, data) => request(`/missions/${id}`, { method: 'PUT', body: data }),
  deleteMission: (id) => request(`/missions/${id}`, { method: 'DELETE' }),

  // Assignments
  getAssignments: (filters) => request('/assignments?' + new URLSearchParams(filters || {})),
  createAssignment: (data) => request('/assignments', { method: 'POST', body: data }),
  updateAssignment: (id, data) => request(`/assignments/${id}`, { method: 'PUT', body: data }),
  deleteAssignment: (id) => request(`/assignments/${id}`, { method: 'DELETE' }),

  // Time Entries
  getTimeEntries: (filters) => request('/time-entries?' + new URLSearchParams(filters || {})),
  createTimeEntry: (data) => request('/time-entries', { method: 'POST', body: data }),
  updateTimeEntry: (id, data) => request(`/time-entries/${id}`, { method: 'PUT', body: data }),
  validateTimeEntry: (id) => request(`/time-entries/${id}/validate`, { method: 'PUT' }),

  // Objectif Requests
  getObjectifRequests: (filters) => request('/objectif-requests?' + new URLSearchParams(filters || {})),
  createObjectifRequest: (data) => request('/objectif-requests', { method: 'POST', body: data }),
  approveObjectifRequest: (id) => request(`/objectif-requests/${id}/approve`, { method: 'PUT' }),
  refuseObjectifRequest: (id, motif) => request(`/objectif-requests/${id}/refuse`, { method: 'PUT', body: { motif_refus: motif } }),

  // Staffing Requests
  getStaffingRequests: (filters) => request('/staffing-requests?' + new URLSearchParams(filters || {})),
  createStaffingRequest: (data) => request('/staffing-requests', { method: 'POST', body: data }),
  approveStaffingRequest: (id) => request(`/staffing-requests/${id}/approve`, { method: 'PUT' }),
  refuseStaffingRequest: (id, motif) => request(`/staffing-requests/${id}/refuse`, { method: 'PUT', body: { motif_refus: motif } }),

  // Activity Log
  getActivityLog: (limit) => request(`/activity-log?limit=${limit || 50}`),
  logActivity: (action, auteur, cible, details) => request('/activity-log', { method: 'POST', body: { action, auteur, cible, details } }).catch(e => console.warn('logActivity failed:', e.message)),

  // Napta staffing
  naptaImport: (filename, csv_text, uploaded_by, notes) => request('/napta/imports', { method: 'POST', body: { filename, csv_text, uploaded_by, notes } }),
  naptaListImports: () => request('/napta/imports'),
  naptaMaterialize: (year, dryRun = false) => request('/napta/materialize', { method: 'POST', body: { year, dry_run: dryRun } }),
  naptaSyntheticAssignments: (year) => request(`/napta/synthetic-assignments?year=${year}`),
  naptaDeleteImport: (id) => request(`/napta/imports/${id}`, { method: 'DELETE' }),
  naptaGetStaffing: (collabId, year) => request(`/napta/staffing?collab_id=${collabId}&year=${year}`),
  naptaGetCollabs: (year) => request(`/napta/collabs?year=${year}`),
  naptaGetYears: () => request('/napta/years'),
  naptaGetProjects: (year) => request(`/napta/projects?year=${year}`),
  naptaUpdateStaffingRow: (id, patch) => request(`/napta/staffing/${id}`, { method: 'PATCH', body: patch }),
  naptaDeleteStaffingRow: (id) => request(`/napta/staffing/${id}`, { method: 'DELETE' }),
  naptaListEvaluations: ({ collab_id, evaluator_id, year } = {}) => {
    const p = new URLSearchParams();
    if (collab_id) p.set('collab_id', collab_id);
    if (evaluator_id) p.set('evaluator_id', evaluator_id);
    if (year) p.set('year', String(year));
    return request(`/napta/evaluations?${p.toString()}`);
  },
  naptaUpdateEvaluation: (id, patch) => request(`/napta/evaluations/${id}`, { method: 'PATCH', body: patch }),
  naptaGenerateEvaluations: (year) => request(`/napta/evaluations/generate?year=${year}`, { method: 'POST' }),
  naptaListBuDirectors: () => request('/napta/bu-directors'),
  naptaListBusinessUnits: () => request('/napta/business-units'),
  naptaUpsertBuDirector: (business_unit, director_id) => request('/napta/bu-directors', { method: 'POST', body: { business_unit, director_id } }),
  naptaDeleteBuDirector: (bu) => request(`/napta/bu-directors/${encodeURIComponent(bu)}`, { method: 'DELETE' }),
  naptaListProjectManagers: () => request('/napta/project-managers'),
  naptaUpsertProjectManager: (project_name, manager_id, updated_by) => request('/napta/project-managers', { method: 'POST', body: { project_name, manager_id, updated_by } }),
  naptaDeleteProjectManager: (name) => request(`/napta/project-managers/${encodeURIComponent(name)}`, { method: 'DELETE' }),

  // ── Référentiels Phase 1 ─────────────────────────────────────
  listBureaux: () => request('/referentiels/bureaux'),
  createBureau: (dto) => request('/referentiels/bureaux', { method: 'POST', body: dto }),
  updateBureau: (id, dto) => request(`/referentiels/bureaux/${id}`, { method: 'PATCH', body: dto }),
  deleteBureau: (id) => request(`/referentiels/bureaux/${id}`, { method: 'DELETE' }),

  listCategories: () => request('/referentiels/categories'),
  createCategorie: (dto) => request('/referentiels/categories', { method: 'POST', body: dto }),
  updateCategorie: (id, dto) => request(`/referentiels/categories/${id}`, { method: 'PATCH', body: dto }),
  deleteCategorie: (id) => request(`/referentiels/categories/${id}`, { method: 'DELETE' }),

  listBusinessUnits: () => request('/referentiels/business-units'),
  createBusinessUnit: (dto) => request('/referentiels/business-units', { method: 'POST', body: dto }),
  updateBusinessUnit: (id, dto) => request(`/referentiels/business-units/${id}`, { method: 'PATCH', body: dto }),
  deleteBusinessUnit: (id) => request(`/referentiels/business-units/${id}`, { method: 'DELETE' }),

  // ── Projets Phase 2 ──────────────────────────────────────────
  listProjets: (filters = {}) => {
    const p = new URLSearchParams();
    Object.entries(filters).forEach(([k, v]) => { if (v) p.set(k, v); });
    const qs = p.toString();
    return request(`/projets${qs ? '?' + qs : ''}`);
  },
  getProjet: (id) => request(`/projets/${id}`),
  createProjet: (dto) => request('/projets', { method: 'POST', body: dto }),
  updateProjet: (id, dto) => request(`/projets/${id}`, { method: 'PATCH', body: dto }),
  deleteProjet: (id) => request(`/projets/${id}`, { method: 'DELETE' }),
  mesProjets: () => request('/projets/mine'),

  listProprietaires: (missionId) => request(`/projets/${missionId}/proprietaires`),
  addProprietaire: (missionId, dto) => request(`/projets/${missionId}/proprietaires`, { method: 'POST', body: dto }),
  setPrimaryProprietaire: (missionId, pairingId) => request(`/projets/${missionId}/proprietaires/${pairingId}/primary`, { method: 'PATCH' }),
  removeProprietaire: (missionId, pairingId) => request(`/projets/${missionId}/proprietaires/${pairingId}`, { method: 'DELETE' }),

  listPostes: (missionId) => request(`/projets/${missionId}/postes`),
  addPoste: (missionId, dto) => request(`/projets/${missionId}/postes`, { method: 'POST', body: dto }),
  updatePoste: (missionId, posteId, dto) => request(`/projets/${missionId}/postes/${posteId}`, { method: 'PATCH', body: dto }),
  removePoste: (missionId, posteId) => request(`/projets/${missionId}/postes/${posteId}`, { method: 'DELETE' }),
};
