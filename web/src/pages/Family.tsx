import { useState, useCallback } from 'react';
import { generateFamilyCode, bindFamily, getFamilySenior } from '../lib/api';
import Toast from '../components/Toast';

export default function Family() {
  const hasToken = !!localStorage.getItem('bc_token');

  // Senior mode state
  const [familyCode, setFamilyCode] = useState<string | null>(null);
  const [generatingCode, setGeneratingCode] = useState(false);

  // Family mode state
  const [code, setCode] = useState('');
  const [familyPhone, setFamilyPhone] = useState('');
  const [familyName, setFamilyName] = useState('');
  const [binding, setBinding] = useState(false);
  const [bound, setBound] = useState(false);
  const [seniorInfo, setSeniorInfo] = useState<any>(null);

  // Toast
  const [showToast, setShowToast] = useState(false);
  const [toastMessage, setToastMessage] = useState('');

  const showMsg = useCallback((msg: string) => {
    setToastMessage(msg);
    setShowToast(true);
  }, []);

  const handleGenerateCode = async () => {
    setGeneratingCode(true);
    try {
      const result = await generateFamilyCode();
      setFamilyCode(result.code);
    } catch {
      showMsg('生成关联码失败，请重试');
    } finally {
      setGeneratingCode(false);
    }
  };

  const handleBind = async () => {
    if (!code.trim() || !familyPhone.trim()) {
      showMsg('请输入关联码和手机号');
      return;
    }
    setBinding(true);
    try {
      await bindFamily({
        code: code.trim(),
        familyPhone: familyPhone.trim(),
        familyName: familyName.trim() || undefined,
      });
      setBound(true);
      // Fetch senior info
      try {
        const info = await getFamilySenior(familyPhone.trim());
        setSeniorInfo(info);
      } catch {
        // ok, binding succeeded
      }
      showMsg('关联成功！');
    } catch {
      showMsg('关联失败，请检查关联码');
    } finally {
      setBinding(false);
    }
  };

  return (
    <div className="pb-safe" style={{ backgroundColor: '#f5f5f0' }}>
      <div className="max-w-[640px] mx-auto px-4 pt-6">
        <h1 className="text-[26px] font-bold text-[#1a1a1a] mb-6">
          👨‍👩‍👧‍👦 家人关联
        </h1>

        {hasToken ? (
          /* Senior view */
          <div className="bg-white rounded-2xl p-6 shadow-sm mb-4">
            <h2 className="text-[20px] font-bold mb-3">生成关联码</h2>
            <p className="text-[16px] text-gray-500 mb-4">
              生成一个4位关联码，让家人输入此码来关联您的账号，查看您的活动记录和签到状态。
            </p>

            {familyCode ? (
              <div className="text-center py-6">
                <p className="text-[16px] text-gray-500 mb-2">您的关联码：</p>
                <p className="text-[48px] font-bold text-primary-600 tracking-widest">{familyCode}</p>
                <p className="text-[15px] text-gray-400 mt-3">让家人输入这个码来关联</p>
              </div>
            ) : (
              <button
                onClick={handleGenerateCode}
                disabled={generatingCode}
                className="w-full bg-primary-600 text-white text-[18px] font-bold py-4 rounded-xl disabled:opacity-50 active:bg-primary-700 transition-colors"
                style={{ minHeight: 56 }}
              >
                {generatingCode ? '生成中...' : '生成关联码'}
              </button>
            )}
          </div>
        ) : (
          /* Family member view */
          <div className="bg-white rounded-2xl p-6 shadow-sm mb-4">
            <h2 className="text-[20px] font-bold mb-3">关联长者</h2>
            {!bound ? (
              <>
                <p className="text-[16px] text-gray-500 mb-4">
                  输入长者提供的4位关联码，关联后可查看长者的活动记录和签到状态。
                </p>
                <div className="space-y-4">
                  <div>
                    <label className="block text-[16px] text-gray-600 mb-1">关联码</label>
                    <input
                      type="text"
                      maxLength={4}
                      value={code}
                      onChange={(e) => setCode(e.target.value)}
                      placeholder="输入4位关联码"
                      className="w-full border-2 border-gray-200 rounded-xl px-4 py-3 text-[20px] text-center tracking-widest outline-none focus:border-primary-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[16px] text-gray-600 mb-1">家人手机号</label>
                    <input
                      type="tel"
                      value={familyPhone}
                      onChange={(e) => setFamilyPhone(e.target.value)}
                      placeholder="您的手机号"
                      className="w-full border-2 border-gray-200 rounded-xl px-4 py-3 text-[18px] outline-none focus:border-primary-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[16px] text-gray-600 mb-1">称呼（可选）</label>
                    <input
                      type="text"
                      value={familyName}
                      onChange={(e) => setFamilyName(e.target.value)}
                      placeholder="例如：女儿、儿子"
                      className="w-full border-2 border-gray-200 rounded-xl px-4 py-3 text-[18px] outline-none focus:border-primary-500"
                    />
                  </div>
                  <button
                    onClick={handleBind}
                    disabled={binding}
                    className="w-full bg-primary-600 text-white text-[18px] font-bold py-4 rounded-xl disabled:opacity-50 active:bg-primary-700 transition-colors"
                    style={{ minHeight: 56 }}
                  >
                    {binding ? '关联中...' : '关联'}
                  </button>
                </div>
              </>
            ) : (
              <div>
                <div className="text-center py-4">
                  <span className="text-[40px]">✅</span>
                  <p className="text-[20px] font-bold text-green-600 mt-2">关联成功</p>
                </div>
                {seniorInfo && (
                  <div className="mt-4 space-y-3">
                    <div className="bg-gray-50 rounded-xl p-4">
                      <p className="text-[16px] text-gray-500">活动记录</p>
                      <p className="text-[20px] font-bold">{seniorInfo.monthlyActivities ?? 0} 次/月</p>
                    </div>
                    <div className="bg-gray-50 rounded-xl p-4">
                      <p className="text-[16px] text-gray-500">签到状态</p>
                      <p className="text-[20px] font-bold">连续 {seniorInfo.streak ?? 0} 天</p>
                    </div>
                    <div className="bg-gray-50 rounded-xl p-4">
                      <p className="text-[16px] text-gray-500">积分</p>
                      <p className="text-[20px] font-bold">{seniorInfo.points ?? 0} 分</p>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      <Toast message={toastMessage} visible={showToast} onClose={() => setShowToast(false)} />
    </div>
  );
}
