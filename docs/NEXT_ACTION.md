# Next executable action

Implement owner-configured document review deadlines and escalations with a pinned interval and escalation recipient per policy revision. Deliver an overdue notification once through a resumable local worker. Verify timing, concurrent workers, closed submissions, revocation and visibility without granting any additional approval authority.

Recover with `node scripts/controller.mjs`. Verify the checkout and blockers, execute the action, test it, update evidence, render the registry, commit and select the next actionable row.
