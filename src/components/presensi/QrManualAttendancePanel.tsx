import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  AlertTriangle,
  Camera,
  CameraOff,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  Keyboard,
  Loader2,
  QrCode,
  Search,
  UserCheck,
  VideoOff,
} from 'lucide-react';
import {
  getDoc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { db } from '../../lib/firebase';
import { tenantCollection, tenantDoc } from '../../lib/institution';
import {
  AttendanceStatus,
  AttendanceStudentRecord,
  Classroom,
  Student,
  Subject,
} from '../../types/siakad';

export interface AttendanceCheckinRecord {
  id: string;
  date: string;
  classId: string;
  className: string;
  subjectId: string;
  subjectName: string;
  studentId: string;
  studentUid: string;
  studentNis: string;
  studentName: string;
  status: 'Hadir' | 'Izin' | 'Sakit';
  method: 'qr_scan' | 'manual_fallback';
  sessionCode: string;
  cameraIssueReason: string;
  note: string;
  verifiedByTeacher: boolean;
  createdAtIso: string;
}

interface BarcodeDetectorLike {
  detect: (source: HTMLVideoElement) => Promise<Array<{ rawValue?: string }>>;
}

const CAMERA_ISSUE_PRESETS = [
  'Kamera tidak dapat diakses / izin ditolak',
  'Perangkat tidak memiliki kamera',
  'Kamera rusak / buram / tidak bisa fokus QR',
  'QR Code sulit terbaca karena pencahayaan',
  'Kendala teknis lainnya',
];

function sanitizeDocIdPart(val: string, maxLen = 28): string {
  return (val || 'x').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, maxLen) || 'x';
}

export function generateSessionCheckinCode(
  classId: string,
  subjectId: string,
  date: string
): string {
  const input = `${classId}|${subjectId}|${date}|pkbm-presensi`;
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const num = (hash >>> 0) % 9000 + 1000;
  return `PK-${num}`;
}

function buildSessionQrPayload(
  classId: string,
  subjectId: string,
  date: string,
  code: string
): string {
  return `SIAKAD-PRESENSI|${classId}|${subjectId}|${date}|${code}`;
}

function describeCameraError(err: unknown): { message: string; presetReason: string } {
  const name =
    err && typeof err === 'object' && 'name' in err ? String((err as { name: string }).name) : '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return {
      message:
        'Akses kamera ditolak oleh peramban atau perangkat. Gunakan opsi Absensi Manual agar kehadiran tetap tercatat.',
      presetReason: 'Kamera tidak dapat diakses / izin ditolak',
    };
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || name === 'OverconstrainedError') {
    return {
      message:
        'Kamera tidak ditemukan pada perangkat ini. Silakan beralih ke opsi Absensi Manual sebagai cadangan.',
      presetReason: 'Perangkat tidak memiliki kamera',
    };
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return {
      message:
        'Kamera sedang dipakai aplikasi lain atau mengalami gangguan perangkat keras. Gunakan Absensi Manual.',
      presetReason: 'Kamera rusak / buram / tidak bisa fokus QR',
    };
  }
  return {
    message:
      'Kamera tidak dapat dijalankan pada peramban ini. Silakan gunakan opsi Absensi Manual sebagai cadangan.',
    presetReason: 'Kamera tidak dapat diakses / izin ditolak',
  };
}

function formatTimeShort(iso: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
}

interface TeacherQrManualProps {
  mode: 'teacher';
  selectedClass: Classroom | undefined;
  selectedSubject: Subject | undefined;
  selectedDate: string;
  classStudents: Student[];
  draftRecords: AttendanceStudentRecord[];
  onRecordStudentStatus: (studentId: string, status: AttendanceStatus, note?: string) => void;
  onSyncCheckinsToDraft: (checkins: AttendanceCheckinRecord[]) => void;
  onJumpToFullList?: () => void;
}

interface StudentQrManualProps {
  mode: 'student';
  currentStudent: Student | null;
  availableSubjects: Subject[];
  todayDate: string;
}

export type QrManualAttendancePanelProps = TeacherQrManualProps | StudentQrManualProps;

export const QrManualAttendancePanel: React.FC<QrManualAttendancePanelProps> = (props) => {
  const { firebaseUser, institutionId } = useAuth();
  const { showToast } = useToast();

  // Mode tabs
  const [teacherTab, setTeacherTab] = useState<'manual' | 'scan' | 'session_qr'>('scan');
  const [studentTab, setStudentTab] = useState<'scan' | 'manual'>('scan');

  // Camera & QR scanner state
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastScannedRef = useRef<{ value: string; time: number }>({ value: '', time: 0 });
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraStarting, setCameraStarting] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [detectorSupported, setDetectorSupported] = useState(true);

  // Session QR SVG Data URL (Teacher)
  const [sessionQrDataUrl, setSessionQrDataUrl] = useState<string>('');

  // Teacher manual fallback state
  const [manualQuery, setManualQuery] = useState('');
  const [manualStudentId, setManualStudentId] = useState('');
  const [manualStatus, setManualStatus] = useState<AttendanceStatus>('Hadir');
  const [manualReason, setManualReason] = useState(CAMERA_ISSUE_PRESETS[0]);
  const [manualNote, setManualNote] = useState('');
  const [recentRecorded, setRecentRecorded] = useState<
    Array<{ studentName: string; studentNis: string; status: AttendanceStatus; method: 'QR' | 'Manual'; time: string }>
  >([]);

  // Incoming check-ins from Firestore (Teacher view) & own check-ins (Student view)
  const [checkins, setCheckins] = useState<AttendanceCheckinRecord[]>([]);
  const [syncingCheckins, setSyncingCheckins] = useState(false);

  // Student manual fallback form state
  const [studentSubjectId, setStudentSubjectId] = useState<string>('');
  const [studentStatus, setStudentStatus] = useState<'Hadir' | 'Izin' | 'Sakit'>('Hadir');
  const [studentSessionCode, setStudentSessionCode] = useState('');
  const [studentCameraIssue, setStudentCameraIssue] = useState(CAMERA_ISSUE_PRESETS[0]);
  const [studentNote, setStudentNote] = useState('');
  const [submittingStudent, setSubmittingStudent] = useState(false);

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
    setCameraStarting(false);
  }, []);

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, [stopCamera]);

  // Stop camera whenever user leaves scan tab
  useEffect(() => {
    if (props.mode === 'teacher' && teacherTab !== 'scan') {
      stopCamera();
    }
    if (props.mode === 'student' && studentTab !== 'scan') {
      stopCamera();
    }
  }, [props.mode, teacherTab, studentTab, stopCamera]);

  // Teacher session code & QR image
  const teacherSessionCode = useMemo(() => {
    if (props.mode !== 'teacher' || !props.selectedClass || !props.selectedSubject) return '';
    return generateSessionCheckinCode(
      props.selectedClass.id,
      props.selectedSubject.id,
      props.selectedDate
    );
  }, [props]);

  useEffect(() => {
    if (props.mode !== 'teacher' || !props.selectedClass || !props.selectedSubject || !teacherSessionCode) {
      setSessionQrDataUrl('');
      return;
    }
    const payload = buildSessionQrPayload(
      props.selectedClass.id,
      props.selectedSubject.id,
      props.selectedDate,
      teacherSessionCode
    );
    let cancelled = false;
    QRCode.toDataURL(payload, {
      width: 240,
      margin: 2,
      color: { dark: '#0f172a', light: '#ffffff' },
    })
      .then((url) => {
        if (!cancelled) setSessionQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setSessionQrDataUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [props, teacherSessionCode]);

  // Default student subject
  useEffect(() => {
    if (props.mode !== 'student') return;
    if (
      props.availableSubjects.length > 0 &&
      !props.availableSubjects.some((s) => s.id === studentSubjectId)
    ) {
      setStudentSubjectId(props.availableSubjects[0].id);
    }
  }, [props, studentSubjectId]);

  // Subscribe to attendance_checkins in Firestore
  useEffect(() => {
    if (!firebaseUser) {
      setCheckins([]);
      return;
    }

    const colRef = tenantCollection(db, institutionId, 'attendance_checkins');
    let q;
    if (props.mode === 'student') {
      q = query(colRef, where('studentUid', '==', firebaseUser.uid));
    } else {
      if (!props.selectedClass?.id) {
        setCheckins([]);
        return;
      }
      q = query(
        colRef,
        where('classId', '==', props.selectedClass.id),
        where('date', '==', props.selectedDate)
      );
    }

    const unsub = onSnapshot(
      q,
      (snap) => {
        const list: AttendanceCheckinRecord[] = snap.docs
          .map((d) => {
            const data = d.data();
            let createdAtIso = '';
            if (
              data.createdAt &&
              typeof (data.createdAt as { toDate?: () => Date }).toDate === 'function'
            ) {
              createdAtIso = (data.createdAt as { toDate: () => Date }).toDate().toISOString();
            }
            return {
              id: d.id,
              date: String(data.date || ''),
              classId: String(data.classId || ''),
              className: String(data.className || ''),
              subjectId: String(data.subjectId || ''),
              subjectName: String(data.subjectName || ''),
              studentId: String(data.studentId || ''),
              studentUid: String(data.studentUid || ''),
              studentNis: String(data.studentNis || ''),
              studentName: String(data.studentName || ''),
              status: (data.status as 'Hadir' | 'Izin' | 'Sakit') || 'Hadir',
              method: (data.method as 'qr_scan' | 'manual_fallback') || 'manual_fallback',
              sessionCode: String(data.sessionCode || ''),
              cameraIssueReason: String(data.cameraIssueReason || ''),
              note: String(data.note || ''),
              verifiedByTeacher: Boolean(data.verifiedByTeacher),
              createdAtIso,
            };
          })
          .filter((item) => {
            if (props.mode === 'student') {
              return item.date === props.todayDate;
            }
            return !props.selectedSubject?.id || item.subjectId === props.selectedSubject.id;
          })
          .sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso));
        setCheckins(list);
      },
      (err) => {
        console.warn('Gagal memuat check-in presensi:', err);
      }
    );

    return () => unsub();
  }, [
    firebaseUser,
    institutionId,
    props.mode,
    props.mode === 'teacher' ? props.selectedClass?.id : '',
    props.mode === 'teacher' ? props.selectedSubject?.id : '',
    props.mode === 'teacher' ? props.selectedDate : props.todayDate,
  ]);

  // Student submission helper (both QR scan and manual fallback)
  const submitStudentCheckin = useCallback(
    async (params: {
      subjectId: string;
      status: 'Hadir' | 'Izin' | 'Sakit';
      method: 'qr_scan' | 'manual_fallback';
      sessionCode: string;
      cameraIssueReason: string;
      note: string;
    }) => {
      if (props.mode !== 'student' || !props.currentStudent || !firebaseUser) {
        showToast('Data profil warga belajar belum terhubung.', 'warning');
        return;
      }
      const subject = props.availableSubjects.find((s) => s.id === params.subjectId);
      if (!subject) {
        showToast('Pilih mata pelajaran terlebih dahulu.', 'warning');
        return;
      }
      if (!props.currentStudent.classId) {
        showToast('Kelas Anda belum ditentukan. Hubungi Admin atau Tutor.', 'warning');
        return;
      }

      setSubmittingStudent(true);
      try {
        const docId = `chk_${sanitizeDocIdPart(props.todayDate, 12)}_${sanitizeDocIdPart(
          props.currentStudent.classId,
          24
        )}_${sanitizeDocIdPart(subject.id, 24)}_${sanitizeDocIdPart(
          props.currentStudent.id,
          28
        )}`;

        const docRef = tenantDoc(db, institutionId, 'attendance_checkins', docId);
        const existingSnap = await getDoc(docRef).catch(() => null);
        const cleanCode = params.sessionCode.trim().toUpperCase().slice(0, 24);
        const cleanReason =
          params.method === 'manual_fallback'
            ? (params.cameraIssueReason || CAMERA_ISSUE_PRESETS[0]).trim().slice(0, 160)
            : '';
        const cleanNote = params.note.trim().slice(0, 300);

        if (existingSnap && existingSnap.exists()) {
          if (existingSnap.data()?.verifiedByTeacher) {
            showToast(
              `Presensi ${subject.name} hari ini sudah diverifikasi oleh tutor.`,
              'info'
            );
            return;
          }
          await updateDoc(docRef, {
            status: params.status,
            method: params.method,
            sessionCode: cleanCode,
            cameraIssueReason: cleanReason,
            note: cleanNote,
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(docRef, {
            date: props.todayDate,
            classId: props.currentStudent.classId,
            className: (props.currentStudent.className || 'PKBM').slice(0, 80),
            subjectId: subject.id,
            subjectName: subject.name.slice(0, 120),
            studentId: props.currentStudent.id,
            studentUid: firebaseUser.uid,
            studentNis: (props.currentStudent.nis || '').slice(0, 32),
            studentName: (props.currentStudent.fullName || 'Warga Belajar').slice(0, 120),
            status: params.status,
            method: params.method,
            sessionCode: cleanCode,
            cameraIssueReason: cleanReason,
            note: cleanNote,
            verifiedByTeacher: false,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        showToast(
          params.method === 'qr_scan'
            ? `Presensi QR Code (${subject.name}) berhasil dicatat!`
            : `Absensi manual (${subject.name}) berhasil dikirim sebagai cadangan kamera.`,
          'success'
        );
        setStudentNote('');
      } catch (err) {
        console.error('Gagal mengirim check-in presensi:', err);
        showToast(
          'Gagal mengirim absensi ke server. Pastikan koneksi stabil lalu coba lagi.',
          'error'
        );
      } finally {
        setSubmittingStudent(false);
      }
    },
    [props, firebaseUser, institutionId, showToast]
  );

  // Handle decoded QR string
  const handleDecodedQrValue = useCallback(
    (rawValue: string) => {
      const cleaned = rawValue.trim();
      if (!cleaned) return;
      const now = Date.now();
      if (
        lastScannedRef.current.value === cleaned &&
        now - lastScannedRef.current.time < 2500
      ) {
        return;
      }
      lastScannedRef.current = { value: cleaned, time: now };

      if (props.mode === 'teacher') {
        // Match student by ID, NIS, or SIAKAD-MURID|<id>|<nis>
        const parts = cleaned.split('|');
        const candidateKeys = new Set(
          [cleaned, parts[1] || '', parts[2] || '']
            .map((v) => v.trim().toLowerCase())
            .filter(Boolean)
        );
        const matched = props.classStudents.find(
          (st) =>
            candidateKeys.has(st.id.toLowerCase()) ||
            candidateKeys.has((st.nis || '').toLowerCase()) ||
            candidateKeys.has(st.fullName.toLowerCase())
        );

        if (!matched) {
          showToast(
            `QR "${cleaned.slice(0, 36)}" tidak cocok dengan warga belajar di kelas ini. Gunakan Absensi Manual bila perlu.`,
            'warning'
          );
          return;
        }

        props.onRecordStudentStatus(matched.id, 'Hadir', 'Hadir via pindai QR Code');
        setRecentRecorded((prev) => [
          {
            studentName: matched.fullName,
            studentNis: matched.nis,
            status: 'Hadir',
            method: 'QR',
            time: new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }),
          },
          ...prev.slice(0, 7),
        ]);
        showToast(`${matched.fullName} ditandai Hadir via QR Code.`, 'success');
        return;
      }

      // Student mode: parse SIAKAD-PRESENSI|<classId>|<subjectId>|<date>|<code>
      if (cleaned.startsWith('SIAKAD-PRESENSI|')) {
        const [, qrClassId, qrSubjectId, , qrCode] = cleaned.split('|');
        if (props.currentStudent && qrClassId && qrClassId !== props.currentStudent.classId) {
          showToast(
            'QR Code ini milik kelas lain. Pastikan Anda memindai QR sesi kelas Anda sendiri.',
            'warning'
          );
          return;
        }
        const matchedSubject =
          props.availableSubjects.find((s) => s.id === qrSubjectId) ||
          props.availableSubjects.find((s) => s.id === studentSubjectId);
        if (matchedSubject) {
          setStudentSubjectId(matchedSubject.id);
        }
        stopCamera();
        void submitStudentCheckin({
          subjectId: matchedSubject?.id || studentSubjectId,
          status: 'Hadir',
          method: 'qr_scan',
          sessionCode: qrCode || '',
          cameraIssueReason: '',
          note: 'Check-in via QR Code',
        });
        return;
      }

      // Plain session code QR (e.g. PK-1234)
      if (/^PK-\d{4}$/i.test(cleaned)) {
        stopCamera();
        setStudentSessionCode(cleaned.toUpperCase());
        void submitStudentCheckin({
          subjectId: studentSubjectId,
          status: 'Hadir',
          method: 'qr_scan',
          sessionCode: cleaned.toUpperCase(),
          cameraIssueReason: '',
          note: 'Check-in via QR Code',
        });
        return;
      }

      showToast(
        'Format QR Code tidak dikenali. Coba pindai ulang atau gunakan opsi Absensi Manual.',
        'warning'
      );
    },
    [props, showToast, stopCamera, studentSubjectId, submitStudentCheckin]
  );

  // Start real camera + BarcodeDetector loop
  const startCameraScanner = async () => {
    setCameraError(null);
    setCameraStarting(true);

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      const msg =
        'Peramban atau perangkat ini tidak mendukung akses kamera. Silakan gunakan opsi Absensi Manual sebagai cadangan.';
      setCameraError(msg);
      setCameraStarting(false);
      if (props.mode === 'student') {
        setStudentCameraIssue('Perangkat tidak memiliki kamera');
      } else {
        setManualReason('Perangkat tidak memiliki kamera');
      }
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
      streamRef.current = stream;

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCameraActive(true);
      setCameraStarting(false);

      const BarcodeDetectorCtor = (
        window as unknown as {
          BarcodeDetector?: new (opts: { formats: string[] }) => BarcodeDetectorLike;
        }
      ).BarcodeDetector;

      if (!BarcodeDetectorCtor) {
        setDetectorSupported(false);
        setCameraError(
          'Kamera aktif, namun peramban ini belum mendukung deteksi QR otomatis. Silakan beralih ke opsi Absensi Manual di samping.'
        );
        return;
      }

      setDetectorSupported(true);
      const detector = new BarcodeDetectorCtor({ formats: ['qr_code'] });
      let lastTick = 0;

      const scanFrame = async (timestamp: number) => {
        if (!streamRef.current || !videoRef.current) return;
        if (timestamp - lastTick >= 250 && videoRef.current.readyState >= 2) {
          lastTick = timestamp;
          try {
            const barcodes = await detector.detect(videoRef.current);
            if (barcodes.length > 0 && barcodes[0]?.rawValue) {
              handleDecodedQrValue(barcodes[0].rawValue);
            }
          } catch {
            // Abaikan error frame sementara
          }
        }
        rafRef.current = requestAnimationFrame((ts) => {
          void scanFrame(ts);
        });
      };

      rafRef.current = requestAnimationFrame((ts) => {
        void scanFrame(ts);
      });
    } catch (err) {
      stopCamera();
      const { message, presetReason } = describeCameraError(err);
      setCameraError(message);
      if (props.mode === 'student') {
        setStudentCameraIssue(presetReason);
      } else {
        setManualReason(presetReason);
      }
    }
  };

  // Filtered student matches for Teacher manual fallback
  const filteredManualStudents = useMemo(() => {
    if (props.mode !== 'teacher') return [];
    const q = manualQuery.trim().toLowerCase();
    if (!q) return props.classStudents;
    return props.classStudents.filter(
      (st) =>
        st.fullName.toLowerCase().includes(q) ||
        (st.nis || '').toLowerCase().includes(q) ||
        st.id.toLowerCase().includes(q)
    );
  }, [props, manualQuery]);

  // Keep selected manualStudentId valid
  useEffect(() => {
    if (props.mode !== 'teacher') return;
    if (
      filteredManualStudents.length > 0 &&
      !filteredManualStudents.some((s) => s.id === manualStudentId)
    ) {
      setManualStudentId(filteredManualStudents[0].id);
    } else if (filteredManualStudents.length === 0) {
      setManualStudentId('');
    }
  }, [props.mode, filteredManualStudents, manualStudentId]);

  const handleTeacherManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (props.mode !== 'teacher') return;
    const student = props.classStudents.find((s) => s.id === manualStudentId);
    if (!student) {
      showToast('Pilih warga belajar terlebih dahulu untuk dicatat manual.', 'warning');
      return;
    }
    const combinedNote = manualNote.trim()
      ? `Absensi Manual (${manualReason}) — ${manualNote.trim()}`
      : `Absensi Manual (${manualReason})`;

    props.onRecordStudentStatus(student.id, manualStatus, combinedNote);
    setRecentRecorded((prev) => [
      {
        studentName: student.fullName,
        studentNis: student.nis,
        status: manualStatus,
        method: 'Manual',
        time: new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }),
      },
      ...prev.slice(0, 7),
    ]);
    setManualNote('');
    setManualQuery('');
    showToast(
      `${student.fullName} berhasil dicatat ${manualStatus} via Absensi Manual.`,
      'success'
    );
  };

  const handleTeacherSyncCheckins = async () => {
    if (props.mode !== 'teacher' || checkins.length === 0) return;
    setSyncingCheckins(true);
    try {
      props.onSyncCheckinsToDraft(checkins);
      const unverified = checkins.filter((c) => !c.verifiedByTeacher);
      await Promise.all(
        unverified.map((c) =>
          updateDoc(tenantDoc(db, institutionId, 'attendance_checkins', c.id), {
            verifiedByTeacher: true,
            updatedAt: serverTimestamp(),
          }).catch(() => {})
        )
      );
      showToast(
        `${checkins.length} presensi mandiri warga belajar diterapkan ke daftar kelas. Jangan lupa klik Simpan Presensi.`,
        'success'
      );
    } finally {
      setSyncingCheckins(false);
    }
  };

  const handleCopySessionCode = async () => {
    if (!teacherSessionCode) return;
    try {
      await navigator.clipboard.writeText(teacherSessionCode);
      showToast(`Kode sesi ${teacherSessionCode} disalin ke papan klip.`, 'success');
    } catch {
      showToast(`Kode sesi pertemuan: ${teacherSessionCode}`, 'info');
    }
  };

  // =========================================================================
  // RENDER: STUDENT MODE (Presensi Mandiri — Scan QR & Absensi Manual Cadangan)
  // =========================================================================
  if (props.mode === 'student') {
    const selectedSubjectObj = props.availableSubjects.find((s) => s.id === studentSubjectId);
    const expectedCode =
      props.currentStudent?.classId && studentSubjectId
        ? generateSessionCheckinCode(
            props.currentStudent.classId,
            studentSubjectId,
            props.todayDate
          )
        : '';
    const codeMatches =
      Boolean(studentSessionCode.trim()) &&
      studentSessionCode.trim().toUpperCase() === expectedCode;

    return (
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
          <div className="space-y-0.5">
            <h3 className="font-display font-bold text-base sm:text-lg text-slate-900 dark:text-white">
              Presensi Mandiri Hari Ini
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Pindai QR Code dari tutor, atau gunakan{' '}
              <strong className="text-slate-700 dark:text-slate-200">Absensi Manual</strong> jika
              kamera perangkat Anda sedang bermasalah.
            </p>
          </div>

          <div
            role="tablist"
            aria-label="Metode Presensi Mandiri"
            className="inline-flex p-1 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 self-start md:self-auto"
          >
            <button
              type="button"
              role="tab"
              aria-selected={studentTab === 'scan'}
              onClick={() => setStudentTab('scan')}
              className={`min-h-[40px] px-3.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                studentTab === 'scan'
                  ? 'bg-white dark:bg-slate-900 text-emerald-800 dark:text-emerald-300 shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <QrCode className="w-4 h-4 shrink-0" />
              <span>Pindai QR Code</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={studentTab === 'manual'}
              onClick={() => setStudentTab('manual')}
              className={`min-h-[40px] px-3.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                studentTab === 'manual'
                  ? 'bg-white dark:bg-slate-900 text-emerald-800 dark:text-emerald-300 shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Keyboard className="w-4 h-4 shrink-0" />
              <span>Absensi Manual</span>
            </button>
          </div>
        </div>

        {studentTab === 'scan' ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <div className="lg:col-span-7 space-y-3">
              <div className="relative rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-950 aspect-[16/10] flex items-center justify-center">
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  className={`w-full h-full object-cover ${cameraActive ? 'block' : 'hidden'}`}
                />
                {!cameraActive && (
                  <div className="p-6 text-center space-y-3 max-w-sm">
                    <div className="w-12 h-12 mx-auto rounded-xl bg-slate-800 text-slate-300 flex items-center justify-center">
                      {cameraError ? (
                        <CameraOff className="w-6 h-6 text-amber-400" />
                      ) : (
                        <Camera className="w-6 h-6" />
                      )}
                    </div>
                    <p className="text-xs text-slate-300 leading-relaxed">
                      {cameraError
                        ? cameraError
                        : 'Arahkan kamera ke QR Code sesi pertemuan yang ditampilkan tutor untuk mencatat kehadiran otomatis.'}
                    </p>
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      <button
                        type="button"
                        disabled={cameraStarting}
                        onClick={() => void startCameraScanner()}
                        className="min-h-[40px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-2 transition-colors disabled:opacity-60 whitespace-nowrap"
                      >
                        {cameraStarting ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Camera className="w-4 h-4" />
                        )}
                        <span>{cameraStarting ? 'Membuka Kamera...' : 'Aktifkan Kamera QR'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setStudentTab('manual')}
                        className="min-h-[40px] px-4 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-bold inline-flex items-center gap-2 transition-colors whitespace-nowrap"
                      >
                        <Keyboard className="w-4 h-4" />
                        <span>Beralih ke Absensi Manual</span>
                      </button>
                    </div>
                  </div>
                )}

                {cameraActive && (
                  <div className="absolute inset-x-3 bottom-3 flex items-center justify-between gap-2 bg-slate-950/75 backdrop-blur-xs rounded-xl px-3 py-2 text-xs text-white">
                    <span className="truncate">
                      {detectorSupported
                        ? 'Arahkan kamera ke QR Code sesi tutor...'
                        : 'Deteksi QR otomatis tidak tersedia di peramban ini.'}
                    </span>
                    <button
                      type="button"
                      onClick={stopCamera}
                      className="min-h-[34px] px-3 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                    >
                      <VideoOff className="w-3.5 h-3.5" />
                      <span>Matikan</span>
                    </button>
                  </div>
                )}
              </div>

              {cameraError && cameraActive && (
                <div className="rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 p-3 flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs text-amber-900 dark:text-amber-200">{cameraError}</p>
                  <button
                    type="button"
                    onClick={() => {
                      stopCamera();
                      setStudentTab('manual');
                    }}
                    className="min-h-[36px] px-3 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold whitespace-nowrap"
                  >
                    Gunakan Absensi Manual
                  </button>
                </div>
              )}
            </div>

            <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/40 p-4 space-y-3">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="text-xs font-bold text-slate-900 dark:text-white">
                    Kamera Bermasalah atau Tidak Bisa Memindai?
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    Jangan khawatir. Jika izin kamera ditolak, lensa buram, atau Anda membuka
                    SIAKAD dari komputer tanpa kamera, klik tombol di bawah untuk mencatat kehadiran
                    secara manual.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  stopCamera();
                  setStudentTab('manual');
                }}
                className="w-full min-h-[42px] px-4 rounded-xl border border-emerald-600/40 bg-white dark:bg-slate-900 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300 text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
              >
                <Keyboard className="w-4 h-4" />
                <span>Gunakan Opsi Absensi Manual Sekarang</span>
              </button>
            </div>
          </div>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submitStudentCheckin({
                subjectId: studentSubjectId,
                status: studentStatus,
                method: 'manual_fallback',
                sessionCode: studentSessionCode,
                cameraIssueReason: studentCameraIssue,
                note: studentNote,
              });
            }}
            className="space-y-4"
          >
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3.5">
              <div>
                <label
                  htmlFor="student-manual-subject"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                >
                  Mata Pelajaran Hari Ini *
                </label>
                <select
                  id="student-manual-subject"
                  required
                  value={studentSubjectId}
                  onChange={(e) => setStudentSubjectId(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#FAFAF7] dark:bg-slate-800 text-xs sm:text-sm font-semibold text-slate-900 dark:text-white"
                >
                  {props.availableSubjects.map((sub) => (
                    <option key={sub.id} value={sub.id}>
                      {sub.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="student-manual-status"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                >
                  Status Kehadiran *
                </label>
                <select
                  id="student-manual-status"
                  value={studentStatus}
                  onChange={(e) => setStudentStatus(e.target.value as 'Hadir' | 'Izin' | 'Sakit')}
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#FAFAF7] dark:bg-slate-800 text-xs sm:text-sm font-semibold text-slate-900 dark:text-white"
                >
                  <option value="Hadir">Hadir</option>
                  <option value="Izin">Izin</option>
                  <option value="Sakit">Sakit</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="student-manual-issue"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                >
                  Kendala Kamera / Alasan Manual *
                </label>
                <select
                  id="student-manual-issue"
                  value={studentCameraIssue}
                  onChange={(e) => setStudentCameraIssue(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#FAFAF7] dark:bg-slate-800 text-xs sm:text-sm text-slate-900 dark:text-white"
                >
                  {CAMERA_ISSUE_PRESETS.map((reason) => (
                    <option key={reason} value={reason}>
                      {reason}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="student-manual-code"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                >
                  Kode Sesi Tutor (Opsional)
                </label>
                <input
                  id="student-manual-code"
                  type="text"
                  maxLength={20}
                  value={studentSessionCode}
                  onChange={(e) => setStudentSessionCode(e.target.value.toUpperCase())}
                  placeholder="Contoh: PK-4821"
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#FAFAF7] dark:bg-slate-800 text-xs sm:text-sm font-mono uppercase text-slate-900 dark:text-white"
                />
                {studentSessionCode.trim() && (
                  <p
                    className={`mt-1 text-[11px] font-semibold ${
                      codeMatches
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {codeMatches
                      ? 'Kode sesi cocok dengan pertemuan hari ini.'
                      : 'Kode akan diteruskan untuk diverifikasi tutor.'}
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-end gap-3">
              <div className="flex-1">
                <label
                  htmlFor="student-manual-note"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                >
                  Catatan Tambahan (Opsional)
                </label>
                <input
                  id="student-manual-note"
                  type="text"
                  maxLength={240}
                  value={studentNote}
                  onChange={(e) => setStudentNote(e.target.value)}
                  placeholder="Misal: Hadir di kelas tatap muka namun kamera HP sedang error..."
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#FAFAF7] dark:bg-slate-800 text-xs sm:text-sm text-slate-900 dark:text-white"
                />
              </div>

              <button
                type="submit"
                disabled={submittingStudent || !selectedSubjectObj}
                className="min-h-[44px] px-5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {submittingStudent ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <UserCheck className="w-4 h-4" />
                )}
                <span>{submittingStudent ? 'Mengirim...' : 'Kirim Absensi Manual'}</span>
              </button>
            </div>
          </form>
        )}

        {/* Student Today Check-in Confirmation List */}
        {checkins.length > 0 && (
          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
            <p className="text-xs font-bold text-slate-700 dark:text-slate-300">
              Presensi Mandiri Anda Hari Ini ({checkins.length})
            </p>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
              {checkins.map((c) => (
                <div
                  key={c.id}
                  className="px-3.5 py-2.5 bg-slate-50/50 dark:bg-slate-800/30 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-bold text-slate-900 dark:text-white truncate">
                      {c.subjectName} · {c.status}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      {c.method === 'qr_scan' ? 'Pindai QR Code' : `Absensi Manual (${c.cameraIssueReason || 'Cadangan Kamera'})`}
                      {c.createdAtIso ? ` · Pukul ${formatTimeShort(c.createdAtIso)}` : ''}
                    </p>
                  </div>
                  <span
                    className={`text-[11px] font-bold whitespace-nowrap ${
                      c.verifiedByTeacher
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-amber-700 dark:text-amber-400'
                    }`}
                  >
                    {c.verifiedByTeacher ? 'Terverifikasi Tutor' : 'Terkirim · Menunggu Rekap Tutor'}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>
    );
  }

  // =========================================================================
  // RENDER: TEACHER / ADMIN MODE (QR Scanner + Manual Fallback + Session QR)
  // =========================================================================
  return (
    <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
        <div className="space-y-0.5">
          <h3 className="font-display font-bold text-base text-slate-900 dark:text-white">
            Presensi QR Code &amp; Cadangan Absensi Manual
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Pindai QR warga belajar, tampilkan QR/kode sesi untuk murid, atau catat langsung secara
            manual bila kamera perangkat mengalami kendala teknis.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Submenu QR dan Cadangan Manual"
          className="inline-flex flex-wrap p-1 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 self-start lg:self-auto"
        >
          <button
            type="button"
            role="tab"
            aria-selected={teacherTab === 'scan'}
            onClick={() => setTeacherTab('scan')}
            className={`min-h-[38px] px-3 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              teacherTab === 'scan'
                ? 'bg-white dark:bg-slate-900 text-emerald-800 dark:text-emerald-300 shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Camera className="w-3.5 h-3.5 shrink-0" />
            <span>Pindai QR Kamera</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={teacherTab === 'manual'}
            onClick={() => setTeacherTab('manual')}
            className={`min-h-[38px] px-3 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              teacherTab === 'manual'
                ? 'bg-white dark:bg-slate-900 text-emerald-800 dark:text-emerald-300 shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Keyboard className="w-3.5 h-3.5 shrink-0" />
            <span>Absensi Manual (Cadangan)</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={teacherTab === 'session_qr'}
            onClick={() => setTeacherTab('session_qr')}
            className={`min-h-[38px] px-3 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              teacherTab === 'session_qr'
                ? 'bg-white dark:bg-slate-900 text-emerald-800 dark:text-emerald-300 shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <QrCode className="w-3.5 h-3.5 shrink-0" />
            <span>QR &amp; Kode Sesi</span>
          </button>
        </div>
      </div>

      {/* Sub-tab 1: Pindai QR Kamera */}
      {teacherTab === 'scan' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-7 space-y-3">
            <div className="relative rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-950 aspect-[16/9] flex items-center justify-center">
              <video
                ref={videoRef}
                playsInline
                muted
                className={`w-full h-full object-cover ${cameraActive ? 'block' : 'hidden'}`}
              />
              {!cameraActive && (
                <div className="p-6 text-center space-y-3 max-w-md">
                  <div className="w-12 h-12 mx-auto rounded-xl bg-slate-800 text-slate-300 flex items-center justify-center">
                    {cameraError ? (
                      <CameraOff className="w-6 h-6 text-amber-400" />
                    ) : (
                      <Camera className="w-6 h-6" />
                    )}
                  </div>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    {cameraError
                      ? cameraError
                      : 'Aktifkan kamera untuk memindai QR Code / NIS warga belajar secara cepat. Jika kamera bermasalah, beralih kapan saja ke Absensi Manual.'}
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      disabled={cameraStarting || props.classStudents.length === 0}
                      onClick={() => void startCameraScanner()}
                      className="min-h-[40px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-2 transition-colors disabled:opacity-50 whitespace-nowrap"
                    >
                      {cameraStarting ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Camera className="w-4 h-4" />
                      )}
                      <span>{cameraStarting ? 'Membuka Kamera...' : 'Aktifkan Kamera QR'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setTeacherTab('manual')}
                      className="min-h-[40px] px-4 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-bold inline-flex items-center gap-2 transition-colors whitespace-nowrap"
                    >
                      <Keyboard className="w-4 h-4" />
                      <span>Kamera Bermasalah? Absensi Manual</span>
                    </button>
                  </div>
                </div>
              )}

              {cameraActive && (
                <div className="absolute inset-x-3 bottom-3 flex items-center justify-between gap-2 bg-slate-950/75 backdrop-blur-xs rounded-xl px-3 py-2 text-xs text-white">
                  <span className="truncate">
                    {detectorSupported
                      ? 'Pemindai aktif — arahkan QR kartu warga belajar ke kamera...'
                      : 'Deteksi QR otomatis tidak didukung peramban ini.'}
                  </span>
                  <button
                    type="button"
                    onClick={stopCamera}
                    className="min-h-[34px] px-3 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <VideoOff className="w-3.5 h-3.5" />
                    <span>Hentikan</span>
                  </button>
                </div>
              )}
            </div>

            {cameraError && cameraActive && (
              <div className="rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 p-3 flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-amber-900 dark:text-amber-200">{cameraError}</p>
                <button
                  type="button"
                  onClick={() => {
                    stopCamera();
                    setTeacherTab('manual');
                  }}
                  className="min-h-[36px] px-3 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold whitespace-nowrap"
                >
                  Buka Absensi Manual
                </button>
              </div>
            )}
          </div>

          <div className="lg:col-span-5 space-y-3">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/40 p-4 space-y-2.5">
              <p className="text-xs font-bold text-slate-900 dark:text-white">
                Opsi Cadangan Jika Kamera Kendala
              </p>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                Jika perangkat tidak memiliki kamera, izin diblokir, atau QR sulit terbaca, catat
                warga belajar secara manual melalui pencarian Nama/NIS atau langsung pada daftar
                kelas di bawah.
              </p>
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    stopCamera();
                    setTeacherTab('manual');
                  }}
                  className="min-h-[40px] px-3.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Keyboard className="w-3.5 h-3.5" />
                  <span>Input Manual Cepat</span>
                </button>
                {props.onJumpToFullList && (
                  <button
                    type="button"
                    onClick={props.onJumpToFullList}
                    className="min-h-[40px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                  >
                    Ke Daftar Lengkap Kelas
                  </button>
                )}
              </div>
            </div>

            {recentRecorded.length > 0 && (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
                <div className="px-3.5 py-2 bg-slate-50/80 dark:bg-slate-800/60 text-[11px] font-bold text-slate-500 dark:text-slate-400">
                  Terbaru Dicatat Sesi Ini ({recentRecorded.length})
                </div>
                {recentRecorded.slice(0, 4).map((item, idx) => (
                  <div
                    key={`${item.studentNis}-${idx}`}
                    className="px-3.5 py-2 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-900 dark:text-white truncate">
                        {item.studentName}
                      </p>
                      <p className="text-[11px] text-slate-500 tabular-nums">
                        {item.method} · {item.time}
                      </p>
                    </div>
                    <span className="font-bold text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                      {item.status}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Sub-tab 2: Absensi Manual (Cadangan Kamera) */}
      {teacherTab === 'manual' && (
        <form onSubmit={handleTeacherManualSubmit} className="space-y-4">
          <div className="rounded-xl border border-amber-200/80 dark:border-amber-800/60 bg-amber-50/50 dark:bg-amber-950/20 px-4 py-3 text-xs text-amber-900 dark:text-amber-200">
            <strong>Mode Cadangan Absensi Manual aktif.</strong> Cari warga belajar berdasarkan Nama
            atau NIS untuk mencatat kehadiran tanpa kamera. Perubahan langsung masuk ke draf daftar
            presensi kelas di bawah.
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div>
              <label
                htmlFor="teacher-manual-search"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
              >
                Cari Nama atau NIS Warga Belajar
              </label>
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="teacher-manual-search"
                  type="text"
                  value={manualQuery}
                  onChange={(e) => setManualQuery(e.target.value)}
                  placeholder="Ketik nama / NIS..."
                  className="w-full min-h-[42px] pl-9 pr-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#FAFAF7] dark:bg-slate-800 text-xs sm:text-sm text-slate-900 dark:text-white"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="teacher-manual-student"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
              >
                Pilih Warga Belajar ({filteredManualStudents.length}) *
              </label>
              <select
                id="teacher-manual-student"
                required
                value={manualStudentId}
                onChange={(e) => setManualStudentId(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#FAFAF7] dark:bg-slate-800 text-xs sm:text-sm font-semibold text-slate-900 dark:text-white"
              >
                {filteredManualStudents.length === 0 ? (
                  <option value="">Tidak ada warga belajar cocok</option>
                ) : (
                  filteredManualStudents.map((st) => {
                    const currentStatus = props.draftRecords.find(
                      (r) => r.studentId === st.id
                    )?.status;
                    return (
                      <option key={st.id} value={st.id}>
                        {st.fullName} ({st.nis}){currentStatus ? ` — ${currentStatus}` : ''}
                      </option>
                    );
                  })
                )}
              </select>
            </div>

            <div>
              <label
                htmlFor="teacher-manual-status"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
              >
                Status Kehadiran *
              </label>
              <select
                id="teacher-manual-status"
                value={manualStatus}
                onChange={(e) => setManualStatus(e.target.value as AttendanceStatus)}
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#FAFAF7] dark:bg-slate-800 text-xs sm:text-sm font-semibold text-slate-900 dark:text-white"
              >
                <option value="Hadir">Hadir</option>
                <option value="Izin">Izin</option>
                <option value="Sakit">Sakit</option>
                <option value="Alpa">Alpa</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="teacher-manual-reason"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
              >
                Keterangan Kendala Kamera
              </label>
              <select
                id="teacher-manual-reason"
                value={manualReason}
                onChange={(e) => setManualReason(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#FAFAF7] dark:bg-slate-800 text-xs sm:text-sm text-slate-900 dark:text-white"
              >
                {CAMERA_ISSUE_PRESETS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-end gap-3">
            <div className="flex-1">
              <label
                htmlFor="teacher-manual-note"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
              >
                Catatan Tambahan (Opsional)
              </label>
              <input
                id="teacher-manual-note"
                type="text"
                maxLength={200}
                value={manualNote}
                onChange={(e) => setManualNote(e.target.value)}
                placeholder="Misal: Hadir tepat waktu, dicatat manual karena kamera HP tidak fokus..."
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#FAFAF7] dark:bg-slate-800 text-xs sm:text-sm text-slate-900 dark:text-white"
              />
            </div>

            <button
              type="submit"
              disabled={!manualStudentId}
              className="min-h-[44px] px-5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>Catat Kehadiran Manual</span>
            </button>
          </div>
        </form>
      )}

      {/* Sub-tab 3: QR & Kode Sesi Pertemuan */}
      {teacherTab === 'session_qr' && (
        <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-center">
          <div className="md:col-span-4 flex flex-col items-center justify-center p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white">
            {sessionQrDataUrl ? (
              <img
                src={sessionQrDataUrl}
                alt={`QR Code Presensi ${props.selectedClass?.name || ''} ${props.selectedSubject?.name || ''}`}
                className="w-48 h-48 object-contain"
              />
            ) : (
              <div className="w-48 h-48 flex items-center justify-center text-xs text-slate-400">
                Memuat QR Sesi...
              </div>
            )}
          </div>

          <div className="md:col-span-8 space-y-3">
            <div className="space-y-1">
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Sesi Pertemuan Aktif
              </p>
              <p className="font-display font-bold text-base text-slate-900 dark:text-white">
                {props.selectedClass?.name || '-'} · {props.selectedSubject?.name || '-'}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                Tanggal {props.selectedDate}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50 p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Kode Cadangan Manual (Jika Kamera Murid Bermasalah)
                </p>
                <p className="font-mono font-extrabold text-2xl tracking-widest text-emerald-700 dark:text-emerald-400 tabular-nums mt-0.5">
                  {teacherSessionCode || '-'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleCopySessionCode()}
                className="min-h-[40px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-2 whitespace-nowrap"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Salin Kode Sesi</span>
              </button>
            </div>

            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              Warga belajar dapat memindai QR Code di samping dari menu <strong>Presensi</strong> di
              akun masing-masing, atau mengetikkan <strong>Kode Cadangan Manual</strong> jika
              kamera HP/laptop mengalami kendala teknis.
            </p>
          </div>
        </div>
      )}

      {/* Incoming Student Self Check-ins (QR & Manual Fallback) */}
      {checkins.length > 0 && (
        <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                Check-in Mandiri Warga Belajar Masuk ({checkins.length})
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Mencakup presensi QR Code dan absensi manual cadangan kamera untuk kelas &amp; mapel
                ini.
              </p>
            </div>
            <button
              type="button"
              disabled={syncingCheckins}
              onClick={() => void handleTeacherSyncCheckins()}
              className="min-h-[40px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold inline-flex items-center gap-2 transition-colors disabled:opacity-50 whitespace-nowrap"
            >
              {syncingCheckins ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <ClipboardCheck className="w-4 h-4" />
              )}
              <span>Terapkan Semua ke Daftar Presensi</span>
            </button>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800 max-h-56 overflow-y-auto">
            {checkins.map((c) => (
              <div
                key={c.id}
                className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-bold text-slate-900 dark:text-white truncate">
                    {c.studentName}{' '}
                    <span className="font-mono font-normal text-slate-500">({c.studentNis})</span>
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {c.method === 'qr_scan'
                      ? 'QR Code'
                      : `Manual Cadangan · ${c.cameraIssueReason || 'Kendala Kamera'}`}
                    {c.sessionCode ? ` · Kode ${c.sessionCode}` : ''}
                    {c.note ? ` · ${c.note}` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-2.5 shrink-0 tabular-nums">
                  <span className="font-bold text-emerald-700 dark:text-emerald-400">
                    {c.status}
                  </span>
                  <span className="text-[11px] text-slate-400">
                    {c.verifiedByTeacher ? 'Tersinkron' : 'Baru'}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
};
