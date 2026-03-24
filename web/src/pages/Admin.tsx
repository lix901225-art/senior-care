import { useState, useEffect } from 'react';
import { adminGetStats, adminGetActivities, adminUpdateActivity, adminGetVenues } from '../lib/api';

export default function Admin() {
  const [pwd, setPwd] = useState(() => sessionStorage.getItem('admin_pwd') || '');
  const [isLoggedIn, setIsLoggedIn] = useState(!!sessionStorage.getItem('admin_pwd'));
  const [inputPwd, setInputPwd] = useState('');
  const [stats, setStats] = useState<any>(null);
  const [reportedActivities, setReportedActivities] = useState<any[]>([]);
  const [lowQualityVenues, setLowQualityVenues] = useState<any[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleLogin = async () => {
    const password = inputPwd.trim();
    if (!password) return;
    setLoading(true);
    setError('');
    try {
      const data = await adminGetStats(password);
      sessionStorage.setItem('admin_pwd', password);
      setPwd(password);
      setIsLoggedIn(true);
      setStats(data);
    } catch (e: any) {
      setError(e.message || 'Login failed');
    } finally {
      setLoading(false);
    }
  };

  const fetchData = async () => {
    if (!pwd) return;
    setLoading(true);
    try {
      const [statsData, reportedData, venuesData] = await Promise.all([
        adminGetStats(pwd),
        adminGetActivities(pwd, 1, true),
        adminGetVenues(pwd, true),
      ]);
      setStats(statsData);
      setReportedActivities(reportedData?.data || reportedData || []);
      setLowQualityVenues(venuesData?.data || venuesData || []);
    } catch (e: any) {
      if (e.message?.includes('401') || e.message?.includes('Unauthorized')) {
        sessionStorage.removeItem('admin_pwd');
        setIsLoggedIn(false);
        setPwd('');
      }
      setError(e.message || 'Failed to load data');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isLoggedIn && pwd) {
      fetchData();
    }
  }, [isLoggedIn, pwd]);

  const handleDeactivate = async (id: string) => {
    try {
      await adminUpdateActivity(pwd, id, { isActive: false });
      setReportedActivities((prev) => prev.filter((a) => a.id !== id));
    } catch (e: any) {
      setError(e.message || 'Failed to deactivate');
    }
  };

  const handleLogout = () => {
    sessionStorage.removeItem('admin_pwd');
    setPwd('');
    setIsLoggedIn(false);
    setStats(null);
    setReportedActivities([]);
    setLowQualityVenues([]);
  };

  if (!isLoggedIn) {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ backgroundColor: '#f5f5f0' }}>
        <div className="bg-white rounded-2xl p-8 shadow-sm max-w-[400px] w-full mx-4">
          <div className="text-center mb-6">
            <span className="text-[40px]">🔒</span>
            <h1 className="text-[24px] font-bold text-[#1a1a1a] mt-2">CareGo Admin</h1>
          </div>

          <input
            type="password"
            value={inputPwd}
            onChange={(e) => setInputPwd(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleLogin()}
            placeholder="Enter admin password"
            className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 text-[18px] outline-none focus:border-primary-500 mb-4"
            style={{ minHeight: 52, height: 52 }}
          />

          {error && <p className="text-red-500 text-[14px] mb-4">{error}</p>}

          <button
            onClick={handleLogin}
            disabled={loading}
            className="w-full bg-primary-600 text-white text-[18px] font-bold py-3 rounded-xl active:bg-primary-700 disabled:opacity-50"
            style={{ minHeight: 48 }}
          >
            {loading ? 'Loading...' : 'Login'}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen" style={{ backgroundColor: '#f5f5f0' }}>
      <div className="max-w-[800px] mx-auto px-4 py-6">
        {/* Header */}
        <div className="flex items-center justify-between mb-6">
          <h1 className="text-[24px] font-bold text-[#1a1a1a]">🔒 CareGo Admin</h1>
          <button
            onClick={handleLogout}
            className="text-[14px] text-gray-500 bg-gray-100 px-4 py-2 rounded-full"
          >
            Logout
          </button>
        </div>

        {error && (
          <div className="bg-red-50 text-red-600 p-4 rounded-xl mb-4 text-[14px]">{error}</div>
        )}

        {/* Stats Overview */}
        {stats && (
          <div className="bg-white rounded-2xl p-6 shadow-sm mb-6">
            <h2 className="text-[18px] font-bold text-[#1a1a1a] mb-4">统计概览</h2>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
              <div className="bg-gray-50 rounded-xl p-4 text-center">
                <p className="text-[24px] font-bold text-primary-700">{stats.userCount ?? stats.users ?? '-'}</p>
                <p className="text-[14px] text-gray-500">用户</p>
              </div>
              <div className="bg-gray-50 rounded-xl p-4 text-center">
                <p className="text-[24px] font-bold text-primary-700">{stats.activityCount ?? stats.activities ?? '-'}</p>
                <p className="text-[14px] text-gray-500">活动</p>
              </div>
              <div className="bg-gray-50 rounded-xl p-4 text-center">
                <p className="text-[24px] font-bold text-primary-700">{stats.venueCount ?? stats.venues ?? '-'}</p>
                <p className="text-[14px] text-gray-500">场馆</p>
              </div>
              <div className="bg-gray-50 rounded-xl p-4 text-center">
                <p className="text-[24px] font-bold text-primary-700">{stats.todayCheckins ?? '-'}</p>
                <p className="text-[14px] text-gray-500">今日签到</p>
              </div>
              <div className="bg-gray-50 rounded-xl p-4 text-center">
                <p className="text-[24px] font-bold text-primary-700">{stats.weeklyNewUsers ?? '-'}</p>
                <p className="text-[14px] text-gray-500">本周新用户</p>
              </div>
            </div>
          </div>
        )}

        {/* Reported Activities */}
        <div className="bg-white rounded-2xl p-6 shadow-sm mb-6">
          <h2 className="text-[18px] font-bold text-[#1a1a1a] mb-4">
            被举报活动 ({reportedActivities.length})
          </h2>
          {reportedActivities.length === 0 ? (
            <p className="text-gray-400 text-[16px]">没有被举报的活动</p>
          ) : (
            <div className="space-y-3">
              {reportedActivities.map((a: any) => (
                <div key={a.id} className="flex items-center justify-between bg-red-50 rounded-xl p-4">
                  <div>
                    <p className="text-[16px] font-medium text-[#1a1a1a]">{a.titleZh || a.title}</p>
                    <p className="text-[14px] text-red-500">举报 {a.reportCount ?? a.reports ?? 0} 次</p>
                  </div>
                  <button
                    onClick={() => handleDeactivate(a.id)}
                    className="bg-red-500 text-white text-[14px] font-medium px-4 py-2 rounded-xl active:bg-red-600"
                    style={{ minHeight: 36 }}
                  >
                    下架
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Low Quality Venues */}
        <div className="bg-white rounded-2xl p-6 shadow-sm mb-6">
          <h2 className="text-[18px] font-bold text-[#1a1a1a] mb-4">低质量场馆</h2>
          {lowQualityVenues.length === 0 ? (
            <p className="text-gray-400 text-[16px]">没有低质量场馆</p>
          ) : (
            <div className="space-y-3">
              {lowQualityVenues.map((v: any) => {
                const missing: string[] = [];
                if (!v.phone) missing.push('电话');
                if (!v.website) missing.push('网站');
                if (!v.nameZh) missing.push('中文名');
                return (
                  <div key={v.id} className="bg-yellow-50 rounded-xl p-4">
                    <p className="text-[16px] font-medium text-[#1a1a1a]">{v.nameZh || v.name}</p>
                    <p className="text-[14px] text-yellow-600">
                      评分 {v.qualityScore ?? v.score ?? '-'}{' '}
                      {missing.length > 0 && `缺: ${missing.join(', ')}`}
                    </p>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* User Distribution */}
        {stats?.usersByRegion && (
          <div className="bg-white rounded-2xl p-6 shadow-sm mb-6">
            <h2 className="text-[18px] font-bold text-[#1a1a1a] mb-4">用户分布</h2>
            <div className="space-y-2">
              {Object.entries(stats.usersByRegion as Record<string, number>).map(([region, count]) => (
                <div key={region} className="flex items-center justify-between bg-gray-50 rounded-xl px-4 py-3">
                  <span className="text-[16px] text-[#1a1a1a]">{region}</span>
                  <span className="text-[16px] font-bold text-primary-700">{count as number}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
