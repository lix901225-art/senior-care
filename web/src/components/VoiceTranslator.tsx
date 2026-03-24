import { useState, useCallback, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { translateText } from '../lib/api';

type Direction = 'zh-to-en' | 'en-to-zh';

export default function VoiceTranslator() {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [listening, setListening] = useState(false);
  const [originalText, setOriginalText] = useState('');
  const [translatedText, setTranslatedText] = useState('');
  const [translating, setTranslating] = useState(false);
  const [error, setError] = useState('');
  const recognitionRef = useRef<ReturnType<typeof createRecognition> | null>(null);

  const supportsRecognition = typeof window !== 'undefined' &&
    ('SpeechRecognition' in window || 'webkitSpeechRecognition' in window);

  const supportsSynthesis = typeof window !== 'undefined' && 'speechSynthesis' in window;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  function createRecognition(lang: string): any {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const w = window as any;
    const SpeechRecognitionCtor = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!SpeechRecognitionCtor) return null;
    const recognition = new SpeechRecognitionCtor();
    recognition.lang = lang;
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    return recognition;
  }

  const speakText = useCallback((text: string, lang: string) => {
    if (!supportsSynthesis) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = lang;
    // Try to find a matching voice
    const voices = window.speechSynthesis.getVoices();
    const match = voices.find(v => v.lang.startsWith(lang.split('-')[0]));
    if (match) utterance.voice = match;
    utterance.rate = 0.9;
    window.speechSynthesis.speak(utterance);
  }, [supportsSynthesis]);

  const handleStart = useCallback(async (direction: Direction) => {
    setError('');
    setOriginalText('');
    setTranslatedText('');

    if (!supportsRecognition) {
      setError(t('translator.notSupported'));
      return;
    }

    const sourceLang = direction === 'zh-to-en' ? 'zh-CN' : 'en-US';
    const recognition = createRecognition(sourceLang);
    if (!recognition) {
      setError(t('translator.notSupported'));
      return;
    }

    recognitionRef.current = recognition;
    setListening(true);

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    recognition.onresult = async (event: any) => {
      const transcript = event.results[0][0].transcript;
      setOriginalText(transcript);
      setListening(false);

      // Translate
      setTranslating(true);
      try {
        const fromLang = direction === 'zh-to-en' ? 'zh' : 'en';
        const toLang = direction === 'zh-to-en' ? 'en' : 'zh';
        const result = await translateText(transcript, fromLang, toLang);
        setTranslatedText(result.translation);
        // Auto-read
        const targetVoiceLang = direction === 'zh-to-en' ? 'en-US' : 'zh-CN';
        speakText(result.translation, targetVoiceLang);
      } catch {
        setError('Translation failed');
      } finally {
        setTranslating(false);
      }
    };

    recognition.onerror = () => {
      setListening(false);
      setError(t('translator.notSupported'));
    };

    recognition.onend = () => {
      setListening(false);
    };

    recognition.start();
  }, [supportsRecognition, t, speakText]);

  const handleReplay = useCallback(() => {
    if (!translatedText) return;
    // Detect target language from content
    const isChinese = /[\u4e00-\u9fff]/.test(translatedText);
    speakText(translatedText, isChinese ? 'zh-CN' : 'en-US');
  }, [translatedText, speakText]);

  const handleClose = useCallback(() => {
    if (recognitionRef.current) {
      try { recognitionRef.current.abort(); } catch { /* ignore */ }
    }
    window.speechSynthesis?.cancel();
    setOpen(false);
    setListening(false);
    setOriginalText('');
    setTranslatedText('');
    setTranslating(false);
    setError('');
  }, []);

  return (
    <>
      {/* Floating button */}
      <button
        onClick={() => setOpen(true)}
        className="fixed bottom-20 right-4 z-30 bg-primary-600 text-white px-4 py-3 rounded-full shadow-lg active:bg-primary-700 transition-colors"
        style={{ minHeight: 48, fontSize: 16, fontWeight: 600 }}
      >
        {t('translator.title')}
      </button>

      {/* Modal overlay */}
      {open && (
        <div className="fixed inset-0 z-50 bg-black/30" onClick={handleClose}>
          <div
            className="absolute bottom-0 left-0 right-0 bg-white rounded-t-3xl p-6 max-h-[80vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex justify-between items-center mb-6">
              <h3 className="text-[22px] font-bold">{t('translator.title')}</h3>
              <button
                onClick={handleClose}
                className="text-gray-400 text-[24px]"
                style={{ minHeight: 48, minWidth: 48 }}
              >
                {'\u2715'}
              </button>
            </div>

            {/* Error */}
            {error && (
              <div className="bg-red-50 text-red-600 text-[16px] px-4 py-3 rounded-xl mb-4">
                {error}
              </div>
            )}

            {/* Listening animation */}
            {listening && (
              <div className="text-center py-8">
                <div className="inline-block w-16 h-16 rounded-full bg-primary-100 animate-pulse mb-3" />
                <p className="text-[20px] text-primary-600 font-medium">{t('translator.listening')}</p>
                <p className="text-[14px] text-gray-400 mt-1">{t('translator.speakNow')}</p>
              </div>
            )}

            {/* Translating state */}
            {translating && (
              <div className="text-center py-4">
                <p className="text-[18px] text-gray-500 animate-pulse">{t('translator.translating')}</p>
              </div>
            )}

            {/* Results */}
            {originalText && !listening && (
              <div className="mb-4">
                <div className="bg-gray-50 rounded-xl p-4 mb-3">
                  <p className="text-[14px] text-gray-400 mb-1">{'\uD83C\uDF99\uFE0F'} Original</p>
                  <p className="text-[18px] text-gray-700">{originalText}</p>
                </div>
                {translatedText && (
                  <div className="bg-primary-50 rounded-xl p-4">
                    <p className="text-[14px] text-primary-400 mb-1">{'\uD83D\uDCAC'} Translation</p>
                    <p className="text-[22px] text-primary-800 font-medium">{translatedText}</p>
                  </div>
                )}
              </div>
            )}

            {/* Replay button */}
            {translatedText && !listening && !translating && (
              <button
                onClick={handleReplay}
                className="w-full bg-gray-100 text-gray-700 text-[18px] font-medium py-3 rounded-xl active:bg-gray-200 transition-colors mb-4"
                style={{ minHeight: 48 }}
              >
                {'\uD83D\uDD0A'} {t('translator.replay')}
              </button>
            )}

            {/* Two direction buttons */}
            {!listening && !translating && (
              <div className="space-y-3">
                <button
                  onClick={() => handleStart('zh-to-en')}
                  className="w-full bg-red-50 text-red-700 text-[20px] font-bold py-5 rounded-2xl active:bg-red-100 transition-colors"
                  style={{ minHeight: 64 }}
                >
                  {t('translator.zhToEn')}
                </button>
                <button
                  onClick={() => handleStart('en-to-zh')}
                  className="w-full bg-blue-50 text-blue-700 text-[20px] font-bold py-5 rounded-2xl active:bg-blue-100 transition-colors"
                  style={{ minHeight: 64 }}
                >
                  {t('translator.enToZh')}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
