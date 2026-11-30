/*
 * Client Utilization Export – configuration for the CS Utilization workbook
 * (Merz_Evolus_Report_CS_Utilization.twb).
 *
 * The extension reads three worksheets that exist only to feed it:
 *   Export - Companies               one row per client company (utilization, activity, health score, risk flags)
 *   Export - Client Users            one row per client user (last active date, active days, report views, activity)
 *   Export - Company Monthly Trend   one row per company and month
 * Put them on a dashboard together with the extension. Any dashboard name works ('*' below).
 *
 * The "Metric definitions" table is built into the export (staticTables.definitions), so every
 * downloaded file explains its own columns. Keep it in step with the Tableau calculations.
 */
(function (root) {
  'use strict';

  // ----------------------------------------------------------------------------------------
  // Metric definitions: [Table, Column, What it means, How it is calculated]
  // Column names are the headers in the downloaded file (after renameMap below).
  // ----------------------------------------------------------------------------------------
  var ALL = 'All tables', CO = 'Companies', US = 'Client Users', MT = 'Monthly Trend';
  var DEFINITIONS = [
    // Scope – applies everywhere
    [ALL, '(scope) Client user',
      'A person at a client company. Internal staff, test accounts and stage-only accounts are left out.',
      'Excludes emails containing guidepoint / qsight / interworks / test or starting with sm-proj; members of Qsight internal groups (QSIGHT_ANALYSTS, QSIGHT_ADMIN, groups mapped to Qsight) or test groups; people whose only account is on qsight-stage. One person = one email, even with accounts on several sites.'],
    [ALL, '(scope) Client report',
      'A production report clients use. Stage, demo, trial, sandbox and test workbooks never count.',
      'Workbook ENV = Prod in TC_WORKBOOK_MAP_CLEAN_V, not on the qsight-stage site, and the name does not contain DEMO / STAGE / SANDBOX / TRIAL / TEST / _DEV.'],
    [ALL, '(scope) Report view',
      'One time a client user opened a view (dashboard tab) of a client report. This is the activity measure everywhere.',
      'Tableau Admin Insights "Access View" event on a client report by a client user.'],
    [ALL, '(scope) Active / activity',
      'A user is active on a day when they open at least one client report view that day. Tableau sign-ins (Login events) are not used.',
      'Login events only mark the portal starting a Tableau session (median 4 a day per user); every day with a login also has report views, so views are the cleaner measure and carry the product.'],
    [ALL, '(scope) Rolling windows (30d / 90d)',
      'Counted back from the most recent activity in the data, not from today.',
      '30d = last 30 days up to the latest event in the data; 90d likewise; "prior 90d" = days 91-180. If the data is a few days old, windows still cover full periods.'],
    [ALL, '(scope) Data source and history',
      'Tableau Cloud Admin Insights, read through your own Tableau session with the dashboard filters applied.',
      'Report view history starts Mar 2024 on the legacy Qsight site and May 2026 on qsight-prod. Numbers reflect the last data refresh.'],

    // Companies
    [CO, 'Company', 'Client company the user belongs to.',
      'From the user\'s Tableau groups via COMPANY_GROUP_MAPPING_KEEP. Someone in two client groups shows as "A / B"; someone in no client group shows as "Unmapped".'],
    [CO, 'Provisioned Users', 'Client users who currently have an account, with or without a license.',
      'Distinct client users with a current account on a client site.'],
    [CO, 'Licensed Users', 'Client users who currently hold a license (seats in use).',
      'Provisioned users whose site role is not "Unlicensed".'],
    [CO, 'Active Licensed Users (30d)', 'Licensed users who opened a client report in the last 30 days.',
      'Distinct licensed client users with at least one report view in the 30-day window.'],
    [CO, 'Active Licensed Users (90d)', 'Licensed users who opened a client report in the last 90 days.',
      'Same as above over 90 days.'],
    [CO, 'Utilization % (30d)', 'Share of licenses actively used in the last 30 days.',
      'Active Licensed Users (30d) / Licensed Users.'],
    [CO, 'Utilization % (90d)', 'Share of licenses used at least once in the last 90 days.',
      'Active Licensed Users (90d) / Licensed Users.'],
    [CO, 'Active Users (30d)', 'Client users (licensed or not) who opened a client report in the last 30 days.',
      'Distinct client users with at least one report view in the 30-day window.'],
    [CO, 'Report Views (30d)', 'Total report views in the last 30 days.', 'Count of report views in the 30-day window.'],
    [CO, 'Active Days (30d)', 'Total days with activity across the company\'s users in the last 30 days.',
      'Distinct user-days with at least one report view in the 30-day window.'],
    [CO, 'Report Views (90d)', 'Total report views in the last 90 days.', 'Count of report views in the 90-day window.'],
    [CO, 'Report Views (prior 90d)', 'Report views in the 90 days before that (days 91-180).',
      'Count of report views 91-180 days back.'],
    [CO, 'Report Views Trend % (90d vs prior 90d)', 'Whether usage is growing or shrinking.',
      '(Report Views (90d) - Report Views (prior 90d)) / Report Views (prior 90d). Blank when there were no views in the prior period.'],
    [CO, 'Avg Active Days per Active User (30d)', 'How often active users come back (stickiness).',
      'Distinct user-days with a report view in the last 30 days / users with a report view in the last 30 days.'],
    [CO, 'Dormant Licensed Users', 'Licensed users who have not opened a client report in over 90 days, or never.',
      'Licensed users whose last report view is more than 90 days ago or who have none.'],
    [CO, 'Dormant License %', 'Share of licenses that are sitting unused.', 'Dormant Licensed Users / Licensed Users.'],
    [CO, 'New Users (90d)', 'Client users first given an account in the last 90 days.',
      'Users whose earliest account creation date (across all sites) is within 90 days.'],
    [CO, 'New User Activation %', 'How many new users actually started using the reports.',
      'Share of New Users (90d) whose first report view came within 30 days of their account being created.'],
    [CO, 'Health: Utilization 30d Score', 'Health score component (0-100).', 'Utilization % (30d) x 100, capped at 100.'],
    [CO, 'Health: Utilization 90d Score', 'Health score component (0-100).', 'Utilization % (90d) x 100, capped at 100.'],
    [CO, 'Health: Stickiness Score', 'Health score component (0-100).',
      'Avg Active Days per Active User (30d) / 4 x 100, capped at 100 (4+ active days a month = 100).'],
    [CO, 'Health: Views Trend Score', 'Health score component (0-100). 50 = flat usage.',
      '50 + 50 x Report Views Trend %, kept between 0 and 100. 100 if views started this period; 0 if there are no views in either period.'],
    [CO, 'Health Score', 'Overall account health (0-100). Higher is healthier.',
      '35% Utilization 30d Score + 25% Utilization 90d Score + 15% Stickiness Score + 25% Views Trend Score, rounded. Blank when the company has no licensed users.'],
    [CO, 'Health Band', 'Health Score in words.', 'Healthy = 70 or more; Watch = 40-69; At Risk = below 40; "No licensed users" when there is nothing to score.'],
    [CO, 'Flag: Low Utilization', '1 = fewer than half of the licenses were used in the last 30 days.',
      'Utilization % (30d) below the "Threshold | Low Utilization (30d)" parameter (default 50%).'],
    [CO, 'Flag: Views Declining', '1 = report views dropped sharply versus the prior 90 days.',
      'Report Views Trend % at or below the "Threshold | Views Decline" parameter (default -20%).'],
    [CO, 'Flag: Active Users Down 2 Months', '1 = active users fell two months in a row.',
      'Active users in the last full month < the month before < the month before that.'],
    [CO, 'Flag: No Activity (30d)', '1 = no licensed user opened a report in the last 30 days.',
      'Licensed Users > 0 and Active Licensed Users (30d) = 0.'],
    [CO, 'Flag: High Dormant Licenses', '1 = a large share of licenses is unused.',
      'Dormant License % at or above the "Threshold | Dormant License Share" parameter (default 25%).'],
    [CO, 'Flag: Low New-User Activation', '1 = most new users have not started using the reports.',
      'New Users (90d) > 0 and New User Activation % below the "Threshold | Low New-User Activation" parameter (default 50%).'],
    [CO, 'Risk Flag Count', 'How many risk flags are raised (0-6).', 'Sum of the six Flag columns.'],
    [CO, 'Risk Flags', 'The raised flags, in words.', 'List of the flags equal to 1.'],

    // Client users
    [US, 'Company', 'Client company the user belongs to.', 'See Companies > Company.'],
    [US, 'User Email', 'The user\'s Tableau username (email).', 'Lower-cased; one row per person.'],
    [US, 'License Status', 'Whether the account holds a license.',
      'Licensed = current account on a client site with a site role other than Unlicensed. Provisioned (unlicensed) = current account exists but its site role is Unlicensed (no seat). Removed = no current account.'],
    [US, 'Site Role', 'Current Tableau site role (e.g. Viewer).', 'From the user\'s current account on a client site.'],
    [US, 'Activity Status', 'How recently the user opened a client report.',
      '1 - Active (<=30d), 2 - Lapsing (31-90d), 3 - Dormant (>90d), 4 - Never viewed. Based on Days Since Last Report View.'],
    [US, 'First Provisioned Date', 'When the person first got an account.', 'Earliest account creation date across all sites.'],
    [US, 'Last Active Date', 'Most recent day the user opened a client report.', 'Latest report view event. Blank = no report view in the available history.'],
    [US, 'Report Views (30d)', 'Report views in the last 30 days.', 'Count of report views in the 30-day window.'],
    [US, 'Report Views (90d)', 'Report views in the last 90 days.', 'Count of report views in the 90-day window.'],
    [US, 'Days Since Last Active', 'Days between the last report view and the latest data.', 'Latest event date in the data - Last Active Date. Blank if never.'],
    [US, 'Active Days (30d)', 'Number of different days the user opened a report in the last 30 days.', 'Distinct dates with at least one report view.'],
    [US, 'Active Days (90d)', 'Number of different days the user opened a report in the last 90 days.', 'Distinct dates with at least one report view.'],
    [US, 'Workbooks Viewed (90d)', 'How many different client reports the user opened in the last 90 days.', 'Distinct client workbooks with a report view.'],

    // Monthly trend
    [MT, 'Company', 'Client company.', 'See Companies > Company.'],
    [MT, 'Month', 'Calendar month of the activity.', 'Month of the event date. The latest month may be partial. The number of months follows the N Month setting on the dashboard.'],
    [MT, 'Active Users', 'Client users who opened a client report that month.', 'Distinct client users with a report view in the month.'],
    [MT, 'Report Views', 'Report views that month.', 'Count of report views in the month.'],
    [MT, 'Active Days', 'Total days with activity across the company\'s users that month.', 'Distinct user-days with at least one report view in the month.'],
    [MT, 'Avg Active Days per Active User', 'How many days in the month an active user came back.', 'Distinct user-days with a report view / Active Users.']
  ];

  root.EXPORT_CENTER_CONFIG = {
    workbook: 'Qsight',

    rules: { excludeSheets: ['^Title', 'Filter'] },

    columns: {
      hideColumns: [],
      // Internal helper filters / fields: never exported and not listed on the About tab.
      dropColumns: ['^FILTER \\|', '^Scope \\|'],
      // Tableau field / calculation captions -> headers Customer Success sees.
      renameMap: {
        'Client Company': 'Company',
        'User Key (email)': 'User Email',
        'User | License Status': 'License Status',
        'User | Current Site Role': 'Site Role',
        'User | Activity Status': 'Activity Status',
        'User | First Provisioned Date (Day)': 'First Provisioned Date',
        'User | First Provisioned Date': 'First Provisioned Date',
        'Event Date (Month)': 'Month',
        'Event Date': 'Month',
        'User | Last Active Date (Day)': 'Last Active Date',
        'User | Last Active Date': 'Last Active Date',
        'Days Since Last Active (user)': 'Days Since Last Active',
        'Active Users (30d, any license)': 'Active Users (30d)',
        'Active User-Days (30d)': 'Active Days (30d)',
        'Active User-Days': 'Active Days',
        'Client Views': 'Report Views',
        'Client Views (30d)': 'Report Views (30d)',
        'Client Views (90d)': 'Report Views (90d)',
        'Client Views (prior 90d)': 'Report Views (prior 90d)',
        'Views Trend % (90d vs prior 90d)': 'Report Views Trend % (90d vs prior 90d)',
        'Client Workbooks Viewed (90d)': 'Workbooks Viewed (90d)',
        'Dormant / Never-Viewed Licensed Users': 'Dormant Licensed Users',
        'Dormant License Share': 'Dormant License %',
        'New Users (first provisioned, last 90d)': 'New Users (90d)',
        'Health | Utilization 30d (0-100)': 'Health: Utilization 30d Score',
        'Health | Utilization 90d (0-100)': 'Health: Utilization 90d Score',
        'Health | Stickiness (0-100)': 'Health: Stickiness Score',
        'Health | Views Trend (0-100)': 'Health: Views Trend Score',
        'Risk | Low Utilization': 'Flag: Low Utilization',
        'Risk | Views Declining': 'Flag: Views Declining',
        'Risk | Active Users Down 2 Months Running': 'Flag: Active Users Down 2 Months',
        'Risk | No Activity (30d)': 'Flag: No Activity (30d)',
        'Risk | High Dormant Licenses': 'Flag: High Dormant Licenses',
        'Risk | Low New-User Activation': 'Flag: Low New-User Activation'
      },
      // Used by the "Months as columns" layout (Monthly Trend only).
      periodColumns: ['^Month$']
    },

    // Parameters listed on the "About this export" tab.
    readmeParameters: [
      'N Month', 'Threshold | Low Utilization (30d)', 'Threshold | Views Decline (90d vs prior)',
      'Threshold | Dormant License Share', 'Threshold | Low New-User Activation'
    ],

    // Reference tables that ship with the extension.
    staticTables: {
      definitions: {
        columns: ['Table', 'Column', 'What it means', 'How it is calculated'],
        widths: [16, 40, 60, 90],
        rows: DEFINITIONS
      }
    },

    // ----- Catalog: any dashboard that carries the Export - sheets ---------------------------
    dashboards: {
      '*': {
        exports: [
          { id: 'companies', label: 'Companies', section: 'Summary', sheets: ['Export - Companies'],
            description: 'One row per client company: licenses, utilization, activity, health score and risk flags',
            defaultSelected: true, longOnly: true },
          { id: 'users', label: 'Client Users', section: 'Detail', sheets: ['Export - Client Users'],
            description: 'One row per client user: last active date, active days, report views, activity status',
            defaultSelected: true, longOnly: true },
          { id: 'monthly', label: 'Monthly Trend', section: 'Trends', sheets: ['Export - Company Monthly Trend'],
            description: 'Active users, report views and active days by company and month',
            defaultSelected: true },
          { id: 'definitions', label: 'Metric Definitions', section: 'Reference', kind: 'static',
            description: 'What every column means and how it is calculated',
            defaultSelected: true }
        ]
      }
    }
  };
})(typeof self !== 'undefined' ? self : this);
