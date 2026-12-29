#!/usr/bin/env node
// Builds the static site into dist/: one page per language, calendar files, fonts and assets.
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig, ROOT_DIR } from '../src/lib/config.mjs';
import { t } from '../src/lib/i18n.mjs';
import { buildIcs } from '../src/lib/ics.mjs';
import { escapeHtml, pagePath, renderPage, venueText, visibleEvents } from '../src/lib/render.mjs';

const FONTS = [
  ['noto-sans', ['latin-400', 'latin-600', 'latin-ext-400', 'latin-ext-600']],
  ['noto-sans-tamil', ['tamil-400', 'tamil-600']],
  ['noto-sans-telugu', ['telugu-400', 'telugu-600']],
  ['noto-serif-tamil', ['tamil-400', 'tamil-600']],
  ['noto-serif-telugu', ['telugu-400', 'telugu-600']],
  ['eb-garamond', ['latin-400', 'latin-400-italic', 'latin-600', 'latin-ext-400', 'latin-ext-400-italic', 'latin-ext-600']],
  ['great-vibes', ['latin-400', 'latin-ext-400']],
];

// Precompute "add all events" calendars for every combination of invite codes, up to this many codes.
const MAX_AUDIENCE_COMBINATIONS = 5;

/**
 * @param {object} [opts]
 * @param {string} [opts.rootDir] Folder holding config.json and assets/ (defaults to the repo).
 */
export function build({
  rootDir = ROOT_DIR,
  configPath = path.join(rootDir, 'config.json'),
  outDir = path.join(ROOT_DIR, 'dist'),
  siteUrl = process.env.SITE_URL ?? '',
  quiet = false,
} = {}) {
  const { ok, config, errors } = loadConfig({ configPath, rootDir });
  if (!ok) {
    const lines = errors.map((e) => `  - ${[e.line ? `line ${e.line}` : null, e.path].filter(Boolean).join(', ')}: ${e.message}`);
    throw new Error(`config.json has problems — run "npm run validate" for details:\n${lines.join('\n')}`);
  }
  siteUrl = (siteUrl || config.site.url || '').trim();
  if (siteUrl && !siteUrl.endsWith('/')) siteUrl += '/';

  rmSync(outDir, { recursive: true, force: true });
  const assetsOut = path.join(outDir, 'assets');
  mkdirSync(assetsOut, { recursive: true });

  cpSync(path.join(rootDir, 'assets'), assetsOut, { recursive: true });
  const css = readFileSync(path.join(ROOT_DIR, 'src/styles/main.css'), 'utf8');
  const js = readFileSync(path.join(ROOT_DIR, 'src/client/app.js'), 'utf8');
  writeFileSync(path.join(assetsOut, 'main.css'), css);
  writeFileSync(path.join(assetsOut, 'app.js'), js);
  const fontsCss = buildFonts(path.join(assetsOut, 'fonts'));
  writeFileSync(path.join(assetsOut, 'fonts.css'), fontsCss);

  const version = createHash('sha256').update(css).update(js).update(fontsCss).digest('hex').slice(0, 10);

  const events = config.features.events ? visibleEvents(config) : [];
  const audienceCalendars = audienceSets(events);

  for (const lang of config.site.languages) {
    const pageDir = path.join(outDir, pagePath(lang, config));
    mkdirSync(pageDir, { recursive: true });
    writeFileSync(path.join(pageDir, 'index.html'), renderPage({ config, lang, siteUrl, version, audienceCalendars }));
    writeCalendars({ config, lang, events, audienceCalendars, outDir, siteUrl });
  }
  writeFileSync(path.join(outDir, '404.html'), render404(config, siteUrl, version));

  if (!quiet) {
    const pages = config.site.languages.map((l) => `/${pagePath(l, config)}`).join(', ');
    console.log(`✔ Built ${config.site.languages.length} page(s) (${pages}) into ${path.relative(process.cwd(), outDir) || '.'}${siteUrl ? ` for ${siteUrl}` : ''}`);
  }
  return { config, outDir, version };
}

function buildFonts(fontsOut) {
  mkdirSync(fontsOut, { recursive: true });
  const blocks = [];
  for (const [pkg, subsets] of FONTS) {
    const dir = path.join(ROOT_DIR, 'node_modules/@fontsource', pkg);
    for (const subset of subsets) {
      const cssFile = path.join(dir, `${subset}.css`);
      if (!existsSync(cssFile)) throw new Error(`Missing font file ${cssFile}. Run "npm ci" first.`);
      let block = readFileSync(cssFile, 'utf8');
      for (const [, file] of block.matchAll(/url\(\.\/files\/([^)]+)\)/g)) {
        cpSync(path.join(dir, 'files', file), path.join(fontsOut, file));
      }
      block = block
        .replace(/url\(\.\/files\//g, 'url(fonts/')
        // Older Android browsers ignore the unquoted format(woff2) keyword.
        .replace(/format\((woff2?)\)/g, "format('$1')");
      blocks.push(block.trim());
    }
  }
  return `/* Fonts from @fontsource (SIL Open Font License). Each file downloads only when its characters are used. */\n${blocks.join('\n')}\n`;
}

/** Lists the invite-code combinations that reveal extra events, e.g. ["family", "family_friends", "friends"]. */
function audienceSets(events) {
  const codes = [...new Set(events.flatMap((e) => e.audiences ?? []))].sort();
  if (codes.length === 0) return [];
  if (codes.length > MAX_AUDIENCE_COMBINATIONS) return codes;
  const sets = [];
  for (let mask = 1; mask < 1 << codes.length; mask++) {
    sets.push(codes.filter((_, i) => mask & (1 << i)).join('_'));
  }
  return sets.sort();
}

function writeCalendars({ config, lang, events, audienceCalendars, outDir, siteUrl }) {
  const dir = path.join(outDir, 'calendar', lang);
  mkdirSync(dir, { recursive: true });
  const host = siteUrl ? new URL(siteUrl).host : 'wedding-invite';
  const pageUrl = siteUrl ? siteUrl + pagePath(lang, config) : '';
  const name = t(config.site.title, lang);
  const stamp = new Date();

  const toIcsEvent = (event) => {
    const venue = config.venues[event.venue];
    const description = [t(event.description, lang), venue.map_url].filter(Boolean).join('\n\n');
    return {
      uid: `${event.id}@${host}`,
      start: event.start,
      end: event.end,
      title: t(event.title, lang),
      description,
      location: venueText(venue, lang),
      url: pageUrl ? `${pageUrl}#event-${event.id}` : '',
    };
  };

  for (const event of events) {
    writeFileSync(path.join(dir, `${event.id}.ics`), buildIcs({ name, events: [toIcsEvent(event)], stamp }));
  }
  const isPublic = (e) => !(e.audiences ?? []).length;
  writeFileSync(path.join(dir, 'all.ics'), buildIcs({ name, events: events.filter(isPublic).map(toIcsEvent), stamp }));
  for (const key of audienceCalendars) {
    const codes = key.split('_');
    const included = events.filter((e) => isPublic(e) || e.audiences.some((a) => codes.includes(a)));
    writeFileSync(path.join(dir, `all-${key}.ics`), buildIcs({ name, events: included.map(toIcsEvent), stamp }));
  }
}

function render404(config, siteUrl, version) {
  const lang = config.site.default_language;
  const home = siteUrl || '/';
  const title = t(config.site.title, lang);
  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${escapeHtml(title)}</title>
<meta http-equiv="refresh" content="4; url=${escapeHtml(home)}">
<link rel="stylesheet" href="${escapeHtml(home)}assets/main.css?v=${version}">
<style>:root{--primary:${config.theme.primary};--accent:${config.theme.accent};--bg:${config.theme.background};--surface:${config.theme.surface};--text:${config.theme.text}}</style>
</head>
<body>
<main class="section not-found">
<h1>${escapeHtml(title)}</h1>
<p>This page doesn't exist. Taking you to the invitation…</p>
<p><a class="btn btn-primary" href="${escapeHtml(home)}">Open the invitation</a></p>
</main>
</body>
</html>
`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  try {
    build();
  } catch (err) {
    console.error(`\n✖ Build failed.\n${err.message}\n`);
    process.exit(1);
  }
}
