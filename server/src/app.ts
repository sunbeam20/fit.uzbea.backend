import { env } from "./config/env";
import { prisma } from "./lib/prisma";
import { errorHandler, notFoundHandler } from "./lib/errors";
import express from "express";
import bodyParser from "body-parser";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";
import dashboardRoutes from "./modules/dashboard/dashboard.routes";
import productRoutes from "./modules/products/products.routes";
import categoryRoutes from "./modules/categories/categories.routes";
import { salesReturnsRouter as salesReturnRoutes, exchangesRouter as exchangeRoutes } from "./modules/returns/returns.routes";
import serviceRoutes from "./modules/services/services.routes";
import { salesRouter as salesRoutes, posRouter as posRoutes } from "./modules/sales/sales.routes";
import customerRoutes from "./modules/customers/customers.routes";
import { purchasesRouter as purchaseRoutes, purchaseReturnsRouter as purchaseReturnRoutes } from "./modules/purchases/purchases.routes";
import { authRouter as authRoutes, usersRouter as userRoutes, permissionsRouter as permissionRoutes } from "./modules/users/users.routes";
import supplierRoutes from "./modules/suppliers/suppliers.routes";
import expenseRoutes from "./modules/expenses/expenses.routes";
import reportRoutes from "./modules/reports/reports.routes";


const app = express();
app.disable("x-powered-by");
// Backstop: never serialise a password field, even if a query includes a full Users row.
app.set("json replacer", (key: string, value: unknown) => (key === "password" ? undefined : value));
app.use(express.json({ limit: "1mb" }));
app.use(helmet());
app.use(helmet.crossOriginResourcePolicy({ policy: "cross-origin" }));
app.use(morgan("common"));
app.use(bodyParser.urlencoded({ extended: false }));
const allowedOrigins = env.corsOrigins;

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.includes("*") || allowedOrigins.includes(origin)) {
        callback(null, true);
        return;
      }
      // Reject without throwing — a thrown Error can surface as 500
      callback(null, false);
    },
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "Cache-Control", "Pragma"],
  })
);

// ROUTES
// Every API router, by mount path. Exported so tests can inspect route access.
export const apiRoutes = {
  "/api/dashboard": dashboardRoutes,
  "/api/product": productRoutes,
  "/api/categories": categoryRoutes,
  "/api/salesreturn": salesReturnRoutes,
  "/api/purchasereturn": purchaseReturnRoutes,
  "/api/exchange": exchangeRoutes,
  "/api/service": serviceRoutes,
  "/api/sale": salesRoutes,
  "/api/customer": customerRoutes,
  "/api/purchase": purchaseRoutes,
  "/api/auth": authRoutes,
  "/api/pos": posRoutes,
  "/api/supplier": supplierRoutes,
  "/api/users": userRoutes,
  "/api/permission": permissionRoutes,
  "/api/expenses": expenseRoutes,
  "/api/reports": reportRoutes,
} as const;

for (const [path, router] of Object.entries(apiRoutes)) {
  app.use(path, router);
}
app.get("/api/expense-categories", (req, res, next) => {
  // Alias expected by some clients / audits
  req.url = "/categories";
  expenseRoutes(req, res, next);
});

// Health check endpoints
app.get("/", (_req, res) => {
  res.json({ ok: true, service: "fit-uzbea-api" });
});

app.get("/api/health", async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({
      ok: true,
      db: "up",
      time: new Date().toISOString(),
    });
  } catch (error) {
    console.error("Health check DB failure:", error);
    res.status(503).json({
      ok: false,
      db: "down",
      time: new Date().toISOString(),
    });
  }
});

app.use(notFoundHandler);
app.use(errorHandler);

export default app;
