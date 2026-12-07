import {
  snagEvent,
  type SnagRegister,
} from "../../packages/contracts/snag-lists";
export type SnagRepairDraft = {
  operation: string;
  item: string;
  expectedRevision: number;
  reason: string;
  photo: string;
  document: string;
  documentRevision: number;
};
export function repairPayload(d: SnagRepairDraft) {
  const header = {
    action: "repaired",
    operation: d.operation,
    reason: d.reason,
    expectedRevision: d.expectedRevision,
  };
  if (d.photo && d.document)
    throw Error("Choose one source of repair evidence.");
  return snagEvent.parse(
    d.photo
      ? { ...header, photo: d.photo }
      : {
          ...header,
          document: d.document,
          documentRevision: d.documentRevision,
        },
  );
}
export function assignedSnags(data: SnagRegister): SnagRegister {
  const items = data.items.filter((i) => i.mine);
  const itemIds = new Set(items.map((i) => i.id)),
    listIds = new Set(items.map((i) => i.list_id));
  return {
    manager: false,
    members: [],
    locations: [],
    packages: [],
    defects: [],
    documents: data.documents,
    items,
    lists: data.lists.filter((l) => listIds.has(l.id)),
    events: data.events.filter((e) => itemIds.has(e.item_id)),
  };
}
