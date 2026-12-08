# Next executable action

Record customer receipts against posted invoices with currency, bank reference, settlement date and pinned payment evidence. Require independent clearance, constrain allocation to the remaining balance under concurrent submissions, and reconcile outstanding amounts and monthly net cash flow by currency.

Recover with `node scripts/controller.mjs`. Verify the checkout and blockers, execute the action, test it, update evidence, render the registry, commit and select the next actionable row.
