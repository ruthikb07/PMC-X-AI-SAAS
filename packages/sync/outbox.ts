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
export const acknowledge =
  "DELETE FROM drafts WHERE owner=? AND project=? AND task=? AND state='queued' AND body=?";
export const rejectQueued =
  "UPDATE drafts SET state='conflict',message=? WHERE owner=? AND project=? AND task=? AND state='queued' AND body=?";
export const discardReviewedEdit =
  "DELETE FROM drafts WHERE owner=? AND project=? AND task=? AND state IN ('conflict','draft') AND json_extract(body,'$.operation')=? AND state=?";
export const purgeProjectSnapshots =
  "DELETE FROM snapshots WHERE owner=? AND (key=? OR instr(key,?)=1)";
