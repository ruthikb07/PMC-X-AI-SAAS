import type { Tab } from "./workspace-routes";

// Indexed only after the route list has been filtered for the signed-in role.
export const help: Record<Tab, string> = {
  Overview:
    "Check the next decision and overdue tasks first. Approved work counts toward progress after an independent review.",
  "Company portfolio":
    "Compare sites and open a project to see which work is late or missing evidence.",
  "Control tower":
    "Compare spending, payments and site progress. Open the source records before acting on a total.",
  "AI intelligence":
    "Ask a question about this project. Open the cited records to check the answer before using it.",
  "Enterprise & webhooks":
    "Manage company settings, plan limits and connections. Check the company name before changing shared settings.",
  "Material supply risk":
    "Look for shortages and overdue deliveries. Check the order and remaining stock before buying more.",
  "Project Time Machine":
    "Choose a past date to see which evidence had been approved by then.",
  Activity:
    "Find who changed a record and when. Use the record history for earlier revisions.",
  "Project setup":
    "Invite the people doing the work, add site areas and trades, then give each task a due date.",
  Reports:
    "Open a daily progress report to see the work, quantity and photograph. A return sends it back for correction.",
  "WBS & Kanban":
    "Break a job into smaller tasks and move work between stages on the task board.",
  "Issues & site log":
    "Record site conditions for the shift. Raise a separate issue for a problem that needs an owner.",
  Calendars:
    "Set working days and holidays before calculating the programme. Check the project time zone.",
  Schedule:
    "Check which work must finish first, upcoming deadlines and the effect of delays.",
  Attendance:
    "Choose the day and work package, then check who was on site and for how long.",
  Productivity:
    "Compare approved output with recorded labour time. Missing attendance can distort the result.",
  Equipment:
    "Check which machines are booked and record their working time and downtime.",
  Maintenance:
    "Review upcoming services and record completed repairs against the correct machine.",
  Rentals:
    "Check hire dates and rates against actual use before reviewing rental charges.",
  Commercial:
    "List each item of work with its unit, planned quantity and rate. Save a revision before approval.",
  Estimates:
    "Prepare a cost estimate from quantities and rates. Check assumptions before submitting a revision.",
  "Cost codes":
    "Create consistent categories for costs so budgets and invoices can be compared.",
  Budgets:
    "Allocate the approved budget to cost categories. Review changes against the previous revision.",
  Expenditure:
    "Record an expense with the date, currency and supporting document. Track settlement separately.",
  "Cost forecasts":
    "Estimate the remaining cost of work. Compare the expected final cost with the approved budget.",
  Contractors:
    "Find a contractor or add their details before preparing a contract or work order.",
  Contracts:
    "Check the agreed scope, amounts and conditions before recording an amendment.",
  "Work orders":
    "Select who will perform the work, confirm scope and rates, then send the order for review.",
  "Variation orders":
    "Record a change to agreed work with its reason and cost impact. Check approval before using the change.",
  Measurements:
    "Use an approved report to record the measured quantity against the matching bill item. Check the unit.",
  "Contractor bills":
    "Select a work order and its approved measurements. Check previous claims before preparing a running bill.",
  "Payment certification":
    "Compare the claim, approved work and deductions before recording an independent certification.",
  "Payment tracking":
    "Check the certificate and record the actual payment reference. Confirm settlement using bank evidence.",
  "Final accounts":
    "Reconcile approved work, changes, deductions and payments before closing a contractor account.",
  "Supplier payments":
    "Match accepted supplier invoices to payment evidence. Check the unpaid balance and currency.",
  "Cash flow":
    "Compare incoming and outgoing cash for the period. Keep forecast cash separate from recorded payments.",
  Profitability:
    "Compare income with costs for the same period and currency. Check incomplete costs before using the margin.",
  Reconciliation:
    "Trace a difference between two totals to the records that produced it.",
  "Contractor performance":
    "Review the work and evidence behind a contractor’s rating before comparing suppliers.",
  Receivables:
    "Check money owed by customers. Match each outstanding invoice to receipts before following up.",
  "Customer receipts":
    "Record incoming customer payments against the correct invoice and verify the balance.",
  Retention:
    "Check money held back from a bill and the agreed release conditions before recording a payout.",
  Suppliers:
    "Find or register a vendor before requesting prices or placing orders.",
  Materials:
    "Define the material and its unit before requesting or receiving it. Keep the same unit throughout.",
  Requisitions:
    "Ask for materials for a work package. Include the required quantity and date so purchasing can plan delivery.",
  Enquiries:
    "Send a request for prices to suppliers and compare offers against approved demand.",
  "Purchase orders":
    "Choose the accepted offer and check price, taxes, address and delivery date before requesting approval.",
  "Delivery schedule":
    "Check when ordered materials should arrive and record any change to the promised date.",
  Receiving:
    "Match delivered goods to an issued order. Record accepted and rejected items separately.",
  Stock:
    "Find available quantities by warehouse and batch. Record each movement to keep the balance accurate.",
  "Reorder levels":
    "Set a minimum quantity for each store and material. Check stock before raising a new request.",
  "Supplier invoices":
    "Compare the supplier’s invoice with the order and accepted deliveries before review.",
  Inspections:
    "Choose the work to inspect and record results with evidence. Assign any follow-up.",
  "Material tests":
    "Match a test result to the delivered batch and attach the laboratory record.",
  "Non-conformances":
    "Record where work differs from the requirement and who must resolve it.",
  "Corrective actions":
    "Assign the fix, track its due date and verify the evidence before closing it.",
  "Field defects":
    "Report a defect with its location. Check the repair evidence before closing the issue.",
  "Snag lists":
    "Group unfinished items for the final walk-through and track each repair.",
  "Safety observations":
    "Record the observation, location and follow-up. Follow the site’s immediate reporting procedure.",
  "Incident reports":
    "Document the event and supporting evidence. Keep follow-up actions with the responsible person.",
  "Work permits":
    "Review the scope, evidence, authorized decision and validity period before relying on a permit.",
  Drawings:
    "Find the latest issued plan by name. Check its revision and issue date before opening the sheet.",
  "Workflow inbox":
    "Review pending reports and requests. Open the evidence and leave a clear reason when returning work.",
  "Document approvals":
    "Check the submitted file and revision against the required review steps. Only the assigned reviewer can act.",
  RFIs: "Ask for clarification about site work or drawings and track the answer to closure.",
  Submittals:
    "Send a product or drawing for review. Keep new versions linked to the original submission.",
  Transmittals:
    "Track which documents were sent, their revisions, recipients and receipt acknowledgments.",
  Meetings: "Record decisions and give each action an owner and deadline.",
  "Completion checks":
    "Check unfinished work and final inspection results before closing a checklist.",
  Warranties:
    "Find what is covered, who issued the warranty and when the coverage ends.",
  Certificates:
    "Verify the issuer, dates and supporting file. Check for withdrawal before using a certificate.",
  "Handover packages":
    "Gather approved records for handover. Verify the included revisions before sending the package for review.",
};
