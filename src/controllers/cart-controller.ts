import type { RequestHandler } from "express";
import type { AddCartItemInput, UpdateCartItemInput } from "../schemas/cart-schemas.js";
import type { AuthenticatedLocals, ValidatedHandler } from "../schemas/request-schemas.js";
import type { CartService } from "../services/cart-service.js";

// HTTP only: read the user and the validated input, call CartService, send the cart.
// An empty cart is { cart: null }.
class CartController {
  constructor(private readonly carts: CartService) {}

  public readonly get: RequestHandler = async (_req, res) => {
    res.json({ cart: await this.carts.get(res.locals.user.id) });
  };

  public readonly addItem: ValidatedHandler<AddCartItemInput, AuthenticatedLocals> = async (_req, res) => {
    res.json({ cart: await this.carts.addItem(res.locals.user.id, res.locals.input) });
  };

  public readonly updateItem: ValidatedHandler<UpdateCartItemInput, AuthenticatedLocals> = async (req, res) => {
    res.json({ cart: await this.carts.updateItem(res.locals.user.id, String(req.params.id), res.locals.input) });
  };

  public readonly removeItem: RequestHandler<{ id: string }> = async (req, res) => {
    res.json({ cart: await this.carts.removeItem(res.locals.user.id, req.params.id) });
  };

  public readonly clear: RequestHandler = async (_req, res) => {
    await this.carts.clear(res.locals.user.id);
    res.status(204).end();
  };
}

export default CartController;
