-- Draft photo bytes are private. GridWild's account-authenticated functions issue
-- signed, per-photo upload/download links; no anonymous object policies are added.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('gridwild-draft-photos', 'gridwild-draft-photos', false, 5242880,
        array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
allowed_mime_types = excluded.allowed_mime_types;
