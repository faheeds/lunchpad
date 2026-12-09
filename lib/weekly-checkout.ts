import { OrderStatus, PaymentStatus, WeeklyCheckoutStatus } from "@prisma/client";
import { formatInTimeZone } from "date-fns-tz";
import { prisma } from "@/lib/db";
import { getRequiredChoicesForMenuItem } from "@/lib/menu-config";
import { resolveLineItemPrice } from "@/lib/pricing";
import { getUpcomingOrderingWindowRange, getWeekdayNumber, pickWeekScope, type WeekScope } from "@/lib/weekly-week";
import { assertOrderCapacity } from "@/lib/orders";
import { pickApplicableDiscounts } from "@/lib/discounts";
import { logActivity } from "@/lib/activity";
import { formatCurrency } from "@/lib/utils";

/**
 * Scores one batch item's discount independently of every other item in
 * the same batch — eligibility (most importantly firstOrderOnly) is
 * evaluated per child (studentName + grade), so two kids in the same
 * cart can legitimately get different discounts, or one can qualify for
 * the welcome offer while a sibling doesn't. This mirrors exactly what
 * lib/orders.ts's createPendingOrder already does for a single-item
 * checkout — this is that same call, just made once per batch item.
 *
 * NOTE: a promo `code` with maxRedemptionsPerUser is checked against
 * already-persisted redemptions, so two items in the SAME batch can
 * both win the same limited code (its redemption rows don't exist yet
 * to count against each other) — same accepted race class the capacity
 * check above already documents; a real-world code should rarely have
 * enough volume in one cart for this to matter.
 */
async function scoreItemDiscount(args: {
  restaurantId: string;
  schoolId: string;
  deliveryDate: Date;
  parentUserId: string;
  parentEmail?: string | null;
  studentName: string;
  grade: string | null;
  menuItemId: string;
  category: string | null;
  lineTotalCents: number;
  code?: string | null;
  /** Delivery dates of the other items in this checkout (for multi-day tiers). */
  sameCheckoutDeliveryDates?: Date[];
}) {
  const result = await pickApplicableDiscounts({
    cart: {
      restaurantId: args.restaurantId,
      schoolId: args.schoolId,
      deliveryDate: args.deliveryDate,
      parentUserId: args.parentUserId,
      parentEmail: args.parentEmail ?? null,
      sameCheckoutDeliveryDates: args.sameCheckoutDeliveryDates,
      grade: args.grade,
      studentName: args.studentName,
      lines: [{ menuItemId: args.menuItemId, category: args.category, lineTotalCents: args.lineTotalCents }],
    },
    code: args.code,
  });
  const winning = result.code ?? result.auto;
  return {
    discountId: winning?.discount.id ?? null,
    discountCents: winning?.amountCents ?? 0,
    discountName: winning?.discount.name ?? null,
  };
}

/** Everything scoreItemDiscount needs about one batch item, stashed on the
 *  item while the batch is assembled so discounts can be scored AFTER all
 *  items (and therefore every delivery date in the checkout) are known. */
type ScoreInput = {
  schoolId: string;
  /** School's IANA timezone — for local-date display in previews. */
  timezone: string;
  deliveryDate: Date;
  studentName: string;
  grade: string | null;
  menuItemId: string;
  category: string | null;
  lineTotalCents: number;
};

/**
 * Scores every item's discount once the whole checkout is known. Each item
 * is still scored independently (per child), but now also sees the delivery
 * dates of the same student's other days in the same cart — required for multi-day tiers
 * ("3rd day of the week = 25% off"), since none of those orders are paid
 * (and so none are in the DB) yet.
 */
async function applyBatchDiscounts<T extends { _score: ScoreInput }>(
  items: T[],
  common: {
    restaurantId: string;
    parentUserId: string;
    parentEmail?: string | null;
    code?: string | null;
  }
) {
  // Multi-day tiers are per student: only the same child's other days in this
  // cart count toward their streak, never a sibling's.
  const studentKey = (score: ScoreInput) =>
    `${score.studentName.trim().toLowerCase()}|${(score.grade ?? "").trim().toLowerCase()}`;
  const scored = await Promise.all(
    items.map(async ({ _score, ...rest }) => {
      const sameCheckoutDeliveryDates = items
        .filter((other) => studentKey(other._score) === studentKey(_score))
        .map((other) => other._score.deliveryDate);
      const result = await scoreItemDiscount({
        restaurantId: common.restaurantId,
        parentUserId: common.parentUserId,
        parentEmail: common.parentEmail,
        code: common.code,
        sameCheckoutDeliveryDates,
        ..._score,
      });
      return {
        item: { ...rest, discountId: result.discountId, discountCents: result.discountCents },
        score: _score,
        discountName: result.discountName,
      };
    })
  );
  return {
    items: scored.map((s) => s.item),
    scores: scored.map((s) => s.score),
    discountNames: scored.map((s) => s.discountName),
  };
}

const WEEKDAY_LABELS: Record<number, string> = {
  1: "Monday",
  2: "Tuesday",
  3: "Wednesday",
  4: "Thursday",
  5: "Friday",
  6: "Saturday",
  7: "Sunday"
};

function buildOrderNumber(timezone: string) {
  return `SL-${formatInTimeZone(new Date(), timezone, "yyyyMMdd")}-${Math.floor(1000 + Math.random() * 9000)}`;
}

/**
 * Proportionally reallocates each item's share of the ACTUAL amount
 * Stripe charged (amountTotalCents from the webhook) against each
 * item's raw (gross, pre-discount) lineTotalCents, so every Order's
 * totalCents adds up to exactly what was paid.
 *
 * Renamed from the old distributeExtraCents, which only handled the
 * actual total being >= the raw subtotal (i.e. only ever added tax on
 * top) and silently returned the untouched gross amounts whenever the
 * actual total came in lower — which is exactly what happens whenever a
 * discount applies (actual = gross - discount + tax, and a typical
 * discount is bigger than tax). That meant a paid Order's totalCents
 * could show the full undiscounted price even though the customer paid
 * less. This version scales correctly either direction; the last item
 * still absorbs the rounding remainder so the sum matches exactly.
 */
function allocateActualTotal(baseAmounts: number[], actualTotalCents: number) {
  const subtotal = baseAmounts.reduce((sum, value) => sum + value, 0);
  if (!subtotal || actualTotalCents === subtotal) {
    return [...baseAmounts];
  }

  let remaining = actualTotalCents;

  return baseAmounts.map((amount, index) => {
    if (index === baseAmounts.length - 1) {
      return remaining;
    }

    const share = Math.round((actualTotalCents * amount) / subtotal);
    remaining -= share;
    return share;
  });
}

/**
 * Shared by the real weekly checkout and the read-only preview, so the
 * numbers a parent sees before paying are produced by exactly the same
 * code that later prices the batch. `preview: true` skips the monthly
 * capacity guard and reports unavailable days as `skippedItems` instead of
 * throwing; it never writes.
 */
async function buildWeeklyBatch(
  parentUserId: string,
  code: string | null | undefined,
  options: { preview: boolean; week?: WeekScope | null }
) {
  const parent = await prisma.parentUser.findUnique({
    where: { id: parentUserId },
    include: {
      weeklyPlans: {
        where: {
          isActive: true,
          parentChild: {
            archivedAt: null
          }
        },
        include: {
          parentChild: true,
          school: true,
          menuItem: {
            include: {
              options: true,
              sizes: true
            }
          }
        },
        orderBy: [{ weekday: "asc" }, { sortOrder: "asc" }, { createdAt: "asc" }]
      }
    }
  });

  if (!parent) {
    throw new Error("Parent account not found.");
  }

  if (!parent.weeklyPlans.length) {
    throw new Error("No active weekly lunch plans found.");
  }

  // Same monthly order cap as a regular checkout — check before building
  // out a multi-day batch. This is a soft check against the count as of
  // right now (not reserving capacity for every day in the batch), same
  // tolerance the discount engine below documents: a race past the cap
  // is harmless and rare for a usage-based SaaS limit like this one.
  if (!options.preview) {
    await assertOrderCapacity(parent.weeklyPlans[0].school.restaurantId);
  }

  const now = new Date();
  const primaryTimezone = parent.weeklyPlans[0]?.school.timezone ?? "America/Los_Angeles";
  const targetRange = getUpcomingOrderingWindowRange(now, primaryTimezone);
  const schoolIds = [...new Set(parent.weeklyPlans.map((plan) => plan.schoolId))];

  const windowDeliveryDates = await prisma.deliveryDate.findMany({
    where: {
      deliveryDate: {
        gte: targetRange.start,
        lte: targetRange.end
      },
      schoolId: { in: schoolIds }
    },
    include: {
      school: true,
      menuAvailability: {
        where: { isAvailable: true },
        include: {
          menuItem: {
            include: { options: true }
          }
        }
      }
    },
    orderBy: { deliveryDate: "asc" }
  });

  // One checkout = one lunch week. The window above spans the rest of this
  // week plus all of next week; narrow it to the chosen week so days from
  // different weeks are never bundled into one payment (or counted together
  // for multi-day discounts).
  const { range: weekRange } = pickWeekScope({
    requested: options.week,
    now,
    timezone: primaryTimezone,
    dates: windowDeliveryDates
      .filter((d) => d.orderingOpen && d.cutoffAt > now)
      .map((d) => d.deliveryDate)
  });
  const allWeekDeliveryDates = windowDeliveryDates.filter(
    (d) => d.deliveryDate >= weekRange.start && d.deliveryDate <= weekRange.end
  );

  if (!allWeekDeliveryDates.length) {
    throw new Error("No upcoming delivery dates are available for the saved children on this plan.");
  }

  const eligibleDeliveryDates = allWeekDeliveryDates.filter(
    (deliveryDate) => deliveryDate.orderingOpen && deliveryDate.cutoffAt > now
  );

  if (!eligibleDeliveryDates.length) {
    throw new Error("Ordering has closed for every delivery date in the upcoming lunch week.");
  }

  // Derive restaurantId from the first school on the plan (all plans for one
  // parent within a weekly checkout belong to one restaurant). Needed up
  // front now, not just for the final create — each item's discount score
  // below requires it.
  const firstSchool = eligibleDeliveryDates[0]?.school;
  const restaurantId = firstSchool
    ? (await prisma.school.findUnique({ where: { id: firstSchool.id }, select: { restaurantId: true } }))?.restaurantId
    : null;

  if (!restaurantId) {
    throw new Error("Could not determine restaurant for weekly checkout.");
  }

  const skippedItems: string[] = [];

  const batchItemGroups = await Promise.all(parent.weeklyPlans.map(async (plan) => {
    const weekdayLabel = WEEKDAY_LABELS[plan.weekday] ?? `Day ${plan.weekday}`;
    const matchingDeliveryDate = eligibleDeliveryDates.find(
      (deliveryDate) =>
        deliveryDate.schoolId === plan.schoolId &&
        getWeekdayNumber(deliveryDate.deliveryDate, deliveryDate.school.timezone) === plan.weekday
    );

    if (!matchingDeliveryDate) {
      const sameDayDelivery = allWeekDeliveryDates.find(
        (deliveryDate) =>
          deliveryDate.schoolId === plan.schoolId &&
          getWeekdayNumber(deliveryDate.deliveryDate, deliveryDate.school.timezone) === plan.weekday
      );

      skippedItems.push(
        sameDayDelivery
          ? `${weekdayLabel}: ${plan.parentChild.studentName} - ${plan.menuItem.name} could not be included because ordering is already closed.`
          : `${weekdayLabel}: ${plan.parentChild.studentName} - ${plan.menuItem.name} could not be included because no delivery date is scheduled.`
      );
      return [];
    }

    const availability = matchingDeliveryDate.menuAvailability.find((entry) => entry.menuItemId === plan.menuItemId);
    if (!availability) {
      skippedItems.push(
        `${weekdayLabel}: ${plan.parentChild.studentName} - ${plan.menuItem.name} is unavailable for ${matchingDeliveryDate.school.name}.`
      );
      return [];
    }

    const requiredChoices = getRequiredChoicesForMenuItem(plan.menuItem);
    if (requiredChoices.length && (!plan.choice || !requiredChoices.includes(plan.choice))) {
      skippedItems.push(
        `${weekdayLabel}: ${plan.parentChild.studentName} - ${plan.menuItem.name} is missing a required choice.`
      );
      return [];
    }

    // Resolve the size-variant price. When the menu item has sizes the
    // plan must carry a valid one, otherwise the line would silently
    // fall back to basePriceCents (often 0 for sized items) — so skip
    // with an error, mirroring the requiredChoice guard above.
    const itemSizes = plan.menuItem.sizes;
    let resolvedBaseCents = plan.menuItem.basePriceCents;
    if (itemSizes.length) {
      const matchedSize = plan.size
        ? itemSizes.find((size) => size.name === plan.size)
        : undefined;
      if (!matchedSize) {
        skippedItems.push(
          `${weekdayLabel}: ${plan.parentChild.studentName} - ${plan.menuItem.name} is missing a size selection.`
        );
        return [];
      }
      resolvedBaseCents = matchedSize.priceCents;
    }

    const lineTotalCents = resolveLineItemPrice({
      basePriceCents: resolvedBaseCents,
      additions: plan.menuItem.options.filter(
        (option) => option.optionType === "ADD_ON" && plan.additions.includes(option.name)
      ),
    });

    return [
      {
        _score: {
          schoolId: plan.schoolId,
          timezone: matchingDeliveryDate.school.timezone,
          deliveryDate: matchingDeliveryDate.deliveryDate,
          studentName: plan.parentChild.studentName,
          grade: plan.parentChild.grade ?? null,
          menuItemId: plan.menuItemId,
          category: plan.menuItem.category ?? null,
          lineTotalCents,
        } satisfies ScoreInput,
        parentChildId: plan.parentChildId,
        schoolId: plan.schoolId,
        deliveryDateId: matchingDeliveryDate.id,
        menuItemId: plan.menuItemId,
        choice: plan.choice,
        size: plan.size,
        additions: plan.additions,
        removals: plan.removals,
        itemNameSnapshot: plan.menuItem.name,
        basePriceCents: resolvedBaseCents,
        lineTotalCents,
      }
    ];
  }));

  const unscoredItems = batchItemGroups.flat();

  if (skippedItems.length && !options.preview) {
    throw new Error(`Weekly checkout could not continue. ${skippedItems.join(" ")}`);
  }

  if (!unscoredItems.length) {
    if (options.preview) {
      return { restaurantId, batchItems: [], scores: [], discountNames: [], skippedItems, subtotalCents: 0, discountCents: 0, totalCents: 0 };
    }
    throw new Error("No delivery dates in the upcoming lunch week matched the planned items.");
  }

  const { items: batchItems, scores, discountNames } = await applyBatchDiscounts(unscoredItems, {
    restaurantId,
    parentUserId,
    parentEmail: parent.email,
    code,
  });

  const subtotalCents = batchItems.reduce((sum, item) => sum + item.lineTotalCents, 0);
  const discountCents = batchItems.reduce((sum, item) => sum + item.discountCents, 0);
  const totalCents = Math.max(0, subtotalCents - discountCents);

  return { restaurantId, batchItems, scores, discountNames, skippedItems, subtotalCents, discountCents, totalCents };
}

export async function createWeeklyCheckoutBatch(
  parentUserId: string,
  code?: string | null,
  week?: WeekScope | null
) {
  const built = await buildWeeklyBatch(parentUserId, code, { preview: false, week });

  return prisma.weeklyCheckoutBatch.create({
    data: {
      parentUserId,
      restaurantId: built.restaurantId,
      subtotalCents: built.subtotalCents,
      discountCents: built.discountCents,
      totalCents: built.totalCents,
      items: {
        create: built.batchItems
      }
    },
    include: {
      items: {
        include: {
          parentChild: true,
          deliveryDate: { include: { school: true } }
        }
      },
      parentUser: true
    }
  });
}

export interface WeeklyCheckoutPreviewLine {
  /** yyyy-MM-dd local delivery date. */
  date: string;
  weekdayLabel: string;
  studentName: string;
  itemName: string;
  lineTotalCents: number;
  discountCents: number;
  discountName: string | null;
}

export interface WeeklyCheckoutPreview {
  lines: WeeklyCheckoutPreviewLine[];
  subtotalCents: number;
  discountCents: number;
  /** Before sales tax — Stripe adds tax on its page. */
  totalCents: number;
  /** Distinct discount names that applied (for the summary headline). */
  discountNames: string[];
  /** Planned days that can't be included (closed / unavailable). */
  skipped: string[];
}

/**
 * Read-only: prices the upcoming week exactly as createWeeklyCheckoutBatch
 * would (same builder, same discount engine) but writes nothing, so the web
 * cart can show the savings BEFORE the parent is sent to Stripe.
 */
export async function previewWeeklyCheckoutBatch(
  parentUserId: string,
  code?: string | null,
  week?: WeekScope | null
): Promise<WeeklyCheckoutPreview> {
  const built = await buildWeeklyBatch(parentUserId, code, { preview: true, week });

  const lines: WeeklyCheckoutPreviewLine[] = built.batchItems.map((item, i) => {
    const score = built.scores[i];
    return {
      date: formatInTimeZone(score.deliveryDate, score.timezone, "yyyy-MM-dd"),
      weekdayLabel: formatInTimeZone(score.deliveryDate, score.timezone, "EEE, MMM d"),
      studentName: score.studentName,
      itemName: item.itemNameSnapshot,
      lineTotalCents: item.lineTotalCents,
      discountCents: item.discountCents,
      discountName: built.discountNames[i],
    };
  });
  lines.sort((a, b) => a.date.localeCompare(b.date));

  return {
    lines,
    subtotalCents: built.subtotalCents,
    discountCents: built.discountCents,
    totalCents: built.totalCents,
    discountNames: [...new Set(built.discountNames.filter((n): n is string => Boolean(n)))],
    skipped: built.skippedItems,
  };
}

/**
 * Builds a WeeklyCheckoutBatch from a live, ad-hoc cart submitted by the
 * mobile app for one or more delivery dates — as opposed to
 * createWeeklyCheckoutBatch, which reads pre-saved WeeklyLunchPlan rows.
 * Reuses the exact same WeeklyCheckoutBatch/WeeklyCheckoutBatchItem models
 * and the exact same downstream payment/webhook path
 * (createWeeklyStripeCheckoutSession + markWeeklyBatchPaidByCheckoutSession
 * are both already generic and need zero changes) — this function's only
 * job is validating client-submitted cart data with the same rigor
 * createWeeklyCheckoutBatch already applies to server-read weekly-plan
 * data, since a mobile client cannot be trusted to submit correct prices,
 * valid children, or valid delivery-date/menu-item combinations.
 *
 * Each cart item carries its own deliveryDateId (not one shared for the
 * whole cart) so a single checkout can include children at different
 * schools ordering on the same day — each item is independently
 * validated against its own assigned child's actual school, so a child
 * can never be attributed to a delivery date at a school they don't
 * attend, regardless of what else is in the same cart.
 *
 * This is how a single cart with items for multiple different children
 * (at the same school or different schools) becomes multiple separate
 * Order rows after payment — each WeeklyCheckoutBatchItem always becomes
 * exactly one Order (existing behavior in
 * markWeeklyBatchPaidByCheckoutSession, unchanged), so three items for
 * three different kids in one cart produces three Orders, correctly
 * attributed, from one payment.
 */
async function prepareAdHocBatch(
  parentUserId: string,
  cartItems: {
    parentChildId: string;
    deliveryDateId: string;
    menuItemId: string;
    choice?: string | null;
    size?: string | null;
    additions: string[];
    removals: string[];
  }[],
  code: string | null | undefined,
  preview: boolean
) {
  if (!cartItems.length) {
    throw new Error("Cart is empty.");
  }

  const now = new Date();

  const deliveryDateIds = [...new Set(cartItems.map((item) => item.deliveryDateId))];
  const deliveryDates = await prisma.deliveryDate.findMany({
    where: { id: { in: deliveryDateIds } },
    include: {
      school: true,
      menuAvailability: {
        where: { isAvailable: true },
        include: { menuItem: { include: { options: true, sizes: true } } }
      }
    }
  });
  const deliveryDateById = new Map(deliveryDates.map((d) => [d.id, d]));
  const missingDeliveryDate = deliveryDateIds.find((id) => !deliveryDateById.has(id));
  if (missingDeliveryDate) {
    throw new Error("Delivery date not found.");
  }
  const closedDeliveryDate = deliveryDates.find((d) => !d.orderingOpen || d.cutoffAt <= now);
  if (closedDeliveryDate) {
    throw new Error(`Ordering has closed for ${closedDeliveryDate.school.name}.`);
  }

  // Every delivery date referenced in the cart must belong to the same
  // restaurant -- a cart spanning multiple schools at one restaurant is
  // supported; a cart somehow spanning two different restaurants is not
  // and would indicate something has gone wrong upstream.
  const schoolIds = [...new Set(deliveryDates.map((d) => d.schoolId))];
  const schools = await prisma.school.findMany({
    where: { id: { in: schoolIds } },
    select: { id: true, restaurantId: true }
  });
  const restaurantIds = new Set(schools.map((s) => s.restaurantId));
  if (restaurantIds.size !== 1) {
    throw new Error("Could not determine a single restaurant for this order.");
  }
  const restaurantId = [...restaurantIds][0];

  // Same monthly order cap as a regular checkout — see the comment in
  // createWeeklyCheckoutBatch above for why this is a soft, count-as-of-now
  // check rather than reserving capacity for every item in the cart.
  if (!preview) await assertOrderCapacity(restaurantId);

  // Verify every referenced child actually belongs to the authenticated
  // parent, not just that a parentChildId string was supplied. This is
  // the one check createWeeklyCheckoutBatch doesn't need (its data comes
  // from parent.weeklyPlans, already scoped by definition) but is
  // essential here since the client submits parentChildId directly.
  const childIds = [...new Set(cartItems.map((item) => item.parentChildId))];
  const children = await prisma.parentChild.findMany({
    where: { id: { in: childIds }, parentUserId, archivedAt: null }
  });
  const childById = new Map(children.map((c) => [c.id, c]));
  const missingChild = childIds.find((id) => !childById.has(id));
  if (missingChild) {
    throw new Error("One of the selected eaters could not be verified.");
  }

  const skippedItems: string[] = [];

  const batchItemGroups = await Promise.all(cartItems.map(async (cartItem) => {
    const child = childById.get(cartItem.parentChildId)!;
    const deliveryDate = deliveryDateById.get(cartItem.deliveryDateId)!;

    // Each item is checked against its OWN delivery date's school, not a
    // single shared one — this is what makes a genuinely multi-school
    // cart safe: a child assigned to an item can never end up attributed
    // to a school they don't actually attend, no matter which other
    // schools appear elsewhere in the same cart.
    if (child.schoolId !== deliveryDate.schoolId) {
      skippedItems.push(
        `${child.studentName} is registered at a different location than the delivery date selected for their item.`
      );
      return [];
    }

    const availability = deliveryDate.menuAvailability.find(
      (entry) => entry.menuItemId === cartItem.menuItemId
    );
    if (!availability) {
      skippedItems.push(`${child.studentName}'s item is no longer available for this delivery date.`);
      return [];
    }

    const menuItem = availability.menuItem;
    const requiredChoices = getRequiredChoicesForMenuItem(menuItem);
    if (requiredChoices.length && (!cartItem.choice || !requiredChoices.includes(cartItem.choice))) {
      skippedItems.push(`${child.studentName}'s ${menuItem.name} is missing a required choice.`);
      return [];
    }

    let resolvedBaseCents = menuItem.basePriceCents;
    if (menuItem.sizes.length) {
      const matchedSize = cartItem.size
        ? menuItem.sizes.find((size) => size.name === cartItem.size)
        : undefined;
      if (!matchedSize) {
        skippedItems.push(`${child.studentName}'s ${menuItem.name} is missing a size selection.`);
        return [];
      }
      resolvedBaseCents = matchedSize.priceCents;
    }

    const lineTotalCents = resolveLineItemPrice({
      basePriceCents: resolvedBaseCents,
      additions: menuItem.options.filter(
        (option) => option.optionType === "ADD_ON" && cartItem.additions.includes(option.name)
      )
    });

    return [
      {
        _score: {
          schoolId: deliveryDate.schoolId,
          timezone: deliveryDate.school.timezone,
          deliveryDate: deliveryDate.deliveryDate,
          studentName: child.studentName,
          grade: child.grade ?? null,
          menuItemId: cartItem.menuItemId,
          category: menuItem.category ?? null,
          lineTotalCents,
        } satisfies ScoreInput,
        parentChildId: cartItem.parentChildId,
        schoolId: deliveryDate.schoolId,
        deliveryDateId: deliveryDate.id,
        menuItemId: cartItem.menuItemId,
        choice: cartItem.choice ?? null,
        size: cartItem.size ?? null,
        additions: cartItem.additions,
        removals: cartItem.removals,
        itemNameSnapshot: menuItem.name,
        basePriceCents: resolvedBaseCents,
        lineTotalCents,
      }
    ];
  }));

  const unscoredItems = batchItemGroups.flat();

  if (skippedItems.length) {
    throw new Error(`Checkout could not continue. ${skippedItems.join(" ")}`);
  }

  const { items: batchItems, scores, discountNames } = await applyBatchDiscounts(unscoredItems, {
    restaurantId,
    parentUserId,
    code,
  });

  const subtotalCents = batchItems.reduce((sum, item) => sum + item.lineTotalCents, 0);
  const discountCents = batchItems.reduce((sum, item) => sum + item.discountCents, 0);
  const totalCents = Math.max(0, subtotalCents - discountCents);

  return { restaurantId, batchItems, scores, discountNames, subtotalCents, discountCents, totalCents };
}

export async function createAdHocCheckoutBatch(
  parentUserId: string,
  cartItems: Parameters<typeof prepareAdHocBatch>[1],
  code?: string | null
) {
  const { restaurantId, batchItems, subtotalCents, discountCents, totalCents } =
    await prepareAdHocBatch(parentUserId, cartItems, code, false);

  return prisma.weeklyCheckoutBatch.create({
    data: {
      parentUserId,
      restaurantId,
      subtotalCents,
      discountCents,
      totalCents,
      items: { create: batchItems }
    },
    include: {
      items: {
        include: {
          parentChild: true,
          deliveryDate: { include: { school: true } }
        }
      },
      parentUser: true
    }
  });
}

/**
 * Read-only price preview of a live cart (same builder + discount engine as
 * createAdHocCheckoutBatch, writes nothing) so the iOS cart can show the
 * multi-day savings before the parent is sent to Stripe. Sales tax is added
 * on Stripe's page and is not included.
 */
export async function previewAdHocCheckout(
  parentUserId: string,
  cartItems: Parameters<typeof prepareAdHocBatch>[1],
  code?: string | null
): Promise<WeeklyCheckoutPreview> {
  const built = await prepareAdHocBatch(parentUserId, cartItems, code, true);
  const lines: WeeklyCheckoutPreviewLine[] = built.batchItems.map((item, i) => {
    const score = built.scores[i];
    return {
      date: formatInTimeZone(score.deliveryDate, score.timezone, "yyyy-MM-dd"),
      weekdayLabel: formatInTimeZone(score.deliveryDate, score.timezone, "EEE, MMM d"),
      studentName: score.studentName,
      itemName: item.itemNameSnapshot,
      lineTotalCents: item.lineTotalCents,
      discountCents: item.discountCents,
      discountName: built.discountNames[i],
    };
  });
  lines.sort((a, b) => a.date.localeCompare(b.date));
  return {
    lines,
    subtotalCents: built.subtotalCents,
    discountCents: built.discountCents,
    totalCents: built.totalCents,
    discountNames: [...new Set(built.discountNames.filter((n): n is string => Boolean(n)))],
    skipped: [],
  };
}

/**
 * Stripe Checkout only supports one session-level coupon, but different
 * children in a batch can independently win different discounts
 * (eligibility is scored per child in createWeeklyCheckoutBatch /
 * createAdHocCheckoutBatch above). When every item that got a discount
 * won the SAME one, use its real name on the Stripe page/receipt;
 * otherwise fall back to a generic label rather than picking one
 * arbitrarily. Shared by all three checkout-session callers (web + mobile
 * weekly-plan checkout, mobile ad-hoc cart checkout) so the same rule
 * applies everywhere.
 */
export async function computeBatchDiscountLabel(
  items: { discountId: string | null }[]
): Promise<string | undefined> {
  const distinctDiscountIds = [...new Set(items.map((item) => item.discountId).filter((id): id is string => Boolean(id)))];
  if (distinctDiscountIds.length === 0) return undefined;
  if (distinctDiscountIds.length > 1) return "Discounts";
  const discount = await prisma.discount.findUnique({
    where: { id: distinctDiscountIds[0] },
    select: { name: true },
  });
  return discount?.name;
}

export async function markWeeklyBatchPaidByCheckoutSession(
  sessionId: string,
  paymentIntentId?: string | null,
  amountTotalCents?: number | null
) {
  const redemptionsToLog: { discountName: string; amountCents: number; orderId: string; orderNumber: string }[] = [];

  const result = await prisma.$transaction(async (tx) => {
    const batch = await tx.weeklyCheckoutBatch.findFirst({
      where: { checkoutSessionId: sessionId },
      include: {
        parentUser: true,
        items: {
          include: {
            parentChild: true,
            school: true,
            deliveryDate: { include: { school: true } },
            discount: { select: { id: true, name: true } }
          }
        }
      }
    });

    if (!batch) {
      throw new Error("Weekly checkout batch not found for session.");
    }

    if (batch.status === WeeklyCheckoutStatus.PAID) {
      return { batch, createdOrderIds: [] as string[] };
    }

    // A $0 (100%-off) batch an admin has cancelled must stay cancelled: Stripe
    // keeps retrying the original "completed" event for days, and without this
    // a late retry would resurrect it into real orders. Paid batches are never
    // skipped -- if money was collected we always create the orders.
    if (
      batch.status === WeeklyCheckoutStatus.CANCELLED &&
      (amountTotalCents ?? batch.totalCents) === 0
    ) {
      return { batch, createdOrderIds: [] as string[] };
    }

    const allocatedTotals = allocateActualTotal(
      batch.items.map((item) => item.lineTotalCents - item.discountCents),
      amountTotalCents ?? batch.totalCents
    );

    const paidAt = new Date();
    const createdOrderIds: string[] = [];

    // One Order per (child, delivery day) — not per cart line. Several items
    // for the same child on the same day become ONE order with several
    // OrderItems (one label, one history row, one cancel), matching what the
    // web checkout produces. Different children or different days stay
    // separate orders.
    const groups = new Map<string, number[]>();
    batch.items.forEach((item, index) => {
      const key = `${item.parentChildId}|${item.deliveryDateId}`;
      const list = groups.get(key);
      if (list) list.push(index);
      else groups.set(key, [index]);
    });

    for (const indexes of groups.values()) {
      const groupItems = indexes.map((i) => batch.items[i]);
      const item = groupItems[0];
      const subtotalCents = groupItems.reduce((t, it) => t + it.lineTotalCents, 0);
      const discountCents = groupItems.reduce((t, it) => t + it.discountCents, 0);
      const totalCents = indexes.reduce((t, i) => t + allocatedTotals[i], 0);

      const student = await tx.student.create({
        data: {
          schoolId: item.schoolId,
          studentName: item.parentChild.studentName,
          grade: item.parentChild.grade,
          teacherName: item.parentChild.teacherName,
          classroom: item.parentChild.classroom,
          allergyNotes: item.parentChild.allergyNotes,
          dietaryNotes: item.parentChild.dietaryNotes
        }
      });

      const order = await tx.order.create({
        data: {
          orderNumber: buildOrderNumber(item.deliveryDate.school.timezone),
          restaurantId: batch.restaurantId,
          schoolId: item.schoolId,
          deliveryDateId: item.deliveryDateId,
          studentId: student.id,
          parentUserId: batch.parentUserId,
          parentChildId: item.parentChildId,
          parentName: batch.parentUser.name || batch.parentUser.email,
          parentEmail: batch.parentUser.email,
          subtotalCents,
          discountCents,
          totalCents,
          status: OrderStatus.PAID,
          paidAt,
          items: {
            create: groupItems.map((it) => ({
              menuItemId: it.menuItemId,
              itemNameSnapshot: it.itemNameSnapshot,
              sizeName: it.size,
              basePriceCents: it.basePriceCents,
              additions: it.choice ? [it.choice, ...it.additions] : it.additions,
              removals: it.removals,
              allergyNotes: it.parentChild.allergyNotes,
              dietaryNotes: it.parentChild.dietaryNotes,
              lineTotalCents: it.lineTotalCents
            }))
          },
          payment: {
            create: {
              provider: "stripe-weekly-batch",
              amountCents: totalCents,
              status: PaymentStatus.PAID,
              paidAt
            }
          }
        }
      });
      createdOrderIds.push(order.id);

      // Same redemption-ledger pattern as lib/orders.ts's createPendingOrder:
      // the ledger allows ONE DiscountRedemption per Order, so a grouped order
      // records the summed discount against the first discount used, and every
      // distinct discount's usage counter is still bumped once. Done inside the
      // same transaction so Order.discountCents and the ledger never disagree.
      const discounted = groupItems.filter((it) => it.discountId && it.discountCents > 0);
      if (discounted.length > 0) {
        const first = discounted[0];
        await tx.discountRedemption.create({
          data: {
            discountId: first.discountId!,
            orderId: order.id,
            parentUserId: batch.parentUserId,
            amountCents: discountCents
          }
        });
        for (const id of new Set(discounted.map((it) => it.discountId!))) {
          await tx.discount.update({
            where: { id },
            data: { currentRedemptions: { increment: 1 } }
          });
        }
        if (first.discount) {
          redemptionsToLog.push({
            discountName: first.discount.name,
            amountCents: discountCents,
            orderId: order.id,
            orderNumber: order.orderNumber
          });
        }
      }
    }

    const updatedBatch = await tx.weeklyCheckoutBatch.update({
      where: { id: batch.id },
      data: {
        status: WeeklyCheckoutStatus.PAID,
        paymentIntentId: paymentIntentId ?? batch.paymentIntentId,
        paidAt,
        totalCents: amountTotalCents ?? batch.totalCents
      },
      include: {
        parentUser: true,
        items: {
          include: {
            parentChild: true,
            deliveryDate: { include: { school: true } }
          }
        }
      }
    });

    await tx.weeklyLunchPlan.deleteMany({
      where: { parentUserId: batch.parentUserId }
    });

    return { batch: updatedBatch, createdOrderIds };
  });

  // Best-effort activity-log entries, same as lib/orders.ts — failure here
  // doesn't roll back the already-committed orders/redemptions above.
  for (const redemption of redemptionsToLog) {
    await logActivity({
      restaurantId: result.batch.restaurantId,
      parentUserId: result.batch.parentUserId,
      entityType: "ORDER",
      entityId: redemption.orderId,
      action: "DISCOUNT_APPLIED",
      summary: `${redemption.discountName} applied to order ${redemption.orderNumber} — saved ${formatCurrency(redemption.amountCents)}`,
      metadata: {
        amountCents: redemption.amountCents
      }
    }).catch(() => {});
  }

  return result;
}
