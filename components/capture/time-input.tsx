import { Input } from "@/components/ui/input";
import { timeFromDigits } from "@/lib/scan/time";
import { cn } from "@/lib/utils";

/**
 * A time field an Official types as digits. It reports a change only when the
 * time it holds changes, so ignored input doesn't count as an edit.
 */
export function TimeInput({
  value,
  onChange,
  className,
}: {
  value: string | null;
  onChange: (time: string | null) => void;
  className?: string;
}) {
  return (
    <Input
      value={value ?? ""}
      placeholder="mm:SS.ss"
      inputMode="numeric"
      className={cn("tabular-nums", className)}
      onChange={(e) => {
        const time = timeFromDigits(e.target.value);
        if (time !== value) onChange(time);
      }}
    />
  );
}
