# Project risk briefings

The material replenishment brief reads the same stock policy and purchase delivery records as the source registers. A single PostgreSQL statement evaluates them against the project ID after the API checks the manager's active membership in the same transaction. Each observation carries the rule version, evaluation time, material ID, affected warehouse policy revision and the dates and revisions of outstanding issued deliveries.

Warehouse stock and project-wide inbound supply have different scopes. A delivery address is free text. Inferring that a purchase order replenishes one particular warehouse would require an explicit allocation. The brief therefore shows the recorded address alongside the warehouse facts and describes the remaining uncertainty. A project without enabled reorder policies receives a coverage message.

This implementation runs locally with deterministic calculations. It adds no external provider, project data transfer, model training or automatic decisions. A later language model can explain these observations if it preserves their scope, evidence and time. Estimating a stockout date requires demand evidence and validation against observed outcomes.
