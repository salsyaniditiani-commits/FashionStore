
const mysql = require('mysql2/promise');

const shardCount = Number(process.env.SHARD_COUNT || 3);

if (![1, 2, 3].includes(shardCount)) {
  throw new Error('SHARD_COUNT harus bernilai 1, 2, atau 3.');
}

const common = {
  user: process.env.DB_USER || 'fashion',
  password: process.env.DB_PASSWORD || 'fashionpass',
  database: process.env.DB_NAME || 'fashionstore',
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
  allowPublicKeyRetrieval: true
};

// Membuat koneksi hanya ke shard yang sedang digunakan.
const pools = Array.from({ length: shardCount }, (_, index) => {
  const n = index + 1;

  return mysql.createPool({
    ...common,
    host: process.env[`DB_HOST_${n}`] || '127.0.0.1',
    port: Number(process.env[`DB_PORT_${n}`] || (3306 + n))
  });
});

// Menentukan shard berdasarkan ID pelanggan.
function shardForCustomer(customerId) {
  return (Number(customerId) % shardCount) + 1;
}

// Menentukan shard berdasarkan ID produk.
function shardForProduct(productId) {
  return (Number(productId) % shardCount) + 1;
}

module.exports = {
  pools,
  shardCount,
  shardForCustomer,
  shardForProduct
};
