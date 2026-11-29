import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Check,
  CheckCheck,
  FileCheck2,
  Headphones,
  MessageCircle,
  MessageSquarePlus,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useData } from '../../context/DataContext';
import { useToast } from '../../context/ToastContext';
import { ROLE_LABELS } from '../../config/navigation';
import { DirectMessage, DirectMessageTopic, PaketType, UserRole } from '../../types/siakad';
import {
  buildSupportWhatsAppUrl,
  SUPPORT_WHATSAPP_DISPLAY,
} from '../../utils/supportWhatsApp';
import { playMessageSent, playTabClick } from '../../utils/soundEffects';
import { InitialAvatar } from '../ui/InitialAvatar';

interface ChatContact {
  key: string;
  threadId: string;
  partnerUid: string;
  partnerName: string;
  partnerRole: UserRole;
  studentId: string;
  teacherId: string;
  className: string;
  paket: PaketType;
  subtitle: string;
  avatarUrl?: string;
  participantUids: string[];
}

const TOPICS: Array<{ id: DirectMessageTopic; label: string; badgeClass: string }> = [
  {
    id: 'Materi Pembelajaran',
    label: 'Materi Belajar',
    badgeClass: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300',
  },
  {
    id: 'Ujian Berlangsung',
    label: 'Tanya Ujian',
    badgeClass: 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300',
  },
  {
    id: 'Tugas',
    label: 'Tugas / LKPD',
    badgeClass: 'bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300',
  },
  {
    id: 'Umum',
    label: 'Umum',
    badgeClass: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
  },
];

const QUICK_PROMPTS_MURID: Array<{ topic: DirectMessageTopic; text: string }> = [
  {
    topic: 'Materi Pembelajaran',
    text: 'Assalamualaikum Pak/Bu, saya izin bertanya terkait materi pembelajaran hari ini.',
  },
  {
    topic: 'Ujian Berlangsung',
    text: 'Pak/Bu, saya sedang mengerjakan ujian online dan ingin menanyakan kejelasan salah satu soal.',
  },
  {
    topic: 'Tugas',
    text: 'Pak/Bu, mohon arahan untuk pengumpulan tugas terbaru di kelas saya.',
  },
];

const QUICK_PROMPTS_GURU: Array<{ topic: DirectMessageTopic; text: string }> = [
  {
    topic: 'Materi Pembelajaran',
    text: 'Halo, silakan pelajari modul terbaru ya. Jika ada bagian yang belum dipahami langsung tanyakan di sini.',
  },
  {
    topic: 'Ujian Berlangsung',
    text: 'Semangat mengerjakan ujian online! Baca setiap soal dengan teliti dan pastikan menekan tombol Kumpulkan sebelum waktu habis.',
  },
  {
    topic: 'Tugas',
    text: 'Jangan lupa memeriksa batas waktu pengumpulan tugas pada menu Tugas ya.',
  },
];

function sanitizeThreadSegment(raw: string): string {
  const cleaned = String(raw || '')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 48);
  return cleaned || 'umum';
}

function buildThreadId(teacherKey: string, studentKey: string): string {
  return `dm_${sanitizeThreadSegment(teacherKey)}__${sanitizeThreadSegment(studentKey)}`.slice(0, 128);
}

function formatMessageTime(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

function formatThreadTimestamp(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const now = new Date();
    const isSameDay =
      d.getDate() === now.getDate() &&
      d.getMonth() === now.getMonth() &&
      d.getFullYear() === now.getFullYear();
    if (isSameDay) {
      return d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
    }
    return d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short' });
  } catch {
    return '';
  }
}

export const ChatGuruSiswaView: React.FC = () => {
  const { profile, effectiveRole, firebaseUser, institutionConfig } = useAuth();
  const {
    schoolSettings,
    students,
    teachers,
    assignments,
    exams,
    accounts,
    directMessages,
    sendDirectMessage,
    markThreadMessagesRead,
    deleteDirectMessage,
  } = useData();
  const { showToast } = useToast();

  const myUid = firebaseUser?.uid || profile?.uid || 'demo_user';
  const isMurid = effectiveRole === 'murid';
  const isStaff = effectiveRole === 'admin' || effectiveRole === 'kepala_pkbm';
  const activeSchoolName = schoolSettings.schoolName || institutionConfig.name;

  const currentStudent = useMemo(
    () =>
      isMurid
        ? students.find(
            (s) =>
              s.id === profile?.linkedEntityId ||
              s.ownerUid === myUid ||
              (profile?.nis && s.nis === profile.nis)
          ) || null
        : null,
    [isMurid, myUid, profile?.linkedEntityId, profile?.nis, students]
  );

  const currentTeacher = useMemo(
    () =>
      effectiveRole === 'guru'
        ? teachers.find(
            (t) =>
              t.id === profile?.linkedEntityId ||
              t.ownerUid === myUid ||
              (profile?.nip && t.nip === profile.nip)
          ) || null
        : null,
    [effectiveRole, myUid, profile?.linkedEntityId, profile?.nip, teachers]
  );

  // Map UID -> avatarUrl if available (for admin accounts view or own profile)
  const avatarByUid = useMemo(() => {
    const map = new Map<string, string>();
    if (profile?.uid && profile.avatarUrl) map.set(profile.uid, profile.avatarUrl);
    accounts.forEach((acc) => {
      if (acc.avatarUrl) map.set(acc.uid, acc.avatarUrl);
    });
    return map;
  }, [accounts, profile?.avatarUrl, profile?.uid]);

  // Build contact directory based on role
  const contacts = useMemo<ChatContact[]>(() => {
    const list: ChatContact[] = [];
    const seenThread = new Set<string>();

    if (isMurid) {
      const studentId = currentStudent?.id || profile?.linkedEntityId || myUid;
      const studentClassName = currentStudent?.className || profile?.classLabel || 'Umum';
      const studentPaket: PaketType = currentStudent?.paket || 'Paket C';

      // Prioritize teachers assigned to this student's class/paket
      const classAssignments = assignments.filter(
        (a) =>
          (currentStudent?.classId && a.classId === currentStudent.classId) ||
          (currentStudent?.paket && a.paket === currentStudent.paket)
      );

      const teacherMapelMap = new Map<string, { subjects: Set<string>; uids: Set<string> }>();
      classAssignments.forEach((a) => {
        const entry = teacherMapelMap.get(a.teacherId) || {
          subjects: new Set<string>(),
          uids: new Set<string>(),
        };
        entry.subjects.add(a.subjectName);
        if (a.teacherUid) entry.uids.add(a.teacherUid);
        teacherMapelMap.set(a.teacherId, entry);
      });

      const sortedTeachers = [...teachers]
        .filter((t) => t.status === 'Aktif')
        .sort((a, b) => {
          const aMatch = teacherMapelMap.has(a.id) ? 0 : 1;
          const bMatch = teacherMapelMap.has(b.id) ? 0 : 1;
          if (aMatch !== bMatch) return aMatch - bMatch;
          return a.fullName.localeCompare(b.fullName);
        });

      sortedTeachers.forEach((t) => {
        const extra = teacherMapelMap.get(t.id);
        const teacherUid =
          t.ownerUid && t.ownerUid.trim()
            ? t.ownerUid
            : Array.from(extra?.uids || [])[0] || `teacher_${t.id}`;
        const threadId = buildThreadId(t.id, studentId);
        if (seenThread.has(threadId)) return;
        seenThread.add(threadId);

        const participantUids = Array.from(
          new Set(
            [myUid, teacherUid, ...(extra ? Array.from(extra.uids) : [])].filter(
              (u) => typeof u === 'string' && u.trim().length > 0
            )
          )
        );
        const subjectList = extra ? Array.from(extra.subjects).slice(0, 2).join(', ') : '';
        list.push({
          key: `teacher_${t.id}`,
          threadId,
          partnerUid: teacherUid,
          partnerName: t.fullName,
          partnerRole: 'guru',
          studentId,
          teacherId: t.id,
          className: studentClassName,
          paket: studentPaket,
          subtitle: subjectList
            ? `Guru ${subjectList}`
            : `Tutor · ${t.specialization || 'Pendidikan Kesetaraan'}`,
          avatarUrl: avatarByUid.get(teacherUid),
          participantUids,
        });
      });

      // Always include Admin / Operator PKBM contact so student can ask school admin anytime
      const staffThreadId = buildThreadId('staff_pkbm', studentId);
      if (!seenThread.has(staffThreadId)) {
        seenThread.add(staffThreadId);
        list.push({
          key: 'staff_pkbm',
          threadId: staffThreadId,
          partnerUid: 'staff_admin',
          partnerName: `Admin & Operator ${activeSchoolName}`,
          partnerRole: 'admin',
          studentId,
          teacherId: 'staff_pkbm',
          className: studentClassName,
          paket: studentPaket,
          subtitle: 'Layanan Administrasi & Bantuan Akademik',
          participantUids: Array.from(new Set([myUid, 'staff_admin'])),
        });
      }
    } else {
      // Guru, Kepala PKBM, Admin -> can chat with students (and staff sees all threads too)
      const teacherEntityId = isStaff ? 'staff_pkbm' : currentTeacher?.id || myUid;

      // Classes taught by this teacher
      const taughtClassIds = new Set(
        assignments
          .filter(
            (a) =>
              a.teacherUid === myUid ||
              (currentTeacher && a.teacherId === currentTeacher.id)
          )
          .map((a) => a.classId)
      );

      const sortedStudents = [...students]
        .filter((s) => s.status === 'Aktif')
        .sort((a, b) => {
          const aTaught = taughtClassIds.has(a.classId) ? 0 : 1;
          const bTaught = taughtClassIds.has(b.classId) ? 0 : 1;
          if (aTaught !== bTaught) return aTaught - bTaught;
          return a.fullName.localeCompare(b.fullName);
        });

      sortedStudents.forEach((s) => {
        const studentUid = s.ownerUid && s.ownerUid.trim() ? s.ownerUid : `student_${s.id}`;
        const threadId = buildThreadId(teacherEntityId, s.id);
        if (seenThread.has(threadId)) return;
        seenThread.add(threadId);

        const participantUids = Array.from(
          new Set(
            [myUid, studentUid, ...(isStaff ? ['staff_admin'] : [])].filter(
              (u) => typeof u === 'string' && u.trim().length > 0
            )
          )
        );
        list.push({
          key: `student_${s.id}`,
          threadId,
          partnerUid: studentUid,
          partnerName: s.fullName,
          partnerRole: 'murid',
          studentId: s.id,
          teacherId: teacherEntityId,
          className: s.className,
          paket: s.paket,
          subtitle: `${s.paket} · ${s.className} · NIS ${s.nis}`,
          avatarUrl: avatarByUid.get(studentUid),
          participantUids,
        });
      });
    }

    // Also include any existing message threads whose contact isn't in the generated list yet
    directMessages.forEach((msg) => {
      if (seenThread.has(msg.threadId)) return;
      seenThread.add(msg.threadId);

      const isMine = msg.senderUid === myUid;
      const partnerUid = isMine ? msg.recipientUid : msg.senderUid;
      const partnerName = isMine ? msg.recipientName : msg.senderName;
      const partnerRole = isMine ? msg.recipientRole : msg.senderRole;

      list.unshift({
        key: `thread_${msg.threadId}`,
        threadId: msg.threadId,
        partnerUid,
        partnerName,
        partnerRole,
        studentId: msg.studentId,
        teacherId: msg.teacherId,
        className: msg.className || 'Umum',
        paket: msg.paket || 'Paket C',
        subtitle: `${ROLE_LABELS[partnerRole]}${msg.className ? ` · ${msg.className}` : ''}`,
        avatarUrl: avatarByUid.get(partnerUid),
        participantUids: Array.from(new Set([...msg.participantUids, myUid])),
      });
    });

    return list;
  }, [
    activeSchoolName,
    assignments,
    avatarByUid,
    currentStudent,
    currentTeacher,
    directMessages,
    isMurid,
    isStaff,
    myUid,
    profile?.classLabel,
    profile?.linkedEntityId,
    students,
    teachers,
  ]);

  // Group messages by threadId sorted chronologically
  const messagesByThread = useMemo(() => {
    const map = new Map<string, DirectMessage[]>();
    const sorted = [...directMessages].sort(
      (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
    );
    sorted.forEach((msg) => {
      const arr = map.get(msg.threadId) || [];
      arr.push(msg);
      map.set(msg.threadId, arr);
    });
    return map;
  }, [directMessages]);

  // Build ordered thread cards (active conversations first by latest message time)
  const threadSummaries = useMemo(() => {
    return contacts
      .map((contact) => {
        const msgs = messagesByThread.get(contact.threadId) || [];
        const lastMsg = msgs.length > 0 ? msgs[msgs.length - 1] : null;
        const unreadCount = msgs.filter(
          (m) => !m.isRead && m.senderUid !== myUid
        ).length;
        return {
          contact,
          messages: msgs,
          lastMsg,
          unreadCount,
          lastTime: lastMsg ? new Date(lastMsg.createdAt).getTime() : 0,
        };
      })
      .sort((a, b) => {
        if (b.unreadCount !== a.unreadCount) return b.unreadCount - a.unreadCount;
        if (b.lastTime !== a.lastTime) return b.lastTime - a.lastTime;
        return 0;
      });
  }, [contacts, messagesByThread, myUid]);

  const [selectedThreadId, setSelectedThreadId] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState('');
  const [listFilter, setListFilter] = useState<'all' | 'active' | 'unread'>('all');
  const [topic, setTopic] = useState<DirectMessageTopic>('Materi Pembelajaran');
  const [contextTitle, setContextTitle] = useState('');
  const [draftText, setDraftText] = useState('');
  const [sending, setSending] = useState(false);
  const [mobileShowThread, setMobileShowThread] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement>(null);

  // Auto-select first conversation on desktop when none selected
  useEffect(() => {
    if (!selectedThreadId && threadSummaries.length > 0) {
      setSelectedThreadId(threadSummaries[0].contact.threadId);
    }
  }, [selectedThreadId, threadSummaries]);

  const activeThread = useMemo(
    () => threadSummaries.find((t) => t.contact.threadId === selectedThreadId) || null,
    [selectedThreadId, threadSummaries]
  );

  // Mark incoming messages as read when opening a thread
  useEffect(() => {
    if (!activeThread || activeThread.unreadCount === 0) return;
    markThreadMessagesRead(activeThread.contact.threadId).catch(() => {});
  }, [activeThread?.contact.threadId, activeThread?.unreadCount, markThreadMessagesRead]);

  // Auto-scroll to bottom on new message
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeThread?.messages.length, selectedThreadId]);

  const filteredThreads = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return threadSummaries.filter((item) => {
      if (listFilter === 'active' && !item.lastMsg) return false;
      if (listFilter === 'unread' && item.unreadCount === 0) return false;
      if (!q) return true;
      return (
        item.contact.partnerName.toLowerCase().includes(q) ||
        item.contact.subtitle.toLowerCase().includes(q) ||
        item.contact.className.toLowerCase().includes(q) ||
        (item.lastMsg?.message.toLowerCase().includes(q) ?? false)
      );
    });
  }, [listFilter, searchQuery, threadSummaries]);

  // Ongoing online exams that student/teacher can tag in the message context
  const examOptions = useMemo(() => {
    return exams
      .filter((ex) => ex.isOnlinePublished)
      .slice(0, 12)
      .map((ex) => `${ex.examType} · ${ex.mapel} (${ex.title})`);
  }, [exams]);

  const totalUnread = useMemo(
    () => threadSummaries.reduce((sum, t) => sum + t.unreadCount, 0),
    [threadSummaries]
  );

  const supportWaUrl = useMemo(
    () =>
      buildSupportWhatsAppUrl({
        institutionName: activeSchoolName,
        userName: profile?.name,
        roleLabel: ROLE_LABELS[effectiveRole],
        context: 'Pesan Instan Guru & Siswa',
      }),
    [activeSchoolName, effectiveRole, profile?.name]
  );

  const handleSend = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!activeThread) return;
    const text = draftText.trim();
    if (!text || sending) return;

    setSending(true);
    try {
      await sendDirectMessage({
        threadId: activeThread.contact.threadId,
        recipientUid: activeThread.contact.partnerUid,
        recipientName: activeThread.contact.partnerName,
        recipientRole: activeThread.contact.partnerRole,
        participantUids: activeThread.contact.participantUids,
        studentId: activeThread.contact.studentId,
        teacherId: activeThread.contact.teacherId,
        className: activeThread.contact.className,
        paket: activeThread.contact.paket,
        topic,
        contextTitle: contextTitle.trim(),
        message: text,
      });
      playMessageSent();
      setDraftText('');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Gagal mengirim pesan. Coba lagi.',
        'error'
      );
    } finally {
      setSending(false);
    }
  };

  const handleDeleteMsg = async (msgId: string) => {
    try {
      await deleteDirectMessage(msgId);
      showToast('Pesan dihapus', 'info');
    } catch {
      showToast('Gagal menghapus pesan', 'error');
    }
  };

  const quickPrompts = isMurid ? QUICK_PROMPTS_MURID : QUICK_PROMPTS_GURU;

  return (
    <div className="space-y-4">
      {/* Top Banner + Direct WhatsApp Support Strip */}
      <section className="rounded-2xl bg-gradient-to-r from-emerald-800 via-emerald-700 to-amber-600 p-5 sm:p-6 text-white shadow-lg flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="text-xs font-bold uppercase tracking-wider text-amber-200 flex items-center gap-1.5">
            <MessageCircle className="w-4 h-4 shrink-0" />
            <span>Komunikasi Real-Time · {activeSchoolName}</span>
          </p>
          <h2 className="mt-1 font-display font-extrabold text-xl sm:text-2xl tracking-tight">
            {isMurid ? 'Chat Langsung dengan Guru & Admin' : 'Pesan Instan Guru & Warga Belajar'}
          </h2>
          <p className="mt-1 text-xs sm:text-sm text-emerald-50/90 max-w-2xl">
            Diskusikan materi pembelajaran, tugas, atau ajukan pertanyaan cepat seputar ujian online
            yang sedang berlangsung secara langsung.
          </p>
        </div>

        <a
          href={supportWaUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="min-h-[46px] px-4 py-2.5 rounded-xl bg-white text-emerald-900 hover:bg-amber-50 font-bold text-xs sm:text-sm shadow-md inline-flex items-center gap-2.5 shrink-0 transition-all active:scale-[0.98]"
        >
          <span className="w-8 h-8 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0">
            <Headphones className="w-4 h-4" />
          </span>
          <span className="text-left leading-tight">
            <span className="block text-[10px] font-semibold uppercase tracking-wide text-emerald-700">
              Ada Gangguan? Hubungi Langsung
            </span>
            <span className="block font-extrabold text-slate-900">
              WhatsApp {SUPPORT_WHATSAPP_DISPLAY}
            </span>
          </span>
        </a>
      </section>

      {/* Main 2-Pane Messaging Container */}
      <div className="rounded-2xl border border-emerald-950/10 dark:border-white/10 bg-white dark:bg-slate-900 shadow-sm overflow-hidden grid grid-cols-1 lg:grid-cols-12 min-h-[600px] lg:h-[680px]">
        {/* Left Sidebar: Conversation / Contact List */}
        <aside
          className={`lg:col-span-4 xl:col-span-4 border-b lg:border-b-0 lg:border-r border-slate-200/80 dark:border-slate-800 flex flex-col min-h-0 ${
            mobileShowThread ? 'hidden lg:flex' : 'flex'
          }`}
        >
          <div className="p-3.5 border-b border-slate-100 dark:border-slate-800 space-y-3 shrink-0">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <h3 className="font-display font-bold text-sm text-slate-900 dark:text-white">
                  {isMurid ? 'Daftar Guru & Admin' : 'Daftar Warga Belajar'}
                </h3>
              </div>
              {totalUnread > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-amber-500 text-slate-950 text-[11px] font-extrabold tabular-nums">
                  {totalUnread} belum dibaca
                </span>
              )}
            </div>

            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={isMurid ? 'Cari nama guru / mapel...' : 'Cari nama murid / kelas...'}
                className="w-full h-10 pl-9 pr-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#FAFAF7] dark:bg-slate-800 text-xs sm:text-sm text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <div
              role="tablist"
              aria-label="Filter percakapan"
              className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/80"
            >
              {(
                [
                  { id: 'all', label: `Semua (${contacts.length})` },
                  { id: 'active', label: 'Aktif' },
                  { id: 'unread', label: `Baru${totalUnread > 0 ? ` (${totalUnread})` : ''}` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={listFilter === tab.id}
                  data-sound="tab"
                  onClick={() => {
                    playTabClick();
                    setListFilter(tab.id);
                  }}
                  className={`h-8 rounded-lg text-[11px] font-bold transition-all ${
                    listFilter === tab.id
                      ? 'bg-white dark:bg-slate-900 text-emerald-800 dark:text-emerald-300 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/80">
            {filteredThreads.length === 0 ? (
              <div className="p-8 text-center space-y-2">
                <MessageSquarePlus className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" />
                <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  Tidak ada kontak atau percakapan yang cocok.
                </p>
              </div>
            ) : (
              filteredThreads.map(({ contact, lastMsg, unreadCount }) => {
                const isSelected = contact.threadId === selectedThreadId;
                return (
                  <button
                    key={contact.key}
                    type="button"
                    data-sound="tab"
                    onClick={() => {
                      playTabClick();
                      setSelectedThreadId(contact.threadId);
                      setMobileShowThread(true);
                    }}
                    className={`w-full text-left p-3.5 flex items-start gap-3 transition-colors ${
                      isSelected
                        ? 'bg-emerald-50/90 dark:bg-emerald-950/40 border-l-4 border-emerald-600'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/50 border-l-4 border-transparent'
                    }`}
                  >
                    <InitialAvatar
                      name={contact.partnerName}
                      src={contact.avatarUrl}
                      size="md"
                      className="shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
                          {contact.partnerName}
                        </p>
                        {lastMsg && (
                          <span className="text-[10px] font-medium text-slate-400 shrink-0 tabular-nums">
                            {formatThreadTimestamp(lastMsg.createdAt)}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400 truncate">
                        {contact.subtitle}
                      </p>
                      <div className="mt-1 flex items-center justify-between gap-2">
                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                          {lastMsg
                            ? `${lastMsg.senderUid === myUid ? 'Anda: ' : ''}${lastMsg.message}`
                            : 'Klik untuk mulai percakapan...'}
                        </p>
                        {unreadCount > 0 && (
                          <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-amber-500 text-slate-950 text-[10px] font-extrabold flex items-center justify-center shrink-0 tabular-nums">
                            {unreadCount}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* Right Pane: Active Conversation */}
        <section
          className={`lg:col-span-8 xl:col-span-8 flex flex-col min-h-0 bg-[#FAFAF7]/70 dark:bg-slate-950/40 ${
            mobileShowThread ? 'flex' : 'hidden lg:flex'
          }`}
        >
          {activeThread ? (
            <>
              {/* Thread Header */}
              <div className="px-4 py-3.5 bg-white dark:bg-slate-900 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
                <div className="flex items-center gap-3 min-w-0">
                  <button
                    type="button"
                    onClick={() => setMobileShowThread(false)}
                    aria-label="Kembali ke daftar kontak"
                    className="lg:hidden min-h-[40px] min-w-[40px] rounded-xl border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-600 dark:text-slate-300"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                  <InitialAvatar
                    name={activeThread.contact.partnerName}
                    src={activeThread.contact.avatarUrl}
                    size="md"
                    className="shrink-0"
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h3 className="font-display font-bold text-sm sm:text-base text-slate-900 dark:text-white truncate">
                        {activeThread.contact.partnerName}
                      </h3>
                      <span className="px-2 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 text-[10px] font-bold shrink-0">
                        {ROLE_LABELS[activeThread.contact.partnerRole]}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      {activeThread.contact.subtitle}
                    </p>
                  </div>
                </div>

                <div className="hidden sm:flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 px-2.5 py-1.5 rounded-lg border border-emerald-200/70 dark:border-emerald-800/60 shrink-0">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Sinkron Real-Time</span>
                </div>
              </div>

              {/* Messages Feed */}
              <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3">
                {activeThread.messages.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-center max-w-md mx-auto py-8 space-y-4">
                    <div className="w-14 h-14 rounded-2xl bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 flex items-center justify-center">
                      <MessageCircle className="w-7 h-7" />
                    </div>
                    <div>
                      <p className="font-display font-bold text-base text-slate-900 dark:text-white">
                        Mulai Percakapan dengan {activeThread.contact.partnerName}
                      </p>
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                        Kirim pertanyaan seputar materi pelajaran, tugas, atau kendala soal saat
                        ujian online sedang berlangsung.
                      </p>
                    </div>

                    <div className="w-full space-y-2 pt-1">
                      <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                        Pesan Cepat
                      </p>
                      {quickPrompts.map((qp, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => {
                            setTopic(qp.topic);
                            setDraftText(qp.text);
                          }}
                          className="w-full text-left px-3.5 py-2.5 rounded-xl border border-emerald-200/80 dark:border-emerald-800/60 bg-white dark:bg-slate-900 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-xs text-slate-700 dark:text-slate-200 transition-colors flex items-start gap-2"
                        >
                          <Sparkles className="w-3.5 h-3.5 text-amber-500 shrink-0 mt-0.5" />
                          <span>{qp.text}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  activeThread.messages.map((msg) => {
                    const isMine = msg.senderUid === myUid;
                    const topicMeta = TOPICS.find((t) => t.id === msg.topic) || TOPICS[3];

                    return (
                      <div
                        key={msg.id}
                        className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                      >
                        <div
                          className={`group relative max-w-[85%] sm:max-w-[75%] rounded-2xl px-4 py-3 shadow-xs ${
                            isMine
                              ? 'bg-gradient-to-br from-emerald-700 to-emerald-600 text-white rounded-br-md'
                              : 'bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-slate-900 dark:text-slate-100 rounded-bl-md'
                          }`}
                        >
                          {/* Sender & Topic Header */}
                          <div className="flex flex-wrap items-center gap-1.5 mb-1.5">
                            {!isMine && (
                              <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                                {msg.senderName}
                              </span>
                            )}
                            <span
                              className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                                isMine
                                  ? 'bg-white/20 text-white'
                                  : topicMeta.badgeClass
                              }`}
                            >
                              {topicMeta.label}
                            </span>
                            {msg.contextTitle && (
                              <span
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold max-w-[220px] truncate ${
                                  isMine
                                    ? 'bg-black/15 text-amber-100'
                                    : 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300'
                                }`}
                              >
                                {msg.topic === 'Ujian Berlangsung' ? (
                                  <FileCheck2 className="w-3 h-3 shrink-0" />
                                ) : (
                                  <BookOpen className="w-3 h-3 shrink-0" />
                                )}
                                <span className="truncate">{msg.contextTitle}</span>
                              </span>
                            )}
                          </div>

                          <p className="text-xs sm:text-sm leading-relaxed whitespace-pre-wrap break-words">
                            {msg.message}
                          </p>

                          <div
                            className={`mt-1.5 flex items-center justify-end gap-1.5 text-[10px] ${
                              isMine ? 'text-emerald-100/85' : 'text-slate-400'
                            }`}
                          >
                            <span className="tabular-nums">{formatMessageTime(msg.createdAt)}</span>
                            {isMine && (
                              <span title={msg.isRead ? 'Sudah dibaca' : 'Terkirim'}>
                                {msg.isRead ? (
                                  <CheckCheck className="w-3.5 h-3.5 text-amber-200" />
                                ) : (
                                  <Check className="w-3.5 h-3.5" />
                                )}
                              </span>
                            )}
                            {(isMine || isStaff) && (
                              <button
                                type="button"
                                onClick={() => handleDeleteMsg(msg.id)}
                                title="Hapus pesan"
                                aria-label="Hapus pesan"
                                className={`opacity-0 group-hover:opacity-100 focus:opacity-100 ml-1 p-0.5 rounded transition-opacity ${
                                  isMine
                                    ? 'hover:bg-white/20 text-white'
                                    : 'hover:bg-rose-50 dark:hover:bg-rose-950/50 text-rose-500'
                                }`}
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={messagesEndRef} />
              </div>

              {/* Composer */}
              <form
                onSubmit={handleSend}
                className="p-3.5 bg-white dark:bg-slate-900 border-t border-slate-200/80 dark:border-slate-800 space-y-2.5 shrink-0"
              >
                {/* Topic Selector + Optional Exam/Subject Context */}
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex flex-wrap items-center gap-1">
                    {TOPICS.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        data-sound="tab"
                        onClick={() => {
                          playTabClick();
                          setTopic(t.id);
                        }}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-all ${
                          topic === t.id
                            ? 'bg-emerald-700 text-white border-emerald-700 shadow-xs'
                            : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-emerald-400'
                        }`}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>

                  {topic === 'Ujian Berlangsung' && examOptions.length > 0 && (
                    <select
                      aria-label="Pilih ujian terkait"
                      value={contextTitle}
                      onChange={(e) => setContextTitle(e.target.value)}
                      className="h-7 px-2 rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 text-[11px] font-semibold text-amber-900 dark:text-amber-200 max-w-[240px]"
                    >
                      <option value="">Pilih ujian terkait (opsional)...</option>
                      {examOptions.map((label, idx) => (
                        <option key={idx} value={label}>
                          {label}
                        </option>
                      ))}
                    </select>
                  )}

                  {contextTitle && (
                    <button
                      type="button"
                      onClick={() => setContextTitle('')}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-[10px] font-semibold text-slate-600 dark:text-slate-300"
                    >
                      <span className="truncate max-w-[140px]">{contextTitle}</span>
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>

                {/* Input Row */}
                <div className="flex items-end gap-2">
                  <textarea
                    rows={2}
                    value={draftText}
                    onChange={(e) => setDraftText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        handleSend();
                      }
                    }}
                    placeholder={`Tulis pesan untuk ${activeThread.contact.partnerName}... (Enter untuk kirim)`}
                    className="flex-1 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#FAFAF7] dark:bg-slate-800 text-xs sm:text-sm text-slate-900 dark:text-white resize-none focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                  <button
                    type="submit"
                    disabled={!draftText.trim() || sending}
                    className="min-h-[48px] px-4 sm:px-5 rounded-xl bg-gradient-to-r from-emerald-700 via-emerald-600 to-amber-600 text-white text-xs sm:text-sm font-bold shadow-sm hover:brightness-105 disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center gap-2 shrink-0 transition-all"
                  >
                    <Send className="w-4 h-4 shrink-0" />
                    <span className="hidden sm:inline">{sending ? 'Mengirim...' : 'Kirim'}</span>
                  </button>
                </div>
              </form>
            </>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-3">
              <UserCheck className="w-10 h-10 text-emerald-600 dark:text-emerald-400" />
              <p className="font-display font-bold text-base text-slate-900 dark:text-white">
                Pilih Kontak di Sebelah Kiri
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xs">
                Pilih nama guru atau warga belajar untuk mulai berkomunikasi seputar materi
                pelajaran maupun ujian online.
              </p>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
