# FashionStore — Web Toko Baju dengan Database Terdistribusi

FashionStore adalah aplikasi demo toko pakaian menggunakan HTML, CSS, JavaScript, Node.js, Express, MySQL 8.4, dan Docker Compose.

## Fitur
- Katalog produk pada halaman utama.
- Panel admin `/admin.html` dengan CRUD produk dan pelanggan.
- Tiga database MySQL (3 shard).
- Fragmentasi horizontal pelanggan berdasarkan `customer_id`: `(id % 3) + 1`.
- Replikasi metadata katalog produk ke seluruh shard; stok inventori ditempatkan pada shard berdasarkan `product_id`.
- Single-shard query, scatter-gather, dan agregasi pelanggan lintas shard.
- Contoh transaksi Saga pemesanan: reservasi stok kemudian simpan pesanan, dengan kompensasi stok jika penyimpanan pesanan gagal.

> Panel admin ini untuk demo lokal akademik dan belum memiliki autentikasi. Jangan dipublikasikan ke internet sebagai panel produksi.

## Prasyarat
- Node.js dan npm
- Docker Desktop dengan Docker Compose
- VS Code (opsional)

## 1. Persiapan
Jalankan dari folder proyek:

```powershell
npm install
Copy-Item .env.example .env
```

Jika `.env` sudah ada dan koneksi sebelumnya berhasil, jangan menimpanya.

## 2. Jalankan database
Pastikan Docker Desktop berjalan:

```powershell
docker compose up -d
docker compose ps
```

Tunggu sampai `fashion-shard1`, `fashion-shard2`, dan `fashion-shard3` berstatus `healthy`.

## 3. Distribusikan data yang sudah ada (jalankan satu kali)
Versi awal proyek menaruh data contoh pelanggan dan stok pada semua shard. Skrip berikut merapikan data yang ada tanpa menghapus tabel `orders` atau `saga_log`:
- pelanggan dipindahkan ke shard pemiliknya;
- metadata produk disalin ke semua shard;
- stok inventori dipindahkan ke shard pemilik produk.

```powershell
npm run distribute
```

Periksa distribusi:
```powershell
docker exec -it fashion-shard1 mysql -ufashion -pfashionpass fashionstore -e "SELECT id,name FROM customers ORDER BY id; SELECT product_id,stock FROM inventory ORDER BY product_id;"
docker exec -it fashion-shard2 mysql -ufashion -pfashionpass fashionstore -e "SELECT id,name FROM customers ORDER BY id; SELECT product_id,stock FROM inventory ORDER BY product_id;"
docker exec -it fashion-shard3 mysql -ufashion -pfashionpass fashionstore -e "SELECT id,name FROM customers ORDER BY id; SELECT product_id,stock FROM inventory ORDER BY product_id;"
```

Jangan jalankan `docker compose down -v`; perintah itu menghapus volume database.

## 4. Jalankan backend
```powershell
npm run dev
```
Biarkan terminal tetap terbuka.

Buka:
- Toko: http://localhost:3000
- Panel CRUD: http://localhost:3000/admin.html
- Status database: http://localhost:3000/health

## 5. Endpoint API

### Query dan distribusi
- `GET /customers/:id` — single-shard query berdasarkan customer ID.
- `GET /customers` — scatter-gather dari tiga shard.
- `GET /products` — katalog produk; stok dibaca dari shard pemilik product ID.
- `GET /stats/customers` — agregasi jumlah pelanggan per shard.
- `GET /health` — status ketiga shard.

### CRUD pelanggan
- `POST /admin/customers` — tambah pelanggan; ID dibuat otomatis dan data masuk ke shard pemilik.
- `PUT /admin/customers/:id` — ubah pelanggan pada shard pemilik.
- `DELETE /admin/customers/:id` — hapus pelanggan dari shard pemilik.

### CRUD produk
- `POST /admin/products` — tambah metadata produk ke ketiga replika dan stok ke shard pemilik.
- `PUT /admin/products/:id` — ubah metadata produk pada ketiga replika dan stok pada shard pemilik.
- `DELETE /admin/products/:id` — hapus metadata dari ketiga replika dan stok dari shard pemilik.

### Saga
- `POST /orders` — membuat pesanan dengan alur Saga sederhana.

Contoh PowerShell:
```powershell
Invoke-RestMethod -Method Post -Uri http://localhost:3000/orders `
  -ContentType "application/json" `
  -Body '{"customerId":7,"productId":1,"quantity":1}'
```

## 6. Benchmark Autocannon
```powershell
npx autocannon -c 20 -d 15 http://localhost:3000/customers/7
npx autocannon -c 20 -d 15 http://localhost:3000/customers
npx autocannon -c 20 -d 15 http://localhost:3000/products
```
Catat Req/Sec, Latency Avg, dan Latency p99. Ulangi dengan konfigurasi 1, 2, dan 3 shard yang terdefinisi. Jangan mengarang hasil pengukuran.

## 7. Simulasi kegagalan node
```powershell
docker stop fashion-shard2
Invoke-RestMethod http://localhost:3000/health
Invoke-RestMethod http://localhost:3000/customers
docker start fashion-shard2
```
Catat endpoint yang tetap/berhenti berfungsi dan jelaskan trade-off CAP/PACELC berdasarkan hasil aktual.

## 8. Catatan desain dan batasan
- Customer ID menentukan shard pelanggan dengan `(id % 3) + 1`.
- Metadata katalog produk direplikasi ke semua shard agar halaman katalog tetap bisa membaca satu salinan.
- Stok inventori hanya disimpan pada shard `(product_id % 3) + 1`.
- CRUD produk memperbarui metadata replika secara berurutan/paralel melalui API; untuk produksi perlu transaksi distribusi yang lebih kuat, retry, dan rekonsiliasi jika satu shard gagal.
- Saga ini adalah contoh akademik sederhana. Untuk produksi perlu idempotency key, outbox, retry, dan proses kompensasi yang tahan kegagalan.
- Tidak ada autentikasi admin. Aplikasi ini untuk demo lokal.
- Perbandingan 1/2/3 shard, uji kegagalan, benchmark, analisis CAP/PACELC, laporan PDF, repository, dan video tetap harus diselesaikan sebagai bagian tugas.

## 9. Reset database (opsional dan destruktif)
PERHATIAN: menghapus seluruh data database lokal:
```powershell
docker compose down -v
docker compose up -d
```
