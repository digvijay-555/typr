"use client";

import type { WordRange } from "@neontype/shared";

interface PassageDisplayProps {
  promptText: string;
  typedText: string;
  showProgressColors: boolean;
  isFinished: boolean;
  wrongWordRanges?: WordRange[];
  onClick?: () => void;
}

function isInWrongWord(idx: number, wrongWordRanges: WordRange[]): boolean {
  for (const range of wrongWordRanges) {
    if (idx >= range.start && idx < range.end) {
      return true;
    }
  }
  return false;
}

export function PassageDisplay({
  promptText,
  typedText,
  showProgressColors,
  isFinished,
  wrongWordRanges = [],
  onClick,
}: PassageDisplayProps) {
  return (
    <div
      onClick={onClick}
      className="mt-5 select-none rounded-sm border border-border bg-surface-raised p-5 font-mono text-lg leading-relaxed tracking-wide"
    >
      {promptText.split("").map((char, idx) => {
        let className = "text-text-secondary";
        if (showProgressColors) {
          const inWrongWord = isInWrongWord(idx, wrongWordRanges);
          if (idx < typedText.length) {
            if (typedText[idx] !== char) {
              className =
                "bg-danger/30 text-danger underline decoration-danger decoration-2 underline-offset-4";
            } else if (inWrongWord) {
              className =
                "text-neon-green/70 underline decoration-danger decoration-2 underline-offset-4";
            } else {
              className = "text-neon-green";
            }
          } else if (idx === typedText.length && !isFinished) {
            className =
              "border-b-2 border-neon-cyan bg-neon-cyan/15 text-text-primary";
          }
        }
        return (
          <span
            key={idx}
            data-wrong-word={
              showProgressColors && idx < typedText.length && isInWrongWord(idx, wrongWordRanges)
                ? "true"
                : undefined
            }
            className={className}
          >
            {char}
          </span>
        );
      })}
    </div>
  );
}
