import { spawnSync } from "node:child_process";
import { Pool } from "pg";
import { createHash, randomUUID } from "node:crypto";
import { cp, mkdir, readFile, access } from "node:fs/promises";
import { resolve, join } from "node:path";
import assert from "node:assert/strict";
import { calculateNetwork } from "../packages/contracts/critical-path.ts";
// Dedicated Windows development cluster only. Stop this project's API first.
const source = resolve(".local/postgres"),
  evidence = resolve(".local/evidence");
const url = new URL(process.env.DATABASE_URL);
assert.equal(url.hostname, "127.0.0.1");
assert.equal(url.port, "55438");
assert.equal(url.pathname, "/postgres");
if (process.env.S3_BUCKET || process.env.EVIDENCE_DIR)
  throw Error("This drill covers the default local evidence directory.");
for (const port of [process.env.API_PORT ?? 4210, 5001]) {
  let listening = false;
  try {
    await fetch("http://127.0.0.1:" + port + "/", {
      signal: AbortSignal.timeout(1500),
    });
    listening = true;
  } catch (e) {
    if (e.cause?.code !== "ECONNREFUSED") throw e;
  }
  if (listening)
    throw Error(
      "Stop the standalone API and Firebase Functions before taking a cold backup.",
    );
}
const ctl = resolve(
  "node_modules/@embedded-postgres/windows-x64/native/bin/pg_ctl.exe",
);
function run(dir, ...args) {
  const r = spawnSync(ctl, ["-D", dir, "-w", ...args], {
    windowsHide: true,
    // The restarted source server outlives the drill. Keep it off the caller's
    // pipes so PowerShell can observe completion and start the next service.
    stdio: args.includes("start") ? "ignore" : "inherit",
  });
  if (r.error || r.status !== 0)
    throw Error("pg_ctl failed. See PostgreSQL log.");
}
const start = (dir, port) =>
  run(
    dir,
    "-l",
    join(dir, "recovery-run.log"),
    "-o",
    "-h 127.0.0.1 -p " + port,
    "start",
  );
async function snapshot(connection, files) {
  const pool = new Pool({ connectionString: connection.href });
  try {
    const dir = (await pool.query("SHOW data_directory")).rows[0]
      .data_directory;
    // Let PostgreSQL quote identifiers. This also includes identity tables,
    // invitation state, relationships and future public-schema migrations.
    const tables = (
      await pool.query(
        "SELECT tablename, format('%I.%I',schemaname,tablename) AS qualified FROM pg_catalog.pg_tables WHERE schemaname='public' ORDER BY tablename",
      )
    ).rows;
    const digests = {};
    for (const table of tables) {
      // Reduce sensitive records to fixed-length hashes inside PostgreSQL.
      const records = (
        await pool.query(
          "SELECT encode(sha256(convert_to(to_jsonb(t)::text,'UTF8')), 'hex') AS hash FROM " +
            table.qualified +
            " t ORDER BY 1",
        )
      ).rows;
      digests[table.tablename] = {
        count: records.length,
        sha256: createHash("sha256")
          .update(records.map((r) => r.hash).join("\n"))
          .digest("hex"),
      };
    }
    const hasRepairPhotos =
      (
        await pool.query(
          "SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='snag_item_events' AND column_name='photo_hash'",
        )
      ).rowCount === 1;
    const refs = (
      await pool.query(
        "SELECT photo_key AS key,photo_hash AS hash FROM reports UNION SELECT object_key,digest FROM document_revisions" +
          (digests.document_candidates
            ? " UNION SELECT object_key,digest FROM document_candidates"
            : "") +
          (digests.quality_inspections
            ? " UNION SELECT photo_key,photo_hash FROM quality_inspections"
            : "") +
          (digests.field_defects
            ? " UNION SELECT photo_key,photo_hash FROM field_defects"
            : "") +
          (digests.safety_observations
            ? " UNION SELECT photo_key,photo_hash FROM safety_observations WHERE photo_key IS NOT NULL"
            : "") +
          (digests.safety_incidents
            ? " UNION SELECT photo_key,photo_hash FROM safety_incidents WHERE photo_key IS NOT NULL"
            : "") +
          (hasRepairPhotos
            ? " UNION SELECT photo_key,photo_hash FROM snag_item_events WHERE photo_key IS NOT NULL"
            : "") +
          (digests.project_issues
            ? " UNION SELECT photo_key,photo_hash FROM project_issues WHERE photo_key IS NOT NULL"
            : "") +
          (digests.project_issue_events
            ? " UNION SELECT photo_key,photo_hash FROM project_issue_events WHERE photo_key IS NOT NULL"
            : "") +
          (digests.site_instruction_events
            ? " UNION SELECT photo_key,photo_hash FROM site_instruction_events WHERE photo_key IS NOT NULL"
            : ""),
      )
    ).rows;
    for (const r of refs) {
      assert.equal(
        createHash("sha256")
          .update(await readFile(join(files, r.key)))
          .digest("hex"),
        r.hash,
      );
    }
    const valuations = digests.contractor_reversal_reviews
      ? (
          await pool.query(`SELECT b.project_id,b.order_id,
      sum(b.current_gross)::text gross FROM contractor_bills b JOIN effective_contractor_bill_reviews v
      ON (v.project_id,v.bill_id)=(b.project_id,b.id) GROUP BY b.project_id,b.order_id ORDER BY b.project_id,b.order_id`)
        ).rows
      : [];
    const offers = digests.supplier_offers
      ? (
          await pool.query(`SELECT o.id,o.currency,
      (sum(l.amount)+o.tax+o.freight)::text total,r.digest evidence_digest
      FROM supplier_offers o JOIN supplier_offer_lines l ON (l.project_id,l.offer_id)=(o.project_id,o.id)
      JOIN document_revisions r ON (r.project_id,r.document_id,r.revision)=(o.project_id,o.document_id,o.document_revision)
      GROUP BY o.id,r.digest ORDER BY o.id`)
        ).rows
      : [];
    const commitments = digests.purchase_order_decisions
      ? (
          await pool.query(`SELECT p.project_id,t.currency,sum(t.total)::text total
          FROM purchase_orders p JOIN purchase_order_decisions d ON d.order_id=p.id AND d.decision='issued'
          JOIN purchase_offer_terms t ON (t.project_id,t.offer)=(p.project_id,p.offer_id)
          GROUP BY p.project_id,t.currency ORDER BY p.project_id,t.currency`)
        ).rows
      : [];
    const deliveries = digests.goods_receipts
      ? (
          await pool.query(`SELECT project_id,order_id,material_id,ordered::text,accepted::text,rejected::text,remaining::text
          FROM purchase_delivery_lines ORDER BY project_id,order_id,material_id`)
        ).rows
      : [];
    const balances = digests.goods_receipts
      ? (
          await pool.query(`SELECT project_id,warehouse_code,material_id,batch,balance::text
          FROM warehouse_stock ORDER BY project_id,warehouse_code,material_id,batch`)
        ).rows
      : [];
    const issuedMaterial = digests.package_material_use
      ? (
          await pool.query(`SELECT project_id,issue_id,package_id,material_id,batch,
            issued::text,installed::text,wasted::text,remaining::text${digests.package_material_returns ? ",returned::text" : ""}
            FROM package_issue_balances ORDER BY project_id,issue_id`)
        ).rows
      : [];
    const reorderLevels = digests.warehouse_reorder_levels
      ? (
          await pool.query(`SELECT project_id,warehouse_code,material_id,revision,on_hand::text,minimum::text,target::text,alert,suggested::text
          FROM warehouse_reorder_status ORDER BY project_id,warehouse_code,material_id`)
        ).rows
      : [];
    const invoiceChecks = digests.supplier_invoices
      ? (
          await pool.query(`SELECT i.id,i.stated_total,i.calculated_total,i.total_difference,coalesce(r.decision,'submitted') status,d.digest
      FROM invoice_comparison i JOIN document_revisions d ON (d.document_id,d.revision)=(i.document_id,i.document_revision)
      LEFT JOIN supplier_invoice_reviews r ON r.invoice_id=i.id ORDER BY i.id`)
        ).rows
      : [];
    const receiptCapacity = digests.supplier_invoices
      ? (
          await pool.query(
            "SELECT receipt_id,material_id,batch,available FROM invoice_receipt_capacity ORDER BY receipt_id,material_id,batch",
          )
        ).rows
      : [];
    const hasReconciliation = (
      await pool.query(
        "SELECT to_regclass('public.purchase_reconciliation') IS NOT NULL AS present",
      )
    ).rows[0].present;
    const orderReconciliation = hasReconciliation
      ? (
          await pool.query(
            "SELECT * FROM purchase_reconciliation ORDER BY project_id,order_id",
          )
        ).rows
      : [];
    const lineReconciliation = hasReconciliation
      ? (
          await pool.query(
            "SELECT * FROM purchase_line_reconciliation ORDER BY project_id,order_id,material_id",
          )
        ).rows
      : [];
    if (digests.boq_rate_analyses) {
      const invalid = await pool.query(`
        SELECT a.id FROM boq_rate_analyses a
        JOIN boq_versions b ON (b.project_id,b.revision)=(a.project_id,a.boq_revision)
        WHERE NOT EXISTS (SELECT 1 FROM jsonb_array_elements(b.items) line
          WHERE line->>'code'=a.line_code AND line->>'unit'=a.unit AND b.currency=a.currency
            AND (line->>'rate')::numeric=a.quoted_rate)
          OR EXISTS (SELECT 1 FROM jsonb_array_elements(a.resources) r
            WHERE (r->>'cost')::numeric IS DISTINCT FROM (r->>'quantity')::numeric*(r->>'rate')::numeric)
          OR a.analysed_rate IS DISTINCT FROM (SELECT round(sum((r->>'quantity')::numeric*(r->>'rate')::numeric),4)
            FROM jsonb_array_elements(a.resources) r) LIMIT 1`);
      assert.equal(
        invalid.rowCount,
        0,
        "Rate analyses must reconcile to their source inputs and original BOQ.",
      );
    }
    const networks = [];
    if (digests.activity_revisions) {
      const projects = await pool.query(
        "SELECT DISTINCT project_id FROM current_activities ORDER BY project_id",
      );
      for (const { project_id } of projects.rows) {
        const activities = await pool.query(
          `SELECT code,earliest_start::text,duration,calendar_code,calendar_revision,predecessors,dependency_links
           FROM current_activities WHERE project_id=$1 ORDER BY code`,
          [project_id],
        );
        const calendars = await pool.query(
          "SELECT code,revision,working_days,exceptions FROM project_calendars WHERE project_id=$1",
          [project_id],
        );
        networks.push({
          project_id,
          ...calculateNetwork(activities.rows, calendars.rows),
        });
      }
    }
    if (digests.schedule_scenarios) {
      const saved = await pool.query(
        "SELECT project_id,original_finish::text,simulated_finish::text,changes,results FROM schedule_scenarios",
      );
      for (const scenario of saved.rows) {
        const calendars = (
          await pool.query(
            "SELECT code,revision,working_days,exceptions FROM project_calendars WHERE project_id=$1",
            [scenario.project_id],
          )
        ).rows;
        const inputs = scenario.results
          .map((r) => ({
            code: r.code,
            calendar_code: r.calendar,
            calendar_revision: r.calendarRevision,
            earliest_start: r.earliestStart,
            duration: r.duration,
            predecessors: r.predecessors,
            dependency_links: r.dependencyLinks,
          }))
          .sort((a, b) => (a.code < b.code ? -1 : a.code > b.code ? 1 : 0));
        const changes = new Map(scenario.changes.map((c) => [c.code, c]));
        const overlay = inputs.map((a) => {
          const c = changes.get(a.code);
          return c
            ? { ...a, duration: c.duration, earliest_start: c.earliestStart }
            : a;
        });
        for (const [list, key, finish] of [
          [inputs, "before", scenario.original_finish],
          [overlay, "after", scenario.simulated_finish],
        ]) {
          const model = calculateNetwork(list, calendars);
          assert.equal(model.finish, finish);
          const dates = new Map(model.dates.map((d) => [d.code, d]));
          for (const r of scenario.results)
            assert.deepEqual(dates.get(r.code), r[key]);
        }
      }
    }
    const scheduleImports = digests.schedule_imports
      ? (
          await pool.query(`SELECT i.id,i.source_digest,i.network_before,i.network_after,
       jsonb_array_length(i.revisions) AS expected,count(a.code)::int AS recovered,i.mappings
       FROM schedule_imports i LEFT JOIN LATERAL jsonb_to_recordset(i.revisions) r(code text,revision int) ON true
       LEFT JOIN activity_revisions a ON (a.project_id,a.code,a.revision)=(i.project_id,r.code,r.revision)
       GROUP BY i.id ORDER BY i.id`)
        ).rows
      : [];
    for (const entry of scheduleImports)
      assert.equal(entry.recovered, entry.expected);
    return {
      dir,
      networks,
      meetingHistory: digests.meeting_minutes
        ? (
            await pool.query(`SELECT m.id,m.reference,m.issuer,m.held_on::text,m.minutes,m.decisions,
        (SELECT jsonb_agg(jsonb_build_array(at.member_id,at.name) ORDER BY at.member_id) FROM meeting_attendees at WHERE at.meeting_id=m.id) attendees,
        (SELECT jsonb_agg(jsonb_build_array(a.position,a.description,a.original_owner,a.original_name,a.original_due,a.owner,a.owner_name,a.due,a.revision,a.closed,
          (SELECT jsonb_agg(jsonb_build_array(e.revision,e.kind,e.actor,e.actor_name,e.note,e.owner,e.due) ORDER BY e.revision)
           FROM meeting_action_events e WHERE e.action_id=a.id)) ORDER BY a.position)
         FROM meeting_action_register a WHERE a.meeting_id=m.id) actions
        FROM meeting_minutes m ORDER BY m.id`)
          ).rows
        : [],
      transmittalHistory: digests.transmittals
        ? (
            await pool.query(`SELECT t.id,t.reference,t.actor,t.submittal_revision_id,t.acknowledge_by::text,
          (SELECT jsonb_agg(jsonb_build_array(f.document_id,f.document_revision,r.digest) ORDER BY f.document_id)
           FROM transmittal_files f JOIN document_revisions r ON (r.document_id,r.revision)=(f.document_id,f.document_revision)
           WHERE f.transmittal_id=t.id) files,
          (SELECT jsonb_agg(m.member_id ORDER BY m.member_id) FROM transmittal_recipients m WHERE m.transmittal_id=t.id) recipients,
          (SELECT jsonb_agg(jsonb_build_array(e.action,e.actor,e.note,e.recorded_at) ORDER BY e.recorded_at,e.id)
           FROM transmittal_events e WHERE e.transmittal_id=t.id) history
          FROM transmittals t ORDER BY t.id`)
          ).rows
        : [],
      submittalHistory: digests.submittals
        ? (
            await pool.query(`SELECT s.id,s.reference,s.package_id,s.status,s.superseded_files,v.revision,
            v.actor,v.reviewer,v.due::text,v.particulars,v.file_count,f.document_id,f.document_revision,r.digest,
            a.actor decision_actor,a.decision,a.finding
          FROM submittal_register s JOIN submittal_revisions v ON v.submittal_id=s.id
          JOIN submittal_files f ON f.revision_id=v.id JOIN document_revisions r
          ON (r.document_id,r.revision)=(f.document_id,f.document_revision)
          LEFT JOIN submittal_reviews a ON a.revision_id=v.id ORDER BY s.id,v.revision,f.document_id`)
          ).rows
        : [],
      rfiHistory: digests.information_requests
        ? (
            await pool.query(`SELECT r.id,r.reference,r.question,r.actor requester,r.respondent,r.responsible,r.due_on::text,
            r.status,r.cost_impact,r.schedule_impact,src.digest question_digest,e.revision,e.action,e.note,
            e.actor event_author,e.respondent assigned_to,e.response_due::text,proof.digest answer_digest
          FROM information_request_register r LEFT JOIN document_revisions src
          ON (src.document_id,src.revision)=(r.document_id,r.document_revision)
          LEFT JOIN information_request_events e ON e.request_id=r.id LEFT JOIN document_revisions proof
          ON (proof.document_id,proof.revision)=(e.document_id,e.document_revision) ORDER BY r.id,e.revision`)
          ).rows
        : [],
      permitHistory: digests.work_permits
        ? (
            await pool.query(`SELECT w.id,w.reference,w.actor,w.holder,w.valid_from,w.valid_until,req.digest request_digest,
            e.revision,e.action,e.actor decision_actor,e.finding,a.revision appointment_revision,
            a.member_id appointed_issuer,proof.digest decision_digest
          FROM work_permits w JOIN document_revisions req ON (req.document_id,req.revision)=(w.document_id,w.document_revision)
          LEFT JOIN permit_decisions e ON e.permit_id=w.id LEFT JOIN permit_appointments a ON a.id=e.appointment_id
          LEFT JOIN document_revisions proof ON (proof.document_id,proof.revision)=(e.document_id,e.document_revision)
          ORDER BY w.id,e.revision`)
          ).rows
        : [],
      incidentHistory: digests.safety_incidents
        ? (
            await pool.query(`SELECT i.id,i.reference,i.category,i.account,i.actual_impact,i.immediate_action,i.photo_hash,
            i.occurred_at,i.offset_minutes,i.location_id,i.package_id,i.observation_id,o.hazard,i.status,i.responsible,i.due_on::text,
            e.revision,e.action,e.note,e.findings,e.corrective_action,e.actor,e.document_revision,r.digest
          FROM safety_incident_register i LEFT JOIN safety_observations o ON o.id=i.observation_id
          LEFT JOIN safety_incident_events e ON e.incident_id=i.id LEFT JOIN document_revisions r ON
          (r.document_id,r.revision)=(e.document_id,e.document_revision) ORDER BY i.id,e.revision`)
          ).rows
        : [],
      safetyHistory: digests.safety_observations
        ? (
            await pool.query(`SELECT s.id,s.hazard,s.severity,s.observed_at,s.observed_offset_minutes,s.immediate_action,
              s.location_id,s.package_id,s.actor,s.photo_hash,s.status,s.responsible,s.due_on::text,
              e.revision,e.action,e.note,e.actor follow_up_actor,e.assignee,e.document_revision,r.digest response_digest
            FROM safety_observation_register s LEFT JOIN safety_observation_events e ON e.observation_id=s.id
            LEFT JOIN document_revisions r ON (r.document_id,r.revision)=(e.document_id,e.document_revision)
            ORDER BY s.id,e.revision`)
          ).rows
        : [],
      snagHistory: digests.snag_lists
        ? (
            await pool.query(`SELECT l.id,l.reference,l.walked_on::text,l.location_id,l.package_id,i.id item_id,i.instruction,
          i.status,i.revision,i.responsible,i.current_due::text,d.photo_hash,
          e.revision event_revision,e.action,e.reason,e.actor,e.document_revision,${hasRepairPhotos ? "coalesce(e.photo_hash,r.digest)" : "r.digest"} repair_digest,
          ${hasRepairPhotos ? "e.photo_hash" : "NULL::text"} repair_photo_hash,
          c.actor closed_by,c.item_count,c.reason closure_reason
          FROM snag_lists l LEFT JOIN snag_item_register i ON i.list_id=l.id LEFT JOIN field_defects d ON d.id=i.defect_id
          LEFT JOIN snag_item_events e ON e.item_id=i.id LEFT JOIN document_revisions r ON (r.document_id,r.revision)=(e.document_id,e.document_revision)
          LEFT JOIN snag_closures c ON c.list_id=l.id ORDER BY l.id,i.id,e.revision`)
          ).rows
        : [],
      correctiveActions: digests.corrective_actions
        ? (
            await pool.query(`SELECT p.id,p.reference,p.status,p.revision,p.responsible,p.current_due::text,
          p.cause,p.remedy,p.criterion,n.reference case_reference,f.finding,f.digest source_digest,
          e.revision event_revision,e.action,e.actor,e.reason,e.document_revision,d.digest evidence_digest
          FROM corrective_action_register p JOIN nonconformances n ON n.id=p.case_id
          JOIN nonconformance_case_sources f ON f.case_id=n.id LEFT JOIN corrective_action_events e ON e.plan_id=p.id
          LEFT JOIN document_revisions d ON (d.document_id,d.revision)=(e.document_id,e.document_revision)
          ORDER BY p.id,e.revision`)
          ).rows
        : [],
      nonconformances: digests.nonconformances
        ? (
            await pool.query(`SELECT n.id,n.reference,n.revision,n.status,n.responsible,n.current_due::text,f.label,f.finding,f.digest,
        e.revision event_revision,e.action,e.actor,e.reason,d.digest disposition_digest
        FROM nonconformance_register n JOIN ${
          digests.field_defects
            ? "nonconformance_case_sources f ON f.case_id=n.id"
            : "nonconformance_sources f ON f.project_id=n.project_id AND ((f.kind='inspection' AND f.source_id=n.inspection_id AND f.item=n.item) OR (f.kind='laboratory' AND f.source_id=n.lab_result_id))"
        }
        LEFT JOIN nonconformance_events e ON e.case_id=n.id LEFT JOIN document_revisions d ON (d.document_id,d.revision)=(e.document_id,e.document_revision)
        ORDER BY n.project_id,n.id,e.revision`)
          ).rows
        : [],
      labFindings: digests.material_lab_results
        ? (
            await pool.query(`SELECT r.project_id,r.sample_id,s.reference,s.receipt_id,s.material_id,s.material_revision,s.batch,s.method,s.unit,
          s.lower_bound,s.upper_bound,r.revision,r.measured,r.finding,r.document_id,r.document_revision,e.digest,r.actor,v.actor reviewer,v.decision,v.reason
          FROM material_lab_findings r JOIN material_samples s ON s.id=r.sample_id JOIN document_revisions e ON (e.document_id,e.revision)=(r.document_id,r.document_revision)
          LEFT JOIN material_lab_reviews v ON v.result_id=r.id ORDER BY r.project_id,r.sample_id,r.revision`)
          ).rows
        : [],
      inspections: digests.quality_inspections
        ? (
            await pool.query(`SELECT q.id,q.previous_id,q.code,q.template_revision,t.items,q.work_date::text,q.area,q.outcomes,q.notes,
          q.photo_hash,q.actor,v.actor reviewer,v.decision,v.reason,child.id follow_up
          FROM quality_inspections q JOIN inspection_templates t ON (t.project_id,t.code,t.revision)=(q.project_id,q.code,q.template_revision)
          LEFT JOIN inspection_reviews v ON v.inspection_id=q.id LEFT JOIN quality_inspections child ON child.previous_id=q.id
          ORDER BY q.project_id,q.id`)
          ).rows
        : [],
      productivity: (
        await pool.query("SELECT to_regclass('workforce_productivity') AS view")
      ).rows[0].view
        ? (
            await pool.query(`SELECT project_id,work_date::text,task_id,unit,quantity,minutes,unattributed_minutes,rate
           FROM workforce_productivity ORDER BY project_id,work_date,task_id`)
          ).rows
        : [],
      rentalRecords: digests.equipment_hires
        ? (
            await pool.query(`SELECT v.project_id,v.reference,v.revision,v.status,v.machine_name,
        v.supplier_name,v.rate,v.basis,v.currency,v.planned_estimate,v.on_hire::text,v.off_hire::text,v.returned_estimate
        FROM equipment_hire_register v JOIN current_equipment_hires c USING(project_id,reference,revision)
        ORDER BY v.project_id,v.reference`)
          ).rows
        : [],
      serviceRecords: digests.equipment_maintenance
        ? (
            await pool.query(`SELECT m.project_id,m.reference,m.revision,m.status,m.asset,m.asset_revision,
        m.shift_ref,m.shift_revision,m.performed_on::text,s.down,cur.revision AS current_shift FROM current_equipment_maintenance m
        LEFT JOIN equipment_shifts s ON (s.project_id,s.reference,s.revision)=(m.project_id,m.shift_ref,m.shift_revision)
        LEFT JOIN current_equipment_shifts cur ON (cur.project_id,cur.reference)=(s.project_id,s.reference) ORDER BY m.project_id,m.reference`)
          ).rows
        : [],
      equipment: digests.equipment_shifts
        ? (
            await pool.query(`SELECT project_id,work_date::text,pool,
        count(distinct asset)::int machines,sum(running)::int operating,sum(idle)::int idle,sum(down)::int down,
        sum(extract(epoch from ended_at-started_at)/60)::int elapsed FROM current_equipment_shifts
        WHERE NOT voided GROUP BY project_id,work_date,pool ORDER BY project_id,work_date,pool`)
          ).rows
        : [],
      attendance: digests.crew_attendance
        ? (
            await pool.query(`SELECT a.project_id,a.work_date::text,a.crew,
        count(*) FILTER(WHERE a.status='present')::int present,count(*) FILTER(WHERE a.status='absent')::int absent,
        sum(a.minutes)::int minutes,coalesce(d.reserved,0) planned FROM current_crew_attendance a LEFT JOIN planning_resource_demand d
        ON (d.project_id,d.resource,d.day)=(a.project_id,a.crew,a.work_date) WHERE a.status<>'void'
        GROUP BY a.project_id,a.work_date,a.crew,d.reserved ORDER BY a.project_id,a.work_date,a.crew`)
          ).rows
        : [],
      capacityByDay: digests.planning_allocations
        ? (
            await pool.query(`SELECT d.project_id,d.resource,d.day::text,d.reserved,r.capacity,r.capacity-d.reserved available
        FROM planning_resource_demand d JOIN LATERAL(SELECT capacity FROM planning_resources r WHERE
        r.project_id=d.project_id AND r.code=d.resource AND r.effective_from<=d.day ORDER BY r.effective_from DESC,r.revision DESC LIMIT 1)r ON true
        ORDER BY d.project_id,d.resource,d.day`)
          ).rows
        : [],
      scheduleImports,
      recoveryPlans: digests.schedule_recovery_reviews
        ? (
            await pool.query(`SELECT project_id,id,delay_reference,delay_revision,scenario_id,original_finish::text,
              simulated_finish::text,target_finish::text,target_variance,document_id,document_revision,status,reviewer
              FROM schedule_recovery_register ORDER BY project_id,id`)
          ).rows
        : [],
      delayRevisions: digests.schedule_delay_revisions
        ? (
            await pool.query(`SELECT s.project_id,s.reference,s.revision,s.activity,s.baseline,
              s.scheduled_finish-s.baseline_finish AS variance,s.observed_through-s.started+1 AS observed_days,
              r.digest AS evidence,s.status
              FROM schedule_delay_revisions s JOIN document_revisions r ON
              (r.project_id,r.document_id,r.revision)=(s.project_id,s.document_id,s.document_revision)
              ORDER BY s.project_id,s.reference,s.revision`)
          ).rows
        : [],
      scheduledFieldProgress: (
        await pool.query(
          "SELECT to_regclass('effective_field_reports') AS name",
        )
      ).rows[0].name
        ? (
            await pool.query(`SELECT t.project_id,t.id,t.planned::text,t.unit,
            coalesce(sum(e.quantity),0.000)::text approved,max(e.work_date)::text latest_work_date,count(e.id)::int report_count
            FROM tasks t LEFT JOIN effective_field_reports e ON (e.project_id,e.task_id)=(t.project_id,t.id)
            WHERE EXISTS (SELECT 1 FROM current_activities a WHERE (a.project_id,a.task_id)=(t.project_id,t.id))
            GROUP BY t.id ORDER BY t.project_id,t.id`)
          ).rows
        : [],
      calendarExceptions: digests.project_calendars
        ? (
            await pool.query(`SELECT c.project_id,c.code,c.revision,d.day::text,d.working,d.exception_reason
          FROM project_calendars c CROSS JOIN LATERAL jsonb_to_recordset(c.exceptions) e(date date)
          CROSS JOIN LATERAL project_calendar_days(c.project_id,c.code,c.revision,e.date,e.date) d
          ORDER BY c.project_id,c.code,c.revision,d.day`)
          ).rows
        : [],
      scheduledDeliveries: digests.delivery_schedules
        ? (
            await pool.query(
              "SELECT order_id,material_id,original_due::text,revision,due::text,quantity,fulfilled,accepted_by_due,late_accepted,outstanding FROM purchase_delivery_schedule_status ORDER BY order_id,material_id,due",
            )
          ).rows
        : [],
      orderReconciliation,
      lineReconciliation,
      invoiceChecks,
      receiptCapacity,
      digests,
      objects: refs.length,
      recognizedExpenditure: digests.expenditure_events
        ? (
            await pool.query(`SELECT project_id,currency,code,
                 coalesce(sum(amount) FILTER (WHERE status IN ('posted','reversal_requested')),0.00)::text AS amount,
                 count(*)::integer AS entries, count(*) FILTER (WHERE status='reversed')::integer AS reversed
               FROM expenditure_register
               GROUP BY project_id,currency,code ORDER BY project_id,currency,code`)
          ).rows
        : [],
      collectionBalances: digests.customer_receipt_events
        ? (
            await pool.query(`SELECT project_id,id,currency,gross,pending,cleared,outstanding,available
          FROM customer_invoice_balances ORDER BY project_id,id`)
          ).rows
        : [],
      projectProfitability: digests.project_estimates
        ? (
            await pool.query(`SELECT project_id,currency,estimate_total::text,budget_total::text,committed_cost::text,actual_cost::text,billed_revenue_net::text,actual_margin::text,
                 cleared_cash_outflows::text,collected_cash::text,cash_margin::text
          FROM project_profitability_by_currency ORDER BY project_id,currency`)
          ).rows
        : [],
      contractorCopyAccess: digests.contractor_drawing_events
        ? (
            await pool.query(`SELECT id,project_id,document_id,revision,holder,digest,status
            FROM contractor_drawing_register WHERE holder IS NOT NULL ORDER BY id`)
          ).rows
        : [],
      directSettlements: digests.direct_expense_payment_events
        ? (
            await pool.query(`SELECT project_id,entry_id,currency,settled_on::text,status,
                  count(*)::int AS payments,sum(amount)::text AS amount
                FROM direct_expense_payment_register GROUP BY project_id,entry_id,currency,settled_on,status
                ORDER BY project_id,entry_id,currency,settled_on,status`)
          ).rows
        : [],
      clearedCollections: digests.customer_receipt_events
        ? (
            await pool.query(`SELECT project_id,currency,settled_on::text,sum(amount)::text AS received FROM customer_receipt_register
          WHERE status IN ('cleared','void_requested') GROUP BY project_id,currency,settled_on ORDER BY project_id,currency,settled_on`)
          ).rows
        : [],
      billedCustomers: digests.customer_invoice_events
        ? (
            await pool.query(`SELECT i.project_id,i.customer_id,i.currency,count(*)::int AS posted,
             sum(i.net)::text AS net,sum(i.tax)::text AS tax,sum(i.gross)::text AS gross
             FROM customer_invoice_register i WHERE i.status IN ('posted','reversal_requested')
             GROUP BY i.project_id,i.customer_id,i.currency ORDER BY i.project_id,i.customer_id,i.currency`)
          ).rows
        : [],
      budgetHistory: digests.project_budget_proposals
        ? (
            await pool.query(`SELECT b.project_id,b.revision,b.currency,b.total::text,b.lines,b.actor,
           r.decision,r.reason,r.actor AS reviewer,a.reviewer AS delegate,a.revision AS limit_revision,a.ceiling::text
           FROM project_budget_proposals b LEFT JOIN project_budget_reviews r ON r.proposal_id=b.id
           LEFT JOIN budget_review_limits a ON a.id=r.limit_id ORDER BY b.project_id,b.revision`)
          ).rows
        : [],
      finalInspections: digests.final_inspection_appointments
        ? (
            await pool.query(`SELECT a.project_id,a.id,a.reference,a.inspector,a.package_id,a.area,a.due_on::text,
             a.code,a.template_revision,t.items,c.reason AS cancellation,
             q.id AS observation,q.previous_id,q.photo_hash,r.decision,r.reason AS review_reason
           FROM final_inspection_appointments a JOIN inspection_templates t
             ON (t.project_id,t.code,t.revision)=(a.project_id,a.code,a.template_revision)
           LEFT JOIN final_inspection_cancellations c ON c.appointment_id=a.id
           LEFT JOIN quality_inspections q ON q.final_appointment_id=a.id
           LEFT JOIN inspection_reviews r ON r.inspection_id=q.id
           ORDER BY a.project_id,a.id,q.id`)
          ).rows
        : [],
      warrantySources: digests.warranty_revisions
        ? (
            await pool.query(
              `SELECT w.project_id,w.code,w.revision,w.starts_on::text,w.ends_on::text,w.archived,
          w.document_id,w.document_revision,r.digest
         FROM warranty_revisions w JOIN document_revisions r
           ON (r.project_id,r.document_id,r.revision)=(w.project_id,w.document_id,w.document_revision)
         ORDER BY w.project_id,w.code,w.revision`,
            )
          ).rows
        : [],
      pdfRevisions: (
        await pool.query(
          "SELECT document_id,revision,digest FROM document_revisions WHERE media_type='application/pdf' ORDER BY document_id,revision",
        )
      ).rows,
      valuations,
      offers,
      commitments,
      deliveries,
      balances,
      issuedMaterial,
      reorderLevels,
    };
  } finally {
    await pool.end();
  }
}
const before = await snapshot(url, evidence);
assert.equal(resolve(before.dir).toLowerCase(), source.toLowerCase());
const destination = resolve(".local/backups", randomUUID()),
  copy = join(destination, "cluster"),
  objects = join(destination, "evidence");
await mkdir(destination, { recursive: true });
run(source, "stop", "-m", "fast");
try {
  await cp(source, copy, { recursive: true, errorOnExist: true, force: false });
  try {
    await access(evidence);
    await cp(evidence, objects, { recursive: true });
  } catch (e) {
    if (e.code !== "ENOENT" || before.objects) throw e;
    await mkdir(objects);
  }
} finally {
  start(source, "55438");
}
const restored = join(destination, "restore-drill");
await cp(copy, restored, { recursive: true });
start(restored, "55439");
try {
  const testUrl = new URL(url);
  testUrl.port = "55439";
  const after = await snapshot(testUrl, objects);
  assert.equal(resolve(after.dir).toLowerCase(), restored.toLowerCase());
  assert.deepEqual(after.digests, before.digests);
  assert.equal(after.objects, before.objects);
  assert.deepEqual(after.valuations, before.valuations);
  assert.deepEqual(after.offers, before.offers);
  assert.deepEqual(after.commitments, before.commitments);
  assert.deepEqual(after.deliveries, before.deliveries);
  assert.deepEqual(after.balances, before.balances);
  assert.deepEqual(after.issuedMaterial, before.issuedMaterial);
  assert.deepEqual(after.reorderLevels, before.reorderLevels);
  assert.deepEqual(after.invoiceChecks, before.invoiceChecks);
  assert.deepEqual(after.receiptCapacity, before.receiptCapacity);
  assert.deepEqual(after.orderReconciliation, before.orderReconciliation);
  assert.deepEqual(after.lineReconciliation, before.lineReconciliation);
  assert.deepEqual(after.scheduledDeliveries, before.scheduledDeliveries);
  assert.deepEqual(after.calendarExceptions, before.calendarExceptions);
  assert.deepEqual(after.networks, before.networks);
  assert.deepEqual(after.capacityByDay, before.capacityByDay);
  assert.deepEqual(after.attendance, before.attendance);
  assert.deepEqual(after.equipment, before.equipment);
  assert.deepEqual(after.productivity, before.productivity);
  assert.deepEqual(after.inspections, before.inspections);
  assert.deepEqual(after.labFindings, before.labFindings);
  assert.deepEqual(after.nonconformances, before.nonconformances);
  assert.deepEqual(after.correctiveActions, before.correctiveActions);
  assert.deepEqual(after.snagHistory, before.snagHistory);
  assert.deepEqual(after.safetyHistory, before.safetyHistory);
  assert.deepEqual(after.pdfRevisions, before.pdfRevisions);
  assert.deepEqual(after.warrantySources, before.warrantySources);
  assert.deepEqual(after.finalInspections, before.finalInspections);
  assert.deepEqual(after.budgetHistory, before.budgetHistory);
  assert.deepEqual(after.billedCustomers, before.billedCustomers);
  assert.deepEqual(after.collectionBalances, before.collectionBalances);
  assert.deepEqual(after.projectProfitability, before.projectProfitability);
  assert.deepEqual(after.directSettlements, before.directSettlements);
  assert.deepEqual(after.contractorCopyAccess, before.contractorCopyAccess);
  assert.deepEqual(after.clearedCollections, before.clearedCollections);
  assert.deepEqual(after.recognizedExpenditure, before.recognizedExpenditure);
  assert.deepEqual(after.meetingHistory, before.meetingHistory);
  assert.deepEqual(after.transmittalHistory, before.transmittalHistory);
  assert.deepEqual(after.submittalHistory, before.submittalHistory);
  assert.deepEqual(after.rfiHistory, before.rfiHistory);
  assert.deepEqual(after.permitHistory, before.permitHistory);
  assert.deepEqual(after.incidentHistory, before.incidentHistory);
  assert.deepEqual(after.serviceRecords, before.serviceRecords);
  assert.deepEqual(after.rentalRecords, before.rentalRecords);
  for (const day of after.equipment)
    assert.equal(day.elapsed, day.operating + day.idle + day.down);
  assert.ok(after.capacityByDay.every((d) => d.available >= 0));
  assert.deepEqual(after.scheduledFieldProgress, before.scheduledFieldProgress);
  assert.deepEqual(after.delayRevisions, before.delayRevisions);
  assert.deepEqual(after.recoveryPlans, before.recoveryPlans);
  assert.deepEqual(after.scheduleImports, before.scheduleImports);
  console.log(
    JSON.stringify({
      backup: destination,
      verifiedTables: Object.keys(after.digests).length,
      verifiedDirectPaymentGroups: after.directSettlements.length,
      verifiedClaimedContractorCopies: after.contractorCopyAccess.length,
      verifiedSourceAssignments:
        after.digests.contractor_source_assignments?.count ?? 0,
      verifiedRateAnalyses: after.digests.boq_rate_analyses?.count ?? 0,
      verifiedCustomerInvoiceRevisions:
        after.digests.customer_invoices?.count ?? 0,
      verifiedCustomerInvoiceDecisions:
        after.digests.customer_invoice_events?.count ?? 0,
      verifiedPostedCustomerBalances: after.billedCustomers.length,
      verifiedCustomerReceipts: after.digests.customer_receipts?.count ?? 0,
      verifiedReceiptClearanceGroups: after.clearedCollections.length,
      verifiedProjectEstimates: after.digests.project_estimates?.count ?? 0,
      verifiedContractorContracts:
        after.digests.contractor_contracts?.count ?? 0,
      verifiedSupplierPayments: after.digests.supplier_payments?.count ?? 0,
      verifiedRetentionPayouts: after.digests.retention_payouts?.count ?? 0,
      verifiedContractorFinalAccounts:
        after.digests.contractor_final_accounts?.count ?? 0,
      verifiedContractorPerformanceReviews:
        after.digests.contractor_performance_reviews?.count ?? 0,
      verifiedPurchaseApprovalPolicies:
        after.digests.purchase_approval_policies?.count ?? 0,
      verifiedPurchaseApprovalEvents:
        after.digests.purchase_order_approval_events?.count ?? 0,
      verifiedSupplierOfferAwards:
        after.digests.supplier_offer_awards?.count ?? 0,
      verifiedObjects: after.objects,
      verifiedSupplierOfferRevisions: after.offers.length,
      projectCurrencyCommitments: after.commitments.length,
      verifiedDeliveryLines: after.deliveries.length,
      verifiedStockLots: after.balances.length,
      verifiedPackageIssues: after.issuedMaterial.length,
      materialUseEntries: after.digests.package_material_use?.count ?? 0,
      materialUseReversals: after.digests.material_use_reversals?.count ?? 0,
      materialReturns: after.digests.package_material_returns?.count ?? 0,
      physicalCounts: after.digests.physical_stock_counts?.count ?? 0,
      countDecisions: after.digests.stock_count_reviews?.count ?? 0,
      verifiedReorderLevels: after.reorderLevels.length,
      verifiedInvoices: after.invoiceChecks.length,
      verifiedInvoiceLotBalances: after.receiptCapacity.length,
      verifiedReconciledOrders: after.orderReconciliation.length,
      verifiedReconciledLines: after.lineReconciliation.length,
      verifiedScheduledDeliveries: after.scheduledDeliveries.length,
      verifiedCalendarExceptions: after.calendarExceptions.length,
      verifiedActivityNetworks: after.networks.length,
      verifiedResourceDays: after.capacityByDay.length,
      verifiedAttendanceCrewDays: after.attendance.length,
      verifiedEquipmentDays: after.equipment.length,
      verifiedProductivityTaskDays: after.productivity.length,
      verifiedProductivityRates: after.productivity.filter(
        (day) => day.rate !== null,
      ).length,
      verifiedServiceRecords: after.serviceRecords.length,
      verifiedRentalAgreements: after.rentalRecords.length,
      verifiedMachineShiftRevisions: after.digests.equipment_shifts?.count ?? 0,
      verifiedAttendanceRevisions: after.digests.crew_attendance?.count ?? 0,
      verifiedResourceRevisions: after.digests.planning_resources?.count ?? 0,
      verifiedAllocationRevisions:
        after.digests.planning_allocations?.count ?? 0,
      verifiedScheduledTaskQuantities: after.scheduledFieldProgress.length,
      verifiedScheduleDelayRevisions: after.delayRevisions.length,
      verifiedRecoveryPlans: after.recoveryPlans.length,
      verifiedScheduleImports: after.scheduleImports.length,
      verifiedActivityRevisions: after.digests.activity_revisions?.count ?? 0,
      verifiedDocumentFolders: after.digests.document_folders?.count ?? 0,
      verifiedDocumentFilings: after.digests.document_filings?.count ?? 0,
      verifiedControlledDistributions:
        after.digests.controlled_distributions?.count ?? 0,
      verifiedControlledDistributionEvents:
        after.digests.controlled_distribution_events?.count ?? 0,
      verifiedWorkflowChainSteps:
        after.digests.document_review_chain_steps?.count ?? 0,
      verifiedWorkflowAuthorities:
        after.digests.workflow_actor_authorities?.count ?? 0,
      verifiedBaselineSnapshots: after.digests.schedule_baselines?.count ?? 0,
      verifiedScheduleScenarios: after.digests.schedule_scenarios?.count ?? 0,
      verifiedBaselineReviews:
        after.digests.schedule_baseline_reviews?.count ?? 0,
      verifiedCalendarRevisions: after.digests.project_calendars?.count ?? 0,
      verifiedAiMemoryNotes: after.digests.ai_project_memory_notes?.count ?? 0,
      verifiedAiSimulations:
        after.digests.ai_commercial_simulations?.count ?? 0,
      verifiedAiLogs: after.digests.ai_intelligence_logs?.count ?? 0,
      verifiedHandoverPackages: after.digests.handover_packages?.count ?? 0,
      verifiedProjectArchiveEvents:
        after.digests.project_archive_events?.count ?? 0,
      verifiedOrganizationSettings:
        after.digests.organization_settings_revisions?.count ?? 0,
      verifiedOrganizationMasterData:
        after.digests.organization_master_data_revisions?.count ?? 0,
      verifiedEnterpriseNotifications:
        after.digests.enterprise_notifications?.count ?? 0,
      verifiedLegalHolds: after.digests.project_legal_holds?.count ?? 0,
      verifiedDisposalBatches: after.digests.data_disposal_batches?.count ?? 0,
      verifiedMfaDevices: after.digests.identity_mfa_devices?.count ?? 0,
      verifiedWbsNodes: after.digests.wbs_nodes?.count ?? 0,
      verifiedTaskSubtasks: after.digests.task_subtasks?.count ?? 0,
      verifiedProjectIssues: after.digests.project_issues?.count ?? 0,
      verifiedSiteInstructions: after.digests.site_instructions?.count ?? 0,
      verifiedDailyWorkLogs: after.digests.daily_work_logs?.count ?? 0,
      verifiedEntityComments: after.digests.entity_comments?.count ?? 0,
      deliveryScheduleRevisions: after.digests.delivery_schedules?.count ?? 0,
      goodsReceipts: after.digests.goods_receipts?.count ?? 0,
      reports: after.digests.reports.count,
      inspectedRecords: after.digests.quality_inspections?.count ?? 0,
      labFindings: after.labFindings.length,
      defectRecords: after.digests.field_defects?.count ?? 0,
      correctivePlans: after.digests.corrective_actions?.count ?? 0,
      correctiveHistoryRows: after.correctiveActions.length,
      snagLists: after.digests.snag_lists?.count ?? 0,
      safetyObservations: after.digests.safety_observations?.count ?? 0,
      safetyHistoryRows: after.safetyHistory.length,
      safetyIncidents: after.digests.safety_incidents?.count ?? 0,
      pdfRevisions: after.pdfRevisions.length,
      warrantySourceRevisions: after.warrantySources.length,
      finalInspectionHistoryRows: after.finalInspections.length,
      budgetProposalHistoryRows: after.budgetHistory.length,
      recognizedExpenditureGroups: after.recognizedExpenditure.length,
      expenditureEntries: after.digests.expenditure_entries?.count ?? 0,
      expenditureDecisions: after.digests.expenditure_events?.count ?? 0,
      candidateFiles: after.digests.document_candidates?.count ?? 0,
      candidateDecisions: after.digests.document_candidate_reviews?.count ?? 0,
      meetings: after.meetingHistory.length,
      meetingActions: after.digests.meeting_actions?.count ?? 0,
      meetingFollowups: after.digests.meeting_action_events?.count ?? 0,
      transmittals: after.transmittalHistory.length,
      distributionFiles: after.digests.transmittal_files?.count ?? 0,
      distributionEvents: after.digests.transmittal_events?.count ?? 0,
      submittalHistoryRows: after.submittalHistory.length,
      submittedPackages: after.digests.submittals?.count ?? 0,
      rfiHistoryRows: after.rfiHistory.length,
      informationRequests: after.digests.information_requests?.count ?? 0,
      permitHistoryRows: after.permitHistory.length,
      workPermits: after.digests.work_permits?.count ?? 0,
      investigationHistoryRows: after.incidentHistory.length,
      snagHistoryRows: after.snagHistory.length,
      snagRepairPhotographs: after.snagHistory.filter(
        (row) => row.repair_photo_hash,
      ).length,
      nonconformanceHistoryRows: after.nonconformances.length,
      inspectionDecisions: after.digests.inspection_reviews?.count ?? 0,
      decisions: after.digests.reviews.count,
      events: after.digests.audit.count,
      contractorBills: after.digests.contractor_bills?.count ?? 0,
      reversalDecisions: after.digests.contractor_reversal_reviews?.count ?? 0,
      ordersWithEffectiveValuations: after.valuations.length,
    }),
  );
} finally {
  run(restored, "stop", "-m", "fast");
}
