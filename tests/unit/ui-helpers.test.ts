import { describe, expect, it } from "vitest";
import { getInitials } from "@/components/ui/avatar";
import { createToastId } from "@/hooks/use-toast";
import { cn } from "@/lib/utils/cn";

describe("UI helpers", () => {
  it("joins valid class names and drops falsy/blank entries", () => {
    expect(cn("base", false, null, undefined, "  ", "active")).toBe(
      "base active",
    );
  });

  it("derives readable initials without fake names", () => {
    expect(getInitials("Maya Patel")).toBe("MP");
    expect(getInitials("Aarav")).toBe("AA");
    expect(getInitials("   ")).toBe("?");
    expect(getInitials(null)).toBe("?");
  });

  it("creates unique sequential toast IDs", () => {
    expect(createToastId(1)).toBe("toast-1");
    expect(createToastId(2)).toBe("toast-2");
    expect(createToastId(1)).not.toBe(createToastId(2));
  });
});
