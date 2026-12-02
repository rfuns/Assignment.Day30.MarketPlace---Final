# Alur Proses Website MarketPlace

Dokumen ini menjelaskan cara kerja aplikasi MarketPlace dari persiapan data, server, sampai setiap halaman di sisi pengguna. Semua penjelasan diambil dari kode di folder `server/` dan `src/`.

## 1. Gambaran Umum

MarketPlace adalah aplikasi toko online dengan dua bagian:

| Bagian | Teknologi | Lokasi | Port |
|---|---|---|---|
| Frontend (client) | React 19, React Router, Vite | `src/` | 5173 (default Vite) |
| Backend (API) | Node.js, Express 5, JWT | `server/` | 4000 |
| Database | File JSON lokal | `server/db.json` | - |

Ada dua peran pengguna:

- **buyer** (pembeli): melihat produk, memakai keranjang, melihat daftar pengguna.
- **seller** (penjual): semua yang bisa dilakukan buyer, ditambah mengelola produk (tambah, ubah, hapus) di Dashboard Seller.

```mermaid
flowchart LR
    B[Browser<br/>React + Vite :5173] -- "fetch /api/..." --> P[Proxy Vite]
    P -- "/api -> localhost:4000" --> S[Express API :4000]
    S -- "load() / save()" --> D[(server/db.json)]
    B -- "localStorage" --> L[(token, user, keranjang)]
```

## 2. Persiapan dan Menjalankan Aplikasi

### 2.1 Seed database (`npm run seed`)

File: `server/seed.js`

1. Mengambil data produk dan user dari `https://fakestoreapi.com` (`/products` dan `/users`).
2. Mengubah data user:
   - password di-hash dengan `hashPassword` (scrypt + salt acak), jadi tidak tersimpan sebagai teks biasa;
   - dua user pertama diberi role `seller`, sisanya `buyer`;
   - avatar diisi dari `i.pravatar.cc`.
3. Menulis hasilnya ke `server/db.json` dengan struktur `{ products: [...], users: [...] }`.

Jika `db.json` belum ada, server akan error dengan pesan agar menjalankan `npm run seed` lebih dulu (`server/db.js`).

### 2.2 Menjalankan (`npm run dev`)

Script `dev` memakai `concurrently` untuk menjalankan dua proses sekaligus:

- `npm run server` -> `node server/index.js` (API di port 4000)
- `npm run client` -> `vite` (frontend)

`vite.config.js` mengatur proxy: setiap request ke `/api` dari browser diteruskan ke `http://localhost:4000`. Karena itu frontend cukup memakai alamat relatif `/api` (lihat `BASE` di `src/api/client.js`) dan tidak butuh pengaturan CORS khusus.

## 3. Alur Start-up Frontend

File: `src/main.jsx`

```
index.html -> main.jsx
  BrowserRouter          (routing berbasis URL)
    AuthProvider         (state login: user, token)
      RanjangProvider    (state keranjang)
        App              (daftar route)
```

- `AuthProvider` membaca `marketplace_token` dan `marketplace_user` dari `localStorage`. Jika token ada, user langsung dianggap login (sesi bertahan setelah refresh).
- `RanjangProvider` membaca `marketplace_ranjang` dari `localStorage`, dan menyimpannya kembali setiap isi keranjang berubah. Jika masih ada data di kunci lama `marketplace_cart`, data itu dipindahkan sekali ke kunci baru lalu kunci lama dihapus.
- Semua halaman dibungkus komponen `Layout` (berisi `Navbar` dan area konten).

## 4. Peta Halaman dan Hak Akses

Didefinisikan di `src/App.jsx`.

| URL | Halaman | Akses |
|---|---|---|
| `/` | Home (daftar produk) | Publik |
| `/products/:id` | Detail produk | Publik |
| `/ranjang` | Keranjang (`/cart` dialihkan ke sini) | Publik |
| `/login` | Login | Publik |
| `/register` | Daftar | Publik |
| `/users` | Daftar pengguna | Wajib login |
| `/users/:id` | Detail pengguna | Wajib login |
| `/seller` | Dashboard Seller | Wajib login sebagai seller |
| `*` | Halaman tidak ditemukan | Publik |

### Cara `ProtectedRoute` bekerja

File: `src/components/ProtectedRoute.jsx`

```mermaid
flowchart TD
    A[Pengguna membuka halaman terlindungi] --> B{Sudah login?}
    B -- Tidak --> C["Redirect ke /login<br/>(menyimpan URL asal di state.from)"]
    B -- Ya --> D{Route butuh role?}
    D -- Tidak --> F[Tampilkan halaman]
    D -- Ya --> E{role user cocok?}
    E -- Ya --> F
    E -- Tidak --> G["Redirect ke /<br/>(pesan: Halaman ini hanya untuk seller)"]
```

Menu di Navbar (`src/components/Navbar.jsx`) juga menyesuaikan status login:

- Belum login: tombol **Login** dan **Daftar**.
- Sudah login: link **Pengguna**, sapaan "Hi, nama", tombol **Logout**.
- Seller: ditambah link **Dashboard Seller**.
- Link **Keranjang** menampilkan lencana jumlah item.

## 5. Alur Autentikasi

### 5.1 Registrasi

Halaman `src/pages/Register.jsx`, endpoint `POST /api/register` (juga tersedia sebagai `/api/auth/register`).

```mermaid
sequenceDiagram
    participant U as Pengguna
    participant F as Register.jsx
    participant A as AuthContext
    participant S as Server (index.js)
    participant D as db.json
    U->>F: Isi nama, email, password, peran, klik Daftar
    F->>A: register(form)
    A->>S: POST /api/register
    S->>S: Validasi email & password (min. 4 karakter)
    S->>D: Cek email/username sudah dipakai?
    alt Sudah dipakai
        S-->>A: 400 "Email atau username sudah terdaftar"
        A-->>F: error -> ditampilkan di Alert
    else Baru
        S->>S: hashPassword, buat user (role buyer atau seller)
        S->>D: save() user baru
        S-->>A: 201 { id, token, user }
        A->>A: simpan token & user ke localStorage, set state
        F->>U: Redirect ke /
    end
```

Detail penting:

- `username` diambil dari bagian sebelum `@` pada email jika tidak diisi.
- Role hanya `seller` jika form mengirim `seller`; selain itu `buyer`.
- User langsung login setelah daftar karena server mengembalikan token.

### 5.2 Login

Halaman `src/pages/Login.jsx`, endpoint `POST /api/auth/login` (juga `/api/login`).

1. Pengguna mengisi **Username atau Email** dan **Password**.
2. Frontend mengirim `{ username, password }`. Server menerima `email` atau `username` sebagai identitas.
3. Server mencari user yang email atau username-nya cocok, lalu memeriksa password dengan `verifyPassword` (scrypt + `timingSafeEqual`).
4. Gagal: status 400 dengan pesan `user not found or wrong password`. Pesan sengaja sama untuk user tidak ada dan password salah.
5. Berhasil: server membuat JWT lewat `signToken` (payload `sub` = id user, `role`; berlaku **12 jam**) dan mengembalikan `{ token, user }`. Field `password` dibuang oleh `publicUser`.
6. `AuthContext.persist` menyimpan token dan user ke `localStorage` lalu mengubah state. Pengguna diarahkan ke halaman asal (`state.from`) atau `/`.

Jika pengguna yang sudah login membuka `/login`, ia langsung diarahkan keluar (`<Navigate>`).

Akun demo (tertulis di halaman login): seller `johnd` / `m38rmF$`, pembeli `kevinryan` / `kev02937@`.

### 5.3 Pemeriksaan token di sisi server

File: `server/auth.js`

- `requireAuth`: membaca header `Authorization: Bearer <token>`, lalu `jwt.verify`. Tanpa token atau token tidak valid, server menjawab 401. Jika valid, isi token disimpan di `req.auth`.
- `requireSeller`: memeriksa `req.auth.role === 'seller'`. Jika bukan, server menjawab 403.

Frontend menempelkan header ini otomatis untuk request yang ditandai `auth: true` di `src/api/client.js`.

### 5.4 Validasi sesi dan logout

- Setiap kali state `user` terisi, `AuthContext` memanggil `GET /api/users/:id`. Jika server menjawab 401 (token kedaluwarsa atau tidak valid), pengguna otomatis di-logout.
- **Logout** (tombol di Navbar) menghapus token dan user dari `localStorage`, mengosongkan state, lalu kembali ke `/`. Keranjang tidak ikut terhapus.

## 6. Alur Halaman Home (`src/pages/Home.jsx`)

### 6.1 Urutan request saat pertama kali buka web

Perilaku network saat initial load dioptimasi agar **hanya satu request yang berjalan pertama kali**:

```mermaid
sequenceDiagram
    participant B as Browser
    participant S as Server
    B->>S: GET /api/products/categories
    S-->>B: ["men's clothing", "jewelery", ...]
    Note over B: categories selesai dimuat
    B->>S: GET /api/products
    S-->>B: [...semua produk]
    Note over B: Produk ditampilkan (pagination client-side)
```

- Request `GET /api/products/search?page=...` **tidak berjalan** saat initial load.
- `searchProducts` hanya dipanggil setelah pengguna berinteraksi (search, filter kategori, sort).
- Ini dikendalikan oleh flag `hasFilter`: jika tidak ada parameter `category`, `q`, `sort`, atau `page` di URL, maka digunakan `GET /api/products` biasa.

### 6.2 Strategi fetch produk

| Kondisi | Endpoint | Pagination |
|---|---|---|
| Pertama buka, tidak ada filter | `GET /api/products` | Client-side (slice 8 pertama) |
| Ada search / kategori / sort | `GET /api/products/search?...` | Server-side |

### 6.3 Fitur filter dan pencarian

- **Search box**: debounce 400 ms sebelum request dikirim.
- **Filter kategori**: tombol chip di bawah toolbar. Klik "Semua" tidak memerlukan login; klik kategori spesifik memerlukan login (lihat 6.5).
- **Sort Slider**: dua slider visual (Harga dan Rating) menggantikan dropdown.
- Semua pilihan filter disimpan di URL (`?category=...&q=...&sort=...&page=...`) sehingga bisa dibagikan via link dan tombol Back browser berfungsi.

### 6.4 Sort Slider (`src/components/SortSlider.jsx`)

Komponen pengganti dropdown "Urutkan" berupa dua slider range:

| Slider | Posisi kiri | Posisi tengah | Posisi kanan |
|---|---|---|---|
| 💰 Harga | Default | Termurah (`price-asc`) | Termahal (`price-desc`) |
| ⭐ Rating | Default | Terendah (`rating-asc`) | Tertinggi (`rating`) |

- Track fill berwarna memanjang ke kanan sesuai posisi slider.
- Badge di pojok kanan menampilkan label aktif dengan warna berbeda.
- Semakin ke kanan = harga semakin mahal / rating semakin tinggi.
- Server (`server/index.js`) mendukung nilai sort `price-asc`, `price-desc`, `rating-asc`, dan `rating`.

### 6.5 Proteksi tombol kategori

File: `src/pages/Home.jsx` — fungsi `handleCategoryClick`

```mermaid
flowchart TD
    A[User klik tombol kategori] --> B{Sudah login?}
    B -- Ya --> C[update URL dengan category yang dipilih]
    B -- Tidak --> D["Simpan URL tujuan (/?category=...) ke state.from"]
    D --> E[Redirect ke /login]
    E --> F[User login]
    F --> G[Redirect ke URL tujuan asal]
    G --> H[Halaman Home dengan kategori aktif]
```

- Tombol **Semua** bebas diklik tanpa login.
- Tombol kategori spesifik (Electronics, Jewelery, dll.) menampilkan ikon 🔒 saat belum login.
- Setelah login sukses, pengguna langsung diarahkan ke `/?category=...` yang semula dituju.

### 6.6 CategoryCarousel (`src/components/CategoryCarousel.jsx`)

Strip produk yang berjalan otomatis dari **kanan ke kiri** (marquee infinite), ditempatkan di antara search box dan tombol kategori dalam kolom kiri toolbar.

```
[ Search Box                         ] [ SortSlider          ]
[ CategoryCarousel (auto-scroll ←)   ] [   Harga   Rating    ]
[ Chips Kategori                                              ]
```

Cara kerja carousel:

- Menggunakan `requestAnimationFrame` dengan kecepatan 0.6px per frame.
- Item diduplikat (`[...items, ...items]`) — saat scroll mencapai setengah `scrollWidth`, posisi direset ke 0 → **loop seamless tanpa lompatan**.
- **Berhenti otomatis** saat di-hover (mouse enter/leave) dan saat touch.
- Konten **berganti otomatis** saat kategori aktif berubah (tombol kategori diklik).
- Fade overlay kiri-kanan menyembunyikan tepi untuk kesan infinite.
- Skeleton shimmer ditampilkan saat data sedang di-fetch.

| Kategori aktif | Isi carousel |
|---|---|
| Semua (default) | Semua produk via `GET /api/products` |
| Kategori spesifik | Produk kategori itu via `GET /api/products/category/:name` |

## 7. Alur Belanja (Pembeli)

### 7.1 Detail produk

File: `src/pages/ProductDetail.jsx`, endpoint `GET /api/products/:id`.

- Menampilkan gambar, kategori, judul, rating, harga, dan deskripsi.
- Jika id tidak ada, server menjawab 404 "Produk tidak ditemukan" dan halaman menampilkan pesan error serta tombol kembali.
- Pembeli memilih jumlah (minimal 1) lalu menekan **Tambah ke Keranjang**. Pesan "Ditambahkan ke keranjang." muncul selama 2 detik.

### 7.2 Keranjang

File: `src/context/RanjangContext.jsx` (hook `useRanjang`) dan `src/pages/Ranjang.jsx`.

Keranjang **hanya ada di browser** (tidak dikirim ke server), disimpan di `localStorage` dengan kunci `marketplace_ranjang`.

| Aksi | Perilaku |
|---|---|
| `add(product, qty)` | Jika produk sudah ada, jumlahnya ditambah; jika belum, ditambahkan sebagai item baru |
| `setQty(id, qty)` | Mengubah jumlah; jika jumlah kurang dari 1, item dihapus |
| `remove(id)` | Menghapus satu item |
| `clear()` | Mengosongkan keranjang |
| `count` | Total jumlah semua item (untuk lencana Navbar) |
| `total` | Jumlah dari `qty x harga` tiap item |

Di halaman `/ranjang`:

- Keranjang kosong: tampil pesan "Keranjang kosong" dan tombol **Mulai belanja**.
- Setiap item menampilkan gambar, nama (link ke detail), harga satuan, tombol − / +, tombol Hapus, dan subtotal.
- Panel **Ringkasan** menampilkan total. Tombol **Checkout** hanya simulasi: menampilkan `alert` lalu mengosongkan keranjang.
- Keranjang bisa dipakai tanpa login.

## 8. Alur Halaman Pengguna (Wajib Login)

### 8.1 Daftar pengguna

File: `src/pages/Users.jsx`, endpoint `GET /api/users?page=1&per_page=6` (butuh token).

- Server membagi data menjadi halaman berisi 6 user dan mengembalikan `{ page, per_page, total, total_pages, data }`.
- Frontend menampilkan kartu user (avatar, nama, email, lencana role) dan komponen paginasi.
- Nomor halaman disimpan di URL (`?page=2`). Password tidak pernah dikirim.

### 8.2 Detail pengguna

File: `src/pages/UserDetail.jsx`, endpoint `GET /api/users/:id` (butuh token).

Menampilkan avatar, nama, role, username, email, dan telepon. Jika id tidak ada, server menjawab 404.

## 9. Alur Dashboard Seller

File: `src/pages/Seller.jsx` dan `src/components/ProductForm.jsx`. Hanya bisa dibuka seller (dijaga `ProtectedRoute role="seller"` di frontend dan `requireSeller` di server).

```mermaid
flowchart TD
    A[Seller membuka /seller] --> B["Muat semua produk + kategori<br/>(GET /products, GET /products/categories)"]
    B --> C[Daftar produk, terbaru di atas]
    C --> D{Aksi}
    D -- "+ Produk baru" --> E[Form kosong]
    D -- Edit --> F[Form terisi data produk]
    D -- Hapus --> G[Konfirmasi window.confirm]
    E --> H["POST /api/products"]
    F --> I["PUT /api/products/:id"]
    G -- Ya --> J["DELETE /api/products/:id"]
    H --> K[Muat ulang daftar + pesan sukses]
    I --> K
    J --> K
```

### Tambah produk — `POST /api/products`

1. Seller mengisi nama, harga, kategori, URL gambar, dan deskripsi.
2. Server memvalidasi semua field wajib dan harga > 0. Jika gagal, status 400.
3. Produk baru dibuat dengan `id` = id terbesar + 1, rating awal `{ rate: 0, count: 0 }`, dan `sellerId` dari token.

### Ubah produk — `PUT /api/products/:id`

Validasi parsial: hanya field yang dikirim yang diperiksa dan diubah.

### Hapus produk — `DELETE /api/products/:id`

Dialog konfirmasi muncul sebelum penghapusan. Setelah berhasil, daftar dimuat ulang.

## 10. Ringkasan Endpoint API

Semua endpoint berada di bawah prefix `/api` (`server/index.js`).

| Metode | Endpoint | Akses | Fungsi |
|---|---|---|---|
| GET | `/products` | Publik | Semua produk (mendukung `?sort=desc` dan `?limit=`) |
| GET | `/products/search` | Publik | Filter + urut + paginasi. Query: `category`, `q`, `sort` (`price-asc`, `price-desc`, `rating-asc`, `rating`), `page`, `limit` (maks 50). Respons: `{ items, total, page, totalPages }` |
| GET | `/products/categories` | Publik | Daftar kategori unik |
| GET | `/products/category/:name` | Publik | Produk per kategori |
| GET | `/products/:id` | Publik | Satu produk |
| POST | `/products` | Seller | Tambah produk |
| PUT | `/products/:id` | Seller | Ubah produk |
| DELETE | `/products/:id` | Seller | Hapus produk |
| POST | `/auth/login`, `/login` | Publik | Login, mengembalikan token |
| POST | `/register`, `/auth/register` | Publik | Daftar, mengembalikan token |
| GET | `/users` | Login | Daftar user dengan paginasi |
| GET | `/users/:id` | Login | Satu user |

Penanganan error umum:

- Endpoint tidak ada: 404 `Endpoint tidak ditemukan`.
- Error tak terduga: 500 `Terjadi kesalahan pada server`.
- Server tidak bisa dihubungi: pesan "Tidak dapat terhubung ke server. Pastikan `npm run dev` berjalan."

## 11. Data yang Disimpan di Browser

| Kunci `localStorage` | Isi | Dibuat / dihapus |
|---|---|---|
| `marketplace_token` | JWT | Dibuat saat login/daftar, dihapus saat logout |
| `marketplace_user` | Data user (tanpa password) | Sama seperti token |
| `marketplace_ranjang` | Daftar `{ product, qty }` | Diperbarui tiap perubahan, dihapus saat `clear()` atau checkout |

## 12. Riwayat Perubahan

Bagian ini mencatat semua modifikasi yang dilakukan setelah versi awal proyek.

---

### [Perubahan 1] Optimasi Request Network saat Initial Load

**File:** `src/pages/Home.jsx`

**Masalah:** Saat pertama kali buka web, dua request berjalan bersamaan — `GET /api/products/categories` dan `GET /api/products/search?page=...`.

**Solusi:** Pisahkan strategi fetch berdasarkan `hasFilter`:
- Jika tidak ada filter aktif di URL → gunakan `GET /api/products` (satu request, tidak ada `search?page`).
- Jika ada filter → gunakan `GET /api/products/search?...`.

Request produk pertama hanya berjalan setelah pengguna berinteraksi (search, klik kategori, sort). Di network tab, saat pertama buka hanya `categories` yang muncul, kemudian `products` biasa — `search?page` tidak muncul sama sekali di awal.

---

### [Perubahan 2] Sort Slider menggantikan Dropdown Urutkan

**File baru:** `src/components/SortSlider.jsx`, `src/components/SortSlider.module.css`

**File diubah:** `src/pages/Home.jsx`, `src/pages/Home.module.css`, `server/index.js`

**Deskripsi:** Dropdown "Urutkan" diganti dengan dua slider visual:

- **Slider Harga** (`💰`): geser kiri = Default → tengah = Termurah → kanan = Termahal.
- **Slider Rating** (`⭐`): geser kiri = Default → tengah = Terendah → kanan = Tertinggi.

Track fill berwarna memanjang ke kanan sesuai posisi. Badge label muncul di pojok kanan setiap slider.

Server juga diperbarui untuk mendukung nilai sort baru `rating-asc` (rating terendah) di endpoint `GET /api/products/search`.

---

### [Perubahan 3] CategoryCarousel — Strip Produk Auto-Scroll

**File baru:** `src/components/CategoryCarousel.jsx`, `src/components/CategoryCarousel.module.css`

**File diubah:** `src/pages/Home.jsx`, `src/pages/Home.module.css`

**Deskripsi:** Ruang kosong di antara search box dan tombol kategori diisi dengan carousel horizontal yang berjalan otomatis dari **kanan ke kiri**.

Layout toolbar menjadi dua kolom:
- Kolom kiri: search box + CategoryCarousel (carousel).
- Kolom kanan: SortSlider.

Carousel menampilkan produk sesuai kategori yang sedang aktif. Jika tidak ada kategori (Semua), menampilkan semua produk. Carousel berhenti saat di-hover. Loop seamless menggunakan duplikasi item dan reset posisi `transform`.

---

### [Perubahan 4] Proteksi Tombol Kategori — Wajib Login

**File diubah:** `src/pages/Home.jsx`, `src/pages/Home.module.css`

**Deskripsi:** Tombol kategori spesifik (selain "Semua") sekarang memerlukan login.

Alur:
1. User belum login → klik kategori → disimpan URL tujuan (`/?category=...`) ke `state.from` → redirect ke `/login`.
2. Login sukses → `Login.jsx` membaca `state.from` → redirect ke URL tujuan asal → halaman Home terbuka dengan kategori yang diminta sudah aktif.

Penanda visual: ikon 🔒 muncul di tiap tombol kategori saat user belum login. Tooltip juga ditampilkan.

Tombol **Semua** tetap bebas tanpa login.

---

### [Perubahan 5] Proteksi Box Produk — Wajib Login untuk Semua Kategori

**File diubah:** `src/components/ProductCard.jsx`, `src/components/ProductCard.module.css`

**Deskripsi:** Semua box produk (termasuk saat kategori "Semua" aktif) tidak bisa diklik jika belum login.

Dua titik interaksi yang diproteksi:

| Interaksi | Perilaku saat belum login |
|---|---|
| Klik gambar/judul/area kartu | `e.preventDefault()` → redirect ke `/login` dengan `state.from = /products/:id` |
| Tombol "+ Keranjang" | Redirect ke `/login` dengan `state.from = /products/:id` |

Penanda visual:
- **Overlay gelap** muncul di atas gambar produk saat di-hover, menampilkan ikon 🔒 di tengah.
- Tombol berubah teks menjadi **"🔒 Login untuk Beli"** saat belum login.

Setelah login sukses, pengguna diarahkan ke halaman detail produk yang semula dituju (`/products/:id`).

---

### [Perubahan 6] ThemeToggle — Tampilan Dua Opsi Light & Dark

**File diubah:** `src/components/ThemeToggle.jsx`, `src/components/ThemeToggle.module.css`

**Deskripsi:** Tombol tunggal "🌙 Dark / ☀️ Light" diganti menjadi dua opsi berdampingan dengan tickmark:

```
☑ 🌞 Light    ☐ 🌙 Dark   ← saat mode Light aktif
☐ 🌞 Light    ☑ 🌙 Dark   ← saat mode Dark aktif
```

- Tickmark `☑` berwarna `--color-primary` (oranye) = opsi yang sedang aktif.
- Tickmark `☐` berwarna `--color-muted` (abu) = opsi yang tidak aktif.
- Klik salah satu langsung menerapkan tema dan menyimpan pilihan ke `localStorage`.
- Tidak ada tombol "toggle" — setiap opsi adalah pilihan eksplisit.

---

### [Perubahan 7] Proteksi Klik Produk di CategoryCarousel — Wajib Login

**File diubah:** `src/components/CategoryCarousel.jsx`

**Deskripsi:** Produk yang tampil di carousel (`CategoryCarousel`) sekarang memerlukan login untuk diklik. Tidak ada ikon 🔒 atau overlay di gambar carousel — tampilan tetap bersih.

Perubahan teknis:
- `<Link>` diganti `<a>` biasa dengan handler `onClick`.
- Handler `handleCardClick(e, productId)` memeriksa `isAuthenticated`:
  - Sudah login → navigasi berjalan normal ke `/products/:id`.
  - Belum login → `e.preventDefault()` + `navigate('/login', { state: { from: '/products/:id' } })`.

| Kondisi | Klik produk di carousel |
|---|---|
| Sudah login | Langsung masuk ke `/products/:id` |
| Belum login | Redirect ke `/login`, setelah login diarahkan ke `/products/:id` |

---

## 13. Catatan Teknis

- Seluruh data (produk dan user) disimpan di satu file JSON yang dibaca dan ditulis penuh setiap request. Cukup untuk belajar atau demo, tetapi tidak cocok untuk banyak pengguna bersamaan.
- Secret JWT bawaan adalah `marketplace-dev-secret`. Untuk produksi, set environment variable `JWT_SECRET`.
- Keranjang dan checkout tidak melibatkan server, sehingga tidak ada riwayat pesanan.
- Registrasi mengizinkan siapa pun memilih role `seller`.
- Folder `dist/` (hasil `npm run build`) tidak dipakai saat pengembangan.
