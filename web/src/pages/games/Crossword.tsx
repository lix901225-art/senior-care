import { useState, useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';

interface WordEntry {
  word: string;
  startRow: number;
  startCol: number;
  direction: 'across' | 'down';
  clue: string;
}

interface Puzzle {
  title: string;
  gridSize: number;
  words: WordEntry[];
}

const PUZZLES: Puzzle[] = [
  {
    title: '日常生活',
    gridSize: 6,
    words: [
      { word: '早安', startRow: 0, startCol: 0, direction: 'across', clue: '早上打招呼说____' },
      { word: '早散', startRow: 0, startCol: 0, direction: 'down', clue: '在公园里走路叫____' },
      { word: '喝茶', startRow: 2, startCol: 1, direction: 'across', clue: '泡一杯____' },
      { word: '太极', startRow: 1, startCol: 3, direction: 'down', clue: '老人在公园打____拳' },
      { word: '下棋', startRow: 4, startCol: 0, direction: 'across', clue: '两个人坐下来____' },
    ],
  },
  {
    title: '美食天地',
    gridSize: 6,
    words: [
      { word: '包子', startRow: 0, startCol: 0, direction: 'across', clue: '早餐吃的面食' },
      { word: '米饭', startRow: 0, startCol: 2, direction: 'down', clue: '中国人的主食' },
      { word: '豆腐', startRow: 2, startCol: 0, direction: 'across', clue: '黄豆做的白色食物' },
      { word: '饺子', startRow: 2, startCol: 4, direction: 'down', clue: '过年吃的，有馅的' },
      { word: '面条', startRow: 4, startCol: 1, direction: 'across', clue: '长长的，用筷子吃' },
    ],
  },
  {
    title: '大自然',
    gridSize: 6,
    words: [
      { word: '樱花', startRow: 0, startCol: 0, direction: 'across', clue: '春天粉色的花' },
      { word: '樱阳', startRow: 0, startCol: 0, direction: 'down', clue: '太阳照出来的光' },
      { word: '大海', startRow: 2, startCol: 2, direction: 'across', clue: '蓝色的，很大很大的水' },
      { word: '小鸟', startRow: 1, startCol: 4, direction: 'down', clue: '会飞会唱歌的动物' },
      { word: '山水', startRow: 4, startCol: 0, direction: 'across', clue: '中国画里画的____' },
    ],
  },
  {
    title: '健康养生',
    gridSize: 6,
    words: [
      { word: '锻炼', startRow: 0, startCol: 0, direction: 'across', clue: '运动身体叫____' },
      { word: '睡眠', startRow: 0, startCol: 2, direction: 'down', clue: '晚上闭眼休息' },
      { word: '营养', startRow: 2, startCol: 0, direction: 'across', clue: '食物里的好东西' },
      { word: '散步', startRow: 2, startCol: 4, direction: 'down', clue: '在公园里慢慢走' },
      { word: '开心', startRow: 4, startCol: 1, direction: 'across', clue: '高兴快乐的感觉' },
    ],
  },
  {
    title: '温哥华生活',
    gridSize: 6,
    words: [
      { word: '公园', startRow: 0, startCol: 0, direction: 'across', clue: '城市里种树的地方' },
      { word: '公交', startRow: 0, startCol: 0, direction: 'down', clue: '坐____车出门' },
      { word: '图书', startRow: 2, startCol: 1, direction: 'across', clue: '____馆可以借书' },
      { word: '社区', startRow: 1, startCol: 3, direction: 'down', clue: '邻居们住的____' },
      { word: '活动', startRow: 4, startCol: 0, direction: 'across', clue: '参加社区____' },
    ],
  },
];

type CellInfo = {
  row: number;
  col: number;
  expectedChar: string;
  wordIndices: number[]; // which words this cell belongs to
};

function buildGrid(puzzle: Puzzle) {
  const { gridSize, words } = puzzle;
  const cellMap = new Map<string, CellInfo>();

  words.forEach((w, wi) => {
    for (let i = 0; i < w.word.length; i++) {
      const row = w.direction === 'down' ? w.startRow + i : w.startRow;
      const col = w.direction === 'across' ? w.startCol + i : w.startCol;
      const key = `${row},${col}`;
      const existing = cellMap.get(key);
      if (existing) {
        existing.wordIndices.push(wi);
      } else {
        cellMap.set(key, {
          row,
          col,
          expectedChar: w.word[i],
          wordIndices: [wi],
        });
      }
    }
  });

  return { gridSize, cellMap };
}

export default function Crossword() {
  const navigate = useNavigate();
  const [puzzleIndex, setPuzzleIndex] = useState(0);
  const [inputValues, setInputValues] = useState<Record<string, string>>({});
  const [activeCell, setActiveCell] = useState<string | null>(null);
  const [completed, setCompleted] = useState(false);

  const puzzle = PUZZLES[puzzleIndex];
  const { gridSize, cellMap } = useMemo(() => buildGrid(puzzle), [puzzle]);

  const handleCellTap = useCallback((key: string) => {
    setActiveCell(key);
  }, []);

  const handleInput = useCallback(
    (key: string, value: string) => {
      // Take last character typed (for Chinese IME)
      const char = value.slice(-1);
      const newValues = { ...inputValues, [key]: char };
      setInputValues(newValues);

      // Check completion
      let allCorrect = true;
      for (const [k, cell] of cellMap.entries()) {
        if (newValues[k] !== cell.expectedChar) {
          allCorrect = false;
          break;
        }
      }
      if (allCorrect) {
        setCompleted(true);
      }
    },
    [inputValues, cellMap]
  );

  const handleNextPuzzle = useCallback(() => {
    const next = (puzzleIndex + 1) % PUZZLES.length;
    setPuzzleIndex(next);
    setInputValues({});
    setActiveCell(null);
    setCompleted(false);
  }, [puzzleIndex]);

  const getCellStatus = (key: string): 'empty' | 'correct' | 'wrong' | 'active' => {
    if (activeCell === key) return 'active';
    const val = inputValues[key];
    if (!val) return 'empty';
    const cell = cellMap.get(key);
    if (!cell) return 'empty';
    return val === cell.expectedChar ? 'correct' : 'wrong';
  };

  // Build numbered clues
  const acrossClues = puzzle.words
    .map((w, i) => ({ ...w, index: i }))
    .filter((w) => w.direction === 'across');
  const downClues = puzzle.words
    .map((w, i) => ({ ...w, index: i }))
    .filter((w) => w.direction === 'down');

  return (
    <div className="min-h-screen" style={{ backgroundColor: '#f5f5f0' }}>
      <div className="max-w-[640px] mx-auto px-4 pt-6 pb-8">
        {/* Header */}
        <div className="flex items-center justify-between mb-6">
          <button
            onClick={() => navigate('/entertainment')}
            className="text-[18px] text-gray-500 active:text-gray-700"
          >
            &larr; 返回
          </button>
          <h1 className="text-[24px] font-bold text-[#1a1a1a]">
            填字游戏
          </h1>
          <div className="w-12" />
        </div>

        {/* Puzzle title */}
        <div className="text-center mb-4">
          <span className="inline-block bg-emerald-100 text-emerald-700 rounded-full px-4 py-1 text-[18px] font-bold">
            {puzzle.title}
          </span>
          <span className="ml-3 text-[14px] text-gray-400">
            {puzzleIndex + 1} / {PUZZLES.length}
          </span>
        </div>

        {completed && (
          <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 mb-4 text-center">
            <div className="text-[32px] mb-1">🎉</div>
            <div className="text-[20px] font-bold text-emerald-700">太棒了！全部正确！</div>
          </div>
        )}

        {/* Grid */}
        <div className="flex justify-center mb-6">
          <div
            className="inline-grid gap-[2px] bg-gray-300 p-[2px] rounded-lg"
            style={{
              gridTemplateColumns: `repeat(${gridSize}, 48px)`,
              gridTemplateRows: `repeat(${gridSize}, 48px)`,
            }}
          >
            {Array.from({ length: gridSize * gridSize }, (_, idx) => {
              const row = Math.floor(idx / gridSize);
              const col = idx % gridSize;
              const key = `${row},${col}`;
              const cell = cellMap.get(key);

              if (!cell) {
                return (
                  <div
                    key={key}
                    className="bg-gray-200"
                    style={{ width: 48, height: 48 }}
                  />
                );
              }

              const status = getCellStatus(key);
              const val = inputValues[key] || '';

              let bgColor = '#ffffff';
              let borderColor = 'transparent';
              if (status === 'correct') {
                bgColor = '#d1fae5'; // green-100
              } else if (status === 'wrong') {
                bgColor = '#fee2e2'; // red-100
              } else if (status === 'active') {
                borderColor = '#10b981'; // emerald-500
              }

              return (
                <div
                  key={key}
                  className="relative flex items-center justify-center cursor-pointer"
                  style={{
                    width: 48,
                    height: 48,
                    backgroundColor: bgColor,
                    border: `3px solid ${borderColor}`,
                    borderRadius: 4,
                  }}
                  onClick={() => handleCellTap(key)}
                >
                  <input
                    type="text"
                    value={val}
                    onChange={(e) => handleInput(key, e.target.value)}
                    onFocus={() => setActiveCell(key)}
                    className="absolute inset-0 w-full h-full text-center bg-transparent outline-none caret-emerald-500"
                    style={{
                      fontSize: 24,
                      fontWeight: 'bold',
                      color: status === 'wrong' ? '#dc2626' : '#1a1a1a',
                    }}
                    maxLength={2}
                    autoComplete="off"
                    inputMode="text"
                    enterKeyHint="next"
                  />
                </div>
              );
            })}
          </div>
        </div>

        {/* Clues */}
        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-5 mb-6">
          <h3 className="text-[18px] font-bold mb-3">提示</h3>

          {acrossClues.length > 0 && (
            <div className="mb-4">
              <div className="text-[16px] font-bold text-emerald-600 mb-2">横 →</div>
              {acrossClues.map((w, i) => (
                <div key={i} className="text-[18px] text-gray-700 mb-1.5 leading-relaxed">
                  <span className="font-bold mr-2">横{i + 1}:</span>
                  {w.clue}
                </div>
              ))}
            </div>
          )}

          {downClues.length > 0 && (
            <div>
              <div className="text-[16px] font-bold text-emerald-600 mb-2">竖 ↓</div>
              {downClues.map((w, i) => (
                <div key={i} className="text-[18px] text-gray-700 mb-1.5 leading-relaxed">
                  <span className="font-bold mr-2">竖{i + 1}:</span>
                  {w.clue}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Buttons */}
        <div className="flex gap-3">
          <button
            onClick={handleNextPuzzle}
            className="flex-1 bg-emerald-500 text-white rounded-2xl py-4 text-[18px] font-bold active:bg-emerald-600 transition-colors"
          >
            下一题
          </button>
          <button
            onClick={() => navigate('/entertainment')}
            className="flex-1 bg-gray-200 text-gray-700 rounded-2xl py-4 text-[18px] font-bold active:bg-gray-300 transition-colors"
          >
            返回
          </button>
        </div>
      </div>
    </div>
  );
}
