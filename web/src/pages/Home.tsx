import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { User, Activity, Weather, CheckinResult } from '../types';
import { getMyStats, getWeather, checkin, updateMe, getActivities } from '../lib/api';
import { getVancouverHour, getVancouverDateStr, getVancouverDateParts } from '../lib/formatTime';
import { getSavedActivities, unsaveActivity } from '../lib/savedActivities';

const CATEGORY_EMOJI: Record<string, string> = {
  tai_chi: '🧘', dance: '💃', fitness: '🏃', outdoor: '🌸',
  arts: '🎨', music: '🎵', health: '❤️', social: '☕',
  cooking: '🍳', games: '♟️', language: '📚', education: '📖', other: '📌',
};

interface Props {
  user: User;
  onUserUpdate: (user: User) => void;
}

const CATEGORIES = [
  { key: 'tai_chi',   emoji: '🧘', labelZh: '太极',   labelEn: 'Tai Chi',   bg: '#E6F7F5', textColor: '#0F766E' },
  { key: 'fitness',   emoji: '🏃', labelZh: '健身',   labelEn: 'Fitness',   bg: '#FEF3EB', textColor: '#C05C10' },
  { key: 'dance',     emoji: '💃', labelZh: '舞蹈',   labelEn: 'Dance',     bg: '#FDF2F8', textColor: '#9D174D' },
  { key: 'social',    emoji: '☕', labelZh: '社交',   labelEn: 'Social',    bg: '#FFFBEB', textColor: '#92400E' },
  { key: 'arts',      emoji: '🎨', labelZh: '手工',   labelEn: 'Arts',      bg: '#F5F3FF', textColor: '#5B21B6' },
  { key: 'music',     emoji: '🎵', labelZh: '音乐',   labelEn: 'Music',     bg: '#EFF6FF', textColor: '#1E40AF' },
  { key: 'health',    emoji: '❤️', labelZh: '健康',   labelEn: 'Health',    bg: '#FFF1F2', textColor: '#9F1239' },
  { key: 'cooking',   emoji: '🍳', labelZh: '烹饪',   labelEn: 'Cooking',   bg: '#F0FDF4', textColor: '#14532D' },
  { key: 'games',     emoji: '♟️', labelZh: '棋牌',   labelEn: 'Games',     bg: '#EEF2FF', textColor: '#3730A3' },
  { key: 'language',  emoji: '📚', labelZh: '语言',   labelEn: 'Language',  bg: '#ECFEFF', textColor: '#155E75' },
  { key: 'education', emoji: '📖', labelZh: '讲座',   labelEn: 'Talks',     bg: '#F0F9FF', textColor: '#0C4A6E' },
  { key: 'other',     emoji: '📌', labelZh: '其他',   labelEn: 'Other',     bg: '#F8FAFC', textColor: '#475569' },
];

function getTimeGreeting(isZh: boolean, name?: string | null): string {
  const hour = getVancouverHour();
  const prefix = isZh
    ? (hour >= 5 && hour < 12 ? '早上好' : hour < 18 ? '下午好' : '晚上好')
    : (hour >= 5 && hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening');
  return name ? `${prefix}，${name}` : prefix;
}

export default function Home({ user, onUserUpdate }: Props) {
  const { i18n } = useTranslation();
  const navigate = useNavigate();
  const isZh = i18n.language === 'zh' || i18n.language === 'yue';

  const [recentActivities, setRecentActivities] = useState<{ activityId: string; title: string; joinedAt: string }[]>([]);
  const [userActivities, setUserActivities] = useState<Activity[]>([]);
  const [nearbyActivities, setNearbyActivities] = useState<Activity[]>([]);
  const [myActivities, setMyActivities] = useState(() => getSavedActivities());
  const [weather, setWeather] = useState<Weather | null>(null);
  const [checkinDone, setCheckinDone] = useState(false);
  const [_checkinResult, setCheckinResult] = useState<CheckinResult | null>(null);
  const [showConfetti, setShowConfetti] = useState(false);
  const [statsLoading, setStatsLoading] = useState(true);

  // Check if already checked in today (Vancouver timezone)
  useEffect(() => {
    if (user.lastCheckinAt) {
      const lastCheckin = getVancouverDateParts(new Date(user.lastCheckinAt));
      const today = getVancouverDateParts();
      if (
        lastCheckin.year === today.year &&
        lastCheckin.month === today.month &&
        lastCheckin.day === today.day
      ) {
        setCheckinDone(true);
      }
    }
  }, [user.lastCheckinAt]);

  // Fetch weather
  useEffect(() => {
    if (user.homeLatitude && user.homeLongitude) {
      getWeather(user.homeLatitude, user.homeLongitude)
        .then(setWeather)
        .catch(() => {});
    }
  }, [user.homeLatitude, user.homeLongitude]);

  // Fetch recent activity history
  useEffect(() => {
    setStatsLoading(true);
    getMyStats()
      .then((stats) => {
        setRecentActivities(stats.recentActivities || []);
      })
      .catch(() => {})
      .finally(() => setStatsLoading(false));
  }, []);

  // Fetch user-created activities (邻居发起的)
  useEffect(() => {
    const params: Record<string, string> = {
      userCreatedOnly: 'true',
      limit: '4',
      page: '1',
      date: getVancouverDateStr(),
    };
    if (user.homeLatitude && user.homeLongitude) {
      params.lat = String(user.homeLatitude);
      params.lng = String(user.homeLongitude);
      params.radius = '20';
    }
    getActivities(params)
      .then((res) => setUserActivities(res.data))
      .catch(() => {});
  }, [user.homeLatitude, user.homeLongitude]);

  // Fetch nearby community centre activities (3 closest)
  useEffect(() => {
    const params: Record<string, string> = {
      limit: '3',
      page: '1',
      date: getVancouverDateStr(),
    };
    if (user.homeLatitude && user.homeLongitude) {
      params.lat = String(user.homeLatitude);
      params.lng = String(user.homeLongitude);
      params.radius = '15';
    }
    getActivities(params)
      .then((res) => setNearbyActivities(res.data))
      .catch(() => {});
  }, [user.homeLatitude, user.homeLongitude]);

  const handleCheckin = useCallback(async () => {
    if (checkinDone) return;
    try {
      const result = await checkin();
      setCheckinResult(result);
      setCheckinDone(true);
      setShowConfetti(true);
      setTimeout(() => setShowConfetti(false), 2500);
      onUserUpdate({
        ...user,
        points: result.totalPoints,
        streak: result.streak,
        lastCheckinAt: new Date().toISOString(),
      });
    } catch {
      setCheckinDone(true);
    }
  }, [user, onUserUpdate, checkinDone]);

  // Auto-checkin on page load
  useEffect(() => {
    if (!checkinDone) {
      handleCheckin();
    }
  }, []);

  const toggleLanguage = () => {
    const newLang = isZh ? 'en' : 'zh';
    i18n.changeLanguage(newLang);
    updateMe({ language: newLang }).then((updated) => onUserUpdate(updated)).catch(() => {});
  };

  const weatherDesc = weather
    ? `${weather.icon} ${weather.temp}°C · ${
        weather.recommendation === 'outdoor'
          ? (isZh ? '适合出门走走' : 'Great day to go out!')
          : (isZh ? '适合在室内活动' : 'Indoor day')
      }`
    : null;

  const greeting = getTimeGreeting(isZh, user.nickname);

  return (
    <div style={{ backgroundColor: 'var(--color-bg)', minHeight: '100vh', paddingBottom: 100 }}>
      {/* ─── HEADER ─── */}
      <div className="bg-white px-4 pt-6 pb-5" style={{ boxShadow: '0 1px 0 rgba(0,0,0,0.04), 0 2px 12px rgba(0,0,0,0.05)' }}>
        <div className="max-w-[640px] mx-auto">
          <div className="flex items-start justify-between mb-3">
            <div>
              <h1 className="text-[26px] font-black" style={{ color: 'var(--color-text-1)' }}>{greeting} 👋</h1>
              {weatherDesc && (
                <p className="text-[16px] text-gray-500 mt-1">{weatherDesc}</p>
              )}
            </div>
            <button
              onClick={toggleLanguage}
              className="text-[16px] font-bold px-3 py-2 rounded-xl"
              style={{ minHeight: 44, background: 'linear-gradient(135deg, #f0fdf4, #dcfce7)', color: '#047857', boxShadow: '0 1px 4px rgba(5,150,105,0.15)' }}
            >
              {isZh ? 'EN' : '中'}
            </button>
          </div>

          {/* Check-in card */}
          <button
            onClick={handleCheckin}
            disabled={checkinDone}
            className={`w-full rounded-2xl py-4 px-5 text-left transition-all relative overflow-hidden ${
              checkinDone ? '' : 'active:scale-[0.98]'
            }`}
            style={checkinDone ? {
              background: 'linear-gradient(135deg, #ecfdf5, #d1fae5)',
              border: '1.5px solid #a7f3d0',
              minHeight: 72,
            } : {
              background: 'linear-gradient(135deg, #065f46 0%, #047857 55%, #059669 100%)',
              boxShadow: '0 4px 18px rgba(5,150,105,0.22)',
              minHeight: 72,
            }}
          >
            {showConfetti && (
              <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
                <span className="text-[48px] animate-bounce">🎉</span>
              </div>
            )}
            <div className="flex items-center gap-4">
              <span className="text-[36px]">{checkinDone ? '✅' : '🌟'}</span>
              <div>
                {checkinDone ? (
                  <>
                    <div className="text-[18px] font-bold text-emerald-700">{isZh ? '今日已签到' : 'Checked in today'}</div>
                    <div className="text-[15px] text-emerald-600">
                      🔥 {isZh ? `连续 ${user.streak || 1} 天 · ${user.points ?? 0} 积分` : `${user.streak || 1} day streak · ${user.points ?? 0} pts`}
                    </div>
                  </>
                ) : (
                  <>
                    <div className="text-[20px] font-black text-white">{isZh ? '点击签到，每天送积分！' : 'Check in daily for points!'}</div>
                    <div className="text-[15px] text-emerald-100">
                      {isZh ? `连续 ${user.streak || 0} 天 · 共 ${user.points ?? 0} 积分` : `${user.streak || 0} day streak · ${user.points ?? 0} pts`}
                    </div>
                  </>
                )}
              </div>
            </div>
          </button>
        </div>
      </div>

      <div className="max-w-[640px] mx-auto px-4 pt-5 space-y-6">

        {/* ─── MY ACTIVITIES ─── */}
        {myActivities.length > 0 && (
          <div>
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-[20px] font-bold text-gray-900">
                📅 {isZh ? '我要去的活动' : 'My Activities'}
              </h2>
              <span className="text-[14px] text-gray-400">{myActivities.length} {isZh ? '个' : ''}</span>
            </div>
            <div className="space-y-2">
              {myActivities.map((a) => {
                const title = isZh ? (a.titleZh || a.title) : a.title;
                const venueName = isZh ? (a.venueNameZh || a.venueName) : a.venueName;
                const emoji = CATEGORY_EMOJI[a.category] || '📌';
                const startDate = new Date(a.startTime);
                const timeStr = startDate.toLocaleString(isZh ? 'zh-CN' : 'en-CA', {
                  month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
                });
                return (
                  <div
                    key={a.id}
                    className="bg-white rounded-2xl flex items-center gap-3 px-4 py-3"
                    style={{ boxShadow: 'var(--shadow-card)' }}
                  >
                    <button
                      onClick={() => navigate(`/activities/${a.id}`)}
                      className="w-10 h-10 rounded-xl bg-emerald-50 flex items-center justify-center text-[22px] shrink-0"
                    >
                      {emoji}
                    </button>
                    <button
                      onClick={() => navigate(`/activities/${a.id}`)}
                      className="flex-1 text-left min-w-0"
                    >
                      <div className="text-[16px] font-bold text-gray-900 truncate">{title}</div>
                      <div className="text-[13px] text-gray-500 truncate">{timeStr}{venueName ? ` · ${venueName}` : ''}</div>
                    </button>
                    <button
                      onClick={() => {
                        unsaveActivity(a.id);
                        setMyActivities(getSavedActivities());
                      }}
                      className="shrink-0 text-[14px] text-gray-400 px-3 py-2 rounded-xl active:bg-gray-100"
                      style={{ minHeight: 44 }}
                    >
                      ✕
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* ─── CREATE ACTIVITY BANNER ─── */}
        <button
          onClick={() => navigate('/activities/create')}
          className="w-full rounded-2xl p-5 flex items-center gap-4 active:scale-[0.98] transition-all text-left"
          style={{ background: 'linear-gradient(135deg, #1e3a5f 0%, #1d4ed8 60%, #2563eb 100%)', boxShadow: '0 4px 18px rgba(29,78,216,0.20)', minHeight: 80 }}
        >
          <span className="text-[44px]">✏️</span>
          <div>
            <div className="text-[20px] font-black text-white">{isZh ? '发起一个活动' : 'Create an Event'}</div>
            <div className="text-[15px] text-blue-100">{isZh ? '邀请附近朋友一起参加' : 'Invite friends nearby'}</div>
          </div>
          <span className="ml-auto text-white text-[24px]">→</span>
        </button>

        {/* ─── CATEGORY ICONS ─── */}
        <div>
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-[20px] font-bold text-gray-900">
              {isZh ? '按类型找活动' : 'Browse by Type'}
            </h2>
            <button
              onClick={() => navigate('/nearby')}
              className="text-[15px] text-emerald-600 font-semibold"
              style={{ minHeight: 44 }}
            >
              {isZh ? '全部 →' : 'All →'}
            </button>
          </div>
          <div className="grid grid-cols-4 gap-3">
            {CATEGORIES.map((cat) => (
              <button
                key={cat.key}
                onClick={() => navigate(`/activities?category=${cat.key}`)}
                className="flex flex-col items-center gap-1.5 rounded-2xl py-3 px-2 active:scale-95 transition-transform"
                style={{ minHeight: 86, background: cat.bg, boxShadow: '0 1px 4px rgba(0,0,0,0.06)' }}
              >
                <span className="text-[32px] leading-none">{cat.emoji}</span>
                <span className="text-[13px] font-bold text-center leading-tight" style={{ color: cat.textColor }}>
                  {isZh ? cat.labelZh : cat.labelEn}
                </span>
              </button>
            ))}
          </div>
        </div>

        {/* ─── NEARBY ACTIVITIES ─── */}
        {nearbyActivities.length > 0 && (
          <div>
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-[20px] font-bold text-gray-900">
                📍 {isZh ? '附近活动' : 'Nearby Activities'}
              </h2>
              <button
                onClick={() => navigate('/nearby')}
                className="text-[15px] text-emerald-600 font-semibold"
                style={{ minHeight: 44 }}
              >
                {isZh ? '更多 →' : 'More →'}
              </button>
            </div>
            <div className="space-y-3">
              {nearbyActivities.map((a) => {
                const title = isZh ? (a.titleZh || a.title) : a.title;
                const venueName = isZh && a.venue?.nameZh ? a.venue.nameZh : a.venue?.name || a.customAddress || '';
                const emoji = CATEGORY_EMOJI[a.category] || '📌';
                return (
                  <div
                    key={a.id}
                    className="bg-white rounded-2xl overflow-hidden"
                    style={{ boxShadow: 'var(--shadow-card)' }}
                  >
                    <button
                      onClick={() => navigate(`/activities/${a.id}`)}
                      className="w-full flex items-center gap-3 p-4 text-left active:bg-gray-50 transition-colors"
                      style={{ minHeight: 80 }}
                    >
                      {/* Category emoji */}
                      <div className="w-12 h-12 rounded-xl bg-emerald-50 flex items-center justify-center text-[26px] shrink-0">
                        {emoji}
                      </div>
                      {/* Info */}
                      <div className="flex-1 min-w-0">
                        <div className="text-[17px] font-bold text-gray-900 truncate">{title}</div>
                        <div className="text-[13px] text-gray-500 truncate">{venueName}</div>
                        <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                          {a.distance != null && (
                            <span className="text-[13px] text-emerald-600 font-medium">
                              📍 {a.distance.toFixed(1)} km
                            </span>
                          )}
                          {a.estimatedWalkMinutes != null && (
                            <span className="text-[13px] text-gray-400">
                              🚶 {isZh ? `约${a.estimatedWalkMinutes}分钟` : `~${a.estimatedWalkMinutes} min walk`}
                            </span>
                          )}
                          {a.isFree && (
                            <span className="bg-green-100 text-green-700 text-[12px] font-bold px-2 py-0.5 rounded-full">
                              {isZh ? '免费' : 'FREE'}
                            </span>
                          )}
                        </div>
                      </div>
                    </button>
                    {/* 带我去 button */}
                    <div className="border-t border-gray-100 px-4 py-2">
                      <button
                        onClick={() => navigate(`/navigate/${a.id}?mode=transit`)}
                        className="w-full text-white text-[17px] font-bold py-3 rounded-xl transition-colors flex items-center justify-center gap-2"
                        style={{ background: 'linear-gradient(135deg, #065f46, #059669)', boxShadow: '0 2px 10px rgba(5,150,105,0.18)', minHeight: 50 }}
                      >
                        🧭 {isZh ? '带我去' : 'Take Me There'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* ─── NEIGHBOR-CREATED ACTIVITIES ─── */}
        {userActivities.length > 0 && (
          <div>
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-[20px] font-bold text-gray-900">
                🏘️ {isZh ? '邻居发起的活动' : 'Neighbor Events'}
              </h2>
              <button
                onClick={() => navigate('/nearby?userCreatedOnly=true')}
                className="text-[15px] text-emerald-600 font-semibold"
                style={{ minHeight: 44 }}
              >
                {isZh ? '更多 →' : 'More →'}
              </button>
            </div>
            <div className="space-y-3">
              {userActivities.map((a) => {
                const title = isZh ? (a.titleZh || a.title) : a.title;
                const venueName = isZh && a.venue?.nameZh ? a.venue.nameZh : a.venue?.name || a.customAddress;
                const startDate = new Date(a.startTime);
                const locale = isZh ? 'zh-CN' : 'en-CA';
                const cat = CATEGORIES.find(c => c.key === a.category) || CATEGORIES[CATEGORIES.length - 1];
                return (
                  <button
                    key={a.id}
                    onClick={() => navigate(`/activities/${a.id}`)}
                    className="w-full bg-white rounded-2xl p-4 flex items-center gap-4 active:scale-[0.98] transition-all text-left"
                    style={{ minHeight: 80, boxShadow: 'var(--shadow-card)' }}
                  >
                    <div className="w-14 h-14 rounded-xl flex items-center justify-center text-[28px] shrink-0" style={{ background: cat.bg }}>
                      {cat.emoji}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-[17px] font-bold text-gray-900 truncate">{title}</div>
                      <div className="text-[14px] text-gray-500 truncate">{venueName}</div>
                      <div className="text-[14px] text-emerald-600 font-medium">
                        {startDate.toLocaleDateString(locale, { month: 'short', day: 'numeric' })}
                        {' '}
                        {startDate.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })}
                      </div>
                    </div>
                    {a.isFree && (
                      <span className="bg-green-100 text-green-700 text-[13px] font-bold px-2 py-1 rounded-full shrink-0">{isZh ? '免费' : 'Free'}</span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* ─── ACTIVITY HISTORY ─── */}
        <div>
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-[20px] font-bold text-gray-900">
              📋 {isZh ? '我参加过的活动' : 'My Activity History'}
            </h2>
            <button
              onClick={() => navigate('/profile')}
              className="text-[15px] text-emerald-600 font-semibold"
              style={{ minHeight: 44 }}
            >
              {isZh ? '我的 →' : 'Profile →'}
            </button>
          </div>

          {statsLoading ? (
            <div className="space-y-3">
              {[1, 2, 3].map((i) => (
                <div key={i} className="bg-gray-100 rounded-2xl h-16 animate-pulse" />
              ))}
            </div>
          ) : recentActivities.length === 0 ? (
            <div className="bg-white rounded-2xl p-6 text-center" style={{ boxShadow: 'var(--shadow-card)' }}>
              <div className="text-[48px] mb-3">🚶</div>
              <p className="text-[18px] font-bold text-gray-700 mb-1">
                {isZh ? '还没有参加过活动' : 'No activity history yet'}
              </p>
              <p className="text-[15px] text-gray-500 mb-4">
                {isZh ? '去"附近"找找有趣的活动吧！' : 'Check "Nearby" for activities!'}
              </p>
              <button
                onClick={() => navigate('/nearby')}
                className="text-white text-[17px] font-bold px-6 py-3 rounded-xl btn-primary"
              >
                {isZh ? '去找活动 →' : 'Find Activities →'}
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {recentActivities.map((a) => (
                <button
                  key={a.activityId}
                  onClick={() => navigate(`/activities/${a.activityId}`)}
                  className="w-full bg-white rounded-2xl p-4 flex items-center gap-4 active:scale-[0.98] transition-all text-left"
                  style={{ minHeight: 70, boxShadow: 'var(--shadow-card)' }}
                >
                  <div className="w-12 h-12 rounded-xl bg-emerald-100 flex items-center justify-center text-[22px] shrink-0">
                    🏃
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-[17px] font-semibold text-gray-900 truncate">{a.title}</div>
                    <div className="text-[14px] text-gray-400">
                      {isZh ? '参加于' : 'Attended'} {a.joinedAt}
                    </div>
                  </div>
                  <span className="text-gray-300 text-[20px]">→</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* ─── QUICK LINKS ─── */}
        <div className="grid grid-cols-2 gap-3">
          {[
            { path: '/family',        emoji: '👨‍👩‍👧', labelZh: '家人联系', labelEn: 'Family',        subZh: '消息 & 关联',   subEn: 'Messages & Link', iconBg: 'linear-gradient(135deg,#fce7f3,#fdf4ff)' },
            { path: '/benefits',      emoji: '🏛️',  labelZh: 'BC福利',   labelEn: 'BC Benefits',   subZh: '老人补贴指南', subEn: 'Senior benefits', iconBg: 'linear-gradient(135deg,#eff6ff,#dbeafe)' },
            { path: '/entertainment', emoji: '🎮',  labelZh: '娱乐',     labelEn: 'Entertainment', subZh: '游戏 & 聊天室', subEn: 'Games & Chat',   iconBg: 'linear-gradient(135deg,#f0fdf4,#dcfce7)' },
            { path: '/activities',    emoji: '📋',  labelZh: '全部活动', labelEn: 'All Activities',subZh: '搜索 & 筛选',   subEn: 'Search & Filter',iconBg: 'linear-gradient(135deg,#fff7ed,#ffedd5)' },
          ].map((item) => (
            <button
              key={item.path}
              onClick={() => navigate(item.path)}
              className="bg-white rounded-2xl p-4 flex items-center gap-3 active:scale-[0.97] transition-all text-left"
              style={{ minHeight: 72, boxShadow: 'var(--shadow-card)' }}
            >
              <div className="w-[44px] h-[44px] rounded-xl flex items-center justify-center shrink-0 text-[26px]"
                style={{ background: item.iconBg }}>
                {item.emoji}
              </div>
              <div className="text-left">
                <div className="text-[16px] font-bold" style={{ color: 'var(--color-text-1)' }}>{isZh ? item.labelZh : item.labelEn}</div>
                <div className="text-[13px]" style={{ color: 'var(--color-text-3)' }}>{isZh ? item.subZh : item.subEn}</div>
              </div>
            </button>
          ))}
        </div>

      </div>
    </div>
  );
}
