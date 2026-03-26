import { useState, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { Activity } from '../types';
import { getLocalizedTitle } from '../lib/getLocalizedField';
import { isFavorite, toggleFavorite } from '../lib/favorites';
import { formatActivityTimeRange, formatRecurringDays } from '../lib/formatTime';
import { isSaved, toggleSaved } from '../lib/savedActivities';

// accent is used for the gradient stop colors passed via inline style
const CATEGORY_STYLES: Record<string, { emoji: string; bg: string; accent: string; gradFrom: string; gradTo: string }> = {
  tai_chi:   { emoji: '🧘', bg: 'from-teal-50 to-emerald-100',    accent: 'bg-emerald-500', gradFrom: '#047857', gradTo: '#10b981' },
  fitness:   { emoji: '🏃', bg: 'from-green-50 to-lime-100',      accent: 'bg-green-500',   gradFrom: '#16a34a', gradTo: '#4ade80' },
  outdoor:   { emoji: '🌸', bg: 'from-pink-50 to-rose-100',       accent: 'bg-pink-500',    gradFrom: '#be185d', gradTo: '#f472b6' },
  dance:     { emoji: '💃', bg: 'from-fuchsia-50 to-purple-100',  accent: 'bg-purple-500',  gradFrom: '#7e22ce', gradTo: '#c084fc' },
  arts:      { emoji: '🎨', bg: 'from-violet-50 to-purple-100',   accent: 'bg-violet-500',  gradFrom: '#6d28d9', gradTo: '#a78bfa' },
  music:     { emoji: '🎵', bg: 'from-blue-50 to-indigo-100',     accent: 'bg-blue-500',    gradFrom: '#1d4ed8', gradTo: '#60a5fa' },
  language:  { emoji: '📚', bg: 'from-cyan-50 to-sky-100',        accent: 'bg-cyan-500',    gradFrom: '#0e7490', gradTo: '#38bdf8' },
  health:    { emoji: '❤️', bg: 'from-rose-50 to-red-100',         accent: 'bg-red-500',     gradFrom: '#be123c', gradTo: '#fb7185' },
  social:    { emoji: '☕', bg: 'from-amber-50 to-orange-100',    accent: 'bg-orange-500',  gradFrom: '#c2410c', gradTo: '#fb923c' },
  cooking:   { emoji: '🍳', bg: 'from-yellow-50 to-amber-100',    accent: 'bg-amber-500',   gradFrom: '#b45309', gradTo: '#fcd34d' },
  games:     { emoji: '♟️', bg: 'from-indigo-50 to-violet-100',   accent: 'bg-indigo-500',  gradFrom: '#3730a3', gradTo: '#818cf8' },
  education: { emoji: '📖', bg: 'from-sky-50 to-blue-100',        accent: 'bg-sky-500',     gradFrom: '#0369a1', gradTo: '#7dd3fc' },
  other:     { emoji: '📌', bg: 'from-slate-50 to-gray-100',      accent: 'bg-gray-400',    gradFrom: '#475569', gradTo: '#94a3b8' },
};

export { CATEGORY_STYLES };

interface ActivityCardProps {
  activity: Activity;
}

export default function ActivityCard({ activity }: ActivityCardProps) {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const isZh = i18n.language === 'zh' || i18n.language === 'yue';
  const [showActions, setShowActions] = useState(false);
  const [isFav, setIsFav] = useState(() => isFavorite(activity.id));
  const [joined, setJoined] = useState(() => isSaved(activity.id));
  const longPressRef = useRef<ReturnType<typeof setTimeout>>(undefined);

  const handleTouchStart = () => {
    longPressRef.current = setTimeout(() => setShowActions(true), 600);
  };
  const handleTouchEnd = () => {
    if (longPressRef.current) clearTimeout(longPressRef.current);
  };

  const style = CATEGORY_STYLES[activity.category] || CATEGORY_STYLES.other;
  const { primary: title, secondary: subtitle } = getLocalizedTitle(activity);
  const isCancelled = !!(activity as Activity & { cancelledAt?: string }).cancelledAt;
  const venueName = isZh && activity.venue?.nameZh ? activity.venue.nameZh : activity.venue?.name;
  const timeStr = formatActivityTimeRange(activity.startTime, activity.endTime, isZh ? 'zh' : 'en');

  const regLabel =
    activity.registrationType === 'NOT_REQUIRED' ? t('activity.noRegShort') :
    activity.registrationType === 'PHONE' ? t('activity.phoneReg') :
    activity.registrationType === 'ONLINE' ? t('activity.onlineReg') :
    t('activity.inPersonReg');

  return (
    <div className="relative mb-4">
      <button
        onClick={() => navigate(`/activities/${activity.id}`)}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchEnd}
        className={`w-full text-left rounded-2xl overflow-hidden bg-white transition-all active:scale-[0.98] ${
          isCancelled ? 'opacity-60' : ''
        }`}
        style={{ boxShadow: 'var(--shadow-card)' }}
      >
        {/* Cancelled overlay */}
        {isCancelled && (
          <div className="absolute inset-0 bg-red-50/80 flex items-center justify-center z-10 rounded-2xl">
            <span className="text-red-600 font-bold text-[22px] bg-white/90 px-5 py-2 rounded-xl">
              {t('activity.cancelled')}
            </span>
          </div>
        )}

        {/* Header: colored by category */}
        <div className={`bg-gradient-to-r ${style.bg} px-4 py-4 flex items-center gap-3`}>
          {/* Category emoji circle */}
          <div className="w-[60px] h-[60px] rounded-2xl bg-white flex items-center justify-center shrink-0" style={{ boxShadow: '0 2px 10px rgba(0,0,0,0.10)' }}>
            <span className="text-[36px] leading-none">{style.emoji}</span>
          </div>

          {/* Title + subtitle + favorite */}
          <div className="flex-1 min-w-0">
            <div className="flex items-start justify-between gap-2">
              <span className="text-[21px] font-bold text-gray-900 leading-tight">{title}</span>
              {isFav && <span className="text-yellow-400 text-[20px] shrink-0">★</span>}
            </div>
            {subtitle && (
              <p className="text-[14px] text-gray-500 mt-0.5 leading-snug">{subtitle}</p>
            )}
          </div>

          {/* Price + distance stacked on right */}
          <div className="shrink-0 flex flex-col items-end gap-1.5">
            <span
              className="px-3 py-1 rounded-full text-[15px] font-bold text-white"
              style={{
                background: activity.isFree
                  ? 'linear-gradient(135deg, #047857, #10b981)'
                  : 'linear-gradient(135deg, #c2410c, #f97316)',
                boxShadow: activity.isFree
                  ? '0 2px 8px rgba(5,150,105,0.30)'
                  : '0 2px 8px rgba(194,65,12,0.25)',
              }}
            >
              {activity.isFree ? t('activity.free') : (activity.price ? `$${activity.price}` : t('activity.free'))}
            </span>
            {activity.distance != null && (
              <span className="text-[14px] text-gray-600 font-medium">
                {activity.distance.toFixed(1)} {t('common.km')}
              </span>
            )}
          </div>
        </div>

        {/* Info section */}
        <div className="px-4 py-3 space-y-2">
          {/* Venue */}
          {activity.venue && (
            <div className="flex items-center gap-2 text-[17px] text-gray-700">
              <span className="shrink-0">📍</span>
              <span className="truncate">{venueName}</span>
            </div>
          )}

          {/* Time + Recurring */}
          {(timeStr || (activity.isRecurring && activity.recurringDays.length > 0)) && (
            <div className="flex items-center gap-2 text-[17px] text-gray-700 flex-wrap">
              {timeStr && <><span className="shrink-0">🕐</span><span>{timeStr}</span></>}
              {activity.isRecurring && activity.recurringDays.length > 0 && (
                <span className="text-[14px] text-blue-600 bg-blue-50 px-2.5 py-0.5 rounded-full font-medium">
                  {isZh ? `每${formatRecurringDays(activity.recurringDays, true)}` : formatRecurringDays(activity.recurringDays, false)}
                </span>
              )}
            </div>
          )}

          {/* Walk estimate */}
          {activity.estimatedWalkMinutes != null && (
            <div className="flex items-center gap-2 text-[16px] text-gray-500">
              <span className="shrink-0">🚶</span>
              <span>{t('activity.walkMinutes', { min: activity.estimatedWalkMinutes })}</span>
            </div>
          )}

          {/* Language + Registration */}
          <div className="flex items-center gap-3 text-[15px] text-gray-500 flex-wrap">
            {activity.languages.length > 0 && (
              <span className="flex items-center gap-1">
                🗣 {activity.languages.map(l => {
                  const normalized = l.toLowerCase();
                  const map: Record<string, string> = { english: 'en', chinese: 'zh', mandarin: 'zh', cantonese: 'yue', punjabi: 'pa', filipino: 'tl', korean: 'ko', vietnamese: 'vi' };
                  const key = map[normalized] || normalized;
                  const translated = t(`languages.${key}`, '');
                  return translated || l;
                }).join(', ')}
              </span>
            )}
            <span className="flex items-center gap-1">📝 {regLabel}</span>
          </div>
        </div>

        {/* Action buttons */}
        <div className="px-4 pb-4 flex gap-2">
          <div
            className="flex-1 text-white text-[18px] font-bold text-center py-3.5 rounded-xl"
            style={{
              background: `linear-gradient(135deg, ${style.gradFrom}, ${style.gradTo})`,
              boxShadow: `0 4px 14px ${style.gradFrom}40`,
            }}
          >
            {isZh ? '查看详情 →' : 'View Details →'}
          </div>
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
                venueName: activity.venue?.name,
                venueNameZh: activity.venue?.nameZh || undefined,
                savedAt: new Date().toISOString(),
              });
              setJoined(nowJoined);
            }}
            className={`shrink-0 px-4 py-3.5 rounded-xl text-[16px] font-bold transition-colors ${
              joined
                ? 'bg-emerald-100 text-emerald-700'
                : 'bg-gray-100 text-gray-600 active:bg-gray-200'
            }`}
            style={{ minWidth: 72 }}
          >
            {joined ? (isZh ? '已加入✓' : 'Joined✓') : (isZh ? '＋加入' : '＋Add')}
          </button>
        </div>
      </button>

      {/* Long-press action popup */}
      {showActions && (
        <div className="fixed inset-0 z-50 bg-black/30 flex items-center justify-center" onClick={() => setShowActions(false)}>
          <div className="bg-white rounded-2xl w-[300px] overflow-hidden shadow-xl" onClick={(e) => e.stopPropagation()}>
            <p className="text-[16px] text-gray-400 px-5 pt-4 pb-2 border-b border-gray-100">{title}</p>
            <button
              onClick={() => {
                if (activity.venue) {
                  window.open(`https://www.google.com/maps/dir/?api=1&destination=${activity.venue.latitude},${activity.venue.longitude}`, '_blank');
                }
                setShowActions(false);
              }}
              className="w-full text-left text-[18px] px-5 py-4 border-b border-gray-100 active:bg-gray-50"
              style={{ minHeight: 56 }}
            >
              🧭 {t('activity.navigateHere')}
            </button>
            <button
              onClick={() => {
                const url = `${window.location.origin}/activities/${activity.id}`;
                if (navigator.share) {
                  navigator.share({ title: 'CareGo', url }).catch(() => {});
                } else {
                  navigator.clipboard.writeText(url).catch(() => {});
                }
                setShowActions(false);
              }}
              className="w-full text-left text-[18px] px-5 py-4 border-b border-gray-100 active:bg-gray-50"
              style={{ minHeight: 56 }}
            >
              📤 {t('activity.share')}
            </button>
            <button
              onClick={() => {
                const nowFav = toggleFavorite(activity.id);
                setIsFav(nowFav);
                setShowActions(false);
              }}
              className="w-full text-left text-[18px] px-5 py-4 border-b border-gray-100 active:bg-gray-50"
              style={{ minHeight: 56 }}
            >
              ⭐ {isFav ? t('favorites.remove') : t('favorites.add')}
            </button>
            <button
              onClick={() => setShowActions(false)}
              className="w-full text-[18px] px-5 py-4 text-gray-400 active:bg-gray-50"
              style={{ minHeight: 56 }}
            >
              ✕ {t('translator.close')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
