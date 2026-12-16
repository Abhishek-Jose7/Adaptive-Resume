"use client";

import React, { useState, useEffect, useCallback } from "react";
import { ResumeDocStore, EditorState } from "@/lib/editor/resumeDocStore";
import {
  BulletAssistantControls,
  ResumeProvenancePayload,
} from "@/components/editor/BulletAssistantControls";
import {
  Plus,
  Trash2,
  User,
  Briefcase,
  GraduationCap,
  Code,
  FolderGit2,
  Award,
  Pin,
  Sliders,
  ArrowUp,
  ArrowDown,
  Eye,
  EyeOff,
  Sparkles,
  Check,
  X,
} from "lucide-react";
import { BankEntry } from "@/types/bank";
import { fetchBankEntriesCached, getCachedVaultSnapshot } from "@/lib/cache/vaultClientCache";
import { isPipeTechStackLine } from "@/lib/tailoring/projectAngleSelector";
import {
  findMatchingProjectInDoc,
  insertFittedProjectIntoDoc,
} from "@/lib/tailoring/vaultProjectBuilder";
import { cleanBulletText, collapseBulletNewlines } from "@/lib/utils/projectUtils";
import { fetchWithTimeout } from "@/lib/utils/fetchWithTimeout";
import {
  detectLinkProvider,
  extractGitHubUsername,
  extractLinkedInHandle,
  normalizeExternalUrl,
  upsertProviderLink,
} from "@/lib/export/linkUtils";

interface Props {
  store: ResumeDocStore;
  editorState: EditorState;
  resumeId?: string;
}

export function EditorFormPanel({ store, editorState, resumeId }: Props) {
  const doc = editorState.doc;
  const [activeTab, setActiveTab] = useState<string>(editorState.activeSection || "profile");
  const [showSectionModal, setShowSectionModal] = useState<boolean>(false);
  const [provenanceData, setProvenanceData] = useState<ResumeProvenancePayload | null>(null);
  const [showVaultPicker, setShowVaultPicker] = useState<boolean>(false);
  const [vaultProjects, setVaultProjects] = useState<BankEntry[]>(() =>
    (getCachedVaultSnapshot()?.items || []).filter((e) => e.entryType === "project")
  );
  const [vaultLoading, setVaultLoading] = useState<boolean>(false);
  const [vaultError, setVaultError] = useState<string | null>(null);

  const loadVaultProjects = useCallback(async (force = false) => {
    const cached = getCachedVaultSnapshot();
    if (!force && cached?.items?.length) {
      setVaultProjects(cached.items.filter((e) => e.entryType === "project"));
      return;
    }
    setVaultLoading(true);
    setVaultError(null);
    try {
      const snapshot = await fetchBankEntriesCached({ forceRefresh: force });
      setVaultProjects((snapshot?.items || []).filter((e) => e.entryType === "project"));
    } catch {
      setVaultError("Could not load Career Vault projects right now.");
    } finally {
      setVaultLoading(false);
    }
  }, []);

  useEffect(() => {
    if (activeTab === "projects" || showVaultPicker) {
      loadVaultProjects();
    }
  }, [activeTab, showVaultPicker, loadVaultProjects]);

  const loadProvenance = useCallback(async (signal?: AbortSignal) => {
    if (!resumeId) return;
    try {
      const res = await fetchWithTimeout(
        `/api/v1/resumes/${resumeId}/provenance`,
        { cache: "no-store", signal },
        20_000,
      );
      if (res.ok && !signal?.aborted) {
        const json = await res.json();
        setProvenanceData(json?.data ?? json);
      }
    } catch {
      // Non-blocking provenance fetch
    }
  }, [resumeId]);

  useEffect(() => {
    const controller = new AbortController();
    void loadProvenance(controller.signal);
    return () => {
      controller.abort();
    };
  }, [loadProvenance]);

  const experiences = doc.experience || [];
  const educations = doc.education || [];
  const skills = doc.skills || [];
  const projects = doc.projects || [];
  const certs = doc.certifications || [];

  const defaultOrder = ["profile", "skills", "experience", "projects", "education", "certifications"];
  const currentOrder = doc.template?.theme?.sectionOrder || defaultOrder;

  const moveSection = (idx: number, direction: "up" | "down") => {
    const newOrder = [...currentOrder];
    const targetIdx = direction === "up" ? idx - 1 : idx + 1;
    if (targetIdx < 0 || targetIdx >= newOrder.length) return;
    const [item] = newOrder.splice(idx, 1);
    newOrder.splice(targetIdx, 0, item);
    store.reorderSections(newOrder);
  };

  return (
    <div className="h-full flex flex-col bg-white border-r">
      {/* Navigation Tabs */}
      <div className="flex border-b bg-paper overflow-x-auto text-xs font-medium items-center">
        <button
          onClick={() => {
            setActiveTab("profile");
            store.setActiveLocation("profile");
          }}
          className={`flex items-center gap-1.5 px-3.5 py-2.5 border-b-2 whitespace-nowrap ${activeTab === "profile"
            ? "border-stamp text-stamp bg-white font-bold"
            : "border-transparent text-graphite hover:text-ink"
            }`}
        >
          <User className="w-3.5 h-3.5" /> Contact & Profile
        </button>
        <button
          onClick={() => {
            setActiveTab("experience");
            store.setActiveLocation("experience");
          }}
          className={`flex items-center gap-1.5 px-3.5 py-2.5 border-b-2 whitespace-nowrap ${activeTab === "experience"
            ? "border-stamp text-stamp bg-white font-bold"
            : "border-transparent text-graphite hover:text-ink"
            }`}
        >
          <Briefcase className="w-3.5 h-3.5" /> Experience ({experiences.length})
        </button>
        <button
          onClick={() => {
            setActiveTab("education");
            store.setActiveLocation("education");
          }}
          className={`flex items-center gap-1.5 px-3.5 py-2.5 border-b-2 whitespace-nowrap ${activeTab === "education"
            ? "border-stamp text-stamp bg-white font-bold"
            : "border-transparent text-graphite hover:text-ink"
            }`}
        >
          <GraduationCap className="w-3.5 h-3.5" /> Education ({educations.length})
        </button>
        <button
          onClick={() => {
            setActiveTab("skills");
            store.setActiveLocation("skills");
          }}
          className={`flex items-center gap-1.5 px-3.5 py-2.5 border-b-2 whitespace-nowrap ${activeTab === "skills"
            ? "border-stamp text-stamp bg-white font-bold"
            : "border-transparent text-graphite hover:text-ink"
            }`}
        >
          <Code className="w-3.5 h-3.5" /> Skills ({skills.length})
        </button>
        <button
          onClick={() => {
            setActiveTab("projects");
            store.setActiveLocation("projects");
          }}
          className={`flex items-center gap-1.5 px-3.5 py-2.5 border-b-2 whitespace-nowrap ${activeTab === "projects"
            ? "border-stamp text-stamp bg-white font-bold"
            : "border-transparent text-graphite hover:text-ink"
            }`}
        >
          <FolderGit2 className="w-3.5 h-3.5" /> Projects ({projects.length})
        </button>

        <button
          onClick={() => {
            setActiveTab("certifications");
            store.setActiveLocation("certifications");
          }}
          className={`flex items-center gap-1.5 px-3.5 py-2.5 border-b-2 whitespace-nowrap ${activeTab === "certifications"
            ? "border-stamp text-stamp bg-white font-bold"
            : "border-transparent text-graphite hover:text-ink"
            }`}
        >
          <Award className="w-3.5 h-3.5" /> Certs ({certs.length})
        </button>

        <button
          onClick={() => setShowSectionModal(!showSectionModal)}
          className="flex items-center gap-1 px-3 py-2 text-stamp hover:text-stamp ml-auto whitespace-nowrap text-xs font-semibold"
          title="Manage section order and visibility (PRD Section 10.6 & E4)"
        >
          <Sliders className="w-3.5 h-3.5" /> Sections
        </button>
      </div>

      {/* Section Order & Visibility Modal */}
      {showSectionModal && (
        <div className="bg-stamp-soft border-b p-3 space-y-2 text-xs">
          <div className="flex justify-between items-center font-bold text-ink">
            <span>Manage Section Order &amp; Visibility</span>
            <button
              onClick={() => setShowSectionModal(false)}
              className="text-graphite hover:text-graphite text-sm font-bold"
            >
              ×
            </button>
          </div>
          <p className="text-[11px] text-graphite">
            Reorder sections or toggle their visibility on the rendered resume:
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {currentOrder.map((secName, idx) => {
              const isHidden = (doc.sections || []).find((s) => s.type === secName)?.visible === false;
              return (
                <div
                  key={secName}
                  className="flex items-center justify-between bg-white border rounded p-1.5 shadow-none"
                >
                  <span className={`capitalize font-medium ${isHidden ? "line-through text-graphite" : "text-ink"}`}>
                    {secName}
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      disabled={idx === 0}
                      onClick={() => moveSection(idx, "up")}
                      className="p-1 hover:bg-paper disabled:opacity-30 rounded text-graphite"
                      title="Move Up"
                    >
                      <ArrowUp className="w-3 h-3" />
                    </button>
                    <button
                      disabled={idx === currentOrder.length - 1}
                      onClick={() => moveSection(idx, "down")}
                      className="p-1 hover:bg-paper disabled:opacity-30 rounded text-graphite"
                      title="Move Down"
                    >
                      <ArrowDown className="w-3 h-3" />
                    </button>
                    <button
                      onClick={() => store.toggleSectionVisibility(secName)}
                      className="p-1 hover:bg-paper rounded text-graphite"
                      title={isHidden ? "Show Section" : "Hide Section"}
                    >
                      {isHidden ? <EyeOff className="w-3 h-3 text-alarm" /> : <Eye className="w-3 h-3 text-press" />}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Form Content Area */}
      <div className="flex-1 overflow-y-auto p-5 space-y-6">
        {/* Profile Tab */}
        {activeTab === "profile" && (
          <div className="space-y-4">
            <h3 className="text-sm font-bold text-ink border-b pb-1">Candidate Profile</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-graphite mb-1">Full Name</label>
                <input
                  type="text"
                  value={doc.profile.fullName || doc.profile.name || ""}
                  onChange={(e) =>
                    store.updateProfile({ fullName: e.target.value, name: e.target.value })
                  }
                  className="w-full text-xs border rounded-md p-2 focus:ring-1 focus:ring-stamp"
                  placeholder="e.g. Jane Doe"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-graphite mb-1">Headline / Role</label>
                <input
                  type="text"
                  value={doc.profile.headline || ""}
                  onChange={(e) => store.updateProfile({ headline: e.target.value })}
                  className="w-full text-xs border rounded-md p-2 focus:ring-1 focus:ring-stamp"
                  placeholder="e.g. Staff Infrastructure Engineer"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-graphite mb-1">Email</label>
                <input
                  type="email"
                  value={doc.profile.email || ""}
                  onChange={(e) => store.updateProfile({ email: e.target.value })}
                  className="w-full text-xs border rounded-md p-2 focus:ring-1 focus:ring-stamp"
                  placeholder="e.g. jane@example.com"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-graphite mb-1">Phone</label>
                <input
                  type="text"
                  value={doc.profile.phone || ""}
                  onChange={(e) => store.updateProfile({ phone: e.target.value })}
                  className="w-full text-xs border rounded-md p-2 focus:ring-1 focus:ring-stamp"
                  placeholder="e.g. +1 (555) 019-2831"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-graphite mb-1">Location</label>
                <input
                  type="text"
                  value={doc.profile.location || ""}
                  onChange={(e) => store.updateProfile({ location: e.target.value })}
                  className="w-full text-xs border rounded-md p-2 focus:ring-1 focus:ring-stamp"
                  placeholder="e.g. Seattle, WA (or Remote)"
                />
              </div>
              {(() => {
                const links = doc.profile.links || [];
                const githubLink = links.find((l) => detectLinkProvider(l.url, l.label) === "github");
                const linkedinLink = links.find((l) => detectLinkProvider(l.url, l.label) === "linkedin");
                const portfolioLink = links.find((l) => detectLinkProvider(l.url, l.label) === "portfolio");
                const otherLinks = links
                  .map((l, idx) => ({ l, idx, provider: detectLinkProvider(l.url, l.label) }))
                  .filter((item) => item.provider !== "github" && item.provider !== "linkedin" && item.l !== portfolioLink);

                const ghHandle = githubLink ? extractGitHubUsername(githubLink.url, githubLink.label) : null;
                const liHandle = linkedinLink ? extractLinkedInHandle(linkedinLink.url, linkedinLink.label) : null;

                return (
                  <div className="sm:col-span-2 pt-2 border-t border-black/10 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-bold text-ink">Profile Links</p>
                        <p className="text-[11px] text-graphite">
                          Hyperlinked in Send PDF · Shown as clean handles (e.g. GitHub - username) in Print PDF
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          store.updateProfileLinks([...links, { label: "Link", url: "" }], true)
                        }
                        className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-1 rounded border border-black/15 bg-white hover:bg-paper text-ink"
                      >
                        <Plus className="w-3 h-3" /> Add Link
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label className="text-xs font-semibold text-graphite">
                            GitHub <span className="font-normal text-[10.5px]">(optional · tech)</span>
                          </label>
                          {ghHandle && (
                            <span className="text-[10px] font-mono text-stamp truncate max-w-[140px]">
                              Print: GitHub - {ghHandle}
                            </span>
                          )}
                        </div>
                        <input
                          type="text"
                          value={githubLink?.url || ""}
                          onChange={(e) => {
                            const raw = e.target.value;
                            if (!raw.trim()) {
                              store.updateProfileLinks(upsertProviderLink(links, "github", ""), true);
                              return;
                            }
                            const nextUrl = /^https?:\/\//i.test(raw.trim()) ? raw : raw.trim();
                            const existingIdx = links.findIndex(
                              (l) => detectLinkProvider(l.url, l.label) === "github"
                            );
                            const nextLinks =
                              existingIdx >= 0
                                ? links.map((l, idx) =>
                                    idx === existingIdx ? { label: "GitHub", url: nextUrl } : l
                                  )
                                : [...links, { label: "GitHub", url: nextUrl }];
                            store.updateProfileLinks(nextLinks, true);
                          }}
                          onBlur={(e) => {
                            const val = e.target.value.trim();
                            if (val) {
                              store.updateProfileLinks(upsertProviderLink(links, "github", val), true);
                            }
                          }}
                          className="w-full text-xs border rounded-md p-2 focus:ring-1 focus:ring-stamp"
                          placeholder="https://github.com/username"
                        />
                      </div>

                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label className="text-xs font-semibold text-graphite">LinkedIn URL or Handle</label>
                          {liHandle && (
                            <span className="text-[10px] font-mono text-stamp truncate max-w-[140px]">
                              Print: LinkedIn - {liHandle}
                            </span>
                          )}
                        </div>
                        <input
                          type="text"
                          value={linkedinLink?.url || ""}
                          onChange={(e) => {
                            const raw = e.target.value;
                            if (!raw.trim()) {
                              store.updateProfileLinks(upsertProviderLink(links, "linkedin", ""), true);
                              return;
                            }
                            const nextUrl = raw.trim();
                            const existingIdx = links.findIndex(
                              (l) => detectLinkProvider(l.url, l.label) === "linkedin"
                            );
                            const nextLinks =
                              existingIdx >= 0
                                ? links.map((l, idx) =>
                                    idx === existingIdx ? { label: "LinkedIn", url: nextUrl } : l
                                  )
                                : [...links, { label: "LinkedIn", url: nextUrl }];
                            store.updateProfileLinks(nextLinks, true);
                          }}
                          onBlur={(e) => {
                            const val = e.target.value.trim();
                            if (val) {
                              store.updateProfileLinks(upsertProviderLink(links, "linkedin", val), true);
                            }
                          }}
                          className="w-full text-xs border rounded-md p-2 focus:ring-1 focus:ring-stamp"
                          placeholder="https://linkedin.com/in/your-handle"
                        />
                      </div>

                      <div className="sm:col-span-2">
                        <label className="block text-xs font-semibold text-graphite mb-1">
                          Portfolio / Personal Site
                        </label>
                        <input
                          type="text"
                          value={portfolioLink?.url || ""}
                          onChange={(e) => {
                            const raw = e.target.value;
                            if (!raw.trim()) {
                              store.updateProfileLinks(
                                links.filter((l) => l !== portfolioLink),
                                true
                              );
                              return;
                            }
                            const existingIdx = portfolioLink ? links.indexOf(portfolioLink) : -1;
                            const nextLinks =
                              existingIdx >= 0
                                ? links.map((l, idx) =>
                                    idx === existingIdx ? { label: l.label || "Portfolio", url: raw.trim() } : l
                                  )
                                : [...links, { label: "Portfolio", url: raw.trim() }];
                            store.updateProfileLinks(nextLinks, true);
                          }}
                          onBlur={(e) => {
                            const normalized = normalizeExternalUrl(e.target.value, "Portfolio");
                            if (normalized && portfolioLink) {
                              const idx = links.indexOf(portfolioLink);
                              if (idx >= 0) {
                                store.updateProfileLinks(
                                  links.map((l, i) => (i === idx ? { ...l, url: normalized } : l)),
                                  true
                                );
                              }
                            }
                          }}
                          className="w-full text-xs border rounded-md p-2 focus:ring-1 focus:ring-stamp"
                          placeholder="https://yourportfolio.dev"
                        />
                      </div>
                    </div>

                    {otherLinks.length > 0 && (
                      <div className="space-y-2">
                        {otherLinks.map(({ l, idx }) => (
                          <div key={`other-link-${idx}`} className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-center">
                            <input
                              type="text"
                              value={l.label}
                              onChange={(e) =>
                                store.updateProfileLinks(
                                  links.map((item, i) => (i === idx ? { ...item, label: e.target.value } : item)),
                                  true
                                )
                              }
                              placeholder="Label (e.g. Kaggle)"
                              className="sm:w-32 text-xs border rounded-md p-2"
                            />
                            <input
                              type="text"
                              value={l.url}
                              onChange={(e) =>
                                store.updateProfileLinks(
                                  links.map((item, i) => (i === idx ? { ...item, url: e.target.value } : item)),
                                  true
                                )
                              }
                              placeholder="https://..."
                              className="flex-1 text-xs border rounded-md p-2"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                store.updateProfileLinks(links.filter((_, i) => i !== idx), true)
                              }
                              className="p-2 text-graphite hover:text-alarm self-end sm:self-auto"
                              title="Remove link"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })()}
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-graphite mb-1">
                  Professional Summary
                </label>
                <textarea
                  rows={3}
                  value={doc.profile.summary || ""}
                  onChange={(e) => store.updateProfile({ summary: e.target.value })}
                  className="w-full text-xs border rounded-md p-2 focus:ring-1 focus:ring-stamp leading-relaxed"
                  placeholder="High-impact 2-3 sentence overview highlighting core domain mastery and quantifiable career impact."
                />
              </div>
            </div>
          </div>
        )}

        {/* Experience Tab */}
        {activeTab === "experience" && (
          <div className="space-y-4">
            <div className="flex justify-between items-center border-b pb-2">
              <h3 className="text-sm font-bold text-ink">Work Experience</h3>
              <button
                onClick={() =>
                  store.addExperience({
                    id: `exp_${Date.now()}`,
                    company: "",
                    position: "",
                    startDate: "",
                    endDate: null,
                    isCurrent: false,
                    bullets: [
                      {
                        id: `b_${Date.now()}`,
                        text: "",
                        provenance: "manual",
                        sourceBulletIds: [],
                        sourceFactIds: [],
                        validatorStatus: "not_applicable",
                      },
                    ],
                  })
                }
                className="flex items-center gap-1 text-xs px-2.5 py-1 bg-stamp text-white rounded hover:bg-stamp-dark"
              >
                <Plus className="w-3.5 h-3.5" /> Add Experience
              </button>
            </div>

            {experiences.map((exp, idx) => (
              <div
                key={exp.id}
                className={`border rounded-lg p-4 space-y-3 ${editorState.activeItemId === exp.id ? "ring-2 ring-stamp bg-stamp-soft" : ""
                  }`}
              >
                <div className="flex justify-between items-start">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 flex-1 mr-2">
                    <input
                      type="text"
                      value={exp.position}
                      onChange={(e) => store.updateExperience(exp.id, { position: e.target.value })}
                      placeholder="Position / Title"
                      className="text-xs font-bold border rounded p-1.5"
                    />
                    <input
                      type="text"
                      value={exp.company}
                      onChange={(e) => store.updateExperience(exp.id, { company: e.target.value })}
                      placeholder="Company"
                      className="text-xs border rounded p-1.5"
                    />
                    <input
                      type="text"
                      value={exp.startDate}
                      onChange={(e) => store.updateExperience(exp.id, { startDate: e.target.value })}
                      placeholder="Start (e.g. 2021)"
                      className="text-xs border rounded p-1.5"
                    />
                    <input
                      type="text"
                      value={exp.endDate || ""}
                      onChange={(e) => store.updateExperience(exp.id, { endDate: e.target.value })}
                      placeholder="End (or leave blank for Present)"
                      className="text-xs border rounded p-1.5"
                    />
                  </div>
                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => store.reorderExperience(idx, idx - 1)}
                      className="p-1 text-graphite hover:text-ink disabled:opacity-25"
                      title="Move experience up"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === experiences.length - 1}
                      onClick={() => store.reorderExperience(idx, idx + 1)}
                      className="p-1 text-graphite hover:text-ink disabled:opacity-25"
                      title="Move experience down"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => store.removeExperience(exp.id)}
                      className="text-graphite hover:text-alarm p-1"
                      title="Remove Role"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Bullets */}
                <div className="space-y-2 pt-2 border-t">
                  <div className="flex justify-between items-center">
                    <span className="text-[11px] font-semibold text-graphite normal-case">
                      Achievement Bullets ({exp.bullets.length})
                    </span>
                    <button
                      onClick={() =>
                        store.addExperienceBullet(exp.id, {
                          id: `b_${Date.now()}`,
                          text: "",
                          provenance: "manual",
                          sourceBulletIds: [],
                          sourceFactIds: [],
                          validatorStatus: "not_applicable",
                        })
                      }
                      className="text-[11px] text-stamp hover:underline flex items-center gap-0.5"
                    >
                      <Plus className="w-3 h-3" /> Add Bullet
                    </button>
                  </div>

                  {exp.bullets.map((b, bIdx) => (
                    <div key={b.id} className="space-y-1">
                      <div className="flex items-start gap-1">
                        <textarea
                          rows={2}
                          value={b.text}
                          onChange={(e) =>
                            store.updateExperienceBullet(
                              exp.id,
                              b.id,
                              collapseBulletNewlines(e.target.value)
                            )
                          }
                          onKeyDown={(e) => {
                            if (e.key === "Enter" && !e.shiftKey) {
                              e.preventDefault();
                            }
                          }}
                          className={`flex-1 text-xs border rounded p-1.5 leading-snug ${b.pinned ? "border-marker bg-marker-soft" : ""
                            }`}
                        />
                        <div className="flex flex-col gap-0.5">
                          <button
                            type="button"
                            disabled={bIdx === 0}
                            onClick={() => store.reorderExperienceBullets(exp.id, bIdx, bIdx - 1)}
                            title="Move bullet up"
                            className="p-1 text-graphite hover:text-ink disabled:opacity-25"
                          >
                            <ArrowUp className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            disabled={bIdx === exp.bullets.length - 1}
                            onClick={() => store.reorderExperienceBullets(exp.id, bIdx, bIdx + 1)}
                            title="Move bullet down"
                            className="p-1 text-graphite hover:text-ink disabled:opacity-25"
                          >
                            <ArrowDown className="w-3 h-3" />
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() => store.toggleBulletPin(b.id)}
                          title={b.pinned ? "Pinned: protected from AI tailoring" : "Pin bullet (protect from tailoring)"}
                          className={`p-1.5 rounded transition-colors ${b.pinned
                            ? "text-white-dark bg-marker hover:bg-marker font-bold"
                            : "text-ink hover:text-graphite"
                            }`}
                        >
                          <Pin className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => store.removeExperienceBullet(exp.id, b.id)}
                          className="text-ink hover:text-alarm p-1.5"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <BulletAssistantControls
                        resumeId={resumeId}
                        store={store}
                        sectionType="experience"
                        parentId={exp.id}
                        entryTitle={exp.position}
                        organization={exp.company}
                        location={exp.location}
                        startDate={exp.startDate}
                        endDate={exp.endDate}
                        isCurrent={exp.isCurrent}
                        bullet={b}
                        provenanceData={provenanceData}
                        onProvenanceRefresh={loadProvenance}
                      />
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Education Tab */}
        {activeTab === "education" && (
          <div className="space-y-4">
            <div className="flex justify-between items-center border-b pb-2">
              <h3 className="text-sm font-bold text-ink">Education</h3>
              <button
                onClick={() =>
                  store.addEducation({
                    id: `edu_${Date.now()}`,
                    institution: "University",
                    degree: "Bachelor of Science",
                    field: "Computer Science",
                    startDate: "2018",
                    endDate: "2022",
                  })
                }
                className="flex items-center gap-1 text-xs px-2.5 py-1 bg-stamp text-white rounded hover:bg-stamp-dark"
              >
                <Plus className="w-3.5 h-3.5" /> Add Education
              </button>
            </div>

            {educations.map((edu) => (
              <div key={edu.id} className="border rounded-lg p-3 space-y-2">
                <div className="flex justify-between items-start">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 flex-1 mr-2">
                    <input
                      type="text"
                      value={edu.institution}
                      onChange={(e) => store.updateEducation(edu.id, { institution: e.target.value })}
                      placeholder="Institution"
                      className="text-xs font-semibold border rounded p-1.5"
                    />
                    <input
                      type="text"
                      value={edu.degree || ""}
                      onChange={(e) => store.updateEducation(edu.id, { degree: e.target.value })}
                      placeholder="Degree (e.g. B.S.)"
                      className="text-xs border rounded p-1.5"
                    />
                    <input
                      type="text"
                      value={edu.field || ""}
                      onChange={(e) => store.updateEducation(edu.id, { field: e.target.value })}
                      placeholder="Field of Study"
                      className="text-xs border rounded p-1.5"
                    />
                    <div className="flex gap-1">
                      <input
                        type="text"
                        value={edu.startDate}
                        onChange={(e) => store.updateEducation(edu.id, { startDate: e.target.value })}
                        placeholder="Start"
                        className="text-xs border rounded p-1.5 w-1/2"
                      />
                      <input
                        type="text"
                        value={edu.endDate || ""}
                        onChange={(e) => store.updateEducation(edu.id, { endDate: e.target.value })}
                        placeholder="End"
                        className="text-xs border rounded p-1.5 w-1/2"
                      />
                    </div>
                  </div>
                  <button
                    onClick={() => store.removeEducation(edu.id)}
                    className="text-graphite hover:text-alarm p-1"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Skills Tab */}
        {activeTab === "skills" && (
          <div className="space-y-4">
            <h3 className="text-sm font-bold text-ink border-b pb-2">Skills & Technologies</h3>
            <div className="flex flex-wrap gap-2">
              {skills.map((skill) => (
                <span
                  key={skill.name}
                  className="inline-flex items-center gap-1.5 bg-paper border text-ink text-xs px-2.5 py-1 rounded"
                >
                  {skill.name}
                  <button
                    onClick={() => store.removeSkill(skill.name)}
                    className="text-graphite hover:text-alarm font-bold"
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>

            <div className="flex gap-2 pt-2">
              <input
                id="newSkillInput"
                type="text"
                placeholder="Add skill (e.g. PostgreSQL, React, AWS)"
                className="text-xs border rounded p-2 flex-1"
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    const val = (e.target as HTMLInputElement).value.trim();
                    if (val) {
                      store.addSkill({ name: val });
                      (e.target as HTMLInputElement).value = "";
                    }
                  }
                }}
              />
              <button
                onClick={() => {
                  const input = document.getElementById("newSkillInput") as HTMLInputElement;
                  if (input && input.value.trim()) {
                    store.addSkill({ name: input.value.trim() });
                    input.value = "";
                  }
                }}
                className="px-3 py-1.5 bg-stamp text-white rounded text-xs font-semibold hover:bg-stamp-dark"
              >
                Add
              </button>
            </div>
          </div>
        )}

        {/* Projects Tab */}
        {activeTab === "projects" && (
          <div className="space-y-4">
            <div className="flex justify-between items-center border-b pb-2">
              <h3 className="text-sm font-bold text-ink">Key Projects</h3>
              <button
                type="button"
                onClick={() => {
                  const nextOpen = !showVaultPicker;
                  setShowVaultPicker(nextOpen);
                  if (nextOpen) loadVaultProjects();
                }}
                className="flex items-center gap-1 text-xs px-2.5 py-1 bg-stamp text-white rounded hover:bg-stamp-dark"
              >
                <Plus className="w-3.5 h-3.5" /> Add Project
              </button>
            </div>

            {showVaultPicker && (
              <div className="border border-stamp/30 bg-stamp-soft/20 rounded-lg p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-bold text-ink flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-stamp" />
                      Add Project from Career Vault (Auto-Fitted to A4)
                    </div>
                    <p className="text-[11px] text-graphite mt-0.5">
                      Select a saved project to insert its stack and tailored points directly without blank gaps.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowVaultPicker(false)}
                    className="p-1 text-graphite hover:text-ink rounded"
                    title="Close project picker"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                {vaultLoading ? (
                  <div className="py-4 text-center text-xs text-graphite">
                    Loading projects from Career Vault...
                  </div>
                ) : vaultError ? (
                  <div className="py-2 text-xs text-alarm flex items-center justify-between gap-2">
                    <span>{vaultError}</span>
                    <button
                      type="button"
                      onClick={() => loadVaultProjects(true)}
                      className="text-xs font-semibold underline"
                    >
                      Retry
                    </button>
                  </div>
                ) : vaultProjects.length === 0 ? (
                  <div className="py-2 text-xs text-graphite">
                    No projects saved in your Career Vault yet. You can still add a custom project below.
                  </div>
                ) : (
                  <div className="space-y-2 max-h-72 overflow-y-auto pr-0.5">
                    {[...vaultProjects]
                      .sort((a, b) => {
                        const aInDraft = findMatchingProjectInDoc(doc, a) ? 1 : 0;
                        const bInDraft = findMatchingProjectInDoc(doc, b) ? 1 : 0;
                        if (aInDraft !== bInDraft) return aInDraft - bInDraft;
                        return (a.sortOrder ?? 0) - (b.sortOrder ?? 0);
                      })
                      .map((entry) => {
                        const matchedInDraft = findMatchingProjectInDoc(doc, entry);
                        const cleanBullets = (entry.bullets || [])
                          .map((b) => cleanBulletText(b.text))
                          .filter(Boolean);
                        const stackBullet = cleanBullets.find((t) => isPipeTechStackLine(t));
                        const pointBullets = cleanBullets.filter((t) => t !== stackBullet);

                        return (
                          <div
                            key={entry.id}
                            className={`border rounded-md p-2.5 bg-white flex items-start justify-between gap-3 ${
                              matchedInDraft ? "border-rule opacity-90" : "border-rule hover:border-stamp/60"
                            }`}
                          >
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="text-xs font-bold text-ink truncate">
                                  {entry.title}
                                </span>
                                {matchedInDraft && (
                                  <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-paper border border-rule text-graphite">
                                    <Check className="w-2.5 h-2.5 text-stamp" /> In draft
                                  </span>
                                )}
                              </div>
                              {(stackBullet || entry.organization) && (
                                <p className="text-[11px] text-graphite truncate">
                                  {stackBullet || entry.organization}
                                </p>
                              )}
                              {pointBullets.length > 0 ? (
                                <p className="text-[11px] text-slate-600 line-clamp-2">
                                  {pointBullets[0]}
                                </p>
                              ) : entry.descriptionContext ? (
                                <p className="text-[11px] text-slate-600 line-clamp-2">
                                  {cleanBulletText(entry.descriptionContext)}
                                </p>
                              ) : null}
                            </div>

                            <button
                              type="button"
                              onClick={() => {
                                const nextDoc = insertFittedProjectIntoDoc(doc, entry, {
                                  replaceProjectId: matchedInDraft?.id,
                                });
                                store.applyDocumentUpdate(nextDoc);
                                setShowVaultPicker(false);
                              }}
                              className={`shrink-0 text-xs px-2.5 py-1.5 rounded font-semibold transition-colors ${
                                matchedInDraft
                                  ? "bg-paper border border-rule text-ink hover:bg-stamp-soft"
                                  : "bg-stamp text-white hover:bg-stamp-dark"
                              }`}
                            >
                              {matchedInDraft ? "Re-fit Points" : "Add Fitted"}
                            </button>
                          </div>
                        );
                      })}
                  </div>
                )}

                <div className="pt-1 border-t border-rule/60 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      store.addProject({
                        id: `proj_${Date.now()}`,
                        name: "",
                        role: "",
                        url: "",
                        description: "",
                        bullets: [
                          {
                            id: `b_${Date.now()}`,
                            text: "",
                            provenance: "manual",
                            sourceBulletIds: [],
                            sourceFactIds: [],
                            validatorStatus: "not_applicable",
                          },
                        ],
                      });
                      setShowVaultPicker(false);
                    }}
                    className="text-[11px] font-medium text-graphite hover:text-ink underline"
                  >
                    + Add blank custom project instead
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowVaultPicker(false)}
                    className="text-[11px] text-graphite hover:text-ink px-2 py-0.5"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {projects.length === 0 && !showVaultPicker && (
              <div className="border border-dashed border-rule rounded-lg p-4 text-center space-y-2 bg-paper/40">
                <p className="text-xs text-graphite">
                  No projects in this draft yet. Pick one from your Career Vault to insert fitted points directly.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setShowVaultPicker(true);
                    loadVaultProjects();
                  }}
                  className="inline-flex items-center gap-1 text-xs px-3 py-1.5 bg-stamp text-white rounded hover:bg-stamp-dark font-semibold"
                >
                  <Sparkles className="w-3.5 h-3.5" /> Choose from Career Vault
                </button>
              </div>
            )}

            {projects.map((proj, idx) => (
              <div key={proj.id} className="border rounded-lg p-3 space-y-2">
                <div className="flex justify-between items-start">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 flex-1 mr-2">
                    <input
                      type="text"
                      value={proj.name}
                      onChange={(e) => store.updateProject(proj.id, { name: e.target.value })}
                      placeholder="Project Name"
                      className="text-xs font-bold border rounded p-1.5"
                    />
                    <input
                      type="text"
                      value={proj.role || ""}
                      onChange={(e) => store.updateProject(proj.id, { role: e.target.value })}
                      placeholder="Role (e.g. Creator)"
                      className="text-xs border rounded p-1.5"
                    />
                    <input
                      type="text"
                      value={proj.url || ""}
                      onChange={(e) => store.updateProject(proj.id, { url: e.target.value })}
                      placeholder="URL"
                      className="sm:col-span-2 text-xs border rounded p-1.5"
                    />
                  </div>
                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => store.reorderProject(idx, idx - 1)}
                      className="p-1 text-graphite hover:text-ink disabled:opacity-25"
                      title="Move project up"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === projects.length - 1}
                      onClick={() => store.reorderProject(idx, idx + 1)}
                      className="p-1 text-graphite hover:text-ink disabled:opacity-25"
                      title="Move project down"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => store.removeProject(proj.id)}
                      className="text-graphite hover:text-alarm p-1"
                      title="Remove Project"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Project Bullets */}
                <div className="space-y-2 pt-2 border-t">
                  <div className="flex justify-between items-center">
                    <span className="text-[11px] font-semibold text-graphite normal-case">
                      Project Bullets ({proj.bullets?.length || 0})
                    </span>
                    <button
                      onClick={() =>
                        store.addProjectBullet(proj.id, {
                          id: `b_${Date.now()}`,
                          text: "",
                          provenance: "manual",
                          sourceBulletIds: [],
                          sourceFactIds: [],
                          validatorStatus: "not_applicable",
                        })
                      }
                      className="text-[11px] text-stamp hover:underline flex items-center gap-0.5"
                    >
                      <Plus className="w-3 h-3" /> Add Bullet
                    </button>
                  </div>

                  {(proj.bullets || []).map((b) => (
                    <div key={b.id} className="space-y-1">
                      <div className="flex items-start gap-1.5">
                        <textarea
                          rows={2}
                          value={b.text}
                          onChange={(e) =>
                            store.updateProjectBullet(
                              proj.id,
                              b.id,
                              collapseBulletNewlines(e.target.value)
                            )
                          }
                          onKeyDown={(e) => {
                            if (e.key === "Enter" && !e.shiftKey) {
                              e.preventDefault();
                            }
                          }}
                          className={`flex-1 text-xs border rounded p-1.5 leading-snug ${b.pinned ? "border-marker bg-marker-soft" : ""
                            }`}
                        />
                        <button
                          type="button"
                          onClick={() => store.toggleBulletPin(b.id)}
                          title={b.pinned ? "Pinned: protected from AI tailoring" : "Pin bullet (protect from tailoring)"}
                          className={`p-1.5 rounded transition-colors ${b.pinned
                            ? "text-white-dark bg-marker hover:bg-marker font-bold"
                            : "text-ink hover:text-graphite"
                            }`}
                        >
                          <Pin className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => store.removeProjectBullet(proj.id, b.id)}
                          className="text-ink hover:text-alarm p-1.5"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <BulletAssistantControls
                        resumeId={resumeId}
                        store={store}
                        sectionType="projects"
                        parentId={proj.id}
                        entryTitle={proj.name}
                        organization={proj.role}
                        bullet={b}
                        provenanceData={provenanceData}
                        onProvenanceRefresh={loadProvenance}
                      />
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Certifications Tab */}
        {activeTab === "certifications" && (
          <div className="space-y-4">
            <div className="flex justify-between items-center border-b pb-2">
              <h3 className="text-sm font-bold text-ink">Certifications &amp; Credentials</h3>
              <button
                onClick={() =>
                  store.addCertification({
                    id: `cert_${Date.now()}`,
                    name: "",
                    issuer: "",
                    issueDate: "",
                  })
                }
                className="flex items-center gap-1 text-xs px-2.5 py-1 bg-stamp text-white rounded hover:bg-stamp-dark"
              >
                <Plus className="w-3.5 h-3.5" /> Add Certification
              </button>
            </div>

            {certs.length === 0 && (
              <p className="text-xs text-graphite">No certifications added to this draft yet.</p>
            )}

            {certs.map((cert) => (
              <div key={cert.id} className="border rounded-lg p-3 space-y-2">
                <div className="flex justify-between items-start gap-2">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 flex-1">
                    <input
                      type="text"
                      value={cert.name}
                      onChange={(e) => store.updateCertification(cert.id, { name: e.target.value })}
                      placeholder="Certification Name"
                      className="text-xs font-semibold border rounded p-1.5"
                    />
                    <input
                      type="text"
                      value={cert.issuer}
                      onChange={(e) => store.updateCertification(cert.id, { issuer: e.target.value })}
                      placeholder="Issuing Organization"
                      className="text-xs border rounded p-1.5"
                    />
                    <input
                      type="text"
                      value={cert.issueDate || ""}
                      onChange={(e) => store.updateCertification(cert.id, { issueDate: e.target.value })}
                      placeholder="Year / Date"
                      className="text-xs border rounded p-1.5"
                    />
                  </div>
                  <button
                    onClick={() => store.removeCertification(cert.id)}
                    className="text-graphite hover:text-alarm p-1"
                    title="Remove certification"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
