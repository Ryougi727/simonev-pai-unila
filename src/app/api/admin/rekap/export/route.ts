import { NextResponse } from "next/server";
import * as XLSX from "xlsx";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/require-admin";
import { cocokProgres, filterRekapPraktikan, persenHadir, rekapKehadiranPraktikan } from "@/lib/attendance-summary";

export async function GET(req: Request) {
  const admin = await requireAdmin();
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const mode = searchParams.get("mode") || "kelompok";
  const q = (searchParams.get("q") || "").trim().toLocaleLowerCase("id");
  const fakultas = searchParams.get("fakultas") || "";

  let sheet: (string | number)[][];
  if (mode === "praktikan") {
    const rows = filterRekapPraktikan(await rekapKehadiranPraktikan(), {
      q, fakultas, kelompok: searchParams.get("kelompok") || "", status: searchParams.get("status") || "",
    });
    sheet = [
      ["NPM", "Nama", "Fakultas", "Kelompok", "Hadir", "Izin", "Sakit", "Tanpa Keterangan", "Pertemuan Selesai", "Persentase Kehadiran"],
      ...rows.map((r) => [r.npm, r.name, r.fakultas, r.kelompok, r.hadir, r.izin, r.sakit, r.alpa, r.pertemuan, `${persenHadir(r)}%`]),
    ];
  } else {
    const kalender = await prisma.kalenderPraktikum.findUnique({ where: { id: "singleton" } });
    const totalMinggu = kalender?.totalMinggu ?? 8;

    const kelompokList = await prisma.kelompok.findMany({
      include: { mentor: true, mentorAssignments: { include: { mentor: true } }, pertemuan: { where: { status: "SELESAI" } } },
      orderBy: { name: "asc" },
    });

    let rows: { label: string; faculty: string; done: number; total: number }[] = [];
    if (mode === "mentor") {
      const map = new Map<string, { label: string; faculty: string; done: number; total: number }>();
      for (const k of kelompokList) {
        const assignments = k.mentorAssignments.length ? k.mentorAssignments : k.mentor ? [{ mentor: k.mentor }] : [];
        for (const assignment of assignments) {
          const key = assignment.mentor.id;
          const cur = map.get(key) || { label: assignment.mentor.name, faculty: k.faculty, done: 0, total: 0 };
          cur.done += k.pertemuan.length; cur.total += totalMinggu;
          map.set(key, cur);
        }
      }
      rows = Array.from(map.values());
    } else if (mode === "fakultas") {
      const map = new Map<string, { label: string; faculty: string; done: number; total: number }>();
      for (const k of kelompokList) {
        const cur = map.get(k.faculty) || { label: k.faculty, faculty: k.faculty, done: 0, total: 0 };
        cur.done += k.pertemuan.length; cur.total += totalMinggu;
        map.set(k.faculty, cur);
      }
      rows = Array.from(map.values());
    } else {
      rows = kelompokList
        .map((k) => ({ label: k.name, faculty: k.faculty, done: k.pertemuan.length, total: totalMinggu }))
        .filter((r) => (!fakultas || r.faculty === fakultas) && cocokProgres(r.done, r.total, searchParams.get("progres") || ""));
    }
    if (q) rows = rows.filter((r) => r.label.toLocaleLowerCase("id").includes(q) || r.faculty.toLocaleLowerCase("id").includes(q));
    sheet = [
      ["Nama", "Fakultas", "Pertemuan Selesai", "Total Minggu", "Persentase"],
      ...rows.map((r) => [r.label, r.faculty, r.done, r.total, `${r.total ? Math.round((r.done / r.total) * 100) : 0}%`]),
    ];
  }

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(sheet), "Rekap");
  const buffer: Buffer = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });

  return new NextResponse(buffer, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="rekap-${mode}.xlsx"`,
    },
  });
}
