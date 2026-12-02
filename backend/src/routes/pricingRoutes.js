import express from "express";
import Course from "../models/Course.js";
import protect from "../middleware/authMiddleware.js";
import { getPricingQuote } from "../utils/packagePricing.js";

const router = express.Router();

// Get pricing details for one course
router.get("/courses/:courseId", async (req, res) => {
  try {
    const course = await Course.findById(req.params.courseId);

    if (!course) {
      return res.status(404).json({ message: "Course not found" });
    }

    return res.json({
      success: true,
      course,
    });
  } catch (error) {
    return res.status(400).json({
      success: false,
      message: error.message,
    });
  }
});

router.get("/quote", async (req, res) => {
  try {
    const { courseId, currency, classType, planType } = req.query;
    if (!courseId || !currency || !classType || !planType) {
      return res.status(400).json({ message: "courseId, currency, classType and planType are required" });
    }
    const course = await Course.findById(courseId);
    if (!course) return res.status(404).json({ message: "Course not found" });
    const quote = getPricingQuote(course, { currency, classType, planType });
    return res.json({ success: true, quote });
  } catch (error) {
    return res.status(400).json({ success: false, message: error.message });
  }
});

// Only authenticated admins may edit fees.
router.put("/courses/:courseId", protect, async (req, res) => {
  try {
    if (req.user?.role !== "admin") {
      return res.status(403).json({ message: "Admin access required" });
    }
    const { pricing, pricingYear = 2027 } = req.body;
    if (!pricing || typeof pricing !== "object") {
      return res.status(400).json({ message: "A pricing object is required" });
    }

    const allowedCurrencies = ["INR", "USD"];
    const allowedModes = ["Individual", "Group"];
    const allowedPlans = ["monthly", "quarterly", "halfYearly", "annual"];

    for (const currency of Object.keys(pricing)) {
      if (!allowedCurrencies.includes(currency)) throw new Error(`Invalid currency: ${currency}`);
      for (const mode of Object.keys(pricing[currency] || {})) {
        if (!allowedModes.includes(mode)) throw new Error(`Invalid class type: ${mode}`);
        for (const plan of Object.keys(pricing[currency][mode] || {})) {
          if (!allowedPlans.includes(plan)) throw new Error(`Invalid plan: ${plan}`);
          const amount = Number(pricing[currency][mode][plan]);
          if (!Number.isFinite(amount) || amount <= 0) throw new Error(`Invalid amount for ${currency}/${mode}/${plan}`);
        }
      }
    }

    const course = await Course.findById(req.params.courseId);
    if (!course) return res.status(404).json({ message: "Course not found" });
    course.pricing = pricing;
    course.pricingYear = Number(pricingYear);
    if (pricing.INR?.Individual?.monthly) course.fee = Number(pricing.INR.Individual.monthly);
    if (pricing.USD?.Individual?.monthly) course.feeUSD = Number(pricing.USD.Individual.monthly);
    await course.save();

    return res.json({ success: true, course });
  } catch (error) {
    return res.status(400).json({ success: false, message: error.message });
  }
});

export default router;
