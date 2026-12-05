/* ============================================================
   ROMAN CREATIVE STUDIO — INQUIRY FORMS
   Progressive enhancement for every <form data-inquiry="...">.
   Sends submissions to /api/inquiry (Cloudflare Pages Function) and
   shows success ONLY when the server confirms the CRM stored the
   record. Any failure keeps the user's input and says plainly that
   the message was not sent.
   ============================================================ */

(function () {
  'use strict';

  var ENDPOINT = '/api/inquiry';
  var FALLBACK_EMAIL = 'Alexander@romancreativestudio.co';

  function meta(name) {
    var el = document.querySelector('meta[name="' + name + '"]');
    return el ? (el.getAttribute('content') || '').trim() : '';
  }

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function localISO(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }

  var EMAIL_RE = /^[^\s@<>()[\]\\,;:"]+@[^\s@]+\.[A-Za-z]{2,}$/;

  /* ── Field error helpers ─────────────────────────────────── */

  function errorEl(field) {
    var group = field.closest('.form-group') || field.parentElement;
    var el = group.querySelector('.form-error');
    if (!el) {
      el = document.createElement('p');
      el.className = 'form-error';
      el.id = (field.id || field.name) + '-error';
      group.appendChild(el);
    }
    if (!el.id) el.id = (field.id || field.name) + '-error';
    return el;
  }

  function setFieldError(field, message) {
    var el = errorEl(field);
    el.textContent = message || '';
    if (message) {
      field.classList.add('error');
      field.setAttribute('aria-invalid', 'true');
      var described = (field.getAttribute('aria-describedby') || '').split(' ').filter(Boolean);
      if (described.indexOf(el.id) === -1) described.push(el.id);
      field.setAttribute('aria-describedby', described.join(' '));
    } else {
      field.classList.remove('error');
      field.removeAttribute('aria-invalid');
    }
  }

  function clientValidate(form) {
    var firstInvalid = null;
    var fields = form.querySelectorAll('input, select, textarea');
    Array.prototype.forEach.call(fields, function (field) {
      if (field.type === 'hidden' || field.closest('.hp-field') || !field.name) return;
      var v = (field.value || '').trim();
      var msg = '';
      if (field.required && !v) msg = 'This field is required.';
      else if (v && field.type === 'email' && !EMAIL_RE.test(v)) msg = 'Please enter a valid email address.';
      else if (v && field.minLength > 0 && v.length < field.minLength) msg = 'Please enter at least ' + field.minLength + ' characters.';
      else if (v && field.type === 'date' && field.min && v < field.min) msg = 'Please choose a date in the future.';
      else if (v && field.type === 'date' && field.max && v > field.max) msg = 'Please choose an earlier date.';
      else if (v && field.type === 'date') {
        var day = new Date(v + 'T12:00:00').getDay();
        if (day === 0 || day === 6) msg = 'Calls are scheduled Monday to Friday. Please choose a weekday.';
      }
      setFieldError(field, msg);
      if (msg && !firstInvalid) firstInvalid = field;
    });
    return firstInvalid;
  }

  /* ── Status banner ───────────────────────────────────────── */

  function statusEl(form) {
    var el = form.querySelector('.form-status');
    if (!el) {
      el = document.createElement('div');
      el.className = 'form-status';
      el.setAttribute('role', 'alert');
      el.hidden = true;
      var btn = form.querySelector('[type="submit"]');
      form.insertBefore(el, btn ? btn.nextSibling : null);
    }
    return el;
  }

  function showStatus(form, kind, message) {
    var el = statusEl(form);
    el.className = 'form-status form-status--' + kind;
    el.textContent = message;
    el.hidden = !message;
  }

  /* ── Serialisation ───────────────────────────────────────── */

  function serialise(form) {
    var data = {};
    Array.prototype.forEach.call(form.elements, function (el) {
      if (!el.name || el.disabled) return;
      if (el.type === 'checkbox') data[el.name] = el.checked;
      else if (el.type === 'radio') { if (el.checked) data[el.name] = el.value; }
      else data[el.name] = el.value;
    });
    data.type = form.getAttribute('data-inquiry');
    data.sourcePage = window.location.pathname;
    data.started_at = Number(form.getAttribute('data-started-at')) || 0;
    if (form.getAttribute('data-inquiry') === 'booking') {
      try { data.timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) { data.timezone = ''; }
    }
    return data;
  }

  /* ── Turnstile (optional, enabled by <meta name="rcs-turnstile-sitekey">) ── */

  var turnstileKey = meta('rcs-turnstile-sitekey');
  var turnstileLoading = null;

  function loadTurnstile() {
    if (!turnstileKey) return Promise.resolve(null);
    if (turnstileLoading) return turnstileLoading;
    turnstileLoading = new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      s.async = true;
      s.onload = function () { resolve(window.turnstile); };
      s.onerror = reject;
      document.head.appendChild(s);
    });
    return turnstileLoading;
  }

  function mountTurnstile(form) {
    if (!turnstileKey) return;
    var holder = document.createElement('div');
    holder.className = 'form-turnstile';
    var btn = form.querySelector('[type="submit"]');
    form.insertBefore(holder, btn);
    loadTurnstile().then(function (ts) {
      if (ts) form._turnstileId = ts.render(holder, { sitekey: turnstileKey, theme: 'dark' });
    }).catch(function () {
      showStatus(form, 'error', 'The spam-protection check could not load. Please email ' + FALLBACK_EMAIL + ' instead.');
    });
  }

  /* ── Submission ──────────────────────────────────────────── */

  function setBusy(form, busy) {
    var btn = form.querySelector('[type="submit"]');
    if (!btn) return;
    if (busy) {
      btn.setAttribute('data-label', btn.innerHTML);
      btn.textContent = 'Sending…';
      btn.disabled = true;
      form.setAttribute('aria-busy', 'true');
    } else {
      if (btn.getAttribute('data-label')) btn.innerHTML = btn.getAttribute('data-label');
      btn.disabled = false;
      form.removeAttribute('aria-busy');
    }
  }

  function resetTurnstile(form) {
    if (window.turnstile && form._turnstileId !== undefined) window.turnstile.reset(form._turnstileId);
  }

  function onSubmit(e) {
    var form = e.currentTarget;
    e.preventDefault();
    if (form.getAttribute('aria-busy') === 'true') return;
    showStatus(form, '', '');

    var invalid = clientValidate(form);
    if (invalid) {
      showStatus(form, 'error', 'Please correct the highlighted fields.');
      invalid.focus();
      return;
    }

    var payload = serialise(form);
    if (turnstileKey) {
      payload.turnstileToken = window.turnstile && form._turnstileId !== undefined
        ? window.turnstile.getResponse(form._turnstileId) : '';
      if (!payload.turnstileToken) {
        showStatus(form, 'error', 'Please complete the verification check.');
        return;
      }
    }

    setBusy(form, true);
    fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
      body: JSON.stringify(payload),
      credentials: 'same-origin'
    }).then(function (res) {
      return res.json().catch(function () { return null; }).then(function (data) {
        return { res: res, data: data };
      });
    }).then(function (r) {
      setBusy(form, false);
      if (r.res.ok && r.data && r.data.ok === true) {
        var success = document.getElementById(form.getAttribute('data-success'));
        var msg = success && success.querySelector('[data-success-message]');
        if (msg && r.data.message) msg.textContent = r.data.message;
        form.reset();
        form.hidden = true;
        if (success) {
          success.hidden = false;
          success.style.display = '';
          success.setAttribute('tabindex', '-1');
          success.focus();
        }
        return;
      }
      resetTurnstile(form);
      var data = r.data || {};
      if (data.fields) {
        var first = null;
        Object.keys(data.fields).forEach(function (name) {
          var field = form.querySelector('[name="' + name + '"]');
          if (field) { setFieldError(field, data.fields[name]); if (!first) first = field; }
        });
        if (first) first.focus();
      }
      showStatus(form, 'error', data.error ||
        'Your message was NOT sent (error ' + r.res.status + '). Please try again or email ' + FALLBACK_EMAIL + '.');
    }).catch(function () {
      setBusy(form, false);
      resetTurnstile(form);
      showStatus(form, 'error', 'Your message was NOT sent: we could not reach our server. Please check your connection and try again, or email ' + FALLBACK_EMAIL + '.');
    });
  }

  function init(form) {
    form.setAttribute('data-started-at', String(Date.now()));
    form.setAttribute('novalidate', '');

    // Booking date limits: next weekday onwards, within 90 days.
    Array.prototype.forEach.call(form.querySelectorAll('input[type="date"]'), function (d) {
      var start = new Date();
      start.setDate(start.getDate() + 1);
      var max = new Date();
      max.setDate(max.getDate() + 90);
      d.min = localISO(start);
      d.max = localISO(max);
    });

    Array.prototype.forEach.call(form.querySelectorAll('input, select, textarea'), function (field) {
      field.addEventListener('input', function () { if (field.classList.contains('error')) setFieldError(field, ''); });
    });

    mountTurnstile(form);
    form.addEventListener('submit', onSubmit);
  }

  // Optional instant-scheduling link (<meta name="rcs-booking-url">).
  var bookingUrl = meta('rcs-booking-url');
  if (bookingUrl && /^https:\/\//.test(bookingUrl)) {
    Array.prototype.forEach.call(document.querySelectorAll('[data-booking-link]'), function (el) {
      var a = el.querySelector('a');
      if (a) a.href = bookingUrl;
      el.hidden = false;
    });
  }

  Array.prototype.forEach.call(document.querySelectorAll('form[data-inquiry]'), init);

  // Restore a fresh timer when a page is shown again from the back/forward cache.
  window.addEventListener('pageshow', function (ev) {
    if (ev.persisted) {
      Array.prototype.forEach.call(document.querySelectorAll('form[data-inquiry]'), function (f) {
        f.setAttribute('data-started-at', String(Date.now()));
      });
    }
  });
})();
