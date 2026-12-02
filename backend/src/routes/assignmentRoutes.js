import express from "express";
import mongoose from "mongoose";
import Assignment from "../models/Assignment.js";
import User from "../models/User.js";
import protect from "../middleware/authMiddleware.js";

const router = express.Router();

const userIdOf = (req) => String(req.user?.id || req.user?._id || "");
const roleOf = (req) => String(req.user?.role || "").toLowerCase();
const isId = (value) => mongoose.Types.ObjectId.isValid(String(value || ""));
const asyncHandler = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch(next);

const requireRole = (...roles) => (req, res, next) => {
  if (!roles.includes(roleOf(req))) {
    return res.status(403).json({ message: "You are not allowed to perform this action." });
  }
  next();
};

const teacherOwns = (assignment, req) =>
  String(assignment.teacherId) === userIdOf(req);

const safeFileUrl = (value) => {
  try {
    const url = new URL(String(value || ""));
    return url.protocol === "https:" &&
      url.hostname === "res.cloudinary.com" &&
      /^\/[^/]+\/(image|video)\/upload\//.test(url.pathname);
  } catch {
    return false;
  }
};

// Student list is private to authorized staff.
router.get("/admin/students", protect, requireRole("admin", "teacher"), asyncHandler(async (_req, res) => {
  const students = await User.find({ role: "student" }).select("name email").lean();
  res.json(students);
}));

router.get("/teacher/:teacherId", protect, asyncHandler(async (req, res) => {
  const requestedTeacherId = req.params.teacherId;
  if (roleOf(req) !== "admin" && (roleOf(req) !== "teacher" || requestedTeacherId !== userIdOf(req))) {
    return res.status(403).json({ message: "You can only view your own assignments." });
  }
  if (!isId(requestedTeacherId)) return res.status(400).json({ message: "Invalid teacher ID." });

  const data = await Assignment.find({ teacherId: requestedTeacherId })
    .populate("submissions.studentId", "name email")
    .sort({ createdAt: -1 });
  res.json(data);
}));

router.get("/student/:studentId", protect, asyncHandler(async (req, res) => {
  const requestedStudentId = req.params.studentId;
  if (roleOf(req) !== "admin" && (roleOf(req) !== "student" || requestedStudentId !== userIdOf(req))) {
    return res.status(403).json({ message: "You can only view your own assignments." });
  }
  if (!isId(requestedStudentId)) return res.status(400).json({ message: "Invalid student ID." });

  const data = await Assignment.find({ studentIds: requestedStudentId }).sort({ createdAt: -1 });
  res.json(data);
}));

router.post("/create", protect, requireRole("teacher", "admin"), asyncHandler(async (req, res) => {
  const { title, description, due, studentIds, courseName } = req.body;
  if (!String(title || "").trim() || !Array.isArray(studentIds) || studentIds.length === 0) {
    return res.status(400).json({ message: "Title and at least one student are required." });
  }
  if (studentIds.some((id) => !isId(id))) {
    return res.status(400).json({ message: "One or more student IDs are invalid." });
  }

  const students = await User.find({ _id: { $in: studentIds }, role: "student" }).select("_id");
  if (students.length !== new Set(studentIds.map(String)).size) {
    return res.status(400).json({ message: "One or more selected users are not valid students." });
  }

  const teacherId = userIdOf(req);
  const teacher = await User.findById(teacherId).select("name");
  if (!teacher) return res.status(401).json({ message: "Teacher account not found." });

  const task = await Assignment.create({
    title: String(title).trim(),
    description: String(description || "").trim(),
    due,
    teacherId,
    teacherName: teacher.name || "",
    studentIds: students.map((s) => s._id),
    courseName: String(courseName || "").trim(),
    status: "Pending",
    submissions: [],
  });
  res.status(201).json(task);
}));

router.post("/submit", protect, requireRole("student"), asyncHandler(async (req, res) => {
  const { assignmentId, fileUrl } = req.body;
  const studentId = userIdOf(req);
  if (!isId(assignmentId)) return res.status(400).json({ message: "Invalid assignment ID." });
  if (!safeFileUrl(fileUrl)) return res.status(400).json({ message: "Only secure Cloudinary upload URLs are accepted." });

  const assignment = await Assignment.findOne({ _id: assignmentId, studentIds: studentId });
  if (!assignment) return res.status(404).json({ message: "Assignment not found for this student." });

  let submission = assignment.submissions.find((item) => String(item.studentId) === studentId);
  if (submission) {
    if (submission.status === "Reviewed") {
      return res.status(409).json({ message: "This assignment has already been reviewed. Contact your teacher for resubmission." });
    }
    submission.fileUrl = fileUrl;
    submission.submittedAt = new Date();
    submission.status = "Submitted";
  } else {
    assignment.submissions.push({
      studentId,
      fileUrl,
      submittedAt: new Date(),
      status: "Submitted",
      marks: null,
      feedback: "",
    });
  }
  // Aggregate status is not used to represent an individual student's state.
  assignment.status = "Submitted";
  await assignment.save();

  const updated = await Assignment.findById(assignmentId)
    .populate("submissions.studentId", "name email");
  res.json({ message: "Assignment submitted successfully.", assignment: updated });
}));

router.put("/review", protect, requireRole("teacher", "admin"), asyncHandler(async (req, res) => {
  const { assignmentId, studentId, marks, feedback } = req.body;
  if (!isId(assignmentId) || !isId(studentId)) {
    return res.status(400).json({ message: "Invalid assignment or student ID." });
  }
  if (marks !== null && marks !== undefined && (!Number.isFinite(Number(marks)) || Number(marks) < 0 || Number(marks) > 100)) {
    return res.status(400).json({ message: "Marks must be between 0 and 100." });
  }
  if (String(feedback || "").length > 3000) {
    return res.status(400).json({ message: "Feedback cannot exceed 3000 characters." });
  }

  const assignment = await Assignment.findById(assignmentId);
  if (!assignment) return res.status(404).json({ message: "Assignment not found." });
  if (roleOf(req) !== "admin" && !teacherOwns(assignment, req)) {
    return res.status(403).json({ message: "You can only review your own assignments." });
  }
  const submission = assignment.submissions.find((s) => String(s.studentId) === String(studentId));
  if (!submission) return res.status(404).json({ message: "Student submission not found." });

  submission.marks = marks === "" || marks === undefined ? null : Number(marks);
  submission.feedback = String(feedback || "").trim();
  submission.status = "Reviewed";
  await assignment.save();
  res.json({ message: "Reviewed successfully." });
}));

// Status changes are staff-only and restricted to assignments owned by the teacher.
router.put("/status/:id", protect, requireRole("teacher", "admin"), asyncHandler(async (req, res) => {
  const allowed = ["Pending", "Submitted", "Reviewed"];
  if (!allowed.includes(req.body.status)) return res.status(400).json({ message: "Invalid status." });
  if (!isId(req.params.id)) return res.status(400).json({ message: "Invalid assignment ID." });

  const assignment = await Assignment.findById(req.params.id);
  if (!assignment) return res.status(404).json({ message: "Assignment not found." });
  if (roleOf(req) !== "admin" && !teacherOwns(assignment, req)) {
    return res.status(403).json({ message: "You can only update your own assignments." });
  }
  assignment.status = req.body.status;
  await assignment.save();
  res.json(assignment);
}));

router.use((err, _req, res, _next) => {
  console.error("ASSIGNMENT ROUTE ERROR:", err);
  res.status(500).json({ message: "Assignment request failed." });
});

export default router;
