
const mysql = require('mysql2/promise');

const common = {
  user: process.env.DB_USER || 'fashion',
  password: process.env.DB_PASSWORD || 'fashionpass',
  database: 'fashionstore',
  waitForConnections: true,
  connectionLimit: 5,
  allowPublicKeyRetrieval: true
};

const sourcePools = [1, 2, 3].map((n) =>
  mysql.createPool({
    ...common,
    host: process.env[`DB_HOST_${n}`] || '127.0.0.1',
    port: Number(process.env[`DB_PORT_${n}`] || (3306 + n))
  })
);

const targetPools = [1, 2, 3].map((n) =>
  mysql.createPool({
    ...common,
    database: 'fashionstore_bench',
    host: process.env[`DB_HOST_${n}`] || '127.0.0.1',
    port: Number(process.env[`DB_PORT_${n}`] || (3306 + n))
  })
);

async function prepareBenchmark(shardCount) {
  if (![1, 2, 3].includes(shardCount)) {
    throw new Error('Jumlah shard harus 1, 2, atau 3.');
  }

  console.log(`\nMenyiapkan benchmark ${shardCount} shard...`);

  // Ambil seluruh data pelanggan dari database utama.
  const customerResults = await Promise.all(
    sourcePools.map((pool) =>
      pool.query('SELECT id, name, email, created_at FROM customers')
    )
  );

  const customers = customerResults.flatMap(([rows]) => rows);

  // Katalog produk sama pada ketiga shard.
  const [products] = await sourcePools[0].query(
    `SELECT id, name, category, size, color, price,
            image_url, created_at
     FROM products ORDER BY id`
  );

  // Ambil seluruh inventory dari ketiga shard.
  const inventoryResults = await Promise.all(
    sourcePools.map((pool) =>
      pool.query('SELECT product_id, stock FROM inventory')
    )
  );

  const inventory = inventoryResults.flatMap(([rows]) => rows);

  // Bersihkan hanya tabel database benchmark.
  for (const pool of targetPools) {
    await pool.query('DELETE FROM customers');
    await pool.query('DELETE FROM inventory');
    await pool.query('DELETE FROM products');
  }

  // Distribusikan pelanggan dan inventory.
  for (let i = 0; i < shardCount; i++) {
    const customerRows = customers
      .filter((item) => Number(item.id) % shardCount === i)
      .map((item) => [
        item.id, item.name, item.email, item.created_at
      ]);

    const inventoryRows = inventory
      .filter((item) => Number(item.product_id) % shardCount === i)
      .map((item) => [item.product_id, item.stock]);

    if (customerRows.length) {
      await targetPools[i].query(
        'INSERT INTO customers (id, name, email, created_at) VALUES ?',
        [customerRows]
      );
    }

    if (inventoryRows.length) {
      await targetPools[i].query(
        'INSERT INTO inventory (product_id, stock) VALUES ?',
        [inventoryRows]
      );
    }

    // Replikasi katalog ke setiap shard aktif.
    const productRows = products.map((item) => [
      item.id,
      item.name,
      item.category,
      item.size,
      item.color,
      item.price,
      item.image_url,
      item.created_at
    ]);

    if (productRows.length) {
      await targetPools[i].query(
        `INSERT INTO products
         (id, name, category, size, color, price,
          image_url, created_at) VALUES ?`,
        [productRows]
      );
    }
  }

  console.log('\nPersiapan benchmark berhasil!');
  console.log(`Jumlah pelanggan: ${customers.length}`);
  console.log(`Jumlah produk: ${products.length}`);
  console.log(`Jumlah inventory: ${inventory.length}`);

  for (let i = 0; i < 3; i++) {
    const [[customerCount]] = await targetPools[i].query(
      'SELECT COUNT(*) AS total FROM customers'
    );

    const [[inventoryCount]] = await targetPools[i].query(
      'SELECT COUNT(*) AS total FROM inventory'
    );

    const [[productCount]] = await targetPools[i].query(
      'SELECT COUNT(*) AS total FROM products'
    );

    console.log(
      `Shard ${i + 1}: pelanggan=${customerCount.total}, ` +
      `produk=${productCount.total}, inventory=${inventoryCount.total}`
    );
  }
}

async function main() {
  const shardCount = Number(process.argv[2] || 3);

  try {
    await prepareBenchmark(shardCount);
  } catch (error) {
    console.error('\nGagal menyiapkan benchmark:', error.message);
    process.exitCode = 1;
  } finally {
    await Promise.all([
      ...sourcePools.map((pool) => pool.end()),
      ...targetPools.map((pool) => pool.end())
    ]);
  }
}

main();
