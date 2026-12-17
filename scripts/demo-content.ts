/**
 * The documents of the HebatAI Documents demo (DMS-FR-023): folders, and per document its category, confidentiality,
 * people, life story (versions and decisions) and text. FICTIONAL content for the fictional distributor
 * "PT Nusantara Niaga Distribusi". Text stays ASCII so the generated PDFs need no embedded font.
 */

export type DeptKey = 'sdm' | 'keu' | 'jual' | 'gdg' | 'prj';
export type UserKey = 'owner' | 'admin' | 'hendra' | 'lestari' | 'yuliana' | 'agus' | 'rina' | 'andi' | 'fitri';
export type Level = 'view' | 'contribute' | 'manage';

export interface FolderSpec { key: string; name: string; parent?: string; dept?: DeptKey; grants?: { dept?: DeptKey; user?: UserKey; level: Level }[] }

export const FOLDERS: FolderSpec[] = [
  { key: 'kbj', name: 'Kebijakan Perusahaan', dept: 'sdm', grants: [{ dept: 'keu', level: 'view' }, { dept: 'jual', level: 'view' }, { dept: 'gdg', level: 'view' }, { dept: 'prj', level: 'view' }] },
  { key: 'tpl', name: 'Template & Formulir', parent: 'kbj' },
  { key: 'sdm', name: 'SDM & Umum', dept: 'sdm' },
  { key: 'pkwt', name: 'Kontrak Karyawan', parent: 'sdm' },
  { key: 'sk', name: 'Surat Keputusan & Edaran', parent: 'sdm', grants: [{ dept: 'keu', level: 'view' }, { dept: 'jual', level: 'view' }, { dept: 'gdg', level: 'view' }] },
  { key: 'keu', name: 'Keuangan', dept: 'keu' },
  { key: 'sopkeu', name: 'Prosedur Keuangan', parent: 'keu', grants: [{ dept: 'jual', level: 'view' }, { dept: 'gdg', level: 'view' }] },
  { key: 'pajak', name: 'Pajak', parent: 'keu' },
  { key: 'lapkeu', name: 'Laporan Keuangan', parent: 'keu' },
  { key: 'jual', name: 'Penjualan', dept: 'jual' },
  { key: 'ktrjual', name: 'Kontrak Pelanggan', parent: 'jual' },
  { key: 'sopjual', name: 'SOP & Harga Penjualan', parent: 'jual', grants: [{ dept: 'gdg', level: 'view' }] },
  { key: 'gdg', name: 'Gudang & Logistik', dept: 'gdg' },
  { key: 'sopgdg', name: 'SOP Gudang', parent: 'gdg', grants: [{ dept: 'jual', level: 'view' }] },
  { key: 'ba', name: 'Berita Acara', parent: 'gdg', grants: [{ dept: 'keu', level: 'view' }] },
  { key: 'ktrgdg', name: 'Kontrak Ekspedisi & Sewa', parent: 'gdg' },
  { key: 'lgl', name: 'Legal & Perizinan', grants: [{ dept: 'keu', level: 'view' }] },
  { key: 'prj', name: 'Proyek & Teknik', dept: 'prj', grants: [{ dept: 'gdg', level: 'view' }] },
];

/**
 * Life story of a document. `ok` = one approved version; `okN` = N versions, the last approved; `+draft`/`+review`
 * = an open next version; `restored` = v3 restores v1's file.
 */
export type Story = 'ok' | 'ok2' | 'ok3' | 'review' | 'draft' | 'rejected' | 'ok+draft' | 'ok+review' | 'ok2+draft' | 'restored';

export interface DocSpec {
  folder: string; cat: 'KTR' | 'SOP' | 'KBJ' | 'LGL' | 'KEU' | 'SRT' | 'TPL' | 'LN';
  title: string; by: UserKey; story: Story; ago: number;
  conf?: 'internal' | 'restricted' | 'confidential'; format?: 'pdf' | 'docx';
  /** Expiry relative to today (days); negative = already expired. */
  expiry?: number; tags: string[]; description?: string;
  body: string[];
  /** Paragraph added by each later version, with its change note (in order v2, v3...). */
  changes?: { note: string; add: string }[];
  /** Reason of the rejection (story `rejected`). */
  rejectNote?: string;
  archived?: number; trashed?: number;
  appoint?: UserKey[]; followers?: UserKey[];
}

const pkwt = (name: string, position: string, months: number, start: string, salaryNote: string) => [
  `Perjanjian Kerja Waktu Tertentu (PKWT) ini dibuat antara PT Nusantara Niaga Distribusi ("Perusahaan") dan Sdr/i ${name} ("Karyawan") untuk jabatan ${position}.`,
  `Jangka waktu perjanjian adalah ${months} bulan terhitung sejak ${start}. Perpanjangan atau pembaruan dilakukan secara tertulis paling lambat 7 hari kerja sebelum perjanjian berakhir, sesuai PP 35 Tahun 2021.`,
  `Upah dan tunjangan: ${salaryNote}. Upah dibayarkan setiap tanggal 25 melalui transfer ke rekening Karyawan.`,
  'Waktu kerja 40 jam per minggu, Senin sampai Jumat pukul 08.00-17.00 WIB. Lembur diberikan atas perintah tertulis atasan dan dibayar sesuai ketentuan yang berlaku.',
  'Karyawan wajib menjaga kerahasiaan data Perusahaan selama dan setelah masa kerja. Pelanggaran dapat berakibat pemutusan hubungan kerja dan tuntutan ganti rugi.',
  'Pada akhir perjanjian Perusahaan membayar uang kompensasi sebesar 1 bulan upah untuk setiap 12 bulan masa kerja, dihitung proporsional.',
];

const distribution = (customer: string, city: string, value: string, years: number, terms: number) => [
  `Perjanjian Distribusi ini dibuat antara PT Nusantara Niaga Distribusi ("Distributor") dan ${customer}, berkedudukan di ${city} ("Pelanggan").`,
  `Distributor menyediakan dan mengirim produk sesuai pesanan pembelian Pelanggan. Nilai pembelian minimum yang disepakati adalah ${value} per tahun.`,
  `Jangka waktu perjanjian ${years} tahun sejak ditandatangani dan dapat diperpanjang dengan kesepakatan tertulis paling lambat 30 hari sebelum berakhir.`,
  `Syarat pembayaran: ${terms} hari setelah faktur diterima. Keterlambatan pembayaran dikenakan denda 0,1% per hari dari nilai tertagih, paling banyak 5%.`,
  'Pengiriman dilakukan franco gudang Pelanggan untuk wilayah kota yang sama. Risiko atas barang beralih kepada Pelanggan saat berita acara serah terima ditandatangani.',
  'Klaim barang rusak atau kurang diajukan paling lambat 3 hari kerja setelah barang diterima, disertai foto dan berita acara.',
  'Perselisihan diselesaikan secara musyawarah. Jika tidak tercapai, para pihak memilih Badan Arbitrase Nasional Indonesia (BANI).',
];

const ppn = (month: string, out: string, inp: string, pay: string) => [
  `SPT Masa PPN masa pajak ${month} 2026 PT Nusantara Niaga Distribusi, NPWP 01.234.567.8-005.000.`,
  `Pajak keluaran dari penyerahan barang dalam negeri: ${out}. Pajak masukan yang dapat dikreditkan: ${inp}.`,
  `PPN kurang bayar sebesar ${pay} telah disetor melalui kode billing sebelum tanggal jatuh tempo dan SPT dilaporkan melalui e-Faktur.`,
  'Lampiran: daftar faktur pajak keluaran, daftar faktur pajak masukan, dan bukti penerimaan elektronik (BPE).',
];

const opname = (month: string, items: number, diff: string) => [
  `Berita Acara Stock Opname Gudang Jakarta periode ${month} 2026.`,
  `Pada hari terakhir bulan ${month}, tim gudang dan staf keuangan menghitung fisik ${items} SKU di Gudang Jakarta. Penghitungan dilakukan dua kali oleh tim yang berbeda.`,
  `Selisih bersih antara catatan sistem dan hasil hitung fisik: ${diff}. Selisih di atas 0,5% per SKU diperiksa ulang dan dijelaskan dalam lampiran.`,
  'Berita acara ini ditandatangani oleh Kepala Gudang, staf gudang yang menghitung, dan perwakilan Keuangan sebagai saksi.',
];

export const DOCS: DocSpec[] = [
  // Kebijakan Perusahaan
  { folder: 'kbj', cat: 'KBJ', title: 'Kode Etik dan Perilaku Karyawan', by: 'admin', story: 'ok2', ago: 300, tags: ['kode etik', 'karyawan'], followers: ['hendra', 'lestari'],
    description: 'Pedoman perilaku untuk seluruh karyawan, termasuk benturan kepentingan.',
    body: [
      'Kode Etik ini berlaku bagi seluruh karyawan PT Nusantara Niaga Distribusi, termasuk karyawan kontrak dan magang.',
      'Karyawan wajib bersikap jujur, menghormati rekan kerja, dan menjaga nama baik Perusahaan di hadapan pelanggan, pemasok, dan masyarakat.',
      'Benturan kepentingan wajib dilaporkan kepada atasan langsung dan SDM, misalnya hubungan keluarga dengan pemasok atau kepemilikan saham pada pesaing.',
      'Pelanggaran Kode Etik ditindaklanjuti sesuai Peraturan Perusahaan: teguran lisan, surat peringatan, hingga pemutusan hubungan kerja.',
    ],
    changes: [{ note: 'Menambahkan ketentuan hadiah dan gratifikasi', add: 'Karyawan dilarang menerima hadiah, uang, atau fasilitas dari pelanggan atau pemasok dengan nilai di atas Rp 500.000. Hadiah yang tidak dapat ditolak wajib dilaporkan ke SDM dalam 7 hari kerja.' }] },
  { folder: 'kbj', cat: 'KBJ', title: 'Kebijakan Cuti dan Izin', by: 'admin', story: 'ok3', ago: 280, format: 'docx', tags: ['cuti', 'sdm'], followers: ['agus', 'rina'],
    body: [
      'Setiap karyawan tetap berhak atas cuti tahunan 12 hari kerja setelah bekerja 12 bulan berturut-turut.',
      'Permohonan cuti diajukan paling lambat 7 hari kerja sebelumnya melalui aplikasi HebatAI HR dan disetujui atasan langsung.',
      'Cuti sakit lebih dari 2 hari wajib disertai surat keterangan dokter. Cuti melahirkan diberikan 3 bulan sesuai undang-undang.',
      'Sisa cuti tahunan dapat dibawa ke tahun berikutnya paling banyak 6 hari dan hangus pada 30 Juni.',
    ],
    changes: [
      { note: 'Menambahkan cuti alasan penting', add: 'Cuti alasan penting diberikan untuk pernikahan karyawan 3 hari, pernikahan anak 2 hari, dan duka keluarga inti 2 hari.' },
      { note: 'Menyesuaikan cuti bersama', add: 'Cuti bersama yang ditetapkan pemerintah mengurangi jatah cuti tahunan, kecuali bagi karyawan yang ditugaskan bekerja pada hari tersebut.' },
    ] },
  { folder: 'kbj', cat: 'KBJ', title: 'Kebijakan Perjalanan Dinas', by: 'admin', story: 'ok+draft', ago: 240, tags: ['perjalanan dinas', 'biaya'],
    body: [
      'Perjalanan dinas dilakukan berdasarkan surat tugas yang ditandatangani manajer departemen dan disetujui Direktur untuk perjalanan luar pulau.',
      'Uang harian: Rp 350.000 per hari untuk Jawa dan Bali, Rp 450.000 per hari untuk luar Jawa. Biaya penginapan diganti sesuai kuitansi dengan batas Rp 750.000 per malam.',
      'Tiket pesawat kelas ekonomi dipesan oleh bagian Umum. Penggunaan kendaraan pribadi diganti Rp 3.500 per kilometer.',
      'Laporan perjalanan dinas dan pertanggungjawaban biaya diserahkan paling lambat 5 hari kerja setelah kembali.',
    ],
    changes: [{ note: 'Usulan kenaikan batas penginapan', add: 'Batas biaya penginapan untuk Jakarta dan Surabaya dinaikkan menjadi Rp 900.000 per malam mulai 1 Januari 2027.' }] },
  { folder: 'kbj', cat: 'KBJ', title: 'Kebijakan Keamanan Informasi dan Penggunaan Perangkat', by: 'admin', story: 'ok', ago: 210, tags: ['keamanan informasi', 'it'],
    body: [
      'Kebijakan ini mengatur penggunaan laptop, ponsel kantor, email, dan aplikasi HebatAI oleh seluruh karyawan.',
      'Kata sandi minimal 12 karakter, tidak boleh dibagikan, dan wajib diganti bila diduga bocor. Akun yang tidak aktif selama 90 hari dinonaktifkan.',
      'Dokumen berklasifikasi Rahasia hanya disimpan di HebatAI Documents dan tidak boleh dikirim melalui aplikasi pesan pribadi.',
      'Kehilangan perangkat kantor wajib dilaporkan ke bagian Umum dalam 1 x 24 jam agar akses dapat diblokir.',
    ] },
  { folder: 'kbj', cat: 'KBJ', title: 'Kebijakan Anti Gratifikasi', by: 'fitri', story: 'review', ago: 6, tags: ['gratifikasi', 'kepatuhan'],
    body: [
      'Kebijakan ini melengkapi Kode Etik dan mengatur pemberian serta penerimaan hadiah dalam hubungan bisnis.',
      'Pemberian kepada pejabat pemerintah dalam bentuk apa pun dilarang. Pemberian kepada pelanggan swasta dibatasi Rp 1.000.000 per orang per tahun dan wajib dicatat.',
      'Seluruh penerimaan hadiah dicatat dalam register gratifikasi yang dikelola SDM dan dilaporkan kepada Direktur setiap triwulan.',
    ] },
  { folder: 'kbj', cat: 'KBJ', title: 'Kebijakan Kerja Jarak Jauh', by: 'fitri', story: 'rejected', ago: 18, tags: ['wfh', 'sdm'],
    rejectNote: 'Kuota hari kerja jarak jauh perlu persetujuan Direksi dulu. Tambahkan juga ketentuan keamanan perangkat.',
    body: [
      'Karyawan yang tugasnya tidak memerlukan kehadiran fisik dapat bekerja dari rumah paling banyak 2 hari per minggu.',
      'Jadwal kerja jarak jauh disepakati dengan atasan langsung setiap awal bulan dan dicatat di HebatAI HR.',
      'Karyawan wajib dapat dihubungi selama jam kerja dan hadir di kantor bila diminta untuk rapat atau audit.',
    ] },
  { folder: 'kbj', cat: 'KBJ', title: 'Kebijakan Lembur 2024', by: 'admin', story: 'ok', ago: 400, archived: 150, tags: ['lembur', 'sdm'],
    body: [
      'Lembur hanya dilakukan atas perintah tertulis atasan dan paling banyak 3 jam per hari serta 14 jam per minggu.',
      'Upah lembur dihitung sesuai Kepmenakertrans 102 Tahun 2004.',
    ] },
  { folder: 'kbj', cat: 'KBJ', title: 'Kebijakan Lembur', by: 'admin', story: 'ok', ago: 155, tags: ['lembur', 'sdm'],
    body: [
      'Lembur dilakukan atas perintah tertulis atasan melalui HebatAI HR dan paling banyak 4 jam per hari serta 18 jam per minggu sesuai PP 35 Tahun 2021.',
      'Upah lembur jam pertama 1,5 kali upah sejam dan jam berikutnya 2 kali upah sejam. Lembur hari libur mengikuti tabel pada lampiran.',
      'Staf gudang yang lembur lebih dari 3 jam mendapat makan malam yang disediakan Perusahaan.',
    ] },
  { folder: 'tpl', cat: 'TPL', title: 'Formulir Permohonan Cuti', by: 'fitri', story: 'ok', ago: 260, format: 'docx', tags: ['formulir', 'cuti'],
    body: ['Nama karyawan, nomor induk, departemen.', 'Jenis cuti, tanggal mulai, tanggal selesai, jumlah hari kerja.', 'Alamat dan nomor yang dapat dihubungi selama cuti.', 'Tanda tangan karyawan, atasan langsung, dan SDM.'] },
  { folder: 'tpl', cat: 'TPL', title: 'Template Surat Tugas', by: 'fitri', story: 'ok', ago: 230, format: 'docx', tags: ['template', 'perjalanan dinas'],
    body: ['Nomor surat, nama dan jabatan yang ditugaskan.', 'Tujuan, maksud perjalanan, tanggal berangkat dan kembali.', 'Pembebanan biaya ke pusat biaya departemen.', 'Ditandatangani manajer departemen.'] },
  { folder: 'tpl', cat: 'TPL', title: 'Template Berita Acara Serah Terima Barang', by: 'admin', story: 'ok', ago: 190, format: 'docx', tags: ['template', 'serah terima'],
    body: ['Pada hari ini telah dilakukan serah terima barang sebagai berikut.', 'Daftar barang: kode, nama barang, jumlah, kondisi.', 'Pihak yang menyerahkan dan pihak yang menerima menandatangani berita acara ini.'] },
  { folder: 'tpl', cat: 'TPL', title: 'Formulir Pengajuan Reimbursement', by: 'fitri', story: 'draft', ago: 3, format: 'docx', tags: ['formulir', 'reimbursement'],
    body: ['Nama, departemen, tanggal pengajuan.', 'Rincian biaya: tanggal, keterangan, jumlah, nomor kuitansi.', 'Persetujuan atasan dan verifikasi Keuangan.'] },

  // SDM & Umum
  { folder: 'pkwt', cat: 'KTR', title: 'PKWT Dimas Prakoso', by: 'admin', story: 'ok', ago: 95, conf: 'confidential', expiry: 270, tags: ['pkwt', 'penjualan'],
    body: pkwt('Dimas Prakoso', 'Sales Executive', 12, '1 September 2026', 'upah pokok dan tunjangan transport sesuai lampiran gaji yang hanya dapat dilihat SDM') },
  { folder: 'pkwt', cat: 'KTR', title: 'PKWT Sinta Dewi', by: 'admin', story: 'ok', ago: 330, conf: 'confidential', expiry: 12, tags: ['pkwt', 'penjualan'],
    body: pkwt('Sinta Dewi', 'Admin Penjualan', 12, '6 Januari 2026', 'upah pokok dan tunjangan makan sesuai lampiran gaji') },
  { folder: 'pkwt', cat: 'KTR', title: 'PKWT Lina Marpaung', by: 'admin', story: 'ok2', ago: 185, conf: 'confidential', expiry: 180, tags: ['pkwt', 'umum'],
    body: pkwt('Lina Marpaung', 'Resepsionis', 12, '2 Juni 2025', 'upah pokok sesuai lampiran gaji'),
    changes: [{ note: 'Perpanjangan 12 bulan', add: 'Addendum: perjanjian diperpanjang 12 bulan sampai 1 Juni 2027 dengan ketentuan yang sama.' }] },
  { folder: 'sk', cat: 'SRT', title: 'SK Pengangkatan Manajer Keuangan', by: 'admin', story: 'ok', ago: 350, tags: ['sk', 'keuangan'],
    body: ['Direktur Utama PT Nusantara Niaga Distribusi memutuskan mengangkat Yuliana Hartono sebagai Manajer Keuangan terhitung 1 Januari 2026.', 'Manajer Keuangan bertanggung jawab atas pelaporan keuangan, perpajakan, dan pengelolaan kas Perusahaan.'] },
  { folder: 'sk', cat: 'SRT', title: 'SK Struktur Organisasi 2026', by: 'admin', story: 'ok', ago: 340, tags: ['sk', 'struktur organisasi'],
    body: ['Struktur organisasi terdiri atas Direktur Utama dan lima departemen: SDM & Umum, Keuangan, Penjualan, Gudang & Logistik, serta Proyek & Teknik.', 'Setiap departemen dipimpin seorang manajer yang melapor langsung kepada Direktur Utama.'] },
  { folder: 'sk', cat: 'SRT', title: 'Surat Edaran Libur Nasional dan Cuti Bersama 2027', by: 'admin', story: 'review', ago: 4, tags: ['libur', 'cuti bersama'],
    body: ['Sesuai SKB Tiga Menteri, libur nasional dan cuti bersama tahun 2027 berlaku bagi kantor pusat.', 'Gudang tetap beroperasi dengan jadwal piket yang diatur Kepala Gudang. Karyawan piket mendapat hari pengganti.'] },
  { folder: 'sk', cat: 'SRT', title: 'Pengumuman Jadwal Medical Check-up', by: 'fitri', story: 'ok', ago: 60, trashed: 5, tags: ['kesehatan'],
    body: ['Medical check-up tahunan dilaksanakan di Klinik Sehat Utama pada 10-12 November 2026.', 'Karyawan diminta berpuasa 10 jam sebelum pemeriksaan.'] },

  // Keuangan
  { folder: 'sopkeu', cat: 'SOP', title: 'SOP Pengelolaan Kas Kecil', by: 'yuliana', story: 'ok2', ago: 250, tags: ['kas kecil', 'keuangan'],
    body: [
      'Kas kecil disediakan untuk pengeluaran operasional rutin dengan saldo maksimal Rp 10.000.000 di kantor pusat dan Rp 5.000.000 di Gudang Surabaya.',
      'Pengeluaran kas kecil maksimal Rp 1.000.000 per transaksi dan wajib disertai bukti yang sah.',
      'Pengisian kembali kas kecil dilakukan setiap minggu berdasarkan rekapitulasi yang diverifikasi staf keuangan.',
    ],
    changes: [{ note: 'Menambahkan pemeriksaan kas mendadak', add: 'Manajer Keuangan melakukan pemeriksaan kas kecil mendadak paling sedikit sekali sebulan dan menandatangani berita acara pemeriksaan.' }] },
  { folder: 'sopkeu', cat: 'SOP', title: 'SOP Reimbursement Biaya Operasional', by: 'andi', story: 'ok', ago: 200, tags: ['reimbursement', 'keuangan'],
    body: [
      'Karyawan mengajukan reimbursement dengan formulir dan kuitansi asli paling lambat 30 hari setelah tanggal transaksi.',
      'Pengajuan diverifikasi staf keuangan dalam 3 hari kerja dan dibayar bersama transfer mingguan setiap Jumat.',
      'Pengajuan tanpa bukti atau melebihi batas kebijakan dikembalikan kepada karyawan dengan alasan tertulis.',
    ] },
  { folder: 'sopkeu', cat: 'SOP', title: 'SOP Pembayaran Vendor', by: 'andi', story: 'ok+review', ago: 220, tags: ['vendor', 'pembayaran'],
    body: [
      'Pembayaran kepada vendor hanya dilakukan atas faktur yang dicocokkan dengan pesanan pembelian dan berita acara penerimaan barang (three-way match).',
      'Pembayaran dijadwalkan dua kali seminggu, Selasa dan Kamis, sesuai termin pada pesanan pembelian.',
      'Pembayaran di atas Rp 50.000.000 memerlukan persetujuan Direktur Utama.',
    ],
    changes: [{ note: 'Menambahkan pembayaran melalui virtual account', add: 'Mulai Januari 2027 pembayaran vendor dilakukan melalui virtual account bank dan bukti transfer dikirim otomatis ke email vendor.' }] },
  { folder: 'sopkeu', cat: 'SOP', title: 'SOP Penagihan Piutang Pelanggan', by: 'yuliana', story: 'ok', ago: 170, tags: ['piutang', 'penagihan'], followers: ['hendra'],
    body: [
      'Faktur dikirim kepada pelanggan paling lambat 1 hari kerja setelah barang diterima.',
      'Piutang yang lewat jatuh tempo 7 hari diingatkan melalui email, 30 hari melalui surat teguran, dan 60 hari pengiriman berikutnya ditahan.',
      'Batas kredit pelanggan ditetapkan Manajer Keuangan berdasarkan riwayat pembayaran 12 bulan terakhir.',
    ] },
  ...([['Mei', 'Rp 412.350.000', 'Rp 298.110.000', 'Rp 114.240.000', 190], ['Juni', 'Rp 398.900.000', 'Rp 301.450.000', 'Rp 97.450.000', 160], ['Juli', 'Rp 441.200.000', 'Rp 322.700.000', 'Rp 118.500.000', 130],
    ['Agustus', 'Rp 455.800.000', 'Rp 331.900.000', 'Rp 123.900.000', 100], ['September', 'Rp 437.100.000', 'Rp 318.400.000', 'Rp 118.700.000', 70], ['Oktober', 'Rp 468.300.000', 'Rp 339.250.000', 'Rp 129.050.000', 38]] as const)
    .map(([m, o, i, p, ago]): DocSpec => ({ folder: 'pajak', cat: 'KEU', title: `SPT Masa PPN ${m} 2026`, by: 'andi', story: 'ok', ago, conf: 'restricted', tags: ['pajak', 'ppn'], body: ppn(m, o, i, p) })),
  { folder: 'pajak', cat: 'KEU', title: 'Bukti Potong PPh 23 Triwulan III 2026', by: 'andi', story: 'ok', ago: 50, conf: 'restricted', format: 'docx', tags: ['pajak', 'pph 23'],
    body: ['Rekapitulasi bukti potong PPh 23 atas jasa angkutan dan sewa gudang untuk Juli sampai September 2026.', 'Total PPh 23 yang dipotong dan disetor: Rp 18.420.000.'] },
  { folder: 'lapkeu', cat: 'KEU', title: 'Laporan Keuangan Tahunan 2025 (Audited)', by: 'yuliana', story: 'ok', ago: 230, conf: 'confidential', tags: ['laporan keuangan', 'audit'], appoint: ['hendra'],
    body: ['Laporan keuangan tahun buku 2025 telah diaudit oleh Kantor Akuntan Publik dengan opini wajar tanpa modifikasian.', 'Pendapatan bersih tumbuh 14% dibanding tahun sebelumnya. Rincian ada pada laporan laba rugi dan catatan atas laporan keuangan.'] },
  { folder: 'lapkeu', cat: 'KEU', title: 'Anggaran Perusahaan 2027', by: 'yuliana', story: 'draft', ago: 2, conf: 'confidential', format: 'docx', tags: ['anggaran', '2027'],
    body: ['Rancangan anggaran 2027 disusun berdasarkan target penjualan dari Departemen Penjualan dan rencana investasi Gudang Surabaya.', 'Draf ini masih menunggu angka final biaya sewa gudang.'] },
  { folder: 'lapkeu', cat: 'KEU', title: 'Laporan Arus Kas Triwulan III 2026', by: 'andi', story: 'ok', ago: 40, tags: ['arus kas', 'laporan'],
    body: ['Arus kas dari aktivitas operasi Triwulan III 2026 positif, terutama karena penagihan piutang yang membaik.', 'Saldo kas akhir triwulan cukup untuk kebutuhan operasional 2,5 bulan.'] },

  // Penjualan
  ...([['PT Sumber Rejeki Makmur', 'Bekasi', 'Rp 2.400.000.000', 2, 30, 25, 420], ['CV Berkah Jaya Abadi', 'Bandung', 'Rp 900.000.000', 1, 30, 55, 310], ['PT Mitra Retail Sentosa', 'Tangerang', 'Rp 3.600.000.000', 3, 45, 200, 260],
    ['Toko Grosir Sinar Terang', 'Jakarta Barat', 'Rp 600.000.000', 1, 14, -10, 375], ['PT Anugerah Pangan Lestari', 'Surabaya', 'Rp 1.800.000.000', 2, 30, 5, 725], ['PT Global Swalayan Indonesia', 'Depok', 'Rp 4.200.000.000', 3, 60, 400, 120]] as const)
    .map(([c, city, v, y, terms, expiry, ago], i): DocSpec => ({ folder: 'ktrjual', cat: 'KTR', title: `Perjanjian Distribusi ${c}`, by: i % 2 ? 'agus' : 'hendra', story: i === 2 ? 'ok2' : 'ok', ago, conf: 'restricted', expiry,
      tags: ['perjanjian distribusi', 'pelanggan'], description: `Kontrak distribusi dengan ${c} (${city}).`, body: distribution(c, city, v, y, terms),
      changes: i === 2 ? [{ note: 'Addendum syarat pembayaran', add: 'Addendum I: syarat pembayaran diubah menjadi 30 hari untuk pesanan di atas Rp 100.000.000.' }] : undefined })),
  { folder: 'ktrjual', cat: 'KTR', title: 'Perjanjian Distribusi PT Cahaya Niaga Utama', by: 'hendra', story: 'ok', ago: 700, conf: 'restricted', archived: 60, tags: ['perjanjian distribusi', 'pelanggan'],
    body: distribution('PT Cahaya Niaga Utama', 'Bogor', 'Rp 750.000.000', 1, 30) },
  { folder: 'sopjual', cat: 'SOP', title: 'SOP Proses Order hingga Pengiriman', by: 'hendra', story: 'ok2', ago: 270, tags: ['order', 'pengiriman'], followers: ['lestari'],
    body: [
      'Pesanan pelanggan dicatat di HebatAI CRM dan diteruskan ke gudang paling lambat pukul 14.00 untuk pengiriman hari berikutnya.',
      'Gudang menyiapkan barang, membuat surat jalan, dan mengonfirmasi jadwal kirim kepada pelanggan.',
      'Pesanan di atas batas kredit ditahan sampai disetujui Manajer Keuangan.',
    ],
    changes: [{ note: 'Batas waktu order dimajukan', add: 'Untuk wilayah Surabaya, batas waktu pesanan menjadi pukul 12.00 karena jadwal truk antarkota.' }] },
  { folder: 'sopjual', cat: 'SOP', title: 'SOP Pengajuan Diskon Khusus', by: 'agus', story: 'review', ago: 3, tags: ['diskon', 'harga'],
    body: [
      'Diskon di atas daftar harga distributor diajukan sales melalui formulir diskon khusus dengan alasan dan perkiraan volume.',
      'Diskon sampai 5% disetujui Manajer Penjualan; di atas 5% disetujui Direktur Utama.',
    ] },
  { folder: 'sopjual', cat: 'TPL', title: 'Template Penawaran Harga', by: 'agus', story: 'ok', ago: 160, format: 'docx', tags: ['template', 'penawaran'],
    body: ['Kepada Yth. [nama pelanggan].', 'Dengan hormat, bersama ini kami sampaikan penawaran harga untuk produk berikut.', 'Harga belum termasuk PPN 11%, berlaku 14 hari sejak tanggal penawaran.'] },
  { folder: 'sopjual', cat: 'LN', title: 'Daftar Harga Distributor Q4 2026', by: 'hendra', story: 'ok', ago: 66, expiry: 25, tags: ['daftar harga', 'q4'],
    body: ['Daftar harga distributor berlaku 1 Oktober sampai 31 Desember 2026 untuk seluruh wilayah Jawa.', 'Harga untuk luar Jawa ditambah biaya angkut sesuai tabel zona.'] },
  { folder: 'sopjual', cat: 'LN', title: 'Daftar Harga Distributor Q3 2026', by: 'hendra', story: 'ok', ago: 158, archived: 66, tags: ['daftar harga', 'q3'],
    body: ['Daftar harga distributor berlaku 1 Juli sampai 30 September 2026.'] },
  { folder: 'sopjual', cat: 'KBJ', title: 'Kebijakan Kredit Pelanggan', by: 'agus', story: 'rejected', ago: 12, tags: ['kredit', 'pelanggan'],
    rejectNote: 'Batas kredit harus mengikuti SOP Penagihan Piutang dari Keuangan. Silakan selaraskan dulu dengan Bu Yuliana.',
    body: ['Pelanggan baru mendapat batas kredit Rp 50.000.000 setelah 3 bulan pembelian tunai.', 'Batas kredit ditinjau setiap 6 bulan oleh sales yang menangani.'] },
  { folder: 'jual', cat: 'LN', title: 'Rencana Strategis Penjualan 2027', by: 'hendra', story: 'ok', ago: 20, conf: 'confidential', appoint: ['yuliana'], tags: ['strategi', '2027'],
    body: ['Target penjualan 2027 naik 18% dengan fokus pada jaringan swalayan modern di Jabodetabek dan Jawa Timur.', 'Tiga inisiatif utama: program loyalitas toko grosir, tim key account untuk swalayan, dan perluasan Gudang Surabaya.'] },

  // Gudang & Logistik
  { folder: 'sopgdg', cat: 'SOP', title: 'SOP Penerimaan Barang', by: 'lestari', story: 'ok2+draft', ago: 320, tags: ['penerimaan', 'qc'], followers: ['rina', 'hendra'],
    body: [
      'Barang dari pemasok diterima di dok penerimaan Gudang Jakarta pukul 08.00-15.00 WIB dengan surat jalan dan salinan pesanan pembelian.',
      'Staf gudang mencocokkan jumlah dan kondisi barang dengan surat jalan, lalu mencatat penerimaan di HebatAI Inventory.',
      'Petugas QC memeriksa kualitas setiap penerimaan dalam 24 jam. Barang yang tidak lolos QC dipisahkan di area karantina.',
      'Berita acara penerimaan ditandatangani staf gudang dan sopir pemasok, salinannya dikirim ke Keuangan.',
    ],
    changes: [
      { note: 'QC dipercepat menjadi 12 jam', add: 'Untuk barang yang mudah rusak, pemeriksaan QC dilakukan paling lambat 12 jam setelah barang diterima.' },
      { note: 'Usulan penerimaan hari Sabtu', add: 'Penerimaan hari Sabtu dibuka pukul 08.00-12.00 WIB untuk pemasok dengan jadwal tetap.' },
    ] },
  { folder: 'sopgdg', cat: 'SOP', title: 'SOP Pengeluaran Barang (FEFO)', by: 'lestari', story: 'ok', ago: 290, tags: ['pengeluaran', 'fefo'],
    body: [
      'Barang dikeluarkan dengan prinsip First Expired First Out (FEFO): barang dengan tanggal kedaluwarsa terdekat dikeluarkan lebih dulu.',
      'Picking list dicetak dari HebatAI Inventory dan diparaf staf yang mengambil barang.',
      'Barang dengan sisa umur simpan kurang dari 3 bulan tidak dikirim ke pelanggan swalayan.',
    ] },
  { folder: 'sopgdg', cat: 'SOP', title: 'SOP Stock Opname', by: 'lestari', story: 'ok2', ago: 260, tags: ['stock opname', 'persediaan'],
    body: ['Stock opname penuh dilakukan setiap akhir bulan; stock opname siklus mingguan untuk 20 SKU bernilai tertinggi.', 'Selisih di atas 0,5% per SKU wajib dihitung ulang oleh tim berbeda.'],
    changes: [{ note: 'Keuangan menjadi saksi opname', add: 'Perwakilan Keuangan hadir sebagai saksi dan ikut menandatangani berita acara stock opname.' }] },
  { folder: 'sopgdg', cat: 'SOP', title: 'SOP Penanganan Barang Rusak dan Retur', by: 'rina', story: 'review', ago: 5, tags: ['retur', 'barang rusak'],
    body: [
      'Barang retur dari pelanggan diterima dengan nota retur yang disetujui sales dan diperiksa kondisinya di area karantina.',
      'Barang rusak yang tidak dapat dijual dicatat dan dimusnahkan setiap triwulan dengan berita acara pemusnahan.',
    ] },
  { folder: 'sopgdg', cat: 'SOP', title: 'SOP Keselamatan Kerja Gudang (K3)', by: 'lestari', story: 'restored', ago: 230, tags: ['k3', 'keselamatan'],
    body: [
      'Seluruh staf gudang wajib memakai sepatu keselamatan, rompi, dan helm di area rak tinggi.',
      'Forklift hanya dioperasikan oleh staf bersertifikat SIO dan diperiksa setiap pagi dengan daftar periksa.',
      'Jalur evakuasi dan alat pemadam api diperiksa setiap bulan oleh petugas K3.',
    ],
    changes: [{ note: 'Menghapus kewajiban helm di area rendah', add: 'Helm tidak wajib di area penyimpanan dengan tinggi rak di bawah 2 meter.' }, { note: 'Helm kembali wajib di semua area setelah temuan audit K3', add: '' }] },
  ...([['Agustus', 1248, 'kurang 0,21% dari nilai persediaan', 95], ['September', 1262, 'kurang 0,18% dari nilai persediaan', 65], ['Oktober', 1271, 'lebih 0,05% dari nilai persediaan', 35]] as const)
    .map(([m, n, d, ago]): DocSpec => ({ folder: 'ba', cat: 'LN', title: `Berita Acara Stock Opname ${m} 2026`, by: 'rina', story: 'ok', ago, tags: ['stock opname', 'berita acara'], body: opname(m, n, d) })),
  { folder: 'ba', cat: 'LN', title: 'Berita Acara Pemusnahan Barang Kedaluwarsa', by: 'rina', story: 'draft', ago: 1, tags: ['pemusnahan', 'berita acara'],
    body: ['Pemusnahan 42 karton barang kedaluwarsa disaksikan perwakilan Keuangan dan pihak pengelola limbah berizin.', 'Daftar barang dan foto pemusnahan terlampir.'] },
  { folder: 'ktrgdg', cat: 'KTR', title: 'Perjanjian Jasa Angkutan PT Kargo Cepat Nusantara', by: 'lestari', story: 'ok', ago: 320, conf: 'restricted', expiry: 45, tags: ['ekspedisi', 'angkutan'],
    body: ['PT Kargo Cepat Nusantara menyediakan truk engkel dan fuso untuk pengiriman Jakarta-Surabaya dan dalam kota.', 'Tarif per rit sesuai lampiran, ditinjau setiap 6 bulan mengikuti harga solar.', 'Kehilangan atau kerusakan barang selama pengangkutan diganti sesuai nilai faktur.'] },
  { folder: 'ktrgdg', cat: 'KTR', title: 'Perjanjian Sewa Gudang Surabaya', by: 'lestari', story: 'ok', ago: 380, conf: 'restricted', expiry: -3, tags: ['sewa', 'gudang surabaya'],
    body: ['Sewa gudang seluas 1.200 meter persegi di Jl. Margomulyo Indah Blok C-7, Surabaya, untuk jangka waktu 1 tahun.', 'Harga sewa dibayar di muka per tahun. Perpanjangan dibicarakan paling lambat 60 hari sebelum berakhir.'] },

  // Legal & Perizinan (owner/admin; Keuangan may read)
  { folder: 'lgl', cat: 'LGL', title: 'Nomor Induk Berusaha (NIB)', by: 'admin', story: 'ok', ago: 600, tags: ['nib', 'perizinan'],
    body: ['Nomor Induk Berusaha PT Nusantara Niaga Distribusi diterbitkan melalui sistem OSS RBA untuk KBLI 46900 perdagangan besar berbagai macam barang.', 'NIB berlaku selama Perusahaan menjalankan kegiatan usaha sesuai ketentuan.'] },
  { folder: 'lgl', cat: 'LGL', title: 'Akta Pendirian dan Perubahan Anggaran Dasar', by: 'admin', story: 'ok', ago: 640, conf: 'confidential', tags: ['akta', 'anggaran dasar'],
    body: ['Akta pendirian dan perubahan terakhir anggaran dasar beserta pengesahan Menteri Hukum.', 'Susunan pemegang saham dan pengurus sesuai akta perubahan terakhir.'] },
  { folder: 'lgl', cat: 'LGL', title: 'Izin Operasional Gudang Jakarta', by: 'admin', story: 'ok', ago: 500, expiry: 50, tags: ['izin', 'gudang jakarta'],
    body: ['Izin operasional gudang di Jl. Raya Cakung Cilincing No. 18, Jakarta Timur.', 'Perpanjangan diajukan melalui OSS paling lambat 30 hari sebelum masa berlaku berakhir.'] },
  { folder: 'lgl', cat: 'LGL', title: 'Sertifikat ISO 9001:2015', by: 'admin', story: 'ok', ago: 700, expiry: 6, tags: ['iso 9001', 'sertifikat'], followers: ['owner'],
    body: ['Sertifikat sistem manajemen mutu ISO 9001:2015 untuk ruang lingkup distribusi dan pergudangan.', 'Audit resertifikasi dijadwalkan sebelum sertifikat berakhir.'] },
  { folder: 'lgl', cat: 'LGL', title: 'Izin Lingkungan (SPPL) Gudang Surabaya', by: 'admin', story: 'ok', ago: 420, expiry: -20, tags: ['izin lingkungan', 'gudang surabaya'],
    body: ['Surat Pernyataan Kesanggupan Pengelolaan dan Pemantauan Lingkungan untuk Gudang Surabaya.'] },
  { folder: 'lgl', cat: 'LGL', title: 'Polis Asuransi Gudang dan Persediaan 2025', by: 'admin', story: 'ok', ago: 420, archived: 300, tags: ['asuransi', 'polis'],
    body: ['Polis asuransi kebakaran dan pencurian untuk bangunan gudang dan persediaan tahun 2025.'] },
  { folder: 'lgl', cat: 'LGL', title: 'Polis Asuransi Gudang dan Persediaan 2026', by: 'admin', story: 'ok', ago: 335, expiry: 28, tags: ['asuransi', 'polis'],
    body: ['Polis asuransi kebakaran, banjir, dan pencurian untuk bangunan gudang Jakarta dan Surabaya serta persediaan di dalamnya.', 'Nilai pertanggungan persediaan Rp 12.000.000.000 dengan risiko sendiri Rp 25.000.000 per kejadian.'] },

  // Proyek & Teknik
  { folder: 'prj', cat: 'LN', title: 'Spesifikasi Teknis Rak Gudang Surabaya', by: 'owner', story: 'ok', ago: 80, tags: ['rak', 'gudang surabaya'],
    body: ['Rak selektif 5 tingkat, beban 1.000 kg per palet, tinggi 6 meter, dengan lorong 3 meter untuk forklift reach truck.', 'Instalasi oleh kontraktor bersertifikat dan diuji beban sebelum dipakai.'] },
  { folder: 'prj', cat: 'LN', title: 'Laporan Survei Lokasi Gudang Baru', by: 'owner', story: 'draft', ago: 45, trashed: 20, tags: ['survei', 'gudang'],
    body: ['Survei tiga lokasi calon gudang di Cikarang. Lokasi B dinilai paling sesuai karena akses tol.'] },
];
