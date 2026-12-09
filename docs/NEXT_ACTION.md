# Next executable action

Repair the reproduced retention replay mismatch at 6df17de, then verify concurrent retries and legal-hold ordering on disposable records. Follow docs/handoffs/ANTIGRAVITY_RELEASE_REPAIR.md and return the candidate commit and evidence for independent recheck.

Recover with `node scripts/controller.mjs`. Verify the checkout and blockers, execute the action, test it, update evidence, render the registry, commit and select the next actionable row.
