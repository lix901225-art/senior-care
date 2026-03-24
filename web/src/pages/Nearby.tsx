import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { format, addDays } from 'date-fns';
import type { User, Activity } from '../types';
import { getActivities } from '../lib/api';

interface Props {
  user: User;
}

const CATEGORY_COLORS: Record<string, { bg: string; text: string; emoji: string }> = {
  tai_chi:   { bg: 'from-teal-400 to-cyan-500',    text: 'white', emoji: '🧘' },
  dance:     { bg: 'from-pink-400 to-rose-500',     text: 'white', emoji: '💃' },
  fitness:   { bg: 'from-orange-400 to-red-500',    text: 'white', emoji: '🏃' },
  arts:      { bg: 'from-purple-400 to-violet-500', text: 'white', emoji: '🎨' },
  music:     { bg: 'from-blue-400 to-indigo-500',   text: 'white', emoji: '🎵' },
  health:    { bg: 'from-red-400 to-rose-600',      text: 'white', emoji: '❤️' },
  social:    { bg: 'from-amber-400 to-yellow-500',  text: 'white', emoji: '☕' },
  cooking:   { bg: 'from-lime-400 to-green-500',    text: 'white', emoji: '🍳' },
  games:     { bg: 'from-cyan-400 to-sky-500',      text: 'white', emoji: '♟️' },
  language:  { bg: 'from-violet-400 to-purple-600', text: 'white', emoji: '📚' },
  education: { bg: 'from-sky-400 to-blue-600',      text: 'white', emoji: '📖' },
  other:     { bg: 'from-gray-400 to-slate-500',    text: 'white', emoji: '📌' },
};

function BigActivityCard({
  activity,
  isZh,
  onNavigate,
}: {
  activity: Activity;
  isZh: boolean;
  onNavigate: (id: string) => void;
}) {
  const style = CATEGORY_COLORS[activity.category] || CATEGORY_COLORS.other;
  const title = isZh ? (activity.titleZh || activity.title) : activity.title;
  const venueName = isZh && activity.venue?.nameZh ? activity.venue.nameZh : activity.venue?.name;
  const startDate = new Date(activity.startTime);
  const isUserCreated = activity.isUserCreated;

  return (
    <div
      className={`relative w-full rounded-3xl overflow-hidden shadow-xl bg-gradient-to-br ${style.bg} cursor-pointer active:scale-[0.98] transition-transform`}
      style={{ minHeight: 320 }}
      onClick={() => onNavigate(activity.id)}
    >
      {/* Large emoji background */}
      <div className="absolute top-6 right-6 opacity-20 text-[140px] leading-none select-none">
        {style.emoji}
      </div>

      {/* Content */}
      <div className="relative p-6 flex flex-col h-full" style={{ minHeight: 320 }}>
        {/* Badges */}
        <div className="flex gap-2 mb-4 flex-wrap">
          {activity.isFree && (
            <span className="bg-white/25 backdrop-blur-sm text-white px-3 py-1 rounded-full text-[15px] font-bold">
              🆓 免费
            </span>
          )}
          {isUserCreated && (
            <span className="bg-white/25 backdrop-blur-sm text-white px-3 py-1 rounded-full text-[15px] font-bold">
              🏘️ 邻居发起
            </span>
          )}
          {(activity.registrationCount ?? 0) > 0 && (
            <span className="bg-white/25 backdrop-blur-sm text-white px-3 py-1 rounded-full text-[15px] font-bold">
              👥 {activity.registrationCount}人报名
            </span>
          )}
        </div>

        {/* Title */}
        <h2 className="text-[32px] font-black text-white leading-tight mb-3 drop-shadow-sm">
          {style.emoji} {title}
        </h2>

        {/* Spacer */}
        <div className="flex-1" />

        {/* Info row */}
        <div className="space-y-2">
          {/* Time */}
          <div className="flex items-center gap-2">
            <span className="text-white/80 text-[18px]">🕐</span>
            <span className="text-white font-semibold text-[18px]">
              {startDate.toLocaleDateString('zh-CN', { month: 'short', day: 'numeric', weekday: 'short' })}
              {' '}
              {startDate.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}
            </span>
          </div>

          {/* Venue */}
          {venueName && (
            <div className="flex items-center gap-2">
              <span className="text-white/80 text-[18px]">📍</span>
              <span className="text-white font-semibold text-[18px] truncate">{venueName}</span>
            </div>
          )}

          {/* Distance */}
          {activity.distance != null && (
            <div className="flex items-center gap-2">
              <span className="text-white/80 text-[18px]">🚶</span>
              <span className="text-white font-semibold text-[18px]">
                {activity.distance < 1
                  ? `${Math.round(activity.distance * 1000)}m`
                  : `${activity.distance.toFixed(1)}km`}
                {activity.estimatedWalkMinutes ? `（约${activity.estimatedWalkMinutes}分钟步行）` : ''}
              </span>
            </div>
          )}
        </div>

        {/* Tap hint */}
        <div className="mt-4 bg-white/20 backdrop-blur-sm rounded-2xl py-3 text-center">
          <span className="text-white font-bold text-[18px]">点击查看详情 →</span>
        </div>
      </div>
    </div>
  );
}

export default function Nearby({ user }: Props) {
  const { i18n } = useTranslation();
  const navigate = useNavigate();
  const isZh = i18n.language === 'zh' || i18n.language === 'yue';

  const [activities, setActivities] = useState<Activity[]>([]);
  const [loading, setLoading] = useState(true);
  const [dateOffset, setDateOffset] = useState(0);
  const [freeOnly, setFreeOnly] = useState(false);
  const [showUserCreated, setShowUserCreated] = useState(false);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  const fetchActivities = useCallback(async (pageNum: number, append = false) => {
    if (pageNum === 1) setLoading(true);
    else setLoadingMore(true);

    const params: Record<string, string> = {
      page: String(pageNum),
      limit: '10',
      date: format(addDays(new Date(), dateOffset), 'yyyy-MM-dd'),
    };

    if (freeOnly) params.isFree = 'true';
    if (showUserCreated) params.userCreatedOnly = 'true';
    if (user.homeLatitude && user.homeLongitude) {
      params.lat = String(user.homeLatitude);
      params.lng = String(user.homeLongitude);
      params.radius = '15';
    }

    try {
      const res = await getActivities(params);
      setActivities(append ? (prev) => [...prev, ...res.data] : res.data);
      setHasMore(res.meta.hasMore ?? (res.meta.page < res.meta.totalPages));
    } catch { /* ignore */ } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }, [dateOffset, freeOnly, showUserCreated, user.homeLatitude, user.homeLongitude]);

  useEffect(() => {
    setPage(1);
    fetchActivities(1);
  }, [fetchActivities]);

  const loadMore = () => {
    const next = page + 1;
    setPage(next);
    fetchActivities(next, true);
  };

  const datePills = [
    { label: isZh ? '今天' : 'Today',     offset: 0 },
    { label: isZh ? '明天' : 'Tomorrow',  offset: 1 },
    { label: isZh ? '后天' : 'Day After', offset: 2 },
  ];

  return (
    <div style={{ backgroundColor: '#f5f5f0', minHeight: '100vh', paddingBottom: 100 }}>
      {/* Header */}
      <div className="sticky top-0 z-40 bg-white border-b border-gray-100 shadow-sm">
        <div className="max-w-[640px] mx-auto px-4 pt-4 pb-3 space-y-3">
          <h1 className="text-[26px] font-black text-gray-900">
            📍 {isZh ? '附近活动' : 'Nearby Activities'}
          </h1>

          {/* Date pills */}
          <div className="flex gap-2">
            {datePills.map((p) => (
              <button
                key={p.offset}
                onClick={() => setDateOffset(p.offset)}
                className={`flex-1 py-2.5 rounded-xl text-[17px] font-bold transition-colors ${
                  dateOffset === p.offset
                    ? 'bg-emerald-600 text-white'
                    : 'bg-gray-100 text-gray-600'
                }`}
                style={{ minHeight: 48 }}
              >
                {p.label}
              </button>
            ))}
          </div>

          {/* Filters */}
          <div className="flex gap-2">
            <button
              onClick={() => setFreeOnly(!freeOnly)}
              className={`flex-1 py-2.5 rounded-xl text-[16px] font-semibold transition-colors ${
                freeOnly ? 'bg-green-600 text-white' : 'bg-gray-100 text-gray-700'
              }`}
              style={{ minHeight: 44 }}
            >
              🆓 {isZh ? '只看免费' : 'Free only'}
            </button>
            <button
              onClick={() => setShowUserCreated(!showUserCreated)}
              className={`flex-1 py-2.5 rounded-xl text-[16px] font-semibold transition-colors ${
                showUserCreated ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-700'
              }`}
              style={{ minHeight: 44 }}
            >
              🏘️ {isZh ? '邻居发起' : 'Neighbor'}
            </button>
          </div>
        </div>
      </div>

      <div className="max-w-[640px] mx-auto px-4 pt-4 space-y-5">
        {loading ? (
          <div className="space-y-5">
            {[1, 2, 3].map((i) => (
              <div key={i} className="rounded-3xl bg-gray-200 animate-pulse" style={{ height: 320 }} />
            ))}
          </div>
        ) : activities.length === 0 ? (
          <div className="text-center py-16">
            <div className="text-[64px] mb-4">🔍</div>
            <p className="text-[22px] font-bold text-gray-700 mb-2">
              {isZh ? '附近暂无活动' : 'No activities nearby'}
            </p>
            <p className="text-[17px] text-gray-500">
              {isZh ? '试试换个日期或去"推荐"页看看' : 'Try another date or check Recommended'}
            </p>
            <button
              onClick={() => navigate('/activities/create')}
              className="mt-6 bg-emerald-600 text-white text-[18px] font-bold px-8 py-4 rounded-2xl shadow-lg"
              style={{ minHeight: 56 }}
            >
              ✏️ {isZh ? '发起一个活动' : 'Create an Activity'}
            </button>
          </div>
        ) : (
          <>
            <p className="text-[15px] text-gray-400">
              {isZh ? `找到 ${activities.length} 个活动` : `${activities.length} activities`}
            </p>
            {activities.map((a) => (
              <BigActivityCard
                key={a.id}
                activity={a}
                isZh={isZh}
                onNavigate={(id) => navigate(`/activities/${id}`)}
              />
            ))}
            {hasMore && (
              <button
                onClick={loadMore}
                disabled={loadingMore}
                className="w-full bg-white text-emerald-600 text-[18px] font-bold py-4 rounded-2xl border-2 border-emerald-200 disabled:opacity-50"
                style={{ minHeight: 60 }}
              >
                {loadingMore ? '加载中...' : '加载更多 ↓'}
              </button>
            )}
          </>
        )}
      </div>

      {/* FAB: Create activity */}
      <button
        onClick={() => navigate('/activities/create')}
        className="fixed bottom-24 right-4 w-16 h-16 bg-emerald-600 text-white rounded-full shadow-2xl flex items-center justify-center text-[28px] active:scale-95 transition-transform z-30"
        aria-label={isZh ? '发起活动' : 'Create Activity'}
      >
        ✏️
      </button>
    </div>
  );
}
