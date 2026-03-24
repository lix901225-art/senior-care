import { useState } from 'react';
import { useTranslation } from 'react-i18next';

export default function Onboarding({ onComplete }: { onComplete: () => void }) {
  const { t } = useTranslation();
  const [step, setStep] = useState(0);

  const steps = [
    { icon: '📍', title: t('onboarding.step1Title'), desc: t('onboarding.step1Desc') },
    { icon: '🧭', title: t('onboarding.step2Title'), desc: t('onboarding.step2Desc') },
    { icon: '👨‍👩‍👧', title: t('onboarding.step3Title'), desc: t('onboarding.step3Desc') },
  ];

  const handleFinish = () => {
    localStorage.setItem('bc_onboarded', 'true');
    onComplete();
  };

  return (
    <div className="fixed inset-0 z-[100] bg-white flex flex-col items-center justify-center px-6">
      <h1 className="text-[28px] font-bold text-primary-600 mb-8">{t('onboarding.welcome')}</h1>

      <div className="w-full max-w-[400px]">
        <div className="text-center mb-8">
          <span className="text-[64px] block mb-4">{steps[step].icon}</span>
          <h2 className="text-[24px] font-bold text-[#1a1a1a] mb-2">{steps[step].title}</h2>
          <p className="text-[18px] text-gray-500">{steps[step].desc}</p>
        </div>

        {/* Step indicators */}
        <div className="flex justify-center gap-2 mb-8">
          {steps.map((_, i) => (
            <div
              key={i}
              className={`w-3 h-3 rounded-full transition-colors ${i === step ? 'bg-primary-600' : 'bg-gray-200'}`}
            />
          ))}
        </div>

        {step < steps.length - 1 ? (
          <button
            onClick={() => setStep(step + 1)}
            className="w-full bg-primary-600 text-white text-[20px] font-bold py-4 rounded-2xl active:bg-primary-700"
            style={{ minHeight: 56 }}
          >
            →
          </button>
        ) : (
          <button
            onClick={handleFinish}
            className="w-full bg-primary-600 text-white text-[20px] font-bold py-4 rounded-2xl active:bg-primary-700"
            style={{ minHeight: 56 }}
          >
            {t('onboarding.start')}
          </button>
        )}
      </div>
    </div>
  );
}
