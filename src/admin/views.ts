import { buildDashboardScript } from "./client-script.js";
import { ICONS } from "./icons.js";
import {
  AUTH_STYLES,
  DASHBOARD_STYLES,
  SHARED_FONTS_HTML,
  SIGNAL_HUB_LOGO_SVG,
} from "./styles.js";

const REPO_URL = "https://github.com/ToTt0G/signal-agent-mcp";

export function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const AUTH_THEME_SCRIPT = `<script>
(function () {
  let theme;
  try { theme = localStorage.getItem('sah_theme'); } catch {}
  const system = window.matchMedia('(prefers-color-scheme: dark)');
  if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme;
  function updateColor() {
    const dark = theme === 'dark' || (theme !== 'light' && system.matches);
    document.querySelector('[data-role="theme-color"]').content = dark ? '#0E1221' : '#F1F3F8';
  }
  updateColor();
  system.addEventListener('change', updateColor);
})();
</script>`;

function authHead(title: string): string {
  return `<meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
  <meta name="color-scheme" content="light dark" />
  <meta name="theme-color" content="#F1F3F8" data-role="theme-color" />
  <meta name="robots" content="noindex" />
  <title>${title}</title>
  ${SHARED_FONTS_HTML}
  <style>${AUTH_STYLES}</style>
  ${AUTH_THEME_SCRIPT}`;
}

const BRAND_HTML = `<div class="auth-brand">${SIGNAL_HUB_LOGO_SVG}<span>Signal Agent Hub</span></div>`;

export function renderLoginPage(error?: string, opts: { setupRequired?: boolean } = {}): string {
  const notice = opts.setupRequired
    ? `<div class="notice notice-setup" role="alert">${ICONS.alert}<div><strong>Setup required</strong>${escapeHtml(error ?? "ADMIN_PASSWORD is not set.")}</div></div>`
    : error
      ? `<div class="notice notice-error" role="alert">${ICONS.alert}<div>${escapeHtml(error)}</div></div>`
      : "";
  return `<!doctype html>
<html lang="en">
<head>
  ${authHead("Sign in · Signal Agent Hub")}
</head>
<body>
  <main class="auth">
    ${BRAND_HTML}
    <div class="auth-card">
      <h1>Sign in</h1>
      <p class="auth-sub">${opts.setupRequired ? "Set an admin password to finish setup." : "Enter your admin password."}</p>
      ${notice}
      ${
        opts.setupRequired
          ? ""
          : `<form method="post" action="/admin/login">
        <label class="label" for="password">Password</label>
        <input class="field" id="password" name="password" type="password" autocomplete="current-password" required autofocus />
        <div style="margin-top:18px"><button class="btn btn-primary" type="submit">Sign in</button></div>
      </form>`
      }
    </div>
  </main>
</body>
</html>`;
}

const SCOPE_COPY: Record<string, string> = {
  "signal:read": "Read chats you allow",
  "signal:draft": "Write drafts for your approval",
  "signal:write": "Send messages in auto-send chats",
  "signal:admin": "Change chat access and automations",
};

export function renderOAuthAuthorizePage(opts: {
  clientName: string;
  clientId: string;
  redirectUri: string;
  scope: string;
  state: string;
  codeChallenge: string;
  codeChallengeMethod: string;
  resource: string;
  csrfToken: string;
  hasAdminSession: boolean;
  error?: string;
}): string {
  const scopes = opts.scope.split(" ").map((s) => s.trim()).filter(Boolean);
  const scopeList = scopes.length
    ? `<ul class="scopes" aria-label="Requested access">${scopes
        .map(
          (s) =>
            `<li><span>${escapeHtml(SCOPE_COPY[s] ?? s)}</span><code>${escapeHtml(s)}</code></li>`
        )
        .join("")}</ul>`
    : "";
  let returnHost = "";
  try {
    returnHost = new URL(opts.redirectUri).host;
  } catch {
    returnHost = "";
  }
  const initial = (opts.clientName.trim()[0] ?? "?").toUpperCase();
  return `<!doctype html>
<html lang="en">
<head>
  ${authHead("Allow access · Signal Agent Hub")}
</head>
<body>
  <main class="auth">
    ${BRAND_HTML}
    <div class="auth-card">
      <h1>Allow access?</h1>
      <p class="auth-sub"><strong>${escapeHtml(opts.clientName)}</strong> wants to connect to your Hub.</p>
      <div class="client">
        <span class="client-mark" aria-hidden="true">${escapeHtml(initial)}</span>
        <div style="min-width:0">
          <div class="client-name">${escapeHtml(opts.clientName)}</div>
          <div class="client-id">${escapeHtml(opts.clientId)}</div>
        </div>
      </div>
      ${scopeList}
      ${opts.error ? `<div class="notice notice-error" role="alert">${ICONS.alert}<div>${escapeHtml(opts.error)}</div></div>` : ""}
      <form method="post" action="/oauth/authorize">
        <input type="hidden" name="client_id" value="${escapeHtml(opts.clientId)}" />
        <input type="hidden" name="redirect_uri" value="${escapeHtml(opts.redirectUri)}" />
        <input type="hidden" name="scope" value="${escapeHtml(opts.scope)}" />
        <input type="hidden" name="state" value="${escapeHtml(opts.state)}" />
        <input type="hidden" name="code_challenge" value="${escapeHtml(opts.codeChallenge)}" />
        <input type="hidden" name="code_challenge_method" value="${escapeHtml(opts.codeChallengeMethod)}" />
        <input type="hidden" name="resource" value="${escapeHtml(opts.resource)}" />
        <input type="hidden" name="csrf_token" value="${escapeHtml(opts.csrfToken)}" />
        ${
          opts.hasAdminSession
            ? `<div class="notice notice-ok">${ICONS.check}<div>Signed in as Hub admin</div></div>`
            : `<label class="label" for="password">Admin password</label>
        <input class="field" id="password" name="password" type="password" autocomplete="current-password" required autofocus />`
        }
        <div class="auth-actions">
          <button class="btn" type="submit" name="decision" value="deny" formnovalidate>Deny</button>
          <button class="btn btn-primary" type="submit" name="decision" value="approve">Allow</button>
        </div>
      </form>
    </div>
    ${returnHost ? `<p class="auth-foot">You'll return to ${escapeHtml(returnHost)}</p>` : ""}
  </main>
</body>
</html>`;
}

const NAV = [
  { tab: "inbox", label: "Inbox", icon: ICONS.inbox },
  { tab: "chats", label: "Chats", icon: ICONS.chats },
  { tab: "people", label: "People", icon: ICONS.people },
  { tab: "automations", label: "Automations", short: "Automate", icon: ICONS.bolt },
  { tab: "settings", label: "Settings", icon: ICONS.gear },
];

function railNav(): string {
  return NAV.map(
    (n, i) =>
      `<button type="button" class="nav-item${i === 0 ? " active" : ""}" data-tab="${n.tab}"${i === 0 ? ' aria-current="page"' : ""} title="${n.label}">${n.icon}<span class="nav-label">${n.label}</span>${n.tab === "inbox" ? '<span class="count" data-role="inbox-badge"></span>' : ""}</button>`
  ).join("\n        ");
}

function tabbarNav(): string {
  return NAV.map(
    (n, i) =>
      `<button type="button" class="tab${i === 0 ? " active" : ""}" data-tab="${n.tab}"${i === 0 ? ' aria-current="page"' : ""} aria-label="${n.label}">${n.icon}<span aria-hidden="true">${n.short ?? n.label}</span>${n.tab === "inbox" ? '<span class="count" data-role="inbox-badge"></span>' : ""}</button>`
  ).join("\n      ");
}

function starNudge(extraClass: string): string {
  return `<div class="star ${extraClass}" data-role="star-nudge" hidden>
      <span class="star-ico">${ICONS.star}</span>
      <div class="star-copy"><a href="${REPO_URL}" target="_blank" rel="noopener noreferrer" data-action="star-repo">Star it on GitHub</a></div>
      <button type="button" class="star-x" data-action="dismiss-star" aria-label="Dismiss">${ICONS.x}</button>
    </div>`;
}

function searchBox(id: string, label: string, placeholder: string): string {
  return `<div class="search">
              ${ICONS.search}
              <input id="${id}" class="field" type="search" aria-label="${label}" placeholder="${placeholder}" autocomplete="off" spellcheck="false" />
              <span class="kbd" aria-hidden="true">/</span>
            </div>`;
}

function segButtons(attr: string, items: Array<[string, string]>, withCounts: boolean): string {
  return items
    .map(
      ([value, label], i) =>
        `<button type="button" class="seg-btn${i === 0 ? " active" : ""}" aria-pressed="${i === 0}" ${attr}="${value}">${label}${withCounts ? `<span class="seg-n" data-n="${value}"></span>` : ""}</button>`
    )
    .join("");
}

function sheet(id: string, title: string, body: string, opts: { narrow?: boolean; formId?: string; foot?: string } = {}): string {
  const inner = `<div class="sheet-body">${body}</div>${opts.foot ? `<div class="sheet-foot">${opts.foot}</div>` : ""}`;
  return `<div id="${id}" class="modal" role="dialog" aria-modal="true" aria-labelledby="${id}-title"${id === "modal-confirm" ? ' aria-describedby="confirm-text"' : ""} inert>
    <div class="sheet${opts.narrow ? " narrow" : ""}">
      <div class="sheet-head">
        <h2 id="${id}-title">${title}</h2>
        <button type="button" class="btn btn-quiet btn-icon" data-action="close-modal" aria-label="Close">${ICONS.x}</button>
      </div>
      ${opts.formId ? `<form id="${opts.formId}">${inner}</form>` : inner}
    </div>
  </div>`;
}

export function renderAdminDashboard(publicUrl: string): string {
  const mcpUrl = `${publicUrl}/mcp`;
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
  <meta name="color-scheme" content="light dark" />
  <meta name="theme-color" content="#F1F3F8" data-role="theme-color" />
  <meta name="apple-mobile-web-app-capable" content="yes" />
  <meta name="apple-mobile-web-app-status-bar-style" content="default" />
  <meta name="robots" content="noindex" />
  <title>Signal Agent Hub</title>
  ${SHARED_FONTS_HTML}
  <style>${DASHBOARD_STYLES}</style>
<script>${buildDashboardScript(mcpUrl, ICONS)}</script>
</head>
<body>
  <div class="app" id="app">
    <aside class="rail">
      <div class="brand">${SIGNAL_HUB_LOGO_SVG}<span class="brand-name">Signal Agent Hub</span></div>
      <nav class="nav" aria-label="Main">
        ${railNav()}
      </nav>
      <div class="rail-spacer"></div>
      ${starNudge("star-rail")}
      <div class="conn" title="Signal connection">
        <span class="dot" data-role="conn-dot" aria-hidden="true"></span>
        <span class="conn-text" data-role="conn-text">Connecting…</span>
      </div>
      <div class="rail-foot">
        <div class="theme-seg" role="group" aria-label="Theme">
          <button type="button" data-action="set-theme" data-theme-value="light" aria-pressed="false" aria-label="Light theme" title="Light">${ICONS.sun}</button>
          <button type="button" data-action="set-theme" data-theme-value="system" aria-pressed="true" aria-label="Match system theme" title="System">${ICONS.monitor}</button>
          <button type="button" data-action="set-theme" data-theme-value="dark" aria-pressed="false" aria-label="Dark theme" title="Dark">${ICONS.moon}</button>
        </div>
        <form method="post" action="/admin/logout">
          <button type="submit" class="btn btn-quiet btn-icon btn-sm" aria-label="Sign out" title="Sign out">${ICONS.logout}</button>
        </form>
      </div>
    </aside>

    <header class="topbar" id="topbar">
      <div class="brand">${SIGNAL_HUB_LOGO_SVG}<span class="brand-name">Signal Agent Hub</span><span class="dot" data-role="conn-dot" role="img" aria-label="Connecting"></span></div>
      <div class="topbar-actions">
        <button type="button" class="btn btn-quiet btn-icon" data-action="cycle-theme" data-role="theme-cycle" aria-label="Theme: system">${ICONS.monitor}</button>
        <form method="post" action="/admin/logout">
          <button type="submit" class="btn btn-quiet btn-icon" aria-label="Sign out">${ICONS.logout}</button>
        </form>
      </div>
    </header>

    <main class="main" id="main">
      <div class="main-inner">

        <section id="view-inbox" class="view active" aria-labelledby="t-inbox">
          <header class="page-head">
            <h1 class="page-title" id="t-inbox">Inbox <span class="page-meta" data-role="inbox-meta"></span></h1>
            <div class="page-actions">
              <button type="button" class="btn btn-icon" data-action="refresh-inbox" aria-label="Refresh" title="Refresh">${ICONS.refresh}</button>
            </div>
          </header>
          <div class="inbox-tabs">
            <div class="seg" role="group" aria-label="Inbox sections">${segButtons(
              "data-inbox-tab",
              [["drafts", "Drafts"], ["files", "Files"]],
              true
            )}</div>
          </div>
          <div data-inbox-panel="drafts">
            <div class="inbox">
              <div>
                <div id="pending-drafts" class="drafts"><div class="skel tall"></div></div>
                <details class="fold">
                  <summary>${ICONS.chevron}<span id="history-drafts-summary">History</span></summary>
                  <div class="fold-body" id="history-drafts-wrap"></div>
                </details>
              </div>
              <aside class="side" aria-labelledby="t-files">
                <h2 class="section-h" id="t-files">Staged files <span class="muted" data-role="files-meta"></span></h2>
                <div class="drop" id="att-dropzone">
                  <div class="drop-ico">${ICONS.upload}</div>
                  <p class="drop-title">Drop files or <button type="button" data-action="choose-file">browse</button></p>
                  <input type="text" id="att-caption" class="field" placeholder="Caption (optional)" aria-label="Caption for uploads" />
                  <input type="file" id="att-file" multiple hidden />
                </div>
                <div id="attachments-list" class="files"></div>
                <div id="files-rail-foot" class="files-rail-foot" hidden></div>
              </aside>
            </div>
          </div>
          <div id="inbox-panel-files" data-inbox-panel="files" hidden>
            <div id="files-attach-banner" class="files-attach-banner" hidden></div>
            <div class="files-head">
              <div class="files-summary" data-role="files-summary"></div>
              <div class="files-head-actions">
                <button type="button" class="btn btn-sm" id="files-select-btn" data-action="toggle-files-select" aria-pressed="false">Select</button>
                <button type="button" class="btn btn-primary btn-sm" data-action="choose-file">${ICONS.upload}Upload</button>
              </div>
            </div>
            <div class="toolbar files-toolbar">
              ${searchBox("files-search", "Search files", "Search filename, caption, chat, ID")}
              <div class="seg" role="group" aria-label="File source">${segButtons(
                "data-files-scope",
                [["all", "All"], ["uploaded", "Uploaded"], ["incoming", "Chat media"]],
                true
              )}</div>
            </div>
            <div class="files-controls">
              <div class="files-selects">
                <select id="files-kind" class="field" aria-label="Filter by file type">
                  <option value="all">All types</option>
                  <option value="image">Photos</option>
                  <option value="video">Videos</option>
                  <option value="audio">Audio</option>
                  <option value="document">Documents</option>
                </select>
                <select id="files-chat" class="field" aria-label="Filter by chat">
                  <option value="">All chats</option>
                </select>
                <select id="files-sort" class="field" aria-label="Sort files">
                  <option value="newest">Newest</option>
                  <option value="oldest">Oldest</option>
                  <option value="largest">Largest</option>
                  <option value="name">Name</option>
                </select>
              </div>
              <div class="seg files-view-toggle" role="group" aria-label="Layout">
                <button type="button" class="seg-btn active" aria-pressed="true" data-files-view="grid" aria-label="Grid view" title="Grid view">${ICONS.grid}</button>
                <button type="button" class="seg-btn" aria-pressed="false" data-files-view="list" aria-label="List view" title="List view">${ICONS.list}</button>
              </div>
            </div>
            <div id="files-active-filters" class="files-active-filters" hidden></div>
            <div id="files-browser" class="files-browser"></div>
            <div id="files-more" class="files-more" hidden></div>
            <div id="files-bulk-bar" class="bulk-bar" role="region" aria-label="Selected files" hidden></div>
          </div>
        </section>

        <section id="view-chats" class="view" aria-labelledby="t-chats">
          <header class="page-head">
            <h1 class="page-title" id="t-chats">Chats <span class="page-meta" data-role="chats-meta"></span></h1>
            <div class="page-actions">
              <button type="button" class="btn" data-action="bulk-archive" title="Save future messages from ignored chats">Archive ignored</button>
              <button type="button" class="btn btn-primary" data-action="sync-now" aria-label="Sync from Signal">${ICONS.sync}<span class="btn-label">Sync</span></button>
            </div>
          </header>
          <div class="toolbar">
            ${searchBox("chat-search", "Search chats", "Search chats, members, notes")}
            <div class="seg" role="group" aria-label="Filter chats">${segButtons(
              "data-chat-filter",
              [["all", "All"], ["groups", "Groups"], ["dms", "DMs"], ["active", "Active"], ["ignored", "Ignored"]],
              true
            )}</div>
          </div>
          <div id="chats-list" class="row-list"><div class="skel"></div><div class="skel"></div><div class="skel"></div></div>
        </section>

        <section id="view-people" class="view" aria-labelledby="t-people">
          <header class="page-head">
            <h1 class="page-title" id="t-people">People <span class="page-meta" data-role="people-meta"></span></h1>
            <div class="page-actions">
              <button type="button" class="btn" data-action="sync-now" aria-label="Sync from Signal">${ICONS.sync}<span class="btn-label">Sync</span></button>
            </div>
          </header>
          <div class="toolbar">
            ${searchBox("contact-search", "Search people", "Search people")}
            <div class="seg" role="group" aria-label="Filter people">${segButtons(
              "data-people-filter",
              [["all", "All"], ["phone", "With phone"], ["groups", "In groups"]],
              true
            )}</div>
          </div>
          <div id="people-list" class="row-list"><div class="skel"></div><div class="skel"></div><div class="skel"></div></div>
        </section>

        <section id="view-automations" class="view" aria-labelledby="t-auto">
          <header class="page-head">
            <h1 class="page-title" id="t-auto">Automations</h1>
            <div class="page-actions">
              <button type="button" class="btn btn-icon" data-action="refresh-automation" aria-label="Refresh" title="Refresh">${ICONS.refresh}</button>
              <button type="button" class="btn" data-action="open-target-modal" aria-label="New target">${ICONS.plus}Target</button>
              <button type="button" class="btn btn-primary" data-action="open-rule-modal" aria-label="New rule">${ICONS.plus}Rule</button>
            </div>
          </header>
          <div class="auto-tabs">
            <div class="seg" role="group" aria-label="Automation sections">${segButtons(
              "data-auto-tab",
              [["subs", "Subscriptions"], ["rules", "Rules"], ["targets", "Targets"], ["activity", "Activity"]],
              true
            )}</div>
          </div>
          <div data-auto-panel="subs"><div id="subs-list"><div class="skel"></div></div></div>
          <div data-auto-panel="rules" hidden><div id="rules-list"></div></div>
          <div data-auto-panel="targets" hidden><div id="targets-list"></div></div>
          <div data-auto-panel="activity" hidden><div id="deliveries-list"></div></div>
        </section>

        <section id="view-settings" class="view" aria-labelledby="t-settings">
          <header class="page-head">
            <h1 class="page-title" id="t-settings">Settings</h1>
          </header>
          <div class="settings">
            <section class="group" aria-labelledby="g-signal">
              <h2 class="group-h" id="g-signal">Signal account</h2>
              <p class="group-d">The Hub runs as a linked device on your Signal account.</p>
              <div class="panel">
                <div class="acct" id="settings-account-summary"><div class="skel" style="height:44px;flex:1;margin:0"></div></div>
                <div class="actions">
                  <button type="button" class="btn btn-primary" data-action="open-qr" data-role="link-btn">${ICONS.link}Link device</button>
                  <button type="button" class="btn" data-action="sync-now">${ICONS.sync}Sync directory</button>
                  <button type="button" class="btn" data-action="sync-phone">${ICONS.phone}Request phone sync</button>
                </div>
              </div>
            </section>

            <section class="group" aria-labelledby="g-approvals">
              <h2 class="group-h" id="g-approvals">Approvals chat</h2>
              <p class="group-d">Review, edit, and approve drafts from a Signal group or Note to Self.</p>
              <div class="panel">
                <div class="inline-form">
                  <select id="approvals-select" class="field" aria-label="Approvals chat"></select>
                  <button type="button" class="btn btn-primary" data-action="save-approvals">Save</button>
                </div>
                <div class="actions">
                  <button type="button" class="btn" data-action="send-guide">Send &amp; pin guide</button>
                </div>
              </div>
            </section>

            <section class="group" aria-labelledby="g-connect">
              <h2 class="group-h" id="g-connect">Connect AI clients</h2>
              <p class="group-d">Add this MCP server URL to your client.</p>
              <div class="panel">
                <div class="urlbar">
                  <code id="mcp-url">${escapeHtml(mcpUrl)}</code>
                  <button type="button" class="btn btn-sm" data-action="copy-mcp-url">Copy</button>
                </div>
                <div class="seg guide-tabs" role="group" aria-label="Client">${segButtons(
                  "data-guide",
                  [["chatgpt", "ChatGPT Dots"], ["claude", "Claude"], ["t3", "CLI &amp; IDEs"]],
                  false
                )}</div>
                <div id="connect-guide-body"></div>
              </div>
            </section>

            <section class="group" aria-labelledby="g-import">
              <h2 class="group-h" id="g-import">Import message history</h2>
              <p class="group-d">In Signal, open Settings › Chats › Export chat history. Zip the export folder with its main.jsonl and files folder, then upload it. ZIP imports keep chat permissions.</p>
              <div class="panel">
                <div class="import-row">
                  <input type="file" id="hist-file" class="field" aria-label="Signal export file" accept=".zip,.json,.jsonl,.ndjson,.txt" />
                  <button type="button" class="btn btn-primary" data-action="import-history">Import</button>
                </div>
                <div id="hist-legacy-options" hidden>
                  <div class="split" style="margin-top:12px">
                    <div>
                      <label class="label" for="hist-chat-select">Chat</label>
                      <select id="hist-chat-select" class="field"></select>
                    </div>
                    <div>
                      <label class="label" for="hist-policy">Access for imported chats</label>
                      <select id="hist-policy" class="field">
                        <option value="ignored">Keep current access</option>
                        <option value="read_only">Read only</option>
                        <option value="draft_only">Draft only</option>
                      </select>
                    </div>
                  </div>
                </div>
                <div class="progress" id="hist-progress" role="progressbar" aria-label="Message history import" hidden>
                  <div class="progress-track"><div class="progress-fill" id="hist-progress-fill"></div></div>
                </div>
                <p id="hist-import-status" class="progress-label" role="status" hidden></p>
                <div id="hist-result" class="result" role="status" hidden></div>
              </div>
            </section>

            ${starNudge("star-settings")}

            <footer class="foot">
              <span>Signal Agent Hub is open source under the MIT license.</span>
              <nav aria-label="Project">
                <a href="${REPO_URL}" target="_blank" rel="noopener noreferrer">GitHub</a>
                <a href="${REPO_URL}/issues" target="_blank" rel="noopener noreferrer">Report an issue</a>
              </nav>
            </footer>
          </div>
        </section>

      </div>
    </main>

    <nav class="tabbar" aria-label="Main">
      ${tabbarNav()}
    </nav>
  </div>

  <div id="drawer-scrim" class="scrim" data-action="close-drawer"></div>
  <aside id="drawer" class="drawer" role="dialog" aria-modal="true" aria-labelledby="drawer-title" inert>
    <div id="drawer-bar" class="drawer-bar"></div>
    <div id="drawer-body" class="drawer-body"></div>
  </aside>

  ${sheet("modal-qr", "Link Signal", `<div id="qr-stage" class="qr"></div>`, { narrow: true })}

  ${sheet(
    "modal-target",
    "New target",
    `<label class="label" for="tgt-name">Name</label>
        <input id="tgt-name" class="field" required placeholder="Coding agent" autocomplete="off" />
        <label class="label" for="tgt-kind">Type</label>
        <select id="tgt-kind" class="field">
          <option value="t3_webhook">T3 Code webhook</option>
          <option value="claude_routine">Claude Routine</option>
          <option value="generic_webhook">Generic webhook</option>
        </select>
        <label class="label" for="tgt-url">URL</label>
        <input id="tgt-url" class="field" type="url" inputmode="url" required placeholder="https://" autocomplete="off" />
        <label class="label" for="tgt-secret">Secret or bearer token</label>
        <input id="tgt-secret" class="field" type="password" placeholder="Optional" autocomplete="new-password" />
        <details class="adv">
          <summary>${ICONS.chevron}HMAC signing</summary>
          <div class="split">
            <div><label class="label" for="tgt-header">Header</label><input id="tgt-header" class="field" placeholder="x-signal-signature" autocomplete="off" /></div>
            <div><label class="label" for="tgt-prefix">Prefix</label><input id="tgt-prefix" class="field" placeholder="sha256=" autocomplete="off" /></div>
          </div>
        </details>`,
    {
      formId: "form-target",
      foot: `<button type="button" class="btn" data-action="close-modal">Cancel</button><button type="submit" class="btn btn-primary">Save target</button>`,
    }
  )}

  ${sheet(
    "modal-rule",
    "New rule",
    `<label class="label" for="rul-name">Name</label>
        <input id="rul-name" class="field" required placeholder="Alerts to my agent" autocomplete="off" />
        <label class="label" for="rul-target">Send to</label>
        <select id="rul-target" class="field" required></select>
        <div class="label" id="rul-chats-label">Chats</div>
        <details class="picker" id="rul-picker">
          <summary aria-describedby="rul-chats-label"><span id="rul-chats-summary">All enabled chats</span>${ICONS.chevronDown}</summary>
          <div class="picker-body">
            <input id="rul-chat-search" class="field" type="search" placeholder="Filter chats" aria-label="Filter chats" autocomplete="off" />
            <div id="rul-chat-options" class="picker-opts" role="group" aria-labelledby="rul-chats-label"></div>
          </div>
        </details>
        <div class="split">
          <div>
            <label class="label" for="rul-dir">Messages</label>
            <select id="rul-dir" class="field">
              <option value="incoming">Incoming</option>
              <option value="self">Sent by you</option>
              <option value="both">Both</option>
            </select>
          </div>
          <div>
            <label class="label" for="rul-match-type">Match</label>
            <select id="rul-match-type" class="field">
              <option value="all">Everything</option>
              <option value="prefix">Starts with</option>
              <option value="keywords">Keywords</option>
              <option value="regex">Regex</option>
              <option value="mentioned_only">Mentions only</option>
            </select>
          </div>
        </div>
        <div id="rul-match-field" hidden>
          <label class="label" for="rul-match-val" id="rul-match-label">Match value</label>
          <input id="rul-match-val" class="field" placeholder="!agent" autocomplete="off" />
        </div>
        <div class="split">
          <div><label class="label" for="rul-coalesce">Batch window (s)</label><input id="rul-coalesce" class="field" type="number" inputmode="numeric" value="15" min="0" max="600" /></div>
          <div><label class="label" for="rul-cooldown">Cooldown (s)</label><input id="rul-cooldown" class="field" type="number" inputmode="numeric" value="0" min="0" max="86400" /></div>
        </div>
        <label class="label" for="rul-instructions">Instructions for the agent</label>
        <textarea id="rul-instructions" class="field" rows="3" placeholder="Optional"></textarea>`,
    {
      formId: "form-rule",
      foot: `<button type="button" class="btn" data-action="close-modal">Cancel</button><button type="submit" class="btn btn-primary">Create rule</button>`,
    }
  )}

  ${sheet("modal-confirm", "Are you sure?", `<p id="confirm-text" class="confirm-text"></p>`, {
    narrow: true,
    foot: `<button type="button" class="btn" data-action="confirm-cancel">Cancel</button><button type="button" class="btn btn-primary" data-action="confirm-ok" id="confirm-ok">Confirm</button>`,
  })}

  <div id="toast" class="toast" role="status" aria-live="polite"></div>
</body>
</html>`;
}
