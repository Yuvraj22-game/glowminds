import type { AppConfig } from "../../config/env";
import helplines from "./helplines";

const MODERATION_RESPONSE =
  "I can’t help with instructions that could cause harm. I can try to help with safer alternatives.";

function normalizeText(value: string) {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

export class SafetyService {
  private readonly keywords: string[];
  private readonly outputBlocklist: string[];
  private readonly maxOutputPhraseLength: number;

  constructor(private readonly config: AppConfig) {
    this.keywords = config.CRISIS_KEYWORDS.map(normalizeText);
    this.outputBlocklist = config.LLM_OUTPUT_BLOCKLIST.map(normalizeText);
    this.maxOutputPhraseLength = Math.max(
      0,
      ...this.outputBlocklist.map((phrase) => phrase.length),
    );
  }

  evaluateInput(text: string) {
    const normalized = ` ${normalizeText(text)} `;
    const score = this.keywords.reduce(
      (total, keyword) => total + (normalized.includes(` ${keyword} `) ? 1 : 0),
      0,
    );
    return { flagged: score >= this.config.CRISIS_THRESHOLD, score };
  }

  crisisReply() {
    const india = helplines.india;
    const international = helplines.international;
    return [
      "I’m sorry you’re facing something difficult. You deserve support from a person who can help.",
      `In India, call ${india.name} at ${india.phone} or ${india.alternatePhone} (${india.availability}).`,
      `Elsewhere, find local support at ${international.url}.`,
      `${helplines.emergency} If you can, reach out to someone you trust and stay with them.`,
    ].join(" ");
  }

  moderateOutput(text: string) {
    const normalized = ` ${normalizeText(text)} `;
    const blocked = this.outputBlocklist.some((phrase) =>
      normalized.includes(` ${phrase} `),
    );
    return {
      blocked,
      content: blocked ? MODERATION_RESPONSE : text,
    };
  }

  createOutputGuard(onSafeChunk: (chunk: string) => void) {
    let output = "";
    let pending = "";
    let blocked = false;
    const holdLength = this.maxOutputPhraseLength;

    return {
      push: (chunk: string) => {
        if (blocked || !chunk) {
          return;
        }
        output += chunk;
        pending += chunk;
        if (this.moderateOutput(output).blocked) {
          blocked = true;
          pending = "";
          return;
        }
        const safeLength = pending.length - holdLength;
        if (safeLength > 0) {
          onSafeChunk(pending.slice(0, safeLength));
          pending = pending.slice(safeLength);
        }
      },
      finish: () => {
        if (blocked) {
          return this.moderateOutput(output);
        }
        if (this.moderateOutput(output).blocked) {
          return this.moderateOutput(output);
        }
        if (pending) {
          onSafeChunk(pending);
        }
        return { blocked: false, content: output };
      },
    };
  }
}
