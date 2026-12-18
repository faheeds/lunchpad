import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Start your 14-day free trial",
  description:
    "Sign up for LunchPad lunch ordering software. Plans from $49/month, no per-order fees, no credit card to start.",
};

export default function SignupLayout({ children }: { children: React.ReactNode }) {
  return children;
}
