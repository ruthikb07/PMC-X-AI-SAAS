# Requirements traceability

PDR is canonical. Row scope follows the master directive. The acceptance report separately maps MVP-01 through MVP-12 and their limits.

| ID | Area | Requirement | Phase | Status | Evidence |
|---|---|---|---|---|---|
| A01 | Core SaaS | Multi-organization architecture | 1 | Verified | [docs/ACCEPTANCE.md](../docs/ACCEPTANCE.md) |
| A02 | Core SaaS | Multiple projects and portfolios | 1 | Verified | [docs/FINAL_INDEPENDENT_AUDIT.md](../docs/FINAL_INDEPENDENT_AUDIT.md) |
| A03 | Core SaaS | Secure authentication | 1 | In progress | [docs/FINAL_INDEPENDENT_AUDIT.md](../docs/FINAL_INDEPENDENT_AUDIT.md) |
| A04 | Core SaaS | User invitations | 1 | Verified | [docs/ACCEPTANCE.md](../docs/ACCEPTANCE.md) |
| A05 | Core SaaS | Role permissions | 1 | Verified | [docs/FINAL_INDEPENDENT_AUDIT.md](../docs/FINAL_INDEPENDENT_AUDIT.md) |
| A06 | Core SaaS | Project authorization | 1 | Verified | [docs/ACCEPTANCE.md](../docs/ACCEPTANCE.md) |
| A07 | Core SaaS | Tenant isolation | 1 | Verified | [docs/ACCEPTANCE.md](../docs/ACCEPTANCE.md) |
| A08 | Core SaaS | Organization settings | 1 | In progress | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| A09 | Core SaaS | Notifications | 1 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| A10 | Core SaaS | Audit history | 1 | Verified | [docs/FINAL_INDEPENDENT_AUDIT.md](../docs/FINAL_INDEPENDENT_AUDIT.md) |
| A11 | Core SaaS | Entitlements | 1 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| A12 | Core SaaS | Backup and restore | 1 | Verified | [docs/FINAL_INDEPENDENT_AUDIT.md](../docs/FINAL_INDEPENDENT_AUDIT.md) |
| A13 | Core SaaS | Configurable master data | 1 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| B01 | Unified database | Projects | 1 | Verified | [docs/ACCEPTANCE.md](../docs/ACCEPTANCE.md) |
| B02 | Unified database | Locations | 1 | Verified | [docs/ACCEPTANCE.md](../docs/ACCEPTANCE.md) |
| B03 | Unified database | Work packages | 1 | Verified | [docs/ACCEPTANCE.md](../docs/ACCEPTANCE.md) |
| B04 | Unified database | Activities | 1 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| B05 | Unified database | Dependencies | 1 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| B06 | Unified database | Contractors | 1 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| B07 | Unified database | Suppliers | 1 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| B08 | Unified database | Materials | 1 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| B09 | Unified database | Documents | 1 | Verified | [docs/FINAL_INDEPENDENT_AUDIT.md](../docs/FINAL_INDEPENDENT_AUDIT.md) |
| B10 | Unified database | Budgets | 1 | Verified | [tests/phase15-execution.ts](../tests/phase15-execution.ts) |
| B11 | Unified database | Transactions | 1 | Verified | [docs/FINAL_INDEPENDENT_AUDIT.md](../docs/FINAL_INDEPENDENT_AUDIT.md) |
| B12 | Unified database | Evidence | 1 | Verified | [docs/ACCEPTANCE.md](../docs/ACCEPTANCE.md) |
| B13 | Unified database | Approvals | 1 | Verified | [docs/FINAL_INDEPENDENT_AUDIT.md](../docs/FINAL_INDEPENDENT_AUDIT.md) |
| B14 | Unified database | Historical revisions | 1 | Verified | [docs/FINAL_INDEPENDENT_AUDIT.md](../docs/FINAL_INDEPENDENT_AUDIT.md) |
| B15 | Unified database | Relationship graph | 1 | Verified | [tests/phase15-execution.ts](../tests/phase15-execution.ts) |
| B16 | Unified database | Synchronization events | 1 | Verified | [docs/FINAL_INDEPENDENT_AUDIT.md](../docs/FINAL_INDEPENDENT_AUDIT.md) |
| C01 | Project management | WBS | 3 | Verified | [tests/phase15-execution.ts](../tests/phase15-execution.ts) |
| C02 | Project management | Tasks and subtasks | 3 | Verified | [tests/phase15-execution.ts](../tests/phase15-execution.ts) |
| C03 | Project management | Milestones | 3 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| C04 | Project management | Project calendars | 3 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| C05 | Project management | Kanban boards | 3 | Verified | [tests/phase15-execution.ts](../tests/phase15-execution.ts) |
| C06 | Project management | Responsibilities | 3 | Verified | [tests/phase15-execution.ts](../tests/phase15-execution.ts) |
| C07 | Project management | Dependencies | 3 | Verified | [docs/FINAL_INDEPENDENT_AUDIT.md](../docs/FINAL_INDEPENDENT_AUDIT.md) |
| C08 | Project management | Issues | 3 | Verified | [tests/phase15-execution.ts](../tests/phase15-execution.ts) |
| C09 | Project management | Collaboration | 3 | Verified | [tests/phase15-execution.ts](../tests/phase15-execution.ts) |
| C10 | Project management | Project reporting | 3 | Verified | [docs/FINAL_INDEPENDENT_AUDIT.md](../docs/FINAL_INDEPENDENT_AUDIT.md) |
| D01 | Planning | Interactive Gantt | 6 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| D02 | Planning | Critical path | 6 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| D03 | Planning | Activity dependencies | 6 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| D04 | Planning | Schedule baselines | 6 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| D05 | Planning | Progress monitoring | 6 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| D06 | Planning | Resource allocation | 6 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| D07 | Planning | Delay tracking | 6 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| D08 | Planning | Recovery planning | 6 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| D09 | Planning | Schedule exchange | 6 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| D10 | Planning | What-if schedule simulation | 6 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| E01 | Commercial | BOQ | 4 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| E02 | Commercial | Rate analysis | 4 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| E03 | Commercial | Cost codes | 4 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| E04 | Commercial | Estimates | 4 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| E05 | Commercial | Budgets | 4 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| E06 | Commercial | Committed costs | 4 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| E07 | Commercial | Actual expenditure | 4 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| E08 | Commercial | Forecast costs | 4 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| E09 | Commercial | Variation orders | 4 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| E10 | Commercial | Measurement books | 4 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| E11 | Commercial | Contractor RA bills | 4 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| E12 | Commercial | Payment certification | 4 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| E13 | Commercial | Retention and deductions | 4 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| E14 | Commercial | Cash flow | 4 | In progress | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| E15 | Commercial | Profitability | 4 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| E16 | Commercial | Financial reconciliation | 4 | In progress | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| F01 | Procurement | Material requisitions | 5 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| F02 | Procurement | RFQs | 5 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| F03 | Procurement | Supplier comparisons | 5 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| F04 | Procurement | Purchase orders | 5 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| F05 | Procurement | Approvals | 5 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| F06 | Procurement | Delivery schedules | 5 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| F07 | Procurement | Goods receipts | 5 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| F08 | Procurement | Supplier invoices | 5 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| F09 | Procurement | Purchase reconciliation | 5 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| G01 | Inventory | Material master | 5 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| G02 | Inventory | Warehouses | 5 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| G03 | Inventory | Stock balances | 5 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| G04 | Inventory | Material receipts | 5 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| G05 | Inventory | Material issues | 5 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| G06 | Inventory | Stock transfers | 5 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| G07 | Inventory | Material consumption | 5 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| G08 | Inventory | Wastage | 5 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| G09 | Inventory | Stock reconciliation | 5 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| G10 | Inventory | Batch traceability | 5 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| G11 | Inventory | Reorder alerts | 5 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| G12 | Inventory | Unused material returns | 5 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| H01 | Contractors | Contractor profiles | 4 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| H02 | Contractors | Contracts | 4 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| H03 | Contractors | Work orders | 4 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| H04 | Contractors | Contract work packages | 4 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| H05 | Contractors | Measurements | 4 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| H06 | Contractors | Billing | 4 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| H07 | Contractors | Payment tracking | 4 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| H08 | Contractors | Performance | 4 | In progress | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| I01 | Workforce and equipment | Labour attendance | 7 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| I02 | Workforce and equipment | Workforce allocation | 7 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| I03 | Workforce and equipment | Productivity tracking | 7 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| I04 | Workforce and equipment | Equipment allocation | 7 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| I05 | Workforce and equipment | Equipment utilization | 7 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| I06 | Workforce and equipment | Rental records | 7 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| I07 | Workforce and equipment | Maintenance records | 7 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| I08 | Workforce and equipment | Downtime | 7 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| J01 | Site operations | Daily progress reports | 3 | Verified | [docs/FINAL_INDEPENDENT_AUDIT.md](../docs/FINAL_INDEPENDENT_AUDIT.md) |
| J02 | Site operations | Site photography | 3 | Verified | [docs/FINAL_INDEPENDENT_AUDIT.md](../docs/FINAL_INDEPENDENT_AUDIT.md) |
| J03 | Site operations | Work logs | 3 | Verified | [tests/android_site_execution.py](../tests/android_site_execution.py) |
| J04 | Site operations | Location-specific updates | 3 | Verified | [docs/ACCEPTANCE.md](../docs/ACCEPTANCE.md) |
| J05 | Site operations | Planned versus actual progress | 3 | Verified | [docs/FINAL_INDEPENDENT_AUDIT.md](../docs/FINAL_INDEPENDENT_AUDIT.md) |
| J06 | Site operations | Site instructions | 3 | Verified | [tests/android_site_execution.py](../tests/android_site_execution.py) |
| J07 | Site operations | Issues | 3 | Verified | [tests/android_site_execution.py](../tests/android_site_execution.py) |
| J08 | Site operations | Evidence-based reporting | 3 | Verified | [docs/ACCEPTANCE.md](../docs/ACCEPTANCE.md) |
| J09 | Site operations | Offline field operations | 3 | Verified | [docs/FINAL_INDEPENDENT_AUDIT.md](../docs/FINAL_INDEPENDENT_AUDIT.md) |
| K01 | Quality and safety | Inspections | 8 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| K02 | Quality and safety | Material testing | 8 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| K03 | Quality and safety | Non-conformance | 8 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| K04 | Quality and safety | Defects | 8 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| K05 | Quality and safety | Corrective actions | 8 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| K06 | Quality and safety | Snag lists | 8 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| K07 | Quality and safety | Safety observations | 8 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| K08 | Quality and safety | Incident reports | 8 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| K09 | Quality and safety | Work permits | 8 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| K10 | Quality and safety | Authorized approvals | 8 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| L01 | Documents | Document repository | 9 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| L02 | Documents | Drawings | 9 | Verified | [docs/ACCEPTANCE.md](../docs/ACCEPTANCE.md) |
| L03 | Documents | Revision control | 9 | Verified | [docs/ACCEPTANCE.md](../docs/ACCEPTANCE.md) |
| L04 | Documents | Document approvals | 9 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| L05 | Documents | RFIs | 9 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| L06 | Documents | Submittals | 9 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| L07 | Documents | Transmittals | 9 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| L08 | Documents | Meeting minutes | 9 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| L09 | Documents | Search | 9 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| L10 | Documents | PDF viewing | 9 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| L11 | Documents | Controlled distribution | 9 | In progress | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| L12 | Documents | Superseded document protection | 9 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| M01 | Workflow engine | Custom approval chains | 9 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| M02 | Workflow engine | Role-based approvals | 9 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| M03 | Workflow engine | Financial limits | 9 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| M04 | Workflow engine | Conditional transitions | 9 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| M05 | Workflow engine | Escalations | 9 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| M06 | Workflow engine | Mandatory evidence | 9 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| M07 | Workflow engine | Notifications | 9 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| M08 | Workflow engine | Visual workflow configuration | 9 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| N01 | Handover | Completion checks | 12 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| N02 | Handover | Final inspections | 12 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| N03 | Handover | Snag rectification | 12 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| N04 | Handover | Warranties | 12 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| N05 | Handover | Certificates | 12 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| N06 | Handover | Handover documentation | 12 | In progress | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| N07 | Handover | Archival | 12 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| O01 | Business intelligence | Executive dashboards | 10 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| O02 | Business intelligence | Multi-project control tower | 10 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| O03 | Business intelligence | Health indicators | 10 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| O04 | Business intelligence | Budget variance | 10 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| O05 | Business intelligence | Schedule variance | 10 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| O06 | Business intelligence | Procurement analytics | 10 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| O07 | Business intelligence | Contractor performance | 10 | In progress | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| O08 | Business intelligence | Financial forecasts | 10 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| O09 | Business intelligence | Operational reports | 10 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| O10 | Business intelligence | Excel and PDF exports | 10 | In progress | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| P01 | Advanced intelligence | AI project manager | 11 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| P02 | Advanced intelligence | AI planning assistant | 11 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| P03 | Advanced intelligence | AI commercial assistant | 11 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| P04 | Advanced intelligence | AI procurement assistant | 11 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| P05 | Advanced intelligence | AI site assistant | 11 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| P06 | Advanced intelligence | AI document assistant | 11 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| P07 | Advanced intelligence | AI risk analyst | 11 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| P08 | Advanced intelligence | AI executive assistant | 11 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| P09 | Advanced intelligence | Project memory | 11 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| P10 | Advanced intelligence | Project Time Machine | 11 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| P11 | Advanced intelligence | Dependency intelligence | 11 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| P12 | Advanced intelligence | Readiness intelligence | 11 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| P13 | Advanced intelligence | Financial discrepancies | 11 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| P14 | Advanced intelligence | Predictive risk | 11 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| P15 | Advanced intelligence | What-if simulation | 11 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| P16 | Advanced intelligence | Historical comparisons | 11 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| P17 | Advanced intelligence | Natural-language search | 11 | In progress | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| P18 | Advanced intelligence | Multilingual voice reporting | 11 | In progress | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| P19 | Advanced intelligence | Evidence-assisted progress analysis | 11 | In progress | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| Q01 | Platform and release | Responsive web | 14 | Verified | [docs/ACCEPTANCE.md](../docs/ACCEPTANCE.md) |
| Q02 | Platform and release | Android SDK | 14 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| Q03 | Platform and release | Installable Android APK | 14 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| Q04 | Platform and release | Signed Android AAB | 14 | In progress | [docs/NATIVE.md](../docs/NATIVE.md) |
| Q05 | Platform and release | iPhone and iPad native acceptance | 14 | Externally blocked | [docs/NATIVE.md](../docs/NATIVE.md) |
| Q06 | Platform and release | Mobile secure login | 14 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| Q07 | Platform and release | Native navigation and switching | 14 | Verified | [tests/android_field.py](../tests/android_field.py) |
| Q08 | Platform and release | Camera uploads | 14 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| Q09 | Platform and release | Encrypted offline drafts and retries | 14 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| Q10 | Platform and release | Background sync | 14 | In progress | [tests/android_notifications_sync.py](../tests/android_notifications_sync.py) |
| Q11 | Platform and release | Mobile notifications | 14 | Verified | [apps/mobile/Notifications.tsx](../apps/mobile/Notifications.tsx) |
| Q12 | Platform and release | Native tasks, safety, inspection and approval forms | 14 | Verified | [tests/android_field.py](../tests/android_field.py) |
| Q13 | Platform and release | Original accessible design system and field theme | 14 | Verified | [tests/outbox.test.ts](../tests/outbox.test.ts) |
| Q14 | Platform and release | Firebase HTTP backend locally | 14 | Verified | [tests/firebase.test.ts](../tests/firebase.test.ts) |
| Q15 | Platform and release | Firebase private Storage locally | 14 | Verified | [tests/firebase.test.ts](../tests/firebase.test.ts) |
| Q16 | Platform and release | Versioned integrations and webhooks | 14 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| Q17 | Platform and release | Production security hardening and deployment | 14 | In progress | [docs/RELEASE_READINESS.md](../docs/RELEASE_READINESS.md) |
| Q18 | Platform and release | Final independent audit | 14 | In progress | [docs/FINAL_INDEPENDENT_AUDIT.md](../docs/FINAL_INDEPENDENT_AUDIT.md) |
| Q19 | Platform and release | Domain and user validation | 14 | In progress | [scripts/benchmark-phase13.mjs](../scripts/benchmark-phase13.mjs) |
| Q20 | Platform and release | Operational monitoring and load tests | 14 | In progress | [tests/phase13-security-ops.ts](../tests/phase13-security-ops.ts) |
| Q21 | Platform and release | Supply-chain and distribution clearance | 14 | In progress | [docs/licenses/register.json](../docs/licenses/register.json) |
| Q22 | Platform and release | Local launcher | 14 | Verified | [scripts/start-local.mjs](../scripts/start-local.mjs) |
| Q23 | Platform and release | Shared contracts and business logic | 14 | Verified | [packages/contracts/views.ts](../packages/contracts/views.ts) |
| Q24 | Platform and release | Retention, deletion and export governance | 14 | In progress | [scripts/recovery-drill.mjs](../scripts/recovery-drill.mjs) |
| Q25 | Platform and release | Identity recovery and MFA | 14 | In progress | [apps/api/src/security-ops.ts](../apps/api/src/security-ops.ts) |
| Q26 | Platform and release | AI citations and human approvals | 14 | Verified | [docs/TEST_EVIDENCE.md](../docs/TEST_EVIDENCE.md) |
| Q27 | Platform and release | App icons, splash and release signing | 14 | Verified | [apps/mobile/app.json](../apps/mobile/app.json) |
