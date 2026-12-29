import net from 'node:net';

const EARTH_RADIUS_METERS = 6371008.8;

export function isValidLatitude(value: number): boolean {
  return typeof value === 'number' && Number.isFinite(value) && value >= -90 && value <= 90;
}

export function isValidLongitude(value: number): boolean {
  return typeof value === 'number' && Number.isFinite(value) && value >= -180 && value <= 180;
}

function toRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

/**
 * Computes great-circle distance in metres between two WGS-84 coordinates using Haversine formula.
 * Rounded to 2 decimal places (centimetre precision).
 */
export function calculateHaversineDistanceMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const phi1 = toRadians(lat1);
  const phi2 = toRadians(lat2);
  const deltaPhi = toRadians(lat2 - lat1);
  const deltaLambda = toRadians(lon2 - lon1);

  const sinHalfPhi = Math.sin(deltaPhi / 2);
  const sinHalfLambda = Math.sin(deltaLambda / 2);
  const a =
    sinHalfPhi * sinHalfPhi +
    Math.cos(phi1) * Math.cos(phi2) * sinHalfLambda * sinHalfLambda;
  const clamped = Math.min(1, Math.max(0, a));
  const c = 2 * Math.atan2(Math.sqrt(clamped), Math.sqrt(1 - clamped));
  return Math.round(EARTH_RADIUS_METERS * c * 100) / 100;
}

export interface GeofenceCheckLocation {
  id: string;
  locationName: string;
  latitude: number;
  longitude: number;
  allowedRadiusMeters: number;
}

export interface GeofenceEvaluationResult {
  passed: boolean;
  matchedLocationId: string | null;
  matchedLocationName: string | null;
  nearestDistanceMeters: number | null;
  allowedRadiusMeters: number | null;
}

/**
 * Evaluates coordinates against multiple approved branch office locations.
 * Applies conservative accuracy allowance capped so noisy GPS cannot spoof huge radii.
 */
export function evaluateGeofence(
  lat: number,
  lon: number,
  accuracyMeters: number,
  locations: GeofenceCheckLocation[],
): GeofenceEvaluationResult {
  if (locations.length === 0) {
    return {
      passed: false,
      matchedLocationId: null,
      matchedLocationName: null,
      nearestDistanceMeters: null,
      allowedRadiusMeters: null,
    };
  }

  let best: { loc: GeofenceCheckLocation; distance: number; within: boolean } | null = null;

  for (const loc of locations) {
    const distance = calculateHaversineDistanceMeters(lat, lon, loc.latitude, loc.longitude);
    // Strict geofence: reported point must be within radius; we never expand beyond radius
    // more than zero so poor accuracy cannot weaken geofence boundaries.
    const within = distance <= loc.allowedRadiusMeters;
    void accuracyMeters;
    if (
      !best ||
      (within && !best.within) ||
      (within === best.within && distance < best.distance)
    ) {
      best = { loc, distance, within };
    }
  }

  if (!best) {
    return {
      passed: false,
      matchedLocationId: null,
      matchedLocationName: null,
      nearestDistanceMeters: null,
      allowedRadiusMeters: null,
    };
  }

  return {
    passed: best.within,
    matchedLocationId: best.within ? best.loc.id : null,
    matchedLocationName: best.within ? best.loc.locationName : null,
    nearestDistanceMeters: best.distance,
    allowedRadiusMeters: best.loc.allowedRadiusMeters,
  };
}

// ==============================================================================
// IPv4 / IPv6 & CIDR Matching (pure Node.js, zero dependencies)
// ==============================================================================

function normalizeIp(raw: string): string {
  let ip = raw.trim();
  // Strip IPv6 zone ID if present
  const zoneIdx = ip.indexOf('%');
  if (zoneIdx !== -1) {
    ip = ip.slice(0, zoneIdx);
  }
  // Convert IPv4-mapped IPv6 (::ffff:192.168.1.1 -> 192.168.1.1)
  if (ip.toLowerCase().startsWith('::ffff:')) {
    const tail = ip.slice(7);
    if (net.isIPv4(tail)) {
      return tail;
    }
  }
  return ip;
}

function parseIpv4ToBigInt(ip: string): bigint {
  const parts = ip.split('.').map((p) => Number.parseInt(p, 10));
  return (
    (BigInt(parts[0]!) << 24n) |
    (BigInt(parts[1]!) << 16n) |
    (BigInt(parts[2]!) << 8n) |
    BigInt(parts[3]!)
  );
}

function expandIpv6Groups(ip: string): number[] | null {
  const lower = ip.toLowerCase();
  // Handle embedded IPv4 tail in IPv6 (e.g. 2001:db8::192.0.2.1)
  let work = lower;
  const lastColon = work.lastIndexOf(':');
  let embeddedIpv4Groups: number[] | null = null;
  if (lastColon !== -1 && work.slice(lastColon + 1).includes('.')) {
    const v4 = work.slice(lastColon + 1);
    if (!net.isIPv4(v4)) return null;
    const nums = v4.split('.').map((p) => Number.parseInt(p, 10));
    embeddedIpv4Groups = [(nums[0]! << 8) | nums[1]!, (nums[2]! << 8) | nums[3]!];
    work = `${work.slice(0, lastColon)}:0:0`;
  }

  const halves = work.split('::');
  if (halves.length > 2) return null;

  const parsePart = (part: string): number[] | null => {
    if (!part) return [];
    const tokens = part.split(':');
    const out: number[] = [];
    for (const t of tokens) {
      if (!/^[0-9a-f]{1,4}$/.test(t)) return null;
      out.push(Number.parseInt(t, 16));
    }
    return out;
  };

  let groups: number[] | null;
  if (halves.length === 2) {
    const left = parsePart(halves[0]!);
    const right = parsePart(halves[1]!);
    if (!left || !right) return null;
    const missing = 8 - left.length - right.length;
    if (missing < 1) return null;
    groups = [...left, ...Array<number>(missing).fill(0), ...right];
  } else {
    groups = parsePart(work);
    if (!groups || groups.length !== 8) return null;
  }

  if (embeddedIpv4Groups) {
    groups[6] = embeddedIpv4Groups[0]!;
    groups[7] = embeddedIpv4Groups[1]!;
  }
  return groups;
}

function parseIpv6ToBigInt(ip: string): bigint | null {
  const groups = expandIpv6Groups(ip);
  if (!groups) return null;
  let result = 0n;
  for (const g of groups) {
    result = (result << 16n) | BigInt(g);
  }
  return result;
}

export function isValidCidrOrIp(input: string): boolean {
  const trimmed = input.trim();
  if (!trimmed) return false;
  const slashParts = trimmed.split('/');
  if (slashParts.length > 2) return false;

  const ip = normalizeIp(slashParts[0]!);
  const family = net.isIP(ip);
  if (family === 0) return false;

  if (slashParts.length === 1) return true;

  const prefixRaw = slashParts[1]!;
  if (!/^\d+$/.test(prefixRaw)) return false;
  const prefix = Number.parseInt(prefixRaw, 10);
  const maxPrefix = family === 4 ? 32 : 128;
  return prefix >= 0 && prefix <= maxPrefix;
}

export function isIpInCidrOrEqual(rawClientIp: string, rawRule: string): boolean {
  const clientIp = normalizeIp(rawClientIp);
  const clientFamily = net.isIP(clientIp);
  if (clientFamily === 0) return false;

  const ruleTrimmed = rawRule.trim();
  const slashParts = ruleTrimmed.split('/');
  if (slashParts.length > 2) return false;

  const ruleIp = normalizeIp(slashParts[0]!);
  const ruleFamily = net.isIP(ruleIp);
  if (ruleFamily === 0 || ruleFamily !== clientFamily) return false;

  const bits = ruleFamily === 4 ? 32 : 128;
  const prefix =
    slashParts.length === 2 ? Number.parseInt(slashParts[1]!, 10) : bits;
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > bits) return false;

  if (ruleFamily === 4) {
    const clientVal = parseIpv4ToBigInt(clientIp);
    const ruleVal = parseIpv4ToBigInt(ruleIp);
    if (prefix === 0) return true;
    const shift = BigInt(32 - prefix);
    return (clientVal >> shift) === (ruleVal >> shift);
  }

  const clientVal = parseIpv6ToBigInt(clientIp);
  const ruleVal = parseIpv6ToBigInt(ruleIp);
  if (clientVal === null || ruleVal === null) return false;
  if (prefix === 0) return true;
  const shift = BigInt(128 - prefix);
  return (clientVal >> shift) === (ruleVal >> shift);
}

export interface NetworkEvaluationResult {
  passed: boolean;
  matchedLabel: string | null;
}

export function evaluateOfficeNetworks(
  clientIp: string | null,
  networks: Array<{ label: string; cidrOrIp: string; isActive: boolean }>,
): NetworkEvaluationResult {
  if (!clientIp) {
    return { passed: false, matchedLabel: null };
  }
  const active = networks.filter((n) => n.isActive);
  if (active.length === 0) {
    return { passed: false, matchedLabel: null };
  }
  for (const netRule of active) {
    if (isIpInCidrOrEqual(clientIp, netRule.cidrOrIp)) {
      return { passed: true, matchedLabel: netRule.label };
    }
  }
  return { passed: false, matchedLabel: null };
}
