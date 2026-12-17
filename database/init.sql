CREATE TABLE IF NOT EXISTS customers (
  id INT PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  email VARCHAR(150) NOT NULL UNIQUE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS products (
  id INT PRIMARY KEY,
  name VARCHAR(150) NOT NULL,
  category VARCHAR(80) NOT NULL,
  size VARCHAR(20) NOT NULL,
  color VARCHAR(40) NOT NULL,
  price DECIMAL(12,2) NOT NULL,
  image_url VARCHAR(500),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS inventory (
  product_id INT PRIMARY KEY,
  stock INT NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS orders (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  customer_id INT NOT NULL,
  product_id INT NOT NULL,
  quantity INT NOT NULL,
  total DECIMAL(12,2) NOT NULL,
  status VARCHAR(30) NOT NULL DEFAULT 'PENDING',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS saga_log (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  saga_id VARCHAR(80) NOT NULL,
  step_name VARCHAR(80) NOT NULL,
  status VARCHAR(30) NOT NULL,
  detail TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

INSERT IGNORE INTO products (id, name, category, size, color, price, image_url) VALUES
(1, 'Kaos Basic Cotton', 'Atasan', 'M', 'Putih', 79000, 'https://images.unsplash.com/photo-1521572163474-6864f9cf17ab?w=800'),
(2, 'Hoodie Everyday', 'Outerwear', 'L', 'Hitam', 189000, 'https://images.unsplash.com/photo-1556821840-3a63f95609a7?w=800'),
(3, 'Kemeja Casual', 'Atasan', 'L', 'Biru', 149000, 'https://images.unsplash.com/photo-1598033129183-c4f50c736f10?w=800'),
(4, 'Celana Relaxed Fit', 'Bawahan', 'M', 'Cream', 169000, 'https://images.unsplash.com/photo-1542272604-787c3835535d?w=800'),
(5, 'Sweater Knit', 'Outerwear', 'M', 'Abu-abu', 199000, 'https://images.unsplash.com/photo-1576566588028-4147f3842f27?w=800'),
(6, 'Dress Minimalis', 'Dress', 'S', 'Hitam', 219000, 'https://images.unsplash.com/photo-1595777457583-95e059d581b8?w=800');

INSERT IGNORE INTO inventory (product_id, stock) VALUES
(1, 25), (2, 15), (3, 20), (4, 18), (5, 12), (6, 10);

INSERT IGNORE INTO customers (id, name, email) VALUES
(1, 'Andi', 'andi@example.com'),
(2, 'Budi', 'budi@example.com'),
(3, 'Citra', 'citra@example.com'),
(4, 'Dewi', 'dewi@example.com'),
(5, 'Eka', 'eka@example.com'),
(6, 'Fajar', 'fajar@example.com'),
(7, 'Gita', 'gita@example.com'),
(8, 'Hana', 'hana@example.com'),
(9, 'Indra', 'indra@example.com');
