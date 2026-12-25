# Architecture

```
src/
  core/      pure logic, no I/O (fully unit-tested)
    types.ts       data model
    units.ts       imperial/metric conversion (internal values are metric)
    calc.ts        trade calculators + material densities
    sha256.ts      pure-JS SHA-256 (fallback when WebCrypto is missing)
    hash.ts        sha256() via crypto.subtle, newId()
    audit.ts       hash-chained history events + chain verification
    templates.ts   trade templates and checklists (EN/FR/ES)
    i18n.ts        all UI strings EN/FR/ES
    format.ts      dates, ticket numbers, GPS text
  data/      device I/O
    db.ts          Dexie (IndexedDB) schema
    repo.ts        jobs/photos/reports/customers/settings + verifyJob()
    media.ts       camera, gallery, GPS, orientation-correct previews
    report.ts      jsPDF report builder
    share.ts       native share sheet (Filesystem + Share) / web fallback
    backup.ts      full JSON backup/restore (binary as base64)
  ui/        shared components, app store (routing, settings, toasts), signature pad
  screens/   Home, Jobs, JobDetail, Reports, Tools (calculators), Customers, Settings
```

## Storage (IndexedDB "jobseal")
| table | contents |
|---|---|
| jobs | ticket, template, customer, site, worker, material, qty, notes, checklist, times, signature, status |
| photos | metadata: stage, capturedAt, GPS + status, source, size, SHA-256, caption |
| photoData | original bytes (untouched) + preview JPEG (max 1600 px, orientation-corrected) |
| audit | append-only events: seq, jobId, type, detail, at, prevHash, hash |
| reports / reportData | report metadata (version, size, SHA-256, shared) / PDF bytes |
| customers, kv | customers; settings |

## Evidence integrity
- SHA-256 of the **original** photo bytes is computed when the photo is added. Previews are separate,
  so the original is never re-encoded.
- Each history event stores `hash = SHA-256(prevHash | jobId | type | detail | at)`. Starting hash is 64 zeros.
  Editing or deleting an event breaks the chain and **Verify evidence** reports where.
- Writes are serialized so concurrent actions cannot fork the chain.
- Device time and GPS are reported by the phone; the app and the PDF say they are not independently verified.

## Job status (derived from stored data, never optimistic)
draft → in_progress (has photos/details) → proof_captured (marked complete) → report_generated → shared.
Editing a job after its report reverts the status so an outdated report is never shown as current.
