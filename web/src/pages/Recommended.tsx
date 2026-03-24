import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { User, Activity } from '../types';
import { getRecommended } from '../lib/api';

interface Props {
  user: User;
}

const CATEGORY_COLORS: Record<string, { bg: string; emoji: string }> = {
  tai_chi:   { bg: 'from-teal-400 to-cyan-500',    emoji: '🧘' },
  dance:     { bg: 'from-pink-400 to-rose-500',     emoji: '💃' },
  fitness:   { bg: 'from-orange-400 to-red-500',    emoji: '🏃' },
  arts:      { bg: 'from-purple-400 to-violet-500', emoji: '🎨' },
  music:     { bg: 'from-blue-400 to-indigo-500',   emoji: '🎵' },
  health:    { bg: 'from-red-400 to-rose-600',      emoji: '❤️' },
  social:    { bg: 'from-amber-400 to-yellow-500',  emoji: '☕' },
  cooking:   { bg: 'from-lime-400 to-green-500',    emoji: '🍳' },
  games:     { bg: 'from-cyan-400 to-sky-500',      emoji: '♟️' },
  language:  { bg: 'from-violet-400 to-purple-600', emoji: '📚' },
  education: { bg: 'from-sky-400 to-blue-600',      emoji: '📖' },
  other:     { bg: 'from-gray-400 to-slate-500',    emoji: '📌' },
};

function RecommendedCard({
  activity,
  isZh,
  onNavigate,
}: {
  activity: any;
  isZh: boolean;
  onNavigate: (id: string) => void;
}) {
  const style = CATEGORY_COLORS[activity.category] || CATEGORY_COLORS.other;
  const title = isZh ? (activity.titleZh || activity.title) : activity.title;
  const venueName = isZh && activity.venue?.nameZh ? activity.venue.nameZh : activity.venue?.name;
  const startDate = new Date(activity.startTime);

  return (
    <div
      className={`relative w-full rounded-3xl overflow-hidden shadow-xl bg-gradient-to-br ${style.bg} cursor-pointer active:scale-[0.98] transition-transform`}
      style={{ minHeight: 340 }}
      onClick={() => onNavigate(activity.id)}
    >
      {/* Large emoji background */}
      <div className="absolute top-4 right-4 opacity-15 text-[160px] leading-none select-none">
        {style.emoji}
      </div>

      <div className="relative p-6 flex flex-col h-full" style={{ minHeight: 340 }}>
        {/* AI reason */}
        {activity.aiReason && (
          <div className="bg-white/25 backdrop-blur-sm rounded-2xl px-4 py-2 mb-4 inline-flex items-start gap-2">
            <span className="text-[16px]">✨</span>
            <span className="text-white text-[15px] font-medium">{activity.aiReason}</span>
          </div>
        )}

        {/* Badges */}
        <div className="flex gap-2 mb-3 flex-wrap">
          {activity.isFree && (
            <span className="bg-white/25 backdrop-blur-sm text-white px-3 py-1 rounded-full text-[15px] font-bold">
              🆓 免费
            </span>
          )}
          {activity.isUserCreated && (
            <span className="bg-white/25 backdrop-blur-sm text-white px-3 py-1 rounded-full text-[15px] font-bold">
              🏘️ 邻居发起
            </span>
          )}
        </div>

        {/* Title */}
        <h2 className="text-[30px] font-black text-white leading-tight mb-3 drop-shadow-sm">
          {style.emoji} {title}
        </h2>

        {/* Spacer */}
        <div className="flex-1" />

        {/* Info */}
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <span className="text-white/80 text-[18px]">🕐</span>
            <span className="text-white font-semibold text-[18px]">
              {startDate.toLocaleDateString('zh-CN', { month: 'short', day: 'numeric', weekday: 'short' })}
              {' '}
              {startDate.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}
            </span>
          </div>
          {venueName && (
            <div className="flex items-center gap-2">
              <span className="text-white/80 text-[18px]">📍</span>
              <span className="text-white font-semibold text-[18px] truncate">{venueName}</span>
            </div>
          )}
          {activity.distance != null && (
            <div className="flex items-center gap-2">
              <span className="text-white/80 text-[18px]">🚶</span>
              <span className="text-white font-semibold text-[18px]">
                {activity.distance < 1
                  ? `${Math.round(activity.distance * 1000)}m`
                  : `${activity.distance.toFixed(1)}km`}
              </span>
            </div>
          )}
        </div>

        <div className="mt-4 bg-white/20 backdrop-blur-sm rounded-2xl py-3 text-center">
          <span className="text-white font-bold text-[18px]">点击查看详情 →</span>
        </div>
      </div>
    </div>
  );
}

export default function Recommended({ user }: Props) {
  const { i18n } = useTranslation();
  const navigate = useNavigate();
  const isZh = i18n.language === 'zh' || i18n.language === 'yue';

  const [activities, setActivities] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  const loadRecommended = () => {
    setLoading(true);
    setError(false);
    const lat = user.homeLatitude ?? undefined;
    const lng = user.homeLongitude ?? undefined;
    getRecommended(lat, lng, i18n.language)
      .then((data) => {
        setActivities(data);
        setLoading(false);
      })
      .catch(() => {
        setError(true);
        setLoading(false);
      });
  };

  useEffect(() => {
    loadRecommended();
  }, [user.homeLatitude, user.homeLongitude, i18n.language]);

  return (
    <div style={{ backgroundColor: '#f5f5f0', minHeight: '100vh', paddingBottom: 100 }}>
      {/* Header */}
      <div className="sticky top-0 z-40 bg-white border-b border-gray-100 shadow-sm">
        <div className="max-w-[640px] mx-auto px-4 py-4">
          <div className="flex items-center justify-between">
            <h1 className="text-[26px] font-black text-gray-900">
              ✨ {isZh ? '为你推荐' : 'Recommended'}
            </h1>
            <button
              onClick={loadRecommended}
              className="text-emerald-600 text-[16px] font-semibold px-3 py-2 bg-emerald-50 rounded-xl"
              style={{ minHeight: 44 }}
            >
              🔄 刷新
            </button>
          </div>
          <p className="text-[15px] text-gray-500 mt-1">
            {isZh ? 'AI根据你的位置和偏好精选' : 'AI-curated for your location and preferences'}
          </p>
        </div>
      </div>

      <div className="max-w-[640px] mx-auto px-4 pt-4 space-y-5">
        {loading ? (
          <div className="space-y-5">
            <div className="text-center py-8">
              <div className="text-[48px] mb-3 animate-bounce">✨</div>
              <p className="text-[18px] text-gray-500">
                {isZh ? 'AI正在为你精选活动...' : 'AI is curating activities for you...'}
              </p>
            </div>
            {[1, 2, 3].map((i) => (
              <div key={i} className="rounded-3xl bg-gray-200 animate-pulse" style={{ height: 340 }} />
            ))}
          </div>
        ) : error ? (
          <div className="text-center py-16">
            <div className="text-[64px] mb-4">😔</div>
            <p className="text-[20px] font-bold text-gray-700 mb-2">
              {isZh ? '推荐加载失败' : 'Failed to load recommendations'}
            </p>
            <button
              onClick={loadRecommended}
              className="mt-4 bg-emerald-600 text-white px-6 py-3 rounded-xl text-[17px] font-bold"
            >
              重试
            </button>
          </div>
        ) : activities.length === 0 ? (
          <div className="text-center py-16">
            <div className="text-[64px] mb-4">🔍</div>
            <p className="text-[20px] font-bold text-gray-700 mb-2">
              {isZh ? '暂无推荐活动' : 'No recommendations yet'}
            </p>
            <p className="text-[16px] text-gray-500 mb-4">
              {isZh ? '请先在"我的"里设置家的地址' : 'Set your home address in Profile first'}
            </p>
            <button
              onClick={() => navigate('/profile')}
              className="bg-emerald-600 text-white px-6 py-3 rounded-xl text-[17px] font-bold"
            >
              设置地址
            </button>
          </div>
        ) : (
          <>
            <p className="text-[15px] text-gray-400">
              {isZh ? `为你推荐 ${activities.length} 个活动` : `${activities.length} recommendations for you`}
            </p>
            {activities.map((a) => (
              <RecommendedCard
                key={a.id}
                activity={a}
                isZh={isZh}
                onNavigate={(id) => navigate(`/activities/${id}`)}
              />
            ))}
            <div className="text-center py-4">
              <button
                onClick={loadRecommended}
                className="text-emerald-600 text-[17px] font-semibold"
              >
                🔄 {isZh ? '换一批推荐' : 'Refresh Recommendations'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
