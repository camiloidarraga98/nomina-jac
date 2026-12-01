import type {CrmGuard} from './crm-access';

export type CancellationTarget = {id:string; version:number};

export async function commitShowCancellation(db:D1Database, target:CancellationTarget, actorId:string, guard:CrmGuard, connectionId:string|null=null) {
  const auditId=crypto.randomUUID(), stamp=new Date().toISOString();
  const [change]=await db.batch([
    db.prepare(`UPDATE jac_crm_shows SET status='cancelled',version=version+1,write_nonce=?,updated_at=?
      WHERE id=? AND version=? AND status='active' AND source_state NOT IN ('deleted','deleting') AND ${guard.sql}`)
      .bind(auditId,stamp,target.id,target.version,...guard.bindings),
    db.prepare(`INSERT INTO jac_crm_audit(id,show_id,actor_id,action,data,created_at)
      SELECT ?,id,?,'show-cancelled',json_object('version',version,'title',title,'date',show_date,'source',?,'connection',?),?
      FROM jac_crm_shows WHERE id=? AND write_nonce=? AND status='cancelled'`)
      .bind(auditId,actorId,connectionId?'MCP':'JAC',connectionId,stamp,target.id,auditId)
  ]);
  if(change.meta.changes===1) return 'cancelled';
  const row=await db.prepare(`SELECT status FROM jac_crm_shows WHERE id=? AND ${guard.sql}`)
    .bind(target.id,...guard.bindings).first<{status:string}>();
  if(row) return row.status==='cancelled' ? 'cancelled' : 'conflict';
  const authorized=await db.prepare('SELECT 1 WHERE '+guard.sql).bind(...guard.bindings).first();
  return authorized?'missing':'denied';
}
