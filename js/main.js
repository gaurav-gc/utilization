/* Client Utilization Export – the small button that lives on the dashboard. */
(function () {
  'use strict';

  var DIALOG_URL = new URL('dialog.html', window.location.href).href;
  var CONFIG_URL = new URL('configure.html', window.location.href).href;

  function show(msg) {
    var el = document.getElementById('msg');
    el.textContent = msg;
    el.classList.remove('hidden');
  }

  async function openDialog() {
    try {
      await tableau.extensions.ui.displayDialogAsync(DIALOG_URL, '', { width: 960, height: 640 });
    } catch (e) {
      // DialogClosedByUser is a normal outcome.
      if (e && e.errorCode === tableau.ErrorCodes.DialogClosedByUser) return;
      show('Could not open export window: ' + (e.message || e));
    }
  }

  async function openConfigure() {
    try {
      await tableau.extensions.ui.displayDialogAsync(CONFIG_URL, '', { width: 860, height: 620 });
    } catch (e) {
      if (e && e.errorCode === tableau.ErrorCodes.DialogClosedByUser) return;
      show('Could not open configuration: ' + (e.message || e));
    }
  }

  document.addEventListener('DOMContentLoaded', async function () {
    try {
      await tableau.extensions.initializeAsync({ configure: openConfigure });
      var s = ExportSettings.read();
      if (s.buttonLabel) document.getElementById('open-label').textContent = s.buttonLabel;
      var btn = document.getElementById('open');
      btn.disabled = false;
      btn.addEventListener('click', openDialog);
    } catch (e) {
      show('Utilization Export failed to start: ' + (e.message || e));
    }
  });
})();
