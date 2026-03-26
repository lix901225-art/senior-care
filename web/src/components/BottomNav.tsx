import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { User } from '../types';

interface Props {
  user?: User;
}

const leftNavItems = [
  { path: '/',       icon: '🏡', key: 'nav.home' },
  { path: '/nearby', icon: '📍', key: 'nav.nearby' },
];

const rightNavItems = [
  { path: '/recommended', icon: '✨', key: 'nav.recommended' },
  { path: '/profile',     icon: '👤', key: 'nav.profile' },
];

export default function BottomNav({ user }: Props) {
  const location = useLocation();
  const navigate = useNavigate();
  const { t, i18n } = useTranslation();
  const isZh = i18n.language === 'zh' || i18n.language === 'yue';
  const [showEmergency, setShowEmergency] = useState(false);

  const handleGoHome = () => {
    if (!user?.homeLatitude || !user?.homeLongitude) {
      navigate('/profile');
      return;
    }
    navigate('/navigate/home');
  };

  const renderNavItem = (item: { path: string; icon: string; key: string }) => {
    const isActive = item.path === '/'
      ? location.pathname === '/'
      : location.pathname.startsWith(item.path);
    return (
      <button
        key={item.path}
        onClick={() => navigate(item.path)}
        className={`flex-1 flex flex-col items-center justify-center gap-1 transition-all relative ${
          isActive ? 'text-emerald-600' : 'text-gray-400'
        }`}
      >
        {isActive && (
          <span
            className="absolute top-0 left-1/2 -translate-x-1/2"
            style={{
              width: 28,
              height: 3,
              background: 'linear-gradient(90deg, #047857, #10b981)',
              borderRadius: '0 0 4px 4px',
            }}
          />
        )}
        <span className={`text-[26px] leading-none transition-transform ${isActive ? 'scale-110' : 'scale-100'}`}>{item.icon}</span>
        <span className={`text-[13px] leading-none font-bold ${isActive ? 'text-emerald-600' : 'text-gray-400 font-medium'}`}>
          {t(item.key)}
        </span>
      </button>
    );
  };

  return (
    <>
      <nav
        className="fixed bottom-0 left-0 right-0 z-50"
        style={{
          height: 'calc(76px + env(safe-area-inset-bottom, 0px))',
          backdropFilter: 'blur(20px)',
          WebkitBackdropFilter: 'blur(20px)',
          background: 'rgba(255,255,255,0.88)',
          boxShadow: 'var(--shadow-nav)',
        }}
      >
        <div className="max-w-[640px] mx-auto flex h-[76px] items-stretch">
          {/* Left: 首页 + 附近 */}
          {leftNavItems.map(renderNavItem)}

          {/* Center: 回家 FAB */}
          <button
            onClick={handleGoHome}
            className="flex-1 flex flex-col items-center justify-center gap-0.5 relative"
            style={{ paddingBottom: 4 }}
          >
            <div
              className="flex flex-col items-center justify-center gap-0.5 absolute"
              style={{
                bottom: 12,
                width: 60,
                height: 60,
                borderRadius: '50%',
                background: 'linear-gradient(135deg, #047857, #10b981)',
                boxShadow: '0 4px 16px rgba(4,120,87,0.45)',
              }}
            >
              <span className="text-[28px] leading-none">🏠</span>
            </div>
            <span className="text-[13px] font-bold text-emerald-700 leading-none" style={{ marginTop: 44 }}>
              {t('nav.goHome')}
            </span>
          </button>

          {/* Right: 推荐 + 我的 */}
          {rightNavItems.map(renderNavItem)}

          {/* Emergency SOS button */}
          <button
            onClick={() => setShowEmergency(true)}
            className="flex-1 flex flex-col items-center justify-center gap-1"
          >
            <div className="w-[40px] h-[40px] rounded-full flex items-center justify-center" style={{ background: 'linear-gradient(135deg, #dc2626, #ef4444)', boxShadow: '0 3px 12px rgba(220,38,38,0.40)' }}>
              <span className="text-[20px] leading-none">🆘</span>
            </div>
            <span className="text-[13px] font-bold text-red-500 leading-none">
              {t('nav.sos')}
            </span>
          </button>
        </div>
      </nav>

      {/* Emergency modal */}
      {showEmergency && (
        <div
          className="fixed inset-0 bg-black/50 z-[100] flex items-end"
          onClick={() => setShowEmergency(false)}
        >
          <div
            className="bg-white rounded-t-3xl w-full max-w-[640px] mx-auto px-5 pt-5"
            style={{ paddingBottom: 'calc(28px + env(safe-area-inset-bottom, 0px))' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-12 h-1.5 bg-gray-200 rounded-full mx-auto mb-5" />
            <h2 className="text-[26px] font-bold text-center mb-6">
              {isZh ? '🆘 紧急求助' : '🆘 Emergency'}
            </h2>

            {user?.emergencyPhone ? (
              <a
                href={`tel:${user.emergencyPhone}`}
                className="block bg-red-500 text-white text-[22px] font-bold text-center py-5 rounded-2xl mb-3 shadow-md active:bg-red-600"
                style={{ minHeight: 72 }}
              >
                📞 {isZh
                  ? `拨打${user.emergencyName || '家人'}电话`
                  : `Call ${user.emergencyName || 'Family'}`}
              </a>
            ) : (
              <button
                onClick={() => { navigate('/profile'); setShowEmergency(false); }}
                className="w-full bg-gray-100 text-gray-600 text-[18px] font-medium text-center py-5 rounded-2xl mb-3"
                style={{ minHeight: 72 }}
              >
                {isZh ? '⚙️ 先设置紧急联系人' : '⚙️ Set up emergency contact first'}
              </button>
            )}

            <button
              onClick={() => { navigate('/navigate/home'); setShowEmergency(false); }}
              className="w-full bg-emerald-600 text-white text-[22px] font-bold text-center py-5 rounded-2xl mb-3 shadow-md active:bg-emerald-700"
              style={{ minHeight: 72 }}
            >
              🏠 {isZh ? '导航回家' : 'Navigate Home'}
            </button>

            <a
              href="tel:911"
              className="block bg-orange-500 text-white text-[20px] font-bold text-center py-4 rounded-2xl mb-4 shadow-md active:bg-orange-600"
              style={{ minHeight: 64 }}
            >
              🚨 {isZh ? '拨打911（紧急）' : 'Call 911 (Emergency)'}
            </a>

            <button
              onClick={() => setShowEmergency(false)}
              className="w-full text-gray-400 text-[18px] py-3 text-center"
              style={{ minHeight: 52 }}
            >
              {isZh ? '取消' : 'Cancel'}
            </button>
          </div>
        </div>
      )}
    </>
  );
}
