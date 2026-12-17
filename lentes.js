(() => {
  'use strict';

  const isDiverging = document.body.dataset.lens === 'diverging';

  const DEFAULTS = isDiverging
    ? { fMag: 10.0, o: 18.0, ho: 4.0, maxO: 42 }
    : { fMag: 10.0, o: 23.5, ho: 3.5, maxO: 42 };

  const state = {
    fMag: DEFAULTS.fMag,   // |f| (cm)
    o: DEFAULTS.o,         // distancia objeto o > 0 (cm, a la izquierda en Z.V)
    ho: DEFAULTS.ho,       // altura del objeto (cm)
    lensShape: 'lens',     // 'lens' (biconvexa/bicóncava) | 'arrow' (flecha)
    panX: 0,
    dragMode: null,        // 'object' | 'pan' | null
    panStartClientX: 0,
    panStartVal: 0,
    hoveringObject: false,
  };

  // --- DOM ---
  const canvas = document.getElementById('opticsCanvas');
  const ctx = canvas.getContext('2d');
  const canvasWrapper = document.getElementById('canvasWrapper');

  const btnShapeLens = document.getElementById('btnShapeLens');
  const btnShapeArrow = document.getElementById('btnShapeArrow');

  const inputF = document.getElementById('inputF');
  const inputP = document.getElementById('inputP');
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
  const ruleLensConv = document.getElementById('ruleLensConv');
  const ruleLensDiv = document.getElementById('ruleLensDiv');
  const ruleSignReal = document.getElementById('ruleSignReal');
  const ruleSignVirtual = document.getElementById('ruleSignVirtual');

  const sliderF = document.getElementById('sliderF');
  const sliderO = document.getElementById('sliderO');
  const sliderHo = document.getElementById('sliderHo');
  const sliderPan = document.getElementById('sliderPan');
  const btnCenter = document.getElementById('btnCenter');
  const sliderFLabel = document.getElementById('sliderFLabel');
  const sliderPLabel = document.getElementById('sliderPLabel');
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
  let baseLx = 550;
  let lx = 550;
  let axisY = 250;
  let scale = 14;

  function updateMetrics() {
    const rect = canvasWrapper.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    width = Math.max(280, rect.width);
    height = Math.max(260, rect.height);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const isMobile = width < 580;
    baseLx = width * 0.50;
    axisY = height * 0.50;
    scale = isMobile
      ? Math.max(5.5, Math.min(10.5, width / 58))
      : Math.max(9.0, Math.min(14.5, width / 76));
    lx = baseLx - state.panX;
  }

  // For LENSES (UNI convention):
  // Object is on the LEFT at lx - o * scale
  // Real image (i > 0) is on the RIGHT (Z.R +) at lx + i * scale
  // Virtual image (i < 0) is on the LEFT (Z.V -) at lx + i * scale = lx - |i| * scale
  function objToCanvasX(oCm) {
    return lx - oCm * scale;
  }
  function imgToCanvasX(iCm) {
    return lx + iCm * scale;
  }
  function toCanvasY(yCm) {
    return axisY - yCm * scale;
  }
  function canvasToObjX(px) {
    return (lx - px) / scale;
  }
  function fromCanvasY(py) {
    return (axisY - py) / scale;
  }

  // --- Physics Engine (Thin Lens, UNI Sign Convention) ---
  function computeOptics() {
    const f = isDiverging ? -state.fMag : state.fMag; // cm
    const P = 100 / f;                                // Dioptrías (m^-1)
    const { o, ho } = state;
    const atFocus = !isDiverging && Math.abs(o - f) < 0.12;

    if (atFocus) {
      return {
        o, f, P, ho,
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
      o, f, P, ho,
      atFocus: false,
      i, A, absA, hi,
      isReal: i > 0,
      isVirtual: i < 0,
    };
  }

  function setInputVal(el, valStr) {
    if (el && document.activeElement !== el) {
      el.value = valStr;
    }
  }

  // --- Update UI ---
  function updateUI(opt) {
    sliderF.value = Math.max(4, Math.min(20, state.fMag));
    sliderO.value = Math.max(1.5, Math.min(DEFAULTS.maxO, state.o));
    sliderHo.value = Math.max(0.5, Math.min(10, state.ho));
    sliderFLabel.textContent = `${opt.f.toFixed(1)} cm`;
    if (sliderPLabel) {
      const sign = opt.P > 0 ? '+' : '';
      sliderPLabel.textContent = `(P = ${sign}${opt.P.toFixed(1)} D)`;
    }
    sliderOLabel.textContent = `${opt.o.toFixed(1)} cm`;
    sliderHoLabel.textContent = `${opt.ho.toFixed(1)} cm`;

    setInputVal(inputF, opt.f.toFixed(1));
    setInputVal(inputP, opt.P.toFixed(2));
    setInputVal(inputO, opt.o.toFixed(1));
    setInputVal(inputHo, opt.ho.toFixed(1));

    [
      ruleOriRight, ruleOriInv,
      ruleSizeBigger, ruleSizeSmaller, ruleSizeEqual,
      ruleLensConv, ruleLensDiv,
      ruleSignReal, ruleSignVirtual,
    ].forEach((el) => el && el.classList.remove('active-rule'));

    if (isDiverging && ruleLensDiv) ruleLensDiv.classList.add('active-rule');
    if (!isDiverging && ruleLensConv) ruleLensConv.classList.add('active-rule');

    if (opt.atFocus) {
      setInputVal(inputI, '');
      setInputVal(inputA, '');
      setInputVal(inputHi, '');
      inputI.placeholder = '∞';
      inputA.placeholder = '∞';
      inputHi.placeholder = '∞';
      readoutSummary.textContent = 'No se forma imagen (los rayos refractados son paralelos; imagen en el infinito).';
      return;
    }

    inputI.placeholder = '';
    inputA.placeholder = '';
    inputHi.placeholder = '';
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

  // --- Drawing Helpers ---
  function extendToEdge(x1, y1, x2, y2, dist = 2200) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy) || 1;
    return {
      x: x1 + (dx / len) * dist,
      y: y1 + (dy / len) * dist,
    };
  }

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

  function drawAxisAndPoints(opt) {
    ctx.save();
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(0, axisY);
    ctx.lineTo(width, axisY);
    ctx.stroke();

    // UNI Lens Zones: Z.V (-) on LEFT, Z.R (+) on RIGHT
    ctx.font = '700 12px Inter, sans-serif';
    ctx.fillStyle = '#94a3b8';
    ctx.textAlign = 'left';
    ctx.fillText('Z.V (−)', 14, 22);
    ctx.textAlign = 'right';
    ctx.fillText('Z.R (+)', width - 14, 22);

    const fAbs = Math.abs(opt.f);
    const pts = [
      { x: lx - 2 * fAbs * scale, label: 'C', secondary: true },
      { x: lx - fAbs * scale, label: 'F', secondary: false },
      { x: lx, label: 'O', secondary: false },
      { x: lx + fAbs * scale, label: "F'", secondary: false },
      { x: lx + 2 * fAbs * scale, label: "C'", secondary: true },
    ];

    pts.forEach((p) => {
      if (p.x < 10 || p.x > width - 10) return;
      ctx.strokeStyle = p.secondary ? '#64748b' : '#1e293b';
      ctx.lineWidth = p.secondary ? 1.2 : 1.5;
      ctx.beginPath();
      ctx.moveTo(p.x, axisY - 4);
      ctx.lineTo(p.x, axisY + 4);
      ctx.stroke();

      ctx.font = p.secondary
        ? 'italic 600 13px "STIX Two Text", Georgia, serif'
        : 'italic 700 15px "STIX Two Text", Georgia, serif';
      ctx.textAlign = 'center';
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = '#ffffff';
      const labelX = p.label === 'O' ? p.x - 10 : p.x;
      ctx.strokeText(p.label, labelX, axisY + 21);
      ctx.fillStyle = p.secondary ? '#475569' : '#0f172a';
      ctx.fillText(p.label, labelX, axisY + 21);
    });
    ctx.restore();
  }

  function drawLens() {
    const halfH = Math.min(height * 0.44, 205);
    const topY = axisY - halfH;
    const botY = axisY + halfH;

    ctx.save();
    if (state.lensShape === 'lens') {
      // Subtle vertical symmetry line through O
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(lx, topY - 6);
      ctx.lineTo(lx, botY + 6);
      ctx.stroke();
      ctx.setLineDash([]);

      if (!isDiverging) {
        // Biconvex converging lens
        const bulge = Math.min(28, Math.max(16, halfH * 0.14));
        ctx.beginPath();
        ctx.moveTo(lx, topY);
        ctx.quadraticCurveTo(lx + bulge, axisY, lx, botY);
        ctx.quadraticCurveTo(lx - bulge, axisY, lx, topY);
        ctx.closePath();

        const grad = ctx.createLinearGradient(lx - bulge, axisY, lx + bulge, axisY);
        grad.addColorStop(0, 'rgba(186, 230, 253, 0.55)');
        grad.addColorStop(0.5, 'rgba(224, 242, 254, 0.85)');
        grad.addColorStop(1, 'rgba(125, 211, 252, 0.55)');
        ctx.fillStyle = grad;
        ctx.fill();

        ctx.strokeStyle = '#1d4ed8';
        ctx.lineWidth = 2.2;
        ctx.stroke();
      } else {
        // Biconcave diverging lens (wide top/bottom edges, thin waist at center)
        const edgeHalf = Math.min(22, Math.max(14, halfH * 0.11));
        const waistHalf = 5;

        ctx.beginPath();
        ctx.moveTo(lx - edgeHalf, topY);
        ctx.lineTo(lx + edgeHalf, topY);
        ctx.quadraticCurveTo(lx + waistHalf, axisY, lx + edgeHalf, botY);
        ctx.lineTo(lx - edgeHalf, botY);
        ctx.quadraticCurveTo(lx - waistHalf, axisY, lx - edgeHalf, topY);
        ctx.closePath();

        const grad = ctx.createLinearGradient(lx - edgeHalf, axisY, lx + edgeHalf, axisY);
        grad.addColorStop(0, 'rgba(186, 230, 253, 0.55)');
        grad.addColorStop(0.5, 'rgba(224, 242, 254, 0.85)');
        grad.addColorStop(1, 'rgba(125, 211, 252, 0.55)');
        ctx.fillStyle = grad;
        ctx.fill();

        ctx.strokeStyle = '#1d4ed8';
        ctx.lineWidth = 2.2;
        ctx.stroke();
      }
    } else {
      // Symbolic arrow representation
      const col = '#1d4ed8';
      ctx.strokeStyle = col;
      ctx.lineWidth = 3.2;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      if (!isDiverging) {
        // Converging lens: outward arrowheads ↕
        ctx.beginPath();
        ctx.moveTo(lx, topY + 4);
        ctx.lineTo(lx, botY - 4);
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(lx - 10, topY + 16);
        ctx.lineTo(lx, topY + 2);
        ctx.lineTo(lx + 10, topY + 16);
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(lx - 10, botY - 16);
        ctx.lineTo(lx, botY - 2);
        ctx.lineTo(lx + 10, botY - 16);
        ctx.stroke();
      } else {
        // Diverging lens: inverted arrowheads (Y at top, ʌ at bottom)
        ctx.beginPath();
        ctx.moveTo(lx, topY + 16);
        ctx.lineTo(lx, botY - 16);
        ctx.stroke();

        // Top inverted V (opening upward)
        ctx.beginPath();
        ctx.moveTo(lx - 10, topY + 2);
        ctx.lineTo(lx, topY + 16);
        ctx.lineTo(lx + 10, topY + 2);
        ctx.stroke();

        // Bottom inverted ^ (opening downward)
        ctx.beginPath();
        ctx.moveTo(lx - 10, botY - 2);
        ctx.lineTo(lx, botY - 16);
        ctx.lineTo(lx + 10, botY - 2);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  function drawConvergingRays(opt) {
    const ox = objToCanvasX(opt.o);
    const oy = toCanvasY(opt.ho);
    const fLeftX = lx - opt.f * scale;
    const fRightX = lx + opt.f * scale;
    const ix = opt.atFocus ? null : imgToCanvasX(opt.i);
    const iy = opt.atFocus ? null : toCanvasY(opt.hi);

    // 1. RED RAY — Parallel -> through F'
    {
      const col = '#b91c1c';
      drawLineWithArrow(ox, oy, lx, oy, col, false, 0.52);
      const refEnd = extendToEdge(lx, oy, fRightX, axisY);
      drawLineWithArrow(lx, oy, refEnd.x, refEnd.y, col, false, 0.16);
      if (opt.isVirtual) {
        drawLineWithArrow(lx, oy, ix, iy, col, true, null);
      }
    }

    // 2. GREEN RAY — Through O -> straight without deviation
    {
      const col = '#166534';
      const end = extendToEdge(ox, oy, lx, axisY);
      drawLineWithArrow(ox, oy, lx, axisY, col, false, 0.52);
      drawLineWithArrow(lx, axisY, end.x, end.y, col, false, 0.16);
      if (opt.isVirtual) {
        drawLineWithArrow(ox, oy, ix, iy, col, true, null);
      }
    }

    // 3. MAGENTA RAY — Through F -> parallel
    if (!opt.atFocus) {
      const col = '#a21caf';
      const denom = fLeftX - ox;
      if (Math.abs(denom) > 0.5) {
        const yHit = oy + ((axisY - oy) * (lx - ox)) / denom;
        if (Math.abs(yHit - axisY) < height * 1.4) {
          drawLineWithArrow(ox, oy, lx, yHit, col, false, 0.52);
          drawLineWithArrow(lx, yHit, width, yHit, col, false, 0.36);
          if (opt.isVirtual) {
            drawLineWithArrow(lx, yHit, ix, iy, col, true, null);
          }
        }
      }
    }
  }

  function drawDivergingRays(opt) {
    const ox = objToCanvasX(opt.o);
    const oy = toCanvasY(opt.ho);
    const fAbs = Math.abs(opt.f);
    const fLeftX = lx - fAbs * scale;
    const fRightX = lx + fAbs * scale;
    const ix = imgToCanvasX(opt.i);
    const iy = toCanvasY(opt.hi);

    // 1. RED RAY — Parallel -> diverges as if from left focus F
    {
      const col = '#b91c1c';
      drawLineWithArrow(ox, oy, lx, oy, col, false, 0.52);
      const refEnd = extendToEdge(fLeftX, axisY, lx, oy);
      drawLineWithArrow(lx, oy, refEnd.x, refEnd.y, col, false, 0.16);
      // Dashed virtual extension from lens back to left focus F (passes through virtual image tip)
      drawLineWithArrow(lx, oy, fLeftX, axisY, col, true, null);
    }

    // 2. GREEN RAY — Through optical center O -> straight without deviation (passes through image tip)
    {
      const col = '#166534';
      const end = extendToEdge(ox, oy, lx, axisY);
      drawLineWithArrow(ox, oy, lx, axisY, col, false, 0.45);
      drawLineWithArrow(lx, axisY, end.x, end.y, col, false, 0.16);
    }

    // 3. MAGENTA RAY — Aimed toward right focus F' -> refracts parallel to axis
    {
      const col = '#a21caf';
      const denom = fRightX - ox;
      if (Math.abs(denom) > 0.5) {
        const yHit = oy + ((axisY - oy) * (lx - ox)) / denom;
        drawLineWithArrow(ox, oy, lx, yHit, col, false, 0.52);
        // Faint dashed guide showing aim toward F'
        drawLineWithArrow(lx, yHit, fRightX, axisY, col, true, null, 0.35);
        // Refracted horizontally into Z.R (+)
        drawLineWithArrow(lx, yHit, width, yHit, col, false, 0.36);
        // Dashed virtual extension horizontally left to virtual image tip
        drawLineWithArrow(lx, yHit, ix, iy, col, true, null);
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
    lx = baseLx - state.panX;
    if (sliderPan) sliderPan.value = Math.round(state.panX);

    const opt = computeOptics();
    updateUI(opt);

    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);

    drawAxisAndPoints(opt);
    drawLens();

    if (isDiverging) drawDivergingRays(opt);
    else drawConvergingRays(opt);

    // Object arrow
    const ox = objToCanvasX(opt.o);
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

    // Image arrow
    if (!opt.atFocus) {
      const ix = imgToCanvasX(opt.i);
      const iy = toCanvasY(opt.hi);
      if (ix > -40 && ix < width + 40 && iy > -260 && iy < height + 260) {
        const imgColor = opt.isReal ? '#475569' : '#2563eb';
        drawArrowVector(ix, axisY, iy, imgColor, 'Imagen', opt.isVirtual);
      }
    }
  }

  // --- Pointer Interactions ---
  function getPointerPos(e) {
    const rect = canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  function isOverObject(px, py) {
    const ox = objToCanvasX(state.o);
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
      let newO = canvasToObjX(x);
      newO = Math.max(1.5, Math.min(DEFAULTS.maxO, Math.round(newO * 2) / 2));

      let newHo = fromCanvasY(y);
      newHo = Math.max(0.5, Math.min(10, Math.round(newHo * 10) / 10));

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

  // --- Lens Shape Toggle ---
  function setShape(shape) {
    state.lensShape = shape;
    btnShapeLens.classList.toggle('active', shape === 'lens');
    btnShapeArrow.classList.toggle('active', shape === 'arrow');
    render();
  }
  btnShapeLens.addEventListener('click', () => setShape('lens'));
  btnShapeArrow.addEventListener('click', () => setShape('arrow'));

  // --- Editable Inputs (f, P, o, i, A, ho, hi) ---
  function bindNumericEdit(el, handler) {
    if (!el) return;
    const apply = () => {
      const num = parseFloat(el.value);
      if (Number.isFinite(num)) handler(num);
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
    state.fMag = Math.max(2, Math.min(40, Math.abs(val)));
    showFeedback('');
  });

  bindNumericEdit(inputP, (val) => {
    if (val === 0) { showFeedback('P no puede ser 0.'); return; }
    const fCm = 100 / Math.abs(val);
    state.fMag = Math.max(2, Math.min(40, fCm));
    showFeedback('');
  });

  bindNumericEdit(inputO, (val) => {
    if (val <= 0) { showFeedback('o debe ser positivo.'); return; }
    state.o = Math.max(0.5, Math.min(60, val));
    showFeedback('');
  });

  bindNumericEdit(inputHo, (val) => {
    if (val <= 0) { showFeedback('h_o debe ser mayor que 0.'); return; }
    state.ho = Math.max(0.2, Math.min(20, val));
    showFeedback('');
  });

  bindNumericEdit(inputI, (val) => {
    const f = isDiverging ? -state.fMag : state.fMag;
    if (val === 0 || Math.abs(val - f) < 1e-6) {
      showFeedback('Valor de i no válido para este foco.');
      return;
    }
    const newO = (f * val) / (val - f);
    if (newO <= 0 || !Number.isFinite(newO)) {
      showFeedback(
        isDiverging
          ? 'En una lente divergente, i siempre está entre f y 0.'
          : 'En una lente convergente, i no puede estar entre 0 y f.'
      );
      return;
    }
    state.o = Math.max(0.5, Math.min(60, newO));
    showFeedback('');
  });

  bindNumericEdit(inputA, (val) => {
    if (val === 0) { showFeedback('A no puede ser 0.'); return; }
    const f = isDiverging ? -state.fMag : state.fMag;
    const newO = f * (1 - 1 / val);
    if (newO <= 0 || !Number.isFinite(newO)) {
      showFeedback(
        isDiverging
          ? 'En una lente divergente, A siempre cumple 0 < A < 1.'
          : 'En una lente convergente, A no puede estar entre 0 y 1.'
      );
      return;
    }
    state.o = Math.max(0.5, Math.min(60, newO));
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
    state.ho = Math.max(0.2, Math.min(20, newHo));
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

  sliderHo.addEventListener('input', () => {
    state.ho = parseFloat(sliderHo.value);
    showFeedback('');
    render();
  });

  sliderPan.addEventListener('input', () => {
    state.panX = parseFloat(sliderPan.value);
    render();
  });

  btnCenter.addEventListener('click', () => {
    state.panX = 0;
    render();
  });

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
