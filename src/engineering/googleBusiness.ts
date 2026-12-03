export interface GbpFinderLinks {
  gbpManagerUrl: string;
  googleSearchUrl: string;
  googleMapsSearchUrl: string;
  createProfileUrl: string;
  directProfileUrl: string | null;
}

export interface GbpProfileMetadata {
  category: string;
  phone: string;
  website: string;
  profileUrl: string;
  locationResourceName: string;
  source: 'oauth-api' | 'google-search' | 'manual-link';
}

export interface GbpDiscoveredLocation {
  accountName: string;
  accountDisplayName: string;
  locationName: string;
  title: string;
  category: string;
  address: string;
  phone: string;
  website: string;
  mapsUri: string;
  newReviewUri: string;
}

export function sanitizeExternalHttpsUrl(raw?: string | null): string | null {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return null;
  const candidate =
    trimmed.startsWith('http://') || trimmed.startsWith('https://')
      ? trimmed
      : `https://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function buildGoogleBusinessFinderLinks(
  businessName: string,
  city = '',
  profileUrl?: string
): GbpFinderLinks {
  const cleanName = businessName.trim();
  const cleanCity = city.trim();
  const combinedQuery = [cleanName, cleanCity].filter(Boolean).join(' ').trim();
  const encodedSearch = encodeURIComponent(
    combinedQuery ? `${combinedQuery} Google Business Profile` : 'my business on Google'
  );
  const encodedMaps = encodeURIComponent(combinedQuery || 'civil engineering consultancy');

  return {
    gbpManagerUrl: 'https://business.google.com/locations',
    googleSearchUrl: `https://www.google.com/search?q=${encodedSearch}`,
    googleMapsSearchUrl: `https://www.google.com/maps/search/?api=1&query=${encodedMaps}`,
    createProfileUrl: 'https://business.google.com/create',
    directProfileUrl: sanitizeExternalHttpsUrl(profileUrl),
  };
}

export function parseGoogleBusinessUrl(rawUrl: string): {
  valid: boolean;
  normalizedUrl: string;
  extractedName: string;
  placeId: string;
  cid: string;
} {
  const safeUrl = sanitizeExternalHttpsUrl(rawUrl);
  if (!safeUrl) {
    return {
      valid: false,
      normalizedUrl: '',
      extractedName: '',
      placeId: '',
      cid: '',
    };
  }

  try {
    const u = new URL(safeUrl);
    const placeId = u.searchParams.get('query_place_id') || u.searchParams.get('place_id') || '';
    const cid = u.searchParams.get('cid') || '';
    let extractedName = u.searchParams.get('q') || u.searchParams.get('query') || '';

    if (!extractedName) {
      const placeMatch = u.pathname.match(/\/maps\/place\/([^/]+)/i);
      if (placeMatch?.[1]) {
        extractedName = decodeURIComponent(placeMatch[1].replace(/\+/g, ' '));
      }
    }

    return {
      valid: true,
      normalizedUrl: u.toString(),
      extractedName: extractedName.trim(),
      placeId: placeId.trim(),
      cid: cid.trim(),
    };
  } catch {
    return {
      valid: false,
      normalizedUrl: '',
      extractedName: '',
      placeId: '',
      cid: '',
    };
  }
}

export function buildGbpProfileRefNo(businessName: string, index = 1): string {
  const slug = businessName
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24);
  const suffix = String(index).padStart(2, '0');
  return `GBP-LOC-${slug || 'PROFILE'}-${suffix}`.slice(0, 48);
}

export function formatGbpProfileNotes(meta: Partial<GbpProfileMetadata>): string {
  const parts: string[] = [];
  if (meta.category?.trim()) parts.push(`Category: ${meta.category.trim()}`);
  if (meta.phone?.trim()) parts.push(`Phone: ${meta.phone.trim()}`);
  const safeSite = sanitizeExternalHttpsUrl(meta.website);
  if (safeSite) parts.push(`Web: ${safeSite}`);
  const safeProfile = sanitizeExternalHttpsUrl(meta.profileUrl);
  if (safeProfile) parts.push(`GBP: ${safeProfile}`);
  if (meta.locationResourceName?.trim()) parts.push(`LocID: ${meta.locationResourceName.trim()}`);
  if (meta.source) parts.push(`Source: ${meta.source}`);
  return parts.join(' | ').slice(0, 500);
}

export function parseGbpProfileNotes(notes: string): GbpProfileMetadata {
  const result: GbpProfileMetadata = {
    category: '',
    phone: '',
    website: '',
    profileUrl: '',
    locationResourceName: '',
    source: 'manual-link',
  };
  if (!notes) return result;
  for (const segment of notes.split('|')) {
    const trimmed = segment.trim();
    const colonIdx = trimmed.indexOf(':');
    if (colonIdx <= 0) continue;
    const key = trimmed.slice(0, colonIdx).trim().toLowerCase();
    const val = trimmed.slice(colonIdx + 1).trim();
    if (key === 'category') result.category = val;
    else if (key === 'phone') result.phone = val;
    else if (key === 'web') result.website = val;
    else if (key === 'gbp') result.profileUrl = val;
    else if (key === 'locid') result.locationResourceName = val;
    else if (key === 'source' && (val === 'oauth-api' || val === 'google-search' || val === 'manual-link')) {
      result.source = val;
    }
  }
  return result;
}

export function normalizeDiscoveredLocations(
  accounts: Array<{ name?: string; accountName?: string }>,
  locationsByAccount: Record<
    string,
    Array<{
      name?: string;
      title?: string;
      websiteUri?: string;
      phoneNumbers?: { primaryPhone?: string };
      categories?: { primaryCategory?: { displayName?: string } };
      storefrontAddress?: {
        addressLines?: string[];
        locality?: string;
        administrativeArea?: string;
        regionCode?: string;
      };
      metadata?: {
        mapsUri?: string;
        newReviewUri?: string;
      };
    }>
  >
): GbpDiscoveredLocation[] {
  const out: GbpDiscoveredLocation[] = [];
  for (const acc of accounts) {
    const accountName = String(acc.name ?? '').trim();
    if (!accountName) continue;
    const accountDisplayName = String(acc.accountName || accountName).trim();
    const locs = locationsByAccount[accountName] ?? [];
    for (const loc of locs) {
      const addrParts = [
        ...(loc.storefrontAddress?.addressLines ?? []),
        loc.storefrontAddress?.locality,
        loc.storefrontAddress?.administrativeArea,
        loc.storefrontAddress?.regionCode,
      ]
        .map((s) => (s ?? '').trim())
        .filter(Boolean);

      out.push({
        accountName,
        accountDisplayName,
        locationName: String(loc.name ?? '').trim(),
        title: String(loc.title || 'Unnamed Business Location').trim(),
        category: String(loc.categories?.primaryCategory?.displayName ?? '').trim(),
        address: addrParts.join(', '),
        phone: String(loc.phoneNumbers?.primaryPhone ?? '').trim(),
        website: String(loc.websiteUri ?? '').trim(),
        mapsUri: String(loc.metadata?.mapsUri ?? '').trim(),
        newReviewUri: String(loc.metadata?.newReviewUri ?? '').trim(),
      });
    }
  }
  return out;
}
