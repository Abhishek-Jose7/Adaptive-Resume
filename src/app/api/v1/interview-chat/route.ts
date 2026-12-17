import { NextRequest } from "next/server";
import { z } from "zod";
import { and, desc, eq } from "drizzle-orm";
import { getAuthenticatedUser } from "@/lib/auth/clerk";
import { BankRepository } from "@/lib/repositories/bankRepository";
import { db } from "@/lib/db/client";
import { jobs, resumeDocuments } from "@/lib/db/schema";
import { InterviewChatService } from "@/lib/services/interviewChatService";
import { ResumeService } from "@/lib/services/resumeService";
import { apiSuccess, handleApiError } from "@/lib/api/response";
import type { ResumeDoc } from "@/types/resume";

const ChatRequestSchema = z.object({
  action: z.enum(["kickoff", "message", "hint", "model_answer", "next_question"]).default("message"),
  mode: z.enum(["mock_griller", "active_qa", "system_design"]).default("mock_griller"),
  focusEntryId: z.string().max(128).nullable().optional(),
  jobId: z.string().max(128).nullable().optional(),
  resumeId: z.string().max(128).nullable().optional(),
  customJdText: z.string().max(30000).nullable().optional(),
  submittedResumeText: z.string().max(24000).nullable().optional(),
  attachedContext: z.string().max(10000).nullable().optional(),
  userMessage: z.string().max(4000).optional(),
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().max(4000),
        questionAsked: z.string().max(1000).optional(),
        topic: z.string().max(120).optional(),
      })
    )
    .max(20)
    .optional(),
});

export async function GET(req: NextRequest) {
  try {
    const user = await getAuthenticatedUser(req);

    const [{ items: entries }, userJobs, userResumes] = await Promise.all([
      BankRepository.listEntries(user.userId, { limit: 100 }),
      db
        .select({
          id: jobs.id,
          title: jobs.title,
          company: jobs.company,
        })
        .from(jobs)
        .where(eq(jobs.userId, user.userId))
        .orderBy(desc(jobs.updatedAt))
        .limit(15),
      db
        .select({
          id: resumeDocuments.id,
          title: resumeDocuments.title,
          jobId: resumeDocuments.jobId,
          updatedAt: resumeDocuments.updatedAt,
        })
        .from(resumeDocuments)
        .where(eq(resumeDocuments.userId, user.userId))
        .orderBy(desc(resumeDocuments.updatedAt))
        .limit(20),
    ]);

    const deterministicKickoff = InterviewChatService.buildDeterministicTurn({
      action: "kickoff",
      mode: "mock_griller",
      entries,
    });

    const focusOptions = entries
      .filter((e) => e.entryType === "project" || e.entryType === "experience")
      .map((e) => ({
        id: e.id,
        entryType: e.entryType,
        title: e.title,
        organization: e.organization || null,
        bulletCount: e.bullets?.length || 0,
      }));

    return apiSuccess({
      focusOptions,
      jobs: userJobs.map((j) => ({
        id: j.id,
        title: j.title,
        company: j.company,
      })),
      resumes: userResumes.map((r) => ({
        id: r.id,
        title: r.title,
        jobId: r.jobId || null,
        updatedAt: r.updatedAt,
      })),
      initialReply: deterministicKickoff,
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await getAuthenticatedUser(req);
    const body = await req.json();
    const parsed = ChatRequestSchema.parse(body);

    const [{ items: entries }, resumeRecord] = await Promise.all([
      BankRepository.listEntries(user.userId, { limit: 100 }),
      parsed.resumeId
        ? ResumeService.getResume(user.userId, parsed.resumeId)
        : Promise.resolve(null),
    ]);

    const effectiveJobId = parsed.jobId || resumeRecord?.document?.jobId || null;
    const jobRows =
      !parsed.customJdText?.trim() && effectiveJobId
        ? await db
            .select({ rawText: jobs.rawText })
            .from(jobs)
            .where(and(eq(jobs.id, effectiveJobId), eq(jobs.userId, user.userId)))
            .limit(1)
        : [];

    const targetJdText = parsed.customJdText?.trim() || jobRows[0]?.rawText || null;
    const resumeDoc =
      (resumeRecord?.latestVersion?.resumeDocJson as unknown as ResumeDoc | undefined) || null;
    const resumeTitle = resumeRecord?.document?.title || null;

    const reply = await InterviewChatService.respond({
      userId: user.userId,
      userEmail: user.email,
      entries,
      action: parsed.action,
      mode: parsed.mode,
      focusEntryId: parsed.focusEntryId || null,
      targetJdText,
      resumeDoc,
      resumeTitle,
      submittedResumeText: parsed.submittedResumeText || null,
      attachedContext: parsed.attachedContext || null,
      userMessage: parsed.userMessage,
      history: parsed.history,
    });

    return apiSuccess({ reply });
  } catch (error) {
    return handleApiError(error);
  }
}
