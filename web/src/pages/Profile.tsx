import { useState, useCallback, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { User } from '../types';
import type { MyActivitiesResponse } from '../types';
import { updateMe, geocodeAddress, getCheckinHistory, getMyStats, getLeaderboard, generateFamilyCode, getMyActivities } from '../lib/api';
import Toast from '../components/Toast';
import VoiceInput from '../components/VoiceInput';

const LANGUAGES = [
  { code: 'zh', flag: '🇨🇳', label: '中文（简体）', beta: false },
  { code: 'en', flag: '🇬🇧', label: 'English', beta: false },
  { code: 'yue', flag: '🇭🇰', label: '粵語（繁體）Beta', beta: true },
  { code: 'pa', flag: '🇮🇳', label: 'ਪੰਜਾਬੀ Beta', beta: true },
  { code: 'tl', flag: '🇵🇭', label: 'Filipino Beta', beta: true },
];

const REGIONS = ['Vancouver', 'Richmond', 'Burnaby', 'Surrey', 'Coquitlam', 'North Vancouver', 'Other'];

interface Props {
  user: User;
  onUserUpdate: (user: User) => void;
  onLogout: () => void;
}

export default function Profile({ user, onUserUpdate, onLogout }: Props) {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const isZh = i18n.language === 'zh' || i18n.language === 'yue';
  const [expandedSection, setExpandedSection] = useState<string | null>(null);
  const [address, setAddress] = useState(user.homeAddress || '');
  const [savingAddress, setSavingAddress] = useState(false);
  const [showSafety, setShowSafety] = useState(false);
  const [showToast, setShowToast] = useState(false);
  const [toastMessage, setToastMessage] = useState('');
  const [checkinDates, setCheckinDates] = useState<string[]>([]);
  const [myStats, setMyStats] = useState<{
    monthlyActivities: number;
    monthlyDistance: number;
    monthlyCheckins: number;
    totalPoints: number;
    recentActivities: { activityId: string; title: string; joinedAt: string }[];
  } | null>(null);
  const [loadingStats, setLoadingStats] = useState(true);
  const [leaderboard, setLeaderboard] = useState<{ rank: number; region: string; points: number; streak: number; label: string; weeklyPoints: number }[]>([]);
  const [userRank, setUserRank] = useState<number | null>(null);
  const [loadingLeaderboard, setLoadingLeaderboard] = useState(true);
  const [nickname, setNickname] = useState(user.nickname || '');
  const [savingNickname, setSavingNickname] = useState(false);
  const [familyCode, setFamilyCode] = useState<string | null>(user.familyCode || null);
  const [generatingCode, setGeneratingCode] = useState(false);
  const [emergencyName, setEmergencyName] = useState(user.emergencyName || '');
  const [emergencyPhone, setEmergencyPhone] = useState(user.emergencyPhone || '');
  const [safetyAlertEnabled, setSafetyAlertEnabled] = useState(user.safetyAlertEnabled || false);
  const [savingEmergency, setSavingEmergency] = useState(false);
  const [myActivities, setMyActivities] = useState<MyActivitiesResponse | null>(null);
  const [loadingMyActivities, setLoadingMyActivities] = useState(true);

  // Fetch checkin history
  useEffect(() => {
    getCheckinHistory(30)
      .then((res) => setCheckinDates(res.dates))
      .catch(() => {});
  }, []);

  // Fetch real stats
  useEffect(() => {
    setLoadingStats(true);
    getMyStats()
      .then(setMyStats)
      .catch(() => {})
      .finally(() => setLoadingStats(false));
  }, []);

  // Fetch my activities
  useEffect(() => {
    setLoadingMyActivities(true);
    getMyActivities()
      .then(setMyActivities)
      .catch(() => {})
      .finally(() => setLoadingMyActivities(false));
  }, []);

  // Fetch leaderboard
  useEffect(() => {
    setLoadingLeaderboard(true);
    getLeaderboard(user.region || undefined)
      .then((res) => {
        setLeaderboard(res.leaderboard);
        setUserRank(res.userRank);
      })
      .catch(() => {})
      .finally(() => setLoadingLeaderboard(false));
  }, [user.region]);

  const maskedPhone = user.phone.length >= 10
    ? `${user.phone.slice(0, 4)}-***-${user.phone.slice(-4)}`
    : user.phone;

  const showMessage = useCallback((msg: string) => {
    setToastMessage(msg);
    setShowToast(true);
  }, []);

  const handleToastClose = useCallback(() => {
    setShowToast(false);
  }, []);

  const toggleSection = (section: string) => {
    setExpandedSection(expandedSection === section ? null : section);
  };

  const handleLanguageChange = async (langCode: string) => {
    try {
      const updated = await updateMe({ language: langCode });
      i18n.changeLanguage(langCode);
      onUserUpdate(updated);
      setExpandedSection(null);
      showMessage(t('settings.saved'));
    } catch {
      // ignore
    }
  };

  const handleRegionChange = async (region: string) => {
    try {
      const updated = await updateMe({ region });
      onUserUpdate(updated);
      setExpandedSection(null);
      showMessage(t('settings.saved'));
    } catch {
      // ignore
    }
  };

  const handleSaveAddress = async () => {
    setSavingAddress(true);
    try {
      const geo = await geocodeAddress(address.trim());
      const updated = await updateMe({
        homeAddress: geo.formattedAddress,
        homeLatitude: geo.lat,
        homeLongitude: geo.lng,
      });
      setAddress(geo.formattedAddress);
      onUserUpdate(updated);
      setExpandedSection(null);
      showMessage(isZh ? '已保存！' : 'Saved!');
    } catch {
      showMessage(isZh ? '地址未找到，请重试' : 'Address not found, please try again');
    } finally {
      setSavingAddress(false);
    }
  };

  const handleUseCurrentLocation = () => {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const updated = await updateMe({
            homeLatitude: pos.coords.latitude,
            homeLongitude: pos.coords.longitude,
            homeAddress: isZh ? '当前位置' : 'Current location',
          });
          setAddress(isZh ? '当前位置' : 'Current location');
          onUserUpdate(updated);
          setExpandedSection(null);
          showMessage(isZh ? '已保存！' : 'Saved!');
        } catch {
          // ignore
        }
      },
      () => {
        showMessage(t('common.error'));
      }
    );
  };

  const handleSaveNickname = async () => {
    setSavingNickname(true);
    try {
      const updated = await updateMe({ nickname: nickname.trim() || null } as any);
      onUserUpdate(updated);
      showMessage(isZh ? '昵称已保存！' : 'Nickname saved!');
    } catch {
      showMessage(t('common.error'));
    } finally {
      setSavingNickname(false);
    }
  };

  const handleGenerateFamilyCode = async () => {
    setGeneratingCode(true);
    try {
      const result = await generateFamilyCode();
      setFamilyCode(result.code);
    } catch {
      showMessage(isZh ? '生成关联码失败' : 'Failed to generate code');
    } finally {
      setGeneratingCode(false);
    }
  };

  const handleSaveEmergency = async () => {
    setSavingEmergency(true);
    try {
      const updated = await updateMe({
        emergencyName: emergencyName.trim() || null,
        emergencyPhone: emergencyPhone.trim() || null,
        safetyAlertEnabled,
      } as any);
      onUserUpdate(updated);
      showMessage(isZh ? '已保存！' : 'Saved!');
    } catch {
      showMessage(t('common.error'));
    } finally {
      setSavingEmergency(false);
    }
  };

  // Build 7-day calendar
  const last7Days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - (6 - i));
    const dateStr = d.toISOString().split('T')[0];
    const dayLabel = ['日', '一', '二', '三', '四', '五', '六'][d.getDay()];
    const checkedIn = checkinDates.includes(dateStr);
    return { dateStr, dayLabel, dayNum: d.getDate(), checkedIn };
  });

  const statsActivities = myStats?.monthlyActivities ?? 0;
  const statsDistance = myStats?.monthlyDistance ?? 0;
  const statsCheckins = myStats?.monthlyCheckins ?? user.streak;

  return (
    <div className="pb-safe" style={{ backgroundColor: '#f5f5f0' }}>
      <div className="max-w-[640px] mx-auto px-4 pt-6">
        {/* Header */}
        <div className="flex items-center gap-4 mb-6">
          <div className="w-16 h-16 rounded-full bg-gradient-to-br from-primary-200 to-primary-400 flex items-center justify-center text-[28px] shrink-0">
            👤
          </div>
          <div>
            <h1 className="text-[24px] font-bold text-[#1a1a1a]">{user.nickname || `${user.region || 'Vancouver'}长者`}</h1>
            <p className="text-[14px] text-gray-400">{maskedPhone}</p>
            <p className="text-[16px] text-gray-500">
              🏅 {user.points} {t('home.points')} · 🔥 {t('profile.streakDays', { days: user.streak })}
            </p>
          </div>
        </div>

        {/* Monthly Stats card */}
        <div className="bg-white rounded-2xl p-5 shadow-sm mb-4">
          <h2 className="text-[20px] font-bold mb-4">{t('profile.monthlyStats')}</h2>
          {loadingStats ? (
            <div className="text-center py-4 text-gray-400 animate-pulse">{t('common.loading')}</div>
          ) : (
            <div className="grid grid-cols-3 gap-3 text-center">
              <div className="bg-primary-50 rounded-xl p-3">
                <div className="text-[24px]">📋</div>
                <div className="text-[14px] text-gray-600 mt-1">{t('profile.activitiesJoined', { count: statsActivities })}</div>
              </div>
              <div className="bg-blue-50 rounded-xl p-3">
                <div className="text-[24px]">🚶</div>
                <div className="text-[14px] text-gray-600 mt-1">{t('profile.distanceWalked', { km: statsDistance })}</div>
              </div>
              <div className="bg-yellow-50 rounded-xl p-3">
                <div className="text-[24px]">📅</div>
                <div className="text-[14px] text-gray-600 mt-1">{t('profile.checkinDays', { days: statsCheckins })}</div>
              </div>
            </div>
          )}

          {/* Recent activities */}
          {myStats?.recentActivities && myStats.recentActivities.length > 0 && (
            <div className="mt-4">
              <h3 className="text-[16px] font-medium text-gray-600 mb-2">
                {isZh ? '最近参加的活动' : 'Recent Activities'}
              </h3>
              <div className="space-y-2">
                {myStats.recentActivities.map((ra) => (
                  <div key={ra.activityId + ra.joinedAt} className="flex items-center justify-between bg-gray-50 rounded-xl px-4 py-3">
                    <span className="text-[15px] text-gray-700 truncate flex-1">{ra.title}</span>
                    <span className="text-[13px] text-gray-400 shrink-0 ml-2">
                      {new Date(ra.joinedAt).toLocaleDateString(isZh ? 'zh-CN' : 'en-CA', { month: 'short', day: 'numeric' })}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 7-day checkin calendar */}
          <div className="mt-4">
            <h3 className="text-[16px] font-medium text-gray-600 mb-2">
              {isZh ? '最近7天签到' : 'Last 7 days'}
            </h3>
            <div className="flex gap-2 justify-between">
              {last7Days.map((day) => (
                <div key={day.dateStr} className="flex flex-col items-center gap-1">
                  <span className="text-[13px] text-gray-400">{isZh ? `周${day.dayLabel}` : day.dayLabel}</span>
                  <span className="text-[13px] text-gray-500">{day.dayNum}</span>
                  <span className="text-[18px]">
                    {day.checkedIn ? '✅' : '⬜'}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Leaderboard card */}
        <div className="bg-white rounded-2xl p-5 shadow-sm mb-4">
          <h2 className="text-[20px] font-bold mb-1">🏆 {t('profile.leaderboard')}</h2>
          <p className="text-[14px] text-gray-400 mb-4">
            {t('profile.leaderboardSub', { region: user.region ? t(`regions.${user.region}`, user.region) : 'Vancouver' })}
          </p>
          {loadingLeaderboard ? (
            <div className="text-center py-4 text-gray-400 animate-pulse">{t('common.loading')}</div>
          ) : leaderboard.length === 0 ? (
            <div className="text-center py-4 text-gray-400">{isZh ? '暂无排行数据' : 'No leaderboard data yet'}</div>
          ) : (
            <div className="space-y-2">
              {leaderboard.map((entry) => {
                const rankEmoji = entry.rank === 1 ? '🥇' : entry.rank === 2 ? '🥈' : entry.rank === 3 ? '🥉' : `#${entry.rank}`;
                const bgColor = entry.rank === 1 ? 'bg-yellow-50' : entry.rank === 2 ? 'bg-gray-50' : entry.rank === 3 ? 'bg-orange-50' : 'bg-gray-50';
                const textColor = entry.rank === 1 ? 'text-yellow-700' : entry.rank === 2 ? 'text-gray-600' : entry.rank === 3 ? 'text-orange-700' : 'text-gray-600';
                return (
                  <div key={entry.rank} className={`flex items-center justify-between ${bgColor} rounded-xl px-4 py-3`}>
                    <span className="text-[18px]">
                      {rankEmoji} {entry.label}
                      {entry.streak > 0 && <span className="text-[14px] text-gray-400 ml-2">🔥{entry.streak}</span>}
                    </span>
                    <span className={`text-[16px] font-bold ${textColor}`}>{entry.weeklyPoints}{t('home.points')}</span>
                  </div>
                );
              })}
            </div>
          )}
          {userRank != null && (
            <div className="w-full text-center text-[15px] text-primary-600 font-medium mt-3 py-2">
              {isZh ? `您排第${userRank}名` : `You are #${userRank}`}
            </div>
          )}
        </div>

        {/* My Created Activities */}
        <div className="bg-white rounded-2xl shadow-sm mb-4 overflow-hidden">
          <button
            onClick={() => toggleSection('myCreated')}
            className="w-full flex items-center justify-between p-5 text-left active:bg-gray-50"
            style={{ minHeight: 64 }}
          >
            <div>
              <span className="text-[20px] font-bold">✏️ {isZh ? '我发起的活动' : 'My Created Activities'}</span>
              {!loadingMyActivities && (
                <span className="ml-2 text-[15px] text-gray-400">
                  ({myActivities?.created?.length ?? 0})
                </span>
              )}
            </div>
            <span className="text-[18px] text-gray-400">{expandedSection === 'myCreated' ? '▾' : '›'}</span>
          </button>
          {expandedSection === 'myCreated' && (
            <div className="px-4 pb-4">
              {loadingMyActivities ? (
                <div className="text-center py-4 text-gray-400 animate-pulse text-[16px]">{t('common.loading')}</div>
              ) : !myActivities?.created?.length ? (
                <div className="text-center py-6">
                  <div className="text-[48px] mb-2">📝</div>
                  <p className="text-[17px] text-gray-500 mb-4">
                    {isZh ? '还没有发起过活动' : 'No activities created yet'}
                  </p>
                  <button
                    onClick={() => navigate('/activities/create')}
                    className="bg-emerald-600 text-white text-[17px] font-bold px-6 py-3 rounded-xl"
                    style={{ minHeight: 48 }}
                  >
                    ✏️ {isZh ? '发起活动' : 'Create Activity'}
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  {myActivities.created.map((a) => (
                    <button
                      key={a.id}
                      onClick={() => navigate(`/activities/${a.id}`)}
                      className="w-full text-left bg-gray-50 rounded-2xl p-4 active:bg-gray-100"
                      style={{ minHeight: 72 }}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex-1 min-w-0">
                          <p className="text-[17px] font-bold text-gray-800 truncate">
                            {isZh ? (a.titleZh || a.title) : a.title}
                          </p>
                          <p className="text-[15px] text-gray-500 mt-1">
                            🕐 {new Date(a.startTime).toLocaleDateString(isZh ? 'zh-CN' : 'en-CA', { month: 'short', day: 'numeric', weekday: 'short' })}
                          </p>
                          {a.registrationCount != null && (
                            <p className="text-[15px] text-emerald-600 mt-1">
                              👥 {a.registrationCount} {isZh ? '人报名' : 'registered'}
                            </p>
                          )}
                        </div>
                        <span className="text-gray-300 text-[18px] shrink-0">→</span>
                      </div>
                    </button>
                  ))}
                  <button
                    onClick={() => navigate('/activities/create')}
                    className="w-full bg-emerald-50 text-emerald-700 text-[17px] font-bold py-3 rounded-xl"
                    style={{ minHeight: 48 }}
                  >
                    + {isZh ? '再发起一个活动' : 'Create Another Activity'}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* My Registered Activities */}
        <div className="bg-white rounded-2xl shadow-sm mb-4 overflow-hidden">
          <button
            onClick={() => toggleSection('myRegistered')}
            className="w-full flex items-center justify-between p-5 text-left active:bg-gray-50"
            style={{ minHeight: 64 }}
          >
            <div>
              <span className="text-[20px] font-bold">🎫 {isZh ? '我报名的活动' : 'My Registrations'}</span>
              {!loadingMyActivities && (
                <span className="ml-2 text-[15px] text-gray-400">
                  ({myActivities?.registered?.length ?? 0})
                </span>
              )}
            </div>
            <span className="text-[18px] text-gray-400">{expandedSection === 'myRegistered' ? '▾' : '›'}</span>
          </button>
          {expandedSection === 'myRegistered' && (
            <div className="px-4 pb-4">
              {loadingMyActivities ? (
                <div className="text-center py-4 text-gray-400 animate-pulse text-[16px]">{t('common.loading')}</div>
              ) : !myActivities?.registered?.length ? (
                <div className="text-center py-6">
                  <div className="text-[48px] mb-2">🎫</div>
                  <p className="text-[17px] text-gray-500 mb-4">
                    {isZh ? '还没有报名任何活动' : 'No registrations yet'}
                  </p>
                  <button
                    onClick={() => navigate('/nearby')}
                    className="bg-emerald-600 text-white text-[17px] font-bold px-6 py-3 rounded-xl"
                    style={{ minHeight: 48 }}
                  >
                    📍 {isZh ? '找附近活动' : 'Find Activities'}
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  {myActivities.registered.map((a) => {
                    const isPast = new Date(a.startTime) < new Date();
                    return (
                      <button
                        key={a.id}
                        onClick={() => navigate(`/activities/${a.id}`)}
                        className="w-full text-left bg-gray-50 rounded-2xl p-4 active:bg-gray-100"
                        style={{ minHeight: 72 }}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex-1 min-w-0">
                            <p className="text-[17px] font-bold text-gray-800 truncate">
                              {isZh ? (a.titleZh || a.title) : a.title}
                            </p>
                            <p className="text-[15px] text-gray-500 mt-1">
                              🕐 {new Date(a.startTime).toLocaleDateString(isZh ? 'zh-CN' : 'en-CA', { month: 'short', day: 'numeric', weekday: 'short' })}
                              {' '}
                              {new Date(a.startTime).toLocaleTimeString(isZh ? 'zh-CN' : 'en-CA', { hour: '2-digit', minute: '2-digit' })}
                            </p>
                            {isPast && (
                              <p className="text-[14px] text-gray-400 mt-1">
                                {isZh ? '已结束' : 'Ended'}
                              </p>
                            )}
                          </div>
                          <span className="text-gray-300 text-[18px] shrink-0">→</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Nickname & Family Code */}
        <div className="bg-white rounded-2xl shadow-sm mb-4 divide-y divide-gray-100 overflow-hidden">
          {/* Nickname */}
          <div>
            <button
              onClick={() => toggleSection('nickname')}
              className="w-full flex items-center justify-between p-5 text-left active:bg-gray-50"
              style={{ minHeight: 64, height: 64 }}
            >
              <span className="text-[18px]">✏️ {isZh ? '昵称设置' : 'Nickname'}</span>
              <span className="text-[16px] text-gray-400">
                {user.nickname || `${user.region || 'Vancouver'}长者`} ›
              </span>
            </button>
            {expandedSection === 'nickname' && (
              <div className="px-4 pb-4">
                <div className="flex items-center gap-2 mb-3">
                  <input
                    type="text"
                    value={nickname}
                    onChange={(e) => setNickname(e.target.value)}
                    placeholder={`${user.region || 'Vancouver'}长者`}
                    className="flex-1 border-2 border-gray-200 rounded-xl px-4 py-3 text-[18px] outline-none focus:border-primary-500"
                  />
                </div>
                <button
                  onClick={handleSaveNickname}
                  disabled={savingNickname}
                  className="w-full bg-primary-600 text-white text-[18px] font-bold py-3 rounded-xl disabled:opacity-50 active:bg-primary-700 transition-colors"
                  style={{ minHeight: 52 }}
                >
                  {savingNickname ? t('common.loading') : t('settings.save')}
                </button>
              </div>
            )}
          </div>

          {/* Family code */}
          <div>
            <button
              onClick={() => toggleSection('familyCode')}
              className="w-full flex items-center justify-between p-5 text-left active:bg-gray-50"
              style={{ minHeight: 64, height: 64 }}
            >
              <span className="text-[18px]">👨‍👩‍👧‍👦 {isZh ? '家人关联码' : 'Family Code'}</span>
              <span className="text-[16px] text-gray-400">
                {familyCode || (isZh ? '未生成' : 'Not set')} ›
              </span>
            </button>
            {expandedSection === 'familyCode' && (
              <div className="px-4 pb-4">
                {familyCode ? (
                  <div className="text-center py-4">
                    <p className="text-[16px] text-gray-500 mb-2">{isZh ? '您的关联码：' : 'Your family code:'}</p>
                    <p className="text-[40px] font-bold text-primary-600 tracking-widest">{familyCode}</p>
                    <p className="text-[14px] text-gray-400 mt-2">{isZh ? '让家人输入此码' : 'Share this code with family'}</p>
                  </div>
                ) : (
                  <button
                    onClick={handleGenerateFamilyCode}
                    disabled={generatingCode}
                    className="w-full bg-primary-600 text-white text-[18px] font-bold py-3 rounded-xl disabled:opacity-50 active:bg-primary-700 transition-colors"
                    style={{ minHeight: 52 }}
                  >
                    {generatingCode ? t('common.loading') : (isZh ? '生成家人关联码' : 'Generate Family Code')}
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Settings list */}
        <div className="bg-white rounded-2xl shadow-sm mb-4 divide-y divide-gray-100 overflow-hidden">
          {/* Language */}
          <div>
            <button
              onClick={() => toggleSection('language')}
              className="w-full flex items-center justify-between p-5 text-left active:bg-gray-50"
              style={{ minHeight: 64, height: 64 }}
            >
              <span className="text-[18px]">🌐 {t('profile.language')}</span>
              <span className="text-[16px] text-gray-400">
                {LANGUAGES.find((l) => l.code === user.language)?.label || user.language} ›
              </span>
            </button>
            {expandedSection === 'language' && (
              <div className="px-4 pb-4 space-y-2">
                {LANGUAGES.map((lang) => (
                  <button
                    key={lang.code}
                    onClick={() => handleLanguageChange(lang.code)}
                    className={`w-full text-left text-[18px] py-3 px-4 rounded-xl transition-colors flex items-center gap-3 ${
                      user.language === lang.code ? 'bg-primary-50 text-primary-700 font-bold' : 'active:bg-gray-50'
                    }`}
                    style={{ minHeight: 52 }}
                  >
                    <span className="text-[22px]">{lang.flag}</span>
                    {lang.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Home location */}
          <div>
            <button
              onClick={() => toggleSection('home')}
              className="w-full flex items-center justify-between p-5 text-left active:bg-gray-50"
              style={{ minHeight: 64, height: 64 }}
            >
              <span className="text-[18px]">📍 {t('profile.homeLocation')}</span>
              <span className="text-[16px] text-gray-400 truncate ml-4 max-w-[200px]">
                {user.homeAddress || t('profile.notSet')} ›
              </span>
            </button>
            {expandedSection === 'home' && (
              <div className="px-4 pb-4">
                <div className="flex items-center gap-2 mb-3">
                  <input
                    type="text"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder={t('home.enterAddress')}
                    className="flex-1 border-2 border-gray-200 rounded-xl px-4 py-3 text-[18px] outline-none focus:border-primary-500"
                  />
                  <VoiceInput
                    onResult={(text) => setAddress(text)}
                    language={i18n.language === 'zh' ? 'zh-CN' : 'en-CA'}
                  />
                </div>
                <button
                  onClick={handleSaveAddress}
                  disabled={!address.trim() || savingAddress}
                  className="w-full bg-primary-600 text-white text-[18px] font-bold py-3 rounded-xl disabled:opacity-50 active:bg-primary-700 transition-colors mb-3"
                  style={{ minHeight: 52 }}
                >
                  {savingAddress ? t('common.loading') : t('settings.save')}
                </button>
                <button
                  onClick={handleUseCurrentLocation}
                  className="w-full bg-gray-100 text-gray-700 text-[18px] font-medium py-3 rounded-xl active:bg-gray-200 transition-colors"
                  style={{ minHeight: 52 }}
                >
                  📍 {t('home.useCurrentLocation')}
                </button>
              </div>
            )}
          </div>

          {/* Region */}
          <div>
            <button
              onClick={() => toggleSection('region')}
              className="w-full flex items-center justify-between p-5 text-left active:bg-gray-50"
              style={{ minHeight: 64, height: 64 }}
            >
              <span className="text-[18px]">📍 {t('profile.region')}</span>
              <span className="text-[16px] text-gray-400">
                {user.region ? t(`regions.${user.region}`, user.region) : t('profile.notSet')} ›
              </span>
            </button>
            {expandedSection === 'region' && (
              <div className="px-4 pb-4 space-y-2">
                {REGIONS.map((r) => (
                  <button
                    key={r}
                    onClick={() => handleRegionChange(r)}
                    className={`w-full text-left text-[18px] py-3 px-4 rounded-xl transition-colors ${
                      user.region === r ? 'bg-primary-50 text-primary-700 font-bold' : 'active:bg-gray-50'
                    }`}
                    style={{ minHeight: 52 }}
                  >
                    {t(`regions.${r}`, r)}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* About */}
          <div className="p-5 flex items-center" style={{ minHeight: 64, height: 64 }}>
            <span className="text-[18px] text-gray-400">ℹ️ {t('profile.version')}</span>
          </div>
        </div>

        {/* Safety section */}
        <div className="bg-white rounded-2xl shadow-sm mb-4 overflow-hidden">
          <button
            onClick={() => setShowSafety(!showSafety)}
            className="w-full flex items-center justify-between p-5 text-left"
            style={{ minHeight: 52 }}
          >
            <span className="text-[16px] text-gray-500">🔒 {t('profile.safety')}</span>
            <span className="text-gray-400">{showSafety ? '▾' : '›'}</span>
          </button>
          {showSafety && (
            <div className="px-5 pb-5 space-y-4">
              {/* Emergency contact name */}
              <div>
                <label className="block text-[16px] text-gray-600 mb-1">
                  📞 {isZh ? '紧急联系人姓名' : 'Emergency Contact Name'}
                </label>
                <input
                  type="text"
                  value={emergencyName}
                  onChange={(e) => setEmergencyName(e.target.value)}
                  placeholder={isZh ? '例如：张三' : 'e.g. Jane Doe'}
                  className="w-full border-2 border-gray-200 rounded-xl px-4 py-3 text-[18px] outline-none focus:border-primary-500"
                />
              </div>

              {/* Emergency contact phone */}
              <div>
                <label className="block text-[16px] text-gray-600 mb-1">
                  📱 {isZh ? '紧急联系人手机号' : 'Emergency Contact Phone'}
                </label>
                <input
                  type="tel"
                  value={emergencyPhone}
                  onChange={(e) => setEmergencyPhone(e.target.value)}
                  placeholder={isZh ? '手机号' : 'Phone number'}
                  className="w-full border-2 border-gray-200 rounded-xl px-4 py-3 text-[18px] outline-none focus:border-primary-500"
                />
              </div>

              {/* Safety alert toggle */}
              <div className="flex items-center justify-between">
                <span className="text-[16px] text-gray-600">{isZh ? '开启安全提醒' : 'Enable Safety Alerts'}</span>
                <button
                  onClick={() => setSafetyAlertEnabled(!safetyAlertEnabled)}
                  className={`w-12 h-7 rounded-full relative transition-colors ${safetyAlertEnabled ? 'bg-primary-500' : 'bg-gray-200'}`}
                >
                  <div className={`absolute top-1 w-5 h-5 bg-white rounded-full shadow-sm transition-transform ${safetyAlertEnabled ? 'left-6' : 'left-1'}`} />
                </button>
              </div>
              <p className="text-[13px] text-gray-400">
                {isZh
                  ? '开启后，如果您参加活动后超过30分钟未签到，系统会自动通知您的紧急联系人'
                  : 'When enabled, your emergency contact will be notified if you haven\'t checked in within 30 minutes after an activity'}
              </p>

              {/* Save emergency settings */}
              <button
                onClick={handleSaveEmergency}
                disabled={savingEmergency}
                className="w-full bg-primary-600 text-white text-[18px] font-bold py-3 rounded-xl disabled:opacity-50 active:bg-primary-700 transition-colors"
                style={{ minHeight: 52 }}
              >
                {savingEmergency ? t('common.loading') : t('settings.save')}
              </button>
            </div>
          )}
        </div>

        {/* Quick Links */}
        <div className="space-y-1 mb-6">
          <Link to="/benefits" className="flex items-center gap-3 bg-white rounded-2xl p-4 shadow-sm active:bg-gray-50" style={{ minHeight: 56 }}>
            <span className="text-[24px]">🏛</span>
            <span className="text-[18px]">{t('benefits.title')}</span>
            <span className="ml-auto text-gray-300">→</span>
          </Link>
          <Link to="/family" className="flex items-center gap-3 bg-white rounded-2xl p-4 shadow-sm active:bg-gray-50" style={{ minHeight: 56 }}>
            <span className="text-[24px]">👨‍👩‍👧</span>
            <span className="text-[18px]">{t('family.title')}</span>
            <span className="ml-auto text-gray-300">→</span>
          </Link>
          <button
            onClick={() => {
              const favs = JSON.parse(localStorage.getItem('bc_favorites') || '[]');
              if (favs.length === 0) {
                alert(t('favorites.empty', '暂无收藏'));
              } else {
                window.location.href = '/activities?favorites=true';
              }
            }}
            className="flex items-center gap-3 bg-white rounded-2xl p-4 shadow-sm active:bg-gray-50 w-full text-left"
            style={{ minHeight: 56 }}
          >
            <span className="text-[24px]">⭐</span>
            <span className="text-[18px]">{t('favorites.title', '我的收藏')}</span>
            <span className="ml-auto text-gray-300">→</span>
          </button>
        </div>

        {/* Logout */}
        <button
          onClick={onLogout}
          className="w-full text-red-500 text-[18px] font-medium py-4 text-center active:bg-red-50 rounded-2xl bg-white shadow-sm mb-8"
          style={{ minHeight: 56, height: 56 }}
        >
          {t('profile.logout')}
        </button>
      </div>

      <Toast message={toastMessage} visible={showToast} onClose={handleToastClose} />
    </div>
  );
}
