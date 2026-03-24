import { useState, useEffect } from 'react';
import { getVenues, getActivities } from '../lib/api';

export default function Landing() {
  const [venueCount, setVenueCount] = useState(763);
  const [activityCount, setActivityCount] = useState(482);

  useEffect(() => {
    getVenues().then((v) => setVenueCount(v.length)).catch(() => {});
    getActivities({ page: '1', limit: '1' })
      .then((res) => setActivityCount(res.meta.total))
      .catch(() => {});
  }, []);

  return (
    <div className="min-h-screen" style={{ backgroundColor: '#f5f5f0' }}>
      <div className="max-w-[640px] mx-auto px-4">
        {/* Hero */}
        <div className="text-center pt-12 pb-8">
          <div className="w-20 h-20 mx-auto mb-4 rounded-full bg-primary-100 flex items-center justify-center">
            <span className="text-[40px]">🌿</span>
          </div>
          <h1 className="text-[32px] font-bold text-[#1a1a1a] mb-2">
            CareGo <span className="text-primary-600">乐活指南</span>
          </h1>
          <p className="text-[22px] text-[#1a1a1a] font-medium mb-1">让爸妈在加拿大不孤独</p>
          <p className="text-[16px] text-gray-500 mb-6">
            Helping parents live independently in Canada
          </p>

          <div className="flex gap-3 justify-center">
            <a
              href="/login"
              className="bg-primary-600 text-white text-[18px] font-bold px-6 py-3 rounded-2xl active:bg-primary-700"
              style={{ minHeight: 48 }}
            >
              下载使用
            </a>
            <a
              href="#features"
              className="bg-white text-primary-600 border-2 border-primary-600 text-[18px] font-bold px-6 py-3 rounded-2xl active:bg-primary-50"
              style={{ minHeight: 48 }}
            >
              了解更多
            </a>
          </div>
        </div>

        {/* Core Features */}
        <div id="features" className="py-8">
          <h2 className="text-center text-[20px] font-bold text-gray-400 mb-6">— 三大核心功能 —</h2>
          <div className="grid grid-cols-1 gap-4">
            <div className="bg-white rounded-2xl p-6 shadow-sm">
              <div className="flex items-start gap-4">
                <span className="text-[36px]">📍</span>
                <div>
                  <h3 className="text-[20px] font-bold text-[#1a1a1a] mb-1">找活动</h3>
                  <p className="text-[16px] text-gray-500">{activityCount}个社区活动</p>
                  <p className="text-[16px] text-gray-500">大温11个区域</p>
                </div>
              </div>
            </div>

            <div className="bg-white rounded-2xl p-6 shadow-sm">
              <div className="flex items-start gap-4">
                <span className="text-[36px]">🧭</span>
                <div>
                  <h3 className="text-[20px] font-bold text-[#1a1a1a] mb-1">导航出行</h3>
                  <p className="text-[16px] text-gray-500">公交/步行/开车</p>
                  <p className="text-[16px] text-gray-500">全中文指示</p>
                </div>
              </div>
            </div>

            <div className="bg-white rounded-2xl p-6 shadow-sm">
              <div className="flex items-start gap-4">
                <span className="text-[36px]">👨‍👩‍👧</span>
                <div>
                  <h3 className="text-[20px] font-bold text-[#1a1a1a] mb-1">家人安心</h3>
                  <p className="text-[16px] text-gray-500">实时了解父母活动</p>
                  <p className="text-[16px] text-gray-500">安全到达提醒</p>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Stats */}
        <div className="bg-primary-50 rounded-2xl p-6 mb-8">
          <h2 className="text-center text-[20px] font-bold text-gray-400 mb-4">— 数据实力 —</h2>
          <div className="grid grid-cols-3 gap-4 text-center">
            <div>
              <p className="text-[28px] font-bold text-primary-700">{venueCount}</p>
              <p className="text-[14px] text-primary-600">个场馆</p>
            </div>
            <div>
              <p className="text-[28px] font-bold text-primary-700">{activityCount}</p>
              <p className="text-[14px] text-primary-600">个活动</p>
            </div>
            <div>
              <p className="text-[28px] font-bold text-primary-700">8</p>
              <p className="text-[14px] text-primary-600">种语言</p>
            </div>
          </div>
        </div>

        {/* Languages */}
        <div className="bg-white rounded-2xl p-6 shadow-sm mb-8">
          <h2 className="text-center text-[20px] font-bold text-gray-400 mb-4">— 支持语言 —</h2>
          <div className="flex flex-wrap justify-center gap-3">
            {[
              { flag: '🇨🇳', name: '中文' },
              { flag: '🇬🇧', name: 'English' },
              { flag: '🇭🇰', name: '粵語' },
              { flag: '🇮🇳', name: 'Punjabi' },
              { flag: '🇵🇭', name: 'Filipino' },
            ].map((lang) => (
              <span
                key={lang.name}
                className="bg-gray-50 px-4 py-2 rounded-full text-[16px] text-gray-700"
              >
                {lang.flag} {lang.name}
              </span>
            ))}
          </div>
        </div>

        {/* Partners */}
        <div className="bg-white rounded-2xl p-6 shadow-sm mb-8">
          <h2 className="text-center text-[20px] font-bold text-gray-400 mb-4">— 合作伙伴 —</h2>
          <div className="flex flex-wrap justify-center gap-4 text-[16px] text-gray-600 font-medium">
            <span>VPL</span>
            <span>·</span>
            <span>RPL</span>
            <span>·</span>
            <span>SUCCESS</span>
            <span>·</span>
            <span>NVRC</span>
          </div>
        </div>

        {/* Footer */}
        <div className="text-center py-8 border-t border-gray-200">
          <p className="text-[16px] text-gray-500 mb-2">联系我们: info@caregobc.com</p>
          <p className="text-[14px] text-gray-400">&copy; 2026 CareGo</p>
        </div>
      </div>
    </div>
  );
}
