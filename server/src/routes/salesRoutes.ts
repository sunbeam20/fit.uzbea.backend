import express from 'express';
import {
  getAllSales,
  getSaleById,
  createSale,
  updateSale,
  deleteSale,
  getSalesStats,
  getSalesByDateRange,
  searchSales,
  getDueSales,
} from '../controllers/salesController';
import { authenticate, authorize } from '../controllers/authController';

const router = express.Router();

router.use(authenticate);

router.get('/', getAllSales);
router.get('/search', searchSales);
router.get('/stats', getSalesStats);
router.get('/date-range', getSalesByDateRange);
router.get('/due', getDueSales);
router.get('/:id', getSaleById);
router.post('/', authorize(['Sales', 'Sales Manager', 'Manager', 'Admin']), createSale);
router.put('/:id', authorize(['Sales', 'Sales Manager', 'Manager', 'Admin']), updateSale);
router.delete('/:id', authorize(['Manager', 'Admin']), deleteSale);

export default router;
