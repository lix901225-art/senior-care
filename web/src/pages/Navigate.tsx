import { useState, useEffect, useRef, useCallback } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { APIProvider, Map, AdvancedMarker, useMap, useMapsLibrary } from '@vis.gl/react-google-maps';
import type { User, Activity } from '../types';
import { getActivity, getTransit, getHomeDirections, sendSos, safetyArrived, joinActivity, translateText } from '../lib/api';
import Toast from '../components/Toast';

interface Props {
  user: User;
}

interface NavTransitData {
  duration: string;
  distance: string;
  durationSec: number;
  polyline: string;
  startLat?: number;
  startLng?: number;
  endLat?: number;
  endLng?: number;
  lines?: { bus: string; from: string; to: string; stops: number }[];
  transitStops?: { name: string; lat: number; lng: number; type: string; busLine: string; totalStops: number }[];
  steps: {
    instruction: string;
    distance: string;
    duration: string;
    durationSec: number;
    startLat: number;
    startLng: number;
    endLat: number;
    endLng: number;
    polyline: string;
    travelMode: string;
    transitDetails?: {
      lineName: string;
      vehicleType: string;
      departureStop: { name: string; lat: number; lng: number };
      arrivalStop: { name: string; lat: number; lng: number };
      numStops: number;
    };
  }[];
}

interface TranslatedStep {
  stepNumber: number;
  icon: string;
  instruction: string;
  detail: string;
  duration: string;
  distance: string;
  busLine?: string;
  stops?: number;
  fromStop?: string;
  toStop?: string;
}

// ============================================================
// Utility functions
// ============================================================

function decodePolyline(encoded: string): { lat: number; lng: number }[] {
  const points: { lat: number; lng: number }[] = [];
  let index = 0;
  let lat = 0;
  let lng = 0;
  while (index < encoded.length) {
    let shift = 0;
    let result = 0;
    let byte: number;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    lat += result & 1 ? ~(result >> 1) : result >> 1;
    shift = 0;
    result = 0;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    lng += result & 1 ? ~(result >> 1) : result >> 1;
    points.push({ lat: lat / 1e5, lng: lng / 1e5 });
  }
  return points;
}

function distanceM(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function getProgressOnRoute(
  userLat: number,
  userLng: number,
  routePoints: { lat: number; lng: number }[],
): { closestIndex: number; distanceRemainingM: number; distanceFromRouteM: number } {
  let minDist = Infinity;
  let closestIndex = 0;
  for (let i = 0; i < routePoints.length; i++) {
    const d = distanceM(userLat, userLng, routePoints[i].lat, routePoints[i].lng);
    if (d < minDist) {
      minDist = d;
      closestIndex = i;
    }
  }
  let remaining = 0;
  for (let i = closestIndex; i < routePoints.length - 1; i++) {
    remaining += distanceM(routePoints[i].lat, routePoints[i].lng, routePoints[i + 1].lat, routePoints[i + 1].lng);
  }
  return { closestIndex, distanceRemainingM: remaining, distanceFromRouteM: minDist };
}

function getCurrentStep(
  userLat: number,
  userLng: number,
  steps: NavTransitData['steps'],
): number {
  let minDist = Infinity;
  let idx = 0;
  for (let i = 0; i < steps.length; i++) {
    const d = distanceM(userLat, userLng, steps[i].startLat, steps[i].startLng);
    if (d < minDist) {
      minDist = d;
      idx = i;
    }
    const d2 = distanceM(userLat, userLng, steps[i].endLat, steps[i].endLng);
    if (d2 < minDist) {
      minDist = d2;
      idx = i;
    }
  }
  return idx;
}

function estimateRemainingStops(
  userLat: number,
  userLng: number,
  transitStops: NonNullable<NavTransitData['transitStops']>,
): { stopsLeft: number; nextStop: string; busLine: string } | null {
  if (transitStops.length === 0) return null;
  const arrivalStops = transitStops.filter((s) => s.type === 'arrival');
  if (arrivalStops.length === 0) return null;
  const lastArrival = arrivalStops[arrivalStops.length - 1];
  const departureStops = transitStops.filter((s) => s.type === 'departure');
  if (departureStops.length === 0) return null;

  let closestDepIdx = 0;
  let minDist = Infinity;
  for (let i = 0; i < departureStops.length; i++) {
    const d = distanceM(userLat, userLng, departureStops[i].lat, departureStops[i].lng);
    if (d < minDist) {
      minDist = d;
      closestDepIdx = i;
    }
  }
  const dep = departureStops[closestDepIdx];
  const totalDist = distanceM(dep.lat, dep.lng, lastArrival.lat, lastArrival.lng);
  const userDist = distanceM(userLat, userLng, lastArrival.lat, lastArrival.lng);
  const ratio = Math.min(1, userDist / (totalDist || 1));
  const stopsLeft = Math.max(0, Math.round(ratio * dep.totalStops));

  return { stopsLeft, nextStop: lastArrival.name, busLine: dep.busLine };
}

// ============================================================
// Build translated steps for display
// ============================================================
function buildDisplaySteps(
  transitData: NavTransitData,
  mode: string,
): TranslatedStep[] {
  const steps: TranslatedStep[] = [];
  let stepNum = 1;

  for (const step of transitData.steps) {
    const icon = step.travelMode === 'TRANSIT' ? '🚌' : step.travelMode === 'WALKING' ? '🚶' : '🚗';
    steps.push({
      stepNumber: stepNum++,
      icon,
      instruction: step.instruction,
      detail: '',
      duration: step.duration,
      distance: step.distance,
    });
  }

  // For transit mode, also inject bus line info from the lines array
  if (mode === 'transit' && transitData.lines) {
    for (const line of transitData.lines) {
      // Find the transit step and augment it
      const transitStep = steps.find(
        (s) => s.icon === '🚌' && !s.busLine,
      );
      if (transitStep) {
        transitStep.busLine = line.bus;
        transitStep.stops = line.stops;
        transitStep.fromStop = line.from;
        transitStep.toStop = line.to;
      }
    }
  }

  return steps;
}

// ============================================================
// Segment types and builder
// ============================================================
interface WalkingSegment {
  type: 'walking';
  startName: string;
  endName: string;
  startLat: number;
  startLng: number;
  endLat: number;
  endLng: number;
  distance: string;
  duration: string;
}

interface TransitSegment {
  type: 'transit';
  lineName: string;
  vehicleType: string;
  departureStop: { name: string; lat: number; lng: number };
  arrivalStop: { name: string; lat: number; lng: number };
  numStops: number;
  distance: string;
  duration: string;
}

type RouteSegment = WalkingSegment | TransitSegment;

function buildSegments(
  steps: NavTransitData['steps'],
  destName: string,
  lang: string,
): RouteSegment[] {
  const segments: RouteSegment[] = [];
  let i = 0;

  const startLabel = lang === 'zh' || lang === 'yue' ? '你的位置' : lang === 'en' ? 'Your Location' : '你的位置';

  while (i < steps.length) {
    if (steps[i].travelMode !== 'TRANSIT') {
      // Merge consecutive non-transit steps into one walking segment
      const walkSteps: NavTransitData['steps'] = [];
      while (i < steps.length && steps[i].travelMode !== 'TRANSIT') {
        walkSteps.push(steps[i]);
        i++;
      }
      const first = walkSteps[0];
      const last = walkSteps[walkSteps.length - 1];

      // startName: prev transit arrival or default
      const prevSeg = segments.length > 0 ? segments[segments.length - 1] : null;
      const startName =
        prevSeg && prevSeg.type === 'transit'
          ? prevSeg.arrivalStop.name
          : startLabel;

      // endName: next transit departure or final destination
      const nextTransit = steps[i];
      const endName =
        nextTransit?.transitDetails?.departureStop.name || destName;

      // Sum distance/duration
      const totalSec = walkSteps.reduce((s, x) => s + x.durationSec, 0);
      const durationStr =
        lang === 'zh' || lang === 'yue'
          ? `${Math.round(totalSec / 60)}分钟`
          : `${Math.round(totalSec / 60)} min`;

      // Use first step's distance as rough distance label (or sum)
      const distLabel = walkSteps.map((x) => x.distance).filter(Boolean).join(' + ') || '';

      segments.push({
        type: 'walking',
        startName,
        endName,
        startLat: first.startLat,
        startLng: first.startLng,
        endLat: last.endLat,
        endLng: last.endLng,
        distance: distLabel,
        duration: durationStr,
      });
    } else {
      const step = steps[i];
      const td = step.transitDetails;
      segments.push({
        type: 'transit',
        lineName: td?.lineName || '',
        vehicleType: td?.vehicleType || 'BUS',
        departureStop: td?.departureStop || {
          name: '',
          lat: step.startLat,
          lng: step.startLng,
        },
        arrivalStop: td?.arrivalStop || {
          name: '',
          lat: step.endLat,
          lng: step.endLng,
        },
        numStops: td?.numStops || 0,
        distance: step.distance,
        duration: step.duration,
      });
      i++;
    }
  }

  return segments;
}

// ============================================================
// Language map for labels
// ============================================================
const LABELS: Record<string, {
  prepareGetOff: string;
  getOffNow: string;
  arrived: string;
  imLost: string;
  sos: string;
  stopsRemaining: (n: number) => string;
  totalTime: string;
  fare: string;
  step: string;
  walkTo: string;
  ride: string;
  getOnAt: string;
  rideStops: (n: number) => string;
  getOffAt: string;
  endNav: string;
  goHome: string;
  loading: string;
  gpsError: string;
  minutes: string;
  destination: string;
  calling: string;
  smsSent: string;
  currentLocation: string;
  callEmergency: string;
  // Segment UI labels
  segOf: (cur: number, total: number) => string;
  walkSegLabel: (dest: string) => string;
  transitSegLabel: (line: string) => string;
  nextSeg: string;
  boardedAt: string;
  alightAt: string;
  getOffNext: string;
  stopsLeft: (n: number) => string;
  walkingProgress: string;
  yourLocation: string;
}> = {
  zh: {
    prepareGetOff: '🔔 快到站了，准备下车哦',
    getOffNow: '🔔 下一站到了，准备下车哦',
    arrived: '✅ 您已到达！',
    imLost: '我迷路了 📍',
    sos: '紧急求助',
    stopsRemaining: (n) => `还有 ${n} 站`,
    totalTime: '总时间',
    fare: '费用',
    step: '第',
    walkTo: '步行',
    ride: '坐',
    getOnAt: '在',
    rideStops: (n) => `坐 ${n} 站`,
    getOffAt: '下车',
    endNav: '结束导航',
    goHome: '导航回家',
    loading: '正在加载导航...',
    gpsError: '无法获取定位，请开启GPS',
    minutes: '分钟',
    destination: '目的地',
    calling: '正在通知您的家人...',
    smsSent: '已发送紧急短信给您的家人',
    currentLocation: '当前位置',
    callEmergency: '拨打紧急联系人',
    segOf: (cur, total) => `第 ${cur} 段 / 共 ${total} 段`,
    walkSegLabel: (dest) => `步行前往 ${dest}`,
    transitSegLabel: (line) => `乘坐 ${line}`,
    nextSeg: '下一段',
    boardedAt: '已上车 ✓',
    alightAt: '下车站',
    getOffNext: '🔔 下一站下车，请做好准备',
    stopsLeft: (n) => `还有 ${n} 站`,
    walkingProgress: '步行进度',
    yourLocation: '你的位置',
  },
  en: {
    prepareGetOff: '🔔 Next stop is yours, get ready',
    getOffNow: '🔔 Next stop is yours, get ready!',
    arrived: '✅ You have arrived!',
    imLost: "I'm Lost 📍",
    sos: 'Emergency Help',
    stopsRemaining: (n) => `${n} stops remaining`,
    totalTime: 'Total time',
    fare: 'Fare',
    step: 'Step ',
    walkTo: 'Walk',
    ride: 'Take',
    getOnAt: 'Board at',
    rideStops: (n) => `Ride ${n} stops`,
    getOffAt: 'Get off at',
    endNav: 'End',
    goHome: 'Go Home',
    loading: 'Loading navigation...',
    gpsError: 'GPS unavailable, please enable location',
    minutes: 'min',
    destination: 'Destination',
    calling: 'Notifying your family...',
    smsSent: 'Emergency SMS sent to your family',
    currentLocation: 'Current location',
    callEmergency: 'Call emergency contact',
    segOf: (cur, total) => `Segment ${cur} of ${total}`,
    walkSegLabel: (dest) => `Walk to ${dest}`,
    transitSegLabel: (line) => `Take ${line}`,
    nextSeg: 'Next',
    boardedAt: 'Boarded ✓',
    alightAt: 'Get off here',
    getOffNext: '🔔 Get ready, next stop is yours',
    stopsLeft: (n) => `${n} stops left`,
    walkingProgress: 'Walking progress',
    yourLocation: 'Your Location',
  },
  yue: {
    prepareGetOff: '🔔 快到站喇，準備落車哦',
    getOffNow: '🔔 下一站到喇，準備落車哦',
    arrived: '✅ 你已到達！',
    imLost: '我迷路咗 📍',
    sos: '緊急求助',
    stopsRemaining: (n) => `仲有 ${n} 站`,
    totalTime: '總時間',
    fare: '費用',
    step: '第',
    walkTo: '行路',
    ride: '搭',
    getOnAt: '喺',
    rideStops: (n) => `搭 ${n} 站`,
    getOffAt: '落車',
    endNav: '結束導航',
    goHome: '導航返屋企',
    loading: '正在載入導航...',
    gpsError: '攞唔到定位，請開GPS',
    minutes: '分鐘',
    destination: '目的地',
    calling: '正在通知你嘅家人...',
    smsSent: '已發送緊急短信俾你嘅家人',
    currentLocation: '而家位置',
    callEmergency: '打電話俾緊急聯絡人',
    segOf: (cur, total) => `第 ${cur} 段 / 共 ${total} 段`,
    walkSegLabel: (dest) => `行路去 ${dest}`,
    transitSegLabel: (line) => `搭 ${line}`,
    nextSeg: '下一段',
    boardedAt: '已上車 ✓',
    alightAt: '落車站',
    getOffNext: '🔔 下一站落車，請做好準備',
    stopsLeft: (n) => `仲有 ${n} 站`,
    walkingProgress: '行路進度',
    yourLocation: '你嘅位置',
  },
  pa: {
    prepareGetOff: '🔔 ਅਗਲਾ ਸਟਾਪ ਤੁਹਾਡਾ ਹੈ, ਤਿਆਰ ਰਹੋ',
    getOffNow: '🔔 ਅਗਲਾ ਸਟਾਪ ਤੁਹਾਡਾ ਹੈ, ਉਤਰਨ ਲਈ ਤਿਆਰ ਹੋਵੋ',
    arrived: '✅ ਤੁਸੀਂ ਪਹੁੰਚ ਗਏ ਹੋ!',
    imLost: 'ਮੈਂ ਗੁਆਚ ਗਿਆ 📍',
    sos: 'ਐਮਰਜੈਂਸੀ ਮਦਦ',
    segOf: (cur, total) => `ਭਾਗ ${cur} / ${total}`,
    walkSegLabel: (dest) => `${dest} ਤੱਕ ਪੈਦਲ`,
    transitSegLabel: (line) => `${line} ਲਓ`,
    nextSeg: 'ਅਗਲਾ',
    boardedAt: 'ਸਵਾਰ ✓',
    alightAt: 'ਇੱਥੇ ਉਤਰੋ',
    getOffNext: '🔔 ਅਗਲੇ ਸਟਾਪ ਤੇ ਉਤਰੋ!',
    stopsLeft: (n) => `${n} ਸਟਾਪ ਬਾਕੀ`,
    walkingProgress: 'ਪੈਦਲ ਚੱਲਣਾ',
    yourLocation: 'ਤੁਹਾਡੀ ਸਥਿਤੀ',
    stopsRemaining: (n) => `${n} ਸਟਾਪ ਬਾਕੀ`,
    totalTime: 'ਕੁੱਲ ਸਮਾਂ',
    fare: 'ਕਿਰਾਇਆ',
    step: 'ਕਦਮ ',
    walkTo: 'ਪੈਦਲ',
    ride: 'ਚੜ੍ਹੋ',
    getOnAt: 'ਚੜ੍ਹੋ',
    rideStops: (n) => `${n} ਸਟਾਪ ਸਫ਼ਰ`,
    getOffAt: 'ਉਤਰੋ',
    endNav: 'ਖ਼ਤਮ',
    goHome: 'ਘਰ ਜਾਓ',
    loading: 'ਨੈਵੀਗੇਸ਼ਨ ਲੋਡ ਹੋ ਰਿਹਾ...',
    gpsError: 'GPS ਉਪਲਬਧ ਨਹੀਂ',
    minutes: 'ਮਿੰਟ',
    destination: 'ਮੰਜ਼ਿਲ',
    calling: 'ਤੁਹਾਡੇ ਪਰਿਵਾਰ ਨੂੰ ਸੂਚਿਤ ਕੀਤਾ ਜਾ ਰਿਹਾ...',
    smsSent: 'ਐਮਰਜੈਂਸੀ SMS ਭੇਜਿਆ ਗਿਆ',
    currentLocation: 'ਮੌਜੂਦਾ ਟਿਕਾਣਾ',
    callEmergency: 'ਐਮਰਜੈਂਸੀ ਸੰਪਰਕ ਨੂੰ ਕਾਲ ਕਰੋ',
  },
  ko: {
    prepareGetOff: '🔔 다음이 내리실 정류장이에요, 준비하세요',
    getOffNow: '🔔 다음 정류장에서 내리세요, 준비해 주세요',
    arrived: '✅ 도착했습니다!',
    imLost: '길을 잃었어요 📍',
    sos: '긴급 도움',
    segOf: (cur, total) => `${cur}/${total} 구간`,
    walkSegLabel: (dest) => `${dest}까지 도보`,
    transitSegLabel: (line) => `${line} 탑승`,
    nextSeg: '다음',
    boardedAt: '탑승 ✓',
    alightAt: '여기서 내리세요',
    getOffNext: '🔔 다음 정류장에서 하차!',
    stopsLeft: (n) => `${n}정거장 남음`,
    walkingProgress: '도보 진행',
    yourLocation: '현재 위치',
    stopsRemaining: (n) => `${n}정거장 남음`,
    totalTime: '총 시간',
    fare: '요금',
    step: '',
    walkTo: '도보',
    ride: '탑승',
    getOnAt: '승차',
    rideStops: (n) => `${n}정거장 이동`,
    getOffAt: '하차',
    endNav: '종료',
    goHome: '집으로',
    loading: '내비게이션 로딩 중...',
    gpsError: 'GPS를 사용할 수 없습니다',
    minutes: '분',
    destination: '목적지',
    calling: '가족에게 알리는 중...',
    smsSent: '긴급 문자가 전송되었습니다',
    currentLocation: '현재 위치',
    callEmergency: '긴급 연락처에 전화',
  },
  tl: {
    prepareGetOff: '⚠️ Maghanda na bumaba! Susunod na ang iyong hintuan',
    getOffNow: '🔔 Maghanda na bumaba!',
    arrived: '✅ Nakarating ka na!',
    imLost: 'Naliligaw ako 📍',
    sos: 'Emergency Help',
    segOf: (cur, total) => `Bahagi ${cur} ng ${total}`,
    walkSegLabel: (dest) => `Lakad papunta ${dest}`,
    transitSegLabel: (line) => `Sakay ng ${line}`,
    nextSeg: 'Susunod',
    boardedAt: 'Nakasakay ✓',
    alightAt: 'Bumaba dito',
    getOffNext: '🔔 Bumaba sa susunod na hintuan!',
    stopsLeft: (n) => `${n} hintuan pa`,
    walkingProgress: 'Progreso ng paglalakad',
    yourLocation: 'Iyong Lokasyon',
    stopsRemaining: (n) => `${n} hintuan pa`,
    totalTime: 'Kabuuang oras',
    fare: 'Pamasahe',
    step: 'Hakbang ',
    walkTo: 'Lakad',
    ride: 'Sakay',
    getOnAt: 'Sumakay sa',
    rideStops: (n) => `${n} hintuan`,
    getOffAt: 'Bumaba sa',
    endNav: 'Tapusin',
    goHome: 'Uwi',
    loading: 'Naglo-load...',
    gpsError: 'Hindi available ang GPS',
    minutes: 'min',
    destination: 'Destinasyon',
    calling: 'Ina-abiso ang iyong pamilya...',
    smsSent: 'Naipadala na ang emergency SMS',
    currentLocation: 'Kasalukuyang lokasyon',
    callEmergency: 'Tawagan ang emergency contact',
  },
  vi: {
    prepareGetOff: '⚠️ Chuẩn bị xuống! Trạm tiếp theo là trạm của bạn',
    getOffNow: '🔔 Hãy chuẩn bị xuống xe!',
    arrived: '✅ Bạn đã đến nơi!',
    imLost: 'Tôi bị lạc 📍',
    sos: 'Cứu trợ khẩn cấp',
    segOf: (cur, total) => `Đoạn ${cur}/${total}`,
    walkSegLabel: (dest) => `Đi bộ đến ${dest}`,
    transitSegLabel: (line) => `Đi ${line}`,
    nextSeg: 'Tiếp theo',
    boardedAt: 'Đã lên xe ✓',
    alightAt: 'Xuống ở đây',
    getOffNext: '🔔 Xuống ở trạm tiếp theo!',
    stopsLeft: (n) => `Còn ${n} trạm`,
    walkingProgress: 'Tiến độ đi bộ',
    yourLocation: 'Vị trí của bạn',
    stopsRemaining: (n) => `Còn ${n} trạm`,
    totalTime: 'Tổng thời gian',
    fare: 'Giá vé',
    step: 'Bước ',
    walkTo: 'Đi bộ',
    ride: 'Đi',
    getOnAt: 'Lên tại',
    rideStops: (n) => `Đi ${n} trạm`,
    getOffAt: 'Xuống tại',
    endNav: 'Kết thúc',
    goHome: 'Về nhà',
    loading: 'Đang tải...',
    gpsError: 'Không thể lấy vị trí GPS',
    minutes: 'phút',
    destination: 'Điểm đến',
    calling: 'Đang thông báo gia đình...',
    smsSent: 'Đã gửi SMS khẩn cấp',
    currentLocation: 'Vị trí hiện tại',
    callEmergency: 'Gọi liên hệ khẩn cấp',
  },
  fa: {
    prepareGetOff: '⚠️ آماده پیاده شدن! ایستگاه بعدی شماست',
    getOffNow: '🔔 لطفاً آماده پیاده شدن باشید!',
    arrived: '✅ رسیدید!',
    imLost: 'گم شدم 📍',
    sos: 'کمک اضطراری',
    segOf: (cur, total) => `بخش ${cur} از ${total}`,
    walkSegLabel: (dest) => `پیاده‌روی به ${dest}`,
    transitSegLabel: (line) => `سوار ${line}`,
    nextSeg: 'بعدی',
    boardedAt: 'سوار شدید ✓',
    alightAt: 'اینجا پیاده شوید',
    getOffNext: '🔔 در ایستگاه بعدی پیاده شوید!',
    stopsLeft: (n) => `${n} ایستگاه مانده`,
    walkingProgress: 'پیشرفت پیاده‌روی',
    yourLocation: 'موقعیت شما',
    stopsRemaining: (n) => `${n} ایستگاه مانده`,
    totalTime: 'زمان کل',
    fare: 'کرایه',
    step: 'مرحله ',
    walkTo: 'پیاده‌روی',
    ride: 'سوار',
    getOnAt: 'سوار شوید در',
    rideStops: (n) => `${n} ایستگاه سفر`,
    getOffAt: 'پیاده شوید در',
    endNav: 'پایان',
    goHome: 'برو خانه',
    loading: '...در حال بارگذاری',
    gpsError: 'GPS در دسترس نیست',
    minutes: 'دقیقه',
    destination: 'مقصد',
    calling: '...در حال اطلاع‌رسانی خانواده',
    smsSent: 'پیام اضطراری ارسال شد',
    currentLocation: 'موقعیت فعلی',
    callEmergency: 'تماس با مخاطب اضطراری',
  },
};

function getLabels(lang: string) {
  return LABELS[lang] || LABELS['zh'];
}

// ============================================================
// RoutePolyline — draws the navigation route on the map
// ============================================================
function RoutePolyline({ path }: { path: { lat: number; lng: number }[] }) {
  const map = useMap();
  const mapsLib = useMapsLibrary('maps');
  const polylineRef = useRef<google.maps.Polyline | null>(null);
  const outlineRef = useRef<google.maps.Polyline | null>(null);

  useEffect(() => {
    if (!map || !mapsLib || path.length < 2) return;

    // Remove existing
    if (polylineRef.current) polylineRef.current.setMap(null);
    if (outlineRef.current) outlineRef.current.setMap(null);

    // White border (outline) for visibility
    outlineRef.current = new mapsLib.Polyline({
      path,
      strokeColor: '#ffffff',
      strokeOpacity: 0.9,
      strokeWeight: 12,
      map,
      zIndex: 1,
    });

    // Blue route line on top
    polylineRef.current = new mapsLib.Polyline({
      path,
      strokeColor: '#2563eb',
      strokeOpacity: 0.95,
      strokeWeight: 7,
      map,
      zIndex: 2,
    });

    return () => {
      polylineRef.current?.setMap(null);
      polylineRef.current = null;
      outlineRef.current?.setMap(null);
      outlineRef.current = null;
    };
  }, [map, mapsLib, path]);

  return null;
}

// ============================================================
// MapAutoFollow — keeps map centered on user's GPS position
// ============================================================
function MapAutoFollow({ position }: { position: { lat: number; lng: number } | null }) {
  const map = useMap();
  useEffect(() => {
    if (map && position) map.panTo(position);
  }, [map, position]);
  return null;
}

// ============================================================
// Main Component
// ============================================================
type NavMode = 'transit' | 'walking' | 'driving';

export default function Navigate({ user }: Props) {
  const { id } = useParams<{ id: string }>();
  const [searchParams] = useSearchParams();
  const navigateRouter = useNavigate();
  const { i18n } = useTranslation();

  const lang = i18n.language || 'zh';
  const L = getLabels(lang);

  const mode = (searchParams.get('mode') as NavMode) || 'transit';
  const isHomeMode = searchParams.get('home') === '1';
  const fromLat = parseFloat(searchParams.get('fromLat') || '0');
  const fromLng = parseFloat(searchParams.get('fromLng') || '0');

  const [activity, setActivity] = useState<Activity | null>(null);
  const [transitData, setTransitData] = useState<NavTransitData | null>(null);
  const [loading, setLoading] = useState(true);
  const [routePoints, setRoutePoints] = useState<{ lat: number; lng: number }[]>([]);
  const [displaySteps, setDisplaySteps] = useState<TranslatedStep[]>([]);
  const [translatedSteps, setTranslatedSteps] = useState<TranslatedStep[] | null>(null);

  // Live GPS
  const [userPos, setUserPos] = useState<{ lat: number; lng: number } | null>(null);
  const [_heading, setHeading] = useState<number | null>(null);
  const [gpsError, setGpsError] = useState(false);
  const watchIdRef = useRef<number | null>(null);

  // Navigation state
  const [etaMin, setEtaMin] = useState<number | null>(null);
  const [distanceRemaining, setDistanceRemaining] = useState<string>('');
  const [currentStepIdx, setCurrentStepIdx] = useState(0);
  const [stopsInfo, setStopsInfo] = useState<{ stopsLeft: number; nextStop: string; busLine: string } | null>(null);

  // Segment-based navigation
  const [segments, setSegments] = useState<RouteSegment[]>([]);
  const [currentSegmentIdx, setCurrentSegmentIdx] = useState(0);
  const [segmentProgress, setSegmentProgress] = useState(0); // 0-100 for walking segments
  const [transitStopsRemaining, setTransitStopsRemaining] = useState<number | null>(null);
  // Track which segments have been auto-advanced so we don't fire twice
  const advancedSegmentsRef = useRef<Set<number>>(new Set());

  // Overall Progress tracking (kept for map view)
  const [progressPercent, setProgressPercent] = useState(0);
  const initialDistanceMRef = useRef<number | null>(null);

  // Tiered alerts
  const [alert1km, setAlert1km] = useState(false); // 1km from destination
  const [alert500m, setAlert500m] = useState(false); // 500m
  const [arrivedNear, setArrivedNear] = useState(false); // 200m
  const [arrivedAt50m, setArrivedAt50m] = useState(false); // 50m

  // Alarm overlay
  const [showAlarm, setShowAlarm] = useState(false);
  const [alarmMessage, setAlarmMessage] = useState('');

  // SOS overlay
  const [showSosPanel, setShowSosPanel] = useState(false);
  const [sosResult, setSosResult] = useState<{ mapLink?: string; emergencyPhone?: string; emergencyName?: string } | null>(null);
  const [sosSending, setSosSending] = useState(false);

  // Toast
  const [showToast, setShowToast] = useState(false);
  const [toastMsg, setToastMsg] = useState('');

  // View mode: 'map' or 'steps' — default to map so seniors see the route first
  const [viewMode, setViewMode] = useState<'map' | 'steps'>('map');

  const mapsApiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';

  // Destination coordinates
  const destLat = isHomeMode ? (user.homeLatitude || 0) : (activity?.venue?.latitude || 0);
  const destLng = isHomeMode ? (user.homeLongitude || 0) : (activity?.venue?.longitude || 0);

  // Load activity + transit data
  useEffect(() => {
    if (!id) return;
    setLoading(true);

    const loadData = async () => {
      try {
        const act = await getActivity(id);
        setActivity(act);

        const originLat = fromLat || user.homeLatitude || 0;
        const originLng = fromLng || user.homeLongitude || 0;

        let result: any;
        if (isHomeMode) {
          // Navigate home: from current GPS (or venue as fallback) → user's home
          const homeFromLat = fromLat || act.venue?.latitude || originLat;
          const homeFromLng = fromLng || act.venue?.longitude || originLng;
          const homeToLat = user.homeLatitude || 0;
          const homeToLng = user.homeLongitude || 0;

          if (!homeToLat || !homeToLng) {
            setToastMsg(lang === 'zh' ? '请先在"我的"页面设置家的地址' : 'Please set your home address in Profile first');
            setShowToast(true);
            setLoading(false);
            return;
          }

          result = await getHomeDirections(homeFromLat, homeFromLng, homeToLat, homeToLng);
        } else {
          result = await getTransit(id, originLat, originLng);
        }

        const modeData = result?.[mode];
        if (modeData) {
          setTransitData(modeData);
          if (modeData.polyline) {
            setRoutePoints(decodePolyline(modeData.polyline));
          }
          if (modeData.durationSec) {
            setEtaMin(Math.round(modeData.durationSec / 60));
          }
          // Build display steps
          const steps = buildDisplaySteps(modeData, mode);
          setDisplaySteps(steps);

          // Build segments for segment-based navigation
          if (mode === 'transit' && modeData.steps) {
            const destName = act?.venue?.nameZh || act?.venue?.name || L.destination;
            const segs = buildSegments(modeData.steps, destName, lang);
            setSegments(segs);
            setCurrentSegmentIdx(0);
            advancedSegmentsRef.current = new Set();
          }

          // Translate steps if not zh/en
          if (lang !== 'zh' && lang !== 'en') {
            translateStepsForDisplay(steps, lang);
          }
        }
      } catch {
        setToastMsg(L.loading);
        setShowToast(true);
      } finally {
        setLoading(false);
      }
    };

    loadData();
  }, [id, mode, isHomeMode]);

  // Translate transit steps using DeepSeek
  const translateStepsForDisplay = async (steps: TranslatedStep[], targetLang: string) => {
    try {
      const texts = steps.map((s) => {
        let text = s.instruction;
        if (s.fromStop) text += ` | ${s.fromStop}`;
        if (s.toStop) text += ` | ${s.toStop}`;
        return text;
      });
      const combined = texts.join('\n---\n');
      const result = await translateText(combined, 'en', targetLang);
      if (result.translation) {
        const translated = result.translation.split(/\n---\n|\n-{3,}\n/);
        const newSteps = steps.map((s, i) => {
          const parts = (translated[i] || s.instruction).split(' | ');
          return {
            ...s,
            instruction: parts[0] || s.instruction,
            fromStop: parts[1] || s.fromStop,
            toStop: parts[2] || s.toStop,
          };
        });
        setTranslatedSteps(newSteps);
      }
    } catch {
      // Keep original if translation fails
    }
  };

  // Start GPS watch
  useEffect(() => {
    if (!navigator.geolocation) {
      setGpsError(true);
      return;
    }
    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        setUserPos({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        if (pos.coords.heading != null && !isNaN(pos.coords.heading)) {
          setHeading(pos.coords.heading);
        }
        setGpsError(false);
      },
      () => setGpsError(true),
      { enableHighAccuracy: true, maximumAge: 3000, timeout: 10000 },
    );
    return () => {
      if (watchIdRef.current != null) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
    };
  }, []);

  // Update navigation state as user moves
  useEffect(() => {
    if (!userPos || !transitData || routePoints.length === 0) return;

    const { distanceRemainingM } = getProgressOnRoute(userPos.lat, userPos.lng, routePoints);

    // Track initial distance for overall progress bar
    if (initialDistanceMRef.current === null && distanceRemainingM > 0) {
      initialDistanceMRef.current = distanceRemainingM;
    }
    if (initialDistanceMRef.current && initialDistanceMRef.current > 0) {
      const pct = Math.min(100, Math.max(0,
        ((initialDistanceMRef.current - distanceRemainingM) / initialDistanceMRef.current) * 100
      ));
      setProgressPercent(Math.round(pct));
    }

    // Update distance display
    if (distanceRemainingM > 1000) {
      setDistanceRemaining(`${(distanceRemainingM / 1000).toFixed(1)} km`);
    } else {
      setDistanceRemaining(`${Math.round(distanceRemainingM)} m`);
    }

    // Estimate ETA
    if (transitData.durationSec) {
      const totalDistM = routePoints.reduce((sum, p, i) => {
        if (i === 0) return 0;
        return sum + distanceM(routePoints[i - 1].lat, routePoints[i - 1].lng, p.lat, p.lng);
      }, 0);
      const ratio = totalDistM > 0 ? distanceRemainingM / totalDistM : 1;
      setEtaMin(Math.max(1, Math.round(ratio * transitData.durationSec / 60)));
    }

    // Update current step
    if (transitData.steps.length > 0) {
      const idx = getCurrentStep(userPos.lat, userPos.lng, transitData.steps);
      setCurrentStepIdx(idx);
    }

    // Transit: estimate remaining stops (legacy, still used by alarm overlay)
    if (mode === 'transit' && transitData.transitStops) {
      const info = estimateRemainingStops(userPos.lat, userPos.lng, transitData.transitStops);
      setStopsInfo(info);
    }

    // === SEGMENT PROGRESS ===
    if (segments.length > 0) {
      const seg = segments[currentSegmentIdx];

      if (seg.type === 'walking') {
        // Walking segment: progress = how far user has moved from start toward end
        const totalDist = distanceM(seg.startLat, seg.startLng, seg.endLat, seg.endLng);
        const distFromStart = distanceM(userPos.lat, userPos.lng, seg.startLat, seg.startLng);
        const pct = totalDist > 0 ? Math.min(100, Math.round((distFromStart / totalDist) * 100)) : 0;
        setSegmentProgress(pct);

        // Auto-advance: within 80m of segment end → move to next segment
        const distToEnd = distanceM(userPos.lat, userPos.lng, seg.endLat, seg.endLng);
        if (distToEnd < 80 && !advancedSegmentsRef.current.has(currentSegmentIdx)) {
          advancedSegmentsRef.current.add(currentSegmentIdx);
          if (currentSegmentIdx < segments.length - 1) {
            setCurrentSegmentIdx((prev) => prev + 1);
            setSegmentProgress(0);
            setTransitStopsRemaining(null);
            if (navigator.vibrate) navigator.vibrate(200);
          }
        }
      } else {
        // Transit segment: estimate stops remaining from GPS distance ratio
        const depStop = seg.departureStop;
        const arrStop = seg.arrivalStop;
        const totalDist = distanceM(depStop.lat, depStop.lng, arrStop.lat, arrStop.lng);
        const userDistToArr = distanceM(userPos.lat, userPos.lng, arrStop.lat, arrStop.lng);
        const ratio = totalDist > 0 ? Math.min(1, userDistToArr / totalDist) : 0;
        const stopsLeft = Math.max(0, Math.round(ratio * seg.numStops));
        setTransitStopsRemaining(stopsLeft);

        // Show "get off next stop" alert when 1 stop remaining
        if (stopsLeft <= 1 && stopsLeft >= 0 && !advancedSegmentsRef.current.has(-(currentSegmentIdx + 1))) {
          advancedSegmentsRef.current.add(-(currentSegmentIdx + 1));
          if (navigator.vibrate) navigator.vibrate(200);
          showAlarmOverlay(L.getOffNext);
        }

        // Auto-advance: within 150m of arrival stop → move to next segment
        const distToArr = distanceM(userPos.lat, userPos.lng, arrStop.lat, arrStop.lng);
        if (distToArr < 150 && !advancedSegmentsRef.current.has(currentSegmentIdx)) {
          advancedSegmentsRef.current.add(currentSegmentIdx);
          if (currentSegmentIdx < segments.length - 1) {
            setCurrentSegmentIdx((prev) => prev + 1);
            setSegmentProgress(0);
            setTransitStopsRemaining(null);
            if (navigator.vibrate) navigator.vibrate(200);
          }
        }
      }
    }

    // === TIERED DISTANCE ALERTS (final destination) ===
    const distToDest = distanceM(userPos.lat, userPos.lng, destLat, destLng);

    // 1km alert: vibrate + warning
    if (distToDest < 1000 && !alert1km) {
      setAlert1km(true);
      if (navigator.vibrate) navigator.vibrate(200);
      showAlarmOverlay(L.prepareGetOff);
    }

    // 500m alert: strong vibrate + big popup
    if (distToDest < 500 && !alert500m) {
      setAlert500m(true);
      if (navigator.vibrate) navigator.vibrate(200);
      showAlarmOverlay(L.getOffNow);

      // Audio alert
      try {
        const ctx = new AudioContext();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.frequency.value = 880;
        gain.gain.value = 0.4;
        osc.start();
        setTimeout(() => { osc.stop(); ctx.close(); }, 2000);
      } catch { /* no audio */ }
    }

    // 200m: "快到了" alert + auto check-in
    if (distToDest < 200 && !arrivedNear) {
      setArrivedNear(true);
      if (navigator.vibrate) navigator.vibrate(200);

      // Auto check-in
      if (id) {
        joinActivity(id).catch(() => {});
        safetyArrived().catch(() => {});
      }

      const almostMsg = lang === 'yue' ? '🔔 快到喇！目的地就喺附近'
        : lang === 'en' ? '🔔 Almost there! Destination is nearby'
        : '🔔 你快到了！目的地就在附近';
      showAlarmOverlay(almostMsg);
    }

    // 50m: "已到达" alert with strong vibration
    if (distToDest < 50 && !arrivedAt50m) {
      setArrivedAt50m(true);
      if (navigator.vibrate) navigator.vibrate(200);
      showAlarmOverlay(L.arrived);
    }
  }, [userPos, transitData, routePoints, mode, segments, currentSegmentIdx, alert1km, alert500m, arrivedNear, arrivedAt50m, destLat, destLng]);

  const showAlarmOverlay = useCallback((message: string) => {
    setAlarmMessage(message);
    setShowAlarm(true);
    setTimeout(() => setShowAlarm(false), 10000);
  }, []);

  // SOS handler
  const handleSos = async () => {
    if (!userPos) {
      setToastMsg(L.gpsError);
      setShowToast(true);
      return;
    }

    setShowSosPanel(true);
    setSosSending(true);

    try {
      const result = await sendSos(
        userPos.lat,
        userPos.lng,
        activity?.venue?.name,
      );
      setSosResult({
        mapLink: result.mapLink,
        emergencyPhone: result.emergencyPhone,
        emergencyName: result.emergencyName,
      });
    } catch {
      setSosResult({
        mapLink: `https://maps.google.com/?q=${userPos.lat},${userPos.lng}`,
      });
    } finally {
      setSosSending(false);
    }
  };

  const handleExit = () => {
    navigateRouter(-1);
  };

  const stepsToShow = translatedSteps || displaySteps;

  if (loading) {
    return (
      <div className="fixed inset-0 z-[100] bg-gray-900 flex items-center justify-center">
        <div className="text-white text-[22px] animate-pulse">{L.loading}</div>
      </div>
    );
  }

  const mapCenter = userPos || (routePoints.length > 0 ? routePoints[0] : { lat: destLat, lng: destLng });

  return (
    <div className="fixed inset-0 z-[100] bg-gray-50 flex flex-col">

      {/* Top info bar */}
      <div className="bg-white shadow-md px-4 py-3 flex items-center justify-between z-10" style={{ paddingTop: 'env(safe-area-inset-top, 12px)' }}>
        <button
          onClick={handleExit}
          className="w-12 h-12 rounded-full bg-gray-100 flex items-center justify-center text-[24px]"
        >
          ←
        </button>
        <div className="text-center flex-1 mx-1">
          <div className="flex items-baseline justify-center gap-2">
            <div className="text-[34px] font-bold text-primary-700 leading-none">
              {etaMin != null ? `~${etaMin}` : '--'}
              <span className="text-[18px] ml-1 font-semibold">{L.minutes}</span>
            </div>
            {etaMin != null && (
              <div className="text-[13px] text-emerald-700 font-semibold bg-emerald-50 px-2 py-0.5 rounded-lg whitespace-nowrap">
                {new Date(Date.now() + etaMin * 60000).toLocaleTimeString(
                  lang === 'en' ? 'en-CA' : 'zh-CN',
                  { hour: '2-digit', minute: '2-digit' },
                )}
                {lang === 'en' ? '' : '到达'}
              </div>
            )}
          </div>
          <div className="text-[15px] text-gray-500 font-medium mt-0.5">{distanceRemaining || transitData?.distance || ''}</div>
        </div>
        {/* View toggle — map ↔ steps */}
        <button
          onClick={() => setViewMode(viewMode === 'map' ? 'steps' : 'map')}
          className="h-12 rounded-xl bg-gray-100 px-3 flex items-center gap-1 text-gray-700 font-medium text-[15px]"
        >
          {viewMode === 'map' ? '📋' : '🗺️'}
          <span>{viewMode === 'map' ? (lang === 'zh' || lang === 'yue' ? '步骤' : 'Steps') : (lang === 'zh' || lang === 'yue' ? '地图' : 'Map')}</span>
        </button>
      </div>

      {/* ─── SEGMENT PROGRESS UI (transit mode) ─── */}
      {mode === 'transit' && segments.length > 0 ? (() => {
        const seg = segments[currentSegmentIdx];
        const nextSeg = currentSegmentIdx < segments.length - 1 ? segments[currentSegmentIdx + 1] : null;
        const isZhYue = lang === 'zh' || lang === 'yue';

        return (
          <div className="bg-white shadow-sm border-b border-gray-100">
            {/* Segment header */}
            <div className="px-4 pt-2.5 pb-1.5 flex items-center justify-between">
              <span className="text-[13px] text-gray-400 font-medium">
                {L.segOf(currentSegmentIdx + 1, segments.length)}
              </span>
              {/* Segment dots indicator */}
              <div className="flex items-center gap-1.5">
                {segments.map((_s, i) => (
                  <div
                    key={i}
                    className={`rounded-full transition-all ${
                      i < currentSegmentIdx
                        ? 'w-3 h-3 bg-emerald-500'
                        : i === currentSegmentIdx
                          ? 'w-4 h-4 bg-blue-600 ring-2 ring-blue-200'
                          : 'w-3 h-3 bg-gray-300'
                    }`}
                  />
                ))}
              </div>
              <span className="text-[13px] text-gray-400">
                {seg.type === 'walking' ? '🚶' : seg.vehicleType === 'SUBWAY' ? '🚇' : '🚌'}
              </span>
            </div>

            {seg.type === 'walking' ? (
              /* ── Walking Segment ── */
              <div className="px-4 pb-3">
                {/* Start → End labels */}
                <div className="flex items-start justify-between gap-2 mb-2">
                  <div className="flex-1 min-w-0">
                    <div className="text-[13px] text-gray-400">{L.yourLocation}</div>
                    <div className="text-[17px] font-bold text-gray-700 leading-tight truncate">{seg.startName}</div>
                  </div>
                  <div className="text-gray-300 text-[20px] pt-3">→</div>
                  <div className="flex-1 min-w-0 text-right">
                    <div className="text-[13px] text-gray-400">
                      {nextSeg ? (nextSeg.type === 'transit' ? (isZhYue ? '公交站' : 'Bus Stop') : (isZhYue ? '目的地' : 'Destination')) : (isZhYue ? '目的地' : 'Destination')}
                    </div>
                    <div className="text-[17px] font-bold text-blue-700 leading-tight truncate">{seg.endName}</div>
                  </div>
                </div>
                {/* Progress bar */}
                <div className="relative h-4 bg-gray-200 rounded-full overflow-visible">
                  <div
                    className="h-4 rounded-full transition-all duration-700"
                    style={{
                      width: `${Math.max(4, segmentProgress)}%`,
                      background: segmentProgress >= 90
                        ? 'linear-gradient(90deg, #047857, #10b981)'
                        : 'linear-gradient(90deg, #2563eb, #3b82f6)',
                    }}
                  />
                  {/* User position dot */}
                  <div
                    className="absolute top-1/2 -translate-y-1/2 w-6 h-6 bg-blue-600 rounded-full border-3 border-white shadow-md transition-all duration-700"
                    style={{ left: `calc(${Math.max(4, segmentProgress)}% - 12px)` }}
                  />
                </div>
                <div className="flex justify-between mt-1.5">
                  <span className="text-[12px] text-gray-400">{seg.distance}</span>
                  <span className="text-[12px] text-gray-400">{seg.duration}</span>
                </div>
              </div>
            ) : (
              /* ── Transit Segment ── */
              <div className="px-4 pb-3">
                {/* Line badge */}
                <div className="flex items-center gap-2 mb-3">
                  <span className="bg-blue-600 text-white text-[18px] font-black px-3 py-1 rounded-xl">
                    {seg.vehicleType === 'SUBWAY' ? '🚇' : '🚌'} {seg.lineName}
                  </span>
                  {seg.numStops > 0 && (
                    <span className="text-[16px] text-gray-500">
                      {isZhYue ? `共 ${seg.numStops} 站` : `${seg.numStops} stops`}
                    </span>
                  )}
                  {transitStopsRemaining !== null && transitStopsRemaining > 0 && (
                    <span className="ml-auto text-[17px] font-bold text-blue-700">
                      {L.stopsLeft(transitStopsRemaining)}
                    </span>
                  )}
                  {transitStopsRemaining === 0 && (
                    <span className="ml-auto text-[17px] font-bold text-blue-700">
                      {isZhYue ? '准备下车' : 'Get off soon'}
                    </span>
                  )}
                </div>

                {/* Stop list */}
                <div className="relative">
                  {/* Vertical line connecting stops */}
                  <div className="absolute left-[15px] top-5 bottom-5 w-0.5 bg-gray-200" />

                  {/* Departure stop */}
                  <div className="flex items-center gap-3 mb-2 relative">
                    <div className="w-8 h-8 rounded-full bg-emerald-500 border-2 border-white shadow flex items-center justify-center text-white text-[14px] font-bold shrink-0 z-10">✓</div>
                    <div className="flex-1 min-w-0">
                      <div className="text-[20px] font-black text-gray-900 leading-snug">{seg.departureStop.name || (isZhYue ? '上车站' : 'Boarding Stop')}</div>
                      <div className="text-[13px] text-emerald-600 font-medium">{L.boardedAt}</div>
                    </div>
                  </div>

                  {/* Intermediate stops visualization */}
                  {seg.numStops > 1 && (() => {
                    const stopsLeft = transitStopsRemaining ?? seg.numStops;
                    const stopsFromDep = seg.numStops - stopsLeft;
                    // Show up to 3 dots in the middle to represent intermediate stops
                    const midCount = Math.min(seg.numStops - 1, 4);
                    return (
                      <div className="ml-3 my-1 space-y-1">
                        {Array.from({ length: midCount }).map((_, i) => {
                          const stopIndex = i + 1; // 1-based from departure
                          const isPassed = stopIndex <= stopsFromDep;
                          const isCurrent = stopIndex === stopsFromDep + 1 && stopsLeft > 1;
                          return (
                            <div key={i} className="flex items-center gap-3 relative">
                              <div className={`w-5 h-5 rounded-full border-2 shrink-0 z-10 flex items-center justify-center ${
                                isPassed
                                  ? 'bg-emerald-400 border-emerald-500'
                                  : isCurrent
                                    ? 'bg-blue-500 border-blue-600 ring-2 ring-blue-200'
                                    : 'bg-white border-gray-300'
                              }`}>
                                {isPassed && <span className="text-white text-[10px]">✓</span>}
                              </div>
                              {isCurrent ? (
                                <span className="text-[17px] font-bold text-blue-700">
                                  ← {isZhYue ? '你在这里' : "You're here"}
                                </span>
                              ) : isPassed ? (
                                <span className="text-[15px] text-gray-400 line-through">
                                  {isZhYue ? `第 ${stopIndex} 站` : `Stop ${stopIndex}`}
                                </span>
                              ) : (
                                <span className="text-[15px] text-gray-400">
                                  {isZhYue ? `第 ${stopIndex} 站` : `Stop ${stopIndex}`}
                                </span>
                              )}
                            </div>
                          );
                        })}
                        {seg.numStops > midCount + 1 && (
                          <div className="flex items-center gap-3 ml-1">
                            <span className="text-gray-300 text-[20px] leading-none">···</span>
                            <span className="text-[14px] text-gray-400">
                              {isZhYue ? `共 ${seg.numStops - midCount - 1} 站未显示` : `${seg.numStops - midCount - 1} more stops`}
                            </span>
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  {/* Arrival stop */}
                  <div className={`flex items-center gap-3 mt-2 relative ${
                    transitStopsRemaining === 1 ? 'animate-pulse' : ''
                  }`}>
                    <div className={`w-8 h-8 rounded-full border-2 border-white shadow flex items-center justify-center text-white text-[16px] font-bold shrink-0 z-10 ${
                      transitStopsRemaining === 0 ? 'bg-emerald-500' : transitStopsRemaining === 1 ? 'bg-blue-500' : 'bg-blue-400'
                    }`}>
                      {transitStopsRemaining === 0 ? '✓' : '!'}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-[20px] font-black text-gray-900 leading-snug">{seg.arrivalStop.name || (isZhYue ? '下车站' : 'Alighting Stop')}</div>
                      <div className={`text-[13px] font-bold ${transitStopsRemaining === 1 ? 'text-blue-700' : 'text-gray-500'}`}>
                        {transitStopsRemaining === 1
                          ? L.getOffNext
                          : transitStopsRemaining === 0
                            ? (isZhYue ? '准备下车哦' : 'Get ready to exit')
                            : L.alightAt}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Next segment preview */}
            {nextSeg && (
              <div className="px-4 py-2 bg-gray-50 border-t border-gray-100 flex items-center gap-2">
                <span className="text-[13px] text-gray-400">{L.nextSeg}:</span>
                <span className="text-[14px] font-semibold text-gray-600">
                  {nextSeg.type === 'walking'
                    ? `🚶 ${L.walkSegLabel(nextSeg.endName)}`
                    : `${nextSeg.vehicleType === 'SUBWAY' ? '🚇' : '🚌'} ${L.transitSegLabel(nextSeg.lineName)}`}
                </span>
              </div>
            )}
          </div>
        );
      })() : (
        /* ─── NON-TRANSIT / FALLBACK PROGRESS BAR ─── */
        <div className="bg-white px-4 py-2.5 border-b border-gray-100 shadow-sm">
          {stepsToShow.length > 0 && stepsToShow[currentStepIdx] && (
            <div className="bg-blue-700 text-white px-3 py-2 rounded-xl mb-2">
              <div className="text-[16px] font-bold leading-snug">
                {stepsToShow[currentStepIdx].icon} {stepsToShow[currentStepIdx].instruction}
              </div>
            </div>
          )}
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[13px] text-gray-500 font-medium">
              {lang === 'zh' || lang === 'yue' ? '行程进度' : 'Progress'}
            </span>
            <span className="text-[13px] font-bold text-emerald-600">{progressPercent}%</span>
          </div>
          <div className="w-full bg-gray-200 rounded-full h-3 overflow-hidden">
            <div
              className="h-3 rounded-full transition-all duration-700"
              style={{
                width: `${progressPercent}%`,
                background: arrivedNear
                  ? 'linear-gradient(90deg, #047857, #10b981)'
                  : alert500m
                    ? 'linear-gradient(90deg, #d97706, #f59e0b)'
                    : 'linear-gradient(90deg, #2563eb, #3b82f6)',
              }}
            />
          </div>
          <div className="flex justify-between mt-1">
            <span className="text-[12px] text-gray-400">
              {lang === 'zh' || lang === 'yue' ? '出发' : 'Start'}
            </span>
            <span className="text-[12px] text-gray-400">
              {lang === 'zh' || lang === 'yue' ? '目的地 🎯' : 'Destination 🎯'}
            </span>
          </div>
        </div>
      )}

      {/* ─── 你快到了 BANNER ─── */}
      {arrivedNear && (
        <div className="bg-emerald-600 text-white px-4 py-3 flex items-center gap-3">
          <span className="text-[28px]">✅</span>
          <div>
            <div className="text-[20px] font-black">
              {lang === 'zh' || lang === 'yue' ? '你快到了！' : lang === 'yue' ? '你快到喇！' : "You're almost there!"}
            </div>
            <div className="text-[14px] opacity-90">
              {lang === 'zh' || lang === 'yue'
                ? `${activity?.venue?.nameZh || activity?.venue?.name || L.destination} 就在附近`
                : `${activity?.venue?.name || L.destination} is nearby`}
            </div>
          </div>
        </div>
      )}

      {/* Main content area */}
      <div className="flex-1 overflow-hidden relative">
        {viewMode === 'map' ? (
          /* === MAP VIEW === */
          mapsApiKey ? (
            <APIProvider apiKey={mapsApiKey}>
              <Map
                defaultCenter={mapCenter}
                zoom={16}
                mapId="nav-map"
                style={{ width: '100%', height: '100%' }}
                disableDefaultUI
              >
                {/* Auto-follow user GPS position */}
                {userPos && <MapAutoFollow position={userPos} />}

                {/* Route polyline — blue line, clearly visible */}
                {routePoints.length > 1 && <RoutePolyline path={routePoints} />}

                {/* Transit stop markers */}
                {transitData?.transitStops?.map((stop, i) => (
                  <AdvancedMarker key={`stop-${i}`} position={{ lat: stop.lat, lng: stop.lng }}>
                    <div className="w-4 h-4 bg-orange-400 rounded-full border-2 border-white shadow" />
                  </AdvancedMarker>
                ))}

                {/* Destination marker — big red pin with label */}
                {(destLat !== 0 || destLng !== 0) && (
                  <AdvancedMarker position={{ lat: destLat, lng: destLng }} zIndex={5}>
                    <div className="flex flex-col items-center">
                      <div className="bg-red-600 text-white text-[14px] px-3 py-1.5 rounded-xl font-bold shadow-xl mb-1 whitespace-nowrap">
                        🎯 {L.destination}
                      </div>
                      <div className="w-5 h-5 bg-red-600 rounded-full border-3 border-white shadow-xl" />
                    </div>
                  </AdvancedMarker>
                )}

                {/* User position — pulsing blue dot */}
                {userPos && (
                  <AdvancedMarker position={userPos} zIndex={10}>
                    <div className="relative flex items-center justify-center w-10 h-10">
                      <div className="absolute w-10 h-10 bg-blue-400 rounded-full animate-ping opacity-30" />
                      <div className="w-6 h-6 bg-blue-600 rounded-full border-3 border-white shadow-xl z-10" />
                    </div>
                  </AdvancedMarker>
                )}
              </Map>
            </APIProvider>
          ) : (
            <div className="w-full h-full bg-gray-200 flex items-center justify-center text-gray-500 text-[20px]">
              🗺️ {L.gpsError}
            </div>
          )
        ) : (
          /* === STEP-BY-STEP VIEW (large font, senior-friendly) === */
          <div className="h-full overflow-y-auto px-4 py-4 pb-40">
            {/* Total time and fare */}
            <div className="bg-white rounded-2xl p-4 mb-4 shadow-sm flex items-center justify-between">
              <div>
                <div className="text-[14px] text-gray-500">{L.totalTime}</div>
                <div className="text-[28px] font-bold text-primary-700">{transitData?.duration || '--'}</div>
              </div>
              {mode === 'transit' && (
                <div className="text-right">
                  <div className="text-[14px] text-gray-500">{L.fare}</div>
                  <div className="text-[22px] font-bold text-gray-700">$3.15 (Compass)</div>
                </div>
              )}
            </div>

            {/* Steps — visual stepper timeline */}
            <div>
              {stepsToShow.map((step, i) => (
                <div key={i} className="flex gap-3">
                  {/* Timeline indicator */}
                  <div className="flex flex-col items-center pt-5">
                    <div className={`w-10 h-10 rounded-full border-2 flex items-center justify-center text-[18px] shrink-0 ${
                      i < currentStepIdx
                        ? 'bg-emerald-100 border-emerald-500'
                        : i === currentStepIdx
                          ? 'bg-blue-100 border-blue-600 ring-2 ring-blue-200'
                          : 'bg-gray-100 border-gray-300'
                    }`}>
                      {i < currentStepIdx ? '✅' : step.icon}
                    </div>
                    <div className={`w-0.5 flex-1 mt-1 min-h-[24px] ${i < currentStepIdx ? 'bg-emerald-400' : 'bg-gray-200'}`} />
                  </div>

                  {/* Step card */}
                  <div className={`flex-1 mb-3 bg-white rounded-2xl p-4 shadow-sm border-2 transition-colors ${
                    i === currentStepIdx ? 'border-blue-500 bg-blue-50' : 'border-transparent'
                  } ${i < currentStepIdx ? 'opacity-60' : ''}`}>
                    <div className="flex-1 min-w-0">
                      <div className="text-[14px] text-gray-400 mb-1">
                        {L.step}{step.stepNumber}{lang === 'zh' || lang === 'yue' ? '步' : ''}: {step.icon === '🚶' ? L.walkTo : step.icon === '🚌' ? L.ride : L.ride}
                        {step.duration && <span className="ml-2">{step.duration}</span>}
                      </div>
                      <div className="text-[20px] font-bold text-gray-900 leading-snug">
                        {step.instruction}
                      </div>

                      {/* Bus-specific details */}
                      {step.busLine && (
                        <div className="mt-2 space-y-1">
                          <div className="text-[18px] text-blue-700">
                            🚌 {lang === 'zh' || lang === 'yue' ? `坐 ${step.busLine}号 公车` : `Take Bus ${step.busLine}`}
                          </div>
                          {step.fromStop && (
                            <div className="text-[18px] text-gray-700">
                              {L.getOnAt} <span className="font-bold">{step.fromStop}</span> {lang === 'zh' || lang === 'yue' ? '上车' : ''}
                            </div>
                          )}
                          {step.stops && step.stops > 0 && (
                            <div className="text-[18px] text-gray-700">
                              {L.rideStops(step.stops)}
                            </div>
                          )}
                          {step.toStop && (
                            <div className="text-[18px] text-gray-700">
                              {lang === 'zh' || lang === 'yue' ? '在' : L.getOffAt} <span className="font-bold">{step.toStop}</span> {L.getOffAt}
                            </div>
                          )}
                        </div>
                      )}

                      {step.distance && (
                        <div className="text-[16px] text-gray-400 mt-1">{step.distance}</div>
                      )}
                    </div>
                  </div>
                </div>
              ))}

              {/* Final destination */}
              <div className="flex gap-3">
                <div className="flex flex-col items-center pt-5">
                  <div className={`w-10 h-10 rounded-full border-2 flex items-center justify-center text-[18px] shrink-0 ${
                    arrivedNear || arrivedAt50m ? 'bg-emerald-100 border-emerald-500' : 'bg-blue-100 border-blue-400'
                  }`}>
                    🎯
                  </div>
                </div>
                <div className="flex-1 mb-3 bg-primary-600 rounded-2xl p-5 text-white text-center">
                  <div className="text-[28px] mb-1">🎯</div>
                  <div className="text-[22px] font-bold">{L.arrived.replace('✅ ', '')}</div>
                  <div className="text-[16px] opacity-80 mt-1">
                    {activity?.venue?.nameZh || activity?.venue?.name || L.destination}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* GPS Error bar */}
      {gpsError && (
        <div className="bg-red-500 text-white text-center py-2 text-[16px]">
          {L.gpsError}
        </div>
      )}

      {/* ============== FIXED BOTTOM: Action Buttons + SOS ============== */}
      <div
        className="bg-white border-t border-gray-200 shadow-[0_-4px_20px_rgba(0,0,0,0.1)]"
        style={{ paddingBottom: 'env(safe-area-inset-bottom, 8px)' }}
      >
        {/* Quick action row */}
        <div className="px-4 py-3 flex gap-2">
          <button
            onClick={handleExit}
            className="bg-gray-200 text-gray-700 text-[18px] font-bold py-3 px-5 rounded-xl active:bg-gray-300"
            style={{ minHeight: 52 }}
          >
            {L.endNav}
          </button>
          {!isHomeMode && user.homeLatitude && user.homeLongitude && (
            <button
              onClick={() => {
                const fromStr = userPos ? `&fromLat=${userPos.lat}&fromLng=${userPos.lng}` : '';
                navigateRouter(`/navigate/${id}?mode=transit&home=1${fromStr}`, { replace: true });
                window.location.reload();
              }}
              className="bg-blue-600 text-white text-[18px] font-bold py-3 px-5 rounded-xl active:bg-blue-700 flex-1"
              style={{ minHeight: 52 }}
            >
              🏠 {L.goHome}
            </button>
          )}
        </div>

        {/* "I'm Lost" SOS button — ALWAYS visible, red, big */}
        <div className="px-4 pb-3">
          <button
            onClick={handleSos}
            className="w-full text-white text-[22px] font-bold py-4 rounded-2xl transition-colors shadow-lg flex items-center justify-center gap-2"
            style={{ backgroundColor: '#EF5350', minHeight: 60 }}
          >
            {L.imLost}
          </button>
        </div>
      </div>

      {/* ============== ALARM OVERLAY ============== */}
      {showAlarm && (
        <div
          className="fixed inset-0 z-[200] bg-blue-700/90 flex flex-col items-center justify-center p-8 alarm-slide-in"
          onClick={() => setShowAlarm(false)}
        >
          <div className="text-[72px] mb-6">🔔</div>
          <h2 className="text-white text-[34px] font-bold text-center mb-6 leading-tight">
            {alarmMessage}
          </h2>
          {stopsInfo && stopsInfo.stopsLeft > 0 && (
            <p className="text-white/90 text-[24px] text-center mb-4">
              {stopsInfo.busLine} → {stopsInfo.nextStop}
            </p>
          )}
          <button
            onClick={() => setShowAlarm(false)}
            className="bg-white text-blue-700 text-[26px] font-bold px-14 py-5 rounded-2xl shadow-xl mt-4"
            style={{ minHeight: 64 }}
          >
            {lang === 'zh' || lang === 'yue' ? '我知道了' : 'Got it'}
          </button>
        </div>
      )}

      {/* ============== SOS PANEL ============== */}
      {showSosPanel && (
        <div className="fixed inset-0 z-[200] bg-black/50" onClick={() => setShowSosPanel(false)}>
          <div
            className="absolute bottom-0 left-0 right-0 bg-white rounded-t-3xl p-6"
            style={{ paddingBottom: 'env(safe-area-inset-bottom, 24px)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="text-[26px] font-bold text-red-600 mb-4 text-center">{L.sos}</h2>

            {sosSending ? (
              <div className="text-center py-6">
                <div className="text-[24px] animate-pulse">{L.calling}</div>
              </div>
            ) : (
              <div className="space-y-4">
                {/* SMS sent confirmation */}
                {sosResult && (
                  <div className="bg-green-50 rounded-xl p-4 text-center">
                    <div className="text-[20px] text-green-700 font-bold mb-1">✅ {L.smsSent}</div>
                    {sosResult.emergencyName && (
                      <div className="text-[18px] text-green-600">{sosResult.emergencyName}</div>
                    )}
                  </div>
                )}

                {/* Current location display */}
                {userPos && (
                  <div className="bg-gray-50 rounded-xl p-4">
                    <div className="text-[16px] text-gray-500 mb-1">{L.currentLocation}</div>
                    <div className="text-[18px] font-mono text-gray-700">
                      {userPos.lat.toFixed(5)}, {userPos.lng.toFixed(5)}
                    </div>
                    {sosResult?.mapLink && (
                      <a
                        href={sosResult.mapLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-blue-600 text-[16px] underline mt-1 block"
                      >
                        📍 Google Maps
                      </a>
                    )}
                  </div>
                )}

                {/* Call emergency contact */}
                {(sosResult?.emergencyPhone || user.emergencyPhone) && (
                  <a
                    href={`tel:${sosResult?.emergencyPhone || user.emergencyPhone}`}
                    className="block w-full bg-red-600 text-white text-[22px] font-bold py-5 rounded-2xl text-center active:bg-red-700"
                    style={{ minHeight: 60 }}
                  >
                    📞 {L.callEmergency}
                    {sosResult?.emergencyName && ` (${sosResult.emergencyName})`}
                  </a>
                )}

                <button
                  onClick={() => setShowSosPanel(false)}
                  className="w-full bg-gray-200 text-gray-700 text-[18px] font-bold py-4 rounded-xl"
                  style={{ minHeight: 52 }}
                >
                  ×
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      <Toast message={toastMsg} visible={showToast} onClose={() => setShowToast(false)} />
    </div>
  );
}
