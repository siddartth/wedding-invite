// Runs apps-script/Code.gs in Node with stand-ins for Google's SpreadsheetApp, LockService,
// CacheService and ContentService. It can't prove the deployed web app works (README step 2
// explains how to check that), but it does cover the validation and safety logic.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const SOURCE = readFileSync(new URL('../apps-script/Code.gs', import.meta.url), 'utf8');

function loadScript({ lockAvailable = true, appendFails = false } = {}) {
  const sheets = new Map();
  const cache = new Map();
  const logs = [];
  const lock = { released: 0, tryLock: () => lockAvailable, releaseLock: () => lock.released++ };

  const makeSheet = (name) => {
    const sheet = {
      rows: [],
      frozen: 0,
      getName: () => name,
      getLastRow: () => sheet.rows.length,
      appendRow: (row) => {
        if (appendFails) throw new Error('Service invoked too many times');
        sheet.rows.push(row);
      },
      setFrozenRows: (n) => (sheet.frozen = n),
      getRange: () => ({ setFontWeight: () => {} }),
    };
    sheets.set(name, sheet);
    return sheet;
  };

  const context = vm.createContext({
    console: { error: (m) => logs.push(m), log: (m) => logs.push(m) },
    Logger: { log: (m) => logs.push(m) },
    SpreadsheetApp: {
      getActiveSpreadsheet: () => ({ getSheetByName: (n) => sheets.get(n) ?? null, insertSheet: makeSheet }),
    },
    LockService: { getScriptLock: () => lock },
    CacheService: {
      getScriptCache: () => ({ get: (k) => cache.get(k) ?? null, put: (k, v) => cache.set(k, v) }),
    },
    ContentService: {
      MimeType: { JSON: 'application/json' },
      createTextOutput: (content) => ({ mime: '', setMimeType(m) { this.mime = m; return this; }, getContent: () => content }),
    },
  });
  vm.runInContext(SOURCE, context, { filename: 'Code.gs' });

  const post = (body) => {
    const output = context.doPost({ postData: { contents: typeof body === 'string' ? body : JSON.stringify(body) } });
    assert.equal(output.mime, 'application/json');
    return JSON.parse(output.getContent());
  };
  const rows = () => sheets.get('RSVPs')?.rows.slice(1) ?? [];
  return { context, post, rows, sheets, lock, logs };
}

const GUEST = {
  name: 'Lakshmi',
  attending: 'yes',
  guests: 2,
  events: ['muhurtham', 'reception'],
  phone: '+91 98765 43210',
  message: 'See you there!',
  language: 'ta',
  invite: 'family',
  page: '/wedding-invite/ta/?invite=family',
  website: '',
};

test('a valid RSVP becomes one row under a header row', () => {
  const { post, rows, sheets, lock } = loadScript();
  assert.deepEqual(post(GUEST), { ok: true });
  const sheet = sheets.get('RSVPs');
  assert.equal(sheet.rows[0][0], 'Received at');
  assert.equal(sheet.frozen, 1);
  assert.equal(rows().length, 1);
  const [received, ...rest] = rows()[0];
  assert.ok(received instanceof Date || Object.prototype.toString.call(received) === '[object Date]');
  assert.deepEqual(rest, ['Lakshmi', 'Yes', 2, 'muhurtham, reception', "'+91 98765 43210", '', 'See you there!', 'ta', 'family', '/wedding-invite/ta/?invite=family']);
  assert.equal(lock.released, 1);
});

test('"not attending" stores zero guests and no events', () => {
  const { post, rows } = loadScript();
  assert.deepEqual(post({ ...GUEST, attending: 'no', guests: 3, dietary: 'veg' }), { ok: true });
  const row = rows()[0];
  assert.equal(row[2], 'No');
  assert.equal(row[3], 0);
  assert.equal(row[4], '');
  assert.equal(row[6], '');
});

test('the hidden honeypot field makes bots think they succeeded, without saving anything', () => {
  const { post, rows } = loadScript();
  assert.deepEqual(post({ ...GUEST, website: 'http://spam.example' }), { ok: true });
  assert.equal(rows().length, 0);
});

for (const [why, change] of [
  ['no name', { name: '   ' }],
  ['attending is not yes/no', { attending: 'maybe' }],
  ['zero guests', { guests: 0 }],
  ['too many guests', { guests: 99 }],
  ['fractional guests', { guests: 1.5 }],
  ['a phone number with letters', { phone: 'call me maybe' }],
]) {
  test(`rejects an RSVP with ${why}`, () => {
    const { post, rows } = loadScript();
    const reply = post({ ...GUEST, ...change });
    assert.equal(reply.ok, false);
    assert.equal(reply.error, 'invalid');
    assert.equal(rows().length, 0);
  });
}

test('rejects requests that are not a JSON object', () => {
  const { post, rows } = loadScript();
  assert.equal(post('not json').error, 'invalid');
  assert.equal(post('[1,2]').error, 'invalid');
  assert.equal(rows().length, 0);
});

test('spreadsheet formulas are stored as plain text', () => {
  const { post, rows } = loadScript();
  post({ ...GUEST, name: '=HYPERLINK("http://evil.example","click")', message: '@SUM(A1)', phone: '' });
  const row = rows()[0];
  assert.equal(row[1], `'=HYPERLINK("http://evil.example","click")`);
  assert.equal(row[7], "'@SUM(A1)");
});

test('long text is trimmed, control characters dropped and odd event ids ignored', () => {
  const { post, rows } = loadScript();
  post({ ...GUEST, name: `  ${'a'.repeat(500)}\u0007 `, message: 'line one\r\nline two', events: 'muhurtham, MUHURTHAM, <script>, reception' });
  const row = rows()[0];
  assert.equal(row[1].length, 100);
  assert.equal(row[7], 'line one\nline two');
  assert.equal(row[4], 'muhurtham, reception');
});

test('asks guests to try again when more RSVPs arrive in a minute than allowed', () => {
  const { context, post, rows } = loadScript();
  context.MAX_RSVPS_PER_MINUTE = 3;
  const replies = [1, 2, 3, 4].map((i) => post({ ...GUEST, name: `Guest ${i}` }));
  assert.deepEqual(replies.slice(0, 3), [{ ok: true }, { ok: true }, { ok: true }]);
  assert.deepEqual(replies[3], { ok: false, error: 'busy' });
  assert.equal(rows().length, 3);
});

test('the default limit comfortably absorbs a burst from a big WhatsApp group', () => {
  const { context } = loadScript();
  assert.ok(context.MAX_RSVPS_PER_MINUTE >= 100);
});

test('asks guests to try again when the sheet is busy (lock not available)', () => {
  const { post, rows } = loadScript({ lockAvailable: false });
  assert.deepEqual(post(GUEST), { ok: false, error: 'busy' });
  assert.equal(rows().length, 0);
});

test('a failure while saving still answers JSON and is logged', () => {
  const { post, logs, lock } = loadScript({ appendFails: true });
  assert.deepEqual(post(GUEST), { ok: false, error: 'server' });
  assert.match(logs.join('\n'), /Could not save RSVP/);
  assert.equal(lock.released, 1);
});

test('refuses RSVPs after the optional server-side deadline', () => {
  const { context, post, rows } = loadScript();
  context.DEADLINE = '2000-01-01T00:00:00+05:30';
  assert.deepEqual(post(GUEST), { ok: false, error: 'closed' });
  context.DEADLINE = '2999-01-01T00:00:00+05:30';
  assert.deepEqual(post(GUEST), { ok: true });
  assert.equal(rows().length, 1);
});

test('opening the web app URL shows a health check', () => {
  const { context } = loadScript();
  const output = context.doGet();
  assert.equal(JSON.parse(output.getContent()).ok, true);
});

test('setup and testRsvp work from the Apps Script editor', () => {
  const { context, rows, logs } = loadScript();
  context.setup();
  assert.equal(rows().length, 0);
  context.testRsvp();
  assert.equal(rows().length, 1);
  assert.match(logs.join('\n'), /"ok":true/);
});
