const crypto = require('crypto');
const { pools, shardForCustomer, shardForProduct } = require('../config/database');

// Saga sederhana: reservasi stok (inventory shard), lalu simpan order (customer shard).
// Jika penyimpanan order gagal, stok dikembalikan sebagai langkah kompensasi.
async function createOrder({ customerId, productId, quantity }) {
  const customerShardNo = shardForCustomer(customerId);
  const productShardNo = shardForProduct(productId);
  const customerDb = pools[customerShardNo - 1];
  const inventoryDb = pools[productShardNo - 1];
  const sagaId = crypto.randomUUID();
  const qty = Number(quantity);

  if (!Number.isInteger(qty) || qty < 1) throw new Error('Jumlah harus bilangan bulat minimal 1');

  const [products] = await customerDb.query(
    'SELECT id, name, price FROM products WHERE id = ?', [productId]
  );
  // Katalog direplikasi pada semua shard; ambil dari shard tujuan inventory bila perlu.
  let product = products[0];
  if (!product) {
    const [fallback] = await pools[0].query('SELECT id, name, price FROM products WHERE id = ?', [productId]);
    product = fallback[0];
  }
  if (!product) throw new Error('Produk tidak ditemukan');

  const [customerRows] = await customerDb.query('SELECT id FROM customers WHERE id = ?', [customerId]);
  if (!customerRows.length) throw new Error('Pelanggan tidak ditemukan');

  const conn = await inventoryDb.getConnection();
  let reserved = false;
  try {
    await conn.beginTransaction();
    const [stockRows] = await conn.query('SELECT stock FROM inventory WHERE product_id = ? FOR UPDATE', [productId]);
    if (!stockRows.length || stockRows[0].stock < qty) throw new Error('Stok tidak mencukupi');
    await conn.query('UPDATE inventory SET stock = stock - ? WHERE product_id = ?', [qty, productId]);
    await conn.commit();
    reserved = true;
    await inventoryDb.query(
      'INSERT INTO saga_log (saga_id, step_name, status, detail) VALUES (?, ?, ?, ?)',
      [sagaId, 'RESERVE_STOCK', 'COMPLETED', `Reserved ${qty} unit product ${productId}`]
    );

    const total = Number(product.price) * qty;
    const [result] = await customerDb.query(
      'INSERT INTO orders (customer_id, product_id, quantity, total, status) VALUES (?, ?, ?, ?, ?)',
      [customerId, productId, qty, total, 'CONFIRMED']
    );
    return { sagaId, orderId: result.insertId, customerShard: customerShardNo, inventoryShard: productShardNo, total, status: 'CONFIRMED' };
  } catch (error) {
    if (reserved) {
      await inventoryDb.query('UPDATE inventory SET stock = stock + ? WHERE product_id = ?', [qty, productId]);
      await inventoryDb.query(
        'INSERT INTO saga_log (saga_id, step_name, status, detail) VALUES (?, ?, ?, ?)',
        [sagaId, 'COMPENSATE_STOCK', 'COMPLETED', `Restored ${qty} unit product ${productId}; reason: ${error.message}`]
      );
    }
    throw error;
  } finally {
    conn.release();
  }
}

module.exports = { createOrder };
