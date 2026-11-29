import { useState } from 'react'
import styles from './ThemeToggle.module.css'

const KEY = 'marketplace_theme'

// Tema awal sudah dipasang oleh skrip kecil di index.html (sebelum React tampil),
// jadi di sini cukup membaca atribut data-theme pada <html>.
const current = () => document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'

export default function ThemeToggle() {
  const [theme, setTheme] = useState(current)
  const isDark = theme === 'dark'

  const toggle = () => {
    const next = isDark ? 'light' : 'dark'
    document.documentElement.dataset.theme = next
    try {
      localStorage.setItem(KEY, next)
    } catch {
      /* penyimpanan tidak tersedia: tema tetap berlaku untuk sesi ini */
    }
    setTheme(next)
  }

  return (
    <button
      type="button"
      className={styles.btn}
      onClick={toggle}
      aria-pressed={isDark}
      aria-label={isDark ? 'Ganti ke mode terang' : 'Ganti ke mode gelap'}
      title={isDark ? 'Mode terang' : 'Mode gelap'}
    >
      {isDark ? '☀️' : '🌙'}
    </button>
  )
}
