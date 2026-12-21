window.WARMA_CHARTS = (function () {
  function setupCanvas(canvas, cssWidth, cssHeight) {
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const w = cssWidth || canvas.clientWidth || 300;
    const h = cssHeight || canvas.clientHeight || 180;
    const pw = Math.round(w * dpr);
    const ph = Math.round(h * dpr);
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw;
      canvas.height = ph;
      canvas.style.width = w + 'px';
      canvas.style.height = h + 'px';
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    return { ctx, w, h, dpr };
  }

  function hexToRgba(hex, alpha) {
    const clean = (hex || '#E85D56').replace('#', '');
    const num = parseInt(clean.length === 3 ? clean.split('').map(c => c + c).join('') : clean, 16);
    const r = (num >> 16) & 255;
    const g = (num >> 8) & 255;
    const b = num & 255;
    return `rgba(${r},${g},${b},${alpha})`;
  }

  function drawBudgetRing(canvas, spent, budget, opts) {
    if (!canvas) return;
    const size = (opts && opts.size) || 68;
    const { ctx, w, h } = setupCanvas(canvas, size, size);
    const cx = w / 2;
    const cy = h / 2;
    const r = (size / 2) - 7;
    const ratio = budget > 0 ? Math.max(0, spent / budget) : 0;
    const clamped = Math.min(ratio, 1);

    ctx.lineWidth = 7.5;
    ctx.lineCap = 'round';

    // Track
    ctx.beginPath();
    ctx.strokeStyle = (opts && opts.trackColor) || 'rgba(150,140,140,0.16)';
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();

    // Progress
    let ringColor = (opts && opts.primary) || '#E85D56';
    if (ratio >= 1) ringColor = '#E53935';
    else if (ratio >= 0.8) ringColor = '#FB8C00';

    if (clamped > 0.005) {
      ctx.beginPath();
      ctx.strokeStyle = ringColor;
      ctx.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * clamped);
      ctx.stroke();
    }

    ctx.fillStyle = (opts && opts.textColor) || '#2B211F';
    ctx.font = '700 12px -apple-system, "PingFang SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const pctTxt = budget > 0 ? Math.round(ratio * 100) + '%' : '--';
    ctx.fillText(pctTxt, cx, cy);
  }

  function drawMiniSparkline(canvas, values, opts) {
    if (!canvas) return;
    const w0 = canvas.parentElement ? canvas.parentElement.clientWidth - 4 : 140;
    const { ctx, w, h } = setupCanvas(canvas, Math.max(110, w0), 58);
    const primary = (opts && opts.primary) || '#E85D56';
    const arr = (values && values.length) ? values : [0, 0, 0, 0, 0, 0, 0];
    const maxV = Math.max(...arr, 10);
    const padX = 6;
    const padY = 8;
    const plotW = w - padX * 2;
    const plotH = h - padY * 2;

    const pts = arr.map((v, i) => ({
      x: padX + (arr.length > 1 ? (i / (arr.length - 1)) * plotW : plotW / 2),
      y: padY + plotH - (v / maxV) * plotH
    }));

    // Smooth area
    ctx.beginPath();
    ctx.moveTo(pts[0].x, h - 4);
    ctx.lineTo(pts[0].x, pts[0].y);
    for (let i = 0; i < pts.length - 1; i++) {
      const xc = (pts[i].x + pts[i + 1].x) / 2;
      const yc = (pts[i].y + pts[i + 1].y) / 2;
      ctx.quadraticCurveTo(pts[i].x, pts[i].y, xc, yc);
    }
    ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].y);
    ctx.lineTo(pts[pts.length - 1].x, h - 4);
    ctx.closePath();
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, hexToRgba(primary, 0.32));
    grad.addColorStop(1, hexToRgba(primary, 0.01));
    ctx.fillStyle = grad;
    ctx.fill();

    // Smooth stroke
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 0; i < pts.length - 1; i++) {
      const xc = (pts[i].x + pts[i + 1].x) / 2;
      const yc = (pts[i].y + pts[i + 1].y) / 2;
      ctx.quadraticCurveTo(pts[i].x, pts[i].y, xc, yc);
    }
    ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].y);
    ctx.strokeStyle = primary;
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.stroke();

    // End dot
    const last = pts[pts.length - 1];
    ctx.beginPath();
    ctx.fillStyle = '#fff';
    ctx.arc(last.x, last.y, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.strokeStyle = primary;
    ctx.lineWidth = 2.2;
    ctx.arc(last.x, last.y, 3.5, 0, Math.PI * 2);
    ctx.stroke();
  }

  function drawCategoryDonut(canvas, slices, selectedIdx, opts) {
    if (!canvas) return;
    const parentW = canvas.parentElement ? canvas.parentElement.clientWidth - 8 : 320;
    const { ctx, w, h } = setupCanvas(canvas, Math.max(270, parentW), 240);
    const cx = w / 2;
    const cy = h / 2 + 2;
    const outerR = Math.min(w, h) * 0.285;
    const innerR = outerR * 0.61;
    const textColor = (opts && opts.textColor) || '#2B211F';
    const secColor = (opts && opts.secColor) || '#7A6A66';
    const cardBg = (opts && opts.cardBg) || '#FFFFFF';

    if (!slices || slices.length === 0) {
      ctx.beginPath();
      ctx.strokeStyle = 'rgba(150,140,140,0.18)';
      ctx.lineWidth = outerR - innerR;
      ctx.arc(cx, cy, (outerR + innerR) / 2, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = secColor;
      ctx.font = '600 13px -apple-system, "PingFang SC", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('暂无该时段账单数据', cx, cy);
      canvas.__donutGeometry = null;
      return;
    }

    const total = slices.reduce((s, x) => s + x.amount, 0) || 1;
    let angle = -Math.PI / 2;
    const segs = [];

    slices.forEach((sl, idx) => {
      const sweep = (sl.amount / total) * Math.PI * 2;
      const mid = angle + sweep / 2;
      const isSel = selectedIdx === idx;
      const offset = isSel ? 6 : 0;
      const ox = cx + Math.cos(mid) * offset;
      const oy = cy + Math.sin(mid) * offset;

      ctx.beginPath();
      ctx.arc(ox, oy, outerR + (isSel ? 3 : 0), angle, angle + sweep);
      ctx.arc(ox, oy, innerR, angle + sweep, angle, true);
      ctx.closePath();
      ctx.fillStyle = sl.color || '#E85D56';
      ctx.fill();

      if (slices.length > 1) {
        ctx.strokeStyle = cardBg;
        ctx.lineWidth = 2;
        ctx.stroke();
      }

      segs.push({ idx, start: angle, end: angle + sweep, mid, slice: sl });
      angle += sweep;
    });

    // Draw leader lines for top 6 slices >= 3.5%
    const labelCandidates = segs.filter(s => (s.slice.amount / total) >= 0.035).slice(0, 6);
    const usedLeftY = [];
    const usedRightY = [];

    labelCandidates.forEach(seg => {
      const cos = Math.cos(seg.mid);
      const sin = Math.sin(seg.mid);
      const isRight = cos >= 0;
      const p1x = cx + cos * (outerR + 3);
      const p1y = cy + sin * (outerR + 3);
      const p2x = cx + cos * (outerR + 16);
      let p2y = cy + sin * (outerR + 16);

      const bucket = isRight ? usedRightY : usedLeftY;
      for (let k = 0; k < bucket.length; k++) {
        if (Math.abs(p2y - bucket[k]) < 18) {
          p2y = p2y >= bucket[k] ? bucket[k] + 18 : bucket[k] - 18;
        }
      }
      p2y = Math.max(16, Math.min(h - 16, p2y));
      bucket.push(p2y);

      const p3x = isRight ? Math.min(w - 68, p2x + 14) : Math.max(68, p2x - 14);

      ctx.beginPath();
      ctx.moveTo(p1x, p1y);
      ctx.lineTo(p2x, p2y);
      ctx.lineTo(p3x, p2y);
      ctx.strokeStyle = seg.slice.color || '#E85D56';
      ctx.lineWidth = 1.4;
      ctx.stroke();

      ctx.beginPath();
      ctx.fillStyle = seg.slice.color || '#E85D56';
      ctx.arc(p1x, p1y, 2.3, 0, Math.PI * 2);
      ctx.fill();

      const pct = ((seg.slice.amount / total) * 100).toFixed(0) + '%';
      const txt = `${seg.slice.name} ${pct}`;
      ctx.fillStyle = textColor;
      ctx.font = '600 11px -apple-system, "PingFang SC", sans-serif';
      ctx.textAlign = isRight ? 'left' : 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(txt, isRight ? p3x + 4 : p3x - 4, p2y);
    });

    // Center summary
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (selectedIdx != null && slices[selectedIdx]) {
      const sel = slices[selectedIdx];
      ctx.fillStyle = secColor;
      ctx.font = '600 11.5px -apple-system, "PingFang SC", sans-serif';
      ctx.fillText(`${sel.icon || ''} ${sel.name}`, cx, cy - 10);
      ctx.fillStyle = textColor;
      ctx.font = '800 14.5px -apple-system, "PingFang SC", sans-serif';
      ctx.fillText('¥' + sel.amount.toFixed(2), cx, cy + 9);
    } else {
      ctx.fillStyle = secColor;
      ctx.font = '600 11px -apple-system, "PingFang SC", sans-serif';
      ctx.fillText((opts && opts.centerLabel) || '总计', cx, cy - 10);
      ctx.fillStyle = textColor;
      ctx.font = '800 14.5px -apple-system, "PingFang SC", sans-serif';
      ctx.fillText('¥' + total.toFixed(2), cx, cy + 9);
    }

    canvas.__donutGeometry = { cx, cy, innerR, outerR: outerR + 10, segs };
  }

  function hitTestCategoryDonut(canvas, clientX, clientY) {
    const g = canvas && canvas.__donutGeometry;
    if (!g) return null;
    const rect = canvas.getBoundingClientRect();
    const x = clientX - rect.left - g.cx;
    const y = clientY - rect.top - g.cy;
    const dist = Math.sqrt(x * x + y * y);
    if (dist < g.innerR * 0.6 || dist > g.outerR + 12) return -1;
    let ang = Math.atan2(y, x);
    if (ang < -Math.PI / 2) ang += Math.PI * 2;
    for (let i = 0; i < g.segs.length; i++) {
      if (ang >= g.segs[i].start && ang <= g.segs[i].end) {
        return g.segs[i].idx;
      }
    }
    return -1;
  }

  function renderTrendScrubberOverlay(canvas, lineX, activeIdx) {
    const m = canvas && canvas.__trendMeta;
    const base = canvas && canvas.__trendBaseCanvas;
    if (!m || !base) return;
    const ctx = canvas.getContext('2d');
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(base, 0, 0);
    ctx.restore();
    ctx.setTransform(m.dpr, 0, 0, m.dpr, 0, 0);

    if (activeIdx == null || activeIdx < 0 || activeIdx >= m.n) return;
    const pointX = m.mode === 'bar'
      ? (m.padL + ((activeIdx + 0.5) / m.n) * m.plotW)
      : (m.padL + (m.n > 1 ? (activeIdx / (m.n - 1)) * m.plotW : m.plotW / 2));
    const ax = (typeof lineX === 'number' && !isNaN(lineX))
      ? Math.max(m.padL, Math.min(m.padL + m.plotW, lineX))
      : pointX;

    // Smooth vertical dashed cursor line
    ctx.save();
    ctx.beginPath();
    ctx.setLineDash([3.5, 3.5]);
    ctx.strokeStyle = m.secColor;
    ctx.lineWidth = 1.15;
    ctx.moveTo(ax, m.padT);
    ctx.lineTo(ax, m.padT + m.plotH);
    ctx.stroke();
    ctx.restore();

    // Highlight active data points on curves
    const expVal = m.expSeries[activeIdx] || 0;
    const incVal = m.incSeries[activeIdx] || 0;
    const ey = m.padT + m.plotH - (Math.max(0, expVal) / m.maxVal) * m.plotH;
    const iy = m.padT + m.plotH - (Math.max(0, incVal) / m.maxVal) * m.plotH;

    if (m.mode !== 'bar') {
      // Income highlight dot
      if (incVal > 0) {
        ctx.beginPath();
        ctx.fillStyle = hexToRgba(m.incomeColor, 0.22);
        ctx.arc(pointX, iy, 6.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.fillStyle = '#FFFFFF';
        ctx.arc(pointX, iy, 3.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.strokeStyle = m.incomeColor;
        ctx.lineWidth = 2;
        ctx.arc(pointX, iy, 3.4, 0, Math.PI * 2);
        ctx.stroke();
      }
      // Expense highlight dot
      ctx.beginPath();
      ctx.fillStyle = hexToRgba(m.primary, 0.24);
      ctx.arc(pointX, ey, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.fillStyle = '#FFFFFF';
      ctx.arc(pointX, ey, 3.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.strokeStyle = m.primary;
      ctx.lineWidth = 2.2;
      ctx.arc(pointX, ey, 3.6, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      const slotW = m.plotW / m.n;
      ctx.fillStyle = hexToRgba(m.primary, 0.08);
      roundRectFill(ctx, pointX - slotW * 0.46, m.padT, slotW * 0.92, m.plotH, 4);
    }

    // Floating Tooltip Pill following finger smoothly
    const tipTxt = `${m.labels[activeIdx]}  支¥${expVal.toFixed(1)}  收¥${incVal.toFixed(1)}`;
    ctx.font = '600 11px -apple-system, "PingFang SC", sans-serif';
    const tw = ctx.measureText(tipTxt).width + 16;
    const tx = Math.max(m.padL, Math.min(m.w - m.padR - tw, ax - tw / 2));
    ctx.fillStyle = m.textColor;
    roundRectFill(ctx, tx, 3, tw, 20, 10);
    ctx.fillStyle = m.tooltipText;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(tipTxt, tx + 8, 13);
  }

  function drawTrendChart(canvas, labels, expSeries, incSeries, mode, activeIdx, opts) {
    if (!canvas) return;
    const parentW = canvas.parentElement ? canvas.parentElement.clientWidth - 8 : 320;
    const { w, h, dpr } = setupCanvas(canvas, Math.max(270, parentW), 215);
    const primary = (opts && opts.primary) || '#E85D56';
    const incomeColor = '#109173';
    const textColor = (opts && opts.textColor) || '#2B211F';
    const secColor = (opts && opts.secColor) || '#7A6A66';
    const gridColor = (opts && opts.gridColor) || 'rgba(140,130,130,0.14)';
    const tooltipText = (opts && opts.tooltipText) || '#FFFFFF';

    if (!canvas.__trendBaseCanvas) {
      canvas.__trendBaseCanvas = document.createElement('canvas');
    }
    const baseCanvas = canvas.__trendBaseCanvas;
    if (baseCanvas.width !== canvas.width || baseCanvas.height !== canvas.height) {
      baseCanvas.width = canvas.width;
      baseCanvas.height = canvas.height;
    }
    const bctx = baseCanvas.getContext('2d');
    bctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    bctx.clearRect(0, 0, w, h);

    const padL = 42;
    const padR = 14;
    const padT = 26;
    const padB = 28;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;

    const n = labels.length || 1;
    const maxVal = Math.max(...expSeries, ...incSeries, 50) * 1.15;

    // Horizontal grid lines & Y labels
    bctx.font = '500 10px -apple-system, "PingFang SC", sans-serif';
    bctx.textAlign = 'right';
    bctx.textBaseline = 'middle';
    for (let i = 0; i <= 3; i++) {
      const ratio = i / 3;
      const y = padT + plotH - ratio * plotH;
      bctx.beginPath();
      bctx.strokeStyle = gridColor;
      bctx.lineWidth = 1;
      bctx.moveTo(padL, y);
      bctx.lineTo(w - padR, y);
      bctx.stroke();

      const v = maxVal * ratio;
      const lbl = v >= 10000 ? (v / 1000).toFixed(0) + 'k' : (v >= 1000 ? (v / 1000).toFixed(1) + 'k' : Math.round(v).toString());
      bctx.fillStyle = secColor;
      bctx.fillText(lbl, padL - 6, y);
    }

    const xAt = (i) => padL + (n > 1 ? (i / (n - 1)) * plotW : plotW / 2);
    const barCenterAt = (i) => padL + ((i + 0.5) / n) * plotW;
    const yAt = (v) => padT + plotH - (Math.max(0, v) / maxVal) * plotH;

    // Average expense dashed line
    const nonZeroExp = expSeries.reduce((a, b) => a + b, 0) / Math.max(1, n);
    if (nonZeroExp > 0) {
      const ay = yAt(nonZeroExp);
      bctx.save();
      bctx.setLineDash([4, 4]);
      bctx.beginPath();
      bctx.strokeStyle = hexToRgba(primary, 0.42);
      bctx.lineWidth = 1.1;
      bctx.moveTo(padL, ay);
      bctx.lineTo(w - padR, ay);
      bctx.stroke();
      bctx.restore();
    }

    if (mode === 'bar') {
      const slotW = plotW / n;
      const barW = Math.max(3, Math.min(13, slotW * 0.34));
      for (let i = 0; i < n; i++) {
        const cx = barCenterAt(i);
        const eh = (expSeries[i] / maxVal) * plotH;
        const ih = (incSeries[i] / maxVal) * plotH;
        if (eh > 0.5) {
          bctx.fillStyle = primary;
          roundRectFill(bctx, cx - barW - 1, padT + plotH - eh, barW, eh, 3);
        }
        if (ih > 0.5) {
          bctx.fillStyle = incomeColor;
          roundRectFill(bctx, cx + 1, padT + plotH - ih, barW, ih, 3);
        }
      }
    } else {
      drawSmoothSeries(bctx, n, xAt, yAt, incSeries, incomeColor, padT + plotH, 0.14);
      drawSmoothSeries(bctx, n, xAt, yAt, expSeries, primary, padT + plotH, 0.24);
    }

    // X-axis labels
    const step = Math.max(1, Math.ceil(n / 7));
    bctx.fillStyle = secColor;
    bctx.font = '500 10px -apple-system, "PingFang SC", sans-serif';
    bctx.textAlign = 'center';
    bctx.textBaseline = 'top';
    for (let i = 0; i < n; i += step) {
      const lx = mode === 'bar' ? barCenterAt(i) : xAt(i);
      bctx.fillText(labels[i], lx, padT + plotH + 7);
    }

    canvas.__trendGeometry = { padL, plotW, n, mode };
    canvas.__trendMeta = {
      w, h, dpr, padL, padR, padT, padB, plotW, plotH, n, mode,
      labels, expSeries, incSeries, maxVal,
      primary, incomeColor, textColor, secColor, tooltipText
    };

    renderTrendScrubberOverlay(canvas, null, activeIdx);
  }

  function drawSmoothSeries(ctx, n, xAt, yAt, series, color, baseLineY, fillAlpha) {
    const pts = [];
    for (let i = 0; i < n; i++) {
      pts.push({ x: xAt(i), y: yAt(series[i] || 0) });
    }
    if (!pts.length) return;

    ctx.beginPath();
    ctx.moveTo(pts[0].x, baseLineY);
    ctx.lineTo(pts[0].x, pts[0].y);
    for (let i = 0; i < pts.length - 1; i++) {
      const xc = (pts[i].x + pts[i + 1].x) / 2;
      const yc = (pts[i].y + pts[i + 1].y) / 2;
      ctx.quadraticCurveTo(pts[i].x, pts[i].y, xc, yc);
    }
    ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].y);
    ctx.lineTo(pts[pts.length - 1].x, baseLineY);
    ctx.closePath();
    const grad = ctx.createLinearGradient(0, 20, 0, baseLineY);
    grad.addColorStop(0, hexToRgba(color, fillAlpha));
    grad.addColorStop(1, hexToRgba(color, 0.0));
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 0; i < pts.length - 1; i++) {
      const xc = (pts[i].x + pts[i + 1].x) / 2;
      const yc = (pts[i].y + pts[i + 1].y) / 2;
      ctx.quadraticCurveTo(pts[i].x, pts[i].y, xc, yc);
    }
    ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].y);
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.3;
    ctx.lineCap = 'round';
    ctx.stroke();

    if (n <= 16) {
      pts.forEach((p, idx) => {
        if ((series[idx] || 0) > 0) {
          ctx.beginPath();
          ctx.fillStyle = '#fff';
          ctx.arc(p.x, p.y, 3, 0, Math.PI * 2);
          ctx.fill();
          ctx.beginPath();
          ctx.strokeStyle = color;
          ctx.lineWidth = 1.8;
          ctx.arc(p.x, p.y, 2.8, 0, Math.PI * 2);
          ctx.stroke();
        }
      });
    }
  }

  function roundRectFill(ctx, x, y, w, h, r) {
    const rad = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
    ctx.fill();
  }

  function hitTestTrendIndex(canvas, clientX) {
    const g = canvas && canvas.__trendGeometry;
    if (!g || g.n < 1) return null;
    const rect = canvas.getBoundingClientRect();
    const rel = (clientX - rect.left - g.padL) / Math.max(1, g.plotW);
    const idx = g.mode === 'bar'
      ? Math.floor(rel * g.n)
      : Math.round(rel * Math.max(1, g.n - 1));
    return Math.max(0, Math.min(g.n - 1, idx));
  }

  function scrubTrendChart(canvas, clientX, snapToPoint) {
    const g = canvas && canvas.__trendGeometry;
    if (!g || g.n < 1) return null;
    const rect = canvas.getBoundingClientRect();
    const localX = clientX - rect.left;
    const clampedX = Math.max(g.padL, Math.min(g.padL + g.plotW, localX));
    const rel = (clampedX - g.padL) / Math.max(1, g.plotW);
    const idx = Math.max(0, Math.min(g.n - 1, g.mode === 'bar'
      ? Math.floor(rel * g.n)
      : Math.round(rel * Math.max(1, g.n - 1))));
    renderTrendScrubberOverlay(canvas, snapToPoint ? null : clampedX, idx);
    return idx;
  }

  function drawSpendCurve(canvas, labels, values, opts) {
    if (!canvas) return;
    const parentW = canvas.parentElement ? canvas.parentElement.clientWidth - 28 : 320;
    const cssH = (opts && opts.height) || 112;
    const { ctx, w, h } = setupCanvas(canvas, Math.max(260, parentW), cssH);
    const primary = (opts && opts.primary) || '#E85D56';
    const textColor = (opts && opts.textColor) || '#7A6A66';
    const gridColor = (opts && opts.gridColor) || 'rgba(140,130,130,0.14)';
    const arr = (values && values.length) ? values : [0, 0, 0, 0, 0, 0, 0];
    const lbls = (labels && labels.length === arr.length) ? labels : arr.map((_, i) => String(i + 1));
    const maxV = Math.max(...arr, 1);
    const padL = 20;
    const padR = 22;
    const padT = 14;
    const padB = 22;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const n = arr.length;

    // Horizontal guide lines
    ctx.strokeStyle = gridColor;
    ctx.lineWidth = 1;
    for (let g = 0; g <= 2; g++) {
      const gy = padT + (g / 2) * plotH;
      ctx.beginPath();
      ctx.moveTo(padL, gy);
      ctx.lineTo(w - padR, gy);
      ctx.stroke();
    }

    const pts = arr.map((v, i) => ({
      x: n > 1 ? padL + (i / (n - 1)) * plotW : padL + plotW / 2,
      y: padT + plotH - (v / maxV) * plotH
    }));

    // Average dashed line
    const avg = arr.reduce((a, b) => a + b, 0) / Math.max(1, n);
    if (avg > 0) {
      const ay = padT + plotH - (avg / maxV) * plotH;
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = hexToRgba(primary, 0.45);
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(padL, ay);
      ctx.lineTo(w - padR, ay);
      ctx.stroke();
      ctx.restore();
    }

    // Area fill
    ctx.beginPath();
    ctx.moveTo(pts[0].x, padT + plotH);
    ctx.lineTo(pts[0].x, pts[0].y);
    for (let i = 0; i < n - 1; i++) {
      const xc = (pts[i].x + pts[i + 1].x) / 2;
      const yc = (pts[i].y + pts[i + 1].y) / 2;
      ctx.quadraticCurveTo(pts[i].x, pts[i].y, xc, yc);
    }
    ctx.lineTo(pts[n - 1].x, pts[n - 1].y);
    ctx.lineTo(pts[n - 1].x, padT + plotH);
    ctx.closePath();
    const grad = ctx.createLinearGradient(0, padT, 0, padT + plotH);
    grad.addColorStop(0, hexToRgba(primary, 0.28));
    grad.addColorStop(1, hexToRgba(primary, 0.01));
    ctx.fillStyle = grad;
    ctx.fill();

    // Line stroke
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 0; i < n - 1; i++) {
      const xc = (pts[i].x + pts[i + 1].x) / 2;
      const yc = (pts[i].y + pts[i + 1].y) / 2;
      ctx.quadraticCurveTo(pts[i].x, pts[i].y, xc, yc);
    }
    ctx.lineTo(pts[n - 1].x, pts[n - 1].y);
    ctx.strokeStyle = primary;
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke();

    // Points and X labels
    ctx.font = '600 10.5px -apple-system, "PingFang SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    const maxIdx = arr.indexOf(Math.max(...arr));
    pts.forEach((p, i) => {
      const hasValue = arr[i] > 0;
      if (hasValue) {
        ctx.beginPath();
        ctx.fillStyle = opts && opts.dotBg ? opts.dotBg : '#FFFFFF';
        ctx.arc(p.x, p.y, 3.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.strokeStyle = primary;
        ctx.lineWidth = 2;
        ctx.arc(p.x, p.y, 3.2, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.fillStyle = textColor;
      ctx.fillText(lbls[i], p.x, h - 16);
    });

    // Peak value label
    if (maxV > 0 && arr[maxIdx] > 0) {
      const lx = Math.min(w - 34, Math.max(34, pts[maxIdx].x));
      const ly = Math.max(9, pts[maxIdx].y - 13);
      ctx.fillStyle = textColor;
      ctx.font = '700 10px -apple-system, "PingFang SC", sans-serif';
      ctx.textBaseline = 'middle';
      ctx.fillText('¥' + (arr[maxIdx] >= 1000 ? arr[maxIdx].toFixed(0) : arr[maxIdx].toFixed(1)), lx, ly);
    }
  }

  return {
    drawBudgetRing,
    drawMiniSparkline,
    drawCategoryDonut,
    hitTestCategoryDonut,
    drawTrendChart,
    hitTestTrendIndex,
    scrubTrendChart,
    drawSpendCurve
  };
})();
