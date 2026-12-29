import { t, paragraphs, formatLongDate, formatDate, formatTimeRange, formatDateTimeRange, spansDays } from './i18n.mjs';
import { googleCalendarUrl } from './ics.mjs';
import { LANGUAGE_NAMES } from './config.mjs';
import { localizeSceneHtml } from './scenes.mjs';

// ----------------------------------------------------------- HTML templating

class Raw {
  constructor(value) {
    this.value = value;
  }
  toString() {
    return this.value;
  }
}

export const raw = (value) => new Raw(String(value));

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (c) => ESCAPES[c]);

function renderValue(value) {
  if (value == null || value === false || value === true) return '';
  if (value instanceof Raw) return value.value;
  if (Array.isArray(value)) return value.map(renderValue).join('');
  return escapeHtml(value);
}

/** Tagged template that escapes every interpolated value unless wrapped in raw() or html``. */
export function html(strings, ...values) {
  let out = strings[0];
  values.forEach((value, i) => {
    out += renderValue(value) + strings[i + 1];
  });
  return new Raw(out);
}

/** Serialises data for <script type="application/json"> without letting it close the tag. */
export function jsonForScript(data) {
  return JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

// ------------------------------------------------------------------- helpers

const OG_LOCALES = { en: 'en_IN', ta: 'ta_IN', te: 'te_IN' };

export function pagePath(lang, config) {
  return lang === config.site.default_language ? '' : `${lang}/`;
}

/** A relative link from the page for `lang` to a site path like "assets/app.js". */
function makeHref(lang, config) {
  const prefix = pagePath(lang, config) ? '../' : './';
  return (sitePath) => (/^https?:\/\//.test(sitePath) ? sitePath : `${prefix}${sitePath}`);
}

const ensureSlash = (url) => (url.endsWith('/') ? url : `${url}/`);

export function monogramOf(config) {
  if (config.couple.monogram) return config.couple.monogram;
  const initial = (value) => (t(value, 'en').match(/\p{L}/u) ?? [''])[0].toUpperCase();
  const [first, second] = coupleOrder(config);
  return `${initial(config.couple[first])} & ${initial(config.couple[second])}`;
}

function coupleOrder(config) {
  return config.couple.order === 'groom_first' ? ['groom', 'bride'] : ['bride', 'groom'];
}

/** Events that are switched on, in date order. */
export function visibleEvents(config) {
  return config.events.items
    .filter((e) => e.show !== false)
    .slice()
    .sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
}

export function venueText(venue, lang) {
  return [t(venue.name, lang), t(venue.address, lang)].filter(Boolean).join(', ');
}

function audienceAttrs(event) {
  const audiences = event.audiences ?? [];
  return audiences.length ? raw(` data-audiences="${escapeHtml(audiences.join(' '))}" hidden`) : '';
}

function para(text, className) {
  return paragraphs(text).map((p) => html`<p${className ? raw(` class="${className}"`) : ''}>${p}</p>`);
}

const divider = () => html`<div class="divider" aria-hidden="true"></div>`;

/** The date and time of an event for display: { date, time }; date is empty when it spans several days. */
function eventWhen(event, { lang, tz, L }) {
  const multiDay = spansDays(event.start, event.end, tz);
  return {
    date: multiDay ? '' : formatLongDate(event.start, lang, tz),
    time: L(event.time_label) || (multiDay ? formatDateTimeRange(event.start, event.end, lang, tz) : formatTimeRange(event.start, event.end, lang, tz)),
  };
}

// --------------------------------------------------------------- page render

/**
 * @param {object} opts
 * @param {object} opts.config Validated config.
 * @param {string} opts.lang
 * @param {string} [opts.siteUrl] Absolute base URL of the site, if known (for link previews).
 * @param {string} opts.version Cache-busting token for CSS/JS.
 * @param {Record<string,string[]>} opts.audienceCalendars Map of audience-set key → available "all" calendar.
 * @param {Record<string,{html:string}>} [opts.scenes] Story scenes by chapter id (see src/lib/scenes.mjs).
 */
export function renderPage({ config, lang, siteUrl = '', version, audienceCalendars = {}, scenes = {} }) {
  const { site, features, theme } = config;
  const tz = site.timezone;
  const href = makeHref(lang, config);
  const L = (value) => t(value, lang);
  const ctx = { config, lang, tz, href, L, scenes };

  const base = siteUrl ? ensureSlash(siteUrl) : '';
  const canonical = base ? base + pagePath(lang, config) : '';
  const ogImage = site.og_image ? (/^https:\/\//.test(site.og_image) ? site.og_image : base ? base + site.og_image : '') : '';
  const title = L(site.title);
  const description = L(site.description);

  const events = features.events ? visibleEvents(config) : [];
  const countdownEvent = config.events.items.find((e) => e.id === config.countdown.target_event);

  const head = html`
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<script>document.documentElement.classList.add('js')</script>
<title>${title}</title>
<meta name="description" content="${description}">
${site.allow_search_engines ? '' : html`<meta name="robots" content="noindex, nofollow">`}
<meta name="theme-color" content="${theme.primary}">
<meta name="format-detection" content="telephone=no">
<meta property="og:type" content="website">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${description}">
<meta property="og:locale" content="${OG_LOCALES[lang]}">
${site.languages.filter((l) => l !== lang).map((l) => html`<meta property="og:locale:alternate" content="${OG_LOCALES[l]}">\n`)}
${canonical ? html`<meta property="og:url" content="${canonical}">\n<link rel="canonical" href="${canonical}">` : ''}
${ogImage ? html`<meta property="og:image" content="${ogImage}">\n<meta property="og:image:alt" content="${title}">` : ''}
<meta name="twitter:card" content="${ogImage ? 'summary_large_image' : 'summary'}">
${base ? site.languages.map((l) => html`<link rel="alternate" hreflang="${l}" href="${base + pagePath(l, config)}">\n`) : ''}
<link rel="icon" href="${href('assets/favicon.svg')}" type="image/svg+xml">
<link rel="stylesheet" href="${href(`assets/fonts.css?v=${version}`)}">
<link rel="stylesheet" href="${href(`assets/main.css?v=${version}`)}">
<style>:root{--primary:${theme.primary};--accent:${theme.accent};--bg:${theme.background};--surface:${theme.surface};--text:${theme.text}}</style>`;

  const intro = [renderHero(ctx, countdownEvent), features.family ? renderFamily(ctx) : '', features.countdown && countdownEvent ? renderCountdown(ctx, countdownEvent) : ''];
  const later = [events.length ? renderEvents(ctx, events) : '', features.rsvp ? renderRsvp(ctx, events) : ''].filter(Boolean);
  const chapters = features.story ? config.story.chapters.filter((chapter) => scenes[chapter.id]) : [];

  const body = html`
${renderTopbar(ctx)}
<main id="main">
${interleaveStory(ctx, intro, later, chapters)}
</main>
${renderFooter(ctx)}
${features.music && config.music.url ? html`<audio id="music" src="${href(config.music.url)}" preload="none"${config.music.loop ? raw(' loop') : ''}></audio>` : ''}
<script type="application/json" id="invite-data">${raw(jsonForScript(clientData(ctx, events, audienceCalendars)))}</script>
<script src="${href(`assets/app.js?v=${version}`)}" defer></script>`;

  return `<!doctype html>
<html lang="${lang}">
<head>${head}
</head>
<body class="lang-${lang}${theme.motif && theme.motif !== 'none' ? ` motif-${theme.motif}` : ''}">${body}
</body>
</html>
`.replace(/\n{3,}/g, '\n\n');
}

function renderTopbar({ config, lang, href, L }) {
  const { features, site, music } = config;
  const switcher = features.language_switcher && site.languages.length > 1;
  const musicOn = features.music && music.url;
  if (!switcher && !musicOn) return '';
  const layout = !switcher ? ' topbar-music-only' : musicOn ? ' topbar-with-music' : '';
  return html`
<header class="topbar${layout}">
  ${switcher
    ? html`<nav class="lang-switch" aria-label="${L(config.ui.language)}">
    ${site.languages.map((l) =>
      l === lang
        ? html`<a href="${href(pagePath(l, config))}" lang="${l}" hreflang="${l}" aria-current="page" data-lang-link>${LANGUAGE_NAMES[l]}</a>`
        : html`<a href="${href(pagePath(l, config))}" lang="${l}" hreflang="${l}" data-lang-link>${LANGUAGE_NAMES[l]}</a>`,
    )}
  </nav>`
    : ''}
  ${musicOn
    ? html`<button type="button" class="music-toggle" id="music-toggle" aria-pressed="false" hidden>
    <span class="music-icon" aria-hidden="true"></span><span class="music-label">${L(config.ui.play_music)}</span>
  </button>`
    : ''}
</header>`;
}

function renderHero(ctx, countdownEvent) {
  const { config, lang, tz, href, L } = ctx;
  const { couple, hero, features, venues, ui, theme } = config;
  const [first, second] = coupleOrder(config);
  const schedule = hero.show_schedule === false ? [] : visibleEvents(config);
  const sharedVenue = schedule.length && schedule.every((e) => e.venue === schedule[0].venue) ? venues[schedule[0].venue] : null;
  const dateLabel = L(hero.date_label) || (countdownEvent ? formatLongDate(countdownEvent.start, lang, tz) : '');
  const garlands = theme.motif === 'garlands';
  const knot = garlands || theme.motif === 'kolam';

  const name = (who) => {
    const prefix = L(couple[`${who}_prefix`]);
    return html`<span class="name">${prefix ? html`<span class="name-prefix">${prefix}</span> ` : ''}${L(couple[who])}</span>`;
  };

  const scheduleList = html`
    <ul class="schedule">
      ${schedule.map((event) => {
        const { date, time } = eventWhen(event, ctx);
        return html`
      <li class="schedule-item"${audienceAttrs(event)}>
        <p class="schedule-title">${L(event.title)}</p>
        <p class="schedule-when">${date ? html`<time datetime="${event.start}">${date}</time><span class="schedule-sep" aria-hidden="true"> | </span>` : ''}<span class="schedule-time">${time}</span></p>
        ${sharedVenue ? '' : html`<p class="schedule-venue">${venueText(venues[event.venue], lang)}</p>`}
      </li>`;
      })}
    </ul>`;

  const venueBlock = sharedVenue
    ? html`
    <div class="hero-venue">
      <p class="hero-venue-label">${L(ui.venue)}</p>
      <p class="hero-venue-name">${L(sharedVenue.name)}</p>
      ${L(sharedVenue.address) ? html`<p>${L(sharedVenue.address)}</p>` : ''}
      ${L(sharedVenue.landmark) ? html`<p>(${L(sharedVenue.landmark)})</p>` : ''}
      ${sharedVenue.map_url ? html`<p class="hero-map"><a href="${sharedVenue.map_url}" target="_blank" rel="noopener">${L(ui.open_in_maps)}</a></p>` : ''}
    </div>`
    : '';

  // Both families, laid out the same way. A label is left out when every line under it is empty.
  const lines = (...values) => values.map(L).filter(Boolean);
  const parents = lines(hero.bride_parents, hero.groom_parents);
  const grandparents = lines(hero.bride_grandparents, hero.groom_grandparents);
  const siblings = lines(hero.compliments_names, hero.compliments_names_2);
  const label = (value, cls) => (L(value) ? html`<p class="${cls}">${L(value)}</p>` : '');
  // A long line wraps only between people (before an "&", after a comma), never between "Sri" and a name.
  const people = (line) => line.split(/ (?=& )|(?<=,) /).map((part, i) => html`${i ? ' ' : ''}<span class="together">${part}</span>`);
  const families = parents.length || grandparents.length || siblings.length
    ? html`
    ${divider()}
    <div class="families">
      ${parents.length ? html`${label(hero.families_from, 'families-from')}
      ${parents.map((line, i) => html`${i ? html`<p class="parents-amp">&amp;</p>` : ''}<p class="parents">${people(line)}</p>`)}` : ''}
      ${grandparents.length ? html`${label(hero.blessings_from, 'families-label')}
      ${grandparents.map((line) => html`<p class="grandparents">${people(line)}</p>`)}` : ''}
      ${siblings.length ? html`${label(hero.compliments_from, 'families-label')}
      <p class="compliments-names">${siblings.map((names, i) => html`${i ? ' ' : ''}<span class="together">${names}${i < siblings.length - 1 ? html`&nbsp;<span class="names-sep" aria-hidden="true">·</span><span class="visually-hidden">,</span>` : ''}</span>`)}</p>` : ''}
    </div>`
    : '';

  const portrait = couple.illustration
    ? html`<img class="couple-illustration" src="${href(couple.illustration)}" alt="${L(couple.illustration_alt)}" decoding="async">`
    : html`<div class="monogram" aria-hidden="true"><span>${monogramOf(config)}</span></div>`;

  return html`
<section class="hero" aria-labelledby="couple-names">
  ${garlands ? html`<div class="swag" aria-hidden="true"></div>` : ''}
  <div class="hero-frame">
    ${knot ? html`<div class="knot" aria-hidden="true"></div>` : ''}
    ${features.blessing && L(config.blessing) ? html`<p class="blessing">${L(config.blessing)}</p>` : ''}
    ${L(hero.eyebrow) ? html`<p class="eyebrow">${L(hero.eyebrow)}</p>` : ''}
    ${L(hero.invitation) ? html`<p class="invitation">${L(hero.invitation)}</p>` : ''}
    <h1 id="couple-names" class="couple-names">
      ${name(first)} <span class="amp" aria-hidden="true">&amp;</span><span class="visually-hidden"> &amp; </span>&nbsp;${name(second)}
    </h1>
    ${divider()}
    ${schedule.length
      ? html`${scheduleList}${venueBlock ? html`${divider()}${venueBlock}` : ''}`
      : html`${dateLabel ? html`<p class="hero-date">${dateLabel}</p>` : ''}
    ${L(hero.location) ? html`<p class="hero-location">${L(hero.location)}</p>` : ''}`}
    ${families}
    ${couple.hashtag ? html`<p class="hashtag">${couple.hashtag}</p>` : ''}
  </div>
  <div class="hero-foot">
    ${garlands ? html`<span class="lamp lamp-left" aria-hidden="true"></span>` : ''}
    ${portrait}
    ${garlands ? html`<span class="lamp lamp-right" aria-hidden="true"></span>` : ''}
  </div>
</section>`;
}

function renderFamily({ config, L }) {
  const { family, couple } = config;
  const person = (who) => html`
    <div class="family-person">
      <p class="family-name">${L(couple[who])}</p>
      ${L(family[`${who}_parents_line`]) ? html`<p>${L(family[`${who}_parents_line`])}</p>` : ''}
      ${L(family[`${who}_extra_line`]) ? html`<p class="family-extra">${L(family[`${who}_extra_line`])}</p>` : ''}
    </div>`;
  const [first, second] = coupleOrder(config);
  return html`
<section class="section family" aria-labelledby="family-heading">
  <h2 id="family-heading">${L(family.heading)}</h2>
  ${para(L(family.invitation), 'family-invitation')}
  ${person(first)}
  <p class="family-amp" aria-hidden="true">&amp;</p>
  ${person(second)}
  ${divider()}
  ${para(L(family.closing), 'family-closing')}
</section>`;
}

function renderCountdown({ config, L }, event) {
  const { countdown, ui } = config;
  const unit = (name, label) => html`<div class="countdown-unit"><span class="countdown-num" data-unit="${name}">00</span><span class="countdown-label">${L(label)}</span></div>`;
  return html`
<section class="section countdown" id="countdown" aria-labelledby="countdown-heading" data-target="${event.start}" hidden>
  <h2 id="countdown-heading">${L(countdown.heading)}</h2>
  <div class="countdown-grid">
    ${unit('days', ui.countdown_days)}${unit('hours', ui.countdown_hours)}${unit('minutes', ui.countdown_minutes)}${unit('seconds', ui.countdown_seconds)}
  </div>
  <p class="countdown-done" hidden>${L(countdown.after_message)}</p>
</section>`;
}

/**
 * The story has no section of its own: each chapter with a scene is a window between the content
 * sections, and its scene is the page background while the window passes (see the story part of
 * main.css and app.js). Chapters without a scene are left out until theirs lands. Windows are spread
 * over the gaps before each later section (events, RSVP), earlier gaps taking any extra, so with three
 * two play after the hero and the last one leads into the RSVP; with two, one leads into each.
 */
function interleaveStory(ctx, intro, later, chapters) {
  const windows = chapters.map((chapter) => renderChapter(chapter, { href: ctx.href, L: ctx.L, scene: ctx.scenes[chapter.id] }));
  const gaps = Math.max(later.length, 1);
  const blocks = [...intro];
  let next = 0;
  for (let gap = 0; gap < gaps; gap++) {
    const count = Math.floor(windows.length / gaps) + (gap < windows.length % gaps ? 1 : 0);
    blocks.push(...windows.slice(next, next + count));
    next += count;
    if (later[gap]) blocks.push(later[gap]);
  }
  return blocks;
}

/**
 * A chapter is a window: its title as a caption and its animated scene. With JavaScript the scene is
 * fixed behind the page, covering the screen; without it, it is a 4:5 framed poster in the page.
 */
function renderChapter(chapter, { href, L, scene }) {
  const alt = L(chapter.image_alt);
  const label = alt ? html` role="img" aria-label="${alt}"` : raw(' aria-hidden="true"');
  const track = scene.track ? raw(` style="--track:${scene.track}"`) : '';
  return html`
<figure class="story-window" id="story-${chapter.id}" data-story-window${track}>
  <figcaption class="story-caption"><span>${L(chapter.title)}</span></figcaption>
  <div class="story-backdrop">
    <div class="story-frame"${label}>${raw(localizeSceneHtml(scene.html, href('assets/')))}</div>
  </div>
</figure>`;
}

function renderEvents(ctx, events) {
  const { config, lang, tz, href, L } = ctx;
  const { ui, venues } = config;
  const publicCount = events.filter((e) => !(e.audiences ?? []).length).length;
  return html`
<section class="section events" aria-labelledby="events-heading">
  <h2 id="events-heading">${L(config.events.heading)}</h2>
  <div class="event-list">
    ${events.map((event) => {
      const venue = venues[event.venue];
      const { date, time } = eventWhen(event, ctx);
      const gcal = googleCalendarUrl({
        title: L(event.title),
        start: event.start,
        end: event.end,
        details: L(event.description),
        location: venueText(venue, lang),
        timeZone: tz,
      });
      return html`
    <article class="event" id="event-${event.id}"${audienceAttrs(event)}>
      <h3>${L(event.title)}</h3>
      <p class="event-when">${date ? html`<time datetime="${event.start}">${date}</time><br>` : ''}<span class="event-time">${time}</span></p>
      ${L(event.description) ? para(L(event.description), 'event-description') : ''}
      <dl class="event-details">
        <div><dt>${L(ui.venue)}</dt><dd><strong>${L(venue.name)}</strong>${L(venue.address) ? html`<br>${L(venue.address)}` : ''}</dd></div>
        ${L(venue.landmark) ? html`<div><dt>${L(ui.landmark)}</dt><dd>${L(venue.landmark)}</dd></div>` : ''}
        ${L(event.dress_code) ? html`<div><dt>${L(ui.dress_code)}</dt><dd>${L(event.dress_code)}</dd></div>` : ''}
      </dl>
      <div class="event-actions">
        ${venue.map_url ? html`<a class="btn" href="${venue.map_url}" target="_blank" rel="noopener">${L(ui.open_in_maps)}</a>` : ''}
        <a class="btn" href="${href(`calendar/${lang}/${event.id}.ics`)}">${L(ui.add_to_calendar)}</a>
        <a class="btn btn-quiet" href="${gcal}" target="_blank" rel="noopener">${L(ui.google_calendar)}</a>
      </div>
    </article>`;
    })}
  </div>
  ${events.length > 1
    ? html`<p class="all-calendar"${publicCount > 1 ? '' : raw(' data-needs-audience hidden')}><a class="btn btn-wide" id="all-calendar" href="${href(`calendar/${lang}/all.ics`)}" data-base="${href(`calendar/${lang}/`)}">${L(ui.add_all_to_calendar)}</a></p>`
    : ''}
</section>`;
}

function renderRsvp({ config, lang, tz, L }, events) {
  const { rsvp } = config;
  const labels = rsvp.labels;
  const fields = rsvp.fields;
  const optional = (mode) => (mode === 'optional' ? html` <span class="optional">${L(labels.optional)}</span>` : '');
  const req = (mode) => (mode === 'required' ? raw(' required aria-required="true"') : '');
  const respondBy = rsvp.deadline && L(rsvp.respond_by) ? L(rsvp.respond_by).replace('{date}', formatDate(rsvp.deadline, lang, tz)) : '';

  const form = html`
  <form class="rsvp-form" id="rsvp-form" novalidate hidden>
    <div class="field">
      <label for="rsvp-name">${L(labels.name)}</label>
      <input id="rsvp-name" name="name" type="text" autocomplete="name" maxlength="100" required aria-required="true">
      <p class="field-error" id="rsvp-name-error" hidden></p>
    </div>
    <fieldset class="field" id="rsvp-attending">
      <legend>${L(labels.attending)}</legend>
      <div class="choice-row">
        <label class="choice"><input type="radio" name="attending" value="yes" required> <span>${L(labels.attending_yes)}</span></label>
        <label class="choice"><input type="radio" name="attending" value="no"> <span>${L(labels.attending_no)}</span></label>
      </div>
      <p class="field-error" hidden></p>
    </fieldset>
    <div class="if-attending" hidden>
      ${fields.guest_count !== 'off'
        ? html`<div class="field">
        <label for="rsvp-guests">${L(labels.guest_count)}${optional(fields.guest_count)}</label>
        <select id="rsvp-guests" name="guests"${req(fields.guest_count)}>
          ${Array.from({ length: rsvp.max_guests }, (_, i) => html`<option value="${i + 1}">${i + 1}</option>`)}
        </select>
      </div>`
        : ''}
      ${fields.events !== 'off' && events.length > 1
        ? html`<fieldset class="field" id="rsvp-events"${fields.events === 'required' ? raw(' data-required') : ''}>
        <legend>${L(labels.events)}${optional(fields.events)}</legend>
        ${events.map(
          (event) => html`<label class="choice"${audienceAttrs(event)}><input type="checkbox" name="events" value="${event.id}"> <span>${L(event.title)}</span></label>`,
        )}
        <p class="field-error" hidden></p>
      </fieldset>`
        : ''}
      ${fields.dietary !== 'off'
        ? html`<div class="field">
        <label for="rsvp-dietary">${L(labels.dietary)}${optional(fields.dietary)}</label>
        <input id="rsvp-dietary" name="dietary" type="text" maxlength="200"${req(fields.dietary)}>
        <p class="field-error" hidden></p>
      </div>`
        : ''}
    </div>
    ${fields.phone !== 'off'
      ? html`<div class="field">
      <label for="rsvp-phone">${L(labels.phone)}${optional(fields.phone)}</label>
      <input id="rsvp-phone" name="phone" type="tel" inputmode="tel" autocomplete="tel" maxlength="30"${req(fields.phone)}>
      <p class="field-error" hidden></p>
    </div>`
      : ''}
    ${fields.message !== 'off'
      ? html`<div class="field">
      <label for="rsvp-message">${L(labels.message)}${optional(fields.message)}</label>
      <textarea id="rsvp-message" name="message" rows="3" maxlength="1000"${req(fields.message)}></textarea>
      <p class="field-error" hidden></p>
    </div>`
      : ''}
    <div class="hp" aria-hidden="true">
      <label>Website <input type="text" name="website" tabindex="-1" autocomplete="off"></label>
    </div>
    <button type="submit" class="btn btn-primary btn-wide">${L(labels.submit)}</button>
    <p class="form-status" role="status" aria-live="polite"></p>
  </form>`;

  return html`
<section class="section rsvp" id="rsvp" aria-labelledby="rsvp-heading">
  <h2 id="rsvp-heading">${L(rsvp.heading)}</h2>
  ${L(rsvp.prompt) ? para(L(rsvp.prompt), 'rsvp-prompt') : ''}
  ${respondBy && rsvp.open ? html`<p class="rsvp-deadline" id="rsvp-deadline">${respondBy}</p>` : ''}
  ${rsvp.open ? form : ''}
  <p class="rsvp-note" id="rsvp-closed"${rsvp.open ? raw(' hidden') : ''}>${L(rsvp.messages.closed)}</p>
  <p class="rsvp-note" id="rsvp-unavailable" hidden>${L(rsvp.messages.unavailable)}</p>
  <div class="rsvp-success" id="rsvp-success" hidden tabindex="-1">
    <p>${L(rsvp.messages.success)}</p>
    <button type="button" class="btn btn-quiet" id="rsvp-again">${L(labels.send_another)}</button>
  </div>
  ${rsvp.open ? html`<noscript><p class="rsvp-note">${L(config.ui.noscript)}</p></noscript>` : ''}
</section>`;
}

function renderFooter({ config, L }) {
  const { couple, ui } = config;
  const [first, second] = coupleOrder(config);
  return html`
<footer class="footer">
  ${divider()}
  ${L(ui.footer) ? html`<p class="footer-text">${L(ui.footer)}</p>` : ''}
  <p class="footer-names">${L(couple[first])} &amp; ${L(couple[second])}</p>
  ${couple.hashtag ? html`<p class="hashtag">${couple.hashtag}</p>` : ''}
</footer>`;
}

function clientData({ config, lang, L }, events, audienceCalendars) {
  const { rsvp, features } = config;
  const messages = Object.fromEntries(Object.entries(rsvp.messages).filter(([k]) => !k.startsWith('_')).map(([k, v]) => [k, L(v)]));
  return {
    lang,
    rsvp: features.rsvp && rsvp.open
      ? {
          endpoint: rsvp.endpoint,
          deadline: rsvp.deadline || null,
          fields: rsvp.fields,
          eventIds: events.map((e) => e.id),
          messages,
          labels: { submit: L(rsvp.labels.submit), sending: L(rsvp.labels.sending) },
        }
      : null,
    music: { play: L(config.ui.play_music), pause: L(config.ui.pause_music) },
    audienceCalendars,
  };
}
