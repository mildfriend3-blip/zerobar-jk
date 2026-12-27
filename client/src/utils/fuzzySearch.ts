import type { HospitalRecord, PoiRecord, StreetRecord, TransitStopRecord } from '../types';

export interface SearchCandidate {
  id: string;
  kind: 'street' | 'poi' | 'hospital' | 'transit_stop';
  name: string;
  name_hi?: string | null;
  category: string;
  subtitle: string;
  lat: number;
  lng: number;
  source: string;
  verification_status?: string;
}

const JAMMU_SYNONYMS: Array<[RegExp, string]> = [
  [/\bvikram\b/g, 'bikram'],
  [/\bbikram\b/g, 'bikram'],
  [/\bvaishno\b/g, 'katra'],
  [/\btawi\b/g, 'jammu tawi'],
  [/\bgandhinagar\b/g, 'gandhi nagar'],
  [/\bbazar\b/g, 'bazaar'],
  [/\bchanni\b/g, 'channi himmat'],
  [/\bgovt\b/g, 'government'],
  [/\bhosp\b/g, 'hospital'],
];

function normalizeQuery(text: string): string {
  let s = text.toLowerCase().trim();
  for (const [pattern, rep] of JAMMU_SYNONYMS) {
    s = s.replace(pattern, rep);
  }
  return s.replace(/\s+/g, ' ');
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let curr = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      const next = Math.min(prev[j] + 1, curr + 1, prev[j - 1] + cost);
      prev[j - 1] = curr;
      curr = next;
    }
    prev[b.length] = curr;
  }
  return prev[b.length];
}

export function buildSearchCandidates(params: {
  streets: StreetRecord[];
  pois: PoiRecord[];
  hospitals: HospitalRecord[];
  transitStops: TransitStopRecord[];
}): SearchCandidate[] {
  const seen = new Set<string>();
  const out: SearchCandidate[] = [];

  for (const s of params.streets) {
    out.push({
      id: s.id,
      kind: 'street',
      name: s.name,
      name_hi: s.name_hi,
      category: s.road_category,
      subtitle: `Street (${s.road_category.replace(/_/g, ' ')})`,
      lat: s.latitude,
      lng: s.longitude,
      source: s.source,
    });
  }

  for (const h of params.hospitals) {
    seen.add(h.id);
    out.push({
      id: h.id,
      kind: 'hospital',
      name: h.hospital_name,
      name_hi: h.hospital_name_hi,
      category: h.hospital_type,
      subtitle: h.address || h.hospital_type.replace(/_/g, ' '),
      lat: h.latitude,
      lng: h.longitude,
      source: h.source,
      verification_status: h.verification_status,
    });
  }

  for (const t of params.transitStops) {
    seen.add(t.id);
    out.push({
      id: t.id,
      kind: 'transit_stop',
      name: t.stop_name,
      name_hi: t.hindi_name,
      category: t.stop_category,
      subtitle: t.nearby_landmarks || t.stop_category.replace(/_/g, ' '),
      lat: t.latitude,
      lng: t.longitude,
      source: t.source,
      verification_status: t.verification_status,
    });
  }

  for (const p of params.pois) {
    if (seen.has(p.id)) continue;
    out.push({
      id: p.id,
      kind: 'poi',
      name: p.name,
      name_hi: p.name_hi,
      category: p.subcategory || p.category,
      subtitle: p.address || (p.subcategory || p.category).replace(/_/g, ' '),
      lat: p.latitude,
      lng: p.longitude,
      source: p.source,
      verification_status: p.verification_status,
    });
  }

  return out;
}

export function fuzzySearchOffline(
  candidates: SearchCandidate[],
  rawQuery: string,
  limit = 20
): SearchCandidate[] {
  const qNorm = normalizeQuery(rawQuery);
  if (!qNorm) return [];
  const tokens = qNorm.split(' ').filter(Boolean);

  const scored: Array<{ item: SearchCandidate; score: number }> = [];

  for (const item of candidates) {
    const hay = normalizeQuery(
      `${item.name} ${item.name_hi || ''} ${item.category.replace(/_/g, ' ')} ${item.subtitle}`
    );
    const nameNorm = normalizeQuery(item.name);

    let score = 0;
    if (nameNorm === qNorm) score += 120;
    else if (nameNorm.startsWith(qNorm)) score += 90;
    else if (hay.includes(qNorm)) score += 70;
    else {
      // Token + fuzzy matching for typos
      let matchedTokens = 0;
      const words = nameNorm.split(' ');
      for (const tok of tokens) {
        if (hay.includes(tok)) {
          matchedTokens += 1;
          score += 25;
        } else if (tok.length >= 4) {
          const bestWordDist = words.reduce(
            (minD, w) => Math.min(minD, levenshtein(tok, w.slice(0, tok.length + 2))),
            99
          );
          if (bestWordDist <= 2) {
            matchedTokens += 0.8;
            score += 18 - bestWordDist * 4;
          }
        }
      }
      if (matchedTokens === 0) continue;
    }

    if (item.kind === 'street') score += 4;
    if (item.kind === 'hospital' || item.kind === 'transit_stop') score += 3;

    scored.push({ item, score });
  }

  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((s) => s.item);
}
