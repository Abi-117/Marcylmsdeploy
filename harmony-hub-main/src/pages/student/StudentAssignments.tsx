import { useCallback, useEffect, useState } from "react";
import axios from "axios";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ClipboardList } from "lucide-react";
import SubmitAssignment from "./SubmitAssignment";
import StudentFeedback from "./StudentFeedback";

const API = import.meta.env.VITE_API_BASE_URL || "https://marcylmsdeploy-2.onrender.com/api";

export default function StudentAssignments() {
  const authData = JSON.parse(localStorage.getItem("ms-auth") || "{}");
  const student = authData?.state?.user;
  const studentId = student?._id || student?.id;
  const token = authData?.state?.token || localStorage.getItem("token");

  const [assignments, setAssignments] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const fetchAssignments = useCallback(async () => {
    if (!studentId || !token) {
      setError("Please log in again to view assignments.");
      setLoading(false);
      return;
    }
    try {
      setError("");
      const res = await axios.get(`${API}/assignments/student/${studentId}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      setAssignments(Array.isArray(res.data) ? res.data : []);
    } catch (err: any) {
      setError(err?.response?.data?.message || "Unable to load assignments.");
    } finally {
      setLoading(false);
    }
  }, [studentId, token]);

  useEffect(() => { fetchAssignments(); }, [fetchAssignments]);

  if (loading) return <div className="p-6 text-muted-foreground">Loading assignments...</div>;
  if (error) return <div className="rounded-xl border p-5 text-sm text-red-600">{error}</div>;
  if (assignments.length === 0) return (
    <div className="border rounded-2xl p-10 text-center text-muted-foreground">No assignments available</div>
  );

  const teacherIds = [...new Set(assignments.map((a) => String(a.teacherId || "")).filter(Boolean))];

  return (
    <div className="space-y-6">
      {teacherIds.map((teacherId) => (
        <StudentFeedback key={teacherId} teacherId={teacherId} />
      ))}
      {assignments.map((a) => {
        const mySubmission = a.submissions?.find((s: any) =>
          String(s.studentId?._id || s.studentId) === String(studentId)
        );
        const isSubmitted = !!mySubmission;
        const isReviewed = mySubmission?.status === "Reviewed";
        return (
          <Card key={a._id} className="rounded-2xl border shadow-sm hover:shadow-md transition">
            <CardContent className="p-6 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-4">
                  <div className="h-12 w-12 rounded-xl bg-gold-soft flex items-center justify-center">
                    <ClipboardList className="h-5 w-5" />
                  </div>
                  <div>
                    <h2 className="text-lg font-semibold">{a.title}</h2>
                    <p className="text-sm text-muted-foreground">Due: <span className="text-black font-medium">{a.due || "Not specified"}</span></p>
                    {a.description && <p className="mt-1 text-sm text-muted-foreground">{a.description}</p>}
                  </div>
                </div>
                <Badge className={isReviewed ? "bg-green-600 text-white" : isSubmitted ? "bg-blue-600 text-white" : "bg-gray-400 text-white"}>
                  {isReviewed ? "Reviewed" : isSubmitted ? "Submitted" : "Pending"}
                </Badge>
              </div>
              <div className="rounded-xl bg-muted p-3 text-sm">
                {isReviewed ? <div className="text-green-700 font-medium">✔ Reviewed by Teacher</div>
                  : isSubmitted ? <div className="text-blue-700 font-medium">⏳ Submitted - Waiting for review</div>
                  : <div className="text-gray-600">❗ Not submitted yet</div>}
              </div>
              {mySubmission && (
                <div className="space-y-1 border rounded-xl p-3 bg-white">
                  {mySubmission.marks != null && <div className="text-green-700 font-semibold">✔ Marks: {mySubmission.marks}</div>}
                  {mySubmission.feedback && <div className="text-sm text-muted-foreground">💬 Teacher's Review: {mySubmission.feedback}</div>}
                  <div className="text-xs text-blue-600">Status: {mySubmission.status}</div>
                </div>
              )}
              <SubmitAssignment assignment={a} studentId={studentId} onSubmitted={fetchAssignments} />
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
