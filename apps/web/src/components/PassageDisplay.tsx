"use client";

import { useEffect, useRef } from "react";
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
  const activeCharRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    if (!isFinished) {
      activeCharRef.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  }, [typedText.length, promptText, isFinished]);

  return (
    <div
      onClick={onClick}
      className="mt-5 max-h-60 overflow-y-auto select-none rounded-sm border border-border bg-surface-raised p-5 font-mono text-lg leading-relaxed tracking-wide"
    >
      {promptText.split("").map((char, idx) => {
        const isCurrent = showProgressColors && idx === typedText.length && !isFinished;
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
          } else if (isCurrent) {
            className =
              "border-b-2 border-neon-cyan bg-neon-cyan/15 text-text-primary";
          }
        }
        return (
          <span
            key={idx}
            ref={isCurrent ? activeCharRef : undefined}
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
