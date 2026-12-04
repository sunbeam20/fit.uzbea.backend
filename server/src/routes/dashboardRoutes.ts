import { Router } from "express";
import { getDashboardMetrics } from "../controllers/dashboardController";
import { authenticate } from "../controllers/authController";

const router = Router();

router.use(authenticate);

router.get("/", getDashboardMetrics);

export default router;
