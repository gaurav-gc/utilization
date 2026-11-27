/* Worksheet names per dashboard, as in Merz_Evolus_Report_CS_Utilization.twb (Export - sheets + a few CS sheets). */
var DASHBOARD_SHEETS = {
  'Client Utilization': [
    'Export - Companies',
    'Export - Client Users',
    'Export - Company Monthly Trend',
    '2.1 Utilization by Company',
    '4.2 Health Score Ranking'
  ],
  // A dashboard without the Export sheets (extension falls back to listing its worksheets).
  'Health Overview': [
    '4.1 Health Score Card',
    '4.2 Health Score Ranking',
    '5.2 Risk Watchlist'
  ]
};
if (typeof module === 'object' && module.exports) module.exports = DASHBOARD_SHEETS;
