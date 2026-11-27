# Client Utilization Export – Tableau dashboard extension for Customer Success

Client Utilization Export adds an **Export to Excel** button to a dashboard. Clicking it opens a window where Customer Success can:

- pick from four clearly named tables,
- preview exactly what they will download,
- download one Excel workbook with a tab per table (or a single table as CSV).

Every file includes a **Metric Definitions** tab, so the numbers explain themselves when the file is forwarded.

![Export dialog](docs/export-dialog.png)

It is built on the same code as **Export Center** (the Aesthetic Insights export button). It hosts, installs and behaves the same way, and it can live on the same web host next to it.

## What's in the download

| Tab | One row per | Columns |
|---|---|---|
| **Companies** | client company | Licensed / provisioned users, active users, utilization %, users logged in, logins, login days, report views and their trend, stickiness, dormant licenses, new-user activation, the four health score components, Health Score and Health Band, six risk flags, Risk Flag Count and Risk Flags |
| **Client Users** | client user (email) | Company, license status, site role, activity status, first provisioned date, **last login date**, last report view date, **logins and login days (30d / 90d)**, days since last login, report views (30d / 90d), days since last view, active days (30d), workbooks viewed (90d) |
| **Monthly Trend** | company × month | Users logged in, logins, login days, active users, report views, avg active days per active user |
| **Metric Definitions** | metric | Table, column, what it means, how it is calculated. Scope rules come first: who counts as a client, what counts as a client report, rolling windows, and logins vs login days. |
| About this export (optional) | – | Export time, dashboard, parameter settings (N Month, risk thresholds), active filters, source worksheet for each tab |

All tabs are flat tables, ready for pivot tables and filters. Numbers are real numbers, percentages are real percentages, and dates are real dates. Every tab has a header filter row.

![Metric definitions](docs/metric-definitions.png)

### Logins vs Login Days

Tableau records a **Login** event each time the client portal opens a Tableau session. One visit often produces several: the median is 4 per user on each day they are active, and up to 60 in a day. **Logins** is included because Customer Success asked for it. **Login Days** (distinct days with a sign-in) is the number to compare between users and companies. Tableau's own *Last Login Date* user attribute is not used, because it is blank for most portal users. *Last Login Date* in the export comes from the Login events instead.

## Security

- Data is read through the **viewer's own Tableau session** with `getSummaryDataReaderAsync()`. Row-level security, user filters and the dashboard's current filter selections are already applied.
- **Nothing leaves the browser.** The Excel file is built client-side with SheetJS. There is no backend and no network calls, and both libraries are bundled in `lib/`.
- The manifest declares `full data` permission, which Tableau requires for any extension that reads worksheet data.

## Setup

### 1. Workbook (already done in `Merz_Evolus_Report_CS_Utilization.twb`)

The extension reads three worksheets that exist only to feed it:

| Worksheet | Purpose |
|---|---|
| `Export - Companies` | Company table, with filters for Client Company and the four risk-threshold parameters |
| `Export - Client Users` | User table, with filters for Client Company, License Status and Activity Status |
| `Export - Company Monthly Trend` | Monthly table, driven by the N Month parameter |

They use the CS calculations plus these new ones:

| Calculation | Definition |
|---|---|
| Client Login Event Id | Login events by client users on non-stage sites |
| User \| Last Login / Days Since Last Login | User's most recent Login event, and days since then |
| User \| License Status | Licensed / provisioned / removed |
| Logins / Login Days | All counts, plus 30d and 90d versions |
| Users Logged In | Distinct users with a Login event |
| Client Views (30d) | Report views in the last 30 days |
| Active Days (30d) | Distinct days with a report view in the last 30 days |

### 2. Build the dashboard (about 5 minutes in Tableau)

1. Create a dashboard, for example **Client Utilization**.
2. Drag in the three `Export - …` sheets. They can share the space as tiled sheets or sit in a tabbed layout. The extension can only read sheets that are on the dashboard, so keep them on it rather than hiding them.
3. Show the filter cards (Client Company, License Status, Activity Status) and the N Month parameter, so Customer Success can narrow the export. Then set the filters to **Apply to all worksheets using this data source**.
4. Add the extension (step 4 below) as a ~160×40 px object next to the title.

### 3. Host the folder

Host the folder on the same HTTPS static host as Export Center, for example `https://YOUR-HOST/utilization-export/`. There is no server code.

Then edit `UtilizationExport.trex`: set `<url>` to the hosted `index.html` and fill in the `<author>` details.

### 4. Allow it on Tableau Cloud and add it

1. As a site admin, go to *Settings → Extensions*. Add the URL to the safe list, set *Allow full data access* to **Yes**, and turn off the user prompt.
2. In the dashboard, drag an **Extension** object in, choose *Access Local Extensions*, and select `UtilizationExport.trex`.
3. Optionally, right-click the extension and choose **Configure** to rename, hide or pre-tick tables, change the button label, or add other worksheets on the dashboard (for example `2.1 Utilization by Company`).

![Configure](docs/configure.png)

### Try it locally first

```bash
cd utilization-export
npx http-server -p 8766          # or: python3 -m http.server 8766
```

Then add `UtilizationExport.localhost.trex` to the dashboard in Tableau Desktop. Port 8766 is used so it can run next to Export Center (8765).

## Check these the first time it runs in Tableau (~15 min)

The extension was tested against a mock of the Tableau API that returns data shaped like the three Export sheets. It has not yet run inside Tableau. Check:

1. **Headers.** Every column should have a friendly name. If one still shows a Tableau name (for example `User | Last Login`, `AGG(...)` or `DAY(...)`), add it to `columns.renameMap` in `js/workbook-config.js`, using the exact text from the preview.
2. **Health Band and Risk Flags.** These are on the *Detail* shelf of `Export - Companies` and should appear as columns 2–3 of the Companies tab.
3. **Numbers.** Spot-check against Snowflake. As of 2026-11-24, ZO had 7 users logged in, 221 logins (30d) and 561 logins (90d). Evolus had 3 users logged in, 71 logins (30d) and 338 logins (90d).
4. **Downloads from Tableau Desktop.** The target is Tableau Cloud in the browser. Some Desktop versions block downloads from extensions.

## Maintaining it

- **Add a column:**
  1. Add the measure to the Export sheet's Measure Values (numbers only), or the dimension to Rows. Put dates on Rows as *Exact date / Day*, not in Measure Values.
  2. If the name isn't friendly, add a rename to `columns.renameMap`.
  3. Add a row to `DEFINITIONS` in `js/workbook-config.js`.
  4. Add the column to `test/mock-tableau.js`.

  The test **"every exported column has a row in Metric Definitions"** fails until the definition is there.
- **Change a definition or a threshold:** edit `DEFINITIONS`. The thresholds themselves are Tableau parameters, and their current values appear on the About tab.
- **Brand colour:** change `--accent` in `css/styles.css`.

## How it's built

```
index.html             Button on the dashboard
dialog.html            Export window: list, preview, layout/format options, download
configure.html         Author settings (right-click the extension → Configure)
js/core.js             Pure logic: catalog, reshaping, column clean-up, Excel/CSV writing (unit-tested)
js/tableau-data.js     Reads summary data, filters and parameters via the Extensions API
js/workbook-config.js  Tables, friendly column names and the Metric Definitions  ← edit this
js/settings.js         Saves author overrides inside the workbook (key: utilizationExport.v1)
lib/                   Tableau Extensions API and SheetJS 0.18.5 (bundled, no CDN)
UtilizationExport.trex            Manifest for production (set your URL)
UtilizationExport.localhost.trex  Manifest for local testing
test/                  Unit tests, mock Tableau API, browser test
```

Differences from Export Center:
- The catalog applies to **any dashboard** that carries the Export sheets (`dashboards['*']`).
- There is a built-in **static** table (Metric Definitions) that isn't read from a worksheet.
- Tables can be marked **long-only**, so *Months as columns* only reshapes Monthly Trend.
- Internal `FILTER | …` and `Scope | …` fields are never exported or listed on the About tab.

## Tests

```bash
node --test test/core.test.js     # 10 unit tests: catalog, column names, types/formats, definitions coverage, Excel/CSV
pip install playwright && python3 test/e2e.py   # drives the dialog, button and configure page in headless Chrome
```

## Limits

- Up to 1,000,000 rows per table, read in 10k-row pages. The client user table is a few hundred rows.
- Excel tabs have a header filter but no frozen panes or text wrapping, because the bundled community SheetJS build doesn't write styles.
- Login history starts Mar 2024 on the legacy Qsight site and May 2026 on qsight-prod, so *Last Login Date* is blank for anyone who hasn't signed in since then.
