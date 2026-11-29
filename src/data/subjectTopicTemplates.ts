import { PaketType } from '../types/siakad';

export const FASE_BY_PAKET: Record<PaketType, string[]> = {
  'Paket A': ['Fase A (Kelas 1-2)', 'Fase B (Kelas 3-4)', 'Fase C (Kelas 5-6)'],
  'Paket B': ['Fase D (Kelas 7-9)'],
  'Paket C': ['Fase E (Kelas 10)', 'Fase F (Kelas 11-12)'],
};

/**
 * Menentukan Fase Kurikulum Merdeka yang tepat berdasarkan nama kelas/rombel dan program Paket.
 */
export function inferFaseFromClassName(className: string, paket: PaketType): string {
  const normalized = (className || '').toUpperCase();

  // Cari angka kelas eksplisit (mis. "Kelas 10", "Kelas 11", "Kelas 12", "Kelas 7", "Kelas 4")
  const numMatch = normalized.match(/\b(?:KELAS|KLS)?\s*(1[0-2]|[1-9])\b/);
  let grade: number | null = numMatch ? Number(numMatch[1]) : null;

  // Fallback angka Romawi (XII, XI, X, IX, VIII, VII, VI, V, IV, III, II, I)
  if (grade === null) {
    if (/\bXII\b/.test(normalized)) grade = 12;
    else if (/\bXI\b/.test(normalized)) grade = 11;
    else if (/\bX\b/.test(normalized)) grade = 10;
    else if (/\bIX\b/.test(normalized)) grade = 9;
    else if (/\bVIII\b/.test(normalized)) grade = 8;
    else if (/\bVII\b/.test(normalized)) grade = 7;
    else if (/\bVI\b/.test(normalized)) grade = 6;
    else if (/\bIV\b/.test(normalized)) grade = 4;
    else if (/\bV\b/.test(normalized)) grade = 5;
    else if (/\bIII\b/.test(normalized)) grade = 3;
    else if (/\bII\b/.test(normalized)) grade = 2;
  }

  if (grade !== null) {
    if (grade <= 2) return 'Fase A (Kelas 1-2)';
    if (grade <= 4) return 'Fase B (Kelas 3-4)';
    if (grade <= 6) return 'Fase C (Kelas 5-6)';
    if (grade <= 9) return 'Fase D (Kelas 7-9)';
    if (grade === 10) return 'Fase E (Kelas 10)';
    return 'Fase F (Kelas 11-12)';
  }

  const available = FASE_BY_PAKET[paket];
  return available[0];
}

interface SubjectTopicGroup {
  keywords: string[];
  topics: {
    default: string[];
    paketA?: string[];
    paketB?: string[];
    paketC?: string[];
  };
}

const SUBJECT_TOPIC_GROUPS: SubjectTopicGroup[] = [
  {
    keywords: ['informatika', 'tik', 'komputer', 'keterampilan digital', 'teknologi informasi'],
    topics: {
      default: [
        'Pengertian Jaringan Komputer dan Fungsi Kabel Jaringan',
        'Pengolahan Data dengan Spreadsheet dan Pembuatan Grafik',
        'Keamanan Digital, Etika Bermedia, dan Literasi Siber',
        'Pembuatan Dokumen Digital dan Presentasi Profesional',
      ],
      paketA: [
        'Pengenalan Perangkat Komputer dan Cara Penggunaan Aman',
        'Mengetik Dokumen Sederhana dan Mengatur Format Teks',
        'Etika Menggunakan Internet dan Keamanan Digital Dasar',
        'Menggambar dan Membuat Poster Digital Sederhana',
      ],
      paketB: [
        'Sistem Komputer, Perangkat Keras, dan Perangkat Lunak',
        'Pengertian Jaringan Komputer dan Fungsi Kabel Jaringan',
        'Pengolahan Angka dan Rumus Dasar pada Spreadsheet',
        'Berpikir Komputasional dan Algoritma Kehidupan Sehari-hari',
      ],
      paketC: [
        'Pengertian Jaringan Komputer dan Fungsi Kabel Jaringan',
        'Analisis Data dengan Spreadsheet dan Visualisasi Grafik',
        'Keamanan Siber, Privasi Data, dan Literasi Digital',
        'Pemanfaatan Aplikasi Perkantoran untuk Dunia Kerja & UMKM',
      ],
    },
  },
  {
    keywords: ['geografi'],
    topics: {
      default: [
        'Pengetahuan Dasar Peta, Penginderaan Jauh, dan SIG',
        'Dinamika Litosfer, Atmosfer, dan Mitigasi Bencana Alam',
        'Sebaran Flora, Fauna, dan Pengelolaan Sumber Daya Alam',
        'Interaksi Wilayah Desa-Kota dan Tata Ruang Daerah',
      ],
    },
  },
  {
    keywords: ['sosiologi'],
    topics: {
      default: [
        'Interaksi Sosial, Nilai, Norma, dan Lembaga Sosial',
        'Perubahan Sosial Budaya dan Kearifan Lokal Masyarakat',
        'Kelompok Sosial, Keberagaman, dan Integrasi Sosial',
        'Pemberdayaan Komunitas Berbasis Potensi Lokal',
      ],
    },
  },
  {
    keywords: ['bahasa inggris', 'english'],
    topics: {
      default: [
        'Descriptive Text: Describing People, Places, and Local Culture',
        'Procedure Text: Giving Clear Instructions in Daily Life',
        'Analytical Exposition Text and Expressing Opinions',
        'Transactional Conversation and Simple Job Application Letter',
      ],
      paketA: [
        'Greetings, Self-Introduction, and Daily Expressions',
        'Numbers, Days, Family Members, and Things Around Us',
        'Simple Descriptive Sentences about Home and School',
        'Polite Requests and Everyday Classroom Vocabulary',
      ],
    },
  },
  {
    keywords: ['bahasa indonesia', 'karya ilmiah'],
    topics: {
      default: [
        'Menulis Teks Argumentasi Berbasis Data Sosial Ekonomi Lokal',
        'Teks Laporan Hasil Observasi dan Struktur Kebahasaan',
        'Teks Prosedur Kompleks untuk Keterampilan Sehari-hari',
        'Menyusun Karya Ilmiah Populer dan Surat Resmi Baku',
      ],
      paketA: [
        'Membaca Pemahaman dan Menulis Teks Narasi Cerita Rakyat',
        'Menulis Kalimat Efektif dan Paragraf Deskripsi Lingkungan',
        'Teks Petunjuk Sederhana dan Percakapan Santun',
        'Meringkas Bacaan dan Menceritakan Pengalaman Sehari-hari',
      ],
    },
  },
  {
    keywords: ['pancasila', 'ppkn', 'kewarganegaraan', 'pkn'],
    topics: {
      default: [
        'Penerapan Nilai-Nilai Pancasila dalam Kehidupan Bermasyarakat',
        'Hak dan Kewajiban Warga Negara serta Demokrasi Konstitusional',
        'Bhinneka Tunggal Ika, Toleransi, dan Kerukunan Sosial',
        'Sistem Pemerintahan, Hukum, dan Partisipasi Warga Negara',
      ],
    },
  },
  {
    keywords: ['agama islam', 'pai', 'budi pekerti'],
    topics: {
      default: [
        'Akhlak Mulia, Kejujuran, dan Etos Kerja dalam Islam',
        'Fiqih Ibadah dan Muamalah Transaksi Ekonomi Syariah',
        'Toleransi, Moderasi Beragama, dan Ukhuwah Islamiyah',
        'Keteladanan Sejarah Peradaban Islam dan Dakwah Rahmatan lil Alamin',
      ],
    },
  },
  {
    keywords: ['kewirausahaan', 'prakarya', 'pkwu', 'kwu'],
    topics: {
      default: [
        'Perencanaan Usaha Mikro dan Analisis Peluang Pasar Lokal',
        'Pengolahan, Pengemasan, dan Penentuan Harga Pokok Produk',
        'Pemasaran Digital UMKM dan Pelayanan Pelanggan',
        'Pembukuan Sederhana, Arus Kas, dan Evaluasi Usaha',
      ],
    },
  },
  {
    keywords: ['matematika', 'mtk'],
    topics: {
      default: [
        'Aritmatika Sosial: Laba, Rugi, Diskon, dan Pajak',
        'Statistika Deskriptif: Mean, Median, Modus, dan Penyajian Data',
        'Sistem Persamaan Linear dan Penerapannya dalam Masalah Nyata',
        'Perbandingan, Skala, dan Geometri Bangun Datar-Ruang',
      ],
      paketA: [
        'Operasi Hitung Bilangan Cacah dan Pecahan dalam Belanja Harian',
        'Pengukuran Panjang, Berat, Waktu, dan Satuan Baku',
        'Bangun Datar, Keliling, dan Luas Sederhana',
        'Membaca Diagram Batang dan Tabel Data Sederhana',
      ],
    },
  },
  {
    keywords: ['ipas'],
    topics: {
      default: [
        'Ekosistem, Interaksi Makhluk Hidup, dan Pelestarian Lingkungan',
        'Perubahan Wujud Zat, Energi Terbarukan, dan Pemanfaatannya',
        'Kondisi Geografis Daerah, Kegiatan Ekonomi, dan Kearifan Lokal',
        'Sistem Organ Tubuh Manusia dan Pola Hidup Sehat',
      ],
    },
  },
  {
    keywords: ['ipa', 'ilmu pengetahuan alam', 'fisika', 'kimia', 'biologi'],
    topics: {
      default: [
        'Klasifikasi Makhluk Hidup, Ekosistem, dan Pelestarian Alam',
        'Zat, Sifat Fisika-Kimia, dan Perubahan Materi Sehari-hari',
        'Sistem Organ Tubuh Manusia, Nutrisi, dan Kesehatan',
        'Energi, Listrik Sederhana, dan Pemanfaatan Energi Terbarukan',
      ],
    },
  },
  {
    keywords: ['ips', 'ilmu pengetahuan sosial'],
    topics: {
      default: [
        'Kegiatan Ekonomi Masyarakat, Produksi, Distribusi, dan Konsumsi',
        'Interaksi Sosial, Mobilitas Sosial, dan Keragaman Budaya',
        'Kondisi Geografis Indonesia dan Pemanfaatan Sumber Daya Alam',
        'Perubahan Sosial dan Pembangunan Berkelanjutan di Daerah',
      ],
    },
  },
  {
    keywords: ['sejarah'],
    topics: {
      default: [
        'Konsep Berpikir Sejarah: Diakronis, Sinkronis, dan Kronologis',
        'Perkembangan Kerajaan Nusantara dan Jalur Rempah Indonesia',
        'Pergerakan Nasional dan Proklamasi Kemerdekaan Indonesia',
        'Sejarah Lokal Daerah dan Peran Masyarakat dalam Pembangunan',
      ],
    },
  },
  {
    keywords: ['ekonomi'],
    topics: {
      default: [
        'Kebutuhan, Kelangkaan, Biaya Peluang, dan Literasi Keuangan',
        'Mekanisme Pasar, Permintaan, Penawaran, dan Harga Keseimbangan',
        'Manajemen Keuangan Usaha Mikro, Koperasi, dan Lembaga Keuangan',
        'Pendapatan Nasional, Inflasi, dan Pemberdayaan Ekonomi Lokal',
      ],
    },
  },
  {
    keywords: ['seni', 'sbd', 'sbdp', 'budaya'],
    topics: {
      default: [
        'Apresiasi dan Kreasi Seni Rupa Motif Tradisional Nusantara',
        'Pembuatan Karya Kerajinan Fungsional dari Bahan Lokal',
        'Unsur Seni Musik, Pola Irama, dan Lagu Daerah Indonesia',
        'Ekspresi Tari Kreasi dan Pementasan Budaya Lokal',
      ],
    },
  },
  {
    keywords: ['pjok', 'olahraga', 'jasmani', 'kesehatan'],
    topics: {
      default: [
        'Kebugaran Jasmani, Latihan Daya Tahan, dan Pola Hidup Aktif',
        'Teknik Dasar Permainan Bola Besar dan Sportivitas Tim',
        'Pola Makan Gizi Seimbang dan Pencegahan Penyakit Tidak Menular',
        'Keselamatan Diri, Pertolongan Pertama (P3K), dan Kesehatan Lingkungan',
      ],
    },
  },
  {
    keywords: ['pramuka', 'kepramukaan'],
    topics: {
      default: [
        'Nilai Dasa Darma, Tri Satya, dan Kepemimpinan Regu',
        'Teknik Tali-Temali, Simpul Dasar, dan Pioneering Sederhana',
        'Navigasi Kompas, Peta Lapangan, dan Tanda Jejak',
        'Bakti Masyarakat, Pertolongan Pertama, dan Tanggap Bencana',
      ],
    },
  },
  {
    keywords: ['menjahit', 'tata busana', 'keterampilan'],
    topics: {
      default: [
        'Pengenalan Mesin Jahit, Peralatan Jahit, dan Keselamatan Kerja',
        'Teknik Mengukur Tubuh dan Membuat Pola Dasar Busana',
        'Teknik Memotong Bahan, Menjahit Kampuh, dan Penyelesaian Kelim',
        'Pembuatan Produk Jahit Sederhana Siap Jual (Tas / Busana Harian)',
      ],
    },
  },
];

const LEGACY_AUTO_TOPICS = new Set<string>([
  'menulis teks argumentasi berbasis data sosial ekonomi lokal',
  'menulis teks argumentasi berbasis data sosial ekonomi',
  'teks argumentasi, paragraf deduktif-induktif, dan data fakta sosial',
  'teks narasi & cerita rakyat nusantara',
  'operasi hitung pecahan dalam belanja harian',
  'menjaga kebersihan & kesehatan lingkungan rumah',
  'aritmatika sosial: laba, rugi, & diskon umkm',
  'teks prosedur membuat produk kerajinan lokal',
  'sistem pencernaan & pola makan bergizi',
  'perencanaan usaha mikro & pembukuan sederhana',
  'statistika deskriptif untuk survei masyarakat',
]);

const ALL_PRESET_TOPICS_LOWER = new Set<string>(LEGACY_AUTO_TOPICS);
SUBJECT_TOPIC_GROUPS.forEach((group) => {
  [
    ...group.topics.default,
    ...(group.topics.paketA || []),
    ...(group.topics.paketB || []),
    ...(group.topics.paketC || []),
  ].forEach((topic) => ALL_PRESET_TOPICS_LOWER.add(topic.toLowerCase()));
});

/**
 * Mengembalikan daftar saran topik/materi yang relevan dengan mata pelajaran dan jenjang Paket.
 */
export function getTopicSuggestionsForSubject(
  mapelName: string,
  paket: PaketType
): string[] {
  const lower = (mapelName || '').toLowerCase();
  for (const group of SUBJECT_TOPIC_GROUPS) {
    if (group.keywords.some((kw) => lower.includes(kw))) {
      if (paket === 'Paket A' && group.topics.paketA) return group.topics.paketA;
      if (paket === 'Paket B' && group.topics.paketB) return group.topics.paketB;
      if (paket === 'Paket C' && group.topics.paketC) return group.topics.paketC;
      return group.topics.default;
    }
  }

  const cleanMapel = (mapelName || 'Mata Pelajaran').trim();
  return [
    `Konsep Dasar dan Penerapan ${cleanMapel} dalam Kehidupan Sehari-hari`,
    `Analisis Masalah Kontekstual pada Materi ${cleanMapel}`,
    `Praktik dan Proyek Terapan ${cleanMapel} Berbasis Lingkungan Lokal`,
  ];
}

/**
 * Mengecek apakah teks materi merupakan preset otomatis (bukan ketikan kustom guru)
 * sehingga aman diperbarui otomatis ketika guru mengganti mata pelajaran.
 */
export function isAutoGeneratedTopic(topic: string): boolean {
  const clean = (topic || '').trim().toLowerCase();
  if (!clean) return true;
  if (ALL_PRESET_TOPICS_LOWER.has(clean)) return true;
  if (
    clean.startsWith('konsep dasar dan penerapan ') ||
    clean.startsWith('analisis masalah kontekstual pada materi ') ||
    clean.startsWith('praktik dan proyek terapan ')
  ) {
    return true;
  }
  return false;
}
