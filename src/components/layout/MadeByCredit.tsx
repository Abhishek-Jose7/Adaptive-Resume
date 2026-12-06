import React from "react";

export const AUTHOR_GITHUB_URL = "https://github.com/Abhishek-Jose7";

export function MadeByCredit({ className = "" }: { className?: string }) {
  return (
    <a
      href={AUTHOR_GITHUB_URL}
      target="_blank"
      rel="noopener noreferrer"
      className={className}
    >
      Made by Abhishek Jose
    </a>
  );
}
