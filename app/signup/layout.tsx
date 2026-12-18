import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Start your 14-day free trial",
  description:
    "Sign up for LunchPad lunch ordering software. Plans from $49/month, with a 14-day free trial.",
};

export default function SignupLayout({ children }: { children: React.ReactNode }) {
  return children;
}
