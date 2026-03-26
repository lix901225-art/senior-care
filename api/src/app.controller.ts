import { Controller, Get, Query, BadRequestException } from '@nestjs/common';
import { PrismaService } from './prisma/prisma.service.js';
import { getVancouverMonth, getVancouverDateString } from './utils/vancouver-time.js';

interface WeatherCacheEntry {
  data: any;
  timestamp: number;
}

const weatherCache = new Map<string, WeatherCacheEntry>();
const CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes

@Controller()
export class AppController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('health')
  health() {
    return {
      status: 'ok',
      service: 'CareGo API',
    };
  }

  private owmIconToEmoji(icon: string): string {
    const map: Record<string, string> = {
      '01d': '☀️', '01n': '🌙',
      '02d': '⛅', '02n': '☁️',
      '03d': '⛅', '03n': '☁️',
      '04d': '☁️', '04n': '☁️',
      '09d': '🌧️', '09n': '🌧️',
      '10d': '🌦️', '10n': '🌧️',
      '11d': '⛈️', '11n': '⛈️',
      '13d': '🌨️', '13n': '🌨️',
      '50d': '🌫️', '50n': '🌫️',
    };
    return map[icon] ?? '🌤️';
  }

  @Get('weather')
  async weather(
    @Query('lat') lat: string,
    @Query('lng') lng: string,
    @Query('region') region?: string,
  ) {
    const latNum = parseFloat(lat || '0');
    const lngNum = parseFloat(lng || '0');

    // Get activity count
    const activityCount = await this.prisma.activity.count({
      where: { isActive: true },
    });

    const apiKey = process.env.OPENWEATHER_API_KEY;

    if (apiKey) {
      // Check cache
      const cacheKey = `${latNum.toFixed(2)},${lngNum.toFixed(2)}`;
      const cached = weatherCache.get(cacheKey);
      if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
        return { ...cached.data, activityCount };
      }

      try {
        const url = `https://api.openweathermap.org/data/2.5/weather?lat=${latNum}&lon=${lngNum}&appid=${apiKey}&units=metric&lang=zh_cn`;
        const response = await fetch(url);
        const data = await response.json();

        if (data.cod === 200) {
          const weatherMain = data.weather?.[0]?.main || '';
          const indoorConditions = ['Rain', 'Snow', 'Thunderstorm', 'Drizzle'];
          const recommendation = indoorConditions.includes(weatherMain)
            ? 'indoor'
            : 'outdoor';

          const result = {
            temp: Math.round(data.main.temp),
            condition: data.weather[0].main,
            description: data.weather[0].description,
            icon: this.owmIconToEmoji(data.weather[0].icon),
            recommendation,
          };

          // Store in cache
          weatherCache.set(cacheKey, { data: result, timestamp: Date.now() });

          // Seasonal intelligence (Vancouver timezone)
          const month = getVancouverMonth();
          const seasonal: any = {};

          if (month === 2 || month === 3) {
            seasonal.cherryBlossom = true;
            seasonal.message = '🌸 赏樱季节';
          }

          if (month >= 5 && month <= 8) {
            seasonal.summer = true;
            seasonal.message = '☀️ 夏日好时光';
          }

          if (data.main.temp < 5) {
            seasonal.cold = true;
            seasonal.coldMessage = '注意保暖';
          }

          return { ...result, activityCount, seasonal };
        }
      } catch {
        // Fall through to mock
      }
    }

    // Mock fallback (use Vancouver date for deterministic daily hash)
    const todayStr = getVancouverDateString();
    const [vy, vm, vd] = todayStr.split('-').map(Number);
    const hash = vy * 10000 + vm * 100 + vd;
    const seed =
      Math.abs(hash + Math.floor(latNum * 100) + Math.floor(lngNum * 100)) % 3;

    const conditions = [
      {
        temp: 18,
        condition: 'sunny',
        description: '晴天，非常适合户外活动',
        icon: '☀️',
        recommendation: 'outdoor' as const,
      },
      {
        temp: 12,
        condition: 'cloudy',
        description: '多云，适合户外活动',
        icon: '⛅',
        recommendation: 'outdoor' as const,
      },
      {
        temp: 8,
        condition: 'rainy',
        description: '下雨天，建议室内活动',
        icon: '🌧️',
        recommendation: 'indoor' as const,
      },
    ];

    // Seasonal intelligence for mock fallback (Vancouver timezone)
    const month = getVancouverMonth();
    const seasonal: any = {};

    if (month === 2 || month === 3) {
      seasonal.cherryBlossom = true;
      seasonal.message = '🌸 赏樱季节';
    }

    if (month >= 5 && month <= 8) {
      seasonal.summer = true;
      seasonal.message = '☀️ 夏日好时光';
    }

    const mockData = conditions[seed];
    if (mockData.temp < 5) {
      seasonal.cold = true;
      seasonal.coldMessage = '注意保暖';
    }

    return { ...mockData, activityCount, seasonal };
  }

  @Get('geocode')
  async geocode(@Query('address') address: string) {
    if (!address) {
      throw new BadRequestException('address query parameter is required');
    }

    const apiKey = process.env.GOOGLE_MAPS_API_KEY;
    if (!apiKey) {
      throw new BadRequestException('Google Maps API key not configured');
    }

    const url = `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(address)}&key=${apiKey}&region=ca`;
    const response = await fetch(url);
    const data = await response.json();

    if (data.status !== 'OK' || !data.results?.length) {
      throw new BadRequestException('无法找到该地址');
    }

    const result = data.results[0];
    return {
      lat: result.geometry.location.lat,
      lng: result.geometry.location.lng,
      formattedAddress: result.formatted_address,
    };
  }

  @Get('directions/home')
  async directionsHome(
    @Query('fromLat') fromLatStr: string,
    @Query('fromLng') fromLngStr: string,
    @Query('toLat') toLatStr: string,
    @Query('toLng') toLngStr: string,
  ) {
    const fromLat = parseFloat(fromLatStr);
    const fromLng = parseFloat(fromLngStr);
    const toLat = parseFloat(toLatStr);
    const toLng = parseFloat(toLngStr);

    if (isNaN(fromLat) || isNaN(fromLng) || isNaN(toLat) || isNaN(toLng)) {
      throw new BadRequestException(
        'fromLat, fromLng, toLat, and toLng are required',
      );
    }

    const apiKey = process.env.GOOGLE_MAPS_API_KEY;
    if (!apiKey) {
      return { error: 'Google Maps API key not configured' };
    }

    const origin = `${fromLat},${fromLng}`;
    const destination = `${toLat},${toLng}`;
    const modes = ['transit', 'walking', 'driving'] as const;
    const results: any = {};

    for (const mode of modes) {
      try {
        const url = `https://maps.googleapis.com/maps/api/directions/json?origin=${origin}&destination=${destination}&mode=${mode}&language=zh-CN&key=${apiKey}`;
        const response = await fetch(url);
        const data = await response.json();

        if (data.status === 'OK' && data.routes.length > 0) {
          const route = data.routes[0];
          const leg = route.legs[0];

          const durationMin = Math.round(leg.duration.value / 60);
          const distanceKm = Math.round(leg.distance.value / 100) / 10;

          const steps = leg.steps.map((step: any) => {
            const base: any = {
              instruction: step.html_instructions?.replace(/<[^>]*>/g, '') || '',
              distance: step.distance?.text || '',
              duration: step.duration?.text || '',
              durationSec: step.duration?.value || 0,
              startLat: step.start_location?.lat,
              startLng: step.start_location?.lng,
              endLat: step.end_location?.lat,
              endLng: step.end_location?.lng,
              polyline: step.polyline?.points || '',
              travelMode: step.travel_mode || '',
            };
            if (step.transit_details) {
              const td = step.transit_details;
              base.transitDetails = {
                lineName: td.line?.short_name || td.line?.name || '',
                vehicleType: td.line?.vehicle?.type || 'BUS',
                departureStop: {
                  name: td.departure_stop?.name || '',
                  lat: td.departure_stop?.location?.lat || 0,
                  lng: td.departure_stop?.location?.lng || 0,
                },
                arrivalStop: {
                  name: td.arrival_stop?.name || '',
                  lat: td.arrival_stop?.location?.lat || 0,
                  lng: td.arrival_stop?.location?.lng || 0,
                },
                numStops: td.num_stops || 0,
              };
            }
            return base;
          });

          const polyline = route.overview_polyline?.points || '';
          const durationSec = leg.duration?.value || 0;

          if (mode === 'walking') {
            results.walking = {
              duration: `${durationMin}分钟`,
              distance: `${distanceKm}公里`,
              durationSec,
              polyline,
              steps,
            };
          } else if (mode === 'transit') {
            const lines: any[] = [];
            const transitStops: any[] = [];
            for (const s of leg.steps) {
              if (s.transit_details) {
                const td = s.transit_details;
                lines.push({
                  bus: td.line?.short_name || td.line?.name || '',
                  from: td.departure_stop?.name || '',
                  to: td.arrival_stop?.name || '',
                  stops: td.num_stops || 0,
                });
                if (td.departure_stop?.location) {
                  transitStops.push({
                    name: td.departure_stop.name,
                    lat: td.departure_stop.location.lat,
                    lng: td.departure_stop.location.lng,
                    type: 'departure',
                    busLine: td.line?.short_name || td.line?.name || '',
                    totalStops: td.num_stops || 0,
                  });
                }
                if (td.arrival_stop?.location) {
                  transitStops.push({
                    name: td.arrival_stop.name,
                    lat: td.arrival_stop.location.lat,
                    lng: td.arrival_stop.location.lng,
                    type: 'arrival',
                    busLine: td.line?.short_name || td.line?.name || '',
                    totalStops: td.num_stops || 0,
                  });
                }
              }
            }
            results.transit = {
              duration: `${durationMin}分钟`,
              distance: `${distanceKm}公里`,
              durationSec,
              polyline,
              lines,
              transitStops,
              steps,
            };
          } else if (mode === 'driving') {
            results.driving = {
              duration: `${durationMin}分钟`,
              distance: `${distanceKm}公里`,
              durationSec,
              polyline,
              parking: '街边停车可用',
              steps,
            };
          }
        }
      } catch {
        // Skip failed mode
      }
    }

    return results;
  }
}
