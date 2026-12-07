# Next executable action

Implement a private in-app workflow inbox. Deliver document review assignments and terminal decisions in the originating transaction, recover currently pending reviews for pre-existing submissions, and verify recipient isolation, read receipts and safe retries.

Recover with `node scripts/controller.mjs`. Verify the checkout and blockers, execute the action, test it, update evidence, render the registry, commit and select the next actionable row.
