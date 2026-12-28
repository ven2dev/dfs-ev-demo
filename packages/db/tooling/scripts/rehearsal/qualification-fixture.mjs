// Qualification target only. D owns provisioning and the verified connection;
// importing this file performs no I/O. All bulk work is set-based.
import { check, literal, ident } from './private-command.mjs';
// Fixed fixture snapshot; the composed proof checks exact parity with the pinned app registry.
export const MARKETS314 = Object.freeze([
  {
    "key": "player_pass_yds",
    "outcomeShape": "over-under",
    "historicalStatType": "passing_yards"
  },
  {
    "key": "player_pass_tds",
    "outcomeShape": "over-under",
    "historicalStatType": "passing_tds"
  },
  {
    "key": "player_pass_completions",
    "outcomeShape": "over-under",
    "historicalStatType": "completions"
  },
  {
    "key": "player_pass_attempts",
    "outcomeShape": "over-under",
    "historicalStatType": "attempts"
  },
  {
    "key": "player_pass_interceptions",
    "outcomeShape": "over-under",
    "historicalStatType": "passing_interceptions"
  },
  {
    "key": "player_rush_yds",
    "outcomeShape": "over-under",
    "historicalStatType": "rushing_yards"
  },
  {
    "key": "player_rush_attempts",
    "outcomeShape": "over-under",
    "historicalStatType": "carries"
  },
  {
    "key": "player_reception_yds",
    "outcomeShape": "over-under",
    "historicalStatType": "receiving_yards"
  },
  {
    "key": "player_receptions",
    "outcomeShape": "over-under",
    "historicalStatType": "receptions"
  },
  {
    "key": "player_anytime_td",
    "outcomeShape": "yes-only",
    "historicalStatType": "anytime_td"
  },
  {
    "key": "player_1st_td",
    "outcomeShape": "yes-only",
    "historicalStatType": null
  },
  {
    "key": "player_last_td",
    "outcomeShape": "yes-only",
    "historicalStatType": null
  }
]);

export const FIXTURE314 = Object.freeze({ subjects: 10_000, buckets: 100_000, events: 20,
  resources: 240, players: 32, books: 4, historyPerStat: 10, quotaObservations: 10_000 });
export const keys314 = MARKETS314.map(m => m.key);
export function fixtureIdentity(input) {
  check(input && /^[0-9a-f]{32}$/.test(input.run) && /^[0-9a-f]{64}$/.test(input.nonce) &&
    /^[a-z_][a-z0-9_]{0,62}$/.test(input.applicationRole) &&
    typeof input.kickoff === 'string' && Number.isFinite(Date.parse(input.kickoff)), 'FIXTURE_INPUT');
  return input;
}
export const guard314Sql = input => { fixtureIdentity(input); return `DO $guard$ BEGIN
  IF current_user <> ${literal(input.applicationRole)} OR current_setting('server_version_num')::int NOT BETWEEN 180000 AND 189999
  THEN RAISE EXCEPTION 'qualification role/version refused'; END IF;
  IF NOT EXISTS (SELECT FROM public.rehearsal_314_sentinel
    WHERE run=${literal(input.run)} AND nonce=${literal(input.nonce)})
  THEN RAISE EXCEPTION 'qualification sentinel refused'; END IF;
END $guard$;`; };

export function seed314Sql(input) {
  fixtureIdentity(input);
  const date = new Date(input.kickoff), year = date.getUTCFullYear() - (date.getUTCMonth() < 2 ? 1 : 0);
  const definitions = JSON.stringify(MARKETS314.map(m => ({ key: m.key,
    shape: m.outcomeShape, stat: m.historicalStatType,
    payload: { bookmakers: Array.from({length:4},(_,b)=>({key:'synthetic-book-'+b,
      markets:[{key:m.key,outcomes:Array.from({length:32},(_,p)=>m.outcomeShape==='yes-only' ?
        [{name:'Yes',description:'Synthetic Player '+p,price:2.1}] :
        [{name:'Over',description:'Synthetic Player '+p,price:1.91,point:100+p},
         {name:'Under',description:'Synthetic Player '+p,price:1.95,point:100+p}]).flat()}]})) } })));
  // This is executed only against a verified, isolated, empty qualification
  // fixture. Existing rows refuse instead of clearing a possible copied source.
  return `BEGIN; SET LOCAL statement_timeout='30s'; SET LOCAL lock_timeout='30s';
  DO $empty$ BEGIN IF EXISTS(SELECT FROM public.odds_subject_limits) OR
    EXISTS(SELECT FROM public.event_market_odds_cache) OR EXISTS(SELECT FROM public.player_game_stats)
    THEN RAISE EXCEPTION 'qualification target not empty'; END IF; END $empty$;
  CREATE TABLE public.rehearsal_314_sentinel(run text PRIMARY KEY, nonce text NOT NULL);
  INSERT INTO public.rehearsal_314_sentinel VALUES(${literal(input.run)},${literal(input.nonce)});
  GRANT SELECT ON public.rehearsal_314_sentinel TO ${ident(input.applicationRole)};
  INSERT INTO public.odds_subject_limits(subject)
    SELECT 'v2:anonymous-network:'||md5(i::text)||md5(i::text)
    FROM generate_series(0,9999) i;
  INSERT INTO public.odds_subject_buckets(subject,minute,admitted,denied,would_deny,anonymous)
    SELECT 'v2:anonymous-network:'||md5((i%10000)::text)||md5((i%10000)::text),
    date_trunc('minute',statement_timestamp())-(i/10000)*interval '13 hours',
    1+(i%13),i%7,i%5,1 FROM generate_series(0,99999) i;
  INSERT INTO public.player_crosswalk(odds_api_name,nflverse_player_id,nflverse_player_name)
    SELECT 'Synthetic Player '||i,'synthetic-314-'||i,'Synthetic Player '||i FROM generate_series(0,31) i;
  INSERT INTO public.player_game_stats(player_id,player_name,team,opponent,is_home,season,week,game_date,stat_type,stat_value)
    SELECT 'synthetic-314-'||p,'Synthetic Player '||p,'PHI','DAL',true,${year},w,
      (${literal(year + '-09-01')}::date+w*7),m->>'stat',100+p
    FROM generate_series(0,31) p CROSS JOIN generate_series(1,10) w
    CROSS JOIN jsonb_array_elements(${literal(definitions)}::jsonb) m
    WHERE m->>'shape'='over-under';
  INSERT INTO public.event_market_odds_cache(event_id,market_key,payload,fetched_at)
    SELECT 'rehearsal-314-'||e,m->>'key',m->'payload','epoch'::timestamptz
    FROM generate_series(0,19) e CROSS JOIN jsonb_array_elements(${literal(definitions)}::jsonb) m;
  INSERT INTO public.odds_api_request_log(id,request_kind,source,sport_key,requested_at,response_received_at,outcome,http_status,quota_remaining)
    SELECT 'qualification-314-'||i,'events','slate','americanfootball_nfl',
      clock_timestamp()-i*interval '1 second',clock_timestamp(),'success',200,10000000
      FROM generate_series(1,10000) i;
  ANALYZE public.odds_subject_limits; ANALYZE public.odds_subject_buckets;
  ANALYZE public.odds_api_request_log;
  COMMIT;`;
}

export function reset314Statements(input) {
  fixtureIdentity(input);
  // Explicit top-level boundaries keep the psql control one submission without
  // parsing or replacing semicolons in function bodies, literals or identifiers.
  return ['BEGIN', "SET LOCAL statement_timeout='30s'", guard314Sql(input),
    `UPDATE public.event_market_odds_cache SET fetched_at='epoch',refresh_owner=NULL,
      refresh_lease_until=NULL,refresh_claimed_at=NULL
      WHERE event_id IN (SELECT 'rehearsal-314-'||i FROM generate_series(0,19) i)
        AND market_key IN (${keys314.map(literal).join(',')})`,
    `DELETE FROM public.live_prop_inputs_cache WHERE event_id IN
      (SELECT 'rehearsal-314-'||i FROM generate_series(0,19) i)`, 'COMMIT'];
}
export function reset314Sql(input) {
  return reset314Statements(input).join(';\n')+';';
}

export async function seed314(sql, input) {
  // Caller first verifies SQL major/identity, target isolation and role map.
  check(input.ownerConfirmedIsolatedQualificationTarget === true, 'FIXTURE_APPROVAL');
  await sql.query(seed314Sql(input));
  return { batches: 1, ...FIXTURE314 };
}
