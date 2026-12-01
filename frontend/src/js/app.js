/* ============================================================
   HctrConvert — Main Application Controller (ES Module)
   ============================================================ */

import { CATEGORY_ORDER, FORMATS } from './config.js';
import { state, registerBlobUrl, revokeAllBlobUrls } from './state.js';
import { fetchHealth, convertFileWithProgress } from './api.js';
import { createCylinderCarousel } from './carousel.js';
import { initLavaLamp } from './lava.js';
import {
  getFileTypeInfo,
  hideProgress,
  markProgressDone,
  markProgressError,
  renderFileList,
  renderFormatGrid,
  renderOptionsPanel,
  renderProgressList,
  renderWorkspaceBadge,
  showToast,
  updateProgressStep,
} from './ui.js';

let carousel = null;
let lava = null;

const THEME_STORAGE_KEY = 'hctr_theme';

// ───── Initialization ─────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
  initTheme();
  lava = initLavaLamp(document.getElementById('lavaCanvas'));
  initCarousel();
  bindEvents();
  refreshHealth();
});

function initTheme() {
  let saved = null;
  try {
    localStorage.removeItem('theme');
    saved = localStorage.getItem(THEME_STORAGE_KEY);
  } catch {
    // Ignore storage access errors in restricted contexts
  }
  applyTheme(saved === 'night' ? 'night' : 'day');
}

function applyTheme(mode) {
  const theme = mode === 'night' ? 'night' : 'day';
  document.body.dataset.theme = theme;
  const toggleBtn = document.getElementById('themeToggleBtn');
  if (toggleBtn) {
    toggleBtn.setAttribute('aria-pressed', String(theme === 'night'));
  }
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Ignore storage access errors in restricted contexts
  }
  lava?.refresh();
}

function toggleTheme() {
  const current = document.body.dataset.theme === 'night' ? 'night' : 'day';
  applyTheme(current === 'night' ? 'day' : 'night');
}

function initCarousel() {
  carousel = createCylinderCarousel({
    stageEl: document.getElementById('cylinderStage'),
    trackEl: document.getElementById('cylinderTrack'),
    prevBtn: document.getElementById('cylinderPrev'),
    nextBtn: document.getElementById('cylinderNext'),
    categories: CATEGORY_ORDER,
    formats: FORMATS,
    initialCategory: state.activeTab,
    onSlideCategory: handleSlideCategory,
    onChooseCategory: handleChooseCategory,
  });
}

async function refreshHealth() {
  try {
    const data = await fetchHealth();
    state.dependencies = data.dependencies || state.dependencies;
    if (state.categoryChosen) {
      renderFormatGrid(selectFormat);
    }
  } catch {
    // Silently keep default dependency assumptions when backend health probe fails
  }
}

// ───── Event Wiring (Zero Inline Handlers) ────────────────────
function bindEvents() {
  document.getElementById('themeToggleBtn')?.addEventListener('click', toggleTheme);
  document.getElementById('collapseWorkspaceBtn')?.addEventListener('click', collapseWorkspace);

  const dropzone = document.getElementById('dropzone');
  const fileInput = document.getElementById('fileInput');

  dropzone.addEventListener('click', () => fileInput.click());
  dropzone.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      fileInput.click();
    }
  });
  dropzone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropzone.classList.add('dragover');
  });
  dropzone.addEventListener('dragleave', () => {
    dropzone.classList.remove('dragover');
  });
  dropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropzone.classList.remove('dragover');
    addFiles([...e.dataTransfer.files]);
  });

  fileInput.addEventListener('change', (e) => {
    addFiles([...e.target.files]);
    e.target.value = '';
  });

  const optionsToggle = document.getElementById('optionsToggle');
  optionsToggle.addEventListener('click', toggleOptions);
  optionsToggle.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      toggleOptions();
    }
  });

  document.getElementById('convertBtn').addEventListener('click', startConversion);
}

// ───── Cylinder Slide / Choose & Workspace Lifecycle ──────────
function handleSlideCategory(tab) {
  if (!FORMATS[tab] || tab === state.activeTab) return;
  resetCategoryQueue(tab);
  setWorkspaceOpen(false);
}

function handleChooseCategory(tab) {
  if (!FORMATS[tab]) return;
  const wasOpenSameTab = state.categoryChosen && tab === state.activeTab;
  const switchedCategory = tab !== state.activeTab;
  if (switchedCategory) {
    resetCategoryQueue(tab);
  }
  state.categoryChosen = true;
  carousel?.setChosenState(true);
  applyCategoryInputs(tab);
  renderWorkspaceBadge(tab);
  renderFormatGrid(selectFormat);
  if (switchedCategory || !document.getElementById('optionsPanel').children.length) {
    renderOptionsPanel();
  }
  renderFileList({ onRemoveFile: removeFile, onClearAll: clearAllFiles });
  setWorkspaceOpen(true);

  if (wasOpenSameTab) {
    document.querySelector('#formatGrid .format-chip:not(:disabled)')?.focus();
  } else {
    document.getElementById('converterWorkspace')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
}

function collapseWorkspace() {
  setWorkspaceOpen(false);
  carousel?.setChosenState(false);
  document.getElementById('cylinderStage')?.focus();
}

function resetCategoryQueue(tab) {
  revokeAllBlobUrls();
  state.activeTab = tab;
  state.categoryChosen = false;
  state.files = [];
  state.selectedFormat = null;
  applyCategoryInputs(tab);
  renderFileList({ onRemoveFile: removeFile, onClearAll: clearAllFiles });
  hideProgress();
}

function applyCategoryInputs(tab) {
  document.getElementById('fileInput').accept = FORMATS[tab].accept;
  document.getElementById('drop-hint').textContent = FORMATS[tab].hint;
}

function setWorkspaceOpen(open) {
  state.categoryChosen = open;
  const workspace = document.getElementById('converterWorkspace');
  if (!workspace) return;
  workspace.classList.toggle('is-collapsed', !open);
  workspace.classList.toggle('is-open', open);
}

function addFiles(newFiles) {
  if (!newFiles.length) return;

  const firstInfo = getFileTypeInfo(newFiles[0].name);
  const isGifOnVideo = state.activeTab === 'video' && newFiles[0].name.toLowerCase().endsWith('.gif');
  if (
    state.files.length === 0 &&
    firstInfo.type !== 'other' &&
    firstInfo.type !== state.activeTab &&
    !isGifOnVideo
  ) {
    carousel?.rotateTo(firstInfo.type, { choose: true });
    showToast(`Switched to ${FORMATS[firstInfo.type].label}`, 'info');
  }

  newFiles.forEach((file) => {
    if (!state.files.some((x) => x.name === file.name && x.size === file.size)) {
      state.files.push(file);
    }
  });

  renderFileList({ onRemoveFile: removeFile, onClearAll: clearAllFiles });
  renderFormatGrid(selectFormat);
}

function removeFile(index) {
  state.files.splice(index, 1);
  renderFileList({ onRemoveFile: removeFile, onClearAll: clearAllFiles });
  renderFormatGrid(selectFormat);
  if (state.files.length === 0) {
    hideProgress();
  }
}

function clearAllFiles() {
  revokeAllBlobUrls();
  state.files = [];
  state.selectedFormat = null;
  renderFileList({ onRemoveFile: removeFile, onClearAll: clearAllFiles });
  renderFormatGrid(selectFormat);
  hideProgress();
}

function selectFormat(fmt) {
  state.selectedFormat = fmt;
  document.querySelectorAll('.format-chip').forEach((chip) => {
    chip.classList.toggle('selected', chip.textContent.toLowerCase() === fmt);
  });
}

function toggleOptions() {
  const panel = document.getElementById('optionsPanel');
  const toggle = document.getElementById('optionsToggle');
  const isOpen = panel.classList.toggle('open');
  toggle.classList.toggle('options-open', isOpen);
  toggle.setAttribute('aria-expanded', String(isOpen));
}

// ───── Conversion Execution ───────────────────────────────────
async function startConversion() {
  if (!state.files.length) {
    showToast('Please drop or browse a file to convert.', 'error');
    return;
  }
  if (!state.selectedFormat) {
    showToast('Please select an output extension above.', 'error');
    return;
  }

  revokeAllBlobUrls();

  const btn = document.getElementById('convertBtn');
  btn.disabled = true;
  btn.classList.add('loading');
  btn.querySelector('span').textContent = 'Converting…';

  renderProgressList(state.files);
  await Promise.all(state.files.map((file, i) => runSingleConversion(file, i)));

  btn.disabled = false;
  btn.classList.remove('loading');
  btn.querySelector('span').textContent = 'Convert';
}

async function runSingleConversion(file, index) {
  try {
    const { blob, outName } = await convertFileWithProgress({
      file,
      targetFormat: state.selectedFormat,
      category: state.activeTab,
      options: state.options,
      onProgress: (pct, label) => updateProgressStep(index, pct, label),
    });

    const url = registerBlobUrl(URL.createObjectURL(blob));
    markProgressDone(index, url, outName);
  } catch (err) {
    markProgressError(index, err.message);
  }
}
