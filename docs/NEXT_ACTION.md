# Next executable action

Implement pre-issue document approval with immutable candidate files, named independent reviewers, revision requests, and atomic publication of accepted files. Verify that pending and rejected candidates stay out of the issued register and that competing reviews cannot issue twice.

Recover with `node scripts/controller.mjs`. Verify the checkout and blockers, execute the action, test it, update evidence, render the registry, commit and select the next actionable row.
