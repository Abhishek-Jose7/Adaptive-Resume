"use client";

import React from "react";
import { TemplateProps } from "./ClassicAtsTemplate";
import { shortenProjectDescription, getGroupedSkills, sanitizeBullets } from "@/lib/utils/projectUtils";
import { formatResumeDateRange, formatResumeDate } from "@/lib/editor/onePageA4Budgeter";
import { getPageDimensions } from "@/lib/editor/autoFitLadder";
import { TemplateProfileLink, TemplateProjectUrl } from "./TemplateLinkText";

export function CompactEngineerTemplate({
  doc,
  fontSizePt = 9,
  lineHeight = 1.24,
  sectionGapRem = 0.65,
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

  const renderSection = (secKey: string): React.ReactNode => {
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
            <div className="flex items-center gap-2 border-b border-[#10241c] pb-0.5 mb-1">
              <h2 className="font-black uppercase tracking-wider text-[#10241c]" style={{ fontSize: "0.98em" }}>
                Technical Skills &amp; Environment
              </h2>
            </div>
            {(() => {
              const grouped = getGroupedSkills(doc.skills);
              const hasCategories = grouped.length > 1 || (grouped.length === 1 && Boolean(grouped[0].category));
              if (hasCategories) {
                return (
                  <div className="space-y-0.5 mt-0.5 text-gray-900" style={{ fontSize: "0.94em" }}>
                    {grouped.map((g, idx) => (
                      <div key={idx}>
                        <span className="font-black text-[#10241c]">{g.category}: </span>
                        <span className="font-mono text-gray-800">{g.items.join(", ")}</span>
                      </div>
                    ))}
                  </div>
                );
              }
              return (
                <div className="flex flex-wrap gap-1" style={{ fontSize: "0.9em" }}>
                  {doc.skills.map((s, idx) => (
                    <span
                      key={idx}
                      className="bg-[#becbbf]/20 text-[#10241c] font-mono font-semibold px-1.5 py-0.5 rounded border border-[#10241c]/25"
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
            <div className="flex items-center gap-2 border-b border-[#10241c] pb-0.5 mb-1">
              <h2 className="font-black uppercase tracking-wider text-[#10241c]" style={{ fontSize: "0.98em" }}>
                Work Experience
              </h2>
            </div>
            <div className="space-y-1.5 mt-0.5">
              {doc.experience.map((exp) => (
                <div
                  key={exp.id}
                  onClick={() => handleClick("experience", exp.id)}
                  className={`cursor-pointer ${!readOnly ? "hover:bg-[#becbbf]/15 rounded px-0.5" : ""}`}
                >
                  <div className="flex justify-between items-baseline" style={{ fontSize: "0.97em" }}>
                    <div>
                      <span className="font-black text-gray-950">{exp.position}</span>
                      <span className="text-[#10241c] font-bold"> — {exp.company}</span>
                      {exp.location && (
                        <span className="text-gray-500" style={{ fontSize: "0.9em" }}>
                          {" "}
                          ({exp.location})
                        </span>
                      )}
                    </div>
                    <span className="font-mono font-medium text-gray-600 whitespace-nowrap ml-2" style={{ fontSize: "0.88em" }}>
                      {formatResumeDateRange(exp.startDate, exp.endDate, { isCurrent: exp.isCurrent })}
                    </span>
                  </div>

                  {sanitizeBullets(exp.bullets).length > 0 && (
                    <ul className="list-disc pl-4 mt-0.5 space-y-0.5 text-gray-800" style={{ fontSize: "0.93em" }}>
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
            <div className="flex items-center gap-2 border-b border-[#10241c] pb-0.5 mb-1">
              <h2 className="font-black uppercase tracking-wider text-[#10241c]" style={{ fontSize: "0.98em" }}>
                Engineering Projects
              </h2>
            </div>
            <div className="space-y-1 mt-0.5">
              {doc.projects.map((proj) => (
                <div
                  key={proj.id}
                  onClick={() => handleClick("projects", proj.id)}
                  className={`cursor-pointer ${!readOnly ? "hover:bg-[#becbbf]/15 rounded px-0.5" : ""}`}
                >
                  <div className="flex justify-between items-baseline" style={{ fontSize: "0.97em" }}>
                    <div>
                      <span className="font-black text-gray-950">{proj.name}</span>
                      {proj.role && (
                        <span className="font-black text-[#10241c]" style={{ fontSize: "0.92em" }}>
                          {" "}
                          [{proj.role}]
                        </span>
                      )}
                    </div>
                    {proj.url && (
                      <TemplateProjectUrl
                        url={proj.url}
                        mode={linkDisplayMode}
                        className="font-mono text-[#10241c] hover:underline shrink-0 ml-2"
                        printClassName="font-mono text-gray-600 shrink-0 ml-2"
                        style={{ fontSize: "0.88em" }}
                      />
                    )}
                  </div>
                  {proj.description && (
                    <p className="text-gray-600" style={{ fontSize: "0.9em" }}>
                      {shortenProjectDescription(proj.description) || proj.description}
                    </p>
                  )}
                  {sanitizeBullets(proj.bullets).length > 0 && (
                    <ul className="list-disc pl-4 mt-0.5 space-y-0.5 text-gray-800" style={{ fontSize: "0.93em" }}>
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
            <div className="flex items-center gap-2 border-b border-[#10241c] pb-0.5 mb-1">
              <h2 className="font-black uppercase tracking-wider text-[#10241c]" style={{ fontSize: "0.98em" }}>
                Education
              </h2>
            </div>
            <div className="space-y-0.5 mt-0.5">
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
                    <span className="text-[#10241c] font-black"> — {edu.institution}</span>
                  </div>
                  <span className="font-mono text-gray-600 font-medium shrink-0 ml-2" style={{ fontSize: "0.88em" }}>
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
            <div className="flex items-center gap-2 border-b border-[#10241c] pb-0.5 mb-1">
              <h2 className="font-black uppercase tracking-wider text-[#10241c]" style={{ fontSize: "0.98em" }}>
                Achievements &amp; Certifications
              </h2>
            </div>
            <div className="flex flex-wrap gap-x-3 text-gray-800 mt-0.5" style={{ fontSize: "0.92em" }}>
              {(doc.awards || []).map((a) => {
                const showIssuer =
                  a.issuer && a.issuer.trim().toLowerCase() !== a.name.trim().toLowerCase();
                return (
                  <span key={a.id}>
                    • <strong className="text-gray-900">{a.name}</strong>
                    {showIssuer ? `: ${a.issuer}` : ""}
                    {a.issueDate ? ` (${formatResumeDate(a.issueDate)})` : ""}
                  </span>
                );
              })}
              {(doc.certifications || []).map((c) => (
                <span key={c.id}>
                  • <strong className="text-gray-900">{c.name}</strong> ({c.issuer})
                </span>
              ))}
            </div>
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
        className={`border-b border-[#10241c] pb-1.5 cursor-pointer ${
          !readOnly ? "hover:bg-[#becbbf]/15 rounded px-0.5" : ""
        }`}
      >
        <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-1">
          <div className="flex items-baseline gap-2">
            <h1 className="font-black text-[#10241c] tracking-tight leading-tight" style={{ fontSize: "1.8em" }}>
              {doc.profile.fullName || "Your Full Name"}
            </h1>
            {doc.profile.headline && (
              <span className="font-semibold text-gray-700" style={{ fontSize: "0.95em" }}>
                | {doc.profile.headline}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-x-2 text-gray-600 font-mono" style={{ fontSize: "0.88em" }}>
            {doc.profile.email && <span>{doc.profile.email}</span>}
            {doc.profile.phone && <span>• {doc.profile.phone}</span>}
            {doc.profile.location && <span>• {doc.profile.location}</span>}
          </div>
        </div>

        {doc.profile.links && doc.profile.links.length > 0 && (
          <div className="flex flex-wrap items-center gap-x-2 text-[#10241c] font-semibold mt-0.5" style={{ fontSize: "0.88em" }}>
            {doc.profile.links.map((link, idx) => (
              <span key={idx}>
                {idx > 0 && <span className="text-gray-400 mr-2">•</span>}
                <TemplateProfileLink
                  link={link}
                  mode={linkDisplayMode}
                  className="hover:underline font-mono"
                  printClassName="font-mono text-gray-700"
                />
              </span>
            ))}
          </div>
        )}
      </header>

      {doc.profile.summary && (
        <section
          onClick={() => handleClick("profile")}
          style={{ marginTop: `${sectionGapRem * 0.85}rem` }}
          className={`cursor-pointer ${!readOnly ? "hover:bg-[#becbbf]/15 rounded px-0.5" : ""}`}
        >
          <p className="text-gray-800" style={{ fontSize: "0.94em" }}>
            {doc.profile.summary}
          </p>
        </section>
      )}

      {normalizedOrder.map((secKey) => renderSection(secKey))}
    </div>
  );
}
