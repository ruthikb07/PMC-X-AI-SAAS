import { requireExternalExports } from "./export-policy.ts";
import {
  Body,
  ConflictException,
  Controller,
  Get,
  Header,
  NotFoundException,
  Param,
  Post,
  Req,
  StreamableFile,
} from "@nestjs/common";
import type { IncomingMessage } from "node:http";
import { id } from "../../../packages/contracts/input.ts";
import {
  issueTransmittal,
  acknowledgeTransmittal,
  recallTransmittal,
} from "../../../packages/contracts/transmittals.ts";
import {
  identity,
  projectAccess,
  lockMembership,
  transaction,
  audit,
} from "./access.ts";
import { qualityOperation } from "./quality-operation.ts";
import { readPhoto } from "./storage.ts";
import { fieldReadableDocument } from "./document-visibility.ts";

// A recipient can only receive or acknowledge the complete pinned bundle.
const visible = `t.project_id=$1 AND ($3 OR (
  EXISTS(SELECT 1 FROM transmittal_recipients mine WHERE mine.transmittal_id=t.id AND mine.member_id=$2)
  AND NOT EXISTS(
    SELECT 1 FROM transmittal_files pin WHERE pin.transmittal_id=t.id
    AND NOT EXISTS(SELECT 1 FROM documents d WHERE d.project_id=t.project_id
      AND d.id=pin.document_id AND ${fieldReadableDocument})
  )
))`;
@Controller("v1/projects/:p/transmittals")
export class TransmittalsController {
  @Get() async register(@Req() req: IncomingMessage, @Param("p") p: string) {
    const u = await identity(req);
    return transaction(async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      const ac = await projectAccess(db, p, u.id),
        manager = ac.role === "manager",
        scope = [p, u.id, manager];
      const records = (
        await db.query(
          `SELECT t.id,t.reference,t.subject,t.instruction,t.purpose,t.acknowledge_by::text,t.issued_at,
   issuer.name issuer,s.reference package_reference,v.revision package_revision,t.file_count,t.recipient_count,
   recall.note recall_reason,recall.recorded_at recalled_at,recalled_by.name recalled_by,
   (SELECT count(*)::int FROM transmittal_events e WHERE e.transmittal_id=t.id AND e.action='acknowledged') acknowledged_count,
   recall.id IS NULL AND EXISTS(SELECT 1 FROM transmittal_recipients m WHERE m.transmittal_id=t.id AND m.member_id=$2)
   AND NOT EXISTS(SELECT 1 FROM transmittal_events mine WHERE mine.transmittal_id=t.id AND mine.action='acknowledged' AND mine.actor=$2) can_acknowledge
   FROM transmittals t JOIN "user" issuer ON issuer.id=t.actor LEFT JOIN submittal_revisions v ON v.id=t.submittal_revision_id
   LEFT JOIN submittals s ON s.id=v.submittal_id LEFT JOIN transmittal_events recall ON recall.transmittal_id=t.id AND recall.action='recalled'
   LEFT JOIN "user" recalled_by ON recalled_by.id=recall.actor WHERE ${visible} ORDER BY t.issued_at DESC,t.id`,
          scope,
        )
      ).rows;
      const files = (
        await db.query(
          `SELECT f.transmittal_id,f.document_id,f.document_revision,d.name,r.digest,
   EXISTS(SELECT 1 FROM document_revisions n WHERE n.document_id=d.id AND n.revision>f.document_revision) superseded
   FROM transmittal_files f JOIN transmittals t ON t.id=f.transmittal_id JOIN documents d ON d.id=f.document_id
   JOIN document_revisions r ON (r.document_id,r.revision)=(f.document_id,f.document_revision)
   WHERE ${visible} ORDER BY t.id,d.name,d.id`,
          scope,
        )
      ).rows;
      const recipients = (
        await db.query(
          `SELECT m.transmittal_id,m.member_id,u.name,e.note,e.recorded_at acknowledged_at,
   pm.revoked_at IS NULL active FROM transmittal_recipients m JOIN transmittals t ON t.id=m.transmittal_id JOIN "user" u ON u.id=m.member_id
   JOIN members pm ON (pm.project_id,pm.user_id)=(m.project_id,m.member_id)
   LEFT JOIN transmittal_events e ON e.transmittal_id=t.id AND e.actor=m.member_id AND e.action='acknowledged'
   WHERE ${visible} AND ($3 OR m.member_id=$2) ORDER BY t.id,u.name,u.id`,
          scope,
        )
      ).rows;
      const options = async (sql: string) =>
        manager ? (await db.query(sql, [p])).rows : [];
      return {
        records,
        files,
        recipients,
        manager,
        viewer: u.id,
        members: await options(
          'SELECT u.id,u.name FROM members m JOIN "user" u ON u.id=m.user_id WHERE m.project_id=$1 AND m.revoked_at IS NULL ORDER BY u.name,u.id',
        ),
        documents: await options(
          "SELECT d.id,d.name,max(r.revision) revision FROM documents d JOIN document_revisions r ON r.document_id=d.id WHERE d.project_id=$1 AND d.audience='project' GROUP BY d.id ORDER BY d.name,d.id",
        ),
        packages: await options(
          "SELECT id,reference,title,revision,category FROM submittal_register WHERE project_id=$1 AND status='accepted' AND NOT superseded_files ORDER BY reference,id",
        ),
      };
    });
  }
  @Post() async issue(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() raw: unknown,
  ) {
    const u = await identity(req),
      v = issueTransmittal.parse(raw);
    return transaction(async (db) => {
      await lockMembership(db, p);
      const ac = await projectAccess(db, p, u.id, true);
      const op = await qualityOperation(
        db,
        "transmittals",
        p,
        u.id,
        v.operation,
        v,
      );
      if (op.existing) return op.existing;
      let revisionId: string | null = null,
        files: { document: string; revision: number }[];
      if (v.source.kind === "submittal") {
        const rev = (
          await db.query(
            "SELECT revision_id FROM submittal_register WHERE project_id=$1 AND id=$2 AND revision=$3 AND status='accepted' AND NOT superseded_files",
            [p, v.source.submittal, v.source.packageRevision],
          )
        ).rows[0];
        if (!rev)
          throw new ConflictException("Choose a current accepted package.");
        revisionId = rev.revision_id;
        files = (
          await db.query(
            "SELECT document_id document,document_revision revision FROM submittal_files WHERE project_id=$1 AND revision_id=$2 ORDER BY document_id",
            [p, revisionId],
          )
        ).rows;
      } else files = v.source.files;
      // Check the resolved pins for direct issues and accepted packages.
      // The filing and membership locks keep this decision valid until commit.
      const inaccessible = await db.query(
        `SELECT 1 FROM current_document_filings f
         WHERE f.project_id=$1 AND f.document_id=ANY($2::uuid[]) AND f.managers_only
           AND EXISTS (SELECT 1 FROM members m WHERE m.project_id=f.project_id
             AND m.user_id=ANY($3::text[]) AND m.revoked_at IS NULL AND m.role<>'manager')
         LIMIT 1`,
        [p, files.map((file) => file.document), v.recipients],
      );
      if (inaccessible.rowCount)
        throw new ConflictException(
          "A file is restricted to managers. Choose manager recipients or remove the restricted file.",
        );
      const result = (
        await db.query(
          `INSERT INTO transmittals(project_id,actor,reference,subject,purpose,instruction,acknowledge_by,submittal_revision_id,file_count,recipient_count,operation,fingerprint)
  VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
          [
            p,
            u.id,
            v.reference,
            v.subject,
            v.purpose,
            v.instruction,
            v.acknowledgeBy,
            revisionId,
            files.length,
            v.recipients.length,
            v.operation,
            op.fingerprint,
          ],
        )
      ).rows[0];
      for (const f of [...files].sort((a, b) =>
        a.document.localeCompare(b.document),
      ))
        await db.query(
          "INSERT INTO transmittal_files(project_id,transmittal_id,document_id,document_revision) VALUES($1,$2,$3,$4)",
          [p, result.id, f.document, f.revision],
        );
      for (const member of v.recipients)
        await db.query(
          "INSERT INTO transmittal_recipients(project_id,transmittal_id,member_id) VALUES($1,$2,$3)",
          [p, result.id, member],
        );
      await audit(db, ac.company_id, p, u.id, "transmittal.issued", result.id);
      return result;
    });
  }
  @Post(":transmittal/acknowledgments") acknowledge(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("transmittal") transmittal: string,
    @Body() raw: unknown,
  ) {
    const v = acknowledgeTransmittal.parse(raw);
    return this.event(req, p, transmittal, "acknowledged", v.operation, v.note);
  }
  @Post(":transmittal/recall") recall(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("transmittal") transmittal: string,
    @Body() raw: unknown,
  ) {
    const v = recallTransmittal.parse(raw);
    return this.event(req, p, transmittal, "recalled", v.operation, v.reason);
  }
  private async event(
    req: IncomingMessage,
    p: string,
    t: string,
    action: "acknowledged" | "recalled",
    key: string,
    note: string,
  ) {
    id.parse(t);
    const u = await identity(req);
    return transaction(async (db) => {
      await lockMembership(db, p);
      const ac = await projectAccess(db, p, u.id, action === "recalled");
      const found = await db.query(
        `SELECT t.id FROM transmittals t WHERE ${visible} AND t.id=$4 FOR UPDATE`,
        [p, u.id, ac.role === "manager", t],
      );
      if (!found.rowCount)
        throw new NotFoundException("Transmittal unavailable.");
      const op = await qualityOperation(
        db,
        "transmittal_events",
        p,
        u.id,
        key,
        [t, action, note],
      );
      if (op.existing) return op.existing;
      const row = (
        await db.query(
          "INSERT INTO transmittal_events(project_id,transmittal_id,actor,action,note,operation,fingerprint) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id",
          [p, t, u.id, action, note, key, op.fingerprint],
        )
      ).rows[0];
      await audit(db, ac.company_id, p, u.id, "transmittal." + action, t);
      return row;
    });
  }
  @Get(":transmittal/as-built-manifest")
  @Header(
    "Content-Disposition",
    'attachment; filename="as-built-manifest.json"',
  )
  async manifest(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("transmittal") t: string,
  ) {
    id.parse(t);
    const user = await identity(req);
    return transaction(async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      const { role, company_id } = await projectAccess(db, p, user.id),
        manager = role === "manager";
      await requireExternalExports(db, company_id);
      const record = (
        await db.query(
          `SELECT t.id,t.reference,t.subject,t.instruction,t.issued_at,t.actor AS issuer_id,
        s.reference AS package_reference,s.title AS package_title, r.revision AS package_revision,r.actor AS submitted_by,
        v.actor AS reviewed_by,v.decision,v.finding,v.reviewed_at, e.recorded_at AS recalled_at,e.note AS recall_reason
        FROM transmittals t JOIN submittal_revisions r ON r.id=t.submittal_revision_id JOIN submittals s ON s.id=r.submittal_id
        JOIN submittal_reviews v ON v.revision_id=r.id AND v.decision='accepted'
        LEFT JOIN transmittal_events e ON e.transmittal_id=t.id AND e.action='recalled'
        WHERE ${visible} AND t.id=$4 AND t.purpose='as_built'`,
          [p, user.id, manager, t],
        )
      ).rows[0];
      if (!record) throw new NotFoundException("As-built pack unavailable.");
      if (record.recalled_at && !manager)
        throw new ConflictException("This handover pack was recalled.");
      const files = (
        await db.query(
          `SELECT d.id AS document_id,d.name,f.document_revision AS revision,r.media_type,r.digest AS sha256
         FROM transmittal_files f JOIN documents d ON d.id=f.document_id
         JOIN document_revisions r ON (r.document_id,r.revision)=(f.document_id,f.document_revision)
         WHERE f.project_id=$1 AND f.transmittal_id=$2 ORDER BY d.name,d.id`,
          [p, t],
        )
      ).rows;
      return {
        schemaVersion: 1,
        project: p,
        ...record,
        files: files.map((f) => ({
          ...f,
          download:
            "/v1/projects/" +
            p +
            "/transmittals/" +
            t +
            "/files/" +
            f.document_id,
        })),
      };
    });
  }
  @Get(":transmittal/files/:document")
  @Header("Cache-Control", "private, no-store")
  async file(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("transmittal") t: string,
    @Param("document") d: string,
  ) {
    const u = await identity(req);
    id.parse(t);
    id.parse(d);
    const file = await transaction(async (db) => {
      const ac = await projectAccess(db, p, u.id),
        manager = ac.role === "manager";
      const row = (
        await db.query(
          `SELECT r.object_key,r.media_type,EXISTS(SELECT 1 FROM transmittal_events e WHERE e.transmittal_id=t.id AND e.action='recalled') recalled
   FROM transmittals t JOIN transmittal_files f ON f.transmittal_id=t.id JOIN document_revisions r ON (r.document_id,r.revision)=(f.document_id,f.document_revision)
   WHERE ${visible} AND t.id=$4 AND f.document_id=$5`,
          [p, u.id, manager, t, d],
        )
      ).rows[0];
      if (!row) throw new NotFoundException("Distributed file unavailable.");
      if (row.recalled && !manager)
        throw new ConflictException("This transmittal has been recalled.");
      return row;
    });
    return new StreamableFile(await readPhoto(file.object_key), {
      type: file.media_type,
      disposition:
        file.media_type === "application/pdf" ? "attachment" : undefined,
    });
  }
}
