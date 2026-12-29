import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { build } from '../scripts/build.mjs';
import { escapeText, foldLine } from '../src/lib/ics.mjs';
import { makeSite } from './helpers.mjs';

function buildSite(mutate, siteUrl = '') {
  const site = makeSite(mutate);
  const outDir = path.join(site.rootDir, 'dist');
  build({ rootDir: site.rootDir, outDir, siteUrl, quiet: true });
  const read = (file) => readFileSync(path.join(outDir, file), 'utf8');
  return { ...site, outDir, read };
}

test('builds one page per language with the right lang attribute, plus a 404 page', () => {
  const { read, outDir } = buildSite();
  for (const [file, lang] of [['index.html', 'en'], ['ta/index.html', 'ta'], ['te/index.html', 'te']]) {
    const page = read(file);
    assert.match(page, new RegExp(`<html lang="${lang}"`), file);
    assert.match(page, /<script type="application\/json" id="invite-data">/, file);
  }
  assert.ok(existsSync(path.join(outDir, '404.html')));
  assert.ok(existsSync(path.join(outDir, 'assets/app.js')));
  assert.ok(existsSync(path.join(outDir, 'assets/fonts.css')));
});

test('text from config.json is HTML-escaped', () => {
  const { read } = buildSite((c) => {
    c.events.items[1].title.en = '<script>alert(1)</script> & "Reception"';
  });
  const page = read('index.html');
  assert.ok(!page.includes('<script>alert(1)</script>'));
  assert.ok(page.includes('&lt;script&gt;alert(1)&lt;/script&gt; &amp; &quot;Reception&quot;'));
});

test('the embedded invite data cannot close its <script> tag', () => {
  const { read } = buildSite((c) => {
    c.rsvp.messages.success.en = 'Thanks!</script><script>alert(1)</script>';
  });
  const page = read('index.html');
  const data = page.match(/<script type="application\/json" id="invite-data">([\s\S]*?)<\/script>/)[1];
  assert.ok(!/<\/script/i.test(data));
  assert.ok(JSON.parse(data));
});

test('invite-only events are in the page but hidden until their invite code is used', () => {
  const { read } = buildSite();
  const page = read('index.html');
  assert.match(page, /<article class="event" id="event-mehendi" data-audiences="family" hidden>/);
  assert.match(page, /<label class="choice" data-audiences="family" hidden><input type="checkbox" name="events" value="mehendi">/);
  assert.match(page, /<article class="event" id="event-muhurtham">/);
});

test('hidden events and switched-off sections are left out entirely', () => {
  const markers = ['id="event-reception"', 'id="story-heading"', 'id="rsvp-form"'];
  const normal = buildSite().read('index.html');
  for (const marker of markers) assert.ok(normal.includes(marker), `expected ${marker} in the normal page`);

  const page = buildSite((c) => {
    c.events.items.find((e) => e.id === 'reception').show = false;
    c.features.story = false;
    c.features.rsvp = false;
  }).read('index.html');
  for (const marker of markers) assert.ok(!page.includes(marker), `${marker} should be left out`);
});

test('writes calendar files per event, an all-events file and one per invite code', () => {
  const { read, outDir } = buildSite(undefined, 'https://example.github.io/wedding-invite/');
  for (const lang of ['en', 'ta', 'te']) {
    for (const file of ['mehendi.ics', 'reception.ics', 'muhurtham.ics', 'all.ics', 'all-family.ics']) {
      assert.ok(existsSync(path.join(outDir, 'calendar', lang, file)), `${lang}/${file}`);
    }
  }
  const all = read('calendar/en/all.ics');
  const family = read('calendar/en/all-family.ics');
  assert.ok(!all.includes('UID:mehendi@'), 'the public calendar must not include invite-only events');
  assert.ok(family.includes('UID:mehendi@example.github.io'));
  assert.ok(family.includes('UID:muhurtham@example.github.io'));

  const tamil = read('calendar/ta/muhurtham.ics');
  assert.ok(tamil.startsWith('BEGIN:VCALENDAR\r\n'));
  assert.ok(tamil.endsWith('END:VCALENDAR\r\n'));
  assert.ok(!/[^\r]\n/.test(tamil), 'every line must end with CRLF');
  for (const line of tamil.split('\r\n')) {
    assert.ok(Buffer.byteLength(line, 'utf8') <= 75, `line longer than 75 bytes: ${line}`);
  }
  assert.match(tamil, /DTSTART:20270213T040000Z/);
});

test('link-preview tags use the site address when it is known', () => {
  const withUrl = buildSite(undefined, 'https://example.github.io/wedding-invite');
  const page = withUrl.read('ta/index.html');
  assert.match(page, /<meta property="og:image" content="https:\/\/example\.github\.io\/wedding-invite\/assets\/og-image\.png">/);
  assert.match(page, /<link rel="canonical" href="https:\/\/example\.github\.io\/wedding-invite\/ta\/">/);
  assert.match(page, /<link rel="alternate" hreflang="te" href="https:\/\/example\.github\.io\/wedding-invite\/te\/">/);

  const withoutUrl = buildSite().read('index.html');
  assert.ok(!withoutUrl.includes('og:image'));
  assert.ok(!withoutUrl.includes('rel="canonical"'));
});

test('a broken config stops the build instead of publishing blank text', () => {
  const site = makeSite((c) => {
    c.couple.bride.en = '';
  });
  assert.throws(
    () => build({ rootDir: site.rootDir, outDir: path.join(tmpdir(), 'never-written'), quiet: true }),
    /config\.json has problems[\s\S]*English text cannot be empty/,
  );
});

test('calendar line folding never splits a character or an escape pair', () => {
  const text = `DESCRIPTION:${escapeText('மணமக்கள், வாழ்த்துக்கள்; '.repeat(8))}`;
  const folded = foldLine(text);
  const lines = folded.split('\r\n');
  assert.ok(lines.length > 1);
  for (const [i, line] of lines.entries()) {
    assert.ok(Buffer.byteLength(line, 'utf8') <= 75);
    assert.ok(!line.endsWith('\\') || line.endsWith('\\\\'), `line ${i} ends in the middle of an escape`);
    if (i > 0) assert.ok(line.startsWith(' '));
  }
  assert.equal(lines.map((l, i) => (i ? l.slice(1) : l)).join(''), text);
});
