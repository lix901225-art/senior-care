import { useState, useRef, useCallback, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { sendCode, verifyCode, updateMe } from '../lib/api';
import type { User } from '../types';
import VoiceInput from '../components/VoiceInput';

interface Props {
  onLogin: (token: string, user: User) => void;
}

const LANGUAGES = [
  { code: 'zh', flag: '🇨🇳', label: '中文（简体）' },
  { code: 'en', flag: '🇬🇧', label: 'English' },
  { code: 'yue', flag: '🇭🇰', label: '粵語（繁體）' },
  { code: 'pa', flag: '🇮🇳', label: 'ਪੰਜਾਬੀ (Punjabi)' },
  { code: 'tl', flag: '🇵🇭', label: 'Filipino' },
];

const REGIONS = [
  'Vancouver', 'Richmond', 'Burnaby', 'Surrey',
  'Coquitlam', 'North Vancouver',
];

// Persist login state across page reloads (mobile app switching)
function saveLoginState(state: Record<string, unknown>) {
  try { sessionStorage.setItem('bc_login', JSON.stringify(state)); } catch {}
}
function loadLoginState(): Record<string, unknown> | null {
  try {
    const raw = sessionStorage.getItem('bc_login');
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}
function clearLoginState() {
  try { sessionStorage.removeItem('bc_login'); } catch {}
}

export default function Login({ onLogin }: Props) {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();

  // Restore state from sessionStorage on mount
  const restored = loadLoginState();

  const [step, setStep] = useState<number>((restored?.step as number) || 1);
  const [phone, setPhone] = useState<string>((restored?.phone as string) || '');
  const [code, setCode] = useState<string[]>((restored?.code as string[]) || ['', '', '', '', '', '']);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [countdown, setCountdown] = useState<number>((restored?.countdown as number) || 0);
  const [savedToken, setSavedToken] = useState<string>((restored?.savedToken as string) || '');
  const [savedUser, setSavedUser] = useState<User | null>((restored?.savedUser as User) || null);
  const [selectedLanguage, setSelectedLanguage] = useState<string>((restored?.selectedLanguage as string) || '');
  const codeRefs = useRef<(HTMLInputElement | null)[]>([]);

  // Persist state to sessionStorage on every change
  useEffect(() => {
    saveLoginState({ step, phone, code, countdown, savedToken, savedUser, selectedLanguage });
  }, [step, phone, code, countdown, savedToken, savedUser, selectedLanguage]);

  // If we restored to step 2, focus the first empty code input
  useEffect(() => {
    if (step === 2) {
      const firstEmpty = code.findIndex(c => !c);
      const idx = firstEmpty >= 0 ? firstEmpty : 0;
      setTimeout(() => codeRefs.current[idx]?.focus(), 200);
    }
  }, []); // Only on mount

  // Countdown timer
  useEffect(() => {
    if (countdown <= 0) return;
    const timer = setInterval(() => setCountdown((c) => {
      const next = c - 1;
      return next;
    }), 1000);
    return () => clearInterval(timer);
  }, [countdown]);

  const formatPhone = (raw: string) => {
    const digits = raw.replace(/\D/g, '').slice(0, 10);
    if (digits.length <= 3) return digits;
    if (digits.length <= 6) return `(${digits.slice(0, 3)}) ${digits.slice(3)}`;
    return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`;
  };

  const rawDigits = phone.replace(/\D/g, '');

  const handleSendCode = async () => {
    if (rawDigits.length !== 10) return;
    setLoading(true);
    setError('');
    try {
      await sendCode(`+1${rawDigits}`);
      setStep(2);
      setCountdown(45);
      setTimeout(() => codeRefs.current[0]?.focus(), 100);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      setError(msg || t('login.sendFailed'));
    } finally {
      setLoading(false);
    }
  };

  const handleVerify = useCallback(async (fullCode?: string) => {
    const codeStr = fullCode || code.join('');
    if (codeStr.length !== 6) return;
    setLoading(true);
    setError('');
    try {
      const result = await verifyCode(`+1${rawDigits}`, codeStr);
      setSavedToken(result.token);
      setSavedUser(result.user);
      if (!result.user.language || result.user.language === 'zh') {
        setStep(3);
      } else {
        clearLoginState();
        onLogin(result.token, result.user);
        navigate('/');
      }
    } catch {
      setError(t('login.verifyFailed'));
      setCode(['', '', '', '', '', '']);
      codeRefs.current[0]?.focus();
    } finally {
      setLoading(false);
    }
  }, [code, rawDigits, t, onLogin, navigate]);

  const handleCodeInput = useCallback((index: number, value: string) => {
    if (!/^\d*$/.test(value)) return;
    const newCode = [...code];
    newCode[index] = value.slice(-1);
    setCode(newCode);

    if (value && index < 5) {
      codeRefs.current[index + 1]?.focus();
    }

    if (value && index === 5) {
      const fullCode = newCode.join('');
      if (fullCode.length === 6) {
        handleVerify(fullCode);
      }
    }
  }, [code, handleVerify]);

  const handleCodeKeyDown = (index: number, e: React.KeyboardEvent) => {
    if (e.key === 'Backspace' && !code[index] && index > 0) {
      codeRefs.current[index - 1]?.focus();
    }
  };

  // Handle paste (user copies code from SMS notification)
  const handleCodePaste = useCallback((e: React.ClipboardEvent) => {
    e.preventDefault();
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
    if (pasted.length === 6) {
      const newCode = pasted.split('');
      setCode(newCode);
      handleVerify(pasted);
    }
  }, [handleVerify]);

  const handleResend = async () => {
    if (countdown > 0) return;
    setLoading(true);
    try {
      await sendCode(`+1${rawDigits}`);
      setCountdown(45);
      setCode(['', '', '', '', '', '']);
      codeRefs.current[0]?.focus();
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      setError(msg || t('login.sendFailed'));
    } finally {
      setLoading(false);
    }
  };

  const handleLanguageSelect = (langCode: string) => {
    setSelectedLanguage(langCode);
    i18n.changeLanguage(langCode);
    setStep(4);
  };

  const handleRegionSelect = async (region: string) => {
    setLoading(true);
    try {
      const updated = await updateMe({ language: selectedLanguage, region });
      clearLoginState();
      onLogin(savedToken, updated);
      navigate('/');
    } catch {
      clearLoginState();
      if (savedUser) {
        onLogin(savedToken, { ...savedUser, language: selectedLanguage, region });
      }
      navigate('/');
    } finally {
      setLoading(false);
    }
  };

  const maskedPhone = rawDigits.length >= 10
    ? `(${rawDigits.slice(0, 3)}) ***-${rawDigits.slice(6)}`
    : '';

  return (
    <div className="min-h-screen flex items-center justify-center px-4" style={{ backgroundColor: '#f5f5f0' }}>
      <div className="w-full max-w-[640px]">
        {/* Step 1: Phone */}
        {step === 1 && (
          <div className="text-center">
            <div className="mb-8">
              <div className="w-24 h-24 mx-auto mb-4 rounded-full bg-gradient-to-br from-primary-200 to-primary-400 flex items-center justify-center">
                <span className="text-[48px]">🌿</span>
              </div>
              <h1 className="text-[28px] font-bold text-primary-600 mb-1">CareGo</h1>
              <p className="text-[20px] text-gray-500">乐活指南</p>
            </div>

            <div className="bg-white rounded-2xl p-6 shadow-sm mb-4">
              <div className="flex items-center gap-2">
                <div className="flex-1 flex items-center border-2 border-gray-200 rounded-xl overflow-hidden focus-within:border-primary-500">
                  <span className="px-4 text-[18px] text-gray-500 bg-gray-50 py-3 border-r border-gray-200">+1</span>
                  <input
                    type="tel"
                    value={formatPhone(phone)}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="(604) 555-0123"
                    className="flex-1 px-4 py-3 text-[20px] outline-none"
                    autoFocus
                  />
                </div>
                <VoiceInput
                  onResult={(text) => setPhone(text.replace(/\D/g, ''))}
                  language="en-CA"
                />
              </div>
            </div>

            {error && <p className="text-red-500 text-[16px] mb-4">{error}</p>}

            <button
              onClick={handleSendCode}
              disabled={rawDigits.length !== 10 || loading}
              className="w-full bg-primary-600 text-white text-[20px] font-bold py-4 rounded-2xl disabled:opacity-50 active:bg-primary-700 transition-colors"
              style={{ minHeight: 56 }}
            >
              {loading ? t('common.loading') : t('login.sendCode')}
            </button>
          </div>
        )}

        {/* Step 2: Verify Code */}
        {step === 2 && (
          <div className="text-center">
            <h1 className="text-[26px] font-bold text-[#1a1a1a] mb-2">
              {t('login.enterCode')}
            </h1>
            <p className="text-[16px] text-gray-500 mb-8">
              {t('login.codeSentTo')} {maskedPhone}
            </p>

            <div className="flex justify-center gap-3 mb-6" onPaste={handleCodePaste}>
              {code.map((digit, i) => (
                <input
                  key={i}
                  ref={(el) => { codeRefs.current[i] = el; }}
                  type="tel"
                  inputMode="numeric"
                  maxLength={1}
                  value={digit}
                  onChange={(e) => handleCodeInput(i, e.target.value)}
                  onKeyDown={(e) => handleCodeKeyDown(i, e)}
                  onPaste={handleCodePaste}
                  className="w-[56px] h-[56px] text-center text-[28px] font-bold border-2 border-gray-200 rounded-xl focus:border-primary-500 outline-none transition-colors"
                />
              ))}
            </div>

            {error && <p className="text-red-500 text-[16px] mb-4">{error}</p>}

            {loading && (
              <p className="text-primary-600 text-[16px] mb-4">{t('common.loading')}</p>
            )}

            <button
              onClick={handleResend}
              disabled={countdown > 0 || loading}
              className="text-primary-600 text-[16px] disabled:text-gray-400"
              style={{ minHeight: 48 }}
            >
              {countdown > 0
                ? `${t('login.resend')} (${countdown}s)`
                : t('login.resend')
              }
            </button>

            {/* Back to phone step */}
            <div className="mt-4">
              <button
                onClick={() => { setStep(1); setCode(['', '', '', '', '', '']); setError(''); }}
                className="text-gray-400 text-[16px]"
                style={{ minHeight: 48 }}
              >
                ← 更换号码
              </button>
            </div>
          </div>
        )}

        {/* Step 3: Select Language */}
        {step === 3 && (
          <div className="text-center">
            <h1 className="text-[26px] font-bold text-[#1a1a1a] mb-6">
              {t('login.selectLanguage')}
            </h1>

            <div className="space-y-3">
              {LANGUAGES.map((lang) => (
                <button
                  key={lang.code}
                  onClick={() => handleLanguageSelect(lang.code)}
                  className={`w-full bg-white text-left text-[20px] px-6 rounded-2xl shadow-sm border-2 active:bg-gray-50 transition-all flex items-center gap-4 ${
                    selectedLanguage === lang.code
                      ? 'border-primary-500 bg-primary-50'
                      : 'border-gray-100'
                  }`}
                  style={{ minHeight: 72, height: 72 }}
                >
                  <span className="text-[28px]">{lang.flag}</span>
                  <span className="font-medium">{lang.label}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Step 4: Select Region */}
        {step === 4 && (
          <div className="text-center">
            <h1 className="text-[26px] font-bold text-[#1a1a1a] mb-6">
              {t('login.selectRegion')}
            </h1>

            <div className="space-y-3">
              {REGIONS.map((region) => (
                <button
                  key={region}
                  onClick={() => handleRegionSelect(region)}
                  disabled={loading}
                  className="w-full bg-white text-left text-[20px] px-6 rounded-2xl shadow-sm border-2 border-gray-100 active:bg-gray-50 transition-all disabled:opacity-50 flex items-center"
                  style={{ minHeight: 64, height: 64 }}
                >
                  <span className="font-medium">{t(`regions.${region}`, region)}</span>
                </button>
              ))}
              <button
                onClick={() => handleRegionSelect('Other')}
                disabled={loading}
                className="w-full bg-white text-left text-[20px] px-6 rounded-2xl shadow-sm border-2 border-gray-100 active:bg-gray-50 transition-all disabled:opacity-50 flex items-center"
                style={{ minHeight: 64, height: 64 }}
              >
                <span className="font-medium">{t('login.otherRegion')}</span>
              </button>
            </div>

            {loading && (
              <p className="text-primary-600 text-[16px] mt-4">{t('common.loading')}</p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
