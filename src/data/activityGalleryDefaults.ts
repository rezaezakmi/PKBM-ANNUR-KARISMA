import { getTenantStorageKey, InstitutionId } from '../lib/institution';
import { ActivityGalleryPhoto, GallerySlotId } from '../types/siakad';
import kbmPaketAImg from '../assets/images/kbm_paket_a_literasi_1795259573250.jpg';
import kbmPaketBImg from '../assets/images/kbm_paket_b_sains_1795259572393.jpg';
import kbmPaketCImg from '../assets/images/kbm_paket_c_diskusi_1795259572176.jpg';
import kbmKelasOnlineImg from '../assets/images/kbm_kelas_online_1795259572173.jpg';
import kbmKeterampilanP5Img from '../assets/images/kbm_keterampilan_p5_1795259573338.jpg';

export const GALLERY_SLOT_IDS: GallerySlotId[] = [
  'slot_1',
  'slot_2',
  'slot_3',
  'slot_4',
  'slot_5',
];

export const PUBLIC_GALLERY_CACHE_KEY = 'siakad_public_kbm_gallery_v1';

export const GALLERY_PAKET_LABELS = [
  'Paket A',
  'Paket B',
  'Paket C',
  'Kelas Online',
  'Projek P5',
  'Kegiatan PKBM',
] as const;

export const DEFAULT_ACTIVITY_GALLERY_PHOTOS: ActivityGalleryPhoto[] = [
  {
    id: 'slot_1',
    slotIndex: 1,
    title: 'Pendampingan Literasi & Numerasi Paket A',
    caption:
      'Tutor membimbing warga belajar Paket A dalam membaca pemahaman dan latihan numerasi dasar secara hangat di ruang kelas.',
    paketLabel: 'Paket A',
    imageUrl: kbmPaketAImg,
    isCustom: false,
  },
  {
    id: 'slot_2',
    slotIndex: 2,
    title: 'Praktik Matematika & Sains Paket B',
    caption:
      'Warga belajar Paket B mengeksplorasi konsep geometri dan ilmu pengetahuan alam bersama tutor menggunakan alat peraga visual.',
    paketLabel: 'Paket B',
    imageUrl: kbmPaketBImg,
    isCustom: false,
  },
  {
    id: 'slot_3',
    slotIndex: 3,
    title: 'Diskusi Modul & Presentasi Paket C',
    caption:
      'Pembelajaran kolaboratif warga belajar Paket C membahas studi kasus Kurikulum Merdeka dengan modul ajar dan perangkat digital.',
    paketLabel: 'Paket C',
    imageUrl: kbmPaketCImg,
    isCustom: false,
  },
  {
    id: 'slot_4',
    slotIndex: 4,
    title: 'Sesi Interaktif Kelas Online PKBM',
    caption:
      'Tutor memandu pembelajaran daring fleksibel lintas Paket A, B, dan C sehingga warga belajar tetap terhubung dari mana saja.',
    paketLabel: 'Kelas Online',
    imageUrl: kbmKelasOnlineImg,
    isCustom: false,
  },
  {
    id: 'slot_5',
    slotIndex: 5,
    title: 'Workshop Projek P5 & Keterampilan Digital',
    caption:
      'Kegiatan penguatan profil pelajar dan pemberdayaan keterampilan kewirausahaan kreatif bagi warga belajar pendidikan kesetaraan.',
    paketLabel: 'Projek P5',
    imageUrl: kbmKeterampilanP5Img,
    isCustom: false,
  },
];

export function mergeGalleryPhotosWithDefaults(
  remoteItems: Array<Partial<Omit<ActivityGalleryPhoto, 'id'>> & { id: string }>
): ActivityGalleryPhoto[] {
  const remoteMap = new Map<string, Partial<Omit<ActivityGalleryPhoto, 'id'>>>();
  remoteItems.forEach((item) => {
    if (GALLERY_SLOT_IDS.includes(item.id as GallerySlotId)) {
      remoteMap.set(item.id, item);
    }
  });

  return DEFAULT_ACTIVITY_GALLERY_PHOTOS.map((fallback) => {
    const remote = remoteMap.get(fallback.id);
    if (!remote) return fallback;
    const rawUrl = typeof remote.imageUrl === 'string' ? remote.imageUrl.trim() : '';
    const isStaleDevAssetPath = rawUrl.startsWith('/src/assets/images/');
    const validImage =
      rawUrl.length > 10 && !isStaleDevAssetPath ? rawUrl : fallback.imageUrl;
    return {
      ...fallback,
      title:
        typeof remote.title === 'string' && remote.title.trim().length >= 2
          ? remote.title.trim()
          : fallback.title,
      caption:
        typeof remote.caption === 'string'
          ? remote.caption.trim()
          : fallback.caption,
      paketLabel:
        typeof remote.paketLabel === 'string' && remote.paketLabel.trim().length > 0
          ? remote.paketLabel.trim()
          : fallback.paketLabel,
      imageUrl: validImage,
      isCustom: validImage !== fallback.imageUrl || Boolean(remote.updatedBy),
      updatedBy: typeof remote.updatedBy === 'string' ? remote.updatedBy : undefined,
      updatedAt: typeof remote.updatedAt === 'string' ? remote.updatedAt : undefined,
    };
  });
}

export function readCachedPublicGalleryPhotos(
  institutionId: InstitutionId = 'annur_karisma'
): ActivityGalleryPhoto[] {
  try {
    const raw = localStorage.getItem(getTenantStorageKey(PUBLIC_GALLERY_CACHE_KEY, institutionId));
    if (!raw) return DEFAULT_ACTIVITY_GALLERY_PHOTOS;
    const parsed = JSON.parse(raw) as Array<Partial<ActivityGalleryPhoto> & { id: string }>;
    if (!Array.isArray(parsed)) return DEFAULT_ACTIVITY_GALLERY_PHOTOS;
    return mergeGalleryPhotosWithDefaults(parsed);
  } catch {
    return DEFAULT_ACTIVITY_GALLERY_PHOTOS;
  }
}

export function writeCachedPublicGalleryPhotos(
  photos: ActivityGalleryPhoto[],
  institutionId: InstitutionId = 'annur_karisma'
): void {
  try {
    localStorage.setItem(
      getTenantStorageKey(PUBLIC_GALLERY_CACHE_KEY, institutionId),
      JSON.stringify(photos)
    );
  } catch {
    // Ignore localStorage quota issues
  }
}
