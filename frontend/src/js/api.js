/* ============================================================
   HctrConvert — Backend API Client (with real XHR upload progress)
   ============================================================ */

import { API_BASE } from './config.js';

function parseApiError(text, status) {
  let detail = `HTTP ${status}`;
  try {
    const parsed = JSON.parse(text);
    if (typeof parsed?.detail === 'string' && parsed.detail) {
      detail = parsed.detail;
    } else if (Array.isArray(parsed?.errors) && parsed.errors.length > 0) {
      detail = parsed.errors
        .map((e) => (e?.field ? `${e.field}: ${e.message}` : e?.message))
        .filter(Boolean)
        .join('; ') || detail;
    } else if (Array.isArray(parsed?.detail) && parsed.detail.length > 0) {
      detail = parsed.detail.map((e) => e?.msg || String(e)).join('; ') || detail;
    }
  } catch {
    // Keep HTTP status fallback
  }
  return detail;
}

export async function fetchHealth() {
  const resp = await fetch(`${API_BASE}/health`);
  if (!resp.ok) {
    throw new Error(`Health check failed (HTTP ${resp.status})`);
  }
  const data = await resp.json();
  if (!data || typeof data !== 'object' || typeof data.status !== 'string') {
    throw new Error('Invalid health payload received from backend');
  }
  const deps = data.dependencies && typeof data.dependencies === 'object' ? data.dependencies : {};
  return {
    ...data,
    dependencies: {
      ffmpeg: Boolean(deps.ffmpeg),
      libreoffice: Boolean(deps.libreoffice),
      builtin_documents: Boolean(deps.builtin_documents),
    },
  };
}

export async function fetchFormatMatrix() {
  const resp = await fetch(`${API_BASE}/formats/matrix`);
  if (!resp.ok) {
    throw new Error(`Format matrix request failed (HTTP ${resp.status})`);
  }
  const matrix = await resp.json();
  if (!matrix || typeof matrix !== 'object') {
    throw new Error('Invalid format matrix payload received from backend');
  }
  return matrix;
}

/**
 * Upload and convert a single file with real upload progress reporting.
 * Upload phase reports 0..55%; server processing smoothly advances 55..92%;
 * completion jumps to 100%.
 */
export function convertFileWithProgress({ file, targetFormat, category, options, onProgress }) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${API_BASE}/convert`, true);
    xhr.responseType = 'blob';

    let processingTimer = null;
    let currentPct = 0;

    const report = (pct, label) => {
      currentPct = Math.max(currentPct, Math.min(100, pct));
      onProgress?.(currentPct, label);
    };

    xhr.upload.addEventListener('progress', (e) => {
      if (e.lengthComputable && e.total > 0) {
        const uploadPct = Math.round((e.loaded / e.total) * 55);
        report(uploadPct, uploadPct < 55 ? 'Uploading…' : 'Processing…');
      }
    });

    xhr.upload.addEventListener('load', () => {
      report(58, 'Converting…');
      processingTimer = setInterval(() => {
        if (currentPct < 92) {
          report(currentPct + 3, 'Converting…');
        }
      }, 220);
    });

    xhr.addEventListener('load', async () => {
      clearInterval(processingTimer);

      if (xhr.status >= 200 && xhr.status < 300) {
        const disposition = xhr.getResponseHeader('Content-Disposition') || '';
        const match = disposition.match(/filename="?([^"]+)"?/);
        const rawName = match ? match[1] : `converted.${targetFormat}`;
        const outName = rawName.replace(/[\x00-\x1f/\\]/g, '_').replace(/^\.+/, '') || `converted.${targetFormat}`;
        report(100, 'Done ✓');
        resolve({ blob: xhr.response, outName });
        return;
      }

      const text = await xhr.response.text().catch(() => '');
      reject(new Error(parseApiError(text, xhr.status)));
    });

    xhr.addEventListener('error', () => {
      clearInterval(processingTimer);
      reject(new Error('Cannot reach backend server (start it with: python run.py)'));
    });

    xhr.addEventListener('abort', () => {
      clearInterval(processingTimer);
      reject(new Error('Conversion cancelled.'));
    });

    const formData = new FormData();
    formData.append('file', file);
    formData.append('target_format', targetFormat);
    formData.append('category', category);
    Object.entries(options).forEach(([k, v]) => formData.append(k, v));

    xhr.send(formData);
  });
}
