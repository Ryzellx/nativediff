# Coba NativeDiff

Buka **index.html** dari folder hasil ekstraksi. Contoh awal berasal dari analisis dua arsip npm Firecrawl. Baris x64 / 2.34 menampilkan perubahan akibat versi baru yang membutuhkan glibc 2.35.

- Pilih **Local .tgz or ELF** dan masukkan dua file untuk membandingkan kebutuhan glibc.
- Pilih **Audit a lockfile** untuk memeriksa referensi paket platform di package-lock.json versi 2 atau 3.
- Pilih **npm registry** untuk mengambil dua versi paket publik. Masukkan nama paket yang berisi binary. Gunakan koneksi internet untuk mode ini.
- **Export JSON** menyimpan hasil. Di layar sempit, tekan Results untuk melompat ke laporan.

Untuk mencoba CLI tanpa instalasi tambahan, gunakan Node.js 20+ dari direktori ini.

```sh
node src/cli.js check examples/lock-before.json
node src/cli.js npm @firecrawl/pdf-inspector-linux-x64-gnu 1.12.0 1.13.0 --target x64:2.34
```

Perintah kedua sengaja menghasilkan kode keluar 1 karena mendeteksi regresi. Status fits hanya berlaku untuk kebutuhan glibc yang terbaca. Kompatibilitas seluruh aplikasi perlu diuji di sistem tujuan.
