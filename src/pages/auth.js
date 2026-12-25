/* ---------------- AUTH ---------------- */
import { esc } from '../core/utils.js';
import { LOGO, ic } from '../core/icons.js';
import { S } from '../core/store.js';
import { effectiveDark } from '../core/theme.js';
import { TEMPLATES } from '../overlays/modals.js';
import { strengthMeter } from './settings.js';

const badge = (icon, c) =>
  `<div style="display:flex;justify-content:center"><span class="ftype" style="--c:${c};width:44px;height:44px;border-radius:var(--r-xl)">${ic(icon, 20)}</span></div>`;
export function authShell(inner, topRight = '') {
  return `<div class="auth"><div class="auth-top"><span class="brand">${LOGO(22)}</span><div class="row">${topRight}<button class="ibtn" data-a="toggleDark" data-tip="Toggle theme" aria-label="Toggle theme">${ic(effectiveDark() ? 'sun' : 'moon', 16)}</button></div></div>
    <div class="auth-c">${inner}</div>
    <div class="auth-foot" style="padding:var(--space-250);font-size:var(--fs-xs)">${LOGO(13)}</div></div>`;
}
export const ferr = k => (S.ui.errors[k] ? `<span class="err" id="${k}-err">${ic('circle-alert', 12)}${esc(S.ui.errors[k])}</span>` : '');
export const icls = k => (S.ui.errors[k] ? 'is-error' : '');
export function renderAuth() {
  const s = S.ui.auth;
  const e = S.ui.errors;
  const f = S.ui.af || (S.ui.af = { email: '', name: '' });
  if (s === 'onboarding') return renderOnboarding();
  if (s === 'login')
    return authShell(
      `<form class="auth-card${S.ui.fx.auth ? ' fx-auth' : ''}" data-submit="doLogin" novalidate>
    <div style="display:flex;justify-content:center">${LOGO(30)}</div><h1>Welcome back</h1><p class="sub">Sign in to your workspace</p>
    ${e.login ? `<div class="alert danger" role="alert">${ic('circle-alert', 15)}<span>${esc(e.login)}</span></div>` : ''}
    <div class="field"><label class="label" for="l-email">Email</label><input class="input input-lg ${icls('email')}" id="l-email" type="email" value="${esc(f.email)}" autocomplete="email" aria-invalid="${!!e.email}" aria-describedby="email-err">${ferr('email')}</div>
    <div class="field"><div class="row"><label class="label" for="l-pw">Password</label><span class="sp"></span><button type="button" class="link" style="font-size:var(--fs-xs)" data-a="auth" data-v="forgot">Forgot password?</button></div>
      <div class="inwrap"><input class="input input-lg ${icls('pw')}" id="l-pw" type="${S.ui.showPw ? 'text' : 'password'}" autocomplete="current-password" style="padding-right:var(--space-500)" aria-invalid="${!!e.pw}"><button type="button" class="ibtn ibtn-sm" style="position:absolute;right:5px" data-a="toggleShowPw" aria-label="${S.ui.showPw ? 'Hide' : 'Show'} password">${ic(S.ui.showPw ? 'eye-off' : 'eye', 15)}</button></div>${ferr('pw')}</div>
    <label class="row" style="font-size:var(--fs);gap:var(--space-100);cursor:pointer"><input type="checkbox" class="check" id="l-rem" checked>Remember me for 30 days</label>
    <button class="btn btn-primary btn-lg btn-block" data-a="doLogin" id="login-btn">Sign in</button>
    </form>`,
    );
  if (s === 'code')
    return authShell(`<form class="auth-card" data-submit="doCode" novalidate>
    <div style="display:flex;justify-content:center">${LOGO(30)}</div><h1>Enter your code</h1><p class="sub">Open your authenticator app, or use a recovery code.</p>
    ${e.login ? `<div class="alert danger" role="alert">${ic('circle-alert', 15)}<span>${esc(e.login)}</span></div>` : ''}
    <div class="field"><label class="label" for="l-code">Code</label><input class="input input-lg mono" id="l-code" autocomplete="one-time-code" autocapitalize="characters" spellcheck="false" maxlength="24"></div>
    <button class="btn btn-primary btn-lg btn-block" data-a="doCode" id="code-btn">Sign in</button>
    <button type="button" class="btn btn-ghost btn-lg btn-block" data-a="auth" data-v="login">Back</button></form>`);
  const problem = (title, text, btn = '') =>
    authShell(`<div class="auth-card">${badge('circle-alert', 'var(--amber)')}<h1>${title}</h1><p class="sub">${text}</p>${btn}</div>`);
  const newPassword = id =>
    `<div class="field"><label class="label" for="${id}">Password</label><input class="input input-lg ${icls('pw')}" id="${id}" type="password" data-in="pwStrength" value="${esc(S.ui.pwNew || '')}" autocomplete="new-password">${strengthMeter(S.ui.pwNew || '')}${ferr('pw') || '<span class="hint">At least 10 characters with a number or symbol.</span>'}</div>`;
  const back = `<button type="button" class="btn btn-secondary btn-lg btn-block" data-a="auth" data-v="login">Back to sign in</button>`;
  if (s === 'consent') {
    const c = S.ui.consent;
    if (c.error) return problem("This app can't connect", esc(c.error));
    return authShell(`<div class="auth-card">${badge('plug', 'var(--accent)')}<h1>Connect ${esc(c.name)}?</h1>
    <p class="sub">It will be able to see and change projects and tasks in Slate as you. You will go to <b>${esc(c.host)}</b>. Only continue if you started this yourself.</p>
    <label class="row" style="font-size:var(--fs);gap:var(--space-100);cursor:pointer"><input type="checkbox" class="check" id="oa-ro">Read only: it can't change anything</label>
    <button class="btn btn-primary btn-lg btn-block" data-a="consentYes" id="oa-yes">Allow</button>
    <button class="btn btn-secondary btn-lg btn-block" data-a="consentNo" id="oa-no">Don't allow</button>
    <p class="faint" style="font-size:var(--fs-xs);text-align:center">You can end this at any time in Settings → API keys & MCP.</p></div>`);
  }
  if (s === 'offline')
    return problem(
      "Can't reach the server",
      'Check that the Slate server is running, then try again.',
      `<button class="btn btn-primary btn-lg btn-block" data-a="retryBoot">Try again</button>`,
    );
  if (s === 'badlink') return problem('This link no longer works', 'It was already used, or it has expired. Ask an admin for a new one.', back);
  if (s === 'forgot' && S.ui.canMail)
    return authShell(`<form class="auth-card" data-submit="doForgot" novalidate>${badge('mail', 'var(--accent)')}
    <h1>Forgot your password?</h1><p class="sub">We'll email you a link to choose a new one.</p>
    ${e.login ? `<div class="alert danger" role="alert">${ic('circle-alert', 15)}<span>${esc(e.login)}</span></div>` : ''}
    <div class="field"><label class="label" for="fg-email">Email</label><input class="input input-lg ${icls('email')}" id="fg-email" type="email" value="${esc(f.email)}" autocomplete="email" aria-invalid="${!!e.email}" aria-describedby="email-err">${ferr('email')}</div>
    <button class="btn btn-primary btn-lg btn-block" data-a="doForgot" id="forgot-btn">Email me a link</button>${back}</form>`);
  if (s === 'mailed')
    return authShell(`<div class="auth-card" role="status">${badge('mail', 'var(--green)')}<h1>Check your email</h1>
    <p class="sub">If <b>${esc(f.email)}</b> has an account here, a link is on its way. It works once. Nothing after a few minutes? Look in the spam folder, or ask an admin for a link.</p>${back}</div>`);
  if (s === 'forgot')
    return problem(
      'Forgot your password?',
      'An owner or admin can make you a reset link: Members → your name → Password reset link. If you run the server, use <code>node server/index.js reset-link you@example.com</code>.',
      back,
    );
  if (s === 'setup' && !S.ui.link)
    return problem('Almost ready', 'This workspace has no owner yet. Open the setup link that the server printed when it started.', '');
  if (s === 'setup')
    return authShell(`<form class="auth-card${S.ui.fx.auth ? ' fx-auth' : ''}" data-submit="doSetup" novalidate>
    <div style="display:flex;justify-content:center">${LOGO(30)}</div><h1>Create the owner account</h1><p class="sub">You'll manage this workspace and invite everyone else.</p>
    <div class="field"><label class="label" for="s-name">Full name</label><input class="input input-lg ${icls('name')}" id="s-name" value="${esc(f.name)}" autocomplete="name">${ferr('name')}</div>
    <div class="field"><label class="label" for="s-email">Email</label><input class="input input-lg ${icls('email')}" id="s-email" type="email" value="${esc(f.email)}" autocomplete="email">${ferr('email')}</div>
    ${newPassword('s-pw')}
    <button class="btn btn-primary btn-lg btn-block" data-a="doSetup" id="setup-btn">Create account</button></form>`);
  if (s === 'join') {
    const l = S.ui.linkInfo;
    return authShell(`<form class="auth-card${S.ui.fx.auth ? ' fx-auth' : ''}" data-submit="doJoin" novalidate><div style="display:flex;justify-content:center">${LOGO(30)}</div>
    <h1>${l.invited ? `Join ${esc(l.workspace)}` : 'Choose a new password'}</h1><p class="sub">for ${esc(l.email)}</p>
    ${l.invited ? `<div class="field"><label class="label" for="s-name">Full name</label><input class="input input-lg ${icls('name')}" id="s-name" value="${esc(l.name)}" autocomplete="name">${ferr('name')}</div>` : ''}
    <input type="email" value="${esc(l.email)}" autocomplete="username" hidden>
    ${newPassword('r-pw')}
    <div class="field"><label class="label" for="r-pw2">Confirm password</label><input class="input input-lg ${icls('pw2')}" id="r-pw2" type="password" autocomplete="new-password">${ferr('pw2')}</div>
    <button class="btn btn-primary btn-lg btn-block" data-a="doJoin" id="join-btn">${l.invited ? 'Join workspace' : 'Save password and sign in'}</button></form>`);
  }
  return '';
}

/* ---------------- ONBOARDING ---------------- */
export function renderOnboarding() {
  const st = S.ui.onb;
  const o = S.ui.onbData;
  const N = 6;
  const nav = (next = 'Continue', skip = false) =>
    `<div class="row" style="margin-top:var(--space-075)">${st > 0 && st < 5 ? `<button class="btn btn-ghost" data-a="onbBack">${ic('arrow-left', 14)}Back</button>` : ''}<span class="sp"></span>${skip ? `<button class="btn btn-ghost" data-a="onbNext" data-skip="1">Skip for now</button>` : ''}<button class="btn btn-primary btn-lg" data-a="onbNext" id="onb-next">${next}${ic('arrow-right', 15)}</button></div>`;
  const opt = (k, v, icon, n, s) =>
    `<button class="opt ${o[k] === v ? 'on' : ''}" role="radio" aria-checked="${o[k] === v}" data-a="onbSet" data-k="${k}" data-v="${v}">${ic(icon, 18)}<b>${n}</b>${s ? `<span>${s}</span>` : ''}</button>`;
  let body;
  if (st === 0)
    body = `<h1>What are you working on?</h1><p class="sub">We'll suggest a matching project template.</p><div class="opts" role="radiogroup">${[
      ['product', 'target', 'Product', 'Roadmaps & launches'],
      ['design', 'palette', 'Design', 'Reviews & handoff'],
      ['marketing', 'megaphone', 'Marketing', 'Campaigns & content'],
      ['engineering', 'code', 'Engineering', 'Sprints & releases'],
      ['personal', 'user', 'Personal', 'Goals & side projects'],
      ['other', 'sparkles', 'Other', 'Something else'],
    ]
      .map(x => opt('use', ...x))
      .join('')}</div>${nav()}`;
  if (st === 1) {
    const e = S.ui.errors.ws;
    body = `<h1>Create your workspace</h1><p class="sub">A workspace is where your team's projects live.</p>
    <div class="field"><label class="label" for="o-ws">Workspace name</label><input class="input input-lg ${e ? 'is-error' : ''}" id="o-ws" data-in="onbWs" value="${esc(o.ws)}" placeholder="e.g. Acme" autofocus>${e ? `<span class="err">${ic('circle-alert', 12)}${e}</span>` : ''}</div>${nav()}`;
  }
  if (st === 2)
    body = `<h1>How does your team work?</h1><p class="sub">We'll set your default project view.</p><div class="opts" role="radiogroup" style="grid-template-columns:repeat(2,minmax(0,1fr))">${[
      ['kanban', 'square-kanban', 'Boards', 'Move cards through stages'],
      ['list', 'list-checks', 'Lists', 'Checklists and priorities'],
      ['timeline', 'chart-gantt', 'Timelines', 'Plan with dates & dependencies'],
      ['table', 'table-2', 'Tables', 'Spreadsheet-style tracking'],
    ]
      .map(x => opt('team', ...x))
      .join('')}</div>${nav()}`;
  if (st === 3)
    body = `<h1>Create your first project</h1><p class="sub">Start from a template or a blank project.</p><div class="field"><label class="label" for="o-proj">Project name</label><input class="input input-lg" id="o-proj" data-in="onbProj" value="${esc(o.proj)}" autofocus></div><div class="tmpls" role="radiogroup">${TEMPLATES.filter(
      t => t.id !== 'blank',
    )
      .map(t => opt('tmpl', t.id, t.icon, t.name, t.tasks.length + ' starter tasks'))
      .join('')}</div>${nav()}`;
  if (st === 4)
    body = `<h1>Invite your team</h1><p class="sub">${S.ui.canMail ? 'Each person gets an email with a personal link.' : "You'll get a personal invite link for each person to pass on."}</p><div class="col" style="gap:var(--space-100)">${[0, 1, 2].map(i => `<input class="input input-lg" id="o-inv-${i}" placeholder="teammate@company.com" type="email" value="${esc(o.invites[i] || '')}" data-in="onbInv" data-i="${i}" aria-label="Teammate email ${i + 1}">`).join('')}</div>${nav('Continue', true)}`;
  if (st === 5) {
    const n = o.invites.filter(Boolean).length;
    body = `<div style="display:flex;justify-content:center"><span class="ftype ready-badge" style="--c:var(--green);width:48px;height:48px;border-radius:var(--r-xl)">${ic('circle-check', 22)}</span></div><h1>Your workspace is ready</h1><p class="sub">Here's what we'll set up for you.</p>
    <div class="panel">${[
      ['building-2', `Workspace “${esc(o.ws || 'My Workspace')}”`, 'You are the owner'],
      [
        TEMPLATES.find(t => t.id === o.tmpl)?.icon || 'folder',
        `Project “${esc(o.proj)}”`,
        `${TEMPLATES.find(t => t.id === o.tmpl)?.tasks.length || 0} starter tasks · ${{ kanban: 'Board', list: 'List', timeline: 'Timeline', table: 'Table' }[o.team]} view`,
      ],
      [
        'user-plus',
        n ? `${n} invite${n > 1 ? 's' : ''} ready` : 'No invites yet',
        n ? (S.ui.canMail ? 'They are emailed in the next step' : 'You get the links to send in the next step') : 'Invite people any time from the sidebar',
      ],
    ]
      .map(
        ([i, t, s]) =>
          `<div class="row ready-row" style="padding:var(--space-150) var(--space-200);border-top:1px solid var(--divider);gap:var(--space-150)"><span class="ftype" style="--c:var(--accent)">${ic(i, 14)}</span><div class="grow"><div style="font-weight:500">${t}</div><div class="faint" style="font-size:var(--fs-xs)">${s}</div></div><span class="ok" style="color:var(--green);display:inline-flex">${ic('check', 15)}</span></div>`,
      )
      .join('')}</div>
    <button class="btn btn-primary btn-lg btn-block" data-a="onbFinish">Open workspace${ic('arrow-right', 15)}</button>`;
  }
  return authShell(
    `<div class="auth-card onb${S.ui.fx.step ? ' fx-step' : ''}" style="max-width:${st === 5 ? 440 : 560}px">
    <div class="steps" aria-label="Step ${st + 1} of ${N}">${Array.from({ length: N }, (_, i) => `<i class="${i <= st ? 'on' : ''} ${i === st ? 'cur' : ''}"></i>`).join('')}</div>
    <div class="faint" style="text-align:center;font-size:var(--fs-xs)">Step ${st + 1} of ${N}</div>
    ${body}</div>`,
    `<button class="btn btn-ghost btn-sm" data-a="onbExit">Exit setup</button>`,
  );
}
