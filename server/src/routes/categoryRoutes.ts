import express from "express";
import {
    getCategories,
    getCategoryById,
    createCategory,
    updateCategory,
    deleteCategory
} from "../controllers/categoryController";
import { authenticate, authorize } from "../controllers/authController";

const router = express.Router();

router.use(authenticate);

const canManage = authorize(["Inventory Manager", "Purchase", "Manager", "Admin"]);

router.get("/", getCategories);
router.get("/:id", getCategoryById);
router.post("/", canManage, createCategory);
router.put("/:id", canManage, updateCategory);
router.delete("/:id", authorize(["Manager", "Admin"]), deleteCategory);

export default router;
