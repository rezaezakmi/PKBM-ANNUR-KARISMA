import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Award,
  BookOpen,
  CalendarCheck2,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Clock,
  Cloud,
  CloudOff,
  Database,
  Download,
  Edit3,
  FileBarChart2,
  Filter,
  Loader2,
  MonitorPlay,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Trash2,
  UserCheck,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import {
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAuth } from '../../context/AuthContext';
import { useData } from '../../context/DataContext';
import { useToast } from '../../context/ToastContext';
import {
  AttendanceStatus,
  MonthlyActivityProgressLog,
  MonthlyProgressCategory,
  PageRoute,
  TaskSubmission,
  TeacherTask,
} from '../../types/siakad';
import { resolveStudentPlacement } from '../../utils/excelUtils';
import { generateStudentMonthlyActivityPdf } from '../../utils/academicPdfUtils';
import {
  isIndexedDbAvailable,
  loadMonthlyReportOfflineSnapshot,
  MonthlyReportOfflineSnapshot,
  saveMonthlyReportOfflineSnapshot,
} from '../../utils/monthlyActivityIdb';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { CountUpNumber } from '../ui/CountUpNumber';
import { EmptyState } from '../ui/EmptyState';
import { InitialAvatar } from '../ui/InitialAvatar';

interface MonthlyActivityReportViewProps {
  onNavigate?: (route: PageRoute) => void;
}

const MONTH_NAMES_ID = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

const SHORT_MONTH_NAMES_ID = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des',
];

function toMonthKey(dateInput?: string | Date | null): string | null {
  if (!dateInput) return null;
  if (typeof dateInput === 'string') {
    const trimmed = dateInput.trim();
    const match = trimmed.match(/^(\d{4})-(\d{2})/);
    if (match) return `${match[1]}-${match[2]}`;
  }
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(d.getTime())) return null;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function getCurrentMonthKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

function shiftMonthKey(monthKey: string, deltaMonths: number): string {
  const [yStr, mStr] = monthKey.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  if (Number.isNaN(y) || Number.isNaN(m)) return getCurrentMonthKey();
  const d = new Date(y, m - 1 + deltaMonths, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function formatMonthLabel(monthKey: string): string {
  const [yStr, mStr] = monthKey.split('-');
  const mIdx = Number(mStr) - 1;
  if (!yStr || Number.isNaN(mIdx) || mIdx < 0 || mIdx > 11) return monthKey;
  return `${MONTH_NAMES_ID[mIdx]} ${yStr}`;
}

function formatShortMonthLabel(monthKey: string): string {
  const [yStr, mStr] = monthKey.split('-');
  const mIdx = Number(mStr) - 1;
  if (!yStr || Number.isNaN(mIdx) || mIdx < 0 || mIdx > 11) return monthKey;
  return `${SHORT_MONTH_NAMES_ID[mIdx]} ${yStr.slice(-2)}`;
}

function formatDateId(iso?: string): string {
  if (!iso) return '-';
  const parsed = new Date(iso.length === 10 ? `${iso}T00:00:00` : iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(parsed);
}

function formatDateTimeId(iso?: string): string {
  if (!iso) return '-';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(parsed);
}

const ATTENDANCE_BADGE: Record<AttendanceStatus, string> = {
  Hadir:
    'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/60',
  Izin: 'bg-sky-50 text-sky-800 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800/60',
  Sakit:
    'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/60',
  Alpa: 'bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800/60',
};

type MonthlyTaskStatus = 'Sudah Dinilai' | 'Terkumpul' | 'Terlambat' | 'Revisi' | 'Belum Dikerjakan';

const TASK_STATUS_BADGE: Record<MonthlyTaskStatus, string> = {
  'Sudah Dinilai':
    'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/60',
  Terkumpul:
    'bg-sky-50 text-sky-800 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800/60',
  Terlambat:
    'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/60',
  Revisi:
    'bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800/60',
  'Belum Dikerjakan':
    'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
};

const PROGRESS_CATEGORY_CONFIG: Array<{
  id: MonthlyProgressCategory;
  label: string;
  badgeClass: string;
}> = [
  {
    id: 'Progres Akademik',
    label: 'Progres Akademik',
    badgeClass:
      'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/60',
  },
  {
    id: 'Kehadiran & Disiplin',
    label: 'Kehadiran & Disiplin',
    badgeClass:
      'bg-sky-50 text-sky-800 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800/60',
  },
  {
    id: 'Pendampingan Khusus',
    label: 'Pendampingan Khusus',
    badgeClass:
      'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/60',
  },
  {
    id: 'Capaian Proyek',
    label: 'Capaian Proyek / Praktik',
    badgeClass:
      'bg-violet-50 text-violet-800 border-violet-200 dark:bg-violet-950/50 dark:text-violet-300 dark:border-violet-800/60',
  },
];

const PROGRESS_CATEGORY_MAP = Object.fromEntries(
  PROGRESS_CATEGORY_CONFIG.map((item) => [item.id, item])
) as Record<MonthlyProgressCategory, (typeof PROGRESS_CATEGORY_CONFIG)[number]>;

interface MonthlyTaskEntry {
  task: TeacherTask;
  submission?: TaskSubmission;
  status: MonthlyTaskStatus;
  isCompleted: boolean;
  monthKeys: Set<string>;
}

export const MonthlyActivityReportView: React.FC<MonthlyActivityReportViewProps> = ({
  onNavigate,
}) => {
  const { profile, effectiveRole, institutionId } = useAuth();
  const {
    schoolSettings,
    students: liveStudents,
    teachers,
    subjects,
    classes: liveClasses,
    attendanceSessions: liveAttendanceSessions,
    tasks: liveTasks,
    taskSubmissions: liveTaskSubmissions,
    onlineClasses,
    onlineClassProgress,
    monthlyProgressLogs,
    saveMonthlyProgressLog,
    deleteMonthlyProgressLog,
    pendingOfflineSyncCount,
    isBackgroundSyncing,
    lastOfflineSyncAt,
    lastOfflineSyncError,
    syncOfflineQueueNow,
    selectedProgram,
  } = useData();
  const { showToast } = useToast();

  const isStudent = effectiveRole === 'murid';
  const idbSupported = isIndexedDbAvailable();

  // Status konektivitas browser real-time + snapshot IndexedDB untuk mode offline
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine !== false : true
  );
  const [offlineSnapshot, setOfflineSnapshot] = useState<MonthlyReportOfflineSnapshot | null>(null);
  const [isSyncingNow, setIsSyncingNow] = useState(false);

  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      void syncOfflineQueueNow();
    };
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [syncOfflineQueueNow]);

  // Muat snapshot laporan bulanan terakhir dari IndexedDB agar data tetap tampil saat offline
  useEffect(() => {
    let active = true;
    void loadMonthlyReportOfflineSnapshot(institutionId).then((snap) => {
      if (active && snap) setOfflineSnapshot(snap);
    });
    return () => {
      active = false;
    };
  }, [institutionId]);

  // Simpan snapshot terbaru ke IndexedDB secara berkala saat online & data tersedia
  useEffect(() => {
    if (!idbSupported || liveStudents.length === 0) return;
    const timer = window.setTimeout(() => {
      const snap: MonthlyReportOfflineSnapshot = {
        institutionId,
        savedAt: new Date().toISOString(),
        students: liveStudents,
        classes: liveClasses,
        attendanceSessions: liveAttendanceSessions,
        tasks: liveTasks,
        taskSubmissions: liveTaskSubmissions,
      };
      setOfflineSnapshot(snap);
      void saveMonthlyReportOfflineSnapshot(snap);
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [
    idbSupported,
    institutionId,
    liveStudents,
    liveClasses,
    liveAttendanceSessions,
    liveTasks,
    liveTaskSubmissions,
  ]);

  const students = liveStudents.length > 0 ? liveStudents : offlineSnapshot?.students || [];
  const classes = liveClasses.length > 0 ? liveClasses : offlineSnapshot?.classes || [];
  const attendanceSessions =
    liveAttendanceSessions.length > 0
      ? liveAttendanceSessions
      : offlineSnapshot?.attendanceSessions || [];
  const tasks = liveTasks.length > 0 ? liveTasks : offlineSnapshot?.tasks || [];
  const taskSubmissions =
    liveTaskSubmissions.length > 0
      ? liveTaskSubmissions
      : offlineSnapshot?.taskSubmissions || [];
  const usingCachedSnapshot = !isOnline && liveStudents.length === 0 && Boolean(offlineSnapshot);

  const matchedTeacher = useMemo(
    () =>
      teachers.find(
        (t) =>
          (profile?.linkedEntityId && t.id === profile.linkedEntityId) ||
          (profile?.uid && t.ownerUid === profile.uid) ||
          (profile?.nip && t.nip === profile.nip) ||
          (profile?.email && t.email === profile.email)
      ) || null,
    [teachers, profile]
  );

  const selectableStudents = useMemo(() => {
    if (isStudent || selectedProgram === 'Semua') return students;
    const filtered = students.filter(
      (s) => resolveStudentPlacement(s, classes).paket === selectedProgram
    );
    return filtered.length > 0 ? filtered : students;
  }, [isStudent, students, classes, selectedProgram]);

  const selectableStudentsWithPlacement = useMemo(
    () =>
      selectableStudents.map((student) => ({
        student,
        placed: resolveStudentPlacement(student, classes),
      })),
    [selectableStudents, classes]
  );

  const [selectedStudentId, setSelectedStudentId] = useState<string>(students[0]?.id || '');
  const [selectedMonth, setSelectedMonth] = useState<string>(getCurrentMonthKey());
  const [selectedSubjectFilter, setSelectedSubjectFilter] = useState<string>('ALL');
  const [activeTab, setActiveTab] = useState<'all' | 'attendance' | 'tasks' | 'progress'>('all');
  const [taskStatusFilter, setTaskStatusFilter] = useState<'all' | 'completed' | 'graded' | 'pending'>('all');
  const [exportingPdf, setExportingPdf] = useState(false);

  // State form catatan progres bulanan guru (offline-first IndexedDB)
  const [showProgressForm, setShowProgressForm] = useState<boolean>(!isStudent);
  const [editingLogId, setEditingLogId] = useState<string | null>(null);
  const [progressCategory, setProgressCategory] = useState<MonthlyProgressCategory>('Progres Akademik');
  const [progressSubjectName, setProgressSubjectName] = useState<string>('Semua Mata Pelajaran');
  const [progressPercent, setProgressPercent] = useState<number>(80);
  const [progressNote, setProgressNote] = useState<string>('');
  const [progressFollowUp, setProgressFollowUp] = useState<string>('');
  const [savingProgress, setSavingProgress] = useState<boolean>(false);
  const [showAllStudentsProgress, setShowAllStudentsProgress] = useState<boolean>(false);
  const [deleteLogTarget, setDeleteLogTarget] = useState<MonthlyActivityProgressLog | null>(null);

  // Searchable student combobox state (for Guru / Admin / Kepala PKBM)
  const [studentSearchQuery, setStudentSearchQuery] = useState('');
  const [studentDropdownOpen, setStudentDropdownOpen] = useState(false);
  const studentPickerRef = useRef<HTMLDivElement | null>(null);
  const studentSearchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isStudent && selectableStudents.length > 0) {
      if (!selectableStudents.some((s) => s.id === selectedStudentId)) {
        setSelectedStudentId(selectableStudents[0].id);
      }
    }
  }, [isStudent, selectableStudents, selectedStudentId]);

  useEffect(() => {
    if (!studentDropdownOpen) return;
    const focusTimer = window.setTimeout(() => {
      studentSearchInputRef.current?.focus();
    }, 10);

    const handleClickOutside = (event: MouseEvent) => {
      if (
        studentPickerRef.current &&
        !studentPickerRef.current.contains(event.target as Node)
      ) {
        setStudentDropdownOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setStudentDropdownOpen(false);
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [studentDropdownOpen]);

  const filteredSelectableStudents = useMemo(() => {
    const q = studentSearchQuery.trim().toLowerCase();
    if (!q) return selectableStudentsWithPlacement;
    return selectableStudentsWithPlacement.filter(({ student, placed }) => {
      return (
        student.fullName.toLowerCase().includes(q) ||
        (student.nis || '').toLowerCase().includes(q) ||
        (student.nisn || '').toLowerCase().includes(q) ||
        (student.className || '').toLowerCase().includes(q) ||
        placed.paket.toLowerCase().includes(q) ||
        placed.shortClassLabel.toLowerCase().includes(q) ||
        placed.fullClassLabel.toLowerCase().includes(q)
      );
    });
  }, [selectableStudentsWithPlacement, studentSearchQuery]);

  const activeStudent = useMemo(() => {
    if (isStudent) {
      return (
        students.find(
          (s) =>
            (profile?.linkedEntityId && s.id === profile.linkedEntityId) ||
            (profile?.uid && s.ownerUid === profile.uid) ||
            (profile?.nis && s.nis === profile.nis)
        ) ||
        students[0] ||
        null
      );
    }
    return (
      selectableStudents.find((s) => s.id === selectedStudentId) ||
      selectableStudents[0] ||
      null
    );
  }, [isStudent, students, selectableStudents, selectedStudentId, profile]);

  const activePlacement = useMemo(
    () => (activeStudent ? resolveStudentPlacement(activeStudent, classes) : null),
    [activeStudent, classes]
  );

  const activeClassroom = useMemo(() => {
    if (!activeStudent) return null;
    return (
      classes.find(
        (c) =>
          c.id === activePlacement?.classId ||
          c.id === activeStudent.classId ||
          c.name.toLowerCase() === (activeStudent.className || '').toLowerCase()
      ) || null
    );
  }, [activeStudent, activePlacement, classes]);

  const homeroomTeacher = useMemo(() => {
    if (!activeClassroom) return null;
    return (
      teachers.find(
        (t) =>
          (activeClassroom.homeroomTeacherId && t.id === activeClassroom.homeroomTeacherId) ||
          t.fullName.trim().toLowerCase() ===
            (activeClassroom.homeroomTeacherName || '').trim().toLowerCase()
      ) || null
    );
  }, [activeClassroom, teachers]);

  // All attendance records belonging to activeStudent across all months
  const studentAttendanceEntries = useMemo(() => {
    if (!activeStudent) return [];
    const entries: Array<{
      sessionId: string;
      date: string;
      monthKey: string;
      subjectId: string;
      subjectName: string;
      teacherName: string;
      status: AttendanceStatus;
      note?: string;
    }> = [];

    attendanceSessions.forEach((session) => {
      const rec = session.records.find(
        (r) =>
          r.studentId === activeStudent.id ||
          (activeStudent.nis && r.studentNis === activeStudent.nis)
      );
      if (!rec) return;
      const mk = session.monthKey || toMonthKey(session.date) || getCurrentMonthKey();
      entries.push({
        sessionId: session.id,
        date: session.date,
        monthKey: mk,
        subjectId: session.subjectId,
        subjectName: session.subjectName,
        teacherName: session.teacherName,
        status: rec.status,
        note: rec.note,
      });
    });

    return entries.sort((a, b) => b.date.localeCompare(a.date));
  }, [activeStudent, attendanceSessions]);

  // All tasks & submissions belonging to activeStudent across all months
  const studentTaskEntries = useMemo<MonthlyTaskEntry[]>(() => {
    if (!activeStudent) return [];

    const studentClassIds = new Set(
      [activeStudent.classId, activePlacement?.classId, activeClassroom?.id].filter(Boolean)
    );
    const studentPaket = activePlacement?.paket || activeStudent.paket;

    const submissionByTaskId = new Map<string, TaskSubmission>();
    taskSubmissions.forEach((sub) => {
      const matchesStudent =
        sub.studentId === activeStudent.id ||
        (activeStudent.ownerUid && sub.studentUid === activeStudent.ownerUid) ||
        (activeStudent.nis && sub.studentNis === activeStudent.nis);
      if (matchesStudent) {
        submissionByTaskId.set(sub.taskId, sub);
      }
    });

    const entries: MonthlyTaskEntry[] = [];
    const seenTaskIds = new Set<string>();

    tasks.forEach((task) => {
      const submission = submissionByTaskId.get(task.id);
      const isTargeted =
        studentClassIds.has(task.classId) ||
        (activeStudent.ownerUid &&
          Array.isArray(task.targetStudentUids) &&
          task.targetStudentUids.includes(activeStudent.ownerUid)) ||
        (task.deliveryMode === 'online' && task.paket === studentPaket);

      if (!isTargeted && !submission) return;
      seenTaskIds.add(task.id);

      const monthKeys = new Set<string>();
      const dueMk = toMonthKey(task.dueAt);
      const subMk = toMonthKey(submission?.submittedAt);
      const createdMk = toMonthKey(task.createdAt);
      if (dueMk) monthKeys.add(dueMk);
      if (subMk) monthKeys.add(subMk);
      if (!dueMk && !subMk && createdMk) monthKeys.add(createdMk);

      const status: MonthlyTaskStatus = submission ? submission.status : 'Belum Dikerjakan';
      const isCompleted =
        status === 'Sudah Dinilai' || status === 'Terkumpul' || status === 'Terlambat';

      entries.push({
        task,
        submission,
        status,
        isCompleted,
        monthKeys,
      });
    });

    // Include orphan submissions whose task was deleted/archived so completed work isn't lost
    submissionByTaskId.forEach((sub, taskId) => {
      if (seenTaskIds.has(taskId)) return;
      const monthKeys = new Set<string>();
      const subMk = toMonthKey(sub.submittedAt) || toMonthKey(sub.updatedAt);
      if (subMk) monthKeys.add(subMk);

      const syntheticTask: TeacherTask = {
        id: taskId,
        title: sub.taskTitle || 'Tugas Pembelajaran',
        description: '',
        paket: studentPaket,
        classId: sub.classId,
        className: sub.className,
        subjectId: sub.subjectId,
        subjectName: sub.subjectName || 'Mata Pelajaran',
        teacherId: '',
        teacherName: sub.gradedBy || '-',
        teacherUid: '',
        dueAt: sub.submittedAt,
        maxScore: 100,
        attachments: [],
        targetStudentUids: [],
        ownerUid: '',
        accessUids: [],
        createdAt: sub.submittedAt,
        updatedAt: sub.updatedAt,
      };
      const isCompleted =
        sub.status === 'Sudah Dinilai' ||
        sub.status === 'Terkumpul' ||
        sub.status === 'Terlambat';

      entries.push({
        task: syntheticTask,
        submission: sub,
        status: sub.status,
        isCompleted,
        monthKeys,
      });
    });

    return entries.sort((a, b) => {
      const aDate = a.submission?.submittedAt || a.task.dueAt || a.task.createdAt;
      const bDate = b.submission?.submittedAt || b.task.dueAt || b.task.createdAt;
      return bDate.localeCompare(aDate);
    });
  }, [activeStudent, activePlacement, activeClassroom, tasks, taskSubmissions]);

  // All months with recorded activity + 12 months of active year for easy browsing
  const { monthOptions, activityMonthSet } = useMemo(() => {
    const activeSet = new Set<string>();
    studentAttendanceEntries.forEach((e) => activeSet.add(e.monthKey));
    studentTaskEntries.forEach((e) => e.monthKeys.forEach((mk) => activeSet.add(mk)));
    monthlyProgressLogs.forEach((log) => {
      if (
        !activeStudent ||
        log.studentId === activeStudent.id ||
        (activeStudent.nis && log.studentNis === activeStudent.nis)
      ) {
        activeSet.add(log.monthKey);
      }
    });

    const allSet = new Set<string>(activeSet);
    const currentYear = Number(selectedMonth.split('-')[0]) || new Date().getFullYear();
    for (let m = 1; m <= 12; m += 1) {
      allSet.add(`${currentYear}-${String(m).padStart(2, '0')}`);
    }
    allSet.add(getCurrentMonthKey());
    allSet.add(selectedMonth);

    const sorted = Array.from(allSet).sort((a, b) => b.localeCompare(a));
    return { monthOptions: sorted, activityMonthSet: activeSet };
  }, [studentAttendanceEntries, studentTaskEntries, monthlyProgressLogs, activeStudent, selectedMonth]);

  // Available subjects in the selected month
  const availableSubjects = useMemo(() => {
    const map = new Map<string, string>();
    studentAttendanceEntries
      .filter((e) => e.monthKey === selectedMonth)
      .forEach((e) => map.set(e.subjectName, e.subjectName));
    studentTaskEntries
      .filter((e) => e.monthKeys.has(selectedMonth))
      .forEach((e) => map.set(e.task.subjectName, e.task.subjectName));
    monthlyProgressLogs
      .filter(
        (log) =>
          log.monthKey === selectedMonth &&
          log.subjectName &&
          log.subjectName !== 'Semua Mata Pelajaran'
      )
      .forEach((log) => map.set(log.subjectName, log.subjectName));
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b, 'id-ID'));
  }, [studentAttendanceEntries, studentTaskEntries, monthlyProgressLogs, selectedMonth]);

  // Daftar mata pelajaran untuk pilihan form catatan progres guru
  const progressSubjectOptions = useMemo(() => {
    const set = new Set<string>();
    const activePaket = activePlacement?.paket || activeStudent?.paket;
    subjects
      .filter((s) => !activePaket || s.paket === activePaket)
      .forEach((s) => set.add(s.name));
    availableSubjects.forEach((s) => set.add(s));
    return ['Semua Mata Pelajaran', ...Array.from(set).sort((a, b) => a.localeCompare(b, 'id-ID'))];
  }, [subjects, activePlacement, activeStudent, availableSubjects]);

  // Catatan progres bulanan untuk warga belajar terpilih pada bulan aktif
  const monthlyStudentProgressLogs = useMemo(() => {
    if (!activeStudent) return [];
    return monthlyProgressLogs.filter((log) => {
      if (log.monthKey !== selectedMonth) return false;
      const matchesStudent =
        log.studentId === activeStudent.id ||
        (Boolean(activeStudent.nis) && log.studentNis === activeStudent.nis);
      if (!matchesStudent) return false;
      if (
        selectedSubjectFilter !== 'ALL' &&
        log.subjectName !== selectedSubjectFilter &&
        log.subjectName !== 'Semua Mata Pelajaran'
      ) {
        return false;
      }
      return true;
    });
  }, [monthlyProgressLogs, activeStudent, selectedMonth, selectedSubjectFilter]);

  // Seluruh catatan progres bulan ini (lintas siswa, untuk rekap cepat guru)
  const monthlyAllStudentsProgressLogs = useMemo(() => {
    return monthlyProgressLogs.filter((log) => {
      if (log.monthKey !== selectedMonth) return false;
      if (
        selectedSubjectFilter !== 'ALL' &&
        log.subjectName !== selectedSubjectFilter &&
        log.subjectName !== 'Semua Mata Pelajaran'
      ) {
        return false;
      }
      return true;
    });
  }, [monthlyProgressLogs, selectedMonth, selectedSubjectFilter]);

  const displayedProgressLogs =
    !isStudent && showAllStudentsProgress
      ? monthlyAllStudentsProgressLogs
      : monthlyStudentProgressLogs;

  const pendingProgressLogCount = useMemo(
    () => monthlyProgressLogs.filter((log) => log.localSyncState === 'pending').length,
    [monthlyProgressLogs]
  );

  const resetProgressForm = () => {
    setEditingLogId(null);
    setProgressCategory('Progres Akademik');
    setProgressSubjectName('Semua Mata Pelajaran');
    setProgressPercent(80);
    setProgressNote('');
    setProgressFollowUp('');
  };

  const handleEditProgressLog = (log: MonthlyActivityProgressLog) => {
    setEditingLogId(log.id);
    setProgressCategory(log.category);
    setProgressSubjectName(log.subjectName || 'Semua Mata Pelajaran');
    setProgressPercent(log.progressPercent);
    setProgressNote(log.summaryNote);
    setProgressFollowUp(log.followUpPlan || '');
    setShowProgressForm(true);
    if (!isStudent && log.studentId && log.studentId !== activeStudent?.id) {
      setSelectedStudentId(log.studentId);
    }
  };

  const handleSubmitProgressLog = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeStudent) {
      showToast('Pilih warga belajar terlebih dahulu.', 'warning');
      return;
    }
    const cleanNote = progressNote.trim();
    if (cleanNote.length < 3) {
      showToast('Tuliskan catatan progres minimal 3 karakter.', 'warning');
      return;
    }
    setSavingProgress(true);
    try {
      const result = await saveMonthlyProgressLog({
        id: editingLogId || undefined,
        monthKey: selectedMonth,
        studentId: activeStudent.id,
        studentUid: activeStudent.ownerUid,
        studentName: activeStudent.fullName,
        studentNis: activeStudent.nis,
        paket: activePlacement?.paket || activeStudent.paket,
        classId: activeClassroom?.id || activePlacement?.classId || activeStudent.classId || '',
        className:
          activePlacement?.fullClassLabel ||
          activeClassroom?.name ||
          activeStudent.className ||
          '',
        subjectName: progressSubjectName || 'Semua Mata Pelajaran',
        category: progressCategory,
        progressPercent: Math.max(0, Math.min(100, Math.round(progressPercent))),
        summaryNote: cleanNote,
        followUpPlan: progressFollowUp.trim(),
        teacherId: matchedTeacher?.id || '',
        teacherName: matchedTeacher?.fullName || profile?.name || 'Guru / Tutor',
      });
      resetProgressForm();
      if (result.savedOffline) {
        showToast(
          'Progres tersimpan aman di IndexedDB lokal (Mode Offline). Akan otomatis tersinkron saat internet kembali aktif.',
          'info'
        );
      } else {
        showToast(
          editingLogId
            ? 'Catatan progres bulanan berhasil diperbarui & tersinkron.'
            : 'Catatan progres bulanan berhasil disimpan ke Cloud & IndexedDB.',
          'success'
        );
      }
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Gagal menyimpan catatan progres bulanan.',
        'error'
      );
    } finally {
      setSavingProgress(false);
    }
  };

  const handleConfirmDeleteProgressLog = async () => {
    if (!deleteLogTarget) return;
    try {
      const res = await deleteMonthlyProgressLog(deleteLogTarget.id);
      if (editingLogId === deleteLogTarget.id) resetProgressForm();
      showToast(
        res.deletedOffline
          ? 'Catatan dihapus dari IndexedDB lokal dan dijadwalkan sinkron saat online.'
          : 'Catatan progres bulanan berhasil dihapus.',
        'info'
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Gagal menghapus catatan progres bulanan.',
        'error'
      );
    } finally {
      setDeleteLogTarget(null);
    }
  };

  const handleManualSyncNow = async () => {
    if (!isOnline) {
      showToast(
        'Koneksi internet masih terputus. Data tetap aman di IndexedDB dan akan disinkronkan otomatis begitu online.',
        'warning'
      );
      return;
    }
    setIsSyncingNow(true);
    try {
      const res = await syncOfflineQueueNow();
      if (res.syncedCount > 0) {
        showToast(
          `${res.syncedCount} catatan offline berhasil disinkronkan ke server!`,
          'success'
        );
      } else if (res.remainingCount === 0) {
        showToast('Seluruh catatan progres lokal sudah tersinkron dengan server.', 'info');
      } else {
        showToast(
          `Masih ada ${res.remainingCount} catatan menunggu sinkronisasi. Coba beberapa saat lagi.`,
          'warning'
        );
      }
    } finally {
      setIsSyncingNow(false);
    }
  };

  useEffect(() => {
    if (selectedSubjectFilter !== 'ALL' && !availableSubjects.includes(selectedSubjectFilter)) {
      setSelectedSubjectFilter('ALL');
    }
  }, [availableSubjects, selectedSubjectFilter]);

  // Filtered monthly attendance entries
  const monthlyAttendance = useMemo(() => {
    return studentAttendanceEntries.filter((e) => {
      if (e.monthKey !== selectedMonth) return false;
      if (selectedSubjectFilter !== 'ALL' && e.subjectName !== selectedSubjectFilter) return false;
      return true;
    });
  }, [studentAttendanceEntries, selectedMonth, selectedSubjectFilter]);

  // Filtered monthly tasks
  const monthlyTasks = useMemo(() => {
    return studentTaskEntries.filter((e) => {
      if (!e.monthKeys.has(selectedMonth)) return false;
      if (selectedSubjectFilter !== 'ALL' && e.task.subjectName !== selectedSubjectFilter) {
        return false;
      }
      return true;
    });
  }, [studentTaskEntries, selectedMonth, selectedSubjectFilter]);

  const visibleMonthlyTasks = useMemo(() => {
    if (taskStatusFilter === 'completed') return monthlyTasks.filter((t) => t.isCompleted);
    if (taskStatusFilter === 'graded')
      return monthlyTasks.filter((t) => t.status === 'Sudah Dinilai');
    if (taskStatusFilter === 'pending') return monthlyTasks.filter((t) => !t.isCompleted);
    return monthlyTasks;
  }, [monthlyTasks, taskStatusFilter]);

  // Monthly online class activity summary (bonus indicator)
  const monthlyOnlineActivity = useMemo(() => {
    if (!activeStudent) return { joinedCount: 0, avgProgress: 0 };
    const matching = onlineClassProgress.filter((p) => {
      const matchesStudent =
        p.studentId === activeStudent.id ||
        (activeStudent.ownerUid && p.studentUid === activeStudent.ownerUid) ||
        (activeStudent.nis && p.studentNis === activeStudent.nis);
      if (!matchesStudent) return false;
      const session = onlineClasses.find((oc) => oc.id === p.sessionId);
      const mk = toMonthKey(p.joinedAt) || toMonthKey(p.updatedAt) || toMonthKey(session?.scheduleDate);
      return mk === selectedMonth;
    });
    if (matching.length === 0) return { joinedCount: 0, avgProgress: 0 };
    const avgProgress = Math.round(
      matching.reduce((sum, item) => sum + (item.progressPercent || 0), 0) / matching.length
    );
    return { joinedCount: matching.length, avgProgress };
  }, [activeStudent, onlineClassProgress, onlineClasses, selectedMonth]);

  // KPI Metrics for Selected Month
  const attendanceMetrics = useMemo(() => {
    const total = monthlyAttendance.length;
    const hadir = monthlyAttendance.filter((e) => e.status === 'Hadir').length;
    const izin = monthlyAttendance.filter((e) => e.status === 'Izin').length;
    const sakit = monthlyAttendance.filter((e) => e.status === 'Sakit').length;
    const alpa = monthlyAttendance.filter((e) => e.status === 'Alpa').length;
    const ratePercent = total > 0 ? Math.round((hadir / total) * 1000) / 10 : 0;

    let label = 'Belum Ada Sesi';
    let tone: 'emerald' | 'amber' | 'rose' | 'slate' = 'slate';
    if (total > 0) {
      if (ratePercent >= 85) {
        label = 'Sangat Baik';
        tone = 'emerald';
      } else if (ratePercent >= 75) {
        label = 'Baik';
        tone = 'amber';
      } else {
        label = 'Perlu Perhatian';
        tone = 'rose';
      }
    }

    return { total, hadir, izin, sakit, alpa, ratePercent, label, tone };
  }, [monthlyAttendance]);

  const taskMetrics = useMemo(() => {
    const total = monthlyTasks.length;
    const completed = monthlyTasks.filter((t) => t.isCompleted).length;
    const gradedItems = monthlyTasks.filter((t) => t.status === 'Sudah Dinilai' && t.submission);
    const waitingReview = monthlyTasks.filter(
      (t) => t.status === 'Terkumpul' || t.status === 'Terlambat'
    ).length;
    const revisionCount = monthlyTasks.filter((t) => t.status === 'Revisi').length;
    const pendingCount = monthlyTasks.filter((t) => t.status === 'Belum Dikerjakan').length;
    const onTimeCount = monthlyTasks.filter(
      (t) => t.isCompleted && t.submission && !t.submission.isLate
    ).length;
    const completionPercent = total > 0 ? Math.round((completed / total) * 1000) / 10 : 0;
    const averageScore =
      gradedItems.length > 0
        ? Math.round(
            (gradedItems.reduce((sum, item) => sum + (item.submission?.score || 0), 0) /
              gradedItems.length) *
              10
          ) / 10
        : null;

    return {
      total,
      completed,
      gradedCount: gradedItems.length,
      waitingReview,
      revisionCount,
      pendingCount,
      onTimeCount,
      completionPercent,
      averageScore,
    };
  }, [monthlyTasks]);

  // Attendance per subject breakdown for selected month
  const attendanceBySubject = useMemo(() => {
    const grouped = new Map<
      string,
      { subjectName: string; total: number; hadir: number; izin: number; sakit: number; alpa: number }
    >();
    monthlyAttendance.forEach((e) => {
      const cur = grouped.get(e.subjectName) || {
        subjectName: e.subjectName,
        total: 0,
        hadir: 0,
        izin: 0,
        sakit: 0,
        alpa: 0,
      };
      cur.total += 1;
      if (e.status === 'Hadir') cur.hadir += 1;
      else if (e.status === 'Izin') cur.izin += 1;
      else if (e.status === 'Sakit') cur.sakit += 1;
      else if (e.status === 'Alpa') cur.alpa += 1;
      grouped.set(e.subjectName, cur);
    });
    return Array.from(grouped.values())
      .map((item) => ({
        ...item,
        rate: item.total > 0 ? Math.round((item.hadir / item.total) * 100) : 0,
      }))
      .sort((a, b) => a.subjectName.localeCompare(b.subjectName, 'id-ID'));
  }, [monthlyAttendance]);

  // 6-month trend chart ending at selectedMonth
  const sixMonthTrendData = useMemo(() => {
    const points = [];
    for (let offset = -5; offset <= 0; offset += 1) {
      const mk = shiftMonthKey(selectedMonth, offset);
      const attInMonth = studentAttendanceEntries.filter(
        (e) =>
          e.monthKey === mk &&
          (selectedSubjectFilter === 'ALL' || e.subjectName === selectedSubjectFilter)
      );
      const hadirCount = attInMonth.filter((e) => e.status === 'Hadir').length;
      const attendanceRate =
        attInMonth.length > 0 ? Math.round((hadirCount / attInMonth.length) * 100) : 0;

      const tasksInMonth = studentTaskEntries.filter(
        (e) =>
          e.monthKeys.has(mk) &&
          (selectedSubjectFilter === 'ALL' || e.task.subjectName === selectedSubjectFilter)
      );
      const tasksCompleted = tasksInMonth.filter((e) => e.isCompleted).length;

      points.push({
        monthKey: mk,
        label: formatShortMonthLabel(mk),
        kehadiranPct: attendanceRate,
        sesiHadir: hadirCount,
        totalSesi: attInMonth.length,
        tugasSelesai: tasksCompleted,
        totalTugas: tasksInMonth.length,
      });
    }
    return points;
  }, [selectedMonth, studentAttendanceEntries, studentTaskEntries, selectedSubjectFilter]);

  // Donut pie data for attendance breakdown
  const attendancePieData = useMemo(() => {
    return [
      { name: 'Hadir', value: attendanceMetrics.hadir, color: '#059669' },
      { name: 'Izin', value: attendanceMetrics.izin, color: '#0284c7' },
      { name: 'Sakit', value: attendanceMetrics.sakit, color: '#d97706' },
      { name: 'Alpa', value: attendanceMetrics.alpa, color: '#e11d48' },
    ].filter((d) => d.value > 0);
  }, [attendanceMetrics]);

  const handleDownloadPdf = async () => {
    if (!activeStudent) {
      showToast('Data warga belajar belum tersedia untuk diekspor.', 'warning');
      return;
    }
    setExportingPdf(true);
    try {
      const resolvedStudent = activePlacement
        ? {
            ...activeStudent,
            paket: activePlacement.paket,
            className: activePlacement.fullClassLabel || activeStudent.className,
          }
        : activeStudent;

      const fileName = await generateStudentMonthlyActivityPdf({
        schoolSettings,
        student: resolvedStudent,
        monthLabel: formatMonthLabel(selectedMonth),
        attendanceSummary: {
          totalSessions: attendanceMetrics.total,
          hadir: attendanceMetrics.hadir,
          izin: attendanceMetrics.izin,
          sakit: attendanceMetrics.sakit,
          alpa: attendanceMetrics.alpa,
          ratePercent: attendanceMetrics.ratePercent,
        },
        taskSummary: {
          totalTasks: taskMetrics.total,
          completedTasks: taskMetrics.completed,
          gradedTasks: taskMetrics.gradedCount,
          pendingTasks: taskMetrics.pendingCount + taskMetrics.revisionCount,
          completionPercent: taskMetrics.completionPercent,
          averageScore: taskMetrics.averageScore,
        },
        attendanceItems: monthlyAttendance.map((item) => ({
          dateLabel: formatDateId(item.date),
          subjectName: item.subjectName,
          teacherName: item.teacherName,
          status: item.status,
          note: item.note,
        })),
        taskItems: monthlyTasks.map((entry) => ({
          title: entry.task.title,
          subjectName: entry.task.subjectName,
          dueLabel: formatDateId(entry.task.dueAt),
          submittedLabel: entry.submission
            ? formatDateTimeId(entry.submission.submittedAt)
            : 'Belum dikumpulkan',
          status: entry.status,
          scoreLabel:
            entry.status === 'Sudah Dinilai' && entry.submission
              ? `${entry.submission.score}/${entry.task.maxScore}`
              : '-',
          feedback: entry.submission?.feedback || (entry.submission?.isLate ? 'Terlambat' : ''),
        })),
        homeroomTeacherName:
          activeClassroom?.homeroomTeacherName ||
          homeroomTeacher?.fullName ||
          'Wali Kelas / Pembimbing',
        homeroomTeacherNip: homeroomTeacher?.nip || '',
      });
      showToast('Laporan aktivitas bulanan PDF berhasil diunduh', 'success', fileName);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal membuat file PDF laporan bulanan.';
      showToast(msg, 'error');
    } finally {
      setExportingPdf(false);
    }
  };

  if (!activeStudent) {
    return (
      <EmptyState
        icon={FileBarChart2}
        title="Data Warga Belajar Tidak Ditemukan"
        description="Belum ada data warga belajar yang terhubung untuk menampilkan laporan aktivitas bulanan."
      />
    );
  }

  return (
    <div className="space-y-6">
      {/* Header & Filter Control Bar */}
      <div className="rounded-2xl border border-emerald-950/10 dark:border-white/10 bg-white dark:bg-slate-900 p-5 shadow-sm space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-emerald-700 to-amber-600 text-white flex items-center justify-center shrink-0 shadow-sm">
              <FileBarChart2 className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display font-extrabold text-lg sm:text-xl text-slate-900 dark:text-white leading-tight">
                Laporan Aktivitas Bulanan Warga Belajar
              </h2>
              <p className="mt-0.5 text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                Rekapitulasi kehadiran tatap muka/daring dan penyelesaian tugas belajar per bulan.
              </p>
            </div>
          </div>

          <div className="no-print flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 inline-flex items-center gap-2 transition-colors"
            >
              <Printer className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
              <span>Cetak</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={exportingPdf}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-700 via-emerald-600 to-amber-600 text-white text-xs sm:text-sm font-bold shadow-sm hover:brightness-105 disabled:opacity-60 inline-flex items-center gap-2 transition-all"
            >
              {exportingPdf ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Download className="w-4 h-4" />
              )}
              <span>{exportingPdf ? 'Menyusun PDF...' : 'Unduh Laporan PDF'}</span>
            </button>
          </div>
        </div>

        {/* Filter Row: Student Selector (for staff) + Month Navigator + Subject Filter */}
        <div className="no-print grid grid-cols-1 md:grid-cols-12 gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
          {!isStudent ? (
            <div ref={studentPickerRef} className="relative md:col-span-5">
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                Pilih Warga Belajar
              </label>
              <button
                type="button"
                onClick={() => setStudentDropdownOpen((prev) => !prev)}
                aria-expanded={studentDropdownOpen}
                aria-haspopup="listbox"
                className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#FAFAF7] dark:bg-slate-800 text-sm text-slate-900 dark:text-white flex items-center justify-between gap-2 text-left hover:border-emerald-500/60 focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
              >
                <span className="truncate">
                  {activePlacement
                    ? `${activeStudent.nis} — ${activeStudent.fullName} (${activePlacement.paket} · ${activePlacement.shortClassLabel})`
                    : `${activeStudent.nis} — ${activeStudent.fullName}`}
                </span>
                <ChevronDown
                  className={`w-4 h-4 shrink-0 text-slate-400 transition-transform ${
                    studentDropdownOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {studentDropdownOpen && (
                <div className="absolute z-30 left-0 right-0 mt-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl overflow-hidden">
                  <div className="p-2 border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/60">
                    <div className="relative">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        ref={studentSearchInputRef}
                        type="text"
                        value={studentSearchQuery}
                        onChange={(e) => setStudentSearchQuery(e.target.value)}
                        placeholder="Cari nama, NIS, NISN, atau kelas..."
                        className="w-full pl-9 pr-8 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs sm:text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500"
                      />
                      {studentSearchQuery && (
                        <button
                          type="button"
                          onClick={() => {
                            setStudentSearchQuery('');
                            studentSearchInputRef.current?.focus();
                          }}
                          aria-label="Hapus pencarian"
                          className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                    <p className="mt-1.5 px-1 text-[11px] text-slate-500 dark:text-slate-400">
                      Menampilkan {filteredSelectableStudents.length} dari {selectableStudents.length} warga belajar
                    </p>
                  </div>
                  <div
                    role="listbox"
                    className="max-h-64 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/70"
                  >
                    {filteredSelectableStudents.length === 0 ? (
                      <div className="px-3 py-5 text-center text-xs text-slate-500 dark:text-slate-400">
                        Warga belajar &ldquo;{studentSearchQuery}&rdquo; tidak ditemukan.
                      </div>
                    ) : (
                      filteredSelectableStudents.map(({ student, placed }) => {
                        const isSelected = student.id === activeStudent.id;
                        return (
                          <button
                            key={student.id}
                            type="button"
                            role="option"
                            aria-selected={isSelected}
                            onClick={() => {
                              setSelectedStudentId(student.id);
                              setStudentDropdownOpen(false);
                            }}
                            className={`w-full px-3 py-2.5 text-left flex items-start justify-between gap-2 transition-colors ${
                              isSelected
                                ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-900 dark:text-emerald-200'
                                : 'hover:bg-slate-50 dark:hover:bg-slate-800/70 text-slate-800 dark:text-slate-100'
                            }`}
                          >
                            <div className="min-w-0">
                              <p className="text-xs sm:text-sm font-semibold truncate">
                                {student.fullName}
                              </p>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                NIS: {student.nis} · {placed.paket} ({placed.shortClassLabel})
                              </p>
                            </div>
                            {isSelected && (
                              <Check className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400 mt-0.5" />
                            )}
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="md:col-span-5 flex items-center gap-3 px-3.5 py-2 rounded-xl border border-emerald-500/20 bg-emerald-50/60 dark:bg-emerald-950/25">
              <InitialAvatar name={activeStudent.fullName} size="sm" />
              <div className="min-w-0">
                <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white truncate">
                  {activeStudent.fullName}
                </p>
                <p className="text-[11px] text-emerald-800 dark:text-emerald-300 truncate">
                  NIS {activeStudent.nis} · {activePlacement?.paket || activeStudent.paket} ·{' '}
                  {activePlacement?.shortClassLabel || activeStudent.className}
                </p>
              </div>
            </div>
          )}

          {/* Month Picker with Prev/Next */}
          <div className="md:col-span-4">
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
              Periode Bulan
            </label>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setSelectedMonth((m) => shiftMonthKey(m, -1))}
                aria-label="Bulan sebelumnya"
                className="min-h-[44px] min-w-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-[#FAFAF7] dark:bg-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:border-emerald-500/60 hover:text-emerald-700 dark:hover:text-emerald-300 transition-colors"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <div className="relative flex-1">
                <CalendarDays className="w-4 h-4 text-emerald-700 dark:text-emerald-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <select
                  aria-label="Pilih bulan laporan"
                  value={selectedMonth}
                  onChange={(e) => setSelectedMonth(e.target.value)}
                  className="w-full min-h-[44px] pl-9 pr-7 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#FAFAF7] dark:bg-slate-800 text-sm font-semibold text-slate-900 dark:text-white appearance-none cursor-pointer focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
                >
                  {monthOptions.map((mk) => (
                    <option key={mk} value={mk}>
                      {formatMonthLabel(mk)}
                      {activityMonthSet.has(mk) ? ' • Ada Aktivitas' : ''}
                    </option>
                  ))}
                </select>
                <ChevronDown className="w-4 h-4 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>
              <button
                type="button"
                onClick={() => setSelectedMonth((m) => shiftMonthKey(m, 1))}
                aria-label="Bulan berikutnya"
                className="min-h-[44px] min-w-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-[#FAFAF7] dark:bg-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:border-emerald-500/60 hover:text-emerald-700 dark:hover:text-emerald-300 transition-colors"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Subject Filter */}
          <div className="md:col-span-3">
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
              Filter Mata Pelajaran
            </label>
            <div className="relative">
              <Filter className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <select
                value={selectedSubjectFilter}
                onChange={(e) => setSelectedSubjectFilter(e.target.value)}
                className="w-full min-h-[44px] pl-9 pr-7 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#FAFAF7] dark:bg-slate-800 text-sm text-slate-900 dark:text-white appearance-none cursor-pointer focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
              >
                <option value="ALL">Semua Mata Pelajaran</option>
                {availableSubjects.map((subj) => (
                  <option key={subj} value={subj}>
                    {subj}
                  </option>
                ))}
              </select>
              <ChevronDown className="w-4 h-4 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            </div>
          </div>
        </div>

        {/* Active Student Info Summary Strip (visible on screen & print) */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span>
              Warga Belajar:{' '}
              <strong className="text-slate-900 dark:text-white">{activeStudent.fullName}</strong>
            </span>
            <span>
              NIS: <strong className="font-mono text-slate-900 dark:text-white">{activeStudent.nis}</strong>
            </span>
            <span>
              Program:{' '}
              <strong className="text-emerald-700 dark:text-emerald-400">
                {activePlacement?.paket || activeStudent.paket} ·{' '}
                {activePlacement?.shortClassLabel || activeStudent.className}
              </strong>
            </span>
          </div>
          <div className="flex items-center gap-2 font-semibold text-slate-700 dark:text-slate-200">
            <CalendarDays className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
            <span>
              Periode {formatMonthLabel(selectedMonth)} · TA {schoolSettings.academicYear} (
              {schoolSettings.semester})
            </span>
          </div>
        </div>

        {/* Offline-First IndexedDB & Sync Status Banner */}
        {(!isStudent || !isOnline) && (
          <div
            className={`no-print rounded-xl border px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs ${
              !isOnline
                ? 'border-amber-400/50 bg-amber-50/90 dark:bg-amber-950/35 text-amber-950 dark:text-amber-200'
                : pendingProgressLogCount > 0 || pendingOfflineSyncCount > 0
                  ? 'border-sky-400/50 bg-sky-50/90 dark:bg-sky-950/35 text-sky-950 dark:text-sky-200'
                  : 'border-emerald-600/20 bg-emerald-50/60 dark:bg-emerald-950/25 text-emerald-950 dark:text-emerald-200'
            }`}
          >
            <div className="flex items-start sm:items-center gap-2.5 min-w-0">
              <div
                className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                  !isOnline
                    ? 'bg-amber-500 text-slate-950'
                    : pendingProgressLogCount > 0 || pendingOfflineSyncCount > 0
                      ? 'bg-sky-600 text-white'
                      : 'bg-emerald-700 text-white'
                }`}
              >
                {!isOnline ? (
                  <WifiOff className="w-4 h-4" />
                ) : (
                  <Database className="w-4 h-4" />
                )}
              </div>
              <div className="min-w-0">
                <p className="font-bold flex flex-wrap items-center gap-1.5">
                  <span>
                    {!isOnline
                      ? 'Mode Offline — Penyimpanan Lokal IndexedDB Aktif'
                      : pendingProgressLogCount > 0 || pendingOfflineSyncCount > 0
                        ? `Menunggu Sinkronisasi Cloud (${Math.max(pendingProgressLogCount, pendingOfflineSyncCount)} antrean lokal)`
                        : 'Penyimpanan Lokal IndexedDB Aktif · Tersinkron ke Cloud'}
                  </span>
                  {usingCachedSnapshot && (
                    <span className="px-1.5 py-0.5 rounded bg-amber-200/80 dark:bg-amber-900/60 text-[10px] font-bold">
                      Snapshot Offline
                    </span>
                  )}
                </p>
                <p className="text-[11px] opacity-85 mt-0.5">
                  {!isOnline
                    ? 'Koneksi terputus. Guru tetap dapat mencatat atau mengubah progres bulanan — data disimpan otomatis di IndexedDB perangkat dan akan disinkronkan saat internet kembali aktif.'
                    : lastOfflineSyncError
                      ? lastOfflineSyncError
                      : lastOfflineSyncAt
                        ? `Terakhir sinkron: ${formatDateTimeId(lastOfflineSyncAt)}${offlineSnapshot?.savedAt ? ` · Cache lokal: ${formatDateTimeId(offlineSnapshot.savedAt)}` : ''}`
                        : offlineSnapshot?.savedAt
                          ? `Salinan offline terakhir tersimpan di perangkat pada ${formatDateTimeId(offlineSnapshot.savedAt)}.`
                          : idbSupported
                            ? 'Siap digunakan secara offline jika jaringan terputus sewaktu-waktu.'
                            : 'Browser tidak mendukung IndexedDB.'}
                </p>
              </div>
            </div>

            {!isStudent && (
              <div className="flex items-center gap-2 shrink-0">
                <span
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold border ${
                    isOnline
                      ? 'bg-white/80 dark:bg-slate-900/60 border-emerald-500/30 text-emerald-800 dark:text-emerald-300'
                      : 'bg-white/80 dark:bg-slate-900/60 border-amber-500/40 text-amber-900 dark:text-amber-300'
                  }`}
                >
                  {isOnline ? <Wifi className="w-3.5 h-3.5" /> : <CloudOff className="w-3.5 h-3.5" />}
                  <span>{isOnline ? 'Online' : 'Offline'}</span>
                </span>
                {(pendingProgressLogCount > 0 || pendingOfflineSyncCount > 0) && (
                  <button
                    type="button"
                    disabled={!isOnline || isSyncingNow || isBackgroundSyncing}
                    onClick={() => void handleManualSyncNow()}
                    className="min-h-[34px] px-3 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-[11px] font-bold inline-flex items-center gap-1.5 shadow-sm whitespace-nowrap"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${isSyncingNow || isBackgroundSyncing ? 'animate-spin' : ''}`}
                    />
                    <span>
                      {isSyncingNow || isBackgroundSyncing
                        ? 'Menyinkronkan...'
                        : 'Sinkronkan Sekarang'}
                    </span>
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* 4 Executive KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {/* Card 1: Tingkat Kehadiran */}
        <div className="rounded-2xl border border-emerald-950/10 dark:border-white/10 bg-white dark:bg-slate-900 p-5 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Tingkat Kehadiran
            </span>
            <span className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400 flex items-center justify-center">
              <UserCheck className="w-4 h-4" />
            </span>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="font-display font-extrabold text-3xl text-slate-900 dark:text-white tabular-nums">
              <CountUpNumber value={Math.round(attendanceMetrics.ratePercent)} suffix="%" />
            </span>
            <span
              className={`text-[11px] font-bold px-2 py-0.5 rounded-md border ${
                attendanceMetrics.tone === 'emerald'
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800'
                  : attendanceMetrics.tone === 'amber'
                    ? 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800'
                    : attendanceMetrics.tone === 'rose'
                      ? 'bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800'
                      : 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
              }`}
            >
              {attendanceMetrics.label}
            </span>
          </div>
          <div className="mt-3 h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-emerald-600 to-teal-500 transition-all duration-500"
              style={{ width: `${Math.min(100, attendanceMetrics.ratePercent)}%` }}
            />
          </div>
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            Hadir <strong>{attendanceMetrics.hadir}</strong> dari{' '}
            <strong>{attendanceMetrics.total}</strong> sesi pertemuan
          </p>
        </div>

        {/* Card 2: Rincian H / I / S / A */}
        <div className="rounded-2xl border border-emerald-950/10 dark:border-white/10 bg-white dark:bg-slate-900 p-5 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Rincian Presensi Bulan Ini
            </span>
            <span className="w-9 h-9 rounded-xl bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-400 flex items-center justify-center">
              <CalendarCheck2 className="w-4 h-4" />
            </span>
          </div>
          <div className="mt-3 grid grid-cols-4 gap-2 text-center">
            <div className="rounded-xl bg-emerald-50/80 dark:bg-emerald-950/40 py-2 px-1">
              <p className="font-display font-extrabold text-lg text-emerald-700 dark:text-emerald-300 tabular-nums">
                {attendanceMetrics.hadir}
              </p>
              <p className="text-[10px] font-semibold text-emerald-800/80 dark:text-emerald-300/80">
                Hadir
              </p>
            </div>
            <div className="rounded-xl bg-sky-50/80 dark:bg-sky-950/40 py-2 px-1">
              <p className="font-display font-extrabold text-lg text-sky-700 dark:text-sky-300 tabular-nums">
                {attendanceMetrics.izin}
              </p>
              <p className="text-[10px] font-semibold text-sky-800/80 dark:text-sky-300/80">
                Izin
              </p>
            </div>
            <div className="rounded-xl bg-amber-50/80 dark:bg-amber-950/40 py-2 px-1">
              <p className="font-display font-extrabold text-lg text-amber-700 dark:text-amber-300 tabular-nums">
                {attendanceMetrics.sakit}
              </p>
              <p className="text-[10px] font-semibold text-amber-800/80 dark:text-amber-300/80">
                Sakit
              </p>
            </div>
            <div className="rounded-xl bg-rose-50/80 dark:bg-rose-950/40 py-2 px-1">
              <p className="font-display font-extrabold text-lg text-rose-700 dark:text-rose-300 tabular-nums">
                {attendanceMetrics.alpa}
              </p>
              <p className="text-[10px] font-semibold text-rose-800/80 dark:text-rose-300/80">
                Alpa
              </p>
            </div>
          </div>
          <p className="mt-2.5 text-xs text-slate-500 dark:text-slate-400">
            Total <strong>{attendanceMetrics.total}</strong> catatan presensi bulan{' '}
            {formatMonthLabel(selectedMonth)}
          </p>
        </div>

        {/* Card 3: Penyelesaian Tugas */}
        <div className="rounded-2xl border border-emerald-950/10 dark:border-white/10 bg-white dark:bg-slate-900 p-5 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Tugas Diselesaikan
            </span>
            <span className="w-9 h-9 rounded-xl bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-400 flex items-center justify-center">
              <ClipboardCheck className="w-4 h-4" />
            </span>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="font-display font-extrabold text-3xl text-slate-900 dark:text-white tabular-nums">
              {taskMetrics.completed}
              <span className="text-lg font-bold text-slate-400 dark:text-slate-500">
                /{taskMetrics.total}
              </span>
            </span>
            <span className="text-xs font-bold text-amber-700 dark:text-amber-400">
              ({taskMetrics.completionPercent}%)
            </span>
          </div>
          <div className="mt-3 h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-amber-500 to-emerald-600 transition-all duration-500"
              style={{ width: `${Math.min(100, taskMetrics.completionPercent)}%` }}
            />
          </div>
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            <strong>{taskMetrics.gradedCount}</strong> dinilai ·{' '}
            <strong>{taskMetrics.waitingReview}</strong> menunggu ·{' '}
            <strong>{taskMetrics.pendingCount + taskMetrics.revisionCount}</strong> belum/revisi
          </p>
        </div>

        {/* Card 4: Rata-rata Nilai Tugas */}
        <div className="rounded-2xl border border-emerald-950/10 dark:border-white/10 bg-white dark:bg-slate-900 p-5 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Rata-rata Nilai Tugas
            </span>
            <span className="w-9 h-9 rounded-xl bg-violet-50 dark:bg-violet-950/50 text-violet-700 dark:text-violet-400 flex items-center justify-center">
              <Award className="w-4 h-4" />
            </span>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="font-display font-extrabold text-3xl text-slate-900 dark:text-white tabular-nums">
              {taskMetrics.averageScore !== null ? taskMetrics.averageScore : '—'}
            </span>
            {taskMetrics.averageScore !== null && (
              <span className="text-xs font-semibold text-slate-400">/ 100</span>
            )}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px] font-semibold">
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 className="w-3 h-3" />
              {taskMetrics.onTimeCount} tepat waktu
            </span>
            {monthlyOnlineActivity.joinedCount > 0 && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300">
                <MonitorPlay className="w-3 h-3" />
                {monthlyOnlineActivity.joinedCount} kelas online ({monthlyOnlineActivity.avgProgress}%)
              </span>
            )}
          </div>
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            {taskMetrics.gradedCount > 0
              ? `Dari ${taskMetrics.gradedCount} tugas yang sudah dinilai guru`
              : 'Belum ada tugas yang dinilai pada bulan ini'}
          </p>
        </div>
      </div>

      {/* Charts Row: 6-Month Activity Trend + Monthly Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* 6-Month Trend Chart */}
        <div className="lg:col-span-7 rounded-2xl border border-emerald-950/10 dark:border-white/10 bg-white dark:bg-slate-900 p-5 shadow-sm">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
            <div>
              <h3 className="font-display font-bold text-base text-slate-900 dark:text-white">
                Tren Kehadiran &amp; Tugas Selesai (6 Bulan Terakhir)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Perbandingan persentase kehadiran (%) dan jumlah tugas diselesaikan tiap bulan.
              </p>
            </div>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={sixMonthTrendData} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.2} />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 12, fill: '#64748b' }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  yAxisId="left"
                  domain={[0, 100]}
                  tick={{ fontSize: 11, fill: '#64748b' }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(v) => `${v}%`}
                />
                <YAxis
                  yAxisId="right"
                  orientation="right"
                  allowDecimals={false}
                  tick={{ fontSize: 11, fill: '#64748b' }}
                  axisLine={false}
                  tickLine={false}
                />
                <RechartsTooltip
                  contentStyle={{
                    borderRadius: 12,
                    border: '1px solid rgba(15, 23, 42, 0.12)',
                    fontSize: 12,
                  }}
                  formatter={(value, name) => {
                    const label = String(name ?? '');
                    const val = value ?? 0;
                    if (label === 'Kehadiran (%)') return [`${val}%`, label];
                    return [`${val} tugas`, label];
                  }}
                />
                <Legend wrapperStyle={{ fontSize: 12, paddingTop: 8 }} />
                <Bar
                  yAxisId="right"
                  dataKey="tugasSelesai"
                  name="Tugas Selesai"
                  fill="#d97706"
                  radius={[6, 6, 0, 0]}
                  maxBarSize={34}
                />
                <Line
                  yAxisId="left"
                  type="monotone"
                  dataKey="kehadiranPct"
                  name="Kehadiran (%)"
                  stroke="#059669"
                  strokeWidth={2.75}
                  dot={{ r: 4, fill: '#059669', strokeWidth: 2, stroke: '#ffffff' }}
                  activeDot={{ r: 6 }}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Monthly Attendance Distribution & Per-Subject Bars */}
        <div className="lg:col-span-5 rounded-2xl border border-emerald-950/10 dark:border-white/10 bg-white dark:bg-slate-900 p-5 shadow-sm flex flex-col justify-between">
          <div>
            <h3 className="font-display font-bold text-base text-slate-900 dark:text-white">
              Distribusi Kehadiran · {formatMonthLabel(selectedMonth)}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Proporsi status presensi pada periode terpilih.
            </p>
          </div>

          {attendancePieData.length > 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 items-center gap-4 my-3">
              <div className="h-44 relative">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={attendancePieData}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={44}
                      outerRadius={68}
                      paddingAngle={3}
                    >
                      {attendancePieData.map((entry) => (
                        <Cell key={entry.name} fill={entry.color} />
                      ))}
                    </Pie>
                    <RechartsTooltip
                      formatter={(value, name) => [`${value ?? 0} sesi`, String(name ?? '')]}
                      contentStyle={{ borderRadius: 10, fontSize: 12 }}
                    />
                  </PieChart>
                </ResponsiveContainer>
                <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                  <span className="font-display font-extrabold text-xl text-slate-900 dark:text-white tabular-nums">
                    {Math.round(attendanceMetrics.ratePercent)}%
                  </span>
                  <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                    Hadir
                  </span>
                </div>
              </div>

              <div className="space-y-2.5">
                {[
                  { label: 'Hadir', count: attendanceMetrics.hadir, color: 'bg-emerald-600' },
                  { label: 'Izin', count: attendanceMetrics.izin, color: 'bg-sky-600' },
                  { label: 'Sakit', count: attendanceMetrics.sakit, color: 'bg-amber-500' },
                  { label: 'Alpa', count: attendanceMetrics.alpa, color: 'bg-rose-600' },
                ].map((item) => (
                  <div key={item.label} className="flex items-center justify-between text-xs">
                    <span className="flex items-center gap-2 text-slate-700 dark:text-slate-200 font-medium">
                      <span className={`w-2.5 h-2.5 rounded-full ${item.color}`} />
                      {item.label}
                    </span>
                    <span className="font-bold text-slate-900 dark:text-white tabular-nums">
                      {item.count} sesi
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
              Belum ada data presensi tercatat pada {formatMonthLabel(selectedMonth)}.
            </div>
          )}

          {attendanceBySubject.length > 0 && (
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Kehadiran Per Mata Pelajaran
              </p>
              <div className="space-y-2 max-h-28 overflow-y-auto pr-1">
                {attendanceBySubject.map((subj) => (
                  <div key={subj.subjectName} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-700 dark:text-slate-200 truncate">
                        {subj.subjectName}
                      </span>
                      <span className="font-bold text-emerald-700 dark:text-emerald-400 tabular-nums shrink-0 ml-2">
                        {subj.hadir}/{subj.total} ({subj.rate}%)
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-emerald-600"
                        style={{ width: `${subj.rate}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Section Switcher Tabs */}
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap p-1 rounded-xl border border-emerald-950/10 dark:border-white/10 bg-white dark:bg-slate-900 shadow-sm gap-0.5">
          {[
            { id: 'all' as const, label: 'Semua Ringkasan' },
            {
              id: 'progress' as const,
              label: `Catatan Progres Guru (${monthlyStudentProgressLogs.length})`,
              hasPending: monthlyStudentProgressLogs.some((l) => l.localSyncState === 'pending'),
            },
            { id: 'attendance' as const, label: `Rekap Kehadiran (${monthlyAttendance.length})` },
            { id: 'tasks' as const, label: `Rekap Tugas (${monthlyTasks.length})` },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors inline-flex items-center gap-1.5 ${
                activeTab === tab.id
                  ? 'bg-gradient-to-r from-emerald-700 to-emerald-600 text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:text-emerald-700 dark:hover:text-emerald-300'
              }`}
            >
              <span>{tab.label}</span>
              {'hasPending' in tab && tab.hasPending && (
                <span
                  title="Ada catatan lokal belum tersinkron"
                  className="w-2 h-2 rounded-full bg-amber-400 shrink-0"
                />
              )}
            </button>
          ))}
        </div>

        {isStudent && onNavigate && taskMetrics.pendingCount + taskMetrics.revisionCount > 0 && (
          <button
            type="button"
            onClick={() => onNavigate('tasks')}
            className="px-3.5 py-2 rounded-xl border border-amber-500/40 bg-amber-50 dark:bg-amber-950/40 text-xs font-bold text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-950/60 inline-flex items-center gap-1.5 transition-colors"
          >
            <AlertCircle className="w-4 h-4" />
            <span>
              {taskMetrics.pendingCount + taskMetrics.revisionCount} tugas perlu dikerjakan / direvisi
            </span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* SECTION A: REKAPITULASI KEHADIRAN BULAN INI */}
      {(activeTab === 'all' || activeTab === 'attendance') && (
        <section className="rounded-2xl border border-emerald-950/10 dark:border-white/10 bg-white dark:bg-slate-900 shadow-sm overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="font-display font-bold text-base text-slate-900 dark:text-white flex items-center gap-2">
                <CalendarCheck2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                <span>Rekapitulasi Kehadiran — {formatMonthLabel(selectedMonth)}</span>
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Daftar pertemuan dan status presensi warga belajar selama bulan terpilih.
              </p>
            </div>
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              {monthlyAttendance.length} sesi tercatat
            </span>
          </div>

          {monthlyAttendance.length === 0 ? (
            <div className="p-8 text-center">
              <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                Belum ada catatan presensi pada {formatMonthLabel(selectedMonth)}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Pilih bulan lain yang bertanda &ldquo;Ada Aktivitas&rdquo; atau tunggu tutor mencatat presensi pertemuan.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50/90 dark:bg-slate-800/70 border-b border-slate-200/80 dark:border-slate-700/80 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    <th className="py-3 px-4 w-12 text-center">No</th>
                    <th className="py-3 px-4">Tanggal</th>
                    <th className="py-3 px-4">Mata Pelajaran</th>
                    <th className="py-3 px-4">Guru / Tutor</th>
                    <th className="py-3 px-4 text-center">Status</th>
                    <th className="py-3 px-4">Catatan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs sm:text-sm">
                  {monthlyAttendance.map((item, idx) => (
                    <tr
                      key={`${item.sessionId}_${idx}`}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="py-3 px-4 text-center text-slate-500 dark:text-slate-400 tabular-nums">
                        {idx + 1}
                      </td>
                      <td className="py-3 px-4 font-medium text-slate-800 dark:text-slate-100 whitespace-nowrap">
                        {formatDateId(item.date)}
                      </td>
                      <td className="py-3 px-4 font-semibold text-slate-900 dark:text-white">
                        {item.subjectName}
                      </td>
                      <td className="py-3 px-4 text-slate-600 dark:text-slate-300">
                        {item.teacherName}
                      </td>
                      <td className="py-3 px-4 text-center">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-lg border text-xs font-bold ${ATTENDANCE_BADGE[item.status]}`}
                        >
                          {item.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-slate-500 dark:text-slate-400">
                        {item.note || '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* SECTION B: REKAPITULASI TUGAS YANG DISELESAIKAN PER BULAN */}
      {(activeTab === 'all' || activeTab === 'tasks') && (
        <section className="rounded-2xl border border-emerald-950/10 dark:border-white/10 bg-white dark:bg-slate-900 shadow-sm overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="font-display font-bold text-base text-slate-900 dark:text-white flex items-center gap-2">
                <ClipboardCheck className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                <span>Rekapitulasi Tugas — {formatMonthLabel(selectedMonth)}</span>
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Daftar tugas yang telah diselesaikan, nilai yang diperoleh, dan tugas yang masih perlu ditindaklanjuti.
              </p>
            </div>

            <div className="no-print flex flex-wrap items-center gap-1.5">
              {[
                { id: 'all' as const, label: `Semua (${monthlyTasks.length})` },
                { id: 'completed' as const, label: `Selesai (${taskMetrics.completed})` },
                { id: 'graded' as const, label: `Dinilai (${taskMetrics.gradedCount})` },
                {
                  id: 'pending' as const,
                  label: `Belum/Revisi (${taskMetrics.pendingCount + taskMetrics.revisionCount})`,
                },
              ].map((flt) => (
                <button
                  key={flt.id}
                  type="button"
                  onClick={() => setTaskStatusFilter(flt.id)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                    taskStatusFilter === flt.id
                      ? 'bg-emerald-700 text-white border-emerald-700'
                      : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-emerald-500/60'
                  }`}
                >
                  {flt.label}
                </button>
              ))}
            </div>
          </div>

          {visibleMonthlyTasks.length === 0 ? (
            <div className="p-8 text-center">
              <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                {monthlyTasks.length === 0
                  ? `Belum ada tugas tercatat pada ${formatMonthLabel(selectedMonth)}`
                  : 'Tidak ada tugas yang sesuai dengan filter status ini.'}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {monthlyTasks.length === 0
                  ? 'Tugas dengan tenggat atau pengumpulan pada bulan terpilih akan muncul otomatis di sini.'
                  : 'Coba ganti filter ke "Semua" untuk melihat seluruh tugas bulan ini.'}
              </p>
              {taskStatusFilter !== 'all' && (
                <button
                  type="button"
                  onClick={() => setTaskStatusFilter('all')}
                  className="mt-3 px-3.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 inline-flex items-center gap-1.5"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Tampilkan Semua Tugas
                </button>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50/90 dark:bg-slate-800/70 border-b border-slate-200/80 dark:border-slate-700/80 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    <th className="py-3 px-4 w-12 text-center">No</th>
                    <th className="py-3 px-4">Judul Tugas &amp; Mapel</th>
                    <th className="py-3 px-4 whitespace-nowrap">Tenggat</th>
                    <th className="py-3 px-4 whitespace-nowrap">Waktu Kumpul</th>
                    <th className="py-3 px-4 text-center">Status</th>
                    <th className="py-3 px-4 text-center">Nilai</th>
                    <th className="py-3 px-4">Catatan / Umpan Balik</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs sm:text-sm">
                  {visibleMonthlyTasks.map((entry, idx) => (
                    <tr
                      key={entry.task.id}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="py-3.5 px-4 text-center text-slate-500 dark:text-slate-400 tabular-nums align-top">
                        {idx + 1}
                      </td>
                      <td className="py-3.5 px-4 align-top">
                        <p className="font-semibold text-slate-900 dark:text-white">
                          {entry.task.title}
                        </p>
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                          <span className="inline-flex items-center gap-1">
                            <BookOpen className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                            {entry.task.subjectName}
                          </span>
                          {entry.task.deliveryMode === 'online' && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 font-semibold">
                              <MonitorPlay className="w-3 h-3" />
                              Kelas Online
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-slate-600 dark:text-slate-300 whitespace-nowrap align-top">
                        {formatDateId(entry.task.dueAt)}
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap align-top">
                        {entry.submission ? (
                          <div>
                            <p className="text-slate-800 dark:text-slate-100 font-medium">
                              {formatDateTimeId(entry.submission.submittedAt)}
                            </p>
                            {entry.submission.isLate && (
                              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700 dark:text-amber-400">
                                <Clock className="w-3 h-3" />
                                Terlambat
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-400 italic">Belum dikumpulkan</span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-center align-top">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-lg border text-xs font-bold whitespace-nowrap ${TASK_STATUS_BADGE[entry.status]}`}
                        >
                          {entry.status}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-center align-top tabular-nums">
                        {entry.status === 'Sudah Dinilai' && entry.submission ? (
                          <span className="font-display font-extrabold text-emerald-700 dark:text-emerald-400">
                            {entry.submission.score}
                            <span className="text-[11px] font-normal text-slate-400">
                              /{entry.task.maxScore}
                            </span>
                          </span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-slate-600 dark:text-slate-300 align-top max-w-xs">
                        {entry.submission?.feedback ? (
                          <p className="text-xs leading-relaxed">{entry.submission.feedback}</p>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* SECTION C: CATATAN PROGRES AKTIVITAS BULANAN GURU (OFFLINE-FIRST INDEXEDDB) */}
      {(activeTab === 'all' || activeTab === 'progress') && (
        <section className="rounded-2xl border border-emerald-950/10 dark:border-white/10 bg-white dark:bg-slate-900 shadow-sm overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div>
              <h3 className="font-display font-bold text-base text-slate-900 dark:text-white flex flex-wrap items-center gap-2">
                <Database className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                <span>
                  Catatan Progres Aktivitas Bulanan — {formatMonthLabel(selectedMonth)}
                </span>
                <span className="px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-600/20 text-[10px] font-bold text-emerald-800 dark:text-emerald-300">
                  Offline-Ready IndexedDB
                </span>
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {isStudent
                  ? 'Catatan perkembangan belajar dan tindak lanjut dari guru/tutor pada bulan terpilih.'
                  : 'Catat perkembangan belajar warga belajar kapan saja — tersimpan di IndexedDB lokal meski internet terputus dan tersinkron otomatis saat online.'}
              </p>
            </div>

            {!isStudent && (
              <div className="no-print flex flex-wrap items-center gap-2">
                <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-700 bg-[#FAFAF7] dark:bg-slate-800 p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setShowAllStudentsProgress(false)}
                    className={`px-2.5 py-1.5 rounded-lg font-semibold transition-colors ${
                      !showAllStudentsProgress
                        ? 'bg-emerald-700 text-white'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    Siswa Ini ({monthlyStudentProgressLogs.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowAllStudentsProgress(true)}
                    className={`px-2.5 py-1.5 rounded-lg font-semibold transition-colors ${
                      showAllStudentsProgress
                        ? 'bg-emerald-700 text-white'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    Semua Siswa ({monthlyAllStudentsProgressLogs.length})
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    if (showProgressForm && editingLogId) {
                      resetProgressForm();
                    } else {
                      setShowProgressForm((prev) => !prev);
                    }
                  }}
                  className="min-h-[38px] px-3.5 rounded-xl bg-gradient-to-r from-emerald-700 to-amber-600 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm hover:brightness-105 whitespace-nowrap"
                >
                  <Plus className="w-4 h-4" />
                  <span>{showProgressForm ? 'Tutup Form' : 'Catat Progres Baru'}</span>
                </button>
              </div>
            )}
          </div>

          {/* Form Pencatatan Progres Guru (Bekerja Online maupun Offline) */}
          {!isStudent && showProgressForm && (
            <form
              onSubmit={(e) => void handleSubmitProgressLog(e)}
              className="no-print p-5 border-b border-slate-100 dark:border-slate-800 bg-[#FAFAF7]/80 dark:bg-slate-800/35 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-extrabold text-slate-900 dark:text-white">
                    {editingLogId
                      ? 'Sunting Catatan Progres Bulanan'
                      : `Catat Progres: ${activeStudent.fullName} (${formatMonthLabel(selectedMonth)})`}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {isOnline
                      ? 'Akan disimpan langsung ke Cloud dan dicadangkan di IndexedDB perangkat.'
                      : 'Internet sedang terputus — catatan akan disimpan aman di IndexedDB perangkat dan disinkronkan otomatis nanti.'}
                  </p>
                </div>
                {editingLogId && (
                  <button
                    type="button"
                    onClick={resetProgressForm}
                    className="text-xs font-semibold text-rose-600 hover:underline inline-flex items-center gap-1"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>Batal Edit</span>
                  </button>
                )}
              </div>

              {/* Kategori Progres */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
                {PROGRESS_CATEGORY_CONFIG.map((cat) => {
                  const selected = progressCategory === cat.id;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setProgressCategory(cat.id)}
                      className={`min-h-[42px] px-3 py-2 rounded-xl border text-xs font-bold text-left transition-all ${
                        selected
                          ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-900 dark:text-emerald-200 ring-2 ring-emerald-500/20'
                          : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:border-emerald-400'
                      }`}
                    >
                      {cat.label}
                    </button>
                  );
                })}
              </div>

              {/* Mata Pelajaran & Persentase Capaian */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Mata Pelajaran / Bidang
                  </label>
                  <select
                    value={progressSubjectName}
                    onChange={(e) => setProgressSubjectName(e.target.value)}
                    className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-white"
                  >
                    {progressSubjectOptions.map((subj) => (
                      <option key={subj} value={subj}>
                        {subj}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Persentase Capaian Progres Bulan Ini
                    </label>
                    <span className="px-2 py-0.5 rounded-md bg-emerald-700 text-white font-mono text-xs font-extrabold tabular-nums">
                      {progressPercent}%
                    </span>
                  </div>
                  <div className="flex items-center gap-3 min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900">
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={5}
                      value={progressPercent}
                      onChange={(e) => setProgressPercent(Number(e.target.value))}
                      className="flex-1 accent-emerald-700 cursor-pointer"
                    />
                    <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 w-16 text-right">
                      {progressPercent >= 85
                        ? 'Tuntas'
                        : progressPercent >= 70
                          ? 'Baik'
                          : 'Bimbingan'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Catatan Progres & Rencana Tindak Lanjut */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Catatan Progres &amp; Observasi Guru <span className="text-rose-500">*</span>
                  </label>
                  <textarea
                    rows={3}
                    required
                    value={progressNote}
                    onChange={(e) => setProgressNote(e.target.value)}
                    placeholder="Contoh: Warga belajar menunjukkan peningkatan pemahaman materi modul 3 dan aktif berdiskusi di kelas tatap muka..."
                    className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-white"
                  />
                </div>
                <div className="flex flex-col justify-between gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Rencana Tindak Lanjut (Opsional)
                    </label>
                    <textarea
                      rows={2}
                      value={progressFollowUp}
                      onChange={(e) => setProgressFollowUp(e.target.value)}
                      placeholder="Contoh: Berikan latihan pengayaan soal HOTS pada pertemuan pekan depan."
                      className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-white"
                    />
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="submit"
                      disabled={savingProgress}
                      className={`min-h-[42px] px-4 rounded-xl text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 shadow-sm disabled:opacity-60 transition-all ${
                        isOnline
                          ? 'bg-gradient-to-r from-emerald-700 to-teal-600 hover:brightness-105'
                          : 'bg-gradient-to-r from-amber-600 to-amber-500 hover:brightness-105'
                      }`}
                    >
                      {savingProgress ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : isOnline ? (
                        <Save className="w-4 h-4" />
                      ) : (
                        <Database className="w-4 h-4" />
                      )}
                      <span>
                        {savingProgress
                          ? 'Menyimpan...'
                          : !isOnline
                            ? editingLogId
                              ? 'Perbarui di IndexedDB Lokal (Offline)'
                              : 'Simpan ke IndexedDB Lokal (Offline)'
                            : editingLogId
                              ? 'Simpan Perubahan Progres'
                              : 'Simpan Catatan Progres'}
                      </span>
                    </button>
                  </div>
                </div>
              </div>
            </form>
          )}

          {/* Daftar Catatan Progres Bulanan */}
          <div className="p-5">
            {displayedProgressLogs.length === 0 ? (
              <div className="py-8 text-center">
                <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                  Belum ada catatan progres guru pada {formatMonthLabel(selectedMonth)}
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  {isStudent
                    ? 'Catatan perkembangan dari guru/tutor akan tampil di sini setelah ditambahkan.'
                    : 'Gunakan formulir di atas untuk mencatat progres belajar — tetap berfungsi penuh meskipun sedang offline.'}
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {displayedProgressLogs.map((log) => {
                  const catMeta = PROGRESS_CATEGORY_MAP[log.category] || PROGRESS_CATEGORY_MAP['Progres Akademik'];
                  const isPendingLocal = log.localSyncState === 'pending';
                  return (
                    <article
                      key={log.id}
                      className={`rounded-2xl border p-4 space-y-3 transition-colors ${
                        isPendingLocal
                          ? 'border-amber-400/50 bg-amber-50/35 dark:bg-amber-950/20'
                          : 'border-slate-200/80 dark:border-slate-800 bg-[#FAFAF7]/60 dark:bg-slate-800/40'
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`inline-flex items-center px-2.5 py-0.5 rounded-lg border text-[11px] font-bold ${catMeta.badgeClass}`}
                          >
                            {catMeta.label}
                          </span>
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                            <BookOpen className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                            <span>{log.subjectName}</span>
                          </span>
                        </div>

                        {isPendingLocal ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-100 dark:bg-amber-950/60 border border-amber-400/50 text-amber-900 dark:text-amber-300 text-[10px] font-extrabold">
                            <CloudOff className="w-3 h-3" />
                            <span>Tersimpan Lokal (IndexedDB)</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-500/30 text-emerald-800 dark:text-emerald-300 text-[10px] font-bold">
                            <Cloud className="w-3 h-3" />
                            <span>Tersinkron Cloud</span>
                          </span>
                        )}
                      </div>

                      {!isStudent && showAllStudentsProgress && (
                        <p className="text-xs font-bold text-emerald-800 dark:text-emerald-300">
                          {log.studentName} · NIS {log.studentNis} ({log.paket})
                        </p>
                      )}

                      {/* Progress Bar */}
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-slate-500 dark:text-slate-400 font-medium">
                            Capaian Progres
                          </span>
                          <span className="font-mono font-extrabold text-emerald-700 dark:text-emerald-400 tabular-nums">
                            {log.progressPercent}%
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-slate-200/80 dark:bg-slate-700 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-emerald-600 to-amber-500 transition-all duration-300"
                            style={{ width: `${Math.min(100, Math.max(0, log.progressPercent))}%` }}
                          />
                        </div>
                      </div>

                      <p className="text-xs sm:text-sm text-slate-800 dark:text-slate-100 leading-relaxed whitespace-pre-line">
                        {log.summaryNote}
                      </p>

                      {log.followUpPlan && (
                        <div className="rounded-xl bg-white dark:bg-slate-900/70 border border-slate-200/70 dark:border-slate-700/70 px-3 py-2 text-xs text-slate-600 dark:text-slate-300">
                          <span className="font-bold text-slate-800 dark:text-slate-100">
                            Tindak Lanjut:{' '}
                          </span>
                          {log.followUpPlan}
                        </div>
                      )}

                      <div className="pt-2 border-t border-slate-200/60 dark:border-slate-700/60 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                        <span>
                          Oleh <strong className="text-slate-700 dark:text-slate-200">{log.teacherName}</strong>{' '}
                          · {formatDateTimeId(log.updatedAt || log.createdAt)}
                        </span>

                        {!isStudent && (
                          <div className="no-print flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleEditProgressLog(log)}
                              className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-emerald-500 hover:text-emerald-700 font-semibold inline-flex items-center gap-1"
                            >
                              <Edit3 className="w-3 h-3" />
                              <span>Edit</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteLogTarget(log)}
                              className="px-2 py-1 rounded-lg border border-rose-200 dark:border-rose-900/50 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 inline-flex items-center gap-1 font-semibold"
                            >
                              <Trash2 className="w-3 h-3" />
                              <span>Hapus</span>
                            </button>
                          </div>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      )}

      <ConfirmDialog
        open={Boolean(deleteLogTarget)}
        title="Hapus Catatan Progres Bulanan?"
        description={
          deleteLogTarget
            ? `Catatan progres untuk ${deleteLogTarget.studentName} (${deleteLogTarget.subjectName}) akan dihapus${!isOnline ? ' dari penyimpanan lokal IndexedDB dan disinkronkan saat koneksi kembali aktif' : ''}.`
            : ''
        }
        onCancel={() => setDeleteLogTarget(null)}
        onConfirm={() => void handleConfirmDeleteProgressLog()}
      />
    </div>
  );
};
