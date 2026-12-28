import { Router } from "express";
import type MerchantController from "../controllers/merchant-controller.js";
import { verifyToken } from "../middleware/JWT.js";
import { createMerchantRateLimits } from "../middleware/rate-limit.js";
import { requireRestaurantMember } from "../middleware/restaurant-member.js";
import { validate } from "../middleware/validate.js";
import { parseMerchantOrderListQuery, parseUpdateOrder } from "../schemas/merchant-schemas.js";

class MerchantRoutes {
  public readonly router = Router();
  private readonly limits = createMerchantRateLimits();

  constructor(private readonly controller: MerchantController) {
    this.initializeMerchantRoutes();
  }

  // Membership is checked before the input, so outsiders learn nothing about a restaurant.
  // Every role can handle orders.
  private initializeMerchantRoutes() {
    const { controller, limits } = this;
    const orders = "/restaurants/:restaurantId/orders";

    this.router.get("/restaurants", verifyToken, controller.restaurants);
    this.router.get(orders,
      verifyToken, requireRestaurantMember, validate(parseMerchantOrderListQuery, "query"), controller.listOrders);
    this.router.get(`${orders}/:orderId`, verifyToken, requireRestaurantMember, controller.getOrder);
    this.router.patch(`${orders}/:orderId`,
      verifyToken, requireRestaurantMember, validate(parseUpdateOrder), limits.orderUpdatesByUser, controller.updateOrder);
  }
}

export default MerchantRoutes;
