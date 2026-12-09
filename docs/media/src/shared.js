// Shared helpers for README graphics. Plain browser JS, no build step.
const params = new URLSearchParams(location.search);
const THEME = params.get("theme") === "light" ? "light" : "dark";
document.documentElement.classList.toggle("dark", THEME === "dark");

function markSvg(size = 30, fill = "var(--accent-mark, #3355E8)") {
  return `<svg class="mark" width="${size}" height="${size}" viewBox="0 0 32 32" aria-hidden="true">
    <rect width="32" height="32" rx="9" fill="${fill}"/>
    <rect x="8.6" y="17.5" width="3.8" height="6" rx="1.9" fill="#fff"/>
    <rect x="14.1" y="13" width="3.8" height="10.5" rx="1.9" fill="#fff"/>
    <rect x="19.6" y="8.5" width="3.8" height="15" rx="1.9" fill="#fff"/>
  </svg>`;
}

const POLICY_LABEL = { ignored: "Ignored", read_only: "Read only", draft_only: "Draft only", auto_send: "Auto send" };
const POLICY_LEVEL = { ignored: 0, read_only: 1, draft_only: 2, auto_send: 3 };
function policyChip(policy, label = POLICY_LABEL[policy]) {
  return `<span class="policy" data-level="${POLICY_LEVEL[policy]}"><span class="bars"><i></i><i></i><i></i></span><span class="name">${label}</span></span>`;
}

// Same palette and initials logic as the admin UI.
const AVATAR_COLORS = ["#2C61CF", "#12795A", "#6D46BF", "#A35B06", "#136993", "#9E258E"];
function avatar(name, color, group = false, size) {
  const words = name.split(/\s+/).filter(Boolean);
  const initials = (words.length > 1 ? words[0][0] + words[1][0] : words[0].slice(0, 2)).toUpperCase();
  const st = size ? `width:${size}px;height:${size}px;font-size:${Math.round(size * 0.37)}px;` : "";
  return `<span class="av${group ? " group" : ""}" style="background:${color};${st}">${initials}</span>`;
}

// Demo draft, consistent across every graphic.
const DEMO = {
  draftId: "drf_3f9a2c1e",
  chat: "Operations",
  body: "Confirmed: Thursday at 2:30 works. I'll bring the updated rollout checklist.",
  reason: "Reply to Ops confirming Thursday 2:30",
};

// Mirrors the line structure of DraftService.postPreviewToApprovalsChat.
function previewHtml(d = DEMO, { compact = false } = {}) {
  const lines = [
    `<span class="l1">Draft ${d.draftId} -&gt; ${d.chat}</span>`,
    `"${d.body}"`,
    `Reason: ${d.reason}`,
    `React 👍 to send · ❌ to discard`,
  ];
  if (compact) lines.splice(2, 1);
  return `<div class="preview">${lines.join("\n")}</div>`;
}

function phone({ w, h, title, sub, av, thread, composer = true, cls = "" }) {
  return `<div class="phone ${cls}" style="width:${w}px;height:${h}px">
    <div class="screen">
      <div class="notch"></div>
      <div class="status"></div>
      <div class="chat-head">${av}<div><div class="t">${title}</div>${sub ? `<div class="s">${sub}</div>` : ""}</div></div>
      <div class="thread">${thread}</div>
      ${composer ? `<div class="composer"><div class="inp"></div><div class="send"></div></div>` : ""}
    </div>
  </div>`;
}

// Resolves true only when Instrument Sans actually loaded (render.mjs refuses to shoot otherwise).
window.__ready = Promise.all([
  document.fonts.load('400 16px "Instrument Sans"'),
  document.fonts.load('650 16px "Instrument Sans"'),
]).then((r) => r.every((faces) => faces.length > 0)).then(async (ok) => {
  await Promise.all([...document.images].map((img) => img.decode().catch(() => {})));
  return ok;
});
