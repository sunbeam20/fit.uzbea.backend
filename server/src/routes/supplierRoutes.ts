import express from "express";
import {
    getSuppliers,
    getSupplierById,
    createSupplier,
    updateSupplier,
    deleteSupplier
} from "../controllers/supplierController";
import { authenticate, authorize } from "../controllers/authController";

const router = express.Router();

router.use(authenticate);

const canManage = authorize(["Purchase", "Inventory Manager", "Manager", "Admin"]);

router.get("/", getSuppliers);
router.get("/:id", getSupplierById);
router.post("/", canManage, createSupplier);
router.put("/:id", canManage, updateSupplier);
router.delete("/:id", authorize(["Manager", "Admin"]), deleteSupplier);

export default router;
