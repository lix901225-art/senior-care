import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';

export default function NotFound() {
  const { t } = useTranslation();
  const navigate = useNavigate();

  return (
    <div className="min-h-screen flex items-center justify-center" style={{ backgroundColor: '#f5f5f0' }}>
      <div className="text-center px-4">
        <div className="text-[80px] mb-4">🔍</div>
        <h1 className="text-[28px] font-bold text-[#1a1a1a] mb-2">
          {t('notFound.title', '找不到页面')}
        </h1>
        <p className="text-[18px] text-gray-500 mb-8">
          {t('notFound.subtitle', 'Page Not Found')}
        </p>
        <button
          onClick={() => navigate('/')}
          className="bg-primary-600 text-white text-[18px] font-bold px-8 py-4 rounded-2xl active:bg-primary-700"
          style={{ minHeight: 52 }}
        >
          {t('notFound.goHome', '回到首页')}
        </button>
      </div>
    </div>
  );
}
