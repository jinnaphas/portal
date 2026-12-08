-- =========================================================================
--  Precise Portal — Supabase schema
--  หน้า (pages) → Block (blocks) → รายการ (items ใน jsonb)
--  สิทธิ์:  ทุกคนอ่านเนื้อหาสาธารณะได้ · เฉพาะ Admin (portal_admins) แก้ไขได้
--           หน้าที่ล็อกรหัส: เนื้อหา Block ส่งออกไปเฉพาะเมื่อรหัสถูก (unlock_page)
-- =========================================================================

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------- admins
create table if not exists public.portal_admins (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.portal_admins enable row level security;
-- ไม่มี policy: ไม่มีใครอ่าน/เขียนตารางนี้ผ่าน API ได้ ใช้ผ่าน is_admin() เท่านั้น

create or replace function public.is_admin()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (select 1 from public.portal_admins a where a.user_id = (select auth.uid()));
$$;

-- ---------------------------------------------------------------- helpers
create or replace function public.touch_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end $$;

-- ---------------------------------------------------------------- pages
create table if not exists public.pages (
  id           text primary key check (id ~ '^[a-z0-9][a-z0-9-]{0,63}$'),
  parent_id    text references public.pages(id) on delete cascade on update cascade,
  title        text not null check (length(title) between 1 and 200),
  subtitle     text,
  description  text,
  icon         text,
  color        text check (color in ('orange', 'green', 'blue')),
  keywords     text[] not null default '{}',
  sort_order   integer not null default 0,
  is_hidden    boolean not null default false,
  is_protected boolean not null default false,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  check (parent_id is null or parent_id <> id)
);
create index if not exists pages_parent_idx on public.pages(parent_id, sort_order);
drop trigger if exists pages_touch on public.pages;
create trigger pages_touch before update on public.pages for each row execute function public.touch_updated_at();

-- รหัสผ่านของหน้าที่ล็อก (เก็บเป็น bcrypt hash, ไม่มีใครอ่านผ่าน API ได้)
create table if not exists public.page_secrets (
  page_id       text primary key references public.pages(id) on delete cascade on update cascade,
  password_hash text not null,
  updated_at    timestamptz not null default now()
);
alter table public.page_secrets enable row level security;

-- หน้าที่ "ล็อก" หน้านี้อยู่ (ตัวเองหรือหน้าแม่ที่ใกล้ที่สุดที่ตั้งรหัสไว้) — null = ไม่ล็อก
create or replace function public.page_lock_root(p_page_id text)
returns text
language sql stable security definer
set search_path = ''
as $$
  with recursive up as (
    select p.id, p.parent_id, p.is_protected, 0 as depth from public.pages p where p.id = p_page_id
    union all
    select p.id, p.parent_id, p.is_protected, up.depth + 1
    from public.pages p join up on p.id = up.parent_id
    where up.depth < 32
  )
  select id from up where is_protected order by depth limit 1;
$$;

-- ---------------------------------------------------------------- blocks
create table if not exists public.blocks (
  id          uuid primary key default gen_random_uuid(),
  page_id     text not null references public.pages(id) on delete cascade on update cascade,
  template    text not null check (template in ('links', 'documents', 'gallery', 'cards', 'banner', 'text')),
  title       text,
  subtitle    text,
  body        text,
  items       jsonb not null default '[]'::jsonb check (jsonb_typeof(items) = 'array'),
  settings    jsonb not null default '{}'::jsonb check (jsonb_typeof(settings) = 'object'),
  sort_order  integer not null default 0,
  is_hidden   boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists blocks_page_idx on public.blocks(page_id, sort_order);
drop trigger if exists blocks_touch on public.blocks;
create trigger blocks_touch before update on public.blocks for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------- site settings (แถวเดียว)
create table if not exists public.site_settings (
  id         integer primary key default 1 check (id = 1),
  data       jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
drop trigger if exists settings_touch on public.site_settings;
create trigger settings_touch before update on public.site_settings for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------- RLS
alter table public.pages         enable row level security;
alter table public.blocks        enable row level security;
alter table public.site_settings enable row level security;

drop policy if exists pages_read on public.pages;
create policy pages_read on public.pages for select to anon, authenticated
  using (not is_hidden or (select public.is_admin()));
drop policy if exists pages_admin_insert on public.pages;
create policy pages_admin_insert on public.pages for insert to authenticated with check ((select public.is_admin()));
drop policy if exists pages_admin_update on public.pages;
create policy pages_admin_update on public.pages for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
drop policy if exists pages_admin_delete on public.pages;
create policy pages_admin_delete on public.pages for delete to authenticated using ((select public.is_admin()));

drop policy if exists blocks_read on public.blocks;
create policy blocks_read on public.blocks for select to anon, authenticated
  using (
    (select public.is_admin())
    or (not is_hidden and public.page_lock_root(page_id) is null)
  );
drop policy if exists blocks_admin_insert on public.blocks;
create policy blocks_admin_insert on public.blocks for insert to authenticated with check ((select public.is_admin()));
drop policy if exists blocks_admin_update on public.blocks;
create policy blocks_admin_update on public.blocks for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
drop policy if exists blocks_admin_delete on public.blocks;
create policy blocks_admin_delete on public.blocks for delete to authenticated using ((select public.is_admin()));

drop policy if exists settings_read on public.site_settings;
create policy settings_read on public.site_settings for select to anon, authenticated using (true);
drop policy if exists settings_admin_insert on public.site_settings;
create policy settings_admin_insert on public.site_settings for insert to authenticated with check ((select public.is_admin()));
drop policy if exists settings_admin_update on public.site_settings;
create policy settings_admin_update on public.site_settings for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

-- ---------------------------------------------------------------- RPC: เปิดหน้าที่ล็อก
create or replace function public.unlock_page(p_page_id text, p_password text)
returns setof public.blocks
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_lock text;
  v_hash text;
begin
  v_lock := public.page_lock_root(p_page_id);
  if v_lock is not null then
    select s.password_hash into v_hash from public.page_secrets s where s.page_id = v_lock;
    if v_hash is null or p_password is null or extensions.crypt(p_password, v_hash) <> v_hash then
      raise exception 'invalid_password' using errcode = '28P01';
    end if;
  end if;
  return query
    select b.* from public.blocks b
    join public.pages p on p.id = b.page_id
    where b.page_id = p_page_id and not b.is_hidden and not p.is_hidden
    order by b.sort_order, b.created_at;
end $$;

-- ---------------------------------------------------------------- RPC: Admin ตั้ง/ลบรหัสของหน้า
create or replace function public.admin_set_page_password(p_page_id text, p_password text)
returns void
language plpgsql volatile security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  if not exists (select 1 from public.pages where id = p_page_id) then
    raise exception 'page_not_found' using errcode = 'P0002';
  end if;
  if p_password is null or length(p_password) = 0 then
    delete from public.page_secrets where page_id = p_page_id;
    update public.pages set is_protected = false where id = p_page_id;
  else
    if length(p_password) < 4 then
      raise exception 'password_too_short' using errcode = '22023';
    end if;
    insert into public.page_secrets(page_id, password_hash)
      values (p_page_id, extensions.crypt(p_password, extensions.gen_salt('bf', 10)))
      on conflict (page_id) do update set password_hash = excluded.password_hash, updated_at = now();
    update public.pages set is_protected = true where id = p_page_id;
  end if;
end $$;

-- ---------------------------------------------------------------- function privileges
revoke all on function public.is_admin()                               from public;
revoke all on function public.page_lock_root(text)                     from public;
revoke all on function public.unlock_page(text, text)                  from public;
revoke all on function public.admin_set_page_password(text, text)      from public;
grant execute on function public.is_admin()                            to anon, authenticated;
grant execute on function public.page_lock_root(text)                  to anon, authenticated;
grant execute on function public.unlock_page(text, text)               to anon, authenticated;
grant execute on function public.admin_set_page_password(text, text)   to authenticated;
-- Supabase ให้สิทธิ์ anon กับฟังก์ชันใหม่โดยอัตโนมัติ: ถอนออกจากฟังก์ชันของ Admin
revoke execute on function public.admin_set_page_password(text, text)  from anon;

-- ---------------------------------------------------------------- Storage: ไฟล์ PDF / เอกสาร / รูป
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'portal-files', 'portal-files', true, 52428800,
  array[
    'application/pdf',
    'image/png', 'image/jpeg', 'image/gif', 'image/webp',
    'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-powerpoint', 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'text/plain', 'text/csv', 'application/zip'
  ]
)
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Bucket เป็น public: เปิดไฟล์ได้ด้วย URL ตรง แต่ไม่มีสิทธิ์ "ลิสต์" รายการไฟล์ (ไม่มี select policy สำหรับ anon)
-- ไฟล์ถูกตั้งชื่อด้วย UUID จึงเดา URL ไม่ได้ — ไฟล์ในหน้าที่ล็อกจะรู้ URL ได้เฉพาะคนที่ใส่รหัสถูก
drop policy if exists portal_files_admin_select on storage.objects;
create policy portal_files_admin_select on storage.objects for select to authenticated
  using (bucket_id = 'portal-files' and (select public.is_admin()));
drop policy if exists portal_files_admin_insert on storage.objects;
create policy portal_files_admin_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'portal-files' and (select public.is_admin()));
drop policy if exists portal_files_admin_update on storage.objects;
create policy portal_files_admin_update on storage.objects for update to authenticated
  using (bucket_id = 'portal-files' and (select public.is_admin()));
drop policy if exists portal_files_admin_delete on storage.objects;
create policy portal_files_admin_delete on storage.objects for delete to authenticated
  using (bucket_id = 'portal-files' and (select public.is_admin()));
