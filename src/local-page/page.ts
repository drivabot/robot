// DrivaBot - drivabot.com
// The local page, one self-contained document: a TS string so tsc (dev) and esbuild (release) both carry it, no asset copy.
// Every action posts to /api/ops/<op>; text from the robot goes in through textContent only.
// Its look follows drivabot.com's dashboard (web/src/theme.ts): its colors, and a column of folding cards, one per
// setting with its state in its header (the dashboard's SettingsHub).
export const LOCAL_PAGE_HTML = /* html */ `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark">
<title>DrivaBot robot</title>
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%2300C2FF' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M6 10h7a6 6 0 0 1 0 12H6a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2zM8 10V6M5.11 2.05A4.5 4.5 0 0 1 10.89 2.05M11 14.5v2.5M15.5 14.5v2.5'/%3E%3Ccircle cx='8' cy='5.5' r='1.5' fill='%2300C2FF' stroke='none'/%3E%3C/svg%3E">
<style>
  :root {
    --text: #E2E8F0; --text-body: rgba(255,255,255,.75); --text-subtle: rgba(255,255,255,.55); --text-soft: rgba(255,255,255,.40);
    --bg-page: #080E18; --bg-shell: #0A1020; --bg-card: rgba(255,255,255,.03); --bg-card-hi: rgba(255,255,255,.05);
    --bg-input: rgba(255,255,255,.05); --bg-raised: rgba(255,255,255,.07); --bg-raised-hi: rgba(255,255,255,.12); --bg-deep: #05080F;
    --border-dim: rgba(255,255,255,.08); --border-sep: rgba(255,255,255,.10);
    --cyan: #00C2FF; --green: #00F080; --yellow: #FFD740; --red: #FF5252; --blue: #53A6FC;
  }
  * { box-sizing: border-box; }
  body { margin: 0; font: 14px/1.5 system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    background: var(--bg-page); color: var(--text); -webkit-font-smoothing: antialiased; }
  a { color: var(--cyan); }
  header.bar { position: sticky; top: 0; z-index: 1; background: var(--bg-shell); border-bottom: 1px solid var(--border-dim); }
  header.bar > div { max-width: 640px; margin: 0 auto; padding: 10px 16px; display: flex; align-items: center; gap: 10px; }
  /* The wordmark (workspace/branding/logo.ts, wordmarkSvg): the logo for the D, "rivabot" drawn with its stroke. */
  .brand { height: 22px; width: 75.5px; display: block; overflow: visible; flex-shrink: 0; }
  .host { margin-left: auto; min-width: 0; color: var(--text-soft); font: 12px ui-monospace, monospace; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  main { max-width: 640px; margin: 0 auto; padding: 16px 16px 48px; display: flex; flex-direction: column; gap: 12px; }

  .robot { display: flex; align-items: center; gap: 12px; padding: 4px 2px 6px; }
  .robot .avatar { width: 44px; height: 44px; border-radius: 10px; display: grid; place-items: center; flex-shrink: 0;
    background: rgba(0,194,255,.10); border: 1px solid rgba(0,194,255,.30); color: var(--cyan); }
  .robot h1 { margin: 0; font-size: 18px; line-height: 1.3; overflow-wrap: anywhere; }
  .pills { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 4px; }
  .pill { display: inline-flex; align-items: center; gap: 6px; padding: 1px 9px; border-radius: 99px; font-size: 11px; font-weight: 600;
    background: var(--bg-raised); color: var(--text-subtle); }
  .pill::before { content: ''; width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
  .pill.ok { color: var(--green); background: rgba(0,240,128,.10); } .pill.bad { color: var(--red); background: rgba(255,82,82,.10); }
  .pill.warn { color: var(--yellow); background: rgba(255,215,64,.10); } .pill.info { color: var(--cyan); background: rgba(0,194,255,.10); }

  .notice { border-radius: 8px; padding: 12px 14px; border: 1px solid; display: flex; gap: 12px; align-items: flex-start; }
  .notice > svg { flex-shrink: 0; margin-top: 1px; } .notice > div { flex: 1; min-width: 0; }
  .notice.bad  { background: rgba(255,82,82,.08);  border-color: rgba(255,82,82,.35);  } .notice.bad > svg  { color: var(--red); }
  .notice.warn { background: rgba(255,215,64,.07); border-color: rgba(255,215,64,.35); } .notice.warn > svg { color: var(--yellow); }
  .notice.info { background: rgba(0,194,255,.07);  border-color: rgba(0,194,255,.35);  } .notice.info > svg { color: var(--cyan); }
  .notice h2 { margin: 0 0 2px; font-size: 14px; } .notice p { margin: 0; color: var(--text-body); font-size: 13px; }

  .card { border-radius: 8px; background: var(--bg-card); border: 1px solid var(--border-dim); }
  .card.open { border-color: var(--border-sep); }
  .card > button.head { all: unset; box-sizing: border-box; width: 100%; padding: 10px 12px; display: flex; align-items: center; gap: 12px;
    min-height: 56px; cursor: pointer; border-radius: 8px; }
  .card > button.head:hover { background: var(--bg-card-hi); } .card > button.head:focus-visible { outline: 2px solid var(--cyan); }
  .head .t { flex: 1; min-width: 0; } .head .title { font-weight: 600; }
  .head .status { font-size: 12px; color: var(--text-soft); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .head .status.ok { color: var(--green); } .head .status.bad { color: var(--red); } .head .status.warn { color: var(--yellow); }
  .head .chev { transition: transform 150ms; flex-shrink: 0; color: var(--text-soft); } .card.open .chev { transform: rotate(180deg); }
  .card > .body { padding: 0 12px 14px; display: flex; flex-direction: column; gap: 10px; }
  .card:not(.open) > .body { display: none; }
  .card.open > .body { border-top: 1px solid var(--border-dim); padding-top: 12px; }
  .stack { display: flex; flex-direction: column; gap: 10px; }
  .card.hero { padding: 14px; border-color: rgba(0,194,255,.35); background: rgba(0,194,255,.05); }

  .desc { margin: 0; font-size: 12px; color: var(--text-subtle); }
  .lock { font-size: 12px; color: var(--yellow); display: flex; gap: 6px; align-items: center; }
  dl { display: grid; grid-template-columns: max-content 1fr; gap: 6px 16px; margin: 0; font-size: 13px; }
  dt { color: var(--text-soft); } dd { margin: 0; overflow-wrap: anywhere; }
  .ok { color: var(--green); } .bad { color: var(--red); } .muted { color: var(--text-subtle); }
  .code { font: 700 34px/1 ui-monospace, monospace; letter-spacing: 4px; color: var(--cyan); margin: 4px 0; }
  label { display: block; margin: 0 0 4px; color: var(--text-subtle); font-size: 12px; }
  input { width: 100%; padding: 8px 10px; border: 1px solid var(--border-sep); border-radius: 6px; background: var(--bg-input); color: var(--text); font: inherit; }
  input:focus { outline: none; border-color: var(--cyan); }
  .row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
  button, .button { padding: 7px 14px; border-radius: 6px; border: 0; background: var(--bg-raised); color: var(--text); font-family: inherit; font-size: 13px; font-weight: 600; line-height: 1.4; cursor: pointer; text-decoration: none; display: inline-flex; align-items: center; gap: 6px; }
  button:hover, .button:hover { background: var(--bg-raised-hi); }
  .primary { background: var(--cyan); color: #04111C; } .primary:hover { background: var(--cyan); filter: brightness(1.1); }
  .danger { background: rgba(255,82,82,.12); color: var(--red); } .danger:hover { background: rgba(255,82,82,.2); }
  button:disabled { opacity: .45; cursor: default; filter: none; }
  .seg { display: inline-flex; padding: 3px; gap: 3px; border-radius: 8px; background: var(--bg-input); align-self: flex-start; }
  .seg button { background: transparent; color: var(--text-subtle); padding: 5px 12px; font-weight: 500; }
  .seg button[aria-pressed="true"] { background: var(--bg-raised-hi); color: var(--text); }
  ul.pick { list-style: none; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 4px; } ul.pick:empty { display: none; }
  ul.pick button, ul.pick a { width: 100%; justify-content: flex-start; font-weight: 500; background: var(--bg-input); }
  .msg { white-space: pre-wrap; font-size: 13px; } .msg:empty { display: none; } [hidden] { display: none !important; }
  pre { max-height: 360px; overflow: auto; font: 11px/1.5 ui-monospace, monospace; background: var(--bg-deep); padding: 10px; border-radius: 6px;
    white-space: pre-wrap; margin: 0; border: 1px solid var(--border-dim); }

  .ways { display: flex; flex-direction: column; gap: 10px; }
  .way { display: flex; gap: 10px; align-items: flex-start; } .way .n { flex-shrink: 0; width: 20px; height: 20px; border-radius: 50%;
    background: var(--bg-raised); display: grid; place-items: center; font-size: 11px; font-weight: 700; color: var(--text-subtle); margin-top: 1px; }
  .way p { margin: 0; font-size: 13px; color: var(--text-body); } .way strong { color: var(--text); }
  .means { display: flex; flex-direction: column; gap: 6px; }
  .mean { background: var(--bg-card-hi); border: 1px solid var(--border-dim); border-radius: 8px; padding: 10px; display: flex; flex-direction: column; gap: 8px; }
  .or { display: flex; align-items: center; gap: 8px; font-size: 11px; font-weight: 700; color: var(--text-soft); text-transform: uppercase; letter-spacing: .5px; }
  .or::before, .or::after { content: ''; flex: 1; height: 1px; background: var(--border-dim); }
  kbd { font: 600 11px ui-monospace, monospace; padding: 1px 5px; border-radius: 4px; background: var(--bg-raised); border: 1px solid var(--border-sep); }
  .header-pins { background: var(--bg-deep); border: 1px solid var(--border-dim); border-radius: 8px; padding: 10px 10px 6px; overflow-x: auto; }
  .header-pins svg { display: block; width: 100%; min-width: 300px; height: auto; }
  .icon-btn { padding: 6px; background: transparent; color: var(--text-subtle); } .icon-btn:hover { color: var(--text); }
  .opt { background: rgba(0,0,0,.18); border-radius: 6px; padding: 10px 12px; display: flex; flex-direction: column; gap: 8px; }
  .opt-h { display: flex; gap: 8px; align-items: flex-start; } .opt-h svg { flex-shrink: 0; margin-top: 2px; color: var(--text-subtle); }
  .opt-h p { margin: 0; font-size: 13px; color: var(--text-body); } .opt-h strong { color: var(--text); }
  .link { all: unset; color: var(--cyan); cursor: pointer; font-weight: 600; } .link:hover { text-decoration: underline; }
  .link:focus-visible { outline: 2px solid var(--cyan); }
  dialog { width: min(520px, calc(100vw - 24px)); max-height: calc(100vh - 24px); padding: 0; border-radius: 10px; border: 1px solid var(--border-sep);
    background: #0F1B2E; color: var(--text); }
  dialog::backdrop { background: rgba(0,0,0,.6); }
  dialog .dlg { padding: 14px 16px 16px; display: flex; flex-direction: column; gap: 12px; }
  dialog .dlg-head { display: flex; align-items: center; gap: 10px; } dialog .dlg-head h2 { margin: 0; font-size: 15px; flex: 1; }
  dialog .dlg-head > svg { color: var(--cyan); }
  .countdown { font: 700 13px ui-monospace, monospace; color: var(--cyan); }
</style>
</head>
<body>
<svg width="0" height="0" style="position:absolute" aria-hidden="true">
  <defs>
    <symbol id="i-robot" viewBox="0 0 24 24"><path d="M6 10h7a6 6 0 0 1 0 12H6a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2zM8 10V6M5.11 2.05A4.5 4.5 0 0 1 10.89 2.05M11 14.5v2.5M15.5 14.5v2.5"/><circle cx="8" cy="5.5" r="1.5" fill="currentColor" stroke="none"/></symbol>
    <symbol id="i-info" viewBox="0 0 24 24"><path d="M3 12a9 9 0 1 0 18 0a9 9 0 0 0-18 0M12 9h.01M11 12h1v4h1"/></symbol>
    <symbol id="i-link" viewBox="0 0 24 24"><path d="M9 15l6-6M11 6l.46-.54a5 5 0 0 1 7.07 7.07L18 13M13 18l-.4.54a5.07 5.07 0 0 1-7.12 0a4.97 4.97 0 0 1 0-7.07L6 11"/></symbol>
    <symbol id="i-wifi" viewBox="0 0 24 24"><path d="M12 18h.01M9.17 15.17a4 4 0 0 1 5.66 0M6.34 12.34a8 8 0 0 1 11.32 0M3.51 9.51a12 12 0 0 1 16.98 0"/></symbol>
    <symbol id="i-camera" viewBox="0 0 24 24"><path d="M15 10l4.55-2.28A1 1 0 0 1 21 8.62v6.76a1 1 0 0 1-1.45.9L15 14zM3 8a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></symbol>
    <symbol id="i-key" viewBox="0 0 24 24"><path d="M16.56 3.44l4 4a1.5 1.5 0 0 1 0 2.12l-3 3a1.5 1.5 0 0 1-2.12 0l-.34-.34l-6.8 6.8a1 1 0 0 1-.7.29H5a1 1 0 0 1-1-1v-1.6a1 1 0 0 1 .29-.7l.71-.7h2v-2h2v-2l2.44-2.44l-.34-.34a1.5 1.5 0 0 1 0-2.12l3-3a1.5 1.5 0 0 1 2.12 0zM15 9h.01"/></symbol>
    <symbol id="i-net" viewBox="0 0 24 24"><path d="M6 9a3 3 0 1 0 0-6a3 3 0 0 0 0 6zM18 21a3 3 0 1 0 0-6a3 3 0 0 0 0 6zM18 9a3 3 0 1 0 0-6a3 3 0 0 0 0 6zM6 21a3 3 0 1 0 0-6a3 3 0 0 0 0 6zM9 6h6M6 9v6M18 9v6M9 18h6"/></symbol>
    <symbol id="i-tool" viewBox="0 0 24 24"><path d="M7 10h3V7L6.5 3.5a6 6 0 0 1 8 8l6 6a2 2 0 0 1-3 3l-6-6a6 6 0 0 1-8-8z"/></symbol>
    <symbol id="i-alert" viewBox="0 0 24 24"><path d="M12 9v4M10.36 3.6L2.25 17.15a1.9 1.9 0 0 0 1.63 2.85h16.24a1.9 1.9 0 0 0 1.63-2.85L13.64 3.6a1.9 1.9 0 0 0-3.28 0zM12 16h.01"/></symbol>
    <symbol id="i-lock" viewBox="0 0 24 24"><path d="M5 13a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2zM11 16a1 1 0 1 0 2 0a1 1 0 0 0-2 0M8 11V7a4 4 0 1 1 8 0v4"/></symbol>
    <symbol id="i-unlock" viewBox="0 0 24 24"><path d="M5 13a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2zM11 16a1 1 0 1 0 2 0a1 1 0 0 0-2 0M8 11V7a4 4 0 0 1 8 0"/></symbol>
    <symbol id="i-chev" viewBox="0 0 24 24"><path d="M6 9l6 6l6-6"/></symbol>
    <symbol id="i-x" viewBox="0 0 24 24"><path d="M18 6L6 18M6 6l12 12"/></symbol>
  </defs>
</svg>

<header class="bar"><div>
  <svg class="brand" role="img" aria-label="DrivaBot" viewBox="2.8 0 79.4 24" fill="none" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><g stroke="#00C2FF"><path d="M6 10h7a6 6 0 0 1 0 12H6a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2z"/><path d="M8 10V6"/><circle cx="8" cy="5.5" r="1.5" fill="#00C2FF" stroke="none"/><path d="M5.11 2.05A4.5 4.5 0 0 1 10.89 2.05"/><path d="M11 14.5v2.5"/><path d="M15.5 14.5v2.5"/></g><g stroke="#00C2FF"><path d="M22.5 22V14"/><path d="M22.5 18a4 4 0 0 1 4-4h0.5"/></g><g stroke="#00C2FF"><path d="M30 14v8"/><circle cx="30" cy="10.5" r="1.5" fill="#00C2FF" stroke="none"/></g><g stroke="#00C2FF"><path d="M33.5 14l3.5 8 3.5-8"/></g><g stroke="#00C2FF"><path d="M43.2 18a4 4 0 1 0 8 0a4 4 0 1 0-8 0"/><path d="M51.2 14v8"/></g><g stroke="currentColor"><path d="M55.1 10v12"/><path d="M55.1 10h3a3 3 0 0 1 0 6H55.1"/><path d="M55.1 16h3.5a3 3 0 0 1 0 6H55.1"/></g><g stroke="currentColor"><path d="M65.1 18a4 4 0 1 0 8 0a4 4 0 1 0-8 0"/></g><g stroke="currentColor"><path d="M77.5 11v8a3 3 0 0 0 3 3h0.5"/><path d="M76 14h4.5"/></g></svg>
  <span class="host" id="host"></span>
  <button type="button" class="icon-btn" data-open-maintenance title="Maintenance" aria-label="Maintenance"><svg width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><use href="#i-tool"/></svg></button>
</div></header>

<main>
  <div class="robot">
    <div class="avatar"><svg width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><use href="#i-robot"/></svg></div>
    <div style="min-width:0">
      <h1 id="title">DrivaBot robot</h1>
      <div class="pills" id="pills"><span class="pill">Loading…</span></div>
    </div>
  </div>

  <section class="notice bad" id="replaced" hidden>
    <svg width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><use href="#i-alert"/></svg>
    <div>
      <h2>Disconnected: identity used elsewhere</h2>
      <p>Another device or process connected with this robot's identity (a copied SD card, a second install) and took its place. Stop the other one, then restart this robot.</p>
    </div>
  </section>

  <section class="notice warn" id="jumper-left" hidden>
    <svg width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><use href="#i-alert"/></svg>
    <div>
      <h2>Maintenance jumper left in place</h2>
      <p>Pins 34 and 36 are shorted: remove the jumper, or it opens a maintenance window at every start.</p>
    </div>
  </section>

  <section class="notice info" id="maintenance" hidden>
    <svg width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><use href="#i-tool"/></svg>
    <div style="display:flex;flex-direction:column;gap:10px">
      <div>
        <h2>Maintenance <span class="countdown" id="maintenance-countdown"></span></h2>
        <p id="maintenance-why"></p>
      </div>
      <div class="row" id="maintenance-take-row" hidden><button type="button" class="primary" id="maintenance-take">Take control</button></div>
      <div class="row" id="maintenance-actions">
        <button type="button" id="show-logs">Show logs</button>
        <button type="button" id="identity-reset">New identity (pair again)</button>
        <button type="button" class="danger" id="factory-reset">Factory reset</button>
        <button type="button" id="leave">Leave maintenance</button>
      </div>
      <pre id="logs" hidden></pre>
      <div class="msg" id="maintenance-msg"></div>
    </div>
  </section>

  <section class="notice warn" id="locked" hidden>
    <svg width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><use href="#i-lock"/></svg>
    <div style="display:flex;flex-direction:column;gap:10px">
      <div><h2>Read-only</h2><p id="locked-why"></p></div>
      <div class="opt">
        <div class="opt-h"><svg width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><use href="#i-key"/></svg><p><strong>PIN</strong>: changes its settings (Wi-Fi, camera, PIN) from this browser for 30 minutes. Its owner sets it on drivabot.com.</p></div>
        <form id="unlock-form" class="row" hidden>
          <input id="unlock-pin" inputmode="numeric" autocomplete="off" maxlength="6" pattern="[0-9]{6}" placeholder="6-digit PIN" aria-label="PIN" style="flex:1;min-width:140px">
          <button type="submit" class="primary">Unlock</button>
        </form>
        <p class="desc" id="no-pin" hidden>No PIN set yet: its owner can set one on drivabot.com.</p>
        <div class="msg" id="unlock-msg"></div>
      </div>
      <div class="opt">
        <div class="opt-h"><svg width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><use href="#i-tool"/></svg><p><strong>Maintenance</strong>: PIN forgotten, robot unreachable, identity to redo. Needs a hand on the robot; gives every action, a new identity and a factory reset included.</p></div>
        <div><button type="button" class="link" data-open-maintenance>How to open it →</button></div>
      </div>
    </div>
  </section>

  <section class="notice info" id="unlocked" hidden>
    <svg width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><use href="#i-unlock"/></svg>
    <div class="row" style="justify-content:space-between">
      <p>Unlocked with the PIN on this browser, for 30 minutes.</p>
      <button type="button" id="lock">Lock</button>
    </div>
  </section>

  <section class="card hero" id="pairing" hidden>
    <div style="display:flex;flex-direction:column;gap:10px">
      <div><strong>Add this robot to your account</strong>
        <p class="desc">Open drivabot.com from here, or type this code there (Robots → Add a robot).</p></div>
      <div class="code" id="code"></div>
      <p class="desc" id="code-expiry"></p>
      <div class="row"><a class="button primary" id="pair-link" target="_blank" rel="noopener">Add to my account</a></div>
    </div>
  </section>

  <section class="card" data-key="status" data-icon="i-info" data-title="Status">
    <div class="body"><dl id="status"></dl></div>
  </section>

  <section class="card" data-key="wifi" data-icon="i-wifi" data-title="Wi-Fi">
    <div class="body">
      <p class="desc" id="wifi-intro"></p>
      <p class="lock" data-locked></p>
      <div data-form class="stack">
        <div class="row"><button type="button" id="wifi-scan">Show networks</button></div>
        <ul class="pick" id="wifi-found"></ul>
        <div><label for="wifi-ssid">Network</label><input id="wifi-ssid" autocomplete="off"></div>
        <div><label for="wifi-password">Password (empty for an open network)</label><input id="wifi-password" type="password" autocomplete="new-password"></div>
        <div class="row"><button type="button" class="primary" id="wifi-add">Connect</button></div>
      </div>
      <div class="msg" id="wifi-msg"></div>
    </div>
  </section>

  <section class="card" data-key="camera" data-icon="i-camera" data-title="Camera">
    <div class="body">
      <p class="desc">The camera's address and account stay on this robot, never sent to drivabot.com.</p>
      <p class="lock" data-locked></p>
      <div data-form class="stack">
        <div class="seg">
          <button type="button" data-mode="onvif" aria-pressed="true">ONVIF (video + pan / tilt)</button>
          <button type="button" data-mode="rtsp" aria-pressed="false">RTSP (video only)</button>
        </div>
        <div id="onvif-fields" class="stack">
          <div class="row"><button type="button" id="discover">Find cameras on this network</button></div>
          <ul class="pick" id="found"></ul>
          <div><label for="onvif-address">Address (http://host:port)</label><input id="onvif-address" placeholder="http://192.168.1.10:2020" autocomplete="off"></div>
          <div><label for="onvif-user">Camera account</label><input id="onvif-user" autocomplete="off"></div>
          <div><label for="onvif-password">Password</label><input id="onvif-password" type="password" autocomplete="new-password"></div>
        </div>
        <div id="rtsp-fields" hidden>
          <label for="rtsp-url">Stream (rtsp://user:password@host:554/path)</label>
          <input id="rtsp-url" type="password" autocomplete="off" placeholder="rtsp://user:password@192.168.1.10:554/stream">
        </div>
        <div class="row">
          <button type="button" id="probe">Test</button>
          <button type="button" class="primary" id="save" disabled>Save and restart</button>
        </div>
      </div>
      <div class="msg" id="camera-msg"></div>
    </div>
  </section>

  <section class="card" data-key="pin" data-icon="i-key" data-title="Page PIN">
    <div class="body">
      <p class="desc">Once the robot is paired, the PIN unlocks the settings of this page (also through its hotspot, without internet).
        Forgotten: <button type="button" class="link" data-open-maintenance>the maintenance</button>.</p>
      <p class="lock" data-locked></p>
      <div data-form class="stack">
        <div><label for="pin-new">New PIN (6 digits)</label><input id="pin-new" inputmode="numeric" autocomplete="off" maxlength="6" pattern="[0-9]{6}"></div>
        <div class="row">
          <button type="button" class="primary" id="pin-save">Save PIN</button>
          <button type="button" id="pin-remove" hidden>Remove PIN</button>
        </div>
      </div>
      <div class="msg" id="pin-msg"></div>
    </div>
  </section>

  <section class="card" data-key="robots" data-icon="i-net" data-title="Other robots on this network" hidden>
    <div class="body">
      <p class="desc">drivabot.local leads to any one of them: open the one you want.</p>
      <ul class="pick" id="robots-list"></ul>
    </div>
  </section>

</main>

<dialog id="maintenance-dialog" aria-labelledby="maintenance-dialog-title">
  <div class="dlg">
    <div class="dlg-head"><svg width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><use href="#i-tool"/></svg><h2 id="maintenance-dialog-title">Open the maintenance</h2>
      <form method="dialog"><button class="icon-btn" aria-label="Close"><svg width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><use href="#i-x"/></svg></button></form></div>
    <p class="desc">Not the PIN: the maintenance proves you are next to the robot, so it works when the PIN is forgotten or the robot
      can't reach drivabot.com, and it gives what the PIN doesn't: a new identity, a factory reset, the logs.</p>
    <div class="ways" id="ways"></div>
    <p class="desc">The window stays open 2 minutes; the first device to take control gets every action, until it leaves (or 30 minutes without using this page).</p>
  </div>
</dialog>
<script>
(() => {
  const $ = (id) => document.getElementById(id);
  const SVG = 'http://www.w3.org/2000/svg';
  let mode = 'onvif';
  let tested = null;
  let state = null;

  function icon(id, size) {
    const svg = document.createElementNS(SVG, 'svg');
    for (const [k, v] of Object.entries({ width: size, height: size, fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' })) svg.setAttribute(k, String(v));
    const use = document.createElementNS(SVG, 'use'); use.setAttribute('href', '#' + id); svg.append(use);
    return svg;
  }

  // ─── Folding cards: one open at a time, its key in the URL's hash ───────────
  const cards = {};
  document.querySelectorAll('.card[data-key]').forEach((card) => {
    const head = document.createElement('button'); head.type = 'button'; head.className = 'head';
    const t = document.createElement('span'); t.className = 't';
    const title = document.createElement('div'); title.className = 'title'; title.textContent = card.dataset.title;
    const status = document.createElement('div'); status.className = 'status'; status.textContent = '…';
    t.append(title, status);
    const chev = icon('i-chev', 16); chev.classList.add('chev');
    head.append(icon(card.dataset.icon, 20), t, chev);
    head.addEventListener('click', () => openCard(card.classList.contains('open') ? null : card.dataset.key));
    card.prepend(head);
    cards[card.dataset.key] = { card, head, status };
  });

  function openCard(key) {
    for (const k in cards) {
      const open = k === key;
      cards[k].card.classList.toggle('open', open); cards[k].head.setAttribute('aria-expanded', String(open));
    }
    history.replaceState(null, '', key ? '#' + key : location.pathname);
  }

  function cardStatus(key, text, cls) { const s = cards[key].status; s.textContent = text; s.className = 'status' + (cls ? ' ' + cls : ''); }

  /** A setting this browser may not change: its form hidden, why in its place. */
  function lockCard(key, allowed) {
    const card = cards[key].card;
    card.querySelector('[data-form]').hidden = !allowed;
    const lock = card.querySelector('[data-locked]'); lock.hidden = allowed; lock.textContent = '';
    if (allowed) return;
    lock.append(icon('i-lock', 14), document.createTextNode(state.paired
      ? 'Read-only: unlock this page above (PIN or maintenance), or change it from drivabot.com.'
      : 'Not available right now.'));
  }

  function pill(parent, text, cls) { const p = document.createElement('span'); p.className = 'pill' + (cls ? ' ' + cls : ''); p.textContent = text; parent.append(p); }

  async function call(op, input) {
    const res = await fetch('/api/ops/' + op, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input || {}) });
    const body = await res.json();
    if (body.error) throw new Error(body.error.message + (body.error.hint ? ' (' + body.error.hint + ')' : ''));
    return body;
  }

  function link(dl, label, text, href) {
    const dt = document.createElement('dt'); dt.textContent = label;
    const dd = document.createElement('dd'); const a = document.createElement('a');
    a.href = href; a.target = '_blank'; a.rel = 'noopener'; a.textContent = text;
    dd.append(a); dl.append(dt, dd);
  }

  function row(dl, label, value, cls) {
    const dt = document.createElement('dt'); dt.textContent = label;
    const dd = document.createElement('dd'); dd.textContent = value; if (cls) dd.className = cls;
    dl.append(dt, dd);
  }

  // ─── Maintenance: how to open it, the jumper first ─────────────────────────
  /**
   * The 40-pin header seen from above, USB ports on the right: even pins along the board's edge, odd ones inside.
   * The power pins mark the other end (5V at the corner, 3V3 at pin 1), the GND ones are dark; 34 and 36 are lit.
   */
  function headerPins() {
    const W = 20 * 16 + 24, H = 92, TOP = 31, BOTTOM = 47;
    const svg = document.createElementNS(SVG, 'svg'); svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    const el = (tag, attrs, text) => { const e = document.createElementNS(SVG, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); if (text) e.textContent = text; svg.append(e); return e; };
    const label = (x, y, text, fill, anchor, weight) => el('text', { x, y, fill, 'font-size': 9, 'font-weight': weight || 600, 'text-anchor': anchor || 'middle' }, text);
    const colX = (i) => 12 + i * 16 + 4;
    const SOFT = 'rgba(255,255,255,.40)', RED = '#FF5252', ORANGE = '#FF9F43', CYAN = '#00C2FF';
    const POWER = { 1: ORANGE, 17: ORANGE, 2: RED, 4: RED };
    const GND = [6, 9, 14, 20, 25, 30, 34, 39];
    label(W / 2, 10, 'Board edge', SOFT, 'middle', 400);
    el('rect', { x: 4, y: 20, width: W - 8, height: 38, rx: 4, fill: 'rgba(255,255,255,.04)', stroke: 'rgba(255,255,255,.10)' });
    el('rect', { x: colX(16) - 9, y: TOP - 9, width: 34, height: 18, rx: 5, fill: 'rgba(0,194,255,.15)', stroke: CYAN, 'stroke-width': 1.5 });
    for (let i = 0; i < 20; i++) {
      for (const [pin, y] of [[2 * i + 2, TOP], [2 * i + 1, BOTTOM]]) {
        const hot = pin === 34 || pin === 36;
        const fill = hot ? CYAN : POWER[pin] || (GND.includes(pin) ? '#0B111C' : 'rgba(255,255,255,.25)');
        el('circle', { cx: colX(i), cy: y, r: hot ? 4.5 : 3.5, fill, stroke: GND.includes(pin) && !hot ? 'rgba(255,255,255,.35)' : 'none' });
      }
    }
    label(colX(0) + 8, TOP - 12, '5V', RED);
    label(colX(0), BOTTOM + 17, '3V3', ORANGE);
    label(colX(16) - 4, TOP - 12, '34 GND', CYAN, 'end', 700);
    label(colX(17) + 4, TOP - 12, '36 GPIO 16', CYAN, 'start', 700);
    el('circle', { cx: 14, cy: 85, r: 3.5, fill: '#0B111C', stroke: 'rgba(255,255,255,.35)' });
    label(22, 88, 'GND', SOFT, 'start', 400);
    label(W - 8, 88, 'USB ports →', SOFT, 'end', 400);
    return svg;
  }

  function text(parts) {
    const p = document.createElement('p');
    for (const part of parts) {
      if (typeof part === 'string') p.append(document.createTextNode(part));
      else { const e = document.createElement(part[0]); e.textContent = part[1]; p.append(e); }
    }
    return p;
  }

  function way(n, parts, extra) {
    const w = document.createElement('div'); w.className = 'way';
    const b = document.createElement('span'); b.className = 'n'; b.textContent = String(n);
    const body = document.createElement('div'); body.style.flex = '1'; body.style.minWidth = '0';
    body.append(text(parts)); if (extra) { extra.style.marginTop = '8px'; body.append(extra); }
    w.append(b, body); return w;
  }

  /** One way to prove a hand on the robot: a box, "or" between two. */
  function mean(parts, extra) {
    const box = document.createElement('div'); box.className = 'mean';
    box.append(text(parts)); if (extra) box.append(extra);
    return box;
  }

  let waysFor = null;
  function renderWays(m, runtime) {
    const key = runtime + '|' + m.jumperWatched;
    if (waysFor === key) return; waysFor = key;
    const means = [];
    if (m.jumperWatched) {
      const pins = document.createElement('div'); pins.className = 'header-pins'; pins.append(headerPins());
      means.push(mean([['strong', 'Short pins 34 and 36 for 3 seconds'], ', robot on (GND to GPIO 16): on the board\\'s edge, the 4th and 3rd pins from the USB end, far from the 5V ones; a jumper or a screwdriver\\'s tip across them. A jumper in place at start does it too.'], pins));
    }
    means.push(runtime === 'docker'
      ? mean([['strong', 'Start the container with '], ['kbd', 'MAINTENANCE=1'], ' in its environment.'])
      : mean([['strong', 'Put an empty file named '], ['kbd', 'drivabot-maintenance'], ' on the SD card from a PC, next to drivabot.config.json, then start the robot.']));
    const box = document.createElement('div'); box.className = 'means';
    means.forEach((e, i) => {
      if (i) { const or = document.createElement('div'); or.className = 'or'; or.textContent = 'or'; box.append(or); }
      box.append(e);
    });
    const ways = $('ways'); ways.textContent = '';
    ways.append(way(1, means.length > 1 ? [['strong', 'Prove you are next to the robot'], ', one of these:'] : [['strong', 'Prove you are next to the robot'], ':'], box));
    ways.append(way(2, ['Open this page and press ', ['strong', 'Take control'], ' within 2 minutes.']));
  }

  // ─── The maintenance dialog: how to open it; once open, the banner on top takes over ─────
  const dialog = $('maintenance-dialog');
  function openMaintenance() {
    if (state && state.maintenance.active) { dialog.close(); $('maintenance').scrollIntoView({ behavior: 'smooth' }); return; }
    if (!dialog.open) dialog.showModal();
  }
  document.querySelectorAll('[data-open-maintenance]').forEach((b) => b.addEventListener('click', openMaintenance));
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });

  function tickCountdown() {
    const m = state && state.maintenance;
    const el = $('maintenance-countdown');
    if (!m || !m.active || !m.windowUntil || m.taken) { el.textContent = ''; return; }
    const left = Math.max(0, Math.round((new Date(m.windowUntil).getTime() - Date.now()) / 1000));
    el.textContent = Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0');
  }

  async function refresh() {
    try { state = await (await fetch('/api/state')).json(); }
    catch { const p = $('pills'); p.textContent = ''; pill(p, 'Not reachable, retrying…', 'bad'); return; }
    const s = state.status;
    const short = state.host.replace(/^drivabot-/, '').replace(/[.]local$/, '').toUpperCase();
    const name = state.account ? state.account.name : null;
    $('title').textContent = name || 'DrivaBot ' + short;
    document.title = (name ? name + ' (' + short + ')' : short) + ' · DrivaBot';
    $('host').textContent = state.host + ' · v' + s.version;

    const pills = $('pills'); pills.textContent = '';
    pill(pills, state.online ? 'Connected' : 'Server not reachable', state.online ? 'ok' : 'bad');
    pill(pills, state.paired === null ? 'Account unknown' : state.paired ? 'Paired' : 'Not paired', state.paired ? 'ok' : state.paired === false ? 'warn' : '');
    const m = state.maintenance;
    pill(pills, m.mine ? 'Maintenance' : state.pin.unlocked ? 'Unlocked' : state.locked && state.paired !== null ? 'Read-only' : 'Editable', m.mine ? 'info' : state.pin.unlocked ? 'info' : '');

    $('replaced').hidden = !state.replaced;
    $('locked').hidden = !state.locked || state.paired === null;
    $('locked-why').textContent = 'This robot is paired with an account: its settings are changed from drivabot.com, or here with one of these.';
    $('unlock-form').hidden = !state.pin.set;
    $('no-pin').hidden = state.pin.set;
    $('unlocked').hidden = !state.pin.unlocked;

    $('jumper-left').hidden = !m.jumperInPlace;
    $('maintenance').hidden = !m.active;
    if (m.active) {
      $('maintenance-why').textContent = (MAINTENANCE_WHY[m.trigger] || '') + ' ' + (m.mine
        ? 'This device is in control: nobody else can use maintenance until you leave it (or 30 minutes without using this page).'
        : m.taken ? 'Another device took control.'
        : 'The first device to take control gets every action, until the window closes.');
      $('maintenance-take-row').hidden = m.mine || m.taken;
      $('maintenance-actions').hidden = !m.mine;
    }
    tickCountdown();
    renderWays(m, s.runtime);
    if (m.active && dialog.open) dialog.close();

    if (state.wifi.taken && !wifiMessageSet) wifiMessage('Another phone is setting up the Wi-Fi of this robot.', 'muted');

    $('pairing').hidden = !state.code;
    if (state.code) {
      $('code').textContent = state.code.code;
      $('pair-link').href = state.code.url;
      $('code-expiry').textContent = 'Valid until ' + new Date(state.code.expiresAt).toLocaleTimeString() + ', renewed while the robot waits.';
    }

    const dl = $('status'); dl.textContent = '';
    row(dl, 'Server', (s.config.serverUrl || 'not set') + (state.online ? ' · connected' : ' · not reachable'), state.online ? 'ok' : 'bad');
    row(dl, 'Account', state.paired === null ? 'unknown (server not reached yet)' : state.paired ? 'paired' + (state.account ? ' as ' + state.account.name : '') : 'not paired', state.paired ? 'ok' : '');
    if (state.account) link(dl, 'On drivabot.com', 'Open its settings', state.account.url);
    row(dl, 'Local address', state.addresses.length ? state.addresses.map((u) => u.replace(/^http:[/][/]/, '').replace(/[/]$/, '')).join(', ') : 'none (in a container: use the host address)', '');
    if (s.identity) row(dl, 'Identity', s.identity.fingerprint, '');
    row(dl, 'Version', s.version, '');
    row(dl, 'Runtime', s.runtime, '');
    if (s.lastConnection) row(dl, 'Last connection', new Date(s.lastConnection.at).toLocaleString() + ' (' + s.lastConnection.version + ')', '');
    cardStatus('status', (state.online ? 'Connected' : 'Server not reachable') + ' · ' + (state.addresses[0] || state.host).replace(/^http:[/][/]/, '').replace(/[/]$/, ''), state.online ? '' : 'bad');

    cards.robots.card.hidden = !state.robots.length;
    cardStatus('robots', state.robots.length + (state.robots.length === 1 ? ' other robot' : ' other robots'));
    const robots = $('robots-list'); robots.textContent = '';
    for (const r of state.robots) {
      const li = document.createElement('li'); const a = document.createElement('a');
      a.className = 'button'; a.href = r.url; a.textContent = r.fingerprint + ' · ' + r.url;
      li.append(a); robots.append(li);
    }

    lockCard('camera', state.ops.includes('robot.config.set'));
    cardStatus('camera', s.config.onvifSet ? 'ONVIF camera set' : s.config.rtspUrlSet ? 'RTSP camera set' : 'No IP camera', s.config.onvifSet || s.config.rtspUrlSet ? 'ok' : '');

    const w = state.wifi;
    lockCard('wifi', state.ops.includes('robot.wifi.add'));
    $('wifi-intro').textContent = w.viaHotspot
      ? 'Choose the network this robot should use. It then leaves this hotspot: put your phone back on that network and open http://' + state.host + ' to pair it.'
      : 'A network the robot joins when it is in range; the current connection is kept.';
    cardStatus('wifi', w.lastError ? w.lastError : w.viaHotspot ? 'On its setup hotspot: choose a network' : 'Add a network', w.lastError ? 'bad' : w.viaHotspot ? 'warn' : '');
    if (w.lastError && !wifiMessageSet) wifiMessage(w.lastError, 'bad');

    lockCard('pin', state.ops.includes('robot.pin.set'));
    $('pin-remove').hidden = !state.pin.set;
    cardStatus('pin', state.pin.set ? 'Set' : 'No PIN', state.pin.set ? 'ok' : '');

    if (!firstDone) {
      firstDone = true;
      const wanted = location.hash.slice(1);
      openCard(cards[wanted] ? wanted : w.viaHotspot && state.ops.includes('robot.wifi.add') ? 'wifi' : null);
      if (wanted === 'maintenance') openMaintenance();
    }
  }
  let firstDone = false;

  function source() {
    if (mode === 'rtsp') { const url = $('rtsp-url').value.trim(); return url ? { rtspUrl: url } : null; }
    const address = $('onvif-address').value.trim();
    if (!address) return null;
    const u = new URL(/^https?:\\/\\//.test(address) ? address : 'http://' + address);
    u.username = encodeURIComponent($('onvif-user').value);
    u.password = encodeURIComponent($('onvif-password').value);
    return { onvif: u.toString().replace(/\\/$/, '') };
  }

  const MAINTENANCE_WHY = {
    env:    'Opened by MAINTENANCE=1 at start.',
    jumper: 'Opened by the jumper in place at start.',
    file:   'Opened by the drivabot-maintenance file of the SD card (now removed).',
    held:   'Opened by pins 34 and 36 shorted 3 seconds.',
  };

  function maintenanceMessage(text, cls) { const m = $('maintenance-msg'); m.textContent = text; m.className = 'msg ' + (cls || ''); }

  async function restartingOp(op, confirmText, done) {
    if (confirmText && !confirm(confirmText)) return;
    try {
      await call(op);
      maintenanceMessage(done + ' The robot restarts…', 'ok');
      setTimeout(refresh, 4000);
    } catch (e) { maintenanceMessage(e.message, 'bad'); }
  }

  $('identity-reset').addEventListener('click', () => restartingOp('robot.identity.reset',
    'Give this robot a new identity? The account it belongs to loses it; it then shows a new pairing code.', 'New identity.'));
  $('factory-reset').addEventListener('click', () => restartingOp('robot.reset',
    'Factory reset? The server address, the camera and the identity are forgotten.', 'Reset.'));
  $('leave').addEventListener('click', async () => {
    try { await call('robot.maintenance.leave'); maintenanceMessage('Maintenance left.', 'ok'); refresh(); }
    catch (e) { maintenanceMessage(e.message, 'bad'); }
  });
  $('maintenance-take').addEventListener('click', async () => {
    try {
      await post('/api/maintenance/take');
      maintenanceMessage('');
      refresh();
    } catch (e) { maintenanceMessage(e.message, 'bad'); }
  });
  $('show-logs').addEventListener('click', async () => {
    try {
      const { data } = await call('robot.logs', { lines: 300 });
      const pre = $('logs'); pre.hidden = false; pre.textContent = data.lines.join('\\n'); pre.scrollTop = pre.scrollHeight;
    } catch (e) { maintenanceMessage(e.message, 'bad'); }
  });

  function show(id, text, cls) { const m = $(id); m.textContent = text; m.className = 'msg ' + (cls || ''); }

  async function post(path, input) {
    const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input || {}) });
    const body = await res.json();
    if (body.error) throw new Error(body.error.message + (body.error.hint ? ' (' + body.error.hint + ')' : ''));
    return body;
  }

  $('unlock-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await post('/api/unlock', { pin: $('unlock-pin').value.trim() });
      $('unlock-pin').value = ''; show('unlock-msg', '');
      refresh();
    } catch (err) { show('unlock-msg', err.message, 'bad'); }
  });
  $('lock').addEventListener('click', async () => { await post('/api/lock'); refresh(); });

  $('pin-save').addEventListener('click', async () => {
    const pin = $('pin-new').value.trim();
    if (!/^[0-9]{6}$/.test(pin)) { show('pin-msg', '6 digits.', 'bad'); return; }
    try { await call('robot.pin.set', { pin }); $('pin-new').value = ''; show('pin-msg', 'PIN saved.', 'ok'); refresh(); }
    catch (err) { show('pin-msg', err.message, 'bad'); }
  });
  $('pin-remove').addEventListener('click', async () => {
    if (!confirm('Remove the PIN? Once paired, this page is then read-only.')) return;
    try { await call('robot.pin.set', { pin: null }); show('pin-msg', 'PIN removed.', 'ok'); refresh(); }
    catch (err) { show('pin-msg', err.message, 'bad'); }
  });

  let wifiMessageSet = false;
  function wifiMessage(text, cls) { const m = $('wifi-msg'); m.textContent = text; m.className = 'msg ' + (cls || ''); }

  $('wifi-scan').addEventListener('click', async () => {
    const list = $('wifi-found'); list.textContent = ''; $('wifi-scan').disabled = true;
    try {
      const { data } = await call('robot.wifi.scan');
      if (!data.networks.length) wifiMessage('No network seen: type its name below.', 'muted');
      for (const net of data.networks) {
        const li = document.createElement('li'); const b = document.createElement('button'); b.type = 'button';
        b.textContent = net.ssid + ' · ' + net.signal + '% · ' + (net.security || 'open') + (net.unsupported ? ' · not supported' : '');
        if (net.unsupported) { b.disabled = true; b.title = net.unsupported; }
        b.addEventListener('click', () => { $('wifi-ssid').value = net.ssid; $('wifi-password').focus(); });
        li.append(b); list.append(li);
      }
    } catch (e) { wifiMessage(e.message, 'bad'); }
    $('wifi-scan').disabled = false;
  });

  $('wifi-add').addEventListener('click', async () => {
    const ssid = $('wifi-ssid').value.trim(); const password = $('wifi-password').value;
    if (!ssid) { wifiMessage('Choose or type a network first.', 'bad'); return; }
    $('wifi-add').disabled = true; wifiMessageSet = true;
    try {
      const { data } = await call('robot.wifi.add', password ? { ssid, password } : { ssid });
      wifiMessage(data.status === 'joining'
        ? 'The robot leaves this hotspot to join ' + ssid + '. If it fails, the hotspot comes back within a minute with the error.'
        : 'Saved: the robot joins ' + ssid + ' when it is in range.', 'ok');
      $('wifi-password').value = '';
    } catch (e) { wifiMessage(e.message, 'bad'); }
    $('wifi-add').disabled = false;
  });

  function message(text, cls) { const m = $('camera-msg'); m.textContent = text; m.className = 'msg ' + (cls || ''); }

  document.querySelectorAll('.seg button').forEach((b) => b.addEventListener('click', () => {
    mode = b.dataset.mode;
    document.querySelectorAll('.seg button').forEach((o) => o.setAttribute('aria-pressed', String(o === b)));
    $('onvif-fields').hidden = mode !== 'onvif'; $('rtsp-fields').hidden = mode !== 'rtsp';
    tested = null; $('save').disabled = true; message('');
  }));
  ['onvif-address', 'onvif-user', 'onvif-password', 'rtsp-url'].forEach((id) => $(id).addEventListener('input', () => { tested = null; $('save').disabled = true; }));

  $('discover').addEventListener('click', async () => {
    const list = $('found'); list.textContent = ''; $('discover').disabled = true; message('Searching…', 'muted');
    try {
      const { data } = await call('robot.camera.discover');
      message(data.cameras.length ? '' : 'No ONVIF camera answered: type its address below.', 'muted');
      for (const cam of data.cameras) {
        const li = document.createElement('li'); const b = document.createElement('button'); b.type = 'button';
        b.textContent = [cam.name, cam.model].filter(Boolean).join(' · ') + ' — ' + cam.address;
        b.addEventListener('click', () => { const u = new URL(cam.address); $('onvif-address').value = u.protocol + '//' + u.host; $('onvif-user').focus(); });
        li.append(b); list.append(li);
      }
    } catch (e) { message(e.message, 'bad'); }
    $('discover').disabled = false;
  });

  $('probe').addEventListener('click', async () => {
    const input = source(); if (!input) { message('Fill in the camera first.', 'bad'); return; }
    $('probe').disabled = true; message('Opening the stream from the robot…', 'muted');
    try {
      const { data } = await call('robot.camera.probe', input);
      const v = data.video ? 'video ' + data.video.codec + (data.video.width ? ' ' + data.video.width + '×' + data.video.height : '') : 'no video';
      message('Works: ' + v + (data.audio ? ', sound ' + data.audio.codec : ', no sound') + '\\n' + data.stream, 'ok');
      tested = input; $('save').disabled = false;
    } catch (e) { message(e.message, 'bad'); }
    $('probe').disabled = false;
  });

  $('save').addEventListener('click', async () => {
    if (!tested) return;
    $('save').disabled = true;
    try {
      await call('robot.config.set', tested);
      message('Saved. The robot restarts…', 'ok');
      setTimeout(refresh, 4000);
    } catch (e) { message(e.message, 'bad'); $('save').disabled = false; }
  });

  refresh();
  setInterval(refresh, 5000);
  setInterval(tickCountdown, 1000);
})();
</script>
</body>
</html>
`;
