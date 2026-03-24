import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { format, addDays } from 'date-fns';
import type { User, VenueWithActivities } from '../types';
import { getGroupedByVenue } from '../lib/api';
import VenueCard from '../components/VenueCard';

interface Props {
  user: User;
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

  const totalActivities = groups.reduce((sum, g) => sum + g.activities.length, 0);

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
            📍 {isZh ? '附近场馆' : 'Nearby Venues'}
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
          </div>
        </div>
      </div>

      <div className="max-w-[640px] mx-auto px-4 pt-4 space-y-5">
        {loading ? (
          <div className="space-y-5">
            {[1, 2, 3].map((i) => (
              <div key={i} className="rounded-3xl bg-gray-200 animate-pulse" style={{ height: 200 }} />
            ))}
          </div>
        ) : groups.length === 0 ? (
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
              {isZh
                ? `${groups.length} 个场馆，共 ${totalActivities} 个活动`
                : `${groups.length} venues, ${totalActivities} activities`}
            </p>
            {groups.map((group) => (
              <VenueCard
                key={group.venue.id}
                group={group}
                isZh={isZh}
              />
            ))}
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
