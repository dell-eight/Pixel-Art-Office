/**
 * Pocket Engineer content sheet webhook.
 *
 * Paste this into the content sheet: Extensions > Apps Script, replace Code.gs, save.
 * Run `setup` once from the editor (creates the secret, checks the Drive folder), then
 * Deploy > Manage deployments > edit > Version: New version (Execute as: Me, Access: Anyone).
 * The secret is what stops anyone else from writing to the sheet.
 *
 * Layout it understands (the "3x Daily Content Planner"): a banner on top, then a header row
 * (found automatically: the first row in the top 30 with 4+ known column names), then one row per reel:
 *   Date | Slot | Video File / ID | Topic | Hook / On-Screen Text | TikTok / IG Reels / Facebook Caption & Tags |
 *   Facebook | Instagram | TikTok (status dropdowns) | Pinned Comment | Captions Ready [Auto] | Notes
 * Columns it does not know (Pinned Comment, Captions Ready) are never touched.
 *
 * Actions (POST JSON body {secret, action, ...}):
 *   headers          -> {ok, sheet, headerRow, headers, slotOptions, statusOptions}
 *   log  {row}       -> adds (or updates, same file name) a row, picks the next free post slot,
 *                       fills the Drive link if the file has synced. -> {ok, rowNumber, slot, driveLink, unmatched}
 *   link {fileName}  -> fills the Drive link once the file has synced. -> {ok, rowNumber, driveLink}
 */

var CONFIG = {
  SPREADSHEET_ID: '1pMNY-OSZk2ZQ6lV9xXIo8lOWDxRV1MnUs-W7IWOLaaI', // used when the script is not bound to the sheet
  SHEET_GID: 0,                     // the tab to write to (gid in the sheet URL)
  TIMEZONE: 'Asia/Manila',
  SLOTS: ['09:00', '14:00', '19:00'], // daily post times
  MIN_LEAD_MINUTES: 60,               // never pick a slot sooner than this from now
  DRIVE_FOLDER_ID: '1tOg7tMTLVj_cR9s5TEvzQFFdcZclGxoT', // the reels folder; if empty, a folder named DRIVE_FOLDER_NAME is used/created
  DRIVE_FOLDER_NAME: 'Pocket Engineer Reels',
  SHARE_ANYONE_WITH_LINK: false,      // true = make each video viewable by anyone with the link
  HEADER_SCAN_ROWS: 30,
  READY_PATTERN: /ready/i             // status dropdown option that means "ready to post"
};

// Field key -> header names it may appear under (compared lowercase, ignoring spaces, _, - and brackets).
var FIELDS = {
  topic:       ['topic', 'topic (how it works)', 'subject', 'machine'],
  hook:        ['hook', 'hook / on-screen text'],
  caption:     ['caption', 'description', 'post caption', 'copy', 'post text'],
  captionTT:   ['tiktok caption & tags'],
  captionIG:   ['ig reels caption & tags', 'instagram caption & tags'],
  captionFB:   ['facebook caption & tags'],
  scheduledAt: ['schedule', 'scheduled', 'scheduled at', 'schedule date time', 'post time', 'post date time', 'publish time', 'datetime'],
  scheduleDate:['date', 'post date', 'schedule date', 'publish date'],
  scheduleTime:['time', 'schedule time', 'publish time slot', 'slot'],
  status:      ['status', 'state'],
  statusFB:    ['facebook'],
  statusIG:    ['instagram'],
  statusTT:    ['tiktok'],
  driveLink:   ['video link', 'drive link', 'video url', 'link', 'url', 'video'],
  fileName:    ['file name', 'filename', 'file', 'video file / id', 'video file/id'],
  localPath:   ['local path', 'path', 'local file'],
  notes:       ['notes', 'note', 'comments', 'remarks']
};

// Keys whose cells are written as plain text (no auto-converting "+", "#", dates).
var TEXT_KEYS = ['topic', 'hook', 'caption', 'captionTT', 'captionIG', 'captionFB', 'notes'];
// Missing column for these is worth telling the user about; the rest are silently skipped.
var REPORT_IF_MISSING = ['topic', 'hook', 'captionTT', 'captionIG', 'captionFB', 'fileName'];

var DEFAULT_HEADERS = ['Date', 'Slot', 'Video File / ID', 'Topic (How It Works)', 'Hook / On-Screen Text',
  'TikTok Caption & Tags', 'IG Reels Caption & Tags', 'Facebook Caption & Tags', 'Facebook', 'Instagram', 'TikTok',
  'Pinned Comment', 'Notes'];

function setup() {
  var props = PropertiesService.getScriptProperties();
  var secret = props.getProperty('SECRET');
  if (!secret) {
    secret = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
    props.setProperty('SECRET', secret);
  }
  var folder = getFolder_();
  Logger.log('Drive folder OK: ' + folder.getName() + ' (' + folder.getUrl() + ')');
  Logger.log('Secret (put it in PE_SHEET_SECRET in the repo .env): ' + secret);
}

function doGet() {
  return json_({ ok: true, hint: 'POST {secret, action} to use this webhook.' });
}

function doPost(e) {
  var body;
  try { body = JSON.parse(e.postData.contents); } catch (err) { return json_({ ok: false, error: 'bad JSON' }); }
  var secret = PropertiesService.getScriptProperties().getProperty('SECRET');
  if (!secret || body.secret !== secret) return json_({ ok: false, error: 'unauthorized' });

  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var sheet = getSheet_();
    if (body.action === 'headers') return json_(describe_(sheet));
    if (body.action === 'log') return json_(log_(sheet, body.row || {}));
    if (body.action === 'link') return json_(link_(sheet, body.fileName));
    return json_({ ok: false, error: 'unknown action' });
  } catch (err) {
    return json_({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}

function describe_(sheet) {
  var hr = headerRow_(sheet);
  var map = mapHeaders_(headers_(sheet, hr));
  return {
    ok: true, sheet: sheet.getName(), headerRow: hr, headers: headers_(sheet, hr), folderFiles: folderFiles_(),
    slotOptions: map.scheduleTime !== undefined ? options_(sheet, hr, map.scheduleTime) : [],
    statusOptions: map.statusFB !== undefined ? options_(sheet, hr, map.statusFB) : []
  };
}

function log_(sheet, row) {
  if (!row.fileName) return { ok: false, error: 'row.fileName is required' };
  var hr = headerRow_(sheet);
  var hdrs = headers_(sheet, hr);
  if (hdrs.join('') === '') {
    sheet.getRange(hr, 1, 1, DEFAULT_HEADERS.length).setValues([DEFAULT_HEADERS]).setFontWeight('bold');
    hdrs = DEFAULT_HEADERS.slice();
  }
  var map = mapHeaders_(hdrs);
  var existing = findRow_(sheet, map, hr, row.fileName);
  var rowNumber = existing || emptyRow_(sheet, map, hr);

  // Keep an already-assigned slot when the same film is logged again.
  var slot = existing ? readSlot_(sheet, map, existing) : null;
  if (!slot) slot = nextSlot_(sheet, map, hr, existing);
  var scheduled = slot.date + ' ' + slot.time;

  var file = findDriveFile_(row.fileName);
  var link = file ? file.getUrl() : null;
  var unmatched = [];
  function put(key, value, opts) {
    if (map[key] === undefined) { if (REPORT_IF_MISSING.indexOf(key) >= 0) unmatched.push(key); return false; }
    var cell = sheet.getRange(rowNumber, map[key] + 1);
    if (TEXT_KEYS.indexOf(key) >= 0) cell.setNumberFormat('@');
    if (opts && opts.formula) cell.setFormula(value); else cell.setValue(value === undefined || value === null ? '' : value);
    return true;
  }

  // Write cell by cell so the user's other columns (formulas, pinned comment, "Captions Ready") are left alone.
  put('topic', row.topic || '');
  put('hook', row.hook || '');
  put('caption', row.caption || '');
  ['captionTT', 'captionIG', 'captionFB'].forEach(function (k) { put(k, row.caption || ''); });

  // Video File / ID: the file name, as a clickable Drive link once the file has synced.
  if (map.fileName !== undefined) {
    if (link) put('fileName', '=HYPERLINK("' + link + '","' + row.fileName.replace(/"/g, '""') + '")', { formula: true });
    else put('fileName', row.fileName);
  } else if (map.driveLink !== undefined) {
    put('driveLink', link || 'syncing: ' + row.fileName);
  }
  if (map.fileName !== undefined && map.driveLink !== undefined) put('driveLink', link || 'syncing: ' + row.fileName);
  put('localPath', row.localPath || '');

  // Date + Slot (or one combined column).
  if (map.scheduledAt !== undefined) {
    put('scheduledAt', scheduled);
  } else if (map.scheduleDate !== undefined) {
    var dateCell = sheet.getRange(rowNumber, map.scheduleDate + 1);
    var fmt = dateCell.getNumberFormat();
    if (!fmt || fmt === '@' || fmt === '0' || /^general$/i.test(fmt)) dateCell.setNumberFormat('yyyy-mm-dd');
    dateCell.setValue(Utilities.parseDate(slot.date, CONFIG.TIMEZONE, 'yyyy-MM-dd'));
    if (map.scheduleTime !== undefined) {
      var opts = options_(sheet, hr, map.scheduleTime);
      var value = slot.time;
      if (opts.length) {
        value = null;
        for (var i = 0; i < opts.length; i++) if (timeToken_(opts[i]) === slot.time) { value = opts[i]; break; }
      }
      if (value === null) unmatched.push('slot (no dropdown option for ' + slot.time + ')');
      else sheet.getRange(rowNumber, map.scheduleTime + 1).setValue(value);
    }
  } else {
    unmatched.push('schedule');
  }

  // Overall status column, if the sheet has one. Never undo what the poster wrote (e.g. "Posted").
  if (map.status !== undefined && (!existing || String(sheet.getRange(existing, map.status + 1).getValue()).trim() === '')) put('status', row.status || '');

  // Per-platform status dropdowns: a new row starts as "Ready"; a re-logged row keeps whatever Gemini set.
  if (!existing) {
    var wanted = String(row.platforms || 'facebook instagram tiktok').toLowerCase();
    [['statusFB', 'facebook'], ['statusIG', 'instagram'], ['statusTT', 'tiktok']].forEach(function (p) {
      if (map[p[0]] === undefined || wanted.indexOf(p[1]) < 0) return;
      var opts = options_(sheet, hr, map[p[0]]);
      var pick = null;
      if (!opts.length) pick = 'Ready to post';
      else for (var i = 0; i < opts.length; i++) if (CONFIG.READY_PATTERN.test(opts[i])) { pick = opts[i]; break; }
      if (pick === null) unmatched.push(p[1] + ' status (no "ready" option)');
      else sheet.getRange(rowNumber, map[p[0]] + 1).setValue(pick);
    });
  }

  // Notes: Drive link and post settings for whoever posts (Gemini).
  var notes = [];
  if (row.notes) notes.push(row.notes);
  notes.push(link ? 'Video: ' + link : 'Video: syncing (' + row.fileName + ')');
  if (row.postSettings) notes.push('Post settings: ' + row.postSettings);
  if (row.duration || row.format) notes.push([row.duration, row.format].filter(Boolean).join(', '));
  put('notes', notes.join(' | '));

  return { ok: true, rowNumber: rowNumber, updated: !!existing, slot: scheduled, driveLink: link, unmatched: unmatched };
}

function link_(sheet, fileName) {
  var hr = headerRow_(sheet);
  var map = mapHeaders_(headers_(sheet, hr));
  var rowNumber = findRow_(sheet, map, hr, fileName);
  if (!rowNumber) return { ok: false, error: 'no row for ' + fileName };
  var file = findDriveFile_(fileName);
  if (!file) return { ok: true, rowNumber: rowNumber, driveLink: null, driveError: driveError_, folderFiles: folderFiles_() };
  var url = file.getUrl();
  if (map.fileName !== undefined) {
    sheet.getRange(rowNumber, map.fileName + 1).setFormula('=HYPERLINK("' + url + '","' + fileName.replace(/"/g, '""') + '")');
  }
  if (map.driveLink !== undefined) sheet.getRange(rowNumber, map.driveLink + 1).setValue(url);
  if (map.notes !== undefined) {
    var cell = sheet.getRange(rowNumber, map.notes + 1);
    cell.setValue(String(cell.getValue()).replace('Video: syncing (' + fileName + ')', 'Video: ' + url));
  }
  return { ok: true, rowNumber: rowNumber, driveLink: url };
}

// ---- slots ----

function nextSlot_(sheet, map, hr, skipRow) {
  var taken = {};
  var last = sheet.getLastRow();
  if (last > hr) {
    var data = sheet.getRange(hr + 1, 1, last - hr, sheet.getLastColumn()).getValues();
    data.forEach(function (r, i) {
      if (i + hr + 1 === skipRow) return;
      var s = slotFromRow_(r, map);
      if (s) taken[s.date + ' ' + s.time] = true;
    });
  }
  var earliest = new Date(Date.now() + CONFIG.MIN_LEAD_MINUTES * 60000);
  var day = new Date();
  for (var d = 0; d < 400; d++) {
    var dateStr = Utilities.formatDate(new Date(day.getTime() + d * 86400000), CONFIG.TIMEZONE, 'yyyy-MM-dd');
    for (var i = 0; i < CONFIG.SLOTS.length; i++) {
      var t = CONFIG.SLOTS[i];
      if (taken[dateStr + ' ' + t]) continue;
      if (slotDate_(dateStr, t) < earliest) continue;
      return { date: dateStr, time: t };
    }
  }
  throw new Error('no free slot found');
}

function readSlot_(sheet, map, rowNumber) {
  var r = sheet.getRange(rowNumber, 1, 1, sheet.getLastColumn()).getValues()[0];
  return slotFromRow_(r, map);
}

function slotFromRow_(r, map) {
  if (map.scheduledAt !== undefined && r[map.scheduledAt] !== '') return parseSlot_(r[map.scheduledAt], null);
  if (map.scheduleDate !== undefined && r[map.scheduleDate] !== '') {
    return parseSlot_(r[map.scheduleDate], map.scheduleTime !== undefined ? r[map.scheduleTime] : null);
  }
  return null;
}

function parseSlot_(dateVal, timeVal) {
  var date, time;
  if (dateVal instanceof Date) {
    date = Utilities.formatDate(dateVal, CONFIG.TIMEZONE, 'yyyy-MM-dd');
    time = Utilities.formatDate(dateVal, CONFIG.TIMEZONE, 'HH:mm');
    if (time === '00:00') time = null; // a plain date cell: the time comes from the Slot column
  } else {
    var m = String(dateVal).match(/(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2}))?/);
    if (!m) return null;
    date = m[1] + '-' + pad_(m[2]) + '-' + pad_(m[3]);
    time = m[4] ? pad_(m[4]) + ':' + m[5] : null;
  }
  if (timeVal !== null && timeVal !== undefined && timeVal !== '') time = timeToken_(timeVal) || time;
  return time ? { date: date, time: time } : null;
}

// "9:00 AM", "09:00", "9AM", "Morning (9am)", a Date  ->  "HH:mm", or null.
function timeToken_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, CONFIG.TIMEZONE, 'HH:mm');
  var s = String(v);
  var t = s.match(/(\d{1,2}):(\d{2})\s*(am|pm)?/i) || s.match(/(\d{1,2})()\s*(am|pm)/i);
  if (!t) return null;
  var h = Number(t[1]);
  var ap = t[3] ? t[3].toLowerCase() : '';
  if (ap === 'pm' && h < 12) h += 12;
  if (ap === 'am' && h === 12) h = 0;
  return pad_(h) + ':' + (t[2] || '00');
}

function slotDate_(dateStr, time) {
  // Asia/Manila has no DST, so a fixed offset is safe.
  return new Date(dateStr + 'T' + time + ':00+08:00');
}

// ---- helpers ----

function getSheet_() {
  // Bound to the sheet: the active spreadsheet. Standalone project: open the sheet by ID.
  var ss = SpreadsheetApp.getActiveSpreadsheet() || SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID);
  var sheets = ss.getSheets();
  for (var i = 0; i < sheets.length; i++) if (sheets[i].getSheetId() === CONFIG.SHEET_GID) return sheets[i];
  return sheets[0];
}

function norm_(s) { return String(s).toLowerCase().replace(/[\s_\-()\[\]]/g, ''); }

// The header row is the first row in the top rows with 4+ recognised column names; row 1 if none.
function headerRow_(sheet) {
  var rows = Math.min(CONFIG.HEADER_SCAN_ROWS, Math.max(sheet.getLastRow(), 1));
  var cols = Math.max(sheet.getLastColumn(), 1);
  var data = sheet.getRange(1, 1, rows, cols).getValues();
  for (var r = 0; r < data.length; r++) {
    var found = Object.keys(mapHeaders_(data[r].map(function (h) { return String(h).trim(); }))).length;
    if (found >= 4) return r + 1;
  }
  return 1;
}

function headers_(sheet, hr) {
  var cols = Math.max(sheet.getLastColumn(), 1);
  return sheet.getRange(hr, 1, 1, cols).getValues()[0].map(function (h) { return String(h).trim(); });
}

function mapHeaders_(hdrs) {
  var map = {};
  var used = {};
  // Exact alias matches only, first alias list wins, each column used once.
  Object.keys(FIELDS).forEach(function (key) {
    var aliases = FIELDS[key].map(norm_);
    for (var i = 0; i < hdrs.length; i++) {
      if (used[i] || hdrs[i] === '') continue;
      if (aliases.indexOf(norm_(hdrs[i])) >= 0) { map[key] = i; used[i] = true; return; }
    }
  });
  return map;
}

// Dropdown choices of a column, read from the first data-validated cell under the header.
function options_(sheet, hr, col) {
  var maxRows = Math.max(sheet.getMaxRows() - hr, 1);
  var rules = sheet.getRange(hr + 1, col + 1, Math.min(60, maxRows), 1).getDataValidations();
  for (var i = 0; i < rules.length; i++) {
    var rule = rules[i][0];
    if (!rule) continue;
    var type = rule.getCriteriaType();
    var vals = rule.getCriteriaValues();
    if (type === SpreadsheetApp.DataValidationCriteria.VALUE_IN_LIST) return vals[0].map(String);
    if (type === SpreadsheetApp.DataValidationCriteria.VALUE_IN_RANGE) {
      return vals[0].getValues().map(function (x) { return String(x[0]); }).filter(Boolean);
    }
  }
  return [];
}

// First row under the header with no Video File, Topic or Date yet (pre-formatted blank rows count as empty).
function emptyRow_(sheet, map, hr) {
  var last = sheet.getLastRow();
  var keys = [map.fileName, map.driveLink, map.topic, map.scheduleDate, map.scheduledAt].filter(function (c) { return c !== undefined; });
  if (last > hr && keys.length) {
    var data = sheet.getRange(hr + 1, 1, last - hr, sheet.getLastColumn()).getValues();
    for (var i = 0; i < data.length; i++) {
      var blank = true;
      for (var j = 0; j < keys.length; j++) if (String(data[i][keys[j]]).trim() !== '') blank = false;
      if (blank) return hr + 1 + i;
    }
  }
  return Math.max(last, hr) + 1;
}

function findRow_(sheet, map, hr, fileName) {
  var last = sheet.getLastRow();
  if (last <= hr) return null;
  var cols = [map.fileName, map.driveLink, map.localPath].filter(function (c) { return c !== undefined; });
  if (!cols.length) return null;
  var data = sheet.getRange(hr + 1, 1, last - hr, sheet.getLastColumn()).getValues();
  for (var i = 0; i < data.length; i++) {
    for (var j = 0; j < cols.length; j++) {
      var v = String(data[i][cols[j]]);
      if (v === fileName || v === 'syncing: ' + fileName || /[\\\/]/.test(v) && v.split(/[\\\/]/).pop() === fileName) return i + hr + 1;
    }
  }
  return null;
}

function getFolder_() {
  if (CONFIG.DRIVE_FOLDER_ID) return DriveApp.getFolderById(CONFIG.DRIVE_FOLDER_ID);
  var it = DriveApp.getFoldersByName(CONFIG.DRIVE_FOLDER_NAME);
  return it.hasNext() ? it.next() : DriveApp.createFolder(CONFIG.DRIVE_FOLDER_NAME);
}

var driveError_ = '';

function folderFiles_() {
  try {
    var names = [], it = getFolder_().getFiles();
    while (it.hasNext() && names.length < 30) names.push(it.next().getName());
    return names;
  } catch (err) { return ['ERROR: ' + String(err)]; }
}

function findDriveFile_(fileName) {
  var folder;
  try { folder = getFolder_(); } catch (err) { driveError_ = String(err); return null; }
  var it = folder.getFilesByName(fileName);
  if (!it.hasNext()) return null;
  var file = it.next();
  if (CONFIG.SHARE_ANYONE_WITH_LINK) file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  return file;
}

function pad_(n) { n = String(n); return n.length < 2 ? '0' + n : n; }

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
