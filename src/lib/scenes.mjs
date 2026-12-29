// Story scenes: src/story/<chapter id>/scene.html (+ scene.css), animated by the reader's scroll.
// The build inlines each scene into its chapter and bundles its CSS. These checks keep one scene
// from breaking the page or another scene: one root element, no scripts, CSS scoped to the scene.
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const TAG_RE = /<(\/?)([A-Za-z][\w:.-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g;
const ATTR_RE = /([^\s=/>"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>"']+)))?/g;
const URL_ATTRS = new Set(['src', 'href', 'xlink:href', 'poster']);
const GROUPING_AT_RULES = new Set(['media', 'supports', 'container', 'layer', 'document', '-moz-document', 'starting-style']);
const KEYFRAMES_RE = /^@(?:-[a-z]+-)?keyframes\s+(?:"([^"]+)"|'([^']+)'|([^\s{]+))/i;

const stripHtmlComments = (text) => text.replace(/<!--[\s\S]*?-->/g, '');
const stripCssComments = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '');

function parseAttrs(text) {
  const attrs = {};
  for (const m of text.matchAll(ATTR_RE)) attrs[m[1].toLowerCase()] = m[2] ?? m[3] ?? m[4] ?? '';
  return attrs;
}

const posterOf = (value) => (/^\s*(?:0|1|0?\.\d+|1\.0*|0\.\d*)\s*$/.test(value ?? '') ? Number(value) : NaN);
const pOfStyle = (style) => {
  const m = /(?:^|;)\s*--p\s*:\s*([^;]*)/.exec(style ?? '');
  return m ? posterOf(m[1]) : NaN;
};
const TRACK_MIN = 1.5;
const TRACK_MAX = 4;
const trackOf = (value) => {
  const n = /^\s*(?:\d+\.?\d*|\.\d+)\s*$/.test(value) ? Number(value) : NaN;
  return n >= TRACK_MIN && n <= TRACK_MAX ? n : NaN;
};

/** URLs that point into the site's assets folder, from tag attributes, srcset and inline-style url()s. */
function assetUrlsInTag(attrs) {
  const urls = [];
  for (const [name, value] of Object.entries(attrs)) {
    if (URL_ATTRS.has(name)) urls.push(value.trim());
    else if (name === 'srcset') value.split(',').forEach((part) => urls.push(part.trim().split(/\s+/)[0]));
    else if (name === 'style') urls.push(...cssUrls(value));
  }
  return urls.filter(Boolean);
}

function cssUrls(css) {
  return [...css.matchAll(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s]*))\s*\)/g)].map((m) => (m[1] ?? m[2] ?? m[3]).trim());
}

/** Finds the end of a { … } block, skipping strings. `open` is the index of the "{". */
function matchBrace(css, open) {
  let depth = 0;
  for (let i = open; i < css.length; i++) {
    const c = css[i];
    if (c === '"' || c === "'") {
      const end = css.indexOf(c, i + 1);
      if (end < 0) return -1;
      i = end;
    } else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return i;
  }
  return -1;
}

/** Splits a selector list on top-level commas (not inside :is(…), [attr="a,b"] and the like). */
function splitSelectors(prelude) {
  const parts = [];
  let depth = 0;
  let quote = '';
  let start = 0;
  for (let i = 0; i < prelude.length; i++) {
    const c = prelude[i];
    if (quote) {
      if (c === quote) quote = '';
    } else if (c === '"' || c === "'") quote = c;
    else if (c === '(' || c === '[') depth++;
    else if (c === ')' || c === ']') depth--;
    else if (c === ',' && depth === 0) {
      parts.push(prelude.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(prelude.slice(start));
  return parts.map((s) => s.trim().replace(/\s+/g, ' '));
}

/**
 * Checks that every selector in a stylesheet contains .scene--<id>.
 * @returns {{ problems: string[], keyframes: string[], urls: string[] }}
 */
export function checkSceneCss(source, id) {
  const css = stripCssComments(source);
  const scope = new RegExp(`\\.scene--${id}(?![\\w-])`);
  const problems = [];
  const keyframes = [];

  const statement = (text) => {
    if (/^@import\b/i.test(text)) problems.push('@import is not supported. Put the CSS in scene.css itself.');
    else if (text && !text.startsWith('@')) problems.push(`"${text.slice(0, 40)}" is outside any rule (a missing "{"?).`);
  };

  const walk = (from, to) => {
    let i = from;
    while (i < to) {
      const brace = css.indexOf('{', i);
      const semi = css.indexOf(';', i);
      const close = css.indexOf('}', i);
      if (brace < 0 || brace >= to) {
        const rest = css.slice(i, to).trim();
        if (rest.includes('}')) problems.push('there is an extra "}".');
        else if (rest) statement(rest);
        return;
      }
      if (semi >= 0 && semi < brace && (close < 0 || semi < close)) {
        statement(css.slice(i, semi).trim());
        i = semi + 1;
        continue;
      }
      if (close >= 0 && close < brace) {
        problems.push('there is an extra "}".');
        i = close + 1;
        continue;
      }
      const end = matchBrace(css, brace);
      if (end < 0 || end > to) {
        problems.push('a "{" is never closed with "}".');
        return;
      }
      const prelude = css.slice(i, brace).trim();
      if (prelude.startsWith('@')) {
        const name = /^@([\w-]+)/.exec(prelude)?.[1].toLowerCase() ?? '';
        const kf = KEYFRAMES_RE.exec(prelude);
        if (kf) keyframes.push(kf[1] ?? kf[2] ?? kf[3]);
        else if (name === 'scope') {
          if (!scope.test(prelude)) problems.push(`"${prelude}" must be scoped to .scene--${id}.`);
        } else if (GROUPING_AT_RULES.has(name)) walk(brace + 1, end);
      } else {
        for (const selector of splitSelectors(prelude)) {
          if (!scope.test(selector)) problems.push(`the selector "${selector}" must include .scene--${id}, so it can only style this scene.`);
        }
      }
      i = end + 1;
    }
  };
  walk(0, css.length);
  return { problems, keyframes, urls: cssUrls(css) };
}

/**
 * Checks a scene.html against the scene contract.
 * @returns {{ problems: string[], poster: number, track: number | null, ids: string[], urls: string[], styles: string[] }}
 *   track is the scroll track's height in screens from data-track, or null when the scene doesn't set it.
 */
export function checkSceneHtml(source, id) {
  const text = stripHtmlComments(source);
  const problems = [];
  const ids = [];
  const urls = [];
  const styles = [];
  const stack = [];
  let roots = 0;
  let root = null;
  let last = 0;

  const outside = (chunk) => {
    const stray = chunk.trim();
    if (stray && stack.length === 0) problems.push(`only one element is allowed at the top level, but found "${stray.slice(0, 40)}" outside it.`);
  };

  for (const m of text.matchAll(TAG_RE)) {
    outside(text.slice(last, m.index));
    last = m.index + m[0].length;
    const [, closing, rawName, attrText] = m;
    const name = rawName.toLowerCase();
    if (closing) {
      const open = stack.pop();
      if (open !== name) {
        problems.push(open ? `</${name}> closes <${open}>. Check that every tag is closed in order.` : `</${name}> has no matching <${name}>.`);
        if (open) stack.push(open);
      }
      continue;
    }
    if (stack.length === 0) {
      roots++;
      if (roots === 1) root = { name, attrs: parseAttrs(attrText) };
    }
    const attrs = parseAttrs(attrText);
    if (name === 'script') problems.push('<script> is not allowed. Scenes are animated only by the --p value.');
    for (const [attr, value] of Object.entries(attrs)) {
      if (/^on/.test(attr)) problems.push(`the ${attr}="…" attribute is not allowed (no scripts in scenes).`);
      if (/^\s*javascript:/i.test(value)) problems.push(`the ${attr} attribute uses "javascript:", which is not allowed.`);
    }
    if (attrs.id) ids.push(attrs.id);
    urls.push(...assetUrlsInTag(attrs));
    const selfClosing = /\/\s*$/.test(attrText);
    if (name === 'style' && !selfClosing) {
      const end = text.toLowerCase().indexOf('</style', last);
      styles.push(text.slice(last, end < 0 ? text.length : end));
    }
    if (!VOID_TAGS.has(name) && !selfClosing) stack.push(name);
  }
  outside(text.slice(last));
  if (stack.length) problems.push(`<${stack.at(-1)}> is never closed.`);

  const rootExample = `<div class="scene scene--${id}" data-poster="0.5" style="--p:0.5">`;
  if (roots === 0) problems.push(`it has no elements. Start it with ${rootExample}.`);
  else if (roots > 1) problems.push(`it has ${roots} top-level elements. Wrap everything in one ${rootExample}…</div>.`);

  let poster = NaN;
  let track = null;
  if (root) {
    const classes = (root.attrs.class ?? '').split(/\s+/);
    if (root.name !== 'div' || !classes.includes('scene') || !classes.includes(`scene--${id}`)) {
      problems.push(`the top-level element must be ${rootExample} (class "scene scene--${id}").`);
    }
    poster = posterOf(root.attrs['data-poster']);
    if (Number.isNaN(poster)) {
      problems.push(`data-poster must be a number from 0 to 1, like data-poster="0.5" (found ${JSON.stringify(root.attrs['data-poster'] ?? '')}).`);
    } else if (pOfStyle(root.attrs.style) !== poster) {
      problems.push(`style must set --p to the poster value: style="--p:${root.attrs['data-poster'].trim()}".`);
    }
    if ('data-track' in root.attrs) {
      track = trackOf(root.attrs['data-track']);
      if (Number.isNaN(track)) {
        problems.push(`data-track must be a number of screens from ${TRACK_MIN} to ${TRACK_MAX}, like data-track="2.5", or left out for 2 (found ${JSON.stringify(root.attrs['data-track'])}).`);
      }
    }
  }
  return { problems, poster, track, ids, urls, styles };
}

/** Problems with asset links: a leading slash breaks on GitHub Pages; assets/… files must exist. */
function checkUrls(urls, rootDir) {
  const problems = [];
  for (const url of new Set(urls)) {
    if (/^\/(?!\/)/.test(url)) {
      problems.push(`"${url}" starts with "/". Use a path without the leading slash, like "${url.replace(/^\/+/, '')}".`);
    } else if (url.startsWith('assets/')) {
      const rel = url.split(/[?#]/)[0];
      const file = path.join(rootDir, rel);
      if (rel.includes('..') || !existsSync(file) || !statSync(file).isFile()) {
        problems.push(`the file "${rel}" does not exist (file names are case-sensitive).`);
      }
    }
  }
  return problems;
}

/**
 * Loads the scenes for the given chapter ids. Chapters without src/story/<id>/scene.html are skipped
 * (they are left out of the page until their scene lands).
 * @param {object} opts
 * @param {string} opts.scenesDir Folder holding one sub-folder per chapter id.
 * @param {string} opts.rootDir Site folder holding assets/.
 * @param {string[]} opts.ids Chapter ids to look for.
 * @param {string} [opts.pageCss] The site's own CSS, to catch @keyframes names a scene would override.
 * @returns {{ scenes: Record<string, { html: string, css: string, poster: number, track: number | null }>, errors: string[] }}
 */
export function loadScenes({ scenesDir, rootDir, ids, pageCss = '' }) {
  const scenes = {};
  const errors = [];
  const label = (file) => path.relative(process.cwd(), file) || file;
  const idOwners = new Map();
  const keyframeOwners = new Map(checkSceneCss(pageCss, 'site').keyframes.map((name) => [name, 'src/styles/main.css']));

  for (const id of ids) {
    const htmlFile = path.join(scenesDir, id, 'scene.html');
    const cssFile = path.join(scenesDir, id, 'scene.css');
    if (!existsSync(htmlFile)) continue;
    const htmlText = readFileSync(htmlFile, 'utf8');
    const cssText = existsSync(cssFile) ? readFileSync(cssFile, 'utf8') : '';
    const report = (file, list) => list.forEach((p) => errors.push(`${label(file)}: ${p}`));

    const markup = checkSceneHtml(htmlText, id);
    const style = checkSceneCss(cssText, id);
    const inline = markup.styles.map((s) => checkSceneCss(s, id));
    report(htmlFile, [...markup.problems, ...inline.flatMap((s) => s.problems.map((p) => `in <style>, ${p}`)), ...checkUrls([...markup.urls, ...inline.flatMap((s) => s.urls)], rootDir)]);
    report(cssFile, [...style.problems, ...checkUrls(style.urls, rootDir)]);

    for (const elementId of new Set(markup.ids)) {
      if (idOwners.has(elementId)) report(htmlFile, [`id="${elementId}" is also used in ${idOwners.get(elementId)}. Ids must be unique on the page; prefix them, like id="${id}-${elementId}".`]);
      else idOwners.set(elementId, label(htmlFile));
    }
    for (const name of new Set([...style.keyframes, ...inline.flatMap((s) => s.keyframes)])) {
      if (keyframeOwners.has(name)) report(cssFile, [`@keyframes ${name} is also defined in ${keyframeOwners.get(name)}. Give it a unique name, like ${id}-${name}.`]);
      else keyframeOwners.set(name, label(cssFile));
    }

    scenes[id] = { html: htmlText.trim(), css: cssText.trim(), poster: markup.poster, track: markup.track, ids: [...new Set(markup.ids)] };
  }
  return { scenes, errors };
}

/** Points the scene's assets/… links at the right place for a page (e.g. ../assets/… on /ta/). */
export function localizeSceneHtml(markup, assetsBase) {
  const fix = (url) => (url.startsWith('assets/') ? assetsBase + url.slice('assets/'.length) : url);
  const tags = stripHtmlComments(markup).replace(TAG_RE, (tag, closing, name, attrText) => {
    if (closing) return tag;
    let attrs = attrText.replace(ATTR_RE, (whole, attr, dq, sq, bare) => {
      const key = attr.toLowerCase();
      const value = dq ?? sq ?? bare;
      if (value == null) return whole;
      let next = value;
      if (URL_ATTRS.has(key)) next = fix(value.trim());
      else if (key === 'srcset') next = value.split(',').map((part) => part.trim().replace(/^\S+/, fix)).join(', ');
      else if (key === 'style') next = rewriteCssUrls(value, fix);
      if (next === value) return whole;
      const q = dq != null ? '"' : sq != null ? "'" : '"';
      return `${attr}=${q}${next}${q}`;
    });
    if (name.toLowerCase() === 'img') {
      if (!/\sloading\s*=/i.test(attrs)) attrs = attrs.replace(/\s*(\/?)\s*$/, ' loading="lazy"$1');
      if (!/\sdecoding\s*=/i.test(attrs)) attrs = attrs.replace(/\s*(\/?)\s*$/, ' decoding="async"$1');
    }
    return `<${name}${attrs}>`;
  });
  return tags.replace(/(<style\b[^>]*>)([\s\S]*?)(<\/style)/gi, (whole, open, css, close) => open + rewriteCssUrls(css, fix) + close);
}

/** scene.css is bundled into assets/main.css, so assets/x.png becomes x.png relative to it. */
export function bundleSceneCss(css, id) {
  const body = rewriteCssUrls(stripCssComments(css), (url) => (url.startsWith('assets/') ? url.slice('assets/'.length) : url)).trim();
  return body ? `\n/* ---- scene: ${id} (src/story/${id}/scene.css) */\n${body}\n` : '';
}

function rewriteCssUrls(css, fix) {
  return css.replace(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s]*))\s*\)/g, (whole, dq, sq, bare) => {
    const value = (dq ?? sq ?? bare).trim();
    const next = fix(value);
    if (next === value) return whole;
    return dq != null ? `url("${next}")` : sq != null ? `url('${next}')` : `url(${next})`;
  });
}
