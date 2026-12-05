/**
 * CRM_Suppression.gs — Import guard, Suppression List and sync controls
 * (Reconstruction Phase 00 containment)
 * ---------------------------------------------------------------------------
 * Purpose: make sure no import path (the "Import Prospects..." dialog, "Sync
 * Prospects", or the hourly Auto Sync, which all go through
 * importProspectsFromCsv_ in CRM_Import.gs) can bring back a prospect that
 * was archived, marked Do Not Contact, or closed (lost / not interested).
 *
 * The original duplicate check matched only exact "Business|Website" text,
 * so a prospect came back as a brand-new lead when:
 *   - the CSV spelled the website differently (https://www.x.com/ vs x.com),
 *   - the business name changed slightly ("Chen Dental, PLLC"),
 *   - a website was added later to a row that had none, or
 *   - the archived row was deleted from Prospects.
 *
 * This file adds:
 *   1. Wider matching. Organisation identity = website domain or normalised
 *      business name + city: a match with an existing Prospects row means
 *      "duplicate, skip". Contact identity = email or phone digits: these
 *      only SUPPRESS (a Do Not Contact applies to that person and channel),
 *      they never make two different organisations duplicates, because one
 *      person can legitimately be the contact for several organisations.
 *   2. A "Suppression List" sheet: an append-only, permanent record of every
 *      archived / Do Not Contact / closed prospect's identifiers. Rows are
 *      added automatically before each import, so a match is still blocked
 *      even if the Prospects row is later deleted. Owners may add rows by
 *      hand (for example an opt-out received by phone).
 *   3. A sync off switch: Script Property PROSPECT_SYNC_DISABLED = true stops
 *      "Sync Prospects" and Auto Sync before any GitHub request.
 *   4. reconcileProspectsCsvFromGithub(): READ-ONLY comparison of the GitHub
 *      CSV against the CRM, for the migration away from storing prospects in
 *      GitHub. Writes nothing.
 *
 * Never edits or deletes an existing Prospects row. The only writes are
 * appends to the Suppression List sheet (created on first use).
 */

const SUPPRESSION_SHEET_NAME = 'Suppression List';
const SUPPRESSION_HEADERS = ['Added', 'Business', 'City', 'Website Domain', 'Email', 'Phone', 'Reason', 'Source'];
const SUPPRESSED_PROSPECT_STATUSES = ['archived', 'do not contact', 'closed — lost', 'closed — not interested'];

// ── Normalisation ──────────────────────────────────────────────────────────

function suppNormDomain_(value) {
  let s = String(value || '').trim().toLowerCase();
  if (!s) return '';
  s = s.replace(/^[a-z]+:\/\//, '').replace(/^www\./, '');
  s = s.split(/[\/?#]/)[0].replace(/:\d+$/, '').replace(/\.+$/, '');
  return /^[a-z0-9.-]+\.[a-z]{2,}$/.test(s) ? s : '';
}

function suppNormEmail_(value) {
  const s = String(value || '').trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) ? s : '';
}

function suppNormPhone_(value) {
  let d = String(value || '').replace(/\D/g, '');
  if (d.length === 11 && d.charAt(0) === '1') d = d.slice(1);
  return d.length >= 10 ? d : '';
}

const SUPP_NAME_SUFFIXES = ['llc', 'inc', 'pllc', 'pa', 'pc', 'co', 'corp', 'corporation', 'ltd', 'company',
  'dds', 'dmd', 'md', 'the'];

function suppNormName_(value) {
  let s = String(value || '').toLowerCase().replace(/&/g, ' and ');
  s = s.replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  const words = s.split(' ').filter(function (w) { return w && SUPP_NAME_SUFFIXES.indexOf(w) === -1; });
  return words.join(' ');
}

/** Identity keys for one prospect-like record {business, city, website, email, phone}. */
function prospectMatchKeys_(rec) {
  const keys = [];
  const d = suppNormDomain_(rec.website);
  const e = suppNormEmail_(rec.email);
  const p = suppNormPhone_(rec.phone);
  const n = suppNormName_(rec.business);
  if (d) keys.push('d:' + d);
  if (e) keys.push('e:' + e);
  if (p) keys.push('p:' + p);
  if (n) keys.push('n:' + n + '|' + String(rec.city || '').trim().toLowerCase());
  return keys;
}

/** Organisation keys (domain, name+city) decide duplicates; contact keys only suppress. */
function suppIsOrgKey_(key) {
  return key.indexOf('d:') === 0 || key.indexOf('n:') === 0;
}

function isSuppressedProspectStatus_(status, archivedDate) {
  return SUPPRESSED_PROSPECT_STATUSES.indexOf(String(status || '').trim().toLowerCase()) !== -1 ||
    String(archivedDate || '').trim() !== '';
}

// ── Sheet access ───────────────────────────────────────────────────────────

function suppReadTable_(sheet) {
  if (!sheet || sheet.getLastRow() < 1) return { headers: [], rows: [] };
  const lastRow = sheet.getLastRow();
  const lastCol = sheet.getLastColumn ? sheet.getLastColumn() : 0;
  if (!lastCol) return { headers: [], rows: [] };
  const values = sheet.getRange(1, 1, lastRow, lastCol).getValues();
  return { headers: values[0].map(function (h) { return String(h).trim(); }), rows: values.slice(1) };
}

function suppRecordFromRow_(headers, row) {
  const get = function (name) { const i = headers.indexOf(name); return i === -1 ? '' : row[i]; };
  return {
    business: get('Business'), city: get('City'), website: get('Website') || get('Website Domain'),
    email: get('Email'), phone: get('Phone'), status: get('Status'), archivedDate: get('Archived Date')
  };
}

function ensureSuppressionSheet_(ss) {
  let sheet = ss.getSheetByName(SUPPRESSION_SHEET_NAME);
  if (!sheet) sheet = ss.insertSheet(SUPPRESSION_SHEET_NAME);
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, SUPPRESSION_HEADERS.length).setValues([SUPPRESSION_HEADERS])
      .setFontWeight('bold').setBackground('#1a1a2e').setFontColor('#ffffff');
    if (sheet.setFrozenRows) sheet.setFrozenRows(1);
  }
  return sheet;
}

// ── Import guard ───────────────────────────────────────────────────────────

/**
 * Builds the guard used by importProspectsFromCsv_.
 * options.persist (default true): append newly protected prospects to the
 * Suppression List before classifying. Pass false for read-only use.
 * Returns { classify(rec) -> 'suppressed' | 'duplicate' | 'new', add(rec), stats }.
 */
function prepareImportGuard_(options) {
  const persist = !options || options.persist !== false;
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const index = {}; // key -> 'suppressed' | 'existing'
  const stats = { suppressionRowsAdded: 0 };

  const suppSheet = persist ? ensureSuppressionSheet_(ss) : ss.getSheetByName(SUPPRESSION_SHEET_NAME);
  const supp = suppReadTable_(suppSheet);
  supp.rows.forEach(function (row) {
    prospectMatchKeys_(suppRecordFromRow_(supp.headers, row)).forEach(function (k) { index[k] = 'suppressed'; });
  });

  const prospects = suppReadTable_(ss.getSheetByName('Prospects'));
  const toAppend = [];
  const now = new Date();
  prospects.rows.forEach(function (row) {
    const rec = suppRecordFromRow_(prospects.headers, row);
    const keys = prospectMatchKeys_(rec);
    if (!keys.length) return;
    if (isSuppressedProspectStatus_(rec.status, rec.archivedDate)) {
      const alreadyListed = keys.some(function (k) { return index[k] === 'suppressed'; });
      keys.forEach(function (k) { index[k] = 'suppressed'; });
      if (!alreadyListed) {
        toAppend.push([now, rec.business, rec.city, suppNormDomain_(rec.website), suppNormEmail_(rec.email),
          suppNormPhone_(rec.phone), String(rec.status || 'Archived'), 'Prospects (automatic)']);
      }
    } else {
      keys.forEach(function (k) { if (index[k] !== 'suppressed' && suppIsOrgKey_(k)) index[k] = 'existing'; });
    }
  });

  if (persist && toAppend.length) {
    suppSheet.getRange(suppSheet.getLastRow() + 1, 1, toAppend.length, SUPPRESSION_HEADERS.length).setValues(toAppend);
    stats.suppressionRowsAdded = toAppend.length;
  }

  return {
    stats: stats,
    classify: function (rec) {
      const keys = prospectMatchKeys_(rec);
      if (keys.some(function (k) { return index[k] === 'suppressed'; })) return 'suppressed';
      if (keys.some(function (k) { return index[k] === 'existing'; })) return 'duplicate';
      return 'new';
    },
    add: function (rec) {
      prospectMatchKeys_(rec).forEach(function (k) { if (!index[k] && suppIsOrgKey_(k)) index[k] = 'existing'; });
    }
  };
}

/** Maps an import row (array aligned to targetHeaders) to a match record. */
function importRowToMatchRecord_(targetHeaders, mappedRow) {
  const get = function (name) { const i = targetHeaders.indexOf(name); return i === -1 ? '' : mappedRow[i]; };
  return { business: get('Business'), city: get('City'), website: get('Website'), email: get('Email'), phone: get('Phone') };
}

// ── Sync off switch ────────────────────────────────────────────────────────

function isProspectSyncDisabled_() {
  const v = String(PropertiesService.getScriptProperties().getProperty('PROSPECT_SYNC_DISABLED') || '').trim().toLowerCase();
  return v === 'true' || v === 'yes' || v === '1';
}

const PROSPECT_SYNC_DISABLED_MESSAGE =
  'GitHub prospect sync is turned off (Script Property PROSPECT_SYNC_DISABLED). ' +
  'The CRM sheet is the system of record: add new prospects with "Import Prospects..." or directly in Prospects.';

// ── Migration helper (read-only) ───────────────────────────────────────────

/**
 * READ-ONLY. Compares outreach/prospects.csv on GitHub with the CRM and logs
 * how many CSV rows are already in Prospects, protected by suppression, or
 * missing. Run from the Apps Script editor before turning off GitHub sync.
 * Writes nothing to any sheet. Works with either CRM_Sync.gs version (with
 * or without getGithubToken_).
 */
function reconcileProspectsCsvFromGithub() {
  const token = typeof getGithubToken_ === 'function' ? getGithubToken_() : undefined;
  const sha = getLatestProspectsCommitSha_(token);
  if (!sha.ok) { Logger.log('Reconciliation stopped: ' + sha.message); return { ok: false, message: sha.message }; }
  const raw = fetchRawFileAtCommit_(sha.sha, token);
  if (!raw.ok) { Logger.log('Reconciliation stopped: ' + raw.message); return { ok: false, message: raw.message }; }
  const report = reconcileProspectsCsv_(raw.csvText);
  report.commit = sha.sha;
  Logger.log(JSON.stringify(report, null, 2));
  return report;
}

function reconcileProspectsCsv_(csvText) {
  const rows = parseCsv_(csvText);
  const report = { ok: true, csvRows: 0, inCrm: 0, suppressed: 0, missing: 0, missingBusinesses: [] };
  if (!rows.length) return report;
  const prospectsDef = SHEET_DEFS.find(function (d) { return d.name === 'Prospects'; });
  const target = prospectsDef.headers;
  const csvHeaders = rows[0].map(function (h) { return String(h).trim(); });
  const colFor = function (name) {
    let i = csvHeaders.findIndex(function (h) { return h.toLowerCase() === name.toLowerCase(); });
    if (i === -1) {
      Object.keys(IMPORT_HEADER_ALIASES).forEach(function (alias) {
        if (IMPORT_HEADER_ALIASES[alias] === name && i === -1) i = csvHeaders.indexOf(alias);
      });
    }
    return i;
  };
  const cols = {}; ['Business', 'City', 'Website', 'Email', 'Phone'].forEach(function (n) { cols[n] = colFor(n); });
  const guard = prepareImportGuard_({ persist: false });
  for (let r = 1; r < rows.length; r++) {
    const row = rows[r];
    if (row.every(function (c) { return String(c).trim() === ''; })) continue;
    const pick = function (n) { return cols[n] === -1 ? '' : row[cols[n]]; };
    const rec = { business: pick('Business'), city: pick('City'), website: pick('Website'), email: pick('Email'), phone: pick('Phone') };
    if (!String(rec.business).trim()) continue;
    report.csvRows++;
    const verdict = guard.classify(rec);
    if (verdict === 'suppressed') report.suppressed++;
    else if (verdict === 'duplicate') report.inCrm++;
    else { report.missing++; report.missingBusinesses.push(String(rec.business)); }
  }
  void target;
  return report;
}
