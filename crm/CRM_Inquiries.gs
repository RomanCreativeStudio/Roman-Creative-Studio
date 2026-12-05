/**
 * CRM_Inquiries.gs — Website Inquiry Intake (Reconstruction Phase 00)
 * ---------------------------------------------------------------------------
 * Receives contact-form messages, appointment requests and newsletter
 * sign-ups from the website's Cloudflare Pages Function (/api/inquiry) and
 * appends them to an "Inquiries" sheet in this CRM.
 *
 * This is the ONLY part of the CRM that is reached over the web, and only
 * once the owner deploys the script as a Web App (see crm/README.md,
 * "Website Inquiry Intake"). Until then nothing here runs.
 *
 * Safety properties:
 *   - Every request must carry the shared secret stored in Script Property
 *     INQUIRY_WEBHOOK_SECRET (constant-time comparison). No secret in source.
 *   - Append-only: never edits, moves or deletes Prospects or any other
 *     existing sheet/record. Promotion of an inquiry to a Prospect, Meeting
 *     or Client is a manual owner decision.
 *   - Idempotent: a repeated Submission ID is acknowledged, not duplicated.
 *   - Spreadsheet formula injection is neutralised (=, +, -, @ prefixes).
 *   - "Marketing Consent" covers EMAIL only. "SMS Consent" is always
 *     "No (not collected)": no website form asks for text-message consent.
 *   - Optional owner notification (Script Property INQUIRY_NOTIFY_EMAIL)
 *     goes ONLY to the owner's own address; nothing is ever sent to the
 *     person who submitted the form.
 *   - Responds { ok: true } only after the row is written.
 */

const INQUIRY_SHEET_NAME = 'Inquiries';
const INQUIRY_HEADERS = [
  'Received', 'Submission ID', 'Type', 'Status', 'First Name', 'Last Name',
  'Email', 'Phone', 'Organization', 'Org Type', 'Budget', 'Website',
  'Message / Goal', 'Preferred Date', 'Preferred Time', 'Time Zone',
  'Marketing Consent', 'Consent Text', 'Consent Version', 'Consent Recorded',
  'Source Page', 'Owner Notes', 'SMS Consent'
];
const INQUIRY_TYPES = ['contact', 'booking', 'newsletter'];

function doPost(e) {
  try {
    const body = parseInquiryBody_(e);
    const props = PropertiesService.getScriptProperties();
    const expected = String(props.getProperty('INQUIRY_WEBHOOK_SECRET') || '');
    if (expected.length < 24) return inquiryJson_({ ok: false, error: 'not_configured' });
    if (!body || !inquiryConstantTimeEquals_(String(body.secret || ''), expected)) {
      return inquiryJson_({ ok: false, error: 'unauthorized' });
    }
    const result = recordInquiry_(body.record);
    if (result.ok && !result.duplicate) notifyOwnerOfInquiry_(body.record, props);
    return inquiryJson_(result);
  } catch (err) {
    console.error('Inquiry intake failed: ' + (err && err.message));
    return inquiryJson_({ ok: false, error: 'server_error' });
  }
}

/** GET returns a non-sensitive liveness reply so the URL can be verified. */
function doGet() {
  return inquiryJson_({ ok: true, service: 'rcs-crm-inquiry-intake' });
}

function parseInquiryBody_(e) {
  if (!e || !e.postData || !e.postData.contents) return null;
  try { return JSON.parse(e.postData.contents); } catch (_) { return null; }
}

function inquiryJson_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function inquiryConstantTimeEquals_(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Neutralise values Sheets would interpret as formulas. */
function inquirySafeCell_(v) {
  if (v === null || v === undefined) return '';
  let s = String(v).slice(0, 5000);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return s;
}

function validateInquiryRecord_(r) {
  if (!r || typeof r !== 'object') return 'missing record';
  if (INQUIRY_TYPES.indexOf(r.type) === -1) return 'bad type';
  if (!/^[A-Za-z0-9-]{8,64}$/.test(String(r.id || ''))) return 'bad id';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(r.email || ''))) return 'bad email';
  if (r.type === 'contact' && (!r.firstName || !r.message)) return 'incomplete contact';
  if (r.type === 'booking' && (!r.firstName || !r.preferredDate)) return 'incomplete booking';
  return '';
}

function ensureInquirySheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(INQUIRY_SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(INQUIRY_SHEET_NAME);
  }
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, INQUIRY_HEADERS.length).setValues([INQUIRY_HEADERS])
      .setFontWeight('bold').setBackground('#1a1a2e').setFontColor('#ffffff');
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function recordInquiry_(r) {
  const problem = validateInquiryRecord_(r);
  if (problem) return { ok: false, error: 'invalid_record', detail: problem };

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) return { ok: false, error: 'busy' };
  try {
    const sheet = ensureInquirySheet_();
    const last = sheet.getLastRow();
    if (last > 1) {
      const ids = sheet.getRange(2, 2, last - 1, 1).getValues();
      for (let i = 0; i < ids.length; i++) {
        if (String(ids[i][0]) === String(r.id)) return { ok: true, id: r.id, duplicate: true };
      }
    }
    const consent = r.consent || {};
    const row = [
      r.receivedAt || new Date().toISOString(), r.id, r.type, r.status || 'New',
      r.firstName, r.lastName, r.email, r.phone, r.organization, r.orgType,
      r.budget, r.website, r.type === 'booking' ? r.goal : r.message,
      r.preferredDate, r.preferredTime, r.timezone,
      consent.marketing ? 'Yes' : 'No', consent.marketingText, consent.version,
      consent.recordedAt, r.sourcePage, '',
      // Email marketing consent never implies SMS consent; no form collects it.
      consent.sms === true ? 'Yes' : 'No (not collected)'
    ].map(inquirySafeCell_);
    sheet.appendRow(row);
    SpreadsheetApp.flush();
    return { ok: true, id: r.id, duplicate: false };
  } finally {
    lock.releaseLock();
  }
}

function notifyOwnerOfInquiry_(r, props) {
  const to = String(props.getProperty('INQUIRY_NOTIFY_EMAIL') || '').trim();
  if (!to) return;
  try {
    const label = { contact: 'Contact message', booking: 'APPOINTMENT REQUEST (unconfirmed)', newsletter: 'Newsletter sign-up' }[r.type];
    const lines = [
      label + ' received ' + r.receivedAt,
      'Name: ' + [r.firstName, r.lastName].filter(Boolean).join(' '),
      'Email: ' + r.email,
      r.phone ? 'Phone: ' + r.phone + ' (no SMS consent: call or email only)' : '',
      r.organization ? 'Organization: ' + r.organization : '',
      r.type === 'booking' ? 'Requested: ' + r.preferredDate + ' / ' + r.preferredTime + ' (' + (r.timezone || 'tz unknown') + ')' : '',
      r.type === 'booking' ? 'ACTION: confirm a time with the requester. They have been told it is NOT yet confirmed.' : '',
      '',
      'Full record: Inquiries sheet, Submission ID ' + r.id
    ].filter(function (l) { return l !== ''; });
    MailApp.sendEmail({ to: to, subject: '[RCS website] ' + label, body: lines.join('\n') });
  } catch (err) {
    // Notification is best-effort; the record is already stored.
    console.warn('Inquiry notification failed: ' + (err && err.message));
  }
}
