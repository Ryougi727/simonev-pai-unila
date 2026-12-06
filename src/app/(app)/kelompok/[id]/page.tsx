import Link from "next/link";
import { ArrowLeft, Users } from "lucide-react";
import { getServerSession } from "next-auth";
import { notFound, redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { StatusBadge } from "@/components/status-badge";
import { statusForPertemuan } from "@/lib/status";
import { getMeetingWarnings, getMissedMeetingWeeks } from "@/lib/meeting-warnings";
import { persenHadir } from "@/lib/attendance-summary";

export const dynamic = "force-dynamic";

export default async function KelompokProfilePage({ params }: { params: { id: string } }) {
  const session = await getServerSession(authOptions);
  const user = session?.user as any;
  if (!user) redirect("/login");
  if (!["ADMIN", "PJ", "MENTOR"].includes(user.role)) redirect("/dashboard");

  const kelompok = await prisma.kelompok.findFirst({
    where: {
      id: params.id,
      ...(user.role === "PJ" ? { faculty: user.faculty } : {}),
      ...(user.role === "MENTOR"
        ? { OR: [{ mentorId: user.id }, { mentorAssignments: { some: { mentorId: user.id } } }] }
        : {}),
    },
    include: {
      mentor: { select: { id: true, name: true } },
      mentorAssignments: { select: { mentor: { select: { id: true, name: true } } } },
      praktikan: {
        select: { id: true, npm: true, name: true, fakultas: true, jurusan: true, prodi: true },
        orderBy: { name: "asc" },
      },
      pertemuan: {
        orderBy: { week: "asc" },
        include: {
          dokumentasi: { select: { id: true, url: true } },
          beritaAcara: { select: { materi: true, catatan: true, hadir: true, tidakHadir: true } },
          absensi: { select: { status: true, praktikanId: true } },
        },
      },
    },
  });
  if (!kelompok) notFound();

  const kalender = await prisma.kalenderPraktikum.findUnique({
    where: { id: "singleton" },
    select: { totalMinggu: true, currentWeek: true, tahunAkademik: true, semester: true },
  });
  const totalWeeks = kalender?.totalMinggu ?? 8;
  const currentWeek = Math.min(kalender?.currentWeek ?? 1, totalWeeks);
  const mentors = kelompok.mentorAssignments.length
    ? kelompok.mentorAssignments.map((assignment) => assignment.mentor)
    : kelompok.mentor ? [kelompok.mentor] : [];
  const completedMeetings = kelompok.pertemuan.filter((meeting) => meeting.status === "SELESAI").length;
  const warningInput = {
    id: kelompok.id,
    name: kelompok.name,
    monitoringStartWeek: kelompok.monitoringStartWeek,
    mentorNames: mentors.map((mentor) => mentor.name),
    pertemuan: kelompok.pertemuan,
  };
  const missedWeeks = getMissedMeetingWeeks(warningInput, currentWeek, currentWeek);
  const meetingWarnings = getMeetingWarnings([warningInput], currentWeek, currentWeek);
  const currentWarning = meetingWarnings.red[0] ?? meetingWarnings.orange[0] ?? meetingWarnings.yellow[0] ?? meetingWarnings.early[0];
  const warningStyle = currentWarning
    ? currentWarning.missedMeetings >= 4
      ? { title: "Peringatan 3", classes: "border-red-300 bg-red-50 text-red-900 dark:border-red-800 dark:bg-red-950/40 dark:text-red-200" }
      : currentWarning.missedMeetings === 3
        ? { title: "Peringatan 2", classes: "border-orange-300 bg-orange-50 text-orange-900 dark:border-orange-800 dark:bg-orange-950/40 dark:text-orange-200" }
        : currentWarning.missedMeetings === 2
          ? { title: "Peringatan 1", classes: "border-yellow-300 bg-yellow-50 text-yellow-900 dark:border-yellow-800 dark:bg-yellow-950/40 dark:text-yellow-200" }
          : { title: "Peringatan Dini", classes: "border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200" }
    : { title: "Catatan Pertemuan", classes: "border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200" };
  // Rekap kehadiran per praktikan dari pertemuan SELESAI; tanpa data absensi = tanpa keterangan.
  const selesai = kelompok.pertemuan.filter((meeting) => meeting.status === "SELESAI");
  const kehadiran = new Map(kelompok.praktikan.map((p) => {
    const row = { hadir: 0, izin: 0, sakit: 0, alpa: 0, pertemuan: selesai.length };
    for (const meeting of selesai) {
      const status = meeting.absensi.find((a) => a.praktikanId === p.id)?.status;
      if (status === "HADIR") row.hadir++;
      else if (status === "IZIN") row.izin++;
      else if (status === "SAKIT") row.sakit++;
      else row.alpa++;
    }
    return [p.id, row] as const;
  }));
  const backHref = user.role === "ADMIN" ? "/admin/kelompok" : user.role === "PJ" ? "/pj/monitoring" : "/mentor/jadwal";

  return (
    <div className="space-y-5">
      <div>
        <Link href={backHref} className="inline-flex items-center gap-1.5 text-sm text-gray-500 hover:text-primary dark:hover:text-primary-dark">
          <ArrowLeft size={15} /> Kembali
        </Link>
        <div className="mt-3 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-semibold">{kelompok.name}</h1>
            <p className="mt-1 text-sm text-gray-500">{kelompok.faculty}</p>
          </div>
          {kalender && <p className="text-xs text-gray-500">{kalender.tahunAkademik} · Semester {kalender.semester}</p>}
        </div>
      </div>

      <section className="grid gap-3 sm:grid-cols-3">
        <SummaryCard label="Mentor" value={mentors.length ? mentors.map((mentor) => mentor.name).join(", ") : "Belum ditentukan"} />
        <SummaryCard label="Praktikan" value={`${kelompok.praktikan.length} orang`} />
        <SummaryCard label="Pertemuan selesai" value={`${completedMeetings} dari ${totalWeeks} minggu`} />
      </section>

      <section className="overflow-hidden rounded-2xl border border-[#dcefe2] bg-white dark:border-[#1d3527] dark:bg-[#0f1c14]">
        <div className="flex items-center gap-2 border-b border-[#dcefe2] px-5 py-4 dark:border-[#1d3527]">
          <Users size={17} className="text-primary dark:text-primary-dark" />
          <h2 className="font-semibold">Daftar Praktikan</h2>
        </div>
        {kelompok.praktikan.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[960px] text-sm">
              <thead>
                <tr className="text-left text-[11px] uppercase text-gray-400">
                  <th className="px-4 py-3 font-bold">NPM</th>
                  <th className="px-4 py-3 font-bold">Nama</th>
                  <th className="px-4 py-3 font-bold">Fakultas</th>
                  <th className="px-4 py-3 font-bold">Jurusan</th>
                  <th className="px-4 py-3 font-bold">Program Studi</th>
                  <th className="px-4 py-3 font-bold text-center">Hadir</th>
                  <th className="px-4 py-3 font-bold text-center">Izin</th>
                  <th className="px-4 py-3 font-bold text-center">Sakit</th>
                  <th className="px-4 py-3 font-bold text-center">Tanpa Ket.</th>
                  <th className="px-4 py-3 font-bold">Kehadiran</th>
                </tr>
              </thead>
              <tbody>
                {kelompok.praktikan.map((praktikan) => {
                  const k = kehadiran.get(praktikan.id)!;
                  return (
                  <tr key={praktikan.id} className="border-t border-[#dcefe2] dark:border-[#1d3527]">
                    <td className="whitespace-nowrap px-4 py-3">{praktikan.npm}</td>
                    <td className="px-4 py-3 font-semibold">{praktikan.name}</td>
                    <td className="px-4 py-3">{praktikan.fakultas}</td>
                    <td className="px-4 py-3">{praktikan.jurusan}</td>
                    <td className="px-4 py-3">{praktikan.prodi}</td>
                    <td className="px-4 py-3 text-center">{k.hadir}</td>
                    <td className="px-4 py-3 text-center">{k.izin}</td>
                    <td className="px-4 py-3 text-center">{k.sakit}</td>
                    <td className={`px-4 py-3 text-center ${k.alpa ? "font-semibold text-red-600 dark:text-red-400" : ""}`}>{k.alpa}</td>
                    <td className="whitespace-nowrap px-4 py-3">{k.pertemuan ? `${k.hadir}/${k.pertemuan} · ${persenHadir(k)}%` : "-"}</td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="px-5 py-8 text-center text-sm text-gray-400">Belum ada praktikan di kelompok ini.</p>
        )}
      </section>

      <section className="overflow-hidden rounded-2xl border border-[#dcefe2] bg-white dark:border-[#1d3527] dark:bg-[#0f1c14]">
        <div className="border-b border-[#dcefe2] px-5 py-4 dark:border-[#1d3527]">
          <h2 className="font-semibold">Riwayat Pertemuan</h2>
          <p className="mt-1 text-xs text-gray-500">Pertemuan selesai {completedMeetings} dari {totalWeeks} minggu praktikum.</p>
        </div>
        {kelompok.pertemuan.length ? (
          <div className="divide-y divide-[#dcefe2] dark:divide-[#1d3527]">
            {kelompok.pertemuan.map((meeting) => {
              const status = statusForPertemuan(meeting);
              const attendance = meeting.beritaAcara
                ? { present: meeting.beritaAcara.hadir, absent: meeting.beritaAcara.tidakHadir }
                : meeting.absensi.reduce(
                    (counts, record) => {
                      if (record.status === "HADIR") counts.present++;
                      else counts.absent++;
                      return counts;
                    },
                    { present: 0, absent: 0 }
                  );

              return (
                <article key={meeting.id} className="p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h3 className="font-semibold">Minggu {meeting.week}</h3>
                      <p className="mt-1 text-xs text-gray-500">
                        {meeting.date.toLocaleDateString("id-ID", { day: "2-digit", month: "long", year: "numeric" })}
                        {" · "}{meeting.time} · {meeting.location}
                      </p>
                    </div>
                    <StatusBadge status={status} />
                  </div>
                  {meeting.beritaAcara && (
                    <div className="mt-3 space-y-1 text-sm">
                      <p><span className="font-semibold">Materi:</span> {meeting.beritaAcara.materi}</p>
                      {meeting.beritaAcara.catatan && <p><span className="font-semibold">Catatan:</span> {meeting.beritaAcara.catatan}</p>}
                      <p className="text-xs text-gray-500">Kehadiran tercatat: {attendance.present} hadir, {attendance.absent} izin/sakit/tidak hadir.</p>
                    </div>
                  )}
                  {!meeting.beritaAcara && meeting.absensi.length > 0 && (
                    <p className="mt-3 text-xs text-gray-500">
                      Kehadiran tercatat: {attendance.present} hadir, {attendance.absent} izin/sakit/tidak hadir.
                    </p>
                  )}
                  {meeting.dokumentasi.length > 0 && (
                    <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
                      {meeting.dokumentasi.map((photo) => (
                        <a
                          key={photo.id}
                          href={photo.url}
                          target="_blank"
                          rel="noreferrer"
                          className="aspect-square overflow-hidden rounded-lg border border-[#dcefe2] dark:border-[#1d3527]"
                          aria-label={`Buka dokumentasi minggu ${meeting.week}`}
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={photo.url} alt={`Dokumentasi minggu ${meeting.week}`} className="h-full w-full object-cover" />
                        </a>
                      ))}
                    </div>
                  )}
                  {!meeting.dokumentasi.length && (
                    <p className="mt-3 text-xs text-gray-400">Belum ada dokumentasi.</p>
                  )}
                </article>
              );
            })}
          </div>
        ) : (
          <p className="px-5 py-8 text-center text-sm text-gray-400">Belum ada pertemuan untuk kelompok ini.</p>
        )}
      </section>

      {missedWeeks.length > 0 && (
        <section role="status" className={`rounded-2xl border p-4 ${warningStyle.classes}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold">{warningStyle.title}: pertemuan belum terlaksana</h2>
            {currentWarning && <span className="rounded-full bg-white/70 px-2.5 py-1 text-xs font-bold dark:bg-black/20">{currentWarning.missedMeetings} minggu berturut-turut</span>}
          </div>
          <p className="mt-2 text-sm">
            Kelompok ini belum melaksanakan pertemuan pada minggu ke-{missedWeeks.join(", ")}. Mohon tindak lanjuti jadwal pertemuan yang belum terlaksana.
          </p>
        </section>
      )}
    </div>
  );
}

function SummaryCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-[#dcefe2] bg-white p-4 dark:border-[#1d3527] dark:bg-[#0f1c14]">
      <div className="text-xs text-gray-500">{label}</div>
      <div className="mt-1 text-sm font-semibold">{value}</div>
    </div>
  );
}
