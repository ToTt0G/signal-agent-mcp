export const SIGNAL_HUB_FAVICON =
  "data:image/svg+xml," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="9" fill="#3355E8"/><rect x="8.6" y="17.5" width="3.8" height="6" rx="1.9" fill="#fff"/><rect x="14.1" y="13" width="3.8" height="10.5" rx="1.9" fill="#fff"/><rect x="19.6" y="8.5" width="3.8" height="15" rx="1.9" fill="#fff"/></svg>`
  );

export const SHARED_FONTS_HTML = `<link rel="icon" type="image/svg+xml" href="${SIGNAL_HUB_FAVICON}" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Instrument+Sans:ital,wdth,wght@0,75..100,400..700&display=swap" rel="stylesheet" />`;

export const SIGNAL_HUB_LOGO_SVG = `<svg class="mark" width="30" height="30" viewBox="0 0 32 32" fill="none" aria-hidden="true">
  <rect width="32" height="32" rx="9" fill="currentColor" />
  <rect class="mark-bar" x="8.6" y="17.5" width="3.8" height="6" rx="1.9" fill="#fff" />
  <rect class="mark-bar" x="14.1" y="13" width="3.8" height="10.5" rx="1.9" fill="#fff" />
  <rect class="mark-bar" x="19.6" y="8.5" width="3.8" height="15" rx="1.9" fill="#fff" />
</svg>`;

const DARK_TOKENS = `
    color-scheme: dark;
    --bg: #0E1221;
    --panel: #151A2C;
    --panel-2: #1A2034;
    --hover: #20273E;
    --press: #272F4A;
    --ink: #E9ECF5;
    --ink-2: #A4ABC2;
    --ink-3: #868EA8;
    --line: #242B42;
    --line-2: #343D5A;
    --accent: #7D94FF;
    --accent-strong: #98AAFF;
    --accent-ink: #0E1221;
    --accent-soft: rgba(125, 148, 255, 0.14);
    --accent-line: rgba(125, 148, 255, 0.38);
    --bubble: #3A55D6;
    --bubble-ink: #FFFFFF;
    --ok: #4FD1A5;
    --ok-soft: rgba(79, 209, 165, 0.13);
    --warn: #F2B45A;
    --warn-soft: rgba(242, 180, 90, 0.13);
    --danger: #FF7D95;
    --danger-soft: rgba(255, 125, 149, 0.13);
    --scrim: rgba(4, 6, 14, 0.62);
    --glass: rgba(14, 18, 33, 0.78);
    --lift: 0 1px 0 rgba(255, 255, 255, 0.03) inset, 0 1px 2px rgba(0, 0, 0, 0.4);
    --float: 0 24px 60px -12px rgba(0, 0, 0, 0.7), 0 0 0 1px var(--line);
`;

const TOKENS_CSS = `
  :root {
    color-scheme: light;
    --bg: #F1F3F8;
    --panel: #FFFFFF;
    --panel-2: #F6F7FB;
    --hover: #EDEFF6;
    --press: #E3E7F1;
    --ink: #131A2C;
    --ink-2: #525B72;
    --ink-3: #6A7289;
    --line: #E2E5EE;
    --line-2: #CBD1DE;
    --accent: #3355E8;
    --accent-strong: #2340C9;
    --accent-ink: #FFFFFF;
    --accent-soft: rgba(51, 85, 232, 0.09);
    --accent-line: rgba(51, 85, 232, 0.32);
    --bubble: #3355E8;
    --bubble-ink: #FFFFFF;
    --ok: #12795A;
    --ok-soft: rgba(18, 121, 90, 0.10);
    --warn: #A35B06;
    --warn-soft: rgba(163, 91, 6, 0.10);
    --danger: #C42B4A;
    --danger-soft: rgba(196, 43, 74, 0.09);
    --scrim: rgba(19, 26, 44, 0.36);
    --glass: rgba(241, 243, 248, 0.8);
    --lift: 0 1px 2px rgba(19, 26, 44, 0.05);
    --float: 0 24px 60px -16px rgba(19, 26, 44, 0.32), 0 0 0 1px rgba(19, 26, 44, 0.06);

    --font: "Instrument Sans", ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    --mono: ui-monospace, "SF Mono", SFMono-Regular, Menlo, Consolas, monospace;
    --r-xs: 6px;
    --r-sm: 9px;
    --r-md: 12px;
    --r-lg: 16px;
    --r-xl: 22px;
    --ease: cubic-bezier(0.2, 0.8, 0.2, 1);
    --ease-out: cubic-bezier(0.16, 1, 0.3, 1);
    --t-fast: 140ms;
    --t-med: 240ms;
    --t-slow: 380ms;
    --safe-t: env(safe-area-inset-top, 0px);
    --safe-b: env(safe-area-inset-bottom, 0px);
    --safe-l: env(safe-area-inset-left, 0px);
    --safe-r: env(safe-area-inset-right, 0px);
  }
  @media (prefers-color-scheme: dark) {
    :root:not([data-theme="light"]) {${DARK_TOKENS}}
  }
  :root[data-theme="dark"] {${DARK_TOKENS}}
`;

const BASE_CSS = `
  *, *::before, *::after { box-sizing: border-box; }
  [hidden] { display: none !important; }
  html { -webkit-text-size-adjust: 100%; text-size-adjust: 100%; }
  body {
    margin: 0;
    font-family: var(--font);
    font-size: 15px;
    line-height: 1.5;
    color: var(--ink);
    background: var(--bg);
    -webkit-font-smoothing: antialiased;
    -moz-osx-font-smoothing: grayscale;
    text-rendering: optimizeLegibility;
    -webkit-tap-highlight-color: transparent;
  }
  button, input, select, textarea { font: inherit; color: inherit; }
  button { cursor: pointer; }
  a { color: var(--accent); text-decoration-thickness: 1px; text-underline-offset: 2px; }
  h1, h2, h3, p { margin: 0; }
  code, .mono { font-family: var(--mono); font-size: 0.86em; }
  :focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  ::selection { background: var(--accent-soft); }
  .sr-only {
    position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px;
    overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0;
  }

  /* Controls */
  .btn {
    display: inline-flex; align-items: center; justify-content: center; gap: 7px;
    height: 36px; padding: 0 14px;
    border: 1px solid var(--line-2); border-radius: var(--r-sm);
    background: var(--panel); color: var(--ink);
    font-size: 14px; font-weight: 550; letter-spacing: -0.005em; white-space: nowrap;
    transition: background var(--t-fast) var(--ease), border-color var(--t-fast) var(--ease), color var(--t-fast) var(--ease), transform var(--t-fast) var(--ease), opacity var(--t-fast);
    user-select: none; -webkit-user-select: none;
  }
  .btn:hover { background: var(--hover); }
  .btn:active { transform: scale(0.97); background: var(--press); }
  .btn:disabled { opacity: 0.5; cursor: default; transform: none; }
  .btn svg { flex: none; }
  .btn-primary { background: var(--accent); border-color: var(--accent); color: var(--accent-ink); }
  .btn-primary:hover { background: var(--accent-strong); border-color: var(--accent-strong); }
  .btn-primary:active { background: var(--accent-strong); }
  .btn-quiet { background: transparent; border-color: transparent; color: var(--ink-2); }
  .btn-quiet:hover { background: var(--hover); color: var(--ink); }
  .btn-danger { color: var(--danger); }
  .btn-danger:hover { background: var(--danger-soft); border-color: transparent; color: var(--danger); }
  .btn-sm { height: 30px; padding: 0 10px; font-size: 13px; border-radius: var(--r-xs); }
  .btn-icon { width: 36px; padding: 0; }
  .btn-icon.btn-sm { width: 30px; }
  .btn.is-busy { pointer-events: none; opacity: 0.7; }
  .btn.is-busy::after {
    content: ""; width: 12px; height: 12px; border-radius: 50%;
    border: 2px solid currentColor; border-right-color: transparent;
    animation: spin 0.7s linear infinite;
  }
  @media (pointer: coarse) {
    .btn { height: 42px; }
    .btn-sm { height: 36px; }
    .btn-icon { width: 42px; }
    .btn-icon.btn-sm { width: 36px; }
  }

  .field {
    display: block; width: 100%;
    min-height: 42px; padding: 9px 12px;
    border: 1px solid var(--line-2); border-radius: var(--r-sm);
    background: var(--panel); color: var(--ink);
    font-size: 16px; line-height: 1.35;
    transition: border-color var(--t-fast) var(--ease), box-shadow var(--t-fast) var(--ease);
    appearance: none; -webkit-appearance: none;
  }
  .field::placeholder { color: var(--ink-3); opacity: 1; }
  .field:hover { border-color: var(--ink-3); }
  .field:focus { outline: none; border-color: var(--accent); box-shadow: 0 0 0 3px var(--accent-soft); }
  textarea.field { min-height: 96px; resize: vertical; }
  select.field {
    padding-right: 34px; cursor: pointer;
    background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%23868EA8' stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpolyline points='6 9 12 15 18 9'/%3E%3C/svg%3E");
    background-repeat: no-repeat; background-position: right 12px center;
  }
  input[type="file"].field { padding: 7px; font-size: 14px; }
  input[type="file"].field::file-selector-button {
    margin-right: 10px; padding: 6px 12px; border: 0; border-radius: var(--r-xs);
    background: var(--panel-2); color: var(--ink); font: inherit; font-weight: 550; cursor: pointer;
  }
  .label { display: block; margin: 14px 0 6px; font-size: 13px; font-weight: 600; color: var(--ink-2); }
  .label:first-child { margin-top: 0; }
  .hint { margin-top: 6px; font-size: 13px; color: var(--ink-3); }
  .split { display: grid; grid-template-columns: 1fr 1fr; gap: 0 12px; }

  @keyframes spin { to { transform: rotate(360deg); } }
  @keyframes shimmer { 0% { background-position: -240px 0; } 100% { background-position: 240px 0; } }
  @keyframes rise { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
  @keyframes bar-up { from { transform: scaleY(0.2); opacity: 0; } to { transform: none; opacity: 1; } }
`;

export const AUTH_STYLES = `${TOKENS_CSS}${BASE_CSS}
  body {
    min-height: 100vh; min-height: 100dvh;
    display: grid; place-items: center;
    padding: max(24px, var(--safe-t)) max(18px, var(--safe-r)) max(24px, var(--safe-b)) max(18px, var(--safe-l));
    background:
      radial-gradient(120% 70% at 50% -10%, var(--accent-soft), transparent 60%),
      var(--bg);
  }
  .auth { width: 100%; max-width: 400px; }
  .auth-brand {
    display: flex; align-items: center; gap: 10px;
    margin: 0 0 22px 4px; color: var(--accent);
    font-weight: 650; font-size: 15px; letter-spacing: -0.01em;
  }
  .auth-brand span { color: var(--ink); }
  .auth-brand .mark-bar { transform-box: fill-box; transform-origin: bottom; animation: bar-up 520ms var(--ease-out) both; }
  .auth-brand .mark-bar:nth-of-type(2) { animation-delay: 70ms; }
  .auth-brand .mark-bar:nth-of-type(3) { animation-delay: 140ms; }
  .auth-card {
    background: var(--panel); border-radius: var(--r-xl);
    padding: 30px 28px 28px; box-shadow: var(--float);
  }
  .auth-card h1 {
    font-size: 30px; line-height: 1.1; font-weight: 650; letter-spacing: -0.025em;
    font-stretch: 85%; margin-bottom: 6px;
  }
  .auth-sub { color: var(--ink-2); margin-bottom: 22px; }
  .auth-sub strong { color: var(--ink); font-weight: 600; }
  .auth form { margin: 0; }
  .auth .btn { width: 100%; height: 44px; font-size: 15px; }
  .auth-actions { display: grid; grid-template-columns: 1fr 1.4fr; gap: 10px; margin-top: 22px; }
  .notice {
    display: flex; gap: 10px; align-items: flex-start;
    padding: 12px 14px; margin-bottom: 18px; border-radius: var(--r-md);
    font-size: 14px; line-height: 1.45;
  }
  .notice svg { flex: none; margin-top: 2px; }
  .notice-error { background: var(--danger-soft); color: var(--danger); }
  .notice-ok { background: var(--ok-soft); color: var(--ok); font-weight: 550; }
  .notice-setup { background: var(--warn-soft); color: var(--ink); }
  .notice-setup strong { display: block; color: var(--warn); margin-bottom: 2px; }
  .client {
    display: flex; align-items: center; gap: 12px;
    padding: 14px; margin-bottom: 14px;
    border: 1px solid var(--line); border-radius: var(--r-md); background: var(--panel-2);
  }
  .client-mark {
    width: 40px; height: 40px; border-radius: 11px; flex: none;
    display: grid; place-items: center;
    background: var(--accent-soft); color: var(--accent); font-weight: 700; font-size: 17px;
  }
  .client-name { font-weight: 600; overflow-wrap: anywhere; }
  .client-id { color: var(--ink-3); font-family: var(--mono); font-size: 12px; overflow-wrap: anywhere; }
  .scopes { list-style: none; margin: 0 0 20px; padding: 0; }
  .scopes li { display: flex; gap: 10px; align-items: baseline; padding: 7px 2px; font-size: 14px; color: var(--ink-2); }
  .scopes li::before {
    content: ""; flex: none; width: 6px; height: 6px; border-radius: 50%;
    background: var(--accent); transform: translateY(-2px);
  }
  .scopes code { color: var(--ink); font-size: 12px; margin-left: auto; padding-left: 8px; white-space: nowrap; }
  .auth-foot { margin-top: 18px; text-align: center; font-size: 13px; color: var(--ink-3); }
  @media (max-width: 420px) {
    .auth-card { padding: 24px 20px 20px; border-radius: var(--r-lg); }
    .auth-card h1 { font-size: 26px; }
    .scopes code { display: none; }
  }
  @media (prefers-reduced-motion: reduce) {
    *, *::before, *::after { animation: none !important; transition: none !important; }
  }
`;

export const DASHBOARD_STYLES = `${TOKENS_CSS}${BASE_CSS}
  body { min-height: 100vh; min-height: 100dvh; overscroll-behavior-y: none; }
  body.locked { overflow: hidden; }

  /* ---------- Shell ---------- */
  .app {
    display: grid;
    grid-template-columns: 236px minmax(0, 1fr);
    min-height: 100vh; min-height: 100dvh;
  }
  .rail {
    position: sticky; top: 0; height: 100vh; height: 100dvh;
    display: flex; flex-direction: column; gap: 4px;
    padding: 18px 12px 14px; padding-left: max(12px, var(--safe-l));
    border-right: 1px solid var(--line);
    background: var(--panel-2);
  }
  .brand { display: flex; align-items: center; gap: 10px; padding: 2px 8px 18px; color: var(--accent); }
  .brand-name { color: var(--ink); font-weight: 650; font-size: 15px; letter-spacing: -0.015em; line-height: 1.15; }
  .nav { display: flex; flex-direction: column; gap: 2px; }
  .nav-item {
    position: relative; display: flex; align-items: center; gap: 11px;
    height: 38px; padding: 0 10px; width: 100%;
    border: 0; border-radius: var(--r-sm); background: transparent;
    color: var(--ink-2); font-size: 14.5px; font-weight: 550; text-align: left;
    transition: background var(--t-fast) var(--ease), color var(--t-fast) var(--ease);
  }
  .nav-item:hover { background: var(--hover); color: var(--ink); }
  .nav-item.active { background: var(--panel); color: var(--ink); box-shadow: var(--lift), 0 0 0 1px var(--line); }
  .nav-item.active svg { color: var(--accent); }
  .nav-label { flex: 1; }
  .count {
    min-width: 20px; height: 20px; padding: 0 6px; border-radius: 10px;
    display: none; align-items: center; justify-content: center;
    background: var(--accent); color: var(--accent-ink);
    font-size: 11.5px; font-weight: 700; font-variant-numeric: tabular-nums;
  }
  .count.show { display: inline-flex; animation: rise var(--t-med) var(--ease-out); }
  .rail-spacer { flex: 1; }
  .conn {
    display: flex; align-items: center; gap: 9px;
    padding: 10px; border-radius: var(--r-sm);
    font-size: 13px; color: var(--ink-2); min-width: 0;
  }
  .conn-text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .dot { width: 8px; height: 8px; border-radius: 50%; flex: none; background: var(--ink-3); position: relative; }
  .dot.online { background: var(--ok); }
  .dot.online::after {
    content: ""; position: absolute; inset: -3px; border-radius: 50%;
    border: 1.5px solid var(--ok); opacity: 0; animation: ping 2.4s var(--ease) 1;
  }
  .dot.warn { background: var(--warn); }
  .dot.bad { background: var(--danger); }
  @keyframes ping { 0% { opacity: 0.7; transform: scale(0.6); } 100% { opacity: 0; transform: scale(1.8); } }
  .rail-foot { display: flex; align-items: center; gap: 6px; padding-top: 8px; border-top: 1px solid var(--line); }
  .rail-foot form { margin: 0; }
  .theme-seg { display: inline-flex; flex: 1; padding: 3px; border-radius: var(--r-sm); background: var(--hover); }
  .theme-seg button {
    flex: 1; height: 28px; border: 0; border-radius: 6px; background: transparent; color: var(--ink-3);
    display: grid; place-items: center;
    transition: background var(--t-fast) var(--ease), color var(--t-fast) var(--ease);
  }
  .theme-seg button:hover { color: var(--ink); }
  .theme-seg button[aria-pressed="true"] { background: var(--panel); color: var(--ink); box-shadow: var(--lift); }

  .topbar, .tabbar { display: none; }

  .main { min-width: 0; padding: 0 max(28px, var(--safe-r)) 64px 28px; }
  .main-inner { max-width: 1120px; margin: 0 auto; }
  .view { display: none; }
  .view.active { display: block; animation: view-in var(--t-med) var(--ease-out); }
  @keyframes view-in { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: none; } }

  .page-head {
    display: flex; align-items: flex-end; justify-content: space-between; gap: 16px; flex-wrap: wrap;
    padding: 34px 0 20px;
  }
  .page-title {
    font-size: 34px; line-height: 1.05; font-weight: 650; letter-spacing: -0.03em; font-stretch: 82%;
    display: flex; align-items: baseline; gap: 10px;
  }
  .page-meta { font-size: 15px; font-weight: 500; letter-spacing: 0; font-stretch: 100%; color: var(--ink-3); font-variant-numeric: tabular-nums; }
  .page-actions { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
  .section-h {
    display: flex; align-items: center; justify-content: space-between; gap: 10px;
    margin: 0 4px 10px; font-size: 15px; font-weight: 650; letter-spacing: -0.01em;
  }
  .section-h .muted { font-weight: 500; color: var(--ink-3); font-size: 13px; }

  /* ---------- Toolbar ---------- */
  .toolbar { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; margin-bottom: 16px; }
  .search { position: relative; flex: 1 1 260px; min-width: 0; }
  .search > svg { position: absolute; left: 13px; top: 50%; transform: translateY(-50%); color: var(--ink-3); pointer-events: none; }
  .search .field { padding-left: 38px; padding-right: 40px; border-radius: var(--r-md); background: var(--panel); }
  .search .field::-webkit-search-cancel-button { -webkit-appearance: none; }
  .kbd {
    position: absolute; right: 10px; top: 50%; transform: translateY(-50%);
    min-width: 20px; height: 20px; padding: 0 5px; border-radius: 5px;
    border: 1px solid var(--line-2); color: var(--ink-3);
    font: 600 11px/18px var(--mono); text-align: center; pointer-events: none;
  }
  .search .field:focus ~ .kbd, .search .field:not(:placeholder-shown) ~ .kbd { opacity: 0; }

  .seg {
    display: inline-flex; gap: 2px; padding: 3px; max-width: 100%;
    border-radius: var(--r-md); background: var(--hover);
    overflow-x: auto; scrollbar-width: none; -webkit-overflow-scrolling: touch;
  }
  .seg::-webkit-scrollbar { display: none; }
  .seg-btn {
    flex: none; height: 32px; padding: 0 12px; border: 0; border-radius: var(--r-sm);
    background: transparent; color: var(--ink-2); font-size: 13.5px; font-weight: 550; white-space: nowrap;
    display: inline-flex; align-items: center; gap: 6px;
    transition: background var(--t-fast) var(--ease), color var(--t-fast) var(--ease), box-shadow var(--t-fast);
  }
  .seg-btn:hover { color: var(--ink); }
  .seg-btn.active { background: var(--panel); color: var(--ink); box-shadow: var(--lift), 0 0 0 1px var(--line); }
  .seg-n { font-size: 12px; color: var(--ink-3); font-variant-numeric: tabular-nums; }
  @media (pointer: coarse) { .seg-btn { height: 36px; } }

  /* ---------- Lists ---------- */
  .list {
    background: var(--panel); border-radius: var(--r-lg);
    box-shadow: var(--lift), 0 0 0 1px var(--line);
    overflow: hidden;
  }
  .item {
    position: relative; display: flex; align-items: center; gap: 12px;
    min-height: 64px; padding: 10px 14px;
  }
  .item + .item::before {
    content: ""; position: absolute; top: 0; right: 0; left: 64px;
    border-top: 1px solid var(--line);
  }
  .item.plain + .item.plain::before, .item.flush::before { left: 14px; }
  .item-main {
    flex: 1; min-width: 0; display: flex; align-items: center; gap: 12px;
    margin: -10px -14px; padding: 10px 14px; align-self: stretch;
    border: 0; background: transparent; text-align: left; color: inherit;
    transition: background var(--t-fast) var(--ease);
  }
  button.item-main:hover { background: var(--hover); }
  button.item-main:active { background: var(--press); }
  .item-main + .item-end { margin-left: 14px; }
  .item-text { display: block; flex: 1; min-width: 0; }
  .item-title {
    display: flex; align-items: center; gap: 7px; min-width: 0;
    font-weight: 600; font-size: 15px; letter-spacing: -0.008em;
  }
  .item-title > .t { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .item-sub { display: block; margin-top: 1px; font-size: 13.5px; color: var(--ink-2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .item-sub.mono { font-size: 12px; }
  .item-end { display: flex; align-items: center; gap: 6px; flex: none; color: var(--ink-3); }
  .item-time { font-size: 12.5px; color: var(--ink-3); white-space: nowrap; font-variant-numeric: tabular-nums; }
  .chev { color: var(--ink-3); flex: none; transition: transform var(--t-fast) var(--ease); }
  button.item-main:hover .chev { transform: translateX(2px); }

  .avatar {
    position: relative; flex: none; width: 40px; height: 40px; border-radius: 50%;
    display: grid; place-items: center;
    color: #fff; font-size: 14px; font-weight: 650; letter-spacing: 0.01em;
  }
  .avatar.sm { width: 32px; height: 32px; font-size: 12px; }
  .avatar.lg { width: 60px; height: 60px; font-size: 21px; }
  .avatar.group { border-radius: 30%; }

  .chip {
    display: inline-flex; align-items: center; gap: 4px; flex: none;
    height: 20px; padding: 0 7px; border-radius: 6px;
    background: var(--hover); color: var(--ink-2);
    font-size: 11.5px; font-weight: 650; letter-spacing: 0.01em; white-space: nowrap;
  }
  .chip.accent { background: var(--accent-soft); color: var(--accent); }
  .chip.ok { background: var(--ok-soft); color: var(--ok); }
  .chip.warn { background: var(--warn-soft); color: var(--warn); }
  .chip.danger { background: var(--danger-soft); color: var(--danger); }
  .item-title > .chip { max-width: 50%; display: block; overflow: hidden; text-overflow: ellipsis; line-height: 20px; }
  .chip-btn { max-width: 100%; height: auto; min-height: 30px; white-space: normal; border: 0; padding: 0 11px; border-radius: 15px; font-size: 13px; font-weight: 550; cursor: pointer; transition: background var(--t-fast); }
  .chip-btn:hover { background: var(--press); color: var(--ink); }

  /* ---------- Access bars (policy) ---------- */
  .bars { display: inline-flex; align-items: flex-end; gap: 2px; height: 13px; flex: none; }
  .bars i {
    display: block; width: 3.5px; border-radius: 2px; background: var(--line-2);
    transform-origin: bottom;
    transition: background var(--t-med) var(--ease), transform var(--t-med) var(--ease-out);
  }
  .bars i:nth-child(1) { height: 5px; }
  .bars i:nth-child(2) { height: 9px; }
  .bars i:nth-child(3) { height: 13px; }
  [data-level="1"] > .bars i:nth-child(-n+1),
  [data-level="2"] > .bars i:nth-child(-n+2),
  [data-level="3"] > .bars i { background: var(--accent); }
  [data-level="0"] > .bars i { background: var(--line-2); }

  .policy {
    position: relative; display: inline-flex; align-items: center; gap: 8px;
    height: 32px; padding: 0 28px 0 10px; border-radius: var(--r-sm);
    border: 1px solid var(--line); background: var(--panel);
    color: var(--ink); cursor: pointer;
    transition: border-color var(--t-fast) var(--ease), background var(--t-fast) var(--ease);
  }
  .policy:hover { border-color: var(--line-2); background: var(--panel-2); }
  .policy:focus-within { border-color: var(--accent); box-shadow: 0 0 0 3px var(--accent-soft); }
  .policy::after {
    content: ""; position: absolute; right: 11px; top: 50%; width: 6px; height: 6px;
    border-right: 1.75px solid var(--ink-3); border-bottom: 1.75px solid var(--ink-3);
    transform: translateY(-70%) rotate(45deg); pointer-events: none;
  }
  .policy select {
    position: absolute; inset: 0; width: 100%; opacity: 0; cursor: pointer;
    font-size: 16px; appearance: none; -webkit-appearance: none; border: 0;
  }
  .policy-name { font-size: 13px; font-weight: 600; white-space: nowrap; min-width: 66px; }
  .policy[data-level="0"] .policy-name { color: var(--ink-3); }
  .policy.is-busy { opacity: 0.6; pointer-events: none; }
  .policy-static { display: inline-flex; align-items: center; gap: 7px; font-size: 13px; font-weight: 550; color: var(--ink-2); }
  @media (pointer: coarse) { .policy { height: 38px; } }

  /* ---------- Empty & loading ---------- */
  .empty {
    display: flex; flex-direction: column; align-items: center; text-align: center;
    padding: 44px 24px; border-radius: var(--r-lg);
    border: 1.5px dashed var(--line-2);
    color: var(--ink-2);
  }
  .empty-art {
    width: 48px; height: 48px; border-radius: 14px; margin-bottom: 14px;
    display: grid; place-items: center; background: var(--panel); color: var(--accent);
    box-shadow: var(--lift), 0 0 0 1px var(--line);
  }
  .empty h3 { font-size: 16px; font-weight: 650; color: var(--ink); letter-spacing: -0.01em; }
  .empty p { margin-top: 4px; font-size: 14px; max-width: 34ch; }
  .empty .btn { margin-top: 16px; }
  .empty.compact { padding: 22px 18px; }
  .skel {
    height: 64px; border-radius: var(--r-md); margin-bottom: 8px;
    background: linear-gradient(90deg, var(--hover) 0, var(--panel-2) 120px, var(--hover) 240px) var(--hover);
    background-size: 480px 100%;
    animation: shimmer 1.3s linear infinite;
  }
  .skel.tall { height: 180px; }
  .err-text { color: var(--danger); font-size: 14px; }

  /* ---------- Inbox ---------- */
  .inbox { display: grid; grid-template-columns: minmax(0, 1fr) 340px; gap: 28px; align-items: start; }
  .drafts { display: grid; gap: 14px; }
  .draft {
    background: var(--panel); border-radius: var(--r-lg);
    box-shadow: var(--lift), 0 0 0 1px var(--line);
    padding: 16px 16px 14px;
    transition: opacity var(--t-med) var(--ease), transform var(--t-med) var(--ease);
  }
  .draft.failed { box-shadow: var(--lift), 0 0 0 1px var(--danger-soft), inset 3px 0 0 var(--danger); }
  .draft-head { display: flex; align-items: center; gap: 11px; margin-bottom: 12px; }
  .draft-why { font-size: 13.5px; color: var(--ink-2); overflow: hidden; text-overflow: ellipsis; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
  .draft-err { margin-bottom: 12px; padding: 9px 12px; border-radius: var(--r-sm); background: var(--danger-soft); color: var(--danger); font-size: 13.5px; }
  .bubble-row { display: flex; justify-content: flex-end; padding-left: 8%; }
  .bubble {
    display: block; width: 100%;
    min-height: 64px; max-height: 50vh;
    padding: 11px 15px; border: 0; border-radius: 20px 20px 6px 20px;
    background: var(--bubble); color: var(--bubble-ink);
    font-size: 16px; line-height: 1.45; resize: none;
    field-sizing: content;
    box-shadow: 0 1px 1px rgba(19, 26, 44, 0.06);
    transition: box-shadow var(--t-fast) var(--ease);
  }
  .bubble::placeholder { color: rgba(255, 255, 255, 0.7); }
  .bubble:focus { outline: none; box-shadow: 0 0 0 3px var(--accent-soft), 0 0 0 1px var(--accent-strong); }
  .bubble-meta { display: flex; justify-content: flex-end; gap: 8px; margin-top: 5px; font-size: 12px; color: var(--ink-3); }
  .bubble-meta .edited { color: var(--accent); font-weight: 600; }
  .atts { display: flex; gap: 8px; flex-wrap: wrap; justify-content: flex-end; margin-top: 10px; }
  .att {
    display: inline-flex; align-items: center; gap: 8px; max-width: 100%;
    padding: 4px 4px 4px 4px; border-radius: var(--r-sm);
    background: var(--panel-2); border: 1px solid var(--line);
  }
  .att img, .att .att-ico, .att .thumb-fallback { width: 34px; height: 34px; border-radius: 6px; object-fit: cover; flex: none; background: var(--hover); display: grid; place-items: center; color: var(--ink-3); }
  .att .thumb-fallback { display: none; }
  .att.is-broken img { display: none; }
  .att.is-broken .thumb-fallback { display: grid; }
  .att a { font-size: 13px; font-weight: 550; color: var(--ink); text-decoration: none; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 180px; }
  .att a:hover { text-decoration: underline; }
  .draft-foot { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; margin-top: 14px; padding-top: 12px; border-top: 1px solid var(--line); }
  .draft-attach { display: flex; gap: 6px; align-items: center; flex: 1 1 200px; min-width: 0; max-width: 340px; }
  .draft-attach .field { min-width: 0; min-height: 32px; height: 32px; padding: 0 30px 0 10px; font-size: 13.5px; border-radius: var(--r-xs); }
  .draft-actions { display: flex; gap: 6px; margin-left: auto; }
  .draft-actions .btn-primary { min-width: 84px; }
  @media (pointer: coarse) { .draft-attach .field { height: 36px; font-size: 16px; } }

  .fold { margin-top: 22px; }
  .fold > summary {
    list-style: none; cursor: pointer; display: inline-flex; align-items: center; gap: 8px;
    padding: 6px 8px; margin-left: -4px; border-radius: var(--r-xs);
    font-size: 14px; font-weight: 600; color: var(--ink-2);
  }
  .fold > summary::-webkit-details-marker { display: none; }
  .fold > summary:hover { color: var(--ink); background: var(--hover); }
  .fold > summary svg { transition: transform var(--t-fast) var(--ease); }
  .fold[open] > summary svg { transform: rotate(90deg); }
  .fold-body { margin-top: 10px; }
  .fold[open] .fold-body { animation: rise var(--t-med) var(--ease-out); }

  .side { position: sticky; top: 24px; }
  .drop {
    display: flex; flex-direction: column; align-items: center; gap: 10px; text-align: center;
    padding: 20px 16px 16px; border-radius: var(--r-lg);
    border: 1.5px dashed var(--line-2); background: var(--panel);
    transition: border-color var(--t-fast) var(--ease), background var(--t-fast) var(--ease), transform var(--t-fast) var(--ease);
  }
  .drop.over { border-color: var(--accent); background: var(--accent-soft); transform: scale(1.01); }
  .drop-ico { width: 40px; height: 40px; border-radius: 12px; display: grid; place-items: center; background: var(--accent-soft); color: var(--accent); }
  .drop-title { font-weight: 600; font-size: 14.5px; }
  .drop-title button { border: 0; padding: 0; background: none; color: var(--accent); font-weight: 600; text-decoration: underline; text-underline-offset: 2px; }
  .drop .field { min-height: 38px; font-size: 16px; text-align: left; }
  .files { margin-top: 12px; }
  .file .item-main { cursor: pointer; }
  .thumb {
    position: relative; width: 44px; height: 44px; border-radius: var(--r-sm); flex: none; overflow: hidden;
    display: grid; place-items: center; background: var(--panel-2); color: var(--ink-3);
    box-shadow: inset 0 0 0 1px var(--line);
  }
  .thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .thumb .thumb-fallback { display: none; width: 100%; height: 100%; place-items: center; color: var(--ink-3); }
  .thumb.is-broken img { display: none; }
  .thumb.is-broken .thumb-fallback { display: grid; }
  .file .item-end { gap: 0; }
  .file + .file::before { left: 70px; }

  /* ---------- Inbox tabs & Files library ---------- */
  .inbox-tabs { display: flex; align-items: center; gap: 10px; margin-bottom: 18px; }
  .files-rail-foot { margin-top: 10px; }
  .files-rail-btn { width: 100%; justify-content: space-between; height: 38px; }
  .files-rail-btn .muted { font-weight: 500; color: var(--ink-3); font-variant-numeric: tabular-nums; }
  .files-attach-banner {
    display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap;
    padding: 11px 14px; margin-bottom: 14px; border-radius: var(--r-md);
    background: var(--accent-soft); box-shadow: inset 0 0 0 1px var(--accent-line); font-size: 14px;
  }
  .files-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-bottom: 12px; }
  .files-summary { font-size: 13.5px; color: var(--ink-2); font-variant-numeric: tabular-nums; }
  .files-head-actions { display: flex; align-items: center; gap: 8px; }
  .files-toolbar { margin-bottom: 10px; }
  .files-controls { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; margin-bottom: 14px; }
  .files-selects { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; flex: 1 1 340px; min-width: 0; }
  .files-selects select.field { min-height: 36px; height: 36px; padding: 0 30px 0 10px; font-size: 13.5px; border-radius: var(--r-sm); }
  .files-view-toggle { flex: none; }
  .files-view-toggle .seg-btn { width: 34px; padding: 0; justify-content: center; }
  .files-active-filters { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; margin-bottom: 14px; }
  .files-browser { min-height: 180px; border-radius: var(--r-lg); transition: background var(--t-fast) var(--ease), box-shadow var(--t-fast) var(--ease); }
  .files-browser.over { background: var(--accent-soft); box-shadow: inset 0 0 0 2px var(--accent); padding: 8px; }
  .files-group + .files-group { margin-top: 22px; }
  .files-group-h {
    display: flex; align-items: baseline; justify-content: space-between; gap: 10px;
    margin: 0 4px 10px; font-size: 14px; font-weight: 650; color: var(--ink-2); letter-spacing: -0.01em;
  }
  .files-group-h .muted { font-weight: 500; font-size: 12.5px; color: var(--ink-3); font-variant-numeric: tabular-nums; }
  .file-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); gap: 10px; }
  .file-tile {
    position: relative; aspect-ratio: 1; border-radius: var(--r-md); overflow: hidden;
    background: var(--panel-2); box-shadow: 0 0 0 1px var(--line);
    transition: transform var(--t-fast) var(--ease), box-shadow var(--t-fast) var(--ease);
  }
  .file-tile:hover { box-shadow: var(--lift), 0 0 0 1px var(--line-2); }
  .file-tile.selected { box-shadow: 0 0 0 2.5px var(--accent); }
  .tile-open {
    display: block; width: 100%; height: 100%; padding: 0; border: 0;
    background: transparent; text-align: left; color: inherit; position: relative;
  }
  .tile-open img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .tile-doc {
    width: 100%; height: 100%; padding: 12px 10px;
    display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px;
    text-align: center; background: var(--panel);
  }
  .file-tile .tile-fallback { display: none; }
  .file-tile.is-broken img { display: none; }
  .file-tile.is-broken .tile-fallback { display: flex; }
  .tile-doc-ico {
    width: 38px; height: 38px; border-radius: 10px; display: grid; place-items: center;
    background: var(--panel-2); color: var(--accent); border: 1px solid var(--line);
  }
  .tile-ext {
    display: inline-flex; padding: 1px 6px; border-radius: 5px;
    background: var(--hover); color: var(--ink-2);
    font-family: var(--mono); font-size: 10.5px; font-weight: 700; letter-spacing: 0.03em;
  }
  .tile-doc-name {
    font-size: 12px; font-weight: 600; color: var(--ink); line-height: 1.3;
    overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical;
    overflow-wrap: anywhere; max-width: 100%;
  }
  .tile-doc-size { font-size: 11px; color: var(--ink-3); font-variant-numeric: tabular-nums; }
  .tile-scrim {
    position: absolute; left: 0; right: 0; bottom: 0; padding: 20px 36px 7px 8px;
    background: linear-gradient(transparent, rgba(14, 18, 33, 0.8)); color: #fff;
    opacity: 0; transition: opacity var(--t-fast) var(--ease); pointer-events: none;
  }
  .file-tile:hover .tile-scrim, .file-tile:focus-within .tile-scrim { opacity: 1; }
  .tile-scrim-name { font-size: 11.5px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .tile-scrim-meta { font-size: 10.5px; opacity: 0.86; font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .file-badge {
    position: absolute; top: 7px; right: 7px; z-index: 2; padding: 2px 6px; border-radius: 5px;
    background: rgba(14, 18, 33, 0.72); color: #fff;
    font-size: 10px; font-weight: 650; letter-spacing: 0.02em; pointer-events: none;
  }
  .file-check {
    position: absolute; top: 7px; left: 7px; z-index: 3;
    width: 24px; height: 24px; padding: 0;
    border: 1.5px solid rgba(255, 255, 255, 0.88); border-radius: 50%;
    background: rgba(14, 18, 33, 0.5); color: #fff; display: grid; place-items: center;
    opacity: 0; transition: opacity var(--t-fast) var(--ease), background var(--t-fast) var(--ease), border-color var(--t-fast) var(--ease);
  }
  .file-tile:hover .file-check, .file-tile:focus-within .file-check, .select-mode .file-check, .file-tile.selected .file-check { opacity: 1; }
  .file-tile.selected .file-check { background: var(--accent); border-color: var(--accent); color: var(--accent-ink); }
  .tile-copy {
    position: absolute; right: 7px; bottom: 7px; z-index: 3;
    width: 26px; height: 26px; padding: 0; border: 0; border-radius: 6px;
    background: rgba(14, 18, 33, 0.72); color: #fff; display: grid; place-items: center;
    opacity: 0; transition: opacity var(--t-fast) var(--ease), background var(--t-fast) var(--ease);
  }
  .file-tile:hover .tile-copy, .file-tile:focus-within .tile-copy { opacity: 1; }
  .tile-copy:hover { background: var(--accent); color: var(--accent-ink); }
  .select-mode .tile-copy { display: none; }
  .row-check {
    width: 22px; height: 22px; padding: 0; flex: none;
    border: 1.5px solid var(--line-2); border-radius: 50%;
    background: var(--panel); color: var(--accent-ink); display: none; place-items: center;
  }
  .select-mode .row-check { display: grid; }
  .item.file.selected { background: var(--accent-soft); }
  .item.file.selected .row-check { background: var(--accent); border-color: var(--accent); }
  .files-more {
    display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap;
    margin-top: 16px; padding: 4px 2px; font-size: 13px; color: var(--ink-3); font-variant-numeric: tabular-nums;
  }
  .bulk-bar {
    position: fixed; z-index: 35; left: 50%; bottom: calc(20px + var(--safe-b)); transform: translateX(-50%);
    max-width: min(560px, calc(100vw - 24px));
    display: flex; align-items: center; gap: 8px; flex-wrap: wrap;
    padding: 9px 10px 9px 14px; border-radius: 16px;
    background: var(--panel); box-shadow: var(--float);
    animation: rise var(--t-med) var(--ease-out);
  }
  .bulk-bar-count { font-size: 13.5px; font-weight: 600; color: var(--ink); font-variant-numeric: tabular-nums; margin-right: 4px; white-space: nowrap; }
  .file-stage {
    margin-bottom: 16px; border-radius: var(--r-lg); background: var(--panel-2);
    box-shadow: inset 0 0 0 1px var(--line); overflow: hidden;
    display: grid; place-items: center; min-height: 180px; padding: 12px;
  }
  .file-stage img { max-width: 100%; max-height: 360px; border-radius: var(--r-sm); object-fit: contain; display: block; }
  .file-stage video { width: 100%; max-height: 360px; border-radius: var(--r-sm); background: #000; }
  .file-stage audio { width: 100%; max-width: 100%; }
  .stage-fallback { display: none; flex-direction: column; align-items: center; justify-content: center; gap: 8px; padding: 28px 16px; text-align: center; }
  .stage-fallback.always { display: flex; }
  .file-stage.is-broken img { display: none; }
  .file-stage.is-broken .stage-fallback { display: flex; }
  .file-drawer-title { font-size: 18px; font-weight: 650; letter-spacing: -0.02em; overflow-wrap: anywhere; margin-bottom: 10px; }
  .file-drawer-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 16px; }
  .file-drawer-attach { display: flex; gap: 8px; align-items: center; margin-top: 8px; }
  .file-drawer-attach .field { flex: 1; min-width: 0; min-height: 36px; height: 36px; padding: 0 32px 0 10px; font-size: 14px; }

  /* ---------- Chat & people rows ---------- */
  .row-list .item { min-height: 66px; }
  @media (max-width: 520px) {
    .row-list .item.chat { flex-wrap: wrap; row-gap: 6px; padding-bottom: 12px; }
    .row-list .item.chat .item-main { flex-basis: 100%; padding-bottom: 0; margin-bottom: 0; }
    .row-list .item.chat .item-end { margin-left: 52px; }
    .row-list .item.chat .policy { height: 36px; }
  }

  /* ---------- Drawer ---------- */
  .scrim {
    position: fixed; inset: 0; z-index: 40; background: var(--scrim);
    opacity: 0; pointer-events: none; transition: opacity var(--t-med) var(--ease);
    -webkit-backdrop-filter: blur(2px); backdrop-filter: blur(2px);
  }
  .scrim.open { opacity: 1; pointer-events: auto; }
  .drawer {
    position: fixed; z-index: 50; top: 10px; right: 10px; bottom: 10px;
    width: min(480px, calc(100vw - 20px));
    display: flex; flex-direction: column;
    background: var(--bg); border-radius: var(--r-xl); box-shadow: var(--float);
    transform: translateX(calc(100% + 24px)); visibility: hidden;
    transition: transform var(--t-slow) var(--ease-out), visibility 0s linear var(--t-slow);
    overflow: hidden;
  }
  .drawer.open { transform: none; visibility: visible; transition: transform var(--t-slow) var(--ease-out), visibility 0s; }
  .drawer-bar {
    display: flex; align-items: center; gap: 6px; flex: none;
    padding: 10px 10px 6px;
  }
  .drawer-bar .grow { flex: 1; }
  .drawer-body { flex: 1; overflow-y: auto; overscroll-behavior: contain; padding: 0 18px 28px; -webkit-overflow-scrolling: touch; }
  .drawer-body.swap { animation: rise var(--t-med) var(--ease-out); }
  .hero { display: flex; flex-direction: column; align-items: center; text-align: center; padding: 4px 0 22px; }
  .hero h2 { margin-top: 12px; font-size: 22px; line-height: 1.2; font-weight: 650; letter-spacing: -0.02em; overflow-wrap: anywhere; }
  .hero-sub { margin-top: 3px; color: var(--ink-2); font-size: 14px; overflow-wrap: anywhere; }
  .hero-desc { margin-top: 10px; color: var(--ink-2); font-size: 14px; max-width: 40ch; }
  .dsec { margin-top: 22px; }
  .dsec-h { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin: 0 4px 8px; font-size: 13px; font-weight: 650; color: var(--ink-2); }
  .dsec-h .muted { font-weight: 500; color: var(--ink-3); }
  .kv { background: var(--panel); border-radius: var(--r-md); box-shadow: 0 0 0 1px var(--line); }
  .kv-row { display: flex; align-items: center; gap: 12px; min-height: 46px; padding: 6px 6px 6px 14px; }
  .kv-row + .kv-row { border-top: 1px solid var(--line); }
  .kv-k { flex: none; width: 92px; font-size: 13.5px; color: var(--ink-2); }
  .kv-v { flex: 1; min-width: 0; font-size: 14px; overflow-wrap: anywhere; }
  .kv-v > .btn { margin-inline-start: 4px; }
  .kv-v.mono { font-size: 12.5px; }
  .kv-v.none { color: var(--ink-3); }
  .chips { display: flex; flex-wrap: wrap; gap: 6px; }
  .roster { margin-top: 8px; max-height: 420px; overflow-y: auto; }
  .roster .item { min-height: 54px; padding: 7px 12px; }
  .roster .item + .item::before { left: 56px; }
  .roster .item-main { margin: -7px -12px; padding: 7px 12px; }
  .roster div.item-main { cursor: default; }
  .memory { background: var(--panel); border-radius: var(--r-md); box-shadow: 0 0 0 1px var(--line); padding: 14px; }
  .memory-foot { display: flex; align-items: center; justify-content: flex-end; gap: 10px; margin-top: 14px; }
  .memory-foot .hint { margin: 0 auto 0 0; }

  /* ---------- Automations ---------- */
  .auto-tabs { display: flex; align-items: center; gap: 10px; margin-bottom: 16px; }
  .auto-tabs .seg { flex: 0 1 auto; }
  .auto-tabs .btn { margin-left: auto; }
  .log .item { min-height: 54px; }
  .log .item + .item::before { left: 36px; }
  .log-dot { width: 8px; height: 8px; margin: 0 2px 0 4px; border-radius: 50%; flex: none; }
  .log-dot.ok { background: var(--ok); }
  .log-dot.bad { background: var(--danger); }

  /* ---------- Settings ---------- */
  .settings { max-width: 760px; }
  .group { margin-bottom: 30px; }
  .group-h { margin: 0 4px 4px; font-size: 17px; font-weight: 650; letter-spacing: -0.015em; }
  .group-d { margin: 0 4px 12px; font-size: 14px; color: var(--ink-2); max-width: 62ch; }
  .panel { background: var(--panel); border-radius: var(--r-lg); box-shadow: var(--lift), 0 0 0 1px var(--line); padding: 16px; }
  .panel + .panel { margin-top: 10px; }
  .acct { display: flex; align-items: center; gap: 14px; }
  .acct-ico { width: 44px; height: 44px; border-radius: 13px; flex: none; display: grid; place-items: center; background: var(--panel-2); color: var(--ink-3); box-shadow: inset 0 0 0 1px var(--line); }
  .acct-ico.ok { background: var(--ok-soft); color: var(--ok); box-shadow: none; }
  .acct-ico.warn { background: var(--warn-soft); color: var(--warn); box-shadow: none; }
  .acct-ico.bad { background: var(--danger-soft); color: var(--danger); box-shadow: none; }
  .acct-title { font-weight: 650; font-size: 15.5px; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
  .acct-sub { font-size: 13.5px; color: var(--ink-2); }
  .actions { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 14px; }
  .inline-form { display: flex; gap: 8px; align-items: center; }
  .inline-form .field { flex: 1; min-width: 0; }
  .urlbar {
    display: flex; align-items: center; gap: 8px;
    padding: 5px 5px 5px 14px; border-radius: var(--r-md);
    background: var(--panel-2); box-shadow: inset 0 0 0 1px var(--line);
  }
  .urlbar code { flex: 1; min-width: 0; overflow-x: auto; white-space: nowrap; font-size: 13px; color: var(--ink); scrollbar-width: none; }
  .urlbar code::-webkit-scrollbar { display: none; }
  .guide-tabs { margin: 16px 0 6px; }
  .steps { margin: 0; padding: 0; list-style: none; counter-reset: s; }
  .steps li { position: relative; counter-increment: s; padding: 10px 0 10px 36px; font-size: 14.5px; color: var(--ink-2); }
  .steps li + li { border-top: 1px solid var(--line); }
  .steps li::before {
    content: counter(s); position: absolute; left: 0; top: 10px;
    width: 24px; height: 24px; border-radius: 50%;
    display: grid; place-items: center;
    background: var(--accent-soft); color: var(--accent); font-size: 12.5px; font-weight: 700;
  }
  .steps strong { color: var(--ink); font-weight: 600; }
  .steps code { color: var(--ink); background: var(--panel-2); padding: 1px 5px; border-radius: 4px; overflow-wrap: anywhere; }
  .guide-body { animation: rise var(--t-med) var(--ease-out); }
  .import-row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
  .import-row .field { flex: 1 1 220px; }
  .progress { margin-top: 14px; }
  .progress-track { height: 6px; border-radius: 3px; background: var(--hover); overflow: hidden; }
  .progress-fill { height: 100%; width: 0; border-radius: 3px; background: var(--accent); transition: width var(--t-med) var(--ease); }
  .progress.indeterminate .progress-fill { width: 35%; animation: indet 1.2s var(--ease) infinite; }
  @keyframes indet { 0% { transform: translateX(-100%); } 100% { transform: translateX(300%); } }
  .progress-label { margin-top: 8px; font-size: 13.5px; color: var(--ink-2); font-variant-numeric: tabular-nums; }
  .result { margin-top: 14px; display: flex; flex-wrap: wrap; gap: 6px; }
  .result .chip { height: auto; min-height: 20px; white-space: normal; }
  .result.err { color: var(--danger); font-size: 14px; }

  .star {
    display: flex; align-items: center; gap: 10px;
    padding: 10px 10px 10px 12px; margin: 0 0 8px;
    border-radius: var(--r-md); background: var(--panel); box-shadow: 0 0 0 1px var(--line);
    font-size: 13px; color: var(--ink-2);
    transition: opacity var(--t-med) var(--ease), transform var(--t-med) var(--ease);
  }
  .star.dismissing { opacity: 0; transform: translateY(6px); }
  .star-ico { color: var(--warn); flex: none; }
  .star-copy { flex: 1; min-width: 0; line-height: 1.35; }
  .star-copy a { display: block; font-weight: 600; color: var(--ink); text-decoration: none; }
  .star-copy a:hover { color: var(--accent); }
  .star-x { width: 26px; height: 26px; flex: none; border: 0; border-radius: 6px; background: transparent; color: var(--ink-3); display: grid; place-items: center; }
  .star-x:hover { background: var(--hover); color: var(--ink); }
  .star-settings { display: none; margin-bottom: 30px; }
  .foot {
    display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap;
    padding: 18px 4px 0; border-top: 1px solid var(--line);
    font-size: 13px; color: var(--ink-3);
  }
  .foot nav { display: flex; gap: 16px; }
  .foot a { color: var(--ink-2); text-decoration: none; }
  .foot a:hover { color: var(--accent); }

  /* ---------- Modals ---------- */
  .modal {
    position: fixed; inset: 0; z-index: 60;
    display: grid; place-items: center; padding: 20px;
    background: var(--scrim);
    -webkit-backdrop-filter: blur(3px); backdrop-filter: blur(3px);
    opacity: 0; visibility: hidden;
    transition: opacity var(--t-med) var(--ease), visibility 0s linear var(--t-med);
  }
  .modal.open { opacity: 1; visibility: visible; transition: opacity var(--t-med) var(--ease), visibility 0s; }
  .sheet {
    width: 100%; max-width: 500px; max-height: calc(100dvh - 40px);
    display: flex; flex-direction: column;
    background: var(--panel); border-radius: var(--r-xl); box-shadow: var(--float);
    transform: translateY(12px) scale(0.98);
    transition: transform var(--t-slow) var(--ease-out);
  }
  .modal.open .sheet { transform: none; }
  .sheet.narrow { max-width: 400px; }
  .sheet-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 18px 18px 4px 22px; }
  .sheet-head h2 { font-size: 19px; font-weight: 650; letter-spacing: -0.02em; }
  .sheet-body { padding: 10px 22px 4px; overflow-y: auto; overscroll-behavior: contain; }
  .sheet-foot { display: flex; justify-content: flex-end; gap: 8px; padding: 16px 22px 20px; }
  .sheet form { display: contents; }
  .confirm-text { color: var(--ink-2); font-size: 14.5px; }
  .qr { display: flex; flex-direction: column; align-items: center; text-align: center; padding: 6px 0 12px; }
  .qr-frame { width: min(236px, 100%); aspect-ratio: 1; padding: 8px; border-radius: var(--r-lg); background: #fff; box-shadow: 0 0 0 1px var(--line); animation: rise var(--t-slow) var(--ease-out); }
  .qr-frame svg { display: block; width: 100%; height: 100%; }
  .qr-frame.skel { height: auto; margin: 0; background-color: var(--hover); }
  .qr-steps { margin-top: 16px; font-size: 14px; color: var(--ink-2); max-width: 32ch; }
  .qr-steps strong { color: var(--ink); }
  .picker { border: 1px solid var(--line-2); border-radius: var(--r-sm); background: var(--panel); }
  .picker > summary {
    list-style: none; cursor: pointer; display: flex; align-items: center; justify-content: space-between;
    min-height: 42px; padding: 0 12px; font-size: 15px;
  }
  .picker > summary::-webkit-details-marker { display: none; }
  .picker > summary svg { color: var(--ink-3); transition: transform var(--t-fast) var(--ease); }
  .picker[open] > summary svg { transform: rotate(180deg); }
  .picker-body { border-top: 1px solid var(--line); padding: 8px; }
  .picker-body .field { min-height: 36px; font-size: 16px; margin-bottom: 6px; }
  .picker-opts { max-height: 200px; overflow-y: auto; }
  .opt { display: flex; align-items: center; gap: 10px; padding: 8px 6px; border-radius: var(--r-xs); font-size: 14.5px; cursor: pointer; }
  .opt:hover { background: var(--hover); }
  .opt input { width: 17px; height: 17px; accent-color: var(--accent); flex: none; margin: 0; }
  .adv { margin-top: 14px; }
  .adv > summary { cursor: pointer; font-size: 13.5px; font-weight: 600; color: var(--ink-2); list-style: none; display: inline-flex; align-items: center; gap: 6px; }
  .adv > summary::-webkit-details-marker { display: none; }
  .adv > summary svg { transition: transform var(--t-fast) var(--ease); }
  .adv[open] > summary svg { transform: rotate(90deg); }

  /* ---------- Toast ---------- */
  .toast {
    position: fixed; z-index: 80; left: 50%; bottom: calc(24px + var(--safe-b));
    max-width: min(440px, calc(100vw - 32px));
    display: flex; align-items: center; gap: 10px;
    padding: 11px 16px; border-radius: 14px;
    background: var(--ink); color: var(--bg);
    font-size: 14px; font-weight: 550; line-height: 1.35;
    box-shadow: 0 12px 32px -8px rgba(0, 0, 0, 0.4);
    transform: translate(-50%, 16px); opacity: 0; pointer-events: none;
    transition: transform var(--t-med) var(--ease-out), opacity var(--t-med) var(--ease);
  }
  .toast.show { transform: translate(-50%, 0); opacity: 1; }
  .toast.error::before { content: ""; width: 8px; height: 8px; border-radius: 50%; flex: none; background: var(--danger); }

  /* ---------- Tablet: icon rail ---------- */
  @media (max-width: 1100px) {
    .inbox { grid-template-columns: minmax(0, 1fr) 300px; gap: 22px; }
  }
  @media (max-width: 1023px) and (min-width: 700px) {
    .app { grid-template-columns: 76px minmax(0, 1fr); }
    .rail { padding: 16px 12px 14px; align-items: center; }
    .brand { padding: 2px 0 18px; }
    .brand-name, .nav-label, .conn-text { display: none; }
    .nav-item { width: 46px; height: 44px; justify-content: center; padding: 0; }
    .nav-item .count { position: absolute; top: 3px; right: 1px; min-width: 18px; height: 18px; font-size: 10.5px; padding: 0 5px; }
    .conn { justify-content: center; padding: 12px; }
    .rail-foot { flex-direction: column; border-top: 0; }
    .theme-seg { flex-direction: column; flex: none; }
    .theme-seg button { width: 32px; }
    .rail .star { display: none !important; }
    .star-settings { display: flex; }
    .main { padding: 0 max(24px, var(--safe-r)) 56px 24px; }
    .inbox { grid-template-columns: minmax(0, 1fr); }
    .side { position: static; }
  }

  /* ---------- Phone ---------- */
  @media (max-width: 699px) {
    .app { display: block; padding-bottom: calc(64px + var(--safe-b)); }
    .rail { display: none; }
    .topbar {
      position: sticky; top: 0; z-index: 30;
      display: flex; align-items: center; justify-content: space-between; gap: 8px;
      padding: calc(8px + var(--safe-t)) max(10px, var(--safe-r)) 8px max(14px, var(--safe-l));
      background: var(--glass);
      -webkit-backdrop-filter: saturate(1.8) blur(18px); backdrop-filter: saturate(1.8) blur(18px);
      border-bottom: 1px solid transparent;
      transition: border-color var(--t-med) var(--ease);
    }
    .topbar.scrolled { border-bottom-color: var(--line); }
    .topbar .brand { padding: 0; gap: 9px; }
    .topbar .brand-name { font-size: 15px; }
    .topbar-actions { display: flex; align-items: center; gap: 2px; }
    .topbar-actions form { margin: 0; }
    .tabbar {
      position: fixed; z-index: 30; left: 0; right: 0; bottom: 0;
      display: grid; grid-template-columns: repeat(5, 1fr);
      padding: 6px max(6px, var(--safe-r)) calc(6px + var(--safe-b)) max(6px, var(--safe-l));
      background: var(--glass);
      -webkit-backdrop-filter: saturate(1.8) blur(18px); backdrop-filter: saturate(1.8) blur(18px);
      border-top: 1px solid var(--line);
    }
    .tab {
      position: relative; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 3px;
      min-height: 50px; border: 0; border-radius: var(--r-sm); background: transparent;
      color: var(--ink-3); font-size: 10.5px; font-weight: 600; letter-spacing: 0.01em;
      transition: color var(--t-fast) var(--ease);
    }
    .tab svg { transition: transform var(--t-med) var(--ease-out); }
    .tab.active { color: var(--accent); }
    .tab.active svg { transform: translateY(-1px) scale(1.06); }
    .tab:active svg { transform: scale(0.9); }
    .tab .count { position: absolute; top: 2px; left: calc(50% + 6px); min-width: 17px; height: 17px; font-size: 10px; padding: 0 5px; }
    .main { padding: 0 max(14px, var(--safe-r)) 32px max(14px, var(--safe-l)); }
    .page-head { padding: 14px 0 14px; align-items: center; }
    .page-title { font-size: 30px; }
    .page-actions .btn-label { display: none; }
    .toolbar { flex-direction: column; align-items: stretch; gap: 10px; }
    .search { flex: none; }
    .kbd { display: none; }
    .search .field { padding-right: 12px; }
    .seg { align-self: flex-start; }
    .inbox { grid-template-columns: minmax(0, 1fr); gap: 26px; }
    .side { position: static; }
    .files-selects { grid-template-columns: 1fr 1fr; }
    .files-selects > select:last-child { grid-column: 1 / -1; }
    .file-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; }
    .tile-scrim, .tile-copy { display: none; }
    .bulk-bar { bottom: calc(74px + var(--safe-b)); }
    .draft { padding: 14px 14px 12px; border-radius: var(--r-lg); }
    .bubble-row { padding-left: 0; }
    .draft-foot { flex-direction: column; align-items: stretch; }
    .draft-attach { flex-basis: auto; max-width: none; }
    .draft-actions { margin-left: 0; display: grid; grid-template-columns: auto 1fr 1.4fr; }
    .person .policy-static { display: none; }
    .automation-row { flex-wrap: wrap; }
    .automation-row > .item-text { flex-basis: 65%; }
    .automation-row > .item-end { margin-left: auto; }
    .auto-tabs { flex-wrap: wrap; }
    .auto-tabs .seg { flex: 1 1 100%; order: 2; }
    .auto-tabs .btn { position: absolute; right: max(14px, var(--safe-r)); margin-top: -62px; }
    .split { grid-template-columns: 1fr; }
    .star-settings { display: flex; }
    .inline-form { flex-direction: column; align-items: stretch; }
    .kv-k { width: 80px; }

    .drawer {
      top: 0; right: 0; bottom: 0; width: 100%; border-radius: 0;
      padding-top: var(--safe-t); padding-bottom: var(--safe-b);
    }
    .drawer-body { padding: 0 max(16px, var(--safe-r)) 32px max(16px, var(--safe-l)); }
    .modal { align-items: end; padding: 0; }
    .sheet {
      max-width: none; max-height: calc(100dvh - 24px - var(--safe-t));
      border-radius: var(--r-xl) var(--r-xl) 0 0;
      transform: translateY(100%);
      padding-bottom: var(--safe-b);
    }
    .sheet.narrow { max-width: none; }
    .sheet-head { padding: 16px max(14px, var(--safe-r)) 2px max(18px, var(--safe-l)); }
    .sheet-head::before {
      content: ""; position: absolute; left: 50%; top: 7px; width: 36px; height: 4px; border-radius: 2px;
      background: var(--line-2); transform: translateX(-50%);
    }
    .sheet { position: relative; }
    .sheet-body { padding: 10px max(18px, var(--safe-r)) 4px max(18px, var(--safe-l)); }
    .sheet-foot { padding: 14px max(18px, var(--safe-r)) 16px max(18px, var(--safe-l)); }
    .sheet-foot .btn { flex: 1; }
    .toast { bottom: calc(76px + var(--safe-b)); }
  }
  @media (max-width: 360px) {
    .main { padding-left: max(10px, var(--safe-l)); padding-right: max(10px, var(--safe-r)); }
    .page-title { font-size: 27px; }
    .seg-btn { gap: 4px; padding-inline: 6px; font-size: 12px; }
    .seg-n { font-size: 11px; }
    .item { padding: 10px 12px; gap: 10px; }
    .item-main { margin: -10px -12px; padding: 10px 12px; gap: 10px; }
    .avatar { width: 36px; height: 36px; font-size: 13px; }
    .item + .item::before { left: 58px; }
    .row-list .item.chat .item-end { margin-left: 46px; }
    .draft-actions { grid-template-columns: 1fr 1fr; }
    .draft-actions .btn-quiet { grid-column: 1 / 3; order: 3; }
    .tab { font-size: 10px; }
  }

  @media (prefers-reduced-motion: reduce) {
    *, *::before, *::after {
      animation-duration: 0.01ms !important; animation-iteration-count: 1 !important;
      transition: none !important; scroll-behavior: auto !important;
    }
    .skel { animation: none; }
  }
`;
