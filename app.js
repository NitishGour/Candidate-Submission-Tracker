/* Candidate Submission Dashboard — no-build, browser-only app.
   Data is stored in localStorage; resumes are parsed locally in the browser
   (no API key, no server required). */
(function () {
  'use strict';

  var STORAGE_KEY = 'candidate-dashboard:candidates:v1';
  var STATUSES = ['Process', 'Interviewed', 'Rejected', 'Selected'];

  var $ = function (sel) {
    return document.querySelector(sel);
  };

  // ----- state -------------------------------------------------------------
  var candidates = load(STORAGE_KEY, []);
  var filter = { query: '', status: 'All', month: 'All', sort: 'submitted-desc' };
  var editingId = null;
  var prefillResume = '';
  var busy = false;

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
    renderStats();
    renderMonthOptions();
    renderTable();
    renderBell();
  }

  function renderStats() {
    var counts = { Total: candidates.length };
    STATUSES.forEach(function (s) {
      counts[s] = candidates.filter(function (c) {
        return c.status === s;
      }).length;
    });
    var colors = {
      Total: '#1e293b',
      Process: '#2563eb',
      Interviewed: '#d97706',
      Rejected: '#e11d48',
      Selected: '#059669',
    };
    var order = ['Total'].concat(STATUSES);
    $('#stats').innerHTML = order
      .map(function (label) {
        return (
          '<div class="stat"><div class="label">' +
          label +
          '</div><div class="value" style="color:' +
          colors[label] +
          '">' +
          counts[label] +
          '</div></div>'
        );
      })
      .join('');
  }

  function renderMonthOptions() {
    var seen = {};
    candidates.forEach(function (c) {
      var k = submissionMonth(c);
      if (k) seen[k] = true;
    });
    var months = Object.keys(seen).sort().reverse();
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

  function getFiltered() {
    var q = filter.query.trim().toLowerCase();
    return candidates
      .filter(function (c) {
        if (filter.status !== 'All' && c.status !== filter.status) return false;
        if (filter.month !== 'All' && submissionMonth(c) !== filter.month) return false;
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

  function renderTable() {
    var list = getFiltered();
    $('#countLabel').textContent = 'Showing ' + list.length + ' of ' + candidates.length;
    $('#exportBtn').disabled = list.length === 0;

    var wrap = $('#tableWrap');
    if (list.length === 0) {
      wrap.innerHTML =
        '<div class="empty"><p class="empty-title">No candidates to show.</p>' +
        '<p class="empty-sub">Upload a resume above or adjust the filters.</p></div>';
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
          '<td><span class="badge badge-' + esc(c.status) + '">' + esc(c.status) + '</span></td>' +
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
      .then(function (text) {
        var data = parseResumeText(text);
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
        var chain = Promise.resolve();
        for (var pageNo = 1; pageNo <= pdf.numPages; pageNo++) {
          (function (n) {
            chain = chain.then(function () {
              return pdf.getPage(n).then(function (page) {
                return page.getTextContent().then(function (content) {
                  var text = '';
                  var lastY = null;
                  content.items.forEach(function (item) {
                    var str = item.str || '';
                    if (!str) return;
                    // Each text item carries a transform matrix; index 5 is the
                    // vertical position. A noticeable shift means a new line.
                    var y = item.transform ? item.transform[5] : null;
                    if (lastY !== null && y !== null && Math.abs(y - lastY) > 2) {
                      text += '\n';
                    }
                    text += str;
                    if (item.hasEOL) {
                      text += '\n';
                      lastY = null;
                    } else {
                      text += ' ';
                      if (y !== null) lastY = y;
                    }
                  });
                  pages.push(text);
                });
              });
            });
          })(pageNo);
        }
        return chain.then(function () {
          return pages.join('\n\n');
        });
      });
  }

  function extractDocxText(file) {
    if (!window.mammoth) return Promise.reject(new Error('DOCX library failed to load. Check your internet connection.'));
    return file.arrayBuffer().then(function (buffer) {
      return window.mammoth.extractRawText({ arrayBuffer: buffer }).then(function (result) {
        return result.value;
      });
    });
  }

  // ----- local resume parsing (no API key) ---------------------------------
  function parseResumeText(rawText) {
    var text = String(rawText || '').replace(/\r/g, '\n');
    if (text.replace(/\s/g, '').length < 5) {
      throw new Error('Could not read enough text from the resume. It may be a scanned/image-only file.');
    }
    return {
      name: guessName(text),
      email: guessEmail(text),
      phone: guessPhone(text),
      experienceYears: guessExperience(text),
    };
  }

  function guessEmail(text) {
    var m = text.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);
    return m ? m[0] : null;
  }

  function guessPhone(text) {
    var re = /\+?\d[\d\s().-]{7,}\d/g;
    var best = null;
    var fallback = null;
    var m;
    while ((m = re.exec(text))) {
      var raw = m[0].replace(/\s+/g, ' ').trim();
      var digits = raw.replace(/\D/g, '');
      if (digits.length < 10 || digits.length > 13) continue;
      if (!fallback) fallback = raw;
      if (raw.charAt(0) === '+') {
        best = raw;
        break;
      }
    }
    return best || fallback;
  }

  function guessName(text) {
    // Normalise lines and also split header-style lines on common separators
    // (e.g. "PRIYA SHARMA | priya@email.com | +91 98765 43210").
    var lines = [];
    text.split('\n').forEach(function (rawLine) {
      var line = rawLine.replace(/\s+/g, ' ').trim();
      if (!line) return;
      var parts = line.split(/\s*[|•·–—]\s*/);
      // If the split produced one part, keep the whole line; otherwise keep segments.
      parts.forEach(function (part) {
        part = part.trim();
        if (part) lines.push(part);
      });
    });

    var sectionSkip = /^(resume|curriculum vitae|cv|profile|summary|objective|about|contact|details|personal|education|skills|projects|experience|work|professional|employment|achievements|certifications|declaration|references|hobbies|languages|interests|activities|awards|publications|address|computer|technical|academic)\b/i;
    var inlineSkip = /(resume|curriculum vitae|@|linkedin|github|http|www\.|\.com)/i;
    var titles = /\b(engineer|developer|manager|analyst|designer|consultant|specialist|architect|intern|student|lead|administrator|executive|officer|scientist|accountant|recruiter|tester|programmer|teacher|nurse|doctor|assistant|associate|director|head|supervisor|technician|coordinator)\b/i;

    function looksLikeName(s, minWords) {
      if (s.length < 3 || s.length > 45) return false;
      if (/\d/.test(s)) return false;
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

  // ----- modal helpers -----------------------------------------------------
  function showModal(sel) {
    $(sel).hidden = false;
  }
  function hideModal(sel) {
    $(sel).hidden = true;
  }

  // ----- excel export ------------------------------------------------------
  function exportExcel() {
    var list = getFiltered();
    if (!list.length) return;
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
    var suffix = filter.month !== 'All' ? filter.month : new Date().toISOString().slice(0, 10);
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

  // ----- events ------------------------------------------------------------
  function init() {
    var dropzone = $('#dropzone');
    var fileInput = $('#fileInput');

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
    $('#sortSelect').addEventListener('change', function (e) {
      filter.sort = e.target.value;
      renderTable();
    });
    $('#resetBtn').addEventListener('click', function () {
      filter = { query: '', status: 'All', month: 'All', sort: 'submitted-desc' };
      $('#searchInput').value = '';
      $('#statusFilter').value = 'All';
      $('#monthFilter').value = 'All';
      $('#sortSelect').value = 'submitted-desc';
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
        var candidate = candidates.filter(function (c) {
          return c.id === id;
        })[0];
        if (candidate) openForm(candidate, null);
      } else if (btn.getAttribute('data-action') === 'delete') {
        deleteCandidate(id);
      }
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
