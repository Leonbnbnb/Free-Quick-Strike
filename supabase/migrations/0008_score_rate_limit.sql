-- 福瑞快打 · 排行榜提交限频（同一账号 10 秒内只能提交一次）
--
-- 背景：每局结束前端会上报一次成绩。此前同一账号可以瞬间连续 POST（脚本 / 连点 / 多开），
-- 虽然 submit_score 已校验数字自洽且 best_wave 只增不减，但请求本身没有节流。
--
-- 做法：scores 表加 last_submit_at 列，submit_score 在一条语句里顺带做「行锁 + 限频」：
--   · 同一账号两次提交间隔 < 10 秒 → raise 'rate_limited'（api/leaderboard.js 翻成 429 + 人话）；
--   · 首次提交（last_submit_at 为空）不受限；
--   · 限频只拒「太频繁」的那一次，不影响 best_wave 只增不减与 updated_at 的语义。
--
-- 升级注意事项：执行一次即可（add column if not exists + create or replace function），重复执行安全。

alter table public.scores add column if not exists last_submit_at timestamptz;

drop function if exists public.submit_score(text, integer, integer);

create or replace function public.submit_score(p_username text, p_wave integer, p_duration integer)
returns public.scores
language plpgsql
security definer
set search_path = public
as $$
declare
  v_wave integer := greatest(coalesce(p_wave, 0), 0);
  v_dur  integer := greatest(coalesce(p_duration, 0), 0);
  v_row  public.scores;
begin
  if v_wave > 5000 then
    raise exception 'wave_out_of_range' using errcode = 'P0001';
  end if;
  if v_dur > 43200 then
    raise exception 'duration_out_of_range' using errcode = 'P0001';
  end if;
  if v_wave > (v_dur / 2) + 30 then
    raise exception 'wave_too_fast' using errcode = 'P0001';
  end if;

  insert into public.scores (username, best_wave, last_submit_at)
  values (p_username, v_wave, now())
  on conflict (username) do update
    set best_wave  = greatest(public.scores.best_wave, excluded.best_wave),
        updated_at = case
          when excluded.best_wave > public.scores.best_wave then now()
          else public.scores.updated_at
        end,
        last_submit_at = now()
    where public.scores.last_submit_at is null
       or public.scores.last_submit_at <= now() - interval '10 seconds'
  returning * into v_row;

  if not found then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;

  return v_row;
end $$;

revoke all on function public.submit_score(text, integer, integer) from anon, authenticated;
