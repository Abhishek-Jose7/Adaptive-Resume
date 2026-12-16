"use client";

import React, { useState, useEffect, useMemo, useCallback } from "react";
import {
  Network,
  Cpu,
  FolderGit2,
  Briefcase,
  Award,
  FileCheck,
  GraduationCap,
  Layers,
  Plus,
  Trash2,
  RefreshCw,
  Search,
  Filter,
  CheckCircle2,
  AlertCircle,
  Sparkles,
  ChevronRight,
  Link2,
  X,
} from "lucide-react";
import { CareerGraphEdge, CareerGraphRelationType } from "@/types/bank";
import { invalidateVaultCache } from "@/lib/cache/vaultClientCache";
import { fetchWithTimeout } from "@/lib/utils/fetchWithTimeout";

interface GraphNode {
  id: string;
  type: string;
  label: string;
  category?: string;
  group?: string;
  metadata?: {
    description?: string;
    fullText?: string;
    startDate?: string;
    endDate?: string;
    isCurrent?: boolean;
    [key: string]: unknown;
  };
  x?: number;
  y?: number;
}

const RELATIONSHIP_LABELS: Record<string, string> = {
  used_skill: "Uses skill",
  skill_used_in_project: "Skill used in project",
  skill_used_in_experience: "Skill used in experience",
  achievement_in_project: "Achievement in project",
  achievement_in_experience: "Achievement in experience",
  evidence_supports_bullet: "Evidence supports achievement",
  produced_outcome: "Produced outcome",
  demonstrated_competency: "Demonstrated competency",
  subskill_of: "Subskill of",
};

function formatNodeTypeLabel(type: string): string {
  switch (type) {
    case "skill":
      return "Skill";
    case "skill_group":
      return "Skill Group";
    case "project":
      return "Project";
    case "experience":
      return "Experience";
    case "education":
      return "Education";
    case "certification":
      return "Certification";
    case "bullet":
    case "achievement_bullet":
      return "Achievement";
    case "evidence":
      return "Evidence";
    default:
      return type.replace(/_/g, " ");
  }
}

function formatRelationLabel(rel: string): string {
  return RELATIONSHIP_LABELS[rel] || rel.replace(/_/g, " ");
}

function resolveOtherNodeFallback(edge: CareerGraphEdge, otherNodeId: string): string {
  const meta = (edge.metadataJson || {}) as Record<string, unknown>;
  const candidates = [
    meta.skillName,
    meta.sourceEntryTitle,
    meta.bulletTextSnippet,
    meta.valueText,
    meta.category,
  ];
  for (const val of candidates) {
    if (typeof val === "string" && val.trim()) return val.trim();
  }
  return otherNodeId;
}

export function CareerGraphView() {
  const [nodes, setNodes] = useState<GraphNode[]>([]);
  const [edges, setEdges] = useState<CareerGraphEdge[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedNode, setSelectedNode] = useState<GraphNode | null>(null);
  const [mobileInspectorOpen, setMobileInspectorOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [filterType, setFilterType] = useState<string>("all");
  const [isAddEdgeOpen, setIsAddEdgeOpen] = useState(false);
  const [sourceId, setSourceId] = useState("");
  const [targetId, setTargetId] = useState("");
  const [relationType, setRelationType] = useState<CareerGraphRelationType>("skill_used_in_project");
  const [submittingEdge, setSubmittingEdge] = useState(false);
  const [edgeFormError, setEdgeFormError] = useState<string | null>(null);
  const [confirmDeleteEdgeId, setConfirmDeleteEdgeId] = useState<string | null>(null);
  const [deletingEdgeId, setDeletingEdgeId] = useState<string | null>(null);
  const [autoCategorizing, setAutoCategorizing] = useState(false);
  const [autoCategorizeNotice, setAutoCategorizeNotice] = useState<string | null>(null);

  const requestCareerGraph = useCallback(
    (init?: RequestInit, timeoutMs = 20_000) =>
      fetchWithTimeout("/api/v1/career-graph", init, timeoutMs),
    []
  );

  const fetchGraph = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setError(null);
      try {
        const res = await requestCareerGraph({ signal });
        const payload = await res.json().catch(() => null);
        if (!res.ok) {
          throw new Error(payload?.error?.message || "Failed to load Career Graph");
        }
        if (signal?.aborted) return;
        const graphData = payload?.data ?? payload ?? {};
        const nextNodes: GraphNode[] = Array.isArray(graphData.nodes) ? graphData.nodes : [];
        const nextEdges: CareerGraphEdge[] = Array.isArray(graphData.edges) ? graphData.edges : [];
        setNodes(nextNodes);
        setEdges(nextEdges);
        setSelectedNode((prev) =>
          prev ? nextNodes.find((n) => n.id === prev.id) || null : null
        );
      } catch (err: unknown) {
        const e = err as Error;
        if (e?.name !== "AbortError" && !signal?.aborted) {
          setError(e?.message || "Failed to load Career Graph");
        }
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [requestCareerGraph]
  );

  useEffect(() => {
    const controller = new AbortController();
    void fetchGraph(controller.signal);
    return () => {
      controller.abort();
    };
  }, [fetchGraph]);

  const handleAutoCategorize = async () => {
    setAutoCategorizing(true);
    setAutoCategorizeNotice(null);
    setError(null);
    try {
      const res = await requestCareerGraph(
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "auto_categorize" }),
        },
        30_000
      );
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error?.message || "Failed to auto-categorize skills");
      }
      if (data?.graph) {
        setNodes(data.graph.nodes || []);
        setEdges(data.graph.edges || []);
      } else {
        await fetchGraph();
      }
      invalidateVaultCache();
      const catCount = Number(data?.categorizedCount || 0);
      const linkCount = Number(data?.linkedCount || 0);
      if (catCount > 0 || linkCount > 0) {
        setAutoCategorizeNotice(
          `Auto-categorized ${catCount} unlinked skill${catCount === 1 ? "" : "s"} and established ${linkCount} new graph link${linkCount === 1 ? "" : "s"}.`
        );
      } else {
        setAutoCategorizeNotice("All skills are already categorized and linked.");
      }
    } catch (err: unknown) {
      setError((err as Error)?.message || "Could not auto-categorize skills");
    } finally {
      setAutoCategorizing(false);
    }
  };

  const edgeCountByNodeId = useMemo(() => {
    const counts = new Map<string, number>();
    for (const edge of edges) {
      counts.set(edge.sourceId, (counts.get(edge.sourceId) || 0) + 1);
      counts.set(edge.targetId, (counts.get(edge.targetId) || 0) + 1);
    }
    return counts;
  }, [edges]);

  const unlinkedSkillsCount = useMemo(
    () =>
      nodes.filter((n) => n.type === "skill" && (edgeCountByNodeId.get(n.id) || 0) === 0).length,
    [nodes, edgeCountByNodeId]
  );

  const filteredNodes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return nodes.filter((n) => {
      const matchesSearch =
        !q ||
        n.label.toLowerCase().includes(q) ||
        (n.category || "").toLowerCase().includes(q) ||
        (n.metadata?.fullText || "").toLowerCase().includes(q);
      const matchesType =
        filterType === "all"
          ? true
          : filterType === "unlinked_skills"
            ? n.type === "skill" && (edgeCountByNodeId.get(n.id) || 0) === 0
            : filterType === "achievement_bullet"
              ? n.type === "achievement_bullet" || n.type === "bullet"
              : n.type === filterType;
      return matchesSearch && matchesType;
    });
  }, [nodes, searchQuery, filterType, edgeCountByNodeId]);

  const nodesById = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);

  const activeNodeEdges = useMemo(() => {
    if (!selectedNode) return [];
    return edges.filter(
      (e) => e.sourceId === selectedNode.id || e.targetId === selectedNode.id
    );
  }, [selectedNode, edges]);

  const openConnectModal = (prefillSourceId?: string) => {
    setEdgeFormError(null);
    setSourceId(prefillSourceId || "");
    setTargetId("");
    setMobileInspectorOpen(false);
    setIsAddEdgeOpen(true);
  };

  const handleCreateEdge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sourceId || !targetId) return;
    setSubmittingEdge(true);
    setEdgeFormError(null);
    try {
      const sourceNode = nodesById.get(sourceId);
      const targetNode = nodesById.get(targetId);
      const res = await requestCareerGraph({
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sourceType: sourceNode?.type || "bank_entry",
          sourceId,
          targetType: targetNode?.type || "bank_entry",
          targetId,
          relationshipType: relationType,
        }),
      });
      const payload = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(payload?.error?.message || "Failed to create connection");
      }
      await fetchGraph();
      setIsAddEdgeOpen(false);
      setSourceId("");
      setTargetId("");
    } catch (err: unknown) {
      setEdgeFormError((err as Error)?.message || "Could not create connection");
    } finally {
      setSubmittingEdge(false);
    }
  };

  const handleDeleteEdge = async (edgeId: string) => {
    setDeletingEdgeId(edgeId);
    setError(null);
    try {
      const res = await fetchWithTimeout(
        `/api/v1/career-graph/edge/${edgeId}`,
        { method: "DELETE" },
        15_000
      );
      if (!res.ok) {
        const payload = await res.json().catch(() => null);
        throw new Error(payload?.error?.message || "Failed to remove career link");
      }
      setEdges((prev) => prev.filter((e) => e.id !== edgeId));
      setConfirmDeleteEdgeId(null);
    } catch (err: unknown) {
      setError((err as Error)?.message || "Failed to delete link");
    } finally {
      setDeletingEdgeId(null);
    }
  };

  const getNodeIcon = (type: string) => {
    switch (type) {
      case "skill":
        return <Cpu className="w-4 h-4 shrink-0 text-marker-dark" />;
      case "skill_group":
        return <Layers className="w-4 h-4 shrink-0 text-marker-dark" />;
      case "project":
        return <FolderGit2 className="w-4 h-4 shrink-0 text-stamp" />;
      case "experience":
        return <Briefcase className="w-4 h-4 shrink-0 text-stamp" />;
      case "education":
      case "certification":
        return <GraduationCap className="w-4 h-4 shrink-0 text-press" />;
      case "bullet":
      case "achievement_bullet":
        return <Award className="w-4 h-4 shrink-0 text-press" />;
      case "evidence":
        return <FileCheck className="w-4 h-4 shrink-0 text-alarm" />;
      default:
        return <Network className="w-4 h-4 shrink-0 text-graphite" />;
    }
  };

  const getNodeBg = (type: string, isSelected: boolean) => {
    if (isSelected) return "ring-2 ring-stamp bg-stamp-soft border-stamp";
    switch (type) {
      case "skill":
      case "skill_group":
        return "bg-marker-soft/80 border-marker/40 hover:border-marker text-ink";
      case "project":
      case "experience":
        return "bg-stamp-soft/75 border-stamp/50 hover:border-stamp text-ink";
      case "bullet":
      case "achievement_bullet":
      case "education":
      case "certification":
        return "bg-press-soft/75 border-press/45 hover:border-press text-ink";
      case "evidence":
        return "bg-alarm-soft border-alarm/50 hover:border-alarm text-ink";
      default:
        return "bg-sheet border-rule hover:border-rule-strong text-ink";
    }
  };

  const renderNodeInspectorContent = (node: GraphNode) => (
    <div className="space-y-4">
      <div>
        <div className="flex items-center gap-2 mb-1.5">
          {getNodeIcon(node.type)}
          <span className="text-[11px] font-mono uppercase tracking-wide text-graphite">
            {formatNodeTypeLabel(node.type)}
          </span>
        </div>
        <h3 className="text-base sm:text-sm font-bold text-ink break-words leading-snug">
          {node.metadata?.fullText && node.metadata.fullText.length > node.label.length
            ? node.metadata.fullText
            : node.label}
        </h3>
        {node.category && node.category !== node.type && (
          <p className="text-xs text-graphite mt-1">{node.category}</p>
        )}
        {node.metadata?.description && (
          <p className="text-xs text-graphite mt-2 p-2.5 bg-sheet border border-rule rounded">
            {node.metadata.description}
          </p>
        )}
      </div>

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => openConnectModal(node.id)}
          className="inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-stamp hover:bg-stamp-dark text-white rounded-lg text-xs font-semibold transition-colors min-h-[36px]"
        >
          <Link2 className="w-3.5 h-3.5" />
          Connect this item
        </button>
      </div>

      {/* Connected Relationships */}
      <div className="space-y-2 border-t border-rule pt-3">
        <h4 className="text-xs font-semibold text-ink flex items-center justify-between">
          <span>Linked Connections</span>
          <span className="text-[11px] text-graphite font-mono">
            {activeNodeEdges.length} total
          </span>
        </h4>

        {activeNodeEdges.length === 0 ? (
          <p className="text-xs text-graphite p-3 bg-sheet/60 rounded border border-rule/70">
            No explicit connections established yet. Tap &ldquo;Connect this item&rdquo; above to link this {formatNodeTypeLabel(node.type).toLowerCase()} with skills, projects, or evidence.
          </p>
        ) : (
          <div className="space-y-2">
            {activeNodeEdges.map((edge) => {
              const isSource = edge.sourceId === node.id;
              const otherNodeId = isSource ? edge.targetId : edge.sourceId;
              const otherNode = nodesById.get(otherNodeId);
              const otherLabel =
                otherNode?.label || resolveOtherNodeFallback(edge, otherNodeId);
              const relRaw =
                edge.relationshipType || (edge as unknown as { relationType?: string }).relationType || "related_to";
              const awaitingConfirm = confirmDeleteEdgeId === edge.id;
              const isDeleting = deletingEdgeId === edge.id;

              return (
                <div
                  key={edge.id}
                  className="p-2.5 bg-sheet border border-rule rounded-lg flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      {otherNode && getNodeIcon(otherNode.type)}
                      <span className="font-semibold text-ink truncate">
                        {isSource ? "→ " : "← "}
                        {otherLabel}
                      </span>
                    </div>
                    <span className="text-[11px] text-stamp font-mono block mt-0.5">
                      {formatRelationLabel(relRaw)}
                    </span>
                  </div>

                  {awaitingConfirm ? (
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={isDeleting}
                        onClick={() => void handleDeleteEdge(edge.id)}
                        className="px-2 py-1 rounded bg-alarm text-white text-[11px] font-semibold disabled:opacity-50"
                      >
                        {isDeleting ? "…" : "Remove"}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteEdgeId(null)}
                        className="px-1.5 py-1 rounded bg-paper-deep text-ink text-[11px]"
                      >
                        Keep
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteEdgeId(edge.id)}
                      className="p-2 text-graphite hover:text-alarm rounded-lg hover:bg-alarm-soft/60 transition-colors shrink-0"
                      aria-label={`Remove link to ${otherLabel}`}
                      title="Remove relation"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="w-full max-w-full min-w-0 bg-paper border border-rule rounded-lg overflow-hidden shadow-plate text-ink">
      {/* Header Bar */}
      <div className="p-3.5 sm:p-4 bg-sheet/90 border-b border-rule flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5">
            <div className="p-1.5 bg-stamp-soft border border-stamp/40 rounded-lg text-stamp shrink-0">
              <Network className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-ink tracking-tight flex flex-wrap items-center gap-2">
                <span>Career Knowledge Graph</span>
                <span className="text-[10px] font-mono font-semibold px-2 py-0.5 bg-stamp-soft text-stamp border border-stamp/30 rounded-full">
                  {nodes.length} nodes · {edges.length} links
                </span>
              </h2>
              <p className="text-xs text-graphite mt-0.5">
                How your skills, projects, experiences, and achievements connect.
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleAutoCategorize}
            disabled={autoCategorizing || loading}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-[38px] bg-paper border border-ink/25 hover:bg-paper-deep disabled:opacity-50 text-ink rounded-lg text-xs font-semibold transition-colors"
            title="Automatically group unlinked skills by domain and link them to matching projects and experiences"
          >
            <Sparkles className={`w-3.5 h-3.5 text-stamp ${autoCategorizing ? "animate-pulse" : ""}`} />
            {autoCategorizing
              ? "Categorizing…"
              : unlinkedSkillsCount > 0
                ? `Auto-link skills (${unlinkedSkillsCount})`
                : "Auto-link skills"}
          </button>
          <button
            type="button"
            onClick={() => void fetchGraph()}
            className="inline-flex items-center justify-center min-h-[38px] min-w-[38px] p-2 text-graphite hover:text-ink rounded-lg hover:bg-paper-deep border border-rule transition-colors"
            title="Refresh Graph"
            aria-label="Refresh Career Graph"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
          </button>
          <button
            type="button"
            onClick={() => openConnectModal()}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[38px] bg-stamp hover:bg-stamp-dark text-white rounded-lg text-xs font-semibold transition-all"
          >
            <Plus className="w-3.5 h-3.5" />
            Connect Items
          </button>
        </div>
      </div>

      {error && (
        <div
          className="px-4 py-2.5 bg-alarm-soft border-b border-alarm/25 text-alarm text-xs font-medium flex flex-wrap items-center justify-between gap-2"
          role="alert"
        >
          <span className="flex items-center gap-1.5 min-w-0">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span className="break-words">{error}</span>
          </span>
          <button
            type="button"
            onClick={() => void fetchGraph()}
            className="px-2.5 py-1 rounded bg-white/80 border border-alarm/30 text-alarm text-[11px] font-semibold hover:bg-white shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      {autoCategorizeNotice && (
        <div className="px-4 py-2 bg-press-soft border-b border-press/20 text-press text-xs font-medium flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            {autoCategorizeNotice}
          </span>
          <button
            type="button"
            onClick={() => setAutoCategorizeNotice(null)}
            className="p-1 text-[11px] font-bold hover:opacity-75"
            aria-label="Dismiss notice"
          >
            ✕
          </button>
        </div>
      )}

      {/* Control bar */}
      <div className="p-3 bg-sheet/50 border-b border-rule/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
        <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0 sm:flex-wrap sm:overflow-visible">
          <span className="text-graphite text-[11px] font-medium mr-0.5 flex items-center gap-1 shrink-0">
            <Filter className="w-3 h-3" /> Filter:
          </span>
          {[
            { id: "all", label: `All (${nodes.length})` },
            { id: "skill", label: "Skills" },
            { id: "unlinked_skills", label: `Unlinked (${unlinkedSkillsCount})` },
            { id: "project", label: "Projects" },
            { id: "experience", label: "Experience" },
            { id: "achievement_bullet", label: "Achievements" },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilterType(tab.id)}
              className={`shrink-0 px-2.5 py-1.5 rounded-full text-[11.5px] font-medium transition-colors min-h-[30px] ${
                filterType === tab.id
                  ? "bg-ink text-white border border-ink"
                  : "bg-sheet text-graphite hover:text-ink border border-rule"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64 shrink-0">
          <Search className="w-3.5 h-3.5 text-graphite absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            placeholder="Search skills, projects, bullets…"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full min-h-[38px] bg-sheet border border-rule rounded-lg pl-8 pr-3 py-1.5 text-sm sm:text-xs text-ink placeholder-graphite focus:outline-none focus:border-stamp"
          />
        </div>
      </div>

      {/* Main Layout: Node Explorer & Detail Inspector */}
      <div className="grid grid-cols-1 lg:grid-cols-3 lg:min-h-[460px]">
        {/* Node Explorer */}
        <div className="lg:col-span-2 p-3 sm:p-4 lg:border-r border-rule lg:overflow-y-auto lg:max-h-[580px]">
          {loading ? (
            <div className="flex flex-col items-center justify-center py-16 text-graphite space-y-2">
              <RefreshCw className="w-6 h-6 animate-spin text-stamp" />
              <p className="text-xs">Building career graph from your Vault…</p>
            </div>
          ) : filteredNodes.length === 0 ? (
            <div className="text-center py-16 px-4 text-graphite">
              <Network className="w-8 h-8 mx-auto mb-2 text-graphite" />
              <p className="text-xs font-medium text-ink">
                {error
                  ? "Career Graph could not be loaded right now."
                  : "No matching Career Graph items found."}
              </p>
              <p className="text-[11px] text-graphite mt-1">
                {error
                  ? "Use the Retry button above to reload your connections."
                  : "Try clearing filters or adding skills, projects, and experiences in your Career Vault."}
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-graphite px-0.5">
                <span className="lg:hidden">Tap any item to inspect links &amp; connect evidence:</span>
                <span className="hidden lg:inline">Select an item to inspect verified evidence &amp; links:</span>
                <span className="font-mono">{filteredNodes.length} items · {edges.length} links</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {filteredNodes.map((node) => {
                  const isSelected = selectedNode?.id === node.id;
                  const edgeCount = edgeCountByNodeId.get(node.id) || 0;

                  return (
                    <button
                      type="button"
                      key={node.id}
                      onClick={() => {
                        setSelectedNode(node);
                        setConfirmDeleteEdgeId(null);
                        setMobileInspectorOpen(true);
                      }}
                      aria-pressed={isSelected}
                      className={`w-full text-left p-3 rounded-lg border cursor-pointer transition-all active:scale-[0.99] ${getNodeBg(
                        node.type,
                        isSelected
                      )}`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start gap-2 min-w-0 flex-1">
                          <div className="mt-0.5 shrink-0">{getNodeIcon(node.type)}</div>
                          <div className="min-w-0 flex-1">
                            <p className="text-[13px] sm:text-xs font-semibold truncate text-ink">
                              {node.label}
                            </p>
                            <p className="text-[11px] sm:text-[10px] text-graphite capitalize truncate">
                              {node.type === "skill" && node.category && node.category !== "skill"
                                ? `Skill · ${node.category}`
                                : formatNodeTypeLabel(node.type)}
                            </p>
                          </div>
                        </div>
                        <span className="inline-flex items-center gap-1 shrink-0 text-[10.5px] px-1.5 py-0.5 rounded bg-sheet border border-rule text-graphite font-mono">
                          {edgeCount} {edgeCount === 1 ? "link" : "links"}
                          <ChevronRight className="w-3 h-3 lg:hidden opacity-60" />
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Desktop Selected Node Inspector Sidebar */}
        <div className="hidden lg:flex p-4 bg-paper/60 flex-col justify-between max-h-[580px] overflow-y-auto">
          {selectedNode ? (
            renderNodeInspectorContent(selectedNode)
          ) : (
            <div className="h-full flex flex-col items-center justify-center text-center text-graphite p-4">
              <Network className="w-10 h-10 text-ink mb-2" />
              <p className="text-xs font-semibold text-graphite">No Node Selected</p>
              <p className="text-[11px] text-graphite mt-1">
                Click any item on the left to inspect its verified skills and connections.
              </p>
            </div>
          )}

          <div className="pt-4 border-t border-rule/80 mt-4 text-[10px] text-graphite flex justify-between items-center">
            <span>Career Graph</span>
            <span className="text-press flex items-center gap-1">
              <CheckCircle2 className="w-3 h-3" /> Truth Grounded
            </span>
          </div>
        </div>
      </div>

      {/* Mobile Bottom Sheet Inspector (< lg) */}
      {mobileInspectorOpen && selectedNode && (
        <div
          className="fixed inset-0 z-[70] lg:hidden bg-ink/50 backdrop-blur-[1px] flex items-end"
          onClick={() => setMobileInspectorOpen(false)}
        >
          <div
            className="w-full max-h-[84dvh] overflow-y-auto rounded-t-2xl border-t border-rule bg-paper px-4 pt-3 pb-[calc(20px+env(safe-area-inset-bottom,0px))] shadow-plate"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label={`Details for ${selectedNode.label}`}
          >
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-rule-strong" />
            <div className="flex items-center justify-between border-b border-rule pb-2.5 mb-3">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-graphite">
                Node Details &amp; Links
              </span>
              <button
                type="button"
                onClick={() => setMobileInspectorOpen(false)}
                className="p-2 rounded-lg text-graphite hover:bg-paper-deep hover:text-ink"
                aria-label="Close details"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {renderNodeInspectorContent(selectedNode)}

            <div className="mt-5 pt-3 border-t border-rule flex justify-end">
              <button
                type="button"
                onClick={() => setMobileInspectorOpen(false)}
                className="w-full py-2.5 rounded-lg bg-ink text-white text-xs font-semibold"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add Connection Modal (above mobile nav at z-[75]) */}
      {isAddEdgeOpen && (
        <div
          className="fixed inset-0 z-[75] bg-black/70 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setIsAddEdgeOpen(false)}
        >
          <div
            className="bg-sheet border border-rule rounded-t-2xl sm:rounded-lg max-w-md w-full max-h-[88dvh] overflow-y-auto p-5 pb-[calc(20px+env(safe-area-inset-bottom,0px))] sm:pb-5 space-y-4 shadow-plate"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="Connect Career Graph Items"
          >
            <div className="flex items-center justify-between pb-2 border-b border-rule">
              <h3 className="text-sm font-bold text-ink flex items-center gap-2">
                <Plus className="w-4 h-4 text-stamp" />
                Connect Career Graph Items
              </h3>
              <button
                type="button"
                onClick={() => setIsAddEdgeOpen(false)}
                className="p-1.5 rounded-lg text-graphite hover:text-ink hover:bg-paper-deep text-xs font-bold"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {edgeFormError && (
              <div className="p-2.5 rounded-lg bg-alarm-soft border border-alarm/30 text-alarm text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{edgeFormError}</span>
              </div>
            )}

            <form onSubmit={handleCreateEdge} className="space-y-3 text-xs">
              <div>
                <label className="block text-graphite mb-1 font-medium">Source Node</label>
                <select
                  value={sourceId}
                  onChange={(e) => setSourceId(e.target.value)}
                  className="w-full min-h-[40px] bg-paper border border-rule rounded-lg p-2 text-ink text-sm sm:text-xs focus:outline-none focus:border-stamp"
                  required
                >
                  <option value="">Select source item...</option>
                  {nodes.map((n) => (
                    <option key={n.id} value={n.id}>
                      [{formatNodeTypeLabel(n.type)}] {n.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-graphite mb-1 font-medium">Relationship Type</label>
                <select
                  value={relationType}
                  onChange={(e) => setRelationType(e.target.value as CareerGraphRelationType)}
                  className="w-full min-h-[40px] bg-paper border border-rule rounded-lg p-2 text-ink text-sm sm:text-xs focus:outline-none focus:border-stamp"
                >
                  <option value="skill_used_in_project">Skill used in Project</option>
                  <option value="skill_used_in_experience">Skill used in Experience</option>
                  <option value="used_skill">Uses Skill</option>
                  <option value="achievement_in_project">Achievement in Project</option>
                  <option value="achievement_in_experience">Achievement in Experience</option>
                  <option value="evidence_supports_bullet">Evidence supports Achievement</option>
                  <option value="subskill_of">Subskill of</option>
                </select>
              </div>

              <div>
                <label className="block text-graphite mb-1 font-medium">Target Node</label>
                <select
                  value={targetId}
                  onChange={(e) => setTargetId(e.target.value)}
                  className="w-full min-h-[40px] bg-paper border border-rule rounded-lg p-2 text-ink text-sm sm:text-xs focus:outline-none focus:border-stamp"
                  required
                >
                  <option value="">Select target item...</option>
                  {nodes
                    .filter((n) => n.id !== sourceId)
                    .map((n) => (
                      <option key={n.id} value={n.id}>
                        [{formatNodeTypeLabel(n.type)}] {n.label}
                      </option>
                    ))}
                </select>
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsAddEdgeOpen(false)}
                  className="px-3.5 py-2 min-h-[38px] bg-paper-deep text-ink hover:bg-paper-deep/80 rounded-lg text-xs font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingEdge || !sourceId || !targetId}
                  className="px-4 py-2 min-h-[38px] bg-stamp hover:bg-stamp-dark disabled:opacity-50 text-white rounded-lg text-xs font-semibold"
                >
                  {submittingEdge ? "Linking…" : "Establish Link"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
