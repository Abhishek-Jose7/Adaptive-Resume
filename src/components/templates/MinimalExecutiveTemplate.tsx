"use client";

import React from "react";
import { TemplateProps } from "./ClassicAtsTemplate";
import { shortenProjectDescription, getGroupedSkills, sanitizeBullets } from "@/lib/utils/projectUtils";
import { formatResumeDateRange, formatResumeDate } from "@/lib/editor/onePageA4Budgeter";
import { getPageDimensions } from "@/lib/editor/autoFitLadder";
import { TemplateProfileLink, TemplateProjectUrl } from "./TemplateLinkText";

export function MinimalExecutiveTemplate({
  doc,
  fontSizePt = 10,
  lineHeight = 1.3,
  sectionGapRem = 0.8,
  marginInches = 0.6,
  onElementClick,
  readOnly = false,
  linkDisplayMode = "send",
}: TemplateProps) {
  const { pageWidthPx } = getPageDimensions(doc);
  const handleClick = (section: string, id?: string) => {
    if (!readOnly && onElementClick) {
      onElementClick(section, id);
    }
  };

  const DEFAULT_SECTION_ORDER = ["experience", "projects", "education", "skills", "certifications"];
  const rawThemeOrder = (doc.template?.theme?.sectionOrder || []).filter((s) => s !== "profile");
  const normalizedOrder = Array.from(
    new Set([
      ...rawThemeOrder.map((s) => (s === "awards" ? "certifications" : s)),
      ...DEFAULT_SECTION_ORDER,
    ])
  );

  const renderSection = (secKey: string): React.ReactNode => {
    switch (secKey) {
      case "experience":
        if (!doc.experience || doc.experience.length === 0) return null;
        return (
          <section key="experience" style={{ marginTop: `${sectionGapRem}rem` }}>
            <h2
              className="font-black uppercase tracking-widest text-slate-800 border-b border-slate-300 pb-0.5"
              style={{ fontSize: "0.96em" }}
            >
              Career History &amp; Leadership Track Record
            </h2>
            <div className="space-y-1.5 mt-1">
              {doc.experience.map((exp) => (
                <div
                  key={exp.id}
                  onClick={() => handleClick("experience", exp.id)}
                  className={`cursor-pointer ${!readOnly ? "hover:bg-slate-50 rounded px-0.5" : ""}`}
                >
                  <div className="flex justify-between items-baseline" style={{ fontSize: "0.98em" }}>
                    <div>
                      <span className="font-bold text-slate-900">{exp.position}</span>
                      <span className="text-slate-600 font-semibold"> — {exp.company}</span>
                    </div>
                    <span className="font-semibold text-slate-500 shrink-0 ml-2" style={{ fontSize: "0.9em" }}>
                      {formatResumeDateRange(exp.startDate, exp.endDate, { isCurrent: exp.isCurrent })}
                    </span>
                  </div>

                  {sanitizeBullets(exp.bullets).length > 0 && (
                    <ul className="list-disc pl-4 mt-0.5 space-y-0.5 text-slate-800" style={{ fontSize: "0.94em" }}>
                      {sanitizeBullets(exp.bullets).map((b) => (
                        <li key={b.id}>{b.text}</li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
            </div>
          </section>
        );

      case "projects":
        if (!doc.projects || doc.projects.length === 0) return null;
        return (
          <section key="projects" style={{ marginTop: `${sectionGapRem}rem` }}>
            <h2
              className="font-black uppercase tracking-widest text-slate-800 border-b border-slate-300 pb-0.5"
              style={{ fontSize: "0.96em" }}
            >
              Strategic Initiatives
            </h2>
            <div className="space-y-1.5 mt-1">
              {doc.projects.map((proj) => (
                <div
                  key={proj.id}
                  onClick={() => handleClick("projects", proj.id)}
                  className={`cursor-pointer ${!readOnly ? "hover:bg-slate-50 rounded px-0.5" : ""}`}
                >
                  <div className="flex justify-between items-baseline font-bold text-slate-900" style={{ fontSize: "0.96em" }}>
                    <span>
                      <span className="font-bold text-slate-900">{proj.name}</span>
                      {proj.role && <span className="font-bold text-slate-800"> ({proj.role})</span>}
                    </span>
                    {proj.url && (
                      <TemplateProjectUrl
                        url={proj.url}
                        mode={linkDisplayMode}
                        className="font-normal text-slate-700 hover:underline shrink-0 ml-2"
                        printClassName="font-normal text-slate-600 shrink-0 ml-2"
                        style={{ fontSize: "0.88em" }}
                      />
                    )}
                  </div>
                  {proj.description && (
                    <p className="text-slate-600 mt-0.5" style={{ fontSize: "0.92em" }}>
                      {shortenProjectDescription(proj.description) || proj.description}
                    </p>
                  )}
                  {sanitizeBullets(proj.bullets).length > 0 && (
                    <ul className="list-disc pl-4 mt-0.5 space-y-0.5 text-slate-800" style={{ fontSize: "0.94em" }}>
                      {sanitizeBullets(proj.bullets).map((b) => (
                        <li key={b.id}>{b.text}</li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
            </div>
          </section>
        );

      case "education":
        if (!doc.education || doc.education.length === 0) return null;
        return (
          <section key="education" style={{ marginTop: `${sectionGapRem}rem` }}>
            <h2
              className="font-black uppercase tracking-widest text-slate-800 border-b border-slate-300 pb-0.5"
              style={{ fontSize: "0.96em" }}
            >
              Education &amp; Board Credentials
            </h2>
            <div className="space-y-1 mt-1">
              {doc.education.map((edu) => (
                <div
                  key={edu.id}
                  onClick={() => handleClick("education", edu.id)}
                  className={`flex justify-between items-baseline cursor-pointer ${
                    !readOnly ? "hover:bg-slate-50 rounded px-0.5" : ""
                  }`}
                  style={{ fontSize: "0.95em" }}
                >
                  <div>
                    <span className="font-bold text-slate-900">{edu.degree}</span>
                    {edu.field && <span className="font-bold text-slate-900"> in {edu.field}</span>} •{" "}
                    <span className="text-slate-900 font-bold">{edu.institution}</span>
                  </div>
                  <span className="text-slate-500 font-medium shrink-0 ml-2" style={{ fontSize: "0.92em" }}>
                    {formatResumeDateRange(edu.startDate, edu.endDate, { isEducation: true })}
                  </span>
                </div>
              ))}
            </div>
          </section>
        );

      case "skills":
        if (!doc.skills || doc.skills.length === 0) return null;
        return (
          <section
            key="skills"
            onClick={() => handleClick("skills")}
            style={{ marginTop: `${sectionGapRem}rem` }}
            className={`cursor-pointer ${!readOnly ? "hover:bg-slate-50 rounded px-0.5" : ""}`}
          >
            <h2
              className="font-black uppercase tracking-widest text-slate-800 border-b border-slate-300 pb-0.5"
              style={{ fontSize: "0.96em" }}
            >
              Executive Competencies &amp; Governance
            </h2>
            {(() => {
              const grouped = getGroupedSkills(doc.skills);
              const hasCategories = grouped.length > 1 || (grouped.length === 1 && Boolean(grouped[0].category));
              if (hasCategories) {
                return (
                  <div className="space-y-0.5 mt-1 text-slate-800 font-medium" style={{ fontSize: "0.94em" }}>
                    {grouped.map((g, idx) => (
                      <div key={idx}>
                        <span className="font-bold text-slate-950">{g.category}: </span>
                        <span>{g.items.join(", ")}</span>
                      </div>
                    ))}
                  </div>
                );
              }
              return (
                <p className="mt-1 text-slate-800 font-medium" style={{ fontSize: "0.94em" }}>
                  {doc.skills.map((s) => s.name).join(" • ")}
                </p>
              );
            })()}
          </section>
        );

      case "certifications":
        if (!((doc.awards && doc.awards.length > 0) || (doc.certifications && doc.certifications.length > 0))) {
          return null;
        }
        return (
          <section
            key="certifications"
            onClick={() => handleClick("certifications")}
            style={{ marginTop: `${sectionGapRem}rem` }}
            className={`cursor-pointer ${!readOnly ? "hover:bg-slate-50 rounded px-0.5" : ""}`}
          >
            <h2
              className="font-black uppercase tracking-widest text-slate-800 border-b border-slate-300 pb-0.5"
              style={{ fontSize: "0.96em" }}
            >
              Achievements &amp; Certifications
            </h2>
            <ul className="list-disc pl-4 mt-1 space-y-0.5 text-slate-800" style={{ fontSize: "0.93em" }}>
              {(doc.awards || []).map((a) => {
                const showIssuer =
                  a.issuer && a.issuer.trim().toLowerCase() !== a.name.trim().toLowerCase();
                return (
                  <li key={a.id}>
                    <span className="font-bold text-slate-900">{a.name}</span>
                    {showIssuer ? `: ${a.issuer}` : ""}
                    {a.issueDate ? ` (${formatResumeDate(a.issueDate)})` : ""}
                  </li>
                );
              })}
              {(doc.certifications || []).map((c) => (
                <li key={c.id}>
                  <span className="font-bold text-slate-900">{c.name}</span>
                  {c.issuer ? ` — ${c.issuer}` : ""}
                  {c.issueDate ? ` (${formatResumeDate(c.issueDate)})` : ""}
                </li>
              ))}
            </ul>
          </section>
        );

      default:
        return null;
    }
  };

  return (
    <div
      className="bg-white text-gray-900 font-sans mx-auto w-full box-border"
      style={{
        maxWidth: `${pageWidthPx}px`,
        padding: `${marginInches}in`,
        fontSize: `${fontSizePt}pt`,
        lineHeight,
      }}
    >
      <header
        onClick={() => handleClick("profile")}
        className={`border-b pb-2 cursor-pointer ${
          !readOnly ? "hover:bg-slate-50 rounded px-0.5" : ""
        }`}
      >
        <div className="flex justify-between items-end gap-2">
          <div>
            <h1 className="font-black uppercase tracking-tight text-slate-900 leading-tight" style={{ fontSize: "1.9em" }}>
              {doc.profile.fullName || "Executive Name"}
            </h1>
            {doc.profile.headline && (
              <p className="font-bold uppercase tracking-wider text-slate-600 mt-0.5" style={{ fontSize: "0.95em" }}>
                {doc.profile.headline}
              </p>
            )}
          </div>
          <div className="text-right text-slate-500 font-medium space-y-0.5 shrink-0" style={{ fontSize: "0.88em" }}>
            {doc.profile.email && <div>{doc.profile.email}</div>}
            {doc.profile.phone && <div>{doc.profile.phone}</div>}
            {doc.profile.location && <div>{doc.profile.location}</div>}
            {doc.profile.links && doc.profile.links.length > 0 && (
              <div className="flex flex-wrap justify-end gap-x-2 text-slate-700">
                {doc.profile.links.map((link, idx) => (
                  <TemplateProfileLink
                    key={idx}
                    link={link}
                    mode={linkDisplayMode}
                    className="underline decoration-slate-300 underline-offset-2 hover:text-slate-900"
                    printClassName="text-slate-600"
                  />
                ))}
              </div>
            )}
          </div>
        </div>
      </header>

      {doc.profile.summary && (
        <section
          onClick={() => handleClick("profile")}
          style={{ marginTop: `${sectionGapRem * 0.85}rem` }}
          className={`cursor-pointer ${!readOnly ? "hover:bg-slate-50 rounded px-0.5" : ""}`}
        >
          <h2
            className="font-black uppercase tracking-widest text-slate-800 border-b border-slate-300 pb-0.5"
            style={{ fontSize: "0.96em" }}
          >
            Executive Profile &amp; Scope
          </h2>
          <p className="mt-1 text-slate-800 font-normal" style={{ fontSize: "0.95em" }}>
            {doc.profile.summary}
          </p>
        </section>
      )}

      {normalizedOrder.map((secKey) => renderSection(secKey))}
    </div>
  );
}
