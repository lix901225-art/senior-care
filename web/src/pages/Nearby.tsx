import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { format, addDays } from 'date-fns';
import type { User, VenueWithActivities } from '../types';
import { getGroupedByVenue } from '../lib/api';
import { isSaved, toggleSaved } from '../lib/savedActivities';

interface Props {
  user: User;
}

// Soft dark gradients — elegant, not alarming
const VENUE_GRADIENTS = [
  { gradient: 'from-emerald-900 to-teal-800',   textGrad: 'from-emerald-600 to-teal-500' },
  { gradient: 'from-blue-900 to-slate-800',      textGrad: 'from-blue-600 to-indigo-500' },
  { gradient: 'from-slate-800 to-slate-700',     textGrad: 'from-slate-600 to-slate-500' },
  { gradient: 'from-stone-800 to-amber-900',     textGrad: 'from-amber-600 to-orange-500' },
  { gradient: 'from-cyan-900 to-sky-800',        textGrad: 'from-cyan-600 to-sky-500' },
  { gradient: 'from-violet-900 to-indigo-800',   textGrad: 'from-violet-600 to-indigo-500' },
];

function getVenueIcon(name: string): string {
  const n = name.toLowerCase();
  if (n.includes('library') || n.includes('图书馆')) return '📚';
  if (n.includes('park') || n.includes('公园') || n.includes('garden')) return '🌿';
  if (n.includes('community') || n.includes('社区') || n.includes('centre') || n.includes('center')) return '🏛️';
  if (n.includes('recreation') || n.includes('rec') || n.includes('fitness') || n.includes('gym')) return '🏋️';
  if (n.includes('school') || n.includes('college') || n.includes('university')) return '🎓';
  if (n.includes('church') || n.includes('temple') || n.includes('mosque')) return '⛪';
  if (n.includes('mall') || n.includes('shopping') || n.includes('plaza')) return '🏢';
  return '📍';
}

function ActivityRow({ activity, actTitle, startTime, isZh, onNavigate }: {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  activity: any;
  actTitle: string;
  startTime: string;
  isZh: boolean;
  onNavigate: () => void;
}) {
  const [joined, setJoined] = useState(() => isSaved(activity.id));
  return (
    <div className="w-full bg-white/20 backdrop-blur-sm rounded-xl px-4 py-2.5 flex items-center justify-between gap-2">
      <button onClick={onNavigate} className="flex-1 text-left flex items-center gap-2 min-w-0">
        <span className="text-white font-semibold text-[16px] truncate flex-1">{actTitle}</span>
        <span className="text-white/80 text-[14px] shrink-0">{startTime}</span>
        {activity.isFree && <span className="text-[13px] bg-white/25 text-white px-2 py-0.5 rounded-full shrink-0">免费</span>}
      </button>
      <button
        onClick={(e) => {
          e.stopPropagation();
          const nowJoined = toggleSaved({
            id: activity.id,
            title: activity.title,
            titleZh: activity.titleZh || undefined,
            category: activity.category,
            startTime: activity.startTime,
            isFree: activity.isFree,
            price: activity.price,
            savedAt: new Date().toISOString(),
          });
          setJoined(nowJoined);
        }}
        className={`shrink-0 text-[13px] font-bold px-3 py-1.5 rounded-full transition-colors ${
          joined ? 'bg-white/60 text-emerald-700' : 'bg-white/25 text-white active:bg-white/40'
        }`}
      >
        {joined ? '✓' : (isZh ? '＋加入' : '＋Add')}
      </button>
    </div>
  );
}

function VenueSwipeCard({
  group,
  isZh,
  position,
  total,
  gradientIndex,
}: {
  group: VenueWithActivities;
  isZh: boolean;
  position: number;
  total: number;
  gradientIndex: number;
}) {
  const navigate = useNavigate();
  const { gradient, textGrad } = VENUE_GRADIENTS[gradientIndex % VENUE_GRADIENTS.length];
  const venueName = isZh && group.venue.nameZh ? group.venue.nameZh : group.venue.name;
  const activities = group.activities;

  return (
    <div className="w-full h-full flex flex-col relative overflow-hidden">
      {/* Venue photo or gradient background */}
      {group.venue.photoUrl ? (
        <div className="absolute inset-0">
          <img
            src={group.venue.photoUrl}
            alt={venueName}
            className="w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-black/50" />
        </div>
      ) : (
        <>
          <div className={`absolute inset-0 bg-gradient-to-br ${gradient}`} />
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none select-none">
            <span className="text-[200px] opacity-10" style={{ lineHeight: 1 }}>
              {getVenueIcon(venueName)}
            </span>
          </div>
        </>
      )}

      {/* Position indicator */}
      <div className="absolute top-4 left-4 z-10 bg-black/30 backdrop-blur-sm text-white text-[14px] font-bold px-3 py-1.5 rounded-full">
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
      <div className="relative z-10 flex flex-col h-full px-6 pt-16 pb-6">
        {/* Venue badges */}
        <div className="flex gap-2 mb-4 flex-wrap">
          {group.venue.isAccessible && (
            <span className="bg-white/25 backdrop-blur-sm text-white px-3 py-1 rounded-full text-[14px] font-bold">♿ {isZh ? '无障碍' : 'Accessible'}</span>
          )}
          {group.venue.hasParking && (
            <span className="bg-white/25 backdrop-blur-sm text-white px-3 py-1 rounded-full text-[14px] font-bold">🅿️ {isZh ? '有停车' : 'Parking'}</span>
          )}
          {group.activities.some((a) => a.isFree) && (
            <span className="bg-white/25 backdrop-blur-sm text-white px-3 py-1 rounded-full text-[14px] font-bold">🆓 {isZh ? '有免费活动' : 'Free activities'}</span>
          )}
        </div>

        {/* Venue name */}
        <h2 className="text-[32px] font-black text-white leading-tight mb-2 drop-shadow">
          📍 {venueName}
        </h2>

        {/* Distance */}
        {group.distance != null && (
          <div className="text-white/90 text-[20px] font-semibold mb-1">
            🚶 {group.distance < 1 ? `${Math.round(group.distance * 1000)}m` : `${group.distance.toFixed(1)}km`}
            {group.estimatedWalkMinutes != null && ` · ${group.estimatedWalkMinutes}${isZh ? '分钟' : 'min'}`}
          </div>
        )}

        {/* Rating */}
        {group.venue.googleRating && (
          <div className="text-white/80 text-[16px] mb-4">
            ⭐ {group.venue.googleRating} · {group.venue.address}
          </div>
        )}

        {/* Spacer */}
        <div className="flex-1" />

        {/* Activities list */}
        <div className="mb-5">
          <div className="text-white/80 text-[15px] font-semibold mb-2">
            {isZh ? `今日 ${activities.length} 个活动：` : `${activities.length} activities today:`}
          </div>
          <div className="space-y-2 max-h-[180px] overflow-y-auto">
            {activities.map((a) => {
              const actTitle = isZh ? (a.titleZh || a.title) : a.title;
              const startTime = new Date(a.startTime).toLocaleTimeString(
                isZh ? 'zh-CN' : 'en-CA',
                { hour: '2-digit', minute: '2-digit' },
              );
              return (
                <ActivityRow
                  key={a.id}
                  activity={a}
                  actTitle={actTitle}
                  startTime={startTime}
                  isZh={isZh}
                  onNavigate={() => navigate(`/activities/${a.id}`)}
                />
              );
            })}
          </div>
        </div>

        {/* Navigate CTA */}
        <button
          onClick={() => {
            if (activities[0]) navigate(`/activities/${activities[0].id}`);
          }}
          className="w-full bg-white rounded-2xl py-4 text-center active:scale-[0.98] transition-transform shadow-lg"
          style={{ minHeight: 60 }}
        >
          <span className={`text-[20px] font-black bg-gradient-to-r ${textGrad} bg-clip-text text-transparent`}>
            🧭 {isZh ? '去这个场馆 →' : 'Navigate Here →'}
          </span>
        </button>

        {/* Swipe hint */}
        {position < total && (
          <div className="text-center mt-3">
            <span className="text-white/60 text-[13px]">
              {isZh ? '↑ 上滑看下一个场馆' : '↑ Swipe up for next venue'}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

export default function Nearby({ user }: Props) {
  const { i18n } = useTranslation();
  const navigate = useNavigate();
  const isZh = i18n.language === 'zh' || i18n.language === 'yue';

  const [groups, setGroups] = useState<VenueWithActivities[]>([]);
  const [loading, setLoading] = useState(true);
  const [dateOffset, setDateOffset] = useState(0);
  const [freeOnly, setFreeOnly] = useState(false);

  const fetchGroups = useCallback(async () => {
    setLoading(true);

    const params: Record<string, string> = {
      date: format(addDays(new Date(), dateOffset), 'yyyy-MM-dd'),
      radius: '15',
    };

    if (freeOnly) params.isFree = 'true';
    if (user.homeLatitude && user.homeLongitude) {
      params.lat = String(user.homeLatitude);
      params.lng = String(user.homeLongitude);
    }

    try {
      const data = await getGroupedByVenue(params);
      setGroups(data);
    } catch { /* ignore */ } finally {
      setLoading(false);
    }
  }, [dateOffset, freeOnly, user.homeLatitude, user.homeLongitude]);

  useEffect(() => {
    fetchGroups();
  }, [fetchGroups]);

  const datePills = [
    { label: isZh ? '今天' : 'Today',     offset: 0 },
    { label: isZh ? '明天' : 'Tomorrow',  offset: 1 },
    { label: isZh ? '后天' : 'Day After', offset: 2 },
  ];

  return (
    <div className="fixed inset-0 flex flex-col" style={{ backgroundColor: '#0f172a', paddingBottom: 'calc(76px + env(safe-area-inset-bottom, 0px))' }}>
      {/* Header */}
      <div className="bg-white border-b border-gray-100 shadow-sm flex-shrink-0">
        <div className="max-w-[640px] mx-auto px-4 pt-4 pb-3 space-y-2">
          <div className="flex items-center justify-between">
            <h1 className="text-[24px] font-black text-gray-900">
              📍 {isZh ? '附近场馆' : 'Nearby Venues'}
            </h1>
            <p className="text-[13px] text-gray-400">{isZh ? '上下滑动浏览' : 'Swipe to browse'}</p>
          </div>

          {/* Date pills */}
          <div className="flex gap-2">
            {datePills.map((p) => (
              <button
                key={p.offset}
                onClick={() => setDateOffset(p.offset)}
                className={`flex-1 py-2 rounded-xl text-[16px] font-bold transition-colors ${
                  dateOffset === p.offset ? 'bg-emerald-600 text-white' : 'bg-gray-100 text-gray-600'
                }`}
                style={{ minHeight: 44 }}
              >
                {p.label}
              </button>
            ))}
            <button
              onClick={() => setFreeOnly(!freeOnly)}
              className={`flex-1 py-2 rounded-xl text-[15px] font-semibold transition-colors ${
                freeOnly ? 'bg-green-600 text-white' : 'bg-gray-100 text-gray-600'
              }`}
              style={{ minHeight: 44 }}
            >
              🆓 {isZh ? '免费' : 'Free'}
            </button>
          </div>
        </div>
      </div>

      {/* Content */}
      {loading ? (
        <div className="flex-1 flex flex-col items-center justify-center">
          <div className="text-[56px] mb-4 animate-pulse">📍</div>
          <p className="text-[20px] text-gray-500">{isZh ? '正在加载附近场馆...' : 'Loading nearby venues...'}</p>
        </div>
      ) : groups.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center px-6">
          <div className="text-[64px] mb-4">🔍</div>
          <p className="text-[22px] font-bold text-gray-700 mb-2">
            {isZh ? '附近暂无活动' : 'No activities nearby'}
          </p>
          <p className="text-[17px] text-gray-500 text-center mb-6">
            {isZh ? '试试换个日期或去"推荐"页看看' : 'Try another date or check Recommended'}
          </p>
          <button
            onClick={() => navigate('/activities/create')}
            className="bg-emerald-600 text-white text-[18px] font-bold px-8 py-4 rounded-2xl shadow-lg"
            style={{ minHeight: 56 }}
          >
            ✏️ {isZh ? '发起一个活动' : 'Create an Activity'}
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
          {groups.map((group, i) => (
            <div
              key={group.venue.id}
              className="flex-shrink-0"
              style={{ height: '100%', scrollSnapAlign: 'start', scrollSnapStop: 'always' }}
            >
              <VenueSwipeCard
                group={group}
                isZh={isZh}
                position={i + 1}
                total={groups.length}
                gradientIndex={i}
              />
            </div>
          ))}
        </div>
      )}

      {/* FAB: Create activity */}
      <button
        onClick={() => navigate('/activities/create')}
        className="fixed bottom-24 right-4 w-14 h-14 bg-emerald-600 text-white rounded-full shadow-2xl flex items-center justify-center text-[24px] active:scale-95 transition-transform z-30"
        aria-label={isZh ? '发起活动' : 'Create Activity'}
      >
        ✏️
      </button>
    </div>
  );
}
