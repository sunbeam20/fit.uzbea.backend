import express from 'express';
import { 
  getServices, 
  getServiceById, 
  createService, 
  updateService, 
  deleteService 
} from "../controllers/serviceController";
import { authenticate, authorize } from "../controllers/authController";

const router = express.Router();

router.use(authenticate);

const canService = authorize([
  "Technician",
  "Sales",
  "Sales Manager",
  "Manager",
  "Admin",
]);

router.get("/", getServices);
router.get("/:id", getServiceById);
router.post("/", canService, createService);
router.put("/:id", canService, updateService);
router.delete("/:id", authorize(["Manager", "Admin"]), deleteService);

export default router;
