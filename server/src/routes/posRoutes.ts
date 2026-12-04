import express from "express";
import {
    createSaleFromPOS,
    getPOSStats,
} from "../controllers/posController";
import { authenticate, authorize } from "../controllers/authController";

const router = express.Router();

router.use(authenticate);

router.post("/sale", authorize(["Sales", "Sales Manager", "Manager", "Admin"]), createSaleFromPOS);
router.get("/stats", getPOSStats);

export default router;
