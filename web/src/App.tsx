import { useEffect } from 'react';
import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from './hooks/useAuth';
import BottomNav from './components/BottomNav';
import ErrorBoundary from './components/ErrorBoundary';
import Login from './pages/Login';
import Home from './pages/Home';
import Activities from './pages/Activities';
import ActivityDetail from './pages/ActivityDetail';
import CreateActivity from './pages/CreateActivity';
import Nearby from './pages/Nearby';
import Recommended from './pages/Recommended';
import Entertainment from './pages/Entertainment';
import Profile from './pages/Profile';
import ChatRoom from './pages/ChatRoom';
import Family from './pages/Family';
import Sudoku from './pages/games/Sudoku';
import Crossword from './pages/games/Crossword';
import Solitaire from './pages/games/Solitaire';
import Benefits from './pages/Benefits';
import Partners from './pages/Partners';
import Landing from './pages/Landing';
import Admin from './pages/Admin';
import LiveNavigate from './pages/Navigate';
import NotFound from './pages/NotFound';
import InstallPrompt from './components/InstallPrompt';

export default function App() {
  const { user, isLoggedIn, loading, login, logout, setUser } = useAuth();
  const location = useLocation();
  const { i18n } = useTranslation();

  // Sync user's stored language preference to i18n on load
  useEffect(() => {
    if (user?.language && user.language !== i18n.language) {
      i18n.changeLanguage(user.language);
    }
  }, [user?.language]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ backgroundColor: '#f5f5f0' }}>
        <div className="text-[18px] text-gray-400 animate-pulse">CareGo</div>
      </div>
    );
  }

  if (!isLoggedIn) {
    return (
      <ErrorBoundary>
        <Routes>
          <Route path="/login" element={<Login onLogin={login} />} />
          <Route path="/landing" element={<Landing />} />
          <Route path="/for-partners" element={<Partners />} />
          <Route path="/admin" element={<Admin />} />
          <Route path="*" element={<Navigate to="/login" replace />} />
        </Routes>
      </ErrorBoundary>
    );
  }

  // ActivityDetail and game pages have their own layout, no BottomNav
  const hideBottomNav =
    (location.pathname.startsWith('/activities/') &&
      location.pathname !== '/activities' &&
      location.pathname !== '/activities/create') ||
    location.pathname.startsWith('/navigate/') ||
    location.pathname.startsWith('/games/') ||
    location.pathname.startsWith('/chat/') ||
    location.pathname === '/for-partners' ||
    location.pathname === '/landing' ||
    location.pathname === '/admin';

  return (
    <ErrorBoundary>
      <Routes>
        <Route path="/" element={<Home user={user!} onUserUpdate={setUser} />} />
        <Route path="/nearby" element={<Nearby user={user!} />} />
        <Route path="/recommended" element={<Recommended user={user!} />} />
        <Route path="/activities" element={<Activities user={user!} />} />
        <Route path="/activities/create" element={<CreateActivity user={user!} />} />
        <Route path="/activities/:id" element={<ActivityDetail user={user!} />} />
        <Route path="/navigate/:id" element={<LiveNavigate user={user!} />} />
        <Route path="/entertainment" element={<Entertainment />} />
        <Route path="/chat/:room" element={<ChatRoom />} />
        <Route path="/family" element={<Family />} />
        <Route path="/benefits" element={<Benefits />} />
        <Route path="/for-partners" element={<Partners />} />
        <Route path="/landing" element={<Landing />} />
        <Route path="/admin" element={<Admin />} />
        <Route path="/games/sudoku" element={<Sudoku />} />
        <Route path="/games/crossword" element={<Crossword />} />
        <Route path="/games/solitaire" element={<Solitaire />} />
        <Route path="/profile" element={<Profile user={user!} onUserUpdate={setUser} onLogout={logout} />} />
        <Route path="/login" element={<Navigate to="/" replace />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
      {!hideBottomNav && <BottomNav user={user || undefined} />}
      <InstallPrompt />
    </ErrorBoundary>
  );
}
