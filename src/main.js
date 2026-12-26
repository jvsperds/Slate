/* =====================================================================
   ENTRY: styles, then every module in dependency order (several register
   global listeners or add handlers to the action table when they load), then boot.
   ===================================================================== */
import './styles/index.css';
import './core/utils.js';
import './core/icons.js';
import './core/constants.js';
import './core/store.js';
import './ui/helpers.js';
import './core/theme.js';
import './ui/toast.js';
import './ui/tooltip.js';
import './ui/select.js';
import './shell/render.js';
import './shell/layout.js';
import './shell/skeletons.js';
import './shell/view-engine.js';
import './components/task-list.js';
import './pages/home.js';
import './pages/overview.js';
import './pages/my-tasks.js';
import './pages/tasks.js';
import './pages/inbox.js';
import './pages/notifications.js';
import './pages/favorites.js';
import './pages/projects.js';
import './pages/members.js';
import './pages/activity.js';
import './pages/search.js';
import './pages/errors.js';
import './pages/time.js';
import './pages/project.js';
import './views/project-overview.js';
import './views/board.js';
import './views/table.js';
import './views/calendar.js';
import './views/timeline.js';
import './views/files.js';
import './overlays/drawer.js';
import './overlays/modals.js';
import './overlays/popovers.js';
import './overlays/context-menu.js';
import './overlays/palette.js';
import './pages/settings.js';
import './pages/auth.js';
import './pages/design-system.js';
import './actions/actions.js';
import './actions/events.js';
import './actions/keyboard.js';
import './actions/drag-drop.js';
import './features/columns.js';
import './features/fields.js';
import './features/labels.js';
import './features/teams.js';
import './features/subtasks.js';
import './features/archive.js';
import './features/pages.js';
import './features/relations.js';
import './actions/columns.js';
import './actions/fields.js';
import './actions/labels.js';
import './actions/teams.js';
import './actions/subtasks.js';
import './actions/archive.js';
import './actions/export.js';
import './actions/pages.js';
import './actions/relations.js';
import './actions/time.js';
import './actions/planning.js';
import './actions/files.js';
import './actions/links.js';
import { S, D } from './core/store.js';
import { api, connectUi } from './core/sync.js';
import { toast } from './ui/toast.js';
import { A, enterApp, openHash } from './actions/actions.js';
import { render, go } from './shell/render.js';

connectUi({ render, toast });

async function boot() {
  const link = location.hash.match(/^#(setup|join)\/([\w-]+)$/);
  try {
    const s = await api('GET', '/api/auth/status');
    S.ui.canMail = s.mail;
    if (link) {
      history.replaceState(null, '', location.pathname); // one-time secrets don't belong in the history
      S.ui.link = link[2];
      if (link[1] === 'join') S.ui.linkInfo = await api('POST', '/api/auth/link', { token: link[2] });
      S.ui.auth = link[1];
    } else {
      if (s.signedIn) return await enterApp();
      S.ui.auth = s.setUp ? 'login' : 'setup';
    }
  } catch (e) {
    S.ui.auth = link && e.status >= 400 && e.status < 500 ? 'badlink' : 'offline';
  }
  render();
}
A.retryBoot = boot;

const live = document.createElement('div');
live.id = 'sr-live';
live.className = 'sr';
live.setAttribute('aria-live', 'polite');
document.body.appendChild(live);
// not hashchange: it stays silent between two entries with the same address
addEventListener('popstate', () => {
  if (/^#(setup|join)\//.test(location.hash)) location.reload();
  else if (!S.ui.auth) openHash();
});
boot();

// Dev-only handle for debugging and screenshot tooling; stripped from production builds.
if (import.meta.env.DEV) window.__slate = { S, D, A, go, render };
