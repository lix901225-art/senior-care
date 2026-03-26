import { useState, useEffect, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { formatActivityTime, formatActivityDate, formatActivityFullDate, formatRecurringDays } from '../lib/formatTime';
import { APIProvider, Map, AdvancedMarker } from '@vis.gl/react-google-maps';
import type { User, Activity, TransitResult, RegistrationsResponse, ActivityComment } from '../types';
import {
  getActivity, getTransit, reportActivity,
  registerActivity, unregisterActivity, getRegistrations,
  getComments, addComment, submitFeedback, checkinActivity,
  followUser, unfollowUser,
} from '../lib/api';
import { getLocalizedTitle, getLocalizedDescription } from '../lib/getLocalizedField';
import { isFavorite, toggleFavorite, addRecentActivity } from '../lib/favorites';
import { isSaved, toggleSaved } from '../lib/savedActivities';
import VoiceTranslator from '../components/VoiceTranslator';
import Toast from '../components/Toast';

interface Props {
  user: User;
}

type TransitMode = 'transit' | 'walking' | 'cycling' | 'driving';

const CATEGORY_EMOJI: Record<string, string> = {
  tai_chi: '🧘', dance: '💃', fitness: '🏃',
  arts: '🎨', music: '🎵', health: '❤️',
  social: '☕', cooking: '🍳', games: '♟️',
  language: '📚', education: '📖', other: '📌',
};

function getFreshnessInfo(lastVerifiedAt: string): { hours: number; days: number; color: string; icon: string } {
  const now = Date.now();
  const verified = new Date(lastVerifiedAt).getTime();
  const diffMs = now - verified;
  const hours = Math.max(0, Math.floor(diffMs / (1000 * 60 * 60)));
  const days = Math.floor(hours / 24);
  if (hours < 24) return { hours, days, color: 'text-green-600', icon: '✅' };
  if (days < 7) return { hours, days, color: 'text-yellow-600', icon: '🟡' };
  return { hours, days, color: 'text-red-500', icon: '🔴' };
}

// ── Registration section ─────────────────────────────────────────────────────
function RegistrationSection({
  activityId,
  user: _user,
  activity,
  isZh,
}: {
  activityId: string;
  user: User;
  activity: Activity;
  isZh: boolean;
}) {
  const [regData, setRegData] = useState<RegistrationsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [regLoading, setRegLoading] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [toast, setToast] = useState('');

  useEffect(() => {
    getRegistrations(activityId)
      .then(setRegData)
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [activityId]);

  const handleRegister = async () => {
    if (regData?.isRegistered) {
      setShowConfirm(true);
      return;
    }
    setRegLoading(true);
    try {
      const result = await registerActivity(activityId);
      setRegData((prev) => prev ? { ...prev, isRegistered: true, count: result.registrationCount } : prev);
      setToast(isZh ? '✅ 报名成功！' : 'Registered!');
    } catch (err) {
      setToast((err as Error).message || '报名失败');
    } finally {
      setRegLoading(false);
    }
  };

  const handleUnregister = async () => {
    setShowConfirm(false);
    setRegLoading(true);
    try {
      const result = await unregisterActivity(activityId);
      setRegData((prev) => prev ? { ...prev, isRegistered: false, count: result.registrationCount } : prev);
      setToast(isZh ? '已取消报名' : 'Registration cancelled');
    } catch (err) {
      setToast((err as Error).message || '取消失败');
    } finally {
      setRegLoading(false);
    }
  };

  if (!activity.requiresRegistration && !activity.isUserCreated) return null;

  return (
    <div className="bg-white rounded-2xl p-5 shadow-sm mb-5">
      <h2 className="text-[22px] font-bold mb-4">
        {isZh ? '活动报名' : 'Register'}
      </h2>

      {loading ? (
        <div className="text-center text-gray-400 animate-pulse py-3">加载中...</div>
      ) : (
        <>
          {/* Count bar */}
          <div className="flex items-center gap-3 mb-4">
            <div className="text-[17px] text-gray-700">
              👥 已报名 <span className="font-bold text-[20px] text-emerald-600">{regData?.count || 0}</span>
              {regData?.maxParticipants && ` / ${regData.maxParticipants} 人`}
            </div>
            {regData?.isFull && (
              <span className="bg-red-100 text-red-600 px-3 py-1 rounded-full text-[14px] font-semibold">已满</span>
            )}
          </div>

          {/* Participant avatars */}
          {regData && regData.registrations.length > 0 && (
            <div className="flex flex-wrap gap-2 mb-4">
              {regData.registrations.slice(0, 8).map((r) => (
                <div
                  key={r.userId}
                  className="w-10 h-10 rounded-full bg-emerald-100 flex items-center justify-center text-[14px] font-bold text-emerald-700"
                  title={r.nickname}
                >
                  {r.nickname.slice(0, 2)}
                </div>
              ))}
              {regData.registrations.length > 8 && (
                <div className="w-10 h-10 rounded-full bg-gray-100 flex items-center justify-center text-[13px] text-gray-500">
                  +{regData.registrations.length - 8}
                </div>
              )}
            </div>
          )}

          {/* Register button */}
          {regData?.isRegistered ? (
            <button
              onClick={handleRegister}
              disabled={regLoading}
              className="w-full bg-emerald-50 border-2 border-emerald-500 text-emerald-700 text-[18px] font-bold py-4 rounded-2xl active:bg-emerald-100 disabled:opacity-50"
              style={{ minHeight: 56 }}
            >
              {regLoading ? '处理中...' : '✅ 已报名（点击取消）'}
            </button>
          ) : regData?.isFull ? (
            <div className="w-full bg-gray-100 text-gray-500 text-[18px] font-bold py-4 rounded-2xl text-center" style={{ minHeight: 56 }}>
              😔 名额已满
            </div>
          ) : (
            <button
              onClick={handleRegister}
              disabled={regLoading}
              className="w-full bg-emerald-600 text-white text-[20px] font-bold py-4 rounded-2xl active:bg-emerald-700 disabled:opacity-50 shadow-lg"
              style={{ minHeight: 56 }}
            >
              {regLoading ? '处理中...' : '🙋 一键报名'}
            </button>
          )}
        </>
      )}

      {/* Confirm unregister */}
      {showConfirm && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-end">
          <div className="w-full bg-white rounded-t-3xl p-6 max-w-[640px] mx-auto">
            <h3 className="text-[22px] font-bold mb-3">确认取消报名？</h3>
            <p className="text-[17px] text-gray-600 mb-5">取消后你的名额将释放给其他人。</p>
            <div className="flex gap-3">
              <button
                onClick={() => setShowConfirm(false)}
                className="flex-1 bg-gray-100 text-gray-700 text-[18px] font-bold py-4 rounded-2xl"
                style={{ minHeight: 56 }}
              >
                不取消
              </button>
              <button
                onClick={handleUnregister}
                className="flex-1 bg-red-500 text-white text-[18px] font-bold py-4 rounded-2xl"
                style={{ minHeight: 56 }}
              >
                确认取消
              </button>
            </div>
          </div>
        </div>
      )}

      {toast && <Toast message={toast} visible={!!toast} onClose={() => setToast('')} />}
    </div>
  );
}

// ── Comments section ─────────────────────────────────────────────────────────
function CommentsSection({
  activityId,
  user,
  isZh,
}: {
  activityId: string;
  user: User;
  isZh: boolean;
}) {
  const [comments, setComments] = useState<ActivityComment[]>([]);
  const [loading, setLoading] = useState(true);
  const [inputText, setInputText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [toast, setToast] = useState('');

  useEffect(() => {
    getComments(activityId)
      .then(setComments)
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [activityId]);

  const QUICK_COMMENTS = ['我也想去！', '几点集合？', '在哪里集合？', '有停车吗？', '期待！'];

  const handleSubmit = async (content?: string) => {
    const text = content || inputText.trim();
    if (!text) return;
    setSubmitting(true);
    try {
      const comment = await addComment(activityId, text);
      setComments((prev) => [...prev, comment]);
      setInputText('');
    } catch (err) {
      setToast((err as Error).message || '评论失败');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="bg-white rounded-2xl p-5 shadow-sm mb-5">
      <h2 className="text-[22px] font-bold mb-4">
        💬 {isZh ? `留言 (${comments.length})` : `Comments (${comments.length})`}
      </h2>

      {/* Quick comment buttons */}
      <div className="flex flex-wrap gap-2 mb-4">
        {QUICK_COMMENTS.map((q) => (
          <button
            key={q}
            onClick={() => handleSubmit(q)}
            disabled={submitting}
            className="bg-gray-100 text-gray-700 px-4 py-2 rounded-full text-[15px] active:bg-gray-200 disabled:opacity-50"
            style={{ minHeight: 40 }}
          >
            {q}
          </button>
        ))}
      </div>

      {/* Comment input */}
      <div className="flex gap-2 mb-5">
        <input
          type="text"
          value={inputText}
          onChange={(e) => setInputText(e.target.value)}
          placeholder={isZh ? '说点什么...' : 'Add a comment...'}
          className="flex-1 border-2 border-gray-200 rounded-2xl px-4 text-[17px] focus:border-emerald-400 outline-none"
          style={{ minHeight: 52 }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              handleSubmit();
            }
          }}
        />
        <button
          onClick={() => handleSubmit()}
          disabled={!inputText.trim() || submitting}
          className="bg-emerald-600 text-white px-5 rounded-2xl font-bold text-[17px] active:bg-emerald-700 disabled:opacity-40"
          style={{ minHeight: 52 }}
        >
          {submitting ? '...' : '发送'}
        </button>
      </div>

      {/* Comment list */}
      {loading ? (
        <div className="text-center text-gray-400 animate-pulse py-3">加载留言...</div>
      ) : comments.length === 0 ? (
        <div className="text-center text-gray-400 py-4 text-[16px]">
          还没有留言，来第一个吧！
        </div>
      ) : (
        <div className="space-y-4">
          {comments.map((c) => (
            <div key={c.id} className="flex gap-3">
              <div className="w-10 h-10 rounded-full bg-emerald-100 flex items-center justify-center text-[14px] font-bold text-emerald-700 shrink-0">
                {c.nickname.slice(0, 2)}
              </div>
              <div className="flex-1 bg-gray-50 rounded-2xl px-4 py-3">
                <div className="flex items-center gap-2 mb-1">
                  <span className="text-[15px] font-semibold text-gray-800">{c.nickname}</span>
                  {c.userId === user.id && (
                    <span className="text-[13px] text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded-full">我</span>
                  )}
                  <span className="text-[13px] text-gray-400 ml-auto">
                    {new Date(c.createdAt).toLocaleDateString('zh-CN', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                  </span>
                </div>
                <p className="text-[16px] text-gray-700">{c.content}</p>
              </div>
            </div>
          ))}
        </div>
      )}

      {toast && <Toast message={toast} visible={!!toast} onClose={() => setToast('')} />}
    </div>
  );
}

// ── Feedback section ─────────────────────────────────────────────────────────
function FeedbackSection({
  activityId,
  user: _user,
  isZh,
}: {
  activityId: string;
  user: User;
  isZh: boolean;
}) {
  const [submitted, setSubmitted] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState('');

  const moods = [
    { key: 'happy', emoji: '😊', label: '开心' },
    { key: 'ok',    emoji: '😐', label: '一般' },
    { key: 'sad',   emoji: '😔', label: '不开心' },
  ] as const;

  const handleFeedback = async (mood: 'happy' | 'ok' | 'sad') => {
    setLoading(true);
    try {
      await submitFeedback(activityId, mood);
      setSubmitted(mood);
      setToast(isZh ? '感谢反馈！💚' : 'Thanks for your feedback!');
    } catch (err) {
      setToast((err as Error).message || '提交失败');
    } finally {
      setLoading(false);
    }
  };

  // Only show after activity has started
  const activity_started = true; // In real use, check if activity.startTime < now

  if (!activity_started) return null;

  return (
    <div className="bg-white rounded-2xl p-5 shadow-sm mb-5">
      <h2 className="text-[22px] font-bold mb-2">
        {isZh ? '参加了这个活动？' : 'Did you attend?'}
      </h2>
      <p className="text-[15px] text-gray-500 mb-4">
        {isZh ? '告诉大家你的感受' : 'Share your experience'}
      </p>

      {submitted ? (
        <div className="text-center py-4">
          <div className="text-[48px] mb-2">
            {moods.find(m => m.key === submitted)?.emoji}
          </div>
          <p className="text-[18px] font-semibold text-gray-700">
            已记录心情：{moods.find(m => m.key === submitted)?.label}
          </p>
        </div>
      ) : (
        <div className="flex gap-4 justify-center">
          {moods.map((mood) => (
            <button
              key={mood.key}
              onClick={() => handleFeedback(mood.key)}
              disabled={loading}
              className="flex flex-col items-center gap-2 flex-1 py-4 bg-gray-50 rounded-2xl active:bg-gray-100 disabled:opacity-50 transition-colors"
              style={{ minHeight: 90 }}
            >
              <span className="text-[44px]">{mood.emoji}</span>
              <span className="text-[15px] font-semibold text-gray-700">{mood.label}</span>
            </button>
          ))}
        </div>
      )}

      {toast && <Toast message={toast} visible={!!toast} onClose={() => setToast('')} />}
    </div>
  );
}

// ── Creator info section ─────────────────────────────────────────────────────
function CreatorSection({
  activity,
  user,
  isZh: _isZh,
}: {
  activity: Activity;
  user: User;
  isZh: boolean;
}) {
  const [isFollowing, setIsFollowing] = useState(false);
  const [followLoading, setFollowLoading] = useState(false);
  const [toast, setToast] = useState('');

  const creator = activity.createdBy;
  if (!creator) return null;
  const isOwn = creator.id === user.id;

  const handleFollow = async () => {
    setFollowLoading(true);
    try {
      if (isFollowing) {
        await unfollowUser(creator.id);
        setIsFollowing(false);
        setToast('已取消关注');
      } else {
        await followUser(creator.id);
        setIsFollowing(true);
        setToast('已关注！将看到TA发起的活动');
      }
    } catch (err) {
      setToast((err as Error).message || '操作失败');
    } finally {
      setFollowLoading(false);
    }
  };

  const nickname = creator.nickname || '社区朋友';
  const activitiesCount = creator._count?.createdActivities || 0;

  return (
    <div className="bg-white rounded-2xl p-5 shadow-sm mb-5">
      <div className="flex items-center gap-4">
        <div className="w-14 h-14 rounded-full bg-emerald-100 flex items-center justify-center text-[22px] font-bold text-emerald-700 shrink-0">
          {nickname.slice(0, 2)}
        </div>
        <div className="flex-1 min-w-0">
          <div className="text-[18px] font-bold text-gray-900">{nickname}</div>
          <div className="text-[15px] text-gray-500">发起过 {activitiesCount} 个活动</div>
          <span className="inline-block mt-1 bg-blue-100 text-blue-700 px-2 py-0.5 rounded-full text-[13px] font-medium">
            邻居发起
          </span>
        </div>
        {!isOwn && (
          <button
            onClick={handleFollow}
            disabled={followLoading}
            className={`px-4 py-2 rounded-xl text-[16px] font-semibold transition-colors ${
              isFollowing
                ? 'bg-gray-100 text-gray-600'
                : 'bg-emerald-600 text-white'
            }`}
            style={{ minHeight: 44 }}
          >
            {followLoading ? '...' : isFollowing ? '已关注' : '+ 关注'}
          </button>
        )}
      </div>
      {toast && <Toast message={toast} visible={!!toast} onClose={() => setToast('')} />}
    </div>
  );
}

// ── Check-in section (for after activity) ───────────────────────────────────
function CheckinSection({
  activityId,
  user: _user,
  isZh,
}: {
  activityId: string;
  user: User;
  isZh: boolean;
}) {
  const [checked, setChecked] = useState(false);
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState('');

  const handleCheckin = async () => {
    setLoading(true);
    try {
      const result = await checkinActivity(activityId);
      if (result.alreadyCheckedIn) {
        setToast(isZh ? '你已经打卡过了' : 'Already checked in');
        setChecked(true);
      } else {
        setChecked(true);
        setToast(isZh ? `打卡成功！+${result.pointsEarned} 积分` : `Checked in! +${result.pointsEarned} pts`);
      }
    } catch (err) {
      setToast((err as Error).message || '打卡失败');
    } finally {
      setLoading(false);
    }
  };

  if (checked) {
    return (
      <div className="bg-emerald-50 rounded-2xl p-5 shadow-sm mb-5 text-center">
        <div className="text-[48px] mb-2">🏆</div>
        <p className="text-[20px] font-bold text-emerald-700">打卡成功！</p>
        <p className="text-[15px] text-emerald-600 mt-1">参加活动已记录，继续保持！</p>
        {toast && <Toast message={toast} visible={!!toast} onClose={() => setToast('')} />}
      </div>
    );
  }

  return (
    <div className="bg-white rounded-2xl p-5 shadow-sm mb-5">
      <h2 className="text-[22px] font-bold mb-2">
        🏆 {isZh ? '我参加了！' : 'I Attended!'}
      </h2>
      <p className="text-[15px] text-gray-500 mb-4">
        {isZh ? '打卡参加记录，获得积分' : 'Check in to earn points'}
      </p>
      <button
        onClick={handleCheckin}
        disabled={loading}
        className="w-full bg-amber-500 text-white text-[20px] font-bold py-4 rounded-2xl active:bg-amber-600 disabled:opacity-50 shadow-lg"
        style={{ minHeight: 56 }}
      >
        {loading ? '记录中...' : '✅ 打卡，我来了！(+10分)'}
      </button>
      {toast && <Toast message={toast} visible={!!toast} onClose={() => setToast('')} />}
    </div>
  );
}

// ── Main component ───────────────────────────────────────────────────────────
export default function ActivityDetail({ user }: Props) {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { t, i18n } = useTranslation();
  const isZh = i18n.language === 'zh' || i18n.language === 'yue';
  const transitSectionRef = useRef<HTMLDivElement>(null);

  const [activity, setActivity] = useState<Activity | null>(null);
  const [loading, setLoading] = useState(true);
  const [transitResult, setTransitResult] = useState<TransitResult | null>(null);
  const [transitLoading, setTransitLoading] = useState(false);
  const [transitMode, setTransitMode] = useState<TransitMode>('transit');
  const [reported, setReported] = useState(false);
  const [showReportModal, setShowReportModal] = useState(false);
  const [showToast, setShowToast] = useState(false);
  const [toastMessage, setToastMessage] = useState('');
  const [favorited, setFavorited] = useState(false);
  const [joined, setJoined] = useState(() => (id ? isSaved(id) : false));
  const [showNavModal, setShowNavModal] = useState(false);

  useEffect(() => {
    if (!id) return;
    setLoading(true);
    setFavorited(isFavorite(id));
    getActivity(id)
      .then((act) => {
        setActivity(act);
        addRecentActivity(act);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [id]);

  // Fetch transit
  useEffect(() => {
    if (!id || !activity || !user.homeLatitude || !user.homeLongitude) return;
    if (!activity.venue && !activity.customAddress) return;
    setTransitLoading(true);
    getTransit(id, user.homeLatitude, user.homeLongitude)
      .then(setTransitResult)
      .catch(() => {})
      .finally(() => setTransitLoading(false));
  }, [id, activity, user.homeLatitude, user.homeLongitude]);

  const handleReportSubmit = async (reason: string) => {
    if (!id || reported) return;
    try {
      await reportActivity(id, reason);
      setReported(true);
      setShowReportModal(false);
      setToastMessage(isZh ? '感谢反馈！我们会尽快核实' : 'Thanks for your feedback!');
      setShowToast(true);
    } catch { /* ignore */ }
  };

  const handleShare = async () => {
    if (!activity) return;
    const { primary: shareTitle } = getLocalizedTitle(activity);
    const text = `${shareTitle}\n📍 ${activity.venue?.name || activity.customAddress || ''}\n\n用CareGo查看详情`;
    const url = window.location.href;
    if (navigator.share) {
      try { await navigator.share({ title: 'CareGo', text, url }); } catch { /* cancelled */ }
    } else {
      await navigator.clipboard.writeText(`${text}\n${url}`);
      setToastMessage(isZh ? '链接已复制' : 'Link copied');
      setShowToast(true);
    }
  };

  const handleGoHome = async () => {
    if (!id) return;
    if (!user.homeLatitude || !user.homeLongitude) {
      setToastMessage(isZh ? '请先在"我的"页面设置家的地址' : 'Please set your home address in Profile first');
      setShowToast(true);
      return;
    }
    let fromLat: number | null = null, fromLng: number | null = null;
    try {
      const pos = await new Promise<GeolocationPosition>((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(resolve, reject, { timeout: 5000 });
      });
      fromLat = pos.coords.latitude; fromLng = pos.coords.longitude;
    } catch {
      fromLat = activity?.venue?.latitude ?? activity?.customLatitude ?? null;
      fromLng = activity?.venue?.longitude ?? activity?.customLongitude ?? null;
    }
    const fromStr = fromLat !== null && fromLng !== null ? `&fromLat=${fromLat}&fromLng=${fromLng}` : '';
    navigate(`/navigate/${id}?mode=transit&home=1${fromStr}`);
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ backgroundColor: '#f5f5f0' }}>
        <div className="text-[18px] text-gray-400 animate-pulse">{t('common.loading')}</div>
      </div>
    );
  }

  if (!activity) {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ backgroundColor: '#f5f5f0' }}>
        <div className="text-[18px] text-gray-400">{t('common.error')}</div>
      </div>
    );
  }

  const { primary: title, secondary: subtitle } = getLocalizedTitle(activity);
  const description = getLocalizedDescription(activity);
  const descriptionAlt = isZh ? activity.description : activity.descriptionZh;
  const locale = isZh ? 'zh' : 'en';
  const startTime = formatActivityTime(activity.startTime, locale);
  const endTime = activity.endTime ? formatActivityTime(activity.endTime, locale) : '';
  const dateFormatted = formatActivityDate(activity.startTime, locale);
  const fullDateFormatted = formatActivityFullDate(activity.startTime, locale);
  const hasTime = !!startTime; // false when startTime is a scraper artifact

  const emoji = CATEGORY_EMOJI[activity.category] || '📌';
  const mapsApiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';

  const freshness = activity.lastVerifiedAt ? getFreshnessInfo(activity.lastVerifiedAt) : null;
  const freshnessText = freshness
    ? (freshness.hours < 24
        ? t('activity.freshnessHours', { hours: freshness.hours })
        : t('activity.freshnessDays', { days: freshness.days }))
    : '';

  const currentTransitData = transitMode === 'cycling'
    ? null
    : transitResult
      ? transitResult[transitMode as 'transit' | 'walking' | 'driving']
      : null;

  const cyclingEstimate = activity.distance
    ? Math.round((activity.distance / 15) * 60)
    : null;

  const recurringText = activity.isRecurring && activity.recurringDays.length > 0
    ? formatRecurringDays(activity.recurringDays, isZh)
    : null;

  const phoneScriptText = activity.registrationType === 'PHONE'
    ? t('activity.phoneScriptFull', { name: title, date: dateFormatted, time: startTime })
    : '';

  const venueLat = activity.venue?.latitude ?? activity.customLatitude ?? null;
  const venueLng = activity.venue?.longitude ?? activity.customLongitude ?? null;

  // Check if activity is in the past
  const isPast = new Date(activity.startTime) < new Date();

  return (
    <div style={{ backgroundColor: '#f5f5f0', paddingBottom: 80 }}>
      {/* Back button */}
      <div className="sticky top-0 z-40 bg-white border-b border-gray-100 px-4 py-3">
        <div className="max-w-[640px] mx-auto">
          <div className="flex items-center justify-between">
            <button
              onClick={() => navigate(-1)}
              className="text-[20px] text-emerald-600 font-medium flex items-center gap-1"
              style={{ minHeight: 48 }}
            >
              ← {t('activity.back')}
            </button>
            <button
              onClick={() => {
                if (!id) return;
                const nowFav = toggleFavorite(id);
                setFavorited(nowFav);
                setToastMessage(nowFav ? t('favorites.add') : t('favorites.remove'));
                setShowToast(true);
              }}
              className="text-[36px]"
              style={{ minHeight: 56, minWidth: 56 }}
            >
              {favorited ? '★' : '☆'}
            </button>
          </div>
        </div>
      </div>

      <div className="max-w-[640px] mx-auto px-4 pt-4">
        {/* User-created badge */}
        {activity.isUserCreated && (
          <div className="inline-flex items-center gap-2 bg-blue-100 text-blue-700 px-3 py-1.5 rounded-full text-[15px] font-semibold mb-3">
            🏘️ 邻居发起的活动
          </div>
        )}

        {/* Title section */}
        <div className="mb-4">
          <h1 className="text-[28px] font-bold text-[#1a1a1a] mb-1">
            {emoji} {title}
          </h1>
          {subtitle && subtitle !== title && (
            <p className="text-[16px] text-gray-400">{subtitle}</p>
          )}

          {/* Badges */}
          <div className="flex flex-wrap gap-2 mt-3">
            <span className={`px-3 py-1 rounded-full text-[14px] font-medium ${
              activity.isFree ? 'bg-green-100 text-green-700' : 'bg-orange-100 text-orange-700'
            }`}>
              {activity.isFree ? t('activity.free') : (activity.price ? `$${activity.price}` : (isZh ? '需咨询费用' : 'Fee required'))}
            </span>
            {recurringText && (
              <span className="px-3 py-1 rounded-full text-[14px] font-medium bg-blue-100 text-blue-700">
                {t('activity.everyWeek', { days: recurringText })}
              </span>
            )}
            {activity.languages.map((l) => (
              <span key={l} className="px-3 py-1 rounded-full text-[14px] font-medium bg-gray-100 text-gray-700">
                {t(`languages.${l}`, l)}
              </span>
            ))}
            {freshness && (
              <span className={`px-3 py-1 rounded-full text-[14px] font-medium ${
                freshness.hours < 24 ? 'bg-green-100 text-green-700' :
                freshness.days < 7 ? 'bg-yellow-100 text-yellow-700' :
                'bg-red-100 text-red-700'
              }`}>
                {freshness.icon} {freshnessText}
              </span>
            )}
            {(activity.registrationCount !== undefined) && (
              <span className="px-3 py-1 rounded-full text-[14px] font-medium bg-emerald-100 text-emerald-700">
                👥 {activity.registrationCount} 人报名
              </span>
            )}
          </div>
        </div>

        {/* Time card — prominent, senior-friendly */}
        <div className="bg-white rounded-2xl px-5 py-4 shadow-sm mb-4 flex items-center gap-4">
          <div className="text-[36px] leading-none shrink-0">🕐</div>
          <div className="flex-1 min-w-0">
            <div className="text-[14px] text-gray-400 mb-0.5">{t('activity.activityTime')}</div>
            {activity.isRecurring && recurringText ? (
              <>
                <div className="text-[22px] font-bold text-gray-900 leading-tight">
                  {isZh ? `每周 ${recurringText}` : `Every ${recurringText}`}
                </div>
                {hasTime && (
                  <div className="text-[19px] font-semibold text-emerald-700 mt-0.5">
                    {endTime ? `${startTime} - ${endTime}` : startTime}
                  </div>
                )}
              </>
            ) : hasTime ? (
              <>
                <div className="text-[22px] font-bold text-gray-900 leading-tight">
                  {fullDateFormatted}
                </div>
                <div className="text-[19px] font-semibold text-emerald-700 mt-0.5">
                  {endTime ? `${startTime} - ${endTime}` : startTime}
                </div>
              </>
            ) : (
              <div className="text-[20px] font-bold text-gray-400">{t('activity.timeTbd')}</div>
            )}
          </div>
        </div>

        {/* Key info row */}
        <div className="grid grid-cols-3 gap-3 mb-4">
          {activity.distance != null && (
            <div className="bg-white rounded-xl p-3 text-center shadow-sm">
              <div className="text-[16px] text-gray-400">📍</div>
              <div className="text-[18px] font-bold">{activity.distance.toFixed(1)}{t('common.km')}</div>
            </div>
          )}
          <div className="bg-white rounded-xl p-3 text-center shadow-sm">
            <div className="text-[16px] text-gray-400">🕐</div>
            <div className="text-[18px] font-bold">
              {startTime ? (endTime ? `${startTime}-${endTime}` : startTime) : (isZh ? '时间待定' : 'TBD')}
            </div>
            {recurringText && <div className="text-[13px] text-blue-600 mt-1">每{recurringText}</div>}
          </div>
          {activity.estimatedWalkMinutes != null && (
            <div className="bg-white rounded-xl p-3 text-center shadow-sm">
              <div className="text-[16px] text-gray-400">🚶</div>
              <div className="text-[18px] font-bold">{activity.estimatedWalkMinutes}{t('common.min')}</div>
            </div>
          )}
        </div>

        {/* Creator section (for user-created activities) */}
        {activity.isUserCreated && activity.createdBy && (
          <CreatorSection activity={activity} user={user} isZh={isZh} />
        )}

        {/* Registration section */}
        {(activity.isUserCreated || activity.requiresRegistration) && id && (
          <RegistrationSection
            activityId={id}
            user={user}
            activity={activity}
            isZh={isZh}
          />
        )}

        {/* Google Map */}
        {venueLat && venueLng && mapsApiKey && (
          <div className="rounded-2xl overflow-hidden mb-5 shadow-md" style={{ height: 280 }}>
            <APIProvider apiKey={mapsApiKey}>
              <Map
                defaultCenter={{ lat: venueLat, lng: venueLng }}
                defaultZoom={15}
                mapId="detail-map"
                style={{ width: '100%', height: '100%' }}
              >
                <AdvancedMarker position={{ lat: venueLat, lng: venueLng }} zIndex={5}>
                  <div className="flex flex-col items-center">
                    <div className="bg-red-600 text-white text-[13px] font-bold px-2 py-1 rounded-lg shadow-lg mb-1 whitespace-nowrap">
                      📍 {activity.venue?.nameZh || activity.venue?.name || activity.customAddress}
                    </div>
                    <div className="w-5 h-5 bg-red-600 rounded-full border-2 border-white shadow-lg" />
                  </div>
                </AdvancedMarker>
                {user.homeLatitude && user.homeLongitude && (
                  <AdvancedMarker position={{ lat: user.homeLatitude, lng: user.homeLongitude }} zIndex={4}>
                    <div className="flex flex-col items-center">
                      <div className="bg-blue-600 text-white text-[13px] font-bold px-2 py-1 rounded-lg shadow-lg mb-1">
                        🏠 {isZh ? '我家' : 'Home'}
                      </div>
                      <div className="w-5 h-5 bg-blue-600 rounded-full border-2 border-white shadow-lg" />
                    </div>
                  </AdvancedMarker>
                )}
              </Map>
            </APIProvider>
          </div>
        )}

        {/* Venue Info */}
        {activity.venue && (
          <div className="bg-white rounded-2xl p-4 shadow-sm mb-5 flex items-center gap-4">
            {activity.venue.photoUrl ? (
              <img src={activity.venue.photoUrl} alt="" className="w-16 h-16 object-cover rounded-xl shrink-0" loading="lazy" />
            ) : (
              <div className="w-16 h-16 bg-gray-100 rounded-xl shrink-0 flex items-center justify-center text-[28px]">📍</div>
            )}
            <div className="flex-1 min-w-0">
              <p className="text-[20px] font-bold text-[#1a1a1a]">{activity.venue.nameZh || activity.venue.name}</p>
              <p className="text-[15px] text-gray-500 truncate">{activity.venue.address}</p>
              <div className="flex items-center gap-3 mt-1">
                {activity.venue.googleRating && <span className="text-[15px] text-gray-600">⭐ {activity.venue.googleRating}</span>}
                {activity.venue.isAccessible && <span className="text-[15px]">♿</span>}
                {activity.venue.hasParking && <span className="text-[15px]">🅿️</span>}
              </div>
            </div>
          </div>
        )}

        {/* Custom address */}
        {!activity.venue && activity.customAddress && (
          <div className="bg-white rounded-2xl p-4 shadow-sm mb-5 flex items-center gap-3">
            <span className="text-[28px]">📍</span>
            <p className="text-[17px] text-gray-800">{activity.customAddress}</p>
          </div>
        )}

        {/* Transit section */}
        {(activity.venue || (venueLat && venueLng)) && (
          <div className="bg-white rounded-2xl p-5 shadow-sm mb-5" ref={transitSectionRef}>
            <h2 className="text-[22px] font-bold mb-3">{t('activity.howToGetThere')}</h2>
            <div className="flex gap-2 mb-4">
              {([
                { mode: 'transit' as TransitMode, icon: '🚌', label: t('activity.transit') },
                { mode: 'walking' as TransitMode, icon: '🚶', label: t('activity.walking') },
                { mode: 'cycling' as TransitMode, icon: '🚲', label: t('activity.cycling') },
                { mode: 'driving' as TransitMode, icon: '🚗', label: t('activity.driving') },
              ]).map((tab) => (
                <button
                  key={tab.mode}
                  onClick={() => setTransitMode(tab.mode)}
                  className={`flex-1 py-3 rounded-xl text-[17px] font-semibold transition-colors flex flex-col items-center gap-0.5 ${
                    transitMode === tab.mode ? 'bg-emerald-600 text-white' : 'bg-gray-100 text-gray-600'
                  }`}
                  style={{ minHeight: 56 }}
                >
                  <span className="text-[22px] leading-none">{tab.icon}</span>
                  <span>{tab.label}</span>
                </button>
              ))}
            </div>

            {transitMode === 'cycling' ? (
              <div>
                <div className="text-[24px] font-bold text-emerald-700 mb-1">
                  {cyclingEstimate != null ? `${cyclingEstimate}${t('common.min')}` : '--'}
                </div>
                {activity.distance != null && (
                  <div className="text-[16px] text-gray-500">{activity.distance.toFixed(1)} {t('common.km')}</div>
                )}
              </div>
            ) : transitLoading ? (
              <div className="text-center py-4 text-gray-400 animate-pulse">{t('common.loading')}</div>
            ) : currentTransitData ? (
              <div>
                <div className="text-[24px] font-bold text-emerald-700 mb-1">{currentTransitData.duration}</div>
                <div className="text-[16px] text-gray-500 mb-3">{currentTransitData.distance}</div>
                {currentTransitData.steps && currentTransitData.steps.length > 0 && (
                  <div className="space-y-3 mt-3 border-t border-gray-100 pt-3">
                    {currentTransitData.steps.map((step, i) => (
                      <div key={i} className="text-[17px] text-gray-700 flex items-start gap-2" style={{ lineHeight: 1.6 }}>
                        <span className="text-emerald-500 font-bold shrink-0 text-[16px] mt-0.5">{i + 1}.</span>
                        <div>
                          <span>{step.instruction}</span>
                          {step.duration && <span className="text-gray-400 ml-1 text-[15px]">({step.duration})</span>}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <button
                onClick={() => {
                  const fromLat = user.homeLatitude;
                  const fromLng = user.homeLongitude;
                  const fromStr = fromLat && fromLng ? `&fromLat=${fromLat}&fromLng=${fromLng}` : '';
                  navigate(`/navigate/${id}?mode=transit${fromStr}`);
                }}
                className="w-full bg-emerald-600 text-white text-[18px] font-bold py-4 rounded-xl active:bg-emerald-700"
                style={{ minHeight: 52 }}
              >
                🧭 {t('activity.navigateHere')}
              </button>
            )}
          </div>
        )}

        {/* Standard registration section — only show when there's an actual action */}
        {!activity.isUserCreated && (
          activity.registrationType === 'PHONE' && activity.registrationPhone ||
          activity.registrationType === 'ONLINE' && activity.registrationUrl ||
          activity.registrationType === 'IN_PERSON'
        ) && (
          <div className="bg-white rounded-2xl p-5 shadow-sm mb-5">
            <h2 className="text-[22px] font-bold mb-3">{t('activity.registration')}</h2>
            {activity.registrationType === 'PHONE' && activity.registrationPhone && (
              <div>
                <a
                  href={`tel:${activity.registrationPhone}`}
                  className="block w-full bg-emerald-600 text-white text-[20px] font-bold py-4 rounded-xl text-center active:bg-emerald-700 transition-colors mb-4"
                  style={{ minHeight: 56 }}
                >
                  📞 {t('activity.callNow')}: {activity.registrationPhone}
                </a>
                <div className="bg-gray-50 rounded-xl p-4">
                  <div className="text-[14px] text-gray-400 mb-2">📋 {t('activity.phoneScript')}</div>
                  <div className="text-[16px] text-gray-700 whitespace-pre-line bg-white rounded-lg p-3 border border-gray-200">
                    "{phoneScriptText}"
                  </div>
                </div>
              </div>
            )}
            {activity.registrationType === 'ONLINE' && activity.registrationUrl && (
              <a
                href={activity.registrationUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="block w-full bg-blue-600 text-white text-[20px] font-bold py-4 rounded-xl text-center active:bg-blue-700 transition-colors"
                style={{ minHeight: 56 }}
              >
                🌐 {t('activity.onlineRegButton')}
              </a>
            )}
            {activity.registrationType === 'IN_PERSON' && (
              <div className="bg-yellow-50 rounded-xl p-4">
                <div className="text-[18px] font-bold text-yellow-800 mb-1">📍 {t('activity.inPersonReg')}</div>
                <div className="text-[15px] text-yellow-700">{t('activity.inPersonRegText')}</div>
              </div>
            )}
          </div>
        )}

        {/* Description */}
        {(description || descriptionAlt) && (
          <div className="bg-white rounded-2xl p-5 shadow-sm mb-5">
            <h2 className="text-[22px] font-bold mb-3">{t('activity.description')}</h2>
            {description && <p className="text-[17px] text-gray-700 mb-3 whitespace-pre-line" style={{ lineHeight: 1.75 }}>{description}</p>}
            {descriptionAlt && descriptionAlt !== description && <p className="text-[15px] text-gray-400 whitespace-pre-line" style={{ lineHeight: 1.6 }}>{descriptionAlt}</p>}
          </div>
        )}

        {/* Check-in (after activity) */}
        {isPast && id && (
          <CheckinSection activityId={id} user={user} isZh={isZh} />
        )}

        {/* Feedback (after activity) */}
        {isPast && id && (
          <FeedbackSection activityId={id} user={user} isZh={isZh} />
        )}

        {/* Comments */}
        {id && (
          <CommentsSection activityId={id} user={user} isZh={isZh} />
        )}

        {/* Source link — only show for real scraped URLs, not AI-generated */}
        {activity.sourceUrl && activity.sourceUrl.startsWith('http') && !activity.sourceUrl.includes('ai_generated') && (
          <a
            href={activity.sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            className={`block w-full text-center font-bold rounded-xl mb-5 transition-colors ${
              !startTime || (!activity.isFree && !activity.price)
                ? 'bg-amber-500 text-white text-[20px] py-4 active:bg-amber-600'
                : 'bg-gray-100 text-gray-600 text-[16px] py-3 active:bg-gray-200'
            }`}
            style={{ minHeight: 48 }}
          >
            🔗 {isZh ? '查看活动原网站' : 'View original listing'}
          </a>
        )}

        {/* Source info — only show for real sources, hide AI-generated */}
        {activity.sourceName && freshness &&
         !activity.sourceName.toLowerCase().includes('ai') &&
         !activity.sourceName.toLowerCase().includes('generated') && (
          <div className="text-[14px] text-gray-400 text-center mb-3">
            ℹ️ {t('activity.source')}: {activity.sourceName} · {freshness.icon} {freshnessText}
          </div>
        )}

        {/* Share + Report */}
        <div className="flex flex-col items-center gap-2 mb-8">
          <button
            onClick={handleShare}
            className="text-[16px] text-emerald-600 font-medium"
            style={{ minHeight: 48 }}
          >
            📤 {t('activity.share')}
          </button>
          <button
            onClick={() => setShowReportModal(true)}
            disabled={reported}
            className="text-[14px] text-gray-400 underline"
            style={{ minHeight: 48 }}
          >
            {reported ? t('activity.reported') : `⚠️ ${t('activity.reportError')}`}
          </button>
        </div>
      </div>

      {/* Fixed bottom bar */}
      <div
        className="fixed bottom-0 left-0 right-0 z-30 bg-white border-t border-gray-200 px-4 py-3 shadow-[0_-2px_10px_rgba(0,0,0,0.05)]"
        style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
      >
        <div className="max-w-[640px] mx-auto flex gap-3">
          {/* Join my activities button */}
          <button
            onClick={() => {
              if (!activity) return;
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
            className={`shrink-0 text-[18px] font-bold py-4 px-4 rounded-xl transition-colors shadow-lg flex items-center justify-center gap-1 ${
              joined
                ? 'bg-emerald-100 text-emerald-700 border-2 border-emerald-400'
                : 'bg-gray-100 text-gray-700 active:bg-gray-200'
            }`}
            style={{ minHeight: 56, minWidth: 100 }}
          >
            {joined
              ? (isZh ? '已加入✓' : 'Joined✓')
              : (isZh ? '＋加入' : '＋Add')}
          </button>
          <button
            onClick={() => setShowNavModal(true)}
            className="flex-1 bg-emerald-600 text-white text-[20px] font-bold py-4 rounded-xl active:bg-emerald-700 transition-colors flex items-center justify-center gap-1 shadow-lg"
            style={{ minHeight: 56 }}
          >
            🧭 {t('activity.navigateHere')}
          </button>
          {user.homeLatitude && user.homeLongitude && (
            <button
              onClick={handleGoHome}
              className="bg-blue-600 text-white text-[20px] font-bold py-4 px-4 rounded-xl active:bg-blue-700 transition-colors flex items-center justify-center gap-1 shadow-lg"
              style={{ minHeight: 56, minWidth: 120 }}
            >
              🏠 {t('activity.goHome')}
            </button>
          )}
        </div>
      </div>

      {/* Nav modal */}
      {showNavModal && (
        <div className="fixed inset-0 z-50 bg-black/40" onClick={() => setShowNavModal(false)}>
          <div
            className="absolute bottom-0 left-0 right-0 bg-white rounded-t-3xl p-6"
            style={{ paddingBottom: 'env(safe-area-inset-bottom, 16px)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex justify-between items-center mb-5">
              <h3 className="text-[24px] font-bold">{isZh ? '选择出行方式' : 'Choose Travel Mode'}</h3>
              <button onClick={() => setShowNavModal(false)} className="text-gray-400 text-[28px]" style={{ minHeight: 48, minWidth: 48 }}>×</button>
            </div>
            <div className="space-y-3">
              <button
                onClick={() => { setShowNavModal(false); navigate(`/navigate/${id}?mode=transit`); }}
                className="w-full bg-emerald-600 text-white text-[22px] font-bold py-5 rounded-2xl active:bg-emerald-700 transition-colors flex items-center justify-center gap-3 shadow-lg"
                style={{ minHeight: 64 }}
              >
                🚌 {isZh ? '坐公交（推荐）' : 'Transit (Recommended)'}
              </button>
              <div className="flex gap-3">
                <button
                  onClick={() => { setShowNavModal(false); navigate(`/navigate/${id}?mode=walking`); }}
                  className="flex-1 bg-gray-100 text-gray-700 text-[18px] font-bold py-4 rounded-xl active:bg-gray-200 transition-colors"
                  style={{ minHeight: 56 }}
                >
                  🚶 {isZh ? '步行' : 'Walk'}
                </button>
                <button
                  onClick={() => { setShowNavModal(false); navigate(`/navigate/${id}?mode=driving`); }}
                  className="flex-1 bg-gray-100 text-gray-700 text-[18px] font-bold py-4 rounded-xl active:bg-gray-200 transition-colors"
                  style={{ minHeight: 56 }}
                >
                  🚗 {isZh ? '开车' : 'Drive'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Report modal */}
      {showReportModal && (
        <div className="fixed inset-0 z-50 bg-black/30" onClick={() => setShowReportModal(false)}>
          <div
            className="absolute bottom-0 left-0 right-0 bg-white rounded-t-3xl p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex justify-between items-center mb-4">
              <h3 className="text-[22px] font-bold">{isZh ? '反馈问题' : 'Report Issue'}</h3>
              <button onClick={() => setShowReportModal(false)} className="text-gray-400 text-[24px]" style={{ minHeight: 48, minWidth: 48 }}>×</button>
            </div>
            <div className="space-y-3">
              {[
                { reason: 'cancelled', label: isZh ? '活动已取消' : 'Activity cancelled' },
                { reason: 'wrong_time', label: isZh ? '时间有误' : 'Wrong time' },
                { reason: 'wrong_location', label: isZh ? '地点有误' : 'Wrong location' },
                { reason: 'other', label: isZh ? '其他' : 'Other' },
              ].map((opt) => (
                <button
                  key={opt.reason}
                  onClick={() => handleReportSubmit(opt.reason)}
                  className="w-full text-left text-[18px] py-4 px-5 rounded-xl bg-gray-50 active:bg-gray-100 transition-colors"
                  style={{ minHeight: 56 }}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      <Toast message={toastMessage} visible={showToast} onClose={() => setShowToast(false)} />
      <VoiceTranslator />
    </div>
  );
}
