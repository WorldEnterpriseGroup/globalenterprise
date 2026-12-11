# Enterprise pilot readiness checklist

Status: first draft for review by the item owner.

Use this list before an enterprise pilot starts. Work through it with the client's
pilot sponsor; the pilot starts only when every line is ticked or written down as
an accepted gap with an owner.

How this draft was grounded: the repository holds no record of a past enterprise
pilot, so each line cites the repo source or internal tracker pattern it comes from. A line marked
**confirm with owner** has no source in git yet; the item owner confirms, changes
or removes it during review.

Never write a password, key, account number or client data into this file, a copy
of it or a GitLab note. Record only the name of the system or the person who holds it.

## 1. Access

- [ ] The contracting entity, tax and vendor records and the authorized signatory are
      confirmed for this engagement (vendor pack, "Identity" row:
      `src/pages/trust/vendor-pack.astro`).
- [ ] Data handling is agreed in writing: classification, residency, retention,
      access roles, transfer, deletion and data-processing terms (vendor pack,
      "Data handling" row).
- [ ] The environment boundary is agreed: which client systems the pilot team may
      use, and which stay out of scope (vendor pack, "Security" row).
- [ ] Each pilot team member has named access to the agreed systems, granted by the
      client, least privilege, with an end date matching the pilot
      (**confirm with owner**).
- [ ] Everyone on the pilot knows the public website forms are not a secure channel:
      no secrets, credentials, patient, classified or export-controlled data goes
      through them (vendor pack, "Public intake boundary").

## 2. Tools

- [ ] The client's approved supplier list covers every subprocessor and tool the
      pilot will use, with flow-down, location, access, change notification and exit
      plan agreed (vendor pack, "Subprocessors" row).
- [ ] The client's accessibility standard for the pilot, the assistive technology to
      test with and the remediation timeline are agreed (vendor pack, "Accessibility" row).
- [ ] The shared workspace for pilot documents and the channel for sensitive material
      are named, and they are not email or the public intake forms (CRM playbook,
      "Working conversation": `infra/brief-delivery/CRM-PLAYBOOK.md`; exact tools
      **confirm with owner**).
- [ ] The pilot's working record (account, contact and opportunity) exists in the
      CRM, linked to the right account and contact (CRM playbook, stage 4).

## 3. Contacts

- [ ] The client pilot sponsor and our single internal owner are named, and the owner
      has accepted the pilot's landing date (internal tracker
      pattern: one owner, one accepted date).
- [ ] The mandate, decision horizon, stakeholders, constraints and what "useful" means
      for the client are written down (CRM playbook, stage 4).
- [ ] Incident contacts, escalation path, recovery and notification obligations are
      agreed before any sensitive work begins (vendor pack, "Vulnerability reporting").
- [ ] Day-to-day contacts on both sides, with backups for absence, are listed by role
      (**confirm with owner**).
- [ ] The account owner for this client matches the Global Enterprise account map
      (**confirm with owner** once that map exists).

## 4. Review

- [ ] The diligence pack the client asked for is current and shared through the
      agreed channel: security questionnaire response, insurance and continuity
      materials, references (vendor pack, "Assurance" row and "Request the
      diligence pack").
- [ ] Control requirements, evidence, incident service level, testing and audit
      rights are agreed (vendor pack, "Security" row).
- [ ] Pilot success measures and the exit decision (continue, change or stop) are
      written down with the date of the exit review (**confirm with owner**).
- [ ] Pilot status goes into the weekly status update as one line: done, at risk or
      blocked, plus the next step (internal tracker pattern for weekly
      status and the reporting pack).
- [ ] A last readiness review with the sponsor is held and its outcome recorded on
      the pilot's GitLab issue before day one (**confirm with owner**).

## Sources

- `src/pages/trust/vendor-pack.astro`: the public diligence boundary and the
  engagement-specific diligence items.
- `infra/brief-delivery/CRM-PLAYBOOK.md`: relationship stages, in particular stage 4,
  "Working conversation".
- The internal Global Enterprise planning tracker: the owner, status and reporting
  patterns it already uses (kept internal; not linked from this public repository).
