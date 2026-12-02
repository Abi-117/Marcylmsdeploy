import dotenv from "dotenv";
dotenv.config();

import express from "express";
import Razorpay from "razorpay";
import crypto from "crypto";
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
    const { userId, courseId, classType, planType, currency = "INR" } = req.body;
    if (!userId || !courseId) {
      return res.status(400).json({ success: false, message: "userId and courseId are required" });
    }
    if (currency !== "INR") {
      return res.status(400).json({ success: false, message: "Use the PayPal package flow for USD payments" });
    }

    const [user, course] = await Promise.all([
      User.findById(userId),
      Course.findById(courseId),
    ]);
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
      paymentCountry: "India",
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

    const pending = await Payment.findOne({ orderId: razorpay_order_id });
    if (!pending) return res.status(404).json({ success: false, message: "Pending package order not found" });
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
    const validUntil = addMonths(now, pending.durationMonths || 1);
    pending.paymentId = razorpay_payment_id;
    pending.status = "Paid";
    pending.paidAt = now;
    pending.startDate = now;
    pending.validUntil = validUntil;
    pending.nextDueDate = validUntil;
    await pending.save();

    user.paymentStatus = "Paid";
    user.course = pending.course;
    user.subscription = {
      planType: pending.planType,
      status: "active",
      startDate: now,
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
    const { userId, courseId, classType, planType } = req.body;
    if (!userId || !courseId) {
      return res.status(400).json({ success: false, message: "userId and courseId are required" });
    }
    const [user, course] = await Promise.all([
      User.findById(userId),
      Course.findById(courseId),
    ]);
    if (!user || !course) return res.status(404).json({ success: false, message: "Student or course not found" });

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
      paymentCountry: "International",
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
    const validUntil = addMonths(now, pending.durationMonths || 1);
    pending.status = "Paid";
    pending.paymentId = capture.id;
    pending.paidAt = now;
    pending.startDate = now;
    pending.validUntil = validUntil;
    pending.nextDueDate = validUntil;
    await pending.save();

    user.paymentStatus = "Paid";
    user.course = pending.course;
    user.subscription = {
      planType: pending.planType,
      status: "active",
      startDate: now,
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

        return res.status(404).json({
          success: false,
          message:
            "Payment not found",
        });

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
