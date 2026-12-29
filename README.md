# Wedding invite

A wedding invitation website in **English, Tamil and Telugu** that you can change from your phone or laptop by editing a single file, [`config.json`](config.json). No coding needed.

- **Live site** (after Step 1): `https://siddartth.github.io/wedding-invite/` · Tamil: `…/ta/` · Telugu: `…/te/`
- **What you can change:** names, family lines, story chapters, events, dates and times, venues and map links, RSVP questions, colours, pictures, music, and which sections show at all. All of it lives in `config.json`, in all three languages.
- **RSVPs** go into a **private Google Sheet** that only you can see.
- **Mistakes can't break the live site.** Every change is checked first. If something is wrong (a missing comma, a bad date), nothing is published and the previous version stays online until you fix it.

There are three one-time steps:

1. [Turn on GitHub Pages](#step-1--turn-on-github-pages) (2 minutes)
2. [Set up RSVPs with a Google Sheet](#step-2--set-up-rsvps-google-sheet--apps-script) (10 minutes)
3. [Edit `config.json`](#step-3--editing-configjson): the part you'll come back to

> [!WARNING]
> **This repository is public.** Anyone can read `config.json` and every earlier version of it. Never put phone numbers, home addresses, guest lists or private notes in it. RSVP answers are safe: they go to your private Google Sheet, not to this repository.

---

## Step 1 — Turn on GitHub Pages

> [!IMPORTANT]
> Do this **before merging the first pull request**. The publishing workflow can't switch Pages on by itself. If Pages is off when the pull request is merged, the first publish fails at the "Read GitHub Pages settings" step.

1. Open the repository on GitHub and click **Settings** (top bar).
2. In the left sidebar, under *Code and automation*, click **Pages**.
3. Under **Build and deployment → Source**, choose **GitHub Actions**. That's all: there's nothing to save and no workflow to pick.
4. Merge the pull request (or make any commit to `main`). Open the **Actions** tab and watch **Check & publish invite** run. A green ✓ after a minute or two means the site is live at `https://siddartth.github.io/wedding-invite/`. The address is also shown at the top of **Settings → Pages**.

**Merged before changing the setting?** Do step 3, then open **Actions**, click the failed run, and press **Re-run all jobs**.

---

## Step 2 — Set up RSVPs (Google Sheet + Apps Script)

Guests' answers go into a Google Sheet that stays private. A small script, [`apps-script/Code.gs`](apps-script/Code.gs), receives each RSVP and adds it as a row. The script can only *add* rows; it never sends the sheet's contents to anyone.

Until you finish this step, the site shows "Online RSVP will open soon" instead of the form.

### 2a. Create the sheet and the script

1. Using the Google account that should own the RSVPs, open **[sheets.new](https://sheets.new)**. Name the sheet, for example *Wedding RSVPs*. **Don't share it publicly.**
   - Use a personal Gmail account. Work and school accounts often block the "Anyone" access setting needed in 2b.
2. In the sheet, click **Extensions → Apps Script**. A code editor opens in a new tab.
3. In this repository, open [`apps-script/Code.gs`](apps-script/Code.gs) and click the **Copy raw file** button (the two-squares icon at the top right of the file).
4. In the Apps Script editor, select everything in `Code.gs`, delete it, and paste. Click **💾 Save**. You can rename the project at the top, for example *Wedding RSVP*.
5. In the toolbar's function menu, choose **`setup`** and click **▶ Run**. Google asks for permission the first time:
   - **Review permissions** → choose your account.
   - You'll see *"Google hasn't verified this app"*. That's expected for a script you wrote yourself. Click **Advanced → Go to Wedding RSVP (unsafe) → Allow**.
   - The log says `Ready: the "RSVPs" tab will collect RSVPs.`, and an **RSVPs** tab with a bold header row appears in your sheet.

### 2b. Publish the script as a web app

1. Click **Deploy → New deployment**.
2. Click the ⚙️ gear next to *Select type* and choose **Web app**.
3. Fill in:
   - **Description:** `RSVP`
   - **Execute as:** **Me**
   - **Who has access:** **Anyone**. This lets guests *send* an RSVP without signing in. It does **not** let anyone read the sheet.
4. Click **Deploy** and copy the **Web app URL**. It looks like `https://script.google.com/macros/s/AKfy…/exec`.

### 2c. Paste the URL into `config.json`

Open `config.json` on GitHub (see [Step 3](#how-to-edit-in-the-browser)), find `"endpoint": ""` in the `rsvp` section, paste the URL between the quotes, and commit:

```json
"endpoint": "https://script.google.com/macros/s/AKfy…/exec",
```

Use the URL ending in **`/exec`**. A URL ending in `/dev` only works for you, and the check will reject it.

### 2d. Check that it works

1. **Is the script reachable?** Open the `/exec` URL in a browser. You should see `{"ok":true,"service":"wedding-invite-rsvp",…}`.
2. **Can it write to the sheet?** In the Apps Script editor, choose **`testRsvp`** and press **▶ Run**. A row named *Test Guest (delete me)* appears in the RSVPs tab, and the log shows `{"ok":true}`.
3. **Does the website reach it?** Once your `config.json` change shows a green ✓ in **Actions**, open the invite on your phone and send an RSVP. You should see the thank-you message, and a new row should appear in the sheet.
4. Delete the test rows.

If something fails, open the Apps Script editor and click **Executions** (the ☰ list icon on the left) to see what went wrong.

**Get an email for every RSVP (optional):** in the sheet, click **Tools → Notification settings → Edit notifications** and choose *Any changes are made*.

### Updating the script later

If you change `Code.gs` (for example, the settings below), paste the new code and **Save**. Then click **Deploy → Manage deployments → ✏️ Edit**, set **Version: New version**, and click **Deploy**. This keeps the **same URL**. Choosing *New deployment* instead creates a different URL, which you'd have to paste into `config.json` again.

### Script settings (top of `Code.gs`)

| Setting | Default | What it does |
|---|---|---|
| `MAX_RSVPS_PER_MINUTE` | `120` | A flood guard, set high so a burst of genuine replies from a big WhatsApp group goes through. If it ever trips, guests see *"Lots of RSVPs are arriving right now! Please try again in a minute."* rather than an error. |
| `MAX_GUESTS` | `20` | A safety cap on "number of guests". The form's own limit is `rsvp.max_guests` in `config.json`. |
| `DEADLINE` | `''` | An optional, stricter cut-off enforced by Google, e.g. `'2027-02-01T23:59:00+05:30'`. Usually `rsvp.deadline` in `config.json` is enough. |
| `SHEET_NAME` | `'RSVPs'` | The tab that rows go into. |

**Reading the sheet:** each submission is one row. If a guest sends their RSVP twice, you'll see two rows; the newest one is their latest answer. Phone numbers are stored as text (shown as `+91…`). Anything that looks like a spreadsheet formula is stored as plain text for safety.

---

## Step 3 — Editing config.json

### How to edit in the browser

1. Open [`config.json`](config.json) on GitHub and click the **✏️ pencil** icon (top right of the file). On a phone, use the **⋯** menu → *Edit file*.
2. Change the text **between the quotes**.
3. Click **Commit changes…**, write a short note like *"Update muhurtham time"*, and click **Commit changes**.
4. Open the **Actions** tab to check the result (see [Did my change work?](#did-my-change-work)). When it's green, the site has updated. A phone that already had the page open may take up to 10 minutes to show the change; pull down to refresh.

**Want to check a change before it goes live?** In step 3, choose *Create a new branch for this commit and start a pull request*. The checks run on the pull request without publishing anything; merge it when it's green.

### The rules of the file (JSON)

`config.json` is a strict format. Most mistakes are one of these:

| ✅ Do | ❌ Don't |
|---|---|
| `"rsvp": true` | `"rsvp": "true"` (no quotes around `true`/`false`/numbers) |
| `"name": "Priya"` | `"name": “Priya”` (curly quotes, which phones often insert; use straight `"`) |
| A comma **between** items: `"a": 1, "b": 2` | A comma after the **last** item: `"b": 2, }` |
| `"text": "She said \"yes\"!"` | `"text": "She said "yes"!"` (a `"` inside text needs a `\` before it) |
| `"text": "First paragraph.\n\nSecond paragraph."` | Pressing Enter inside the quotes |

If you get it wrong, nothing breaks. The check tells you the line number and what to fix, in plain English.

**Other conventions:**

- **Three languages:** most text looks like `{ "en": "…", "ta": "…", "te": "…" }`. If Tamil or Telugu is left `""`, the English text is shown there instead, so nothing is ever blank. English can't be empty.
- **Placeholders** are text in `[square brackets]`, like `"[Bride]"`. The check lists any that are left so you can find them all, but it doesn't block publishing.
- **Notes:** keys starting with `_`, like `"_help"`, are notes for you. They never appear on the site, and you can add your own, e.g. `"_note": "confirm with the caterer"`. The repository is public, so keep notes non-private.
- **Dates and times** use the format `2027-03-17T09:30:00+05:30`: the date, a `T`, the time in 24-hour form, and `+05:30` for India.

### What each section controls

| Section | What it controls |
|---|---|
| `site` | The browser tab title and the **WhatsApp link preview** (`title`, `description`, `og_image`), the languages and the default language. `url` can stay `""`; it's filled in automatically. `allow_search_engines: false` keeps the invite out of Google search results. |
| `features` | **Show/hide whole sections** with `true`/`false`: `blessing`, `family`, `countdown`, `story`, `events`, `rsvp`, `music`, `language_switcher` (the floating English / தமிழ் / తెలుగు pill at the top; its look is fixed and follows your `theme` colours). |
| `theme` | Colours (hex codes like `#7a1f2b`) and the decoration (`motif`): `"garlands"` for jasmine–marigold garlands, brass lamps and a kolam knot like the printed invite, `"kolam"` for kolam knots only, or `"none"` for a plain page. `primary` is the maroon of headings and buttons, `accent` the gold of the names, dividers and kolam. |
| `couple` | Names in each language, which name comes first, the titles shown before the names on the invite card (`bride_prefix` "Chi. Sow.", `groom_prefix` "Chi."), the hashtag (`""` hides it), the monogram, and the couple's portrait. |
| `hero` | The **invite card** at the top of the page. See [Change the invite card](#change-the-invite-card-top-of-the-page). |
| `blessing` | The line at the very top (*Sri Ganeshaya Namah*). Turn it off with `features.blessing`. |
| `family` | A separate *With love from our families* section with the parents' and grandparents' lines. It is off (`features.family: false`) because the invite card already names the parents and grandparents; turn it on if you want both. Use `""` to hide an optional line. |
| `countdown` | Which event the countdown counts to (`target_event`), its heading, and the message shown after the wedding. |
| `story` | Your story chapters: Laguna Beach, the auto journey, arriving in Chennai. They have no section of their own: each chapter with an animated scene fills the screen behind the whole page while guests scroll past it, playing as they scroll, with its title as a caption. A chapter without a scene isn't shown until its scene is added. `story → heading` is not shown. |
| `venues` | Each venue's name, address, landmark and Google Maps link. Events point to a venue by its id (`main-hall`). |
| `events` | Each event's title, description, start and end time, venue, dress code, and who sees it. |
| `audiences` | Names for special invite links (see [Family-only events](#show-an-event-only-to-some-guests-family-only-links)). |
| `rsvp` | The form: open/closed, deadline, the Apps Script URL, which questions to ask, all labels and messages. |
| `music` | Background music file and button label. |
| `ui` | Small labels around the page ("Days", "Venue", "Add to calendar", …). |

### Common changes

#### Change the invite card (top of the page)

The card reads top to bottom as below, with both families laid out the same way at the bottom. Every line is under `hero` unless noted, and any line set to `""` in all three languages is left out. A small heading or label is left out too when every line under it is empty.

| Line on the card | Setting |
|---|---|
| *Sri Ganeshaya Namah* | `blessing` (switch off with `features.blessing`) |
| An optional small heading | `eyebrow` (empty by default) |
| *Our families joyfully invite you to the wedding of* | `invitation` |
| *Chi. Sow. Janavi & Chi. Siddartth*, on one line | `couple.bride_prefix`, `couple.bride`, `couple.groom_prefix`, `couple.groom` |
| Each event with its date and time | Comes from `events` automatically (see below) |
| Venue, address, landmark and map link | Comes from `venues`, shown once when all events are at the same venue |
| *With love from* | `families_from` |
| *Smt. B. Rajani & Sri B. V. Vijayabhaskar*, an *&*, then *Smt. Vimal Vasantha Prabhu & …* | `bride_parents`, `groom_parents` |
| *With the blessings of* | `blessings_from` |
| The bride's grandparents (a `[placeholder]` until the names are in), then *Late Sri Venkatachalam & …*, one line each | `bride_grandparents`, `groom_grandparents` |
| *With best compliments from* | `compliments_from` |
| *Chandana & Abishek · Kunnal & Lakshmi* | `compliments_names`, `compliments_names_2` |
| #hashtag | `couple.hashtag` |
| The couple's portrait between two lamps | `couple.illustration` |

The card lists every shown event in date order with its title, date and time. The time is the event's `time_label` if it has one (like *from 6:30 p.m. onwards*), otherwise it is worked out from `start` and `end`. If events are at different venues, each line names its venue instead. To show just one date line instead of the list, set `"show_schedule": false`; the card then shows `date_label` (`""` = the countdown event's date) and `location`.

#### Change an event's date or time

Find the event under `events → items` and change `start` and `end`:

```json
"start": "2027-03-17T09:30:00+05:30",
"end": "2027-03-17T10:30:00+05:30",
```

These times drive the displayed date, the countdown, the *Add to calendar* buttons and the RSVP "respond by" date.

> [!NOTE]
> If the event also has a `time_label`, that text is shown **instead of** the automatic time. Both events have one, `"9:30 a.m. – 10:30 a.m."` and `"from 6:30 p.m. onwards"`, so update it too, or set all three languages to `""` to use the automatic time.
>
> An event always needs an `end`, even when the invite says *onwards*. The reception's `end` (9:30 p.m.) is a guess that is only used in the calendar files; change it if you know the real end time.

#### Add an event

Events are always shown in date order, so their position in the list doesn't matter.

1. Copy an existing event block, from its `{` to its matching `},`.
2. Paste it inside `"items": [ … ]`, after another event's `},`. Every event except the last needs a comma after its closing `}`.
3. Give it a **new `id`** (lowercase letters, numbers and dashes, e.g. `haldi`) and change the rest:

```json
{
  "id": "haldi",
  "show": true,
  "audiences": [],
  "title": { "en": "Haldi", "ta": "மஞ்சள் நீராட்டு", "te": "హల్దీ" },
  "description": { "en": "[A short description]", "ta": "", "te": "" },
  "start": "2027-03-16T09:00:00+05:30",
  "end": "2027-03-16T11:00:00+05:30",
  "venue": "main-hall",
  "dress_code": { "en": "Wear yellow!", "ta": "", "te": "" }
},
```

`venue` must be the id of a venue under `venues`. To add a venue, copy an existing one in the same way and give it a new id.

#### Hide or remove an event

Set `"show": false`. The event disappears from the page, the calendars and the RSVP form, and you can bring it back by setting `true`. To delete an event completely, remove its block, and make sure `countdown.target_event` doesn't point to it.

#### Show an event only to some guests (family-only links)

The *Mehendi & Sangeet* example event is switched off (`"show": false`) because the printed invite lists only the reception and muhurtham. Its date and wording are still examples, so update them before switching it on. It has `"audiences": ["family"]`, so if you set `"show": true` it only appears on links ending in **`?invite=family`**:

- Everyone: `https://siddartth.github.io/wedding-invite/`
- Family: `https://siddartth.github.io/wedding-invite/?invite=family`
- Family, in Tamil: `https://siddartth.github.io/wedding-invite/ta/?invite=family`

To add another group, add a name under `audiences` (e.g. `"friends": "College friends"`) and use it in an event's `audiences` list. A link can carry several groups: `?invite=family,friends`. An event with `"audiences": []` is shown to everyone.

> [!CAUTION]
> This is a **convenience, not privacy**. Anyone who views the page's source code can see the hidden events. Don't use it for anything secret.

#### Turn RSVPs off (or close them on a date)

- **Close automatically:** set `"deadline": "2027-01-31T23:59:00+05:30"`. At that moment the form closes by itself and shows the `closed` message; no commit is needed on the day. Use `""` for no deadline.
- **Close now:** set `rsvp.open` to `false`. The `closed` message is shown instead of the form.
- **Remove the RSVP section entirely:** set `features.rsvp` to `false`.

#### Change the RSVP questions

Under `rsvp.fields`, set each question to `"required"`, `"optional"` or `"off"`: `guest_count`, `events`, `phone`, `dietary` and `message`. Name and attending (yes/no) are always asked. `max_guests` sets the highest number guests can choose. Every label and message is under `rsvp.labels` and `rsvp.messages`.

#### Replace pictures

1. Open the [`assets`](assets) folder on GitHub → **Add file → Upload files**. Upload JPG, PNG or WebP files, ideally under 500 KB each.
2. In `config.json`, point to the file, e.g. `"image": "assets/our-first-photo.jpg"`. File names are **case-sensitive** (`Photo.JPG` ≠ `photo.jpg`).

| Picture | Setting | Tips |
|---|---|---|
| Story chapters | `story → chapters → image` | Not shown at the moment: only chapters with an animated scene appear, and they use the scene's own pictures. You can leave it as it is. |
| Couple portrait | `couple.illustration` | A portrait with a **transparent background** (PNG or WebP) about 800–1200 pixels wide looks best between the lamps. The current `assets/couple.webp` is cut out of the printed invite, so it's a little soft on large screens: if you have the original artwork at a higher resolution, upload it with a transparent background and point `couple.illustration` to it. `""` shows the monogram instead. |
| WhatsApp link preview | `site.og_image` | **1200 × 630** pixels, under 300 KB. The current `assets/og-image.png` shows your names, both dates, the venue and the portrait; replace it if those change. |

Always fill in the matching `_alt` text (a short description for visually impaired guests).

#### Check the venue's map link

The *Open in Google Maps* link for SVV Kalyana Mandapam is a Google Maps **search** for its address, because the printed invite has no map link. Open it once on your phone: if it lands on the right hall, you're done. If not, find the hall in Google Maps → **Share** → **Copy link**, and paste that as `venues → main-hall → map_url`.

#### Add background music

Upload an MP3 to `assets` (keep it small, a few MB) and set `"url": "assets/our-song.mp3"` under `music`. An `https://` link to an MP3 also works. Browsers don't allow music to start by itself, so guests see a ♪ button and the music plays when they tap it. `""` hides the button. Use a track you're allowed to share.

#### Change the story

Each chapter under `story → chapters` has an `id`, a `title`, an `image` and `image_alt`. Chapters appear in list order behind the page, each with its title as a caption; there is no story text. Only a chapter with an animated scene (see [Story scenes](#story-scenes)) is shown: one without a scene is left out until its scene is added, and the build prints a note naming it. `image` isn't shown. Scenes are matched to chapters by `id`, so don't change the `id` of a chapter that has one. `image_alt` describes the scene for guests who use a screen reader, so update it when the scene changes. To add a chapter, copy one the same way as an event; to remove one, delete its block (mind the commas).

### Did my change work?

Open the **Actions** tab of the repository. Each commit starts a **Check & publish invite** run:

| You see | It means |
|---|---|
| 🟡 Yellow dot | Still checking/publishing (usually 1–2 minutes). |
| ✅ Green tick | Published. The site shows your change. |
| ❌ Red cross | **Nothing was published.** The previous version is still online. |

**On a ❌:** click the run. The summary page shows a table like this:

| # | Line | Where | Problem |
|---|---|---|---|
| 1 | 333 | events → items → #2 → end | the end time must be after the start time. |
| 2 | 36 | features → rvsp | "rvsp" is not a setting this site knows about. Did you mean "rsvp"? |

Open `config.json` again, fix those lines (the editor shows line numbers), and commit. GitHub also emails you when a run fails. The **Notes (not blocking)** table lists things worth a look, such as leftover `[placeholders]` or missing translations; those don't stop publishing.

---

## Sharing on WhatsApp

Share the plain link: `https://siddartth.github.io/wedding-invite/`, or `/ta/` or `/te/` for a Tamil or Telugu first page. Guests can switch language at the top, and an `?invite=…` code is kept when they do.

WhatsApp builds the link preview (title, description, picture) from `site.title`, `site.description` and `site.og_image`, and **caches it**. If you change those after sharing, the old preview can stick for a while. Sharing the link with something extra on the end, like `…/wedding-invite/?v=2`, gets a fresh preview.

## Privacy and safety

- **The repository is public.** `config.json` and its whole history can be read by anyone, and deleting something later doesn't remove it from history. Never put phone numbers, home addresses, guest lists or private notes in it.
- **RSVP answers stay private** in your Google Sheet. Keep the sheet's sharing set to *Restricted*.
- **Invite links (`?invite=family`) are not private**: see [above](#show-an-event-only-to-some-guests-family-only-links).
- **The RSVP address is public by nature**, because guests' phones send to it. The script protects against misuse: a hidden trap field for bots, checks on every answer, length limits, formula-safe storage, and a rate limit. If spam ever gets through, create a *New deployment* (a new URL), paste it into `config.json`, and archive the old deployment under **Manage deployments**.
- The site asks search engines not to list it (`site.allow_search_engines: false`).

## Translations

The Tamil and Telugu text in `config.json` are **drafts**, including the names, the titles before the names and the invite-card lines transcribed from the printed English invite. Please have a native speaker read every line before you share the invite, especially the family wording, blessings and event names. For example, Telugu invites often write the bride's title as *చి.ల.సౌ.* rather than *చి. సౌ.*. Dates and times are written out automatically in each language.

---

## For developers

Requirements: Node.js 24 (see `.nvmrc`).

```sh
npm ci              # install
npm run validate    # check config.json (exit code 1 on problems)
npm test            # validator, build, calendar and Apps Script tests
npm run build       # build the site into dist/  (SITE_URL=https://… adds absolute link-preview URLs)
npm run preview     # serve dist/ at http://localhost:4173
npm run dev         # build + preview
```

**How it works:** `scripts/build.mjs` validates `config.json` against [`schema/config.schema.json`](schema/config.schema.json) plus extra checks in `src/lib/config.mjs`, such as venue references, end after start, assets existing and friendly JSON syntax errors. It then pre-renders one static page per language (`/`, `/ta/`, `/te/`) with all text, dates and link-preview tags baked in, so pages work even for link-preview crawlers that don't run JavaScript. It also writes `.ics` calendar files per event, per language and per invite group. A small script, `src/client/app.js`, adds the story scroll animations, the countdown, the music button, invite-link events and the RSVP form. Fonts are self-hosted: EB Garamond for English text, Great Vibes for the script names, and Noto Sans/Serif Tamil and Telugu subsets, so the scripts render consistently on older phones. The garlands, lamps, kolam knot and dividers are hand-written SVGs in `assets/decor/`, so they stay sharp at any size and take their gold from `theme.accent`.

The RSVP form posts JSON with `Content-Type: text/plain`, because Apps Script can't answer a CORS preflight. `apps-script/Code.gs` validates the request, takes a lock, applies the per-minute limit and appends the row. Responses are `{ok:true}` or `{ok:false, error}`, where `error` is `invalid`, `busy`, `closed` or `server`. `busy` (and HTTP 429/503) shows the "try again in a minute" message.

**Publishing:** `.github/workflows/deploy.yml` runs on every push to `main`: validate → test → build → deploy to GitHub Pages. On pull requests it runs the same checks without deploying. Tests use a frozen copy of the starter config (`test/fixtures/config.json`) in a temporary folder, so editing the real `config.json` or `assets/` never breaks them.

| Path | What it is |
|---|---|
| `config.json` | All content and settings |
| `schema/config.schema.json` | Rules for `config.json` |
| `scripts/validate.mjs`, `scripts/build.mjs`, `scripts/preview.mjs` | Check, build, local preview |
| `src/lib/` | Config loading and checks, page rendering, translations and dates, calendar files |
| `src/client/app.js`, `src/styles/main.css` | Browser script and styles |
| `src/story/<chapter id>/` | Animated story scenes (`scene.html`, `scene.css`); their pictures are in `assets/story/<chapter id>/` |
| `assets/` | Pictures, favicon, link-preview image (copied to the site as-is) |
| `apps-script/Code.gs` | RSVP receiver for Google Apps Script |
| `test/` | `node --test` suites |

### Story scenes

The story has no section of its own: its pictures are the background of the whole page. Each chapter is a window between the content sections (two after the hero, the last just before the RSVP), and while the guest scrolls through a window its scene fills the screen behind the page, with the chapter title as a small caption under the language pill. The content sections sit on cream cards over the picture. A chapter with a scene is a window 2¼ screens high (or its `data-track` plus ¼, below). `app.js` sets `--p` on the scene from **0**, when the window's top reaches the top of the screen, to **1**, when its bottom reaches the bottom; it holds 0 before and 1 after. In the screen of page between two windows one picture dissolves into the next; the first picture shows from the top of the page and the last holds its final frame to the end. The scene uses `--p` in its CSS, e.g. `transform: translateX(calc(var(--p) * -60%))`. A chapter without a scene is left out of the page (the build prints a note); once its `src/story/<id>/` folder is added, it takes its place in list order with no other change.

The 4:5 frame is scaled to cover the screen at every size. On phones the sides are cropped: about the middle 58% of the width shows on a 390 × 844 phone. On wide screens the top and bottom are cropped: about 45% of the height shows on a 16:9 screen and half on a 16:10 one. The scene's focal point (below) decides where the crop falls. The garland borders are hidden while a picture fills the screen and come back beside the content cards. Without JavaScript each chapter is its title over the framed poster, in the page. With reduced motion switched on each window is one screen high and shows its poster.

A scene is two files plus its pictures, matched to a chapter by its `id`:

- **`src/story/<id>/scene.html`:** exactly one top-level element, `<div class="scene scene--<id>" data-poster="P" style="--p:P">…</div>`, holding layered `<img>`s and/or inline `<svg>`. No `<script>`, `on…=` attributes or `javascript:` links. Write picture paths from the site root without a leading slash, like `src="assets/story/<id>/sky.webp"`; the build fixes them for the `/ta/` and `/te/` pages and adds `loading="lazy" decoding="async"` to each `<img>`. Use `alt=""` on the layers, because the frame carries the chapter's `image_alt` as its label.
- **`src/story/<id>/scene.css`:** every selector must include `.scene--<id>` (inside `@media` and `@supports` too). `url(assets/…)` works. The build adds it to `assets/main.css`.
- **`assets/story/<id>/`:** the pictures. WebP or PNG with transparency for layers; keep the total small, because guests open the invite on phones.
- **The frame** is 4:5 (width:height) and clips anything outside it. The scene fills it at 100% × 100%. As a background it is as wide as the screen and at least 0.8 screen heights (about 675 CSS pixels on a 390 × 844 phone, of which 390 show), so size and position layers in `%`, not pixels. Don't put a `transform` on the top-level element, because the page uses it to place the frame; move an inner layer instead.
- **`--scene-fx` and `--scene-fy`** (optional, set in `scene.css` on `.scene--<id>`) are the focal point: the point of the frame the page keeps as near the middle of the screen as it can while the picture still covers it. Each is a plain fraction of the frame's width or height from its top-left corner, 0 to 1, and 0.5 when left out. On each axis the frame is moved by `clamp(screen − frame, screen ÷ 2 − f × frame, 0)`. They may follow `--p`, so the crop pans with the story: `--scene-fy: calc(0.7 - 0.4 * var(--p))` starts low in the frame and rises as the guest scrolls. On a phone mostly `--scene-fx` matters, and on a wide screen `--scene-fy`. If the scene zooms an inner layer, give the point where the subject sits after the zoom.
- **The poster value P** (0–1) is the moment shown when the animation can't play: without JavaScript, and for guests who have reduced motion switched on. Pick a moment that tells the chapter's story on its own.
- **`data-track`** (optional, on the same top-level element) gives a scene with more to show a longer scroll: the screens of scrolling it plays over, from 1.5 to 4, like `data-track="2.5"`. Leave it out for 2.

The build stops with a message naming the file when a scene breaks these rules, when a picture it links to is missing, or when an element `id` or `@keyframes` name is also used elsewhere on the page or in another scene. Prefix ids and keyframe names with the scene id, like `laguna-beach-stars`. A folder in `src/story/` whose name matches no chapter id is reported but left out.
