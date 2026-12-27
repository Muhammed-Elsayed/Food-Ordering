import { Router } from "express";
import type OrderController from "../controllers/order-controller.js";
import { verifyToken } from "../middleware/JWT.js";
import { createOrderRateLimits } from "../middleware/rate-limit.js";
import { validate } from "../middleware/validate.js";
import { parseOrderListQuery, parsePlaceOrder } from "../schemas/order-schemas.js";

class OrderRoutes {
  public readonly router = Router();
  private readonly limits = createOrderRateLimits();

  constructor(private readonly controller: OrderController) {
    this.initializeOrderRoutes();
  }

  // Every route needs a login, and a user only ever sees their own orders.
  private initializeOrderRoutes() {
    const { controller, limits } = this;

    this.router.post("/", verifyToken, validate(parsePlaceOrder), limits.placeOrderByUser, controller.place);
    this.router.get("/", verifyToken, validate(parseOrderListQuery, "query"), controller.list);
    this.router.get("/:id", verifyToken, controller.get);
    this.router.post("/:id/cancel", verifyToken, controller.cancel);
  }
}

export default OrderRoutes;
