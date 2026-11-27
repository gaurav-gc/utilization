/* Client Utilization Export – author settings saved inside the workbook (one set per extension instance / dashboard). */
(function (root) {
  'use strict';
  var KEY = 'utilizationExport.v1';

  function read() {
    try {
      var raw = tableau.extensions.settings.get(KEY);
      return raw ? JSON.parse(raw) : {};
    } catch (e) { return {}; }
  }

  async function write(obj) {
    tableau.extensions.settings.set(KEY, JSON.stringify(obj || {}));
    await tableau.extensions.settings.saveAsync();
  }

  root.ExportSettings = { read: read, write: write };
})(typeof self !== 'undefined' ? self : this);
