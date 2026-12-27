import { Router } from "express";
import type CartController from "../controllers/cart-controller.js";
import { verifyToken } from "../middleware/JWT.js";
import { createOrderRateLimits } from "../middleware/rate-limit.js";
import { validate } from "../middleware/validate.js";
import { parseAddCartItem, parseUpdateCartItem } from "../schemas/cart-schemas.js";

class CartRoutes {
  public readonly router = Router();
  private readonly limits = createOrderRateLimits();

  constructor(private readonly controller: CartController) {
    this.initializeCartRoutes();
  }

  // Every route needs a login. Order: verifyToken, validate, the per-user limit, the controller.
  private initializeCartRoutes() {
    const { controller, limits } = this;

    this.router.get("/", verifyToken, controller.get);
    this.router.delete("/", verifyToken, controller.clear);
    this.router.post("/items", verifyToken, validate(parseAddCartItem), limits.cartChangesByUser, controller.addItem);
    this.router.patch("/items/:id",
      verifyToken, validate(parseUpdateCartItem), limits.cartChangesByUser, controller.updateItem);
    this.router.delete("/items/:id", verifyToken, limits.cartChangesByUser, controller.removeItem);
  }
}

export default CartRoutes;
