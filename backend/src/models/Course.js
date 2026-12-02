import mongoose from "mongoose";

const planSchema = new mongoose.Schema({
  monthly: { type: Number, min: 0 },
  quarterly: { type: Number, min: 0 },
  halfYearly: { type: Number, min: 0 },
  annual: { type: Number, min: 0 },
}, { _id: false });

const classPricingSchema = new mongoose.Schema({
  Individual: { type: planSchema, default: undefined },
  Group: { type: planSchema, default: undefined },
}, { _id: false });

const pricingSchema = new mongoose.Schema({
  INR: { type: classPricingSchema, default: undefined },
  USD: { type: classPricingSchema, default: undefined },
}, { _id: false });

const courseSchema = new mongoose.Schema({
  name: { type: String, required: true },
  category: { type: String, required: true },
  mainLevel: { type: String, required: true },
  grade: { type: String, required: true },

  // Legacy monthly fees retained while old screens are migrated.
  fee: { type: Number, required: true, min: 0 },
  feeUSD: { type: Number, default: null, min: 0 },

  // 2027 final payable amounts. Term fees are stored, not recalculated.
  pricing: { type: pricingSchema, default: undefined },
  pricingYear: { type: Number, default: 2027 },

  icon: String,
  description: String,
  classMode: {
    type: String,
    enum: ["Individual", "Group"],
    default: "Individual",
    required: true,
  },
  maxStudents: { type: Number, default: 1, min: 1 },
  courseName: String,
  courseLevel: String,
  batch: String,
}, { timestamps: true });

const Course = mongoose.model("Course", courseSchema);
export default Course;
