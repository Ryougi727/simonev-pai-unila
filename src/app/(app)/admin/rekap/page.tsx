import Link from "next/link";
import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { Download, Search } from "lucide-react";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { TablePagination } from "@/components/table-pagination";
import { DataLoadingLink, TableLoadingRegion } from "@/components/data-loading";
import {
  PROGRES_KELOMPOK, STATUS_KEHADIRAN, cocokProgres, filterRekapPraktikan, persenHadir, rekapKehadiranPraktikan,
} from "@/lib/attendance-summary";

export const dynamic = "force-dynamic";

type Mode = "kelompok" | "mentor" | "fakultas" | "praktikan";

export default async function AdminRekapPage({ searchParams }: { searchParams: { mode?: string; page?: string; pageSize?: string; q?: string; fakultas?: string; kelompok?: string; status?: string; progres?: string } }) {
  const session = await getServerSession(authOptions);
  const user = session?.user as any;
  if (!user || user.role !== "ADMIN") redirect("/dashboard");

  const mode: Mode = (["kelompok", "mentor", "fakultas", "praktikan"] as const).includes(searchParams.mode as Mode) ? (searchParams.mode as Mode) : "kelompok";
  const pageSizeValue = Number(searchParams.pageSize);
  const pageSize = [10, 20, 50].includes(pageSizeValue) ? pageSizeValue : 10;
  const requestedPage = Math.max(1, Math.floor(Number(searchParams.page) || 1));
  const searchQuery = (searchParams.q || "").trim();
  // Filter tambahan hanya berlaku di tab yang memakainya.
  const fakultas = mode === "kelompok" || mode === "praktikan" ? searchParams.fakultas || "" : "";
  const kelompok = mode === "praktikan" ? searchParams.kelompok || "" : "";
  const status = mode === "praktikan" ? searchParams.status || "" : "";
  const progres = mode === "kelompok" ? searchParams.progres || "" : "";
  const filters = Object.fromEntries(Object.entries({ q: searchQuery, fakultas, kelompok, status, progres }).filter(([, v]) => v)) as Record<string, string>;
  const filterQs = new URLSearchParams(filters).toString();

  const kalender = await prisma.kalenderPraktikum.findUnique({
    where: { id: "singleton" },
    select: { totalMinggu: true },
  });
  const totalMinggu = kalender?.totalMinggu ?? 8;

  const kelompokList = await prisma.kelompok.findMany({
    select: {
      id: true, name: true, faculty: true,
      mentor: { select: { id: true, name: true } },
      mentorAssignments: { select: { mentor: { select: { id: true, name: true } } } },
      pertemuan: { where: { status: "SELESAI" }, select: { id: true } },
    },
    orderBy: { name: "asc" },
  });

  let rows: { label: string; faculty: string; done: number; total: number; groups?: number; kelompokId?: string }[] = [];
  if (mode === "kelompok") {
    rows = kelompokList.map((k) => ({ label: k.name, faculty: k.faculty, done: k.pertemuan.length, total: totalMinggu, kelompokId: k.id }));
  } else if (mode === "mentor") {
    const map = new Map<string, { label: string; faculty: string; done: number; total: number; groups: number }>();
    for (const k of kelompokList) {
      const assignments = k.mentorAssignments.length ? k.mentorAssignments : k.mentor ? [{ mentor: k.mentor }] : [];
      for (const assignment of assignments) {
        const key = assignment.mentor.id;
        const cur = map.get(key) || { label: assignment.mentor.name, faculty: k.faculty, done: 0, total: 0, groups: 0 };
        cur.done += k.pertemuan.length; cur.total += totalMinggu; cur.groups += 1;
        map.set(key, cur);
      }
    }
    rows = Array.from(map.values());
  } else {
    const map = new Map<string, { label: string; faculty: string; done: number; total: number; groups: number }>();
    for (const k of kelompokList) {
      const cur = map.get(k.faculty) || { label: k.faculty, faculty: k.faculty, done: 0, total: 0, groups: 0 };
      cur.done += k.pertemuan.length; cur.total += totalMinggu; cur.groups += 1;
      map.set(k.faculty, cur);
    }
    rows = Array.from(map.values());
  }
  const normalizedQuery = searchQuery.toLocaleLowerCase("id");
  const filteredRows = rows.filter((row) =>
    (!normalizedQuery ||
      row.label.toLocaleLowerCase("id").includes(normalizedQuery) ||
      row.faculty.toLocaleLowerCase("id").includes(normalizedQuery)) &&
    (!fakultas || row.faculty === fakultas) &&
    cocokProgres(row.done, row.total, progres)
  );
  const allPraktikan = mode === "praktikan" ? await rekapKehadiranPraktikan() : [];
  const praktikanRows = filterRekapPraktikan(allPraktikan, { q: searchQuery, fakultas, kelompok, status });
  const fakultasOptions = Array.from(new Set([...kelompokList.map((k) => k.faculty), ...allPraktikan.map((r) => r.fakultas)])).sort();
  const kelompokOptions = kelompokList.filter((k) => !fakultas || k.faculty === fakultas).map((k) => k.name);
  const selectCls = "px-3 py-2 rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent text-sm outline-none focus:border-primary dark:bg-[#0f1c14]";
  const totalItems = mode === "praktikan" ? praktikanRows.length : filteredRows.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const page = Math.min(requestedPage, totalPages);
  const pageRows = filteredRows.slice((page - 1) * pageSize, page * pageSize);
  const pagePraktikan = praktikanRows.slice((page - 1) * pageSize, page * pageSize);

  return (
    <div>
      <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
        <h1 className="font-display text-2xl font-semibold">Rekapitulasi</h1>
        <div className="flex flex-wrap items-center gap-2">
          <form method="GET" className="flex flex-wrap gap-2">
            <input type="hidden" name="mode" value={mode} />
            <input type="hidden" name="pageSize" value={pageSize} />
            <label className="relative">
              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
              <input
                type="search"
                name="q"
                defaultValue={searchQuery}
                placeholder={mode === "praktikan" ? "Cari nama, NPM, kelompok…" : "Cari nama atau fakultas…"}
                aria-label={mode === "praktikan" ? "Cari praktikan berdasarkan nama, NPM, fakultas, atau kelompok" : "Cari nama atau fakultas"}
                className="w-56 pl-9 pr-3 py-2 rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent text-sm outline-none focus:border-primary"
              />
            </label>
            {(mode === "kelompok" || mode === "praktikan") && (
              <select name="fakultas" defaultValue={fakultas} aria-label="Filter fakultas" className={selectCls}>
                <option value="">Semua Fakultas</option>
                {fakultasOptions.map((f) => <option key={f} value={f}>{f}</option>)}
              </select>
            )}
            {mode === "kelompok" && (
              <select name="progres" defaultValue={progres} aria-label="Filter progres kelompok" className={selectCls}>
                <option value="">Semua Progres</option>
                {PROGRES_KELOMPOK.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            )}
            {mode === "praktikan" && (
              <>
                <select name="kelompok" defaultValue={kelompok} aria-label="Filter kelompok" className={selectCls}>
                  <option value="">Semua Kelompok</option>
                  {kelompokOptions.map((k) => <option key={k} value={k}>{k}</option>)}
                </select>
                <select name="status" defaultValue={status} aria-label="Filter status kehadiran" className={selectCls}>
                  <option value="">Semua Status</option>
                  {STATUS_KEHADIRAN.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              </>
            )}
            <button type="submit" className="px-3 py-2 rounded-lg bg-primary text-white text-sm font-semibold">Terapkan</button>
            {filterQs && (
              <DataLoadingLink href={`/admin/rekap?mode=${mode}&pageSize=${pageSize}`} className="px-3 py-2 rounded-lg border border-gray-300 dark:border-gray-700 text-sm font-semibold text-gray-500">
                Reset
              </DataLoadingLink>
            )}
          </form>
          <a href={`/api/admin/rekap/export?mode=${mode}${filterQs ? `&${filterQs}` : ""}`} className="flex items-center gap-1.5 text-xs font-bold bg-primary-soft dark:bg-primary-darkSoft text-primary-hover dark:text-primary-dark rounded-lg px-3 py-2">
            <Download size={14} /> Export Excel
          </a>
        </div>
      </div>
      <div className="flex gap-2 mb-4">
        {([["kelompok", "Per Kelompok"], ["mentor", "Per Mentor"], ["fakultas", "Per Fakultas"], ["praktikan", "Kehadiran Praktikan"]] as [Mode, string][]).map(([m, label]) => {
          const className = `text-xs font-bold px-3.5 py-1.5 rounded-full border ${
            mode === m ? "bg-primary-soft dark:bg-primary-darkSoft border-primary text-primary-hover dark:text-primary-dark" : "border-[#dcefe2] dark:border-[#1d3527] text-gray-500"
          }`;
          return mode === m ? (
            <span key={m} aria-current="page" className={className}>{label}</span>
          ) : (
            <DataLoadingLink key={m} href={`/admin/rekap?mode=${m}&pageSize=${pageSize}${searchQuery ? `&q=${encodeURIComponent(searchQuery)}` : ""}`} className={className}>
              {label}
            </DataLoadingLink>
          );
        })}
      </div>
      <TableLoadingRegion loadingKey={`${mode}:${filterQs}:${page}:${pageSize}`} columns={mode === "praktikan" ? 9 : 4}>
      <div className="bg-white dark:bg-[#0f1c14] border border-[#dcefe2] dark:border-[#1d3527] rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
        {mode === "praktikan" ? (
        <table className="w-full min-w-[900px] text-sm">
          <thead>
            <tr className="text-[11px] uppercase text-gray-400 text-left">
              <th className="px-4 py-2.5 font-bold">NPM</th>
              <th className="px-4 py-2.5 font-bold">Nama</th>
              <th className="px-4 py-2.5 font-bold">Fakultas</th>
              <th className="px-4 py-2.5 font-bold">Kelompok</th>
              <th className="px-4 py-2.5 font-bold text-center">Hadir</th>
              <th className="px-4 py-2.5 font-bold text-center">Izin</th>
              <th className="px-4 py-2.5 font-bold text-center">Sakit</th>
              <th className="px-4 py-2.5 font-bold text-center">Tanpa Ket.</th>
              <th className="px-4 py-2.5 font-bold">Kehadiran</th>
            </tr>
          </thead>
          <tbody>
            {pagePraktikan.map((r) => (
              <tr key={r.npm} className="border-t border-[#dcefe2] dark:border-[#1d3527]">
                <td className="px-4 py-2.5 font-mono text-xs">{r.npm}</td>
                <td className="px-4 py-2.5 font-semibold">{r.name}</td>
                <td className="px-4 py-2.5">{r.fakultas}</td>
                <td className="px-4 py-2.5">{r.kelompokId ? <Link href={`/kelompok/${r.kelompokId}`} className="hover:text-primary dark:hover:text-primary-dark hover:underline">{r.kelompok}</Link> : r.kelompok}</td>
                <td className="px-4 py-2.5 text-center">{r.hadir}</td>
                <td className="px-4 py-2.5 text-center">{r.izin}</td>
                <td className="px-4 py-2.5 text-center">{r.sakit}</td>
                <td className="px-4 py-2.5 text-center">{r.alpa}</td>
                <td className="px-4 py-2.5">{r.hadir}/{r.pertemuan} · {persenHadir(r)}%</td>
              </tr>
            ))}
            {!praktikanRows.length && (
              <tr><td colSpan={9} className="px-4 py-10 text-center text-gray-400 text-xs">{filterQs ? "Tidak ada praktikan yang cocok dengan filter ini." : "Belum ada data praktikan."}</td></tr>
            )}
          </tbody>
        </table>
        ) : (
        <table className="w-full min-w-[640px] text-sm">
          <thead>
            <tr className="text-[11px] uppercase text-gray-400 text-left">
              <th className="px-4 py-2.5 font-bold">Nama</th>
              <th className="px-4 py-2.5 font-bold">Fakultas</th>
              <th className="px-4 py-2.5 font-bold">Progress</th>
              <th className="px-4 py-2.5 font-bold">Persentase</th>
            </tr>
          </thead>
          <tbody>
            {pageRows.map((r, i) => {
              const pct = r.total ? Math.round((r.done / r.total) * 100) : 0;
              return (
                <tr key={i} className="border-t border-[#dcefe2] dark:border-[#1d3527]">
                  <td className="px-4 py-2.5 font-semibold">{r.kelompokId ? <Link href={`/kelompok/${r.kelompokId}`} className="hover:text-primary dark:hover:text-primary-dark hover:underline">{r.label}</Link> : r.label}{r.groups ? ` (${r.groups} kelompok)` : ""}</td>
                  <td className="px-4 py-2.5">{r.faculty}</td>
                  <td className="px-4 py-2.5 w-48">
                    <div className="h-2 rounded-full bg-gray-100 dark:bg-white/5 overflow-hidden">
                      <div className="h-full bg-primary dark:bg-primary-dark rounded-full" style={{ width: `${Math.min(100, pct)}%` }} />
                    </div>
                  </td>
                  <td className="px-4 py-2.5">{r.done}/{r.total} · {pct}%</td>
                </tr>
              );
            })}
            {!filteredRows.length && (
              <tr><td colSpan={4} className="px-4 py-10 text-center text-gray-400 text-xs">{filterQs ? "Tidak ada data yang cocok dengan filter ini." : "Belum ada data untuk direkap."}</td></tr>
            )}
          </tbody>
        </table>
        )}
        </div>
        <TablePagination
          basePath="/admin/rekap"
          page={page}
          pageSize={pageSize}
          totalItems={totalItems}
          query={{ mode, ...filters }}
          itemLabel={mode === "kelompok" ? "kelompok" : mode === "mentor" ? "mentor" : mode === "praktikan" ? "praktikan" : "fakultas"}
          showDataSkeleton
        />
      </div>
      </TableLoadingRegion>
      <p className="text-[11px] text-gray-400 mt-3">Rekap semester lampau akan tersedia setelah semester ini diarsipkan pada menu Arsip Semester.</p>
    </div>
  );
}
