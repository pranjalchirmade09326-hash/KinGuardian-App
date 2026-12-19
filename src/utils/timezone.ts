export function formatTimeWithZone(date: Date, timeZone: string): string {
  return date.toLocaleTimeString('en-US', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hour12: true
  });
}

export function getTimezoneForLocation(city?: string, country?: string): string {
  const loc = `${city || ''} ${country || ''}`.toLowerCase();
  if (loc.includes('london') || loc.includes('united kingdom') || loc.includes('uk')) {
    return 'Europe/London';
  }
  if (
    loc.includes('dubai') ||
    loc.includes('uae') ||
    loc.includes('abu dhabi') ||
    loc.includes('united arab emirates') ||
    loc.includes('sharjah')
  ) {
    return 'Asia/Dubai';
  }
  if (loc.includes('singapore')) {
    return 'Asia/Singapore';
  }
  if (
    loc.includes('seattle') ||
    loc.includes('san francisco') ||
    loc.includes('los angeles') ||
    loc.includes('california')
  ) {
    return 'America/Los_Angeles';
  }
  if (
    loc.includes('chicago') ||
    loc.includes('dallas') ||
    loc.includes('houston') ||
    loc.includes('texas')
  ) {
    return 'America/Chicago';
  }
  if (
    loc.includes('new york') ||
    loc.includes('boston') ||
    loc.includes('toronto') ||
    loc.includes('canada') ||
    loc.includes('usa') ||
    loc.includes('united states')
  ) {
    return 'America/New_York';
  }
  if (loc.includes('sydney') || loc.includes('melbourne') || loc.includes('australia')) {
    return 'Australia/Sydney';
  }
  if (
    loc.includes('india') ||
    loc.includes('chennai') ||
    loc.includes('mumbai') ||
    loc.includes('delhi') ||
    loc.includes('bangalore') ||
    loc.includes('bengaluru') ||
    loc.includes('pune') ||
    loc.includes('hyderabad') ||
    loc.includes('kolkata')
  ) {
    return 'Asia/Kolkata';
  }
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata';
  } catch {
    return 'Asia/Kolkata';
  }
}

export function formatLiveClock(date: Date, timeZone: string): string {
  try {
    const timeStr = date.toLocaleTimeString('en-US', {
      timeZone,
      hour: 'numeric',
      minute: '2-digit',
      second: '2-digit',
      hour12: true
    });
    if (timeZone === 'Asia/Kolkata') {
      return `${timeStr} IST`;
    }
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      timeZoneName: 'short'
    }).formatToParts(date);
    const tzAbbr = parts.find((p) => p.type === 'timeZoneName')?.value || '';
    return tzAbbr ? `${timeStr} ${tzAbbr}` : timeStr;
  } catch {
    return date.toLocaleTimeString('en-US', {
      hour: 'numeric',
      minute: '2-digit',
      second: '2-digit',
      hour12: true
    });
  }
}

export function getTimezoneAbbreviation(date: Date, timeZone: string): string {
  try {
    if (timeZone === 'Asia/Kolkata') {
      return 'IST';
    }

    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      timeZoneName: 'short'
    }).formatToParts(date);
    return parts.find((p) => p.type === 'timeZoneName')?.value || '';
  } catch {
    return '';
  }
}

/**
 * Returns formatted timezone label for the coordinator view
 * Example output: "Dad · Chennai · 8:05 PM IST"
 */
export function formatTimeForCoordinator(
  utcOrIsoString: string,
  personName: string = 'Dad',
  city: string = 'Chennai',
  timeZone: string = 'Asia/Kolkata'
): string {
  try {
    const date = new Date(utcOrIsoString);
    const localTime = date.toLocaleTimeString('en-US', {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
      hour12: true
    });
    // Strip leading zeroes if any, normalise format
    const cleanedTime = localTime.replace(/^0/, '');
    const zoneAbbr = getTimezoneAbbreviation(date, timeZone) || 'IST';
    return `${personName} · ${city} · ${cleanedTime} ${zoneAbbr}`;
  } catch {
    return `${personName} · ${city} · 8:05 PM IST`;
  }
}

/**
 * Returns local time formatted for the parent view
 * Example output: "8:05 PM"
 */
export function formatTimeForParent(
  utcOrIsoString: string,
  timeZone: string = 'Asia/Kolkata'
): string {
  try {
    const date = new Date(utcOrIsoString);
    const localTime = date.toLocaleTimeString('en-US', {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
      hour12: true
    });
    return localTime.replace(/^0/, '');
  } catch {
    return '8:05 PM';
  }
}

/**
 * Anchors a parent-local wall-clock time (e.g. "4:00 PM") and date ("Tomorrow", "Today", or YYYY-MM-DD)
 * to the parent's IANA timezone offset (e.g. +05:30 for Asia/Kolkata) so a coordinator in London
 * creates a 4:00 PM IST appointment without manual timezone conversion.
 */
export function buildParentLocalAppointmentIso(
  dateStr: string,
  timeStr: string,
  parentTimeZone: string = 'Asia/Kolkata'
): string {
  const now = new Date();
  const baseDate = new Date(now);
  const lowDate = (dateStr || '').trim().toLowerCase();
  if (lowDate.includes('tomorrow')) {
    baseDate.setDate(now.getDate() + 1);
  } else if (/^\d{4}-\d{2}-\d{2}$/.test(lowDate)) {
    const [y, m, d] = lowDate.split('-').map(Number);
    baseDate.setFullYear(y, m - 1, d);
  }

  let hours = 16;
  let minutes = 0;
  const match = (timeStr || '').trim().match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/i);
  if (match) {
    hours = parseInt(match[1], 10);
    minutes = match[2] ? parseInt(match[2], 10) : 0;
    const mer = (match[3] || '').toLowerCase();
    if (mer === 'pm' && hours < 12) hours += 12;
    if (mer === 'am' && hours === 12) hours = 0;
  }

  const yyyy = baseDate.getFullYear();
  const mm = String(baseDate.getMonth() + 1).padStart(2, '0');
  const dd = String(baseDate.getDate()).padStart(2, '0');
  const hh = String(hours).padStart(2, '0');
  const min = String(minutes).padStart(2, '0');

  let offset = '+05:30';
  try {
    const probe = new Date(
      Date.UTC(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate(), hours, minutes)
    );
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: parentTimeZone,
      timeZoneName: 'longOffset'
    }).formatToParts(probe);
    const gmt = parts.find((p) => p.type === 'timeZoneName')?.value || '';
    const offMatch = gmt.match(/GMT([+-]\d{2}:\d{2})/);
    if (offMatch) {
      offset = offMatch[1];
    } else if (gmt === 'GMT') {
      offset = '+00:00';
    }
  } catch {
    offset =
      parentTimeZone === 'Asia/Kolkata'
        ? '+05:30'
        : parentTimeZone === 'Europe/London'
          ? '+00:00'
          : '+05:30';
  }

  return `${yyyy}-${mm}-${dd}T${hh}:${min}:00${offset}`;
}

/**
 * Formats an appointment timestamp into the coordinator's own timezone (adjusting automatically for DST, e.g. GMT vs BST).
 */
export function formatCoordinatorLocalTime(
  utcOrIsoString: string,
  coordinatorTimeZone: string
): string {
  try {
    const dt = new Date(utcOrIsoString);
    if (Number.isNaN(dt.getTime())) return '';
    const localTime = dt
      .toLocaleTimeString('en-US', {
        timeZone: coordinatorTimeZone,
        hour: '2-digit',
        minute: '2-digit',
        hour12: true
      })
      .replace(/^0/, '');
    const abbr = getTimezoneAbbreviation(dt, coordinatorTimeZone);
    return abbr ? `${localTime} ${abbr}` : localTime;
  } catch {
    return '';
  }
}
