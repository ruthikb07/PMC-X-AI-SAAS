# Next executable action

Implement the customer receivables register for E14 and E15. Record a project customer, invoice reference, currency, issued and due dates, net and tax amounts and pinned documentary evidence. Require independent posting and reasoned correction. Link cleared receipts to posted invoices in the following slice.

Recover with `node scripts/controller.mjs`. Verify the checkout and blockers, execute the action, test it, update evidence, render the registry, commit and select the next actionable row.
