-- Preserve the widened constraint and any runtime_jobs journal rows. Removing the collection
-- would invalidate or delete existing sync history; an older API needs a compatibility release
-- before it can read those rows. This rollback leaves data intact.
select 1;
