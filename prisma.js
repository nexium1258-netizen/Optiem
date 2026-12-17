(() => {
  'use strict';

  const DEG = Math.PI / 180;
  const RAD = 180 / Math.PI;

  const DEFAULTS = {
    alpha: 50.0, // ángulo de incidencia en 1.ª cara (°)
    phi: 60.0,   // ángulo del vértice del prisma (°)
    n: 1.50,     // índice de refracción (o rojo en modo dispersión)
    nV: 1.60,    // índice de refracción violeta en modo dispersión
  };

  const state = {
    alpha: DEFAULTS.alpha,
    phi: DEFAULTS.phi,
    n: DEFAULTS.n,
    nV: DEFAULTS.nV,
    mode: 'dispersion', // 'dispersion' (default) | 'mono'
    hitFrac: 0.48, // posición sobre la cara izquierda (0.16..0.84)
    dragMode: null, // 'source' | 'entry' | null
    hoverTarget: null, // 'source' | 'entry' | null
  };

  // --- DOM ---
  const canvas = document.getElementById('opticsCanvas');
  const ctx = canvas.getContext('2d');
  const canvasWrapper = document.getElementById('canvasWrapper');

  const btnModeMono = document.getElementById('btnModeMono');
  const btnModeDisp = document.getElementById('btnModeDisp');

  const inputAlpha = document.getElementById('inputAlpha');
  const inputPhi = document.getElementById('inputPhi');
  const inputN = document.getElementById('inputN');
  const inputNV = document.getElementById('inputNV');
  const wrapN = document.getElementById('wrapN');
  const wrapNV = document.getElementById('wrapNV');

  const valBeta = document.getElementById('valBeta');
  const valGamma = document.getElementById('valGamma');
  const valTheta = document.getElementById('valTheta');
  const valDelta = document.getElementById('valDelta');
  const valCrit = document.getElementById('valCrit');
  const readoutSummary = document.getElementById('readoutSummary');
  const liveGeom = document.getElementById('liveGeom');

  const ruleSnell1 = document.getElementById('ruleSnell1');
  const ruleSnell2 = document.getElementById('ruleSnell2');
  const ruleDispersion = document.getElementById('ruleDispersion');
  const ruleDev = document.getElementById('ruleDev');
  const ruleRefract = document.getElementById('ruleRefract');
  const ruleGrazing = document.getElementById('ruleGrazing');
  const ruleTIR = document.getElementById('ruleTIR');
  const ruleMinDev = document.getElementById('ruleMinDev');

  const sliderAlpha = document.getElementById('sliderAlpha');
  const sliderPhi = document.getElementById('sliderPhi');
  const sliderN = document.getElementById('sliderN');
  const sliderAlphaLabel = document.getElementById('sliderAlphaLabel');
  const sliderPhiLabel = document.getElementById('sliderPhiLabel');
  const sliderNLabel = document.getElementById('sliderNLabel');
  const sliderNTitle = document.getElementById('sliderNTitle');
  const btnReset = document.getElementById('btnReset');

  // --- Geometry ---
  let width = 1000;
  let height = 495;
  let sourcePt = { x: 180, y: 260 };
  let entryPt = { x: 400, y: 240 };

  function updateMetrics() {
    const rect = canvasWrapper.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    width = Math.max(280, rect.width);
    height = Math.max(260, rect.height);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function getPrismVertices() {
    const cx = width * 0.50;
    const h = Math.min(height * 0.64, width * 0.56);
    const halfPhi = (state.phi / 2) * DEG;
    const halfBase = h * Math.tan(halfPhi);
    const topY = height * 0.16;
    const baseY = topY + h;

    return {
      A: { x: cx, y: topY },               // Vértice superior (ángulo φ)
      B: { x: cx - halfBase, y: baseY },   // Vértice inferior izquierdo
      C: { x: cx + halfBase, y: baseY },   // Vértice inferior derecho
    };
  }

  // --- Physics for a single wavelength index n ---
  function traceRay(nVal) {
    const alphaRad = state.alpha * DEG;
    const phiRad = state.phi * DEG;

    const sinBeta = Math.sin(alphaRad) / nVal;
    const betaRad = Math.asin(Math.max(-1, Math.min(1, sinBeta)));
    const gammaRad = phiRad - betaRad;

    const critRad = Math.asin(1 / nVal);
    const sinTheta = nVal * Math.sin(gammaRad);

    let isTIR = false;
    let isGrazing = false;
    let thetaRad = 0;
    let deltaRad = 0;

    if (Math.abs(sinTheta) > 1.0001) {
      isTIR = true;
      thetaRad = gammaRad; // reflexión interna: ángulo reflejado = γ
      deltaRad = NaN;
    } else if (Math.abs(Math.abs(sinTheta) - 1) <= 0.015) {
      isGrazing = true;
      thetaRad = Math.sign(sinTheta) * (Math.PI / 2);
      deltaRad = alphaRad + thetaRad - phiRad;
    } else {
      thetaRad = Math.asin(sinTheta);
      deltaRad = alphaRad + thetaRad - phiRad;
    }

    return {
      n: nVal,
      alpha: state.alpha,
      beta: betaRad * RAD,
      gamma: gammaRad * RAD,
      theta: thetaRad * RAD,
      phi: state.phi,
      delta: deltaRad * RAD,
      crit: critRad * RAD,
      isTIR,
      isGrazing,
      isMinDev: !isTIR && Math.abs(state.alpha - thetaRad * RAD) < 1.2 && state.alpha > 0,
    };
  }

  // Line-segment intersection helper
  function intersectRaySegment(ox, oy, dx, dy, x1, y1, x2, y2) {
    const sx = x2 - x1;
    const sy = y2 - y1;
    const denom = dx * sy - dy * sx;
    if (Math.abs(denom) < 1e-9) return null;
    const t = ((x1 - ox) * sy - (y1 - oy) * sx) / denom;
    const u = ((x1 - ox) * dy - (y1 - oy) * dx) / denom;
    if (t > 1e-4 && u >= -1e-4 && u <= 1.0001) {
      return { x: ox + t * dx, y: oy + t * dy, t, u };
    }
    return null;
  }

  function setInputVal(el, valStr) {
    if (el && document.activeElement !== el) el.value = valStr;
  }

  // --- Update UI ---
  function updateUI(resR, resV) {
    sliderAlpha.value = state.alpha;
    sliderPhi.value = state.phi;
    sliderN.value = state.n;
    sliderAlphaLabel.textContent = `${state.alpha.toFixed(1)}°`;
    sliderPhiLabel.textContent = `${state.phi.toFixed(1)}°`;
    sliderNLabel.textContent = state.n.toFixed(2);

    setInputVal(inputAlpha, state.alpha.toFixed(1));
    setInputVal(inputPhi, state.phi.toFixed(1));
    setInputVal(inputN, state.n.toFixed(2));
    setInputVal(inputNV, state.nV.toFixed(2));

    const isDisp = state.mode === 'dispersion';
    wrapNV.classList.toggle('hidden-field', !isDisp);
    wrapN.querySelector('em').innerHTML = isDisp ? 'n<sub>R</sub>' : 'n';
    sliderNTitle.innerHTML = isDisp ? 'Índice rojo <em>n<sub>R</sub></em>' : 'Índice <em>n</em>';

    if (!isDisp) {
      valBeta.textContent = `${resR.beta.toFixed(1)}°`;
      valGamma.textContent = `${resR.gamma.toFixed(1)}°`;
      valTheta.textContent = `${resR.theta.toFixed(1)}°`;
      valDelta.textContent = resR.isTIR ? 'RTI' : `${resR.delta.toFixed(1)}°`;
      valCrit.textContent = `${resR.crit.toFixed(1)}°`;
      liveGeom.textContent = `(${resR.beta.toFixed(1)}° + ${resR.gamma.toFixed(1)}° = ${state.phi.toFixed(1)}°)`;
    } else {
      valBeta.textContent = `${resR.beta.toFixed(1)}° / ${resV.beta.toFixed(1)}°`;
      valGamma.textContent = `${resR.gamma.toFixed(1)}° / ${resV.gamma.toFixed(1)}°`;
      valTheta.textContent = `${resR.theta.toFixed(1)}° / ${resV.theta.toFixed(1)}°`;
      const dR = resR.isTIR ? 'RTI' : `${resR.delta.toFixed(1)}°`;
      const dV = resV.isTIR ? 'RTI' : `${resV.delta.toFixed(1)}°`;
      valDelta.textContent = `${dR} / ${dV}`;
      valCrit.textContent = `${resR.crit.toFixed(1)}° / ${resV.crit.toFixed(1)}°`;
      liveGeom.textContent = `(rojo / violeta)`;
    }

    [ruleRefract, ruleGrazing, ruleTIR, ruleMinDev, ruleDispersion, ruleSnell2, ruleDev].forEach((el) =>
      el.classList.remove('active-rule')
    );

    if (isDisp) ruleDispersion.classList.add('active-rule');

    if (resR.isTIR) {
      ruleTIR.classList.add('active-rule');
      readoutSummary.textContent = `Reflexión Total Interna en la 2.ª cara (γ = ${resR.gamma.toFixed(1)}° > γc = ${resR.crit.toFixed(1)}°).`;
    } else if (resR.isGrazing) {
      ruleGrazing.classList.add('active-rule');
      ruleSnell2.classList.add('active-rule');
      ruleDev.classList.add('active-rule');
      readoutSummary.textContent = `Rayo rasante en la 2.ª cara (γ ≈ γc = ${resR.crit.toFixed(1)}°, θ ≈ 90°).`;
    } else {
      ruleRefract.classList.add('active-rule');
      ruleSnell2.classList.add('active-rule');
      ruleDev.classList.add('active-rule');
      if (resR.isMinDev && !isDisp) {
        ruleMinDev.classList.add('active-rule');
        readoutSummary.textContent = `¡Desviación mínima! α ≈ θ (${resR.alpha.toFixed(1)}° ≈ ${resR.theta.toFixed(1)}°), δmín = ${resR.delta.toFixed(1)}°.`;
      } else if (isDisp) {
        readoutSummary.textContent = `Dispersión espectral: rojo (δ = ${resR.delta.toFixed(1)}°) a violeta (δ = ${resV.isTIR ? 'RTI' : resV.delta.toFixed(1) + '°'}).`;
      } else {
        readoutSummary.textContent = `Refracción en ambas caras: δ = α + θ − φ = ${resR.delta.toFixed(1)}°.`;
      }
    }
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

  function drawAngleArc(cx, cy, r, a1, a2, color, label) {
    // Draw shortest arc between a1 and a2
    let diff = a2 - a1;
    while (diff > Math.PI) diff -= 2 * Math.PI;
    while (diff < -Math.PI) diff += 2 * Math.PI;
    if (Math.abs(diff) < 0.04) return;

    const anticlockwise = diff < 0;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(cx, cy, r, a1, a1 + diff, anticlockwise);
    ctx.stroke();

    if (label) {
      const mid = a1 + diff / 2;
      const lx = cx + (r + 14) * Math.cos(mid);
      const ly = cy + (r + 14) * Math.sin(mid);
      ctx.font = 'italic 700 15px "STIX Two Text", Georgia, serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 3.2;
      ctx.strokeStyle = '#ffffff';
      ctx.strokeText(label, lx, ly);
      ctx.fillStyle = color;
      ctx.fillText(label, lx, ly);
    }
    ctx.restore();
  }

  function drawNormalLine(px, py, nx, ny, len = 68, isDanger = false) {
    ctx.save();
    ctx.strokeStyle = isDanger ? '#dc2626' : '#64748b';
    ctx.lineWidth = isDanger ? 1.5 : 1.2;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(px - nx * len, py - ny * len);
    ctx.lineTo(px + nx * len, py + ny * len);
    ctx.stroke();
    ctx.restore();
  }

  // Compute exact 2D vectors for a single ray of index nVal
  function computeRayGeometry(verts, nVal) {
    const { A, B, C } = verts;
    const res = traceRay(nVal);

    // Entry point P1 on left face AB
    const P1 = {
      x: A.x + (B.x - A.x) * state.hitFrac,
      y: A.y + (B.y - A.y) * state.hitFrac,
    };

    // Outward unit normal of left face AB (pointing up-left)
    const abX = B.x - A.x;
    const abY = B.y - A.y;
    const abLen = Math.hypot(abX, abY);
    const n1Out = { x: -abY / abLen, y: abX / abLen };
    // Ensure n1Out points left (negative x)
    if (n1Out.x > 0) { n1Out.x = -n1Out.x; n1Out.y = -n1Out.y; }
    const n1In = { x: -n1Out.x, y: -n1Out.y };

    // Incident ray direction: coming FROM left toward P1, making angle alpha with n1Out
    // Positive alpha = ray approaches from BELOW the outward normal (standard Vascak/UNI upward-right beam)
    const n1OutAng = Math.atan2(n1Out.y, n1Out.x);
    const incFromAng = n1OutAng - res.alpha * DEG; // direction from P1 back toward light source
    const incDir = { x: -Math.cos(incFromAng), y: -Math.sin(incFromAng) };

    // Refracted ray inside prism: makes angle beta with n1In (rotated opposite to incFromAng)
    const n1InAng = Math.atan2(n1In.y, n1In.x);
    const insideAng = n1InAng - res.beta * DEG;
    const insideDir = { x: Math.cos(insideAng), y: Math.sin(insideAng) };

    // Find intersection with right face AC or base BC
    const hitAC = intersectRaySegment(P1.x, P1.y, insideDir.x, insideDir.y, A.x, A.y, C.x, C.y);
    const hitBC = intersectRaySegment(P1.x, P1.y, insideDir.x, insideDir.y, B.x, B.y, C.x, C.y);

    let P2 = hitAC;
    let hitBase = false;
    if (!P2 && hitBC) {
      P2 = hitBC;
      hitBase = true;
    }

    // Outward normal of right face AC (pointing up-right)
    const acX = C.x - A.x;
    const acY = C.y - A.y;
    const acLen = Math.hypot(acX, acY);
    const n2Out = { x: acY / acLen, y: -acX / acLen };
    if (n2Out.x < 0) { n2Out.x = -n2Out.x; n2Out.y = -n2Out.y; }
    const n2In = { x: -n2Out.x, y: -n2Out.y };
    const n2OutAng = Math.atan2(n2Out.y, n2Out.x);
    const n2InAng = Math.atan2(n2In.y, n2In.x);

    let exitDir = null;
    if (P2 && !hitBase) {
      if (!res.isTIR) {
        // Refracted outward into air, bent downward away from n2Out by theta
        const exitAng = n2OutAng + res.theta * DEG;
        exitDir = { x: Math.cos(exitAng), y: Math.sin(exitAng) };
      } else {
        // Total Internal Reflection: reflect insideDir across n2In
        const dot = insideDir.x * n2In.x + insideDir.y * n2In.y;
        exitDir = {
          x: insideDir.x - 2 * dot * n2In.x,
          y: insideDir.y - 2 * dot * n2In.y,
        };
      }
    }

    return {
      res,
      P1,
      P2,
      hitBase,
      n1Out, n1In, n1OutAng, n1InAng,
      n2Out, n2In, n2OutAng, n2InAng,
      incFromAng, incDir,
      insideAng, insideDir,
      exitDir,
    };
  }

  function drawPrismBody(verts) {
    const { A, B, C } = verts;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(A.x, A.y);
    ctx.lineTo(B.x, B.y);
    ctx.lineTo(C.x, C.y);
    ctx.closePath();

    const grad = ctx.createLinearGradient(B.x, A.y, C.x, B.y);
    grad.addColorStop(0, 'rgba(186, 230, 253, 0.42)');
    grad.addColorStop(0.5, 'rgba(224, 242, 254, 0.68)');
    grad.addColorStop(1, 'rgba(125, 211, 252, 0.45)');
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.strokeStyle = '#0284c7';
    ctx.lineWidth = 2.4;
    ctx.lineJoin = 'round';
    ctx.stroke();

    // Apex angle φ arc at vertex A
    const angAB = Math.atan2(B.y - A.y, B.x - A.x);
    const angAC = Math.atan2(C.y - A.y, C.x - A.x);
    drawAngleArc(A.x, A.y, 34, angAC, angAB, '#0f172a', 'φ');

    ctx.restore();
  }

  function drawSourceHandle(x, y) {
    const active = state.hoverTarget === 'source' || state.dragMode === 'source';
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, active ? 10 : 8, 0, Math.PI * 2);
    ctx.fillStyle = state.dragMode === 'source' ? '#1d4ed8' : '#0d4b60';
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.2;
    ctx.stroke();

    ctx.font = '600 11px Inter, sans-serif';
    ctx.fillStyle = '#475569';
    ctx.textAlign = 'center';
    ctx.fillText('Ángulo α', x, y + 20);
    ctx.restore();
  }

  function drawEntryHandle(x, y) {
    const active = state.hoverTarget === 'entry' || state.dragMode === 'entry';
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, active ? 8.5 : 6.5, 0, Math.PI * 2);
    ctx.fillStyle = state.dragMode === 'entry' ? '#2563eb' : '#0284c7';
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
  }

  // --- Main Render ---
  function render() {
    const verts = getPrismVertices();
    const resR = traceRay(state.n);
    const resV = traceRay(Math.max(state.n + 0.01, state.nV));
    updateUI(resR, resV);

    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);

    drawPrismBody(verts);

    const gMain = computeRayGeometry(verts, state.n);
    entryPt = { x: gMain.P1.x, y: gMain.P1.y };
    const rayLen = Math.min(200, width * 0.25);
    sourcePt = {
      x: gMain.P1.x + Math.cos(gMain.incFromAng) * rayLen,
      y: gMain.P1.y + Math.sin(gMain.incFromAng) * rayLen,
    };

    // Draw Normal 1 at entry face
    drawNormalLine(gMain.P1.x, gMain.P1.y, gMain.n1Out.x, gMain.n1Out.y, 68, false);

    // Draw Incident Ray
    ctx.save();
    ctx.strokeStyle = state.mode === 'dispersion' ? '#334155' : '#b91c1c';
    ctx.lineWidth = state.mode === 'dispersion' ? 3.2 : 2.3;
    ctx.beginPath();
    ctx.moveTo(sourcePt.x, sourcePt.y);
    ctx.lineTo(gMain.P1.x, gMain.P1.y);
    ctx.stroke();
    const midIncX = (sourcePt.x + gMain.P1.x) / 2;
    const midIncY = (sourcePt.y + gMain.P1.y) / 2;
    drawSmallArrow(midIncX, midIncY, Math.atan2(gMain.incDir.y, gMain.incDir.x), ctx.strokeStyle);
    ctx.restore();

    if (state.mode === 'mono') {
      // --- MONOCHROMATIC MODE (with all 6 distinct angle symbols α, β, γ, θ, φ, δ) ---
      const col = '#b91c1c';

      // Angle α arc (between incident ray and outward normal n1Out)
      drawAngleArc(gMain.P1.x, gMain.P1.y, 40, gMain.n1OutAng, gMain.incFromAng, '#1d4ed8', 'α');

      // Angle β arc (between inside ray and inward normal n1In)
      drawAngleArc(gMain.P1.x, gMain.P1.y, 34, gMain.n1InAng, gMain.insideAng, '#059669', 'β');

      if (gMain.P2) {
        // Inside segment P1 -> P2
        ctx.save();
        ctx.strokeStyle = col;
        ctx.lineWidth = 2.3;
        ctx.beginPath();
        ctx.moveTo(gMain.P1.x, gMain.P1.y);
        ctx.lineTo(gMain.P2.x, gMain.P2.y);
        ctx.stroke();
        drawSmallArrow(
          (gMain.P1.x + gMain.P2.x) / 2,
          (gMain.P1.y + gMain.P2.y) / 2,
          gMain.insideAng,
          col
        );
        ctx.restore();

        if (!gMain.hitBase && gMain.exitDir) {
          // Draw Normal 2 at exit face (crimson if TIR!)
          drawNormalLine(gMain.P2.x, gMain.P2.y, gMain.n2Out.x, gMain.n2Out.y, 68, resR.isTIR);

          // Angle γ arc (between inward normal n2In and incoming inside ray reversed)
          const revInsideAng = Math.atan2(-gMain.insideDir.y, -gMain.insideDir.x);
          drawAngleArc(gMain.P2.x, gMain.P2.y, 34, gMain.n2InAng, revInsideAng, '#9333ea', 'γ');

          // Exit or reflected ray
          const exitAng = Math.atan2(gMain.exitDir.y, gMain.exitDir.x);
          const exitEnd = {
            x: gMain.P2.x + gMain.exitDir.x * 550,
            y: gMain.P2.y + gMain.exitDir.y * 550,
          };

          ctx.save();
          ctx.strokeStyle = resR.isTIR ? '#dc2626' : col;
          ctx.lineWidth = 2.3;
          ctx.beginPath();
          ctx.moveTo(gMain.P2.x, gMain.P2.y);
          ctx.lineTo(exitEnd.x, exitEnd.y);
          ctx.stroke();
          drawSmallArrow(
            gMain.P2.x + gMain.exitDir.x * 95,
            gMain.P2.y + gMain.exitDir.y * 95,
            exitAng,
            ctx.strokeStyle
          );
          ctx.restore();

          // Angle θ arc
          if (!resR.isTIR) {
            drawAngleArc(gMain.P2.x, gMain.P2.y, 40, gMain.n2OutAng, exitAng, '#d97706', 'θ');

            // Dashed extensions to visualize total deviation angle δ
            const incExtEnd = {
              x: gMain.P1.x + gMain.incDir.x * 420,
              y: gMain.P1.y + gMain.incDir.y * 420,
            };
            const devPt = intersectRaySegment(
              gMain.P1.x, gMain.P1.y, gMain.incDir.x, gMain.incDir.y,
              gMain.P2.x - gMain.exitDir.x * 420, gMain.P2.y - gMain.exitDir.y * 420,
              gMain.P2.x, gMain.P2.y
            );
            if (devPt && devPt.x > 20 && devPt.x < width - 20 && devPt.y > 20 && devPt.y < height - 20) {
              ctx.save();
              ctx.strokeStyle = '#94a3b8';
              ctx.lineWidth = 1.2;
              ctx.setLineDash([4, 4]);
              ctx.beginPath();
              ctx.moveTo(gMain.P1.x, gMain.P1.y);
              ctx.lineTo(devPt.x + gMain.incDir.x * 65, devPt.y + gMain.incDir.y * 65);
              ctx.moveTo(gMain.P2.x, gMain.P2.y);
              ctx.lineTo(devPt.x, devPt.y);
              ctx.stroke();
              ctx.restore();

              const incFwdAng = Math.atan2(gMain.incDir.y, gMain.incDir.x);
              drawAngleArc(devPt.x, devPt.y, 28, incFwdAng, exitAng, '#0f172a', 'δ');
            }
          } else {
            drawAngleArc(gMain.P2.x, gMain.P2.y, 40, gMain.n2InAng, exitAng, '#dc2626', 'θ');
          }
        }
      }
    } else {
      // --- DISPERSION MODE (Smooth Continuous Rainbow Fan like Vascak) ---
      drawAngleArc(gMain.P1.x, gMain.P1.y, 40, gMain.n1OutAng, gMain.incFromAng, '#1d4ed8', 'α');

      const nMin = state.n;
      const nMax = Math.max(state.n + 0.01, state.nV);
      const STEPS = 54;
      const rays = [];

      for (let k = 0; k <= STEPS; k++) {
        const t = k / STEPS;
        const nBand = nMin + (nMax - nMin) * t;
        const g = computeRayGeometry(verts, nBand);
        // Smooth spectral hue: 0° (red) -> 60° (yellow) -> 125° (green) -> 185° (cyan) -> 240° (blue) -> 295° (magenta/violet)
        const hue = t * 295;
        rays.push({ g, color: `hsl(${hue.toFixed(1)}, 100%, 50%)` });
      }

      // Draw filled spectral wedges between consecutive wavelengths (continuous rainbow beam!)
      for (let k = 0; k < STEPS; k++) {
        const a = rays[k];
        const b = rays[k + 1];
        if (!a.g.P2 || !b.g.P2) continue;

        ctx.save();
        ctx.fillStyle = a.color;
        ctx.strokeStyle = a.color;
        ctx.lineWidth = 1.2;

        // Inside prism wedge (P1 -> P2_a -> P2_b)
        ctx.beginPath();
        ctx.moveTo(a.g.P1.x, a.g.P1.y);
        ctx.lineTo(a.g.P2.x, a.g.P2.y);
        ctx.lineTo(b.g.P2.x, b.g.P2.y);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Exiting rainbow fan wedge (if both emerge or both reflect on same side)
        if (!a.g.hitBase && !b.g.hitBase && a.g.exitDir && b.g.exitDir && a.g.res.isTIR === b.g.res.isTIR) {
          const dist = 800;
          const eaX = a.g.P2.x + a.g.exitDir.x * dist;
          const eaY = a.g.P2.y + a.g.exitDir.y * dist;
          const ebX = b.g.P2.x + b.g.exitDir.x * dist;
          const ebY = b.g.P2.y + b.g.exitDir.y * dist;

          ctx.beginPath();
          ctx.moveTo(a.g.P2.x, a.g.P2.y);
          ctx.lineTo(eaX, eaY);
          ctx.lineTo(ebX, ebY);
          ctx.lineTo(b.g.P2.x, b.g.P2.y);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        }
        ctx.restore();
      }

      // Draw crisp directional colored rays + arrowheads for the 7 main rainbow bands exiting the prism
      const arrowBands = [
        { idx: 0, color: '#dc2626' },          // rojo
        { idx: 9, color: '#ea580c' },          // naranja
        { idx: 18, color: '#ca8a04' },         // amarillo
        { idx: 27, color: '#16a34a' },         // verde
        { idx: 36, color: '#0891b2' },         // cian
        { idx: 45, color: '#2563eb' },         // azul
        { idx: STEPS, color: '#9333ea' },      // violeta
      ];

      arrowBands.forEach((b, i) => {
        const g = rays[b.idx].g;
        if (!g.P2 || g.hitBase || !g.exitDir) return;
        const exitAng = Math.atan2(g.exitDir.y, g.exitDir.x);
        const arrowDist = 115 + (i % 2) * 32;
        const ax = g.P2.x + g.exitDir.x * arrowDist;
        const ay = g.P2.y + g.exitDir.y * arrowDist;

        ctx.save();
        ctx.strokeStyle = b.color;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(g.P2.x, g.P2.y);
        ctx.lineTo(g.P2.x + g.exitDir.x * 750, g.P2.y + g.exitDir.y * 750);
        ctx.stroke();
        ctx.restore();

        drawSmallArrow(ax, ay, exitAng, b.color);
      });

      // Draw Normal 2 on exit face (red dashed if TIR) and crisp angle labels (β, γ, θ, δ)
      const gRed = rays[0].g;
      const gVio = rays[STEPS].g;
      if (gRed.P2 && !gRed.hitBase) {
        drawNormalLine(gRed.P2.x, gRed.P2.y, gRed.n2Out.x, gRed.n2Out.y, 68, gRed.res.isTIR);
        drawAngleArc(gRed.P1.x, gRed.P1.y, 34, gRed.n1InAng, gRed.insideAng, '#dc2626', 'β');
        const revRed = Math.atan2(-gRed.insideDir.y, -gRed.insideDir.x);
        drawAngleArc(gRed.P2.x, gRed.P2.y, 34, gRed.n2InAng, revRed, '#dc2626', 'γ');
        if (gRed.exitDir && !gRed.res.isTIR) {
          const redExitAng = Math.atan2(gRed.exitDir.y, gRed.exitDir.x);
          drawAngleArc(gRed.P2.x, gRed.P2.y, 40, gRed.n2OutAng, redExitAng, '#dc2626', 'θ');

          // Show δ (deviation angle) for red ray
          const devPt = intersectRaySegment(
            gRed.P1.x, gRed.P1.y, gRed.incDir.x, gRed.incDir.y,
            gRed.P2.x - gRed.exitDir.x * 420, gRed.P2.y - gRed.exitDir.y * 420,
            gRed.P2.x, gRed.P2.y
          );
          if (devPt && devPt.x > 20 && devPt.x < width - 20 && devPt.y > 20 && devPt.y < height - 20) {
            ctx.save();
            ctx.strokeStyle = '#94a3b8';
            ctx.lineWidth = 1.2;
            ctx.setLineDash([4, 4]);
            ctx.beginPath();
            ctx.moveTo(gRed.P1.x, gRed.P1.y);
            ctx.lineTo(devPt.x + gRed.incDir.x * 55, devPt.y + gRed.incDir.y * 55);
            ctx.moveTo(gRed.P2.x, gRed.P2.y);
            ctx.lineTo(devPt.x, devPt.y);
            ctx.stroke();
            ctx.restore();
            drawAngleArc(devPt.x, devPt.y, 26, Math.atan2(gRed.incDir.y, gRed.incDir.x), redExitAng, '#0f172a', 'δ');
          }
        }
      }
      if (gVio.P2 && !gVio.hitBase && gVio.exitDir && !gVio.res.isTIR) {
        drawAngleArc(gVio.P2.x, gVio.P2.y, 58, gVio.n2OutAng, Math.atan2(gVio.exitDir.y, gVio.exitDir.x), '#9333ea', '');
      }
    }

    drawEntryHandle(entryPt.x, entryPt.y);
    drawSourceHandle(sourcePt.x, sourcePt.y);
  }

  // --- Pointer Interaction (Drag Entry Point P1 along prism face OR Source Handle to rotate α) ---
  function getPointerPos(e) {
    const rect = canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  function hitTest(px, py) {
    if (Math.hypot(px - entryPt.x, py - entryPt.y) < 24) return 'entry';
    if (Math.hypot(px - sourcePt.x, py - sourcePt.y) < 30) return 'source';
    return null;
  }

  function updateEntryFromPointer(px, py) {
    const { A, B } = getPrismVertices();
    const abX = B.x - A.x;
    const abY = B.y - A.y;
    const abLenSq = abX * abX + abY * abY || 1;
    let frac = ((px - A.x) * abX + (py - A.y) * abY) / abLenSq;
    state.hitFrac = Math.max(0.16, Math.min(0.84, frac));
    render();
  }

  function updateAlphaFromPointer(px, py) {
    const verts = getPrismVertices();
    const g = computeRayGeometry(verts, state.n);
    const ang = Math.atan2(py - g.P1.y, px - g.P1.x);
    let diff = g.n1OutAng - ang;
    while (diff > Math.PI) diff -= 2 * Math.PI;
    while (diff < -Math.PI) diff += 2 * Math.PI;
    let newAlpha = diff * RAD;
    newAlpha = Math.max(-20, Math.min(85, Math.round(newAlpha * 2) / 2));
    state.alpha = newAlpha;
    render();
  }

  canvas.addEventListener('pointerdown', (e) => {
    const { x, y } = getPointerPos(e);
    const hit = hitTest(x, y);
    if (hit === 'entry') {
      state.dragMode = 'entry';
      canvas.style.cursor = 'ns-resize';
      canvas.setPointerCapture(e.pointerId);
      updateEntryFromPointer(x, y);
    } else if (hit === 'source' || x < width * 0.42) {
      state.dragMode = 'source';
      canvas.style.cursor = 'grabbing';
      canvas.setPointerCapture(e.pointerId);
      updateAlphaFromPointer(x, y);
    }
  });

  canvas.addEventListener('pointermove', (e) => {
    const { x, y } = getPointerPos(e);
    if (state.dragMode === 'entry') {
      updateEntryFromPointer(x, y);
      return;
    }
    if (state.dragMode === 'source') {
      updateAlphaFromPointer(x, y);
      return;
    }
    const hit = hitTest(x, y);
    if (hit !== state.hoverTarget) {
      state.hoverTarget = hit;
      canvas.style.cursor = hit === 'entry' ? 'ns-resize' : hit === 'source' ? 'grab' : 'default';
      render();
    }
  });

  function stopDrag() {
    if (state.dragMode) {
      state.dragMode = null;
      canvas.style.cursor =
        state.hoverTarget === 'entry' ? 'ns-resize' :
        state.hoverTarget === 'source' ? 'grab' : 'default';
      render();
    }
  }
  canvas.addEventListener('pointerup', stopDrag);
  canvas.addEventListener('pointercancel', stopDrag);

  // --- Mode Toggle ---
  function setMode(mode) {
    state.mode = mode;
    btnModeMono.classList.toggle('active', mode === 'mono');
    btnModeDisp.classList.toggle('active', mode === 'dispersion');
    render();
  }
  btnModeMono.addEventListener('click', () => setMode('mono'));
  btnModeDisp.addEventListener('click', () => setMode('dispersion'));

  // --- Editable Inputs & Sliders ---
  function bindEdit(el, handler) {
    const apply = () => {
      const val = parseFloat(el.value);
      if (Number.isFinite(val)) handler(val);
      render();
    };
    el.addEventListener('change', apply);
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); el.blur(); }
    });
  }

  bindEdit(inputAlpha, (v) => { state.alpha = Math.max(-20, Math.min(85, v)); });
  bindEdit(inputPhi, (v) => { state.phi = Math.max(20, Math.min(80, v)); });
  bindEdit(inputN, (v) => { state.n = Math.max(1.05, Math.min(2.5, v)); });
  bindEdit(inputNV, (v) => { state.nV = Math.max(state.n + 0.01, Math.min(2.6, v)); });

  sliderAlpha.addEventListener('input', () => { state.alpha = parseFloat(sliderAlpha.value); render(); });
  sliderPhi.addEventListener('input', () => { state.phi = parseFloat(sliderPhi.value); render(); });
  sliderN.addEventListener('input', () => { state.n = parseFloat(sliderN.value); render(); });

  btnReset.addEventListener('click', () => {
    state.alpha = DEFAULTS.alpha;
    state.phi = DEFAULTS.phi;
    state.n = DEFAULTS.n;
    state.nV = DEFAULTS.nV;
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
