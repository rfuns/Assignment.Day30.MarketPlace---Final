import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { api } from '../api/client'
import Alert from '../components/Alert'
import Field from '../components/Field'
import PageHeader from '../components/PageHeader'
import Pagination from '../components/Pagination'
import ProductCard from '../components/ProductCard'
import Spinner from '../components/Spinner'
import Button from '../components/Button'
import SortSlider from '../components/SortSlider'
import CategoryCarousel from '../components/CategoryCarousel'
import { useAuth } from '../context/AuthContext'
import { capitalize, cx } from '../utils/format'
import styles from './Home.module.css'

const PER_PAGE = 8
const DEBOUNCE_MS = 400

export default function Home() {
  const [params, setParams] = useSearchParams()
  const location = useLocation()
  const navigate = useNavigate()
  const { isAuthenticated } = useAuth()
  const category = params.get('category') || ''
  const query = params.get('q') || ''
  const sort = params.get('sort') || ''
  const page = Math.max(1, Number(params.get('page')) || 1)

  const [categories, setCategories] = useState([])
  const [products, setProducts] = useState([])
  const [total, setTotal] = useState(0)
  const [totalPages, setTotalPages] = useState(1)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  // Teks di kolom pencarian dipisah dari `q` di URL supaya API tidak dipanggil tiap ketukan.
  const [search, setSearch] = useState(query)
  const lastPushed = useRef(query)

  // Flag: apakah user sudah berinteraksi (search / filter / sort)?
  // Dihitung dari URL — jika ada salah satu param aktif, berarti sudah ada interaksi.
  const hasFilter = !!(category || query || sort || params.get('page'))

  // Ubah satu/lebih parameter URL; reset ke halaman 1 kecuali yang diubah adalah `page`.
  const update = (changes) => {
    setParams((prev) => {
      const next = new URLSearchParams(prev)
      Object.entries(changes).forEach(([k, v]) => (v ? next.set(k, v) : next.delete(k)))
      if (!('page' in changes)) next.delete('page')
      return next
    })
  }

  // Klik tombol kategori (selain "Semua") memerlukan login.
  // Jika belum login, arahkan ke /login dengan menyimpan URL tujuan (termasuk ?category=...).
  const handleCategoryClick = (categoryName) => {
    if (!isAuthenticated) {
      // Bangun URL tujuan: halaman saat ini + parameter category yang baru dipilih
      const targetParams = new URLSearchParams(params)
      targetParams.set('category', categoryName)
      targetParams.delete('page')
      const from = `${location.pathname}?${targetParams.toString()}`
      navigate('/login', { state: { from } })
      return
    }
    update({ category: categoryName })
  }

  // Fetch categories sekali saat mount.
  useEffect(() => {
    api.getCategories().then(setCategories).catch(() => {})
  }, [])

  // Debounce: dorong teks ke URL (dan memicu fetch) setelah user berhenti mengetik.
  useEffect(() => {
    if (search === query) return
    const timer = setTimeout(() => {
      lastPushed.current = search
      update({ q: search })
    }, DEBOUNCE_MS)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search])

  // Sinkronkan kolom pencarian jika `q` berubah dari luar (mis. tombol Reset filter / back).
  useEffect(() => {
    if (query !== lastPushed.current) {
      lastPushed.current = query
      setSearch(query)
    }
  }, [query])

  // Initial load: fetch semua produk via GET /products (tanpa search?page di network).
  // Hanya berjalan sekali saat pertama kali buka web dan belum ada filter/search aktif.
  useEffect(() => {
    if (hasFilter) return
    let active = true
    setLoading(true)
    setError('')
    api
      .getProducts()
      .then((data) => {
        if (!active) return
        // Simulasi pagination di sisi client untuk tampilan awal
        const totalItems = data.length
        const totalPgs = Math.max(1, Math.ceil(totalItems / PER_PAGE))
        setProducts(data.slice(0, PER_PAGE))
        setTotal(totalItems)
        setTotalPages(totalPgs)
      })
      .catch((e) => active && setError(e.message))
      .finally(() => active && setLoading(false))
    return () => {
      active = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Fetch dengan filter/sort/pagination via GET /products/search — hanya saat ada interaksi.
  useEffect(() => {
    if (!hasFilter) return
    let active = true
    setLoading(true)
    setError('')
    api
      .searchProducts({ category, q: query.trim(), sort, page, limit: PER_PAGE })
      .then((data) => {
        if (!active) return
        setProducts(data.items)
        setTotal(data.total)
        setTotalPages(data.totalPages)
      })
      .catch((e) => active && setError(e.message))
      .finally(() => active && setLoading(false))
    return () => {
      active = false
    }
  }, [hasFilter, category, query, sort, page])

  const currentPage = Math.min(page, totalPages)

  const goToPage = (p) => {
    update({ page: p > 1 ? String(p) : '' })
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  return (
    <>
      <Alert type="info">{location.state?.denied}</Alert>
      <PageHeader
        title="Semua Produk"
        subtitle={loading && products.length === 0 ? 'Memuat...' : `${total} produk ditemukan`}
      />

      {/* Layout dua kolom: kiri = search + carousel, kanan = sort slider */}
      <div className={styles.toolbar}>
        <div className={styles.leftCol}>
          <Field
            type="search"
            placeholder="Cari produk..."
            aria-label="Cari produk"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className={styles.search}
          />
          <CategoryCarousel category={category} />
        </div>
        <SortSlider
          sort={sort}
          onChange={(val) => update({ sort: val })}
        />
      </div>

      <div className={styles.chips} role="group" aria-label="Kategori">
        {/* Tombol "Semua" — bebas tanpa login */}
        <button
          type="button"
          className={cx(styles.chip, !category && styles.chipActive)}
          onClick={() => update({ category: '' })}
        >
          Semua
        </button>
        {/* Tombol per kategori — memerlukan login */}
        {categories.map((c) => (
          <button
            key={c}
            type="button"
            className={cx(styles.chip, category === c && styles.chipActive)}
            onClick={() => handleCategoryClick(c)}
            title={!isAuthenticated ? 'Login untuk memfilter per kategori' : undefined}
          >
            {capitalize(c)}
            {!isAuthenticated && <span className={styles.chipLock}>🔒</span>}
          </button>
        ))}
      </div>

      <Alert>{error}</Alert>
      {loading && products.length === 0 ? (
        <Spinner />
      ) : products.length === 0 && !error ? (
        <div className={styles.empty}>
          <p>Tidak ada produk yang cocok.</p>
          <Button variant="secondary" onClick={() => setParams({})}>Reset filter</Button>
        </div>
      ) : (
        <div className={styles.grid} style={{ opacity: loading ? 0.5 : 1, transition: 'opacity 0.15s' }}>
          {products.map((p) => (
            <ProductCard key={p.id} product={p} />
          ))}
        </div>
      )}

      {products.length > 0 && <Pagination page={currentPage} totalPages={totalPages} onChange={goToPage} />}
    </>
  )
}
