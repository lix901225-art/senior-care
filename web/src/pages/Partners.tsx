import { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { getVenues } from '../lib/api';

export default function Partners() {
  const { t } = useTranslation();
  const [venueCount, setVenueCount] = useState(0);

  useEffect(() => {
    getVenues().then((v) => setVenueCount(v.length)).catch(() => {});
  }, []);

  return (
    <div className="min-h-screen" style={{ backgroundColor: '#f5f5f0' }}>
      <div className="max-w-[640px] mx-auto px-4 py-8">
        {/* Header */}
        <div className="text-center mb-8">
          <div className="w-20 h-20 mx-auto mb-4 rounded-full bg-primary-100 flex items-center justify-center">
            <span className="text-[40px]">🤝</span>
          </div>
          <h1 className="text-[28px] font-bold text-[#1a1a1a] mb-2">{t('partners.title')}</h1>
          <p className="text-[18px] text-gray-500">{t('partners.subtitle')}</p>
        </div>

        {/* Benefits */}
        <div className="space-y-4 mb-8">
          {[
            { emoji: '📢', text: t('partners.benefit1') },
            { emoji: '👥', text: t('partners.benefit2') },
            { emoji: '🌐', text: t('partners.benefit3') },
            { emoji: '📊', text: t('partners.benefit4') },
          ].map((b, i) => (
            <div key={i} className="bg-white rounded-2xl p-5 shadow-sm flex items-center gap-4">
              <span className="text-[32px]">{b.emoji}</span>
              <p className="text-[18px] text-[#1a1a1a]">{b.text}</p>
            </div>
          ))}
        </div>

        {/* Stats */}
        <div className="bg-primary-50 rounded-2xl p-6 text-center mb-8">
          <p className="text-[16px] text-primary-600 mb-1">{t('partners.currentPartners')}</p>
          <p className="text-[36px] font-bold text-primary-700">{venueCount}</p>
          <p className="text-[16px] text-primary-600">{t('partners.partnerCount', { count: venueCount })}</p>
        </div>

        {/* CTA */}
        <div className="bg-white rounded-2xl p-6 shadow-sm text-center">
          <h3 className="text-[22px] font-bold text-[#1a1a1a] mb-4">{t('partners.cta')}</h3>
          <a
            href="mailto:partners@caregobc.com"
            className="inline-block bg-primary-600 text-white text-[20px] font-bold px-8 py-4 rounded-2xl active:bg-primary-700"
            style={{ minHeight: 56 }}
          >
            ✉️ {t('partners.email')}
          </a>
        </div>
      </div>
    </div>
  );
}
