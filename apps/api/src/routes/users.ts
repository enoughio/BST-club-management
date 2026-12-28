import { Router } from "express";
import multer from "multer";
import { z } from "zod";
import { currentClubAdmins, requireSuperAdmin, requireUser } from "../lib/access";
import { writeAudit } from "../lib/audit";
import { createAuthToken } from "../lib/auth";
import { HttpError } from "../lib/errors";
import { asyncHandler } from "../lib/http";
import { periodEndsAt } from "../lib/dates";
import { assertMemberAge } from "../lib/age";
import { chargeAmount, FEE_PERIODS } from "../lib/fees";
import { sendMemberJoinedFromNotice, sendMemberLeftNotice, sendNewMemberAdminNote, sendSetPassword } from "../lib/mailer";
import { prisma } from "../lib/prisma";
import { childProfileData } from "../lib/child";
import { membershipTenure, sessionFor, userCore } from "../lib/serialize";
import { putObject } from "../lib/storage";

export const usersRouter = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });

const feePeriodSchema = z.enum(FEE_PERIODS);

async function deliver(send: () => Promise<boolean>) {
  try {
    return await send();
  } catch (error) {
    console.error(error);
    return false;
  }
}

async function notifyClubAdmins(clubId: string, send: (admin: { name: string; email: string }) => Promise<boolean>) {
  const admins = await currentClubAdmins(clubId);
  const results = await Promise.all(admins.map((row) => deliver(() => send(row.user))));
  return { admins, sent: results.some(Boolean) };
}

const profileFields = {
  name: z.string().min(2).max(120),
  phone: z.string().max(40).optional().nullable(),
  dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
  gender: z.string().max(40).optional().nullable(),
  address: z.string().max(240).optional().nullable(),
  city: z.string().max(80).optional().nullable(),
  occupation: z.string().max(120).optional().nullable(),
  goals: z.string().max(1000).optional().nullable(),
  school: z.string().max(160).optional().nullable(),
  grade: z.string().max(40).optional().nullable(),
  guardianName: z.string().max(120).optional().nullable(),
  guardianPhone: z.string().max(40).optional().nullable(),
  guardianEmail: z.string().email().optional().nullable().or(z.literal("")),
  secondGuardianName: z.string().max(120).optional().nullable(),
  secondGuardianPhone: z.string().max(40).optional().nullable(),
  secondGuardianEmail: z.string().email().optional().nullable().or(z.literal("")),
  consentPhoto: z.boolean().optional(),
  consentParticipation: z.boolean().optional(),
  consentData: z.boolean().optional(),
};

usersRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    requireSuperAdmin(req);
    const q = String(req.query.q || "").trim();
    const page = Math.max(1, Number(req.query.page) || 1);
    const requested = Number(req.query.limit ?? req.query.pageSize ?? 25);
    const pageSize = Number.isFinite(requested) && requested > 0 ? Math.min(100, Math.floor(requested)) : 25;
    const where = q
      ? { OR: [{ name: { contains: q, mode: "insensitive" as const } }, { email: { contains: q, mode: "insensitive" as const } }] }
      : {};
    const [total, users] = await Promise.all([
      prisma.user.count({ where }),
      prisma.user.findMany({
        where,
        orderBy: { name: "asc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          memberships: { include: { club: { select: { id: true, name: true } } } },
          adminAppointments: {
            where: { endedAt: null },
            select: { clubId: true, club: { select: { name: true } } },
          },
          officerRoles: {
            where: { endedAt: null },
            select: { clubId: true, title: true },
          },
        },
      }),
    ]);
    res.json({
      total,
      page,
      pageSize,
      users: users.map((user) => ({
        ...userCore(user),
        adminClubs: user.adminAppointments.map((row) => ({
          clubId: row.clubId,
          clubName: row.club.name,
        })),
        offices: user.officerRoles.map((row) => ({
          clubId: row.clubId,
          title: row.title,
        })),
        memberships: user.memberships.map((row) => ({
          clubId: row.clubId,
          clubName: row.club.name,
          status: row.status,
          joinedAt: row.joinedAt,
          ...membershipTenure(row),
        })),
      })),
    });
  }),
);

usersRouter.post(
  "/",
  asyncHandler(async (req, res) => {
    const actor = requireSuperAdmin(req);
    const body = z
      .object({
        email: z.string().email(),
        clubId: z.string().min(1),
        feePeriod: feePeriodSchema,
        paymentAmount: z.number().int().positive(),
        paymentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        paymentReference: z.string().min(2).max(80),
        ...profileFields,
      })
      .parse(req.body);
    const club = await prisma.club.findUnique({ where: { id: body.clubId } });
    if (!club) throw new HttpError(404, "Club not found");
    chargeAmount(club, body.feePeriod, "NEW");
    assertMemberAge(body.dateOfBirth);
    const email = body.email.toLowerCase();
    const paidAt = new Date(`${body.paymentDate}T00:00:00.000Z`);
    const endsAt = periodEndsAt(paidAt, body.feePeriod);
    const created = await prisma.$transaction(async (tx) => {
      let user = await tx.user.findUnique({ where: { email } });
      const data = {
        name: body.name,
        phone: body.phone || null,
        gender: body.gender || null,
        address: body.address || null,
        city: body.city || null,
        occupation: body.occupation || null,
        goals: body.goals || null,
        dateOfBirth: body.dateOfBirth ? new Date(body.dateOfBirth) : null,
        ...childProfileData(body),
      };
      if (!user) {
        user = await tx.user.create({ data: { email, ...data, role: "USER", status: "INVITED" } });
      } else {
        const active = await tx.membership.findUnique({
          where: { userId_clubId: { userId: user.id, clubId: club.id } },
        });
        if (active?.status === "ACTIVE") {
          throw new HttpError(409, "This person already has an active membership in this club");
        }
        user = await tx.user.update({ where: { id: user.id }, data });
      }
      const membership = await tx.membership.upsert({
        where: { userId_clubId: { userId: user.id, clubId: club.id } },
        create: {
          userId: user.id,
          clubId: club.id,
          status: "ACTIVE",
          joinedAt: paidAt,
          feePeriod: body.feePeriod,
          periodEndsAt: endsAt,
          gradeAtJoin: data.grade,
        },
        update: {
          status: "ACTIVE",
          endedAt: null,
          feePeriod: body.feePeriod,
          periodEndsAt: endsAt,
          transferredAt: null,
        },
      });
      const invoice = await tx.duesInvoice.create({
        data: {
          userId: user.id,
          clubId: club.id,
          amount: body.paymentAmount,
          currency: club.currency,
          status: "PAID",
          method: "MANUAL",
          manualReference: body.paymentReference,
          paidAt,
        },
      });
      return { user, invoice, membership, needsPassword: !user.passwordHash };
    });
    let passwordEmailSent = false;
    if (created.needsPassword) {
      passwordEmailSent = await deliver(async () => {
        const token = await createAuthToken(created.user.id, "INVITE", 7);
        const url = `${process.env.WEB_ORIGIN || "http://localhost:3000"}/accept-invite?token=${token}`;
        return sendSetPassword(created.user.email, created.user.name, url);
      });
    }
    const adminNotice = await notifyClubAdmins(club.id, (admin) =>
      sendNewMemberAdminNote({
        to: admin.email,
        adminName: admin.name,
        memberName: created.user.name,
        memberEmail: created.user.email,
        clubName: club.name,
        askedToSetPassword: created.needsPassword,
      }),
    );
    const admin = adminNotice.admins[0];
    const adminEmailSent = adminNotice.sent;
    await writeAudit({
      actorId: actor.id,
      action: "member.manual_create",
      entityType: "User",
      entityId: created.user.id,
      snapshot: { email, clubId: club.id, paymentReference: body.paymentReference, amount: body.paymentAmount, feePeriod: body.feePeriod },
    });
    res.status(201).json({
      user: userCore(created.user),
      invoiceId: created.invoice.id,
      clubName: club.name,
      payment: { amount: body.paymentAmount, date: paidAt.toISOString(), reference: body.paymentReference },
      feePeriod: created.membership.feePeriod,
      periodEndsAt: created.membership.periodEndsAt.toISOString(),
      passwordEmailSent,
      adminEmailSent,
      adminName: admin?.user.name ?? null,
      adminEmail: admin?.user.email ?? null,
    });
  }),
);

usersRouter.post(
  "/:id/transfer",
  asyncHandler(async (req, res) => {
    const actor = requireSuperAdmin(req);
    const body = z.object({ fromClubId: z.string().min(1), toClubId: z.string().min(1) }).parse(req.body);
    if (body.fromClubId === body.toClubId) throw new HttpError(400, "The destination club must be a different club");
    const member = await prisma.user.findUnique({ where: { id: req.params.id } });
    if (!member) throw new HttpError(404, "User not found");
    const [fromClub, toClub] = await Promise.all([
      prisma.club.findUnique({ where: { id: body.fromClubId } }),
      prisma.club.findUnique({ where: { id: body.toClubId } }),
    ]);
    if (!fromClub || !toClub) throw new HttpError(404, "Club not found");
    const now = new Date();
    const moved = await prisma.$transaction(async (tx) => {
      const source = await tx.membership.findUnique({
        where: { userId_clubId: { userId: member.id, clubId: fromClub.id } },
      });
      if (!source || source.status !== "ACTIVE") {
        throw new HttpError(400, "The source membership must be active");
      }
      const destination = await tx.membership.findUnique({
        where: { userId_clubId: { userId: member.id, clubId: toClub.id } },
      });
      if (destination?.status === "ACTIVE") {
        throw new HttpError(409, "This person already has an active membership in the destination club");
      }
      const sourceAdmin = await tx.clubAdmin.findFirst({
        where: { clubId: fromClub.id, userId: member.id, endedAt: null },
      });
      if (sourceAdmin) {
        throw new HttpError(400, "This member is a Club Admin of the source club. Remove that appointment first.");
      }
      await tx.officerRole.updateMany({
        where: { clubId: fromClub.id, userId: member.id, endedAt: null },
        data: { endedAt: now },
      });
      await tx.membership.update({
        where: { id: source.id },
        data: { status: "LAPSED", endedAt: now },
      });
      return tx.membership.upsert({
        where: { userId_clubId: { userId: member.id, clubId: toClub.id } },
        create: {
          userId: member.id,
          clubId: toClub.id,
          status: "ACTIVE",
          joinedAt: source.joinedAt,
          feePeriod: source.feePeriod,
          periodEndsAt: source.periodEndsAt,
          transferredAt: now,
          gradeAtJoin: source.gradeAtJoin,
        },
        update: {
          status: "ACTIVE",
          endedAt: null,
          joinedAt: source.joinedAt,
          feePeriod: source.feePeriod,
          periodEndsAt: source.periodEndsAt,
          transferredAt: now,
          gradeAtJoin: source.gradeAtJoin,
        },
      });
    });
    const notice = {
      memberName: member.name,
      memberEmail: member.email,
      fromClubName: fromClub.name,
      toClubName: toClub.name,
    };
    const leftNotice = await notifyClubAdmins(fromClub.id, (admin) => sendMemberLeftNotice({ to: admin.email, adminName: admin.name, ...notice }));
    const joinedNotice = await notifyClubAdmins(toClub.id, (admin) => sendMemberJoinedFromNotice({ to: admin.email, adminName: admin.name, ...notice }));
    const leftAdminEmailSent = leftNotice.sent;
    const joinedAdminEmailSent = joinedNotice.sent;
    await writeAudit({
      actorId: actor.id,
      action: "membership.transfer",
      entityType: "Membership",
      entityId: moved.id,
      snapshot: {
        userId: member.id,
        fromClubId: fromClub.id,
        toClubId: toClub.id,
        joinedAt: moved.joinedAt.toISOString(),
        periodEndsAt: moved.periodEndsAt.toISOString(),
        feePeriod: moved.feePeriod,
        transferredAt: moved.transferredAt?.toISOString() ?? null,
      },
    });
    res.json({
      fromClubName: fromClub.name,
      toClubName: toClub.name,
      joinedAt: moved.joinedAt.toISOString(),
      periodEndsAt: moved.periodEndsAt.toISOString(),
      feePeriod: moved.feePeriod,
      transferredAt: moved.transferredAt?.toISOString() ?? now.toISOString(),
      leftAdminEmailSent,
      joinedAdminEmailSent,
    });
  }),
);

usersRouter.get(
  "/:id",
  asyncHandler(async (req, res) => {
    requireSuperAdmin(req);
    const user = await prisma.user.findUnique({
      where: { id: req.params.id },
      include: {
        memberships: {
          include: { club: { select: { id: true, name: true, city: true } } },
          orderBy: { joinedAt: "desc" },
        },
        adminAppointments: {
          where: { endedAt: null },
          select: { clubId: true, club: { select: { name: true } } },
        },
        officerRoles: {
          where: { endedAt: null },
          select: { clubId: true, title: true, club: { select: { name: true } } },
        },
      },
    });
    if (!user) throw new HttpError(404, "User not found");
    res.json({
      user: {
        ...userCore(user),
        adminClubs: user.adminAppointments.map((row) => ({
          clubId: row.clubId,
          clubName: row.club.name,
        })),
        offices: user.officerRoles.map((row) => ({
          clubId: row.clubId,
          clubName: row.club.name,
          title: row.title,
        })),
        memberships: user.memberships.map((row) => ({
          id: row.id,
          clubId: row.clubId,
          clubName: row.club.name,
          clubCity: row.club.city,
          status: row.status,
          joinedAt: row.joinedAt,
          endedAt: row.endedAt,
          gradeAtJoin: row.gradeAtJoin,
          ...membershipTenure(row),
        })),
      },
    });
  }),
);

usersRouter.patch(
  "/:id",
  asyncHandler(async (req, res) => {
    const actor = requireSuperAdmin(req);
    const body = z
      .object({
        ...profileFields,
        name: profileFields.name.optional(),
        status: z.enum(["INVITED", "ACTIVE", "SUSPENDED"]).optional(),
      })
      .parse(req.body);
    const existing = await prisma.user.findUnique({ where: { id: req.params.id } });
    if (!existing) throw new HttpError(404, "User not found");
    if (existing.role !== "SUPER_ADMIN" && body.dateOfBirth !== undefined) {
      assertMemberAge(body.dateOfBirth);
    }
    const user = await prisma.user.update({
      where: { id: req.params.id },
      data: {
        ...("name" in body && body.name ? { name: body.name } : {}),
        phone: body.phone,
        gender: body.gender,
        address: body.address,
        city: body.city,
        occupation: body.occupation,
        goals: body.goals,
        status: body.status,
        dateOfBirth: body.dateOfBirth ? new Date(body.dateOfBirth) : body.dateOfBirth === null ? null : undefined,
        ...childProfileData(body),
      },
    });
    await writeAudit({ actorId: actor.id, action: "user.update", entityType: "User", entityId: user.id });
    res.json({ user: userCore(user) });
  }),
);

usersRouter.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    const actor = requireSuperAdmin(req);
    if (actor.id === req.params.id) throw new HttpError(400, "You cannot delete your own account");
    const user = await prisma.user.findUnique({
      where: { id: req.params.id },
      include: { memberships: true, officerRoles: true, adminAppointments: true },
    });
    if (!user) throw new HttpError(404, "User not found");
    if (user.role === "SUPER_ADMIN") throw new HttpError(400, "Super Admin accounts cannot be deleted here");
    const { passwordHash: _password, ...snapshot } = user;
    await writeAudit({
      actorId: actor.id,
      action: "user.delete",
      entityType: "User",
      entityId: user.id,
      snapshot,
    });
    await prisma.user.delete({ where: { id: user.id } });
    res.json({ ok: true });
  }),
);

usersRouter.post(
  "/:id/freeze",
  asyncHandler(async (req, res) => {
    const actor = requireSuperAdmin(req);
    if (actor.id === req.params.id) throw new HttpError(400, "You cannot freeze your own account");
    const user = await prisma.user.findUnique({ where: { id: req.params.id } });
    if (!user) throw new HttpError(404, "User not found");
    if (user.role === "SUPER_ADMIN") throw new HttpError(400, "Super Admin accounts cannot be frozen");
    if (user.status === "SUSPENDED") throw new HttpError(400, "Account is already suspended");
    const updated = await prisma.user.update({ where: { id: user.id }, data: { status: "SUSPENDED" } });
    await writeAudit({
      actorId: actor.id,
      action: "user.freeze",
      entityType: "User",
      entityId: user.id,
      snapshot: { email: user.email, from: user.status },
    });
    res.json({ user: userCore(updated) });
  }),
);

usersRouter.post(
  "/:id/reinstate",
  asyncHandler(async (req, res) => {
    const actor = requireSuperAdmin(req);
    const body = z.object({ clubId: z.string().min(1).optional() }).parse(req.body || {});
    const user = await prisma.user.findUnique({ where: { id: req.params.id }, include: { memberships: true } });
    if (!user) throw new HttpError(404, "User not found");
    const former = user.memberships.filter((row) => row.status !== "ACTIVE" && (!body.clubId || row.clubId === body.clubId));
    const unsuspend = user.status === "SUSPENDED";
    if (!unsuspend && former.length === 0) {
      throw new HttpError(400, "This member is already active");
    }
    const updated = await prisma.$transaction(async (tx) => {
      const next = unsuspend ? await tx.user.update({ where: { id: user.id }, data: { status: "ACTIVE" } }) : user;
      if (former.length) {
        await tx.membership.updateMany({
          where: { id: { in: former.map((row) => row.id) } },
          data: { status: "ACTIVE", endedAt: null },
        });
      }
      return next;
    });
    await writeAudit({
      actorId: actor.id,
      action: "user.reinstate",
      entityType: "User",
      entityId: user.id,
      snapshot: { unsuspend, memberships: former.map((row) => row.clubId) },
    });
    res.json({ user: userCore(updated), membershipsRestored: former.length });
  }),
);

export const profileRouter = Router();

profileRouter.get(
  "/profile",
  asyncHandler(async (req, res) => {
    const user = requireUser(req);
    res.json({ user: await sessionFor(user.id) });
  }),
);

profileRouter.patch(
  "/profile",
  asyncHandler(async (req, res) => {
    const actor = requireUser(req);
    const body = z.object({ ...profileFields, name: profileFields.name.optional() }).parse(req.body);
    if (actor.role !== "SUPER_ADMIN" && body.dateOfBirth !== undefined) {
      assertMemberAge(body.dateOfBirth);
    }
    await prisma.user.update({
      where: { id: actor.id },
      data: {
        name: body.name,
        phone: body.phone,
        gender: body.gender,
        address: body.address,
        city: body.city,
        occupation: body.occupation,
        goals: body.goals,
        dateOfBirth: body.dateOfBirth ? new Date(body.dateOfBirth) : body.dateOfBirth === null ? null : undefined,
        ...childProfileData(body),
      },
    });
    res.json({ user: await sessionFor(actor.id) });
  }),
);

profileRouter.post(
  "/avatar",
  upload.single("file"),
  asyncHandler(async (req, res) => {
    const actor = requireUser(req);
    if (!req.file) throw new HttpError(400, "Choose an image");
    if (!req.file.mimetype.startsWith("image/")) throw new HttpError(400, "Avatar must be an image");
    const ext = req.file.mimetype === "image/png" ? "png" : req.file.mimetype === "image/webp" ? "webp" : "jpg";
    const key = `avatars/${actor.id}.${ext}`;
    await putObject(key, req.file.buffer, req.file.mimetype);
    await prisma.user.update({ where: { id: actor.id }, data: { avatarKey: key } });
    res.json({ user: await sessionFor(actor.id) });
  }),
);

profileRouter.get(
  "/history",
  asyncHandler(async (req, res) => {
    const user = requireUser(req);
    const memberships = await prisma.membership.findMany({
      where: { userId: user.id },
      include: { club: { select: { id: true, name: true, slug: true, city: true } } },
      orderBy: { joinedAt: "desc" },
    });
    res.json({
      memberships: memberships.map((row) => ({
        id: row.id,
        status: row.status,
        joinedAt: row.joinedAt,
        endedAt: row.endedAt,
        gradeAtJoin: row.gradeAtJoin,
        ...membershipTenure(row),
        club: row.club,
      })),
    });
  }),
);

profileRouter.get(
  "/dues",
  asyncHandler(async (req, res) => {
    const user = requireUser(req);
    const invoices = await prisma.duesInvoice.findMany({
      where: { userId: user.id },
      include: { club: { select: { id: true, name: true } } },
      orderBy: { createdAt: "desc" },
    });
    res.json({ invoices });
  }),
);

profileRouter.get(
  "/meetings",
  asyncHandler(async (req, res) => {
    const user = requireUser(req);
    const [memberships, offices, admins] = await Promise.all([
      prisma.membership.findMany({
        where: { userId: user.id },
        select: { clubId: true, status: true },
      }),
      prisma.officerRole.findMany({ where: { userId: user.id, endedAt: null }, select: { clubId: true } }),
      prisma.clubAdmin.findMany({ where: { userId: user.id, endedAt: null }, select: { clubId: true } }),
    ]);
    const clubIds = [...new Set(memberships.map((row) => row.clubId))];
    const activeClubIds = [...new Set(memberships.filter((row) => row.status === "ACTIVE").map((row) => row.clubId))];
    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);
    const agendaInclude = {
      where: { assigneeId: user.id },
      include: { targetUser: { select: { id: true, name: true } }, project: { select: { id: true, title: true } } },
    };
    const [upcoming, past] = await Promise.all([
      prisma.meeting.findMany({
        where: { clubId: { in: activeClubIds }, status: "FINALIZED", meetingDate: { gte: today } },
        include: { club: { select: { id: true, name: true } }, rsvps: { where: { userId: user.id } }, agenda: agendaInclude },
        orderBy: { meetingDate: "asc" },
      }),
      prisma.meeting.findMany({
        where: { clubId: { in: clubIds }, status: "COMPLETED" },
        include: {
          club: { select: { id: true, name: true } },
          attendance: { where: { userId: user.id }, select: { present: true, late: true } },
          agenda: agendaInclude,
        },
        orderBy: { meetingDate: "desc" },
      }),
    ]);
    const meetingIds = [...upcoming, ...past].map((meeting) => meeting.id);
    const dutyItems = meetingIds.length
      ? await prisma.agendaItem.findMany({
          where: { meetingId: { in: meetingIds }, role: { in: ["SPEECH_EVALUATOR", "CHIEF_EVALUATOR", "PREPARED_SPEAKER"] } },
          select: {
            id: true,
            meetingId: true,
            role: true,
            assigneeId: true,
            targetUserId: true,
            assignee: { select: { name: true } },
            targetUser: { select: { name: true } },
            report: { select: { fileName: true } },
          },
        })
      : [];
    const staffClubs = new Set([...offices.map((row) => row.clubId), ...admins.map((row) => row.clubId)]);
    const superAdmin = user.role === "SUPER_ADMIN";
    function reportsFor(meeting: { id: string; clubId: string }) {
      const items = dutyItems.filter((item) => item.meetingId === meeting.id);
      const speakerHere = items.some((item) => item.role === "PREPARED_SPEAKER" && item.assigneeId === user.id);
      const staff = superAdmin || staffClubs.has(meeting.clubId);
      return items
        .filter((item) => (item.role === "SPEECH_EVALUATOR" || item.role === "CHIEF_EVALUATOR") && item.report)
        .filter((item) => {
          if (item.assigneeId === user.id) return true;
          if (staff) return true;
          if (item.role === "SPEECH_EVALUATOR" && item.targetUserId === user.id) return true;
          if (item.role === "CHIEF_EVALUATOR" && speakerHere) return true;
          return false;
        })
        .map((item) => ({
          agendaItemId: item.id,
          role: item.role,
          fileName: item.report!.fileName,
          evaluatorName: item.assignee?.name || "Evaluator",
          speakerName: item.targetUser?.name || null,
          mine: item.assigneeId === user.id,
          forYou: item.role === "SPEECH_EVALUATOR" ? item.targetUserId === user.id : speakerHere,
        }));
    }
    const withReports = <T extends { id: string; clubId: string }>(rows: T[]) => rows.map((meeting) => ({ ...meeting, reports: reportsFor(meeting) }));
    const upcomingOut = withReports(upcoming);
    const pastOut = withReports(past);
    const attended = pastOut.filter((meeting) => meeting.attendance.some((row) => row.present) || meeting.agenda.length > 0);
    res.json({ upcoming: upcomingOut, past: pastOut, attended });
  }),
);
