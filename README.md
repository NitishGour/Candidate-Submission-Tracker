# Submission Hub — Candidate Dashboard

A no-build, browser-only dashboard for tracking candidate submissions and
interviews. Everything runs locally in the browser: resumes are parsed on the
client and data is stored in `localStorage`. There is no server and no API key.

## Features

### Dashboard
- KPI tiles: total candidates, in process, interviews, selected, rejected.
- Submission trend chart (last 6 months), pipeline breakdown donut, and top job posts.
- Upcoming interviews widget with quick access to each record.

### Candidates
- Upload a **PDF** or **DOCX** resume; name, email, phone and years of experience
  are detected automatically and pre-filled in the add/edit form.
- Full candidate table with in-place **status editing** (Process, Interview, Hold,
  Rejected, Selected) via a dropdown inside the status badge.
- Search by name/email/phone, filter by status, month, and submission-date range
  (with a dual-handle slider), plus sorting.
- Edit and delete any record.

### Interview level (L1 / L2)
- Hovering the **Interview** status badge reveals a small box with `L1 Interview`
  and `L2 Interview`.
- Choosing a level tags the candidate (`interviewLevel`) and the badge then reads
  `L1 Interview` or `L2 Interview`. The underlying status stays **Interview**, so
  counts, filters and exports are unaffected.

### Interviews
- Schedule view with an upcoming / next 7 days / all filter and KPI summary.
- Reminder system: a bell icon with a badge count and a reminder panel.
- Alerts fire **30 minutes before** an interview, with a visual banner and an
  optional bell sound (Web Audio) plus browser notifications when permitted.

### Reports
- Export submissions to Excel with month and/or date-range filters. Filenames
  reflect the selected range (e.g. `candidates-2026-03.xlsx`).
- Monthly performance table: submissions, selections and conversion per month.

## Tech stack

- **Native HTML, CSS and JavaScript** — no framework, no build step.
- Third-party libraries loaded from CDN:
  - [pdf.js](https://mozilla.github.io/pdf.js/) — PDF text extraction.
  - [Mammoth](https://github.com/mwilliamson/mammoth.js) — DOCX text extraction.
  - [SheetJS (xlsx)](https://sheetjs.com/) — Excel export.
- Data persistence via the browser `localStorage`.

## Getting started

1. Keep `index.html`, `app.js`, `styles.css` and `logo.svg` in the same folder.
2. Open `index.html` in a modern browser (Chrome, Edge, Firefox, Safari).

No install or build command is required. An internet connection is needed the
first time so the CDN libraries can load; the app itself and your saved data work
entirely offline.

## Data storage

All data lives in the browser's `localStorage`:

| Key | Contents |
| --- | --- |
| `candidate-dashboard:candidates:v1` | The candidate records. |
| `candidate-dashboard:sound:v1` | Whether the reminder bell sound is enabled. |

Clearing site data / browser storage will remove all candidates.

## Project structure

```
index.html   Markup: layout, views (Dashboard, Candidates, Interviews, Reports) and modals
styles.css   All styling, charts and components
app.js       Application logic: state, rendering, resume parsing, export, reminders
logo.svg     App icon / sidebar logo
```

## Notes and limitations

- Legacy `.doc` files are not supported; save as `.docx` or PDF.
- The reminder bell uses the Web Audio API, so the browser requires at least one
  user interaction (click) on the page before sound can play.
- Browser notifications require the user to grant permission ("Enable alerts").
- Interview level is shown only while the candidate's status is `Interview`.
  Changing the status hides the label but keeps the stored level.
