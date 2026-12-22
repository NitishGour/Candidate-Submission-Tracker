/* Candidate Submission Dashboard — no-build, browser-only app.
   Data is stored in localStorage; resumes are parsed locally in the browser
   (no API key, no server required). */
(function () {
  'use strict';

  var STORAGE_KEY = 'candidate-dashboard:candidates:v1';
  var STATUSES = ['Process', 'Interview', 'Hold', 'Rejected', 'Selected'];

  var $ = function (sel) {
    return document.querySelector(sel);
  };

  // ----- state -------------------------------------------------------------
  var candidates = load(STORAGE_KEY, []);
  var filter = { query: '', status: 'All', month: 'All', sort: 'submitted-desc', from: '', to: '' };
  var dateBounds = null; // { min, max, minMs, maxMs, maxIndex } for the slider
  var editingId = null;
  var prefillResume = '';
  var busy = false;
  var levelPopupId = null; // candidate whose interview-level box is open
  var levelHideTimer = null;

  // Each view maps to a <section class="view" data-view="..."> block.
  var VIEWS = {
    dashboard: { title: 'Dashboard', subtitle: 'Overview of your candidate pipeline' },
    candidates: { title: 'Candidates', subtitle: 'Upload resumes, review and manage every submission' },
    interviews: { title: 'Interviews', subtitle: 'Every scheduled interview and its reminder status' },
    reports: { title: 'Reports', subtitle: 'Monthly performance and Excel exports' },
  };
  var currentView = 'dashboard';
  var interviewRange = 'upcoming'; // upcoming | week | all
  var reportMonth = 'All';

  var STATUS_COLORS = { Process: '#2563eb', Interview: '#d97706', Hold: '#7c3aed', Rejected: '#e11d48', Selected: '#0d9488' };

  var ICONS = {
    users: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path stroke-linecap="round" stroke-linejoin="round" d="M16 19v-1a4 4 0 00-4-4H7a4 4 0 00-4 4v1"/><circle cx="9.5" cy="7" r="3.2"/><path stroke-linecap="round" d="M21 19v-1a4 4 0 00-3-3.87"/></svg>',
    clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><circle cx="12" cy="12" r="9"/><path stroke-linecap="round" d="M12 7v5l3 2"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><circle cx="12" cy="12" r="9"/><path stroke-linecap="round" stroke-linejoin="round" d="M8.4 12.4l2.6 2.6 4.6-5.2"/></svg>',
    cross: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><circle cx="12" cy="12" r="9"/><path stroke-linecap="round" d="M9 9l6 6M15 9l-6 6"/></svg>',
    trend: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path stroke-linecap="round" stroke-linejoin="round" d="M4 16l5-5 3 3 7-7"/><path stroke-linecap="round" stroke-linejoin="round" d="M15 7h4v4"/></svg>',
    calendar: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><rect x="3" y="5" width="18" height="16" rx="2"/><path stroke-linecap="round" d="M3 10h18M8 3v4M16 3v4"/></svg>',
    bell: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path stroke-linecap="round" stroke-linejoin="round" d="M15 17h5l-1.4-1.4A2 2 0 0118 14.2V11a6 6 0 10-12 0v3.2c0 .5-.2 1-.6 1.4L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9"/></svg>',
    folder: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path stroke-linecap="round" stroke-linejoin="round" d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2V7z"/></svg>',
  };

  // ----- helpers -----------------------------------------------------------
  function load(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) {
      return fallback;
    }
  }

  function save(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (e) {
      /* storage unavailable — app keeps working in memory for this session */
    }
  }

  function uid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return 'c_' + Date.now() + '_' + Math.random().toString(36).slice(2);
  }

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }

  function pad(n) {
    return String(n).padStart(2, '0');
  }

  function monthKey(value) {
    if (!value) return '';
    // Plain yyyy-mm-dd (e.g. a submission date) is read directly so the month
    // never shifts because of timezone parsing.
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
    if (m) return m[1] + '-' + m[2];
    var d = new Date(value);
    if (isNaN(d.getTime())) return '';
    return d.getFullYear() + '-' + pad(d.getMonth() + 1);
  }

  function monthLabel(key) {
    var parts = key.split('-');
    var d = new Date(Number(parts[0]), Number(parts[1]) - 1, 1);
    return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short' });
  }

  function formatDateTime(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return d.toLocaleString(undefined, {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  // Formats a plain yyyy-mm-dd string without timezone shifts.
  function formatDateOnly(value) {
    if (!value) return '';
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    if (!m) return value;
    var d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: '2-digit' });
  }

  function todayStr() {
    var d = new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  // The month a candidate was submitted in (falls back to when it was added).
  function submissionMonth(c) {
    return monthKey(c.submissionDate || c.createdAt);
  }

  // The yyyy-mm-dd date a candidate was submitted on, falling back to when the
  // record was added. Returns '' when neither is available.
  function submissionDateOnly(c) {
    var m = /^(\d{4}-\d{2}-\d{2})/.exec(String(c.submissionDate || ''));
    if (m) return m[1];
    if (c.createdAt) {
      var d = new Date(c.createdAt);
      if (!isNaN(d.getTime())) return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
    }
    return '';
  }

  function isoToMs(day) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
    return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : NaN;
  }

  function msToIso(ms) {
    var d = new Date(ms);
    return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
  }

  // True when a candidate falls inside an inclusive [from, to] submission-date
  // range. Empty bounds are open-ended.
  function inDateRange(c, from, to) {
    if (!from && !to) return true;
    var d = submissionDateOnly(c);
    if (!d) return false;
    if (from && d < from) return false;
    if (to && d > to) return false;
    return true;
  }

  var toastTimer;
  function toast(message) {
    var el = $('#toast');
    el.textContent = message;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      el.hidden = true;
    }, 3200);
  }

  // ----- rendering ---------------------------------------------------------
  function render() {
    hideLevelPopup();
    renderMonthOptions();
    renderDateControls();
    renderTable();
    renderDashboard();
    renderInterviews();
    renderReports();
    renderBell();
    renderNavCounts();
  }

  function statusCounts() {
    var counts = { Process: 0, Interview: 0, Hold: 0, Rejected: 0, Selected: 0 };
    candidates.forEach(function (c) {
      if (counts[c.status] != null) counts[c.status]++;
    });
    return counts;
  }

  function monthList() {
    var seen = {};
    candidates.forEach(function (c) {
      var k = submissionMonth(c);
      if (k) seen[k] = true;
    });
    return Object.keys(seen).sort().reverse();
  }

  // Every distinct submission month, oldest → newest, for trend charts.
  function monthlySeries(count) {
    var out = [];
    var now = new Date();
    for (var i = count - 1; i >= 0; i--) {
      var d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      out.push({
        key: d.getFullYear() + '-' + pad(d.getMonth() + 1),
        label: d.toLocaleDateString(undefined, { month: 'short' }),
        count: 0,
      });
    }
    var index = {};
    out.forEach(function (o, i) {
      index[o.key] = i;
    });
    candidates.forEach(function (c) {
      var k = submissionMonth(c);
      if (index[k] != null) out[index[k]].count++;
    });
    return out;
  }

  function kpiTile(opts) {
    var inner =
      '<div class="kpi-icon">' + opts.icon + '</div>' +
      '<div class="kpi-body">' +
      '<div class="kpi-label">' + esc(opts.label) + '</div>' +
      '<div class="kpi-value">' + esc(opts.value) + '</div>' +
      (opts.sub ? '<div class="kpi-sub">' + esc(opts.sub) + '</div>' : '') +
      '</div>';

    // Tiles with a status become buttons that jump to that filtered view.
    if (opts.status) {
      return (
        '<button type="button" class="kpi kpi-clickable" data-filter-status="' + esc(opts.status) + '"' +
        ' style="--kpi-color:' + opts.color + '" title="Show ' + esc(opts.label) + ' candidates">' +
        inner + '</button>'
      );
    }
    return '<div class="kpi" style="--kpi-color:' + opts.color + '">' + inner + '</div>';
  }

  function renderNavCounts() {
    $('#navCountCandidates').textContent = candidates.length || '';
    var now = Date.now();
    var soon = upcomingInterviews().filter(function (c) {
      return interviewDateTime(c).getTime() >= now - 60000;
    }).length;
    $('#navCountInterviews').textContent = soon || '';
  }

  function renderDashboard() {
    var counts = statusCounts();
    var total = candidates.length;
    var conversion = total ? Math.round((counts.Selected / total) * 100) : 0;

    $('#kpiRow').innerHTML =
      kpiTile({ label: 'Total', value: total, sub: 'candidates', color: '#2563eb', icon: ICONS.users, status: 'All' }) +
      kpiTile({ label: 'In process', value: counts.Process, sub: 'awaiting update', color: '#0ea5e9', icon: ICONS.clock, status: 'Process' }) +
      kpiTile({ label: 'Interview', value: counts.Interview, sub: 'interview done', color: '#d97706', icon: ICONS.calendar, status: 'Interview' }) +
      kpiTile({ label: 'Selected', value: counts.Selected, sub: 'offers rolled', color: '#0d9488', icon: ICONS.check, status: 'Selected' }) +
      kpiTile({ label: 'Rejected', value: counts.Rejected, sub: 'not moving', color: '#e11d48', icon: ICONS.cross, status: 'Rejected' }) +
      kpiTile({ label: 'Conversion', value: conversion + '%', sub: 'selected / total', color: '#7c3aed', icon: ICONS.trend });

    renderTrendChart();
    renderStatusChart(counts, total);
    renderJobsChart();
    renderUpcoming();
  }

  function renderTrendChart() {
    var el = $('#chartTrend');
    if (!candidates.length) {
      el.innerHTML = '<div class="chart-empty">No submissions yet — upload a resume to see your trend.</div>';
      return;
    }
    var series = monthlySeries(6);
    var max = series.reduce(function (m, s) {
      return Math.max(m, s.count);
    }, 0);
    el.innerHTML = series
      .map(function (s, i) {
        var pct = max ? Math.round((s.count / max) * 100) : 0;
        var last = i === series.length - 1;
        return (
          '<div class="bar-col">' +
          '<div class="bar-track"><div class="bar-fill' + (last ? ' accent' : '') + '" style="height:' +
          (s.count ? Math.max(6, pct) : 2) + '%"><span class="bar-value">' + s.count + '</span></div></div>' +
          '<div class="bar-label">' + esc(s.label) + '</div>' +
          '</div>'
        );
      })
      .join('');
  }

  function renderStatusChart(counts, total) {
    var el = $('#chartStatus');
    if (!total) {
      el.innerHTML = '<div class="chart-empty">No data yet.</div>';
      return;
    }
    var rows = STATUSES.map(function (s) {
      return { label: s, value: counts[s] || 0, color: STATUS_COLORS[s] };
    });
    var R = 52;
    var C = 2 * Math.PI * R;
    var offset = 0;
    var segs = rows
      .filter(function (r) {
        return r.value > 0;
      })
      .map(function (r) {
        var len = (r.value / total) * C;
        var seg =
          '<circle class="donut-seg" cx="60" cy="60" r="' + R + '" fill="none" stroke="' + r.color +
          '" stroke-width="16" stroke-dasharray="' + len + ' ' + C + '" stroke-dashoffset="' + -offset + '" />';
        offset += len;
        return seg;
      })
      .join('');
    var legend = rows
      .map(function (r) {
        return (
          '<div class="legend-item"><span class="legend-dot" style="background:' + r.color + '"></span>' +
          esc(r.label) + '<span class="legend-val">' + r.value + '</span></div>'
        );
      })
      .join('');
    el.innerHTML =
      '<div class="donut-wrap"><svg viewBox="0 0 120 120"><g transform="rotate(-90 60 60)">' +
      '<circle cx="60" cy="60" r="' + R + '" fill="none" stroke="#eef2f7" stroke-width="16" />' + segs +
      '</g></svg><div class="donut-center"><strong>' + total + '</strong><span>Total</span></div></div>' +
      '<div class="legend">' + legend + '</div>';
  }

  function renderJobsChart() {
    var el = $('#chartJobs');
    var map = {};
    candidates.forEach(function (c) {
      var job = (c.jobPost || '').trim();
      if (!job) return;
      map[job] = (map[job] || 0) + 1;
    });
    var rows = Object.keys(map)
      .map(function (k) {
        return { name: k, count: map[k] };
      })
      .sort(function (a, b) {
        return b.count - a.count;
      })
      .slice(0, 5);
    if (!rows.length) {
      el.innerHTML = '<div class="chart-empty">Add a job post to a candidate to see this.</div>';
      return;
    }
    var max = rows[0].count;
    el.innerHTML = rows
      .map(function (r) {
        return (
          '<div class="hbar-row"><span class="hbar-name" title="' + esc(r.name) + '">' + esc(r.name) + '</span>' +
          '<span class="hbar-val">' + r.count + '</span>' +
          '<div class="hbar-track"><div class="hbar-fill" style="width:' + Math.round((r.count / max) * 100) +
          '%"></div></div></div>'
        );
      })
      .join('');
  }

  // A single interview card, reused by the dashboard and the interviews view.
  function interviewRowHtml(c) {
    var dt = interviewDateTime(c);
    var now = Date.now();
    if (!dt) return '';
    var diffMin = Math.round((dt.getTime() - now) / 60000);
    var chipClass = dt.getTime() < now ? 'past' : diffMin <= 60 ? 'soon' : '';
    var day = '';
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(c.interviewDate);
    if (m) {
      day = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).toLocaleDateString(undefined, {
        weekday: 'short',
      });
    }
    return (
      '<div class="interview-row">' +
      '<div class="interview-when"><div class="interview-day">' + esc(day || '—') + '</div>' +
      '<div class="interview-date">' + esc(formatDateOnly(c.interviewDate)) + '</div></div>' +
      '<div class="interview-main"><div class="interview-name">' + esc(c.name || 'Unnamed candidate') +
      ' <span class="badge badge-' + esc(c.status) + '">' + esc(c.status) + '</span></div>' +
      '<div class="interview-meta">' + esc(c.interviewTime || '') +
      (c.jobPost ? ' · ' + esc(c.jobPost) : '') + (c.phone ? ' · ' + esc(c.phone) : '') + '</div></div>' +
      '<div class="interview-actions"><span class="relative-chip ' + chipClass + '">' + esc(relativeTime(dt)) +
      '</span><button class="mini-btn" data-action="edit" data-id="' + c.id + '">Edit</button></div>' +
      '</div>'
    );
  }

  function renderUpcoming() {
    var list = upcomingInterviews()
      .filter(function (c) {
        return interviewDateTime(c).getTime() >= Date.now() - 60000;
      })
      .slice(0, 5);
    var el = $('#upcomingList');
    if (!list.length) {
      el.innerHTML =
        '<div class="chart-empty">No upcoming interviews. Add an interview date &amp; time to a candidate to see it here.</div>';
      return;
    }
    el.innerHTML = list.map(interviewRowHtml).join('');
  }

  function renderInterviews() {
    var now = Date.now();
    var all = candidates
      .filter(function (c) {
        return interviewDateTime(c);
      })
      .sort(function (a, b) {
        return interviewDateTime(a) - interviewDateTime(b);
      });
    var upcoming = all.filter(function (c) {
      return interviewDateTime(c).getTime() >= now - 60000;
    });
    var week = upcoming.filter(function (c) {
      return interviewDateTime(c).getTime() - now <= 7 * 24 * 60 * 60 * 1000;
    });
    var today = all.filter(function (c) {
      return c.interviewDate === todayStr();
    }).length;

    $('#interviewKpiRow').innerHTML =
      kpiTile({ label: 'Upcoming', value: upcoming.length, sub: 'still to come', color: '#2563eb', icon: ICONS.calendar }) +
      kpiTile({ label: 'Next 7 days', value: week.length, sub: 'this week', color: '#0d9488', icon: ICONS.clock }) +
      kpiTile({ label: 'Today', value: today, sub: 'interviews today', color: '#d97706', icon: ICONS.bell });

    var list = interviewRange === 'week' ? week : interviewRange === 'all' ? all : upcoming;
    var el = $('#interviewsFull');
    if (!list.length) {
      el.innerHTML = '<div class="chart-empty">No interviews to show for this filter.</div>';
      return;
    }
    el.innerHTML = list.map(interviewRowHtml).join('');
  }

  function renderReports() {
    var counts = statusCounts();
    var total = candidates.length;
    var conversion = total ? Math.round((counts.Selected / total) * 100) : 0;

    $('#reportKpiRow').innerHTML =
      kpiTile({ label: 'Total submitted', value: total, sub: 'all time', color: '#2563eb', icon: ICONS.users }) +
      kpiTile({ label: 'Selected', value: counts.Selected, sub: 'placed', color: '#0d9488', icon: ICONS.check }) +
      kpiTile({ label: 'Conversion', value: conversion + '%', sub: 'selected / total', color: '#7c3aed', icon: ICONS.trend });

    var months = monthList();
    var select = $('#reportMonth');
    var html = '<option value="All">All months</option>';
    months.forEach(function (m) {
      html += '<option value="' + m + '">' + esc(monthLabel(m)) + '</option>';
    });
    select.innerHTML = html;
    select.value = months.indexOf(reportMonth) >= 0 ? reportMonth : 'All';
    if (select.value !== reportMonth) reportMonth = 'All';

    var wrap = $('#reportTableWrap');
    if (!months.length) {
      wrap.innerHTML = '<div class="chart-empty">No submissions yet.</div>';
      return;
    }
    var rows = months
      .map(function (mo) {
        var list = candidates.filter(function (c) {
          return submissionMonth(c) === mo;
        });
        var sel = list.filter(function (c) {
          return c.status === 'Selected';
        }).length;
        var rej = list.filter(function (c) {
          return c.status === 'Rejected';
        }).length;
        var itv = list.filter(function (c) {
          return c.status === 'Interview';
        }).length;
        var conv = list.length ? Math.round((sel / list.length) * 100) : 0;
        return (
          '<tr><td><strong>' + esc(monthLabel(mo)) + '</strong></td>' +
          '<td>' + list.length + '</td><td>' + itv + '</td><td>' + sel + '</td><td>' + rej + '</td>' +
          '<td>' + conv + '%</td></tr>'
        );
      })
      .join('');
    wrap.innerHTML =
      '<div class="table-scroll"><table><thead><tr><th>Month</th><th>Submitted</th><th>Interview</th>' +
      '<th>Selected</th><th>Rejected</th><th>Conversion</th></tr></thead><tbody>' + rows + '</tbody></table></div>';
  }

  function renderMonthOptions() {
    var months = monthList();
    var select = $('#monthFilter');
    var current = filter.month;
    var html = '<option value="All">All submission months</option>';
    months.forEach(function (m) {
      html += '<option value="' + m + '">' + esc(monthLabel(m)) + '</option>';
    });
    select.innerHTML = html;
    select.value = months.indexOf(current) >= 0 ? current : 'All';
    if (select.value !== filter.month) filter.month = 'All';
  }

  // ----- submission date range (From–To + dual-handle slider) -------------
  // Earliest & latest submission dates across all candidates, with the day
  // span used to drive the slider.
  function computeDateBounds() {
    var min = '';
    var max = '';
    candidates.forEach(function (c) {
      var d = submissionDateOnly(c);
      if (!d) return;
      if (!min || d < min) min = d;
      if (!max || d > max) max = d;
    });
    if (!min || !max) return null;
    var minMs = isoToMs(min);
    var maxMs = isoToMs(max);
    return { min: min, max: max, minMs: minMs, maxMs: maxMs, maxIndex: Math.round((maxMs - minMs) / 86400000) };
  }

  function dateToIndex(day) {
    if (!dateBounds || !day) return null;
    var ms = isoToMs(day);
    if (isNaN(ms)) return null;
    var idx = Math.round((ms - dateBounds.minMs) / 86400000);
    return Math.max(0, Math.min(dateBounds.maxIndex, idx));
  }

  function indexToDate(index) {
    return msToIso(dateBounds.minMs + index * 86400000);
  }

  function updateRangeFill() {
    var fromRange = $('#dateFromRange');
    var toRange = $('#dateToRange');
    var max = Number(fromRange.max) || 1;
    var f = Number(fromRange.value);
    var t = Number(toRange.value);
    var pctF = max ? (f / max) * 100 : 0;
    var pctT = max ? (t / max) * 100 : 100;
    var fill = $('#rangeFill');
    fill.style.left = pctF + '%';
    fill.style.width = Math.max(0, pctT - pctF) + '%';
  }

  // When the two thumbs overlap, keep the one that can still move on top so
  // either handle stays draggable.
  function refreshSliderZIndex() {
    var fromRange = $('#dateFromRange');
    var toRange = $('#dateToRange');
    var f = Number(fromRange.value);
    var t = Number(toRange.value);
    var max = Number(toRange.max) || 0;
    if (f === t) {
      var fromOnTop = t >= max;
      fromRange.style.zIndex = fromOnTop ? 6 : 4;
      toRange.style.zIndex = fromOnTop ? 4 : 6;
    } else {
      fromRange.style.zIndex = 4;
      toRange.style.zIndex = 5;
    }
  }

  // Reads the slider handles back into the filter, the From/To inputs and the
  // table. Handles at the extremes mean "open-ended".
  function applyRangeFilter() {
    if (!dateBounds) return;
    var fromRange = $('#dateFromRange');
    var toRange = $('#dateToRange');
    var f = Number(fromRange.value);
    var t = Number(toRange.value);
    if (f > t) f = t;
    if (t < f) t = f;
    fromRange.value = f;
    toRange.value = t;
    filter.from = f <= 0 ? '' : indexToDate(f);
    filter.to = t >= Number(toRange.max) ? '' : indexToDate(t);
    $('#dateFrom').value = filter.from;
    $('#dateTo').value = filter.to;
    updateRangeFill();
    refreshSliderZIndex();
    renderTable();
  }

  // Syncs the From/To inputs and the slider with the current filter & data.
  function renderDateControls() {
    dateBounds = computeDateBounds();

    var fromInput = $('#dateFrom');
    var toInput = $('#dateTo');
    var slider = $('#dateRangeSlider');

    // Drop any filtered dates that no longer sit inside the data's range.
    if (dateBounds) {
      if (filter.from && (filter.from < dateBounds.min || filter.from > dateBounds.max)) filter.from = '';
      if (filter.to && (filter.to < dateBounds.min || filter.to > dateBounds.max)) filter.to = '';
    }

    fromInput.value = filter.from || '';
    toInput.value = filter.to || '';

    if (!dateBounds || dateBounds.maxIndex <= 0) {
      slider.hidden = true;
      return;
    }

    slider.hidden = false;

    var fromRange = $('#dateFromRange');
    var toRange = $('#dateToRange');
    fromRange.min = 0;
    fromRange.max = dateBounds.maxIndex;
    toRange.min = 0;
    toRange.max = dateBounds.maxIndex;

    var f = filter.from ? dateToIndex(filter.from) : 0;
    var t = filter.to ? dateToIndex(filter.to) : dateBounds.maxIndex;
    if (f == null) f = 0;
    if (t == null) t = dateBounds.maxIndex;
    if (f > t) f = t;
    fromRange.value = f;
    toRange.value = t;

    updateRangeFill();
    refreshSliderZIndex();
  }

  function getFiltered() {
    var q = filter.query.trim().toLowerCase();
    return candidates
      .filter(function (c) {
        if (filter.status !== 'All' && c.status !== filter.status) return false;
        if (filter.month !== 'All' && submissionMonth(c) !== filter.month) return false;
        if (!inDateRange(c, filter.from, filter.to)) return false;
        if (q) {
          var hay = (c.name + ' ' + (c.jobPost || '') + ' ' + c.email + ' ' + c.phone).toLowerCase();
          if (hay.indexOf(q) === -1) return false;
        }
        return true;
      })
      .sort(function (a, b) {
        if (filter.sort === 'name-asc' || filter.sort === 'name-desc') {
          var byName = String(a.name || '').localeCompare(String(b.name || ''), undefined, { sensitivity: 'base' });
          return filter.sort === 'name-asc' ? byName : -byName;
        }
        // Sort by submission date, then by the time the record was added.
        var ka = (a.submissionDate || '') + '|' + (a.createdAt || '');
        var kb = (b.submissionDate || '') + '|' + (b.createdAt || '');
        var cmp = ka < kb ? -1 : ka > kb ? 1 : 0;
        return filter.sort === 'submitted-asc' ? cmp : -cmp;
      });
  }

  function interviewText(c) {
    if (c.interviewDate && c.interviewTime) return formatDateOnly(c.interviewDate) + ' · ' + c.interviewTime;
    if (c.interviewDate) return formatDateOnly(c.interviewDate);
    if (c.interviewTime) return c.interviewTime;
    return '—';
  }

  // Combines the interview date (yyyy-mm-dd) and time (HH:MM) into a Date.
  function interviewDateTime(c) {
    if (!c.interviewDate || !c.interviewTime) return null;
    var d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(c.interviewDate);
    var t = /^(\d{1,2}):(\d{2})$/.exec(c.interviewTime);
    if (!d || !t) return null;
    var dt = new Date(Number(d[1]), Number(d[2]) - 1, Number(d[3]), Number(t[1]), Number(t[2]));
    return isNaN(dt.getTime()) ? null : dt;
  }

  function relativeTime(dt) {
    var min = Math.round((dt.getTime() - Date.now()) / 60000);
    var abs = Math.abs(min);
    if (abs < 1) return 'now';
    if (abs < 60) return min > 0 ? 'in ' + abs + ' min' : abs + ' min ago';
    var hrs = Math.round(abs / 60);
    if (hrs < 24) return min > 0 ? 'in ' + hrs + ' hr' : hrs + ' hr ago';
    var days = Math.round(hrs / 24);
    return (min > 0 ? 'in ' : '') + days + ' day' + (days === 1 ? '' : 's') + (min < 0 ? ' ago' : '');
  }

  // Candidates with a scheduled interview, soonest first (rejected ones ignored).
  function upcomingInterviews() {
    return candidates
      .filter(function (c) {
        return c.status !== 'Rejected' && interviewDateTime(c);
      })
      .sort(function (a, b) {
        return interviewDateTime(a) - interviewDateTime(b);
      });
  }

  // An in-place status control: renders as the status badge but drops down to
  // change it without opening the edit form.
  function statusSelectHtml(c) {
    // When an interview level is tagged, show it on the badge (e.g. "L1 Interview")
    // while the underlying value stays "Interview".
    var badgeLabel = c.status === 'Interview' && c.interviewLevel ? c.interviewLevel : null;
    var options = STATUSES.map(function (s) {
      var label = s === c.status && badgeLabel ? badgeLabel : s;
      return '<option value="' + s + '"' + (s === c.status ? ' selected' : '') + '>' + esc(label) + '</option>';
    }).join('');
    var classes = 'badge status-select badge-' + esc(c.status);
    return (
      '<select class="' + classes + '" data-role="status" data-id="' + c.id +
      '" aria-label="Change status">' + options + '</select>'
    );
  }

  // Explains an empty table by naming whichever filters are still active, so an
  // empty result never looks like a broken filter.
  function emptyStateHtml() {
    if (!candidates.length) {
      return (
        '<p class="empty-title">No candidates yet.</p>' +
        '<p class="empty-sub">Upload a resume above to add your first candidate.</p>'
      );
    }

    var active = [];
    if (filter.status !== 'All') active.push('status "' + filter.status + '"');
    if (filter.month !== 'All') active.push('submitted in ' + monthLabel(filter.month));
    if (filter.from || filter.to) {
      active.push(
        'submitted ' + (filter.from ? formatDateOnly(filter.from) : 'earliest') +
        ' \u2192 ' + (filter.to ? formatDateOnly(filter.to) : 'latest')
      );
    }
    if (filter.query.trim()) active.push('matching "' + filter.query.trim() + '"');

    if (!active.length) {
      return (
        '<p class="empty-title">No candidates to show.</p>' +
        '<p class="empty-sub">Upload a resume above or adjust the filters.</p>'
      );
    }

    return (
      '<p class="empty-title">No matching candidates.</p>' +
      '<p class="empty-sub">No candidates with ' + esc(active.join(' and ')) +
      '. Use Reset to clear the filters.</p>'
    );
  }

  function renderTable() {
    var list = getFiltered();
    $('#countLabel').textContent = 'Showing ' + list.length + ' of ' + candidates.length;
    $('#exportBtn').disabled = list.length === 0;

    var wrap = $('#tableWrap');
    if (list.length === 0) {
      wrap.innerHTML = '<div class="empty">' + emptyStateHtml() + '</div>';
      return;
    }

    var rows = list
      .map(function (c) {
        var exp = c.experienceYears
          ? esc(c.experienceYears) + ' yr' + (Number(c.experienceYears) === 1 ? '' : 's')
          : '—';
        var resumeTag = c.resumeFileName
          ? '<div class="resume-tag" title="' + esc(c.resumeFileName) + '">📄 ' + esc(c.resumeFileName) + '</div>'
          : '';
        return (
          '<tr>' +
          '<td><div class="cand-name">' + esc(c.name || 'Unnamed candidate') + '</div>' +
          '<div class="cand-sub">' + esc(c.email || '—') + '</div>' + resumeTag + '</td>' +
          '<td>' + esc(c.jobPost || '—') + '</td>' +
          '<td>' + esc(c.phone || '—') + '</td>' +
          '<td>' + exp + '</td>' +
          '<td>' + statusSelectHtml(c) + '</td>' +
          '<td>' + esc(interviewText(c)) + '</td>' +
          '<td>' + esc(c.submissionDate ? formatDateOnly(c.submissionDate) : '—') + '</td>' +
          '<td class="muted">' + esc(formatDateTime(c.createdAt)) + '</td>' +
          '<td><div class="row-actions">' +
          '<button class="mini-btn" data-action="edit" data-id="' + c.id + '">Edit</button>' +
          '<button class="mini-btn danger" data-action="delete" data-id="' + c.id + '">Delete</button>' +
          '</div></td>' +
          '</tr>'
        );
      })
      .join('');

    wrap.innerHTML =
      '<div class="table-card"><div class="table-scroll"><table><thead><tr>' +
      '<th>Candidate</th><th>Job Post</th><th>Phone</th><th>Experience</th><th>Status</th>' +
      '<th>Interview</th><th>Submitted</th><th>Added</th><th style="text-align:right">Actions</th>' +
      '</tr></thead><tbody>' + rows + '</tbody></table></div></div>';
  }

  // ----- upload / extraction ----------------------------------------------
  function setBusy(value) {
    busy = value;
    $('#dropzone').classList.toggle('busy', value);
    $('.dropzone-idle').hidden = value;
    $('.dropzone-busy').hidden = !value;
  }

  function showUploadError(message) {
    var el = $('#uploadError');
    if (message) {
      el.textContent = message;
      el.hidden = false;
    } else {
      el.hidden = true;
    }
  }

  function handleFile(file) {
    if (busy) return;
    showUploadError('');
    setBusy(true);

    extractText(file)
      .then(function (extracted) {
        var data = parseResumeText(extracted);
        openForm(null, {
          name: data.name || '',
          email: data.email || '',
          phone: data.phone || '',
          experienceYears: data.experienceYears != null ? String(data.experienceYears) : '',
          resumeFileName: file.name,
        });
        var found = [data.name, data.email, data.phone, data.experienceYears].filter(function (v) {
          return v !== null && v !== undefined && v !== '';
        }).length;
        if (found) toast('Detected ' + found + ' detail(s) from the resume — please review and save.');
        else toast('Could not detect details automatically — please fill them in.');
      })
      .catch(function (err) {
        showUploadError((err && err.message) || 'Something went wrong while reading the resume.');
      })
      .finally(function () {
        setBusy(false);
      });
  }

  function extractText(file) {
    var name = file.name.toLowerCase();
    if (name.endsWith('.pdf')) return extractPdfText(file);
    if (name.endsWith('.docx')) return extractDocxText(file);
    if (name.endsWith('.doc')) {
      return Promise.reject(new Error('Legacy .doc files are not supported. Please save the resume as .docx or PDF.'));
    }
    return Promise.reject(new Error('Unsupported file type. Please upload a PDF or DOCX resume.'));
  }

  function extractPdfText(file) {
    if (!window.pdfjsLib) return Promise.reject(new Error('PDF library failed to load. Check your internet connection.'));
    return file
      .arrayBuffer()
      .then(function (buffer) {
        return window.pdfjsLib.getDocument({ data: buffer }).promise;
      })
      .then(function (pdf) {
        var pages = [];
        var firstPageLines = [];
        var chain = Promise.resolve();
        for (var pageNo = 1; pageNo <= pdf.numPages; pageNo++) {
          (function (n) {
            chain = chain.then(function () {
              return pdf.getPage(n).then(function (page) {
                return page.getTextContent().then(function (content) {
                  var lines = groupPdfLines(content.items);
                  pages.push(
                    lines
                      .map(function (l) {
                        return l.text;
                      })
                      .join('\n')
                  );
                  if (n === 1) firstPageLines = lines;
                });
              });
            });
          })(pageNo);
        }
        return chain.then(function () {
          return {
            text: pages.join('\n\n'),
            // The name is usually the largest text near the top of page 1.
            nameHints: nameHintsFromLines(firstPageLines),
          };
        });
      });
  }

  // Groups PDF text items into visual lines using their vertical position,
  // then orders each line left-to-right so the words read correctly.
  function groupPdfLines(items) {
    var lines = [];
    (items || []).forEach(function (item) {
      var str = item.str;
      if (!str || !str.trim()) return;
      var t = item.transform || [1, 0, 0, 1, 0, 0];
      var y = t[5];
      var x = t[4];
      var size = Math.abs(t[3]) || item.height || 0;
      var line = null;
      // Items on the same baseline share a y within a small tolerance.
      for (var i = lines.length - 1; i >= 0 && i >= lines.length - 5; i--) {
        if (Math.abs(lines[i].y - y) <= Math.max(2, size * 0.4)) {
          line = lines[i];
          break;
        }
      }
      if (!line) {
        line = { y: y, size: 0, parts: [] };
        lines.push(line);
      }
      line.parts.push({ str: str, x: x, w: item.width || 0 });
      if (size > line.size) line.size = size;
    });

    lines.forEach(function (l) {
      l.parts.sort(function (a, b) {
        return a.x - b.x;
      });
      var joined = '';
      l.parts.forEach(function (p, idx) {
        if (idx > 0) {
          var prev = l.parts[idx - 1];
          var gap = p.x - (prev.x + (prev.w || 0));
          // A visible horizontal gap means a word break; otherwise the text
          // pieces are fragments of the same word and must be glued together.
          if (gap > Math.max(1, l.size * 0.22)) joined += ' ';
        }
        joined += p.str;
      });
      l.text = joined.replace(/\s+/g, ' ').trim();
    });

    lines.sort(function (a, b) {
      return b.y - a.y;
    });
    return lines.filter(function (l) {
      return l.text;
    });
  }

  // Candidate name suggestions: the largest-font lines near the top of page 1.
  function nameHintsFromLines(lines) {
    var top = (lines || []).slice(0, 14);
    if (!top.length) return [];
    var maxSize = top.reduce(function (max, l) {
      return Math.max(max, l.size || 0);
    }, 0);
    if (!maxSize) return [];
    return top
      .slice()
      .sort(function (a, b) {
        return (b.size || 0) - (a.size || 0);
      })
      .filter(function (l) {
        return (l.size || 0) >= maxSize * 0.85;
      })
      .map(function (l) {
        return l.text;
      });
  }

  function extractDocxText(file) {
    if (!window.mammoth) return Promise.reject(new Error('DOCX library failed to load. Check your internet connection.'));
    return file.arrayBuffer().then(function (buffer) {
      return window.mammoth.extractRawText({ arrayBuffer: buffer }).then(function (result) {
        return { text: result.value, nameHints: [] };
      });
    });
  }

  // ----- local resume parsing (no API key) ---------------------------------
  function parseResumeText(extracted) {
    var raw = typeof extracted === 'string' ? extracted : (extracted && extracted.text) || '';
    var hints = (extracted && extracted.nameHints) || [];
    var text = normaliseResumeText(raw);
    if (text.replace(/\s/g, '').length < 5) {
      throw new Error(
        'Could not read enough text from this file. If it is a scanned or image-only PDF, please type the details manually (or upload a text-based PDF/DOCX).'
      );
    }
    return {
      name: guessName(text, hints),
      email: guessEmail(text),
      phone: guessPhone(text),
      experienceYears: guessExperience(text),
    };
  }

  function normaliseResumeText(raw) {
    return String(raw || '')
      .replace(/\r\n?/g, '\n')
      .replace(/[\u00A0\u2000-\u200b\u202f\u205f\u3000\ufeff]/g, ' ')
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
      .replace(/[ \t]+/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  function guessEmail(text) {
    var m = text.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);
    return m ? m[0].replace(/[.,;:)]+$/, '') : null;
  }

  function normalisePhone(raw) {
    var cleaned = String(raw || '')
      .replace(/\s+/g, ' ')
      .replace(/^[\s(]+/, '')
      .replace(/[\s).\-]+$/, '')
      .trim();
    var digits = cleaned.replace(/\D/g, '');
    return digits.length >= 10 && digits.length <= 13 ? cleaned : null;
  }

  function guessPhone(text) {
    // Prefer a number that sits next to a phone label.
    var labelled = text.match(
      /(?:phone|mobile|cell|contact|telephone|tel|whatsapp)\s*(?:no\.?|number)?\s*[:.\-]?\s*(\+?\d[\d\s().\-]{7,}\d)/i
    );
    if (labelled) {
      var fromLabel = normalisePhone(labelled[1]);
      if (fromLabel) return fromLabel;
    }

    var re = /\+?\d[\d\s().-]{7,}\d/g;
    var best = null;
    var fallback = null;
    var m;
    while ((m = re.exec(text))) {
      var raw = m[0].replace(/\s+/g, ' ').trim();
      var digits = raw.replace(/\D/g, '');
      if (digits.length < 10 || digits.length > 13) continue;
      // Skip year spans such as "2019 - 2023".
      if (/^(19|20)\d{2}(19|20)\d{2}$/.test(digits)) continue;
      if (!fallback) fallback = raw;
      if (raw.charAt(0) === '+') {
        best = raw;
        break;
      }
    }
    return best || fallback;
  }

  function cleanNameLine(s) {
    return String(s || '')
      .replace(/^(?:full\s+name|candidate\s+name|name|candidate)\s*[:\-]\s*/i, '')
      .replace(/^[\s|•·–—,;:]+/, '')
      .replace(/[\s|•·–—,;:]+$/, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function guessName(text, hints) {
    // Normalise lines and also split header-style lines on common separators
    // (e.g. "PRIYA SHARMA | priya@email.com | +91 98765 43210").
    var lines = [];
    text.split('\n').forEach(function (rawLine) {
      var line = rawLine.replace(/\s+/g, ' ').trim();
      if (!line) return;
      line.split(/\s*[|•·–—]\s*/).forEach(function (part) {
        part = cleanNameLine(part);
        if (part) lines.push(part);
      });
    });

    var sectionSkip = /^(resume|curriculum vitae|cv|profile|summary|objective|about|contact|details|personal|education|skills|projects|experience|work|professional|employment|achievements|certifications|declaration|references|hobbies|languages|interests|activities|awards|publications|address|computer|technical|academic|name|email|phone|mobile)\b/i;
    var inlineSkip = /(resume|curriculum vitae|@|linkedin|github|http|www\.|\.com|\b(?:email|phone|mobile|telephone|address|dob|date of birth)\b)/i;
    var titles = /\b(engineer|developer|manager|analyst|designer|consultant|specialist|architect|intern|student|lead|administrator|executive|officer|scientist|accountant|recruiter|tester|programmer|teacher|nurse|doctor|assistant|associate|director|head|supervisor|technician|coordinator)\b/i;

    function looksLikeName(s, minWords) {
      if (!s) return false;
      if (s.length < 3 || s.length > 45) return false;
      if (/[\d@]/.test(s)) return false;
      if (inlineSkip.test(s)) return false;
      if (sectionSkip.test(s)) return false;
      if (titles.test(s)) return false;
      var words = s.split(' ').filter(Boolean);
      if (words.length < minWords || words.length > 4) return false;
      var allWordish = words.every(function (w) {
        return /^[A-Za-z][A-Za-z.'-]*$/.test(w);
      });
      if (!allWordish) return false;
      var capitalized = words.filter(function (w) {
        return /^[A-Z]/.test(w);
      }).length;
      // Typical names are Title Case; also accept a fully upper-case line.
      return capitalized === words.length || s === s.toUpperCase();
    }

    // (a) The largest-font line near the top of page 1 is usually the name.
    var hintList = (hints || []).map(cleanNameLine);
    var h;
    for (h = 0; h < hintList.length; h++) {
      if (looksLikeName(hintList[h], 2)) return hintList[h];
    }
    for (h = 0; h < hintList.length; h++) {
      if (looksLikeName(hintList[h], 1)) return hintList[h];
    }

    var scan = lines.slice(0, 30);
    // Prefer 2–4 word names (the usual case); fall back to single-word names.
    for (var i = 0; i < scan.length; i++) {
      if (looksLikeName(scan[i], 2)) return scan[i];
    }
    for (var k = 0; k < scan.length; k++) {
      if (looksLikeName(scan[k], 1)) return scan[k];
    }

    // Handle "Last, First" / "Last, First Middle" formats.
    for (var j = 0; j < scan.length; j++) {
      var m = /^([A-Za-z][A-Za-z.'-]+),\s*([A-Za-z][A-Za-z.'-]+(?:\s+[A-Za-z][A-Za-z.'-]+)?)$/.exec(scan[j]);
      if (m && !inlineSkip.test(scan[j]) && !titles.test(scan[j])) return m[2] + ' ' + m[1];
    }
    return null;
  }

  function guessExperience(text) {
    // Explicit statements like "5 years of experience" / "7+ yrs".
    var explicit = text.match(
      /(\d{1,2}(?:\.\d+)?)\s*\+?\s*(?:years?|yrs?)\s*(?:of\s*)?(?:professional\s*|work\s*|relevant\s*|total\s*|overall\s*)?(?:experience|exp)?/i
    );
    var withKeyword = text.match(
      /(\d{1,2}(?:\.\d+)?)\s*\+?\s*(?:years?|yrs?)[\s\S]{0,20}?(?:experience|exp)\b/i
    );
    if (withKeyword) return Number(withKeyword[1]);
    if (explicit && /\d/.test(explicit[1])) {
      var val = Number(explicit[1]);
      if (val > 0 && val <= 60) return val;
    }
    return experienceFromDateRanges(text);
  }

  function experienceFromDateRanges(text) {
    var MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
    var now = new Date();
    var nowY = now.getFullYear();
    var nowM = now.getMonth() + 1;

    function monthOf(token) {
      if (!token) return null;
      var key = token.trim().toLowerCase().slice(0, 3);
      return MONTHS[key] || null;
    }

    var re = /((?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+)?(\d{4})\s*(?:-|–|—|to|until|till)\s*((?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+)?(\d{4}|present|current|now|today|till\s*date)/gi;

    var totalMonths = 0;
    var found = false;
    var m;
    while ((m = re.exec(text))) {
      var startM = monthOf(m[1]) || 1;
      var startY = parseInt(m[2], 10);
      var endWord = (m[4] || '').toLowerCase();
      var endY;
      var endM;
      if (/present|current|now|today|till/.test(endWord)) {
        endY = nowY;
        endM = nowM;
      } else {
        endY = parseInt(m[4], 10);
        endM = monthOf(m[3]) || startM;
      }
      if (startY < 1975 || startY > nowY) continue;
      if (endY > nowY) endY = nowY;
      if (endY < startY) continue;
      var diff = endY * 12 + endM - (startY * 12 + startM);
      if (diff > 0) {
        totalMonths += diff;
        found = true;
      }
    }

    if (!found) return null;
    var years = Math.round((totalMonths / 12) * 10) / 10;
    if (years > 60) years = 60;
    return years > 0 ? years : null;
  }

  // ----- candidate form ----------------------------------------------------
  function openForm(candidate, prefill) {
    editingId = candidate ? candidate.id : null;
    $('#formTitle').textContent = candidate ? 'Edit candidate' : 'New candidate';
    $('#formSubtitle').textContent = candidate
      ? 'Update submission details and status.'
      : 'Review the detected details and add the rest.';
    $('#formSubmit').textContent = candidate ? 'Save changes' : 'Add candidate';

    var data = candidate ||
      Object.assign(
        {
          name: '', jobPost: '', email: '', phone: '', experienceYears: '',
          status: 'Process', submissionDate: todayStr(), interviewDate: '', interviewTime: '', notes: '', resumeFileName: '',
        },
        prefill || {}
      );

    prefillResume = data.resumeFileName || '';
    $('#f_name').value = data.name || '';
    $('#f_jobPost').value = data.jobPost || '';
    $('#f_email').value = data.email || '';
    $('#f_phone').value = data.phone || '';
    $('#f_exp').value = data.experienceYears || '';
    $('#f_status').value = data.status || 'Process';
    $('#f_subDate').value = data.submissionDate || todayStr();
    $('#f_idate').value = data.interviewDate || '';
    $('#f_itime').value = data.interviewTime || '';
    $('#f_notes').value = data.notes || '';

    var note = $('#formResumeNote');
    if (prefillResume) {
      note.textContent = '📄 Resume: ' + prefillResume;
      note.hidden = false;
    } else {
      note.hidden = true;
    }

    $('#formError').hidden = true;
    showModal('#formModal');
  }

  function closeForm() {
    hideModal('#formModal');
    editingId = null;
    prefillResume = '';
  }

  function submitForm(event) {
    event.preventDefault();
    var name = $('#f_name').value.trim();
    var errorEl = $('#formError');
    if (!name) {
      errorEl.textContent = 'Candidate name is required.';
      errorEl.hidden = false;
      return;
    }

    var data = {
      name: name,
      jobPost: $('#f_jobPost').value.trim(),
      email: $('#f_email').value.trim(),
      phone: $('#f_phone').value.trim(),
      experienceYears: $('#f_exp').value.trim(),
      status: $('#f_status').value,
      submissionDate: $('#f_subDate').value || todayStr(),
      interviewDate: $('#f_idate').value,
      interviewTime: $('#f_itime').value,
      notes: $('#f_notes').value.trim(),
      resumeFileName: prefillResume,
    };

    var now = new Date().toISOString();
    if (editingId) {
      candidates = candidates.map(function (c) {
        return c.id === editingId ? Object.assign({}, c, data, { updatedAt: now }) : c;
      });
      toast('Candidate updated.');
    } else {
      candidates = [Object.assign({ id: uid(), createdAt: now, updatedAt: now }, data)].concat(candidates);
      toast('Candidate added.');
    }
    save(STORAGE_KEY, candidates);
    closeForm();
    render();
  }

  function deleteCandidate(id) {
    var target = candidates.filter(function (c) {
      return c.id === id;
    })[0];
    if (!target) return;
    if (!window.confirm('Delete ' + (target.name || 'this candidate') + '? This cannot be undone.')) return;
    candidates = candidates.filter(function (c) {
      return c.id !== id;
    });
    save(STORAGE_KEY, candidates);
    toast('Candidate deleted.');
    render();
  }

  // Quick status change straight from the candidate table.
  function setStatus(id, status) {
    var target = candidates.filter(function (c) {
      return c.id === id;
    })[0];
    if (!target || target.status === status) return;
    target.status = status;
    target.updatedAt = new Date().toISOString();
    save(STORAGE_KEY, candidates);
    toast((target.name || 'Candidate') + ' moved to ' + status + '.');
    render();
  }

  // ----- interview level tagging -------------------------------------------
  // Hovering the "Interview" status badge reveals a tiny box to tag the
  // interview level (L1 / L2). The candidate status is left unchanged.
  function findCandidate(id) {
    return candidates.filter(function (c) {
      return c.id === id;
    })[0];
  }

  function showLevelPopup(sel) {
    cancelLevelHide();
    var popup = $('#levelPopup');
    var id = sel.getAttribute('data-id');
    levelPopupId = id;
    var target = findCandidate(id);
    var current = (target && target.interviewLevel) || '';
    Array.prototype.forEach.call(popup.querySelectorAll('.level-choice'), function (btn) {
      btn.classList.toggle('is-selected', btn.getAttribute('data-level') === current);
    });
    popup.hidden = false;
    var rect = sel.getBoundingClientRect();
    var left = Math.min(rect.left, window.innerWidth - popup.offsetWidth - 8);
    popup.style.left = Math.max(8, left) + 'px';
    var top = rect.bottom + 6;
    if (top + popup.offsetHeight > window.innerHeight - 8) {
      top = Math.max(8, rect.top - popup.offsetHeight - 6); // flip above the badge
    }
    popup.style.top = top + 'px';
  }

  function hideLevelPopup() {
    var popup = $('#levelPopup');
    if (popup) popup.hidden = true;
    levelPopupId = null;
  }

  function cancelLevelHide() {
    clearTimeout(levelHideTimer);
  }
  function scheduleLevelHide() {
    cancelLevelHide();
    levelHideTimer = setTimeout(hideLevelPopup, 180);
  }

  function setInterviewLevel(id, level) {
    var target = findCandidate(id);
    if (!target || target.interviewLevel === level) return;
    target.interviewLevel = level;
    target.updatedAt = new Date().toISOString();
    save(STORAGE_KEY, candidates);
    toast((target.name || 'Candidate') + ' tagged as ' + level + '.');
    render();
  }

  function editCandidate(id) {
    var candidate = candidates.filter(function (c) {
      return c.id === id;
    })[0];
    if (candidate) openForm(candidate, null);
  }

  // ----- modal helpers -----------------------------------------------------
  function showModal(sel) {
    $(sel).hidden = false;
  }
  function hideModal(sel) {
    $(sel).hidden = true;
  }

  // ----- excel export ------------------------------------------------------
  function exportExcel(monthOverride, rangeOverride) {
    // When used directly as a click listener the first argument is the event,
    // so only treat it as a month when it is actually a string.
    var month = typeof monthOverride === 'string' ? monthOverride : null;
    var range = rangeOverride && typeof rangeOverride === 'object' ? rangeOverride : null;
    // A month override ignores the Candidates-view filters and exports just that
    // month ('All' = every record); an optional range narrows it further.
    var list;
    if (month === 'All') {
      list = candidates.slice();
    } else if (month) {
      list = candidates.filter(function (c) {
        return submissionMonth(c) === month;
      });
    } else {
      list = getFiltered();
    }
    if (range && (range.from || range.to)) {
      list = list.filter(function (c) {
        return inDateRange(c, range.from, range.to);
      });
    }
    if (!list.length) {
      toast('No candidates to export for this selection.');
      return;
    }
    if (!window.XLSX) {
      toast('Excel library failed to load. Check your internet connection.');
      return;
    }

    var columns = [
      ['Name', function (c) { return c.name; }],
      ['Job Post', function (c) { return c.jobPost; }],
      ['Email', function (c) { return c.email; }],
      ['Phone', function (c) { return c.phone; }],
      ['Experience (Years)', function (c) {
        return c.experienceYears === '' || c.experienceYears == null ? '' : Number(c.experienceYears);
      }],
      ['Status', function (c) { return c.status; }],
      ['Submission Date', function (c) { return c.submissionDate; }],
      ['Interview Date', function (c) { return c.interviewDate; }],
      ['Interview Time', function (c) { return c.interviewTime; }],
      ['Notes', function (c) { return c.notes; }],
      ['Resume File', function (c) { return c.resumeFileName; }],
      ['Added On', function (c) { return formatDateTime(c.createdAt); }],
    ];

    var rows = list.map(function (c) {
      var row = {};
      columns.forEach(function (col) {
        row[col[0]] = col[1](c) || '';
      });
      return row;
    });

    var sheet = XLSX.utils.json_to_sheet(rows, {
      header: columns.map(function (col) {
        return col[0];
      }),
    });
    sheet['!cols'] = columns.map(function (col) {
      return { wch: Math.max(col[0].length + 2, 14) };
    });

    var workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, sheet, 'Candidates');
    var rangeActive = range && (range.from || range.to);
    var suffix;
    if (month && month !== 'All') suffix = month;
    else if (rangeActive) suffix = (range.from || 'start') + '_to_' + (range.to || 'end');
    else if (filter.month !== 'All') suffix = filter.month;
    else if (filter.from || filter.to) suffix = (filter.from || 'start') + '_to_' + (filter.to || 'end');
    else suffix = new Date().toISOString().slice(0, 10);
    XLSX.writeFile(workbook, 'candidates-' + suffix + '.xlsx');
    toast('Exported ' + list.length + ' candidate(s) to Excel.');
  }

  // ----- interview reminders (text alert + bell) ---------------------------
  var REMINDER_LEAD_MIN = 30; // alert this many minutes before an interview
  var SOUND_KEY = 'candidate-dashboard:sound:v1';
  var soundOn = load(SOUND_KEY, true) !== false;
  var audioCtx = null;
  var firedAlerts = {};
  var alertTimer = null;

  function ensureAudio() {
    try {
      if (!audioCtx) {
        var AC = window.AudioContext || window.webkitAudioContext;
        if (AC) audioCtx = new AC();
      }
      if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
    } catch (e) {
      /* audio not available */
    }
    return audioCtx;
  }

  function ringBell(force) {
    if (!soundOn && !force) return;
    var ctx = ensureAudio();
    if (!ctx) return;
    var start = ctx.currentTime + 0.02;
    [880, 1174.66].forEach(function (freq, i) {
      var osc = ctx.createOscillator();
      var gain = ctx.createGain();
      var at = start + i * 0.18;
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(0.28, at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.55);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(at);
      osc.stop(at + 0.6);
    });
  }

  function browserNotify(list) {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    list.forEach(function (c) {
      try {
        new Notification('Interview reminder: ' + (c.name || 'Candidate'), { body: interviewText(c) });
      } catch (e) {
        /* ignore */
      }
    });
  }

  function showAlert(list) {
    var lines = list
      .map(function (c) {
        return (
          '<strong>' + esc(c.name || 'Candidate') + '</strong> — ' + esc(interviewText(c)) +
          ' <span class="muted">(' + esc(relativeTime(interviewDateTime(c))) + ')</span>'
        );
      })
      .join('<br>');
    $('#alertBarText').innerHTML =
      '🔔 Interview reminder' + (list.length > 1 ? ' (' + list.length + ')' : '') + ':<br>' + lines;
    $('#alertBar').hidden = false;
    clearTimeout(alertTimer);
    alertTimer = setTimeout(dismissAlert, 60000);
  }

  function dismissAlert() {
    clearTimeout(alertTimer);
    $('#alertBar').hidden = true;
  }

  function checkReminders() {
    var now = Date.now();
    var due = [];
    upcomingInterviews().forEach(function (c) {
      var diffMin = (interviewDateTime(c).getTime() - now) / 60000;
      if (diffMin > REMINDER_LEAD_MIN || diffMin < -5) return;
      var key = c.id + '@' + c.interviewDate + ' ' + c.interviewTime;
      if (firedAlerts[key]) return;
      firedAlerts[key] = true;
      due.push(c);
    });
    if (due.length) {
      ringBell(false);
      showAlert(due);
      browserNotify(due);
    }
    renderBell();
  }

  function renderBell() {
    var now = Date.now();
    var soon = upcomingInterviews().filter(function (c) {
      var t = interviewDateTime(c).getTime();
      return t >= now && t - now <= 24 * 60 * 60 * 1000;
    }).length;
    var badge = $('#bellBadge');
    badge.textContent = soon;
    badge.hidden = soon === 0;
    $('#bellBtn').classList.toggle('has-reminder', soon > 0);
  }

  function renderReminderPanel() {
    var now = Date.now();
    var list = upcomingInterviews().filter(function (c) {
      return interviewDateTime(c).getTime() >= now - 60000;
    });

    var html =
      '<div class="reminder-panel-head"><strong>Interview reminders</strong>' +
      '<button type="button" class="mini-btn" id="reminderClose">Close</button></div>';

    if (!list.length) {
      html +=
        '<p class="reminder-empty">No upcoming interviews. Add an interview date &amp; time to a candidate to get reminders.</p>';
    } else {
      html += '<ul class="reminder-list">';
      list.forEach(function (c) {
        html +=
          '<li><div class="reminder-name">' + esc(c.name || 'Candidate') + '</div>' +
          '<div class="reminder-time">' + esc(formatDateOnly(c.interviewDate)) + ' · ' + esc(c.interviewTime) +
          ' <span class="muted">(' + esc(relativeTime(interviewDateTime(c))) + ')</span></div></li>';
      });
      html += '</ul>';
    }

    html +=
      '<div class="reminder-foot">' +
      '<label class="switch"><input type="checkbox" id="soundToggle"' + (soundOn ? ' checked' : '') + '> Bell sound</label>' +
      '<button type="button" class="mini-btn" id="testBellBtn">Test bell</button>' +
      '<button type="button" class="mini-btn" id="enableNotifyBtn">Enable browser alerts</button>' +
      '</div>';

    var panel = $('#reminderPanel');
    panel.innerHTML = html;
    panel.hidden = false;

    $('#reminderClose').addEventListener('click', function () {
      panel.hidden = true;
    });
    $('#soundToggle').addEventListener('change', function (e) {
      soundOn = e.target.checked;
      save(SOUND_KEY, soundOn);
      if (soundOn) ringBell(true);
    });
    $('#testBellBtn').addEventListener('click', function () {
      ensureAudio();
      ringBell(true);
    });
    $('#enableNotifyBtn').addEventListener('click', enableBrowserAlerts);
  }

  function enableBrowserAlerts() {
    if (!('Notification' in window)) {
      toast('Browser notifications are not supported in this browser.');
      return;
    }
    Notification.requestPermission().then(function (perm) {
      toast(perm === 'granted' ? 'Browser alerts enabled.' : 'Browser alerts were not enabled.');
    });
  }

  // ----- view routing ------------------------------------------------------
  function switchView(name) {
    if (!VIEWS[name]) return;
    currentView = name;
    document.querySelectorAll('.view').forEach(function (v) {
      v.hidden = v.getAttribute('data-view') !== name;
    });
    $('#pageTitle').textContent = VIEWS[name].title;
    $('#pageSubtitle').textContent = VIEWS[name].subtitle;
    document.querySelectorAll('#sidebarNav .nav-item').forEach(function (btn) {
      btn.classList.toggle('active', btn.getAttribute('data-view') === name);
    });
    $('#appShell').classList.remove('nav-open');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    render();
  }

  // ----- events ------------------------------------------------------------
  function init() {
    var dropzone = $('#dropzone');
    var fileInput = $('#fileInput');

    // Sidebar navigation + mobile drawer.
    document.querySelectorAll('#sidebarNav .nav-item').forEach(function (btn) {
      btn.addEventListener('click', function () {
        switchView(btn.getAttribute('data-view'));
      });
    });
    document.querySelectorAll('[data-goto]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        switchView(btn.getAttribute('data-goto'));
      });
    });

    // Dashboard KPI tiles — click a status tile to see those candidates.
    $('#kpiRow').addEventListener('click', function (e) {
      var tile = e.target.closest('.kpi-clickable');
      if (!tile) return;
      var status = tile.getAttribute('data-filter-status');
      filter.status = status;
      $('#statusFilter').value = status;
      switchView('candidates');
      toast(status === 'All' ? 'Showing all candidates.' : 'Showing ' + status + ' candidates.');
    });
    $('#menuToggle').addEventListener('click', function () {
      $('#appShell').classList.toggle('nav-open');
    });
    $('#sidebarScrim').addEventListener('click', function () {
      $('#appShell').classList.remove('nav-open');
    });

    // Reminder controls (sidebar).
    var sideToggle = $('#soundToggleSide');
    sideToggle.checked = soundOn;
    sideToggle.addEventListener('change', function (e) {
      soundOn = e.target.checked;
      save(SOUND_KEY, soundOn);
      if (soundOn) ringBell(true);
    });
    $('#testBellBtnSide').addEventListener('click', function () {
      ensureAudio();
      ringBell(true);
    });
    $('#enableNotifyBtnSide').addEventListener('click', enableBrowserAlerts);

    // Interviews view filter.
    $('#interviewRange').addEventListener('change', function (e) {
      interviewRange = e.target.value;
      renderInterviews();
    });

    // Reports view.
    $('#reportMonth').addEventListener('change', function (e) {
      reportMonth = e.target.value;
    });
    $('#reportExportBtn').addEventListener('click', function () {
      exportExcel(reportMonth, { from: $('#reportFrom').value, to: $('#reportTo').value });
    });

    dropzone.addEventListener('click', function () {
      if (!busy) fileInput.click();
    });
    dropzone.addEventListener('keydown', function (e) {
      if ((e.key === 'Enter' || e.key === ' ') && !busy) {
        e.preventDefault();
        fileInput.click();
      }
    });
    ['dragenter', 'dragover'].forEach(function (evt) {
      dropzone.addEventListener(evt, function (e) {
        e.preventDefault();
        dropzone.classList.add('dragover');
      });
    });
    ['dragleave', 'dragend'].forEach(function (evt) {
      dropzone.addEventListener(evt, function () {
        dropzone.classList.remove('dragover');
      });
    });
    dropzone.addEventListener('drop', function (e) {
      e.preventDefault();
      dropzone.classList.remove('dragover');
      var file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (file) handleFile(file);
    });
    fileInput.addEventListener('change', function () {
      if (fileInput.files && fileInput.files[0]) handleFile(fileInput.files[0]);
      fileInput.value = '';
    });

    $('#searchInput').addEventListener('input', function (e) {
      filter.query = e.target.value;
      renderTable();
    });
    $('#statusFilter').addEventListener('change', function (e) {
      filter.status = e.target.value;
      renderTable();
    });
    $('#monthFilter').addEventListener('change', function (e) {
      filter.month = e.target.value;
      renderTable();
    });
    // Submission date range — From/To inputs stay in sync with the slider.
    $('#dateFrom').addEventListener('change', function (e) {
      filter.from = e.target.value || '';
      if (filter.from && filter.to && filter.from > filter.to) filter.to = filter.from;
      renderDateControls();
      renderTable();
    });
    $('#dateTo').addEventListener('change', function (e) {
      filter.to = e.target.value || '';
      if (filter.from && filter.to && filter.to < filter.from) filter.from = filter.to;
      renderDateControls();
      renderTable();
    });
    $('#dateFromRange').addEventListener('input', applyRangeFilter);
    $('#dateToRange').addEventListener('input', applyRangeFilter);
    $('#sortSelect').addEventListener('change', function (e) {
      filter.sort = e.target.value;
      renderTable();
    });
    $('#resetBtn').addEventListener('click', function () {
      filter = { query: '', status: 'All', month: 'All', sort: 'submitted-desc', from: '', to: '' };
      $('#searchInput').value = '';
      $('#statusFilter').value = 'All';
      $('#monthFilter').value = 'All';
      $('#sortSelect').value = 'submitted-desc';
      renderDateControls();
      renderTable();
    });

    $('#exportBtn').addEventListener('click', exportExcel);
    $('#addManualBtn').addEventListener('click', function () {
      openForm(null, null);
    });

    $('#candidateForm').addEventListener('submit', submitForm);

    document.querySelectorAll('[data-close]').forEach(function (el) {
      el.addEventListener('click', function () {
        if (el.getAttribute('data-close') === 'form') closeForm();
      });
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !$('#formModal').hidden) closeForm();
    });

    $('#tableWrap').addEventListener('click', function (e) {
      var btn = e.target.closest('button[data-action]');
      if (!btn) return;
      var id = btn.getAttribute('data-id');
      if (btn.getAttribute('data-action') === 'edit') {
        editCandidate(id);
      } else if (btn.getAttribute('data-action') === 'delete') {
        deleteCandidate(id);
      }
    });

    ['#interviewsFull', '#upcomingList'].forEach(function (selector) {
      $(selector).addEventListener('click', function (e) {
        var btn = e.target.closest('button[data-action="edit"]');
        if (btn) editCandidate(btn.getAttribute('data-id'));
      });
    });

    $('#tableWrap').addEventListener('change', function (e) {
      var sel = e.target.closest('select[data-role="status"]');
      if (!sel) return;
      setStatus(sel.getAttribute('data-id'), sel.value);
    });

    // Hovering the "Interview" status badge reveals the L1 / L2 box; picking a
    // level tags the candidate without changing the status.
    $('#tableWrap').addEventListener('mouseover', function (e) {
      var sel = e.target.closest ? e.target.closest('select[data-role="status"]') : null;
      if (!sel || sel.value !== 'Interview') return;
      showLevelPopup(sel);
    });
    $('#tableWrap').addEventListener('mouseout', function (e) {
      var sel = e.target.closest ? e.target.closest('select[data-role="status"]') : null;
      if (!sel) return;
      var popup = $('#levelPopup');
      var to = e.relatedTarget;
      if (to && (to === popup || popup.contains(to))) return; // moving into the box
      scheduleLevelHide();
    });

    var levelPopupEl = $('#levelPopup');
    levelPopupEl.addEventListener('mouseenter', cancelLevelHide);
    levelPopupEl.addEventListener('mouseleave', scheduleLevelHide);
    levelPopupEl.addEventListener('click', function (e) {
      var btn = e.target.closest('.level-choice');
      if (!btn || !levelPopupId) return;
      setInterviewLevel(levelPopupId, btn.getAttribute('data-level'));
      hideLevelPopup();
    });

    $('#alertDismiss').addEventListener('click', dismissAlert);

    $('#bellBtn').addEventListener('click', function (e) {
      e.stopPropagation();
      var panel = $('#reminderPanel');
      if (panel.hidden) {
        renderReminderPanel();
      } else {
        panel.hidden = true;
      }
    });
    document.addEventListener('click', function (e) {
      var panel = $('#reminderPanel');
      if (panel && !panel.hidden && !e.target.closest('.bell-wrap')) panel.hidden = true;
    });

    // Browsers only allow sound after a user gesture — unlock audio on first click.
    document.addEventListener('click', function primeAudio() {
      if (soundOn) ensureAudio();
      document.removeEventListener('click', primeAudio);
    });

    render();
    checkReminders();
    setInterval(checkReminders, 30000);
  }

  document.addEventListener('DOMContentLoaded', init);
})();
