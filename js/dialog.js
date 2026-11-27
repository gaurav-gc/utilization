/* Client Utilization Export – the export dialog. */
(function () {
  'use strict';
  var Core = window.ExportCore;
  var Data = window.ExportData;
  var CONFIG = window.EXPORT_CENTER_CONFIG || {};

  var state = {
    dashboardName: '',
    entries: [],
    selected: {},
    active: null,
    cache: {},
    layout: 'long',
    format: 'xlsx',
    busy: false
  };

  var $ = function (id) { return document.getElementById(id); };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function setStatus(text, kind, spinning) {
    var el = $('status');
    el.className = 'status' + (kind ? ' ' + kind : '');
    el.innerHTML = (spinning ? '<span class="spinner"></span> ' : '') + esc(text || '');
  }

  // ---------------------------------------------------------------- list

  function renderList() {
    var q = $('search').value.trim().toLowerCase();
    var html = '', lastSection = null, shown = 0;
    state.entries.forEach(function (e) {
      if (q && (e.label + ' ' + e.description).toLowerCase().indexOf(q) < 0) return;
      if (e.section !== lastSection) { html += '<div class="section-h">' + esc(e.section) + '</div>'; lastSection = e.section; }
      shown++;
      html += '<div class="item' + (state.active === e.id ? ' active' : '') + '" data-id="' + esc(e.id) + '">' +
        '<input type="checkbox" aria-label="Include ' + esc(e.label) + '"' + (state.selected[e.id] ? ' checked' : '') + '>' +
        '<div><div class="lbl">' + esc(e.label) + '</div>' + (e.description ? '<div class="desc">' + esc(e.description) + '</div>' : '') + '</div></div>';
    });
    $('list').innerHTML = shown ? html : '<div class="empty">' + (state.entries.length ? 'No tables match “' + esc(q) + '”.' : 'This dashboard has no exportable tables.') + '</div>';
    updateFooter();
  }

  function selectedEntries() {
    return state.entries.filter(function (e) { return state.selected[e.id]; });
  }

  function updateFooter() {
    var n = selectedEntries().length;
    var csv = state.format === 'csv';
    var btn = $('download');
    btn.disabled = state.busy || n === 0 || (csv && n !== 1);
    btn.textContent = n === 0 ? 'Download' : csv ? 'Download CSV' : 'Download ' + n + ' table' + (n > 1 ? 's' : '');
    if (!state.busy) {
      if (csv && n > 1) setStatus('CSV holds one table – select one, or switch to Excel.', 'err');
      else if ($('status').classList.contains('err') && !(csv && n > 1)) setStatus('');
    }
  }

  // ---------------------------------------------------------------- preview

  function shape(entry, frame) {
    if (state.layout === 'wide' && entry.kind !== 'kpi' && entry.kind !== 'static' && !entry.longOnly) {
      return Core.toWide(frame, (CONFIG.columns || {}).periodColumns);
    }
    return frame;
  }

  async function preview(id) {
    var entry = state.entries.filter(function (e) { return e.id === id; })[0];
    if (!entry) return;
    state.active = id;
    renderList();
    $('prev-title').textContent = entry.label;
    $('prev-meta').textContent = '';
    $('prev-foot').classList.add('hidden');
    $('prev-body').innerHTML = '<div class="prev-hint"><span class="spinner"></span> Reading data…</div>';
    try {
      var res = await Data.loadEntry(entry, CONFIG, state.cache);
      if (state.active !== id) return; // user moved on
      var frame = shape(entry, res.frame);
      var max = 100;
      var head = '<tr>' + frame.columns.map(function (c) { return '<th>' + esc(c.name) + '</th>'; }).join('') + '</tr>';
      var body = frame.rows.slice(0, max).map(function (r) {
        return '<tr>' + r.map(function (cell, i) {
          var num = frame.columns[i].type === 'number';
          var v = cell == null ? '' : (cell.f !== '' && cell.f != null ? cell.f : (cell.n == null ? '' : cell.n));
          return '<td' + (num ? ' class="num"' : '') + '>' + esc(v) + '</td>';
        }).join('') + '</tr>';
      }).join('');
      $('prev-body').innerHTML = frame.rows.length
        ? '<table class="prev"><thead>' + head + '</thead><tbody>' + body + '</tbody></table>'
        : '<div class="prev-hint">No rows for the current filter selections.</div>';
      $('prev-meta').textContent = frame.rows.length.toLocaleString() + ' rows · ' + frame.columns.length + ' columns';
      var foot = (frame.rows.length > max ? 'Showing first ' + max + ' rows. ' : '') +
        'Values are shown as on the dashboard; Excel gets full-precision numbers. Source: ' +
        (res.sourceSheets.length > 2 ? res.sourceSheets.length + ' worksheets' : res.sourceSheets.join(', '));
      $('prev-foot').textContent = foot;
      $('prev-foot').classList.remove('hidden');
    } catch (e) {
      if (state.active !== id) return;
      $('prev-body').innerHTML = '<div class="prev-hint" style="color:var(--err)">' + esc(e.message || e) + '</div>';
    }
  }

  // ---------------------------------------------------------------- download

  async function download() {
    var chosen = selectedEntries();
    if (!chosen.length) return;
    state.busy = true; updateFooter();
    var started = new Date();
    var results = [], failures = [];
    try {
      for (var i = 0; i < chosen.length; i++) {
        setStatus('Reading ' + (i + 1) + ' of ' + chosen.length + ': ' + chosen[i].label + '…', '', true);
        try {
          var res = await Data.loadEntry(chosen[i], CONFIG, state.cache);
          results.push({ entry: chosen[i], res: res, frame: shape(chosen[i], res.frame) });
          (res.errors || []).forEach(function (m) { failures.push([chosen[i].label, m]); });
        } catch (e) {
          failures.push([chosen[i].label, e.message || String(e)]);
        }
      }
      if (!results.length) throw new Error('Nothing could be exported. ' + failures.map(function (f) { return f[1]; }).join('; '));

      var base = [CONFIG.workbook, state.dashboardName, Core.fileStamp(started)].filter(Boolean).join(' - ').replace(/[\\/:*?"<>|]/g, '');

      if (state.format === 'csv') {
        var r = results[0];
        saveBlob(new Blob([Core.frameToCsv(r.frame)], { type: 'text/csv;charset=utf-8' }), base + ' - ' + r.entry.label.replace(/[\\/:*?"<>|]/g, '') + '.csv');
      } else {
        setStatus('Building Excel file…', '', true);
        var wb = XLSX.utils.book_new();
        var used = {};
        var contents = [];
        results.forEach(function (x) {
          var tab = Core.safeSheetName(x.entry.label, used);
          XLSX.utils.book_append_sheet(wb, Core.frameToSheet(XLSX, x.frame), tab);
          contents.push([tab, x.entry.description || '', x.frame.rows.length, x.res.sourceSheets.join(', ')]);
        });
        if ($('about').checked) {
          var about = await buildAbout(started, contents, failures, results);
          XLSX.utils.book_append_sheet(wb, Core.infoSheet(XLSX, about), Core.safeSheetName('About this export', used));
        }
        XLSX.writeFile(wb, base + '.xlsx', { compression: true, cellDates: true });
      }

      var rows = results.reduce(function (a, x) { return a + x.frame.rows.length; }, 0);
      setStatus('Downloaded ' + results.length + ' table' + (results.length > 1 ? 's' : '') + ' (' + rows.toLocaleString() + ' rows)' +
        (failures.length ? ' – ' + failures.length + ' could not be read, see the About tab' : '') + '.', failures.length ? 'err' : 'ok');
    } catch (e) {
      setStatus(e.message || String(e), 'err');
    } finally {
      state.busy = false; updateFooter();
    }
  }

  async function buildAbout(started, contents, failures, results) {
    var colCfg = CONFIG.columns || {};
    var sheetNames = [];
    results.forEach(function (x) { sheetNames = sheetNames.concat(x.res.sourceSheets); });
    var params = await Data.collectParameters(CONFIG.readmeParameters);
    var filters = await Data.collectFilters(sheetNames, colCfg.dropColumns);

    var lines = [
      ['About this export'],
      [],
      ['Workbook', CONFIG.workbook || ''],
      ['Dashboard', state.dashboardName],
      ['Exported', started.toLocaleString()],
      ['Layout', state.layout === 'wide' ? 'Months as columns (Monthly Trend)' : 'One row per month'],
      ['Access', 'Contains only data your account is permitted to see, with the filters below applied.'],
      [],
      ['Contents'],
      ['Tab', 'Description', 'Rows', 'Source worksheet']
    ].concat(contents);
    if (params.length) lines = lines.concat([[], ['Parameter settings'], ['Parameter', 'Value']], params);
    lines = lines.concat([[], ['Filters applied']]);
    lines = filters.length ? lines.concat([['Field', 'Values']], filters) : lines.concat([['(none beyond defaults)']]);
    if (failures.length) lines = lines.concat([[], ['Could not be read'], ['Table', 'Reason']], failures);
    return lines;
  }

  function saveBlob(blob, name) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
  }

  // ---------------------------------------------------------------- wiring

  function wire() {
    $('list').addEventListener('click', function (ev) {
      var item = ev.target.closest('.item');
      if (!item) return;
      var id = item.getAttribute('data-id');
      if (ev.target.tagName === 'INPUT') {
        state.selected[id] = ev.target.checked;
        updateFooter();
        return;
      }
      preview(id);
    });
    $('search').addEventListener('input', renderList);
    $('all').addEventListener('click', function () { state.entries.forEach(function (e) { state.selected[e.id] = true; }); renderList(); });
    $('none').addEventListener('click', function () { state.selected = {}; renderList(); });
    segmented('layout', function (v) { state.layout = v; if (state.active) preview(state.active); });
    segmented('format', function (v) { state.format = v; updateFooter(); });
    $('download').addEventListener('click', download);
    $('close').addEventListener('click', function () { tableau.extensions.ui.closeDialog(''); });
  }

  function segmented(id, onChange) {
    $(id).addEventListener('click', function (ev) {
      var b = ev.target.closest('button');
      if (!b) return;
      Array.prototype.forEach.call($(id).children, function (c) { c.classList.toggle('on', c === b); });
      onChange(b.getAttribute('data-v'));
    });
  }

  document.addEventListener('DOMContentLoaded', async function () {
    wire();
    try {
      await tableau.extensions.initializeDialogAsync();
      var dash = Data.dashboard();
      state.dashboardName = dash.name;
      $('dash-name').textContent = ' · ' + dash.name;
      var settings = ExportSettings.read();
      var sheetNames = dash.worksheets.map(function (w) { return w.name; });
      state.entries = Core.buildCatalog(dash.name, sheetNames, CONFIG, settings);
      state.entries.forEach(function (e) { if (e.selected) state.selected[e.id] = true; });
      if (settings.defaultLayout === 'wide') $('layout').querySelector('[data-v=wide]').click();
      renderList();
      var first = state.entries.filter(function (e) { return e.kind !== 'kpi'; })[0] || state.entries[0];
      if (first) preview(first.id);
    } catch (e) {
      $('list').innerHTML = '<div class="empty" style="color:var(--err)">Could not read this dashboard: ' + esc(e.message || e) + '</div>';
    }
  });
})();
