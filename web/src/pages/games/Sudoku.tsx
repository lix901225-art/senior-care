import { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';

type Difficulty = 'easy' | 'medium' | 'hard';

const DIFFICULTY_LABELS: Record<Difficulty, string> = {
  easy: '简单',
  medium: '中等',
  hard: '困难',
};

const CELLS_GIVEN: Record<Difficulty, number> = {
  easy: 40,
  medium: 30,
  hard: 25,
};

// --- Sudoku generator ---

function shuffleArray<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function isValidPlacement(board: number[][], row: number, col: number, num: number): boolean {
  for (let i = 0; i < 9; i++) {
    if (board[row][i] === num) return false;
    if (board[i][col] === num) return false;
  }
  const boxRow = Math.floor(row / 3) * 3;
  const boxCol = Math.floor(col / 3) * 3;
  for (let r = boxRow; r < boxRow + 3; r++) {
    for (let c = boxCol; c < boxCol + 3; c++) {
      if (board[r][c] === num) return false;
    }
  }
  return true;
}

function solveBoardBacktrack(board: number[][]): boolean {
  for (let r = 0; r < 9; r++) {
    for (let c = 0; c < 9; c++) {
      if (board[r][c] === 0) {
        const nums = shuffleArray([1, 2, 3, 4, 5, 6, 7, 8, 9]);
        for (const num of nums) {
          if (isValidPlacement(board, r, c, num)) {
            board[r][c] = num;
            if (solveBoardBacktrack(board)) return true;
            board[r][c] = 0;
          }
        }
        return false;
      }
    }
  }
  return true;
}

function generateCompleteBoard(): number[][] {
  const board = Array.from({ length: 9 }, () => Array(9).fill(0));
  // Fill diagonal 3x3 boxes first
  for (let box = 0; box < 3; box++) {
    const nums = shuffleArray([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    let idx = 0;
    for (let r = box * 3; r < box * 3 + 3; r++) {
      for (let c = box * 3; c < box * 3 + 3; c++) {
        board[r][c] = nums[idx++];
      }
    }
  }
  solveBoardBacktrack(board);
  return board;
}

function createPuzzle(
  solution: number[][],
  difficulty: Difficulty
): { puzzle: (number | null)[][]; given: boolean[][] } {
  const totalCells = 81;
  const cellsToKeep = CELLS_GIVEN[difficulty];
  const cellsToRemove = totalCells - cellsToKeep;

  const puzzle: (number | null)[][] = solution.map((row) => [...row]);
  const given: boolean[][] = Array.from({ length: 9 }, () => Array(9).fill(true));

  const positions = shuffleArray(
    Array.from({ length: 81 }, (_, i) => [Math.floor(i / 9), i % 9] as [number, number])
  );

  let removed = 0;
  for (const [r, c] of positions) {
    if (removed >= cellsToRemove) break;
    puzzle[r][c] = null;
    given[r][c] = false;
    removed++;
  }

  return { puzzle, given };
}

// --- Confetti ---

interface ConfettiPiece {
  id: number;
  x: number;
  color: string;
  delay: number;
  duration: number;
}

function Confetti() {
  const pieces: ConfettiPiece[] = Array.from({ length: 40 }, (_, i) => ({
    id: i,
    x: Math.random() * 100,
    color: ['#10b981', '#f59e0b', '#ef4444', '#3b82f6', '#8b5cf6', '#ec4899'][
      Math.floor(Math.random() * 6)
    ],
    delay: Math.random() * 2,
    duration: 2 + Math.random() * 2,
  }));

  return (
    <div className="fixed inset-0 pointer-events-none z-50 overflow-hidden">
      {pieces.map((p) => (
        <div
          key={p.id}
          className="absolute w-3 h-3 rounded-sm animate-confetti-fall"
          style={{
            left: `${p.x}%`,
            backgroundColor: p.color,
            animationDelay: `${p.delay}s`,
            animationDuration: `${p.duration}s`,
          }}
        />
      ))}
      <style>{`
        @keyframes confetti-fall {
          0% { top: -10%; opacity: 1; transform: rotate(0deg) scale(1); }
          100% { top: 110%; opacity: 0; transform: rotate(720deg) scale(0.3); }
        }
        .animate-confetti-fall {
          animation-name: confetti-fall;
          animation-timing-function: cubic-bezier(0.25, 0.46, 0.45, 0.94);
          animation-fill-mode: forwards;
        }
      `}</style>
    </div>
  );
}

// --- Main component ---

export default function Sudoku() {
  const navigate = useNavigate();
  const [difficulty, setDifficulty] = useState<Difficulty>('easy');
  const [board, setBoard] = useState<(number | null)[][]>([]);
  const [solution, setSolution] = useState<number[][]>([]);
  const [given, setGiven] = useState<boolean[][]>([]);
  const [selected, setSelected] = useState<[number, number] | null>(null);
  const [errors, setErrors] = useState<Set<string>>(new Set());
  const [timer, setTimer] = useState(0);
  const [completed, setCompleted] = useState(false);
  const [showConfetti, setShowConfetti] = useState(false);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const startNewGame = useCallback(
    (diff: Difficulty) => {
      const sol = generateCompleteBoard();
      const { puzzle, given: givenCells } = createPuzzle(sol, diff);
      setSolution(sol);
      setBoard(puzzle);
      setGiven(givenCells);
      setSelected(null);
      setErrors(new Set());
      setTimer(0);
      setCompleted(false);
      setShowConfetti(false);
      setDifficulty(diff);
    },
    []
  );

  // Initialize game
  useEffect(() => {
    startNewGame('easy');
  }, [startNewGame]);

  // Timer
  useEffect(() => {
    if (completed) {
      if (timerRef.current) clearInterval(timerRef.current);
      return;
    }
    timerRef.current = setInterval(() => {
      setTimer((t) => t + 1);
    }, 1000);
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [completed]);

  // Check for errors in the current board
  const computeErrors = useCallback(
    (currentBoard: (number | null)[][]) => {
      const errs = new Set<string>();
      for (let r = 0; r < 9; r++) {
        for (let c = 0; c < 9; c++) {
          const val = currentBoard[r][c];
          if (val === null) continue;
          // Check row
          for (let cc = 0; cc < 9; cc++) {
            if (cc !== c && currentBoard[r][cc] === val) {
              if (!given[r][c]) errs.add(`${r}-${c}`);
              if (!given[r][cc]) errs.add(`${r}-${cc}`);
            }
          }
          // Check col
          for (let rr = 0; rr < 9; rr++) {
            if (rr !== r && currentBoard[rr][c] === val) {
              if (!given[r][c]) errs.add(`${r}-${c}`);
              if (!given[rr][c]) errs.add(`${rr}-${c}`);
            }
          }
          // Check box
          const br = Math.floor(r / 3) * 3;
          const bc = Math.floor(c / 3) * 3;
          for (let rr = br; rr < br + 3; rr++) {
            for (let cc = bc; cc < bc + 3; cc++) {
              if (rr !== r || cc !== c) {
                if (currentBoard[rr][cc] === val) {
                  if (!given[r][c]) errs.add(`${r}-${c}`);
                  if (!given[rr][cc]) errs.add(`${rr}-${cc}`);
                }
              }
            }
          }
        }
      }
      return errs;
    },
    [given]
  );

  // Check completion
  const checkCompletion = useCallback(
    (currentBoard: (number | null)[][]) => {
      for (let r = 0; r < 9; r++) {
        for (let c = 0; c < 9; c++) {
          if (currentBoard[r][c] === null) return false;
        }
      }
      // All filled — check if matches solution
      for (let r = 0; r < 9; r++) {
        for (let c = 0; c < 9; c++) {
          if (currentBoard[r][c] !== solution[r][c]) return false;
        }
      }
      return true;
    },
    [solution]
  );

  const handleCellClick = (r: number, c: number) => {
    if (completed) return;
    if (given[r]?.[c]) {
      setSelected([r, c]);
      return;
    }
    setSelected([r, c]);
  };

  const handleNumberInput = (num: number | null) => {
    if (!selected || completed) return;
    const [r, c] = selected;
    if (given[r][c]) return;

    const newBoard = board.map((row) => [...row]);
    newBoard[r][c] = num;
    setBoard(newBoard);

    const errs = computeErrors(newBoard);
    setErrors(errs);

    if (num !== null && errs.size === 0 && checkCompletion(newBoard)) {
      setCompleted(true);
      setShowConfetti(true);
      setTimeout(() => setShowConfetti(false), 5000);
    }
  };

  const handleHint = () => {
    if (completed) return;
    // Find an empty cell and fill it
    const emptyCells: [number, number][] = [];
    for (let r = 0; r < 9; r++) {
      for (let c = 0; c < 9; c++) {
        if (board[r][c] === null) {
          emptyCells.push([r, c]);
        }
      }
    }
    if (emptyCells.length === 0) return;

    const [r, c] = emptyCells[Math.floor(Math.random() * emptyCells.length)];
    const newBoard = board.map((row) => [...row]);
    newBoard[r][c] = solution[r][c];

    const newGiven = given.map((row) => [...row]);
    newGiven[r][c] = true;

    setBoard(newBoard);
    setGiven(newGiven);
    setSelected([r, c]);

    const errs = computeErrors(newBoard);
    setErrors(errs);

    if (errs.size === 0 && checkCompletion(newBoard)) {
      setCompleted(true);
      setShowConfetti(true);
      setTimeout(() => setShowConfetti(false), 5000);
    }
  };

  const formatTime = (seconds: number) => {
    const m = Math.floor(seconds / 60)
      .toString()
      .padStart(2, '0');
    const s = (seconds % 60).toString().padStart(2, '0');
    return `${m}:${s}`;
  };

  if (board.length === 0) return null;

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col items-center pb-8">
      {showConfetti && <Confetti />}

      {/* Header */}
      <div className="w-full max-w-md px-4 pt-4">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <span className="text-2xl">🔢</span>
            <h1 className="text-xl font-bold text-gray-800">数独</h1>
          </div>
          <div className="flex items-center gap-1 text-lg text-gray-600 font-mono">
            <span>⏱</span>
            <span>{formatTime(timer)}</span>
          </div>
        </div>

        {/* Difficulty selector */}
        <div className="flex gap-2 mb-4">
          {(['easy', 'medium', 'hard'] as Difficulty[]).map((d) => (
            <button
              key={d}
              onClick={() => startNewGame(d)}
              className={`flex-1 py-2 rounded-lg text-base font-medium transition-colors ${
                difficulty === d
                  ? 'bg-emerald-500 text-white shadow-md'
                  : 'bg-white text-gray-600 border border-gray-200 hover:bg-gray-100'
              }`}
            >
              {DIFFICULTY_LABELS[d]}
            </button>
          ))}
        </div>
      </div>

      {/* Grid */}
      <div className="w-full max-w-md px-4">
        <div
          className="mx-auto border-2 border-gray-800 bg-white"
          style={{ width: 'fit-content' }}
        >
          {board.map((row, r) => (
            <div key={r} className="flex">
              {row.map((cell, c) => {
                const isSelected =
                  selected !== null && selected[0] === r && selected[1] === c;
                const isHighlighted =
                  selected !== null &&
                  !isSelected &&
                  (selected[0] === r ||
                    selected[1] === c ||
                    (Math.floor(selected[0] / 3) === Math.floor(r / 3) &&
                      Math.floor(selected[1] / 3) === Math.floor(c / 3)));
                const isSameNumber =
                  selected !== null &&
                  !isSelected &&
                  cell !== null &&
                  board[selected[0]][selected[1]] !== null &&
                  cell === board[selected[0]][selected[1]];
                const isError = errors.has(`${r}-${c}`);
                const isGiven = given[r]?.[c];

                const borderRight =
                  c === 2 || c === 5
                    ? 'border-r-2 border-r-gray-800'
                    : c < 8
                    ? 'border-r border-r-gray-300'
                    : '';
                const borderBottom =
                  r === 2 || r === 5
                    ? 'border-b-2 border-b-gray-800'
                    : r < 8
                    ? 'border-b border-b-gray-300'
                    : '';

                let bgColor = 'bg-white';
                if (isSelected) bgColor = 'bg-emerald-100';
                else if (isSameNumber) bgColor = 'bg-emerald-50';
                else if (isHighlighted) bgColor = 'bg-gray-100';

                let textColor = 'text-gray-800';
                if (isError) textColor = 'text-red-500';
                else if (isGiven) textColor = 'text-gray-600';
                else textColor = 'text-emerald-700';

                return (
                  <button
                    key={c}
                    onClick={() => handleCellClick(r, c)}
                    className={`flex items-center justify-center font-bold select-none transition-colors
                      ${borderRight} ${borderBottom} ${bgColor} ${textColor}
                      ${isError ? 'bg-red-50' : ''}
                      ${isSelected ? 'ring-2 ring-emerald-400 ring-inset z-10' : ''}
                    `}
                    style={{
                      width: '44px',
                      height: '44px',
                      fontSize: '24px',
                      minWidth: '44px',
                      minHeight: '44px',
                    }}
                  >
                    {cell ?? ''}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      </div>

      {/* Completion message */}
      {completed && (
        <div className="mt-4 text-center">
          <p className="text-2xl font-bold text-emerald-600">
            🎉 恭喜完成！
          </p>
          <p className="text-gray-500 mt-1">
            用时 {formatTime(timer)} · {DIFFICULTY_LABELS[difficulty]}
          </p>
        </div>
      )}

      {/* Number pad */}
      {!completed && (
        <div className="w-full max-w-md px-4 mt-4">
          <div className="grid grid-cols-5 gap-2">
            {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((num) => (
              <button
                key={num}
                onClick={() => handleNumberInput(num)}
                className="bg-white border border-gray-200 rounded-xl font-bold text-gray-700 hover:bg-emerald-50 active:bg-emerald-100 transition-colors shadow-sm"
                style={{
                  height: '52px',
                  fontSize: '24px',
                }}
              >
                {num}
              </button>
            ))}
            <button
              onClick={() => handleNumberInput(null)}
              className="bg-white border border-gray-200 rounded-xl font-bold text-red-400 hover:bg-red-50 active:bg-red-100 transition-colors shadow-sm"
              style={{
                height: '52px',
                fontSize: '20px',
              }}
            >
              ✕
            </button>
          </div>
        </div>
      )}

      {/* Action buttons */}
      <div className="w-full max-w-md px-4 mt-4 flex gap-3">
        <button
          onClick={handleHint}
          disabled={completed}
          className="flex-1 py-3 bg-amber-50 text-amber-700 border border-amber-200 rounded-xl font-medium text-base hover:bg-amber-100 active:bg-amber-200 transition-colors disabled:opacity-40"
        >
          💡 提示
        </button>
        <button
          onClick={() => startNewGame(difficulty)}
          className="flex-1 py-3 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-xl font-medium text-base hover:bg-emerald-100 active:bg-emerald-200 transition-colors"
        >
          🔄 新游戏
        </button>
      </div>

      {/* Back button */}
      <div className="w-full max-w-md px-4 mt-4">
        <button
          onClick={() => navigate('/entertainment')}
          className="w-full py-3 text-gray-500 text-base hover:text-gray-700 transition-colors"
        >
          ← 返回娱乐
        </button>
      </div>
    </div>
  );
}
