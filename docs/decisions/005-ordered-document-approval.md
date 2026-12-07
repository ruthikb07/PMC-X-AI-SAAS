# Ordered document approval policies

## Decision

Construction OS stores immutable, project-scoped document review policy revisions. The organization owner selects an ordered list of active project managers for each document audience. A candidate stores the selected policy revision. Reviewers can only act at the next step, and the last approval publishes the candidate atomically.

## Rationale

Pinned policy revisions preserve the meaning of an in-flight submission when an owner changes future responsibilities. Database locks serialize policy changes, candidate submissions, reviewer decisions and direct document issue. The existing one-reviewer route remains available when an audience has no configured policy.

## Limits

This slice covers document publication. General-purpose conditional workflow rules, escalation timers, notification delivery and mobile review remain separate requirements.

### Subsequent deadline decision

Migration 063 adds an optional elapsed-minute allowance to a policy. The database records the deadline from the time each step is assigned. A single overdue notice is delivered to the named manager after the deadline if the step remains outstanding and the manager retains project access. This decision keeps weekends and holidays within elapsed time. The policy editor explicitly labels the unit. The escalation changes notification delivery only.

### Routing by issue history

Migration 064 distinguishes a series with no issued file from one with an issued revision. An owner can override the default review chain independently for each condition and document audience. Saving an empty override restores the latest audience default. PostgreSQL resolves the condition from persisted issues under the series lock and also guards direct publication. A returned submission remains on the initial route until the drawing is issued. Existing chains migrate as defaults and keep their IDs.
