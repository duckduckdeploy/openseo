import { processAudit, waitsForOthers } from "../services/audit";
import { AUDIT_SLOTS } from "../services/audit-slots";
import { defineJob, enqueue } from "./queue";

defineJob("audit.run", AUDIT_SLOTS, async ({ auditId }) => {
  if (await waitsForOthers(auditId)) return enqueue("audit.run", { auditId }, { delaySeconds: 60 });
  await processAudit(auditId);
});
