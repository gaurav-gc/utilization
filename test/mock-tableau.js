/*
 * A stand-in for the Tableau Extensions API so the extension can be exercised outside Tableau
 * (Node unit tests and the browser harness). Data is synthetic (made-up companies and emails) but
 * shaped like the summary data of the three "Export - " worksheets: Measure Names / Measure Values
 * crosstabs, aggregated string fields on Detail (Health Band, Risk Flags), discrete dates.
 *
 * Usage (browser): load dashboard-sheets.js and this file instead of tableau.extensions.*.js,
 * with ?dash=Client%20Utilization in the page URL.
 */
(function (root) {
  'use strict';
  var SHEETS = root.DASHBOARD_SHEETS || (typeof require === 'function' ? require('./dashboard-sheets.js') : {});
  var DS = '[federated.mock]';

  function seeded(seed) { var s = seed; return function () { s = (s * 9301 + 49297) % 233280; return s / 233280; }; }
  function col(fieldName, dataType) { return { fieldName: fieldName, dataType: dataType }; }
  function cell(n, f) { return { value: n, nativeValue: n, formattedValue: f }; }
  function nul() { return { value: null, nativeValue: null, formattedValue: 'Null' }; }
  function int(v) { return v == null ? nul() : cell(v, Math.round(v).toLocaleString('en-US')); }
  function pct(v) { return v == null ? nul() : cell(v, Math.round(v * 100) + '%'); }
  function dec(v) { return v == null ? nul() : cell(v, v.toFixed(1)); }
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function day(d) { return d == null ? nul() : cell(d, (d.getUTCMonth() + 1) + '/' + d.getUTCDate() + '/' + d.getUTCFullYear()); }
  function mn(caption, i) { return cell(DS + '.[usr:Calculation_' + (9100 + i) + ':qk]', 'AGG(' + caption + ')'); }

  var COMPANIES = ['Acme Aesthetics', 'Brightline Derm', 'Cedar Medical', 'Delta Skin Co', 'Evergreen Labs', 'Alpha / Beta Pharma', 'Unmapped'];
  var AS_OF = new Date(Date.UTC(2026, 10, 22));
  function daysBefore(n) { return new Date(AS_OF.getTime() - n * 86400000); }

  function companies() {
    var rnd = seeded(11);
    var M = [
      ['Provisioned Users', int], ['Licensed Users', int], ['Active Licensed Users (30d)', int], ['Active Licensed Users (90d)', int],
      ['Utilization % (30d)', pct], ['Utilization % (90d)', pct], ['Users Logged In (30d)', int], ['Logins (30d)', int], ['Logins (90d)', int], ['Login Days (30d)', int],
      ['Client Views (90d)', int], ['Client Views (prior 90d)', int], ['Views Trend % (90d vs prior 90d)', pct],
      ['Avg Active Days per Active User (30d)', dec], ['Dormant / Never-Viewed Licensed Users', int], ['Dormant License Share', pct],
      ['New Users (first provisioned, last 90d)', int], ['New User Activation %', pct],
      ['Health | Utilization 30d (0-100)', int], ['Health | Utilization 90d (0-100)', int], ['Health | Stickiness (0-100)', int],
      ['Health | Views Trend (0-100)', int], ['Health Score', int],
      ['Risk | Low Utilization', int], ['Risk | Views Declining', int], ['Risk | Active Users Down 2 Months Running', int],
      ['Risk | No Activity (30d)', int], ['Risk | High Dormant Licenses', int], ['Risk | Low New-User Activation', int], ['Risk Flag Count', int]
    ];
    var data = [];
    COMPANIES.forEach(function (co) {
      var lic = 2 + Math.round(rnd() * 14), a30 = Math.round(lic * rnd()), a90 = Math.min(lic, a30 + Math.round(rnd() * 3));
      var u30 = a30 / lic, u90 = a90 / lic, v90 = Math.round(rnd() * 500), vp = Math.round(rnd() * 500);
      var trend = vp ? (v90 - vp) / vp : null, sticky = 1 + rnd() * 5, dorm = lic - a90, newU = Math.round(rnd() * 3);
      var act = newU ? Math.round(newU * rnd()) / newU : null;
      var h = [Math.min(1, u30) * 100, Math.min(1, u90) * 100, Math.min(1, sticky / 4) * 100,
        trend == null ? (v90 ? 100 : 0) : Math.max(0, Math.min(100, 50 + 50 * trend))];
      var score = Math.round(0.35 * h[0] + 0.25 * h[1] + 0.15 * h[2] + 0.25 * h[3]);
      var flags = [u30 < 0.5 ? 1 : 0, trend != null && trend <= -0.2 ? 1 : 0, rnd() < 0.2 ? 1 : 0, a30 === 0 ? 1 : 0, dorm / lic >= 0.25 ? 1 : 0, act != null && act < 0.5 ? 1 : 0];
      var names = ['Low utilization; ', 'Views declining; ', 'MAU down 2 mo; ', 'No activity 30d; ', 'High dormant licenses; ', 'Low activation; '];
      var band = score >= 70 ? 'Healthy' : score >= 40 ? 'Watch' : 'At Risk';
      var flagText = flags.map(function (f, i) { return f ? names[i] : ''; }).join('');
      var vals = [lic + Math.round(rnd() * 2), lic, a30, a90, u30, u90, a30 + 1, Math.round(rnd() * 120), Math.round(rnd() * 300), Math.round(rnd() * 40),
        v90, vp, trend, sticky, dorm, dorm / lic, newU, act, h[0], h[1], h[2], h[3], score]
        .concat(flags).concat([flags.reduce(function (a, b) { return a + b; }, 0)]);
      M.forEach(function (m, i) {
        data.push([cell(co, co), mn(m[0], i), cell(band, band), cell(flagText, flagText), m[1](vals[i])]);
      });
    });
    return { columns: [col('Client Company', 'string'), col('Measure Names', 'string'), col('AGG(Health Band)', 'string'),
      col('AGG(Risk Flags)', 'string'), col('Measure Values', 'float')], data: data };
  }

  function users() {
    var rnd = seeded(23);
    var M = [['Logins (30d)', int], ['Logins (90d)', int], ['Login Days (30d)', int], ['Login Days (90d)', int], ['Days Since Last Login', int], ['Client Views (30d)', int],
      ['Client Views (90d)', int], ['Days Since Last Client View (user)', int], ['Active Days (30d)', int], ['Client Workbooks Viewed (90d)', int]];
    var data = [];
    COMPANIES.forEach(function (co, ci) {
      var n = 3 + Math.round(rnd() * 5);
      for (var u = 0; u < n; u++) {
        var email = 'user' + (u + 1) + '@' + co.toLowerCase().replace(/[^a-z]+/g, '') + '.example';
        var never = rnd() < 0.15, lastView = never ? null : Math.round(rnd() * 150), noLogin = rnd() < 0.3;
        var lastLogin = noLogin ? null : Math.round(rnd() * 120);
        var status = lastView == null ? '4 - Never viewed' : lastView <= 30 ? '1 - Active (<=30d)' : lastView <= 90 ? '2 - Lapsing (31-90d)' : '3 - Dormant (>90d)';
        var lic = rnd() < 0.85 ? 'Licensed' : 'Provisioned (no license yet)';
        var lg30 = lastLogin != null && lastLogin <= 30 ? 1 + Math.round(rnd() * 9) : 0, lg90 = lastLogin != null && lastLogin <= 90 ? lg30 + 2 + Math.round(rnd() * 20) : 0;
        var vals = [lg30 * 4, lg90 * 4, lg30, lg90, lastLogin,
          lastView != null && lastView <= 30 ? Math.round(rnd() * 60) : 0, lastView != null && lastView <= 90 ? Math.round(rnd() * 150) : 0, lastView,
          lastView != null && lastView <= 30 ? 1 + Math.round(rnd() * 8) : 0, lastView != null && lastView <= 90 ? 1 + Math.round(rnd() * 4) : 0];
        var dims = [cell(co, co), cell(email, email), cell(lic, lic), cell(lic === 'Licensed' ? 'Viewer' : 'Unlicensed', lic === 'Licensed' ? 'Viewer' : 'Unlicensed'),
          cell(status, status), day(daysBefore(200 + ci * 30 + u)), day(lastLogin == null ? null : daysBefore(lastLogin)), day(lastView == null ? null : daysBefore(lastView))];
        M.forEach(function (m, i) { data.push(dims.concat([mn(m[0], i), m[1](vals[i])])); });
      }
    });
    return { columns: [col('Client Company', 'string'), col('User Key (email)', 'string'), col('User | License Status', 'string'),
      col('User | Current Site Role', 'string'), col('User | Activity Status', 'string'), col('DAY(User | First Provisioned Date)', 'date'),
      col('DAY(User | Last Login)', 'date'), col('DAY(User | Last Client View)', 'date'), col('Measure Names', 'string'), col('Measure Values', 'float')], data: data };
  }

  function monthly() {
    var rnd = seeded(37);
    var M = [['Users Logged In', int], ['Logins', int], ['Login Days', int], ['Active Users', int], ['Client Views', int], ['Avg Active Days per Active User', dec]];
    var data = [];
    COMPANIES.forEach(function (co) {
      for (var k = 5; k >= 0; k--) {
        var d = new Date(Date.UTC(2026, 10 - k, 1));
        var mlabel = MONTHS[d.getUTCMonth()] + ' ' + d.getUTCFullYear();
        var au = Math.round(rnd() * 10);
        var vals = [au + Math.round(rnd() * 2), Math.round(rnd() * 60), Math.round(rnd() * 25), au, Math.round(rnd() * 300), au ? 1 + rnd() * 5 : null];
        M.forEach(function (m, i) { data.push([cell(co, co), cell(d, mlabel), mn(m[0], i), m[1](vals[i])]); });
      }
    });
    return { columns: [col('Client Company', 'string'), col('MONTH(Event Date)', 'date'), col('Measure Names', 'string'), col('Measure Values', 'float')], data: data };
  }

  function simple(name) {
    var rnd = seeded(name.length);
    return { columns: [col('Client Company', 'string'), col('AGG(Health Score)', 'float')],
      data: COMPANIES.map(function (c) { var v = Math.round(rnd() * 100); return [cell(c, c), int(v)]; }) };
  }

  function tableFor(sheetName) {
    if (sheetName === 'Export - Companies') return companies();
    if (sheetName === 'Export - Client Users') return users();
    if (sheetName === 'Export - Company Monthly Trend') return monthly();
    return simple(sheetName);
  }

  function makeWorksheet(name) {
    return {
      name: name,
      getSummaryDataReaderAsync: function () {
        return new Promise(function (resolve, reject) {
          var t;
          try { t = tableFor(name); } catch (e) { return reject(e); }
          var columns = t.columns.map(function (c, i) { return Object.assign({ index: i }, c); });
          resolve({
            totalRowCount: t.data.length, pageCount: 1,
            getAllPagesAsync: function () { return Promise.resolve({ name: name, columns: columns, data: t.data, totalRowCount: t.data.length }); },
            releaseAsync: function () { return Promise.resolve(); }
          });
        });
      },
      getFiltersAsync: function () {
        return Promise.resolve([
          { fieldName: 'Client Company', filterType: 'categorical', isAllSelected: true, appliedValues: [] },
          { fieldName: 'FILTER | Client Users Only', filterType: 'categorical', isAllSelected: false, isExcludeMode: false, appliedValues: [{ formattedValue: 'True' }] },
          { fieldName: 'User | Activity Status', filterType: 'categorical', isAllSelected: false, isExcludeMode: false,
            appliedValues: [{ formattedValue: '1 - Active (<=30d)' }, { formattedValue: '2 - Lapsing (31-90d)' }] }
        ]);
      }
    };
  }

  function install(dashName) {
    var names = SHEETS[dashName] || [];
    var store = {}, log = [];
    var tableau = {
      ErrorCodes: { DialogClosedByUser: 'dialog-closed-by-user' },
      IncludeDataValuesOption: { AllValues: 'all-values' },
      extensions: {
        initializeAsync: function () { return Promise.resolve(); },
        initializeDialogAsync: function () { return Promise.resolve(''); },
        dashboardContent: {
          dashboard: {
            name: dashName,
            worksheets: names.map(makeWorksheet),
            getParametersAsync: function () {
              return Promise.resolve([
                { name: 'N Month', currentValue: { formattedValue: '6 Months' } },
                { name: 'Threshold | Low Utilization (30d)', currentValue: { formattedValue: '50%' } },
                { name: 'Threshold | Views Decline (90d vs prior)', currentValue: { formattedValue: '-20%' } },
                { name: 'Threshold | Dormant License Share', currentValue: { formattedValue: '25%' } },
                { name: 'Threshold | Low New-User Activation', currentValue: { formattedValue: '50%' } }
              ]);
            }
          }
        },
        settings: {
          get: function (k) { return store[k]; },
          set: function (k, v) { store[k] = v; },
          saveAsync: function () { return Promise.resolve(store); }
        },
        ui: {
          displayDialogAsync: function (url) { log.push(['dialog', url]); return Promise.resolve(''); },
          closeDialog: function (p) { log.push(['close', p]); }
        }
      },
      __log: log
    };
    root.tableau = tableau;
    return tableau;
  }

  var api = { install: install, tableFor: tableFor };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else {
    root.MockTableau = api;
    var params = new URLSearchParams(root.location ? root.location.search : '');
    install(params.get('dash') || 'Client Utilization');
  }
})(typeof self !== 'undefined' ? self : this);
