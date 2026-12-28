import { Router } from "express";
import AuthController from "../controllers/auth-controller.js";
import CartController from "../controllers/cart-controller.js";
import CategoryController from "../controllers/category-controller.js";
import MerchantController from "../controllers/merchant-controller.js";
import OrderController from "../controllers/order-controller.js";
import RestaurantController from "../controllers/restaurant-controller.js";
import type { RoutesConfig } from "../schemas/routes-schemas.js";
import { authService } from "../services/auth-service.js";
import { cartService } from "../services/cart-service.js";
import { categoryService } from "../services/category-service.js";
import { memberService } from "../services/member-service.js";
import { merchantOrderService } from "../services/merchant-order-service.js";
import { oauthAttemptService } from "../services/oauth-attempt-service.js";
import { orderService } from "../services/order-service.js";
import { restaurantService } from "../services/restaurant-service.js";
import AuthRoutes from "./auth-routes.js";
import CartRoutes from "./cart-routes.js";
import CategoryRoutes from "./category-routes.js";
import MerchantRoutes from "./merchant-routes.js";
import OrderRoutes from "./order-routes.js";
import RestaurantRoutes from "./restaurant-routes.js";

class MainRoutes {
  public readonly router = Router();
  private readonly auth: AuthRoutes;
  private readonly categories = new CategoryRoutes(new CategoryController(categoryService));
  private readonly restaurants = new RestaurantRoutes(new RestaurantController(restaurantService));
  private readonly cart = new CartRoutes(new CartController(cartService));
  private readonly orders = new OrderRoutes(new OrderController(orderService));
  private readonly merchant = new MerchantRoutes(new MerchantController(memberService, merchantOrderService));

  constructor(config: RoutesConfig) {
    this.auth = new AuthRoutes(config.googleAuth, new AuthController(authService), oauthAttemptService);
    this.initializeAppRoutes();
  }

  private initializeAppRoutes() {
    // Liveness only: does not touch the database.
    this.router.get("/health", (_req, res) => {
      res.json({ status: "ok" });
    });
    this.router.use("/auth", this.auth.router);
    this.router.use("/categories", this.categories.router);
    this.router.use("/restaurants", this.restaurants.router);
    this.router.use("/cart", this.cart.router);
    this.router.use("/orders", this.orders.router);
    this.router.use("/merchant", this.merchant.router);
  }
}

export default MainRoutes;
