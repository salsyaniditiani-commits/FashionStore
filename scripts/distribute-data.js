require('dotenv').config();
const { pools, shardForCustomer, shardForProduct } = require('../src/config/database');

async function rows(pool, sql) {
  const [result] = await pool.query(sql);
  return result;
}

async function run() {
  try {
    const customerRows = (await Promise.all(pools.map((pool) =>
      rows(pool, 'SELECT id, name, email, created_at FROM customers')
    ))).flat();
    const customers = [...new Map(customerRows.map((item) => [item.id, item])).values()];

    const productRows = await rows(pools[0],
      'SELECT id, name, category, size, color, price, image_url, created_at FROM products');
    const inventoryRows = (await Promise.all(pools.map((pool) =>
      rows(pool, 'SELECT product_id, stock FROM inventory')
    ))).flat();
    const inventoryMap = new Map();
    for (const item of inventoryRows) {
      if (!inventoryMap.has(item.product_id)) inventoryMap.set(item.product_id, item.stock);
    }

    // Clear only sharded entity tables. Orders and saga_log are preserved.
    for (const pool of pools) {
      await pool.query('DELETE FROM customers');
      await pool.query('DELETE FROM inventory');
    }

    // Customer rows are placed on exactly one shard.
    for (const customer of customers) {
      const owner = pools[shardForCustomer(customer.id) - 1];
      await owner.execute(
        'INSERT INTO customers (id, name, email, created_at) VALUES (?, ?, ?, ?)',
        [customer.id, customer.name, customer.email, customer.created_at]
      );
    }

    // Product metadata is replicated; inventory is partitioned by product ID.
    for (const product of productRows) {
      for (const pool of pools) {
        await pool.execute(
          `INSERT INTO products (id, name, category, size, color, price, image_url, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE name=VALUES(name), category=VALUES(category),
           size=VALUES(size), color=VALUES(color), price=VALUES(price), image_url=VALUES(image_url)`,
          [product.id, product.name, product.category, product.size, product.color,
            product.price, product.image_url, product.created_at]
        );
      }
      const owner = pools[shardForProduct(product.id) - 1];
      await owner.execute(
        'INSERT INTO inventory (product_id, stock) VALUES (?, ?)',
        [product.id, inventoryMap.get(product.id) ?? 0]
      );
    }

    console.log('Distribusi data selesai.');
    for (let i = 0; i < pools.length; i++) {
      const [[customerCount]] = await pools[i].query('SELECT COUNT(*) AS total FROM customers');
      const [[inventoryCount]] = await pools[i].query('SELECT COUNT(*) AS total FROM inventory');
      const [[productCount]] = await pools[i].query('SELECT COUNT(*) AS total FROM products');
      console.log(`Shard ${i + 1}: customers=${customerCount.total}, products=${productCount.total}, inventory=${inventoryCount.total}`);
    }
  } catch (error) {
    console.error('Distribusi gagal:', error.message);
    process.exitCode = 1;
  } finally {
    await Promise.all(pools.map((pool) => pool.end()));
  }
}

run();
