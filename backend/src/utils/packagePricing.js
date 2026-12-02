export const PLAN_CONFIG = {
  monthly: { months: 1, label: "Monthly", discountLabel: "" },
  quarterly: { months: 3, label: "Quarterly", discountLabel: "Approx. 5% saving" },
  halfYearly: { months: 6, label: "Half-Yearly", discountLabel: "Approx. 10% saving" },
  annual: { months: 12, label: "Annual", discountLabel: "Annual plan benefit" },
};

const normalizeClassType = (value) =>
  value === "Group" ? "Group" : value === "Individual" ? "Individual" : null;

export function getPackageAmount(course, currency, classType, planType) {
  const mode = normalizeClassType(classType);
  const plan = PLAN_CONFIG[planType];
  if (!mode || !plan || !["INR", "USD"].includes(currency)) {
    throw new Error("Invalid currency, class type or payment plan");
  }

  const configured = course?.pricing?.[currency]?.[mode]?.[planType];
  if (Number.isFinite(Number(configured)) && Number(configured) > 0) {
    return Number(configured);
  }

  // Compatibility for old records: legacy fee is monthly only.
  // Term plans must never be calculated from a legacy fee because PDF amounts
  // are rounded/fixed amounts and differ between courses, grades and modes.
  if (planType === "monthly" && currency === "INR" && Number(course?.fee) > 0) {
    return Number(course.fee);
  }
  if (planType === "monthly" && currency === "USD" && Number(course?.feeUSD) > 0) {
    return Number(course.feeUSD);
  }

  throw new Error("This package price has not been configured for this course");
}

export function getPricingQuote(course, { currency, classType, planType }) {
  const amount = getPackageAmount(course, currency, classType, planType);
  const months = PLAN_CONFIG[planType].months;
  const monthly = getPackageAmount(course, currency, classType, "monthly");
  const regularAmount = monthly * months;
  return {
    courseId: String(course._id),
    courseName: course.name,
    grade: course.grade,
    currency,
    classType,
    planType,
    durationMonths: months,
    monthlyAmount: monthly,
    regularAmount,
    payableAmount: amount,
    savingsAmount: Math.max(0, regularAmount - amount),
    discountLabel: PLAN_CONFIG[planType].discountLabel,
  };
}
