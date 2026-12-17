const express = require('express');
const { pools, shardForCustomer, shardForProduct } = require('../config/database');
const { createOrder } = require('../services/orderSaga');

const router = express.Router();

const asyncRoute = (handler) => (req, res) =>
  Promise.resolve(handler(req, res)).catch((err) => {
    console.error(err);
    res.status(500).json({ error: 'Terjadi kesalahan pada server', detail: err.message });
  });

const validId = (value) => Number.isInteger(Number(value)) && Number(value) > 0;
const validText = (value, max = 150) =>
  typeof value === 'string' && value.trim().length > 0 && value.trim().length <= max;

// ==================== QUERY TERDISTRIBUSI ====================

// Single-shard query: customer_id menentukan shard tujuan.
router.get('/customers/:id', asyncRoute(async (req, res) => {
  if (!validId(req.params.id)) return res.status(400).json({ error: 'ID pelanggan tidak valid' });
  const id = Number(req.params.id);
  const shardNo = shardForCustomer(id);
  const [rows] = await pools[shardNo - 1].query(
    'SELECT id, name, email, created_at FROM customers WHERE id = ?', [id]
  );
  if (!rows.length) return res.status(404).json({ message: 'Pelanggan tidak ditemukan' });
  res.json({ shard: shardNo, data: rows[0] });
}));

// Scatter-gather: gabungkan pelanggan dari semua shard.
router.get('/customers', asyncRoute(async (_req, res) => {
  const results = await Promise.all(pools.map((pool) =>
    pool.query('SELECT id, name, email, created_at FROM customers').then(([rows]) => rows)
  ));
  const data = results.flat().sort((a, b) => a.id - b.id);
  res.json({ count: data.length, data });
}));

// Katalog direplikasi di semua shard; stok disimpan pada shard pemilik product_id.
router.get('/products', asyncRoute(async (_req, res) => {
  const [products] = await pools[0].query(
    'SELECT id, name, category, size, color, price, image_url FROM products ORDER BY id'
  );
  const data = await Promise.all(products.map(async (product) => {
    const shardNo = shardForProduct(product.id);
    const [[inventory]] = await pools[shardNo - 1].query(
      'SELECT stock FROM inventory WHERE product_id = ?', [product.id]
    );
    return { ...product, stock: inventory ? inventory.stock : 0, inventoryShard: shardNo };
  }));
  res.json({ count: data.length, data });
}));

router.get('/stats/customers', asyncRoute(async (_req, res) => {
  const counts = await Promise.all(pools.map(async (pool, index) => {
    const [[row]] = await pool.query('SELECT COUNT(*) AS total FROM customers');
    return { shard: index + 1, total: Number(row.total) };
  }));
  res.json({
    shards: counts,
    totalCustomers: counts.reduce((sum, item) => sum + item.total, 0)
  });
}));

// ==================== CRUD PELANGGAN ====================

// ID baru dibuat dari nilai maksimum global agar tidak bentrok antar-shard.
router.post('/admin/customers', asyncRoute(async (req, res) => {
  const { name, email } = req.body;
  if (!validText(name, 100) || !validText(email, 150) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ error: 'Nama atau email tidak valid' });
  }
  const maxima = await Promise.all(pools.map(async (pool) => {
    const [[row]] = await pool.query('SELECT COALESCE(MAX(id), 0) AS maxId FROM customers');
    return Number(row.maxId);
  }));
  const id = Math.max(...maxima) + 1;
  const shardNo = shardForCustomer(id);
  await pools[shardNo - 1].execute(
    'INSERT INTO customers (id, name, email) VALUES (?, ?, ?)',
    [id, name.trim(), email.trim().toLowerCase()]
  );
  res.status(201).json({ message: 'Pelanggan berhasil ditambahkan', shard: shardNo, data: { id, name: name.trim(), email: email.trim().toLowerCase() } });
}));

router.put('/admin/customers/:id', asyncRoute(async (req, res) => {
  if (!validId(req.params.id)) return res.status(400).json({ error: 'ID pelanggan tidak valid' });
  const id = Number(req.params.id);
  const { name, email } = req.body;
  if (!validText(name, 100) || !validText(email, 150) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ error: 'Nama atau email tidak valid' });
  }
  const shardNo = shardForCustomer(id);
  const [result] = await pools[shardNo - 1].execute(
    'UPDATE customers SET name = ?, email = ? WHERE id = ?',
    [name.trim(), email.trim().toLowerCase(), id]
  );
  if (!result.affectedRows) return res.status(404).json({ error: 'Pelanggan tidak ditemukan' });
  res.json({ message: 'Pelanggan berhasil diperbarui', shard: shardNo });
}));

router.delete('/admin/customers/:id', asyncRoute(async (req, res) => {
  if (!validId(req.params.id)) return res.status(400).json({ error: 'ID pelanggan tidak valid' });
  const id = Number(req.params.id);
  const shardNo = shardForCustomer(id);
  const [result] = await pools[shardNo - 1].execute('DELETE FROM customers WHERE id = ?', [id]);
  if (!result.affectedRows) return res.status(404).json({ error: 'Pelanggan tidak ditemukan' });
  res.json({ message: 'Pelanggan berhasil dihapus', shard: shardNo });
}));

// ==================== CRUD PRODUK ====================

// Metadata katalog direplikasi ke ketiga shard; stok hanya pada shard pemilik produk.
router.post('/admin/products', asyncRoute(async (req, res) => {
  const { name, category, size, color, price, stock, image_url } = req.body;
  const amount = Number(price);
  const stockValue = Number(stock);
  if (!validText(name) || !validText(category, 80) || !validText(size, 20) ||
      !validText(color, 40) || !Number.isFinite(amount) || amount <= 0 ||
      !Number.isInteger(stockValue) || stockValue < 0) {
    return res.status(400).json({ error: 'Data produk atau stok tidak valid' });
  }
  const maxima = await Promise.all(pools.map(async (pool) => {
    const [[row]] = await pool.query('SELECT COALESCE(MAX(id), 0) AS maxId FROM products');
    return Number(row.maxId);
  }));
  const id = Math.max(...maxima) + 1;
  const values = [id, name.trim(), category.trim(), size.trim(), color.trim(), amount, image_url || null];
  // Kompensasi sederhana: jika replikasi gagal, hapus metadata yang sudah terlanjur ditulis.
  const completed = [];
  try {
    for (const pool of pools) {
      await pool.execute(
        'INSERT INTO products (id, name, category, size, color, price, image_url) VALUES (?, ?, ?, ?, ?, ?, ?)',
        values
      );
      completed.push(pool);
    }
    const shardNo = shardForProduct(id);
    await pools[shardNo - 1].execute(
      'INSERT INTO inventory (product_id, stock) VALUES (?, ?)', [id, stockValue]
    );
    res.status(201).json({ message: 'Produk berhasil ditambahkan dan katalog direplikasi', shard: shardNo, data: { id, name, category, size, color, price: amount, stock: stockValue } });
  } catch (error) {
    await Promise.all(completed.map((pool) => pool.execute('DELETE FROM products WHERE id = ?', [id]).catch(() => {})));
    throw error;
  }
}));

router.put('/admin/products/:id', asyncRoute(async (req, res) => {
  if (!validId(req.params.id)) return res.status(400).json({ error: 'ID produk tidak valid' });
  const id = Number(req.params.id);
  const { name, category, size, color, price, stock, image_url } = req.body;
  const amount = Number(price);
  const stockValue = Number(stock);
  if (!validText(name) || !validText(category, 80) || !validText(size, 20) ||
      !validText(color, 40) || !Number.isFinite(amount) || amount <= 0 ||
      !Number.isInteger(stockValue) || stockValue < 0) {
    return res.status(400).json({ error: 'Data produk atau stok tidak valid' });
  }
  const values = [name.trim(), category.trim(), size.trim(), color.trim(), amount, image_url || null, id];
  const results = await Promise.all(pools.map((pool) => pool.execute(
    'UPDATE products SET name=?, category=?, size=?, color=?, price=?, image_url=? WHERE id=?', values
  )));
  if (!results.some(([result]) => result.affectedRows || result.changedRows)) {
    const [[exists]] = await pools[0].query('SELECT id FROM products WHERE id = ?', [id]);
    if (!exists) return res.status(404).json({ error: 'Produk tidak ditemukan' });
  }
  const shardNo = shardForProduct(id);
  await pools[shardNo - 1].execute(
    'INSERT INTO inventory (product_id, stock) VALUES (?, ?) ON DUPLICATE KEY UPDATE stock = VALUES(stock)',
    [id, stockValue]
  );
  res.json({ message: 'Produk berhasil diperbarui pada katalog replika', inventoryShard: shardNo });
}));

router.delete('/admin/products/:id', asyncRoute(async (req, res) => {
  if (!validId(req.params.id)) return res.status(400).json({ error: 'ID produk tidak valid' });
  const id = Number(req.params.id);
  const shardNo = shardForProduct(id);
  await pools[shardNo - 1].execute('DELETE FROM inventory WHERE product_id = ?', [id]);
  const results = await Promise.all(pools.map((pool) => pool.execute('DELETE FROM products WHERE id = ?', [id])));
  const removed = results.reduce((sum, [result]) => sum + result.affectedRows, 0);
  if (!removed) return res.status(404).json({ error: 'Produk tidak ditemukan' });
  res.json({ message: 'Produk berhasil dihapus dari seluruh replika katalog', inventoryShard: shardNo });
}));

router.post('/orders', asyncRoute(async (req, res) => {
  const result = await createOrder(req.body);
  res.status(201).json({ message: 'Pesanan berhasil dibuat', ...result });
}));

router.get('/health', async (_req, res) => {
  const status = await Promise.all(pools.map(async (pool, index) => {
    try { await pool.query('SELECT 1'); return { shard: index + 1, status: 'UP' }; }
    catch (error) { return { shard: index + 1, status: 'DOWN', detail: error.message }; }
  }));
  const healthy = status.every((item) => item.status === 'UP');
  res.status(healthy ? 200 : 503).json({ healthy, status });
});

module.exports = router;
