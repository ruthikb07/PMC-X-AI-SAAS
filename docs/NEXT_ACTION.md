# Next executable action

Implement versioned, owner-configured multi-step document approval chains. Pin the selected chain at submission, require each assigned reviewer in order, and publish only after the last independent decision. Preserve the existing one-reviewer route and issued history.

Recover with `node scripts/controller.mjs`. Verify the checkout and blockers, execute the action, test it, update evidence, render the registry, commit and select the next actionable row.
