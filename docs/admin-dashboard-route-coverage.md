# Give-AID admin dashboard route coverage

Local web UI review only. No credentials or session tokens are recorded here. Page data was read from the local demo environment; no form submissions, permission changes, uploads, approvals, or notification mutations were made.

## Role route map and observed coverage

| Role | Menu routes | Detail routes / tabs | Observed this review |
| --- | --- | --- | --- |
| Owner | `/manage`, `/manage/work`, `/manage/campaigns`, `/manage/feed`, `/manage/field-work`, `/manage/members`, `/manage/profile`, `/manage/legal`, `/manage/activity`, `/manage/account`, `/manage/notifications` | Campaign detail `/manage/campaigns/{id}` with `assignments`, `information`, `operations`, `budget` tabs | Work queue tabs (idea review, final plan review, published list); campaign search/list and one published campaign with all four read-only detail tabs; profile form; legal request list; activity; feed composer and empty list; assigned field work; account view/change-password form; notification list and unread filter. No save/post/review/approval actions submitted. |
| Organization Manager | `/manage/field-work`, `/manage/members`, `/manage/profile`, `/manage/notifications` | Member list filters (role/status), member pagination | Field work empty state; members list (6 members, 5 staff, 0 pending invites); profile fields and logo/cover upload controls; notifications empty state with reconnecting push status. Role filter menu opened; changing the filter was not verified because the native select control did not accept programmatic selection. No data changed. |
| Campaign Manager | `/manage/work`, `/manage/campaigns`, `/manage/field-work`, `/manage/members`, `/manage/notifications` | Campaign details and workflow subtabs are linked from the campaign list | Route/menu inventory from role shell; login and role shell were previously verified. Remaining pages/filters/actions not fully inspected in this pass. |
| Volunteer Coordinator | `/manage/work`, `/manage/operations`, `/manage/volunteers`, `/manage/field-work`, `/manage/members`, `/manage/notifications` | Volunteer and operation details linked from their lists | Route/menu inventory from role shell; login and role shell were previously verified. Remaining pages/filters/actions not fully inspected in this pass. |
| Finance Manager | `/manage/work`, `/manage/budget`, `/manage/field-work`, `/manage/members`, `/manage/notifications` | Budget records/details linked from budget list | Route/menu inventory from role shell; login and role shell were previously verified. Remaining pages/filters/actions not fully inspected in this pass. |
| Staff | `/manage/field-work`, `/manage/members`, `/manage/notifications` | Work items linked from assigned field work | Route/menu inventory from role shell; login and role shell were previously verified. Remaining pages/filters/actions not fully inspected in this pass. |
| Admin | `/admin`, `/admin/organizations`, `/admin/organization-directory`, `/admin/file-incidents`, `/admin/catalogs`, `/admin/owner-profiles`, `/admin/notifications` | Organization application and directory details; catalogs tabs: `causes`, `volunteer-groups`, `budget-categories`, `measurement-units` | Dashboard, application/directory list and one detail each, search/status filter, empty incident list, all four catalog tabs (including measurement-unit pagination), owner profiles, notification list. Read-only filters/search only. |

## Local UI observations

- Organization Manager member directory showed 6 active accounts, 5 staff excluding the owner, and 0 pending invitations. Search and role/status controls are present above the table.
- Organization profile has editable introduction/contact fields, activity-area checkboxes, and separate logo/cover upload controls. Legal-name, registration, and representative data are explicitly described as approval-controlled.
- Organization Manager notifications showed 0 unread, an empty list, and a push reconnecting notice; “mark all read” was disabled.
- Owner campaign detail exposed published plan, assignments, seven-day operations/report data, and a read-only budget view. The observed budget view displayed a 24,000,000 VND total and no source funds yet.
- Owner feed composer had no posts and a disabled publish action; no test post was created.

## Verification limits

- This file documents observed pages and the route map from the role shell, not exhaustive end-to-end coverage of every action on every page.
- The current Campaign Manager sign-in attempt with the supplied Account file was rejected by the local app. No further credential guesses were made. Volunteer Coordinator and Finance Manager pages therefore could not be reopened in this continuation.
- The route shell maps Operations, Volunteers, and Budget to the shared `CampaignDepartmentScreen`; their list and detail interactions remain unverified in this continuation. Workspace work queue and Admin dashboard routes compile and returned HTTP 200 after the web image rebuild, but HTTP status alone does not verify authenticated content.
- The dashboard style update is scoped to workspace, management-flow, operations, budget, and Admin CSS modules; it applies to the work queue, operations/volunteer department screens, finance department screen, and Admin pages. It has a successful production build, but rendered styles, filters, forms, and modal flows still need authenticated browser verification.
- Narrow viewport and browser-level modal interactions remain unverified. Writes were deliberately avoided because a disposable fixture transaction path was not established.

## Post-rebuild continuation (2026-12-18)

- The latest frontend rebuild was verified with `npm run build` (Next.js production build, TypeScript, 35 static pages), `npm run check:i18n` (3,916 catalog pairs, 0 missing/duplicate), `git diff --check`, and a web-only Docker image rebuild/recreate. HTTP GET returned 200 for `/admin`, `/organizations/.../manage/work`, `/manage/volunteers`, and `/manage/budget`. These checks verify build and routing responses only; they do not verify authenticated rendering or browser interactions after rebuild.
- Rechecked the local desktop Codex history for SEM3_Group1. Readable sessions included “Chạy lại web, app và Docker”, “Chạy toàn bộ dự án”, “Chặn cập nhật trước khi chiến dịch bắt…”, and “Đếm số role trong dự án tổng”. They provided context that the project has separate web/app/Docker startup work, mobile volunteer workflow changes, and role-count investigation. The recent mobile/workflow material was excluded from dashboard implementation; no credentials were collected from history. The requested history source was available, but no dashboard-specific authenticated route results were found in the readable portions of those sessions.
- `docs/DEMO-SEED.md` documents a `[DEMO]` organization and memberships for four pre-registered accounts; it does not create accounts or provide isolated disposable end-to-end login fixtures, and does not cover Volunteer Coordinator or Admin. The seed script can refresh persistent database rows, so it was not run. No documented isolated browser fixture was found.
- In this continuation the Campaign Manager sign-in was rejected once; no credential was retried. No authenticated session was available for post-rebuild browser verification, so pages, filters, tabs, modals, responsive layout, and write flows after rebuild remain unverified. Earlier authenticated, read-only observations in the table above are explicitly pre-rebuild observations.
- The style changes remain limited to the five feature CSS modules listed above; no global CSS, user-facing pages, Android code, API, handlers, or permissions were changed. Build and route checks do not substitute for the still-missing authenticated post-rebuild UI review.

## Unified web dashboard verification

The current Docker web build uses the shared dashboard frame and scoped CSS Modules in `frontend/src/shared/dashboard`. The browser run below supersedes the earlier sign-in and authenticated-rendering limits.

| Role | Authenticated page visits | Browser interaction checks passed |
| --- | ---: | ---: |
| Admin | 10 | 20 |
| Owner | 18 | 18 |
| Organization Manager | 5 | 9 |
| Campaign Manager | 8 | 16 |
| Volunteer Coordinator | 10 | 21 |
| Finance Manager | 8 | 18 |
| Staff | 3 | 10 |
| Total | 62 | 112 |

All seven supplied accounts signed in successfully. Each visit was checked in Chrome at 1440 and 390 CSS pixels wide. The run reported zero JavaScript page exceptions, horizontal page overflows, or links into the public site from organization workspaces. Following the Admin community shortcut opened the public site layout.

Separate checks exercised all five catalog tabs, keyboard selection of another dashboard page, the Admin community shortcut, Staff access to assigned work and the task dialog, and sign-out. A browser fixture verified that a workspace notification can open its assigned budget but cannot send the user to a public campaign page. The role-based action-selection, sign-in return path, timeline, payment, and volunteer schedule suites passed 15 tests. The production build, translation catalog check, and whitespace check passed.

Testing exercised forms and confirmations without submitting changes to operational records. Transitions that require a pending approval or a started or closed campaign were limited by the available records.

