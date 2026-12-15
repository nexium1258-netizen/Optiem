(() => {
  'use strict';

  // --- State ---
  const state = {
    f: 10.0,   // distancia focal (cm, cóncavo f > 0)
    o: 23.5,   // distancia objeto (cm, Z.R +)
    ho: 2.6,   // altura del objeto (cm)
    dragging: false,
    hoveringObject: false,
  };

  // --- DOM ---
  const canvas = document.getElementById('opticsCanvas');
  const ctx = canvas.getContext('2d');
  const canvasWrapper = document.getElementById('canvasWrapper');

  const valF = document.getElementById('valF');
  const valR = document.getElementById('valR');
  const valO = document.getElementById('valO');
  const valI = document.getElementById('valI');
  const valA = document.getElementById('valA');
  const valHi = document.getElementById('valHi');
  const readoutSummary = document.getElementById('readoutSummary');

  const ruleOriRight = document.getElementById('ruleOriRight');
  const ruleOriInv = document.getElementById('ruleOriInv');
  const ruleSizeBigger = document.getElementById('ruleSizeBigger');
  const ruleSizeSmaller = document.getElementById('ruleSizeSmaller');
  const ruleSizeEqual = document.getElementById('ruleSizeEqual');
  const ruleSignReal = document.getElementById('ruleSignReal');
  const ruleSignVirtual = document.getElementById('ruleSignVirtual');

  const sliderF = document.getElementById('sliderF');
  const sliderO = document.getElementById('sliderO');
  const sliderFLabel = document.getElementById('sliderFLabel');
  const sliderOLabel = document.getElementById('sliderOLabel');
  const btnReset = document.getElementById('btnReset');

  // --- Canvas Geometry ---
  let width = 1100;
  let height = 515;
  let vx = 720;
  let axisY = 260;
  let scale = 15; // px per cm

  function updateMetrics() {
    const rect = canvasWrapper.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    width = Math.max(320, rect.width);
    height = Math.max(300, rect.height);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    vx = width * 0.67;
    axisY = height * 0.50;
    scale = Math.max(9.5, Math.min(16.5, width / 72));
  }

  function toCanvasX(xCm) {
    return vx - xCm * scale;
  }
  function toCanvasY(yCm) {
    return axisY - yCm * scale;
  }
  function fromCanvasX(px) {
    return (vx - px) / scale;
  }
  function fromCanvasY(py) {
    return (axisY - py) / scale;
  }

  // --- Physics Engine (Concave Mirror, UNI Sign Convention) ---
  function computeOptics() {
    const { o, f, ho } = state;
    const R = 2 * f;
    const atFocus = Math.abs(o - f) < 0.12;

    if (atFocus) {
      return {
        o, f, R, ho,
        atFocus: true,
        i: Infinity,
        A: Infinity,
        absA: Infinity,
        hi: Infinity,
        isReal: false,
        isVirtual: false,
      };
    }

    const i = (o * f) / (o - f);
    const A = -i / o;
    const absA = Math.abs(A);
    const hi = A * ho;

    return {
      o, f, R, ho,
      atFocus: false,
      i, A, absA, hi,
      isReal: i > 0,
      isVirtual: i < 0,
    };
  }

  // --- Update Text Readouts & Highlighted Rules ---
  function updateUI(opt) {
    sliderF.value = state.f;
    sliderO.value = state.o;
    sliderFLabel.textContent = `${state.f.toFixed(1)} cm`;
    sliderOLabel.textContent = `${state.o.toFixed(1)} cm`;

    valF.textContent = `${opt.f.toFixed(1)} cm`;
    valR.textContent = `${opt.R.toFixed(1)} cm`;
    valO.textContent = `${opt.o.toFixed(1)} cm`;

    // Reset dynamic highlights
    [
      ruleOriRight, ruleOriInv,
      ruleSizeBigger, ruleSizeSmaller, ruleSizeEqual,
      ruleSignReal, ruleSignVirtual,
    ].forEach((el) => el.classList.remove('active-rule'));

    if (opt.atFocus) {
      valI.textContent = '∞';
      valA.textContent = '∞';
      valHi.textContent = '∞';
      readoutSummary.textContent = 'No se forma imagen (imagen en el infinito).';
      return;
    }

    valI.textContent = `${opt.i.toFixed(1)} cm`;
    valA.textContent = `${opt.A.toFixed(2)}`;
    valHi.textContent = `${opt.hi.toFixed(1)} cm`;

    const nature = opt.isReal ? 'Real' : 'Virtual';
    const orient = opt.A > 0 ? 'derecha' : 'invertida';
    let sizePhrase = 'de igual tamaño que el objeto';

    if (Math.abs(opt.absA - 1) < 0.025) {
      sizePhrase = 'de igual tamaño que el objeto';
      ruleSizeEqual.classList.add('active-rule');
    } else if (opt.absA > 1) {
      sizePhrase = 'de mayor tamaño que el objeto';
      ruleSizeBigger.classList.add('active-rule');
    } else {
      sizePhrase = 'de menor tamaño que el objeto';
      ruleSizeSmaller.classList.add('active-rule');
    }

    if (opt.A > 0) ruleOriRight.classList.add('active-rule');
    else ruleOriInv.classList.add('active-rule');

    if (opt.isReal) ruleSignReal.classList.add('active-rule');
    else ruleSignVirtual.classList.add('active-rule');

    readoutSummary.textContent = `La imagen es: ${nature}, ${orient} y ${sizePhrase}.`;
  }

  // --- Geometry Helpers for Curved Concave Mirror ---
  function getMirrorArcParams(opt) {
    const cx = toCanvasX(opt.R);
    const Rpx = opt.R * scale;
    const maxSpanH = height * 0.48;
    const maxAngle = Math.min(1.12, Math.asin(Math.min(0.95, maxSpanH / Math.max(40, Rpx))));
    return { cx, Rpx, maxAngle };
  }

  // Ray-circle intersection returning the hit point on the right-hand concave mirror arc
  function intersectMirrorArc(x0, y0, dx, dy, cx, cy, Rpx) {
    const ux = x0 - cx;
    const uy = y0 - cy;
    const a = dx * dx + dy * dy;
    const b = 2 * (ux * dx + uy * dy);
    const c = ux * ux + uy * uy - Rpx * Rpx;
    const disc = b * b - 4 * a * c;
    if (disc < 0 || a < 1e-9) return null;

    const sqrtD = Math.sqrt(disc);
    const t1 = (-b + sqrtD) / (2 * a);
    const t2 = (-b - sqrtD) / (2 * a);
    const p1 = { x: x0 + t1 * dx, y: y0 + t1 * dy };
    const p2 = { x: x0 + t2 * dx, y: y0 + t2 * dy };
    // Right-most point belongs to the concave mirror surface (around vertex V)
    return p1.x >= p2.x ? p1 : p2;
  }

  function extendToEdge(x1, y1, x2, y2, dist = 2000) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy) || 1;
    return {
      x: x1 + (dx / len) * dist,
      y: y1 + (dy / len) * dist,
    };
  }

  // --- Drawing Helpers ---
  function drawSmallArrow(x, y, angle, color) {
    const size = 7.5;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(-size, -size * 0.45);
    ctx.lineTo(-size, size * 0.45);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function drawLineWithArrow(x1, y1, x2, y2, color, dashed = false, arrowT = 0.5) {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = dashed ? 1.4 : 1.75;
    if (dashed) ctx.setLineDash([6, 5]);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    if (!dashed && arrowT !== null) {
      const ax = x1 + (x2 - x1) * arrowT;
      const ay = y1 + (y2 - y1) * arrowT;
      drawSmallArrow(ax, ay, Math.atan2(y2 - y1, x2 - x1), color);
    }
    ctx.restore();
  }

  function drawConcaveMirror(opt) {
    const { cx, Rpx, maxAngle } = getMirrorArcParams(opt);
    const thickness = 8;

    ctx.save();
    // Cyan glass body
    ctx.beginPath();
    ctx.arc(cx, axisY, Rpx + thickness, -maxAngle, maxAngle);
    ctx.arc(cx, axisY, Rpx, maxAngle, -maxAngle, true);
    ctx.closePath();
    ctx.fillStyle = '#7dd3fc';
    ctx.fill();

    // Subtle hatching on the outer edge
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1;
    const hatchCount = 34;
    for (let k = 0; k <= hatchCount; k++) {
      const ang = -maxAngle + (2 * maxAngle * k) / hatchCount;
      const x1 = cx + Rpx * Math.cos(ang);
      const y1 = axisY + Rpx * Math.sin(ang);
      const x2 = cx + (Rpx + thickness) * Math.cos(ang);
      const y2 = axisY + (Rpx + thickness) * Math.sin(ang);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }

    // Outer cyan border
    ctx.beginPath();
    ctx.arc(cx, axisY, Rpx + thickness, -maxAngle, maxAngle);
    ctx.strokeStyle = '#0ea5e9';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Crisp royal-blue reflective inner surface
    ctx.beginPath();
    ctx.arc(cx, axisY, Rpx, -maxAngle, maxAngle);
    ctx.strokeStyle = '#1d4ed8';
    ctx.lineWidth = 2.4;
    ctx.stroke();
    ctx.restore();
  }

  function drawAxisAndPoints(opt) {
    // Principal optical axis
    ctx.save();
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(0, axisY);
    ctx.lineTo(width, axisY);
    ctx.stroke();

    // Subtle Z.R (+) and Z.V (-) labels in top corners
    ctx.font = '700 12px Inter, sans-serif';
    ctx.fillStyle = '#94a3b8';
    ctx.textAlign = 'left';
    ctx.fillText('Z.R (+)', 14, 22);
    ctx.textAlign = 'right';
    ctx.fillText('Z.V (−)', width - 14, 22);

    const pts = [
      { x: toCanvasX(opt.R), label: 'C' },
      { x: toCanvasX(opt.f), label: 'F' },
      { x: vx, label: 'V' },
    ];

    pts.forEach((p) => {
      if (p.x < 10 || p.x > width - 10) return;
      // Small tick mark on axis
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(p.x, axisY - 4);
      ctx.lineTo(p.x, axisY + 4);
      ctx.stroke();

      // Textbook italic serif label with subtle white halo for crispness at V
      ctx.font = 'italic 700 15px "STIX Two Text", Georgia, serif';
      ctx.textAlign = 'center';
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = '#ffffff';
      ctx.strokeText(p.label, p.x, axisY + 21);
      ctx.fillStyle = '#0f172a';
      ctx.fillText(p.label, p.x, axisY + 21);
    });
    ctx.restore();
  }

  function drawPrincipalRays(opt) {
    const ox = toCanvasX(opt.o);
    const oy = toCanvasY(opt.ho);
    const fx = toCanvasX(opt.f);
    const cx = toCanvasX(opt.R);
    const ix = opt.atFocus ? null : toCanvasX(opt.i);
    const iy = opt.atFocus ? null : toCanvasY(opt.hi);
    const { Rpx } = getMirrorArcParams(opt);

    // Helper: clamp mirror hit point cleanly to arc (or fallback to vertex plane if outside circle)
    function hitArcOrPlane(x0, y0, dx, dy) {
      const hit = intersectMirrorArc(x0, y0, dx, dy, cx, axisY, Rpx);
      if (hit && Math.abs(hit.y - axisY) <= height * 0.49) return hit;
      // Fallback: paraxial plane at x = vx
      if (Math.abs(dx) < 1e-6) return { x: vx, y: y0 };
      const t = (vx - x0) / dx;
      return { x: vx, y: y0 + t * dy };
    }

    // 1. RED RAY — Parallel to axis -> reflects through F (and image tip)
    {
      const col = '#b91c1c';
      const hit = hitArcOrPlane(ox, oy, 1, 0);
      drawLineWithArrow(ox, oy, hit.x, hit.y, col, false, 0.52);

      if (opt.atFocus) {
        const end = extendToEdge(hit.x, hit.y, fx, axisY);
        drawLineWithArrow(hit.x, hit.y, end.x, end.y, col, false, 0.28);
      } else if (opt.isReal) {
        const end = extendToEdge(hit.x, hit.y, ix, iy);
        drawLineWithArrow(hit.x, hit.y, end.x, end.y, col, false, 0.34);
      } else {
        // Virtual: reflected ray goes from hit through F into Z.R, dashed backward to (ix, iy)
        const end = extendToEdge(ix, iy, hit.x, hit.y);
        drawLineWithArrow(hit.x, hit.y, end.x, end.y, col, false, 0.25);
        drawLineWithArrow(hit.x, hit.y, ix, iy, col, true, null);
      }
    }

    // 2. MAGENTA RAY — Through F -> reflects parallel to axis
    if (!opt.atFocus) {
      const col = '#a21caf';
      const hit = hitArcOrPlane(ox, oy, fx - ox, axisY - oy);
      if (Math.abs(hit.y - axisY) < height * 0.65) {
        if (opt.isReal) {
          drawLineWithArrow(ox, oy, hit.x, hit.y, col, false, 0.48);
          // Reflected horizontal ray at y = iy (exact paraxial convergence)
          const ry = iy;
          drawLineWithArrow(hit.x, hit.y, 0, ry, col, false, 0.38);
        } else {
          // Object between F and V: ray goes from object away from F toward mirror
          drawLineWithArrow(ox, oy, hit.x, hit.y, col, false, 0.55);
          // Reflected ray goes horizontally left into Z.R
          drawLineWithArrow(hit.x, hit.y, 0, hit.y, col, false, 0.28);
          // Dashed extension backward into Z.V to virtual image tip
          drawLineWithArrow(hit.x, hit.y, ix, iy, col, true, null);
        }
      }
    }

    // 3. GREEN RAY — Through center of curvature C -> hits mirror at 90° and reflects on itself
    {
      const col = '#166534';
      const dx = cx - ox;
      const dy = axisY - oy;
      if (Math.hypot(dx, dy) > 1) {
        // Point on mirror along line through C and object tip
        const dirToMirrorX = ox > cx ? (ox - cx) : (cx - ox);
        const dirToMirrorY = ox > cx ? (oy - axisY) : (axisY - oy);
        const hit = hitArcOrPlane(cx, axisY, dirToMirrorX, dirToMirrorY);

        if (opt.isVirtual) {
          // Incident from object to mirror
          drawLineWithArrow(ox, oy, hit.x, hit.y, col, false, 0.5);
          // Reflected back through C into Z.R
          const backEnd = extendToEdge(hit.x, hit.y, cx, axisY);
          drawLineWithArrow(hit.x, hit.y, backEnd.x, backEnd.y, col, false, 0.32);
          // Dashed extension into Z.V to virtual image tip
          drawLineWithArrow(hit.x, hit.y, ix, iy, col, true, null);
        } else {
          // Ray from object through C to mirror, and extending back up-left
          drawLineWithArrow(ox, oy, hit.x, hit.y, col, false, 0.65);
          const backEnd = extendToEdge(hit.x, hit.y, ox, oy);
          drawLineWithArrow(ox, oy, backEnd.x, backEnd.y, col, false, 0.22);
        }
      }
    }
  }

  function drawArrowVector(x, yBase, yTip, color, label, isVirtual = false) {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 2.6;
    if (isVirtual) ctx.setLineDash([5, 4]);

    const dir = yTip < yBase ? -1 : 1;
    const len = Math.abs(yTip - yBase);
    const headLen = Math.min(11, Math.max(6, len * 0.32));

    ctx.beginPath();
    ctx.moveTo(x, yBase);
    ctx.lineTo(x, yTip - dir * (headLen * 0.65));
    ctx.stroke();

    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.moveTo(x, yTip);
    ctx.lineTo(x - 5, yTip - dir * headLen);
    ctx.lineTo(x + 5, yTip - dir * headLen);
    ctx.closePath();
    ctx.fill();

    // Label
    ctx.font = '600 12px Inter, sans-serif';
    ctx.textAlign = 'center';
    const labelY = dir < 0 ? yTip - 9 : yTip + 16;
    ctx.fillText(label, x, labelY);
    ctx.restore();
  }

  // --- Main Render ---
  function render() {
    const opt = computeOptics();
    updateUI(opt);

    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);

    drawAxisAndPoints(opt);
    drawConcaveMirror(opt);
    drawPrincipalRays(opt);

    // Draw Object arrow (crisp dark slate, directly draggable)
    const ox = toCanvasX(opt.o);
    const oy = toCanvasY(opt.ho);
    drawArrowVector(ox, axisY, oy, '#111827', 'Objeto', false);

    // Subtle hover highlight ring on object tip so dragging feels intuitive
    if (state.hoveringObject || state.dragging) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(ox, oy, 7, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(29, 78, 216, 0.16)';
      ctx.fill();
      ctx.strokeStyle = '#1d4ed8';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();
    }

    // Draw Image arrow
    if (!opt.atFocus) {
      const ix = toCanvasX(opt.i);
      const iy = toCanvasY(opt.hi);
      if (ix > -40 && ix < width + 40 && iy > -250 && iy < height + 250) {
        const imgColor = opt.isReal ? '#475569' : '#2563eb';
        drawArrowVector(ix, axisY, iy, imgColor, 'Imagen', opt.isVirtual);
      }
    }
  }

  // --- Pointer Dragging (Horizontal & Vertical on Object Arrow) ---
  function getPointerPos(e) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    };
  }

  function isOverObject(px, py) {
    const ox = toCanvasX(state.o);
    const oy = toCanvasY(state.ho);
    const minY = Math.min(axisY, oy) - 14;
    const maxY = Math.max(axisY, oy) + 10;
    return Math.abs(px - ox) <= 18 && py >= minY && py <= maxY;
  }

  canvas.addEventListener('pointerdown', (e) => {
    const { x, y } = getPointerPos(e);
    if (isOverObject(x, y)) {
      state.dragging = true;
      canvas.style.cursor = 'grabbing';
      canvas.setPointerCapture(e.pointerId);
      render();
    }
  });

  canvas.addEventListener('pointermove', (e) => {
    const { x, y } = getPointerPos(e);

    if (!state.dragging) {
      const over = isOverObject(x, y);
      if (over !== state.hoveringObject) {
        state.hoveringObject = over;
        canvas.style.cursor = over ? 'grab' : 'default';
        render();
      }
      return;
    }

    let newO = fromCanvasX(x);
    newO = Math.max(1.5, Math.min(42, Math.round(newO * 2) / 2));

    let newHo = fromCanvasY(y);
    newHo = Math.max(0.8, Math.min(9.0, Math.round(newHo * 10) / 10));

    state.o = newO;
    state.ho = newHo;
    render();
  });

  function stopDrag() {
    if (state.dragging) {
      state.dragging = false;
      canvas.style.cursor = state.hoveringObject ? 'grab' : 'default';
      render();
    }
  }
  canvas.addEventListener('pointerup', stopDrag);
  canvas.addEventListener('pointercancel', stopDrag);

  // --- Sliders & Reset ---
  sliderF.addEventListener('input', () => {
    state.f = parseFloat(sliderF.value);
    render();
  });

  sliderO.addEventListener('input', () => {
    state.o = parseFloat(sliderO.value);
    render();
  });

  btnReset.addEventListener('click', () => {
    state.f = 10.0;
    state.o = 23.5;
    state.ho = 2.6;
    render();
  });

  // Resize observer
  const ro = new ResizeObserver(() => {
    updateMetrics();
    render();
  });
  ro.observe(canvasWrapper);

  updateMetrics();
  render();
})();
