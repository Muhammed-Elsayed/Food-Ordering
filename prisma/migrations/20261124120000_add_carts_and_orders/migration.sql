-- CreateEnum
CREATE TYPE "order_status" AS ENUM ('placed', 'accepted', 'preparing', 'out_for_delivery', 'delivered', 'cancelled', 'rejected');

-- CreateEnum
CREATE TYPE "payment_method" AS ENUM ('cash');

-- CreateTable
CREATE TABLE "cart_item_options" (
    "cart_item_id" UUID NOT NULL,
    "menu_option_id" UUID NOT NULL,

    CONSTRAINT "cart_item_options_pkey" PRIMARY KEY ("cart_item_id","menu_option_id")
);

-- CreateTable
CREATE TABLE "cart_items" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "cart_id" UUID NOT NULL,
    "restaurant_id" UUID NOT NULL,
    "menu_item_id" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,
    "note" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cart_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "carts" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "restaurant_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "carts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_item_options" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "order_item_id" UUID NOT NULL,
    "menu_option_id" UUID,
    "position" INTEGER NOT NULL,
    "group_name" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "extra_price" INTEGER NOT NULL,

    CONSTRAINT "order_item_options_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_items" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "order_id" UUID NOT NULL,
    "menu_item_id" UUID,
    "position" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "item_price" INTEGER NOT NULL,
    "unit_price" INTEGER NOT NULL,
    "quantity" INTEGER NOT NULL,
    "line_total" INTEGER NOT NULL,
    "note" TEXT,

    CONSTRAINT "order_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "orders" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "number" SERIAL NOT NULL,
    "user_id" UUID NOT NULL,
    "restaurant_id" UUID NOT NULL,
    "status" "order_status" NOT NULL DEFAULT 'placed',
    "payment_method" "payment_method" NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "subtotal" INTEGER NOT NULL,
    "delivery_fee" INTEGER NOT NULL,
    "total" INTEGER NOT NULL,
    "phone" TEXT NOT NULL,
    "area" TEXT NOT NULL,
    "street" TEXT NOT NULL,
    "building" TEXT NOT NULL,
    "floor" TEXT,
    "apartment" TEXT,
    "landmark" TEXT,
    "address_notes" TEXT,
    "latitude" DOUBLE PRECISION,
    "longitude" DOUBLE PRECISION,
    "note" TEXT,
    "placed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cancelled_at" TIMESTAMPTZ(6),
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "orders_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "cart_item_options_menu_option_id_idx" ON "cart_item_options"("menu_option_id");

-- CreateIndex
CREATE INDEX "cart_items_cart_id_idx" ON "cart_items"("cart_id");

-- CreateIndex
CREATE INDEX "cart_items_menu_item_id_idx" ON "cart_items"("menu_item_id");

-- CreateIndex
CREATE UNIQUE INDEX "carts_user_id_key" ON "carts"("user_id");

-- CreateIndex
CREATE INDEX "carts_restaurant_id_idx" ON "carts"("restaurant_id");

-- CreateIndex
CREATE UNIQUE INDEX "carts_id_restaurant_id_key" ON "carts"("id", "restaurant_id");

-- CreateIndex
CREATE INDEX "order_item_options_order_item_id_idx" ON "order_item_options"("order_item_id");

-- CreateIndex
CREATE INDEX "order_item_options_menu_option_id_idx" ON "order_item_options"("menu_option_id");

-- CreateIndex
CREATE INDEX "order_items_order_id_idx" ON "order_items"("order_id");

-- CreateIndex
CREATE INDEX "order_items_menu_item_id_idx" ON "order_items"("menu_item_id");

-- CreateIndex
CREATE UNIQUE INDEX "orders_number_key" ON "orders"("number");

-- CreateIndex
CREATE INDEX "orders_user_id_placed_at_idx" ON "orders"("user_id", "placed_at");

-- CreateIndex
CREATE INDEX "orders_restaurant_id_placed_at_idx" ON "orders"("restaurant_id", "placed_at");

-- AddForeignKey
ALTER TABLE "cart_item_options" ADD CONSTRAINT "cart_item_options_cart_item_id_fkey" FOREIGN KEY ("cart_item_id") REFERENCES "cart_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cart_item_options" ADD CONSTRAINT "cart_item_options_menu_option_id_fkey" FOREIGN KEY ("menu_option_id") REFERENCES "menu_options"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cart_items" ADD CONSTRAINT "cart_items_cart_id_restaurant_id_fkey" FOREIGN KEY ("cart_id", "restaurant_id") REFERENCES "carts"("id", "restaurant_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cart_items" ADD CONSTRAINT "cart_items_menu_item_id_restaurant_id_fkey" FOREIGN KEY ("menu_item_id", "restaurant_id") REFERENCES "menu_items"("id", "restaurant_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "carts" ADD CONSTRAINT "carts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "carts" ADD CONSTRAINT "carts_restaurant_id_fkey" FOREIGN KEY ("restaurant_id") REFERENCES "restaurants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_item_options" ADD CONSTRAINT "order_item_options_order_item_id_fkey" FOREIGN KEY ("order_item_id") REFERENCES "order_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_item_options" ADD CONSTRAINT "order_item_options_menu_option_id_fkey" FOREIGN KEY ("menu_option_id") REFERENCES "menu_options"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_menu_item_id_fkey" FOREIGN KEY ("menu_item_id") REFERENCES "menu_items"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_restaurant_id_fkey" FOREIGN KEY ("restaurant_id") REFERENCES "restaurants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;




-- Order numbers are shown to people (#1001), so they start at four digits.
ALTER SEQUENCE "orders_number_seq" RESTART WITH 1001;

-- Same limits as the API: 1 to 20 of an item, notes of at most 200 characters and never blank.
ALTER TABLE "cart_items" ADD CONSTRAINT "cart_items_quantity_check"
    CHECK ("quantity" BETWEEN 1 AND 20);

ALTER TABLE "cart_items" ADD CONSTRAINT "cart_items_note_check"
    CHECK ("note" IS NULL OR (btrim("note") <> '' AND char_length("note") <= 200));

-- Money is never negative, and the total is what the customer was charged: subtotal + delivery.
ALTER TABLE "orders" ADD CONSTRAINT "orders_amounts_check"
    CHECK ("subtotal" >= 0 AND "delivery_fee" >= 0 AND "total" = "subtotal" + "delivery_fee");

ALTER TABLE "orders" ADD CONSTRAINT "orders_currency_format_check"
    CHECK ("currency" ~ '^[A-Z]{3}$');

ALTER TABLE "orders" ADD CONSTRAINT "orders_phone_format_check"
    CHECK ("phone" ~ '^\+[1-9][0-9]{7,14}$');

ALTER TABLE "orders" ADD CONSTRAINT "orders_address_not_blank_check"
    CHECK (btrim("area") <> '' AND btrim("street") <> '' AND btrim("building") <> '');

-- Coordinates come together or not at all. The IS NOT NULL tests matter: a CHECK that
-- evaluates to NULL passes, so a range test alone would accept a latitude without a longitude.
ALTER TABLE "orders" ADD CONSTRAINT "orders_coordinates_check"
    CHECK (("latitude" IS NULL AND "longitude" IS NULL) OR
           ("latitude" IS NOT NULL AND "longitude" IS NOT NULL AND
            "latitude" BETWEEN -90 AND 90 AND "longitude" BETWEEN -180 AND 180));

ALTER TABLE "orders" ADD CONSTRAINT "orders_note_check"
    CHECK ("note" IS NULL OR (btrim("note") <> '' AND char_length("note") <= 200));

-- cancelled_at is set exactly when the order is cancelled.
ALTER TABLE "orders" ADD CONSTRAINT "orders_cancelled_at_check"
    CHECK (("status" = 'cancelled') = ("cancelled_at" IS NOT NULL));

ALTER TABLE "order_items" ADD CONSTRAINT "order_items_name_not_blank_check"
    CHECK (btrim("name") <> '');

ALTER TABLE "order_items" ADD CONSTRAINT "order_items_amounts_check"
    CHECK ("position" >= 0 AND "quantity" >= 1 AND "item_price" >= 0 AND "unit_price" >= "item_price"
           AND "line_total" = "unit_price" * "quantity");

ALTER TABLE "order_items" ADD CONSTRAINT "order_items_note_check"
    CHECK ("note" IS NULL OR (btrim("note") <> '' AND char_length("note") <= 200));

ALTER TABLE "order_item_options" ADD CONSTRAINT "order_item_options_check"
    CHECK ("position" >= 0 AND "extra_price" >= 0 AND btrim("group_name") <> '' AND btrim("name") <> '');
