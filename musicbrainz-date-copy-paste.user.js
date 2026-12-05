// ==UserScript==
// @name         MusicBrainz: Copy/Paste Dates
// @namespace    https://musicbrainz.org/
// @version      1.0.1
// @description  Adds copy and paste buttons next to every date field in MusicBrainz editors, so a date can be copied from one field to any other (across dialogs, pages and tabs).
// @match        *://musicbrainz.org/*
// @match        *://beta.musicbrainz.org/*
// @match        *://test.musicbrainz.org/*
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_addValueChangeListener
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';

  const STORE_KEY = 'copiedDate';
  const WRAP_CLASS = 'mb-date-cp';
  const wraps = new WeakMap(); // span.partial-date -> our button wrapper

  // ---- storage (GM storage is shared across tabs; localStorage fallback for testing) ----
  const hasGM = typeof GM_getValue === 'function' && typeof GM_setValue === 'function';
  const store = {
    get() {
      try {
        const raw = hasGM ? GM_getValue(STORE_KEY, null) : localStorage.getItem('mb-date-cp:' + STORE_KEY);
        return raw ? JSON.parse(raw) : null;
      } catch (e) {
        return null;
      }
    },
    set(date) {
      const raw = JSON.stringify(date);
      if (hasGM) GM_setValue(STORE_KEY, raw);
      else localStorage.setItem('mb-date-cp:' + STORE_KEY, raw);
      refreshAllPasteButtons();
    },
  };

  // ---- helpers ----
  const pad = (v, n) => (v ? String(v).padStart(n, '0') : '?'.repeat(n));

  function formatDate(d) {
    if (!d) return '';
    // Trim trailing unknown parts: 1968-??-?? -> 1968, 1968-11-?? -> 1968-11
    if (!d.day && !d.month) return pad(d.year, 4);
    if (!d.day) return `${pad(d.year, 4)}-${pad(d.month, 2)}`;
    return `${pad(d.year, 4)}-${pad(d.month, 2)}-${pad(d.day, 2)}`;
  }

  function getInputs(span) {
    return {
      year: span.querySelector('input.partial-date-year'),
      month: span.querySelector('input.partial-date-month'),
      day: span.querySelector('input.partial-date-day'),
    };
  }

  function readDate(span) {
    const i = getInputs(span);
    return {
      year: (i.year?.value || '').trim(),
      month: (i.month?.value || '').trim(),
      day: (i.day?.value || '').trim(),
    };
  }

  // Works for both React (controlled inputs) and Knockout (value + valueUpdate: 'input').
  const nativeValueSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  function setInputValue(input, value) {
    if (!input || input.disabled || input.readOnly) return;
    if (input.value === value) return;
    nativeValueSetter.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function writeDate(span, d) {
    const i = getInputs(span);
    setInputValue(i.year, d.year || '');
    setInputValue(i.month, d.month || '');
    setInputValue(i.day, d.day || '');
  }

  function flash(btn, ok) {
    btn.classList.add(ok ? 'mb-date-cp-ok' : 'mb-date-cp-err');
    setTimeout(() => btn.classList.remove('mb-date-cp-ok', 'mb-date-cp-err'), 600);
  }

  // ---- UI ----
  function pasteTitle() {
    const d = store.get();
    return d ? `Paste date (${formatDate(d)})` : 'Paste date (nothing copied yet)';
  }

  function refreshAllPasteButtons() {
    const title = pasteTitle();
    const empty = !store.get();
    document.querySelectorAll(`.${WRAP_CLASS} .mb-date-paste`).forEach((b) => {
      b.title = title;
      b.classList.toggle('mb-date-cp-empty', empty);
    });
  }

  function makeButton(cls, label, title, onClick) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = cls;
    b.textContent = label;
    b.title = title;
    b.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      onClick(b);
    });
    return b;
  }

  function attach(span) {
    const wrap = document.createElement('span');
    wrap.className = WRAP_CLASS;
    wrap._mbDateSpan = span;

    const copyBtn = makeButton('mb-date-copy', 'C', 'Copy date', (b) => {
      const d = readDate(span);
      if (!d.year && !d.month && !d.day) {
        flash(b, false);
        return;
      }
      store.set(d);
      // Also put it on the system clipboard, best effort.
      try {
        navigator.clipboard?.writeText(formatDate(d)).catch(() => {});
      } catch (e) { /* ignore */ }
      flash(b, true);
    });

    const pasteBtn = makeButton('mb-date-paste', 'P', pasteTitle(), (b) => {
      const d = store.get();
      if (!d) {
        flash(b, false);
        return;
      }
      writeDate(span, d);
      flash(b, true);
    });
    if (!store.get()) pasteBtn.classList.add('mb-date-cp-empty');

    wrap.append(copyBtn, pasteBtn);

    // Place after MB's own "Copy to end date" button if present, otherwise right after the date.
    const next = span.nextElementSibling;
    const anchor = next && next.matches('button.copy-date') ? next : span;
    anchor.after(wrap);
    wraps.set(span, wrap);
  }

  function scan() {
    // Remove buttons whose date group is gone or was moved away (re-renders).
    document.querySelectorAll(`.${WRAP_CLASS}`).forEach((w) => {
      const s = w._mbDateSpan;
      if (!s || !s.isConnected || s.parentNode !== w.parentNode) {
        if (s) wraps.delete(s);
        w.remove();
      }
    });
    document.querySelectorAll('span.partial-date').forEach((span) => {
      const w = wraps.get(span);
      if (w && w.isConnected) return;
      if (!span.querySelector('input.partial-date-year')) return;
      attach(span);
    });
  }

  // ---- styles ----
  const style = document.createElement('style');
  style.textContent = `
    .${WRAP_CLASS} { display: inline-flex; gap: 2px; margin-left: 4px; vertical-align: middle; }
    .${WRAP_CLASS} button {
      font-size: 12px; line-height: 1; padding: 2px 4px; min-width: 20px;
      border: 1px solid #bbb; border-radius: 3px; background: #f6f6f6; cursor: pointer;
      transition: background-color .2s;
    }
    .${WRAP_CLASS} button:hover { background: #e8e8e8; }
    .${WRAP_CLASS} button.mb-date-cp-empty { opacity: .45; }
    .${WRAP_CLASS} button.mb-date-cp-ok { background: #c8f0c8; border-color: #6a6; }
    .${WRAP_CLASS} button.mb-date-cp-err { background: #f6c8c8; border-color: #c66; }
  `;
  document.head.appendChild(style);

  // ---- boot ----
  let scheduled = false;
  const observer = new MutationObserver(() => {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      scan();
    });
  });
  observer.observe(document.body, { childList: true, subtree: true });
  scan();

  // Keep paste tooltips in sync when another tab copies a date.
  if (typeof GM_addValueChangeListener === 'function') {
    GM_addValueChangeListener(STORE_KEY, () => refreshAllPasteButtons());
  } else {
    window.addEventListener('storage', (e) => {
      if (e.key === 'mb-date-cp:' + STORE_KEY) refreshAllPasteButtons();
    });
  }
})();
