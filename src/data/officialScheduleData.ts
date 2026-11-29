import { Classroom, PaketType, Student } from '../types/siakad';
import { resolveStudentPlacement } from '../utils/excelUtils';

export type ScheduleDay = 'Sabtu' | 'Minggu';

export type ScheduleTrackId = 'paket_a' | 'paket_b' | 'paket_c_e' | 'paket_c_f';

export interface ScheduleTrackDefinition {
  id: ScheduleTrackId;
  paket: PaketType;
  shortLabel: string;
  label: string;
  faseLabel: string;
  kelasLabel: string;
}

export interface ScheduleTutorDefinition {
  code: number;
  name: string;
  subjectsLabel: string;
  matchTokens: string[];
}

export interface ScheduleCellEntry {
  subject: string;
  tutorCode: number;
}

export interface OfficialScheduleRow {
  id: string;
  day: ScheduleDay;
  startTime: string;
  endTime: string;
  jamKe: string;
  isBreak?: boolean;
  breakLabel?: string;
  cells?: Record<ScheduleTrackId, ScheduleCellEntry>;
}

export interface TeacherPersonalSlot {
  id: string;
  day: ScheduleDay;
  startTime: string;
  endTime: string;
  jamKe: string;
  subject: string;
  trackIds: ScheduleTrackId[];
  trackSummary: string;
  tutorCode: number;
}

export interface StudentPersonalSlot {
  id: string;
  day: ScheduleDay;
  startTime: string;
  endTime: string;
  jamKe: string;
  isBreak: boolean;
  subject: string;
  tutorCode: number | null;
  tutorName: string;
}

export const OFFICIAL_SCHEDULE_PDF_PATH =
  '/assets/aistudio/JADWAL_REVISI_TERBARU_LAGI_adc259f2.pdf';

export const OFFICIAL_SCHEDULE_META = {
  title: 'Jadwal Pelajaran Resmi PKBM An Nur Karisma',
  institutionName: 'Pusat Kegiatan Belajar Masyarakat (PKBM) An Nur Karisma',
  programScope: 'Paket A, B dan C',
  academicYear: '2026/2027',
  issuedLocationDate: 'Cipanas, 15 Juli 2026',
  principalName: 'Herni Ratnasari, S.Tr.Akun',
  principalTitle: 'Kepala Sekolah',
  vicePrincipalCurriculumName: 'Siti Wulansari, S.S',
  vicePrincipalCurriculumTitle: 'Wakil Kepala Bid Kurikulum',
  pdfUrl: OFFICIAL_SCHEDULE_PDF_PATH,
};

export const OFFICIAL_SCHEDULE_TRACKS: ScheduleTrackDefinition[] = [
  {
    id: 'paket_a',
    paket: 'Paket A',
    shortLabel: 'Paket A',
    label: 'Paket A',
    faseLabel: 'Fase A, B & C',
    kelasLabel: 'Kelas I–VI',
  },
  {
    id: 'paket_b',
    paket: 'Paket B',
    shortLabel: 'Paket B',
    label: 'Paket B',
    faseLabel: 'Fase D',
    kelasLabel: 'Kelas VII–IX',
  },
  {
    id: 'paket_c_e',
    paket: 'Paket C',
    shortLabel: 'Paket C (X–XI)',
    label: 'Paket C · Fase E',
    faseLabel: 'Fase E',
    kelasLabel: 'Kelas X–XI',
  },
  {
    id: 'paket_c_f',
    paket: 'Paket C',
    shortLabel: 'Paket C (XII)',
    label: 'Paket C · Fase F',
    faseLabel: 'Fase F',
    kelasLabel: 'Kelas XII',
  },
];

export const OFFICIAL_SCHEDULE_TUTORS: ScheduleTutorDefinition[] = [
  {
    code: 1,
    name: 'Siti Wulansari, S.S',
    subjectsLabel: 'Bahasa Inggris / Conversation',
    matchTokens: ['siti wulansari', 'wulansari'],
  },
  {
    code: 2,
    name: 'Reny Febriyani, S.Sos',
    subjectsLabel: 'Bahasa Indonesia / PKN',
    matchTokens: ['reny febriyani', 'reni febriyani', 'febriyani'],
  },
  {
    code: 3,
    name: 'Ema Siti Syamsiah',
    subjectsLabel: 'PAI / KWU',
    matchTokens: ['ema siti', 'syamsiah', 'ema'],
  },
  {
    code: 4,
    name: 'Suherman, S.Pd',
    subjectsLabel: 'IPS / Sejarah / Pramuka',
    matchTokens: ['suherman'],
  },
  {
    code: 5,
    name: 'Ahmad Reza Pahlevi, S.Pd',
    subjectsLabel: 'TIK / Geografi / Sosiologi',
    matchTokens: ['ahmad reza', 'reza pahlevi', 'pahlevi'],
  },
  {
    code: 6,
    name: 'Muhamad Rizki Pribadi, S.Pd',
    subjectsLabel: 'Angklung',
    matchTokens: ['muhamad rizki', 'muhammad rizki', 'rizki pribadi', 'pribadi'],
  },
  {
    code: 7,
    name: 'Didah Dahlia, S.Pd',
    subjectsLabel: 'IPA / Matematika / SBD / PJOK',
    matchTokens: ['didah dahlia', 'didah', 'dahlia'],
  },
  {
    code: 8,
    name: 'Siti Khodijah Aliyatussalamah, S.Pd',
    subjectsLabel: 'IPAS / Ekonomi',
    matchTokens: ['siti khodijah', 'khodijah', 'aliyatussalamah'],
  },
  {
    code: 9,
    name: 'M. Nabil Abdullah',
    subjectsLabel: 'Tahfidz',
    matchTokens: ['nabil abdullah', 'm. nabil', 'm nabil', 'nabil'],
  },
];

export const TUTOR_BY_CODE: Record<number, ScheduleTutorDefinition> =
  OFFICIAL_SCHEDULE_TUTORS.reduce(
    (acc, tutor) => {
      acc[tutor.code] = tutor;
      return acc;
    },
    {} as Record<number, ScheduleTutorDefinition>
  );

export const OFFICIAL_SCHEDULE_ROWS: OfficialScheduleRow[] = [
  // ======================== SABTU ========================
  {
    id: 'sabtu_1',
    day: 'Sabtu',
    startTime: '07:30',
    endTime: '08:15',
    jamKe: '1',
    cells: {
      paket_a: { subject: 'TAHFIDZ', tutorCode: 9 },
      paket_b: { subject: 'TAHFIDZ', tutorCode: 9 },
      paket_c_e: { subject: 'TAHFIDZ', tutorCode: 9 },
      paket_c_f: { subject: 'TAHFIDZ', tutorCode: 9 },
    },
  },
  {
    id: 'sabtu_2',
    day: 'Sabtu',
    startTime: '08:15',
    endTime: '08:45',
    jamKe: '2',
    cells: {
      paket_a: { subject: 'IPA', tutorCode: 7 },
      paket_b: { subject: 'IPA', tutorCode: 7 },
      paket_c_e: { subject: 'Bahasa Inggris', tutorCode: 1 },
      paket_c_f: { subject: 'PKN', tutorCode: 2 },
    },
  },
  {
    id: 'sabtu_3',
    day: 'Sabtu',
    startTime: '08:45',
    endTime: '09:15',
    jamKe: '3',
    cells: {
      paket_a: { subject: 'Seni Budaya', tutorCode: 7 },
      paket_b: { subject: 'Seni Budaya', tutorCode: 7 },
      paket_c_e: { subject: 'Bahasa Inggris', tutorCode: 1 },
      paket_c_f: { subject: 'Bahasa Indonesia', tutorCode: 2 },
    },
  },
  {
    id: 'sabtu_4',
    day: 'Sabtu',
    startTime: '09:15',
    endTime: '09:45',
    jamKe: '4',
    cells: {
      paket_a: { subject: 'Bahasa Inggris', tutorCode: 1 },
      paket_b: { subject: 'Bahasa Inggris', tutorCode: 1 },
      paket_c_e: { subject: 'Bahasa Indonesia', tutorCode: 2 },
      paket_c_f: { subject: 'Matematika', tutorCode: 7 },
    },
  },
  {
    id: 'sabtu_5',
    day: 'Sabtu',
    startTime: '09:45',
    endTime: '10:15',
    jamKe: '5',
    cells: {
      paket_a: { subject: 'PAI', tutorCode: 3 },
      paket_b: { subject: 'PAI', tutorCode: 3 },
      paket_c_e: { subject: 'PKN', tutorCode: 2 },
      paket_c_f: { subject: 'Seni Budaya', tutorCode: 7 },
    },
  },
  {
    id: 'sabtu_6_break',
    day: 'Sabtu',
    startTime: '10:15',
    endTime: '10:45',
    jamKe: '6',
    isBreak: true,
    breakLabel: 'Istirahat',
  },
  {
    id: 'sabtu_7',
    day: 'Sabtu',
    startTime: '10:45',
    endTime: '11:15',
    jamKe: '7',
    cells: {
      paket_a: { subject: 'Bahasa Indonesia', tutorCode: 2 },
      paket_b: { subject: 'Bahasa Indonesia', tutorCode: 2 },
      paket_c_e: { subject: 'PAI', tutorCode: 3 },
      paket_c_f: { subject: 'Bahasa Inggris', tutorCode: 1 },
    },
  },
  {
    id: 'sabtu_8',
    day: 'Sabtu',
    startTime: '11:15',
    endTime: '11:45',
    jamKe: '8',
    cells: {
      paket_a: { subject: 'PKN', tutorCode: 2 },
      paket_b: { subject: 'PKN', tutorCode: 2 },
      paket_c_e: { subject: 'Kewirausahaan', tutorCode: 3 },
      paket_c_f: { subject: 'Geografi', tutorCode: 5 },
    },
  },
  {
    id: 'sabtu_9',
    day: 'Sabtu',
    startTime: '11:45',
    endTime: '12:15',
    jamKe: '9',
    cells: {
      paket_a: { subject: 'Kewirausahaan', tutorCode: 3 },
      paket_b: { subject: 'Kewirausahaan', tutorCode: 3 },
      paket_c_e: { subject: 'Sejarah', tutorCode: 4 },
      paket_c_f: { subject: 'Sosiologi', tutorCode: 5 },
    },
  },
  {
    id: 'sabtu_9_pramuka',
    day: 'Sabtu',
    startTime: '12:15',
    endTime: '12:45',
    jamKe: '9',
    cells: {
      paket_a: { subject: 'PRAMUKA', tutorCode: 4 },
      paket_b: { subject: 'PRAMUKA', tutorCode: 4 },
      paket_c_e: { subject: 'PRAMUKA', tutorCode: 4 },
      paket_c_f: { subject: 'PRAMUKA', tutorCode: 4 },
    },
  },

  // ======================== MINGGU ========================
  {
    id: 'minggu_1',
    day: 'Minggu',
    startTime: '07:30',
    endTime: '08:15',
    jamKe: '1',
    cells: {
      paket_a: { subject: 'PJOK', tutorCode: 7 },
      paket_b: { subject: 'PJOK', tutorCode: 7 },
      paket_c_e: { subject: 'PJOK', tutorCode: 7 },
      paket_c_f: { subject: 'PJOK', tutorCode: 7 },
    },
  },
  {
    id: 'minggu_2',
    day: 'Minggu',
    startTime: '08:15',
    endTime: '08:45',
    jamKe: '2',
    cells: {
      paket_a: { subject: 'PJOK', tutorCode: 7 },
      paket_b: { subject: 'PJOK', tutorCode: 7 },
      paket_c_e: { subject: 'PJOK', tutorCode: 7 },
      paket_c_f: { subject: 'PJOK', tutorCode: 7 },
    },
  },
  {
    id: 'minggu_3',
    day: 'Minggu',
    startTime: '08:45',
    endTime: '09:15',
    jamKe: '3',
    cells: {
      paket_a: { subject: 'Matematika', tutorCode: 7 },
      paket_b: { subject: 'Matematika', tutorCode: 7 },
      paket_c_e: { subject: 'TIK', tutorCode: 5 },
      paket_c_f: { subject: 'PAI', tutorCode: 3 },
    },
  },
  {
    id: 'minggu_4',
    day: 'Minggu',
    startTime: '09:15',
    endTime: '09:45',
    jamKe: '4',
    cells: {
      paket_a: { subject: 'IPS', tutorCode: 4 },
      paket_b: { subject: 'IPS', tutorCode: 4 },
      paket_c_e: { subject: 'TIK', tutorCode: 5 },
      paket_c_f: { subject: 'Kewirausahaan', tutorCode: 3 },
    },
  },
  {
    id: 'minggu_5_break',
    day: 'Minggu',
    startTime: '09:45',
    endTime: '10:15',
    jamKe: '5',
    isBreak: true,
    breakLabel: 'Istirahat',
  },
  {
    id: 'minggu_6',
    day: 'Minggu',
    startTime: '10:15',
    endTime: '10:45',
    jamKe: '6',
    cells: {
      paket_a: { subject: 'TIK', tutorCode: 5 },
      paket_b: { subject: 'TIK', tutorCode: 5 },
      paket_c_e: { subject: 'Matematika', tutorCode: 7 },
      paket_c_f: { subject: 'Sejarah', tutorCode: 4 },
    },
  },
  {
    id: 'minggu_7',
    day: 'Minggu',
    startTime: '10:45',
    endTime: '11:15',
    jamKe: '7',
    cells: {
      paket_a: { subject: 'TIK', tutorCode: 5 },
      paket_b: { subject: 'TIK', tutorCode: 5 },
      paket_c_e: { subject: 'Seni Budaya', tutorCode: 7 },
      paket_c_f: { subject: 'Ekonomi', tutorCode: 8 },
    },
  },
  {
    id: 'minggu_8',
    day: 'Minggu',
    startTime: '11:15',
    endTime: '11:45',
    jamKe: '8',
    cells: {
      paket_a: { subject: 'Angklung', tutorCode: 6 },
      paket_b: { subject: 'Angklung', tutorCode: 6 },
      paket_c_e: { subject: 'IPAS', tutorCode: 8 },
      paket_c_f: { subject: 'TIK', tutorCode: 5 },
    },
  },
  {
    id: 'minggu_9',
    day: 'Minggu',
    startTime: '12:15',
    endTime: '12:45',
    jamKe: '9',
    cells: {
      paket_a: { subject: 'Angklung', tutorCode: 6 },
      paket_b: { subject: 'Angklung', tutorCode: 6 },
      paket_c_e: { subject: 'Angklung', tutorCode: 6 },
      paket_c_f: { subject: 'TIK', tutorCode: 5 },
    },
  },
];

export function matchTutorByName(rawName?: string | null): ScheduleTutorDefinition | null {
  if (!rawName) return null;
  const normalized = rawName.toLowerCase().replace(/[^a-z\s]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!normalized) return null;

  for (const tutor of OFFICIAL_SCHEDULE_TUTORS) {
    if (tutor.matchTokens.some((token) => normalized.includes(token))) {
      return tutor;
    }
  }
  return null;
}

export function resolveStudentScheduleTrack(
  student: Student | null,
  classes: Classroom[],
  fallbackClassLabel?: string
): ScheduleTrackDefinition {
  const placement = student ? resolveStudentPlacement(student, classes) : null;
  const paket = placement?.paket || student?.paket || 'Paket C';
  const rawClassName = (
    placement?.className ||
    student?.className ||
    fallbackClassLabel ||
    ''
  ).toUpperCase();

  if (paket === 'Paket A') {
    return OFFICIAL_SCHEDULE_TRACKS[0];
  }
  if (paket === 'Paket B') {
    return OFFICIAL_SCHEDULE_TRACKS[1];
  }

  // Paket C: distinguish Fase F (Kelas 12 / XII) vs Fase E (Kelas 10-11 / X-XI)
  const isGrade12 =
    /\b(12|XII)\b/.test(rawClassName) ||
    rawClassName.includes('FASE F') ||
    rawClassName.includes('KELAS 12');

  return isGrade12 ? OFFICIAL_SCHEDULE_TRACKS[3] : OFFICIAL_SCHEDULE_TRACKS[2];
}

function summarizeTracks(trackIds: ScheduleTrackId[]): string {
  if (trackIds.length === 4) {
    return 'Semua Paket (A, B, C Fase E & F)';
  }
  const labels = trackIds.map((id) => {
    const found = OFFICIAL_SCHEDULE_TRACKS.find((t) => t.id === id);
    return found ? found.shortLabel : id;
  });
  return labels.join(' & ');
}

export function getTeacherPersonalSchedule(tutorCode: number): TeacherPersonalSlot[] {
  const slots: TeacherPersonalSlot[] = [];

  for (const row of OFFICIAL_SCHEDULE_ROWS) {
    if (row.isBreak || !row.cells) continue;

    // Group matching tracks by subject (usually 1 subject per tutor per time slot)
    const bySubject = new Map<string, ScheduleTrackId[]>();
    for (const track of OFFICIAL_SCHEDULE_TRACKS) {
      const cell = row.cells[track.id];
      if (cell && cell.tutorCode === tutorCode) {
        const list = bySubject.get(cell.subject) || [];
        list.push(track.id);
        bySubject.set(cell.subject, list);
      }
    }

    bySubject.forEach((trackIds, subject) => {
      slots.push({
        id: `${row.id}_${tutorCode}_${subject}`,
        day: row.day,
        startTime: row.startTime,
        endTime: row.endTime,
        jamKe: row.jamKe,
        subject,
        trackIds,
        trackSummary: summarizeTracks(trackIds),
        tutorCode,
      });
    });
  }

  return slots;
}

export function getStudentTrackSchedule(trackId: ScheduleTrackId): StudentPersonalSlot[] {
  return OFFICIAL_SCHEDULE_ROWS.map((row) => {
    if (row.isBreak || !row.cells) {
      return {
        id: `${row.id}_${trackId}`,
        day: row.day,
        startTime: row.startTime,
        endTime: row.endTime,
        jamKe: row.jamKe,
        isBreak: true,
        subject: row.breakLabel || 'Istirahat',
        tutorCode: null,
        tutorName: '',
      };
    }

    const cell = row.cells[trackId];
    const tutor = TUTOR_BY_CODE[cell.tutorCode];
    return {
      id: `${row.id}_${trackId}`,
      day: row.day,
      startTime: row.startTime,
      endTime: row.endTime,
      jamKe: row.jamKe,
      isBreak: false,
      subject: cell.subject,
      tutorCode: cell.tutorCode,
      tutorName: tutor ? tutor.name : `Tutor #${cell.tutorCode}`,
    };
  });
}

export function getTutorSessionCounts(tutorCode: number): {
  sabtu: number;
  minggu: number;
  total: number;
} {
  const slots = getTeacherPersonalSchedule(tutorCode);
  const sabtu = slots.filter((s) => s.day === 'Sabtu').length;
  const minggu = slots.filter((s) => s.day === 'Minggu').length;
  return { sabtu, minggu, total: sabtu + minggu };
}
