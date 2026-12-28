(function () {
  var REALTIME_POLL_MS = 120000;
  var HISTORY_POLL_MS = 900000;
  var SVG_NS = 'http://www.w3.org/2000/svg';

  var state = {
    range: '30d',
    liveRange: '30m',
    realtime: null,
    history: null,
    countdown: REALTIME_POLL_MS / 1000,
    lastCheckedAt: null,
    isCheckingRealtime: false,
    isDemo: false,
  };

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function svgEl(tag, attrs) {
    var node = document.createElementNS(SVG_NS, tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        node.setAttribute(k, String(attrs[k]));
      });
    }
    return node;
  }

  function clear(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  function formatNumber(n) {
    if (typeof n !== 'number' || !Number.isFinite(n)) return '--';
    return n.toLocaleString('en-US');
  }

  function formatTimestamp(iso) {
    if (!iso) return '--';
    var d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '--';
    return d.toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  }

  function resolveBaseUrl() {
    var main = document.getElementById('dashboard');
    var raw = main ? (main.getAttribute('data-base-url') || '').trim() : '';
    if (!raw || raw.indexOf('__IMPACT_DATA_BASE_URL__') !== -1) {
      return null;
    }
    return raw.replace(/\/+$/, '');
  }

  function isLocalTestingHost() {
    try {
      var host = window.location.hostname;
      return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]';
    } catch {
      return false;
    }
  }

  function isDemoForced() {
    try {
      return new URLSearchParams(window.location.search).get('demo') === '1';
    } catch {
      return false;
    }
  }

  function showError(msg) {
    var banner = document.getElementById('error-banner');
    if (!banner) return;
    if (!msg) {
      banner.hidden = true;
      banner.textContent = '';
    } else {
      banner.hidden = false;
      banner.textContent = msg;
    }
  }

  function getSparklineAxisLabels(len, liveRange) {
    var map = {};
    if (liveRange === '30m') {
      [0, 5, 10, 15, 20, 25, len - 1].forEach(function (idx) {
        if (idx >= 0 && idx < len) {
          map[idx] = idx === len - 1 ? '0' : String(-(len - idx));
        }
      });
    } else if (liveRange === '1h') {
      [[0, '-60m'], [3, '-45m'], [6, '-30m'], [9, '-15m'], [len - 1, '0']].forEach(function (pair) {
        if (pair[0] >= 0 && pair[0] < len) map[pair[0]] = pair[1];
      });
    } else if (liveRange === '12h') {
      [[0, '-12h'], [3, '-9h'], [6, '-6h'], [9, '-3h'], [len - 1, '0']].forEach(function (pair) {
        if (pair[0] >= 0 && pair[0] < len) map[pair[0]] = pair[1];
      });
    } else if (liveRange === '24h') {
      [[0, '-24h'], [6, '-18h'], [12, '-12h'], [18, '-6h'], [len - 1, '0']].forEach(function (pair) {
        if (pair[0] >= 0 && pair[0] < len) map[pair[0]] = pair[1];
      });
    } else {
      map[0] = '-' + len;
      map[len - 1] = '0';
    }
    return map;
  }

  function updateSparklineLegend(portals, timeLabel) {
    var timeEl = document.getElementById('sparkline-legend-time');
    var lEl = document.getElementById('spark-val-learner');
    var eEl = document.getElementById('spark-val-educator');
    var hEl = document.getElementById('spark-val-landing');
    if (timeEl) {
      if (timeLabel) {
        timeEl.textContent = timeLabel + ':';
        timeEl.hidden = false;
      } else {
        timeEl.textContent = '';
        timeEl.hidden = true;
      }
    }
    var p = portals || { learner: 0, educator: 0, landing: 0 };
    if (lEl) lEl.textContent = formatNumber(p.learner || 0);
    if (eEl) eEl.textContent = formatNumber(p.educator || 0);
    if (hEl) hEl.textContent = formatNumber(p.landing || 0);
  }

  function renderSparkline(points, liveRange, windowPortals) {
    var container = document.getElementById('sparkline-container');
    if (!container) return;
    clear(container);

    if (!Array.isArray(points) || points.length === 0) {
      container.appendChild(el('p', 'empty-state', 'No activity data available.'));
      updateSparklineLegend(windowPortals, null);
      return;
    }

    var width = Math.max(280, Math.round(container.clientWidth || 420));
    var height = 112;
    var padL = 12;
    var padR = 14;
    var padT = 8;
    var padB = 26;
    var innerW = width - padL - padR;
    var innerH = height - padT - padB;

    var svg = svgEl('svg', {
      viewBox: '0 0 ' + width + ' ' + height,
      width: '100%',
      height: height,
    });

    var stackOrder = [
      { key: 'landing', name: 'Landing', color: 'var(--portal-landing)' },
      { key: 'educator', name: 'Educators', color: 'var(--portal-educator)' },
      { key: 'learner', name: 'Learners', color: 'var(--portal-learner)' },
    ];

    var normalized = points.map(function (p) {
      var rawTotal = Math.max(0, p.activeUsers || 0);
      var portals = p.portals;
      var pSum = portals
        ? (portals.landing || 0) + (portals.educator || 0) + (portals.learner || 0)
        : 0;
      if (portals && pSum > 0) {
        return {
          raw: p,
          total: pSum,
          portals: {
            landing: portals.landing || 0,
            educator: portals.educator || 0,
            learner: portals.learner || 0,
          },
        };
      }
      return {
        raw: p,
        total: rawTotal,
        portals: { landing: 0, educator: 0, learner: rawTotal },
      };
    });

    var sumFromBars = normalized.reduce(
      function (acc, n) {
        acc.landing += n.portals.landing;
        acc.educator += n.portals.educator;
        acc.learner += n.portals.learner;
        return acc;
      },
      { landing: 0, educator: 0, learner: 0 }
    );
    var wpSum = windowPortals
      ? (windowPortals.landing || 0) + (windowPortals.educator || 0) + (windowPortals.learner || 0)
      : 0;
    var defaultPortals = wpSum > 0 ? windowPortals : sumFromBars;
    updateSparklineLegend(defaultPortals, null);

    var maxVal = Math.max(
      1,
      normalized.reduce(function (m, n) { return Math.max(m, n.total); }, 0)
    );

    // Baseline
    svg.appendChild(svgEl('line', {
      x1: padL,
      y1: padT + innerH,
      x2: width - padR,
      y2: padT + innerH,
      stroke: 'var(--border-color)',
      'stroke-width': 1,
    }));

    var slotW = innerW / normalized.length;
    var barGap = normalized.length <= 14 ? 6 : 2;
    var barW = Math.max(2, Math.min(28, slotW - barGap));
    var axisLabels = getSparklineAxisLabels(normalized.length, liveRange || state.liveRange);
    var colGroups = [];

    function resetHover() {
      colGroups.forEach(function (g) {
        if (g) g.classList.remove('is-dimmed');
      });
      updateSparklineLegend(defaultPortals, null);
    }

    normalized.forEach(function (n, i) {
      var slotX = padL + i * slotW;
      var centerX = slotX + slotW / 2;
      var barX = slotX + (slotW - barW) / 2;
      var grp = svgEl('g', { 'class': 'trend-col' });

      if (n.total > 0) {
        var yCursor = padT + innerH;
        stackOrder.forEach(function (seg) {
          var v = n.portals[seg.key] || 0;
          if (v <= 0) return;
          var segH = Math.max(2, (innerH * v) / maxVal);
          yCursor -= segH;
          grp.appendChild(svgEl('rect', {
            x: barX.toFixed(1),
            y: yCursor.toFixed(1),
            width: barW.toFixed(1),
            height: segH.toFixed(1),
            rx: 1.5,
            fill: seg.color,
          }));
        });
      } else {
        grp.appendChild(svgEl('rect', {
          x: barX.toFixed(1),
          y: (padT + innerH - 2).toFixed(1),
          width: barW.toFixed(1),
          height: 2,
          rx: 1,
          fill: 'var(--indigo-100)',
          opacity: '0.65',
        }));
      }

      svg.appendChild(grp);
      colGroups[i] = grp;

      var timeLabel = n.raw.label ? n.raw.label : n.raw.minutesAgo + 'm ago';
      var hit = svgEl('rect', {
        x: slotX.toFixed(1),
        y: padT,
        width: slotW.toFixed(1),
        height: innerH,
        fill: 'transparent',
        tabindex: 0,
      });
      var onEnter = function () {
        colGroups.forEach(function (g, idx) {
          if (g) g.classList.toggle('is-dimmed', idx !== i);
        });
        updateSparklineLegend(n.portals, timeLabel);
      };
      hit.addEventListener('mouseenter', onEnter);
      hit.addEventListener('focus', onEnter);
      hit.addEventListener('mouseleave', resetHover);
      hit.addEventListener('blur', resetHover);
      svg.appendChild(hit);

      if (axisLabels[i] !== undefined) {
        svg.appendChild(svgEl('line', {
          x1: centerX.toFixed(1),
          y1: padT + innerH,
          x2: centerX.toFixed(1),
          y2: padT + innerH + 4,
          stroke: 'var(--border-color)',
          'stroke-width': 1,
        }));
        var tx = svgEl('text', {
          x: centerX.toFixed(1),
          y: padT + innerH + 17,
          'text-anchor': 'middle',
          fill: 'var(--text-secondary)',
          'font-size': 10,
        });
        tx.textContent = axisLabels[i];
        svg.appendChild(tx);
      }
    });

    svg.addEventListener('mouseleave', resetHover);
    container.appendChild(svg);
  }

  function formatCountdown(seconds) {
    var s = Math.max(0, Math.round(seconds || 0));
    if (s >= 60) {
      var m = Math.floor(s / 60);
      var rem = s % 60;
      return rem === 0 ? m + 'm' : m + 'm ' + rem + 's';
    }
    return s + 's';
  }

  function renderRealtimeMeta() {
    var metaEl = document.getElementById('realtime-meta');
    if (!metaEl) return;
    if (state.isDemo) {
      metaEl.textContent = 'Demo data · Auto-refresh paused';
      return;
    }
    if (state.isCheckingRealtime) {
      metaEl.textContent = state.lastCheckedAt
        ? 'Updated ' + formatTimestamp(state.lastCheckedAt) + ' · Checking…'
        : 'Checking live snapshot…';
      return;
    }
    if (state.lastCheckedAt) {
      metaEl.textContent =
        'Updated ' +
        formatTimestamp(state.lastCheckedAt) +
        ' · Next check in ' +
        formatCountdown(state.countdown);
    }
  }

  var LIVE_WINDOW_META = {
    '30m': { heading: 'Active Visitors | Last 30 Minutes' },
    '1h': { heading: 'Active Visitors | Last 1 Hour' },
    '12h': { heading: 'Active Visitors | Last 12 Hours' },
    '24h': { heading: 'Active Visitors | Last 24 Hours' },
  };

  function renderRealtime(data) {
    var win = data.windows && data.windows[state.liveRange];
    var meta = LIVE_WINDOW_META[state.liveRange] || LIVE_WINDOW_META['30m'];
    var activeVal = win ? win.activeUsers : data.activeUsers;
    var portalVal = win ? win.portals : data.portals;
    var trendVal = win ? win.trend : data.minutesTrend;

    var headingEl = document.getElementById('pulse-heading');
    if (headingEl) headingEl.textContent = meta.heading;

    var countEl = document.getElementById('active-now-count');
    if (countEl) countEl.textContent = formatNumber(activeVal);

    renderRealtimeMeta();
    renderSparkline(trendVal, state.liveRange, portalVal);
  }

  function resolvePortalBreakdown(portalMap, range) {
    if (!portalMap) {
      return null;
    }
    if (portalMap[range]) return portalMap[range];
    if (range === 'allTime') {
      return portalMap.allTime || null;
    }
    return portalMap['30d'] || null;
  }

  function renderKpis(history) {
    var rangeData = history.ranges[state.range] || history.ranges['30d'];
    var portalData = resolvePortalBreakdown(history.portals, state.range) || { landing: 0, educator: 0, learner: 0, other: 0 };
    var pageViewPortalData = resolvePortalBreakdown(history.portalPageViews, state.range);
    var practice = history.practiceStats;

    var labelMap = {
      '7d': 'Last 7 days',
      '30d': 'Last 30 days',
      '90d': 'Last 90 days',
      allTime: 'All time',
    };

    var visitorsEl = document.getElementById('kpi-visitors');
    var visitorsLearnersEl = document.getElementById('kpi-visitors-learners');
    var visitorsEducatorsEl = document.getElementById('kpi-visitors-educators');
    var pageviewsEl = document.getElementById('kpi-pageviews');
    var pageviewsLearnersEl = document.getElementById('kpi-pageviews-learners');
    var pageviewsEducatorsEl = document.getElementById('kpi-pageviews-educators');
    var visitorsSub = document.getElementById('kpi-visitors-sub');
    var pageviewsSub = document.getElementById('kpi-pageviews-sub');

    if (visitorsEl) visitorsEl.textContent = formatNumber(rangeData.visitors);
    if (visitorsLearnersEl) visitorsLearnersEl.textContent = formatNumber(portalData.learner);
    if (visitorsEducatorsEl) visitorsEducatorsEl.textContent = formatNumber(portalData.educator);
    if (pageviewsEl) pageviewsEl.textContent = formatNumber(rangeData.pageViews);
    if (pageviewsLearnersEl) pageviewsLearnersEl.textContent = pageViewPortalData ? formatNumber(pageViewPortalData.learner) : '--';
    if (pageviewsEducatorsEl) pageviewsEducatorsEl.textContent = pageViewPortalData ? formatNumber(pageViewPortalData.educator) : '--';
    if (visitorsSub) visitorsSub.textContent = labelMap[state.range] + ' · ' + formatNumber(rangeData.sessions) + ' sessions';
    if (pageviewsSub) pageviewsSub.textContent = labelMap[state.range];

    var qEl = document.getElementById('kpi-questions');
    var qPctEl = document.getElementById('kpi-questions-pct');
    var qSub = document.getElementById('kpi-questions-sub');

    if (practice) {
      var questionsVal =
        practice.questionsAnsweredRanges &&
        typeof practice.questionsAnsweredRanges[state.range] === 'number'
          ? practice.questionsAnsweredRanges[state.range]
          : Math.max(practice.questionsAnswered || 0, practice.examQuestionsCompleted || 0);
      var pctVal =
        practice.questionsPercentCorrectRanges &&
        typeof practice.questionsPercentCorrectRanges[state.range] === 'number'
          ? practice.questionsPercentCorrectRanges[state.range]
          : practice.questionsPercentCorrect;
      if (qEl) qEl.textContent = formatNumber(questionsVal);
      if (qPctEl) qPctEl.textContent = typeof pctVal === 'number' && Number.isFinite(pctVal) ? Math.round(pctVal) + '%' : '--';
      if (qSub) qSub.textContent = labelMap[state.range];
    } else {
      if (qEl) qEl.textContent = '--';
      if (qPctEl) qPctEl.textContent = '--';
      if (qSub) qSub.textContent = 'Connect learner-api summary to display';
    }
  }

  var LIVE_LAUNCH_DATE = '2026-12-25';
  var DEMO_LAUNCH_DATE = '2026-12-15';

  function parseIsoDate(iso) {
    var parts = String(iso || '').split('-');
    return new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  }

  function toIsoDate(d) {
    var y = d.getFullYear();
    var m = String(d.getMonth() + 1).padStart(2, '0');
    var day = String(d.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + day;
  }

  function addDays(iso, delta) {
    var d = parseIsoDate(iso);
    d.setDate(d.getDate() + delta);
    return toIsoDate(d);
  }

  function formatShortDate(iso) {
    var d = parseIsoDate(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  }

  function formatFullDate(iso) {
    var d = parseIsoDate(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  }

  function renderTrendChart(history) {
    var container = document.getElementById('trend-chart');
    var tooltip = document.getElementById('trend-tooltip');
    var sub = document.getElementById('trend-sub');
    var legendNotLive = document.getElementById('legend-not-live');
    if (!container) return;
    clear(container);
    if (tooltip) tooltip.hidden = true;

    var dailyRaw = Array.isArray(history && history.daily) ? history.daily : [];
    var byDate = {};
    var maxDailyDate = null;
    dailyRaw.forEach(function (row) {
      byDate[row.date] = row;
      if (!maxDailyDate || row.date > maxDailyDate) maxDailyDate = row.date;
    });

    var launchDate = state.isDemo ? DEMO_LAUNCH_DATE : LIVE_LAUNCH_DATE;
    var todayIso = toIsoDate(new Date());
    var endDate = maxDailyDate || todayIso;
    if (!state.isDemo && todayIso > endDate) {
      endDate = todayIso;
    }

    var startDate;
    var subLabel;
    if (state.range === '7d') {
      startDate = addDays(endDate, -6);
      subLabel = 'Last 7 days · Daily visitors by portal';
    } else if (state.range === '30d') {
      startDate = addDays(endDate, -29);
      subLabel = 'Last 30 days · Daily visitors by portal';
    } else if (state.range === '90d') {
      startDate = addDays(endDate, -89);
      subLabel = 'Last 90 days · Daily visitors by portal';
    } else {
      startDate = launchDate;
      subLabel = 'All time (since ' + formatFullDate(launchDate) + ') · Daily visitors by portal';
    }
    if (sub) sub.textContent = subLabel;

    var days = [];
    var cursor = startDate;
    var guard = 0;
    while (cursor <= endDate && guard < 400) {
      var rec = byDate[cursor];
      var notLive = cursor < launchDate;
      var portals = rec && rec.portals
        ? {
            landing: rec.portals.landing || 0,
            educator: rec.portals.educator || 0,
            learner: rec.portals.learner || 0,
            other: rec.portals.other || 0,
          }
        : {
            landing: 0,
            educator: 0,
            learner: rec ? rec.visitors || 0 : 0,
            other: 0,
          };
      var stackTotal = portals.landing + portals.educator + portals.learner;
      days.push({
        date: cursor,
        notLive: notLive,
        portals: portals,
        stackTotal: stackTotal,
        visitors: rec ? rec.visitors || 0 : 0,
        pageViews: rec ? rec.pageViews || 0 : 0,
        sessions: rec ? rec.sessions || 0 : 0,
      });
      cursor = addDays(cursor, 1);
      guard += 1;
    }

    if (days.length === 0) {
      container.appendChild(el('p', 'empty-state', 'No historical trend data yet.'));
      return;
    }

    var notLiveCount = days.filter(function (d) { return d.notLive; }).length;
    if (legendNotLive) legendNotLive.hidden = notLiveCount === 0;

    var w = Math.max(320, Math.round(container.clientWidth || 960));
    var h = 256;
    var padL = 38;
    var padR = 26;
    var padT = 16;
    var padB = 34;
    var innerW = w - padL - padR;
    var innerH = h - padT - padB;

    var maxRaw = days.reduce(function (m, d) {
      return d.notLive ? m : Math.max(m, d.stackTotal);
    }, 0);

    function computeYAxis(rawMax) {
      if (rawMax <= 6) {
        var top = Math.max(1, rawMax);
        var ticks = [];
        for (var k = 0; k <= top; k += 1) ticks.push(k);
        return { maxY: top, ticks: ticks };
      }
      var roughStep = rawMax / 4;
      var mag = Math.pow(10, Math.floor(Math.log10(roughStep)));
      var norm = roughStep / mag;
      var niceMult = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10;
      var step = niceMult * mag;
      var niceMax = Math.ceil(rawMax / step) * step;
      var out = [];
      for (var t = 0; t <= niceMax; t += step) out.push(t);
      return { maxY: niceMax, ticks: out };
    }

    var yAxis = computeYAxis(maxRaw);
    var maxY = yAxis.maxY;

    var svg = svgEl('svg', {
      viewBox: '0 0 ' + w + ' ' + h,
      width: '100%',
      height: h,
    });

    // Diagonal hatch pattern for pre-launch "Not live" zone
    var defs = svgEl('defs');
    var pattern = svgEl('pattern', {
      id: 'not-live-hatch',
      width: 8,
      height: 8,
      patternUnits: 'userSpaceOnUse',
      patternTransform: 'rotate(45)',
    });
    pattern.appendChild(svgEl('rect', { width: 8, height: 8, fill: 'var(--indigo-50)', opacity: '0.55' }));
    pattern.appendChild(svgEl('line', { x1: 0, y1: 0, x2: 0, y2: 8, stroke: 'var(--border-color)', 'stroke-width': 2 }));
    defs.appendChild(pattern);
    svg.appendChild(defs);

    // Horizontal grid lines with exact integer ticks
    yAxis.ticks.forEach(function (val) {
      var gy = padT + innerH - (innerH * val) / maxY;
      svg.appendChild(svgEl('line', {
        x1: padL,
        y1: gy,
        x2: w - padR,
        y2: gy,
        stroke: 'var(--border-color)',
        'stroke-width': 1,
      }));
      var yLabel = svgEl('text', {
        x: padL - 8,
        y: gy + 4,
        'text-anchor': 'end',
        fill: 'var(--text-secondary)',
        'font-size': 11,
      });
      yLabel.textContent = formatNumber(val);
      svg.appendChild(yLabel);
    });

    var slotW = innerW / days.length;
    var barGap = days.length <= 10 ? 12 : days.length <= 35 ? 4 : 1.5;
    var maxBarW = days.length <= 5 ? 72 : 44;
    var barW = Math.max(2, Math.min(maxBarW, slotW - barGap));

    // Pre-launch "Not live" shaded zone
    if (notLiveCount > 0) {
      var shadeW = notLiveCount * slotW;
      svg.appendChild(svgEl('rect', {
        x: padL,
        y: padT,
        width: shadeW,
        height: innerH,
        fill: 'url(#not-live-hatch)',
      }));
      svg.appendChild(svgEl('line', {
        x1: padL + shadeW,
        y1: padT,
        x2: padL + shadeW,
        y2: padT + innerH,
        stroke: 'var(--text-secondary)',
        'stroke-width': 1.25,
        'stroke-dasharray': '4 3',
        opacity: '0.7',
      }));
      if (shadeW > 95) {
        var notLiveTxt = svgEl('text', {
          x: padL + shadeW / 2,
          y: padT + innerH / 2 + 4,
          'text-anchor': 'middle',
          fill: 'var(--text-secondary)',
          'font-size': 11.5,
          'font-weight': 600,
        });
        notLiveTxt.textContent = shadeW > 200
          ? 'Not live (before ' + formatFullDate(launchDate) + ')'
          : 'Not live';
        svg.appendChild(notLiveTxt);
      }
    }

    var colGroups = [];

    function showTooltipFor(d, i) {
      if (!tooltip) return;
      clear(tooltip);
      tooltip.appendChild(el('div', 'trend-tooltip-date', formatFullDate(d.date)));

      if (d.notLive) {
        tooltip.appendChild(el('div', 'trend-tooltip-note', 'Not live yet — tracking started ' + formatFullDate(launchDate) + '.'));
      } else {
        var totalRow = el('div', 'trend-tooltip-row');
        totalRow.appendChild(el('span', 'trend-tooltip-label', 'Visitors'));
        totalRow.appendChild(el('span', 'trend-tooltip-val', formatNumber(d.visitors)));
        tooltip.appendChild(totalRow);

        var pvRow = el('div', 'trend-tooltip-row');
        pvRow.appendChild(el('span', 'trend-tooltip-label', 'Page Views'));
        pvRow.appendChild(el('span', 'trend-tooltip-val', formatNumber(d.pageViews)));
        tooltip.appendChild(pvRow);

        tooltip.appendChild(el('div', 'trend-tooltip-divider'));

        [
          { name: 'Learners', value: d.portals.learner, color: 'var(--portal-learner)' },
          { name: 'Educators', value: d.portals.educator, color: 'var(--portal-educator)' },
          { name: 'Landing', value: d.portals.landing, color: 'var(--portal-landing)' },
        ].forEach(function (seg) {
          var row = el('div', 'trend-tooltip-row');
          var lbl = el('span', 'trend-tooltip-label');
          var dot = el('span', 'trend-tooltip-dot');
          dot.style.background = seg.color;
          lbl.appendChild(dot);
          lbl.appendChild(document.createTextNode(seg.name));
          row.appendChild(lbl);
          row.appendChild(el('span', 'trend-tooltip-val', formatNumber(seg.value)));
          tooltip.appendChild(row);
        });
      }

      tooltip.hidden = false;

      var slotX = padL + i * slotW;
      var barLeft = slotX + (slotW - barW) / 2;
      var barRight = barLeft + barW;
      var tipW = tooltip.offsetWidth || 196;
      var gap = 14;
      var leftPx = barRight + gap + tipW <= w - 6
        ? barRight + gap
        : Math.max(6, barLeft - tipW - gap);
      tooltip.style.left = Math.round(leftPx) + 'px';
      tooltip.style.top = '12px';

      colGroups.forEach(function (grp, idx) {
        if (!grp) return;
        grp.classList.toggle('is-dimmed', idx !== i);
      });
    }

    function hideTooltip() {
      if (tooltip) tooltip.hidden = true;
      colGroups.forEach(function (grp) {
        if (!grp) return;
        grp.classList.remove('is-dimmed');
      });
    }

    // Stacked columns: bottom = Landing, middle = Educators, top = Learners
    var stackOrder = [
      { key: 'landing', color: 'var(--portal-landing)' },
      { key: 'educator', color: 'var(--portal-educator)' },
      { key: 'learner', color: 'var(--portal-learner)' },
    ];
    var xStep = days.length <= 10 ? 1 : days.length <= 35 ? 5 : days.length <= 65 ? 10 : 15;

    days.forEach(function (d, i) {
      var slotX = padL + i * slotW;
      var centerX = slotX + slotW / 2;
      var barX = slotX + (slotW - barW) / 2;

      if (!d.notLive && d.stackTotal > 0) {
        var grp = svgEl('g', { 'class': 'trend-col' });
        var yCursor = padT + innerH;
        stackOrder.forEach(function (seg) {
          var v = d.portals[seg.key] || 0;
          if (v <= 0) return;
          var segH = (innerH * v) / maxY;
          yCursor -= segH;
          grp.appendChild(svgEl('rect', {
            x: barX.toFixed(1),
            y: yCursor.toFixed(1),
            width: barW.toFixed(1),
            height: Math.max(1, segH).toFixed(1),
            fill: seg.color,
            rx: days.length <= 35 ? 1.5 : 0,
          }));
        });
        svg.appendChild(grp);
        colGroups[i] = grp;
      }

      if (i % xStep === 0 || i === days.length - 1) {
        svg.appendChild(svgEl('line', {
          x1: centerX.toFixed(1),
          y1: padT + innerH,
          x2: centerX.toFixed(1),
          y2: padT + innerH + 5,
          stroke: 'var(--border-color)',
          'stroke-width': 1,
        }));
        var tx = svgEl('text', {
          x: centerX.toFixed(1),
          y: padT + innerH + 20,
          'text-anchor': 'middle',
          fill: 'var(--text-secondary)',
          'font-size': 11,
        });
        tx.textContent = formatShortDate(d.date);
        svg.appendChild(tx);
      }

      var hit = svgEl('rect', {
        x: slotX,
        y: padT,
        width: slotW,
        height: innerH,
        fill: 'transparent',
        tabindex: 0,
      });
      hit.addEventListener('mouseenter', function () { showTooltipFor(d, i); });
      hit.addEventListener('focus', function () { showTooltipFor(d, i); });
      hit.addEventListener('mouseleave', hideTooltip);
      hit.addEventListener('blur', hideTooltip);
      svg.appendChild(hit);
    });

    svg.addEventListener('mouseleave', hideTooltip);
    container.appendChild(svg);
  }

  function renderPortals(history) {
    var hasExactRange = Boolean(history.portals && history.portals[state.range]);
    var breakdown = resolvePortalBreakdown(history.portals, state.range) || { landing: 0, educator: 0, learner: 0, other: 0 };
    var labelMap = {
      '7d': '7-day',
      '30d': '30-day',
      '90d': '90-day',
      allTime: 'All-time',
    };
    var sub = document.getElementById('portal-sub');
    if (sub) {
      var prefix = hasExactRange
        ? labelMap[state.range]
        : (state.range === 'allTime' ? 'All-time' : '30-day');
      sub.textContent = prefix + ' visitor share across mlsascp.prof portals';
    }

    var total = Math.max(1, breakdown.landing + breakdown.educator + breakdown.learner + breakdown.other);
    var entries = [
      { name: 'Learners', value: breakdown.learner, color: 'var(--portal-learner)' },
      { name: 'Educators', value: breakdown.educator, color: 'var(--portal-educator)' },
      { name: 'Landing', value: breakdown.landing, color: 'var(--portal-landing)' },
    ];

    var bar = document.getElementById('portal-bar');
    if (bar) {
      clear(bar);
      entries.forEach(function (e) {
        var seg = el('div', 'stacked-seg');
        seg.style.width = ((e.value / total) * 100).toFixed(2) + '%';
        seg.style.background = e.color;
        seg.title = e.name + ': ' + formatNumber(e.value);
        bar.appendChild(seg);
      });
    }

    var cards = document.getElementById('portal-cards');
    if (cards) {
      clear(cards);
      entries.forEach(function (e) {
        var card = el('div', 'portal-stat');
        var nameWrap = el('span', 'portal-stat-name');
        var dot = el('span', 'portal-dot');
        dot.style.background = e.color;
        nameWrap.appendChild(dot);
        nameWrap.appendChild(document.createTextNode(e.name));

        var pct = Math.round((e.value / total) * 100);
        card.appendChild(nameWrap);
        card.appendChild(el('span', 'portal-stat-val', formatNumber(e.value) + ' (' + pct + '%)'));
        cards.appendChild(card);
      });
    }
  }

  function renderBarList(containerId, items, labelKey, valueKey, suffix) {
    var container = document.getElementById(containerId);
    if (!container) return;
    clear(container);

    if (!Array.isArray(items) || items.length === 0) {
      container.appendChild(el('p', 'empty-state', 'No data recorded yet.'));
      return;
    }

    var top = items.slice(0, 10);
    var maxVal = Math.max(1, top.reduce(function (m, it) { return Math.max(m, it[valueKey] || 0); }, 0));

    top.forEach(function (it) {
      var row = el('div', 'bar-row');
      var topRow = el('div', 'bar-row-top');
      topRow.appendChild(el('span', 'bar-row-label', it[labelKey]));
      topRow.appendChild(el('span', 'bar-row-value', formatNumber(it[valueKey]) + (suffix ? ' ' + suffix : '')));
      var track = el('div', 'bar-track');
      var fill = el('div', 'bar-fill');
      fill.style.width = ((it[valueKey] / maxVal) * 100).toFixed(1) + '%';
      track.appendChild(fill);
      row.appendChild(topRow);
      row.appendChild(track);
      container.appendChild(row);
    });
  }

  function isLocalhostHost(raw) {
    return /^(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]|::1)(:\d+)?$/i.test(String(raw || '').trim());
  }

  function formatPagePath(path, host) {
    if (path !== '/') return path;
    var h = String(host || '').toLowerCase();
    if (h.indexOf('learners.') === 0) return '/learner';
    if (h.indexOf('educators.') === 0) return '/educator';
    if (h === 'mlsascp.prof' || h === 'www.mlsascp.prof') return '/mlsascp';
    return path;
  }

  var DISCIPLINE_NAMES = {
    BB: 'Blood Banking',
    BF: 'Body Fluids',
    CG: 'Cytogenetics',
    CH: 'Chemistry',
    CYM: 'Cytometry',
    HE: 'Hematology',
    IM: 'Immunology',
    LO: 'Laboratory Operations',
    MB: 'Molecular Biology',
    MI: 'Microbiology',
    QLS: 'Laboratory Safety',
    UA: 'Urinalysis',
  };

  function renderDisciplineStats(history) {
    var container = document.getElementById('disciplines-list');
    var note = document.getElementById('disciplines-note');
    if (!container) return;
    clear(container);

    var range = state.range;
    var prefix = resolveRangeLabel(range, 'prefix');
    if (note) {
      note.textContent = prefix + ' · Attempted questions & accuracy';
    }

    var practice = history && history.practiceStats;
    var raw = null;
    if (practice) {
      if (practice.disciplineStatsByRange && Array.isArray(practice.disciplineStatsByRange[range])) {
        raw = practice.disciplineStatsByRange[range];
      } else if ((range === 'allTime' || !practice.disciplineStatsByRange) && Array.isArray(practice.disciplineStats)) {
        raw = practice.disciplineStats;
      }
    }

    var rows = Array.isArray(raw)
      ? raw
          .filter(function (item) {
            return (
              item &&
              typeof item.disciplineCode === 'string' &&
              typeof item.questionsAnswered === 'number' &&
              Number.isFinite(item.questionsAnswered) &&
              item.questionsAnswered > 0
            );
          })
          .map(function (item) {
            var code = item.disciplineCode.trim().toUpperCase();
            return {
              name: DISCIPLINE_NAMES[code] || code,
              questionsAnswered: Math.round(item.questionsAnswered),
              percentCorrect:
                typeof item.percentCorrect === 'number' && Number.isFinite(item.percentCorrect)
                  ? Math.round(item.percentCorrect)
                  : null,
            };
          })
          .sort(function (a, b) {
            return b.questionsAnswered - a.questionsAnswered || a.name.localeCompare(b.name);
          })
      : [];

    if (rows.length === 0) {
      container.appendChild(el('p', 'empty-state', 'No question data recorded yet.'));
      return;
    }

    var table = el('table', 'pages-table');
    var thead = el('thead');
    var hr = el('tr');
    hr.appendChild(el('th', '', 'Discipline'));
    hr.appendChild(el('th', 'num', 'Questions'));
    hr.appendChild(el('th', 'num', '% Correct'));
    thead.appendChild(hr);
    table.appendChild(thead);

    var tbody = el('tbody');
    rows.forEach(function (row) {
      var tr = el('tr');
      tr.appendChild(el('td', '', row.name));
      tr.appendChild(el('td', 'num', formatNumber(row.questionsAnswered)));
      tr.appendChild(
        el('td', 'num', row.percentCorrect !== null ? row.percentCorrect + '%' : '--')
      );
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    container.appendChild(table);
  }

  function renderTopPages(pages) {
    var container = document.getElementById('pages-list');
    if (!container) return;
    clear(container);

    var filtered = Array.isArray(pages)
      ? pages.filter(function (p) { return !isLocalhostHost(p.host); })
      : [];
    if (filtered.length === 0) {
      container.appendChild(el('p', 'empty-state', 'No page view data yet.'));
      return;
    }

    var table = el('table', 'pages-table');
    var thead = el('thead');
    var hr = el('tr');
    hr.appendChild(el('th', '', 'Page'));
    hr.appendChild(el('th', 'num', 'Views'));
    hr.appendChild(el('th', 'num', 'Users'));
    thead.appendChild(hr);
    table.appendChild(thead);

    var tbody = el('tbody');
    filtered.slice(0, 10).forEach(function (p) {
      var tr = el('tr');
      var tdPage = el('td');
      tdPage.appendChild(el('span', 'page-path', formatPagePath(p.path, p.host)));
      tdPage.appendChild(el('span', 'page-host', p.host));
      tr.appendChild(tdPage);
      tr.appendChild(el('td', 'num', formatNumber(p.pageViews)));
      tr.appendChild(el('td', 'num', formatNumber(p.users)));
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    container.appendChild(table);
  }

  function resolveRangeLabel(range, style) {
    if (style === 'title') {
      return { '7d': 'Last 7 days', '30d': 'Last 30 days', '90d': 'Last 90 days', allTime: 'All time' }[range] || 'Last 30 days';
    }
    return { '7d': '7-day', '30d': '30-day', '90d': '90-day', allTime: 'All-time' }[range] || '30-day';
  }

  function formatSuppressedSuffix(count, threshold) {
    return ' (' + count + ' small ' + (count === 1 ? 'bucket' : 'buckets') + ' < ' + threshold + ' suppressed)';
  }

  function renderVisitorOrigin(history) {
    var threshold = history.minCellThreshold || 1;
    var hasExact = Boolean(history.visitorOrigin && history.visitorOrigin[state.range]);
    var key = hasExact ? state.range : (state.range === 'allTime' ? 'allTime' : '30d');
    var origin = history.visitorOrigin && history.visitorOrigin[key];
    var channelsNote = document.getElementById('channels-note');
    var sourcesNote = document.getElementById('sources-note');

    if (!origin) {
      renderBarList('channels-list', [], 'label', 'users', 'users');
      renderBarList('sources-list', [], 'label', 'users', 'users');
      if (channelsNote) channelsNote.textContent = 'Acquisition channels pending next stats refresh';
      if (sourcesNote) sourcesNote.textContent = 'Referring domains pending next stats refresh';
      return;
    }

    var prefix = resolveRangeLabel(key, 'prefix') + ' ';
    if (channelsNote) {
      channelsNote.textContent = prefix + 'acquisition channels';
    }
    if (sourcesNote) {
      var suppressed = origin.suppressedSourceBuckets || 0;
      sourcesNote.textContent = threshold > 1 && suppressed > 0
        ? prefix + 'referring domains & search engines' + formatSuppressedSuffix(suppressed, threshold)
        : prefix + 'referring domains & search engines';
    }

    var filteredSources = Array.isArray(origin.sources)
      ? origin.sources.filter(function (s) { return !isLocalhostHost(s.label); })
      : [];
    renderBarList('channels-list', origin.channels, 'label', 'users', 'users');
    renderBarList('sources-list', filteredSources, 'label', 'users', 'users');
  }

  function renderFilteredSections(history) {
    var range = state.range;
    var prefix = resolveRangeLabel(range, 'prefix');

    var countries = (history.countriesByRange && history.countriesByRange[range]) || history.countries || [];
    var usStates = (history.usStatesByRange && history.usStatesByRange[range]) || history.usStates || [];
    var topPages = (history.topPagesByRange && history.topPagesByRange[range]) || history.topPages || [];

    renderBarList('countries-list', countries, 'label', 'users', 'users');
    renderBarList('states-list', usStates, 'label', 'users', 'users');
    renderDisciplineStats(history);
    renderTopPages(topPages);

    var threshold = history.minCellThreshold || 1;
    var suppressedCountries =
      history.suppressedCountryBucketsByRange &&
      typeof history.suppressedCountryBucketsByRange[range] === 'number'
        ? history.suppressedCountryBucketsByRange[range]
        : (history.suppressedCountryBuckets || 0);
    var suppressedUsStates =
      history.suppressedUsStateBucketsByRange &&
      typeof history.suppressedUsStateBucketsByRange[range] === 'number'
        ? history.suppressedUsStateBucketsByRange[range]
        : (history.suppressedUsStateBuckets || 0);

    var cNote = document.getElementById('country-note');
    if (cNote) {
      cNote.textContent = threshold > 1 && suppressedCountries > 0
        ? prefix + ' country-level aggregates' + formatSuppressedSuffix(suppressedCountries, threshold)
        : prefix + ' country-level aggregates';
    }

    var sNote = document.getElementById('state-note');
    if (sNote) {
      sNote.textContent = threshold > 1 && suppressedUsStates > 0
        ? prefix + ' state-level aggregates' + formatSuppressedSuffix(suppressedUsStates, threshold)
        : prefix + ' state-level aggregates';
    }

    var pNote = document.getElementById('pages-note');
    if (pNote) {
      pNote.textContent = prefix + ' · Query strings stripped before aggregation';
    }
  }

  function renderHistory(history) {
    renderKpis(history);
    renderPortals(history);
    renderTrendChart(history);
    renderVisitorOrigin(history);
    renderFilteredSections(history);
  }

  function fetchJson(url) {
    return fetch(url, { cache: 'no-store' }).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status + ' loading ' + url);
      return res.json();
    });
  }

  function loadRealtime(baseUrl) {
    state.isCheckingRealtime = true;
    renderRealtimeMeta();
    return fetchJson(baseUrl + '/realtime.json')
      .then(function (data) {
        state.realtime = data;
        state.lastCheckedAt = new Date().toISOString();
        state.countdown = REALTIME_POLL_MS / 1000;
        state.isCheckingRealtime = false;
        renderRealtime(data);
      })
      .catch(function (err) {
        state.isCheckingRealtime = false;
        state.countdown = REALTIME_POLL_MS / 1000;
        renderRealtimeMeta();
        showError('Unable to refresh live visitor counts right now (' + err.message + ').');
      });
  }

  function loadHistory(baseUrl) {
    return fetchJson(baseUrl + '/history.json')
      .then(function (data) {
        state.history = data;
        showError('');
        renderHistory(data);
      })
      .catch(function (err) {
        showError('Unable to load historical impact data (' + err.message + ').');
      });
  }

  document.addEventListener('DOMContentLoaded', function () {
    var archiveLink = document.getElementById('archive-link');
    if (archiveLink) {
      var href = archiveLink.getAttribute('href') || '';
      if (!href || href.indexOf('__IMPACT_ARCHIVE_URL__') !== -1) {
        archiveLink.hidden = true;
      } else {
        archiveLink.hidden = false;
      }
    }

    document.querySelectorAll('.live-range-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.liveRange = btn.getAttribute('data-live-range') || '30m';
        document.querySelectorAll('.live-range-btn').forEach(function (other) {
          var active = other === btn;
          other.classList.toggle('is-active', active);
          other.setAttribute('aria-pressed', String(active));
        });
        if (state.realtime) {
          renderRealtime(state.realtime);
        }
      });
    });

    document.querySelectorAll('.range-btn:not(.live-range-btn)').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.range = btn.getAttribute('data-range') || '30d';
        document.querySelectorAll('.range-btn:not(.live-range-btn)').forEach(function (other) {
          var active = other === btn;
          other.classList.toggle('is-active', active);
          other.setAttribute('aria-pressed', String(active));
        });
        if (state.history) {
          renderKpis(state.history);
          renderPortals(state.history);
          renderTrendChart(state.history);
          renderVisitorOrigin(state.history);
          renderFilteredSections(state.history);
        }
      });
    });

    // Sticky filter bar offset + pinned state
    var siteHeader = document.querySelector('.site-header');
    var stickyBar = document.getElementById('sticky-filter-bar');
    var stickySentinel = document.getElementById('sticky-sentinel');
    function syncHeaderHeight() {
      if (siteHeader) {
        document.documentElement.style.setProperty('--header-height', siteHeader.offsetHeight + 'px');
      }
    }
    syncHeaderHeight();
    window.addEventListener('resize', syncHeaderHeight);
    if (stickyBar && stickySentinel && typeof IntersectionObserver !== 'undefined') {
      var observer = new IntersectionObserver(
        function (entries) {
          entries.forEach(function (entry) {
            stickyBar.classList.toggle('is-pinned', !entry.isIntersecting && entry.boundingClientRect.top < (siteHeader ? siteHeader.offsetHeight : 64) + 8);
          });
        },
        { rootMargin: '-' + (siteHeader ? siteHeader.offsetHeight : 61) + 'px 0px 0px 0px', threshold: 0 }
      );
      observer.observe(stickySentinel);
    }

    // About modal
    var aboutTrigger = document.getElementById('about-trigger');
    var aboutModal = document.getElementById('about-modal');
    var aboutClose = document.getElementById('about-modal-close');
    function closeAboutModal() {
      if (aboutModal) aboutModal.hidden = true;
      if (aboutTrigger) aboutTrigger.focus();
    }
    function openAboutModal() {
      if (aboutModal) aboutModal.hidden = false;
      if (aboutClose) aboutClose.focus();
    }
    if (aboutTrigger) aboutTrigger.addEventListener('click', openAboutModal);
    if (aboutClose) aboutClose.addEventListener('click', closeAboutModal);
    if (aboutModal) {
      aboutModal.addEventListener('click', function (e) {
        if (e.target === aboutModal) closeAboutModal();
      });
    }
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && aboutModal && !aboutModal.hidden) {
        closeAboutModal();
      }
    });

    var activeBaseUrl = null;
    var liveBaseUrl = null;
    var allowLocalDemo = isLocalTestingHost();
    var heroActions = document.getElementById('hero-actions');
    var demoBtn = document.getElementById('demo-badge');

    function syncDemoButton() {
      var showDemoControl = allowLocalDemo || state.isDemo;
      if (heroActions) heroActions.hidden = !showDemoControl;
      if (!demoBtn) return;
      demoBtn.hidden = !showDemoControl;
      if (!showDemoControl) return;

      if (state.isDemo) {
        demoBtn.classList.add('is-active');
        demoBtn.setAttribute('aria-pressed', 'true');
        demoBtn.textContent = 'Demo Data: On';
        demoBtn.disabled = !liveBaseUrl;
        demoBtn.title = liveBaseUrl
          ? 'Showing demo data — click to switch to live data'
          : 'Showing demo data (no live data source available)';
      } else {
        demoBtn.classList.remove('is-active');
        demoBtn.setAttribute('aria-pressed', 'false');
        demoBtn.textContent = 'Demo Data';
        demoBtn.disabled = false;
        demoBtn.title = 'Preview demo data';
      }
    }

    function updateDemoQueryParam(isDemo) {
      try {
        var url = new URL(window.location.href);
        if (isDemo) {
          url.searchParams.set('demo', '1');
        } else {
          url.searchParams.delete('demo');
        }
        window.history.replaceState({}, '', url.pathname + url.search + url.hash);
      } catch {
        // Ignore history API errors in restricted environments
      }
    }

    function refreshAll() {
      if (!activeBaseUrl) return Promise.resolve();
      return Promise.all([
        loadRealtime(activeBaseUrl),
        loadHistory(activeBaseUrl),
      ]);
    }

    if (demoBtn) {
      demoBtn.addEventListener('click', function () {
        if (!state.isDemo) {
          state.isDemo = true;
          activeBaseUrl = './demo-data';
          updateDemoQueryParam(true);
          syncDemoButton();
          refreshAll();
        } else if (liveBaseUrl) {
          state.isDemo = false;
          activeBaseUrl = liveBaseUrl;
          updateDemoQueryParam(false);
          syncDemoButton();
          refreshAll();
        }
      });
    }

    function startPolling(baseUrl, initialHistory) {
      activeBaseUrl = baseUrl;
      syncDemoButton();

      loadRealtime(baseUrl);
      if (initialHistory) {
        state.history = initialHistory;
        showError('');
        renderHistory(initialHistory);
      } else {
        loadHistory(baseUrl);
      }

      window.setInterval(function () {
        if (state.isDemo || state.isCheckingRealtime || !activeBaseUrl) return;
        state.countdown = Math.max(0, state.countdown - 1);
        if (state.countdown === 0) {
          loadRealtime(activeBaseUrl);
        } else {
          renderRealtimeMeta();
        }
      }, 1000);

      window.setInterval(function () {
        if (!state.isDemo && activeBaseUrl) {
          loadHistory(activeBaseUrl);
        }
      }, HISTORY_POLL_MS);

      var resizeTimer = null;
      window.addEventListener('resize', function () {
        if (resizeTimer) window.clearTimeout(resizeTimer);
        resizeTimer = window.setTimeout(function () {
          if (state.history) renderTrendChart(state.history);
          if (state.realtime) renderRealtime(state.realtime);
        }, 120);
      });
    }

    var configuredBaseUrl = resolveBaseUrl();
    if (configuredBaseUrl) {
      liveBaseUrl = configuredBaseUrl;
      if (allowLocalDemo && isDemoForced()) {
        state.isDemo = true;
        startPolling('./demo-data', null);
      } else {
        state.isDemo = false;
        startPolling(configuredBaseUrl, null);
      }
      return;
    }

    if (isDemoForced()) {
      state.isDemo = true;
      startPolling('./demo-data', null);
      fetch('./live-data/history.json', { cache: 'no-store' })
        .then(function (res) {
          if (res.ok) {
            liveBaseUrl = './live-data';
            syncDemoButton();
          }
        })
        .catch(function () {
          // No local live snapshot available; keep demo button disabled
        });
      return;
    }

    fetch('./live-data/history.json', { cache: 'no-store' })
      .then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      })
      .then(function (data) {
        liveBaseUrl = './live-data';
        state.isDemo = false;
        startPolling('./live-data', data);
      })
      .catch(function () {
        liveBaseUrl = null;
        state.isDemo = true;
        startPolling('./demo-data', null);
      });
  });
})();
