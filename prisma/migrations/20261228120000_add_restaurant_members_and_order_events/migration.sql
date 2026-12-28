-- CreateEnum
CREATE TYPE "restaurant_role" AS ENUM ('owner', 'manager', 'staff');

-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "reject_reason" TEXT;

-- CreateTable
CREATE TABLE "order_events" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "order_id" UUID NOT NULL,
    "status" "order_status" NOT NULL,
    "changed_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "restaurant_members" (
    "user_id" UUID NOT NULL,
    "restaurant_id" UUID NOT NULL,
    "role" "restaurant_role" NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "restaurant_members_pkey" PRIMARY KEY ("user_id","restaurant_id")
);

-- CreateIndex
CREATE INDEX "order_events_changed_by_id_idx" ON "order_events"("changed_by_id");

-- CreateIndex
CREATE UNIQUE INDEX "order_events_order_id_status_key" ON "order_events"("order_id", "status");

-- CreateIndex
CREATE INDEX "restaurant_members_restaurant_id_idx" ON "restaurant_members"("restaurant_id");

-- CreateIndex
CREATE INDEX "orders_restaurant_id_status_placed_at_idx" ON "orders"("restaurant_id", "status", "placed_at");

-- AddForeignKey
ALTER TABLE "order_events" ADD CONSTRAINT "order_events_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_events" ADD CONSTRAINT "order_events_changed_by_id_fkey" FOREIGN KEY ("changed_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "restaurant_members" ADD CONSTRAINT "restaurant_members_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "restaurant_members" ADD CONSTRAINT "restaurant_members_restaurant_id_fkey" FOREIGN KEY ("restaurant_id") REFERENCES "restaurants"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- A reason is set exactly when the order is rejected, and it is never blank. A CHECK that
-- evaluates to NULL passes, so this tests IS NOT NULL instead of relying on the length test.
ALTER TABLE "orders" ADD CONSTRAINT "orders_reject_reason_check"
    CHECK (("status" = 'rejected') = ("reject_reason" IS NOT NULL) AND
           ("reject_reason" IS NULL OR (btrim("reject_reason") <> '' AND char_length("reject_reason") <= 200)));

-- History for orders placed before this table existed. Until now only customers changed orders.
INSERT INTO "order_events" ("order_id", "status", "changed_by_id", "created_at")
    SELECT "id", 'placed', "user_id", "placed_at" FROM "orders";

INSERT INTO "order_events" ("order_id", "status", "changed_by_id", "created_at")
    SELECT "id", 'cancelled', "user_id", "cancelled_at" FROM "orders" WHERE "status" = 'cancelled';
