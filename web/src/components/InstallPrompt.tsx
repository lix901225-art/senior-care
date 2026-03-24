import { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export default function InstallPrompt() {
  const { t } = useTranslation();
  const [show, setShow] = useState(false);
  const [isIOS, setIsIOS] = useState(false);
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    // Don't show if already installed or dismissed
    if (localStorage.getItem('bc_install_dismissed')) return;
    if (window.matchMedia('(display-mode: standalone)').matches) return;
    // @ts-expect-error iOS standalone check
    if (window.navigator.standalone) return;

    // Check iOS
    const ua = navigator.userAgent;
    const isiOS = /iPad|iPhone|iPod/.test(ua) && !(window as any).MSStream;
    setIsIOS(isiOS);

    if (isiOS) {
      // Show iOS instructions after 3 seconds
      setTimeout(() => setShow(true), 3000);
    }

    // Android/Chrome: capture beforeinstallprompt
    const handler = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
      setTimeout(() => setShow(true), 2000);
    };
    window.addEventListener('beforeinstallprompt', handler);

    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  const handleInstall = async () => {
    if (deferredPrompt) {
      await deferredPrompt.prompt();
      const result = await deferredPrompt.userChoice;
      if (result.outcome === 'accepted') {
        setShow(false);
      }
      setDeferredPrompt(null);
    }
  };

  const handleDismiss = () => {
    setShow(false);
    localStorage.setItem('bc_install_dismissed', 'true');
  };

  if (!show) return null;

  return (
    <div className="fixed bottom-20 left-4 right-4 z-50 max-w-[640px] mx-auto">
      <div className="bg-white rounded-2xl shadow-lg border border-gray-200 p-5">
        <div className="flex items-start gap-4">
          <div className="w-12 h-12 rounded-xl bg-primary-100 flex items-center justify-center shrink-0">
            <span className="text-[28px]">📱</span>
          </div>
          <div className="flex-1">
            <p className="text-[18px] font-bold text-[#1a1a1a] mb-1">
              {t('install.title', '添加到主屏幕')}
            </p>
            <p className="text-[16px] text-gray-500 mb-3">
              {t('install.subtitle', '像APP一样使用，更方便')}
            </p>

            {isIOS ? (
              <div className="text-[16px] text-gray-600 space-y-2">
                <p>1. {t('install.iosStep1', '点击底部 📤 分享按钮')}</p>
                <p>2. {t('install.iosStep2', '选择「添加到主屏幕」')}</p>
                <p>3. {t('install.iosStep3', '点击「添加」')}</p>
              </div>
            ) : (
              <button
                onClick={handleInstall}
                className="bg-primary-600 text-white text-[18px] font-bold px-6 py-3 rounded-xl active:bg-primary-700"
              >
                {t('install.button', '立即安装')}
              </button>
            )}
          </div>
          <button
            onClick={handleDismiss}
            className="text-gray-400 text-[24px] leading-none p-1"
          >
            ✕
          </button>
        </div>
      </div>
    </div>
  );
}
