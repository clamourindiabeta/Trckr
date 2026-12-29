create function public.habits_due(p_date date)
returns setof public.habits
language sql stable set search_path = public as $$
  select h.* from public.habits h
  where h.user_id = auth.uid() and public.habit_due(h, p_date)
$$;
revoke execute on function public.habits_due(date) from public, anon;
grant execute on function public.habits_due(date) to authenticated;
