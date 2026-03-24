import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import type { User, ActivityVenue } from '../types';
import { createActivity, getVenues } from '../lib/api';
import Toast from '../components/Toast';

interface Props {
  user: User;
}

const CATEGORIES = [
  { key: 'tai_chi',   emoji: '🧘', labelZh: '太极拳', defaultImageKey: 'tai_chi' },
  { key: 'fitness',   emoji: '🏃', labelZh: '健身运动', defaultImageKey: 'fitness' },
  { key: 'dance',     emoji: '💃', labelZh: '舞蹈',    defaultImageKey: 'dance' },
  { key: 'social',    emoji: '☕', labelZh: '聚会交友', defaultImageKey: 'social' },
  { key: 'arts',      emoji: '🎨', labelZh: '手工绘画', defaultImageKey: 'arts' },
  { key: 'music',     emoji: '🎵', labelZh: '唱歌音乐', defaultImageKey: 'music' },
  { key: 'health',    emoji: '❤️', labelZh: '健康讲座', defaultImageKey: 'health' },
  { key: 'cooking',   emoji: '🍳', labelZh: '烹饪美食', defaultImageKey: 'cooking' },
  { key: 'games',     emoji: '♟️', labelZh: '棋牌游戏', defaultImageKey: 'games' },
  { key: 'language',  emoji: '📚', labelZh: '语言学习', defaultImageKey: 'language' },
  { key: 'education', emoji: '📖', labelZh: '知识讲座', defaultImageKey: 'education' },
  { key: 'other',     emoji: '📌', labelZh: '其他活动', defaultImageKey: 'other' },
];

const LOCATION_MODES = [
  { key: 'venue', label: '从场馆列表选择', emoji: '🏛️' },
  { key: 'address', label: '输入地址', emoji: '📍' },
];

function StepIndicator({ current, total }: { current: number; total: number }) {
  return (
    <div className="flex items-center gap-2 px-4 py-3">
      {Array.from({ length: total }).map((_, i) => (
        <div
          key={i}
          className={`flex-1 h-1.5 rounded-full transition-colors ${
            i < current ? 'bg-emerald-600' : i === current ? 'bg-emerald-400' : 'bg-gray-200'
          }`}
        />
      ))}
    </div>
  );
}

// Step 1: Choose category
function Step1Category({
  onSelect,
}: {
  onSelect: (cat: typeof CATEGORIES[0]) => void;
}) {
  return (
    <div className="px-4 pt-2 pb-8">
      <h2 className="text-[26px] font-bold text-gray-900 mb-2">选择活动类型</h2>
      <p className="text-[17px] text-gray-500 mb-6">点击下面的图标选择</p>
      <div className="grid grid-cols-3 gap-4">
        {CATEGORIES.map((cat) => (
          <button
            key={cat.key}
            onClick={() => onSelect(cat)}
            className="flex flex-col items-center gap-2 bg-white rounded-2xl p-4 shadow-sm active:scale-95 transition-all border-2 border-transparent active:border-emerald-400"
            style={{ minHeight: 110 }}
          >
            <span className="text-[48px] leading-none">{cat.emoji}</span>
            <span className="text-[16px] font-semibold text-gray-800 text-center leading-tight">
              {cat.labelZh}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

// Step 2: Fill details
function Step2Details({
  category,
  onBack,
  onNext,
  formData,
  setFormData,
  venues,
  venuesLoading,
}: {
  category: typeof CATEGORIES[0];
  onBack: () => void;
  onNext: () => void;
  formData: FormData;
  setFormData: (d: FormData) => void;
  venues: ActivityVenue[];
  venuesLoading: boolean;
}) {
  const [locationMode, setLocationMode] = useState<'venue' | 'address'>(
    formData.venueId ? 'venue' : 'address',
  );
  const [venueSearch, setVenueSearch] = useState('');

  const filteredVenues = venues.filter((v) =>
    venueSearch.trim() === '' ||
    v.name.toLowerCase().includes(venueSearch.toLowerCase()) ||
    (v.nameZh || '').includes(venueSearch),
  );

  const canProceed =
    formData.title.trim() &&
    formData.startTime &&
    (formData.venueId || formData.customAddress.trim());

  return (
    <div className="px-4 pt-2 pb-8">
      <div className="flex items-center gap-3 mb-5">
        <span className="text-[42px]">{category.emoji}</span>
        <div>
          <h2 className="text-[24px] font-bold text-gray-900">{category.labelZh}</h2>
          <p className="text-[15px] text-gray-500">填写活动信息</p>
        </div>
      </div>

      <div className="space-y-5">
        {/* Title */}
        <div>
          <label className="block text-[18px] font-semibold text-gray-800 mb-2">
            活动名称 <span className="text-red-500">*</span>
          </label>
          <input
            type="text"
            value={formData.title}
            onChange={(e) => setFormData({ ...formData, title: e.target.value })}
            placeholder={`例：${category.labelZh}活动`}
            className="w-full border-2 border-gray-200 rounded-2xl px-4 text-[18px] focus:border-emerald-400 outline-none transition-colors"
            style={{ minHeight: 56 }}
          />
        </div>

        {/* Chinese title */}
        <div>
          <label className="block text-[17px] font-semibold text-gray-700 mb-2">
            中文名称（可选）
          </label>
          <input
            type="text"
            value={formData.titleZh}
            onChange={(e) => setFormData({ ...formData, titleZh: e.target.value })}
            placeholder="中文活动名称"
            className="w-full border-2 border-gray-200 rounded-2xl px-4 text-[18px] focus:border-emerald-400 outline-none transition-colors"
            style={{ minHeight: 56 }}
          />
        </div>

        {/* Start time */}
        <div>
          <label className="block text-[18px] font-semibold text-gray-800 mb-2">
            活动时间 <span className="text-red-500">*</span>
          </label>
          <input
            type="datetime-local"
            value={formData.startTime}
            onChange={(e) => setFormData({ ...formData, startTime: e.target.value })}
            className="w-full border-2 border-gray-200 rounded-2xl px-4 text-[18px] focus:border-emerald-400 outline-none transition-colors"
            style={{ minHeight: 56 }}
          />
        </div>

        {/* End time */}
        <div>
          <label className="block text-[17px] font-semibold text-gray-700 mb-2">
            结束时间（可选）
          </label>
          <input
            type="datetime-local"
            value={formData.endTime}
            onChange={(e) => setFormData({ ...formData, endTime: e.target.value })}
            min={formData.startTime}
            className="w-full border-2 border-gray-200 rounded-2xl px-4 text-[18px] focus:border-emerald-400 outline-none transition-colors"
            style={{ minHeight: 56 }}
          />
        </div>

        {/* Location */}
        <div>
          <label className="block text-[18px] font-semibold text-gray-800 mb-3">
            活动地点 <span className="text-red-500">*</span>
          </label>
          {/* Location mode tabs */}
          <div className="flex gap-2 mb-4">
            {LOCATION_MODES.map((mode) => (
              <button
                key={mode.key}
                onClick={() => {
                  setLocationMode(mode.key as 'venue' | 'address');
                  if (mode.key === 'venue') {
                    setFormData({ ...formData, customAddress: '' });
                  } else {
                    setFormData({ ...formData, venueId: '' });
                  }
                }}
                className={`flex-1 py-3 rounded-xl text-[16px] font-semibold flex items-center justify-center gap-2 transition-colors ${
                  locationMode === mode.key
                    ? 'bg-emerald-600 text-white'
                    : 'bg-gray-100 text-gray-600'
                }`}
                style={{ minHeight: 52 }}
              >
                {mode.emoji} {mode.label}
              </button>
            ))}
          </div>

          {locationMode === 'venue' ? (
            <div>
              {venuesLoading ? (
                <div className="text-center py-4 text-gray-400">加载场馆列表...</div>
              ) : (
                <>
                  <input
                    type="text"
                    value={venueSearch}
                    onChange={(e) => setVenueSearch(e.target.value)}
                    placeholder="搜索场馆名称..."
                    className="w-full border-2 border-gray-200 rounded-2xl px-4 text-[17px] focus:border-emerald-400 outline-none mb-3"
                    style={{ minHeight: 52 }}
                  />
                  <div className="max-h-52 overflow-y-auto rounded-2xl border-2 border-gray-200">
                    {filteredVenues.slice(0, 30).map((venue) => (
                      <button
                        key={venue.id}
                        onClick={() => setFormData({ ...formData, venueId: venue.id })}
                        className={`w-full text-left px-4 py-3 border-b border-gray-100 last:border-b-0 text-[16px] transition-colors ${
                          formData.venueId === venue.id
                            ? 'bg-emerald-50 text-emerald-700 font-semibold'
                            : 'text-gray-700 active:bg-gray-50'
                        }`}
                        style={{ minHeight: 56 }}
                      >
                        <div className="font-medium">{venue.nameZh || venue.name}</div>
                        <div className="text-[14px] text-gray-400 truncate">{venue.address}</div>
                      </button>
                    ))}
                    {filteredVenues.length === 0 && (
                      <div className="text-center py-6 text-gray-400 text-[16px]">没有找到场馆</div>
                    )}
                  </div>
                </>
              )}
            </div>
          ) : (
            <input
              type="text"
              value={formData.customAddress}
              onChange={(e) => setFormData({ ...formData, customAddress: e.target.value })}
              placeholder="输入详细地址，例：Richmond Public Library"
              className="w-full border-2 border-gray-200 rounded-2xl px-4 text-[18px] focus:border-emerald-400 outline-none"
              style={{ minHeight: 56 }}
            />
          )}
        </div>

        {/* Max participants */}
        <div>
          <label className="block text-[17px] font-semibold text-gray-700 mb-2">
            人数上限（可选，不填表示不限）
          </label>
          <input
            type="number"
            value={formData.maxParticipants || ''}
            onChange={(e) => setFormData({ ...formData, maxParticipants: e.target.value ? parseInt(e.target.value) : undefined })}
            placeholder="例：20"
            min={2}
            max={500}
            className="w-full border-2 border-gray-200 rounded-2xl px-4 text-[18px] focus:border-emerald-400 outline-none"
            style={{ minHeight: 56 }}
          />
        </div>

        {/* Requires registration */}
        <div>
          <label className="block text-[17px] font-semibold text-gray-700 mb-3">
            是否需要报名？
          </label>
          <div className="flex gap-3">
            {[
              { value: false, label: '不需要，来就行', emoji: '✅' },
              { value: true,  label: '需要提前报名',   emoji: '📝' },
            ].map((opt) => (
              <button
                key={String(opt.value)}
                onClick={() => setFormData({ ...formData, requiresRegistration: opt.value })}
                className={`flex-1 py-4 rounded-xl text-[16px] font-semibold flex flex-col items-center gap-1 transition-colors ${
                  formData.requiresRegistration === opt.value
                    ? 'bg-emerald-600 text-white'
                    : 'bg-gray-100 text-gray-700'
                }`}
                style={{ minHeight: 72 }}
              >
                <span className="text-[24px]">{opt.emoji}</span>
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Fee */}
        <div>
          <label className="block text-[17px] font-semibold text-gray-700 mb-3">
            费用
          </label>
          <div className="flex gap-3 mb-3">
            {[
              { value: true,  label: '免费', emoji: '🆓' },
              { value: false, label: '收费', emoji: '💰' },
            ].map((opt) => (
              <button
                key={String(opt.value)}
                onClick={() => setFormData({ ...formData, isFree: opt.value })}
                className={`flex-1 py-4 rounded-xl text-[16px] font-semibold flex flex-col items-center gap-1 transition-colors ${
                  formData.isFree === opt.value
                    ? 'bg-emerald-600 text-white'
                    : 'bg-gray-100 text-gray-700'
                }`}
                style={{ minHeight: 72 }}
              >
                <span className="text-[24px]">{opt.emoji}</span>
                {opt.label}
              </button>
            ))}
          </div>
          {!formData.isFree && (
            <input
              type="number"
              value={formData.price || ''}
              onChange={(e) => setFormData({ ...formData, price: e.target.value ? parseFloat(e.target.value) : undefined })}
              placeholder="金额（$）"
              min={0}
              step={0.5}
              className="w-full border-2 border-gray-200 rounded-2xl px-4 text-[18px] focus:border-emerald-400 outline-none"
              style={{ minHeight: 56 }}
            />
          )}
        </div>

        {/* Description */}
        <div>
          <label className="block text-[17px] font-semibold text-gray-700 mb-2">
            活动介绍（可选）
          </label>
          <textarea
            value={formData.description}
            onChange={(e) => setFormData({ ...formData, description: e.target.value })}
            placeholder="介绍一下活动内容，欢迎大家来参加..."
            rows={4}
            className="w-full border-2 border-gray-200 rounded-2xl px-4 py-3 text-[17px] focus:border-emerald-400 outline-none resize-none"
          />
        </div>
      </div>

      {/* Buttons */}
      <div className="flex gap-3 mt-6">
        <button
          onClick={onBack}
          className="flex-1 bg-gray-100 text-gray-700 text-[18px] font-bold py-4 rounded-2xl active:bg-gray-200"
          style={{ minHeight: 56 }}
        >
          ← 返回
        </button>
        <button
          onClick={onNext}
          disabled={!canProceed}
          className="flex-[2] bg-emerald-600 text-white text-[18px] font-bold py-4 rounded-2xl active:bg-emerald-700 disabled:opacity-40 transition-colors"
          style={{ minHeight: 56 }}
        >
          预览 →
        </button>
      </div>
    </div>
  );
}

// Step 3: Preview
function Step3Preview({
  category,
  formData,
  venues,
  onBack,
  onPublish,
  publishing,
}: {
  category: typeof CATEGORIES[0];
  formData: FormData;
  venues: ActivityVenue[];
  onBack: () => void;
  onPublish: () => void;
  publishing: boolean;
}) {
  const venue = venues.find((v) => v.id === formData.venueId);
  const startDate = formData.startTime ? new Date(formData.startTime) : null;

  return (
    <div className="px-4 pt-2 pb-8">
      <h2 className="text-[24px] font-bold text-gray-900 mb-2">确认活动信息</h2>
      <p className="text-[16px] text-gray-500 mb-5">确认无误后点击"发布"</p>

      <div className="bg-white rounded-2xl shadow-sm overflow-hidden mb-5">
        {/* Header */}
        <div className="bg-emerald-50 p-5 border-b border-emerald-100">
          <div className="flex items-center gap-3">
            <span className="text-[48px]">{category.emoji}</span>
            <div>
              <div className="text-[22px] font-bold text-gray-900">
                {formData.titleZh || formData.title}
              </div>
              {formData.titleZh && formData.title !== formData.titleZh && (
                <div className="text-[15px] text-gray-500">{formData.title}</div>
              )}
              <div className="mt-1">
                <span className="inline-block bg-emerald-100 text-emerald-700 px-3 py-1 rounded-full text-[14px] font-medium">
                  {category.labelZh}
                </span>
                <span className="inline-block ml-2 bg-gray-100 text-gray-600 px-3 py-1 rounded-full text-[14px]">
                  邻居发起
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Details */}
        <div className="p-5 space-y-4">
          <div className="flex items-start gap-3">
            <span className="text-[22px] mt-0.5">🕐</span>
            <div>
              <div className="text-[17px] font-semibold text-gray-900">
                {startDate
                  ? startDate.toLocaleDateString('zh-CN', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'long' })
                  : ''}
              </div>
              <div className="text-[16px] text-gray-600">
                {startDate
                  ? startDate.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
                  : ''}
                {formData.endTime && ` — ${new Date(formData.endTime).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}`}
              </div>
            </div>
          </div>

          <div className="flex items-start gap-3">
            <span className="text-[22px] mt-0.5">📍</span>
            <div>
              <div className="text-[17px] font-semibold text-gray-900">
                {venue ? (venue.nameZh || venue.name) : formData.customAddress}
              </div>
              {venue && <div className="text-[15px] text-gray-500">{venue.address}</div>}
            </div>
          </div>

          {formData.maxParticipants && (
            <div className="flex items-center gap-3">
              <span className="text-[22px]">👥</span>
              <div className="text-[17px] text-gray-800">
                人数上限：{formData.maxParticipants} 人
              </div>
            </div>
          )}

          <div className="flex items-center gap-3">
            <span className="text-[22px]">{formData.isFree ? '🆓' : '💰'}</span>
            <div className="text-[17px] text-gray-800">
              {formData.isFree ? '免费活动' : `收费：$${formData.price || '待定'}`}
            </div>
          </div>

          <div className="flex items-center gap-3">
            <span className="text-[22px]">{formData.requiresRegistration ? '📝' : '✅'}</span>
            <div className="text-[17px] text-gray-800">
              {formData.requiresRegistration ? '需要提前报名' : '无需报名，来就行'}
            </div>
          </div>

          {formData.description && (
            <div className="pt-3 border-t border-gray-100">
              <div className="text-[16px] text-gray-600 whitespace-pre-line">{formData.description}</div>
            </div>
          )}
        </div>
      </div>

      <div className="bg-amber-50 rounded-2xl p-4 mb-5 border border-amber-200">
        <p className="text-[15px] text-amber-700">
          ⚠️ 发布后，附近的老人朋友都能看到这个活动。请确保信息准确，如有变动请及时更新。
        </p>
      </div>

      <div className="flex gap-3">
        <button
          onClick={onBack}
          disabled={publishing}
          className="flex-1 bg-gray-100 text-gray-700 text-[18px] font-bold py-4 rounded-2xl active:bg-gray-200 disabled:opacity-50"
          style={{ minHeight: 56 }}
        >
          ← 修改
        </button>
        <button
          onClick={onPublish}
          disabled={publishing}
          className="flex-[2] bg-emerald-600 text-white text-[20px] font-bold py-4 rounded-2xl active:bg-emerald-700 disabled:opacity-60 transition-colors"
          style={{ minHeight: 56 }}
        >
          {publishing ? '发布中...' : '🎉 立即发布'}
        </button>
      </div>
    </div>
  );
}

interface FormData {
  title: string;
  titleZh: string;
  description: string;
  startTime: string;
  endTime: string;
  venueId: string;
  customAddress: string;
  maxParticipants: number | undefined;
  requiresRegistration: boolean;
  isFree: boolean;
  price: number | undefined;
}

export default function CreateActivity({ user }: Props) {
  const navigate = useNavigate();
  const [step, setStep] = useState(0);
  const [category, setCategory] = useState<typeof CATEGORIES[0] | null>(null);
  const [venues, setVenues] = useState<ActivityVenue[]>([]);
  const [venuesLoading, setVenuesLoading] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [showToast, setShowToast] = useState(false);
  const [toastMessage, setToastMessage] = useState('');
  const [formData, setFormData] = useState<FormData>({
    title: '',
    titleZh: '',
    description: '',
    startTime: '',
    endTime: '',
    venueId: '',
    customAddress: '',
    maxParticipants: undefined,
    requiresRegistration: false,
    isFree: true,
    price: undefined,
  });

  // Load venues when step 2 is reached
  useEffect(() => {
    if (step === 1 && venues.length === 0) {
      setVenuesLoading(true);
      getVenues()
        .then(setVenues)
        .catch(() => {})
        .finally(() => setVenuesLoading(false));
    }
  }, [step]);

  const handleSelectCategory = (cat: typeof CATEGORIES[0]) => {
    setCategory(cat);
    setFormData((prev) => ({ ...prev, title: cat.labelZh }));
    setStep(1);
  };

  const handlePublish = async () => {
    if (!category) return;
    setPublishing(true);
    try {
      const venue = venues.find((v) => v.id === formData.venueId);
      const activity = await createActivity({
        category: category.key,
        title: formData.title,
        titleZh: formData.titleZh || formData.title,
        description: formData.description || undefined,
        descriptionZh: formData.description || undefined,
        startTime: new Date(formData.startTime).toISOString(),
        endTime: formData.endTime ? new Date(formData.endTime).toISOString() : undefined,
        venueId: formData.venueId || undefined,
        customAddress: formData.customAddress || undefined,
        maxParticipants: formData.maxParticipants,
        requiresRegistration: formData.requiresRegistration,
        isFree: formData.isFree,
        price: formData.price,
        defaultImageKey: category.defaultImageKey,
        languages: ['zh'],
      });
      setToastMessage('活动发布成功！🎉');
      setShowToast(true);
      setTimeout(() => {
        navigate(`/activities/${activity.id}`);
      }, 1500);
    } catch (err) {
      setToastMessage((err as Error).message || '发布失败，请重试');
      setShowToast(true);
    } finally {
      setPublishing(false);
    }
  };

  const TOTAL_STEPS = 3;

  return (
    <div style={{ backgroundColor: '#f5f5f0', minHeight: '100vh', paddingBottom: 40 }}>
      {/* Header */}
      <div className="sticky top-0 z-40 bg-white border-b border-gray-100 shadow-sm">
        <div className="max-w-[640px] mx-auto px-4 py-3 flex items-center justify-between">
          <button
            onClick={() => {
              if (step === 0) navigate(-1);
              else setStep(step - 1);
            }}
            className="text-[20px] text-emerald-600 font-medium"
            style={{ minHeight: 48 }}
          >
            {step === 0 ? '✕ 取消' : '← 上一步'}
          </button>
          <h1 className="text-[20px] font-bold text-gray-900">发起活动</h1>
          <div className="text-[16px] text-gray-400">
            {step + 1}/{TOTAL_STEPS}
          </div>
        </div>
        <StepIndicator current={step} total={TOTAL_STEPS} />
      </div>

      <div className="max-w-[640px] mx-auto pt-4">
        {step === 0 && (
          <Step1Category onSelect={handleSelectCategory} />
        )}
        {step === 1 && category && (
          <Step2Details
            category={category}
            onBack={() => setStep(0)}
            onNext={() => setStep(2)}
            formData={formData}
            setFormData={setFormData}
            venues={venues}
            venuesLoading={venuesLoading}
          />
        )}
        {step === 2 && category && (
          <Step3Preview
            category={category}
            formData={formData}
            venues={venues}
            onBack={() => setStep(1)}
            onPublish={handlePublish}
            publishing={publishing}
          />
        )}
      </div>

      <Toast message={toastMessage} visible={showToast} onClose={() => setShowToast(false)} />
    </div>
  );
}
