-- Sugar Crumbles: full database structure (Supabase project srzyparhlmhqwbdwzeyq)
--
-- Snapshot of the live database taken 2026-12-14. Structure only: tables,
-- constraints, indexes, functions, triggers, row level security policies and
-- grants for the "public" schema. No customer data, no PIN hashes, no keys.
--
-- Use: to rebuild the database on a fresh Supabase project, run this whole
-- file once in the SQL editor. It is a backup and reference, not a migration:
-- running it on the live database fails, because the tables already exist.
-- When you change the live database, update this file in the same PR.
--
-- Both apps use this database:
--   - Sweet-Sip (menu): reads settings + active menu tables, calls place_order.
--   - SugarCrumbles_LoyaltyCard: card page calls get_card / create_card;
--     staff and admin pages call everything else through the server API with
--     the secret key (service_role).

-- ---------------------------------------------------------------------------
-- Extensions (Supabase puts them in the "extensions" schema)
-- ---------------------------------------------------------------------------

create extension if not exists pgcrypto with schema extensions;   -- crypt() for PINs
create extension if not exists "uuid-ossp" with schema extensions;


-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

-- One row only (id = 1): business name, colours, prices, on/off switches.
-- Readable by anyone (the menu and card pages show it).
create table public.settings (
  id smallint default 1 not null,
  business_name text default 'My business'::text not null,
  business_name_ar text,
  business_type text,
  logo_url text,
  cover_url text,
  color_main text,
  color_accent text,
  color_stamp text,
  color_page text,
  color_soft text,
  whatsapp text,
  languages text[] default ARRAY['en'::text, 'ar'::text] not null,
  domain text,
  currency text default 'LBP'::text not null,
  second_currency text default 'USD'::text,
  exchange_rate numeric(14,4) default 0 not null,
  delivery_fee numeric(14,2) default 0 not null,
  timezone text default 'Asia/Beirut'::text not null,
  menu_on boolean default true not null,
  loyalty_on boolean default true not null,
  orders_on boolean default true not null,
  stamps_goal integer default 10 not null,
  reward_text text,
  reward_text_ar text,
  updated_at timestamp with time zone default now() not null,
  menu_url text,
  card_url text,
  constraint settings_pkey PRIMARY KEY (id),
  constraint settings_delivery_fee_check CHECK ((delivery_fee >= (0)::numeric)),
  constraint settings_exchange_rate_check CHECK ((exchange_rate >= (0)::numeric)),
  constraint settings_id_check CHECK ((id = 1)),
  constraint settings_stamps_goal_check CHECK (((stamps_goal >= 1) AND (stamps_goal <= 100)))
);

-- One row only (id = 1): staff and owner PIN hashes. Server only.
create table public.settings_private (
  id smallint default 1 not null,
  staff_pin_hash text,
  owner_pin_hash text,
  updated_at timestamp with time zone default now() not null,
  constraint settings_private_pkey PRIMARY KEY (id),
  constraint settings_private_id_check CHECK ((id = 1))
);

-- Loyalty cards, one per phone number.
create table public.customers (
  id bigint generated always as identity,
  name text not null,
  phone text not null,
  stamps integer default 0 not null,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  constraint customers_pkey PRIMARY KEY (id),
  constraint customers_phone_key UNIQUE (phone),
  constraint customers_name_check CHECK (((length(TRIM(BOTH FROM name)) >= 1) AND (length(TRIM(BOTH FROM name)) <= 80))),
  constraint customers_phone_check CHECK ((phone ~ '^[0-9]{7,15}$'::text)),
  constraint customers_stamps_check CHECK ((stamps >= 0))
);

-- History of every stamp added, removed or reset.
create table public.stamp_events (
  id bigint generated always as identity,
  customer_id bigint not null,
  order_id bigint,
  change text not null,
  amount integer not null,
  stamps_after integer not null,
  source text not null,
  created_at timestamp with time zone default now() not null,
  constraint stamp_events_pkey PRIMARY KEY (id),
  constraint stamp_events_change_check CHECK ((change = ANY (ARRAY['add'::text, 'remove'::text, 'reset'::text]))),
  constraint stamp_events_source_check CHECK ((source = ANY (ARRAY['staff'::text, 'order'::text, 'owner'::text])))
);

-- Menu
create table public.categories (
  id bigint generated always as identity,
  name text not null,
  name_ar text,
  sort_order integer default 0 not null,
  active boolean default true not null,
  created_at timestamp with time zone default now() not null,
  constraint categories_pkey PRIMARY KEY (id)
);

create table public.products (
  id bigint generated always as identity,
  category_id bigint,
  name text not null,
  name_ar text,
  description text,
  description_ar text,
  price numeric(14,2) default 0 not null,
  image_url text,
  active boolean default true not null,
  sort_order integer default 0 not null,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  constraint products_pkey PRIMARY KEY (id),
  constraint products_price_check CHECK ((price >= (0)::numeric))
);

create table public.product_flavors (
  id bigint generated always as identity,
  product_id bigint not null,
  name text not null,
  name_ar text,
  price numeric(14,2) default 0 not null,
  active boolean default true not null,
  sort_order integer default 0 not null,
  created_at timestamp with time zone default now() not null,
  constraint product_flavors_pkey PRIMARY KEY (id),
  constraint product_flavors_price_check CHECK ((price >= (0)::numeric))
);

create table public.product_toppings (
  id bigint generated always as identity,
  product_id bigint not null,
  name text not null,
  name_ar text,
  price numeric(14,2) default 0 not null,
  active boolean default true not null,
  sort_order integer default 0 not null,
  created_at timestamp with time zone default now() not null,
  constraint product_toppings_pkey PRIMARY KEY (id),
  constraint product_toppings_price_check CHECK ((price >= (0)::numeric))
);

-- Online orders. Item names and prices are copied in, so old orders stay
-- correct after the menu changes.
create table public.orders (
  id bigint generated always as identity,
  customer_id bigint,
  name text not null,
  phone text not null,
  status text default 'pending'::text not null,
  subtotal numeric(14,2) default 0 not null,
  delivery_fee numeric(14,2) default 0 not null,
  total numeric(14,2) default 0 not null,
  currency text not null,
  exchange_rate numeric(14,4) default 0 not null,
  stamp_given boolean default false not null,
  created_at timestamp with time zone default now() not null,
  decided_at timestamp with time zone,
  constraint orders_pkey PRIMARY KEY (id),
  constraint orders_phone_check CHECK ((phone ~ '^[0-9]{7,15}$'::text)),
  constraint orders_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text])))
);

create table public.order_items (
  id bigint generated always as identity,
  order_id bigint not null,
  product_id bigint,
  product_name text not null,
  product_name_ar text,
  item_price numeric(14,2) default 0 not null,
  flavor_id bigint,
  flavor_name text,
  flavor_name_ar text,
  flavor_price numeric(14,2) default 0 not null,
  toppings jsonb default '[]'::jsonb not null,
  toppings_price numeric(14,2) default 0 not null,
  quantity integer default 1 not null,
  unit_price numeric(14,2) not null,
  line_total numeric(14,2) not null,
  constraint order_items_pkey PRIMARY KEY (id),
  constraint order_items_quantity_check CHECK (((quantity >= 1) AND (quantity <= 50)))
);


-- ---------------------------------------------------------------------------
-- Foreign keys
-- ---------------------------------------------------------------------------

alter table public.settings_private add constraint settings_private_id_fkey FOREIGN KEY (id) REFERENCES public.settings(id) ON DELETE CASCADE;

alter table public.stamp_events add constraint stamp_events_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES public.customers(id) ON DELETE CASCADE;
alter table public.stamp_events add constraint stamp_events_order_id_fkey FOREIGN KEY (order_id) REFERENCES public.orders(id) ON DELETE SET NULL;

alter table public.products add constraint products_category_id_fkey FOREIGN KEY (category_id) REFERENCES public.categories(id) ON DELETE SET NULL;
alter table public.product_flavors add constraint product_flavors_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.products(id) ON DELETE CASCADE;
alter table public.product_toppings add constraint product_toppings_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.products(id) ON DELETE CASCADE;

alter table public.orders add constraint orders_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES public.customers(id) ON DELETE SET NULL;

alter table public.order_items add constraint order_items_flavor_id_fkey FOREIGN KEY (flavor_id) REFERENCES public.product_flavors(id) ON DELETE SET NULL;
alter table public.order_items add constraint order_items_order_id_fkey FOREIGN KEY (order_id) REFERENCES public.orders(id) ON DELETE CASCADE;
alter table public.order_items add constraint order_items_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.products(id) ON DELETE SET NULL;


-- ---------------------------------------------------------------------------
-- Indexes
-- ---------------------------------------------------------------------------

CREATE INDEX customers_created_at_idx ON public.customers USING btree (created_at);
CREATE INDEX stamp_events_customer_idx ON public.stamp_events USING btree (customer_id, created_at DESC);
CREATE INDEX products_category_idx ON public.products USING btree (category_id);
CREATE INDEX product_flavors_product_idx ON public.product_flavors USING btree (product_id);
CREATE INDEX product_toppings_product_idx ON public.product_toppings USING btree (product_id);
CREATE INDEX orders_created_idx ON public.orders USING btree (created_at);
CREATE INDEX orders_phone_idx ON public.orders USING btree (phone);
CREATE INDEX orders_status_created_idx ON public.orders USING btree (status, created_at DESC);
CREATE INDEX order_items_order_idx ON public.order_items USING btree (order_id);
CREATE INDEX order_items_product_idx ON public.order_items USING btree (product_id);


-- ---------------------------------------------------------------------------
-- The single settings rows (defaults only; fill in from the admin page)
-- ---------------------------------------------------------------------------

insert into public.settings (id) values (1);
insert into public.settings_private (id) values (1);


-- ---------------------------------------------------------------------------
-- Helper and trigger functions
-- ---------------------------------------------------------------------------

-- Keeps digits only, so "+961 3-123 456" and "9613123456" match.
CREATE OR REPLACE FUNCTION public.clean_phone(p text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$ select regexp_replace(coalesce(p, ''), '[^0-9]', '', 'g') $function$
;

CREATE OR REPLACE FUNCTION public.tg_clean_phone()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  new.phone := public.clean_phone(new.phone);
  return new;
end $function$
;

CREATE OR REPLACE FUNCTION public.tg_touch_updated_at()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  new.updated_at := now();
  return new;
end $function$
;

CREATE TRIGGER clean_phone BEFORE INSERT OR UPDATE OF phone ON public.customers FOR EACH ROW EXECUTE FUNCTION public.tg_clean_phone();
CREATE TRIGGER clean_phone BEFORE INSERT OR UPDATE OF phone ON public.orders FOR EACH ROW EXECUTE FUNCTION public.tg_clean_phone();
CREATE TRIGGER touch_updated_at BEFORE UPDATE ON public.settings FOR EACH ROW EXECUTE FUNCTION public.tg_touch_updated_at();
CREATE TRIGGER touch_updated_at BEFORE UPDATE ON public.customers FOR EACH ROW EXECUTE FUNCTION public.tg_touch_updated_at();
CREATE TRIGGER touch_updated_at BEFORE UPDATE ON public.products FOR EACH ROW EXECUTE FUNCTION public.tg_touch_updated_at();


-- ---------------------------------------------------------------------------
-- PINs (server only)
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.check_pin(p_kind text, p_pin text)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_hash text;
begin
  select case p_kind when 'staff' then staff_pin_hash
                     when 'owner' then owner_pin_hash end
    into v_hash
  from public.settings_private where id = 1;
  if v_hash is null or p_pin is null then
    return false;
  end if;
  return extensions.crypt(p_pin, v_hash) = v_hash;
end $function$
;

CREATE OR REPLACE FUNCTION public.set_pin(p_kind text, p_pin text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_hash text;
begin
  if p_kind not in ('staff','owner') then
    raise exception 'PIN kind must be staff or owner';
  end if;
  if p_pin is null or p_pin !~ '^[0-9]{4,12}$' then
    raise exception 'PIN must be 4 to 12 digits';
  end if;
  v_hash := extensions.crypt(p_pin, extensions.gen_salt('bf'));
  if p_kind = 'staff' then
    update public.settings_private set staff_pin_hash = v_hash, updated_at = now() where id = 1;
  else
    update public.settings_private set owner_pin_hash = v_hash, updated_at = now() where id = 1;
  end if;
end $function$
;


-- ---------------------------------------------------------------------------
-- Loyalty cards
-- ---------------------------------------------------------------------------

-- Public: the card page looks a card up by phone.
CREATE OR REPLACE FUNCTION public.get_card(p_phone text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object(
           'name', c.name,
           'phone', c.phone,
           'stamps', c.stamps,
           'goal', s.stamps_goal,
           'reward', s.reward_text,
           'reward_ar', s.reward_text_ar)
  from public.customers c
  cross join public.settings s
  where c.phone = public.clean_phone(p_phone)
    and s.loyalty_on
$function$
;

-- Public: the card page makes a new card.
CREATE OR REPLACE FUNCTION public.create_card(p_name text, p_phone text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_phone text := public.clean_phone(p_phone);
  v_name  text := trim(coalesce(p_name, ''));
begin
  if not (select loyalty_on from public.settings where id = 1) then
    raise exception 'Loyalty card is turned off';
  end if;
  if length(v_name) < 1 or length(v_name) > 80 then
    raise exception 'Enter your name';
  end if;
  if v_phone !~ '^[0-9]{7,15}$' then
    raise exception 'Enter a valid phone number';
  end if;

  insert into public.customers (name, phone)
  values (v_name, v_phone)
  on conflict (phone) do nothing;

  return public.get_card(v_phone);
end $function$
;

-- Internal: adds or removes stamps (kept between 0 and the goal) and logs it.
CREATE OR REPLACE FUNCTION public._apply_stamp(p_customer_id bigint, p_delta integer, p_source text, p_order_id bigint DEFAULT NULL::bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_goal   int := (select stamps_goal from public.settings where id = 1);
  v_before int;
  v_after  int;
begin
  select stamps into v_before from public.customers where id = p_customer_id for update;
  if not found then
    raise exception 'Card not found';
  end if;
  v_after := greatest(0, least(v_goal, v_before + p_delta));
  if v_after <> v_before then
    update public.customers set stamps = v_after where id = p_customer_id;
    insert into public.stamp_events (customer_id, order_id, change, amount, stamps_after, source)
    values (p_customer_id, p_order_id,
            case when p_delta > 0 then 'add' else 'remove' end,
            v_after - v_before, v_after, p_source);
  end if;
  return jsonb_build_object('stamps', v_after, 'goal', v_goal, 'changed', v_after <> v_before);
end $function$
;

-- Server only: staff page +1 / -1 stamp.
CREATE OR REPLACE FUNCTION public.change_stamps(p_phone text, p_delta integer, p_source text DEFAULT 'staff'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_cid bigint;
begin
  if p_source not in ('staff','owner') then raise exception 'Bad source'; end if;
  if p_delta not in (1, -1) then raise exception 'Change must be 1 or -1'; end if;
  select id into v_cid from public.customers where phone = public.clean_phone(p_phone);
  if v_cid is null then raise exception 'No card for this number'; end if;
  return public._apply_stamp(v_cid, p_delta, p_source);
end $function$
;

-- Server only: owner resets a card to 0 stamps.
CREATE OR REPLACE FUNCTION public.reset_card(p_customer_id bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_before int;
begin
  select stamps into v_before from public.customers where id = p_customer_id for update;
  if not found then raise exception 'Card not found'; end if;
  update public.customers set stamps = 0 where id = p_customer_id;
  insert into public.stamp_events (customer_id, change, amount, stamps_after, source)
  values (p_customer_id, 'reset', -v_before, 0, 'owner');
end $function$
;


-- ---------------------------------------------------------------------------
-- Menu (server only; see also db/2026-12-10-save-product.sql)
-- ---------------------------------------------------------------------------

-- Create or update a product together with its flavors and toppings,
-- all at once (if anything fails, nothing is saved). Returns the product id.
CREATE OR REPLACE FUNCTION public.save_product(p jsonb)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
end $function$
;


-- ---------------------------------------------------------------------------
-- Orders
-- ---------------------------------------------------------------------------

-- Public: the menu's checkout. Prices are always read from the database,
-- never trusted from the browser.
CREATE OR REPLACE FUNCTION public.place_order(p_name text, p_phone text, p_items jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  s          public.settings;
  v_phone    text := public.clean_phone(p_phone);
  v_name     text := trim(coalesce(p_name, ''));
  v_order_id bigint;
  v_sub      numeric(14,2) := 0;
  v_fee      numeric(14,2) := 0;
  it         jsonb;
  p          public.products;
  f          public.product_flavors;
  v_qty      int;
  v_tops     jsonb;
  v_tops_sum numeric(14,2);
  v_tcount   int;
  v_unit     numeric(14,2);
  v_tid      jsonb;
begin
  select * into s from public.settings where id = 1;
  if not s.orders_on then
    raise exception 'Online orders are turned off';
  end if;
  if length(v_name) < 1 or length(v_name) > 80 then
    raise exception 'Enter your name';
  end if;
  if v_phone !~ '^[0-9]{7,15}$' then
    raise exception 'Enter a valid phone number';
  end if;
  if jsonb_typeof(p_items) is distinct from 'array'
     or jsonb_array_length(p_items) = 0
     or jsonb_array_length(p_items) > 50 then
    raise exception 'The cart is empty or too large';
  end if;

  -- delivery fee is in the same currency as the prices
  v_fee := s.delivery_fee;

  -- Checkout makes the loyalty card when this phone has none yet (an existing
  -- card keeps its name). Made before the order, so this order counts for a
  -- stamp once the owner approves it.
  if s.loyalty_on then
    insert into public.customers (name, phone)
    values (v_name, v_phone)
    on conflict (phone) do nothing;
  end if;

  insert into public.orders (customer_id, name, phone, currency, exchange_rate)
  values ((select id from public.customers where phone = v_phone),
          v_name, v_phone, s.currency, s.exchange_rate)
  returning id into v_order_id;

  for it in select * from jsonb_array_elements(p_items) loop
    v_qty := coalesce((it->>'quantity')::int, 1);
    if v_qty < 1 or v_qty > 50 then
      raise exception 'Bad quantity';
    end if;

    select * into p from public.products
    where id = (it->>'product_id')::bigint and active;
    if not found then
      raise exception 'A product in the cart is no longer available';
    end if;

    -- flavor: required when the product has active flavors
    f := null;
    if it->>'flavor_id' is not null then
      select * into f from public.product_flavors
      where id = (it->>'flavor_id')::bigint and product_id = p.id and active;
      if not found then
        raise exception 'A flavor in the cart is no longer available';
      end if;
    elsif exists (select 1 from public.product_flavors
                  where product_id = p.id and active) then
      raise exception 'Choose a flavor for %', p.name;
    end if;

    -- toppings: optional, each must belong to this product
    v_tops := '[]'::jsonb;
    v_tops_sum := 0;
    if jsonb_typeof(it->'topping_ids') = 'array' then
      for v_tid in select * from jsonb_array_elements(it->'topping_ids') loop
        select count(*) into v_tcount from public.product_toppings
        where id = (v_tid #>> '{}')::bigint and product_id = p.id and active;
        if v_tcount = 0 then
          raise exception 'A topping in the cart is no longer available';
        end if;
      end loop;
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', t.id, 'name', t.name, 'name_ar', t.name_ar, 'price', t.price)
               order by t.sort_order, t.id), '[]'::jsonb),
             coalesce(sum(t.price), 0)
        into v_tops, v_tops_sum
      from public.product_toppings t
      where t.product_id = p.id and t.active
        and t.id in (select (x #>> '{}')::bigint
                     from jsonb_array_elements(it->'topping_ids') x);
    end if;

    v_unit := p.price + coalesce(f.price, 0) + v_tops_sum;

    insert into public.order_items (
      order_id, product_id, product_name, product_name_ar, item_price,
      flavor_id, flavor_name, flavor_name_ar, flavor_price,
      toppings, toppings_price, quantity, unit_price, line_total)
    values (
      v_order_id, p.id, p.name, p.name_ar, p.price,
      f.id, f.name, f.name_ar, coalesce(f.price, 0),
      v_tops, v_tops_sum, v_qty, v_unit, v_unit * v_qty);

    v_sub := v_sub + v_unit * v_qty;
  end loop;

  update public.orders
     set subtotal = v_sub, delivery_fee = v_fee, total = v_sub + v_fee
   where id = v_order_id;

  return jsonb_build_object('order_id', v_order_id, 'subtotal', v_sub,
                            'delivery_fee', v_fee, 'total', v_sub + v_fee,
                            'currency', s.currency);
end $function$
;

-- Server only: owner approves a pending order; gives the card one stamp.
CREATE OR REPLACE FUNCTION public.approve_order(p_order_id bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  o      public.orders;
  v_cid  bigint;
  v_res  jsonb := null;
begin
  select * into o from public.orders where id = p_order_id for update;
  if not found then raise exception 'Order not found'; end if;
  if o.status <> 'pending' then raise exception 'Order is already %', o.status; end if;

  v_cid := o.customer_id;
  if v_cid is not null then
    v_res := public._apply_stamp(v_cid, 1, 'order', o.id);
  end if;

  update public.orders
     set status = 'approved', decided_at = now(),
         stamp_given = coalesce((v_res->>'changed')::boolean, false)
   where id = o.id;

  return jsonb_build_object('order_id', o.id, 'has_card', v_cid is not null, 'card', v_res);
end $function$
;

-- Server only.
CREATE OR REPLACE FUNCTION public.reject_order(p_order_id bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  update public.orders set status = 'rejected', decided_at = now()
   where id = p_order_id and status = 'pending';
  if not found then raise exception 'Order not found or not pending'; end if;
end $function$
;

-- Server only: only rejected orders can be deleted.
CREATE OR REPLACE FUNCTION public.delete_order(p_order_id bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  delete from public.orders where id = p_order_id and status = 'rejected';
  if not found then raise exception 'Only rejected orders can be deleted'; end if;
end $function$
;


-- ---------------------------------------------------------------------------
-- Stats (server only; approved orders only, days in settings.timezone)
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.stats_sales(p_from date, p_to date, p_group text DEFAULT 'day'::text, p_product_id bigint DEFAULT NULL::bigint)
 RETURNS TABLE(period date, orders bigint, items bigint, sales numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with s as (select timezone from public.settings where id = 1),
  lines as (
    select o.id as order_id,
           (o.created_at at time zone s.timezone)::date as d,
           i.quantity, i.line_total, i.product_id
    from public.orders o
    join public.order_items i on i.order_id = o.id
    cross join s
    where o.status = 'approved'
      and (o.created_at at time zone s.timezone)::date between p_from and p_to
      and (p_product_id is null or i.product_id = p_product_id)
  )
  select date_trunc(case when p_group in ('week','month') then p_group else 'day' end, d)::date,
         count(distinct order_id),
         sum(quantity),
         sum(line_total)
  from lines
  group by 1
  order by 1
$function$
;

CREATE OR REPLACE FUNCTION public.stats_top_products(p_from date, p_to date, p_limit integer DEFAULT 10)
 RETURNS TABLE(product_id bigint, product_name text, quantity bigint, sales numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with s as (select timezone from public.settings where id = 1)
  select i.product_id, max(i.product_name), sum(i.quantity), sum(i.line_total)
  from public.orders o
  join public.order_items i on i.order_id = o.id
  cross join s
  where o.status = 'approved'
    and (o.created_at at time zone s.timezone)::date between p_from and p_to
  group by i.product_id
  order by sum(i.quantity) desc, sum(i.line_total) desc
  limit greatest(1, least(p_limit, 100))
$function$
;

CREATE OR REPLACE FUNCTION public.stats_new_customers(p_from date, p_to date, p_group text DEFAULT 'day'::text)
 RETURNS TABLE(period date, new_customers bigint)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with s as (select timezone from public.settings where id = 1)
  select date_trunc(case when p_group in ('week','month') then p_group else 'day' end,
                    (c.created_at at time zone s.timezone)::date)::date,
         count(*)
  from public.customers c
  cross join s
  where (c.created_at at time zone s.timezone)::date between p_from and p_to
  group by 1
  order by 1
$function$
;


-- ---------------------------------------------------------------------------
-- Safety net: any new table in "public" gets row level security switched on
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.rls_auto_enable()
 RETURNS event_trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE
  cmd record;
  tbl name;
BEGIN
  FOR cmd IN
    SELECT *
    FROM pg_event_trigger_ddl_commands()
    WHERE command_tag IN ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
      AND object_type IN ('table','partitioned table')
  LOOP
     IF cmd.schema_name IS NOT NULL AND cmd.schema_name IN ('public') AND cmd.schema_name NOT IN ('pg_catalog','information_schema') AND cmd.schema_name NOT LIKE 'pg_toast%' AND cmd.schema_name NOT LIKE 'pg_temp%' THEN
      BEGIN
        SELECT c.relname INTO tbl FROM pg_catalog.pg_class c WHERE c.oid = cmd.objid;
        EXECUTE format('alter table if exists %I.%I enable row level security', cmd.schema_name, tbl);
        RAISE LOG 'rls_auto_enable: enabled RLS on %', cmd.object_identity;
      EXCEPTION
        WHEN OTHERS THEN
          RAISE LOG 'rls_auto_enable: failed to enable RLS on %', cmd.object_identity;
      END;
     ELSE
        RAISE LOG 'rls_auto_enable: skip % (either system schema or not in enforced list: %.)', cmd.object_identity, cmd.schema_name;
     END IF;
  END LOOP;
END;
$function$
;

CREATE EVENT TRIGGER ensure_rls ON ddl_command_end
  WHEN TAG IN ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
  EXECUTE FUNCTION public.rls_auto_enable();


-- ---------------------------------------------------------------------------
-- Row level security
-- The public (anon) key may only read settings and the active menu.
-- Everything else goes through the functions above.
-- ---------------------------------------------------------------------------

alter table public.settings          enable row level security;
alter table public.settings_private  enable row level security;
alter table public.customers         enable row level security;
alter table public.stamp_events      enable row level security;
alter table public.categories        enable row level security;
alter table public.products          enable row level security;
alter table public.product_flavors   enable row level security;
alter table public.product_toppings  enable row level security;
alter table public.orders            enable row level security;
alter table public.order_items       enable row level security;

create policy "public reads settings" on public.settings
  as permissive for select to anon, authenticated
  using (true);

create policy "public reads active categories" on public.categories
  as permissive for select to anon, authenticated
  using (active);

create policy "public reads active products" on public.products
  as permissive for select to anon, authenticated
  using ((active AND ((category_id IS NULL) OR (EXISTS ( SELECT 1
   FROM public.categories c
  WHERE ((c.id = products.category_id) AND c.active))))));

create policy "public reads active flavors" on public.product_flavors
  as permissive for select to anon, authenticated
  using ((active AND (EXISTS ( SELECT 1
   FROM public.products p
  WHERE ((p.id = product_flavors.product_id) AND p.active)))));

create policy "public reads active toppings" on public.product_toppings
  as permissive for select to anon, authenticated
  using ((active AND (EXISTS ( SELECT 1
   FROM public.products p
  WHERE ((p.id = product_toppings.product_id) AND p.active)))));


-- ---------------------------------------------------------------------------
-- Grants
-- Supabase grants everything to anon/authenticated by default; take that
-- away, then give back only what the apps need.
-- ---------------------------------------------------------------------------

revoke all on all tables in schema public from anon, authenticated;
grant all on all tables in schema public to service_role;
grant select on public.settings, public.categories, public.products,
                public.product_flavors, public.product_toppings
  to anon, authenticated;

revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on all functions in schema public to service_role;
grant execute on function public.get_card(text)                to anon, authenticated;
grant execute on function public.create_card(text, text)       to anon, authenticated;
grant execute on function public.place_order(text, text, jsonb) to anon, authenticated;
