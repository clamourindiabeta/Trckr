export type ClassValue = string | false | null | undefined;

export function cn(...values: ReadonlyArray<ClassValue>): string {
  const classes: string[] = [];
  for (const value of values) {
    if (typeof value === "string") {
      const trimmed = value.trim();
      if (trimmed.length > 0) {
        classes.push(trimmed);
      }
    }
  }
  return classes.join(" ");
}
