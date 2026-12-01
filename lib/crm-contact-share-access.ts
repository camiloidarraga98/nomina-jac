export const contactSharePath='/empresario/';

export async function contactShareSlug(db:D1Database,contactId:string,name:string):Promise<string> {
  const read=db.prepare('SELECT slug FROM jac_crm_contact_share_paths WHERE contact_id=?').bind(contactId);
  const assigned=await read.first<string>('slug');
  if(assigned)return assigned;
  const base=name.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').slice(0,80).replace(/^-+|-+$/g,'') || 'empresario';
  // Reserve the first available name atomically, including when two homonyms share at once.
  await db.prepare(`WITH RECURSIVE candidates(n,slug) AS (
    VALUES(1,?2) UNION ALL SELECT n+1,?2||'-'||(n+1) FROM candidates c
    WHERE EXISTS(SELECT 1 FROM jac_crm_contact_share_paths p WHERE p.slug=c.slug)
  ) INSERT INTO jac_crm_contact_share_paths(contact_id,slug)
    SELECT ?1,c.slug FROM candidates c WHERE NOT EXISTS(SELECT 1 FROM jac_crm_contact_share_paths p WHERE p.slug=c.slug)
    LIMIT 1 ON CONFLICT(contact_id) DO NOTHING`).bind(contactId,base).run();
  const slug=await read.first<string>('slug');
  if(!slug)throw Error('No se pudo asignar la dirección de la ficha.');
  return slug;
}
