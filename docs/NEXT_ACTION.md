# Next executable action

Implement contractor payment tracking and disbursement ledger (H07) against certified payment certificates, tracking actual bank/UTR disbursements, partial/scheduled tranches, and uncertified vs. certified vs. paid balances without mutating certified payable certificates.

Recover with `node scripts/controller.mjs`. Verify the checkout and blockers, execute the action, test it, update evidence, render the registry, commit and select the next actionable row.
