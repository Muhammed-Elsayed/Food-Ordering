// Adds someone to a restaurant's team, or changes their role. They need an account first.
//   npm run member:add -- mona@example.com buffalo-burger owner
import { database } from "../src/db/index.js";
import { normalizeEmail } from "../src/schemas/auth-schemas.js";
import { restaurantRoles, type RestaurantRole } from "../src/schemas/merchant-schemas.js";
import { memberService } from "../src/services/member-service.js";
import { userService } from "../src/services/user-service.js";

const isRole = (value: string): value is RestaurantRole => (restaurantRoles as readonly string[]).includes(value);

async function addMember([rawEmail, slug, role]: string[]) {
  if (!rawEmail || !slug || !role || !isRole(role)) {
    throw new Error(`Usage: npm run member:add -- <email> <restaurant-slug> <${restaurantRoles.join("|")}>`);
  }
  const email = normalizeEmail(rawEmail);
  await database.connect();
  const user = await userService.findByEmail(email);
  if (!user) throw new Error(`No account uses ${email}. They need to sign up first.`);
  const restaurant = await database.client.restaurant.findUnique({ where: { slug }, select: { id: true, name: true } });
  if (!restaurant) throw new Error(`No restaurant has the slug "${slug}".`);
  await memberService.setRole(user.id, restaurant.id, role);
  console.log(`${email} is now ${role} at ${restaurant.name}.`);
}

addMember(process.argv.slice(2))
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => database.disconnect());
