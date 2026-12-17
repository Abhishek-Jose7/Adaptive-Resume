import { describe, expect, it } from "vitest";
import {
  RoleFitComparisonService,
  personalizeRoleFitText,
} from "@/lib/services/roleFitComparisonService";
import {
  InterviewChatService,
  buildInterviewAlignmentBlueprint,
} from "@/lib/services/interviewChatService";
import { GitHubImportService } from "@/lib/services/githubImportService";
import type { LlmProvider } from "@/lib/ai/providerInterface";
import type { BankEntry } from "@/types/bank";
import type { ResumeDoc } from "@/types/resume";

const SAMPLE_ENTRIES: BankEntry[] = [
  {
    id: "proj_ideos",
    userId: "user_1",
    entryType: "project",
    title: "ideOS — Cross-IDE Continuity Layer",
    organization: null,
    location: null,
    startDate: "2026-01-01",
    endDate: null,
    isCurrent: true,
    descriptionContext: "Node.js | SQLite | MCP | Cloudflare Workers",
    visibility: "public_eligible",
    verificationStatus: "source_verified",
    sortOrder: 0,
    rowVersion: 1,
    createdAt: new Date(),
    updatedAt: new Date(),
    bullets: [
      {
        id: "b_ideos_1",
        userId: "user_1",
        entryId: "proj_ideos",
        text: "Engineered ACID SQLite persistence and MCP stdio orchestration across 13+ AI IDEs with 1,200+ npm downloads.",
        visibility: "public_eligible",
        verificationStatus: "source_verified",
        usagePolicy: "eligible",
        sortOrder: 0,
        rowVersion: 1,
        createdAt: new Date(),
        updatedAt: new Date(),
        facts: [],
      },
    ],
  },
  {
    id: "exp_gdg",
    userId: "user_1",
    entryType: "experience",
    title: "Technical Lead",
    organization: "GDG CRCE",
    location: null,
    startDate: "2026-05-01",
    endDate: null,
    isCurrent: true,
    descriptionContext: null,
    visibility: "public_eligible",
    verificationStatus: "source_verified",
    sortOrder: 1,
    rowVersion: 1,
    createdAt: new Date(),
    updatedAt: new Date(),
    bullets: [
      {
        id: "b_gdg_1",
        userId: "user_1",
        entryId: "exp_gdg",
        text: "Optimized backend throughput with Redis distributed locks holding <500ms p95 latency across 1,500+ participants.",
        visibility: "public_eligible",
        verificationStatus: "source_verified",
        usagePolicy: "eligible",
        sortOrder: 0,
        rowVersion: 1,
        createdAt: new Date(),
        updatedAt: new Date(),
        facts: [],
      },
    ],
  },
  {
    id: "sk_graph",
    userId: "user_1",
    entryType: "skill_group",
    title: "Cloud & Containers",
    organization: null,
    location: null,
    startDate: null,
    endDate: null,
    isCurrent: false,
    descriptionContext: null,
    visibility: "public_eligible",
    verificationStatus: "source_verified",
    sortOrder: 2,
    rowVersion: 1,
    createdAt: new Date(),
    updatedAt: new Date(),
    bullets: [
      {
        id: "b_sk_1",
        userId: "user_1",
        entryId: "sk_graph",
        text: "Cloudflare Workers, Kubernetes",
        visibility: "public_eligible",
        verificationStatus: "source_verified",
        usagePolicy: "eligible",
        sortOrder: 0,
        rowVersion: 1,
        createdAt: new Date(),
        updatedAt: new Date(),
        facts: [],
      },
    ],
  },
];

describe("Second-Person AI Role-Fit Personalization & Active Interview Chat", () => {
  it("converts third-person 'the candidate' and candidate 'their' phrases to direct second-person 'you/your' while preserving company referents", async () => {
    const rawThirdPerson =
      "The candidate demonstrates strong full-stack capabilities, evidenced by ideOS. Their experience with RAG aligns well with Lunar's need to stand up agents against their real and messy data. However, the candidate lacks manufacturing pipelines.";
    const converted = personalizeRoleFitText(rawThirdPerson);

    expect(converted).toContain("You demonstrate strong full-stack capabilities");
    expect(converted).toContain("Your experience with RAG");
    expect(converted).toContain("against their real and messy data");
    expect(converted).toContain("you lack manufacturing pipelines");
    expect(converted).not.toMatch(/\bthe candidate\b/i);

    let capturedPrompt = "";
    const thirdPersonProvider: LlmProvider = {
      name: "groq",
      async generateStructured(input) {
        capturedPrompt = input.systemPrompt;
        return {
          model: "qwen/qwen3.8-27b",
          data: {
            roleTitle: "Forward Deployed Engineer Intern",
            matchScore: 72,
            verdict: "Solid Fit for the Candidate",
            summaryInsight:
              "The candidate demonstrates strong backend work. Their experience with SQLite fits Lunar's pipeline needs against their legacy systems.",
            matchedStrengths: ["The candidate shipped ideOS with 1,200+ downloads"],
            unclearOrMissing: ["No evidence of manufacturing data pipelines"],
          } as any,
        };
      },
    };

    const dual = await RoleFitComparisonService.analyzeBoth(
      "Forward Deployed Engineer Intern working on backend systems and agents.",
      SAMPLE_ENTRIES.map((e) => ({
        id: e.id,
        entryType: e.entryType,
        title: e.title,
        organization: e.organization,
        descriptionContext: e.descriptionContext,
        bullets: e.bullets?.map((b) => ({ text: b.text })),
      })),
      { providerOverride: thirdPersonProvider }
    );

    expect(capturedPrompt).toContain("second person");
    expect(dual.ai.available).toBe(true);
    expect(dual.ai.summaryInsight).toContain("You demonstrate");
    expect(dual.ai.summaryInsight).toContain("Your experience with SQLite");
    expect(dual.ai.summaryInsight).toContain("against their legacy systems");
    expect(dual.ai.matchedSkills[0]).toContain("You shipped ideOS");
  });

  it("proactively generates a Vault-grounded Q&A deck, opening interview probe, and active answer critique", async () => {
    const kickoff = InterviewChatService.buildDeterministicTurn({
      action: "kickoff",
      mode: "mock_griller",
      entries: SAMPLE_ENTRIES,
    });

    expect(kickoff.nextQuestion.question.length).toBeGreaterThan(20);
    expect(kickoff.qaDeck && kickoff.qaDeck.length).toBeGreaterThanOrEqual(2);
    // Unbacked tag-only Kubernetes skill triggers proactive Gap Defense Q&A card
    expect(kickoff.qaDeck?.some((c) => c.category === "Gap Defense" && c.topic === "Kubernetes")).toBe(
      true
    );

    const turnReply = InterviewChatService.buildDeterministicTurn({
      action: "message",
      mode: "mock_griller",
      entries: SAMPLE_ENTRIES,
      userMessage:
        "I used SQLite transactions in ideOS because we needed local ACID writes across concurrent IDE clients without corruption.",
      history: [
        {
          role: "assistant",
          content: kickoff.message,
          questionAsked: kickoff.nextQuestion.question,
          topic: kickoff.nextQuestion.topic,
        },
      ],
    });

    expect(turnReply.evaluation).toBeTruthy();
    expect(turnReply.evaluation!.scoreOutOf10).toBeGreaterThanOrEqual(6);
    expect(turnReply.evaluation!.modelAnswer.length).toBeGreaterThan(20);
    expect(turnReply.nextQuestion.question.length).toBeGreaterThan(15);

    const mockCoachLlm: LlmProvider = {
      name: "groq",
      async generateStructured() {
        return {
          model: "qwen/qwen3.8-27b",
          data: {
            headline: "Mock Griller · ideOS Persistence",
            message: "The candidate gave a strong explanation of local locking.",
            evaluation: {
              verdict: "Strong Answer",
              scoreOutOf10: 8,
              whatWorked: ["You clearly anchored why ACID mattered for concurrent IDE hooks"],
              whatToSharpen: ["Specify how you handle SQLite WAL lock timeouts under bursts"],
              modelAnswer:
                "In ideOS, I built ACID SQLite persistence with explicit transactions across 13+ IDEs so concurrent hooks never corrupt state.",
            },
            nextQuestion: {
              question:
                "How did your Redis distributed locks at GDG CRCE behave when a worker stalled mid-request?",
              topic: "Redis Locks",
              whyAsked: "Probes real distributed concurrency edge cases.",
              hint: "Focus on lock TTLs, idempotency, and <500ms p95 budget.",
            },
            talkingPoints: ["ACID SQLite persistence", "1,200+ npm downloads"],
            suggestedReplies: ["Show me a model STAR answer", "Grill me harder"],
          } as any,
        };
      },
    };

    const aiTurn = await InterviewChatService.respond({
      entries: SAMPLE_ENTRIES,
      action: "message",
      mode: "mock_griller",
      userMessage: "I used explicit SQLite transactions to avoid partial writes across hooks.",
      providerOverride: mockCoachLlm,
    });

    expect(aiTurn.source).toBe("ai_grounded");
    expect(aiTurn.providerLabel).toBe("AI · Groq (qwen/qwen3.8-27b)");
    expect(aiTurn.message).toContain("You gave a strong explanation");
    expect(aiTurn.evaluation?.scoreOutOf10).toBe(8);
    expect(aiTurn.nextQuestion.question).toContain("Redis distributed locks");
  });

  it("strips duplicate embedded questions from message and grounds prompts cleanly in attached README / repo notes", async () => {
    expect(GitHubImportService.parseGitHubRepoSlug("https://github.com/abhishek/ideos.git")).toEqual({
      owner: "abhishek",
      repo: "ideos",
    });
    expect(GitHubImportService.parseGitHubRepoSlug("abhishek/nyaaya-ai")).toEqual({
      owner: "abhishek",
      repo: "nyaaya-ai",
    });
    expect(GitHubImportService.parseGitHubRepoSlug("http://169.254.169.254/latest/meta-data")).toBeNull();

    let capturedPayload: any = null;
    let capturedPrompt = "";
    const capturingProvider: LlmProvider = {
      name: "groq",
      async generateStructured(input) {
        capturedPayload = input.userPayload;
        capturedPrompt = input.systemPrompt;
        return {
          model: "qwen/qwen3.8-27b",
          data: {
            headline: "Deep Context · ideOS",
            message:
              "Good context loaded. How did you handle JSON-RPC stdio buffering across IDEs?",
            evaluation: null,
            nextQuestion: {
              question: "Walk through how your SQLite WAL transaction wrapper prevents write lock contention in ideOS.",
              topic: "SQLite WAL",
              whyAsked: "Verifies real persistence internals from README.",
              hint: "Reference your lock retry backoff and checkpoint threshold.",
            },
            talkingPoints: ["README Excerpt", "SQLite WAL"],
            suggestedReplies: ["Show me a model STAR answer"],
          } as any,
        };
      },
    };

    const withContextReply = await InterviewChatService.respond({
      entries: SAMPLE_ENTRIES,
      action: "kickoff",
      mode: "system_design",
      focusEntryId: "proj_ideos",
      attachedContext: "GitHub Repository: abhishek/ideos\nREADME Excerpt: Uses SQLite WAL mode with MCP stdio JSON-RPC framing.",
      providerOverride: capturingProvider,
    });

    expect(capturedPrompt).toContain("DEEP PROJECT CONTEXT ATTACHED");
    expect(capturedPayload.attachedProjectImplementationContext).toContain("SQLite WAL mode");
    expect(withContextReply.message).toBe("Good context loaded.");
    expect(withContextReply.message).not.toContain("?");
    expect(withContextReply.nextQuestion.question).toContain("SQLite WAL");

    // Without attached context, prompt must instruct honest bullet-only discovery rather than fabricating code details
    await InterviewChatService.respond({
      entries: SAMPLE_ENTRIES,
      action: "kickoff",
      mode: "mock_griller",
      focusEntryId: "proj_ideos",
      attachedContext: null,
      providerOverride: capturingProvider,
    });
    expect(capturedPrompt).toContain("HONEST GROUNDING WHEN ONLY RESUME BULLETS EXIST");
    expect(capturedPayload.attachedProjectImplementationContext).toBeNull();
  });

  it("links generated ResumeDoc OR uploaded resume text with target JD requirements, project hooks, and unprinted Vault details", async () => {
    const generatedDoc: ResumeDoc = {
      schemaVersion: 1,
      documentId: "doc_gen_1",
      versionId: "ver_1",
      profile: {
        name: "Abhishek",
        headline: "Backend & AI Engineer",
        links: [],
      },
      sections: [],
      template: { id: "classic-ats", version: "1.0", theme: {} },
      page: { size: "A4", targetPages: 1 },
      metadata: { createdAt: new Date().toISOString() },
      projects: [
        {
          id: "proj_gen_1",
          name: "ideOS — Cross-IDE Continuity Layer",
          bullets: [
            {
              id: "gb_1",
              text: "Built cross-IDE MCP workflow handoff orchestration across AI developer editors.",
              provenance: "ai-rewrite",
              sourceBulletIds: ["b_ideos_1"],
              sourceFactIds: [],
              validatorStatus: "passed",
            },
          ],
        },
      ],
      experience: [],
      education: [],
      skills: [],
    };

    const targetJd =
      "Hiring a Backend & AI Engineer to build reliable MCP developer tooling, optimize distributed Redis caching, and expose federated GraphQL APIs in production.";

    const docBlueprint = buildInterviewAlignmentBlueprint({
      entries: SAMPLE_ENTRIES,
      targetJdText: targetJd,
      resumeDoc: generatedDoc,
      resumeTitle: "Acme Backend & AI Resume",
    });

    expect(docBlueprint.hasSubmittedResume).toBe(true);
    expect(docBlueprint.hasJd).toBe(true);
    expect(docBlueprint.resumeLabel).toBe("Acme Backend & AI Resume");
    expect(docBlueprint.projectLinks[0].title).toContain("ideOS");
    expect(docBlueprint.projectLinks[0].matchedJdSkills).toContain("MCP");
    // Pulls deeper bullet stored in Vault even when excluded/compressed on the generated PDF
    expect(
      docBlueprint.projectLinks[0].extraVaultHooks.some((h) => h.includes("1,200+ npm downloads"))
    ).toBe(true);

    const mcpReq = docBlueprint.jdRequirementLinks.find((r) => r.skill === "MCP");
    const redisReq = docBlueprint.jdRequirementLinks.find((r) => r.skill === "Redis");
    const graphqlReq = docBlueprint.jdRequirementLinks.find((r) => r.skill === "GraphQL");
    expect(mcpReq?.status).toBe("on_resume");
    expect(redisReq?.status).toBe("in_vault_only");
    expect(graphqlReq?.status).toBe("gap");

    // Also verify external uploaded/pasted resume text (separate from Vault) pairs cleanly with a JD
    const uploadedResumeText = [
      "PROJECTS",
      "Clinical Triage Copilot | Python, RAG, PostgreSQL",
      "- Built retrieval pipeline using RAG over hospital protocols with PostgreSQL pgvector indexing.",
      "Order Reconciliation Service | Node.js, TypeScript, Redis",
      "- Reduced webhook retry latency with Redis distributed locking across worker queues.",
    ].join("\n");

    const aiPayloadCapture: Record<string, any> = {};
    const mockProvider: LlmProvider = {
      name: "anthropic",
      async generateStructured(input) {
        aiPayloadCapture.systemPrompt = input.systemPrompt;
        aiPayloadCapture.userPayload = input.userPayload;
        return {
          model: "claude-sonnet-4-20250514",
          data: {
            headline: "Submitted Resume · Backend Prep",
            message: "Your Clinical Triage Copilot connects directly to the JD's RAG requirement.",
            evaluation: null,
            nextQuestion: {
              question:
                "On Clinical Triage Copilot, how did you evaluate RAG accuracy before surfacing recommendations?",
              topic: "RAG",
              whyAsked: "Connects your submitted resume project directly to JD AI needs.",
              hint: "Walk through retrieval filtering and precision checks.",
            },
            talkingPoints: ["Clinical Triage Copilot", "RAG + PostgreSQL"],
            suggestedReplies: ["Give me a model STAR answer"],
          } as any,
        };
      },
    };

    const reply = await InterviewChatService.respond({
      entries: SAMPLE_ENTRIES,
      action: "kickoff",
      mode: "mock_griller",
      targetJdText:
        "Looking for an engineer experienced with RAG, PostgreSQL, Redis, and Docker.",
      submittedResumeText: uploadedResumeText,
      resumeTitle: "sent-to-healthco.pdf",
      providerOverride: mockProvider,
    });

    expect(aiPayloadCapture.systemPrompt).toContain("SUBMITTED RESUME");
    expect(aiPayloadCapture.userPayload.submittedResumeForThisCompany.resumeLabel).toBe(
      "sent-to-healthco.pdf"
    );
    expect(reply.alignmentMap?.hasSubmittedResume).toBe(true);
    expect(reply.alignmentMap?.projectLinks.length).toBeGreaterThanOrEqual(2);
    expect(
      reply.alignmentMap?.projectLinks.some((p) => p.title.includes("Clinical Triage Copilot"))
    ).toBe(true);
  });
});
