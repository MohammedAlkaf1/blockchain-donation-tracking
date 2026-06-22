'use strict';

/**
 * ============================================================================
 *  app.js — LedgerAid frontend controller
 * ----------------------------------------------------------------------------
 *  Blockchain-Based Donation Tracking System (Simulated Hyperledger Fabric)
 *  Course : BCI3353 Blockchain Technology
 *  Student: ALKAF MOAHAMMED ABDULQADER ABDULLAH (CB22162)
 *
 *  Vanilla JS. No framework. Talks to the existing REST API unchanged:
 *    POST /api/donation/{create,confirm,allocate,distribute,refund,query,verify}
 *    GET  /api/donations/all, /api/transactions/history, /api/ledger/raw
 *  Response envelope: { success, data, error }
 * ============================================================================
 */

/* ==========================================================================
   GLOBAL STATE
   ========================================================================== */
const State = {
  org: 'Org1',
  section: 'create',
  theme: 'light',
  donations: [],        // cached world state for the table
  filter: { search: '', status: 'ALL' },
  sort: { col: 'updatedAt', dir: 'desc' },
  page: 1,
  pageSize: 10
};

/** Human metadata per organization. */
const ORG_META = {
  Org1: { name: 'Charity Org', role: 'Issuer', sub: 'Org1 · Issuer' },
  Org2: { name: 'Auditor', role: 'Verifier', sub: 'Org2 · Auditor' }
};

/** Sidebar section -> breadcrumb labels. */
const SECTION_META = {
  create:     { group: 'Lifecycle Actions', label: 'Create Donation' },
  confirm:    { group: 'Lifecycle Actions', label: 'Confirm' },
  allocate:   { group: 'Lifecycle Actions', label: 'Allocate' },
  distribute: { group: 'Lifecycle Actions', label: 'Distribute' },
  refund:     { group: 'Lifecycle Actions', label: 'Refund' },
  query:      { group: 'Audit & Query', label: 'Query' },
  verify:     { group: 'Audit & Query', label: 'Verify' },
  viewall:    { group: 'Audit & Query', label: 'Ledger Explorer' }
};

/* ==========================================================================
   SMALL DOM HELPERS
   ========================================================================== */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

/** Re-render lucide icons (call after injecting markup with data-lucide). */
function icons() {
  if (window.lucide) window.lucide.createIcons();
}

/**
 * Safely swaps the Lucide icon inside a container element.
 * Lucide replaces each <i data-lucide> with an <svg> on render, so we can't
 * rely on a stored <i> reference; instead we reset the container's markup to a
 * fresh <i data-lucide> and re-render. Accepts an element or a CSS selector.
 * @param {Element|string} target - Container holding the icon.
 * @param {string} name - Lucide icon name.
 */
function setLucide(target, name) {
  const el = typeof target === 'string' ? $(target) : target;
  if (!el) return;
  el.innerHTML = `<i data-lucide="${name}"></i>`;
  icons();
}

/** Escape HTML special characters. */
function esc(v) {
  if (v === null || v === undefined) return '—';
  return String(v)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** Truncate a hash/long string in the middle. */
function truncate(s, head = 10, tail = 6) {
  if (!s) return '—';
  s = String(s);
  return s.length <= head + tail + 1 ? s : `${s.slice(0, head)}…${s.slice(-tail)}`;
}

/** Format an ISO timestamp compactly. */
function fmtTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (isNaN(d)) return iso;
  return d.toLocaleString(undefined, {
    year: 'numeric', month: 'short', day: '2-digit',
    hour: '2-digit', minute: '2-digit'
  });
}

/* ==========================================================================
   ORGANIZATION SWITCHING
   ========================================================================== */
function setOrg(org) {
  State.org = org;
  document.documentElement.setAttribute('data-org', org);

  // segmented control aria + thumb (thumb position handled by CSS via data-org)
  $$('.org-opt').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.org === org)));

  const meta = ORG_META[org];
  $('#roleName').textContent = meta.name;
  $('#roleSub').textContent = meta.sub;

  // Mark lifecycle actions that this org cannot perform (Org2 = read-only).
  $$('.nav-item').forEach(item => {
    const isLifecycle = item.dataset.group === 'Lifecycle';
    const denied = isLifecycle && org === 'Org2';
    let lock = item.querySelector('.nav-lock');
    if (denied) {
      if (!lock) {
        lock = document.createElement('i');
        lock.setAttribute('data-lucide', 'lock');
        lock.className = 'nav-lock';
        item.appendChild(lock);
      }
      item.classList.add('tip');
      item.setAttribute('data-tip', 'Org2 (Auditor) cannot perform lifecycle actions');
    } else if (lock) {
      lock.remove();
      item.removeAttribute('data-tip');
      item.classList.remove('tip');
    }
  });
  icons();
}

/* ==========================================================================
   NAVIGATION
   ========================================================================== */
function navigateTo(section) {
  State.section = section;
  $$('.nav-item').forEach(n => n.classList.toggle('active', n.dataset.section === section));
  $$('.panel').forEach(p => p.classList.toggle('active', p.id === `panel-${section}`));

  const meta = SECTION_META[section];
  $('#crumbGroup').textContent = meta.group;
  $('#crumbSection').textContent = meta.label;

  // Close mobile sidebar after navigating.
  closeSidebar();

  if (section === 'viewall') refreshLedger();
}

/* ==========================================================================
   THEME (dark mode)
   ========================================================================== */
function setTheme(theme) {
  State.theme = theme;
  document.documentElement.setAttribute('data-theme', theme);
  try { localStorage.setItem('ledgeraid-theme', theme); } catch (_) {}
  setLucide('#themeToggle', theme === 'dark' ? 'sun' : 'moon');
}

/* ==========================================================================
   TOAST NOTIFICATIONS
   --------------------------------------------------------------------------
   Four types: success (green), error (red), warning (amber), info (blue).
   - success/warning/info auto-dismiss after 4s; error after 6s.
   - Newest toast is prepended (stacks on top).
   - Hovering pauses the auto-dismiss timer; leaving resumes it.
   - Esc dismisses the most recent toast (see the keydown handler in wire()).
   ========================================================================== */

/** Lucide icon name per toast type. */
const TOAST_ICONS = {
  success: 'check-circle-2',
  error: 'x-circle',
  warning: 'alert-triangle',
  info: 'info'
};

/**
 * Displays a toast notification.
 * @param {'success'|'error'|'warning'|'info'} type - Visual type.
 * @param {string} title   - Short bold heading.
 * @param {string} message - Detailed feedback line.
 * @param {string|null} [txID] - Optional transaction ID (success/state changes).
 * @returns {HTMLElement} The created toast element.
 */
function showToast(type, title, message, txID = null) {
  const stack = $('#toastStack');
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.setAttribute('role', 'alert');

  const ico = TOAST_ICONS[type] || 'info';
  el.innerHTML = `
    <span class="toast-ico"><i data-lucide="${ico}"></i></span>
    <div class="toast-body">
      <div class="toast-title">${esc(title)}</div>
      ${message ? `<div class="toast-msg">${esc(message)}</div>` : ''}
      ${txID ? `<div class="toast-meta">TX: ${esc(txID)}</div>` : ''}
    </div>
    <button class="toast-close" aria-label="Close notification"><i data-lucide="x"></i></button>`;

  stack.prepend(el);   // newest on top
  icons();

  // Auto-dismiss: errors linger longer than successes/info/warnings.
  const duration = type === 'error' ? 6000 : 4000;
  let timer = setTimeout(() => dismissToast(el), duration);

  el.querySelector('.toast-close').addEventListener('click', () => dismissToast(el));
  // Pause on hover, resume (briefly) on leave.
  el.addEventListener('mouseenter', () => clearTimeout(timer));
  el.addEventListener('mouseleave', () => { timer = setTimeout(() => dismissToast(el), 1500); });

  return el;
}

/** Animates a toast out and removes it from the DOM. */
function dismissToast(el) {
  if (!el || el.classList.contains('leaving')) return;
  el.classList.add('leaving');
  setTimeout(() => el.remove(), 220);
}

// Backwards-compatible alias for existing call sites (copy, sample data, etc.).
const toast = showToast;

/* ==========================================================================
   API
   ========================================================================== */
async function apiCall(url, options = {}) {
  const res = await fetch(url, options);
  return res.json();
}

/**
 * Like apiCall but also returns the HTTP status code, so toasts can be mapped
 * by status (200 success, 400/404 error, 403 warning, 500 error).
 * @returns {Promise<{status:number, body:Object}>}
 */
async function apiCallFull(url, options = {}) {
  const res = await fetch(url, options);
  const body = await res.json();
  return { status: res.status, body };
}
const postOpts = (body) => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body)
});

/** Spinner on/off for a button. */
function setBtnLoading(btn, loading) {
  if (!btn) return;
  if (loading) {
    btn.dataset.html = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner"></span> Processing…';
  } else {
    btn.disabled = false;
    if (btn.dataset.html) btn.innerHTML = btn.dataset.html;
    icons();
  }
}

/* ==========================================================================
   FORM VALIDATION
   ========================================================================== */
/**
 * Validate required inputs by id. Returns a values object or null if invalid.
 * @param {Array<{id:string, key:string, positive?:boolean}>} fields
 */
function collect(fields) {
  let ok = true;
  const out = {};
  for (const f of fields) {
    const input = document.getElementById(f.id);
    const field = input.closest('.field');
    const v = input.value.trim();
    let invalid = v === '';
    if (!invalid && f.positive && !(Number(v) > 0)) invalid = true;
    field.classList.toggle('invalid', invalid);
    if (invalid) ok = false;
    out[f.key] = f.positive ? Number(v) : v;
  }
  return ok ? out : null;
}

/* ==========================================================================
   TRANSACTION OUTPUT DRAWER
   ========================================================================== */
function openDrawer(action, response) {
  const success = !!response.success;
  const data = response.data;

  // Flag
  const flag = $('#resultFlag');
  flag.className = 'result-flag ' + (success ? 'ok' : 'err');
  setLucide(flag.querySelector('.rf-ico'), success ? 'check' : 'x');
  $('#rfTitle').textContent = success ? 'Success' : 'Failed';
  $('#rfSub').textContent = `${action} · ${State.org} · ${new Date().toLocaleTimeString()}`;

  // Ledger impact
  const tx = data && data._tx;
  const mutating = ['CREATE DONATION', 'CONFIRM DONATION', 'ALLOCATE DONATION',
    'DISTRIBUTE DONATION', 'REFUND DONATION'].includes(action);
  if (success && mutating) {
    $('#impWorld').innerHTML = '<span class="pos">+1 record</span>';
    $('#impLog').innerHTML = '<span class="pos">+1 entry</span>';
  } else {
    $('#impWorld').textContent = success ? '0 (read-only)' : '—';
    $('#impLog').textContent = success ? '0 (read-only)' : '—';
  }
  const blockHash = (tx && tx.txHash) || (data && data.txHash) || '—';
  $('#impHash').textContent = blockHash === '—' ? '—' : '0x' + String(blockHash).replace(/^0x/, '');

  // Summary
  buildSummary(action, response);

  // Raw JSON with Prism highlighting
  const code = $('#rawJson');
  code.textContent = JSON.stringify(response, null, 2);
  if (window.Prism) window.Prism.highlightElement(code);

  // Default to summary tab
  selectDrawerTab('summary');

  // Slide in. Mark the document so the toast stack shifts left of the drawer
  // (otherwise toasts would overlap the drawer on the right edge).
  $('#drawer').classList.add('open');
  $('#drawerOverlay').classList.add('show');
  document.documentElement.classList.add('drawer-open');
  icons();
}

function buildSummary(action, response) {
  const list = $('#summaryList');
  const rows = [];
  const push = (k, v, mono = false) => rows.push(
    `<div class="summary-row"><span class="sr-k">${esc(k)}</span><span class="sr-v ${mono ? 'mono' : ''}">${esc(v)}</span></div>`
  );

  push('Status', response.success ? 'SUCCESS' : 'FAILED');
  push('Action', action);
  push('Organization', State.org);
  push('Timestamp', new Date().toISOString(), true);

  if (response.success) {
    const d = response.data || {};
    if (d._tx) push('Transaction ID', d._tx.txID, true);
    if (d.donationID) push('Donation ID', d.donationID, true);
    if (d.status) push('New State', d.status);
    if (d.beneficiaryID) push('Beneficiary', d.beneficiaryID);
    if (typeof d.isValid === 'boolean') {
      push('Donation ID', d.donationID, true);
      push('Validity', d.isValid ? 'VALID' : 'INVALID');
      if (d.audit) push('Tx Count', d.audit.transactionCount);
    }
    if (Array.isArray(d)) push('Records Returned', d.length);
  } else {
    push('Error', response.error);
  }
  list.innerHTML = rows.join('');
}

function selectDrawerTab(tab) {
  $$('.drawer-tab').forEach(t => t.classList.toggle('active', t.dataset.dtab === tab));
  $$('.drawer-pane').forEach(p => p.classList.toggle('active', p.id === `pane-${tab}`));
}

function closeDrawer() {
  $('#drawer').classList.remove('open');
  $('#drawerOverlay').classList.remove('show');
  document.documentElement.classList.remove('drawer-open');
}

/* ==========================================================================
   CONTRACT OPERATIONS
   ========================================================================== */
const OPS = {
  create: {
    action: 'CREATE DONATION',
    fields: [
      { id: 'create-donationID', key: 'donationID' },
      { id: 'create-donorID', key: 'donorID' },
      { id: 'create-campaignID', key: 'campaignID' },
      { id: 'create-amount', key: 'amount', positive: true },
      { id: 'create-donationDate', key: 'donationDate' }
    ],
    url: '/api/donation/create'
  },
  confirm: {
    action: 'CONFIRM DONATION',
    fields: [{ id: 'confirm-donationID', key: 'donationID' }],
    url: '/api/donation/confirm'
  },
  allocate: {
    action: 'ALLOCATE DONATION',
    fields: [
      { id: 'allocate-donationID', key: 'donationID' },
      { id: 'allocate-beneficiaryID', key: 'beneficiaryID' }
    ],
    url: '/api/donation/allocate'
  },
  distribute: {
    action: 'DISTRIBUTE DONATION',
    fields: [
      { id: 'distribute-donationID', key: 'donationID' },
      { id: 'distribute-proof', key: 'distributionProof' }
    ],
    url: '/api/donation/distribute'
  },
  refund: {
    action: 'REFUND DONATION',
    fields: [
      { id: 'refund-donationID', key: 'donationID' },
      { id: 'refund-reason', key: 'refundReason' }
    ],
    url: '/api/donation/refund'
  },
  query: {
    action: 'QUERY DONATION',
    fields: [{ id: 'query-donationID', key: 'donationID' }],
    url: '/api/donation/query',
    render: 'query-result'
  },
  verify: {
    action: 'VERIFY DONATION',
    fields: [{ id: 'verify-donationID', key: 'donationID' }],
    url: '/api/donation/verify',
    render: 'verify-result'
  }
};

async function runOp(opKey, btn) {
  const op = OPS[opKey];
  const body = collect(op.fields);
  if (!body) {
    // Client-side validation failure → red error toast naming the field(s).
    showToast('error', 'Validation Error', 'Please fill in all required fields before submitting.');
    return;
  }
  body.callerOrg = State.org;

  setBtnLoading(btn, true);
  try {
    // Keep the spinner visible for at least ~500ms so the loading state is
    // perceptible even though the local API responds almost instantly.
    const minDelay = new Promise(r => setTimeout(r, 500));
    const [{ status, body: response }] = await Promise.all([
      apiCallFull(op.url, postOpts(body)), minDelay
    ]);
    openDrawer(op.action, response);

    if (response.success) {
      emitSuccessToast(opKey, response.data);
    } else {
      emitErrorToast(status, response.error);
    }

    // Render inline result for query/verify
    if (op.render) {
      const container = $('#' + op.render);
      container.innerHTML = '';
      if (response.success) {
        container.appendChild(opKey === 'verify'
          ? buildVerifyCard(response.data)
          : buildQueryCard(response.data));
        icons();
      }
    }
  } catch (err) {
    // fetch() rejected → backend unreachable.
    const response = { success: false, data: null, error: 'Network error: ' + err.message };
    openDrawer(op.action, response);
    showToast('error', 'Network Error', 'Could not reach backend. Is the server running?');
  } finally {
    setBtnLoading(btn, false);
  }
}

/**
 * Emits the appropriate success/info toast for a completed operation,
 * including the transaction ID for state-changing actions.
 * @param {string} opKey - Operation key (create, confirm, …).
 * @param {Object} d     - The response data (donation record or verify result).
 */
function emitSuccessToast(opKey, d) {
  const txID = d && d._tx ? d._tx.txID : null;
  switch (opKey) {
    case 'create':
      return showToast('success', 'Donation Created',
        `Donation ${d.donationID} created with PLEDGED status`, txID);
    case 'confirm':
      return showToast('success', 'Donation Confirmed',
        `Donation ${d.donationID} → RECEIVED`, txID);
    case 'allocate':
      return showToast('success', 'Donation Allocated',
        `Donation ${d.donationID} → ALLOCATED to beneficiary ${d.beneficiaryID}`, txID);
    case 'distribute':
      return showToast('success', 'Donation Distributed',
        `Donation ${d.donationID} → DISTRIBUTED`, txID);
    case 'refund':
      return showToast('success', 'Donation Refunded',
        `Donation ${d.donationID} → REFUNDED. Reason: ${d.refundReason}`, txID);
    case 'query':
      return showToast('info', 'Query Complete',
        `Donation ${d.donationID} retrieved successfully`);
    case 'verify':
      // verifyDonation returns success:true even when the record is missing.
      if (d.isValid === false && d.reason) {
        return showToast('info', 'Verification Complete', d.reason);
      }
      return showToast('info', 'Verification Complete',
        `Donation ${d.donationID} is ${d.isValid ? 'VALID' : 'INVALID'}`);
    default:
      return showToast('success', 'Operation Complete', 'Recorded on the ledger.');
  }
}

/**
 * Emits an error/warning toast based on the HTTP status code.
 *   403 → warning ("Access Denied"), 404 → error ("Not Found"),
 *   400 → error ("Validation Error"), 500+ → error ("Server Error").
 * @param {number} status - HTTP status code from the API.
 * @param {string} errMsg - Error message from the response envelope.
 */
function emitErrorToast(status, errMsg) {
  if (status === 403) {
    return showToast('warning', 'Access Denied',
      'Org2 (Auditor) cannot perform this action. Switch to Org1 (Charity).');
  }
  const title = status === 404 ? 'Not Found'
    : status === 400 ? 'Validation Error'
    : status >= 500 ? 'Server Error'
    : 'Operation Failed';
  return showToast('error', title, errMsg || 'The operation could not be completed.');
}

/* ==========================================================================
   INLINE RESULT CARDS (Query / Verify)
   ========================================================================== */
function statusBadge(status) {
  const s = String(status || 'UNKNOWN');
  const cls = 'badge-' + s.toLowerCase();
  return `<span class="badge ${cls}"><span class="badge-dot"></span>${esc(s)}</span>`;
}

function kv(k, v, mono = false) {
  return `<div class="kv"><span class="k">${esc(k)}</span><span class="v ${mono ? 'mono' : ''}">${esc(v)}</span></div>`;
}

function buildQueryCard(d) {
  const card = document.createElement('div');
  card.className = 'result-card';
  card.innerHTML = `
    <div class="result-head">
      <h3><i data-lucide="coins"></i> ${esc(d.donationID)}</h3>
      ${statusBadge(d.status)}
    </div>
    <div class="kv-grid">
      ${kv('Donor ID', d.donorID)}
      ${kv('Campaign ID', d.campaignID)}
      ${kv('Amount', d.amount != null ? '$' + d.amount : '—')}
      ${kv('Donation Date', d.donationDate)}
      ${kv('Beneficiary', d.beneficiaryID || '—')}
      ${kv('Tx Hash', truncate(d.txHash, 14, 8), true)}
      ${d.distributionProof ? kv('Dist. Proof', truncate(d.distributionProof, 14, 8), true) : ''}
      ${d.refundReason ? kv('Refund Reason', d.refundReason) : ''}
      ${kv('Last Updated', fmtTime(d.updatedAt))}
    </div>`;
  return card;
}

function buildVerifyCard(v) {
  const card = document.createElement('div');
  card.className = 'result-card';
  const a = v.audit || {};
  const banner = v.isValid
    ? `<div class="verify-banner valid"><i data-lucide="shield-check"></i>
         <div>VALID — verified on ledger <div class="vb-sub">Auditor confirmed integrity of the donation record.</div></div></div>`
    : `<div class="verify-banner invalid"><i data-lucide="shield-x"></i>
         <div>INVALID <div class="vb-sub">${esc(v.reason || 'Verification failed.')}</div></div></div>`;
  card.innerHTML = `
    <div class="result-head">
      <h3><i data-lucide="badge-check"></i> ${esc(v.donationID)}</h3>
      ${v.status ? statusBadge(v.status) : ''}
    </div>
    ${banner}
    <div class="kv-grid">
      ${kv('Verified By', v.verifiedBy || State.org)}
      ${v.verifiedAt ? kv('Verified At', fmtTime(v.verifiedAt)) : ''}
      ${a.donorID ? kv('Donor ID', a.donorID) : ''}
      ${a.campaignID ? kv('Campaign ID', a.campaignID) : ''}
      ${a.amount != null ? kv('Amount', '$' + a.amount) : ''}
      ${a.txHash ? kv('Tx Hash', truncate(a.txHash, 14, 8), true) : ''}
      ${a.beneficiaryID ? kv('Beneficiary', a.beneficiaryID) : ''}
      ${a.transactionCount != null ? kv('Tx Count', a.transactionCount) : ''}
    </div>`;
  return card;
}

/* ==========================================================================
   LEDGER EXPLORER — table + timeline
   ========================================================================== */
async function refreshLedger() {
  renderTableSkeleton();
  try {
    const [dRes, tRes] = await Promise.all([
      apiCall(`/api/donations/all?callerOrg=${encodeURIComponent(State.org)}`),
      apiCall(`/api/transactions/history?callerOrg=${encodeURIComponent(State.org)}`)
    ]);
    State.donations = dRes.success ? dRes.data : [];
    renderTable();
    renderTimeline(tRes.success ? tRes.data : []);
  } catch (err) {
    toast('error', 'Failed to load ledger', err.message);
    State.donations = [];
    renderTable();
  }
}

function renderTableSkeleton() {
  const body = $('#donationsBody');
  body.innerHTML = Array.from({ length: 5 }).map(() => `
    <tr class="skel-row">
      ${'<td><div class="skeleton skel-line"></div></td>'.repeat(7)}
    </tr>`).join('');
}

/** Apply filter + sort + paginate, then render rows. */
function renderTable() {
  const body = $('#donationsBody');
  const { search, status } = State.filter;

  let rows = State.donations.filter(d => {
    if (status !== 'ALL' && d.status !== status) return false;
    if (search) {
      const hay = `${d.donationID} ${d.donorID} ${d.campaignID}`.toLowerCase();
      if (!hay.includes(search.toLowerCase())) return false;
    }
    return true;
  });

  // Sort
  const { col, dir } = State.sort;
  rows.sort((a, b) => {
    let x = a[col], y = b[col];
    if (col === 'amount') { x = Number(x); y = Number(y); }
    else { x = String(x ?? '').toLowerCase(); y = String(y ?? '').toLowerCase(); }
    if (x < y) return dir === 'asc' ? -1 : 1;
    if (x > y) return dir === 'asc' ? 1 : -1;
    return 0;
  });

  // Update sort indicators
  $$('#donationsTable th.sortable').forEach(th => {
    const active = th.dataset.col === col;
    th.classList.toggle('sorted', active);
    const ico = th.querySelector('.sort-ico');
    ico.setAttribute('data-lucide', active ? (dir === 'asc' ? 'chevron-up' : 'chevron-down') : 'chevrons-up-down');
  });

  // Paginate
  const total = rows.length;
  const pages = Math.max(1, Math.ceil(total / State.pageSize));
  if (State.page > pages) State.page = pages;
  const start = (State.page - 1) * State.pageSize;
  const pageRows = rows.slice(start, start + State.pageSize);

  if (total === 0) {
    body.innerHTML = `
      <tr><td colspan="7">
        <div class="empty">
          <span class="empty-ico"><i data-lucide="inbox"></i></span>
          <h3>No donations found</h3>
          <p>${State.donations.length === 0
            ? 'The ledger is empty. Create your first donation to get started.'
            : 'No donations match the current filters.'}</p>
          ${State.donations.length === 0
            ? '<button class="btn btn-primary" data-goto="create"><i data-lucide="plus-circle"></i> Create Donation</button>'
            : ''}
        </div>
      </td></tr>`;
  } else {
    body.innerHTML = pageRows.map(d => `
      <tr>
        <td class="cell-id">${esc(d.donationID)}</td>
        <td>${esc(d.donorID)}</td>
        <td>${esc(d.campaignID)}</td>
        <td class="cell-amount">$${esc(d.amount)}</td>
        <td>${statusBadge(d.status)}</td>
        <td>
          <span class="hash-cell">
            ${truncate(d.txHash, 8, 6)}
            <button class="copy-btn tip" data-copy="${esc(d.txHash)}" data-tip="Copy hash" aria-label="Copy transaction hash">
              <i data-lucide="copy"></i>
            </button>
          </span>
        </td>
        <td class="text-muted">${esc(fmtTime(d.updatedAt))}</td>
      </tr>`).join('');
  }

  // Pagination footer
  $('#pageInfo').textContent = `${total} donation${total === 1 ? '' : 's'}`;
  $('#pageNum').textContent = `${State.page} / ${pages}`;
  $('#pgPrev').disabled = State.page <= 1;
  $('#pgNext').disabled = State.page >= pages;

  icons();
}

function renderTimeline(txs) {
  const wrap = $('#txTimeline');
  if (!txs || txs.length === 0) {
    wrap.innerHTML = `
      <div class="empty">
        <span class="empty-ico"><i data-lucide="git-commit-horizontal"></i></span>
        <h3>No transactions yet</h3>
        <p>Lifecycle operations will appear here as an immutable, ordered log.</p>
      </div>`;
    icons();
    return;
  }
  const ordered = txs.slice().reverse(); // newest first
  wrap.innerHTML = `<div class="timeline">${ordered.map((t, i) => `
    <div class="timeline-item">
      <span class="timeline-marker"></span>
      <div class="timeline-card">
        <div class="timeline-top" data-tl="${i}">
          <span class="timeline-type">
            ${esc(t.type.replace(/_/g, ' '))}
            <span class="tt-badge">${esc(t.callerOrg)}</span>
          </span>
          <span class="timeline-time">${esc(fmtTime(t.timestamp))}</span>
        </div>
        <div class="timeline-details" id="tl-${i}">
          <div class="td-row"><span class="td-k">Donation</span><span>${esc(t.donationID)}</span></div>
          <div class="td-row"><span class="td-k">Tx ID</span><span>${esc(t.txID)}</span></div>
          <div class="td-row"><span class="td-k">Tx Hash</span><span>${esc(truncate(t.txHash, 18, 10))}</span></div>
          <div class="td-row"><span class="td-k">Payload</span><span>${esc(JSON.stringify(t.data))}</span></div>
        </div>
      </div>
    </div>`).join('')}</div>`;
  icons();
}

/* ==========================================================================
   SAMPLE DATA GENERATOR
   ========================================================================== */
function uid(prefix) {
  return `${prefix}-${Math.floor(1000 + Math.random() * 9000)}`;
}
const SAMPLE_DONORS = ['DONOR-JSMITH', 'DONOR-MALKAF', 'DONOR-APATEL', 'DONOR-LCHEN'];
const SAMPLE_BENE = ['BENE-SHELTER01', 'BENE-CLINIC02', 'BENE-SCHOOL03'];
const today = () => new Date().toISOString().slice(0, 10);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

function fillSample(section) {
  const set = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
  const did = uid('DON');
  switch (section) {
    case 'create': {
      // Realistic, report-friendly sample values. The donation ID uses a
      // DON-2026-### pattern with a unique suffix so repeated demo clicks
      // don't collide with an existing donationID on the ledger.
      const seq = String(Math.floor(1 + Math.random() * 999)).padStart(3, '0');
      set('create-donationID', `DON-2026-${seq}`);
      set('create-donorID', 'DNR-CB22162');
      set('create-campaignID', 'CAMP-MERCY-2026');
      set('create-amount', '1500');
      set('create-donationDate', today());
      generateHash();
      break;
    }
    case 'confirm': set('confirm-donationID', did); break;
    case 'allocate':
      set('allocate-donationID', did);
      set('allocate-beneficiaryID', pick(SAMPLE_BENE));
      break;
    case 'distribute':
      set('distribute-donationID', did);
      set('distribute-proof', `receipt-${today()}-${Math.floor(Math.random() * 900 + 100)}`);
      break;
    case 'refund':
      set('refund-donationID', did);
      set('refund-reason', pick(['Donor requested cancellation', 'Campaign closed early', 'Duplicate pledge']));
      break;
  }
  toast('info', 'Sample data generated', 'Fields prefilled with realistic test values.');
}

function generateHash() {
  const id = $('#create-donationID').value || 'DON';
  const amount = $('#create-amount').value || '0';
  const date = $('#create-donationDate').value || today();
  const nonce = Math.random().toString(36).slice(2);
  const hash = '0x' + CryptoJS.SHA256(`${id}|${amount}|${date}|${nonce}`).toString();
  $('#create-txHash').value = hash;
}

/* ==========================================================================
   CLIPBOARD
   ========================================================================== */
async function copyText(text, btn) {
  try {
    await navigator.clipboard.writeText(text);
    if (btn) {
      btn.classList.add('copied');
      setLucide(btn, 'check');
      setTimeout(() => {
        btn.classList.remove('copied');
        setLucide(btn, 'copy');
      }, 1200);
    }
    toast('success', 'Copied', 'Copied to clipboard.');
  } catch (_) {
    toast('error', 'Copy failed', 'Clipboard not available.');
  }
}

/* ==========================================================================
   SIDEBAR (mobile)
   ========================================================================== */
function openSidebar() {
  $('#sidebar').classList.add('open');
  $('#sidebarBackdrop').classList.add('show');
}
function closeSidebar() {
  $('#sidebar').classList.remove('open');
  $('#sidebarBackdrop').classList.remove('show');
}

/* ==========================================================================
   EVENT WIRING
   ========================================================================== */
function wire() {
  // Org switch
  $$('.org-opt').forEach(b => b.addEventListener('click', () => setOrg(b.dataset.org)));

  // Sidebar nav
  $$('.nav-item').forEach(b => b.addEventListener('click', () => navigateTo(b.dataset.section)));

  // Theme toggle
  $('#themeToggle').addEventListener('click', () => setTheme(State.theme === 'dark' ? 'light' : 'dark'));

  // Mobile menu
  $('#menuBtn').addEventListener('click', openSidebar);
  $('#sidebarBackdrop').addEventListener('click', closeSidebar);

  // Submit buttons (delegated)
  document.addEventListener('click', (e) => {
    const actionBtn = e.target.closest('[data-action]');
    if (actionBtn) { runOp(actionBtn.dataset.action, actionBtn); return; }

    const sampleBtn = e.target.closest('[data-sample]');
    if (sampleBtn) { fillSample(sampleBtn.dataset.sample); return; }

    const copyBtn = e.target.closest('[data-copy]');
    if (copyBtn) { copyText(copyBtn.dataset.copy, copyBtn); return; }

    const gotoBtn = e.target.closest('[data-goto]');
    if (gotoBtn) { navigateTo(gotoBtn.dataset.goto); return; }

    const tlTop = e.target.closest('[data-tl]');
    if (tlTop) {
      const det = document.getElementById('tl-' + tlTop.dataset.tl);
      if (det) det.classList.toggle('open');
      return;
    }
  });

  // Generate hash
  $('#genHashBtn').addEventListener('click', generateHash);

  // Drawer controls
  $('#drawerClose').addEventListener('click', closeDrawer);
  $('#drawerOverlay').addEventListener('click', closeDrawer);
  $$('.drawer-tab').forEach(t => t.addEventListener('click', () => selectDrawerTab(t.dataset.dtab)));
  $('#copyJson').addEventListener('click', () => copyText($('#rawJson').textContent, $('#copyJson')));

  // Escape: dismiss the most recent toast first, otherwise close drawer/sidebar.
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const newest = document.querySelector('#toastStack .toast:not(.leaving)');
    if (newest) { dismissToast(newest); return; }
    closeDrawer();
    closeSidebar();
  });

  // Enter submits the active panel's form
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.tagName === 'INPUT' && e.target.type !== 'button') {
      const panel = $('.panel.active');
      const btn = panel && panel.querySelector('[data-action]');
      if (btn) { e.preventDefault(); btn.click(); }
    }
  });

  // Ledger explorer controls
  $('#refreshAll').addEventListener('click', refreshLedger);
  $('#tableSearch').addEventListener('input', (e) => {
    State.filter.search = e.target.value;
    State.page = 1;
    renderTable();
  });
  $$('#statusFilters .fchip').forEach(chip => chip.addEventListener('click', () => {
    $$('#statusFilters .fchip').forEach(c => c.classList.remove('active'));
    chip.classList.add('active');
    State.filter.status = chip.dataset.status;
    State.page = 1;
    renderTable();
  }));
  $$('#donationsTable th.sortable').forEach(th => th.addEventListener('click', () => {
    const col = th.dataset.col;
    if (State.sort.col === col) {
      State.sort.dir = State.sort.dir === 'asc' ? 'desc' : 'asc';
    } else {
      State.sort.col = col;
      State.sort.dir = 'asc';
    }
    renderTable();
  }));
  $('#pgPrev').addEventListener('click', () => { if (State.page > 1) { State.page--; renderTable(); } });
  $('#pgNext').addEventListener('click', () => { State.page++; renderTable(); });
}

/* ==========================================================================
   INIT
   ========================================================================== */
function init() {
  // Restore theme
  let saved = 'light';
  try { saved = localStorage.getItem('ledgeraid-theme') || 'light'; } catch (_) {}
  setTheme(saved);

  setOrg('Org1');
  wire();

  // Default create date
  const dateEl = $('#create-donationDate');
  if (dateEl && !dateEl.value) dateEl.value = today();

  icons();
}

document.addEventListener('DOMContentLoaded', init);
