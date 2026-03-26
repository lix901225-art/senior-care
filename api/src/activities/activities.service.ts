import { Injectable, BadRequestException, NotFoundException, ConflictException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { FilterActivitiesDto } from './dto/filter-activities.dto.js';
import { haversineKm } from '../utils/haversine.js';
import {
  getVancouverDayBounds,
  getVancouverHour,
  getVancouverMonth,
  getVancouverMonthStart,
} from '../utils/vancouver-time.js';

// Keywords that indicate family/children activities — not for seniors
const FAMILY_KEYWORDS_ZH = ['亲子', '幼儿', '宝宝', '儿童', '婴儿', '积木', '家庭故事', '学龄前', '少儿', '育儿', '妈妈', '产后', '训练营', '升学', '宝可梦', '机器人编程'];
const FAMILY_KEYWORDS_EN = ['toddler', 'baby', 'infant', 'preschool', 'family storytime', 'storytime', 'children', 'youth', 'teen', 'kid', 'parenting', 'postnatal', 'pokemon', 'robotics', 'camp'];

function isFamilyActivity(title: string, titleZh: string | null): boolean {
  const t = (title || '').toLowerCase();
  const tz = titleZh || '';
  return FAMILY_KEYWORDS_EN.some(k => t.includes(k)) || FAMILY_KEYWORDS_ZH.some(k => tz.includes(k));
}

@Injectable()
export class ActivitiesService {
  constructor(private prisma: PrismaService) {}

  async findAll(filters: FilterActivitiesDto) {
    const {
      lat,
      lng,
      radius = 20,
      language,
      category,
      date,
      dateEnd,
      isFree,
      region,
      page = 1,
      limit = 20,
      search,
      userCreatedOnly,
    } = filters;

    const where: any = { isActive: true, isAppropriateForSeniors: true };

    if (userCreatedOnly) {
      where.isUserCreated = true;
    }

    if (language) {
      where.languages = { has: language };
    }

    if (category) {
      where.category = category;
    }

    if (isFree !== undefined) {
      where.isFree = isFree;
    }

    if (region) {
      where.venue = { region };
    }

    // Bounding box pre-filter: reduces rows fetched from DB before in-memory Haversine sort
    // 1° lat ≈ 111 km; 1° lng ≈ 111*cos(lat) km
    if (lat !== undefined && lng !== undefined && !region) {
      const latDelta = radius / 111;
      const lngDelta = radius / (111 * Math.cos((lat * Math.PI) / 180));
      where.OR = [
        {
          venue: {
            latitude: { gte: lat - latDelta, lte: lat + latDelta },
            longitude: { gte: lng - lngDelta, lte: lng + lngDelta },
          },
        },
        // Always include user-created activities with custom coordinates
        {
          customLatitude: { gte: lat - latDelta, lte: lat + latDelta },
          customLongitude: { gte: lng - lngDelta, lte: lng + lngDelta },
        },
      ];
    }

    if (date || search) {
      const andConditions: any[] = [];

      if (date) {
        if (dateEnd) {
          // Date range (e.g. "This Week"): include non-recurring activities within the range
          // plus any recurring activities that fall on any day of the week in the range
          const { startUTC } = getVancouverDayBounds(date);
          const { endUTC } = getVancouverDayBounds(dateEnd);

          // Collect all weekdays spanned by the range for recurring activities
          const recurringDayConditions: string[] = [];
          const dayNames = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
          const start = new Date(date);
          const end = new Date(dateEnd);
          for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
            recurringDayConditions.push(dayNames[d.getDay()]);
          }
          const uniqueDays = [...new Set(recurringDayConditions)];

          andConditions.push({
            OR: [
              { startTime: { gte: startUTC, lte: endUTC } },
              { isRecurring: true, recurringDays: { hasSome: uniqueDays } },
            ],
          });
        } else {
          // Single day
          const { startUTC, endUTC, dayOfWeek } = getVancouverDayBounds(date);
          andConditions.push({
            OR: [
              { startTime: { gte: startUTC, lte: endUTC } },
              { isRecurring: true, recurringDays: { has: dayOfWeek } },
            ],
          });
        }
      }

      if (search) {
        andConditions.push({
          OR: [
            { title: { contains: search, mode: 'insensitive' } },
            { titleZh: { contains: search, mode: 'insensitive' } },
          ],
        });
      }

      if (andConditions.length === 1) {
        Object.assign(where, andConditions[0]);
      } else {
        where.AND = andConditions;
      }
    }

    const activities = await this.prisma.activity.findMany({
      where,
      include: {
        venue: true,
        createdBy: {
          select: { id: true, nickname: true },
        },
        _count: { select: { registrations: true } },
      },
      orderBy: { startTime: 'asc' },
    });

    let results = activities
      // Filter out family/children activities unless explicitly searching
      .filter((activity) => search ? true : !isFamilyActivity(activity.title, activity.titleZh))
      .map((activity) => {
        const result: any = { ...activity };
        if (lat !== undefined && lng !== undefined) {
          const venueLat = activity.venue?.latitude ?? activity.customLatitude;
          const venueLng = activity.venue?.longitude ?? activity.customLongitude;
          if (venueLat && venueLng) {
            result.distance = Math.round(
              haversineKm(lat, lng, venueLat, venueLng) * 10,
            ) / 10;
            result.estimatedWalkMinutes = Math.round(result.distance * 12);
          }
        }
        result.registrationCount = activity._count.registrations;
        return result;
      });

    // Filter by radius if lat/lng provided, sort by distance (nearest first)
    if (lat !== undefined && lng !== undefined) {
      results = results.filter((r) => r.distance == null || r.distance <= radius);
      results.sort((a, b) => (a.distance ?? 999) - (b.distance ?? 999));
    }

    const total = results.length;
    const totalPages = Math.ceil(total / limit);
    const offset = (page - 1) * limit;
    const paged = results.slice(offset, offset + limit);

    return {
      data: paged,
      meta: { total, page, limit, totalPages, hasMore: page < totalPages },
    };
  }

  async findOne(id: string) {
    const activity = await this.prisma.activity.findUnique({
      where: { id },
      include: {
        venue: true,
        createdBy: {
          select: {
            id: true,
            nickname: true,
            _count: { select: { createdActivities: true } },
          },
        },
        _count: { select: { registrations: true, comments: true } },
      },
    });
    if (!activity) return null;
    return {
      ...activity,
      registrationCount: activity._count.registrations,
      commentCount: activity._count.comments,
    };
  }

  async createUserActivity(token: string, data: {
    category: string;
    title: string;
    titleZh?: string;
    description?: string;
    descriptionZh?: string;
    startTime: string;
    endTime?: string;
    venueId?: string;
    customAddress?: string;
    customLatitude?: number;
    customLongitude?: number;
    maxParticipants?: number;
    requiresRegistration: boolean;
    isFree: boolean;
    price?: number;
    defaultImageKey?: string;
    languages?: string[];
  }) {
    const user = await this.prisma.user.findUnique({ where: { id: token } });
    if (!user) throw new BadRequestException('用户不存在');

    if (!data.category || !data.title || !data.startTime) {
      throw new BadRequestException('活动类型、标题和时间不能为空');
    }

    // Validate venue or custom address
    if (!data.venueId && !data.customAddress) {
      throw new BadRequestException('请选择场馆或输入地点');
    }

    const startTime = new Date(data.startTime);
    if (isNaN(startTime.getTime())) {
      throw new BadRequestException('时间格式不正确');
    }

    const activity = await this.prisma.activity.create({
      data: {
        title: data.title,
        titleZh: data.titleZh || data.title,
        description: data.description,
        descriptionZh: data.descriptionZh,
        category: data.category,
        startTime,
        endTime: data.endTime ? new Date(data.endTime) : undefined,
        venueId: data.venueId || null,
        customAddress: data.customAddress,
        customLatitude: data.customLatitude,
        customLongitude: data.customLongitude,
        maxParticipants: data.maxParticipants,
        requiresRegistration: data.requiresRegistration,
        isFree: data.isFree,
        price: data.price,
        defaultImageKey: data.defaultImageKey,
        languages: data.languages || ['zh'],
        isUserCreated: true,
        createdByUserId: user.id,
        source: 'USER_CREATED',
        sourceName: user.nickname || user.phone,
        isActive: true,
        isAppropriateForSeniors: true,
        registrationType: data.requiresRegistration ? 'ONLINE' : 'NOT_REQUIRED',
      },
      include: {
        venue: true,
        createdBy: { select: { id: true, nickname: true } },
      },
    });

    return activity;
  }

  async registerActivity(activityId: string, token: string) {
    const user = await this.prisma.user.findUnique({ where: { id: token } });
    if (!user) throw new BadRequestException('用户不存在');

    const activity = await this.prisma.activity.findUnique({
      where: { id: activityId },
      include: { _count: { select: { registrations: true } } },
    });
    if (!activity) throw new NotFoundException('活动不存在');
    if (!activity.isActive) throw new BadRequestException('活动已结束');

    // Check max participants
    if (activity.maxParticipants && activity._count.registrations >= activity.maxParticipants) {
      throw new BadRequestException('报名已满');
    }

    // Check if already registered
    const existing = await this.prisma.activityRegistration.findUnique({
      where: { activityId_userId: { activityId, userId: user.id } },
    });
    if (existing) {
      throw new ConflictException('已经报名过了');
    }

    await this.prisma.activityRegistration.create({
      data: { activityId, userId: user.id },
    });

    const count = await this.prisma.activityRegistration.count({ where: { activityId } });
    return { success: true, registrationCount: count };
  }

  async unregisterActivity(activityId: string, token: string) {
    const user = await this.prisma.user.findUnique({ where: { id: token } });
    if (!user) throw new BadRequestException('用户不存在');

    const existing = await this.prisma.activityRegistration.findUnique({
      where: { activityId_userId: { activityId, userId: user.id } },
    });
    if (!existing) throw new NotFoundException('未找到报名记录');

    await this.prisma.activityRegistration.delete({
      where: { activityId_userId: { activityId, userId: user.id } },
    });

    const count = await this.prisma.activityRegistration.count({ where: { activityId } });
    return { success: true, registrationCount: count };
  }

  async getRegistrations(activityId: string, token: string) {
    // Verify activity exists
    const activity = await this.prisma.activity.findUnique({
      where: { id: activityId },
      select: { id: true, createdByUserId: true, maxParticipants: true },
    });
    if (!activity) throw new NotFoundException('活动不存在');

    const registrations = await this.prisma.activityRegistration.findMany({
      where: { activityId },
      include: {
        user: { select: { id: true, nickname: true, phone: true } },
      },
      orderBy: { createdAt: 'asc' },
    });

    const isOwner = token && activity.createdByUserId === token;
    const currentUser = token ? await this.prisma.user.findUnique({ where: { id: token } }) : null;

    return {
      registrations: registrations.map(r => ({
        userId: r.userId,
        nickname: r.user.nickname || ('用户' + r.user.phone.slice(-4)),
        // Only show phone to activity owner
        phone: isOwner ? r.user.phone : undefined,
        joinedAt: r.createdAt,
      })),
      count: registrations.length,
      maxParticipants: activity.maxParticipants,
      isFull: activity.maxParticipants ? registrations.length >= activity.maxParticipants : false,
      isRegistered: currentUser
        ? registrations.some(r => r.userId === currentUser.id)
        : false,
      isOwner: !!isOwner,
    };
  }

  async addComment(activityId: string, token: string, content: string) {
    const user = await this.prisma.user.findUnique({ where: { id: token } });
    if (!user) throw new BadRequestException('用户不存在');

    const activity = await this.prisma.activity.findUnique({ where: { id: activityId } });
    if (!activity) throw new NotFoundException('活动不存在');

    if (!content || content.trim().length === 0) {
      throw new BadRequestException('评论不能为空');
    }
    if (content.length > 200) {
      throw new BadRequestException('评论最多200字');
    }

    const comment = await this.prisma.activityComment.create({
      data: {
        activityId,
        userId: user.id,
        content: content.trim(),
      },
      include: {
        user: { select: { id: true, nickname: true, phone: true } },
      },
    });

    return {
      id: comment.id,
      userId: comment.userId,
      nickname: comment.user.nickname || ('用户' + comment.user.phone.slice(-4)),
      content: comment.content,
      createdAt: comment.createdAt,
    };
  }

  async getComments(activityId: string) {
    const activity = await this.prisma.activity.findUnique({ where: { id: activityId } });
    if (!activity) throw new NotFoundException('活动不存在');

    const comments = await this.prisma.activityComment.findMany({
      where: { activityId },
      include: {
        user: { select: { id: true, nickname: true, phone: true } },
      },
      orderBy: { createdAt: 'asc' },
    });

    return comments.map(c => ({
      id: c.id,
      userId: c.userId,
      nickname: c.user.nickname || ('用户' + c.user.phone.slice(-4)),
      content: c.content,
      createdAt: c.createdAt,
    }));
  }

  async submitFeedback(activityId: string, token: string, mood: string) {
    const user = await this.prisma.user.findUnique({ where: { id: token } });
    if (!user) throw new BadRequestException('用户不存在');

    const activity = await this.prisma.activity.findUnique({ where: { id: activityId } });
    if (!activity) throw new NotFoundException('活动不存在');

    if (!['happy', 'ok', 'sad'].includes(mood)) {
      throw new BadRequestException('心情值无效');
    }

    const feedback = await this.prisma.activityFeedback.upsert({
      where: { activityId_userId: { activityId, userId: user.id } },
      create: { activityId, userId: user.id, mood },
      update: { mood },
    });

    return { success: true, mood: feedback.mood };
  }

  async getMyActivities(token: string) {
    const user = await this.prisma.user.findUnique({ where: { id: token } });
    if (!user) throw new BadRequestException('用户不存在');

    const [created, registered] = await Promise.all([
      this.prisma.activity.findMany({
        where: { createdByUserId: user.id, isActive: true },
        include: {
          venue: true,
          _count: { select: { registrations: true } },
        },
        orderBy: { startTime: 'asc' },
      }),
      this.prisma.activityRegistration.findMany({
        where: { userId: user.id },
        include: {
          activity: {
            include: {
              venue: true,
              createdBy: { select: { id: true, nickname: true } },
            },
          },
        },
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    return {
      created: created.map(a => ({
        ...a,
        registrationCount: a._count.registrations,
      })),
      registered: registered.map(r => ({
        ...r.activity,
        registeredAt: r.createdAt,
      })),
    };
  }

  async checkIn(activityId: string, token: string) {
    const user = await this.prisma.user.findUnique({ where: { id: token } });
    if (!user) throw new BadRequestException('用户不存在');

    const activity = await this.prisma.activity.findUnique({ where: { id: activityId } });
    if (!activity) throw new NotFoundException('活动不存在');

    // Check if activity has ended (startTime should be in the past)
    const now = new Date();
    if (activity.startTime > now) {
      throw new BadRequestException('活动还未开始，不能打卡');
    }

    // Use ActivityParticipation for check-in tracking
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const todayEnd = new Date();
    todayEnd.setHours(23, 59, 59, 999);

    const existing = await this.prisma.activityParticipation.findFirst({
      where: {
        userId: user.id,
        activityId,
        joinedAt: { gte: todayStart, lte: todayEnd },
      },
    });

    if (existing) {
      return { alreadyCheckedIn: true };
    }

    const pointsEarned = 10;
    const [, updatedUser] = await this.prisma.$transaction([
      this.prisma.activityParticipation.create({
        data: { userId: user.id, activityId, points: pointsEarned },
      }),
      this.prisma.user.update({
        where: { id: user.id },
        data: { points: user.points + pointsEarned },
      }),
    ]);

    return { checkedIn: true, pointsEarned, totalPoints: updatedUser.points };
  }

  async report(id: string, reason?: string) {
    const updated = await this.prisma.activity.update({
      where: { id },
      data: { reportCount: { increment: 1 } },
    });

    console.log(
      `Activity ${id} reported (${reason || 'no_reason'}), count: ${updated.reportCount}`,
    );

    if (updated.reportCount >= 3) {
      console.log(
        `WARNING: Activity ${id} has ${updated.reportCount} reports — review needed`,
      );
    }

    return { success: true, reportCount: updated.reportCount };
  }

  async getCategories() {
    const results = await this.prisma.activity.groupBy({
      by: ['category'],
      where: { isActive: true, isAppropriateForSeniors: true },
      _count: { id: true },
      orderBy: { category: 'asc' },
    });

    return results.map((r) => ({
      category: r.category,
      count: r._count.id,
    }));
  }

  // ============================
  // Grouped-by-venue query
  // ============================
  async getGroupedByVenue(lat?: number, lng?: number, date?: string, isFree?: boolean, radius = 15) {
    const where: any = { isActive: true, isAppropriateForSeniors: true, venueId: { not: null } };

    if (isFree !== undefined) {
      where.isFree = isFree;
    }

    if (date) {
      const { startUTC, endUTC, dayOfWeek } = getVancouverDayBounds(date);
      where.OR = [
        { startTime: { gte: startUTC, lte: endUTC } },
        { isRecurring: true, recurringDays: { has: dayOfWeek } },
      ];
    }

    const activities = await this.prisma.activity.findMany({
      where,
      include: {
        venue: true,
        _count: { select: { registrations: true } },
      },
      orderBy: { startTime: 'asc' },
    });

    // Filter family activities and add distance
    let results = activities
      .filter((a) => !isFamilyActivity(a.title, a.titleZh))
      .map((a) => {
        const result: any = { ...a, registrationCount: a._count.registrations };
        if (lat !== undefined && lng !== undefined && a.venue) {
          result.distance = Math.round(haversineKm(lat, lng, a.venue.latitude, a.venue.longitude) * 10) / 10;
          result.estimatedWalkMinutes = Math.round(result.distance * 12);
        }
        return result;
      });

    // Filter by radius
    if (lat !== undefined && lng !== undefined) {
      results = results.filter((r) => r.distance == null || r.distance <= radius);
    }

    // Group by venueId
    const venueMap = new Map<string, { venue: any; activities: any[]; distance?: number; estimatedWalkMinutes?: number }>();

    for (const activity of results) {
      if (!activity.venueId || !activity.venue) continue;
      if (!venueMap.has(activity.venueId)) {
        venueMap.set(activity.venueId, {
          venue: activity.venue,
          activities: [],
          distance: activity.distance,
          estimatedWalkMinutes: activity.estimatedWalkMinutes,
        });
      }
      venueMap.get(activity.venueId)!.activities.push(activity);
    }

    // Convert to array and sort by distance
    const groups = Array.from(venueMap.values());
    if (lat !== undefined && lng !== undefined) {
      groups.sort((a, b) => (a.distance ?? 999) - (b.distance ?? 999));
    }

    return groups;
  }

  // ============================
  // AI Recommendation with caching
  // ============================
  private recommendationCache: Map<string, { data: any[]; timestamp: number }> = new Map();
  private readonly CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes

  async getRecommended(token: string, lat?: number, lng?: number, language?: string) {
    const user = token
      ? await this.prisma.user.findUnique({ where: { id: token } })
      : null;

    const userLang = language || user?.language || 'zh';
    const userRegion = user?.region || '';

    // Fetch user's visit history for smart rotation
    const visitedVenueIds = new Set<string>();
    const recentCategories = new Set<string>();

    if (user) {
      const thirtyDaysAgo = new Date();
      thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

      const recentParticipations = await this.prisma.activityParticipation.findMany({
        where: { userId: user.id, joinedAt: { gte: thirtyDaysAgo } },
        select: { activityId: true },
      });

      if (recentParticipations.length > 0) {
        const activityIds = recentParticipations.map((p) => p.activityId);
        const participatedActivities = await this.prisma.activity.findMany({
          where: { id: { in: activityIds } },
          select: { id: true, venueId: true, category: true },
        });
        for (const a of participatedActivities) {
          if (a.venueId) visitedVenueIds.add(a.venueId);
          recentCategories.add(a.category);
        }
      }
    }

    // Cache key: location + language + 30-min bucket + day (for daily rotation) + user (for personalization)
    const timeBucket = Math.floor(Date.now() / this.CACHE_TTL_MS);
    const day = new Date().getDay();
    const locKey = lat && lng ? `${Math.round(lat * 100)}_${Math.round(lng * 100)}` : 'noLoc';
    const userSuffix = user ? `_u${user.id.slice(-6)}` : '';
    const cacheKey = `${locKey}_${userLang}_${userRegion}_${timeBucket}_d${day}${userSuffix}`;

    // Check cache
    const cached = this.recommendationCache.get(cacheKey);
    if (cached && Date.now() - cached.timestamp < this.CACHE_TTL_MS) {
      return cached.data;
    }

    // Get ALL active + senior-appropriate activities with venues
    const allActivities = await this.prisma.activity.findMany({
      where: { isActive: true, isAppropriateForSeniors: true },
      include: { venue: true },
    });

    // Filter out family/children activities
    let candidates = allActivities.filter(
      (a) => !isFamilyActivity(a.title, a.titleZh),
    );

    // Add distance if location available
    if (lat !== undefined && lng !== undefined) {
      candidates = candidates.map((a) => {
        const result: any = { ...a };
        const venueLat = a.venue?.latitude ?? a.customLatitude;
        const venueLng = a.venue?.longitude ?? a.customLongitude;
        if (venueLat && venueLng) {
          result.distance = Math.round(
            haversineKm(lat, lng, venueLat, venueLng) * 10,
          ) / 10;
          result.estimatedWalkMinutes = Math.round(result.distance * 12);
        }
        return result;
      });
      candidates = candidates.filter((a: any) => !a.distance || a.distance <= 25);
    }

    // Only keep truly senior-appropriate categories
    const seniorAppropriateCategories = [
      'tai_chi', 'fitness', 'dance', 'health', 'social',
      'arts', 'music', 'games', 'education', 'cooking', 'language',
    ];
    candidates = candidates.filter((a) => seniorAppropriateCategories.includes(a.category));

    // Pre-score for AI input (pick top 20 candidates for AI)
    const preScored = this.preScoreCandidates(candidates, lat, lng, userLang, visitedVenueIds, recentCategories);
    const top20 = preScored.slice(0, 20);

    // Try Qwen AI first, then DeepSeek fallback, then rule-based
    let aiResult = await this.callQwenRecommendation(top20, user, userLang);

    if (!aiResult || aiResult.length === 0) {
      console.log('[Recommend] Qwen unavailable, trying DeepSeek...');
      aiResult = await this.callDeepSeekRecommendation(top20, user, userLang);
    }

    let recommended: any[];

    if (aiResult && aiResult.length >= 3) {
      // AI returned valid recommendations — use them
      const aiActivities = aiResult
        .map((item) => {
          const activity = top20.find((a: any) => a.id === item.id);
          if (!activity) return null;
          return { ...activity, aiReason: item.reason };
        })
        .filter(Boolean);
      recommended = aiActivities.slice(0, 6);
      console.log(`[Recommend] AI returned ${recommended.length} recommendations`);
    } else {
      // Fallback to rule-based scoring
      console.log('[Recommend] AI unavailable, using rule-based fallback');
      recommended = this.ruleBasedRecommendation(preScored);
    }

    // Cache results
    this.recommendationCache.set(cacheKey, { data: recommended, timestamp: Date.now() });

    // Clean old cache entries
    for (const [key, val] of this.recommendationCache.entries()) {
      if (Date.now() - val.timestamp > this.CACHE_TTL_MS * 2) {
        this.recommendationCache.delete(key);
      }
    }

    return recommended;
  }

  private preScoreCandidates(
    candidates: any[],
    lat?: number,
    lng?: number,
    userLang?: string,
    visitedVenueIds?: Set<string>,
    recentCategories?: Set<string>,
  ): any[] {
    const month = getVancouverMonth();
    const hour = getVancouverHour();
    const isOutdoorSeason = month >= 2 && month <= 8;
    const seniorCategories = ['tai_chi', 'fitness', 'dance', 'health', 'social', 'arts', 'music', 'games', 'education', 'cooking', 'language'];

    // Time-of-day category preference
    const morningCategories = ['tai_chi', 'fitness', 'health'];
    const afternoonCategories = ['social', 'games', 'education', 'cooking'];
    const eveningCategories = ['arts', 'music', 'language'];

    // Day-of-week rotation: different category mixes per day for variety
    const dayOfWeek = new Date().getDay(); // 0=Sun ... 6=Sat
    const dayPriorityMap: Record<number, string[]> = {
      0: ['tai_chi', 'social', 'music'],       // Sunday — relaxed
      1: ['tai_chi', 'fitness', 'health'],     // Monday — active start
      2: ['fitness', 'arts', 'education'],     // Tuesday — creative
      3: ['dance', 'games', 'cooking'],        // Wednesday — fun
      4: ['health', 'language', 'tai_chi'],    // Thursday — mind & body
      5: ['social', 'music', 'fitness'],       // Friday — social
      6: ['arts', 'dance', 'health'],          // Saturday — culture
    };
    const dayPriority = dayPriorityMap[dayOfWeek] || [];

    const scored = candidates.map((a: any) => {
      let score = 0;
      const catIdx = seniorCategories.indexOf(a.category);
      if (catIdx >= 0) score += (seniorCategories.length - catIdx) * 3;
      if (a.distance != null) score += Math.max(0, 20 - a.distance);
      if (a.isFree) score += 5;
      const langs = (a.languages || []).map((l: string) => l.toLowerCase());
      if (langs.some((l: string) => ['chinese', 'mandarin', 'zh', 'cantonese', 'yue'].includes(l))) score += 8;
      if (isOutdoorSeason && ['tai_chi', 'fitness'].includes(a.category)) score += 10;
      if (!isOutdoorSeason && ['arts', 'music', 'games', 'social'].includes(a.category)) score += 10;
      if (a.venue?.googleRating && a.venue.googleRating >= 4) score += 5;

      // Time-of-day weighting
      if (hour >= 6 && hour < 12 && morningCategories.includes(a.category)) score += 8;
      if (hour >= 12 && hour < 18 && afternoonCategories.includes(a.category)) score += 8;
      if (hour >= 18 && hour < 23 && eveningCategories.includes(a.category)) score += 8;

      // Day-of-week rotation bonus
      if (dayPriority.includes(a.category)) score += 12;

      // Freshness: boost unseen venues (+15) or penalize visited ones (-8)
      if (visitedVenueIds && a.venueId) {
        if (!visitedVenueIds.has(a.venueId)) score += 15;
        else score -= 8;
      }

      // Freshness: small penalty for categories done recently (encourage variety)
      if (recentCategories && recentCategories.has(a.category)) score -= 5;

      return { ...a, _score: score };
    });
    scored.sort((a: any, b: any) => b._score - a._score);
    return scored;
  }

  private ruleBasedRecommendation(scored: any[]): any[] {
    const recommended: any[] = [];
    const categoryCounts: Record<string, number> = {};
    for (const item of scored) {
      if (recommended.length >= 6) break;
      const cat = item.category;
      if ((categoryCounts[cat] || 0) >= 2) continue;
      categoryCounts[cat] = (categoryCounts[cat] || 0) + 1;
      const { _score, ...clean } = item;
      recommended.push(clean);
    }
    return recommended;
  }

  private async callQwenRecommendation(
    candidates: any[],
    user: any,
    userLang: string,
  ): Promise<{ id: string; reason: string }[] | null> {
    const OLLAMA_URL = 'http://localhost:11434/api/generate';

    // Build weather-aware context (Vancouver timezone)
    const hour = getVancouverHour();
    const month = getVancouverMonth();
    const timeOfDay = hour < 12 ? '上午' : hour < 18 ? '下午' : '晚上';
    const monthName = new Intl.DateTimeFormat('zh-CN', { month: 'long', timeZone: 'America/Vancouver' }).format(new Date());
    const isOutdoorSeason = month >= 2 && month <= 8;

    const activityList = candidates
      .slice(0, 20)
      .map(
        (c: any, i: number) =>
          `${i + 1}. [${c.id}] ${c.titleZh || c.title} | 类型:${c.category} | 地点:${c.venue?.nameZh || c.venue?.name || '未知'} | ${c.isFree ? '免费' : `$${c.price || ''}`} | 距离:${c.distance ? c.distance + 'km' : '未知'}`,
      )
      .join('\n');

    const userInfo = user
      ? `用户地区:${user.region || '未设置'}, 语言偏好:${userLang}, 历史参与:有`
      : `新用户, 语言偏好:${userLang}`;

    const LANG_NAMES: Record<string, string> = {
      zh: '中文', en: '英文', yue: '粤语', pa: '旁遮普语',
      ko: '韩语', tl: '他加禄语', vi: '越南语', fa: '波斯语',
    };
    const reasonLang = LANG_NAMES[userLang] || '中文';

    const prompt = `你是CareGo老年活动推荐助手。只推荐真正适合55岁以上老人的活动。

当前：${monthName}，${timeOfDay}，${isOutdoorSeason ? '适合户外活动的季节' : '天冷，推荐室内活动'}
${userInfo}

适合老人的活动类型：太极/气功/瑜伽/散步/手工/绘画/健康讲座/图书馆/社区中心聚会
不适合老人的：IT培训/职业发展/儿童活动/剧烈运动

从以下活动中选出最适合老人的6个：
${activityList}

返回格式（每行一个，用|分隔，理由用${reasonLang}写）：
ID|一句话推荐理由

只返回6行，不要其他文字：`;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);

    try {
      const res = await fetch(OLLAMA_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'qwen2.5:14b',
          prompt,
          stream: false,
          options: { temperature: 0.3, num_predict: 512 },
        }),
        signal: controller.signal,
      });
      clearTimeout(timeout);

      if (!res.ok) return null;
      const data = await res.json();
      const response = data.response || '';

      return this.parseAiRecommendationResponse(response);
    } catch (err) {
      clearTimeout(timeout);
      console.log('[Recommend] Qwen error:', (err as Error).message);
      return null;
    }
  }

  private async callDeepSeekRecommendation(
    candidates: any[],
    user: any,
    userLang: string,
  ): Promise<{ id: string; reason: string }[] | null> {
    const DEEPSEEK_KEY = process.env.DEEPSEEK_API_KEY;
    if (!DEEPSEEK_KEY) return null;

    const DEEPSEEK_URL = process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com';
    const month = getVancouverMonth();
    const isOutdoorSeason = month >= 2 && month <= 8;

    const LANG_NAMES: Record<string, string> = {
      zh: '中文', en: '英文', yue: '粤语', pa: '旁遮普语',
      ko: '韩语', tl: '他加禄语', vi: '越南语', fa: '波斯语',
    };
    const reasonLang = LANG_NAMES[userLang] || '中文';

    const activityList = candidates
      .slice(0, 20)
      .map(
        (c: any, i: number) =>
          `${i + 1}. [${c.id}] ${c.titleZh || c.title} (${c.category}, ${c.isFree ? '免费' : `$${c.price}`})`,
      )
      .join('\n');

    const userInfo = user
      ? `用户地区:${user.region || '未设置'}, 语言:${userLang}`
      : `新用户, 语言:${userLang}`;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20000);

    try {
      const res = await fetch(`${DEEPSEEK_URL}/v1/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${DEEPSEEK_KEY}`,
        },
        body: JSON.stringify({
          model: 'deepseek-chat',
          messages: [
            {
              role: 'system',
              content: `你是老年活动推荐助手。只推荐适合55岁以上老人的活动：太极/气功/瑜伽/散步/手工/绘画/健康讲座/图书馆/社区中心。每个推荐附一句理由，用${reasonLang}写。`,
            },
            {
              role: 'user',
              content: `${isOutdoorSeason ? '适合户外' : '天冷推荐室内'}。${userInfo}\n\n从以下选6个最适合老人的，格式：ID|理由\n${activityList}`,
            },
          ],
          temperature: 0.3,
          max_tokens: 512,
        }),
        signal: controller.signal,
      });
      clearTimeout(timeout);

      if (!res.ok) return null;
      const data = await res.json();
      const response = data.choices?.[0]?.message?.content || '';

      return this.parseAiRecommendationResponse(response);
    } catch (err) {
      clearTimeout(timeout);
      console.log('[Recommend] DeepSeek error:', (err as Error).message);
      return null;
    }
  }

  private parseAiRecommendationResponse(response: string): { id: string; reason: string }[] {
    const results: { id: string; reason: string }[] = [];
    const lines = response.split('\n').filter((l: string) => l.trim());

    for (const line of lines) {
      // Try ID|reason format
      const pipeMatch = line.match(/([a-z0-9]{20,})\s*\|\s*(.+)/);
      if (pipeMatch) {
        results.push({ id: pipeMatch[1], reason: pipeMatch[2].trim() });
        continue;
      }
      // Try just ID extraction
      const idMatch = line.match(/([a-z0-9]{20,})/);
      if (idMatch) {
        const reason = line.replace(idMatch[0], '').replace(/^[\s|:.]+/, '').trim();
        results.push({ id: idMatch[1], reason: reason || '推荐活动' });
      }
    }

    return results.slice(0, 6);
  }

  async joinActivity(activityId: string, token: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: token },
    });
    if (!user) {
      throw new BadRequestException('用户不存在');
    }

    // Check if activity exists
    const activity = await this.prisma.activity.findUnique({
      where: { id: activityId },
    });
    if (!activity) {
      throw new NotFoundException('Activity not found');
    }

    // Check if already joined today for same activity
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const todayEnd = new Date();
    todayEnd.setHours(23, 59, 59, 999);

    const existing = await this.prisma.activityParticipation.findFirst({
      where: {
        userId: user.id,
        activityId,
        joinedAt: { gte: todayStart, lte: todayEnd },
      },
    });

    if (existing) {
      return { alreadyJoined: true };
    }

    const pointsEarned = 10;

    const [, updatedUser] = await this.prisma.$transaction([
      this.prisma.activityParticipation.create({
        data: {
          userId: user.id,
          activityId,
          points: pointsEarned,
        },
      }),
      this.prisma.user.update({
        where: { id: user.id },
        data: {
          points: user.points + pointsEarned,
        },
      }),
    ]);

    return {
      joined: true,
      pointsEarned,
      totalPoints: updatedUser.points,
    };
  }

  async getMyStats(token: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: token },
    });
    if (!user) {
      throw new BadRequestException('用户不存在');
    }

    // Get start of current month in Vancouver timezone
    const monthStart = getVancouverMonthStart();

    // Count monthly participations
    const monthlyParticipations =
      await this.prisma.activityParticipation.findMany({
        where: {
          userId: user.id,
          joinedAt: { gte: monthStart },
        },
      });

    const monthlyActivities = monthlyParticipations.length;
    // Estimated distance: participations * 2.5km average
    const monthlyDistance =
      Math.round(monthlyActivities * 2.5 * 10) / 10;

    // Monthly checkins
    const monthlyCheckins = await this.prisma.checkin.count({
      where: {
        userId: user.id,
        date: { gte: monthStart },
      },
    });

    // Recent 10 participations with activity title
    const recentParticipations =
      await this.prisma.activityParticipation.findMany({
        where: { userId: user.id },
        orderBy: { joinedAt: 'desc' },
        take: 10,
      });

    // Fetch activity titles for recent participations
    const activityIds = recentParticipations.map((p) => p.activityId);
    const activities = await this.prisma.activity.findMany({
      where: { id: { in: activityIds } },
      select: { id: true, title: true, titleZh: true },
    });
    const activityMap = new Map(activities.map((a) => [a.id, a]));

    const recentActivities = recentParticipations.map((p) => {
      const act = activityMap.get(p.activityId);
      return {
        activityId: p.activityId,
        title: act?.titleZh || act?.title || '',
        joinedAt: p.joinedAt.toISOString().split('T')[0],
      };
    });

    return {
      monthlyActivities,
      monthlyDistance,
      monthlyCheckins,
      totalPoints: user.points,
      recentActivities,
    };
  }

  async getTransitDirections(activityId: string, fromLat: number, fromLng: number) {
    const activity = await this.prisma.activity.findUnique({
      where: { id: activityId },
      include: { venue: true },
    });

    if (!activity) {
      return null;
    }

    const toLat = activity.venue?.latitude ?? activity.customLatitude;
    const toLng = activity.venue?.longitude ?? activity.customLongitude;

    if (!toLat || !toLng) {
      return null;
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

          // Overall route polyline
          const polyline = route.overview_polyline?.points || '';
          const startLat = leg.start_location?.lat;
          const startLng = leg.start_location?.lng;
          const endLat = leg.end_location?.lat;
          const endLng = leg.end_location?.lng;
          const durationSec = leg.duration?.value || 0;

          if (mode === 'walking') {
            results.walking = {
              duration: `${durationMin}分钟`,
              distance: `${distanceKm}公里`,
              durationSec,
              polyline,
              startLat, startLng, endLat, endLng,
              steps,
            };
          } else if (mode === 'transit') {
            const lines: any[] = [];
            const transitStops: any[] = [];
            for (const step of leg.steps) {
              if (step.transit_details) {
                const td = step.transit_details;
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
              startLat, startLng, endLat, endLng,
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
              startLat, startLng, endLat, endLng,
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
