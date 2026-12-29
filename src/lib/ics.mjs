// Minimal iCalendar (RFC 5545) writer for "Add to calendar" files.

const CRLF = '\r\n';

export function icsDate(iso) {
  return new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

export function escapeText(value) {
  return String(value ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

/** Folds a content line to at most 75 octets per line without splitting UTF-8 characters. */
export function foldLine(line) {
  const encoder = new TextEncoder();
  const out = [];
  let current = '';
  let size = 0;
  // Keep backslash escapes (\, \; \n \\) together so strict parsers never see a split escape.
  const units = line.match(/\\.|[\s\S]/gu) ?? [];
  for (const unit of units) {
    const bytes = encoder.encode(unit).length;
    if (size + bytes > 75) {
      out.push(current);
      current = ' ';
      size = 1;
    }
    current += unit;
    size += bytes;
  }
  out.push(current);
  return out.join(CRLF);
}

/**
 * @param {object} opts
 * @param {string} opts.name Calendar name.
 * @param {Array<{uid:string,start:string,end:string,title:string,description?:string,location?:string,url?:string}>} opts.events
 * @param {Date} [opts.stamp]
 */
export function buildIcs({ name, events, stamp = new Date() }) {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//wedding-invite//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeText(name)}`,
  ];
  for (const event of events) {
    lines.push(
      'BEGIN:VEVENT',
      `UID:${event.uid}`,
      `DTSTAMP:${icsDate(stamp)}`,
      `DTSTART:${icsDate(event.start)}`,
      `DTEND:${icsDate(event.end)}`,
      `SUMMARY:${escapeText(event.title)}`,
    );
    if (event.location) lines.push(`LOCATION:${escapeText(event.location)}`);
    if (event.description) lines.push(`DESCRIPTION:${escapeText(event.description)}`);
    if (event.url) lines.push(`URL:${event.url}`);
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map(foldLine).join(CRLF) + CRLF;
}

export function googleCalendarUrl({ title, start, end, details, location, timeZone }) {
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: title,
    dates: `${icsDate(start)}/${icsDate(end)}`,
  });
  if (details) params.set('details', details);
  if (location) params.set('location', location);
  if (timeZone) params.set('ctz', timeZone);
  return `https://calendar.google.com/calendar/render?${params}`;
}
