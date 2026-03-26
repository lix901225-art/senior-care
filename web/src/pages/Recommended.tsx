import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { User } from '../types';
import { getRecommended } from '../lib/api';
import { isSaved, toggleSaved } from '../lib/savedActivities';

interface Props {
  user: User;
}

// Soft dark gradients — calm, not alarming for elderly users
const CATEGORY_COLORS: Record<string, { bg: string; emoji: string }> = {
  tai_chi:   { bg: 'from-teal-800 to-cyan-900',    emoji: '🧘' },
  dance:     { bg: 'from-pink-800 to-rose-900',     emoji: '💃' },
  fitness:   { bg: 'from-orange-800 to-red-900',    emoji: '🏃' },
  arts:      { bg: 'from-purple-900 to-violet-800', emoji: '🎨' },
  music:     { bg: 'from-blue-800 to-indigo-900',   emoji: '🎵' },
  health:    { bg: 'from-red-800 to-rose-900',      emoji: '❤️' },
  social:    { bg: 'from-amber-800 to-yellow-900',  emoji: '☕' },
  cooking:   { bg: 'from-lime-800 to-green-900',    emoji: '🍳' },
  games:     { bg: 'from-cyan-800 to-sky-900',      emoji: '♟️' },
  language:  { bg: 'from-violet-800 to-purple-900', emoji: '📚' },
  education: { bg: 'from-sky-800 to-blue-900',      emoji: '📖' },
  other:     { bg: 'from-slate-700 to-gray-800',    emoji: '📌' },
};

function SwipeCard({
  activity,
  isZh,
  onNavigate,
  position,
  total,
}: {
  activity: any;
  isZh: boolean;
  onNavigate: (id: string) => void;
  position: number;
  total: number;
}) {
  const style = CATEGORY_COLORS[activity.category] || CATEGORY_COLORS.other;
  const title = isZh ? (activity.titleZh || activity.title) : activity.title;
  const venueName = isZh && activity.venue?.nameZh ? activity.venue.nameZh : activity.venue?.name;
  const startDate = new Date(activity.startTime);
  const [joined, setJoined] = useState(() => isSaved(activity.id));

  return (
    <div className={`w-full h-full flex flex-col bg-gradient-to-br ${style.bg} relative overflow-hidden`}>
      {/* Large emoji background decoration */}
      <div className="absolute top-0 right-0 opacity-10 text-[220px] leading-none select-none pointer-events-none" style={{ lineHeight: 1 }}>
        {style.emoji}
      </div>

      {/* Position indicator */}
      <div className="absolute top-4 left-4 bg-black/20 backdrop-blur-sm text-white text-[14px] font-bold px-3 py-1.5 rounded-full">
        {position} / {total}
      </div>

      {/* Dot indicators (right side) */}
      {total > 1 && (
        <div className="absolute right-4 top-1/2 -translate-y-1/2 flex flex-col gap-2 z-10">
          {Array.from({ length: Math.min(total, 8) }).map((_, idx) => (
            <div
              key={idx}
              className="rounded-full transition-all duration-200"
              style={{
                width: 6,
                height: idx + 1 === position ? 20 : 6,
                background: idx + 1 === position ? 'rgba(255,255,255,0.95)' : 'rgba(255,255,255,0.35)',
              }}
            />
          ))}
        </div>
      )}

      {/* Content */}
      <div className="relative flex flex-col h-full px-6 pt-16 pb-8">
        {/* Recommendation reason badge */}
        {activity.aiReason && (
          <div className="bg-white/25 backdrop-blur-sm rounded-2xl px-4 py-2.5 mb-5 inline-flex items-start gap-2 self-start">
            <span className="text-[16px]">✨</span>
            <span className="text-white text-[15px] font-medium">{activity.aiReason}</span>
          </div>
        )}

        {/* Badges */}
        <div className="flex gap-2 mb-4 flex-wrap">
          {activity.isFree && (
            <span className="bg-white/25 backdrop-blur-sm text-white px-3 py-1 rounded-full text-[15px] font-bold">
              🆓 {isZh ? '免费' : 'Free'}
            </span>
          )}
          {activity.isUserCreated && (
            <span className="bg-white/25 backdrop-blur-sm text-white px-3 py-1 rounded-full text-[15px] font-bold">
              🏘️ {isZh ? '邻居发起' : 'Community'}
            </span>
          )}
        </div>

        {/* Title */}
        <h2 className="text-[34px] font-black text-white leading-tight mb-4 drop-shadow-sm">
          {style.emoji} {title}
        </h2>

        {/* Spacer */}
        <div className="flex-1" />

        {/* Info */}
        <div className="space-y-3 mb-6">
          <div className="flex items-center gap-3">
            <span className="text-white/80 text-[22px]">🕐</span>
            <span className="text-white font-semibold text-[20px]">
              {startDate.toLocaleDateString(isZh ? 'zh-CN' : 'en-CA', { month: 'short', day: 'numeric', weekday: 'short' })}
              {' '}
              {startDate.toLocaleTimeString(isZh ? 'zh-CN' : 'en-CA', { hour: '2-digit', minute: '2-digit' })}
            </span>
          </div>
          {venueName && (
            <div className="flex items-center gap-3">
              <span className="text-white/80 text-[22px]">📍</span>
              <span className="text-white font-semibold text-[20px] truncate">{venueName}</span>
            </div>
          )}
          {activity.distance != null && (
            <div className="flex items-center gap-3">
              <span className="text-white/80 text-[22px]">🚶</span>
              <span className="text-white font-semibold text-[20px]">
                {activity.distance < 1
                  ? `${Math.round(activity.distance * 1000)}m`
                  : `${activity.distance.toFixed(1)}km`}
              </span>
            </div>
          )}
        </div>

        {/* CTA Buttons */}
        <div className="flex gap-3">
          <button
            onClick={() => {
              const nowJoined = toggleSaved({
                id: activity.id,
                title: activity.title,
                titleZh: activity.titleZh || undefined,
                category: activity.category,
                startTime: activity.startTime,
                isFree: activity.isFree,
                price: activity.price,
                venueName: activity.venue?.name,
                venueNameZh: activity.venue?.nameZh || undefined,
                savedAt: new Date().toISOString(),
              });
              setJoined(nowJoined);
            }}
            className={`shrink-0 rounded-2xl py-4 px-5 text-[18px] font-bold transition-colors shadow-lg ${
              joined ? 'bg-white/60 text-emerald-700' : 'bg-white/25 text-white active:bg-white/40'
            }`}
            style={{ minHeight: 60 }}
          >
            {joined ? (isZh ? '已加入✓' : 'Joined✓') : (isZh ? '＋加入' : '＋Add')}
          </button>
          <button
            onClick={() => onNavigate(activity.id)}
            className="flex-1 bg-white rounded-2xl py-4 text-center active:scale-[0.98] transition-transform shadow-lg"
            style={{ minHeight: 60 }}
          >
            <span className={`text-[22px] font-black bg-gradient-to-r ${style.bg} bg-clip-text text-transparent`}>
              {isZh ? '查看详情 →' : 'View Details →'}
            </span>
          </button>
        </div>

        {/* Swipe hint */}
        {position < total && (
          <div className="text-center mt-3">
            <span className="text-white/60 text-[13px]">
              {isZh ? '↑ 上滑看下一个' : '↑ Swipe up for next'}
            </span>
          </div>
        )}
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
        // Deduplicate: max 2 activities per category for diversity
        const categoryCounts: Record<string, number> = {};
        const deduped = data.filter((a) => {
          const count = categoryCounts[a.category] || 0;
          if (count >= 2) return false;
          categoryCounts[a.category] = count + 1;
          return true;
        });
        // Sort by distance nearest first
        const sorted = [...deduped].sort((a, b) => {
          if (a.distance == null && b.distance == null) return 0;
          if (a.distance == null) return 1;
          if (b.distance == null) return -1;
          return a.distance - b.distance;
        });
        setActivities(sorted);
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
    <div className="fixed inset-0 flex flex-col" style={{ backgroundColor: '#0f172a', paddingBottom: 'calc(76px + env(safe-area-inset-bottom, 0px))' }}>
      {/* Header */}
      <div className="bg-white border-b border-gray-100 shadow-sm flex-shrink-0">
        <div className="max-w-[640px] mx-auto px-4 py-4">
          <div className="flex items-center justify-between">
            <div>
              <h1 className="text-[26px] font-black text-gray-900">
                ✨ {isZh ? '为你推荐' : 'Recommended'}
              </h1>
              <p className="text-[14px] text-gray-500 mt-0.5">
                {isZh ? '上下滑动浏览 · 精选推荐' : 'Swipe up/down · Curated for you'}
              </p>
            </div>
            <button
              onClick={loadRecommended}
              className="text-emerald-600 text-[16px] font-semibold px-3 py-2 bg-emerald-50 rounded-xl"
              style={{ minHeight: 44 }}
            >
              🔄 {isZh ? '刷新' : 'Refresh'}
            </button>
          </div>
        </div>
      </div>

      {/* Content */}
      {loading ? (
        <div className="flex-1 flex flex-col items-center justify-center">
          <div className="text-[56px] mb-4 animate-bounce">✨</div>
          <p className="text-[20px] text-gray-500">
            {isZh ? '正在加载推荐...' : 'Loading recommendations...'}
          </p>
        </div>
      ) : error ? (
        <div className="flex-1 flex flex-col items-center justify-center px-6">
          <div className="text-[64px] mb-4">😔</div>
          <p className="text-[20px] font-bold text-gray-700 mb-2">
            {isZh ? '推荐加载失败' : 'Failed to load recommendations'}
          </p>
          <button
            onClick={loadRecommended}
            className="mt-4 bg-emerald-600 text-white px-6 py-3 rounded-xl text-[17px] font-bold"
          >
            {isZh ? '重试' : 'Retry'}
          </button>
        </div>
      ) : activities.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center px-6">
          <div className="text-[64px] mb-4">🔍</div>
          <p className="text-[20px] font-bold text-gray-700 mb-2">
            {isZh ? '暂无推荐活动' : 'No recommendations yet'}
          </p>
          <p className="text-[16px] text-gray-500 mb-4 text-center">
            {isZh ? '请先在"我的"里设置家的地址' : 'Set your home address in Profile first'}
          </p>
          <button
            onClick={() => navigate('/profile')}
            className="bg-emerald-600 text-white px-6 py-3 rounded-xl text-[17px] font-bold"
          >
            {isZh ? '设置地址' : 'Set Address'}
          </button>
        </div>
      ) : (
        <div
          className="flex-1 overflow-y-scroll"
          style={{
            scrollSnapType: 'y mandatory',
            WebkitOverflowScrolling: 'touch',
            minHeight: 0,
            overscrollBehavior: 'none',
          }}
        >
          {activities.map((a, i) => (
            <div
              key={a.id}
              className="flex-shrink-0"
              style={{ height: '100%', scrollSnapAlign: 'start', scrollSnapStop: 'always' }}
            >
              <SwipeCard
                activity={a}
                isZh={isZh}
                onNavigate={(id) => navigate(`/activities/${id}`)}
                position={i + 1}
                total={activities.length}
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
