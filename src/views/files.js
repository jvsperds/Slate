/* ---------- FILES: one project's folders, or everything in the workspace ---------- */
import { ago, esc } from '../core/utils.js';
import { ic } from '../core/icons.js';
import { MAX_FILE, fmtMb } from '../core/constants.js';
import { D, S, mem, proj, task, visibleProjects } from '../core/store.js';
import { FT, av, empty, filePrev, fileType, fsize, pIcon, progBar } from '../ui/helpers.js';

/* Copies of a file share its bytes. */
export const bytesOf = files => [...new Map(files.map(f => [f.blob || f.id, f.bytes || 0])).values()].reduce((a, b) => a + b, 0);
const count = n => `${n} file${n === 1 ? '' : 's'}`;
export function storageBar(used, max) {
  const pct = max ? Math.min(100, Math.round((used / (max * 1048576)) * 100)) : 0;
  return `<div class="row" style="gap:var(--space-150);font-size:var(--fs)"><span class="num">${fsize(used)} used${max ? ` of ${fmtMb(max)}` : ''}</span>${max ? progBar(pct, pct >= 90 ? 'red' : pct >= 75 ? 'amber' : '') : ''}</div>`;
}

const dirBtn = (pid, path, name) => `<button class="link" data-a="openDir" data-project="${pid}" data-path="${esc(path)}">${esc(name)}</button>`;
const fileCard = f =>
  `<div class="fcard" data-ctx="file" data-id="${f.id}" data-a="previewFile" data-mouse>${filePrev(f)}<div class="fi"><span class="fn trunc" data-a="previewFile" data-id="${f.id}">${esc(f.name)}</span><span class="fm">${f.size} · ${esc(mem(f.by)?.name.split(' ')[0])} · ${ago(f.at)}</span></div><button class="ibtn ibtn-xs more" data-a="ctxBtn" data-ctx="file" data-id="${f.id}" aria-label="File options">${ic('ellipsis', 13)}</button></div>`;
const fileRow = (f, where) =>
  `<tr data-ctx="file" data-id="${f.id}"><td style="padding-left:var(--space-200)"><span class="row"><span class="ftype" style="--c:${FT[f.type].c}">${ic(FT[f.type].i, 14)}</span><button class="fopen" data-a="previewFile" data-id="${f.id}">${esc(f.name)}</button>${f.task && task(f.task) ? `<button class="badge" data-a="openTask" data-id="${f.task}">${ic('link', 10)}${task(f.task).key}</button>` : ''}</span></td>${where ? `<td style="text-align:left" class="muted">${esc([where !== 'folder' && proj(f.project)?.name, f.folder].filter(Boolean).join('/') || 'Top level')}</td>` : ''}<td style="text-align:left" class="muted">${FT[f.type].n}</td><td style="text-align:left" class="num muted">${f.size}</td><td style="text-align:left"><span class="row">${av(f.by, 'sm', false)}${esc(mem(f.by)?.name)}</span></td><td style="text-align:left" class="muted">${ago(f.at)}</td><td><button class="ibtn ibtn-sm" data-a="ctxBtn" data-ctx="file" data-id="${f.id}" aria-label="File options">${ic('ellipsis', 14)}</button></td></tr>`;
const list = (fs, where) =>
  S.ui.fileView === 'grid'
    ? `<div class="fgrid">${fs.map(fileCard).join('')}</div>`
    : `<div class="panel" style="overflow-x:auto"><table class="perm-t" style="min-width:680px"><thead><tr><th style="padding-left:var(--space-200)">Name</th>${where ? '<th style="text-align:left">Folder</th>' : ''}<th style="text-align:left">Type</th><th style="text-align:left">Size</th><th style="text-align:left">Uploaded by</th><th style="text-align:left">Date</th><th><span class="sr">Actions</span></th></tr></thead><tbody>${fs.map(f => fileRow(f, where)).join('')}</tbody></table></div>`;

/* Search, type and sort apply to both pages. */
function find(files) {
  const { fileQ, fileType: ft = 'all', fileSort: sort = 'date' } = S.ui;
  const q = (fileQ || '').toLowerCase();
  return {
    filtered: !!q || ft !== 'all',
    hits: files
      .filter(f => (!q || `${f.folder}/${f.name}`.toLowerCase().includes(q)) && (ft === 'all' || f.type === ft))
      .sort((a, b) => (sort === 'name' ? a.name.localeCompare(b.name) : sort === 'type' ? a.type.localeCompare(b.type) : sort === 'size' ? b.bytes - a.bytes : b.at - a.at)), // prettier-ignore
  };
}
function toolbar(right) {
  const { fileType: ft = 'all', fileSort: sort = 'date', fileView: view } = S.ui;
  const opts = (list, on) => list.map(([k, n]) => `<option value="${k}" ${on === k ? 'selected' : ''}>${n}</option>`).join('');
  return `<div class="toolbar">
      <div class="inwrap">${ic('search', 13)}<input class="input search-sm" id="file-q" data-in="fileQ" placeholder="Search files" value="${esc(S.ui.fileQ || '')}" aria-label="Search files"></div>
      <select class="select" style="height:28px;width:auto;font-size:var(--fs-xs)" data-in="fileType" aria-label="Filter by type">${opts(
        [
          ['all', 'All types'],
          ...Object.entries(FT)
            .filter(([k]) => k !== 'other')
            .map(([k, v]) => [k, v.n]),
        ],
        ft,
      )}</select>
      <select class="select" style="height:28px;width:auto;font-size:var(--fs-xs)" data-in="fileSort" aria-label="Sort">${opts(
        [
          ['date', 'Sort: Newest'],
          ['name', 'Sort: Name'],
          ['type', 'Sort: Type'],
          ['size', 'Sort: Largest'],
        ],
        sort,
      )}</select>
      <span class="sp"></span>
      <div class="seg">${[
        ['grid', 'layout-grid'],
        ['list', 'list'],
      ]
        .map(([k, i]) => `<button class="${view === k ? 'on' : ''}" data-a="set" data-k="fileView" data-v="${k}" aria-label="${k} view">${ic(i, 13)}</button>`)
        .join('')}</div>
      ${right}
    </div>`;
}
const noHits = () => empty('search-x', 'No results found', 'No files match your search.');

export function filesHtml(pid) {
  const all = D().files.filter(f => f.project === pid);
  const dir = S.ui.fileDir?.pid === pid ? S.ui.fileDir.path : '';
  const { filtered, hits } = find(all);
  const here = filtered ? hits : hits.filter(f => f.folder === dir);
  const dirs = new Map();
  if (!filtered)
    for (const f of all) {
      if (f.folder === dir || (dir && !f.folder.startsWith(dir + '/'))) continue;
      const name = f.folder.slice(dir ? dir.length + 1 : 0).split('/')[0];
      dirs.set(name, [...(dirs.get(name) || []), f]);
    }
  const ups = (S.ui.uploads || []).filter(x => x.project === pid);
  const { limits } = D().ws;
  const into = `data-in="uploadFiles" data-project="${pid}" data-folder="${esc(dir)}"`;
  const parts = dir.split('/').filter(Boolean);
  return `${toolbar(`<button class="btn btn-ghost" data-a="newFolder" data-project="${pid}" data-path="${esc(dir)}" aria-label="New folder">${ic('folder-plus', 14)}<span class="hide-m">New folder</span></button>
      <label class="btn btn-ghost hide-m" style="cursor:pointer">${ic('folder-up', 14)}Upload folder<input type="file" webkitdirectory multiple hidden ${into}></label>
      <label class="btn btn-primary btn-sm" style="cursor:pointer">${ic('upload', 13)}Upload<input type="file" multiple hidden ${into}></label>`)}
    <div class="page wide" style="padding-top:var(--space-200);width:100%">
      <div class="fhead"><nav class="row" aria-label="Folder" style="gap:var(--space-075);min-width:0;flex-wrap:wrap">${dir ? dirBtn(pid, '', 'Files') : '<b>Files</b>'}${parts.map((n, i) => `<span class="faint">/</span>${i < parts.length - 1 ? dirBtn(pid, parts.slice(0, i + 1).join('/'), n) : `<b>${esc(n)}</b>`}`).join('')}</nav><span class="sp"></span><div class="fuse">${storageBar(bytesOf(all), limits.project)}</div></div>
      <label class="dropzone" data-dropzone="${pid}" data-folder="${esc(dir)}" style="margin-bottom:var(--space-200)">${ic('upload-cloud', 18)}<span>Drop files here or <span class="link">browse</span> — up to ${fmtMb(limits.file || MAX_FILE)} each</span><input type="file" multiple hidden ${into}></label>
      ${
        ups.length
          ? `<div class="col" style="gap:var(--space-075);margin-bottom:var(--space-200)">${ups
              .slice(0, 5)
              .map(
                x =>
                  `<div class="upl"><span class="ftype" style="--c:${FT[fileType(x.name)].c}">${ic(FT[fileType(x.name)].i, 14)}</span><div class="grow"><div class="row"><span class="trunc" style="font-weight:500">${esc(x.name)}</span><span class="sp"></span><span class="faint num" style="font-size:var(--fs-xs)" id="upct-${x.id}">${x.pct}%</span></div><div class="prog" style="margin-top:var(--space-075)"><i id="upbar-${x.id}" style="--p:${x.pct / 100}"></i></div></div></div>`,
              )
              .join('')}${ups.length > 5 ? `<span class="faint" style="font-size:var(--fs-xs)">and ${ups.length - 5} more waiting</span>` : ''}</div>`
          : ''
      }
      ${
        dirs.size
          ? `<div class="fdirs">${[...dirs]
              .sort(([a], [b]) => a.localeCompare(b))
              .map(
                ([name, fs]) =>
                  `<button class="fdir" data-a="openDir" data-project="${pid}" data-path="${esc(dir ? `${dir}/${name}` : name)}">${ic('folder', 18)}<span class="grow"><span class="fn trunc">${esc(name)}</span><span class="fm">${count(fs.length)} · ${fsize(bytesOf(fs))}</span></span></button>`,
              )
              .join('')}</div>`
          : ''
      }
      ${
        here.length
          ? list(here, filtered && 'folder')
          : filtered
            ? noHits()
            : dirs.size
              ? ''
              : dir
                ? empty('folder-open', 'This folder is empty', 'Upload something to keep the folder. Empty folders are not saved.')
                : empty('folder-open', 'No files yet', 'Upload designs, documents, and assets to share them with the project.')
      }
    </div>`;
}

export function pageFiles() {
  const { limits, used } = D().ws;
  const by = Object.groupBy(D().files, f => f.project);
  const { filtered, hits } = find(D().files);
  const recent = filtered ? hits : hits.slice(0, 12);
  return `<div class="page flush"><div class="ph"><div><h1>Files</h1><p>Everything stored in your projects.</p></div><span class="sp"></span><div class="fuse">${storageBar(used, limits.total)}</div></div>
  ${toolbar('')}<div class="page wide" style="padding-top:var(--space-200);width:100%">
    ${
      filtered
        ? ''
        : `<div class="fdirs">${visibleProjects()
            .map(p => {
              const fs = by[p.id] || [];
              return `<button class="fdir" data-a="go" data-r="project" data-id="${p.id}" data-tab="files">${pIcon(p)}<span class="grow"><span class="fn trunc">${esc(p.name)}</span><span class="fm">${count(fs.length)} · ${fsize(bytesOf(fs))}</span></span></button>`;
            })
            .join('')}</div>`
    }
    ${recent.length ? `<h2 class="fsub">${filtered ? count(hits.length) : { name: 'By name', type: 'By type', size: 'Largest files' }[S.ui.fileSort] || 'Recent files'}</h2>${list(recent, 'project')}` : filtered ? noHits() : empty('folder-open', 'No files yet', 'Open a project to upload its first file.')}
  </div></div>`;
}
