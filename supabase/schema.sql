create table if not exists public.schedules (
  id uuid primary key default gen_random_uuid(),
  branch_name text not null default 'Tizayuca',
  week_start_date date not null,
  week_end_date date not null,
  original_filename text not null,
  storage_path text not null,
  uploaded_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (branch_name, week_start_date)
);

create table if not exists public.employees (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid unique references auth.users (id) on delete set null,
  full_name text not null,
  role text,
  created_at timestamptz not null default now()
);

create index if not exists employees_full_name_lower_idx
  on public.employees (lower(full_name));

create index if not exists employees_auth_user_id_idx
  on public.employees (auth_user_id);

create table if not exists public.coupons (
  id uuid primary key default gen_random_uuid(),
  coupon_group_id uuid not null default gen_random_uuid(),
  employee_id uuid not null references public.employees (id) on delete cascade,
  code text not null,
  title text not null,
  description text,
  conditions text,
  source text not null default 'Asignación interna',
  valid_from date not null default current_date,
  valid_until date not null,
  used_at timestamptz,
  image_path text,
  assigned_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (valid_until >= valid_from),
  unique (coupon_group_id, employee_id)
);

alter table public.coupons add column if not exists coupon_group_id uuid;
update public.coupons
set coupon_group_id = gen_random_uuid()
where coupon_group_id is null;
alter table public.coupons alter column coupon_group_id set default gen_random_uuid();
alter table public.coupons alter column coupon_group_id set not null;
alter table public.coupons drop constraint if exists coupons_code_key;
create unique index if not exists coupons_employee_code_unique
  on public.coupons (employee_id, code);
create unique index if not exists coupons_group_employee_unique
  on public.coupons (coupon_group_id, employee_id);

create index if not exists coupons_employee_id_idx
  on public.coupons (employee_id);

create index if not exists coupons_valid_until_idx
  on public.coupons (valid_until);

alter table public.coupons add column if not exists image_path text;

insert into storage.buckets (id, name, public)
values ('coupon-images', 'coupon-images', false)
on conflict (id) do nothing;

create table if not exists public.shifts (
  id uuid primary key default gen_random_uuid(),
  schedule_id uuid not null references public.schedules (id) on delete cascade,
  employee_id uuid not null references public.employees (id) on delete cascade,
  work_date date not null,
  start_time time,
  end_time time,
  is_day_off boolean not null default false,
  day_label text,
  unique (schedule_id, employee_id, work_date),
  check (is_day_off or (start_time is not null and end_time is not null))
);

alter table public.shifts add column if not exists day_label text;

create table if not exists public.user_profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  email text,
  full_name text,
  app_role text not null default 'employee' check (app_role in ('admin', 'manager', 'employee')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function public.sync_user_profile_from_auth()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_full_name text;
begin
  v_full_name := nullif(trim(coalesce(new.raw_user_meta_data ->> 'full_name', '')), '');
  insert into public.user_profiles (user_id, email, full_name, app_role)
  values (new.id, lower(new.email), v_full_name, 'employee')
  on conflict (user_id) do update
    set email = excluded.email,
        full_name = coalesce(excluded.full_name, public.user_profiles.full_name),
        updated_at = now();
  return new;
end;
$$;

drop trigger if exists on_auth_user_profile_sync on auth.users;
create trigger on_auth_user_profile_sync
  after insert or update of email, raw_user_meta_data on auth.users
  for each row
  execute function public.sync_user_profile_from_auth();

-- Backfill de cuentas existentes en auth.users
insert into public.user_profiles (user_id, email, full_name, app_role)
select
  u.id,
  lower(u.email),
  nullif(trim(coalesce(u.raw_user_meta_data ->> 'full_name', '')), ''),
  'employee'
from auth.users u
on conflict (user_id) do update
  set email = excluded.email,
      full_name = coalesce(excluded.full_name, public.user_profiles.full_name);

-- Helpers de roles y vínculo para políticas RLS (sin recursión)
create or replace function public.current_app_role()
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select up.app_role
  from public.user_profiles up
  where up.user_id = auth.uid()
  limit 1;
$$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(public.current_app_role() = 'admin', false);
$$;

create or replace function public.is_manager_or_admin()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(public.current_app_role() in ('admin', 'manager'), false);
$$;

create or replace function public.has_linked_employee()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.employees e
    where e.auth_user_id = auth.uid()
  );
$$;

create or replace function public.can_read_schedules()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.is_manager_or_admin() or public.has_linked_employee();
$$;

alter table public.schedules enable row level security;
alter table public.employees enable row level security;
alter table public.coupons enable row level security;
alter table public.shifts enable row level security;
alter table public.user_profiles enable row level security;

drop policy if exists "Authenticated users can view schedules" on public.schedules;
drop policy if exists "Authorized users can view schedules" on public.schedules;
create policy "Authorized users can view schedules"
  on public.schedules for select to authenticated
  using (public.can_read_schedules());

drop policy if exists "Authenticated users can view employees" on public.employees;
drop policy if exists "Authorized users can view employees" on public.employees;
create policy "Authorized users can view employees"
  on public.employees for select to authenticated
  using (public.can_read_schedules());

drop policy if exists "Users can view assigned coupons" on public.coupons;
create policy "Users can view assigned coupons"
  on public.coupons for select to authenticated
  using (
    public.is_manager_or_admin()
    or exists (
      select 1
      from public.employees e
      where e.id = coupons.employee_id
        and e.auth_user_id = auth.uid()
    )
  );

drop policy if exists "Authenticated users can view shifts" on public.shifts;
drop policy if exists "Authorized users can view shifts" on public.shifts;
create policy "Authorized users can view shifts"
  on public.shifts for select to authenticated
  using (public.can_read_schedules());

drop policy if exists "Users can view own profile or admins view all" on public.user_profiles;
create policy "Users can view own profile or admins view all"
  on public.user_profiles for select to authenticated
  using (user_id = auth.uid() or public.is_admin());

revoke all on public.schedules, public.employees, public.coupons, public.shifts, public.user_profiles from public, anon;
grant select on public.schedules, public.employees, public.coupons, public.shifts, public.user_profiles to authenticated;
grant select, insert, update, delete on public.schedules, public.employees, public.coupons, public.shifts, public.user_profiles to service_role;

revoke all on function public.current_app_role() from public, anon;
grant execute on function public.current_app_role() to authenticated, service_role;
revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated, service_role;
revoke all on function public.is_manager_or_admin() from public, anon;
grant execute on function public.is_manager_or_admin() to authenticated, service_role;
revoke all on function public.has_linked_employee() from public, anon;
grant execute on function public.has_linked_employee() to authenticated, service_role;
revoke all on function public.can_read_schedules() from public, anon;
grant execute on function public.can_read_schedules() to authenticated, service_role;

-- RPCs seguras para auto-vinculación de empleado
create or replace function public.list_unclaimed_employees()
returns table (id uuid, full_name text, role text)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión para consultar perfiles disponibles.';
  end if;

  return query
  select e.id, e.full_name, e.role
  from public.employees e
  where e.auth_user_id is null
  order by e.full_name;
end;
$$;

create or replace function public.claim_employee_profile(p_employee_id uuid)
returns table (id uuid, full_name text, role text, auth_user_id uuid)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_existing_id uuid;
begin
  if v_uid is null then
    raise exception 'Debes iniciar sesión para vincular tu perfil.';
  end if;

  select e.id into v_existing_id
  from public.employees e
  where e.auth_user_id = v_uid
  limit 1;

  if v_existing_id is not null then
    if v_existing_id = p_employee_id then
      return query
      select e.id, e.full_name, e.role, e.auth_user_id
      from public.employees e
      where e.id = v_existing_id;
      return;
    end if;
    raise exception 'Tu cuenta ya está vinculada a otro empleado. Solicita al administrador un cambio.';
  end if;

  insert into public.user_profiles (user_id, email, full_name, app_role)
  select u.id, lower(u.email), nullif(trim(coalesce(u.raw_user_meta_data ->> 'full_name', '')), ''), 'employee'
  from auth.users u
  where u.id = v_uid
  on conflict (user_id) do nothing;

  update public.employees e
  set auth_user_id = v_uid
  where e.id = p_employee_id
    and e.auth_user_id is null
  returning e.id, e.full_name, e.role, e.auth_user_id
  into id, full_name, role, auth_user_id;

  if id is null then
    raise exception 'Este perfil de empleado no existe o ya fue vinculado a otra cuenta.';
  end if;

  return next;
end;
$$;

revoke all on function public.list_unclaimed_employees() from public, anon;
grant execute on function public.list_unclaimed_employees() to authenticated;

revoke all on function public.claim_employee_profile(uuid) from public, anon;
grant execute on function public.claim_employee_profile(uuid) to authenticated;

create or replace function public.publish_schedule(
  p_branch_name text,
  p_week_start_date date,
  p_week_end_date date,
  p_original_filename text,
  p_storage_path text,
  p_uploaded_by uuid,
  p_employees jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_schedule_id uuid;
  v_employee_id uuid;
  v_employee record;
  v_shift record;
begin
  if p_week_end_date < p_week_start_date then
    raise exception 'La fecha final debe ser posterior o igual a la inicial.';
  end if;
  if jsonb_typeof(p_employees) <> 'array' or jsonb_array_length(p_employees) = 0 then
    raise exception 'El horario no contiene trabajadores.';
  end if;

  insert into public.schedules (
    branch_name, week_start_date, week_end_date, original_filename, storage_path, uploaded_by
  )
  values (
    p_branch_name, p_week_start_date, p_week_end_date, p_original_filename, p_storage_path, p_uploaded_by
  )
  on conflict (branch_name, week_start_date) do update
    set week_end_date = excluded.week_end_date,
        original_filename = excluded.original_filename,
        storage_path = excluded.storage_path,
        uploaded_by = excluded.uploaded_by,
        created_at = now()
  returning id into v_schedule_id;

  delete from public.shifts where schedule_id = v_schedule_id;

  for v_employee in
    select full_name, role, shifts
    from jsonb_to_recordset(p_employees) as item(full_name text, role text, shifts jsonb)
  loop
    if v_employee.full_name is null or length(trim(v_employee.full_name)) = 0 then
      raise exception 'El horario contiene un trabajador sin nombre.';
    end if;

    select id into v_employee_id
    from public.employees
    where lower(full_name) = lower(trim(v_employee.full_name))
    order by created_at
    limit 1;

    if v_employee_id is null then
      insert into public.employees (full_name, role)
      values (trim(v_employee.full_name), v_employee.role)
      returning id into v_employee_id;
    elsif v_employee.role is not null then
      update public.employees
      set role = coalesce(role, v_employee.role)
      where id = v_employee_id;
    end if;

    for v_shift in
      select work_date, start_time, end_time, is_day_off, day_label
      from jsonb_to_recordset(v_employee.shifts)
        as item(work_date date, start_time time, end_time time, is_day_off boolean, day_label text)
    loop
      if v_shift.work_date < p_week_start_date or v_shift.work_date > p_week_end_date then
        raise exception 'Un turno está fuera del rango de la semana.';
      end if;
      if not v_shift.is_day_off and (v_shift.start_time is null or v_shift.end_time is null) then
        raise exception 'Un turno no contiene horas de inicio y fin.';
      end if;

      insert into public.shifts (
        schedule_id, employee_id, work_date, start_time, end_time, is_day_off, day_label
      )
      values (
        v_schedule_id, v_employee_id, v_shift.work_date, v_shift.start_time,
        v_shift.end_time, v_shift.is_day_off, v_shift.day_label
      );
    end loop;
  end loop;

  return v_schedule_id;
end;
$$;

revoke all on function public.publish_schedule(text, date, date, text, text, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.publish_schedule(text, date, date, text, text, uuid, jsonb) to service_role;

create table if not exists public.user_roles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null check (role in ('admin')),
  active boolean not null default true,
  granted_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, role)
);

create index if not exists user_roles_user_id_idx on public.user_roles (user_id);
create index if not exists user_roles_role_active_idx on public.user_roles (role, active);

alter table public.user_roles enable row level security;

drop policy if exists "Users can view their own roles" on public.user_roles;
create policy "Users can view their own roles"
  on public.user_roles for select to authenticated
  using (auth.uid() = user_id);

grant select on public.user_roles to authenticated;
grant select, insert, update, delete on public.user_roles to service_role;
