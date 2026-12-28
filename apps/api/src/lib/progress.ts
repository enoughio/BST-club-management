import { noticeEmails } from "./child";
import { sendLevelComplete } from "./mailer";
import { notifyUser } from "./notify";
import { prisma } from "./prisma";

export function dueAtFrom(start: Date, deadlineDays: number | null | undefined) {
  if (!deadlineDays || deadlineDays < 1) return null;
  const due = new Date(start.getTime());
  due.setUTCDate(due.getUTCDate() + deadlineDays);
  return due;
}

export async function recordLevelCompletion(userId: string, projectId: string) {
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    include: { level: { include: { projects: { select: { id: true } } } } },
  });
  if (!project) return null;
  const approved = await prisma.memberProject.findMany({
    where: { userId, approved: true, projectId: { in: project.level.projects.map((row) => row.id) } },
    select: { projectId: true },
  });
  const approvedIds = new Set(approved.map((row) => row.projectId));
  if (project.level.projects.some((row) => !approvedIds.has(row.id))) return null;

  const existing = await prisma.levelCompletion.findUnique({
    where: { userId_levelId: { userId, levelId: project.levelId } },
  });
  if (existing) return existing;

  const completion = await prisma.levelCompletion.create({
    data: { userId, levelId: project.levelId },
  });
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { name: true, email: true, guardianEmail: true, secondGuardianEmail: true },
  });
  if (!user) return completion;

  const nextLevel = await prisma.level.findFirst({
    where: { number: { gt: project.level.number } },
    orderBy: { number: "asc" },
    select: { name: true, number: true },
  });
  const title = `Level ${project.level.number} complete`;
  const body = nextLevel
    ? `You finished ${project.level.name}. Level ${nextLevel.number}: ${nextLevel.name} is now open.`
    : `You finished ${project.level.name}. Every level on the path is complete.`;
  await notifyUser(userId, title, body, "/me/projects");
  const url = `${process.env.WEB_ORIGIN || "http://localhost:3000"}/me/projects`;
  await Promise.all(
    noticeEmails(user).map((to) =>
      sendLevelComplete({
        to,
        memberName: user.name,
        levelNumber: project.level.number,
        levelName: project.level.name,
        nextLevelName: nextLevel ? `Level ${nextLevel.number}: ${nextLevel.name}` : null,
        url,
      }).catch((error) => console.error(error)),
    ),
  );
  return completion;
}
