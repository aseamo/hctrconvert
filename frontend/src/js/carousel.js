/* ============================================================
   HctrConvert — 3D Horizontal Cylinder Carousel Module
   ============================================================ */

export function createCylinderCarousel({
  stageEl,
  trackEl,
  prevBtn,
  nextBtn,
  dotsEl,
  categories,
  formats,
  initialCategory = 'document',
  onSlideCategory,
  onChooseCategory,
}) {
  const total = categories.length;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const startIdx = Math.max(0, categories.indexOf(initialCategory));

  let currentRotation = startIdx;
  let targetRotation = startIdx;
  let isChosen = false;
  let rafId = null;
  let wheelLockUntil = 0;

  let dragState = {
    active: false,
    pointerId: null,
    startX: 0,
    lastX: 0,
    lastTime: 0,
    velocity: 0,
    moved: false,
  };
  let suppressClickUntil = 0;

  const cards = [];
  const dots = [];

  const modIndex = (n) => ((Math.round(n) % total) + total) % total;

  function buildDOM() {
    trackEl.innerHTML = '';
    dotsEl.innerHTML = '';

    categories.forEach((key, idx) => {
      const cfg = formats[key];
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'cylinder-card';
      card.dataset.category = key;
      card.dataset.index = String(idx);
      card.setAttribute('aria-label', `${cfg.label} converter: ${cfg.tagline}`);

      const pills = cfg.previewExts
        .map((ext) => `<span class="cyl-ext-pill">${ext}</span>`)
        .join('');

      card.innerHTML = `
        <div class="cyl-card-top">
          <div class="cyl-icon-box"><i class="${cfg.icon}" aria-hidden="true"></i></div>
          <span class="cyl-step-num">0${idx + 1}</span>
        </div>
        <h3 class="cyl-title">${cfg.label}</h3>
        <p class="cyl-tagline">${cfg.tagline}</p>
        <div class="cyl-preview-pills">${pills}</div>
        <div class="cyl-cta" data-cta>Choose ${cfg.label} →</div>
      `;
      trackEl.appendChild(card);
      cards.push(card);

      const dot = document.createElement('button');
      dot.type = 'button';
      dot.role = 'tab';
      dot.className = 'cylinder-dot';
      dot.dataset.category = key;
      dot.innerHTML = `<span class="dot-num">0${idx + 1}</span> ${cfg.label}`;
      dot.addEventListener('click', () => rotateTo(key, { choose: true }));
      dotsEl.appendChild(dot);
      dots.push(dot);
    });
  }

  function renderFrame() {
    const stageW = stageEl.clientWidth || 680;
    const radiusX = Math.min(255, Math.max(98, stageW * 0.27));
    const radiusZ = Math.round(radiusX * 0.56);
    const frontIdx = modIndex(targetRotation);

    cards.forEach((card, i) => {
      const theta = (i - currentRotation) * (Math.PI / 2);
      const x = Math.sin(theta) * radiusX;
      const z = (Math.cos(theta) - 1) * radiusZ;
      const rotY = -Math.sin(theta) * 40;
      const depth = (Math.cos(theta) + 1) / 2;
      const scale = 0.74 + 0.26 * depth;
      const opacity = 0.16 + 0.84 * Math.pow(depth, 1.15);

      card.style.transform = `translate3d(${x.toFixed(1)}px, 0, ${z.toFixed(1)}px) rotateY(${rotY.toFixed(1)}deg) scale(${scale.toFixed(3)})`;
      card.style.opacity = opacity.toFixed(3);
      card.style.zIndex = String(Math.round(10 + depth * 30));

      const isFront = i === frontIdx;
      const chosenActive = isFront && isChosen;
      card.classList.toggle('is-front', isFront);
      card.classList.toggle('is-chosen', chosenActive);
      card.setAttribute('aria-pressed', String(chosenActive));
      card.tabIndex = isFront ? 0 : -1;

      const cta = card.querySelector('[data-cta]');
      if (cta) {
        const label = formats[categories[i]].label;
        cta.textContent = chosenActive ? `${label} Selected ✓` : `Choose ${label} →`;
      }
    });

    dots.forEach((dot, i) => {
      const active = i === frontIdx;
      dot.classList.toggle('active', active);
      dot.setAttribute('aria-selected', String(active));
    });
  }

  function stepAnimation() {
    const diff = targetRotation - currentRotation;
    if (reducedMotion || Math.abs(diff) < 0.001) {
      currentRotation = targetRotation;
      renderFrame();
      rafId = null;
      return;
    }
    currentRotation += diff * 0.16;
    renderFrame();
    rafId = requestAnimationFrame(stepAnimation);
  }

  function ensureAnimating() {
    if (reducedMotion) {
      currentRotation = targetRotation;
      renderFrame();
      return;
    }
    if (rafId === null) {
      rafId = requestAnimationFrame(stepAnimation);
    }
  }

  function stepBy(delta, { choose = false } = {}) {
    const prevIdx = modIndex(targetRotation);
    targetRotation = Math.round(targetRotation) + delta;
    const nextIdx = modIndex(targetRotation);
    ensureAnimating();
    const cat = categories[nextIdx];
    if (choose) {
      isChosen = true;
      renderFrame();
      onChooseCategory?.(cat);
    } else if (nextIdx !== prevIdx) {
      isChosen = false;
      renderFrame();
      onSlideCategory?.(cat);
    }
  }

  function rotateTo(catKey, { choose = false } = {}) {
    const targetIdx = categories.indexOf(catKey);
    if (targetIdx === -1) return;
    const currentMod = modIndex(targetRotation);
    let delta = targetIdx - currentMod;
    if (delta > total / 2) delta -= total;
    if (delta < -total / 2) delta += total;
    stepBy(delta, { choose });
  }

  function setChosenState(chosen) {
    isChosen = Boolean(chosen);
    renderFrame();
  }

  function bindEvents() {
    prevBtn.addEventListener('click', () => stepBy(-1));
    nextBtn.addEventListener('click', () => stepBy(1));

    stageEl.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      dragState = {
        active: true,
        pointerId: e.pointerId,
        startX: e.clientX,
        lastX: e.clientX,
        lastTime: performance.now(),
        velocity: 0,
        moved: false,
      };
      stageEl.classList.add('is-dragging');
      stageEl.setPointerCapture(e.pointerId);
    });

    stageEl.addEventListener('pointermove', (e) => {
      if (!dragState.active || e.pointerId !== dragState.pointerId) return;
      const dxTotal = e.clientX - dragState.startX;
      if (Math.abs(dxTotal) >= 8) {
        dragState.moved = true;
      }
      if (!dragState.moved) return;

      const now = performance.now();
      const dt = Math.max(8, now - dragState.lastTime);
      const dx = e.clientX - dragState.lastX;
      const rotDelta = -dx / 170;
      currentRotation += rotDelta;
      targetRotation = currentRotation;
      dragState.velocity = rotDelta / dt;
      dragState.lastX = e.clientX;
      dragState.lastTime = now;
      renderFrame();
    });

    const finishDrag = (e) => {
      if (!dragState.active || e.pointerId !== dragState.pointerId) return;
      stageEl.classList.remove('is-dragging');
      if (stageEl.hasPointerCapture(e.pointerId)) {
        stageEl.releasePointerCapture(e.pointerId);
      }
      const wasMoved = dragState.moved;
      const velocityOffset = Math.max(-0.6, Math.min(0.6, dragState.velocity * 140));
      dragState.active = false;

      if (!wasMoved) {
        return;
      }

      suppressClickUntil = performance.now() + 80;
      const prevFront = modIndex(targetRotation);
      targetRotation = Math.round(currentRotation + velocityOffset);
      const nextFront = modIndex(targetRotation);
      ensureAnimating();
      if (nextFront !== prevFront) {
        isChosen = false;
        renderFrame();
        onSlideCategory?.(categories[nextFront]);
      }
    };

    stageEl.addEventListener('pointerup', finishDrag);
    stageEl.addEventListener('pointercancel', finishDrag);

    trackEl.addEventListener('click', (e) => {
      if (performance.now() < suppressClickUntil) return;
      const cardEl = e.target.closest('.cylinder-card');
      if (!cardEl) return;
      rotateTo(cardEl.dataset.category, { choose: true });
    });

    stageEl.addEventListener('wheel', (e) => {
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY) && Math.abs(e.deltaX) > 18) {
        e.preventDefault();
        const now = performance.now();
        if (now < wheelLockUntil) return;
        wheelLockUntil = now + 240;
        stepBy(e.deltaX > 0 ? 1 : -1);
      }
    }, { passive: false });

    stageEl.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        stepBy(-1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        stepBy(1);
      } else if (e.key === 'Home') {
        e.preventDefault();
        rotateTo(categories[0]);
      } else if (e.key === 'End') {
        e.preventDefault();
        rotateTo(categories[total - 1]);
      } else if ((e.key === 'Enter' || e.key === ' ') && e.target === stageEl) {
        e.preventDefault();
        rotateTo(categories[modIndex(targetRotation)], { choose: true });
      }
    });

    window.addEventListener('resize', renderFrame);
  }

  buildDOM();
  bindEvents();
  renderFrame();

  return { rotateTo, setChosenState };
}
