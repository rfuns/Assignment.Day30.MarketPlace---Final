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

## 6. Alur Belanja (Pembeli)

### 6.1 Home: melihat, mencari, memfilter produk

File: `src/pages/Home.jsx`

1. Saat halaman dibuka, frontend memanggil `GET /api/products/categories` untuk membuat tombol kategori.
2. Daftar produk diambil dari `GET /api/products/search?category=&q=&sort=&page=&limit=8`. Filter kategori, pencarian, pengurutan, dan paginasi dikerjakan **di server**; server mengembalikan `{ items, total, page, totalPages }` untuk halaman yang diminta.
3. Request diulang setiap kategori, kata kunci, urutan, atau halaman berubah:
   - cari: judul produk mengandung kata kunci (tidak peka huruf besar/kecil). Kolom pencarian memakai **debounce 400 ms** (`DEBOUNCE_MS` di `Home.jsx`), jadi request baru dikirim setelah pengguna berhenti mengetik, bukan tiap huruf;
   - urutkan: harga termurah, harga termahal, rating tertinggi;
   - paginasi: 8 produk per halaman; nomor halaman di luar batas dikoreksi server ke halaman terakhir;
   - selama data dimuat ulang, daftar lama tetap tampil dengan opacity 50% (spinner penuh hanya pada pemuatan pertama).
4. Semua pilihan filter disimpan di parameter URL (`?category=...&q=...&sort=...&page=...`). Artinya filter bisa dibagikan lewat link, dan tombol Back browser berfungsi. Mengubah filter apa pun mereset halaman ke 1.
5. Jika tidak ada hasil, muncul pesan kosong dengan tombol **Reset filter**.
6. Jika pengguna dialihkan dari halaman seller karena bukan seller, pesan penolakan ditampilkan di bagian atas Home.

### 6.2 Detail produk

File: `src/pages/ProductDetail.jsx`, endpoint `GET /api/products/:id`.

- Menampilkan gambar, kategori, judul, rating, harga, dan deskripsi.
- Jika id tidak ada, server menjawab 404 "Produk tidak ditemukan" dan halaman menampilkan pesan error serta tombol kembali.
- Pembeli memilih jumlah (minimal 1) lalu menekan **Tambah ke Keranjang**. Pesan "Ditambahkan ke keranjang." muncul selama 2 detik.

### 6.3 Keranjang

File: `src/context/RanjangContext.jsx` (hook `useRanjang`) dan `src/pages/Ranjang.jsx` (CSS: `Ranjang.module.css`).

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
- Panel **Ringkasan** menampilkan total. Tombol **Checkout** hanya simulasi: menampilkan `alert` "Checkout simulasi berhasil" lalu mengosongkan keranjang. Tidak ada pembayaran, pesanan, atau pengurangan stok.
- Keranjang bisa dipakai tanpa login.

## 7. Alur Halaman Pengguna (Wajib Login)

### 7.1 Daftar pengguna

File: `src/pages/Users.jsx`, endpoint `GET /api/users?page=1&per_page=6` (butuh token).

- Server membagi data menjadi halaman berisi 6 user dan mengembalikan `{ page, per_page, total, total_pages, data }`. Nomor halaman yang di luar batas dikoreksi otomatis.
- Frontend menampilkan kartu user (avatar, nama, email, lencana role) dan komponen paginasi. Nomor halaman disimpan di URL (`?page=2`).
- Password tidak pernah dikirim (dibuang oleh `publicUser`).

### 7.2 Detail pengguna

File: `src/pages/UserDetail.jsx`, endpoint `GET /api/users/:id` (butuh token).

Menampilkan avatar, nama, role, username, email, dan telepon. Jika id tidak ada, server menjawab 404 dan halaman menampilkan pesan error.

## 8. Alur Dashboard Seller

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

1. Seller mengisi nama, harga (USD), kategori (ada saran dari kategori yang sudah ada), URL gambar, dan deskripsi.
2. Server memvalidasi (`validateProduct`): semua field wajib diisi dan harga harus lebih dari 0. Jika gagal, status 400 dengan daftar pesan error, yang ditampilkan di form.
3. Server membuat produk baru dengan `id` = id terbesar + 1, `rating` awal `{ rate: 0, count: 0 }`, dan `sellerId` dari token. Produk disimpan ke `db.json` dan server menjawab 201.

### Ubah produk — `PUT /api/products/:id`

- Validasi bersifat parsial: hanya field yang dikirim yang diperiksa dan diubah.
- Jika id tidak ditemukan, server menjawab 404.

### Hapus produk — `DELETE /api/products/:id`

- Muncul dialog konfirmasi. Jika disetujui, produk dihapus dari `db.json` dan daftar dimuat ulang.

Setelah tiap aksi berhasil, muncul pesan sukses ("Produk ditambahkan.", "Produk diperbarui.", "Produk dihapus.") dan produk baru langsung terlihat di Home.

## 9. Ringkasan Endpoint API

Semua endpoint berada di bawah prefix `/api` (`server/index.js`).

| Metode | Endpoint | Akses | Fungsi |
|---|---|---|---|
| GET | `/products` | Publik | Semua produk (mendukung `?sort=desc` dan `?limit=`) |
| GET | `/products/search` | Publik | Filter + urut + paginasi di server. Query: `category`, `q`, `sort` (`price-asc`, `price-desc`, `rating`), `page`, `limit` (maks 50). Respons: `{ items, total, page, totalPages }` |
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

- Endpoint yang tidak ada: 404 `Endpoint tidak ditemukan`.
- Error tak terduga di server: 500 `Terjadi kesalahan pada server`.
- Server tidak bisa dihubungi: frontend menampilkan "Tidak dapat terhubung ke server. Pastikan "npm run dev" berjalan."

## 10. Data yang Disimpan di Browser

| Kunci `localStorage` | Isi | Dibuat / dihapus |
|---|---|---|
| `marketplace_token` | JWT | Dibuat saat login/daftar, dihapus saat logout |
| `marketplace_user` | Data user (tanpa password) | Sama seperti token |
| `marketplace_ranjang` | Daftar `{ product, qty }` | Diperbarui tiap perubahan, dihapus saat `clear()` atau checkout |

## 11. Catatan Teknis

- Seluruh data (produk dan user) disimpan di satu file JSON yang dibaca dan ditulis penuh setiap request. Cukup untuk belajar atau demo, tetapi tidak cocok untuk banyak pengguna bersamaan.
- Secret JWT bawaan adalah `marketplace-dev-secret`. Untuk produksi, set environment variable `JWT_SECRET`.
- Keranjang dan checkout tidak melibatkan server, sehingga tidak ada riwayat pesanan.
- Registrasi mengizinkan siapa pun memilih role `seller`.
- Folder `dist/` (hasil `npm run build`) tidak dipakai saat pengembangan.
