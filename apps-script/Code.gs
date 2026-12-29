/**
 * Wedding invite — RSVP receiver (Google Apps Script).
 *
 * Paste this whole file into Extensions → Apps Script of your PRIVATE RSVP Google Sheet,
 * run `setup` once, then deploy it as a web app. README.md → "Step 2" walks through it.
 *
 * Every RSVP becomes one row in the "RSVPs" tab. The sheet stays private: the web app only
 * accepts new rows; it never sends sheet contents back to anyone.
 */

// ---------------------------------------------------------------- settings you may change

/** Name of the tab that RSVPs are written to (created by `setup`). */
var SHEET_NAME = 'RSVPs';

/**
 * Safety cap on "number of guests". The form already limits this to rsvp.max_guests from
 * config.json; this only rejects obviously bogus submissions, so keep it generous.
 */
var MAX_GUESTS = 20;

/**
 * Optional server-side deadline, e.g. '2027-02-01T23:59:00+05:30'. After it, new RSVPs are
 * refused and the site shows its "RSVPs are closed" message. Leave '' to rely on the website's
 * rsvp.deadline / rsvp.open settings alone.
 */
var DEADLINE = '';

/**
 * Generous flood guard. A wedding invite shared in a big WhatsApp group can bring a burst of
 * genuine replies, so this is set well above that. When it trips, guests are asked to
 * "try again in a minute" rather than shown an error.
 */
var MAX_RSVPS_PER_MINUTE = 120;

// ------------------------------------------------------------------------------ internals

var HEADERS = [
  'Received at',
  'Name',
  'Attending',
  'Guests',
  'Events',
  'Phone / WhatsApp',
  'Dietary needs',
  'Message',
  'Language',
  'Invite code',
  'Page',
];

var LIMITS = { name: 100, phone: 30, dietary: 300, message: 1000, invite: 100, page: 300 };

/** Health check: opening the web app URL in a browser should show {"ok":true,...}. */
function doGet() {
  return json_({ ok: true, service: 'wedding-invite-rsvp', message: 'RSVP endpoint is running.' });
}

/** Receives an RSVP from the website. Always answers JSON: {ok:true} or {ok:false, error}. */
function doPost(e) {
  var data;
  try {
    data = parseRequest_(e);
  } catch (err) {
    return json_({ ok: false, error: 'invalid', detail: 'Could not read the request.' });
  }

  // Honeypot: real guests never see the "website" field. Pretend success so bots move on.
  if (clean_(data.website, 200)) return json_({ ok: true });

  if (DEADLINE && Date.now() > Date.parse(DEADLINE)) return json_({ ok: false, error: 'closed' });

  var rsvp = validate_(data);
  if (rsvp.error) return json_({ ok: false, error: 'invalid', detail: rsvp.error });

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return json_({ ok: false, error: 'busy' });
  try {
    if (overRateLimit_()) return json_({ ok: false, error: 'busy' });
    getSheet_().appendRow(rsvp.row);
  } catch (err) {
    // Shows up under Executions in the Apps Script editor.
    console.error('Could not save RSVP: ' + (err && err.stack ? err.stack : err));
    return json_({ ok: false, error: 'server' });
  } finally {
    lock.releaseLock();
  }
  return json_({ ok: true });
}

function parseRequest_(e) {
  if (e && e.postData && e.postData.contents) {
    var parsed = JSON.parse(e.postData.contents);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not an object');
    return parsed;
  }
  if (e && e.parameter) return e.parameter;
  throw new Error('empty request');
}

function validate_(data) {
  var name = clean_(data.name, LIMITS.name);
  if (!name) return { error: 'name is required' };

  var attending = String(data.attending || '').toLowerCase();
  if (attending !== 'yes' && attending !== 'no') return { error: 'attending must be yes or no' };

  var guests = 0;
  var events = [];
  var dietary = '';
  if (attending === 'yes') {
    guests = data.guests === undefined || data.guests === '' ? 1 : Number(data.guests);
    if (!(guests >= 1 && guests <= MAX_GUESTS && Math.floor(guests) === guests)) {
      return { error: 'guests must be a whole number from 1 to ' + MAX_GUESTS };
    }
    var list = Array.isArray(data.events) ? data.events : String(data.events || '').split(',');
    for (var i = 0; i < list.length && events.length < 20; i++) {
      var id = String(list[i]).trim().toLowerCase();
      if (/^[a-z0-9][a-z0-9-]{0,39}$/.test(id) && events.indexOf(id) === -1) events.push(id);
    }
    dietary = clean_(data.dietary, LIMITS.dietary);
  }

  var phone = clean_(data.phone, LIMITS.phone);
  if (phone && !/^[0-9+()\-\s.]{6,30}$/.test(phone)) return { error: 'phone number looks invalid' };

  return {
    row: [
      new Date(),
      safe_(name),
      attending === 'yes' ? 'Yes' : 'No',
      guests,
      events.join(', '),
      safe_(phone),
      safe_(dietary),
      safe_(clean_(data.message, LIMITS.message)),
      safe_(clean_(data.language, 10)),
      safe_(clean_(data.invite, LIMITS.invite)),
      safe_(clean_(data.page, LIMITS.page)),
    ],
  };
}

/** Trims, drops control characters (keeps new lines in messages) and caps the length. */
function clean_(value, max) {
  if (value === undefined || value === null) return '';
  return String(value)
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, '')
    .trim()
    .slice(0, max);
}

/**
 * Stops spreadsheet formula injection: a value starting with = + - @ would otherwise run as a
 * formula when the sheet is opened. The leading apostrophe makes Sheets treat it as plain text
 * (it is not shown in the cell), which also keeps "+91…" phone numbers intact.
 */
function safe_(value) {
  return /^[=+\-@]/.test(value) ? "'" + value : value;
}

function overRateLimit_() {
  var cache = CacheService.getScriptCache();
  var key = 'rsvp-count-' + Math.floor(Date.now() / 60000);
  var count = Number(cache.get(key) || 0) + 1;
  cache.put(key, String(count), 120);
  return count > MAX_RSVPS_PER_MINUTE;
}

function getSheet_() {
  var spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = spreadsheet.getSheetByName(SHEET_NAME);
  if (!sheet) {
    sheet = spreadsheet.insertSheet(SHEET_NAME);
  }
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(HEADERS);
    sheet.setFrozenRows(1);
    sheet.getRange(1, 1, 1, HEADERS.length).setFontWeight('bold');
  }
  return sheet;
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

// ------------------------------------------------------------ helpers you run by hand

/** Run once from the editor (▶ Run → setup) to create the RSVPs tab and grant permissions. */
function setup() {
  var sheet = getSheet_();
  Logger.log('Ready: the "' + sheet.getName() + '" tab will collect RSVPs.');
}

/** Run from the editor to add a test row without the website. Delete the row afterwards. */
function testRsvp() {
  var response = doPost({
    postData: {
      contents: JSON.stringify({
        name: 'Test Guest (delete me)',
        attending: 'yes',
        guests: 2,
        events: ['muhurtham'],
        message: 'Testing the RSVP form',
        language: 'en',
      }),
    },
  });
  Logger.log(response.getContent());
}
