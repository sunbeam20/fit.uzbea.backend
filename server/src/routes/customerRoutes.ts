import express from 'express';
import {
  getAllCustomers,
  getCustomerById,
  createCustomer,
  updateCustomer,
  deleteCustomer,
  searchCustomers,
  getCustomerStats,
  getCustomersWithPagination,
} from '../controllers/customersController';
import { authenticate, authorize } from '../controllers/authController';

const router = express.Router();

router.use(authenticate);

const canManage = authorize([
  'Sales',
  'Sales Manager',
  'Manager',
  'Admin',
  'Customer Support',
]);

router.get("/", getAllCustomers);
router.get("/pagination", getCustomersWithPagination);
router.get("/stats", getCustomerStats);
router.get("/search", searchCustomers);
router.get("/:id", getCustomerById);
router.post("/", canManage, createCustomer);
router.put("/:id", canManage, updateCustomer);
router.delete("/:id", authorize(['Manager', 'Admin']), deleteCustomer);

export default router;
