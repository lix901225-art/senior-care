import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';

type QuizStep = 'intro' | 'q1' | 'q2' | 'q3' | 'q4' | 'result';

export default function Benefits() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [step, setStep] = useState<QuizStep>('intro');
  const [answers, setAnswers] = useState<number[]>([]);

  const handleAnswer = (idx: number) => {
    const newAnswers = [...answers, idx];
    setAnswers(newAnswers);
    const steps: QuizStep[] = ['q1', 'q2', 'q3', 'q4', 'result'];
    const currentIdx = steps.indexOf(step);
    if (currentIdx < steps.length - 1) {
      setStep(steps[currentIdx + 1]);
    }
  };

  const resetQuiz = () => { setStep('intro'); setAnswers([]); };

  // Determine eligibility
  const isOver65 = answers[0] === 0;
  const longResident = answers[1] === 0;
  const lowIncome = answers[2] === 0;
  const renting = answers[3] === 0;

  const qualifiedBenefits: string[] = [];
  if (isOver65 && longResident) qualifiedBenefits.push('oas');
  if (isOver65 && lowIncome) qualifiedBenefits.push('gis');
  if (isOver65) qualifiedBenefits.push('bcSupplement');
  if (isOver65) qualifiedBenefits.push('busPass');
  if (isOver65 && renting && lowIncome) qualifiedBenefits.push('safer');

  return (
    <div className="min-h-screen pb-safe" style={{ backgroundColor: '#f5f5f0' }}>
      <div className="max-w-[640px] mx-auto px-4 py-6">
        {/* Header */}
        <div className="flex items-center gap-3 mb-6">
          <button onClick={() => navigate(-1)} className="text-[20px] text-gray-500" style={{ minHeight: 48 }}>←</button>
          <h1 className="text-[26px] font-bold text-[#1a1a1a]">🏛 {t('benefits.title')}</h1>
        </div>

        {step === 'intro' && (
          <div>
            <p className="text-[18px] text-gray-600 mb-6">{t('benefits.subtitle')}</p>

            <button
              onClick={() => setStep('q1')}
              className="w-full bg-primary-600 text-white text-[20px] font-bold py-4 rounded-2xl mb-8 active:bg-primary-700"
              style={{ minHeight: 56 }}
            >
              {t('benefits.startQuiz')}
            </button>

            <p className="text-[16px] text-gray-400 text-center mb-6">── {t('benefits.or')} ──</p>

            {/* OAS Card */}
            <div className="bg-white rounded-2xl p-5 shadow-sm mb-4">
              <div className="flex items-start gap-3">
                <span className="text-[32px]">🏦</span>
                <div>
                  <h3 className="text-[20px] font-bold text-[#1a1a1a]">{t('benefits.oas.title')}</h3>
                  <p className="text-[16px] text-gray-500 mt-1">{t('benefits.oas.desc')}</p>
                  <p className="text-[18px] font-bold text-primary-600 mt-2">{t('benefits.oas.amount')}</p>
                </div>
              </div>
            </div>

            {/* GIS Card */}
            <div className="bg-white rounded-2xl p-5 shadow-sm mb-4">
              <div className="flex items-start gap-3">
                <span className="text-[32px]">💰</span>
                <div>
                  <h3 className="text-[20px] font-bold text-[#1a1a1a]">{t('benefits.gis.title')}</h3>
                  <p className="text-[16px] text-gray-500 mt-1">{t('benefits.gis.desc')}</p>
                  <p className="text-[18px] font-bold text-primary-600 mt-2">{t('benefits.gis.amount')}</p>
                  <p className="text-[16px] text-gray-400 mt-1">{t('benefits.gis.requirement')}</p>
                </div>
              </div>
            </div>

            {/* BC Seniors Card */}
            <div className="bg-white rounded-2xl p-5 shadow-sm mb-6">
              <div className="flex items-start gap-3">
                <span className="text-[32px]">🍁</span>
                <div>
                  <h3 className="text-[20px] font-bold text-[#1a1a1a]">{t('benefits.bcSeniors.title')}</h3>
                  <p className="text-[16px] text-gray-500 mt-1">{t('benefits.bcSeniors.desc')}</p>
                  <p className="text-[16px] text-gray-600 mt-2">• {t('benefits.bcSeniors.supplement')}</p>
                  <p className="text-[16px] text-gray-600">• {t('benefits.bcSeniors.busPass')}</p>
                  <p className="text-[16px] text-gray-600">• {t('benefits.bcSeniors.rentalAssist')}</p>
                </div>
              </div>
            </div>

            {/* Service Canada */}
            <div className="bg-gray-100 rounded-2xl p-5 text-center">
              <p className="text-[16px] text-gray-500 mb-2">ℹ️ {t('benefits.disclaimer')}</p>
              <a href="tel:18002779914" className="inline-block bg-primary-600 text-white text-[18px] font-bold px-6 py-3 rounded-xl mt-2 active:bg-primary-700" style={{ minHeight: 52 }}>
                📞 {t('benefits.callServiceCanada')} 1-800-277-9914
              </a>
            </div>
          </div>
        )}

        {/* Quiz Questions */}
        {['q1', 'q2', 'q3', 'q4'].includes(step) && (() => {
          const qMap: Record<string, { key: string; optionsKey: string }> = {
            q1: { key: 'benefits.questions.age', optionsKey: 'benefits.questions.ageOptions' },
            q2: { key: 'benefits.questions.residency', optionsKey: 'benefits.questions.residencyOptions' },
            q3: { key: 'benefits.questions.income', optionsKey: 'benefits.questions.incomeOptions' },
            q4: { key: 'benefits.questions.housing', optionsKey: 'benefits.questions.housingOptions' },
          };
          const q = qMap[step];
          const options = t(q.optionsKey, { returnObjects: true }) as string[];
          const qNum = ['q1', 'q2', 'q3', 'q4'].indexOf(step) + 1;

          return (
            <div>
              <p className="text-[16px] text-gray-400 mb-4">{qNum}/4</p>
              <h2 className="text-[24px] font-bold text-[#1a1a1a] mb-6">{t(q.key)}</h2>
              <div className="space-y-3">
                {Array.isArray(options) && options.map((opt, i) => (
                  <button
                    key={i}
                    onClick={() => handleAnswer(i)}
                    className="w-full bg-white text-left text-[20px] px-6 rounded-2xl shadow-sm border-2 border-gray-100 active:bg-gray-50 flex items-center"
                    style={{ minHeight: 64 }}
                  >
                    {opt}
                  </button>
                ))}
              </div>
            </div>
          );
        })()}

        {/* Results */}
        {step === 'result' && (
          <div>
            <h2 className="text-[24px] font-bold text-[#1a1a1a] mb-4">📋 {t('benefits.result')}</h2>

            {qualifiedBenefits.length > 0 ? (
              <>
                <p className="text-[18px] text-primary-600 font-bold mb-4">{t('benefits.mayQualify')}</p>
                <div className="space-y-3 mb-6">
                  {qualifiedBenefits.includes('oas') && (
                    <div className="bg-green-50 border-2 border-green-200 rounded-2xl p-4">
                      <p className="text-[20px] font-bold text-green-700">✅ {t('benefits.oas.title')}</p>
                      <p className="text-[16px] text-green-600">{t('benefits.oas.amount')}</p>
                    </div>
                  )}
                  {qualifiedBenefits.includes('gis') && (
                    <div className="bg-green-50 border-2 border-green-200 rounded-2xl p-4">
                      <p className="text-[20px] font-bold text-green-700">✅ {t('benefits.gis.title')}</p>
                      <p className="text-[16px] text-green-600">{t('benefits.gis.amount')}</p>
                    </div>
                  )}
                  {qualifiedBenefits.includes('bcSupplement') && (
                    <div className="bg-green-50 border-2 border-green-200 rounded-2xl p-4">
                      <p className="text-[20px] font-bold text-green-700">✅ {t('benefits.bcSeniors.supplement')}</p>
                    </div>
                  )}
                  {qualifiedBenefits.includes('busPass') && (
                    <div className="bg-green-50 border-2 border-green-200 rounded-2xl p-4">
                      <p className="text-[20px] font-bold text-green-700">✅ {t('benefits.bcSeniors.busPass')}</p>
                    </div>
                  )}
                  {qualifiedBenefits.includes('safer') && (
                    <div className="bg-green-50 border-2 border-green-200 rounded-2xl p-4">
                      <p className="text-[20px] font-bold text-green-700">✅ {t('benefits.bcSeniors.rentalAssist')}</p>
                    </div>
                  )}
                </div>
              </>
            ) : (
              <p className="text-[18px] text-gray-500 mb-6">{t('benefits.oas.notEligible')}</p>
            )}

            <div className="bg-gray-100 rounded-2xl p-5 text-center mb-4">
              <p className="text-[16px] text-gray-500 mb-3">{t('benefits.disclaimer')}</p>
              <a href="tel:18002779914" className="inline-block bg-primary-600 text-white text-[18px] font-bold px-6 py-3 rounded-xl active:bg-primary-700" style={{ minHeight: 52 }}>
                📞 1-800-277-9914
              </a>
            </div>

            <button onClick={resetQuiz} className="w-full text-primary-600 text-[18px] font-bold py-3" style={{ minHeight: 52 }}>
              🔄 {t('benefits.startQuiz')}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
