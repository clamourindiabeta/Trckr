import type { InputHTMLAttributes } from "react";
import { Input } from "./input";

export interface DateInputProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, "type"> {
  label?: string;
  hint?: string;
  error?: string;
}

export function DateInput(props: DateInputProps) {
  return <Input type="date" {...props} />;
}
