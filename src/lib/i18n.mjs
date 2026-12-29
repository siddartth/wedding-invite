const LOCALES = { en: 'en-IN', ta: 'ta-IN', te: 'te-IN' };

export const localeFor = (lang) => LOCALES[lang] ?? 'en-IN';

/** Picks the text for a language, falling back to English so nothing is ever blank. */
export function t(value, lang) {
  if (value == null) return '';
  if (typeof value === 'string') return value;
  const own = value[lang];
  if (typeof own === 'string' && own.trim()) return own;
  return value.en ?? '';
}

export function paragraphs(text) {
  return String(text)
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
}

export function formatLongDate(iso, lang, timeZone) {
  return new Intl.DateTimeFormat(localeFor(lang), {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone,
  }).format(new Date(iso));
}

export function formatDate(iso, lang, timeZone) {
  return new Intl.DateTimeFormat(localeFor(lang), { day: 'numeric', month: 'long', year: 'numeric', timeZone }).format(
    new Date(iso),
  );
}

export function formatTimeRange(startIso, endIso, lang, timeZone) {
  const fmt = new Intl.DateTimeFormat(localeFor(lang), { hour: 'numeric', minute: '2-digit', timeZone });
  return fmt.formatRange(new Date(startIso), new Date(endIso));
}

/** True when start and end fall on different calendar days in the given time zone. */
export function spansDays(startIso, endIso, timeZone) {
  const day = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone });
  return day.format(new Date(startIso)) !== day.format(new Date(endIso));
}

export function formatDateTimeRange(startIso, endIso, lang, timeZone) {
  const fmt = new Intl.DateTimeFormat(localeFor(lang), {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
    timeZone,
  });
  return fmt.formatRange(new Date(startIso), new Date(endIso));
}
