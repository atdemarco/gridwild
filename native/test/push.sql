-- Run only in a rollback transaction. No outbound request is committed.
do $$
declare
  a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); c uuid:=gen_random_uuid();
  p uuid:=gen_random_uuid(); room uuid:=gen_random_uuid(); survey text:=gen_random_uuid()::text;
  acct uuid:=gen_random_uuid(); test_binding uuid:=gen_random_uuid(); ticket uuid;
  digest text:=gen_random_uuid()::text; token text:=repeat('x',55); n integer;
begin
  insert into public.players(id) values(a),(b),(c);
  insert into public.gridwild_accounts(id,username,player_id,password_hash,password_salt)
    values(acct,'gwtest'||substr(b::text,1,8),b,'test','test');
  insert into public.gridwild_account_sessions(account_id,token_hash,expires_at)
    values(acct,digest,now()+interval '5 minutes');
  if public.gw_push_register(a,digest,test_binding,token) then raise exception 'wrong account'; end if;
  if not public.gw_push_register(b,digest,test_binding,token) then raise exception 'registration'; end if;
  if public.gw_push_test(b,digest,test_binding) is distinct from token or public.gw_push_test(b,digest,test_binding) is not null
    then raise exception 'test throttle'; end if;
  insert into public.player_interactions(type,sender_player_id,recipient_player_id)
    values('friend_request',a,b),('party_invite',a,b),('chat_request',b,a);
  insert into public.player_interactions(type,sender_player_id,recipient_player_id,room_id,status)
    values('chat_request',a,b,room,'accepted');
  insert into public.chat_messages(room_id,room_type,sender_player_id,body) values(room,'direct',a,'hello');
  insert into public.parties(id,name,created_by) values(p,'test',a);
  insert into public.party_members(party_id,player_id) values(p,a),(p,b);
  insert into public.chat_messages(room_id,room_type,sender_player_id,body) values(p,'party',a,'hi'),(p,'party',b,'self');
  insert into public.surveys(id,name,survey_json,owner_player_id,public_mode) values(survey,'test','{}',a,'public');
  insert into public.player_surveys(player_id,survey_id,joined) values(b,survey,true);
  update public.surveys set survey_json='{"v":2}' where id=survey;
  insert into public.player_blocks(blocker_player_id,blocked_player_id) values(b,a);
  insert into public.chat_messages(room_id,room_type,sender_player_id,body) values(p,'party',a,'blocked');
  update public.surveys set survey_json='{"v":3}' where id=survey;
  select count(distinct e.kind) into n from gw_push.events e where test_binding=any(e.audience);
  if n<>5 or (select count(*) from gw_push.events e where test_binding=any(e.audience))<>5 then
    raise exception 'audience mismatch %',(select array_agg(e.kind) from gw_push.events e where test_binding=any(e.audience)); end if;
  select e.ticket into ticket from gw_push.events e where test_binding=any(e.audience) limit 1;
  if (select count(*) from public.gw_push_claim(ticket))<>1 then raise exception 'claim'; end if;
  if exists(select from public.gw_push_claim(ticket)) then raise exception 'replay'; end if;
  perform public.gw_push_remove(test_binding);
  if exists(select from gw_push.devices d where d.binding=test_binding) then raise exception 'unsubscribe'; end if;
end $$;
