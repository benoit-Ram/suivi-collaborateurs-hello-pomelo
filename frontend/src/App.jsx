import React, { lazy, Suspense } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './services/AuthContext';
import { DataProvider } from './services/DataContext';
import { Toast } from './components/UI';
import { useData } from './services/DataContext';
import AdminLayout from './pages/admin/AdminLayout';
import CollabLayout from './pages/collab/CollabLayout';
import LoginPage from './pages/LoginPage';

const Dashboard = lazy(() => import('./pages/admin/Dashboard'));
const Collaborateurs = lazy(() => import('./pages/admin/Collaborateurs'));
const CollabProfile = lazy(() => import('./pages/admin/CollabProfile'));
const Objectifs = lazy(() => import('./pages/admin/Objectifs'));
const Absences = lazy(() => import('./pages/admin/Absences'));
const Missions = lazy(() => import('./pages/admin/Missions'));
const MissionDetail = lazy(() => import('./pages/admin/MissionDetail'));
const StaffingRequests = lazy(() => import('./pages/admin/StaffingRequests'));
const Staffing = lazy(() => import('./pages/admin/Staffing'));
const Rapport = lazy(() => import('./pages/admin/Rapport'));
const Settings = lazy(() => import('./pages/admin/Settings'));
const Annonces = lazy(() => import('./pages/admin/Annonces'));
const CollabAccueil = lazy(() => import('./pages/collab/CollabAccueil'));
const MyBu = lazy(() => import('./pages/collab/MyBu'));

function LoadingScreen() {
  return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--offwhite)' }}>
      <div style={{ textAlign: 'center' }}>
        <div style={{ width: 40, height: 40, border: '3px solid #E2E1E1', borderTopColor: '#D9306B', borderRadius: '50%', animation: 'spin 0.8s linear infinite', margin: '0 auto 16px' }} />
        <div style={{ color: '#111821', fontSize: '0.9rem', fontWeight: 700 }}>Chargement...</div>
      </div>
    </div>
  );
}

function RequireAuth({ children }) {
  const { isAuthenticated, loading } = useAuth();
  if (loading) return <LoadingScreen />;
  if (!isAuthenticated) return <Navigate to="/" replace />;
  return children;
}

function RequireAdmin({ children }) {
  const { isAuthenticated, isAdmin, loading } = useAuth();
  if (loading) return <LoadingScreen />;
  if (!isAuthenticated) return <Navigate to="/" replace />;
  if (!isAdmin) return <Navigate to="/collab" replace />;
  return children;
}

function AppContent() {
  const { toast } = useData();
  return (
    <>
      <Suspense fallback={<LoadingScreen />}>
        <Routes>
          <Route path="/" element={<LoginPage />} />
          <Route path="/admin" element={<RequireAdmin><AdminLayout /></RequireAdmin>}>
            <Route index element={<Dashboard />} />
            <Route path="collaborateurs" element={<Collaborateurs />} />
            <Route path="collaborateurs/:id" element={<CollabProfile />} />
            <Route path="organigramme" element={<Navigate to="/admin/collaborateurs?view=orga" replace />} />
            <Route path="objectifs" element={<Objectifs />} />
            <Route path="absences" element={<Absences />} />
            <Route path="missions" element={<Missions />} />
            <Route path="missions/:id" element={<MissionDetail />} />
            <Route path="projets" element={<Navigate to="/admin/missions" replace />} />
            <Route path="projets/:id" element={<Navigate to="/admin/missions" replace />} />
            <Route path="staffing" element={<Staffing />} />
            <Route path="staffing-requests" element={<StaffingRequests />} />
            <Route path="rapport" element={<Rapport />} />
            <Route path="settings" element={<Settings />} />
            <Route path="annonces" element={<Annonces />} />
          </Route>
          <Route path="/collab" element={<RequireAuth><CollabLayout /></RequireAuth>}>
            <Route index element={<CollabAccueil />} />
            <Route path="rapport" element={<Rapport />} />
            <Route path="ma-bu" element={<MyBu />} />
          </Route>
          <Route path="*" element={<Navigate to="/" />} />
        </Routes>
      </Suspense>
      <Toast message={toast} />
    </>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <DataProvider>
        <AppContent />
      </DataProvider>
    </AuthProvider>
  );
}
