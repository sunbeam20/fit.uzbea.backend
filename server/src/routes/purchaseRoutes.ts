import { Router } from 'express';
import {
  getAllPurchases,
  getPurchaseById,
  createPurchase,
  updatePurchase,
  deletePurchase,
  getPurchasesBySupplier,
  getPurchaseStatistics,
  searchPurchases,
  getDuePurchases,
} from '../controllers/purchaseController';
import { authenticate, authorize } from '../controllers/authController';

const router = Router();

router.use(authenticate);

router.get('/', getAllPurchases);
router.get('/due', getDuePurchases);
router.get('/search', searchPurchases);
router.get('/statistics', getPurchaseStatistics);
router.get('/supplier/:supplierId', getPurchasesBySupplier);
router.get('/:id', getPurchaseById);
router.post('/', authorize(['Purchase', 'Inventory Manager', 'Manager', 'Admin']), createPurchase);
router.put('/:id', authorize(['Purchase', 'Inventory Manager', 'Manager', 'Admin']), updatePurchase);
router.delete('/:id', authorize(['Manager', 'Admin']), deletePurchase);

export default router;
