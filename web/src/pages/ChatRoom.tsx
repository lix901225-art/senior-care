import { useState, useEffect, useRef, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { io, Socket } from 'socket.io-client';
import { getChatHistory } from '../lib/api';
import VoiceInput from '../components/VoiceInput';

interface ChatMessage {
  id: string;
  nickname: string;
  message: string;
  createdAt: string;
  userId?: string;
}

const ROOM_LABELS: Record<string, string> = {
  zh: '中文聊天室',
  en: 'English Chat',
  yue: '粵語聊天室',
  pa: 'Punjabi Chat',
  tl: 'Filipino Chat',
  gardening: '园艺聊天室',
  cooking: '烹饪聊天室',
  health: '健康聊天室',
  travel: '旅行聊天室',
  grandkids: '孙子孙女聊天室',
};

export default function ChatRoom() {
  const { room } = useParams<{ room: string }>();
  const navigate = useNavigate();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [onlineCount, setOnlineCount] = useState(0);
  const [connected, setConnected] = useState(false);
  const socketRef = useRef<Socket | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const token = localStorage.getItem('bc_token') || '';

  // Get current user id from token (stored locally)
  const userIdRef = useRef<string>('');

  // Load history on mount
  useEffect(() => {
    if (!room) return;
    getChatHistory(room, 50)
      .then((history) => {
        setMessages(history);
      })
      .catch(() => {});
  }, [room]);

  // WebSocket connection
  useEffect(() => {
    if (!room) return;

    // In production: connect via same origin. In dev: localhost:3002
    const wsUrl = window.location.hostname === 'localhost'
      ? 'ws://localhost:3002'
      : `${window.location.protocol === 'https:' ? 'wss' : 'ws'}://${window.location.host}`;
    const socket = io(wsUrl, {
      query: { room, userId: token },
      transports: ['websocket', 'polling'],
    });
    socketRef.current = socket;

    socket.on('connect', () => {
      setConnected(true);
    });

    socket.on('disconnect', () => {
      setConnected(false);
    });

    socket.on('newMessage', (msg: ChatMessage) => {
      setMessages((prev) => [...prev, msg]);
    });

    socket.on('onlineCount', (count: number) => {
      setOnlineCount(count);
    });

    // Get own user id from server
    socket.on('userId', (id: string) => {
      userIdRef.current = id;
    });

    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, [room, token]);

  // Auto-scroll to bottom on new messages
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const handleSend = useCallback(() => {
    const text = input.trim();
    if (!text || !socketRef.current) return;

    socketRef.current.emit('sendMessage', {
      room,
      userId: token,
      nickname: '',
      message: text,
    });
    setInput('');
  }, [input, room, token]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        handleSend();
      }
    },
    [handleSend]
  );

  const formatTime = (dateStr: string) => {
    const d = new Date(dateStr);
    return `${d.getHours().toString().padStart(2, '0')}:${d.getMinutes().toString().padStart(2, '0')}`;
  };

  const roomLabel = ROOM_LABELS[room || ''] || room || '';

  return (
    <div className="h-screen flex flex-col" style={{ backgroundColor: '#f5f5f0' }}>
      {/* Header */}
      <div className="bg-white border-b border-gray-200 px-4 flex items-center justify-between shrink-0" style={{ height: 56 }}>
        <button
          onClick={() => navigate('/entertainment')}
          className="text-[18px] text-primary-600 font-medium active:opacity-60"
          style={{ minWidth: 48, minHeight: 48 }}
        >
          &larr; 返回
        </button>
        <div className="text-center">
          <span className="text-[18px] font-bold">💬 {roomLabel}</span>
        </div>
        <div className="flex items-center gap-1.5 text-[14px] text-gray-400" style={{ minWidth: 48 }}>
          <span className={`inline-block w-2.5 h-2.5 rounded-full ${connected ? 'bg-green-400' : 'bg-gray-300'}`} />
          {onlineCount}人在线
        </div>
      </div>

      {/* Messages */}
      <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3">
        {messages.map((msg) => {
          const isMe = msg.userId === userIdRef.current;
          return (
            <div key={msg.id} className={`flex flex-col ${isMe ? 'items-end' : 'items-start'}`}>
              <div className="flex items-center gap-2 mb-0.5">
                <span className="text-[14px] text-gray-400">{msg.nickname}</span>
                <span className="text-[13px] text-gray-300">{formatTime(msg.createdAt)}</span>
              </div>
              <div
                className={`max-w-[80%] rounded-2xl px-4 py-3 text-[18px] leading-relaxed ${
                  isMe
                    ? 'bg-green-100 text-green-900'
                    : 'bg-white text-[#1a1a1a] shadow-sm'
                }`}
              >
                {msg.message}
              </div>
            </div>
          );
        })}
        <div ref={bottomRef} />
      </div>

      {/* Input bar */}
      <div className="bg-white border-t border-gray-200 px-4 py-3 flex items-center gap-2 shrink-0 pb-safe">
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="消息输入框..."
          className="flex-1 border-2 border-gray-200 rounded-xl px-4 text-[18px] outline-none focus:border-primary-500"
          style={{ height: 52 }}
        />
        <VoiceInput
          onResult={(text) => setInput((prev) => prev + text)}
          language={room === 'en' ? 'en-CA' : room === 'yue' ? 'zh-HK' : 'zh-CN'}
        />
        <button
          onClick={handleSend}
          disabled={!input.trim()}
          className="bg-primary-600 text-white text-[18px] font-bold rounded-xl px-5 disabled:opacity-50 active:bg-primary-700 transition-colors shrink-0"
          style={{ height: 52, minHeight: 52 }}
        >
          发送
        </button>
      </div>
    </div>
  );
}
