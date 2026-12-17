"use client";

import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import CurrencyInput from "@/components/ui/currency-input";
import { formatMoney } from "@/lib/utils";
import { Plus, Trash2 } from "lucide-react";

const MAX_STAGES = 10;

// A first split to start from: a deposit and the balance, in whole naira.
export function defaultStages(total) {
  const deposit = Math.round(total / 2);
  return [
    { title: "Deposit", amount: String(deposit) },
    { title: "Balance", amount: String(total - deposit) },
  ];
}

const sum = (stages) => stages.reduce((n, s) => n + (parseFloat(s.amount) || 0), 0);

// Whether stages are ready to save: at least two, each named and above zero,
// adding up to the agreed price.
export function stagesProblem(stages, total) {
  if (stages.length < 2) return "Add at least two stages.";
  if (stages.some((s) => !s.title.trim())) return "Give every stage a name.";
  if (stages.some((s) => !(parseFloat(s.amount) >= 1))) return "Every stage needs an amount.";
  const diff = Math.round((sum(stages) - total) * 100) / 100;
  if (diff > 0) return `That's ${formatMoney(diff)} more than the agreed price.`;
  if (diff < 0) return `${formatMoney(-diff)} still to assign.`;
  return null;
}

export const stagesForApi = (stages) => stages.map((s) => ({ title: s.title.trim(), amount: parseFloat(s.amount) }));

// Split a payment into stages the client releases one at a time. Controlled:
// value is [{title, amount}] with amount as typed.
export default function StagesEditor({ total, value, onChange }) {
  const update = (i, patch) => onChange(value.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  const problem = stagesProblem(value, total);

  return (
    <div className="space-y-2">
      <ol className="space-y-2">
        {value.map((s, i) => (
          <li key={i} className="flex items-start gap-2">
            <span className="w-5 pt-2 text-xs text-muted-foreground tabular-nums shrink-0">{i + 1}.</span>
            {/* Name over amount on phones, side by side on wider screens. */}
            <div className="flex-1 min-w-0 grid gap-2 sm:grid-cols-[1fr_8rem]">
              <Input
                aria-label={`Stage ${i + 1} name`}
                placeholder="e.g. Rehearsal done"
                value={s.title}
                maxLength={80}
                onChange={(e) => update(i, { title: e.target.value })}
              />
              <CurrencyInput aria-label={`Stage ${i + 1} amount`} value={s.amount} onChange={(v) => update(i, { amount: v })} />
            </div>
            <button
              type="button"
              aria-label={`Remove stage ${i + 1}`}
              disabled={value.length <= 2}
              onClick={() => onChange(value.filter((_, j) => j !== i))}
              className="pt-2.5 text-muted-foreground hover:text-destructive disabled:opacity-30 shrink-0"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </li>
        ))}
      </ol>
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={value.length >= MAX_STAGES}
          repeatable
          onClick={() => onChange([...value, { title: "", amount: "" }])}
          className="gap-1.5"
        >
          <Plus className="w-3.5 h-3.5" />
          Add stage
        </Button>
        <span className={`text-xs ${problem ? "text-status-warning" : "text-muted-foreground"}`}>
          {problem || `Adds up to ${formatMoney(total)}.`}
        </span>
      </div>
    </div>
  );
}
