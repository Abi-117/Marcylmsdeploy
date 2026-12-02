import mongoose from "mongoose";

const paymentSchema = new mongoose.Schema({
  student: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  course: { type: mongoose.Schema.Types.ObjectId, ref: "Course", required: true },
  level: { type: String, default: "" },
  amount: { type: Number, required: true },
  currency: { type: String, enum: ["INR", "USD"], default: "INR", required: true },
  paymentId: { type: String, default: "" },
  webhookEventIds: { type: [String], default: [] },
  orderId: { type: String, default: "", index: true },
  status: { type: String, enum: ["Pending", "Paid", "Failed"], default: "Pending" },
  paidAt: Date,
  nextDueDate: Date,
  lastReminderSent: Date,
  reminderCount: { type: Number, default: 0 },
  paymentGateway: { type: String, enum: ["razorpay", "paypal"], default: "razorpay" },
  paymentCountry: { type: String, default: "India" },
  classType: { type: String, enum: ["Individual", "Group"], required: true },

  // Subscription / package details
  planType: {
    type: String,
    enum: ["monthly", "quarterly", "halfYearly", "annual"],
    default: "monthly",
  },
  durationMonths: { type: Number, default: 1 },
  startDate: Date,
  validUntil: Date,
  feeSnapshot: {
    monthlyFee: Number,
    regularAmount: Number,
    savingsAmount: Number,
    paidAmount: Number,
    pricingYear: Number,
  },
}, { timestamps: true });

const Payment = mongoose.model("Payment", paymentSchema);
export default Payment;
