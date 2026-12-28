// Removes someone from a restaurant's team. Their account stays; they lose access at once.
//   npm run member:remove -- mona@example.com buffalo-burger
import { database } from "../src/db/index.js";
import { normalizeEmail } from "../src/schemas/auth-schemas.js";
import { memberService } from "../src/services/member-service.js";
import { userService } from "../src/services/user-service.js";

async function removeMember([rawEmail, slug]: string[]) {
  if (!rawEmail || !slug) throw new Error("Usage: npm run member:remove -- <email> <restaurant-slug>");
  const email = normalizeEmail(rawEmail);
  await database.connect();
  const user = await userService.findByEmail(email);
  if (!user) throw new Error(`No account uses ${email}.`);
  const restaurant = await database.client.restaurant.findUnique({ where: { slug }, select: { id: true, name: true } });
  if (!restaurant) throw new Error(`No restaurant has the slug "${slug}".`);
  if (!(await memberService.remove(user.id, restaurant.id))) {
    throw new Error(`${email} is not on the team of ${restaurant.name}.`);
  }
  console.log(`${email} is no longer on the team of ${restaurant.name}.`);
}

removeMember(process.argv.slice(2))
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => database.disconnect());
