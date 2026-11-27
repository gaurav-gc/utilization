/*
 * Client Utilization Export – everything that talks to the Tableau Extensions API.
 *
 * Security note: all data is read through the viewer's own Tableau session with
 * getSummaryDataReaderAsync(), so row-level security, user filters and the viewer's
 * current filter selections are already applied. Nothing is sent to any server;
 * the Excel file is built in the browser.
 */
(function (root) {
  'use strict';
  var Core = root.ExportCore;

  var MAX_ROWS = 1000000;
  var PAGE_ROWS = 10000;

  function dashboard() { return tableau.extensions.dashboardContent.dashboard; }

  function worksheetByName(name) {
    var ws = dashboard().worksheets.filter(function (w) { return w.name === name; });
    return ws[0] || null;
  }

  /** Read one worksheet's summary data (the aggregated data behind the marks). */
  async function readSummary(ws) {
    var options = {
      ignoreSelection: true,          // export everything, not just selected marks
      ignoreAliases: false,           // keep the aliases clients see on the dashboard
      applyWorksheetFormatting: true  // formatted values match the viz; used to pick Excel formats
    };
    if (tableau.IncludeDataValuesOption) options.includeDataValuesOption = tableau.IncludeDataValuesOption.AllValues;

    var reader = await ws.getSummaryDataReaderAsync(PAGE_ROWS, options);
    try {
      return await reader.getAllPagesAsync(MAX_ROWS);
    } finally {
      try { await reader.releaseAsync(); } catch (e) { /* ignore */ }
    }
  }

  /**
   * Resolve an export entry to a cleaned frame.
   * Tries each sheet in entry.sheets until one returns columns (handles hidden "Table - " sheets).
   */
  async function loadEntry(entry, config, cache) {
    cache = cache || {};
    if (cache[entry.id]) return cache[entry.id];
    var colCfg = (config && config.columns) || {};
    var clean = function (frame) {
      return Core.cleanFrame(Core.pivotMeasureNames(frame), {
        dropColumns: colCfg.dropColumns, hideColumns: colCfg.hideColumns, renameMap: colCfg.renameMap
      });
    };

    var result;
    if (entry.kind === 'static') {
      var spec = config && config.staticTables && config.staticTables[entry.id];
      if (!spec) throw new Error('No reference table configured for "' + entry.label + '"');
      result = { frame: Core.staticFrame(spec), sourceSheets: ['(built into the export)'], errors: [] };
    } else if (entry.kind === 'kpi') {
      var items = [], used = [], errors = [];
      for (var i = 0; i < entry.sheets.length; i++) {
        var ws = worksheetByName(entry.sheets[i]);
        if (!ws) continue;
        try {
          var frame = clean(Core.normalizeTable(await readSummary(ws)));
          if (frame.columns.length && frame.rows.length) {
            items.push({ label: Core.friendlySheetName(ws.name), frame: frame });
            used.push(ws.name);
          }
        } catch (e) { errors.push(ws.name + ': ' + (e.message || e)); }
      }
      result = { frame: Core.kpiRollup(items), sourceSheets: used, errors: errors };
    } else {
      var lastError = null, emptyResult = null;
      for (var j = 0; j < entry.sheets.length; j++) {
        var w = worksheetByName(entry.sheets[j]);
        if (!w) continue;
        try {
          var f = clean(Core.normalizeTable(await readSummary(w)));
          if (f.columns.length && f.rows.length) { result = { frame: f, sourceSheets: [w.name], errors: [] }; break; }
          // A hidden sheet may return no rows; try the next one, but keep this in case all are empty.
          if (f.columns.length && !emptyResult) emptyResult = { frame: f, sourceSheets: [w.name], errors: [] };
        } catch (e) { lastError = e; }
      }
      if (!result) result = emptyResult;
      if (!result) throw new Error('No data available for "' + entry.label + '"' + (lastError ? ' (' + (lastError.message || lastError) + ')' : ''));
    }
    cache[entry.id] = result;
    return result;
  }

  /** Filters applied to the given worksheets, de-duplicated, for the "About this export" tab. */
  async function collectFilters(sheetNames, dropPatterns) {
    var seen = {}, out = [];
    for (var i = 0; i < sheetNames.length; i++) {
      var ws = worksheetByName(sheetNames[i]);
      if (!ws) continue;
      var filters = [];
      try { filters = await ws.getFiltersAsync(); } catch (e) { continue; }
      filters.forEach(function (f) {
        var name = f.fieldName;
        if (!name || seen[name]) return;
        if ((dropPatterns || []).some(function (p) { return new RegExp(p, 'i').test(name); })) return;
        var desc = describeFilter(f);
        if (desc == null) return;
        seen[name] = true;
        out.push([name, desc]);
      });
    }
    return out;
  }

  function describeFilter(f) {
    var type = String(f.filterType || '').toLowerCase();
    if (type === 'categorical') {
      if (f.isAllSelected) return null; // "All" – nothing interesting to report
      var vals = (f.appliedValues || []).map(function (v) { return v.formattedValue; });
      var shown = vals.slice(0, 25).join(', ') + (vals.length > 25 ? ' … (+' + (vals.length - 25) + ' more)' : '');
      return (f.isExcludeMode ? 'Excluding: ' : '') + (shown || '(none)');
    }
    if (type === 'range') {
      var min = f.minValue && f.minValue.formattedValue, max = f.maxValue && f.maxValue.formattedValue;
      return (min || '…') + ' to ' + (max || '…');
    }
    if (type === 'relative-date' || type === 'relativedate') {
      return 'Relative date: ' + (f.periodType || '') + ' ' + (f.rangeType || '') + (f.rangeN ? ' ' + f.rangeN : '');
    }
    return null;
  }

  async function collectParameters(allowList) {
    var params = [];
    try { params = await dashboard().getParametersAsync(); } catch (e) { return []; }
    var allow = allowList && allowList.length ? allowList.map(function (s) { return s.toLowerCase(); }) : null;
    return params
      .filter(function (p) { return !allow || allow.indexOf(String(p.name).toLowerCase()) >= 0; })
      .map(function (p) { return [p.name, p.currentValue ? p.currentValue.formattedValue : '']; });
  }

  root.ExportData = {
    dashboard: dashboard,
    worksheetByName: worksheetByName,
    loadEntry: loadEntry,
    collectFilters: collectFilters,
    collectParameters: collectParameters
  };
})(typeof self !== 'undefined' ? self : this);
