-- Complaints / feedback under the customer profile, and attachment storage.
set search_path = crm, public, extensions;

create table crm.customer_feedback (
  id          uuid primary key default gen_random_uuid(),
  customer_id uuid not null references crm.customers(id) on delete cascade,
  category_id uuid references crm.product_categories(id),
  kind        text not null check (kind in ('Complaint','Feedback','Compliment')),
  subject     text not null,
  details     text,
  severity    text not null default 'Medium' check (severity in ('Low','Medium','High','Critical')),
  status      text not null default 'Open' check (status in ('Open','In progress','Resolved')),
  owner_id    uuid not null references crm.users(id),
  is_sample   boolean not null default false,
  created_at  timestamptz not null default now(),
  resolved_at timestamptz,
  check (status <> 'Resolved' or resolved_at is not null)
);
create index on crm.customer_feedback(customer_id);
alter table crm.customer_feedback enable row level security;
create policy sel on crm.customer_feedback for select using (crm.customer_visible(customer_id));
create policy wr on crm.customer_feedback for all using (crm.customer_visible(customer_id)) with check (crm.customer_visible(customer_id));

-- File bytes (Supabase Storage in production; bytea here so the demo is self-contained)
create table crm.attachment_blobs (
  attachment_id uuid primary key references crm.attachments(id) on delete cascade,
  data          bytea not null
);
alter table crm.attachment_blobs enable row level security;
create policy sel on crm.attachment_blobs for select using (true);
create policy ins on crm.attachment_blobs for insert with check (exists (select 1 from crm.attachments a where a.id = attachment_id and a.uploaded_by = crm.uid()));
create policy del on crm.attachments for delete using (uploaded_by = crm.uid() or crm.has_perm('records.delete'));
alter table crm.attachments drop constraint if exists attachments_size_bytes_check;
alter table crm.attachments add constraint attachments_size_check check (size_bytes > 0 and size_bytes <= 5242880);
alter table crm.attachments add constraint attachments_type_check check (mime_type ~ '^(application/pdf|image/(png|jpeg|webp|gif)|application/vnd\.openxmlformats-officedocument\.(spreadsheetml\.sheet|wordprocessingml\.document)|text/csv|application/vnd\.ms-excel)$');

grant select, insert, update, delete on crm.customer_feedback, crm.attachment_blobs to crm_app;
