/*
 * Client Utilization Export – core logic (no Tableau or DOM dependencies, so it can be unit-tested in Node).
 *
 * Pipeline for one worksheet:
 *   Tableau DataTable  -> normalizeTable()  -> raw frame (field names exactly as Tableau returns them)
 *                      -> pivotMeasureNames() (Measure Names / Measure Values -> one column per measure)
 *                      -> cleanFrame()        (friendly names, drop helper / scaled-duplicate columns, formats)
 *                      -> toWide()            (optional: periods across columns, like the dashboard)
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ExportCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---------------------------------------------------------------------------
  // Catalog: which exports does a dashboard offer?
  // ---------------------------------------------------------------------------

  /** Remove the " (Dashboard Name)" suffix and the "Table - " prefix authors use. */
  function friendlySheetName(sheetName) {
    return String(sheetName)
      .replace(/^Table\s*-\s*/i, '')
      .replace(/^KPI:\s*/i, '')
      .replace(/\s*\((Category Overview|Category Summary|Company Overview|Market Overview|Practice Overview|Product Overview)\)/gi, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
  }

  function matchesAny(text, patterns) {
    return (patterns || []).some(function (p) { return toRegExp(p).test(text); });
  }

  function toRegExp(p) {
    if (p instanceof RegExp) return p;
    // Strings in config are treated as case-insensitive regular expressions.
    return new RegExp(p, 'i');
  }

  /**
   * Build the list of exports for a dashboard.
   *
   * With a curated dashboard config (config.dashboards[name].exports) that list is used as-is,
   * keeping only entries whose sheets are actually on the dashboard.
   * Otherwise exports are derived by rule:
   *   - "Table - X" sheets become the primary exports (with chart "X" as fallback);
   *   - all "KPI:" sheets roll up into one "Headline KPIs" export;
   *   - remaining sheets (minus helpers such as Orange Bar / Title) go in a "More views" section.
   *
   * Author overrides (saved in the workbook from the Configure dialog) can rename, hide or
   * re-section any entry by id.
   */
  function buildCatalog(dashboardName, sheetNames, config, overrides) {
    config = config || {};
    var rules = config.rules || {};
    var present = {};
    sheetNames.forEach(function (n) { present[n] = true; });
    // A dashboard-specific entry wins; '*' applies to any dashboard that carries the listed sheets.
    var curated = config.dashboards && (config.dashboards[dashboardName] || config.dashboards['*']);
    var entries;

    if (curated && curated.exports) {
      entries = curated.exports
        .map(function (e) {
          var isStatic = e.kind === 'static';   // built into the export (e.g. metric definitions), no worksheet
          var sheets = (e.sheets || []).filter(function (s) { return present[s]; });
          if (!sheets.length && !isStatic) return null;
          return {
            id: e.id || slug(e.label),
            label: e.label,
            description: e.description || '',
            section: e.section || 'Data',
            kind: e.kind || 'table',
            sheets: sheets,
            longOnly: !!e.longOnly,             // never spread across columns (no period dimension)
            selected: e.selected !== false && !!e.defaultSelected
          };
        })
        .filter(Boolean);
      // Only reference tables and nothing else -> this dashboard has none of the export sheets.
      if (!entries.some(function (e) { return e.kind !== 'static'; })) entries = autoCatalog(sheetNames, rules);
    } else {
      entries = autoCatalog(sheetNames, rules);
    }

    // "overrides" is the author settings object: { overrides: {id: {...}}, extras: [{label, sheets, section}] }
    var custom = overrides || {};
    (custom.extras || []).forEach(function (x) {
      var sheets = (x.sheets || []).filter(function (s) { return present[s]; });
      if (!sheets.length) return;
      entries.push({ id: x.id || 'extra-' + slug(sheets[0]), label: x.label || friendlySheetName(sheets[0]),
        description: x.description || '', section: x.section || 'More views', kind: 'table', sheets: sheets, selected: false });
    });
    overrides = custom.overrides || {};
    entries = entries
      .map(function (e) {
        var o = overrides[e.id];
        if (!o) return e;
        return Object.assign({}, e, {
          label: o.label || e.label,
          section: o.section || e.section,
          description: o.description != null ? o.description : e.description,
          hidden: !!o.hidden,
          selected: o.selected != null ? !!o.selected : e.selected
        });
      });
    if (!custom.includeHidden) entries = entries.filter(function (e) { return !e.hidden; });

    // Group by section, keeping the order in which sections first appear.
    var sectionOrder = [];
    entries.forEach(function (e) { if (sectionOrder.indexOf(e.section) < 0) sectionOrder.push(e.section); });
    return entries
      .map(function (e, i) { return { e: e, i: i }; })
      .sort(function (a, b) { return (sectionOrder.indexOf(a.e.section) - sectionOrder.indexOf(b.e.section)) || (a.i - b.i); })
      .map(function (x) { return x.e; });
  }

  function autoCatalog(sheetNames, rules) {
    var tablePrefix = /^Table\s*-\s*/i;
    var kpiPrefix = /^KPI:/i;
    var exclude = rules.excludeSheets || ['Orange Bar', '^Title', 'Tracker Sentiment', 'Filter'];
    var entries = [];
    var used = {};

    var kpis = sheetNames.filter(function (n) { return kpiPrefix.test(n); });
    if (kpis.length) {
      entries.push({ id: 'kpis', label: 'Headline KPIs', section: 'Summary', kind: 'kpi', sheets: kpis,
        description: kpis.length + ' KPI cards combined into one table', selected: true });
      kpis.forEach(function (k) { used[k] = true; });
    }

    sheetNames.forEach(function (n) {
      if (!tablePrefix.test(n) || used[n]) return;
      var chart = n.replace(tablePrefix, '');
      var sheets = [n];
      if (sheetNames.indexOf(chart) >= 0) { sheets.push(chart); used[chart] = true; }
      used[n] = true;
      entries.push({ id: slug(n), label: friendlySheetName(n), section: 'Tables', kind: 'table',
        sheets: sheets, description: '', selected: false });
    });

    sheetNames.forEach(function (n) {
      if (used[n] || matchesAny(n, exclude)) return;
      used[n] = true;
      entries.push({ id: slug(n), label: friendlySheetName(n), section: 'More views', kind: 'table',
        sheets: [n], description: '', selected: false });
    });

    // De-duplicate labels (e.g. "Product Sales Share" twice).
    var seen = {};
    entries.forEach(function (e) {
      var k = e.label.toLowerCase();
      if (seen[k]) { seen[k]++; e.label = e.label + ' (' + seen[k] + ')'; } else seen[k] = 1;
    });
    return entries;
  }

  function slug(s) {
    return String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  }

  // ---------------------------------------------------------------------------
  // Normalizing Tableau data
  // ---------------------------------------------------------------------------

  /**
   * Convert a Tableau DataTable (from getSummaryDataReaderAsync().getAllPagesAsync())
   * into a frame: { columns: [{name, rawName, dataType}], rows: [[{n, f}]] }
   * where n = native value and f = formatted value as shown in the viz.
   */
  function normalizeTable(dataTable) {
    var cols = dataTable.columns.map(function (c) {
      return { name: c.fieldName, rawName: c.fieldName, dataType: String(c.dataType || 'string').toLowerCase() };
    });
    var rows = dataTable.data.map(function (r) {
      return r.map(function (cell, i) {
        return { n: nativeOf(cell, cols[i].dataType), f: cell.formattedValue != null ? String(cell.formattedValue) : '' };
      });
    });
    return { columns: cols, rows: rows };
  }

  function nativeOf(cell, dataType) {
    var v = cell.nativeValue !== undefined ? cell.nativeValue : cell.value;
    if (v === null || v === undefined) return null;
    if (typeof v === 'string' && (v === '%null%' || v === 'Null')) return null;
    if (dataType === 'date' || dataType === 'date-time' || dataType === 'datetime') {
      if (v instanceof Date) return v;
      var d = new Date(v);
      return isNaN(d.getTime()) ? v : d;
    }
    if (dataType === 'float' || dataType === 'int' || dataType === 'integer') {
      var num = typeof v === 'number' ? v : Number(v);
      return isNaN(num) ? null : num;
    }
    return v;
  }

  /**
   * If a sheet uses Measure Names / Measure Values (e.g. a crosstab with several measures on rows),
   * turn it into one column per measure keyed by the remaining dimensions. This is the
   * "tidy" shape analysts want in Excel.
   */
  function pivotMeasureNames(frame) {
    var mnIdx = indexOfColumn(frame, /^Measure Names$/i);
    var mvIdx = indexOfColumn(frame, /^Measure Values$/i);
    if (mnIdx < 0 || mvIdx < 0) return frame;

    var keyIdx = frame.columns.map(function (_, i) { return i; })
      .filter(function (i) { return i !== mnIdx && i !== mvIdx; });

    var measures = [];
    var groups = {};
    var order = [];
    frame.rows.forEach(function (r) {
      var m = r[mnIdx].f || String(r[mnIdx].n);
      if (measures.indexOf(m) < 0) measures.push(m);
      var key = keyIdx.map(function (i) { return keyString(r[i].n); }).join('\u0001');
      if (!groups[key]) { groups[key] = { keys: keyIdx.map(function (i) { return r[i]; }), vals: {} }; order.push(key); }
      groups[key].vals[m] = r[mvIdx];
    });

    var columns = keyIdx.map(function (i) { return frame.columns[i]; })
      .concat(measures.map(function (m) { return { name: m, rawName: m, dataType: 'float' }; }));
    var rows = order.map(function (k) {
      var g = groups[k];
      return g.keys.concat(measures.map(function (m) { return g.vals[m] || { n: null, f: '' }; }));
    });
    return { columns: columns, rows: rows };
  }

  function keyString(v) {
    if (v instanceof Date) return 'd' + v.getTime();
    return typeof v + ':' + String(v);
  }

  function indexOfColumn(frame, re) {
    for (var i = 0; i < frame.columns.length; i++) if (re.test(frame.columns[i].name)) return i;
    return -1;
  }

  // ---------------------------------------------------------------------------
  // Column clean-up
  // ---------------------------------------------------------------------------

  var AGG_FUNCS = ['SUM', 'AVG', 'MIN', 'MAX', 'AGG', 'ATTR', 'CNT', 'CNTD', 'COUNT', 'COUNTD', 'MEDIAN', 'USER'];
  var DATE_PARTS = {
    YEAR: 'Year', QUARTER: 'Quarter', MONTH: 'Month', WEEK: 'Week', DAY: 'Day',
    MY: 'Month', QY: 'Quarter', MDY: 'Day', TMN: 'Month', TQR: 'Quarter', TYR: 'Year', TDY: 'Day'
  };

  /** Turn Tableau's generated field names into readable column headers. */
  function cleanColumnName(name, renameMap) {
    var s = String(name).trim();
    var suffix = '';

    // Table calculations: "% of Total SUM(Sales) along Category" -> "Sales (% of Total)"
    var tc = s.match(/^(% of Total|Percent of Total|Difference in|Percent Difference in|Running Sum of|Running Total of|Rank of|Percentile of|Moving Average of)\s+(.*?)(\s+along\s+.*)?$/i);
    if (tc) {
      var label = { '% of total': '% of Total', 'percent of total': '% of Total', 'difference in': 'Difference',
        'percent difference in': '% Difference', 'running sum of': 'Running Sum', 'running total of': 'Running Total',
        'rank of': 'Rank', 'percentile of': 'Percentile', 'moving average of': 'Moving Avg' }[tc[1].toLowerCase()];
      s = tc[2];
      suffix = ' (' + label + ')';
    }

    // Date parts: "MONTH(Order Date)", "Month of Order Date"
    var dp = s.match(/^([A-Z]+)\((.*)\)$/);
    if (dp && DATE_PARTS[dp[1]]) {
      s = dp[2] + ' (' + DATE_PARTS[dp[1]] + ')';
    } else {
      var dpOf = s.match(/^(Year|Quarter|Month|Week|Day) of (.*)$/i);
      if (dpOf) s = dpOf[2] + ' (' + cap(dpOf[1]) + ')';
    }

    // Aggregations: "SUM(Sales)" -> "Sales"; repeat for nested AGG(SUM(x)).
    for (var guard = 0; guard < 3; guard++) {
      var ag = s.match(/^([A-Z]+)\((.*)\)$/);
      if (ag && AGG_FUNCS.indexOf(ag[1]) >= 0) s = ag[2]; else break;
    }

    s = s + suffix;
    renameMap = renameMap || {};
    if (renameMap[s] != null) return renameMap[s];
    var ci = lookupInsensitive(renameMap, s);
    if (ci != null) return ci;
    // Allow rename map to target the part before a date-part / table-calc suffix.
    var m = s.match(/^(.*?)(\s\((Year|Quarter|Month|Week|Day|% of Total|Difference|% Difference|Rank)\))$/);
    if (m && renameMap[m[1]] != null) return renameMap[m[1]] + m[2];
    return s;
  }

  function lookupInsensitive(map, key) {
    var k = String(key).toLowerCase();
    for (var name in map) if (Object.prototype.hasOwnProperty.call(map, name) && name.toLowerCase() === k) return map[name];
    return null;
  }

  function cap(w) { return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase(); }

  /** Infer an Excel number format from how Tableau formatted the values. */
  function inferFormat(column, cells) {
    var dt = column.dataType;
    var sample = [];
    for (var i = 0; i < cells.length && sample.length < 50; i++) {
      if (cells[i] && cells[i].n !== null && cells[i].f) sample.push(cells[i]);
    }
    if (dt === 'date' || dt === 'date-time' || dt === 'datetime' || (sample[0] && sample[0].n instanceof Date)) {
      var f0 = sample.length ? sample[0].f : '';
      if (/^[A-Za-z]{3,9}[ -]\d{2,4}$/.test(f0) || /^[A-Za-z]{3,9} \d{4}$/.test(f0)) return { type: 'date', z: 'mmm yyyy' };
      if (/^\d{4}$/.test(f0)) return { type: 'date', z: 'yyyy' };
      if (/Q[1-4]/.test(f0)) return { type: 'quarter', z: '@' };
      return { type: 'date', z: 'yyyy-mm-dd' };
    }
    var numeric = sample.filter(function (c) { return typeof c.n === 'number'; });
    if (!numeric.length) return { type: dt === 'float' || dt === 'int' ? 'number' : 'string', z: null };

    var pct = numeric.filter(function (c) { return /%\s*$/.test(c.f); }).length;
    var cur = numeric.filter(function (c) { return /^[-(]?\s*[$€£]/.test(c.f); }).length;
    var decimals = Math.max.apply(null, numeric.map(function (c) {
      var m = c.f.replace(/[^\d.]/g, '').match(/\.(\d+)/);
      return m ? m[1].length : 0;
    }).concat([0]));
    // Scaled formats ("$1.2M", "3.4K") would lose precision; show full numbers instead.
    var scaled = numeric.some(function (c) { return /\d\s*[KMB]\s*%?$/i.test(c.f); });
    if (scaled) decimals = 0;
    decimals = Math.min(decimals, 4);
    var dec = decimals ? '.' + new Array(decimals + 1).join('0') : '';

    if (pct > numeric.length / 2) return { type: 'number', z: '0' + (dec || '.0') + '%' };
    if (cur > numeric.length / 2) return { type: 'number', z: '$#,##0' + (scaled ? '' : dec) + ';-$#,##0' + (scaled ? '' : dec) };
    if (column.dataType === 'int') return { type: 'number', z: '#,##0' };
    return { type: 'number', z: '#,##0' + dec };
  }

  /**
   * Rename, drop and format columns.
   * options.hideColumns     – field names to remove, typed exactly as Tableau or the preview shows them
   *                           (case-insensitive; "SUM(Sales)", "Sales" and the renamed header all match)
   * options.dropColumns     – patterns (string regex) for helper fields to remove
   * options.renameMap       – exact cleaned name -> friendly name
   * options.dropScaledDuplicates – drop "X (M)", "X (B)", "X (K)" when "X" is also present
   */
  function cleanFrame(frame, options) {
    options = options || {};
    var drop = options.dropColumns || [];
    var renameMap = options.renameMap || {};
    var hide = {};
    (options.hideColumns || []).forEach(function (n) { hide[String(n).trim().toLowerCase()] = true; });

    var cols = frame.columns.map(function (c, i) {
      return Object.assign({}, c, { index: i, name: cleanColumnName(c.rawName, renameMap) });
    });

    // Names before renaming, so "X (M)" can be matched to "X" even after "X" was given a friendly name.
    var plain = cols.map(function (c) { return cleanColumnName(c.rawName, {}); });
    var keep = cols.filter(function (c, i) {
      if (matchesAny(c.rawName, drop) || matchesAny(c.name, drop)) return false;
      if (hide[String(c.rawName).toLowerCase()] || hide[plain[i].toLowerCase()] || hide[c.name.toLowerCase()]) return false;
      if (options.dropScaledDuplicates !== false) {
        var base = plain[i].match(/^(.*)\s\((M|B|K)\)$/);
        if (base && plain.indexOf(base[1]) >= 0) return false;
      }
      // Drop columns with no data at all.
      var any = frame.rows.some(function (r) { return r[c.index] && r[c.index].n !== null && r[c.index].n !== ''; });
      return any;
    });

    // Scaled duplicates whose base is missing: keep but label clearly.
    keep.forEach(function (c) {
      var base = c.name.match(/^(.*)\s\((M|B|K)\)$/);
      if (base) c.name = base[1] + ' (in ' + { M: 'millions', B: 'billions', K: 'thousands' }[base[2]] + ')';
    });

    // De-duplicate identical headers.
    var seen = {};
    keep.forEach(function (c) {
      var k = c.name.toLowerCase();
      if (seen[k]) { seen[k]++; c.name = c.name + ' ' + seen[k]; } else seen[k] = 1;
    });

    var columns = keep.map(function (c) {
      var cells = frame.rows.map(function (r) { return r[c.index]; });
      var fmt = inferFormat(c, cells);
      return { name: c.name, rawName: c.rawName, dataType: c.dataType, type: fmt.type, z: fmt.z };
    });
    var rows = frame.rows.map(function (r) {
      return keep.map(function (c) { return r[c.index]; });
    });
    return { columns: columns, rows: rows };
  }

  // ---------------------------------------------------------------------------
  // Optional wide layout (periods across columns, like the dashboard tables)
  // ---------------------------------------------------------------------------

  function findPeriodColumn(frame, periodPatterns) {
    var pats = periodPatterns || [];
    for (var i = 0; i < frame.columns.length; i++) {
      if (matchesAny(frame.columns[i].name, pats) || matchesAny(frame.columns[i].rawName, pats)) return i;
    }
    for (var j = 0; j < frame.columns.length; j++) {
      var t = frame.columns[j].type;
      if (t === 'date' || t === 'quarter') return j;
    }
    return -1;
  }

  function toWide(frame, periodPatterns) {
    var p = findPeriodColumn(frame, periodPatterns);
    if (p < 0) return frame;
    var measureIdx = [], dimIdx = [];
    frame.columns.forEach(function (c, i) {
      if (i === p) return;
      (c.type === 'number' ? measureIdx : dimIdx).push(i);
    });
    if (!measureIdx.length) return frame;

    var periods = [], periodSort = {};
    var groups = {}, order = [];
    frame.rows.forEach(function (r) {
      var label = r[p].f || String(r[p].n);
      if (!(label in periodSort)) {
        periods.push(label);
        periodSort[label] = r[p].n instanceof Date ? r[p].n.getTime() : periods.length;
      }
      var key = dimIdx.map(function (i) { return keyString(r[i].n); }).join('\u0001');
      if (!groups[key]) { groups[key] = { dims: dimIdx.map(function (i) { return r[i]; }), vals: {} }; order.push(key); }
      measureIdx.forEach(function (m) { groups[key].vals[m + '|' + label] = r[m]; });
    });
    periods.sort(function (a, b) { return periodSort[a] - periodSort[b]; });

    var single = measureIdx.length === 1;
    var columns = dimIdx.map(function (i) { return frame.columns[i]; });
    var cellKeys = [];
    measureIdx.forEach(function (m) {
      periods.forEach(function (label) {
        var mc = frame.columns[m];
        columns.push({ name: single ? label : mc.name + ' | ' + label, rawName: mc.rawName, dataType: mc.dataType, type: mc.type, z: mc.z });
        cellKeys.push(m + '|' + label);
      });
    });
    var rows = order.map(function (k) {
      var g = groups[k];
      return g.dims.concat(cellKeys.map(function (ck) { return g.vals[ck] || { n: null, f: '' }; }));
    });
    return { columns: columns, rows: rows };
  }

  // ---------------------------------------------------------------------------
  // KPI roll-up: many one-number sheets -> one tidy table
  // ---------------------------------------------------------------------------

  /**
   * items: [{ label, frame }] where frame is already cleaned.
   * Output: KPI | Context | Metric | Value | As shown
   * Value keeps per-row number formats (cellFormats) so % and $ survive in Excel.
   */
  function kpiRollup(items) {
    var columns = [
      { name: 'KPI', type: 'string', z: null },
      { name: 'Context', type: 'string', z: null },
      { name: 'Metric', type: 'string', z: null },
      { name: 'Value', type: 'number', z: '#,##0.00' },
      { name: 'As shown on dashboard', type: 'string', z: null }
    ];
    var rows = [], cellFormats = [];
    items.forEach(function (it) {
      var f = it.frame;
      var dims = [], meas = [];
      f.columns.forEach(function (c, i) { (c.type === 'number' ? meas : dims).push(i); });
      f.rows.forEach(function (r) {
        var context = dims.map(function (i) { return r[i].f || (r[i].n instanceof Date ? r[i].n.toISOString().slice(0, 10) : String(r[i].n)); })
          .filter(Boolean).join(' · ');
        meas.forEach(function (i) {
          rows.push([
            { n: it.label, f: it.label },
            { n: context, f: context },
            { n: f.columns[i].name, f: f.columns[i].name },
            r[i],
            { n: r[i].f, f: r[i].f }
          ]);
          cellFormats.push([null, null, null, f.columns[i].z, null]);
        });
      });
    });
    return { columns: columns, rows: rows, cellFormats: cellFormats };
  }

  // ---------------------------------------------------------------------------
  // Static reference tables (e.g. metric definitions) that ship with the extension
  // ---------------------------------------------------------------------------

  /**
   * spec: { columns: ['Table', 'Column', ...], rows: [['Companies', 'Licensed Users', ...], ...], widths: [..] }
   * Returns a frame shaped like a cleaned worksheet so preview, Excel and CSV handle it the same way.
   */
  function staticFrame(spec) {
    var columns = spec.columns.map(function (name, i) {
      return { name: name, rawName: name, dataType: 'string', type: 'string', z: null, wch: spec.widths && spec.widths[i] };
    });
    var rows = spec.rows.map(function (r) {
      return spec.columns.map(function (_, i) {
        var v = r[i] == null ? null : String(r[i]);
        return { n: v, f: v == null ? '' : v };
      });
    });
    return { columns: columns, rows: rows, wrap: !!spec.wrap };
  }

  // ---------------------------------------------------------------------------
  // Excel output
  // ---------------------------------------------------------------------------

  function safeSheetName(name, used) {
    var base = String(name).replace(/[\[\]:*?\/\\]/g, ' ').replace(/\s+/g, ' ').trim();
    if (base.length > 31) {
      base = base.slice(0, 31);
      var cut = base.lastIndexOf(' ');
      if (cut > 20) base = base.slice(0, cut); // end on a whole word
    }
    base = base.replace(/[\s\-–·]+$/, '') || 'Sheet';
    var n = base, i = 2;
    while (used[n.toLowerCase()]) { var sfx = ' (' + i++ + ')'; n = base.slice(0, 31 - sfx.length).trim() + sfx; }
    used[n.toLowerCase()] = true;
    return n;
  }

  /** Build a SheetJS worksheet from a frame, with typed cells, number formats, widths and a filter. */
  function frameToSheet(XLSX, frame) {
    var aoa = [frame.columns.map(function (c) { return c.name; })];
    frame.rows.forEach(function (r) {
      aoa.push(r.map(function (cell, i) {
        var col = frame.columns[i];
        if (!cell || cell.n === null || cell.n === undefined) return null;
        if (col.type === 'quarter') return cell.f;
        return cell.n;
      }));
    });
    var ws = XLSX.utils.aoa_to_sheet(aoa, { cellDates: true });

    frame.columns.forEach(function (col, ci) {
      frame.rows.forEach(function (r, ri) {
        var z = (frame.cellFormats && frame.cellFormats[ri] && frame.cellFormats[ri][ci]) || col.z;
        if (!z) return;
        var ref = XLSX.utils.encode_cell({ r: ri + 1, c: ci });
        if (ws[ref] && (ws[ref].t === 'n' || ws[ref].t === 'd')) ws[ref].z = z;
      });
    });

    ws['!cols'] = frame.columns.map(function (c, ci) {
      if (c.wch) return { wch: c.wch };   // fixed width (reference tables with long text)
      var w = c.name.length;
      for (var i = 0; i < Math.min(frame.rows.length, 200); i++) {
        var cell = frame.rows[i][ci];
        if (cell && cell.f) w = Math.max(w, cell.f.length);
      }
      return { wch: Math.min(Math.max(w + 2, 8), 60) };
    });
    if (frame.rows.length) ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: frame.rows.length, c: frame.columns.length - 1 } }) };
    return ws;
  }

  /** Simple two-column-ish sheet from an array of arrays (used for "About this export"). */
  function infoSheet(XLSX, lines) {
    var ws = XLSX.utils.aoa_to_sheet(lines);
    ws['!cols'] = [{ wch: 34 }, { wch: 70 }, { wch: 18 }];
    return ws;
  }

  function frameToCsv(frame) {
    function esc(v) {
      if (v === null || v === undefined) return '';
      var s = v instanceof Date ? v.toISOString().slice(0, 10) : String(v);
      return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    }
    var lines = [frame.columns.map(function (c) { return esc(c.name); }).join(',')];
    frame.rows.forEach(function (r) {
      lines.push(r.map(function (cell, i) {
        if (!cell || cell.n === null) return '';
        return esc(frame.columns[i].type === 'quarter' ? cell.f : cell.n);
      }).join(','));
    });
    return '﻿' + lines.join('\r\n');
  }

  function fileStamp(d) {
    d = d || new Date();
    function p(n) { return (n < 10 ? '0' : '') + n; }
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }

  return {
    friendlySheetName: friendlySheetName,
    buildCatalog: buildCatalog,
    normalizeTable: normalizeTable,
    pivotMeasureNames: pivotMeasureNames,
    cleanColumnName: cleanColumnName,
    inferFormat: inferFormat,
    cleanFrame: cleanFrame,
    toWide: toWide,
    kpiRollup: kpiRollup,
    staticFrame: staticFrame,
    safeSheetName: safeSheetName,
    frameToSheet: frameToSheet,
    infoSheet: infoSheet,
    frameToCsv: frameToCsv,
    fileStamp: fileStamp,
    slug: slug
  };
});
