# centTrace project context

Last updated: 2026-12-15

## Purpose

centTrace is a Zoho Catalyst web application for recording automation-bug debugging, measuring time, reviewing personal and team trends, tracking duplicate long-pending failures, and tracking unstabilized NEW CASE breakages.

The application requires Zoho/Catalyst sign-in. Data Store access is performed by the Advanced I/O function with Admin SDK scope, while the function obtains the authenticated Catalyst user and enforces owner/profile behavior itself.

## Active source layout

- `cent-trace/src/App.js`: Catalyst authentication wrapper, sign-in card, and tracker iframe.
- `cent-trace/src/loginWidget.js` and `cent-trace/src/App.css`: the sign-in card styling. The Catalyst embedded sign-in widget is a same-origin iframe (`#iam_iframe`) whose own card is forced to `min-height:320px` by the SDK in providers-only mode, which clipped the Zoho button inside a default 150px frame. `watchLoginWidget` waits for the real widget document, then injects CSS that strips it down to a single full-width Zoho button (it also resets a hidden form margin, a float, and `display:table-cell` on `.signin_box`, and centres the label, which Zoho draws as an absolutely positioned `::after`). If the widget markup changes after a Catalyst SDK upgrade, re-check that the button is still visible without scrolling; the card falls back to a taller unstyled frame if the restyle cannot be applied within 6 seconds. The sign-in screen uses the tracker's palette and fonts (Manrope and DM Mono are loaded in `cent-trace/public/index.html`).
- `cent-trace/public/tracker/index.html`: deployed tracker markup and asset loading.
- `cent-trace/public/tracker/db-sync.js`: Data Store synchronization, CRM lookup, and timer start/pause/resume/complete API calls.
- `cent-trace/public/tracker/timer.js`: Today dashboard, live timers, pagination, completion and deletion UI.
- `cent-trace/public/tracker/historical-dashboard-v3.js`: Bug Summary charts and owner drill-down.
- `cent-trace/public/tracker/time-chart.js`: user/week time chart, daily bug breakdown, weekly and daily averages.
- `cent-trace/public/tracker/long-pending-dashboard.js`: Long Pending Issues dashboard and findings logs.
- `cent-trace/public/tracker/unstabilized-cases.js`: NEW CASE/Unique ID dashboard and Stabilized workflow.
- `cent-trace/public/tracker/restriction.js`: signed-in user's bugs from the CRM Restriction custom view, including the per-row Aalam analysis dialog.
- `cent-trace/public/tracker/restriction-analysis-sync.js`: account-scoped Web Locks for queued and running analyses, with BroadcastChannel updates and report delivery to other tabs.
- `cent-trace/public/tracker/profiles.js`: Admin profile management.
- `cent-trace/public/tracker/views.js`: hash/view navigation, role visibility, and triggering the page-change animation.
- `cent-trace/public/tracker/page-transitions.css`: sidebar hover/active polish and the page-change animation (purely visual; no data or flow logic).
- `cent-trace/public/tracker/dropdowns.js`: shared picker for AI Integrations and Restriction, plus outside-click, Escape, view-change, and dialog-close behavior for custom dropdowns.
- `cent-trace/public/tracker/analytics.css` and `timer.css`: tracker UI styles.
- `functions/cent_trace_function/handler.js`: all backend endpoints, Data Store access, Catalyst profiles, and CRM reads. `aalam-analysis.js` invokes the configured Aalam MCP tool.
- `functions/cent_trace_function/test/`: Node built-in test suite (`npm test` from `functions/cent_trace_function/`, no extra dependencies). `support/crmHarness.js` runs the real `POST /crm/notifications/webhook` route with a fake Catalyst SDK, fake CRM `fetch`, and fake Data Store, so `crmWebhookCategories.test.js` characterizes how a CRM edit becomes a centTrace category (Product Issue vs later Fixed, prediction reporters, closure outcomes, changeset classification, NEW CASE/MissedRows/ZeroRows priority, Release Build, owner transfer, the CRM settling delay and status freshness, latest-tracking-row selection, and the persisted session/bug fields). Run it after any change to the webhook categorization in `handler.js`; when a CRM categorization rule intentionally changes, update the matching test in the same change.
- `functions/cent_trace_function/catalyst-config.json`: Advanced I/O function deployment metadata. It contains no client secret.
- `catalyst.json`: deploy targets.

The similarly named HTML, CSS, and JavaScript files at the repository root are old prototypes. Do not modify them for current product changes.

## Data Store tables

The exact table names required by `handler.js` are:

### Bugs

Application columns:

- `bug_link`
- `bug_title`
- `milestone`
- `release_type`
- `category`
- `feature`
- `owner_zuid`
- `owner_name`
- `status`
- `verified_date`
- `total_elapsed_seconds`
- `notes`
- `assigned_user_name`
- `assigned_user_zuid`
- `dependency_service_name`: Text column. Populated when a bug closes as `OtherDependencyIssues` (CRM Automation Bug Status "Dependency Service") or `NotReproduciblePI` (CRM Automation Bug Status "Not Reproducible PI"/"Not Repro PI"), from CRM's `Dependency_Service_Name` field. Kept separate from `assigned_user_name`/`assigned_user_zuid` (which are reserved for reassigned/reporting users) to avoid confusing the two.
- `failure_id`
- `source`
- `is_archived`

### DebugSessions

Application columns:

- `bug_id`: references the parent Bugs row ID.
- `started_at`
- `ended_at`
- `elapsed_seconds`
- `session_status`
- `started_by_zuid`
- `started_by_name`

### LongPendingBugs

- `failure_id`
- `feature_name`
- `breakage`
- `bug_link`
- `bug_title`
- `owner_name`

### LongPendingLogs

- `failure_id`
- `finding`
- `owner_name`
- `bug_link`

### UserProfiles

- `user_zuid`
- `user_name`
- `email`
- `role`: `ADMIN` or `STANDARD`.
- `is_active`

### StabilizedCases

- `unique_id`
- `feature_name`
- `stabilized_by_zuid`
- `stabilized_by_name`

### AutomationChangesets

- `bug_url`: CRM bug URL that first introduced the changeset.
- `automation_changeset`: unique CRM Automation Changeset value, first stored by the bug that introduces it (row's `CREATEDTIME`, in India time, marks that first-use day). Any bug — including the same bug reopened later, or a different bug — closed with that same changeset on that same India-calendar day is categorized `AutomationCodeFix`. Starting the next India-calendar day, any bug (the same one reopened, or a different one) closed with that changeset is categorized `AlreadyFixed_AI`, permanently (the day only ever advances, so this never reverts to `AutomationCodeFix`).

## Authentication and profiles

- The web client uses Catalyst Embedded Authentication and a Zoho social-login-only form.
- Public Signup must be enabled in the Catalyst project for any Zoho user to sign in without a manual invitation.
- The backend rejects unauthenticated calls with HTTP 401.
- `UserProfiles` is the persistent role source.
- Users without a saved profile default to `ADMIN`.
- A saved `UserProfiles` role takes precedence, so an admin can still downgrade a specific user to `STANDARD`.
- Standard users see only their own live Bugs, Bug Summary data, Long Pending Issues, and other owner-scoped data.
- Admin users can inspect organization-wide Bug Summary data (via a user picker, same pattern as Time Chart), select users in Time Chart, and manage profiles.

## CRM connections

The function performs CRM GET requests only. Never modify CRM data.

Required Catalyst Connection Link Names:

- `crm_bug_lookup`: reads Bugs custom-module records using `ZohoCRM.modules.READ`, searches prior filings using `ZohoSearch.securesearch.READ`, and creates or renews the CRM notification subscription using `ZohoCRM.notifications.CREATE`. The 2026-12-14 Development connection screenshot confirms that the connection is active and all three scopes are granted.
- `crm_org_users`: reads all CRM organization users. Minimum OAuth scope: `ZohoCRM.users.READ`.

The active Development project has connected resources with link names `crm_bug_lookup` and `crm_org_users`, matching the function constants. It also has `crm_restriction_bugs_user`, which the current function does not use. The restriction connection must not be substituted for `crm_bug_lookup` because it has broader module access and does not supply the notification permission.

These names are constants near the top of `functions/cent_trace_function/handler.js`. Connections and OAuth grants are project-specific and must be recreated when moving Catalyst projects. If different link names are created, update the constants and redeploy.

CRM lookups use the India API domain and CRM v8 endpoints. The application retrieves only fields such as Name, Report_Name, Feature_Name, Unique_ID, FailureID, and Breakage. Exact-record requests do not send list-only approval/conversion filters; if CRM v8 returns a server/compatibility error, the read is retried through v2.2. Unstabilized-case enrichment first performs a batched ID lookup and then fetches unmatched records and records with blank Unique IDs through this exact-record path. The complete-record fallback accepts populated alternate/numbered Unique ID API names such as `Unique_ID_1`. If the connection cannot access requested records, or the Unique ID field is empty or hidden for every record, the API reports the specific CRM connection/field problem instead of silently returning empty Unique IDs.

CRM bug changes are received at `POST /crm/notifications/webhook`. This is the only function route intended to accept a request without a Catalyst user session. It validates the notification `token` against the `CRM_NOTIFICATION_TOKEN` function environment variable, ignores CRM records that have no active centTrace bug, then reads and reconciles only the affected tracked records. Configure `CRM_NOTIFICATION_URL`, `CRM_NOTIFICATION_TOKEN`, and `CRM_NOTIFICATION_CHANNEL_ID` as function environment variables. In the active Development project, `CRM_NOTIFICATION_URL` is `https://centtrace-60047414473.development.catalystserverless.in/server/cent_trace_function/crm/notifications/webhook`. An authenticated user whose email is `vishwa.sr@zohocorp.com` (the only account allowed; other Admins get 403) can create or renew the seven-day CRM `Bugs.edit` subscription through `POST /crm/notifications/subscribe`, and the Profiles page shows the "Reconnect CRM sync" button and the "Debug CRM tracking" card (`GET /crm/bugs/:id/debug-tracking`, same email restriction) only to that account — `GET /profiles` returns `crm_tools: true` for it, and the client hides both cards otherwise. The webhook handler also self-renews this subscription on every successful notification (best-effort, swallowing failures) so the channel's expiry keeps getting pushed out as long as CRM edits keep happening — this is what prevents the subscription from silently lapsing after ~7 days of no manual renewal, which previously caused tracked bugs to permanently stop closing in centTrace no matter how many times they were re-fixed in CRM (no notifications were arriving at all once the channel expired). If CRM edits ever stop reflecting in centTrace again (e.g. after the Development project itself has been idle for a long stretch), use the Reconnect CRM sync button first before investigating category logic. Catalyst Security Rules must allow the webhook route while keeping all other function routes authenticated.

## Product behavior already implemented

- Today shows only the authenticated user's investigating bugs and bugs closed today, ten bugs per page with the shared Previous/Next/numbered pagination bar (shown only when more than ten bugs); row numbers continue across pages and the page resets to 1 on view change.
- Today separates “Investigated this week” (all completed categories) from “Actually fixed this week” (only `AutomationCodeFix` and `AlreadyFixed_AI`), ported from Harish’s root prototype commit `429dfda` into the active tracker. Both are authenticated-user-specific and calculated server-side by `/bugs/fixed-this-week`, which returns `fixed_this_week` (all completions, retained for compatibility) and `actual_fixed_this_week`. It reads all Bugs through the iterable-row API and matches migrated ownership with `isStoredBugOwner`; archived rows and dates outside the current India-calendar Sunday–Saturday week are excluded. The client computes the same category split as a fallback.
- Weeks run Sunday 12:00 AM through Saturday 11:59 PM in Asia/Kolkata.
- Bug Summary is scoped to the signed-in user by default. Its Data Store history is loaded through the owner-scoped `/bugs/summary` endpoint, then combined with that user's imported workbook history. `/bugs/summary` and `POST /bugs/classification` use `isStoredBugOwner` (Catalyst user identifier or exact normalized owner name) because the 2026-10-14 migrated Bugs keep the previous project's `owner_zuid`; a strict identifier match hid every bug before the migration date. Workbook rows carry first names only ("Vishwa", "Harish"), so `historical-dashboard-v3.js` also matches them against the first word of the signed-in display name. Admin profiles additionally get a user picker (same pattern as the Time Chart picker, backed by `GET /profiles`) in the Bug Summary toolbar; selecting another user calls `GET /bugs/summary?target_zuid=&target_name=` so the admin sees that user's own Bug Summary. Editing a bug from this view is strictly owner-only (no Admin override) — viewing someone else's summary never grants edit rights over their bugs.
- The Bug Summary toolbar has a "Copy link to this report" button that shares the exact period (`?mode=day|week|month&period=...`) and viewed owner (`&user=<email>`) as query params on `tracker/index.html#bug-summary`, read back out on load by `historical-dashboard-v3.js`. The `user` param is always written into the link, even when sharing your own report: a link with no `user` param is ambiguous once shared elsewhere — it resolves to whoever actually opens it, not the person who copied it (observed: a link copied from Vishwa's own view with no `user` param showed Harish's own bugs when Harish opened it, since "no `user` param" means "show the signed-in viewer"). New Catalyst users default to the Admin role (`db-sync.js`'s `clientProfile` fallback is `{"role":"ADMIN"}` until `GET /profiles` resolves their real role) — this is why a link to someone else's report can appear to work for a brand-new account. Only Admins can resolve a `user` param that points at someone other than themselves (same restriction as the in-app picker); a non-Admin opening a link for someone else does **not** silently fall back to showing their own bugs (that previously looked exactly like "the link shows the wrong person's data" to whoever shared it) — it shows an explicit "Access not provided" notice instead (`deepLinkAccessDenied` in `historical-dashboard-v3.js`), while a link to your own email still just works for anyone. The link still requires a normal Catalyst/Zoho sign-in; it never bypasses auth.
- Bug Summary includes the provided Excel workbook history plus fixed Data Store bugs.
- Live tracker lists never use browser fallback records; current bugs come from Data Store.
- All-bugs pagination is ten bugs per page.
- Switching dashboards from the sidebar plays a short animation: the new view's top-level blocks rise and fade in with a small stagger, and a thin accent line sweeps across the top. `views.js` adds `.page-enter` to the new view container and `.page-changing` to `main` only when the view actually changes (not on the per-second Today re-render, not on the duplicate click/hashchange), then removes them after ~0.9s. The animation is disabled under `prefers-reduced-motion`.
- Active timer state survives reload and duplicated tabs through persisted DebugSessions timing.
- Timers support pause and resume. Today and Restriction apply the saved result to the current bug row, and background reads that overlap a completed timer action cannot replace it with older state. Repeating Pause on a paused timer returns its saved state. The shared Pause, Resume, and Finish session lookup filters by bug ID in ZCQL and sorts by creation time in Node.js. If Catalyst returns “Error occurred during query processing,” the function reads sessions through the paginated Data Store API and matches the bug ID before calculating elapsed time.
- Completing a bug stores duration, category, notes, optional assigned user, and CRM-derived metadata.
- **Automatic bug closing is active (resumed 2026-10-28).** When a tracked bug is closed in CRM, the CRM `Bugs.edit` webhook closes the matching INVESTIGATING (or paused) centTrace bug, ends its running session, stores the total duration and category, and sets `verified_date`. `holdCrmAutoCompletion` in `handler.js` is the master switch; setting it to `true` stops all webhook completions (the bug then only gets title, feature, Failure ID, milestone, and release metadata refreshed and closes through the Finish form, `/bugs/complete`). Manual closing through the Finish form remains available. Bugs closed manually or by the webhook can have their category and assignee edited from the Bug details dialog. Automatic closing depends on the deployed function, the `CRM_NOTIFICATION_*` environment variables, and a live seven-day CRM subscription that an Admin renews through `POST /crm/notifications/subscribe`.
- CRM edit notifications close active centTrace timers according to this priority: a NEW CASE BREAKAGE subject, a MissedRows subject, a ZeroRows subject, a Product Issue in the CRM Bug Tracking rows, CRM closure outcome, Release Build Bugs layout, then open-bug owner transfer. A bug whose CRM subject contains "new case" always closes as `NEW_CASE Bug` in centTrace, overriding any other CRM transition (Fixed/Automation Changeset, Account Specific, Not Reproducible, Product Issue, Release Build layout, or owner transfer) that would otherwise complete it; it gets no assignee and writes no `AutomationChangesets` row. The same override applies to a bug whose CRM subject contains "missed rows" (`/missed[ _-]*rows/i`): it always closes as `MissedRows` in centTrace regardless of which CRM transition completes it (Fixed/Automation Changeset, Account Specific, Not Reproducible, Product Issue, Release Build layout, or owner transfer), taking priority immediately after the NEW_CASE check. The same override applies again to a bug whose CRM subject contains "zero rows" (`/zero[ _-]*rows/i`): it always closes as `ZeroRows` in centTrace regardless of which CRM transition completes it, taking priority immediately after the MissedRows check (previously `ZeroRows` was only a low-priority fallback used when the bug closed with no other recognized outcome; it is now resolved the same way as NEW_CASE/MissedRows, independent of the specific CRM transition). The set of Automation_Bug_Status/Status values that count as a terminal CRM closure at all (`closedAutomationOutcomes`/`isClosedAutomationOutcome` in `handler.js`, shared by the live webhook's retry loop, the main categorization, and the `debug-tracking` diagnostic) includes "Duplicate Issue" (`duplicateissue`) alongside Fixed/Resolved/Closed/Not Reproducible (AI or PI)/Account Specific/Dependency Service/Aalam's Issue — missing a closure value here means `closed` evaluates false and a MissedRows/ZeroRows/NEW_CASE subject override never fires even though CRM genuinely closed the bug (observed on TB509_RB_3_MissedRows: CRM closed its latest Bug_Tracking row as "Duplicate Issue", which wasn't recognized yet, so the bug stayed stuck INVESTIGATING instead of auto-closing as `MissedRows`). A plain "Duplicate Issue" closure with no NEW_CASE/MissedRows/ZeroRows subject override falls through to `Uncategorized`, same as a plain "Closed"/"Resolved" outcome. A closed bug whose Automation Bug Status is "Not Reproducible AI" (or "Not Repro AI") uses `ChangedToAnotherAD` instead of `NotReproducibleAI` whenever this same CRM edit also changed the bug's Owner: that combination means the current AD could not reproduce it and handed the bug off to a new AD, not that the bug is truly closed, so it is assigned to the new CRM owner like any other owner transfer. A Not Reproducible AI outcome with no owner change in the same edit still uses `NotReproducibleAI`. A Bug Tracking row whose Automation Bug Status is "Product Issue", "Product Bug" (including Aalam conversions), or "Map Existing Product Bug" takes precedence over an owner change; reporters named Gokulraj R, Vikash A, or Balakrishnan K use `PI_Filed_via_Prediction`, while any other reporter uses `PI_FiledBy_RT` and is saved as the assignee. An open owner transfer otherwise uses `ChangedToAnotherAD` and assigns the new CRM owner — but a Release Build Bugs layout always takes priority over an owner transfer: if the bug's current `Layout` is "Release Build Bugs", the reporter-based `PI_Filed_via_Prediction`/`PI_FiledBy_RT` mapping is used instead of `ChangedToAnotherAD`, even when this specific CRM notification only changed the owner (not the layout field itself). This check is based on the record's current Layout value, not on whether Layout was one of the fields this notification changed, since an owner-only edit on an already-Release-Build-Bugs record must never fall through to `ChangedToAnotherAD`. A closed bug whose Automation Bug Status is Fixed uses `AutomationCodeFix` for a new Automation Changeset or for any bug closed with that same changeset on the same India-calendar day as its first use; otherwise (any bug, including the original one reopened, on a later day) it uses `AlreadyFixed_AI`. A closed bug whose Automation Bug Status is "Dependency Service" uses `OtherDependencyIssues` and stores CRM's `Dependency_Service_Name` field value in the bug's own `dependency_service_name` column (not `assigned_user_name`, which stays unset/unchanged for this category). A closed bug whose Automation Bug Status is "Not Reproducible PI"/"Not Repro PI" uses `NotReproduciblePI` and, the same way, also stores CRM's `Dependency_Service_Name` field value (when CRM recorded one for that outcome) in `dependency_service_name`.
- When a CRM notification matches a tracked bug, the webhook waits 16 seconds, checks which centTrace entries are still eligible, and fetches the CRM record through the API. A CRM browser reload is independent of the webhook. The webhook selects the latest Bug Tracking row for the notified CRM record, preferring the row's `ModifiedTime` field when present and accepting the API's `Modified_Time` field. It checks both direct `Bug_Tracking` and nested `subforms.Bug_Tracking` results. When timestamps tie, the highest CRM row ID wins. If rows disagree and their IDs cannot resolve the tie, the status is uncertain. The selected row must have a modification timestamp no earlier than one hour before the notification's `server_time` and no later than 20 seconds after it. If no event time is provided, the webhook uses its receipt time. The top-level status is eligible only when no matching tracking rows exist, the notification reports a status edit, and the record's own modification time is in the same window. A missing, stale, ambiguous, or still-pending status leaves the bug and debug session open. A fresh Open status can still support the existing explicit owner or layout handling. The webhook can continue to refresh descriptive metadata, and it uses the original edit time for confirmed completions so the delay is excluded from elapsed debug time. The `debug-tracking` diagnostic exposes the API's row IDs, modification timestamps, and row ordering. A later confirmed Product Issue, Product Bug, or Map Existing Product Bug edit still corrects a previously saved `ChangedToAnotherAD` category and reporter without changing the recorded time.
- Open centTrace pages refresh their own Data Store state every 30 seconds and when the tab becomes visible; these refreshes do not poll CRM.
- Assignment is shown only for `PI_FiledBy_RT`, `ChangedToAnotherAD`, and `AssignedByAD`.
- The CRM user selector supports search, arrow keys, Enter, and displays name/email while selecting.
- Bug Summary provides Day, Week, and Month navigation with personal metrics, date activity, feature and category breakdowns, and a filterable bug-detail list. Feature and category cards are fixed-height and internally scrollable. Selecting a feature narrows the Category breakdown to only categories seen on that feature's bugs (and vice versa); clearing the filter restores both breakdowns to the full period.
- Selecting the `OtherDependencyIssues` category in Bug Summary's Category breakdown reveals a donut "Dependency breakdown" chart (above the bug list) that groups the filtered bugs by their stored `dependency_service_name`, with a color-coded legend (count + percentage per dependency). Selecting the `NotReproduciblePI` category reveals the same "Dependency breakdown" donut, grouped the same way. Selecting the `PI_FiledBy_RT` category instead reveals a "Reporter breakdown" donut grouping by `assigned_user_name` (the stored reporter). All of these charts share the same component; clicking a legend row further narrows the bug-detail list to bugs in that category with that specific value, and the chart stays visible while drilling into a single slice, disappearing once the category filter is cleared or changed.
- Custom dropdowns use one scrollable results region and close when the user clicks outside, presses Escape, changes views, or closes a dialog.
- Time Chart is user selectable for Admin, week navigable from September 2026 to the current week, and displays daily bugs sorted by descending duration.
- Time Chart shows total time and average time per completed bug for the week and selected day.
- Elapsed/"Time taken" durations are formatted consistently everywhere (Today's dashboard, Time Chart, Bug Summary): `Xh Ym` once an hour is reached, otherwise `Xm Ys`, or just `Xs` under a minute.
- Bug rows open a shared detail dialog from Today, Bug Summary, Time Chart, and Unstabilized Cases. For a closed (Fixed) bug stored in Data Store, only its real owner sees "Edit category & assignee" in the dialog — Admin can view every owner's bug details but cannot edit them; there is no Admin override here, on purpose (viewing is Admin-wide, modifying is owner-only). The category can be changed to any category in the Finish form list, and the assigned user can be any CRM user (`GET /users`, Admin-only, so non-Admin owners can only keep the current assignee or choose Unassigned) or Unassigned, regardless of category. Saving calls `POST /bugs/classification`, which verifies the bug is FIXED and that the caller is the stored `owner_zuid` (via `isStoredBugOwner`), updates only `category`, `assigned_user_name`, and `assigned_user_zuid`, and then reloads the tracker data. **A NEW CASE BREAKAGE / MissedRows / ZeroRows subject marker in the bug's title always wins over a manually picked category, the same way it wins over the CRM webhook's own categorization.** `forcedCategoryForTitle` in `handler.js` re-checks the bug's stored `bug_title` against the same `newCaseSubjectPattern`/`missedRowsSubjectPattern`/`zeroRowsSubjectPattern` regexes used by the webhook (same NEW_CASE → MissedRows → ZeroRows priority) in both `POST /bugs/complete` (the Finish form) and `POST /bugs/classification` (the later "Edit category & assignee" dialog); when it matches, the request body's `category`/`assigned_user_name`/`assigned_user_zuid` are silently overridden/cleared and the forced category (`NEW_CASE Bug`/`MissedRows`/`ZeroRows`) is saved instead, with no assignee. This was added after a NEW CASE BREAKAGE bug (TB510_DB_2) was manually completed with `PI_Filed_via_Prediction` picked from the Finish form's category list instead of `NEW_CASE Bug` — a human mis-click the UI previously had no server-side guard against. Covered by `test/manualCategoryOverride.test.js` (using `test/support/apiHarness.js`, a lighter counterpart to `crmHarness.js` that mocks the authenticated `/bugs/*` routes instead of the CRM webhook). Imported workbook history is not editable. The same owner-only rule (no Admin bypass) applies to pausing/resuming/finishing a debugging timer (`/bugs/pause`, `/bugs/resume`, `/bugs/complete`) and to deleting a bug closed today (`DELETE /bugs/:rowId`); Admin's broader visibility across these pages never grants write access to another owner's bug. (Long Pending Issue owner reassignment, by contrast, is intentionally Admin-only — that is a distinct, explicitly requested feature, not a general Admin override.)
- Duplicate Failure IDs offer a confirmation before adding/updating Long Pending Bugs.
- The duplicate Failure ID confirmation embeds the existing Long Pending bug, its metadata, recent findings, and actions to open the saved bug or view/add logs.
- Long Pending records are grouped by feature and store owner, current bug link, breakage, and findings logs.
- The Long Pending Issues view shows a two-level drill-down: a compact grid of feature cards (name + issue count only), sorted by total issue count descending (busiest features first); clicking a card (`#long-pending-issues/feature/<name>`) opens that feature's own issue list, sorted by descending occurrence count, with a back link to the feature grid. This avoids cramming every feature's full issue list on screen at once.
- The Long Pending list reads every page of LongPendingBugs through the Data Store iterable-row API, filters the list by owner name for standard users, and sorts newest first. The overall count reflects saved Failure IDs across all returned pages.
- Occurrence counting bypasses ZCQL entirely: `/long-pending` reads every Bugs row via `readAllRows(bugs)` (the Data Store iterable-row API, same pattern as `/bugs/summary`) and tallies matches per `failure_id` in memory, then matches ownership with `isStoredBugOwner`. ZCQL was dropped here because it rejects `SELECT`s on the primary Data Store without a `WHERE` clause and because pre-migration rows carry a stale `owner_zuid`, both of which previously caused the occurrence count to silently stay at `1`.
- Deleting a completed Long Pending bug can also remove LongPendingBugs and LongPendingLogs records after confirmation.
- The Long Pending Issues occurrence detail view (`#long-pending-issues/:failureId`) supports removing a Failure ID entirely (`DELETE /long-pending/:failureId`, available to the issue's owner or any Admin; also deletes its LongPendingLogs findings) and reassigning its owner (`PATCH /long-pending/:failureId/owner`, Admin-only, picking from the Catalyst project user directory already used for the Bug Summary user picker via `GET /profiles`). Reassignment also writes a LongPendingLogs finding ("Owner changed from X to Y"), visible via View/Add Logs, so both the previous and new owner can see the assignment changed (the log's own owner_name metadata records who made the change).
- Today's bug list (`#bugList` in `timer.js`) and the CRM Restriction page's bug list (`restriction.js`) both show a Category column. It displays the stored `category` only for a bug that is already closed (Today: `b.finishedAt` set; Restriction: the tracked bug's computed state is `'closed'`); otherwise it shows a hyphen (`—`), since category is only finalized at close time.
- Bugs whose CRM title contains NEW CASE BREAKAGE are shown in Unstabilized Cases, grouped by CRM Unique ID and feature.
- Restriction fetches every record from CRM custom view `1034369000840611390` with CRM page-token pagination (up to the API limit of 100,000 records), then matches Bug Owner to the authenticated user by CRM user ID, email, or normalized name. Finishing a Restriction timer changes that exact CRM record to Closed immediately and keeps it Closed after reload for the rest of the India calendar day. A completion with an assigned user represents a finished handoff such as `ChangedToAnotherAD` and remains Closed beyond that day. Older ordinary completion history does not prevent a CRM-open bug from being started again. Investigating and paused Restriction bugs persisted in Data Store are merged into the live CRM result so they remain visible after reload even if CRM no longer returns them. The owner-specific result is paginated at ten records per page. A row moves through Start debugging, Pause/Resume, and Finish debugging without navigating away from Restriction. Starting a Restriction bug opens CRM in a new tab only after its timer is successfully created, while finishing opens CRM after the result is saved. CRM batch counts, record IDs, pagination tokens, owner resolution, and the client/server owner count are checked so an incomplete list fails visibly instead of appearing valid. Overlapping CRM pages are merged by record ID (the later returned record wins), rather than rejecting the whole Restriction view when duplicates occur; `crm_view_record_count` counts unique records. Pagination continues through duplicate-only batches until CRM reports completion, with repeated-token and request-limit guards still enforced. This behavior is covered by `test/restrictionPagination.test.js`.
- Today captures the authenticated user's Restriction bug count for each India calendar day and shows a top-level pie chart with the percentage completed that day. The per-user daily baseline is stored in browser local storage and self-heals as the union of its existing rows, the current CRM Restriction rows, and Restriction bugs completed that day. This prevents a transient empty CRM result from permanently saving `0 closed / 0 remaining / 0 total`, and the baseline still does not shrink as CRM removes completed bugs from the live custom view. If centTrace remains open across 12:00 AM Asia/Kolkata, it clears the previous in-memory daily list, returns the progress card to its loading state, and fetches the CRM Restriction view again before initializing the new day's baseline.
- Stabilizing a Unique ID requires confirmation and server-side ownership verification; only the authenticated owner of the source bug can perform it. Stabilized cases move to a separate tab and remain available for review.
- Stabilization ownership accepts either the persisted Catalyst user identifier or an exact normalized owner-name match. The name fallback is required for Bugs migrated between Catalyst projects because project-specific user identifiers can change while the authenticated user's display name remains the same.
- StabilizedCases and Bug Summary reads use the Data Store iterable-row API, which follows Catalyst pagination without exceeding the 300-row page limit. A configured but empty StabilizedCases table returns an empty list instead of being reported as missing.

## Restriction analysis with Aalam

The [Restriction bug analysis guide](RESTRICTION_BUG_ANALYSIS_GUIDE.md) explains the workflow and verdicts for managers and other non-programmers.

The analysis dialog offers **Start debugging** for a bug whose Restriction row can start a timer. Both buttons use the same timer start and duplicate Failure ID confirmation. A successful start closes the analysis dialog and opens the CRM bug. Cancelling the confirmation leaves the report open.

Each Restriction row has an **Analyse** button. The dialog shows the selected bug, a reproduction verdict, and a card for each automation report with its name, case result, failure position when applicable, and case start time. The action is advisory and makes no CRM or Data Store changes. It calls `POST /crm/restrictions/:recordId/analyse` with the signed-in Catalyst session. The backend fetches the current CRM record and verifies its owner by email or CRM user ID before reading the current Unique ID, Failure ID, and Report Name from that record. A missing field returns an actionable error. A row that remains visible after a CRM reassignment requires the current CRM owner to run the analysis.

The Restriction dialog retains the complete response from Aalam or the local CLI in signed-in, tab-scoped browser session storage. Once a report is ready, the row button changes to **Analysed**. Clicking it opens the saved report for verification, including after a reload in the same tab. **Re-analyse** starts a fresh Local AI run for the selected bug, including when Aalam produced the previous report. The dialog displays progress above the previous report and replaces it only on success. If the bridge is disconnected, the dialog asks the user to connect a CLI in AI Integrations and preserves the previous report. An in-progress run can finish after the dialog is dismissed. A report is cleared when a tracker or CRM refresh detects the bug has closed or is no longer available to the owner. Failed requests can be retried, and sign-out clears the tab's saved reports.

Restriction supports selecting eligible rows across pages and search filters. **Select page** applies to eligible rows on the current page. **Analyse selected** runs the chosen provider for each bug, up to three at a time with Aalam and one at a time with the local bridge. Rows display their queue or run status, then let users open individual reports or retry failed analyses. Selection, progress, and reports use the same CRM bug ID. Long row details wrap, and narrow layouts stack the title, labelled details, and actions within each row. Within the same browser and signed-in account, tabs show the same queued and running states, prevent duplicate requests for those bugs, and receive completed reports into tab session storage. The batch runs in the tab that started it. If that tab closes, the browser releases its reservations so other tabs can retry unfinished bugs.

The first analysis stage determines whether the original failure still reproduces. The read-only Aalam workflow uses `getMethodDetails` and `getMethodRunHistory` with the case's Unique ID, `get_report_failure_history` with the Failure ID or resolved CommonFailure ID, and `get_report_case_details` to compare the original CRM report against the latest completed reports. It compares the original failing step and signature and summarizes findings from the step/API logs.

**Original failure** shows a short issue note and two labelled, copyable identifiers. The note comes from the analysis. The exact Failure ID and Unique ID come from the CRM record used for the run. Older saved reports still show the identifiers available on the Restriction row and can be re-analysed to generate the short note. Branch, class, and line references stay out of this section.

Case start times come from the matching case execution’s start metadata or the timestamp attached to the **Use Case Starts** marker in its steps log. The cards display zoned timestamps in IST and preserve the logged wall time when the source does not specify a zone. Older saved reports show unavailable fields when their structured response lacks the new details.

centTrace returns `Reproduced` when a latest report confirms the same failure. It returns `NotReproduced` when every requested report confirms a pass or progress beyond the original failing step. Missing or ambiguous comparisons otherwise produce `Inconclusive`.

When a Restriction analysis returns `Reproduced`, either provider's dialog calls `GET /crm/restrictions/:recordId/filed-bugs`. The authenticated endpoint verifies ownership of the selected bug and reads its current CRM identifiers. It checks the Release Build Bugs layout, Failure ID contains the current Failure ID, and Unique ID contains the current Unique ID. It deduplicates matching records by CRM ID, excludes the selected record, and reports past and active filings across owners. The dialog groups these findings under **Active bugs** and **Other bugs**. Rows show the linked title, a status badge, and the filing date. The dialog saves these findings with the analysis, and Re-analyse refreshes them. A lookup error is shown alongside the reproduction evidence.

Set the optional Catalyst function variable `CRM_RELEASE_BUILD_BUGS_VIEW_ID` to a CRM Bugs custom view whose filter is Layout = Release Build Bugs and that includes all statuses. The existing module-read grant can read an accessible view. Without a configured view the endpoint uses CRM Search Records, which also requires `ZohoSearch.securesearch.READ` on `crm_bug_lookup`. Verify either the view or search grant in the target project before enabling the feature for users. Source and candidate CRM records are read-only.

The adapter currently targets a synchronous workflow tool that accepts `unique_id`, `failure_id`, `report_name`, `report_types`, and `instructions`. The four Aalam commands and their report comparison rules are in the instructions. Direct calls to those tools require the actual Aalam MCP schemas and a reachable endpoint.

| Variable | Purpose |
| --- | --- |
| `AALAM_MCP_URL` | HTTPS MCP endpoint using the 2025 Streamable HTTP transport |
| `AALAM_MCP_ANALYSIS_TOOL` | Name of the read-only tool that produces the transition analysis |
| `AALAM_MCP_REPORT_TYPES` | Comma-separated types to check. Defaults to `Default,RB,DB`. Supports `TB` for report sets that require it. |
| `AALAM_MCP_BEARER_TOKEN` | Server-side bearer credential when required by the endpoint |

The adapter accepts the response as MCP structured content or a single JSON text block. Its fields are a non-empty `analysis` summary and a `runs` array with one entry per requested report type. Each entry has `report_type`, `report_name`, `outcome` (`reproduced`, `passed`, `progressed_past_original_step`, or `inconclusive`), and `evidence`. New responses also include `case_result`, `failure_position`, and `case_start_time`. The CRM verification and Aalam call share a 26-second request budget because Catalyst Advanced I/O has a 30-second ceiling. Tests use a fake Aalam MCP endpoint. The actual endpoint, authentication method, tool schema, and live report coverage still need verification before deployment. [MCP Streamable HTTP specification](https://modelcontextprotocol.io/specification/2025-06-18/basic/transports) [Catalyst Advanced I/O documentation](https://docs.catalyst.zoho.com/en/serverless/help/functions/advanced-io/)

## Local CLI bridge

`local-bridge/bridge.js` starts the standalone Node.js bridge shipped as `cent-trace/public/tracker/centtrace-bridge.cjs`. The bridge binds to `127.0.0.1:8765` on the user's computer. The web client publishes the script as a download.

**AI Integrations** appears below Profiles and is available to all signed-in users. The setup form can generate a local config for Codex or GitHub Copilot. Other CLIs can be configured locally with their own argument templates. Connect with the generated token once the bridge is running. The browser keeps the token and selected profile and model in tab session storage for the signed-in user and verifies them with the bridge after a reload. Disconnect, sign-out, and an authentication rejection clear the saved connection. The browser talks directly to the bridge, which needs the exact centTrace origin on its allowlist and any required browser local-network permission. Use a CLI signed in on the same computer and a local automation checkout.

Users can run a project prompt from AI Integrations or select **Run with local AI** in the Restriction Analyse dialog. The dialog also supports the existing Aalam server-side analysis. A local Restriction prompt includes the selected bug's identifiers and asks the configured agent to inspect historical runs, similar failures, the latest Default/RB/DB reports, and the local automation code. Configure read-only Aalam and centTrace tools in the CLI to provide that evidence. The local Restriction prompt requests JSON for a highlighted verdict, recommended action, original failure, the case result, failure position, and case start time for each report, similar failure history, and gaps. A response outside that format remains viewable as plain text. Local output is advisory and does not apply CRM transitions.

Start it with `node local-bridge/bridge.js [config-path]`. The default config path is `~/centriz-bridge/config.json`. Keep the config private and use a randomly generated token (`openssl rand -hex 32`). This example uses the existing Codex sign-in and supplies the prompt on stdin.

For the downloaded script, `node centtrace-bridge.cjs --background ./config.json` starts a detached process and returns after the listener is ready. The command prints the PID and writes startup messages to `centtrace-bridge.log` next to the config. Users can close Terminal and run the same command again after restarting the computer. Omitting `--background` starts the bridge in the foreground.

The bridge reloads changes to the exact config file it was started with. Replacing that file updates the allowed origins, profiles, and token for new requests. A missing or invalid config prevents new requests from running until the file is corrected. Starting with a different filename or path requires stopping the old process and launching the bridge with the new path.

```json
{
  "token": "REPLACE_WITH_RANDOM_TOKEN",
  "origins": [],
  "profiles": [
    {
      "command": "codex",
      "argsTemplate": ["exec", "--sandbox", "read-only", "{modelArgs}", "-"],
      "modelArgsTemplate": ["--model", "{model}"],
      "models": [],
      "workDir": "/absolute/path/to/CRM_AUTOMATION"
    }
  ]
}
```

Use either a CLI name on PATH or an absolute executable path such as `/opt/homebrew/bin/codex`. The bridge adds common macOS install directories to PATH. Populate `models` to permit explicit model selection, or leave it empty to use the CLI default. A template can either read the prompt on stdin or insert it using `{prompt}` in an argument such as `--prompt={prompt}`.

- `GET /health` returns `{"ok":true}`.
- Authenticated `GET /profiles` lists the local profile IDs, display names, checkout folder names, and permitted models. The browser posts `profileId`, `prompt`, and optional `model` to `POST /run-cli`. The executable, working directory, and argument templates come from the local file.
- `POST /run-cli` takes JSON with `command`, `argsTemplate`, `model` (optional), `modelArgsTemplate` (optional when empty), `prompt`, and `workDir`. CLI settings must match a local profile. Send `Authorization: Bearer <token>` and `Content-Type: application/json`. Success returns `{"ok":true,"output":"..."}`.
- Browser requests require an exact origin in `origins` as well as the token for execution. Leave `origins` empty for local scripts. The bridge runs one process at a time with a five-minute limit. Capabilities available to the agent depend on the CLI's own permissions and MCP configuration.

## Historical workbook

`Complete Bug Analysis.xlsx` supplies historical analytics records. Imported workbook rows are stored in browser local storage and used only by Bug Summary. They are marked `imported` and never appear as live tracker timers.

## Active Catalyst project

- Account: `vishwa.sr@zohocorp.com`
- Organization and Development environment ID: `60047414473`
- Project: `centtrace` (`20463000006264093`)
- App: `https://centtrace-60047414473.development.catalystserverless.in/app/`

The workspace `.catalystrc` actively targets this project. The previous Development project was `CentTrace` (`35915000000062033`) in organization/environment `60070076632`; do not deploy current code there. The new project requires its own Embedded Authentication configuration, Public Signup setting, users, CRM connections, function environment variables, Security Rules, and CRM notification subscription because these project resources do not move with source code. Data Store schemas and migrated rows live in the new project. Migration utilities and exports in `scripts/` and `migration/` are retained as historical/recovery artifacts and are not part of the normal deployment flow.

The Development Data Store migration completed on 2026-10-14 from the previous project to the active project. The imported counts were Bugs 446, DebugSessions 534, LongPendingBugs 23, LongPendingLogs 1, and UserProfiles 5, with zero rejected rows. StabilizedCases and AutomationChangesets were empty in the source and remain empty. Catalyst generated new Bugs ROWIDs during import, so the migration utility matched each imported Bug by its complete application-data fingerprint and rewrote every DebugSessions `bug_id` before importing the sessions. The source snapshot is in `migration/snapshots/2026-10-14-old/`; the post-import Bugs export used for ROWID mapping is in `migration/snapshots/2026-10-14-new-after-bugs/`.

## Build, cache busting, and deployment

For tracker JavaScript changes:

```bash
node --check cent-trace/public/tracker/<changed-file>.js
```

Build:

```bash
cd cent-trace
npm run build
```

Client asset query versions in `cent-trace/public/tracker/index.html` and the iframe query in `cent-trace/src/App.js` are intentionally bumped after client changes because the deployed app and iframe are aggressively cached.

Deploy from the repository root only after confirming the active account/project:

```bash
cd /Users/vishwa-15681/Desktop/centTrace
catalyst whoami
catalyst --org 60047414473 project:list
catalyst --org 60047414473 deploy
```

Deployment builds the React client and deploys `cent_trace_function`. The app uses project-relative `/server/cent_trace_function/...` URLs and `/__catalyst/sdk/init.js`.

## Latest deployment

On 2026-12-15, deployed the web client to Development project `centtrace` (`20463000006264093`) with tracker version `restriction-search-caret-1`. The Restriction search field preserves the cursor as the list refreshes, which fixes reversed typing. Chrome verified typing, editing within the query, clearing the search, and preserving bulk selections. Tracker JavaScript syntax checks, the production build, and live asset comparison passed.

On 2026-12-15, deployed the web client to Development project `centtrace` (`20463000006264093`) with tracker version `restriction-toolbar-alignment-1`. The Restriction toolbar centers Select page with the provider picker and Analyse selected button, and aligns the bug count with the search field on wider screens. Chrome layout checks from 320px to 1440px, tracker JavaScript syntax checks, the production build, and live asset comparison passed.

On 2026-12-14, deployed the web client to Development project `centtrace` (`20463000006264093`) with tracker version `restriction-popup-debugging-1`. The Restriction analysis popup offers **Start debugging** and shares the row action's timer and duplicate Failure ID flow. The mocked start and cancellation checks, production build, and live asset comparison passed.

On 2026-12-14, deployed the web client to Development project `centtrace` (`20463000006264093`) with tracker version `restriction-filed-bug-groups-1`. Previously filed Release Build bugs appear in **Active bugs** and **Other bugs** groups. Each row shows its linked title, status badge, and filing date. Chrome desktop and mobile layout checks, the production build, and live asset comparison passed.

On 2026-12-14, deployed the web client and `cent_trace_function` to Development project `centtrace` (`20463000006264093`) with tracker version `restriction-failure-note-1`. The Restriction popup shows the case result, failure position, and start time per report. Original failure shows a short issue note and the exact CRM Failure ID and Unique ID. All 92 backend tests, the production build, and live client asset comparison passed. The deployed analysis route returned HTTP 401 without a session.

On 2026-12-14, deployed the web client to Development project `centtrace` (`20463000006264093`) with tracker version `restriction-analysis-tabs-1`. Restriction synchronizes queued and running states and completed reports across tabs for the signed-in account. It prevents duplicate runs and releases reservations when their originating tab closes. The release also includes the compact provider picker. Chrome cross-tab and picker checks, the production build, and live asset comparison passed.

On 2026-12-14, deployed the web client to Development project `centtrace` (`20463000006264093`) with tracker version `restriction-local-rerun-1`. **Re-analyse** starts a fresh Local AI run for the selected bug and preserves the previous report until the new run succeeds. The production build, mocked rerun and bulk-analysis checks, and live asset comparison passed.

On 2026-12-14, deployed the web client to Development project `centtrace` (`20463000006264093`) with tracker version `restriction-bulk-analysis-2`. Restriction supports bulk selection across pages and search filters, per-bug progress and reports, and a compact layout for narrow screens. The client build, mocked bulk analysis, Chrome layout checks at five viewport widths, and live asset comparison passed.

On 2026-12-14, verified live renewal of the CRM `Bugs.edit` channel in Development through the signed-in centTrace subscription endpoint. The endpoint returned HTTP 200 with `subscribed: true`. Zoho CRM accepted the renewal with `SUCCESS` for the requested expiry of 2026-12-21 21:09:47 IST.

On 2026-12-14, deployed the web client and `cent_trace_function` to Development project `centtrace` (`20463000006264093`). The `restriction-analysed-1` client labels rows with saved results **Analysed** and checks for prior Release Build Bugs when a failure reproduces. All 90 backend tests and the client build passed. The deployed tracker assets matched the workspace, and the filings endpoint returned HTTP 401 without a Catalyst session. The signed-in CRM lookup still needs live verification.

On 2026-12-14, deployed the web client to Development project `centtrace` (`20463000006264093`) with tracker iframe version `restriction-analysis-retention-2`. Restriction keeps completed reports in the signed-in tab until bug closure is detected and provides **Re-analyse** to refresh a saved report. Tracker syntax checks, the production build, mocked local AI and Aalam lifecycle tests, and live asset verification passed.

On 2026-12-13, redeployed the client with tracker iframe version `restriction-analysis-evidence-1`. Local Restriction results now show a highlighted verdict and recommendation, separate Default/RB/DB evidence, report freshness, source links, and gaps. Chrome verified the structured layout, missing evidence, safe links, plain-text fallback, and existing chat and connection flows. The production build and deployed asset checks passed.

On 2026-12-13, redeployed the web client with tracker iframe version `ai-chat-composer-1`. The chat input and **Send** are disabled during analysis, with **Stop** available. Enter submits and Shift+Enter inserts a newline. Chrome verified keyboard submission, duplicate prevention, and composer recovery after the reply. The production build and deployed assets were verified.

On 2026-12-13, redeployed the client with tracker iframe version `ai-workspace-1`. AI Integrations presents project prompts and responses in a chat-style workspace, keeps setup and troubleshooting compact, hides the token form after connection, and saves model changes only when the user selects **Save model**. Prompts still run independently through the existing local bridge. Chrome verified token visibility, model Save behavior, prompt results, connection persistence, and the Restriction flow.

On 2026-12-13, redeployed the client with tracker iframe version `ai-model-picker-1`. AI Integrations uses keyboard-operable CLI and model pickers with separate profile and checkout labels. New Codex and Copilot setup downloads include model presets. The existing local Codex profile was updated with the models listed by the signed-in CLI, and a test prompt succeeded with GPT-6.2 Sol explicitly selected. Chrome verified keyboard selection, reload persistence, and dispatching the chosen model through the bridge. The build and deployed asset checks passed.

On 2026-12-13, redeployed the client with tracker iframe version `bridge-background-1` and bridge download version 3. The setup guide uses the detached startup command. Tests verified that the bridge handles an occupied port and runs a CLI after its launcher exits. The user’s existing downloaded bridge was upgraded and moved to the background with its current config, and a Codex prompt succeeded.

On 2026-12-13, redeployed the web client with tracker iframe version `bridge-setup-guide-1`. **AI Integrations → Set up the local bridge** now walks users through CLI sign-in, bridge and config downloads, selecting their local Git checkout, the startup command, token entry, and a test run. The guide includes troubleshooting for rejected tokens, browser permissions, port conflicts, and CLI failures. Chrome smoke testing, the production build, and deployed asset checks passed.

On 2026-12-13, redeployed the client with tracker iframe version `bridge-config-reload-1` and bridge download version 2. The bridge now reloads changes at its configured path, and AI Integrations explains how to use a newly generated config at the same or a different path. An isolated test verified token rotation, rejection of the old token, and recovery from invalid JSON. Chrome, build, and deployed asset checks passed. The existing local bridge was restarted with `Downloads/codex.json` and verified with a Codex prompt.

On 2026-12-13, redeployed the web client with tracker iframe version `bridge-session-1`. The CLI connection restores after a same-tab reload. Chrome verified reconnection, a subsequent prompt run, and Disconnect clearing the saved session. The production build and deployed asset checks passed.

On 2026-12-13, redeployed the web client with tracker iframe version `bridge-token-alert-1`. Missing, malformed, and rejected bridge tokens now show a highlighted alert above the token field and return keyboard focus there. Chrome verified the validation, unauthorized response, correction, and successful connection flow. The build and deployed asset checks passed.

On 2026-12-13, redeployed the web client with tracker iframe and analytics stylesheet version `restriction-analysis-hover-1`. Restriction's **Analyse** button uses a light hover and focus background with readable dark text. The production build, Chrome hover check, and deployed stylesheet verification passed.

On 2026-12-13, redeployed the web client with tracker iframe version `ai-integrations-4`. When a user clicks **Connect to run** without a connected CLI, a visible alert appears above the bridge token field. The focus stays on the token field and the alert clears when a connection attempt begins. Chrome verified the alert, focus, connection, and prompt flow. The production build and deployed asset checks passed.

On 2026-12-13, redeployed the web client with tracker iframe version `ai-integrations-3`. The prompt action now focuses the token field and explains how to connect when no CLI is connected. The existing local bridge was restarted with the current bridge code and the centTrace Development origin on its allowlist. The production build and the Chrome smoke test passed. A separate Chrome test on the deployed tracker connected to that bridge and displayed the response from the signed-in Codex CLI.

On 2026-12-13, deployed the web client to Development project `centtrace` (`20463000006264093`, organization `60047414473`) as `vishwa.sr@zohocorp.com` with `catalyst --org 60047414473 deploy --only client`. This release adds AI Integrations and the local CLI action in the Restriction analysis dialog. The dialog lets users choose a local CLI or explicitly request server-side Aalam analysis. The local flow does not depend on that server-side analysis endpoint. Tracker JavaScript syntax checks, the React production build, and a headless Chrome smoke test with a synthetic CLI passed. Verified that the deployed iframe version is `ai-integrations-2` and that the live integration scripts, styles, and bridge download match the workspace.

On 2026-12-10, deployed `cent_trace_function` to Development project `centtrace` (`20463000006264093`, organization `60047414473`) as `vishwa.sr@zohocorp.com`. The deployment includes the CRM status settling delay and freshness check, Product Bug status handling, and pagination for the complete Long Pending list. All 78 backend tests, tracker JavaScript syntax checks, and the React production build passed. The authenticated Long Pending endpoint returned 249 rows after deployment.

On 2026-12-08, deployed the Pause/Resume UI synchronization fix to both the client and `cent_trace_function` in Development. Client cache version: `timer-state-sync-20261208` for the tracker iframe, `timer.js`, and `db-sync.js`. All 72 backend tests and the React build passed. A DOM regression check exercised refresh responses arriving before and after a pause, and the affected VOC session was verified as `PAUSED` in Data Store.

On 2026-12-08, deployed the timer-session lookup fix to `cent_trace_function` in Development. All 71 backend tests and the React build passed. A read-only check confirmed that the paginated Data Store fallback finds the running session for the affected VOC bug.

On 2026-12-08, deployed the client and `cent_trace_function` successfully to Development project `centtrace` (`20463000006264093`, organization `60047414473`) as `vishwa.sr@zohocorp.com`. This includes the Today investigated/actual-fixed weekly widget split and the Restriction duplicate-page merge fix. All 69 backend tests, tracker/backend JavaScript syntax checks, and the React production build passed. Client cache version: `weekly-fixed-split-20261208` in the tracker timer script and React iframe.

## Deployment smoke test

After deployment, validate in this order:

1. Zoho social login and logout.
2. The signed-in account is Admin where expected.
3. CRM Bug URL lookup fills title, milestone, release, feature, Failure ID, Unique ID, and breakage.
4. Start, reload, duplicate tab, pause, resume, and finish a timer.
5. Today shows only the signed-in user's current data.
6. Bug Summary shows the correct role-based scope.
7. Time Chart totals, averages, daily drill-down, and user filtering are correct.
8. Long Pending duplicate confirmation, replacement link, findings logs, and deletion work.
9. Unstabilized NEW CASE grouping and Stabilized removal work.
10. Admin profile promotion/demotion persists in UserProfiles.
