const rupiah = (value) => new Intl.NumberFormat('id-ID', {
  style: 'currency', currency: 'IDR', maximumFractionDigits: 0
}).format(Number(value || 0));

const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[char]));

const notice = document.getElementById('notice');
function showNotice(message, isError = false) {
  notice.textContent = message;
  notice.className = isError ? 'notice error' : 'notice';
  notice.hidden = false;
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

async function api(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) }
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || result.message || 'Permintaan gagal');
  return result;
}

let products = [];
let customers = [];

async function loadProducts() {
  const result = await api('/products');
  products = result.data || [];
  document.getElementById('products-body').innerHTML = products.map((p) => `
    <tr>
      <td>${p.id}</td><td>${escapeHtml(p.name)}</td><td>${escapeHtml(p.category)}</td>
      <td>${rupiah(p.price)}</td><td>${p.stock}</td><td>Shard ${p.inventoryShard}</td>
      <td><button class="action-btn edit-btn" data-edit-product="${p.id}">Edit</button>
      <button class="action-btn delete-btn" data-delete-product="${p.id}">Hapus</button></td>
    </tr>`).join('') || '<tr><td colspan="7">Belum ada produk.</td></tr>';
}

async function loadCustomers() {
  const result = await api('/customers');
  customers = result.data || [];
  document.getElementById('customers-body').innerHTML = customers.map((c) => `
    <tr><td>${c.id}</td><td>${escapeHtml(c.name)}</td><td>${escapeHtml(c.email)}</td>
    <td>Shard ${(Number(c.id) % 3) + 1}</td>
    <td><button class="action-btn edit-btn" data-edit-customer="${c.id}">Edit</button>
    <button class="action-btn delete-btn" data-delete-customer="${c.id}">Hapus</button></td></tr>
  `).join('') || '<tr><td colspan="5">Belum ada pelanggan.</td></tr>';
}

function openForm(type, item = null) {
  const form = document.getElementById(`${type}-form`);
  form.hidden = false;
  form.reset();
  form.elements.id.value = item?.id || '';
  document.getElementById(`${type}-form-title`).textContent =
    `${item ? 'Edit' : 'Tambah'} ${type === 'product' ? 'Produk' : 'Pelanggan'}`;
  if (item) {
    for (const [key, value] of Object.entries(item)) {
      if (form.elements[key]) form.elements[key].value = value ?? '';
    }
  }
  form.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

document.getElementById('new-product').addEventListener('click', () => openForm('product'));
document.getElementById('new-customer').addEventListener('click', () => openForm('customer'));

document.querySelectorAll('[data-cancel]').forEach((button) => {
  button.addEventListener('click', () => {
    const form = document.getElementById(`${button.dataset.cancel}-form`);
    form.reset(); form.hidden = true;
  });
});

document.getElementById('product-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = Object.fromEntries(new FormData(form).entries());
  const id = data.id; delete data.id;
  data.price = Number(data.price); data.stock = Number(data.stock);
  try {
    await api(id ? `/admin/products/${id}` : '/admin/products', {
      method: id ? 'PUT' : 'POST', body: JSON.stringify(data)
    });
    form.hidden = true; form.reset();
    await loadProducts();
    showNotice(id ? 'Produk berhasil diperbarui.' : 'Produk berhasil ditambahkan.');
  } catch (error) { showNotice(error.message, true); }
});

document.getElementById('customer-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = Object.fromEntries(new FormData(form).entries());
  const id = data.id; delete data.id;
  try {
    await api(id ? `/admin/customers/${id}` : '/admin/customers', {
      method: id ? 'PUT' : 'POST', body: JSON.stringify(data)
    });
    form.hidden = true; form.reset();
    await loadCustomers();
    showNotice(id ? 'Pelanggan berhasil diperbarui.' : 'Pelanggan berhasil ditambahkan.');
  } catch (error) { showNotice(error.message, true); }
});

document.addEventListener('click', async (event) => {
  const editProduct = event.target.closest('[data-edit-product]');
  const deleteProduct = event.target.closest('[data-delete-product]');
  const editCustomer = event.target.closest('[data-edit-customer]');
  const deleteCustomer = event.target.closest('[data-delete-customer]');
  try {
    if (editProduct) openForm('product', products.find((p) => p.id === Number(editProduct.dataset.editProduct)));
    if (editCustomer) openForm('customer', customers.find((c) => c.id === Number(editCustomer.dataset.editCustomer)));
    if (deleteProduct) {
      const id = Number(deleteProduct.dataset.deleteProduct);
      if (!confirm('Hapus produk ini dari seluruh replika katalog?')) return;
      await api(`/admin/products/${id}`, { method: 'DELETE' });
      await loadProducts(); showNotice('Produk berhasil dihapus.');
    }
    if (deleteCustomer) {
      const id = Number(deleteCustomer.dataset.deleteCustomer);
      if (!confirm('Yakin ingin menghapus pelanggan ini?')) return;
      await api(`/admin/customers/${id}`, { method: 'DELETE' });
      await loadCustomers(); showNotice('Pelanggan berhasil dihapus.');
    }
  } catch (error) { showNotice(error.message, true); }
});

Promise.all([loadProducts(), loadCustomers()]).catch((error) => showNotice(error.message, true));
