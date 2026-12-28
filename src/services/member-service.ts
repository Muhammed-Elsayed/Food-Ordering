import { database, type Database } from "../db/index.js";
import type { MyRestaurant, RestaurantRole } from "../schemas/merchant-schemas.js";

export class MemberService {
  constructor(private readonly db: Database) {}

  async findRole(userId: string, restaurantId: string): Promise<RestaurantRole | null> {
    const member = await this.db.client.restaurantMember.findUnique({
      where: { userId_restaurantId: { userId, restaurantId } }, select: { role: true },
    });
    return member?.role ?? null;
  }

  // Includes restaurants hidden from customers: their team may still have orders to finish.
  async listRestaurants(userId: string): Promise<MyRestaurant[]> {
    const rows = await this.db.client.restaurantMember.findMany({
      where: { userId }, orderBy: { restaurant: { name: "asc" } },
      select: { role: true, restaurant: { select: { id: true, slug: true, name: true, logoUrl: true } } },
    });
    return rows.map(({ role, restaurant }) => ({ ...restaurant, role }));
  }

  // Adds a member, or changes the role of an existing one.
  async setRole(userId: string, restaurantId: string, role: RestaurantRole) {
    await this.db.client.restaurantMember.upsert({
      where: { userId_restaurantId: { userId, restaurantId } }, create: { userId, restaurantId, role }, update: { role },
    });
  }

  // Returns false if they were not a member.
  async remove(userId: string, restaurantId: string) {
    const { count } = await this.db.client.restaurantMember.deleteMany({ where: { userId, restaurantId } });
    return count === 1;
  }
}

export const memberService = new MemberService(database);
