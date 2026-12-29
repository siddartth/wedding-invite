import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { build } from '../scripts/build.mjs';
import { formatLongDate } from '../src/lib/i18n.mjs';
import { escapeText, foldLine } from '../src/lib/ics.mjs';
import { makeSite } from './helpers.mjs';

/** Builds a temp site. `files` adds files by path, e.g. { 'scenes/laguna-beach/scene.html': '…' }. */
function buildSite(mutate, siteUrl = '', files = {}) {
  const site = makeSite(mutate);
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(site.rootDir, file)), { recursive: true });
    writeFileSync(path.join(site.rootDir, file), content);
  }
  const outDir = path.join(site.rootDir, 'dist');
  build({ rootDir: site.rootDir, scenesDir: site.scenesDir, outDir, siteUrl, quiet: true });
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
  const markers = ['id="event-reception"', 'class="story-window"', 'id="rsvp-form"'];
  const normal = buildSite(undefined, '', sceneFiles(lagunaScene())).read('index.html');
  for (const marker of markers) assert.ok(normal.includes(marker), `expected ${marker} in the normal page`);

  const page = buildSite(
    (c) => {
      c.events.items.find((e) => e.id === 'reception').show = false;
      c.features.story = false;
      c.features.rsvp = false;
    },
    '',
    sceneFiles(lagunaScene()),
  ).read('index.html');
  for (const marker of markers) assert.ok(!page.includes(marker), `${marker} should be left out`);
});

const allLangs = (en) => ({ en, ta: en, te: en });

const lagunaScene = (inner = '', root = 'data-poster="0.5" style="--p:0.5"') =>
  `<div class="scene scene--laguna-beach" ${root}>${inner}</div>`;
const sceneFiles = (html, css = '', extra = {}) => ({
  'scenes/laguna-beach/scene.html': html,
  'scenes/laguna-beach/scene.css': css,
  'assets/story/laguna-beach/sky.png': 'stand-in',
  ...extra,
});
const bareScenes = (...ids) =>
  Object.fromEntries(ids.map((id) => [`scenes/${id}/scene.html`, `<div class="scene scene--${id}" data-poster="1" style="--p:1"></div>`]));

test('a chapter with a scene gets a story window with the inlined scene as its backdrop; chapters without one are left out', () => {
  const site = buildSite(
    undefined,
    '',
    sceneFiles(
      lagunaScene('<img class="sky" src="assets/story/laguna-beach/sky.png" alt=""><svg viewBox="0 0 4 5"><circle cx="2" cy="2" r="1"/></svg>'),
      '.scene--laguna-beach .sky { transform: translateY(calc(var(--p) * -10%)); background: url(assets/story/laguna-beach/sky.png); }',
    ),
  );
  const en = site.read('index.html');
  assert.match(en, /<script>document\.documentElement\.classList\.add\('js'\)<\/script>/);
  assert.match(
    en,
    /<figure class="story-window" id="story-laguna-beach" data-story-window>\s*<figcaption class="story-caption"><span>Where it all began<\/span><\/figcaption>\s*<div class="story-backdrop">\s*<div class="story-frame" role="img" aria-label="Sunset over the waves at Laguna Beach"><div class="scene scene--laguna-beach" data-poster="0.5" style="--p:0.5">/,
  );
  assert.ok(en.includes('<img class="sky" src="./assets/story/laguna-beach/sky.png" alt="" loading="lazy" decoding="async">'));
  assert.ok(!en.includes('story-auto-journey') && !en.includes('story-chennai-arrival'), 'chapters without a scene should be left out');
  assert.ok(!/assets\/story\/[\w-]+\.svg/.test(en), 'no still pictures');

  const ta = site.read('ta/index.html');
  assert.ok(ta.includes('src="../assets/story/laguna-beach/sky.png"'));
  assert.ok(ta.includes(`aria-label="${site.config.story.chapters[0].image_alt.ta}"`));

  const css = site.read('assets/main.css');
  assert.match(css, /\/\* ---- scene: laguna-beach .*\n\.scene--laguna-beach \.sky \{[^}]*url\(story\/laguna-beach\/sky\.png\)/);
});

test('a chapter without alt text hides its scene from screen readers', () => {
  const page = buildSite((c) => (c.story.chapters[0].image_alt = allLangs('')), '', sceneFiles(lagunaScene())).read('index.html');
  assert.match(page, /<div class="story-frame" aria-hidden="true"><div class="scene scene--laguna-beach"/);
});

test('a scene can make its story window longer with data-track', () => {
  const page = buildSite(undefined, '', sceneFiles(lagunaScene('', 'data-poster="1" style="--p:1" data-track="2.5"'))).read('index.html');
  assert.match(page, /<figure class="story-window" id="story-laguna-beach" data-story-window style="--track:2\.5">/);
});

test('the story has no section of its own: chapters with a scene are spread between the sections, the last leading into the RSVP', () => {
  const order = (page) =>
    [...page.matchAll(/<(section|figure) class="([^"]*)"(?: id="([^"]*)")?/g)].map(([, tag, cls, id]) => (tag === 'figure' ? id.replace('story-', '') : cls.split(' ').pop()));
  const page = buildSite(undefined, '', bareScenes('laguna-beach', 'chennai-arrival')).read('index.html');
  assert.ok(!page.includes('class="section story"'));
  assert.deepEqual(order(page), ['hero', 'family', 'countdown', 'laguna-beach', 'events', 'chennai-arrival', 'rsvp']);

  const all = buildSite(undefined, '', bareScenes('laguna-beach', 'auto-journey', 'chennai-arrival')).read('index.html');
  assert.deepEqual(order(all), ['hero', 'family', 'countdown', 'laguna-beach', 'auto-journey', 'events', 'chennai-arrival', 'rsvp']);

  const noRsvp = buildSite((c) => (c.features.rsvp = false), '', bareScenes('laguna-beach', 'auto-journey', 'chennai-arrival')).read('index.html');
  assert.deepEqual(order(noRsvp), ['hero', 'family', 'countdown', 'laguna-beach', 'auto-journey', 'chennai-arrival', 'events']);

  const none = buildSite().read('index.html');
  assert.deepEqual(order(none), ['hero', 'family', 'countdown', 'events', 'rsvp']);
});

test('scenes and their CSS are left out when the story section is switched off', () => {
  const site = buildSite((c) => (c.features.story = false), '', sceneFiles(lagunaScene(), '.scene--laguna-beach { color: red; }'));
  assert.ok(!site.read('index.html').includes('scene--laguna-beach'));
  assert.ok(!site.read('assets/main.css').includes('scene--laguna-beach'));
});

test('a scene that breaks the contract stops the build with a message naming the file', () => {
  const cases = [
    ['a script', lagunaScene('<script>alert(1)</script>'), '', /scene\.html: <script> is not allowed/],
    ['an inline event handler', lagunaScene('<img src="assets/story/laguna-beach/sky.png" alt="" onload="x()">'), '', /scene\.html: the onload="…" attribute is not allowed/],
    ['two top-level elements', lagunaScene() + '<p>hi</p>', '', /scene\.html: it has 2 top-level elements/],
    ['the wrong root class', '<div class="scene" data-poster="0" style="--p:0"></div>', '', /scene\.html: the top-level element must be <div class="scene scene--laguna-beach"/],
    ['a poster outside 0–1', lagunaScene('', 'data-poster="2" style="--p:2"'), '', /scene\.html: data-poster must be a number from 0 to 1/],
    ['--p not matching the poster', lagunaScene('', 'data-poster="0.3" style="--p:0"'), '', /scene\.html: style must set --p to the poster value: style="--p:0\.3"/],
    ['a missing picture', lagunaScene('<img src="assets/story/laguna-beach/missing.png" alt="">'), '', /scene\.html: the file "assets\/story\/laguna-beach\/missing\.png" does not exist/],
    ['a link with a leading slash', lagunaScene('<img src="/assets/story/laguna-beach/sky.png" alt="">'), '', /scene\.html: "\/assets\/story\/laguna-beach\/sky\.png" starts with "\/"/],
    ['an id used elsewhere on the page', lagunaScene('<svg><g id="main"></g></svg>'), '', /scene\.html: id="main" is already used on the page/],
    ['an unscoped selector', lagunaScene(), '.scene--laguna-beach img, img { opacity: 0; }', /scene\.css: the selector "img" must include \.scene--laguna-beach/],
    ['an unscoped selector in a media query', lagunaScene(), '@media (min-width: 600px) { body { margin: 0; } }', /scene\.css: the selector "body" must include/],
    ['a keyframes name the site already uses', lagunaScene(), '@keyframes bar { to { opacity: 1; } }', /scene\.css: @keyframes bar is also defined in src\/styles\/main\.css/],
    ['a missing CSS picture', lagunaScene(), '.scene--laguna-beach { background: url("assets/nope.png"); }', /scene\.css: the file "assets\/nope\.png" does not exist/],
    ['a track that is too long', lagunaScene('', 'data-poster="1" style="--p:1" data-track="5"'), '', /scene\.html: data-track must be a number of screens from 1\.5 to 4, like data-track="2\.5", or left out for 2 \(found "5"\)/],
    ['a track that is too short', lagunaScene('', 'data-poster="1" style="--p:1" data-track="1"'), '', /scene\.html: data-track must be a number of screens from 1\.5 to 4/],
    ['a track that is not a number', lagunaScene('', 'data-poster="1" style="--p:1" data-track="250vh"'), '', /scene\.html: data-track must be a number of screens .*\(found "250vh"\)/],
    ['an empty track', lagunaScene('', 'data-poster="1" style="--p:1" data-track'), '', /scene\.html: data-track must be a number of screens .*\(found ""\)/],
  ];
  for (const [name, html, css, message] of cases) {
    assert.throws(() => buildSite(undefined, '', sceneFiles(html, css)), message, name);
  }
});

test('two scenes cannot share an element id or a @keyframes name', () => {
  const autoScene = (inner) => `<div class="scene scene--auto-journey" data-poster="0" style="--p:0">${inner}</div>`;
  const files = sceneFiles(lagunaScene('<svg><linearGradient id="sky"></linearGradient></svg>'), '@keyframes twinkle { to { opacity: 1; } }', {
    'scenes/auto-journey/scene.html': autoScene('<svg><linearGradient id="sky"></linearGradient></svg>'),
    'scenes/auto-journey/scene.css': '@keyframes twinkle { to { opacity: 0; } }',
  });
  assert.throws(() => buildSite(undefined, '', files), (err) => {
    assert.match(err.message, /auto-journey\/scene\.html: id="sky" is also used in .*laguna-beach\/scene\.html/);
    assert.match(err.message, /auto-journey\/scene\.css: @keyframes twinkle is also defined in .*laguna-beach\/scene\.css/);
    return true;
  });
});

const heroCard = (page) => page.slice(page.indexOf('<section class="hero"'), page.indexOf('</section>', page.indexOf('<section class="hero"')));

test('the invite card opens with the invitation and both names on one line, then the schedule and both families', () => {
  const page = buildSite((c) => {
    c.hero.invitation = allLangs('Our families joyfully invite you to the wedding of');
    c.couple.bride_prefix = allLangs('Chi. Sow.');
    c.hero.families_from = allLangs('With love from');
    c.hero.bride_parents = allLangs('Smt. A & Sri B');
    c.hero.groom_parents = allLangs('Smt. C & Late Sri D');
    c.hero.blessings_from = allLangs('With the blessings of');
    c.hero.bride_grandparents = allLangs('G & H');
    c.hero.groom_grandparents = allLangs('Late Sri I & J');
    c.hero.compliments_from = allLangs('With best compliments from');
    c.hero.compliments_names = allLangs('E & F');
    c.hero.compliments_names_2 = allLangs('K & L');
  }).read('index.html');
  const card = heroCard(page);
  assert.ok(card.includes('<p class="invitation">Our families joyfully invite you to the wedding of</p>'));
  assert.match(
    card,
    /<h1 id="couple-names" class="couple-names">\s*<span class="name"><span class="name-prefix">Chi\. Sow\.<\/span> \[Bride\]<\/span> <span class="amp" aria-hidden="true">&amp;<\/span><span class="visually-hidden"> &amp; <\/span>&nbsp;<span class="name">\[Groom\]<\/span>\s*<\/h1>/,
    'both names on one line, the second glued to the "&"',
  );
  const lines = [...card.matchAll(/<p class="(families-from|parents|parents-amp|families-label|grandparents)">(.*?)<\/p>/g)].map((m) => m[2].replace(/<[^>]+>/g, ''));
  assert.deepEqual(lines, [
    'With love from',
    'Smt. A &amp; Sri B',
    '&amp;',
    'Smt. C &amp; Late Sri D',
    'With the blessings of',
    'G &amp; H',
    'Late Sri I &amp; J',
    'With best compliments from',
  ]);
  assert.ok(
    card.includes('<p class="grandparents"><span class="together">Late Sri I</span> <span class="together">&amp; J</span></p>'),
    'long lines wrap only between people',
  );
  assert.ok(card.includes('<p class="compliments-names"><span class="together">E &amp; F&nbsp;<span class="names-sep" aria-hidden="true">·</span><span class="visually-hidden">,</span></span> <span class="together">K &amp; L</span></p>'));
  const order = ['class="invitation"', 'id="couple-names"', 'class="schedule"', 'class="families"', 'class="hashtag"'].map((s) => card.indexOf(s));
  assert.ok(order.every((at, i) => at > -1 && (i === 0 || at > order[i - 1])), `card order: ${order}`);
  assert.ok(!card.includes('class="hosts"') && !card.includes('class="under-names"'));
});

test('the invite card leaves out empty family lines, with their "&", "·" or label when the whole group is empty', () => {
  const page = heroCard(buildSite((c) => {
    c.hero.families_from = allLangs('With love from');
    c.hero.bride_parents = allLangs('');
    c.hero.groom_parents = allLangs('Smt. C & Late Sri D');
    c.hero.blessings_from = allLangs('With the blessings of');
    c.hero.bride_grandparents = allLangs('');
    c.hero.groom_grandparents = allLangs('');
    c.hero.compliments_from = allLangs('With best compliments from');
    c.hero.compliments_names = allLangs('');
    c.hero.compliments_names_2 = allLangs('K & L');
  }).read('index.html'));
  assert.match(page, /<p class="families-from">With love from<\/p>\s*<p class="parents"><span class="together">Smt\. C<\/span> <span class="together">&amp; Late Sri D<\/span><\/p>/);
  assert.ok(!page.includes('class="parents-amp"'), 'no "&" with only one parents line');
  assert.ok(!page.includes('With the blessings of') && !page.includes('class="grandparents"'), 'no label over empty grandparents lines');
  assert.ok(page.includes('<p class="compliments-names"><span class="together">K &amp; L</span></p>'));
  assert.ok(!page.includes('class="names-sep"'));

  const none = heroCard(buildSite((c) => {
    for (const key of ['bride_parents', 'groom_parents', 'bride_grandparents', 'groom_grandparents', 'compliments_names', 'compliments_names_2']) c.hero[key] = allLangs('');
    c.hero.families_from = allLangs('With love from');
    c.hero.compliments_from = allLangs('With best compliments from');
  }).read('index.html'));
  assert.ok(!none.includes('class="families"') && !none.includes('With love from') && !none.includes('With best compliments from'));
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
    () => build({ rootDir: site.rootDir, scenesDir: site.scenesDir, outDir: path.join(tmpdir(), 'never-written'), quiet: true }),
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
