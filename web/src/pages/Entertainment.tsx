import { useState, useCallback, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { getChatRooms } from '../lib/api';
import Toast from '../components/Toast';

const LANGUAGE_ROOMS = [
  { id: 'zh', flag: '🇨🇳', nameKey: 'entertainment.zhRoom', defaultOnline: 12 },
  { id: 'en', flag: '🇬🇧', nameKey: 'entertainment.enRoom', defaultOnline: 8 },
  { id: 'yue', flag: '🇭🇰', nameKey: 'entertainment.yueRoom', defaultOnline: 5 },
  { id: 'pa', flag: '🇮🇳', nameKey: 'entertainment.paRoom', defaultOnline: 3 },
  { id: 'tl', flag: '🇵🇭', nameKey: 'entertainment.tlRoom', defaultOnline: 2 },
];

const INTEREST_ROOMS = [
  { id: 'gardening', emoji: '🌿', nameKey: 'entertainment.gardening', defaultOnline: 8 },
  { id: 'cooking', emoji: '🍳', nameKey: 'entertainment.cookingRoom', defaultOnline: 6 },
  { id: 'health', emoji: '❤️', nameKey: 'entertainment.healthRoom', defaultOnline: 11 },
  { id: 'travel', emoji: '✈️', nameKey: 'entertainment.travelRoom', defaultOnline: 4 },
  { id: 'grandkids', emoji: '👶', nameKey: 'entertainment.grandkidsRoom', defaultOnline: 15 },
];

const GAMES = [
  { id: 'solitaire', emoji: '🃏', nameKey: 'entertainment.solitaire' },
  { id: 'rummy', emoji: '🎴', nameKey: 'entertainment.rummy' },
  { id: 'checkers', emoji: '🎯', nameKey: 'entertainment.checkers' },
  { id: 'dominoes', emoji: '🎲', nameKey: 'entertainment.dominoes' },
  { id: 'crossword', emoji: '📝', nameKey: 'entertainment.crossword' },
  { id: 'sudoku', emoji: '🔢', nameKey: 'entertainment.sudoku' },
];

const GAME_ROUTES: Record<string, string> = {
  sudoku: '/games/sudoku',
  crossword: '/games/crossword',
  solitaire: '/games/solitaire',
};

export default function Entertainment() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [showToast, setShowToast] = useState(false);
  const [onlineCounts, setOnlineCounts] = useState<Record<string, number>>({});

  // Fetch real online counts
  useEffect(() => {
    getChatRooms()
      .then((rooms) => {
        const counts: Record<string, number> = {};
        rooms.forEach((r) => { counts[r.room] = r.onlineCount; });
        setOnlineCounts(counts);
      })
      .catch(() => {});
  }, []);

  const handleComingSoon = useCallback(() => {
    setShowToast(true);
  }, []);

  const handleToastClose = useCallback(() => {
    setShowToast(false);
  }, []);

  return (
    <div className="pb-safe" style={{ backgroundColor: '#f5f5f0' }}>
      <div className="max-w-[640px] mx-auto px-4 pt-6">
        <h1 className="text-[26px] font-bold text-[#1a1a1a] mb-6">
          🎮 {t('entertainment.title')}
        </h1>

        {/* Language Chat Rooms */}
        <section className="mb-8">
          <h2 className="text-[22px] font-bold mb-4">
            💬 {t('entertainment.chatRooms')} — {t('entertainment.languageRooms')}
          </h2>
          <div className="space-y-3">
            {LANGUAGE_ROOMS.map((room) => (
              <button
                key={room.id}
                onClick={() => navigate(`/chat/${room.id}`)}
                className="w-full bg-white rounded-2xl shadow-sm border border-gray-100 text-left active:bg-gray-50 transition-colors flex items-center justify-between px-5"
                style={{ minHeight: 72, height: 72 }}
              >
                <div className="flex items-center gap-3">
                  <span className="text-[24px]">{room.flag}</span>
                  <span className="text-[20px] font-bold">{t(room.nameKey)}</span>
                </div>
                <div className="flex items-center gap-1.5 text-[14px] text-gray-400">
                  <span className="inline-block w-2.5 h-2.5 bg-green-400 rounded-full" />
                  {onlineCounts[room.id] ?? room.defaultOnline}{t('entertainment.online')}
                </div>
              </button>
            ))}
          </div>
        </section>

        {/* Interest Chat Rooms */}
        <section className="mb-8">
          <h2 className="text-[22px] font-bold mb-4">
            💬 {t('entertainment.chatRooms')} — {t('entertainment.interestRooms')}
          </h2>
          <div className="space-y-3">
            {INTEREST_ROOMS.map((room) => (
              <button
                key={room.id}
                onClick={() => navigate(`/chat/${room.id}`)}
                className="w-full bg-white rounded-2xl shadow-sm border border-gray-100 text-left active:bg-gray-50 transition-colors flex items-center justify-between px-5"
                style={{ minHeight: 72, height: 72 }}
              >
                <div className="flex items-center gap-3">
                  <span className="text-[24px]">{room.emoji}</span>
                  <span className="text-[20px] font-bold">{t(room.nameKey)}</span>
                </div>
                <div className="flex items-center gap-1.5 text-[14px] text-gray-400">
                  <span className="inline-block w-2.5 h-2.5 bg-green-400 rounded-full" />
                  {onlineCounts[room.id] ?? room.defaultOnline}{t('entertainment.online')}
                </div>
              </button>
            ))}
          </div>
        </section>

        {/* Games */}
        <section className="mb-8">
          <h2 className="text-[22px] font-bold mb-4">
            🎮 {t('entertainment.games')}
          </h2>
          <div className="grid grid-cols-2 gap-3">
            {GAMES.map((game) => {
              const route = GAME_ROUTES[game.id];
              return (
                <button
                  key={game.id}
                  onClick={route ? () => navigate(route) : handleComingSoon}
                  className="bg-white rounded-2xl shadow-sm border border-gray-100 text-center active:bg-gray-50 transition-colors flex flex-col items-center justify-center"
                  style={{ minHeight: 120, height: 120 }}
                >
                  <div className="text-[40px] mb-2">{game.emoji}</div>
                  <div className="text-[18px] font-bold">{t(game.nameKey)}</div>
                </button>
              );
            })}
          </div>
        </section>

        <div className="text-center text-[16px] text-gray-400 mb-8">
          {t('entertainment.moreComingSoon')} 🎉
        </div>
      </div>

      <Toast
        message={t('entertainment.comingSoon')}
        visible={showToast}
        onClose={handleToastClose}
      />
    </div>
  );
}
