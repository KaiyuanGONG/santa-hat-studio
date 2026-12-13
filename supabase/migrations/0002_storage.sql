-- Private bucket for avatars and hat images. Only the service role touches it, so no storage policies.
insert into storage.buckets (id, name, public) values ('santa', 'santa', false) on conflict (id) do nothing;
