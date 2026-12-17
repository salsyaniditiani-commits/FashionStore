const rupiah = (value) => new Intl.NumberFormat('id-ID', {
  style: 'currency', currency: 'IDR', maximumFractionDigits: 0
}).format(value);

async function loadProducts() {
  const grid = document.getElementById('product-grid');
  try {
    const response = await fetch('/products');
    if (!response.ok) throw new Error('API produk tidak tersedia');
    const result = await response.json();
    grid.innerHTML = result.data.map((product) => `
      <article class="product-card">
        <img src="${product.image_url || ''}" alt="${product.name}" loading="lazy">
        <div class="product-info">
          <div><h3>${product.name}</h3><p>${product.category} · ${product.size} · ${product.color} · Stok ${product.stock}</p></div>
          <span class="price">${rupiah(product.price)}</span>
        </div>
      </article>
    `).join('');
  } catch (error) {
    grid.innerHTML = '<p class="loading">Katalog belum terhubung. Jalankan Docker Compose dan backend sesuai README.</p>';
  }
}
loadProducts();
