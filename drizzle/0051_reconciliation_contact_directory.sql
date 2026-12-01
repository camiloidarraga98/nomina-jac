-- Keep the spelling actually assigned to an event. Later edits to a contact card
-- retain that identity without changing any accounting or reconciliation record.
CREATE TABLE IF NOT EXISTS jac_crm_reconciliation_names (
 name TEXT PRIMARY KEY NOT NULL,
 contact_id TEXT REFERENCES jac_crm_contacts(id) DEFERRABLE INITIALLY DEFERRED
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS jac_crm_reconciliation_names_contact ON jac_crm_reconciliation_names(contact_id);
--> statement-breakpoint
CREATE VIEW IF NOT EXISTS jac_crm_reconciliation_name_keys AS
WITH RECURSIVE spellings(name,contact_id) AS (
 SELECT name,id FROM jac_crm_contacts
 UNION ALL SELECT trim(s.entrepreneur),c.id FROM jac_crm_shows s JOIN jac_crm_contacts c ON c.id=s.contact_id WHERE trim(s.entrepreneur)<>''
 UNION ALL SELECT name,contact_id FROM jac_crm_reconciliation_names
), compact(name,contact_id,display_name) AS (
 SELECT name,contact_id,trim(replace(replace(replace(replace(name,char(9),' '),char(10),' '),char(13),' '),char(160),' ')) FROM spellings
 UNION ALL SELECT name,contact_id,replace(display_name,'  ',' ') FROM compact WHERE instr(display_name,'  ')>0
), lower_names AS (
 SELECT name,contact_id,display_name,lower(replace(replace(replace(replace(replace(replace(replace(display_name,
 'Á','a'),'É','e'),'Í','i'),'Ó','o'),'Ú','u'),'Ü','u'),'Ñ','n')) AS word
 FROM compact WHERE instr(display_name,'  ')=0
)
SELECT name,contact_id,display_name,replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(word,
 'á','a'),'é','e'),'í','i'),'ó','o'),'ú','u'),'ü','u'),'ñ','n'),char(769),''),char(771),''),char(776),'') AS name_key
FROM lower_names;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS jac_crm_reconciliation_resolve_name AFTER INSERT ON jac_crm_reconciliation_names
WHEN NEW.contact_id IS NULL BEGIN
 UPDATE jac_crm_reconciliation_names SET contact_id=(
  SELECT CASE count(DISTINCT contact_id)
   WHEN 0 THEN lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-a'||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))
   WHEN 1 THEN min(contact_id)
  END FROM jac_crm_reconciliation_name_keys
  WHERE name_key=(SELECT name_key FROM jac_crm_reconciliation_name_keys WHERE name=NEW.name LIMIT 1)
 ) WHERE name=NEW.name AND (SELECT name_key FROM jac_crm_reconciliation_name_keys WHERE name=NEW.name LIMIT 1)<>'';
 INSERT INTO jac_crm_contacts(id,name,created_at,updated_at)
 SELECT n.contact_id,substr(k.display_name,1,200),strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now')
 FROM jac_crm_reconciliation_names n JOIN jac_crm_reconciliation_name_keys k ON k.name=n.name AND k.contact_id=n.contact_id
 WHERE n.name=NEW.name AND n.contact_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM jac_crm_contacts c WHERE c.id=n.contact_id) LIMIT 1;
END;
--> statement-breakpoint
-- A payer, an invoice customer and free text from the spreadsheet do not establish
-- an entrepreneur relationship. Only an event or an explicitly linked payment does.
CREATE VIEW IF NOT EXISTS jac_crm_reconciliation_event_links AS
WITH events(show_id,title,show_date,city,source,holder,owner_id) AS (
 SELECT id,data->>'$.name',data->>'$.date',data->>'$.city','reconciliation',trim(coalesce(data->>'$.entrepreneur','')),'' FROM jac_reconciliation_shows
 UNION ALL SELECT s.id,s.title,s.show_date,s.municipality,'crm',trim(s.entrepreneur),coalesce(c.id,'')
 FROM jac_crm_shows s LEFT JOIN jac_crm_contacts c ON c.id=s.contact_id WHERE s.source_state NOT IN ('deleted','deleting')
)
SELECT show_id,title,show_date,city,source,holder AS name,'' AS explicit_contact_id,NULL AS payment_id,NULL AS payment_date,NULL AS amount
FROM events WHERE source='reconciliation' AND holder<>''
UNION ALL
SELECT e.show_id,e.title,e.show_date,e.city,e.source,coalesce(nullif(trim(p.annotation->>'$.entrepreneur'),''),e.holder),
 CASE WHEN coalesce(nullif(trim(p.annotation->>'$.entrepreneur'),''),e.holder)=e.holder COLLATE NOCASE THEN e.owner_id ELSE '' END,
 p.id,p.original->>'$.date',p.original->>'$.amount'
FROM jac_reconciliation_payments p JOIN events e ON e.show_id=p.annotation->>'$.showId';
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS jac_crm_reconciliation_contact_show_insert AFTER INSERT ON jac_reconciliation_shows BEGIN
 INSERT INTO jac_crm_reconciliation_names(name) SELECT DISTINCT name FROM jac_crm_reconciliation_event_links
 WHERE show_id=NEW.id AND name<>'' ON CONFLICT(name) DO NOTHING;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS jac_crm_reconciliation_contact_show_update AFTER UPDATE OF data ON jac_reconciliation_shows WHEN OLD.data<>NEW.data BEGIN
 INSERT INTO jac_crm_reconciliation_names(name) SELECT DISTINCT name FROM jac_crm_reconciliation_event_links
 WHERE show_id=NEW.id AND name<>'' ON CONFLICT(name) DO NOTHING;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS jac_crm_reconciliation_contact_payment_insert AFTER INSERT ON jac_reconciliation_payments
WHEN coalesce(NEW.annotation->>'$.showId','')<>'' BEGIN
 INSERT INTO jac_crm_reconciliation_names(name) SELECT name FROM jac_crm_reconciliation_event_links
 WHERE payment_id=NEW.id AND name<>'' ON CONFLICT(name) DO NOTHING;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS jac_crm_reconciliation_contact_payment_update AFTER UPDATE OF annotation ON jac_reconciliation_payments
WHEN coalesce(NEW.annotation->>'$.showId','')<>'' AND
 (OLD.annotation->>'$.showId' IS NOT NEW.annotation->>'$.showId' OR OLD.annotation->>'$.entrepreneur' IS NOT NEW.annotation->>'$.entrepreneur') BEGIN
 INSERT INTO jac_crm_reconciliation_names(name) SELECT name FROM jac_crm_reconciliation_event_links
 WHERE payment_id=NEW.id AND name<>'' ON CONFLICT(name) DO NOTHING;
END;
--> statement-breakpoint
INSERT INTO jac_crm_reconciliation_names(name)
 SELECT DISTINCT name FROM jac_crm_reconciliation_event_links WHERE name<>'' ORDER BY name ON CONFLICT(name) DO NOTHING;
