import type { RequestHandler } from "express";
import { readUuid } from "../schemas/request-schemas.js";
import { memberService } from "../services/member-service.js";
import { WebError } from "../utilities/web-errors.js";

// Mount after verifyToken on routes with :restaurantId. On success, res.locals.membership holds
// the restaurant and the user's role there (MemberLocals). The role is read on every request
// instead of being kept in the token, so someone removed from the team loses access at once.
// Not a member is a 404, the same as a restaurant that does not exist.
export const requireRestaurantMember: RequestHandler<{ restaurantId: string }> = async (req, res, next) => {
  const restaurantId = readUuid(req.params.restaurantId);
  const role = restaurantId ? await memberService.findRole(res.locals.user.id, restaurantId) : null;
  if (!role) throw WebError.NotFound("This restaurant does not exist.");
  res.locals.membership = { restaurantId, role };
  next();
};
