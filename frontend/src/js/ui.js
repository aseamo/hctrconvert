/* ============================================================
   HctrConvert — Pure UI & DOM Rendering Helpers
   ============================================================ */

import { EXTENSION_GROUPS, FORMATS, getTargetCompatibility } from './config.js';
import { state } from './state.js';

function createIcon(classes) {
  const icon = document.createElement('i');
  icon.className = classes;
  icon.setAttribute('aria-hidden', 'true');
  return icon;
}

export function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function getFileTypeInfo(filename) {
  const ext = filename.split('.').pop().toLowerCase();
  if (EXTENSION_GROUPS.document.includes(ext)) return { type: 'document', icon: 'fa-regular fa-file-lines', cls: 'document' };
  if (EXTENSION_GROUPS.image.includes(ext))    return { type: 'image',    icon: 'fa-regular fa-image',      cls: 'image' };
  if (EXTENSION_GROUPS.audio.includes(ext))    return { type: 'audio',    icon: 'fa-solid fa-music',        cls: 'audio' };
  if (EXTENSION_GROUPS.video.includes(ext))    return { type: 'video',    icon: 'fa-solid fa-film',         cls: 'video' };
  return { type: 'other', icon: 'fa-regular fa-file', cls: 'other' };
}

export function renderWorkspaceBadge(tab) {
  const badge = document.getElementById('activeCategoryBadge');
  const cfg = FORMATS[tab];
  if (!badge || !cfg) return;
  badge.replaceChildren(createIcon(cfg.icon), document.createTextNode(` ${cfg.label}`));
}

export function renderFileList({ onRemoveFile, onClearAll }) {
  const list = document.getElementById('fileList');
  list.replaceChildren();

  if (!state.files.length) return;

  if (state.files.length > 1) {
    const header = document.createElement('div');
    header.className = 'file-list-header';

    const countSpan = document.createElement('span');
    countSpan.textContent = `${state.files.length} files queued`;

    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'clear-all-btn';
    clearBtn.append(createIcon('fa-solid fa-trash-can'), document.createTextNode(' Clear all'));
    clearBtn.addEventListener('click', onClearAll);

    header.append(countSpan, clearBtn);
    list.appendChild(header);
  }

  state.files.forEach((file, i) => {
    const info = getFileTypeInfo(file.name);
    const item = document.createElement('div');
    item.className = 'file-item';

    const iconBox = document.createElement('div');
    iconBox.className = `file-icon ${info.cls}`;
    iconBox.appendChild(createIcon(info.icon));

    const fileInfo = document.createElement('div');
    fileInfo.className = 'file-info';

    const nameEl = document.createElement('div');
    nameEl.className = 'file-name';
    nameEl.title = file.name;
    nameEl.textContent = file.name;

    const sizeEl = document.createElement('div');
    sizeEl.className = 'file-size';
    sizeEl.textContent = formatBytes(file.size);

    fileInfo.append(nameEl, sizeEl);

    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'file-remove';
    removeBtn.title = 'Remove file';
    removeBtn.setAttribute('aria-label', `Remove ${file.name}`);
    removeBtn.appendChild(createIcon('fa-solid fa-xmark'));
    removeBtn.addEventListener('click', () => onRemoveFile(i));

    item.append(iconBox, fileInfo, removeBtn);
    list.appendChild(item);
  });
}

export function renderFormatGrid(onSelectFormat) {
  const grid = document.getElementById('formatGrid');
  grid.replaceChildren();
  const tab = FORMATS[state.activeTab];

  // Clear selectedFormat if it became incompatible with newly added files
  if (state.selectedFormat) {
    const check = getTargetCompatibility(state.activeTab, state.files, state.selectedFormat, state.dependencies);
    if (!check.allowed) {
      state.selectedFormat = null;
    }
  }

  tab.outputs.forEach((fmt) => {
    const compat = getTargetCompatibility(state.activeTab, state.files, fmt, state.dependencies);
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'format-chip' + (state.selectedFormat === fmt ? ' selected' : '');
    chip.textContent = fmt.toUpperCase();
    chip.disabled = !compat.allowed;
    if (!compat.allowed) {
      chip.title = compat.reason;
    }
    chip.addEventListener('click', () => {
      if (compat.allowed) onSelectFormat(fmt);
    });
    grid.appendChild(chip);
  });
}

export function renderOptionsPanel() {
  const panel = document.getElementById('optionsPanel');
  panel.replaceChildren();
  state.options = {};

  const tab = FORMATS[state.activeTab];
  tab.options.forEach((opt) => {
    const group = document.createElement('div');
    group.className = 'option-group';
    const label = document.createElement('label');
    label.htmlFor = `opt_${opt.id}`;
    label.textContent = opt.label;
    group.appendChild(label);

    let inputEl;
    if (opt.type === 'select') {
      inputEl = document.createElement('select');
      inputEl.className = 'option-input';
      inputEl.id = `opt_${opt.id}`;
      opt.choices.forEach((choice) => {
        const option = document.createElement('option');
        option.value = choice;
        option.textContent = choice;
        option.selected = choice === opt.default;
        inputEl.appendChild(option);
      });
    } else {
      inputEl = document.createElement('input');
      inputEl.type = 'number';
      inputEl.className = 'option-input';
      inputEl.id = `opt_${opt.id}`;
      inputEl.value = opt.default;
      if (opt.min !== undefined) inputEl.min = String(opt.min);
      if (opt.max !== undefined) inputEl.max = String(opt.max);
    }

    inputEl.addEventListener('change', (e) => {
      state.options[opt.id] = e.target.value;
    });

    group.appendChild(inputEl);
    panel.appendChild(group);
    state.options[opt.id] = opt.default;
  });
}

let toastTimeout;
export function showToast(message, type = 'info') {
  let toast = document.getElementById('toast');
  if (!toast) {
    toast = document.createElement('div');
    toast.id = 'toast';
    toast.setAttribute('role', 'status');
    toast.setAttribute('aria-live', 'polite');
    toast.className = 'toast-banner';
    document.body.appendChild(toast);
  }

  const colors = {
    error: '#ef4444',
    success: '#22c55e',
    info: '#f97316',
  };

  toast.style.background = colors[type] || colors.info;
  toast.textContent = message;
  toast.style.display = 'block';

  clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => {
    toast.style.display = 'none';
  }, 3500);
}

export function hideProgress() {
  document.getElementById('progressArea').style.display = 'none';
  document.getElementById('progressFiles').replaceChildren();
}

export function renderProgressList(files) {
  document.getElementById('progressArea').style.display = 'block';
  const progressFiles = document.getElementById('progressFiles');
  progressFiles.replaceChildren();

  files.forEach((file, i) => {
    const item = document.createElement('div');
    item.className = 'progress-item';
    item.id = `prog_${i}`;

    const header = document.createElement('div');
    header.className = 'progress-header';

    const nameEl = document.createElement('span');
    nameEl.className = 'progress-name';
    nameEl.textContent = file.name;

    const statusEl = document.createElement('span');
    statusEl.className = 'progress-status converting';
    statusEl.id = `status_${i}`;
    statusEl.textContent = 'Uploading…';

    header.append(nameEl, statusEl);

    const barWrap = document.createElement('div');
    barWrap.className = 'progress-bar-wrap';

    const barFill = document.createElement('div');
    barFill.className = 'progress-bar-fill';
    barFill.id = `bar_${i}`;
    barFill.style.width = '0%';
    barWrap.appendChild(barFill);

    const actionsEl = document.createElement('div');
    actionsEl.className = 'progress-actions';
    actionsEl.id = `actions_${i}`;

    item.append(header, barWrap, actionsEl);
    progressFiles.appendChild(item);
  });
}

export function updateProgressStep(index, pct, label) {
  const bar = document.getElementById(`bar_${index}`);
  const statusEl = document.getElementById(`status_${index}`);
  if (bar) bar.style.width = `${pct}%`;
  if (statusEl && pct < 100) statusEl.textContent = label;
}

export function markProgressDone(index, url, outName) {
  const bar = document.getElementById(`bar_${index}`);
  const statusEl = document.getElementById(`status_${index}`);
  const actionsEl = document.getElementById(`actions_${index}`);
  if (bar) bar.style.width = '100%';
  if (statusEl) {
    statusEl.textContent = 'Done ✓';
    statusEl.className = 'progress-status done';
  }
  if (actionsEl) {
    const link = document.createElement('a');
    link.className = 'btn-download';
    link.href = url;
    link.setAttribute('download', outName);
    link.append(createIcon('fa-solid fa-download'), document.createTextNode(` Download ${outName}`));
    actionsEl.replaceChildren(link);
  }
}

export function markProgressError(index, message) {
  const bar = document.getElementById(`bar_${index}`);
  const statusEl = document.getElementById(`status_${index}`);
  const actionsEl = document.getElementById(`actions_${index}`);
  if (bar) {
    bar.style.width = '100%';
    bar.style.background = 'var(--error)';
  }
  if (statusEl) {
    statusEl.textContent = 'Failed';
    statusEl.className = 'progress-status error';
  }
  if (actionsEl) {
    const msg = document.createElement('span');
    msg.className = 'progress-error-msg';
    msg.append(createIcon('fa-solid fa-circle-exclamation'), document.createTextNode(` ${message}`));
    actionsEl.replaceChildren(msg);
  }
}
