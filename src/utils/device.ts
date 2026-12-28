export function deriveDeviceName(userAgent: string | undefined): string {
  if (!userAgent || userAgent.trim() === '') {
    return 'Unknown Device';
  }

  const ua = userAgent.toLowerCase();

  let browser = 'Unknown Browser';
  if (ua.includes('edg/')) browser = 'Edge';
  else if (ua.includes('opr/') || ua.includes('opera')) browser = 'Opera';
  else if (ua.includes('chrome/')) browser = 'Chrome';
  else if (ua.includes('firefox/')) browser = 'Firefox';
  else if (ua.includes('safari/') && !ua.includes('chrome/')) browser = 'Safari';
  else if (ua.includes('postman')) browser = 'Postman';
  else if (ua.includes('curl/')) browser = 'curl';
  else if (ua.includes('supertest')) browser = 'Automated Client';

  let os = '';
  if (ua.includes('windows')) os = 'Windows';
  else if (ua.includes('mac os x') || ua.includes('macintosh')) os = 'macOS';
  else if (ua.includes('android')) os = 'Android';
  else if (ua.includes('iphone') || ua.includes('ipad')) os = 'iOS';
  else if (ua.includes('linux')) os = 'Linux';

  if (os) {
    return `${browser} on ${os}`;
  }
  return browser;
}

export function extractClientIp(ip: string | undefined): string | null {
  if (!ip) return null;
  const trimmed = ip.trim();
  if (!trimmed) return null;
  // Normalize IPv4-mapped IPv6 addresses (::ffff:127.0.0.1 -> 127.0.0.1)
  if (trimmed.startsWith('::ffff:')) {
    return trimmed.slice(7);
  }
  return trimmed.slice(0, 64);
}

export function extractUserAgent(userAgent: string | undefined): string | null {
  if (!userAgent) return null;
  const trimmed = userAgent.trim();
  return trimmed ? trimmed.slice(0, 512) : null;
}
