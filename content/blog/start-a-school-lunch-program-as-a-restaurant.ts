import type { BlogPost } from "@/lib/blog";

export const startSchoolLunchProgram: BlogPost = {
  slug: "start-a-school-lunch-program-as-a-restaurant",
  title: "How to start a school lunch program as a restaurant",
  seoTitle: "How to Start a School Lunch Program as a Restaurant",
  description:
    "A practical guide for restaurants: find a school, set the menu and price, take orders before a cutoff, collect payment up front, and deliver on time.",
  targetKeyword: "how to start a school lunch program as a restaurant",
  publishedAt: "2026-12-17",
  author: "Faheed Subhani",
  body: `
To start a school lunch program as a restaurant, you need four things: a school that wants a lunch option, a short menu you can make in volume, a way to take orders and payment before a cutoff, and a reliable delivery window. Get those right and school lunch becomes a steady weekday revenue line that you can plan around, instead of a scramble.

I run a hot lunch program from my own restaurant every week, and this is the playbook I wish I had on day one.

## 1. Find the right school and the right contact

Private schools, charter schools, preschools and daycares are the easiest place to start, because they choose their own lunch vendors. Public school districts usually run their own cafeterias and buy through formal bids, which is a different business.

The person to talk to is rarely the principal. Ask for whoever runs lunch today: often an office manager, a PTA or PTO volunteer, or a parent coordinator. Lead with what makes their life easier:

- Parents order and pay online, so the school never handles cash or chases payments.
- Orders close before a set cutoff, so there are no surprise headcounts.
- Every meal arrives labeled with the student's name and class.

Ask how lunch works now, how many students usually buy, which days they want, and what they dislike about the current setup. Those answers shape everything else.

## 2. Build a short menu that travels well

School lunch is not your full menu. Pick four to six items that hold up for 30 to 60 minutes in a box, that kids actually eat, and that your kitchen can make quickly in volume.

- Include at least one vegetarian option, and clear allergen labels on every item.
- Offer a few add-ons, such as a drink, fruit or a side, instead of a long menu.
- Keep the same core items each week and rotate one special. Consistency makes ordering and prep faster.
- Ask the school about rules on nuts, sugary drinks and packaging before you finalize anything.

## 3. Price it for the real cost of the program

A school lunch looks cheap per plate, but the program has costs a dine-in order does not: individual packaging, labels, a delivery run, and staff time to sort orders by class. Price each item to cover food, packaging, payment processing and delivery, then sanity-check against what families pay for lunch elsewhere.

Some schools ask for a share of revenue, often to fund a PTA program. If you agree to one, build it into the price from the start rather than taking it out of your margin later. Put the terms in writing.

## 4. Set an ordering cutoff and stick to it

The cutoff is the single most important rule in a school lunch program. It turns guesswork into an exact prep list.

- A common choice is the day before by a fixed time, or a weekly cutoff for the following week.
- Late orders are the exception, not the rule. If you allow them, set a firm limit.
- Send a reminder to parents before the cutoff. It lifts order volume more than anything else.

Weekly ordering, where parents choose the whole week in one checkout, is easier for families and gives you earlier visibility for purchasing.

## 5. Collect payment before you cook

Take payment at the time of order, not at pickup. Collecting money afterwards, through cash envelopes, payment apps or invoices to the school, is where most programs lose time and money.

Decide your refund rules up front: what happens when a student is absent, when school closes for weather, or when an item sells out. Write them down where parents can see them before they pay.

## 6. Plan prep, labels and delivery

On the day, your kitchen needs three lists: totals per item for prep, a packing list grouped by class or grade, and a label for every meal with the student's name, class and any allergy notes.

Agree on a delivery window with the school, usually 15 to 30 minutes before the lunch period, and on exactly where meals are dropped off and who signs for them. Use insulated carriers for hot food, and keep each class's meals together.

## 7. Run a short pilot, then grow

Start with one school, one or two days a week, for a few weeks. Fix what breaks, such as packaging, timing and labels, before adding days or schools. Once the routine is smooth, a second school on the same delivery run adds revenue with very little extra work.

## Doing it with spreadsheets versus software

Many programs start with a Google Form, a payment app and a spreadsheet. That works for a handful of orders, but it breaks down fast: payments don't match orders, cutoffs are hard to enforce, and someone spends every night counting and writing labels by hand.

Lunch ordering software handles the repetitive parts: an online menu with a hard cutoff, card payments collected up front, a live order count, kitchen sheets and printed labels. [LunchPad](/school-lunch-ordering-software) was built for exactly this, by a restaurant owner who runs a school lunch program. Plans are a flat monthly fee starting at $49 with no per-order fees from LunchPad (Stripe deducts its standard card processing fee from each payment), and you can [try it free for 14 days](/signup).
`,
  faq: [
    {
      q: "Do I need a special license to sell lunch to a school?",
      a: "Requirements vary by state and by school. At minimum you will need your normal food service permit and liability insurance; many schools also ask for a certificate of insurance naming the school. Check with your local health department and the school before you start.",
    },
    {
      q: "How many orders does a school lunch program need to be worth it?",
      a: "It depends on your costs, your menu price and how many schools share a delivery run. Work out your cost per order, including packaging, delivery time and payment fees, and set a minimum daily order count before you commit to a day.",
    },
    {
      q: "What ordering cutoff works best?",
      a: "Most programs use the previous day at a fixed time, or a weekly cutoff for the following week. The best cutoff is the latest time that still lets you buy ingredients and plan prep without waste.",
    },
    {
      q: "Should parents pay per order or in advance for the week?",
      a: "Paying at the time of order works for both. Weekly ordering with one checkout is easier for parents and gives you earlier visibility, so it is a good default once families are used to the program.",
    },
    {
      q: "How do I handle food allergies?",
      a: "Label allergens on every menu item, let parents add allergy notes to each order, and print those notes on the meal label. Agree with the school on how allergy meals are handed out.",
    },
  ],
};
