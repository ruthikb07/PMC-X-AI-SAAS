export const schema = `CREATE TABLE IF NOT EXISTS drafts(owner TEXT,project TEXT,task TEXT,state TEXT CHECK(state IN ('draft','queued','conflict')),body TEXT,message TEXT,PRIMARY KEY(owner,project,task));
CREATE TABLE IF NOT EXISTS snapshots(owner TEXT,key TEXT,body TEXT,PRIMARY KEY(owner,key));`;
export const saveDraft =
  "INSERT INTO drafts VALUES(?,?,?,'draft',?,'') ON CONFLICT(owner,project,task) DO UPDATE SET body=excluded.body WHERE drafts.state='draft'";
export const listDrafts =
  "SELECT * FROM drafts WHERE owner=? ORDER BY project,task";
export const nextQueued =
  "SELECT * FROM drafts WHERE owner=? AND state='queued' AND (project,task)>(?,?) ORDER BY project,task LIMIT 1";
export const changeState =
  "UPDATE drafts SET state=?,message=? WHERE owner=? AND project=? AND task=? AND state=?";
// Change the operation and unlock only the exact rejected payload in one write.
export const reopenConflict =
  "UPDATE drafts SET state='draft',body=?,message='' WHERE owner=? AND project=? AND task=? AND state='conflict' AND body=?";
export const acknowledge =
  "DELETE FROM drafts WHERE owner=? AND project=? AND task=? AND state='queued' AND body=?";
export const rejectQueued =
  "UPDATE drafts SET state='conflict',message=? WHERE owner=? AND project=? AND task=? AND state='queued' AND body=?";
// Autosaves keep the operation ID. Only delete the exact reviewed snapshot.
export const discardReviewedEdit =
  "DELETE FROM drafts WHERE owner=? AND project=? AND task=? AND state IN ('conflict','draft') AND json_extract(body,'$.operation')=? AND state=? AND body=?";
export const purgeProjectSnapshots =
  "DELETE FROM snapshots WHERE owner=? AND (key=? OR instr(key,?)=1)";

// One atomic compare-and-swap. A pending delivery cannot become an editable
// draft, and an old screen cannot change or remove a newer local entry.
export const replaceSiteEntry =
  "UPDATE drafts SET task=?,body=?,state=?,message='' WHERE owner=? AND project=? AND task=? AND body=? AND state=? AND task LIKE ? AND ?3 IN ('draft','queued') AND (state='draft' OR (state='conflict' AND ?3='queued'))";
export const deleteSiteDraft =
  "DELETE FROM drafts WHERE owner=? AND project=? AND task=? AND body=? AND state='draft' AND task LIKE 'site:%'";

// A screen that has since been edited, delivered, revoked or discarded cannot submit.
export const queueReport =
  "UPDATE drafts SET state='queued',message='' WHERE owner=? AND project=? AND task=? AND state='draft' AND body=?";
