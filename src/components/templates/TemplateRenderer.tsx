"use client";

import React, { useLayoutEffect, useMemo, useRef, useState } from "react";
import { ClassicAtsTemplate, TemplateProps } from "./ClassicAtsTemplate";
import { ModernAtsTemplate } from "./ModernAtsTemplate";
import { MinimalExecutiveTemplate } from "./MinimalExecutiveTemplate";
import { TechnicalScholarTemplate } from "./TechnicalScholarTemplate";
import { LuxuriousGridTemplate } from "./LuxuriousGridTemplate";
import { CompactEngineerTemplate } from "./CompactEngineerTemplate";
import { DenseSinglePageTemplate } from "./DenseSinglePageTemplate";
import { AutoFitLadder, getPageDimensions } from "@/lib/editor/autoFitLadder";

export interface FitMeasuredReport {
  naturalHeightPx: number;
  finalHeightPx: number;
  pageHeightPx: number;
  overflows: boolean;
  fitZoom: number;
}

export interface TemplateRendererProps extends TemplateProps {
  templateId?: string;
  fitOnePage?: boolean;
  onFitMeasured?: (report: FitMeasuredReport) => void;
}

interface FitAdjustmentState {
  key: string;
  fontSizePt: number;
  lineHeight: number;
  sectionGapRem: number;
  marginInches: number;
  fitZoom: number;
  stage: 0 | 1 | 2;
}

function renderSelectedTemplate(templateId: string, props: TemplateProps): React.ReactNode {
  switch (templateId) {
    case "dense-single-page":
      return <DenseSinglePageTemplate {...props} />;
    case "modern-ats":
      return <ModernAtsTemplate {...props} />;
    case "minimal-executive":
      return <MinimalExecutiveTemplate {...props} />;
    case "technical-scholar":
      return <TechnicalScholarTemplate {...props} />;
    case "luxurious-grid":
      return <LuxuriousGridTemplate {...props} />;
    case "compact-engineer":
      return <CompactEngineerTemplate {...props} />;
    case "classic-ats":
    default:
      return <ClassicAtsTemplate {...props} />;
  }
}

export function TemplateRenderer({
  templateId = "classic-ats",
  fitOnePage = true,
  onFitMeasured,
  fontSizePt = 10,
  lineHeight = 1.28,
  sectionGapRem = 0.65,
  marginInches = 0.48,
  doc,
  ...rest
}: TemplateRendererProps) {
  const { pageWidthPx, pageHeightPx } = getPageDimensions(doc);
  const sheetRef = useRef<HTMLDivElement>(null);
  const docRevMapRef = useRef<WeakMap<object, number>>(new WeakMap());
  const docRevCounterRef = useRef(0);
  let docRev = docRevMapRef.current.get(doc);
  if (docRev === undefined) {
    docRevCounterRef.current += 1;
    docRev = docRevCounterRef.current;
    docRevMapRef.current.set(doc, docRev);
  }

  const renderKey = useMemo(
    () =>
      `${templateId}|${doc.page?.size || "A4"}|${fontSizePt}|${lineHeight}|${sectionGapRem}|${marginInches}|rev:${docRev}|fit:${fitOnePage}|lmode:${rest.linkDisplayMode || "send"}`,
    [templateId, doc.page?.size, fontSizePt, lineHeight, sectionGapRem, marginInches, docRev, fitOnePage, rest.linkDisplayMode]
  );

  const [adjustment, setAdjustment] = useState<FitAdjustmentState>({
    key: renderKey,
    fontSizePt,
    lineHeight,
    sectionGapRem,
    marginInches,
    fitZoom: 1,
    stage: 0,
  });

  const activeAdjustment =
    adjustment.key === renderKey
      ? adjustment
      : {
          key: renderKey,
          fontSizePt,
          lineHeight,
          sectionGapRem,
          marginInches,
          fitZoom: 1,
          stage: 0 as const,
        };

  useLayoutEffect(() => {
    const el = sheetRef.current;
    if (!el) return;

    const rawHeight = el.scrollHeight;
    if (!fitOnePage) {
      onFitMeasured?.({
        naturalHeightPx: rawHeight,
        finalHeightPx: rawHeight,
        pageHeightPx,
        overflows: rawHeight > pageHeightPx + 6,
        fitZoom: 1,
      });
      return;
    }

    const scaledHeight = Math.ceil(rawHeight * activeAdjustment.fitZoom);
    if (scaledHeight < pageHeightPx * 0.87 && activeAdjustment.stage === 0) {
      const expanded = AutoFitLadder.computeExpandedParams(
        { fontSizePt, lineHeight, sectionGapRem, marginInches },
        rawHeight,
        pageHeightPx
      );
      const changed =
        expanded.fontSizePt > fontSizePt + 0.05 ||
        expanded.lineHeight > lineHeight + 0.01 ||
        expanded.sectionGapRem > sectionGapRem + 0.01;
      if (changed) {
        setAdjustment({
          key: renderKey,
          ...expanded,
          fitZoom: 1,
          stage: 1,
        });
        return;
      }
    }

    if (scaledHeight <= pageHeightPx + 2) {
      onFitMeasured?.({
        naturalHeightPx: rawHeight,
        finalHeightPx: scaledHeight,
        pageHeightPx,
        overflows: false,
        fitZoom: activeAdjustment.fitZoom,
      });
      return;
    }

    if (activeAdjustment.stage === 0) {
      const tighter = AutoFitLadder.computeTighterParams(
        { fontSizePt, lineHeight, sectionGapRem, marginInches },
        rawHeight,
        pageHeightPx
      );
      const changed =
        tighter.fontSizePt < fontSizePt - 0.05 ||
        tighter.lineHeight < lineHeight - 0.01 ||
        tighter.marginInches < marginInches - 0.01 ||
        tighter.sectionGapRem < sectionGapRem - 0.01;

      if (changed) {
        setAdjustment({
          key: renderKey,
          ...tighter,
          fitZoom: 1,
          stage: 1,
        });
        return;
      }
    }

    if (activeAdjustment.stage < 2) {
      const nextZoom = Math.max(0.72, Math.min(1, Number(((pageHeightPx - 4) / rawHeight).toFixed(4))));
      if (nextZoom < 0.995) {
        setAdjustment({
          key: renderKey,
          fontSizePt: activeAdjustment.fontSizePt,
          lineHeight: activeAdjustment.lineHeight,
          sectionGapRem: activeAdjustment.sectionGapRem,
          marginInches: activeAdjustment.marginInches,
          fitZoom: nextZoom,
          stage: 2,
        });
        return;
      }
    }

    onFitMeasured?.({
      naturalHeightPx: rawHeight,
      finalHeightPx: scaledHeight,
      pageHeightPx,
      overflows: scaledHeight > pageHeightPx + 6,
      fitZoom: activeAdjustment.fitZoom,
    });
  }, [
    renderKey,
    fitOnePage,
    pageHeightPx,
    activeAdjustment.fitZoom,
    activeAdjustment.stage,
    activeAdjustment.fontSizePt,
    activeAdjustment.lineHeight,
    activeAdjustment.sectionGapRem,
    activeAdjustment.marginInches,
    fontSizePt,
    lineHeight,
    sectionGapRem,
    marginInches,
    onFitMeasured,
    doc,
  ]);

  const zoomStyle: React.CSSProperties | undefined =
    activeAdjustment.fitZoom < 1
      ? ({ zoom: activeAdjustment.fitZoom } as React.CSSProperties)
      : undefined;

  return (
    <div
      className="bg-white shadow-md print:shadow-none mx-auto w-full box-border"
      style={{
        maxWidth: `${pageWidthPx}px`,
        minHeight: `${pageHeightPx}px`,
      }}
    >
      <div ref={sheetRef} style={zoomStyle}>
        {renderSelectedTemplate(templateId, {
          ...rest,
          doc,
          fontSizePt: activeAdjustment.fontSizePt,
          lineHeight: activeAdjustment.lineHeight,
          sectionGapRem: activeAdjustment.sectionGapRem,
          marginInches: activeAdjustment.marginInches,
        })}
      </div>
    </div>
  );
}
