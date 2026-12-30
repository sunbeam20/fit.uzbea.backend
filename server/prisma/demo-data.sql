-- StockOps demo data: about 90 days of trading for a fictional Dhaka electronics shop.
-- REPLACES products, customers, suppliers, stock, sales, purchases, returns, repairs and expenses.
-- KEEPS users, roles, permissions, categories and expense categories.
-- Refuses to run if the database looks like a real shop (see the guard below).
-- Dates are relative to the day it runs. One transaction: any error changes nothing.
-- Every name, phone number and email is invented; emails use the reserved example.com domain.
BEGIN;

DO $demo$
DECLARE
  now_utc timestamp := now() AT TIME ZONE 'UTC';
  today date := (now() AT TIME ZONE 'Asia/Dhaka')::date;
  staff int[];
  d int; i int; k int; n int; lines int; qty int; disc int; price int; cost int;
  total int; paid int; discounts int;
  ts timestamp; pid int; doc int; line_id int; cust int; sup int; prod record; pick record; sold record; ser record;
  used int[]; doc_no text; method text; due timestamp;
BEGIN
  -- Guard: only an almost empty database, or one already filled by this script.
  IF (SELECT count(*) FROM "Sales") > 10
     AND EXISTS (SELECT 1 FROM "Customers" WHERE email IS NULL OR email NOT LIKE '%@example.com') THEN
    RAISE EXCEPTION 'This database looks like a real shop, so the demo data was not loaded.';
  END IF;
  SELECT array_agg(u.id ORDER BY u.id) INTO staff FROM "Users" u JOIN "Roles" r ON r.id = u.role_id
   WHERE u.status = 'Active' AND r.name <> 'View Only';
  IF staff IS NULL THEN RAISE EXCEPTION 'Create a staff user first.'; END IF;
  PERFORM setseed(0.24);

  DELETE FROM "ServiceSerials"; DELETE FROM "ExchangeItemSerials"; DELETE FROM "ExchangesItems"; DELETE FROM "Exchanges";
  DELETE FROM "SalesReturnItemSerials"; DELETE FROM "SalesReturnItems"; DELETE FROM "SalesReturn";
  DELETE FROM "SalesItemSerials"; DELETE FROM "SalesItems"; DELETE FROM "Sales";
  DELETE FROM "PurchaseReturnItemSerials"; DELETE FROM "PurchasesReturnItems"; DELETE FROM "PurchasesReturn";
  DELETE FROM "PurchaseItemSerials"; DELETE FROM "PurchasesItems"; DELETE FROM "Purchases";
  DELETE FROM "ProductSerials"; DELETE FROM "Services"; DELETE FROM "Expenses";
  DELETE FROM "Products"; DELETE FROM "Customers"; DELETE FROM "Suppliers";
  DELETE FROM "DocumentCounters" WHERE "key" <> 'USR';

  INSERT INTO "Categories" (name)
  SELECT c FROM unnest(ARRAY['Smartphones','Tablets','Accessories','Gaming Consoles','Laptop']) c
   WHERE NOT EXISTS (SELECT 1 FROM "Categories" x WHERE x.name = c);

  INSERT INTO "Suppliers" ("suppId", name, email, phone, address)
  SELECT 'SUP-' || lpad(o::text, 5, '0'), s, 'supplier' || o || '@example.com', '01000-1000' || lpad(o::text, 2, '0'), a
  FROM unnest(ARRAY['Padma Tech Distribution','Meghna Mobile Importers','Jamuna Computer Source','Karnaphuli Gadget Supply','Surma Accessories House','Teesta Gaming Traders'],
              ARRAY['Motijheel, Dhaka','Bashundhara, Dhaka','Agargaon, Dhaka','Agrabad, Chattogram','Elephant Road, Dhaka','Zindabazar, Sylhet']) WITH ORDINALITY t(s, a, o);

  INSERT INTO "Customers" ("custId", name, email, phone, address)
  SELECT 'CUST-' || lpad(o::text, 5, '0'), c, 'customer' || o || '@example.com', '01000-2000' || lpad(o::text, 2, '0'),
         (ARRAY['Dhanmondi, Dhaka','Mirpur, Dhaka','Uttara, Dhaka','Banani, Dhaka','Mohammadpur, Dhaka','Gazipur','Narayanganj'])[1 + o % 7]
  FROM unnest(ARRAY['Arif Demo','Nusrat Sample','Tanvir Example','Farhana Demo','Imran Sample','Sadia Example','Rakib Demo','Mitu Sample','Shuvo Example',
    'Lamia Demo','Zahid Sample','Priya Example','Hasib Demo','Rumana Sample','Fahim Example','Tania Demo','Nayeem Sample','Orin Example','Sabbir Demo','Jui Sample',
    'Green Leaf Coaching (demo)','Blue Kite Studio (demo)','River View Cafe (demo)','Sunrise Clinic (demo)','North Star Travels (demo)']) WITH ORDINALITY t(c, o);

  -- w = how often it sells, q = opening stock, r = restocked when low, s = supplier
  CREATE TEMP TABLE demo_products ON COMMIT DROP AS
  SELECT row_number() OVER () AS rn, v.*, NULL::int AS id FROM (VALUES
    ('Laptop','Lenovo IdeaPad Slim 3','Ryzen 5, 8GB, 512GB SSD',56500,62500,true,4,6,true,1),
    ('Laptop','HP Pavilion 15','Core i5, 16GB, 512GB SSD',76000,83500,true,3,5,true,1),
    ('Laptop','ASUS VivoBook 15','Core i5, 8GB, 512GB SSD',63000,69900,true,4,6,true,3),
    ('Laptop','Dell Inspiron 14','Core i7, 16GB, 512GB SSD',88500,97500,true,2,4,true,3),
    ('Laptop','Acer Aspire 5','Core i5, 8GB, 512GB SSD',59500,65900,true,2,4,false,3),
    ('Laptop','MacBook Air 13','Apple silicon, 8GB, 256GB SSD',112000,121500,true,2,4,true,1),
    ('Laptop','Lenovo ThinkPad E14','Core i5, 16GB, 512GB SSD',90500,99000,true,1,3,false,1),
    ('Laptop','MSI Modern 14','Core i3, 8GB, 512GB SSD',49500,54900,true,2,4,true,3),
    ('Smartphones','Samsung Galaxy A35','8GB, 256GB',39500,43999,true,7,9,true,2),
    ('Smartphones','Samsung Galaxy S24','8GB, 256GB',84500,92999,true,2,4,true,2),
    ('Smartphones','iPhone 15','128GB',97500,106500,true,3,5,true,2),
    ('Smartphones','iPhone 13','128GB',69500,76500,true,2,4,false,2),
    ('Smartphones','Xiaomi Redmi Note 13','8GB, 256GB',22300,25499,true,9,12,true,2),
    ('Smartphones','Realme C67','8GB, 128GB',18900,21499,true,7,10,true,2),
    ('Smartphones','Vivo Y28','8GB, 128GB',19600,22299,true,5,8,true,2),
    ('Smartphones','OnePlus Nord CE4','8GB, 256GB',34600,38900,true,3,5,true,4),
    ('Smartphones','Google Pixel 8a','8GB, 128GB',52500,58500,true,1,3,false,4),
    ('Tablets','Samsung Galaxy Tab A9','4GB, 64GB',18200,20900,true,4,6,true,2),
    ('Tablets','Samsung Galaxy Tab S9 FE','6GB, 128GB',45500,50500,true,1,3,true,2),
    ('Tablets','Apple iPad 10th gen','64GB, Wi-Fi',45900,50900,true,2,4,true,1),
    ('Tablets','Xiaomi Pad 6','8GB, 256GB',36900,41500,true,2,4,false,4),
    ('Tablets','Lenovo Tab M10','4GB, 64GB',19900,22900,true,2,4,true,1),
    ('Gaming Consoles','PlayStation 5 Slim','1TB, disc edition',61500,67900,true,3,4,true,6),
    ('Gaming Consoles','Xbox Series S','512GB',36500,40900,true,2,4,true,6),
    ('Gaming Consoles','Nintendo Switch OLED','64GB',37900,42500,true,2,4,false,6),
    ('Gaming Consoles','DualSense Wireless Controller','For PlayStation 5',7100,8500,false,5,14,true,6),
    ('Accessories','Logitech M185 Wireless Mouse','2.4GHz',820,1150,false,14,40,true,5),
    ('Accessories','A4Tech USB Keyboard','Bangla layout',640,950,false,10,35,true,5),
    ('Accessories','Baseus 65W USB-C Charger','GaN, 3 ports',2150,2950,false,12,30,true,5),
    ('Accessories','Anker PowerCore 20000','Power bank',3350,4400,false,10,24,true,5),
    ('Accessories','JBL Tune 520BT Headphones','Bluetooth',4300,5600,false,8,18,true,5),
    ('Accessories','Redmi Buds 5','Noise cancelling',2650,3500,false,12,28,true,4),
    ('Accessories','SanDisk 128GB USB Drive','USB 3.2',980,1450,false,13,40,true,5),
    ('Accessories','Samsung T7 Portable SSD 1TB','USB-C',9900,11800,false,5,12,true,5),
    ('Accessories','USB-C to HDMI Adapter','4K',890,1450,false,8,25,true,5),
    ('Accessories','15.6 inch Laptop Backpack','Water resistant',1350,2100,false,9,22,true,5),
    ('Accessories','Tempered Glass Protector','Universal fit pack',95,300,false,16,80,true,5),
    ('Accessories','TP-Link Archer C6 Router','AC1200',2850,3500,false,6,15,true,5),
    ('Accessories','Mi Smart Band 8','AMOLED',3150,3999,false,7,16,true,4),
    ('Accessories','Laptop Cooling Pad','Dual fan',1050,1600,false,4,9,false,5)
  ) v(cat, name, spec, cost, price, ser, w, q, r, s);

  FOR prod IN SELECT * FROM demo_products ORDER BY rn LOOP
    INSERT INTO "Products" ("productCode", name, specification, description, quantity, "retailPrice", "useIndividualSerials", status, category_id, created_by, "createdAt", "updatedAt")
    VALUES ('PRD-' || lpad(prod.rn::text, 5, '0'), prod.name, prod.spec, prod.name || ', ' || prod.spec, 0, prod.price, prod.ser, 'Active',
            (SELECT id FROM "Categories" WHERE name = prod.cat), staff[1], now_utc - interval '95 days', now_utc - interval '95 days')
    RETURNING id INTO pid;
    UPDATE demo_products SET id = pid WHERE rn = prod.rn;
  END LOOP;

  FOR d IN REVERSE 92..0 LOOP
    -- Buying: opening stock on days 92-87 (one supplier a day), then low items every 6 days.
    IF d >= 87 OR (d % 6 = 0 AND d > 0) THEN
      FOR sup IN SELECT DISTINCT p.s FROM demo_products p JOIN "Products" x ON x.id = p.id
                  WHERE CASE WHEN d >= 87 THEN p.s = 93 - d ELSE p.r AND x.quantity <= greatest(2, p.q / 4) END ORDER BY 1 LOOP
        ts := ((today - d) + time '09:15' + sup * interval '7 minutes') AT TIME ZONE 'Asia/Dhaka' AT TIME ZONE 'UTC';
        INSERT INTO "Purchases" ("purchaseNo", "totalAmount", "totalPaid", "dueDate", note, supplier_id, user_id, "createdAt", "updatedAt")
        VALUES ('PUR-' || lpad(((SELECT count(*) FROM "Purchases") + 1)::text, 5, '0'), 0, 0, ts + interval '30 days',
                CASE WHEN d >= 87 THEN 'Opening stock' ELSE 'Restock' END,
                (SELECT id FROM "Suppliers" WHERE "suppId" = 'SUP-' || lpad(sup::text, 5, '0')), staff[1], ts, ts)
        RETURNING id, "purchaseNo" INTO doc, doc_no;
        total := 0;
        FOR prod IN SELECT p.* FROM demo_products p JOIN "Products" x ON x.id = p.id WHERE p.s = sup
                      AND (d >= 87 OR (p.r AND x.quantity <= greatest(2, p.q / 4))) ORDER BY p.rn LOOP
          qty := CASE WHEN d >= 87 THEN prod.q ELSE greatest(2, prod.q * 3 / 4) END;
          cost := round(prod.cost * (0.985 + random() * 0.03) / 5) * 5;
          INSERT INTO "PurchasesItems" (quantity, "unitPrice", purchase_id, product_id) VALUES (qty, cost, doc, prod.id) RETURNING id INTO line_id;
          UPDATE "Products" SET quantity = quantity + qty, "updatedAt" = ts WHERE id = prod.id;
          IF prod.ser THEN
            FOR i IN 1..qty LOOP
              INSERT INTO "ProductSerials" (serial, product_id, status, warranty, "purchasePrice", "wholesalePrice", "retailPrice", "productType", supplier_id, "createdAt", "updatedAt")
              VALUES (doc_no || '-PRD-' || lpad(prod.rn::text, 5, '0') || '-' || i, prod.id, 'Available', 'Yes', cost, round(cost * 1.04), prod.price, 'New',
                      (SELECT supplier_id FROM "Purchases" WHERE id = doc), ts, ts) RETURNING id INTO k;
              INSERT INTO "PurchaseItemSerials" ("purchaseItem_id", serial_id, "purchasedPrice", "purchasedAt") VALUES (line_id, k, cost, ts);
            END LOOP;
          END IF;
          total := total + qty * cost;
        END LOOP;
        UPDATE "Purchases" SET "totalAmount" = total,
          "totalPaid" = CASE WHEN d > 36 THEN total WHEN random() < 0.45 THEN total ELSE round(total * 0.6 / 100) * 100 END WHERE id = doc;
      END LOOP;
    END IF;

    -- Selling: grows slowly, busier on Friday and Saturday.
    IF d <= 89 THEN
      n := floor(0.7 + (90 - d) / 90.0 * 2.0 + CASE WHEN extract(dow FROM today - d) IN (5, 6) THEN 0.9 ELSE 0 END + random())::int;
      FOR i IN 1..n LOOP
        ts := ((today - d) + time '10:20' + ((i - 1 + random() * 0.8) / n) * interval '10 hours') AT TIME ZONE 'Asia/Dhaka' AT TIME ZONE 'UTC';
        CONTINUE WHEN ts > now_utc;
        doc_no := 'CUST-' || lpad((1 + floor(power(random(), 1.6) * 25))::int::text, 5, '0');
        cust := CASE WHEN random() < 0.3 THEN NULL ELSE (SELECT id FROM "Customers" WHERE "custId" = doc_no) END;
        method := (ARRAY['cash','cash','cash','cash','mobile_banking','mobile_banking','mobile_banking','mobile_banking','card','card'])[1 + floor(random() * 10)::int];
        INSERT INTO "Sales" ("saleNo", "totalAmount", "totalPaid", totaldiscount, status, "paymentMethod", customer_id, user_id, "createdAt", "updatedAt")
        VALUES ('SALE-' || lpad(((SELECT count(*) FROM "Sales") + 1)::text, 5, '0'), 0, 0, 0, 'Completed', method, cust, staff[1 + floor(random() * array_length(staff, 1))::int], ts, ts)
        RETURNING id INTO doc;
        total := 0; discounts := 0; used := '{}';
        lines := 1 + floor(random() * 2.6)::int;
        FOR k IN 1..lines LOOP
          SELECT p.*, x.quantity AS stock INTO pick FROM demo_products p JOIN "Products" x ON x.id = p.id
           WHERE x.quantity > 0 AND NOT p.id = ANY (used) AND (k = 1 OR NOT p.ser) ORDER BY -ln(1 - random()) / p.w, p.rn LIMIT 1;
          EXIT WHEN NOT FOUND;
          used := used || pick.id;
          qty := CASE WHEN pick.ser OR random() < 0.75 THEN 1 ELSE least(pick.stock, 2 + floor(random() * 2)::int) END;
          disc := CASE WHEN random() < 0.2 THEN round(pick.price * qty * 0.03 / 10) * 10 ELSE 0 END;
          INSERT INTO "SalesItems" (quantity, "unitPrice", discount, sales_id, product_id) VALUES (qty, pick.price, disc, doc, pick.id) RETURNING id INTO line_id;
          UPDATE "Products" SET quantity = quantity - qty, "updatedAt" = ts WHERE id = pick.id;
          IF pick.ser THEN
            SELECT id INTO ser FROM "ProductSerials" WHERE product_id = pick.id AND status = 'Available' ORDER BY "createdAt", id LIMIT 1;
            UPDATE "ProductSerials" SET status = 'Sold', "updatedAt" = ts WHERE id = ser.id;
            INSERT INTO "SalesItemSerials" ("salesItem_id", serial_id, "soldPrice", "soldAt") VALUES (line_id, ser.id, pick.price, ts);
          END IF;
          total := total + qty * pick.price - disc; discounts := discounts + disc;
        END LOOP;
        -- Known customers sometimes pay part now and the rest later.
        IF cust IS NOT NULL AND total > 15000 AND random() < (CASE WHEN d > 45 THEN 0.03 ELSE 0.22 END) THEN
          paid := round(total * (0.4 + random() * 0.3) / 500) * 500; due := ts + interval '21 days';
        ELSE paid := total; due := NULL; END IF;
        UPDATE "Sales" SET "totalAmount" = total, "totalPaid" = paid, totaldiscount = discounts, "dueDate" = due,
          status = CASE WHEN paid >= total THEN 'Completed' ELSE 'Pending' END WHERE id = doc;
      END LOOP;
    END IF;
  END LOOP;

  -- Customer returns: one accessory from an earlier paid sale, refunded in full.
  FOR i IN 1..6 LOOP
    ts := ((today - (70 - i * 11)) + time '16:10') AT TIME ZONE 'Asia/Dhaka' AT TIME ZONE 'UTC';
    SELECT s.id, s.customer_id, s.user_id, s."totalAmount", s."totalPaid", l.product_id, l.id AS line,
           round((l.quantity * l."unitPrice" - coalesce(l.discount, 0))::numeric / l.quantity)::int AS unit INTO sold
      FROM "Sales" s JOIN "SalesItems" l ON l.sales_id = s.id JOIN "Products" p ON p.id = l.product_id
     WHERE s."createdAt" < ts - interval '1 day' AND s."createdAt" > ts - interval '12 days' AND s."totalPaid" = s."totalAmount" AND NOT p."useIndividualSerials"
       AND (SELECT count(*) FROM "SalesItems" z WHERE z.sales_id = s.id) > 1 AND NOT EXISTS (SELECT 1 FROM "SalesReturn" z WHERE z.sales_id = s.id)
     ORDER BY s.id DESC, l.id LIMIT 1;
    CONTINUE WHEN NOT FOUND;
    INSERT INTO "SalesReturn" ("returnNo", total_payback, note, sales_id, user_id, customer_id, "saleAmountAdjustment", "salePaidAdjustment", "createdAt", "updatedAt")
    VALUES ('SRN-' || lpad(((SELECT count(*) FROM "SalesReturn") + 1)::text, 5, '0'), sold.unit, (ARRAY['Wrong item bought','Faulty on arrival','Not compatible'])[1 + i % 3],
            sold.id, sold.user_id, sold.customer_id, -sold.unit, -sold.unit, ts, ts) RETURNING id INTO doc;
    INSERT INTO "SalesReturnItems" (quantity, "unitPrice", product_id, "salesReturn_id") VALUES (1, sold.unit, sold.product_id, doc);
    UPDATE "Products" SET quantity = quantity + 1 WHERE id = sold.product_id;
    UPDATE "Sales" SET "totalAmount" = "totalAmount" - sold.unit, "totalPaid" = "totalPaid" - sold.unit, "updatedAt" = ts WHERE id = sold.id;
  END LOOP;

  -- Exchanges: an accessory swapped for a dearer one; the customer pays the difference.
  FOR i IN 1..4 LOOP
    ts := ((today - (62 - i * 14)) + time '17:30') AT TIME ZONE 'Asia/Dhaka' AT TIME ZONE 'UTC';
    SELECT s.id, s.customer_id, s.user_id, s."totalAmount", s."totalPaid", l.product_id,
           round((l.quantity * l."unitPrice" - coalesce(l.discount, 0))::numeric / l.quantity)::int AS unit INTO sold
      FROM "Sales" s JOIN "SalesItems" l ON l.sales_id = s.id JOIN "Products" p ON p.id = l.product_id
     WHERE s."createdAt" < ts - interval '1 day' AND s."createdAt" > ts - interval '12 days' AND s."totalPaid" = s."totalAmount" AND NOT p."useIndividualSerials" AND p."retailPrice" < 4000
       AND (SELECT count(*) FROM "SalesItems" z WHERE z.sales_id = s.id) > 1 AND NOT EXISTS (SELECT 1 FROM "SalesReturn" z WHERE z.sales_id = s.id) AND NOT EXISTS (SELECT 1 FROM "Exchanges" z WHERE z.sales_id = s.id)
     ORDER BY s.id DESC, l.id LIMIT 1;
    CONTINUE WHEN NOT FOUND;
    SELECT p.id, p.price INTO pick FROM demo_products p JOIN "Products" x ON x.id = p.id
     WHERE NOT p.ser AND p.price > sold.unit AND p.id <> sold.product_id AND x.quantity > 6 ORDER BY p.price, p.rn LIMIT 1;
    CONTINUE WHEN NOT FOUND;
    INSERT INTO "Exchanges" ("exchangeNo", "totalPaid", "totalPayback", note, sales_id, user_id, customer_id, "saleAmountAdjustment", "salePaidAdjustment", "createdAt", "updatedAt")
    VALUES ('EXC-' || lpad(((SELECT count(*) FROM "Exchanges") + 1)::text, 5, '0'), pick.price - sold.unit, 0, 'Customer wanted a better model', sold.id, sold.user_id, sold.customer_id,
            -sold.unit, -sold.unit, ts, ts) RETURNING id INTO doc;
    INSERT INTO "ExchangesItems" (quantity, "unitPrice", note, "oldProduct_id", "newProduct_id", "exchangeId", "createdAt", "updatedAt")
    VALUES (1, pick.price, 'Upgrade', sold.product_id, pick.id, doc, ts, ts);
    UPDATE "Products" SET quantity = quantity + 1 WHERE id = sold.product_id;
    UPDATE "Products" SET quantity = quantity - 1 WHERE id = pick.id;
    UPDATE "Sales" SET "totalAmount" = "totalAmount" - sold.unit, "totalPaid" = "totalPaid" - sold.unit, "updatedAt" = ts WHERE id = sold.id;
  END LOOP;

  -- Supplier returns: two faulty accessories sent back.
  FOR i IN 1..2 LOOP
    ts := ((today - (40 - i * 15)) + time '11:40') AT TIME ZONE 'Asia/Dhaka' AT TIME ZONE 'UTC';
    SELECT l.*, u.supplier_id INTO sold FROM "PurchasesItems" l JOIN "Purchases" u ON u.id = l.purchase_id JOIN "Products" p ON p.id = l.product_id
     WHERE u."createdAt" < ts AND NOT p."useIndividualSerials" AND p.quantity > 8 AND NOT EXISTS (SELECT 1 FROM "PurchasesReturn" z WHERE z.purchase_id = u.id)
     ORDER BY u.id DESC, l.id LIMIT 1;
    CONTINUE WHEN NOT FOUND;
    INSERT INTO "PurchasesReturn" ("returnNo", "totalPaid", note, purchase_id, user_id, supplier_id, "createdAt", "updatedAt")
    VALUES ('PRN-' || lpad(i::text, 5, '0'), 2 * sold."unitPrice", 'Faulty units', sold.purchase_id, staff[1], sold.supplier_id, ts, ts) RETURNING id INTO doc;
    INSERT INTO "PurchasesReturnItems" (quantity, "unitPrice", products_id, "purchaseReturn_id") VALUES (2, sold."unitPrice", sold.product_id, doc);
    UPDATE "Products" SET quantity = quantity - 2 WHERE id = sold.product_id;
  END LOOP;

  -- Repairs. The last two are for units the shop sold, so their serials are in service.
  FOR i IN 1..7 LOOP
    ts := ((today - (ARRAY[58, 41, 27, 19, 12, 5, 2])[i]) + time '12:30') AT TIME ZONE 'Asia/Dhaka' AT TIME ZONE 'UTC';
    INSERT INTO "Services" ("serviceNo", "serviceProductName", "serviceDescription", "serviceCost", "serviceStatus", customer_id, user_id, "createdAt", "updatedAt")
    VALUES ('SRV-' || lpad(i::text, 5, '0'), (ARRAY['HP laptop','Android phone','iPhone','Gaming console','Laptop','Phone from our shop','Laptop from our shop'])[i],
      (ARRAY['Battery replacement','Screen replacement','Charging port repair','Overheating, cleaned and re-pasted','RAM upgrade','Speaker crackles','Keyboard key not working'])[i],
      (ARRAY[4500, 3800, 2500, 2000, 3200, 0, 1500])[i], (ARRAY['Delivered','Delivered','Completed','Delivered','Completed','In progress','Waiting for parts'])[i],
      (SELECT id FROM "Customers" WHERE "custId" = 'CUST-' || lpad((i * 3)::text, 5, '0')), staff[1 + i % array_length(staff, 1)], ts, ts) RETURNING id INTO doc;
    IF i >= 6 THEN
      SELECT x.id, s.customer_id, p.name INTO sold FROM "ProductSerials" x JOIN "SalesItemSerials" z ON z.serial_id = x.id JOIN "SalesItems" l ON l.id = z."salesItem_id"
        JOIN "Sales" s ON s.id = l.sales_id JOIN "Products" p ON p.id = x.product_id JOIN "Categories" c ON c.id = p.category_id
       WHERE x.status = 'Sold' AND s.customer_id IS NOT NULL AND s."createdAt" < ts - interval '10 days' AND c.name = CASE i WHEN 6 THEN 'Smartphones' ELSE 'Laptop' END
       ORDER BY s.id DESC LIMIT 1;
      IF FOUND THEN
        INSERT INTO "ServiceSerials" (service_id, serial_id, "previousStatus", "createdAt") VALUES (doc, sold.id, 'Sold', ts);
        UPDATE "ProductSerials" SET status = 'InService', "updatedAt" = ts WHERE id = sold.id;
        UPDATE "Services" SET customer_id = sold.customer_id, "serviceProductName" = sold.name WHERE id = doc;
      END IF;
    END IF;
  END LOOP;

  -- Running costs for each of the last three 30-day blocks, in date order.
  INSERT INTO "Expenses" ("expenseNo", title, amount, date, description, user_id, category_id, "createdAt", "updatedAt")
  SELECT 'EXP-' || lpad(row_number() OVER (ORDER BY b * 30 + ago DESC, title)::text, 5, '0'), title, amount + b * step, t, descr, staff[1],
         (SELECT id FROM "ExpenseCategories" c WHERE c.name = title), t, t
  FROM generate_series(0, 2) b CROSS JOIN (VALUES
    ('Rent', 38000, 0, 27, 'Shop rent'), ('Salaries', 62000, -2000, 26, 'Two sales staff'), ('Electricity', 7200, 450, 20, 'Monthly bill'),
    ('Internet', 1800, 0, 18, 'Broadband'), ('Marketing', 6500, -1500, 13, 'Facebook ads'), ('Courier', 2400, 150, 8, 'Deliveries'), ('Food', 1900, 100, 4, 'Staff tea and snacks')
  ) e(title, amount, step, ago, descr)
  CROSS JOIN LATERAL (SELECT ((today - (b * 30 + ago)) + time '10:05') AT TIME ZONE 'Asia/Dhaka' AT TIME ZONE 'UTC' AS t) x;

  -- New documents continue after the demo numbers.
  INSERT INTO "DocumentCounters" ("key", value, "updatedAt")
  SELECT key, c, now_utc FROM (VALUES
    ('CUST', (SELECT count(*) FROM "Customers")), ('SUP', (SELECT count(*) FROM "Suppliers")), ('PRD', (SELECT count(*) FROM "Products")),
    ('SALE', (SELECT count(*) FROM "Sales")), ('SRN', (SELECT count(*) FROM "SalesReturn")), ('PUR', (SELECT count(*) FROM "Purchases")),
    ('PRN', (SELECT count(*) FROM "PurchasesReturn")), ('EXC', (SELECT count(*) FROM "Exchanges")), ('SRV', (SELECT count(*) FROM "Services")),
    ('EXP', (SELECT count(*) FROM "Expenses"))) v(key, c);
END
$demo$;

COMMIT;
