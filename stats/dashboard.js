(function () {
  var REALTIME_POLL_MS = 60000;
  var HISTORY_POLL_MS = 900000;
  var SVG_NS = 'http://www.w3.org/2000/svg';

  var EVENT_LABELS = {
    quiz_export: 'Quiz Exports',
    search_used: 'Question Searches',
    practice_exam_start: 'Practice Exams Started',
    practice_exam_complete: 'Practice Exams Completed',
    adaptive_exam_start: 'Adaptive Exams Started',
    adaptive_exam_complete: 'Adaptive Exams Completed',
    landing_portal_click: 'Portal Clicks (Landing)',
  };

  var state = {
    range: '30d',
    realtime: null,
    history: null,
    countdown: REALTIME_POLL_MS / 1000,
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
    if (!raw || raw.indexOf('__STATS_DATA_BASE_URL__') !== -1) {
      return null;
    }
    return raw.replace(/\/+$/, '');
  }

  function isDemoForced() {
    try {
      return new URLSearchParams(window.location.search).get('demo') === '1';
    } catch (_) {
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

  function renderSparkline(points) {
    var container = document.getElementById('sparkline-container');
    if (!container) return;
    clear(container);

    var width = 360;
    var height = 76;
    var pad = 6;
    var svg = svgEl('svg', { viewBox: '0 0 ' + width + ' ' + height, preserveAspectRatio: 'none' });

    if (!Array.isArray(points) || points.length === 0) {
      container.appendChild(el('p', 'empty-state', 'No minute-level data available.'));
      return;
    }

    var maxVal = Math.max(
      1,
      points.reduce(function (m, p) { return Math.max(m, p.activeUsers || 0); }, 0)
    );
    var barGap = 2;
    var barW = (width - pad * 2 - barGap * (points.length - 1)) / points.length;

    points.forEach(function (p, i) {
      var v = Math.max(0, p.activeUsers || 0);
      var h = Math.max(2, ((height - pad * 2) * v) / maxVal);
      var x = pad + i * (barW + barGap);
      var y = height - pad - h;
      var rect = svgEl('rect', {
        x: x.toFixed(1),
        y: y.toFixed(1),
        width: Math.max(2, barW).toFixed(1),
        height: h.toFixed(1),
        rx: 2,
        fill: v > 0 ? 'var(--emerald)' : 'var(--indigo-100)',
        opacity: v > 0 ? '0.85' : '0.6',
      });
      var title = svgEl('title');
      title.textContent = p.minutesAgo + 'm ago: ' + formatNumber(v) + ' active';
      rect.appendChild(title);
      svg.appendChild(rect);
    });

    container.appendChild(svg);
  }

  function renderRealtime(data) {
    var countEl = document.getElementById('active-now-count');
    if (countEl) countEl.textContent = formatNumber(data.activeUsers);

    var portalsEl = document.getElementById('realtime-portals');
    if (portalsEl) {
      clear(portalsEl);
      if (data.portals) {
        [
          ['Learner', data.portals.learner],
          ['Educator', data.portals.educator],
          ['Landing', data.portals.landing],
        ].forEach(function (pair) {
          portalsEl.appendChild(el('span', 'portal-pill', pair[0] + ': ' + formatNumber(pair[1])));
        });
      }
    }

    var metaEl = document.getElementById('realtime-meta');
    if (metaEl) {
      metaEl.textContent =
        'Updated ' + formatTimestamp(data.generatedAt) + ' · Next check in ' + state.countdown + 's';
    }

    renderSparkline(data.minutesTrend);
  }

  function renderKpis(history) {
    var rangeData = history.ranges[state.range] || history.ranges['30d'];
    var practice = history.practiceStats;

    var labelMap = {
      '7d': 'Last 7 days',
      '30d': 'Last 30 days',
      '90d': 'Last 90 days',
      allTime: 'All time',
    };

    var visitorsEl = document.getElementById('kpi-visitors');
    var pageviewsEl = document.getElementById('kpi-pageviews');
    var visitorsSub = document.getElementById('kpi-visitors-sub');
    var pageviewsSub = document.getElementById('kpi-pageviews-sub');

    if (visitorsEl) visitorsEl.textContent = formatNumber(rangeData.visitors);
    if (pageviewsEl) pageviewsEl.textContent = formatNumber(rangeData.pageViews);
    if (visitorsSub) visitorsSub.textContent = labelMap[state.range] + ' · ' + formatNumber(rangeData.sessions) + ' sessions';
    if (pageviewsSub) pageviewsSub.textContent = labelMap[state.range];

    var qEl = document.getElementById('kpi-questions');
    var qSub = document.getElementById('kpi-questions-sub');
    var exEl = document.getElementById('kpi-exports');
    var exSub = document.getElementById('kpi-exports-sub');
    var examEl = document.getElementById('kpi-exams');
    var courseEl = document.getElementById('kpi-courses');

    if (practice) {
      var questionsVal =
        practice.questionsAnsweredRanges &&
        typeof practice.questionsAnsweredRanges[state.range] === 'number'
          ? practice.questionsAnsweredRanges[state.range]
          : Math.max(practice.questionsAnswered || 0, practice.examQuestionsCompleted || 0);
      if (qEl) qEl.textContent = formatNumber(questionsVal);
      if (qSub) qSub.textContent = labelMap[state.range];
      if (exEl) exEl.textContent = formatNumber(practice.quizExports);
      if (exSub) exSub.textContent = practice.telemetryConfigured ? 'From telemetry D1' : 'Telemetry DB not connected';
      if (examEl) examEl.textContent = formatNumber(practice.completedExams);
      if (courseEl) courseEl.textContent = formatNumber(practice.activeCourses);
    } else {
      var gaExport = (history.events || []).find(function (e) { return e.eventName === 'quiz_export'; });
      if (qEl) qEl.textContent = '--';
      if (qSub) qSub.textContent = 'Connect learner-api summary to display';
      if (exEl) exEl.textContent = gaExport ? formatNumber(gaExport.count) : '--';
      if (exSub) exSub.textContent = gaExport ? 'All-time GA4 quiz_export events' : 'Connect learner-api summary to display';
      if (examEl) examEl.textContent = '--';
      if (courseEl) courseEl.textContent = '--';
    }
  }

  function renderTrendChart(daily) {
    var container = document.getElementById('trend-chart');
    var readout = document.getElementById('trend-readout');
    if (!container) return;
    clear(container);

    if (!Array.isArray(daily) || daily.length === 0) {
      container.appendChild(el('p', 'empty-state', 'No historical trend data yet.'));
      return;
    }

    var w = 960;
    var h = 240;
    var padL = 44;
    var padR = 16;
    var padT = 16;
    var padB = 28;
    var innerW = w - padL - padR;
    var innerH = h - padT - padB;

    var maxY = Math.max(
      1,
      daily.reduce(function (m, d) { return Math.max(m, d.pageViews || 0, d.visitors || 0); }, 0)
    );

    var svg = svgEl('svg', { viewBox: '0 0 ' + w + ' ' + h });

    // Horizontal grid lines
    for (var g = 0; g <= 4; g += 1) {
      var gy = padT + (innerH * g) / 4;
      var val = Math.round(maxY * (1 - g / 4));
      svg.appendChild(svgEl('line', {
        x1: padL,
        y1: gy,
        x2: w - padR,
        y2: gy,
        stroke: 'var(--border-color)',
        'stroke-width': 1,
      }));
      var label = svgEl('text', {
        x: padL - 8,
        y: gy + 4,
        'text-anchor': 'end',
        fill: 'var(--text-secondary)',
        'font-size': 11,
      });
      label.textContent = formatNumber(val);
      svg.appendChild(label);
    }

    function xFor(i) {
      if (daily.length === 1) return padL + innerW / 2;
      return padL + (innerW * i) / (daily.length - 1);
    }

    function yFor(v) {
      return padT + innerH - (innerH * Math.max(0, v)) / maxY;
    }

    var viewsPts = daily.map(function (d, i) { return xFor(i).toFixed(1) + ',' + yFor(d.pageViews).toFixed(1); });
    var visitorPts = daily.map(function (d, i) { return xFor(i).toFixed(1) + ',' + yFor(d.visitors).toFixed(1); });

    svg.appendChild(svgEl('polyline', {
      fill: 'none',
      stroke: 'var(--indigo-400)',
      'stroke-width': 2,
      points: viewsPts.join(' '),
    }));

    var areaPath =
      'M ' + xFor(0).toFixed(1) + ',' + (padT + innerH) + ' ' +
      daily.map(function (d, i) { return 'L ' + xFor(i).toFixed(1) + ',' + yFor(d.visitors).toFixed(1); }).join(' ') +
      ' L ' + xFor(daily.length - 1).toFixed(1) + ',' + (padT + innerH) + ' Z';
    svg.appendChild(svgEl('path', {
      d: areaPath,
      fill: 'var(--indigo-600)',
      opacity: '0.12',
    }));

    svg.appendChild(svgEl('polyline', {
      fill: 'none',
      stroke: 'var(--indigo-600)',
      'stroke-width': 2.5,
      points: visitorPts.join(' '),
    }));

    // X-axis date markers
    var step = Math.max(1, Math.floor(daily.length / 6));
    daily.forEach(function (d, i) {
      if (i % step === 0 || i === daily.length - 1) {
        var tx = svgEl('text', {
          x: xFor(i),
          y: h - 6,
          'text-anchor': i === 0 ? 'start' : i === daily.length - 1 ? 'end' : 'middle',
          fill: 'var(--text-secondary)',
          'font-size': 11,
        });
        tx.textContent = d.date.slice(5);
        svg.appendChild(tx);
      }

      var hitW = Math.max(6, innerW / daily.length);
      var hit = svgEl('rect', {
        x: xFor(i) - hitW / 2,
        y: padT,
        width: hitW,
        height: innerH,
        fill: 'transparent',
        tabindex: 0,
      });
      var updateReadout = function () {
        if (readout) {
          readout.textContent =
            d.date + ' — ' + formatNumber(d.visitors) + ' visitors · ' +
            formatNumber(d.pageViews) + ' page views · ' + formatNumber(d.sessions) + ' sessions';
        }
      };
      hit.addEventListener('mouseenter', updateReadout);
      hit.addEventListener('focus', updateReadout);
      svg.appendChild(hit);
    });

    container.appendChild(svg);
  }

  function renderPortals(history) {
    var key = state.range === 'allTime' ? 'allTime' : '30d';
    var breakdown = history.portals[key] || { landing: 0, educator: 0, learner: 0, other: 0 };
    var sub = document.getElementById('portal-sub');
    if (sub) {
      sub.textContent = key === 'allTime'
        ? 'All-time visitor share across mlsascp.prof portals'
        : '30-day visitor share across mlsascp.prof portals';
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
      container.appendChild(el('p', 'empty-state', 'Not enough data to display under privacy threshold.'));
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

  function renderTopPages(pages) {
    var container = document.getElementById('pages-list');
    if (!container) return;
    clear(container);

    if (!Array.isArray(pages) || pages.length === 0) {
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
    pages.slice(0, 10).forEach(function (p) {
      var tr = el('tr');
      var tdPage = el('td');
      tdPage.appendChild(el('span', 'page-path', p.path));
      tdPage.appendChild(el('span', 'page-host', p.host));
      tr.appendChild(tdPage);
      tr.appendChild(el('td', 'num', formatNumber(p.pageViews)));
      tr.appendChild(el('td', 'num', formatNumber(p.users)));
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    container.appendChild(table);
  }

  function renderHistory(history) {
    renderKpis(history);
    renderTrendChart(history.daily);
    renderPortals(history);
    renderBarList('countries-list', history.countries, 'label', 'users', 'users');
    renderBarList('states-list', history.usStates, 'label', 'users', 'users');
    renderTopPages(history.topPages);

    var eventItems = (history.events || []).map(function (e) {
      return {
        label: EVENT_LABELS[e.eventName] || e.eventName,
        count: e.count,
      };
    });
    renderBarList('events-list', eventItems, 'label', 'count', 'events');

    var threshold = history.minCellThreshold || 5;
    var thresholdEl = document.getElementById('footer-threshold');
    if (thresholdEl) thresholdEl.textContent = String(threshold);

    var cNote = document.getElementById('country-note');
    if (cNote) {
      cNote.textContent = history.suppressedCountryBuckets > 0
        ? 'Country-level aggregates (' + history.suppressedCountryBuckets + ' small buckets < ' + threshold + ' suppressed)'
        : 'Country-level aggregates (buckets < ' + threshold + ' suppressed)';
    }

    var sNote = document.getElementById('state-note');
    if (sNote) {
      sNote.textContent = history.suppressedUsStateBuckets > 0
        ? 'State-level aggregates (' + history.suppressedUsStateBuckets + ' small buckets < ' + threshold + ' suppressed)'
        : 'State-level aggregates (buckets < ' + threshold + ' suppressed)';
    }

    var updatedEl = document.getElementById('history-updated');
    if (updatedEl) {
      updatedEl.textContent = 'History updated: ' + formatTimestamp(history.generatedAt);
    }
  }

  function fetchJson(url) {
    return fetch(url, { cache: 'no-store' }).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status + ' loading ' + url);
      return res.json();
    });
  }

  function loadRealtime(baseUrl) {
    return fetchJson(baseUrl + '/realtime.json')
      .then(function (data) {
        state.realtime = data;
        state.countdown = REALTIME_POLL_MS / 1000;
        renderRealtime(data);
      })
      .catch(function (err) {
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
      if (!href || href.indexOf('__STATS_ARCHIVE_URL__') !== -1) {
        archiveLink.hidden = true;
      }
    }

    document.querySelectorAll('.range-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.range = btn.getAttribute('data-range') || '30d';
        document.querySelectorAll('.range-btn').forEach(function (other) {
          var active = other === btn;
          other.classList.toggle('is-active', active);
          other.setAttribute('aria-pressed', String(active));
        });
        if (state.history) {
          renderKpis(state.history);
          renderPortals(state.history);
        }
      });
    });

    var activeBaseUrl = null;
    var liveBaseUrl = null;
    var demoBtn = document.getElementById('demo-badge');
    var refreshBtn = document.getElementById('refresh-btn');

    function syncDemoButton() {
      if (!demoBtn) return;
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
      } catch (_) {
        // Ignore history API errors in restricted environments
      }
    }

    function refreshAll() {
      if (!activeBaseUrl) return Promise.resolve();
      if (refreshBtn) {
        refreshBtn.disabled = true;
        refreshBtn.textContent = 'Refreshing…';
      }
      var restore = function () {
        if (refreshBtn) {
          refreshBtn.disabled = false;
          refreshBtn.textContent = 'Refresh Now';
        }
      };
      return Promise.all([
        loadRealtime(activeBaseUrl),
        loadHistory(activeBaseUrl),
      ]).then(restore, restore);
    }

    if (refreshBtn) {
      refreshBtn.addEventListener('click', refreshAll);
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
        state.countdown = Math.max(0, state.countdown - 1);
        var metaEl = document.getElementById('realtime-meta');
        if (metaEl && state.realtime) {
          metaEl.textContent =
            'Updated ' + formatTimestamp(state.realtime.generatedAt) + ' · Next check in ' + state.countdown + 's';
        }
      }, 1000);

      window.setInterval(function () { loadRealtime(activeBaseUrl); }, REALTIME_POLL_MS);
      window.setInterval(function () { loadHistory(activeBaseUrl); }, HISTORY_POLL_MS);
    }

    var configuredBaseUrl = resolveBaseUrl();
    if (configuredBaseUrl) {
      liveBaseUrl = configuredBaseUrl;
      if (isDemoForced()) {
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
