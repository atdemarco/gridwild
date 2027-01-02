-- Read-only W3 preflight. Inspects catalog metadata only, never session or player rows.
-- Check Realtime's project-wide public channel switch and real joins separately.
with clients as (
  select oid, rolname, rolbypassrls from pg_roles where rolname in ('anon','authenticated')
), relations as (
  select c.oid, n.nspname, c.relname, c.relrowsecurity, c.relkind,
    exists (select from pg_depend d where d.classid='pg_class'::regclass
            and d.objid=c.oid and d.deptype='e') as extension_owned
  from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where n.nspname in ('public','gw_live','realtime') and c.relkind in ('r','p','v','m','f')
), grants as (
  select r.*, u.rolname,
    has_any_column_privilege(u.oid,r.oid,'SELECT,INSERT,UPDATE') or
    has_table_privilege(u.oid,r.oid,'DELETE') as client_grant
  from relations r cross join clients u
), api_functions as (
  select n.nspname, p.proname, u.rolname
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace cross join clients u
  where n.nspname='public' and p.prokind='f'
    and p.prorettype not in ('trigger'::regtype,'event_trigger'::regtype)
    and has_function_privilege(u.oid,p.oid,'EXECUTE')
    and not exists (select from pg_depend d where d.classid='pg_proc'::regclass
                    and d.objid=p.oid and d.deptype='e')
)
select
  (select count(*)=2 and bool_and(not rolbypassrls) from clients) as client_roles_subject_to_rls,
  (select count(*)=4 and bool_and(relrowsecurity and not client_grant)
    from grants where nspname='public' and relname in ('gridwild_account_sessions','identification_claims'))
    as sessions_and_claims_protected,
  (select count(*)=2 and bool_and(has_table_privilege('service_role',r.oid,'SELECT')
      and has_table_privilege('service_role',r.oid,'INSERT')
      and has_table_privilege('service_role',r.oid,'UPDATE')
      and has_table_privilege('service_role',r.oid,'DELETE'))
   from relations r where nspname='public' and relname in ('gridwild_account_sessions','identification_claims'))
   and (select rolbypassrls from pg_roles where rolname='service_role') as server_access,
  array(select distinct relname from grants where nspname='public'
        and not extension_owned and client_grant and not relrowsecurity order by 1)
    as review_app_relations_without_rls,
  array(select distinct relname from grants where nspname='public'
        and extension_owned and client_grant and not relrowsecurity order by 1)
    as review_extension_objects,
  array(select distinct proname from api_functions order by 1) as review_client_rpcs,
  array(select tablename||'.'||policyname from pg_policies where schemaname='public'
        and roles && array['public','anon','authenticated']::name[] order by 1) as review_public_policies,
  (select relrowsecurity from relations where nspname='realtime' and relname='messages') as realtime_rls,
  array(select policyname||' '||cmd||' '||roles::text from pg_policies
        where schemaname='realtime' and tablename='messages' order by 1) as realtime_policies,
  (select count(*)=2 and bool_and(not client_grant and not has_schema_privilege(rolname,'gw_live','USAGE'))
    from grants where nspname='gw_live' and relname='feeds') as feed_table_private,
  coalesce(has_function_privilege('service_role',to_regprocedure('public.gw_open_live_feed(uuid,text)'),'EXECUTE'),false)
    and not exists (select from api_functions where proname='gw_open_live_feed') as feed_rpc_server_only;
