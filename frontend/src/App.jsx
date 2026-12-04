import React from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './services/AuthContext';
import { DataProvider } from './services/DataContext';
import { Toast } from './components/UI';
import { useData } from './services/DataContext';
import AdminLayout from './pages/admin/AdminLayout';
import Dashboard from './pages/admin/Dashboard';
import Collaborateurs from './pages/admin/Collaborateurs';
import CollabProfile from './pages/admin/CollabProfile';
import Objectifs from './pages/admin/Objectifs';
import Organigramme from './pages/admin/Organigramme';
import Absences from './pages/admin/Absences';
import Missions from './pages/admin/Missions';
import MissionDetail from './pages/admin/MissionDetail';
import StaffingRequests from './pages/admin/StaffingRequests';
import Staffing from './pages/admin/Staffing';
import Rapport from './pages/admin/Rapport';
import Settings from './pages/admin/Settings';
import Annonces from './pages/admin/Annonces';
import CollabLayout from './pages/collab/CollabLayout';
import CollabAccueil from './pages/collab/CollabAccueil';
import MyBu from './pages/collab/MyBu';
import LoginPage from './pages/LoginPage';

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
      <Routes>
        <Route path="/" element={<LoginPage />} />
        <Route path="/admin" element={<RequireAdmin><AdminLayout /></RequireAdmin>}>
          <Route index element={<Dashboard />} />
          <Route path="collaborateurs" element={<Collaborateurs />} />
          <Route path="collaborateurs/:id" element={<CollabProfile />} />
          <Route path="organigramme" element={<Organigramme />} />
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
