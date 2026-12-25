/* =====================================================================
   SETTINGS · AUTH · ONBOARDING · DESIGN SYSTEM · SYSTEM STATES
   ===================================================================== */
import { ago, dOff, esc, fmtDate } from '../core/utils.js';
import { ic, wsLogo } from '../core/icons.js';
import { MAX_FILE, STATUSES, mailsNotif } from '../core/constants.js';
import { D, S, me } from '../core/store.js';
import { av, pIcon } from '../ui/helpers.js';
import { toast } from '../ui/toast.js';
import { reloadAccount } from '../actions/actions.js';
import { labelsPane } from '../features/labels.js';
import { storageBar } from '../views/files.js';
import { permsTable, teamsGrid } from './members.js';
import { page404 } from './errors.js';
import { SHORTCUTS } from '../overlays/modals.js';

export const SET_NAV = [
  [
    'General',
    [
      ['workspace', 'Workspace', 'building-2'],
      ['appearance', 'Appearance', 'palette'],
      ['datetime', 'Date & time', 'clock'],
    ],
  ],
  [
    'Workspace',
    [
      ['members', 'Members', 'users'],
      ['teams', 'Teams', 'users-round'],
      ['labels', 'Labels', 'tag'],
      ['projects', 'Projects', 'folder-kanban'],
      ['permissions', 'Permissions', 'shield'],
      ['holidays', 'Holidays', 'calendar-off'],
      ['storage', 'Storage', 'hard-drive'],
      ['import', 'Import', 'import'],
      ['github', 'GitHub', 'git-pull-request'],
    ],
  ],
  [
    'Personal',
    [
      ['profile', 'Profile', 'user'],
      ['preferences', 'Preferences', 'sliders-horizontal'],
      ['notifications', 'Notifications', 'bell'],
      ['calendar', 'Calendar feed', 'calendar'],
      ['shortcuts', 'Keyboard shortcuts', 'keyboard'],
    ],
  ],
  [
    'Security',
    [
      ['password', 'Password', 'key-round'],
      ['twofactor', 'Two-factor sign-in', 'shield-check'],
      ['sessions', 'Sessions', 'monitor-smartphone'],
      ['signins', 'Sign-in log', 'log-in'],
      ['api', 'API keys & MCP', 'plug'],
    ],
  ],
];
export function srow(t, d, ctl) {
  return `<div class="srow"><div><div class="t">${t}</div>${d ? `<div class="d">${d}</div>` : ''}</div><div class="row">${ctl}</div></div>`;
}
export const tog = (k, on, src = 'pref') =>
  `<input type="checkbox" class="toggle" data-in="${src}Toggle" data-k="${k}" ${on ? 'checked' : ''} aria-label="${k}">`;
export const sel = (k, opts, v) =>
  `<select class="select" style="width:auto;min-width:180px" data-in="prefSel" data-k="${k}" aria-label="${k}">${opts
    .map(o => {
      const [val, n] = Array.isArray(o) ? o : [o, o];
      return `<option value="${val}" ${String(v) === String(val) ? 'selected' : ''}>${n}</option>`;
    })
    .join('')}</select>`;
export function pageSettings() {
  const sec = S.ui.params.sec || S.ui.settings || 'appearance';
  const admin = ['Owner', 'Admin'].includes(me().role);
  const title = SET_NAV.flatMap(g => g[1]).find(x => x[0] === sec) || ['appearance', 'Appearance'];
  return `<div class="set">
    <nav class="set-nav" aria-label="Settings">${SET_NAV.map(
      ([g, items]) =>
        `<div class="gh">${g}</div>${items
          .filter(([k]) => (!['signins', 'github'].includes(k) || admin) && (k !== 'import' || me().role === 'Owner'))
          .map(
            ([k, n, i]) =>
              `<a class="sitem ${sec === k ? 'on' : ''}" href="#settings/${k}" ${sec === k ? 'aria-current="page"' : ''} data-a="go" data-r="settings" data-sec="${k}">${ic(i, 15)}<span>${n}</span></a>`,
          )
          .join('')}`,
    ).join('')}</nav>
    <div class="set-body" data-keep="set:${esc(sec)}"><div class="set-in">${settingsBody(sec, title[1])}</div></div>
  </div>`;
}
export function settingsBody(sec, title) {
  const P = S.prefs;
  const d = D();
  const np = d.notifPrefs;
  const H = lead => `<h1>${title}</h1><p class="lead">${lead}</p>`;
  switch (sec) {
    case 'workspace':
      return (
        H('Your workspace name and icon.') +
        `
      <form data-submit="saveWorkspace">
      <div class="sblock" style="margin-top:0"><div class="row" style="gap:var(--space-200);margin-bottom:var(--space-250)">${wsLogo(d.ws, 52)}<div><div class="label" style="margin-bottom:var(--space-075)">Workspace icon</div><div class="swatches">${['#2F2E2A', '#5A67D8', '#3B82C4', '#23918A', '#C54B78', '#C48A1E'].map(c => `<button type="button" class="sw ${d.ws.c === c ? 'on' : ''}" style="--c:${c};width:24px;height:var(--h-sm)" data-a="wsColor" data-v="${c}" aria-label="Color ${c}"></button>`).join('')}</div></div></div>
      <div class="col" style="gap:var(--space-200);max-width:440px"><div class="field"><label class="label" for="ws-name">Workspace name</label><input class="input" id="ws-name" value="${esc(d.ws.name)}"></div>
      <div><button class="btn btn-primary" data-a="saveWorkspace" id="ws-save">Save changes</button></div></div></div></form>`
      );
    case 'appearance':
      return (
        H('Customize how Slate looks on this device.') +
        `
      <div class="sblock" style="margin-top:0"><h2>Theme</h2><div class="themecards" style="margin-top:var(--space-150)" role="radiogroup" aria-label="Theme">${[
        ['light', 'Light'],
        ['dark', 'Dark'],
        ['system', 'System'],
      ]
        .map(([k, n]) => {
          const L = { bg: '#FBFAF8', s: '#F2F1EE', t: '#1D1C1A', b: '#E3E1DC', a: '#4B5BD6' },
            Dk = { bg: '#1D1D1C', s: '#151514', t: '#ECEAE5', b: '#333230', a: '#8E9AF3' };
          const pv = c =>
            `<div class="s" style="background:${c.s}"><i style="background:${c.b};width:70%"></i><i style="background:${c.a};width:55%"></i><i style="background:${c.b};width:80%"></i><i style="background:${c.b};width:60%"></i></div><div class="m" style="background:${c.bg}"><i style="background:${c.t};width:45%;height:8px"></i><i style="background:${c.b}"></i><i style="background:${c.b};width:80%"></i><i style="background:${c.a};width:30%;height:10px;margin-top:var(--space-050)"></i></div>`;
          return `<button class="tcard ${P.theme === k ? 'on' : ''}" role="radio" aria-checked="${P.theme === k}" data-a="setTheme" data-v="${k}"><div class="tprev" style="${k === 'system' ? 'grid-template-columns:1fr 1fr;display:grid' : ''}">${k === 'system' ? `<div style="display:grid;grid-template-columns:30% 1fr">${pv(L)}</div><div style="display:grid;grid-template-columns:30% 1fr">${pv(Dk)}</div>` : pv(k === 'light' ? L : Dk)}</div><span class="row" style="font-weight:500;font-size:var(--fs);gap:var(--space-075)">${ic(k === 'light' ? 'sun' : k === 'dark' ? 'moon' : 'monitor', 14)}${n}${P.theme === k ? `<span class="sp"></span><span style="color:var(--accent)">${ic('circle-check', 15)}</span>` : ''}</span></button>`;
        })
        .join('')}</div></div>
      <div class="sblock"><h2>Accent color</h2>${srow(
        'Accent',
        'Used for primary buttons, focus rings, and selection.',
        `<div class="swatches" role="radiogroup" aria-label="Accent color">${[
          ['indigo', '#4B5BD6'],
          ['blue', '#2F6CD4'],
          ['violet', '#7348CC'],
          ['teal', '#1A7F7A'],
          ['rose', '#B93D68'],
          ['graphite', '#34332F'],
        ]
          .map(
            ([k, c]) =>
              `<button class="sw ${P.accent === k ? 'on' : ''}" style="--c:${c}" role="radio" aria-checked="${P.accent === k}" data-a="setPref" data-k="accent" data-v="${k}" aria-label="${k}" data-tip="${k[0].toUpperCase() + k.slice(1)}">${P.accent === k ? ic('check', 13) : ''}</button>`,
          )
          .join('')}</div>`,
      )}</div>
      <div class="sblock"><h2>Density</h2>
        ${srow('Sidebar density', 'Compact fits more projects on screen.', `<div class="seg">${['comfortable', 'compact'].map(k => `<button class="${P.side === k ? 'on' : ''}" data-a="setPref" data-k="side" data-v="${k}">${k[0].toUpperCase() + k.slice(1)}</button>`).join('')}</div>`)}
        ${srow('Task display', 'Row height in lists and card padding on boards.', `<div class="seg">${['comfortable', 'compact'].map(k => `<button class="${P.density === k ? 'on' : ''}" data-a="setPref" data-k="density" data-v="${k}">${k[0].toUpperCase() + k.slice(1)}</button>`).join('')}</div>`)}
        ${srow(
          'Motion',
          'Reduce animations for drawers, modals, and transitions.',
          sel(
            'motion',
            [
              ['system', 'Follow system'],
              ['reduce', 'Reduce motion'],
            ],
            P.motion,
          ),
        )}
      </div>`
      );
    case 'datetime':
      return (
        H('How dates and times appear across the workspace.') +
        srow(
          'Date format',
          `Preview: <b>${fmtDate(dOff(8))}</b>`,
          sel(
            'dateFmt',
            [
              ['MMM d', 'Oct 1'],
              ['d/M', '1/10'],
              ['M/d', '10/1'],
              ['yyyy-MM-dd', '2026-10-01'],
            ],
            P.dateFmt,
          ),
        ) +
        srow(
          'Start week on',
          'Affects calendars and the timeline.',
          sel(
            'weekStart',
            [
              ['1', 'Monday'],
              ['0', 'Sunday'],
              ['6', 'Saturday'],
            ],
            P.weekStart,
          ),
        )
      );
    case 'members':
      return (
        H(`${d.members.length} people have access to ${esc(d.ws.name)}.`) +
        `<div class="row" style="margin-bottom:var(--space-150)"><button class="btn btn-primary" data-a="invite">${ic('user-plus', 14)}Invite member</button><button class="btn btn-secondary" data-a="go" data-r="members">Open member directory</button></div>
      <div class="panel" style="overflow:hidden">${d.members.map(m => `<div class="mini" style="min-height:52px;cursor:default" data-ctx="member" data-id="${m.id}">${av(m.id, 'md', false)}<div class="grow"><div style="font-weight:500">${esc(m.name)}</div><div class="faint" style="font-size:var(--fs-xs)">${esc(m.email)}</div></div>${m.status === 'invited' ? '<span class="badge amber">Invited</span>' : ''}${m.role === 'Owner' ? `<span class="pillbtn">${ic('crown', 13)}Owner</span>` : `<button class="pillbtn bordered" data-a="pop" data-pop="role" data-id="${m.id}">${m.role}${ic('chevron-down', 12)}</button>`}<button class="ibtn ibtn-sm" data-a="ctxBtn" data-ctx="member" data-id="${m.id}" aria-label="Options">${ic('ellipsis', 14)}</button></div>`).join('')}</div>`
      );
    case 'teams':
      return H('Teams group people and projects.') + teamsGrid();
    case 'labels':
      return H('Labels sort tasks by kind or topic. Everyone in the workspace shares them.') + labelsPane();
    case 'projects': {
      const arch = d.projects.filter(p => p.archived);
      return (
        H('Defaults for new projects and archived work.') +
        srow(
          'Default project view',
          'The tab that opens when you open a project.',
          sel(
            'defaultTab',
            [
              ['board', 'Board'],
              ['list', 'List'],
              ['table', 'Table'],
              ['overview', 'Overview'],
              ['timeline', 'Timeline'],
            ],
            P.defaultTab || 'board',
          ),
        ) +
        `<div class="sblock"><h2>Archived projects</h2>${arch.length ? arch.map(p => `<div class="srow"><div class="row">${pIcon(p, '', 14)}<b style="font-weight:500">${esc(p.name)}</b></div><div class="row"><button class="btn btn-secondary btn-sm" data-a="restoreProject" data-id="${p.id}">Restore</button><button class="btn btn-danger-ghost btn-sm" data-a="delProject" data-id="${p.id}">Delete</button></div></div>`).join('') : `<p class="faint" style="padding:var(--space-150) 0">No archived projects. Archived projects are hidden from the sidebar but keep all their tasks.</p>`}<div style="margin-top:var(--space-150)"><button class="btn btn-secondary btn-sm" data-a="go" data-r="archive">${ic('archive', 13)}Open archive</button></div></div>`
      );
    }
    case 'import':
      if (me().role !== 'Owner') return page404();
      return H('Copy projects, tasks, labels and comments from Kaneo. Nothing in Kaneo changes.') + importPane();
    case 'github': {
      if (!['Owner', 'Admin'].includes(me().role)) return page404();
      const a = account();
      return (
        H('Show pull requests on their tasks, and complete a task when its pull request merges.') +
        (!a
          ? LOADING
          : `${
              S.ui.ghSecret
                ? `<div class="alert ok" style="display:block;margin-bottom:var(--space-200)" role="status"><b>Copy the secret now. It won't be shown again.</b><div style="margin-top:var(--space-100)">${copyBox(S.ui.ghSecret, 'Copy secret')}</div></div>
      <p style="font-size:var(--fs);max-width:560px">In your GitHub repository or organization, open Settings → Webhooks → Add webhook. Paste this address and the secret, set the content type to <b>application/json</b>, and choose only the <b>Pull requests</b> event.</p>${copyBox(location.origin + '/api/github', 'Copy address')}`
                : a.github
                  ? '<p style="font-size:var(--fs)">GitHub is connected.</p>'
                  : ''
            }
      <p class="muted" style="font-size:var(--fs);max-width:560px;margin-top:var(--space-200)">Name a task in the pull request's title or branch (<code>WEB-12</code>), or write “Closes WEB-12” in its description. The task is completed when the pull request merges into the default branch.</p>
      <div class="row" style="gap:var(--space-100)"><button class="btn ${a.github ? 'btn-secondary' : 'btn-primary'}" data-a="newGithub" id="gh-new">${a.github ? 'Replace secret' : 'Connect GitHub'}</button>${a.github ? '<button class="btn btn-danger-ghost" data-a="delGithub">Disconnect</button>' : ''}</div>`)
      );
    }
    case 'holidays': {
      const admin = ['Owner', 'Admin'].includes(me().role);
      return (
        H('Days nobody works, besides Saturdays and Sundays. Automatic scheduling, lag, the critical path and the workload skip them.') +
        (admin
          ? `<form class="row" data-submit="addHoliday" style="gap:var(--space-100);flex-wrap:wrap;margin-bottom:var(--space-200)"><input type="date" class="input" id="hol-date" aria-label="Date" style="width:152px"><input class="input grow" id="hol-name" maxlength="60" placeholder="Name (optional)" aria-label="Name" style="min-width:140px;max-width:280px"><button class="btn btn-primary" data-a="addHoliday">Add holiday</button></form>`
          : '<p class="muted" style="font-size:var(--fs)">Admins set the holidays.</p>') +
        (d.ws.holidays
          .map(h =>
            srow(
              fmtDate(h.date, true),
              esc(h.name),
              admin
                ? `<button class="ibtn ibtn-sm" data-a="delHoliday" data-v="${h.date}" aria-label="Delete ${fmtDate(h.date, true)}">${ic('trash-2', 14)}</button>`
                : '',
            ),
          )
          .join('') || '<p class="faint" style="font-size:var(--fs)">No holidays yet</p>')
      );
    }
    case 'storage': {
      const l = d.ws.limits;
      const num = (id, name, unit, v, hint) =>
        `<div class="field"><label class="label" for="${id}">${name} (${unit})</label><input class="input num" type="number" min="0" step="any" id="${id}" value="${v}" aria-describedby="${id}-h"><span class="hint" id="${id}-h">${hint}</span></div>`;
      return (
        H('What uploaded files may take up. Files are kept on the server next to the database.') +
        storageBar(d.ws.used, l.total) +
        (['Owner', 'Admin'].includes(me().role)
          ? `<form class="sblock col" data-submit="saveLimits" style="gap:var(--space-200);max-width:440px">
      ${num('lim-total', 'Whole workspace', 'GB', +(l.total / 1024).toFixed(3), '0 is no limit.')}
      ${num('lim-project', 'Each project', 'GB', +(l.project / 1024).toFixed(3), '0 is no limit.')}
      ${num('lim-file', 'One file', 'MB', l.file, `0 is the most the server takes, ${MAX_FILE} MB.`)}
      <p class="hint" style="margin:0">Lowering a limit deletes nothing; it stops new uploads. A deleted file leaves the disk after about nine days, once no backup needs it.</p>
      <div><button class="btn btn-primary" data-a="saveLimits">Save limits</button></div></form>`
          : '<p class="muted" style="font-size:var(--fs);margin-top:var(--space-200)">Admins set the limits.</p>')
      );
    }
    case 'permissions':
      return H("What each role can do. Change a person's role on the Members page.") + `${permsTable()}`;
    case 'notifications':
      return (
        H('What reaches your inbox in Slate, and what is also sent elsewhere.') +
        [
          ['mention', 'Mentions', 'When someone @mentions you in a comment.'],
          ['assign', 'Assignments', 'When someone assigns a task to you.'],
          ['comment', 'Comments', 'On tasks you created, are assigned or follow.'],
          ['status', 'Status changes', 'When someone else moves or completes a task you are assigned or follow.'],
          ['due', 'Due dates', 'The morning before a task assigned to you is due, and when it is overdue.'],
        ]
          .map(([k, name, text]) => srow(name, text, notifTogs(k, name, np)))
          .join('') +
        mailPane() +
        hookPane()
      );
    case 'calendar': {
      const a = account();
      return (
        H('See the due dates of your open tasks in Outlook, Google Calendar or Apple Calendar.') +
        (!a
          ? LOADING
          : `${S.ui.calUrl ? `<div class="alert ok" style="display:block;margin-bottom:var(--space-200)" role="status"><b>Copy the address now. It won't be shown again.</b><div style="margin-top:var(--space-100)">${copyBox(S.ui.calUrl, 'Copy address')}</div></div>` : ''}
      <p class="muted" style="font-size:var(--fs);max-width:520px">${a.calendar ? 'Your feed is on.' : ''} In your calendar app, choose “add calendar from URL” or “subscribe”, and paste the address. Anyone who has it can see your due dates. Google and Outlook.com can only reach it if this server is on the internet, and may take hours to show a change.</p>
      <div class="row" style="gap:var(--space-100)"><button class="btn ${a.calendar ? 'btn-secondary' : 'btn-primary'}" data-a="newCalendar" id="cal-new">${a.calendar ? 'Replace address' : 'Create address'}</button>${a.calendar ? '<button class="btn btn-danger-ghost" data-a="delCalendar">Turn off</button>' : ''}</div>`)
      );
    }
    case 'profile': {
      const err = S.ui.errors.pname2;
      return (
        H('How you appear to others in the workspace.') +
        `<form data-submit="saveProfile" class="col" style="gap:var(--space-200);max-width:440px">
      <div class="row" style="gap:var(--space-200)">${av(d.me, 'xl', false)}<div><div class="label" style="margin-bottom:var(--space-075)">Avatar color</div><div class="swatches">${['#5A67D8', '#C54B78', '#3B82C4', '#23918A', '#C48A1E', '#8662C9'].map(c => `<button type="button" class="sw ${me().c === c ? 'on' : ''}" style="--c:${c};width:24px;height:var(--h-sm)" data-a="avColor" data-v="${c}" aria-label="Color"></button>`).join('')}</div></div></div>
      <div class="field"><label class="label" for="pf-name">Full name</label><input class="input ${err ? 'is-error' : ''}" id="pf-name" value="${esc(me().name)}">${err ? `<span class="err">${ic('circle-alert', 12)}${err}</span>` : ''}</div>
      <div class="field"><label class="label" for="pf-title">Title</label><input class="input" id="pf-title" value="${esc(me().title)}"></div>
      <div class="field"><label class="label" for="pf-email">Email</label><input class="input" id="pf-email" value="${esc(me().email)}" disabled><span class="hint">This is your sign-in name. It can't be changed.</span></div>
      <div><button class="btn btn-primary" data-a="saveProfile" id="pf-save">Save profile</button></div></form>`
      );
    }
    case 'preferences':
      return (
        H('Personal defaults for how you work.') +
        srow(
          'Open on launch',
          'The page you see when Slate opens.',
          sel(
            'home',
            [
              ['home', 'Home'],
              ['mytasks', 'My Tasks'],
              ['inbox', 'Inbox'],
            ],
            P.home,
          ),
        ) +
        srow(
          'Open tasks in',
          'Side panel keeps your place in the list.',
          sel(
            'openTasks',
            [
              ['drawer', 'Side panel'],
              ['full', 'Full page'],
            ],
            P.openTasks,
          ),
        ) +
        srow('Confirm before deleting tasks', '', tog('confirmDel', P.confirmDel !== false))
      );
    case 'shortcuts':
      return (
        H('Move faster with the keyboard.') +
        SHORTCUTS.map(
          ([g, list]) =>
            `<div class="sblock" style="margin-top:var(--space-250)"><h2>${g}</h2>${list.map(([n, k]) => `<div class="srow" style="padding:var(--space-100) 0"><span>${n}</span><span class="row" style="gap:var(--space-050)">${k.map((x, i) => `${i && k[0] === 'G' ? '<span class="faint" style="font-size:var(--fs-xs)">then</span>' : ''}<kbd>${x}</kbd>`).join('')}</span></div>`).join('')}</div>`,
        ).join('')
      );
    case 'password': {
      const e = S.ui.errors;
      const pw = S.ui.pwNew || '';
      return (
        H("Use a long password you don't use anywhere else.") +
        `${S.ui.pwDone ? `<div class="alert ok" style="margin-bottom:var(--space-200)">${ic('circle-check', 15)}<span>Password updated. Your other sessions were signed out.</span></div>` : ''}<form data-submit="savePassword" class="col" style="gap:var(--space-200);max-width:400px">
      <div class="field"><label class="label" for="pw-cur">Current password</label><input type="password" class="input ${e.pwCur ? 'is-error' : ''}" id="pw-cur" autocomplete="current-password">${e.pwCur ? `<span class="err">${ic('circle-alert', 12)}${e.pwCur}</span>` : ''}</div>
      <div class="field"><label class="label" for="pw-new">New password</label><input type="password" class="input ${e.pwNew ? 'is-error' : ''}" id="pw-new" data-in="pwStrength" value="${esc(pw)}" autocomplete="new-password">${strengthMeter(pw)}${e.pwNew ? `<span class="err">${ic('circle-alert', 12)}${e.pwNew}</span>` : '<span class="hint">At least 10 characters with a number or symbol.</span>'}</div>
      <div class="field"><label class="label" for="pw-conf">Confirm new password</label><input type="password" class="input ${e.pwConf ? 'is-error' : ''}" id="pw-conf" autocomplete="new-password">${e.pwConf ? `<span class="err">${ic('circle-alert', 12)}${e.pwConf}</span>` : ''}</div>
      <div><button class="btn btn-primary" data-a="savePassword" id="pw-save">Update password</button></div></form>`
      );
    }
    case 'twofactor':
      return H('Ask for a code from your phone as well as your password.') + twoFactorPane();
    case 'signins': {
      if (!['Owner', 'Admin'].includes(me().role)) return page404();
      const list = account()?.signins;
      return (
        H('The latest 200 attempts to sign in to this workspace. Entries are kept for 90 days.') +
        (!list
          ? LOADING
          : list
              .map(x => {
                const [text, c] = SIGNIN[x.result];
                const who = D().members.find(m => m.email.toLowerCase() === x.email);
                return srow(
                  `<span class="row" style="gap:var(--space-100);flex-wrap:wrap">${esc(who?.name || x.email)}<span class="badge ${c}">${text}</span></span>`,
                  `${who ? esc(x.email) + ' · ' : ''}${esc(x.dev)} · ${esc(x.ip)}`,
                  `<time class="faint" style="font-size:var(--fs-xs)" datetime="${new Date(x.at).toISOString()}" title="${esc(new Date(x.at).toLocaleString())}">${ago(x.at)}</time>`,
                );
              })
              .join('') || '<p class="faint" style="padding:var(--space-150) 0">Nothing yet.</p>')
      );
    }
    case 'sessions': {
      const list = account()?.sessions;
      return (
        H('Devices currently signed in to your account.') +
        (!list
          ? LOADING
          : list
              .map(x =>
                srow(
                  `<span class="row" style="gap:var(--space-100)">${ic(/iPhone|Android/.test(x.dev) ? 'smartphone' : 'monitor', 15)}${esc(x.dev)}${x.cur ? '<span class="badge green">This device</span>' : ''}</span>`,
                  `${esc(x.ip)} · ${x.cur ? 'Active now' : 'Last used ' + ago(x.seen)}`,
                  x.cur ? '' : `<button class="btn btn-secondary btn-sm" data-a="revokeSession" data-id="${x.id}">Sign out</button>`,
                ),
              )
              .join('') +
            `<div style="margin-top:var(--space-200)"><button class="btn btn-danger-ghost" data-a="revokeAll" ${list.length > 1 ? '' : 'disabled'}>Sign out of all other sessions</button></div>`)
      );
    }
    case 'api': {
      const keys = account()?.keys;
      const key = S.ui.newKey;
      const code = copyBox;
      return (
        H('Let scripts and AI clients work in this workspace as you.') +
        `<form class="row" style="gap:var(--space-100);align-items:flex-end;flex-wrap:wrap;max-width:680px" data-submit="createKey"><div class="field grow" style="min-width:180px"><label class="label" for="key-name">New key name</label><input class="input" id="key-name" maxlength="80" placeholder="e.g. Claude on my laptop"></div>
          <div class="field"><label class="label" for="key-access">Access</label><select class="select" id="key-access" style="width:140px"><option value="">Read and write</option><option value="1">Read only</option></select></div>
          <div class="field"><label class="label" for="key-days">Expires</label><select class="select" id="key-days" style="width:120px"><option value="">Never</option><option value="30">In 30 days</option><option value="90">In 90 days</option><option value="365">In a year</option></select></div><button class="btn btn-primary" data-a="createKey" id="key-create">Create key</button></form>
        ${key ? `<div class="alert ok" style="margin-top:var(--space-200);display:block" role="status"><b>Copy your key now. It won't be shown again.</b><div style="margin-top:var(--space-100)">${code(key, 'Copy key')}</div></div>` : ''}
        <div class="sblock"><h2>Your keys</h2>${
          !keys
            ? LOADING
            : keys
                .map(k =>
                  srow(
                    `<span class="row" style="gap:var(--space-100)">${esc(k.name)}${k.readonly ? '<span class="badge gray">Read only</span>' : ''}${k.client ? '<span class="badge accent">Connected app</span>' : ''}${!k.client && k.expires && k.expires < Date.now() ? '<span class="badge red">Expired</span>' : ''}</span>`,
                    `Created ${ago(k.created)} · ${k.used ? 'Last used ' + ago(k.used) : 'Never used'}${!k.client && k.expires > Date.now() ? ' · Expires ' + fmtDate(new Date(k.expires), true) : ''}`,
                    `<button class="btn btn-danger-ghost btn-sm" data-a="revokeKey" data-id="${k.id}">Revoke</button>`,
                  ),
                )
                .join('') ||
              '<p class="faint" style="padding:var(--space-150) 0">No keys yet. Unless it is read only, a key can do whatever you can do with tasks and projects.</p>'
        }</div>
        <div class="sblock"><h2>Connect an AI app (MCP)</h2>${mcpHelp(key || 'YOUR_KEY')}</div>
        <div class="sblock"><h2>REST API</h2><p class="muted" style="font-size:var(--fs)">Send the same key to <b>${esc(location.origin)}/api/v1</b>. The README lists every endpoint.</p>${code(`curl -H "Authorization: Bearer ${key || 'YOUR_KEY'}" "${location.origin}/api/v1/tasks?assignee=me"`, 'Copy example')}</div>`
      );
    }
  }
  return page404();
}
const copyBox = (text, label) =>
  `<div class="row" style="gap:var(--space-100);align-items:flex-start"><code class="mono grow" style="font-size:var(--fs-xs);padding:var(--space-100) var(--space-150);border:1px solid var(--border);border-radius:var(--r-lg);background:var(--sunken);overflow-wrap:anywhere;user-select:all">${esc(text)}</code><button class="btn btn-secondary btn-sm" data-a="copyText" data-text="${esc(text)}" aria-label="${label}">${ic('copy', 13)}Copy</button></div>`;
/* A kind of notification that is off in Slate isn't sent anywhere. */
function notifTogs(k, name, np) {
  const one = (key, label, on, off) =>
    `<label class="row" style="gap:var(--space-075);font-size:var(--fs-xs);color:var(--text-2)">${label}<input type="checkbox" class="toggle" data-in="npToggle" data-k="${key}" ${on ? 'checked' : ''} ${off ? 'disabled' : ''} aria-label="${name}: ${label}"></label>`;
  const on = np[k] !== false;
  return `<div class="row" style="gap:var(--space-200)">${one(k, 'Slate', on)}${account()?.mail.on ? one('mail_' + k, 'Email', mailsNotif(np, k), !on) : ''}</div>`;
}
function mailPane() {
  const mail = account()?.mail;
  const admin = ['Owner', 'Admin'].includes(me().role);
  if (!mail || (!mail.on && !admin)) return '';
  const why = mail.problem || mail.error;
  return `<div class="sblock"><h2>Email</h2><p class="muted" style="font-size:var(--fs);max-width:520px">${
    mail.on
      ? `Messages go to ${esc(me().email)}, a few minutes after something happens and only if you haven't read it in Slate by then.`
      : 'This server does not send email. Set <code>SMTP_URL</code> and <code>SMTP_FROM</code> on the server to send invites, password resets and notifications. The operations guide explains how.'
  }</p>${why && admin ? `<div class="alert danger" role="alert" style="max-width:520px;margin-bottom:var(--space-150)">${ic('circle-alert', 15)}<span>${mail.problem ? '' : 'The last message could not be sent: '}${esc(why)}</span></div>` : ''}${
    mail.on && admin ? '<button class="btn btn-secondary" data-a="testMail" id="mail-test">Send me a test message</button>' : ''
  }</div>`;
}
function hookPane() {
  const a = account();
  return `<div class="sblock"><h2>Send them to another app</h2><p class="muted" style="font-size:var(--fs);max-width:520px">Slate posts each notification to a webhook address, such as one from Slack, Discord or Mattermost. A test message is sent when you save.</p>${
    a
      ? `<form class="row" data-submit="saveHook" style="gap:var(--space-100);flex-wrap:wrap;max-width:680px"><input class="input grow" id="hook-url" value="${esc(a.webhook || '')}" placeholder="https://" aria-label="Webhook address" inputmode="url" autocomplete="off" style="min-width:220px"><button class="btn btn-primary" data-a="saveHook" id="hook-save">Save</button>${a.webhook ? '<button type="button" class="btn btn-danger-ghost" data-a="delHook">Remove</button>' : ''}</form>`
      : LOADING
  }</div>`;
}
function importPane() {
  const k = S.ui.kaneo || {};
  const r = k.result;
  const list = x => Object.entries(x).map(([n, c]) => `<b class="num">${c}</b> ${n}`).join(', '); // prettier-ignore
  const form = `<form data-submit="kaneoPreview" class="col" style="gap:var(--space-200);max-width:440px">
      <div class="field"><label class="label" for="kn-url">Kaneo address</label><input class="input" id="kn-url" value="${esc(k.url || '')}" placeholder="https://kaneo.example.com" inputmode="url"></div>
      <div class="field"><label class="label" for="kn-key">Kaneo API key</label><input class="input" type="password" id="kn-key" value="${esc(k.key || '')}" autocomplete="off"><span class="hint">Used for this import only. Slate does not store it.</span></div>
      <div><button class="btn ${r ? 'btn-secondary' : 'btn-primary'}" data-a="kaneoPreview" id="kn-preview">${r ? 'Preview again' : 'Preview'}</button></div></form>
      <p class="muted" style="font-size:var(--fs);margin-top:var(--space-200);max-width:520px">Invite people first: tasks are assigned by email address. Importing again adds only what is new and keeps your edits.</p>`;
  if (!r) return form;
  if (r.applied)
    return `<div class="alert ok" role="status">${ic('circle-check', 15)}<span>Imported ${list(r.made)}. Each project is private to you and its people; change that under Share.</span></div><button class="btn btn-primary" data-a="go" data-r="projects" style="margin-top:var(--space-200)">Open projects</button>`;
  const any = Object.values(r.made).some(Boolean);
  return `${form}<div class="sblock" role="status"><h2>Preview</h2><p style="font-size:var(--fs)">${any ? `Will add ${list(r.made)}.` : 'Nothing new to import.'} <span class="muted">Already here: ${list(r.kept)}.</span></p>
    ${
      k.cols.length
        ? `<div class="col" style="gap:var(--space-100);margin:var(--space-150) 0"><span class="label">Columns without a match</span>${k.cols
            .map(
              (c, i) =>
                `<label class="row" style="gap:var(--space-150);font-size:var(--fs)"><span style="width:160px" class="trunc">${esc(c)}</span><select class="select" data-in="kaneoMap" data-i="${i}" style="width:220px"><option value="">To Do, with a label</option>${STATUSES.map(s => `<option value="${s.id}" ${k.map[c] === s.id ? 'selected' : ''}>${s.name}</option>`).join('')}</select></label>`,
            )
            .join('')}</div>`
        : ''
    }
    ${r.notes.map(n => `<details style="font-size:var(--fs);padding:var(--space-100) 0;border-top:1px solid var(--divider)"><summary style="cursor:pointer">${esc(n.text)} <span class="faint num">(${n.n})</span></summary><div class="muted" style="padding:var(--space-075) 0 0 var(--space-200)">${n.items.map(esc).join('<br>')}${n.n > n.items.length ? `<br>and ${n.n - n.items.length} more` : ''}</div></details>`).join('')}
    ${any ? '<button class="btn btn-primary" data-a="kaneoImport" id="kn-import" style="margin-top:var(--space-200)">Import</button>' : ''}</div>`;
}
/* How each app connects. Those with a login need no key: they open Slate, and the person allows them there. */
function mcpHelp(key) {
  const url = location.origin + '/mcp';
  const header = `"Authorization: Bearer ${key}"`;
  const p = html => `<p class="muted" style="font-size:var(--fs);max-width:560px;margin:var(--space-200) 0 var(--space-100)">${html}</p>`;
  const cmd = text => copyBox(text, 'Copy');
  const web = 'Leave the key out: it sends you to Slate to allow it. This needs a Slate server that is on the internet with HTTPS.';
  const apps = {
    claude: [
      'Claude',
      () =>
        p('<b>Claude Code.</b> Run this with a key from above:') +
        cmd(`claude mcp add --transport http slate ${url} --header ${header}`) +
        p(`<b>claude.ai and the Claude apps.</b> Add a custom connector with the address below. ${web}`) +
        cmd(url),
    ],
    openai: [
      'OpenAI',
      () =>
        p('<b>Codex.</b> No key needed. This opens Slate, where you allow it. To sign in again later, run <code>codex mcp login slate</code>.') +
        cmd(`codex mcp add slate --url ${url}`) +
        p(`<b>ChatGPT.</b> Turn on developer mode in its settings, then create an app with the address below and OAuth as the sign-in. ${web}`) +
        cmd(url),
    ],
    gemini: [
      'Gemini',
      () =>
        p('<b>Gemini CLI.</b> Run this with a key from above:') +
        cmd(`gemini mcp add --scope user --transport http --header ${header} slate ${url}`) +
        p('Or leave out the <code>--header</code> part and type <code>/mcp auth slate</code> in Gemini CLI to sign in without a key.') +
        p(`<b>Gemini app.</b> Add a custom app under Connected Apps with the address below. ${web}`) +
        cmd(url),
    ],
    local: [
      'Local models',
      () =>
        p('<b>LM Studio.</b> Open Program → Install → Edit mcp.json, and add this with a key from above:') +
        cmd(JSON.stringify({ mcpServers: { slate: { url, headers: { Authorization: `Bearer ${key}` } } } }, null, 2)) +
        p(
          '<b>Open WebUI, for models in Ollama.</b> As an admin, add an external tool server of the type MCP (Streamable HTTP) with this address. Choose Bearer and paste a key.',
        ) +
        cmd(url) +
        p('Any other app that supports MCP over HTTP works with the same address and key. Choose a model that can use tools.'),
    ],
  };
  const on = apps[S.ui.mcpApp] ? S.ui.mcpApp : 'claude';
  return `<div class="seg" role="group" aria-label="AI app">${Object.entries(apps)
    .map(([k, [name]]) => `<button class="${k === on ? 'on' : ''}" aria-pressed="${k === on}" data-a="set" data-k="mcpApp" data-v="${k}">${name}</button>`)
    .join('')}</div>${apps[on][1]()}`;
}
const SIGNIN = {
  ok: ['Signed in', 'green'],
  link: ['Signed in with a link', 'green'],
  asked: ['Password correct, code asked', 'gray'],
  password: ['Wrong email or password', 'red'],
  code: ['Wrong code', 'red'],
};
function twoFactorPane() {
  const a = account();
  const s = S.ui.totp;
  if (!a) return LOADING;
  const field = (id, label, attrs) => `<div class="field"><label class="label" for="${id}">${label}</label><input class="input" id="${id}" ${attrs}></div>`;
  const pw = field('tf-pw', 'Current password', 'type="password" autocomplete="current-password"');
  const code = label => field('tf-code', label, 'autocomplete="one-time-code" autocapitalize="characters" spellcheck="false" maxlength="24"');
  if (s?.codes)
    return `<div class="alert ok" role="status">${ic('circle-check', 15)}<span>Two-factor sign-in is on. Your other sessions were signed out.</span></div>
      <div class="sblock"><h2>Save your recovery codes</h2><p class="muted" style="font-size:var(--fs)">Each one signs you in once if you lose your phone. They won't be shown again.</p>
      <pre class="mono" style="font-size:var(--fs);line-height:1.8;padding:var(--space-150) var(--space-200);border:1px solid var(--border);border-radius:var(--r-lg);background:var(--sunken);user-select:all;margin:var(--space-150) 0">${s.codes.join('\n')}</pre>
      <div class="row" style="gap:var(--space-100)"><button class="btn btn-secondary" data-a="copyText" data-text="${s.codes.join('\n')}">${ic('copy', 14)}Copy codes</button><button class="btn btn-primary" data-a="totpDone">I saved them</button></div></div>`;
  if (a.totp)
    return `<div class="alert ${a.recovery > 2 ? 'ok' : 'info'}">${ic('shield-check', 15)}<span>Two-factor sign-in is on. You have ${a.recovery} recovery code${a.recovery === 1 ? '' : 's'} left.${a.recovery > 2 ? '' : ' To get new ones, turn it off and on again.'}</span></div>
      <div class="sblock"><h2>Turn it off</h2><form data-submit="totpOff" class="col" style="gap:var(--space-200);max-width:400px">${pw}${code('Code from your app, or a recovery code')}
      <div><button class="btn btn-danger-ghost" data-a="totpOff" id="tf-off">Turn off two-factor sign-in</button></div></form></div>`;
  if (!s)
    return `<p class="muted" style="font-size:var(--fs);max-width:520px">You need an authenticator app, such as Google Authenticator, 1Password or Aegis. API keys keep working without a code.</p><button class="btn btn-primary" data-a="totpStart" id="tf-start" style="margin-top:var(--space-100)">Set up two-factor sign-in</button>`;
  return `<ol class="col" style="gap:var(--space-250);max-width:440px;padding-left:var(--space-250);font-size:var(--fs)">
    <li>Scan this with your authenticator app.
      <div style="width:180px;padding:var(--space-150);margin:var(--space-150) 0;background:#fff;border-radius:var(--r-lg);border:1px solid var(--border)" role="img" aria-label="QR code with your setup key">${s.qr}</div>
      <span class="muted">On this phone, <a class="link" href="${esc(s.uri)}">open it in your app</a>. Or type this key: <code class="mono" style="overflow-wrap:anywhere;user-select:all">${s.secret.match(/.{4}/g).join(' ')}</code></span></li>
    <li>Confirm with your password and the code the app shows.
      <form data-submit="totpOn" class="col" style="gap:var(--space-200);margin-top:var(--space-150)">${pw}${code('6-digit code')}
      <div class="row" style="gap:var(--space-100)"><button class="btn btn-primary" data-a="totpOn" id="tf-on">Turn on</button><button type="button" class="btn btn-ghost" data-a="totpDone">Cancel</button></div></form></li></ol>`;
}
const LOADING = '<p class="faint" style="padding:var(--space-150) 0" role="status">Loading…</p>';
/* Fetched the first time a page asks for it, then rendered again. */
function account() {
  if (!S.ui.account && !account.busy) {
    account.busy = true;
    reloadAccount()
      .catch(e => toast(e.message, { kind: 'err' }))
      .finally(() => (account.busy = false));
  }
  return S.ui.account;
}
export function strengthMeter(pw) {
  let s = 0;
  if (pw.length >= 8) s++;
  if (pw.length >= 12) s++;
  if (/[0-9]/.test(pw) && /[a-zA-Z]/.test(pw)) s++;
  if (/[^a-zA-Z0-9]/.test(pw)) s++;
  const c = ['var(--red)', 'var(--red)', 'var(--amber)', 'var(--green)', 'var(--green)'][s];
  const n = ['Too short', 'Weak', 'Fair', 'Good', 'Strong'][s];
  return pw
    ? `<div class="row" style="gap:var(--space-100)"><div class="strength grow" aria-hidden="true">${[0, 1, 2, 3].map(i => `<i class="${i < s ? 'on' : ''}" style="--c:${c}"></i>`).join('')}</div><span style="font-size:var(--fs-xs);color:${c};width:60px;text-align:right">${n}</span></div>`
    : '';
}
