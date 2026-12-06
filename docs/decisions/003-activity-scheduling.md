# Whole-day activity scheduling

The local planning implementation uses project civil dates and zero-lag finish-to-start links. Each activity pins one published calendar revision. Connected activities use the same named time zone. Revising a calendar leaves previously scheduled activities on their original revision until a manager explicitly changes them.

The first working day on or after the specified earliest date can count toward duration. Ordinary successor work starts on a working date strictly after the latest predecessor finish. A zero-day milestone occurs at close of business and can coincide with completion on a working date. If that date is closed, the milestone moves to its next working date. These are provisional product conventions.

The forward pass finds earliest dates in dependency order. The backward pass starts at the greatest early finish across the project and bounds each predecessor by its successors. Total float counts permissible working days between early and late start on the activity's own calendar. To explain the finish, follow all tied latest predecessor bounds from finish activities, stopping where a later start constraint controls. Different working weeks can leave float on a driving sequence. Display both measures. See the [GAO Schedule Assessment Guide](https://www.gao.gov/assets/680/674404.pdf).

PostgreSQL serializes revisions per project, validates dependencies and keeps each change with its actor and reason. The API recalculates before commit, including date-range validation. This scope excludes resource leveling, other link types, explicit lag, hour-level shifts and contractual approval of a baseline.
