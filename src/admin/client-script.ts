export function buildDashboardScript(mcpUrl: string, icons: Record<string, string>): string {
  const serializedMcpUrl = JSON.stringify(mcpUrl).replace(/</g, "\\u003c");
  const serializedIcons = JSON.stringify(icons).replace(/</g, "\\u003c");
  return `
(() => {
const MCP_URL = ${serializedMcpUrl};
const ICONS = ${serializedIcons};
const $ = (id) => document.getElementById(id);

const THEME_ICONS = { system: ICONS.monitor, light: ICONS.sun, dark: ICONS.moon };
const systemTheme = window.matchMedia('(prefers-color-scheme: dark)');
let theme = 'system';
try {
  const saved = localStorage.getItem('sah_theme');
  if (Object.hasOwn(THEME_ICONS, saved)) theme = saved;
} catch {}

function applyTheme(next) {
  theme = next;
  if (next === 'system') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.dataset.theme = next;
  const dark = next === 'dark' || (next === 'system' && systemTheme.matches);
  document.querySelector('[data-role="theme-color"]').content = dark ? '#0E1221' : '#F1F3F8';
  document.querySelectorAll('[data-theme-value]').forEach((button) => {
    button.setAttribute('aria-pressed', String(button.dataset.themeValue === next));
  });
  const cycle = document.querySelector('[data-role="theme-cycle"]');
  if (cycle) {
    cycle.innerHTML = THEME_ICONS[next];
    const label = 'Theme: ' + next + '. Change theme';
    cycle.setAttribute('aria-label', label);
    cycle.title = label;
  }
}

function setTheme(next) {
  applyTheme(next);
  try { localStorage.setItem('sah_theme', next); } catch {}
}

applyTheme(theme);
systemTheme.addEventListener('change', () => applyTheme(theme));

let starDismissed = false;
function readStarPromptState() {
  try { return localStorage.getItem('sah_star_prompt'); } catch { return null; }
}

function hideStarPrompt(reason) {
  starDismissed = true;
  if (reason) {
    try { localStorage.setItem('sah_star_prompt', reason); } catch {}
  }
  document.querySelectorAll('[data-role="star-nudge"]').forEach((el) => {
    if (el.contains(document.activeElement)) {
      restoreFocus(null);
    }
    el.inert = true;
    el.classList.add('dismissing');
    setTimeout(() => { el.hidden = true; }, 240);
  });
}

function updateStarPrompt(s) {
  const show = Boolean(
    !starDismissed && !readStarPromptState() &&
    s && s.signalCliHealthy && s.linkedAccount &&
    s.counts &&
    (s.counts.enabledChats > 0 || s.counts.activeMcpSubscriptions > 0 || s.counts.activeRules > 0 || s.counts.pendingDrafts > 0)
  );
  document.querySelectorAll('[data-role="star-nudge"]').forEach((el) => {
    el.hidden = !show;
  });
}

const AVATAR_COLORS = ['#2C61CF', '#12795A', '#6D46BF', '#A35B06', '#136993', '#9E258E'];

let savedFilesView = 'grid';
try {
  const v = localStorage.getItem('sah_files_view');
  if (v === 'grid' || v === 'list') savedFilesView = v;
} catch {}

const state = {
  tab: 'inbox',
  inboxTab: 'drafts',
  userPickedTab: false,
  chatFilter: 'all',
  chatSearch: null,
  chatSearchTimer: null,
  drawerTrigger: null,
  modalTrigger: null,
  modalGeneration: 0,
  activeModal: null,
  confirmAction: null,
  activeLink: null,
  attachmentsUploading: false,
  directorySyncing: false,
  draftEdits: new Map(),
  peopleFilter: 'all',
  guideTab: 'chatgpt',
  approvalsChatId: null,
  status: null,
  chats: [],
  contacts: [],
  drafts: [],
  attachments: [],
  fileIndex: new Map(),
  files: {
    loaded: false,
    loading: false,
    loadingMore: false,
    items: [],
    total: 0,
    totalBytes: 0,
    hasMore: false,
    nextOffset: 0,
    query: '',
    scope: 'all',
    kind: 'all',
    chatId: '',
    sort: 'newest',
    view: savedFilesView,
    stats: null,
    chats: [],
    selectMode: false,
    selected: new Set(),
    attachTargetDraftId: null,
    requestSeq: 0,
    searchTimer: null,
  },
  automation: { targets: [], rules: [], subscriptions: [], deliveries: [] },
  drawerStack: [],
  drawerRosterFilter: '',
  currentDrawerEntity: null,
  linkPollTimer: null,
  toastTimer: null,
};

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function hashColor(str) {
  let h = 2166136261;
  const s = String(str || 'x');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return AVATAR_COLORS[(h >>> 0) % AVATAR_COLORS.length];
}

function initials(name) {
  const parts = String(name || '?').trim().split(' ').filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return String(name || '?').trim().slice(0, 2).toUpperCase() || '?';
}

function renderAvatar(name, key, isGroup, size) {
  const bg = hashColor(key || name);
  return '<span aria-hidden="true" class="avatar' + (size ? ' ' + size : '') + (isGroup ? ' group' : '') + '" style="background:' + bg + '">' + esc(initials(name)) + '</span>';
}

const POLICIES = ['ignored', 'read_only', 'draft_only', 'auto_send'];

function accessBars() {
  return '<span class="bars" aria-hidden="true"><i></i><i></i><i></i></span>';
}

function policyControl(id, policy, label) {
  const options = POLICIES.map((value) =>
    '<option value="' + value + '"' + (policy === value ? ' selected' : '') + '>' + policyLabel(value) + '</option>'
  ).join('');
  return '<label class="policy" data-level="' + POLICIES.indexOf(policy) + '">' + accessBars() +
    '<span class="policy-name" aria-hidden="true">' + policyLabel(policy) + '</span>' +
    '<select aria-label="' + esc(label) + '" data-action="set-policy" data-id="' + esc(id) + '" data-policy="' + esc(policy) + '">' + options + '</select></label>';
}

function empty(icon, title, description = '') {
  return '<div class="empty">' +
    (icon ? '<span class="empty-art">' + icon + '</span>' : '') +
    '<h3>' + title + '</h3>' + (description ? '<p>' + description + '</p>' : '') + '</div>';
}

function setRoleText(role, text) {
  document.querySelectorAll('[data-role="' + role + '"]').forEach((el) => { el.textContent = text; });
}

function updateCounts(attribute, counts) {
  document.querySelectorAll('[' + attribute + '] [data-n]').forEach((el) => {
    el.textContent = counts[el.dataset.n];
  });
}

function policyLabel(p) {
  if (p === 'draft_only') return 'Draft only';
  if (p === 'auto_send') return 'Auto send';
  if (p === 'read_only') return 'Read only';
  return 'Ignored';
}

function formatSize(bytes) {
  const b = bytes || 0;
  if (!b) return '0 KB';
  const kb = Math.max(1, Math.round(b / 1024));
  return kb >= 1024 ? (kb / 1024).toFixed(1) + ' MB' : kb + ' KB';
}

function formatTotalSize(bytes) {
  const b = bytes || 0;
  if (!b) return '0 KB';
  if (b < 1024 * 1024) return Math.max(1, Math.round(b / 1024)) + ' KB';
  if (b < 1024 * 1024 * 1024) return (b / (1024 * 1024)).toFixed(1) + ' MB';
  return (b / (1024 * 1024 * 1024)).toFixed(2) + ' GB';
}

const BROWSER_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
  'image/avif',
]);

function mimeBase(ct) {
  return String(ct || '').split(';')[0].trim().toLowerCase();
}

function isBrowserImage(ct) {
  return BROWSER_IMAGE_MIMES.has(mimeBase(ct));
}

function fileUrl(a, download = false) {
  const base = a.adminFileUrl || ('/admin/api/attachments/' + encodeURIComponent(a.id) + '/file');
  return download ? (base + (base.includes('?') ? '&' : '?') + 'download=1') : base;
}

function fileExt(filename, contentType) {
  const name = String(filename || '');
  const dot = name.lastIndexOf('.');
  if (dot > 0 && dot < name.length - 1) {
    const ext = name.slice(dot + 1).replace(/[^a-z0-9]/gi, '').toUpperCase();
    if (ext && ext.length <= 5) return ext;
  }
  const sub = mimeBase(contentType).split('/')[1] || '';
  if (sub && sub !== 'octet-stream') return sub.replace(/[^a-z0-9]/gi, '').slice(0, 5).toUpperCase();
  return 'FILE';
}

function fileKindIcon(contentType) {
  const base = mimeBase(contentType);
  if (base.startsWith('image/')) return ICONS.image;
  if (base.startsWith('video/')) return ICONS.video;
  if (base.startsWith('audio/')) return ICONS.audio;
  return ICONS.file;
}

function fileSourceLabel(source) {
  if (source === 'admin_upload') return 'Uploaded in Hub';
  if (source === 'approvals_upload') return 'Approvals chat';
  if (source === 'agent_upload') return 'Agent upload';
  return 'Signal chat';
}

function cacheFiles(list) {
  for (const item of list || []) {
    if (item && item.id) state.fileIndex.set(item.id, item);
  }
}

function formatDateShort(iso) {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso);
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  } catch {
    return String(iso);
  }
}

function toast(msg) {
  const el = $('toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => { el.classList.remove('show'); }, 3200);
}

async function copyText(val, feedback) {
  if (navigator.clipboard) {
    try {
      await navigator.clipboard.writeText(val);
      toast(feedback);
      return;
    } catch {}
  }
  const previous = document.activeElement;
  const root = state.activeModal || (state.currentDrawerEntity ? $('drawer') : document.body);
  const buffer = document.createElement('textarea');
  buffer.className = 'sr-only';
  buffer.readOnly = true;
  buffer.value = val;
  root.append(buffer);
  buffer.select();
  try {
    toast(document.execCommand('copy') ? feedback : val);
  } catch {
    toast(val);
  } finally {
    buffer.remove();
    restoreFocus(previous);
  }
}

async function api(path, opts = {}) {
  const res = await fetch(path, {
    ...opts,
    headers: { 'content-type': 'application/json', ...(opts.headers || {}) },
  });
  if (res.status === 401) {
    location.href = '/admin/login';
    throw new Error('Unauthorized');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || ('HTTP ' + res.status));
  return data;
}

/* Navigation */
function setTab(tabName, fromUser) {
  if (fromUser) {
    state.userPickedTab = true;
    if (state.tab !== tabName) window.scrollTo(0, 0);
  }
  state.tab = tabName;
  document.querySelectorAll('[data-tab]').forEach((el) => {
    const active = el.dataset.tab === tabName;
    el.classList.toggle('active', active);
    if (active) el.setAttribute('aria-current', 'page');
    else el.removeAttribute('aria-current');
  });
  document.querySelectorAll('.view').forEach((v) => {
    v.classList.toggle('active', v.id === 'view-' + tabName);
  });
}

function markSelection(selector, selected) {
  document.querySelectorAll(selector).forEach((button) => {
    const active = button === selected;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  });
}

/* Data Loaders */
async function loadStatus() {
  const s = await api('/admin/api/status');
  state.status = s;
  state.approvalsChatId = s.approvalsChatId || null;

  if (!s.linkedAccount && !state.userPickedTab) {
    setTab('settings', false);
  }

  document.querySelectorAll('[data-role="conn-dot"]').forEach((dot) => {
    if (dot.hasAttribute('aria-label')) {
      dot.setAttribute('aria-label', !s.signalCliHealthy ? 'Signal offline' : (s.linkedAccount ? 'Signal connected' : 'Signal not linked'));
    }
    dot.className = 'dot ' + (s.signalCliHealthy ? (s.linkedAccount ? 'online' : 'warn') : 'bad');
  });
  setRoleText('conn-text', !s.signalCliHealthy ? 'Offline' : (s.linkedAccount || 'Not linked'));
  updateInboxCount(s.counts?.pendingDrafts || 0);

  const tone = !s.signalCliHealthy ? 'bad' : s.linkedAccount ? 'ok' : 'warn';
  const accountTitle = !s.signalCliHealthy ? 'Signal service offline' : s.linkedAccount || 'No Signal account linked';
  const accountDetail = tone === 'ok'
    ? (s.lastDirectorySyncAt ? 'Directory synced ' + formatDateShort(s.lastDirectorySyncAt) : 'Connected')
    : '';
  $('settings-account-summary').innerHTML = '<div class="acct-ico ' + tone + '">' +
    (tone === 'ok' ? ICONS.check : tone === 'bad' ? ICONS.alert : ICONS.phone) +
    '</div><div><div class="acct-title">' + esc(accountTitle) + '</div>' +
    (accountDetail ? '<div class="acct-sub">' + esc(accountDetail) + '</div>' : '') + '</div>';
  const linkButton = document.querySelector('[data-role="link-btn"]');
  linkButton.innerHTML = ICONS.link + (s.linkedAccount ? 'Link again' : 'Link device');

  updateStarPrompt(s);
}

async function loadAttachments() {
  const data = await api('/admin/api/attachments?limit=20&offset=0&include_meta=1');
  const allItems = data.attachments || [];
  cacheFiles(allItems);
  if (data.stats) {
    state.files.stats = data.stats;
    updateFileStatsBadges();
  }
  if (data.chats) {
    state.files.chats = data.chats;
    renderFilesChatOptions();
  }
  if (data.stats && data.stats.uploadedCount > 0 && data.stats.incomingCount > 0) {
    const stagedData = await api('/admin/api/attachments?scope=uploaded&limit=20&offset=0&include_meta=0');
    state.attachments = stagedData.attachments || [];
    cacheFiles(state.attachments);
  } else {
    state.attachments = allItems;
  }
  renderAttachments();
  if (state.drafts.length) renderDrafts();
  if (state.files.loaded) {
    await loadFilesPage(true);
  }
}

async function loadDrafts() {
  const data = await api('/admin/api/drafts');
  state.drafts = data.drafts || [];
  renderDrafts();
}

async function loadChats() {
  const data = await api('/admin/api/chats');
  state.chats = data.chats || [];
  state.approvalsChatId = data.approvalsChatId || null;
  renderChats();
  renderApprovalsSelect();
  renderHistoryChatSelect();
  if ($('chat-search').value.trim()) scheduleChatSearch();
}

async function loadContacts() {
  const data = await api('/admin/api/contacts');
  state.contacts = data.contacts || [];
  renderPeople();
}

async function loadAutomation() {
  const data = await api('/admin/api/automation');
  state.automation = {
    targets: data.targets || [],
    rules: data.rules || [],
    subscriptions: data.subscriptions || [],
    deliveries: data.deliveries || [],
  };
  renderAutomation();
  renderRuleTargetOptions();
}

/* Rendering: Inbox (Drafts + Files + History) */
function updateInboxCount(count) {
  setRoleText('inbox-meta', count ? count + ' to review' : '');
  document.querySelectorAll('[data-role="inbox-badge"]').forEach((badge) => {
    badge.textContent = count || '';
    badge.classList.toggle('show', count > 0);
  });
  updateFileStatsBadges();
}

function updateFileStatsBadges() {
  const pendingCount = state.drafts.filter((d) => d.status === 'pending' || d.status === 'failed').length;
  const stats = state.files.stats;
  const totalFiles = stats ? stats.allCount : state.attachments.length;
  updateCounts('data-inbox-tab', {
    drafts: pendingCount,
    files: totalFiles,
  });
  if (stats) {
    updateCounts('data-files-scope', {
      all: stats.allCount,
      uploaded: stats.uploadedCount,
      incoming: stats.incomingCount,
    });
  }
}

function setInboxTab(tab, focusSearch = false, skipFetch = false) {
  state.inboxTab = tab;
  markSelection('[data-inbox-tab]', document.querySelector('[data-inbox-tab="' + tab + '"]'));
  document.querySelectorAll('[data-inbox-panel]').forEach((panel) => {
    panel.hidden = panel.dataset.inboxPanel !== tab;
  });
  if (tab === 'files') {
    if (!state.files.loaded && !skipFetch) loadFilesPage(true);
    else renderFilesBrowser();
    if (focusSearch) $('files-search')?.focus();
  }
}

function openFilesLibrary(opts = {}) {
  state.files.scope = opts.scope ?? 'all';
  state.files.kind = opts.kind ?? 'all';
  state.files.chatId = opts.chatId ?? '';
  state.files.query = opts.query ?? '';
  if (Object.hasOwn(opts, 'attachDraftId')) {
    state.files.attachTargetDraftId = opts.attachDraftId || null;
  }
  syncFileFilterControls();
  setTab('inbox', true);
  setInboxTab('files', Boolean(opts.focusSearch), true);
  return loadFilesPage(true);
}

function syncFileFilterControls() {
  markSelection('[data-files-scope]', document.querySelector('[data-files-scope="' + state.files.scope + '"]'));
  markSelection('[data-files-view]', document.querySelector('[data-files-view="' + state.files.view + '"]'));
  if ($('files-search')) $('files-search').value = state.files.query;
  if ($('files-kind')) $('files-kind').value = state.files.kind;
  if ($('files-chat')) $('files-chat').value = state.files.chatId;
  if ($('files-sort')) $('files-sort').value = state.files.sort;
}

function renderFilesChatOptions() {
  const sel = $('files-chat');
  if (!sel) return;
  const prev = state.files.chatId;
  const opts = ['<option value="">All chats</option>'];
  for (const ch of state.files.chats || []) {
    opts.push('<option value="' + esc(ch.chatId) + '">' + esc(ch.displayName) + ' (' + ch.count + ')</option>');
  }
  if (prev && !(state.files.chats || []).some((ch) => ch.chatId === prev)) {
    const label = state.chats.find((c) => c.id === prev)?.display_name || prev;
    opts.push('<option value="' + esc(prev) + '">' + esc(label) + '</option>');
  }
  sel.innerHTML = opts.join('');
  sel.value = prev;
}

function renderDrafts() {
  const activeIds = new Set(state.drafts.filter((d) => d.status === 'pending' || d.status === 'failed').map((d) => d.id));
  for (const id of state.draftEdits.keys()) {
    if (!activeIds.has(id)) state.draftEdits.delete(id);
  }
  const pending = state.drafts.filter((d) => d.status === 'pending' || d.status === 'failed');
  const history = state.drafts.filter((d) => d.status !== 'pending' && d.status !== 'failed');

  updateInboxCount(pending.length);
  const focused = document.activeElement;
  const draftBody = focused?.dataset.draftBody;
  const pendingBox = $('pending-drafts');
  if (pending.length === 0) {
    pendingBox.innerHTML = empty(ICONS.check, 'All caught up', 'New drafts appear here for review.');
  } else {
    pendingBox.innerHTML = pending.map((d) => {
      const name = d.chat_display_name || d.chat_id;
      const isErr = d.status === 'failed';
      const atts = Array.isArray(d.attachments) ? d.attachments : [];
      const attChips = atts.length
        ? '<div class="atts">' + atts.map((a) => {
            const srcUrl = fileUrl(a);
            const img = isBrowserImage(a.contentType)
              ? '<img src="' + esc(srcUrl) + '" alt="" loading="lazy" data-file-fallback="1" /><span class="thumb-fallback">' + fileKindIcon(a.contentType) + '</span>'
              : '<span class="att-ico">' + fileKindIcon(a.contentType) + '</span>';
            return '<span class="att">' + img +
              '<a href="' + esc(srcUrl) + '" target="_blank" rel="noopener">' + esc(a.filename) + '</a>' +
              '<button type="button" class="btn btn-quiet btn-sm btn-icon" data-action="remove-draft-att" data-draft="' + esc(d.id) + '" data-att="' + esc(a.id) + '" aria-label="Remove ' + esc(a.filename) + '">' + ICONS.x + '</button>' +
            '</span>';
          }).join('') + '</div>'
        : '';
      const attachedIds = new Set(atts.map((a) => a.id));
      const attOpts = state.attachments.filter((a) => !attachedIds.has(a.id)).slice(0, 20)
        .map((a) => '<option value="' + esc(a.id) + '">' + esc(a.filename) + ' (' + esc(formatSize(a.sizeBytes)) + ')</option>')
        .join('');
      const hasAnyFiles = (state.files.stats?.allCount ?? state.attachments.length) > 0;
      const attachControl = (attOpts || hasAnyFiles)
        ? '<div class="draft-attach">' +
            (attOpts
              ? '<select class="field" aria-label="File to attach" id="draft-att-add-' + esc(d.id) + '"><option value="">Choose a file…</option>' + attOpts + '</select>' +
                '<button type="button" class="btn btn-sm" data-action="add-draft-att" data-id="' + esc(d.id) + '">Attach</button>'
              : '') +
            (hasAnyFiles
              ? '<button type="button" class="btn btn-quiet btn-sm" data-action="pick-draft-att" data-id="' + esc(d.id) + '">Browse…</button>'
              : '') +
          '</div>'
        : '';

      return '<article class="draft' + (isErr ? ' failed' : '') + '">' +
        '<div class="draft-head">' +
          renderAvatar(name, d.chat_id, String(d.chat_id).startsWith('group:'), 'sm') +
          '<div class="item-text"><div class="item-title"><span class="t">' + esc(name) + '</span>' +
            (isErr ? '<span class="chip danger">Failed</span>' : '') + '</div>' +
            '<p class="draft-why">' + esc(d.reason || ('Created by ' + d.created_by)) + '</p></div>' +
        '</div>' +
        (d.error_message ? '<p class="draft-err">' + esc(d.error_message) + '</p>' : '') +
        '<div class="bubble-row"><textarea class="bubble" rows="3" data-draft-body="' + esc(d.id) + '" aria-label="Draft for ' + esc(name) + '" id="draft-body-' + esc(d.id) + '">' + esc(state.draftEdits.get(d.id) ?? d.body) + '</textarea></div>' +
        '<p class="bubble-meta">' + esc(formatDateShort(d.updated_at)) + '</p>' + attChips +
        '<div class="draft-foot">' + attachControl +
          '<div class="draft-actions">' +
            '<button type="button" class="btn btn-quiet btn-sm" data-action="discard-draft" data-id="' + esc(d.id) + '">Discard</button>' +
            '<button type="button" class="btn btn-sm" data-action="save-draft" data-id="' + esc(d.id) + '">Save</button>' +
            '<button type="button" class="btn btn-primary btn-sm" data-action="send-draft" data-id="' + esc(d.id) + '">Send</button>' +
          '</div>' +
        '</div>' +
      '</article>';
    }).join('');
  }

  if (draftBody) {
    const nextFocus = $('draft-body-' + draftBody);
    nextFocus?.focus({ preventScroll: true });
    nextFocus?.setSelectionRange(focused.selectionStart, focused.selectionEnd);
  }
  $('history-drafts-summary').textContent = 'History (' + history.length + ')';
  $('history-drafts-wrap').innerHTML = history.length
    ? '<div class="list">' + history.slice(0, 25).map((d) =>
        '<div class="item plain"><div class="item-text">' +
          '<div class="item-title"><span class="t">' + esc(d.chat_display_name || d.chat_id) + '</span>' +
          '<span class="chip ' + (d.status === 'sent' ? 'ok' : '') + '">' + esc(d.status) + '</span></div>' +
          '<p class="item-sub">' + esc(d.body || '(attachment)') + '</p>' +
        '</div><span class="item-time">' + esc(formatDateShort(d.updated_at)) + '</span></div>'
      ).join('') + '</div>'
    : '<p class="hint">No past drafts.</p>';
}

function renderThumbHtml(a) {
  const ico = fileKindIcon(a.contentType);
  if (isBrowserImage(a.contentType)) {
    return '<span class="thumb"><img src="' + esc(fileUrl(a)) + '" alt="" loading="lazy" data-file-fallback="1" /><span class="thumb-fallback">' + ico + '</span></span>';
  }
  return '<span class="thumb">' + ico + '</span>';
}

function renderAttachments() {
  const box = $('attachments-list');
  const foot = $('files-rail-foot');
  const stats = state.files.stats;
  const totalCount = stats ? stats.allCount : state.attachments.length;
  const totalBytes = stats ? stats.allBytes : state.attachments.reduce((sum, item) => sum + (item.sizeBytes || 0), 0);
  setRoleText('files-meta', stats ? (stats.uploadedCount || '') : (state.attachments.length || ''));

  const previewItems = state.attachments.slice(0, 5);
  if (!previewItems.length) {
    box.innerHTML = stats && stats.allCount > 0
      ? '<p class="hint">No uploaded files staged. Imported chat media is in the library below.</p>'
      : '<p class="hint">No files uploaded.</p>';
  } else {
    box.innerHTML = '<div class="list">' + previewItems.map((a) =>
      '<div class="item file">' +
        '<button type="button" class="item-main" data-action="open-drawer" data-type="file" data-id="' + esc(a.id) + '" aria-label="Preview ' + esc(a.filename) + '">' +
          renderThumbHtml(a) +
          '<div class="item-text">' +
            '<div class="item-title"><span class="t" title="' + esc(a.filename) + '">' + esc(a.filename) + '</span></div>' +
            '<p class="item-sub">' + esc(formatSize(a.sizeBytes)) + (a.caption ? ', ' + esc(a.caption) : (a.chatDisplayName ? ', ' + esc(a.chatDisplayName) : '')) + '</p>' +
          '</div>' +
        '</button>' +
        '<div class="item-end">' +
          '<button type="button" class="btn btn-quiet btn-sm" data-action="copy-text" data-val="' + esc(a.id) + '" aria-label="Copy ID for ' + esc(a.filename) + '">Copy ID</button>' +
          '<button type="button" class="btn btn-quiet btn-danger btn-icon btn-sm" data-action="delete-att" data-id="' + esc(a.id) + '" aria-label="Delete ' + esc(a.filename) + '" title="Delete">' + ICONS.x + '</button>' +
        '</div>' +
      '</div>'
    ).join('') + '</div>';
  }

  if (foot) {
    if (totalCount > 0) {
      foot.hidden = false;
      foot.innerHTML = '<button type="button" class="btn files-rail-btn" data-action="open-files-library"><span>Browse all ' + totalCount + (totalCount === 1 ? ' file' : ' files') + '</span><span class="muted">' + esc(formatTotalSize(totalBytes)) + '</span></button>';
    } else {
      foot.hidden = true;
      foot.innerHTML = '';
    }
  }
}

async function loadFilesPage(reset = true) {
  const seq = ++state.files.requestSeq;
  if (reset) {
    state.files.loading = true;
    state.files.loadingMore = false;
    state.files.offset = 0;
  } else {
    if (state.files.loadingMore || !state.files.hasMore) return;
    state.files.loadingMore = true;
  }
  renderFilesBrowser();

  try {
    const params = new URLSearchParams();
    params.set('limit', '48');
    params.set('offset', reset ? '0' : String(state.files.nextOffset));
    params.set('include_meta', reset ? '1' : '0');
    params.set('scope', state.files.scope);
    params.set('kind', state.files.kind);
    params.set('sort', state.files.sort);
    if (state.files.chatId) params.set('chat_id', state.files.chatId);
    if (state.files.query.trim()) params.set('query', state.files.query.trim());

    const data = await api('/admin/api/attachments?' + params.toString());
    if (seq !== state.files.requestSeq) return;

    const incoming = data.attachments || [];
    cacheFiles(incoming);
    state.files.items = reset ? incoming : state.files.items.concat(incoming);
    state.files.total = Number(data.total ?? state.files.items.length);
    state.files.totalBytes = Number(data.totalBytes ?? 0);
    state.files.hasMore = Boolean(data.hasMore);
    state.files.nextOffset = Number(data.nextOffset ?? state.files.items.length);
    state.files.loaded = true;
    if (data.stats) {
      state.files.stats = data.stats;
      updateFileStatsBadges();
    }
    if (data.chats) {
      state.files.chats = data.chats;
      renderFilesChatOptions();
    }
    const validIds = new Set(state.files.items.map((x) => x.id));
    for (const selId of Array.from(state.files.selected)) {
      if (!validIds.has(selId)) state.files.selected.delete(selId);
    }
  } catch (err) {
    if (seq !== state.files.requestSeq) return;
    toast(err.message);
  } finally {
    if (seq === state.files.requestSeq) {
      state.files.loading = false;
      state.files.loadingMore = false;
      renderFilesBrowser();
    }
  }
}

function scheduleFilesSearch() {
  clearTimeout(state.files.searchTimer);
  state.files.query = $('files-search')?.value || '';
  state.files.searchTimer = setTimeout(() => {
    loadFilesPage(true);
  }, 220);
}

function hasActiveFileFilters() {
  return Boolean(
    state.files.query.trim() ||
    state.files.scope !== 'all' ||
    state.files.kind !== 'all' ||
    state.files.chatId
  );
}

function groupFilesByMonth(items) {
  if (state.files.sort === 'largest' || state.files.sort === 'name') {
    return [{ label: null, items }];
  }
  const groups = [];
  const byKey = new Map();
  for (const item of items) {
    let key = 'Unknown';
    let label = 'Other dates';
    const d = item.createdAt ? new Date(item.createdAt) : null;
    if (d && !isNaN(d.getTime())) {
      key = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
      label = d.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
    }
    let grp = byKey.get(key);
    if (!grp) {
      grp = { label, items: [], bytes: 0 };
      byKey.set(key, grp);
      groups.push(grp);
    }
    grp.items.push(item);
    grp.bytes += item.sizeBytes || 0;
  }
  return groups;
}

function tileBadgeLabel(a) {
  const base = mimeBase(a.contentType);
  if (base === 'image/gif') return 'GIF';
  if (base.startsWith('image/') && !isBrowserImage(base)) return fileExt(a.filename, a.contentType);
  if (base.startsWith('video/')) return 'Video';
  if (base.startsWith('audio/')) return 'Audio';
  return '';
}

function renderFileTile(a) {
  const sel = state.files.selected.has(a.id);
  const badge = tileBadgeLabel(a);
  const ext = fileExt(a.filename, a.contentType);
  const ico = fileKindIcon(a.contentType);
  const docCard = (extraClass) =>
    '<div class="tile-doc' + (extraClass ? ' ' + extraClass : '') + '">' +
      '<span class="tile-doc-ico">' + ico + '</span>' +
      '<span class="tile-ext">' + esc(ext) + '</span>' +
      '<span class="tile-doc-name" title="' + esc(a.filename) + '">' + esc(a.filename) + '</span>' +
      '<span class="tile-doc-size">' + esc(formatSize(a.sizeBytes)) + '</span>' +
    '</div>';
  const mediaBody = isBrowserImage(a.contentType)
    ? '<img src="' + esc(fileUrl(a)) + '" alt="' + esc(a.filename) + '" loading="lazy" data-file-fallback="1" />' +
      docCard('tile-fallback') +
      '<div class="tile-scrim">' +
        '<div class="tile-scrim-name">' + esc(a.filename) + '</div>' +
        '<div class="tile-scrim-meta">' + esc(formatSize(a.sizeBytes)) + (a.chatDisplayName ? ' - ' + esc(a.chatDisplayName) : '') + '</div>' +
      '</div>'
    : docCard('');
  const actionLabel = state.files.attachTargetDraftId
    ? ('Attach ' + a.filename + ' to draft')
    : state.files.selectMode
      ? ('Select ' + a.filename)
      : ('Preview ' + a.filename);

  return '<div class="file-tile' + (sel ? ' selected' : '') + '">' +
    '<button type="button" class="file-check" data-action="toggle-file-sel" data-id="' + esc(a.id) + '" aria-pressed="' + sel + '" aria-label="Select ' + esc(a.filename) + '">' + (sel ? ICONS.check : '') + '</button>' +
    (badge ? '<span class="file-badge">' + esc(badge) + '</span>' : '') +
    '<button type="button" class="tile-open" data-action="file-click" data-id="' + esc(a.id) + '" aria-label="' + esc(actionLabel) + '">' + mediaBody + '</button>' +
    '<button type="button" class="tile-copy" data-action="copy-text" data-val="' + esc(a.id) + '" aria-label="Copy ID for ' + esc(a.filename) + '" title="Copy ID">' + ICONS.copy + '</button>' +
  '</div>';
}

function renderFileListRow(a) {
  const sel = state.files.selected.has(a.id);
  const subParts = [
    formatSize(a.sizeBytes),
    a.chatDisplayName || fileSourceLabel(a.source),
    formatDateShort(a.createdAt),
    a.caption,
  ].filter(Boolean);
  return '<div class="item file' + (sel ? ' selected' : '') + '">' +
    '<button type="button" class="row-check" data-action="toggle-file-sel" data-id="' + esc(a.id) + '" aria-pressed="' + sel + '" aria-label="Select ' + esc(a.filename) + '">' + (sel ? ICONS.check : '') + '</button>' +
    '<button type="button" class="item-main" data-action="file-click" data-id="' + esc(a.id) + '">' +
      renderThumbHtml(a) +
      '<div class="item-text">' +
        '<div class="item-title"><span class="t" title="' + esc(a.filename) + '">' + esc(a.filename) + '</span></div>' +
        '<p class="item-sub" title="' + esc(subParts.join(', ')) + '">' + esc(subParts.join(', ')) + '</p>' +
      '</div>' +
    '</button>' +
    '<div class="item-end">' +
      '<button type="button" class="btn btn-quiet btn-sm" data-action="copy-text" data-val="' + esc(a.id) + '" aria-label="Copy ID for ' + esc(a.filename) + '">Copy ID</button>' +
      '<button type="button" class="btn btn-quiet btn-danger btn-icon btn-sm" data-action="delete-att" data-id="' + esc(a.id) + '" aria-label="Delete ' + esc(a.filename) + '" title="Delete">' + ICONS.x + '</button>' +
    '</div>' +
  '</div>';
}

function renderFilesBrowser() {
  const f = state.files;
  const selectBtn = $('files-select-btn');
  if (selectBtn) {
    selectBtn.textContent = f.selectMode ? 'Done' : 'Select';
    selectBtn.setAttribute('aria-pressed', String(f.selectMode));
  }

  const banner = $('files-attach-banner');
  if (banner) {
    if (f.attachTargetDraftId) {
      const targetDraft = state.drafts.find((d) => d.id === f.attachTargetDraftId);
      const targetName = targetDraft ? (targetDraft.chat_display_name || targetDraft.chat_id) : 'draft';
      banner.hidden = false;
      banner.innerHTML = '<span>Click any file to attach it to the draft for <strong>' + esc(targetName) + '</strong></span>' +
        '<button type="button" class="btn btn-sm" data-action="cancel-attach-mode">Cancel</button>';
    } else {
      banner.hidden = true;
      banner.innerHTML = '';
    }
  }

  setRoleText(
    'files-summary',
    f.loading && !f.items.length
      ? 'Loading files…'
      : f.total
        ? (f.total + (f.total === 1 ? ' file, ' : ' files, ') + formatTotalSize(f.totalBytes))
        : 'No matching files'
  );

  const activeFiltersEl = $('files-active-filters');
  if (activeFiltersEl) {
    const chips = [];
    if (f.chatId) {
      const chatLabel = (f.chats || []).find((c) => c.chatId === f.chatId)?.displayName ||
        state.chats.find((c) => c.id === f.chatId)?.display_name || f.chatId;
      chips.push('<span class="chip accent">Chat: ' + esc(chatLabel) + '</span>');
    }
    if (f.kind !== 'all') chips.push('<span class="chip">' + esc(f.kind) + '</span>');
    if (f.query.trim()) chips.push('<span class="chip">“' + esc(f.query.trim()) + '”</span>');
    if (chips.length || f.scope !== 'all') {
      activeFiltersEl.hidden = false;
      activeFiltersEl.innerHTML = chips.join('') +
        '<button type="button" class="btn btn-quiet btn-sm" data-action="clear-files-filters">Clear filters</button>';
    } else {
      activeFiltersEl.hidden = true;
      activeFiltersEl.innerHTML = '';
    }
  }

  const box = $('files-browser');
  if (!box) return;
  box.classList.toggle('select-mode', f.selectMode);

  if (f.loading && !f.items.length) {
    box.innerHTML = '<div class="skel tall"></div><div class="skel"></div>';
  } else if (!f.items.length) {
    box.innerHTML = hasActiveFileFilters()
      ? '<div class="empty"><span class="empty-art">' + ICONS.file + '</span><h3>No matching files</h3><p>Try a different search term or filter.</p><button type="button" class="btn" data-action="clear-files-filters">Clear filters</button></div>'
      : empty(ICONS.upload, 'No files yet', 'Upload files here or import a Signal chat archive in Settings.');
  } else {
    const groups = groupFilesByMonth(f.items);
    box.innerHTML = groups.map((g) => {
      const head = g.label
        ? '<h3 class="files-group-h"><span>' + esc(g.label) + '</span><span class="muted">' + g.items.length + (g.items.length === 1 ? ' item, ' : ' items, ') + esc(formatTotalSize(g.bytes)) + '</span></h3>'
        : '';
      const body = f.view === 'list'
        ? '<div class="list">' + g.items.map(renderFileListRow).join('') + '</div>'
        : '<div class="file-grid">' + g.items.map(renderFileTile).join('') + '</div>';
      return '<section class="files-group">' + head + body + '</section>';
    }).join('');
  }

  const moreEl = $('files-more');
  if (moreEl) {
    if (f.items.length && f.total > 0) {
      moreEl.hidden = false;
      moreEl.innerHTML = '<span>Showing ' + f.items.length + ' of ' + f.total + '</span>' +
        (f.hasMore
          ? '<button type="button" class="btn btn-sm' + (f.loadingMore ? ' is-busy' : '') + '" data-action="load-more-files"' + (f.loadingMore ? ' disabled' : '') + '>Load more</button>'
          : '');
    } else {
      moreEl.hidden = true;
      moreEl.innerHTML = '';
    }
  }

  const bulkBar = $('files-bulk-bar');
  if (bulkBar) {
    const count = f.selected.size;
    if (f.selectMode || count > 0) {
      let selBytes = 0;
      for (const item of f.items) {
        if (f.selected.has(item.id)) selBytes += item.sizeBytes || 0;
      }
      bulkBar.hidden = false;
      bulkBar.innerHTML =
        '<span class="bulk-bar-count">' + (count ? (count + ' selected (' + formatTotalSize(selBytes) + ')') : 'Select files') + '</span>' +
        '<button type="button" class="btn btn-sm" data-action="select-loaded-files">Select loaded</button>' +
        (count ? '<button type="button" class="btn btn-quiet btn-sm" data-action="clear-file-sel">Clear</button>' : '') +
        '<button type="button" class="btn btn-sm btn-danger" data-action="bulk-delete-files"' + (count ? '' : ' disabled') + '>' + ICONS.trash + 'Delete</button>';
    } else {
      bulkBar.hidden = true;
      bulkBar.innerHTML = '';
    }
  }
}

/* Rendering: Chats */
function scheduleChatSearch() {
  clearTimeout(state.chatSearchTimer);
  const query = $('chat-search').value.trim();
  const search = { query, results: null };
  state.chatSearch = search;
  renderChats();
  if (!query) return;

  state.chatSearchTimer = setTimeout(async () => {
    try {
      const data = await api('/admin/api/chats?query=' + encodeURIComponent(query));
      if (state.chatSearch !== search) return;
      search.results = data.chats || [];
      renderChats();
    } catch (err) {
      if (state.chatSearch !== search) return;
      const box = $('chats-list');
      box.removeAttribute('aria-busy');
      box.innerHTML = '<p class="err-text" role="status">' + esc(err.message) + '</p>';
    }
  }, 180);
}

function renderChats() {
  const box = $('chats-list');
  if (state.chatSearch?.query && !state.chatSearch.results) {
    box.setAttribute('aria-busy', 'true');
    box.innerHTML = '<div class="skel"></div><div class="skel"></div>';
    return;
  }
  box.removeAttribute('aria-busy');
  const chats = state.chatSearch?.results ?? state.chats;
  const filters = {
    all: chats,
    groups: chats.filter((chat) => chat.chat_type === 'group'),
    dms: chats.filter((chat) => chat.chat_type === 'dm'),
    active: chats.filter((chat) => chat.policy !== 'ignored'),
    ignored: chats.filter((chat) => chat.policy === 'ignored'),
  };
  updateCounts('data-chat-filter', Object.fromEntries(Object.entries(filters).map(([key, rows]) => [key, rows.length])));
  const filtered = filters[state.chatFilter];
  setRoleText('chats-meta', filtered.length);
  if (!filtered.length) {
    box.innerHTML = empty(ICONS.chats, chats.length || state.chatSearch?.query ? 'No matching chats' : 'No chats', 'Change the filters or sync your Signal directory.');
    return;
  }

  box.innerHTML = '<div class="list">' + filtered.map((c) => {
    const isGroup = c.chat_type === 'group';
    const subParts = [];
    if (isGroup && c.member_count != null) {
      subParts.push(c.member_count + (c.member_count === 1 ? ' member' : ' members'));
    }
    if (c.phone_number) subParts.push(c.phone_number);
    else if (c.username) subParts.push('@' + c.username);
    const description = c.description || c.context?.relationship || c.about;
    if (description) subParts.push(description);
    const subtitle = subParts.slice(0, 2).join(', ') || (c.chat_type === 'self' ? 'Note to Self' : 'Signal chat');
    const badge = c.id === state.approvalsChatId ? '<span class="chip accent">Approvals</span>' : '';
    return '<div class="item chat">' +
      entityButton('chat', c.id, c.display_name, subtitle, badge, isGroup) +
      '<div class="item-end">' + policyControl(c.id, c.policy, 'Access for ' + c.display_name) + '</div>' +
    '</div>';
  }).join('') + '</div>';
}

function entityButton(kind, id, name, subtitle, badges = '', isGroup = false, end = '', size = '') {
  return '<button class="item-main" type="button" data-action="open-drawer" data-type="' + kind + '" data-id="' + esc(id) + '">' +
    renderAvatar(name, id, isGroup, size) +
    '<span class="item-text"><span class="item-title"><span class="t">' + esc(name) + '</span>' + badges +
    '</span><span class="item-sub">' + esc(subtitle) + '</span></span>' + end + '</button>';
}

/* Rendering: People */
function renderPeople() {
  const query = $('contact-search').value.trim().toLowerCase();
  const people = state.contacts.filter((c) => !query || [
    c.display_name, c.phone_number, c.username, c.uuid, c.names?.nickname,
    c.profile?.about, c.signal_note, c.context?.relationship, c.context?.notes,
    ...(c.context?.aliases || []),
  ].filter(Boolean).join(' ').toLowerCase().includes(query));
  const filters = {
    all: people,
    phone: people.filter((c) => c.phone_number),
    groups: people.filter((c) => c.groups?.length),
  };
  updateCounts('data-people-filter', Object.fromEntries(Object.entries(filters).map(([key, rows]) => [key, rows.length])));
  const filtered = filters[state.peopleFilter];
  setRoleText('people-meta', filtered.length);
  const box = $('people-list');
  if (!filtered.length) {
    box.innerHTML = empty(ICONS.people, state.contacts.length ? 'No matching people' : 'No contacts', 'Change the filters or sync your Signal directory.');
    return;
  }

  box.innerHTML = '<div class="list">' + filtered.map((c) => {
    const groups = c.groups || [];
    const subParts = [
      c.phone_number || (c.username ? '@' + c.username : ''),
      groups.length ? groups.length + (groups.length === 1 ? ' group' : ' groups') : '',
      c.profile?.about,
    ].filter(Boolean);
    const role = c.context?.relationship;
    const badges = (c.is_self ? '<span class="chip ok">You</span>' : '') +
      (role ? '<span class="chip accent" title="' + esc(role) + '">' + esc(role) + '</span>' : '');
    const access = c.dm_chat ? '<span class="policy-static" data-level="' + POLICIES.indexOf(c.dm_chat.policy) + '">' +
      accessBars() + '<span>' + policyLabel(c.dm_chat.policy) + '</span></span>' : '';
    const end = '<span class="item-end">' + access + '<span class="chev">' + ICONS.chevron + '</span></span>';
    return '<div class="item person">' +
      entityButton('contact', c.id, c.display_name, subParts.join(', ') || 'Signal profile', badges, false, end) +
      '</div>';
  }).join('') + '</div>';
}

/* Inspector */
function updateOverlayState() {
  const drawerOpen = Boolean(state.currentDrawerEntity);
  $('app').inert = drawerOpen || Boolean(state.activeModal);
  $('drawer').inert = !drawerOpen || Boolean(state.activeModal);
  document.body.classList.toggle('locked', $('app').inert);
}

function restoreFocus(trigger) {
  if (trigger?.isConnected && trigger.getClientRects().length && !trigger.disabled) {
    trigger.focus({ preventScroll: true });
    return;
  }
  Array.from(document.querySelectorAll('[data-tab][aria-current="page"]'))
    .find((el) => el.getClientRects().length)?.focus({ preventScroll: true });
}

async function openDrawer(kind, id, pushToHistory = true) {
  if (state.currentDrawerEntity) {
    if (pushToHistory) state.drawerStack.push(state.currentDrawerEntity);
  } else {
    state.drawerTrigger = document.activeElement;
  }
  const entity = { kind, id };
  state.currentDrawerEntity = entity;
  state.drawerRosterFilter = '';
  state.currentDrawerRoster = null;
  $('drawer-scrim').classList.add('open');
  $('drawer').classList.add('open');
  updateOverlayState();
  $('drawer-bar').innerHTML = drawerControls();
  const body = $('drawer-body');
  body.classList.remove('swap');
  body.scrollTop = 0;
  body.innerHTML = '<h2 id="drawer-title" class="sr-only">Loading details</h2><div class="skel"></div><div class="skel"></div>';
  $('drawer').querySelector('[data-action="close-drawer"]').focus();

  try {
    if (kind === 'file') {
      let file = state.fileIndex.get(id);
      if (!file) {
        const res = await api('/admin/api/attachments?query=' + encodeURIComponent(id) + '&limit=5&include_meta=0');
        cacheFiles(res.attachments || []);
        file = (res.attachments || []).find((item) => item.id === id) || state.fileIndex.get(id);
      }
      if (state.currentDrawerEntity !== entity) return;
      if (!file) throw new Error('File not found');
      renderFileDrawer(file);
    } else {
      const path = kind === 'chat' ? 'chats' : 'contacts';
      const data = await api('/admin/api/' + path + '/' + encodeURIComponent(id) + '/context');
      if (state.currentDrawerEntity !== entity) return;
      if (kind === 'chat') renderChatDrawer(data);
      else renderContactDrawer(data);
    }
    body.classList.add('swap');
  } catch (err) {
    if (state.currentDrawerEntity === entity) {
      body.innerHTML = '<h2 id="drawer-title" class="sr-only">Details unavailable</h2><p class="err-text" role="status">' + esc(err.message) + '</p>';
    }
  }
}

function closeDrawer() {
  if (!state.currentDrawerEntity || state.activeModal) return;
  $('drawer-scrim').classList.remove('open');
  $('drawer').classList.remove('open');
  state.drawerStack = [];
  state.currentDrawerEntity = null;
  state.currentDrawerRoster = null;
  updateOverlayState();
  restoreFocus(state.drawerTrigger);
  state.drawerTrigger = null;
}

function drawerControls() {
  const back = state.drawerStack.length
    ? '<button type="button" class="btn btn-quiet btn-icon" data-action="drawer-back" aria-label="Back">' + ICONS.back + '</button>'
    : '';
  return back + '<span class="grow"></span><button type="button" class="btn btn-quiet btn-icon" data-action="close-drawer" aria-label="Close">' + ICONS.x + '</button>';
}

function drawerHero(name, key, isGroup, subtitle, description = '') {
  return '<div class="hero">' + renderAvatar(name, key, isGroup, 'lg') +
    '<h2 id="drawer-title">' + esc(name) + '</h2><p class="hero-sub">' + esc(subtitle) + '</p>' +
    (description ? '<p class="hero-desc">' + esc(description) + '</p>' : '') + '</div>';
}

function drawerField(label, html) {
  return '<div class="kv-row"><span class="kv-k">' + label + '</span><span class="kv-v">' + html + '</span></div>';
}

function copyButton(value, label) {
  return '<button type="button" class="btn btn-quiet btn-sm" data-action="copy-text" data-val="' + esc(value) + '">' + label + '</button>';
}

function groupsSection(groups) {
  if (!groups?.length) return '';
  return '<section class="dsec"><h3 class="dsec-h">Shared groups <span class="muted">' + groups.length + '</span></h3>' +
    '<div class="chips">' + groups.map((group) =>
      '<button type="button" class="chip chip-btn" data-action="open-drawer" data-type="chat" data-id="' + esc(group.chat_id) + '">' +
      esc(group.name) + (group.role === 'admin' ? ' (Admin)' : '') + '</button>'
    ).join('') + '</div></section>';
}

function renderContextEditorHtml(entityType, entityId, ctx = null) {
  const aliases = (ctx?.aliases || []).join(', ');
  const tags = (ctx?.tags || []).join(', ');
  return '<section class="dsec">' +
    '<h3 class="dsec-h">Agent memory &amp; notes</h3>' +
    '<div class="memory">' +
      '<label class="label" for="ctx-rel">Relationship</label>' +
      '<input class="field" id="ctx-rel" value="' + esc(ctx?.relationship) + '" placeholder="e.g. Teammate" />' +
      '<label class="label" for="ctx-aliases">Aliases</label>' +
      '<input class="field" id="ctx-aliases" value="' + esc(aliases) + '" placeholder="Comma-separated nicknames" />' +
      '<div class="split">' +
        '<div><label class="label" for="ctx-lang">Language</label><input class="field" id="ctx-lang" value="' + esc(ctx?.preferred_language) + '" /></div>' +
        '<div><label class="label" for="ctx-tone">Tone</label><input class="field" id="ctx-tone" value="' + esc(ctx?.tone) + '" /></div>' +
      '</div>' +
      '<label class="label" for="ctx-tags">Tags</label>' +
      '<input class="field" id="ctx-tags" value="' + esc(tags) + '" placeholder="Comma-separated tags" />' +
      '<label class="label" for="ctx-notes">Notes</label>' +
      '<textarea class="field" rows="3" id="ctx-notes">' + esc(ctx?.notes) + '</textarea>' +
      '<div class="memory-foot"><button type="button" class="btn btn-primary" data-action="save-context" data-type="' + esc(entityType) + '" data-id="' + esc(entityId) + '">Save notes</button></div>' +
    '</div></section>';
}

function renderChatDrawer(data) {
  const ch = data.chat;
  const c = data.contact;
  const isGroup = ch.chat_type === 'group';
  const roster = data.group_roster;
  const subtitle = isGroup ? ((roster?.total_active || 0) + ' active members') : (ch.phone_number || (ch.username ? '@' + ch.username : 'Direct message'));
  let html = drawerHero(ch.display_name, ch.id, isGroup, subtitle, ch.description || c?.profile?.about) +
    '<div class="kv">' + drawerField('Access', policyControl(ch.id, ch.policy, 'Chat access')) +
    drawerField('Chat ID', esc(ch.id) + copyButton(ch.id, 'Copy ID')) +
    (data.attachmentCount ? drawerField('Media & files', '<button type="button" class="btn btn-sm" data-action="open-chat-files" data-id="' + esc(ch.id) + '">Browse ' + data.attachmentCount + (data.attachmentCount === 1 ? ' file' : ' files') + '</button>') : '') +
    (c?.uuid ? drawerField('UUID', copyButton(c.uuid, 'Copy UUID')) : '') +
    (c?.phone_number ? drawerField('Phone', esc(c.phone_number) + copyButton(c.phone_number, 'Copy phone')) : '') +
    (c?.username ? drawerField('Username', esc('@' + c.username)) : '') + '</div>';

  if (roster) {
    const members = [...(roster.members || []), ...(roster.pending_members || []), ...(roster.requesting_members || []), ...(roster.banned_members || [])];
    html += '<section class="dsec">' +
      '<h3 class="dsec-h">Members <span class="muted">' + members.length + '</span></h3>' +
      (roster.phone_number_privacy_note ? '<p class="hint">' + esc(roster.phone_number_privacy_note) + '</p>' : '') +
      '<input type="search" class="field" id="drawer-roster-search" aria-label="Search members" placeholder="Search members" autocomplete="off" />' +
      '<div id="drawer-roster-list" class="roster"></div></section>';
    state.currentDrawerRoster = members;
  } else {
    html += groupsSection(data.shared_groups);
  }

  const targetType = isGroup || ch.chat_type === 'self' || !c ? 'chat' : 'contact';
  const targetId = targetType === 'contact' ? c.id : ch.id;
  $('drawer-body').innerHTML = html + renderContextEditorHtml(targetType, targetId, data.context);
  if (roster) renderDrawerRoster();
}

function renderDrawerRoster() {
  const query = state.drawerRosterFilter.trim().toLowerCase();
  const rows = state.currentDrawerRoster.filter((m) =>
    [m.display_name, m.phone_number, m.username, m.uuid, m.role].filter(Boolean).join(' ').toLowerCase().includes(query)
  );
  $('drawer-roster-list').innerHTML = rows.length ? '<div class="list">' + rows.map((m) => {
    const sub = m.phone_number || (m.username ? '@' + m.username : (m.uuid || ''));
    const role = m.role === 'admin' ? '<span class="chip accent">Admin</span>' : m.role !== 'member' ? '<span class="chip warn">' + esc(m.role) + '</span>' : '';
    const end = m.uuid ? '<span class="item-end">' + copyButton(m.uuid, 'Copy UUID') + '</span>' : '';
    const main = m.contact_id
      ? entityButton('contact', m.contact_id, m.display_name, sub, role, false, '', 'sm')
      : '<div class="item-main">' + renderAvatar(m.display_name, m.member_key, false, 'sm') +
        '<div class="item-text"><div class="item-title"><span class="t">' + esc(m.display_name) + '</span>' + role +
        '</div><div class="item-sub mono">' + esc(sub) + '</div></div></div>';
    return '<div class="item">' + main + end + '</div>';
  }).join('') + '</div>' : '<p class="hint">No matching members.</p>';
}

function renderContactDrawer(data) {
  const c = data.contact;
  const subtitle = c.phone_number || (c.username ? '@' + c.username : 'Signal profile');
  const policy = c.dm_chat?.policy || 'ignored';
  const targetId = c.dm_chat?.id || c.phone_number || c.uuid || c.id;
  const profile = c.profile?.about ? [c.profile.about_emoji, c.profile.about].filter(Boolean).join(' ') : '';
  $('drawer-body').innerHTML = drawerHero(c.display_name, c.id, false, subtitle, profile) +
    '<div class="kv">' +
      drawerField('DM access', policyControl(targetId, policy, 'DM access')) +
      drawerField('Contact ID', esc(c.id) + copyButton(c.id, 'Copy ID')) +
      drawerField('Phone', c.phone_number ? esc(c.phone_number) + copyButton(c.phone_number, 'Copy phone') : 'Hidden') +
      (c.username ? drawerField('Username', esc('@' + c.username)) : '') +
      (c.uuid ? drawerField('UUID', esc(c.uuid) + copyButton(c.uuid, 'Copy UUID')) : '') +
    '</div>' +
    (c.signal_note ? '<section class="dsec"><h3 class="dsec-h">Signal note</h3><p class="hint">' + esc(c.signal_note) + '</p></section>' : '') +
    groupsSection(c.groups) + renderContextEditorHtml('contact', c.id, c.context);
}

function renderFileDrawer(a) {
  const src = fileUrl(a);
  const dl = fileUrl(a, true);
  const base = mimeBase(a.contentType);
  const ext = fileExt(a.filename, a.contentType);
  const fallback = (always) =>
    '<div class="stage-fallback' + (always ? ' always' : '') + '">' +
      '<span class="tile-doc-ico">' + fileKindIcon(a.contentType) + '</span>' +
      '<span class="tile-ext">' + esc(ext) + '</span>' +
      '<span class="hint">' + esc(formatSize(a.sizeBytes)) + '</span>' +
    '</div>';

  let stageHtml = '';
  if (isBrowserImage(base)) {
    stageHtml = '<div class="file-stage"><img src="' + esc(src) + '" alt="' + esc(a.filename) + '" data-file-fallback="1" />' + fallback(false) + '</div>';
  } else if (base.startsWith('video/')) {
    stageHtml = '<div class="file-stage"><video controls preload="metadata" src="' + esc(src) + '"></video></div>';
  } else if (base.startsWith('audio/')) {
    stageHtml = '<div class="file-stage"><audio controls preload="metadata" src="' + esc(src) + '"></audio></div>';
  } else {
    stageHtml = '<div class="file-stage">' + fallback(true) + '</div>';
  }

  const pendingDrafts = state.drafts.filter((d) => d.status === 'pending' || d.status === 'failed');
  const attachSection = pendingDrafts.length
    ? '<section class="dsec"><h3 class="dsec-h">Attach to draft</h3><div class="file-drawer-attach">' +
        '<select id="drawer-file-draft" class="field" aria-label="Draft">' +
          pendingDrafts.map((d) => '<option value="' + esc(d.id) + '">' + esc(d.chat_display_name || d.chat_id) + '</option>').join('') +
        '</select>' +
        '<button type="button" class="btn btn-primary btn-sm" data-action="attach-file-to-draft" data-id="' + esc(a.id) + '">Attach</button>' +
      '</div></section>'
    : '';

  $('drawer-body').innerHTML = stageHtml +
    '<h2 id="drawer-title" class="file-drawer-title">' + esc(a.filename) + '</h2>' +
    '<div class="file-drawer-actions">' +
      '<button type="button" class="btn btn-sm" data-action="copy-text" data-val="' + esc(a.id) + '">' + ICONS.copy + 'Copy ID</button>' +
      '<a class="btn btn-sm" href="' + esc(dl) + '" download="' + esc(a.filename) + '">' + ICONS.download + 'Download</a>' +
      '<button type="button" class="btn btn-sm btn-danger" data-action="delete-att" data-id="' + esc(a.id) + '">' + ICONS.trash + 'Delete</button>' +
    '</div>' +
    '<div class="kv">' +
      drawerField('Source', esc(fileSourceLabel(a.source))) +
      (a.chatId ? drawerField('Chat', '<button type="button" class="btn btn-quiet btn-sm" data-action="open-drawer" data-type="chat" data-id="' + esc(a.chatId) + '">' + esc(a.chatDisplayName || a.chatId) + '</button>') : '') +
      drawerField('Type', esc(a.contentType)) +
      drawerField('Size', esc(formatSize(a.sizeBytes))) +
      drawerField('Saved', esc(formatDateShort(a.createdAt))) +
      drawerField('ID', esc(a.id)) +
      (a.caption ? drawerField('Caption', esc(a.caption)) : '') +
    '</div>' +
    attachSection;
}

/* Rendering: Automations */
const TARGET_TYPES = { t3_webhook: 'T3 Code', claude_routine: 'Claude Routine', generic_webhook: 'Webhook' };
const MATCH_TYPES = { all: 'Everything', prefix: 'Starts with', keywords: 'Keywords', regex: 'Regex', mentioned_only: 'Mentions only' };

function setAutomationTab(tab) {
  markSelection('[data-auto-tab]', document.querySelector('[data-auto-tab="' + tab + '"]'));
  document.querySelectorAll('[data-auto-panel]').forEach((panel) => {
    panel.hidden = panel.dataset.autoPanel !== tab;
  });
}

function automationList(rows, render, emptyHtml, extraClass = '') {
  return rows.length ? '<div class="list ' + extraClass + '">' + rows.map(render).join('') + '</div>' : emptyHtml;
}

function automationRow(name, subtitle, badges = '', end = '', start = '') {
  return '<div class="item plain automation-row">' + start + '<div class="item-text">' +
    '<div class="item-title"><span class="t">' + esc(name) + '</span>' + badges + '</div>' +
    '<p class="item-sub" title="' + esc(subtitle) + '">' + esc(subtitle) + '</p>' +
    '</div>' + (end ? '<div class="item-end">' + end + '</div>' : '') + '</div>';
}

function automationButton(action, id, label, extraClass = '', extra = '') {
  return '<button type="button" class="btn btn-sm ' + extraClass + '" data-action="' + action + '" data-id="' + esc(id) + '"' + extra + '>' + label + '</button>';
}

function renderAutomation() {
  const { targets, rules, subscriptions, deliveries } = state.automation;
  const targetMap = new Map(targets.map((t) => [t.id, t.name]));
  updateCounts('data-auto-tab', { subs: subscriptions.length, rules: rules.length, targets: targets.length, activity: deliveries.length });

  $('subs-list').innerHTML = automationList(subscriptions, (sub) =>
    automationRow(sub.event_name, sub.arguments_json === '{}' ? 'All events' : sub.arguments_json,
      '<span class="chip">' + (sub.delivery_mode === 'webhook' ? 'Webhook' : 'Polling') + '</span>',
      automationButton('delete-sub', sub.id, 'Remove', 'btn-quiet btn-danger')),
    empty(ICONS.bolt, 'No subscriptions', 'MCP clients can subscribe to receive Signal events.'));

  $('rules-list').innerHTML = automationList(rules, (rule) => {
    const target = targetMap.get(rule.target_id) || rule.target_id;
    const match = (MATCH_TYPES[rule.match_type] || rule.match_type) + (rule.match_value ? ' ' + rule.match_value : '');
    return automationRow(rule.name, target + ' · ' + match,
      '<span class="chip ' + (rule.enabled ? 'ok">Enabled' : 'warn">Paused') + '</span>',
      automationButton('toggle-rule', rule.id, rule.enabled ? 'Pause' : 'Resume', '', ' data-enable="' + (rule.enabled ? '0' : '1') + '"') +
      automationButton('delete-rule', rule.id, 'Delete', 'btn-quiet btn-danger'));
  }, empty(ICONS.bolt, 'No rules', 'Create a rule to send matching Signal events to a webhook.'));

  $('targets-list').innerHTML = automationList(targets, (target) =>
    automationRow(target.name, target.url,
      '<span class="chip">' + esc(TARGET_TYPES[target.kind] || target.kind) + '</span>',
      automationButton('test-target', target.id, 'Test') + automationButton('delete-target', target.id, 'Delete', 'btn-quiet btn-danger')),
    empty(ICONS.link, 'No targets', 'Add a webhook to receive events or run a routine.'));

  $('deliveries-list').innerHTML = automationList(deliveries, (delivery) => {
    const ok = delivery.status === 'delivered';
    return automationRow(delivery.kind, delivery.error_message || targetMap.get(delivery.destination_id) || delivery.destination_id,
      '<span class="chip ' + (ok ? 'ok' : 'danger') + '">' + esc(delivery.status) + (delivery.http_status ? ' ' + esc(delivery.http_status) : '') + '</span>',
      '<span class="item-time">' + esc(formatDateShort(delivery.created_at)) + '</span>',
      '<span class="log-dot ' + (ok ? 'ok' : 'bad') + '" aria-hidden="true"></span>');
  }, empty(ICONS.check, 'No deliveries', 'Recent webhook and trigger deliveries appear here.'), 'log');
}

function renderRuleChatOptions() {
  $('rul-chat-options').innerHTML = state.chats
    .filter((c) => c.policy !== 'ignored' || c.id === state.approvalsChatId)
    .map((c) => '<label class="opt"><input type="checkbox" name="rule-chat" value="' + esc(c.id) + '" /><span>' + esc(c.display_name) + '</span></label>')
    .join('') || '<p class="hint">Enable a chat in Chats to select it here.</p>';
  $('rul-chat-options').insertAdjacentHTML('beforeend', '<p id="rul-no-matches" class="hint" hidden>No matching chats.</p>');
  $('rul-chats-summary').textContent = 'All enabled chats';
}

function filterRuleChats() {
  const query = $('rul-chat-search').value.trim().toLowerCase();
  const options = Array.from($('rul-chat-options').querySelectorAll('label'));
  const visible = options.filter((option) => {
    option.hidden = !option.textContent.toLowerCase().includes(query);
    return !option.hidden;
  });
  $('rul-no-matches').hidden = !options.length || Boolean(visible.length);
}

function syncRuleMatchField() {
  const kind = $('rul-match-type').value;
  const copy = { prefix: ['Prefix', '!agent'], keywords: ['Keywords', 'alert, follow-up'], regex: ['Regular expression', 'example.*'] };
  const labels = copy[kind];
  const field = $('rul-match-val');
  $('rul-match-field').hidden = !labels;
  field.disabled = !labels;
  field.required = Boolean(labels);
  if (labels) {
    $('rul-match-label').textContent = labels[0];
    field.placeholder = labels[1];
  }
}

function renderRuleTargetOptions() {
  const sel = $('rul-target');
  const previous = sel.value;
  sel.innerHTML = state.automation.targets
    .map((t) => '<option value="' + esc(t.id) + '">' + esc(t.name) + ' (' + esc(TARGET_TYPES[t.kind] || t.kind) + ')</option>')
    .join('');
  if (state.automation.targets.some((t) => t.id === previous)) sel.value = previous;
}

function renderApprovalsSelect() {
  const sel = $('approvals-select');
  if (!sel) return;
  const opts = ['<option value="">Disabled (approve only in web or agent UI)</option>'];
  for (const c of state.chats) {
    if (c.chat_type === 'group' || c.chat_type === 'self') {
      opts.push('<option value="' + esc(c.id) + '"' + (c.id === state.approvalsChatId ? ' selected' : '') + '>' + esc(c.display_name) + '</option>');
    }
  }
  sel.innerHTML = opts.join('');
}

function setHistoryImportStatus(message) {
  const status = $('hist-import-status');
  status.textContent = message;
  status.hidden = !message;
}

function setHistoryProgress(active, percent = null) {
  const bar = $('hist-progress');
  bar.hidden = !active;
  bar.classList.toggle('indeterminate', active && percent === null);
  if (percent === null) bar.removeAttribute('aria-valuenow');
  else bar.setAttribute('aria-valuenow', String(percent));
  $('hist-progress-fill').style.width = percent === null ? '' : percent + '%';
}

function showHistoryResult(summary, failed = false) {
  setHistoryProgress(false);
  setHistoryImportStatus('');
  const box = $('hist-result');
  box.hidden = !summary.length;
  box.classList.toggle('err', failed);
  box.replaceChildren(...summary.map((message) => {
    const item = document.createElement('span');
    if (!failed) item.className = 'chip ok';
    item.textContent = message;
    return item;
  }));
}

async function uploadHistoryArchive(file) {
  const started = await api('/admin/api/history/archive', {
    method: 'POST',
    body: JSON.stringify({ size: file.size }),
  });
  const url = '/admin/api/history/archive/' + encodeURIComponent(started.id);
  let offset = 0;
  while (offset < file.size) {
    const percent = Math.floor(100 * offset / file.size);
    setHistoryProgress(true, percent);
    setHistoryImportStatus('Uploading ZIP ' + percent + '%');
    const blob = file.slice(offset, offset + started.chunkBytes);
    let response;
    const upload = () => api(url + '?offset=' + offset, {
      method: 'PUT',
      body: blob,
      headers: { 'content-type': 'application/octet-stream' },
    });
    try {
      response = await upload();
    } catch (error) {
      if (!(error instanceof TypeError)) throw error;
      response = await upload();
    }
    if (response.received <= offset) throw new Error('The ZIP upload stalled.');
    offset = response.received;
  }

  setHistoryProgress(true);
  setHistoryImportStatus('Reading Signal export…');
  let job = await api(url + '/finish', { method: 'POST' });
  while (job.status === 'importing') {
    const processed = (job.result?.messages || 0) + (job.result?.duplicates || 0);
    setHistoryImportStatus(processed ? 'Importing ZIP · ' + processed + ' messages processed' : 'Reading Signal export…');
    await new Promise(resolve => setTimeout(resolve, 1200));
    job = await api(url);
  }
  if (job.status !== 'complete') throw new Error(job.error || 'The archive could not be imported.');
  const result = job.result;
  const summary = [
    result.messages + ' messages imported',
    result.attachments + ' media files added',
  ];
  if (result.duplicates) summary.push(result.duplicates + ' messages already stored');
  if (result.newArchives) summary.push(result.newArchives + ' separate chat archives');
  if (result.unavailableAttachments) summary.push(result.unavailableAttachments + ' unavailable media references');
  if (result.unlinkedFiles) summary.push(result.unlinkedFiles + ' unlinked files');
  if (result.skipped) summary.push(result.skipped + ' unsupported items skipped');
  showHistoryResult(summary);
}

function renderHistoryChatSelect() {
  const sel = $('hist-chat-select');
  if (!sel) return;
  const previous = sel.value;
  const opts = ['<option value="">Auto-detect chat per message</option>'];
  for (const c of state.chats) {
    opts.push('<option value="' + esc(c.id) + '">' + esc(c.display_name) + '</option>');
  }
  sel.innerHTML = opts.join('');
  if (state.chats.some((chat) => chat.id === previous)) sel.value = previous;
}

function renderConnectGuide() {
  const g = state.guideTab;

  const body = $('connect-guide-body');
  if (!body) return;
  if (g === 'chatgpt') {
    body.innerHTML = '<ol class="steps guide-body">' +
      '<li>Open ChatGPT Settings and turn <strong>Developer Mode</strong> on if needed, then go to <strong>Apps</strong> and add a custom MCP server.</li>' +
      '<li>Paste the MCP server URL above with <strong>OAuth</strong> authentication and sign in with your Hub password.</li>' +
      '<li>Create a <strong>ChatGPT Dot</strong> and ask it to subscribe to Signal messages and Approvals events.</li>' +
    '</ol>';
  } else if (g === 'claude') {
    body.innerHTML = '<ol class="steps guide-body">' +
      '<li>In claude.ai, open <strong>Settings &gt; Connectors</strong> and add a custom connector pointing to the MCP URL above.</li>' +
      '<li>Complete the OAuth sign-in screen with your Hub password.</li>' +
      '<li>For proactive wake-ups, add a trigger in <strong>Claude Cloud Routines</strong> and save its <code>/fire</code> webhook under Automations.</li>' +
    '</ol>';
  } else {
    body.innerHTML = '<ol class="steps guide-body">' +
      '<li>Point <strong>Claude Code</strong>, <strong>Cursor</strong>, <strong>Codex</strong>, <strong>T3 Code</strong>, or any Streamable HTTP MCP client at the URL above with <code>Authorization: Bearer &lt;LOCAL_MCP_API_KEY&gt;</code> (or OAuth 2.1).</li>' +
      '<li>Pair with signed outbound webhook rules under <strong>Automations</strong> to wake coding tasks when Signal messages arrive.</li>' +
    '</ol>';
  }
}

/* Modals */
function openModal(id) {
  if (state.activeModal) closeModals();
  const modal = $(id);
  state.activeModal = modal;
  state.modalGeneration++;
  state.modalTrigger = document.activeElement;
  modal.inert = false;
  modal.classList.add('open');
  updateOverlayState();
  const initialFocus = modal.querySelector('[data-action="confirm-cancel"], input:not([type="hidden"])') ||
    modal.querySelector('[data-action="close-modal"]');
  initialFocus.focus({ preventScroll: true });
}

function closeModals(confirmed = false) {
  const modal = state.activeModal;
  if (!modal) return;
  state.activeModal = null;
  modal.classList.remove('open');
  modal.inert = true;
  if (modal.id === 'modal-qr') {
    state.activeLink = null;
    clearTimeout(state.linkPollTimer);
  }
  updateOverlayState();
  restoreFocus(state.modalTrigger);
  state.modalTrigger = null;
  const resolveConfirm = state.confirmAction;
  state.confirmAction = null;
  resolveConfirm?.(confirmed);
}

function confirmAction(title, message, label, destructive = true) {
  $('modal-confirm-title').textContent = title;
  $('confirm-text').textContent = message;
  const button = $('confirm-ok');
  button.textContent = label;
  button.classList.toggle('btn-primary', !destructive);
  button.classList.toggle('btn-danger', destructive);
  openModal('modal-confirm');
  return new Promise((resolve) => { state.confirmAction = resolve; });
}

async function startQrLink() {
  openModal('modal-qr');
  const link = {};
  state.activeLink = link;
  const stage = $('qr-stage');
  stage.innerHTML = '<div class="qr-frame skel" aria-hidden="true"></div><p class="qr-steps" role="status">Generating QR code…</p>';
  try {
    const data = await api('/admin/api/link/start', { method: 'POST' });
    if (state.activeLink !== link) return;
    stage.innerHTML = '<div class="qr-frame" role="img" aria-label="Signal device link QR code">' + data.svg + '</div>' +
      '<p class="qr-steps" id="qr-status" role="status">In Signal on your phone, open <strong>Settings › Linked Devices</strong> and scan this code.</p>';
    const poll = async () => {
      try {
        const st = await api('/admin/api/link/status/' + encodeURIComponent(data.linkId));
        if (state.activeLink !== link) return;
        if (st.status === 'linked') {
          $('qr-status').textContent = 'Linked as ' + st.account;
          closeModals();
          toast('Signal linked as ' + st.account);
          await refreshAll();
          return;
        }
        if (st.status === 'error') {
          $('qr-status').classList.add('err-text');
          $('qr-status').textContent = st.error || 'Link failed. Close this window and try again.';
          return;
        }
      } catch (error) {
        if (state.activeLink !== link) return;
        $('qr-status').textContent = error.message;
        return;
      }
      state.linkPollTimer = setTimeout(poll, 2000);
    };
    state.linkPollTimer = setTimeout(poll, 2000);
  } catch (err) {
    if (state.activeLink === link) stage.innerHTML = '<p class="err-text" role="status">' + esc(err.message) + '</p>';
  }
}

async function syncDirectory(requestPhoneSync) {
  if (state.directorySyncing) return;
  state.directorySyncing = true;
  try {
    toast(requestPhoneSync ? 'Requesting sync from phone...' : 'Syncing from Signal...');
    const res = await api('/admin/api/sync', {
      method: 'POST',
      body: JSON.stringify({ requestPhoneSync: Boolean(requestPhoneSync) }),
    });
    toast('Synced ' + res.groupsCount + ' groups and ' + res.contactsCount + ' contacts');
    await refreshAll();
  } catch (err) {
    toast(err.message);
  } finally {
    state.directorySyncing = false;
  }
}

async function uploadAdminFiles(files) {
  if (!files?.length || state.attachmentsUploading) return;
  state.attachmentsUploading = true;
  const captionEl = $('att-caption');
  const picker = $('att-file');
  const dropzone = $('att-dropzone');
  const browse = dropzone.querySelector('[data-action="choose-file"]');
  const caption = captionEl.value.trim();
  browse.disabled = true;
  captionEl.disabled = true;
  dropzone.setAttribute('aria-busy', 'true');
  try {
    let uploaded = 0;
    for (const file of Array.from(files)) {
      const body = new FormData();
      body.append('file', file);
      if (caption) body.append('caption', caption);
      try {
        const res = await fetch('/admin/api/attachments/upload', { method: 'POST', body });
        if (res.status === 401) {
          location.href = '/admin/login';
          return;
        }
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || ('HTTP ' + res.status));
        uploaded++;
      } catch (err) {
        toast(file.name + ': ' + err.message);
      }
    }
    if (uploaded) {
      if (uploaded === files.length) toast(uploaded === 1 ? 'File uploaded' : uploaded + ' files uploaded');
      captionEl.value = '';
      await loadAttachments();
    }
  } catch (err) {
    toast(err.message);
  } finally {
    picker.value = '';
    browse.disabled = false;
    captionEl.disabled = false;
    dropzone.removeAttribute('aria-busy');
    state.attachmentsUploading = false;
  }
}

/* Global Event Delegation */
document.addEventListener('click', async (e) => {
  const navBtn = e.target.closest('[data-tab]');
  if (navBtn) {
    setTab(navBtn.dataset.tab, true);
    return;
  }

  const chatFilt = e.target.closest('[data-chat-filter]');
  if (chatFilt) {
    state.chatFilter = chatFilt.dataset.chatFilter;
    markSelection('[data-chat-filter]', chatFilt);
    renderChats();
    return;
  }

  const pplFilt = e.target.closest('[data-people-filter]');
  if (pplFilt) {
    state.peopleFilter = pplFilt.dataset.peopleFilter;
    markSelection('[data-people-filter]', pplFilt);
    renderPeople();
    return;
  }

  const autoTab = e.target.closest('[data-auto-tab]');
  if (autoTab) {
    setAutomationTab(autoTab.dataset.autoTab);
    return;
  }

  const inboxTab = e.target.closest('[data-inbox-tab]');
  if (inboxTab) {
    if (inboxTab.dataset.inboxTab === 'drafts') state.files.attachTargetDraftId = null;
    setInboxTab(inboxTab.dataset.inboxTab);
    return;
  }

  const filesScope = e.target.closest('[data-files-scope]');
  if (filesScope) {
    state.files.scope = filesScope.dataset.filesScope;
    markSelection('[data-files-scope]', filesScope);
    loadFilesPage(true);
    return;
  }

  const filesView = e.target.closest('[data-files-view]');
  if (filesView) {
    state.files.view = filesView.dataset.filesView;
    try { localStorage.setItem('sah_files_view', state.files.view); } catch {}
    markSelection('[data-files-view]', filesView);
    renderFilesBrowser();
    return;
  }

  const guideTab = e.target.closest('[data-guide]');
  if (guideTab) {
    state.guideTab = guideTab.dataset.guide;
    markSelection('[data-guide]', guideTab);
    renderConnectGuide();
    return;
  }

  const starLink = e.target.closest('[data-action="star-repo"]');
  if (starLink) {
    hideStarPrompt('starred');
    toast('Thanks for supporting Signal Agent Hub!');
    return;
  }

  if (e.target.closest('select, a, input, textarea')) return;

  const actEl = e.target.closest('[data-action]');
  if (!actEl || actEl.dataset.busy) return;
  const action = actEl.dataset.action;

  actEl.dataset.busy = 'true';
  try {
    if (action === 'set-theme') {
      setTheme(actEl.dataset.themeValue);
    } else if (action === 'cycle-theme') {
      const modes = ['system', 'light', 'dark'];
      setTheme(modes[(modes.indexOf(theme) + 1) % modes.length]);
    } else if (action === 'dismiss-star') {
      hideStarPrompt('dismissed');
    } else if (action === 'choose-file') {
      $('att-file').click();
    } else if (action === 'copy-mcp-url') {
      await copyText(MCP_URL, 'Copied MCP URL');
    } else if (action === 'copy-text') {
      await copyText(actEl.dataset.val || '', 'Copied ID');
    } else if (action === 'open-drawer') {
      await openDrawer(actEl.dataset.type, actEl.dataset.id, true);
    } else if (action === 'drawer-back') {
      const prev = state.drawerStack.pop();
      if (prev) await openDrawer(prev.kind, prev.id, false);
    } else if (action === 'close-drawer') {
      closeDrawer();
    } else if (action === 'open-qr') {
      await startQrLink();
    } else if (action === 'open-target-modal') {
      $('form-target').reset();
      $('form-target').querySelector('.adv').open = false;
      openModal('modal-target');
    } else if (action === 'open-rule-modal') {
      if (!state.automation.targets.length) {
        toast('Add a webhook target first');
        return;
      }
      $('form-rule').reset();
      $('rul-picker').open = false;
      renderRuleChatOptions();
      syncRuleMatchField();
      openModal('modal-rule');
    } else if (action === 'confirm-ok') {
      closeModals(true);
    } else if (action === 'close-modal' || action === 'confirm-cancel') {
      closeModals();
    } else if (action === 'sync-now') {
      await syncDirectory(false);
    } else if (action === 'sync-phone') {
      await syncDirectory(true);
    } else if (action === 'refresh-inbox') {
      await Promise.all([loadDrafts(), loadAttachments(), loadStatus()]);
      toast('Refreshed');
    } else if (action === 'open-files-library') {
      await openFilesLibrary({ focusSearch: true });
    } else if (action === 'open-chat-files') {
      const chatId = actEl.dataset.id;
      closeDrawer();
      await openFilesLibrary({ chatId, scope: 'all' });
    } else if (action === 'pick-draft-att') {
      await openFilesLibrary({ attachDraftId: actEl.dataset.id, focusSearch: true });
    } else if (action === 'cancel-attach-mode') {
      state.files.attachTargetDraftId = null;
      renderFilesBrowser();
    } else if (action === 'toggle-files-select') {
      state.files.selectMode = !state.files.selectMode;
      if (!state.files.selectMode) state.files.selected.clear();
      renderFilesBrowser();
    } else if (action === 'toggle-file-sel') {
      const id = actEl.dataset.id;
      if (state.files.selected.has(id)) state.files.selected.delete(id);
      else state.files.selected.add(id);
      if (state.files.selected.size && !state.files.selectMode) state.files.selectMode = true;
      renderFilesBrowser();
    } else if (action === 'select-loaded-files') {
      for (const item of state.files.items) state.files.selected.add(item.id);
      state.files.selectMode = true;
      renderFilesBrowser();
    } else if (action === 'clear-file-sel') {
      state.files.selected.clear();
      renderFilesBrowser();
    } else if (action === 'load-more-files') {
      await loadFilesPage(false);
    } else if (action === 'clear-files-filters') {
      state.files.query = '';
      state.files.scope = 'all';
      state.files.kind = 'all';
      state.files.chatId = '';
      syncFileFilterControls();
      await loadFilesPage(true);
    } else if (action === 'file-click') {
      const id = actEl.dataset.id;
      if (state.files.attachTargetDraftId) {
        const draftId = state.files.attachTargetDraftId;
        await api('/admin/api/drafts/' + encodeURIComponent(draftId), {
          method: 'PATCH',
          body: JSON.stringify({ add_attachment_ids: [id] }),
        });
        state.files.attachTargetDraftId = null;
        setInboxTab('drafts');
        await loadDrafts();
        toast('Attached to draft');
      } else if (state.files.selectMode) {
        if (state.files.selected.has(id)) state.files.selected.delete(id);
        else state.files.selected.add(id);
        renderFilesBrowser();
      } else {
        await openDrawer('file', id, true);
      }
    } else if (action === 'attach-file-to-draft') {
      const fileId = actEl.dataset.id;
      const draftId = $('drawer-file-draft')?.value;
      if (!draftId) return;
      await api('/admin/api/drafts/' + encodeURIComponent(draftId), {
        method: 'PATCH',
        body: JSON.stringify({ add_attachment_ids: [fileId] }),
      });
      toast('Attached to draft');
      await loadDrafts();
    } else if (action === 'bulk-delete-files') {
      const ids = Array.from(state.files.selected);
      if (!ids.length) return;
      if (!await confirmAction('Delete ' + ids.length + (ids.length === 1 ? ' file?' : ' files?'), 'Selected files will be permanently removed from the Hub.', 'Delete')) return;
      const res = await api('/admin/api/attachments/bulk-delete', {
        method: 'POST',
        body: JSON.stringify({ ids }),
      });
      state.files.selected.clear();
      state.files.selectMode = false;
      const skippedCount = Array.isArray(res.skipped) ? res.skipped.length : 0;
      toast(skippedCount ? ('Deleted ' + res.deletedCount + '; skipped ' + skippedCount + ' in active drafts') : ('Deleted ' + res.deletedCount + ' file(s)'));
      await Promise.all([loadAttachments(), loadDrafts()]);
    } else if (action === 'refresh-automation') {
      await loadAutomation();
      toast('Refreshed');
    } else if (action === 'save-approvals') {
      const res = await api('/admin/api/settings/approvals-chat', {
        method: 'POST',
        body: JSON.stringify({ chatId: $('approvals-select').value || null }),
      });
      toast(res.guide && res.guide.sent ? (res.guide.pinned ? 'Saved and pinned usage guide' : 'Saved and sent usage guide') : 'Approvals chat saved');
      await Promise.all([loadStatus(), loadChats()]);
    } else if (action === 'send-guide') {
      const res = await api('/admin/api/approvals/guide', { method: 'POST' });
      toast(res.guide && res.guide.pinned ? 'Usage guide sent and pinned' : 'Usage guide sent');
    } else if (action === 'bulk-archive') {
      if (!await confirmAction('Archive ignored chats?', 'Ignored chats will switch to Read only. The Hub will save future messages from those chats.', 'Archive', false)) return;
      const res = await api('/admin/api/chats/bulk-policy', {
        method: 'POST',
        body: JSON.stringify({ fromPolicy: 'ignored', toPolicy: 'read_only' }),
      });
      toast('Updated ' + res.updatedCount + ' chat(s)');
      await Promise.all([loadChats(), loadStatus()]);
    } else if (action === 'send-draft') {
      const id = actEl.dataset.id;
      const body = $('draft-body-' + id).value;
      await api('/admin/api/drafts/' + encodeURIComponent(id), {
        method: 'PATCH',
        body: JSON.stringify({ body }),
      });
      state.draftEdits.delete(id);
      try {
        await api('/admin/api/drafts/' + encodeURIComponent(id) + '/send', { method: 'POST' });
      } finally {
        await Promise.all([loadDrafts(), loadStatus()]);
      }
      toast('Draft sent');
    } else if (action === 'save-draft') {
      const id = actEl.dataset.id;
      const body = $('draft-body-' + id).value;
      await api('/admin/api/drafts/' + encodeURIComponent(id), {
        method: 'PATCH',
        body: JSON.stringify({ body }),
      });
      if (state.draftEdits.get(id) === body) state.draftEdits.delete(id);
      toast('Draft saved');
      await loadDrafts();
    } else if (action === 'discard-draft') {
      if (!await confirmAction('Discard draft?', 'This draft will move to history.', 'Discard')) return;
      await api('/admin/api/drafts/' + encodeURIComponent(actEl.dataset.id) + '/discard', { method: 'POST' });
      toast('Draft discarded');
      await Promise.all([loadDrafts(), loadStatus()]);
    } else if (action === 'add-draft-att') {
      const draftId = actEl.dataset.id;
      const sel = $('draft-att-add-' + draftId);
      if (!sel || !sel.value) return;
      await api('/admin/api/drafts/' + encodeURIComponent(draftId), {
        method: 'PATCH',
        body: JSON.stringify({ add_attachment_ids: [sel.value] }),
      });
      toast('Attached to draft');
      await loadDrafts();
    } else if (action === 'remove-draft-att') {
      await api('/admin/api/drafts/' + encodeURIComponent(actEl.dataset.draft), {
        method: 'PATCH',
        body: JSON.stringify({ remove_attachment_ids: [actEl.dataset.att] }),
      });
      toast('Attachment removed');
      await loadDrafts();
    } else if (action === 'delete-att') {
      const delId = actEl.dataset.id;
      if (!await confirmAction('Delete file?', 'This removes the file from the Hub.', 'Delete')) return;
      await api('/admin/api/attachments/' + encodeURIComponent(delId), { method: 'DELETE' });
      state.fileIndex.delete(delId);
      state.files.selected.delete(delId);
      if (state.currentDrawerEntity?.kind === 'file' && state.currentDrawerEntity.id === delId) {
        closeDrawer();
      }
      toast('File deleted');
      await Promise.all([loadAttachments(), loadDrafts()]);
    } else if (action === 'save-context') {
      const splitCsv = (v) => v.split(',').map((s) => s.trim()).filter(Boolean);
      await api('/admin/api/context', {
        method: 'PUT',
        body: JSON.stringify({
          entity_type: actEl.dataset.type,
          entity_id: actEl.dataset.id,
          relationship: $('ctx-rel').value.trim() || null,
          aliases: splitCsv($('ctx-aliases').value),
          preferred_language: $('ctx-lang').value.trim() || null,
          tone: $('ctx-tone').value.trim() || null,
          tags: splitCsv($('ctx-tags').value),
          notes: $('ctx-notes').value.trim() || null,
        }),
      });
      toast('Notes saved');
      await Promise.all([loadChats(), loadContacts()]);
    } else if (action === 'test-target') {
      const res = await api('/admin/api/targets/' + encodeURIComponent(actEl.dataset.id) + '/test', { method: 'POST' });
      toast(res.ok ? 'Webhook responded HTTP ' + res.httpStatus : 'Test failed: ' + res.errorMessage);
      await loadAutomation();
    } else if (action === 'delete-target') {
      if (!await confirmAction('Delete webhook target?', 'Rules using this target will stop delivering.', 'Delete')) return;
      await api('/admin/api/targets/' + encodeURIComponent(actEl.dataset.id), { method: 'DELETE' });
      toast('Target removed');
      await Promise.all([loadAutomation(), loadStatus()]);
    } else if (action === 'toggle-rule') {
      const enabled = actEl.dataset.enable === '1';
      await api('/admin/api/rules/' + encodeURIComponent(actEl.dataset.id), {
        method: 'PATCH',
        body: JSON.stringify({ enabled }),
      });
      toast(enabled ? 'Rule resumed' : 'Rule paused');
      await Promise.all([loadAutomation(), loadStatus()]);
    } else if (action === 'delete-rule') {
      if (!await confirmAction('Delete rule?', 'This rule will stop sending events to its target.', 'Delete')) return;
      await api('/admin/api/rules/' + encodeURIComponent(actEl.dataset.id), { method: 'DELETE' });
      toast('Rule removed');
      await Promise.all([loadAutomation(), loadStatus()]);
    } else if (action === 'delete-sub') {
      if (!await confirmAction('Remove subscription?', 'The client will stop receiving events through this subscription.', 'Remove')) return;
      await api('/admin/api/subscriptions/' + encodeURIComponent(actEl.dataset.id), { method: 'DELETE' });
      toast('Subscription removed');
      await Promise.all([loadAutomation(), loadStatus()]);
    } else if (action === 'import-history') {
      const fileIn = $('hist-file');
      const file = fileIn.files?.[0];
      showHistoryResult([]);
      if (!file) {
        showHistoryResult(['Choose a Signal ZIP, JSON, or JSONL file first.'], true);
        return;
      }
      actEl.disabled = true;
      fileIn.disabled = true;
      try {
        if (file.name.toLowerCase().endsWith('.zip')) {
          await uploadHistoryArchive(file);
        } else {
          const fd = new FormData();
          fd.append('file', file);
          if ($('hist-chat-select').value) fd.append('chatId', $('hist-chat-select').value);
          fd.append('enableChatPolicy', $('hist-policy').value);
          setHistoryProgress(true);
          setHistoryImportStatus('Importing messages…');
          const res = await fetch('/admin/api/history/import', { method: 'POST', body: fd });
          if (res.status === 401) {
            location.href = '/admin/login';
            return;
          }
          const data = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(data.error || ('HTTP ' + res.status));
          showHistoryResult([data.importedCount + ' messages imported']);
        }
        fileIn.value = '';
        $('hist-legacy-options').hidden = true;
        await Promise.all([loadChats(), loadStatus()]).catch((error) => toast(error.message));
      } catch (error) {
        showHistoryResult([error.message], true);
      } finally {
        actEl.disabled = false;
        fileIn.disabled = false;
      }
    }
  } catch (err) {
    toast(err.message);
  } finally {
    delete actEl.dataset.busy;
    if (!actEl.isConnected && document.activeElement === document.body) {
      const replacement = Array.from(document.querySelectorAll('[data-action="' + action + '"]'))
        .find((button) => button.dataset.id === actEl.dataset.id);
      if (replacement) restoreFocus(replacement);
      else if (state.tab === 'automations') restoreFocus(document.querySelector('[data-auto-tab].active'));
      else if (state.tab === 'inbox') restoreFocus(document.querySelector('[data-action="refresh-inbox"]'));
    }
  }
});

document.addEventListener('change', async (e) => {
  const el = e.target;
  if (el.id === 'hist-file') {
    const file = el.files?.[0];
    $('hist-legacy-options').hidden = !file || file.name.toLowerCase().endsWith('.zip');
    showHistoryResult([]);
    return;
  }
  if (el.dataset && el.dataset.action === 'set-policy') {
    const policy = el.value;
    const previousPolicy = el.dataset.policy;
    const control = el.closest('.policy');
    const originalDrawer = state.currentDrawerEntity;
    control.classList.add('is-busy');
    el.disabled = true;
    try {
      await api('/admin/api/chats/policy', {
        method: 'POST',
        body: JSON.stringify({ chatId: el.dataset.id, policy }),
      });
      el.dataset.policy = policy;
      control.dataset.level = POLICIES.indexOf(policy);
      control.querySelector('.policy-name').textContent = policyLabel(policy);
      toast('Access set to ' + policyLabel(policy));
      await Promise.all([loadChats(), loadContacts(), loadStatus()]);
    } catch (err) {
      el.value = el.dataset.policy || previousPolicy;
      toast(err.message);
    } finally {
      el.disabled = false;
      control.classList.remove('is-busy');
      if (state.currentDrawerEntity === originalDrawer && document.activeElement === document.body) {
        const replacement = Array.from(document.querySelectorAll('#chats-list select')).find((select) => select.dataset.id === el.dataset.id);
        const focus = el.isConnected ? el : replacement || $('chat-search');
        if (!$('app').inert || $('drawer').contains(focus)) focus.focus({ preventScroll: true });
      }
    }
    return;
  }
  if (el.id === 'rul-match-type') syncRuleMatchField();
  else if (el.name === 'rule-chat') {
    const count = document.querySelectorAll('input[name="rule-chat"]:checked').length;
    $('rul-chats-summary').textContent = count ? count + (count === 1 ? ' chat selected' : ' chats selected') : 'All enabled chats';
  } else if (el.id === 'att-file' && el.files?.length) {
    await uploadAdminFiles(el.files);
  } else if (el.id === 'files-kind') {
    state.files.kind = el.value || 'all';
    await loadFilesPage(true);
  } else if (el.id === 'files-chat') {
    state.files.chatId = el.value || '';
    await loadFilesPage(true);
  } else if (el.id === 'files-sort') {
    state.files.sort = el.value || 'newest';
    await loadFilesPage(true);
  }
});

document.addEventListener('input', (e) => {
  const el = e.target;
  if (el.dataset.draftBody) state.draftEdits.set(el.dataset.draftBody, el.value);
  else if (el.id === 'chat-search') scheduleChatSearch();
  else if (el.id === 'files-search') scheduleFilesSearch();
  else if (el.id === 'contact-search') renderPeople();
  else if (el.id === 'rul-chat-search') filterRuleChats();
  else if (el.id === 'drawer-roster-search') {
    state.drawerRosterFilter = el.value || '';
    renderDrawerRoster();
  }
});

document.addEventListener('submit', async (e) => {
  const form = e.target;
  if (form.id !== 'form-target' && form.id !== 'form-rule') return;
  e.preventDefault();
  if (form.getAttribute('aria-busy') === 'true') return;
  const generation = state.modalGeneration;
  const button = form.querySelector('button[type="submit"]');
  form.setAttribute('aria-busy', 'true');
  button.disabled = true;
  try {
    if (form.id === 'form-target') {
      await api('/admin/api/targets', {
        method: 'POST',
        body: JSON.stringify({
          name: $('tgt-name').value.trim(),
          kind: $('tgt-kind').value,
          url: $('tgt-url').value.trim(),
          secret: $('tgt-secret').value || null,
          header_name: $('tgt-header').value.trim() || null,
          signature_prefix: $('tgt-prefix').value || null,
        }),
      });
      if (state.modalGeneration === generation && state.activeModal) {
        $('tgt-secret').value = '';
        setAutomationTab('targets');
        closeModals();
      }
      toast('Target saved');
      await loadAutomation();
    } else {
      const chats = Array.from(form.querySelectorAll('input[name="rule-chat"]:checked'), (input) => input.value);
      await api('/admin/api/rules', {
        method: 'POST',
        body: JSON.stringify({
          name: $('rul-name').value.trim(),
          target_id: $('rul-target').value,
          chat_ids: chats.length ? chats : null,
          direction: $('rul-dir').value,
          match_type: $('rul-match-type').value,
          match_value: $('rul-match-val').disabled ? null : $('rul-match-val').value.trim(),
          coalesce_seconds: Number($('rul-coalesce').value || 15),
          cooldown_seconds: Number($('rul-cooldown').value || 0),
          extra_instructions: $('rul-instructions').value.trim() || null,
        }),
      });
      if (state.modalGeneration === generation && state.activeModal) {
        setAutomationTab('rules');
        closeModals();
      }
      toast('Rule created');
      await Promise.all([loadAutomation(), loadStatus()]);
    }
  } catch (err) {
    toast(err.message);
  } finally {
    form.removeAttribute('aria-busy');
    button.disabled = false;
  }
});

document.addEventListener('keydown', (e) => {
  const dialog = state.activeModal || (state.currentDrawerEntity ? $('drawer') : null);
  if (!dialog) {
    if (e.key === 'Escape' && (state.files.selectMode || state.files.attachTargetDraftId)) {
      e.preventDefault();
      state.files.selectMode = false;
      state.files.selected.clear();
      state.files.attachTargetDraftId = null;
      renderFilesBrowser();
      return;
    }
    if (e.key !== '/' || e.altKey || e.ctrlKey || e.metaKey || e.defaultPrevented || e.isComposing ||
        e.target.closest('input, textarea, select, [contenteditable]')) return;
    const search = state.tab === 'chats'
      ? $('chat-search')
      : state.tab === 'people'
        ? $('contact-search')
        : (state.tab === 'inbox' && state.inboxTab === 'files')
          ? $('files-search')
          : null;
    if (search) {
      e.preventDefault();
      search.focus();
    }
    return;
  }
  if (e.key === 'Escape') {
    e.preventDefault();
    if (state.activeModal) closeModals();
    else closeDrawer();
  } else if (e.key === 'Tab') {
    const controls = Array.from(dialog.querySelectorAll('button, a[href], input, select, textarea, summary'))
      .filter((el) => !el.disabled && el.tabIndex >= 0 && el.getClientRects().length);
    const first = controls[0];
    const last = controls[controls.length - 1];
    if (!dialog.contains(document.activeElement) || document.activeElement === (e.shiftKey ? first : last)) {
      e.preventDefault();
      (e.shiftKey ? last : first)?.focus();
    }
  }
});

function initStaticListeners() {
  applyTheme(theme);
  const markScrolled = () => $('topbar').classList.toggle('scrolled', window.scrollY > 0);
  window.addEventListener('scroll', markScrolled, { passive: true });
  markScrolled();
  document.addEventListener('error', (e) => {
    const img = e.target;
    if (img && img.tagName === 'IMG' && img.hasAttribute('data-file-fallback')) {
      img.closest('.thumb, .att, .file-tile, .file-stage')?.classList.add('is-broken');
    }
  }, true);
  ['att-dropzone', 'inbox-panel-files'].forEach((dzId) => {
    const dz = $(dzId);
    if (!dz) return;
    dz.addEventListener('dragover', (e) => { e.preventDefault(); dz.classList.add('over'); });
    dz.addEventListener('dragleave', (e) => {
      if (!dz.contains(e.relatedTarget)) dz.classList.remove('over');
    });
    dz.addEventListener('drop', async (e) => {
      e.preventDefault();
      dz.classList.remove('over');
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) {
        await uploadAdminFiles(e.dataTransfer.files);
      }
    });
  });
  document.querySelectorAll('.modal').forEach((m) => {
    m.addEventListener('click', (e) => { if (e.target === m) closeModals(); });
  });
  refreshAll().catch((err) => toast('Could not load the Hub. ' + err.message));
}
document.addEventListener('DOMContentLoaded', initStaticListeners, { once: true });

async function refreshAll() {
  renderConnectGuide();
  await Promise.all([loadStatus(), loadChats(), loadContacts(), loadDrafts(), loadAttachments(), loadAutomation()]);
}
})();
`;
}
