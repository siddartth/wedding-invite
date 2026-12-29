import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { build } from '../scripts/build.mjs';
import { formatLongDate } from '../src/lib/i18n.mjs';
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

const allLangs = (en) => ({ en, ta: en, te: en });

test('the invite card shows the hosts, name titles and the line under the names', () => {
  const page = buildSite((c) => {
    c.hero.hosts = allLangs('Smt. A & Sri. B');
    c.hero.invitation = allLangs('cordially invite you to the wedding of our daughter');
    c.couple.bride_prefix = allLangs('Chi. Sow.');
    c.hero.under_names = allLangs('S/o Smt. C & Late Sri D');
    c.hero.compliments_names = allLangs('E & F');
  }).read('index.html');
  assert.ok(page.includes('<p class="hosts">Smt. A &amp; Sri. B</p>'));
  assert.ok(page.includes('<p class="invitation">cordially invite you to the wedding of our daughter</p>'));
  assert.ok(page.includes('<span class="name"><span class="name-prefix">Chi. Sow.</span> [Bride]</span>'));
  assert.ok(page.includes('<span class="name">[Groom]</span>'), 'no title when groom_prefix is not set');
  assert.ok(page.includes('<p class="under-names">S/o Smt. C &amp; Late Sri D</p>'));
  assert.ok(page.includes('<p class="compliments-names">E &amp; F</p>'));
  assert.ok(!page.includes('class="compliments-from"'), 'empty lines are left out');
});

test('the invite card lists each event with its date and time, keeping invite-only events hidden', () => {
  const page = buildSite((c) => {
    c.events.items.find((e) => e.id === 'reception').time_label = allLangs('from 6:30 p.m. onwards');
  }).read('index.html');
  assert.match(page, /<li class="schedule-item" data-audiences="family" hidden>\s*<p class="schedule-title">Mehendi/);
  assert.match(
    page,
    /<time datetime="2027-02-12T18:30:00\+05:30">Friday, 12th February 2027<\/time><span class="schedule-sep" aria-hidden="true"> \| <\/span><span class="schedule-time">from 6:30 p\.m\. onwards<\/span>/,
  );

  const noSchedule = buildSite((c) => {
    c.hero.show_schedule = false;
  }).read('index.html');
  assert.ok(!noSchedule.includes('class="schedule"'));
  assert.ok(noSchedule.includes('<p class="hero-date">Saturday, 13th February 2027</p>'));
});

test('events at one venue share a single venue block; otherwise each line names its venue', () => {
  const mixed = buildSite().read('index.html');
  assert.ok(mixed.includes('class="schedule-venue"'));
  assert.ok(!mixed.includes('class="hero-venue"'));

  const shared = buildSite((c) => {
    c.events.items.find((e) => e.id === 'mehendi').show = false;
  }).read('index.html');
  assert.ok(!shared.includes('class="schedule-venue"'));
  assert.match(shared, /<div class="hero-venue">[\s\S]*?<p class="hero-map"><a href="https:\/\/maps\.google\.com/);
});

test('the language pill is plain links that mark only the current language, so it works without JavaScript', () => {
  const { read } = buildSite();
  for (const [file, lang] of [['index.html', 'en'], ['ta/index.html', 'ta'], ['te/index.html', 'te']]) {
    const nav = read(file).match(/<nav class="lang-switch" aria-label="[^"]+">([\s\S]*?)<\/nav>/)?.[1];
    assert.ok(nav, file);
    const links = [...nav.matchAll(/<a ([^>]*)>/g)].map((m) => m[1]);
    assert.equal(links.length, 3, file);
    for (const [i, l] of ['en', 'ta', 'te'].entries()) {
      assert.match(links[i], new RegExp(`lang="${l}" hreflang="${l}"`), `${file} ${l}`);
      assert.equal(links[i].includes('aria-current="page"'), l === lang, `${file} ${l}`);
    }
    assert.ok(!nav.includes('lang-thumb'), `${file}: the sliding gem is added by JavaScript`);
  }
});

test('the top bar holds the pill and the music button, or just the music button when the switcher is off', () => {
  const withMusic = (c) => {
    c.features.music = true;
    c.music.url = 'assets/music.mp3';
  };
  const both = buildSite(withMusic).read('index.html');
  assert.match(both, /<header class="topbar topbar-with-music">\s*<nav class="lang-switch"/);
  assert.match(both, /<button type="button" class="music-toggle"/);

  const musicOnly = buildSite((c) => {
    withMusic(c);
    c.features.language_switcher = false;
  }).read('index.html');
  assert.match(musicOnly, /<header class="topbar topbar-music-only">/);
  assert.ok(!musicOnly.includes('class="lang-switch"'));

  const neither = buildSite((c) => {
    c.features.music = false;
    c.features.language_switcher = false;
  }).read('index.html');
  assert.ok(!neither.includes('class="topbar'));
});

test('the garlands motif adds garlands, lamps and a kolam knot; "none" adds no decoration', () => {
  const garlands = buildSite((c) => {
    c.theme.motif = 'garlands';
  }).read('index.html');
  assert.match(garlands, /<body class="[^"]*\bmotif-garlands\b/);
  for (const marker of ['class="swag"', 'class="knot"', 'class="lamp lamp-left"', 'class="lamp lamp-right"']) {
    assert.ok(garlands.includes(marker), marker);
  }

  const plain = buildSite((c) => {
    c.theme.motif = 'none';
  }).read('index.html');
  assert.doesNotMatch(plain, /<body class="[^"]*\bmotif-/);
  for (const marker of ['class="swag"', 'class="knot"', 'class="lamp']) assert.ok(!plain.includes(marker), marker);
});

test('English dates read like a printed invite, with 1st, 2nd, 3rd and 11th–13th', () => {
  const day = (d) => formatLongDate(`2027-03-${String(d).padStart(2, '0')}T10:00:00+05:30`, 'en', 'Asia/Kolkata');
  assert.equal(day(16), 'Tuesday, 16th March 2027');
  assert.deepEqual([1, 2, 3, 11, 12, 13, 21, 22, 23, 31].map((d) => day(d).split(' ')[1]), ['1st', '2nd', '3rd', '11th', '12th', '13th', '21st', '22nd', '23rd', '31st']);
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
