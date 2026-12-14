import type { Db } from '../db/database.js';

export interface AuditEntry {
  entityType: string;
  entityId?: string | number | null;
  action: string;
  field?: string | null;
  oldValue?: unknown;
  newValue?: unknown;
  reason?: string | null;
  performedBy?: number | null;
}

const str = (v: unknown): string | null => (v === undefined || v === null ? null : typeof v === 'string' ? v : JSON.stringify(v));

/** Append-only audit trail. Call inside the same transaction as the change it describes. */
export function recordAudit(db: Db, entry: AuditEntry): void {
  db.prepare(
    `INSERT INTO audit_logs (entity_type, entity_id, action, field, old_value, new_value, reason, performed_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    entry.entityType,
    entry.entityId === undefined || entry.entityId === null ? null : String(entry.entityId),
    entry.action,
    entry.field ?? null,
    str(entry.oldValue),
    str(entry.newValue),
    entry.reason ?? null,
    entry.performedBy ?? null,
  );
}
