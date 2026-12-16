import React from "react";
import type { ResumeLink } from "@/types/resume";
import {
  formatLinkForExport,
  formatProjectUrlForExport,
  type ExportLinkMode,
} from "@/lib/export/linkUtils";

export function TemplateProfileLink({
  link,
  mode = "send",
  className,
  printClassName,
}: {
  link: ResumeLink | string;
  mode?: ExportLinkMode;
  className?: string;
  printClassName?: string;
}) {
  const formatted = formatLinkForExport(link, mode);
  if (!formatted) return null;

  if (mode === "print") {
    return <span className={printClassName || className}>{formatted.displayText}</span>;
  }

  return (
    <a
      href={formatted.url}
      target="_blank"
      rel="noreferrer"
      className={className}
    >
      {formatted.displayText}
    </a>
  );
}

export function TemplateProjectUrl({
  url,
  mode = "send",
  className,
  printClassName,
  style,
}: {
  url?: string;
  mode?: ExportLinkMode;
  className?: string;
  printClassName?: string;
  style?: React.CSSProperties;
}) {
  const formatted = formatProjectUrlForExport(url, mode);
  if (!formatted) return null;

  if (mode === "print") {
    return (
      <span className={printClassName || className} style={style}>
        {formatted.displayText}
      </span>
    );
  }

  return (
    <a
      href={formatted.url}
      target="_blank"
      rel="noreferrer"
      className={className}
      style={style}
    >
      {formatted.displayText}
    </a>
  );
}
