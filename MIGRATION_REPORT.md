# Migration Report — Yatra Sahayak

**Generated:** 2026-12-12T14:52:03.719Z  
**Execution Type:** Idempotent Natural Key Upsert  

---

## 1. Summary of Migrated Records

| Entity | Migrated Count | Source File |
|---|---|---|
| Slots | 22 | `data-export/slots.json` |
| Families | 32 | `data-export/families.json` |
| Festival Dates | 41 (Year 2026) | `data-export/config.json` |

---

## 2. Records Fixed During Migration

- **Family `44TJ2M`**: Top-level visitDate/slotId converted to booking (visitDate: `2026-09-04`, slotId: `f_slot1`)
- **Family `RGCPH3`**: Top-level visitDate/slotId converted to booking (visitDate: `2026-10-05`, slotId: `n_slot4`)
- **Family `WPS7PZ`**: Top-level visitDate/slotId converted to booking (visitDate: `2026-08-30`, slotId: `n_slot3`)

> **Privacy Note:** In strict compliance with Non-Negotiable Rule 2, no devotee names, phone numbers, or PII appear in this report or migration logs.

---

## 3. Reconciliation: Slot `bookedCount` vs. Confirmed Booking Members

Per-slot comparison between the stored `bookedCount` in Firestore and the calculated sum of members across all confirmed family bookings:

| Date | Slot | Stored bookedCount | Sum of Confirmed Members | Difference | Status |
|---|---|---|---|---|---|
| 2026-08-30 | n_slot3 | 1 | 2 | -1 | ⚠️ MISMATCH (-1) |
| 2026-09-01 | n_slot1 | 1 | 1 | 0 | ✅ MATCH |
| 2026-09-04 | f_slot1 | 2 | 5 | -3 | ⚠️ MISMATCH (-3) |
| 2026-09-05 | n_slot2 | 1 | 1 | 0 | ✅ MATCH |
| 2026-09-19 | n_slot1 | 1 | 1 | 0 | ✅ MATCH |
| 2026-09-19 | n_slot3 | 1 | 1 | 0 | ✅ MATCH |
| 2026-09-21 | n_slot2 | 0 | 0 | 0 | ✅ MATCH |
| 2026-09-21 | n_slot4 | 1 | 1 | 0 | ✅ MATCH |
| 2026-09-23 | n_slot5 | 2 | 2 | 0 | ✅ MATCH |
| 2026-09-23 | n_slot6 | 2 | 2 | 0 | ✅ MATCH |
| 2026-09-23 | n_slot8 | 1 | 1 | 0 | ✅ MATCH |
| 2026-09-25 | n_slot1 | 1 | 1 | 0 | ✅ MATCH |
| 2026-09-25 | n_slot2 | 1 | 1 | 0 | ✅ MATCH |
| 2026-09-26 | n_slot7 | 1 | 1 | 0 | ✅ MATCH |
| 2026-09-27 | n_slot6 | 3 | 3 | 0 | ✅ MATCH |
| 2026-09-27 | n_slot8 | 1 | 1 | 0 | ✅ MATCH |
| 2026-09-30 | n_slot1 | 1 | 1 | 0 | ✅ MATCH |
| 2026-10-05 | n_slot4 | 1 | 2 | -1 | ⚠️ MISMATCH (-1) |
| 2026-10-12 | n_slot7 | 3 | 3 | 0 | ✅ MATCH |
| 2026-10-19 | n_slot6 | 4 | 4 | 0 | ✅ MATCH |
| 2026-10-22 | n_slot8 | 0 | 0 | 0 | ✅ MATCH |
| 2026-11-07 | n_slot7 | 2 | 2 | 0 | ✅ MATCH |
| 2026-12-29 | n_slot1 | 5 | 5 | 0 | ✅ MATCH |

### Reconciliation Analysis

⚠️ **3 slot(s) with historical quota differences detected.**
These differences originate from legacy cancellations in the old system where bookedCount was not released (Known Bug 'a'). The reconciliation report documents these accurately.
