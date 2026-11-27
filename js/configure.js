/* Client Utilization Export – author configuration dialog (opened from the extension's "Configure" menu). */
(function () {
  'use strict';
  var Core = window.ExportCore;
  var CONFIG = window.EXPORT_CENTER_CONFIG || {};
  var $ = function (id) { return document.getElementById(id); };
  var entries = [], extrasCandidates = [], settings = {};

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function render(dash) {
    var sheetNames = dash.worksheets.map(function (w) { return w.name; });
    // Build with every entry visible (including hidden ones) so they can be switched back on.
    entries = Core.buildCatalog(dash.name, sheetNames, CONFIG, {
      overrides: settings.overrides, extras: settings.extras, includeHidden: true
    });

    $('rows').innerHTML = entries.map(function (e) {
      return '<tr data-id="' + esc(e.id) + '" class="' + (e.hidden ? 'off' : '') + '">' +
        '<td><input type="checkbox" class="show"' + (e.hidden ? '' : ' checked') + '></td>' +
        '<td><input type="checkbox" class="pre"' + (e.selected ? ' checked' : '') + '></td>' +
        '<td><input type="text" class="label" value="' + esc(e.label) + '"><div class="src">' + esc(e.sheets.join('  →  ')) + '</div></td>' +
        '<td><input type="text" class="section" value="' + esc(e.section) + '"></td>' +
        '<td><input type="text" class="desc" value="' + esc(e.description) + '"></td></tr>';
    }).join('');

    var used = {};
    entries.forEach(function (e) { e.sheets.forEach(function (s) { used[s] = true; }); });
    extrasCandidates = sheetNames.filter(function (n) { return !used[n]; });
    $('extras').innerHTML = extrasCandidates.length ? extrasCandidates.map(function (n) {
      return '<tr data-sheet="' + esc(n) + '"><td style="width:52px"><input type="checkbox" class="add"></td><td>' + esc(n) + '</td></tr>';
    }).join('') : '<tr><td class="src">Every worksheet is already covered.</td></tr>';

    $('buttonLabel').value = settings.buttonLabel || '';
    $('defaultLayout').value = settings.defaultLayout || 'long';
  }

  function collect() {
    var overrides = {};
    Array.prototype.forEach.call($('rows').querySelectorAll('tr'), function (tr) {
      var id = tr.getAttribute('data-id');
      var base = entries.filter(function (e) { return e.id === id; })[0];
      overrides[id] = {
        hidden: !tr.querySelector('.show').checked,
        selected: tr.querySelector('.pre').checked,
        label: tr.querySelector('.label').value.trim() || base.label,
        section: tr.querySelector('.section').value.trim() || base.section,
        description: tr.querySelector('.desc').value.trim()
      };
    });
    var extras = (settings.extras || []).slice();
    Array.prototype.forEach.call($('extras').querySelectorAll('tr[data-sheet]'), function (tr) {
      if (!tr.querySelector('.add').checked) return;
      var sheet = tr.getAttribute('data-sheet');
      extras.push({ id: 'extra-' + Core.slug(sheet), label: Core.friendlySheetName(sheet), section: 'More views', sheets: [sheet] });
    });
    return {
      overrides: overrides,
      extras: extras,
      buttonLabel: $('buttonLabel').value.trim(),
      defaultLayout: $('defaultLayout').value
    };
  }

  document.addEventListener('DOMContentLoaded', async function () {
    try {
      await tableau.extensions.initializeDialogAsync();
      var dash = tableau.extensions.dashboardContent.dashboard;
      $('dash-name').textContent = ' · ' + dash.name;
      settings = ExportSettings.read();
      render(dash);

      $('rows').addEventListener('change', function (ev) {
        if (ev.target.classList.contains('show')) ev.target.closest('tr').classList.toggle('off', !ev.target.checked);
      });
      $('save').addEventListener('click', async function () {
        try {
          await ExportSettings.write(collect());
          tableau.extensions.ui.closeDialog('saved');
        } catch (e) {
          $('status').className = 'status err';
          $('status').textContent = 'Could not save: ' + (e.message || e);
        }
      });
      $('reset').addEventListener('click', function () { settings = {}; render(dash); });
      $('cancel').addEventListener('click', function () { tableau.extensions.ui.closeDialog(''); });
    } catch (e) {
      $('rows').innerHTML = '<tr><td style="color:var(--err)">Could not load: ' + esc(e.message || e) + '</td></tr>';
    }
  });
})();
