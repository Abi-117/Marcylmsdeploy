import express from "express";
import mongoose from "mongoose";
import Feedback from "../models/Feedback.js";
import User from "../models/User.js";
import protect from "../middleware/authMiddleware.js";

const router = express.Router();
const userIdOf = (req) => String(req.user?.id || req.user?._id || "");
const roleOf = (req) => String(req.user?.role || "").toLowerCase();
const isId = (value) => mongoose.Types.ObjectId.isValid(String(value || ""));
const asyncHandler = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch(next);

router.post("/create", protect, asyncHandler(async (req, res) => {
  if (roleOf(req) !== "student") return res.status(403).json({ message: "Only students can submit feedback." });

  const teacherId = String(req.body.teacherId || "");
  const message = String(req.body.message || "").trim();
  const rating = req.body.rating === undefined ? 5 : Number(req.body.rating);

  if (!isId(teacherId)) return res.status(400).json({ message: "Valid teacher is required." });
  if (!message || message.length < 3 || message.length > 3000) {
    return res.status(400).json({ message: "Feedback must be between 3 and 3000 characters." });
  }
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    return res.status(400).json({ message: "Rating must be between 1 and 5." });
  }

  const teacher = await User.findOne({ _id: teacherId, role: "teacher" }).select("_id");
  if (!teacher) return res.status(404).json({ message: "Teacher not found." });

  const feedback = await Feedback.create({
    studentId: userIdOf(req),
    teacherId,
    message,
    rating,
  });
  res.status(201).json({ message: "Feedback created.", feedback });
}));

router.get("/all", protect, asyncHandler(async (req, res) => {
  if (roleOf(req) !== "admin") return res.status(403).json({ message: "Admin access required." });
  const data = await Feedback.find()
    .populate("studentId", "name email")
    .populate("teacherId", "name email")
    .sort({ createdAt: -1 });
  res.json(data);
}));

router.get("/teacher/:teacherId", protect, asyncHandler(async (req, res) => {
  const requestedTeacherId = req.params.teacherId;
  if (roleOf(req) !== "admin" && (roleOf(req) !== "teacher" || requestedTeacherId !== userIdOf(req))) {
    return res.status(403).json({ message: "You can only view feedback addressed to you." });
  }
  if (!isId(requestedTeacherId)) return res.status(400).json({ message: "Invalid teacher ID." });

  const data = await Feedback.find({ teacherId: requestedTeacherId })
    .populate("studentId", "name email")
    .populate("teacherId", "name email")
    .sort({ createdAt: -1 });
  res.json(data);
}));

router.get("/student/:studentId", protect, asyncHandler(async (req, res) => {
  const requestedStudentId = req.params.studentId;
  if (roleOf(req) !== "admin" && (roleOf(req) !== "student" || requestedStudentId !== userIdOf(req))) {
    return res.status(403).json({ message: "You can only view your own feedback." });
  }
  if (!isId(requestedStudentId)) return res.status(400).json({ message: "Invalid student ID." });

  const data = await Feedback.find({ studentId: requestedStudentId })
    .populate("teacherId", "name email")
    .sort({ createdAt: -1 });
  res.json(data);
}));

router.use((err, _req, res, _next) => {
  console.error("FEEDBACK ROUTE ERROR:", err);
  res.status(500).json({ message: "Feedback request failed." });
}));

export default router;
