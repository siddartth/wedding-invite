import { readFileSync, existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { parseTree, findNodeAtLocation, ParseErrorCode, printParseErrorCode } from 'jsonc-parser';

export const LANGUAGES = ['en', 'ta', 'te'];
export const LANGUAGE_NAMES = { en: 'English', ta: 'தமிழ்', te: 'తెలుగు' };
export const LANGUAGE_NAMES_EN = { en: 'English', ta: 'Tamil', te: 'Telugu' };

export const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SCHEMA_PATH = path.join(ROOT_DIR, 'schema', 'config.schema.json');

const PLACEHOLDER_RE = /\[[^\]\n]{2,}\]/;
const APPS_SCRIPT_EXEC_RE = /^https:\/\/script\.google\.com\/(a\/macros\/[^/]+|macros)\/s\/[A-Za-z0-9_-]+\/exec$/;

let cachedSchema;
let cachedValidator;

export function loadSchema() {
  cachedSchema ??= JSON.parse(readFileSync(SCHEMA_PATH, 'utf8'));
  return cachedSchema;
}

function getValidator() {
  if (!cachedValidator) {
    const ajv = new Ajv2020({ allErrors: true, verbose: true, strict: true, allowUnionTypes: true });
    addFormats(ajv);
    cachedValidator = ajv.compile(loadSchema());
  }
  return cachedValidator;
}

/**
 * Reads, parses and validates a config file.
 * Returns { ok, config, errors, warnings } where each problem is { message, path?, line? }.
 */
export function loadConfig({ configPath = path.join(ROOT_DIR, 'config.json'), rootDir = ROOT_DIR } = {}) {
  let text;
  try {
    text = readFileSync(configPath, 'utf8');
  } catch (err) {
    return result([{ message: `Could not read ${path.basename(configPath)}: ${err.message}` }]);
  }
  return validateConfigText(text, { rootDir });
}

export function validateConfigText(text, { rootDir = ROOT_DIR } = {}) {
  text = text.replace(/^\uFEFF/, '');
  const syntaxError = findSyntaxError(text);
  if (syntaxError) return result([syntaxError]);

  const config = JSON.parse(text);
  const tree = parseTree(text);
  const locate = (segments) => lineOf(text, tree, segments);

  const validate = getValidator();
  if (!validate(config)) {
    const errors = friendlySchemaErrors(validate.errors).map((e) => ({ ...e, line: locate(e.segments) }));
    return result(dedupe(errors).sort(byLine), [], config);
  }

  const errors = [];
  const warnings = [];
  semanticChecks(config, { rootDir, errors, warnings });
  translationWarnings(config, warnings);
  placeholderWarnings(config, warnings);

  for (const problem of [...errors, ...warnings]) {
    if (problem.segments) problem.line = locate(problem.segments);
  }
  return result(errors.sort(byLine), warnings, config);
}

function result(errors, warnings = [], config = undefined) {
  const clean = (p) => ({ message: p.message, path: p.segments ? formatPath(p.segments) : undefined, line: p.line, column: p.column });
  return { ok: errors.length === 0, config, errors: errors.map(clean), warnings: warnings.map(clean) };
}

const byLine = (a, b) => (a.line ?? 0) - (b.line ?? 0);

function dedupe(problems) {
  const seen = new Set();
  return problems.filter((p) => {
    const key = `${formatPath(p.segments)}|${p.message}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// ---------------------------------------------------------------- JSON syntax

function findSyntaxError(text) {
  const errors = [];
  parseTree(text, errors, { allowTrailingComma: false, disallowComments: true, allowEmptyContent: false });
  if (errors.length === 0) {
    try {
      JSON.parse(text);
      return null;
    } catch (err) {
      return { message: `config.json is not valid JSON: ${err.message}` };
    }
  }
  const { error, offset } = errors[0];
  const { line, column } = lineColumn(text, offset);
  return { message: describeSyntaxError(text, error, offset), line, column };
}

function describeSyntaxError(text, code, offset) {
  const ch = text[offset];
  const before = text.slice(0, offset).trimEnd();
  if ('“”‘’'.includes(ch ?? '')) {
    return 'curly quotes (“ ” or ‘ ’) are not allowed — use straight double quotes (") instead.';
  }
  if ((code === ParseErrorCode.PropertyNameExpected || code === ParseErrorCode.ValueExpected) && before.endsWith(',') && (ch === '}' || ch === ']')) {
    return `there is an extra comma before this "${ch}". Remove the last comma in the list above it.`;
  }
  switch (code) {
    case ParseErrorCode.CommaExpected:
      return 'a comma is missing. Add a comma at the end of the previous line.';
    case ParseErrorCode.ColonExpected:
      return 'a colon (:) is missing between a name and its value.';
    case ParseErrorCode.PropertyNameExpected:
      return 'expected a name in double quotes here, like "title".';
    case ParseErrorCode.ValueExpected:
      return 'a value is missing here (text in "quotes", a number, true/false, a list [...] or a group {...}).';
    case ParseErrorCode.UnexpectedEndOfString:
      return 'a piece of text is missing its closing double quote (").';
    case ParseErrorCode.CloseBraceExpected:
      return 'a closing } is missing (or a comma is missing between items).';
    case ParseErrorCode.CloseBracketExpected:
      return 'a closing ] is missing (or a comma is missing between items).';
    case ParseErrorCode.EndOfFileExpected:
      return 'there is extra text after the final }. The file must end with a single }.';
    case ParseErrorCode.InvalidCommentToken:
    case ParseErrorCode.UnexpectedEndOfComment:
      return 'comments (// or /* */) are not allowed. Use a "_note": "..." entry instead.';
    case ParseErrorCode.InvalidEscapeCharacter:
      return 'invalid backslash (\\) in text. Use \\n for a new line or \\" for a quote, or remove the backslash.';
    case ParseErrorCode.InvalidCharacter:
      return 'text cannot contain a real line break or tab. Use \\n for a new line.';
    case ParseErrorCode.InvalidSymbol:
      return 'unexpected character. Check for a missing quote or a stray character.';
    default:
      return `invalid JSON (${printParseErrorCode(code)}).`;
  }
}

function lineColumn(text, offset) {
  const upTo = text.slice(0, offset);
  const line = upTo.split('\n').length;
  const column = offset - upTo.lastIndexOf('\n');
  return { line, column };
}

function lineOf(text, tree, segments) {
  if (!tree || !segments) return undefined;
  for (let n = segments.length; n >= 0; n--) {
    const node = findNodeAtLocation(tree, segments.slice(0, n));
    if (node) {
      const offset = node.parent?.type === 'property' ? node.parent.offset : node.offset;
      return lineColumn(text, offset).line;
    }
  }
  return undefined;
}

// --------------------------------------------------------------- schema errors

const TYPE_WORDS = {
  string: 'text in "double quotes"',
  boolean: 'true or false (without quotes)',
  integer: 'a whole number (without quotes)',
  number: 'a number (without quotes)',
  array: 'a list in [ square brackets ]',
  object: 'a group in { curly braces }',
};

function describeType(type) {
  const types = Array.isArray(type) ? type : String(type).split(',');
  if (types.includes('string') && types.includes('object')) {
    return 'text in "double quotes", or a group like { "en": "...", "ta": "...", "te": "..." }';
  }
  return types.map((t) => TYPE_WORDS[t] ?? t).join(' or ');
}

function pointerToSegments(pointer) {
  if (!pointer) return [];
  return pointer
    .split('/')
    .slice(1)
    .map((s) => s.replace(/~1/g, '/').replace(/~0/g, '~'))
    .map((s) => (/^\d+$/.test(s) ? Number(s) : s));
}

export function formatPath(segments) {
  if (!segments || segments.length === 0) return '(top of the file)';
  return segments.map((s) => (typeof s === 'number' ? `#${s + 1}` : s)).join(' → ');
}

function show(value) {
  const s = JSON.stringify(value);
  return s && s.length > 60 ? `${s.slice(0, 57)}…` : s;
}

function friendlySchemaErrors(ajvErrors) {
  // Errors raised inside an anyOf/if branch are summarised by the parent keyword.
  const parents = ajvErrors.filter((e) => e.keyword === 'anyOf' || e.keyword === 'oneOf');
  const relevant = ajvErrors.filter(
    (e) => e.keyword !== 'if' && !parents.some((p) => p !== e && e.schemaPath.startsWith(`${p.schemaPath}/`)),
  );

  return relevant.map((e) => {
    const segments = pointerToSegments(e.instancePath);
    const hint = e.parentSchema?.description;
    switch (e.keyword) {
      case 'required':
        return {
          segments: [...segments, e.params.missingProperty],
          message: `"${e.params.missingProperty}" is missing. It is required here.`,
        };
      case 'additionalProperties': {
        const name = e.params.additionalProperty;
        const known = Object.keys(e.parentSchema?.properties ?? {});
        const guess = closest(name, known);
        return {
          segments: [...segments, name],
          message: `"${name}" is not a setting this site knows about.${guess ? ` Did you mean "${guess}"?` : ' Check the spelling.'} (To leave yourself a note, start the name with _ like "_note".)`,
        };
      }
      case 'propertyNames':
        return { segments, message: `the name ${show(e.params.propertyName)} is not allowed: use ${hint ?? 'lowercase letters, numbers and dashes'}.` };
      case 'type':
        return { segments, message: `should be ${describeType(e.params.type)}, but it is ${show(e.data)}.` };
      case 'enum':
        return { segments, message: `${show(e.data)} is not allowed. Use one of: ${e.params.allowedValues.map((v) => JSON.stringify(v)).join(', ')}.` };
      case 'const':
        return { segments, message: `must be ${show(e.params.allowedValue)}.` };
      case 'pattern':
        return {
          segments,
          message: hint === 'text that is not empty' || hint === 'English text that is not empty'
            ? `${hint === 'English text that is not empty' ? 'the English text' : 'this text'} cannot be empty.`
            : `${show(e.data)} is not valid. It should be ${hint ?? `in the format ${e.params.pattern}`}.`,
        };
      case 'format':
        return { segments, message: `${show(e.data)} is not a valid ${e.params.format === 'date-time' ? 'date and time' : e.params.format}. It should be ${hint ?? 'like 2027-02-13T09:30:00+05:30'}.` };
      case 'anyOf':
      case 'oneOf':
        return { segments, message: `${show(e.data)} is not valid. It should be ${hint ?? 'a different value'}.` };
      case 'minimum':
        return { segments, message: `must be at least ${e.params.limit}.` };
      case 'maximum':
        return { segments, message: `must be at most ${e.params.limit}.` };
      case 'minLength':
        return { segments, message: 'cannot be empty.' };
      case 'maxLength':
        return { segments, message: `is too long (maximum ${e.params.limit} characters).` };
      case 'minItems':
        return { segments, message: `needs at least ${e.params.limit} item${e.params.limit === 1 ? '' : 's'}.` };
      case 'uniqueItems':
        return { segments, message: 'contains the same value twice.' };
      default:
        return { segments, message: e.message };
    }
  });
}

function closest(word, candidates) {
  let best;
  let bestScore = Infinity;
  for (const c of candidates) {
    const d = levenshtein(word.toLowerCase(), c.toLowerCase());
    if (d < bestScore) {
      best = c;
      bestScore = d;
    }
  }
  return bestScore <= Math.max(2, Math.floor(word.length / 3)) ? best : undefined;
}

function levenshtein(a, b) {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return row[b.length];
}

// ------------------------------------------------------------- semantic checks

function semanticChecks(config, { rootDir, errors, warnings }) {
  const err = (segments, message) => errors.push({ segments, message });
  const warn = (segments, message) => warnings.push({ segments, message });

  const { site, features, events, venues, audiences, countdown, rsvp, story } = config;

  if (!site.languages.includes(site.default_language)) {
    err(['site', 'default_language'], `"${site.default_language}" must also be listed in site → languages.`);
  }

  try {
    new Intl.DateTimeFormat('en', { timeZone: site.timezone });
  } catch {
    err(['site', 'timezone'], `"${site.timezone}" is not a known time zone. For India use "Asia/Kolkata".`);
  }

  const venueIds = Object.keys(venues).filter((k) => !k.startsWith('_'));
  const audienceIds = Object.keys(audiences).filter((k) => !k.startsWith('_'));

  const seenEvents = new Map();
  events.items.forEach((event, i) => {
    const at = ['events', 'items', i];
    if (seenEvents.has(event.id)) {
      err([...at, 'id'], `the id "${event.id}" is already used by event #${seenEvents.get(event.id) + 1}. Each event needs its own id.`);
    } else {
      seenEvents.set(event.id, i);
    }
    if (!venueIds.includes(event.venue)) {
      err([...at, 'venue'], `there is no venue with the id "${event.venue}". Known venues: ${venueIds.map((v) => `"${v}"`).join(', ') || '(none)'}.`);
    }
    if (Date.parse(event.end) <= Date.parse(event.start)) {
      err([...at, 'end'], `the end time (${event.end}) must be after the start time (${event.start}).`);
    }
    (event.audiences ?? []).forEach((code, j) => {
      if (!audienceIds.includes(code)) {
        err([...at, 'audiences', j], `"${code}" is not listed under "audiences". Add it there first, or fix the spelling.`);
      }
    });
  });

  const seenChapters = new Set();
  story.chapters.forEach((chapter, i) => {
    if (seenChapters.has(chapter.id)) err(['story', 'chapters', i, 'id'], `the id "${chapter.id}" is used by more than one chapter.`);
    seenChapters.add(chapter.id);
  });

  const visibleEvents = events.items.filter((e) => e.show !== false);
  if (features.countdown || !textOf(config.hero.date_label)) {
    const target = events.items.find((e) => e.id === countdown.target_event);
    if (!target) {
      err(['countdown', 'target_event'], `there is no event with the id "${countdown.target_event}". Known events: ${[...new Set(events.items.map((e) => `"${e.id}"`))].join(', ') || '(none)'}.`);
    }
  }
  if (features.events && visibleEvents.length === 0) {
    warn(['events', 'items'], 'the events section is switched on but no events are shown, so it will be hidden.');
  }
  if (features.story && story.chapters.length === 0) {
    warn(['story', 'chapters'], 'the story section is switched on but has no chapters, so it will be hidden.');
  }

  if (features.rsvp && rsvp.open) {
    if (!rsvp.endpoint) {
      warn(['rsvp', 'endpoint'], 'RSVP is switched on but no endpoint is set yet, so guests will see the "RSVP opening soon" message. Follow README step 2 to create it.');
    } else if (/\/dev$/.test(rsvp.endpoint)) {
      err(['rsvp', 'endpoint'], 'this is the Apps Script test URL ending in /dev, which only works for you. Use the web app URL ending in /exec (Deploy → Manage deployments).');
    } else if (!APPS_SCRIPT_EXEC_RE.test(rsvp.endpoint)) {
      warn(['rsvp', 'endpoint'], 'this does not look like a Google Apps Script web app URL (https://script.google.com/macros/s/…/exec). Double-check it was copied completely.');
    }
    if (rsvp.deadline && Date.parse(rsvp.deadline) < Date.now()) {
      warn(['rsvp', 'deadline'], 'the RSVP deadline has passed, so the form is closed and guests see the "closed" message.');
    }
  }

  const fileChecks = [
    [['site', 'og_image'], site.og_image],
    [['couple', 'illustration'], config.couple.illustration],
    [['music', 'url'], config.music.url],
    ...story.chapters.map((c, i) => [['story', 'chapters', i, 'image'], c.image]),
  ];
  for (const [segments, value] of fileChecks) {
    if (value && value.startsWith('assets/')) {
      const file = path.join(rootDir, value);
      if (!existsSync(file) || !statSync(file).isFile()) {
        err(segments, `the file "${value}" does not exist. Upload it to the assets folder first (file names are case-sensitive).`);
      }
    }
  }
  if (site.og_image && /\.svg$/i.test(site.og_image)) {
    warn(['site', 'og_image'], 'WhatsApp and most apps cannot show .svg preview images. Use a .jpg or .png (about 1200×630).');
  }
}

// ----------------------------------------------------- translation/placeholders

function resolveRef(schema, node) {
  while (node && node.$ref) {
    node = node.$ref.replace(/^#\//, '').split('/').reduce((acc, key) => acc[key], schema);
  }
  return node;
}

/** Walks config alongside the schema, calling visit(value, segments, required) for each localized value. */
function walkLocalized(config, visit) {
  const schema = loadSchema();
  const walk = (value, node, segments) => {
    if (!node) return;
    const ref = node.$ref;
    if (ref === '#/$defs/localized' || ref === '#/$defs/localizedOptional') {
      visit(value, segments, ref === '#/$defs/localized');
      return;
    }
    node = resolveRef(schema, node);
    if (Array.isArray(value)) {
      value.forEach((item, i) => walk(item, node.items, [...segments, i]));
    } else if (value && typeof value === 'object') {
      for (const [key, child] of Object.entries(value)) {
        if (key.startsWith('_')) continue;
        const sub = node.properties?.[key] ?? (typeof node.additionalProperties === 'object' ? node.additionalProperties : undefined);
        walk(child, sub, [...segments, key]);
      }
    }
  };
  walk(config, schema, []);
}

function translationWarnings(config, warnings) {
  const languages = config.site.languages.filter((l) => l !== 'en');
  const missing = Object.fromEntries(languages.map((l) => [l, []]));
  walkLocalized(config, (value, segments) => {
    if (typeof value !== 'object' || !value.en?.trim()) return;
    for (const lang of languages) {
      if (!value[lang]?.trim()) missing[lang].push(segments);
    }
  });
  for (const lang of languages) {
    const list = missing[lang];
    if (list.length === 0) continue;
    const examples = list.slice(0, 5).map(formatPath).join('; ');
    warnings.push({
      segments: list[0],
      message: `${LANGUAGE_NAMES_EN[lang]} ("${lang}") text is missing for ${list.length} item${list.length === 1 ? '' : 's'}, so English is shown there instead: ${examples}${list.length > 5 ? '; …' : ''}.`,
    });
  }
}

function placeholderWarnings(config, warnings) {
  const found = [];
  const walk = (value, segments) => {
    if (typeof value === 'string') {
      if (PLACEHOLDER_RE.test(value)) found.push(segments);
    } else if (Array.isArray(value)) {
      value.forEach((v, i) => walk(v, [...segments, i]));
    } else if (value && typeof value === 'object') {
      for (const [k, v] of Object.entries(value)) if (!k.startsWith('_')) walk(v, [...segments, k]);
    }
  };
  walk(config, []);
  if (found.length > 0) {
    const examples = found.slice(0, 5).map(formatPath).join('; ');
    warnings.push({
      segments: found[0],
      message: `${found.length} value${found.length === 1 ? ' still contains' : 's still contain'} [placeholder] text in square brackets: ${examples}${found.length > 5 ? '; …' : ''}.`,
    });
  }
}

function textOf(value) {
  if (typeof value === 'string') return value.trim();
  return (value?.en ?? '').trim();
}
