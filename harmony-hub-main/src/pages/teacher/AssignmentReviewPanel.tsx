
import { useEffect, useState } from "react";
import axios from "axios";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

const API = "https://marcylmsdeploy-2.onrender.com/api";

export default function AssignmentReviewPanel({
  assignment,
  studentId,
}: any) {
  const [selectedStudent, setSelectedStudent] = useState("");
  const [marks, setMarks] = useState("");
  const [feedback, setFeedback] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // ================= AUTH =================
  const getAuthHeaders = () => {
    try {
      const authData = JSON.parse(
        localStorage.getItem("ms-auth") || "{}"
      );

      const token =
        authData?.state?.token ||
        authData?.token ||
        authData?.state?.user?.token;

      if (!token) {
        throw new Error("Authentication token missing");
      }

      return {
        Authorization: `Bearer ${token}`,
      };
    } catch (error) {
      console.error("Authentication error:", error);
      throw error;
    }
  };

  // ================= SELECT STUDENT =================
  useEffect(() => {
    if (studentId) {
      setSelectedStudent(studentId);

      const existingSubmission = assignment?.submissions?.find(
        (s: any) => String(s.studentId?._id || s.studentId) === String(studentId)
      );

      if (existingSubmission) {
        setMarks(
          existingSubmission.marks !== null &&
          existingSubmission.marks !== undefined
            ? String(existingSubmission.marks)
            : ""
        );

        setFeedback(existingSubmission.feedback || "");
      }
    }
  }, [studentId, assignment]);

  // ================= SAFETY =================
  if (!assignment) {
    return (
      <div className="border rounded-xl p-4 text-sm text-muted-foreground">
        No assignment selected
      </div>
    );
  }

  // ================= REVIEW =================
  const review = async () => {
    if (!selectedStudent) {
      alert("Select student");
      return;
    }

    if (
      marks.trim() !== "" &&
      (!Number.isFinite(Number(marks)) ||
        Number(marks) < 0 ||
        Number(marks) > 100)
    ) {
      alert("Marks must be between 0 and 100");
      return;
    }

    try {
      setSubmitting(true);

      const headers = getAuthHeaders();

      const response = await axios.put(
        `${API}/assignments/review`,
        {
          assignmentId: assignment._id,
          studentId: selectedStudent,
          marks: marks.trim() === "" ? null : Number(marks),
          feedback,
        },
        { headers }
      );

      alert(
        response.data?.message || "Reviewed successfully"
      );

      setMarks("");
      setFeedback("");
    } catch (err: any) {
      console.error(
        "Review error:",
        err.response?.data || err.message
      );

      alert(
        err.response?.data?.message ||
        err.message ||
        "Failed to submit review"
      );
    } finally {
      setSubmitting(false);
    }
  };

  // ================= UI =================
  return (
    <div className="border rounded-2xl p-5 space-y-5 bg-white shadow-sm">

      {/* TITLE */}
      <h2 className="font-semibold text-xl">
        Review Submissions
      </h2>

      {/* EMPTY STATE */}
      {assignment?.submissions?.length === 0 && (
        <div className="text-sm text-muted-foreground p-4 border rounded-xl">
          No submissions yet
        </div>
      )}

      {/* SUBMISSIONS LIST */}
      <div className="space-y-3">
        {assignment?.submissions?.map((s: any) => {
          const currentStudentId =
            s.studentId?._id || s.studentId;

          const isSelected =
            String(selectedStudent) === String(currentStudentId);

          return (
            <div
              key={currentStudentId}
              className={`p-4 rounded-xl border transition-all flex items-center justify-between ${
                isSelected
                  ? "border-gold bg-gold-soft shadow-sm"
                  : "hover:bg-gray-50"
              }`}
            >
              {/* LEFT INFO */}
              <div className="space-y-1">
                <div className="font-medium text-sm">
                  👤 {s.studentId?.name || "Unknown Student"}
                </div>

                <div className="text-xs text-muted-foreground">
                  {s.studentId?.email}
                </div>

                {/* FILE */}
                {s.fileUrl && (
                  <a
                    href={s.fileUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-blue-600 text-xs underline"
                  >
                    📎 View Submission
                  </a>
                )}

                {/* EXISTING REVIEW */}
                {s.marks !== null && s.marks !== undefined && (
                  <div className="text-xs text-green-600 font-medium">
                    Marks: {s.marks}
                  </div>
                )}

                {s.feedback && (
                  <div className="text-xs text-muted-foreground">
                    Feedback: {s.feedback}
                  </div>
                )}
              </div>

              {/* SELECT BUTTON */}
              <Button
                size="sm"
                variant={isSelected ? "default" : "outline"}
                onClick={() => {
                  setSelectedStudent(String(currentStudentId));
                  setMarks(
                    s.marks !== null && s.marks !== undefined
                      ? String(s.marks)
                      : ""
                  );
                  setFeedback(s.feedback || "");
                }}
              >
                {isSelected ? "Selected" : "Select"}
              </Button>
            </div>
          );
        })}
      </div>

      {/* GRADING PANEL */}
      <div className="border rounded-xl p-4 space-y-3 bg-gray-50">
        <h3 className="font-medium text-sm">
          Give Marks & Feedback
        </h3>

        <Input
          type="number"
          min="0"
          max="100"
          placeholder="Enter marks (0–100)"
          value={marks}
          onChange={(e) => setMarks(e.target.value)}
        />

        <Textarea
          placeholder="Enter feedback..."
          value={feedback}
          onChange={(e) => setFeedback(e.target.value)}
        />

        <Button
          onClick={review}
          disabled={!selectedStudent || submitting}
          className="w-full bg-gold text-black"
        >
          {submitting ? "Submitting..." : "Submit Review"}
        </Button>
      </div>
    </div>
  );
}
