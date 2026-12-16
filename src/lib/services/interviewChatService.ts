import { z } from "zod";
import { ProviderFactory } from "@/lib/ai/providerFactory";
import type { LlmProvider } from "@/lib/ai/providerInterface";
import { CredentialService } from "./credentialService";
import type { BankEntry } from "@/types/bank";
import { personalizeRoleFitText } from "@/lib/services/roleFitComparisonService";
import { ROLE_FIT_TAXONOMY, extractRoleTitleFromJd } from "@/lib/scoring/roleFitInsight";

export type InterviewChatMode = "mock_griller" | "active_qa" | "system_design";
export type InterviewChatAction = "kickoff" | "message" | "hint" | "model_answer" | "next_question";

export interface InterviewChatHistoryTurn {
  role: "user" | "assistant";
  content: string;
  questionAsked?: string;
  topic?: string;
}

export interface InterviewQaCard {
  id: string;
  category: "Technical Deep-Dive" | "System Architecture" | "Behavioral (STAR)" | "Gap Defense";
  topic: string;
  sourceTitle: string;
  difficulty: "Core" | "Senior Probe" | "Curveball";
  question: string;
  whyInterviewerAsks: string;
  sampleAnswer: string;
  followUpProbe: string;
}

export interface InterviewEvaluation {
  verdict: "Strong Answer" | "Solid Base · Needs Sharpening" | "Needs Concrete Proof";
  scoreOutOf10: number;
  whatWorked: string[];
  whatToSharpen: string[];
  modelAnswer: string;
}

export interface InterviewCoachReply {
  providerLabel: string;
  modelName: string | null;
  source: "ai_grounded" | "deterministic_fallback";
  headline: string;
  message: string;
  evaluation?: InterviewEvaluation | null;
  nextQuestion: {
    question: string;
    topic: string;
    whyAsked: string;
    hint: string;
  };
  talkingPoints: string[];
  suggestedReplies: string[];
  qaDeck?: InterviewQaCard[];
}

const LlmCoachReplySchema = z.object({
  headline: z.string().min(3).max(160),
  message: z.string().min(10).max(2400),
  evaluation: z
    .object({
      verdict: z
        .enum(["Strong Answer", "Solid Base · Needs Sharpening", "Needs Concrete Proof"])
        .catch("Solid Base · Needs Sharpening"),
      scoreOutOf10: z.coerce.number().min(1).max(10).catch(7),
      whatWorked: z.array(z.string()).max(5).default([]),
      whatToSharpen: z.array(z.string()).max(5).default([]),
      modelAnswer: z.string().min(10).max(1800),
    })
    .nullable()
    .optional(),
  nextQuestion: z.object({
    question: z.string().min(8).max(600),
    topic: z.string().min(2).max(100),
    whyAsked: z.string().min(4).max(300),
    hint: z.string().min(4).max(400),
  }),
  talkingPoints: z.array(z.string()).max(6).default([]),
  suggestedReplies: z.array(z.string()).max(6).default([]),
  qaDeck: z
    .array(
      z.object({
        id: z.string().min(1).max(60).optional(),
        category: z
          .enum(["Technical Deep-Dive", "System Architecture", "Behavioral (STAR)", "Gap Defense"])
          .catch("Technical Deep-Dive"),
        topic: z.string().min(2).max(80),
        sourceTitle: z.string().min(2).max(120),
        difficulty: z.enum(["Core", "Senior Probe", "Curveball"]).catch("Core"),
        question: z.string().min(8).max(400),
        whyInterviewerAsks: z.string().min(4).max(260),
        sampleAnswer: z.string().min(10).max(1500),
        followUpProbe: z.string().min(6).max(300),
      })
    )
    .max(8)
    .optional(),
});

function formatAiProviderLabel(providerName: string, modelName?: string | null): string {
  const model = (modelName || "").trim();
  if (!model) return `AI · ${providerName}`;
  const lower = model.toLowerCase();
  if (lower.includes(":free") || lower.startsWith("openrouter/")) {
    return `AI · OpenRouter (${model})`;
  }
  if (providerName.toLowerCase() === "groq") return `AI · Groq (${model})`;
  if (providerName.toLowerCase() === "openrouter") return `AI · OpenRouter (${model})`;
  if (providerName.toLowerCase() === "gemini") return `AI · Gemini (${model})`;
  return `AI · ${providerName} (${model})`;
}

function shortEntryName(entry: BankEntry): string {
  return (entry.title || "Your work").split(/\s+[—–-]\s+/)[0].trim();
}

function sanitizeCoachLeadMessage(rawMessage: string, fallbackLead: string): string {
  const clean = personalizeRoleFitText(rawMessage).replace(/\s+/g, " ").trim();
  if (!clean) return fallbackLead;
  // Remove embedded question sentences so the user only sees ONE clear question inside nextQuestion.question
  const sentences = clean.split(/(?<=[.!?])\s+/);
  const nonQuestionSentences = sentences.filter((s) => !s.includes("?"));
  const joined = nonQuestionSentences.join(" ").trim();
  return joined.length >= 12 ? joined : fallbackLead;
}

function extractEntryMetrics(entry: BankEntry): string[] {
  const metrics: string[] = [];
  const texts = [
    entry.descriptionContext || "",
    ...(entry.bullets || []).map((b) => b.text),
    ...(entry.facts || []).map((f) => f.valueText),
    ...(entry.bullets || []).flatMap((b) => (b.facts || []).map((f) => f.valueText)),
  ];
  for (const t of texts) {
    const matches =
      t.match(/(?:<\s*)?\d[\d,.]*\+?\s*(?:ms|s|%|x|k|m|downloads|users|clones|stars|participants|teams|ides|days|months)/gi) ||
      [];
    for (const m of matches) {
      const clean = m.trim();
      if (clean && !metrics.includes(clean)) metrics.push(clean);
    }
  }
  return metrics.slice(0, 6);
}

function extractEntryTools(entry: BankEntry): string[] {
  const blob = [
    entry.title,
    entry.descriptionContext || "",
    ...(entry.bullets || []).map((b) => b.text),
  ].join(" \n ");

  const found: string[] = [];
  for (const rule of ROLE_FIT_TAXONOMY) {
    if (rule.pattern.test(blob) && !found.includes(rule.canonical)) {
      found.push(rule.canonical);
    }
  }
  return found.slice(0, 6);
}

function isSubstantiveBullet(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  if (!trimmed.includes("|")) return true;
  const segments = trimmed.split("|").map((s) => s.trim()).filter(Boolean);
  return !(segments.length >= 2 && segments.every((seg) => seg.split(/\s+/).length <= 3));
}

function buildProbeForBullet(entry: BankEntry, bulletText: string, tools: string[]): {
  question: string;
  whyAsked: string;
  followUpProbe: string;
  sampleAnswer: string;
  difficulty: "Core" | "Senior Probe" | "Curveball";
  category: InterviewQaCard["category"];
} {
  const name = shortEntryName(entry);
  const metrics = extractEntryMetrics(entry);
  const lower = `${entry.title} ${entry.descriptionContext || ""} ${bulletText}`.toLowerCase();

  if (/\b(redis|lock|throughput|p95|latency|concurrency)\b/i.test(lower)) {
    return {
      category: "System Architecture",
      difficulty: "Senior Probe",
      question: `In ${name}, you wrote "${bulletText}". What race condition were you solving, how did Redis lock expiry/fencing prevent deadlocks or double execution, and how did you verify the latency improvement?`,
      whyAsked: "Tests real distributed concurrency judgment rather than keyword dropping.",
      followUpProbe: "What happens if the worker pauses past the Redis TTL right before committing to the DB?",
      sampleAnswer: `In ${name}, we were protecting critical request paths from concurrent double-writes while keeping tail latency low. Specifically, ${bulletText} Moving coordination cleanly with bounded lock lifetimes and indexing bottlenecks kept p95 latency well within target${metrics.length ? ` (${metrics[0]})` : ""}.`,
    };
  }

  if (/\b(sqlite|acid|postgres|postgresql|prisma|d1|database)\b/i.test(lower)) {
    return {
      category: "Technical Deep-Dive",
      difficulty: "Senior Probe",
      question: `On ${name}, walk me through your persistence layer (${bulletText}). Why did you choose that storage model, how did you preserve transactional integrity under concurrent operations, and when would it stop scaling?`,
      whyAsked: "Checks storage trade-offs, locking/isolation behavior, and scaling limits.",
      followUpProbe: "At 100x write concurrency, what exact migration or partitioning bottleneck hits first?",
      sampleAnswer: `For ${name}, predictability and transactional integrity mattered first: ${bulletText} Using explicit transactions/ACID guarantees kept state consistent across rapid updates without corrupting records${metrics.length ? `, supporting ${metrics.join(", ")}` : ""}.`,
    };
  }

  if (/\b(rag|embeddings?|llm|groq|agent|mcp|json-rpc|prompt)\b/i.test(lower)) {
    return {
      category: "Technical Deep-Dive",
      difficulty: "Senior Probe",
      question: `Walk me through ${name}: "${bulletText}". What happened when retrieval returned noisy context or the model drifted/hallucinated, and how did you verify answer quality cleanly?`,
      whyAsked: "Evaluates production AI engineering: context failure modes, evals, and deterministic guardrails.",
      followUpProbe: "If you had to add an automated eval harness for that pipeline tomorrow, what 3 failure modes would you test first?",
      sampleAnswer: `In ${name}, I grounded generation on retrieved context rather than raw model memory: ${bulletText} Keeping inputs structured and constraining outputs to verified retrieved sources reduced drift${tools.length ? ` across ${tools.slice(0, 4).join(", ")}` : ""}.`,
    };
  }

  if (/\b(1,?\d{3}\+|participants|teams|hackathon|unplug|club|council)\b/i.test(lower)) {
    return {
      category: "Behavioral (STAR)",
      difficulty: "Core",
      question: `Tell me about handling ambiguity and operational scale in ${name} (${bulletText}). What broke right before or during launch, and how did you make trade-offs under live user pressure?`,
      whyAsked: "Tests ownership under ambiguity, communication, and execution speed.",
      followUpProbe: "Looking back, which single technical bottleneck would you redesign before the next cohort?",
      sampleAnswer: `At ${name}, we had to ship reliable event workflows for live student teams under tight deadlines: ${bulletText} Focusing on reliability for the critical path first let us absorb peak traffic cleanly.`,
    };
  }

  return {
    category: entry.entryType === "experience" ? "Behavioral (STAR)" : "Technical Deep-Dive",
    difficulty: "Core",
    question: `Walk me through ${name}: "${bulletText}". What was the hardest technical or product trade-off you had to make yourself, and how did you validate it worked?`,
    whyAsked: "Separates personal engineering ownership from passive project descriptions.",
    followUpProbe: "What single assumption in your first design turned out wrong once real users hit it?",
    sampleAnswer: `In ${name}, I focused directly on shipping working end-to-end behavior: ${bulletText}${metrics.length ? ` The measurable result included ${metrics.join(", ")}.` : ""}`,
  };
}

export class InterviewChatService {
  /**
   * Builds a prioritized Q&A prep deck strictly from the user's Career Vault
   * (plus optional target JD), usable instantly without waiting on an external LLM.
   */
  static buildDeterministicQaDeck(params: {
    entries: BankEntry[];
    focusEntryId?: string | null;
    targetJdText?: string | null;
    mode?: InterviewChatMode;
  }): InterviewQaCard[] {
    const nonProfile = params.entries.filter(
      (e) => e.entryType !== "profile" && e.entryType !== "education"
    );
    const workEntries = nonProfile.filter(
      (e) => e.entryType === "project" || e.entryType === "experience"
    );
    const skillGroups = nonProfile.filter(
      (e) => e.entryType === "skill_group" || (e.entryType as string) === "skill"
    );

    const focused = params.focusEntryId
      ? workEntries.filter((e) => e.id === params.focusEntryId)
      : workEntries;
    const orderedWork = focused.length > 0 ? focused : workEntries;

    const deck: InterviewQaCard[] = [];
    for (const entry of orderedWork.slice(0, 6)) {
      const bullets = (entry.bullets || []).filter((b) => isSubstantiveBullet(b.text));
      const topBullet = bullets[0]?.text || entry.descriptionContext || entry.title;
      const tools = extractEntryTools(entry);
      const probe = buildProbeForBullet(entry, topBullet, tools);

      deck.push({
        id: `qa_${entry.id}`,
        category: probe.category,
        topic: tools[0] || shortEntryName(entry),
        sourceTitle: shortEntryName(entry),
        difficulty: probe.difficulty,
        question: probe.question,
        whyInterviewerAsks: probe.whyAsked,
        sampleAnswer: probe.sampleAnswer,
        followUpProbe: probe.followUpProbe,
      });

      // Add a second system-design / edge-case probe for entries with multiple bullets when focused
      if (params.focusEntryId && bullets.length > 1) {
        const secondProbe = buildProbeForBullet(entry, bullets[1].text, tools);
        deck.push({
          id: `qa_${entry.id}_2`,
          category: "System Architecture",
          topic: tools[1] || "Architecture & Trade-offs",
          sourceTitle: shortEntryName(entry),
          difficulty: "Curveball",
          question: secondProbe.question,
          whyInterviewerAsks: secondProbe.whyAsked,
          sampleAnswer: secondProbe.sampleAnswer,
          followUpProbe: secondProbe.followUpProbe,
        });
      }
    }

    // Spot tag-only skills without bullet evidence -> proactive gap defense Q&A
    const workText = workEntries
      .flatMap((e) => [e.descriptionContext || "", ...(e.bullets || []).map((b) => b.text)])
      .join(" \n ");
    for (const sg of skillGroups.slice(0, 2)) {
      const listed = (sg.bullets || [])
        .flatMap((b) => b.text.split(/[,|;\n]+/))
        .map((s) => s.replace(/^[^:]+:/, "").trim())
        .filter((s) => s.length >= 2);
      const unbacked = listed.find(
        (skill) => !new RegExp(`\\b${skill.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(workText)
      );
      if (unbacked) {
        deck.push({
          id: `qa_gap_${unbacked.toLowerCase().replace(/\W+/g, "_")}`,
          category: "Gap Defense",
          topic: unbacked,
          sourceTitle: `${sg.title} (Tag without bullet story)`,
          difficulty: "Curveball",
          question: `You list "${unbacked}" under ${sg.title}, yet none of your main project bullets highlight it in depth. Where have you actually used it, and what can you build with it cleanly vs. where are you still ramping up?`,
          whyInterviewerAsks: "Interviewers routinely audit skills sections to catch resume padding.",
          sampleAnswer: `I've used ${unbacked} in coursework and exploratory work rather than as the centerpiece of my flagship production projects yet — I can explain its core concepts cleanly, and my deeper shipped work is in ${orderedWork[0] ? shortEntryName(orderedWork[0]) : "my main Vault projects"}.`,
          followUpProbe: `Pick one project you built without ${unbacked} — would adding ${unbacked} actually help or over-complicate it?`,
        });
        break;
      }
    }

    if (params.targetJdText && params.targetJdText.trim().length > 20) {
      const jdTitle = extractRoleTitleFromJd(params.targetJdText);
      const jdRules = ROLE_FIT_TAXONOMY.filter((r) => r.pattern.test(params.targetJdText!));
      const missingRule = jdRules.find((r) => !r.pattern.test(workText));
      if (missingRule) {
        deck.push({
          id: `qa_jd_gap_${missingRule.canonical.toLowerCase().replace(/\W+/g, "_")}`,
          category: "Gap Defense",
          topic: missingRule.canonical,
          sourceTitle: `${jdTitle} JD Gap`,
          difficulty: "Curveball",
          question: `This ${jdTitle} role asks for ${missingRule.canonical}, which isn't strongly evidenced in your main Vault bullets yet. How would you handle that on day one without pretending prior expertise?`,
          whyInterviewerAsks: "Tests intellectual honesty and how quickly you bridge unrecorded role requirements.",
          sampleAnswer: `I haven't shipped ${missingRule.canonical} directly in production yet, so I'd ramp up systematically from the patterns I already proved in ${orderedWork[0] ? shortEntryName(orderedWork[0]) : "my backend and AI builds"}—starting by scoping a minimal verifiable harness with the team.`,
          followUpProbe: `Give a concrete example from your Vault where you picked up an unfamiliar stack fast under deadline.`,
        });
      }
    }

    // Reorder deck according to interview mode
    if (params.mode === "system_design") {
      deck.sort((a, b) =>
        (a.category === "System Architecture" ? 0 : 1) - (b.category === "System Architecture" ? 0 : 1)
      );
    }

    return deck.slice(0, 6);
  }

  /**
   * Builds deterministic coaching response when external AI is offline/unavailable
   * or for instant zero-latency kickoff fallback.
   */
  static buildDeterministicTurn(params: {
    action: InterviewChatAction;
    mode: InterviewChatMode;
    entries: BankEntry[];
    focusEntryId?: string | null;
    targetJdText?: string | null;
    userMessage?: string;
    history?: InterviewChatHistoryTurn[];
  }): InterviewCoachReply {
    const deck = this.buildDeterministicQaDeck({
      entries: params.entries,
      focusEntryId: params.focusEntryId,
      targetJdText: params.targetJdText,
      mode: params.mode,
    });

    const workEntries = params.entries.filter(
      (e) => e.entryType === "project" || e.entryType === "experience"
    );
    const focusEntry = params.focusEntryId
      ? workEntries.find((e) => e.id === params.focusEntryId) || workEntries[0]
      : workEntries[0];

    const askedSet = new Set(
      (params.history || [])
        .map((h) => h.questionAsked?.trim().toLowerCase())
        .filter((q): q is string => Boolean(q))
    );
    const remainingDeck = deck.filter((d) => !askedSet.has(d.question.trim().toLowerCase()));
    const nextCard = remainingDeck[0] || deck[0];

    if (deck.length === 0 || !nextCard) {
      return {
        providerLabel: "Active Vault Coach (Deterministic)",
        modelName: "vault-coach-deterministic-v1",
        source: "deterministic_fallback",
        headline: "Add Vault Evidence to Unlock Live Grilling",
        message:
          "Your Career Vault needs at least one project or experience entry before I can drill you on architecture, metrics, and trade-offs. Add a project in Career Vault and come straight back here.",
        nextQuestion: {
          question: "Which project are you building right now that you want on your resume first?",
          topic: "Vault Setup",
          whyAsked: "Once even one project is saved with concrete actions, we can drill real interview follow-ups.",
          hint: "Mention what problem it solves, your tech stack, and one concrete result or constraint.",
        },
        talkingPoints: ["Add 1–2 flagship projects with specific numbers or architectural choices."],
        suggestedReplies: ["How should I frame a class/hackathon project for interviews?"],
        qaDeck: [],
      };
    }

    const focusLabel = params.focusEntryId && focusEntry ? shortEntryName(focusEntry) : "Your Career Vault";
    const jdTitle =
      params.targetJdText && params.targetJdText.trim().length > 20
        ? extractRoleTitleFromJd(params.targetJdText)
        : null;
    const headline = jdTitle
      ? `${jdTitle} Prep · ${focusLabel}`
      : `Active Prep · ${focusLabel}`;

    const focusTalkingPoints = (focusEntry?.bullets || [])
      .filter((b) => isSubstantiveBullet(b.text))
      .slice(0, 3)
      .map((b) => b.text);
    const talkingPoints =
      focusTalkingPoints.length > 0
        ? focusTalkingPoints
        : [`Highlight concrete scope and engineering trade-offs from ${shortEntryName(focusEntry!)}.`];

    const suggestedReplies = [
      "Give me a model STAR answer",
      "Grill me harder on failure modes",
      "Ask a behavioral curveball next",
      workEntries.length > 1 ? "Switch focus to another project" : "Review my weak-spot skills",
    ];

    if (params.action === "kickoff") {
      const topHooks = workEntries
        .slice(0, 3)
        .map((e) => shortEntryName(e))
        .join(", ");
      const modeIntro =
        params.mode === "system_design"
          ? "Skipping warm-ups and jumping straight into architecture bottlenecks."
          : params.mode === "active_qa"
            ? "Here is your opening Q&A drill grounded in your Vault."
            : "Answer the prompt below directly — I'll score it and fire follow-ups.";

      return {
        providerLabel: "Active Vault Coach (Deterministic)",
        modelName: "vault-coach-deterministic-v1",
        source: "deterministic_fallback",
        headline,
        message: `Loaded your Vault (${topHooks}${jdTitle ? ` for ${jdTitle}` : ""}). ${modeIntro}`,
        nextQuestion: {
          question: nextCard.question,
          topic: nextCard.topic,
          whyAsked: nextCard.whyInterviewerAsks,
          hint: nextCard.followUpProbe,
        },
        talkingPoints,
        suggestedReplies,
        qaDeck: deck,
      };
    }

    const userMsg = (params.userMessage || "").trim();
    const lastAssistantTurn = [...(params.history || [])]
      .reverse()
      .find((t) => t.role === "assistant" && t.questionAsked);
    const matchingCard =
      deck.find((d) => d.question.trim() === lastAssistantTurn?.questionAsked?.trim()) || deck[0];

    if (params.action === "model_answer" || /\b(model answer|sample answer|how should i explain|show answer)\b/i.test(userMsg)) {
      return {
        providerLabel: "Active Vault Coach (Deterministic)",
        modelName: "vault-coach-deterministic-v1",
        source: "deterministic_fallback",
        headline,
        message: `Here is how you can deliver a tight, credible answer using only facts from your Vault — then let's immediately test whether you can defend the follow-up.`,
        evaluation: {
          verdict: "Strong Answer",
          scoreOutOf10: 8,
          whatWorked: [
            `Anchors directly in ${matchingCard.sourceTitle}`,
            "Keeps scope concrete and truthful without overclaiming",
          ],
          whatToSharpen: [
            "Deliver it aloud in under 45 seconds before pausing for follow-up questions",
          ],
          modelAnswer: matchingCard.sampleAnswer,
        },
        nextQuestion: {
          question: matchingCard.followUpProbe || nextCard.question,
          topic: nextCard.topic,
          whyAsked: "Follow-up pressure test — interviewers always probe 1 level deeper after a good summary.",
          hint: matchingCard.sampleAnswer.slice(0, 140),
        },
        talkingPoints,
        suggestedReplies,
      };
    }

    if (params.action === "hint") {
      return {
        providerLabel: "Active Vault Coach (Deterministic)",
        modelName: "vault-coach-deterministic-v1",
        source: "deterministic_fallback",
        headline,
        message: `Don't try to recite everything at once — open with the engineering bottleneck in ${matchingCard.sourceTitle}, explain the concrete choice you made, and finish with the verified outcome. Give it a shot:`,
        nextQuestion: {
          question: matchingCard.question,
          topic: matchingCard.topic,
          whyAsked: matchingCard.whyInterviewerAsks,
          hint: `Anchor points: ${talkingPoints[0] || matchingCard.sampleAnswer}`,
        },
        talkingPoints,
        suggestedReplies,
      };
    }

    // User answered the previous question -> critique actively & fire next question
    const wordCount = userMsg.split(/\s+/).filter(Boolean).length;
    const hasNumbersOrPerf = /\b\d+|p95|latency|ms|acid|trade[- ]?off|bottleneck|lock|index|fallback\b/i.test(userMsg);
    const hasReasonOrWhy = /\bbecause|so that|instead of|trade[- ]?off|versus|prevent|avoid|chosen\b/i.test(userMsg);

    const scoreOutOf10 =
      wordCount < 12
        ? 4
        : hasNumbersOrPerf && hasReasonOrWhy && wordCount >= 28
          ? 8
          : hasNumbersOrPerf || hasReasonOrWhy
            ? 7
            : 5;

    const verdict: InterviewEvaluation["verdict"] =
      scoreOutOf10 >= 8
        ? "Strong Answer"
        : scoreOutOf10 >= 6
          ? "Solid Base · Needs Sharpening"
          : "Needs Concrete Proof";

    const whatWorked: string[] = [];
    if (wordCount >= 18) whatWorked.push("You addressed the prompt directly instead of staying vague.");
    if (hasNumbersOrPerf) whatWorked.push("You brought in concrete system behavior, metrics, or technical constraints.");
    if (hasReasonOrWhy) whatWorked.push("You explained the engineering 'why' / trade-off behind your choice.");
    if (whatWorked.length === 0) whatWorked.push("Good initial direction to build from.");

    const whatToSharpen: string[] = [];
    if (!hasReasonOrWhy) {
      whatToSharpen.push("State WHY you rejected the obvious simpler alternative and what trade-off you accepted.");
    }
    if (!hasNumbersOrPerf) {
      whatToSharpen.push("Anchor the end with a concrete verification signal, constraint, or metric from your Vault.");
    }
    if (wordCount < 20) {
      whatToSharpen.push("Expand slightly into Situation → Concrete Mechanism → Measurable Outcome (about 30–45s spoken).");
    }
    if (whatToSharpen.length === 0) {
      whatToSharpen.push("Be ready to defend failure recovery at 10x traffic next.");
    }

    const followUp =
      scoreOutOf10 < 7 && matchingCard.followUpProbe && !askedSet.has(matchingCard.followUpProbe.toLowerCase())
        ? {
            question: matchingCard.followUpProbe,
            topic: matchingCard.topic,
            whyAsked: "Follow-up pressure check to pull out the concrete mechanism an interviewer expects.",
            hint: talkingPoints[0] || matchingCard.sampleAnswer,
          }
        : {
            question: nextCard.question,
            topic: nextCard.topic,
            whyAsked: nextCard.whyInterviewerAsks,
            hint: nextCard.followUpProbe,
          };

    return {
      providerLabel: "Active Vault Coach (Deterministic)",
      modelName: "vault-coach-deterministic-v1",
      source: "deterministic_fallback",
      headline,
      message:
        scoreOutOf10 >= 8
          ? "Sharp answer — you hit the technical reasoning clearly. Let's push one notch deeper with a real interviewer follow-up."
          : "You've got the core idea, though a senior interviewer will press you on the exact failure mode and measurable proof. Tighten it with the sample framing below, then tackle the next prompt:",
      evaluation: {
        verdict,
        scoreOutOf10,
        whatWorked,
        whatToSharpen,
        modelAnswer: matchingCard.sampleAnswer,
      },
      nextQuestion: followUp,
      talkingPoints,
      suggestedReplies,
    };
  }

  /**
   * Runs an active interview prep coaching turn powered by the user's configured
   * reasoning LLM (Groq / OpenRouter), strictly grounded in Career Vault facts,
   * with instant deterministic fallback if offline or rate-limited.
   */
  static async respond(params: {
    userId?: string;
    userEmail?: string | null;
    entries: BankEntry[];
    action: InterviewChatAction;
    mode: InterviewChatMode;
    focusEntryId?: string | null;
    targetJdText?: string | null;
    attachedContext?: string | null;
    userMessage?: string;
    history?: InterviewChatHistoryTurn[];
    providerOverride?: LlmProvider;
    timeoutMs?: number;
  }): Promise<InterviewCoachReply> {
    const baseline = this.buildDeterministicTurn({
      action: params.action,
      mode: params.mode,
      entries: params.entries,
      focusEntryId: params.focusEntryId,
      targetJdText: params.targetJdText,
      userMessage: params.userMessage,
      history: params.history,
    });

    const vaultDigest = params.entries
      .filter((e) => e.entryType !== "profile")
      .map((e) => ({
        id: e.id,
        type: e.entryType,
        title: e.title,
        org: e.organization || undefined,
        context: e.descriptionContext || undefined,
        bullets: (e.bullets || []).map((b) => b.text),
      }));

    if (vaultDigest.length === 0) {
      return baseline;
    }

    const provider =
      params.providerOverride ||
      (params.userId
        ? await CredentialService.resolveUserPreferredProvider(
            params.userId,
            "reasoning",
            params.userEmail
          )
        : ProviderFactory.getReasoningProvider(undefined, undefined, params.userEmail));
    const isLocalProvider =
      provider.name === "local-deterministic" || provider.name === "local_deterministic";
    if (isLocalProvider) {
      return baseline;
    }

    const focusEntry = params.focusEntryId
      ? params.entries.find((e) => e.id === params.focusEntryId)
      : null;

    const timeoutMs = params.timeoutMs ?? 12000;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const hasDeepContext = Boolean(params.attachedContext && params.attachedContext.trim().length > 20);

    try {
      const llmPromise = provider.generateStructured<z.infer<typeof LlmCoachReplySchema>>({
        task: "interview_chat",
        systemPrompt: [
          "You are an ACTIVE, sharp senior engineering interviewer and interview coach running interactive preparation grounded strictly in the user's verified Career Vault.",
          "CRITICAL RULES:",
          "1. BE ACTIVE, NOT PASSIVE: Never ask 'what do you want to work on?'. Always lead with a concrete engineering/behavioral probe tied directly to their Vault.",
          "2. ONE SINGLE CLEAR QUESTION PER TURN: Put 1-2 short sentences of coaching setup or feedback inside `message` with ZERO question marks (`?`). Put the ONLY interview question cleanly in `nextQuestion.question` (1-2 sharp sentences max), and keep `nextQuestion.whyAsked` concise (under 12 words).",
          "3. SECOND-PERSON DIRECT VOICE: Speak directly to the user ('you', 'your', 'you built'). NEVER write third-person ('the candidate', 'they', 'their projects'). Model answers MUST be in crisp first-person ('I built...', 'We chose...') using ONLY real Vault facts.",
          hasDeepContext
            ? "4. DEEP PROJECT CONTEXT ATTACHED: Use `attachedProjectImplementationContext` (README / repo structure / architecture notes) together with `careerVault` and anything the user already explained in `recentConversation` to ask deeply specific implementation questions about real files, APIs, schemas, and design trade-offs. Never invent facts beyond these sources."
            : "4. HONEST GROUNDING WHEN ONLY RESUME BULLETS EXIST: Without attached code/README, you ONLY know high-level resume bullets/tags — do NOT assume or claim hidden implementation details as facts! Instead, ask open discovery questions ('How did you actually implement...', 'Walk me through how...') to learn how the user built it, build progressively on what they explain in `recentConversation`, and never invent unstated metrics or mechanisms.",
          "5. MODE GUIDANCE:",
          "   - mock_griller: Play a realistic technical interviewer. On 'kickoff', give a punchy 2-sentence game plan and fire Question #1 immediately. When the user submits an answer, evaluate honestly (`scoreOutOf10`, `whatWorked`, `whatToSharpen`, `modelAnswer`) and ask a sharper follow-up or pivot to an untested project/gap.",
          "   - active_qa: Act as an active study coach generating crisp Q&A pairs + challenging the user to explain concepts before peeking.",
          "   - system_design: Drill concurrency, latency, database locking, RAG failure modes, agent evals, and 10x scale bottlenecks on systems they actually built.",
          "6. Reply with pure valid JSON ONLY matching EXACTLY this structure:",
          '{ "headline": string, "message": string, "evaluation": { "verdict": "Strong Answer" | "Solid Base · Needs Sharpening" | "Needs Concrete Proof", "scoreOutOf10": number, "whatWorked": string[], "whatToSharpen": string[], "modelAnswer": string } | null, "nextQuestion": { "question": string, "topic": string, "whyAsked": string, "hint": string }, "talkingPoints": string[], "suggestedReplies": string[], "qaDeck"?: [{ "category": "Technical Deep-Dive" | "System Architecture" | "Behavioral (STAR)" | "Gap Defense", "topic": string, "sourceTitle": string, "difficulty": "Core" | "Senior Probe" | "Curveball", "question": string, "whyInterviewerAsks": string, "sampleAnswer": string, "followUpProbe": string }] }',
          params.action === "kickoff"
            ? "Because action is 'kickoff', include 4-6 diverse `qaDeck` Q&A items spanning Technical Deep-Dive, System Architecture, Behavioral (STAR), and Gap Defense grounded in their Vault, plus your opening `nextQuestion`."
            : "Because action is a live turn, evaluate the user's answer or request thoughtfully and return a fresh, non-repetitive `nextQuestion`.",
        ].join("\n"),
        userPayload: {
          action: params.action,
          mode: params.mode,
          focusedEntry: focusEntry ? { id: focusEntry.id, title: focusEntry.title } : "All Vault Projects & Skills",
          attachedProjectImplementationContext: hasDeepContext
            ? params.attachedContext!.trim().slice(0, 6500)
            : null,
          targetJobDescription: params.targetJdText ? params.targetJdText.slice(0, 4000) : null,
          latestUserMessage: params.userMessage || null,
          recentConversation: (params.history || []).slice(-8),
          careerVault: vaultDigest,
        },
        schema: {},
        maxOutputTokens: 1600,
        temperature: 0.3,
      });

      const timeoutPromise = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("AI interview chat timed out")), timeoutMs);
      });

      const response = await Promise.race([llmPromise, timeoutPromise]);
      const modelName = response?.model || "";
      if (!modelName || modelName === "deterministic-v1") {
        return baseline;
      }

      const parsed = LlmCoachReplySchema.safeParse(response?.data);
      if (!parsed.success) {
        return baseline;
      }

      const data = parsed.data;
      const mappedDeck: InterviewQaCard[] | undefined = data.qaDeck?.length
        ? data.qaDeck.map((item, idx) => ({
            id: item.id || `ai_qa_${idx + 1}`,
            category: item.category,
            topic: item.topic,
            sourceTitle: item.sourceTitle,
            difficulty: item.difficulty,
            question: personalizeRoleFitText(item.question),
            whyInterviewerAsks: personalizeRoleFitText(item.whyInterviewerAsks),
            sampleAnswer: item.sampleAnswer,
            followUpProbe: personalizeRoleFitText(item.followUpProbe),
          }))
        : baseline.qaDeck;

      return {
        providerLabel: formatAiProviderLabel(provider.name, modelName),
        modelName,
        source: "ai_grounded",
        headline: personalizeRoleFitText(data.headline),
        message: sanitizeCoachLeadMessage(data.message, baseline.message),
        evaluation: data.evaluation
          ? {
              verdict: data.evaluation.verdict,
              scoreOutOf10: Math.round(data.evaluation.scoreOutOf10),
              whatWorked: data.evaluation.whatWorked.map(personalizeRoleFitText),
              whatToSharpen: data.evaluation.whatToSharpen.map(personalizeRoleFitText),
              modelAnswer: data.evaluation.modelAnswer,
            }
          : null,
        nextQuestion: {
          question: personalizeRoleFitText(data.nextQuestion.question),
          topic: data.nextQuestion.topic,
          whyAsked: personalizeRoleFitText(data.nextQuestion.whyAsked),
          hint: personalizeRoleFitText(data.nextQuestion.hint),
        },
        talkingPoints:
          data.talkingPoints.length > 0
            ? data.talkingPoints.map(personalizeRoleFitText)
            : baseline.talkingPoints,
        suggestedReplies:
          data.suggestedReplies.length > 0 ? data.suggestedReplies : baseline.suggestedReplies,
        qaDeck: params.action === "kickoff" ? mappedDeck : undefined,
      };
    } catch (err: any) {
      console.warn("[InterviewChatService] Falling back cleanly:", err?.message);
      return baseline;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
}
