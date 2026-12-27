"use client";

import { useId, type ComponentProps, type ReactNode } from "react";

type FieldProps = Omit<ComponentProps<"input">, "id" | "children"> & {
  label: string;
  children?: ReactNode;
};

export function Field({ label, children, ...props }: FieldProps) {
  const id = useId();
  return (
    <div className="field">
      <label className="block" htmlFor={id}>{label}</label>
      <div className="input-row flex items-center">
        <input {...props} id={id} className="min-w-0 flex-1" />
        {children}
      </div>
    </div>
  );
}
