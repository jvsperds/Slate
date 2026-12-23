/* ---------- UPLOADS: a queue, so a whole folder can be sent at once ---------- */
import { uid } from '../core/utils.js';
import { MAX_FILE, fmtMb } from '../core/constants.js';
import { D, S } from '../core/store.js';
import { upload } from '../core/sync.js';
import { fileType } from '../ui/helpers.js';
import { toast } from '../ui/toast.js';
import { render } from '../shell/render.js';

const MB = 1024 * 1024;
const AT_ONCE = 3;
export const cleanFolder = v => v.split(/[\\/]+/).map(s => s.trim()).filter(s => s && s !== '.' && s !== '..').join('/'); // prettier-ignore

export async function handleFiles(files, ctx) {
  const max = D().ws.limits.file || MAX_FILE;
  const todo = [...(files || [])].filter(f => {
    if (f.size <= max * MB) return true;
    toast(`${f.name} is too large. The limit is ${fmtMb(max)} per file.`, { kind: 'err' });
  });
  if (!todo.length) return;
  const ups = todo.map(file => {
    // A folder picked whole keeps its shape.
    const inside = (file.webkitRelativePath || '').split('/').slice(0, -1).join('/');
    return { id: uid('u'), name: file.name, project: ctx.project, task: ctx.task, folder: cleanFolder(`${ctx.folder || ''}/${inside}`), pct: 0, file };
  });
  S.ui.uploads = [...(S.ui.uploads || []), ...ups];
  render();
  const failed = [];
  const queue = [...ups];
  const work = async () => {
    for (let up; (up = queue.shift());) {
      try {
        await upload(up.file, { project: up.project, task: up.task, folder: up.folder, type: fileType(up.name) }, pct => {
          up.pct = pct;
          document.getElementById('upbar-' + up.id)?.style.setProperty('--p', pct / 100);
          const label = document.getElementById('upct-' + up.id);
          if (label) label.textContent = pct + '%';
        });
      } catch (e) {
        failed.push({ up, e });
      }
      S.ui.uploads = S.ui.uploads.filter(x => x !== up);
      render();
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, work));
  const ok = ups.length - failed.length;
  if (ok) toast(ok > 1 ? `Uploaded ${ok} files` : `Uploaded ${ups.find(u => !failed.some(f => f.up === u)).name}`);
  if (failed.length)
    toast(`Could not upload ${failed.length > 1 ? `${failed.length} files` : failed[0].up.name}: ${failed[0].e.message}`, {
      kind: 'err',
      ms: 8000,
      action: 'Try again',
      onAction: () =>
        handleFiles(
          failed.map(x => x.up.file),
          ctx,
        ),
    });
}
