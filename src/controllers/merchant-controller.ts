import type { RequestHandler } from "express";
import type { MemberLocals, MerchantOrderListQuery, UpdateOrderInput } from "../schemas/merchant-schemas.js";
import type { AuthenticatedLocals } from "../schemas/request-schemas.js";
import type { MemberService } from "../services/member-service.js";
import type { MerchantOrderService } from "../services/merchant-order-service.js";

type OrderParams = { restaurantId: string; orderId: string };
type Handler<Params, Locals extends object> = RequestHandler<Params, unknown, unknown, unknown, Locals>;

// HTTP only, for the restaurant's team. The restaurant id comes from res.locals.membership,
// which requireRestaurantMember has checked, never straight from the URL.
class MerchantController {
  constructor(private readonly members: MemberService, private readonly orders: MerchantOrderService) {}

  public readonly restaurants: Handler<object, AuthenticatedLocals> = async (_req, res) => {
    res.json({ restaurants: await this.members.listRestaurants(res.locals.user.id) });
  };

  public readonly listOrders: Handler<{ restaurantId: string }, MemberLocals & { input: MerchantOrderListQuery }> =
    async (_req, res) => {
      res.json(await this.orders.list(res.locals.membership.restaurantId, res.locals.input));
    };

  public readonly getOrder: Handler<OrderParams, MemberLocals> = async (req, res) => {
    res.json({ order: await this.orders.get(res.locals.membership.restaurantId, req.params.orderId) });
  };

  public readonly updateOrder: Handler<OrderParams, MemberLocals & { input: UpdateOrderInput }> = async (req, res) => {
    const { membership, user, input } = res.locals;
    res.json({ order: await this.orders.update(membership.restaurantId, req.params.orderId, user.id, input) });
  };
}

export default MerchantController;
