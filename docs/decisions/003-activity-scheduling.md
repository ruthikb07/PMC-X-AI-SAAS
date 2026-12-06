# Whole-day activity scheduling

The local planning implementation uses project civil dates and zero-lag finish-to-start links. Each activity pins one published calendar revision. Connected activities use the same named time zone. Revising a calendar leaves previously scheduled activities on their original revision until a manager explicitly changes them.

The first working day on or after the specified earliest date can count toward duration. Ordinary successor work starts on a working date strictly after the latest predecessor finish. A zero-day milestone occurs at close of business and can coincide with completion on a working date. If that date is closed, the milestone moves to its next working date. These are provisional product conventions.

The forward pass finds earliest dates in dependency order. The backward pass starts at the greatest early finish across the project and bounds each predecessor by its successors. Total float counts permissible working days between early and late start on the activity's own calendar. To explain the finish, follow all tied latest predecessor bounds from finish activities, stopping where a later start constraint controls. Different working weeks can leave float on a driving sequence. Display both measures. See the [GAO Schedule Assessment Guide](https://www.gao.gov/assets/680/674404.pdf).

PostgreSQL serializes revisions per project, validates dependencies and keeps each change with its actor and reason. The API recalculates before commit, including date-range validation. This scope excludes resource leveling, other link types, explicit lag, hour-level shifts and contractual approval of a baseline.

## Internal planning baselines

Migration 032 adds independent review of a named schedule snapshot. Submission and approval share the activity revision lock. A digest binds the submitted activity versions and computed dates to the manager's last read. An intervening revision requires a fresh submission. The reviewer can still return an outdated snapshot with a reason. Approved and returned versions retain both people's decisions and all calculated dates. Each subsequent comparison measures the signed difference between two civil dates in calendar days, even when calendars differ. It describes a change in the plan. Actual progress remains a separate field record.

## Web timeline

The chart uses the API's early dates and the selected approved snapshot. Ordinary bars cover inclusive civil dates. A milestone diamond marks the center of its calendar day. Approval, calendar exceptions and dependency calculation stay in the shared backend. The full-project, seven-day and 28-day windows draw one interval per visible activity with a fixed number of axis labels, including for schedules spanning many years.

The research shortlist includes Frappe Gantt for task editing and visualization. This view needs two date ranges per activity, independent approval and keyboard access to the predecessor list. The implementation uses the existing React runtime and browser layout for those controls. No third-party chart code or assets were imported. [Frappe Gantt configuration](https://docs.frappe.io/gantt/config)

## What-if assumptions

A manager can explore changes to working-day durations and earliest permitted starts. Capture and compute under the same project lock used by activity edits. Store the assumptions, all original activity and calendar revisions, both sets of dates and their driving relationships in a separate immutable scenario record. The live schedule and its approval history keep their own version sequence. The recovery drill recalculates both outcomes using each scenario's pinned inputs.

## Resource availability

A project registers a crew in workers or an equipment pool in machines. Capacity revisions take effect on a civil date in the pool’s fixed time zone. A booking references an activity revision and reserves the same number of units on each working date within its selected range. The activity’s pinned calendar resolves exceptions. Booking and resource changes share the schedule lock. The database recomputes capacity before accepting a reservation.

Future capacity changes can coexist with earlier bookings. The manager may reduce capacity only if each affected date can still accommodate its reservations. Releasing a whole booking removes its demand from the current plan and retains every decision for audit. Actual attendance and equipment utilization need separately recorded observations.
