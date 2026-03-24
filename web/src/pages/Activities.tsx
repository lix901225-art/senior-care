import { useState, useEffect, useCallback, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { format, addDays } from 'date-fns';
import { APIProvider, Map as GoogleMap, AdvancedMarker } from '@vis.gl/react-google-maps';
import type { User, Activity } from '../types';
import { getActivities } from '../lib/api';
import ActivityCard from '../components/ActivityCard';
import { SkeletonList } from '../components/Skeleton';
import VoiceInput from '../components/VoiceInput';

const CATEGORIES = [
  { key: 'all',       emoji: '🌟', labelZh: '全部',     labelEn: 'All' },
  { key: 'tai_chi',   emoji: '🧘', labelZh: '太极',     labelEn: 'Tai Chi' },
  { key: 'dance',     emoji: '💃', labelZh: '舞蹈',     labelEn: 'Dance' },
  { key: 'fitness',   emoji: '🏃', labelZh: '健身',     labelEn: 'Fitness' },
  { key: 'outdoor',   emoji: '🌸', labelZh: '户外',     labelEn: 'Outdoor' },
  { key: 'arts',      emoji: '🎨', labelZh: '手工',     labelEn: 'Arts' },
  { key: 'music',     emoji: '🎵', labelZh: '音乐',     labelEn: 'Music' },
  { key: 'health',    emoji: '❤️', labelZh: '健康',     labelEn: 'Health' },
  { key: 'social',    emoji: '☕', labelZh: '社交',     labelEn: 'Social' },
  { key: 'cooking',   emoji: '🍳', labelZh: '烹饪',     labelEn: 'Cooking' },
  { key: 'games',     emoji: '♟️', labelZh: '棋牌',     labelEn: 'Games' },
  { key: 'language',  emoji: '📚', labelZh: '语言课',   labelEn: 'Language' },
  { key: 'education', emoji: '📖', labelZh: '教育',     labelEn: 'Education' },
];

// Venue-type shortcuts (used as keyword search)
const VENUE_SHORTCUTS = [
  { emoji: '🌳', labelZh: '公园',     labelEn: 'Park',         search: 'park' },
  { emoji: '🏛️', labelZh: '社区中心', labelEn: 'Community Ctr', search: 'community centre' },
  { emoji: '📚', labelZh: '图书馆',   labelEn: 'Library',      search: 'library' },
  { emoji: '🏥', labelZh: '保健中心', labelEn: 'Health Centre', search: 'health centre' },
  { emoji: '⛪', labelZh: '文化中心', labelEn: 'Cultural Ctr',  search: 'cultural' },
];

const REGIONS = [
  { value: '', labelZh: '全部地区', labelEn: 'All Areas' },
  { value: 'VANCOUVER',        labelZh: '温哥华',     labelEn: 'Vancouver' },
  { value: 'RICHMOND',         labelZh: '列治文',     labelEn: 'Richmond' },
  { value: 'BURNABY',          labelZh: '本拿比',     labelEn: 'Burnaby' },
  { value: 'SURREY',           labelZh: '素里',       labelEn: 'Surrey' },
  { value: 'COQUITLAM',        labelZh: '高贵林',     labelEn: 'Coquitlam' },
  { value: 'NORTH_VANCOUVER',  labelZh: '北温哥华',   labelEn: 'N. Vancouver' },
  { value: 'NEW_WESTMINSTER',  labelZh: '新威',       labelEn: 'New West' },
  { value: 'DELTA',            labelZh: '三角洲',     labelEn: 'Delta' },
  { value: 'LANGLEY',          labelZh: '兰里',       labelEn: 'Langley' },
];

interface Props {
  user: User;
}

type ViewMode = 'list' | 'map' | 'calendar';

function CalendarView({ activities, onDayClick }: { activities: Activity[]; onDayClick: (date: string) => void }) {
  const { t } = useTranslation();
  const [currentMonth, setCurrentMonth] = useState(new Date());

  const year = currentMonth.getFullYear();
  const month = currentMonth.getMonth();
  const firstDay = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  const activityDays = new Map<number, number>();
  for (const act of activities) {
    const d = new Date(act.startTime);
    if (d.getMonth() === month && d.getFullYear() === year) {
      activityDays.set(d.getDate(), (activityDays.get(d.getDate()) || 0) + 1);
    }
    if (act.isRecurring && act.recurringDays) {
      for (let day = 1; day <= daysInMonth; day++) {
        const dayOfWeek = new Date(year, month, day).toLocaleDateString('en', { weekday: 'long' }).toLowerCase();
        if (act.recurringDays.includes(dayOfWeek)) {
          activityDays.set(day, (activityDays.get(day) || 0) + 1);
        }
      }
    }
  }

  const monthNames = t('calendar.months', { returnObjects: true }) as string[];
  const weekdays = t('calendar.weekdays', { returnObjects: true }) as string[];

  return (
    <div className="bg-white rounded-2xl p-4 shadow-sm">
      <div className="flex items-center justify-between mb-4">
        <button onClick={() => setCurrentMonth(new Date(year, month - 1))} className="text-[28px] p-2 active:bg-gray-100 rounded-xl" style={{ minHeight: 52, minWidth: 52 }}>←</button>
        <h3 className="text-[22px] font-bold">{monthNames[month]} {year}</h3>
        <button onClick={() => setCurrentMonth(new Date(year, month + 1))} className="text-[28px] p-2 active:bg-gray-100 rounded-xl" style={{ minHeight: 52, minWidth: 52 }}>→</button>
      </div>
      <div className="grid grid-cols-7 gap-1 mb-2">
        {weekdays.map((d: string) => <div key={d} className="text-center text-[15px] text-gray-400 font-bold py-1">{d}</div>)}
      </div>
      <div className="grid grid-cols-7 gap-1">
        {Array.from({ length: firstDay }).map((_, i) => <div key={`e${i}`} />)}
        {Array.from({ length: daysInMonth }).map((_, i) => {
          const day = i + 1;
          const count = activityDays.get(day) || 0;
          const isToday = day === new Date().getDate() && month === new Date().getMonth() && year === new Date().getFullYear();
          const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
          return (
            <button
              key={day}
              onClick={() => onDayClick(dateStr)}
              className={`aspect-square flex flex-col items-center justify-center rounded-xl text-[17px] relative ${
                isToday ? 'bg-primary-100 font-bold text-primary-700' : 'hover:bg-gray-50 active:bg-gray-100'
              }`}
              style={{ minHeight: 44 }}
            >
              {day}
              {count > 0 && (
                <span className="w-2 h-2 bg-primary-500 rounded-full absolute bottom-1" />
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export default function Activities({ user }: Props) {
  const { t, i18n } = useTranslation();
  const location = useLocation();
  const isZh = i18n.language === 'zh' || i18n.language === 'yue';
  const [activities, setActivities] = useState<Activity[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState(false);
  const [dateOffset, setDateOffset] = useState(0);
  const [category, setCategory] = useState('all');
  const [region, setRegion] = useState('');
  const [freeOnly, setFreeOnly] = useState(false);
  const [viewMode, setViewMode] = useState<ViewMode>('list');
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [selectedMapActivity, setSelectedMapActivity] = useState<Activity | null>(null);
  const [searchInput, setSearchInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const searchTimeout = useRef<ReturnType<typeof setTimeout>>(undefined);

  // Read initial category from URL query params
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const cat = params.get('category');
    if (cat) setCategory(cat);
  }, [location.search]);

  const handleSearchChange = (value: string) => {
    setSearchInput(value);
    if (searchTimeout.current) clearTimeout(searchTimeout.current);
    searchTimeout.current = setTimeout(() => setSearchQuery(value), 300);
  };

  const fetchActivities = useCallback(async (pageNum: number, append: boolean = false) => {
    if (append) {
      setLoadingMore(true);
    } else {
      setLoading(true);
      setError(false);
    }
    const params: Record<string, string> = {
      page: String(pageNum),
      limit: '10',
    };

    if (dateOffset === 2) {
      params.date = format(new Date(), 'yyyy-MM-dd');
      params.dateEnd = format(addDays(new Date(), 7), 'yyyy-MM-dd');
    } else {
      params.date = format(addDays(new Date(), dateOffset), 'yyyy-MM-dd');
    }

    if (category !== 'all') params.category = category;
    if (region) params.region = region;
    if (freeOnly) params.isFree = 'true';
    if (searchQuery.trim()) params.search = searchQuery.trim();
    if (user.homeLatitude && user.homeLongitude) {
      params.lat = String(user.homeLatitude);
      params.lng = String(user.homeLongitude);
      params.radius = '20';
    }

    try {
      const res = await getActivities(params);
      setActivities(append ? (prev) => [...prev, ...res.data] : res.data);
      setHasMore(res.meta.hasMore);
    } catch {
      if (!append) setError(true);
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }, [dateOffset, category, region, freeOnly, searchQuery, user.homeLatitude, user.homeLongitude]);

  useEffect(() => {
    setPage(1);
    fetchActivities(1);
  }, [fetchActivities]);

  const loadMore = () => {
    const nextPage = page + 1;
    setPage(nextPage);
    fetchActivities(nextPage, true);
  };

  const datePills = [
    { label: isZh ? '今天' : 'Today',    offset: 0 },
    { label: isZh ? '明天' : 'Tomorrow', offset: 1 },
    { label: isZh ? '本周' : 'This Week', offset: 2 },
  ];

  const mapCenter = user.homeLatitude && user.homeLongitude
    ? { lat: user.homeLatitude, lng: user.homeLongitude }
    : { lat: 49.2827, lng: -123.1207 };
  const mapsApiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';

  const getCatLabel = (cat: typeof CATEGORIES[0]) =>
    isZh ? cat.labelZh : cat.labelEn;

  const getRegionLabel = (r: typeof REGIONS[0]) =>
    isZh ? r.labelZh : r.labelEn;

  return (
    <div className="pb-safe" style={{ backgroundColor: '#f5f5f0' }}>

      {/* ─── STICKY FILTER HEADER ─── */}
      <div className="sticky top-0 z-40 bg-white border-b border-gray-100 shadow-sm">
        <div className="max-w-[640px] mx-auto px-4 pt-3 pb-3 space-y-3">

          {/* Search */}
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <span className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400 text-[20px]">🔍</span>
              <input
                type="text"
                value={searchInput}
                onChange={(e) => handleSearchChange(e.target.value)}
                placeholder={isZh ? '搜索活动名称...' : 'Search activities...'}
                className="w-full bg-gray-50 border border-gray-200 rounded-2xl pl-11 pr-4 text-[18px] outline-none focus:border-primary-400 focus:bg-white transition-colors"
                style={{ minHeight: 54, height: 54 }}
              />
              {searchInput && (
                <button
                  onClick={() => handleSearchChange('')}
                  className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-400 text-[22px]"
                  type="button"
                >
                  ✕
                </button>
              )}
            </div>
            <VoiceInput
              onResult={(text) => handleSearchChange(text)}
              language={isZh ? 'zh-CN' : 'en-CA'}
            />
          </div>

          {/* Date pills */}
          <div className="flex gap-2">
            {datePills.map((pill) => (
              <button
                key={pill.offset}
                onClick={() => setDateOffset(pill.offset)}
                className={`flex-1 py-2.5 rounded-xl text-[17px] font-bold transition-colors ${
                  dateOffset === pill.offset
                    ? 'bg-primary-600 text-white shadow-sm'
                    : 'bg-gray-100 text-gray-600'
                }`}
                style={{ minHeight: 48 }}
              >
                {pill.label}
              </button>
            ))}
            {/* View mode toggle */}
            <div className="flex gap-1 bg-gray-100 rounded-xl p-1">
              {(['list', 'map', 'calendar'] as ViewMode[]).map((mode) => (
                <button
                  key={mode}
                  onClick={() => setViewMode(mode)}
                  className={`px-2.5 py-1.5 rounded-lg text-[18px] transition-colors ${
                    viewMode === mode ? 'bg-white shadow-sm' : ''
                  }`}
                  style={{ minHeight: 40 }}
                >
                  {mode === 'list' ? '📋' : mode === 'map' ? '🗺️' : '📅'}
                </button>
              ))}
            </div>
          </div>

          {/* Category pills — horizontal scroll */}
          <div className="flex gap-2 overflow-x-auto hide-scrollbar">
            {CATEGORIES.map((cat) => (
              <button
                key={cat.key}
                onClick={() => setCategory(cat.key)}
                className={`flex items-center gap-1.5 px-4 py-2 rounded-xl text-[16px] font-semibold whitespace-nowrap transition-colors ${
                  category === cat.key
                    ? 'bg-primary-600 text-white shadow-sm'
                    : 'bg-gray-100 text-gray-700'
                }`}
                style={{ minHeight: 44 }}
              >
                <span>{cat.emoji}</span>
                <span>{getCatLabel(cat)}</span>
              </button>
            ))}
          </div>

          {/* Region + Free toggle row */}
          <div className="flex items-center gap-2 overflow-x-auto hide-scrollbar">
            <button
              onClick={() => setFreeOnly(!freeOnly)}
              className={`flex items-center gap-1.5 px-4 py-2 rounded-xl text-[16px] font-semibold whitespace-nowrap transition-colors shrink-0 ${
                freeOnly ? 'bg-green-600 text-white shadow-sm' : 'bg-gray-100 text-gray-700'
              }`}
              style={{ minHeight: 44 }}
            >
              {isZh ? '🆓 只看免费' : '🆓 Free Only'}
            </button>
            {REGIONS.map((r) => (
              <button
                key={r.value}
                onClick={() => setRegion(r.value)}
                className={`px-4 py-2 rounded-xl text-[16px] font-semibold whitespace-nowrap transition-colors shrink-0 ${
                  region === r.value
                    ? 'bg-primary-600 text-white shadow-sm'
                    : 'bg-gray-100 text-gray-700'
                }`}
                style={{ minHeight: 44 }}
              >
                {getRegionLabel(r)}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="max-w-[640px] mx-auto px-4 pt-4">

        {/* ─── VENUE TYPE SHORTCUTS ─── */}
        {searchInput === '' && (
          <div className="mb-4">
            <p className="text-[16px] text-gray-500 font-medium mb-2">
              {isZh ? '按场地找活动' : 'Find by venue type'}
            </p>
            <div className="flex gap-2 overflow-x-auto hide-scrollbar">
              {VENUE_SHORTCUTS.map((v) => (
                <button
                  key={v.search}
                  onClick={() => handleSearchChange(v.search)}
                  className="flex items-center gap-2 bg-white border border-gray-200 px-4 py-2.5 rounded-xl text-[16px] font-medium whitespace-nowrap active:bg-gray-50 shrink-0 shadow-sm"
                  style={{ minHeight: 48 }}
                >
                  <span>{v.emoji}</span>
                  <span>{isZh ? v.labelZh : v.labelEn}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {viewMode === 'list' ? (
          <>
            {/* Results count */}
            {!loading && activities.length > 0 && (
              <p className="text-[15px] text-gray-400 mb-3">
                {isZh ? `找到 ${activities.length} 个活动` : `${activities.length} activities found`}
              </p>
            )}

            {loading && activities.length === 0 ? (
              <SkeletonList count={5} />
            ) : error ? (
              <div className="text-center py-12">
                <p className="text-[20px] text-gray-400 mb-3">{isZh ? '加载失败，请重试' : 'Failed to load, please retry'}</p>
                <button
                  onClick={() => fetchActivities(1)}
                  className="bg-primary-600 text-white text-[17px] font-bold px-8 py-3 rounded-xl active:bg-primary-700"
                  style={{ minHeight: 52 }}
                >
                  {isZh ? '重试' : 'Retry'}
                </button>
              </div>
            ) : activities.length === 0 ? (
              <div className="text-center py-12">
                <p className="text-[20px] text-gray-400 mb-2">{t('home.noActivities')}</p>
                <p className="text-[16px] text-gray-300">
                  {isZh ? '试试换个日期或类别' : 'Try a different date or category'}
                </p>
              </div>
            ) : (
              <>
                {activities.map((a) => (
                  <ActivityCard key={a.id} activity={a} />
                ))}
                {hasMore && (
                  <button
                    onClick={loadMore}
                    disabled={loadingMore}
                    className="w-full bg-white text-primary-600 text-[18px] font-bold py-4 rounded-2xl mb-4 border-2 border-primary-200 disabled:opacity-50 active:bg-primary-50"
                    style={{ minHeight: 60 }}
                  >
                    {loadingMore ? t('common.loading') : (isZh ? '加载更多 ↓' : 'Load More ↓')}
                  </button>
                )}
              </>
            )}
          </>
        ) : viewMode === 'calendar' ? (
          <>
            <CalendarView
              activities={activities}
              onDayClick={(date) => setSelectedDate(date === selectedDate ? null : date)}
            />
            {selectedDate && (() => {
              const selDayOfWeek = new Date(selectedDate).toLocaleDateString('en', { weekday: 'long' }).toLowerCase();
              const dayActivities = activities.filter((a) => {
                const d = new Date(a.startTime);
                const actDate = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
                if (actDate === selectedDate) return true;
                if (a.isRecurring && a.recurringDays) return a.recurringDays.includes(selDayOfWeek);
                return false;
              });
              return (
                <div className="mt-4">
                  <h3 className="text-[20px] font-bold text-gray-900 mb-3">
                    {selectedDate} · {t('calendar.eventsOnDay', { count: dayActivities.length })}
                  </h3>
                  {dayActivities.map((a) => <ActivityCard key={a.id} activity={a} />)}
                </div>
              );
            })()}
          </>
        ) : (
          /* Map View */
          <div className="rounded-2xl overflow-hidden" style={{ height: 'calc(100vh - 300px)' }}>
            {mapsApiKey ? (
              <APIProvider apiKey={mapsApiKey}>
                <GoogleMap
                  defaultCenter={mapCenter}
                  defaultZoom={12}
                  mapId="activities-map"
                  style={{ width: '100%', height: '100%' }}
                >
                  {activities.filter((a) => a.venue).map((a) => (
                    <AdvancedMarker
                      key={a.id}
                      position={{ lat: a.venue!.latitude, lng: a.venue!.longitude }}
                      onClick={() => setSelectedMapActivity(a)}
                    >
                      <div className="bg-primary-600 text-white px-2.5 py-1 rounded-full text-[14px] font-bold shadow-lg">
                        {isZh ? (a.titleZh || a.title) : a.title}
                      </div>
                    </AdvancedMarker>
                  ))}
                </GoogleMap>
              </APIProvider>
            ) : (
              <div className="flex items-center justify-center h-full bg-gray-100 text-gray-400 text-[18px]">
                {t('activities.mapUnavailable')}
              </div>
            )}
            {selectedMapActivity && (
              <div className="fixed bottom-[90px] left-0 right-0 z-30 px-4">
                <div className="max-w-[640px] mx-auto relative">
                  <button
                    onClick={() => setSelectedMapActivity(null)}
                    className="absolute -top-3 right-2 bg-white rounded-full w-9 h-9 shadow-md text-gray-500 text-[20px] flex items-center justify-center z-10"
                    style={{ minHeight: 36 }}
                  >
                    ×
                  </button>
                  <ActivityCard activity={selectedMapActivity} />
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
