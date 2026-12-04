import { env } from "./config/env";
import { prisma } from "./lib/prisma";
import { errorHandler, notFoundHandler } from "./lib/errors";
import express from "express";
import bodyParser from "body-parser";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";
import dashboardRoutes from "./routes/dashboardRoutes";
import productRoutes from "./routes/productRoutes";
import categoryRoutes from "./routes/categoryRoutes";
import salesReturnRoutes from "./routes/salesReturnRoutes";
import purchaseReturnRoutes from "./routes/purchaseReturnRoutes";
import exchangeRoutes from "./routes/exchangeRoutes";
import serviceRoutes from "./routes/serviceRoutes";
import salesRoutes from "./routes/salesRoutes";
import customerRoutes from "./routes/customerRoutes";
import purchaseRoutes from "./routes/purchaseRoutes";
import authRoutes from "./routes/authRoutes";
import posRoutes from "./routes/posRoutes";
import supplierRoutes from "./routes/supplierRoutes";
import userRoutes from "./routes/userRoutes";
import permissionRoutes from "./routes/permissionRoutes";
import expenseRoutes from "./routes/expenseRoutes";


const app = express();
app.disable("x-powered-by");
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
    allowedHeaders: ["Content-Type", "Authorization"],
  })
);

// ROUTES
app.use("/api/dashboard", dashboardRoutes);
app.use("/api/product", productRoutes);
app.use("/api/categories", categoryRoutes);
app.use("/api/salesreturn", salesReturnRoutes);
app.use("/api/purchasereturn", purchaseReturnRoutes);
app.use("/api/exchange", exchangeRoutes);
app.use("/api/service", serviceRoutes);
app.use("/api/sale", salesRoutes);
app.use("/api/customer", customerRoutes);
app.use("/api/purchase", purchaseRoutes);
app.use("/api/auth", authRoutes);
app.use("/api/pos", posRoutes);
app.use("/api/supplier", supplierRoutes);
app.use("/api/users", userRoutes);
app.use("/api/permission", permissionRoutes);
app.use("/api/expenses", expenseRoutes);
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
