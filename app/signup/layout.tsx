import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Start your 14-day free trial",
  description:
    "Sign up for LunchPad lunch ordering software. Flat monthly plans from $49, no per-order fees from LunchPad, and a 14-day free trial.",
};

export default function SignupLayout({ children }: { children: React.ReactNode }) {
  return children;
}
