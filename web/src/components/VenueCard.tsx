import { useNavigate } from 'react-router-dom';
import type { VenueWithActivities, Activity } from '../types';

const CATEGORY_STYLES: Record<string, { emoji: string; color: string }> = {
  tai_chi:   { emoji: '🧘', color: 'bg-teal-100 text-teal-800' },
  fitness:   { emoji: '🏃', color: 'bg-green-100 text-green-800' },
  dance:     { emoji: '💃', color: 'bg-pink-100 text-pink-800' },
  arts:      { emoji: '🎨', color: 'bg-purple-100 text-purple-800' },
  music:     { emoji: '🎵', color: 'bg-blue-100 text-blue-800' },
  health:    { emoji: '❤️', color: 'bg-red-100 text-red-800' },
  social:    { emoji: '☕', color: 'bg-amber-100 text-amber-800' },
  cooking:   { emoji: '🍳', color: 'bg-lime-100 text-lime-800' },
  games:     { emoji: '♟️', color: 'bg-indigo-100 text-indigo-800' },
  language:  { emoji: '📚', color: 'bg-violet-100 text-violet-800' },
  education: { emoji: '📖', color: 'bg-sky-100 text-sky-800' },
  other:     { emoji: '📌', color: 'bg-gray-100 text-gray-700' },
};

function formatActivityTime(activity: Activity, isZh: boolean): string {
  if (activity.isRecurring && activity.recurringDays.length > 0) {
    const DAY_ZH: Record<string, string> = {
      monday: '周一', tuesday: '周二', wednesday: '周三',
      thursday: '周四', friday: '周五', saturday: '周六', sunday: '周日',
    };
    const DAY_EN: Record<string, string> = {
      monday: 'Mon', tuesday: 'Tue', wednesday: 'Wed',
      thursday: 'Thu', friday: 'Fri', saturday: 'Sat', sunday: 'Sun',
    };
    const days = activity.recurringDays
      .map((d) => (isZh ? DAY_ZH[d] : DAY_EN[d]) || d)
      .join(isZh ? '、' : '/');
    const t = new Date(activity.startTime);
    const time = t.toLocaleTimeString(isZh ? 'zh-CN' : 'en-CA', { hour: '2-digit', minute: '2-digit' });
    return `${days} ${time}`;
  }
  const t = new Date(activity.startTime);
  return t.toLocaleString(isZh ? 'zh-CN' : 'en-CA', {
    month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
  });
}

interface Props {
  group: VenueWithActivities;
  isZh: boolean;
}

export default function VenueCard({ group, isZh }: Props) {
  const navigate = useNavigate();
  const { venue, activities, distance, estimatedWalkMinutes } = group;

  const venueName = isZh && venue.nameZh ? venue.nameZh : venue.name;
  const distanceStr = distance != null
    ? distance < 1
      ? `${Math.round(distance * 1000)}m`
      : `${distance.toFixed(1)}km`
    : null;
  const walkStr = estimatedWalkMinutes
    ? (isZh ? `步行约${estimatedWalkMinutes}分钟` : `~${estimatedWalkMinutes} min walk`)
    : null;

  return (
    <div className="bg-white rounded-3xl shadow-md overflow-hidden">
      {/* Venue header */}
      <div className="px-5 pt-5 pb-4 border-b border-gray-100">
        <div className="flex items-start justify-between gap-3">
          <div className="flex-1 min-w-0">
            <h2 className="text-[20px] font-black text-gray-900 leading-tight truncate">
              🏛 {venueName}
            </h2>
            <p className="text-[14px] text-gray-500 mt-0.5 truncate">{venue.address}</p>
          </div>
          {distanceStr && (
            <div className="shrink-0 text-right">
              <span className="text-[18px] font-bold text-emerald-600">{distanceStr}</span>
              {walkStr && (
                <p className="text-[12px] text-gray-400">{walkStr}</p>
              )}
            </div>
          )}
        </div>

        {/* Venue badges */}
        <div className="flex gap-2 mt-2 flex-wrap">
          {venue.isAccessible && (
            <span className="text-[13px] bg-blue-50 text-blue-700 px-2 py-0.5 rounded-full font-medium">♿ {isZh ? '无障碍' : 'Accessible'}</span>
          )}
          {venue.hasParking && (
            <span className="text-[13px] bg-gray-50 text-gray-600 px-2 py-0.5 rounded-full font-medium">🅿️ {isZh ? '有停车' : 'Parking'}</span>
          )}
          {venue.googleRating && (
            <span className="text-[13px] bg-yellow-50 text-yellow-700 px-2 py-0.5 rounded-full font-medium">⭐ {venue.googleRating.toFixed(1)}</span>
          )}
          <span className="text-[13px] bg-emerald-50 text-emerald-700 px-2 py-0.5 rounded-full font-medium">
            {activities.length}{isZh ? '个活动' : ' activities'}
          </span>
        </div>
      </div>

      {/* Activity list */}
      <div className="divide-y divide-gray-50">
        {activities.map((activity) => {
          const style = CATEGORY_STYLES[activity.category] || CATEGORY_STYLES.other;
          const title = isZh ? (activity.titleZh || activity.title) : activity.title;
          const timeStr = formatActivityTime(activity, isZh);

          return (
            <button
              key={activity.id}
              onClick={() => navigate(`/activities/${activity.id}`)}
              className="w-full px-5 py-4 text-left flex items-center gap-3 active:bg-gray-50 transition-colors"
              style={{ minHeight: 72 }}
            >
              {/* Category badge */}
              <span className={`shrink-0 text-[22px] w-10 h-10 flex items-center justify-center rounded-xl ${style.color}`}>
                {style.emoji}
              </span>

              {/* Info */}
              <div className="flex-1 min-w-0">
                <p className="text-[17px] font-bold text-gray-900 leading-tight truncate">{title}</p>
                <p className="text-[14px] text-gray-500 mt-0.5">{timeStr}</p>
              </div>

              {/* Right side */}
              <div className="shrink-0 flex flex-col items-end gap-1">
                {activity.isFree ? (
                  <span className="text-[13px] bg-green-100 text-green-700 px-2 py-0.5 rounded-full font-bold">🆓 {isZh ? '免费' : 'Free'}</span>
                ) : activity.price ? (
                  <span className="text-[13px] bg-gray-100 text-gray-600 px-2 py-0.5 rounded-full">${activity.price}</span>
                ) : null}
                <span className="text-[18px] text-gray-300">›</span>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
