# Major Unresolved Risks (High-Level, Cross-Project Package)

Ranked by urgency. Full technical detail, evidence, and file-level citations are in the complete engineering-intelligence package (Package A) and the separate security decision brief — both available on request to engineers with direct project access.

1. **A historical credential-exposure item requires an explicit decision.** A privileged application login credential was committed to source control early in the project's life. It has since been removed from the current codebase, but the underlying version-control history was never rewritten, and there is no confirmed evidence the credential was ever rotated. This needs a yes/no decision now, not further analysis.
2. **A previously-identified authorization gap on one data table was never independently re-verified** after being flagged roughly four months ago. Re-verification requires live, role-specific test credentials that were not available to this review.
3. **An unresolved critical third-party library vulnerability** (PDF-generation tooling) is blocked on a breaking upgrade whose visual output was never confirmed safe to ship.
4. **A real, currently-open data-handling defect** on one financial-operations page: an oversized, unbatched database query fails silently once a client's workforce crosses a certain size threshold, resulting in an estimated-pay figure being computed with missing input data and no visible error. Confirmed not to affect the authoritative payroll-calculation path, which uses an independent, properly-safeguarded mechanism — confined to a secondary, display-only estimate on one page.
5. **A deliberately-deferred financial correction** tied to a past payroll-accuracy incident remains unexecuted, pending explicit authorization — this was an intentional pause, not an oversight, but it is still open.

None of these are new problems introduced by this documentation and knowledge-transfer effort — all five pre-date it, and all five are now written down clearly for the first time.
