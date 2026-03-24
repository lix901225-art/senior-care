/**
 * Match unlinked activities to existing venues based on title/source keywords.
 */
import { config } from 'dotenv';
config();
import { PrismaClient, Region } from '@prisma/client';

const prisma = new PrismaClient();

// Map source to default region
const SOURCE_REGION: Record<string, Region> = {
  'Surrey Parks & Recreation': 'SURREY',
  'City of Vancouver Recreation': 'VANCOUVER',
  'City of New Westminster': 'NEW_WESTMINSTER',
  'SUCCESS BC': 'VANCOUVER',
  'North Vancouver Recreation Commission': 'NORTH_VANCOUVER',
  'North Vancouver City Library (HTML)': 'NORTH_VANCOUVER',
  'Richmond Public Library': 'RICHMOND',
  'Vancouver Public Library': 'VANCOUVER',
};

async function main() {
  const unlinked = await prisma.activity.findMany({
    where: { isActive: true, venueId: null },
    select: { id: true, title: true, sourceName: true, description: true },
  });

  console.log(`Found ${unlinked.length} activities without venue`);
  let matched = 0;

  for (const act of unlinked) {
    const region = SOURCE_REGION[act.sourceName] || 'OTHER';
    const text = (act.title + ' ' + (act.description || '')).toLowerCase();

    // Try to find a venue in the same region
    // Look for venue name keywords in the activity title/description
    let venue = null;

    // Try exact venue name match from title
    const venues = await prisma.activityVenue.findMany({
      where: { region },
      select: { id: true, name: true },
    });

    for (const v of venues) {
      const vName = v.name.toLowerCase();
      // Check if venue name (or significant part) appears in the activity text
      const words = vName.split(/[\s,]+/).filter(w => w.length > 3);
      const significantMatch = words.filter(w => text.includes(w)).length;
      if (significantMatch >= 2 || text.includes(vName)) {
        venue = v;
        break;
      }
    }

    // If no match, assign to a generic/main venue for that region
    if (!venue) {
      // Find the venue with the most activities in this region (most likely "main" venue)
      const mainVenue = await prisma.activityVenue.findFirst({
        where: { region },
        orderBy: { completenessScore: 'desc' },
      });
      if (mainVenue) venue = mainVenue;
    }

    if (venue) {
      await prisma.activity.update({
        where: { id: act.id },
        data: { venueId: venue.id },
      });
      matched++;
    }
  }

  console.log(`Matched ${matched}/${unlinked.length} activities to venues`);

  // Verify
  const stillUnlinked = await prisma.activity.count({ where: { isActive: true, venueId: null } });
  console.log(`Still unlinked: ${stillUnlinked}`);

  // Region distribution after fix
  const regions: any[] = await prisma.$queryRaw`
    SELECT COALESCE(v.region::text, 'NO_VENUE') as region, COUNT(a.id)::int as c
    FROM activities a LEFT JOIN activity_venues v ON a.venue_id = v.id
    WHERE a.is_active = true GROUP BY v.region ORDER BY c DESC`;
  console.log('\nActivity distribution by region:');
  for (const r of regions) console.log(`  ${r.region}: ${r.c}`);

  await prisma.$disconnect();
}

main().catch(console.error);
