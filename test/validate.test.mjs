import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { validateConfigText } from '../src/lib/config.mjs';
import { fixturePath, makeSite } from './helpers.mjs';

function check(mutate) {
  const { text, rootDir } = makeSite(mutate);
  return validateConfigText(text, { rootDir });
}

function assertError(result, pathText, messagePattern) {
  assert.equal(result.ok, false, 'expected the config to be rejected');
  const match = result.errors.find((e) => e.path === pathText && messagePattern.test(e.message));
  assert.ok(match, `no error at "${pathText}" matching ${messagePattern}. Got:\n${result.errors.map((e) => `${e.path}: ${e.message}`).join('\n')}`);
  assert.ok(match.line > 0, 'errors should point at a line number');
}

test('the starter config is valid, with friendly notes for placeholders and the missing RSVP endpoint', () => {
  const result = check();
  assert.equal(result.ok, true, result.errors.map((e) => e.message).join('\n'));
  assert.deepEqual(result.errors, []);
  assert.ok(result.warnings.some((w) => w.path === 'rsvp → endpoint'));
  assert.ok(result.warnings.some((w) => /\[placeholder\]/.test(w.message)));
});

test('a real Apps Script endpoint and no placeholders leave no notes', () => {
  const result = check((c) => {
    c.rsvp.endpoint = 'https://script.google.com/macros/s/AKfycbx-Example_123/exec';
    replacePlaceholders(c);
  });
  assert.equal(result.ok, true, result.errors.map((e) => e.message).join('\n'));
  assert.deepEqual(result.warnings, []);
});

const mistakes = [
  ['misspelt setting', (c) => { c.features.rvsp = c.features.rsvp; delete c.features.rsvp; }, 'features → rvsp', /Did you mean "rsvp"/],
  ['quoted true/false', (c) => { c.features.rsvp = 'yes'; }, 'features → rsvp', /true or false \(without quotes\)/],
  ['badly written date', (c) => { c.events.items[1].start = '13-02-2027 9:30'; }, 'events → items → #2 → start', /not a valid date and time/],
  ['unknown venue', (c) => { c.events.items[1].venue = 'nowhere'; }, 'events → items → #2 → venue', /no venue with the id "nowhere"/],
  ['end before start', (c) => { c.events.items[1].end = '2027-01-01T00:00:00+05:30'; }, 'events → items → #2 → end', /must be after the start time/],
  ['empty English text', (c) => { c.couple.bride.en = ''; }, 'couple → bride → en', /English text cannot be empty/],
  ['missing section', (c) => { delete c.rsvp.messages; }, 'rsvp → messages', /"messages" is missing/],
  ['colour name instead of code', (c) => { c.theme.primary = 'maroon'; }, 'theme → primary', /colour code/],
  ['Apps Script /dev URL', (c) => { c.rsvp.endpoint = 'https://script.google.com/macros/s/ABC/dev'; }, 'rsvp → endpoint', /ending in \/exec/],
  ['duplicate event id', (c) => { c.events.items[1].id = c.events.items[0].id; }, 'events → items → #2 → id', /already used/],
  ['unsupported language', (c) => { c.site.languages.push('hi'); }, 'site → languages → #4', /Use one of/],
];

for (const [name, mutate, pathText, pattern] of mistakes) {
  test(`rejects: ${name}`, () => assertError(check(mutate), pathText, pattern));
}

test('rejects a picture that was never uploaded', () => {
  const { text, rootDir } = makeSite();
  const config = JSON.parse(text);
  config.site.og_image = 'assets/missing.png';
  assertError(validateConfigText(JSON.stringify(config, null, 2), { rootDir }), 'site → og_image', /does not exist/);
});

test('JSON typos are reported with the line and a plain-language fix', () => {
  const result = validateConfigText(readFileSync(fixturePath('broken-syntax.json'), 'utf8'));
  assert.equal(result.ok, false);
  assert.equal(result.errors.length, 1);
  assert.equal(result.errors[0].line, 5);
  assert.equal(result.errors[0].column, 3);
  assert.match(result.errors[0].message, /extra comma/);

  const curly = validateConfigText('{\n  “site”: {}\n}');
  assert.equal(curly.ok, false);
  assert.match(curly.errors[0].message, /curly quotes/);
});

test('missing translations fall back to English with a note, not an error', () => {
  const result = check((c) => {
    delete c.events.items[1].description.te;
  });
  assert.equal(result.ok, true);
  assert.ok(result.warnings.some((w) => /Telugu/.test(w.message) && w.path.startsWith('events → items → #2 → description')));
});

function replacePlaceholders(value) {
  for (const [key, v] of Object.entries(value)) {
    if (typeof v === 'string') value[key] = v.replace(/\[([^\]\n]{2,})\]/g, '$1');
    else if (v && typeof v === 'object') replacePlaceholders(v);
  }
}
