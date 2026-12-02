import dotenv from "dotenv";
import mongoose from "mongoose";
import Course from "../src/models/Course.js";
import { FEE_SCHEDULE_2027 } from "../src/data/feeSchedule2027.js";

dotenv.config();

const normalizeGrade = (grade = "") => {
  const value = String(grade).trim().toLowerCase();
  if (["initial", "beginner", "debut", "beginner / debut"].includes(value)) {
    return "Beginner / Debut";
  }
  const match = value.match(/grade\s*(\d+)/);
  return match ? `Grade ${match[1]}` : grade;
};

const getCourseType = (course) => {
  const text = `${course.category || ""} ${course.name || ""} ${course.courseName || ""}`.toLowerCase();
  if (text.includes("eloquence") || text.includes("speech") || text.includes("communication")) {
    return "Eloquence";
  }
  if (text.includes("western") || text.includes("music")) {
    return "Western Music";
  }
  return null;
};

const toPricingObject = (course) => {
  const type = getCourseType(course);
  const grade = normalizeGrade(course.grade);
  if (!type || !FEE_SCHEDULE_2027[type]) return null;

  const result = {};
  for (const currency of ["INR", "USD"]) {
    const byCurrency = FEE_SCHEDULE_2027[type][currency];
    if (!byCurrency) continue;
    result[currency] = {};
    for (const classType of ["Individual", "Group"]) {
      const plans = byCurrency[classType]?.[grade];
      if (plans) result[currency][classType] = plans;
    }
  }
  return Object.keys(result).length ? result : null;
};

try {
  if (!process.env.MONGO_URI) throw new Error("MONGO_URI is missing in backend/.env");
  await mongoose.connect(process.env.MONGO_URI);

  const courses = await Course.find({});
  let updated = 0;
  const skipped = [];

  for (const course of courses) {
    const pricing = toPricingObject(course);
    if (!pricing || !pricing.INR?.Individual) {
      skipped.push({
        id: String(course._id),
        name: course.name,
        category: course.category,
        grade: course.grade,
      });
      continue;
    }
    course.pricing = pricing;
    // Keep old monthly field for backward compatibility with existing screens.
    course.fee = pricing.INR.Individual.monthly;
    if (pricing.USD?.Individual?.monthly) {
      course.feeUSD = pricing.USD.Individual.monthly;
    }
    await course.save();
    updated += 1;
  }

  console.log(`2027 fee migration complete. Updated ${updated}/${courses.length} courses.`);
  if (skipped.length) {
    console.log("Review these unmatched courses and map their category/grade manually:");
    console.table(skipped);
  }
} catch (error) {
  console.error("Fee migration failed:", error);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
