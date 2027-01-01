begin;

-- Pending students may only browse. Keep the verified predicate on all writes.
create function private.is_pending_reader()
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.profiles
    where id = (select auth.uid()) and role = 'student'
      and account_status = 'active' and verification_status = 'pending'
  );
$$;
revoke all on function private.is_pending_reader() from public, anon;
grant execute on function private.is_pending_reader() to authenticated;

alter policy "Marketplace category reads require authorized account" on public.categories
using (
  (select private.is_active_admin())
  or (is_active and ((select private.is_verified_active_student()) or (select private.is_pending_reader())))
);

-- The restrictive policies below set the maximum readable row set.
create policy "Pending students browse categories" on public.categories
for select to authenticated using (is_active and (select private.is_pending_reader()));
create policy "Pending students browse listings" on public.listings
for select to authenticated using ((select private.is_pending_reader()) and status in ('available', 'reserved') and private.is_marketplace_seller(seller_id));
create policy "Pending students browse images" on public.listing_images
for select to authenticated using ((select private.is_pending_reader()) and exists (select 1 from public.listings where id = listing_images.listing_id));

alter policy "Marketplace listing reads require authorized account"
on public.listings
using (
  ((select private.is_pending_reader()) and status in ('available', 'reserved') and private.is_marketplace_seller(seller_id))
  or
  (select private.is_active_admin())
  or (
    (select private.is_verified_active_student())
    and (
      seller_id = (select auth.uid())
      or (
        status in ('available', 'reserved')
        and private.is_marketplace_seller(seller_id)
      )
      or (
        status = 'sold'
        and (select private.can_read_favorited_sold_listing(listings.id))
      )
    )
  )
);

alter policy "Listing image reads require authorized account"
on public.listing_images
using (
  ((select private.is_pending_reader()) and exists (select 1 from public.listings where id = listing_images.listing_id))
  or
  (select private.is_active_admin())
  or (
    (select private.is_verified_active_student())
    and exists (
      select 1
      from public.listings
      where listings.id = listing_images.listing_id
        and (
          listings.seller_id = (select auth.uid())
          or (
            listings.status in ('available', 'reserved')
            and private.is_marketplace_seller(listings.seller_id)
          )
          or (
            listings.status = 'sold'
            and (select private.can_read_favorited_sold_listing(listings.id))
          )
        )
    )
  )
);

create or replace function private.can_read_listing_image_object(
  p_name text,
  p_owner_id text
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when (select private.is_active_admin()) then true
    when (select private.is_pending_reader()) then exists (
      select 1 from public.listing_images i
      join public.listings l on l.id = i.listing_id
      where i.storage_path = p_name and p_owner_id = l.seller_id::text
        and storage.foldername(p_name) = array[l.seller_id::text, l.id::text]
        and l.status in ('available', 'reserved')
        and private.is_marketplace_seller(l.seller_id)
    )
    when not (select private.is_verified_active_student()) then false
    else
      (
        p_owner_id = (select auth.uid()::text)
        and array_length(storage.foldername(p_name), 1) = 2
        and (storage.foldername(p_name))[1] = (select auth.uid()::text)
        and exists (
          select 1
          from public.listings as owned_listing
          where owned_listing.id::text = (storage.foldername(p_name))[2]
            and owned_listing.seller_id = (select auth.uid())
        )
      )
      or exists (
        select 1
        from public.listing_images as listing_image
        join public.listings as listing
          on listing.id = listing_image.listing_id
        where listing_image.storage_path = p_name
          and array_length(storage.foldername(p_name), 1) = 2
          and (storage.foldername(p_name))[1] = listing.seller_id::text
          and (storage.foldername(p_name))[2] = listing.id::text
          and p_owner_id = listing.seller_id::text
          and (
            (
              listing.status in ('available', 'reserved')
              and private.is_marketplace_seller(listing.seller_id)
            )
            or exists (
              select 1
              from public.conversations as conversation
              where conversation.listing_id = listing.id
                and (
                  conversation.buyer_id = (select auth.uid())
                  or conversation.seller_id = (select auth.uid())
                )
            )
            or exists (
              select 1
              from public.reservations as reservation
              where reservation.listing_id = listing.id
                and (
                  reservation.buyer_id = (select auth.uid())
                  or reservation.seller_id = (select auth.uid())
                )
            )
            or private.can_read_favorited_sold_listing(listing.id)
          )
      )
  end;
$$;

commit;
