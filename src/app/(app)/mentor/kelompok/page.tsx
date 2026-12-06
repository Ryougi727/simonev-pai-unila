import Link from "next/link";
import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { ChevronRight, Users } from "lucide-react";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export default async function MentorKelompokPage() {
  const session = await getServerSession(authOptions);
  const user = session?.user as any;
  if (!user || user.role !== "MENTOR") redirect("/dashboard");

  const kelompokList = await prisma.kelompok.findMany({
    where: { OR: [{ mentorId: user.id }, { mentorAssignments: { some: { mentorId: user.id } } }] },
    select: { id: true, name: true, faculty: true, _count: { select: { praktikan: true } } },
    orderBy: { name: "asc" },
  });

  if (!kelompokList.length) return <p className="text-sm text-gray-500">Anda belum memiliki kelompok binaan.</p>;
  if (kelompokList.length === 1) redirect(`/kelompok/${kelompokList[0].id}`);

  return (
    <div>
      <h1 className="font-display text-2xl font-semibold mb-4">Profil Kelompok</h1>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {kelompokList.map((k) => (
          <Link
            key={k.id}
            href={`/kelompok/${k.id}`}
            className="flex items-center gap-3 bg-white dark:bg-[#0f1c14] border border-[#dcefe2] dark:border-[#1d3527] rounded-2xl p-4 hover:border-primary dark:hover:border-primary-dark"
          >
            <div className="w-10 h-10 rounded-xl bg-primary-soft dark:bg-primary-darkSoft text-primary dark:text-primary-dark flex items-center justify-center shrink-0">
              <Users size={18} />
            </div>
            <div className="min-w-0 flex-1">
              <div className="font-semibold truncate">{k.name}</div>
              <div className="text-xs text-gray-500">{k.faculty} · {k._count.praktikan} praktikan</div>
            </div>
            <ChevronRight size={16} className="text-gray-400 shrink-0" />
          </Link>
        ))}
      </div>
    </div>
  );
}
