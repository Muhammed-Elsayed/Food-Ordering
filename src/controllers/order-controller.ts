import type { RequestHandler } from "express";
import type { OrderListQuery, PlaceOrderInput } from "../schemas/order-schemas.js";
import type { AuthenticatedLocals, ValidatedHandler } from "../schemas/request-schemas.js";
import type { OrderService } from "../services/order-service.js";

// HTTP only: read the user and the validated input, call OrderService, send the response.
class OrderController {
  constructor(private readonly orders: OrderService) {}

  public readonly place: ValidatedHandler<PlaceOrderInput, AuthenticatedLocals> = async (_req, res) => {
    res.status(201).json({ order: await this.orders.place(res.locals.user.id, res.locals.input) });
  };

  public readonly list: ValidatedHandler<OrderListQuery, AuthenticatedLocals> = async (_req, res) => {
    res.json(await this.orders.list(res.locals.user.id, res.locals.input));
  };

  public readonly get: RequestHandler<{ id: string }> = async (req, res) => {
    res.json({ order: await this.orders.get(res.locals.user.id, req.params.id) });
  };

  public readonly cancel: RequestHandler<{ id: string }> = async (req, res) => {
    res.json({ order: await this.orders.cancel(res.locals.user.id, req.params.id) });
  };
}

export default OrderController;
