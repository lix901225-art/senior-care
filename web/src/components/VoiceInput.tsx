import { useState, useCallback, useRef } from 'react';

interface VoiceInputProps {
  onResult: (text: string) => void;
  language?: string;
}

export default function VoiceInput({ onResult, language = 'zh-CN' }: VoiceInputProps) {
  const [listening, setListening] = useState(false);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const recognitionRef = useRef<any>(null);

  // Check support — both standard and webkit prefix (Android Chrome)
  const supportsRecognition = typeof window !== 'undefined' &&
    ('SpeechRecognition' in window || 'webkitSpeechRecognition' in window);

  // Don't render if not supported
  if (!supportsRecognition) return null;

  // eslint-disable-next-line react-hooks/rules-of-hooks
  const handleClick = useCallback(() => {
    if (listening) {
      try { recognitionRef.current?.stop(); } catch {}
      setListening(false);
      return;
    }

    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const w = window as any;
      const SRCtor = w.SpeechRecognition || w.webkitSpeechRecognition;
      if (!SRCtor) return;

      const recognition = new SRCtor();
      recognition.lang = language;
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;
      recognition.continuous = false;
      recognitionRef.current = recognition;

      recognition.onresult = (event: any) => {
        try {
          const transcript = event.results[0][0].transcript;
          if (transcript) onResult(transcript);
        } catch {}
        setListening(false);
      };

      recognition.onerror = () => setListening(false);
      recognition.onend = () => setListening(false);

      recognition.start();
      setListening(true);
    } catch {
      // Silently fail — some browsers throw on start()
      setListening(false);
    }
  }, [listening, language, onResult]);

  return (
    <button
      type="button"
      onClick={handleClick}
      className={`flex items-center justify-center rounded-full transition-all ${
        listening
          ? 'bg-red-500 text-white animate-pulse'
          : 'bg-gray-100 text-gray-600 active:bg-gray-200'
      }`}
      style={{ width: 48, height: 48, minHeight: 48, fontSize: 22 }}
      aria-label="Voice input"
    >
      🎤
    </button>
  );
}
