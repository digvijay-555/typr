"use client";

import { useEffect, useRef } from "react";
import type { WordRange } from "@neontype/shared";

interface PassageDisplayProps {
  promptText: string;
  typedText: string;
  showProgressColors: boolean;
  isFinished: boolean;
  isFocused?: boolean;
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
  isFocused = true,
  wrongWordRanges = [],
  onClick,
}: PassageDisplayProps) {
  const activeCharRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    if (!isFinished) {
      activeCharRef.current?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
    }
  }, [typedText.length, promptText, isFinished]);

  return (
    <div
      onClick={onClick}
      className={`mt-4 max-h-64 overflow-y-auto select-none rounded-sm border bg-surface-raised p-6 font-mono text-lg leading-relaxed tracking-wide transition-colors ${
        showProgressColors && !isFinished ? "cursor-text" : ""
      } ${
        showProgressColors && !isFinished && isFocused
          ? "border-neon-cyan/70 shadow-[0_0_0_1px_rgba(0,229,255,0.18)]"
          : "border-border"
      }`}
    >
      {promptText.split("").map((char, idx) => {
        const isCurrent = showProgressColors && idx === typedText.length && !isFinished;
        let className = "text-text-secondary";
        if (showProgressColors) {
          const inWrongWord = isInWrongWord(idx, wrongWordRanges);
          if (idx < typedText.length) {
            if (typedText[idx] !== char) {
              className =
                "rounded-[1px] bg-danger/35 text-danger underline decoration-danger decoration-2 underline-offset-4";
            } else if (inWrongWord) {
              className =
                "text-neon-green/70 underline decoration-danger decoration-2 underline-offset-4";
            } else {
              className = "text-neon-green";
            }
          } else if (isCurrent) {
            className = isFocused
              ? "bg-neon-cyan/20 text-text-primary shadow-[-2px_0_0_0_#00e5ff] border-b-2 border-neon-cyan"
              : "bg-surface text-text-primary border-b-2 border-text-muted";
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
