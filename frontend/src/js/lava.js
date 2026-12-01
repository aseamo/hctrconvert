/* ============================================================
   HctrConvert — Cursor-Interactive Lava Lamp Background
   ============================================================ */

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function createBlobs() {
  const count = 28;
  const list = [];
  for (let i = 0; i < count; i++) {
    const col = i % 7;
    const row = Math.floor(i / 7);
    const x = 0.09 + ((col + ((i * 0.37) % 0.65)) / 7) * 0.82;
    const y = 0.10 + ((row + ((i * 0.53) % 0.65)) / 4) * 0.80;
    const sizeTier = i % 3 === 0 ? 0.17 : (i % 3 === 1 ? 0.13 : 0.095);
    const r = sizeTier + ((i * 17) % 10) * 0.0025;
    const baseVy = (i % 2 === 0 ? -1 : 1) * (0.00016 + (i % 5) * 0.000045);
    list.push({
      x: Math.min(0.92, Math.max(0.08, x)),
      y: Math.min(0.92, Math.max(0.08, y)),
      r,
      baseVy,
      vx: ((i % 5) - 2) * 0.00007,
      vy: baseVy,
      phase: i * 0.93,
      wobble: 0.55 + (i % 6) * 0.12,
    });
  }
  return list;
}

export function initLavaLamp(canvas) {
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let bufW = 360;
  let bufH = 200;
  let aspect = 16 / 9;
  let imgData = null;
  let fieldBuf = null;
  let rafId = null;

  const blobs = createBlobs();
  const pointer = { x: 0.5, y: 0.5, vx: 0, vy: 0, active: false, lastMoveMs: 0 };

  function resize() {
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    aspect = w / h;
    bufW = 360;
    bufH = Math.max(200, Math.round(bufW * (h / w)));
    canvas.width = bufW;
    canvas.height = bufH;
    imgData = ctx.createImageData(bufW, bufH);
    fieldBuf = new Float32Array(bufW * bufH);
  }

  function stepPhysics(nowMs) {
    const timeSec = nowMs * 0.001;
    const recentMove = nowMs - pointer.lastMoveMs < 120;

    for (let i = 0; i < blobs.length; i++) {
      const b = blobs[i];
      const swirlX = Math.sin(b.y * 5.2 + timeSec * 0.24 + b.phase) * 0.000011;
      const swirlY = Math.cos(b.x * 4.8 - timeSec * 0.20 + b.phase) * 0.000009;
      b.vx += swirlX;
      b.vy += (b.baseVy - b.vy) * 0.016 + swirlY;

      if (pointer.active) {
        const dx = (b.x - pointer.x) * aspect;
        const dy = b.y - pointer.y;
        const visR = b.r * 0.62;
        const repelR = visR + 0.035;
        const wakeR = visR + 0.055;
        const distSq = dx * dx + dy * dy;

        if (distSq < wakeR * wakeR) {
          const dist = Math.sqrt(distSq) || 0.001;
          if (dist < repelR) {
            const falloff = 1 - dist / repelR;
            const push = falloff * falloff * 0.00055;
            b.vx += (dx / aspect / dist) * push;
            b.vy += (dy / dist) * push;
          }
          if (recentMove) {
            const wFalloff = 1 - dist / wakeR;
            b.vx += pointer.vx * wFalloff * 0.12;
            b.vy += pointer.vy * wFalloff * 0.12;
          }
        }
      }

      b.vx *= 0.985;
      b.vy *= 0.985;
      const maxSpeed = 0.0038;
      b.vx = Math.max(-maxSpeed, Math.min(maxSpeed, b.vx));
      b.vy = Math.max(-maxSpeed, Math.min(maxSpeed, b.vy));

      b.x += b.vx;
      b.y += b.vy;

      const pad = b.r * 0.32;
      if (b.x < pad) { b.x = pad; b.vx = Math.abs(b.vx) * 0.85; }
      else if (b.x > 1 - pad) { b.x = 1 - pad; b.vx = -Math.abs(b.vx) * 0.85; }

      if (b.y < pad) {
        b.y = pad;
        b.baseVy = Math.abs(b.baseVy);
        b.vy = Math.abs(b.vy) * 0.82;
      } else if (b.y > 1 - pad) {
        b.y = 1 - pad;
        b.baseVy = -Math.abs(b.baseVy);
        b.vy = -Math.abs(b.vy) * 0.82;
      }
    }

    pointer.vx *= 0.72;
    pointer.vy *= 0.72;
  }

  function renderField(nowMs) {
    if (!imgData || !fieldBuf) return;
    fieldBuf.fill(0);

    const timeSec = nowMs * 0.001;
    const invW = 1 / bufW;
    const invH = 1 / bufH;

    for (let i = 0; i < blobs.length; i++) {
      const b = blobs[i];
      const rLive = b.r * (1 + 0.055 * Math.sin(timeSec * b.wobble + b.phase));
      const avx = b.vx * aspect;
      const avy = b.vy;
      const speed = Math.sqrt(avx * avx + avy * avy);
      const hasFlow = speed > 0.0001;
      const dirX = hasFlow ? avx / speed : 1;
      const dirY = hasFlow ? avy / speed : 0;
      const stretch = Math.min(0.28, speed * 32);
      const invAlong2 = 1 / ((1 + stretch) * (1 + stretch));
      const invPerp2 = 1 / ((1 - stretch * 0.45) * (1 - stretch * 0.45));
      const invR2 = 1 / (rLive * rLive);

      const boundR = rLive * (1 + stretch);
      const rx = boundR / aspect;
      const ry = boundR;
      const minX = Math.max(0, Math.floor((b.x - rx) * bufW));
      const maxX = Math.min(bufW - 1, Math.ceil((b.x + rx) * bufW));
      const minY = Math.max(0, Math.floor((b.y - ry) * bufH));
      const maxY = Math.min(bufH - 1, Math.ceil((b.y + ry) * bufH));

      for (let py = minY; py <= maxY; py++) {
        const dy = py * invH - b.y;
        const rowOffset = py * bufW;

        for (let px = minX; px <= maxX; px++) {
          const dx = (px * invW - b.x) * aspect;
          let d2;
          if (hasFlow) {
            const along = dx * dirX + dy * dirY;
            const perp = -dx * dirY + dy * dirX;
            d2 = along * along * invAlong2 + perp * perp * invPerp2;
          } else {
            d2 = dx * dx + dy * dy;
          }
          const u = 1 - d2 * invR2;
          if (u > 0) {
            fieldBuf[rowOffset + px] += u * u;
          }
        }
      }
    }

    const data = imgData.data;
    const isNight = document.body.dataset.theme === 'night';
    const total = bufW * bufH;

    for (let p = 0, idx = 0; p < total; p++, idx += 4) {
      const f = fieldBuf[p];
      if (f < 0.38) {
        data[idx + 3] = 0;
        continue;
      }

      const edge = smoothstep(0.38, 0.47, f);
      const core = smoothstep(0.47, 1.25, f);

      if (isNight) {
        data[idx] = Math.round(234 + 19 * core);
        data[idx + 1] = Math.round(88 + 100 * core);
        data[idx + 2] = Math.round(12 + 64 * core);
        data[idx + 3] = Math.round(edge * (180 + 52 * core));
      } else {
        data[idx] = Math.round(249 + 6 * core);
        data[idx + 1] = Math.round(108 + 74 * core);
        data[idx + 2] = Math.round(24 + 42 * core);
        data[idx + 3] = Math.round(edge * (158 + 46 * core));
      }
    }

    ctx.putImageData(imgData, 0, 0);
  }

  function frame(nowMs) {
    if (!document.hidden) {
      stepPhysics(nowMs);
      renderField(nowMs);
    }
    rafId = requestAnimationFrame(frame);
  }

  function bindEvents() {
    window.addEventListener('resize', () => {
      resize();
      renderField(performance.now());
    });

    window.addEventListener('pointermove', (e) => {
      const nx = Math.max(0, Math.min(1, e.clientX / Math.max(1, window.innerWidth)));
      const ny = Math.max(0, Math.min(1, e.clientY / Math.max(1, window.innerHeight)));
      if (pointer.active) {
        pointer.vx = Math.max(-0.045, Math.min(0.045, nx - pointer.x));
        pointer.vy = Math.max(-0.045, Math.min(0.045, ny - pointer.y));
      }
      pointer.x = nx;
      pointer.y = ny;
      pointer.active = true;
      pointer.lastMoveMs = performance.now();
    }, { passive: true });

    window.addEventListener('pointerleave', () => {
      pointer.active = false;
    }, { passive: true });

    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && !reducedMotion && rafId === null) {
        rafId = requestAnimationFrame(frame);
      }
    });
  }

  resize();
  bindEvents();
  renderField(performance.now());
  if (!reducedMotion) {
    rafId = requestAnimationFrame(frame);
  }

  return {
    refresh() {
      renderField(performance.now());
    },
  };
}
