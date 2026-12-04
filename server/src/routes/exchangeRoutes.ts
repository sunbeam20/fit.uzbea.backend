import express from 'express';
import { 
  getExchanges, 
  getExchangeById, 
  createExchange, 
  updateExchange, 
  deleteExchange 
} from '../controllers/exchangeController';
import { authenticate, authorize } from '../controllers/authController';

const router = express.Router();

router.use(authenticate);

const canExchange = authorize(['Sales', 'Sales Manager', 'Manager', 'Admin']);

router.get("/", getExchanges);
router.get("/:id", getExchangeById);
router.post("/", canExchange, createExchange);
router.put("/:id", canExchange, updateExchange);
router.delete("/:id", authorize(['Manager', 'Admin']), deleteExchange);

export default router;
