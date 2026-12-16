"use client";

import React from "react";
import { TemplateProps } from "./ClassicAtsTemplate";
import { shortenProjectDescription, getGroupedSkills, sanitizeBullets } from "@/lib/utils/projectUtils";
import { formatResumeDateRange, formatResumeDate } from "@/lib/editor/onePageA4Budgeter";
import { getPageDimensions } from "@/lib/editor/autoFitLadder";
import { TemplateProfileLink, TemplateProjectUrl } from "./TemplateLinkText";

export function LuxuriousGridTemplate({
  doc,
  fontSizePt = 9.5,
  lineHeight = 1.35,
  sectionGapRem = 0.85,
  marginInches = 0.55,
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

  const awards = doc.awards || [];
  const certifications = doc.certifications || [];
  const hasAwardsOrCerts = awards.length > 0 || certifications.length > 0;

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
        className={`border-b-2 border-[#10241c] pb-2 mb-2.5 cursor-pointer ${
          !readOnly ? "hover:bg-[#becbbf]/15 rounded px-0.5" : ""
        }`}
      >
        <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-1">
          <div>
            <h1 className="font-black tracking-tight text-[#10241c] uppercase leading-tight" style={{ fontSize: "1.85em" }}>
              {doc.profile.fullName || "Your Full Name"}
            </h1>
            {doc.profile.headline && (
              <p className="font-bold text-gray-700 tracking-wide mt-0.5 uppercase" style={{ fontSize: "0.92em" }}>
                {doc.profile.headline}
              </p>
            )}
          </div>

          <div className="flex flex-wrap sm:flex-col sm:items-end gap-x-2 text-gray-600 font-medium" style={{ fontSize: "0.86em" }}>
            {doc.profile.email && <span>{doc.profile.email}</span>}
            {doc.profile.phone && <span>{doc.profile.phone}</span>}
            {doc.profile.location && <span>{doc.profile.location}</span>}
          </div>
        </div>

        {doc.profile.links && doc.profile.links.length > 0 && (
          <div className="flex flex-wrap items-center gap-x-3 text-[#10241c] font-semibold mt-1 pt-1 border-t border-[#becbbf]/40" style={{ fontSize: "0.88em" }}>
            {doc.profile.links.map((link, idx) => (
              <TemplateProfileLink
                key={idx}
                link={link}
                mode={linkDisplayMode}
                className="hover:underline flex items-center gap-1"
                printClassName="text-gray-700 flex items-center gap-1"
              />
            ))}
          </div>
        )}
      </header>

      <div className="grid grid-cols-12 gap-3.5">
        <aside className="col-span-4 border-r border-[#becbbf]/40 pr-3 space-y-2.5">
          {doc.skills && doc.skills.length > 0 && (
            <section
              onClick={() => handleClick("skills")}
              className={`cursor-pointer ${!readOnly ? "hover:bg-[#becbbf]/15 rounded px-0.5" : ""}`}
            >
              <h2
                className="font-extrabold uppercase tracking-wider text-[#10241c] border-b border-[#10241c] pb-0.5"
                style={{ fontSize: "0.95em" }}
              >
                Competencies
              </h2>
              {(() => {
                const grouped = getGroupedSkills(doc.skills);
                const hasCategories = grouped.length > 1 || (grouped.length === 1 && Boolean(grouped[0].category));
                if (hasCategories) {
                  return (
                    <div className="space-y-1 mt-1 text-[#10241c]" style={{ fontSize: "0.9em" }}>
                      {grouped.map((g, idx) => (
                        <div key={idx}>
                          <span className="font-extrabold text-[#10241c] block">{g.category}:</span>
                          <span className="text-gray-700">{g.items.join(", ")}</span>
                        </div>
                      ))}
                    </div>
                  );
                }
                return (
                  <div className="flex flex-wrap gap-1 mt-1" style={{ fontSize: "0.86em" }}>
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
          )}

          {doc.education && doc.education.length > 0 && (
            <section style={{ marginTop: `${sectionGapRem * 0.8}rem` }}>
              <h2
                className="font-extrabold uppercase tracking-wider text-[#10241c] border-b border-[#10241c] pb-0.5"
                style={{ fontSize: "0.95em" }}
              >
                Education
              </h2>
              <div className="space-y-1.5 mt-1">
                {doc.education.map((edu) => (
                  <div
                    key={edu.id}
                    onClick={() => handleClick("education", edu.id)}
                    className={`cursor-pointer ${!readOnly ? "hover:bg-[#becbbf]/15 rounded px-0.5" : ""}`}
                    style={{ fontSize: "0.92em" }}
                  >
                    <div className="font-bold text-gray-900 leading-tight">{edu.degree || "Degree"}</div>
                    {edu.field && <div className="text-gray-900 font-bold">{edu.field}</div>}
                    <div className="text-gray-800 font-bold">{edu.institution}</div>
                    <div className="text-gray-500 font-semibold mt-0.5" style={{ fontSize: "0.9em" }}>
                      {formatResumeDateRange(edu.startDate, edu.endDate, { isEducation: true })}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {hasAwardsOrCerts && (
            <section
              onClick={() => handleClick("certifications")}
              style={{ marginTop: `${sectionGapRem * 0.8}rem` }}
              className={`cursor-pointer ${!readOnly ? "hover:bg-[#becbbf]/15 rounded px-0.5" : ""}`}
            >
              <h2
                className="font-extrabold uppercase tracking-wider text-[#10241c] border-b border-[#10241c] pb-0.5"
                style={{ fontSize: "0.95em" }}
              >
                Achievements &amp; Certs
              </h2>
              <div className="space-y-1 mt-1" style={{ fontSize: "0.9em" }}>
                {awards.map((a) => {
                  const showIssuer =
                    a.issuer && a.issuer.trim().toLowerCase() !== a.name.trim().toLowerCase();
                  return (
                    <div key={a.id}>
                      <div className="font-bold text-gray-900 leading-tight">{a.name}</div>
                      {(showIssuer || a.issueDate) && (
                        <div className="text-gray-600">
                          {showIssuer ? a.issuer : ""}{" "}
                          {a.issueDate ? `(${formatResumeDate(a.issueDate)})` : ""}
                        </div>
                      )}
                    </div>
                  );
                })}
                {certifications.map((c) => (
                  <div key={c.id}>
                    <div className="font-bold text-gray-900 leading-tight">{c.name}</div>
                    <div className="text-gray-600">
                      {c.issuer} {c.issueDate && `(${formatResumeDate(c.issueDate)})`}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </aside>

        <main className="col-span-8 space-y-2.5">
          {doc.profile.summary && (
            <section
              onClick={() => handleClick("profile")}
              className={`cursor-pointer ${!readOnly ? "hover:bg-[#becbbf]/15 rounded px-0.5" : ""}`}
            >
              <h2
                className="font-extrabold uppercase tracking-wider text-[#10241c] border-b border-[#10241c] pb-0.5"
                style={{ fontSize: "0.95em" }}
              >
                Executive Profile
              </h2>
              <p className="mt-1 text-gray-800 font-normal" style={{ fontSize: "0.93em" }}>
                {doc.profile.summary}
              </p>
            </section>
          )}

          {doc.experience && doc.experience.length > 0 && (
            <section style={{ marginTop: `${sectionGapRem * 0.85}rem` }}>
              <h2
                className="font-extrabold uppercase tracking-wider text-[#10241c] border-b border-[#10241c] pb-0.5"
                style={{ fontSize: "0.95em" }}
              >
                Professional Experience
              </h2>
              <div className="space-y-1.5 mt-1">
                {doc.experience.map((exp) => (
                  <div
                    key={exp.id}
                    onClick={() => handleClick("experience", exp.id)}
                    className={`cursor-pointer ${!readOnly ? "hover:bg-[#becbbf]/15 rounded px-0.5" : ""}`}
                  >
                    <div className="flex justify-between items-baseline" style={{ fontSize: "0.95em" }}>
                      <div>
                        <span className="font-bold text-gray-900">{exp.position}</span>
                        <span className="text-[#10241c] font-semibold"> • {exp.company}</span>
                      </div>
                      <span className="font-semibold text-gray-500 whitespace-nowrap ml-2" style={{ fontSize: "0.88em" }}>
                        {formatResumeDateRange(exp.startDate, exp.endDate, { isCurrent: exp.isCurrent })}
                      </span>
                    </div>

                    {sanitizeBullets(exp.bullets).length > 0 && (
                      <ul className="list-disc pl-4 mt-0.5 space-y-0.5 text-gray-800" style={{ fontSize: "0.92em" }}>
                        {sanitizeBullets(exp.bullets).map((b) => (
                          <li key={b.id}>{b.text}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}

          {doc.projects && doc.projects.length > 0 && (
            <section style={{ marginTop: `${sectionGapRem * 0.85}rem` }}>
              <h2
                className="font-extrabold uppercase tracking-wider text-[#10241c] border-b border-[#10241c] pb-0.5"
                style={{ fontSize: "0.95em" }}
              >
                Key Initiatives &amp; Projects
              </h2>
              <div className="space-y-1.5 mt-1">
                {doc.projects.map((proj) => (
                  <div
                    key={proj.id}
                    onClick={() => handleClick("projects", proj.id)}
                    className={`cursor-pointer ${!readOnly ? "hover:bg-[#becbbf]/15 rounded px-0.5" : ""}`}
                  >
                    <div className="flex justify-between items-baseline font-bold text-gray-900" style={{ fontSize: "0.95em" }}>
                      <span>
                        <span className="font-bold text-gray-900">{proj.name}</span>
                        {proj.role && <span className="font-bold text-[#10241c]"> ({proj.role})</span>}
                      </span>
                      {proj.url && (
                        <TemplateProjectUrl
                          url={proj.url}
                          mode={linkDisplayMode}
                          className="font-medium text-[#10241c] hover:underline shrink-0 ml-2"
                          printClassName="font-medium text-gray-600 shrink-0 ml-2"
                          style={{ fontSize: "0.88em" }}
                        />
                      )}
                    </div>
                    {proj.description && (
                      <p className="text-gray-600 mt-0.5" style={{ fontSize: "0.9em" }}>
                        {shortenProjectDescription(proj.description) || proj.description}
                      </p>
                    )}
                    {sanitizeBullets(proj.bullets).length > 0 && (
                      <ul className="list-disc pl-4 mt-0.5 space-y-0.5 text-gray-800" style={{ fontSize: "0.92em" }}>
                        {sanitizeBullets(proj.bullets).map((b) => (
                          <li key={b.id}>{b.text}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}
        </main>
      </div>
    </div>
  );
}
