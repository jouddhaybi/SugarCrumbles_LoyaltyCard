-- Create or update a product together with its flavors and toppings,
-- all at once (if anything fails, nothing is saved). Server API only.
-- p: {id?, category_id, name, name_ar, description, description_ar, price,
--     image_url, active, flavors:[{id?, name, name_ar, price, active}], toppings:[...]}
-- The order of flavors/toppings in the lists becomes their sort order.
-- Flavors/toppings missing from the lists are removed. Returns the product id.
create or replace function public.save_product(p jsonb)
returns bigint language plpgsql security definer
set search_path = ''
as $$
declare
  v_id     bigint := nullif(p->>'id', '')::bigint;
  v_cat    bigint := nullif(p->>'category_id', '')::bigint;
  v_name   text   := nullif(btrim(p->>'name'), '');
  v_price  numeric := coalesce(nullif(p->>'price', '')::numeric, 0);
  v_kind   text;
  v_list   jsonb;
  v_item   jsonb;
  v_iid    bigint;
  v_keep   bigint[];
  v_pos    int;
begin
  if v_name is null then
    raise exception 'Product name (English) is required';
  end if;
  if v_price < 0 then
    raise exception 'Price can''t be negative';
  end if;
  if v_cat is null then
    raise exception 'Choose a category';
  end if;
  if not exists (select 1 from public.categories where id = v_cat) then
    raise exception 'That category no longer exists';
  end if;

  if v_id is null then
    insert into public.products (category_id, name, name_ar, description, description_ar,
                                 price, image_url, active, sort_order)
    values (v_cat, v_name, nullif(btrim(p->>'name_ar'), ''),
            nullif(btrim(p->>'description'), ''), nullif(btrim(p->>'description_ar'), ''),
            v_price, nullif(btrim(p->>'image_url'), ''),
            coalesce((p->>'active')::boolean, true),
            coalesce((select max(sort_order) + 1 from public.products
                      where category_id is not distinct from v_cat), 1))
    returning id into v_id;
  else
    update public.products set
      category_id    = v_cat,
      name           = v_name,
      name_ar        = nullif(btrim(p->>'name_ar'), ''),
      description    = nullif(btrim(p->>'description'), ''),
      description_ar = nullif(btrim(p->>'description_ar'), ''),
      price          = v_price,
      image_url      = nullif(btrim(p->>'image_url'), ''),
      active         = coalesce((p->>'active')::boolean, active),
      updated_at     = now()
    where id = v_id;
    if not found then
      raise exception 'That product no longer exists';
    end if;
  end if;

  foreach v_kind in array array['flavors', 'toppings'] loop
    v_list := coalesce(p->v_kind, '[]'::jsonb);
    if jsonb_typeof(v_list) <> 'array' then
      raise exception '% must be a list', v_kind;
    end if;
    v_keep := array[]::bigint[];
    v_pos := 0;
    for v_item in select value from jsonb_array_elements(v_list) loop
      v_pos := v_pos + 1;
      if nullif(btrim(v_item->>'name'), '') is null then
        raise exception 'Every % needs an English name', rtrim(v_kind, 's');
      end if;
      if coalesce(nullif(v_item->>'price', '')::numeric, 0) < 0 then
        raise exception '% prices can''t be negative', initcap(rtrim(v_kind, 's'));
      end if;
      v_iid := nullif(v_item->>'id', '')::bigint;
      if v_kind = 'flavors' then
        if v_iid is null then
          insert into public.product_flavors (product_id, name, name_ar, price, active, sort_order)
          values (v_id, btrim(v_item->>'name'), nullif(btrim(v_item->>'name_ar'), ''),
                  coalesce(nullif(v_item->>'price', '')::numeric, 0),
                  coalesce((v_item->>'active')::boolean, true), v_pos)
          returning id into v_iid;
        else
          update public.product_flavors set
            name = btrim(v_item->>'name'), name_ar = nullif(btrim(v_item->>'name_ar'), ''),
            price = coalesce(nullif(v_item->>'price', '')::numeric, 0),
            active = coalesce((v_item->>'active')::boolean, true), sort_order = v_pos
          where id = v_iid and product_id = v_id;
          if not found then raise exception 'A flavor does not belong to this product'; end if;
        end if;
      else
        if v_iid is null then
          insert into public.product_toppings (product_id, name, name_ar, price, active, sort_order)
          values (v_id, btrim(v_item->>'name'), nullif(btrim(v_item->>'name_ar'), ''),
                  coalesce(nullif(v_item->>'price', '')::numeric, 0),
                  coalesce((v_item->>'active')::boolean, true), v_pos)
          returning id into v_iid;
        else
          update public.product_toppings set
            name = btrim(v_item->>'name'), name_ar = nullif(btrim(v_item->>'name_ar'), ''),
            price = coalesce(nullif(v_item->>'price', '')::numeric, 0),
            active = coalesce((v_item->>'active')::boolean, true), sort_order = v_pos
          where id = v_iid and product_id = v_id;
          if not found then raise exception 'A topping does not belong to this product'; end if;
        end if;
      end if;
      v_keep := v_keep || v_iid;
    end loop;
    if v_kind = 'flavors' then
      delete from public.product_flavors where product_id = v_id and id <> all (v_keep);
    else
      delete from public.product_toppings where product_id = v_id and id <> all (v_keep);
    end if;
  end loop;

  return v_id;
end $$;

revoke execute on function public.save_product(jsonb) from public, anon, authenticated;
grant execute on function public.save_product(jsonb) to service_role;
