import { prisma } from "@/lib/prisma";

export type RekapPraktikanRow = {
  npm: string; name: string; fakultas: string; kelompok: string; kelompokId: string | null;
  hadir: number; izin: number; sakit: number; alpa: number; pertemuan: number;
};

// Kehadiran per praktikan dihitung dari pertemuan SELESAI kelompoknya saat ini;
// pertemuan tanpa data absensi dihitung alpa (sama seperti Berita Acara).
export async function rekapKehadiranPraktikan(): Promise<RekapPraktikanRow[]> {
  const list = await prisma.praktikan.findMany({
    select: {
      npm: true, name: true, fakultas: true,
      kelompok: { select: { id: true, name: true, pertemuan: { where: { status: "SELESAI" }, select: { id: true } } } },
      absensi: { where: { pertemuan: { status: "SELESAI" } }, select: { pertemuanId: true, status: true } },
    },
    orderBy: [{ fakultas: "asc" }, { name: "asc" }],
  });
  return list.map((p) => {
    const statusByPertemuan = new Map(p.absensi.map((a) => [a.pertemuanId, a.status]));
    const row: RekapPraktikanRow = {
      npm: p.npm, name: p.name, fakultas: p.fakultas, kelompok: p.kelompok?.name ?? "-", kelompokId: p.kelompok?.id ?? null,
      hadir: 0, izin: 0, sakit: 0, alpa: 0, pertemuan: p.kelompok?.pertemuan.length ?? 0,
    };
    for (const { id } of p.kelompok?.pertemuan ?? []) {
      const status = statusByPertemuan.get(id);
      if (status === "HADIR") row.hadir++;
      else if (status === "IZIN") row.izin++;
      else if (status === "SAKIT") row.sakit++;
      else row.alpa++;
    }
    return row;
  });
}

export const persenHadir = (r: Pick<RekapPraktikanRow, "hadir" | "pertemuan">) =>
  r.pertemuan ? Math.round((r.hadir / r.pertemuan) * 100) : 0;

export const STATUS_KEHADIRAN = [
  ["rendah", "Kehadiran < 75%"],
  ["alpa", "Pernah tanpa keterangan"],
  ["penuh", "Hadir semua"],
  ["tanpa-kelompok", "Belum berkelompok"],
] as const;

export type FilterPraktikan = { q?: string; fakultas?: string; kelompok?: string; status?: string };

// Dipakai halaman rekap dan export agar hasil unduhan sama dengan yang tampil.
export function filterRekapPraktikan(rows: RekapPraktikanRow[], f: FilterPraktikan) {
  const q = (f.q || "").trim().toLocaleLowerCase("id");
  return rows.filter((r) =>
    (!q || [r.npm, r.name, r.fakultas, r.kelompok].some((v) => v.toLocaleLowerCase("id").includes(q))) &&
    (!f.fakultas || r.fakultas === f.fakultas) &&
    (!f.kelompok || r.kelompok === f.kelompok) &&
    (f.status !== "rendah" || (r.pertemuan > 0 && persenHadir(r) < 75)) &&
    (f.status !== "alpa" || r.alpa > 0) &&
    (f.status !== "penuh" || (r.pertemuan > 0 && r.hadir === r.pertemuan)) &&
    (f.status !== "tanpa-kelompok" || r.kelompok === "-")
  );
}

export const PROGRES_KELOMPOK = [
  ["belum", "Belum ada pertemuan"],
  ["berjalan", "Sedang berjalan"],
  ["lengkap", "Sudah lengkap"],
] as const;

export function cocokProgres(done: number, total: number, progres?: string) {
  if (progres === "belum") return done === 0;
  if (progres === "berjalan") return done > 0 && done < total;
  if (progres === "lengkap") return done >= total;
  return true;
}

type Praktikan = { id: string; name: string; npm: string };
type Attendance = { praktikanId: string; status: string };

export function summarizeAbsence(praktikan: Praktikan[], attendance: Attendance[]) {
  const statusByPraktikan = new Map(attendance.map((entry) => [entry.praktikanId, entry.status]));
  const summary = { izin: [] as string[], sakit: [] as string[], tanpaKeterangan: [] as string[] };

  for (const person of praktikan) {
    const identity = `${person.name} (${person.npm})`;
    switch (statusByPraktikan.get(person.id)) {
      case "HADIR":
        break;
      case "IZIN":
        summary.izin.push(identity);
        break;
      case "SAKIT":
        summary.sakit.push(identity);
        break;
      default:
        summary.tanpaKeterangan.push(identity);
        break;
    }
  }

  return summary;
}
