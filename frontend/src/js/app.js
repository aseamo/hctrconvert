/* ============================================================
   HctrConvert — Main Application Controller (ES Module)
   ============================================================ */

import { CATEGORY_ORDER, FORMATS } from './config.js';
import { state, registerBlobUrl, revokeAllBlobUrls } from './state.js';
import { fetchHealth, convertFileWithProgress } from './api.js';
import { createCylinderCarousel } from './carousel.js';
import {
  getFileTypeInfo,
  hideProgress,
  markProgressDone,
  markProgressError,
  renderEngineStatus,
  renderFileList,
  renderFormatGrid,
  renderOptionsPanel,
  renderProgressList,
  renderWorkspaceBadge,
  showToast,
  updateProgressStep,
} from './ui.js';

let carousel = null;

// ───── Initialization ─────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
  initTheme();
  initCarousel();
  bindEvents();
  refreshHealth();
});

function initCarousel() {
  carousel = createCylinderCarousel({
    stageEl: document.getElementById('cylinderStage'),
    trackEl: document.getElementById('cylinderTrack'),
    prevBtn: document.getElementById('cylinderPrev'),
    nextBtn: document.getElementById('cylinderNext'),
    dotsEl: document.getElementById('cylinderDots'),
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
    renderEngineStatus(state.dependencies, false);
    if (state.categoryChosen) {
      renderFormatGrid(selectFormat);
    }
  } catch {
    renderEngineStatus(null, true);
  }
}

// ───── Theme Management ───────────────────────────────────────
function initTheme() {
  const saved = localStorage.getItem('theme');
  if (saved === 'light' || saved === 'dark') {
    applyTheme(saved);
  }
}

function applyTheme(theme) {
  document.body.setAttribute('data-theme', theme);
  const icon = document.getElementById('theme-icon');
  if (icon) {
    icon.className = theme === 'light' ? 'fa-solid fa-sun' : 'fa-solid fa-moon';
  }
  localStorage.setItem('theme', theme);
}

function toggleTheme() {
  const current = document.body.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
  applyTheme(current === 'light' ? 'dark' : 'light');
}

// ───── Event Wiring (Zero Inline Handlers) ────────────────────
function bindEvents() {
  document.getElementById('themeToggleBtn')?.addEventListener('click', toggleTheme);
  document.getElementById('collapseWorkspaceBtn')?.addEventListener('click', collapseWorkspace);

  // Footer shortcut links spin cylinder & choose category
  document.querySelectorAll('[data-switch-tab]').forEach((link) => {
    link.addEventListener('click', () => {
      carousel?.rotateTo(link.dataset.switchTab, { choose: true });
    });
  });

  // Dropzone drag/drop + click + keyboard activation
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

  // Advanced options toggle
  const optionsToggle = document.getElementById('optionsToggle');
  optionsToggle.addEventListener('click', toggleOptions);
  optionsToggle.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      toggleOptions();
    }
  });

  // Convert button
  document.getElementById('convertBtn').addEventListener('click', startConversion);

  // Supported formats section tabs
  document.querySelectorAll('.fmt-tab').forEach((btn) => {
    btn.addEventListener('click', () => showFormats(btn.dataset.panel, btn));
  });

  // FAQ accordions
  document.querySelectorAll('.faq-item').forEach((item) => {
    item.addEventListener('click', () => toggleFaq(item));
    item.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        toggleFaq(item);
      }
    });
  });
}

// ───── Cylinder Slide / Choose & Workspace Lifecycle ──────────
function handleSlideCategory(tab) {
  if (!FORMATS[tab] || tab === state.activeTab) return;
  resetCategoryQueue(tab);
  setWorkspaceOpen(false);
}

function handleChooseCategory(tab) {
  if (!FORMATS[tab]) return;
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

  const workspace = document.getElementById('converterWorkspace');
  workspace?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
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
    showToast(`Switched to ${FORMATS[firstInfo.type].label} converter`, 'info');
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
  btn.querySelector('span').textContent = 'Convert Now';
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

// ───── Secondary Sections (Formats & FAQ) ─────────────────────
function showFormats(panelId, btn) {
  document.querySelectorAll('.fmt-panel').forEach((p) => p.classList.remove('active'));
  document.querySelectorAll('.fmt-tab').forEach((b) => {
    b.classList.remove('active');
    b.setAttribute('aria-selected', 'false');
  });
  document.getElementById(panelId)?.classList.add('active');
  btn.classList.add('active');
  btn.setAttribute('aria-selected', 'true');
}

function toggleFaq(item) {
  const isOpen = item.classList.toggle('open');
  item.setAttribute('aria-expanded', String(isOpen));
}
