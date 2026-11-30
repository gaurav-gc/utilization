/* Run: node --test test/  (from the extension folder) */
'use strict';
global.self = global;
const test = require('node:test');
const assert = require('node:assert/strict');
const Core = require('../js/core.js');
require('../js/workbook-config.js');
const CONFIG = global.EXPORT_CENTER_CONFIG;
const SHEETS = require('./dashboard-sheets.js');
const Mock = require('./mock-tableau.js');

const clean = (t) => Core.cleanFrame(Core.pivotMeasureNames(Core.normalizeTable(t)), CONFIG.columns);
const names = (f) => f.columns.map((c) => c.name);
const DASH = 'Client Utilization';
const TABLE_OF = { companies: 'Companies', users: 'Client Users', monthly: 'Monthly Trend' };

test('catalog: any dashboard with the Export sheets gets the 4 tables, definitions included', () => {
  for (const name of [DASH, 'Some Other Name']) {
    const cat = Core.buildCatalog(name, SHEETS[DASH], CONFIG, {});
    assert.deepEqual(cat.map((e) => e.id), ['companies', 'users', 'monthly', 'definitions']);
    assert.ok(cat.every((e) => e.selected), 'all pre-ticked');
    assert.equal(cat.find((e) => e.id === 'definitions').kind, 'static');
    assert.ok(cat.find((e) => e.id === 'users').longOnly);
    assert.ok(!cat.find((e) => e.id === 'monthly').longOnly);
  }
});

test('catalog: a dashboard without Export sheets falls back to its own worksheets', () => {
  const cat = Core.buildCatalog('Health Overview', SHEETS['Health Overview'], CONFIG, {});
  assert.ok(cat.length >= 3);
  assert.ok(!cat.some((e) => e.kind === 'static'));
});

test('Companies: Measure Names pivot to friendly headers, typed numbers and % formats', () => {
  const f = clean(Mock.tableFor('Export - Companies'));
  const n = names(f);
  assert.deepEqual(n.slice(0, 3), ['Company', 'Health Band', 'Risk Flags']);
  for (const h of ['Licensed Users', 'Utilization % (30d)', 'Active Users (30d)', 'Report Views (30d)', 'Active Days (30d)', 'Report Views (90d)', 'Report Views Trend % (90d vs prior 90d)',
    'Dormant License %', 'New Users (90d)', 'Health: Stickiness Score', 'Health Score', 'Flag: Active Users Down 2 Months', 'Risk Flag Count']) {
    assert.ok(n.includes(h), 'missing ' + h);
  }
  assert.ok(!n.some((h) => /^AGG\(|Risk \||Health \||Client Views/.test(h)), 'raw names left: ' + n.join(', '));
  assert.equal(f.rows.length, 7);
  const util = n.indexOf('Utilization % (30d)');
  assert.equal(typeof f.rows[0][util].n, 'number');
  assert.match(f.columns[util].z, /%$/);
  assert.equal(f.columns[n.indexOf('Licensed Users')].z, '#,##0');
});

test('Client Users: one row per user, dates are real dates, friendly headers', () => {
  const f = clean(Mock.tableFor('Export - Client Users'));
  const n = names(f);
  assert.deepEqual(n.slice(0, 7), ['Company', 'User Email', 'License Status', 'Site Role', 'Activity Status',
    'First Provisioned Date', 'Last Active Date']);
  assert.ok(['Active Days (30d)', 'Active Days (90d)', 'Days Since Last Active', 'Workbooks Viewed (90d)', 'Report Views (30d)'].every((h) => n.includes(h)));
  assert.ok(!n.some((h) => /login/i.test(h)), 'no login columns: ' + n.join(', '));
  const emails = f.rows.map((r) => r[1].n);
  assert.equal(new Set(emails).size, emails.length, 'one row per user');
  const active = f.rows.find((r) => r[6].n !== null);
  assert.ok(active[6].n instanceof Date);
  assert.equal(f.columns[6].z, 'yyyy-mm-dd');
  assert.ok(f.rows.some((r) => r[6].n === null), 'users who never viewed keep a blank date');
});

test('Monthly Trend: tidy by default and can spread months across columns', () => {
  const f = clean(Mock.tableFor('Export - Company Monthly Trend'));
  assert.deepEqual(names(f), ['Company', 'Month', 'Active Users', 'Report Views', 'Active Days', 'Avg Active Days per Active User']);
  assert.equal(f.columns[1].z, 'mmm yyyy');
  const w = Core.toWide(f, CONFIG.columns.periodColumns);
  assert.equal(w.rows.length, 7);
  assert.equal(w.columns[1].name, 'Active Users | Jun 2026');
});

test('every exported column has a row in Metric Definitions', () => {
  const defs = CONFIG.staticTables.definitions.rows;
  const has = (table, column) => defs.some((d) => d[0] === table && d[1] === column);
  const missing = [];
  for (const [id, sheet] of [['companies', 'Export - Companies'], ['users', 'Export - Client Users'], ['monthly', 'Export - Company Monthly Trend']]) {
    for (const c of names(clean(Mock.tableFor(sheet)))) if (!has(TABLE_OF[id], c)) missing.push(TABLE_OF[id] + ' > ' + c);
  }
  assert.deepEqual(missing, []);
  // ...and no definition describes a column that is not exported.
  const exported = {};
  for (const [id, sheet] of [['companies', 'Export - Companies'], ['users', 'Export - Client Users'], ['monthly', 'Export - Company Monthly Trend']]) {
    exported[TABLE_OF[id]] = names(clean(Mock.tableFor(sheet)));
  }
  const stale = defs.filter((d) => d[0] !== 'All tables' && !exported[d[0]].includes(d[1])).map((d) => d[0] + ' > ' + d[1]);
  assert.deepEqual(stale, []);
});

test('Metric Definitions is a static table that writes to Excel with fixed widths', () => {
  const XLSX = require('../lib/xlsx.full.min.js');
  const f = Core.staticFrame(CONFIG.staticTables.definitions);
  assert.deepEqual(names(f), ['Table', 'Column', 'What it means', 'How it is calculated']);
  assert.ok(f.rows.length > 50);
  const ws = Core.frameToSheet(XLSX, f);
  assert.equal(ws.A1.v, 'Table');
  assert.equal(ws['!cols'][3].wch, 90);
  assert.ok(ws['!autofilter']);
});

test('Excel output keeps numbers as numbers with formats and a header filter', () => {
  const XLSX = require('../lib/xlsx.full.min.js');
  const f = clean(Mock.tableFor('Export - Companies'));
  const ws = Core.frameToSheet(XLSX, f);
  assert.equal(ws.A1.v, 'Company');
  const col = names(f).indexOf('Utilization % (30d)');
  const ref = XLSX.utils.encode_cell({ r: 1, c: col });
  assert.equal(ws[ref].t, 'n');
  assert.match(ws[ref].z, /%$/);
  assert.ok(ws['!autofilter']);
});

test('CSV escapes values and writes ISO dates', () => {
  const csv = Core.frameToCsv(clean(Mock.tableFor('Export - Client Users')));
  const lines = csv.split('\r\n');
  assert.match(lines[0].replace('﻿', ''), /^Company,User Email,License Status,Site Role,Activity Status,First Provisioned Date,Last Active Date/);
  assert.ok(lines.some((l) => /^"Alpha \/ Beta Pharma",|^Alpha \/ Beta Pharma,/.test(l)));
  assert.match(lines[1], /,\d{4}-\d{2}-\d{2},/);
});

test('tab names fit Excel limits', () => {
  const used = {};
  assert.equal(Core.safeSheetName('Metric Definitions', used), 'Metric Definitions');
  assert.equal(Core.safeSheetName('Metric Definitions', used), 'Metric Definitions (2)');
});
