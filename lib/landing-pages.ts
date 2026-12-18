/**
 * Content for LunchPad's keyword landing pages (apex marketing site only).
 * Each page is rendered by components/seo-landing-page.tsx. Keep every claim
 * true: features must exist in the product, and no customer names, counts
 * or quotes unless they are real and approved.
 */
export type LandingSection = {
  heading: string;
  intro?: string;
  points?: { title: string; body: string }[];
};

export type LandingPageContent = {
  path: string;
  /** <title>; under 60 characters, used as-is (no "| LunchPad" suffix). */
  seoTitle: string;
  /** Meta description; under 155 characters. */
  description: string;
  targetKeyword: string;
  eyebrow: string;
  h1: string;
  /** First paragraph: answers the search in two sentences. */
  lede: string;
  sections: LandingSection[];
  comparison: { heading: string; rows: { task: string; manual: string; lunchpad: string }[] };
  faq: { q: string; a: string }[];
  updatedAt: string;
};

const SHARED_FEATURES: { title: string; body: string }[] = [
  {
    title: "Menus with photos and options",
    body: "Build your menu once with photos, prices, add-ons and removals.",
  },
  {
    title: "Ordering cutoffs per delivery date",
    body: "Orders close automatically at the time you set, and families get automated order emails.",
  },
  {
    title: "Payments up front through Stripe",
    body: "Parents and customers pay by card when they order, on your own Stripe account. LunchPad takes no cut of the order.",
  },
  {
    title: "Kitchen sheets and printed labels",
    body: "Get item totals for prep, packing lists by school and class, and a label for every meal with the name and allergy notes.",
  },
  {
    title: "Multi-day and weekly checkout",
    body: "Families plan several days or a whole week in one checkout, which gives you earlier visibility for purchasing.",
  },
  {
    title: "Several schools from one dashboard",
    body: "Run multiple schools or offices, each with its own schedule, from one live order dashboard with refunds built in.",
  },
];

export const SCHOOL_LUNCH_ORDERING_SOFTWARE: LandingPageContent = {
  path: "/school-lunch-ordering-software",
  seoTitle: "School Lunch Ordering Software for Restaurants | LunchPad",
  description:
    "School lunch ordering software for restaurants and caterers: online menus, order cutoffs, Stripe payments and labels. Flat monthly plans from $49.",
  targetKeyword: "school lunch ordering software",
  eyebrow: "School lunch ordering software",
  h1: "School lunch ordering software for restaurants and caterers",
  lede:
    "LunchPad is school lunch ordering software for the restaurants and caterers who feed schools. Parents order and pay online before your cutoff, and your kitchen gets exact counts, packing lists and printed labels, for a flat monthly fee.",
  sections: [
    {
      heading: "Built for the operator, not the cafeteria",
      intro:
        "Most school lunch software is made for district cafeterias that track free and reduced meals. LunchPad is made for the business that cooks and delivers the food: independent restaurants, caterers and food-service companies serving private schools, charter schools, preschools and daycares.",
    },
    {
      heading: "Everything a school lunch program needs",
      points: SHARED_FEATURES,
    },
    {
      heading: "How it works",
      points: [
        { title: "1. Set up your menu and schools", body: "Add your items, your schools and the days you deliver. Your branded ordering site is ready the same day." },
        { title: "2. Share one link with families", body: "Parents create an account, add their children and order for a day or the whole week." },
        { title: "3. Orders close at your cutoff", body: "No late adds or surprises. You see the final count before you buy and prep." },
        { title: "4. Print, pack and deliver", body: "Print kitchen sheets and labels, pack by class, and deliver. Refunds and changes are handled in the dashboard." },
      ],
    },
  ],
  comparison: {
    heading: "LunchPad versus forms and spreadsheets",
    rows: [
      { task: "Taking orders", manual: "Google Form or paper sheet", lunchpad: "Online menu with a hard cutoff" },
      { task: "Collecting payment", manual: "Cash, checks or payment apps, matched by hand", lunchpad: "Card payment at checkout, paid to your Stripe account" },
      { task: "Prep counts", manual: "Counted from a spreadsheet the night before", lunchpad: "Live totals per item and per school" },
      { task: "Labels", manual: "Handwritten names on bags", lunchpad: "Printed labels with name, class and allergy notes" },
      { task: "Changes and refunds", manual: "Emails and texts back and forth", lunchpad: "Handled in the order dashboard" },
    ],
  },
  faq: [
    {
      q: "Who is LunchPad for?",
      a: "Restaurants, caterers and food-service operators that sell lunch to schools, daycares, camps or offices and need online ordering, payments and kitchen paperwork in one place.",
    },
    {
      q: "How much does LunchPad cost?",
      a: "Plans are a flat $49, $99 or $199 a month depending on how many locations and orders you have, and every plan starts with a 14-day free trial. LunchPad takes no per-order fee; Stripe deducts its standard card processing fee from each payment.",
    },
    {
      q: "Do parents pay LunchPad or the restaurant?",
      a: "Parents pay by card at checkout on the operator's own Stripe account, under the operator's business name. Stripe deducts its standard processing fee; LunchPad takes nothing from the order.",
    },
    {
      q: "Can I serve more than one school?",
      a: "Yes. Each school or office can have its own delivery days and cutoffs, and you manage all of them from one dashboard.",
    },
    {
      q: "Does it handle food allergies?",
      a: "Parents can add allergy notes for each child, those notes print on the meal label, and you can show an allergen notice on your ordering site.",
    },
  ],
  updatedAt: "2026-12-17",
};

export const HOT_LUNCH_PROGRAM_SOFTWARE: LandingPageContent = {
  path: "/hot-lunch-program-software",
  seoTitle: "Hot Lunch Program Software: Online Ordering | LunchPad",
  description:
    "Run your school hot lunch program online: parents order and pay before the cutoff, and the kitchen gets counts and labels. No paper forms. Try it free.",
  targetKeyword: "hot lunch program software",
  eyebrow: "Hot lunch program software",
  h1: "Hot lunch program software that replaces paper forms",
  lede:
    "LunchPad runs your school hot lunch program online: parents pick meals and pay before the cutoff, and the restaurant or caterer gets exact counts and labeled meals. No order forms, no cash envelopes and no chasing payments.",
  sections: [
    {
      heading: "For everyone who runs hot lunch day",
      points: [
        {
          title: "Restaurants and caterers",
          body: "Run hot lunch as a steady weekday revenue line, with payment collected before you cook and a prep list you can trust.",
        },
        {
          title: "PTA and PTO coordinators",
          body: "Stop collecting envelopes and counting orders. Point families to one link and let the restaurant handle fulfillment.",
        },
        {
          title: "School office staff",
          body: "No cash in the office, no lost forms, and meals arrive labeled by student and class.",
        },
      ],
    },
    {
      heading: "What a hot lunch program needs",
      points: SHARED_FEATURES,
    },
    {
      heading: "Moving from paper to online in a week",
      points: [
        { title: "Pick your menu and days", body: "Start with the hot lunch days you already run and four to six items that travel well." },
        { title: "Set the cutoff", body: "The previous day or a weekly cutoff both work. The point is a final count before you buy food." },
        { title: "Send families one link", body: "Share it in the school newsletter. Parents add their children once and reorder in a few taps." },
        { title: "Print and deliver", body: "Labels and packing lists come straight from the order dashboard on the morning of delivery." },
      ],
    },
  ],
  comparison: {
    heading: "Paper hot lunch versus LunchPad",
    rows: [
      { task: "Order forms", manual: "Paper slips sent home and returned", lunchpad: "Parents order online, on web or the iOS app" },
      { task: "Money", manual: "Cash and checks counted by volunteers", lunchpad: "Card payment when the order is placed" },
      { task: "Late orders", manual: "Squeezed in by hand", lunchpad: "Closed automatically at the cutoff" },
      { task: "Day-of sorting", manual: "Matching names to bags", lunchpad: "Printed labels by student and class" },
      { task: "Absences and refunds", manual: "Tracked in a notebook", lunchpad: "Refunds issued from the dashboard" },
    ],
  },
  faq: [
    {
      q: "What is hot lunch program software?",
      a: "It is an online system for school hot lunch: families order and pay ahead, orders close at a cutoff, and the food provider gets counts and labels for each delivery day.",
    },
    {
      q: "Can a PTA use LunchPad?",
      a: "LunchPad accounts are run by the food provider, usually a restaurant or caterer. A PTA or school can ask its hot lunch vendor to use LunchPad so families order and pay online.",
    },
    {
      q: "Can parents order for the whole week?",
      a: "Yes. Multi-day checkout lets parents choose meals for several days or the whole week and pay once.",
    },
    {
      q: "What does it cost?",
      a: "Plans are a flat monthly fee starting at $49, with a 14-day free trial. LunchPad takes no per-order fee; Stripe deducts its standard card processing fee from each payment.",
    },
    {
      q: "What happens if a student is absent?",
      a: "The operator decides its refund policy and can refund an order from the dashboard.",
    },
  ],
  updatedAt: "2026-12-17",
};

export const LANDING_PAGES: LandingPageContent[] = [
  SCHOOL_LUNCH_ORDERING_SOFTWARE,
  HOT_LUNCH_PROGRAM_SOFTWARE,
];
