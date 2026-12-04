import express from 'express';
import { 
  getSalesReturns, 
  getSalesReturnById, 
  createSalesReturn, 
  updateSalesReturn, 
  deleteSalesReturn, 
  debugSalesReturnSchema
} from '../controllers/salesReturnController';
import { authenticate, authorize } from '../controllers/authController';

const router = express.Router();

router.use(authenticate);

const canReturn = authorize(['Sales', 'Sales Manager', 'Manager', 'Admin']);

router.get("/", getSalesReturns);
router.get("/:id", getSalesReturnById);
router.get("/debug-schema", authorize(['Admin']), debugSalesReturnSchema);
router.post("/", canReturn, createSalesReturn);
router.put("/:id", canReturn, updateSalesReturn);
router.delete("/:id", authorize(['Manager', 'Admin']), deleteSalesReturn);

export default router;
