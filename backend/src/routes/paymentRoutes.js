import dotenv from "dotenv";
dotenv.config();

import express from "express";
import Razorpay from "razorpay";
import crypto from "crypto";
import jwt from "jsonwebtoken";
import PDFDocument from "pdfkit";
import fs from "fs";
import path from "path";

import User from "../models/User.js";
import Payment from "../models/Payment.js";
import Course from "../models/Course.js";
import paypalClient
from "../config/paypal.js";

import checkoutNodeJssdk
from "@paypal/checkout-server-sdk";

const router = express.Router();

// Provider webhooks are verified independently and do not use student JWT auth.
// express.json verify hook in server.js stores the exact raw request bytes.
const addMonthsForWebhook = (date, months) => {
  const result = new Date(date);
  const day = result.getDate();
  result.setMonth(result.getMonth() + months);
  if (result.getDate() < day) result.setDate(0);
  return result;
};

async function settleWebhookPayment({ orderId, paymentId, gateway, eventId }) {
  if (!orderId || !paymentId) return { ignored: true, reason: "Missing provider order/payment ID" };
  const pending = await Payment.findOne({ orderId, paymentGateway: gateway });
  if (!pending) return { ignored: true, reason: "No matching payment order" };
  if (pending.status === "Paid") return { alreadyPaid: true };
  if (pending.webhookEventIds?.includes(eventId)) return { duplicateEvent: true };

  const user = await User.findById(pending.student);
  if (!user) return { ignored: true, reason: "Student not found" };
  const expectedCurrency = gateway === "razorpay" ? "INR" : "USD";
  if (pending.currency !== expectedCurrency || countryCurrency(user.country) !== expectedCurrency) {
    return { ignored: true, reason: "Country/currency mismatch" };
  }

  // Claim settlement atomically so repeated webhook deliveries cannot extend a subscription twice.
  const claimed = await Payment.findOneAndUpdate(
    { _id: pending._id, status: "Pending" },
    { $set: { status: "Paid", paymentId, paidAt: new Date() }, $addToSet: { webhookEventIds: eventId || `${gateway}:${paymentId}` } },
    { new: true }
  );
  if (!claimed) return { alreadyPaid: true };

  const now = new Date();
  const currentExpiry = user.subscription?.status === "active" && user.subscription?.validUntil && new Date(user.subscription.validUntil) > now
    ? new Date(user.subscription.validUntil) : now;
  const validUntil = addMonthsForWebhook(currentExpiry, claimed.durationMonths || 1);
  const startDate = user.subscription?.status === "active" && user.subscription?.startDate
    ? new Date(user.subscription.startDate) : now;

  claimed.startDate = currentExpiry;
  claimed.validUntil = validUntil;
  claimed.nextDueDate = validUntil;
  await claimed.save();

  user.paymentStatus = "Paid";
  user.course = claimed.course;
  user.subscription = {
    planType: claimed.planType,
    status: "active",
    startDate,
    validUntil,
    currency: claimed.currency,
    amountPaid: claimed.amount,
    lastPayment: claimed._id,
  };
  const course = await Course.findById(claimed.course);
  if (course) {
    if (!user.levelHistory) user.levelHistory = [];
    user.levelHistory.push({ course: course._id, grade: course.grade, paidAt: now });
    if (!user.unlockedLevels) user.unlockedLevels = [];
    if (!user.unlockedLevels.includes(course.grade)) user.unlockedLevels.push(course.grade);
  }
  await user.save();
  return { settled: true, paymentId: claimed._id };
}

router.post("/webhooks/razorpay", async (req, res) => {
  try {
    const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
    const signature = req.headers["x-razorpay-signature"];
    if (!secret || !signature || !req.rawBody) return res.status(400).json({ success: false, message: "Webhook verification is not configured" });
    const expected = crypto.createHmac("sha256", secret).update(req.rawBody).digest("hex");
    const a = Buffer.from(expected);
    const b = Buffer.from(String(signature));
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return res.status(401).json({ success: false, message: "Invalid Razorpay webhook signature" });

    const event = req.body?.event;
    if (!["payment.captured", "order.paid"].includes(event)) return res.json({ received: true, ignored: true });
    const entity = event === "payment.captured" ? req.body?.payload?.payment?.entity : req.body?.payload?.payment?.entity;
    const orderId = entity?.order_id;
    const paymentId = entity?.id;
    const result = await settleWebhookPayment({ orderId, paymentId, gateway: "razorpay", eventId: req.body?.id || `${event}:${paymentId}` });
    return res.json({ received: true, ...result });
  } catch (error) {
    console.error("RAZORPAY WEBHOOK ERROR:", error);
    return res.status(500).json({ success: false, message: "Webhook processing failed" });
  }
});

router.post("/webhooks/paypal", async (req, res) => {
  try {
    const webhookId = process.env.PAYPAL_WEBHOOK_ID;
    if (!webhookId) return res.status(400).json({ success: false, message: "PayPal webhook is not configured" });
    const headers = req.headers;
    const apiBase = process.env.PAYPAL_MODE === "live"
      ? "https://api-m.paypal.com"
      : "https://api-m.sandbox.paypal.com";
    const credentials = Buffer.from(`${process.env.PAYPAL_CLIENT_ID}:${process.env.PAYPAL_CLIENT_SECRET}`).toString("base64");
    const tokenResponse = await fetch(`${apiBase}/v1/oauth2/token`, {
      method: "POST",
      headers: { Authorization: `Basic ${credentials}`, "Content-Type": "application/x-www-form-urlencoded" },
      body: "grant_type=client_credentials",
    });
    if (!tokenResponse.ok) throw new Error("Could not authenticate with PayPal for webhook verification");
    const tokenData = await tokenResponse.json();
    const verificationResponse = await fetch(`${apiBase}/v1/notifications/verify-webhook-signature`, {
      method: "POST",
      headers: { Authorization: `Bearer ${tokenData.access_token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        auth_algo: headers["paypal-auth-algo"],
        cert_url: headers["paypal-cert-url"],
        transmission_id: headers["paypal-transmission-id"],
        transmission_sig: headers["paypal-transmission-sig"],
        transmission_time: headers["paypal-transmission-time"],
        webhook_id: webhookId,
        webhook_event: req.body,
      }),
    });
    if (!verificationResponse.ok) throw new Error("PayPal webhook signature verification request failed");
    const verification = await verificationResponse.json();
    if (verification.verification_status !== "SUCCESS") return res.status(401).json({ success: false, message: "Invalid PayPal webhook signature" });

    const event = req.body?.event_type;
    if (event !== "PAYMENT.CAPTURE.COMPLETED") return res.json({ received: true, ignored: true });
    const resource = req.body?.resource || {};
    const orderId = resource.supplementary_data?.related_ids?.order_id;
    const paymentId = resource.id;
    const result = await settleWebhookPayment({ orderId, paymentId, gateway: "paypal", eventId: req.body?.id || `paypal:${paymentId}` });
    return res.json({ received: true, ...result });
  } catch (error) {
    console.error("PAYPAL WEBHOOK ERROR:", error);
    return res.status(500).json({ success: false, message: "Webhook processing failed" });
  }
});

// Every payment endpoint requires a valid logged-in session.
router.use((req, res, next) => {
  try {
    const header = req.headers.authorization || "";
    const token = header.startsWith("Bearer ") ? header.slice(7) : header;
    if (!token) return res.status(401).json({ success: false, message: "Authentication required" });
    req.user = jwt.verify(token, process.env.JWT_SECRET);
    if (!req.user?.id) return res.status(401).json({ success: false, message: "Invalid session" });
    next();
  } catch {
    return res.status(401).json({ success: false, message: "Invalid or expired session" });
  }
});

const isAdmin = (req) => req.user?.role === "admin";
const sameId = (a, b) => String(a || "") === String(b || "");
const countryCurrency = (country) => country === "IN" ? "INR" : country === "OTHER" ? "USD" : null;

// Old client-trusted amount endpoints are intentionally disabled.
// Use the package endpoints below, which calculate fees from Course pricing on the server.
router.post("/create-order", (req, res) => res.status(410).json({ success: false, message: "Legacy payment endpoint disabled. Use /create-package-order." }));
router.post("/verify", (req, res) => res.status(410).json({ success: false, message: "Legacy payment endpoint disabled. Use /verify-package." }));
router.post("/paypal/create-order", (req, res) => res.status(410).json({ success: false, message: "Legacy payment endpoint disabled. Use /paypal/create-package-order." }));
router.post("/paypal/capture-order", (req, res) => res.status(410).json({ success: false, message: "Legacy payment endpoint disabled. Use /paypal/capture-package-order." }));

// ========================================
// RAZORPAY
// ========================================

const razorpay = new Razorpay({
  key_id: process.env.RAZORPAY_KEY,
  key_secret: process.env.RAZORPAY_SECRET,
});

console.log("🔥 Payment Routes Loaded");

// ========================================
// CREATE ORDER
// ========================================

router.post("/create-order", async (req, res) => {
  try {
    const { amount } = req.body;

    if (!amount || Number(amount) <= 0) {
      return res.status(400).json({
        success: false,
        message: "Invalid amount",
      });
    }

    const order = await razorpay.orders.create({
      amount: Math.round(Number(amount) * 100),
      currency: "INR",
      receipt: "rcpt_" + Date.now(),
    });

    return res.json({
      success: true,
      order,
    });

  } catch (err) {

    console.log("CREATE ORDER ERROR:", err);

    return res.status(500).json({
      success: false,
      message: "Order creation failed",
    });

  }
});

// ========================================
// VERIFY PAYMENT
// ========================================

router.post("/verify", async (req, res) => {

  try {

    const {
  razorpay_order_id,
  razorpay_payment_id,
  razorpay_signature,
  userId,
  courseId,
  amount,
  classType,
} = req.body;
    // ====================================
    // VALIDATION
    // ====================================

    if (
      !razorpay_order_id ||
      !razorpay_payment_id ||
      !razorpay_signature ||
      !userId ||
      !courseId
    ) {
      return res.status(400).json({
        success: false,
        message: "Missing required fields",
      });
    }

    // ====================================
    // VERIFY SIGNATURE
    // ====================================

    const body =
      razorpay_order_id +
      "|" +
      razorpay_payment_id;

    const expectedSignature = crypto
      .createHmac(
        "sha256",
        process.env.RAZORPAY_SECRET
      )
      .update(body.toString())
      .digest("hex");

    if (
      expectedSignature !==
      razorpay_signature
    ) {

      return res.status(400).json({
        success: false,
        message: "Invalid signature",
      });

    }

    // ====================================
    // FIND USER
    // ====================================

    const user =
      await User.findById(userId);

    if (!user) {

      return res.status(404).json({
        success: false,
        message: "User not found",
      });

    }

    // ====================================
    // FIND COURSE
    // ====================================

    const course =
      await Course.findById(courseId);

    if (!course) {

      return res.status(404).json({
        success: false,
        message: "Course not found",
      });

    }

    // ====================================
    // CHECK DUPLICATE PAYMENT
    // ====================================

    const existingPayment =
  await Payment.findOne({
    student: userId,
  course: courseId,
  });

if (existingPayment) {

  return res.json({
    success: true,
    alreadyPaid: true,
    message: "Payment already processed",
    payment: existingPayment,
  });

}
    // ====================================
    // CREATE PAYMENT
    // ====================================
const payment = await Payment.create({
  student: userId,
  course: courseId,
  level: course.mainLevel,
  amount: Number(amount),

  paymentId: razorpay_payment_id,
  orderId: razorpay_order_id,

  status: "Paid",
  paidAt: new Date(),

  paymentGateway: "razorpay",
  currency: "INR",
  classType: req.body.classType || "Individual",
});

    // ====================================
    // UPDATE USER
    // ====================================

    user.paymentStatus = "Paid";

    // CURRENT ACTIVE GRADE
   // ACTIVE COURSE (current)
user.course = course._id;

// STORE HISTORY (IMPORTANT FIX)
if (!user.levelHistory) {
  user.levelHistory = [];
}

user.levelHistory.push({
  course: course._id,
  grade: course.grade,
  paidAt: new Date(),
});

    // STORE PAID COURSES
    if (!user.unlockedLevels) {
      user.unlockedLevels = [];
    }

    // grade unlock
    if (
      !user.unlockedLevels.includes(
        course.grade
      )
    ) {

      user.unlockedLevels.push(
        course.grade
      );

    }

    await user.save();

    // ====================================
    // RESPONSE
    // ====================================

    return res.json({
      success: true,
      message:
        "Payment verified successfully",
      payment,
    });

  } catch (err) {

    console.log(
      "VERIFY PAYMENT ERROR:",
      err
    );

    return res.status(500).json({
      success: false,
      message: "Verification failed",
      error: err.message,
    });

  }

});


// ========================================
// NEW 2027 PACKAGE PAYMENT FLOW
// Amount is resolved from MongoDB; never trust a client amount.
// ========================================

import { getPricingQuote } from "../utils/packagePricing.js";

const addMonths = (date, months) => {
  const result = new Date(date);
  const day = result.getDate();
  result.setMonth(result.getMonth() + months);
  // Avoid month overflow (e.g. Jan 31 + 1 month).
  if (result.getDate() < day) result.setDate(0);
  return result;
};

router.post("/create-package-order", async (req, res) => {
  try {
    const { courseId, classType, planType } = req.body;
    if (!courseId) return res.status(400).json({ success: false, message: "courseId is required" });
    const user = await User.findById(req.user.id);
    const course = await Course.findById(courseId);
    const currency = countryCurrency(user?.country);
    if (!currency) return res.status(400).json({ success: false, message: "Please complete your country selection before payment" });
    if (currency !== "INR") return res.status(403).json({ success: false, message: "PayPal is required for students registered outside India" });
    if (!user || !course) {
      return res.status(404).json({ success: false, message: "Student or course not found" });
    }

    const quote = getPricingQuote(course, { currency, classType, planType });
    const order = await razorpay.orders.create({
      amount: Math.round(quote.payableAmount * 100),
      currency: "INR",
      receipt: `pkg_${Date.now()}`,
      notes: {
        userId: String(user._id),
        courseId: String(course._id),
        classType,
        planType,
      },
    });

    await Payment.create({
      student: user._id,
      course: course._id,
      level: course.mainLevel,
      amount: quote.payableAmount,
      currency: "INR",
      orderId: order.id,
      status: "Pending",
      paymentGateway: "razorpay",
      paymentCountry: user.country,
      classType,
      planType,
      durationMonths: quote.durationMonths,
      feeSnapshot: {
        monthlyFee: quote.monthlyAmount,
        regularAmount: quote.regularAmount,
        savingsAmount: quote.savingsAmount,
        paidAmount: quote.payableAmount,
        pricingYear: course.pricingYear || 2027,
      },
    });

    return res.json({
      success: true,
      order,
      quote,
      razorpayKey: process.env.RAZORPAY_KEY,
    });
  } catch (error) {
    console.error("CREATE PACKAGE ORDER ERROR:", error);
    return res.status(400).json({ success: false, message: error.message || "Could not create package order" });
  }
});

router.post("/verify-package", async (req, res) => {
  try {
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body;
    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
      return res.status(400).json({ success: false, message: "Missing Razorpay verification fields" });
    }

    const pending = await Payment.findOne({ orderId: razorpay_order_id, paymentGateway: "razorpay" });
    if (!pending) return res.status(404).json({ success: false, message: "Pending package order not found" });
    if (!sameId(pending.student, req.user.id) && !isAdmin(req)) return res.status(403).json({ success: false, message: "You cannot verify another student's payment" });
    const owner = await User.findById(pending.student);
    if (!owner || countryCurrency(owner.country) !== "INR" || pending.currency !== "INR") return res.status(403).json({ success: false, message: "Razorpay is only available for India registrations" });
    if (pending.status === "Paid") {
      return res.json({ success: true, alreadyPaid: true, payment: pending });
    }

    const expectedSignature = crypto
      .createHmac("sha256", process.env.RAZORPAY_SECRET)
      .update(`${razorpay_order_id}|${razorpay_payment_id}`)
      .digest("hex");

    const signatureBuffer = Buffer.from(expectedSignature);
    const receivedBuffer = Buffer.from(razorpay_signature);
    if (
      signatureBuffer.length !== receivedBuffer.length ||
      !crypto.timingSafeEqual(signatureBuffer, receivedBuffer)
    ) {
      return res.status(400).json({ success: false, message: "Invalid payment signature" });
    }

    const order = await razorpay.orders.fetch(razorpay_order_id);
    if (
      order.status !== "paid" ||
      order.currency !== pending.currency ||
      Number(order.amount) !== Math.round(Number(pending.amount) * 100)
    ) {
      return res.status(400).json({ success: false, message: "Razorpay order amount/status validation failed" });
    }

    const payment = await razorpay.payments.fetch(razorpay_payment_id);
    if (
      payment.order_id !== razorpay_order_id ||
      payment.status !== "captured" ||
      payment.currency !== pending.currency ||
      Number(payment.amount) !== Math.round(Number(pending.amount) * 100)
    ) {
      return res.status(400).json({ success: false, message: "Captured payment validation failed" });
    }

    const user = await User.findById(pending.student);
    if (!user) return res.status(404).json({ success: false, message: "Student not found" });

    const now = new Date();
    const currentExpiry = user.subscription?.status === "active" && user.subscription?.validUntil && new Date(user.subscription.validUntil) > now
      ? new Date(user.subscription.validUntil) : now;
    const validUntil = addMonths(currentExpiry, pending.durationMonths || 1);
    const subscriptionStart = user.subscription?.status === "active" && user.subscription?.startDate
      ? new Date(user.subscription.startDate) : now;
    pending.paymentId = razorpay_payment_id;
    pending.status = "Paid";
    pending.paidAt = now;
    pending.startDate = currentExpiry;
    pending.validUntil = validUntil;
    pending.nextDueDate = validUntil;
    await pending.save();

    user.paymentStatus = "Paid";
    user.course = pending.course;
    user.subscription = {
      planType: pending.planType,
      status: "active",
      startDate: subscriptionStart,
      validUntil,
      currency: pending.currency,
      amountPaid: pending.amount,
      lastPayment: pending._id,
    };

    if (!user.levelHistory) user.levelHistory = [];
    const paidCourse = await Course.findById(pending.course);
    if (paidCourse) {
      user.levelHistory.push({ course: paidCourse._id, grade: paidCourse.grade, paidAt: now });
      if (!user.unlockedLevels) user.unlockedLevels = [];
      if (!user.unlockedLevels.includes(paidCourse.grade)) user.unlockedLevels.push(paidCourse.grade);
    }
    await user.save();

    return res.json({ success: true, message: "Package payment verified", payment: pending, subscription: user.subscription });
  } catch (error) {
    console.error("VERIFY PACKAGE PAYMENT ERROR:", error);
    return res.status(500).json({ success: false, message: "Package verification failed" });
  }
});


router.post("/paypal/create-package-order", async (req, res) => {
  try {
    const { courseId, classType, planType } = req.body;
    if (!courseId) return res.status(400).json({ success: false, message: "courseId is required" });
    const user = await User.findById(req.user.id);
    const course = await Course.findById(courseId);
    if (!user || !course) return res.status(404).json({ success: false, message: "Student or course not found" });
    if (countryCurrency(user.country) !== "USD") return res.status(403).json({ success: false, message: "PayPal is only available for students registered outside India" });

    const quote = getPricingQuote(course, { currency: "USD", classType, planType });
    const request = new checkoutNodeJssdk.orders.OrdersCreateRequest();
    request.prefer("return=representation");
    request.requestBody({
      intent: "CAPTURE",
      purchase_units: [{
        custom_id: [String(user._id), String(course._id), classType, planType].join("|"),
        description: `${course.name} - ${course.grade} - ${planType}`,
        amount: { currency_code: "USD", value: Number(quote.payableAmount).toFixed(2) },
      }],
      application_context: {
        return_url: process.env.PAYPAL_RETURN_URL,
        cancel_url: process.env.PAYPAL_CANCEL_URL,
        user_action: "PAY_NOW",
      },
    });
    const order = await paypalClient.execute(request);
    const approvalUrl = order.result.links?.find((link) => link.rel === "approve")?.href;
    if (!approvalUrl) return res.status(500).json({ success: false, message: "PayPal approval URL not received" });

    await Payment.create({
      student: user._id,
      course: course._id,
      level: course.mainLevel,
      amount: quote.payableAmount,
      currency: "USD",
      orderId: order.result.id,
      status: "Pending",
      paymentGateway: "paypal",
      paymentCountry: user.country,
      classType,
      planType,
      durationMonths: quote.durationMonths,
      feeSnapshot: {
        monthlyFee: quote.monthlyAmount,
        regularAmount: quote.regularAmount,
        savingsAmount: quote.savingsAmount,
        paidAmount: quote.payableAmount,
        pricingYear: course.pricingYear || 2027,
      },
    });
    return res.json({ success: true, orderId: order.result.id, approvalUrl, quote });
  } catch (error) {
    console.error("PAYPAL PACKAGE ORDER ERROR:", error);
    return res.status(400).json({ success: false, message: error.message || "PayPal package order failed" });
  }
});

router.post("/paypal/capture-package-order", async (req, res) => {
  try {
    const { orderId } = req.body;
    if (!orderId) return res.status(400).json({ success: false, message: "PayPal order ID is required" });

    const pending = await Payment.findOne({ orderId, paymentGateway: "paypal" });
    if (!pending) return res.status(404).json({ success: false, message: "Pending package order not found" });
    if (!sameId(pending.student, req.user.id) && !isAdmin(req)) return res.status(403).json({ success: false, message: "You cannot capture another student's payment" });
    const owner = await User.findById(pending.student);
    if (!owner || countryCurrency(owner.country) !== "USD" || pending.currency !== "USD") return res.status(403).json({ success: false, message: "PayPal is only available for non-India registrations" });
    if (pending.status === "Paid") return res.json({ success: true, alreadyPaid: true, payment: pending });

    const getRequest = new checkoutNodeJSSdk.orders.OrdersGetRequest(orderId);
    const orderResponse = await paypalClient.execute(getRequest);
    if (orderResponse.result.status !== "APPROVED") {
      return res.status(400).json({ success: false, message: "PayPal order is not approved" });
    }
    const purchaseUnit = orderResponse.result.purchase_units?.[0];
    const expectedCustomId = [
      String(pending.student), String(pending.course), pending.classType, pending.planType,
    ].join("|");
    if (
      purchaseUnit?.custom_id !== expectedCustomId ||
      purchaseUnit?.amount?.currency_code !== "USD" ||
      Number(purchaseUnit?.amount?.value) !== Number(pending.amount)
    ) {
      return res.status(400).json({ success: false, message: "PayPal order details do not match the pending package" });
    }

    const captureRequest = new checkoutNodeJSSdk.orders.OrdersCaptureRequest(orderId);
    captureRequest.requestBody({});
    const captureResponse = await paypalClient.execute(captureRequest);
    const capture = captureResponse.result.purchase_units?.[0]?.payments?.captures?.[0];
    if (
      captureResponse.result.status !== "COMPLETED" ||
      capture?.status !== "COMPLETED" ||
      capture.amount?.currency_code !== "USD" ||
      Number(capture.amount?.value) !== Number(pending.amount)
    ) {
      return res.status(400).json({ success: false, message: "PayPal capture validation failed" });
    }

    const user = await User.findById(pending.student);
    if (!user) return res.status(404).json({ success: false, message: "Student not found" });
    const now = new Date();
    const currentExpiry = user.subscription?.status === "active" && user.subscription?.validUntil && new Date(user.subscription.validUntil) > now
      ? new Date(user.subscription.validUntil) : now;
    const validUntil = addMonths(currentExpiry, pending.durationMonths || 1);
    const subscriptionStart = user.subscription?.status === "active" && user.subscription?.startDate
      ? new Date(user.subscription.startDate) : now;
    pending.status = "Paid";
    pending.paymentId = capture.id;
    pending.paidAt = now;
    pending.startDate = currentExpiry;
    pending.validUntil = validUntil;
    pending.nextDueDate = validUntil;
    await pending.save();

    user.paymentStatus = "Paid";
    user.course = pending.course;
    user.subscription = {
      planType: pending.planType,
      status: "active",
      startDate: subscriptionStart,
      validUntil,
      currency: "USD",
      amountPaid: pending.amount,
      lastPayment: pending._id,
    };
    if (!user.levelHistory) user.levelHistory = [];
    const course = await Course.findById(pending.course);
    if (course) {
      user.levelHistory.push({ course: course._id, grade: course.grade, paidAt: now });
      if (!user.unlockedLevels) user.unlockedLevels = [];
      if (!user.unlockedLevels.includes(course.grade)) user.unlockedLevels.push(course.grade);
    }
    await user.save();
    return res.json({ success: true, payment: pending, subscription: user.subscription });
  } catch (error) {
    console.error("PAYPAL PACKAGE CAPTURE ERROR:", error);
    return res.status(500).json({ success: false, message: "PayPal package capture failed" });
  }
});

// ========================================
// ADMIN - ALL PAYMENTS
// ========================================

router.get("/", async (req, res) => {
  if (!isAdmin(req)) return res.status(403).json({ success: false, message: "Admin access required" });
  try {

    const payments =
      await Payment.find()

        .populate(
          "student",
          "name email"
        )

        .populate(
          "course",
          "name grade mainLevel fee"
        )

        .sort({
          createdAt: -1,
        });

    return res.json(payments);

  } catch (err) {

    console.log(
      "GET PAYMENTS ERROR:",
      err
    );

    return res.status(500).json({
      success: false,
      message:
        "Failed to fetch payments",
    });

  }

});

// ========================================
// SINGLE STUDENT PAYMENTS
// ========================================

router.get(
  "/student/:userId",
  async (req, res) => {
    if (!sameId(req.params.userId, req.user.id) && !isAdmin(req)) return res.status(403).json({ success: false, message: "Access denied" });
    try {

      const payments =
        await Payment.find({
          student:
            req.params.userId,
        })

          .populate(
            "course",
            "name grade mainLevel fee"
          )

          .sort({
            createdAt: -1,
          });

      return res.json(payments);

    } catch (err) {

      console.log(
        "STUDENT PAYMENT ERROR:",
        err
      );

      return res.status(500).json({
        success: false,
        message:
          "Failed to fetch student payments",
      });

    }

  }
);

// ========================================
// PAYMENT HISTORY
// ========================================

router.get(
  "/history/:userId",
  async (req, res) => {
    if (!sameId(req.params.userId, req.user.id) && !isAdmin(req)) return res.status(403).json({ success: false, message: "Access denied" });
    try {

      const payments =
        await Payment.find({
          student:
            req.params.userId,
        })

          .populate(
            "course",
            "name grade mainLevel fee"
          )

          .sort({
            createdAt: -1,
          });

      return res.json(payments);

    } catch (err) {

      console.log(
        "PAYMENT HISTORY ERROR:",
        err
      );

      return res.status(500).json({
        success: false,
        message:
          "Failed to fetch history",
      });

    }

  }
);

// ========================================
// INVOICE PDF
// ========================================

router.get(
  "/invoice/:paymentId",
  async (req, res) => {

    try {

      // ====================================
      // FIND PAYMENT
      // ====================================

      const payment =
        await Payment.findById(
          req.params.paymentId
        )

          .populate(
            "student",
            "name email"
          )

          .populate(
            "course",
            "name grade mainLevel"
          );

      if (!payment) {
        return res.status(404).json({ success: false, message: "Payment not found" });
      }
      if (payment.status !== "Paid") {
        return res.status(409).json({ success: false, message: "Invoice is available only after payment is confirmed" });
      }
      if (!sameId(payment.student?._id || payment.student, req.user.id) && !isAdmin(req)) {
        return res.status(403).json({ success: false, message: "You cannot access another student's invoice" });
      }

      // ====================================
      // PDF START
      // ====================================

      const doc =
        new PDFDocument({
          margin: 50,
        });

      res.setHeader(
        "Content-Type",
        "application/pdf"
      );

      res.setHeader(
        "Content-Disposition",
        `attachment; filename=invoice-${payment._id}.pdf`
      );

      doc.pipe(res);

      // ====================================
      // LOGO
      // ====================================

      const logoPath = path.join(
        process.cwd(),
        "assets",
        "logo.png"
      );

      if (
        fs.existsSync(logoPath)
      ) {

        doc.image(
          logoPath,
          50,
          30,
          {
            width: 80,
          }
        );

      }

      // ====================================
      // HEADER
      // ====================================

      doc
        .fontSize(22)
        .font(
          "Helvetica-Bold"
        )
        .text(
          "Marcys Academy of Music & Speech",
          150,
          40
        );

      doc
        .fontSize(11)
        .font("Helvetica")
        .text(
          "Official Payment Invoice",
          150,
          72
        );

      doc
        .moveTo(50, 110)
        .lineTo(550, 110)
        .stroke();

      // ====================================
      // INVOICE DETAILS
      // ====================================

      doc
        .fontSize(13)
        .font(
          "Helvetica-Bold"
        )
        .text(
          "Invoice Details",
          50,
          140
        );

      doc
        .font("Helvetica")
        .fontSize(11)

        .text(
          `Invoice ID: INV-${payment._id
            .toString()
            .slice(-6)}`,
          50,
          170
        )

        .text(
          `Payment ID: ${payment.paymentId || "-"}`,
          50,
          190
        )

        .text(
          `Order ID: ${payment.orderId || "-"}`,
          50,
          210
        )

        .text(
          `Date: ${new Date(
            payment.createdAt
          ).toLocaleString()}`,
          50,
          230
        );

      // ====================================
      // CUSTOMER DETAILS
      // ====================================

      doc
        .font(
          "Helvetica-Bold"
        )
        .fontSize(13)
        .text(
          "Customer Details",
          320,
          140
        );

      doc
        .font("Helvetica")
        .fontSize(11)

        .text(
          `Name: ${payment.student?.name || "-"}`,
          320,
          170
        )

        .text(
          `Email: ${payment.student?.email || "-"}`,
          320,
          190
        );

      // ====================================
      // TABLE HEADER
      // ====================================

      doc
        .font(
          "Helvetica-Bold"
        )
        .fontSize(12)

        .text(
          "Course",
          50,
          300
        )

        .text(
          "Grade",
          220,
          300
        )

        .text(
          "Amount",
          340,
          300
        )

        .text(
          "Status",
          450,
          300
        );

      doc
        .moveTo(50, 320)
        .lineTo(550, 320)
        .stroke();

      // ====================================
      // TABLE DATA
      // ====================================

      doc
        .font("Helvetica")
        .fontSize(11)

        .text(
          payment.course?.name || "-",
          50,
          340
        )

        .text(
          payment.course?.grade || "-",
          220,
          340
        )

        .text(
          `${payment.currency === "USD" ? "$" : "₹"}${Number(payment.amount).toFixed(2)}`,
          340,
          340
        )

        .text(
          payment.status,
          450,
          340
        );

      // ====================================
      // FOOTER
      // ====================================

      doc
        .fontSize(10)
        .font("Helvetica")

        .text(
          "Thank you for learning with Marcys Academy",
          50,
          720,
          {
            align: "center",
          }
        );

      doc.end();

    } catch (err) {

      console.log(
        "INVOICE ERROR:",
        err
      );

      return res.status(500).json({
        success: false,
        message:
          "Invoice generation failed",
      });

    }

  }
);


router.post("/paypal/create-order", async (req, res) => {
  try {
    const { userId, courseId, classType, country } = req.body;

    if (!userId || !courseId) {
      return res.status(400).json({
        success: false,
        message: "User ID and Course ID are required",
      });
    }

    const user = await User.findById(userId);
    const course = await Course.findById(courseId);

    if (!user || !course) {
      return res.status(404).json({
        success: false,
        message: "User or Course not found",
      });
    }

    // Use the configured INR to USD exchange rate
    const rate = Number(process.env.INR_TO_USD_RATE);

    if (!Number.isFinite(rate) || rate <= 0) {
      return res.status(500).json({
        success: false,
        message: "Invalid INR_TO_USD_RATE configuration",
      });
    }

    if (!Number.isFinite(Number(course.fee)) || Number(course.fee) <= 0) {
      return res.status(400).json({
        success: false,
        message: "Invalid course fee",
      });
    }

    const usdAmount = (
      Math.round(Number(course.fee) * rate * 100) / 100
    ).toFixed(2);

    const selectedClassType =
      classType || user.classType || course.classMode || "Individual";

    if (!["Individual", "Group"].includes(selectedClassType)) {
      return res.status(400).json({
        success: false,
        message: "Invalid class type",
      });
    }

    // Store trusted payment details in PayPal order metadata
    const customId = [
      String(user._id),
      String(course._id),
      selectedClassType,
    ].join("|");

    const request =
      new checkoutNodeJssdk.orders.OrdersCreateRequest();

    request.prefer("return=representation");

    request.requestBody({
      intent: "CAPTURE",

      purchase_units: [
        {
          custom_id: customId,
          description: course.name,

          amount: {
            currency_code: "USD",
            value: usdAmount,
          },
        },
      ],

      application_context: {
        return_url: process.env.PAYPAL_RETURN_URL,
        cancel_url: process.env.PAYPAL_CANCEL_URL,
        user_action: "PAY_NOW",
      },
    });

    const order = await paypalClient.execute(request);

    const approvalUrl = order.result.links?.find(
      (link) => link.rel === "approve"
    )?.href;

    if (!approvalUrl) {
      return res.status(500).json({
        success: false,
        message: "PayPal approval URL not received",
      });
    }

    return res.json({
      success: true,
      orderId: order.result.id,
      approvalUrl,
      currency: "USD",
      amount: usdAmount,
    });

  } catch (err) {
    console.error("PAYPAL CREATE ORDER ERROR:", err);

    return res.status(500).json({
      success: false,
      message: "PayPal order creation failed",
    });
  }
});


router.post("/paypal/capture-order", async (req, res) => {
  try {
    const { orderId, country } = req.body;

    if (!orderId) {
      return res.status(400).json({
        success: false,
        message: "PayPal order ID is required",
      });
    }

    // Idempotency: do not capture or save the same order twice
    const existingOrderPayment = await Payment.findOne({ orderId });

    if (existingOrderPayment) {
      return res.json({
        success: true,
        alreadyCaptured: true,
        payment: existingOrderPayment,
      });
    }

    // Get the approved PayPal order before capturing
    const getRequest =
      new checkoutNodeJssdk.orders.OrdersGetRequest(orderId);

    const orderResponse = await paypalClient.execute(getRequest);
    const paypalOrder = orderResponse.result;

    if (paypalOrder.status !== "APPROVED") {
      return res.status(400).json({
        success: false,
        message: "PayPal order has not been approved",
      });
    }

    const purchaseUnit = paypalOrder.purchase_units?.[0];
    const customId = purchaseUnit?.custom_id;

    if (!customId) {
      return res.status(400).json({
        success: false,
        message: "Payment metadata is missing",
      });
    }

    const [userId, courseId, classType] = customId.split("|");

    if (
      !userId ||
      !courseId ||
      !["Individual", "Group"].includes(classType)
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid payment metadata",
      });
    }

    const user = await User.findById(userId);
    const course = await Course.findById(courseId);

    if (!user || !course) {
      return res.status(404).json({
        success: false,
        message: "User or Course not found",
      });
    }

    // Check the expected amount again on the server
    const rate = Number(process.env.INR_TO_USD_RATE);

    if (!Number.isFinite(rate) || rate <= 0) {
      return res.status(500).json({
        success: false,
        message: "Invalid INR_TO_USD_RATE configuration",
      });
    }

    const expectedAmount = (
      Math.round(Number(course.fee) * rate * 100) / 100
    ).toFixed(2);

    const orderedAmount = purchaseUnit.amount;

    if (
      orderedAmount?.currency_code !== "USD" ||
      Number(orderedAmount?.value) !== Number(expectedAmount)
    ) {
      return res.status(400).json({
        success: false,
        message: "PayPal order amount validation failed",
      });
    }

    // Capture payment
    const captureRequest =
      new checkoutNodeJssdk.orders.OrdersCaptureRequest(orderId);

    captureRequest.requestBody({});

    const captureResponse =
      await paypalClient.execute(captureRequest);

    const captureResult = captureResponse.result;

    const capturedPayment =
      captureResult.purchase_units?.[0]?.payments?.captures?.[0];

    if (
      captureResult.status !== "COMPLETED" ||
      capturedPayment?.status !== "COMPLETED"
    ) {
      return res.status(400).json({
        success: false,
        message: "PayPal payment was not completed",
      });
    }

    const capturedAmount = capturedPayment.amount;

    if (
      capturedAmount?.currency_code !== "USD" ||
      Number(capturedAmount?.value) !== Number(expectedAmount)
    ) {
      return res.status(400).json({
        success: false,
        message: "Captured payment amount does not match",
      });
    }

    // Prevent duplicate paid course records
    const existingPayment = await Payment.findOne({
      student: userId,
      course: courseId,
      status: "Paid",
    });

    if (existingPayment) {
      return res.json({
        success: true,
        alreadyPaid: true,
        payment: existingPayment,
      });
    }

    const payment = await Payment.create({
      student: userId,
      course: courseId,
      level: course.mainLevel,
      amount: Number(capturedAmount.value),
      currency: "USD",
      status: "Paid",
      paymentId: capturedPayment.id,
      orderId,
      paymentGateway: "paypal",
      paymentCountry: country || "International",
      classType,
      paidAt: new Date(),
    });

    // Update student access, same as Razorpay flow
    user.paymentStatus = "Paid";
    user.course = course._id;

    if (!user.levelHistory) {
      user.levelHistory = [];
    }

    user.levelHistory.push({
      course: course._id,
      grade: course.grade,
      paidAt: new Date(),
    });

    if (!user.unlockedLevels) {
      user.unlockedLevels = [];
    }

    if (!user.unlockedLevels.includes(course.grade)) {
      user.unlockedLevels.push(course.grade);
    }

    await user.save();

    return res.json({
      success: true,
      message: "PayPal payment captured successfully",
      payment,
    });

  } catch (err) {
    console.error("PAYPAL CAPTURE ERROR:", err);

    return res.status(500).json({
      success: false,
      message: "PayPal payment capture failed",
    });
  }
});


export default router;
