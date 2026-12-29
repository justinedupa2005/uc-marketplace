-- A single read-only snapshot. No sessions, login data, ID documents, messages or free-text fields.
with owned as (
  select u.id, split_part(split_part(u.email,'@',1),'-',2) as label,
         p.role, p.verification_status, p.account_status
  from auth.users u join public.profiles p on p.id=u.id
  where u.deleted_at is null and u.raw_app_meta_data->>'staging_fixture'='uc-marketplace-staging-v1'
    and u.email in ('staging-admin@example.test','staging-pending@example.test','staging-seller@example.test',
                    'staging-buyer@example.test','staging-suspended@example.test')
), items as (
  select l.id,l.seller_id,l.title,l.price,l.condition,l.status,c.slug as category
  from public.listings l join owned s on s.id=l.seller_id and s.label='seller'
  join public.categories c on c.id=l.category_id
  where l.title in ('STAGING TEST calculator','STAGING TEST textbook')
    and l.description='Synthetic staging demonstration only. Not for sale. Image is a generated 1-pixel placeholder.'
), stars as (
  select f.user_id,f.listing_id from public.favorites f join items i on i.id=f.listing_id
  join owned b on b.id=f.user_id and b.label='buyer'
), bookings as (
  select r.id,r.buyer_id,r.listing_id,r.status from public.reservations r
  join items i on i.id=r.listing_id and i.seller_id=r.seller_id
  join owned b on b.id=r.buyer_id and b.label='buyer'
), covers as (
  select i.id as listing_id,o.name as path from items i
  join public.listing_images im on im.listing_id=i.id and im.is_cover
  join storage.objects o on o.name=im.storage_path and o.bucket_id='listing-images'
    and o.owner_id=i.seller_id::text and o.name=i.seller_id::text||'/'||i.id::text||'/'||i.id::text||'.png'
    and o.metadata->>'size'='91'
)
select (select json_agg(o) from owned o) as profiles,
       (select json_agg(i) from items i) as listings,
       (select json_agg(f) from stars f) as favorites,
       (select json_agg(r) from bookings r) as reservations,
       (select json_agg(c) from covers c) as covers;
