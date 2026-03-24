import { useState, useCallback, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';

type Suit = 'spades' | 'hearts' | 'diamonds' | 'clubs';

interface Card {
  suit: Suit;
  value: number; // 1=Ace, 13=King
  faceUp: boolean;
  id: string;
}

const SUIT_SYMBOLS: Record<Suit, string> = {
  spades: '\u2660',
  hearts: '\u2665',
  diamonds: '\u2666',
  clubs: '\u2663',
};

const SUIT_ORDER: Suit[] = ['spades', 'hearts', 'diamonds', 'clubs'];

const VALUE_LABELS: Record<number, string> = {
  1: 'A',
  11: 'J',
  12: 'Q',
  13: 'K',
};

const isRed = (suit: Suit) => suit === 'hearts' || suit === 'diamonds';

function getValueLabel(value: number): string {
  return VALUE_LABELS[value] || String(value);
}

function createDeck(): Card[] {
  const deck: Card[] = [];
  for (const suit of SUIT_ORDER) {
    for (let v = 1; v <= 13; v++) {
      deck.push({ suit, value: v, faceUp: false, id: `${suit}-${v}` });
    }
  }
  return deck;
}

function shuffle(deck: Card[]): Card[] {
  const arr = [...deck];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

interface GameState {
  stock: Card[];
  waste: Card[];
  foundations: Card[][]; // 4 piles, one per suit order
  tableau: Card[][]; // 7 columns
}

function dealGame(): GameState {
  const deck = shuffle(createDeck());
  const tableau: Card[][] = [[], [], [], [], [], [], []];
  let idx = 0;

  for (let col = 0; col < 7; col++) {
    for (let row = 0; row <= col; row++) {
      const card = { ...deck[idx++] };
      card.faceUp = row === col;
      tableau[col].push(card);
    }
  }

  const stock = deck.slice(idx).map((c) => ({ ...c, faceUp: false }));

  return {
    stock,
    waste: [],
    foundations: [[], [], [], []],
    tableau,
  };
}

function canPlaceOnTableau(card: Card, targetCol: Card[]): boolean {
  if (targetCol.length === 0) return card.value === 13; // Only Kings on empty
  const top = targetCol[targetCol.length - 1];
  if (!top.faceUp) return false;
  return isRed(card.suit) !== isRed(top.suit) && card.value === top.value - 1;
}

function canPlaceOnFoundation(card: Card, foundation: Card[]): boolean {
  if (foundation.length === 0) return card.value === 1; // Only Aces
  const top = foundation[foundation.length - 1];
  return card.suit === top.suit && card.value === top.value + 1;
}

function deepClone(state: GameState): GameState {
  return JSON.parse(JSON.stringify(state));
}

interface Selection {
  source: 'waste' | 'tableau';
  colIndex?: number; // for tableau
  cardIndex?: number; // index within the column (for picking stacks)
}

export default function Solitaire() {
  const navigate = useNavigate();
  const [game, setGame] = useState<GameState>(dealGame);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [moves, setMoves] = useState(0);
  const [seconds, setSeconds] = useState(0);
  const [won, setWon] = useState(false);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Timer
  useEffect(() => {
    timerRef.current = setInterval(() => {
      setSeconds((s) => s + 1);
    }, 1000);
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, []);

  // Check win
  useEffect(() => {
    const total = game.foundations.reduce((s, f) => s + f.length, 0);
    if (total === 52) {
      setWon(true);
      if (timerRef.current) clearInterval(timerRef.current);
    }
  }, [game]);

  const formatTime = (s: number) => {
    const m = Math.floor(s / 60);
    const sec = s % 60;
    return `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
  };

  const handleNewGame = useCallback(() => {
    setGame(dealGame());
    setSelection(null);
    setMoves(0);
    setSeconds(0);
    setWon(false);
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = setInterval(() => setSeconds((s) => s + 1), 1000);
  }, []);

  // Draw from stock
  const handleStockClick = useCallback(() => {
    setSelection(null);
    setGame((prev) => {
      const g = deepClone(prev);
      if (g.stock.length === 0) {
        // Recycle waste back to stock
        g.stock = g.waste.reverse().map((c) => ({ ...c, faceUp: false }));
        g.waste = [];
      } else {
        const card = g.stock.pop()!;
        card.faceUp = true;
        g.waste.push(card);
      }
      return g;
    });
    setMoves((m) => m + 1);
  }, []);

  // Try to auto-move card to foundation
  const tryAutoFoundation = useCallback(
    (card: Card, g: GameState): boolean => {
      for (let fi = 0; fi < 4; fi++) {
        if (canPlaceOnFoundation(card, g.foundations[fi])) {
          g.foundations[fi].push(card);
          return true;
        }
      }
      return false;
    },
    []
  );

  // Handle waste click
  const handleWasteClick = useCallback(() => {
    if (game.waste.length === 0) return;

    if (selection?.source === 'waste') {
      // Double-tap: try auto-foundation
      setGame((prev) => {
        const g = deepClone(prev);
        const card = g.waste[g.waste.length - 1];
        if (tryAutoFoundation(card, g)) {
          g.waste.pop();
          setSelection(null);
          setMoves((m) => m + 1);
          return g;
        }
        return prev;
      });
      return;
    }

    setSelection({ source: 'waste' });
  }, [game.waste, selection, tryAutoFoundation]);

  // Handle tableau click
  const handleTableauClick = useCallback(
    (colIndex: number, cardIndex?: number) => {
      const col = game.tableau[colIndex];

      // If we have a selection, try to move
      if (selection) {
        setGame((prev) => {
          const g = deepClone(prev);
          const targetCol = g.tableau[colIndex];

          if (selection.source === 'waste') {
            const card = g.waste[g.waste.length - 1];
            if (card && canPlaceOnTableau(card, targetCol)) {
              g.waste.pop();
              targetCol.push(card);
              setSelection(null);
              setMoves((m) => m + 1);
              return g;
            }
          } else if (selection.source === 'tableau' && selection.colIndex !== undefined && selection.cardIndex !== undefined) {
            const srcCol = g.tableau[selection.colIndex];
            const movingCards = srcCol.splice(selection.cardIndex);
            if (movingCards.length > 0 && canPlaceOnTableau(movingCards[0], targetCol)) {
              targetCol.push(...movingCards);
              // Flip top card of source
              if (srcCol.length > 0 && !srcCol[srcCol.length - 1].faceUp) {
                srcCol[srcCol.length - 1].faceUp = true;
              }
              setSelection(null);
              setMoves((m) => m + 1);
              return g;
            } else {
              // Put cards back
              srcCol.push(...movingCards);
            }
          }
          setSelection(null);
          return prev;
        });
        return;
      }

      // Select a face-up card
      if (col.length === 0) return;
      const ci = cardIndex ?? col.length - 1;
      if (!col[ci].faceUp) return;

      // Double-tap detection: if clicking top card, try foundation
      if (ci === col.length - 1) {
        setGame((prev) => {
          const g = deepClone(prev);
          const srcCol = g.tableau[colIndex];
          const card = srcCol[srcCol.length - 1];
          if (tryAutoFoundation(card, g)) {
            srcCol.pop();
            if (srcCol.length > 0 && !srcCol[srcCol.length - 1].faceUp) {
              srcCol[srcCol.length - 1].faceUp = true;
            }
            setSelection(null);
            setMoves((m) => m + 1);
            return g;
          }
          // Not auto-movable, select instead
          setSelection({ source: 'tableau', colIndex, cardIndex: ci });
          return prev;
        });
        return;
      }

      setSelection({ source: 'tableau', colIndex, cardIndex: ci });
    },
    [game.tableau, selection, tryAutoFoundation]
  );

  // Handle foundation click (for moving from selection to foundation)
  const handleFoundationClick = useCallback(
    (fi: number) => {
      if (!selection) return;

      setGame((prev) => {
        const g = deepClone(prev);

        if (selection.source === 'waste') {
          const card = g.waste[g.waste.length - 1];
          if (card && canPlaceOnFoundation(card, g.foundations[fi])) {
            g.waste.pop();
            g.foundations[fi].push(card);
            setSelection(null);
            setMoves((m) => m + 1);
            return g;
          }
        } else if (selection.source === 'tableau' && selection.colIndex !== undefined && selection.cardIndex !== undefined) {
          const srcCol = g.tableau[selection.colIndex];
          // Only single card can go to foundation
          if (selection.cardIndex === srcCol.length - 1) {
            const card = srcCol[srcCol.length - 1];
            if (canPlaceOnFoundation(card, g.foundations[fi])) {
              srcCol.pop();
              g.foundations[fi].push(card);
              if (srcCol.length > 0 && !srcCol[srcCol.length - 1].faceUp) {
                srcCol[srcCol.length - 1].faceUp = true;
              }
              setSelection(null);
              setMoves((m) => m + 1);
              return g;
            }
          }
        }

        setSelection(null);
        return prev;
      });
    },
    [selection]
  );

  const isSelected = (source: string, colIndex?: number, cardIndex?: number) => {
    if (!selection) return false;
    if (selection.source !== source) return false;
    if (source === 'waste') return true;
    return selection.colIndex === colIndex && selection.cardIndex !== undefined && cardIndex !== undefined && cardIndex >= selection.cardIndex;
  };

  const cardWidth = 62;
  const cardHeight = 88;

  const renderCard = (card: Card, selected: boolean, onClick: () => void) => {
    if (!card.faceUp) {
      return (
        <div
          onClick={onClick}
          className="rounded-lg border-2 border-gray-300 flex items-center justify-center cursor-pointer select-none"
          style={{
            width: cardWidth,
            height: cardHeight,
            background: 'linear-gradient(135deg, #1e40af 0%, #3b82f6 100%)',
          }}
        >
          <span className="text-white text-[16px] font-bold opacity-50">CareGo</span>
        </div>
      );
    }

    const red = isRed(card.suit);
    const color = red ? '#dc2626' : '#1a1a1a';

    return (
      <div
        onClick={onClick}
        className="rounded-lg bg-white flex flex-col items-start justify-between p-1 cursor-pointer select-none"
        style={{
          width: cardWidth,
          height: cardHeight,
          border: selected ? '3px solid #10b981' : '2px solid #d1d5db',
          boxShadow: selected ? '0 0 8px rgba(16,185,129,0.4)' : '0 1px 3px rgba(0,0,0,0.1)',
        }}
      >
        <div style={{ color, lineHeight: 1 }}>
          <div className="text-[18px] font-bold">{getValueLabel(card.value)}</div>
          <div className="text-[16px]">{SUIT_SYMBOLS[card.suit]}</div>
        </div>
        <div className="self-center text-[28px]" style={{ color }}>
          {SUIT_SYMBOLS[card.suit]}
        </div>
      </div>
    );
  };

  return (
    <div className="min-h-screen" style={{ backgroundColor: '#0f5132' }}>
      <div className="max-w-[640px] mx-auto px-2 pt-4 pb-8">
        {/* Header */}
        <div className="flex items-center justify-between mb-4 px-2">
          <button
            onClick={() => navigate('/entertainment')}
            className="text-[16px] text-green-200 active:text-white"
          >
            &larr; 返回
          </button>
          <h1 className="text-[22px] font-bold text-white">纸牌</h1>
          <div className="text-[14px] text-green-200 flex gap-3">
            <span>⏱ {formatTime(seconds)}</span>
            <span>步:{moves}</span>
          </div>
        </div>

        {won && (
          <div className="bg-yellow-50 border border-yellow-300 rounded-2xl p-4 mb-4 text-center mx-2">
            <div className="text-[32px] mb-1">🎉</div>
            <div className="text-[20px] font-bold text-yellow-700">
              恭喜你赢了！用时 {formatTime(seconds)}，{moves} 步
            </div>
          </div>
        )}

        {/* Stock, Waste, Foundations */}
        <div className="flex items-start justify-between mb-4 px-1">
          {/* Stock */}
          <div className="flex gap-2">
            <div onClick={handleStockClick} className="cursor-pointer">
              {game.stock.length > 0 ? (
                <div
                  className="rounded-lg border-2 border-gray-400 flex items-center justify-center"
                  style={{
                    width: cardWidth,
                    height: cardHeight,
                    background: 'linear-gradient(135deg, #1e40af 0%, #3b82f6 100%)',
                  }}
                >
                  <span className="text-white text-[20px] font-bold">{game.stock.length}</span>
                </div>
              ) : (
                <div
                  className="rounded-lg border-2 border-dashed border-green-700 flex items-center justify-center"
                  style={{ width: cardWidth, height: cardHeight }}
                >
                  <span className="text-green-600 text-[24px]">↻</span>
                </div>
              )}
            </div>

            {/* Waste */}
            <div onClick={handleWasteClick} className="cursor-pointer">
              {game.waste.length > 0 ? (
                renderCard(
                  game.waste[game.waste.length - 1],
                  isSelected('waste'),
                  handleWasteClick
                )
              ) : (
                <div
                  className="rounded-lg border-2 border-dashed border-green-700"
                  style={{ width: cardWidth, height: cardHeight }}
                />
              )}
            </div>
          </div>

          {/* Foundations */}
          <div className="flex gap-1">
            {game.foundations.map((foundation, fi) => (
              <div
                key={fi}
                onClick={() => handleFoundationClick(fi)}
                className="cursor-pointer"
              >
                {foundation.length > 0 ? (
                  renderCard(foundation[foundation.length - 1], false, () =>
                    handleFoundationClick(fi)
                  )
                ) : (
                  <div
                    className="rounded-lg border-2 border-dashed border-green-700 flex items-center justify-center"
                    style={{ width: cardWidth, height: cardHeight }}
                  >
                    <span
                      className="text-[28px] opacity-30"
                      style={{ color: isRed(SUIT_ORDER[fi]) ? '#dc2626' : '#1a1a1a' }}
                    >
                      {SUIT_SYMBOLS[SUIT_ORDER[fi]]}
                    </span>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Tableau */}
        <div className="flex gap-1 px-1 justify-center">
          {game.tableau.map((col, colIndex) => (
            <div
              key={colIndex}
              className="relative"
              style={{ width: cardWidth, minHeight: cardHeight + 20 }}
              onClick={() => {
                if (col.length === 0 && selection) {
                  handleTableauClick(colIndex);
                }
              }}
            >
              {col.length === 0 ? (
                <div
                  className="rounded-lg border-2 border-dashed border-green-700"
                  style={{
                    width: cardWidth,
                    height: cardHeight,
                    opacity: selection ? 0.8 : 0.3,
                  }}
                />
              ) : (
                col.map((card, ci) => (
                  <div
                    key={card.id}
                    className="absolute"
                    style={{
                      top: ci * (card.faceUp ? 28 : 14),
                      left: 0,
                      zIndex: ci,
                    }}
                  >
                    {renderCard(
                      card,
                      isSelected('tableau', colIndex, ci),
                      () => handleTableauClick(colIndex, ci)
                    )}
                  </div>
                ))
              )}
            </div>
          ))}
        </div>

        {/* Bottom buttons */}
        <div className="flex gap-3 mt-8 px-2">
          <button
            onClick={handleNewGame}
            className="flex-1 bg-emerald-500 text-white rounded-2xl py-3 text-[18px] font-bold active:bg-emerald-600 transition-colors"
          >
            🔄 新游戏
          </button>
          <button
            onClick={() => navigate('/entertainment')}
            className="flex-1 bg-white/20 text-white rounded-2xl py-3 text-[18px] font-bold active:bg-white/30 transition-colors"
          >
            返回
          </button>
        </div>
      </div>
    </div>
  );
}
