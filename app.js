(() => {
  'use strict';

  const mirrorType = document.body.dataset.mirror === 'convex' ? 'convex' : 'concave';
  const isConvex = mirrorType === 'convex';

  // --- Defaults & State ---
  const DEFAULTS = isConvex
    ? { fMag: 10.0, o: 18.0, ho: 4.0, maxO: 200 }
    : { fMag: 10.0, o: 23.5, ho: 2.6, maxO: 200 };

  const state = {
    fMag: DEFAULTS.fMag, // |f| (cm)
    o: DEFAULTS.o,       // distancia objeto (cm, Z.R +)
    ho: DEFAULTS.ho,     // altura del objeto (cm)
    panX: 0,             // desplazamiento horizontal de la vista (px)
    dragMode: null,      // 'object' | 'pan' | null
    panStartClientX: 0,
    panStartVal: 0,
    hoveringObject: false,
  };

  // --- DOM ---
  const canvas = document.getElementById('opticsCanvas');
  const ctx = canvas.getContext('2d');
  const canvasWrapper = document.getElementById('canvasWrapper');

  const inputF = document.getElementById('inputF');
  const inputR = document.getElementById('inputR');
  const inputO = document.getElementById('inputO');
  const inputI = document.getElementById('inputI');
  const inputA = document.getElementById('inputA');
  const inputHo = document.getElementById('inputHo');
  const inputHi = document.getElementById('inputHi');
  const readoutSummary = document.getElementById('readoutSummary');
  const readoutFeedback = document.getElementById('readoutFeedback');

  const ruleOriRight = document.getElementById('ruleOriRight');
  const ruleOriInv = document.getElementById('ruleOriInv');
  const ruleSizeBigger = document.getElementById('ruleSizeBigger');
  const ruleSizeSmaller = document.getElementById('ruleSizeSmaller');
  const ruleSizeEqual = document.getElementById('ruleSizeEqual');
  const ruleMirrorConcave = document.getElementById('ruleMirrorConcave');
  const ruleMirrorConvex = document.getElementById('ruleMirrorConvex');
  const ruleSignReal = document.getElementById('ruleSignReal');
  const ruleSignVirtual = document.getElementById('ruleSignVirtual');

  const sliderF = document.getElementById('sliderF');
  const sliderO = document.getElementById('sliderO');
  const sliderHo = document.getElementById('sliderHo');
  const sliderPan = document.getElementById('sliderPan');
  const btnCenter = document.getElementById('btnCenter');
  const sliderFLabel = document.getElementById('sliderFLabel');
  const sliderOLabel = document.getElementById('sliderOLabel');
  const sliderHoLabel = document.getElementById('sliderHoLabel');
  const btnReset = document.getElementById('btnReset');

  let feedbackTimer = null;
  function showFeedback(msg) {
    if (!readoutFeedback) return;
    readoutFeedback.textContent = msg;
    clearTimeout(feedbackTimer);
    if (msg) {
      feedbackTimer = setTimeout(() => {
        readoutFeedback.textContent = '';
      }, 3800);
    }
  }

  // --- Canvas Geometry ---
  let width = 1100;
  let height = 495;
  let baseVx = 720;
  let vx = 720;
  let axisY = 250;
  let scale = 15;

  function updateMetrics() {
    const rect = canvasWrapper.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    width = Math.max(280, rect.width);
    height = Math.max(260, rect.height);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const isMobile = width < 580;
    baseVx = isConvex
      ? width * 0.48
      : width * (isMobile ? 0.72 : 0.67);
    axisY = height * 0.50;
    vx = baseVx - state.panX;
  }

  // Dynamic auto-fit scale so arrows & mirror stay comfortably visible even up to 200 cm
  function computeAutoScale(opt) {
    const isMobile = width < 580;
    const maxScale = isMobile ? 11.0 : 16.0;
    const absR = Math.abs(opt.R);
    const refSpan = Math.max(opt.o, absR, 12);

    let maxLeftCm = Math.max(opt.o, isConvex ? 0 : absR, 12);
    if (!opt.atFocus && opt.isReal && opt.i <= refSpan * 2.1) {
      maxLeftCm = Math.max(maxLeftCm, opt.i);
    }

    let maxRightCm = isConvex ? Math.max(absR, 12) : 10;
    if (!opt.atFocus && opt.isVirtual && Math.abs(opt.i) <= refSpan * 2.1) {
      maxRightCm = Math.max(maxRightCm, Math.abs(opt.i));
    }

    let maxVertCm = Math.max(opt.ho, 3);
    if (!opt.atFocus && Math.abs(opt.hi) <= opt.ho * 3.5) {
      maxVertCm = Math.max(maxVertCm, Math.abs(opt.hi));
    }

    const availLeftPx = Math.max(90, baseVx - 46);
    const availRightPx = Math.max(90, width - baseVx - 46);
    const availVertPx = Math.max(70, height * 0.42 - 22);

    const fitScale = Math.min(
      availLeftPx / (maxLeftCm * 1.08),
      availRightPx / (maxRightCm * 1.08),
      availVertPx / (maxVertCm * 1.15)
    );

    return Math.max(0.75, Math.min(maxScale, fitScale));
  }

  // Optical coords: x > 0 is Z.R (+) to the LEFT of V; x < 0 is Z.V (-) to the RIGHT of V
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

  // --- Physics Engine (UNI Sign Convention) ---
  function computeOptics() {
    const f = isConvex ? -state.fMag : state.fMag;
    const R = 2 * f;
    const { o, ho } = state;
    const atFocus = !isConvex && Math.abs(o - f) < 0.12;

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

  // Helper to update an input only if the user isn't currently typing inside it
  function setInputVal(el, valStr) {
    if (el && document.activeElement !== el) {
      el.value = valStr;
    }
  }

  // --- Update UI Readouts & 3-Column Rules ---
  function updateUI(opt) {
    sliderF.value = Math.max(2, Math.min(100, state.fMag));
    sliderO.value = Math.max(1, Math.min(DEFAULTS.maxO, state.o));
    if (sliderHo) sliderHo.value = Math.max(0.5, Math.min(50, state.ho));
    sliderFLabel.textContent = `${opt.f.toFixed(1)} cm`;
    sliderOLabel.textContent = `${opt.o.toFixed(1)} cm`;
    if (sliderHoLabel) sliderHoLabel.textContent = `${opt.ho.toFixed(1)} cm`;

    setInputVal(inputF, opt.f.toFixed(1));
    setInputVal(inputR, opt.R.toFixed(1));
    setInputVal(inputO, opt.o.toFixed(1));
    setInputVal(inputHo, opt.ho.toFixed(1));

    [
      ruleOriRight, ruleOriInv,
      ruleSizeBigger, ruleSizeSmaller, ruleSizeEqual,
      ruleMirrorConcave, ruleMirrorConvex,
      ruleSignReal, ruleSignVirtual,
    ].forEach((el) => el.classList.remove('active-rule'));

    if (isConvex) ruleMirrorConvex.classList.add('active-rule');
    else ruleMirrorConcave.classList.add('active-rule');

    if (opt.atFocus) {
      setInputVal(inputI, '');
      setInputVal(inputA, '');
      setInputVal(inputHi, '');
      if (inputI) inputI.placeholder = '∞';
      if (inputA) inputA.placeholder = '∞';
      if (inputHi) inputHi.placeholder = '∞';
      readoutSummary.textContent = 'No se forma imagen (imagen en el infinito).';
      return;
    }

    if (inputI) inputI.placeholder = '';
    if (inputA) inputA.placeholder = '';
    if (inputHi) inputHi.placeholder = '';
    setInputVal(inputI, opt.i.toFixed(1));
    setInputVal(inputA, opt.A.toFixed(2));
    setInputVal(inputHi, opt.hi.toFixed(1));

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

  // --- Mirror Arc Geometry ---
  function getMirrorArcParams(opt) {
    const cx = toCanvasX(opt.R);
    const Rpx = Math.abs(opt.R) * scale;
    const maxSpanH = height * 0.47;
    const maxAngle = Math.min(1.12, Math.asin(Math.min(0.95, maxSpanH / Math.max(40, Rpx))));
    return { cx, Rpx, maxAngle };
  }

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

    // Concave mirror sits on right half of its circle; convex mirror sits on left half of its circle
    if (isConvex) {
      return p1.x <= p2.x ? p1 : p2;
    }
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

  function drawLineWithArrow(x1, y1, x2, y2, color, dashed = false, arrowT = 0.5, alpha = 1) {
    ctx.save();
    ctx.globalAlpha = alpha;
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

  function drawMirror(opt) {
    const { cx, Rpx, maxAngle } = getMirrorArcParams(opt);
    const thickness = 8;

    ctx.save();
    if (!isConvex) {
      // Concave mirror: reflective surface on left (inner arc at Rpx), cyan glass behind (Rpx -> Rpx + thickness)
      ctx.beginPath();
      ctx.arc(cx, axisY, Rpx + thickness, -maxAngle, maxAngle);
      ctx.arc(cx, axisY, Rpx, maxAngle, -maxAngle, true);
      ctx.closePath();
      ctx.fillStyle = '#7dd3fc';
      ctx.fill();

      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1;
      const hatchCount = 34;
      for (let k = 0; k <= hatchCount; k++) {
        const ang = -maxAngle + (2 * maxAngle * k) / hatchCount;
        ctx.beginPath();
        ctx.moveTo(cx + Rpx * Math.cos(ang), axisY + Rpx * Math.sin(ang));
        ctx.lineTo(cx + (Rpx + thickness) * Math.cos(ang), axisY + (Rpx + thickness) * Math.sin(ang));
        ctx.stroke();
      }

      ctx.beginPath();
      ctx.arc(cx, axisY, Rpx + thickness, -maxAngle, maxAngle);
      ctx.strokeStyle = '#0ea5e9';
      ctx.lineWidth = 1.2;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(cx, axisY, Rpx, -maxAngle, maxAngle);
      ctx.strokeStyle = '#1d4ed8';
      ctx.lineWidth = 2.4;
      ctx.stroke();
    } else {
      // Convex mirror: centered at C in Z.V (-), arc around PI bulging left into Z.R (+)
      const startA = Math.PI - maxAngle;
      const endA = Math.PI + maxAngle;
      const innerR = Math.max(12, Rpx - thickness);

      ctx.beginPath();
      ctx.arc(cx, axisY, Rpx, startA, endA);
      ctx.arc(cx, axisY, innerR, endA, startA, true);
      ctx.closePath();
      ctx.fillStyle = '#7dd3fc';
      ctx.fill();

      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1;
      const hatchCount = 34;
      for (let k = 0; k <= hatchCount; k++) {
        const ang = startA + (2 * maxAngle * k) / hatchCount;
        ctx.beginPath();
        ctx.moveTo(cx + innerR * Math.cos(ang), axisY + innerR * Math.sin(ang));
        ctx.lineTo(cx + Rpx * Math.cos(ang), axisY + Rpx * Math.sin(ang));
        ctx.stroke();
      }

      ctx.beginPath();
      ctx.arc(cx, axisY, innerR, startA, endA);
      ctx.strokeStyle = '#0ea5e9';
      ctx.lineWidth = 1.2;
      ctx.stroke();

      // Reflective outer (left) face
      ctx.beginPath();
      ctx.arc(cx, axisY, Rpx, startA, endA);
      ctx.strokeStyle = '#1d4ed8';
      ctx.lineWidth = 2.4;
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawAxisAndPoints(opt) {
    ctx.save();
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(0, axisY);
    ctx.lineTo(width, axisY);
    ctx.stroke();

    // Subtle Z.R (+) and Z.V (-) labels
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
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(p.x, axisY - 4);
      ctx.lineTo(p.x, axisY + 4);
      ctx.stroke();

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

  function drawConcaveRays(opt) {
    const ox = toCanvasX(opt.o);
    const oy = toCanvasY(opt.ho);
    const fx = toCanvasX(opt.f);
    const cx = toCanvasX(opt.R);
    const ix = opt.atFocus ? null : toCanvasX(opt.i);
    const iy = opt.atFocus ? null : toCanvasY(opt.hi);
    const { Rpx } = getMirrorArcParams(opt);

    function hitArcOrPlane(x0, y0, dx, dy) {
      const hit = intersectMirrorArc(x0, y0, dx, dy, cx, axisY, Rpx);
      if (hit && Math.abs(hit.y - axisY) <= height * 0.49) return hit;
      if (Math.abs(dx) < 1e-6) return { x: vx, y: y0 };
      const t = (vx - x0) / dx;
      return { x: vx, y: y0 + t * dy };
    }

    // 1. RED RAY (Parallel -> through F)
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
        const end = extendToEdge(ix, iy, hit.x, hit.y);
        drawLineWithArrow(hit.x, hit.y, end.x, end.y, col, false, 0.25);
        drawLineWithArrow(hit.x, hit.y, ix, iy, col, true, null);
      }
    }

    // 2. MAGENTA RAY (Through F -> parallel)
    if (!opt.atFocus) {
      const col = '#a21caf';
      const hit = hitArcOrPlane(ox, oy, fx - ox, axisY - oy);
      if (Math.abs(hit.y - axisY) < height * 0.65) {
        if (opt.isReal) {
          drawLineWithArrow(ox, oy, hit.x, hit.y, col, false, 0.48);
          drawLineWithArrow(hit.x, hit.y, 0, iy, col, false, 0.38);
        } else {
          drawLineWithArrow(ox, oy, hit.x, hit.y, col, false, 0.55);
          drawLineWithArrow(hit.x, hit.y, 0, hit.y, col, false, 0.28);
          drawLineWithArrow(hit.x, hit.y, ix, iy, col, true, null);
        }
      }
    }

    // 3. GREEN RAY (Through C -> reflects on itself)
    {
      const col = '#166534';
      const dx = cx - ox;
      const dy = axisY - oy;
      if (Math.hypot(dx, dy) > 1) {
        const dirX = ox > cx ? (ox - cx) : (cx - ox);
        const dirY = ox > cx ? (oy - axisY) : (axisY - oy);
        const hit = hitArcOrPlane(cx, axisY, dirX, dirY);

        if (opt.isVirtual) {
          drawLineWithArrow(ox, oy, hit.x, hit.y, col, false, 0.5);
          const backEnd = extendToEdge(hit.x, hit.y, cx, axisY);
          drawLineWithArrow(hit.x, hit.y, backEnd.x, backEnd.y, col, false, 0.32);
          drawLineWithArrow(hit.x, hit.y, ix, iy, col, true, null);
        } else {
          drawLineWithArrow(ox, oy, hit.x, hit.y, col, false, 0.65);
          const backEnd = extendToEdge(hit.x, hit.y, ox, oy);
          drawLineWithArrow(ox, oy, backEnd.x, backEnd.y, col, false, 0.22);
        }
      }
    }
  }

  function drawConvexRays(opt) {
    const ox = toCanvasX(opt.o);
    const oy = toCanvasY(opt.ho);
    const fx = toCanvasX(opt.f);
    const cx = toCanvasX(opt.R);
    const ix = toCanvasX(opt.i);
    const iy = toCanvasY(opt.hi);
    const { Rpx } = getMirrorArcParams(opt);

    function hitArcOrPlane(x0, y0, dx, dy) {
      const hit = intersectMirrorArc(x0, y0, dx, dy, cx, axisY, Rpx);
      if (hit && Math.abs(hit.y - axisY) <= height * 0.49) return hit;
      if (Math.abs(dx) < 1e-6) return { x: vx, y: y0 };
      const t = (vx - x0) / dx;
      return { x: vx, y: y0 + t * dy };
    }

    // 1. RED RAY — Parallel to axis -> diverges as if from F in Z.V (-)
    {
      const col = '#b91c1c';
      const hit = hitArcOrPlane(ox, oy, 1, 0);
      drawLineWithArrow(ox, oy, hit.x, hit.y, col, false, 0.52);

      // Reflected ray diverging upward-left from hit along line (F -> hit)
      const refEnd = extendToEdge(fx, axisY, hit.x, hit.y);
      drawLineWithArrow(hit.x, hit.y, refEnd.x, refEnd.y, col, false, 0.16);

      // Dashed virtual extension from hit to F (passes through image tip)
      drawLineWithArrow(hit.x, hit.y, fx, axisY, col, true, null);
    }

    // 2. MAGENTA RAY — Aimed toward F -> reflects parallel to axis
    {
      const col = '#a21caf';
      const hit = hitArcOrPlane(ox, oy, fx - ox, axisY - oy);
      drawLineWithArrow(ox, oy, hit.x, hit.y, col, false, 0.52);

      // Faint dashed guide showing aim toward F
      drawLineWithArrow(hit.x, hit.y, fx, axisY, col, true, null, 0.35);

      // Reflected horizontal ray to the left into Z.R (+)
      drawLineWithArrow(hit.x, hit.y, 0, hit.y, col, false, 0.42);

      // Dashed virtual extension horizontally right to virtual image tip
      drawLineWithArrow(hit.x, hit.y, ix, iy, col, true, null);
    }

    // 3. GREEN RAY — Aimed toward C -> strikes convex mirror at 90° and reflects back on itself
    {
      const col = '#166534';
      const hit = hitArcOrPlane(ox, oy, cx - ox, axisY - oy);
      // Incident to mirror
      drawLineWithArrow(ox, oy, hit.x, hit.y, col, false, 0.55);
      // Reflected back along itself toward upper-left
      const backEnd = extendToEdge(hit.x, hit.y, ox, oy);
      drawLineWithArrow(ox, oy, backEnd.x, backEnd.y, col, false, 0.22);
      // Dashed virtual extension to C (passes through virtual image tip)
      drawLineWithArrow(hit.x, hit.y, cx, axisY, col, true, null);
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
    const headLen = Math.min(11, Math.max(5.5, len * 0.34));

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

    ctx.font = '600 12px Inter, sans-serif';
    ctx.textAlign = 'center';
    const labelY = dir < 0 ? yTip - 9 : yTip + 16;
    ctx.fillText(label, x, labelY);
    ctx.restore();
  }

  // --- Main Render ---
  function render() {
    const opt = computeOptics();
    // Lock scale during active object drag so pointer-to-cm stays rock solid; auto-fit otherwise
    if (state.dragMode !== 'object') {
      scale = computeAutoScale(opt);
    }
    vx = baseVx - state.panX;
    if (sliderPan) sliderPan.value = Math.round(state.panX);

    updateUI(opt);

    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);

    drawAxisAndPoints(opt);
    drawMirror(opt);

    if (isConvex) drawConvexRays(opt);
    else drawConcaveRays(opt);

    // Draw Object arrow
    const ox = toCanvasX(opt.o);
    const oy = toCanvasY(opt.ho);
    drawArrowVector(ox, axisY, oy, '#111827', 'Objeto', false);

    if (state.hoveringObject || state.dragMode === 'object') {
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
    const minY = Math.min(axisY, oy) - 22;
    const maxY = Math.max(axisY, oy) + 16;
    return Math.abs(px - ox) <= 26 && py >= minY && py <= maxY;
  }

  canvas.addEventListener('pointerdown', (e) => {
    const { x, y } = getPointerPos(e);
    canvas.setPointerCapture(e.pointerId);
    if (isOverObject(x, y)) {
      state.dragMode = 'object';
      canvas.style.cursor = 'grabbing';
    } else {
      // Touch/drag background to pan left or right
      state.dragMode = 'pan';
      state.panStartClientX = e.clientX;
      state.panStartVal = state.panX;
      canvas.style.cursor = 'ew-resize';
    }
    render();
  });

  canvas.addEventListener('pointermove', (e) => {
    const { x, y } = getPointerPos(e);

    if (!state.dragMode) {
      const over = isOverObject(x, y);
      if (over !== state.hoveringObject) {
        state.hoveringObject = over;
        canvas.style.cursor = over ? 'grab' : 'ew-resize';
        render();
      }
      return;
    }

    if (state.dragMode === 'object') {
      let newO = fromCanvasX(x);
      newO = Math.max(1, Math.min(DEFAULTS.maxO, Math.round(newO * 2) / 2));

      let newHo = fromCanvasY(y);
      newHo = Math.max(0.5, Math.min(200, Math.round(newHo * 10) / 10));

      state.o = newO;
      state.ho = newHo;
      render();
      return;
    }

    if (state.dragMode === 'pan') {
      const dx = e.clientX - state.panStartClientX;
      state.panX = Math.max(-320, Math.min(320, state.panStartVal - dx));
      render();
    }
  });

  function stopDrag() {
    if (state.dragMode) {
      state.dragMode = null;
      canvas.style.cursor = state.hoveringObject ? 'grab' : 'default';
      render();
    }
  }
  canvas.addEventListener('pointerup', stopDrag);
  canvas.addEventListener('pointercancel', stopDrag);

  // --- Direct Editable Inline Inputs (f, R, o, i, A, ho, hi) ---
  function bindNumericEdit(el, handler) {
    if (!el) return;
    const apply = () => {
      const num = parseFloat(el.value);
      if (Number.isFinite(num)) {
        handler(num);
      }
      render();
    };
    el.addEventListener('change', apply);
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        el.blur();
      }
    });
  }

  bindNumericEdit(inputF, (val) => {
    if (val === 0) { showFeedback('f no puede ser 0.'); return; }
    state.fMag = Math.max(1, Math.min(200, Math.abs(val)));
    showFeedback('');
  });

  bindNumericEdit(inputR, (val) => {
    if (val === 0) { showFeedback('R no puede ser 0.'); return; }
    state.fMag = Math.max(1, Math.min(200, Math.abs(val) / 2));
    showFeedback('');
  });

  bindNumericEdit(inputO, (val) => {
    if (val <= 0) { showFeedback('o debe ser positivo (Z.R +).'); return; }
    state.o = Math.max(0.5, Math.min(200, val));
    showFeedback('');
  });

  bindNumericEdit(inputHo, (val) => {
    if (val <= 0) { showFeedback('h_o debe ser mayor que 0.'); return; }
    state.ho = Math.max(0.2, Math.min(200, val));
    showFeedback('');
  });

  bindNumericEdit(inputI, (val) => {
    const f = isConvex ? -state.fMag : state.fMag;
    if (val === 0 || Math.abs(val - f) < 1e-6) {
      showFeedback('Valor de i no válido para este foco.');
      return;
    }
    const newO = (f * val) / (val - f);
    if (newO <= 0 || !Number.isFinite(newO)) {
      showFeedback(
        isConvex
          ? 'En un espejo convexo, i siempre está entre f y 0.'
          : 'En un espejo cóncavo, i no puede estar entre 0 y f.'
      );
      return;
    }
    state.o = Math.max(0.5, Math.min(200, newO));
    showFeedback('');
  });

  bindNumericEdit(inputA, (val) => {
    if (val === 0) { showFeedback('A no puede ser 0.'); return; }
    const f = isConvex ? -state.fMag : state.fMag;
    const newO = f * (1 - 1 / val);
    if (newO <= 0 || !Number.isFinite(newO)) {
      showFeedback(
        isConvex
          ? 'En un espejo convexo, A siempre cumple 0 < A < 1.'
          : 'En un espejo cóncavo, A no puede estar entre 0 y 1.'
      );
      return;
    }
    state.o = Math.max(0.5, Math.min(200, newO));
    showFeedback('');
  });

  bindNumericEdit(inputHi, (val) => {
    const opt = computeOptics();
    if (opt.atFocus || !Number.isFinite(opt.A) || opt.A === 0) {
      showFeedback('No hay imagen definida en el foco.');
      return;
    }
    const newHo = Math.abs(val / opt.A);
    if (newHo <= 0) { showFeedback('h_i debe ser distinto de 0.'); return; }
    state.ho = Math.max(0.2, Math.min(200, newHo));
    showFeedback('');
  });

  // --- Sliders, Pan & Reset ---
  sliderF.addEventListener('input', () => {
    state.fMag = parseFloat(sliderF.value);
    showFeedback('');
    render();
  });

  sliderO.addEventListener('input', () => {
    state.o = parseFloat(sliderO.value);
    showFeedback('');
    render();
  });

  if (sliderHo) {
    sliderHo.addEventListener('input', () => {
      state.ho = parseFloat(sliderHo.value);
      showFeedback('');
      render();
    });
  }

  if (sliderPan) {
    sliderPan.addEventListener('input', () => {
      state.panX = parseFloat(sliderPan.value);
      render();
    });
  }

  if (btnCenter) {
    btnCenter.addEventListener('click', () => {
      state.panX = 0;
      render();
    });
  }

  btnReset.addEventListener('click', () => {
    state.fMag = DEFAULTS.fMag;
    state.o = DEFAULTS.o;
    state.ho = DEFAULTS.ho;
    state.panX = 0;
    showFeedback('');
    render();
  });

  const ro = new ResizeObserver(() => {
    updateMetrics();
    render();
  });
  ro.observe(canvasWrapper);

  updateMetrics();
  render();
})();
