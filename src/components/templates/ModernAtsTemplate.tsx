"use client";

import React from "react";
import { TemplateProps } from "./ClassicAtsTemplate";
import { shortenProjectDescription, getGroupedSkills, sanitizeBullets } from "@/lib/utils/projectUtils";
import { formatResumeDateRange, formatResumeDate } from "@/lib/editor/onePageA4Budgeter";
import { getPageDimensions } from "@/lib/editor/autoFitLadder";
import { TemplateProfileLink, TemplateProjectUrl } from "./TemplateLinkText";

export function ModernAtsTemplate({
  doc,
  fontSizePt = 10,
  lineHeight = 1.32,
  sectionGapRem = 0.75,
  marginInches = 0.5,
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

  const DEFAULT_SECTION_ORDER = ["skills", "experience", "projects", "education", "certifications"];
  const rawThemeOrder = (doc.template?.theme?.sectionOrder || []).filter((s) => s !== "profile");
  const normalizedOrder = Array.from(
    new Set([
      ...rawThemeOrder.map((s) => (s === "awards" ? "certifications" : s)),
      ...DEFAULT_SECTION_ORDER,
    ])
  );

  const renderSectionBlock = (secKey: string): React.ReactNode => {
    switch (secKey) {
      case "skills":
        if (!doc.skills || doc.skills.length === 0) return null;
        return (
          <section
            key="skills"
            onClick={() => handleClick("skills")}
            style={{ marginTop: `${sectionGapRem}rem` }}
            className={`cursor-pointer ${!readOnly ? "hover:bg-[#becbbf]/15 rounded px-0.5" : ""}`}
          >
            <h2
              className="font-bold uppercase tracking-wider text-[#10241c] flex items-center gap-2"
              style={{ fontSize: "0.98em" }}
            >
              <span>Core Competencies &amp; Skills</span>
              <span className="flex-1 border-b border-[#becbbf]" />
            </h2>
            {(() => {
              const grouped = getGroupedSkills(doc.skills);
              const hasCategories = grouped.length > 1 || (grouped.length === 1 && Boolean(grouped[0].category));
              if (hasCategories) {
                return (
                  <div className="space-y-0.5 mt-1 text-[#10241c]" style={{ fontSize: "0.94em" }}>
                    {grouped.map((g, idx) => (
                      <div key={idx} className="flex flex-wrap items-baseline gap-1">
                        <span className="font-bold text-[#10241c]">{g.category}:</span>
                        <span className="text-gray-800">{g.items.join(", ")}</span>
                      </div>
                    ))}
                  </div>
                );
              }
              return (
                <div className="flex flex-wrap gap-1 mt-1" style={{ fontSize: "0.9em" }}>
                  {doc.skills.map((s, idx) => (
                    <span
                      key={idx}
                      className="bg-[#becbbf]/20 text-[#10241c] font-semibold px-1.5 py-0.5 rounded border border-[#10241c]/20"
                    >
                      {s.name}
                    </span>
                  ))}
                </div>
              );
            })()}
          </section>
        );

      case "experience":
        if (!doc.experience || doc.experience.length === 0) return null;
        return (
          <section key="experience" style={{ marginTop: `${sectionGapRem}rem` }}>
            <h2
              className="font-bold uppercase tracking-wider text-[#10241c] flex items-center gap-2"
              style={{ fontSize: "0.98em" }}
            >
              <span>Experience</span>
              <span className="flex-1 border-b border-[#becbbf]" />
            </h2>
            <div className="space-y-1.5 mt-1">
              {doc.experience.map((exp) => (
                <div
                  key={exp.id}
                  onClick={() => handleClick("experience", exp.id)}
                  className={`cursor-pointer ${!readOnly ? "hover:bg-[#becbbf]/15 rounded px-0.5" : ""}`}
                >
                  <div className="flex justify-between items-baseline" style={{ fontSize: "0.98em" }}>
                    <div>
                      <span className="font-bold text-gray-900">{exp.position}</span>
                      <span className="text-[#10241c] font-semibold"> • {exp.company}</span>
                    </div>
                    <span className="font-medium text-gray-600 shrink-0 ml-2" style={{ fontSize: "0.9em" }}>
                      {formatResumeDateRange(exp.startDate, exp.endDate, { isCurrent: exp.isCurrent })}
                      {exp.location && ` | ${exp.location}`}
                    </span>
                  </div>

                  {sanitizeBullets(exp.bullets).length > 0 && (
                    <ul className="list-disc pl-4 mt-0.5 space-y-0.5 text-gray-700" style={{ fontSize: "0.94em" }}>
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
              className="font-bold uppercase tracking-wider text-[#10241c] flex items-center gap-2"
              style={{ fontSize: "0.98em" }}
            >
              <span>Key Projects</span>
              <span className="flex-1 border-b border-[#becbbf]" />
            </h2>
            <div className="space-y-1.5 mt-1">
              {doc.projects.map((proj) => (
                <div
                  key={proj.id}
                  onClick={() => handleClick("projects", proj.id)}
                  className={`cursor-pointer ${!readOnly ? "hover:bg-[#becbbf]/15 rounded px-0.5" : ""}`}
                >
                  <div className="flex justify-between items-baseline font-bold text-gray-900" style={{ fontSize: "0.96em" }}>
                    <span>
                      <span className="font-bold text-gray-900">{proj.name}</span>
                      {proj.role && <span className="font-bold text-[#10241c]"> ({proj.role})</span>}
                    </span>
                    {proj.url && (
                      <TemplateProjectUrl
                        url={proj.url}
                        mode={linkDisplayMode}
                        className="font-normal text-[#10241c] hover:underline shrink-0 ml-2"
                        printClassName="font-normal text-gray-600 shrink-0 ml-2"
                        style={{ fontSize: "0.9em" }}
                      />
                    )}
                  </div>
                  {proj.description && (
                    <p className="text-gray-600 mt-0.5" style={{ fontSize: "0.92em" }}>
                      {shortenProjectDescription(proj.description) || proj.description}
                    </p>
                  )}
                  {sanitizeBullets(proj.bullets).length > 0 && (
                    <ul className="list-disc pl-4 mt-0.5 space-y-0.5 text-gray-700" style={{ fontSize: "0.94em" }}>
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
              className="font-bold uppercase tracking-wider text-[#10241c] flex items-center gap-2"
              style={{ fontSize: "0.98em" }}
            >
              <span>Education</span>
              <span className="flex-1 border-b border-[#becbbf]" />
            </h2>
            <div className="space-y-1 mt-1">
              {doc.education.map((edu) => (
                <div
                  key={edu.id}
                  onClick={() => handleClick("education", edu.id)}
                  className={`flex justify-between items-baseline cursor-pointer ${
                    !readOnly ? "hover:bg-[#becbbf]/15 rounded px-0.5" : ""
                  }`}
                  style={{ fontSize: "0.95em" }}
                >
                  <div>
                    <span className="font-bold text-gray-900">{edu.degree || "Degree"}</span>
                    {edu.field && <span className="font-bold text-gray-900"> in {edu.field}</span>}
                    <div className="font-bold text-[#10241c]">{edu.institution}</div>
                  </div>
                  <span className="text-gray-600 font-medium shrink-0 ml-2" style={{ fontSize: "0.92em" }}>
                    {formatResumeDateRange(edu.startDate, edu.endDate, { isEducation: true })}
                  </span>
                </div>
              ))}
            </div>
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
            className={`cursor-pointer ${!readOnly ? "hover:bg-[#becbbf]/15 rounded px-0.5" : ""}`}
          >
            <h2
              className="font-bold uppercase tracking-wider text-[#10241c] flex items-center gap-2"
              style={{ fontSize: "0.98em" }}
            >
              <span>Achievements &amp; Certifications</span>
              <span className="flex-1 border-b border-[#becbbf]" />
            </h2>
            <ul className="list-disc pl-4 mt-1 space-y-0.5 text-gray-700" style={{ fontSize: "0.93em" }}>
              {(doc.awards || []).map((a) => {
                const showIssuer =
                  a.issuer && a.issuer.trim().toLowerCase() !== a.name.trim().toLowerCase();
                return (
                  <li key={a.id}>
                    <span className="font-semibold text-gray-900">{a.name}</span>
                    {showIssuer ? `: ${a.issuer}` : ""}
                    {a.issueDate && <span className="text-gray-500"> ({formatResumeDate(a.issueDate)})</span>}
                  </li>
                );
              })}
              {(doc.certifications || []).map((c) => (
                <li key={c.id}>
                  <span className="font-semibold text-gray-900">{c.name}</span>
                  {c.issuer ? ` – ${c.issuer}` : ""}{" "}
                  {c.issueDate && <span className="text-gray-500">({formatResumeDate(c.issueDate)})</span>}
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
        className={`border-b-2 border-[#10241c] pb-2 cursor-pointer ${
          !readOnly ? "hover:bg-[#becbbf]/15 rounded px-0.5" : ""
        }`}
      >
        <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-1">
          <h1 className="font-extrabold tracking-tight text-gray-900 leading-tight" style={{ fontSize: "1.9em" }}>
            {doc.profile.fullName || "Your Full Name"}
          </h1>
          {doc.profile.headline && (
            <span className="font-semibold text-[#10241c]" style={{ fontSize: "1.05em" }}>
              {doc.profile.headline}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-x-2.5 text-gray-600 mt-1 font-medium" style={{ fontSize: "0.9em" }}>
          {doc.profile.email && <span>{doc.profile.email}</span>}
          {doc.profile.phone && <span>• {doc.profile.phone}</span>}
          {doc.profile.location && <span>• {doc.profile.location}</span>}
          {doc.profile.links &&
            doc.profile.links.map((link, idx) => (
              <span key={idx}>
                •{" "}
                <TemplateProfileLink
                  link={link}
                  mode={linkDisplayMode}
                  className="hover:underline text-[#10241c] font-semibold"
                  printClassName="text-gray-700 font-semibold"
                />
              </span>
            ))}
        </div>
      </header>

      {doc.profile.summary && (
        <section
          onClick={() => handleClick("profile")}
          style={{ marginTop: `${sectionGapRem * 0.85}rem` }}
          className={`cursor-pointer ${!readOnly ? "hover:bg-[#becbbf]/15 rounded px-0.5" : ""}`}
        >
          <h2
            className="font-bold uppercase tracking-wider text-[#10241c] flex items-center gap-2"
            style={{ fontSize: "0.98em" }}
          >
            <span>Summary</span>
            <span className="flex-1 border-b border-[#becbbf]" />
          </h2>
          <p className="mt-1 text-gray-700" style={{ fontSize: "0.95em" }}>
            {doc.profile.summary}
          </p>
        </section>
      )}

      {normalizedOrder.map((secKey) => renderSectionBlock(secKey))}
    </div>
  );
}
