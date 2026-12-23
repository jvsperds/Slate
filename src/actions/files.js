/* =====================================================================
   ACTIONS · FILES: uploads, folders, storage limits
   ===================================================================== */
import { $ } from '../core/utils.js';
import { MAX_FILE, fmtMb } from '../core/constants.js';
import { D, S } from '../core/store.js';
import { mutate, toast } from '../ui/toast.js';
import { render } from '../shell/render.js';
import { cleanFolder, handleFiles } from '../features/uploads.js';
import { openModal } from '../overlays/modals.js';
import { A, IN } from './actions.js';

IN.uploadFiles = el => {
  handleFiles(el.files, { project: el.dataset.project, task: el.dataset.task, folder: el.dataset.folder });
  el.value = '';
};

A.openDir = el => {
  S.ui.fileDir = { pid: el.dataset.project, path: el.dataset.path };
  S.ui.fileQ = '';
  render();
};
A.newFolder = el => {
  const { project, path } = el.dataset;
  openModal({
    type: 'prompt',
    title: 'New folder',
    label: 'Folder name',
    ok: 'Open folder',
    run: v => {
      if (cleanFolder(v)) A.openDir({ dataset: { project, path: cleanFolder(`${path}/${v}`) } });
    },
  });
};
A.moveFile = el => {
  const f = D().files.find(x => x.id === el.dataset.id);
  S.ui.pop = null;
  openModal({
    type: 'prompt',
    title: 'Move to folder',
    label: 'Folder, such as Contracts/2026. Leave empty for the top level.',
    value: f.folder,
    ok: 'Move',
    run: v => {
      const to = cleanFolder(v);
      if (to === f.folder) return;
      mutate(() => (f.folder = to));
      toast(`Moved ${f.name} to ${to || 'the top level'}`);
    },
  });
};

A.saveLimits = () => {
  const read = (id, unit) => {
    const n = Math.round(+$(id).value * unit);
    return n >= 0 && n <= 1e8 ? n : NaN;
  };
  const limits = { total: read('#lim-total', 1024), project: read('#lim-project', 1024), file: read('#lim-file', 1) };
  if (Object.values(limits).some(Number.isNaN)) return toast('Enter limits as numbers, 0 or more', { kind: 'err' });
  if (limits.file > MAX_FILE) return toast(`One file can be at most ${fmtMb(MAX_FILE)}`, { kind: 'err' });
  mutate(() => (D().ws.limits = limits));
  toast('Storage limits saved');
};
